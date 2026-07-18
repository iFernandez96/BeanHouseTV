'use strict';

const assert = require('assert');
const view = require('../source-catalog-view');

const entries = [
  { name: 'Folder 10', type: 'directory' },
  { name: 'Folder 2', type: 'directory' },
  { name: 'beta.jpg', type: 'image', size: 20, modified: 200 },
  { name: 'Alpha.png', type: 'image', size: 30, modified: 100 },
  { name: 'clip 10.mp4', type: 'video', size: 10, modified: 300 },
  { name: 'clip 2.mp4', type: 'video', size: 40, modified: 50 }
];

assert.deepStrictEqual(view.catalogView({}), { media: 'all', sort: 'name', order: 'asc' });
assert.deepStrictEqual(view.applyCatalogView(entries, { media: 'images', sort: 'size', order: 'desc' }).map(item => item.name),
  ['Folder 2', 'Folder 10', 'Alpha.png', 'beta.jpg'], 'folders remain navigable and files are filtered/sorted before pagination');
assert.deepStrictEqual(view.applyCatalogView(entries, { media: 'videos', sort: 'modified', order: 'asc' }, false).map(item => item.name),
  ['clip 2.mp4', 'clip 10.mp4'], 'recursive search omits directories and sorts the complete result set');
assert.deepStrictEqual(view.applyCatalogView(entries, { media: 'videos', sort: 'name', order: 'desc' }, false).map(item => item.name),
  ['clip 10.mp4', 'clip 2.mp4'], 'natural name ordering honors direction');
for (const [key, value, code] of [['media', 'photos', 'CATALOG_MEDIA_INVALID'], ['sort', 'duration', 'CATALOG_SORT_INVALID'], ['order', 'newest', 'CATALOG_ORDER_INVALID']]) {
  assert.throws(() => view.catalogView({ [key]: value }), error => error.code === code);
}

console.log('Source catalog full-folder filter and sort policy tests passed');
