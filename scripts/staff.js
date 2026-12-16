import {randomBytes,randomUUID} from 'node:crypto'
import {verifier} from '../worker/auth.js'
import {pathToFileURL} from 'node:url'
import {mkdirSync,writeFileSync} from 'node:fs'

const quote=s=>"'"+s.replaceAll("'","''")+"'"
export async function makeStaff(email,role,name,secret=randomBytes(24).toString('base64url')){
  if(!['admin','cashier','waiter'].includes(role)||!name?.trim()||!email?.trim()||
    /[\x00-\x1F]/.test(email+name)||name.length>120||email.length>200)throw Error('Thông tin nhân viên không hợp lệ')
  email=email.trim().toLowerCase()
  const salt=randomBytes(16).toString('hex')
  const values=[randomUUID(),email,name,role,salt,await verifier(salt,secret)]
  return {secret,sql:`INSERT INTO staff(id,email,name,role,salt,verifier) VALUES (${values.map(quote).join(',')})
ON CONFLICT(email) DO UPDATE SET name=excluded.name,role=excluded.role,salt=excluded.salt,verifier=excluded.verifier,active=1;
DELETE FROM sessions WHERE staff_id=(SELECT id FROM staff WHERE email=${quote(email)});
`}
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  const [email,role,name]=process.argv.slice(2)
  if(!/^[^@ ]+@[^@ ]+\.[^@ ]+$/.test(email||''))throw Error('npm run staff -- email role "Tên nhân viên"')
  const {sql,secret}=await makeStaff(email,role,name)
  mkdirSync('.private',{recursive:true,mode:0o700})
  const path='.private/staff-'+Date.now()+'.sql'
  writeFileSync(path,sql,{flag:'wx',mode:0o600})
  console.log('Mật khẩu ngẫu nhiên chỉ hiển thị lần này\n'+secret+'\nTệp SQL cấp hoặc đặt lại tài khoản\n'+path)
}
