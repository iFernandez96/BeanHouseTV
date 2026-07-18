'use strict';

const fs = require('fs');
const path = require('path');

const source = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

assert(
  source.includes("target===document||!target.dataset||!target.dataset.remoteRecent"),
  'The delegated remote-recent click handler must ignore unrelated clicks that bubble to document.'
);

assert(
  !source.includes("if(!target||target.disabled)return;var record=remoteRecentRecord(target.dataset.remoteRecent)"),
  'The unsafe document fall-through that dereferences document.dataset must not return.'
);

assert(
  source.includes("target===document||!target.dataset||!target.dataset.transferQueue"),
  'The transfer-queue handler must ignore unrelated document clicks.'
);

assert(
  source.includes("target===document||!target.dataset||target.dataset.transferRetry===undefined"),
  'The transfer-retry handler must ignore unrelated document clicks.'
);

assert(
  source.includes("target===document||!target.dataset||target.disabled"),
  'The direct-transfer handler must ignore unrelated document clicks.'
);

console.log('Physical click delegation regression checks passed: 5 assertions');
