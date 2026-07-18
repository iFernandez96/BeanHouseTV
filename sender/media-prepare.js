'use strict';

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { brandEnv } = require('./env');
const { normalizeAudioPreset, audioFilterChain } = require('./audio-presets');

const TERMINAL = new Set(['ready', 'failed', 'canceled']);
const KEY_PATTERN = /^[A-Za-z0-9._:-]{8,128}$/;

function integer(value, fallback, min, max) {
  const number = Number(value);
  return Number.isInteger(number) && number >= min && number <= max ? number : fallback;
}

function finite(value) {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : null;
}

function stableId(key) {
  return `prep-${crypto.createHash('sha256').update(key).digest('hex').slice(0, 24)}`;
}

function extensionFor(plan) {
  if (plan.container === 'webm') return '.webm';
  if (plan.container === 'matroska') return '.mkv';
  return '.mp4';
}

function sanitizeName(name) {
  const base = path.basename(String(name || 'video')).replace(/[\x00-\x1f<>:"/\\|?*]+/g, '_').trim();
  return base.slice(0, 160) || 'video';
}

function selectPlan(compatibility, audioPreset) {
  const media = compatibility.media || {};
  const video = media.video && media.video[0] || {};
  const audio = media.audio || [];
  // No audio stream means there is nothing to filter: the preset degrades to
  // a no-op instead of handing ffmpeg an unconnectable -af graph.
  const preset = audio.length ? audioPreset || null : null;
  // A preset must never ride along silently on an audio-copy leg: it always
  // forces the filtered stereo re-encode, in the container's direct codec.
  const presetAudio = container => preset ? { audioCodec: container === 'webm' ? 'libopus' : 'aac', audioPreset: preset, audioFilter: audioFilterChain(preset, audio[0]) } : null;
  const reason = compatibility.reasons && compatibility.reasons.find(item => item.severity === 'error');
  if (compatibility.decision === 'direct_play') {
    if (!preset) return { action: 'direct_play', container: media.container && media.container.name || null, reason: 'Already matches the TV profile.' };
    // Otherwise direct-playable: audio-only re-encode, video stream copied.
    const sourceContainer = media.container && media.container.name;
    const container = sourceContainer === 'webm' ? 'webm' : sourceContainer === 'matroska' ? 'matroska' : 'mp4';
    return { action: 'remux', container, reason: `The "${preset}" audio preset requires re-encoding the audio track.`, videoCodec: 'copy', ...presetAudio(container) };
  }
  if (compatibility.decision === 'unsupported') {
    const error = new Error(compatibility.summary || 'The input does not contain playable video.');
    error.code = 'UNSUPPORTED_MEDIA';
    error.retryable = false;
    throw error;
  }
  if (compatibility.decision === 'remux_needed') {
    const webm = video.codec === 'vp8' || video.codec === 'vp9';
    // Opus/Vorbis are already direct in a webm container; only re-encode
    // audio the TV cannot play (video-pipeline #7).
    const webmAudioDirect = audio.length > 0 && audio.every(item => item.codec === 'opus' || item.codec === 'vorbis');
    const container = webm ? 'webm' : 'matroska';
    return {
      action: 'remux', container,
      reason: reason && reason.message || compatibility.summary,
      videoCodec: 'copy', audioCodec: webm ? (webmAudioDirect ? 'copy' : 'libopus') : 'copy',
      ...(presetAudio(container) || {})
    };
  }
  const height = finite(video.height) || 1080;
  // H.264's TV profile is 8-bit only.  When conversion is unavoidable, keep
  // 9/10-bit or HDR sources on a 10-bit path instead of silently quantizing
  // them to yuv420p.  The physical Q7F has been verified with HEVC Main10 and
  // HDR10; inputs above 10-bit are intentionally capped to that verified
  // output rather than being described as losslessly preserved.
  const tenBitOutput = (finite(video.bitDepth) || 0) >= 9 || video.hdr === 'hdr10_pq' || video.hdr === 'hlg';
  // conversion_needed is frequently video-only; when the classifier proved
  // every audio stream direct-playable AND the codecs are safe to carry in
  // mp4, copy them instead of downmixing 5.1 to stereo AAC. The prepared
  // output still passes the direct-play verification gate before publish.
  const mp4CopySafe = new Set(['aac', 'ac3', 'eac3', 'mp2', 'mp3']);
  const audioDirect = !preset && compatibility.requirements && compatibility.requirements.audioConversion === false && audio.length > 0 && audio.every(item => mp4CopySafe.has(item.codec));
  return {
    action: 'transcode', container: 'mp4', reason: reason && reason.message || compatibility.summary,
    videoCodec: tenBitOutput ? 'libx265' : 'libx264', outputBitDepth: tenBitOutput ? 10 : 8,
    sourceBitDepth: finite(video.bitDepth), audioCodec: audioDirect ? 'copy' : 'aac', maxHeight: Math.min(2160, height),
    maxFrameRate: Math.min(60, finite(video.frameRate) || 60),
    ...(presetAudio('mp4') || {})
  };
}

function textSubtitleMaps(media) {
  const direct = new Set(['subrip', 'srt', 'ass', 'ssa', 'webvtt', 'mov_text', 'text']);
  return (media.subtitles || []).filter(item => direct.has(item.codec)).map(item => String(item.index));
}

function ffmpegArguments(plan, compatibility, input, output) {
  // A1a: on a remote (http) input, arm ffmpeg's protocol read timeout so a
  // silent/half-open socket (phone left Wi-Fi mid-transcode) aborts the read
  // instead of blocking forever. -rw_timeout is an IO AVOption and MUST precede
  // -i; placed after -i it is parsed as an output option and silently no-ops.
  // Mirrors the placement in image-video-prepare.js.
  const remote = /^https?:\/\//i.test(String(input));
  const args = ['-hide_banner', '-nostdin', '-y', ...(remote ? ['-rw_timeout', '15000000'] : []), '-i', input, '-map', '0:v:0', '-map', '0:a?'];
  const subtitleIndexes = textSubtitleMaps(compatibility.media || {});
  for (const index of subtitleIndexes) args.push('-map', `0:${index}`);
  args.push('-map_metadata', '0');
  if (plan.action === 'remux') {
    args.push('-c:v', 'copy');
    if (plan.audioFilter) args.push('-af', plan.audioFilter);
    args.push('-c:a', plan.audioCodec);
    if (plan.audioCodec === 'libopus') args.push('-b:a', '256k');
    if (plan.audioCodec === 'aac') args.push('-b:a', '320k', '-ar', '48000');
    if (plan.audioFilter) args.push('-ac', '2');
    if (subtitleIndexes.length) args.push('-c:s', plan.container === 'webm' ? 'webvtt' : plan.container === 'mp4' ? 'mov_text' : 'copy');
    if (plan.container === 'mp4') args.push('-movflags', '+faststart');
  } else {
    const video = compatibility.media && compatibility.media.video && compatibility.media.video[0] || {};
    const maxHeight = finite(plan.maxHeight) || 1080;
    const maxWidth = maxHeight > 1080 ? 3840 : 1920;
    const filters = [`scale=w='min(${maxWidth},iw)':h='min(${maxHeight},ih)':force_original_aspect_ratio=decrease:force_divisible_by=2`];
    if (finite(video.frameRate) > 60) filters.push('fps=60');
    if (plan.videoCodec === 'libx265' || plan.outputBitDepth === 10) {
      const uhd = maxHeight > 1080;
      // Keep the VBV consistent with the declared level. A 60 Mbps VBV on a
      // small/FHD file makes x265 raise the signalled level to 5.0, which then
      // correctly fails our own FHD direct-play verifier.
      // B1a: 'veryfast' over 'medium' cuts software-encode wall-clock several-
      // fold. Under the fixed VBV cap (maxrate/bufsize below) the tradeoff is
      // coding efficiency (a little quality at the cap), not output size; codec/
      // profile/level are unchanged so the direct-play verifier still passes.
      args.push('-c:v', 'libx265', '-preset', 'veryfast', '-crf', '20', '-profile:v', 'main10', '-level:v', uhd ? '5.1' : '4.1', '-pix_fmt', 'yuv420p10le', '-vf', filters.join(','), '-maxrate', uhd ? '60M' : '20M', '-bufsize', uhd ? '120M' : '40M', '-tag:v', 'hvc1');
      // Keep the signalling needed for the TV to select its HDR path.  These
      // fields are normalized ffprobe values, passed as individual argv
      // entries (never through a shell).  Unknown values are omitted so an
      // exotic input cannot make an otherwise valid preparation fail.
      const accepted = /^[a-z0-9][a-z0-9._-]{0,31}$/i;
      if (accepted.test(String(video.colorPrimaries || ''))) args.push('-color_primaries', video.colorPrimaries);
      if (accepted.test(String(video.colorTransfer || ''))) args.push('-color_trc', video.colorTransfer);
      if (accepted.test(String(video.colorSpace || ''))) args.push('-colorspace', video.colorSpace);
    } else {
      args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-profile:v', 'high', '-level:v', maxHeight > 1080 ? '5.1' : '4.2', '-pix_fmt', 'yuv420p', '-vf', filters.join(','), '-maxrate', '55M', '-bufsize', '110M');
    }
    if (plan.audioCodec === 'copy') args.push('-c:a', 'copy');
    else {
      if (plan.audioFilter) args.push('-af', plan.audioFilter);
      args.push('-c:a', 'aac', '-b:a', '320k', '-ar', '48000', '-ac', '2');
    }
    if (subtitleIndexes.length) args.push('-c:s', 'mov_text');
    args.push('-movflags', '+faststart');
  }
  // '--' terminates option parsing so the positional output path can never be
  // read as an option (security M1: argument-injection guard; the input rides
  // '-i' and is therefore consumed as an option argument, never positional).
  args.push('-progress', 'pipe:1', '-nostats', '--', output);
  return args;
}

async function atomicJson(file, value) {
  const temporary = `${file}.partial-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
  await fs.promises.mkdir(path.dirname(file),{recursive:true});
  const descriptor=await fs.promises.open(temporary,'wx',0o600);
  try{await descriptor.writeFile(JSON.stringify(value));await descriptor.sync();}finally{await descriptor.close();}
  try{await fs.promises.rename(temporary,file);const directory=await fs.promises.open(path.dirname(file),'r');try{await directory.sync();}finally{await directory.close();}}catch(error){await fs.promises.rm(temporary,{force:true}).catch(()=>{});throw error;}
}

function resolveExecutable(candidates) {
  for (const candidate of candidates) {
    try { fs.accessSync(candidate, fs.constants.X_OK); return candidate; } catch {}
  }
  return null;
}

// Run transcodes at reduced CPU (and IO, when ionice exists) priority so a
// background prepare cannot starve live /media streaming to the TV
// (sender-protocol 4.2). nice/ionice exec the target, so job.child signals
// (SIGTERM/SIGKILL cancel paths) still reach ffmpeg directly. When neither
// wrapper exists, cap ffmpeg to cores-1 threads instead.
function lowPriorityCommand(command, args, { nicePath, ionicePath, cpuCount } = {}) {
  if (!nicePath && !ionicePath) {
    const threads = Math.max(1, (cpuCount || os.cpus().length) - 1);
    const output = args[args.length - 1];
    return { command, args: [...args.slice(0, -1), '-threads', String(threads), output] };
  }
  if (nicePath) { args = ['-n', '10', command, ...args]; command = nicePath; }
  if (ionicePath) { args = ['-c', '2', '-n', '7', command, ...args]; command = ionicePath; }
  return { command, args };
}

async function sha256(file) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(file);
    stream.on('data', chunk => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

class PreparationManager {
  constructor(options) {
    this.outputRoot = path.resolve(options.outputRoot);
    this.ffmpegPath = options.ffmpegPath || 'ffmpeg';
    this.concurrency = integer(options.concurrency, 1, 1, 8);
    this.queueLimit = integer(options.queueLimit, 8, 0, 128);
    this.minFreeBytes = integer(options.minFreeBytes, 2 * 1024 * 1024 * 1024, 0, Number.MAX_SAFE_INTEGER);
    this.maxCacheBytes = integer(options.maxCacheBytes, 100 * 1024 * 1024 * 1024, 1024 * 1024, Number.MAX_SAFE_INTEGER);
    // A1a: hard wall-clock ceiling so a hung ffmpeg (e.g. a phone that walks
    // out of Wi-Fi mid-transcode reading a remote http input) cannot hold the
    // only concurrency slot forever. Generous default (6h) so a legitimate long
    // 4K transcode is never killed; the ceiling is the backstop, the -rw_timeout
    // on remote inputs (see ffmpegArguments) is the fast path for a dead socket.
    this.maxRuntimeMs = integer(options.maxRuntimeMs, 6 * 60 * 60 * 1000, 60 * 1000, Number.MAX_SAFE_INTEGER);
    this.resolveInput = options.resolveInput;
    this.probe = options.probe;
    this.classify = options.classify;
    this.directOutput = options.directOutput;
    this.preparedOutput = options.preparedOutput;
    this.log = typeof options.log === 'function' ? options.log : () => {};
    this.onUpdate = typeof options.onUpdate === 'function' ? options.onUpdate : null;
    this.lowPriority = options.lowPriority !== false && brandEnv('FFMPEG_NICE') !== '0';
    this.nicePath = this.lowPriority ? resolveExecutable(['/usr/bin/nice', '/bin/nice']) : null;
    this.ionicePath = this.lowPriority ? resolveExecutable(['/usr/bin/ionice', '/bin/ionice']) : null;
    this.pushThrottleMs = integer(options.pushThrottleMs, 2000, 100, 30000);
    this.remoteProbeAttempts = integer(options.remoteProbeAttempts, 2, 1, 4);
    this.remoteProbeRetryDelayMs = integer(options.remoteProbeRetryDelayMs, 600, 0, 5000);
    this.jobs = new Map();
    this.byKey = new Map();
    // F2: refcount of in-flight /prepared/:id streams keyed by job id, so
    // eviction never rm()s a file the TV is currently seeking through.
    this.pins = new Map();
    this.queue = [];
    this.active = 0;
    this.running = new Set();
    this.closing = false;
    this.restoring = true;
    this.stateFile = path.join(this.outputRoot, '.preparation-jobs.json');
    this.statePrevious = this.stateFile+'.previous';
    this.persistTimer = null;
    this.persistChain = Promise.resolve();
    this.shutdownPromise = null;
    fs.mkdirSync(this.outputRoot, { recursive: true });
    this.ready = this.restore().catch(error => {
      this.log('prepare_restore_failed', { message: error.message });
    }).then(() => this.sweepOrphans().catch(error => this.log('prepare_sweep_failed', { message: error.message }))).finally(() => {
      this.restoring = false;
      this.drain();
    });
  }

  persistentJob(job) {
    return {
      schemaVersion: 1, id: job.id, key: job.key, state: job.state, phase: job.phase,
      progress: finite(job.progress) || 0, createdAt: job.createdAt, updatedAt: job.updatedAt,
      etaSeconds: finite(job.etaSeconds), input: job.input, request: job.request,
      requestFingerprint: job.requestFingerprint, signature: job.signature, plan: job.plan,
      output: job.output, error: job.error, httpStatus: job.httpStatus
    };
  }

  persist() {
    if (this.persistTimer) { clearTimeout(this.persistTimer); this.persistTimer = null; }
    this.persistChain = this.persistChain.catch(() => {}).then(() => {
      this.trimJobs(); // A2: keep in-memory jobs bounded to the same set persist writes
      const jobs = Array.from(this.jobs.values()).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))).slice(0, 256).map(job => this.persistentJob(job));
      return this.backupRegistry().then(()=>atomicJson(this.stateFile, { schemaVersion: 1, updatedAt: new Date().toISOString(), jobs }));
    }).catch(error => { this.log('prepare_persist_failed', { message: error.message }); });
    return this.persistChain;
  }

  async readRegistry(file) {
    const registry=JSON.parse(await fs.promises.readFile(file,'utf8'));
    if(!registry||registry.schemaVersion!==1||!Array.isArray(registry.jobs))throw new Error('Unsupported preparation registry schema');
    return registry;
  }

  async backupRegistry() {
    try{const current=await this.readRegistry(this.stateFile);await atomicJson(this.statePrevious,current);}catch(error){if(error.code!=='ENOENT')this.log('prepare_registry_backup_skipped',{message:error.message});}
  }

  async quarantineRegistry(file) {
    try{await fs.promises.access(file);}catch{return null;}
    const target=`${file}.corrupt-${new Date().toISOString().replace(/[:.]/g,'-')}`;await fs.promises.rename(file,target);return target;
  }

  schedulePersist() {
    if (this.persistTimer) return;
    this.persistTimer = setTimeout(() => { this.persistTimer = null; this.persist(); }, 100);
    if (this.persistTimer.unref) this.persistTimer.unref();
  }

  restoredJob(value) {
    if (!value || value.schemaVersion !== 1 || !KEY_PATTERN.test(String(value.key || '')) || String(value.id || '') !== stableId(String(value.key))) return null;
    if (!value.request || typeof value.request !== 'object' || !/^[a-f0-9]{64}$/.test(String(value.requestFingerprint || ''))) return null;
    const state = String(value.state || 'failed');
    return {
      id: value.id, key: value.key, state, phase: String(value.phase || 'Recovering preparation'),
      progress: finite(value.progress) || 0, createdAt: value.createdAt || new Date().toISOString(), updatedAt: value.updatedAt || new Date().toISOString(),
      etaSeconds: finite(value.etaSeconds), input: value.input || {}, request: value.request,
      requestFingerprint: value.requestFingerprint, signature: value.signature, plan: value.plan,
      output: value.output, error: value.error, httpStatus: value.httpStatus,
      cancelRequested: false, shutdownRequested: false, child: null
    };
  }

  // Startup hygiene (sender-protocol 4.3): crash-looped partials and prep-*
  // outputs whose job fell off the 256-entry registry otherwise leak until
  // admission pressure happens to evict them (partials never matched the
  // eviction pattern at all).
  async sweepOrphans() {
    const now = Date.now(), partialMaxAgeMs = 60 * 60 * 1000, orphanMaxAgeMs = 7 * 24 * 60 * 60 * 1000;
    const names = await fs.promises.readdir(this.outputRoot).catch(() => []);
    let removed = 0;
    for (const name of names) {
      const isPartial = name.includes('.partial-');
      if (!isPartial && name.startsWith('.preparation-jobs.json')) continue;
      const file = path.join(this.outputRoot, name);
      let stat; try { stat = await fs.promises.stat(file); } catch { continue; }
      if (!stat.isFile()) continue;
      const prepMatch = /^(prep-[a-f0-9]{24})\./.exec(name);
      if (isPartial) {
        if (now - stat.mtimeMs > partialMaxAgeMs) { await fs.promises.rm(file, { force: true }).catch(() => {}); removed++; }
      } else if (prepMatch && !this.jobs.has(prepMatch[1]) && now - stat.mtimeMs > orphanMaxAgeMs) {
        await fs.promises.rm(file, { force: true }).catch(() => {}); removed++;
      }
    }
    if (removed) this.log('prepare_orphans_swept', { removed });
  }

  async removeInterruptedPartials(id) {
    const names = await fs.promises.readdir(this.outputRoot).catch(() => []);
    await Promise.all(names.filter(name => name.startsWith(`${id}.partial-`)).map(name => fs.promises.rm(path.join(this.outputRoot, name), { force: true }).catch(() => {})));
  }

  async recover(job) {
    await this.removeInterruptedPartials(job.id);
    if (job.state === 'ready' && job.output && !job.output.directPlay && job.signature) {
      const cached = await this.readCache(job);
      if (cached) {
        this.touch(job, { state: 'ready', phase: 'Ready after restart', progress: 100, output: cached, error: undefined, etaSeconds: null });
        this.log('prepare_restored_ready', { preparationId: job.id, size: cached.size });
        return;
      }
      this.log('prepare_restore_cache_miss', { preparationId: job.id });
    }
    if (TERMINAL.has(job.state) && job.state !== 'ready') return;
    const previousState = job.state;
    this.touch(job, { state: 'probing', phase: 'Recovering after service restart', progress: Math.min(2, finite(job.progress) || 0), error: undefined, etaSeconds: null });
    this.log('prepare_requeued_after_restart', { preparationId: job.id, previousState });
    await this.initialize(job);
  }

  async restore() {
    let registry,primaryError=null,primaryMissing=false;
    try { registry=await this.readRegistry(this.stateFile); }
    catch(error){if(error.code==='ENOENT')primaryMissing=true;else primaryError=error;}
    if(primaryError||(primaryMissing&&fs.existsSync(this.statePrevious))){
      try{registry=await this.readRegistry(this.statePrevious);const quarantined=await this.quarantineRegistry(this.stateFile);await atomicJson(this.stateFile,registry);this.log('prepare_registry_recovered',{quarantined,backup:this.statePrevious,reason:primaryError?primaryError.message:'primary missing'});}
      catch(backupError){const quarantined=await this.quarantineRegistry(this.stateFile),backupQuarantined=await this.quarantineRegistry(this.statePrevious);this.log('prepare_registry_invalid',{message:primaryError&&primaryError.message||'Primary registry missing',backupMessage:backupError.message,quarantined,backupQuarantined});return;}
    }
    if(!registry)return;
    const recoverable = [];
    for (const value of registry.jobs.slice(0, 256)) {
      const job = this.restoredJob(value);
      if (!job || this.jobs.has(job.id) || this.byKey.has(job.key)) continue;
      this.jobs.set(job.id, job); this.byKey.set(job.key, job.id); recoverable.push(job);
    }
    for (const job of recoverable) await this.recover(job);
    await this.persist();
    this.log('prepare_registry_restored', { jobs: this.jobs.size, queued: this.queue.length });
  }

  snapshot(job) {
    const value = {
      schemaVersion: 1, id: job.id, preparationKey: job.key, state: job.state, phase: job.phase,
      progress: Number(job.progress.toFixed(1)), createdAt: job.createdAt, updatedAt: job.updatedAt,
      ...(job.etaSeconds == null ? {} : { etaSeconds: Math.max(0, Math.round(job.etaSeconds)) }),
      ...(job.plan ? { plan: job.plan } : {}), input: job.input,
      ...(job.output ? { output: job.output } : {}), ...(job.error ? { error: job.error } : {})
    };
    return value;
  }

  get(id) {
    const job = this.jobs.get(String(id));
    return job ? this.snapshot(job) : null;
  }

  httpStatusFor(id) {
    const job = this.jobs.get(String(id));
    return job && job.httpStatus || null;
  }

  async submit(request, { awaitProbe = true } = {}) {
    await this.ready;
    if (this.closing) throw Object.assign(new Error('Preparation service is shutting down.'), { code: 'SERVICE_SHUTTING_DOWN', httpStatus: 503, retryable: true });
    const clientKey = String(request.preparationKey || '');
    if (!KEY_PATTERN.test(clientKey)) throw Object.assign(new Error('preparationKey must be 8-128 URL-safe characters.'), { code: 'INVALID_PREPARATION_KEY', httpStatus: 400 });
    const audioPreset = normalizeAudioPreset(request.audioPreset);
    // The preset participates in job/cache identity: same input with a
    // different preset is a different prepared artifact. No preset (or 'off')
    // keeps the historical key, so pre-preset caches stay valid.
    const key = audioPreset ? `${clientKey}:ap-${audioPreset}` : clientKey;
    if (!KEY_PATTERN.test(key)) throw Object.assign(new Error('preparationKey is too long to combine with an audio preset.'), { code: 'INVALID_PREPARATION_KEY', httpStatus: 400 });
    const requestFingerprint = crypto.createHash('sha256').update(JSON.stringify({ source: request.source, path: request.path || '', url: request.inputUrl || request.url || '', name: request.name || '', size: finite(request.size), modified: finite(request.modified), sha256: request.sha256 || '', ...(audioPreset ? { audioPreset } : {}) })).digest('hex');
    const existingId = this.byKey.get(key);
    if (existingId) {
      const existing = this.jobs.get(existingId);
      if (existing && existing.requestFingerprint !== requestFingerprint) throw Object.assign(new Error('preparationKey is already associated with a different input.'), { code: 'PREPARATION_KEY_CONFLICT', httpStatus: 409, retryable: false });
      if (existing && !(request.retry && ['failed', 'canceled'].includes(existing.state))) return { job: this.snapshot(existing), reused: true };
      if (existing && !TERMINAL.has(existing.state)) return { job: this.snapshot(existing), reused: true };
      if (existing) this.jobs.delete(existing.id);
    }
    const pending = Array.from(this.jobs.values()).filter(item => !TERMINAL.has(item.state)).length;
    if (pending >= this.concurrency + this.queueLimit) {
      throw Object.assign(new Error('Preparation queue is full.'), { code: 'PREPARE_OVERLOAD', httpStatus: 503, retryable: true });
    }
    const now = new Date().toISOString();
    const id = stableId(key);
    const job = {
      id, key, state: 'probing', phase: 'Inspecting media', progress: 1, createdAt: now, updatedAt: now,
      input: { source: request.source == null ? undefined : String(request.source), path: request.path || undefined, name: sanitizeName(request.name || request.path || 'video'), size: finite(request.size) || undefined, modified: finite(request.modified) || undefined },
      request: { source: request.source, path: request.path, inputUrl: request.inputUrl, name: request.name, size: finite(request.size), modified: finite(request.modified), sha256: request.sha256, hashUrl: request.hashUrl, ...(audioPreset ? { audioPreset } : {}) },
      requestFingerprint,
      cancelRequested: false, shutdownRequested: false, child: null
    };
    this.jobs.set(id, job); this.byKey.set(key, id);
    this.log('prepare_created', { preparationId: id, inputKind: request.inputUrl ? 'url' : 'catalog', size: job.input.size, ...(audioPreset ? { audioPreset } : {}) });
    job.initialized = this.initialize(job);
    if (awaitProbe) {
      await job.initialized;
    } else {
      // Return as soon as the input is resolved (or resolution failed) so the
      // HTTP submit path answers 202 quickly instead of holding the request
      // for the full probe; status arrives via WS push or GET polling.
      await new Promise(resolve => { job.notifyResolved = () => { job.notifyResolved = null; resolve(); }; });
    }
    await this.persist();
    return { job: this.snapshot(job), reused: false };
  }

  touch(job, changes) {
    const previousState = job.state;
    Object.assign(job, changes, { updatedAt: new Date().toISOString() });
    this.schedulePersist();
    if (this.onUpdate) {
      // Push state changes immediately; throttle progress-only updates so a
      // ~1 Hz ffmpeg progress feed becomes at most one push per window.
      const stateChanged = job.state !== previousState;
      const now = Date.now();
      if (stateChanged || !job.lastPushedAt || now - job.lastPushedAt >= this.pushThrottleMs) {
        job.lastPushedAt = now;
        try { this.onUpdate(this.snapshot(job), { stateChanged }); } catch {}
      }
    }
  }

  fail(job, error) {
    if (job.state === 'canceled') return;
    const code = error.code || 'PREPARATION_FAILED';
    const messages={SOURCE_TEMPORARILY_UNAVAILABLE:'The source device stopped responding. Make sure it is awake and connected, then try again.',SOURCE_MEDIA_MISSING:'This video is no longer available on the source device.',SOURCE_ACCESS_DENIED:'The source device did not allow access to this video.',MEDIA_INSPECTION_TIMEOUT:'This video took too long to inspect.',MEDIA_INSPECTION_FAILED:'BeanHouseTV could not inspect this video.',FFMPEG_FAILED:'BeanHouseTV could not finish converting this video.'};
    const publicMessage=error.publicMessage||messages[code]||'BeanHouseTV could not prepare this video. Try again; technical details were saved in diagnostics.';
    this.touch(job, { state: 'failed', phase: code.indexOf('SOURCE_')===0?'Source unavailable':'Preparation failed', etaSeconds: null, httpStatus: error.httpStatus || 422, error: { code, message: publicMessage, retryable: error.retryable !== false } });
    this.log('prepare_failed', { preparationId: job.id, code, stage:error.stage||'preparation', inputKind:job.resolved&&job.resolved.remote?'url':'catalog', retryable:error.retryable!==false, publicMessage, diagnostic:error.diagnostic||{}, error });
  }

  async probeInput(job,resolved) {
    const maxAttempts=resolved.remote?this.remoteProbeAttempts:1;
    for(let attempt=1;attempt<=maxAttempts;attempt+=1){
      try{return await this.probe(resolved.target,job.input.name,resolved.cacheKey);}
      catch(error){
        const willRetry=resolved.remote&&error.retryable===true&&attempt<maxAttempts;
        if(!willRetry)throw error;
        const delayMs=this.remoteProbeRetryDelayMs*attempt;
        this.touch(job,{state:'probing',phase:'Reconnecting to source',progress:1,etaSeconds:Math.max(1,Math.ceil(delayMs/1000))});
        this.log('prepare_probe_retry_scheduled',{preparationId:job.id,code:error.code||'PROBE_FAILED',stage:error.stage||'input_probe',inputKind:'url',attempt,maxAttempts,retryInMs:delayMs,diagnostic:error.diagnostic||{},error});
        await new Promise(resolve=>setTimeout(resolve,delayMs));
        if(job.cancelRequested)throw Object.assign(new Error('Canceled'),{code:'CANCELED',retryable:false});
      }
    }
  }

  async initialize(job) {
    try {
      const resolved = await this.resolveInput(job.request);
      if (job.cancelRequested) throw Object.assign(new Error('Canceled'), { code: 'CANCELED' });
      job.resolved = resolved;
      job.input = { ...job.input, name: sanitizeName(resolved.name || job.input.name), size: resolved.size, modified: resolved.modified };
      job.signature = crypto.createHash('sha256').update(JSON.stringify({ identity: resolved.identity, size: resolved.size, modified: resolved.modified })).digest('hex');
      if (job.notifyResolved) job.notifyResolved();
      const probe = await this.probeInput(job, resolved);
      if (job.cancelRequested) throw Object.assign(new Error('Canceled'), { code: 'CANCELED' });
      job.preparedProbe = probe;
      job.compatibility = this.classify(probe, { fileName: job.input.name });
      // request.audioPreset is persisted in the registry sidecar, so restart
      // recovery rebuilds the same preset-aware plan.
      job.plan = selectPlan(job.compatibility, normalizeAudioPreset(job.request.audioPreset));
      if (job.plan.action === 'direct_play') {
        const output = await this.directOutput(job, resolved, probe);
        this.touch(job, { state: 'ready', phase: 'Ready to play', progress: 100, output: { ...output, directPlay: true }, etaSeconds: null });
        this.log('prepare_direct_ready', { preparationId: job.id, size: output.size });
        return;
      }
      const cached = await this.readCache(job);
      if (cached) {
        this.touch(job, { state: 'ready', phase: 'Ready from cache', progress: 100, output: cached, etaSeconds: null });
        this.log('prepare_cache_hit', { preparationId: job.id, size: cached.size });
        return;
      }
      await this.admit(job);
      if (job.cancelRequested) throw Object.assign(new Error('Canceled'), { code: 'CANCELED' });
      this.touch(job, { state: 'queued', phase: 'Waiting to prepare', progress: 2 });
      this.queue.push(job); this.log('prepare_queued', { preparationId: job.id, action: job.plan.action, queued: this.queue.length, active: this.active });
      this.drain();
    } catch (error) { this.fail(job, error); }
    finally { if (job.notifyResolved) job.notifyResolved(); }
  }

  // A5: serialize admission. Concurrent submits each run initialize()->admit()
  // regardless of the drain concurrency, so two admits could interleave their
  // statfs + cacheEntries + eviction loop and double-evict candidates or race
  // rm(). Chaining makes each admit atomic w.r.t. the filesystem enumeration.
  // The NEXT admit waits on a caught copy so one admit's throw cannot poison the
  // chain, while the caller still sees the real result/error. This narrows the
  // disk/cache TOCTOU; the reservation-based fix for the estimate-overshoot at
  // concurrency > 1 is deferred with that change (default concurrency is 1).
  async admit(job) {
    const run = (this.admitChain || Promise.resolve()).then(() => this._admit(job));
    this.admitChain = run.catch(() => {});
    return run;
  }

  async _admit(job) {
    const estimate = Math.max(64 * 1024 * 1024, Math.ceil((job.input.size || 1024 * 1024 * 1024) * (job.plan.action === 'remux' ? 1.15 : 1.5)));
    job.estimatedBytes = estimate;
    const stats = await fs.promises.statfs(this.outputRoot);
    const available = Number(stats.bavail) * Number(stats.bsize);
    if (available < estimate + this.minFreeBytes) throw Object.assign(new Error('Not enough disk space to prepare this video.'), { code: 'INSUFFICIENT_STORAGE', retryable: false });
    const entries = await this.cacheEntries();
    let used = entries.reduce((sum, item) => sum + item.size, 0);
    for (const entry of entries.sort((a, b) => a.mtimeMs - b.mtimeMs)) {
      if (used + estimate <= this.maxCacheBytes) break;
      if (Array.from(this.jobs.values()).some(item => item.finalPath === entry.file && !TERMINAL.has(item.state))) continue;
      // F2: never evict a file with an open stream — the TV would 404 mid-movie
      // on its next Range/seek request (the file's job is 'ready' hence terminal,
      // so the non-terminal skip above does not cover it).
      if (this.isPinned(entry.file)) continue;
      await fs.promises.rm(entry.file, { force: true });
      await fs.promises.rm(entry.meta, { force: true });
      const evictedJob = Array.from(this.jobs.values()).find(item => item.finalPath === entry.file && item.state === 'ready');
      if (evictedJob) this.touch(evictedJob, { state: 'failed', phase: 'Prepared copy expired', progress: 0, output: undefined, error: { code: 'CACHE_EVICTED', message: 'The cached prepared copy was evicted to free space.', retryable: true } });
      used -= entry.size;
      this.log('prepare_cache_evicted', { bytes: entry.size });
    }
    if (used + estimate > this.maxCacheBytes) throw Object.assign(new Error('Preparation cache capacity is exhausted.'), { code: 'CACHE_CAPACITY', retryable: true });
  }

  async cacheEntries() {
    const names = await fs.promises.readdir(this.outputRoot);
    const result = [];
    for (const name of names.filter(item => /^prep-[a-f0-9]{24}\.(?:mp4|mkv|webm)$/.test(item))) {
      const file = path.join(this.outputRoot, name);
      try { const stat = await fs.promises.stat(file); result.push({ file, meta: path.join(this.outputRoot, `${path.parse(name).name}.json`), size: stat.size, mtimeMs: stat.mtimeMs }); } catch {}
    }
    return result;
  }

  async readCache(job) {
    const metaPath = path.join(this.outputRoot, `${job.id}.json`);
    try {
      const metadata = JSON.parse(await fs.promises.readFile(metaPath, 'utf8'));
      if (metadata.signature !== job.signature) throw Object.assign(new Error('preparationKey is already associated with a different cached input.'), { code: 'PREPARATION_KEY_CONFLICT', httpStatus: 409, retryable: false });
      if (!metadata.output || metadata.compatibility && metadata.compatibility.decision !== 'direct_play') return null;
      const file = path.join(this.outputRoot, metadata.fileName);
      const stat = await fs.promises.stat(file);
      if (!stat.isFile() || stat.size !== metadata.output.size) return null;
      // Fast path: size and mtime match the registry record, so skip the
      // full-file sha256 and the ffprobe+reclassify round trip; the stored
      // probe keeps /api/prepare/:id/probe working (video-pipeline #6).
      if (Number.isFinite(metadata.mtimeMs) && metadata.mtimeMs === stat.mtimeMs && metadata.probe && metadata.compatibility && metadata.compatibility.decision === 'direct_play') {
        job.finalPath = file;
        job.preparedProbe = metadata.probe;
        this.log('prepare_cache_fast_reuse', { preparationId: job.id, size: stat.size });
        return this.preparedOutput(job, file, metadata.output);
      }
      if (metadata.output.sha256) {
        const digest = await sha256(file);
        if (digest !== metadata.output.sha256) {
          this.log('prepare_cache_invalid', { preparationId: job.id, reason: 'sha256_mismatch', size: stat.size });
          return null;
        }
      }
      job.finalPath = file;
      job.preparedProbe = await this.probe(file, metadata.output.name || path.basename(file));
      const verified = this.classify(job.preparedProbe, { fileName: metadata.output.name || file });
      if (verified.decision !== 'direct_play') return null;
      return this.preparedOutput(job, file, metadata.output);
    } catch { return null; }
  }

  drain() {
    if (this.closing || this.restoring) return;
    while (this.active < this.concurrency && this.queue.length) {
      const job = this.queue.shift();
      if (job.cancelRequested) {
        // A cancel that raced job initialization can leave the job re-marked
        // 'queued'; settle it here instead of dropping it silently.
        if (job.state !== 'canceled') { this.touch(job, { state: 'canceled', phase: 'Canceled', etaSeconds: null, error: undefined }); this.log('prepare_canceled', { preparationId: job.id, queued: true }); }
        continue;
      }
      this.active += 1;
      const running = this.run(job).catch(error => this.fail(job, error)).finally(() => { this.active -= 1; this.running.delete(running); this.drain(); });
      this.running.add(running);
    }
  }

  async run(job) {
    const extension = extensionFor(job.plan);
    const finalPath = path.join(this.outputRoot, `${job.id}${extension}`);
    const temporary = path.join(this.outputRoot, `${job.id}.partial-${crypto.randomBytes(5).toString('hex')}${extension}`);
    job.finalPath = finalPath; job.temporary = temporary;
    job.runStartedAt = Date.now();
    this.touch(job, { state: job.plan.action === 'remux' ? 'remuxing' : 'transcoding', phase: job.plan.action === 'remux' ? 'Repackaging streams' : 'Converting video', progress: 3, error: null });
    this.log('prepare_started', { preparationId: job.id, action: job.plan.action, active: this.active, queued: this.queue.length, estimatedBytes: job.estimatedBytes });
    try {
      await this.runFfmpeg(job, temporary);
      if (job.cancelRequested) throw Object.assign(new Error('Canceled'), { code: 'CANCELED' });
      this.touch(job, { state: 'verifying', phase: 'Verifying prepared video', progress: 96, etaSeconds: null });
      const probe = await this.probe(temporary, path.basename(finalPath));
      job.preparedProbe = probe;
      const compatibility = this.classify(probe, { fileName: finalPath });
      if (compatibility.decision !== 'direct_play') throw Object.assign(new Error(`Prepared output failed the direct-play gate: ${compatibility.summary}`), { code: 'OUTPUT_NOT_DIRECT_PLAY', retryable: false });
      const stat = await fs.promises.stat(temporary);
      const digest = await sha256(temporary);
      await fs.promises.rename(temporary, finalPath);
      const baseOutput = { name: `${path.parse(job.input.name).name}.tv${extension}`, size: stat.size, sha256: digest, directPlay: false };
      const output = this.preparedOutput(job, finalPath, baseOutput);
      // mtimeMs + probe are persisted so cache reuse can skip the full-file
      // re-hash and re-probe when the output is provably untouched
      // (video-pipeline #6). rename() preserves the temporary's mtime.
      await atomicJson(path.join(this.outputRoot, `${job.id}.json`), { schemaVersion: 1, signature: job.signature, fileName: path.basename(finalPath), compatibility, output: baseOutput, mtimeMs: stat.mtimeMs, probe, createdAt: new Date().toISOString() });
      this.touch(job, { state: 'ready', phase: 'Ready for TV', progress: 100, output, etaSeconds: null });
      this.log('prepare_ready', { preparationId: job.id, action: job.plan.action, size: stat.size, sha256: digest });
    } catch (error) {
      await fs.promises.rm(temporary, { force: true }).catch(() => {});
      if (job.shutdownRequested || error.code === 'SHUTDOWN') {
        this.touch(job, { state: 'queued', phase: 'Waiting for service restart', etaSeconds: null, error: undefined });
        this.log('prepare_interrupted_for_shutdown', { preparationId: job.id });
        return;
      }
      if (job.cancelRequested || error.code === 'CANCELED') {
        this.touch(job, { state: 'canceled', phase: 'Canceled', etaSeconds: null, error: undefined });
        this.log('prepare_canceled', { preparationId: job.id });
        return;
      }
      throw error;
    } finally { job.child = null; job.temporary = null; }
  }

  runFfmpeg(job, output) {
    return new Promise((resolve, reject) => {
      const args = ffmpegArguments(job.plan, job.compatibility, job.resolved.target, output);
      const invocation = this.lowPriority ? lowPriorityCommand(this.ffmpegPath, args, { nicePath: this.nicePath, ionicePath: this.ionicePath }) : { command: this.ffmpegPath, args };
      const child = spawn(invocation.command, invocation.args, { stdio: ['ignore', 'pipe', 'pipe'] });
      job.child = child;
      let stdout = '', stderr = '', diskCheckAt = 0;
      // A1a: wall-clock ceiling. If the transcode runs past maxRuntimeMs it is a
      // hang (dead remote socket, pathological input spinning without progress),
      // not legitimate work. SIGTERM then SIGKILL, and flag a non-retryable
      // sentinel so the exit handler reports PREPARE_TIMEOUT instead of a generic
      // retryable FFMPEG_FAILED (which would requeue and re-hit the same wall).
      const ceiling = setTimeout(() => {
        if (job.storageError || job.cancelRequested || job.shutdownRequested) return;
        job.timeoutError = Object.assign(new Error('Preparation exceeded the maximum runtime and was stopped.'), { code: 'PREPARE_TIMEOUT', publicMessage: 'This conversion took too long and was stopped.', retryable: false });
        this.log('prepare_runtime_ceiling', { preparationId: job.id, maxRuntimeMs: this.maxRuntimeMs });
        try { child.kill('SIGTERM'); } catch {}
        setTimeout(() => { try { child.kill('SIGKILL'); } catch {} }, 3000).unref();
      }, this.maxRuntimeMs);
      ceiling.unref();
      child.stdout.on('data', chunk => {
        stdout += String(chunk);
        const lines = stdout.split(/\r?\n/); stdout = lines.pop();
        for (const line of lines) {
          const split = line.indexOf('='); if (split < 1) continue;
          const key = line.slice(0, split), value = line.slice(split + 1);
          if (key === 'out_time_ms' || key === 'out_time_us') {
            const seconds = Number(value) / 1000000;
            const duration = finite(job.compatibility.media && job.compatibility.media.durationSeconds);
            if (duration) {
              const progress = Math.max(3, Math.min(94, 3 + seconds / duration * 91));
              const elapsed = (Date.now() - job.runStartedAt) / 1000;
              const rate = seconds > 0 && elapsed > 0 ? seconds / elapsed : 0;
              this.touch(job, { progress, etaSeconds: rate > 0 ? (duration - seconds) / rate : null });
            }
          }
        }
        // F4: admission's statfs is TOCTOU and the size estimate is a heuristic,
        // so a long transcode can exhaust the disk hours in. The -progress stream
        // fires ~1 Hz; throttle a statfs to ~15 s and abort with a specific,
        // non-retryable INSUFFICIENT_STORAGE before ENOSPC surfaces as a generic
        // retryable FFMPEG_FAILED (which would invite re-burning the CPU).
        const nowTs = Date.now();
        if (nowTs - diskCheckAt >= 15000) {
          diskCheckAt = nowTs;
          fs.promises.statfs(this.outputRoot).then(stats => {
            const available = Number(stats.bavail) * Number(stats.bsize);
            if (available < this.minFreeBytes && !job.storageError) {
              job.storageError = Object.assign(new Error('Ran out of disk space while preparing this video.'), { code: 'INSUFFICIENT_STORAGE', retryable: false });
              this.log('prepare_disk_exhausted', { preparationId: job.id, availableBytes: available, minFreeBytes: this.minFreeBytes });
              try { child.kill('SIGKILL'); } catch {}
            }
          }).catch(() => {});
        }
      });
      child.stderr.on('data', chunk => { stderr = (stderr + String(chunk)).slice(-8192); });
      child.once('error', error => { clearTimeout(ceiling); reject(Object.assign(error, { code: error.code === 'ENOENT' ? 'FFMPEG_NOT_FOUND' : 'FFMPEG_START_FAILED', retryable: false })); });
      child.once('exit', (code, signal) => {
        clearTimeout(ceiling);
        if (job.shutdownRequested) { reject(Object.assign(new Error('Service shutdown'), { code: 'SHUTDOWN', retryable: true })); return; }
        if (job.cancelRequested) { reject(Object.assign(new Error('Canceled'), { code: 'CANCELED' })); return; }
        // F4: the mid-run guard killed the child, or ffmpeg itself hit ENOSPC.
        if (job.storageError) { reject(job.storageError); return; }
        // A1a: the wall-clock ceiling killed the child. Non-retryable: a requeue
        // would just re-hit the ceiling. Checked before the generic exit branch.
        if (job.timeoutError) { reject(job.timeoutError); return; }
        if (code === 0) resolve();
        else if (/no space left on device|enospc/i.test(stderr)) reject(Object.assign(new Error('Ran out of disk space while preparing this video.'), { code: 'INSUFFICIENT_STORAGE', retryable: false }));
        else if (job.plan.videoCodec === 'libx265' && /unknown encoder ['"]?libx265|encoder \(codec hevc\) not found/i.test(stderr)) reject(Object.assign(new Error('This FFmpeg installation does not include the libx265 HEVC Main10 encoder.'), { code: 'HEVC_ENCODER_UNAVAILABLE', publicMessage: 'This computer cannot preserve 10-bit or HDR video during conversion because its FFmpeg build has no HEVC Main10 encoder.', retryable: false }));
        else reject(Object.assign(new Error(`FFmpeg exited ${signal || code}: ${stderr.trim().split('\n').slice(-2).join(' ')}`), { code: 'FFMPEG_FAILED', retryable: true }));
      });
    });
  }

  cancel(id) {
    const job = this.jobs.get(String(id));
    if (!job) return null;
    if (TERMINAL.has(job.state)) return this.snapshot(job);
    job.cancelRequested = true;
    const queuedIndex = this.queue.indexOf(job);
    if (queuedIndex >= 0) {
      this.queue.splice(queuedIndex, 1);
      this.touch(job, { state: 'canceled', phase: 'Canceled', etaSeconds: null });
      this.log('prepare_canceled', { preparationId: job.id, queued: true });
    } else if (job.child) {
      // Cancellation is accepted synchronously for clients. The child is still
      // terminated cooperatively below, and run() keeps the partial file from
      // ever being published because cancelRequested is already set.
      this.touch(job, { state: 'canceled', phase: 'Canceling preparation', etaSeconds: null, error: undefined });
      job.child.kill('SIGTERM');
      const child = job.child;
      setTimeout(() => { if (job.child === child && child.exitCode == null) child.kill('SIGKILL'); }, 3000).unref();
    } else {
      this.touch(job, { state: 'canceled', phase: 'Canceled', etaSeconds: null });
      this.log('prepare_canceled', { preparationId: job.id, queued: false });
    }
    return this.snapshot(job);
  }

  shutdown() {
    if (this.shutdownPromise) return this.shutdownPromise;
    this.shutdownPromise = this.performShutdown();
    return this.shutdownPromise;
  }

  async performShutdown() {
    this.closing = true;
    if (this.restoring) await this.ready;
    if (this.persistTimer) { clearTimeout(this.persistTimer); this.persistTimer = null; }
    for (const job of this.queue) this.touch(job, { state: 'queued', phase: 'Waiting for service restart', etaSeconds: null });
    for (const job of this.jobs.values()) {
      if (!job.child) continue;
      job.shutdownRequested = true;
      this.touch(job, { state: 'queued', phase: 'Stopping safely for service restart', etaSeconds: null, error: undefined });
      const child = job.child;
      try { child.kill('SIGTERM'); } catch {}
      const timer = setTimeout(() => { try { if (job.child === child && child.exitCode == null) child.kill('SIGKILL'); } catch {} }, 3000);
      if (timer.unref) timer.unref();
    }
    await Promise.allSettled(Array.from(this.running));
    await this.persist();
    this.log('prepare_shutdown_complete', { jobs: this.jobs.size, queued: this.queue.length });
  }

  preparedFile(id) {
    const key = String(id);
    const job = this.jobs.get(key);
    if (job) {
      if (job.state !== 'ready' || !job.finalPath || job.output && job.output.directPlay) return null;
      return { file: job.finalPath, output: job.output };
    }
    // A2: the job may have been trimmed from memory (bounded heap) while its
    // prepared file and sidecar remain on disk. Rehydrate synchronously from the
    // sidecar so trimming never 404s a servable output. `id` is a validated
    // prep-<hex> token upstream; basename() defends the path regardless. Called
    // once per stream start (not per chunk), so a small sync read is fine.
    try {
      const meta = JSON.parse(fs.readFileSync(path.join(this.outputRoot, `${key}.json`), 'utf8'));
      if (!meta || !meta.output || meta.output.directPlay) return null;
      if (meta.compatibility && meta.compatibility.decision !== 'direct_play') return null;
      const file = path.join(this.outputRoot, path.basename(meta.fileName || ''));
      const stat = fs.statSync(file);
      if (!stat.isFile() || stat.size !== meta.output.size) return null;
      return { file, output: meta.output };
    } catch { return null; }
  }

  // A2: bound in-memory job retention to match the on-disk registry (persist()
  // keeps the newest 256 by updatedAt). Terminal jobs beyond the bound are
  // dropped so a server running for weeks over thousands of distinct prepares
  // does not grow this.jobs without limit. Never drops an in-flight job, and
  // never drops a pinned (actively-streamed) output; trimmed 'ready' jobs stay
  // servable via preparedFile()'s sidecar rehydration.
  trimJobs(limit = 256) {
    if (this.jobs.size <= limit) return;
    const sorted = Array.from(this.jobs.values()).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
    for (const job of sorted.slice(limit)) {
      if (!TERMINAL.has(job.state)) continue;
      if (this.isPinned(job.finalPath || '')) continue;
      this.jobs.delete(job.id);
      if (this.byKey.get(job.key) === job) this.byKey.delete(job.key);
    }
  }

  // F2: pin/unpin bracket a served stream. Returns an idempotent release fn so
  // the HTTP handler can call it once in a finally regardless of outcome.
  pin(id) {
    const key = String(id);
    this.pins.set(key, (this.pins.get(key) || 0) + 1);
    let released = false;
    return () => { if (released) return; released = true; const next = (this.pins.get(key) || 0) - 1; if (next > 0) this.pins.set(key, next); else this.pins.delete(key); };
  }

  isPinned(file) {
    return (this.pins.get(path.parse(file).name) || 0) > 0;
  }

  probeFor(id) {
    const job = this.jobs.get(String(id));
    if (!job || job.state !== 'ready' || !job.preparedProbe) return null;
    return { ...job.preparedProbe, compatibility: this.classify(job.preparedProbe, { fileName: job.output && job.output.name || job.input.name }) };
  }
}

module.exports = { PreparationManager, selectPlan, ffmpegArguments, stableId, lowPriorityCommand };
