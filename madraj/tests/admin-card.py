from pathlib import Path
import base64, json, subprocess, time, urllib.request, urllib.error, re
root=Path('app/src/main/assets')
out=Path('checks');out.mkdir(exist_ok=True)
server=subprocess.Popen(['python3','-m','http.server','8057','--bind','127.0.0.1','--directory','app/src/main'],stderr=subprocess.DEVNULL)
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
    window.failures=[];window.feeds=0;
    addEventListener('error',e=>failures.push(e.message));
    addEventListener('unhandledrejection',e=>failures.push(String(e.reason)));
    const role=location.search.slice(1);
    sessionStorage.setItem('shaab-admin-token','fixture');
    window.fetch=async (url,options={})=>{
      if((options.method||'GET')!=='GET')throw Error('Non-read request');
      const p=new URL(url,location.href).pathname;
      if(p==='/api/auth')return Response.json({success:true,admin:{id:12,owner:role==='owner',permissions:[role]}});
      if(p==='/v1/madraj/feed'){
        const h=new Headers(options.headers);
        if(h.get('Authorization')!=='Bearer fixture'||h.get('X-Madraj-Role')!=='admin')throw Error('Incorrect session');
        feeds++;
        return Response.json({albums:[],winners:[]})
      }
      return Response.json({success:true,media:[],news:[],matches:[],players:[],items:[]});
    };
    """)
    def wait(expr):
        for _ in range(80):
            if js('return !!('+expr+')'): return
            time.sleep(.075)
        raise Exception(expr+' '+str(js("return [window.failures,document.title,q('#pageTitle')?.textContent,q('#madrajAdmin')?.innerText.slice(0,80)]")))
    def launch(role,width,route=''):
        cdp('Emulation.setDeviceMetricsOverride',width=width,height=860,deviceScaleFactor=1,mobile=width<1100)
        cdp('Emulation.setTouchEmulationEnabled',enabled=width<1100)
        wd('url',{'url':'http://127.0.0.1:8057/assets/admin/?'+role+route})
        wait("q('#loginAction').textContent==='تسجيل الخروج'")
    def menu():
        if js("return getComputedStyle(q('#sidebar')).visibility==='hidden'"):
            js("q('#menu').click()")
            time.sleep(.26)
        wait("getComputedStyle(q('#sidebar')).visibility==='visible'")
    for role,w in [('owner',980),('media',320),('media',390),('*',430),('owner',1366)]:
        launch(role,w)
        assert js("return [...document.querySelectorAll('.quick button')].map(b=>b.dataset.view).slice(3,6).join(',')==='transfers,madraj,media'")
        assert js("""window.card=q('.quick [data-view=madraj]');window.side=q('.nav[data-view=madraj]');
          return document.querySelectorAll('[data-view=madraj]').length===2&&!!card.offsetWidth&&!side.hidden&&
          card.querySelector('small').textContent==='إدارة صور ومشاركات الجماهير'&&card.querySelector('b').textContent==='مدرج النوارس'&&
          card.querySelector('svg').getBoundingClientRect().width>0&&card.scrollWidth<=card.clientWidth+1&&
          Math.abs(card.clientWidth-q('.quick [data-view=media]').clientWidth)<2&&document.documentElement.scrollWidth<=innerWidth+1"""),w
        js("card.querySelector('svg').dispatchEvent(new MouseEvent('click',{bubbles:true}))")
        wait("q('#madrajAdmin.active [data-act=new]')&&q('.nav.active')===side&&feeds===1")
        first=js("return q('#madrajAdmin').innerHTML")
        menu()
        js("q('.nav[data-view=overview]').click()")
        wait("q('#overview.active')&&!q('#madrajAdmin.active')")
        time.sleep(.25)
        menu()
        js("side.click()")
        wait("q('#madrajAdmin.active [data-act=new]')&&feeds===2")
        assert first==js("return q('#madrajAdmin').innerHTML")
        assert js("return !window.failures.length&&q('#pageTitle').textContent==='مدرج النوارس'&&document.querySelectorAll('.view.active').length===1")
        print('PASS overview and sidebar',role,w)
    launch('news',390,'#madraj')
    menu()
    assert js("return [...document.querySelectorAll('[data-view=madraj]')].every(b=>b.hidden&&b.getClientRects().length===0)&&!!q('#overview.active')&&feeds===0&&!q('.nav[data-view=news]').hidden")
    print('PASS no media permission: both hidden, direct route blocked, other allowed menu preserved')
    launch('media',390,'#madraj')
    wait("q('#madrajAdmin.active [data-act=new]')&&feeds===1")
    assert js("return !window.failures.length")
    print('PASS existing direct route')
finally:
    if 'sid' in globals():call('session/'+sid,method='DELETE')
    driver.terminate()
    server.terminate()
