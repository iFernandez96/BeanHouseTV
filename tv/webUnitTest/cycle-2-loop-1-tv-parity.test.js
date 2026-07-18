'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');

const app = fs.readFileSync(require.resolve('../js/app.js'), 'utf8');
const css = fs.readFileSync(require.resolve('../css/app.css'), 'utf8');
const matrix = fs.readFileSync(require.resolve('../docs/cycle-2-loop-1-tv-parity.md'), 'utf8');

// Arbitrary facets are direct, full-path, D-pad choices rather than an
// unbounded cycle through opaque leaf names.
assert(app.includes('function showLibraryFacetMenu(kind)'));
assert(app.includes('class="modal facet-modal"'));
assert(app.includes('data-facet-choice='));
assert(app.includes("showLibraryFacetMenu('source')"));
assert(app.includes("showLibraryFacetMenu('folder')"));
assert(app.includes("folderButton.textContent='Folder: '+(libraryFolderFilter==='all'?'All':libraryFolderFilter)"));
assert(css.includes('.facet-options{max-height:480px'));

// Media Info describes the selected audio stream and falls back to known
// playback telemetry when current firmware track metadata is sparse.
assert(app.includes('selectedAudio=audioTracks[audioTrackPos]||audioTracks[0]||{}'));
assert(app.includes('Number(lastPlaybackTelemetry.width)'));
assert(app.includes('Number(lastPlaybackTelemetry.height)'));
assert(app.includes("['Audio language',audioLanguage]"));

// Storage work always has explicit, semantic, bounded progress while the
// underlying asynchronous filesystem operation is active.
assert(app.includes('storageOperationProgress={kind:kind'));
assert(app.includes('function enhanceStorageOperationProgress()'));
assert(app.includes('aria-label="Storage operation progress"'));
assert(app.includes('aria-valuetext="'+"'"+'+completed+\' of \'+total+\' files complete"'));
assert(app.includes('storageOperationProgress.completed=index'));
assert(app.includes('storageOperationProgress=null'));
assert(app.includes("panel.querySelectorAll('[data-storage-select],[data-storage-selection],[data-storage-operation-target]')"));
assert(app.includes("control.setAttribute('aria-disabled','true')"));
assert(css.includes('.storage-operation-progress'));

// History locates the result as well as explaining verification/failure.
assert(app.includes("destinationCopy=destination?(item.state==='Completed'?'Saved to ':'Destination: ')+destination:''"));
assert(app.includes("detail.textContent=[item.message,destinationCopy].filter(Boolean).join(' · ')"));

for (const id of ['C2TV-03', 'C2TV-11', 'C2TV-15', 'C2TV-16', 'C2TV-18']) {
  assert(matrix.includes(id), `missing Cycle 2 matrix item ${id}`);
}

console.log('BeanHouseTV Cycle 2 Loop 1 parity contracts passed');
