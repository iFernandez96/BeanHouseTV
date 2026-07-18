'use strict';

const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('node:vm');

const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'app.css'), 'utf8');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const renderModule = require('../js/subtitle-render.js');
const cacheModule = require('../js/subtitle-cache.js');

// --- Load order: the render module must exist before the player uses it. ---
assert(html.includes('js/subtitle-render.js'), 'render module must ship in index.html');
assert(html.indexOf('js/subtitle-render.js') < html.indexOf('js/app.js'), 'render module must load before app.js');

// --- AVPlay hands cue text to the app: the listener and a render surface must exist. ---
assert(app.includes('onsubtitlechange:function(duration,text){if(playbackId!==attemptId)return;renderSubtitleCue(duration,text);}'),
  'setListener must register onsubtitlechange guarded by the playback attempt');
assert(app.includes('id="player-subtitle"'), 'player markup must contain the cue overlay element');
assert(css.includes('.player-subtitle-layer'), 'cue overlay must be styled for 10-ft viewing');
assert(css.includes('.player-subtitle-layer[hidden]{display:none}'), 'empty cue overlay must not paint');

// --- Cue lifecycle: stale text must clear across seek, buffering, suspend, stop, track change. ---
assert(/function commitSeek\(\)\{[^]*?clearSubtitleCue\('seek'\)/.test(app), 'timeline seek must clear the cue');
assert(/function seekBy\(delta\)\{[^]*?clearSubtitleCue\('seek'\)/.test(app), 'relative seek must clear the cue');
assert(app.includes("clearSubtitleCue('buffering')"), 'rebuffering must clear the cue');
assert(app.includes("clearSubtitleCue('suspend')"), 'suspend must clear the cue');
assert(app.includes("clearSubtitleCue('restore')"), 'restore must clear the stale cue');
assert(app.includes("resetSubtitleCue('stop')"), 'terminal playback paths must reset cue state');
assert(app.includes("resetSubtitleCue('off')"), 'subtitles-off must reset cue state');
assert(app.includes("resetSubtitleCue('track_change')"), 'track changes must reset cue state');
assert(app.includes("resetSubtitleCue('open')"), 'a new playback attempt must start with clean cue state');

// --- Suspend/restore must re-attach the external subtitle path (firmware drops it). ---
assert(app.includes("attachExternalSubtitlePath(restorePath,'restore')"), 'restore must re-attach the external subtitle path');
assert(app.includes("'external_subtitle_reattached'"), 'restore re-attach must be observable in Diagnostics');

// --- Failure visibility: detected-but-unusable subtitles must not fail silently. ---
assert(app.includes("'external_subtitle_attach_failed'"), 'attach failures must log a structured WARN');
assert(app.includes('Subtitles unavailable. The TV rejected the subtitle file path.'), 'user selection failures must surface a toast');
assert(app.includes('Subtitles unavailable. Video continues without them.'), 'initial selection failure with detected tracks must surface a toast');
assert(app.includes("'subtitle_cue_first_rendered'"), 'first rendered cue must be observable in Diagnostics');

// --- Behavior: cue helpers render sanitized text into the overlay and clear it. ---
{
  const start = app.indexOf('  function subtitleCueElement()');
  const end = app.indexOf('  function openAvplay(uri,item){', start);
  assert(start >= 0 && end > start, 'expected cue helper source');
  const logs = [];
  const warns = [];
  let timerFn = null;
  const clock = { value: 0 };
  const element = {
    hidden: true,
    attrs: {},
    span: { innerHTML: '' },
    querySelector(selector) { return selector === 'span' ? this.span : null; },
    setAttribute(name, value) { this.attrs[name] = value; }
  };
  const context = {
    subtitleCueState: null, subtitleCueTimer: null, subtitleCueRenderCount: 0,
    externalSubtitlePos: -1,
    window: { BeanHouseSubtitleRender: renderModule },
    document: { getElementById: id => (id === 'player-subtitle' ? element : null) },
    playbackLog(level, event, detail) { logs.push({ level, event, detail }); },
    playbackWarn(key, event, detail, error) { warns.push({ key, event, detail, error }); },
    setTimeout(fn) { timerFn = fn; return 7; },
    clearTimeout() {},
    Date: { now: () => clock.value }, Math, String, Number,
    webapis: { avplay: { setExternalSubtitlePath() { throw new Error('unused here'); } } }
  };
  vm.createContext(context);
  vm.runInContext(app.slice(start, end) +
    '\nthis.hooks={render:renderSubtitleCue,clear:clearSubtitleCue,reset:resetSubtitleCue};', context);

  context.hooks.render(2000, '<i>Hello</i>\nWorld & "co" <font color="red">!</font>');
  assert.equal(element.hidden, false, 'a rendered cue must reveal the overlay');
  assert.equal(element.span.innerHTML, '<i>Hello</i><br>World &amp; &quot;co&quot; !');
  assert.equal(logs.filter(entry => entry.event === 'subtitle_cue_first_rendered').length, 1,
    'the first cue must log once for Diagnostics');

  context.hooks.render(2000, 'Second cue');
  assert.equal(logs.filter(entry => entry.event === 'subtitle_cue_first_rendered').length, 1,
    'later cues must not spam the log');

  assert.equal(typeof timerFn, 'function', 'a cue must arm its expiry timer');
  clock.value = 2001;
  timerFn();
  assert.equal(element.hidden, true, 'an expired cue must hide the overlay');
  assert.equal(element.span.innerHTML, '', 'an expired cue must empty the overlay');

  context.hooks.render(2000, 'Visible');
  context.hooks.render(2000, '   ');
  assert.equal(element.hidden, true, 'an empty firmware cue must clear the overlay');

  context.hooks.render(2000, 'Visible again');
  context.hooks.clear('seek');
  assert.equal(element.hidden, true, 'seek must clear the visible cue');

  context.hooks.reset('track_change');
  context.hooks.render(2000, 'New track cue');
  assert.equal(logs.filter(entry => entry.event === 'subtitle_cue_first_rendered').length, 2,
    'a reset must re-arm the first-cue diagnostic for the next selection');
}

// --- Behavior: the attach helper walks raw -> file:// and reports failures. ---
{
  const start = app.indexOf('  function attachExternalSubtitlePath(');
  const end = app.indexOf('  function openAvplay(uri,item){', start);
  assert(start >= 0 && end > start, 'expected attach helper source');
  function makeContext(accept) {
    const attach = [];
    const logs = [];
    const warns = [];
    const context = {
      window: { BeanHouseSubtitleRender: renderModule },
      playbackLog(level, event, detail) { logs.push({ level, event, detail }); },
      playbackWarn(key, event, detail, error) { warns.push({ key, event, detail, error }); },
      String,
      webapis: { avplay: { setExternalSubtitlePath(value) {
        attach.push(value);
        if (!accept(value)) throw new Error('rejected');
      } } }
    };
    vm.createContext(context);
    vm.runInContext(app.slice(start, end) + '\nthis.attach=attachExternalSubtitlePath;', context);
    return { context, attach, logs, warns };
  }

  const happy = makeContext(() => true);
  const applied = happy.context.attach('/opt/usr/app-content/movie.srt', 'open');
  assert.equal(applied.form, 'raw', 'the raw absolute path form must be tried first');
  assert.equal(JSON.stringify(happy.attach), JSON.stringify(['/opt/usr/app-content/movie.srt']));
  assert.equal(happy.logs.length, 0, 'a first-try success must not log fallback noise');

  const fallback = makeContext(value => /^file:\/\//.test(value));
  const fell = fallback.context.attach('/opt/usr/app-content/movie.srt', 'select');
  assert.equal(fell.form, 'file_uri', 'a rejected raw path must fall back to the file:// URI');
  assert.equal(JSON.stringify(fallback.attach), JSON.stringify(['/opt/usr/app-content/movie.srt', 'file:///opt/usr/app-content/movie.srt']));
  assert.equal(fallback.logs.filter(entry => entry.event === 'external_subtitle_path_fallback').length, 1);

  const broken = makeContext(() => false);
  const failed = broken.context.attach('/opt/usr/app-content/movie.srt', 'select_user');
  assert.equal(failed, null, 'total rejection must return null');
  const warn = broken.warns.filter(entry => entry.event === 'external_subtitle_attach_failed')[0];
  assert(warn, 'total rejection must emit one structured WARN');
  assert.equal(JSON.stringify(warn.detail.attempts.map(attempt => attempt.form)), JSON.stringify(['raw', 'file_uri']),
    'the WARN must name every path form tried');
}

// --- Behavior: the cache normalizes downloaded files between download and inspect. ---
{
  const order = [];
  const files = new Map();
  const sample = '1\n00:00:01,000 --> 00:00:02,000\nHello\n';
  const adapter = {
    async download(url, root, name) {
      order.push('download');
      const filePath = `${root}/${name}`;
      files.set(filePath, { sample: '﻿' + sample.replace(/\n/g, '\r\n'), size: 64 });
      return { path: filePath, contentType: 'text/plain' };
    },
    async normalize(filePath) {
      order.push('normalize');
      const entry = files.get(filePath);
      const result = renderModule.normalizeSubtitleText(entry.sample);
      entry.sample = result.text;
      return result.changed;
    },
    async inspect(filePath) {
      order.push('inspect');
      const entry = files.get(filePath);
      return { size: entry.size, sample: entry.sample, complete: true };
    },
    async remove(filePath) { files.delete(filePath); },
    async localUri(filePath) { order.push('localUri'); return filePath; }
  };
  const store = { data: {}, getItem(key) { return this.data[key] || null; }, setItem(key, value) { this.data[key] = value; } };
  const cache = cacheModule.create({ adapter, store });
  cache.prepare({ name: 'Movie.srt', url: 'http://sender/subtitle?path=Movie.srt&x=.srt', playbackPath: 'http://sender/Movie.srt' })
    .then(result => {
      assert.deepEqual(order.slice(0, 3), ['download', 'normalize', 'inspect'],
        'normalization must run after download and before validation');
      assert(result.path.includes('wgt-private/beanhouse-subtitles/'), 'cache path must stay in the private root');
    })
    .then(async () => {
      // A failing normalize step must not break subtitle preparation.
      const order2 = [];
      const adapter2 = {
        ...adapter,
        async download(url, root, name) {
          order2.push('download');
          const filePath = `${root}/${name}`;
          files.set(filePath, { sample, size: 64 });
          return { path: filePath, contentType: 'text/plain' };
        },
        async normalize() { order2.push('normalize'); throw new Error('filesystem denied'); },
        async inspect(filePath) { order2.push('inspect'); const entry = files.get(filePath); return { size: entry.size, sample: entry.sample, complete: true }; }
      };
      const cache2 = cacheModule.create({ adapter: adapter2, store: { getItem: () => null, setItem() {} } });
      const result2 = await cache2.prepare({ name: 'Other.srt', url: 'http://sender/subtitle?path=Other.srt&y=.srt', playbackPath: 'http://sender/Other.srt' });
      assert.deepEqual(order2.slice(0, 3), ['download', 'normalize', 'inspect']);
      assert(result2.path, 'a failed normalize step must not block preparation');
    })
    .then(() => console.log('subtitle display contract passed'))
    .catch(error => { console.error(error); process.exit(1); });
}
