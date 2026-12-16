import test,{before,after} from 'node:test'
import assert from 'node:assert/strict'
import {promisify} from 'node:util'
import {execFile} from 'node:child_process'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {contract} from './contract.js'
const exec=promisify(execFile)
if(process.env.CAFE_TEST_PG!=='1') throw Error('Set CAFE_TEST_PG=1 only for an isolated test cluster')
const db='pos_'+Date.now(), clone=db+'_restore'
const tmp=mkdtempSync(join(tmpdir(),'pospg-'))
const run=async(bin,args,d=db)=>(await exec(bin,args,{env:{...process.env,PGDATABASE:d,BACKUP_DIR:tmp}})).stdout.trim()
const psql=(sql,d)=>run('psql',['-XqAt','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose','-c',sql],d)
const file=(f,d)=>run('psql',['-XqAt','-v','ON_ERROR_STOP=1','-f',f],d)
const ids={admin:'e71cc853-0000-4000-8000-000000000001',cashier:'e71cc853-0000-4000-8000-000000000002',waiter:'e71cc853-0000-4000-8000-000000000003',unknown:'e71cc853-0000-4000-8000-000000000004'}
const as=role=>"set role authenticated; set request.jwt.claim.sub='"+ids[role]+"';"
async function rpc(action,p={},role='admin',d=db) {
  const encoded=Buffer.from(JSON.stringify(p)).toString('base64')
  try {
    return JSON.parse(await psql(as(role)+"select public.cafe_rpc('"+action+"',convert_from(decode('"+encoded+"','base64'),'UTF8')::jsonb)",d))
  } catch(e) {
    e.status=Number(e.stderr.match(/PT(\d{3})/)?.[1])
    if(!e.status) console.error(e.stderr)
    throw e
  }
}
const created=[]
before(async()=>{
  for(const d of [db,clone]) {
    await run('createdb',[d],'postgres')
    created.push(d)
    await file('tests/bootstrap.sql',d)
  }
  for(const f of ['001_migration','002_seed','002_seed','003_api']) await file('sql/'+f+'.sql')
  for(const r of ['admin','cashier','waiter']) await psql("insert into cafe.members values('"+ids[r]+"','"+r+"','"+r+"',true)")
})
after(async()=>{
  for(const d of created) await run('dropdb',[d],'postgres')
  rmSync(tmp,{recursive:true,force:true})
})
contract(rpc)
test('Postgres RLS, cấm ghi trực tiếp, chặn tài khoản không có quyền',async()=>{
  assert.equal(await psql(as('waiter')+'select count(*) from cafe.members'),'1')
  await assert.rejects(psql(as('admin')+'delete from cafe.orders'),/42501/)
  await assert.rejects(psql(as('admin')+'select * from cafe.payments'),/42501/)
  await assert.rejects(psql("set role anon;select public.cafe_rpc('state','{}')"),/42501/)
  await assert.rejects(rpc('state',{},'unknown'),e=>e.status===403)
  for(const stmt of ["update cafe.shifts set opening=0 where closed_at is not null","update cafe.orders set paid=0 where status='PAID'",
    "delete from cafe.payments","delete from cafe.audit_log","update cafe.order_items set price=1"])
    await assert.rejects(psql(stmt),/PT409/)
})
test('Postgres 01:59:59 và 02:00 Việt Nam',async()=>{
  assert.equal(await psql("select cafe.day_at('2026-12-15 18:59:59+00','02:00'),cafe.day_at('2026-12-15 19:00+00','02:00')"),'2026-12-15|2026-12-16')
})
test('pg_dump ngoài DB, khôi phục DB mới và kiểm tra toàn bộ bảng cùng quyền RPC',async()=>{
  const f=await run('sh',['ops/dump.sh'])
  const restore=()=>run('sh',['ops/restore.sh',join(tmp,f)],clone)
  await restore()
  const tables=(await psql("select tablename from pg_tables where schemaname='cafe' order by 1")).split('\n')
  for(const t of tables) {
    const sql="select md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r))::text,'')) from cafe."+t+" r"
    assert.equal(await psql(sql),await psql(sql,clone),t)
  }
  assert.deepEqual(await rpc('state'),await rpc('state',{},'admin',clone))
  await assert.rejects(psql(as('waiter')+"delete from cafe.orders",clone),/42501/)
  await assert.rejects(restore(),/already has cafe/)
})
test('Node HTTP → giả lập Auth/PostgREST → RPC thật, refresh JWT, RLS, ghi tiền và đọc CSV',async()=>{
  const {server}=await import('../server.js')
  const app=server(), original=globalThis.fetch
  const beforeEnv={...process.env}
  const base='https://test.invalid'
  let renewed=0
  try {
    delete process.env.POS_BRANCHES
    Object.assign(process.env,{VERCEL:'1',POS_MODE:'supabase',SUPABASE_URL:base,SUPABASE_PUBLISHABLE_KEY:'sb_publishable_test'})
    globalThis.fetch=async(url,opts)=>{
      if(!url.startsWith(base+'/'))return original(url,opts)
      assert.equal(opts.headers.apikey,'sb_publishable_test')
      const data=JSON.parse(opts.body)
      if(url.endsWith('grant_type=password'))return Response.json({access_token:'expired',refresh_token:'refresh-me',expires_in:60})
      if(url.endsWith('grant_type=refresh_token')) {
        assert.equal(data.refresh_token,'refresh-me')
        renewed++
        return Response.json({access_token:'cashier',refresh_token:'new',expires_in:3600})
      }
      assert.equal(url,base+'/rest/v1/rpc/cafe_rpc')
      const auth=opts.headers.Authorization
      if(auth==='Bearer expired')return Response.json({code:'PGRST301'},{status:401})
      assert.equal(auth,'Bearer cashier')
      try {return Response.json(await rpc(data.action,data.p,'cashier'))}
      catch(e){if(!e.status)throw e;return Response.json({code:'PT'+e.status,message:'Từ chối'},{status:e.status})}
    }
    await new Promise(resolve=>app.listen(0,'127.0.0.1',resolve))
    const url='http://127.0.0.1:'+app.address().port+'/api/pos'
    let cookie=''
    async function post(action,p={}) {
      const r=await original(url,{method:'POST',headers:{'X-POS':'1','Content-Type':'application/json',cookie},
        body:JSON.stringify({action,p})})
      const set=r.headers.getSetCookie()
      if(set.length) {
        for(const line of set)assert.match(line,/HttpOnly.*Secure/)
        cookie=set.map(l=>l.split(';')[0]).join('; ')
      }
      return r
    }
    assert.deepEqual(await (await post('mode')).json(),{local:false,branches:[{id:'main',name:'Quầy chính'}]})
    assert.equal((await post('login',{email:'test@sample.invalid',password:'test'})).status,200)
    const s=await (await post('state')).json()
    assert.equal(renewed,1)
    assert.equal(s.me.role,'cashier')
    assert.equal((await post('audit')).status,403)
    const open=await (await post('write',{v:s.v,key:crypto.randomUUID(),op:'open',table_id:'T004',item_id:'M002',qty:2})).json()
    const b=await (await post('bill',{id:open.id})).json()
    assert.equal(b.total,20000)
    const p={op:'pay',id:b.id,v:open.v,key:crypto.randomUUID(),method:'cash',amount:b.total,tender:50000}
    const e=await (await post('write',p)).json()
    assert.equal(e.change,30000)
    assert.deepEqual(await (await post('write',p)).json(),e)
    const csv=await (await post('csv',{from:s.day,to:s.day})).text()
    assert.ok(csv.includes(b.number))
    assert.equal(csv.split(b.number).length,2)
  } finally {
    app.close()
    globalThis.fetch=original
    for(const k of ['POS_BRANCHES','VERCEL','POS_MODE','SUPABASE_URL','SUPABASE_PUBLISHABLE_KEY']) {
      if(beforeEnv[k]===undefined)delete process.env[k]
      else process.env[k]=beforeEnv[k]
    }
  }
})
