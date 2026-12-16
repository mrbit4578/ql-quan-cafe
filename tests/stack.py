"""Independent smoke test of both Wrangler processes, no remote credentials or project writes."""
import http.cookiejar, json, os, shutil, signal, socket, subprocess, tempfile, time
from pathlib import Path
from urllib import request,error

def port():
    with socket.socket() as s:
        s.bind(('127.0.0.1',0))
        return s.getsockname()[1]

with tempfile.TemporaryDirectory() as folder:
    dest=Path(folder)
    binary=Path('node_modules/wrangler/bin/wrangler.js').resolve()
    for name in ['pages','worker','public','src','scripts','migrations','data']:
        shutil.copytree(name,dest/name,ignore=shutil.ignore_patterns('.wrangler','node_modules'))
    shutil.copy('wrangler.toml',dest)
    env=dict(os.environ,WRANGLER_HIDE_BANNER='true',WRANGLER_SEND_METRICS='false')
    def cli(*args):
        return subprocess.check_output(['node',binary,*args],cwd=dest,env=env,text=True,stdin=subprocess.DEVNULL)
    cli('d1','migrations','apply','DB','--local')
    cli('d1','execute','DB','--local','--file','data/seed.d1.sql')
    out=subprocess.check_output(['node','scripts/staff.js','test@example.invalid','admin','Quản lý'],cwd=dest,text=True)
    password=out.splitlines()[1]
    cli('d1','execute','DB','--local','--file',out.splitlines()[-1])
    api,web=port(),port()
    servers=[]
    def start(cwd,*args):
        log=(dest/('server'+str(len(servers))+'.log')).open('w')
        servers.append(subprocess.Popen(['node',binary,*args,'--ip','127.0.0.1','--inspector-port',str(port())],
          cwd=cwd,env=env,stdout=log,stderr=log,stdin=subprocess.DEVNULL,start_new_session=True))
    origin='http://127.0.0.1:'+str(web)
    client=request.build_opener(request.ProxyHandler({}),request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
    def post(action,p=None):
        req=request.Request(origin+'/api/pos',data=json.dumps({'action':action,'p':p or {}}).encode(),
            headers={'Content-Type':'application/json','X-POS':'1','Origin':origin})
        with client.open(req,timeout=5) as res:return json.load(res)
    try:
        start(dest,'dev','--local','--port',str(api))
        time.sleep(3)
        start(dest/'pages','pages','dev','--port',str(web))
        for _ in range(60):
            try:
                mode=post('mode')
                break
            except (error.URLError,TimeoutError,ValueError):
                if any(p.poll() is not None for p in servers):raise
                time.sleep(.5)
        else:raise RuntimeError('No Pages service binding')
        assert not mode['local'] and not mode.get('demo')
        assert b'Thu X' in client.open(origin+'/').read()
        print('PASS Pages static assets, Pages Function, private Worker service binding')
        assert post('login',{'email':'test@example.invalid','password':password})['ok']
        s=post('state')
        assert len(s['menu'])==51 and len(s['tables'])==28 and s['me']['role']=='admin'
        assert post('write',{'v':0,'key':'wrangler-smoke-0','op':'start','opening':30000})['v']==1
        assert post('state')['shift']['expected']==30000
        post('logout')
        try:post('state')
        except error.HTTPError as e:assert e.code==401
        else:raise AssertionError('session must be revoked')
        print('PASS CLI staff, D1 migration/seed, login, open shift, logout, 401')
    except Exception:
        for file in dest.glob('*.log'):print(file.read_text()[-1800:])
        raise
    finally:
        for p in servers:
            if p.poll() is None:os.killpg(p.pid,signal.SIGTERM)
        for p in servers:p.wait(timeout=10)
