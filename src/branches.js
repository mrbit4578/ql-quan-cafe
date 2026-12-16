import {check} from './shared.js'
export function branches(env) {
  if(!env.POS_BRANCHES) return [{id:'main',name:'Quầy chính',env}]
  const list=JSON.parse(env.POS_BRANCHES)
  check(Array.isArray(list) && list.length>0,'Cấu hình chi nhánh không hợp lệ',503)
  const ids=new Set(), urls=new Set()
  return list.map(({id,name,url,key})=>{
    check(typeof id==='string' && /^[a-z0-9-]{1,32}$/.test(id) && !ids.has(id) && typeof name==='string' && name.trim(),
      'Mã hoặc tên chi nhánh không hợp lệ',503)
    ids.add(id)
    if(url){
      const origin=new URL(url).origin
      check(!urls.has(origin),'Hai chi nhánh đang trỏ về cùng dự án',503)
      urls.add(origin)
    }
    return {id,name,env:{SUPABASE_URL:url,SUPABASE_PUBLISHABLE_KEY:key}}
  })
}
