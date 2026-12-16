from pathlib import Path
import base64, json, subprocess, time, urllib.request, urllib.error, re
root=Path('app/src/main/assets')
out=Path('checks');out.mkdir(exist_ok=True)
# No live app requests in tests. Auth and fan profiles are stubbed in this Chrome session only.
for p in (root/'index.html',root/'admin/index.html'):
    html=p.read_text()
    p.write_text(re.sub(r'(<img\b[^>]*?\bsrc=")https?://[^"]*"',r'\1images/logo.png"',html))
server=subprocess.Popen(['python3','-m','http.server','8057','--bind','127.0.0.1','--directory','app/src/main'],stderr=subprocess.DEVNULL)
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
    cdp('Page.addScriptToEvaluateOnNewDocument',source="""
        window.errors=[];window.addEventListener('error',e=>errors.push(e.message));
        window.addEventListener('unhandledrejection',e=>errors.push(String(e.reason)));
        localStorage.setItem('shaab_fan_session_v1','fixture-fan');
        sessionStorage.setItem('shaab-admin-token','fixture-admin');
        Object.defineProperty(navigator,'serviceWorker',{value:{register:()=>Promise.resolve()}});
        window.fetch=async s=>{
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
    size(390,866)
    wd('url',{'url':'http://127.0.0.1:8057/assets/index.html'})
    wait("q('#madrajSummary .mj-hero')")
    js("q('#welcomeScreen').hidden=true;document.body.classList.remove('welcome-open'); q('#madrajHome').scrollIntoView({block:'center',behavior:'instant'})")
    time.sleep(.65)
    assert js("return q('#madrajHome').previousElementSibling.classList.contains('latest-news-section')&&q('#madrajHome').nextElementSibling.classList.contains('sports-other-home-section')")
    snap('home')
    js("q('[data-mj=open]').click()")
    wait("q('#mjList .mj-card')")
    for width in [320,390,430]:
        size(width,1120); time.sleep(.45)
        assert js("return Array.from(document.querySelectorAll('[data-mj-tab]')).every(b=>b.scrollWidth<=b.clientWidth+1)&&q('#madrajPage').scrollWidth<=innerWidth+1")
        snap('gallery-'+str(width))
        js("q('#madrajPage').scrollTo({top:100000,behavior:'instant'})")
        time.sleep(.2)
        assert js("const r=q('#mjLocalAdmin').getBoundingClientRect();return r.bottom+6 < q('.home-icon-wrapper').getBoundingClientRect().top && document.elementFromPoint(r.x+r.width/2,r.bottom-2)===q('#mjLocalAdmin')")
        snap('gallery-bottom-'+str(width))
        js("q('#madrajPage').scrollTo({top:0,behavior:'instant'})")
    size(390,866)
    js("q('[data-mj-tab=club]').click()")
    assert js("return document.querySelectorAll('#mjList .mj-card').length===2")
    js("q('[data-mj-tab=fans]').click();q('#mjList .mj-shot').click()")
    assert js("return !q('#madrajViewer').hidden&&window.handleNativeBackFromApp()&&q('#madrajViewer').hidden")
    js("q('#madrajBody [data-mj=share]').click();pick(6)")
    assert js("return !q('.mj-choice')&&q('.mj-feedback').textContent.includes('5')")
    js("pick(5);q('input[name=title]').value='مشجع المكلا';q('input[name=consent]').checked=true;q('#mjComposer').requestSubmit()")
    wait("q('#mjList .mj-pending')")
    js("q('[data-mj-tab=all]').click()")
    assert js("return !q('#mjList').textContent.includes('مشجع المكلا')")
    js("q('#madrajPage').scrollTo({top:100000,behavior:'instant'})")
    time.sleep(.25)
    target=js("const r=q('#mjLocalAdmin').getBoundingClientRect();return { 'x':r.x+r.width/2,'y':r.y+r.height/2 }")
    cdp('Input.dispatchMouseEvent',type='mousePressed',button='left',clickCount=1,**target)
    cdp('Input.dispatchMouseEvent',type='mouseReleased',button='left',clickCount=1,**target)
    wait("q('#mjPanel iframe')?.contentDocument?.querySelector('[data-inspect]')")
    wd('frame',{'id':0})
    js("q('[data-inspect]').click();q('[data-act=published]').click()")
    wait("q('.mj-published')")
    js("q('[data-inspect]').click();q('[data-star=\"2\"]').click()")
    wait("q('[data-act=new]')")
    js("q('[data-act=new]').click();pick(51);q('input[name=title]').value='جماهير النادي';q('[data-slot=\"3\"] [data-edit-mj=cover]').click();q('#mjComposer').requestSubmit()")
    wait("document.querySelectorAll('[data-inspect].mj-shot').length===2")
    snap('admin')
    wd('frame',{'id':None})
    js("q('#mjPanel button').click()")
    wait("q('#mjList .mj-count')?.textContent.includes('51')")
    assert js("return q('.mj-person').textContent.includes('مشجع المكلا')")
    js("q('#mjList .mj-shot').click()")
    wait("document.querySelectorAll('#madrajBody .mj-card').length===51")
    js("q('#madrajBody .mj-shot').click();q('[data-mj=next]').click();q('#madrajViewer [data-heart]').click()")
    wait("q('#madrajViewer [aria-pressed=true]')")
    assert js("return window.handleNativeBackFromApp()&&q('#madrajViewer').hidden&&!!q('[data-view-pic]')&&window.handleNativeBackFromApp()&&!!q('#mjList')&&window.handleNativeBackFromApp()&&q('#homePage').classList.contains('active')")
    wait("Array.from(document.querySelectorAll('#madrajSummary img')).filter(i=>i.naturalWidth>0).length>=2")
    print('PASS bottom button hit testing and home thumbnails on return, 320/390/430, home location, all tabs, multi-select, limit, review, private pending, approve, weekly selection, 51 photos, like, nested back')
    print('Browser messages',js('return window.errors.slice(0,5)'))
except Exception:
    try:snap('error')
    except Exception:pass
    raise
finally:
    server.terminate();driver.terminate()
