import {check} from '../src/shared.js'

const hex=bytes=>Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('')
export async function digest(s){
  return hex(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)))
}
// Staff secrets come only from the offline generator (192 random bits).
// The verifier is for random access keys, never for human-picked passwords.
export const verifier=(salt,password)=>digest('thu-xua/staff/v1/'+salt+'/'+password)
export function sitesFor(env){
  const sites=JSON.parse(env.SITES||'[{"id":"main","name":"Thu Xưa","binding":"DB"}]')
  check(Array.isArray(sites)&&sites.length>0&&
    sites.every(s=>/^[a-z0-9-]{1,32}$/.test(s.id)&&s.name&&/^DB(_[A-Z0-9_]+)?$/.test(s.binding)&&env[s.binding])&&
    new Set(sites.map(s=>s.id)).size===sites.length&&new Set(sites.map(s=>s.binding)).size===sites.length,
    'Kiểm tra lại cấu hình chi nhánh',503)
  return sites
}
export async function authFor(req,env,site,cx,action,p,headers){
  const name='pos-'+site.id
  const token=(req.headers.get('cookie')||'').split(/;\s*/).find(x=>x.startsWith(name+'='))?.slice(name.length+1)
  const cookie=(value,ttl)=>headers.set('Set-Cookie',name+'='+value+'; Max-Age='+ttl+
    '; Path=/api; HttpOnly; SameSite=Strict'+(new URL(req.url).protocol==='https:'?'; Secure':''))
  if(action==='login'){
    if(env.LOGIN_LIMIT){
      const {success}=await env.LOGIN_LIMIT.limit({key:site.id+':'+(req.headers.get('CF-Connecting-IP')||'local')})
      check(success,'Quá nhiều lần đăng nhập. Thử lại sau ít phút.',429)
    }
    check(typeof p.email==='string' && typeof p.password==='string' && p.password.length<=256 && p.email.length<=200)
    const user=await cx.one('SELECT id,salt,verifier FROM staff WHERE email=? AND active=1',p.email.trim().toLowerCase())
    const actual=await verifier(user?.salt||'missing',p.password)
    check(user && crypto.subtle.timingSafeEqual(new TextEncoder().encode(actual),new TextEncoder().encode(user.verifier)),
      'Sai tài khoản hoặc mật khẩu',401)
    const secret=hex(crypto.getRandomValues(new Uint8Array(32)))
    const [_,rows]=await cx.batch([
      ['DELETE FROM sessions WHERE rowid IN (SELECT rowid FROM sessions WHERE expires<=unixepoch() LIMIT 20)'],
      [`INSERT INTO sessions(digest,staff_id,expires)
        SELECT ?,id,unixepoch()+43200 FROM staff WHERE id=? AND active=1 AND verifier=? RETURNING staff_id`,
        await digest(secret),user.id,user.verifier]
    ])
    check(rows.length===1,'Tài khoản đã thay đổi',401)
    cookie(secret,43200)
    return
  }
  if(action==='logout'){
    if(token)await cx.all('DELETE FROM sessions WHERE digest=?',await digest(token))
    cookie('',0)
    return
  }
  check(token && /^[a-f0-9]{64}$/.test(token),'Vui lòng đăng nhập',401)
  const hash=await digest(token)
  const row=await cx.one(`SELECT u.id,u.name,u.role,c.v,c.catalog_v,c.cutoff
    FROM sessions s JOIN staff u ON s.staff_id=u.id JOIN control c ON c.id=1
    WHERE s.digest=? AND s.expires>unixepoch() AND u.active=1`,hash)
  check(row,'Phiên đã hết hạn hoặc bị khóa',401)
  const {id,name:display,role,...header}=row
  return {me:{id,name:display,role},digest:hash,header}
}
