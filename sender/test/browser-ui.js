'use strict';

const assert = require('assert');
const childProcess = require('child_process');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { WebSocket } = require('ws');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'beanhouse-browser-'));
const mediaRoot = path.join(root, 'media');
const diagnosticsRoot = path.join(root, 'diagnostics');
const profileRoot = path.join(root, 'chromium');
const extraMediaRoot = path.join(root, 'extra-media');
const browserExecutable = [
  process.env.BEANHOUSE_BROWSER_BIN,
  process.env.BEAMTV_BROWSER_BIN,
  '/usr/bin/chromium',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/google-chrome',
  path.join(os.homedir(), '.cache', 'ms-playwright', 'chromium-1217', 'chrome-linux64', 'chrome')
].find(candidate => candidate && fs.existsSync(candidate));
assert.ok(browserExecutable, 'Set BEANHOUSE_BROWSER_BIN to a Chromium-compatible browser executable');
fs.mkdirSync(mediaRoot, { recursive: true });
fs.mkdirSync(diagnosticsRoot, { recursive: true });
fs.mkdirSync(extraMediaRoot, { recursive: true });
fs.writeFileSync(path.join(extraMediaRoot, 'library-test.mp4'), 'fixture');
// Keep parallel audit gates isolated. Fixed ports let one harness attach to another
// harness's Chromium/server pair, producing cross-run state races and orphaned cleanup.
const port = 20000 + (process.pid % 20000) * 2;
const debugPort = port + 1;
const pageUrl = `http://127.0.0.1:${port}/`;
const firstVideo = path.join(mediaRoot, 'example-one.mp4');
const secondVideo = path.join(mediaRoot, 'example-two.webm');

function generated(args) {
  const result = childProcess.spawnSync('ffmpeg', ['-v', 'error', ...args], { encoding: 'utf8' });
  assert.strictEqual(result.status, 0, result.stderr || 'ffmpeg fixture failed');
}

generated(['-f', 'lavfi', '-i', 'color=c=0xD87531:s=640x360:d=2', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-y', firstVideo]);
generated(['-f', 'lavfi', '-i', 'color=c=0x8FA184:s=480x270:d=1', '-c:v', 'libvpx-vp9', '-y', secondVideo]);

const server = childProcess.spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
  env: { ...process.env, BEANHOUSE_HOST: '127.0.0.1', BEANHOUSE_PORT: String(port), BEANHOUSE_MEDIA_ROOTS: mediaRoot, BEANHOUSE_SOURCE_REGISTRY_FILE: path.join(root,'source-roots.json'), BEANHOUSE_SOURCE_TOKEN: 'browser-ui-test', BEANHOUSE_DIAGNOSTICS_DIR: diagnosticsRoot, BEANHOUSE_DIAGNOSTICS_NAME: 'browser-ui.jsonl', BEANHOUSE_PREPARE_DIR: path.join(root,'prepared') },
  stdio: ['ignore', 'pipe', 'pipe']
});
const chromium = childProcess.spawn(browserExecutable, [
  '--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
  `--remote-debugging-port=${debugPort}`, `--user-data-dir=${profileRoot}`,
  '--window-size=1440,1000', pageUrl
], { stdio: ['ignore', 'ignore', 'pipe'] });

function requestJson(url) {
  return new Promise((resolve, reject) => {
    http.get(url, response => {
      let body = '';
      response.on('data', chunk => { body += chunk; });
      response.on('end', () => { try { resolve(JSON.parse(body)); } catch (error) { reject(error); } });
    }).on('error', reject);
  });
}

function openSocket(url) { return new Promise((resolve,reject)=>{const socket=new WebSocket(url);socket.once('open',()=>resolve(socket));socket.once('error',reject);}); }
function nextSocketMessage(socket,predicate,timeout=5000,label='message') { return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{socket.off('message',onMessage);reject(new Error(`WebSocket ${label} timeout`));},timeout);function onMessage(raw){const message=JSON.parse(String(raw));if(!predicate(message))return;clearTimeout(timer);socket.off('message',onMessage);resolve(message);}socket.on('message',onMessage);}); }

function stopChild(child, label) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
  return new Promise(resolve => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(forceTimer);
      clearTimeout(deadlineTimer);
      resolve();
    };
    const forceTimer = setTimeout(() => {
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    }, 750);
    const deadlineTimer = setTimeout(() => {
      if (child.exitCode === null && child.signalCode === null) console.error(`${label} did not report exit after SIGKILL`);
      finish();
    }, 2500);
    child.once('exit', finish);
    child.kill('SIGTERM');
  });
}

async function eventually(task, timeout = 8000) {
  const started = Date.now();
  let last;
  while (Date.now() - started < timeout) {
    try { return await task(); } catch (error) { last = error; await new Promise(resolve => setTimeout(resolve, 100)); }
  }
  throw last || new Error('Timed out');
}

async function target() {
  return eventually(async () => {
    const targets = await requestJson(`http://127.0.0.1:${debugPort}/json/list`);
    const page = targets.find(item => item.type === 'page' && item.url === pageUrl);
    if (!page) throw new Error('Page target not ready');
    return page;
  });
}

function connectCdp(url) {
  const socket = new WebSocket(url);
  let sequence = 0;
  const pending = new Map();
  const waiting = new Map();
  const events = [];
  socket.on('message', raw => {
    const message = JSON.parse(String(raw));
    if (message.id && pending.has(message.id)) {
      const request = pending.get(message.id); pending.delete(message.id);
      if (message.error) request.reject(new Error(message.error.message)); else request.resolve(message.result || {});
      return;
    }
    if (message.method) {
      events.push(message);
      const listeners = waiting.get(message.method) || [];
      waiting.delete(message.method);
      listeners.forEach(resolve => resolve(message.params || {}));
    }
  });
  return new Promise((resolve, reject) => {
    socket.once('error', reject);
    socket.once('open', () => resolve({
      events,
      send(method, params = {}) { return new Promise((requestResolve, requestReject) => { const id = ++sequence; pending.set(id, { resolve: requestResolve, reject: requestReject }); socket.send(JSON.stringify({ id, method, params })); }); },
      wait(method, timeout = 5000) { return new Promise((eventResolve, eventReject) => { const timer = setTimeout(() => eventReject(new Error(`Timed out waiting for ${method}`)), timeout); const listeners = waiting.get(method) || []; listeners.push(params => { clearTimeout(timer); eventResolve(params); }); waiting.set(method, listeners); }); },
      close() { socket.close(); }
    }));
  });
}

async function evaluate(cdp, expression) {
  const result = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
  return result.result && result.result.value;
}

async function run() {
  const page = await target();
  const cdp = await connectCdp(page.webSocketDebuggerUrl);
  await Promise.all([cdp.send('Page.enable'), cdp.send('Runtime.enable'), cdp.send('Log.enable')]);
  await eventually(async () => {
    const ready = await evaluate(cdp, `document.readyState === 'complete' && !!document.querySelector('#queue')`);
    if (!ready) throw new Error('UI not ready');
    return true;
  });

  assert.strictEqual(await evaluate(cdp, `document.body.innerText.includes('Movie night')`), true);
  assert.strictEqual(await evaluate(cdp, `document.querySelector('#file-card').getAttribute('aria-disabled')`), 'false');
  assert.strictEqual(await evaluate(cdp, `document.querySelector('#auto-advance').checked`), true);
  assert.strictEqual(await evaluate(cdp, `document.querySelector('#pause').textContent`), 'Pause delivery');
  await eventually(async () => {
    const count = await evaluate(cdp, `document.querySelectorAll('.source-row').length`);
    if (count !== 1) throw new Error(`Expected one bootstrapped shared folder, saw ${count}`);
    return true;
  });
  await evaluate(cdp, `document.querySelector('#source-name').value='Browser shelf';document.querySelector('#source-path').value=${JSON.stringify(extraMediaRoot)};document.querySelector('#source-form').requestSubmit()`);
  await eventually(async () => {
    if (!await evaluate(cdp, `Array.from(document.querySelectorAll('.source-copy strong')).some(node=>node.textContent==='Browser shelf')`)) throw new Error('Added shared folder not rendered');
    return true;
  });
  await evaluate(cdp, `(()=>{const button=Array.from(document.querySelectorAll('.source-row')).find(row=>row.textContent.includes('Browser shelf')).querySelector('[data-source-action="rename"]');button.focus();button.click()})()`);
  await eventually(async()=>{if(!await evaluate(cdp, `document.querySelector('#source-dialog').open&&document.querySelector('#source-dialog-title').textContent==='Rename shared folder'&&document.activeElement===document.querySelector('#source-dialog-name')`))throw new Error('Accessible rename dialog did not open/focus its field');return true;});
  const sourceDialogScreenshot = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  fs.writeFileSync('/tmp/beanhouse-browser-source-dialog.png', Buffer.from(sourceDialogScreenshot.data, 'base64'));
  await evaluate(cdp, `document.querySelector('#source-dialog-name').value='';document.querySelector('#source-dialog-confirm').click()`);
  assert.strictEqual(await evaluate(cdp, `document.querySelector('#source-dialog').open&&document.querySelector('#source-dialog-name').matches(':invalid')`),true,'invalid mouse confirmation remains owned by the open dialog and cannot fall through to native form closure');
  await evaluate(cdp, `document.querySelector('#source-dialog [value="cancel"]').click()`);
  await eventually(async()=>{if(!await evaluate(cdp, `!document.querySelector('#source-dialog').open&&Array.from(document.querySelectorAll('.source-copy strong')).some(node=>node.textContent==='Browser shelf')&&document.activeElement.dataset.sourceAction==='rename'`))throw new Error('Canceling rename changed data or lost invoking focus');return true;});
  await evaluate(cdp, `(()=>{const button=Array.from(document.querySelectorAll('.source-row')).find(row=>row.textContent.includes('Browser shelf')).querySelector('[data-source-action="rename"]');button.focus();button.click()})()`);
  await eventually(async()=>{if(!await evaluate(cdp, `document.querySelector('#source-dialog').open`))throw new Error('Rename dialog did not reopen');return true;});
  await evaluate(cdp, `(()=>{window.__renameFetch=window.fetch;window.fetch=function(url,options){if(String(url).includes('/api/source-roots/')&&options&&options.method==='PATCH')return new Promise(function(resolve,reject){window.__finishRename=function(){window.__renameFetch(url,options).then(resolve,reject)}});return window.__renameFetch(url,options)};document.querySelector('#source-dialog-name').value='Renamed browser shelf';document.querySelector('#source-dialog-name').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}))})()`);
  await eventually(async()=>{const state=await evaluate(cdp, `({release:typeof window.__finishRename,busy:document.querySelector('#source-list').getAttribute('aria-busy'),dialogOpen:document.querySelector('#source-dialog').open,dialogValue:document.querySelector('#source-dialog').returnValue,message:document.querySelector('#source-message').textContent,field:document.querySelector('#source-dialog-name').value})`);if(state.release!=='function'||state.busy!=='true')throw new Error('Delayed rename did not enter its owned busy state: '+JSON.stringify(state));return true;});
  await evaluate(cdp, `document.querySelector('#refresh-sources').click()`);
  await eventually(async()=>{if(!await evaluate(cdp, `!document.querySelector('#refresh-sources').disabled&&document.querySelector('#source-list').getAttribute('aria-busy')==='true'`))throw new Error('Overlapping source refresh did not settle while rename remained pending');return true;});
  await evaluate(cdp, `window.__finishRename()`);
  await eventually(async () => {
    const state=await evaluate(cdp, `({names:Array.from(document.querySelectorAll('.source-copy strong')).map(node=>node.textContent),message:document.querySelector('#source-message').textContent,dialogOpen:document.querySelector('#source-dialog').open,busy:document.querySelector('#source-list').getAttribute('aria-busy'),refreshDisabled:document.querySelector('#refresh-sources').disabled,actionsDisabled:Array.from(document.querySelectorAll('[data-source-action]')).some(button=>button.disabled)})`);
    if (!state.names.includes('Renamed browser shelf')||!state.message.includes('renamed')||state.dialogOpen||state.busy!=='false'||state.refreshDisabled||state.actionsDisabled) throw new Error('Rename did not reach a stable terminal state: '+JSON.stringify(state));
    return true;
  });
  const renamedFocus=await evaluate(cdp, `new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve({id:document.activeElement.dataset.sourceId||'',action:document.activeElement.dataset.sourceAction||'',name:document.activeElement.closest('.source-row')&&document.activeElement.closest('.source-row').querySelector('.source-copy strong').textContent}))))`);
  assert.strictEqual(renamedFocus.action==='rename'&&renamedFocus.name==='Renamed browser shelf',true,'rename terminal state owns focus after intermediate renders and post-paint settlement: '+JSON.stringify(renamedFocus));
  await evaluate(cdp, `window.fetch=window.__renameFetch;delete window.__renameFetch;delete window.__finishRename;document.querySelector('#refresh-sources').click()`);
  await eventually(async()=>{if(!await evaluate(cdp, `document.querySelector('#source-message').textContent.includes('Shared folders refreshed')&&!document.querySelector('#refresh-sources').disabled`))throw new Error('Post-rename refresh did not settle');return true;});
  assert.strictEqual(await evaluate(cdp, `document.activeElement.dataset.sourceAction==='rename'&&document.activeElement.closest('.source-row').querySelector('.source-copy strong').textContent==='Renamed browser shelf'`),true,'a later source render preserves the terminal rename focus owner');
  await evaluate(cdp, `Array.from(document.querySelectorAll('.source-row')).find(row=>row.textContent.includes('Renamed browser shelf')).querySelector('[data-source-action="rescan"]').click()`);
  await eventually(async () => {
    if (!await evaluate(cdp, `document.querySelector('#source-message').textContent.includes('1 video found')&&document.activeElement.dataset.sourceAction==='rescan'`)) throw new Error('Rescan status/focus not restored');
    return true;
  });
  await evaluate(cdp, `(()=>{window.__failedSourceFetch=window.fetch;window.fetch=function(url,options){if(String(url).includes('/rescan'))return Promise.reject(new Error('Rescan route unavailable'));return window.__failedSourceFetch(url,options)};const button=Array.from(document.querySelectorAll('.source-row')).find(row=>row.textContent.includes('Renamed browser shelf')).querySelector('[data-source-action="rescan"]');button.focus();button.click()})()`);
  await eventually(async()=>{if(!await evaluate(cdp, `document.querySelector('#source-message').textContent.includes('Rescan route unavailable')&&document.activeElement.dataset.sourceAction==='rescan'&&!document.activeElement.disabled`))throw new Error('Failed source mutation did not restore the enabled invoking action');return true;});
  await evaluate(cdp, `window.fetch=window.__failedSourceFetch;delete window.__failedSourceFetch`);
  await evaluate(cdp, `(()=>{window.__busyFetch=window.fetch;window.fetch=function(url,options){if(String(url).includes('/rescan'))return new Promise(function(resolve){window.__finishBusyRescan=function(){resolve(new Response(JSON.stringify({source:{id:'busy',name:'Renamed browser shelf',path:${JSON.stringify(extraMediaRoot)},available:true,lastScan:{status:'partial',files:1,directories:2,unreadableDirectories:1,truncated:false,scannedAt:new Date().toISOString()}},lastScan:{status:'partial',files:1,directories:2,unreadableDirectories:1,truncated:false,scannedAt:new Date().toISOString()}}),{status:200,headers:{'Content-Type':'application/json'}}))}});if(String(url)==='/api/source-roots'&&window.__failBusyRefresh)return Promise.reject(new Error('Intermediate refresh unavailable'));return window.__busyFetch(url,options)};Array.from(document.querySelectorAll('.source-row')).find(row=>row.textContent.includes('Renamed browser shelf')).querySelector('[data-source-action="rescan"]').click();document.querySelector('#refresh-sources').click()})()`);
  await eventually(async()=>{if(!await evaluate(cdp, `!document.querySelector('#refresh-sources').disabled&&Array.from(document.querySelectorAll('.source-row')).find(row=>row.textContent.includes('Renamed browser shelf')).getAttribute('aria-busy')==='true'&&Array.from(document.querySelectorAll('.source-row')).find(row=>row.textContent.includes('Renamed browser shelf')).querySelector('[data-source-action="rescan"]').disabled`))throw new Error('Refreshed source row lost its pending-operation lock');return true;});
  await evaluate(cdp, `window.__failBusyRefresh=true;document.querySelector('#refresh-sources').click()`);
  await eventually(async()=>{if(!await evaluate(cdp, `!document.querySelector('#refresh-sources').disabled&&document.querySelector('#source-message').textContent.includes('Intermediate refresh unavailable')`))throw new Error('Intermediate failed refresh did not settle honestly');return true;});
  await evaluate(cdp, `window.__failBusyRefresh=false`);
  await evaluate(cdp, `window.__finishBusyRescan()`);
  await eventually(async()=>{if(!await evaluate(cdp, `document.querySelector('#source-message').textContent.includes('1 folder skipped')&&document.activeElement.dataset.sourceAction==='rescan'`))throw new Error('Partial rescan outcome/focus was not restored');return true;});
  await evaluate(cdp, `window.fetch=window.__busyFetch;delete window.__busyFetch;delete window.__finishBusyRescan;delete window.__failBusyRefresh`);
  fs.renameSync(extraMediaRoot,extraMediaRoot+'-offline');
  await evaluate(cdp, `document.querySelector('#refresh-sources').click()`);
  await eventually(async()=>{if(!await evaluate(cdp, `Array.from(document.querySelectorAll('.source-row.unavailable')).some(row=>row.textContent.includes('Renamed browser shelf')&&row.textContent.includes('Unavailable'))`))throw new Error('Unavailable source state not rendered');return true;});
  fs.renameSync(extraMediaRoot+'-offline',extraMediaRoot);
  await evaluate(cdp, `document.querySelector('#refresh-sources').click()`);
  await eventually(async()=>{if(await evaluate(cdp, `Array.from(document.querySelectorAll('.source-row.unavailable')).some(row=>row.textContent.includes('Renamed browser shelf'))`))throw new Error('Restored source remained unavailable');return true;});
  const sourceCountBeforeInvalid=await evaluate(cdp, `document.querySelectorAll('.source-row').length`);
  await evaluate(cdp, `(()=>{window.__schemaFetch=window.fetch;window.fetch=function(url,options){if(String(url)==='/api/source-roots')return Promise.resolve(new Response(JSON.stringify({version:1,sources:[{id:'bad',name:'Bad scan',path:'/bad',available:true,lastScan:{status:'ready',files:1,directories:1,unreadableDirectories:0,truncated:true,scannedAt:new Date().toISOString()}}]}),{status:200,headers:{'Content-Type':'application/json'}}));return window.__schemaFetch(url,options)};document.querySelector('#refresh-sources').click()})()`);
  await eventually(async()=>{if(!await evaluate(cdp, `!document.querySelector('#refresh-sources').disabled&&document.querySelector('#source-message').textContent.includes('expected format')`))throw new Error('Schema-invalid source list was not rejected');return true;});
  assert.strictEqual(await evaluate(cdp, `document.querySelectorAll('.source-row').length`),sourceCountBeforeInvalid,'schema-invalid success cannot erase visible shared folders');
  await evaluate(cdp, `window.fetch=window.__schemaFetch;delete window.__schemaFetch`);
  await evaluate(cdp, `(()=>{const button=Array.from(document.querySelectorAll('.source-row')).find(row=>row.textContent.includes('Renamed browser shelf')).querySelector('[data-source-action="remove"]');button.focus();button.click()})()`);
  await eventually(async()=>{if(!await evaluate(cdp, `document.querySelector('#source-dialog').open&&document.querySelector('#source-dialog-title').textContent==='Stop sharing folder?'&&document.activeElement===document.querySelector('#source-dialog-confirm')`))throw new Error('Accessible remove dialog did not open/focus confirmation');return true;});
  assert.strictEqual(await evaluate(cdp, `document.querySelector('#source-dialog-description').textContent.includes('Videos stay on disk')`),true,'remove dialog explains the non-destructive outcome');
  await evaluate(cdp, `document.querySelector('#source-dialog-confirm').click()`);
  await eventually(async () => {
    const state=await evaluate(cdp, `({present:Array.from(document.querySelectorAll('.source-copy strong')).some(node=>node.textContent==='Renamed browser shelf'),message:document.querySelector('#source-message').textContent,focus:document.activeElement.id})`);
    if (state.present||!state.message.includes('no longer shared')||state.focus!=='refresh-sources') throw new Error('Removed shared folder did not settle data, status, and focus atomically: '+JSON.stringify(state));
    return true;
  });
  await evaluate(cdp, `(()=>{window.__BEANHOUSE_TIMEOUT_SCALE__=.001;window.__timeoutFetch=window.fetch;window.fetch=function(url,options){if(String(url).includes('/api/source-roots/validate'))return new Promise(function(){});return window.__timeoutFetch(url,options)};const input=document.querySelector('#source-path');input.value='/hung/source';document.querySelector('#validate-source').click()})()`);
  await eventually(async()=>{if(!await evaluate(cdp, `!document.querySelector('#validate-source').disabled&&document.querySelector('#source-message').textContent.includes('timed out')`))throw new Error('Hung source validation did not time out/recover controls');return true;});
  await evaluate(cdp, `window.fetch=window.__timeoutFetch;delete window.__timeoutFetch;delete window.__BEANHOUSE_TIMEOUT_SCALE__;document.querySelector('#source-path').value=''`);
  await evaluate(cdp, `(()=>{window.__BEANHOUSE_TIMEOUT_SCALE__=.001;window.__bodyTimeoutFetch=window.fetch;window.fetch=function(url,options){if(String(url).includes('/api/source-roots/validate'))return Promise.resolve({ok:true,status:200,body:null,text:function(){return new Promise(function(){})}});return window.__bodyTimeoutFetch(url,options)};const input=document.querySelector('#source-path');input.value='/body-hung/source';document.querySelector('#validate-source').click()})()`);
  await eventually(async()=>{if(!await evaluate(cdp, `!document.querySelector('#validate-source').disabled&&document.querySelector('#source-message').textContent.includes('body timed out')`))throw new Error('Hung source response body did not time out/recover controls');return true;});
  await evaluate(cdp, `window.fetch=window.__bodyTimeoutFetch;delete window.__bodyTimeoutFetch;delete window.__BEANHOUSE_TIMEOUT_SCALE__;document.querySelector('#source-path').value=''`);
  await evaluate(cdp, `(()=>{window.__invalidJsonFetch=window.fetch;window.fetch=function(url,options){if(String(url).includes('/api/source-roots/validate'))return Promise.resolve({ok:true,status:200,body:null,text:function(){return Promise.resolve('{broken')}});return window.__invalidJsonFetch(url,options)};const input=document.querySelector('#source-path');input.value='/invalid-json/source';document.querySelector('#validate-source').click()})()`);
  await eventually(async()=>{if(!await evaluate(cdp, `!document.querySelector('#validate-source').disabled&&document.querySelector('#source-message').textContent.includes('response was invalid')`))throw new Error('Invalid successful source response was not rejected honestly');return true;});
  await evaluate(cdp, `window.fetch=window.__invalidJsonFetch;delete window.__invalidJsonFetch;document.querySelector('#source-path').value=''`);
  await evaluate(cdp, `(()=>{const original=window.fetch;window.__originalFetch=original;window.fetch=function(url,options){if(String(url).includes('/api/source-roots/validate'))return new Promise(resolve=>{window.__finishOldValidation=()=>resolve(new Response(JSON.stringify({valid:true,path:'/old/canonical',realPath:'/old/canonical'}),{status:200,headers:{'Content-Type':'application/json'}}));});return original(url,options);};const input=document.querySelector('#source-path');input.value='/old/request';document.querySelector('#validate-source').click();input.value='/newer/draft';input.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  await eventually(async()=>{if(!await evaluate(cdp, `typeof window.__finishOldValidation==='function'`))throw new Error('Validation mock not requested');return true;});
  await evaluate(cdp, `window.__finishOldValidation()`);
  await new Promise(resolve=>setTimeout(resolve,50));
  assert.strictEqual(await evaluate(cdp, `document.querySelector('#source-path').value`),'/newer/draft','late validation cannot overwrite a newer draft');
  await evaluate(cdp, `window.fetch=window.__originalFetch;delete window.__originalFetch;delete window.__finishOldValidation;document.querySelector('#source-path').value=''`);
  await evaluate(cdp, `(()=>{const original=window.fetch;window.__originalFetch=original;window.fetch=function(url,options){if(String(url)==='/api/source-roots'&&options&&options.method==='POST')return new Promise(resolve=>{window.__finishAdd=()=>resolve(new Response(JSON.stringify({source:{id:'mock',name:'Pending shelf',path:'/pending',available:true}}),{status:201,headers:{'Content-Type':'application/json'}}));});return original(url,options);};const input=document.querySelector('#source-path');input.value='/pending';document.querySelector('#source-form').requestSubmit();input.value='/new-draft-during-add';input.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  assert.strictEqual(await evaluate(cdp, `document.querySelector('#add-source').disabled`),true,'editing cannot start a concurrent add while one is pending');
  assert.strictEqual(await evaluate(cdp, `document.querySelector('#validate-source').disabled&&Array.from(document.querySelectorAll('[data-source-action]')).every(button=>button.disabled)&&document.querySelector('#source-list').getAttribute('aria-busy')==='true'`),true,'a pending add serializes the shared source administration surface');
  await eventually(async()=>{if(!await evaluate(cdp, `typeof window.__finishAdd==='function'`))throw new Error('Add mock not requested');return true;});
  await evaluate(cdp, `window.__finishAdd()`);
  await eventually(async()=>{if(await evaluate(cdp, `document.querySelector('#add-source').disabled`))throw new Error('Add control did not recover');return true;});
  assert.strictEqual(await evaluate(cdp, `document.querySelector('#source-path').value`),'/new-draft-during-add','completed add preserves a newer draft');
  await evaluate(cdp, `window.fetch=window.__originalFetch;delete window.__originalFetch;delete window.__finishAdd;document.querySelector('#source-path').value=''`);
  await evaluate(cdp, `document.querySelector('#auto-advance').click()`);
  assert.strictEqual(await evaluate(cdp, `localStorage.getItem('beanhouse:courier-auto-advance')`), 'false');
  await evaluate(cdp, `document.querySelector('#auto-advance').click()`);
  assert.strictEqual(await evaluate(cdp, `localStorage.getItem('beanhouse:courier-auto-advance')`), 'true');
  await new Promise(resolve=>setTimeout(resolve,300));
  await evaluate(cdp, `(()=>{window.__storageSetItem=Storage.prototype.setItem;Storage.prototype.setItem=function(){throw new DOMException('quota exhausted','QuotaExceededError')};document.querySelector('#auto-advance').click()})()`);
  assert.strictEqual(await evaluate(cdp, `document.querySelector('#diagnostic-health').textContent.includes('local retention unavailable')&&document.querySelector('#diagnostic-health').title.includes('batch preference')&&document.querySelector('#diagnostic-health').title.includes('browser diagnostics')`),true,'local persistence failure is visible and attributed');
  await evaluate(cdp, `Storage.prototype.setItem=window.__storageSetItem;delete window.__storageSetItem;document.querySelector('#auto-advance').click()`);
  assert.strictEqual(await evaluate(cdp, `document.querySelector('#diagnostic-health').textContent.includes('local retention unavailable')`),false,'successful writes clear recovered per-feature persistence failures');
  await evaluate(cdp, `(()=>{window.__BEANHOUSE_TIMEOUT_SCALE__=.001;window.__diagnosticFetch=window.fetch;window.fetch=function(url,options){if(String(url)==='/api/logs'){window.__diagnosticHeaders=options&&options.headers;return new Promise(function(){});}return window.__diagnosticFetch(url,options)};window.dispatchEvent(new ErrorEvent('error',{message:'diagnostic timeout exercise token=browser-secret'}));const rejection=new Event('unhandledrejection');Object.defineProperty(rejection,'reason',{value:new Error(['Bearer','browser-rejection-secret'].join(' '))});window.dispatchEvent(rejection);})()`);
  await eventually(async()=>{if(!await evaluate(cdp, `document.querySelector('#diagnostic-health').title.includes('Diagnostic upload timed out')`))throw new Error('Hung diagnostic upload did not enter retry health');return true;});
  assert.strictEqual(await evaluate(cdp, `!!(window.__diagnosticHeaders&&window.__diagnosticHeaders['X-Beam-Request-ID'])`),true,'diagnostic upload propagates a request ID');
  await evaluate(cdp, `delete window.__BEANHOUSE_TIMEOUT_SCALE__;window.fetch=function(url,options){if(String(url)==='/api/logs')window.__diagnosticRecoveryAttempts=(window.__diagnosticRecoveryAttempts||0)+1;return window.__diagnosticFetch(url,options)};window.dispatchEvent(new Event('online'))`);
  await eventually(async()=>{const state=await evaluate(cdp, `({attempts:window.__diagnosticRecoveryAttempts||0,title:document.querySelector('#diagnostic-health').title})`);if(state.attempts<1||state.title.includes('Diagnostic upload timed out'))throw new Error('Diagnostic upload did not recover after a later successful flush: '+JSON.stringify(state));return true;});
  await evaluate(cdp, `window.fetch=window.__diagnosticFetch;delete window.__diagnosticFetch;delete window.__diagnosticRecoveryAttempts;delete window.__diagnosticHeaders;delete window.__BEANHOUSE_TIMEOUT_SCALE__`);
  assert.strictEqual(await evaluate(cdp, `BeanHouseBatchPolicy.reconnectDelay(5, 750, 10000, 0.5)`), 10000, 'deterministic midpoint jitter reaches the reconnect ceiling');

  const documentNode = await cdp.send('DOM.getDocument');
  const input = await cdp.send('DOM.querySelector', { nodeId: documentNode.root.nodeId, selector: '#file' });
  await cdp.send('DOM.setFileInputFiles', { nodeId: input.nodeId, files: [firstVideo, secondVideo] });
  await eventually(async () => {
    const count = await evaluate(cdp, `document.querySelectorAll('.queue-item').length`);
    if (count !== 2) throw new Error(`Expected two queued files, saw ${count}`);
    return true;
  });
  await eventually(async () => {
    const checking = await evaluate(cdp, `Array.from(document.querySelectorAll('.preflight')).some(node => node.textContent.includes('inspecting'))`);
    if (checking) throw new Error('Preflight still running');
    return true;
  }, 12000);
  assert.strictEqual(await evaluate(cdp, `document.querySelectorAll('.queue-thumb img').length >= 1`), true);
  assert.strictEqual(await evaluate(cdp, `Array.from(document.querySelectorAll('.delivery-state')).every(node => node.textContent === 'Queued')`), true);
  assert.strictEqual(await evaluate(cdp, `document.querySelector('#send').disabled`), true, 'Send remains unavailable without a TV connection');

  const before = await evaluate(cdp, `Array.from(document.querySelectorAll('.queue-copy strong')).map(node => node.textContent).join('|')`);
  const focusedQueueId = await evaluate(cdp, `(()=>{const queue=document.querySelector('#queue'),button=document.querySelector('[data-queue-action="down"]');queue.style.maxHeight='50px';queue.scrollTop=queue.scrollHeight;button.focus();const id=button.dataset.queueId;button.click();return id})()`);
  const after = await evaluate(cdp, `Array.from(document.querySelectorAll('.queue-copy strong')).map(node => node.textContent).join('|')`);
  assert.notStrictEqual(after, before, 'Queue reorder should change visible order');
  assert.strictEqual(await evaluate(cdp, `document.activeElement.dataset.queueId===${JSON.stringify(focusedQueueId)}&&!!document.activeElement.dataset.queueAction`), true, 'Keyed queue rendering preserves keyboard focus on the moved row');
  assert.strictEqual(await evaluate(cdp, `document.querySelector('#queue').scrollTop>0`), true, 'Keyed queue rendering preserves internal scroll position');
  assert.strictEqual(await evaluate(cdp, `/videos staged/i.test(document.querySelector('#queue-message').textContent)`), true);
  assert.strictEqual(await evaluate(cdp, `document.querySelector('#pair-message').textContent`), '');
  assert.strictEqual(await evaluate(cdp, `(()=>{const before=document.querySelectorAll('.queue-item').length,dt=new DataTransfer();dt.items.add(new File([new Uint8Array([1])],'outside.mp4',{type:'video/mp4'}));const event=new Event('drop',{bubbles:true,cancelable:true});Object.defineProperty(event,'dataTransfer',{value:dt});window.dispatchEvent(event);return event.defaultPrevented&&document.querySelectorAll('.queue-item').length===before&&document.querySelector('#queue-message').textContent.includes('Choose or drop videos')})()`),true,'file drops outside the target cannot navigate or mutate the queue');

  let tv = await openSocket(`ws://127.0.0.1:${port}/ws`);
  const tvRegistered = nextSocketMessage(tv, message => message.type === 'registered',5000,'registration');
  tv.send(JSON.stringify({ type: 'register', role: 'tv', code: 'DIRECT' }));
  await tvRegistered;
  await evaluate(cdp, `window.BeamNative={};document.querySelector('#pair-button').click()`);
  await eventually(async()=>{if(!await evaluate(cdp, `document.querySelector('#connection span').textContent.includes('Connected')`))throw new Error('Native-mode browser did not connect');return true;});
  assert.strictEqual(await evaluate(cdp, `document.querySelector('#pair-button').textContent.includes('Disconnect')&&!document.querySelector('#pair-button').disabled`),true,'connected sender exposes an intentional disconnect action');
  await evaluate(cdp, `window.beamNativeReady('stale-before-disconnect.mp4',1,'stale-native-offer','127.0.0.1')`);
  await eventually(async()=>{if(await evaluate(cdp, `document.querySelector('#send').disabled`))throw new Error('Pre-disconnect native offer not ready');return true;});
  await evaluate(cdp, `document.querySelector('#pair-button').click()`);
  await eventually(async()=>{if(!await evaluate(cdp, `document.querySelector('#connection span').textContent.includes('Not connected')`))throw new Error('Explicit disconnect did not settle');return true;});
  await evaluate(cdp, `document.querySelector('#pair-button').click()`);
  await eventually(async()=>{if(!await evaluate(cdp, `document.querySelector('#connection span').textContent.includes('Connected')`))throw new Error('Sender did not reconnect after explicit disconnect');return true;});
  assert.strictEqual(await evaluate(cdp, `document.querySelector('#send').disabled`),true,'explicit disconnect invalidates the route-owned native offer');
  await evaluate(cdp, `window.beamNativeReady('invalid.mp4',1,'','bad/path')`);
  assert.strictEqual(await evaluate(cdp, `document.querySelector('#send').disabled&&document.querySelector('#queue-message').textContent.includes('invalid')`),true,'malformed native handoff routes fail closed with actionable feedback');
  await evaluate(cdp, `window.beamNativeReady('first.mp4',1,'browser-native-a','127.0.0.1')`);
  await eventually(async()=>{if(await evaluate(cdp, `document.querySelector('#send').disabled`))throw new Error('Native send not ready');return true;});
  await evaluate(cdp, `window.beamNativeReady('invalid-replacement.mp4',1,'','bad/path')`);
  assert.strictEqual(await evaluate(cdp, `document.querySelector('#send').disabled`),true,'an invalid replacement handoff cannot reuse a stale native offer');
  await evaluate(cdp, `window.beamNativeReady('first.mp4',1,'browser-native-a','127.0.0.1')`);
  await eventually(async()=>{if(await evaluate(cdp, `document.querySelector('#send').disabled`))throw new Error('Corrected native handoff did not recover');return true;});
  tv.close();
  await eventually(async()=>{if(!await evaluate(cdp, `document.querySelector('#send').disabled&&document.querySelector('#connection span').textContent.includes('Looking')`))throw new Error('Departed TV did not invalidate idle native readiness');return true;});
  tv=await openSocket(`ws://127.0.0.1:${port}/ws`);const replacementTvRegistered=nextSocketMessage(tv,message=>message.type==='registered',5000,'replacement registration');tv.send(JSON.stringify({type:'register',role:'tv',code:'DIRECT'}));await replacementTvRegistered;
  await eventually(async()=>{if(!await evaluate(cdp, `document.querySelector('#connection span').textContent.includes('Connected')`))throw new Error('Replacement TV did not reconnect');return true;});
  assert.strictEqual(await evaluate(cdp, `document.querySelector('#send').disabled`),true,'a replacement TV requires a fresh native handoff');
  await evaluate(cdp, `window.beamNativeReady('first.mp4',1,'browser-native-a','127.0.0.1')`);
  await eventually(async()=>{if(await evaluate(cdp, `document.querySelector('#send').disabled`))throw new Error('Fresh replacement-TV handoff did not recover');return true;});
  const firstOfferPending=nextSocketMessage(tv,message=>message.type==='http-offer'&&message.transferId==='browser-native-a',5000,'first offer');
  await evaluate(cdp, `document.querySelector('#send').click()`);
  const firstOffer=await firstOfferPending;
  assert.ok(firstOffer.attemptId,'native offer carries immutable attempt identity');
  assert.strictEqual(await evaluate(cdp, `(()=>{const before=document.querySelectorAll('.queue-item').length,dt=new DataTransfer();dt.items.add(new File([new Uint8Array([1])],'locked.mp4',{type:'video/mp4'}));const event=new Event('drop',{bubbles:true,cancelable:true});Object.defineProperty(event,'dataTransfer',{value:dt});document.querySelector('#drop').dispatchEvent(event);return event.defaultPrevented&&document.querySelectorAll('.queue-item').length===before&&document.querySelector('#queue-message').textContent.includes('active delivery')})()`),true,'locked drop target prevents default navigation and explains why the file was not added');
  tv.send(JSON.stringify({type:'transfer-status',transferId:firstOffer.transferId,attemptId:firstOffer.attemptId,state:'accepted',total:firstOffer.size}));
  tv.send(JSON.stringify({type:'transfer-status',transferId:firstOffer.transferId,attemptId:firstOffer.attemptId,state:'paused',received:1,total:firstOffer.size}));
  await eventually(async()=>{if(!await evaluate(cdp, `document.querySelector('#pause').textContent==='Resume delivery'&&!document.querySelector('#pause').classList.contains('hidden')`))throw new Error('Native resume control not shown');return true;});
  const resumePending=nextSocketMessage(tv,message=>message.type==='transfer-control'&&message.transferId===firstOffer.transferId&&message.action==='resume',5000,'resume control');
  await evaluate(cdp, `document.querySelector('#pause').click()`);
  assert.strictEqual((await resumePending).attemptId,firstOffer.attemptId);
  tv.send(JSON.stringify({type:'transfer-status',transferId:firstOffer.transferId,attemptId:firstOffer.attemptId,state:'accepted',received:1,total:firstOffer.size}));
  await eventually(async()=>{if(await evaluate(cdp, `document.querySelector('#pause').disabled`))throw new Error('Accepted resume acknowledgment did not clear pending control');return true;});
  await evaluate(cdp, `window.__BEANHOUSE_TIMEOUT_SCALE__=.001`);
  tv.send(JSON.stringify({type:'transfer-status',transferId:firstOffer.transferId,attemptId:firstOffer.attemptId,state:'progress',received:1,total:firstOffer.size,rate:1024}));
  await eventually(async()=>{if(!await evaluate(cdp, `!!document.querySelector('[data-queue-action="retry"]')&&document.querySelector('#progress-label').textContent.includes('No delivery progress')`))throw new Error('Native progress inactivity did not become retryable');return true;});
  await evaluate(cdp, `delete window.__BEANHOUSE_TIMEOUT_SCALE__;document.querySelector('[data-queue-action="retry"]').click();window.beamNativeReady('first-retry.mp4',1,'browser-native-a','127.0.0.1')`);
  const firstRetryOfferPending=nextSocketMessage(tv,message=>message.type==='http-offer'&&message.transferId==='browser-native-a'&&message.attemptId!==firstOffer.attemptId,5000,'first retry offer');
  await evaluate(cdp, `document.querySelector('#send').click()`);
  const firstRetryOffer=await firstRetryOfferPending;
  tv.send(JSON.stringify({type:'transfer-status',transferId:firstRetryOffer.transferId,attemptId:firstRetryOffer.attemptId,state:'accepted',total:firstRetryOffer.size}));
  tv.send(JSON.stringify({type:'transfer-status',transferId:firstRetryOffer.transferId,attemptId:firstRetryOffer.attemptId,state:'progress',received:firstRetryOffer.size,total:firstRetryOffer.size,rate:1024}));
  await evaluate(cdp, `(()=>{window.__terminalHistoryBefore=document.querySelectorAll('.history-item').length;window.__terminalHistorySetItem=Storage.prototype.setItem;Storage.prototype.setItem=function(key,value){if(key==='beanhouse:courier-history')throw new DOMException('history quota exhausted','QuotaExceededError');return window.__terminalHistorySetItem.call(this,key,value)}})()`);
  tv.send(JSON.stringify({type:'transfer-status',transferId:firstRetryOffer.transferId,attemptId:firstRetryOffer.attemptId,state:'complete',received:firstRetryOffer.size,total:firstRetryOffer.size}));
  await eventually(async()=>{const state=await evaluate(cdp, `({queue:document.querySelectorAll('.queue-item').length,history:document.querySelectorAll('.history-item').length,before:window.__terminalHistoryBefore,message:document.querySelector('#history-message').textContent,error:document.querySelector('#history-message').classList.contains('error')})`);if(state.queue!==1||state.history!==state.before+1||!state.message.includes('shown for this session')||!state.error)throw new Error('Failed terminal history write was not shown honestly: '+JSON.stringify(state));return true;});
  await evaluate(cdp, `Storage.prototype.setItem=window.__terminalHistorySetItem;delete window.__terminalHistorySetItem`);
  tv.send(JSON.stringify({type:'transfer-status',transferId:firstRetryOffer.transferId,attemptId:firstRetryOffer.attemptId,state:'complete',received:firstRetryOffer.size,total:firstRetryOffer.size}));
  await new Promise(resolve=>setTimeout(resolve,150));
  assert.strictEqual(await evaluate(cdp, `document.querySelectorAll('.queue-item').length`),1,'duplicate terminal completion cannot consume the next row');

  const secondOfferPending=nextSocketMessage(tv,message=>message.type==='http-offer'&&message.transferId==='browser-native-b',5000,'second offer');
  await evaluate(cdp, `window.__BEANHOUSE_AUTO_ADVANCE_DELAY__=25;window.beamNativeReady('second.mp4',1,'browser-native-b','127.0.0.1')`);
  const secondOffer=await secondOfferPending;
  await evaluate(cdp, `delete window.__BEANHOUSE_AUTO_ADVANCE_DELAY__`);
  const cancelPending=nextSocketMessage(tv,message=>message.type==='transfer-control'&&message.transferId===secondOffer.transferId&&message.action==='cancel',5000,'cancel control');
  await evaluate(cdp, `document.querySelector('#cancel').click()`);
  assert.strictEqual((await cancelPending).attemptId,secondOffer.attemptId);
  tv.send(JSON.stringify({type:'transfer-status',transferId:secondOffer.transferId,attemptId:secondOffer.attemptId,state:'canceled'}));
  await eventually(async()=>{if(!await evaluate(cdp, `!!document.querySelector('[data-queue-action="retry"]')`))throw new Error('Canceled row did not offer retry');return true;});
  assert.strictEqual(await evaluate(cdp, `document.querySelector('#history-message').textContent===''&&JSON.parse(localStorage.getItem('beanhouse:courier-history')).length===document.querySelectorAll('.history-item').length`),true,'a later successful terminal write recovers the earlier in-memory journey and clears session-only feedback');
  await evaluate(cdp, `delete window.__terminalHistoryBefore`);
  await evaluate(cdp, `document.querySelector('[data-queue-action="retry"]').click()`);
  await evaluate(cdp, `window.beamNativeReady('retry.mp4',1,'browser-native-b','127.0.0.1')`);
  const retryOfferPending=nextSocketMessage(tv,message=>message.type==='http-offer'&&message.transferId==='browser-native-b'&&message.attemptId!==secondOffer.attemptId,5000,'retry offer');
  await evaluate(cdp, `document.querySelector('#send').click()`);
  const retryOffer=await retryOfferPending;
  tv.send(JSON.stringify({type:'transfer-status',transferId:secondOffer.transferId,attemptId:secondOffer.attemptId,state:'complete'}));
  await new Promise(resolve=>setTimeout(resolve,150));
  assert.strictEqual(await evaluate(cdp, `document.querySelectorAll('.queue-item').length`),1,'late completion from canceled attempt is ignored during retry');
  tv.send(JSON.stringify({type:'transfer-status',transferId:retryOffer.transferId,attemptId:retryOffer.attemptId,state:'accepted',total:retryOffer.size}));
  tv.send(JSON.stringify({type:'transfer-status',transferId:retryOffer.transferId,attemptId:retryOffer.attemptId,state:'progress',received:retryOffer.size,total:retryOffer.size,rate:1024}));
  tv.send(JSON.stringify({type:'transfer-status',transferId:retryOffer.transferId,attemptId:retryOffer.attemptId,state:'complete',received:retryOffer.size,total:retryOffer.size}));
  await eventually(async()=>{if(await evaluate(cdp, `document.querySelectorAll('.queue-item').length`))throw new Error('Retried row did not complete');return true;});
  assert.strictEqual(await evaluate(cdp, `document.querySelector('#progress-wrap').getAttribute('aria-live')`),null,'rapid progress wrapper is not a live region');
  assert.strictEqual(await evaluate(cdp, `document.querySelector('#progress-track').hasAttribute('aria-valuetext')`),true,'progress exposes semantic value text');
  assert.strictEqual(await evaluate(cdp, `!!document.querySelector('#transfer-announcement[aria-live="polite"]')`),true,'state transitions have a dedicated live region');

  await evaluate(cdp, `(()=>{window.__BEANHOUSE_TIMEOUT_SCALE__=.001;const file=new File([new Uint8Array([1,2,3])],'hung-handle.mp4',{type:'video/mp4'});file.slice=function(){return{arrayBuffer:function(){return new Promise(function(){})}}};const dt=new DataTransfer();dt.items.add(file);const input=document.querySelector('#file');input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}))})()`);
  await eventually(async()=>{if(!await evaluate(cdp, `document.querySelector('.preflight')&&document.querySelector('.preflight').textContent.includes('could not be read')`))throw new Error('Hung file identity read did not settle at its deadline');return true;},3000);
  await evaluate(cdp, `delete window.__BEANHOUSE_TIMEOUT_SCALE__;document.querySelector('#clear').click()`);

  await evaluate(cdp, `(()=>{const file=new File([new Uint8Array([1,2,3])],'revoked.mp4',{type:'video/mp4'});window.__badFile=file;window.__badSlice=file.slice;file.slice=function(){return{arrayBuffer:function(){return Promise.reject(new Error('revoked file handle'))}}};const dt=new DataTransfer();dt.items.add(file);const input=document.querySelector('#file');input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  await eventually(async()=>{if(!await evaluate(cdp, `document.querySelector('.preflight')&&document.querySelector('.preflight').textContent.includes('could not be read')`))throw new Error('Unreadable file warning not rendered');return true;},12000);
  assert.strictEqual(await evaluate(cdp, `document.querySelector('#send').disabled`),true,'unreadable files cannot be sent');
  assert.strictEqual(await evaluate(cdp, `!!document.querySelector('[data-queue-action="retry"]')&&!!document.querySelector('[data-queue-action="skip"]')`),true,'unreadable file exposes retry and skip actions');
  assert.strictEqual(await evaluate(cdp, `(()=>{const event=new Event('beforeunload',{cancelable:true});window.dispatchEvent(event);return event.defaultPrevented})()`),true,'staged work activates the unload guard');
  await evaluate(cdp, `window.__badFile.slice=window.__badSlice;document.querySelector('[data-queue-action="retry"]').click()`);
  await eventually(async()=>{if(!await evaluate(cdp, `!document.querySelector('.preflight').textContent.includes('could not be read')&&!document.querySelector('[data-queue-action="retry"]')`))throw new Error('Unreadable file retry did not rerun inspection');return true;},12000);
  await evaluate(cdp, `delete window.__badFile;delete window.__badSlice;document.querySelector('#clear').focus();document.querySelector('#clear').click()`);
  assert.strictEqual(await evaluate(cdp, `document.activeElement===document.querySelector('#file')`),true,'clearing the last queue row restores keyboard focus to the file picker');
  assert.strictEqual(await evaluate(cdp, `(()=>{const event=new Event('beforeunload',{cancelable:true});window.dispatchEvent(event);return event.defaultPrevented})()`),false,'an empty queue does not activate the unload guard');

  await evaluate(cdp, `(()=>{window.__anchorClick=HTMLAnchorElement.prototype.click;HTMLAnchorElement.prototype.click=function(){window.__downloadName=this.download};document.querySelector('#export-diagnostics').click()})()`);
  await eventually(async()=>{if(!await evaluate(cdp, `window.__downloadName==='beanhouse-tv-combined-diagnostics.jsonl'`))throw new Error('Combined diagnostics download not produced');return true;});
  await evaluate(cdp, `HTMLAnchorElement.prototype.click=window.__anchorClick;delete window.__anchorClick`);
  await evaluate(cdp, `(()=>{window.__BEANHOUSE_TIMEOUT_SCALE__=.001;window.__exportFetch=window.fetch;window.__anchorClick=HTMLAnchorElement.prototype.click;HTMLAnchorElement.prototype.click=function(){window.__fallbackDownload=this.download};window.fetch=function(url,options){if(String(url)==='/api/diagnostics'){window.__exportHeaders=options&&options.headers;return new Promise(function(){});}return window.__exportFetch(url,options)};document.querySelector('#export-diagnostics').click()})()`);
  await eventually(async()=>{if(!await evaluate(cdp, `window.__fallbackDownload==='beanhouse-tv-house-courier-browser-diagnostics.jsonl'&&!document.querySelector('#export-diagnostics').disabled`))throw new Error('Hung diagnostics export did not produce bounded local fallback');return true;});
  assert.strictEqual(await evaluate(cdp, `!!(window.__exportHeaders&&window.__exportHeaders['X-Beam-Request-ID'])`),true,'diagnostic export propagates a request ID');
  await evaluate(cdp, `window.fetch=window.__exportFetch;HTMLAnchorElement.prototype.click=window.__anchorClick;delete window.__exportFetch;delete window.__exportHeaders;delete window.__anchorClick;delete window.__BEANHOUSE_TIMEOUT_SCALE__`);
  await evaluate(cdp, `(()=>{window.__BEANHOUSE_TIMEOUT_SCALE__=.001;window.__exportBodyFetch=window.fetch;window.__anchorClick=HTMLAnchorElement.prototype.click;HTMLAnchorElement.prototype.click=function(){window.__bodyFallbackDownload=this.download};window.fetch=function(url,options){if(String(url)==='/api/diagnostics')return Promise.resolve({ok:true,status:200,body:null,text:function(){return new Promise(function(){})}});return window.__exportBodyFetch(url,options)};document.querySelector('#export-diagnostics').click()})()`);
  await eventually(async()=>{if(!await evaluate(cdp, `window.__bodyFallbackDownload==='beanhouse-tv-house-courier-browser-diagnostics.jsonl'&&!document.querySelector('#export-diagnostics').disabled`))throw new Error('Hung diagnostics response body did not produce bounded local fallback');return true;});
  await evaluate(cdp, `window.fetch=window.__exportBodyFetch;HTMLAnchorElement.prototype.click=window.__anchorClick;delete window.__exportBodyFetch;delete window.__anchorClick;delete window.__BEANHOUSE_TIMEOUT_SCALE__`);
  tv.close();
  const queueScreenshot = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  fs.writeFileSync('/tmp/beanhouse-browser-queue.png', Buffer.from(queueScreenshot.data, 'base64'));

  const structured = JSON.parse(await evaluate(cdp, `localStorage.getItem('beanhouse:courier-diagnostics')`));
  assert.ok(structured.some(item => item.event === 'logger_ready' && item.event_id && item.session_id && item.device_id && Number.isFinite(item.monotonic_ms)));
  assert.ok(structured.every(item=>item.timestamp&&Number.isFinite(Date.parse(item.timestamp))&&item.severity&&item.component&&item.route&&item.operation&&item.event&&item.details&&typeof item.details==='object'),'browser events use the canonical structured envelope');
  assert.ok(structured.some(item=>item.event==='uncaught_error'&&item.error&&!JSON.stringify(item).includes('browser-secret')),'browser uncaught errors are captured and sanitized');
  assert.ok(structured.some(item=>item.event==='unhandled_rejection'&&item.error&&!JSON.stringify(item).includes('browser-rejection-secret')),'browser unhandled rejections are captured and sanitized');
  assert.ok(structured.some(item => item.event === 'browser_preflight_completed'));
  assert.ok(structured.some(item=>item.event==='file_staged'&&item.details.file_name==='[REDACTED_FILE].mp4')&&!JSON.stringify(structured).includes('example-one.mp4'),'browser diagnostics retain useful media type without retaining the filename');
  const sourceStarts=structured.filter(item=>item.component==='source'&&item.event==='request_started');
  assert.ok(sourceStarts.every(item=>item.route.indexOf('/api/source-roots')===0&&item.details.route.indexOf('/api/source-roots')===0),'source API events record their sanitized API route instead of the page route');
  assert.ok(sourceStarts.some(start=>start.request_id&&structured.some(item=>item.component==='source'&&['request_completed','request_failed'].includes(item.event)&&item.request_id===start.request_id&&item.details&&start.details&&item.details.request_id===start.details.request_id)),'source browser/server operations retain a shared canonical request ID through terminal logging');
  const uploadStarts=structured.filter(item=>item.component==='diagnostics'&&item.event==='upload_started');
  assert.ok(uploadStarts.length>0&&uploadStarts.length<20&&uploadStarts.every(item=>item.request_id&&item.route==='/api/logs'),'diagnostic upload attempts are correlated without a self-sustaining/noisy event loop');
  const exportStarts=structured.filter(item=>item.component==='diagnostics'&&item.event==='export_requested');
  assert.ok(exportStarts.length&&exportStarts.every(item=>item.request_id&&item.route==='/api/diagnostics'&&structured.some(end=>end.component==='diagnostics'&&['exported','combined_export_fallback'].includes(end.event)&&end.request_id===item.request_id)),'diagnostic export start and terminal evidence share the API request ID');
  await evaluate(cdp, `document.querySelector('#clear').click()`);
  assert.strictEqual(await evaluate(cdp, `document.querySelectorAll('.queue-item').length`), 0);

  await evaluate(cdp, `(()=>{const events=JSON.parse(localStorage.getItem('beanhouse:courier-diagnostics')||'[]'),last=events[events.length-1];if(last)localStorage.setItem('beanhouse:courier-diagnostics-uploaded',last.event_id);localStorage.setItem('beanhouse:courier-history', JSON.stringify([{id:'test',name:'Family Night.mp4',size:1048576,state:'complete',finishedAt:new Date().toISOString(),elapsedMs:65000,transport:'Browser direct'}]));localStorage.setItem('beanhouse:courier-direct-pending','{"broken":')})()`);
  const loaded = cdp.wait('Page.loadEventFired');
  await cdp.send('Page.reload', { ignoreCache: true });
  await loaded;
  await eventually(async () => {
    if (!await evaluate(cdp, `document.querySelectorAll('.history-item').length === 1`)) throw new Error('History not restored');
    return true;
  });
  assert.strictEqual(await evaluate(cdp, `document.querySelector('.history-item').textContent.includes('1m 05s')`),true,'history renders stored elapsed duration');
  await evaluate(cdp, `document.querySelector('#clear-history').focus();document.querySelector('#clear-history').click()`);
  await eventually(async()=>{if(!await evaluate(cdp, `document.querySelector('#source-dialog').open&&document.querySelector('#source-dialog-title').textContent==='Clear recent journeys?'&&document.querySelector('#source-dialog-description').textContent.includes('1 delivery record')&&document.activeElement===document.querySelector('#source-dialog-confirm')`))throw new Error('History confirmation did not explain/focus the destructive action');return true;});
  await evaluate(cdp, `document.querySelector('#source-dialog [value="cancel"]').click()`);
  await eventually(async()=>{if(!await evaluate(cdp, `!document.querySelector('#source-dialog').open&&document.querySelectorAll('.history-item').length===1&&document.activeElement===document.querySelector('#clear-history')`))throw new Error('Canceling history clear removed data or lost invoking focus');return true;});
  await evaluate(cdp, `(()=>{window.__historySetItem=Storage.prototype.setItem;Storage.prototype.setItem=function(key,value){if(key==='beanhouse:courier-history')throw new DOMException('writes blocked','SecurityError');return window.__historySetItem.call(this,key,value)};document.querySelector('#clear-history').click()})()`);
  await eventually(async()=>{if(!await evaluate(cdp, `document.querySelector('#source-dialog').open`))throw new Error('History confirmation did not reopen');return true;});
  await evaluate(cdp, `(()=>{const dialog=document.querySelector('#source-dialog'),event=new MouseEvent('click',{bubbles:true,cancelable:true});dialog.addEventListener('close',function(){window.__failedClearReturnValue=dialog.returnValue},{once:true});window.__failedClearConfirmCanceled=!document.querySelector('#source-dialog-confirm').dispatchEvent(event)&&event.defaultPrevented})()`);
  await eventually(async()=>{const state=await evaluate(cdp, `({visible:document.querySelectorAll('.history-item').length,durable:JSON.parse(localStorage.getItem('beanhouse:courier-history')).length,message:document.querySelector('#history-message').textContent,focus:document.activeElement.id,dialogOpen:document.querySelector('#source-dialog').open,returnValue:window.__failedClearReturnValue,defaultCanceled:window.__failedClearConfirmCanceled})`);if(state.visible!==1||state.durable!==1||!state.message.includes('Nothing was removed.')||state.focus!=='history-heading'||state.dialogOpen||state.returnValue!=='confirm'||!state.defaultCanceled)throw new Error('Failed history clear did not preserve data, report locally, and restore focus through one owned dialog settlement: '+JSON.stringify(state));return true;});
  await evaluate(cdp, `Storage.prototype.setItem=window.__historySetItem;delete window.__historySetItem;document.querySelector('#clear-history').click()`);
  await eventually(async()=>{if(!await evaluate(cdp, `document.querySelector('#source-dialog').open`))throw new Error('History confirmation did not open for retry');return true;});
  await evaluate(cdp, `document.querySelector('#source-dialog-confirm').click()`);
  await eventually(async()=>{if(!await evaluate(cdp, `document.querySelectorAll('.history-item').length===0&&document.querySelector('#history-message').textContent.includes('was cleared')&&document.activeElement===document.querySelector('#history-heading')`))throw new Error('Successful history clear did not commit, confirm locally, and restore focus');return true;});
  assert.strictEqual(await evaluate(cdp, `document.querySelector('#diagnostic-health').textContent.includes('local data recovered')&&document.querySelector('#diagnostic-health').title.includes('resume checkpoints')`),true,'malformed local state is reset with an attributed recovery notice');
  assert.ok(await evaluate(cdp, `Number((document.querySelector('#diagnostic-health').textContent.match(/(\\d+) queued/)||[])[1])<20`),'production event_id cursor prevents the retained buffer from appearing wholly unsent after reload');
  const boundedStorageScript=await cdp.send('Page.addScriptToEvaluateOnNewDocument',{source:`(()=>{localStorage.setItem('beanhouse:courier-history',JSON.stringify(Array.from({length:55},(_,index)=>({id:'bounded-'+index,name:'Journey '+index+'.mp4',size:1024,state:'complete',finishedAt:new Date(Date.now()-index*1000).toISOString()}))));localStorage.setItem('beanhouse:courier-diagnostics',JSON.stringify(Array.from({length:1002},(_,index)=>({event_id:'bounded-event-'+index,time:new Date(Date.now()-1002+index).toISOString(),component:'test',event:'bounded'}))))})()`});
  const boundedHistoryLoaded=cdp.wait('Page.loadEventFired');await cdp.send('Page.reload',{ignoreCache:true});await boundedHistoryLoaded;
  await cdp.send('Page.removeScriptToEvaluateOnNewDocument',{identifier:boundedStorageScript.identifier});
  await eventually(async()=>{if(!await evaluate(cdp, `document.querySelectorAll('.history-item').length===50`))throw new Error('Restored history was not bounded to 50 entries');return true;});
  const boundedState=await evaluate(cdp, `(()=>{const history=JSON.parse(localStorage.getItem('beanhouse:courier-history')),events=JSON.parse(localStorage.getItem('beanhouse:courier-diagnostics'));return{historyLength:history.length,historyFirst:history[0]&&history[0].id,historyHasLast:history.some(item=>item.id==='bounded-54'),eventLength:events.length,eventHasNewest:events.some(item=>item.event_id==='bounded-event-1001'),eventHasOldest:events.some(item=>item.event_id==='bounded-event-0'),eventFirst:events[0]&&events[0].event_id,eventLast:events[events.length-1]&&events[events.length-1].event_id}})()`);
  assert.ok(boundedState.historyLength===50&&boundedState.historyFirst==='bounded-0'&&!boundedState.historyHasLast&&boundedState.eventLength<=1000&&boundedState.eventHasNewest&&!boundedState.eventHasOldest,'startup bounds retain newest-first history head and oldest-first diagnostic tail: '+JSON.stringify(boundedState));
  assert.strictEqual(await evaluate(cdp, `document.querySelector('#history').hasAttribute('aria-live')`),false,'history rerenders do not flood the live region; concise history status uses the dedicated message');

  const corruptStorageScript=await cdp.send('Page.addScriptToEvaluateOnNewDocument',{source:`(()=>{const now=Date.now(),pending=Object.fromEntries(Array.from({length:105},(_,index)=>{const fingerprint='recent-'+index;return[fingerprint,{transferId:'transfer-'+index,fingerprint,name:'Recent '+index+'.mp4',size:1024,lastModified:1,updatedAt:now-index}]}));pending['preserved-fingerprint']={transferId:'preserved-transfer',fingerprint:'preserved-fingerprint',name:'Keep Me.mp4',size:1024,lastModified:1,updatedAt:now+1};pending['expired-fingerprint']={transferId:'expired-transfer',fingerprint:'expired-fingerprint',name:'Expired.mp4',size:1024,lastModified:1,updatedAt:now-8*24*60*60*1000};pending.bad={transferId:'x',updatedAt:now};pending.orphan={transferId:'orphan-transfer',fingerprint:'different-key',name:'Orphan.mp4',size:1024,lastModified:1,updatedAt:now};localStorage.setItem('beanhouse:courier-history',JSON.stringify([{id:'preserved-history',name:'Keep Me.mp4',size:1024,state:'complete',finishedAt:new Date().toISOString()},{name:'',size:-1,state:'mystery',finishedAt:'never'}]));localStorage.setItem('beanhouse:courier-direct-pending',JSON.stringify(pending));localStorage.setItem('beanhouse:courier-diagnostics',JSON.stringify([{event_id:'preserved-event',time:new Date().toISOString(),component:'test',event:'preserved'},null]));localStorage.setItem('beanhouse:courier-diagnostics-health',JSON.stringify({dropped:'many',retryAt:'later'}))})()`});
  const corruptShapeLoaded=cdp.wait('Page.loadEventFired');await cdp.send('Page.reload',{ignoreCache:true});await corruptShapeLoaded;
  await cdp.send('Page.removeScriptToEvaluateOnNewDocument',{identifier:corruptStorageScript.identifier});
  await eventually(async()=>{if(!await evaluate(cdp, `document.querySelector('#diagnostic-health').textContent.includes('local data recovered')`))throw new Error('Shape-corrupt local records were not recovered');return true;});
  assert.strictEqual(await evaluate(cdp, `document.querySelectorAll('.history-item').length===1&&document.querySelector('.history-item').textContent.includes('Keep Me.mp4')`),true,'localized history corruption preserves valid sibling records');
  assert.strictEqual(await evaluate(cdp, `(()=>{const pending=JSON.parse(localStorage.getItem('beanhouse:courier-direct-pending')),events=JSON.parse(localStorage.getItem('beanhouse:courier-diagnostics')),history=JSON.parse(localStorage.getItem('beanhouse:courier-history'));return Object.keys(pending).length===100&&pending['preserved-fingerprint'].transferId==='preserved-transfer'&&!pending['expired-fingerprint']&&!pending['recent-104']&&events.some(item=>item&&item.event_id==='preserved-event')&&events.every(Boolean)&&history.length===1&&history[0].id==='preserved-history'})()`),true,'localized corruption and startup retention rewrite collections while preserving the newest usable checkpoints, diagnostics, and history');
  const shapeHealthTitle=await evaluate(cdp, `document.querySelector('#diagnostic-health').title`);
  assert.ok(shapeHealthTitle.includes('transfer history')&&shapeHealthTitle.includes('resume checkpoints')&&shapeHealthTitle.includes('browser diagnostics')&&!shapeHealthTitle.includes('bad'),`shape-corrupt records are attributed and ephemeral health fields are sanitized: ${shapeHealthTitle}`);

  const unreadStorageScript=await cdp.send('Page.addScriptToEvaluateOnNewDocument',{source:`(()=>{const original=Storage.prototype.getItem,blocked=new Set(['beanhouse:courier-device-id','beanhouse:courier-diagnostics','beanhouse:courier-auto-advance']);localStorage.setItem('beanhouse:courier-device-id','durable-device');localStorage.setItem('beanhouse:courier-diagnostics',JSON.stringify([{event_id:'durable-event',time:new Date().toISOString(),component:'test',event:'durable'}]));localStorage.setItem('beanhouse:courier-auto-advance','true');window.__unreadStorageGet=original;Storage.prototype.getItem=function(key){if(blocked.has(key)){blocked.delete(key);throw new DOMException('transient read denied','SecurityError')}return original.call(this,key)}})()`});
  const unreadStorageLoaded=cdp.wait('Page.loadEventFired');await cdp.send('Page.reload',{ignoreCache:true});await unreadStorageLoaded;
  await cdp.send('Page.removeScriptToEvaluateOnNewDocument',{identifier:unreadStorageScript.identifier});
  await eventually(async()=>{if(!await evaluate(cdp, `document.querySelector('#diagnostic-health').title.includes('browser diagnostics write')`))throw new Error('Unread storage write barrier was not surfaced');return true;});
  await evaluate(cdp, `document.querySelector('#auto-advance').click()`);
  assert.strictEqual(await evaluate(cdp, `(()=>{const read=window.__unreadStorageGet;return read.call(localStorage,'beanhouse:courier-device-id')==='durable-device'&&JSON.parse(read.call(localStorage,'beanhouse:courier-diagnostics'))[0].event_id==='durable-event'&&read.call(localStorage,'beanhouse:courier-auto-advance')==='true'})()`),true,'a transient read failure fails closed instead of overwriting durable identity, diagnostics, or preferences after access recovers');
  await evaluate(cdp, `Storage.prototype.getItem=window.__unreadStorageGet;delete window.__unreadStorageGet`);

  const robustnessScript=await cdp.send('Page.addScriptToEvaluateOnNewDocument',{source:`(()=>{window.__online=false;Object.defineProperty(navigator,'onLine',{configurable:true,get:function(){return window.__online}});const original=Storage.prototype.getItem;window.__originalStorageGet=original;Storage.prototype.getItem=function(key){if(key==='beanhouse:courier-history')throw new DOMException('reads blocked','SecurityError');return original.call(this,key)};class FakeWebSocket{constructor(){window.__fakeWsCount=(window.__fakeWsCount||0)+1;this.readyState=0;setTimeout(()=>{if(this.readyState===0&&this.onmessage){this.onmessage({data:'null'});this.onmessage({data:'{"type":"signal","data":null}'})}},0);setTimeout(()=>{if(this.readyState===0){this.readyState=3;if(this.onclose)this.onclose({code:1006,reason:'closed before open',wasClean:false})}},10)}close(){if(this.readyState===3)return;this.readyState=3;if(this.onclose)this.onclose({code:1000,reason:'closed',wasClean:true})}send(){} }FakeWebSocket.CONNECTING=0;FakeWebSocket.OPEN=1;FakeWebSocket.CLOSING=2;FakeWebSocket.CLOSED=3;window.WebSocket=FakeWebSocket})()`});
  const robustnessLoaded=cdp.wait('Page.loadEventFired');await cdp.send('Page.reload',{ignoreCache:true});await robustnessLoaded;
  await eventually(async()=>{if(!await evaluate(cdp, `document.querySelector('#diagnostic-health').title.includes('transfer history read')`))throw new Error('Blocked storage read not surfaced');return true;});
  await evaluate(cdp, `document.querySelector('#pair-button').click()`);
  await new Promise(resolve=>setTimeout(resolve,50));
  assert.strictEqual(await evaluate(cdp, `(window.__fakeWsCount||0)===0&&document.querySelector('#pair-message').textContent.includes('offline')`),true,'offline connection intent waits without socket retry churn');
  await evaluate(cdp, `window.__online=true;window.dispatchEvent(new Event('online'));window.dispatchEvent(new Event('online'))`);
  await new Promise(resolve=>setTimeout(resolve,100));
  assert.strictEqual(await evaluate(cdp, `window.__fakeWsCount`),1,'connection registration is single-flight and close-before-open settles without duplicate sockets');
  assert.strictEqual(await evaluate(cdp, `(()=>{const events=JSON.parse(localStorage.getItem('beanhouse:courier-diagnostics'));return ['invalid_shape','invalid_signal_shape'].every(reason=>events.some(item=>item.component==='protocol'&&item.event==='message_rejected'&&item.details.reason===reason))})()`),true,'shape-invalid signaling envelopes and nested data are rejected locally without an uncaught browser error');
  await evaluate(cdp, `document.querySelector('#pair-button').click();Storage.prototype.getItem=window.__originalStorageGet`);
  await cdp.send('Page.removeScriptToEvaluateOnNewDocument',{identifier:robustnessScript.identifier});

  const desktopScreenshot = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  fs.writeFileSync('/tmp/beanhouse-browser-desktop.png', Buffer.from(desktopScreenshot.data, 'base64'));
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  assert.strictEqual(await evaluate(cdp, `document.documentElement.scrollWidth <= 390`), true, 'Mobile layout must not overflow horizontally');
  const screenshot = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  fs.writeFileSync('/tmp/beanhouse-browser-mobile.png', Buffer.from(screenshot.data, 'base64'));
  const accessibility = await cdp.send('Accessibility.getFullAXTree');
  const names = accessibility.nodes.map(node => node.name && node.name.value).filter(Boolean);
  assert.ok(names.includes('Choose or drop videos'));
  assert.ok(names.includes('Recent journeys'));
  assert.ok(names.includes('Shared folders'));

  const errors = cdp.events.filter(event => event.method === 'Runtime.exceptionThrown' || event.method === 'Log.entryAdded' && event.params.entry && event.params.entry.level === 'error');
  assert.deepStrictEqual(errors, [], `Browser errors: ${JSON.stringify(errors)}`);
  cdp.close();
  console.log('BeanHouse browser sender UI checks passed: shared-folder management, batch controls, queue states, preflight, history, diagnostics, accessibility, mobile layout');
}

run().finally(async () => {
  await Promise.all([stopChild(server, 'Test server'), stopChild(chromium, 'Chromium')]);
  try { fs.rmSync(root, { recursive: true, force: true }); } catch {}
}).catch(error => { console.error(error.stack || error); process.exitCode = 1; });
