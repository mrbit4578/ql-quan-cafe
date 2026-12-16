import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {tmpdir} from 'node:os'
import {fingerprint,options,query,wrangler,verifyQuery} from './cli.js'
import {tables} from './manifest.js'
const v=options(),key=v.key
if(!/^pos-v2\/[a-zA-Z0-9_-]+\/[a-zA-Z0-9.-]+\.sql$/.test(key||'') ||
    !/^[a-zA-Z0-9_-]+$/.test(v.target||'')||v.database)throw Error('Cần --key và --target tới DB đã migrate và chưa seed')
process.umask(0o077)
const temp=mkdtempSync(join(tmpdir(),'pos-restore-'))
try{
  const file=v.bucket?join(temp,'dump.sql'):resolve(v.dir,key)
  if(v.bucket){
    for(const suffix of ['.json',''])wrangler(v,'r2','object','get',v.bucket+'/'+key+suffix,'--file',file+suffix)
  }
  const info=JSON.parse(readFileSync(file+'.json','utf8'))
  const check=await fingerprint(file,key)
  if(!Object.keys(check).every(k=>check[k]===info[k]))throw Error('Sai chữ ký hoặc checksum. Dừng trước khi ghi D1.')
  const exists=[...tables,'sessions'].map(t=>'EXISTS(SELECT 1 FROM '+t+')').join(' OR ')
  if(query(v,v.target,'SELECT ('+exists+') AS busy').busy)throw Error('Đích có dữ liệu. Chỉ cho phép D1 trống.')
  // D1 import via Wrangler, not a sequence of public HTTP requests.
  wrangler(v,'d1','execute',v.target,'--yes','--file',file)
  const r=query(v,v.target,verifyQuery)
  if(r.version==null||r.version!==r.audit||!r.dishes||!r.desks||r.sessions!==0||r.broken_fk)
    throw Error('Đối soát DB khôi phục thất bại. Giữ nguyên DB nguồn.')
  console.log(JSON.stringify({key,verified:true,...r}))
} finally {rmSync(temp,{recursive:true,force:true})}
