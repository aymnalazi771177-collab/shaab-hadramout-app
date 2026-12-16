// Run the packaged module under workerd. No production DB, users, images or credentials.
import {Miniflare} from "miniflare";
import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
let called=0;
const file=new URL('../worker.mjs',import.meta.url);
const schema=readFileSync(new URL('../schema.sql',import.meta.url),'utf8');
const current=readFileSync(file,'utf8');
async function verify(before){
 const script=before?current.replace("redirect:'manual'","redirect:'error'"):current;
 const mf=new Miniflare({
  modules:true,script,compatibilityDate:"2025-11-01",d1Databases:["DB"],r2Buckets:["PHOTOS"],
  outboundService: async req=>{
   called++;
   const t=req.headers.get('authorization');
   if(t==='Bearer admin-fixture' && new URL(req.url).pathname==='/api/auth')return Response.json({success:true,admin:{id:7,permissions:['media','admins']}});
   if(t==='Bearer visitor-fixture' && new URL(req.url).pathname==='/api/fans')return Response.json({user:{id:41},success:true});
   return Response.json({success:false},{status:401});
  }
 });
 try{
  const db=await mf.getD1Database('DB');
  for(const sql of schema.split(';').map(x=>x.trim()).filter(Boolean))await db.prepare(sql).run();
  const call=async(path,admin,body,status=200)=>{
    const h={Origin:'https://aymnalazi771177-collab.github.io',Authorization:admin?'Bearer admin-fixture':'Bearer visitor-fixture'};
    if(admin)h['X-Madraj-Role']='admin';
    const params={headers:h};
    if(body){h['Content-Type']=body instanceof Uint8Array?'image/jpeg':'application/json';params.method='POST';params.body=body instanceof Uint8Array?body:JSON.stringify(body)}
    const r=await mf.dispatchFetch('https://example.invalid/v1/madraj/'+path,params);
    const d=path.startsWith('image/')?new Uint8Array(await r.arrayBuffer()):await r.json();
    assert.equal(r.status,status,path+' '+JSON.stringify(d).slice(0,110));return d
  };
  if(before){
    const r=await mf.dispatchFetch('https://example.invalid/v1/madraj/feed',{headers:{Authorization:'Bearer admin-fixture','X-Madraj-Role':'admin'}});
    console.log('DIAG previous redirect mode:',r.status,'outgoing account calls:',called);
    return
  }
  assert.deepEqual((await call('feed',true)).albums,[]);
  const jpeg=new Uint8Array([255,216,255,...new Array(128).fill(2),255,217]);
  for(const manager of [false,true]){
   const photos=[];
   for(let i=0;i<3;i++)photos.push((await call('upload',manager,jpeg)).id);
   await call('save',manager,{title:'جماهير النادي',city:'المكلا',photos,cover:photos[1],consent:true});
   const a=(await call('feed',true)).albums.find(a=>a.cover===photos[1]);
   assert.equal(a.status,manager?'published':'pending');
   if(!manager){
    assert.equal((await call('feed',false)).albums.length,0);
    await call('moderate',true,{status:'published',id:a.id,rev:a.rev});
   }
   assert.deepEqual(await call('image/'+photos[0],false),jpeg);
   await call('like',false,{photo:photos[0],active:true});
  }
  assert.equal((await call('feed',false)).albums.length,2);
  const bucket=await mf.getR2Bucket('PHOTOS');
  const stats=()=>call('storage-usage',true);
  const first=await stats();
  console.log('workerd D1 and R2',JSON.stringify(first));
  assert(first.d1Bytes>0);
  assert.equal(first.objects,6);
  assert.equal(first.bytes,6*jpeg.length);
  for(const a of (await call('feed',true)).albums){
   const [removed,...keep]=a.photos.map(p=>p.id);
   const save=await call('save',true,{id:a.id,rev:a.rev,title:a.title,photos:keep,cover:keep[0]});
   assert(!save.cleanupPending);
   assert.equal(await bucket.head('stand/'+removed),null);
   for(const id of keep)assert(await bucket.head('stand/'+id));
   const del=await call('delete',true,{id:a.id,rev:a.rev+1});
   assert(!del.cleanupPending);
   for(const id of keep)assert.equal(await bucket.head('stand/'+id),null);
  }
  assert.equal((await stats()).objects,0);
  assert.equal((await stats()).pendingCleanup,0);
  assert.equal((await db.prepare("SELECT count(*) n FROM photos").first()).n,0);
  console.log('PASS workerd R2 and D1, admin and fans, immediate single image and entire album deletion');
 }finally{await mf.dispose()}
}
await verify(false);
