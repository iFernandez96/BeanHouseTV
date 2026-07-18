#!/usr/bin/env node
'use strict';

const fs=require('fs');
const path=require('path');
const WebSocket=require('ws');

const TV_HOST=String(process.env.BEANHOUSE_TV_HOST||'').trim();
const AUDIT_URL=process.env.BEANHOUSE_AUDIT_URL||'ws://127.0.0.1:8787/ws';
const PAIR_CODE=process.env.BEANHOUSE_PAIR_CODE||'DIRECT';
const AUDIT_OWNER=process.env.BEANHOUSE_AUDIT_OWNER||'';
const REMOTE_NAME=process.env.SAMSUNG_REMOTE_NAME||'CodexRemote';
const REMOTE_TOKEN_FILE=path.resolve(__dirname,'..','.samsung-remote-token');
let REMOTE_TOKEN=process.env.SAMSUNG_REMOTE_TOKEN||readRemoteToken();
const STEP_DELAY=Math.max(150,Number(process.env.BEANHOUSE_AUDIT_STEP_DELAY)||550);
const REMOTE_READY_DELAY=Math.max(1400,Number(process.env.BEANHOUSE_AUDIT_REMOTE_READY_DELAY)||2200);
const requestTimeoutMs=5000;

function usage(){
  console.error('Usage: node tools/tv-navigation-audit.js <run-label> [KEY_DOWN KEY_RIGHT ...]');
  process.exit(2);
}

function delay(ms){return new Promise(resolve=>setTimeout(resolve,ms));}
function readRemoteToken(){try{return fs.readFileSync(REMOTE_TOKEN_FILE,'utf8').trim();}catch{return '';}}
function saveRemoteToken(token){fs.writeFileSync(REMOTE_TOKEN_FILE,String(token),{mode:0o600});try{fs.chmodSync(REMOTE_TOKEN_FILE,0o600);}catch{}}
function safeName(value){return String(value||'audit').replace(/[^a-z0-9_-]+/gi,'-').replace(/^-+|-+$/g,'').toLowerCase()||'audit';}
function escapeXml(value){return String(value==null?'':value).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[char]));}
function openSocket(url,options){return new Promise((resolve,reject)=>{const socket=new WebSocket(url,options);const timer=setTimeout(()=>{socket.terminate();reject(new Error(`Timed out connecting to ${url}`));},requestTimeoutMs);socket.once('open',()=>{clearTimeout(timer);resolve(socket);});socket.once('error',error=>{clearTimeout(timer);reject(error);});});}
function remoteUrl(token){return `wss://${TV_HOST}:8002/api/v2/channels/samsung.remote.control?name=${encodeURIComponent(Buffer.from(REMOTE_NAME).toString('base64'))}${token?`&token=${encodeURIComponent(token)}`:''}`;}
async function openRemoteSocket(){const socket=await openSocket(remoteUrl(REMOTE_TOKEN),{rejectUnauthorized:false});if(REMOTE_TOKEN)return socket;REMOTE_TOKEN=await new Promise((resolve,reject)=>{const timer=setTimeout(()=>{socket.terminate();reject(new Error('Approve CodexRemote on the TV to finish the one-time navigation harness pairing.'));},20000);const onMessage=raw=>{let message;try{message=JSON.parse(raw.toString());}catch{return;}const token=message&&message.event==='ms.channel.connect'&&message.data&&message.data.token;if(!token)return;clearTimeout(timer);socket.off('message',onMessage);resolve(String(token));};socket.on('message',onMessage);});saveRemoteToken(REMOTE_TOKEN);return socket;}

function snapshotSvg(snapshot,caption){
  const viewport=snapshot.viewport||{width:1920,height:1080};
  const width=Math.max(1,Number(viewport.width)||1920),height=Math.max(1,Number(viewport.height)||1080);
  const controls=Array.isArray(snapshot.controls)?snapshot.controls:[];
  const palette={sidebar:'#7c5cff',content:'#2bb7a9',header:'#d68d28',footer:'#777',modal:'#db4f78',player:'#e74747',unknown:'#888'};
  const boxes=controls.map(control=>{const rect=control.rect||{},color=control.focused?'#ffe066':palette[control.region]||palette.unknown,stroke=control.focused?7:3,label=escapeXml(control.id);return `<g><rect x="${rect.x||0}" y="${rect.y||0}" width="${rect.width||0}" height="${rect.height||0}" rx="8" fill="${color}" fill-opacity="${control.focused?'.42':'.18'}" stroke="${color}" stroke-width="${stroke}"/><circle cx="${(rect.x||0)+16}" cy="${(rect.y||0)+16}" r="14" fill="${color}"/><text x="${(rect.x||0)+16}" y="${(rect.y||0)+22}" text-anchor="middle" font-size="16" font-weight="700" fill="#111">${label}</text></g>`;}).join('');
  const legend=controls.map((control,index)=>`<text x="20" y="${height+74+index*23}" font-size="17" fill="${control.focused?'#ffe066':'#eee'}">${escapeXml(`${control.id}. [${control.region}] ${control.label}`)}</text>`).join('');
  const totalHeight=height+170+controls.length*23;
  const ambient=snapshot.ambient&&snapshot.ambient.director?` ambient=${snapshot.ambient.director.state}/${snapshot.ambient.stageScene}`:'';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${totalHeight}" viewBox="0 0 ${width} ${totalHeight}"><rect width="100%" height="100%" fill="#16131b"/><text x="20" y="32" font-size="24" font-family="sans-serif" fill="#fff">${escapeXml(caption)}</text><text x="20" y="60" font-size="18" font-family="sans-serif" fill="#ddd">route=${escapeXml(snapshot.route)} focus=${escapeXml(snapshot.active&&snapshot.active.label)}${escapeXml(ambient)} captured=${escapeXml(snapshot.capturedAt)}</text><g transform="translate(0 80)"><rect width="${width}" height="${height}" fill="#27232d" stroke="#aaa" stroke-width="2"/>${boxes}</g><g transform="translate(0 80)" font-family="sans-serif">${legend}</g></svg>`;
}

function createAuditClient(socket){
  let sequence=0;
  const pending=new Map();
  socket.on('message',raw=>{let message;try{message=JSON.parse(raw.toString());}catch{return;}if(message.type!=='navigation-audit-result')return;const wait=pending.get(String(message.requestId||''));if(!wait)return;pending.delete(String(message.requestId));clearTimeout(wait.timer);wait.resolve(message.snapshot);});
  socket.send(JSON.stringify({type:'register',role:'sender',code:PAIR_CODE}));
  return function capture(command){return new Promise((resolve,reject)=>{const requestId=`nav-${Date.now().toString(36)}-${++sequence}`;const timer=setTimeout(()=>{pending.delete(requestId);reject(new Error(`TV did not return navigation snapshot ${requestId}`));},requestTimeoutMs);pending.set(requestId,{resolve,reject,timer});socket.send(JSON.stringify({type:'navigation-audit-request',requestId,command:command||undefined,auditOwner:AUDIT_OWNER||undefined}));});};
}

function ambientSnapshotSettled(snapshot){
  const ambient=snapshot&&snapshot.ambient;
  if(snapshot&&(snapshot.playing||snapshot.modalOpen))return true;
  if(!ambient||!ambient.director||snapshot.route!=='home')return true;
  if(ambient.director.state!==ambient.stageScene)return false;
  const visible=(ambient.images||[]).filter(image=>image.visible&&image.src);
  const incoming=visible.filter(image=>String(image.scene||'').split(/\s+/).includes(ambient.stageScene));
  return incoming.length>0&&incoming.every(image=>image.complete&&image.naturalWidth>0&&image.naturalHeight>0);
}

async function captureSettled(capture,command){
  let snapshot=await capture(command);
  if(command&&/^ambient-/.test(command)){
    await delay(500);
    snapshot=await capture();
  }
  for(let attempt=0;attempt<20&&!ambientSnapshotSettled(snapshot);attempt++){
    await delay(150);
    snapshot=await capture();
  }
  if(!ambientSnapshotSettled(snapshot))throw new Error(`Ambient scene did not settle after ${command||'capture'}`);
  return snapshot;
}

async function sendRemoteKey(socket,key){
  const command={method:'ms.remote.control',params:{Cmd:'Click',DataOfCmd:key,Option:'false',TypeOfRemote:'SendRemoteKey'}};
  socket.send(JSON.stringify(command));
  await delay(STEP_DELAY);
}

async function main(){
  const [, ,label,...keys]=process.argv;
  if(!label)usage();
  if(!TV_HOST)throw new Error('BEANHOUSE_TV_HOST is required; the navigation audit has no built-in device address.');
  for(const key of keys)if(!/^KEY_[A-Z0-9_]+$/.test(key))throw new Error(`Invalid remote key: ${key}`);
  const stamp=new Date().toISOString().replace(/[:.]/g,'-');
  const outputDir=path.resolve(__dirname,'..','navigation-audits',`${stamp}-${safeName(label)}`);
  fs.mkdirSync(outputDir,{recursive:true});
  const auditSocket=await openSocket(AUDIT_URL);
  const remoteSocket=keys.length?await openRemoteSocket():null;
  const capture=createAuditClient(auditSocket);
  // Samsung opens the TCP/WebSocket first, then enables remote commands after
  // its channel handshake. Commands sent during that gap are silently lost.
  if(remoteSocket)await delay(REMOTE_READY_DELAY);
  const report={label,startedAt:new Date().toISOString(),tvHost:TV_HOST,auditUrl:AUDIT_URL,initial:null,steps:[]};
  const initialCommand=process.env.BEANHOUSE_AUDIT_COMMAND||(process.env.BEANHOUSE_AUDIT_RESET==='false'?undefined:'reset-home');
  let before=await captureSettled(capture,initialCommand);
  report.initial=before;
  fs.writeFileSync(path.join(outputDir,'000-start.svg'),snapshotSvg(before,'000 START'));
  for(let index=0;index<keys.length;index++){
    const number=String(index+1).padStart(3,'0'),key=keys[index];
    await sendRemoteKey(remoteSocket,key);
    const after=await captureSettled(capture);
    const step={number:index+1,action:key,before,after};
    report.steps.push(step);
    fs.writeFileSync(path.join(outputDir,`${number}-${safeName(key)}-before.svg`),snapshotSvg(before,`${number} BEFORE ${key}`));
    fs.writeFileSync(path.join(outputDir,`${number}-${safeName(key)}-after.svg`),snapshotSvg(after,`${number} AFTER ${key}`));
    console.log(`${number} ${key}: ${before.active&&before.active.label||'none'} -> ${after.active&&after.active.label||'none'} (${before.route} -> ${after.route})`);
    before=after;
  }
  report.finishedAt=new Date().toISOString();
  fs.writeFileSync(path.join(outputDir,'report.json'),JSON.stringify(report,null,2));
  const initialAmbient=before.ambient&&before.ambient.director?` · ambient ${before.ambient.director.state}/${before.ambient.stageScene}`:'';
  const lines=[`# ${label}`,'',`Started: ${report.startedAt}`,`Initial: ${before.route} · ${before.active&&before.active.label||'none'}${initialAmbient}`,'',...report.steps.map(step=>`${String(step.number).padStart(3,'0')} ${step.action}: ${step.before.active&&step.before.active.label||'none'} -> ${step.after.active&&step.after.active.label||'none'} (${step.before.route} -> ${step.after.route})`)];
  fs.writeFileSync(path.join(outputDir,'report.md'),lines.join('\n')+'\n');
  if(remoteSocket)remoteSocket.close();auditSocket.close();
  console.log(`Audit written to ${outputDir}`);
}

main().catch(error=>{console.error(error.stack||error.message);process.exitCode=1;setTimeout(()=>process.exit(1),25);});
