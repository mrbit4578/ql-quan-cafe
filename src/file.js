import {readFileSync,writeFileSync,mkdirSync,renameSync,openSync,fsyncSync,closeSync,unlinkSync,existsSync} from 'node:fs'
import {resolve,dirname} from 'node:path'
import {randomUUID,createHash} from 'node:crypto'
import {seed} from './seed.js'
import {localRPC} from './local.js'
import {check} from './shared.js'

export const dbPath=()=>resolve(process.env.POS_FILE||'var/pos.json')
const hash=s=>createHash('sha256').update(s).digest('hex')
function atomic(file,text) {
  const tmp=file+'.'+randomUUID()
  const fd=openSync(tmp,'wx',0o600)
  try {writeFileSync(fd,text);fsyncSync(fd)}
  finally {closeSync(fd)}
  renameSync(tmp,file)
}
function backupText(text) {
  const db=JSON.parse(text)
  check(db.settings && db.audit?.length===db.v && Array.isArray(db.orders))
  return JSON.stringify({sha256:hash(text),text})
}
export function backup(source,target) {
  check(!existsSync(target),'Tệp đích đã tồn tại')
  atomic(target,backupText(readFileSync(source,'utf8')))
}
export function restore(source,target) {
  const {sha256,text}=JSON.parse(readFileSync(source,'utf8'))
  check(hash(text)===sha256,'Checksum sai')
  backupText(text)
  check(!existsSync(target),'Chỉ phục hồi vào tệp mới')
  writeFileSync(target,text,{flag:'wx',mode:0o600})
}
// No await inside the critical section. A second process fails closed.
export function fileRPC(me,action,p,path=dbPath()) {
  mkdirSync(dirname(path),{recursive:true,mode:0o700})
  const lock=path+'.lock'
  let fd
  try {
    try {fd=openSync(lock,'wx',0o600)}
    catch(e) {if(e.code==='EEXIST') check(false,'Tệp đang bận',503);throw e}
    const fresh=!existsSync(path)
    const db=fresh?seed():JSON.parse(readFileSync(path,'utf8'))
    const v=db.v
    const out=localRPC(db,me,action,p)
    if(fresh || db.v!==v) {
      const text=JSON.stringify(db)
      if(!fresh) {
        const pathBackup=path+'.'+new Date().toISOString().slice(0,10)+'.bak'
        if(!existsSync(pathBackup)) backup(path,pathBackup)
      }
      atomic(path,text)
    }
    return out
  } finally {
    if(fd!==undefined) {closeSync(fd);unlinkSync(lock)}
  }
}
