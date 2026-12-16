// Trial build only. Same browser storage for this APK and its embedded, authenticated dashboard.
// No cloud publication. The production build omits this adapter and the example tiles.
(() => {
'use strict';
const adminView=!!document.getElementById('madrajAdmin');
const session=new Map();
async function who(admin,token){
 if(!token)throw Object.assign(Error('يلزم تسجيل الدخول'),{status:401});
 const cache=session.get(admin);
 if(cache&&cache.token===token&&Date.now()<cache.until)return cache.id;
 const endpoint=admin?'/api/auth':'/api/fans';
 const response=await fetch('https://shaab-hadramout.pages.dev'+endpoint+'?mjcheck='+Date.now(),{headers:{Authorization:'Bearer '+token},cache:'no-store',redirect:'error'});
 const data=await response.json(),u=admin?data.admin:data.user;
 if(!response.ok||!u||data.success===false||(!admin&&!u.id))throw Object.assign(Error('سجّل الدخول بحسابك مجدداً'),{status:401});
 const permissions=Array.isArray(u.permissions)?u.permissions:[];
 if(admin&&!(u.owner===true||u.id===0||u.id==='0'||u.username==='owner'||permissions.includes('*')||permissions.includes('media')))throw Error('تحتاج إلى صلاحية الألبومات');
 const id=(admin?'manager:':'fan:')+(u.id??u.username??'owner');
 session.set(admin,{token,id,until:Date.now()+30000});
 return id
}
const key=()=>crypto.randomUUID?crypto.randomUUID():Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');
const week=()=>{const d=new Date(Date.now()+10800000);d.setUTCDate(d.getUTCDate()-d.getUTCDay());return d.toISOString().slice(0,10)};
let opened;
function db(){
 if(!opened)opened=new Promise((ok,no)=>{
  const task=indexedDB.open('shaab-madraj-trial-v1',1);
  task.onupgradeneeded=()=>task.result.createObjectStore('records');
  task.onsuccess=()=>ok(task.result);task.onerror=()=>no(task.error);
 });
 return opened
}
async function request(path,b,admin,token){
 const mine=path==='feed?scope=mine';
 const owner=admin||mine||token||b?await who(admin,token):'';
 const database=await db();
 return new Promise((ok,no)=>{
  const tx=database.transaction('records',b?'readwrite':'readonly'),store=tx.objectStore('records'),read=store.get('state');
  let result={ok:true};
  tx.oncomplete=()=>ok(result);
  tx.onabort=()=>no(Error('لم يكتمل الحفظ على هذا الجهاز، تحقق من المساحة المتاحة'));
  read.onsuccess=()=>{
   try{
    const state=read.result||{albums:[],winners:[],staged:{}};
    const albums=state.albums;
    const allowed=a=>a&&(admin||a.status==='published'||a.owner===owner);
    if(path.startsWith('image/')){
     const id=path.slice(6);
     if(!albums.some(a=>allowed(a)&&a.photos.some(p=>p.id===id)))throw Error('الصورة غير متاحة');
     const photo=store.get(id);photo.onsuccess=()=>{result=photo.result};return
    }
    if(mine||path==='feed'){
     const rows=albums.filter(a=>admin||(mine?a.owner===owner:a.status==='published')).map(a=>{
      const {owner:unused,photos,...row}=a;
      return {...row,photos:photos.map(p=>({id:p.id,liked:p.fans.includes(owner),likes:p.fans.length}))}
     });
     result={albums:rows,winners:state.winners.filter(w=>rows.some(a=>a.id===w.album&&a.status==='published'&&a.photos.some(p=>p.id===w.photo))),week:week()};return
    }
    const old=albums.find(a=>a.id===b.id);
    if(b.id&&(!admin||!old||old.rev!==b.rev))throw Error('تم تحديث الألبوم. أعد فتح القائمة');
    if(path==='upload'){
     if(!(b instanceof Blob)||b.type!=='image/jpeg')throw Error('الصورة غير صالحة');
     const id=key();store.put(b,id);state.staged[id]={owner,at:Date.now()};result={id};
     for(const [temp,file] of Object.entries(state.staged)){
      if(file.at<Date.now()-86400000){store.delete(temp);delete state.staged[temp]}
     }
    }else if(path==='save'){
     const ids=b.photos,max=admin&&old?.source!=='fans'?150:5;
     if(!ids?.length||ids.length>max||!ids.includes(b.cover)||new Set(ids).size!==ids.length||(!admin&&!b.consent))throw Error('راجع الصور والموافقة');
     const photos=ids.map(id=>{
      const current=old?.photos.find(p=>p.id===id);
      if(current)return current;
      if(state.staged[id]?.owner!==owner)throw Error('أعد اختيار الصورة');
      delete state.staged[id];return {id,fans:[]}
     });
     const data={photos,cover:b.cover,title:b.title,caption:b.caption,city:b.city};
     if(old){
      old.photos.filter(p=>!ids.includes(p.id)).forEach(p=>store.delete(p.id));
      Object.assign(old,data);old.rev++;
     }else albums.unshift({...data,id:key(),rev:1,owner,source:admin?'club':'fans',status:admin?'published':'pending',created:Date.now()});
    }else if(path==='like'||path==='winner'){
     const a=albums.find(a=>a.status==='published'&&a.photos.some(p=>p.id===b.photo));
     if(!a)throw Error('اختر صورة منشورة');
     const p=a.photos.find(p=>p.id===b.photo);
     if(path==='like'){
      p.fans=p.fans.filter(k=>k!==owner);if(b.active)p.fans.push(owner);
      result={liked:!!b.active,likes:p.fans.length}
     }else{
      if(!admin)throw Error('غير مسموح');
      state.winners=state.winners.filter(w=>w.week!==week());
      state.winners.unshift({photo:b.photo,album:a.id,week:week(),name:b.name,city:b.city});
     }
    }else if(admin&&old&&path==='moderate'){
     old.status=b.status;old.reason=b.reason||'';old.rev++
    }else if(admin&&old&&path==='delete'){
     old.photos.forEach(p=>store.delete(p.id));albums.splice(albums.indexOf(old),1)
    }else throw Error('غير مسموح');
    store.put(state,'state')
   }catch(e){no(e);tx.abort()}
  };
 });
}
function back(){
 const overlay=document.getElementById('mjPanel');
 if(!overlay)return false;
 overlay.remove();session.clear();window.Madraj.refresh();return true
}
window.MadrajTrial={request,back,footer:'<div class="mj-small">نسخة تجريبية · صور المدرج محفوظة على هذا الجهاز فقط</div><button class="mj-action mj-line" id="mjLocalAdmin">لوحة إدارة المدرج التجريبية</button>'};
if(adminView){
 const style=document.createElement('style');
 style.textContent='#sidebar,#menu,#overview,#generic,#storage,[data-view]{display:none!important} .shell{display:block}';
 document.head.appendChild(style);
 return
}
document.addEventListener('click',e=>{
 if(!e.target.closest('#mjLocalAdmin'))return;
 const box=document.createElement('section');box.id='mjPanel';
 box.style.cssText='position:fixed;inset:0;z-index:19000;background:white;display:flex;flex-direction:column;max-width:720px;margin:auto';
 box.innerHTML='<button style="font:bold 14px Cairo,sans-serif;background:#c81520;color:white;min-height:45px;border:none">العودة إلى المدرج ←</button><iframe title="لوحة إدارة المدرج التجريبية" style="border:0;width:100%;flex:1" src="admin/index.html?madraj-trial=1#madraj"></iframe>';
 box.querySelector('button').onclick=back;document.body.appendChild(box);
});
window.MadrajSamples=()=>{
 const sample=(id,title,city,source,likes,pic)=>({id,title,city,source,photos:[{id,likes,sample:'images/mj-'+pic+'.webp'}],cover:id,status:'published',demo:true});
 return {week:'demo',winners:[{week:'demo',name:'سالم باوزير',city:'المكلا',photo:'star',album:'star'}],albums:[
  sample('flag','جماهير النوارس','المكلا','club',156,'flag'),sample('family','أحمد وولده','الشحر','fans',98,'family'),
  sample('pair','عشاق الشعب','المكلا','fans',87,'pair'),sample('drum','رابطة المشجعين','سيئون','club',132,'drum'),
  sample('star','سالم باوزير','المكلا','fans',248,'star')
 ]};
};
})();
