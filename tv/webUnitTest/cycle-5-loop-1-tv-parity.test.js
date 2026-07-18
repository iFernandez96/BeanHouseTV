'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');

const app = fs.readFileSync(require.resolve('../js/app.js'), 'utf8');
const cache = fs.readFileSync(require.resolve('../js/subtitle-cache.js'), 'utf8');
const homeRails = fs.readFileSync(require.resolve('../js/home-rails.js'), 'utf8');
const preparationRequests = fs.readFileSync(require.resolve('../js/preparation-request.js'), 'utf8');
const index = fs.readFileSync(require.resolve('../index.html'), 'utf8');
const parserCorpus = fs.readFileSync(require.resolve('./subtitle-parsing-mapping.test.js'), 'utf8');
const matrix = fs.readFileSync(require.resolve('../docs/cycle-5-loop-1-tv-parity.md'), 'utf8');

// The bounded remote-subtitle cache is visible and manageable from the same
// D-pad Settings surface as other playback/storage behavior.
for (const contract of [
  'function subtitleCacheSummary(cache)',
  'function clearSubtitleCache(button)',
  'function enhanceSubtitleCacheControls()',
  '<h2>Subtitles</h2>',
  'data-subtitle-cache-status role="status" aria-live="polite"',
  'data-subtitle-cache-action="clear"',
  "subtitleCacheClearing?'Clearing':'Clear'",
  "logEvent('INFO','player','subtitle_cache_clear_requested'",
  "logEvent('INFO','player','subtitle_cache_cleared'",
  "logEvent('WARN','player','subtitle_cache_clear_partial'",
  "logEvent('ERROR','player','subtitle_cache_clear_failed'",
  'enhanceNetworkDiagnosticsBase();enhanceSubtitleCacheControls()'
]) assert(app.includes(contract), `missing professional subtitle cache control: ${contract}`);

// Clear is honest and cannot remove the active subtitle or claim bytes that a
// failed filesystem deletion did not reclaim.
for (const contract of [
  'function clear(){',
  'entry.path!==activePath',
  'if(success){removed++;removedBytes+=Number(entry.size)||0;}else{failed++;failedBytes+=Number(entry.size)||0;}',
  'activeProtected:remaining.some(function(entry){return entry.path===activePath;})',
  'if(!success)failed++;return trim();',
  'overLimit:remaining.length>maxCount||bytes>maxBytes',
  'clear:clear',
  'function persist(){try{',
  'return true;}catch(ignore){return false;}',
  'return Promise.resolve(adapter.remove(entry.path)).then(function(){delete metadata.entries[entry.id];persist();return true;}).catch(function(){return false;});'
]) assert(cache.includes(contract), `missing truthful cache-clear contract: ${contract}`);
assert(app.includes('deleteFile(path,resolve,reject)')&&app.includes('tizen.filesystem.deleteFile(path,success,failure)'), 'TV adapter must surface bounded deletion failure');

for (const contract of [
  "loadJson('beanhouse:home-rail-clears',{})",
  'data-home-clear="'+"'",
  'function confirmHomeRailClear(rail)',
  'Videos and progress stay.',
  "safeStoreJson('beanhouse:home-rail-clears',next,true)",
  "logEvent('INFO','home','home_rail_cleared'",
  'focusHomeRail(rail)',
  'target===document||!target.dataset||!target.dataset.homeClear||target.disabled'
]) assert(app.includes(contract), `missing non-destructive Home clear contract: ${contract}`);
assert(index.includes('<script src="js/home-rails.js"></script>'), 'Home cutoff policy must load before app.js');
assert(index.includes('<script src="js/preparation-request.js"></script>'), 'Preparation request policy must load before app.js');
for (const contract of ['function normalizeState(raw,now)', 'function clear(state,rail,at,now)', 'function visibleAt(timestamp,cutoff)']) {
  assert(homeRails.includes(contract), `missing Home cutoff state policy: ${contract}`);
}

for (const contract of [
  'function preparationRequestFor(entry,item,intent,key,retry)',
  "if(source&&source.type==='phone')",
  'inputUrl=phoneMediaUrl(source,path,inputUrl)',
  "phone=sourceDevice&&sourceDevice.type==='phone'",
  "input_kind:phone?'url':'catalog'",
  'Reconnect the phone and share its media folder before preparing this queued video again.',
  "state:request.ok?'queued':'failed'",
  "logEvent('WARN','preparation','request_rejected'",
  "input_kind:request.kind"
]) assert(app.includes(contract), `missing source-aware preparation contract: ${contract}`);
for (const contract of ["mobile=!!(source&&source.type==='phone')", 'body.inputUrl=url;body.name=name;body.size=size', 'body.source=sourceId;body.path=path']) {
  assert(preparationRequests.includes(contract), `missing preparation body policy: ${contract}`);
}

// Preserve the newly expanded format/parser and video-sidecar mapping corpus.
for (const contract of [
  'supported subtitle formats validate representative real cue syntax',
  'headers without playable cues are rejected rather than cached as subtitles',
  'video-to-sidecar mapping is case-insensitive, exact-prefix bounded and tag aware',
  'mapping keeps same-title videos isolated across common episode and cut suffixes'
]) assert(parserCorpus.includes(contract), `subtitle parser/mapping corpus regressed: ${contract}`);

for (let index = 1; index <= 24; index += 1) {
  assert(matrix.includes(`C5TV-${String(index).padStart(2, '0')}`), `missing parity row ${index}`);
}
for (const id of ['C5TV-C1', 'C5TV-C2', 'C5TV-C3']) assert(matrix.includes(id));

console.log('BeanHouseTV Cycle 5 Loop 1 parity contracts passed');
