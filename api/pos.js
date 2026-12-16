import {randomBytes,createHash,timingSafeEqual} from 'node:crypto'
import {branches} from '../src/branches.js'
import {fileRPC,dbPath} from '../src/file.js'
import {cloud} from '../src/supabase.js'
import {check,range,summarize,exportReport} from '../src/shared.js'

const sessions=new Map()
const hash=x=>createHash('sha256').update(x).digest()
const accounts={admin:'QuanLy!2026',cashier:'ThuNgan!2026',waiter:'PhucVu!2026'}
function readCookies(req) {
  return Object.fromEntries((req.headers.cookie||'').split(/;\s*/).map(s=>{
    const i=s.indexOf('=')
    return [s.slice(0,i),s.slice(i+1)]
  }))
}
async function readBody(req) {
  check(req.headers['content-type']?.split(';')[0]==='application/json' &&
    req.headers['x-pos']==='1' && !['cross-site','same-site'].includes(req.headers['sec-fetch-site']),'Yêu cầu bị từ chối',403)
  check(!(Number(req.headers['content-length'])>16384),'Quá lớn',413)
  let data=req.body
  if(data===undefined) {
    const chunks=[]
    let n=0
    for await(const chunk of req) {
      n+=chunk.length
      check(n<=16384,'Quá lớn',413)
      chunks.push(chunk)
    }
    data=Buffer.concat(chunks).toString()
  }
  if(typeof data==='string') {
    try {data=JSON.parse(data)} catch {check(false)}
  }
  check(data && typeof data==='object' && !Array.isArray(data))
  return data
}
export default async function handler(req,res) {
  res.setHeader('Content-Type','application/json; charset=utf-8')
  res.setHeader('Cache-Control','private, no-store')
  res.setHeader('X-Content-Type-Options','nosniff')
  try {
    check(req.method==='POST','Chỉ nhận POST',405)
    const {action,p={}}=await readBody(req)
    check(p && typeof p==='object' && !Array.isArray(p))
    const hosted=!!process.env.VERCEL || process.env.NODE_ENV==='production'
    const local=!hosted && (process.env.POS_MODE??'file')==='file'
    const sites=branches(process.env)
    const which=req.headers['x-pos-branch']||sites[0].id
    const site=sites.find(b=>b.id===which)
    check(site,'Chi nhánh không tồn tại',400)
    const remote=local?null:cloud(site.env)
    const suffix=process.env.POS_BRANCHES?'-'+site.id:''
    const file=suffix?dbPath()+'.'+site.id:dbPath()
    const cookies=readCookies(req)
    let token=cookies['pos'+suffix]
    const renew=cookies['renew'+suffix]
    const set=(a='',b='',ttl=0)=>{
      const flags='; HttpOnly; Path=/api; SameSite=Strict'+(hosted?'; Secure':'')
      res.setHeader('Set-Cookie',['pos'+suffix+'='+a+'; Max-Age='+ttl+flags,'renew'+suffix+'='+b+'; Max-Age='+(b?43200:0)+flags])
      token=a
    }
    const use=s=>set(s.access_token,s.refresh_token,Math.max(1,s.expires_in-60))
    const send=x=>res.end(JSON.stringify(x))
    if(action==='mode') return send({local,...(local?{demo:accounts}:{}),branches:sites.map(({id,name})=>({id,name}))})
    if(action==='logout') {
      sessions.delete(token)
      if(remote && token) await remote.logout(token).catch(()=>{})
      set()
      return send({ok:true})
    }
    if(action==='login') {
      check(typeof p.email==='string' && typeof p.password==='string')
      if(remote) use(await remote.login(p.email.trim(),p.password))
      else {
        const role=p.email.trim().split('@')[0].toLowerCase()
        check(Object.hasOwn(accounts,role) && timingSafeEqual(hash(accounts[role]),hash(p.password)),'Sai tài khoản hoặc mật khẩu',401)
        for(const [k,s] of sessions) if(s.until<Date.now()) sessions.delete(k)
        set(randomBytes(32).toString('hex'),'',43200)
        sessions.set(token,{branch:site.id,me:{id:role,name:role,role},until:Date.now()+43200000})
      }
      return send({ok:true})
    }
    check(['state','report','csv','audit','bill','write'].includes(action))
    const query=action==='csv'?'report':action
    if(query==='report') range(p)
    let data
    if(remote) {
      if(!token && renew) use(await remote.refresh(renew))
      check(token,'Vui lòng đăng nhập',401)
      try {data=await remote.rpc(token,query,p)}
      catch(e) {
        if(e.status!==401 || !renew) throw e
        use(await remote.refresh(renew))
        data=await remote.rpc(token,query,p)
      }
    } else {
      const s=sessions.get(token)
      check(s?.branch===site.id && s.until>Date.now(),'Vui lòng đăng nhập',401)
      data=fileRPC(s.me,query,p,file)
    }
    if(query==='report') data=summarize(data)
    if(action==='csv') {
      res.setHeader('Content-Type','text/csv; charset=utf-8')
      res.setHeader('Content-Disposition','attachment; filename="doanh-thu.csv"')
      return res.end(exportReport(data,p.mode))
    }
    return send(data)
  } catch(e) {
    res.statusCode=e.status||500
    res.end(JSON.stringify({error:e.status?e.message:'Lỗi hệ thống hoặc mất kết nối dữ liệu'}))
  }
}
