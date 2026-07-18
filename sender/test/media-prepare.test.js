'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { PreparationManager, selectPlan, ffmpegArguments, stableId, lowPriorityCommand } = require('../media-prepare');

function compatibility(decision, overrides = {}) {
  return {
    decision, summary: decision, reasons: [], requirements: {},
    media: { durationSeconds: 120, container: { name: 'mp4' }, video: [{ index: 0, codec: 'h264', height: 1080, frameRate: 24 }], audio: [], subtitles: [] },
    ...overrides
  };
}

assert.strictEqual(selectPlan(compatibility('direct_play')).action, 'direct_play');
assert.strictEqual(selectPlan(compatibility('remux_needed', { media: { container: { name: 'matroska' }, video: [{ codec: 'vp9' }], audio: [], subtitles: [] } })).container, 'webm');
assert.strictEqual(selectPlan(compatibility('conversion_needed')).action, 'transcode');
assert.strictEqual(selectPlan(compatibility('conversion_needed')).audioCodec, 'aac', 'no audio metadata means the safe re-encode default');
assert.strictEqual(selectPlan(compatibility('conversion_needed')).videoCodec, 'libx264', 'ordinary 8-bit conversion keeps the established H.264 path');
const main10Media = { durationSeconds: 120, container: { name: 'mkv' }, video: [{ index: 0, codec: 'prores', width: 4096, height: 2160, bitDepth: 10, frameRate: 24, colorTransfer: 'smpte2084', colorPrimaries: 'bt2020', colorSpace: 'bt2020nc', hdr: 'hdr10_pq' }], audio: [], subtitles: [] };
const main10Plan = selectPlan(compatibility('conversion_needed', { media: main10Media }));
assert.strictEqual(main10Plan.videoCodec, 'libx265', '10-bit conversion selects the TV-verified HEVC Main10 path');
assert.strictEqual(main10Plan.outputBitDepth, 10);
assert.strictEqual(selectPlan(compatibility('conversion_needed', { media: { ...main10Media, video: [{ ...main10Media.video[0], bitDepth: 12, hdr: 'sdr' }] } })).outputBitDepth, 10, 'greater source depths are capped to the TV-verified 10-bit output');
assert.strictEqual(selectPlan(compatibility('conversion_needed', { media: { ...main10Media, video: [{ ...main10Media.video[0], bitDepth: 8, hdr: 'hlg', colorTransfer: 'arib-std-b67' }] } })).videoCodec, 'libx265', 'HLG signalling keeps conversion on a 10-bit path');
const directAudioMedia = { durationSeconds: 120, container: { name: 'mkv' }, video: [{ index: 0, codec: 'hevc', height: 2160, frameRate: 24 }], audio: [{ index: 1, codec: 'eac3', channels: 6, sampleRate: 48000 }], subtitles: [] };
assert.strictEqual(selectPlan(compatibility('conversion_needed', { requirements: { remux: false, videoConversion: true, audioConversion: false }, media: directAudioMedia })).audioCodec, 'copy', 'classifier-proven direct audio is copied instead of downmixed');
assert.strictEqual(selectPlan(compatibility('conversion_needed', { requirements: { remux: false, videoConversion: true, audioConversion: true }, media: { ...directAudioMedia, audio: [{ index: 1, codec: 'dts', channels: 6, sampleRate: 48000 }] } })).audioCodec, 'aac');
assert.strictEqual(selectPlan(compatibility('conversion_needed', { requirements: { remux: false, videoConversion: true, audioConversion: false }, media: { ...directAudioMedia, audio: [{ index: 1, codec: 'opus', channels: 2, sampleRate: 48000 }] } })).audioCodec, 'aac', 'direct-but-mp4-unsafe codecs still re-encode');
const webmDirectAudio = { container: { name: 'webm' }, video: [{ codec: 'vp9' }], audio: [{ index: 1, codec: 'opus', channels: 2, sampleRate: 48000 }], subtitles: [] };
assert.strictEqual(selectPlan(compatibility('remux_needed', { media: webmDirectAudio })).audioCodec, 'copy', 'opus/vorbis audio is copied into the webm remux');
assert.strictEqual(selectPlan(compatibility('remux_needed', { media: { ...webmDirectAudio, audio: [{ index: 1, codec: 'aac', channels: 2, sampleRate: 48000 }] } })).audioCodec, 'libopus');
assert.throws(() => selectPlan(compatibility('unsupported')), error => error.code === 'UNSUPPORTED_MEDIA');
assert.strictEqual(stableId('prep-v1:abcdefgh'), stableId('prep-v1:abcdefgh'));

// Audio presets force the filtered audio re-encode leg on every plan shape;
// a preset must never ride along silently on an audio-copy plan.
const surroundDirect = { durationSeconds: 120, container: { name: 'matroska' }, video: [{ index: 0, codec: 'h264', height: 1080, frameRate: 24 }], audio: [{ index: 1, codec: 'eac3', channels: 6, channelLayout: '5.1', sampleRate: 48000 }], subtitles: [] };
const directPreset = selectPlan(compatibility('direct_play', { media: surroundDirect }), 'dialogue');
assert.strictEqual(directPreset.action, 'remux', 'a preset turns direct play into an audio-only re-encode');
assert.strictEqual(directPreset.videoCodec, 'copy');
assert.strictEqual(directPreset.audioCodec, 'aac');
assert.strictEqual(directPreset.audioPreset, 'dialogue');
assert.ok(directPreset.audioFilter.startsWith('pan=stereo|FL=0.5*FC'), 'surround dialogue preset leads with the center-forward downmix');
assert.strictEqual(directPreset.container, 'matroska', 'direct-play sources keep their container family');
const stereoMp4Direct = { durationSeconds: 120, container: { name: 'mp4' }, video: [{ index: 0, codec: 'h264', height: 1080, frameRate: 24 }], audio: [{ index: 1, codec: 'aac', channels: 2, channelLayout: 'stereo', sampleRate: 48000 }], subtitles: [] };
const mp4Preset = selectPlan(compatibility('direct_play', { media: stereoMp4Direct }), 'normalize');
assert.strictEqual(mp4Preset.container, 'mp4');
assert.strictEqual(mp4Preset.audioFilter, 'loudnorm=I=-16:LRA=11:TP=-1.5');
assert.strictEqual(selectPlan(compatibility('direct_play')).action, 'direct_play', 'no preset keeps the existing direct-play plan');
assert.strictEqual(selectPlan(compatibility('direct_play'), 'dialogue').action, 'direct_play', 'audio-less sources have nothing to filter; the preset is a no-op');
assert.strictEqual(selectPlan(compatibility('conversion_needed'), 'night').audioFilter, undefined, 'audio-less transcodes never receive an -af graph');
const webmPreset = selectPlan(compatibility('remux_needed', { media: webmDirectAudio }), 'night');
assert.strictEqual(webmPreset.audioCodec, 'libopus', 'webm outputs re-encode presets to opus, never aac');
assert.ok(webmPreset.audioFilter.includes('loudnorm=I=-18:LRA=7'));
const transcodePreset = selectPlan(compatibility('conversion_needed', { requirements: { remux: false, videoConversion: true, audioConversion: false }, media: directAudioMedia }), 'normalize');
assert.strictEqual(transcodePreset.audioCodec, 'aac', 'a preset overrides the classifier-proven audio copy');
assert.strictEqual(transcodePreset.audioFilter, 'loudnorm=I=-16:LRA=11:TP=-1.5');

const presetRemuxArgs = ffmpegArguments(directPreset, compatibility('direct_play', { media: surroundDirect }), '/input.mkv', '/output.mkv');
assert.deepStrictEqual(presetRemuxArgs.slice(presetRemuxArgs.indexOf('-af'), presetRemuxArgs.indexOf('-af') + 4), ['-af', directPreset.audioFilter, '-c:a', 'aac']);
assert.ok(presetRemuxArgs.includes('-ac'), 'preset audio is published stereo');
assert.deepStrictEqual(presetRemuxArgs.slice(presetRemuxArgs.indexOf('-c:v'), presetRemuxArgs.indexOf('-c:v') + 2), ['-c:v', 'copy'], 'video is copied on the audio-only leg');
const mp4PresetArgs = ffmpegArguments(mp4Preset, compatibility('direct_play', { media: stereoMp4Direct }), '/input.mp4', '/output.mp4');
assert.ok(mp4PresetArgs.includes('+faststart'), 'mp4 preset outputs stay faststart for TV range streaming');
const presetTranscodeArgs = ffmpegArguments(transcodePreset, compatibility('conversion_needed', { media: directAudioMedia }), '/input.mkv', '/output.mp4');
assert.ok(presetTranscodeArgs.includes('-af') && presetTranscodeArgs.includes('loudnorm=I=-16:LRA=11:TP=-1.5'));
assert.ok(!presetTranscodeArgs.slice(presetTranscodeArgs.indexOf('-c:a')).includes('copy'), 'preset transcodes never copy audio');

const remuxArgs = ffmpegArguments({ action: 'remux', container: 'matroska', audioCodec: 'copy' }, compatibility('remux_needed'), '/input.mov', '/output.mkv');
assert.ok(remuxArgs.includes('copy'));
assert.strictEqual(remuxArgs.at(-1), '/output.mkv');
const transcodeArgs = ffmpegArguments({ action: 'transcode', container: 'mp4' }, compatibility('conversion_needed', { media: { durationSeconds: 120, container: { name: 'mkv' }, video: [{ index: 0, codec: 'h264', height: 2160, frameRate: 120 }], audio: [], subtitles: [{ index: 4, codec: 'subrip' }] } }), 'http://192.0.2.2/file/a.mkv', '/output.mp4');
assert.ok(transcodeArgs.includes('libx264'));
assert.ok(transcodeArgs.includes('mov_text'));
assert.ok(transcodeArgs.some(value => value.includes('fps=60')));
assert.ok(transcodeArgs.includes('aac'));
const main10Args = ffmpegArguments(main10Plan, compatibility('conversion_needed', { media: main10Media }), '/input.mov', '/output.mp4');
assert.ok(main10Args.includes('libx265'));
assert.deepStrictEqual(main10Args.slice(main10Args.indexOf('-profile:v'), main10Args.indexOf('-profile:v') + 2), ['-profile:v', 'main10']);
assert.deepStrictEqual(main10Args.slice(main10Args.indexOf('-pix_fmt'), main10Args.indexOf('-pix_fmt') + 2), ['-pix_fmt', 'yuv420p10le']);
assert.deepStrictEqual(main10Args.slice(main10Args.indexOf('-tag:v'), main10Args.indexOf('-tag:v') + 2), ['-tag:v', 'hvc1']);
assert.deepStrictEqual(main10Args.slice(main10Args.indexOf('-color_primaries'), main10Args.indexOf('-color_primaries') + 2), ['-color_primaries', 'bt2020']);
assert.deepStrictEqual(main10Args.slice(main10Args.indexOf('-color_trc'), main10Args.indexOf('-color_trc') + 2), ['-color_trc', 'smpte2084']);
assert.deepStrictEqual(main10Args.slice(main10Args.indexOf('-colorspace'), main10Args.indexOf('-colorspace') + 2), ['-colorspace', 'bt2020nc']);
assert.ok(main10Args.includes('60M'), 'UHD Main10 output stays inside the physically verified Q7F bitrate envelope');
const main10FhdArgs = ffmpegArguments({ ...main10Plan, maxHeight: 1080 }, compatibility('conversion_needed', { media: { ...main10Media, video: [{ ...main10Media.video[0], width: 1920, height: 1080 }] } }), '/input.mov', '/output.mp4');
assert.ok(main10FhdArgs.includes('20M'), 'FHD Main10 output uses a level-4.1-compatible VBV');
const copyAudioArgs = ffmpegArguments({ action: 'transcode', container: 'mp4', audioCodec: 'copy' }, compatibility('conversion_needed'), '/input.mkv', '/output.mp4');
assert.deepStrictEqual(copyAudioArgs.slice(copyAudioArgs.indexOf('-c:a'), copyAudioArgs.indexOf('-c:a') + 2), ['-c:a', 'copy']);
assert.ok(!copyAudioArgs.includes('320k'), 'copied audio is not re-encoded');

// A1a: remote (http) inputs arm ffmpeg's read timeout, placed BEFORE -i so it
// is honoured as an IO option (after -i it silently no-ops); local inputs do not.
assert.deepStrictEqual(transcodeArgs.slice(transcodeArgs.indexOf('-rw_timeout'), transcodeArgs.indexOf('-rw_timeout') + 2), ['-rw_timeout', '15000000'], 'remote http input arms -rw_timeout');
assert.ok(transcodeArgs.indexOf('-rw_timeout') >= 0 && transcodeArgs.indexOf('-rw_timeout') < transcodeArgs.indexOf('-i'), '-rw_timeout precedes -i');
assert.ok(!main10Args.includes('-rw_timeout'), 'local file input does not arm -rw_timeout');
assert.ok(!remuxArgs.includes('-rw_timeout'), 'local remux input does not arm -rw_timeout');
// B1a: software encodes use the faster preset (codec/profile/level unchanged).
assert.deepStrictEqual(transcodeArgs.slice(transcodeArgs.indexOf('-preset'), transcodeArgs.indexOf('-preset') + 2), ['-preset', 'veryfast'], 'libx264 path uses veryfast');
assert.deepStrictEqual(main10Args.slice(main10Args.indexOf('-preset'), main10Args.indexOf('-preset') + 2), ['-preset', 'veryfast'], 'libx265 Main10 path uses veryfast');
assert.ok(!transcodeArgs.includes('medium') && !main10Args.includes('medium'), 'no software encode is left on -preset medium');

const niced = lowPriorityCommand('ffmpeg', ['-i', 'in', 'out'], { nicePath: '/usr/bin/nice', ionicePath: '/usr/bin/ionice' });
assert.strictEqual(niced.command, '/usr/bin/ionice');
assert.deepStrictEqual(niced.args, ['-c', '2', '-n', '7', '/usr/bin/nice', '-n', '10', 'ffmpeg', '-i', 'in', 'out']);
const niceOnly = lowPriorityCommand('ffmpeg', ['-i', 'in', 'out'], { nicePath: '/usr/bin/nice' });
assert.strictEqual(niceOnly.command, '/usr/bin/nice');
assert.deepStrictEqual(niceOnly.args, ['-n', '10', 'ffmpeg', '-i', 'in', 'out']);
const threadCapped = lowPriorityCommand('ffmpeg', ['-i', 'in', 'out'], { cpuCount: 8 });
assert.strictEqual(threadCapped.command, 'ffmpeg');
assert.deepStrictEqual(threadCapped.args, ['-i', 'in', '-threads', '7', 'out'], 'without nice/ionice the transcode is capped to cores-1 threads');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'beanhouse-prepare-unit-'));
const input = path.join(root, 'direct.mp4');
fs.writeFileSync(input, 'direct');
const directProbe = { format: { duration: '120' }, streams: [] };
const manager = new PreparationManager({
  outputRoot: path.join(root, 'prepared'), concurrency: 1, queueLimit: 1, minFreeBytes: 0, maxCacheBytes: 1024 * 1024,
  resolveInput: async request => ({ target: input, identity: input, name: request.name, size: 6, modified: 1, cacheKey: 'direct:1' }),
  probe: async () => directProbe,
  classify: () => compatibility('direct_play'),
  directOutput: async job => ({ name: job.input.name, size: 6, url: '/media/direct' }),
  preparedOutput: () => { throw new Error('must not publish prepared output'); }
});

(async () => {
  const first = await manager.submit({ preparationKey: 'prep-v1:direct-unit', source: 0, path: 'direct.mp4', name: 'direct.mp4', size: 6 });
  assert.strictEqual(first.job.state, 'ready');
  assert.strictEqual(first.job.output.directPlay, true);
  assert.strictEqual(first.job.progress, 100);
  const reused = await manager.submit({ preparationKey: 'prep-v1:direct-unit', source: 0, path: 'direct.mp4', name: 'direct.mp4', size: 6 });
  assert.strictEqual(reused.reused, true);
  assert.strictEqual(reused.job.id, first.job.id);
  await assert.rejects(() => manager.submit({ preparationKey: 'prep-v1:direct-unit', source: 0, path: 'other.mp4', name: 'other.mp4', size: 6 }), error => error.code === 'PREPARATION_KEY_CONFLICT');
  assert.strictEqual(manager.probeFor(first.job.id).compatibility.decision, 'direct_play');

  const corruptRoot = path.join(root, 'corrupt-cache');
  const corruptEvents = [];
  const corruptManager = new PreparationManager({
    outputRoot: corruptRoot, concurrency: 1, queueLimit: 1, minFreeBytes: 0, maxCacheBytes: 1024 * 1024,
    resolveInput: async () => { throw new Error('must not resolve input'); },
    probe: async () => { throw new Error('must not probe a corrupt cache entry'); },
    classify: () => compatibility('direct_play'),
    directOutput: async () => { throw new Error('must not publish direct output'); },
    preparedOutput: () => { throw new Error('must not publish corrupt output'); },
    log: (event, details) => corruptEvents.push({ event, details })
  });
  const corruptId = stableId('prep-v1:corrupt-unit');
  const corruptFile = path.join(corruptRoot, `${corruptId}.mp4`);
  fs.writeFileSync(corruptFile, 'corrupt');
  fs.writeFileSync(path.join(corruptRoot, `${corruptId}.json`), JSON.stringify({
    schemaVersion: 1,
    signature: 'expected-signature',
    fileName: path.basename(corruptFile),
    output: { name: 'video.tv.mp4', size: 7, sha256: '0'.repeat(64), directPlay: false }
  }));
  assert.strictEqual(await corruptManager.readCache({ id: corruptId, signature: 'expected-signature' }), null);
  assert.ok(corruptEvents.some(item => item.event === 'prepare_cache_invalid' && item.details.reason === 'sha256_mismatch'));

  const retryEvents=[];
  let remoteProbeAttempts=0;
  const retryManager=new PreparationManager({
    outputRoot:path.join(root,'remote-retry'),concurrency:1,queueLimit:1,minFreeBytes:0,maxCacheBytes:1024*1024,
    remoteProbeAttempts:2,remoteProbeRetryDelayMs:0,
    resolveInput:async request=>({target:request.inputUrl,identity:'remote-video',name:request.name,size:request.size,modified:0,remote:true}),
    probe:async()=>{remoteProbeAttempts+=1;if(remoteProbeAttempts===1){const error=new Error('Connection to private source timed out at /secret/video.mov');error.code='SOURCE_TEMPORARILY_UNAVAILABLE';error.retryable=true;error.publicMessage='The source device stopped responding.';error.stage='input_probe';error.diagnostic={command:'ffprobe',timeoutMs:6000};throw error;}return directProbe;},
    classify:()=>compatibility('direct_play'),
    directOutput:async job=>({name:job.input.name,size:job.input.size,url:'http://192.0.2.2/media'}),
    preparedOutput:()=>{throw new Error('must not publish remote direct output');},
    log:(event,details)=>retryEvents.push({event,details})
  });
  const recovered=await retryManager.submit({preparationKey:'prep-v1:remote-retry',inputUrl:'http://192.0.2.2/media',name:'remote.mov',size:99});
  assert.strictEqual(recovered.job.state,'ready');
  assert.strictEqual(remoteProbeAttempts,2);
  assert.ok(retryEvents.some(item=>item.event==='prepare_probe_retry_scheduled'&&item.details.attempt===1&&item.details.maxAttempts===2));

  const failureEvents=[];
  const failureManager=new PreparationManager({
    outputRoot:path.join(root,'remote-failure'),concurrency:1,queueLimit:1,minFreeBytes:0,maxCacheBytes:1024*1024,
    remoteProbeAttempts:1,
    resolveInput:async request=>({target:request.inputUrl,identity:'remote-failure',name:request.name,size:request.size,modified:0,remote:true}),
    probe:async()=>{const error=new Error('ffprobe command exposed http://192.0.2.2/private/video.mov?token=secret');error.code='SOURCE_TEMPORARILY_UNAVAILABLE';error.retryable=true;error.publicMessage='The source device stopped responding. Make sure it is awake and connected, then try again.';error.stage='input_probe';error.diagnostic={command:'ffprobe',exitCode:'ETIMEDOUT'};throw error;},
    classify:()=>compatibility('direct_play'),directOutput:async()=>({}),preparedOutput:()=>({}),
    log:(event,details)=>failureEvents.push({event,details})
  });
  const failed=await failureManager.submit({preparationKey:'prep-v1:remote-failure',inputUrl:'http://192.0.2.2/media',name:'remote.mov',size:99});
  assert.strictEqual(failed.job.state,'failed');
  assert.strictEqual(failed.job.error.code,'SOURCE_TEMPORARILY_UNAVAILABLE');
  assert.ok(failed.job.error.message.includes('source device stopped responding'));
  assert.ok(!failed.job.error.message.includes('ffprobe'));
  const diagnosticFailure=failureEvents.find(item=>item.event==='prepare_failed');
  assert.ok(diagnosticFailure.details.error.message.includes('ffprobe command exposed'));
  assert.strictEqual(diagnosticFailure.details.diagnostic.exitCode,'ETIMEDOUT');

  // Audio preset job identity and pipeline: the preset participates in the
  // prepared-cache key (same input + different preset = different job/cache
  // entry; absent/'off' keep the historical id), the spawned ffmpeg arguments
  // carry the preset chain, and restart recovery re-plans with the persisted
  // preset from the registry sidecar.
  const waitFor = async (check, message, timeout = 3000) => {
    const started = Date.now();
    while (Date.now() - started < timeout) {
      const value = check();
      if (value) return value;
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    throw new Error(message);
  };
  const presetRoot = path.join(root, 'preset-cache');
  const presetInput = path.join(root, 'preset-movie.mkv');
  fs.writeFileSync(presetInput, 'preset-media');
  const surroundDirectPlay = () => compatibility('direct_play', { media: { durationSeconds: 120, container: { name: 'matroska' }, video: [{ index: 0, codec: 'h264', height: 1080, frameRate: 24 }], audio: [{ index: 1, codec: 'eac3', channels: 6, channelLayout: '5.1', sampleRate: 48000 }], subtitles: [] } });
  const presetOptions = () => ({
    outputRoot: presetRoot, concurrency: 1, queueLimit: 4, minFreeBytes: 0, maxCacheBytes: 512 * 1024 * 1024,
    resolveInput: async request => ({ target: presetInput, identity: presetInput, name: request.name, size: 12, modified: 3 }),
    probe: async () => ({}),
    classify: () => surroundDirectPlay(),
    directOutput: async job => ({ name: job.input.name, size: 12, url: '/media/original' }),
    preparedOutput: (job, file, base) => ({ ...base, url: `/prepared/${job.id}` })
  });
  const captureFfmpeg = manager => {
    const captured = [];
    manager.runFfmpeg = (job, output) => { captured.push(ffmpegArguments(job.plan, job.compatibility, job.resolved.target, output)); fs.writeFileSync(output, 'prepared-preset'); return Promise.resolve(); };
    return captured;
  };
  const presetManager = new PreparationManager(presetOptions());
  const presetSpawns = captureFfmpeg(presetManager);
  const presetRequest = { preparationKey: 'prep-v1:preset-cache', source: 0, path: 'preset-movie.mkv', name: 'preset-movie.mkv', size: 12 };
  await assert.rejects(() => presetManager.submit({ ...presetRequest, audioPreset: 'loudest' }), error => error.code === 'INVALID_AUDIO_PRESET' && error.httpStatus === 400, 'unknown presets are rejected as client errors');
  const dialogueJob = (await presetManager.submit({ ...presetRequest, audioPreset: 'dialogue' })).job;
  const dialogueReady = await waitFor(() => { const job = presetManager.get(dialogueJob.id); return job && job.state === 'ready' && job; }, 'dialogue preset job did not become ready');
  assert.strictEqual(dialogueReady.plan.audioPreset, 'dialogue');
  assert.strictEqual(dialogueReady.plan.videoCodec, 'copy');
  assert.strictEqual(presetSpawns.length, 1);
  assert.ok(presetSpawns[0].join(' ').includes('-af pan=stereo|FL=0.5*FC+0.35*FL+0.25*BL+0.15*LFE|FR=0.5*FC+0.35*FR+0.25*BR+0.15*LFE,acompressor=ratio=2:threshold=-18dB:attack=20:release=250:makeup=2dB,loudnorm=I=-16:LRA=11:TP=-1.5'), 'spawned ffmpeg arguments carry the dialogue chain');
  const offJob = (await presetManager.submit({ ...presetRequest, audioPreset: 'off' })).job;
  const plainJob = (await presetManager.submit(presetRequest)).job;
  assert.strictEqual(offJob.id, plainJob.id, "'off' maps to the historical no-preset job id");
  assert.strictEqual(plainJob.output.directPlay, true, 'no preset keeps the original direct-play behavior');
  assert.notStrictEqual(dialogueJob.id, plainJob.id, 'a preset is a distinct cache identity');
  const nightJob = (await presetManager.submit({ ...presetRequest, audioPreset: 'night' })).job;
  assert.notStrictEqual(nightJob.id, dialogueJob.id, 'each preset is its own cache entry');
  await waitFor(() => { const job = presetManager.get(nightJob.id); return job && job.state === 'ready'; }, 'night preset job did not become ready');
  await presetManager.persist();
  await presetManager.shutdown();
  assert.ok(fs.readFileSync(path.join(presetRoot, '.preparation-jobs.json'), 'utf8').includes('"audioPreset":"dialogue"'), 'the preset is persisted in the registry sidecar');

  // Restart with an intact cache: ready is restored per preset id. Restart
  // after cache loss: the job re-plans from the persisted preset and the
  // rebuilt ffmpeg arguments still carry the chain.
  const restoredManager = new PreparationManager(presetOptions());
  captureFfmpeg(restoredManager);
  await restoredManager.ready;
  const restoredDialogue = restoredManager.get(dialogueJob.id);
  assert.strictEqual(restoredDialogue.state, 'ready');
  assert.strictEqual(restoredDialogue.plan.audioPreset, 'dialogue');
  await restoredManager.shutdown();
  fs.rmSync(path.join(presetRoot, `${dialogueJob.id}.mkv`));
  fs.rmSync(path.join(presetRoot, `${dialogueJob.id}.json`));
  const rebuiltManager = new PreparationManager(presetOptions());
  const rebuiltSpawns = captureFfmpeg(rebuiltManager);
  await rebuiltManager.ready;
  await waitFor(() => { const job = rebuiltManager.get(dialogueJob.id); return job && job.state === 'ready'; }, 'preset job was not rebuilt after cache loss');
  assert.strictEqual(rebuiltManager.get(dialogueJob.id).plan.audioPreset, 'dialogue', 'restart recovery keeps the preset');
  assert.ok(rebuiltSpawns[0].join(' ').includes('acompressor=ratio=2:threshold=-18dB'), 'rebuilt ffmpeg arguments keep the preset chain');
  await rebuiltManager.shutdown();

  // F2: eviction must never delete a prepared file with an active stream.
  const pinRoot = path.join(root, 'pin-evict');
  const pinManager = new PreparationManager({
    outputRoot: pinRoot, concurrency: 1, queueLimit: 1, minFreeBytes: 0, maxCacheBytes: 64 * 1024 * 1024,
    resolveInput: async () => ({}), probe: async () => ({}), classify: () => compatibility('direct_play'),
    directOutput: async () => ({}), preparedOutput: () => ({})
  });
  await pinManager.ready;
  const pinnedId = stableId('prep-v1:pinned-stream'), staleId = stableId('prep-v1:stale-copy');
  const staleFile = path.join(pinRoot, `${staleId}.mp4`), pinnedFile = path.join(pinRoot, `${pinnedId}.mp4`);
  fs.writeFileSync(staleFile, Buffer.alloc(1024 * 1024, 1)); fs.writeFileSync(path.join(pinRoot, `${staleId}.json`), '{}');
  fs.writeFileSync(pinnedFile, Buffer.alloc(1024 * 1024, 1)); fs.writeFileSync(path.join(pinRoot, `${pinnedId}.json`), '{}');
  const past = Date.now() / 1000 - 60; fs.utimesSync(staleFile, past, past); // make the unpinned copy the oldest
  const releasePin = pinManager.pin(pinnedId);
  assert.ok(pinManager.isPinned(pinnedFile), 'a pinned id reports as pinned');
  await assert.rejects(() => pinManager.admit({ input: { size: 1024 }, plan: { action: 'remux' } }), error => error.code === 'CACHE_CAPACITY', 'admit cannot free enough without touching the pinned file');
  assert.ok(!fs.existsSync(staleFile), 'the unpinned stale prepared copy is evicted');
  assert.ok(fs.existsSync(pinnedFile), 'the pinned, actively-streamed copy survives eviction');
  releasePin();
  assert.ok(!pinManager.isPinned(pinnedFile), 'releasing the pin clears the refcount');
  // A5: the previous admit() rejected (CACHE_CAPACITY). Serialized admission must
  // not let one admit's throw poison the chain — a subsequent admit still runs.
  // With the pin released there is now room to evict the stale copy and admit.
  await pinManager.admit({ input: { size: 1024 }, plan: { action: 'remux' } });
  await pinManager.shutdown();

  // A1a: a hung ffmpeg (dead remote socket, pathological input) is killed by the
  // wall-clock ceiling and reported as a non-retryable PREPARE_TIMEOUT so it does
  // not requeue and re-burn the slot. Fake ffmpeg execs `sleep` and never exits on
  // its own; the ceiling is forced well under the production 60s floor.
  const ceilRoot = path.join(root, 'ceiling');
  const fakeFfmpeg = path.join(root, 'fake-ffmpeg.sh');
  fs.writeFileSync(fakeFfmpeg, '#!/bin/sh\nexec sleep 30\n');
  fs.chmodSync(fakeFfmpeg, 0o755);
  const ceilManager = new PreparationManager({
    outputRoot: ceilRoot, concurrency: 1, queueLimit: 1, minFreeBytes: 0, maxCacheBytes: 1024 * 1024,
    lowPriority: false, ffmpegPath: fakeFfmpeg,
    resolveInput: async () => ({}), probe: async () => ({}), classify: () => compatibility('direct_play'),
    directOutput: async () => ({}), preparedOutput: () => ({})
  });
  await ceilManager.ready;
  ceilManager.maxRuntimeMs = 120; // override the production 60s floor for the test
  const ceilJob = { id: 'ceiling-1', plan: { action: 'remux', container: 'mp4', audioCodec: 'copy' }, compatibility: compatibility('remux_needed'), resolved: { target: input }, runStartedAt: Date.now() };
  const ceilStart = Date.now();
  await assert.rejects(() => ceilManager.runFfmpeg(ceilJob, path.join(ceilRoot, 'out.mp4')), error => error.code === 'PREPARE_TIMEOUT' && error.retryable === false, 'a hung ffmpeg is killed by the wall-clock ceiling as a non-retryable PREPARE_TIMEOUT');
  assert.ok(Date.now() - ceilStart < 5000, 'the ceiling fires promptly rather than waiting for ffmpeg to exit on its own');
  assert.strictEqual(ceilJob.timeoutError.code, 'PREPARE_TIMEOUT', 'the timeout sentinel is recorded on the job');
  await ceilManager.shutdown();

  // A2: trimming bounds this.jobs; it never drops an in-flight or pinned job, and
  // a trimmed 'ready' output is still servable via sidecar rehydration (no 404).
  const trimRoot = path.join(root, 'trim-evict');
  const trimManager = new PreparationManager({
    outputRoot: trimRoot, concurrency: 1, queueLimit: 1, minFreeBytes: 0, maxCacheBytes: 64 * 1024 * 1024,
    resolveInput: async () => ({}), probe: async () => ({}), classify: () => compatibility('direct_play'),
    directOutput: async () => ({}), preparedOutput: () => ({})
  });
  await trimManager.ready;
  const keepId = stableId('prep-v1:trim-keep');
  const keepFile = path.join(trimRoot, `${keepId}.mp4`);
  fs.writeFileSync(keepFile, Buffer.alloc(2048, 7));
  fs.writeFileSync(path.join(trimRoot, `${keepId}.json`), JSON.stringify({ schemaVersion: 1, fileName: `${keepId}.mp4`, compatibility: { decision: 'direct_play' }, output: { name: 'keep.tv.mp4', size: 2048, directPlay: false } }));
  const readyJob = () => ({ id: keepId, key: 'trim-keep', state: 'ready', updatedAt: '2000-01-01T00:00:00.000Z', finalPath: keepFile, output: { name: 'keep.tv.mp4', size: 2048, directPlay: false } });
  trimManager.jobs.set(keepId, readyJob());
  for (let i = 0; i < 300; i++) trimManager.jobs.set(`filler-${i}`, { id: `filler-${i}`, key: `filler-${i}`, state: 'failed', updatedAt: `2020-01-01T00:00:${String(i % 60).padStart(2, '0')}.${String(i).padStart(3, '0')}Z`, finalPath: null });
  trimManager.jobs.set('inflight', { id: 'inflight', key: 'inflight', state: 'transcoding', updatedAt: '1999-01-01T00:00:00.000Z', finalPath: null });
  trimManager.trimJobs(256);
  assert.ok(trimManager.jobs.size <= 257, 'trim bounds this.jobs to the limit plus the surviving in-flight job');
  assert.ok(trimManager.jobs.has('inflight'), 'a non-terminal job is never trimmed even when oldest');
  assert.ok(!trimManager.jobs.has(keepId), 'an old terminal ready job is trimmed from memory');
  const rehydrated = trimManager.preparedFile(keepId);
  assert.ok(rehydrated && rehydrated.file === keepFile && rehydrated.output.size === 2048, 'a trimmed ready output is still served via sidecar rehydration (no 404)');
  trimManager.jobs.set(keepId, readyJob());
  const releaseTrimPin = trimManager.pin(keepId);
  trimManager.trimJobs(256);
  assert.ok(trimManager.jobs.has(keepId), 'a pinned, actively-streamed job is never trimmed');
  releaseTrimPin();
  await trimManager.shutdown();

  fs.rmSync(root, { recursive: true, force: true });
  console.log('Media preparation unit tests passed');
})().catch(error => { fs.rmSync(root, { recursive: true, force: true }); console.error(error.stack || error); process.exitCode = 1; });
