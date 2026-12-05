'use strict';
// Ten-foot UX: what the viewer reads is plain language. Exception names,
// collector counters and internal vocabulary stay in the structured log.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

const app=fs.readFileSync(require.resolve('../js/app.js'),'utf8');
function line(prefix){
  const start=app.indexOf('\n  '+prefix);
  assert(start>=0,prefix+' must remain extractable');
  return app.slice(start+1,app.indexOf('\n',start+1));
}

test('developer vocabulary is not shown on screen',()=>{
  ['>Dropped<','>Deduped<','>Queued<','Integrity digest unavailable','Sending to Panther','Optimizing container','Not verified',
    'reachable catalog route','before pagination','Showing source items','checkpoint?</h2>','Keep checkpoint','Indexing checkpoint saved',
    '<h2>Sender</h2>','Setup required','HTTP or HTTPS base URL','Transfer action failed','First error:','video and audio codecs'
  ].forEach(text=>assert(!app.includes(text),text));
});

test('exception names are logged, never appended to viewer messages',()=>{
  assert.doesNotMatch(app,/(textContent=|showToast\(|showModal\()[^;]*error\.name/,'no raw error.name in a toast, dialog or status line');
  assert(app.includes("logEvent('WARN','transfer','source_hash_unavailable'"),'the integrity fallback is still recorded');
  assert(app.includes("logEvent('ERROR','transfer','control_failed'"));
});

test('playback failures are explained without codec or exception jargon',()=>{
  const context={webapis:{avplay:{getTotalTrackInfo(){return[{type:'VIDEO'},{type:'AUDIO'}];}}},playbackWarn(){},String};
  vm.createContext(context);
  vm.runInContext(line('function playbackErrorMessage(')+'\nthis.message=playbackErrorMessage;',context);
  const raw=Object.assign(new Error('PLAYER_ERROR_INVALID_OPERATION'),{name:'PlayerError'});
  assert.equal(context.message(raw),'This TV could not play the video. It may be in a format this TV cannot play.');
  const stall=context.message({code:'AVPLAY_PLAYBACK_STALL'});
  assert.match(stall,/choose Retry or go Back\.$/);
  assert.doesNotMatch(stall+context.message({code:'AVPLAY_PREPARE_TIMEOUT'})+context.message({code:'AVPLAY_BUFFER_STALL'}),/\d+ seconds|Buffering made no progress/);
});

test('diagnostics, conversion and partly received videos use plain labels',()=>{
  assert(app.includes('<span>Reports waiting</span>'));
  assert(app.includes("'Trying again in '+Math.ceil((diagnosticHealth.retryAt-now)/1000)+'s'"));
  assert(app.includes("phase:request.ok?'Starting conversion':'Conversion cannot start'"));
  assert(app.includes("remuxing:'Quick fix'"));
  assert(app.includes('Delete this partly received video?'));
  assert(app.includes('<h2>House Courier</h2>'));
});
