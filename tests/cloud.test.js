import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Miniflare,convertV4MiniflareOptions as options} from 'miniflare'
import {build} from 'esbuild'
import {createHash,randomBytes} from 'node:crypto'
import {getExport} from '../ops/scheduled.js'
import {sign,tables} from '../ops/manifest.js'
import {delayFor} from '../public/poll.js'
import {csv,dayAt} from '../src/shared.js'
test('D1 export API mô phỏng polling bookmark, không gửi token tới URL ký',async()=>{
  let calls=0
  const fetcher=async(url,options)=>{
    calls++
    if(calls===3){
      assert.equal(options.headers.Authorization,undefined)
      return new Response('OK')
    }
    assert.equal(options.headers.Authorization,'Bearer testing')
    const b=JSON.parse(options.body)
    assert.deepEqual(b.dump_options.tables,tables)
    assert.ok(!b.dump_options.tables.includes('sessions'))
    assert.equal(b.current_bookmark,calls===1?undefined:'pos-01')
    return Response.json({success:true,result:calls===1?{status:'active',at_bookmark:'pos-01'}:
      {status:'complete',result:{signed_url:'https://dummy.example/d1'}}})
  }
  const response=await getExport({D1_EXPORT_TOKEN:'testing',ACCOUNT_ID:'a'.repeat(32),SOURCE_D1_ID:crypto.randomUUID()},
    fetcher,async()=>{})
  assert.equal(calls,3)
  assert.equal(await response.text(),'OK')
})
test('Cron Worker workerd nhận stream SQL thử, ghi bucket R2 Miniflare, đối chiếu checksum và chữ ký',async()=>{
  const secret=randomBytes(32).toString('hex')
  const script=(await build({stdin:{resolveDir:process.cwd(),contents:`
    import {saveExport} from './ops/scheduled.js'
    export default {async fetch(req,env){
      try{
        // Drain the synthetic HTTP test request before simulating an oversize upstream response.
        const stream=Number(req.headers.get('Content-Length'))>3000000?await req.arrayBuffer():req.body
        const input=new Response(stream,{headers:{'Content-Length':req.headers.get('Content-Length')}})
        return Response.json(await saveExport(env,input))
      } catch(e){return new Response(e.message,{status:400})}
    }}`},bundle:true,write:false,format:'esm',platform:'browser'})).outputFiles[0].text
  const mf=new Miniflare(options({name:'cron',modules:true,script,compatibilityDate:'2026-06-01',r2Buckets:['VAULT'],
    bindings:{BRANCH:'test',MAX_BYTES:'3000000',BACKUP_SIGNING_KEY:secret}}))
  try{
    const sql="INSERT INTO orders VALUES('Thử nghiệm');\n".repeat(26000)
    const r=await mf.dispatchFetch('https://cron.example/',{method:'POST',body:sql})
    const text=await r.text()
    assert.equal(r.status,200,text)
    const info=JSON.parse(text)
    const b=await mf.getR2Bucket('VAULT')
    assert.equal(await (await b.get(info.key)).text(),sql)
    const ref=await sign(info.key,Buffer.byteLength(sql),createHash('sha256').update(sql).digest('hex'),secret)
    assert.deepEqual(info,ref)
    assert.deepEqual(await (await b.get(info.key+'.json')).json(),ref)
    const big=await mf.dispatchFetch('https://cron.example/',{method:'POST',body:sql.repeat(4)})
    assert.equal(big.status,400)
    assert.equal((await b.list()).objects.length,2)
  }finally{await mf.dispose()}
})
test('Lịch polling chủ động, nghỉ, lỗi và giờ cắt tùy chọn',()=>{
  assert.equal(delayFor('floor',true,0,0),10000)
  assert.equal(delayFor('floor',false,0,0),60000)
  assert.equal(delayFor('admin',true,0,0),30000)
  assert.equal(delayFor('floor',true,120000,0),60000)
  assert.deepEqual([1,2,3,4,5].map(i=>delayFor('floor',true,0,i)),[15000,30000,60000,120000,120000])
  assert.equal(dayAt('2026-12-15T19:00:00Z','03:00'),'2026-12-15')
})
test('CSV BOM giữ dấu tiếng Việt, vô hiệu công thức, nháy kép và xuống dòng',()=>{
  const s=csv([['=cmd','   @x','\tfoo','＋1','-12',-12,'Cà"phê\nc']])
  assert.equal(s,"\uFEFF\"'=cmd\",\"'   @x\",\"'\tfoo\",\"'＋1\",\"'-12\",\"-12\",\"Cà\"\"phê\nc\"\r\n")
})
