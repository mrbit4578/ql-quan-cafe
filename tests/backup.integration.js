import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {randomBytes} from 'node:crypto'
import {mkdtempSync,readFileSync,writeFileSync,rmSync,cpSync,appendFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {simulate,demo} from '../scripts/simulator.js'
import {query,wrangler,verifyQuery} from '../ops/cli.js'
import {tables} from '../ops/manifest.js'

async function fixture(){
  // Create real transactions using the Worker, then serialize the transient
  // D1 data to initialize the separate Wrangler CLI test instance.
  const {mf,dbs}=await simulate()
  try {
    let cookie='',v=0
    async function call(action,p){
      const r=await mf.dispatchFetch('http://127.0.0.1/api/pos',{method:'POST',
        headers:{'X-POS':'1',cookie,'Content-Type':'application/json'},body:JSON.stringify({action,p})})
      if(r.headers.get('set-cookie'))cookie=r.headers.get('set-cookie').split(';')[0]
      assert.equal(r.status,200)
      return r.json()
    }
    async function send(op,data){
      const r=await call('write',{op,v,key:crypto.randomUUID(),...data})
      v=r.v
      return r
    }
    await call('login',{email:'admin',password:demo.admin})
    await send('start',{opening:50000})
    const {id}=await send('open',{table_id:'T001',item_id:'M001',qty:2})
    await send('pay',{id,method:'cash',amount:15000,tender:20000})
    await send('print',{id})
    const literal=v=>typeof v==='string'?"'"+v.replaceAll("'","''")+"'":v??'NULL'
    const sql=[]
    for(const t of [...tables,'sessions']){
      const out=await dbs.ct.prepare('SELECT * FROM '+t).all()
      for(const row of out.results)
        sql.push('INSERT INTO '+t+' VALUES('+Object.values(row).map(literal).join(',')+');')
    }
    return sql.join('\n')
  } finally {await mf.dispose()}
}
test('Wrangler local D1 → R2 → D1 sạch, SHA/HMAC, không đưa phiên vào backup, chặn ghi đè',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'thu-xua-d1-'))
  process.env.BACKUP_SIGNING_KEY=randomBytes(32).toString('hex')
  const config=join(dir,'wrangler.toml')
  const args=['--local','--config',config,'--dir',dir]
  const v={config,local:true}
  function script(name,...extra){
    return execFileSync(process.execPath,['ops/'+name+'.js',...args,...extra],{encoding:'utf8',stdio:'pipe'})
  }
  try{
    cpSync('migrations',join(dir,'migrations'),{recursive:true})
    writeFileSync(config,`name = "thu-xua-integration"
compatibility_date = "2026-06-01"
[[d1_databases]]
binding = "SOURCE"
database_name = "source"
database_id = "00000000-0000-0000-0000-000000000003"
[[d1_databases]]
binding = "RESTORED"
database_name = "restored"
database_id = "00000000-0000-0000-0000-000000000004"
`)
    for(const name of ['SOURCE','RESTORED'])wrangler(v,'d1','migrations','apply',name)
    const file=join(dir,'fixture.sql')
    writeFileSync(file,await fixture())
    wrangler(v,'d1','execute','SOURCE','--file',file,'--yes')
    const source=query(v,'SOURCE',verifyQuery)
    assert.equal(source.sessions,1)
    const bucket='thu-xua-test'
    const {key}=JSON.parse(script('backup','--database','SOURCE','--bucket',bucket))
    const restore=['--key',key,'--target','RESTORED']
    const sql=join(dir,key)
    assert.doesNotMatch(readFileSync(sql,'utf8'),/INSERT INTO "sessions"/i)
    appendFileSync(sql,'-- corrupt')
    assert.throws(()=>script('restore',...restore),/checksum/)
    const result=JSON.parse(script('restore',...restore,'--bucket',bucket))
    assert.deepEqual(result,{key,verified:true,...source,sessions:0})
    assert.equal(result.net,15000)
    assert.equal(result.serving,1)
    console.log('Restored',JSON.stringify(result))
    const restored=JSON.parse(script('backup','--database','RESTORED'))
    assert.equal(restored.sha256,JSON.parse(readFileSync(sql+'.json')).sha256)
    assert.throws(()=>script('restore','--target','RESTORED','--key',restored.key),/Đích có dữ liệu/)
  } finally{rmSync(dir,{recursive:true,force:true})}
})
