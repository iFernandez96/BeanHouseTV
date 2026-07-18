'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');

const app = fs.readFileSync(require.resolve('../js/app.js'), 'utf8');
const matrix = fs.readFileSync(require.resolve('../docs/cycle-4-loop-1-tv-parity.md'), 'utf8');

// Queue history is a first-class, D-pad-operable surface rather than hidden state.
for (const contract of [
  'function queueReplayHistory(state,queueId)',
  'function queueClearHistory(state)',
  'function enhancePlaybackQueueHistory()',
  '<h2>Recently played</h2>',
  ":replay\" '+(playable?'':'disabled",
  ':remove-history">Remove</button>',
  'data-queue-history-clear="1">Clear history</button>',
  "updatePlaybackQueue(queueClearHistory(playbackQueue),'history_cleared',{})",
  'var availability=queueRefAvailability(item),playable=availability.available',
  "(playable?'Play again':escapeHtml(availability.label))",
  'enhancePlaybackQueueActionsBase();enhancePlaybackQueueHistory()'
]) assert(app.includes(contract), `missing professional queue history contract: ${contract}`);

// Replay preserves upcoming order/current reachability; current removal cannot strand the queue.
for (const contract of [
  "if(action==='play'||action==='replay')",
  "action==='replay'?queueReplayHistory(playbackQueue,queueId):queuePromote(playbackQueue,queueId)",
  "action==='replay'?'history_replayed':'promoted'",
  "if(action==='remove-history')",
  "if(action==='remove-current'&&!next.current)next=queueAdvance(next)"
]) assert(app.includes(contract), `missing queue transition contract: ${contract}`);

for (let index = 1; index <= 24; index += 1) {
  assert(matrix.includes(`C4TV-${String(index).padStart(2, '0')}`), `missing parity row ${index}`);
}
for (const id of ['C4TV-C1', 'C4TV-C2', 'C4TV-C3']) assert(matrix.includes(id));

console.log('BeanHouseTV Cycle 4 Loop 1 parity contracts passed');
