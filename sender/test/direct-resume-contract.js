'use strict';

const assert = require('assert');
const fs = require('fs');
const vm = require('vm');

const source = fs.readFileSync(require.resolve('../public/app.js'), 'utf8');
const start = source.indexOf('var SHA256_K =');
const end = source.indexOf('function clientLog');
assert(start >= 0 && end > start, 'browser hash helpers must remain extractable');
const context = {
  Uint8Array, Uint32Array, ArrayBuffer, TextEncoder, Math, Number, String, Date,
  window: { TextEncoder }, directPending: {}, localStorage: { setItem() {} },
  newTransferId: () => '00112233445566778899aabbccddeeff'
};
vm.createContext(context);
vm.runInContext(source.slice(start, end), context);

assert.strictEqual(context.BrowserSha256.prototype.update.call(new context.BrowserSha256(), new Uint8Array()).digestHex(), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
assert.strictEqual(new context.BrowserSha256().update(new TextEncoder().encode('abc')).digestHex(), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
const fileA = { name: 'movie.mkv', size: 1234, lastModified: 99, type: 'video/x-matroska' };
assert.strictEqual(context.fileFingerprint(fileA), context.fileFingerprint({ ...fileA }));
assert.notStrictEqual(context.fileFingerprint(fileA), context.fileFingerprint({ ...fileA, size: 1235 }));
assert.strictEqual(context.dataChannelChunkSize(null), 16 * 1024, 'missing SCTP negotiation uses conservative fallback');
assert.strictEqual(context.dataChannelChunkSize({ sctp: { maxMessageSize: 0 } }), 128 * 1024, 'zero max means negotiated unlimited');
assert.strictEqual(context.dataChannelChunkSize({ sctp: { maxMessageSize: 65536 } }), 49152, 'chunk stays below negotiated 64 KiB limit');
assert.strictEqual(context.dataChannelChunkSize({ sctp: { maxMessageSize: 1024 } }), 768, 'small negotiated limits remain usable');

const now = Date.now();
context.directPending = Object.fromEntries(Array.from({ length: 105 }, (_, index) => {
  const fingerprint = `recent-${index}`;
  return [fingerprint, { fingerprint, updatedAt: now - index }];
}));
context.directPending.expired = { fingerprint: 'expired', updatedAt: now - 8 * 24 * 60 * 60 * 1000 };
assert.strictEqual(context.compactDirectPending(), true, 'startup checkpoint compaction reports expired/overflow removal');
assert.strictEqual(Object.keys(context.directPending).length, 100, 'resume checkpoint retention is bounded');
assert.ok(context.directPending['recent-0'] && !context.directPending['recent-104'] && !context.directPending.expired, 'resume checkpoint retention keeps the newest unexpired entries');

const storageStart = source.indexOf('function storageRead');
const storageEnd = source.indexOf('function fetchDeadline');
assert(storageStart >= 0 && storageEnd > storageStart, 'storage boundary must remain extractable');
const durableWrites = [];
const storageContext = {
  localStorage: {
    getItem() { throw new Error('transient read failure'); },
    setItem(key, value) { durableWrites.push([key, value]); }
  },
  diagnosticHealth: { persistenceFailures: {} }, storageUnreadKeys: Object.create(null),
  renderDiagnosticHealth() {}, Date, JSON, Object, Array, Number
};
vm.createContext(storageContext);
vm.runInContext(source.slice(storageStart, storageEnd), storageContext);
assert.strictEqual(storageContext.storageRead('durable-key', 'durable feature'), null);
assert.strictEqual(storageContext.storageWrite('durable-key', 'replacement', 'durable feature'), false, 'a key that could not be read must fail closed on write');
assert.deepStrictEqual(durableWrites, [], 'failed reads must not overwrite unknown durable state');
assert.ok(storageContext.diagnosticHealth.persistenceFailures['durable feature write'], 'withheld writes remain attributed in persistence health');

for (const contract of [
  "protocolVersion: 2",
  "fingerprint: activeFingerprint",
  "sendFileChunks(resumeOffset, generation)",
  "type: 'file-end'",
  "sha256: digest",
  "type === 'resume-rejected'",
  "beanhouse:courier-direct-pending",
  "currentFile.slice(offset, Math.min(offset + readSize, resumeFrom))"
]) assert(source.includes(contract), `missing direct resume contract: ${contract}`);

assert(source.includes("var sessionBytes = Math.max(0, offset - resumeFrom)"));
assert(source.includes("chunk_send_failed"), 'synchronous DataChannel send failures need a recoverable transfer error');
assert(source.includes('10 * 60 * 1000'), 'streaming verification needs a large-file timeout');
assert(source.includes("if(socket!==ws){clientLog('websocket','message_ignored'"),'replaced sockets must not deliver stale signaling into the current session');
assert(source.includes("var mimeType=mediaType(currentItem())||'application/octet-stream'"),'direct metadata must infer MKV and other extension MIME types instead of claiming video/mp4');
assert(source.includes("url.pathname='/file/'+encodeURIComponent(routeToken)"),'native handoff URLs must validate hosts and encode route tokens');
assert(source.includes('current.id===scheduledQueueId'),'auto-advance must revalidate the exact queued item at timer fire');
assert(source.includes('if(interruptedCountdown)clearAutoAdvance(true)'),'queue mutation must suspend an active batch countdown');
assert(source.includes("if (!isMessageObject(msg)) { clientLog('datachannel','message_rejected'"),'shape-invalid data-channel JSON must fail locally without dereferencing it');
assert(source.includes('BatchPolicy.bufferRemoteCandidate(pendingRemoteCandidates'),'remote ICE candidates must use the bounded pre-description buffer');

console.log('BeanHouse browser resumable direct-transfer contracts passed');
