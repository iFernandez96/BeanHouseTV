'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { PreparationManager } = require('../media-prepare');

function compatibility(decision) {
  return {
    decision, summary: decision, reasons: [], requirements: {},
    media: { durationSeconds: 10, container: { name: 'mp4' }, video: [{ index: 0, codec: 'h264', height: 1080, frameRate: 24 }], audio: [], subtitles: [] }
  };
}

function managerOptions(root, input) {
  return {
    outputRoot: root, concurrency: 1, queueLimit: 4, minFreeBytes: 0, maxCacheBytes: 512 * 1024 * 1024,
    resolveInput: async request => ({ target: input, identity: input, name: request.name, size: fs.statSync(input).size, modified: 7, cacheKey: `input:${fs.statSync(input).size}:7` }),
    probe: async target => ({ prepared: path.resolve(target) !== path.resolve(input) }),
    classify: probe => compatibility(probe.prepared ? 'direct_play' : 'conversion_needed'),
    directOutput: async job => ({ name: job.input.name, size: job.input.size, url: '/media/original' }),
    preparedOutput: (job, file, base) => ({ ...base, url: `/prepared/${job.id}`, hashUrl: `/api/prepare/${job.id}/hash` })
  };
}

async function waitFor(check, message, timeout = 3000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    const value = check();
    if (value) return value;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  throw new Error(message);
}

(async () => {
  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'beanhouse-prepare-recovery-'));
  try {
    const input = path.join(sandbox, 'movie.mkv');
    fs.writeFileSync(input, 'original-media');

    // A completed prepared output is reconstructed from the atomic cache and
    // remains addressable by the same API job id after a manager restart.
    const readyRoot = path.join(sandbox, 'ready');
    const first = new PreparationManager(managerOptions(readyRoot, input));
    first.runFfmpeg = async (job, output) => { fs.writeFileSync(output, 'prepared-media'); };
    const submitted = await first.submit({ preparationKey: 'prep-v1:restart-ready', source: 0, path: 'movie.mkv', name: 'movie.mkv', size: fs.statSync(input).size });
    const ready = await waitFor(() => { const job = first.get(submitted.job.id); return job && job.state === 'ready' && job; }, 'prepared output did not become ready');
    await first.persist();
    assert(fs.existsSync(first.preparedFile(ready.id).file));

    const restored = new PreparationManager(managerOptions(readyRoot, input));
    await restored.ready;
    const restoredReady = restored.get(ready.id);
    assert.strictEqual(restoredReady.state, 'ready');
    assert.strictEqual(restoredReady.output.sha256, ready.output.sha256);
    assert(fs.existsSync(restored.preparedFile(ready.id).file));
    await first.shutdown();
    await restored.shutdown();

    fs.writeFileSync(path.join(readyRoot,'.preparation-jobs.json'),'{"schemaVersion":1,"jobs":');
    const recoveredCorrupt = new PreparationManager(managerOptions(readyRoot,input));
    await recoveredCorrupt.ready;
    assert.strictEqual(recoveredCorrupt.get(ready.id).state,'ready','corrupt primary recovers from last-known-good preparation registry');
    assert(fs.readdirSync(readyRoot).some(name=>name.startsWith('.preparation-jobs.json.corrupt-')),'corrupt preparation registry is retained for diagnosis');
    await recoveredCorrupt.shutdown();

    fs.rmSync(path.join(readyRoot,'.preparation-jobs.json'));
    const recoveredMissing = new PreparationManager(managerOptions(readyRoot,input));
    await recoveredMissing.ready;
    assert.strictEqual(recoveredMissing.get(ready.id).state,'ready','missing primary recovers from last-known-good preparation registry');
    await recoveredMissing.shutdown();

    // Cache reuse with matching size+mtime must not re-hash or re-probe the
    // prepared output; the stored probe keeps probeFor() working.
    let cacheProbes = 0;
    const fastOptions = managerOptions(readyRoot, input);
    const baseProbe = fastOptions.probe;
    fastOptions.probe = async target => { cacheProbes += 1; return baseProbe(target); };
    const fastRestore = new PreparationManager(fastOptions);
    await fastRestore.ready;
    assert.strictEqual(fastRestore.get(ready.id).state, 'ready');
    assert.strictEqual(cacheProbes, 0, 'unchanged cached output skips the restart re-probe (and re-hash)');
    assert.ok(fastRestore.probeFor(ready.id), 'stored probe metadata keeps the prepared-probe endpoint working');
    await fastRestore.shutdown();

    // A running conversion is marked resumable before shutdown, its partial is
    // removed, then the same stable job is safely requeued after restart.
    const interruptedRoot = path.join(sandbox, 'interrupted');
    const interrupted = new PreparationManager(managerOptions(interruptedRoot, input));
    interrupted.runFfmpeg = (job, output) => new Promise((resolve, reject) => {
      fs.writeFileSync(output, 'incomplete');
      job.child = {
        exitCode: null,
        kill(signal) {
          this.exitCode = signal === 'SIGKILL' ? 137 : 143;
          reject(Object.assign(new Error('stopped for restart'), { code: job.shutdownRequested ? 'SHUTDOWN' : 'FFMPEG_FAILED' }));
        }
      };
    });
    const interruptedSubmit = await interrupted.submit({ preparationKey: 'prep-v1:restart-running', source: 0, path: 'movie.mkv', name: 'movie.mkv', size: fs.statSync(input).size });
    await waitFor(() => { const job = interrupted.get(interruptedSubmit.job.id); return job && job.state === 'transcoding'; }, 'conversion did not start');
    await interrupted.shutdown();
    const registry = JSON.parse(fs.readFileSync(path.join(interruptedRoot, '.preparation-jobs.json'), 'utf8'));
    const saved = registry.jobs.find(job => job.id === interruptedSubmit.job.id);
    assert.strictEqual(saved.state, 'queued');
    assert.strictEqual(fs.readdirSync(interruptedRoot).some(name => name.startsWith(`${saved.id}.partial-`)), false);

    const resumed = new PreparationManager(managerOptions(interruptedRoot, input));
    resumed.runFfmpeg = async (job, output) => { fs.writeFileSync(output, 'recovered-prepared-media'); };
    await resumed.ready;
    const resumedReady = await waitFor(() => { const job = resumed.get(saved.id); return job && job.state === 'ready' && job; }, 'interrupted job was not requeued after restart');
    assert.strictEqual(resumedReady.id, interruptedSubmit.job.id);
    assert(resumed.preparedFile(saved.id));
    await resumed.shutdown();

    // Startup sweep: stale partials (>1 h) and registry-less prep files
    // (>7 d) are removed; fresh partials and registered outputs survive.
    const sweepRoot = path.join(sandbox, 'sweep');
    fs.mkdirSync(sweepRoot, { recursive: true });
    const stalePartial = path.join(sweepRoot, 'prep-' + 'a'.repeat(24) + '.partial-dead.mp4');
    const freshPartial = path.join(sweepRoot, 'prep-' + 'b'.repeat(24) + '.partial-live.mp4');
    const orphanPrep = path.join(sweepRoot, 'prep-' + 'c'.repeat(24) + '.mp4');
    const orphanMeta = path.join(sweepRoot, 'prep-' + 'c'.repeat(24) + '.json');
    const youngOrphan = path.join(sweepRoot, 'prep-' + 'd'.repeat(24) + '.mp4');
    for (const file of [stalePartial, freshPartial, orphanPrep, orphanMeta, youngOrphan]) fs.writeFileSync(file, 'x');
    const twoHoursAgo = (Date.now() - 2 * 60 * 60 * 1000) / 1000;
    const eightDaysAgo = (Date.now() - 8 * 24 * 60 * 60 * 1000) / 1000;
    fs.utimesSync(stalePartial, twoHoursAgo, twoHoursAgo);
    fs.utimesSync(orphanPrep, eightDaysAgo, eightDaysAgo);
    fs.utimesSync(orphanMeta, eightDaysAgo, eightDaysAgo);
    const sweeper = new PreparationManager(managerOptions(sweepRoot, input));
    await sweeper.ready;
    const remaining = fs.readdirSync(sweepRoot).sort();
    assert.ok(!remaining.includes(path.basename(stalePartial)), 'stale partials are swept at startup');
    assert.ok(!remaining.includes(path.basename(orphanPrep)) && !remaining.includes(path.basename(orphanMeta)), 'registry-less prep outputs older than 7 days are swept');
    assert.ok(remaining.includes(path.basename(freshPartial)), 'fresh partials survive the sweep');
    assert.ok(remaining.includes(path.basename(youngOrphan)), 'recent registry-less outputs survive the sweep');
    await sweeper.shutdown();

    console.log('Media preparation restart/recovery tests passed');
  } finally {
    fs.rmSync(sandbox, { recursive: true, force: true });
  }
})().catch(error => { console.error(error.stack || error); process.exitCode = 1; });
