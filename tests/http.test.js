import test,{before,after} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {server} from '../server.js'
import {cloud} from '../src/supabase.js'
const dir=mkdtempSync(join(tmpdir(),'poshttp-'))
const app=server()
let url
before(async()=>{
  process.env.POS_FILE=join(dir,'db.json')
  process.env.POS_MODE='file'
  process.env.NODE_ENV='test'
  delete process.env.VERCEL
  delete process.env.POS_BRANCHES
  await new Promise(resolve=>app.listen(0,'127.0.0.1',resolve))
  url='http://127.0.0.1:'+app.address().port
})
after(()=>{app.close();rmSync(dir,{recursive:true,force:true})})
const call=(action,p={},cookie='')=>fetch(url+'/api/pos',{method:'POST',headers:{'Content-Type':'application/json','X-POS':'1',cookie},body:JSON.stringify({action,p})})
const login=async(email,password)=>{
  const r=await call('login',{email,password})
  assert.equal(r.status,200)
  const cookie=r.headers.get('set-cookie')
  assert.match(cookie,/HttpOnly/)
  assert.match(cookie,/SameSite=Strict/)
  return cookie.split(';')[0]
}
test('HTTP giới hạn tài nguyên tĩnh, 401, 403, logout thu hồi phiên',async()=>{
  for(const p of ['/','/app.js','/style.css','/receipt.js','/logo.svg'])
    assert.equal((await fetch(url+p)).status,200)
  for(const p of ['/data/seed.sample.json','/var/pos.json','/.env','/src/local.js','/package.json'])
    assert.equal((await fetch(url+p)).status,404)
  assert.equal((await fetch(url+'/api/pos',{method:'POST'})).status,403)
  assert.equal((await call('state')).status,401)
  assert.equal((await call('login',{email:'admin',password:'no'})).status,401)
  const a=await login('waiter','PhucVu!2026')
  assert.equal((await call('write',{v:0,op:'start',opening:0,role:'admin',key:randomUUID()},a)).status,403)
  assert.equal((await call('audit',{},a)).status,403)
  assert.equal((await call('logout',{},a)).status,200)
  assert.equal((await call('state',{},a)).status,401)
})
test('HTTP hai phiên, idempotency và tải CSV UTF-8 BOM',async()=>{
  const a=await login('admin','QuanLy!2026'), b=await login('cashier','ThuNgan!2026')
  const start=await call('write',{op:'start',v:0,key:randomUUID(),opening:0},a)
  assert.equal(start.status,200)
  const open=c=>call('write',{op:'open',table_id:'T001',item_id:'M001',qty:1,key:randomUUID(),v:1},c)
  const pair=await Promise.all([open(a),open(b)])
  assert.deepEqual(pair.map(r=>r.status).sort(),[200,409])
  const s=await (await call('state',{},a)).json()
  assert.equal(s.orders.length,1)
  const p={key:randomUUID(),op:'pay',id:s.orders[0].id,v:2,amount:15000,method:'cash',tender:20000}
  const out=await Promise.all([call('write',p,b),call('write',p,b)])
  const response=await out[0].json()
  assert.deepEqual(response,await out[1].json())
  assert.equal(response.change,5000)
  const r=await call('csv',{from:s.day,to:s.day},a)
  assert.equal(r.status,200)
  const buf=Buffer.from(await r.arrayBuffer())
  assert.equal(buf.subarray(0,3).toString('hex'),'efbbbf')
  assert.equal(buf.toString().trim().split('\n').length,2)
  assert.match(buf.toString(),/15000/)
})
test('Supabase adapter dùng JWT người dùng, publishable key, ánh xạ lỗi PostgREST (giả lập HTTP)',async()=>{
  const env={SUPABASE_URL:'https://example.supabase.co',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_test'}
  const seen=[]
  const api=cloud(env,async(url,o)=>{
    seen.push({url,...o})
    if(url.includes('grant_type'))return Response.json({access_token:'userjwt'})
    return Response.json({code:'PT409',message:'Xung đột'},{status:409})
  })
  const login=await api.login('a','b')
  await assert.rejects(api.rpc(login.access_token,'state',{}),e=>e.status===409)
  assert.equal(seen[1].headers.Authorization,'Bearer userjwt')
  assert.equal(seen[1].headers.apikey,'sb_publishable_test')
  assert.deepEqual(JSON.parse(seen[1].body),{action:'state',p:{}})
  assert.throws(()=>cloud({...env,SUPABASE_PUBLISHABLE_KEY:'sb_secret_no'}))
})
test('Hai chi nhánh độc lập dữ liệu, tách phiên, chặn mã lạ',async()=>{
  process.env.POS_BRANCHES=JSON.stringify([{id:'ct',name:'CT'},{id:'hcm',name:'HCM'}])
  const send=(site,action,p={},cookie='')=>fetch(url+'/api/pos',{method:'POST',
    headers:{'X-POS':'1','X-POS-Branch':site,'Content-Type':'application/json',cookie},body:JSON.stringify({action,p})})
  const session=async site=>(await send(site,'login',{email:'admin',password:'QuanLy!2026'})).headers.get('set-cookie').split(';')[0]
  const ct=await session('ct'),hcm=await session('hcm')
  assert.equal((await send('ct','write',{op:'start',key:randomUUID(),v:0,opening:100},ct)).status,200)
  assert.equal((await (await send('ct','state',{},ct)).json()).shift.opening,100)
  assert.equal((await (await send('hcm','state',{},hcm)).json()).shift,null)
  assert.equal((await send('hcm','state',{},ct.replace('pos-ct','pos-hcm'))).status,401)
  assert.equal((await send('other','state',{},ct)).status,400)
  delete process.env.POS_BRANCHES
})
test('Vercel thiếu cấu hình không được rơi về file demo',async()=>{
  process.env.VERCEL='1'
  delete process.env.SUPABASE_URL
  assert.equal((await call('login',{email:'admin',password:'QuanLy!2026'})).status,503)
})
