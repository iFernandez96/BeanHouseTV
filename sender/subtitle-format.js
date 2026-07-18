'use strict';

const { TextDecoder } = require('util');

const DEFAULT_MAX_BYTES = 5 * 1024 * 1024;
// A8: accept the millisecond separator as either ',' (SubRip) or '.' (VTT-style,
// which many real-world .srt files use) and 1-to-3-digit hours. The HH:MM:SS
// structure and 3-digit ms are still required, so this widens acceptance of
// legitimate files without weakening the discriminator against non-subtitle text.
const timingPattern = /^(\d{1,3}):([0-5]\d):([0-5]\d)[.,](\d{3})\s+-->\s+(\d{1,3}):([0-5]\d):([0-5]\d)[.,](\d{3})(?:\s+.*)?$/;

function timestampMs(parts, offset) {
  return (((Number(parts[offset]) * 60 + Number(parts[offset + 1])) * 60 + Number(parts[offset + 2])) * 1000) + Number(parts[offset + 3]);
}

function decodeUtf8(input) {
  if (typeof input === 'string') return input;
  const bytes = Buffer.isBuffer(input) ? input : Buffer.from(input || []);
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

function validateSrt(input, maxBytes = DEFAULT_MAX_BYTES) {
  const size = typeof input === 'string' ? Buffer.byteLength(input) : Number(input && input.byteLength) || 0;
  if (!size) throw new Error('The SRT file is empty.');
  if (size > maxBytes) throw new Error('The SRT file is too large.');

  const text = decodeUtf8(input).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  if (text.includes('\u0000')) throw new Error('The SRT file contains binary data.');
  const blocks = text.trim().split(/\n{2,}/);
  let firstStart = -1;
  let lastEnd = -1;

  // A8: cue index monotonicity and start ordering are intentionally NOT enforced.
  // Real, playable subtitles restart indices per language, carry duplicate/0
  // indices, and overlap (SDH/karaoke) cues out of order; most players ignore the
  // index entirely. The per-cue timing/duration/text checks below remain the
  // discriminator against non-subtitle text, so relaxing ordering does not admit
  // arbitrary files (verified by the real-world corpus in the tests).
  blocks.forEach((block, position) => {
    const lines = block.split('\n');
    if (lines.length < 3 || !/^\d+$/.test(lines[0].trim())) throw new Error(`SRT cue ${position + 1} has an invalid index.`);
    const index = Number(lines[0].trim());
    if (!Number.isSafeInteger(index)) throw new Error(`SRT cue ${position + 1} has an invalid index.`);
    const timing = timingPattern.exec(lines[1].trim());
    if (!timing) throw new Error(`SRT cue ${index} has an invalid timestamp.`);
    const start = timestampMs(timing, 1);
    const end = timestampMs(timing, 5);
    if (end <= start) throw new Error(`SRT cue ${index} has a non-positive duration.`);
    if (!lines.slice(2).some(line => line.trim())) throw new Error(`SRT cue ${index} has no subtitle text.`);
    if (firstStart < 0) firstStart = start;
    if (end > lastEnd) lastEnd = end;
  });

  if (!blocks.length || firstStart < 0) throw new Error('The SRT file has no valid cues.');
  return { valid: true, cueCount: blocks.length, firstStartMs: firstStart, lastEndMs: lastEnd, size };
}

module.exports = { DEFAULT_MAX_BYTES, validateSrt };
