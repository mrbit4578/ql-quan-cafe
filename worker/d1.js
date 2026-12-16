import {check,dayAt,num,range} from '../src/shared.js'
import {applyCommand} from '../src/domain.js'

const body=r=>JSON.parse(r.body)
const json=JSON.stringify
const stale='Dữ liệu đã thay đổi. Vui lòng xem lại trước khi thao tác.'
const deny=()=>check(false,'Không đủ quyền',403)
const liveOf=r=>r.live?JSON.parse(r.live):null
const totals=x=>({...x,expected:x.opening+x.cash+x.movements})
const stable=x=>x && typeof x==='object' ?
  (Array.isArray(x)?x.map(stable):Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])]))) : x
const setLimit=(data,n,msg)=>{check(new TextEncoder().encode(data).length<=n,msg);return data}
const control=['SELECT v,catalog_v,patch,cutoff,live FROM control WHERE id=1']
const catalog=['SELECT body FROM catalog WHERE id=1']
const menu=['SELECT body FROM menu_items ORDER BY rowid']
const opened=['SELECT body FROM orders WHERE open_table IS NOT NULL']
const byId=id=>['SELECT body FROM orders WHERE id=?',id]
const byTable=id=>['SELECT body FROM orders WHERE open_table=?',id]
const events=id=>['SELECT body FROM payments WHERE order_id=? ORDER BY seq',id]
const reversals=id=>['SELECT body FROM reversals WHERE order_id=?',id]
const prints=id=>['SELECT body FROM prints WHERE order_id=? ORDER BY seq',id]

// A poll with the current version ends after the indexed session/control lookup.
// Every multi-query snapshot below runs as one D1 read batch.
export async function state(cx,auth,p,at){
  const {me,header}=auth
  const day=dayAt(at,header.cutoff)
  const view=['floor','admin','audit','report','shift'].includes(p.view)?p.view:'all'
  if(header.v===p.v && p.day===day && p.role===me.role && p.user===me.id)return {same:true}
  const cold=p.user!==me.id || !Number.isSafeInteger(p.catalog_v)
  const till=me.role!=='waiter'
  const showShift=till && ['shift','all'].includes(view)
  const showStock=me.role==='admin' && ['admin','all'].includes(view)
  const queries={control,orders:opened}
  if(cold){queries.catalog=catalog;queries.menu=menu}
  if(showShift){
    queries.shifts=['SELECT body FROM shifts ORDER BY seq DESC LIMIT 30']
    queries.cash=["SELECT body FROM cash WHERE shift_id=(SELECT json_extract(live,'$.id') FROM control WHERE id=1) ORDER BY seq"]
  }
  if(showStock)queries.stock=['SELECT body FROM stock_moves ORDER BY seq DESC LIMIT 100']
  const rows=await cx.batch(Object.values(queries))
  const r=Object.fromEntries(Object.keys(queries).map((k,i)=>[k,rows[i]]))
  const c=r.control[0]
  let updatedItem
  if(!cold && c.catalog_v!==p.catalog_v){
    const patch=c.patch&&JSON.parse(c.patch)
    if(patch && patch.from===p.catalog_v)updatedItem=patch.item
    else {
      // More than one catalog change since this device last synced.
      const [a,b,[now]]=await cx.batch([catalog,menu,control])
      check(now.v===c.v,stale,409)
      r.catalog=a;r.menu=b
    }
  }
  const live=liveOf(c)
  const shift=live?(till?totals(live):{id:live.id}):null
  return {v:c.v,catalog_v:c.catalog_v,day:dayAt(at,c.cutoff),me,updatedItem,
    ...(r.catalog?{...body(r.catalog[0]),menu:r.menu.map(body)}:{}),
    orders:r.orders.map(body),shift,
    shifts:showShift?[...(shift?[shift]:[]),...r.shifts.map(body)].slice(0,30):[],
    cash:r.cash?.map(body)||[],stock_log:r.stock?.map(body)||[]}
}

export async function bill(cx,me,id){
  check(typeof id==='string')
  const [[row],p,r,pr]=await cx.batch([byId(id),events(id),reversals(id),prints(id)])
  check(row,'Không tìm thấy phiếu',404)
  const o=body(row)
  if(me.role==='waiter' && o.status!=='OPEN')deny()
  const reversal=r.length?body(r[0]):null
  return {...o,state:reversal?.kind??o.status,reversal,events:p.map(body),
    prints:pr.map(body).filter(x=>x.kind!=='TEMP').length}
}
export async function audit(cx,me,p){
  if(me.role!=='admin')deny()
  const before=num(p.before??Number.MAX_SAFE_INTEGER,1,Number.MAX_SAFE_INTEGER)
  return (await cx.all('SELECT body FROM audit_log WHERE v<? ORDER BY v DESC LIMIT 100',before)).map(body)
}
// Keyset pagination by (day,seq) with a stable high-water mark. No polling of history.
export async function report(cx,me,p){
  if(me.role==='waiter')deny()
  range(p)
  const limit=100
  const ceiling=p.ceiling===undefined?(await cx.one('SELECT coalesce(max(seq),0) n FROM payments')).n:
    num(p.ceiling,0,Number.MAX_SAFE_INTEGER)
  const from=p.cursor?.day??p.from
  check(typeof from==='string' && from>=p.from && from<=p.to)
  const seq=num(p.cursor?.seq??0,0,Number.MAX_SAFE_INTEGER)
  const rows=await cx.all(`SELECT e.seq,e.body,o.body AS ticket FROM payments e
    JOIN orders o ON o.id=e.order_id
    WHERE e.business_date BETWEEN ? AND ? AND (e.business_date,e.seq)>(?,?) AND e.seq<=?
    ORDER BY e.business_date,e.seq LIMIT ?`,from,p.to,from,seq,ceiling,limit+1)
  const items=[]
  let size=0,last=seq,day=from
  for(const row of rows){
    if(items.length>=limit || (items.length && size+row.ticket.length>240000))break
    const o=JSON.parse(row.ticket),e=body(row)
    items.push({...e,number:o.number,table_name:o.table_name,
      lines:o.lines.filter(l=>!l.cancel).map(({code,name,group_name,price,unit,qty,amount})=>
        ({code,name,group_name,price,unit,qty,amount}))})
    size+=row.ticket.length;last=row.seq;day=e.business_date
  }
  return {items,ceiling,cursor:rows.length>items.length?{seq:last,day}:null}
}

async function receipt(cx,actor,p){
  const r=await cx.one('SELECT body FROM audit_log WHERE actor=? AND idem=?',actor,p.key)
  if(!r)return
  const a=body(r)
  check(json(stable(a.details))===json(stable(p)),'Khóa đã dùng cho nội dung khác',409)
  return a.result
}
function permissions(role,op){
  if(role==='admin')return
  if(['save','stock','reverse'].includes(op) || (role==='waiter' && !['open','add','print'].includes(op)))deny()
}
async function snapshot(cx,p,at,header){
  const {op}=p,id=p.id||''
  const q={control}
  if(['save','open','add','move','merge'].includes(op))q.catalog=catalog
  if(op==='open') {
    q.orders=byTable(p.table_id||'')
    q.counter=['SELECT business_date,n FROM counters WHERE business_date=?',dayAt(at,header.cutoff)]
  } else if(['stock','close'].includes(op) || (op==='save' && ['areas','tables'].includes(p.entity))){
    q.orders=opened
  } else if(!['start','cash','save'].includes(op))q.orders=byId(id)
  if(['move','merge'].includes(op))q.dest=byTable(p.target||'')
  if(['open','add','stock'].includes(op) || (op==='save' && p.entity==='menu'))
    q.menu=['SELECT body FROM menu_items WHERE id=?',op==='save'?id:(p.item_id||'')]
  if(op==='cancel'){
    q.menu=[`SELECT m.body FROM menu_items m WHERE m.id=(
      SELECT json_extract(l.value,'$.menu_id') FROM orders o,json_each(o.body,'$.lines') l
      WHERE o.id=? AND json_extract(l.value,'$.id')=? LIMIT 1)`,id,p.line_id||'']
  }
  if(op==='reverse'){q.payments=events(id);q.reversals=reversals(id)}
  if(op==='print')q.prints=prints(id)
  const results=await cx.batch(Object.values(q))
  const r=Object.fromEntries(Object.keys(q).map((k,i)=>[k,results[i]]))
  const c=r.control[0]
  check(c.v===p.v,stale,409)
  const shift=liveOf(c)
  const payments=r.payments?.map(body)||[]
  const counter=r.counter?.[0]
  const db={
    v:c.v,settings:{cutoff:c.cutoff},...(r.catalog?body(r.catalog[0]):{}),
    menu:r.menu?.map(body)||[],orders:[...(r.orders||[]),...(r.dest||[])].map(body),
    shifts:shift?[shift]:[],cash:[],stock_log:[],prints:r.prints?.map(body)||[],
    reversals:r.reversals?.map(body)||[],payments,priorPayments:payments.length,
    counters:counter?{[counter.business_date]:counter.n}:{},audit:[]
  }
  return {db,c}
}
function changes(db,c,p,auth,result){
  const {op}=p,{me,digest}=auth
  const shift=db.shifts[0]
  const live=shift&&!shift.closed_at?json(shift):null
  const dirtyCatalog=op==='save'||db.stock_log.length>0
  const changedItem=(op==='save' && p.entity==='menu')||db.stock_log.length
    ? db.menu.find(x=>x.id===(db.stock_log[0]?.item_id||result.id)) : null
  // Reuse the existing control update for a one-item catalog delta.
  const patch=changedItem?json({from:c.catalog_v,item:changedItem}):dirtyCatalog?null:c.patch
  // A failed condition must abort the entire batch. A 0-row UPDATE alone
  // would NOT do that. The CHECK(v>0) on this mandatory insert is the CAS.
  const writes=[[
    `INSERT INTO audit_log(v,actor,idem,body)
      VALUES(CASE WHEN (SELECT v FROM control WHERE id=1)=? AND EXISTS(
        SELECT 1 FROM sessions s JOIN staff u ON u.id=s.staff_id WHERE s.digest=? AND
          s.expires>unixepoch() AND u.active=1 AND u.id=? AND u.role=?
      ) THEN ? ELSE 0 END,?,?,?)`,p.v,digest,me.id,me.role,db.v,me.id,p.key,json(db.audit[0])],
    ['UPDATE control SET v=?,catalog_v=?,patch=?,cutoff=?,live=? WHERE id=1',
      db.v,dirtyCatalog?db.v:c.catalog_v,patch,db.settings.cutoff,live]]
  if(op==='close')writes.push(['INSERT INTO shifts(body) VALUES(?)',json(totals(shift))])
  if(op==='save' && p.entity!=='menu'){
    const {settings,groups,areas,tables}=db
    writes.push(['UPDATE catalog SET body=? WHERE id=1',
      setLimit(json({settings,groups,areas,tables}),750000,'Danh mục quá lớn')])
  }
  if(changedItem){
    const m=changedItem
    writes.push([`INSERT INTO menu_items(id,body) VALUES(?,?)
      ON CONFLICT(id) DO UPDATE SET body=excluded.body`,m.id,json(m)])
  }
  if(op==='open'){
    const [d,n]=Object.entries(db.counters)[0]
    writes.push([`INSERT INTO counters(business_date,n) VALUES(?,?)
      ON CONFLICT(business_date) DO UPDATE SET n=excluded.n`,d,n])
  }
  if(['open','add','cancel','move','merge','discount','pay'].includes(op)){
    for(const o of db.orders){
      // Keep space for growth in paid and closed_at even on a full ticket.
      const maxBytes=op==='pay'?80000:79936
      const payload=setLimit(json(o),maxBytes,'Phiếu quá dài. Hãy thanh toán trước khi thêm món.')
      const t=o.status==='OPEN'?o.table_id:null
      if(op==='open')writes.push(['INSERT INTO orders(id,number,open_table,body) VALUES(?,?,?,?)',o.id,o.number,t,payload])
      else if(t && op!=='move')writes.push(['UPDATE orders SET body=? WHERE id=?',payload,o.id])
      else writes.push(['UPDATE orders SET open_table=?,body=? WHERE id=?',t,payload,o.id])
    }
  }
  for(const e of db.cash)writes.push(['INSERT INTO cash(shift_id,body) VALUES(?,?)',e.shift_id,json(e)])
  for(const e of db.stock_log)writes.push(['INSERT INTO stock_moves(body) VALUES(?)',json(e)])
  if(op==='print')writes.push(['INSERT INTO prints(order_id,body) VALUES(?,?)',p.id,json(db.prints.at(-1))])
  if(op==='reverse')writes.push(['INSERT INTO reversals(order_id,body) VALUES(?,?)',p.id,json(db.reversals.at(-1))])
  const entries=db.payments.slice(db.priorPayments)
  if(entries.length)writes.push([`INSERT INTO payments(order_id,business_date,body)
    SELECT json_extract(value,'$.order_id'),json_extract(value,'$.business_date'),value FROM json_each(?)`,json(entries)])
  return writes
}
export async function write(cx,auth,p,at){
  const {me,header}=auth
  check(typeof p.key==='string' && /^[a-zA-Z0-9_-]{12,80}$/.test(p.key),'Thiếu khóa gửi lại')
  check(Number.isSafeInteger(p.v) && p.v>=0)
  for(const k of ['id','target','table_id','item_id','line_id','group_id','area_id']){
    if(p[k]!==undefined)check(typeof p[k]==='string' && p[k].length<=80)
  }
  permissions(me.role,p.op)
  const old=await receipt(cx,me.id,p)
  if(old)return old
  try {
    check(header.v===p.v,stale,409)
    const {db,c}=await snapshot(cx,p,at,header)
    const result=applyCommand(db,me,p,at)
    await cx.batch(changes(db,c,p,auth,result))
    return result
  } catch(e){
    // A second request could win after the lookup and before our batch.
    if(e.status && e.status!==409)throw e
    const existing=await receipt(cx,me.id,p)
    if(existing)return existing
    const now=await cx.one('SELECT v FROM control WHERE id=1')
    check(now?.v===p.v,stale,409)
    if(/CHECK constraint failed: v>0/i.test(e.message))check(false,'Phiên đã thay đổi',401)
    throw e
  }
}
