'use strict';

const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const workspace = fs.mkdtempSync(path.join(os.tmpdir(),'beanhouse-source-roots-'));
const bootstrapRoot = path.join(workspace,'bootstrap');
const secondRoot = path.join(workspace,'second');
const thirdRoot = path.join(workspace,'third');
const overrideRoot = path.join(workspace,'override');
const unreadableRoot = path.join(workspace,'unreadable');
const registryFile = path.join(workspace,'config','source-roots.json');
const diagnosticsDir = path.join(workspace,'diagnostics');
const preparedDir = path.join(workspace,'prepared');
const port = 18803;
const token = 'source-roots-test-token';
for(const directory of [bootstrapRoot,secondRoot,thirdRoot,overrideRoot,unreadableRoot])fs.mkdirSync(directory,{recursive:true});
fs.writeFileSync(path.join(bootstrapRoot,'bootstrap.mp4'),'bootstrap');
fs.writeFileSync(path.join(secondRoot,'stable.mkv'),Buffer.alloc(4*1024*1024,7));
fs.writeFileSync(path.join(secondRoot,'empty.vtt'),'');
fs.writeFileSync(path.join(thirdRoot,'restart.mp4'),'restart');
fs.writeFileSync(path.join(overrideRoot,'override.mp4'),'override');

let child;
function startServer(mediaRoots=bootstrapRoot){
  // Non-secret settings retain the legacy alias for migration coverage. The
  // public release token is intentionally accepted only under its canonical
  // BEANHOUSE_SOURCE_TOKEN name.
  child=spawn(process.execPath,[path.join(__dirname,'..','server.js')],{env:{...process.env,BEAMTV_HOST:'127.0.0.1',BEAMTV_PORT:String(port),BEANHOUSE_SOURCE_TOKEN:token,BEAMTV_MEDIA_ROOTS:mediaRoots,BEAMTV_SOURCE_REGISTRY_FILE:registryFile,BEAMTV_DIAGNOSTICS_DIR:diagnosticsDir,BEAMTV_PREPARE_DIR:preparedDir,BEAMTV_PREPARE_MIN_FREE_BYTES:'0',BEAMTV_AVAILABILITY_TTL_MS:'0'},stdio:['ignore','pipe','pipe']});
  let output='';child.stdout.on('data',chunk=>{output+=chunk;});child.stderr.on('data',chunk=>{output+=chunk;});
  return new Promise((resolve,reject)=>{const timeout=setTimeout(()=>reject(new Error('Server start timeout: '+output)),6000);child.stdout.on('data',chunk=>{if(/server_ready/.test(String(chunk))){clearTimeout(timeout);resolve();}});child.once('exit',code=>{clearTimeout(timeout);reject(new Error(`Server exited early (${code}): ${output}`));});});
}
function stopServer(){return new Promise(resolve=>{if(!child||child.exitCode!=null){resolve();return;}const timer=setTimeout(()=>{child.kill('SIGKILL');},5000);child.once('exit',()=>{clearTimeout(timer);resolve();});child.kill('SIGTERM');});}
async function api(route,options={}){
  const response=await fetch(`http://127.0.0.1:${port}${route}`,options),text=await response.text();let body={};try{body=text?JSON.parse(text):{};}catch{}
  return{status:response.status,body,text};
}
function beginPausedMedia(source){
  return new Promise((resolve,reject)=>{const request=http.get(`http://127.0.0.1:${port}/media?token=${token}&source=${encodeURIComponent(source)}&path=stable.mkv`,response=>{response.pause();resolve(response);});request.on('error',reject);});
}
function finishMedia(response){return new Promise((resolve,reject)=>{let bytes=0;response.on('data',chunk=>{bytes+=chunk.length;});response.on('end',()=>resolve(bytes));response.on('error',reject);response.resume();});}

async function run(){
  await startServer();
  let result=await api('/api/source-roots');
  assert.strictEqual(result.status,200);
  assert.deepStrictEqual(result.body.sources.map(source=>source.id),['0'],'first environment bootstrap retains legacy numeric ID');

  result=await api('/api/source-roots/validate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({path:path.join(workspace,'missing')})});
  assert.strictEqual(result.status,422);
  assert.strictEqual(result.body.error.code,'SOURCE_PATH_UNREADABLE');
  const ordinaryFile=path.join(workspace,'not-a-folder');fs.writeFileSync(ordinaryFile,'file');
  result=await api('/api/source-roots/validate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({path:ordinaryFile})});
  assert.strictEqual(result.status,422);
  assert.strictEqual(result.body.error.code,'SOURCE_PATH_NOT_DIRECTORY');
  if(typeof process.getuid!=='function'||process.getuid()!==0){
    fs.chmodSync(unreadableRoot,0o000);
    result=await api('/api/source-roots/validate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({path:unreadableRoot})});
    assert.strictEqual(result.status,422);
    fs.chmodSync(unreadableRoot,0o700);
  }

  result=await api('/api/source-roots',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({path:secondRoot,name:'Second shelf'})});
  assert.strictEqual(result.status,201);
  const removedId=result.body.source.id;
  assert.match(removedId,/^src-/);

  result=await api(`/api/source-roots/${encodeURIComponent(removedId)}`,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:'Renamed shelf'})});
  assert.strictEqual(result.status,200);
  assert.strictEqual(result.body.source.name,'Renamed shelf');
  result=await api(`/api/browse?token=${token}&source=${encodeURIComponent(removedId)}&path=`);
  assert.strictEqual(result.status,200);
  assert.ok(result.body.entries.some(entry=>entry.name==='stable.mkv'),'catalog resolves a non-numeric stable source ID');
  const unreadableNested=path.join(secondRoot,'unreadable-nested');fs.mkdirSync(unreadableNested);if(typeof process.getuid==='function'&&process.getuid()!==0)fs.chmodSync(unreadableNested,0o000);
  result=await api(`/api/source-roots/${encodeURIComponent(removedId)}/rescan`,{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
  assert.strictEqual(result.status,200);
  assert.strictEqual(result.body.lastScan.files,1);
  if(typeof process.getuid==='function'&&process.getuid()!==0){assert.strictEqual(result.body.lastScan.status,'partial');assert.strictEqual(result.body.lastScan.unreadableDirectories,1,'nested unreadable folders are skipped without aborting the whole rescan');fs.chmodSync(unreadableNested,0o700);}
  result=await api(`/subtitle?token=${token}&source=${encodeURIComponent(removedId)}&path=empty.vtt`);
  assert.strictEqual(result.status,200,'zero-byte subtitle files complete normally');
  assert.strictEqual(result.text,'');

  const activeResponse=await beginPausedMedia(removedId);
  assert.strictEqual(activeResponse.statusCode,200);
  result=await api(`/api/source-roots/${encodeURIComponent(removedId)}`,{method:'DELETE'});
  assert.strictEqual(result.status,200);
  assert.strictEqual(await finishMedia(activeResponse),4*1024*1024,'a stream that already captured the source remains valid during removal');
  result=await api(`/api/browse?token=${token}&source=${encodeURIComponent(removedId)}&path=`);
  assert.strictEqual(result.status,404,'new requests stop resolving a removed source');

  result=await api('/api/source-roots',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({path:thirdRoot,name:'Restart shelf'})});
  assert.strictEqual(result.status,201);
  const persistentId=result.body.source.id;
  assert.notStrictEqual(persistentId,removedId,'removed source IDs are never reused');
  await stopServer();

  await startServer();
  result=await api('/api/source-roots?includeRemoved=true');
  assert.strictEqual(result.status,200);
  const removed=result.body.sources.find(source=>source.id===removedId);
  assert.ok(removed&&!removed.available&&removed.removedAt,'removal persists as a tombstone across restart');
  const persistent=result.body.sources.find(source=>source.id===persistentId);
  assert.ok(persistent&&persistent.available&&persistent.name==='Restart shelf','added source and stable ID persist across restart');
  result=await api(`/api/browse?token=${token}&source=${encodeURIComponent(persistentId)}&path=`);
  assert.strictEqual(result.status,200);
  assert.ok(result.body.entries.some(entry=>entry.name==='restart.mp4'));
  fs.renameSync(thirdRoot,thirdRoot+'-offline');
  result=await api('/api/source-roots');
  const unavailable=result.body.sources.find(source=>source.id===persistentId);
  assert.ok(unavailable&&!unavailable.available&&unavailable.status==='missing_or_unreadable','a moved folder is reported unavailable at request time');
  result=await api(`/api/devices?token=${token}`);
  assert.ok(result.body[0].status.includes('shared folder')&&typeof result.body[0].available==='boolean','device readiness reports available versus configured folders');
  fs.renameSync(thirdRoot+'-offline',thirdRoot);
  result=await api(`/api/source-roots/${encodeURIComponent(persistentId)}`,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:'Recovery shelf'})});
  assert.strictEqual(result.status,200,'a valid previous snapshot is created before the registry changes');
  const registry=JSON.parse(fs.readFileSync(registryFile,'utf8'));
  assert.strictEqual(registry.version,1);
  assert.strictEqual(registry.sources.filter(source=>source.id===removedId).length,1);
  assert.deepStrictEqual(fs.readdirSync(path.dirname(registryFile)).filter(name=>name.endsWith('.tmp')),[],'atomic registry writes leave no temporary files');
  await stopServer();

  const semanticallyCorrupt=JSON.parse(fs.readFileSync(registryFile,'utf8'));semanticallyCorrupt.sources.find(source=>source.id===persistentId).lastScan={status:'ready',files:-1,directories:'many',truncated:false,scannedAt:'never'};fs.writeFileSync(registryFile,JSON.stringify(semanticallyCorrupt));
  await startServer();
  result=await api('/api/source-roots');
  assert.ok(result.body.sources.some(source=>source.id===persistentId),'semantically invalid scan metadata recovers from the prior valid registry');
  await stopServer();

  fs.writeFileSync(registryFile,JSON.stringify({version:1,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),sources:[{id:'bad',name:'Bad root',path:'',realPath:'',createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()}]}));
  await startServer();
  result=await api('/api/source-roots');
  assert.ok(result.body.sources.some(source=>source.id===persistentId),'blank corrupt registry paths recover instead of resolving to the server working directory');
  await stopServer();

  fs.writeFileSync(registryFile,'{"version":1,"sources":');
  await startServer();
  result=await api('/api/source-roots');
  assert.ok(result.body.sources.some(source=>source.id===persistentId),'malformed primary recovers from the valid previous registry');
  assert.ok(fs.readdirSync(path.dirname(registryFile)).some(name=>name.startsWith('source-roots.json.corrupt-')),'corrupt primary is retained for diagnosis');
  await stopServer();
  fs.rmSync(registryFile);
  await startServer();
  result=await api('/api/source-roots');
  assert.ok(result.body.sources.some(source=>source.id===persistentId),'a missing primary also recovers from the valid previous registry');
  await stopServer();

  await startServer(overrideRoot);
  result=await api('/api/source-roots?includeRemoved=true');
  const overriddenBootstrap=result.body.sources.find(source=>source.id==='0');
  assert.ok(overriddenBootstrap&&!overriddenBootstrap.available,'an explicit environment change overrides its prior bootstrapped root');
  const overrideSource=result.body.sources.find(source=>source.available&&source.path===overrideRoot);
  assert.ok(overrideSource&&overrideSource.id!=='0');
  const overrideId=overrideSource.id;
  await stopServer();
  await startServer(overrideRoot);
  result=await api('/api/source-roots');
  assert.ok(result.body.sources.some(source=>source.id===overrideId),'environment override receives a stable persisted ID');
  console.log('Source-root registry checks passed: validation, stable IDs, runtime readiness, backup recovery, env override, rename, rescan, active streams, removal tombstones, restart persistence');
}

run().catch(error=>{console.error(error.stack||error);process.exitCode=1;}).finally(async()=>{await stopServer();try{fs.chmodSync(unreadableRoot,0o700);}catch{}fs.rmSync(workspace,{recursive:true,force:true});});
