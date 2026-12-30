/* VEKTRA Multimedia R01 – opt-in candidate, no endpoint configured by default. */
(() => {
 const endpoint=window.VEKTRA_MEDIA_ENDPOINT||'', valid=x=>/^[A-Za-z0-9_-]{1,120}$/.test(x||'');
 let base=null;try{const u=new URL(endpoint);if(u.protocol==='https:'&&u.pathname==='/'&&!u.username&&!u.password&&!u.search&&!u.hash)base=u.origin}catch{}
 const drafts=new Map(),pending=new Map();
 const key=(phase,vid,uid)=>JSON.stringify([phase,vid,uid]);
 const state=(phase,vid,uid)=>{const k=key(phase,vid,uid);if(!drafts.has(k))drafts.set(k,{items:[],loading:false,error:''});return drafts.get(k)};
 const ready=!!base;
 function fields(phase,vid,uid){
  if(!ready||!valid(uid)||!valid(vid))return '';
  const d=state(phase,vid,uid);
  return '<div class="notice" data-vk-phase="'+phase+'" data-vk-vid="'+vid+'" data-vk-uid="'+uid+'"><b>Fotos o vídeos del desperfecto (opcional)</b><br><label>Hacer foto <input type="file" accept="image/*" capture="environment"></label><label>Galería o vídeo <input type="file" accept="image/*,video/*" multiple></label><p data-vk-status></p><button type="button" class="btn secondary" data-vk-clear>Quitar archivos</button></div>';
 }
 function paint(box,d){
  box.querySelector('[data-vk-status]').textContent=d.loading?'Preparando archivos…':d.error||d.items.map(x=>x.file.name).join(', ');
  box.querySelector('[data-vk-clear]').disabled=d.loading;
 }
 const allowed=new Set(['image/jpeg','image/png','image/webp','video/mp4','video/quicktime','video/webm']);
 function bind(root,render){
  for(const box of root.querySelectorAll('[data-vk-phase]')){
   const {vkPhase:p,vkVid:v,vkUid:u}=box.dataset,d=state(p,v,u);paint(box,d);
   box.querySelectorAll('input[type=file]').forEach(input=>input.onchange=async()=>{
    if(d.loading)return;
    d.loading=true;d.error='';paint(box,d);
    try{
     const files=Array.from(input.files||[]);
     if(d.items.length+files.length>8||files.some(f=>!allowed.has(f.type)||!f.size||f.size>(f.type.startsWith('image/')?5:20)*1048576))throw Error('Formato o tamaño no admitido (5 MB por foto, 20 MB por vídeo; 8 archivos).');
     const items=await Promise.all(files.map(async f=>{const bytes=await f.arrayBuffer();if(bytes.byteLength!==f.size)throw Error('Archivo incompleto.');return {id:crypto.randomUUID(),file:new File([bytes],f.name,{type:f.type,lastModified:f.lastModified})}}));
     d.items.push(...items);
    }catch(e){d.error=e.message||'No se pudo leer el archivo.';}finally{d.loading=false;input.value='';for(const el of root.querySelectorAll('[data-vk-phase]'))if(el.dataset.vkPhase===p&&el.dataset.vkVid===v&&el.dataset.vkUid===u)paint(el,d);}
   });
   box.querySelector('[data-vk-clear]').onclick=()=>{d.items=[];d.error='';paint(box,d);};
  }
  for(const b of root.querySelectorAll('[data-vk-pending]'))b.onclick=()=>{const p=pending.get(b.dataset.vkPending);if(p)launch(p,window.open('about:blank','_blank'),render)};
 }
 function prepare(phase,vid,uid){
  if(!ready)return null;
  const d=state(phase,vid,uid);
  if(d.loading)throw Error('Espera a que se lea el archivo.');
  if(d.error)throw Error('Corrige la selección de archivos o pulsa Quitar archivos.');
  if(!d.items.length)return null;
  const w=window.open('about:blank','_blank');
  if(w)try{w.document.body.textContent='Confirmando el movimiento de VEKTRA…'}catch{}
  return {phase,vid,uid,items:d.items.slice(),w};
 }
 function launch(p,w,render){
  if(!w||w.closed){render();return;}
  if(p.window&&!p.window.closed&&p.window!==w){w.close();p.window.focus();return;}
  p.window=w;const op=crypto.randomUUID();let sent=false;
  const listener=e=>{if(e.origin!==base||e.source!==w||e.data?.op!==op||e.data.uid!==p.uid||e.data.incident!==p.incident)return;
   if(e.data.type==='vektra-ready'&&!sent){sent=true;w.postMessage({type:'vektra-files',op,uid:p.uid,incident:p.incident,items:p.items},base);}
   if(e.data.type==='vektra-complete'){pending.delete(p.incident);cleanup();render();}
  };
  const cleanup=()=>{window.removeEventListener('message',listener);clearInterval(timer)};
  window.addEventListener('message',listener);const timer=setInterval(()=>{if(w.closed){cleanup();render();}},500);
  w.location.replace(base+'/#'+new URLSearchParams({uid:p.uid,incident:p.incident,mode:'terminal',op,origin:location.origin}));
 }
 function complete(p,incident,render){if(!p)return;drafts.delete(key(p.phase,p.vid,p.uid));p.incident=incident;pending.set(incident,p);try{launch(p,p.w,render)}catch(e){if(p.w&&!p.w.closed)p.w.close();console.warn('Multimedia pendiente',e);render();}}
 function pendingHTML(uid){return [...pending.values()].filter(p=>p.uid===uid).map(p=>'<div class="notice">Movimiento guardado. Multimedia pendiente de confirmación. <button class="btn secondary" data-vk-pending="'+p.incident+'">Abrir envío pendiente</button></div>').join('');}
 function central(uid,incident){if(!ready||!valid(uid)||!valid(incident))return;window.open(base+'/#'+new URLSearchParams({uid,incident,mode:'central'}),'_blank','noopener');}
 const deletions=new Map();
 function deleteIncident(uid,incident){
  if(!ready||!valid(uid)||!valid(incident))return Promise.reject(Error('Incidencia multimedia no válida.'));
  if(deletions.has(incident)){deletions.get(incident).window.focus();return Promise.resolve(false);}
  const w=window.open('about:blank','_blank');if(!w)return Promise.reject(Error('Permite la ventana emergente de VEKTRA.'));
  const op=crypto.randomUUID();
  return new Promise((resolve,reject)=>{
   let timer;const cleanup=()=>{window.removeEventListener('message',listener);clearInterval(timer);deletions.delete(incident);};
   const listener=e=>{if(e.origin!==base||e.source!==w||e.data?.op!==op||e.data.uid!==uid||e.data.incident!==incident||e.data.type!=='vektra-delete-complete')return;cleanup();try{w.close()}catch{}resolve(true);};
   deletions.set(incident,{window:w});window.addEventListener('message',listener);
   timer=setInterval(()=>{if(w.closed){cleanup();resolve(false);}},500);
   try{w.location.replace(base+'/?v=R07#'+new URLSearchParams({uid,incident,mode:'central',action:'delete',op,origin:location.origin}));}catch(e){cleanup();try{w.close()}catch{}reject(e);}
  });
 }
 window.VektraMedia=Object.freeze({ready,fields,bind,prepare,complete,pendingHTML,central,deleteIncident});
})();