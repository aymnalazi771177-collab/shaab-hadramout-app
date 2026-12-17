(() => {
'use strict';
const {client,escape:esc,badge,compose,cover,icon,base}=window.MadrajTools;
const $=id=>document.getElementById(id);
const page=$('madrajPage'),summary=$('madrajSummary'),body=$('madrajBody'),viewer=$('madrajViewer');
let bridge,api,feed={albums:[],winners:[]},mine=[],mode='grid',tab='all',order='new',limit=16,scroll=0;
let editor,album,deck=[],idx=0,request=0,privateRequest=0,failed=false,zoom=false,authReturn=false;
const liking=new Set();
const cache=window.createMadrajCache(base);
let ready,hasSnapshot=false,homeMarkup='';
function image(a,p){
 // Private submissions and images outside the public feed stay on the existing authenticated path.
 if(!p||a.status!=='published'||!cache.has(p.id))return api.image(a,p);
 return `<img data-mj-public="${esc(p.id)}" alt="${esc(a.title)}" decoding="async">`;
}
function hydrate(root){api.hydrate(root);cache.hydrate(root)}
let lastRefresh=0;
const active=()=>page.classList.contains('active');
const notice=s=>bridge.notify(esc(s));
const jump=y=>page.scrollTo({top:y,behavior:'instant'});
const shareButton=outline=>`<button class="mj-action ${outline?'mj-line':''}" data-mj="share">${icon('camera')} شارك بصورتك</button>`;
const locationText=city=>city?`<small>${icon('location-dot')} ${esc(city)}</small>`:'';
const heart=(a,p)=>`<button class="mj-heart" data-album="${a.id}" data-heart="${p.id}" aria-label="إعجاب" aria-pressed="${!!p.liked}">${icon('heart')} <span>${Number(p.likes)||0}</span></button>`;
function entry(w){
 const a=feed.albums.find(x=>x.id===w?.album),p=a?.photos.find(x=>x.id===w?.photo);
 return a&&p?{a,p,w}:null;
}
function featured(){
 const e=entry(feed.winners.find(w=>w.week===feed.week));
 if(e)return e;
 const a=feed.albums[0];
 return a?{a,p:cover(a)}:null;
}
function hero(full){
 const e=featured();if(!e)return '';
 const {a,p,w}=e;
 return `<div class="mj-hero">
 <button class="mj-hero-shot" data-hero="${a.id}" data-pic="${p.id}">${image(a,p)}
 <span class="mj-crown">${icon(w?'trophy':'users')} ${w?'مشجع الأسبوع':'من المدرج'}</span>
 <span class="mj-person">${esc(w?.name||a.title)}${locationText(w?.city||a.city)}</span></button>
 ${full?`<button class="mj-past" data-mj="past">${icon('clock-rotate-left')} الفائزون السابقون</button>${heart(a,p)}`:''}</div>`;
}
const empty=s=>`<div class="mj-empty">${icon('images')} <span>${s}</span></div>`;
function renderHome(){
 const star=featured();
 const others=feed.albums.filter(a=>a!==star?.a).slice(0,3);
 if(star&&others.length<3)others.push(star.a);
 const markup=hero(false)+(others.length>1?`<div class="mj-thumbs">${others.slice(0,3).map(a=>`<button data-open-album="${a.id}">${image(a,cover(a))}</button>`).join('')}</div>`:'')+
 (!star?empty(failed?'تعذّر تحميل الصور <button data-mj="refresh">إعادة المحاولة</button>':'كن أول من يشارك صورته مع النوارس'):'')+shareButton(true);
 if(homeMarkup!==markup){summary.innerHTML=markup;homeMarkup=markup}
 hydrate(summary);
}
function items(){
 const list=tab==='mine'?mine.slice():feed.albums.filter(a=>tab==='all'||a.source===tab);
 const score=a=>a.photos.reduce((n,p)=>n+p.likes,0);
 return order==='popular'&&tab!=='mine'?list.sort((a,b)=>score(b)-score(a)):list;
}
function card(a){
 const p=cover(a);
 const isClub=a.source==='club';
 return `<article class="mj-card">
 <button class="mj-shot" data-open-album="${a.id}">${image(a,p)}
 <span class="mj-official">${isClub?icon('circle-check')+' عدسة النادي':icon('users')+' عدسة الجمهور'}</span></button>
 <div class="mj-foot"><button class="mj-info" data-open-album="${a.id}"><b>${esc(a.title)}</b>${locationText(a.city)}</button>
 ${a.status==='published'?heart(a,p):''}</div>
 ${tab==='mine'?badge(a)+(a.reason?`<p>${esc(a.reason)}</p>`:''):''}</article>`;
}
function renderGallery(message=''){
 const host=$('mjList');if(!host)return;
 const list=items();
 host.innerHTML=message||(!list.length&&failed&&tab!=='mine'?empty('تعذّر تحميل الصور <button data-mj="refresh">إعادة المحاولة</button>'):!list.length?empty(tab==='mine'?'لم ترسل أي مشاركة بعد':'لا توجد صور هنا حتى الآن'):
 `<div class="mj-grid">${list.slice(0,limit).map(card).join('')}</div>${list.length>limit?'<button class="mj-action mj-line" data-mj="more">عرض المزيد</button>':''}`);
 hydrate(host);
}
function title(s){$('madrajTitle').textContent=s}
function grid(y=0){
 mode='grid';album=null;title('مدرج النوارس');
 body.innerHTML=shareButton(false)+hero(true)+
 `<div class="mj-tabs">${[['all','الكل'],['club','عدسة النادي'],['fans','مشاركات الجمهور'],['mine','مشاركاتي']].map(([id,label])=>`<button data-mj-tab="${id}" aria-pressed="${id===tab}">${label}</button>`).join('')}</div>
 <div class="mj-heading"><h3>${tab==='mine'?'مشاركاتي':'معرض الجماهير'}</h3>
 ${tab==='mine'?'':`<select id="mjSort" aria-label="الترتيب"><option value="new">الأحدث</option><option value="popular" ${order==='popular'?'selected':''}>الأكثر إعجاباً</option></select>`}</div>
 <div id="mjList"></div>`;
 renderGallery();hydrate(body);jump(y);
}
function present(changed){
 renderHome();
 if(!active()||mode!=='grid'||!viewer.hidden)return;
 if(changed&&tab!=='mine')grid(page.scrollTop);
 else cache.hydrate(body);
}
async function restore(){
 const saved=await cache.restore();
 if(!saved)return;
 cache.update(saved,false);
 hasSnapshot=true;feed=saved;present(true);
}
async function refresh(){
 const generation=++request;
 await ready;
 if(generation!==request)return;
 const token=bridge.token();
 try{
  if(navigator.onLine===false)throw Error('offline');
  let data;
  try{data=await api.call('feed')}catch(e){
   if(!token||![401,403,503].includes(e.status))throw e;
   data=await api.call('feed',undefined,true);
  }
  if(generation!==request||token!==bridge.token())return;
  cache.update(data,true);
  const changed=!hasSnapshot||JSON.stringify(feed)!==JSON.stringify(data);
  hasSnapshot=true;failed=false;lastRefresh=Date.now();
  if(changed)feed=data;
  present(changed);
  if(active()&&tab==='mine'&&mode==='grid'&&viewer.hidden)loadMine();
 }catch(e){
  if(generation!==request||hasSnapshot)return;
  failed=true;present(true);
 }
}
function login(){
 if(bridge.token())return true;
 authReturn=true;
 bridge.navigate('fansPage');
 notice('سجّل الدخول بحساب المشجع للمشاركة');
 return false;
}
async function loadMine(){
 if(!login())return;
 const n=++privateRequest,session=bridge.token();
 if(navigator.onLine===false){
  renderGallery(empty('اتصل بالإنترنت لمراجعة مشاركاتك الخاصة'));return
 }
 renderGallery(empty('جارٍ تحميل مشاركاتك…'));
 try{
  const data=await api.call('feed?scope=mine');
  if(privateRequest!==n||!active()||tab!=='mine'||mode!=='grid'||session!==bridge.token())return;
  mine=data.albums;renderGallery()
 }catch(e){if(privateRequest===n&&tab==='mine')renderGallery(empty(esc(e.message)+' <button data-mj="login">حسابي</button>'))}
}
function open(){
 tab='all';order='new';limit=16;mine=[];scroll=0;authReturn=false;
 grid();refresh();
}
function showForm(){
 if(navigator.onLine===false)return notice('اتصل بالإنترنت لإرسال صورك');
 if(!login())return;
 scroll=page.scrollTop;mode='form';title('شارك بصورتك');jump(0);
 editor=compose(body,{api,name:bridge.user()?.name||'',cancel:back,done(){
  editor.close();editor=null;tab='mine';mine=[];grid();loadMine();
  $('mjList').scrollIntoView({block:'center'});notice('تم إرسال الألبوم لمراجعة الإدارة');
 }});
}
function findAlbum(id){return [...feed.albums,...mine].find(a=>a.id===id)}
function showAlbum(a){
 if(!a)return;
 if(a.photos.length===1){showViewer(a,cover(a));return}
 scroll=page.scrollTop;mode='album';album=a;title('صور الألبوم');
 body.innerHTML=`<div class="mj-box"><h3>${esc(a.title)}</h3>${locationText(a.city)}<p>${esc(a.caption)}</p>${a.photos.length} صورة</div><div class="mj-grid">${a.photos.map((p,i)=>`<article class="mj-card"><button class="mj-shot" data-view-pic="${i}" aria-label="الصورة ${i+1}">${image(a,p)}</button>${a.status==='published'?heart(a,p):''}</article>`).join('')}</div>`;
 hydrate(body);jump(0);
}
function past(){
 scroll=page.scrollTop;mode='past';title('الفائزون السابقون');
 const winners=feed.winners.filter(w=>w.week!==feed.week).map(entry).filter(Boolean);
 body.innerHTML=winners.length?winners.map(({a,p,w})=>`<button class="mj-winner" data-hero="${a.id}" data-pic="${p.id}">${image(a,p)}<span><b>${esc(w.name)}</b>${locationText(w.city)}<small>أسبوع ${esc(w.week)}</small></span>${icon('trophy')}</button>`).join(''):empty('سيظهر هنا الفائزون من الأسابيع الماضية');
 jump(0);hydrate(body);
}
function showViewer(a,p,one=false){
 if(!a||!p)return;
 deck=(one||a.photos.length>1?[a]:items().filter(x=>x.photos.length===1)).flatMap(x=>x.photos.map(photo=>({a:x,p:photo})));
 idx=deck.findIndex(x=>x.p.id===p.id);
 if(idx<0){idx=0;deck=[{a,p}]}
 viewer.hidden=false;draw();
}
function draw(){
 zoom=false;
 const {a,p}=deck[idx];
 viewer.innerHTML=`<div class="mj-bar"><button aria-label="إغلاق" data-mj="close">${icon('xmark')}</button><b>${idx+1} من ${deck.length}</b><button aria-label="تكبير" data-mj="zoom">${icon('magnifying-glass-plus')}</button></div>
 <div class="mj-photo">${image(a,p)}</div>
 <div class="mj-bar"><div><b>${esc(a.title)}</b>${locationText(a.city)}</div>${a.status==='published'?heart(a,p):''}</div>
 ${a.caption?`<p>${esc(a.caption)}</p>`:''}
 <div class="mj-bar"><button data-mj="previous" ${idx===0?'disabled':''}>${icon('chevron-right')} السابق</button>
 ${a.status==='published'?`<button data-mj="send">${icon('share-nodes')} مشاركة</button>`:''}
 <button data-mj="next" ${idx===deck.length-1?'disabled':''}>التالي ${icon('chevron-left')}</button></div>`;
 const img=viewer.querySelector('img');img.loading='eager';hydrate(viewer);
}
function move(dir){if(deck[idx+dir]){idx+=dir;draw()}}
function toggleZoom(){zoom=!zoom;viewer.querySelector('.mj-photo').classList.toggle('mj-zoom',zoom)}
let touch=null;
viewer.addEventListener('touchstart',e=>{touch=e.touches.length===1?e.touches[0]:null},{passive:true});
viewer.addEventListener('touchend',e=>{
 if(!touch||zoom||!e.changedTouches.length)return;
 const dx=e.changedTouches[0].clientX-touch.clientX,dy=e.changedTouches[0].clientY-touch.clientY;
 if(Math.abs(dx)>45&&Math.abs(dx)>Math.abs(dy)*1.5)move(dx>0?1:-1);
 touch=null;
},{passive:true});
viewer.ondblclick=e=>{if(e.target.tagName==='IMG')toggleZoom()};
function closeViewer(){viewer.hidden=true;viewer.replaceChildren();deck=[]}
async function like(btn){
 const a=findAlbum(btn.dataset.album),p=a?.photos.find(x=>x.id===btn.dataset.heart);
 if(!p||liking.has(p.id))return;
 if(navigator.onLine===false)return notice('اتصل بالإنترنت لتسجيل الإعجاب');
 if(!login())return;
 liking.add(p.id);
 try{
  const result=await api.call('like',{photo:p.id,active:!p.liked});
  for(const item of [...feed.albums,...mine]){
   const photo=item.photos.find(x=>x.id===p.id);if(photo)Object.assign(photo,result)
  }
  cache.remember(feed);
  document.querySelectorAll('[data-heart="'+p.id+'"]').forEach(b=>{b.setAttribute('aria-pressed',String(result.liked));b.querySelector('span').textContent=result.likes});
 }finally{liking.delete(p.id)}
}
async function send(){
 const {a,p}=deck[idx],url=base+'image/'+p.id+'?full=1';
 if(window.ClubExternalLinks?.shareMadraj)return window.ClubExternalLinks.shareMadraj(url);
 if(navigator.share)return navigator.share({title:a.title,url});
 await navigator.clipboard.writeText(url);notice('تم نسخ رابط الصورة');
}
function back(){
 if(!viewer.hidden){closeViewer();return true}
 if(authReturn&&$('fansPage').classList.contains('active')&&(!bridge.user()||bridge.user().phone)){
  authReturn=false;bridge.navigate('madrajPage',true);return true
 }
 if(!active()||mode==='grid')return false;
 if(editor?.busy){notice('انتظر حتى يكتمل الرفع');return true}
 editor?.close();editor=null;grid(scroll);return true;
}
function leave(){
 request++;privateRequest++;editor?.close();editor=null;mine=[];album=null;closeViewer();body.replaceChildren();api.release();cache.reset();mode='grid';
}
async function click(e){
 const b=e.target.closest('button');if(!b)return;
 const d=b.dataset;
 if(d.heart)return like(b);
 if(d.mjTab){
  if(d.mjTab==='mine'&&!login())return;
  tab=d.mjTab;limit=16;grid(page.scrollTop);
  if(tab==='mine')loadMine();
  return
 }
 if(d.openAlbum||d.hero){
  if(!active())bridge.navigate('madrajPage');
  const a=findAlbum(d.openAlbum||d.hero);
  return d.hero?showViewer(a,a?.photos.find(p=>p.id===d.pic),true):showAlbum(a);
 }
 if(d.viewPic!==undefined)return showViewer(album,album.photos[Number(d.viewPic)]);
 switch(d.mj){
 case 'open':return bridge.navigate('madrajPage');
 case 'share':if(!active())bridge.navigate('madrajPage');return showForm();
 case 'past':return past();
 case 'refresh':return refresh();
 case 'more':limit+=16;return renderGallery();
 case 'previous':return move(-1);
 case 'next':return move(1);
 case 'close':return closeViewer();
 case 'zoom':return toggleZoom();
 case 'send':return send();
 case 'login':authReturn=true;return bridge.navigate('fansPage');
 }
}
function init(config){
 bridge=config;api=client(false,config.token);
 for(const root of [$('madrajHome'),page,viewer])root.addEventListener('click',e=>click(e).catch(err=>{if(err.name!=='AbortError')notice(err.message)}));
 page.addEventListener('change',e=>{if(e.target.id==='mjSort'){order=e.target.value;limit=16;renderGallery()}});
 document.addEventListener('keydown',e=>{
  if(!viewer.hidden){if(e.key==='Escape')closeViewer();if(e.key==='ArrowLeft')move(1);if(e.key==='ArrowRight')move(-1)}
 });
 // Reload published entries when returning to the app without interrupting edits or a viewer.
 document.addEventListener('visibilitychange',()=>{
  if(!document.hidden&&Date.now()-lastRefresh>30000&&mode==='grid'&&viewer.hidden&&
    (active()||$('homePage').classList.contains('active')))refresh();
 });
 summary.innerHTML=empty('جارٍ تحميل صور المدرج…');
 window.addEventListener('online',()=>refresh());
 ready=restore().catch(()=>{});
 refresh();
}
window.Madraj={init,open,back,refresh,leave};
})();
