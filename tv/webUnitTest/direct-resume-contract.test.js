const assert = require('assert');
const fs = require('fs');

const app = fs.readFileSync(require.resolve('../js/app.js'), 'utf8');

[
  "protocolVersion:2",
  "beanhouse:direct-partials",
  "beanhouse:direct-receipts",
  "resume?'rw':'w'",
  "fileHandle.seek(offset,'BEGIN')",
  "receiver-checkpoint",
  "resume-rejected",
  "hashFileAsync(current.path,current.size",
  "Integrity verification failed. The partial file was discarded.",
  "Transfer canceled and partial file removed.",
  "available-reserve",
  ".part'"
].forEach(token => assert(app.includes(token), `missing direct-transfer contract: ${token}`));

assert(app.includes("if(Number(meta.protocolVersion)!==2){beginLegacyFile(meta);return;}"), 'protocol v1 fallback was removed');
assert(app.includes("Date.now()-24*60*60*1000"), 'partial retention cleanup is missing');
assert(app.includes("Date.now()-7*24*60*60*1000"), 'completion receipt cleanup is missing');
assert(app.includes('Waiting to resume'), 'paused direct transfers must be visible in Transfers');
assert(app.includes('data-direct-partial-delete'), 'saved partials need a user-visible delete control');
assert(app.includes('direct_partial_pruned') && app.includes('maxCount=5') && app.includes('maxBytes=6*1024*1024*1024'), 'saved partial count/space must be bounded');

console.log('BeanHouseTV resumable direct-transfer contract tests passed');
