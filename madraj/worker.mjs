// Standalone fan-gallery API. Authentication uses the app's existing read-only identity endpoints.
const ORIGINS = new Set(['https://shaab-hadramout.pages.dev','https://aymnalazi771177-collab.github.io']);
const ROOT='/v1/madraj/';
const idPattern=/^[a-f0-9-]{36}$/;
class GalleryError extends Error {constructor(status,message){super(message);this.status=status}}
function fail(status,message){throw new GalleryError(status,message)}
function field(v,n,required=false){
 if(typeof v!=='string' && v!=null)fail(400,'تحقق من الحقول');
 const value=(v||'').trim();
 if((required&&!value)||value.length>n)fail(400,'تحقق من الحقول وطول النص');
 return value;
}
function weekStart(){
 const d=new Date(Date.now()+10800000);
 d.setUTCDate(d.getUTCDate()-d.getUTCDay());
 return d.toISOString().slice(0,10);
}
async function identity(req,admin,env,permission='media'){
 const auth=req.headers.get('authorization');
 if(!auth?.startsWith('Bearer ')||auth.length>8192)fail(401,'سجّل الدخول أولاً');
 const path=admin?'/api/auth':'/api/fans';
 // Workers only accepts manual/follow. Do not forward a bearer token to a redirect.
 const unavailable=()=>fail(503,'تعذر الاتصال بخدمة حسابات النادي مؤقتاً، حاول مجدداً');
 let result;
 try{
  result=await fetch('https://shaab-hadramout.pages.dev'+path,{
   method:'GET',headers:{Authorization:auth,Accept:'application/json','Cache-Control':'no-store'},
   redirect:'manual',cache:'no-store'});
 }catch{return unavailable()}
 if(result.status===401||result.status===403)fail(result.status,'تعذر التحقق من الحساب، سجّل الدخول مجدداً');
 if(!result.ok)return unavailable();
 let data;
 try{data=await result.json()}catch{return unavailable()}
 if(!data||typeof data!=='object')return unavailable();
 const user=admin?data.admin:data.user;
 if(data.success===false||!user)fail(401,'انتهت الجلسة');
 if(admin){
  const perms=Array.isArray(user.permissions)?user.permissions:[];
  if(!(user.owner===true||user.username==='owner'||user.id===0||user.id==='0'||perms.includes('*')||perms.includes(permission)))fail(403,permission==='admins'?'تحتاج إلى صلاحية إدارة التخزين':'تحتاج إلى صلاحية إدارة الألبومات');
  return 'admin:'+String(user.id??user.username??'owner');
 }
 if(!user.id)fail(401,'سجّل الدخول بحساب المشجع');
 return 'fan:'+user.id;
}
async function bounded(req,max){
 if(!req.body)fail(400,'طلب فارغ');
 const reader=req.body.getReader(),chunks=[];let length=0;
 while(true){
  const {value,done}=await reader.read();if(done)break;
  length+=value.length;
  if(length>max){await reader.cancel();fail(413,'حجم الطلب كبير')}
  chunks.push(value)
 }
 const bytes=new Uint8Array(length);let i=0;
 for(const part of chunks){bytes.set(part,i);i+=part.length}
 return bytes;
}
// IDs come only from committed UPDATE ... RETURNING rows. A retired image
// cannot be reattached. Keep its row until R2 has acknowledged deletion.
async function purgeRetired(env,rows){
 if(!rows.length)return;
 const ids=rows.map(row=>row.id);
 await env.PHOTOS.delete(ids.map(id=>'stand/'+id));
 await env.DB.prepare('DELETE FROM photos WHERE retired=1 AND album IS NULL AND id IN (SELECT value FROM json_each(?))').bind(JSON.stringify(ids)).run();
}
async function storageUsage(env,url){
 const cursor=url.searchParams.get('cursor')||undefined;
 if(cursor&&cursor.length>4096)fail(400,'مؤشر القراءة غير صالح');
 const page=await env.PHOTOS.list({prefix:'stand/',limit:1000,cursor});
 const usage={objects:page.objects.length,bytes:page.objects.reduce((total,o)=>total+o.size,0),
  nextCursor:page.truncated?page.cursor:null};
 if(!cursor){
  const stats=await env.DB.prepare('SELECT count(*) AS pending FROM photos WHERE retired=1 AND album IS NULL').all();
  const size=stats.meta?.size_after;
  usage.d1Bytes=Number.isSafeInteger(size)&&size>0?size:null;
  usage.pendingCleanup=stats.results[0].pending;
 }
 return usage;
}
async function execute(req,env,url,headers){
 const db=env.DB,files=env.PHOTOS;
 const q=(sql,...values)=>values.length?db.prepare(sql).bind(...values):db.prepare(sql);
 const all=async(sql,...args)=>(await q(sql,...args).all()).results;
 const route=url.pathname.slice(ROOT.length);
 const admin=req.headers.get('x-madraj-role')==='admin';
 const get=req.method==='GET';
 const json=o=>Response.json(o,{headers});
 const privateScope=admin||url.searchParams.get('scope')==='mine';
 if(get&&route==='ping')return json({ok:true});
 if(get&&route==='storage-usage'){
  if(!admin)fail(403,'للإدارة فقط');
  await identity(req,true,env,'admins');
  return json(await storageUsage(env,url));
 }
 if(get&&route.startsWith('image/')){
  const id=route.slice(6);
  if(!idPattern.test(id))fail(404,'الصورة غير متاحة');
  const row=await q('SELECT a.status,a.owner FROM photos p JOIN albums a ON a.id=p.album WHERE p.id=?',id).first();
  if(!row)fail(404,'الصورة غير متاحة');
  if(row.status!=='published'){
   const who=await identity(req,admin,env);
   if(!admin && row.owner!==who)fail(404,'الصورة غير متاحة');
  }
  const obj=await files.get('stand/'+id);
  if(!obj)fail(404,'الصورة غير متاحة');
  return new Response(obj.body,{headers:{...headers,'Content-Type':'image/jpeg','Content-Security-Policy':"default-src 'none'; sandbox"}});
 }
 if(get&&route==='feed'){
  const me=privateScope||req.headers.has('authorization')?await identity(req,admin,env):'';
  const clause=admin?'1=1':privateScope?'a.owner=?':"a.status='published'";
  const args=!admin&&privateScope?[me]:[];
  const albums=await all('SELECT a.id,a.source,a.title,a.caption,a.city,a.status,a.created,a.rev,a.cover'+(privateScope?',a.reason':'')+' FROM albums a WHERE '+clause+' ORDER BY created DESC',...args);
  const lookup=new Map(albums.map(a=>[a.id,Object.assign(a,{photos:[]})]));
  const photos=await all('SELECT p.id,p.album,COUNT(h.fan) AS likes,MAX(CASE WHEN h.fan=? THEN 1 ELSE 0 END) AS liked FROM photos p JOIN albums a ON a.id=p.album LEFT JOIN hearts h ON h.photo=p.id WHERE '+clause+' GROUP BY p.id ORDER BY p.position',me,...args);
  for(const p of photos)lookup.get(p.album)?.photos.push({id:p.id,likes:p.likes,liked:!!p.liked});
  const winners=privateScope&&!admin?[]:await all("SELECT w.*,p.album FROM winners w JOIN photos p ON w.photo=p.id JOIN albums a ON a.id=p.album WHERE a.status='published' ORDER BY week DESC");
  return json({albums:albums.filter(a=>a.photos.length),winners,week:weekStart()});
 }
 if(req.method!=='POST')fail(404,'المسار غير موجود');
 const me=await identity(req,admin,env);
 if(route==='upload'){
  if(req.headers.get('content-type')!=='image/jpeg'||+(req.headers.get('content-length')||0)>2600000)fail(400,'اختر صورة مناسبة');
  if(!admin && (await q('SELECT COUNT(*) AS n FROM photos WHERE owner=? AND created>?',me,Date.now()-3600000).first()).n>=40)fail(429,'انتظر قليلاً قبل رفع المزيد من الصور');
  const data=await bounded(req,2600000);
  if(data.length>2600000||data.length<64||data[0]!==255||data[1]!==216||data[2]!==255||data.at(-2)!==255||data.at(-1)!==217)fail(400,'ملف الصورة غير صالح');
  const id=crypto.randomUUID();
  await q('INSERT INTO photos(id,owner,created) VALUES(?,?,?)',id,me,Date.now()).run();
  await files.put('stand/'+id,data,{httpMetadata:{contentType:'image/jpeg'}});
  return json({id});
 }
 if(!req.headers.get('content-type')?.includes('application/json'))fail(415,'تحقق من البيانات');
 const raw=new TextDecoder().decode(await bounded(req,32000));
 let b;try{b=JSON.parse(raw)}catch{fail(400,'تحقق من البيانات')}
 if(!b||typeof b!=='object'||Array.isArray(b)||(b.id&&!idPattern.test(b.id)))fail(400,'تحقق من البيانات');
 if(route==='like'||route==='winner'){
  if(route==='winner'&&!admin||route==='like'&&admin)fail(403,'غير مسموح');
  if(route==='like'&&typeof b.active!=='boolean')fail(400,'تحقق من الإعجاب');
  if(!idPattern.test(b.photo))fail(400,'اختر صورة');
  const p=await q("SELECT a.id,a.title,a.city FROM photos p JOIN albums a ON a.id=p.album WHERE p.id=? AND a.status='published'",b.photo).first();
  if(!p)fail(404,'اختر صورة منشورة');
  if(route==='winner'){
   await q('INSERT OR REPLACE INTO winners(week,photo,name,city) VALUES(?,?,?,?)',weekStart(),b.photo,field(b.name||p.title,90,true),field(b.city??p.city,60)).run();
   return json({ok:true});
  }
  await q(b.active?'INSERT OR IGNORE INTO hearts(photo,fan) VALUES(?,?)':'DELETE FROM hearts WHERE photo=? AND fan=?',b.photo,me).run();
  return json({liked:!!b.active,likes:(await q('SELECT count(*) AS likes FROM hearts WHERE photo=?',b.photo).first()).likes});
 }
 if(!admin&&(b.id||route!=='save'))fail(403,'غير مسموح');
 const old=b.id?await q('SELECT * FROM albums WHERE id=?',b.id).first():null;
 if(b.id&&!old)fail(404,'الألبوم غير متاح');
 if(old&&old.rev!==b.rev)fail(409,'تغيّر الألبوم. حدّث القائمة ثم أعد المحاولة');
 const batch=[];let retiredIndex=-1;
 // D1 batch is atomic. A failed check rolls the whole edit back, including image links.
 // Check the exact revision inside the transaction. No connection-local changes() state.
 const guard=(sql,...args)=>batch.push(q('INSERT INTO version_guard(valid) SELECT ('+sql+')',...args),q('DELETE FROM version_guard'));
 if(old)guard('EXISTS(SELECT 1 FROM albums WHERE id=? AND rev=?)',old.id,old.rev);
 if(route==='moderate'&&old){
  if(!['published','rejected','hidden'].includes(b.status)||b.status==='rejected'&&old.source!=='fans')fail(400,'حالة غير صالحة');
  const reason=b.status==='rejected'?field(b.reason,250,true):'';
  batch.push(q('UPDATE albums SET status=?,reason=?,rev=rev+1 WHERE id=? AND rev=?',b.status,reason,b.id,b.rev));
 }else if(route==='delete'&&old){
  retiredIndex=batch.length;
  batch.push(q('UPDATE photos SET retired=1 WHERE album=? RETURNING id',b.id),q('DELETE FROM albums WHERE id=? AND rev=?',b.id,b.rev));
 }else if(route==='save'){
  const ids=b.photos;
  const max=admin&&old?.source!=='fans'?150:5;
  if(!Array.isArray(ids)||!ids.length||ids.length>max||new Set(ids).size!==ids.length||ids.some(x=>typeof x!=='string'||!idPattern.test(x))||!ids.includes(b.cover))fail(400,'اختر الصور والغلاف ضمن العدد المسموح');
  if(!admin&&b.consent!==true)fail(400,'الموافقة على النشر مطلوبة');
  const title=field(b.title,90,true),city=field(b.city,60),caption=field(b.caption,750);
  const id=old?.id||crypto.randomUUID(),list=JSON.stringify(ids);
  const valid=await q('SELECT COUNT(*) n FROM photos WHERE retired=0 AND id IN (SELECT value FROM json_each(?)) AND (album=? OR (album IS NULL AND owner=?))',list,id,me).first();
  if(valid.n!==ids.length)fail(403,'الصور غير متاحة لهذا الألبوم');
  if(old){
   batch.push(q('UPDATE albums SET title=?,city=?,caption=?,cover=?,rev=rev+1 WHERE id=? AND rev=?',title,city,caption,b.cover,id,b.rev));
   retiredIndex=batch.length;
   batch.push(q('UPDATE photos SET retired=1,album=NULL WHERE album=? AND id NOT IN (SELECT value FROM json_each(?)) RETURNING id',id,list));
  }else{
   batch.push(q('INSERT INTO albums(id,owner,source,title,city,caption,cover,status,created,consent) VALUES(?,?,?,?,?,?,?,?,?,?)',id,me,admin?'club':'fans',title,city,caption,b.cover,admin?'published':'pending',Date.now(),admin?0:1));
  }
  batch.push(q('UPDATE photos SET album=?,position=(SELECT key FROM json_each(?) WHERE value=photos.id) WHERE id IN (SELECT value FROM json_each(?)) AND retired=0 AND (album=? OR (album IS NULL AND owner=?))',id,list,list,id,me));
  guard('SELECT COUNT(*)=? FROM photos WHERE album=? AND retired=0 AND id IN (SELECT value FROM json_each(?))',ids.length,id,list);
 }else fail(400,'طلب غير صالح');
 let committed;
 try{committed=await db.batch(batch)}catch(e){
  if(/CHECK constraint/i.test(e.message))fail(409,'تغيّر الألبوم. حدّث القائمة ثم أعد المحاولة');
  throw e;
 }
 if(retiredIndex>=0){
  try{
   await purgeRetired(env,committed[retiredIndex].results);
  }catch{
   // The edit already committed. Never suggest resubmitting it; cron will retry.
   console.warn(JSON.stringify({event:'madraj_cleanup_pending'}));
   return json({ok:true,cleanupPending:true});
  }
 }
 return json({ok:true});
}
export default {
 async fetch(req,env){
  const url=new URL(req.url),origin=req.headers.get('origin');
  const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Vary':'Origin'};
  if(origin && origin!==url.origin&&!ORIGINS.has(origin))return new Response(null,{status:403});
  if(origin)headers['Access-Control-Allow-Origin']=origin;
  if(req.method==='OPTIONS')return new Response(null,{status:204,headers:{...headers,'Access-Control-Allow-Methods':'GET, POST, OPTIONS','Access-Control-Allow-Headers':'Content-Type, Authorization, X-Madraj-Role','Access-Control-Max-Age':'7200'}});
  try{
   if(url.pathname.startsWith(ROOT))return await execute(req,env,url,headers);
   return new Response(null,{status:404});
  }catch(e){
   const status=e instanceof GalleryError?e.status:500;
   return Response.json({message:status!==500?e.message:'تعذّر إكمال الطلب، حدّث الصفحة وحاول مجدداً'},{status,headers});
  }
 },
 async scheduled(event,env){
  // Recheck eligibility and mark in one statement so a concurrent save wins
  // or sees a retired row. Never purge hidden, rejected or pending albums.
  const stale=await env.DB.prepare(`UPDATE photos SET retired=1 WHERE id IN (
   SELECT id FROM photos WHERE album IS NULL AND (retired=1 OR created<?)
   ORDER BY retired DESC,created LIMIT 100
  ) AND album IS NULL RETURNING id`).bind(Date.now()-86400000).all();
  await purgeRetired(env,stale.results);
 }
};
