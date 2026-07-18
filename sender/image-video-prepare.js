'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const KEY_PATTERN = /^[A-Za-z0-9._:-]{8,128}$/;
const ID_PATTERN = /^photo-[a-f0-9]{24}$/;
const TERMINAL = new Set(['ready', 'failed', 'canceled']);
const MAX_OUTPUT_BYTES = 32 * 1024 * 1024;
const PLAN = Object.freeze({
  codec: 'hevc', profile: 'main10', bitDepth: 10,
  width: 3840, height: 2160, durationSeconds: 1, frameRate: 24,
  container: 'mp4', sampleEntry: 'hvc1'
});

function jobId(key) {
  return `photo-${crypto.createHash('sha256').update(String(key)).digest('hex').slice(0, 24)}`;
}

function requestJobId(key, modified, size) {
  // The phone's fetch URL contains a rotating access token and deliberately
  // does not participate. Size is the fallback change detector for catalogs
  // that cannot supply a modification timestamp.
  return jobId(`${key}:m${modified}:s${size}`);
}

function publicError(error) {
  const code = error.code || 'IMAGE_VIDEO_FAILED';
  const messages = {
    FFMPEG_NOT_FOUND: 'The sender computer does not have FFmpeg installed.',
    HEVC_ENCODER_UNAVAILABLE: 'This sender cannot create 10-bit HEVC photo video.',
    INSUFFICIENT_STORAGE: 'There is not enough free space to cache this photo video.',
    SOURCE_UNAVAILABLE: 'The original photo is unavailable.',
    SOURCE_TOO_LARGE: 'The original photo is larger than this sender allows.',
    SOURCE_TIMEOUT: 'The source device took too long to send the photo.',
    IMAGE_VIDEO_TIMEOUT: 'The sender took too long to create the UHD photo frame.',
    IMAGE_VIDEO_OVERLOAD: 'The photo-video preparation queue is full.'
  };
  return { code, message: error.publicMessage || messages[code] || 'BeanHouseTV could not prepare this photo for UHD playback.', retryable: error.retryable !== false };
}

function orientationFilter(orientation) {
  switch (Number(orientation) || 1) {
    case 2: return 'hflip';
    case 3: return 'transpose=1,transpose=1';
    case 4: return 'vflip';
    case 5: return 'transpose=0';
    case 6: return 'transpose=1';
    case 7: return 'transpose=3';
    case 8: return 'transpose=2';
    default: return null;
  }
}

function ffmpegArguments(input, output, orientation) {
  const rotate = orientationFilter(orientation);
  const remote = /^https?:\/\//i.test(String(input));
  const filters = [
    // Repeat the one decoded frame in the filter graph. `-loop 1` selects the
    // image2 demuxer's numbered-file mode and rejects phone URLs whose query
    // string follows the .jpg name ("Could find no file with path ...").
    'loop=loop=-1:size=1:start=0',
    ...(rotate ? [rotate] : []),
    "scale=w='min(3840,iw)':h='min(2160,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2:flags=lanczos",
    'pad=3840:2160:(ow-iw)/2:(oh-ih)/2:black',
    'format=yuv420p10le'
  ];
  return [
    '-hide_banner', '-nostdin', '-v', 'error', '-y',
    ...(orientation ? ['-noautorotate'] : []),
    ...(remote ? ['-rw_timeout', '15000000'] : []),
    '-i', input,
    '-map', '0:v:0', '-an', '-map_metadata', '-1', '-t', String(PLAN.durationSeconds),
    '-vf', filters.join(','), '-r', String(PLAN.frameRate),
    '-c:v', 'libx265', '-preset', 'ultrafast', '-crf', '12',
    '-profile:v', 'main10', '-level:v', '5.1', '-pix_fmt', 'yuv420p10le',
    '-tag:v', 'hvc1', '-x265-params', 'keyint=24:min-keyint=24:scenecut=0:repeat-headers=1:pools=2:frame-threads=1',
    '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709',
    '-movflags', '+faststart', '-fs', String(MAX_OUTPUT_BYTES), '--', output
  ];
}

async function atomicJson(file, value) {
  const temporary = `${file}.partial-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
  const descriptor = await fs.promises.open(temporary, 'wx', 0o600);
  try { await descriptor.writeFile(JSON.stringify(value)); await descriptor.sync(); }
  finally { await descriptor.close(); }
  try { await fs.promises.rename(temporary, file); }
  catch (error) { await fs.promises.rm(temporary, { force: true }).catch(() => {}); throw error; }
}

class ImageVideoPreparationManager {
  constructor(options) {
    this.outputRoot = path.resolve(options.outputRoot);
    this.ffmpegPath = options.ffmpegPath || 'ffmpeg';
    this.ffprobePath = options.ffprobePath || 'ffprobe';
    this.resolveInput = options.resolveInput;
    this.validateRemoteUrl = options.validateRemoteUrl || (value => value);
    this.outputUrl = options.outputUrl;
    this.log = options.log || (() => {});
    this.concurrency = options.concurrency || 1;
    this.queueLimit = options.queueLimit == null ? 8 : options.queueLimit;
    this.minFreeBytes = options.minFreeBytes == null ? 512 * 1024 * 1024 : options.minFreeBytes;
    this.maxCacheBytes = options.maxCacheBytes || 2 * 1024 * 1024 * 1024;
    this.maxSourceBytes = options.maxSourceBytes || 64 * 1024 * 1024;
    this.timeoutMs = options.timeoutMs || 60 * 1000;
    this.jobs = new Map();
    this.queue = [];
    this.running = new Set();
    this.active = 0;
    this.pins = new Map();
    this.closing = false;
    fs.mkdirSync(this.outputRoot, { recursive: true });
    this.ready = this.sweep().catch(error => this.log('image_video_sweep_failed', { error }));
  }

  snapshot(job) {
    return {
      schemaVersion: 1, id: job.id, imageKey: job.key, state: job.state,
      phase: job.phase, progress: job.progress, plan: PLAN, input: job.input,
      ...(job.output ? { output: job.output } : {}),
      ...(job.error ? { error: job.error } : {})
    };
  }

  get(id) {
    const job = this.jobs.get(String(id));
    return job ? this.snapshot(job) : null;
  }

  async submit(request) {
    await this.ready;
    if (this.closing) throw Object.assign(new Error('Service is shutting down.'), { code: 'SERVICE_SHUTTING_DOWN', httpStatus: 503 });
    const key = String(request.imageKey || '');
    if (!KEY_PATTERN.test(key)) throw Object.assign(new Error('imageKey must be 8-128 URL-safe characters.'), { code: 'INVALID_IMAGE_KEY', httpStatus: 400, retryable: false });
    // `imageKey` is the stable content identity supplied by the catalog/phone;
    // the fetch URL may carry a short-lived phone token and legitimately change
    // between sessions. Content modification creates a new opaque job/cache ID.
    const modified = request.modified == null || request.modified === '' ? 0 : Number(request.modified);
    const size = request.size == null || request.size === '' ? 0 : Number(request.size);
    if (!Number.isFinite(modified) || modified < 0) throw Object.assign(new Error('modified must be a non-negative number when provided.'), { code: 'INVALID_INPUT_MODIFIED', httpStatus: 400, retryable: false });
    if (!Number.isSafeInteger(size) || size < 0) throw Object.assign(new Error('size must be a non-negative integer when provided.'), { code: 'INVALID_INPUT_SIZE', httpStatus: 400, retryable: false });
    const fingerprint = crypto.createHash('sha256').update(JSON.stringify({ key, modified, size })).digest('hex');
    const id = requestJobId(key, modified, size), existing = this.jobs.get(id);
    if (existing) {
      if (existing.fingerprint !== fingerprint) throw Object.assign(new Error('imageKey is already associated with a different photo.'), { code: 'IMAGE_KEY_CONFLICT', httpStatus: 409, retryable: false });
      if (!(request.retry && ['failed', 'canceled'].includes(existing.state))) return { job: this.snapshot(existing), reused: true };
      if (!TERMINAL.has(existing.state)) return { job: this.snapshot(existing), reused: true };
      this.jobs.delete(id);
    }
    const pending = Array.from(this.jobs.values()).filter(item => !TERMINAL.has(item.state)).length;
    if (pending >= this.concurrency + this.queueLimit) throw Object.assign(new Error('Photo-video preparation queue is full.'), { code: 'IMAGE_VIDEO_OVERLOAD', httpStatus: 503, retryable: true });
    this.trimJobs();
    const job = {
      id, key, fingerprint, request: { source: request.source, path: request.path, url: request.url, name: request.name, size, modified },
      input: { kind: request.url ? 'url' : 'catalog', name: path.basename(String(request.name || request.path || 'photo')) },
      state: 'queued', phase: 'Resolving photo', progress: 1, cancelRequested: false, child: null
    };
    this.jobs.set(id, job);
    this.log('image_video_created', { imageVideoId: id, inputKind: job.input.kind, queueDepth: this.queue.length, active: this.active });
    const initialization = this.initialize(job).catch(error => this.fail(job, error));
    // Give a persistent cache hit (including its ffprobe validation) a short
    // opportunity to return HTTP 200 immediately after a sender restart. Cold
    // work still starts concurrently and this wait is strictly bounded, so a
    // large cache scan cannot hold the request or delay encoding indefinitely.
    await Promise.race([initialization, new Promise(resolve => { const timer=setTimeout(resolve,1000);if(timer.unref)timer.unref(); })]);
    return { job: this.snapshot(job), reused: false };
  }

  async initialize(job) {
    const resolved = await this.resolveInput(job.request);
    if (job.cancelRequested) return;
    job.resolved = resolved;
    job.input = { kind: resolved.remote ? 'url' : 'catalog', name: path.basename(String(resolved.name || job.input.name)), size: Number(resolved.size) || undefined, modified: Number(resolved.modified) || undefined };
    job.signature = crypto.createHash('sha256').update(JSON.stringify({ identity: resolved.remote ? job.key : resolved.identity, size: Number(resolved.size) || 0, modified: Number(resolved.modified) || 0, plan: PLAN })).digest('hex');
    const cached = await this.readCache(job);
    if (cached) {
      job.output = cached; job.state = 'ready'; job.phase = 'Ready from cache'; job.progress = 100;
      this.log('image_video_cache_hit', { imageVideoId: job.id, size: cached.size, validationMs: job.cacheValidationMs || 0 });
      return;
    }
    await this.admit(job);
    if (job.cancelRequested) return;
    job.phase = 'Waiting to create UHD frame'; job.progress = 2;
    this.queue.push(job);
    this.log('image_video_queued', { imageVideoId: job.id, queueDepth: this.queue.length, active: this.active });
    this.drain();
  }

  fail(job, error) {
    if (job.cancelRequested || error.code === 'CANCELED') return;
    job.state = 'failed'; job.phase = 'UHD photo preparation failed'; job.progress = 0; job.error = publicError(error);
    this.log('image_video_failed', { imageVideoId: job.id, code: job.error.code, retryable: job.error.retryable, error });
  }

  recordCanceled(job, stage, details = {}) {
    if (job.cancelLogged) return;
    job.cancelLogged = true;
    this.log('image_video_canceled', { imageVideoId: job.id, stage, ...details });
  }

  drain() {
    if (this.closing) return;
    while (this.active < this.concurrency && this.queue.length) {
      const job = this.queue.shift();
      if (job.cancelRequested) continue;
      this.active += 1;
      const running = this.run(job).catch(error => this.fail(job, error)).finally(() => { this.active -= 1; this.running.delete(running); this.drain(); });
      this.running.add(running);
    }
  }

  async run(job) {
    const finalPath = path.join(this.outputRoot, `${job.id}.mp4`);
    const temporary = path.join(this.outputRoot, `${job.id}.partial-${crypto.randomBytes(5).toString('hex')}.mp4`);
    job.finalPath = finalPath; job.temporary = temporary; job.state = 'transcoding'; job.phase = 'Creating 4K 10-bit frame'; job.progress = 5;
    this.log('image_video_started', { imageVideoId: job.id, active: this.active, queueDepth: this.queue.length, width: PLAN.width, height: PLAN.height, bitDepth: PLAN.bitDepth });
    let stagedSource = null;
    try {
      let input = job.resolved.target;
      if (job.resolved.remote) {
        const extension = path.extname(job.resolved.name).toLowerCase() || '.image';
        stagedSource = path.join(this.outputRoot, `${job.id}.source.partial-${crypto.randomBytes(5).toString('hex')}${extension}`);
        job.sourceStartedAt = Date.now();
        input = await this.downloadRemote(job, stagedSource);
      }
      await this.runFfmpeg(job, temporary, input);
      if (job.cancelRequested) throw Object.assign(new Error('Canceled'), { code: 'CANCELED' });
      job.phase = 'Verifying UHD frame'; job.progress = 95;
      const verificationStartedAt = Date.now();
      await this.verifyOutput(job, temporary);
      this.log('image_video_output_verified', { imageVideoId: job.id, verificationMs: Date.now() - verificationStartedAt, width: PLAN.width, height: PLAN.height, bitDepth: PLAN.bitDepth, frameRate: PLAN.frameRate });
      const stat = await fs.promises.stat(temporary);
      if (stat.size <= 0 || stat.size > MAX_OUTPUT_BYTES) throw Object.assign(new Error('Prepared UHD frame exceeded its output bound.'), { code: 'OUTPUT_TOO_LARGE', retryable: false });
      await fs.promises.rename(temporary, finalPath);
      const base = { mime: 'video/mp4', codec: PLAN.codec, profile: PLAN.profile, bitDepth: PLAN.bitDepth, width: PLAN.width, height: PLAN.height, durationSeconds: PLAN.durationSeconds, frameRate: PLAN.frameRate, size: stat.size };
      await atomicJson(path.join(this.outputRoot, `${job.id}.json`), { schemaVersion: 1, signature: job.signature, fileName: path.basename(finalPath), output: base, createdAt: new Date().toISOString() });
      job.output = { ...base, url: this.outputUrl(job.id) }; job.state = 'ready'; job.phase = 'Ready for UHD playback'; job.progress = 100;
      this.log('image_video_ready', { imageVideoId: job.id, size: stat.size, width: PLAN.width, height: PLAN.height, bitDepth: PLAN.bitDepth, durationSeconds: PLAN.durationSeconds, frameRate: PLAN.frameRate, encodeMs: Date.now() - job.encodeStartedAt });
    } catch (error) {
      await fs.promises.rm(temporary, { force: true }).catch(() => {});
      if (job.cancelRequested || error.code === 'CANCELED') {
        job.state = 'canceled'; job.phase = 'Canceled'; job.progress = 0; delete job.error;
        this.recordCanceled(job, 'active_cleanup');
        return;
      }
      throw error;
    } finally {
      if (stagedSource) await fs.promises.rm(stagedSource, { force: true }).catch(() => {});
      job.child = null; job.downloadController = null; job.temporary = null;
    }
  }

  async downloadRemote(job, output) {
    let current = String(job.resolved.target), redirects = 0, bytes = 0;
    const controller = new AbortController(); job.downloadController = controller;
    const timer = setTimeout(() => controller.abort(Object.assign(new Error('Photo download timed out'), { code: 'SOURCE_TIMEOUT' })), Math.min(this.timeoutMs, 30 * 1000));
    if (timer.unref) timer.unref();
    try {
      while (true) {
        const validated = this.validateRemoteUrl(current);
        if (!validated) throw Object.assign(new Error('Photo redirect left the private network.'), { code: 'INVALID_INPUT_URL', retryable: false });
        const response = await fetch(validated, { redirect: 'manual', signal: controller.signal, headers: { Accept: 'image/*' } });
        if (response.status >= 300 && response.status < 400) {
          const location = response.headers.get('location');
          if (!location || redirects++ >= 3) throw Object.assign(new Error('Too many photo source redirects.'), { code: 'SOURCE_UNAVAILABLE', retryable: true });
          current = new URL(location, validated).toString();
          if (response.body) await response.body.cancel().catch(() => {});
          continue;
        }
        if (!response.ok || !response.body) throw Object.assign(new Error(`Photo source returned HTTP ${response.status}.`), { code: 'SOURCE_UNAVAILABLE', retryable: response.status >= 500 || response.status === 408 || response.status === 429 });
        const declared = Number(response.headers.get('content-length'));
        if (Number.isFinite(declared) && declared > this.maxSourceBytes) { await response.body.cancel().catch(() => {}); throw Object.assign(new Error('Photo source is too large.'), { code: 'SOURCE_TOO_LARGE', retryable: false }); }
        const descriptor = await fs.promises.open(output, 'wx', 0o600);
        try {
          for await (const chunk of response.body) {
            if (job.cancelRequested || this.closing) throw Object.assign(new Error('Canceled'), { code: 'CANCELED' });
            bytes += chunk.length;
            if (bytes > this.maxSourceBytes) throw Object.assign(new Error('Photo source is too large.'), { code: 'SOURCE_TOO_LARGE', retryable: false });
            await descriptor.write(chunk);
          }
          await descriptor.sync();
        } finally { await descriptor.close(); }
        this.log('image_video_source_staged', { imageVideoId: job.id, bytes, redirects, downloadMs: Date.now() - job.sourceStartedAt });
        return output;
      }
    } catch (error) {
      await fs.promises.rm(output, { force: true }).catch(() => {});
      if (job.cancelRequested || this.closing || error.name === 'AbortError') throw Object.assign(new Error('Canceled'), { code: job.cancelRequested || this.closing ? 'CANCELED' : 'SOURCE_TIMEOUT', retryable: true });
      throw error;
    } finally { clearTimeout(timer); job.downloadController = null; }
  }

  runFfmpeg(job, output, input = job.resolved.target) {
    return new Promise((resolve, reject) => {
      job.encodeStartedAt = Date.now();
      const args = ffmpegArguments(input, output, job.resolved.orientation);
      const nice = fs.existsSync('/usr/bin/nice') ? '/usr/bin/nice' : null;
      const child = spawn(nice || this.ffmpegPath, nice ? ['-n', '10', this.ffmpegPath, ...args] : args, { stdio: ['ignore', 'ignore', 'pipe'] });
      job.child = child; let stderr = '';
      child.stderr.on('data', chunk => { stderr = (stderr + String(chunk)).slice(-8192); });
      child.once('error', error => { clearTimeout(timer); reject(Object.assign(error, { code: error.code === 'ENOENT' ? 'FFMPEG_NOT_FOUND' : 'FFMPEG_START_FAILED', retryable: false })); });
      const timer = setTimeout(() => {
        job.timeoutError = Object.assign(new Error('UHD photo encoding timed out.'), { code: 'IMAGE_VIDEO_TIMEOUT', retryable: true });
        try { child.kill('SIGTERM'); } catch {}
        const force = setTimeout(() => { try { if (child.exitCode == null) child.kill('SIGKILL'); } catch {} }, 3000); if (force.unref) force.unref();
      }, this.timeoutMs); if (timer.unref) timer.unref();
      child.once('exit', (code, signal) => {
        clearTimeout(timer);
        if (job.cancelRequested) { reject(Object.assign(new Error('Canceled'), { code: 'CANCELED' })); return; }
        if (job.timeoutError) { const timeoutError=job.timeoutError;job.timeoutError=null;reject(timeoutError);return; }
        if (code === 0) { resolve(); return; }
        if (/unknown encoder ['"]?libx265|encoder \(codec hevc\) not found/i.test(stderr)) { reject(Object.assign(new Error('libx265 is unavailable'), { code: 'HEVC_ENCODER_UNAVAILABLE', retryable: false })); return; }
        const remote = job.resolved && job.resolved.remote;
        if (remote && /404|connection refused|timed? out|network is unreachable|no route to host/i.test(stderr)) { reject(Object.assign(new Error('Photo source unavailable'), { code: 'SOURCE_UNAVAILABLE', retryable: true })); return; }
        reject(Object.assign(new Error(`FFmpeg exited ${signal || code}: ${stderr.trim().split('\n').slice(-2).join(' ')}`), { code: 'IMAGE_VIDEO_FAILED', retryable: true }));
      });
    });
  }

  verifyOutput(job, file) {
    return new Promise((resolve, reject) => {
      const args=['-v','error','-show_entries','stream=codec_name,profile,width,height,pix_fmt,codec_tag_string,r_frame_rate','-show_entries','format=duration','-of','json','--',file];
      const child=spawn(this.ffprobePath,args,{stdio:['ignore','pipe','pipe']});job.child=child;let stdout='',stderr='',settled=false;
      const timer=setTimeout(()=>{try{child.kill('SIGKILL');}catch{}},10000);if(timer.unref)timer.unref();
      const finish=(callback,value)=>{if(settled)return;settled=true;clearTimeout(timer);if(job.child===child)job.child=null;callback(value);};
      child.stdout.on('data',chunk=>{stdout=(stdout+String(chunk)).slice(-64*1024);});
      child.stderr.on('data',chunk=>{stderr=(stderr+String(chunk)).slice(-4096);});
      child.once('error',error=>finish(reject,Object.assign(error,{code:error.code==='ENOENT'?'FFPROBE_NOT_FOUND':'OUTPUT_VERIFICATION_FAILED',retryable:false})));
      child.once('exit',code=>{
        if(settled)return;
        if(job.cancelRequested){finish(reject,Object.assign(new Error('Canceled'),{code:'CANCELED'}));return;}
        if(code!==0){finish(reject,Object.assign(new Error(`FFprobe rejected prepared output: ${stderr.trim()}`),{code:'OUTPUT_VERIFICATION_FAILED',retryable:false}));return;}
        try{
          const probe=JSON.parse(stdout),stream=probe.streams&&probe.streams[0]||{},duration=Number(probe.format&&probe.format.duration);
          const valid=stream.codec_name==='hevc'&&stream.profile==='Main 10'&&stream.codec_tag_string==='hvc1'&&stream.width===PLAN.width&&stream.height===PLAN.height&&stream.pix_fmt==='yuv420p10le'&&stream.r_frame_rate==='24/1'&&duration>=0.95&&duration<=1.05;
          if(!valid)throw new Error('Prepared output did not match the UHD Main10 contract.');
          finish(resolve);
        }catch(error){finish(reject,Object.assign(error,{code:'OUTPUT_VERIFICATION_FAILED',retryable:false}));}
      });
    });
  }

  async readCache(job) {
    const metadataFile = path.join(this.outputRoot, `${job.id}.json`), file = path.join(this.outputRoot, `${job.id}.mp4`), validationStartedAt = Date.now();
    try {
      const metadata = JSON.parse(await fs.promises.readFile(metadataFile, 'utf8'));
      if (metadata.signature !== job.signature || !metadata.output || metadata.fileName !== `${job.id}.mp4`) throw Object.assign(new Error('Cached UHD metadata did not match its request.'), { code: 'CACHE_METADATA_INVALID' });
      const stat = await fs.promises.stat(file), output = metadata.output;
      const metadataValid = stat.isFile() && stat.size === output.size && output.mime === 'video/mp4' && output.codec === PLAN.codec && output.profile === PLAN.profile && output.bitDepth === PLAN.bitDepth && output.width === PLAN.width && output.height === PLAN.height && output.durationSeconds === PLAN.durationSeconds && output.frameRate === PLAN.frameRate;
      if (!metadataValid) throw Object.assign(new Error('Cached UHD metadata did not match its media file.'), { code: 'CACHE_METADATA_INVALID' });
      await this.verifyOutput(job, file);
      if (job.cancelRequested) return null;
      job.finalPath = file;
      await fs.promises.utimes(file, new Date(), new Date()).catch(() => {});
      job.cacheValidationMs = Date.now() - validationStartedAt;
      return { mime: 'video/mp4', codec: PLAN.codec, profile: PLAN.profile, bitDepth: PLAN.bitDepth, width: PLAN.width, height: PLAN.height, durationSeconds: PLAN.durationSeconds, frameRate: PLAN.frameRate, size: stat.size, url: this.outputUrl(job.id) };
    } catch (error) {
      if (job.cancelRequested || error.code === 'CANCELED') return null;
      if (error.code === 'ENOENT') return null;
      await Promise.allSettled([fs.promises.rm(file, { force: true }), fs.promises.rm(metadataFile, { force: true })]);
      this.log('image_video_cache_invalid', { imageVideoId: job.id, code: error.code || 'CACHE_INVALID', validationMs: Date.now() - validationStartedAt, error });
      return null;
    }
  }

  async admit(job) {
    const estimate = 32 * 1024 * 1024;
    const disk = await fs.promises.statfs(this.outputRoot), available = Number(disk.bavail) * Number(disk.bsize);
    const sourceEstimate = job.resolved && job.resolved.remote ? Math.min(this.maxSourceBytes, Number(job.resolved.size) || this.maxSourceBytes) : 0;
    if (available < estimate + sourceEstimate + this.minFreeBytes) throw Object.assign(new Error('Insufficient storage'), { code: 'INSUFFICIENT_STORAGE', retryable: false });
    const entries = await this.cacheEntries();
    let used = entries.reduce((sum, entry) => sum + entry.size, 0);
    for (const entry of entries.sort((a, b) => a.mtimeMs - b.mtimeMs)) {
      if (used + estimate <= this.maxCacheBytes) break;
      const id = path.basename(entry.file, '.mp4');
      if (this.pins.has(id) || this.jobs.get(id) && !TERMINAL.has(this.jobs.get(id).state)) continue;
      await fs.promises.rm(entry.file, { force: true });
      await fs.promises.rm(entry.meta, { force: true });
      used -= entry.size;
      const evicted = this.jobs.get(id);
      if (evicted && evicted.state === 'ready') { evicted.state = 'failed'; evicted.phase = 'Cached UHD frame expired'; delete evicted.output; evicted.error = { code: 'CACHE_EVICTED', message: 'The cached UHD frame was evicted.', retryable: true }; }
      this.log('image_video_cache_evicted', { imageVideoId: id, bytes: entry.size });
    }
    if (used + estimate > this.maxCacheBytes) throw Object.assign(new Error('Cache capacity exhausted'), { code: 'CACHE_CAPACITY', httpStatus: 503, retryable: true });
  }

  async cacheEntries() {
    const names = await fs.promises.readdir(this.outputRoot).catch(() => []), entries = [];
    for (const name of names.filter(name => /^photo-[a-f0-9]{24}\.mp4$/.test(name))) {
      const file = path.join(this.outputRoot, name);
      try { const stat = await fs.promises.stat(file); entries.push({ file, meta: path.join(this.outputRoot, `${path.basename(name, '.mp4')}.json`), size: stat.size, mtimeMs: stat.mtimeMs }); } catch {}
    }
    return entries;
  }

  async sweep() {
    const now = Date.now(), names = await fs.promises.readdir(this.outputRoot).catch(() => []); let removed = 0;
    for (const name of names) {
      const file = path.join(this.outputRoot, name), partial = name.includes('.partial-');
      if (!partial && !ID_PATTERN.test(path.basename(name, path.extname(name)))) continue;
      let stat; try { stat = await fs.promises.stat(file); } catch { continue; }
      const missingSidecar = name.endsWith('.mp4') && !fs.existsSync(path.join(this.outputRoot, `${path.basename(name, '.mp4')}.json`));
      const missingMedia = name.endsWith('.json') && !fs.existsSync(path.join(this.outputRoot, `${path.basename(name, '.json')}.mp4`));
      if ((partial && now - stat.mtimeMs > 60 * 60 * 1000) || ((missingSidecar || missingMedia) && now - stat.mtimeMs > 7 * 24 * 60 * 60 * 1000)) { await fs.promises.rm(file, { force: true }); removed++; }
    }
    if (removed) this.log('image_video_orphans_swept', { removed });
  }

  preparedFile(id) {
    const job = this.jobs.get(String(id));
    return job && job.state === 'ready' && job.finalPath ? { file: job.finalPath, output: job.output } : null;
  }

  pin(id) {
    const key = String(id); this.pins.set(key, (this.pins.get(key) || 0) + 1); let released = false;
    return () => { if (released) return; released = true; const next = (this.pins.get(key) || 0) - 1; if (next > 0) this.pins.set(key, next); else this.pins.delete(key); };
  }

  cancel(id) {
    const job = this.jobs.get(String(id));
    if (!job || TERMINAL.has(job.state)) return job ? this.snapshot(job) : null;
    job.cancelRequested = true;
    const index = this.queue.indexOf(job);
    if (index >= 0) this.queue.splice(index, 1);
    const stage = job.downloadController ? 'source_download' : job.child ? (job.phase === 'Verifying UHD frame' ? 'output_verification' : 'encoding') : index >= 0 ? 'queued' : 'resolving';
    job.state = 'canceled'; job.phase = job.child ? 'Canceling UHD preparation' : 'Canceled'; job.progress = 0;
    if (job.child) {
      const child = job.child; child.kill('SIGTERM');
      const timer = setTimeout(() => { if (job.child === child && child.exitCode == null) child.kill('SIGKILL'); }, 3000); if (timer.unref) timer.unref();
    } else if (job.downloadController) job.downloadController.abort();
    this.log('image_video_cancel_requested', { imageVideoId: job.id, active: !!job.child, queued: index >= 0 });
    this.recordCanceled(job, stage, { activeCleanup: !!(job.child || job.downloadController), queued: index >= 0 });
    return this.snapshot(job);
  }

  trimJobs() {
    if (this.jobs.size < 256) return;
    for (const [id, job] of this.jobs) { if (TERMINAL.has(job.state) && !this.pins.has(id)) this.jobs.delete(id); if (this.jobs.size < 192) break; }
  }

  async shutdown() {
    this.closing = true;
    this.queue.length = 0;
    for (const job of this.jobs.values()) {
      if (TERMINAL.has(job.state)) continue;
      job.cancelRequested = true; job.state = 'canceled'; job.phase = 'Canceled for shutdown'; job.progress = 0;
      this.recordCanceled(job, 'shutdown', { activeCleanup: !!(job.child || job.downloadController) });
      if (job.downloadController) job.downloadController.abort();
      if (job.child) {
        const child=job.child;try { child.kill('SIGTERM'); } catch {}
        const timer=setTimeout(()=>{try{if(child.exitCode==null)child.kill('SIGKILL');}catch{}},3000);if(timer.unref)timer.unref();
      }
    }
    await Promise.allSettled(Array.from(this.running));
    this.log('image_video_shutdown_complete', { jobs: this.jobs.size });
  }
}

module.exports = { ImageVideoPreparationManager, PLAN, KEY_PATTERN, ID_PATTERN, MAX_OUTPUT_BYTES, jobId, requestJobId, ffmpegArguments };
