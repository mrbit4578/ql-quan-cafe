import {mkdirSync,writeFileSync} from 'node:fs'
import {dirname,resolve} from 'node:path'
import {options,wrangler,fingerprint,query} from './cli.js'
import {tables,objectKey} from './manifest.js'
const v=options(),source=v.database||'DB'
if(v.target||v.key)throw Error('Không dùng target/key khi sao lưu')
const key=objectKey(source),file=resolve(v.dir,key)
process.umask(0o077)
mkdirSync(dirname(file),{recursive:true,mode:0o700})
// Fail early on an uninitialised DB. Do not scan the sales history to perform a backup.
const s=query(v,source,'SELECT v FROM control WHERE id=1')
if(!s)throw Error('D1 chưa khởi tạo')
wrangler(v,'d1','export',source,'--no-schema',...tables.map(t=>'--table='+t),'--output',file,'--skip-confirmation')
const info=await fingerprint(file,key)
writeFileSync(file+'.json',JSON.stringify(info),{flag:'wx',mode:0o600})
if(v.bucket){
  // Manifest last. A SQL object without its authenticated manifest is not restorable.
  for(const suffix of ['','.json'])wrangler(v,'r2','object','put',v.bucket+'/'+key+suffix,'--file',file+suffix)
}
console.log(JSON.stringify({...info,bucket:v.bucket||null}))
