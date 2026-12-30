import { page } from './page.mjs';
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

