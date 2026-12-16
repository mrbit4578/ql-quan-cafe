import {objectKey,sign,hex,tables} from './manifest.js'

// Isolated cron Worker. The sale API never receives a Cloudflare management token.
export async function getExport(env,request=fetch,pause=ms=>new Promise(resolve=>setTimeout(resolve,ms))){
  if(!/^[a-f0-9]{32}$/i.test(env.ACCOUNT_ID)||!/^[a-f0-9-]{36}$/i.test(env.SOURCE_D1_ID)||!env.D1_EXPORT_TOKEN)
    throw Error('Kiểm tra tài khoản, database và token sao lưu')
  const url=`https://api.cloudflare.com/client/v4/accounts/${env.ACCOUNT_ID}/d1/database/${env.SOURCE_D1_ID}/export`
  let bookmark
  for(let i=0;i<35;i++){
    const r=await request(url,{method:'POST',headers:{Authorization:'Bearer '+env.D1_EXPORT_TOKEN,'Content-Type':'application/json'},
      body:JSON.stringify({output_format:'polling',current_bookmark:bookmark,dump_options:{tables,no_schema:true,compatibility:'d1'}})})
    if(!r.ok)throw Error('D1 export HTTP '+r.status)
    const {success,result}=await r.json()
    if(!success||result?.status==='error')throw Error('D1 export bị từ chối')
    if(result.status==='complete'){
      const signed=new URL(result.result.signed_url)
      if(signed.protocol!=='https:')throw Error('URL export không hợp lệ')
      const stream=await request(signed,{headers:{'Accept-Encoding':'identity'}})
      if(!stream.ok || !stream.body)throw Error('Không tải được bản xuất')
      return stream
    }
    bookmark=result.at_bookmark||result.current_bookmark||bookmark
    if(!bookmark)throw Error('D1 không cấp bookmark')
    await pause(Math.min(8000,1000*(i+1)))
  }
  throw Error('D1 export chưa xong, kiểm tra lịch sao lưu')
}
export async function saveExport(env,response){
  const key=objectKey(env.BRANCH)
  const size=Number(response.headers.get('Content-Length'))
  if(!Number.isSafeInteger(size)||size<1||size>Number(env.MAX_BYTES||350000000)||!['identity',null].includes(response.headers.get('Content-Encoding')))
    throw Error('Bản xuất không có độ dài hợp lệ hoặc vượt ngưỡng. Dùng CLI sao lưu.')
  const hash=new crypto.DigestStream('SHA-256')
  const channel=new FixedLengthStream(size)
  const [toHash,toR2]=response.body.tee()
  const [written]=await Promise.all([
    env.VAULT.put(key,channel.readable,{httpMetadata:{contentType:'application/sql'}}),
    toR2.pipeTo(channel.writable),toHash.pipeTo(hash)
  ])
  if(written?.size!==size)throw Error('Kích thước R2 không khớp')
  const manifest=await sign(key,size,hex(await hash.digest),env.BACKUP_SIGNING_KEY)
  await env.VAULT.put(key+'.json',JSON.stringify(manifest),{httpMetadata:{contentType:'application/json'}})
  return manifest
}
export default {
  async scheduled(_event,env){
    if(!/^[a-fA-F0-9]{64}$/.test(env.BACKUP_SIGNING_KEY||''))throw Error('Thiếu khóa ký')
    const info=await saveExport(env,await getExport(env))
    console.log('Backup OK',info.key,info.size)
  }
}
