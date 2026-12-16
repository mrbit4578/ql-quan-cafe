import {check} from './shared.js'
export function cloud(env,fetcher=fetch) {
  const key=env.SUPABASE_PUBLISHABLE_KEY
  const base=env.SUPABASE_URL?.replace(/\/$/,'')
  check(/^https:\/\/[a-z0-9.-]+$/i.test(base) && key?.startsWith('sb_publishable_'),
    'Thiếu URL hoặc publishable key Supabase',503)
  async function call(path,data,token) {
    const headers={apikey:key,'Content-Type':'application/json'}
    if(token) headers.Authorization='Bearer '+token
    const r=await fetcher(base+path,{method:'POST',headers,body:JSON.stringify(data),
      signal:AbortSignal.timeout(15000),redirect:'error'})
    if(r.status===204) return null
    const b=await r.json()
    if(!r.ok) {
      if(path.startsWith('/auth')) {
        check(r.status!==429,'Thử lại sau ít phút',429)
        check(false,'Sai thông tin hoặc phiên đã hết hạn',401)
      }
      const status=({PT400:400,PT403:403,PT404:404,PT409:409,'42501':403,PGRST301:401})[b.code]||r.status
      check(false,/^PT4/.test(b.code)?b.message:status===401?'Cần đăng nhập lại':'Không thể xử lý yêu cầu dữ liệu',status)
    }
    return b
  }
  return {
    login:(email,password)=>call('/auth/v1/token?grant_type=password',{email,password}),
    refresh:refresh_token=>call('/auth/v1/token?grant_type=refresh_token',{refresh_token}),
    logout:token=>call('/auth/v1/logout?scope=local',{},token),
    rpc:(token,action,p)=>call('/rest/v1/rpc/cafe_rpc',{action,p},token)
  }
}
