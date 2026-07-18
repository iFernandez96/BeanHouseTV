'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.resolve(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'js', 'app.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'css', 'app.css'), 'utf8');

test('source cards preserve media kind and images bypass the video action dialog', () => {
  assert(app.includes('data-media-kind=') && app.includes("image?'image':'video'"));
  assert(app.includes("if(entry.type==='image'){openSourceMediaSession(entry,button,item);return;}"));
  assert(app.includes("limit=source&&source.type==='phone'?1:3"),
    'phone thumbnails must be paced instead of flooding its bounded HTTP worker pool');
  assert(app.includes('decorateSourceCards.generation===generation'),
    'stale thumbnail work must not paint a newer source page');
  assert(app.includes("mediaType:kind"), 'remote media must retain the catalog type');
  assert(app.includes("entry.type!=='directory'&&entry.type!=='image'"),
    'video Play all must not send images to AVPlay');
});

test('one ephemeral mixed session owns image/video/image navigation', () => {
  assert(app.includes('photoView.normalizeMediaShow'));
  assert(app.includes("photoSessionMode='mixed'"));
  assert(app.includes("if(item.type==='video')"));
  assert(app.includes("activateMixedSessionItem(origin||'advance')"));
  assert(app.includes("advanceMixedFromVideo(direction,direction==='previous'?-1:1)"));
  assert(app.includes("activateMixedSessionItem('video-complete')"));
});

test('mixed transitions guard stale playback and keep a thumbnail over AVPlay prepare', () => {
  assert(app.includes("cancelPendingMixedPlayback('mixed_image_open')"));
  assert(app.includes("if(playbackId!==attemptId)return"), 'stale AVPlay callbacks remain generation guarded');
  assert(app.includes('mixedTransitioning=true;stopPlayback(false);mixedTransitioning=false'));
  assert(app.includes('class="mixed-transition-art"'));
  assert(css.includes('.mixed-transition-art'));
});

test('ordinary Up Next remains separate from a mixed source session', () => {
  assert(app.includes('var savedQueue=playbackQueue;playbackQueue={version:2,current:null,items:[],history:[]}'));
  assert(app.includes('finally{playbackQueue=savedQueue;}'), 'temporary queue swaps must restore on throws');
  assert(app.includes('playMedia(item.media,true,true)'), 'mixed videos bypass persistent queue insertion');
  assert(app.includes("queueAction=mixed?'':'<button"), 'mixed playback should not expose the persistent queue');
});

test('failure exits cannot leak a hidden mixed session', () => {
  assert(app.includes("exitPhotoViewer('video-failure-back')"));
  assert(app.includes("exitPhotoViewer('video-failure-diagnostics')"));
  assert(app.includes("exitPhotoViewer('video-failure-prepare')"));
  assert(app.includes('photoLastFocus=findPlayerOrigin(mixedSessionContext)||photoLastFocus'));
});
