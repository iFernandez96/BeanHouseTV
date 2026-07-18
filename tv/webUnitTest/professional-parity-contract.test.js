'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');

const source = fs.readFileSync(require.resolve('../js/app.js'), 'utf8');
const html = fs.readFileSync(require.resolve('../index.html'), 'utf8');
const css = fs.readFileSync(require.resolve('../css/app.css'), 'utf8');

assert(html.includes('js/product-parity.js'));

for (const contract of [
  "loadJson('beanhouse:remote-recents'", 'function rememberRemoteMedia', 'data-remote-recent=',
  'function storageCleanupMarkup', 'data-storage-select=', 'data-storage-operation="delete"',
  "typeof tizen.filesystem[kind==='copy'?'copyFile':'moveFile']==='function'",
  'function runNetworkDiagnostic', "networkDiagnosticComplete('success'", 'data-network-action="run"',
  'function confirmExit', 'function orderlyShutdown', "getCurrentApplication().exit()"
]) assert(source.includes(contract), `missing professional parity contract: ${contract}`);

assert(source.includes('role="progressbar" aria-label="Transfer progress"'));
assert(source.includes('aria-valuetext='));
assert(source.includes('class="compact-status">→ '), 'selected transfer destination must remain visible');
assert(source.includes('data-transfer-queue='));
assert(source.includes('function moveQueuedTransfer'));
assert(source.includes('function retryFailedTransfer'));
assert(source.includes('dataset.transferRetry'));
assert(source.includes('details.retryMeta'));
assert(source.includes("loadJson('beanhouse:retry-offers'"));
assert(source.includes('function persistRetryOffers'));
assert(source.includes("dataset.playbackRecovery='diagnostics'"));
assert(source.includes("dataset.playbackRecovery='prepare'"));
assert(source.includes("networkDiagnostic.route===desktopBaseUrl"), 'a route change must supersede an in-flight old-route test');
assert(source.includes('<span>Playback</span>'), 'network stats must retain last-title playback headroom');
assert(source.includes('storageOperationReserved'), 'bulk copies with duplicate names need an in-batch reservation');
assert(css.includes('@media (prefers-reduced-motion:reduce)'));
assert(css.includes('.storage-cleanup-row[aria-checked="true"]'));

// Loop 3 parity: stale source recovery, player diagnostics/queue promotion,
// direct-transfer observability, consistent storage mutation, and named dialogs.
for (const contract of [
  'function enhanceSourceRefresh', 'renderSourcePager();enhanceSourceRefresh();',
  'function showPlayerInfoMenu', "if(action==='info')showPlayerInfoMenu()",
  ':play">Play now', "queuePromote(playbackQueue,queueId)",
  'data-direct-transfer="cancel"', "'direct_terminal'", 'incoming.rate=incoming.rate?',
  'function updateArchiveForStorageChange', 'saveLibraryArchive();',
  'function ensureDialogLabels', "new MutationObserver(function(){scheduleDialogLabelSweep()",
  "class=\"compact-status\">→ '+escapeHtml(transferDestination==='videos'?'Internal':transferDestination)"
]) assert(source.includes(contract), `missing Loop 3 professional parity contract: ${contract}`);
assert(source.includes("entry.path.split('/').slice(0,-1).join('/')===parent"), 'rename collisions must be scoped to the same folder');
assert(source.includes('externalSubtitles:normalizeExternalSubtitles(item.externalSubtitles)'), 'queue normalization must retain validated remote sidecars');
assert(source.includes("thumbnail:item.thumbnail?String(item.thumbnail):''"), 'queue normalization must retain remote artwork');

assert(!source.includes("showModal('Exit BeanHouseTV?'"), 'Back must use the actionable exit dialog');
assert(source.includes("window.addEventListener('pagehide'"));
assert(source.includes("pauseDirectTransfer(reason)"));
assert(source.includes("closePeer(null,'app_exit')"));

console.log('BeanHouseTV professional parity source contracts passed');
