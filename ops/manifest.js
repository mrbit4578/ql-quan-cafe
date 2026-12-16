// Keep session hashes out of archives. Import into a clean, migrated DB only.
export const tables=['staff','control','catalog','menu_items','counters','orders','shifts',
  'payments','reversals','cash','prints','stock_moves','audit_log']
export const hex=b=>Array.from(new Uint8Array(b),n=>n.toString(16).padStart(2,'0')).join('')
export function objectKey(source){
  if(!/^[A-Za-z0-9_-]{1,60}$/.test(source))throw Error('Mã nguồn sao lưu không hợp lệ')
  return 'pos-v2/'+source+'/'+new Date().toISOString().replaceAll(':','-')+'-'+crypto.randomUUID()+'.sql'
}
export async function sign(key,size,hash,secret) {
  if(!/^[a-fA-F0-9]{64}$/.test(secret||''))throw Error('Thiếu BACKUP_SIGNING_KEY gồm 64 ký tự hex')
  const enc=new TextEncoder()
  const k=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign'])
  const body={format:2,key,size,sha256:hash}
  const mac=hex(await crypto.subtle.sign('HMAC',k,enc.encode(JSON.stringify(body))))
  return {...body,mac}
}
