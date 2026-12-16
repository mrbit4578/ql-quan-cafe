import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {createReadStream} from 'node:fs'
import {parseArgs} from 'node:util'
import {resolve} from 'node:path'
import {sign} from './manifest.js'
export function options(){
  const {values:v}=parseArgs({options:{
    remote:{type:'boolean'},local:{type:'boolean'},config:{type:'string'},dir:{type:'string',default:'.backups'},
    database:{type:'string'},bucket:{type:'string'},target:{type:'string'},key:{type:'string'}
  }})
  if(!!v.remote===!!v.local)throw Error('Chọn đúng một trong --local hoặc --remote')
  if(v.bucket!==undefined&&!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(v.bucket))throw Error('Tên bucket không hợp lệ')
  if(!/^[a-fA-F0-9]{64}$/.test(process.env.BACKUP_SIGNING_KEY||''))throw Error('Kiểm tra BACKUP_SIGNING_KEY')
  return v
}
export function wrangler(v,...args){
  const argv=[resolve('node_modules/wrangler/bin/wrangler.js'),...args,v.remote?'--remote':'--local']
  if(v.config)argv.push('--config',v.config)
  return execFileSync(process.execPath,argv,{encoding:'utf8',maxBuffer:8*1024*1024,stdio:['ignore','pipe','inherit'],
    env:{...process.env,WRANGLER_HIDE_BANNER:'true',WRANGLER_SEND_METRICS:'false'}})
}
export async function fingerprint(path,key){
  const hash=createHash('sha256')
  let size=0
  for await(const chunk of createReadStream(path)){size+=chunk.length;hash.update(chunk)}
  if(!size)throw Error('Bản xuất trống')
  return sign(key,size,hash.digest('hex'),process.env.BACKUP_SIGNING_KEY)
}
export function query(v,name,sql){
  const data=JSON.parse(wrangler(v,'d1','execute',name,'--json','--command',sql))
  if(!data[0]?.success)throw Error('Không đọc được D1')
  return data[0].results[0]
}
export const verifyQuery=`SELECT
 (SELECT v FROM control WHERE id=1) AS version,
 (SELECT count(*) FROM audit_log) AS audit,
 (SELECT count(*) FROM menu_items) AS dishes,
 (SELECT json_array_length(body,'$.tables') FROM catalog WHERE id=1) AS desks,
 (SELECT count(*) FROM orders) AS tickets,
 (SELECT count(*) FROM orders WHERE open_table IS NOT NULL) AS serving,
 (SELECT coalesce(sum(json_extract(body,'$.amount')),0) FROM payments) AS net,
 (SELECT count(*) FROM sessions) AS sessions,
 (SELECT count(*) FROM pragma_foreign_key_check) AS broken_fk`
