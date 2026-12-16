const fs=require('node:fs'), vm=require('node:vm'),assert=require('node:assert/strict');
const code=fs.readFileSync(process.argv[2]||'app/src/main/assets/js/app.js','utf8');
const html=fs.readFileSync('app/src/main/assets/index.html','utf8');
const slice=(a,b)=>{let i=code.indexOf(a),j=code.indexOf(b,i+a.length);assert(i>=0 && j>i, a+' through '+b);return code.slice(i,j)};
const noop=()=>{}, intervals=new Map();let seq=0;
function el(attrs={}){
 const handlers={},c=new Set((attrs.class||'').split(/\s+/));
 return {id:attrs.id,dataset:{},scrollTop:0,scrollLeft:0,style:{},attrs,classList:{
 contains:v=>c.has(v),add:(...vs)=>vs.forEach(v=>c.add(v)),remove:(...vs)=>vs.forEach(v=>c.delete(v)),toggle:(v,yes)=>yes?c.add(v):c.delete(v)
 },getAttribute:k=>attrs[k],removeAttribute:k=>delete attrs[k],setAttribute:(k,v)=>attrs[k]=v,
 get paused(){return !this.playing},pause(){this.playing=false},play(){this.playing=true;return Promise.resolve()},load:noop,querySelector:()=>null,
 addEventListener:(n,f)=>{(handlers[n]??=[]).push(f)},emit(n,target=this){for(let f of handlers[n]||[])f.call(this,{target,preventDefault:noop,stopPropagation:noop})},click(){this.emit('click');this.onclick?.()},scrollTo({left,top}){if(top!=null)this.scrollTop=top;if(left!=null)this.scrollLeft=left}
 }}
const elements=Array.from(html.matchAll(/<\w+\b[^>]*>/g),m=>el(Object.fromEntries([...m[0].replace(/data-back(?=[ >])/g,'data-back=""').matchAll(/([\w-]+)="([^"]*)"/g)].map(a=>[a[1],a[2]]))));
const byId=k=>elements.find(e=>e.id===k)||null,home=byId('homePage'),viewer=byId('storyViewerModal'),rail=byId('storiesScrollContainer');
const active=x=>x.classList.contains('active'),win=el();
const storyCards=[0,1,2].map(i=>el({'data-story-idx':i,class:'story-reel-card'}));elements.push(...storyCards);
const matchMedia=(e,sel)=>sel==='[data-media-tab]'?'data-media-tab' in e.attrs:sel==='[data-media-tab].active'?('data-media-tab' in e.attrs && active(e)):sel==='[data-media-tab="photos"]'?e.attrs['data-media-tab']==='photos':false;
const findAll=s=>elements.filter(e=>s.split(/,\s*/).some(sel=>matchMedia(e,sel)?true:sel==='[data-navigate]'?!!e.attrs['data-navigate']:sel==='[data-back]'?'data-back'in e.attrs:sel==='.bottom-nav .nav-item'?e.classList.contains('nav-item'):sel.startsWith('.')&&sel.slice(1).split('.').every(cl=>e.classList.contains(cl))));
const doc={addEventListener:noop,getElementById:byId,querySelectorAll:findAll,querySelector:s=>findAll(s)[0]||null};
const stack=[];
const ctx={MEDIA_ALBUMS:[],MEDIA_DATA:{photos:[],videos:[{title:'Video',media_url:'sample.mp4'}]},loadGalleryLikeCounts:noop,loadMediaLikeState:noop,window:win,document:doc,location:{href:'https://test.invalid/'},history:{replaceState:data=>{if(!stack.length)stack.push(data);else stack[stack.length-1]=data},pushState:data=>stack.push(data)},
 setInterval:f=>{intervals.set(++seq,f);return seq},clearInterval:id=>intervals.delete(id),console,
 playTone:noop,renderFansPage:noop,loadLiveStreamPage:noop,loadClubLegends:noop,renderLegendDetail:noop,renderArchiveMedia:noop,publicTournamentLoadStarted:false,loadPublicTournaments:noop,loadManagedSection:noop,fanCurrentUser:null,loadStoryLikeState:noop,liveHlsInstance:null,liveLoadSequence:0,loadClubNotifications:noop,MEDIA_ACTIVE_ALBUM_ID:null,
 STORIES_DATA:[{stories:[{mediaType:'image',caption:'first'},{mediaType:'image',caption:'second'}]},{stories:[{mediaType:'video'}]},{stories:[{mediaType:'image'}]}]};
vm.createContext(ctx);
const testCode=[
 slice('let MEDIA_ALBUMS =','let ARCHIVE_DATA ='),
 slice('const allPages =','const MANAGED_SECTION_TITLES'),
 slice('let currentAppPage =','function renderStories()'),
 slice('let currentStoryIdx =','const REEL_VISITOR_KEY'),
 slice('function closeAllModals()','// --- 1. Player Detail'),
 slice("const menuBtn = document.",'if (notifNavBtn)'),
 slice('function stopLivePlayback()', 'function youtubeEmbedUrl'),
 slice('function cancelIncompleteFanProfile()', 'async function renderFansPage'),
 slice('window.openLightbox =', "document.getElementById('lightboxLikeBtn')?.addEventListener"),
 slice("document.getElementById('closeLightboxBtn')?.addEventListener", '// 6. RENDER VIEWS'),
 slice('// Render photo albums', '// Open each video'),
 slice('function applyClubAlbums(', 'function applyClubArchive('),
 'bindStoryEvents()'].join('\n');
vm.runInContext(testCode,ctx);
ctx.openLightbox=win.openLightbox;
const back=()=>vm.runInContext("(function(){try{return typeof window.handleNativeBackFromApp === 'function' && window.handleNativeBackFromApp() === true;}catch(e){return false;}})()",ctx),isOpen=()=>active(viewer);
const nav=id=>{const button=elements.find(e=>e.attrs['data-navigate']===id);assert(button,id);button.click();assert(active(byId(id)),id)};

const media=byId('mediaPage'),gallery=byId('mediaGalleryContainer'),lightbox=byId('photoLightbox');
const tab=type=>elements.find(e=>e.attrs['data-media-tab']===type);
const headerBack=elements.slice(elements.indexOf(media)+1).find(e=>'data-back' in e.attrs);
const photos=Array.from({length:16},(_,i)=>({id:i+1,title:'photo'+i,media_url:'img-'+i+'.jpg'}));
const albums=[{id:1,title:'Match 1',photos},{id:2,title:'Match 2',photos:photos.slice(0,11)},{id:3,title:'Empty',photos:[]}];
ctx.applyClubAlbums(albums);
const openAlbum=id=>{
 assert(gallery.innerHTML.includes('data-album-id="'+id+'"'));
 gallery.emit('click',{closest:sel=>sel==='.media-album-card'?{dataset:{albumId:id}}:null});
 assert(gallery.classList.contains('media-album-detail'));
};
const openPhoto=idx=>{
 assert(gallery.innerHTML.includes('data-photo-index="'+idx+'"'));
 gallery.emit('click',{closest:sel=>sel==='.media-photo-open'?{dataset:{photoIndex:idx}}:null});
 assert(active(lightbox));assert.equal(byId('lightboxImage').src,'img-'+idx+'.jpg');
};
const browserBack=()=>{assert(stack.length>=2,'browser history missing');stack.pop();win.emit('popstate')};
const grid=()=>active(media)&&gallery.classList.contains('media-albums-grid')&&gallery.innerHTML.includes('data-album-id="1"')&&active(tab('photos'));
const detail=()=>active(media)&&gallery.classList.contains('media-album-detail');
const id=()=>vm.runInContext('MEDIA_ACTIVE_ALBUM_ID',ctx);
home.scrollTop=681;nav('mediaPage');openAlbum(1);media.scrollTop=391;assert.equal(back(),true);
console.log('First Android Back from album:',doc.querySelector('.app-page.active').id,'grid:',grid(),'current album:',id());
if(process.argv[2]==='original.js'){assert(active(home));assert.equal(id(),1);console.log('Bug reproduced on the prior build');process.exit(0)}
assert(grid());assert.equal(id(),null);assert.equal(media.scrollTop,0);assert.equal(back(),true);assert(active(home));assert.equal(home.scrollTop,681);
let count=0;
for(const [action,goBack] of Object.entries({phone:()=>assert.equal(back(),true),arrow:()=>headerBack.click(),browser:browserBack})){
 for(const album of albums)for(const y of [0,173,690.25]){
    stack.length=0;stack.push({appPage:'homePage'});
    const start=590+album.id;home.scrollTop=start;nav('mediaPage');assert(grid());
    media.scrollTop=y;openAlbum(album.id);assert.equal(media.scrollTop,0);assert.equal(id(),album.id);
    media.scrollTop=album.id===3?0:420;
    if(album.photos.length){
     openPhoto(3);
     if(action==='arrow') byId('closeLightboxBtn').click();else goBack();
     assert(!active(lightbox));assert(detail());assert.equal(media.scrollTop,420);assert.equal(id(),album.id);
    }
    goBack();assert(grid(),action);assert.equal(id(),null);assert.equal(media.scrollTop,y);
    goBack();assert(active(home),action);assert.equal(home.scrollTop,start);
    count++;
 }
}
console.log('Back to grid then home with scroll, photos and empty albums:',count,'passes');
home.scrollTop=777;nav('mediaPage');media.scrollTop=93;openAlbum(2);media.scrollTop=315;
for(const overlay of ['sideMenuOverlay','notifOverlay']){
 byId(overlay).classList.add('active');assert.equal(back(),true);assert(!active(byId(overlay)));assert(detail());assert.equal(media.scrollTop,315);
}
assert.equal(back(),true);assert(grid());assert.equal(media.scrollTop,93);
media.scrollTop=246;openAlbum(1);assert.equal(back(),true);assert(grid());assert.equal(media.scrollTop,246);
openAlbum(1);tab('videos').click();assert(gallery.classList.contains('media-videos-list'));assert.equal(back(),true);assert(active(home));assert.equal(home.scrollTop,777);
nav('mediaPage');tab('photos').click();assert(detail());nav('matchesPage');assert.equal(back(),true);assert(active(home));
nav('mediaPage');ctx.applyClubAlbums(albums.slice(1));assert.equal(id(),null);assert(active(media));assert.equal(back(),true);assert(active(home));ctx.applyClubAlbums(albums);
console.log('Other overlays, reopening, video tab, album removed during refresh and section isolation passed');
const origin=1381;
home.scrollTop=origin;nav('matchesPage');assert.equal(back(),true);assert.equal(home.scrollTop,origin);
home.scrollTop=53;rail.scrollLeft=-270;
storyCards[0].click();assert(isOpen());byId('storyTapNext').click();assert.equal(byId('storyCaptionText').textContent,'second');
assert.equal(back(),true);assert(!isOpen());console.log('saved earlier:',origin,'opened:',53,'returned:',home.scrollTop,'horizontal:',rail.scrollLeft);
if(process.argv[2]==='before.js'){assert.equal(home.scrollTop,origin);console.log('Reproduced the problem in build 496');process.exit(0)}
assert.equal(home.scrollTop,53);assert.equal(rail.scrollLeft,-270);assert.equal(intervals.size,0);
assert.equal(back(),false);assert.equal(win.handleNativeBackFromReel(),false);
const exits={Android:back,legacy:()=>win.handleNativeBackFromReel(),popstate:()=>win.emit('popstate'),close:()=>byId('closeStoryViewerBtn').click(),finish:()=>{if(byId('storyMediaVideo').playing)byId('storyMediaVideo').onended();else for(let i=0;i<52;i++)for(const f of [...intervals.values()])f()}};
let n=0;
for(const [name,exit] of Object.entries(exits))for(const index of [1,2])for(const pos of [0,17,64.5]){
 home.scrollTop=pos;rail.scrollLeft=-110-pos;
 storyCards[index].click();assert(isOpen());assert.equal(!!byId('storyMediaVideo').playing,index===1);
 if(process.env.DRIFT==='1'){home.scrollTop=563;rail.scrollLeft=0}
 const ret=exit();if(['Android','legacy'].includes(name))assert.equal(ret,true);
 assert(!isOpen(),name);assert.equal(home.scrollTop,pos,name);assert.equal(rail.scrollLeft,-110-pos);assert.equal(intervals.size,0);
 assert(byId('storyMediaVideo').paused);assert.equal(byId('storyMediaVideo').onended,null);assert(active(home));n++;
}
console.log('Viewer cases passed:',n,'drift:',process.env.DRIFT||0);
const pages=Array.from(new Set(elements.map(e=>e.attrs['data-navigate']).filter(id=>id&&id!=='homePage')));
for(const [i,page] of pages.entries()){
 const offset=251+i*13;home.scrollTop=offset;nav(page);assert(!active(home));assert.equal(back(),true,page);assert(active(home));assert.equal(home.scrollTop,offset,page);
}
console.log('All navigation destinations returning via phone back passed:',pages.length);
home.scrollTop=790;nav('newsPage');win.emit('popstate');assert.equal(home.scrollTop,790);assert(active(home));
home.scrollTop=914;nav('matchesPage');nav('homePage');assert.equal(home.scrollTop,0);
home.scrollTop=480;nav('homePage');assert.equal(home.scrollTop,0);
home.scrollTop=317;nav('newsPage');nav('settingsPage');assert.equal(back(),true);assert.equal(home.scrollTop,317);
elements.push(el({id:"newsGalleryLightbox"}));
for(const id of ['sideMenuOverlay','notifOverlay','articleModalOverlay','newsGalleryLightbox']) {
 byId(id).classList.add('active');assert.equal(back(),true,id);assert(!active(byId(id)),id);assert.equal(home.scrollTop,317);
}
assert.equal(back(),false);console.log('Home icon, section chains, browser back and other overlays passed');

const go={phone:()=>assert.equal(back(),true),browser:browserBack,arrow:()=>headerBack.click()};
let rounds=0;
for(const first of Object.keys(go))for(const second of Object.keys(go)){
 stack.length=0;stack.push({appPage:'homePage'});
 home.scrollTop=824;nav('mediaPage');media.scrollTop=129;openAlbum(1);media.scrollTop=399;
 openPhoto(13);assert.equal(back(),true);assert(detail());assert(!active(lightbox));assert.equal(media.scrollTop,399);
 go[first]();assert(grid());assert.equal(media.scrollTop,129);
 go[second]();assert(active(home));assert.equal(home.scrollTop,824);assert.equal(back(),false);
 rounds++;
}
console.log('Android bridge, successive presses and mixed Back methods passed:',rounds);
