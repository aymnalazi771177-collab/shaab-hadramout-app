from pathlib import Path
import base64, json, subprocess, time, urllib.request, urllib.error, re
root=Path('app/src/main/assets')
out=Path('checks');out.mkdir(exist_ok=True)
# No live app requests in tests. Auth and fan profiles are stubbed in this Chrome session only.
for p in (root/'index.html',root/'admin/index.html'):
    html=p.read_text()
    p.write_text(re.sub(r'(<img\b[^>]*?\bsrc=")https?://[^"]*"',r'\1images/logo.png"',html))
server=subprocess.Popen(['python3','-m','http.server','8057','--bind','127.0.0.1','--directory','app/src/main'],stderr=subprocess.DEVNULL)
api=subprocess.Popen(['node','madraj/tests/http.mjs'])
shared=root/'js/madraj-common.js'
config=shared.read_text()
assert "https://shaab-madraj.aimanalazzi.workers.dev/v1/madraj/" in config
assert not any(t in config+(root/'js/madraj.js').read_text() for t in ['MadrajTrial','MadrajSamples','mjLocalAdmin','mj-example'])
shared.write_text(config.replace('https://shaab-madraj.aimanalazzi.workers.dev/','http://127.0.0.1:8058/'))
driver=subprocess.Popen(['chromedriver','--port=9515'])
def call(path,data=None):
    req=urllib.request.Request('http://127.0.0.1:9515/'+path,data=None if data is None else json.dumps(data).encode(),headers={'Content-Type':'application/json'})
    try:
        with urllib.request.urlopen(req,timeout=65) as r:return json.loads(r.read())['value']
    except urllib.error.HTTPError as e:raise RuntimeError(e.read().decode()[:1500])
try:
    for i in range(60):
        try:
            if call('status')['ready']:break
        except OSError:time.sleep(.2)
    caps={'browserName':'chrome','goog:chromeOptions':{'args':['--headless=new','--disable-dev-shm-usage','--disable-background-networking']}}
    sid=call('session',{'capabilities':{'alwaysMatch':caps}})['sessionId']
    def wd(path,data=None):return call('session/'+sid+'/'+path,data)
    def js(s):return wd('execute/sync',{'script':s,'args':[]})
    def cdp(cmd,**kw):return wd('goog/cdp/execute',{'cmd':cmd,'params':kw})
    def snap(s): (out/(s+'.png')).write_bytes(base64.b64decode(wd('screenshot')))
    def size(w,h):cdp('Emulation.setDeviceMetricsOverride',width=w,height=h,deviceScaleFactor=2,mobile=True)
    def install():cdp('Page.addScriptToEvaluateOnNewDocument',source="""
        window.errors=[];window.addEventListener('error',e=>errors.push(e.message));
        window.addEventListener('unhandledrejection',e=>errors.push(String(e.reason)));
        localStorage.setItem('shaab_fan_session_v1','a');
        if(location.pathname.includes('/admin/'))sessionStorage.setItem('shaab-admin-token','manager');
        Object.defineProperty(navigator,'serviceWorker',{value:{register:()=>Promise.resolve()}});
        const fetchHTTP=window.fetch.bind(window);
        window.fetch=async (s,o)=>{
            if(String(s).startsWith('http://127.0.0.1:8058/'))return fetchHTTP(s,o);

            const p=new URL(s,location.href).pathname;
            if(p==='/api/auth')return Response.json({success:true,admin:{id:7,permissions:['media']}});
            if(p==='/api/fans')return Response.json({success:true,user:{id:14,name:'Ali',phone:'123'}});
            return Response.json({success:true,news:[],items:[],albums:[],notifications:[],ads:[],players:[],tournaments:[]});
        };
        window.confirm=()=>true; window.prompt=(m,v)=>v; window.alert=s=>errors.push(s);
        window.q=s=>document.querySelector(s);
        window.pick=n=>{let dt=new DataTransfer(),file=document.getElementById('mjFiles');
        const bytes=Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='),x=>x.charCodeAt(0));
        for(let j=0;j<n;j++)dt.items.add(new File([bytes],j+'.png',{type:'image/png'}));
        file.files=dt.files;file.dispatchEvent(new Event('change'))};
    """)
    def wait(expression):
        for i in range(110):
            if js('return !!('+expression+')'):return
            time.sleep(.1)
        raise Exception('timeout '+expression+' '+str(js("return [window.errors,document.body.innerText.slice(-800),q('.mj-feedback')?.textContent]")))
    install()
    size(390,866)
    wd('url',{'url':'http://127.0.0.1:8057/assets/index.html'})

    wait("q('#madrajSummary .mj-empty')?.textContent.includes('كن أول')")
    assert js("return q('#madrajHome').previousElementSibling.classList.contains('latest-news-section')&&q('#madrajHome').nextElementSibling.classList.contains('sports-other-home-section')")
    js("q('#welcomeScreen').hidden=true;document.body.classList.remove('welcome-open');q('#madrajHome').scrollIntoView({block:'center',behavior:'instant'});q('[data-mj=open]').click()")
    wait("q('#mjList .mj-empty')")
    assert js("return !q('#mjLocalAdmin')&&!window.MadrajTrial&&!window.MadrajSamples")
    js("q('#madrajBody [data-mj=share]').click();pick(6)")
    assert js("return !q('.mj-choice')&&q('.mj-feedback').textContent.includes('5')")
    js("pick(5);q('input[name=title]').value='مشجع المكلا';q('input[name=consent]').checked=true;q('#mjComposer').requestSubmit()")
    wait("q('#mjList .mj-pending') && q('#mjList img')?.naturalWidth")
    js("q('[data-mj-tab=all]').click();window.Madraj.refresh()")
    assert js("return !q('#mjList').textContent.includes('مشجع المكلا')")
    fan=wd('window')
    manager=wd('window/new',{'type':'tab'})['handle']
    wd('window',{'handle':manager})
    install()
    size(390,866)
    wd('url',{'url':'http://127.0.0.1:8057/assets/admin/#madraj'})
    wait("q('#madrajAdmin.active [data-inspect] img')?.naturalWidth && q('.mj-pending')")
    for width in [320,390,430,980]:
        size(width,790);time.sleep(.35)
        assert js('return document.documentElement.scrollWidth<=innerWidth+1 && q("#madrajAdmin").getBoundingClientRect().top<145 && q("#madrajAdmin").getBoundingClientRect().right<=innerWidth+1')
        if width<=430:
            assert js("return getComputedStyle(q('#sidebar')).visibility==='hidden'")
            js("q('#menu').click()")
            time.sleep(.3)
            assert js("return q('#sidebar').clientHeight<=innerHeight && getComputedStyle(q('#sidebar')).overflowY==='auto'")
            js("q('#sidebar [data-view=madraj]').click()")
            wait("q('#madrajAdmin.active [data-inspect] img')?.naturalWidth")
    size(390,866)
    print('PASS dashboard layout and menu 320/390/430/980')
    js("q('[data-inspect]').click();q('[data-act=published]').click()")
    wait("q('.mj-published') && q('[data-inspect] img')?.naturalWidth")
    js("q('[data-inspect]').click();q('[data-star=\"2\"]').click()")
    wait("q('[data-act=new]')")
    js("q('[data-act=new]').click();pick(51);q('input[name=title]').value='جماهير النادي';q('[data-slot=\"3\"] [data-edit-mj=cover]').click();q('#mjComposer').requestSubmit()")
    wait("document.querySelectorAll('[data-inspect].mj-shot').length===2")
    assert js("return !window.errors.length")
    js("q('[data-view=news]').click();q('[data-view=madraj]').click()")
    wait("q('#madrajAdmin.active [data-inspect]')")
    wd('window',{'handle':fan})
    js("window.Madraj.refresh()")
    wait("q('#mjList .mj-count')?.textContent.includes('51')&&q('#mjList img').naturalWidth")
    assert js("return q('#madrajBody .mj-person').textContent.includes('مشجع المكلا')")
    for width in [320,390,430]:
        size(width,900);time.sleep(.3)
        assert js("return Array.from(document.querySelectorAll('[data-mj-tab]')).every(b=>b.scrollWidth<=b.clientWidth+1)&&q('#madrajPage').scrollWidth<=innerWidth+1")
    js("q('[data-mj-tab=fans]').click()")
    assert js("return document.querySelectorAll('#mjList .mj-card').length===1")
    js("q('[data-mj-tab=club]').click();q('#mjList .mj-shot').click()")
    wait("document.querySelectorAll('#madrajBody .mj-card').length===51")
    js("q('#madrajBody .mj-shot').click();q('[data-mj=next]').click();q('#madrajViewer [data-heart]').click()")
    wait("q('#madrajViewer [aria-pressed=true]')")
    assert js("return window.handleNativeBackFromApp()&&q('#madrajViewer').hidden&&!!q('[data-view-pic]')&&window.handleNativeBackFromApp()&&!!q('#mjList')&&window.handleNativeBackFromApp()&&q('#homePage').classList.contains('active')")
    wait("q('#madrajSummary img')?.naturalWidth")
    assert js('return !window.errors.length')
    print("PASS real client + dashboard, separate tabs, isolated database and images, fan privacy, 5/6, approval, 51 uploads, winner, 3 widths, like, Android back handler")
except Exception:
    try:snap('error')
    except Exception:pass
    raise
finally:
    server.terminate();driver.terminate();api.terminate()
