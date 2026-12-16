import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import handler from './api/pos.js'
import {pathToFileURL} from 'node:url'
const files={'/':'index.html','/app.js':'app.js','/style.css':'style.css','/receipt.js':'receipt.js','/logo.svg':'logo.svg'}
export function server(){
  return createServer(async(req,res)=>{
    const path=req.url.split('?')[0]
    res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
    if(path==='/api/pos') return handler(req,res)
    if(Object.hasOwn(files,path) && req.method==='GET'){
      try {
        const f=files[path]
        const type={html:'text/html',js:'text/javascript',css:'text/css',svg:'image/svg+xml'}[f.split('.')[1]]
        res.setHeader('Content-Type',type+'; charset=utf-8')
        return res.end(await readFile(new URL('./public/'+f,import.meta.url)))
      } catch {}
    }
    res.writeHead(404).end()
  })
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const port=Number(process.env.PORT||3000)
  server().listen(port,'127.0.0.1',()=>console.log('http://127.0.0.1:'+port))
}
