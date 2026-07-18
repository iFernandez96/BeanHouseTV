'use strict';

const assert = require('assert');
const policy = require('../image-policy');

// --- Extension / mime classification -----------------------------------------
assert.strictEqual(policy.isImageExtension('.jpg'), true);
assert.strictEqual(policy.isImageExtension('.JPG'.toLowerCase()), true);
assert.strictEqual(policy.isImageExtension('.heic'), true);
assert.strictEqual(policy.isImageExtension('.mp4'), false);
assert.strictEqual(policy.isImageExtension(''), false);
assert.strictEqual(policy.imageMime('.jpg'), 'image/jpeg');
assert.strictEqual(policy.imageMime('.jpeg'), 'image/jpeg');
assert.strictEqual(policy.imageMime('.png'), 'image/png');
assert.strictEqual(policy.imageMime('.webp'), 'image/webp');
assert.strictEqual(policy.imageMime('.heic'), 'image/heic');
assert.strictEqual(policy.imageMime('.xyz'), 'application/octet-stream');

// --- Fit decision (IMAGE-VIEWING.md §1) --------------------------------------
// No fit requested: always the original bytes, even for a 100 MP shot.
assert.deepStrictEqual(policy.decideFit({ extension: '.jpg', width: 12000, height: 9000 }),
  { mode: 'original', reason: 'fit-not-requested' });
// fit=auto + within the 4096 panel limit + TV-decodable: original bytes.
assert.deepStrictEqual(policy.decideFit({ extension: '.jpg', fit: 'auto', width: 4032, height: 3024 }),
  { mode: 'original', reason: 'within-panel-limit' });
// Exactly at the limit stays original; one past it re-encodes to 3840.
assert.strictEqual(policy.decideFit({ extension: '.png', fit: 'auto', width: 4096, height: 2000 }).mode, 'original');
const oversized = policy.decideFit({ extension: '.jpg', fit: 'auto', width: 4097, height: 3000 });
assert.strictEqual(oversized.mode, 'fit');
assert.strictEqual(oversized.reason, 'oversized');
assert.strictEqual(oversized.targetLongEdge, 3840);
// Portrait orientation: the LONG edge decides, not the width.
assert.strictEqual(policy.decideFit({ extension: '.jpg', fit: 'auto', width: 3000, height: 12000 }).mode, 'fit');
// HEIC always transcodes under fit (TV Chromium cannot decode it), any size.
const heic = policy.decideFit({ extension: '.heic', fit: 'auto', width: 1000, height: 800 });
assert.strictEqual(heic.mode, 'fit');
assert.strictEqual(heic.reason, 'codec');
assert.strictEqual(policy.decideFit({ extension: '.dng', fit: '4k', width: 100, height: 100 }).mode, 'fit');
// Unknown dimensions on a decodable codec: serve the original (never a blind re-encode).
assert.deepStrictEqual(policy.decideFit({ extension: '.webp', fit: 'auto' }),
  { mode: 'original', reason: 'dimensions-unknown' });
// fit=4k is an alias of auto.
assert.strictEqual(policy.decideFit({ extension: '.jpg', fit: '4k', width: 8000, height: 6000 }).mode, 'fit');
// Non-image passthrough.
assert.strictEqual(policy.decideFit({ extension: '.mp4', fit: 'auto', width: 8000, height: 6000 }).reason, 'not-image');

// --- Orientation -> ffmpeg filter mapping ------------------------------------
assert.strictEqual(policy.orientationFilter(1), null);
assert.strictEqual(policy.orientationFilter(undefined), null);
assert.strictEqual(policy.orientationFilter(2), 'hflip');
assert.strictEqual(policy.orientationFilter(3), 'transpose=1,transpose=1');
assert.strictEqual(policy.orientationFilter(4), 'vflip');
assert.strictEqual(policy.orientationFilter(5), 'transpose=0');
assert.strictEqual(policy.orientationFilter(6), 'transpose=1');   // the common phone portrait
assert.strictEqual(policy.orientationFilter(7), 'transpose=3');
assert.strictEqual(policy.orientationFilter(8), 'transpose=2');
assert.deepStrictEqual(policy.orientedDimensions(4000, 3000, 6), { width: 3000, height: 4000 });
assert.deepStrictEqual(policy.orientedDimensions(4000, 3000, 3), { width: 4000, height: 3000 });
assert.deepStrictEqual(policy.orientedDimensions(4000, 3000, null), { width: 4000, height: 3000 });

// The composed -vf chain: rotation bake precedes the never-upscale lanczos cap.
assert.strictEqual(policy.fitFilterChain(6, 3840),
  "transpose=1,scale=w='min(3840,iw)':h='min(3840,ih)':force_original_aspect_ratio=decrease:flags=lanczos");
assert.strictEqual(policy.fitFilterChain(1, 3840),
  "scale=w='min(3840,iw)':h='min(3840,ih)':force_original_aspect_ratio=decrease:flags=lanczos");

// --- EXIF date parsing --------------------------------------------------------
const stamp = policy.parseExifDate('2024:07:04 18:30:11');
assert.strictEqual(new Date(stamp).getFullYear(), 2024);
assert.strictEqual(new Date(stamp).getMonth(), 6);
assert.strictEqual(new Date(stamp).getDate(), 4);
assert.strictEqual(policy.parseExifDate('not a date'), null);
assert.strictEqual(policy.parseExifDate('0000:00:00 00:00:00'), null);   // camera default junk
assert.strictEqual(policy.parseExifDate('2024:13:04 18:30:11'), null);   // impossible month
assert.strictEqual(policy.parseExifDate(''), null);
assert.strictEqual(policy.parseExifDate(null), null);

// --- Header parsing: synthetic JPEG with EXIF (orientation 6 + DateTimeOriginal)
function buildExifTiff() {
  // Little-endian TIFF: IFD0 { Orientation=6, ExifIFD -> { DateTimeOriginal } }
  const ascii = '2023:12:25 09:15:30\0';
  const tiff = Buffer.alloc(8 + 2 + 24 + 4 + 2 + 12 + 4 + ascii.length);
  let o = 0;
  tiff.write('II', o); o += 2; tiff.writeUInt16LE(42, o); o += 2; tiff.writeUInt32LE(8, o); o += 4;
  tiff.writeUInt16LE(2, o); o += 2;                       // IFD0: 2 entries
  tiff.writeUInt16LE(0x0112, o); tiff.writeUInt16LE(3, o + 2); tiff.writeUInt32LE(1, o + 4); tiff.writeUInt16LE(6, o + 8); o += 12;
  const exifIfdOffset = 8 + 2 + 24 + 4;
  tiff.writeUInt16LE(0x8769, o); tiff.writeUInt16LE(4, o + 2); tiff.writeUInt32LE(1, o + 4); tiff.writeUInt32LE(exifIfdOffset, o + 8); o += 12;
  tiff.writeUInt32LE(0, o); o += 4;                       // next IFD
  tiff.writeUInt16LE(1, o); o += 2;                       // Exif IFD: 1 entry
  const asciiOffset = exifIfdOffset + 2 + 12 + 4;
  tiff.writeUInt16LE(0x9003, o); tiff.writeUInt16LE(2, o + 2); tiff.writeUInt32LE(ascii.length, o + 4); tiff.writeUInt32LE(asciiOffset, o + 8); o += 12;
  tiff.writeUInt32LE(0, o); o += 4;                       // next IFD
  tiff.write(ascii, o, 'ascii');
  return tiff;
}
function buildJpegWithExif() {
  const tiff = buildExifTiff();
  const app1Body = Buffer.concat([Buffer.from('Exif\0\0', 'ascii'), tiff]);
  const app1 = Buffer.concat([Buffer.from([0xff, 0xe1]), lengthField(app1Body.length + 2), app1Body]);
  // SOF0: 4000x3000
  const sof = Buffer.from([0xff, 0xc0, 0x00, 0x11, 0x08, 0x0b, 0xb8, 0x0f, 0xa0, 0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01]);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), app1, sof]);
}
function lengthField(value) { const b = Buffer.alloc(2); b.writeUInt16BE(value); return b; }

const jpegMeta = policy.parseImageMetadata(buildJpegWithExif(), '.jpg');
assert.strictEqual(jpegMeta.width, 4000);
assert.strictEqual(jpegMeta.height, 3000);
assert.strictEqual(jpegMeta.orientation, 6);
assert.strictEqual(new Date(jpegMeta.takenAt).getFullYear(), 2023);
assert.strictEqual(new Date(jpegMeta.takenAt).getMonth(), 11);
assert.strictEqual(new Date(jpegMeta.takenAt).getDate(), 25);

// JPEG without EXIF still yields dimensions.
const bareJpeg = Buffer.concat([Buffer.from([0xff, 0xd8]),
  Buffer.from([0xff, 0xc2, 0x00, 0x11, 0x08, 0x02, 0x00, 0x01, 0x00, 0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01])]);
const bareMeta = policy.parseImageMetadata(bareJpeg, '.jpg');
assert.strictEqual(bareMeta.width, 256);
assert.strictEqual(bareMeta.height, 512);
assert.strictEqual(bareMeta.orientation, undefined);

// PNG IHDR.
const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]),
  Buffer.from('IHDR', 'ascii'), Buffer.from([0x00, 0x00, 0x1e, 0x00, 0x00, 0x00, 0x0f, 0x00, 0x08, 0x06, 0x00, 0x00, 0x00])]);
assert.deepStrictEqual(policy.parseImageMetadata(png, '.png'), { width: 7680, height: 3840 });

// GIF logical screen descriptor.
const gif = Buffer.concat([Buffer.from('GIF89a', 'ascii'), Buffer.from([0x40, 0x01, 0xf0, 0x00, 0x00, 0x00, 0x00, 0x00])]);
assert.deepStrictEqual(policy.parseImageMetadata(gif, '.gif'), { width: 320, height: 240 });

// WebP VP8X extended header (24-bit canvas minus one).
const vp8x = Buffer.concat([Buffer.from('RIFF', 'ascii'), Buffer.from([0x00, 0x00, 0x00, 0x00]),
  Buffer.from('WEBPVP8X', 'ascii'), Buffer.from([0x0a, 0x00, 0x00, 0x00]),
  Buffer.from([0x00, 0x00, 0x00, 0x00]),                 // flags + reserved
  Buffer.from([0xff, 0x0f, 0x00]),                       // width-1 = 4095
  Buffer.from([0xff, 0x07, 0x00, 0x00, 0x00, 0x00])]);   // height-1 = 2047
assert.deepStrictEqual(policy.parseImageMetadata(vp8x, '.webp'), { width: 4096, height: 2048 });

// TIFF container (DNG shares the code path): IFD0 width/height/orientation.
function buildTiffImage() {
  const tiff = Buffer.alloc(8 + 2 + 36 + 4);
  let o = 0;
  tiff.write('MM', o); o += 2; tiff.writeUInt16BE(42, o); o += 2; tiff.writeUInt32BE(8, o); o += 4;
  tiff.writeUInt16BE(3, o); o += 2;
  tiff.writeUInt16BE(0x0100, o); tiff.writeUInt16BE(4, o + 2); tiff.writeUInt32BE(1, o + 4); tiff.writeUInt32BE(6016, o + 8); o += 12;
  tiff.writeUInt16BE(0x0101, o); tiff.writeUInt16BE(4, o + 2); tiff.writeUInt32BE(1, o + 4); tiff.writeUInt32BE(4016, o + 8); o += 12;
  tiff.writeUInt16BE(0x0112, o); tiff.writeUInt16BE(3, o + 2); tiff.writeUInt32BE(1, o + 4); tiff.writeUInt16BE(8, o + 8); o += 12;
  tiff.writeUInt32BE(0, o);
  return tiff;
}
const tiffMeta = policy.parseImageMetadata(buildTiffImage(), '.tiff');
assert.strictEqual(tiffMeta.width, 6016);
assert.strictEqual(tiffMeta.height, 4016);
assert.strictEqual(tiffMeta.orientation, 8);

// Hostile / truncated input never throws, returns {}.
assert.deepStrictEqual(policy.parseImageMetadata(Buffer.from([0xff, 0xd8, 0xff]), '.jpg'), {});
assert.deepStrictEqual(policy.parseImageMetadata(Buffer.alloc(0), '.png'), {});
assert.deepStrictEqual(policy.parseImageMetadata(Buffer.from('garbage that is not an image at all'), '.webp'), {});
assert.deepStrictEqual(policy.parseImageMetadata(null, '.jpg'), {});
assert.deepStrictEqual(policy.parseImageMetadata(Buffer.from('II*\0'), '.dng'), {});

console.log('Image policy checks passed (fit decision, EXIF parse, header dimensions)');
