'use strict';

const assert = require('assert');
const fs = require('fs');
const vm = require('vm');

const app = fs.readFileSync(require.resolve('../js/app.js'), 'utf8');
const cache = fs.readFileSync(require.resolve('../js/subtitle-cache.js'), 'utf8');
const html = fs.readFileSync(require.resolve('../index.html'), 'utf8');

assert(html.indexOf('js/subtitle-cache.js') < html.indexOf('js/app.js'), 'cache policy must load before player integration');
assert(app.includes("cacheRoot:'wgt-private/beanhouse-subtitles'"));
assert(app.includes("new tizen.DownloadRequest(url,root,fileName,'WIFI')"));
assert(app.includes("Number(received)>maxBytes||Number(total)>maxBytes"));
assert(app.includes("Subtitle download timed out."));
assert(app.includes("cache.prepare(track).then"));
assert(app.includes('track.cachedPath=result.path'));
assert(app.includes('track.localPlaybackPath=result.uri'), 'AVPlay must receive the cache adapter\'s resolved absolute local path');
assert(app.includes('function absoluteSubtitlePath(path,file)'));
assert(app.includes("if(value.charAt(0)==='/')return value"), 'the Download API absolute path must be preserved exactly');
assert(app.includes("uri.replace(/^file:\\/\\//i,'')"), 'filesystem URIs must be converted back to AVPlay absolute paths');
const absolutePathSource = app.slice(app.indexOf('  function absoluteSubtitlePath('), app.indexOf('\n  function createSubtitleCacheAdapter', app.indexOf('  function absoluteSubtitlePath(')));
const pathContext = { tizen: { filesystem: { toURI() { return 'file:///opt/usr/app-content/apps_rw/Beam/data/beanhouse-subtitles/Subtitle%20One.srt'; } } } };
vm.runInNewContext(`${absolutePathSource};this.absoluteSubtitlePath=absoluteSubtitlePath;`, pathContext);
assert.strictEqual(pathContext.absoluteSubtitlePath('/opt/usr/app-content/data/Subtitle.srt'), '/opt/usr/app-content/data/Subtitle.srt');
assert.strictEqual(pathContext.absoluteSubtitlePath('wgt-private/beanhouse-subtitles/Subtitle One.srt'), '/opt/usr/app-content/apps_rw/Beam/data/beanhouse-subtitles/Subtitle One.srt');
assert(app.includes("track.cacheState='preparing'"));
assert(app.includes("track.cacheState='failed'"));
assert(app.includes("Subtitles unavailable · video continues"));
assert(app.includes('preparePlaybackSubtitle(item,attemptId'));
assert(!app.includes("if(webapis.avplay.getState()!=='IDLE')return false"), 'a user must be able to switch to a different external subtitle during playback');
assert(app.includes("if(!playbackPath||playbackPath.charAt(0)!=='/')return false"));
assert(app.includes('webapis.avplay.setExternalSubtitlePath(path)'));
assert(app.indexOf('webapis.avplay.setExternalSubtitlePath(path)')<app.indexOf('webapis.avplay.prepareAsync('), 'external subtitle path must be attached while AVPlay is IDLE');
assert(app.includes('setActiveCachedSubtitle(track.cachedPath)'));
assert(app.includes('releaseActiveCachedSubtitle()'));
assert(app.includes("cache.prune().catch"));

for (const extension of ['srt', 'vtt', 'smi', 'sami', 'ass', 'ssa']) {
  assert(cache.includes(`${extension}:true`), `missing ${extension} policy`);
}
assert(cache.includes('if(pending[identity.id])return pending[identity.id]'));
assert(cache.includes('entry.path!==protectedPath'));
assert(cache.includes("store&&store.getItem(key)"));
assert(!cache.includes('fetch('), 'cache transport remains behind the mocked download/filesystem adapter');

console.log('BeanHouseTV remote subtitle cache integration contracts passed');
