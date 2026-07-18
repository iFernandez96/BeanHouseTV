'use strict';

// Wiring contract for the app-control plane inside app.js: the remoteKey()
// extraction (phone and physical remote share one path), the socket hooks,
// the tvaudiocontrol privilege probe, the telemetry hooks, and the seek-to
// coalescing — the avplay-touching parts run from the real source in a vm.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(require.resolve('../js/app.js'), 'utf8');
const config = fs.readFileSync(require.resolve('../config.xml'), 'utf8');
const html = fs.readFileSync(require.resolve('../index.html'), 'utf8');
const appVersion = (config.match(/<widget[^>]*\sversion="([0-9.]+)"/) || [])[1];
const fixturesDir = path.join(__dirname, '..', 'docs', 'control-panel', 'fixtures');
function fixture(name) { return JSON.parse(fs.readFileSync(path.join(fixturesDir, name + '.json'), 'utf8')); }

// --- Privilege + load order ---------------------------------------------------
assert(config.includes('<tizen:privilege name="http://tizen.org/privilege/tv.audio"/>'), 'tv.audio privilege for tvaudiocontrol');
assert(/version="[0-9]+\.[0-9]+\.[0-9]+"/.test(config), 'widget has a semver version');
assert(html.indexOf('js/app-control.js') >= 0 && html.indexOf('js/app-control.js') < html.indexOf('js/app.js'), 'app-control.js loads before app.js');

// --- remoteKey() extraction: one path for DOM keydown and the phone -----------
assert(source.includes('function remoteKey(keyCode)'), 'remoteKey(keyCode) extracted from the keydown listener');
assert(source.includes('function handleBack()'), 'the back cascade is extracted');
const keydown = source.slice(source.indexOf("document.addEventListener('keydown'"), source.indexOf('// --- App-level control plane'));
assert(keydown.includes('repeatedRemoteKey(event)'), 'the physical-remote repeat debounce stays on the DOM path only');
assert(keydown.includes('handlePlayerKey(event)'), 'playing keys still carry the real event');
assert(keydown.includes('remoteKey(event.keyCode)'), 'the DOM listener drives the shared remoteKey path');
assert(!source.includes('repeatedRemoteKey({keyCode'), 'programmatic commands are never debounced');

{
  // Execute remoteKey/handleBack from the real source against a stub DOM.
  const start = source.indexOf('  function handleBack()');
  const end = source.indexOf("  document.addEventListener('keydown'", start);
  assert(start >= 0 && end > start, 'expected the handleBack/remoteKey block');
  const calls = [];
  let photoActive = false;
  const context = {
    playing: false, route: 'library', remoteSourceId: null,
    modalRoot: { innerHTML: '' },
    document: { activeElement: { click: () => calls.push(['click']) }, querySelector: () => ({ focus: () => calls.push(['focus-home']) }) },
    photoViewerActive: () => photoActive,
    handlePhotoKey: event => calls.push(['photo', event.keyCode]),
    setPhotoActive: value => { photoActive = value; },
    handlePlayerKey: event => calls.push(['player', event.keyCode]),
    focusMove: direction => calls.push(['focusMove', direction]),
    logHotPath: () => {},
    closeModal: () => calls.push(['closeModal']),
    returnToLibraryItem: () => calls.push(['detailsBack']),
    sourceBack: () => calls.push(['sourceBack']),
    render: target => calls.push(['render', target]),
    confirmExit: () => calls.push(['confirmExit'])
  };
  vm.runInNewContext(source.slice(start, end) + '\nthis.hooks={remoteKey:remoteKey,handleBack:handleBack};', context);
  const { remoteKey } = context.hooks;
  remoteKey(37); remoteKey(38); remoteKey(39); remoteKey(40);
  assert.deepEqual(calls.splice(0), [['focusMove', 'left'], ['focusMove', 'up'], ['focusMove', 'right'], ['focusMove', 'down']], 'dpad arrows -> focusMove, same as the physical remote');
  remoteKey(13);
  assert.deepEqual(calls.splice(0), [['click']], 'enter -> native activation of the focused control');
  remoteKey(10009);
  assert.deepEqual(calls.splice(0), [['render', 'home'], ['focus-home']], 'back off-home -> render(home), the existing cascade');
  context.modalRoot.innerHTML = '<div/>';
  remoteKey(10009);
  assert.deepEqual(calls.splice(0), [['closeModal']], 'back with a modal open -> closeModal, cascade order intact');
  context.modalRoot.innerHTML = '';
  context.route = 'home';
  remoteKey(10009);
  assert.deepEqual(calls.splice(0), [['confirmExit']], 'back on home -> confirm exit');
  context.playing = true;
  remoteKey(39);
  assert.deepEqual(calls.splice(0), [['player', 39]], 'while playing every key rides handlePlayerKey — identical to the remote');
  // Photo viewer (cycle-7 photos): when the #photo viewer is up it owns every
  // key — before the player path, same for phone and physical remote.
  context.setPhotoActive(true);
  remoteKey(39); remoteKey(10009);
  assert.deepEqual(calls.splice(0), [['photo', 39], ['photo', 10009]], 'photo viewer intercepts keys ahead of the player');
  context.setPhotoActive(false);
  context.playing = false;
}

// --- seek-to coalescing (fixture 27) -------------------------------------------
{
  const start = source.indexOf('  function commitSeek()');
  const end = source.indexOf('  function showPlayerInfoMenu(');
  assert(start >= 0 && end > start, 'expected the commitSeek/seekToMs block');
  const golden = fixture('seek-to-coalesce');
  const seeks = [];
  const timers = new Map();
  let timerId = 0;
  const context = {
    playing: true, playbackId: 'attempt-1', playerItem: { duration: 5400000 }, playbackStage: 'playing',
    scrubTarget: null, scrubWasPlaying: false, seekTimer: null, hotPathLogsEnabled: false, subtitleDelayMs: 0,
    webapis: { avplay: {
      getDuration: () => 5400000,
      getState: () => 'PLAYING',
      getCurrentTime: () => 100000,
      pause: () => {},
      play: () => {},
      seekTo: (target, done) => { seeks.push(target); if (done) done(); }
    } },
    setTimeout: (fn, ms) => { timerId += 1; timers.set(timerId, { fn, ms }); return timerId; },
    clearTimeout: id => { timers.delete(id); },
    clearSubtitleCue: () => {},
    playbackPosition: () => 100000,
    playbackLog: () => {}, playbackWarn: () => {},
    updatePlayerUi: () => {}, revealPlayerControlsPreservingSelection: () => {}, resetControlsTimer: () => {},
    playbackControllable: () => true, notePlaybackNotControllable: () => {},
    clampSeekTargetMs: (target, duration) => Math.max(0, duration > 0 ? Math.min(target, duration - 1000) : target)
  };
  vm.runInNewContext(source.slice(start, end) + '\nthis.hooks={seekToMs:seekToMs};', context);
  const returned = golden.frames.map(frame => context.hooks.seekToMs(frame.args.positionMs));
  assert.deepEqual(returned, [300000, 600000, 900000], 'each seek-to returns its committed target for the ack');
  assert.equal(timers.size, 1, 'earlier seek-to timers are superseded (last writer wins)');
  const pending = timers.values().next().value;
  assert.equal(pending.ms, 280, 'seek-to rides the same 280ms commitSeek debounce as manual scrubbing');
  pending.fn();
  assert.deepEqual(seeks, [golden.expect.lastWins], 'one commitSeek, last target wins');
  assert.equal(seeks.length, golden.expect.commitSeeks);
}

// --- Socket + capability wiring ------------------------------------------------
assert(source.includes("if(msg.type==='app-command')dispatchAppCommand(msg);"), 'app-command joins the onmessage chain');
assert(source.includes("sendAppHello('register')"), 'app-hello right after register');
assert(source.includes("if(String(msg.role||'')==='sender')sendAppHello('peer-ready')"), 'app-hello re-broadcast on every sender peer-ready');
assert(source.includes('audioPreset:true,subtitleSize:true,volume:appVolumeAvailable'), '0.6.2 advertises shipped presets + subtitle size; volume tracks the runtime probe');
assert(source.includes("appControl.buildHello({appVersion:'"+appVersion+"'"), 'hello carries the real app version ('+appVersion+')');

// --- tvaudiocontrol probe + volume plumbing -------------------------------------
assert(source.includes('tvaudiocontrol_probe'), 'the startup probe logs to diagnostics');
assert(source.includes('typeof tizen.tvaudiocontrol'), 'the probe records typeof tizen.tvaudiocontrol');
assert(source.includes('audio.getVolume()'), 'the probe attempts a real getVolume readback');
assert(source.includes('fall back to the Samsung remote-key channel'), 'the fallback note is logged when tvaudiocontrol is unavailable');
assert(source.includes('setVolumeChangeListener'), 'external volume changes drive the volume telemetry channel');
assert(source.includes('audio.setVolume(level)'), 'set-volume uses absolute tizen.tvaudiocontrol.setVolume');
assert(source.includes('audio.setMute(!!muted)'), 'set-mute is absolute, not a toggle');

// --- Dispatch adapters map onto EXISTING functions ------------------------------
assert(source.includes('remoteKey:remoteKey'), 'dpad rides the extracted remoteKey');
assert(source.includes('photoActive||candidateCount>0'), 'the focusless photo surface remains a valid app-controller D-pad target');
assert(source.includes('hasFocusTargets:function(){return appControlDpadContext().acceptsDpad;}'), 'the dpad guard uses the shared surface-aware context');
assert(source.includes("goHome:function(){if(photoViewerActive())exitPhotoViewer('app-home');render('home')"), 'app-controller Home dismisses the focusless photo overlay before rendering Home');
assert(source.includes('focus_candidate_count:dpadContext?dpadContext.candidateCount:null'), 'ignored dpad diagnostics report the actual candidate count');
assert(source.includes("dispatch_target:dispatchTarget") && source.includes("dispatch_ms:Date.now()-dispatchStartedAt"), 'controller diagnostics report the selected surface and synchronous dispatch latency');
assert(source.includes("else if(terminal.phase==='applied')logEvent('INFO','appcontrol','command_applied'"), 'successful controller commands remain triageable without debug logging');
assert(source.includes('seekTo:seekToMs'), 'seek-to rides the thin seekToMs wrapper');
assert(source.includes('seekBy:function(delta){previewSeek(delta);}'), 'seek rides previewSeek');
assert(source.includes("setSubtitleOff:function(){return silenceInitialSubtitles('remote');}"));
assert(source.includes("setSubtitleExternal:function(index){return selectExternalSubtitle(index,'remote');}"));
assert(source.includes('applyAudioPresetSelection(preset)'), 'set-audio-preset maps to the REAL preset setter, not track selection');
assert(source.includes('applySubtitleSize(pct)'), 'set-subtitle sizePct maps to the shipped applySubtitleSize');
assert(source.includes("navigate:function(target){render(target);}"), 'navigate-to-screen rides render');
assert(source.includes('openMedia:appOpenMedia') && source.includes('playMedia(item,false,false)'), 'open rides playMedia');

// --- Telemetry producer hooks ----------------------------------------------------
assert(source.includes('setInterval(appControlTick,500)'), 'the producer shares the 500ms loop discipline');
assert(source.includes('positionTickDue()'), 'position ticks are gated to ~1Hz');
assert(source.includes('loadDevices();appControlScreenChanged();}'), 'render() emits the screen channel');
assert(source.includes('candidate_count:items.length});appControlScreenChanged();}'), 'focusMove() emits the screen channel');
assert(source.includes('appControlSyncChannels();}'), 'queue mutations emit the queue channel');
assert(source.includes('>=10000'), 'health heartbeats every 10s');
assert(source.includes('clearInterval(appControlTimer)'), 'orderly shutdown stops the producer');

console.log('BeanHouseTV app-control wiring, remoteKey extraction and seek coalescing contracts passed');
