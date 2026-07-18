'use strict';

const MEDIA = new Set(['all', 'images', 'videos']);
const SORT = new Set(['name', 'modified', 'size']);
const ORDER = new Set(['asc', 'desc']);

function catalogView(raw = {}) {
  const media = String(raw.media || 'all').toLowerCase();
  const sort = String(raw.sort || 'name').toLowerCase();
  const order = String(raw.order || 'asc').toLowerCase();
  if (!MEDIA.has(media)) throw Object.assign(new Error('media must be all, images, or videos.'), { code: 'CATALOG_MEDIA_INVALID' });
  if (!SORT.has(sort)) throw Object.assign(new Error('sort must be name, modified, or size.'), { code: 'CATALOG_SORT_INVALID' });
  if (!ORDER.has(order)) throw Object.assign(new Error('order must be asc or desc.'), { code: 'CATALOG_ORDER_INVALID' });
  return { media, sort, order };
}

function compareName(left, right) {
  return String(left.name || '').localeCompare(String(right.name || ''), undefined, { numeric: true, sensitivity: 'base' }) ||
    String(left.name || '').localeCompare(String(right.name || ''));
}

function mediaVisible(entry, media) {
  if (!entry || entry.type === 'directory') return false;
  return media === 'all' || (media === 'images' && entry.type === 'image') || (media === 'videos' && entry.type === 'video');
}

function compareMedia(left, right, view) {
  let compared = 0;
  if (view.sort === 'modified') compared = (Number(left.modified) || 0) - (Number(right.modified) || 0);
  else if (view.sort === 'size') compared = (Number(left.size) || 0) - (Number(right.size) || 0);
  else compared = compareName(left, right);
  if (compared && view.order === 'desc') compared *= -1;
  return compared || compareName(left, right);
}

// Folder browsing always keeps child directories first so a media filter can
// never strand navigation. Recursive search results contain media only.
function applyCatalogView(entries, view, keepDirectories = true) {
  const normalized = catalogView(view);
  const directories = keepDirectories ? entries.filter(entry => entry && entry.type === 'directory').sort(compareName) : [];
  const media = entries.filter(entry => mediaVisible(entry, normalized.media)).sort((left, right) => compareMedia(left, right, normalized));
  return directories.concat(media);
}

module.exports = { MEDIA, SORT, ORDER, catalogView, mediaVisible, applyCatalogView };
