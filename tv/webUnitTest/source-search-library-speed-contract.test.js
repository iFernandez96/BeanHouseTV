'use strict';

const assert = require('assert');
const fs = require('fs');

const source = fs.readFileSync(require.resolve('../js/app.js'), 'utf8');
const assessment = fs.readFileSync(require.resolve('../docs/avplay-capabilities.md'), 'utf8');

assert(source.includes("remoteQuery?'&q='+encodeURIComponent(remoteQuery):''"));
assert(source.includes('function showRemoteSourceSearch()'));
assert(source.includes('No media found'));
assert(source.includes('Searching for “'));

assert(source.includes("librarySourceFilter=localStorage.getItem('beanhouse:source-filter')||'all'"));
assert(source.includes("libraryFolderFilter=localStorage.getItem('beanhouse:folder-filter')||'all'"));
assert(source.includes("librarySourceFilter!=='all'&&librarySource(item)!==librarySourceFilter"));
assert(source.includes("libraryFolderFilter!=='all'&&libraryFolder(item)!==libraryFolderFilter"));
assert(source.includes("data.libraryFacet='source'") || source.includes("dataset.libraryFacet='source'"));

assert(source.includes("externalSubtitles:subtitles"));
assert(source.includes("playbackPath:track.url"));
assert(source.includes('ref.externalSubtitles=normalizeExternalSubtitles(item.externalSubtitles)'));
assert(source.includes("attachExternalSubtitlePath(playbackPath,source==='user'?'select_user':'select')"), 'external selection must go through the path-form fallback chain');
assert(source.includes('track.localPlaybackPath||track.playbackPath'));

assert(source.includes('function cyclePlaybackSpeed()'));
assert(source.includes('webapis.avplay.setSpeed(next)'));
assert(source.includes("data-player-setting=\"speed\""));
assert(!source.includes("data-player=\"speed\""), 'speed belongs in More, not persistent playback chrome');
assert(assessment.includes('no chapter metadata API'));
assert(assessment.includes('no seek-preview frame or thumbnail-at-time API'));

console.log('BeanHouseTV source search, library grouping, subtitle, and speed contracts passed');
