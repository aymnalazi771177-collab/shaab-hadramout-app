// The gallery is public, but the API also serves private submissions. Never put an
// authenticated image response, a session, or a private album in this database.
window.createMadrajCache = function(base) {
 'use strict';
 const name='shaab-madraj-public-v1';
 const MAX_BYTES=160*1024*1024;
 const upgrades=new Map(),originals=new Set();
 const urls=new Map(),pending=new Map(),saved=new Map();
 let db,allowed=new Set(),used=0,revision=0,queue=[],warming=0;
 const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
 function open(){
  return new Promise((resolve,reject)=>{
   const r=indexedDB.open(name,1);
   r.onupgradeneeded=()=>{
    r.result.createObjectStore('state');
    r.result.createObjectStore('images').createIndex('bytes','size');
   };
   r.onblocked=r.onerror=()=>reject(Error('offline store unavailable'));
   r.onsuccess=()=>resolve(r.result);
  });
 }
 function transact(store,mode,action){
  return new Promise((resolve,reject)=>{
   const tx=db.transaction(store,mode);
   const req=action(tx.objectStore(store));
   tx.oncomplete=()=>resolve(req?.result);
   tx.onabort=()=>reject(tx.error);
  });
 }
 function normalize(data){
  if(!data||!Array.isArray(data.albums)||!Array.isArray(data.winners)||typeof data.week!=='string')throw Error('Invalid gallery');
  const albums=data.albums.map(a=>{
   if(a.status!=='published'||!uuid.test(a.id)||!Array.isArray(a.photos)||!a.photos.some(p=>p.id===a.cover))throw Error('Unpublished album');
   const photos=a.photos.map(p=>{
    if(!uuid.test(p.id))throw Error('Invalid photo');
    return {id:p.id,likes:Number(p.likes)||0,liked:false};
   });
   const {id,title,city,caption,source,cover,created,rev,status}=a;
   return {id,title,city,caption,source,cover,created,rev,status,photos};
  });
  const winners=data.winners.filter(w=>uuid.test(w.album)&&uuid.test(w.photo)).map(({album,photo,week,name,city})=>({album,photo,week,name,city}));
  return {albums,winners,week:data.week};
 }
 async function restore(){
  try{
   db=await open();
   db.onversionchange=()=>{db.close();db=null};
   const [snapshot]=await Promise.all([
    transact('state','readonly',s=>s.get('feed')),
    transact('images','readonly',s=>{
     const scan=s.index('bytes').openKeyCursor();
     scan.onsuccess=()=>{const c=scan.result;if(c){saved.set(c.primaryKey,c.key);used+=c.key;c.continue()}};
    })
   ]);
   return snapshot?normalize(snapshot):null;
  }catch{return null}
 }
 function remember(data){
  if(!db)return;
  const value=normalize(data);
  transact('state','readwrite',s=>s.put(value,'feed')).catch(()=>{});
 }
 function drop(id){
  originals.delete(id);
  if(urls.has(id)){URL.revokeObjectURL(urls.get(id));urls.delete(id)}
  if(saved.has(id)){used-=saved.get(id);saved.delete(id)}
 }
 async function download(id){
  if(navigator.onLine===false)throw Error('offline');
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),25000);
  try{
   const response=await fetch(base+'image/'+id+(id[14]==='8'?'?grid=1':''),{signal:controller.signal,credentials:'omit',cache:'no-store',redirect:'error'});
   if(!response.ok||!/^image\/(jpeg|webp|png)\b/i.test(response.headers.get('Content-Type')||''))throw Error('image unavailable');
   const blob=await response.blob();
   if(!blob.size||blob.size>2600000||!allowed.has(id))throw Error('invalid image');
   const full=id[14]==='8'&&response.headers.get('X-Madraj-Preview')==='0';
   if(full)originals.add(id);
   if(db&&used+blob.size<=MAX_BYTES){
    used+=blob.size;
    try{
     await transact('images','readwrite',s=>s.put({blob,size:blob.size,full},id));
     if(allowed.has(id))saved.set(id,blob.size);
     else{
      used-=blob.size;
      transact('images','readwrite',s=>s.delete(id)).catch(()=>{});
     }
    }catch{used-=blob.size;queue=[]}
   }else if(db){
    // Avoid downloading the rest of a large gallery when storage is full.
    queue=[];
   }
   return blob;
  }finally{clearTimeout(timer)}
 }
 async function read(id){
  if(saved.has(id)){
   try{
    const {blob,full}=await transact('images','readonly',s=>s.get(id));
    if(blob?.size){if(full)originals.add(id);return blob}
   }catch{}
   drop(id);
  }
  return download(id);
 }
 function load(id){
  if(!pending.has(id))pending.set(id,read(id).finally(()=>pending.delete(id)));
  return pending.get(id);
 }
 function pump(){
  if(!db||navigator.onLine===false||used>=MAX_BYTES)return;
  while(warming<2&&queue.length){
   const id=queue.shift();
   if(saved.has(id)||pending.has(id)||urls.has(id)||!allowed.has(id))continue;
   warming++;
   load(id).catch(()=>{}).finally(()=>{warming--;pump()});
  }
 }
 function update(data,online){
  const snapshot=normalize(data);
  const ids=new Set();
  const top=snapshot.winners.find(w=>w.week===snapshot.week);
  if(top)ids.add(top.photo);
  for(const a of snapshot.albums)ids.add(a.cover);
  for(const a of snapshot.albums)for(const p of a.photos)ids.add(p.id);
  allowed=ids;revision++;
  if(!online)return;
  remember(snapshot);
  // Image UUIDs are immutable. Retain the latest covers first and discard
  // withdrawn IDs only after a successful complete feed, never on a timeout.
  let budget=MAX_BYTES;
  const removed=[];
  for(const id of ids){
   if(!saved.has(id))continue;
   if(saved.get(id)<=budget)budget-=saved.get(id);
   else removed.push(id);
  }
  for(const id of new Set([...saved.keys(),...urls.keys()]))if(!ids.has(id))removed.push(id);
  removed.forEach(drop);
  if(db&&removed.length)transact('images','readwrite',s=>{for(const id of removed)s.delete(id)}).catch(()=>{});
  queue=[...ids].filter(id=>!saved.has(id));
  const generation=revision;
  setTimeout(()=>{if(generation===revision)pump()},150);
 }
 // An opened full-resolution image replaces its preview on disk, within the
 // same offline budget. Failed or interrupted downloads leave the preview usable.
 async function original(id){
  const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),45000);
  try{
   const response=await fetch(base+'image/'+id+'?full=1',{signal:ctrl.signal,cache:'no-store',redirect:'error',credentials:'omit'});
   if(!response.ok||!/^image\/(jpeg|webp|png)\b/i.test(response.headers.get('Content-Type')||''))throw Error('no original');
   const blob=await response.blob();
   if(!blob.size||blob.size>2600000||!allowed.has(id))throw Error('invalid image');
   const prev=saved.get(id)||0,delta=blob.size-prev;
   if(db&&used+delta<=MAX_BYTES){
    used+=delta;
    try{
     await transact('images','readwrite',s=>s.put({blob,size:blob.size,full:true},id));
     if(allowed.has(id))saved.set(id,blob.size);
     else{
      used-=delta;
      transact('images','readwrite',s=>s.delete(id)).catch(()=>{});
     }
    }catch{used-=delta}
   }
   return blob;
  }finally{clearTimeout(timer)}
 }
 async function upgrade(img,id){
  if(id[14]!=='8'||!img.closest('#madrajViewer')||navigator.onLine===false||originals.has(id))return;
  try{
   if(!upgrades.has(id))upgrades.set(id,original(id).finally(()=>upgrades.delete(id)));
   const blob=await upgrades.get(id);
   if(!img.isConnected||!allowed.has(id))return;
   if(!originals.has(id)){
    const prior=urls.get(id);
    urls.set(id,URL.createObjectURL(blob));originals.add(id);
    if(prior)URL.revokeObjectURL(prior);
   }
   img.src=urls.get(id);
  }catch{/* Stay on the available version, including offline. */}
 }
 async function show(img){
  const id=img.dataset.mjPublic;
  if(!img.isConnected||!allowed.has(id)||img.dataset.mjBusy||img.hasAttribute('src'))return;
  img.dataset.mjBusy='1';
  try{
   if(!urls.has(id)){
    const blob=await load(id);
    if(!img.isConnected||!allowed.has(id))return;
    if(!urls.has(id))urls.set(id,URL.createObjectURL(blob));
    // Limit resident Blob handles while preserving every image still in view.
    if(urls.size>64){
     const visible=new Set(Array.from(document.querySelectorAll('img[data-mj-public]'),x=>x.dataset.mjPublic));
     for(const [key,url] of urls){
      if(urls.size<=64)break;
      if(!visible.has(key)){URL.revokeObjectURL(url);urls.delete(key);originals.delete(key)}
     }
    }
   }
   img.src=urls.get(id);upgrade(img,id);
  }catch{img.alt='الصورة غير محفوظة على الجهاز بعد'}
  finally{delete img.dataset.mjBusy}
 }
 const observer=typeof IntersectionObserver==='function'?new IntersectionObserver(entries=>{
  for(const x of entries)if(x.isIntersecting){observer.unobserve(x.target);show(x.target)}
 },{rootMargin:'300px'}):null;
 function hydrate(root){
  // Show the first rows even during a page transition, before observer layout.
  let position=0;
  for(const img of root.querySelectorAll('img[data-mj-public]')){
   const firstRows=position++<6;
   if(img.hasAttribute('src'))continue;
   const id=img.dataset.mjPublic;
   if(urls.has(id)){img.src=urls.get(id);upgrade(img,id)}
   else if(firstRows||!observer||img.closest('#madrajHome,#madrajViewer,.mj-hero'))show(img);
   else observer.observe(img);
  }
 }
 return {restore,remember,update,hydrate,has:id=>allowed.has(id),reset:()=>observer?.disconnect()};
};
