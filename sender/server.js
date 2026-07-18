'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const net = require('net');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { WebSocketServer, WebSocket } = require('ws');
const { classifyProbe } = require('./media-compatibility');
const { PreparationManager } = require('./media-prepare');
const { ImageVideoPreparationManager, ID_PATTERN: imageVideoIdPattern } = require('./image-video-prepare');
const { BoundedWorkQueue, GenerationGate } = require('./work-queue');
const { DEFAULT_MAX_BYTES: maxSubtitleBytes, validateSrt } = require('./subtitle-format');
const imagePolicy = require('./image-policy');
const SourceCatalogView = require('./source-catalog-view');
const StructuredLog = require('./public/structured-log');
const { brandEnv } = require('./env');
const { createDiscoveryResponder, SERVICE_TYPE: discoveryServiceType } = require('./discovery');
const { reconcilePhoneCatalogRoute } = require('./phone-source-route');
const packageVersion = require('./package.json').version;

const host = brandEnv('HOST') || '0.0.0.0';
const port = Number(brandEnv('PORT') || 8787);
const publicRoot = path.join(__dirname, 'public');
const peers = new Map();
const sourceDevices = new Map();
const sourceOwners = new Map();
// Offline phone registrations were immortal (sender-protocol 3.6): every
// historical per-install UUID accumulated in /api/devices and the WS
// source-request fan-out until restart. Track when a device went offline so
// stale entries can be TTL-pruned and de-duplicated per name.
const sourceOfflineAt = new Map();
const sourceDeviceTtlMs = 24 * 60 * 60 * 1000;
function sourceDeviceRoster() {
  const online=[],newestOffline=new Map();
  for(const source of sourceDevices.values()){
    if(source.online!==false){online.push(source);continue;}
    const name=String(source.name||''),at=sourceOfflineAt.get(String(source.id))||0,existing=newestOffline.get(name);
    if(!existing||at>existing.at)newestOffline.set(name,{source,at});
  }
  return online.concat(Array.from(newestOffline.values()).map(item=>item.source));
}
function pruneOfflineSourceDevices(now=Date.now()) {
  for(const [id,at] of sourceOfflineAt){
    if(now-at<=sourceDeviceTtlMs)continue;
    sourceOfflineAt.delete(id);
    const source=sourceDevices.get(id);
    if(source&&source.online===false){sourceDevices.delete(id);sourceOwners.delete(id);}
  }
}
setInterval(pruneOfflineSourceDevices,60*60*1000).unref();
const probeCache = new Map();
const probePending = new Map();
const hashCache = new Map();
const hashPending = new Map();
const thumbnailCache = new Map();
const thumbnailPending = new Map();
const imageMetaCache = new Map();
const imageFitCache = new Map();
const imageFitPending = new Map();
const subtitleValidationCache = new Map();
const directoryCatalogCache = new Map();
const searchCatalogCache = new Map();
const catalogMetadataCache = new Map();
const mediaCacheGate = new GenerationGate();
const catalogSnapshotTtlMs = boundedInteger(brandEnv('CATALOG_SNAPSHOT_TTL_MS'),10000,1000,60000);
const catalogSnapshotLimit = boundedInteger(brandEnv('CATALOG_SNAPSHOT_LIMIT'),32,4,256);
const diagnosticsDir = brandEnv('DIAGNOSTICS_DIR') || path.join(__dirname,'diagnostics');
fs.mkdirSync(diagnosticsDir,{recursive:true});
const diagnosticsName = /^[a-zA-Z0-9._-]+$/.test(brandEnv('DIAGNOSTICS_NAME')||'') ? brandEnv('DIAGNOSTICS_NAME') : 'beanhouse-combined.jsonl';
const diagnosticsFile = path.join(diagnosticsDir,diagnosticsName);
const diagnosticsPrevious = diagnosticsFile+'.previous';
const diagnosticsMaxBytes = boundedInteger(brandEnv('DIAGNOSTICS_MAX_BYTES'),16*1024*1024,1024*1024,256*1024*1024);
const navigationAuditOwner=String(process.env.BEANHOUSE_AUDIT_OWNER||'').slice(0,128);
function safeCorrelation(value) { return StructuredLog.correlationRef(value); }
function safeUrl(value) { return StructuredLog.safeUrl(value); }
function safeLogValue(value,key='') { return StructuredLog.sanitize(value,key); }
function validCollectedEvent(value) { return !!value&&typeof value==='object'&&!Array.isArray(value)&&typeof value.event==='string'&&value.event.trim().length>0; }
// Async batched diagnostics sink: one append stream, in-memory byte counter for
// rotation, short flush timer. Per-event existsSync/statSync/appendFileSync used
// to run on the same event loop that streams /media to the TV (perf audit 3.1).
const diagnosticsFlushMs = boundedInteger(brandEnv('DIAGNOSTICS_FLUSH_MS'),40,10,1000);
let diagnosticsStream=null,diagnosticsStreamIno=null,diagnosticsBytes=0;
let diagnosticsBuffer=[],diagnosticsBufferBytes=0,diagnosticsFlushTimer=null;
function diagnosticsWriteError(error) { console.error(JSON.stringify({timestamp:new Date().toISOString(),severity:'ERROR',component:'logger',route:'diagnostics',operation:'write',event:'write_failed',details:{},error:safeLogValue(error)})); }
function openDiagnosticsStream() {
  const stat=fs.existsSync(diagnosticsFile)?fs.statSync(diagnosticsFile):null;
  if(stat&&!stat.isFile())throw Object.assign(new Error('Diagnostics path is not a regular file'),{code:'EISDIR'});
  diagnosticsBytes=stat?stat.size:0;
  diagnosticsStream=fs.createWriteStream(diagnosticsFile,{flags:'a'});
  diagnosticsStream.on('error',error=>{diagnosticsWriteError(error);try{diagnosticsStream.destroy();}catch{}diagnosticsStream=null;});
  diagnosticsStreamIno=fs.existsSync(diagnosticsFile)?fs.statSync(diagnosticsFile).ino:null;
}
function rotateDiagnostics() {
  if(diagnosticsStream){try{diagnosticsStream.end();}catch{}diagnosticsStream=null;}
  if(fs.existsSync(diagnosticsPrevious))fs.unlinkSync(diagnosticsPrevious);
  if(fs.existsSync(diagnosticsFile))fs.renameSync(diagnosticsFile,diagnosticsPrevious);
  openDiagnosticsStream();
}
function flushDiagnostics() {
  if(diagnosticsFlushTimer){clearTimeout(diagnosticsFlushTimer);diagnosticsFlushTimer=null;}
  if(!diagnosticsBuffer.length)return true;
  const block=diagnosticsBuffer.join('\n')+'\n',bytes=Buffer.byteLength(block);
  diagnosticsBuffer=[];diagnosticsBufferBytes=0;
  try{
    if(!diagnosticsStream)openDiagnosticsStream();
    if(diagnosticsBytes&&diagnosticsBytes+bytes>diagnosticsMaxBytes)rotateDiagnostics();
    diagnosticsStream.write(block);
    diagnosticsBytes+=bytes;
    return true;
  }catch(error){
    // Last-resort synchronous path so log evidence survives a broken stream.
    try{fs.appendFileSync(diagnosticsFile,block);diagnosticsBytes+=bytes;return true;}
    catch(fallbackError){diagnosticsWriteError(fallbackError);return false;}
  }
}
function closeDiagnostics() {
  return new Promise(resolve=>{
    flushDiagnostics();
    if(!diagnosticsStream){resolve();return;}
    const stream=diagnosticsStream;diagnosticsStream=null;
    try{stream.end(()=>resolve());}catch{resolve();}
  });
}
process.on('exit',()=>{try{if(diagnosticsBuffer.length)fs.appendFileSync(diagnosticsFile,diagnosticsBuffer.join('\n')+'\n');}catch{}});
function appendDiagnosticBlock(lines) {
  if(!lines.length)return true;
  for(const line of lines){diagnosticsBuffer.push(line);diagnosticsBufferBytes+=Buffer.byteLength(line)+1;}
  if(diagnosticsBufferBytes>=1024*1024)return flushDiagnostics();
  if(!diagnosticsFlushTimer){diagnosticsFlushTimer=setTimeout(flushDiagnostics,diagnosticsFlushMs);if(diagnosticsFlushTimer.unref)diagnosticsFlushTimer.unref();}
  return true;
}
// Durable variant for the /api/logs collector: the 507 contract requires a
// truthful persistence answer, so this reopens a displaced/blocked target and
// flushes before acknowledging the batch.
async function appendDiagnosticBlockDurable(lines) {
  if(!lines.length)return true;
  try{
    let stat=null;
    try{stat=await fs.promises.stat(diagnosticsFile);}catch(error){if(error.code!=='ENOENT')throw error;}
    if(stat&&!stat.isFile())throw Object.assign(new Error('Diagnostics path is not a regular file'),{code:'EISDIR'});
    if(!diagnosticsStream||!stat||stat.ino!==diagnosticsStreamIno){
      if(diagnosticsStream){try{diagnosticsStream.end();}catch{}diagnosticsStream=null;}
      openDiagnosticsStream();
    }
    appendDiagnosticBlock(lines);
    return flushDiagnostics();
  }catch(error){diagnosticsWriteError(error);return false;}
}
function appendDiagnosticLine(line) { return appendDiagnosticBlock([line]); }
// High-frequency INFO events (per-callback transfer progress, 1 Hz prepare
// status polls) are sampled: first occurrence, then at most one per interval.
const logSampleTimes=new Map();
function shouldLogSampled(key,intervalMs=5000) {
  const now=Date.now(),last=logSampleTimes.get(key);
  if(last!=null&&now-last<intervalMs)return false;
  logSampleTimes.set(key,now);
  if(logSampleTimes.size>1024){const cutoff=now-60000;for(const [entry,time] of logSampleTimes){if(time<cutoff)logSampleTimes.delete(entry);if(logSampleTimes.size<=512)break;}}
  return true;
}
const serverLogger=StructuredLog.createLogger({dedupMs:100,rateMax:200,maxEntries:512,sink:item=>{
  const legacyDetails=item.details||{},legacy={...legacyDetails,...item,time:item.timestamp,level:item.severity,pid:process.pid};
  if(item.request_id)legacy.requestId=item.request_id;
  const line=JSON.stringify(legacy);console.log(line);appendDiagnosticLine(line);
}});
function eventLog(level,component,event,details={}) { return serverLogger.log({level,component,event,route:details.path||component,operation:details.operation||event,requestId:details.requestId,correlationId:details.transferId||details.connectionId||details.preparationId,correlation_ref:details.transferRef||details.roomRef,details,error:details.error}); }
// DEBUG-gated exhaustive logging (debug-logging-gated): high-frequency relay
// decisions log only when BEANHOUSE_DEBUG (or legacy BEAMTV_DEBUG / LOG_LEVEL
// alias) is switched on, so a release install stays quiet at INFO and above.
const debugLoggingEnabled=['1','true','on','yes','debug'].includes(String(brandEnv('DEBUG')||brandEnv('LOG_LEVEL')||'').toLowerCase());
function debugLog(component,event,details={}) { if(!debugLoggingEnabled)return null; return eventLog('DEBUG',component,event,details); }
function requestContext(req,parsed) { return {requestId:String(req.headers['x-beam-request-id']||crypto.randomUUID()).slice(0,128),started:process.hrtime.bigint(),method:req.method,path:parsed.pathname,remoteAddress:req.socket.remoteAddress}; }
function elapsedMs(context) { return Number(process.hrtime.bigint()-context.started)/1e6; }
function requestLog(context,event,details={}) { eventLog(details.status>=400?'WARN':'INFO','http',event,{requestId:context.requestId,method:context.method,path:context.path,remoteAddress:context.remoteAddress,durationMs:Number(elapsedMs(context).toFixed(2)),...details}); }
const videoExtensions = new Set(['.mp4', '.mkv', '.mov', '.m4v', '.webm', '.ts', '.m2ts']);
// Photo gallery foundation (IMAGE-VIEWING.md §5): the catalog indexes images
// alongside videos; entries are tagged type:'image' and carry EXIF metadata.
const mediaExtensions = new Set([...videoExtensions, ...imagePolicy.IMAGE_EXTENSIONS]);
function isImagePath(target) { return imagePolicy.isImageExtension(path.extname(String(target || '')).toLowerCase()); }
const subtitleExtensions = new Set(['.srt', '.vtt', '.smi', '.sami', '.ass', '.ssa']);
// Public releases never embed or infer a shared credential.  Refuse to start
// unless the owner injects an explicit token into the current environment.
// Deliberately do not accept the legacy BEAMTV_SOURCE_TOKEN alias here: a
// missing production secret must be visible rather than masked by stale state.
const sourceToken = String(process.env.BEANHOUSE_SOURCE_TOKEN || '').trim();
if (!sourceToken) {
  throw Object.assign(new Error('BEANHOUSE_SOURCE_TOKEN is required; refusing to start without an explicit source token.'), { code: 'SOURCE_TOKEN_REQUIRED' });
}
// Security ST-2: constant-time bearer-token compare. String !==/=== short-circuit
// on the first differing byte (a timing side-channel on the secret); timingSafeEqual
// is length-guarded (it throws on unequal lengths, so we bail early instead).
const sourceTokenBuffer = Buffer.from(sourceToken);
function tokenMatches(supplied) {
  const provided = Buffer.from(String(supplied == null ? '' : supplied));
  if (provided.length !== sourceTokenBuffer.length) return false;
  return crypto.timingSafeEqual(provided, sourceTokenBuffer);
}
const configDir = path.join(os.homedir(),'.config','beanhouse');
const legacyConfigDir = path.join(os.homedir(),'.config','beamtv');
// One-time migration from the pre-rename config dir: copy each known file to
// ~/.config/beanhouse when the new copy is missing, and leave the original in
// place so an older sender build can still start against it.
function migrateLegacyConfigFile(name) {
  const legacy=path.join(legacyConfigDir,name),target=path.join(configDir,name);
  try{
    if(fs.existsSync(target)||!fs.existsSync(legacy))return;
    fs.mkdirSync(configDir,{recursive:true});
    fs.copyFileSync(legacy,target,fs.constants.COPYFILE_EXCL);
    eventLog('INFO','sources','config_migrated_from_legacy_dir',{from:legacy,to:target});
  }catch(error){eventLog('WARN','sources','config_migration_failed',{from:legacy,to:target,error});}
}
if(!brandEnv('SOURCE_REGISTRY_FILE')){migrateLegacyConfigFile('source-roots.json');migrateLegacyConfigFile('source-roots.json.previous');}
const sourceRegistryFile = path.resolve(brandEnv('SOURCE_REGISTRY_FILE') || path.join(configDir,'source-roots.json'));
const sourceRegistryPrevious = sourceRegistryFile+'.previous';
const configuredMediaRoots = (brandEnv('MEDIA_ROOTS') || [path.join(os.homedir(),'Videos'),path.join(os.homedir(),'Downloads')].join(',')).split(',').map(value=>value.trim()).filter(Boolean);

function sourceError(message,code,httpStatus=400) { return Object.assign(new Error(message),{code,httpStatus}); }
function atomicWriteJson(file,value) {
  fs.mkdirSync(path.dirname(file),{recursive:true});
  const temporary=path.join(path.dirname(file),`.${path.basename(file)}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`);
  const descriptor=fs.openSync(temporary,'wx',0o600);
  try{fs.writeFileSync(descriptor,JSON.stringify(value,null,2)+'\n','utf8');fs.fsyncSync(descriptor);}finally{fs.closeSync(descriptor);}
  try{fs.renameSync(temporary,file);const directory=fs.openSync(path.dirname(file),'r');try{fs.fsyncSync(directory);}finally{fs.closeSync(directory);}}catch(error){try{fs.unlinkSync(temporary);}catch{}throw error;}
}
function normalizeSourceRegistry(persisted) {
  if(!persisted||persisted.version!==1)throw sourceError('Unsupported source registry version.','SOURCE_REGISTRY_INVALID',500);
  if(!Array.isArray(persisted.sources))throw sourceError('Source registry is malformed.','SOURCE_REGISTRY_INVALID',500);
  const seenIds=new Set(),seenPaths=new Set();
  return{...persisted,sources:persisted.sources.map(entry=>{
    if(!entry||typeof entry.id!=='string'||!entry.id||seenIds.has(entry.id))throw sourceError('Source registry contains an invalid or duplicate ID.','SOURCE_REGISTRY_INVALID',500);
    if(typeof entry.path!=='string'||!entry.path.trim()||(entry.realPath!=null&&(typeof entry.realPath!=='string'||!entry.realPath.trim())))throw sourceError('Source registry contains an invalid path.','SOURCE_REGISTRY_INVALID',500);
    seenIds.add(entry.id);const normalized=path.resolve(entry.path);
    if(!entry.removedAt&&seenPaths.has(normalized))throw sourceError('Source registry contains duplicate active paths.','SOURCE_REGISTRY_INVALID',500);
    if(!entry.removedAt)seenPaths.add(normalized);
    let lastScan=null;
    if(entry.lastScan!=null){
      const scan=entry.lastScan;
      if(!scan||typeof scan!=='object'||!['ready','partial'].includes(scan.status)||!Number.isSafeInteger(scan.files)||scan.files<0||!Number.isSafeInteger(scan.directories)||scan.directories<0||!Number.isSafeInteger(scan.unreadableDirectories||0)||scan.unreadableDirectories<0||typeof scan.truncated!=='boolean'||scan.status==='ready'&&(scan.truncated||scan.unreadableDirectories)||typeof scan.scannedAt!=='string'||Number.isNaN(Date.parse(scan.scannedAt)))throw sourceError('Source registry contains invalid scan metadata.','SOURCE_REGISTRY_INVALID',500);
      lastScan={...scan,unreadableDirectories:scan.unreadableDirectories||0};
    }
    return{...entry,path:normalized,realPath:path.resolve(String(entry.realPath||normalized)),name:cleanSourceName(entry.name,path.basename(normalized)||normalized),lastScan};
  })};
}
function readSourceRegistry(file) { return normalizeSourceRegistry(JSON.parse(fs.readFileSync(file,'utf8'))); }
function preserveRegistryBackup() {
  try{const current=readSourceRegistry(sourceRegistryFile);atomicWriteJson(sourceRegistryPrevious,current);}catch(error){if(error.code!=='ENOENT')eventLog('WARN','sources','source_registry_backup_skipped',{error});}
}
function writeSourceRegistry(value,{backup=true}={}) { if(backup)preserveRegistryBackup();atomicWriteJson(sourceRegistryFile,value); }
function quarantineRegistry(file) {
  if(!fs.existsSync(file))return null;
  const target=file+'.corrupt-'+new Date().toISOString().replace(/[:.]/g,'-');
  fs.renameSync(file,target);return target;
}
function cleanSourceName(value,fallback) {
  const name=String(value==null?'':value).trim();
  if(!name&&fallback)return fallback;
  if(!name||name.length>80||/[\u0000-\u001f]/.test(name))throw sourceError('Name must be between 1 and 80 printable characters.','INVALID_SOURCE_NAME');
  return name;
}
async function validateSourcePath(value) {
  const supplied=String(value==null?'':value).trim();
  if(!supplied)throw sourceError('Folder path is required.','INVALID_SOURCE_PATH');
  const resolved=path.resolve(supplied);
  let realPath,stat;
  try{realPath=await fs.promises.realpath(resolved);stat=await fs.promises.stat(realPath);}catch(error){throw sourceError(`Folder is missing or unreadable: ${resolved}`,'SOURCE_PATH_UNREADABLE',422);}
  if(!stat.isDirectory())throw sourceError('Path must point to a directory.','SOURCE_PATH_NOT_DIRECTORY',422);
  try{await fs.promises.access(realPath,fs.constants.R_OK);await fs.promises.readdir(realPath);}catch(error){throw sourceError(`Folder is missing or unreadable: ${resolved}`,'SOURCE_PATH_UNREADABLE',422);}
  return{path:resolved,realPath};
}
function loadSourceRegistry() {
  let persisted=null,primaryError=null,primaryMissing=false;
  try{persisted=readSourceRegistry(sourceRegistryFile);}catch(error){if(error.code==='ENOENT')primaryMissing=true;else primaryError=error;}
  if(primaryError||(primaryMissing&&fs.existsSync(sourceRegistryPrevious))){
    try{
      persisted=readSourceRegistry(sourceRegistryPrevious);
      const quarantined=quarantineRegistry(sourceRegistryFile);writeSourceRegistry(persisted,{backup:false});
      eventLog('WARN','sources','source_registry_recovered',{quarantined,backup:sourceRegistryPrevious,error:primaryError||'primary_missing'});
    }catch(backupError){
      const quarantined=quarantineRegistry(sourceRegistryFile),backupQuarantined=quarantineRegistry(sourceRegistryPrevious);
      eventLog('WARN','sources','source_registry_bootstrap_after_corruption',{quarantined,backupQuarantined,primaryError,backupError});
      persisted=null;
    }
  }
  const registry=persisted||{version:1,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),sources:[]};
  if(!persisted){
    configuredMediaRoots.forEach(value=>{const resolved=path.resolve(value);if(!fs.existsSync(resolved))return;let realPath;try{realPath=fs.realpathSync(resolved);if(!fs.statSync(realPath).isDirectory())return;fs.accessSync(realPath,fs.constants.R_OK);fs.readdirSync(realPath);}catch{return;}if(registry.sources.some(entry=>entry.realPath===realPath))return;registry.sources.push({id:String(registry.sources.length),name:path.basename(resolved)||resolved,path:resolved,realPath,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),origin:brandEnv('MEDIA_ROOTS')?'environment':'default'});});
    writeSourceRegistry(registry,{backup:false});
  }else if(brandEnv('MEDIA_ROOTS')){
    const now=new Date().toISOString(),desired=[];
    for(const value of configuredMediaRoots){const resolved=path.resolve(value);try{const realPath=fs.realpathSync(resolved);if(!fs.statSync(realPath).isDirectory())continue;fs.accessSync(realPath,fs.constants.R_OK);fs.readdirSync(realPath);desired.push({path:resolved,realPath});}catch{}}
    let changed=false;const desiredPaths=new Set(desired.flatMap(item=>[item.path,item.realPath]));
    registry.sources=registry.sources.map(entry=>{if(!entry.removedAt&&['default','environment'].includes(entry.origin)&&!desiredPaths.has(entry.path)&&!desiredPaths.has(entry.realPath)){changed=true;return{...entry,removedAt:now,updatedAt:now};}return entry;});
    const ids=new Set(registry.sources.map(entry=>entry.id));
    for(const item of desired){
      const active=registry.sources.find(entry=>!entry.removedAt&&(entry.path===item.path||entry.realPath===item.realPath));if(active)continue;
      const tombstone=registry.sources.find(entry=>entry.removedAt&&(entry.path===item.path||entry.realPath===item.realPath));if(tombstone)continue;
      let id;do{id='src-'+crypto.randomUUID();}while(ids.has(id));ids.add(id);registry.sources.push({id,name:path.basename(item.path)||item.path,path:item.path,realPath:item.realPath,createdAt:now,updatedAt:now,origin:'environment'});changed=true;
    }
    if(changed){registry.updatedAt=now;writeSourceRegistry(registry);}
  }
  return registry;
}
let sourceRegistry=loadSourceRegistry();
function activeSources() { return sourceRegistry.sources.filter(entry=>!entry.removedAt); }
function sourceSnapshot(id) { const entry=sourceRegistry.sources.find(candidate=>!candidate.removedAt&&candidate.id===String(id));return entry?{...entry}:null; }
// Availability checks are async with a short TTL cache and a hard timeout: a
// sleeping disk or dead mount must never block the event loop (and therefore
// active /media streams) inside statSync (sender-protocol 3.3).
const availabilityTtlMs = boundedInteger(brandEnv('AVAILABILITY_TTL_MS'),3000,0,300000);
const availabilityTimeoutMs = 500;
const availabilityCache = new Map();
async function probeAvailability(realPath) {
  try{
    const stat=await fs.promises.stat(realPath);
    if(!stat.isDirectory())return{available:false,status:'not_directory'};
    await fs.promises.access(realPath,fs.constants.R_OK);
    const directory=await fs.promises.opendir(realPath);
    await directory.close();
    return{available:true,status:'available'};
  }catch{return{available:false,status:'missing_or_unreadable'};}
}
function sourceAvailability(entry, options) {
  if(entry.removedAt)return Promise.resolve({available:false,status:'removed'});
  const key=entry.realPath,now=Date.now(),fresh=Boolean(options&&options.fresh);
  let slot=availabilityCache.get(key);
  if(!slot){slot={value:null,expires:0,pending:null};availabilityCache.set(key,slot);trimCache(availabilityCache,256);}
  // fresh: explicit refresh surfaces (source-roots list) must not serve a stale
  // TTL hit — a just-unplugged folder would still show available.
  if(!fresh&&slot.value&&slot.expires>now)return Promise.resolve(slot.value);
  if(fresh&&!slot.pending)slot.expires=0;
  if(!slot.pending)slot.pending=probeAvailability(key).then(value=>{slot.value=value;slot.expires=Date.now()+availabilityTtlMs;slot.pending=null;return value;});
  const pending=slot.pending;
  return new Promise(resolve=>{
    let settled=false;
    const timer=setTimeout(()=>{if(settled)return;settled=true;resolve(slot.value||{available:false,status:'checking'});},availabilityTimeoutMs);
    if(timer.unref)timer.unref();
    pending.then(value=>{if(settled)return;settled=true;clearTimeout(timer);resolve(value);});
  });
}
async function publicSource(entry, options) { return{id:entry.id,name:entry.name,path:entry.path,...(await sourceAvailability(entry,options)),createdAt:entry.createdAt,updatedAt:entry.updatedAt,lastScan:entry.lastScan||null}; }
function commitSourceRegistry(sources) { const next={...sourceRegistry,updatedAt:new Date().toISOString(),sources};writeSourceRegistry(next);sourceRegistry=next;return next; }
function nextSourceId() { let id;do{id='src-'+crypto.randomUUID();}while(sourceRegistry.sources.some(entry=>entry.id===id));return id; }
function clearSourceCaches(root) { mediaCacheGate.invalidate();for(const cache of [probeCache,hashCache,thumbnailCache,subtitleValidationCache,imageMetaCache,imageFitCache,directoryCatalogCache,searchCatalogCache,catalogMetadataCache])for(const key of cache.keys()){const value=String(key);if(value===root||value.startsWith(root+path.sep)||value.startsWith(root+'\0'))cache.delete(key);} }
async function rescanSource(id) {
  const snapshot=sourceSnapshot(id);if(!snapshot)throw sourceError('Shared folder not found.','SOURCE_NOT_FOUND',404);
  const validated=await validateSourcePath(snapshot.path),queue=[validated.realPath];let cursor=0,directories=0,unreadableDirectories=0,files=0,visited=0,truncated=false;
  while(cursor<queue.length){const directory=queue[cursor++];directories++;let items;try{items=await fs.promises.readdir(directory,{withFileTypes:true});}catch{unreadableDirectories++;continue;}for(const item of items){visited++;if(visited>50000){truncated=true;cursor=queue.length;break;}if(item.isDirectory())queue.push(path.join(directory,item.name));else if(item.isFile()&&mediaExtensions.has(path.extname(item.name).toLowerCase()))files++;}}
  clearSourceCaches(snapshot.realPath);
  const current=sourceSnapshot(id);if(!current)throw sourceError('Shared folder was removed while the scan was running.','SOURCE_NOT_FOUND',404);
  const lastScan={status:unreadableDirectories||truncated?'partial':'ready',scannedAt:new Date().toISOString(),files,directories,unreadableDirectories,truncated};
  commitSourceRegistry(sourceRegistry.sources.map(entry=>entry.id===String(id)?{...entry,realPath:validated.realPath,lastScan,updatedAt:new Date().toISOString()}:entry));
  return lastScan;
}
function sourceAdminAuthorized(req,parsed) { return tokenMatches(parsed.searchParams.get('token'))||['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress); }
function jsonResponse(res,status,value,headers={}) { const body=JSON.stringify(value);res.writeHead(status,{'Content-Type':'application/json','Content-Length':Buffer.byteLength(body),'Cache-Control':'no-store','Access-Control-Allow-Origin':'*',...headers}).end(body); }
function sourceApiError(res,error,context,event='source_root_request_completed') { const status=error.httpStatus||500;jsonResponse(res,status,{error:{code:error.code||'SOURCE_REGISTRY_ERROR',message:error.message||String(error)}});if(context)requestLog(context,event,{status,error}); }
const mediaMime = {'.mp4':'video/mp4','.m4v':'video/mp4','.mkv':'video/x-matroska','.mov':'video/quicktime','.webm':'video/webm','.ts':'video/mp2t','.m2ts':'video/mp2t'};
const ffmpegPath = brandEnv('FFMPEG_PATH') || 'ffmpeg';
const ffprobePath = brandEnv('FFPROBE_PATH') || 'ffprobe';
const thumbnailConcurrency = boundedInteger(brandEnv('THUMBNAIL_CONCURRENCY'),2,1,8);
// Default queue depth covers a full TV source page (60 cards) so a poster
// burst waits briefly instead of 503-storming (sender-protocol 2.3).
const thumbnailQueueLimit = boundedInteger(brandEnv('THUMBNAIL_QUEUE'),64,0,256);
// F5: thumbnails run through the same BoundedWorkQueue as hash/probe instead of a
// hand-rolled duplicate. Its overload() yields THUMBNAIL_OVERLOAD/503/retryAfter 2
// from the 'thumbnail' name, matching the old behavior.
const thumbnailWork = new BoundedWorkQueue({name:'thumbnail',concurrency:thumbnailConcurrency,queueLimit:thumbnailQueueLimit});
const hashWork = new BoundedWorkQueue({name:'hash',concurrency:boundedInteger(brandEnv('HASH_CONCURRENCY'),2,1,8),queueLimit:boundedInteger(brandEnv('HASH_QUEUE'),8,0,64)});
const probeWork = new BoundedWorkQueue({name:'probe',concurrency:boundedInteger(brandEnv('PROBE_CONCURRENCY'),2,1,8),queueLimit:boundedInteger(brandEnv('PROBE_QUEUE'),8,0,64)});

const mime = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.svg': 'image/svg+xml'
};

async function resolveMediaFile(source, relative) {
  const snapshot=sourceSnapshot(source);
  if (!snapshot) throw new Error('Source unavailable');
  const root = snapshot.realPath, target = path.resolve(root, relative || '');
  if (!target.startsWith(root + path.sep) || !mediaExtensions.has(path.extname(target).toLowerCase())) throw new Error('Forbidden');
  const realTarget = await fs.promises.realpath(target);
  if (!realTarget.startsWith(root + path.sep)) throw new Error('Forbidden');
  const stat = await fs.promises.stat(realTarget);
  if (!stat.isFile()) throw new Error('Not found');
  return { realTarget, stat, cacheKey: realTarget + ':' + stat.mtimeMs + ':' + stat.size };
}

async function resolveSubtitleFile(source, relative) {
  const snapshot=sourceSnapshot(source);
  if (!snapshot) throw new Error('Source unavailable');
  const root = snapshot.realPath, target = path.resolve(root, relative || '');
  if (!target.startsWith(root + path.sep) || !subtitleExtensions.has(path.extname(target).toLowerCase())) throw new Error('Forbidden');
  const realTarget = await fs.promises.realpath(target);
  if (!realTarget.startsWith(root + path.sep)) throw new Error('Forbidden');
  const stat = await fs.promises.stat(realTarget);
  if (!stat.isFile()) throw new Error('Not found');
  return { realTarget, stat };
}

function adjacentSubtitleInfo(videoName, subtitleName, allowStandaloneSrt=false) {
  const videoStem=path.basename(videoName,path.extname(videoName)),subtitleStem=path.basename(subtitleName,path.extname(subtitleName));
  const conventional=subtitleStem.toLowerCase()===videoStem.toLowerCase()||subtitleStem.toLowerCase().startsWith(videoStem.toLowerCase()+'.');
  if(!conventional&&(!allowStandaloneSrt||path.extname(subtitleName).toLowerCase()!=='.srt'))return null;
  const suffix=(conventional?subtitleStem.slice(videoStem.length).replace(/^\./,''):subtitleStem).split(/[._ ]+/).filter(Boolean),lower=suffix.map(value=>value.toLowerCase());
  const forced=lower.includes('forced'),cc=lower.includes('cc')||lower.includes('sdh'),language=lower.find(value=>/^[a-z]{2,3}(?:-[a-z]{2})?$/.test(value)&&!['cc','sdh'].includes(value));
  const detail=[language&&language.toUpperCase(),forced&&'Forced',cc&&'CC'].filter(Boolean).join(' · ');
  return {name:subtitleName,label:detail||subtitleName,language,forced,cc,validatedByContent:!conventional};
}

async function validateSrtFile(file) {
  const stat=await fs.promises.stat(file);if(!stat.isFile()||stat.size<=0||stat.size>maxSubtitleBytes)throw new Error('Invalid SRT file size.');
  const key=file+':'+stat.mtimeMs+':'+stat.size;if(subtitleValidationCache.has(key))return subtitleValidationCache.get(key);
  const validation=validateSrt(await fs.promises.readFile(file),maxSubtitleBytes);subtitleValidationCache.set(key,validation);trimCache(subtitleValidationCache,512);return validation;
}

async function adjacentSubtitlesFor(root,source,relative,origin,listDirectory) {
  const directory=path.dirname(path.join(root,relative)),videoName=path.basename(relative),items=await (listDirectory?listDirectory(directory):fs.promises.readdir(directory,{withFileTypes:true}));
  const videos=items.filter(item=>item.isFile()&&videoExtensions.has(path.extname(item.name).toLowerCase())),singleVideo=videos.length===1&&videos[0].name.toLowerCase()===videoName.toLowerCase();
  const candidates=await Promise.all(items.filter(item=>item.isFile()&&subtitleExtensions.has(path.extname(item.name).toLowerCase())).map(async item=>{
    const isSrt=path.extname(item.name).toLowerCase()==='.srt',info=adjacentSubtitleInfo(videoName,item.name,isSrt&&singleVideo);if(!info)return null;
    // Content validation of conventionally-named SRTs is deferred to
    // /subtitle fetch time; the catalog only needs name/label (perf audit
    // 3.4). Standalone SRTs still require content validation because the
    // association itself depends on the file parsing as SubRip.
    if(isSrt&&info.validatedByContent){
      // A8: a standalone SRT that fails validation is dropped from the catalog,
      // which used to be a silent "why are my subtitles missing" black hole. Log
      // the specific reason so the drop is diagnosable.
      try{info.validation=await validateSrtFile(path.join(directory,item.name));}catch(error){if(shouldLogSampled(`srt-reject:${item.name}`))eventLog('INFO','subtitle','standalone_srt_rejected',{subtitle:item.name,video:videoName,reason:error.message});return null;}
    }
    const subtitleRelative=path.relative(root,path.join(directory,item.name)),query=`token=${encodeURIComponent(sourceToken)}&source=${encodeURIComponent(source)}&path=${encodeURIComponent(subtitleRelative)}`;
    return {...info,path:subtitleRelative,url:`${origin}/subtitle?${query}`};
  }));
  return candidates.filter(Boolean).sort((left,right)=>left.name.localeCompare(right.name,undefined,{numeric:true,sensitivity:'base'})||left.name.localeCompare(right.name));
}

async function catalogVideoEntry(root,source,relative,origin,listDirectory) {
  const candidate=await fs.promises.realpath(path.join(root,relative));
  if(!candidate.startsWith(root+path.sep))return null;
  const stat=await fs.promises.stat(candidate),query=`token=${encodeURIComponent(sourceToken)}&source=${encodeURIComponent(source)}&path=${encodeURIComponent(relative)}`,subtitles=await adjacentSubtitlesFor(root,source,relative,origin,listDirectory).catch(()=>[]);
  return{name:path.basename(relative),path:relative,type:'video',size:stat.size,modified:stat.mtimeMs,url:`${origin}/media?${query}`,thumbnailUrl:`${origin}/thumbnail?${query}`,probeUrl:`${origin}/api/probe?${query}`,hashUrl:`${origin}/api/hash?${query}`,subtitles};
}

// Image metadata is a pure header read (image-policy.js): first 256 KB gives
// dimensions + EXIF orientation + DateTimeOriginal without ffmpeg or a decode.
const IMAGE_HEADER_BYTES = 256 * 1024;
async function imageMetadataFor(file) {
  if (imageMetaCache.has(file.cacheKey)) return imageMetaCache.get(file.cacheKey);
  const generation = mediaCacheGate.capture();
  let header = Buffer.alloc(0);
  const descriptor = await fs.promises.open(file.realTarget, 'r');
  try {
    const size = Math.min(IMAGE_HEADER_BYTES, file.stat.size);
    const buffer = Buffer.alloc(size);
    const { bytesRead } = await descriptor.read(buffer, 0, size, 0);
    header = bytesRead === size ? buffer : buffer.subarray(0, bytesRead);
  } finally { await descriptor.close(); }
  const meta = imagePolicy.parseImageMetadata(header, path.extname(file.realTarget).toLowerCase());
  if (mediaCacheGate.current(generation)) { imageMetaCache.set(file.cacheKey, meta); trimCache(imageMetaCache, 2048); }
  return meta;
}

// Catalog entry for an image (IMAGE-VIEWING.md §5): type:'image', EXIF taken-at
// (fallback mtime) + display dimensions + orientation, album = parent folder.
// `url` carries fit=auto so the TV always fetches through the §1 quality policy.
async function catalogImageEntry(root,source,relative,origin) {
  const candidate=await fs.promises.realpath(path.join(root,relative));
  if(!candidate.startsWith(root+path.sep))return null;
  const stat=await fs.promises.stat(candidate),file={realTarget:candidate,stat,cacheKey:candidate+':'+stat.mtimeMs+':'+stat.size};
  let meta={};
  try{meta=await imageMetadataFor(file);}catch(error){debugLog('images','image_metadata_read_failed',{relativePath:relative,error});}
  const display=imagePolicy.orientedDimensions(meta.width,meta.height,meta.orientation);
  const query=`token=${encodeURIComponent(sourceToken)}&source=${encodeURIComponent(source)}&path=${encodeURIComponent(relative)}`;
  const album=path.dirname(relative)==='.'?'':path.dirname(relative);
  debugLog('images','image_indexed',{relativePath:relative,width:display.width||0,height:display.height||0,orientation:meta.orientation||1,takenAt:meta.takenAt||null});
  return{name:path.basename(relative),path:relative,type:'image',size:stat.size,modified:stat.mtimeMs,
    takenAt:meta.takenAt!=null?meta.takenAt:stat.mtimeMs,takenAtSource:meta.takenAt!=null?'exif':'mtime',
    width:display.width||null,height:display.height||null,orientation:meta.orientation||1,album,
    url:`${origin}/media?${query}&fit=auto`,originalUrl:`${origin}/media?${query}`,
    thumbnailUrl:`${origin}/thumbnail?${query}`,hashUrl:`${origin}/api/hash?${query}`};
}

// Panel-fit encode (IMAGE-VIEWING.md §1): 3840 long-edge quality-95 JPEG,
// lanczos, EXIF orientation baked explicitly, never upscaled. Rides the same
// bounded thumbnail scheduler; buffers cache by realpath+mtime like thumbnails.
function panelFitFor(file, meta) {
  if (imageFitCache.has(file.cacheKey)) return Promise.resolve({ image: imageFitCache.get(file.cacheKey), outcome: 'cache' });
  if (imageFitPending.has(file.cacheKey)) return imageFitPending.get(file.cacheKey).then(image => ({ image, outcome: 'shared' }));
  const generation = mediaCacheGate.capture();
  const chain = imagePolicy.fitFilterChain(meta && meta.orientation, imagePolicy.PANEL_LONG_EDGE);
  const pending = scheduleThumbnail(() => new Promise((resolve, reject) =>
    execFile(ffmpegPath, ['-v','error','-noautorotate','-i',file.realTarget,'-frames:v','1','-vf',chain,'-q:v','2','-pix_fmt','yuvj420p','-f','image2pipe','-vcodec','mjpeg','--','pipe:1'],
      { timeout: 30000, encoding: null, maxBuffer: 64 * 1024 * 1024 }, (error, stdout) => {
        if (error || !stdout || !stdout.length) { reject(Object.assign(error || new Error('Image transcode produced no output'), { code: 'IMAGE_TRANSCODE_FAILED', httpStatus: 422 })); return; }
        if (mediaCacheGate.current(generation)) { imageFitCache.set(file.cacheKey, stdout); trimCache(imageFitCache, 8); }
        resolve(stdout);
      })));
  imageFitPending.set(file.cacheKey, pending);
  pending.finally(() => imageFitPending.delete(file.cacheKey)).catch(() => {});
  return pending.then(image => ({ image, outcome: 'encoded' }));
}

async function searchMediaTree(root,start,query,maxVisited=10000,maxMatches=2000) {
  // BFS with an index cursor: queue.shift() is O(n) per visited directory.
  const queue=[start],matches=[];let visited=0,cursor=0;
  while(cursor<queue.length&&visited<maxVisited&&matches.length<maxMatches){
    const directory=queue[cursor++],items=await fs.promises.readdir(directory,{withFileTypes:true}).catch(()=>[]);
    for(const item of items){if(++visited>maxVisited)break;const target=path.join(directory,item.name);if(item.isDirectory()){queue.push(target);continue;}if(item.isFile()&&mediaExtensions.has(path.extname(item.name).toLowerCase())&&item.name.toLocaleLowerCase().includes(query))matches.push(path.relative(root,target));if(matches.length>=maxMatches)break;}
  }
  return {matches,visited,truncated:cursor<queue.length||matches.length>=maxMatches};
}

function cachedCatalogSnapshot(cache,key,loader) {
  const now=Date.now(),existing=cache.get(key);
  if(existing&&existing.value&&existing.expires>now){cache.delete(key);cache.set(key,existing);return Promise.resolve(existing.value);}
  if(existing&&existing.pending)return existing.pending;
  const slot=existing||{},pending=Promise.resolve().then(loader).then(value=>{
    const complete={value,expires:Date.now()+catalogSnapshotTtlMs,pending:null};
    cache.delete(key);cache.set(key,complete);trimCache(cache,catalogSnapshotLimit);return value;
  }).catch(error=>{if(cache.get(key)===slot)cache.delete(key);throw error;});
  slot.pending=pending;slot.value=null;slot.expires=0;cache.set(key,slot);trimCache(cache,catalogSnapshotLimit);return pending;
}

async function directoryCatalogSnapshot(root,target,listDirectory) {
  // A directory mtime check is cheap and prevents the short snapshot TTL from
  // hiding newly copied/deleted media between adjacent page requests.
  const stat=await fs.promises.stat(target),key=target+'\0dir\0'+stat.mtimeMs;
  return cachedCatalogSnapshot(directoryCatalogCache,key,async()=>{
    const items=await listDirectory(target);
    return items.filter(item=>item.isDirectory()||(item.isFile()&&mediaExtensions.has(path.extname(item.name).toLowerCase()))).map(item=>({
      name:item.name,
      relative:path.relative(root,path.join(target,item.name)),
      type:item.isDirectory()?'directory':isImagePath(item.name)?'image':'video'
    }));
  });
}

function searchCatalogSnapshot(root,target,query) {
  const key=target+'\0'+query;
  return cachedCatalogSnapshot(searchCatalogCache,key,()=>searchMediaTree(root,target,query));
}

async function catalogEntriesWithMetadata(root,entries,key) {
  return cachedCatalogSnapshot(catalogMetadataCache,key,async()=>{
    const result=entries.map(entry=>({...entry}));let cursor=0;
    const workers=Array.from({length:Math.min(24,result.length)},async()=>{
      while(cursor<result.length){const index=cursor++,entry=result[index];if(entry.type==='directory')continue;
        try{const stat=await fs.promises.stat(path.join(root,entry.relative));entry.size=stat.size;entry.modified=stat.mtimeMs;}
        catch{entry.size=0;entry.modified=0;}
      }
    });
    await Promise.all(workers);return result;
  });
}

async function fullCatalogView(root,target,entries,view,keepDirectories,cacheSuffix) {
  let candidates=entries.filter(entry=>(keepDirectories&&entry.type==='directory')||SourceCatalogView.mediaVisible(entry,view.media));
  if(view.sort!=='name'){
    const fingerprint=crypto.createHash('sha1');for(const entry of candidates)fingerprint.update(entry.type+'\0'+entry.relative+'\0');
    candidates=await catalogEntriesWithMetadata(root,candidates,target+'\0meta\0'+cacheSuffix+'\0'+view.media+'\0'+fingerprint.digest('hex'));
  }
  return SourceCatalogView.applyCatalogView(candidates,view,keepDirectories);
}

function trimCache(cache, max) { while (cache.size > max) cache.delete(cache.keys().next().value); }
function boundedInteger(raw,fallback,min,max) { const value=Number(raw);return Number.isInteger(value)&&value>=min&&value<=max?value:fallback; }
function thumbnailArgs(file) {
  // F6: t=0.1s lands on fade-in/black/studio-logo frames for most real content
  // (the "black poster" failure). The probe cache is keyed by the same cacheKey,
  // so when a duration is known seek to ~10% of it (fast pre-input -ss, clamped
  // to 180s). Otherwise let the thumbnail filter pick the most representative of
  // the first 30 frames instead of blindly grabbing 0.1s.
  const probe=probeCache.get(file.cacheKey),duration=probe&&probe.format&&Number(probe.format.duration);
  if(Number.isFinite(duration)&&duration>0){
    const seek=Math.min(duration*0.1,180);
    return['-v','error','-ss',String(seek),'-i',file.realTarget,'-frames:v','1','-vf','scale=480:-2','-f','image2pipe','-vcodec','mjpeg','--','pipe:1'];
  }
  return['-v','error','-i',file.realTarget,'-frames:v','1','-vf','thumbnail=30,scale=480:-2','-f','image2pipe','-vcodec','mjpeg','--','pipe:1'];
}
function thumbnailFor(file) {
  if(thumbnailCache.has(file.cacheKey))return Promise.resolve({image:thumbnailCache.get(file.cacheKey),outcome:'cache'});
  if(thumbnailPending.has(file.cacheKey))return thumbnailPending.get(file.cacheKey).then(image=>({image,outcome:'shared'}));
  const generation=mediaCacheGate.capture();
  // Still images skip the video seek and bake EXIF orientation explicitly so
  // grid thumbnails are always upright (image-policy orientation -> transpose).
  // Videos keep the F6 probe-based representative-frame seek (thumbnailArgs).
  // Both run through the BoundedWorkQueue (thumbnailWork) for backpressure.
  const image=isImagePath(file.realTarget);
  const imageArgs=()=>{const meta=imageMetaCache.get(file.cacheKey)||{},rotate=imagePolicy.orientationFilter(meta.orientation),chain=(rotate?rotate+',':'')+"scale=w='min(480,iw)':h='min(480,ih)':force_original_aspect_ratio=decrease";return['-v','error','-noautorotate','-i',file.realTarget,'-frames:v','1','-vf',chain,'-q:v','5','-pix_fmt','yuvj420p','-f','image2pipe','-vcodec','mjpeg','--','pipe:1'];};
  const pending=thumbnailWork.schedule(()=>new Promise((resolve,reject)=>execFile(ffmpegPath,image?imageArgs():thumbnailArgs(file),{timeout:image?20000:12000,encoding:null,maxBuffer:image?4*1024*1024:2*1024*1024},(error,stdout)=>{if(error||!stdout||!stdout.length){reject(error||new Error('No frame'));return;}if(mediaCacheGate.current(generation)){thumbnailCache.set(file.cacheKey,stdout);trimCache(thumbnailCache,64);}resolve(stdout);})));
  thumbnailPending.set(file.cacheKey,pending);pending.finally(()=>thumbnailPending.delete(file.cacheKey)).catch(()=>{});return pending.then(image=>({image,outcome:'extracted'}));
}

function hashFor(file) {
  if(hashCache.has(file.cacheKey))return Promise.resolve(hashCache.get(file.cacheKey));
  if(hashPending.has(file.cacheKey))return hashPending.get(file.cacheKey);
  const generation=mediaCacheGate.capture();
  const pending=hashWork.schedule(()=>new Promise((resolve,reject)=>{const digest=crypto.createHash('sha256'),stream=fs.createReadStream(file.realTarget);stream.on('data',chunk=>digest.update(chunk));stream.on('error',reject);stream.on('end',()=>{const value=digest.digest('hex');if(mediaCacheGate.current(generation)){hashCache.set(file.cacheKey,value);trimCache(hashCache,128);}resolve(value);});}));
  hashPending.set(file.cacheKey,pending);pending.finally(()=>hashPending.delete(file.cacheKey)).catch(()=>{});return pending;
}

const probeEntries = 'format=duration,format_name,bit_rate,size:stream=index,codec_type,codec_name,codec_long_name,profile,level,codec_tag_string,width,height,pix_fmt,bits_per_raw_sample,bits_per_sample,r_frame_rate,avg_frame_rate,bit_rate,channels,channel_layout,sample_rate,color_range,color_space,color_transfer,color_primaries:stream_tags=language,title:stream_disposition=default,forced,attached_pic';
function classifyProbeFailure(error,target,timeoutMs,stderr) {
  const remote=/^https?:\/\//i.test(String(target||''));
  const evidence=[error&&error.message,stderr,error&&error.stderr].filter(Boolean).join('\n');
  const nativeCode=error&&error.code;
  let code='MEDIA_INSPECTION_FAILED',retryable=false,publicMessage='BeanHouseTV could not inspect this video.';
  if(remote&&/(timed?\s*out|connection (?:to .* )?failed|connection refused|network is unreachable|no route to host|temporary failure|server returned 5\d\d)/i.test(evidence)){
    code='SOURCE_TEMPORARILY_UNAVAILABLE';retryable=true;publicMessage='The source device stopped responding. Make sure it is awake and connected, then try again.';
  }else if(remote&&/(server returned 404|http error 404|404 not found)/i.test(evidence)){
    // F1: require an actual 404 signal. A bare "not found" also matches unrelated
    // ffmpeg prose like "moov atom not found" / "decoder not found", which would
    // misreport a corrupt-but-present remote file as SOURCE_MEDIA_MISSING (and
    // non-retryable), skipping the remote-probe retry loop.
    code='SOURCE_MEDIA_MISSING';publicMessage='This video is no longer available on the source device.';
  }else if(remote&&/(server returned 40[13]|http error 40[13]|forbidden|unauthorized)/i.test(evidence)){
    code='SOURCE_ACCESS_DENIED';publicMessage='The source device did not allow access to this video.';
  }else if(error&&error.killed){
    code=remote?'SOURCE_TEMPORARILY_UNAVAILABLE':'MEDIA_INSPECTION_TIMEOUT';retryable=remote;publicMessage=remote?'The source device took too long to respond. Make sure it is awake and connected, then try again.':'This video took too long to inspect.';
  }
  const failure=error instanceof Error?error:new Error(evidence||'ffprobe failed');
  failure.code=code;failure.retryable=retryable;failure.publicMessage=publicMessage;failure.stage='input_probe';
  failure.diagnostic={command:'ffprobe',stage:'input_probe',inputKind:remote?'url':'catalog',timeoutMs:timeoutMs,exitCode:nativeCode==null?'':String(nativeCode),signal:String(failure.signal||''),killed:!!failure.killed,stderrTail:String(stderr||failure.stderr||'').split('\n').slice(-4).join('\n')};
  return failure;
}
function probeMedia(target,fileName,cacheKey) {
  if(cacheKey&&probeCache.has(cacheKey))return Promise.resolve(probeCache.get(cacheKey));
  if(cacheKey&&probePending.has(cacheKey))return probePending.get(cacheKey);
  const generation=mediaCacheGate.capture(),remote=/^https?:\/\//i.test(String(target||'')),timeoutMs=remote?6000:20000;
  const pending=probeWork.schedule(()=>new Promise((resolve,reject)=>execFile(ffprobePath,['-v','error','-show_entries',probeEntries,'-of','json','--',target],{timeout:timeoutMs,maxBuffer:2*1024*1024},(error,stdout,stderr)=>{
    if(error){reject(classifyProbeFailure(error,target,timeoutMs,stderr));return;}
    try{const raw=JSON.parse(stdout);if(cacheKey&&mediaCacheGate.current(generation)){probeCache.set(cacheKey,raw);trimCache(probeCache,128);}resolve(raw);}catch(parseError){reject(parseError);}
  })));
  if(cacheKey){probePending.set(cacheKey,pending);pending.finally(()=>probePending.delete(cacheKey)).catch(()=>{});}return pending;
}

function privateHttpUrl(value) {
  let parsed;
  try{parsed=new URL(String(value));}catch{return null;}
  if(!['http:','https:'].includes(parsed.protocol)||parsed.username||parsed.password)return null;
  const host=parsed.hostname.replace(/^\[|\]$/g,'').toLowerCase();
  if(host==='localhost'||host.endsWith('.local'))return parsed;
  const version=net.isIP(host);
  if(version===4){
    const octets=host.split('.').map(Number);
    const allowed=octets[0]===10||octets[0]===127||(octets[0]===192&&octets[1]===168)||(octets[0]===172&&octets[1]>=16&&octets[1]<=31)||(octets[0]===169&&octets[1]===254)||(octets[0]===100&&octets[1]>=64&&octets[1]<=127);
    return allowed?parsed:null;
  }
  if(version===6&&(host==='::1'||host.startsWith('fe80:')||/^f[cd]/.test(host)))return parsed;
  return null;
}

function encodeMediaQuery(origin,source,relative,pathname='/media') {
  const query=`token=${encodeURIComponent(sourceToken)}&source=${encodeURIComponent(source)}&path=${encodeURIComponent(relative)}`;
  return `${origin||''}${pathname}?${query}`;
}

// Resolved once so the /prepared/:id handler can re-check any served path against
// the same root the manager writes into (security H2 defense-in-depth).
const prepareOutputRoot = path.resolve(brandEnv('PREPARE_DIR')||path.join(__dirname,'prepared'));
const preparedIdPattern = /^prep-[a-f0-9]{24}$/;
const preparationManager = new PreparationManager({
  outputRoot:prepareOutputRoot,ffmpegPath,
  concurrency:boundedInteger(brandEnv('PREPARE_CONCURRENCY'),1,1,8),queueLimit:boundedInteger(brandEnv('PREPARE_QUEUE'),8,0,128),
  minFreeBytes:boundedInteger(brandEnv('PREPARE_MIN_FREE_BYTES'),2*1024*1024*1024,0,Number.MAX_SAFE_INTEGER),
  maxCacheBytes:boundedInteger(brandEnv('PREPARE_CACHE_BYTES'),100*1024*1024*1024,1024*1024,Number.MAX_SAFE_INTEGER),
  resolveInput:async request=>{
    const remote=privateHttpUrl(request.inputUrl||request.url);
    if(request.inputUrl||request.url){
      if(!remote)throw Object.assign(new Error('url must be a private/local HTTP(S) address.'),{code:'INVALID_INPUT_URL',httpStatus:400,retryable:false});
      if(!request.name||!mediaExtensions.has(path.extname(request.name).toLowerCase()))throw Object.assign(new Error('A supported media name is required for URL input.'),{code:'INVALID_INPUT_NAME',httpStatus:400,retryable:false});
      const size=Number(request.size);if(!Number.isSafeInteger(size)||size<=0)throw Object.assign(new Error('A positive byte size is required for URL input.'),{code:'INVALID_INPUT_SIZE',httpStatus:400,retryable:false});
      const expectedHash=/^[a-f0-9]{64}$/i.test(String(request.sha256||''))?String(request.sha256).toLowerCase():undefined;
      const remoteHash=privateHttpUrl(request.hashUrl);
      return{target:remote.toString(),identity:crypto.createHash('sha256').update(remote.toString()).digest('hex'),name:request.name,size,modified:Number(request.modified)||0,remote:true,sha256:expectedHash,hashUrl:remoteHash&&remoteHash.toString()};
    }
    const source=String(request.source==null?'':request.source),relative=String(request.path||''),file=await resolveMediaFile(source,relative);
    return{target:file.realTarget,identity:file.realTarget,name:path.basename(file.realTarget),size:file.stat.size,modified:file.stat.mtimeMs,cacheKey:file.cacheKey,source,relative,remote:false};
  },
  probe:probeMedia,classify:classifyProbe,
  directOutput:async(job,resolved)=>{
    if(resolved.remote)return{name:job.input.name,size:resolved.size,url:resolved.target,...(resolved.sha256?{sha256:resolved.sha256}:{}),...(resolved.hashUrl?{hashUrl:resolved.hashUrl}:{})};
    const query=`token=${encodeURIComponent(sourceToken)}&source=${encodeURIComponent(resolved.source)}&path=${encodeURIComponent(resolved.relative)}`;
    return{name:job.input.name,size:resolved.size,url:`/media?${query}`,hashUrl:`/api/hash?${query}`,probeUrl:`/api/probe?${query}`};
  },
  preparedOutput:(job,file,base)=>({...base,url:`/prepared/${encodeURIComponent(job.id)}?token=${encodeURIComponent(sourceToken)}`,hashUrl:`/api/prepare/${encodeURIComponent(job.id)}/hash?token=${encodeURIComponent(sourceToken)}`,probeUrl:`/api/prepare/${encodeURIComponent(job.id)}/probe?token=${encodeURIComponent(sourceToken)}`}),
  log:(event,details)=>eventLog(event==='prepare_failed'?'ERROR':event==='prepare_probe_retry_scheduled'?'WARN':'INFO','prepare',event,details),
  // Push preparation status over the already-open TV WebSocket so the TV can
  // demote its 1 Hz GET /api/prepare/:id poll to a recovery path only
  // (sender-protocol 2.2). Field names are a contract with the TV client.
  onUpdate:job=>{
    const payload={type:'prepare-status',id:job.id,state:job.state,progress:job.progress,etaSeconds:job.etaSeconds==null?null:job.etaSeconds,...(job.error?{error:job.error}:{})};
    // A3 (DEFERRED): scoping this to the requesting room needs the prepare API to
    // carry a room identity. The obvious heuristic — correlate job.input.source
    // to sourceOwners — is unsafe: the prepare body's `source` is a media-root
    // index, while sourceOwners keys are device ids from source-info, so a device
    // advertising id "0" would misroute a local-root job's status to the wrong
    // room's TV. Until the client threads its room code into /api/prepare (a TV/
    // phone change, verified on-device), broadcasting is the correct, no-misroute
    // behavior. In practice deployments are single-room, so the blast radius is
    // limited to the extra fan-out, not a cross-session leak.
    for(const room of peers.values())if(room.tv)send(room.tv,payload);
  }
});

// AVPlay photo bridge: Chromium still-image decode on the 2018 TV is capped
// below panel resolution, while AVPlay accepts a Main10/hvc1 UHD MP4. Keep
// this deliberately separate from generic video preparation: a photo always
// becomes one short, all-identical-frame 3840x2160 clip and retains its own
// small, bounded cache and serialized (high-memory) x265 queue.
const imageVideoOutputRoot = path.resolve(brandEnv('IMAGE_VIDEO_DIR') || path.join(prepareOutputRoot, 'image-video'));
const imageVideoManager = new ImageVideoPreparationManager({
  outputRoot:imageVideoOutputRoot,ffmpegPath,ffprobePath,
  concurrency:1,
  queueLimit:boundedInteger(brandEnv('IMAGE_VIDEO_QUEUE'),8,0,64),
  minFreeBytes:boundedInteger(brandEnv('IMAGE_VIDEO_MIN_FREE_BYTES'),512*1024*1024,0,Number.MAX_SAFE_INTEGER),
  maxCacheBytes:boundedInteger(brandEnv('IMAGE_VIDEO_CACHE_BYTES'),2*1024*1024*1024,32*1024*1024,Number.MAX_SAFE_INTEGER),
  maxSourceBytes:boundedInteger(brandEnv('IMAGE_VIDEO_MAX_SOURCE_BYTES'),64*1024*1024,1024*1024,1024*1024*1024),
  timeoutMs:boundedInteger(brandEnv('IMAGE_VIDEO_TIMEOUT_MS'),60*1000,10*1000,5*60*1000),
  validateRemoteUrl:value=>{const parsed=privateHttpUrl(value);return parsed&&parsed.toString();},
  resolveInput:async request=>{
    if(request.url){
      const remote=privateHttpUrl(request.url);
      if(!remote)throw Object.assign(new Error('url must be a private/local HTTP(S) address.'),{code:'INVALID_INPUT_URL',httpStatus:400,retryable:false});
      const inferred=path.basename(remote.pathname),name=String(request.name||inferred||'photo');
      if(!imagePolicy.isImageExtension(path.extname(name).toLowerCase()))throw Object.assign(new Error('A supported image name is required for URL input.'),{code:'INVALID_INPUT_NAME',httpStatus:400,retryable:false});
      const size=Number(request.size)||0;
      if(size<0||!Number.isSafeInteger(size))throw Object.assign(new Error('size must be a positive integer when provided.'),{code:'INVALID_INPUT_SIZE',httpStatus:400,retryable:false});
      return{target:remote.toString(),identity:crypto.createHash('sha256').update(remote.toString()).digest('hex'),name,size,modified:Number(request.modified)||0,remote:true};
    }
    const source=String(request.source==null?'':request.source),relative=String(request.path||''),file=await resolveMediaFile(source,relative);
    if(!isImagePath(file.realTarget))throw Object.assign(new Error('The selected item is not a supported image.'),{code:'INVALID_INPUT_NAME',httpStatus:400,retryable:false});
    const meta=await imageMetadataFor(file).catch(()=>({}));
    return{target:file.realTarget,identity:file.realTarget,name:path.basename(file.realTarget),size:file.stat.size,modified:file.stat.mtimeMs,orientation:meta.orientation,remote:false};
  },
  outputUrl:id=>`/image-video/${encodeURIComponent(id)}?token=${encodeURIComponent(sourceToken)}`,
  log:(event,details)=>eventLog(event==='image_video_failed'?'ERROR':event==='image_video_cache_evicted'||event==='image_video_cache_invalid'?'WARN':'INFO','image-video',event,details)
});

function readJsonBody(req,maxBytes=64*1024) {
  return new Promise((resolve,reject)=>{let raw='',bytes=0,settled=false,tooLarge=false;req.on('data',chunk=>{if(tooLarge)return;bytes+=chunk.length;if(bytes>maxBytes){tooLarge=true;settled=true;raw='';reject(Object.assign(new Error('Request body is too large.'),{httpStatus:413,code:'PAYLOAD_TOO_LARGE'}));return;}raw+=chunk;});req.on('end',()=>{if(settled)return;settled=true;try{const body=JSON.parse(raw||'{}');if(!body||typeof body!=='object'||Array.isArray(body))throw Object.assign(new Error('JSON body must be an object.'),{httpStatus:400,code:'INVALID_BODY'});resolve(body);}catch(error){reject(error&&error.httpStatus?error:Object.assign(new Error('Invalid JSON.'),{httpStatus:400,code:'INVALID_JSON'}));}});req.on('aborted',()=>{if(!settled){settled=true;reject(Object.assign(new Error('Request was aborted.'),{httpStatus:499,code:'REQUEST_ABORTED'}));}});req.on('error',error=>{if(!settled){settled=true;reject(error);}});});
}

function preparationError(res,error) {
  const status=error.httpStatus||500,body=JSON.stringify({error:{code:error.code||'PREPARATION_ERROR',message:error.message||String(error),retryable:error.retryable!==false}});
  res.writeHead(status,{'Content-Type':'application/json','Content-Length':Buffer.byteLength(body),'Cache-Control':'no-store','Access-Control-Allow-Origin':'*',...(status===503?{'Retry-After':'2'}:{})}).end(body);
}

function serveRangeFile(req,res,file,contentType='application/octet-stream',extraHeaders={}) {
  return fs.promises.stat(file).then(stat=>{
    const total=stat.size;let start=0,end=Math.max(0,total-1),status=200;const range=req.headers.range;
    if(range&&total===0)throw Object.assign(new Error('Invalid range'),{httpStatus:416,total});
    if(range){const match=/^bytes=(\d*)-(\d*)$/.exec(range);if(!match||(match[1]===''&&match[2]===''))throw Object.assign(new Error('Invalid range'),{httpStatus:416,total});if(match[1]===''){const suffix=Number(match[2]);if(!Number.isSafeInteger(suffix)||suffix<=0)throw Object.assign(new Error('Invalid range'),{httpStatus:416,total});start=Math.max(0,total-suffix);}else{start=Number(match[1]);if(match[2]!=='')end=Math.min(end,Number(match[2]));}if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start>end||start>=total)throw Object.assign(new Error('Invalid range'),{httpStatus:416,total});status=206;}
    const length=total===0?0:end-start+1,headers={'Content-Type':contentType,'Content-Length':length,'Accept-Ranges':'bytes','Cache-Control':'private, max-age=86400','Access-Control-Allow-Origin':'*',...extraHeaders};if(status===206)headers['Content-Range']=`bytes ${start}-${end}/${total}`;res.writeHead(status,headers);
    return new Promise((resolve,reject)=>{
      let settled=false,bytesSent=0,stream=null;
      const finish=(outcome,error)=>{if(settled)return;settled=true;res.removeListener('finish',onFinish);res.removeListener('close',onClose);if(error)reject(error);else resolve({outcome,bytesSent});};
      const onFinish=()=>finish('complete');
      const onClose=()=>{if(!res.writableFinished){if(stream)stream.destroy();finish('client_aborted');}};
      res.once('finish',onFinish);res.once('close',onClose);
      if(req.method==='HEAD'||total===0){res.end();return;}
      stream=fs.createReadStream(file,{start,end,highWaterMark:256*1024});stream.on('data',chunk=>{bytesSent+=chunk.length;});stream.once('error',error=>{if(!res.headersSent)res.writeHead(500).end();else res.destroy(error);finish('stream_error',error);});stream.pipe(res);
    });
  });
}

function serveConcatenatedFiles(res,files) {
  return new Promise(resolve=>{
    const pending=files.slice();let active=null,settled=false,bytesSent=0,fileErrors=0;
    const finish=outcome=>{if(settled)return;settled=true;if(active)active.destroy();res.removeListener('finish',onFinish);res.removeListener('close',onClose);resolve({outcome,bytesSent,fileErrors});};
    const onFinish=()=>finish(fileErrors?'partial':'complete');
    const onClose=()=>{if(!res.writableFinished)finish('client_aborted');};
    const next=()=>{if(settled)return;const file=pending.shift();if(!file){res.end();return;}active=fs.createReadStream(file);active.on('data',chunk=>{bytesSent+=chunk.length;});active.once('error',()=>{fileErrors++;active=null;next();});active.once('end',()=>{active=null;next();});active.pipe(res,{end:false});};
    res.once('finish',onFinish);res.once('close',onClose);next();
  });
}

// --- In-memory abuse guards (cycle-7 security M2/M5) -------------------------
// Simple per-IP sliding windows; state is process-local and pruned periodically.
// These bound hostile-LAN brute force and log flooding without changing any wire
// contract: legitimate TV/phone traffic stays far below every threshold.
const REGISTER_FAILURE_LIMIT = 10;            // invalid registers per window per IP
const REGISTER_FAILURE_WINDOW_MS = 60 * 1000;
const LOG_INGEST_LIMIT = 30;                  // POST /api/logs per window per IP
const LOG_INGEST_WINDOW_MS = 60 * 1000;
const LOG_INGEST_DAILY_BYTE_CAP = 64 * 1024 * 1024; // accepted body bytes per UTC day
const registerFailures = new Map();           // ip -> { count, windowStart }
const logIngestWindows = new Map();           // ip -> { count, windowStart }
let logIngestDay = '';
let logIngestDayBytes = 0;
function windowCount(map, key, windowMs) {
  const now = Date.now(), entry = map.get(key);
  if (!entry || now - entry.windowStart > windowMs) { map.set(key, { count: 1, windowStart: now }); return 1; }
  entry.count += 1; return entry.count;
}
function registerRateLimited(ip) {
  const entry = registerFailures.get(ip);
  return !!entry && Date.now() - entry.windowStart <= REGISTER_FAILURE_WINDOW_MS && entry.count >= REGISTER_FAILURE_LIMIT;
}
function noteRegisterFailure(ip) { windowCount(registerFailures, ip, REGISTER_FAILURE_WINDOW_MS); }
function logIngestAllowed(ip) { return windowCount(logIngestWindows, ip, LOG_INGEST_WINDOW_MS) <= LOG_INGEST_LIMIT; }
function logIngestDayKey() { return new Date().toISOString().slice(0, 10); }
function logIngestDailyCapExceeded() { return logIngestDay === logIngestDayKey() && logIngestDayBytes >= LOG_INGEST_DAILY_BYTE_CAP; }
function noteLogIngestBytes(bytes) {
  const day = logIngestDayKey();
  if (day !== logIngestDay) { logIngestDay = day; logIngestDayBytes = 0; }
  logIngestDayBytes += bytes;
}
setInterval(() => {
  const now = Date.now();
  for (const [ip, entry] of registerFailures) if (now - entry.windowStart > REGISTER_FAILURE_WINDOW_MS) registerFailures.delete(ip);
  for (const [ip, entry] of logIngestWindows) if (now - entry.windowStart > LOG_INGEST_WINDOW_MS) logIngestWindows.delete(ip);
}, 5 * 60 * 1000).unref();
// -----------------------------------------------------------------------------

function serve(req, res) {
  const parsed = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const context = requestContext(req,parsed);
  res.setHeader('X-Beam-Request-ID',context.requestId);
  res.setHeader('Access-Control-Expose-Headers','X-Beam-Request-ID');
  if(req.method==='OPTIONS'){res.writeHead(204,{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'GET,HEAD,POST,PATCH,DELETE,OPTIONS','Access-Control-Allow-Headers':'Content-Type, X-Beam-Request-ID'}).end();return;}
  // Cycle-7 feature #25: token-gated health/roster endpoint that backs the
  // phone self-test ("where does the chain break?"). Reports liveness, the
  // bound address, and the per-room signaling roster (TV present, sender
  // count, last app-hello version+session, telemetry freshness) without
  // exposing the source token, file paths, or credentials.
  if(parsed.pathname==='/api/health'&&['GET','HEAD'].includes(req.method)){
    if(!tokenMatches(parsed.searchParams.get('token'))){requestLog(context,'health_completed',{status:403});res.writeHead(403,{'Access-Control-Allow-Origin':'*'}).end('Forbidden');return;}
    const now=Date.now(),rooms=[];
    for(const [code,room] of peers){
      rooms.push({code,roomRef:safeCorrelation(code),tvPresent:!!room.tv,senderCount:room.senders.size,
        lastAppHello:room.lastAppHello||null,
        telemetry:{frames:room.telemetryFrames||0,lastAt:room.lastTelemetryAt?new Date(room.lastTelemetryAt).toISOString():null,lastChannel:room.lastTelemetryChannel||null,flowing:!!room.lastTelemetryAt&&now-room.lastTelemetryAt<=60000}});
    }
    const address=server.listening?server.address():null;
    const body=JSON.stringify({ok:true,service:'beanhouse-sender',version:packageVersion,now:new Date(now).toISOString(),uptimeSeconds:Math.round(process.uptime()),
      bound:{host,port:address&&typeof address==='object'?address.port:port},
      discovery:discoveryStatus(),rooms,
      sources:{configured:activeSources().length,sourceDevices:sourceDevices.size}});
    res.writeHead(200,{'Content-Type':'application/json','Content-Length':Buffer.byteLength(body),'Cache-Control':'no-store','Access-Control-Allow-Origin':'*'}).end(req.method==='HEAD'?'':body);
    requestLog(context,'health_completed',{status:200,rooms:rooms.length});
    return;
  }
  // /BeanHouseSender.apk is the primary artifact route; /BeamSender.apk stays
  // live because already-installed phone builds still fetch the old path.
  if(['/BeanHouseSender.apk','/BeamSender.apk'].includes(parsed.pathname)&&['GET','HEAD'].includes(req.method)){
    const downloadName=parsed.pathname.slice(1);
    const configuredApk=String(process.env.BEANHOUSE_APK_PATH||'').trim();
    const apkCandidates=[configuredApk&&path.resolve(configuredApk),path.resolve(__dirname,'../android/build/BeanHouseSender.apk')].filter(Boolean);
    const apk=apkCandidates.find(candidate=>fs.existsSync(candidate))||apkCandidates[apkCandidates.length-1];
    serveRangeFile(req,res,apk,'application/vnd.android.package-archive',{'Content-Disposition':`attachment; filename="${downloadName}"`,'Cache-Control':'no-store'}).then(result=>requestLog(context,'apk_download_completed',{status:res.statusCode,...result})).catch(error=>{const status=error.code==='ENOENT'?404:error.httpStatus||500,headers=status===416&&error.total!=null?{'Content-Range':`bytes */${error.total}`}:{ };if(!res.headersSent)res.writeHead(status,headers).end(status===404?'APK not built':'');requestLog(context,'apk_download_completed',{status,error});});return;
  }
  if(parsed.pathname==='/api/logs'&&req.method==='POST'){
    // Security M5: the shipped TV widget and phone build POST here WITHOUT the
    // source token (desktopUrl('/api/logs') / DiagnosticEndpointPlan URLs carry
    // no token), and the TV cannot be redeployed while off — so requiring the
    // token now would break both clients. Instead: per-IP rate limit + a daily
    // accepted-byte cap. 429 keeps the clients' existing retry/backoff path.
    const ingestIp=req.socket.remoteAddress||'unknown';
    if(!logIngestAllowed(ingestIp)){requestLog(context,'log_batch_rejected',{status:429,reason:'rate_limited'});res.writeHead(429,{'Access-Control-Allow-Origin':'*','Retry-After':'60'}).end('Too many log batches');return;}
    if(logIngestDailyCapExceeded()){requestLog(context,'log_batch_rejected',{status:429,reason:'daily_byte_cap'});res.writeHead(429,{'Access-Control-Allow-Origin':'*','Retry-After':'3600'}).end('Daily log volume exceeded');return;}
    const chunks=[];let bytes=0,tooLarge=false;
    req.on('data',chunk=>{bytes+=chunk.length;if(bytes>2*1024*1024){tooLarge=true;chunks.length=0;return;}chunks.push(chunk);});
    req.on('end',()=>{
      if(tooLarge){requestLog(context,'log_batch_rejected',{status:413,reason:'payload_too_large',bytes});res.writeHead(413,{'Access-Control-Allow-Origin':'*'}).end('Logs too large');return;}
      try{
        const payload=JSON.parse(Buffer.concat(chunks).toString('utf8')||'{}');
        if(!payload||typeof payload!=='object'||Array.isArray(payload)||!Array.isArray(payload.events))throw Object.assign(new Error('Log batch must contain an events array.'),{code:'INVALID_LOG_BATCH'});
        const events=payload.events,accepted=events.slice(0,2000).filter(validCollectedEvent),rejected=events.length-accepted.length,deviceId=String(payload.deviceId||payload.device||'unknown'),sessionId=payload.sessionId==null?undefined:String(payload.sessionId),batchId=payload.batchId==null?undefined:String(payload.batchId);
        const receivedAt=new Date().toISOString();
        const lines=accepted.map(event=>JSON.stringify({...safeLogValue(event),receivedAt,collector:'desktop',collectorDeviceId:safeLogValue(deviceId,'deviceId'),collectorSessionId:safeLogValue(sessionId,'sessionId'),collectorBatchId:safeLogValue(batchId,'batchId')}));
        appendDiagnosticBlockDurable(lines).then(persisted=>{
          if(!persisted){requestLog(context,'log_batch_rejected',{status:507,reason:'persistence_unavailable',submitted:events.length,accepted:0,rejected:events.length,bytes});res.writeHead(507,{'Access-Control-Allow-Origin':'*'}).end('Log storage unavailable');return;}
          noteLogIngestBytes(bytes);
          requestLog(context,'log_batch_collected',{status:204,deviceId,sessionId,batchId,submitted:events.length,accepted:accepted.length,rejected,bytes});
          res.writeHead(204,{'Access-Control-Allow-Origin':'*'}).end();
        });
      }catch(error){requestLog(context,'log_batch_rejected',{status:400,reason:error&&error.code==='INVALID_LOG_BATCH'?'invalid_shape':'invalid_json',bytes,error});res.writeHead(400,{'Access-Control-Allow-Origin':'*'}).end('Invalid logs');}
    });
    req.on('aborted',()=>requestLog(context,'log_batch_rejected',{status:499,reason:'client_aborted',bytes}));
    return;
  }
  if(parsed.pathname==='/api/diagnostics'&&req.method==='GET'){flushDiagnostics();res.writeHead(200,{'Content-Type':'application/x-ndjson','Content-Disposition':'attachment; filename="beanhouse-tv-diagnostics.jsonl"','Cache-Control':'no-store','Access-Control-Allow-Origin':'*'});const files=[diagnosticsPrevious,diagnosticsFile].filter(file=>fs.existsSync(file));serveConcatenatedFiles(res,files).then(result=>requestLog(context,'diagnostics_export_completed',{status:result.outcome==='client_aborted'?499:200,...result}));return;}
  if(parsed.pathname==='/api/image-video'&&req.method==='POST'){
    if(!tokenMatches(parsed.searchParams.get('token'))){requestLog(context,'image_video_request_completed',{status:403});res.writeHead(403).end('Forbidden');return;}
    readJsonBody(req).then(body=>imageVideoManager.submit(body)).then(({job,reused})=>{const status=job.state==='ready'?200:job.state==='failed'?422:job.state==='canceled'?409:202,raw=JSON.stringify(job);res.writeHead(status,{'Content-Type':'application/json','Content-Length':Buffer.byteLength(raw),'Cache-Control':'no-store','Access-Control-Allow-Origin':'*'}).end(raw);requestLog(context,'image_video_request_completed',{status,imageVideoId:job.id,state:job.state,reused,inputKind:job.input.kind});}).catch(error=>{const status=error.httpStatus||500;requestLog(context,'image_video_request_completed',{status,error});preparationError(res,error);});return;
  }
  const imageVideoApiRoute=/^\/api\/image-video\/([^/]+)$/.exec(parsed.pathname);
  if(imageVideoApiRoute){
    if(!tokenMatches(parsed.searchParams.get('token'))){res.writeHead(403).end('Forbidden');return;}
    const id=decodeURIComponent(imageVideoApiRoute[1]);
    if(!imageVideoIdPattern.test(id)){res.writeHead(404).end('Photo-video preparation not found');return;}
    if(req.method==='DELETE'){const job=imageVideoManager.cancel(id);if(!job){res.writeHead(404).end('Photo-video preparation not found');return;}const raw=JSON.stringify(job);res.writeHead(200,{'Content-Type':'application/json','Content-Length':Buffer.byteLength(raw),'Cache-Control':'no-store','Access-Control-Allow-Origin':'*'}).end(raw);requestLog(context,'image_video_cancel_completed',{status:200,imageVideoId:id,state:job.state});return;}
    if(!['GET','HEAD'].includes(req.method)){res.writeHead(405,{'Allow':'GET, HEAD, DELETE'}).end();return;}
    const job=imageVideoManager.get(id);if(!job){res.writeHead(404).end('Photo-video preparation not found');return;}const raw=JSON.stringify(job);res.writeHead(200,{'Content-Type':'application/json','Content-Length':Buffer.byteLength(raw),'Cache-Control':'no-store','Access-Control-Allow-Origin':'*'}).end(req.method==='HEAD'?'':raw);if(shouldLogSampled(`image-video-status:${id}:${job.state}`))requestLog(context,'image_video_status_completed',{status:200,imageVideoId:id,state:job.state});return;
  }
  const imageVideoStreamRoute=/^\/image-video\/([^/]+)$/.exec(parsed.pathname);
  if(imageVideoStreamRoute){
    if(!tokenMatches(parsed.searchParams.get('token'))){res.writeHead(403).end();return;}
    if(!['GET','HEAD'].includes(req.method)){res.writeHead(405,{'Allow':'GET, HEAD'}).end();return;}
    const id=decodeURIComponent(imageVideoStreamRoute[1]);
    if(!imageVideoIdPattern.test(id)||!path.resolve(imageVideoOutputRoot,id).startsWith(imageVideoOutputRoot+path.sep)){requestLog(context,'image_video_stream_completed',{status:403,imageVideoId:id,outcome:'rejected_id'});res.writeHead(403).end();return;}
    const prepared=imageVideoManager.preparedFile(id);if(!prepared){res.writeHead(404).end('Prepared photo video unavailable');return;}
    if(!path.resolve(prepared.file).startsWith(imageVideoOutputRoot+path.sep)){requestLog(context,'image_video_stream_completed',{status:403,imageVideoId:id,outcome:'rejected_path'});res.writeHead(403).end();return;}
    const releasePin=imageVideoManager.pin(id);serveRangeFile(req,res,prepared.file,'video/mp4').then(result=>requestLog(context,'image_video_stream_completed',{status:res.statusCode,imageVideoId:id,size:prepared.output.size,...result})).catch(error=>{const status=error.httpStatus||500,headers=status===416&&error.total!=null?{'Content-Range':`bytes */${error.total}`,'Accept-Ranges':'bytes','Cache-Control':'private, max-age=86400'}:{ };if(!res.headersSent)res.writeHead(status,headers).end();requestLog(context,'image_video_stream_completed',{status,imageVideoId:id,error});}).finally(releasePin);return;
  }
  if(parsed.pathname==='/api/prepare'&&req.method==='POST'){
    if(!tokenMatches(parsed.searchParams.get('token'))){requestLog(context,'prepare_request_completed',{status:403});res.writeHead(403).end('Forbidden');return;}
    readJsonBody(req).then(body=>preparationManager.submit({...body,inputUrl:body.url||body.inputUrl},{awaitProbe:false})).then(({job,reused})=>{const status=job.state==='failed'?(preparationManager.httpStatusFor(job.id)||422):(job.state==='ready'||reused?200:202),raw=JSON.stringify(job);res.writeHead(status,{'Content-Type':'application/json','Content-Length':Buffer.byteLength(raw),'Cache-Control':'no-store','Access-Control-Allow-Origin':'*'}).end(raw);requestLog(context,'prepare_request_completed',{status,preparationId:job.id,state:job.state,reused,inputKind:job.input&&job.input.source==null?'url':'catalog'});}).catch(error=>{requestLog(context,'prepare_request_completed',{status:error.httpStatus||500,error});preparationError(res,error);});return;
  }
  const prepareRoute=/^\/api\/prepare\/([^/]+)(?:\/(hash|probe))?$/.exec(parsed.pathname);
  if(prepareRoute){
    if(!tokenMatches(parsed.searchParams.get('token'))){res.writeHead(403).end('Forbidden');return;}
    const id=decodeURIComponent(prepareRoute[1]),detail=prepareRoute[2];
    if(req.method==='DELETE'&&!detail){const job=preparationManager.cancel(id);if(!job){res.writeHead(404).end('Preparation not found');return;}const raw=JSON.stringify(job);res.writeHead(200,{'Content-Type':'application/json','Content-Length':Buffer.byteLength(raw),'Cache-Control':'no-store','Access-Control-Allow-Origin':'*'}).end(raw);requestLog(context,'prepare_cancel_completed',{status:200,preparationId:id,state:job.state});return;}
    if(!['GET','HEAD'].includes(req.method)){res.writeHead(405,{'Allow':'GET, HEAD, DELETE'}).end();return;}
    const job=preparationManager.get(id);if(!job){res.writeHead(404).end('Preparation not found');return;}
    if(detail==='hash'){
      if(job.state!=='ready'||!job.output||!job.output.sha256){res.writeHead(409,{'Cache-Control':'no-store'}).end('Hash is not ready');return;}
      const raw=JSON.stringify({algorithm:'sha256',sha256:job.output.sha256,size:job.output.size});res.writeHead(200,{'Content-Type':'application/json','Content-Length':Buffer.byteLength(raw),'Cache-Control':'private, max-age=86400','Access-Control-Allow-Origin':'*'}).end(req.method==='HEAD'?'':raw);return;
    }
    if(detail==='probe'){
      const probe=preparationManager.probeFor(id);if(!probe){res.writeHead(409,{'Cache-Control':'no-store'}).end('Probe is not ready');return;}
      const raw=JSON.stringify(probe);res.writeHead(200,{'Content-Type':'application/json','Content-Length':Buffer.byteLength(raw),'Cache-Control':'private, max-age=86400','Access-Control-Allow-Origin':'*'}).end(req.method==='HEAD'?'':raw);return;
    }
    const raw=JSON.stringify(job);res.writeHead(200,{'Content-Type':'application/json','Content-Length':Buffer.byteLength(raw),'Cache-Control':'no-store','Access-Control-Allow-Origin':'*'}).end(req.method==='HEAD'?'':raw);if(shouldLogSampled(`prepare-status:${id}:${job.state}`))requestLog(context,'prepare_status_completed',{status:200,preparationId:id,state:job.state});return;
  }
  const preparedRoute=/^\/prepared\/([^/]+)$/.exec(parsed.pathname);
  if(preparedRoute){
    if(!tokenMatches(parsed.searchParams.get('token'))||!['GET','HEAD'].includes(req.method)){res.writeHead(403).end();return;}
    const id=decodeURIComponent(preparedRoute[1]);
    // Security H2: enforce the id shape on the SERVE path (not just listing) and
    // re-resolve under the prepared root before any stat/stream, independent of
    // whatever preparedFile() returns.
    if(!preparedIdPattern.test(id)||!path.resolve(prepareOutputRoot,id).startsWith(prepareOutputRoot+path.sep)){requestLog(context,'prepared_media_completed',{status:403,preparationId:id,outcome:'rejected_id'});res.writeHead(403).end();return;}
    const prepared=preparationManager.preparedFile(id);if(!prepared){res.writeHead(404).end('Prepared media unavailable');return;}
    if(!path.resolve(prepared.file).startsWith(prepareOutputRoot+path.sep)){requestLog(context,'prepared_media_completed',{status:403,preparationId:id,outcome:'rejected_path'});res.writeHead(403).end();return;}
    // F2: pin the prepared file for the life of the stream so a concurrent
    // prepare's cache eviction cannot rm() it out from under an active seek.
    const releasePin=preparationManager.pin(id);
    const extension=path.extname(prepared.file).toLowerCase();serveRangeFile(req,res,prepared.file,mediaMime[extension]||'application/octet-stream').then(result=>requestLog(context,'prepared_media_completed',{status:res.statusCode,preparationId:id,size:prepared.output.size,...result})).catch(error=>{const status=error.httpStatus||500,headers=status===416&&error.total!=null?{'Content-Range':`bytes */${error.total}`}:{ };if(!res.headersSent)res.writeHead(status,headers).end();requestLog(context,'prepared_media_completed',{status,preparationId:id,error});}).finally(releasePin);return;
  }
  if (parsed.pathname === '/api/devices') {
    if(!tokenMatches(parsed.searchParams.get('token'))){requestLog(context,'devices_list_completed',{status:403});res.writeHead(403).end('Forbidden');return;}
    (async()=>{
      const active=activeSources(),availabilities=await Promise.all(active.map(entry=>sourceAvailability(entry)));
      const configuredCount=active.length,sourceCount=availabilities.filter(item=>item.available).length,devices=[{id:'desktop',name:os.hostname(),type:'computer',online:true,available:sourceCount>0,status:sourceCount+' of '+configuredCount+' shared folder'+(configuredCount===1?'':'s')+' available'}].concat(Array.from(sourceDevices.values()));
      res.writeHead(200, {'Content-Type':'application/json','Cache-Control':'no-store','Access-Control-Allow-Origin':'*'});
      res.end(JSON.stringify(devices));requestLog(context,'devices_list_completed',{status:200,count:devices.length,online:devices.filter(device=>device.online!==false).length});
    })().catch(error=>{if(!res.headersSent)res.writeHead(500).end();requestLog(context,'devices_list_completed',{status:500,error});});return;
  }
  if (parsed.pathname === '/api/sources') {
    if(!tokenMatches(parsed.searchParams.get('token'))){requestLog(context,'sources_list_completed',{status:403});res.writeHead(403).end('Forbidden');return;}
    Promise.all(activeSources().map(async entry=>({id:entry.id,name:entry.name,type:'computer',...(await sourceAvailability(entry))}))).then(sources=>{
      res.writeHead(200, {'Content-Type':'application/json','Cache-Control':'no-store','Access-Control-Allow-Origin':'*'});
      res.end(JSON.stringify(sources));requestLog(context,'sources_list_completed',{status:200,count:sources.length});
    }).catch(error=>{if(!res.headersSent)res.writeHead(500).end();requestLog(context,'sources_list_completed',{status:500,error});});return;
  }
  if(parsed.pathname==='/api/source-roots/validate'&&req.method==='POST'){
    if(!sourceAdminAuthorized(req,parsed)){jsonResponse(res,403,{error:{code:'FORBIDDEN',message:'Open this page on the desktop or provide the source token.'}});requestLog(context,'source_root_validate_completed',{status:403});return;}
    readJsonBody(req).then(body=>validateSourcePath(body.path)).then(result=>{jsonResponse(res,200,{valid:true,...result});requestLog(context,'source_root_validate_completed',{status:200});}).catch(error=>sourceApiError(res,error,context,'source_root_validate_completed'));return;
  }
  if(parsed.pathname==='/api/source-roots'){
    if(!sourceAdminAuthorized(req,parsed)){jsonResponse(res,403,{error:{code:'FORBIDDEN',message:'Open this page on the desktop or provide the source token.'}});requestLog(context,'source_roots_request_completed',{status:403});return;}
    if(req.method==='GET'){const includeRemoved=parsed.searchParams.get('includeRemoved')==='true';Promise.all(sourceRegistry.sources.filter(entry=>includeRemoved||!entry.removedAt).map(async entry=>({...(await publicSource(entry,{fresh:true})),removedAt:entry.removedAt||null}))).then(items=>{jsonResponse(res,200,{version:1,sources:items});requestLog(context,'source_roots_list_completed',{status:200,count:items.length,available:items.filter(item=>item.available).length});}).catch(error=>sourceApiError(res,error,context,'source_roots_list_completed'));return;}
    if(req.method==='POST'){
      readJsonBody(req).then(async body=>{
        const validated=await validateSourcePath(body.path);
        if(sourceRegistry.sources.some(entry=>!entry.removedAt&&(entry.realPath===validated.realPath||entry.path===validated.path)))throw sourceError('That folder is already shared.','SOURCE_PATH_DUPLICATE',409);
        const now=new Date().toISOString(),entry={id:nextSourceId(),name:cleanSourceName(body.name,path.basename(validated.path)||validated.path),path:validated.path,realPath:validated.realPath,createdAt:now,updatedAt:now,origin:'browser'};
        commitSourceRegistry(sourceRegistry.sources.concat(entry));return entry;
      }).then(async entry=>{jsonResponse(res,201,{source:await publicSource(entry)});requestLog(context,'source_root_add_completed',{status:201,sourceId:entry.id});}).catch(error=>sourceApiError(res,error,context,'source_root_add_completed'));return;
    }
    res.writeHead(405,{'Allow':'GET, POST'}).end();return;
  }
  const sourceRootRoute=/^\/api\/source-roots\/([^/]+)(?:\/(rescan))?$/.exec(parsed.pathname);
  if(sourceRootRoute){
    if(!sourceAdminAuthorized(req,parsed)){jsonResponse(res,403,{error:{code:'FORBIDDEN',message:'Open this page on the desktop or provide the source token.'}});requestLog(context,'source_root_mutation_completed',{status:403});return;}
    const id=decodeURIComponent(sourceRootRoute[1]),action=sourceRootRoute[2];
    if(action==='rescan'&&req.method==='POST'){rescanSource(id).then(async lastScan=>{jsonResponse(res,200,{source:await publicSource(sourceSnapshot(id)),lastScan});requestLog(context,'source_root_rescan_completed',{status:200,sourceId:id,files:lastScan.files,directories:lastScan.directories,truncated:lastScan.truncated});}).catch(error=>sourceApiError(res,error,context,'source_root_rescan_completed'));return;}
    if(!action&&req.method==='PATCH'){
      readJsonBody(req).then(body=>{const current=sourceSnapshot(id);if(!current)throw sourceError('Shared folder not found.','SOURCE_NOT_FOUND',404);const now=new Date().toISOString();commitSourceRegistry(sourceRegistry.sources.map(entry=>entry.id===id?{...entry,name:cleanSourceName(body.name),updatedAt:now}:entry));return sourceSnapshot(id);}).then(async entry=>{jsonResponse(res,200,{source:await publicSource(entry)});requestLog(context,'source_root_rename_completed',{status:200,sourceId:id});}).catch(error=>sourceApiError(res,error,context,'source_root_rename_completed'));return;
    }
    if(!action&&req.method==='DELETE'){
      try{const current=sourceSnapshot(id);if(!current)throw sourceError('Shared folder not found.','SOURCE_NOT_FOUND',404);const now=new Date().toISOString();commitSourceRegistry(sourceRegistry.sources.map(entry=>entry.id===id?{...entry,removedAt:now,updatedAt:now}:entry));clearSourceCaches(current.realPath);jsonResponse(res,200,{removed:true,id});requestLog(context,'source_root_remove_completed',{status:200,sourceId:id});}catch(error){sourceApiError(res,error,context,'source_root_remove_completed');}return;
    }
    res.writeHead(405,{'Allow':action?'POST':'PATCH, DELETE'}).end();return;
  }
  if (parsed.pathname === '/api/browse') {
    if(!tokenMatches(parsed.searchParams.get('token'))){requestLog(context,'source_catalog_completed',{status:403});res.writeHead(403).end('Forbidden');return;}
    const source = String(parsed.searchParams.get('source')||''), relative = parsed.searchParams.get('path') || '';
    const offset = Math.max(0, Number(parsed.searchParams.get('offset')) || 0);
    const limit = Math.min(200, Math.max(1, Number(parsed.searchParams.get('limit')) || 60));
    const queryText=String(parsed.searchParams.get('q')||'').trim().slice(0,100),query=queryText.toLocaleLowerCase();
    let view;
    try{view=SourceCatalogView.catalogView({media:parsed.searchParams.get('media')||'all',sort:parsed.searchParams.get('sort')||'name',order:parsed.searchParams.get('order')||'asc'});}
    catch(error){jsonResponse(res,400,{error:{code:error.code,message:error.message}});requestLog(context,'source_catalog_completed',{status:400,query:queryText||undefined,error});return;}
    const snapshot=sourceSnapshot(source);
    if (!snapshot) { requestLog(context,'source_catalog_completed',{status:404,sourceId:String(source)});res.writeHead(404).end('Source unavailable'); return; }
    const root=snapshot.realPath, target=path.resolve(root,relative);
    if (target!==root&&!target.startsWith(root+path.sep)) { requestLog(context,'source_catalog_completed',{status:403,sourceId:String(source),relativePath:relative});res.writeHead(403).end('Forbidden'); return; }
    (async()=>{
      // One readdir per unique directory, shared across every video entry on
      // the page (perf audit 3.4: adjacentSubtitlesFor used to re-read the
      // same parent directory once per video).
      const listingCache=new Map();
      const listDirectory=directory=>{let pending=listingCache.get(directory);if(!pending){pending=fs.promises.readdir(directory,{withFileTypes:true});listingCache.set(directory,pending);}return pending;};
      let eligible,searchMeta={visited:0,truncated:false};
      if(query){searchMeta=await searchCatalogSnapshot(root,target,query);const matches=searchMeta.matches.map(rel=>({name:path.basename(rel),relative:rel,type:isImagePath(rel)?'image':'video'}));eligible=await fullCatalogView(root,target,matches,view,false,'search\0'+query);}
      else{eligible=await fullCatalogView(root,target,await directoryCatalogSnapshot(root,target,listDirectory),view,true,'browse');}
      const page=eligible.slice(offset,offset+limit),entries=await Promise.all(page.map(async item=>item.type==='directory'?{name:item.name,path:item.relative,type:'directory'}:item.type==='image'?catalogImageEntry(root,source,item.relative,parsed.origin).catch(()=>null):catalogVideoEntry(root,source,item.relative,parsed.origin,listDirectory).catch(()=>null))),result=entries.filter(Boolean),body={source:String(source),path:relative,parent:relative?path.dirname(relative)==='.'?'':path.dirname(relative):null,query:queryText,media:view.media,sort:view.sort,order:view.order,offset,limit,total:eligible.length,hasMore:offset+limit<eligible.length,truncated:!!searchMeta.truncated,entries:result};
      res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'private, max-age=15','Access-Control-Allow-Origin':'*'});res.end(JSON.stringify(body));requestLog(context,'source_catalog_completed',{status:200,sourceId:String(source),relativePath:relative,query:queryText||undefined,media:view.media,sort:view.sort,order:view.order,offset,limit,total:eligible.length,returned:result.length,images:result.filter(entry=>entry.type==='image').length,videos:result.filter(entry=>entry.type==='video').length,directories:result.filter(entry=>entry.type==='directory').length,hasMore:body.hasMore,visited:searchMeta.visited,truncated:body.truncated});
    })().catch(error=>{requestLog(context,'source_catalog_completed',{status:404,sourceId:String(source),relativePath:relative,query:queryText||undefined,error});res.writeHead(404).end('Unavailable');});return;
  }
  if (parsed.pathname === '/subtitle') {
    if(!tokenMatches(parsed.searchParams.get('token'))||!['GET','HEAD'].includes(req.method)){res.writeHead(403).end();return;}
    const source=String(parsed.searchParams.get('source')||''),relative=parsed.searchParams.get('path')||'',extension=path.extname(relative).toLowerCase(),contentType=extension==='.vtt'?'text/vtt; charset=utf-8':'text/plain; charset=utf-8';
    resolveSubtitleFile(source,relative).then(async file=>{
      // SRT content validation happens here (mtime-cached) now that the
      // catalog no longer reads subtitle bodies at browse time.
      if(path.extname(file.realTarget).toLowerCase()==='.srt'){
        // A8: surface the specific validation reason instead of a generic 422 so
        // the user learns why a subtitle was rejected rather than it vanishing.
        try{await validateSrtFile(file.realTarget);}catch(error){throw Object.assign(new Error(error.message||'Subtitle failed validation'),{httpStatus:422,publicMessage:error.message});}
      }
      return serveRangeFile(req,res,file.realTarget,contentType);
    }).then(result=>requestLog(context,'subtitle_completed',{status:res.statusCode,sourceId:String(source),relativePath:relative,...result})).catch(error=>{const status=error.httpStatus||404,headers=status===416&&error.total!=null?{'Content-Range':`bytes */${error.total}`}:{ };if(!res.headersSent)res.writeHead(status,headers).end(status===404?'Subtitle unavailable':status===422&&error.publicMessage?error.publicMessage:'');requestLog(context,'subtitle_completed',{status,sourceId:String(source),relativePath:relative,error});});return;
  }
  if (parsed.pathname === '/api/probe') {
    if(!tokenMatches(parsed.searchParams.get('token'))||!['GET','HEAD'].includes(req.method)){res.writeHead(403).end();return;}
    const source=String(parsed.searchParams.get('source')||''),relative=parsed.searchParams.get('path')||'';
    resolveMediaFile(source,relative).then(file=>{
      return probeMedia(file.realTarget,file.realTarget,file.cacheKey).then(raw=>({...raw,compatibility:classifyProbe(raw,{fileName:file.realTarget})}));
    }).then(result=>{const body=JSON.stringify(result);res.writeHead(200,{'Content-Type':'application/json','Content-Length':Buffer.byteLength(body),'Cache-Control':'private, max-age=300','Access-Control-Allow-Origin':'*'});res.end(req.method==='HEAD'?'':body);requestLog(context,'source_probe_completed',{status:200,sourceId:String(source),relativePath:relative,...probeWork.snapshot()});}).catch(error=>{const status=error.httpStatus||422,headers={'Cache-Control':'no-store','Access-Control-Allow-Origin':'*'};if(error.retryAfter)headers['Retry-After']=String(error.retryAfter);res.writeHead(status,headers).end(status===503?'Probe service busy':'Could not inspect media');requestLog(context,status===503?'probe_overloaded':'source_probe_completed',{status,sourceId:String(source),relativePath:relative,...probeWork.snapshot(),error});});return;
  }
  if (parsed.pathname === '/api/hash') {
    if(!tokenMatches(parsed.searchParams.get('token'))||!['GET','HEAD'].includes(req.method)){res.writeHead(403).end();return;}
    const source=String(parsed.searchParams.get('source')||''),relative=parsed.searchParams.get('path')||'';
    resolveMediaFile(source,relative).then(file=>hashFor(file).then(sha256=>({file,sha256}))).then(({file,sha256})=>{const body=JSON.stringify({algorithm:'sha256',sha256,size:file.stat.size});res.writeHead(200,{'Content-Type':'application/json','Content-Length':Buffer.byteLength(body),'Cache-Control':'private, max-age=300','Access-Control-Allow-Origin':'*'});res.end(req.method==='HEAD'?'':body);requestLog(context,'source_hash_completed',{status:200,sourceId:String(source),relativePath:relative,size:file.stat.size,...hashWork.snapshot()});}).catch(error=>{const status=error.httpStatus||422,headers={'Cache-Control':'no-store','Access-Control-Allow-Origin':'*'};if(error.retryAfter)headers['Retry-After']=String(error.retryAfter);res.writeHead(status,headers).end(status===503?'Hash service busy':'Could not hash media');requestLog(context,status===503?'hash_overloaded':'source_hash_completed',{status,sourceId:String(source),relativePath:relative,...hashWork.snapshot(),error});});return;
  }
  if (parsed.pathname === '/thumbnail') {
    if(!tokenMatches(parsed.searchParams.get('token'))||!['GET','HEAD'].includes(req.method)){requestLog(context,'thumbnail_completed',{status:403,outcome:'rejected'});res.writeHead(403).end();return;}
    const source=String(parsed.searchParams.get('source')||''),relative=parsed.searchParams.get('path')||'';
    resolveMediaFile(source,relative).then(file=>{
      // cacheKey is realpath+mtime+size: a ready-made validator, so revisited
      // pages cost 304s instead of new extractions.
      const etag=`"${crypto.createHash('sha1').update(file.cacheKey).digest('hex')}"`;
      const ifNoneMatch=String(req.headers['if-none-match']||'');
      if(ifNoneMatch&&(ifNoneMatch==='*'||ifNoneMatch.split(',').map(value=>value.trim().replace(/^W\//,'')).includes(etag))){
        res.writeHead(304,{'ETag':etag,'Cache-Control':'private, max-age=86400','Access-Control-Allow-Origin':'*'}).end();
        requestLog(context,'thumbnail_completed',{status:304,sourceId:String(source),relativePath:relative,outcome:'not_modified',...thumbnailWork.snapshot()});
        return null;
      }
      // Prime image metadata so the orientation transpose is available even
      // when the grid requests the thumbnail before any catalog browse.
      return (isImagePath(file.realTarget)?imageMetadataFor(file).catch(()=>({})):Promise.resolve())
        .then(()=>thumbnailFor(file)).then(({image,outcome})=>({image,outcome,etag}));
    }).then(result=>{if(!result)return;const{image,outcome,etag}=result;res.writeHead(200,{'Content-Type':'image/jpeg','Content-Length':image.length,'ETag':etag,'Cache-Control':'private, max-age=86400','Access-Control-Allow-Origin':'*'});res.end(req.method==='HEAD'?'':image);requestLog(context,'thumbnail_completed',{status:200,sourceId:String(source),relativePath:relative,outcome,bytes:image.length,...thumbnailWork.snapshot()});}).catch(error=>{const status=error.httpStatus||404,headers={'Cache-Control':'no-store','Access-Control-Allow-Origin':'*'};if(error.retryAfter)headers['Retry-After']=String(error.retryAfter);res.writeHead(status,headers).end(status===503?'Thumbnail service busy':'');requestLog(context,status===503?'thumbnail_overloaded':'thumbnail_completed',{status,sourceId:String(source),relativePath:relative,outcome:status===503?'overloaded':'failed',...thumbnailWork.snapshot(),error});});return;
  }
  if (parsed.pathname === '/media') {
    const source=String(parsed.searchParams.get('source')||''),relative=parsed.searchParams.get('path')||'',transferId=String(parsed.searchParams.get('transferId')||req.headers['x-beam-transfer-id']||''),transferRef=safeCorrelation(transferId);
    let logged=false,bytesSent=0,start=0,end=-1,total=0,status=0;
    const complete=(outcome,error)=>{if(logged)return;logged=true;requestLog(context,'source_media_completed',{status,sourceId:String(source),relativePath:relative,transferId,transferRef,outcome,rangeStart:end>=0?start:undefined,rangeEnd:end>=0?end:undefined,totalBytes:total,plannedBytes:end>=start?end-start+1:0,bytesSent,error});};
    if(!tokenMatches(parsed.searchParams.get('token'))||!['GET','HEAD'].includes(req.method)){status=403;res.writeHead(status).end();complete('rejected');return;}
    const serveOriginalMedia=(file,contentType)=>{
      total=file.stat.size;start=0;end=total-1;status=200;
      const range=req.headers.range;
      if(range){
        const match=/^bytes=(\d*)-(\d*)$/.exec(range);
        if(!match||(match[1]===''&&match[2]===''))throw Object.assign(new Error('Invalid range'),{httpStatus:416});
        if(match[1]===''){const suffix=Number(match[2]);if(!Number.isSafeInteger(suffix)||suffix<=0)throw Object.assign(new Error('Invalid suffix range'),{httpStatus:416});start=Math.max(0,total-suffix);}
        else{start=Number(match[1]);if(match[2]!=='')end=Math.min(end,Number(match[2]));}
        if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start>end||start>=total)throw Object.assign(new Error('Unsatisfiable range'),{httpStatus:416});
        status=206;
      }
      const headers={'Content-Type':contentType,'Content-Length':end-start+1,'Accept-Ranges':'bytes','Cache-Control':'no-store','Access-Control-Allow-Origin':'*'};
      if(status===206)headers['Content-Range']=`bytes ${start}-${end}/${total}`;
      res.writeHead(status,headers);
      if(req.method==='HEAD'){res.end();complete('complete');return;}
      // 256 KB read chunks quarter the read syscall count for multi-GB streams.
      const stream=fs.createReadStream(file.realTarget,{start,end,highWaterMark:256*1024});
      stream.on('data',chunk=>{bytesSent+=chunk.length;});
      stream.on('error',error=>{if(!res.headersSent){status=500;res.writeHead(status).end();}else res.destroy(error);complete('stream_error',error);});
      res.on('finish',()=>complete('complete'));
      res.on('close',()=>{if(!res.writableFinished){stream.destroy();complete('client_aborted');}});
      stream.pipe(res);
    };
    resolveMediaFile(source,relative).then(async file=>{
      const extension=path.extname(file.realTarget).toLowerCase();
      if(!imagePolicy.isImageExtension(extension)){serveOriginalMedia(file,mediaMime[extension]||'application/octet-stream');return;}
      // Images (IMAGE-VIEWING.md §1): ?fit=auto|4k routes through the quality
      // policy — original bytes when TV-decodable and long edge <= 4096, else a
      // 3840 long-edge lanczos JPEG with EXIF orientation baked. No fit param =
      // raw original bytes (legacy consumers, downloads).
      let meta={};
      try{meta=await imageMetadataFor(file);}catch(error){debugLog('images','image_metadata_read_failed',{relativePath:relative,error});}
      const fitParam=String(parsed.searchParams.get('fit')||'');
      const decision=imagePolicy.decideFit({extension,fit:fitParam,width:meta.width,height:meta.height});
      eventLog('INFO','images','image_fit_policy',{requestId:context.requestId,path:parsed.pathname,sourceId:String(source),relativePath:relative,fit:fitParam||'off',mode:decision.mode,reason:decision.reason,width:meta.width||0,height:meta.height||0,orientation:meta.orientation||1,sizeBytes:file.stat.size});
      if(decision.mode!=='fit'){serveOriginalMedia(file,imagePolicy.imageMime(extension));return;}
      const etag=`"${crypto.createHash('sha1').update(file.cacheKey+':fit:'+decision.targetLongEdge).digest('hex')}"`;
      const ifNoneMatch=String(req.headers['if-none-match']||'');
      if(ifNoneMatch&&(ifNoneMatch==='*'||ifNoneMatch.split(',').map(value=>value.trim().replace(/^W\//,'')).includes(etag))){
        status=304;res.writeHead(304,{'ETag':etag,'Cache-Control':'private, max-age=86400','Access-Control-Allow-Origin':'*'}).end();complete('fit_not_modified');return;
      }
      const {image,outcome}=await panelFitFor(file,meta);
      status=200;total=image.length;start=0;end=image.length-1;
      res.writeHead(200,{'Content-Type':'image/jpeg','Content-Length':image.length,'ETag':etag,'Cache-Control':'private, max-age=86400','Access-Control-Allow-Origin':'*'});
      if(req.method==='HEAD'){res.end();complete('fit_'+outcome);return;}
      res.end(image);bytesSent=image.length;
      eventLog('INFO','images','image_fit_completed',{requestId:context.requestId,path:parsed.pathname,sourceId:String(source),relativePath:relative,outcome,bytes:image.length,targetLongEdge:decision.targetLongEdge});
      complete('fit_'+outcome);
    }).catch(error=>{
      status=error.httpStatus||(/Source unavailable|Not found/.test(error.message)?404:/Forbidden/.test(error.message)?403:500);
      const headers=status===416&&total?{'Content-Range':`bytes */${total}`}:{ };
      if(!res.headersSent)res.writeHead(status,headers).end();complete(status===416?'range_rejected':'failed',error);
    });
    return;
  }
  if (req.url.split('?')[0] === '/speed-test.bin') {
    const total = 16 * 1024 * 1024;
    const block = Buffer.alloc(256 * 1024);
    let sent = 0;
    res.writeHead(200, {
      'Content-Type': 'application/octet-stream', 'Content-Length': total,
      'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*'
    });
    function pump() {
      while (sent < total) {
        const length = Math.min(block.length, total - sent);
        sent += length;
        if (!res.write(length === block.length ? block : block.subarray(0, length))) {
          res.once('drain', pump); return;
        }
      }
      res.end();
    }
    pump(); return;
  }
  const requestPath = req.url === '/' ? '/index.html' : req.url.split('?')[0];
  const fullPath = path.resolve(publicRoot, '.' + requestPath);
  if (!fullPath.startsWith(publicRoot + path.sep)) {
    res.writeHead(403).end('Forbidden'); return;
  }
  // Static assets: stat+stream+ETag+max-age instead of buffering whole files
  // with no-store (sender-protocol 3.5; the 2 MB mascot PNG was re-downloaded
  // on every browser-sender page load).
  fs.promises.stat(fullPath).then(stat => {
    if (!stat.isFile()) throw Object.assign(new Error('Not found'), { code: 'ENOENT' });
    const etag = `"${stat.size.toString(16)}-${Math.round(stat.mtimeMs).toString(16)}"`;
    const headers = {
      'Content-Type': mime[path.extname(fullPath)] || 'application/octet-stream',
      'Cache-Control': 'private, max-age=300', 'ETag': etag, 'X-Content-Type-Options': 'nosniff'
    };
    const ifNoneMatch = String(req.headers['if-none-match'] || '');
    if (ifNoneMatch && (ifNoneMatch === '*' || ifNoneMatch.split(',').map(value => value.trim().replace(/^W\//, '')).includes(etag))) { res.writeHead(304, headers).end(); return; }
    headers['Content-Length'] = stat.size;
    res.writeHead(200, headers);
    if (req.method === 'HEAD') { res.end(); return; }
    const stream = fs.createReadStream(fullPath);
    stream.once('error', error => res.destroy(error));
    res.once('close', () => { if (!res.writableFinished) stream.destroy(); });
    stream.pipe(res);
  }).catch(() => { res.writeHead(404).end('Not found'); });
}

function validCode(value) { return typeof value === 'string' && /^[A-Z0-9]{6}$/.test(value); }
function slot(code) { if (!peers.has(code)) peers.set(code, { tv: null, senders: new Set(), transfers: new Map(), signalSender: null, appCommandRoutes: new Map() }); return peers.get(code); }
// Controller latency must be measured on one clock. Device wall clocks can drift by
// seconds, so retain a bounded server-monotonic CID ledger through both TV acks.
const MAX_APP_COMMAND_ROUTES = 256;
function appCommandRouteKey(targetConnectionId,cid) { return `${targetConnectionId}\u0000${cid}`; }
function elapsedMonotonicMs(started,finished=process.hrtime.bigint()) { return Math.round(Number(finished-started)/1e3)/1e3; }
function rememberAppCommandRoute(room,key,trace) {
  const existing=room.appCommandRoutes.get(key);
  if(existing){existing.routeAttempts++;existing.lastRoutedAt=trace.lastRoutedAt;return existing;}
  while(room.appCommandRoutes.size>=MAX_APP_COMMAND_ROUTES)room.appCommandRoutes.delete(room.appCommandRoutes.keys().next().value);
  room.appCommandRoutes.set(key,trace);return trace;
}
// A7: a slow/stalled peer accumulates unsent frames in bufferedAmount because we
// send with no callback and no drain check; the 1 Hz telemetry + prepare-status
// fan-out keeps queueing into a socket that isn't draining until the 30 s ping
// watchdog finally reaps it. Drop frames once the buffer is backed up (the
// now-playing/telemetry feeds are last-value, so a dropped frame self-heals) and
// terminate a hopelessly wedged peer rather than let memory grow unbounded.
const WS_BACKPRESSURE_DROP_BYTES = 4 * 1024 * 1024;
const WS_BACKPRESSURE_TERMINATE_BYTES = 16 * 1024 * 1024;
// A4: bound client-controlled roster/transfer growth. A single sender advertises
// a handful of sources and runs a few transfers; these caps stop a misbehaving or
// hostile peer from growing sourceDevices/room.transfers without limit (the source
// roster is otherwise retained up to 24 h after disconnect and is re-fanned to the
// TV on every source-request, so a bloated roster is also an amplification vector).
const MAX_SOURCE_ID_LENGTH = 128;
const MAX_SOURCES_PER_SENDER = 32;
const MAX_TRANSFERS_PER_SENDER = 16;
function send(socket, payload) {
  if (!socket || socket.readyState !== WebSocket.OPEN) return false;
  const buffered = socket.bufferedAmount || 0;
  if (buffered > WS_BACKPRESSURE_TERMINATE_BYTES) {
    if (shouldLogSampled(`ws-backpressure-terminate:${socket.connectionId}`)) eventLog('WARN','signal','ws_backpressure_terminate',{connectionId:socket.connectionId,role:socket.role,bufferedBytes:buffered});
    try { socket.terminate(); } catch {}
    return false;
  }
  if (buffered > WS_BACKPRESSURE_DROP_BYTES) {
    if (shouldLogSampled(`ws-backpressure-drop:${socket.connectionId}`)) eventLog('WARN','signal','ws_backpressure_drop',{connectionId:socket.connectionId,role:socket.role,bufferedBytes:buffered});
    return false;
  }
  socket.send(JSON.stringify(payload)); return true;
}
function sendMany(sockets,payload) { let delivered=0;for(const socket of sockets)if(send(socket,payload))delivered++;return delivered; }
function isRoomMember(room,socket) { return socket.role==='tv'?room.tv===socket:socket.role==='sender'&&room.senders.has(socket); }
function onlySender(room) { return room.senders.size===1?room.senders.values().next().value:null; }
function clean(socket) {
  if (!socket.code || !peers.has(socket.code)) return;
  const room = peers.get(socket.code);
  if(!isRoomMember(room,socket))return;
  let peerNotified=0;
  if(socket.role==='tv'){
    room.tv=null;room.appCommandRoutes.clear();peerNotified=sendMany(room.senders,{type:'peer-left',role:'tv'});
  }else{
    room.senders.delete(socket);if(room.signalSender===socket)room.signalSender=null;
    for(const [key,trace] of room.appCommandRoutes)if(trace.targetConnectionId===socket.connectionId)room.appCommandRoutes.delete(key);
    for(const [transferId,owner] of room.transfers)if(owner===socket)room.transfers.delete(transferId);
    for(const [id,owner] of sourceOwners){
      if(owner!==socket)continue;sourceOwners.delete(id);const source=sourceDevices.get(id);if(!source)continue;
      const offline={...source,online:false,status:'Offline'};sourceDevices.set(id,offline);sourceOfflineAt.set(id,Date.now());const delivered=send(room.tv,{type:'source-info',source:offline});eventLog('INFO','device','device_offline',{deviceId:id,deviceName:source.name||'unnamed',connectionId:socket.connectionId,delivered});
    }
    peerNotified=send(room.tv,{type:'peer-left',role:'sender',senderConnectionId:socket.connectionId,remainingSenders:room.senders.size})?1:0;
  }
  eventLog('INFO','signal','peer_removed',{role:socket.role,connectionId:socket.connectionId,roomRef:safeCorrelation(socket.code),peerNotified,remainingSenders:room.senders.size});
  if (!room.tv && room.senders.size===0) peers.delete(socket.code);
}

const server = http.createServer(serve);
// AVPlay issues Range bursts separated by playback gaps that routinely exceed
// Node's 5 s keep-alive default; keep sockets open across seek pauses
// (sender-protocol 3.2). headersTimeout must stay above keepAliveTimeout.
server.keepAliveTimeout = 65000;
server.headersTimeout = 70000;
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 1024 * 1024 });

// --- LAN discovery (cycle-7 feature #24) -------------------------------------
// Advertise this server over mDNS/DNS-SD (_beanhouse._tcp) so phones discover
// it instead of hardcoding an IP. Optional and fail-soft: BEANHOUSE_DISCOVERY=0
// (or legacy BEAMTV_DISCOVERY=0) disables it, and any socket failure is logged
// and ignored — the server keeps serving. Contract lives in discovery.js and
// docs/cycle7-fable-hardening/IMPL-sender-features.md.
const discoveryDisabled = /^(0|off|false|no)$/i.test(String(brandEnv('DISCOVERY') || ''));
let discoveryResponder = null;
function discoveryStatus() {
  return { enabled: !discoveryDisabled, serviceType: discoveryServiceType.replace(/\.local$/, ''), state: discoveryResponder ? discoveryResponder.state() : (discoveryDisabled ? 'disabled' : 'stopped') };
}
server.on('listening', () => {
  if (discoveryDisabled) { eventLog('INFO', 'discovery', 'discovery_disabled', {}); return; }
  try {
    const address = server.address();
    discoveryResponder = createDiscoveryResponder({
      port: address && typeof address === 'object' ? address.port : port,
      instanceName: brandEnv('DISCOVERY_NAME'),
      log: (level, event, details) => eventLog(level, 'discovery', event, details)
    });
    discoveryResponder.start();
  } catch (error) { eventLog('WARN', 'discovery', 'discovery_start_failed', { error }); discoveryResponder = null; }
});
server.on('close', () => { if (discoveryResponder) { try { discoveryResponder.stop(); } catch {} discoveryResponder = null; } });
// -----------------------------------------------------------------------------


wss.on('connection', socket => {
  socket.connectionId = Math.random().toString(36).slice(2, 9);
  socket.openedAt = Date.now();
  eventLog('INFO','signal','socket_opened',{connectionId:socket.connectionId,remoteAddress:socket._socket.remoteAddress});
  socket.isAlive = true;
  socket.on('pong', () => { socket.isAlive = true; });
  socket.on('message', raw => {
    // A6: contain any throw in the routing/relay body (a wedged socket send, an
    // unexpected shape slipping past a guard) so one malformed frame cannot crash
    // the signaling server for every connected client.
    try {
    let message;
    try { message = JSON.parse(raw.toString()); } catch(error) { eventLog('WARN','signal','message_rejected',{connectionId:socket.connectionId,reason:'invalid_json',bytes:raw.length,error});send(socket, { type: 'error', message: 'Invalid JSON' }); return; }
    if (!message || typeof message !== 'object' || Array.isArray(message)) { eventLog('WARN','signal','message_rejected',{connectionId:socket.connectionId,reason:'invalid_shape',bytes:raw.length});send(socket,{type:'error',message:'Invalid message'});return; }
    if (message.type === 'register') {
      const role = message.role;
      const code = String(message.code || '').toUpperCase();
      // Security M2: per-IP throttle on invalid registers so a hostile LAN device
      // cannot brute-force 6-char room codes through the WS control plane.
      const remoteAddress = socket._socket.remoteAddress || 'unknown';
      if (registerRateLimited(remoteAddress)) { eventLog('WARN','signal','peer_registration_rejected',{role,connectionId:socket.connectionId,reason:'rate_limited'});send(socket, { type: 'error', message: 'Too many pairing attempts. Wait a minute and retry.' }); return; }
      if (!validCode(code) || !['tv', 'sender'].includes(role)) { noteRegisterFailure(remoteAddress);eventLog('WARN','signal','peer_registration_rejected',{role,connectionId:socket.connectionId,reason:'invalid_request'});send(socket, { type: 'error', message: 'Invalid pairing request' }); return; }
      if(socket.code&&(socket.code!==code||socket.role!==role))clean(socket);socket.code = code; socket.role = role;
      const room = slot(code);
      if(role==='tv'){
        if(room.tv&&room.tv!==socket){
          // The replaced socket never reaches clean() as a room member (room.tv is
          // reassigned below), so senders would otherwise never learn the old TV died
          // and their telemetry seq high-water marks would freeze the now-playing
          // mirror (cycle-7 network H1). Tell them explicitly before the swap.
          room.tv.close(4001,'Replaced by a new TV connection');
          const peerNotified=sendMany(room.senders,{type:'peer-left',role:'tv'});
          eventLog('INFO','signal','tv_replaced',{roomRef:safeCorrelation(code),connectionId:socket.connectionId,peerNotified});
        }
        // A newly registered TV (fresh or a replacement) starts with an empty retained cache so a
        // late-joining sender can never be replayed a departed TV's stale now-playing.
        room.appCommandRoutes.clear();room.telemetryCache={};room.lastAppHelloFrame=null;
        room.tv=socket;
      }else room.senders.add(socket);
      send(socket, { type: 'registered', code, role });
      eventLog('INFO','signal','peer_registered',{role,roomRef:safeCorrelation(code),connectionId:socket.connectionId,remoteAddress:socket._socket.remoteAddress,senderCount:room.senders.size});
      if(role==='tv'&&room.senders.size){const tvNotified=send(socket,{type:'peer-ready',role:'sender'});const sendersNotified=sendMany(room.senders,{type:'peer-ready',role:'tv'});eventLog('INFO','signal','peer_ready_fanout',{trigger:'tv_registered',roomRef:safeCorrelation(code),connectionId:socket.connectionId,tvNotified,sendersNotified,senderCount:room.senders.size});}
      // Every sender join nudges the TV (not just the first): the TV re-emits app-hello on
      // peer-ready, and hello has no server-side cache, so a late-joining phone would
      // otherwise never receive one and its remote panel would stay disabled forever.
      else if(role==='sender'&&room.tv){const senderNotified=send(socket,{type:'peer-ready',role:'tv'});const tvNotified=send(room.tv,{type:'peer-ready',role:'sender'});
        // Replay the retained last-value state (last app-hello + last frame per telemetry channel)
        // to THIS joining sender only — no broadcast, no dependency on the TV being responsive. A
        // phone connecting while a movie is paused now mirrors the current now-playing immediately.
        let retainedReplayed=0;
        if(room.lastAppHelloFrame&&send(socket,room.lastAppHelloFrame))retainedReplayed++;
        if(room.telemetryCache)for(const ch of Object.keys(room.telemetryCache)){if(send(socket,room.telemetryCache[ch]))retainedReplayed++;}
        eventLog('INFO','signal','peer_ready_fanout',{trigger:'sender_registered',roomRef:safeCorrelation(code),connectionId:socket.connectionId,tvNotified,senderNotified,retainedReplayed,tvHelloSeen:!!room.tv.appHello,tvAppSession:room.tv.appHello?room.tv.appHello.session:undefined});}
      else debugLog('signal','peer_ready_skipped',{role,roomRef:safeCorrelation(code),connectionId:socket.connectionId,reason:role==='tv'?'no_senders_in_room':'no_tv_in_room',senderCount:room.senders.size,tvConnected:!!room.tv});
      return;
    }
    if (!socket.code || !socket.role) { send(socket, { type: 'error', message: 'Register first' }); return; }
    const room = peers.get(socket.code);
    if(!room||!isRoomMember(room,socket)){eventLog('WARN','signal','message_rejected',{connectionId:socket.connectionId,role:socket.role,reason:'stale_connection',messageType:message.type});send(socket,{type:'error',message:'Connection is no longer active'});return;}
    if (message.type === 'signal') {
      if (!message.data || typeof message.data !== 'object' || Array.isArray(message.data)) { eventLog('WARN','signal','message_rejected',{connectionId:socket.connectionId,role:socket.role,reason:'invalid_signal_shape'});send(socket,{type:'error',message:'Invalid signal message'});return; }
      let target,targetConnectionId;
      if(socket.role==='sender'){
        room.signalSender=socket;target=room.tv;targetConnectionId=socket.connectionId;
      }else{
        const requested=message.targetConnectionId==null?'':String(message.targetConnectionId);
        if(requested)target=Array.from(room.senders).find(candidate=>candidate.connectionId===requested)||null;
        else target=room.signalSender&&room.senders.has(room.signalSender)?room.signalSender:onlySender(room);
        targetConnectionId=target&&target.connectionId;
      }
      const envelope={type:'signal',from:socket.role,data:message.data};
      if(socket.role==='sender')envelope.senderConnectionId=socket.connectionId;
      const delivered=send(target,envelope);
      eventLog(delivered?'INFO':'WARN','signal','signal_routed',{role:socket.role,targetRole:socket.role==='tv'?'sender':'tv',connectionId:socket.connectionId,targetConnectionId,requestedTargetConnectionId:message.targetConnectionId==null?undefined:String(message.targetConnectionId),delivered});
    }
    if (message.type === 'transfer-preflight' || message.type === 'transfer-preflight-result' || message.type === 'http-offer' || message.type === 'transfer-status' || message.type === 'transfer-control' || message.type === 'transfer-ack') {
      const transferId=message.transferId==null?'':String(message.transferId);let target=null,rejected=false;
      if(socket.role==='sender'){
        const owner=transferId?room.transfers.get(transferId):null;
        if(message.type==='http-offer'||message.type==='transfer-preflight'){
          // A4: cap the transfer id length and the number of unacked transfers a
          // single sender can hold open, so a sender that never acks (or spoofs
          // many transferIds) cannot grow room.transfers without bound.
          const isNewTransfer=!room.transfers.has(transferId);
          const ownedTransfers=isNewTransfer?Array.from(room.transfers.values()).filter(o=>o===socket).length:0;
          if(!transferId||transferId.length>MAX_SOURCE_ID_LENGTH||owner&&owner!==socket)rejected=true;
          else if(isNewTransfer&&ownedTransfers>=MAX_TRANSFERS_PER_SENDER){rejected=true;eventLog('WARN','transfer','transfer_rejected_cap',{connectionId:socket.connectionId,ownedTransfers,limit:MAX_TRANSFERS_PER_SENDER});}
          else room.transfers.set(transferId,socket);
        }else if(owner&&owner!==socket)rejected=true;
        if(!rejected)target=room.tv;
      }else target=transferId&&room.transfers.get(transferId)||onlySender(room);
      const delivered=!rejected&&send(target,message);
      if(delivered&&socket.role==='sender'&&message.type==='transfer-ack'&&transferId&&room.transfers.get(transferId)===socket)room.transfers.delete(transferId);
      const progressSpam=message.type==='transfer-status'&&message.state==='progress';
      if(!progressSpam||shouldLogSampled(`transfer-progress:${transferId}:${delivered?'delivered':'undelivered'}`))eventLog(delivered?'INFO':'WARN','transfer','transfer_message_routed',{messageType:message.type,role:socket.role,targetRole:socket.role==='tv'?'sender':'tv',connectionId:socket.connectionId,targetConnectionId:target&&target.connectionId,transferId,transferRef:safeCorrelation(transferId),requestId:message.requestId==null?undefined:String(message.requestId),state:message.state,action:message.action,file_name:message.name,size:Number(message.size)||undefined,received:Number(message.received)||0,total:Number(message.total)||0,rejected,delivered});
      if(rejected)send(socket,{type:'error',message:'Transfer belongs to another sender'});
    }
    if (message.type === 'source-info' || message.type === 'source-request') {
      let registryDelivered=0,peerDelivered=0,rejected=false;
      if(message.type==='source-info'){
        if(socket.role!=='sender'||!message.source||message.source.id==null)rejected=true;
        else{
          const id=String(message.source.id);
          // A4: validate the id length and cap distinct sources per sender so a
          // hostile sender cannot flood the roster with thousands of ids that
          // then persist up to 24 h and re-fan to the TV on every source-request.
          const owned=socket.ownedSources||(socket.ownedSources=new Set());
          if(id.length===0||id.length>MAX_SOURCE_ID_LENGTH||(!owned.has(id)&&owned.size>=MAX_SOURCES_PER_SENDER)){rejected=true;eventLog('WARN','device','source_rejected_cap',{connectionId:socket.connectionId,ownedSources:owned.size,limit:MAX_SOURCES_PER_SENDER,idLength:id.length});}
          else{
            const routeResult=reconcilePhoneCatalogRoute(message.source,socket._socket.remoteAddress);
            const registeredSource=routeResult.source;
            const routedMessage={...message,source:registeredSource};
            if(message.source.type==='phone')eventLog(routeResult.telemetry.outcome==='unavailable'?'WARN':'INFO','device','phone_catalog_route_evaluated',{deviceId:id,connectionId:socket.connectionId,...routeResult.telemetry});
            owned.add(id);sourceDevices.set(id,registeredSource);sourceOwners.set(id,socket);if(registeredSource.online!==false)sourceOfflineAt.delete(id);else sourceOfflineAt.set(id,Date.now());peerDelivered=send(room.tv,routedMessage)?1:0;eventLog('INFO','device','device_advertised',{deviceId:id,deviceName:registeredSource.name||'unnamed',online:registeredSource.online!==false,available:registeredSource.available!==false,connectionId:socket.connectionId,catalogRouteOutcome:message.source.type==='phone'?routeResult.telemetry.outcome:undefined});
          }
        }
      }else if(socket.role!=='tv')rejected=true;
      else{
        peerDelivered=sendMany(room.senders,message);
        const request=message;
        (async()=>{
          let sent=0;
          for(const entry of activeSources()){
            const availability=await sourceAvailability(entry);
            if(send(socket,{type:'source-info',source:{id:entry.id,name:entry.name,type:'computer',online:true,available:availability.available,status:availability.status}}))sent++;
          }
          for(const source of sourceDeviceRoster())if(send(socket,{type:'source-info',source}))sent++;
          eventLog(peerDelivered||sent?'INFO':'WARN','source','source_request_routed',{role:socket.role,connectionId:socket.connectionId,requestId:request.requestId==null?undefined:String(request.requestId),registryDelivered:sent,peerDelivered,rejected:false});
        })().catch(error=>eventLog('WARN','source','source_request_failed',{connectionId:socket.connectionId,error}));
        return;
      }
      eventLog(!rejected&&(peerDelivered||registryDelivered)?'INFO':'WARN','source',message.type==='source-info'?'source_registration_routed':'source_request_routed',{role:socket.role,connectionId:socket.connectionId,deviceId:message.source&&message.source.id,requestId:message.requestId==null?undefined:String(message.requestId),registryDelivered,peerDelivered,rejected});
      if(rejected)send(socket,{type:'error',message:'Invalid source message'});
    }
    if (message.type === 'navigation-audit-request' || message.type === 'navigation-audit-result') {
      const requestId=message.requestId==null?'':String(message.requestId).slice(0,128);
      let target=null,rejected=false;
      if(message.type==='navigation-audit-request'){
        const auditCommands=['reset-home','ambient-reset','ambient-next','ambient-pause','ambient-resume'];
        if(socket.role!=='sender'||!requestId||message.command&&!auditCommands.includes(message.command)||navigationAuditOwner&&String(message.auditOwner||'')!==navigationAuditOwner)rejected=true;
        else target=room.tv;
      }else{
        const targetConnectionId=message.targetConnectionId==null?'':String(message.targetConnectionId);
        if(socket.role!=='tv'||!requestId||!targetConnectionId||!message.snapshot||typeof message.snapshot!=='object'||Array.isArray(message.snapshot))rejected=true;
        else target=Array.from(room.senders).find(candidate=>candidate.connectionId===targetConnectionId)||null;
      }
      const envelope=message.type==='navigation-audit-request'?{type:message.type,requestId,senderConnectionId:socket.connectionId,command:message.command||undefined}:{type:message.type,requestId,snapshot:message.snapshot};
      const delivered=!rejected&&send(target,envelope);
      eventLog(delivered?'INFO':'WARN','navigation','audit_message_routed',{messageType:message.type,role:socket.role,connectionId:socket.connectionId,targetConnectionId:target&&target.connectionId,requestId,rejected,delivered});
      if(rejected)send(socket,{type:'error',message:'Invalid navigation audit message'});
    }
    // App-level control plane (docs/control-panel/app-control-protocol.md §9). Mirrors
    // navigation-audit routing. No command-name whitelist: new commands never require a
    // server bump. The returns matter — they prevent fall-through into later branches.
    if (message.type === 'app-command') {                 // phone -> TV
      const routeStarted=process.hrtime.bigint();
      const cid = String(message.cid || '').slice(0, 128);
      const rejected = !cid || socket.role !== 'sender' || typeof message.name !== 'string';
      const envelope = { type: 'app-command', cid, name: message.name, args: message.args, senderConnectionId: socket.connectionId, ts: message.ts };
      const delivered = !rejected && send(room.tv, envelope);
      const tvHello = room.tv && room.tv.appHello;
      let trace=null;
      if(delivered){const key=appCommandRouteKey(socket.connectionId,cid);trace=rememberAppCommandRoute(room,key,{started:routeStarted,lastRoutedAt:routeStarted,routeAttempts:1,targetConnectionId:socket.connectionId,cid,name:message.name,receivedAckAt:null});}
      eventLog(delivered ? 'INFO' : 'WARN', 'appcontrol', 'app_command_routed', { role: socket.role, connectionId: socket.connectionId, roomRef: safeCorrelation(socket.code), cid, name: message.name, rejected, delivered, serverPhase:'phone_received_tv_queued', routeAttempts:trace?trace.routeAttempts:0, tvBufferedBytes:room.tv?room.tv.bufferedAmount||0:0, tvConnected: !!room.tv, tvHelloSeen: !!tvHello, tvAppSession: tvHello ? tvHello.session : undefined, tvAppVersion: tvHello ? tvHello.version : undefined });
      if (rejected) send(socket, { type: 'error', message: 'Invalid app-command' });
      return;
    }
    if (message.type === 'app-ack') {                     // TV -> the commanding phone
      const ackAt=process.hrtime.bigint(),cid=String(message.cid||'').slice(0,128),targetConnectionId=String(message.targetConnectionId||'');
      const target = socket.role === 'tv' && Array.from(room.senders).find(candidate => candidate.connectionId === targetConnectionId);
      const delivered = !!target && send(target, message);
      const key=appCommandRouteKey(targetConnectionId,cid),trace=room.appCommandRoutes.get(key),phase=String(message.phase||'');
      const routeToAckMs=trace?elapsedMonotonicMs(trace.started,ackAt):null;
      let receivedToTerminalMs=null;
      if(trace&&phase==='received'&&!trace.receivedAckAt)trace.receivedAckAt=ackAt;
      else if(trace&&phase!=='received'&&trace.receivedAckAt)receivedToTerminalMs=elapsedMonotonicMs(trace.receivedAckAt,ackAt);
      const ackDetails={cid,targetConnectionId,roomRef:safeCorrelation(socket.code),phase,code:message.code,delivered,traceFound:!!trace,serverRouteToAckMs:routeToAckMs,serverReceivedToTerminalMs:receivedToTerminalMs,routeAttempts:trace?trace.routeAttempts:0,tvBufferedBytes:socket.bufferedAmount||0,phoneBufferedBytes:target?target.bufferedAmount||0:0};
      // The terminal phase/code is the whole "why did my tap do nothing" answer
      // (applied / ignored:not-playing / unsupported / failed). Successful phases
      // stay at INFO because their same-clock deltas are the latency ground truth.
      if (!delivered) eventLog('WARN', 'appcontrol', 'app_ack_undelivered', ackDetails);
      else eventLog('INFO', 'appcontrol', 'app_ack_routed', ackDetails);
      if(phase!=='received')room.appCommandRoutes.delete(key);
      return;
    }
    if ((message.type === 'app-telemetry' || message.type === 'app-hello') && socket.role === 'tv') {
      const fanout = sendMany(room.senders, message);     // TV -> all phones
      if (message.type === 'app-hello') {
        // Health roster bookkeeping (feature #25): remember the last hello and
        // telemetry per room so GET /api/health can report where the app-control
        // chain breaks (TV connected but legacy app / hello lost / telemetry stalled).
        room.lastAppHello = {
          appVersion: message.app && message.app.version != null ? String(message.app.version).slice(0, 32) : null,
          protocolVersion: message.protocol && Number.isFinite(Number(message.protocol.version)) ? Number(message.protocol.version) : null,
          session: message.session == null ? null : String(message.session).slice(0, 128),
          at: new Date().toISOString()
        };
        // Remember the hello on the TV socket: (a) legacy widgets emit telemetry
        // but never hello — the watchdog below makes that one-glance obvious;
        // (b) the boot session + app version become correlation context for every
        // later app-command/app-ack log on this room.
        // Retained last-value cache: a genuinely new TV app session (boot-id changed) invalidates
        // any cached now-playing/queue/etc; a mere re-hello for a new sender keeps the same session
        // and must PRESERVE the cache (that is exactly the state the joiner needs replayed).
        if (socket.appHello && socket.appHello.session !== String(message.session || '')) room.telemetryCache = {};
        room.lastAppHelloFrame = message;
        socket.appHello = { session: String(message.session || ''), version: message.app && message.app.version ? String(message.app.version) : '', protocol: message.protocol && message.protocol.version };
        socket.appTelemetry = { seq: {}, session: socket.appHello.session, frames: 0, noHelloWarned: false };
        eventLog('INFO', 'appcontrol', 'app_hello_relayed', { connectionId: socket.connectionId, roomRef: safeCorrelation(socket.code), appSession: socket.appHello.session || undefined, legacyNoSession: !message.session, appVersion: socket.appHello.version, protocolVersion: socket.appHello.protocol, senderCount: room.senders.size, fanout });
      } else {
        room.telemetryFrames = (room.telemetryFrames || 0) + 1;
        room.lastTelemetryAt = Date.now();
        room.lastTelemetryChannel = message.channel == null ? null : String(message.channel).slice(0, 32);
        const watch = socket.appTelemetry || (socket.appTelemetry = { seq: {}, session: '', frames: 0, noHelloWarned: false });
        watch.frames++;
        const channel = String(message.channel || ''), seq = Number(message.seq) || 0, session = String(message.session || '');
        if (session !== watch.session) { eventLog('INFO', 'appcontrol', 'telemetry_session_changed', { connectionId: socket.connectionId, roomRef: safeCorrelation(socket.code), previousSession: watch.session || undefined, appSession: session || undefined }); watch.session = session; watch.seq = {}; room.telemetryCache = {}; }
        const last = watch.seq[channel] || 0;
        if (seq > 0 && last > 0 && seq !== last + 1 && shouldLogSampled(`telemetry-seq:${socket.connectionId}:${channel}`)) eventLog('WARN', 'appcontrol', 'telemetry_seq_gap', { connectionId: socket.connectionId, roomRef: safeCorrelation(socket.code), channel, seq, lastSeq: last, missed: seq - last - 1, appSession: session || undefined });
        if (seq > last) watch.seq[channel] = seq;
        // Retain the latest frame per channel so a sender that joins later (e.g. while playback is
        // PAUSED, when the TV emits nothing) can be replayed the current state instead of a blank
        // mirror. Bounded to guard a misbehaving TV that invents unbounded channel names.
        if (channel) { const cache = room.telemetryCache || (room.telemetryCache = {}); if (cache[channel] || Object.keys(cache).length < 16) cache[channel] = message; }
        // Legacy-app detector (the hard-to-root-cause bug): telemetry flowing
        // with no hello ever seen on this connection means the TV runs an old
        // widget — the phone's remote panel will stay gated off forever.
        if (!socket.appHello && !watch.noHelloWarned && watch.frames >= 5) { watch.noHelloWarned = true; eventLog('WARN', 'appcontrol', 'telemetry_without_hello', { connectionId: socket.connectionId, roomRef: safeCorrelation(socket.code), frames: watch.frames, appSession: session || undefined, hint: 'TV app is emitting telemetry but never sent app-hello; likely a legacy widget predating the app-control handshake' }); }
        if (shouldLogSampled(`telemetry-relay:${socket.connectionId}:${channel}`, 10000)) debugLog('appcontrol', 'app_telemetry_relayed', { connectionId: socket.connectionId, roomRef: safeCorrelation(socket.code), channel, seq, senderCount: room.senders.size, fanout, appSession: session || undefined });
      }
      return;
    }
    if (message.type === 'app-telemetry' || message.type === 'app-hello') {
      // Previously dropped silently: a phone (or misbehaving peer) sending TV-only
      // frames looked identical to "TV never helloed" in the logs.
      eventLog('WARN', 'appcontrol', 'app_frame_rejected', { messageType: message.type, role: socket.role, connectionId: socket.connectionId, roomRef: safeCorrelation(socket.code), reason: 'wrong_role' });
      return;
    }
    if (message.type === 'diagnostic' && socket.role === 'tv') {
      eventLog('INFO','diagnostic','tv_diagnostic',{connectionId:socket.connectionId,test:message.test,bytes:message.bytes,seconds:message.seconds,mbps:message.mbps,error:message.error});
    }
    } catch (error) {
      eventLog('ERROR','signal','message_handler_threw',{connectionId:socket.connectionId,role:socket.role,error});
      try { send(socket,{type:'error',message:'Internal error'}); } catch {}
    }
  });
  socket.on('close', (code,reason) => { eventLog('INFO','signal','socket_closed',{connectionId:socket.connectionId,role:socket.role,roomRef:socket.code?safeCorrelation(socket.code):undefined,closeCode:code,reason:String(reason||''),connectedMs:socket.openedAt?Date.now()-socket.openedAt:undefined,appSession:socket.appHello?socket.appHello.session:undefined});clean(socket); });
  socket.on('error', error => { eventLog('ERROR','signal','socket_error',{connectionId:socket.connectionId,role:socket.role,error});clean(socket); });
});

setInterval(() => {
  wss.clients.forEach(socket => {
    if (!socket.isAlive) { eventLog('WARN','signal','socket_terminated_no_pong',{connectionId:socket.connectionId,role:socket.role,roomRef:socket.code?safeCorrelation(socket.code):undefined,connectedMs:socket.openedAt?Date.now()-socket.openedAt:undefined});socket.terminate(); return; }
    socket.isAlive = false; socket.ping();
    // Dead-link watchdog food for the TV (cycle-7 network M1): browser JS never
    // sees protocol-level pings, so the TV also gets an app-level tick it can use
    // as an inbound-silence watchdog. Unknown types fall through the TV's message
    // switch harmlessly, so this is backward compatible with older widgets.
    if (socket.role === 'tv') send(socket, { type: 'tick' });
  });
}, 30000).unref();

StructuredLog.installProcessUnhandled(process,input=>eventLog(input.severity,input.component,input.event,{operation:input.operation,error:input.error}));
let shutdownPromise=null;
function gracefulShutdown(signal){
  if(shutdownPromise)return shutdownPromise;
  eventLog('INFO','server','shutdown_started',{signal});
  const force=setTimeout(()=>{eventLog('ERROR','server','shutdown_forced',{signal});process.exit(1);},10000);force.unref();
  shutdownPromise=(async()=>{
    for(const socket of wss.clients)try{socket.close(1001,'Service restarting');}catch{}
    await Promise.all([preparationManager.shutdown(),imageVideoManager.shutdown()]);
    await new Promise(resolve=>{if(!server.listening){resolve();return;}server.close(()=>resolve());});
    clearTimeout(force);eventLog('INFO','server','shutdown_complete',{signal});
    await closeDiagnostics();
  })().then(()=>process.exit(0)).catch(error=>{eventLog('ERROR','server','shutdown_failed',{signal,error});closeDiagnostics().finally(()=>process.exit(1));});
  return shutdownPromise;
}
process.once('SIGTERM',()=>gracefulShutdown('SIGTERM'));
process.once('SIGINT',()=>gracefulShutdown('SIGINT'));
Promise.all([preparationManager.ready,imageVideoManager.ready]).then(()=>{
  if(shutdownPromise)return;
  server.listen(port, host, () => {
    // Server identity block (stale-server-code bug): version + source mtime +
    // pid + the LAN addresses clients could be dialing, all in one line, so
    // "is the running server the code on disk / the host the phone dialed"
    // is answerable from the first log line.
    let sourceMtime='';try{sourceMtime=fs.statSync(__filename).mtime.toISOString();}catch{}
    let pkgVersion='';try{pkgVersion=JSON.parse(fs.readFileSync(path.join(__dirname,'package.json'),'utf8')).version||'';}catch{}
    const lanAddresses=[];try{for(const list of Object.values(os.networkInterfaces()))for(const iface of list||[])if(iface.family==='IPv4'&&!iface.internal)lanAddresses.push(iface.address);}catch{}
    eventLog('INFO','server','server_ready',{url:`http://${host}:${port}`,host,port,lanAddresses,version:pkgVersion,sourceMtime,pid:process.pid,nodeVersion:process.version,debugLogging:debugLoggingEnabled,mediaRoots:activeSources().length,recoveredPreparations:preparationManager.jobs.size});
  });
}).catch(error=>{eventLog('ERROR','server','preparation_restore_failed',{error});process.exitCode=1;});
