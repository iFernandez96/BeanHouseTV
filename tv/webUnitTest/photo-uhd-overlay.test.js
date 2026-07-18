const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const photo = require('../js/photo-view.js');
const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'app.css'), 'utf8');

function image(media) {
  return { type: 'image', name: media.name, url: 'http://display/photo', media };
}

test('UHD request uses stable catalog identity for desktop photos', () => {
  const item = image({
    sourceId: 'desktop-pictures', sourcePath: 'Trips/DSC_0042.HEIC',
    originalRemoteUrl: 'http://desktop/media/photo', name: 'DSC_0042.HEIC',
    size: 123456, modified: 1720000000000
  });
  const first = photo.uhdRequest(item, false);
  const again = photo.uhdRequest(item, false);
  assert.deepEqual(first, again);
  assert.match(first.imageKey, /^[A-Za-z0-9_-]{8,128}$/);
  assert.equal(first.source, 'desktop-pictures');
  assert.equal(first.path, 'Trips/DSC_0042.HEIC');
  assert.equal(first.url, undefined);
  assert.equal(first.modified, 1720000000000);
});

test('UHD request sends the original URL and extension-bearing name for phone photos', () => {
  const item = image({
    sourceId: 'phone', sourcePath: 'content://opaque/42',
    originalRemoteUrl: 'http://phone/content?id=42', name: 'PXL_0042.jpg',
    size: 654321, modified: 1720000000001
  });
  const request = photo.uhdRequest(item, true);
  assert.equal(request.url, 'http://phone/content?id=42');
  assert.equal(request.name, 'PXL_0042.jpg');
  assert.equal(request.source, undefined);
  assert.equal(request.path, undefined);
  const rotated = photo.uhdRequest(image({
    sourceId: 'phone', sourcePath: 'content://opaque/42',
    originalRemoteUrl: 'http://phone/content?id=42&token=rotated', name: 'PXL_0042.jpg',
    size: 654321, modified: 1720000000001
  }), true);
  assert.equal(rotated.imageKey, request.imageKey, 'rotating phone URL tokens cannot fragment the server cache identity');
  assert.notEqual(rotated.url, request.url, 'the request still carries the current reachable URL');
  assert.equal(photo.uhdRequest(image({
    sourceId: 'phone', sourcePath: 'content://opaque/42',
    originalRemoteUrl: '', name: 'PXL_0042.jpg', modified: 1720000000001
  }), true), null, 'a stable phone identity is insufficient without a reachable input URL');
  assert.equal(photo.uhdRequest({ type: 'video', media: item.media }, true), null);
  assert.equal(photo.uhdRequest({ type: 'image', url: 'http://photo' }, true), null);
});

test('only an exact 3840x2160 HEVC Main10 ready envelope reaches AVPlay', () => {
  const ready = {
    schemaVersion: 1, id: 'image-job-1', state: 'ready',
    output: { url: '/image-video/image-job-1?token=x', mime: 'video/mp4', codec: 'hevc', profile: 'main10', bitDepth: 10, width: 3840, height: 2160, durationSeconds: 1, frameRate: 24 }
  };
  assert.equal(photo.uhdEnvelopeDecision(ready), 'ready');
  assert.equal(photo.uhdEnvelopeDecision({ schemaVersion: 1, id: 'job', state: 'queued' }), 'poll');
  assert.equal(photo.uhdEnvelopeDecision({ schemaVersion: 1, id: 'job', state: 'transcoding' }), 'poll');
  assert.equal(photo.uhdEnvelopeDecision({ schemaVersion: 1, id: 'job', state: 'failed' }), 'failed');
  assert.equal(photo.uhdEnvelopeDecision({ ...ready, output: { ...ready.output, bitDepth: 8 } }), 'invalid');
  assert.equal(photo.uhdEnvelopeDecision({ ...ready, output: { ...ready.output, width: 1920 } }), 'invalid');
  assert.equal(photo.uhdEnvelopeDecision({ ...ready, output: { ...ready.output, codec: 'avc' } }), 'invalid');
  assert.equal(photo.uhdEnvelopeDecision({ ...ready, output: { ...ready.output, mime: 'image/jpeg' } }), 'invalid');
  assert.equal(photo.uhdEnvelopeDecision({ ...ready, output: { ...ready.output, frameRate: 30 } }), 'invalid');
  assert.equal(photo.uhdEnvelopeDecision({ ...ready, output: { ...ready.output, durationSeconds: 0 } }), 'invalid');
});

test('UHD release policy preserves adjacent warm work and cancels true teardown work', () => {
  assert.deepEqual(photo.uhdReleaseDecision('photo_navigation', true, 'job-1', 'transcoding'), { preserveWarm: true, cancelWarmServer: false, cancelCurrentServer: true });
  assert.deepEqual(photo.uhdReleaseDecision('viewer_exit', true, 'job-1', 'transcoding'), { preserveWarm: false, cancelWarmServer: true, cancelCurrentServer: true });
  assert.deepEqual(photo.uhdReleaseDecision('background', true, 'job-1', 'ready'), { preserveWarm: false, cancelWarmServer: true, cancelCurrentServer: false });
  assert.deepEqual(photo.uhdReleaseDecision('viewer_exit', false, 'job-1', 'transcoding'), { preserveWarm: false, cancelWarmServer: false, cancelCurrentServer: false });
});

test('production host keeps the browser frame until first progress and repaints it before close', () => {
  const reveal = app.slice(app.indexOf('function revealPhotoUhd('), app.indexOf('function openPhotoUhd('));
  assert.ok(reveal.indexOf("setVideoStillMode('true')") < reveal.indexOf("classList.add('photo-uhd-present')"));
  assert.ok(reveal.indexOf('webapis.avplay.pause()') < reveal.indexOf("classList.add('photo-uhd-present')"));
  assert.ok(reveal.includes("'uhd_first_frame_presented'"));
  assert.ok(reveal.includes('browser_fallback_retained:true,blackout:false'));

  const release = app.slice(app.indexOf('function releasePhotoUhd('), app.indexOf('function photoUhdStale('));
  assert.ok(release.indexOf("classList.remove('photo-uhd-present')") < release.indexOf('webapis.avplay.stop()'));
  assert.ok(release.indexOf('document.body.offsetWidth') < release.indexOf('webapis.avplay.close()'));
  assert.ok(release.includes("cancelJob?'uhd_canceled':'uhd_released'"));

  assert.match(css, /body\.photo-uhd-present #photo-viewer \.photo-layer\{opacity:0!important\}/);
  assert.match(css, /body\.photo-uhd-present #photo-viewer\{background:transparent\}/);
});

test('mocked AVPlay handoff and release execute in fallback-safe order', () => {
  const revealSource = app.slice(app.indexOf('function revealPhotoUhd('), app.indexOf('function openPhotoUhd('));
  const revealOrder=[],revealState={firstFrameSeen:false,firstFrameTimer:1,stage:'play',guard:{sessionId:'session',index:2},jobId:'job',startedAt:10,jobReadyAt:20,openStartedAt:21,openedAt:22,prepareStartedAt:23,preparedAt:24,playStartedAt:25,output:{width:3840,height:2160,bitDepth:10,codec:'hevc',profile:'main10'}};
  const revealBody={classList:{add(value){revealOrder.push(`add:${value}`);}}};Object.defineProperty(revealBody,'offsetWidth',{get(){revealOrder.push('reflow');return 1920;}});
  const revealContext={Date:{now:()=>40},Number:Number,String:String,clearTimeout(){},photoUhdStale:()=>false,webapis:{avplay:{setVideoStillMode(value){revealOrder.push(`still:${value}`);},pause(){revealOrder.push('pause');}}},document:{body:revealBody},logEvent(level,component,event){revealOrder.push(`log:${event}`);},warmNextPhotoUhd(){revealOrder.push('warm');}};
  vm.runInNewContext(`${revealSource}\nthis.run=revealPhotoUhd;`,revealContext);revealContext.run(revealState,7);
  assert.deepEqual(revealOrder,['still:true','pause','add:photo-uhd-present','reflow','log:uhd_first_frame_presented','warm']);
  revealContext.run(revealState,8);assert.equal(revealOrder.length,6,'duplicate progress callbacks cannot repeat the handoff');

  const releaseSource = app.slice(app.indexOf('function releasePhotoUhd('), app.indexOf('function photoUhdStale('));
  const releaseOrder=[],classes=new Set(['photo-uhd-present']),releaseState={guard:{sessionId:'session',index:2},stage:'presented',jobId:'job',jobState:'transcoding',playerActive:true,startedAt:10,pollTimer:null,prepareTimer:null,firstFrameTimer:null,controller:{abort(){releaseOrder.push('abort');}}};
  const releaseBody={classList:{contains:value=>classes.has(value),remove(value){classes.delete(value);releaseOrder.push(`remove:${value}`);}}};Object.defineProperty(releaseBody,'offsetWidth',{get(){releaseOrder.push('reflow');return 1920;}});
  const releaseContext={Date:{now:()=>50},photoUhd:releaseState,photoUhdSequence:0,photoView:photo,document:{body:releaseBody},clearTimeout(){},releasePhotoUhdWarm(reason,cancel){releaseOrder.push(`warm:${reason}:${cancel}`);},webapis:{avplay:{setVideoStillMode(value){releaseOrder.push(`still:${value}`);},stop(){releaseOrder.push('stop');},close(){releaseOrder.push('close');}}},cancelPhotoUhdJob(id,reason){releaseOrder.push(`cancel:${id}:${reason}`);},logEvent(level,component,event,detail){releaseOrder.push(`log:${event}:${detail.server_job_cancel_requested}`);}};
  vm.runInNewContext(`${releaseSource}\nthis.run=releasePhotoUhd;`,releaseContext);releaseContext.run('photo_navigation',true);
  assert.deepEqual(releaseOrder,['warm:photo_navigation:false','remove:photo-uhd-present','reflow','abort','still:false','stop','close','cancel:job:photo_navigation','log:uhd_canceled:true']);
  assert.equal(releaseContext.photoUhd,null);assert.equal(classes.has('photo-uhd-present'),false);
});

test('UHD lifecycle is bounded across nav, Back/exit, background, video, errors and stale callbacks', () => {
  const contracts = [
    "releasePhotoUhd('photo_navigation',true)",
    "unmountPhotoSurface(reason||'viewer_exit')",
    "unmountPhotoSurface('mixed_video_open')",
    "releasePhotoUhd('video_playback_open',true)",
    "releasePhotoUhd('background',true)",
    "'uhd_stale_callback'",
    "releasePhotoUhd(event,true)",
    "if(photoSession)exitPhotoViewer('app_exit')"
  ];
  for (const contract of contracts) assert.ok(app.includes(contract), `missing lifecycle contract: ${contract}`);
  assert.ok(app.includes("method:'DELETE'"), 'pending server jobs are canceled on teardown');
  assert.ok(app.includes("state.jobState!=='ready'"), 'ready cache entries are retained');
});

test('one next photo warms server cache without allocating a second AVPlay player', () => {
  const warm = app.slice(app.indexOf('function warmNextPhotoUhd('), app.indexOf('function revealPhotoUhd('));
  assert.ok(warm.includes('photoSession.peek(1)'));
  assert.ok(warm.includes("next.type==='video'"));
  assert.ok(warm.includes("method:'POST'"));
  assert.ok(warm.includes('player_created:false'));
  assert.equal(warm.includes('webapis.avplay'), false);
  assert.equal(warm.includes('prepareAsync'), false);
  assert.ok(app.includes('var photoUhd=null,photoUhdWarm=null'), 'there is one current player owner and one server-only warm request');
  assert.ok(app.includes('photoView.uhdReleaseDecision(reason,cancelJob'));
  assert.ok(app.includes('server_job_preserved:!warm.cancelServerJob'));
  assert.ok(app.includes("releasePhotoUhd('background',true)"), 'background cleanup cancels a known active warm transcode');
  assert.ok(app.includes('warm.cancelServerJob&&warm.jobId'), 'a stale warm response is canceled after true viewer teardown');
});

test('UHD diagnostics cover the full request-to-release span', () => {
  for (const event of [
    'uhd_request_submitted', 'uhd_job_accepted', 'uhd_job_progress', 'uhd_job_ready',
    'uhd_open_completed', 'uhd_prepare_completed', 'uhd_play_requested',
    'uhd_first_frame_presented', 'uhd_next_warm_requested', 'uhd_next_warm_accepted',
    'uhd_canceled', 'uhd_released', 'uhd_stale_callback', 'uhd_request_failed',
    'uhd_job_failed', 'uhd_prepare_failed', 'uhd_first_frame_timeout', 'uhd_avplay_error'
  ]) assert.ok(app.includes(`'${event}'`), `missing structured event ${event}`);
});
