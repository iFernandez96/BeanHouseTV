'use strict';

const assert = require('assert');
const fs = require('fs');
const vm = require('vm');

const source = fs.readFileSync(require.resolve('../js/app.js'), 'utf8');

assert(source.includes("loadJson('beanhouse:track-preferences',{})"));
assert(source.includes('function preferredTrackIndex(tracks,type,key,language)'));
assert(source.includes('function preferredExternalSubtitleIndex(tracks,key,language)'));
assert(source.includes("localStorage.getItem('beanhouse:preferred-audio-language')"));
assert(source.includes("localStorage.getItem('beanhouse:preferred-subtitle-language')"));
assert(source.includes("persistTrackPreference({subtitleKind:'off'})"));
assert(source.includes("rememberTrackSelection('audio',tracks[next])"));
assert(source.includes("rememberTrackSelection('subtitles',textTracks[embedded])"));
assert(source.includes("rememberExternalSubtitle(track)"));
assert(source.includes('rememberSubtitleDelay(next)'));
assert(source.includes("tryExternal(external,'preference')"));
assert(source.includes("tryEmbedded(embedded,'language_preference')"));
assert(source.includes("webapis.avplay.setSelectTrack('TEXT',textTracks[embedded].index);webapis.avplay.setSilentSubtitle(false)"), 'manual embedded selection must unsilence the track after AVPlay accepts it');
assert(source.includes('if(!isFinite(subtitleDelayMs))'));
assert(source.includes('function activateInitialSubtitles()'), 'initial subtitle activation must have a post-playback lifecycle step');

const openPlayerSource = source.slice(source.indexOf('  function openPlayer('), source.indexOf('\n  function cancelQueueAdvance', source.indexOf('  function openPlayer(')));
assert(openPlayerSource.indexOf('webapis.avplay.play();') < openPlayerSource.indexOf('activateInitialSubtitles();'), 'embedded subtitles must be selected only after AVPlay enters PLAYING');

function track(type, index, language, codec) {
  return { type, index, extra_info: JSON.stringify({ track_lang: language, codec }) };
}

function createTrackHarness(options) {
  const values = new Map(Object.entries(options.storage || {}));
  const calls = [];
  const warnings = [];
  const logs = [];
  let avplayState = 'READY';
  const context = {
    audioTracks: [], textTracks: [], videoTracks: [], externalSubtitleTracks: [],
    audioTrackPos: 0, textTrackPos: -1, externalSubtitlePos: -1,
    preparedExternalSubtitlePos: options.preparedExternalSubtitlePos === undefined ? (options.external && options.external.length ? 0 : -1) : options.preparedExternalSubtitlePos,
    subtitleDelayMs: 0,
    activeCachedSubtitlePath: '', remoteSubtitleCache: null,
    subtitleCueState: null, subtitleCueTimer: null, subtitleCueRenderCount: 0,
    window: {}, showToast() {}, document: { getElementById: () => null },
    playerItem: { identity: 'movie', name: 'Movie', externalSubtitles: options.external || [] },
    playing: true,
    trackPreferences: JSON.parse(JSON.stringify(options.preferences || {})),
    localStorage: {
      getItem(key) { return values.has(key) ? values.get(key) : null; },
      setItem(key, value) { values.set(key, String(value)); }
    },
    safeStoreJson(key, value) {
      values.set(key, JSON.stringify(value));
      return true;
    },
    normalizeExternalSubtitles(items) { return Array.isArray(items) ? items.filter(Boolean) : []; },
    mediaIdentity(item) { return item.identity; },
    safeTrackExtra(item) { try { return JSON.parse(item.extra_info || '{}'); } catch (_) { return {}; } },
    playbackWarn(key, event, detail, error) { warnings.push({ key, event, detail, error }); },
    playbackLog(level, event, detail) { logs.push({ level, event, detail }); },
    updateTrackButtons() {}, markPlaybackStarted() {}, failPlayback(error) { throw error; },
    setTimeout(fn) { fn(); return 1; }, clearTimeout() {},
    webapis: { avplay: {
      getTotalTrackInfo() { return options.tracks; },
      getState() { return avplayState; },
      setSelectTrack(type, index) {
        calls.push({ method: 'select', type, index });
        if (options.failSelect && options.failSelect(type, index)) throw new Error('selection rejected');
      },
      setSilentSubtitle(value) {
        calls.push({ method: 'silent', value });
        if (options.failSilent && options.failSilent(value)) throw new Error('silence rejected');
      },
      setExternalSubtitlePath(path) {
        calls.push({ method: 'external', path });
        if (options.failExternal && options.failExternal(path)) throw new Error('external rejected');
      }
    } }
  };
  const start = source.indexOf('  function trackLanguage(track)');
  const end = source.indexOf('  function updateTrackButtons()', start);
  assert(start >= 0 && end > start, 'expected track initialization source');
  vm.runInNewContext(source.slice(start, end) + '\nthis.hooks={inspectTracks:inspectTracks,activateInitialSubtitles:activateInitialSubtitles,state:function(){return{audioTrackPos:audioTrackPos,textTrackPos:textTrackPos,externalSubtitlePos:externalSubtitlePos,preferences:trackPreferences};}};', context);
  context.hooks.inspectTracks();
  const callsBeforePlayback = calls.slice();
  avplayState = 'PLAYING';
  context.hooks.activateInitialSubtitles();
  return { calls, callsBeforePlayback, warnings, logs, state: context.hooks.state(), stored: values };
}

// Samsung only permits TEXT track switching in PLAYING/PAUSED for ordinary
// files. The READY inventory pass must not consume or clear a valid preference.
{
  const result = createTrackHarness({
    tracks: [track('AUDIO', 1, 'eng', 'aac'), track('TEXT', 10, 'eng', 'srt'), track('VIDEO', 20, '', 'h264')],
    preferences: { movie: { subtitleKind: 'embedded', subtitleKey: 'subtitles|eng|srt', subtitleLanguage: 'eng' } }
  });
  assert(!result.callsBeforePlayback.some(call => call.type === 'TEXT'), 'READY must only inventory embedded subtitles');
  assert(result.calls.some(call => call.type === 'TEXT' && call.index === 10), 'configured subtitle must activate after playback starts');
  assert.strictEqual(result.state.preferences.movie.subtitleKind, 'embedded');
}

// A rejected remembered audio track falls back to the default audio track and
// does not prevent the remembered subtitle track from being selected.
{
  const result = createTrackHarness({
    tracks: [track('AUDIO', 1, 'eng', 'aac'), track('AUDIO', 2, 'spa', 'aac'), track('TEXT', 10, 'eng', 'srt'), track('TEXT', 11, 'spa', 'srt'), track('VIDEO', 20, '', 'h264')],
    preferences: { movie: { audioKey: 'audio|spa|aac', audioLanguage: 'spa', subtitleKind: 'embedded', subtitleKey: 'subtitles|spa|srt', subtitleLanguage: 'spa' } },
    failSelect(type, index) { return type === 'AUDIO' && index === 2; }
  });
  assert.strictEqual(result.state.audioTrackPos, 0);
  assert.strictEqual(result.state.textTrackPos, 1);
  assert(result.calls.some(call => call.type === 'AUDIO' && call.index === 1), 'default audio fallback should be attempted');
  assert(result.calls.some(call => call.type === 'TEXT' && call.index === 11), 'subtitle setup should remain independent');
  assert.strictEqual(result.state.preferences.movie.audioKey, undefined);
  assert.strictEqual(result.state.preferences.movie.subtitleKind, 'embedded');
}

// A rejected remembered embedded subtitle is quarantined and falls through to
// the first working embedded track without disturbing successful audio setup.
{
  const result = createTrackHarness({
    tracks: [track('AUDIO', 1, 'eng', 'aac'), track('AUDIO', 2, 'spa', 'aac'), track('TEXT', 10, 'eng', 'srt'), track('TEXT', 11, 'spa', 'srt'), track('VIDEO', 20, '', 'h264')],
    preferences: { movie: { audioKey: 'audio|spa|aac', audioLanguage: 'spa', subtitleKind: 'embedded', subtitleKey: 'subtitles|spa|srt', subtitleLanguage: 'spa' } },
    failSelect(type, index) { return type === 'TEXT' && index === 11; }
  });
  assert.strictEqual(result.state.audioTrackPos, 1);
  assert.strictEqual(result.state.textTrackPos, 0);
  assert(result.calls.some(call => call.type === 'AUDIO' && call.index === 2));
  assert(result.calls.some(call => call.type === 'TEXT' && call.index === 10), 'default subtitle fallback should be attempted');
  assert.strictEqual(result.state.preferences.movie.subtitleKind, undefined);
  assert.strictEqual(result.state.preferences.movie.audioKey, 'audio|spa|aac');
}

// Default embedded failure can fall back to an external subtitle, while a
// rejected remembered external subtitle can independently fall back to an
// embedded language match.
{
  const external = [{ name: 'Movie.en.srt', label: 'English', language: 'eng', playbackPath: '/opt/usr/app-content/content/Videos/Movie.en.srt' }];
  const result = createTrackHarness({
    tracks: [track('AUDIO', 1, 'eng', 'aac'), track('TEXT', 10, 'eng', 'srt'), track('VIDEO', 20, '', 'h264')],
    external,
    failSelect(type, index) { return type === 'TEXT' && index === 10; }
  });
  assert.strictEqual(result.state.textTrackPos, -1);
  assert.strictEqual(result.state.externalSubtitlePos, 0);
  assert(result.calls.some(call => call.method === 'silent' && call.value === false));
}

{
  const external = [{ name: 'Movie.es.srt', label: 'Spanish', language: 'spa', playbackPath: '/opt/usr/app-content/content/Videos/Movie.es.srt' }];
  const result = createTrackHarness({
    tracks: [track('AUDIO', 1, 'eng', 'aac'), track('TEXT', 10, 'spa', 'srt'), track('VIDEO', 20, '', 'h264')],
    external,
    preparedExternalSubtitlePos: -1,
    avplayState: 'IDLE',
    preferences: { movie: { subtitleKind: 'external', subtitleKey: 'external|spa|movie.es.srt', subtitleLanguage: 'spa' } },
    failExternal(path) { return path === '/opt/usr/app-content/content/Videos/Movie.es.srt'; }
  });
  assert.strictEqual(result.state.externalSubtitlePos, -1);
  assert.strictEqual(result.state.textTrackPos, 0);
  assert(result.calls.some(call => call.type === 'TEXT' && call.index === 10));
  assert.strictEqual(result.state.preferences.movie.subtitleKind, undefined);
}

console.log('BeanHouseTV per-title and language-based track preference contracts passed');
