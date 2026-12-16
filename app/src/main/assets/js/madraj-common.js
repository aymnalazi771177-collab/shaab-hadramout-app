(() => {
'use strict';
const base='https://shaab-madraj-trial.aimanalazzi.workers.dev/v1/madraj/';
const escape=s=>String(s??'').replace(/[<>&"']/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&#39;'}[c]));
const status={pending:'قيد المراجعة',published:'تم النشر',hidden:'مخفية',rejected:'لم تُقبل المشاركة'};
const cover=a=>a.photos.find(p=>p.id===a.cover)||a.photos[0];
const icon=n=>`<i aria-hidden="true" class="fas fa-${n}"></i>`;
const badge=a=>`<span class="mj-state mj-${a.status}">${status[a.status]}</span>`;
function client(admin,getToken){
 const handles=new Set();
 function localURL(blob){const url=URL.createObjectURL(blob);handles.add(url);return url}
 function release(){for(const x of handles)URL.revokeObjectURL(x);handles.clear()}
 async function call(path,data,guest=false){
  const token=guest?'':getToken();
  if(window.MadrajTrial)return window.MadrajTrial.request(path,data,admin,token);
  const headers={};
  if(admin)headers['X-Madraj-Role']='admin';
  if(token)headers.Authorization='Bearer '+token;
  const opts={headers,cache:'no-store',credentials:'omit',redirect:'error'};
  if(data!==undefined){
   opts.method='POST';
   headers['Content-Type']=data instanceof Blob?'image/jpeg':'application/json';
   opts.body=data instanceof Blob?data:JSON.stringify(data);
  }
  const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),path==='upload'?90000:25000);
  try{
   const res=await fetch(base+path,{...opts,signal:ctrl.signal});
   if(res.ok&&path.startsWith('image/'))return res.blob();
   const body=await res.json().catch(()=>null);
   if(!res.ok||!body)throw Object.assign(new Error(body?.message||'لم تكتمل العملية، حاول مجدداً'),{status:res.status});
   return body;
  }catch(e){if(e.status)throw e;throw new Error('تعذّر الاتصال بمدرج النوارس، تحقق من الشبكة وحاول مجدداً')}
  finally{clearTimeout(timer)}
 }
 function image(a,p,cls=''){
  if(!p)return '';
  const attrs=p.sample?`src="${escape(p.sample)}"`:
   window.MadrajTrial||a.status!=='published'?`data-private="${escape(p.id)}"`:`src="${base}image/${escape(p.id)}"`;
  return `<img class="${cls}" alt="${escape(a.title)}" loading="lazy" decoding="async" ${attrs}>`;
 }
 let queue=[],running=0;
 const pump=()=>{
  while(running<4&&queue.length){
   const img=queue.shift();
   if(!img.isConnected)continue;
   running++;
   const who=getToken();
   call('image/'+img.dataset.private).then(blob=>{
    if(img.isConnected&&who===getToken())img.src=localURL(blob);
   }).catch(()=>{img.alt='تعذر تحميل الصورة'}).finally(()=>{running--;pump()})
  }
 };
 const observer=typeof IntersectionObserver==='function'?new IntersectionObserver(entries=>{
  for(const e of entries)if(e.isIntersecting){observer.unobserve(e.target);queue.push(e.target)}
  pump()
 },{rootMargin:'250px'}):null;
 function hydrate(root){
  root.querySelectorAll('img[data-private]').forEach(img=>{
   if(img.dataset.queued)return;
   img.dataset.queued='1';
   if(observer)observer.observe(img);else queue.push(img);
  });
  pump();
 }
 return {call,image,hydrate,release:()=>{queue=[];observer?.disconnect();release()}};
}
// Decode locally, strip EXIF and reduce transfer size. Process files sequentially on phones.
async function compress(file){
 const link=URL.createObjectURL(file);
 try{
  const img=new Image();
  await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=()=>reject(Error('تعذر قراءة الصورة، اختر صورة أخرى'));img.src=link});
  const ratio=Math.min(1,1920/Math.max(img.naturalWidth,img.naturalHeight));
  const canvas=document.createElement('canvas');
  canvas.width=Math.max(1,Math.round(img.naturalWidth*ratio));
  canvas.height=Math.max(1,Math.round(img.naturalHeight*ratio));
  const ctx=canvas.getContext('2d',{alpha:false});
  ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height);
  for(const quality of [.88,.75,.6]){
   const blob=await new Promise(ok=>canvas.toBlob(ok,'image/jpeg',quality));
   if(blob&&blob.size<=2600000)return blob;
  }
  throw Error('حجم الصورة كبير، اختر صورة أصغر');
 }finally{URL.revokeObjectURL(link)}
}
function compose(root,{api,admin=false,old=null,name='',done,cancel}){
 const max=admin&&old?.source!=='fans'?150:5;
 let list=(old?.photos||[]).map(photo=>({photo,id:photo.id})),selected=list.find(i=>i.id===old?.cover)||list[0],busy=false,closed=false;
 root.innerHTML=`<form id="mjComposer" class="mj-form">
 <fieldset>
 <div class="mj-stage"></div>
 <input id="mjFiles" type="file" accept="image/*" multiple hidden>
 <button type="button" class="mj-action mj-line" data-edit-mj="add">${icon('images')} اختر الصور</button>
 <div class="mj-small">اختر من صورة واحدة إلى ${max} صورة. اضغط على الصورة لاختيار الغلاف.</div>
 <div class="mj-box">
 <label>${admin?'عنوان الألبوم':'اسم العرض'}<input name="title" type="text" required maxlength="90" value="${escape(old?.title||name)}"></label>
 <label>المدينة <small>(اختياري)</small><input name="city" maxlength="60" value="${escape(old?.city)}" placeholder="المكلا"></label>
 <label>وصف الألبوم <small>(اختياري)</small><textarea rows="2" maxlength="750" name="caption">${escape(old?.caption)}</textarea></label>
 ${admin?'':'<label class="mj-agree"><input type="checkbox" name="consent" required>أوافق على نشر الصور وحصلت على موافقة من يظهر فيها</label>'}
 </div>
 <p class="mj-small">${admin?(old?'يبقى الألبوم بحالته الحالية بعد الحفظ':'ستُنشر الصور مباشرة في عدسة النادي'):'تراجع الإدارة صورك قبل النشر'}</p>
 <button class="mj-action" type="submit">${icon('paper-plane')} ${admin?(old?'حفظ التعديلات':'نشر الألبوم'):'إرسال للمراجعة'}</button>
 <button type="button" class="mj-action mj-line" data-edit-mj="cancel">إلغاء</button></fieldset>
 <div role="status" class="mj-feedback"></div></form>`;
 const form=root.querySelector('form'),stage=form.querySelector('.mj-stage'),picker=form.querySelector('#mjFiles'),output=form.querySelector('.mj-feedback');
 const feedback=s=>{output.textContent=s};
 const draw=()=>{
  const pic=item=>item.file?`<img loading="lazy" src="${item.preview}" alt="الصورة المختارة">`:api.image(old,item.photo);
  stage.innerHTML=!list.length?`<button type="button" class="mj-drop" data-edit-mj="add">${icon('camera')}شارك بلحظاتك مع النوارس</button>`:
   `<div class="mj-cover">${pic(selected)}<span>الغلاف · ${list.length} صور</span></div>
   <div class="mj-tray">${list.map((item,i)=>`<div class="mj-choice ${item===selected?'selected':''}" data-slot="${i}">
    <button type="button" data-edit-mj="cover" aria-label="تعيين صورة الغلاف">${pic(item)}</button>
    <div><button type="button" data-edit-mj="up" aria-label="تقديم" ${i?'':'disabled'}>→</button><button type="button" data-edit-mj="remove" aria-label="إزالة">×</button><button type="button" data-edit-mj="down" aria-label="تأخير" ${i===list.length-1?'disabled':''}>←</button></div></div>`).join('')}</div>`;
  api.hydrate(stage);
 };
 picker.onchange=()=>{
  const files=Array.from(picker.files||[]);picker.value='';
  if(files.length+list.length>max)return feedback('الحد الأقصى '+max+' صور في المشاركة الواحدة');
  if(files.some(f=>!f.type.startsWith('image/')||f.type==='image/svg+xml'||f.size>32000000))return feedback('اختر ملفات صور مناسبة لا تتجاوز 32 ميجابايت للصورة');
  list.push(...files.map(file=>({file,preview:URL.createObjectURL(file)})));
  selected=selected||list[0];feedback('');draw();
 };
 form.onclick=e=>{
  const key=e.target.closest('[data-edit-mj]')?.dataset.editMj;
  if(!key||busy)return;
  if(key==='add')return picker.click();
  if(key==='cancel')return cancel();
  const i=Number(e.target.closest('[data-slot]').dataset.slot),item=list[i];
  if(key==='cover')selected=item;
  else if(key==='remove'){
   if(item.preview)URL.revokeObjectURL(item.preview);
   list.splice(i,1);if(selected===item)selected=list[0];
  }else{const j=i+(key==='up'?-1:1);if(list[j])[list[i],list[j]]=[list[j],list[i]]}
  draw();
 };
 form.onsubmit=async e=>{
  e.preventDefault();if(busy)return;
  const fields=new FormData(form);
  if(!list.length||!fields.get('title').trim())return feedback('اختر الصور واكتب الاسم أو العنوان');
  busy=true;form.querySelector('fieldset').disabled=true;
  try{
   for(const [i,item] of list.entries()){
    if(closed)return;
    if(!item.id){
     feedback(`جارٍ تجهيز ورفع الصورة ${i+1} من ${list.length}`);
     const blob=await compress(item.file);
     if(closed)return;
     item.id=(await api.call('upload',blob)).id;
    }
   }
   if(closed)return;
   feedback('جارٍ حفظ الألبوم…');
   await api.call('save',{id:old?.id,rev:old?.rev,title:fields.get('title').trim(),caption:fields.get('caption'),city:fields.get('city'),consent:fields.has('consent'),photos:list.map(p=>p.id),cover:selected.id});
   busy=false;if(!closed)done();
  }catch(err){feedback(err.message)}
  finally{busy=false;form.querySelector('fieldset').disabled=false}
 };
 draw();
 return {get busy(){return busy},close(){closed=true;list.forEach(x=>{if(x.preview)URL.revokeObjectURL(x.preview)})}};
}
window.MadrajTools={escape,icon,cover,badge,status,client,compose,base};
})();
