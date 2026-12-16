import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {simulate} from './simulator.js'
const {mf}=await simulate({persist:process.env.POS_EPHEMERAL!=='1'})
const port=Number(process.env.PORT||3000)
const base='http://127.0.0.1:'+port
const server=createServer(async(req,res)=>{
  try {
    const url=new URL(req.url,base)
    if(url.pathname==='/api/pos'){
      const buffers=[]
      let n=0
      for await(const chunk of req){
        if((n+=chunk.length)>16384)return res.writeHead(413).end()
        buffers.push(chunk)
      }
      const headers=new Headers(req.headers)
      for(const key of ['connection','transfer-encoding','host','content-length','accept-encoding'])headers.delete(key)
      const r=await mf.dispatchFetch(base+url.pathname,{method:req.method,headers,
        ...(req.method==='POST'?{body:Buffer.concat(buffers)}:{})})
      res.writeHead(r.status,Object.fromEntries(r.headers))
      return res.end(Buffer.from(await r.arrayBuffer()))
    }
    const file=url.pathname==='/'?'index.html':url.pathname.slice(1)
    if(!['index.html','app.js','style.css','logo.svg','receipt.js','report.js','poll.js'].includes(file))
      return res.writeHead(404).end()
    const type={js:'text/javascript',html:'text/html',css:'text/css',svg:'image/svg+xml'}[file.split('.')[1]]
    res.setHeader('Content-Type',type+'; charset=utf-8')
    res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
    res.end(await readFile('public/'+file))
  }catch(e){console.error(e);res.writeHead(500).end()}
})
server.listen(port,'127.0.0.1',()=>console.log(base))
for(const signal of ['SIGINT','SIGTERM'])process.once(signal,async()=>{server.close();await mf.dispose();process.exit(0)})
