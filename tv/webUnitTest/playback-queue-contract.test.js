'use strict';

const assert = require('assert');
const fs = require('fs');

const source = fs.readFileSync(require.resolve('../js/app.js'), 'utf8');
const html = fs.readFileSync(require.resolve('../index.html'), 'utf8');

assert(source.includes("loadJson('beanhouse:playback-queue'"));
assert(source.includes("loadJson('beanhouse:transfer-queue'"));
assert(source.includes("safeStoreJson('beanhouse:playback-queue',playbackQueue)"));
assert(source.includes('function ensureLocalMediaId(item)'));
assert(source.includes("ref.mediaKey='local:'+ref.mediaId"));
assert(source.includes("remoteMediaKey(sourceId,sourcePath)"));
assert(source.includes("sourcePath=String(entry.path||entry.doc||'')"));
assert(!/function mediaIdentity\(item\)\{[^}]*remoteUrl\|\|item\.path/.test(source), 'durable identity must not prefer locator URLs or paths');

for (const label of ['Play now', 'Play all', 'Shuffle', 'Up Next', 'Previous', 'Next', 'Repeat: Off', 'Repeat: All', 'Repeat: One']) {
  assert(source.includes(label), `missing queue action: ${label}`);
}
for (const choice of ['play', 'next', 'add']) assert(source.includes(`data-source-choice="${choice}"`), `missing source queue choice: ${choice}`);
assert(!source.includes("var complete=remoteSourceId!==null&&!remoteOffset&&!remoteHasMore&&videos.length"), 'source Play all must remain reachable in paged folders');
assert(source.includes('function collectRemoteSourceQueue(shuffle,button)'));
assert(source.includes("viewPart='&media=videos"), 'Play all must request the complete video-only source view');
assert(source.includes('maxItems=500'), 'Play all collection must respect the persisted queue bound');
assert(source.includes("Playing the first 500 videos. Up Next holds 500 at most."), 'a capped Play all request must be explicit to the viewer');
assert(source.includes('requested_total:total,collected:videos.length,truncated:!!summary.truncated'), 'completion telemetry must distinguish requested and collected videos');
assert(source.includes("source_context_load_completed"));
assert(source.includes("source_context_load_failed"));
assert(source.includes("source_context_load_canceled"));
assert(source.includes("collectRemoteSourceQueue(false,button)"));
assert(source.includes("collectRemoteSourceQueue(true,button)"));
assert(source.includes('data-queue-control='));
assert(source.includes("keys=['queueControl','queueCommand'"));
assert(source.includes("track-option:not([disabled])"), 'D-pad menu navigation must skip disabled controls');
assert(html.includes('data-route="queue"'));

assert(source.includes('function startQueueCountdown'));
assert(source.includes('data-queue-countdown="cancel"'));
assert(source.includes("queueAdvanceTimer=setTimeout(start,5000)"));
assert(source.includes("cancelQueueAdvance('modal_closed')"));
assert(source.includes("updatePlaybackQueue(queueComplete(playbackQueue,repeatMode),'completed'"));
assert(source.includes("safeStoreText('beanhouse:repeat-mode',repeatMode)"));
assert(source.includes("if(action==='previous')playAdjacentQueue('previous')"));
assert(source.includes("if(action==='next')playAdjacentQueue('next')"));
assert(source.includes("if(action==='repeat')cycleRepeatMode()"));
assert(source.includes('data-player-queue="'+"'"+'+escapeHtml(item.queueId)+\':play"'), 'player queue must expose Play now for every upcoming item');
assert(source.includes("if(action==='play'){var context=playerContext;stopPlayback(false);playerContext=context;updatePlaybackQueue(queuePromote(playbackQueue,queueId)"));
assert(source.includes('function showPlayerInfoMenu'));
assert(source.includes("if(action==='info')showPlayerInfoMenu()"));
assert(!source.includes('playerSequence'), 'ephemeral page sequence must not drive queue completion');

for (const action of ['retry', 'skip', 'remove']) {
  assert(source.includes(`data-queue-failure="${action}"`), `unavailable-item recovery missing ${action}`);
}
assert(source.includes("if(failedItem)playMedia(failedItem,true,false)"), 'non-queue failures must retry their captured item');
assert(source.includes("saveRemotePlaybackState(mediaKey,{position:0,duration:finished.duration,watched:true"));
assert(source.includes('finished.position=0;finished.watched=true'));
assert(source.includes('recoverPlaybackQueue(normalizePlaybackQueue'));

console.log('BeanHouseTV playback queue source contracts passed');
