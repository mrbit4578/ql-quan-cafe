import {check} from '../src/shared.js'
import {authFor,sitesFor} from './auth.js'
import {connect} from './sql.js'
import {state,write,bill,audit,report} from './d1.js'

async function payload(req){
  check(req.method==='POST','Chỉ nhận POST',405)
  check(req.headers.get('X-POS')==='1' && req.headers.get('Content-Type')?.split(';')[0]==='application/json' &&
    !['cross-site','same-site'].includes(req.headers.get('Sec-Fetch-Site')),'Yêu cầu bị từ chối',403)
  check(!req.headers.has('Origin')||req.headers.get('Origin')===new URL(req.url).origin,'Sai nguồn gửi',403)
  check(Number(req.headers.get('Content-Length')||0)<=16384,'Nội dung quá dài',413)
  let len=0,text=''
  const decoder=new TextDecoder()
  if(req.body)for await(const chunk of req.body){
    len+=chunk.byteLength
    check(len<=16384,'Nội dung quá dài',413)
    text+=decoder.decode(chunk,{stream:true})
  }
  let data
  try {data=JSON.parse(text+decoder.decode())}catch{check(false)}
  check(data && typeof data.action==='string')
  const {action,p={}}=data
  check(p && typeof p==='object' && !Array.isArray(p))
  return {action,p,sync:data.sync}
}
export async function serve(req,env){
  const headers=new Headers({'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'})
  let cx
  const send=(r,status=200)=>{
    if(cx && env.LOCAL_STATS==='1')headers.set('X-D1-Stats',JSON.stringify(cx.stats))
    return Response.json(r,{status,headers})
  }
  try{
    check(new URL(req.url).pathname==='/api/pos','Không tìm thấy',404)
    const {action,p,sync}=await payload(req)
    const sites=sitesFor(env)
    if(action==='mode'){
      const demo=env.LOCAL_DEMO && new URL(req.url).hostname==='127.0.0.1'?JSON.parse(env.LOCAL_DEMO):null
      return send({local:!!demo,demo,branches:sites.map(({id,name})=>({id,name}))})
    }
    const site=sites.find(s=>s.id===(req.headers.get('X-POS-Branch')||sites[0].id))
    check(site,'Chi nhánh không tồn tại')
    cx=connect(env[site.binding])
    const auth=await authFor(req,env,site,cx,action,p,headers)
    if(!auth)return send({ok:true})
    const at=new Date().toISOString()
    switch(action){
      case 'state':return send(await state(cx,auth,p,at))
      case 'write':{
        check(!sync?.user || auth.me.id===sync.user,'Phiên làm việc đã thay đổi',401)
        const result=await write(cx,auth,p,at)
        if(!sync)return send(result)
        // A successful commit must remain successful if the optional refresh fails.
        try {
          const fresh=await state(cx,auth,{view:sync.view,user:sync.user,catalog_v:sync.catalog_v},at)
          return send({...result,snapshot:fresh})
        } catch {return send(result)}
      }
      case 'audit':return send(await audit(cx,auth.me,p))
      case 'bill':return send(await bill(cx,auth.me,p.id))
      case 'report':return send(await report(cx,auth.me,p))
      default:check(false,'Lệnh không tồn tại')
    }
  }catch(e){
    if(e.status)return send({error:e.message},e.status)
    console.error('POS internal error',e.name,String(e.message).slice(0,180))
    return send({error:'Dịch vụ dữ liệu tạm gián đoạn. Giữ mã và đối soát trước khi thu lại.'},503)
  }
}
export default {fetch:serve}
