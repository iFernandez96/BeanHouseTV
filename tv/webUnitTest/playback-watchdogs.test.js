'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const source = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');

test('AVPlay prepare is bounded and canceled by either callback', () => {
  assert.match(source, /AVPLAY_PREPARE_TIMEOUT_MS=25000/);
  assert.match(source, /armPrepareWatchdog\(attemptId\);webapis\.avplay\.prepareAsync/);
  assert.match(source, /prepareAsync\(function\(\)\{if\(playbackId!==attemptId\)return;clearPrepareWatchdog\(\)/);
  assert.match(source, /function\(error\)\{if\(playbackId!==attemptId\)return;clearPrepareWatchdog\(\);failPlayback\(error\)/);
});

test('buffer watchdog advances only when the reported percentage advances', () => {
  assert.match(source, /AVPLAY_BUFFER_STALL_TIMEOUT_MS=15000/);
  assert.match(source, /onbufferingstart:function\(\)\{if\(playbackId!==attemptId\)return;[\s\S]*?armBufferWatchdog\(attemptId\)/);
  assert.match(source, /if\(percent>bufferProgressPercent\)\{bufferProgressPercent=percent;bufferProgressAt=now;armBufferWatchdog\(attemptId\);\}/);
  assert.match(source, /onbufferingcomplete:function\(\)\{if\(playbackId!==attemptId\)return;finishBufferSpan\('complete'\)/);
});

test('high-rate 4K streams receive a larger time-based AVPlay reservoir', () => {
  assert.match(source, /function playbackBufferPlan\(item\)/);
  assert.match(source, /highMotion\|\|highRate/);
  assert.match(source, /playSeconds:10,resumeSeconds:18,tier:'uhd_high'/);
  assert.match(source, /PLAYER_BUFFER_FOR_PLAY','PLAYER_BUFFER_SIZE_IN_SECOND',plan\.playSeconds/);
  assert.match(source, /PLAYER_BUFFER_FOR_RESUME','PLAYER_BUFFER_SIZE_IN_SECOND',plan\.resumeSeconds/);
  assert.match(source, /buffer_profile_selected/);
  assert.match(source, /configurePlaybackBuffer\(item\)/);
});

test('watchdog failures use classified, context-preserving recovery', () => {
  assert.match(source, /code:'AVPLAY_PREPARE_TIMEOUT'/);
  assert.match(source, /code:'AVPLAY_BUFFER_STALL'/);
  assert.match(source, /data-playback-failure="back">Back/);
  assert.match(source, /data-playback-failure="retry">Retry/);
  assert.match(source, /var context=playerContext,position=playbackPosition\(\)/);
  assert.match(source, /restorePlayerContext\(context,false\)/);
  assert.match(source, /showQueueUnavailable\(playbackQueue\.current,message\)/);
  assert.match(source, /playQueuedCurrent\(true\)/);
});

test('terminal cleanup invalidates outstanding playback watchdogs', () => {
  assert.match(source, /function cleanupFailedPlayback\(\)\{clearPlaybackWatchdogs\(\)/);
  assert.match(source, /outcome==='failure'\|\|outcome==='stream_completed'\|\|outcome==='stopped'\)clearPrepareWatchdog\(\)/);
  assert.match(source, /function openPlayer\(item,uri,attemptId\)\{clearPlaybackWatchdogs\(\)/);
});
