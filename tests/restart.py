import subprocess,os,signal,urllib.request,http.cookiejar,json,tempfile,socket
base=tempfile.TemporaryDirectory()
with socket.socket() as sock:
 sock.bind(('127.0.0.1',0))
 port=str(sock.getsockname()[1])
url="http://127.0.0.1:"+port
for i in [1,2]:
 p=subprocess.Popen(["npm","start"],env=dict(os.environ,PORT=port,POS_LOCAL_DIR=base.name,POS_EPHEMERAL='0'),stdout=subprocess.PIPE,stderr=subprocess.STDOUT,start_new_session=True,text=True)
 try:
  while True:
   line=p.stdout.readline()
   if not line: raise RuntimeError('startup failed')
   if url in line:break
  client=urllib.request.build_opener(urllib.request.ProxyHandler({}),urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
  def post(a,x={}):
   return json.load(client.open(urllib.request.Request(url+'/api/pos',data=json.dumps({'action':a,'p':x}).encode(),headers={'content-type':'application/json','x-pos':'1','x-pos-branch':'ct'})))
  assert post('mode')['local']
  post('login',dict(email='admin',password='QuanLy!2026'))
  s=post('state')
  print('Run',i,'version',s['v'],'menu',len(s['menu']))
  if i==1:post('write',dict(op='start',opening=61234,key='smoke-restart',v=0))
  else:assert s['shift']['opening']==61234 and s['v']==1
 finally:
  os.killpg(p.pid,signal.SIGTERM)
  p.wait()
base.cleanup()
print('PASS npm start, D1 local persisted across two processes')
