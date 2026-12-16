from pathlib import Path
import base64, json, subprocess, time, urllib.request, urllib.error, re
root=Path('app/src/main/assets')
out=Path('checks');out.mkdir(exist_ok=True)
server=subprocess.Popen(['python3','-m','http.server','8057','--bind','127.0.0.1','--directory','app/src/main'],stderr=subprocess.DEVNULL)
testapi=subprocess.Popen(['node','madraj/tests/http.mjs'])
driver=subprocess.Popen(['chromedriver','--port=9515'])
def call(path,data=None,method=None):
    req=urllib.request.Request('http://127.0.0.1:9515/'+path,method=method,data=None if data is None else json.dumps(data).encode(),headers={'Content-Type':'application/json'})
    try:
        with urllib.request.urlopen(req,timeout=65) as r:return json.loads(r.read())['value']
    except urllib.error.HTTPError as e:raise RuntimeError(e.read().decode()[:1500])
try:
    for i in range(60):
        try:
            if call('status')['ready']:break
        except OSError:time.sleep(.2)
    caps={'browserName':'chrome','goog:chromeOptions':{'args':['--headless=new','--user-data-dir='+str((out.parent/'chrome-profile').resolve()),'--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--disable-dev-shm-usage','--disable-background-networking']}}
    sid=call('session',{'capabilities':{'alwaysMatch':caps}})['sessionId']
    def wd(path,data=None):return call('session/'+sid+'/'+path,data)
    def js(s):return wd('execute/sync',{'script':s,'args':[]})
    def cdp(cmd,**kw):return wd('goog/cdp/execute',{'cmd':cmd,'params':kw})
    def snap(s): (out/(s+'.png')).write_bytes(base64.b64decode(wd('screenshot')))
    cdp('Page.addScriptToEvaluateOnNewDocument',source="""
        window.q=s=>document.querySelector(s);
        window.failures=[];window.confirm=()=>true;window.alert=m=>failures.push(m);
        addEventListener('error',e=>failures.push(e.message));
        addEventListener('unhandledrejection',e=>failures.push(String(e.reason)));
        sessionStorage.setItem('shaab-admin-token','owner');
        const local=window.fetch.bind(window);
        window.fetch=async(url,options={})=>{
          const u=new URL(url,location.href);
          if(u.pathname==='/api/auth')return Response.json({success:true,admin:{id:12,owner:true}});
          if(u.pathname==='/api/storage-usage')return Response.json(u.search?{objects:45,bytes:3627318}:{objects:200,bytes:50000000,nextCursor:'a/',d1Bytes:311296});
          if(u.pathname.startsWith('/v1/madraj/')){
             if(window.disconnect&&u.pathname.endsWith('storage-usage'))throw Error('offline');
             return local('http://127.0.0.1:8058'+u.pathname+u.search,options);
          }
          return Response.json({success:true,media:[],news:[],matches:[],players:[],items:[]});
        };
        window.pick=n=>{let dt=new DataTransfer(),file=document.getElementById('mjFiles');
        const bytes=Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='),x=>x.charCodeAt(0));
        for(let j=0;j<n;j++)dt.items.add(new File([bytes],j+'.png',{type:'image/png'}));
        file.files=dt.files;file.dispatchEvent(new Event('change'))};
    """)
    def wait(expr):
        for _ in range(110):
            if js('return !!('+expr+')'):return
            time.sleep(.08)
        raise Exception(expr+' '+str(js("return [failures,q('#storageStatus')?.textContent,q('#storageObjects')?.textContent,q('#madrajAdmin')?.innerText.slice(0,250)]")))
    def size(w):
        cdp('Emulation.setDeviceMetricsOverride',width=w,height=844,deviceScaleFactor=1,mobile=w<1100)
    def stats(n):
        js("q('.nav[data-view=storage]').click()")
        wait(f"q('#storageObjects').textContent==='{n}'&&!q('#refreshStorage').disabled")
        assert js("return q('#storageMadrajDetail').textContent.startsWith('"+str(n-245)+" ')&&q('#storageD1Used').textContent==='0.38 MB'&&q('#storageClubBytes').textContent==='53.63 MB'"),js("return q('#storage').innerText")
    def edit():
        js("q('.quick [data-view=madraj]').click()")
        wait("q('[data-inspect]')")
        js("q('[data-inspect]').click();q('[data-act=edit]').click();q('[data-edit-mj=remove]').click()")
    size(390)
    wd('url',{'url':'http://127.0.0.1:8057/assets/admin/'})
    wait("q('#loginAction').textContent==='تسجيل الخروج'")
    stats(245)
    js("q('.nav[data-view=madraj]').click()")
    wait("q('[data-act=new]')")
    js("q('[data-act=new]').click();pick(11);q('input[name=title]').value='صور الاختبار';q('#mjComposer').requestSubmit()")
    wait("q('[data-inspect]')")
    stats(256)
    for w in [320,390,430,980,1366]:
        size(w);time.sleep(.28)
        assert js("return document.documentElement.scrollWidth<=innerWidth+1&&q('#storageMadrajBytes').clientWidth>0"),w
    print('PASS two-page club usage plus 11 new files; R2/D1 and storage details; widths 320,390,430,980,1366')
    edit()
    js("q('[data-edit-mj=cancel]').click()")
    stats(256)
    edit()
    js("q('#mjComposer').requestSubmit()")
    wait("q('[data-inspect]')")
    stats(255)
    js("window.disconnect=true;q('#refreshStorage').click()")
    wait("q('#storageObjects').textContent==='غير مكتمل'&&!q('#refreshStorage').disabled")
    assert js("return q('#storageClubDetail').textContent.includes('245')&&q('#storageCombinedUsed').textContent==='غير مكتمل'")
    js("window.disconnect=false;window.dispatchEvent(new StorageEvent('storage',{key:'shaab-madraj-storage-refresh'}))")
    wait("q('#storageObjects').textContent==='255'")
    js("q('.nav[data-view=madraj]').click()")
    wait("q('[data-inspect]')")
    js("q('[data-inspect]').click();q('[data-act=delete]').click()")
    wait("q('#madrajAdmin .mj-empty')")
    stats(245)
    assert js("return !failures.length"),js('return failures')
    print('PASS cancel, save, album deletion, partial outage and auto-refresh: 245 > 256 > 256 > 255 > 245')
finally:
    if 'sid' in globals():call('session/'+sid,method='DELETE')
    driver.terminate()
    server.terminate()
    testapi.terminate()
