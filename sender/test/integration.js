'use strict';

const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const { WebSocket } = require('ws');
const StructuredLog = require('../public/structured-log');

const port = 18787;
const token = 'integration-test-token';
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'beanhouse-test-'));
const diagnosticsDir = root + '-diagnostics';
const diagnosticsName = 'beanhouse-integration.jsonl';
const diagnosticsFile = path.join(diagnosticsDir, diagnosticsName);
const payload = Buffer.from('0123456789abcdefghijklmnopqrstuvwxyz');
fs.writeFileSync(path.join(root, 'sample.mkv'), payload);
fs.writeFileSync(path.join(root, 'sample.en.srt'), '1\n00:00:00,000 --> 00:00:01,000\nHello from BeanHouse\n');
fs.writeFileSync(path.join(root, 'SAMPLE.en-US.forced.srt'), '1\n00:00:00,000 --> 00:00:01,000\nForced for BeanHouse\n');
fs.writeFileSync(path.join(root, 'sample.eng.sdh.vtt'), 'WEBVTT\n\n00:00.000 --> 00:01.000\nAccessible BeanHouse captions\n');
fs.writeFileSync(path.join(root, 'sample commentary.srt'), '1\n00:00:00,000 --> 00:00:01,000\nDo not associate by prefix alone\n');
fs.writeFileSync(path.join(root, 'unrelated.srt'), '1\n00:00:00,000 --> 00:00:01,000\nIgnore me\n');
fs.writeFileSync(path.join(root, 'sample.bad.srt'), 'This is not valid SubRip content.\n');
const generatedVideo = path.join(root, 'probe.mp4');
const generated = spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=blue:s=320x180:d=0.5', '-c:v', 'mpeg4', '-y', generatedVideo]);
assert.strictEqual(generated.status, 0, String(generated.stderr));
const prepareVideo = path.join(root, 'prepare.mov');
const preparedSource = spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=green:s=320x180:d=1', '-c:v', 'libx265', '-tag:v', 'hvc1', '-pix_fmt', 'yuv420p', '-x265-params', 'pools=1:frame-threads=1', '-y', prepareVideo]);
assert.strictEqual(preparedSource.status, 0, String(preparedSource.stderr));
fs.copyFileSync(prepareVideo,path.join(root,'prepare-cancel.mov'));
const presetVideo = path.join(root, 'preset.mp4');
const presetSource = spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=red:s=320x180:d=1', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-ac', '2', '-ar', '48000', '-shortest', '-y', presetVideo]);
assert.strictEqual(presetSource.status, 0, String(presetSource.stderr));
const ffmpegBinary = spawnSync('sh', ['-c', 'command -v ffmpeg'], { encoding: 'utf8' }).stdout.trim();
assert.ok(ffmpegBinary, 'ffmpeg executable not found');
const slowFfmpeg = path.join(root, 'slow-ffmpeg.sh');
fs.writeFileSync(slowFfmpeg, `#!/bin/sh\nsleep 0.35\nexec "${ffmpegBinary}" "$@"\n`, { mode: 0o755 });
const child = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
  env: { ...process.env, BEANHOUSE_PORT: String(port), BEANHOUSE_HOST: '127.0.0.1', BEANHOUSE_MEDIA_ROOTS: root, BEANHOUSE_SOURCE_REGISTRY_FILE: path.join(root,'source-roots.json'), BEANHOUSE_SOURCE_TOKEN: token, BEANHOUSE_DIAGNOSTICS_DIR: diagnosticsDir, BEANHOUSE_DIAGNOSTICS_NAME: diagnosticsName, BEANHOUSE_FFMPEG_PATH: slowFfmpeg, BEANHOUSE_THUMBNAIL_CONCURRENCY: '1', BEANHOUSE_THUMBNAIL_QUEUE: '1', BEANHOUSE_PREPARE_DIR: path.join(root,'prepared-cache'), BEANHOUSE_PREPARE_MIN_FREE_BYTES: '0', BEANHOUSE_PREPARE_CACHE_BYTES: String(64*1024*1024) },
  stdio: ['ignore', 'pipe', 'pipe']
});

function waitForServer() {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Server did not start')), 5000);
    child.stdout.on('data', data => {
      if (/Beam Sender ready|"event":"server_ready"/.test(String(data))) { clearTimeout(timeout); resolve(); }
    });
    child.once('exit', code => reject(new Error(`Server exited early (${code})`)));
  });
}

function waitFor(predicate, timeoutMs = 3000) {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const poll = () => {
      try { if (predicate()) { resolve(); return; } } catch {}
      if (Date.now() - started >= timeoutMs) { reject(new Error('Condition timeout')); return; }
      setTimeout(poll, 25);
    };
    poll();
  });
}
function delay(ms) { return new Promise(resolve => setTimeout(resolve,ms)); }

function abortDownload(route) {
  return new Promise((resolve,reject)=>{const request=http.get(`http://127.0.0.1:${port}${route}`,response=>{response.once('data',()=>{response.destroy();resolve();});response.on('error',error=>{if(error.code==='ECONNRESET')resolve();else reject(error);});response.resume();});request.on('error',reject);});
}

function diagnosticEvents() {
  if (!fs.existsSync(diagnosticsFile)) return [];
  return fs.readFileSync(diagnosticsFile, 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
}

function openSocket() {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    socket.once('open', () => resolve(socket));
    socket.once('error', reject);
  });
}

function nextMessage(socket, predicate) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => { socket.off('message', onMessage); reject(new Error('WebSocket message timeout')); }, 3000);
    function onMessage(raw) {
      const message = JSON.parse(String(raw));
      if (!predicate(message)) return;
      clearTimeout(timeout); socket.off('message', onMessage); resolve(message);
    }
    socket.on('message', onMessage);
  });
}

function expectNoMessage(socket, predicate, timeoutMs = 250) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => { socket.off('message', onMessage); resolve(); }, timeoutMs);
    function onMessage(raw) {
      const message = JSON.parse(String(raw));
      if (!predicate(message)) return;
      clearTimeout(timeout);socket.off('message', onMessage);reject(new Error(`Unexpected WebSocket message: ${JSON.stringify(message)}`));
    }
    socket.on('message', onMessage);
  });
}

async function run() {
  await waitForServer();
  assert.notStrictEqual(path.resolve(diagnosticsDir), path.resolve(__dirname, '..', 'diagnostics'));
  fs.writeFileSync(diagnosticsFile+'.previous',Buffer.alloc(8*1024*1024,120));
  await abortDownload('/api/diagnostics');
  await waitFor(()=>diagnosticEvents().some(event=>event.event==='diagnostics_export_completed'&&event.outcome==='client_aborted'));
  fs.rmSync(diagnosticsFile+'.previous',{force:true});
  let response = await fetch(`http://127.0.0.1:${port}/api/sources`);
  assert.strictEqual(response.status, 403);

  response = await fetch(`http://127.0.0.1:${port}/api/sources?token=${token}`);
  assert.strictEqual(response.status, 200);
  assert.strictEqual((await response.json()).length, 1);

  response = await fetch(`http://127.0.0.1:${port}/api/devices?token=${token}`);
  assert.strictEqual(response.status, 200);
  const devices = await response.json();
  assert.strictEqual(devices.length, 1);
  assert.strictEqual(devices[0].type, 'computer');
  assert.strictEqual(devices[0].available, true);

  response = await fetch(`http://127.0.0.1:${port}/api/browse?token=${token}&source=0&path=`, { headers: { 'X-Beam-Request-Id': 'browse-initial' } });
  assert.strictEqual(response.headers.get('x-beam-request-id'),'browse-initial','server echoes the client request ID for cross-layer diagnostics');
  const catalog = await response.json();
  assert.ok(catalog.entries.some(entry => entry.name === 'sample.mkv'));
  const sampleEntry = catalog.entries.find(entry => entry.name === 'sample.mkv');
  assert.ok(sampleEntry.hashUrl);
  assert.strictEqual(sampleEntry.subtitles.length, 4, 'conventionally named subtitles are cataloged by name/label; SRT content validation is deferred to fetch time');
  assert.deepStrictEqual(sampleEntry.subtitles.map(item=>item.name),sampleEntry.subtitles.map(item=>item.name).slice().sort((left,right)=>left.localeCompare(right,undefined,{numeric:true,sensitivity:'base'})||left.localeCompare(right)),'subtitle tracks have deterministic ordering independent of filesystem enumeration');
  const englishSubtitle=sampleEntry.subtitles.find(item=>item.name==='sample.en.srt');
  const forcedSubtitle=sampleEntry.subtitles.find(item=>item.name==='SAMPLE.en-US.forced.srt');
  const sdhSubtitle=sampleEntry.subtitles.find(item=>item.name==='sample.eng.sdh.vtt');
  assert.strictEqual(englishSubtitle.language, 'en');
  assert.deepStrictEqual({language:forcedSubtitle.language,forced:forcedSubtitle.forced,cc:forcedSubtitle.cc},{language:'en-us',forced:true,cc:false});
  assert.deepStrictEqual({language:sdhSubtitle.language,forced:sdhSubtitle.forced,cc:sdhSubtitle.cc},{language:'eng',forced:false,cc:true});
  assert.ok(!sampleEntry.subtitles.some(item=>item.name==='sample commentary.srt'||item.name==='unrelated.srt'),'prefix-only and unrelated subtitle files are not falsely associated');
  const badSubtitle=sampleEntry.subtitles.find(item=>item.name==='sample.bad.srt');
  assert.ok(badSubtitle,'conventionally named SRTs are listed without reading their content at catalog time');
  response = await fetch(badSubtitle.url);
  assert.strictEqual(response.status,422,'an invalid SRT is rejected at fetch time instead of catalog time');
  response = await fetch(englishSubtitle.url);
  assert.strictEqual(response.status, 200);
  assert.ok((await response.text()).includes('Hello from BeanHouse'));
  response = await fetch(`http://127.0.0.1:${port}/api/hash?token=${token}&source=0&path=sample.mkv`);
  assert.strictEqual(response.status,200);
  const hashResult=await response.json();
  assert.strictEqual(hashResult.algorithm,'sha256');
  assert.strictEqual(hashResult.sha256,require('crypto').createHash('sha256').update(payload).digest('hex'));
  assert.strictEqual(hashResult.size,payload.length);

  for (let index = 0; index < 25; index += 1) fs.writeFileSync(path.join(root, `video-${String(index).padStart(2, '0')}.mp4`), payload);
  response = await fetch(`http://127.0.0.1:${port}/api/browse?token=${token}&source=0&path=&offset=0&limit=10`, { headers: { 'X-Beam-Request-Id': 'browse-page-a' } });
  const firstPage = await response.json();
  assert.strictEqual(firstPage.entries.length, 10);
  assert.strictEqual(firstPage.total, 31);
  assert.strictEqual(firstPage.hasMore, true);
  response = await fetch(`http://127.0.0.1:${port}/api/browse?token=${token}&source=0&path=&offset=21&limit=10`);
  const finalPage = await response.json();
  assert.strictEqual(finalPage.entries.length, 10);
  assert.strictEqual(finalPage.hasMore, false);

  const imageDirectory = path.join(root, 'Image Fixtures');
  const pngImage = path.join(imageDirectory, 'sample-image.png');
  const jpegImage = path.join(imageDirectory, 'sample-photo.jpg');
  fs.mkdirSync(imageDirectory, { recursive: true });
  const generatedPng = spawnSync(ffmpegBinary, ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=yellow:s=32x16', '-frames:v', '1', '-threads', '1', '-y', pngImage]);
  assert.strictEqual(generatedPng.status, 0, String(generatedPng.stderr));
  const generatedJpeg = spawnSync(ffmpegBinary, ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=magenta:s=24x18', '-frames:v', '1', '-threads', '1', '-q:v', '2', '-y', jpegImage]);
  assert.strictEqual(generatedJpeg.status, 0, String(generatedJpeg.stderr));

  response = await fetch(`http://127.0.0.1:${port}/api/browse?token=${token}&source=0&path=${encodeURIComponent('Image Fixtures')}`);
  const imageCatalog = await response.json();
  assert.strictEqual(response.status, 200);
  assert.deepStrictEqual(imageCatalog.entries.map(entry => [entry.name, entry.type]), [
    ['sample-image.png', 'image'],
    ['sample-photo.jpg', 'image']
  ]);
  for (const entry of imageCatalog.entries) {
    const expectedPath = path.join('Image Fixtures', entry.name);
    for (const [rawUrl, route, fit] of [[entry.url, '/media', 'auto'], [entry.originalUrl, '/media', null], [entry.thumbnailUrl, '/thumbnail', null], [entry.hashUrl, '/api/hash', null]]) {
      const catalogUrl = new URL(rawUrl);
      assert.strictEqual(catalogUrl.pathname, route);
      assert.strictEqual(catalogUrl.searchParams.get('token'), token);
      assert.strictEqual(catalogUrl.searchParams.get('source'), '0');
      assert.strictEqual(catalogUrl.searchParams.get('path'), expectedPath);
      assert.strictEqual(catalogUrl.searchParams.get('fit'), fit);
    }
  }

  const pngEntry = imageCatalog.entries.find(entry => entry.name === 'sample-image.png');
  response = await fetch(pngEntry.url);
  assert.strictEqual(response.status, 200);
  assert.strictEqual(response.headers.get('content-type'), 'image/png');
  assert.deepStrictEqual(Buffer.from(await response.arrayBuffer()), fs.readFileSync(pngImage));
  const jpegEntry = imageCatalog.entries.find(entry => entry.name === 'sample-photo.jpg');
  response = await fetch(jpegEntry.url);
  assert.strictEqual(response.status, 200);
  assert.strictEqual(response.headers.get('content-type'), 'image/jpeg');
  assert.deepStrictEqual(Buffer.from(await response.arrayBuffer()), fs.readFileSync(jpegImage));
  response = await fetch(pngEntry.thumbnailUrl);
  assert.strictEqual(response.status, 200);
  assert.strictEqual(response.headers.get('content-type'), 'image/jpeg');
  const imageThumbnail = Buffer.from(await response.arrayBuffer());
  assert.ok(imageThumbnail.length > 100 && imageThumbnail[0] === 0xff && imageThumbnail[1] === 0xd8, 'image thumbnail is a non-empty JPEG');

  const nestedImageDirectory = path.join(imageDirectory, 'Nested 2');
  const imageVideo = path.join(imageDirectory, 'sample-clip.mp4');
  fs.mkdirSync(nestedImageDirectory);
  fs.writeFileSync(imageVideo, Buffer.alloc(73, 3));
  fs.utimesSync(pngImage, new Date(1000), new Date(1000));
  fs.utimesSync(jpegImage, new Date(2000), new Date(2000));
  fs.utimesSync(imageVideo, new Date(3000), new Date(3000));
  const imageSizes = [pngImage, jpegImage].map(file => ({ name: path.basename(file), size: fs.statSync(file).size }));
  const imagesBySize = imageSizes.slice().sort((left, right) => right.size - left.size || left.name.localeCompare(right.name)).map(item => item.name);

  response = await fetch(`http://127.0.0.1:${port}/api/browse?token=${token}&source=0&path=${encodeURIComponent('Image Fixtures')}&media=images&sort=size&order=desc&offset=0&limit=2`);
  let catalogView = await response.json();
  assert.strictEqual(response.status, 200);
  assert.deepStrictEqual({ media: catalogView.media, sort: catalogView.sort, order: catalogView.order, total: catalogView.total, hasMore: catalogView.hasMore },
    { media: 'images', sort: 'size', order: 'desc', total: 3, hasMore: true });
  assert.deepStrictEqual(catalogView.entries.map(entry => entry.name), ['Nested 2', imagesBySize[0]], 'directories remain navigable while the full image set is sorted before pagination');
  response = await fetch(`http://127.0.0.1:${port}/api/browse?token=${token}&source=0&path=${encodeURIComponent('Image Fixtures')}&media=images&sort=size&order=desc&offset=2&limit=2`);
  catalogView = await response.json();
  assert.deepStrictEqual(catalogView.entries.map(entry => entry.name), [imagesBySize[1]], 'the second page continues the server-wide filtered order');
  assert.strictEqual(catalogView.total, 3);
  assert.strictEqual(catalogView.hasMore, false);

  response = await fetch(`http://127.0.0.1:${port}/api/browse?token=${token}&source=0&path=${encodeURIComponent('Image Fixtures')}&media=videos&sort=modified&order=asc`);
  catalogView = await response.json();
  assert.deepStrictEqual(catalogView.entries.map(entry => [entry.name, entry.type]), [['Nested 2', 'directory'], ['sample-clip.mp4', 'video']], 'a media filter never removes child-folder navigation');
  response = await fetch(`http://127.0.0.1:${port}/api/browse?token=${token}&source=0&path=${encodeURIComponent('Image Fixtures')}&q=sample&media=videos&sort=name&order=desc`);
  catalogView = await response.json();
  assert.deepStrictEqual(catalogView.entries.map(entry => entry.name), ['sample-clip.mp4'], 'recursive search applies media filtering before pagination');
  assert.deepStrictEqual({ media: catalogView.media, sort: catalogView.sort, order: catalogView.order, total: catalogView.total }, { media: 'videos', sort: 'name', order: 'desc', total: 1 });
  response = await fetch(`http://127.0.0.1:${port}/api/browse?token=${token}&source=0&path=&media=photos`);
  assert.strictEqual(response.status, 400);
  assert.strictEqual((await response.json()).error.code, 'CATALOG_MEDIA_INVALID');

  fs.mkdirSync(path.join(root, 'Single Title'), { recursive: true });
  fs.writeFileSync(path.join(root, 'Single Title', 'feature.mp4'), payload);
  fs.writeFileSync(path.join(root, 'Single Title', '2_Eng.srt'), '1\n00:00:00,000 --> 00:00:01,000\nValidated without a matching name\n');
  fs.writeFileSync(path.join(root, 'Single Title', 'broken.srt'), 'not an SRT file\n');
  response = await fetch(`http://127.0.0.1:${port}/api/browse?token=${token}&source=0&path=${encodeURIComponent('Single Title')}`);
  const singleTitleCatalog = await response.json();
  assert.strictEqual(singleTitleCatalog.entries.length, 1);
  assert.deepStrictEqual(singleTitleCatalog.entries[0].subtitles.map(item=>item.name), ['2_Eng.srt']);
  assert.strictEqual(singleTitleCatalog.entries[0].subtitles[0].language, 'eng');
  assert.strictEqual(singleTitleCatalog.entries[0].subtitles[0].validatedByContent, true);

  fs.mkdirSync(path.join(root, 'Nested Search'), { recursive: true });
  fs.writeFileSync(path.join(root, 'Nested Search', 'Hidden Movie.mkv'), payload);
  fs.writeFileSync(path.join(root, 'Nested Search', 'Hidden Movie.forced.vtt'), 'WEBVTT\n\n00:00.000 --> 00:01.000\nFound\n');
  response = await fetch(`http://127.0.0.1:${port}/api/browse?token=${token}&source=0&path=&q=hidden%20movie&offset=0&limit=10`);
  const searchResult = await response.json();
  assert.strictEqual(searchResult.query, 'hidden movie');
  assert.strictEqual(searchResult.total, 1);
  assert.strictEqual(searchResult.entries[0].path, path.join('Nested Search', 'Hidden Movie.mkv'));
  assert.strictEqual(searchResult.entries[0].subtitles[0].forced, true);

  response = await fetch(`http://127.0.0.1:${port}/api/probe?token=${token}&source=0&path=probe.mp4`);
  assert.strictEqual(response.status, 200);
  const probe = await response.json();
  assert.strictEqual(probe.streams[0].codec_type, 'video');
  assert.strictEqual(probe.streams[0].width, 320);
  assert.strictEqual(probe.compatibility.schemaVersion, 1);
  assert.strictEqual(probe.compatibility.target.model, 'SAMSUNG_2025_UHD_REFERENCE');
  assert.ok(['direct_play', 'remux_needed', 'conversion_needed', 'unsupported', 'unknown'].includes(probe.compatibility.decision));
  assert.strictEqual(probe.compatibility.green, probe.compatibility.decision === 'direct_play');
  assert.strictEqual(probe.compatibility.media.video[0].width, 320);
  assert.ok(Object.prototype.hasOwnProperty.call(probe.compatibility.media.video[0], 'bitDepth'));
  response = await fetch(`http://127.0.0.1:${port}/api/probe?token=${token}&source=0&path=probe.mp4`);
  const cachedProbe=await response.json();
  assert.strictEqual(response.status,200);
  assert.deepStrictEqual(cachedProbe.compatibility,probe.compatibility,'probe cache hits preserve the full compatibility response schema');

  response=await fetch(`http://127.0.0.1:${port}/api/source-roots/validate`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({path:root,padding:'x'.repeat(70*1024)})});
  assert.strictEqual(response.status,413,'oversized JSON receives an HTTP response instead of a reset socket');
  assert.strictEqual((await response.json()).error.code,'PAYLOAD_TOO_LARGE');
  response=await fetch(`http://127.0.0.1:${port}/api/source-roots/validate`,{method:'POST',headers:{'Content-Type':'application/json'},body:'null'});
  assert.strictEqual(response.status,400);
  assert.strictEqual((await response.json()).error.code,'INVALID_BODY');
  response=await fetch(`http://127.0.0.1:${port}/api/prepare?token=${token}`,{method:'POST',headers:{'Content-Type':'application/json'},body:'[]'});
  assert.strictEqual(response.status,400);
  assert.strictEqual((await response.json()).error.code,'INVALID_BODY');

  response = await fetch(`http://127.0.0.1:${port}/api/prepare?token=${token}`, { method:'POST', headers:{'Content-Type':'application/json','X-Beam-Request-Id':'prepare-direct'}, body:JSON.stringify({source:0,path:'probe.mp4',preparationKey:'prep-v1:integration-direct',intent:'play',client:'test'}) });
  assert.ok([200,202].includes(response.status),'submit answers once the input is resolved; a cache-hit probe may already be ready');
  let directPreparation=await response.json();
  for(let attempt=0;attempt<80&&directPreparation.state!=='ready';attempt+=1){await delay(100);response=await fetch(`http://127.0.0.1:${port}/api/prepare/${directPreparation.id}?token=${token}`);directPreparation=await response.json();if(directPreparation.state==='failed')throw new Error(JSON.stringify(directPreparation.error));}
  assert.strictEqual(directPreparation.state,'ready');
  assert.strictEqual(directPreparation.output.directPlay,true);
  assert.ok(directPreparation.output.url.includes('/media?'));
  response=await fetch(`http://127.0.0.1:${port}/api/prepare/${directPreparation.id}?token=${token}`);
  assert.strictEqual((await response.json()).preparationKey,'prep-v1:integration-direct');

  const remoteMedia=`http://127.0.0.1:${port}/media?token=${token}&source=0&path=probe.mp4`;
  response=await fetch(`http://127.0.0.1:${port}/api/prepare?token=${token}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({url:remoteMedia,name:'phone-probe.mp4',size:fs.statSync(generatedVideo).size,preparationKey:'prep-v1:integration-url'})});
  assert.ok([200,202].includes(response.status));
  let urlPreparation=await response.json();
  for(let attempt=0;attempt<80&&urlPreparation.state!=='ready';attempt+=1){await delay(100);response=await fetch(`http://127.0.0.1:${port}/api/prepare/${urlPreparation.id}?token=${token}`);urlPreparation=await response.json();if(urlPreparation.state==='failed')throw new Error(JSON.stringify(urlPreparation.error));}
  assert.strictEqual(urlPreparation.state,'ready');
  assert.strictEqual(urlPreparation.output.url,remoteMedia);

  response=await fetch(`http://127.0.0.1:${port}/api/prepare?token=${token}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({source:0,path:'prepare.mov',preparationKey:'prep-v1:integration-remux',intent:'save'})});
  assert.strictEqual(response.status,202);
  let remuxPreparation=await response.json();
  for(let attempt=0;attempt<80&&remuxPreparation.state!=='ready';attempt+=1){await delay(100);response=await fetch(`http://127.0.0.1:${port}/api/prepare/${remuxPreparation.id}?token=${token}`);remuxPreparation=await response.json();if(remuxPreparation.state==='failed')throw new Error(JSON.stringify(remuxPreparation.error));}
  assert.strictEqual(remuxPreparation.state,'ready');
  assert.strictEqual(remuxPreparation.plan.action,'remux');
  assert.strictEqual(remuxPreparation.output.directPlay,false);
  assert.ok(remuxPreparation.output.size>0);
  response=await fetch(`http://127.0.0.1:${port}${remuxPreparation.output.url}`,{headers:{Range:'bytes=0-15'}});
  assert.strictEqual(response.status,206);
  assert.strictEqual((await response.arrayBuffer()).byteLength,16);
  response=await fetch(`http://127.0.0.1:${port}${remuxPreparation.output.hashUrl}`);
  const preparedHash=await response.json();
  assert.strictEqual(preparedHash.sha256,remuxPreparation.output.sha256);
  response=await fetch(`http://127.0.0.1:${port}${remuxPreparation.output.probeUrl}`);
  assert.strictEqual((await response.json()).compatibility.decision,'direct_play');
  response=await fetch(`http://127.0.0.1:${port}/api/prepare?token=${token}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({source:0,path:'prepare.mov',preparationKey:'prep-v1:integration-remux'})});
  assert.strictEqual(response.status,200);
  assert.strictEqual((await response.json()).id,remuxPreparation.id);

  // Audio presets: an unknown preset is a 400; a valid preset on a
  // direct-playable file becomes an audio-only re-encode with its own job id
  // ('off' keeps the historical id), streamed from the prepared cache.
  response=await fetch(`http://127.0.0.1:${port}/api/prepare?token=${token}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({source:0,path:'preset.mp4',preparationKey:'prep-v1:integration-preset',audioPreset:'loudest'})});
  assert.strictEqual(response.status,400);
  assert.strictEqual((await response.json()).error.code,'INVALID_AUDIO_PRESET');
  response=await fetch(`http://127.0.0.1:${port}/api/prepare?token=${token}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({source:0,path:'preset.mp4',preparationKey:'prep-v1:integration-preset',audioPreset:'dialogue'})});
  assert.ok([200,202].includes(response.status));
  let presetPreparation=await response.json();
  for(let attempt=0;attempt<120&&presetPreparation.state!=='ready';attempt+=1){await delay(100);response=await fetch(`http://127.0.0.1:${port}/api/prepare/${presetPreparation.id}?token=${token}`);presetPreparation=await response.json();if(presetPreparation.state==='failed')throw new Error(JSON.stringify(presetPreparation.error));}
  assert.strictEqual(presetPreparation.state,'ready');
  assert.strictEqual(presetPreparation.plan.action,'remux');
  assert.strictEqual(presetPreparation.plan.videoCodec,'copy');
  assert.strictEqual(presetPreparation.plan.audioPreset,'dialogue');
  assert.ok(presetPreparation.plan.audioFilter.includes('loudnorm=I=-16:LRA=11'));
  assert.strictEqual(presetPreparation.output.directPlay,false);
  response=await fetch(`http://127.0.0.1:${port}/api/prepare?token=${token}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({source:0,path:'preset.mp4',preparationKey:'prep-v1:integration-preset',audioPreset:'off'})});
  assert.ok([200,202].includes(response.status));
  let presetOffPreparation=await response.json();
  assert.notStrictEqual(presetOffPreparation.id,presetPreparation.id,'preset and no-preset jobs are distinct cache identities');
  for(let attempt=0;attempt<80&&presetOffPreparation.state!=='ready';attempt+=1){await delay(100);response=await fetch(`http://127.0.0.1:${port}/api/prepare/${presetOffPreparation.id}?token=${token}`);presetOffPreparation=await response.json();if(presetOffPreparation.state==='failed')throw new Error(JSON.stringify(presetOffPreparation.error));}
  assert.strictEqual(presetOffPreparation.output.directPlay,true,"audioPreset 'off' preserves the original direct-play behavior");
  response=await fetch(`http://127.0.0.1:${port}${presetPreparation.output.url}`,{headers:{Range:'bytes=0-15'}});
  assert.strictEqual(response.status,206);

  response=await fetch(`http://127.0.0.1:${port}/api/prepare?token=${token}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({source:0,path:'prepare-cancel.mov',preparationKey:'prep-v1:integration-cancel'})});
  assert.strictEqual(response.status,202);
  let cancelPreparation=await response.json();
  response=await fetch(`http://127.0.0.1:${port}/api/prepare/${cancelPreparation.id}?token=${token}`,{method:'DELETE'});
  assert.strictEqual(response.status,200);
  cancelPreparation=await response.json();
  assert.strictEqual(cancelPreparation.state,'canceled','DELETE acknowledges cancellation synchronously');
  for(let attempt=0;attempt<40&&cancelPreparation.state!=='canceled';attempt+=1){await delay(100);response=await fetch(`http://127.0.0.1:${port}/api/prepare/${cancelPreparation.id}?token=${token}`);cancelPreparation=await response.json();}
  assert.strictEqual(cancelPreparation.state,'canceled');

  response = await fetch(`http://127.0.0.1:${port}/thumbnail?token=${token}&source=0&path=probe.mp4`);
  assert.strictEqual(response.status, 200);
  assert.strictEqual(response.headers.get('content-type'), 'image/jpeg');
  assert.ok((await response.arrayBuffer()).byteLength > 100);
  const thumbnailEtag = response.headers.get('etag');
  assert.ok(thumbnailEtag, 'thumbnails carry an ETag derived from the extraction cache key');
  response = await fetch(`http://127.0.0.1:${port}/thumbnail?token=${token}&source=0&path=probe.mp4`, { headers: { 'If-None-Match': thumbnailEtag } });
  assert.strictEqual(response.status, 304, 'a revisited poster page costs a 304, not a new extraction');
  for (let index = 0; index < 3; index += 1) fs.copyFileSync(generatedVideo, path.join(root, `thumbnail-${index}.mp4`));
  const thumbnailResponses = await Promise.all([0, 1, 2].map(index => fetch(`http://127.0.0.1:${port}/thumbnail?token=${token}&source=0&path=thumbnail-${index}.mp4`)));
  assert.deepStrictEqual(thumbnailResponses.map(item => item.status).sort(), [200, 200, 503]);
  const overloadedThumbnail = thumbnailResponses.find(item => item.status === 503);
  assert.strictEqual(overloadedThumbnail.headers.get('retry-after'), '2');
  const overloadedIndex = thumbnailResponses.indexOf(overloadedThumbnail);
  response = await fetch(`http://127.0.0.1:${port}/thumbnail?token=${token}&source=0&path=thumbnail-${overloadedIndex}.mp4`);
  assert.strictEqual(response.status, 200);

  const media = `http://127.0.0.1:${port}/media?token=${token}&source=0&path=sample.mkv`;
  response = await fetch(media, { headers: { Range: 'bytes=-7', 'X-Beam-Request-Id': 'media-range-a', 'X-Beam-Transfer-Id': 'transfer-a' } });
  assert.strictEqual(response.status, 206);
  assert.strictEqual(response.headers.get('content-range'), `bytes ${payload.length - 7}-${payload.length - 1}/${payload.length}`);
  assert.deepStrictEqual(Buffer.from(await response.arrayBuffer()), payload.subarray(payload.length - 7));

  response = await fetch(media, { method: 'HEAD' });
  assert.strictEqual(response.status, 200);
  assert.strictEqual(Number(response.headers.get('content-length')), payload.length);
  assert.strictEqual(response.headers.get('accept-ranges'), 'bytes');

  response = await fetch(media, { headers: { Range: 'bytes=999-1000' } });
  assert.strictEqual(response.status, 416);
  assert.strictEqual(response.headers.get('content-range'), `bytes */${payload.length}`);

  response = await fetch(`http://127.0.0.1:${port}/api/logs`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Beam-Request-Id': 'collector-a' },
    body: JSON.stringify({ deviceId: 'phone-test', sessionId: 'session-a', batchId: 'batch-a', events: [{ level: 'INFO', component: 'test', event: 'client_test', token: 'collector-secret', authorization: 'Bearer secret', transferId: 'collector-transfer-secret', url: 'http://phone.local/file?token=secret' }] })
  });
  assert.strictEqual(response.status, 204);
  response = await fetch(`http://127.0.0.1:${port}/api/logs`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Beam-Request-Id': 'collector-mixed' },
    body: JSON.stringify({ events: [null, [], {}, { level:'WARN', component:'test', event:'client_valid_sibling' }] })
  });
  assert.strictEqual(response.status,204,'a mixed diagnostic batch salvages its valid siblings');
  response = await fetch(`http://127.0.0.1:${port}/api/logs`, { method:'POST', headers:{'Content-Type':'application/json','X-Beam-Request-Id':'collector-shape'}, body:'[]' });
  assert.strictEqual(response.status,400,'a non-object diagnostic batch is rejected explicitly');
  fs.renameSync(diagnosticsFile,diagnosticsFile+'.blocked');fs.mkdirSync(diagnosticsFile);
  response=await fetch(`http://127.0.0.1:${port}/api/logs`,{method:'POST',headers:{'Content-Type':'application/json','X-Beam-Request-Id':'collector-write-failure'},body:JSON.stringify({events:[{component:'test',event:'must_remain_retryable'}]})});
  assert.strictEqual(response.status,507,'collector persistence failure cannot acknowledge and discard the browser batch');
  fs.rmSync(diagnosticsFile,{recursive:true,force:true});fs.renameSync(diagnosticsFile+'.blocked',diagnosticsFile);
  response = await fetch(`http://127.0.0.1:${port}/api/logs`, { method: 'POST', headers: { 'X-Beam-Request-Id': 'collector-invalid' }, body: '{' });
  assert.strictEqual(response.status, 400);
  response = await fetch(`http://127.0.0.1:${port}/api/logs`, { method: 'POST', headers: { 'X-Beam-Request-Id': 'collector-large' }, body: JSON.stringify({ pad: 'x'.repeat(2 * 1024 * 1024), events: [] }) });
  assert.strictEqual(response.status, 413);

  const malformedSocket=await openSocket();
  const malformedRejected=nextMessage(malformedSocket,message=>message.type==='error');
  malformedSocket.send('null');
  assert.strictEqual((await malformedRejected).message,'Invalid message','shape-invalid WebSocket JSON fails locally without terminating the relay');
  malformedSocket.close();

  const tv = await openSocket();
  const tvRegistered = nextMessage(tv, message => message.type === 'registered');
  tv.send(JSON.stringify({ type: 'register', role: 'tv', code: 'DIRECT' }));
  await tvRegistered;

  const browserSender = await openSocket();
  const browserRegistered = nextMessage(browserSender, message => message.type === 'registered');
  const browserReady = nextMessage(browserSender, message => message.type === 'peer-ready');
  const tvReady = nextMessage(tv, message => message.type === 'peer-ready');
  browserSender.send(JSON.stringify({ type: 'register', role: 'sender', code: 'DIRECT' }));
  await Promise.all([browserRegistered, browserReady, tvReady]);

  fs.copyFileSync(prepareVideo, path.join(root, 'prepare-push.mov'));
  // Match pushes by the deterministic job id (stableId of the preparation
  // key): under load the TV socket can still receive prepare-status pushes
  // for earlier preparations in this file, which raced the bare matchers.
  const pushId = `prep-${require('crypto').createHash('sha256').update('prep-v1:integration-push').digest('hex').slice(0, 24)}`;
  const pushInFlight = nextMessage(tv, message => message.type === 'prepare-status' && message.id === pushId && message.state !== 'ready');
  const pushReady = nextMessage(tv, message => message.type === 'prepare-status' && message.id === pushId && message.state === 'ready');
  response = await fetch(`http://127.0.0.1:${port}/api/prepare?token=${token}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({source:0,path:'prepare-push.mov',preparationKey:'prep-v1:integration-push',intent:'save'})});
  assert.strictEqual(response.status,202);
  const pushPreparation=await response.json();
  const firstPush=await pushInFlight;
  assert.strictEqual(firstPush.id,pushPreparation.id,'preparation status is pushed to the TV over the already-open WebSocket');
  assert.ok(typeof firstPush.progress==='number');
  assert.ok('etaSeconds' in firstPush,'prepare-status always carries the etaSeconds field');
  const readyPush=await pushReady;
  assert.strictEqual(readyPush.id,pushPreparation.id);
  assert.strictEqual(readyPush.progress,100);
  response=await fetch(`http://127.0.0.1:${port}/api/prepare/${pushPreparation.id}?token=${token}`);
  assert.strictEqual((await response.json()).state,'ready','GET /api/prepare/:id keeps working as the recovery path');
  const malformedSignalRejected=nextMessage(tv,message=>message.type==='error'&&message.message==='Invalid signal message');
  const malformedSignalNotForwarded=expectNoMessage(browserSender,message=>message.type==='signal');
  tv.send(JSON.stringify({type:'signal',data:null}));
  await Promise.all([malformedSignalRejected,malformedSignalNotForwarded]);

  const androidSender = await openSocket();
  const androidRegistered = nextMessage(androidSender, message => message.type === 'registered');
  const androidReady = nextMessage(androidSender, message => message.type === 'peer-ready');
  androidSender.send(JSON.stringify({ type: 'register', role: 'sender', code: 'DIRECT' }));
  await Promise.all([androidRegistered, androidReady]);
  assert.strictEqual(browserSender.readyState, WebSocket.OPEN);
  assert.strictEqual(androidSender.readyState, WebSocket.OPEN);

  const browserSignalAtTv = nextMessage(tv, message => message.type === 'signal' && message.data && message.data.description === 'browser-offer');
  browserSender.send(JSON.stringify({ type: 'signal', data: { description: 'browser-offer',routeGeneration:7 } }));
  const browserSignalEnvelope = await browserSignalAtTv;
  assert.ok(browserSignalEnvelope.senderConnectionId);
  assert.strictEqual(browserSignalEnvelope.data.routeGeneration,7,'signaling correlation survives relay');
  const androidSignalAtTv = nextMessage(tv, message => message.type === 'signal' && message.data && message.data.description === 'android-offer');
  androidSender.send(JSON.stringify({ type: 'signal', data: { description: 'android-offer' } }));
  const androidSignalEnvelope = await androidSignalAtTv;
  assert.ok(androidSignalEnvelope.senderConnectionId);
  assert.notStrictEqual(androidSignalEnvelope.senderConnectionId,browserSignalEnvelope.senderConnectionId);
  const targetedBrowserAnswer = nextMessage(browserSender, message => message.type === 'signal' && message.data && message.data.description === 'browser-answer');
  const androidMustNotReceiveBrowserAnswer = expectNoMessage(androidSender, message => message.type === 'signal' && message.data && message.data.description === 'browser-answer');
  tv.send(JSON.stringify({ type: 'signal', targetConnectionId: browserSignalEnvelope.senderConnectionId, data: { description: 'browser-answer',routeGeneration:7 } }));
  const routedBrowserAnswer=await targetedBrowserAnswer;
  assert.strictEqual(routedBrowserAnswer.data.description,'browser-answer');
  assert.strictEqual(routedBrowserAnswer.data.routeGeneration,7);
  await androidMustNotReceiveBrowserAnswer;
  const targetedAndroidAnswer = nextMessage(androidSender, message => message.type === 'signal' && message.data && message.data.description === 'android-answer');
  const browserMustNotReceiveAndroidAnswer = expectNoMessage(browserSender, message => message.type === 'signal' && message.data && message.data.description === 'android-answer');
  tv.send(JSON.stringify({ type: 'signal', targetConnectionId: androidSignalEnvelope.senderConnectionId, data: { description: 'android-answer' } }));
  assert.strictEqual((await targetedAndroidAnswer).data.description,'android-answer');
  await browserMustNotReceiveAndroidAnswer;

  const sourceRelayed = nextMessage(tv, message => message.type === 'source-info' && message.source && message.source.id === 'android-a' && message.source.name === 'Android A');
  const carrierGradeNat = [100, 64, 0, 8].join('.');
  androidSender.send(JSON.stringify({ type: 'source-info', source: { id: 'android-a', name: 'Android A', type: 'phone', online: true, available: true, catalogUrl: `http://${carrierGradeNat}:8790/source/catalog` } }));
  const relayedPhoneSource=(await sourceRelayed).source;
  assert.strictEqual(relayedPhoneSource.id, 'android-a');
  assert.strictEqual(relayedPhoneSource.catalogUrl, 'http://127.0.0.1:8790/source/catalog','phone catalog host is reconciled to the authenticated signaling peer');
  assert.strictEqual(relayedPhoneSource.available,true);

  const invalidSourceRelayed = nextMessage(tv, message => message.type === 'source-info' && message.source && message.source.id === 'android-invalid');
  androidSender.send(JSON.stringify({ type: 'source-info', source: { id: 'android-invalid', name: 'Android Invalid', type: 'phone', online: true, available: true, catalogUrl: `http://${carrierGradeNat}:8790/source/catalog?token=must-not-pass` } }));
  const invalidPhoneSource=(await invalidSourceRelayed).source;
  assert.strictEqual(invalidPhoneSource.available,false,'a non-canonical phone route fails closed');
  assert.strictEqual(invalidPhoneSource.status,'Phone catalog unavailable');
  assert.ok(!Object.prototype.hasOwnProperty.call(invalidPhoneSource,'catalogUrl'),'the unusable route is not relayed to the TV');

  const requestAtBrowser = nextMessage(browserSender, message => message.type === 'source-request' && message.requestId === 'sources-a');
  const requestAtAndroid = nextMessage(androidSender, message => message.type === 'source-request' && message.requestId === 'sources-a');
  const registryAtTv = nextMessage(tv, message => message.type === 'source-info' && message.source && message.source.name === 'Android A');
  tv.send(JSON.stringify({ type: 'source-request', requestId: 'sources-a' }));
  await Promise.all([requestAtBrowser, requestAtAndroid, registryAtTv]);

  const preflightAtTv = nextMessage(tv, message => message.type === 'transfer-preflight' && message.transferId === 'transfer-browser');
  browserSender.send(JSON.stringify({ type: 'transfer-preflight', transferId: 'transfer-browser', name: 'browser.mp4', size: 10 }));
  assert.strictEqual((await preflightAtTv).size, 10);
  const preflightAtBrowser = nextMessage(browserSender, message => message.type === 'transfer-preflight-result' && message.transferId === 'transfer-browser');
  const preflightNotAtAndroid = expectNoMessage(androidSender, message => message.type === 'transfer-preflight-result' && message.transferId === 'transfer-browser');
  tv.send(JSON.stringify({ type: 'transfer-preflight-result', transferId: 'transfer-browser', accepted: true, freeBytes: 1000, requiredBytes: 100 }));
  assert.strictEqual((await preflightAtBrowser).accepted, true);
  await preflightNotAtAndroid;

  const offerAAtTv = nextMessage(tv, message => message.type === 'http-offer' && message.transferId === 'transfer-browser');
  const offerBAtTv = nextMessage(tv, message => message.type === 'http-offer' && message.transferId === 'transfer-android');
  browserSender.send(JSON.stringify({ type: 'http-offer', transferId: 'transfer-browser', attemptId:'attempt-browser-1',name: 'browser.mp4', size: 10, url: 'http://browser/file' }));
  androidSender.send(JSON.stringify({ type: 'http-offer', transferId: 'transfer-android', name: 'android.mp4', size: 20, url: 'http://android/file' }));
  const offers=await Promise.all([offerAAtTv, offerBAtTv]);
  assert.strictEqual(offers[0].attemptId,'attempt-browser-1','attempt correlation survives offer relay');

  const browserStatus = nextMessage(browserSender, message => message.type === 'transfer-status' && message.transferId === 'transfer-browser');
  const androidDoesNotReceiveBrowser = expectNoMessage(androidSender, message => message.type === 'transfer-status' && message.transferId === 'transfer-browser');
  tv.send(JSON.stringify({ type: 'transfer-status', transferId: 'transfer-browser',attemptId:'attempt-browser-1', state: 'accepted' }));
  const routedBrowserStatus=await browserStatus;
  assert.strictEqual(routedBrowserStatus.state, 'accepted');
  assert.strictEqual(routedBrowserStatus.attemptId,'attempt-browser-1');
  await androidDoesNotReceiveBrowser;
  const androidStatus = nextMessage(androidSender, message => message.type === 'transfer-status' && message.transferId === 'transfer-android');
  const browserDoesNotReceiveAndroid = expectNoMessage(browserSender, message => message.type === 'transfer-status' && message.transferId === 'transfer-android');
  tv.send(JSON.stringify({ type: 'transfer-status', transferId: 'transfer-android', state: 'accepted' }));
  assert.strictEqual((await androidStatus).state, 'accepted');
  await browserDoesNotReceiveAndroid;

  const controlAtTv = nextMessage(tv, message => message.type === 'transfer-control' && message.transferId === 'transfer-android');
  androidSender.send(JSON.stringify({ type: 'transfer-control', transferId: 'transfer-android', action: 'cancel' }));
  assert.strictEqual((await controlAtTv).action, 'cancel');

  const replacementAndroid = await openSocket();
  const replacementRegistered = nextMessage(replacementAndroid, message => message.type === 'registered');
  const replacementReady = nextMessage(replacementAndroid, message => message.type === 'peer-ready');
  replacementAndroid.send(JSON.stringify({ type: 'register', role: 'sender', code: 'DIRECT' }));
  await Promise.all([replacementRegistered, replacementReady]);
  const replacementSourceAtTv = nextMessage(tv, message => message.type === 'source-info' && message.source && message.source.name === 'Android B');
  replacementAndroid.send(JSON.stringify({ type: 'source-info', source: { id: 'android-b', name: 'Android B', type: 'phone', online: true, available: true } }));
  await replacementSourceAtTv;

  const departedSender = nextMessage(tv, message => message.type === 'peer-left' && message.role === 'sender');
  androidSender.close();
  const departedMessage = await departedSender;
  assert.strictEqual(departedMessage.senderConnectionId, androidSignalEnvelope.senderConnectionId);
  assert.strictEqual(departedMessage.remainingSenders, 2);
  await delay(50);
  response = await fetch(`http://127.0.0.1:${port}/api/devices?token=${token}`);
  const devicesAfterStaleClose = await response.json();
  const androidAAfterClose = devicesAfterStaleClose.find(device => device.id === 'android-a');
  const androidBAfterClose = devicesAfterStaleClose.find(device => device.id === 'android-b');
  assert.strictEqual(androidAAfterClose.online, false);
  assert.strictEqual(androidBAfterClose.name, 'Android B');
  assert.strictEqual(androidBAfterClose.online, true);
  assert.strictEqual(browserSender.readyState, WebSocket.OPEN);
  assert.strictEqual(replacementAndroid.readyState, WebSocket.OPEN);

  const terminalAtBrowser = nextMessage(browserSender, message => message.type === 'transfer-status' && message.state === 'complete');
  const noPrematureAck = expectNoMessage(tv, message => message.type === 'transfer-ack' && message.transferId === 'transfer-browser');
  tv.send(JSON.stringify({ type: 'transfer-status', transferId: 'transfer-browser', state: 'complete' }));
  assert.strictEqual((await terminalAtBrowser).transferId, 'transfer-browser');
  await noPrematureAck;
  const deliveryAck = nextMessage(tv, message => message.type === 'transfer-ack' && message.transferId === 'transfer-browser');
  browserSender.send(JSON.stringify({ type: 'transfer-ack', transferId: 'transfer-browser' }));
  assert.strictEqual((await deliveryAck).transferId, 'transfer-browser');

  replacementAndroid.close();browserSender.close();tv.close();

  await waitFor(() => {
    const events = diagnosticEvents();
    return events.some(event => event.event === 'source_media_completed' && event.requestId === 'media-range-a') &&
      events.some(event => event.event === 'transfer_message_routed' && event.messageType === 'transfer-status') &&
      events.some(event => event.event === 'transfer_message_routed' && event.messageType === 'transfer-ack' && event.delivered) &&
      events.some(event => event.event === 'thumbnail_overloaded' && event.status === 503) &&
      events.some(event => event.event === 'source_registration_routed') &&
      events.some(event => event.event === 'phone_catalog_route_evaluated' && event.outcome === 'reconciled') &&
      events.some(event => event.event === 'phone_catalog_route_evaluated' && event.outcome === 'unavailable') &&
      events.some(event => event.event === 'prepare_ready') &&
      events.some(event => event.event === 'prepare_canceled');
  });
  const events = diagnosticEvents();
  const phoneRouteLog=events.find(event=>event.event==='phone_catalog_route_evaluated'&&event.outcome==='reconciled');
  assert.deepStrictEqual({phase:phoneRouteLog.phase,outcome:phoneRouteLog.outcome,reason:phoneRouteLog.reason,advertisedAddressClass:phoneRouteLog.advertisedAddressClass,observedAddressClass:phoneRouteLog.observedAddressClass,hostMatched:phoneRouteLog.hostMatched},{phase:'source_registration',outcome:'reconciled',reason:'peer_mismatch',advertisedAddressClass:'carrier_grade_nat',observedAddressClass:'loopback',hostMatched:false});
  assert.ok(!JSON.stringify(phoneRouteLog.details).includes('127.0.0.1'),'route telemetry does not expose the observed address');
  assert.ok(!JSON.stringify(phoneRouteLog.details).includes(carrierGradeNat),'route telemetry does not expose the advertised address');
  assert.ok(!JSON.stringify(phoneRouteLog.details).includes('/source/catalog'),'route telemetry does not expose the phone path');
  const catalogLog = events.find(event => event.event === 'source_catalog_completed' && event.requestId === 'browse-page-a');
  assert.ok(catalogLog.timestamp && Number.isFinite(Date.parse(catalogLog.timestamp)));
  assert.strictEqual(catalogLog.severity, 'INFO');
  assert.strictEqual(catalogLog.request_id, 'browse-page-a');
  assert.strictEqual(catalogLog.component, 'http');
  assert.strictEqual(catalogLog.route, '/api/browse');
  assert.strictEqual(catalogLog.operation, 'source_catalog_completed');
  assert.ok(catalogLog.details && typeof catalogLog.details === 'object');
  assert.strictEqual(catalogLog.status, 200);
  assert.strictEqual(catalogLog.returned, 10);
  const mediaLog = events.find(event => event.event === 'source_media_completed' && event.requestId === 'media-range-a');
  assert.strictEqual(mediaLog.status, 206);
  assert.strictEqual(mediaLog.bytesSent, 7);
  assert.strictEqual(mediaLog.rangeStart, payload.length - 7);
  assert.strictEqual(mediaLog.transferRef.length, 16);
  assert.notStrictEqual(mediaLog.transferRef, 'transfer-a');
  assert.strictEqual(mediaLog.transferId, mediaLog.transferRef);
  assert.strictEqual(mediaLog.correlation_id, mediaLog.transferRef);
  const collected = events.find(event => event.event === 'client_test');
  assert.strictEqual(collected.token, '[REDACTED]');
  assert.strictEqual(collected.authorization, '[REDACTED]');
  assert.strictEqual(collected.transferId.length, 16);
  assert.notStrictEqual(collected.transferId, 'collector-transfer-secret');
  assert.strictEqual(collected.url, 'http://phone.local/file');
  const collectorLog = events.find(event => event.event === 'log_batch_collected' && event.requestId === 'collector-a');
  assert.strictEqual(collectorLog.deviceId, StructuredLog.correlationRef('phone-test'));
  assert.strictEqual(collectorLog.accepted, 1);
  const mixedCollectorLog=events.find(event=>event.event==='log_batch_collected'&&event.requestId==='collector-mixed');
  assert.deepStrictEqual({submitted:mixedCollectorLog.submitted,accepted:mixedCollectorLog.accepted,rejected:mixedCollectorLog.rejected},{submitted:4,accepted:1,rejected:3});
  assert.ok(events.some(event=>event.event==='client_valid_sibling'));
  assert.ok(!events.some(event=>event.collector==='desktop'&&!event.event),'malformed diagnostic siblings never become noncanonical NDJSON records');
  assert.ok(events.some(event=>event.event==='log_batch_rejected'&&event.requestId==='collector-shape'&&event.reason==='invalid_shape'));
  assert.ok(events.some(event => event.event === 'log_batch_rejected' && event.requestId === 'collector-invalid' && event.status === 400));
  assert.ok(events.some(event => event.event === 'log_batch_rejected' && event.requestId === 'collector-large' && event.status === 413));
  assert.ok(events.some(event => event.event === 'device_advertised' && event.deviceId === StructuredLog.correlationRef('android-a')));
  assert.ok(events.some(event => event.event === 'device_advertised' && event.deviceId === StructuredLog.correlationRef('android-b')));
  assert.ok(events.some(event => event.event === 'peer_registered' && event.role === 'sender' && event.senderCount === 3));
  assert.ok(events.some(event => event.event === 'thumbnail_overloaded' && event.status === 503 && event.queued === 1));
  assert.ok(events.some(event => event.event === 'transfer_message_routed' && event.messageType === 'transfer-ack' && event.delivered));
  assert.ok(!events.some(event => event.event === 'terminal_ack_routed'));
  assert.ok(events.some(event => event.event === 'transfer_message_routed' && event.transferRef && event.transferId === event.transferRef && event.correlation_id === event.transferRef && !JSON.stringify(event).includes('transfer-a')));
  assert.ok(events.some(event => event.event === 'message_rejected' && event.reason === 'invalid_shape'),'shape-invalid WebSocket input leaves structured rejection evidence');
  assert.ok(events.some(event => event.event === 'message_rejected' && event.reason === 'invalid_signal_shape'),'shape-invalid nested signaling data leaves structured rejection evidence');
  assert.ok(events.some(event => event.event === 'prepare_direct_ready'));
  assert.ok(events.some(event => event.event === 'prepare_ready' && event.action === 'remux'));
  assert.ok(events.some(event => event.event === 'prepare_canceled'));
  assert.ok(events.every(event => event.code !== 'DIRECT'));
  assert.ok(!fs.readFileSync(diagnosticsFile, 'utf8').includes('collector-secret'));
  assert.ok(!fs.readFileSync(diagnosticsFile, 'utf8').includes('collector-transfer-secret'));
  assert.ok(!fs.readFileSync(diagnosticsFile, 'utf8').includes('"code":"DIRECT"'));
  assert.ok(!fs.readFileSync(diagnosticsFile, 'utf8').includes(`token=${token}`));
  console.log('BeanHouseTV sender integration tests passed');
}

async function stopServerGracefully() {
  if (child.exitCode != null) return;
  const exited = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Server did not finish graceful SIGTERM shutdown')), 7000);
    child.once('exit', (code, signal) => { clearTimeout(timeout); resolve({ code, signal }); });
  });
  child.kill('SIGTERM');
  const result = await exited;
  assert.strictEqual(result.code, 0, `server shutdown failed: code=${result.code} signal=${result.signal}`);
  assert.ok(diagnosticEvents().some(event => event.event === 'shutdown_complete' && event.signal === 'SIGTERM'));
}

run().then(stopServerGracefully).finally(() => {
  if (child.exitCode == null) child.kill('SIGKILL');
  fs.rmSync(root, { recursive: true, force: true });
  fs.rmSync(diagnosticsDir, { recursive: true, force: true });
}).catch(error => {
  console.error(error.stack || error);
  process.exitCode = 1;
});
