'use strict';

// App-control-plane dispatch contract, driven by the shared golden fixtures
// (docs/control-panel/fixtures, mirrored from app-control-protocol.md §11).
// The dispatch table lives in js/app-control.js behind thin adapters, so the
// full command -> handler mapping, ack lifecycle, cid idempotency and
// telemetry framing run here without avplay or tvaudiocontrol.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const control = require('../js/app-control.js');

const fixturesDir = path.join(__dirname, '..', 'docs', 'control-panel', 'fixtures');
function fixture(name) { return JSON.parse(fs.readFileSync(path.join(fixturesDir, name + '.json'), 'utf8')); }

function createHarness(options) {
  options = options || {};
  const calls = [];
  const acks = [];
  const record = (name, result) => function () {
    calls.push([name].concat(Array.prototype.slice.call(arguments)));
    return typeof result === 'function' ? result.apply(null, arguments) : result;
  };
  const adapters = {
    isPlaying: () => !!options.playing,
    hasFocusTargets: () => options.focusTargets !== false,
    remoteKey: record('remoteKey'),
    goHome: record('goHome'),
    navigate: record('navigate'),
    queueLength: () => options.queueLength || 0,
    transport: {
      play: record('transport.play'), pause: record('transport.pause'), toggle: record('transport.toggle'),
      stop: record('transport.stop'), next: record('transport.next'), prev: record('transport.prev')
    },
    seekBy: record('seekBy'),
    seekTo: record('seekTo', ms => ms),
    openMedia: record('openMedia', options.openResult || { ok: true }),
    setSubtitleOff: record('setSubtitleOff', true),
    setSubtitleExternal: record('setSubtitleExternal', true),
    setSubtitleEmbedded: record('setSubtitleEmbedded', true),
    setSubtitleDelay: record('setSubtitleDelay', true),
    setSubtitleSize: record('setSubtitleSize', pct => ({ ok: true, sizePct: pct })),
    audioPresets: ['off', 'dialogue', 'night', 'normalize'],
    setAudioPreset: record('setAudioPreset', { ok: true }),
    setVolume: record('setVolume', level => ({ ok: true, level, muted: false })),
    setMute: record('setMute', muted => ({ ok: true, level: 62, muted }))
  };
  const dispatcher = control.createDispatcher({
    capabilities: Object.assign({ audioPreset: true, subtitleSize: true, volume: true }, options.capabilities),
    adapters,
    sendAck: frame => acks.push(frame),
    cidCache: options.cidCache
  });
  return { dispatcher, calls, acks, called: name => calls.filter(entry => entry[0] === name) };
}

function runFixture(name, options) {
  const record = fixture(name);
  const harness = createHarness(options);
  const frames = record.frames || [record.frame];
  for (const frame of frames) harness.dispatcher.dispatch(frame);
  return { record, harness };
}

function assertLifecycle(harness, record, expectedCalls) {
  const phases = harness.acks.map(ack => ack.phase);
  assert.deepEqual(phases, record.expect.acks, `${record.name}: ack lifecycle`);
  const terminal = harness.acks[harness.acks.length - 1];
  assert.equal(terminal.code, record.expect.code || null, `${record.name}: terminal code`);
  for (const ack of harness.acks) {
    assert.equal(ack.type, 'app-ack');
    assert.equal(ack.cid, record.frame.cid, `${record.name}: cid echoed`);
  }
  if (record.expect.result) assert.deepEqual(terminal.result, record.expect.result, `${record.name}: result echo`);
  if (expectedCalls) for (const [name, count] of Object.entries(expectedCalls)) {
    assert.equal(harness.called(name).length, count, `${record.name}: ${name} called ${count}x`);
  }
}

// --- Command fixtures: mapping table + ack lifecycle -------------------------
{
  const { record, harness } = runFixture('cmd-dpad-right');
  assertLifecycle(harness, record, { remoteKey: 1 });
  assert.deepEqual(harness.called('remoteKey')[0], ['remoteKey', 39], 'dpad right -> remoteKey(39)');
}
{
  const { record, harness } = runFixture('cmd-dpad-enter');
  assertLifecycle(harness, record);
  assert.deepEqual(harness.called('remoteKey')[0], ['remoteKey', 13], 'dpad enter -> remoteKey(13) (activeElement.click in the host)');
}
{
  const { record, harness } = runFixture('cmd-dpad-back');
  assertLifecycle(harness, record);
  assert.deepEqual(harness.called('remoteKey')[0], ['remoteKey', 10009], 'dpad back -> remoteKey(10009) back cascade');
}
{
  const { record, harness } = runFixture('cmd-dpad-home');
  assertLifecycle(harness, record, { goHome: 1, remoteKey: 0 });
}
{
  const { record, harness } = runFixture('cmd-transport-toggle', { playing: true });
  assertLifecycle(harness, record, { 'transport.toggle': 1 });
}
{
  const { record, harness } = runFixture('cmd-transport-pause-not-playing', { playing: false });
  assertLifecycle(harness, record, { 'transport.pause': 0 });
}
{
  const { record, harness } = runFixture('cmd-transport-next-empty-queue', { playing: true, queueLength: 0 });
  assertLifecycle(harness, record, { 'transport.next': 0 });
}
{
  const { record, harness } = runFixture('cmd-seek-delta', { playing: true });
  assertLifecycle(harness, record, { seekBy: 1 });
  assert.deepEqual(harness.called('seekBy')[0], ['seekBy', -10000], 'seek -> previewSeek(-10000)');
}
{
  const { record, harness } = runFixture('cmd-seek-to', { playing: true });
  assertLifecycle(harness, record, { seekTo: 1 });
  assert.deepEqual(harness.called('seekTo')[0], ['seekTo', 750000], 'seek-to -> seekToMs(750000)');
}
{
  const { record, harness } = runFixture('cmd-open-remote');
  assertLifecycle(harness, record, { openMedia: 1 });
  assert.equal(harness.called('openMedia')[0][1].remoteUrl, record.frame.args.remoteUrl);
}
{
  const { record, harness } = runFixture('cmd-open-path-missing', { openResult: { ok: false, code: 'media-unavailable' } });
  assertLifecycle(harness, record, { openMedia: 1 });
}
{
  const { record, harness } = runFixture('cmd-navigate-library', { playing: false });
  assertLifecycle(harness, record, { navigate: 1 });
  assert.deepEqual(harness.called('navigate')[0], ['navigate', 'library']);
}
{
  const { record, harness } = runFixture('cmd-navigate-while-playing', { playing: true });
  assertLifecycle(harness, record, { navigate: 0 });
}
{
  const { record, harness } = runFixture('cmd-set-subtitle-off', { playing: true });
  assertLifecycle(harness, record, { setSubtitleOff: 1 });
}
{
  const { record, harness } = runFixture('cmd-set-subtitle-external', { playing: true });
  assertLifecycle(harness, record, { setSubtitleExternal: 1 });
  assert.deepEqual(harness.called('setSubtitleExternal')[0], ['setSubtitleExternal', 0]);
}
{
  // The fixture froze the 0.6.1 expectation (capability false -> unsupported).
  // Both sides of the gate are contractual: gated off it must answer exactly
  // as the fixture says; on 0.6.2 the capability is TRUE and the same frame
  // maps to applySubtitleSize().
  const gated = runFixture('cmd-set-subtitle-size', { playing: true, capabilities: { subtitleSize: false } });
  assertLifecycle(gated.harness, gated.record, { setSubtitleSize: 0 });
  const live = runFixture('cmd-set-subtitle-size', { playing: true });
  assert.deepEqual(live.harness.acks.map(ack => ack.phase), ['received', 'applied'], 'subtitle size applies on 0.6.2');
  assert.deepEqual(live.harness.called('setSubtitleSize')[0], ['setSubtitleSize', 120]);
  assert.deepEqual(live.harness.acks[1].result, { sizePct: 120 });
}
{
  // 0.6.2 ships real audio presets: trackIndex is the protocol's preset alias
  // (index into the advertised preset list), mapped to the REAL preset setter,
  // never avplay track selection.
  const { record, harness } = runFixture('cmd-set-audio-preset', { playing: true });
  assert.deepEqual(harness.acks.map(ack => ack.phase), record.expect.acks, 'preset ack lifecycle matches the fixture');
  assert.deepEqual(harness.called('setAudioPreset')[0], ['setAudioPreset', 'dialogue'], 'trackIndex 1 -> presets[1] = dialogue');
  const named = createHarness({ playing: true });
  named.dispatcher.dispatch({ type: 'app-command', cid: 'preset-by-name-000001', name: 'set-audio-preset', args: { preset: 'night' } });
  assert.deepEqual(named.called('setAudioPreset')[0], ['setAudioPreset', 'night']);
  const gated = runFixture('cmd-set-audio-preset', { playing: true, capabilities: { audioPreset: false } });
  assert.deepEqual(gated.harness.acks.map(ack => ack.phase), ['received', 'unsupported']);
  assert.equal(gated.harness.acks[1].code, 'audio-preset-unimplemented');
}
{
  const { record, harness } = runFixture('cmd-unknown-name');
  assertLifecycle(harness, record);
}
{
  const { record, harness } = runFixture('cmd-bad-args');
  assertLifecycle(harness, record, { remoteKey: 0 });
}

// --- Volume / mute (app plane, design-revision §3.4) --------------------------
{
  const harness = createHarness({});
  const terminal = harness.dispatcher.dispatch({ type: 'app-command', cid: 'volume-set-00000001', name: 'set-volume', args: { level: 62 } });
  assert.equal(terminal.phase, 'applied');
  assert.deepEqual(terminal.result, { level: 62, muted: false });
  assert.deepEqual(harness.called('setVolume')[0], ['setVolume', 62]);
  // Out-of-range levels are clamped and applied, never rejected.
  harness.dispatcher.dispatch({ type: 'app-command', cid: 'volume-clamp-0000001', name: 'set-volume', args: { level: 150 } });
  assert.deepEqual(harness.called('setVolume')[1], ['setVolume', 100]);
  harness.dispatcher.dispatch({ type: 'app-command', cid: 'volume-clamp-0000002', name: 'set-volume', args: { level: -4 } });
  assert.deepEqual(harness.called('setVolume')[2], ['setVolume', 0]);
  const mute = harness.dispatcher.dispatch({ type: 'app-command', cid: 'mute-abs-000000001', name: 'set-mute', args: { muted: true } });
  assert.equal(mute.phase, 'applied');
  assert.deepEqual(harness.called('setMute')[0], ['setMute', true]);
  const badMute = harness.dispatcher.dispatch({ type: 'app-command', cid: 'mute-bad-000000001', name: 'set-mute', args: { muted: 'yes' } });
  assert.equal(badMute.phase, 'ignored');
  assert.equal(badMute.code, 'bad-arg');
}
{
  // tvaudiocontrol unavailable (privilege denied / probe failed) -> capability
  // false -> unsupported, and the adapters are never touched.
  const harness = createHarness({ capabilities: { volume: false } });
  const terminal = harness.dispatcher.dispatch({ type: 'app-command', cid: 'volume-gated-000001', name: 'set-volume', args: { level: 10 } });
  assert.equal(terminal.phase, 'unsupported');
  assert.equal(terminal.code, 'volume-unavailable');
  assert.equal(harness.called('setVolume').length, 0);
}
{
  // adapter failure surfaces as failed/audio-api-error
  const broken = control.createDispatcher({
    capabilities: { volume: true },
    adapters: { setVolume: () => ({ ok: false }) },
    sendAck: () => {}
  });
  const terminal = broken.dispatch({ type: 'app-command', cid: 'volume-error-000002', name: 'set-volume', args: { level: 10 } });
  assert.equal(terminal.phase, 'failed');
  assert.equal(terminal.code, 'audio-api-error');
}

// --- Idempotency: duplicate cid replays the cached terminal ack ---------------
{
  const { record, harness } = runFixture('cmd-dup-cid');
  assert.equal(harness.called('remoteKey').length, record.expect.executions, 'one execution');
  const terminals = harness.acks.filter(ack => ack.phase !== 'received');
  assert.equal(terminals.length, record.expect.acks, 'two terminal acks');
  assert.deepEqual(terminals[0], terminals[1], 'identical cached replay');
  assert.equal(harness.acks.filter(ack => ack.phase === 'received').length, 1, 'received is not replayed');
}
{
  const record = fixture('cmd-retransmit-after-timeout');
  let now = 1752686400000;
  const harness = createHarness({ playing: true, cidCache: { now: () => now } });
  harness.dispatcher.dispatch(record.frames[0]);
  now += record.resendAfterMs;
  harness.dispatcher.dispatch(record.frames[1]);
  assert.equal(harness.called('transport.toggle').length, record.expect.executions, 'retransmit is deduped');
  const terminals = harness.acks.filter(ack => ack.phase !== 'received');
  assert.equal(terminals.length, 2);
  assert.deepEqual(terminals[0], terminals[1]);
}
{
  // cid LRU bounds: 256 entries, 90 s TTL.
  let now = 0;
  const cache = control.createCidCache({ now: () => now });
  for (let index = 0; index < 300; index += 1) cache.remember('cid-' + index);
  assert.ok(cache.size() <= 256, 'LRU stays bounded');
  assert.equal(cache.get('cid-0'), null, 'oldest entries evicted');
  assert.ok(cache.get('cid-299'), 'newest entries retained');
  now += 90001;
  assert.equal(cache.get('cid-299'), null, 'entries expire after 90s');
}

// --- app-hello capability shape (fixtures 3-4) --------------------------------
{
  const modern = fixture('hello-modern').frame;
  const future = fixture('hello-future').frame;
  const hello = control.buildHello({ appVersion: '0.6.2', audioPreset: true, subtitleSize: true, volume: true });
  assert.deepEqual(hello.protocol, modern.protocol, 'protocol block is version 1 / min 1');
  assert.deepEqual(hello.keymap, modern.keymap, 'keymap matches the fixture');
  assert.equal(hello.app.name, 'BeanHouseTV');
  assert.equal(hello.app.version, '0.6.2');
  for (const key of Object.keys(modern.capabilities)) {
    assert.ok(key in hello.capabilities, `capability ${key} advertised`);
  }
  // 0.6.2 reality: audio presets and subtitle size SHIPPED, so unlike the
  // 0.6.1-era hello-modern fixture both flags are true (hello-future shape).
  assert.equal(hello.capabilities.audioPreset, true);
  assert.equal(hello.capabilities.subtitleSize, true);
  assert.equal(future.capabilities.audioPreset, hello.capabilities.audioPreset);
  assert.equal(future.capabilities.subtitleSize, hello.capabilities.subtitleSize);
  assert.equal(hello.capabilities.volume, true);
  assert.equal(hello.capabilities.mute, true);
  for (const channel of modern.capabilities.telemetry) {
    assert.ok(hello.capabilities.telemetry.includes(channel), `telemetry channel ${channel}`);
  }
  assert.ok(hello.capabilities.telemetry.includes('volume'), 'the volume telemetry channel is advertised');
  const probeless = control.buildHello({ appVersion: '0.6.2', volume: false });
  assert.equal(probeless.capabilities.volume, false, 'failed tvaudiocontrol probe disables the capability');
  assert.equal(probeless.capabilities.mute, false);
}

// --- Telemetry framing (fixtures 29-38) ----------------------------------------
{
  let now = 1752686400123;
  const sent = [];
  const telemetry = control.createTelemetry({ send: frame => sent.push(frame), now: () => now });
  for (const name of ['tel-now-playing-playing', 'tel-now-playing-paused', 'tel-now-playing-buffering', 'tel-now-playing-idle', 'tel-screen', 'tel-av-state', 'tel-queue', 'tel-health']) {
    const golden = fixture(name).frame;
    const frame = telemetry.emit(golden.channel, golden.data);
    assert.equal(frame.type, 'app-telemetry');
    assert.equal(frame.channel, golden.channel);
    assert.equal(typeof frame.seq, 'number');
    assert.equal(frame.ts, now);
    assert.deepEqual(frame.data, golden.data, `${name}: data passes through untouched`);
    assert.deepEqual(Object.keys(frame).sort(), Object.keys(golden).sort(), `${name}: frame envelope shape`);
  }
  // seq is monotonic PER CHANNEL
  const first = telemetry.emit('now-playing', {});
  const second = telemetry.emit('now-playing', {});
  assert.equal(second.seq, first.seq + 1);
  assert.equal(telemetry.emit('volume', { level: 62, muted: false }).seq, 1, 'independent channel counters');

  // ~1 Hz position gate: ticks are spaced >= 900 ms (tel-position-tick)
  assert.equal(telemetry.positionTickDue(), true);
  now += 500;
  assert.equal(telemetry.positionTickDue(), false, 'a 500ms-loop pass inside the window is suppressed');
  now += 450;
  assert.equal(telemetry.positionTickDue(), true, '>=900ms since the last emit is due');
}
{
  // tel-stale-seq: frames with seq <= last accepted for the channel are dropped.
  const mirror = control.createTelemetryMirror();
  assert.equal(mirror.accept(fixture('tel-now-playing-playing').frame), true);
  assert.equal(mirror.accept(fixture('tel-stale-seq').frame), false, 'stale seq 411 after 412 is dropped');
  assert.equal(mirror.accept(fixture('tel-now-playing-paused').frame), true, 'seq 413 advances');
}

// --- Guard details beyond the fixtures ----------------------------------------
{
  const harness = createHarness({ playing: false, focusTargets: false });
  const terminal = harness.dispatcher.dispatch({ type: 'app-command', cid: 'nofocus-0000000001', name: 'dpad', args: { key: 'up' } });
  assert.equal(terminal.phase, 'ignored');
  assert.equal(terminal.code, 'no-focus');
}
{
  const harness = createHarness({ playing: false });
  const terminal = harness.dispatcher.dispatch({ type: 'app-command', cid: 'scroll-00000000001', name: 'scroll', args: { dir: 'down', repeat: 3 } });
  assert.equal(terminal.phase, 'applied');
  assert.equal(harness.called('remoteKey').length, 3, 'scroll -> repeated remoteKey');
  assert.deepEqual(harness.called('remoteKey')[0], ['remoteKey', 40]);
}
{
  // received is emitted BEFORE the guard runs: even an ignored command shows delivery.
  const harness = createHarness({ playing: false });
  harness.dispatcher.dispatch({ type: 'app-command', cid: 'guard-order-0000001', name: 'transport', args: { action: 'pause' } });
  assert.deepEqual(harness.acks.map(ack => ack.phase), ['received', 'ignored']);
}
{
  // commands without a cid are dropped silently (the server already rejects them)
  const harness = createHarness({});
  assert.equal(harness.dispatcher.dispatch({ type: 'app-command', name: 'dpad', args: { key: 'up' } }), null);
  assert.equal(harness.acks.length, 0);
}
{
  // a throwing handler yields failed/internal, never an unacked command
  const broken = control.createDispatcher({
    capabilities: {},
    adapters: { isPlaying: () => { throw new Error('boom'); }, hasFocusTargets: () => true },
    sendAck: () => {}
  });
  const terminal = broken.dispatch({ type: 'app-command', cid: 'throwing-000000001', name: 'dpad', args: { key: 'up' } });
  assert.equal(terminal.phase, 'failed');
  assert.equal(terminal.code, 'internal');
}

// Every documented command family has a handler.
for (const name of ['dpad', 'transport', 'seek', 'seek-to', 'open', 'set-audio-preset', 'set-subtitle', 'navigate-to-screen', 'scroll', 'set-volume', 'set-mute']) {
  const harness = createHarness({ playing: true, queueLength: 1 });
  assert.ok(control.createDispatcher({ adapters: {}, sendAck: () => {} }).commandNames.includes(name), `handler for ${name}`);
}

console.log('BeanHouseTV app-control dispatch, idempotency, hello and telemetry contracts passed');
