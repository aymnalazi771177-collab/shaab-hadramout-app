import urllib.request as u, urllib.error as errors, json, time
base='https://shaab-madraj.aimanalazzi.workers.dev/v1/madraj/'
def probe(path,origin,status=200,method='GET',other=None):
    headers={'User-Agent':'Shaab-Madraj-HealthCheck/1.0','Origin':origin,'Accept':'application/json'}
    if other:headers.update(other)
    req=u.Request(base+path,headers=headers,method=method)
    try:r=u.urlopen(req,timeout=20)
    except errors.HTTPError as e:r=e
    if isinstance(status,tuple):
        d=json.load(r)
        assert d.get('message') in ('تعذر التحقق من الحساب، سجّل الدخول مجدداً','انتهت الجلسة'),(r.status, 'account request did not complete')
        print('PASS signed-out account response',r.status,'admin' if 'X-Madraj-Role' in other else 'fan')
    assert r.status in (status if isinstance(status,tuple) else [status]),(path,method,r.status)
    assert r.headers.get("Access-Control-Allow-Origin")==origin,(path,r.headers.get("Access-Control-Allow-Origin"))
    if method=='GET' and status==200:
        d=json.load(r)
        assert all(a['status']=='published' for a in d['albums'])
        assert 'week' in d and 'winners' in d
    print(method,path,r.status)
for origin in ['https://aymnalazi771177-collab.github.io','https://shaab-hadramout.pages.dev']:
    probe('feed',origin)
    probe('feed?scope=mine',origin,401)
    probe('feed',origin,401,other={'X-Madraj-Role':'admin'})
    probe('upload',origin,204,'OPTIONS',{'Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'authorization,x-madraj-role,content-type'})
print('PASS live read-only, dashboard + Android CORS and protection')

# An expired-session fixture exercises the Worker's network call with no account data or writes.
probe('feed','https://aymnalazi771177-collab.github.io',(401,403),other={'X-Madraj-Role':'admin','Authorization':'Bearer signed-out-ui-test'})
probe('feed?scope=mine','https://shaab-hadramout.pages.dev',(401,403),other={'Authorization':'Bearer signed-out-ui-test'})
