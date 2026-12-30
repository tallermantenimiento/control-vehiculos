import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {Script,createContext} from 'node:vm';
import {makeHandler,makeIncidentVerifier} from './worker.mjs';
import {page} from './page.mjs';
for(const file of ['index.html','terminal_vehiculos.html']){
 const html=readFileSync(new URL('../'+file,import.meta.url),'utf8');
 for(const m of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi))if(m[1].trim())new Script(m[1]);
}
const p=page('testnonce','https://example.test');
for(const m of p.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi))new Script(m[1]);
const sql=new DatabaseSync(':memory:');sql.exec(readFileSync(new URL('schema.sql',import.meta.url),'utf8'));
const MEDIA={prepare(query){return {bind(...args){const stmt=sql.prepare(query);args=args.map(x=>x instanceof ArrayBuffer?new Uint8Array(x):x);return {first:async()=>stmt.get(...args),all:async()=>({results:stmt.all(...args)}),run:()=>stmt.run(...args)}}}},async batch(stmts){sql.exec('BEGIN');try{const result=stmts.map(s=>s.run());sql.exec('COMMIT');return result;}catch(e){sql.exec('ROLLBACK');throw e}}};
const hash=async s=>Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))).toString('hex');
const terminal='vk-device-'+'a'.repeat(64),central='vk-device-'+'b'.repeat(64),other='vk-device-'+'c'.repeat(64),uid='usr_test',incident='inc_test';
const env={MEDIA,TERMINAL_UPLOAD_MODE:'existing-link',MEDIA_KEYS_JSON:JSON.stringify({[await hash(terminal)]:{role:'terminal',sector:uid,actor:'device 1'},[await hash(central)]:{role:'central',actor:'Central'},[await hash(other)]:{role:'terminal',sector:'other',actor:'Other'}})};
let active=true;const handler=makeHandler({verify:async(e,u,i)=>{if(!active||u!==uid||i!==incident)throw Error('denied');return true;}});
const id=crypto.randomUUID(),path='/api/incidents/'+uid+'/'+incident, dest=path+'/'+id, bytes=new Uint8Array([255,216,255,1,2,3]);
async function req(method,url,token,body){return handler(new Request('https://worker.test'+url,{method,headers:token?{Authorization:'Bearer '+token}:{'X-Vektra-Upload':'1'},...(body?{body}: {})}),env)}
assert.equal((await req('GET',path,terminal)).status,401);
assert.equal((await req('GET',path,null)).status,401);
assert.equal((await req('POST',dest,other,JSON.stringify({name:'a.jpg',mime:'image/jpeg',bytes:6}))).status,401);
const meta=JSON.stringify({name:'a.jpg',mime:'image/jpeg',bytes:6});
assert.equal((await req('POST',dest,null,meta)).status,201);
assert.equal((await req('POST',dest,null,meta)).status,200);
assert.equal((await req('PUT',dest+'/0',null,bytes)).status,200);
assert.equal((await req('PUT',dest+'/0',null,bytes)).status,200);
active=false;assert.notEqual((await req('PATCH',dest,null)).status,200);assert.notEqual((await req('PUT',dest+'/0',null,bytes)).status,200);active=true;
assert.equal((await req('PATCH',dest,null)).status,200);
assert.equal((await req('PATCH',dest,null)).status,200);
let r=await req('GET',path,central);assert.equal((await r.json()).files.length,1);
r=await req('GET',dest+'/0',central);assert.deepEqual(new Uint8Array(await r.arrayBuffer()),bytes);
assert.equal((await req('DELETE',dest,null)).status,401);
assert.equal((await req('DELETE',dest,central)).status,200);
r=await req('GET',path,central);assert.equal((await r.json()).files.length,0);assert.equal(sql.prepare('SELECT count(*) n FROM vk_r01_files WHERE id=?').get(id).n,0);assert.equal((await req('GET',dest+'/0',central)).status,404);
assert.equal(sql.prepare('SELECT count(*) n FROM vk_r01_chunks').get().n,0);
const verification=makeIncidentVerifier(async url=>{const u=new URL(url),name=u.pathname.slice(4);return Response.json({name,fields:name.includes('/incidencias/')?{usuarioId:{stringValue:uid},multimediaPrevista:{booleanValue:true},origen:{stringValue:'devolucion'},vehiculoId:{stringValue:'vehicle'},movimientoId:{stringValue:'movement'}}:name.includes('/movimientos/')?{usuarioId:{stringValue:uid},vehiculoId:{stringValue:'vehicle'},tipo:{stringValue:'devolucion'},origen:{stringValue:'terminal_movil'}}:{tipo:{stringValue:'habitual'},activo:{booleanValue:true},accesoApp:{booleanValue:true}}});});
assert(await verification({FIRESTORE_READ_MODE:'existing-client-rules'},uid,incident)); await assert.rejects(verification({FIRESTORE_READ_MODE:'existing-client-rules'},'wrong',incident));await assert.rejects(verification({},uid,incident));
// Per-UID quota survives deletion; 24 reservations per UTC day.
for(let i=0;i<23;i++){
 const id=crypto.randomUUID();
 sql.prepare("INSERT INTO vk_r01_files(id,sector,order_id,name,mime,bytes,actor,role,created_at,expires_at,deleted_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)").run(id,uid,'inc_'+i,'a.jpg','image/jpeg',1,'terminal:'+uid,'terminal',new Date().toISOString(),new Date(Date.now()+3600000).toISOString(),new Date().toISOString());
}
assert.equal((await req('POST',path+'/'+crypto.randomUUID(),null,meta)).status,429);
const disabled={...env,TERMINAL_UPLOAD_MODE:'disabled'};
assert.equal((await handler(new Request('https://worker.test'+dest,{method:'POST',headers:{'X-Vektra-Upload':'1'},body:meta}),disabled)).status,503);
console.log('PASS: all scripts parse, SQL schema, authentication separation, retry-safe chunks/finalization, central read/delete audit, incident owner validation');

const first='vk-device-'+'d'.repeat(64),firstId=crypto.randomUUID();
sql.prepare("INSERT INTO vk_r01_devices(id,token_hash,role,actor,created_at) VALUES (?,?,'central',?,?)").run(firstId,await hash(first),'PC Central 1',new Date().toISOString());
const origin='https://worker.test', cookie='__Host-vektra-central='+first;
const call=(method,url,headers={},data)=>handler(new Request(origin+url,{method,headers,...(data?{body:JSON.stringify(data)}:{})}),env);
assert.equal((await call('GET','/api/devices')).status,401);
assert.equal((await call('POST','/api/devices/enroll',{Cookie:cookie,Origin:'https://otro.test'},{label:'PC no autorizado'})).status,403);
let res=await call('POST','/api/session',{Authorization:'Bearer '+first,Origin:origin});
assert.equal(res.status,200);assert(res.headers.get('Set-Cookie').includes('HttpOnly; SameSite=Strict; Max-Age=31536000'));
assert.equal((await call('GET','/api/session',{Cookie:cookie})).status,200);
res=await call('POST','/api/devices/enroll',{Cookie:cookie,Origin:origin},{label:'PC Central 2'});assert.equal(res.status,200);
const code=(await res.json()).code;assert.match(code,/^vk-enroll-[a-f0-9]{64}$/);
res=await call('POST','/api/enroll',{Origin:origin},{code,mode:'central'});assert.equal(res.status,200);const second=(await res.json()).token;
assert.equal((await call('POST','/api/enroll',{Origin:origin},{code,mode:'central'})).status,401);
const secondCookie='__Host-vektra-central='+second;
res=await call('GET','/api/devices',{Cookie:cookie});assert.equal(res.status,200);
const list=(await res.json()).devices;assert.equal(list.length,2);assert(list.find(d=>d.id===firstId).current);assert(!JSON.stringify(list).includes('token_hash'));
assert.equal((await call('POST','/api/devices/revoke',{Cookie:cookie,Origin:origin},{id:firstId})).status,400);
assert.equal((await call('POST','/api/devices/revoke',{Cookie:cookie,Origin:origin},{id:list.find(d=>d.id!==firstId).id})).status,200);
assert.equal((await call('GET','/api/session',{Cookie:secondCookie})).status,401);
assert.equal((await (await call('GET','/api/devices',{Cookie:cookie})).json()).devices.length,1);
assert.equal((await call('GET','/api/session',{Cookie:cookie})).status,200);
res=await call('POST','/api/logout',{Cookie:cookie,Origin:origin});assert(res.headers.get('Set-Cookie').includes('Max-Age=0'));
console.log('PASS: independent PC enrollment, cookies, cross-origin rejection, one-use codes, selective revocation and no credential disclosure');

const script=p.match(/<script\b[^>]*>([\s\S]*?)<\/script>/i)[1];
function backTest(hash,{busy=false,pending=false,confirmReturn=true}={}){
 const els=new Map(), get=id=>{if(!els.has(id))els.set(id,{});return els.get(id)},nav=[];
 const ctx=createContext({document:{getElementById:get},location:{hash,replace:url=>nav.push(url)},
 window:{location:{replace:url=>nav.push(url)},close:()=>nav.push('closed'),addEventListener:()=>{}},
 URLSearchParams,confirm:()=>confirmReturn,fetch:async()=>{throw Error('offline')}});
 new Script(script).runInContext(ctx);
 if(busy)new Script('busy=true').runInContext(ctx);
 if(pending)new Script('queue=[{}]').runInContext(ctx);
 get('back').onclick();
 return nav;
}
const terminalHash='#uid=usr_test&incident=inc_test&mode=terminal';
assert.deepEqual(backTest(terminalHash),['https://tallermantenimiento.github.io/control-vehiculos/terminal_vehiculos.html?uid=usr_test']);
assert.deepEqual(backTest(terminalHash,{busy:true}),[]);
assert.deepEqual(backTest(terminalHash,{pending:true,confirmReturn:false}),[]);
assert.deepEqual(backTest(terminalHash,{pending:true}),['https://tallermantenimiento.github.io/control-vehiculos/terminal_vehiculos.html?uid=usr_test']);
assert.deepEqual(backTest('#uid=bad%2Fuid&incident=inc_test&mode=terminal'),[]);
assert.deepEqual(backTest('#uid=usr_test&incident=inc_test&mode=central'),['closed']);
console.log('PASS: terminal return routes directly to VEKTRA, rejects invalid user IDs, protects pending uploads and preserves Central return');


const uid7='r07_user',order7='r07_order',otherOrder7='r07_other',id7=crypto.randomUUID(),pending7=crypto.randomUUID(),other7=crypto.randomUUID();
const h7=makeHandler({verify:async()=>true}),url7='/api/incidents/'+uid7+'/'+order7;
const call7=(method,url,headers={},body)=>h7(new Request('https://worker.test'+url,{method,headers,...(body?{body}:{})}),env);
const uploadHeaders={'X-Vektra-Upload':'1'},centralHeaders={Authorization:'Bearer '+central,Origin:'https://worker.test'};
for(const [url,key] of [[url7,id7],[url7,pending7],['/api/incidents/'+uid7+'/'+otherOrder7,other7]])assert.equal((await call7('POST',url+'/'+key,uploadHeaders,meta)).status,201);
assert.equal((await call7('PUT',url7+'/'+id7+'/0',uploadHeaders,bytes)).status,200);
assert.equal((await call7('PATCH',url7+'/'+id7,uploadHeaders)).status,200);
assert.deepEqual(await (await call7('GET',url7+'?delete_check=1',centralHeaders)).json(),{active:1,pending:1});
assert.equal((await call7('DELETE',url7,{})).status,401);
assert.equal((await call7('DELETE',url7,{Authorization:'Bearer '+central,Origin:'https://bad.test'})).status,403);
assert.equal((await call7('DELETE',url7,centralHeaders)).status,200);
assert.equal(sql.prepare('SELECT count(*) n FROM vk_r01_files WHERE order_id=?').get(order7).n,0);
assert.equal(sql.prepare('SELECT count(*) n FROM vk_r01_chunks WHERE media_id=?').get(id7).n,0);
assert.equal(sql.prepare('SELECT count(*) n FROM vk_r01_files WHERE order_id=?').get(otherOrder7).n,1);
assert.deepEqual(await (await call7('GET',url7+'?delete_check=1',centralHeaders)).json(),{active:0,pending:0});
assert.equal((await call7('POST',url7+'/'+crypto.randomUUID(),uploadHeaders,meta)).status,409);
assert.equal((await call7('DELETE',url7,centralHeaders)).status,200);
console.log('PASS: authenticated incident deletion including pending uploads, isolation, cross-origin rejection and late-upload guard');
