(() => {
'use strict';
const {client,escape:esc,compose,cover,badge,status}=window.MadrajTools;
const root=document.getElementById('madrajAdmin');
let api,rows=[],current='all',selected='',editor,version=0,saving=false;
const find=id=>rows.find(a=>a.id===id);
function leave(){version++;editor?.close();editor=null;api?.release();rows=[];selected='';root.replaceChildren()}
function open(token){
 leave();
 const transport=client(true,token);
 api={...transport,async call(path,...args){
  const result=await transport.call(path,...args);
  if(path==='save'||path==='delete'){
   try{localStorage.setItem('shaab-madraj-storage-refresh',String(Date.now()))}catch{}
   if(result.cleanupPending)alert('تم حفظ التغيير. لم يكتمل حذف الملفات من التخزين بعد، وستُعاد المحاولة تلقائياً.');
  }
  return result;
 }};
 current='all';refresh();
}
async function refresh(){
 const n=++version;
 root.innerHTML='<div class="mj-box">جارٍ تحميل المشاركات…</div>';
 try{
  const data=await api.call('feed');
  if(n!==version)return;
  api.release();rows=data.albums;selected='';draw();
 }catch(e){
  if(n===version)root.innerHTML=`<div class="mj-box">${esc(e.message)}<div class="mj-tools"><button data-act="refresh">تحديث</button></div></div>`;
 }
}
function heading(){
 return `<div class="mj-heading"><h3>إدارة مدرج النوارس</h3><div class="mj-tools"><button class="mj-go" data-act="new">＋ ألبوم جديد</button><button data-act="refresh">تحديث</button></div></div>`;
}
function draw(){
 const tabs={all:'الكل',pending:'بانتظار المراجعة',club:'عدسة النادي',published:'المنشورة',hidden:'المخفية',rejected:'المرفوضة'};
 const list=rows.filter(a=>current==='all'||a.source===current||a.status===current);
 root.innerHTML=heading()+`<div class="mj-tools">${Object.entries(tabs).map(([key,label])=>`<button data-filter-mj="${key}" class="${key===current?'active':''}">${label} ${key==='pending'?rows.filter(a=>a.status==='pending').length:''}</button>`).join('')}</div>
 <div class="mj-grid">${list.map(a=>`<article class="mj-card"><button class="mj-shot" data-inspect="${a.id}">${api.image(a,cover(a))}<span class="mj-count">${a.photos.length} صور</span></button><div class="mj-foot"><b>${esc(a.title)}</b></div>
 <p>${a.source==='club'?'عدسة النادي':'من الجمهور'} · ${esc(a.city)}</p>${badge(a)}
 <div class="mj-tools"><button data-inspect="${a.id}">عرض وإدارة</button></div></article>`).join('')}</div>${list.length?'':'<div class="mj-empty">لا توجد مشاركات هنا</div>'}`;
 api.hydrate(root);
}
function inspect(a){
 selected=a.id;
 const published=a.status==='published';
 root.innerHTML=`<div class="mj-tools"><button data-act="return">رجوع إلى القائمة</button><button data-act="edit">تعديل الصور والغلاف والترتيب</button></div>
 <div class="mj-manager">
 <h3>${esc(a.title)} ${badge(a)}</h3><p>${esc(a.city)} · ${a.source==='club'?'عدسة النادي':'مشاركات الجمهور'} · ${a.photos.length} صور</p>
 <p>${esc(a.caption)}</p><p>${esc(a.reason)}</p>
 <div class="mj-tools">
 ${published?'<button data-act="hidden">إخفاء الألبوم</button>':'<button class="mj-go" data-act="published">اعتماد ونشر</button>'}
 ${a.source==='fans'&&a.status!=='rejected'?'<button data-act="rejected">رفض مع ذكر السبب</button>':''}
 <button data-act="delete">حذف الألبوم</button></div>
 <div class="mj-grid">${a.photos.map((p,i)=>`<div class="mj-card"><button style="padding:0;width:100%" data-full="${i}">${api.image(a,p)}</button>
 <p>${i+1} ${a.cover===p.id?'· الغلاف':''} · ♥ ${p.likes}</p>
 ${published?`<button data-star="${i}">اختيار مشجع الأسبوع</button>`:''}</div>`).join('')}</div>
 <dialog id="mjInspect"></dialog></div>`;
 api.hydrate(root);window.scrollTo(0,0);
}
function edit(a){
 root.innerHTML='<h3>'+(a?'تعديل الألبوم':'ألبوم جديد في عدسة النادي')+'</h3><div id="mjEdit"></div>';
 editor=compose(root.querySelector('#mjEdit'),{api,admin:true,old:a,
  cancel(){editor.close();editor=null;if(a)inspect(a);else draw()},
  done(){editor.close();editor=null;current='all';refresh()}});
 if(a){
  const note=document.createElement('p');
  note.className='mj-small';
  note.textContent='عند حفظ التعديل تُحذف الصور التي أزلتها نهائياً من التخزين.';
  root.querySelector('#mjComposer').prepend(note);
 }
 window.scrollTo(0,0);
}
async function click(e){
 const el=e.target.closest('button');if(!el||saving)return;
 const d=el.dataset;
 if(d.filterMj){current=d.filterMj;draw();return}
 if(d.inspect){inspect(find(d.inspect));return}
 const a=find(selected);
 const op=d.act;
 if(op==='new')return edit(null);
 if(op==='refresh')return refresh();
 if(op==='return'){selected='';draw();return}
 if(!a)return;
 if(op==='edit')return edit(a);
 if(d.full!==undefined){
  const dialog=root.querySelector('dialog');
  dialog.innerHTML=`<button data-act="close">إغلاق</button>${api.image(a,a.photos[Number(d.full)])}`;
  dialog.showModal();api.hydrate(dialog);return
 }
 if(op==='close')return root.querySelector('dialog').close();
 let path,body={id:a.id,rev:a.rev};
 if(d.star!==undefined){
  const name=prompt('اسم مشجع الأسبوع',a.title);if(!name?.trim())return;
  const city=prompt('المدينة',a.city);if(city===null)return;
  if(!confirm('تأكيد اختيار هذه الصورة لمشجع الأسبوع؟'))return;
  path='winner';body={photo:a.photos[Number(d.star)].id,name,city}
 }else if(op==='delete'){
  if(!confirm('حذف الألبوم وجميع صوره نهائياً من المدرج والتخزين؟'))return;
  path='delete';
 }else if(['published','hidden','rejected'].includes(op)){
  if(op==='rejected'){body.reason=prompt('اكتب سبب الرفض للمشجع');if(!body.reason?.trim())return}
  if(op==='published'&&!confirm('هل راجعت جميع الصور وتريد نشرها للجمهور؟'))return;
  path='moderate';body.status=op;
 }else return;
 const n=version;
 try{saving=true;el.disabled=true;await api.call(path,body);if(n===version)await refresh()}
 finally{saving=false;el.disabled=false}
}
root.addEventListener('click',e=>click(e).catch(err=>alert(err.message)));
window.MadrajAdmin={open,leave};
})();
