'use strict';

const assert = require('assert');
const fs = require('fs');
const vm = require('vm');

const source = fs.readFileSync(require.resolve('../js/app.js'), 'utf8');
const start = source.indexOf('function normalizeRepeatMode');
const end = source.indexOf('function logEvent');
assert(start >= 0 && end > start, 'pure playback queue helpers must remain extractable');
const context = { String, Number, Array, Math, JSON, plainObject(value) { return !!value && typeof value === 'object' && !Array.isArray(value); } };
vm.createContext(context);
vm.runInContext(source.slice(start, end), context);

function ref(queueId, mediaKey, name) {
  return { queueId, mediaKey, kind: mediaKey.indexOf('remote:') === 0 ? 'remote' : 'local', name: name || queueId };
}

assert.deepStrictEqual(JSON.parse(JSON.stringify(context.normalizePlaybackQueue(null))), { version: 2, current: null, items: [], history: [] });
assert.deepStrictEqual(JSON.parse(JSON.stringify(context.normalizePlaybackQueue({ items: [null, {}, ref('a', 'local:1'), ref('a', 'local:2')] }).items.map(item => item.queueId))), ['a']);

{
  const initial = context.normalizePlaybackQueue({ current: ref('current', 'local:1'), items: [ref('tail', 'remote:phone:movie')] });
  const snapshot = JSON.stringify(initial);
  const next = context.queueAdd(initial, ref('next', 'local:2'), true);
  const appended = context.queueAdd(next, ref('last', 'local:3'), false);
  assert.strictEqual(JSON.stringify(initial), snapshot, 'queue helpers must not mutate their input');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(appended.items.map(item => item.queueId))), ['next', 'tail', 'last']);
  assert.notStrictEqual(appended.items[0].mediaKey, appended.items[1].mediaKey);
}

{
  let state = context.normalizePlaybackQueue({ items: [ref('a', 'local:1'), ref('b', 'local:2'), ref('c', 'local:3')] });
  state = context.queueMove(state, 'c', -1);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(state.items.map(item => item.queueId))), ['a', 'c', 'b']);
  state = context.queueMove(state, 'a', -1);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(state.items.map(item => item.queueId))), ['a', 'c', 'b'], 'move is bounded');
  state = context.queueRemove(state, 'c');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(state.items.map(item => item.queueId))), ['a', 'b']);
  state = context.queueClearUpcoming(state);
  assert.strictEqual(state.items.length, 0);
}

{
  let state = context.normalizePlaybackQueue({ current: ref('current', 'local:0'), items: [ref('a', 'local:1'), ref('b', 'local:2')] });
  state = context.queuePromote(state, 'b');
  assert.strictEqual(state.current.queueId, 'b');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(state.items.map(item => item.queueId))), ['a']);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(state.history.map(item => item.queueId))), ['current']);
  state = context.queueRemove(state, 'b');
  assert.strictEqual(state.current, null);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(state.items.map(item => item.queueId))), ['a']);
}

{
  const randomValues = [0.1, 0.8];
  const shuffled = context.queueReplace({}, [ref('a', 'local:1'), ref('b', 'local:2'), ref('c', 'local:3')], true, () => randomValues.shift());
  assert.strictEqual(shuffled.current.queueId, 'c');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(shuffled.items.map(item => item.queueId))), ['b', 'a']);
  const completed = context.queueComplete(shuffled);
  assert.strictEqual(completed.current.queueId, 'b');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(completed.items.map(item => item.queueId))), ['a']);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(completed.history.map(item => item.queueId))), ['c']);
  const skipped = context.queueSkip(completed);
  assert.strictEqual(skipped.current.queueId, 'a');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(skipped.items.map(item => item.queueId))), ['b']);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(skipped.history.map(item => item.queueId))), ['c']);
}

{
  const initial = context.normalizePlaybackQueue({ current: ref('a', 'local:1'), items: [ref('b', 'local:2')] });
  const repeated = context.queueComplete(initial, 'one');
  assert.strictEqual(repeated.current.queueId, 'a', 'repeat one replays the current title');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(repeated.items.map(item => item.queueId))), ['b']);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(repeated.history)), []);
}

{
  let state = context.normalizePlaybackQueue({ current: ref('a', 'local:1'), items: [ref('b', 'local:2'), ref('c', 'local:3')] });
  state = context.queueComplete(state, 'all');
  state = context.queueComplete(state, 'all');
  state = context.queueComplete(state, 'all');
  assert.strictEqual(state.current.queueId, 'a', 'repeat all wraps to the beginning');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(state.items.map(item => item.queueId))), ['b', 'c']);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(state.history)), []);
  state = context.queuePrevious(state, 'all');
  assert.strictEqual(state.current.queueId, 'c', 'previous wraps to the end in repeat all');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(state.items.map(item => item.queueId))), ['a', 'b']);
}

{
  let state = context.normalizePlaybackQueue({ current: ref('a', 'local:1'), items: [ref('b', 'local:2'), ref('c', 'local:3')] });
  state = context.queueAdvance(state, 'off');
  state = context.queueAdvance(state, 'off');
  state = context.queuePrevious(state, 'off');
  assert.strictEqual(state.current.queueId, 'b');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(state.items.map(item => item.queueId))), ['c']);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(state.history.map(item => item.queueId))), ['a']);
}

{
  const state = context.queueSetCurrent(context.normalizePlaybackQueue({ current: ref('a', 'local:1'), items: [ref('b', 'local:2')] }), ref('new', 'local:9'));
  assert.strictEqual(state.current.queueId, 'new');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(state.history.map(item => item.queueId))), ['a'], 'Play now remains reachable through Previous');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(state.items.map(item => item.queueId))), ['b']);
}

{
  const crashed = context.normalizePlaybackQueue({ current: ref('playing', 'remote:desktop:path/movie.mkv'), items: [ref('next', 'local:9')] });
  const restored = context.recoverPlaybackQueue(JSON.parse(JSON.stringify(crashed)));
  assert.strictEqual(restored.current, null);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(restored.items.map(item => item.queueId))), ['playing', 'next']);
  const roundTrip = context.normalizePlaybackQueue(JSON.parse(JSON.stringify(restored)));
  assert.deepStrictEqual(JSON.parse(JSON.stringify(roundTrip)), JSON.parse(JSON.stringify(restored)));
}

{
  const initial = context.normalizePlaybackQueue({
    current: ref('current', 'local:0'),
    items: [ref('next', 'local:1')],
    history: [ref('oldest', 'local:2'), ref('recent', 'local:3')]
  });
  const replayed = context.queueReplayHistory(initial, 'oldest');
  assert.strictEqual(replayed.current.queueId, 'oldest');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(replayed.items.map(item => item.queueId))), ['next']);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(replayed.history.map(item => item.queueId))), ['recent', 'current']);
  const cleared = context.queueClearHistory(replayed);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(cleared.history)), []);
  assert.strictEqual(cleared.current.queueId, 'oldest');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(cleared.items.map(item => item.queueId))), ['next']);
}

console.log('BeanHouseTV pure playback queue state tests passed');
