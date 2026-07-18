'use strict';

// Pure image policy for the photo gallery foundation (IMAGE-VIEWING.md §1/§5):
// which files are images, what the TV can decode natively, the original-vs-
// panel-fit decision, EXIF header parsing (orientation + DateTimeOriginal) and
// pixel dimensions from format headers — all without ffmpeg, so every decision
// is host-testable. ffmpeg stays the transcode engine only.

const IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.heic', '.heif', '.tiff', '.dng']);
// Codecs the TV's Chromium 120 decodes natively; anything else must transcode.
const TV_DECODABLE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif']);
const IMAGE_MIME = {
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp',
  '.gif': 'image/gif', '.heic': 'image/heic', '.heif': 'image/heif', '.tiff': 'image/tiff',
  '.dng': 'image/x-adobe-dng'
};
// §1: serve original bytes when long edge <= 4096 and TV-decodable; larger
// shots re-encode to a 3840 long-edge JPEG (panel-native, never upscaled).
const ORIGINAL_LONG_EDGE_LIMIT = 4096;
const PANEL_LONG_EDGE = 3840;

function isImageExtension(extension) { return IMAGE_EXTENSIONS.has(String(extension || '').toLowerCase()); }
function imageMime(extension) { return IMAGE_MIME[String(extension || '').toLowerCase()] || 'application/octet-stream'; }

// The /media?fit decision. `fit` absent/off -> raw original bytes (legacy
// behavior, phone-side consumers). fit=auto|4k -> policy §1.
function decideFit(options) {
  options = options || {};
  const extension = String(options.extension || '').toLowerCase();
  const fit = String(options.fit || '').toLowerCase();
  const width = Number(options.width) || 0, height = Number(options.height) || 0;
  if (!isImageExtension(extension)) return { mode: 'original', reason: 'not-image' };
  if (fit !== 'auto' && fit !== '4k') return { mode: 'original', reason: 'fit-not-requested' };
  if (!TV_DECODABLE_EXTENSIONS.has(extension)) return { mode: 'fit', reason: 'codec', targetLongEdge: PANEL_LONG_EDGE };
  const longEdge = Math.max(width, height);
  // Unknown dimensions on a decodable codec: serving the original beats a
  // blind re-encode; the TV can decode it and small files dominate here.
  if (!longEdge) return { mode: 'original', reason: 'dimensions-unknown' };
  if (longEdge > ORIGINAL_LONG_EDGE_LIMIT) return { mode: 'fit', reason: 'oversized', targetLongEdge: PANEL_LONG_EDGE };
  return { mode: 'original', reason: 'within-panel-limit' };
}

// EXIF orientation (1..8) -> the ffmpeg -vf fragment that bakes it upright.
// We rotate explicitly (with -noautorotate) so the behavior never depends on
// which ffmpeg build honors EXIF orientation on still images.
function orientationFilter(orientation) {
  switch (Number(orientation) || 1) {
    case 2: return 'hflip';
    case 3: return 'transpose=1,transpose=1';
    case 4: return 'vflip';
    case 5: return 'transpose=0';
    case 6: return 'transpose=1';
    case 7: return 'transpose=3';
    case 8: return 'transpose=2';
    default: return null;
  }
}

// Display dimensions after orientation is applied (5..8 are 90-degree turns).
function orientedDimensions(width, height, orientation) {
  width = Number(width) || 0; height = Number(height) || 0;
  const turned = [5, 6, 7, 8].indexOf(Number(orientation) || 1) >= 0;
  return turned ? { width: height, height: width } : { width: width, height: height };
}

// 'YYYY:MM:DD HH:MM:SS' (EXIF 2.x DateTimeOriginal, local time) -> epoch ms.
function parseExifDate(value) {
  const match = /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(String(value || '').trim());
  if (!match) return null;
  const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
  const hour = Number(match[4]), minute = Number(match[5]), second = Number(match[6]);
  if (year < 1900 || year > 3000 || month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 60) return null;
  const stamp = new Date(year, month - 1, day, hour, minute, second).getTime();
  return Number.isFinite(stamp) ? stamp : null;
}

// --- TIFF/EXIF IFD walk (shared by JPEG APP1 and TIFF/DNG containers) --------
const TAG_ORIENTATION = 0x0112, TAG_EXIF_IFD = 0x8769, TAG_DATETIME_ORIGINAL = 0x9003;
const TAG_IMAGE_WIDTH = 0x0100, TAG_IMAGE_HEIGHT = 0x0101, TAG_DATETIME = 0x0132;

function tiffReaders(buffer, base) {
  const little = buffer[base] === 0x49 && buffer[base + 1] === 0x49;
  const big = buffer[base] === 0x4d && buffer[base + 1] === 0x4d;
  if (!little && !big) return null;
  const u16 = offset => offset + 2 <= buffer.length ? (little ? buffer.readUInt16LE(offset) : buffer.readUInt16BE(offset)) : null;
  const u32 = offset => offset + 4 <= buffer.length ? (little ? buffer.readUInt32LE(offset) : buffer.readUInt32BE(offset)) : null;
  if (u16(base + 2) !== 42) return null;
  return { u16: u16, u32: u32 };
}

function readIfdEntries(buffer, base, ifdOffset, readers, sink) {
  const count = readers.u16(base + ifdOffset);
  if (count === null || count > 512) return;
  for (let index = 0; index < count; index++) {
    const entry = base + ifdOffset + 2 + index * 12;
    const tag = readers.u16(entry), type = readers.u16(entry + 2);
    if (tag === null || type === null) return;
    sink(tag, type, entry);
  }
}

function readTagValue(buffer, base, entry, readers) {
  const type = readers.u16(entry + 2), count = readers.u32(entry + 4);
  if (type === 3 && count === 1) return readers.u16(entry + 8);          // SHORT
  if (type === 4 && count === 1) return readers.u32(entry + 8);          // LONG
  if (type === 2 && count !== null) {                                    // ASCII
    const size = Math.min(count, 64);
    const offset = size <= 4 ? entry + 8 : base + readers.u32(entry + 8);
    if (offset === null || offset + size > buffer.length) return null;
    return buffer.toString('ascii', offset, offset + size).replace(/\0+$/, '');
  }
  return null;
}

function parseTiff(buffer, base) {
  const readers = tiffReaders(buffer, base);
  if (!readers) return {};
  const result = {};
  const ifd0 = readers.u32(base + 4);
  if (ifd0 === null) return {};
  let exifIfd = null;
  readIfdEntries(buffer, base, ifd0, readers, (tag, type, entry) => {
    if (tag === TAG_ORIENTATION) result.orientation = readTagValue(buffer, base, entry, readers);
    else if (tag === TAG_EXIF_IFD) exifIfd = readTagValue(buffer, base, entry, readers);
    else if (tag === TAG_IMAGE_WIDTH) result.width = readTagValue(buffer, base, entry, readers);
    else if (tag === TAG_IMAGE_HEIGHT) result.height = readTagValue(buffer, base, entry, readers);
    else if (tag === TAG_DATETIME && result.takenAt == null) result.takenAt = parseExifDate(readTagValue(buffer, base, entry, readers));
  });
  if (exifIfd !== null && exifIfd > 0 && base + exifIfd < buffer.length) {
    readIfdEntries(buffer, base, exifIfd, readers, (tag, type, entry) => {
      if (tag === TAG_DATETIME_ORIGINAL) {
        const stamp = parseExifDate(readTagValue(buffer, base, entry, readers));
        if (stamp !== null) result.takenAt = stamp;
      }
    });
  }
  if (result.orientation != null && (result.orientation < 1 || result.orientation > 8)) delete result.orientation;
  return result;
}

// --- Per-format header parsing ----------------------------------------------
function parseJpeg(buffer) {
  if (buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8) return null;
  const result = {};
  let offset = 2;
  while (offset + 4 <= buffer.length) {
    if (buffer[offset] !== 0xff) { offset++; continue; }
    const marker = buffer[offset + 1];
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd9)) { offset += 2; continue; }
    const size = buffer.readUInt16BE(offset + 2);
    if (size < 2) break;
    // SOF0..SOF15 minus DHT(C4)/JPG(C8)/DAC(CC): frame header carries dimensions.
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      if (offset + 9 <= buffer.length) {
        result.height = buffer.readUInt16BE(offset + 5);
        result.width = buffer.readUInt16BE(offset + 7);
      }
      break;                                             // EXIF (APP1) always precedes SOF
    }
    if (marker === 0xe1 && buffer.toString('ascii', offset + 4, offset + 10) === 'Exif\0\0') {
      // TIFF IFD0 width/height tags describe the embedded thumbnail in JPEG
      // EXIF; real pixel dimensions come from the SOF frame header only.
      const exif = parseTiff(buffer, offset + 10);
      if (exif.orientation != null) result.orientation = exif.orientation;
      if (exif.takenAt != null) result.takenAt = exif.takenAt;
    }
    offset += 2 + size;
  }
  return result;
}

function parsePng(buffer) {
  if (buffer.length < 24 || buffer.readUInt32BE(0) !== 0x89504e47) return null;
  if (buffer.toString('ascii', 12, 16) !== 'IHDR') return {};
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

function parseGif(buffer) {
  if (buffer.length < 10 || buffer.toString('ascii', 0, 3) !== 'GIF') return null;
  return { width: buffer.readUInt16LE(6), height: buffer.readUInt16LE(8) };
}

function parseWebp(buffer) {
  if (buffer.length < 30 || buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WEBP') return null;
  const chunk = buffer.toString('ascii', 12, 16);
  if (chunk === 'VP8X') return { width: 1 + buffer.readUIntLE(24, 3), height: 1 + buffer.readUIntLE(27, 3) };
  if (chunk === 'VP8L') {
    const bits = buffer.readUInt32LE(21);
    return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
  }
  if (chunk === 'VP8 ') return { width: buffer.readUInt16LE(26) & 0x3fff, height: buffer.readUInt16LE(28) & 0x3fff };
  return {};
}

// Header-only metadata: {width,height,orientation,takenAt} — any field may be
// absent. HEIC/HEIF boxes are deliberately not parsed here (they always take
// the transcode path, where ffmpeg resolves geometry itself).
function parseImageMetadata(buffer, extension) {
  extension = String(extension || '').toLowerCase();
  if (!Buffer.isBuffer(buffer) || !buffer.length) return {};
  let parsed = null;
  try {
    if (extension === '.jpg' || extension === '.jpeg') parsed = parseJpeg(buffer);
    else if (extension === '.png') parsed = parsePng(buffer);
    else if (extension === '.gif') parsed = parseGif(buffer);
    else if (extension === '.webp') parsed = parseWebp(buffer);
    else if (extension === '.tiff' || extension === '.dng') parsed = parseTiff(buffer, 0);
  } catch (error) { parsed = null; }
  if (!parsed) return {};
  const result = {};
  if (Number.isFinite(parsed.width) && parsed.width > 0 && Number.isFinite(parsed.height) && parsed.height > 0) {
    result.width = parsed.width; result.height = parsed.height;
  }
  if (parsed.orientation >= 1 && parsed.orientation <= 8) result.orientation = parsed.orientation;
  if (Number.isFinite(parsed.takenAt)) result.takenAt = parsed.takenAt;
  return result;
}

// The full -vf chain for a panel-fit encode: explicit orientation bake first,
// then the never-upscaling lanczos long-edge cap.
function fitFilterChain(orientation, targetLongEdge) {
  const target = Number(targetLongEdge) || PANEL_LONG_EDGE;
  const scale = "scale=w='min(" + target + ",iw)':h='min(" + target + ",ih)':force_original_aspect_ratio=decrease:flags=lanczos";
  const rotate = orientationFilter(orientation);
  return rotate ? rotate + ',' + scale : scale;
}

module.exports = {
  IMAGE_EXTENSIONS,
  TV_DECODABLE_EXTENSIONS,
  IMAGE_MIME,
  ORIGINAL_LONG_EDGE_LIMIT,
  PANEL_LONG_EDGE,
  isImageExtension,
  imageMime,
  decideFit,
  orientationFilter,
  orientedDimensions,
  parseExifDate,
  parseImageMetadata,
  fitFilterChain
};
