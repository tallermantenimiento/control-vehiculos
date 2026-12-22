/* VEKTRA: private media transport. Disabled until an authenticated API is configured. */
(function(root){
  'use strict';
  const cfg=root.VEKTRA_MEDIA_CONFIG || {};
  const endpoint=typeof cfg.endpoint==='string' && /^https:\/\//.test(cfg.endpoint) ? cfg.endpoint.replace(/\/$/,'') : '';
  const ready=!!endpoint && typeof cfg.getToken==='function';
  const types=new Set(['image/jpeg','image/png','image/webp','image/heic','image/heif','video/mp4','video/quicktime','video/webm']);
  const maxPhoto=12*1024*1024,maxVideo=30*1024*1024;
  function validate(files){
    let photos=0,videos=0;
    for(const f of files){
      if(!types.has(f.type)||!f.size)throw Error('Formato no admitido o archivo vacío.');
      if(f.type.startsWith('image/')){photos++;if(f.size>maxPhoto)throw Error('Cada foto puede ocupar hasta 12 MB.');}
      else {videos++;if(f.size>maxVideo)throw Error('El vídeo puede ocupar hasta 30 MB.');}
    }
    if(photos>5||videos>1)throw Error('Puedes adjuntar hasta cinco fotos y un vídeo.');
    return files;
  }
  async function request(path,options={}){
    if(!ready)throw Error('El servicio privado de archivos todavía no está activado.');
    const token=await cfg.getToken();
    if(typeof token!=='string'||!token)throw Error('No hay sesión autorizada para enviar o consultar archivos.');
    const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),90000);
    try{
      const response=await fetch(endpoint+path,{...options,signal:controller.signal,cache:'no-store',redirect:'error',headers:{...options.headers,Authorization:'Bearer '+token}});
      if(!response.ok)throw Error('El servicio de archivos no ha confirmado la operación ('+response.status+').');
      return options.method==='GET'?await response.blob():await response.json();
    } finally {clearTimeout(timeout);}
  }
  const idOk=x=>typeof x==='string'&&/^[a-zA-Z0-9_-]{16,128}$/.test(x);
  async function stage(files,context){
    validate(files);
    if(!files.length)return [];
    const form=new FormData();
    files.forEach(f=>form.append('files',f,f.name));
    for(const [k,v] of Object.entries(context))form.append(k,v);
    const out=await request('/stage',{method:'POST',body:form});
    if(!Array.isArray(out?.files)||out.files.length!==files.length||new Set(out.files.map(f=>f.id)).size!==files.length||out.files.some((f,i)=>!idOk(f.id)||f.type!==files[i].type))throw Error('La respuesta de archivos no es válida.');
    return out.files.map((f,i)=>({id:f.id,type:f.type,size:files[i].size}));
  }
  async function read(incidentId,mediaId){if(!idOk(mediaId))throw Error('Identificador de archivo inválido.');return request('/incidents/'+encodeURIComponent(incidentId)+'/media/'+encodeURIComponent(mediaId),{method:'GET'});}
  async function remove(incidentId){return request('/incidents/'+encodeURIComponent(incidentId)+'/media',{method:'DELETE'});}
  root.VektraMedia=Object.freeze({ready,validate,stage,read,remove});
})(typeof window==='undefined'?globalThis:window);
