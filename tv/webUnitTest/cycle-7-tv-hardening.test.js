'use strict';

// Cycle 7 Fable hardening — host tests for the pure surfaces added this cycle:
// - media-parity clampSeekTarget (AVPlay M1)
// - media-parity createPlaybackProgressTracker (AVPlay H1 stall decision)
// - app-control session boot-id in hello + telemetry (network H1, additive)
// - app-control isControllable guard -> `ignored preparing` acks (AVPlay H2)

const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const parity = require('../js/media-parity.js');
const control = require('../js/app-control.js');

test('clampSeekTarget clamps to duration-1000 only when duration is known', () => {
  assert.equal(parity.clampSeekTarget(50000, 120000), 50000);
  assert.equal(parity.clampSeekTarget(150000, 120000), 119000);
  assert.equal(parity.clampSeekTarget(-4000, 120000), 0);
  // Unknown duration (0): a relative FF must NOT collapse to 0 and restart.
  assert.equal(parity.clampSeekTarget(50000, 0), 50000);
  assert.equal(parity.clampSeekTarget(50000, -1), 50000);
  assert.equal(parity.clampSeekTarget(-1, 0), 0);
  // Pathological sub-second duration never yields a negative target.
  assert.equal(parity.clampSeekTarget(500, 800), 0);
  assert.equal(parity.clampSeekTarget(NaN, NaN), 0);
});

test('progress tracker stalls only after threshold of frozen PLAYING position', () => {
  const tracker = parity.createPlaybackProgressTracker({ thresholdMs: 15000 });
  const sample = (now, positionMs, extra) => Object.assign(
    { now, positionMs, playing: true, speed: 1, scrubbing: false, buffering: false }, extra);
  assert.equal(tracker.observe(sample(0, 1000)).stalled, false);        // baseline
  assert.equal(tracker.observe(sample(5000, 1000)).stalled, false);     // 5s frozen
  assert.equal(tracker.observe(sample(10000, 1000)).stalled, false);    // 10s frozen
  const verdict = tracker.observe(sample(15000, 1000));
  assert.equal(verdict.stalled, true);                                  // 15s frozen
  assert.equal(verdict.stalledMs, 15000);
});

test('progress tracker resets on progress, pause, scrub, buffering, and <1x speed', () => {
  const tracker = parity.createPlaybackProgressTracker({ thresholdMs: 15000 });
  const base = { playing: true, speed: 1, scrubbing: false, buffering: false };
  tracker.observe(Object.assign({ now: 0, positionMs: 1000 }, base));
  tracker.observe(Object.assign({ now: 10000, positionMs: 1000 }, base));
  // Progress re-arms the clock.
  assert.equal(tracker.observe(Object.assign({ now: 14000, positionMs: 2000 }, base)).stalled, false);
  assert.equal(tracker.observe(Object.assign({ now: 28000, positionMs: 2000 }, base)).stalled, false); // 14s < 15s
  // Each excluded condition resets rather than accumulating stall time.
  for (const extra of [{ playing: false }, { scrubbing: true }, { buffering: true }, { speed: 0 }]) {
    tracker.reset();
    tracker.observe(Object.assign({ now: 0, positionMs: 1000 }, base));
    tracker.observe(Object.assign({ now: 10000, positionMs: 1000 }, base, extra));
    assert.equal(tracker.observe(Object.assign({ now: 20000, positionMs: 1000 }, base)).stalled, false,
      `condition ${JSON.stringify(extra)} must reset the stall clock`);
  }
  // Unknown position (-1, avplay read failed) never counts as frozen progress.
  tracker.reset();
  tracker.observe(Object.assign({ now: 0, positionMs: 1000 }, base));
  tracker.observe(Object.assign({ now: 10000, positionMs: -1 }, base));
  assert.equal(tracker.observe(Object.assign({ now: 30000, positionMs: 1000 }, base)).stalled, false);
});

test('session boot-id is additive in hello and telemetry frames', () => {
  const legacyHello = control.buildHello({ appVersion: '0.7.0' });
  assert.equal('session' in legacyHello, false, 'absent option leaves the legacy frame shape');
  const hello = control.buildHello({ appVersion: '0.7.0', session: '1752686400123' });
  assert.equal(hello.session, '1752686400123');

  const legacyFrames = [];
  control.createTelemetry({ send: f => legacyFrames.push(f) }).emit('health', { ok: true });
  assert.equal('session' in legacyFrames[0], false, 'no session option = legacy frame shape');

  const frames = [];
  const telemetry = control.createTelemetry({ send: f => frames.push(f), session: 'boot-1' });
  telemetry.emit('now-playing', { state: 'idle' });
  telemetry.emit('health', { ok: true });
  assert.equal(frames.length, 2);
  for (const frame of frames) assert.equal(frame.session, 'boot-1');
});

test('commands during prepare get ignored/preparing acks, never a silent drop', () => {
  const calls = [];
  const acks = [];
  let controllable = false;
  const dispatcher = control.createDispatcher({
    capabilities: { audioPreset: true, subtitleSize: true, volume: true },
    sendAck: a => acks.push(a),
    adapters: {
      isPlaying: () => true,
      isControllable: () => controllable,
      queueLength: () => 1,
      transport: { play: () => calls.push('play'), stop: () => calls.push('stop'), next: () => calls.push('next') },
      seekBy: () => calls.push('seekBy'),
      seekTo: ms => { calls.push('seekTo'); return ms; },
      audioPresets: ['movie'],
      setAudioPreset: () => { calls.push('preset'); return { ok: true }; },
      setSubtitleDelay: () => { calls.push('delay'); return true; },
      remoteKey: () => calls.push('key')
    }
  });
  const terminalOf = (cid, name, args) => dispatcher.dispatch({ cid, name, args, senderConnectionId: 'p1' });

  assert.equal(terminalOf('c1', 'transport', { action: 'play' }).phase, 'ignored');
  assert.equal(terminalOf('c1', 'transport', { action: 'play' }).code, 'preparing');
  assert.equal(terminalOf('c2', 'seek', { deltaMs: 10000 }).code, 'preparing');
  assert.equal(terminalOf('c3', 'seek-to', { positionMs: 5000 }).code, 'preparing');
  assert.equal(terminalOf('c4', 'set-audio-preset', { preset: 'movie' }).code, 'preparing');
  assert.equal(terminalOf('c5', 'set-subtitle', { delayMs: 500 }).code, 'preparing');
  // stop stays the escape hatch from a hung prepare.
  assert.equal(terminalOf('c6', 'transport', { action: 'stop' }).phase, 'applied');
  assert.deepEqual(calls, ['stop'], 'no playback adapter ran while preparing except stop');

  controllable = true;
  assert.equal(terminalOf('c7', 'transport', { action: 'play' }).phase, 'applied');
  assert.equal(terminalOf('c8', 'seek-to', { positionMs: 5000 }).phase, 'applied');
});

test('hosts without isControllable keep the legacy dispatch behavior', () => {
  const calls = [];
  const dispatcher = control.createDispatcher({
    sendAck: () => {},
    adapters: {
      isPlaying: () => true,
      transport: { play: () => calls.push('play') },
      seekBy: () => calls.push('seekBy')
    }
  });
  assert.equal(dispatcher.dispatch({ cid: 'l1', name: 'transport', args: { action: 'play' } }).phase, 'applied');
  assert.equal(dispatcher.dispatch({ cid: 'l2', name: 'seek', args: { deltaMs: 1000 } }).phase, 'applied');
  assert.deepEqual(calls, ['play', 'seekBy']);
});

test('app.js wires the cycle-7 hardening (source contract)', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  // Network H1: one boot-id, sent in hello and telemetry.
  assert.match(source, /appControlSessionId=String\(Date\.now\(\)\)/);
  assert.match(source, /buildHello\(\{appVersion:'[^']+',audioPreset:true,subtitleSize:true,volume:appVolumeAvailable,session:appControlSessionId\}\)/);
  assert.match(source, /createTelemetry\(\{send:sendAppFrame,session:appControlSessionId\}\)/);
  // Network H2: flush failure re-derives the safe offset before checkpointDirect,
  // and a shorter-than-checkpoint partial is trimmed, not rejected.
  assert.match(source, /incoming\.received=Math\.max\(0,incoming\.received-unwrittenBytes\)/);
  assert.match(source, /direct_resume_trimmed/);
  assert.match(source, /if\(onDiskBytes<offset\)/);
  // Network M1/M2: inbound-silence + CONNECTING watchdogs.
  assert.match(source, /signalLastInboundAt=Date\.now\(\)/);
  assert.match(source, /inbound_silence_reconnect/);
  assert.match(source, /connect_watchdog_timeout/);
  assert.match(source, /clearInterval\(signalSilenceTimer\)/);
  // AVPlay H1: stall watchdog synthesizes AVPLAY_PLAYBACK_STALL through failPlayback.
  assert.match(source, /code:'AVPLAY_PLAYBACK_STALL'/);
  assert.match(source, /playback_progress_stall/);
  assert.match(source, /createPlaybackProgressTracker\(\{thresholdMs:15000\}\)/);
  // AVPlay H2: shared controllability guard on every direct control path.
  assert.match(source, /function playbackControllable\(\)/);
  assert.match(source, /isControllable:function\(\)\{return playbackControllable\(\);\}/);
  // AVPlay H3: countdown modal is rewritten on background and restarted on return.
  assert.match(source, /Paused\. Press Play now to continue\./);
  assert.match(source, /startQueueCountdown\(countdownContext\.finished,countdownContext\.context\)/);
  // AVPlay M4/M5.
  assert.match(source, /scrubTarget=null;playbackSpeed=1;document\.body\.classList\.remove\('playing'\)/);
  assert.match(source, /subtitle_sync_retries_exhausted/);
  // Perf P1/P2/P4.
  assert.match(source, /transferProgressPaintAt<1000\)return/);
  assert.match(source, /function renderDirty\(target,after\)/);
  assert.match(source, /function appAvStateKey\(\)/);
});
