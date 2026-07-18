'use strict';

const assert = require('node:assert/strict');
const { validateSrt } = require('../subtitle-format');

const valid = '1\r\n00:00:01,000 --> 00:00:02,250\r\nHello\r\n\r\n2\n00:00:03,000 --> 00:00:04,000\nWorld\n';
const result = validateSrt(valid);
assert.equal(result.cueCount, 2);
assert.equal(result.firstStartMs, 1000);
assert.equal(result.lastEndMs, 4000);
assert.throws(() => validateSrt('not subtitles\n'), /invalid index/i);
assert.throws(() => validateSrt('1\n00:00:02,000 --> 00:00:01,000\nBackwards\n'), /non-positive duration/i);
assert.throws(() => validateSrt(Buffer.from([0xff, 0xfe, 0x00, 0x00])), /encoded|encoding|valid/i);

// A8 corpus: legitimate real-world SRTs that the stricter validator wrongly
// rejected now parse.
assert.equal(validateSrt('1\n00:00:01.000 --> 00:00:02.000\nDot separator\n').cueCount, 1, "'.' millisecond separator is accepted");
assert.equal(validateSrt('1\n0:00:01,000 --> 0:00:02,000\nShort hour\n').cueCount, 1, '1-digit hours are accepted');
assert.equal(validateSrt('5\n00:00:01,000 --> 00:00:02,000\nA\n\n1\n00:00:03,000 --> 00:00:04,000\nB\n').cueCount, 2, 'non-monotonic / restarting indices are accepted');
const overlap = validateSrt('1\n00:00:05,000 --> 00:00:08,000\nLater\n\n2\n00:00:01,000 --> 00:00:03,000\nEarlier\n');
assert.equal(overlap.cueCount, 2, 'overlapping / out-of-order cues are accepted');
assert.equal(overlap.firstStartMs, 5000);
assert.equal(overlap.lastEndMs, 8000, 'lastEndMs is the maximum end even when cues are out of order');

// A8 guard: relaxing ordering must NOT admit non-subtitle text. A numbered block
// with no valid timing line, and a zero-duration cue, still fail.
assert.throws(() => validateSrt('1\nthis is not a timestamp line\nsome text\n'), /invalid timestamp/i, 'a numbered block without a timing line is still rejected');
assert.throws(() => validateSrt('1\n00:00:02,000 --> 00:00:02,000\nZero\n'), /non-positive duration/i, 'zero-duration cues are still rejected');

console.log('Subtitle format validation tests passed');
