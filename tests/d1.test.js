import test,{before,after} from 'node:test'
import assert from 'node:assert/strict'
import {simulate,demo} from '../scripts/simulator.js'
import {contract} from './contract.js'
import {connect} from '../worker/sql.js'
import {write,report} from '../worker/d1.js'
import {digest} from '../worker/auth.js'
import {summarize,exportReport} from '../src/shared.js'
let mf,db,dbs
const cookies={}
const stats=[]
async function send(action,p={},role='admin',site='ct',extra={},sync){
  const r=await mf.dispatchFetch('https://pos.example/api/pos',{
    method:'POST',headers:{'X-POS':'1','X-POS-Branch':site,'Content-Type':'application/json',
      cookie:cookies[site+role]||'',...extra},body:JSON.stringify({action,p,sync})})
  if(r.headers.has('Set-Cookie'))cookies[site+role]=r.headers.get('Set-Cookie').split(';')[0]
  const usage=JSON.parse(r.headers.get('X-D1-Stats')||'{}')
  const value=await r.json()
  stats.push({op:p.op||action,status:r.status,...usage})
  return {value,usage,status:r.status,headers:r.headers}
}
async function rpc(action,p={},role='admin',site='ct'){
  const {value,status}=await send(action,p,role,site)
  if(status!==200)throw Object.assign(Error(value.error),{status})
  return action==='report'?value.items:value
}
before(async()=>{
  const sim=await simulate()
  mf=sim.mf;dbs=sim.dbs;db=dbs.ct
  for(const [role,password] of Object.entries(demo)) {
    const res=await send('login',{email:role,password},role)
    assert.equal(res.status,200)
    assert.match(res.headers.get('Set-Cookie'),/HttpOnly; SameSite=Strict; Secure/)
  }
})
after(async()=>{await mf?.dispose()})
contract(rpc)
test('Phiên Cookie, sai mật khẩu, chống gửi từ nguồn khác, 401, khóa user, logout và cô lập chi nhánh',async()=>{
  assert.equal((await send('state',{},'other')).status,401)
  assert.equal((await send('login',{email:'admin',password:'x'},'other')).status,401)
  assert.equal((await send('state',{},'admin','ct',{Origin:'https://foreign.invalid'})).status,403)
  assert.equal((await send('state',{},'admin','sg',{cookie:cookies.ctadmin.replace('pos-ct','pos-sg')})).status,401)
  assert.equal((await send('state',{},'admin','bad')).status,400)
  await rpc('login',{email:'cashier',password:demo.cashier},'cashier','sg')
  assert.equal((await rpc('state',{},'cashier','sg')).v,0)
  await dbs.sg.prepare("UPDATE staff SET active=0 WHERE email='cashier'").run()
  assert.equal((await send('state',{},'cashier','sg')).status,401)
  await rpc('logout',{},'waiter')
  assert.equal((await send('state',{},'waiter')).status,401)
})
test('SQLite trigger từ chối sửa chứng từ gốc, audit, dòng tiền, ca đã khóa',async()=>{
  for(const t of ['audit_log','payments','reversals','cash','stock_moves','prints','shifts']){
    await assert.rejects(db.prepare('UPDATE '+t+' SET body=body').run(),/append_only/)
    await assert.rejects(db.prepare('DELETE FROM '+t).run(),/append_only/)
  }
  await assert.rejects(db.prepare("UPDATE orders SET body=body WHERE open_table IS NULL").run(),/order_frozen/)
})
test('Lỗi SQL ở cuối D1.batch rollback cả version, audit, tiền và trạng thái',async()=>{
  const s=await rpc('state')
  const x=await rpc('write',{op:'open',v:s.v,key:crypto.randomUUID(),table_id:'T009',item_id:'M002',qty:1})
  const p={op:'pay',v:x.v,id:x.id,key:crypto.randomUUID(),method:'cash',amount:10000,tender:20000}
  await db.prepare("CREATE TRIGGER injected_failure BEFORE INSERT ON payments BEGIN SELECT RAISE(ABORT,'rollback-test'); END").run()
  try{assert.equal((await send('write',p)).status,503)}
  finally{await db.prepare('DROP TRIGGER injected_failure').run()}
  const u=await rpc('state')
  assert.equal(u.v,x.v)
  assert.equal(u.shift.cash,s.shift.cash)
  assert.equal(u.orders[0].paid,0)
  assert.equal((await rpc('bill',{id:x.id})).events.length,0)
  assert.equal((await db.prepare('SELECT count(*) n FROM audit_log WHERE idem=?').bind(p.key).first()).n,0)
  const paid=await rpc('write',p)
  assert.equal(paid.change,10000)
  const replay=await send('write',p)
  assert.deepEqual(replay.value,paid)
  assert.equal(replay.usage.writes,0)
})
test('Cưỡng bức hai batch cùng đọc một version trước khi ghi, chỉ một CAS thắng',async()=>{
  const s=await rpc('state')
  const token=cookies.ctadmin.split('=')[1]
  const auth={me:s.me,header:{v:s.v,cutoff:s.settings.cutoff},digest:await digest(token)}
  const cx=connect(db),batch=cx.batch
  let arrivals=0,release
  const gate=new Promise(r=>release=r)
  cx.batch=async q=>{
    if(q[0][0].startsWith('INSERT INTO audit_log')){
      if(++arrivals===2)release()
      await gate
    }
    return batch(q)
  }
  const request=(t)=>write(cx,auth,{key:crypto.randomUUID(),v:s.v,op:'open',qty:1,item_id:'M002',table_id:t},new Date().toISOString())
  const rs=await Promise.allSettled([request('T005'),request('T006')])
  assert.equal(arrivals,2)
  assert.equal(rs.filter(x=>x.status==='fulfilled').length,1)
  assert.equal(rs.find(x=>x.reason).reason.status,409)
  assert.equal((await rpc('state')).v,s.v+1)
})
test('Đo metadata D1 thật trong Miniflare, poll không ghi, cache danh mục',async()=>{
  const full=await send('state',{view:'floor'})
  const s=full.value
  const poll=await send('state',{v:s.v,role:s.me.role,user:s.me.id,day:s.day,view:'floor',catalog_v:s.catalog_v})
  const delta=await send('state',{view:'floor',catalog_v:s.catalog_v,user:s.me.id})
  assert.deepEqual(poll.value,{same:true})
  assert.equal(poll.usage.writes,0)
  assert.equal(poll.usage.queries,1)
  assert.equal(delta.value.menu,undefined)
  assert.ok(delta.usage.reads<full.usage.reads)
  console.log('D1 state',JSON.stringify({full:full.usage,poll:poll.usage,withCache:delta.usage}))
  for(const op of ['start','open','add','discount','cancel','pay','move','merge','reverse','print','close','stock']){
    const rows=stats.filter(r=>r.op===op&&r.status===200&&r.writes>0)
    assert.ok(rows.length)
    const writes=rows.map(x=>x.writes)
    console.log('D1',op,'min/max rows_written',Math.min(...writes),Math.max(...writes),'max statements',Math.max(...rows.map(r=>r.queries)))
    assert.ok(rows.every(x=>x.queries<50))
  }
})
test('02:00 Việt Nam, ngày thanh toán từng phần, số phiếu reset và doanh thu qua ngày',async()=>{
  const site='sg',user='admin'
  await rpc('login',{email:user,password:demo.admin},user,site)
  const s=await rpc('state',{},user,site),cx=connect(dbs.sg)
  const auth={me:s.me,header:{v:0,cutoff:'02:00'},digest:await digest(cookies.sgadmin.split('=')[1])}
  async function act(op,args,time='18:59:59'){
    const r=await write(cx,auth,{op,...args,key:crypto.randomUUID(),v:auth.header.v},'2026-12-15T'+time+'.000Z')
    auth.header.v=r.v
    return r
  }
  await act('start',{opening:0})
  const x=await act('open',{table_id:'T001',item_id:'M001',qty:1})
  await act('pay',{id:x.id,amount:7000,method:'bank'})
  await act('pay',{id:x.id,amount:8000,method:'bank'},'19:00:00')
  const y=await act('open',{table_id:'T001',item_id:'M001',qty:1},'19:00:01')
  assert.equal((await rpc('bill',{id:x.id},user,site)).number,'20261215-0001')
  assert.equal((await rpc('bill',{id:y.id},user,site)).number,'20261216-0001')
  const data=await report(cx,s.me,{from:'2026-12-15',to:'2026-12-16'})
  const r=summarize(data.items)
  assert.deepEqual(r.days,{'2026-12-15':7000,'2026-12-16':8000})
  assert.equal(Buffer.from(exportReport(r)).subarray(0,3).toString('hex'),'efbbbf')
})
test('Worker gộp snapshot khi ghi, chỉ trả một mã thay đổi, tải đủ khi bỏ lỡ nhiều lần',async()=>{
  const s=await rpc('state')
  const sync={view:'floor',user:s.me.id,catalog_v:s.catalog_v}
  const p={op:'stock',mode:'set',item_id:'M004',qty:8,reason:'Kiểm',v:s.v,key:crypto.randomUUID()}
  const r=await send('write',p,'admin','ct',{},sync)
  assert.equal(r.status,200)
  assert.equal(r.value.snapshot.menu,undefined)
  assert.equal(r.value.snapshot.updatedItem.stock,8)
  assert.ok(r.usage.reads<50)
  const r2=await rpc('write',{...p,v:s.v+1,key:crypto.randomUUID(),qty:11})
  const full=await rpc('state',sync)
  assert.equal(full.v,r2.v)
  assert.equal(full.menu.find(x=>x.id==='M004').stock,11)
  assert.equal(full.menu.length,52)
})
test('Phân trang doanh thu 101 lần thu và giữ mốc khi có khoản mới',async()=>{
  const site='sg',role='admin'
  const s=await rpc('state',{},role,site)
  const id=s.orders[0].id
  const req=(i)=>({op:'pay',id,method:'bank',amount:1,v:s.v+i,key:crypto.randomUUID()})
  for(let i=0;i<101;i++)await rpc('write',req(i),role,site)
  const period={from:s.day,to:s.day}
  const page1=await send('report',period,role,site)
  assert.equal(page1.value.items.length,100)
  assert.ok(page1.value.cursor)
  await rpc('write',req(101),role,site)
  const page2=await send('report',{...period,cursor:page1.value.cursor,ceiling:page1.value.ceiling},role,site)
  assert.equal(page2.value.cursor,null)
  const original=[...page1.value.items,...page2.value.items].filter(e=>e.order_id===id)
  assert.equal(original.length,101)
  assert.equal(new Set(original.map(e=>e.id)).size,101)
  assert.equal(summarize(original).net,101)
})
test('Phiếu sát giới hạn vẫn thu được nhiều lần và ghi được thời điểm đóng',async()=>{
  const s=await rpc('state')
  const r=await rpc('write',{op:'open',v:s.v,key:crypto.randomUUID(),table_id:'T208',item_id:'M002',qty:1})
  // Pad a local fixture to the exact UTF-8 boundary, avoiding hundreds of synthetic sales.
  const {body}=await db.prepare('SELECT body FROM orders WHERE id=?').bind(r.id).first()
  const ticket={...JSON.parse(body),padding:''}
  ticket.padding='x'.repeat(79936-Buffer.byteLength(JSON.stringify(ticket)))
  assert.equal(Buffer.byteLength(JSON.stringify(ticket)),79936)
  await db.prepare('UPDATE orders SET body=? WHERE id=?').bind(JSON.stringify(ticket),r.id).run()
  const over=await send('write',{op:'add',v:r.v,key:crypto.randomUUID(),id:r.id,item_id:'M002',qty:1})
  assert.equal(over.status,400)
  assert.match(over.value.error,/Phiếu quá dài/)
  const pay=(v,amount)=>rpc('write',{op:'pay',id:r.id,method:'bank',amount,v,key:crypto.randomUUID()})
  const first=await pay(r.v,100)
  const last=await pay(first.v,ticket.total-100)
  assert.equal(last.remaining,0)
  const saved=await rpc('bill',{id:r.id})
  assert.equal(saved.status,'PAID')
  assert.equal(saved.events.length,2)
  assert.ok(saved.closed_at)
})
