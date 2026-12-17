// Optimise JPEG entropy codes, never its quantisation or DCT coefficients.
// No network, third-party codecs or change of the source image's dimensions.
(() => {
'use strict';
const join=parts=>{
 const out=new Uint8Array(parts.reduce((n,x)=>n+x.length,0));
 let p=0;
 for(const x of parts){out.set(x,p);p+=x.length}
 return out;
};
function check(ok){if(!ok)throw Error('Unsupported image layout')}
const be=(a,p)=>a[p]*256+a[p+1];
const tag=(a,p)=>String.fromCharCode(...a.subarray(p,p+4));
const le32=(a,p)=>new DataView(a.buffer,a.byteOffset+p,4).getUint32(0,true);

// Keep only orientation from EXIF, so public photos never need GPS tags.
function orientation(data){
 const start=tag(data,0)==='Exif'?6:0;
 const view=new DataView(data.buffer,data.byteOffset+start,data.length-start);
 const order=view.getUint16(0), little=order===0x4949;
 check((little||order===0x4d4d)&&view.getUint16(2,little)===42);
 const offset=view.getUint32(4,little),count=view.getUint16(offset,little);
 for(let i=0;i<count;i++){
  const p=offset+2+12*i;
  if(view.getUint16(p,little)!==274)continue;
  check(view.getUint16(p+2,little)===3&&view.getUint32(p+4,little)===1);
  const n=view.getUint16(p+8,little);check(n>=1&&n<=8);return n;
 }
 return 1;
}
function jpegOrientation(n){
 return Uint8Array.of(255,225,0,34,69,120,105,102,0,0,77,77,0,42,0,0,0,8,0,1,1,18,0,3,0,0,0,1,0,n,0,0,0,0,0,0);
}
function tables(data,dict){
 let p=0;
 while(p<data.length){
  const id=data[p++],codebook=new Map();
  let code=0,pos=p+16;
  for(let n=1;n<=16;n++){
   const count=data[p+n-1];
   check(pos+count<=data.length&&code+count<=1<<n);
   for(let j=0;j<count;j++)codebook.set((1<<n)+code++,data[pos++]);
   code*=2;
  }
  dict.set(id,codebook);p=pos;
 }
}
// Reserve an unused all-ones code for JPEG padding. If a table would need
// more than 16 bits, skip this optimisation instead of approximating.
function optimiseTable(id,freq,scale=1){
 const symbols=[];
 for(let i=0;i<256;i++)if(freq[i])symbols.push(i);
 const nodes=symbols.map(i=>({weight:Math.ceil(freq[i]/scale),leaves:[i]}));
 nodes.push({weight:0,leaves:[256]});
 const lengths=new Uint8Array(257);
 while(nodes.length>1){
  nodes.sort((x,y)=>y.weight-x.weight);
  const a=nodes.pop(),b=nodes.pop(),leaves=a.leaves.concat(b.leaves);
  for(const i of leaves)lengths[i]++;
  nodes.push({weight:a.weight+b.weight,leaves});
 }
 check(symbols.length>0&&scale<1e9);
 if(lengths[256]>16)return optimiseTable(id,freq,scale*2);
 const counts=new Uint8Array(16),codes=new Uint16Array(256);
 symbols.sort((a,b)=>lengths[a]-lengths[b]||a-b);
 let code=0,last=0;
 for(const i of symbols){
  const n=lengths[i];
  check(n>0&&n<=16&&counts[n-1]<255);
  code<<=n-last;last=n;
  check(code<(1<<n)-1);
  codes[i]=code++;counts[n-1]++;
 }
 return {lengths,codes,bytes:Uint8Array.of(id,...counts,...symbols)};
}
function recode(a,start,end,sos,frame,dict,restart){
 check(frame&&frame[0]===8&&frame[5]===sos[0]&&sos[0]>=1&&sos[0]<=4);
 const blocks=[],freq=new Map();
 let maxH=1,maxV=1;
 for(let i=0;i<sos[0];i++){
  const j=6+3*i,sampling=frame[j+1],h=sampling>>4,v=sampling&15;
  check(frame[j]===sos[1+i*2]&&h&&v&&h<=4&&v<=4);
  maxH=Math.max(h,maxH);maxV=Math.max(v,maxV);
  const sel=sos[2+i*2],dc=sel>>4,ac=(sel&15)+16;
  for(const k of [dc,ac]){
   check(dict.has(k));
   if(!freq.has(k))freq.set(k,new Uint32Array(256));
  }
  for(let b=0;b<h*v;b++)blocks.push([dc,ac]);
 }
 check(blocks.length<=10&&(sos[0]!==1||blocks.length===1));
 const mcus=Math.ceil(be(frame,3)/(8*maxH))*Math.ceil(be(frame,1)/(8*maxV));
 check(mcus>0&&mcus*blocks.length<1000000);
 const out=new Uint8Array(end-start+2048);
 let at=0;
 function scan(enc){
  let p=start,read=0,left=0,write=0,bits=0;
  function take(n){
   while(left<n){
    check(p<end);
    const b=a[p++];
    if(b===255)check(a[p++]===0);
    read=(read<<8)|b;left+=8;
   }
   left-=n;
   return (read>>>left)&((1<<n)-1);
  }
  function put(value,n){
   write=(write<<n)|value;bits+=n;
   while(bits>=8){
    bits-=8;const b=write>>>bits&255;
    out[at++]=b;if(b===255)out[at++]=0;
   }
  }
  function flush(){if(bits)put((1<<(8-bits))-1,8-bits)}
  function symbol(id){
   let idx=1,sym;
   const table=dict.get(id);
   for(let i=0;i<16;i++){
    idx=idx*2+take(1);sym=table.get(idx);
    if(sym!==undefined)break;
   }
   check(sym!==undefined);
   const n=sym&15,extra=take(n);
   if(!enc)freq.get(id)[sym]++;
   else{
    const t=enc.get(id);
    put(t.codes[sym],t.lengths[sym]);put(extra,n);
   }
   return sym;
  }
  for(let m=0;m<mcus;m++){
   if(m&&restart&&m%restart===0){
    check(a[p]===255&&(a[p+1]&248)===208);
    if(enc){flush();out[at++]=255;out[at++]=a[p+1]}
    p+=2;left=0;
   }
   for(const [dc,ac] of blocks){
    check(symbol(dc)<=11);
    let pos=1;
    while(pos<64){
     const sym=symbol(ac);
     if(!sym)break;
     check(sym===240||(sym&15)>0);
     pos+=1+(sym>>4);check(pos<=64);
    }
   }
  }
  check(p===end);
  if(enc){flush();check(at<=out.length)}
 }
 scan(null);
 const enc=new Map();
 for(const [id,f] of freq)enc.set(id,optimiseTable(id,f));
 scan(enc);
 const body=join([...enc.values()].map(t=>t.bytes)),len=body.length+2;
 return {dht:join([Uint8Array.of(255,196,len>>8,len&255),body]),data:out.subarray(0,at)};
}
function jpeg(a){
 check(be(a,0)===0xffd8&&be(a,a.length-2)===0xffd9);
 let p=2,frame,restart=0,baseline=false;
 const parts=[a.subarray(0,2)],segments=[],dict=new Map();
 while(p<a.length){
  const offset=p;
  check(a[p++]===255);
  while(a[p]===255)p++;
  const marker=a[p++],size=be(a,p),end=p+size;
  check(size>=2&&end<=a.length);
  const b=a.subarray(p+2,end),raw=a.subarray(offset,end);p=end;
  if(marker===218){
   const plain=join([...parts,raw,a.subarray(end)]);
   if(baseline&&a.length<16000000){
    try{
     const packed=recode(a,end,a.length-2,b,frame,dict,restart);
     const small=join([...parts.filter(x=>!segments.includes(x)),packed.dht,raw,packed.data,a.subarray(-2)]);
     if(small.length<plain.length)return small;
    }catch{/* Progressive, uncommon or incomplete streams use the unchanged scan. */}
   }
   return plain;
  }
  if(marker===192||marker===194){baseline=marker===192;frame=b}
  if(marker===221)restart=be(b,0);
  if(marker===196){tables(b,dict);segments.push(raw)}
  if(marker===225&&tag(b,0)==='Exif'){
   const n=orientation(b);if(n!==1)parts.push(jpegOrientation(n));
  }else if(marker===224&&tag(b,0)==='JFIF'&&b.length>=14){
   parts.push(Uint8Array.of(255,224,0,16,...b.subarray(0,12),0,0));
  }else if(marker===226&&tag(b,0)==='MPF\0'){
   throw Error('Multi-picture');
  }else if(marker<224||marker===238||(marker===226&&tag(b,0)==='ICC_')){
   parts.push(raw);
  }
 }
 throw Error('Invalid JPEG');
}

// PNG and WebP retain the compressed payload and colour information. Remove
// textual/camera metadata without flattening animation or alpha.
function container(a){
 if(be(a,0)===0xffd8)return {bytes:jpeg(a),type:'image/jpeg'};
 const view=new DataView(a.buffer,a.byteOffset,a.byteLength);
 const parts=[];
 let animate=false,convert=true;
 if(tag(a,0)==='\x89PNG'){
  check(tag(a,12)==='IHDR');
  parts.push(a.subarray(0,8));
  convert=a[24]===8&&[0,2,3].includes(a[25]);
  let p=8;
  while(p<a.length){
   const end=p+12+view.getUint32(p),name=tag(a,p+4);
   check(end<=a.length);
   if(name==='acTL')animate=true;
   if(['iCCP','cICP','gAMA','sBIT','cHRM','tRNS'].includes(name))convert=false;
   if(name==='eXIf')check(orientation(a.subarray(p+8,end-4))===1);
   if(!['eXIf','tEXt','iTXt','zTXt','tIME'].includes(name))parts.push(a.subarray(p,end));
   p=end;
   if(name==='IEND')break;
  }
  check(tag(parts.at(-1),4)==='IEND');
  return {bytes:join(parts),type:'image/png',convert:convert&&!animate};
 }
 check(tag(a,0)==='RIFF'&&tag(a,8)==='WEBP'&&le32(a,4)+8===a.length);
 parts.push(a.slice(0,12));
 let p=12;
 while(p<a.length){
  const name=tag(a,p),length=le32(a,p+4),end=p+8+length+(length%2);
  check(end<=a.length);
  if(name==='EXIF')check(orientation(a.subarray(p+8,p+8+length))===1);
  if(name==='VP8X'){
   const chunk=a.slice(p,end);chunk[8]&=~12;parts.push(chunk);
  }else if(name!=='EXIF'&&name!=='XMP ')parts.push(a.subarray(p,end));
  p=end;
 }
 const bytes=join(parts);
 new DataView(bytes.buffer).setUint32(4,bytes.length-8,true);
 return {bytes,type:'image/webp'};
}

if(typeof document==='undefined'){
 self.onmessage=event=>{
  try{
   const result=container(new Uint8Array(event.data));
   self.postMessage(result,[result.bytes.buffer]);
  }catch{self.postMessage(null)}
 };
 return;
}
const src=document.currentScript?.src;
async function pack(file){
 const buffer=await file.arrayBuffer();
 if(src&&typeof Worker==='function'){
  let worker;
  try{
   worker=new Worker(src);
   return await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('timeout')),18000);
    worker.onmessage=e=>{clearTimeout(timer);resolve(e.data)};
    worker.onerror=e=>{clearTimeout(timer);e.preventDefault();reject(Error('worker unavailable'))};
    worker.postMessage(buffer,[buffer]);
   });
  }catch{/* older WebViews can disable local workers */}
  finally{worker?.terminate()}
 }
 try{return container(new Uint8Array(buffer.byteLength?buffer:await file.arrayBuffer()))}catch{return null}
}
async function decode(blob){
 const url=URL.createObjectURL(blob);
 try{
  const img=new Image();
  await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=()=>reject(Error('تعذّرت قراءة الصورة'));img.src=url});
  return img;
 }finally{URL.revokeObjectURL(url)}
}
function encode(canvas,type,quality){
 return new Promise(resolve=>canvas.toBlob(resolve,type,quality));
}
// Canvas quality=1 is not a lossless guarantee. Accept only VP8L and
// compare the complete decoded image, including transparency, in strips.
async function smallerWebp(blob){
 const img=await decode(blob);
 const w=img.naturalWidth,h=img.naturalHeight;
 if(!w||!h||w*h>10000000||Math.max(w,h)>8192)return blob;
 const canvas=document.createElement('canvas');
 try{
  canvas.width=w;canvas.height=h;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  if(!ctx)return blob;
  ctx.drawImage(img,0,0);
  const webp=await encode(canvas,'image/webp',1);
  if(!webp||webp.size>=blob.size||webp.type!=='image/webp')return blob;
  const header=new Uint8Array(await webp.slice(0,22).arrayBuffer());
  if(tag(header,12)!=='VP8L'||header[20]!==47)return blob;
  const decoded=await decode(webp);
  if(decoded.naturalWidth!==w||decoded.naturalHeight!==h)return blob;
  for(let y=0;y<h;y+=64){
   const rows=Math.min(h-y,64);
   const before=ctx.getImageData(0,y,w,rows).data;
   ctx.clearRect(0,y,w,rows);
   ctx.drawImage(decoded,0,y,w,rows,0,y,w,rows);
   const after=ctx.getImageData(0,y,w,rows).data;
   for(let i=0;i<before.length;i++)if(before[i]!==after[i])return blob;
  }
  return webp;
 }finally{canvas.width=canvas.height=0}
}
function named(blob,file){
 const ext={'image/jpeg':'jpg','image/png':'png','image/webp':'webp'}[blob.type];
 const base=(file.name||'photo').replace(/\.[^.]+$/,'');
 return new File([blob],base+'.'+ext,{type:blob.type,lastModified:file.lastModified||Date.now()});
}
async function optimise(file,stand=false){
 if(!file?.type?.startsWith('image/'))return file;
 if(!['image/jpeg','image/png','image/webp'].includes(file.type)){
  if(stand)throw Error('اختر صورة JPEG أو PNG أو WebP للحفاظ على الدقة');
  return file;
 }
 if(file.size>32000000)throw Error('حجم الصورة كبير جداً');
 const result=await pack(file);
 if(!result){
  if(!stand)return file;
  throw Error('تعذّر تجهيز هذه الصورة بشكل آمن. اختر نسخة JPEG أو PNG أو WebP عادية');
 }
 let best=new Blob([result.bytes],{type:result.type});
 if(result.convert){
  try{best=await smallerWebp(best)}catch{/* Keep original compressed pixel data. */}
 }
 if(!stand&&best.size>=file.size&&file.type===best.type)return file;
 return named(best,file);
}
// A separate JPEG preview is only for the grid and legacy versions (JPEG-only).
// The full image is always retained. Both travel under a single storage key.
async function madraj(file){
 const full=await optimise(file,true);
 if(full.size>2600000)throw Error('بعد الضغط بلا فقدان ما زالت الصورة تتجاوز 2.6 ميجابايت. اختر صورة أصغر');
 const img=await decode(full);
 const required=full.type!=='image/jpeg';
 if(!required&&(full.size<100000||file.size-full.size<5000))return {body:full,path:'upload'};
 const canvas=document.createElement('canvas');
 try{
  // Limit preview cost to a fraction of the saving. Older app builds
  // require a JPEG even for a natively compact PNG or WebP.
  const saving=file.size-full.size;
  const target=Math.min(40000,Math.max(0,Math.floor(saving*.45)));
  let small;
  for(const edge of [560,400,280,192,128,96,64]){
   if(required&&target<1800&&edge>192)continue;
   const scale=Math.min(1,edge/Math.max(img.naturalWidth,img.naturalHeight));
   canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));
   canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
   const ctx=canvas.getContext('2d',{alpha:false});
   ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);
   ctx.drawImage(img,0,0,canvas.width,canvas.height);
   small=await encode(canvas,'image/jpeg',edge<=192 ? .69 : .78);
   if(!small||small.type!=='image/jpeg'||small.size<=target||(required&&small.size<=2600))break;
  }
  if(!small||small.type!=='image/jpeg'||small.size>200000)throw Error('تعذّر تجهيز المعاينة');
  if(!required&&small.size>target)return {body:full,path:'upload'};
  return {body:new Blob([small,full],{type:full.type}),path:'upload?preview='+small.size};
 }finally{canvas.width=canvas.height=0}
}
window.ClubPhotos=Object.freeze({optimise,madraj});
})();
