const vm=require('vm'),fs=require('fs'),assert=require('assert/strict');
(async()=>{let errors=[],dialogs=[];
 const seed={vehiculos:{v1:{id:'v1',modelo:'Furgoneta A',estado:'disponible',activo:true},v2:{id:'v2',modelo:'Furgoneta B',estado:'disponible',activo:true}},usuarios:{u1:{id:'u1',nombre:'SKLUM',tipo:'habitual',activo:true,accesoApp:true},u2:{id:'u2',nombre:'CREATE',tipo:'ocasional',activo:true}},reservas:{},movimientos:{},incidencias:{},configuracion:{main:{empresa:'TEST'}}};
 const stub=`const fake=${JSON.stringify(seed)};const clone=x=>JSON.parse(JSON.stringify(x));function snap(c,k){let x=fake[c][k];return {id:k,exists:!!x,data:()=>clone(x)}} function ref(c,k){return {c,k,get:async()=>snap(c,k),onSnapshot:f=>f(snap(c,k))}} function coll(c,field,val){let get=()=>({docs:Object.keys(fake[c]).filter(k=>!field||fake[c][k][field]===val).map(k=>snap(c,k))});return {doc:k=>ref(c,k),get:async()=>get(),onSnapshot:f=>f(get()),where:(f,_,v)=>coll(c,f,v)}} const firebaseConfig={};const firebase={initializeApp(){},firestore(){return {settings(){},collection:coll,runTransaction:async f=>{let ops=[];await f({get:async r=>snap(r.c,r.k),set:(r,x)=>ops.push(()=>fake[r.c][r.k]=clone(x)),delete:r=>ops.push(()=>delete fake[r.c][r.k]),update:(r,x)=>ops.push(()=>Object.assign(fake[r.c][r.k],clone(x)))});ops.forEach(f=>f())}}}};`;

function makeVM(file,search=''){
 const elements=new Map();const makeEl=()=>{let obj={value:'',classList:{add(){},remove(){},contains(){return true}},style:{},querySelector(){return makeEl()},addEventListener(){},focus(){},click(){},textContent:''};Object.defineProperty(obj,'innerHTML',{set(html){this._html=html;for(let m of html.matchAll(/<(?:input|select|textarea|div)[^>]*\bid="([^"]+)"[^>]*>/g)){let el=makeEl();let v=m[0].match(/\bvalue="([^"]*)"/);if(v)el.value=v[1];elements.set('#'+m[1],el)}},get(){return this._html||''}});return obj};
 const document={body:makeEl(),querySelector(s){if(!elements.has(s))elements.set(s,makeEl());return elements.get(s)},querySelectorAll(){return []},getElementById(s){return this.querySelector('#'+s)},addEventListener(){},createElement:makeEl};
 const c=vm.createContext({document,console,URLSearchParams,location:{search},setTimeout(){},setInterval(){},alert:m=>dialogs.push(m),confirm:m=>{dialogs.push(m);return true},prompt:m=>{dialogs.push(m);return 'Cambio de planificación'},window:null});
 c.window=c;let html=fs.readFileSync(file,'utf8');let scripts=[...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)];let main=scripts.find(x=>x[1].includes("const empty="))[1];vm.runInContext(stub+'\n'+main,c);
 return {evaluate:(fn,arg)=>vm.runInContext('('+fn.toString()+')('+JSON.stringify(arg)+')',c)};
}
const page=makeVM('index.html');const evalx=(fn,arg)=>page.evaluate(fn,arg);
 await evalx(()=>{openReserva('v1');let d=new Date();d.setDate(d.getDate()+1);$('#r_fecha').value=isoDateFromObj(d);$('#r_hora').value='07:00';d.setDate(d.getDate()+3);$('#r_hasta').value=isoDateFromObj(d);$('#r_hora_hasta').value='19:00';$('#r_user').value='u1'});
 await evalx(()=>saveReserva());assert.equal(await evalx(()=>DB.reservas.length),1);
 let rid=await evalx(()=>DB.reservas[0].id);
 assert.equal(await evalx(()=>DB.reservas[0].historial[0].accion),'Creación');
 assert.equal(await evalx(()=>{let d=new Date();d.setDate(d.getDate()+2);return reservasByDate(isoDateFromObj(d)).length}),1);
 assert.equal(await evalx(()=>estadoVisible(DB.vehiculos[0])),'disponible');
 await evalx(()=>{let r=DB.reservas[0];openReserva('v1','',r.fecha);$('#r_hora').value='08:00';$('#r_hora_hasta').value='10:00';$('#r_user').value='u1'});
 await evalx(()=>saveReserva());assert.equal(await evalx(()=>DB.reservas.length),1);assert(dialogs.some(x=>x.includes('Solapa')));
 await evalx(rid=>{openReserva('v1',rid);let d=new Date($('#r_hasta').value+'T00:00');d.setDate(d.getDate()+2);$('#r_hasta').value=isoDateFromObj(d)},rid);
 await evalx(rid=>saveReserva(rid),rid);assert.equal(await evalx(()=>DB.reservas[0].historial.length),2);
 await evalx(rid=>cancelReserva(rid),rid);assert.equal(await evalx(()=>DB.reservas[0].estado),'cancelada');
 // Add old-style reservation at 00:01, prior start, end tomorrow; all test data only.
 await evalx(async()=>{let r={id:'retro',vehiculoId:'v1',vehiculoNombre:'Furgoneta A',personaId:'u1',personaNombre:'SKLUM',fecha:todayISODate(),horaRecogida:'00:01',estado:'reservada'};DB.reservas.push(r);tocarVehiculo('v1');await save()});
 assert.equal(await evalx(()=>estadoVisible(DB.vehiculos[0])),'reservado');assert.equal(await evalx(()=>DB.vehiculos.filter(v=>estadoVisible(v)==='disponible').length),1);
 await evalx(()=>{openServicioPasado('v1','retro');$('#sp_user').value='u2';let d=new Date(Date.now()-7200000);$('#sp_ini').value=aLocal(d);$('#sp_fin').value=aLocal(new Date(Date.now()-3600000));$('#sp_motivo').value='Omitido al salir'});
 await evalx(()=>guardarServicioPasado('v1','retro'));assert.equal(await evalx(()=>DB.movimientos.length),2);assert.equal(await evalx(()=>DB.reservas.find(r=>r.id==='retro').estado),'completada');assert.equal(await evalx(()=>DB.reservas.find(r=>r.id==='retro').personaNombre),'SKLUM');assert.equal(await evalx(()=>estadoVisible(DB.vehiculos[0])),'disponible');assert.equal(await evalx(()=>allServiceRows('v1').length),1);
 await evalx(()=>{openCorregirServicio(DB.movimientos.map(m=>m.id).join(','));$('#corr_motivo').value='Ajuste de reloj'});await evalx(()=>guardarCorreccion(DB.movimientos[0].id,DB.movimientos[1].id));assert.equal(await evalx(()=>DB.movimientos[0].correcciones.length),1);
 // other terminal writes new unrelated document, Central save must not delete it
 await evalx(async()=>{fake.movimientos.external={id:'external',vehiculoId:'v2',tipo:'recogida',fecha:nowISO()};DB.config.empresa='TEST 2';await save()});assert(await evalx(()=>!!fake.movimientos.external));
 // stale write fails safely
 await evalx(async()=>{fake.vehiculos.v2.estado='reparacion';DB.vehiculos.find(v=>v.id==='v2').estado='no_disponible';await save()});assert.equal(await evalx(()=>DB.vehiculos.find(v=>v.id==='v2').estado),'reparacion');
 assert.deepEqual(errors,[]);console.log('CENTRAL OK: creación intervalo, calendario, solapamiento, modificación, cancelación, contador, usuario alternativo, servicio retroactivo, corrección, concurrencia',dialogs);
 const mobile=makeVM('terminal_vehiculos.html','?uid=u1');
 await mobile.evaluate(()=>{let d=new Date();d.setDate(d.getDate()-1);let fmt=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');let r={id:'mres',vehiculoId:'v1',fecha:fmt(d),horaRecogida:'00:01',fechaHasta:todayISODate(),horaHasta:'23:59',personaId:'u1',personaNombre:'SKLUM',estado:'reservada'};fake.reservas.mres=r;DB.reservas.push(clone(r));protocolAccepted.recogida.v1=true;render()});
 await mobile.evaluate(()=>{window.VektraMedia={ready:true,stage:async()=>{throw Error('Sin conexión')}};incidentDraft('recogida','v1').files=[{name:'prueba.jpg'}]});
 await mobile.evaluate(()=>recoger('v1'));assert.equal(await mobile.evaluate(()=>fake.vehiculos.v1.estado),'disponible');assert.equal(await mobile.evaluate(()=>Object.keys(fake.incidencias).length),0);
 await mobile.evaluate(()=>{window.VektraMedia.stage=async()=>[{id:'test-media-1234567',type:'image/jpeg',size:10}]});
 await mobile.evaluate(()=>recoger('v1'));assert.equal(await mobile.evaluate(()=>Object.values(fake.incidencias)[0].media.length),1);assert.equal(await mobile.evaluate(()=>Object.values(fake.incidencias)[0].origen),'previa_asignacion');assert.equal(await mobile.evaluate(()=>incidentDraft('recogida','v1').files.length),0);assert.equal(await mobile.evaluate(()=>fake.vehiculos.v1.reservaActualId),'mres');
 await mobile.evaluate(()=>{DB.vehiculos=Object.values(fake.vehiculos).map(clone);DB.movimientos=Object.values(fake.movimientos).map(clone);DB.reservas=Object.values(fake.reservas).map(clone);protocolAccepted.devolucion.v1=true;render()});
 await mobile.evaluate(()=>{incidentDraft('devolucion','v1').files=[{name:'prueba.mp4'}];window.VektraMedia.stage=async()=>[{id:'test-video-1234567',type:'video/mp4',size:10}]});
 await mobile.evaluate(()=>devolver('v1'));assert.equal(await mobile.evaluate(()=>Object.values(fake.incidencias).filter(i=>i.origen==='devolucion').length),1);assert.equal(await mobile.evaluate(()=>fake.reservas.mres.estado),'completada');assert.equal(await mobile.evaluate(()=>fake.vehiculos.v1.estado),'disponible');assert.equal(await mobile.evaluate(()=>fake.reservas.mres.historial.length),2);assert.deepEqual(errors,[]);console.log('MÓVIL ADJUNTOS OK: reserva de varios días, recogida, devolución y auditoría');

})().catch(e=>{console.error(e);process.exit(1)});