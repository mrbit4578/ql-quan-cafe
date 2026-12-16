import test,{after} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {contract} from './contract.js'
import {seed} from '../src/seed.js'
import {fileRPC,backup,restore} from '../src/file.js'
import {localRPC} from '../src/local.js'
import {dayAt,csv,summarize} from '../src/shared.js'
const dir=mkdtempSync(join(tmpdir(),'pos-')), file=join(dir,'db.json')
const user=role=>({id:role,name:role,role})
writeFileSync(file,JSON.stringify(seed(seed())))
after(()=>rmSync(dir,{recursive:true,force:true}))
contract(async(action,p={},role='admin')=>fileRPC(user(role),action,p,file))
test('Sao lưu tự động, restore nguyên vẹn, từ chối tệp hỏng và ghi đè',()=>{
  const path=file+'.bak', dest=file+'.restore'
  assert.ok(readFileSync(file+'.'+new Date().toISOString().slice(0,10)+'.bak').length)
  backup(file,path)
  restore(path,dest)
  assert.deepEqual(readFileSync(file),readFileSync(dest))
  assert.throws(()=>restore(path,dest))
  const data=JSON.parse(readFileSync(path))
  data.text+=' '
  writeFileSync(path,JSON.stringify(data))
  assert.throws(()=>restore(path,dest+'2'),/Checksum/)
})
test('BOM CSV, công thức sau khoảng trắng, tab, nháy và xuống dòng',()=>{
  const s=csv([['=cmd','   @x','\tfoo','＋1','-12',-12,'a"b\nc']])
  assert.equal(s,"\uFEFF\"'=cmd\",\"'   @x\",\"'\tfoo\",\"'＋1\",\"'-12\",\"-12\",\"a\"\"b\nc\"\r\n")
})
test('Giờ cắt và hai lần thanh toán hai ngày kinh doanh khác nhau',()=>{
  const d=seed()
  const run=(op,args={},time='18:58:00')=>localRPC(d,user('admin'),'write',{op,v:d.v,key:'key-for-test-'+d.v,...args},'2026-12-15T'+time+'Z')
  run('start',{opening:1})
  const o=run('open',{item_id:'M001',table_id:'T001',qty:1})
  run('pay',{id:o.id,method:'bank',amount:7000},'18:59:59')
  run('pay',{id:o.id,method:'bank',amount:8000},'19:00:00')
  run('open',{item_id:'M002',table_id:'T001',qty:1},'19:00:01')
  assert.deepEqual(d.orders.map(o=>o.number),['20261215-0001','20261216-0001'])
  assert.equal(dayAt('2026-12-15T19:00:00Z','03:00'),'2026-12-15')
  const events=localRPC(d,user('admin'),'report',{from:'2026-12-15',to:'2026-12-16'})
  assert.deepEqual(summarize(events).days,{'2026-12-15':7000,'2026-12-16':8000})
})
