import { DatabaseSync } from 'node:sqlite';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import worker from '../worker.mjs';
const sql=new DatabaseSync(':memory:');
sql.exec(fs.readFileSync(new URL('../schema.sql',import.meta.url),'utf8'));
const objects=new Map(),properties=new Map();
const env={
 DB:{prepare(q){let args=[];const s=sql.prepare(q);return{bind(...a){args=a;return this},first(){return s.get(...args)},all(){return{results:s.all(...args),meta:{size_after:65536}}},run(){return s.run(...args)}}},
 batch(jobs){sql.exec('BEGIN');try{const out=jobs.map(j=>j.all());sql.exec('COMMIT');return out}catch(e){sql.exec('ROLLBACK');throw e}}},
 PHOTOS:{
 async put(k,b,opts){objects.set(k,b);properties.set(k,{size:b.length,customMetadata:opts.customMetadata})},
 async head(k){return properties.get(k)},
 async get(k,opts){
  const bytes=objects.get(k);if(!bytes)return null;
  const r=opts?.range;
  return {body:r?bytes.slice(r.offset,r.offset+r.length):bytes};
 },async delete(keys){for(const k of [keys].flat())objects.delete(k)},
 async list({prefix,cursor}){
  const matching=Array.from(objects,([key,b])=>({key,size:b.length})).filter(o=>o.key.startsWith(prefix));
  const start=Number(cursor||0),end=start+4;
  return {objects:matching.slice(start,end),truncated:end<matching.length,cursor:String(end)}
 }}
};
globalThis.fetch=async (url,opts)=>{
 assert.equal(opts.redirect,'manual','Cloudflare must not follow account redirects');
 assert.equal(opts.cache,'no-store');
 const token=opts.headers.Authorization.slice(7);
 if(token==='moved')return Response.redirect('https://example.invalid/',302);
 if(token==='offline')throw Error('network');
 if(token==='invalid-json')return new Response('unavailable');
 if(url.endsWith('/api/auth')&&['manager','reader','storage','owner'].includes(token))return Response.json({success:true,admin:{id:11,owner:token==='owner',permissions:token==='manager'?['media']:token==='storage'?['admins']:['news']}});
 if(url.endsWith('/api/fans')&&['a','b'].includes(token))return Response.json({success:true,user:{id:token}});
 return new Response(null,{status:401});
};
async function call(route,token,body,expected=200,admin=['manager','reader','storage','owner'].includes(token)){
 const h={Origin:'https://aymnalazi771177-collab.github.io'};
 if(token)h.Authorization='Bearer '+token;if(admin)h['X-Madraj-Role']='admin';
 const options={method:body?'POST':'GET',headers:h};
 if(body){options.body=body instanceof Uint8Array?body:JSON.stringify(body);h['Content-Type']=body instanceof Uint8Array?'image/jpeg':'application/json'}
 const r=await worker.fetch(new Request('https://stand.invalid/v1/madraj/'+route,options),env);
 const result=r.headers.get('content-type').includes('json')?await r.json():new Uint8Array(await r.arrayBuffer());
 assert.equal(r.status,expected,route+' '+JSON.stringify(result).slice(0,120));return result
}
const photo=new Uint8Array([255,216,255,...new Array(92).fill(0),255,217]);
async function upload(actor,count){const ids=[];for(let i=0;i<count;i++)ids.push((await call('upload',actor,photo)).id);return ids}
const admin=()=>call('feed','manager'),feed=()=>call('feed'),mine=()=>call('feed?scope=mine','a');
const img=id=>'image/'+id;
const form=arr=>({title:'مشجع',city:'المكلا',caption:'ألبوم',cover:arr[0],photos:arr,consent:true});
for(const name of ['moved','offline','invalid-json']){
 for(const manager of [true,false]){
  const error=await call('feed',name,null,503,manager);
  assert.match(error.message,/خدمة حسابات النادي/);
 }
}
await call('upload',null,photo,401);await call('feed','reader',undefined,403);
await call('upload','a',new Uint8Array(64),400);
for(const role of ['reader','manager','a'])await call('storage-usage',role,undefined,403);
await call('storage-usage',null,undefined,401,true);
await call('feed','storage',undefined,403);
async function usage(who='storage'){
 let objects=0,bytes=0,cursor='',pending;
 do{
  const r=await call('storage-usage'+(cursor?'?cursor='+cursor:''),who);
  if(!cursor){assert.equal(r.d1Bytes,65536);pending=r.pendingCleanup}
  bytes+=r.bytes;objects+=r.objects;cursor=r.nextCursor;
 }while(cursor);
 return {objects,bytes,pending};
}
assert.equal((await usage('owner')).objects,0);
const ids=await upload('a',6);
assert.deepEqual(await usage(),{objects:6,bytes:photo.length*6,pending:0});
await call('save','a',form(ids),400);
const draft=form(ids.slice(0,5));
await call('save','b',draft,403);
await call('save','a',{...draft,consent:false},400);
await call('save','a',{...draft,status:'published',source:'club'});
await call('save','a',form([ids[5]]));
assert.equal((await feed()).albums.length,0);
assert.equal((await mine()).albums.length,2);
assert.equal((await call('feed?scope=mine','b')).albums.length,0);
await call(img(ids[0]),null,undefined,401);await call(img(ids[0]),'b',undefined,404);
await call(img(ids[0]),'a');await call(img(ids[0]),'manager');
const row=(await admin()).albums.find(a=>a.photos.length===5);
assert.equal(row.status,'pending');assert.equal(row.source,'fans');
const mod={id:row.id,rev:row.rev,status:'published'};
await call('moderate','a',mod,403);
await call('moderate','reader',mod,403);
await call('moderate','manager',mod);
await call('moderate','manager',mod,409);
assert.equal((await feed()).albums.length,1);
assert.deepEqual(await call(img(ids[0])),photo);
const rejected=(await admin()).albums.find(a=>a.status==='pending');
await call('moderate','manager',{id:rejected.id,rev:1,status:'rejected',reason:'غير واضحة'});
assert.equal((await mine()).albums.find(a=>a.id===rejected.id).reason,'غير واضحة');
assert(!JSON.stringify(await feed()).includes('غير واضحة'));
for(let i=0;i<2;i++)assert.equal((await call('like','a',{photo:ids[3],active:true})).likes,1);
await call('like','b',{photo:ids[3],active:true});
assert.equal((await call('like','a',{photo:ids[3],active:false})).likes,1);
await call('winner','a',{photo:ids[2]},403);await call('winner','manager',{photo:ids[2],name:'سالم'});
assert.equal((await feed()).winners[0].photo,ids[2]);
const many=await upload('manager',55);
await call('save','manager',form(many));
const club=(await admin()).albums.find(a=>a.source==='club');
assert.equal(club.photos.length,55);assert.equal(club.status,'published');
const extra=await upload('manager',2),list=extra.concat(many.slice(1).reverse());
await call('save','manager',{...form(list),id:club.id,rev:club.rev,cover:list[3]});
const updated=(await feed()).albums.find(a=>a.source==='club');
assert.deepEqual(updated.photos.map(p=>p.id),list);assert.equal(updated.cover,list[3]);
await call(img(many[0]),null,undefined,404);
assert(!objects.has('stand/'+many[0]));
assert.equal((await usage()).objects,62);
await call('delete','manager',{id:club.id,rev:1},409);
assert.equal((await usage()).objects,62);
await call('moderate','manager',{...mod,rev:2,status:'hidden'});
assert.equal((await feed()).winners.length,0);
await call('delete','manager',{id:club.id,rev:2});
assert.equal((await feed()).albums.length,0);
assert.equal(objects.size,6,'immediate removal of all 56 club files');
assert.equal((await usage()).objects,6);
for(const id of ids)assert(objects.has('stand/'+id),'hidden and rejected fan uploads preserved');
const keep=await upload('manager',1);
const d=env.PHOTOS.delete;
env.PHOTOS.delete=async()=>{throw Error('R2 offline')};
const failure=await call('delete','manager',{id:row.id,rev:3});
assert.equal(failure.cleanupPending,true);
assert.deepEqual(await usage(),{objects:7,bytes:photo.length*7,pending:5});
await call('save','a',form([ids[1]]),403);
env.PHOTOS.delete=d;
await worker.scheduled({},env);
assert.deepEqual(await usage(),{objects:2,bytes:photo.length*2,pending:0});
assert(objects.has('stand/'+keep[0])&&objects.has('stand/'+ids[5]));
assert.equal(sql.prepare('SELECT count(*) AS c FROM hearts').get().c,0);
assert.equal(sql.prepare('SELECT count(*) AS c FROM winners').get().c,0);
sql.prepare('UPDATE photos SET created=0 WHERE id=?').run(keep[0]);
await worker.scheduled({},env);
assert.equal((await usage()).objects,1);
assert(objects.has('stand/'+ids[5]));
console.log('PASS immediate single and bulk R2 deletion, delayed retry, stale edits, orphan grace period, privacy, storage pagination, independent roles');
console.log('PASS: account separation, roles, consent, pending protection, two submissions, 1/5/6, direct 55, edit 56, remove, order, cover, likes, weekly photo, rejection, hiding, deletion, stale revisions and cleanup.');


// Packed originals must remain private until approved, and share one deletion.
const small=photo;
const png=new Uint8Array(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64'));
const blob=new Uint8Array([...small,...png]);
const make=async (preview,type='image/png')=>worker.fetch(new Request('https://stand.invalid/v1/madraj/upload?preview='+preview,
 {method:'POST',headers:{'Content-Type':type,Authorization:'Bearer b'},body:blob}),env);
assert.equal((await make(small.length+1)).status,400);
assert.equal((await make(small.length,'image/webp')).status,400);
assert.equal((await make(-1)).status,400);
const packed=await (await make(small.length)).json();
assert.equal(packed.id[14],'8');
await call('save','b',form([packed.id]));
const source=img(packed.id)+'?full=1';
await call(source,null,undefined,401);
assert.deepEqual(await call(source,'b'),png);
const album=(await admin()).albums.find(a=>a.cover===packed.id);
await call('moderate','manager',{id:album.id,rev:album.rev,status:'published'});
assert.deepEqual(await call(img(packed.id)),small);
assert.deepEqual(await call(source),png);
assert.deepEqual(await call(img(packed.id)+'?grid=1'),png);
assert.equal((await usage()).objects,2);
await call('delete','manager',{id:album.id,rev:album.rev+1});
assert.equal((await usage()).objects,1);
await call(source,null,undefined,404);
console.log('PASS protected preview, original, legacy read, moderation, single object and cleanup');
