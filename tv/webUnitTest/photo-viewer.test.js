'use strict';

// Photo viewer pure surfaces (IMAGE-VIEWING.md §2-§4, cycle-7 photo foundation):
// - photo-show payload normalization + the TV-authoritative session (list+index)
// - D-pad key policy and the one-layer Back rule
// - two-phase render plan + one decoded next-image prefetch memory discipline
// - photo telemetry frame + the app-control photo-show/photo-nav command contract

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const photo = require('../js/photo-view.js');
const control = require('../js/app-control.js');

function session(count, index) {
  const items = [];
  for (let i = 0; i < count; i++) items.push({ url: 'http://x/media?i=' + i, thumbnailUrl: 'http://x/thumb?i=' + i, name: 'p' + i + '.jpg' });
  return photo.createPhotoSession(photo.normalizePhotoShow({ items, index: index || 0, sessionId: 's1' }));
}

test('normalizePhotoShow accepts a list, a single push, and rejects junk', () => {
  const list = photo.normalizePhotoShow({ items: [{ url: 'http://a/1.jpg' }, { url: 'http://a/2.jpg', name: 'two', takenAt: 1700000000000 }], index: 1 });
  assert.equal(list.items.length, 2);
  assert.equal(list.index, 1);
  assert.equal(list.items[1].name, 'two');
  assert.equal(list.items[1].takenAt, 1700000000000);
  const single = photo.normalizePhotoShow({ url: ' http://a/only.jpg ', thumbnailUrl: 'http://a/t.jpg' });
  assert.equal(single.items.length, 1);
  assert.equal(single.items[0].url, 'http://a/only.jpg');
  assert.equal(single.items[0].thumbnailUrl, 'http://a/t.jpg');
  assert.equal(photo.normalizePhotoShow(null), null);
  assert.equal(photo.normalizePhotoShow({}), null);
  assert.equal(photo.normalizePhotoShow({ items: [] }), null);
  assert.equal(photo.normalizePhotoShow({ items: [{ url: '' }, { name: 'no-url' }] }), null);
  // Bad entries are dropped, good ones survive.
  assert.equal(photo.normalizePhotoShow({ items: [{ url: 'http://a/ok.jpg' }, null, { url: 42 }] }).items.length, 1);
  // Out-of-range index clamps into the session.
  assert.equal(photo.normalizePhotoShow({ items: [{ url: 'http://a/1.jpg' }], index: 99 }).index, 0);
  assert.equal(photo.normalizePhotoShow({ items: [{ url: 'http://a/1.jpg' }], index: -5 }).index, 0);
  // Session cap: 500 photos max (memory invariant §2).
  const big = [];
  for (let i = 0; i < photo.SESSION_LIMIT + 50; i++) big.push({ url: 'http://a/' + i });
  assert.equal(photo.normalizePhotoShow({ items: big }).items.length, photo.SESSION_LIMIT);
});

test('mixed source sessions preserve image/video order while photo-show stays image-only', () => {
  const videoMedia = { name: 'clip.mp4', remoteUrl: 'http://a/clip.mp4' };
  const normalized = photo.normalizeMediaShow({
    items: [
      { type: 'image', url: 'http://a/one.jpg', name: 'one.jpg' },
      { type: 'video', url: 'http://a/clip.mp4', thumbnailUrl: 'http://a/clip.jpg', name: 'clip.mp4', media: videoMedia },
      { type: 'image', url: 'http://a/two.webp', name: 'two.webp' }
    ],
    index: 1,
    sessionId: 'mixed-1'
  });
  assert.deepEqual(normalized.items.map(item => item.type), ['image', 'video', 'image']);
  assert.equal(normalized.items[1].media, videoMedia);
  const session = photo.createPhotoSession(normalized);
  assert.equal(session.current().type, 'video');
  assert.equal(session.peek(-1).name, 'one.jpg');
  assert.equal(session.peek(1).name, 'two.webp');
  assert.equal(photo.renderPlan(session.current()), null, 'video items never enter the img decoder');
  assert.equal(photo.normalizePhotoShow({ items: [{ type: 'video', url: 'http://a/clip.mp4' }] }), null,
    'the remote photo-show command remains image-only');
});

test('session advances without wraparound and reports edges', () => {
  const s = session(3, 0);
  assert.equal(s.count(), 3);
  assert.equal(s.index(), 0);
  assert.deepEqual({ changed: s.advance(1).changed, index: s.index() }, { changed: true, index: 1 });
  s.advance(1);
  const edge = s.advance(1);                 // at the last photo already
  assert.equal(edge.changed, false);
  assert.equal(edge.atEdge, true);
  assert.equal(s.index(), 2);
  const back = s.advance(-5);                // clamps to the first, still a move
  assert.equal(back.changed, true);
  assert.equal(s.index(), 0);
  assert.equal(s.advance(-1).atEdge, true);
  assert.equal(s.advance(0).changed, false);
  assert.equal(s.goTo(2).changed, true);
  assert.equal(s.goTo(2).changed, false);    // same index: no re-render
  assert.equal(s.goTo(9).badIndex, true);    // out of range never moves
  assert.equal(s.index(), 2);
  assert.equal(s.peek(1), null);
  assert.equal(s.peek(-1).name, 'p1.jpg');
});

test('applyNav maps photo-nav args onto the session', () => {
  assert.equal(photo.applyNav(null, { delta: 1 }).code, 'no-session');
  const s = session(4, 1);
  assert.equal(photo.applyNav(s, { delta: 1 }).move.index, 2);
  assert.equal(photo.applyNav(s, { index: 0 }).move.index, 0);
  assert.equal(photo.applyNav(s, { index: 44 }).code, 'bad-arg');
  assert.equal(photo.applyNav(s, { delta: 0 }).code, 'bad-arg');
  assert.equal(photo.applyNav(s, {}).code, 'bad-arg');
  assert.equal(photo.applyNav(s, { delta: 'sideways' }).code, 'bad-arg');
});

test('one-layer Back rule and D-pad key policy', () => {
  assert.equal(photo.backAction(true), 'hide-chrome');
  assert.equal(photo.backAction(false), 'exit');
  assert.equal(photo.keyAction(37, false).action, 'prev');
  assert.equal(photo.keyAction(39, false).action, 'next');
  assert.equal(photo.keyAction(10009, true).action, 'hide-chrome');   // chrome up -> dismiss chrome
  assert.equal(photo.keyAction(10009, false).action, 'exit');         // bare image -> exit viewer
  assert.equal(photo.keyAction(13, false).action, 'show-chrome');
  assert.equal(photo.keyAction(13, true).action, 'hide-chrome');      // enter toggles
  assert.equal(photo.keyAction(29443, false).action, 'show-chrome');
  assert.equal(photo.keyAction(38, false).action, 'show-chrome');
  assert.equal(photo.keyAction(40, true).action, 'show-chrome');
  assert.equal(photo.keyAction(412, false).action, 'none');
});

test('two-phase render plan and one-next-image-only full prefetch discipline', () => {
  const plan = photo.renderPlan({ url: 'http://x/full', thumbnailUrl: 'http://x/thumb' });
  assert.deepEqual(plan, { preview: 'http://x/thumb', full: 'http://x/full', twoPhase: true });
  const bare = photo.renderPlan({ url: 'http://x/full', thumbnailUrl: null });
  assert.equal(bare.twoPhase, false);
  assert.equal(bare.preview, null);
  assert.equal(photo.renderPlan(null), null);
  const s = session(3, 0);
  const prefetch = photo.prefetchPlan(s);
  assert.deepEqual(prefetch, { sessionId: 's1', fromIndex: 0, index: 1, url: 'http://x/media?i=1' });
  assert.equal(photo.prefetchGuardCurrent(prefetch, s, 7, 7), true);
  assert.equal(photo.prefetchGuardCurrent(prefetch, s, 7, 8), false, 'a newer render fences the preload callback');
  s.advance(1);
  assert.equal(photo.prefetchMatchesCurrent(prefetch, s), true, 'the exact decoded neighbor is reusable after advance');
  assert.equal(photo.prefetchGuardCurrent(prefetch, s, 7, 7), false, 'the old source index cannot continue preloading');
  s.advance(1);
  assert.equal(photo.prefetchMatchesCurrent(prefetch, s), false, 'a skipped item cannot consume the slot');
  s.advance(2);
  assert.equal(photo.prefetchPlan(s), null);   // last photo: nothing to prefetch
  assert.equal(photo.prefetchPlan(null), null);
});

test('full-image prefetch skips an adjacent video and remains session-bound', () => {
  const mixed = photo.createPhotoSession(photo.normalizeMediaShow({
    sessionId: 'mixed-prefetch',
    items: [
      { type: 'image', url: 'http://x/one.jpg' },
      { type: 'video', url: 'http://x/two.mp4' },
      { type: 'image', url: 'http://x/three.jpg' }
    ]
  }));
  assert.equal(photo.prefetchPlan(mixed), null, 'lookahead never crosses a video');
  mixed.advance(1);
  const plan = photo.prefetchPlan(mixed);
  assert.deepEqual(plan, { sessionId: 'mixed-prefetch', fromIndex: 1, index: 2, url: 'http://x/three.jpg' });
  const replacement = photo.createPhotoSession(photo.normalizePhotoShow({ items: [{ url: 'http://x/three.jpg' }], sessionId: 'other' }));
  assert.equal(photo.prefetchMatchesCurrent(plan, replacement), false, 'matching URL in another session is not reusable');
});

test('TV host reuses one decoded prefetch node and cleans it up', () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  assert.ok(app.includes('var full=prefetched?prefetched.image:new Image();photoFullImage=full;'), 'an exact preload becomes the handoff node instead of allocating another Image');
  assert.ok(app.includes("if(prefetched.ready)setTimeout(function(){settle(true);},0);"), 'a decoded hit bypasses fetch and decode');
  assert.ok(app.includes('slot.claimed=true;return slot;'), 'an in-flight adjacent preload is adopted instead of canceled and restarted');
  assert.ok(app.includes('prefetched.onReady=function()'), 'the current render waits on an adopted in-flight decode');
  assert.ok(app.includes("releasePhotoPrefetch('target_mismatch')"), 'non-adjacent navigation drops the only slot');
  assert.ok(app.includes("releasePhotoPrefetch('unmount')"), 'viewer teardown releases decoded lookahead memory');
  assert.equal(app.includes('photoPrefetchImage'), false, 'thumbnail and full-image prefetches cannot coexist');
});

test('photo timing separates browser load and decode and starts lookahead during handoff', () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  assert.ok(app.includes("'photo_loaded'"), 'foreground image load is timed before decode');
  assert.ok(app.includes("'photo_prefetch_loaded'"), 'lookahead load is timed before decode');
  assert.ok(app.includes('load_ms:loadMs,decode_ms:decodeMs'), 'handoff reports split phases');
  const start = app.indexOf("'photo_handoff_started'");
  const prefetch = app.indexOf('beginPhotoPrefetch(generation)', start);
  const finish = app.indexOf("'photo_onscreen'", start);
  assert.ok(start >= 0 && prefetch > start && finish > prefetch, 'next preload begins during the crossfade instead of after it');
});

test('photo handoff guards stale sessions, navigation, and render generations', () => {
  const first = session(3, 0);
  const guard = photo.createRenderGuard(first, 7);
  assert.deepEqual(guard, {
    generation: 7,
    sessionId: 's1',
    index: 0,
    url: 'http://x/media?i=0'
  });
  assert.equal(photo.renderGuardCurrent(guard, first, 7), true);
  assert.equal(photo.renderGuardCurrent(guard, first, 8), false, 'new render fences an old callback');
  first.advance(1);
  assert.equal(photo.renderGuardCurrent(guard, first, 7), false, 'navigation fences an old callback');
  const replacement = photo.createPhotoSession(photo.normalizePhotoShow({
    items: [{ url: 'http://x/media?i=0', thumbnailUrl: 'http://x/thumb?i=0' }],
    sessionId: 'replacement'
  }));
  assert.equal(photo.renderGuardCurrent(guard, replacement, 7), false, 'replacement session fences an old callback');
  assert.equal(photo.createRenderGuard(null, 1), null);
});

test('photo handoff retains preview on load/decode errors and crossfades only when ready', () => {
  assert.equal(photo.handoffDecision(false, true, true), 'ignore');
  assert.equal(photo.handoffDecision(true, false, true), 'keep-preview');
  assert.equal(photo.handoffDecision(true, false, false), 'keep-surface');
  assert.equal(photo.handoffDecision(true, true, true), 'crossfade');
  assert.equal(photo.handoffDecision(true, true, false), 'show-full');
});

test('photo telemetry frame carries session id, index/total and name', () => {
  const s = session(5, 2);
  assert.deepEqual(photo.telemetryData(s, true),
    { active: true, photoSessionId: 's1', index: 2, total: 5, name: 'p2.jpg' });
  assert.deepEqual(photo.telemetryData(null), { active: false });
  assert.deepEqual(photo.telemetryData(s, false), { active: false });
});

test('app-control advertises the photo telemetry channel', () => {
  assert.ok(control.TELEMETRY_CHANNELS.includes('photo'));
  const hello = control.buildHello({ appVersion: '0.7.0', session: 'boot-1' });
  assert.ok(hello.capabilities.telemetry.includes('photo'));
});

function photoDispatcher(adapters) {
  const acks = [];
  const dispatcher = control.createDispatcher({
    adapters: Object.assign({ isPlaying: () => false, remoteKey: () => {}, goHome: () => {} }, adapters),
    sendAck: ack => acks.push(ack)
  });
  return { dispatcher, acks };
}

test('photo-show command: received ack then applied with session shape', () => {
  let shown = null;
  const { dispatcher, acks } = photoDispatcher({
    showPhoto: args => { shown = args; return { ok: true, photoSessionId: 'photo-9', index: 0, total: 3 }; }
  });
  const terminal = dispatcher.dispatch({ cid: 'c1', name: 'photo-show', args: { items: [{ url: 'http://x/a.jpg' }] } });
  assert.equal(acks.length, 2);
  assert.equal(acks[0].phase, 'received');
  assert.equal(terminal.phase, 'applied');
  assert.deepEqual(terminal.result, { photoSessionId: 'photo-9', index: 0, total: 3 });
  assert.ok(shown.items);
  // Duplicate cid replays the terminal without re-executing.
  shown = null;
  dispatcher.dispatch({ cid: 'c1', name: 'photo-show', args: {} });
  assert.equal(shown, null);
});

test('photo-show/photo-nav degrade honestly: bad-arg, no-session, unsupported', () => {
  const { dispatcher } = photoDispatcher({
    showPhoto: () => ({ ok: false, code: 'bad-arg' }),
    photoNav: () => ({ ok: false, code: 'no-session' })
  });
  const show = dispatcher.dispatch({ cid: 'c2', name: 'photo-show', args: {} });
  assert.equal(show.phase, 'ignored');
  assert.equal(show.code, 'bad-arg');
  const nav = dispatcher.dispatch({ cid: 'c3', name: 'photo-nav', args: { delta: 1 } });
  assert.equal(nav.phase, 'ignored');
  assert.equal(nav.code, 'no-session');
  // Hosts that never wired the adapters answer unsupported, not silence.
  const bare = photoDispatcher({});
  const missing = bare.dispatcher.dispatch({ cid: 'c4', name: 'photo-show', args: {} });
  assert.equal(missing.phase, 'unsupported');
  assert.equal(missing.code, 'photo-unimplemented');
  assert.equal(bare.dispatcher.dispatch({ cid: 'c5', name: 'photo-nav', args: {} }).code, 'photo-unimplemented');
});

test('photo-nav applied carries the new index for the phone mirror', () => {
  const { dispatcher } = photoDispatcher({ photoNav: args => ({ ok: true, index: 3, total: 8 }) });
  const terminal = dispatcher.dispatch({ cid: 'c6', name: 'photo-nav', args: { delta: 1 } });
  assert.equal(terminal.phase, 'applied');
  assert.deepEqual(terminal.result, { index: 3, total: 8 });
});
