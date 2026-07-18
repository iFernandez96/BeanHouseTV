'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const render = require('../js/subtitle-render.js');

const source = fs.readFileSync(require.resolve('../js/app.js'), 'utf8');
const css = fs.readFileSync(require.resolve('../css/app.css'), 'utf8');

// Pure tier→px mapping: fixed 1080p tiers, medium is the historical 40px so
// the default renders exactly like the pre-setting builds.
assert.deepEqual(render.SUBTITLE_SIZE_TIERS, ['small', 'medium', 'large', 'huge']);
assert.equal(render.DEFAULT_SUBTITLE_SIZE, 'medium');
assert.equal(render.subtitleSizePx('small'), 28);
assert.equal(render.subtitleSizePx('medium'), 40);
assert.equal(render.subtitleSizePx('large'), 54);
assert.equal(render.subtitleSizePx('huge'), 68);
assert.equal(render.subtitleSizePx('gigantic'), 40, 'junk degrades to the default, never to NaN styling');
assert.equal(render.subtitleSizePx(undefined), 40);
assert.equal(render.normalizeSubtitleSize('LARGE'), 'large', 'tier names are case-insensitive');
assert.equal(render.subtitleSizeLabel('huge'), 'Huge');
assert.equal(render.subtitleSizeLabel('bogus'), 'Medium');

// pct is the control-panel unit (av-state sizePct, relative to medium=100):
// every tier round-trips through its own pct, and arbitrary pct values snap
// to the nearest tier.
assert.equal(render.subtitleSizePct('medium'), 100);
for (const tier of render.SUBTITLE_SIZE_TIERS) assert.equal(render.normalizeSubtitleSize(render.subtitleSizePct(tier)), tier, `pct round trip for ${tier}`);
assert.equal(render.normalizeSubtitleSize(115), 'medium');
assert.equal(render.normalizeSubtitleSize(120), 'large');
assert.equal(render.normalizeSubtitleSize('170'), 'huge', 'numeric strings count as pct');
assert.equal(render.normalizeSubtitleSize(0), 'medium', 'non-positive pct degrades to the default');

// Live styling contract: the cue span reads the custom property with the
// medium fallback, and the outline shadow is em-based so it scales with the
// text instead of thinning out at Huge.
const cueSpan = css.match(/\.player-subtitle-layer span\{[^}]*\}/);
assert(cueSpan, 'expected the cue span rule');
assert(cueSpan[0].includes('font-size:var(--subtitle-size,40px)'));
assert(/text-shadow:[^;}]*em/.test(cueSpan[0]), 'the cue outline must scale with the font size');
assert(!/text-shadow:[^;}]*px/.test(cueSpan[0]), 'no fixed-px shadow lengths survive');

// Source contracts: a guarded global scalar (universal preference, not
// per-item), a menu entry beside Subtitles, and live application on player
// open plus on change.
assert(source.includes("safeStoreText('beanhouse:subtitle-size',size.tier)"));
assert(source.includes("localStorage.getItem('beanhouse:subtitle-size')"));
const settingsMenu = source.slice(source.indexOf('function showPlayerSettingsMenu('), source.indexOf('function bindPlayerActions('));
const subtitlesAt = settingsMenu.indexOf('data-player-setting="subtitles"');
const sizeAt = settingsMenu.indexOf('data-player-setting="subtitle-size"');
assert(subtitlesAt >= 0 && sizeAt > subtitlesAt, 'the Subtitle Size entry sits next to Subtitles');
assert(source.includes("if(action==='subtitle-size')openSubtitleSizeMenu();"));
assert(source.includes('function openSubtitleSizeMenu()'));
assert(source.includes("el.style.setProperty('--subtitle-size',currentSubtitleSize().px+'px')"));
const openPlayerBlock = source.slice(source.indexOf('function openPlayer('), source.indexOf('function cancelQueueAdvance('));
assert(openPlayerBlock.includes('bindPlayerActions();syncSubtitleSizeStyle();'), 'the saved size applies as soon as the overlay exists');

// Behavior of the persistence helpers, executed from the real source with
// the real render module behind them.
function createSizeHarness(options) {
  options = options || {};
  const stored = new Map(Object.entries(options.storage || {}));
  const styles = {};
  const logs = [];
  const overlay = { style: { setProperty(name, value) { styles[name] = value; } } };
  const context = {
    window: { BeanHouseSubtitleRender: render },
    document: { getElementById: id => (id === 'player-subtitle' && !options.noOverlay ? overlay : null) },
    localStorage: { getItem: key => (stored.has(key) ? stored.get(key) : null) },
    safeStoreText(key, value) { stored.set(key, String(value)); return true; },
    playbackLog(level, event, detail) { logs.push({ level, event, detail }); }
  };
  const start = source.indexOf('  function subtitleCueElement(');
  const end = source.indexOf('  function getSubtitleCueState(', start);
  assert(start >= 0 && end > start, 'expected the subtitle size helper block');
  vm.runInNewContext(source.slice(start, end) + '\nthis.hooks={currentSubtitleSize:currentSubtitleSize,applySubtitleSize:applySubtitleSize,syncSubtitleSizeStyle:syncSubtitleSizeStyle};', context);
  return { hooks: context.hooks, stored, styles, logs };
}

// Default: nothing stored reads as medium/40px/100pct — unchanged behavior.
{
  const { hooks } = createSizeHarness();
  // JSON compare: vm-context objects carry a foreign Object prototype.
  assert.deepEqual(JSON.parse(JSON.stringify(hooks.currentSubtitleSize())), { tier: 'medium', px: 40, pct: 100, label: 'Medium' });
}

// Persistence round trip: applying a tier stores it, rescales the visible
// overlay immediately, and reads back identically (also across pct input,
// the future control-panel command form).
{
  const { hooks, stored, styles, logs } = createSizeHarness();
  assert.deepEqual(JSON.parse(JSON.stringify(hooks.applySubtitleSize('huge'))), { tier: 'huge', px: 68, pct: 170, label: 'Huge' });
  assert.equal(stored.get('beanhouse:subtitle-size'), 'huge');
  assert.equal(styles['--subtitle-size'], '68px', 'the change lands on the overlay without a restart');
  assert.equal(hooks.currentSubtitleSize().tier, 'huge');
  assert.equal(logs[0].event, 'subtitle_size_selected');
  assert.equal(logs[0].detail.size_pct, 170);
  assert.equal(hooks.applySubtitleSize(70).tier, 'small', 'pct input snaps to a tier');
  assert.equal(stored.get('beanhouse:subtitle-size'), 'small');
}

// The saved value drives the overlay on player open, and a missing overlay
// (setting applied outside playback) never throws.
{
  const { hooks, styles } = createSizeHarness({ storage: { 'beanhouse:subtitle-size': 'large' } });
  hooks.syncSubtitleSizeStyle();
  assert.equal(styles['--subtitle-size'], '54px');
}
{
  const { hooks, stored } = createSizeHarness({ noOverlay: true });
  assert.equal(hooks.applySubtitleSize('large').px, 54);
  assert.equal(stored.get('beanhouse:subtitle-size'), 'large', 'persists even with no player on screen');
}

console.log('BeanHouseTV subtitle size mapping, persistence and menu contracts passed');
