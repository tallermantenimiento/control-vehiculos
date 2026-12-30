function page(nonce,origin=''){
const script = "'use strict';\nconst $=id=>document.getElementById(id), q=new URLSearchParams(location.hash.slice(1)), uid=q.get('uid'), incident=q.get('incident'), mode=q.get('mode'), op=q.get('op');\nconst valid=x=>/^[A-Za-z0-9_-]{1,120}$/.test(x||''), bridge=()=>window.opener&&q.get('origin')===EXPECTED_ORIGIN&&valid(op);\nconst deleteMode=mode==='central'&&q.get('action')==='delete';\nlet token='',queue=[],busy=false,received=false,session=null,urls=[];\nconst path='/api/incidents/'+encodeURIComponent(uid)+'/'+encodeURIComponent(incident),key='vektra-media-v1:'+mode+(mode==='terminal'?':'+uid:'');\nfunction status(msg){$('status').textContent=msg;}\nfunction readStore(s){try{return window[s].getItem(key)||''}catch{return ''}}\nfunction writeStore(s,v){try{if(v)window[s].setItem(key,v);else window[s].removeItem(key)}catch{}}\nfunction clearStores(){writeStore('sessionStorage','');writeStore('localStorage','');}\nasync function req(p,opts={}){\n let r;\n try{r=await fetch(p,{...opts,headers:{...(opts.headers||{}),...(mode==='central'?(token?{Authorization:'Bearer '+token}:{}):{'X-Vektra-Upload':'1'})},cache:'no-store'});}catch(e){throw Error('Conexión interrumpida durante '+(opts.method||'GET')+'. Reintenta sin cerrar esta ventana.');}\n if(!r.ok){let msg='Error '+r.status;try{msg=(await r.json()).error||msg}catch{}if(r.status===401&&mode==='central'){clearStores();token='';$('login').hidden=false;$('upload').hidden=true;$('central').hidden=true;$('devices').hidden=true;$('delete-incidence').hidden=true;}throw Error(msg);}\n return r;\n}\nasync function auth(t,remember=false){\n token=t;\n if(mode!=='central')throw Error('Solo Central requiere acceso privado.');\n if(t.startsWith('vk-enroll-')){const r=await fetch('/api/enroll',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code:t,mode,sector:uid})});const d=await r.json();if(!r.ok)throw Error(d.error||'Alta no válida');token=d.token;}\n session=await (await req('/api/session')).json();\n if(session.role!=='central')throw Error('Acceso no autorizado para esta incidencia.');\n if(token){\n  writeStore('sessionStorage',token);\n  if(remember){\n    const legacy=token;writeStore('localStorage',legacy);\n    try{await req('/api/session',{method:'POST'});}catch(e){status('Acceso guardado en el navegador; no se pudo activar la cookie privada.');}\n    try{const r=await fetch('/api/session',{cache:'no-store'});if(r.ok){token='';clearStores();}}catch{}\n  }\n }\n $('login').hidden=true;$('upload').hidden=mode!=='terminal';$('central').hidden=mode!=='central'||deleteMode;\n $('devices').hidden=deleteMode;\n if(deleteMode){if(!bridge())throw Error('Abre el borrado desde Central de VEKTRA.');$('delete-incidence').hidden=false;await deletionInfo();return;}\n await list();await showDevices();\n}\nasync function showDevices(){\n const data=await (await req('/api/devices')).json(),root=$('device-list');root.replaceChildren();\n for(const d of data.devices){\n  const row=document.createElement('article'),label=document.createElement('p');label.textContent=d.actor+(d.current?' · Este equipo':'')+' · '+(d.revoked_at?'Revocado':'Autorizado');row.append(label);\n  if(!d.revoked_at&&!d.current){const b=document.createElement('button');b.textContent='Revocar equipo';b.onclick=async()=>{if(confirm('¿Revocar este PC de Central?'))try{await req('/api/devices/revoke',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:d.id})});await showDevices()}catch(e){status(e.message)}};row.append(b);}root.append(row);\n }\n}\n$('new-device').onclick=async()=>{try{const label=$('device-name').value.trim(),data=await(await req('/api/devices/enroll',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({label})})).json();$('new-code').value=data.code;$('new-code').hidden=false;$('copy-code').hidden=false;status('Código de un solo uso, válido durante 15 minutos. Compártelo solo con el responsable del PC autorizado.')}catch(e){status(e.message)}};\n$('copy-code').onclick=async()=>{try{await navigator.clipboard.writeText($('new-code').value);status('Código copiado.')}catch{$('new-code').select();status('Selecciona y copia el código.')}};\nfunction draw(){const root=$('queue');root.replaceChildren();for(const item of queue){const li=document.createElement('li');li.textContent=item.file.name+' · '+(item.file.size/1048576).toFixed(2)+' MB';root.append(li);} $('send').disabled=busy||!queue.length;}\nasync function add(files){const selected=Array.from(files);if(queue.length+selected.length>8)throw Error('Máximo 8 archivos.');const staged=await Promise.all(selected.map(async file=>{if(!['image/jpeg','image/png','image/webp','video/mp4','video/quicktime','video/webm'].includes(file.type)||!file.size||file.size>(file.type.startsWith('image/')?5:20)*1048576)throw Error('Formato o tamaño no admitido.');const bytes=await file.arrayBuffer();if(bytes.byteLength!==file.size)throw Error('Archivo incompleto.');return {file:new File([bytes],file.name,{type:file.type,lastModified:file.lastModified}),id:crypto.randomUUID()};}));queue.push(...staged);draw();}\nwindow.addEventListener('message',async e=>{if(!bridge()||!session||mode!=='terminal'||received||e.origin!==EXPECTED_ORIGIN||e.source!==window.opener||e.data?.op!==op||e.data.uid!==uid||e.data.incident!==incident||e.data.type!=='vektra-files')return;received=true;try{const items=e.data.items;if(!Array.isArray(items)||items.length>8||items.some(x=>!(x.file instanceof File)||!valid(x.id)))throw Error('Archivos no válidos.');queue=items;draw();await send();}catch(e){status(e.message);}});\nasync function send(){if(busy||!queue.length)return;busy=true;draw();try{while(queue.length){const {file,id}=queue[0],dest=path+'/'+id;status('Preparando '+file.name);await req(dest,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:file.name,mime:file.type,bytes:file.size})});for(let offset=0;offset<file.size;offset+=524288){status('Enviando '+file.name+' · '+Math.floor(100*offset/file.size)+'%');await req(dest+'/'+(offset/524288),{method:'PUT',headers:{'Content-Type':'application/octet-stream'},body:await file.slice(offset,offset+524288).arrayBuffer()});}await req(dest,{method:'PATCH'});queue.shift();draw();}status('Archivos enviados a Central.');if(bridge())window.opener.postMessage({type:'vektra-complete',op,uid,incident},EXPECTED_ORIGIN);}catch(e){status(e.message+' Los archivos pendientes mantienen su identificador.');}finally{busy=false;draw();}}\nasync function list(){const root=$('files');root.replaceChildren();for(const url of urls)URL.revokeObjectURL(url);urls=[];let offset=0;while(true){const data=await (await req(path+'?offset='+offset)).json();for(const f of data.files){const row=document.createElement('article'),label=document.createElement('p');label.textContent=f.name+' · '+f.created_at+(f.deleted_at?' · Eliminado '+f.deleted_at:'');row.append(label);if(!f.deleted_at){const view=document.createElement('button');view.textContent='Ver / descargar';view.onclick=async()=>{try{view.disabled=true;const parts=[];for(let i=0;i<Math.ceil(f.bytes/524288);i++)parts.push(await (await req(path+'/'+f.id+'/'+i)).arrayBuffer());const blob=new Blob(parts,{type:f.mime});if(blob.size!==f.bytes)throw Error('Archivo incompleto');const url=URL.createObjectURL(blob);urls.push(url);const el=document.createElement(f.mime.startsWith('video/')?'video':'img');el.src=url;el.controls=true;const a=document.createElement('a');a.href=url;a.download=f.name;a.textContent='Descargar';row.append(el,a);}catch(e){status(e.message)}finally{view.disabled=false}};const del=document.createElement('button');del.textContent='Eliminar archivo';del.onclick=async()=>{if(confirm('¿Eliminar definitivamente este archivo? No se podrá recuperar.'))try{await req(path+'/'+f.id,{method:'DELETE'});await list();}catch(e){status(e.message)}};row.append(view,del);}root.append(row);}if(!data.more)break;offset+=100;}if(!root.children.length)root.textContent='No hay archivos confirmados todavía.';}\nasync function deletionInfo(){const d=await (await req(path+'?delete_check=1')).json();$('delete-count').textContent=d.active+' archivo(s) y '+d.pending+' carga(s) pendiente(s).';$('delete-confirm').disabled=false;}\n$('delete-confirm').onclick=async()=>{if(busy||!deleteMode||!bridge()||!session)return;if(!confirm('¿Borrar definitivamente la incidencia y todos sus archivos? No se podrán recuperar.'))return;busy=true;$('delete-confirm').disabled=true;try{await req(path,{method:'DELETE'});status('Multimedia eliminada. Confirmando borrado en Central…');window.opener.postMessage({type:'vektra-delete-complete',op,uid,incident},EXPECTED_ORIGIN);}catch(e){status(e.message);$('delete-confirm').disabled=false;}finally{busy=false;}};\n$('enter').onclick=()=>auth($('code').value.trim(),$('remember').checked).then(()=>{$('code').value='';status('Acceso autorizado');}).catch(e=>status(e.message));\n$('gallery').onchange=async e=>{try{await add(e.target.files);}catch(err){status(err.message)}finally{e.target.value=''}};\n$('send').onclick=send;$('refresh').onclick=()=>list().catch(e=>status(e.message));\n$('back').onclick=()=>{if(mode!=='terminal'){window.close();return;}if(!valid(uid)){status('Enlace de usuario no válido.');return;}if(busy){status('Espera a que termine el envío de archivos.');return;}if(queue.length&&!confirm('Hay archivos pendientes de enviar. ¿Quieres volver sin enviarlos?'))return;window.location.replace('https://tallermantenimiento.github.io/control-vehiculos/terminal_vehiculos.html?uid='+encodeURIComponent(uid));};\nif(!valid(uid)||!valid(incident)||!['central','terminal'].includes(mode)){status('Enlace no válido.');$('login').hidden=true;}else if(mode==='terminal'){$('login').hidden=true;$('upload').hidden=false;session={role:'terminal'};if(bridge()){window.opener.postMessage({type:'vektra-ready',op,uid,incident},EXPECTED_ORIGIN);}else{status('Adjunta archivos de tu incidencia. VEKTRA confirmará que el usuario sigue activo.');}}else{const persistent=readStore('localStorage'),saved=persistent||readStore('sessionStorage');auth(saved,!!persistent).catch(e=>{if(saved)status(e.message);});}\n"; 
return '<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>VEKTRA · Multimedia</title><style nonce="'+nonce+'">body{font:16px system-ui;background:#111b23;color:#f1f5f9;max-width:760px;margin:auto;padding:20px}h1{color:#49d99b}section,article{background:#1b2933;border:1px solid #344752;border-radius:12px;padding:15px;margin:12px 0}button,label.pick{display:inline-block;background:#206a53;color:white;border:0;border-radius:8px;padding:12px;margin:5px;font:inherit}button:disabled{opacity:.5}input[type=password]{width:90%;padding:12px;font:inherit}img,video{max-width:100%;max-height:65vh}a{color:#7ee6b2}input[type=file]{max-width:100%}[hidden]{display:none!important}</style><h1>VEKTRA · Multimedia</h1><section id="login"><h2>Acceso privado</h2><p>Autoriza este PC una sola vez. Cada ordenador de Central tiene un acceso independiente. Los terminales de usuario no necesitan clave.</p><input id="code" type="password" autocomplete="off"><label><input id="remember" type="checkbox" checked> Recordar en este dispositivo privado</label><button id="enter">Entrar</button></section><section id="upload" hidden><h2>Desperfectos del vehículo</h2><p>Máximo 5 MB por foto, 20 MB por vídeo y 8 archivos por incidencia.</p><input type="file" id="gallery" accept="image/*,video/*" multiple><ul id="queue"></ul><button id="send" disabled>Enviar archivos</button></section><section id="central" hidden><h2>Archivos de la incidencia</h2><button id="refresh">Actualizar</button><div id="files"></div></section><section id="delete-incidence" hidden><h2>Borrar incidencia</h2><p id="delete-count">Comprobando archivos…</p><p>Se eliminarán los archivos de esta incidencia, si existen. Las reservas y los movimientos no se modificarán.</p><button id="delete-confirm" disabled>Borrar incidencia definitivamente</button></section><section id="devices" hidden><h2>Ordenadores de Central</h2><p>Autoriza otro PC mediante un código de un solo uso. Solo los equipos autorizados pueden consultar archivos.</p><input id="device-name" placeholder="Nombre del PC (ej. Central taller)" maxlength="80"><button id="new-device">Autorizar otro PC</button><input id="new-code" readonly hidden><button id="copy-code" hidden>Copiar código</button><div id="device-list"></div></section><p id="status" role="status"></p><button id="back">Volver a VEKTRA</button><script nonce="'+nonce+'">const EXPECTED_ORIGIN='+JSON.stringify(origin).replace(/</g,'\\u003c')+';'+script+'</script></html>';
}

const LIMIT=20*1024*1024, CHUNK=512*1024;
const IDENT=/^[A-Za-z0-9_-]{1,120}$/;
const SECTOR=/^[A-Za-z0-9_-]+(?: [A-Za-z0-9_-]+)*$/;
const validSector=s=>typeof s==="string"&&s.length<=120&&SECTOR.test(s);
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const enc=new TextEncoder();
const hex=bytes=>Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('');
const hash=async b=>hex(await crypto.subtle.digest('SHA-256',typeof b==='string'?enc.encode(b):b));
const baseHeaders={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY'};
function json(body,status=200){return Response.json(body,{status,headers:baseHeaders});}
class HttpError extends Error{constructor(status,msg){super(msg);this.status=status;}}
function requireThat(ok,status,msg){if(!ok)throw new HttpError(status,msg);}
const randomToken=prefix=>prefix+hex(crypto.getRandomValues(new Uint8Array(32)));
async function identity(digest,env){
 let entries;try{entries=JSON.parse(env.MEDIA_KEYS_JSON||'{}');}catch{throw new HttpError(503,'Configuración multimedia incompleta.');}
 let entry=Object.hasOwn(entries,digest)?entries[digest]:null;
 if(!entry)entry=await env.MEDIA.prepare('SELECT id,role,sector,actor FROM vk_r01_devices WHERE token_hash=? AND revoked_at IS NULL').bind(digest).first();
 requireThat(entry&&entry.role==='central'&&typeof entry.actor==='string'&&entry.actor.length>0&&entry.actor.length<=100,401,'Clave multimedia no válida.');
 return {...entry,digest};
}
const COOKIE='__Host-vektra-central';
function cookieToken(req){return req.headers.get('Cookie')?.split(';').map(x=>x.trim()).find(x=>x.startsWith(COOKIE+'='))?.slice(COOKIE.length+1);}
function authToken(req){const header=req.headers.get('Authorization');return header!==null?header.match(/^Bearer ([A-Za-z0-9_-]{32,128})$/)?.[1]:cookieToken(req);}
async function authorize(req,env){
 const secret=authToken(req);
 requireThat(secret&&/^[A-Za-z0-9_-]{32,128}$/.test(secret),401,'Acceso multimedia requerido.');
 return identity(await hash(secret),env);
}
function withCookie(body,secret,maxAge=31536000){
 const r=json(body);r.headers.set('Set-Cookie',COOKIE+'='+secret+'; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age='+maxAge);return r;
}
async function manageDevices(req,env,url){
 const admin=await authorize(req,env),db=env.MEDIA;
 if(url.pathname==='/api/devices'&&req.method==='GET'){
  const rows=await db.prepare("SELECT id,actor,created_at,revoked_at FROM vk_r01_devices WHERE role='central' AND revoked_at IS NULL ORDER BY created_at DESC LIMIT 200").bind().all();
  return json({devices:(rows.results||[]).map(d=>({...d,current:d.id===admin.id}))});
 }
 requireThat(req.method==='POST'&&req.headers.get('Origin')===url.origin,403,'Origen no autorizado.');
 const data=await bodyJSON(req);
 if(url.pathname==='/api/devices/enroll'){
  const label=typeof data.label==='string'?data.label.trim():'';
  requireThat(label.length>=1&&label.length<=80,400,'Indica un nombre de equipo de hasta 80 caracteres.');
  const code=randomToken('vk-enroll-'),expires=new Date(Date.now()+15*60000).toISOString();
  await db.prepare("INSERT INTO vk_r01_enrollments (code_hash,role,sector,actor,expires_at) VALUES (?,'central',NULL,?,?)").bind(await hash(code),label,expires).run();
  return json({code,expires});
 }
 if(url.pathname==='/api/devices/revoke'){
  requireThat(UUID.test(data.id||'')&&data.id!==admin.id,400,'No puedes revocar el equipo actual desde esta pantalla.');
  await db.prepare("UPDATE vk_r01_devices SET revoked_at=? WHERE id=? AND role='central' AND revoked_at IS NULL AND (SELECT count(*) FROM vk_r01_devices WHERE role='central' AND revoked_at IS NULL)>1 AND EXISTS(SELECT 1 FROM vk_r01_devices WHERE token_hash=? AND revoked_at IS NULL AND role='central')").bind(new Date().toISOString(),data.id,admin.digest).run();
  const d=await db.prepare("SELECT revoked_at FROM vk_r01_devices WHERE id=? AND role='central'").bind(data.id).first();
  requireThat(d?.revoked_at,409,'No se pudo revocar el equipo. Debe quedar otro acceso activo.');
  return json({ok:true});
 }
 return json({error:'Operación no admitida.'},405);
}
async function bodyJSON(req,max=2048){
 try{return JSON.parse(new TextDecoder().decode(await readBounded(req,max)));}
 catch(e){if(e instanceof HttpError)throw e;throw new HttpError(400,'Datos no válidos.');}
}
async function enroll(req,env){
 const data=await bodyJSON(req);
 requireThat(/^vk-enroll-[a-f0-9]{64}$/.test(data?.code||'')&&data?.mode==='central',401,'Código de alta no válido o caducado.');
 const sector=null;
 const digest=await hash(data.code),token=randomToken('vk-device-'),tokenHash=await hash(token),id=crypto.randomUUID(),now=new Date().toISOString();
 const db=env.MEDIA;
 await db.batch([
  db.prepare("UPDATE vk_r01_enrollments SET consumed_at=?,device_id=? WHERE code_hash=? AND role=? AND (role='central' OR sector=?) AND consumed_at IS NULL AND expires_at>?").bind(now,id,digest,data.mode,sector,now),
  db.prepare('INSERT INTO vk_r01_devices(id,token_hash,role,sector,actor,created_at) SELECT ?,?,role,sector,actor,? FROM vk_r01_enrollments WHERE code_hash=? AND device_id=? AND consumed_at=?').bind(id,tokenHash,now,digest,id,now)
 ]);
 const created=await db.prepare('SELECT id FROM vk_r01_devices WHERE id=? AND token_hash=?').bind(id,tokenHash).first();
 requireThat(created,401,'Código de alta no válido para este dispositivo, ya utilizado o caducado.');
 return json({token});
}
// Read only the existing client-visible documents; never bypass Firebase rules.
export function makeIncidentVerifier(fetcher=fetch){
 return async function verify(env,uid,id){
  requireThat(env.FIRESTORE_READ_MODE==='existing-client-rules',503,'Verificación de incidencias no habilitada.');
  requireThat(IDENT.test(uid)&&IDENT.test(id),400,'Incidencia no válida.');
  const project='control-vehiculos-70141';
  async function get(col,key,fields){
   const name='projects/'+project+'/databases/(default)/documents/'+col+'/'+key;
   const url=new URL('https://firestore.googleapis.com/v1/'+name);
   for(const field of fields)url.searchParams.append('mask.fieldPaths',field);
   const res=await fetcher(url.toString(),{method:'GET',redirect:'error',headers:{Accept:'application/json'},signal:AbortSignal.timeout(8000)});
   if(res.status===404)throw new HttpError(404,'Registro no encontrado.');
   requireThat(res.ok,503,'Firebase no permite verificar la incidencia con sus reglas actuales.');
   const doc=await res.json();requireThat(doc.name===name,403,'Registro no válido.');return doc.fields||{};
  }
  const [incident,user]=await Promise.all([get('incidencias',id,['usuarioId','vehiculoId','movimientoId','multimediaPrevista','origen']),get('usuarios',uid,['tipo','activo','accesoApp'])]);
  requireThat(incident.usuarioId?.stringValue===uid&&incident.multimediaPrevista?.booleanValue===true&&['previa_asignacion','devolucion'].includes(incident.origen?.stringValue),403,'Incidencia no autorizada.');
  requireThat(user.tipo?.stringValue==='habitual'&&user.accesoApp?.booleanValue!==false&&user.activo?.booleanValue!==false,403,'Usuario no autorizado.');
  const movementId=incident.movimientoId?.stringValue, vehicleId=incident.vehiculoId?.stringValue;
  requireThat(IDENT.test(movementId||'')&&IDENT.test(vehicleId||''),403,'Vinculación de incidencia no válida.');
  const movement=await get('movimientos',movementId,['usuarioId','vehiculoId','tipo','origen']);
  const expected=incident.origen?.stringValue==='devolucion'?'devolucion':'recogida';
  requireThat(movement.usuarioId?.stringValue===uid&&movement.vehiculoId?.stringValue===vehicleId&&movement.tipo?.stringValue===expected&&movement.origen?.stringValue==='terminal_movil',403,'Movimiento no autorizado.');
  return true;
 };
}
const verifyIncident=makeIncidentVerifier();
function checkMime(m,b){
 const s=(a,n)=>String.fromCharCode(...b.slice(a,a+n)),eq=(...a)=>a.every((x,i)=>b[i]===x);
 return m==='image/jpeg'?eq(255,216,255):m==='image/png'?eq(137,80,78,71,13,10,26,10):m==='image/webp'?s(0,4)==='RIFF'&&s(8,4)==='WEBP':m==='video/mp4'||m==='video/quicktime'?s(4,4)==='ftyp':m==='video/webm'?eq(26,69,223,163):false;
}
async function readBounded(req,max){
 const len=Number(req.headers.get('Content-Length'));
 requireThat(!len||len<=max,413,'Archivo demasiado grande.');
 requireThat(req.body,400,'Archivo vacío.');
 const reader=req.body.getReader(),parts=[];let total=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>max){await reader.cancel();throw new HttpError(413,'Archivo demasiado grande.');}parts.push(value);}}finally{reader.releaseLock();}
 requireThat(total>0,400,'Archivo vacío.');
 const out=new Uint8Array(total);let off=0;for(const p of parts){out.set(p,off);off+=p.length;}return out;
}
const publicFields='id,sector,order_id,name,mime,bytes,actor,role,created_at,deleted_at,deleted_by';
export function makeHandler({verify=verifyIncident}={}){
 return async function handle(req,env){
  try{
   const url=new URL(req.url);
   if(req.method==='GET'&&url.pathname==='/'){
    const nonce=crypto.randomUUID().replaceAll('-','');
    return new Response(page(nonce,env.CENTRAL_ORIGIN||''),{headers:{...baseHeaders,'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'none'; script-src 'nonce-"+nonce+"'; style-src 'nonce-"+nonce+"'; connect-src 'self'; img-src blob:; media-src blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"}});
   }
   if(!url.pathname.startsWith('/api/'))return json({error:'No encontrado.'},404);
   requireThat(!req.headers.get('Origin')||req.headers.get('Origin')===url.origin,403,'Origen no autorizado.');
   if(url.pathname==='/api/enroll'&&req.method==='POST')return await enroll(req,env);
   if(url.pathname==='/api/session'){
    const admin=await authorize(req,env);
    if(req.method==='GET')return json({role:admin.role,actor:admin.actor});
    if(req.method==='POST'){
      requireThat(req.headers.get('Origin')===url.origin,403,'Origen no autorizado.');
      return withCookie({role:admin.role,actor:admin.actor},authToken(req));
    }
   }
   if(url.pathname==='/api/logout'&&req.method==='POST'){
    requireThat(req.headers.get('Origin')===url.origin,403,'Origen no autorizado.');return withCookie({ok:true},'',0);
   }
   if(url.pathname==='/api/devices'||url.pathname.startsWith('/api/devices/'))return await manageDevices(req,env,url);
   const [,api,resource,rawSector,order,id,part,extra]=url.pathname.split('/');
   let sector;try{sector=decodeURIComponent(rawSector||'')}catch{throw new HttpError(400,'Usuario no válido.');}
   requireThat(api==='api'&&resource==='incidents'&&!extra&&IDENT.test(sector)&&IDENT.test(order||''),404,'Ruta no válida.');
   const isUpload=['POST','PUT','PATCH'].includes(req.method)&&!!id;
   // Same standing access model as VEKTRA: public UID permits upload only, never read/delete.
   // Never interpret the UID as a secret or grant Central privileges from it.
   let user;
   if(isUpload&&!req.headers.has('Authorization')){
    requireThat(env.TERMINAL_UPLOAD_MODE==='existing-link',503,'Envío desde terminal aún no habilitado.');
    requireThat(UUID.test(id),400,'Identificador incorrecto.');
    requireThat(req.headers.get('X-Vektra-Upload')==='1',403,'Petición de subida no válida.');
    await verify(env,sector,order);
    user={role:'terminal',sector,actor:'terminal:'+sector};
   }else{user=await authorize(req,env);}
   if(id)requireThat(UUID.test(id),400,'Identificador incorrecto.');
   const db=env.MEDIA;
   const lookup=()=>db.prepare('SELECT * FROM vk_r01_files WHERE id=? AND sector=? AND order_id=?').bind(id,sector,order).first();
   const owner=item=>item&&item.actor===user.actor&&item.role===user.role;
   const now=new Date().toISOString();
   if(req.method==='POST'&&id&&part===undefined){
    requireThat(user.role==='terminal',403,'Solo terminales autorizados pueden adjuntar.');
    const raw=await readBounded(req,2048);
    let meta;try{meta=JSON.parse(new TextDecoder().decode(raw));}catch{throw new HttpError(400,'Metadatos no válidos.');}
    const mime=meta.mime;
    requireThat(['image/jpeg','image/png','image/webp','video/mp4','video/quicktime','video/webm'].includes(mime),415,'Formato no admitido.');
    const size=meta.bytes;requireThat(Number.isSafeInteger(size)&&size>0&&size<=(mime.startsWith('image/')?5*1024*1024:LIMIT),413,'Archivo demasiado grande o vacío.');
    const name=String(meta.name||'archivo').replace(/[\x00-\x1f\x7f/\\]/g,'_').slice(0,180)||'archivo';
    // Elimina cargas abandonadas; los contadores diarios mantienen el límite.
    await db.batch([db.prepare('DELETE FROM vk_r01_chunks WHERE media_id IN (SELECT id FROM vk_r01_files WHERE ready=0 AND deleted_at IS NULL AND expires_at<?)').bind(now),db.prepare('DELETE FROM vk_r01_files WHERE ready=0 AND deleted_at IS NULL AND expires_at<?').bind(now)]);
    const old=await lookup();
    const same=x=>owner(x)&&!x.deleted_at&&x.name===name&&x.mime===mime&&x.bytes===size;
    if(old){requireThat(same(old),409,'Identificador ya utilizado.');return json({ok:true,id});}
    try{await db.batch([db.prepare('INSERT INTO vk_r01_files(id,sector,order_id,name,mime,bytes,actor,role,created_at,expires_at) VALUES(?,?,?,?,?,?,?,?,?,?)').bind(id,sector,order,name,mime,size,user.actor,user.role,now,new Date(Date.now()+3600000).toISOString())]);}
    catch(e){if(/incident_deleting/.test(String(e)))throw new HttpError(409,'Esta incidencia se está eliminando.');if(/order_sector_mismatch/.test(String(e)))throw new HttpError(409,'Incidencia ya vinculada a otro usuario. Central debe revisar la vinculación.');if(/quota_daily/.test(String(e)))throw new HttpError(429,'Límite diario de adjuntos alcanzado para este usuario.');if(/quota_total|quota_order/.test(String(e)))throw new HttpError(409,'Límite multimedia alcanzado. Central debe liberar espacio.');if(same(await lookup()))return json({ok:true,id});throw e;}
    return json({ok:true,id},201);
   }
   if(req.method==='PUT'&&id&&part!==undefined){
    requireThat(user.role==='terminal',403,'Solo terminales autorizados pueden adjuntar.');
    const item=await lookup();requireThat(owner(item)&&!item.deleted_at,404,'Carga no disponible.');
    requireThat(item.ready||item.expires_at>now,409,'La carga ha caducado. Selecciona de nuevo el archivo.');
    const seq=Number(part);requireThat(/^\d{1,2}$/.test(part)&&Number.isSafeInteger(seq)&&seq>=0&&seq<Math.ceil(item.bytes/CHUNK),400,'Fragmento incorrecto.');
    const bytes=await readBounded(req,CHUNK);
    requireThat(bytes.length===Math.min(CHUNK,item.bytes-seq*CHUNK),400,'Tamaño de fragmento incorrecto.');
    if(seq===0)requireThat(checkMime(item.mime,bytes),415,'El contenido no coincide con el tipo de archivo.');
    const digest=await hash(bytes);
    const existing=await db.prepare('SELECT sha256 FROM vk_r01_chunks WHERE media_id=? AND seq=?').bind(id,seq).first();
    if(existing){requireThat(existing.sha256===digest,409,'Fragmento diferente al anterior.');return json({ok:true});}
    requireThat(!item.ready,409,'Archivo cerrado.');
    // Inserción condicionada en SQL: no se recrean fragmentos tras una eliminación concurrente.
    await db.batch([db.prepare('INSERT OR IGNORE INTO vk_r01_chunks(media_id,seq,data,sha256) SELECT id,?,?,? FROM vk_r01_files WHERE id=? AND ready=0 AND deleted_at IS NULL AND expires_at>?').bind(seq,bytes.buffer,digest,id,now)]);
    const inserted=await db.prepare('SELECT sha256 FROM vk_r01_chunks WHERE media_id=? AND seq=?').bind(id,seq).first();
    requireThat(inserted?.sha256===digest,409,'La carga ya no está disponible.');
    return json({ok:true});
   }
   if(req.method==='PATCH'&&id&&part===undefined){
    requireThat(user.role==='terminal',403,'Solo terminales autorizados pueden adjuntar.');
    const item=await lookup();requireThat(owner(item)&&!item.deleted_at,404,'Carga no disponible.');
    if(item.ready)return json({ok:true,id});
    requireThat(item.expires_at>now,409,'La carga ha caducado.');
    await db.batch([db.prepare('UPDATE vk_r01_files SET ready=1 WHERE id=? AND ready=0 AND deleted_at IS NULL AND expires_at>? AND (SELECT count(*) FROM vk_r01_chunks WHERE media_id=?)=? AND (SELECT sum(length(data)) FROM vk_r01_chunks WHERE media_id=?)=bytes').bind(id,now,id,Math.ceil(item.bytes/CHUNK),id)]);
    const saved=await lookup();requireThat(saved?.ready&&!saved.deleted_at,409,'Faltan fragmentos. Reintenta el envío.');
    return json({ok:true,id});
   }
   requireThat(user.role==='central',403,'Solo Central puede consultar los archivos.');
   if(req.method==='DELETE'&&!id&&part===undefined){
    requireThat(req.headers.get('Origin')===url.origin,403,'Origen no autorizado.');
    await db.batch([
     db.prepare('DELETE FROM vk_r07_incident_delete_guard WHERE expires_at<=?').bind(now),
     db.prepare('INSERT INTO vk_r07_incident_delete_guard(sector,order_id,expires_at) VALUES(?,?,?) ON CONFLICT(sector,order_id) DO UPDATE SET expires_at=excluded.expires_at').bind(sector,order,new Date(Date.now()+3600000).toISOString()),
     db.prepare('DELETE FROM vk_r01_chunks WHERE media_id IN (SELECT id FROM vk_r01_files WHERE sector=? AND order_id=?)').bind(sector,order),
     db.prepare('DELETE FROM vk_r01_files WHERE sector=? AND order_id=?').bind(sector,order)
    ]);
    return json({ok:true});
   }
   if(req.method==='GET'&&!id&&part===undefined){
    if(url.searchParams.get('delete_check')==='1'){
     const counts=await db.prepare('SELECT coalesce(sum(CASE WHEN ready=1 AND deleted_at IS NULL THEN 1 ELSE 0 END),0) active,coalesce(sum(CASE WHEN ready=0 AND deleted_at IS NULL THEN 1 ELSE 0 END),0) pending FROM vk_r01_files WHERE sector=? AND order_id=?').bind(sector,order).first();
     return json(counts);
    }
    const offset=Number(url.searchParams.get('offset')||0);requireThat(Number.isSafeInteger(offset)&&offset>=0&&offset<=1000000,400,'Página incorrecta.');
    const rows=await db.prepare('SELECT '+publicFields+' FROM vk_r01_files WHERE sector=? AND order_id=? AND ready=1 AND deleted_at IS NULL ORDER BY created_at DESC,id DESC LIMIT 101 OFFSET ?').bind(sector,order,offset).all();
    const files=rows.results||[];return json({files:files.slice(0,100),more:files.length>100});
   }
   if(id&&req.method==='GET'&&part!==undefined){
    const item=await lookup();requireThat(item&&item.ready&&!item.deleted_at,404,'Archivo no disponible.');
    const seq=Number(part);requireThat(/^\d{1,2}$/.test(part)&&Number.isSafeInteger(seq)&&seq>=0&&seq<Math.ceil(item.bytes/CHUNK),400,'Fragmento incorrecto.');
    const row=await db.prepare('SELECT data FROM vk_r01_chunks WHERE media_id=? AND seq=?').bind(id,seq).first();
    requireThat(row,404,'Fragmento no disponible.');
    return new Response(new Uint8Array(row.data),{headers:{...baseHeaders,'Content-Type':'application/octet-stream'}});
   }
   if(id&&req.method==='DELETE'&&part===undefined){
    const item=await lookup();requireThat(item,404,'Archivo no encontrado.');
    await db.batch([db.prepare('DELETE FROM vk_r01_chunks WHERE media_id=?').bind(id),db.prepare('DELETE FROM vk_r01_files WHERE id=? AND sector=? AND order_id=?').bind(id,sector,order)]);
    return json({ok:true});
   }
   return json({error:'Operación no admitida.'},405);
  }catch(e){return e instanceof HttpError?json({error:e.message},e.status):json({error:'Servicio multimedia no disponible. Reintenta más tarde.'},503);}
 };
}
export default {fetch:makeHandler()};

