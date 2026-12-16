// The Worker is private. This is the only public dynamic route.
export function onRequest({request,env}) {
  if(request.method!=='POST')return new Response(null,{status:405})
  const origin=request.headers.get('Origin')
  if(origin && origin!==new URL(request.url).origin)
    return Response.json({error:'Sai nguồn gửi'},{status:403})
  return env.POS.fetch(request)
}
