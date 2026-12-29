import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {Script} from 'node:vm';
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
const env={MEDIA,MEDIA_KEYS_JSON:JSON.stringify({[await hash(terminal)]:{role:'terminal',sector:uid,actor:'device 1'},[await hash(central)]:{role:'central',actor:'Central'},[await hash(other)]:{role:'terminal',sector:'other',actor:'Other'}})};
const handler=makeHandler({verify:async(e,u,i)=>{assert.equal(u,uid);assert.equal(i,incident);return true;}});
const id=crypto.randomUUID(),path='/api/incidents/'+uid+'/'+incident, dest=path+'/'+id, bytes=new Uint8Array([255,216,255,1,2,3]);
async function req(method,url,token,body){return handler(new Request('https://worker.test'+url,{method,headers:token?{Authorization:'Bearer '+token}:{},...(body?{body}: {})}),env)}
assert.equal((await req('GET',path,terminal)).status,403);
assert.equal((await req('GET',path,null)).status,401);
assert.equal((await req('POST',dest,other,JSON.stringify({name:'a.jpg',mime:'image/jpeg',bytes:6}))).status,403);
const meta=JSON.stringify({name:'a.jpg',mime:'image/jpeg',bytes:6});
assert.equal((await req('POST',dest,terminal,meta)).status,201);
assert.equal((await req('POST',dest,terminal,meta)).status,200);
assert.equal((await req('PUT',dest+'/0',terminal,bytes)).status,200);
assert.equal((await req('PUT',dest+'/0',terminal,bytes)).status,200);
assert.equal((await req('PATCH',dest,terminal)).status,200);
assert.equal((await req('PATCH',dest,terminal)).status,200);
let r=await req('GET',path,central);assert.equal((await r.json()).files.length,1);
r=await req('GET',dest+'/0',central);assert.deepEqual(new Uint8Array(await r.arrayBuffer()),bytes);
assert.equal((await req('DELETE',dest,terminal)).status,403);
assert.equal((await req('DELETE',dest,central)).status,200);
r=await req('GET',path,central);assert((await r.json()).files[0].deleted_at);
assert.equal(sql.prepare('SELECT count(*) n FROM vk_r01_chunks').get().n,0);
const verification=makeIncidentVerifier(async url=>{const u=new URL(url),name=u.pathname.slice(4);return Response.json({name,fields:name.includes('/incidencias/')?{usuarioId:{stringValue:uid},multimediaPrevista:{booleanValue:true},origen:{stringValue:'devolucion'}}:{tipo:{stringValue:'habitual'},activo:{booleanValue:true},accesoApp:{booleanValue:true}}});});
assert(await verification({FIRESTORE_READ_MODE:'existing-client-rules'},uid,incident)); await assert.rejects(verification({FIRESTORE_READ_MODE:'existing-client-rules'},'wrong',incident));await assert.rejects(verification({},uid,incident));
console.log('PASS: all scripts parse, SQL schema, authentication separation, retry-safe chunks/finalization, central read/delete audit, incident owner validation');
