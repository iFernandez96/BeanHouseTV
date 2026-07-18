'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const subtitles = require('../js/subtitle-cache.js');
const media = require('../js/media-parity.js');

const formats = {
  srt: '\uFEFF1\r\n00:00:01,000 --> 00:00:03,250\r\nHello, Coco!\r\n',
  vtt: 'WEBVTT\n\nintro\n00:01.000 --> 00:03.250 align:start\nHello, Panther!\n',
  ass: '[Script Info]\n[Events]\nDialogue: 0,0:00:01.00,0:00:03.25,Default,,0,0,0,,Hello, Mushu!',
  ssa: '[Script Info]\nDialogue: Marked=0,0:00:01.00,0:00:03.25,Default,Hello!',
  smi: '<SAMI><BODY><SYNC Start=1000>Hello</SYNC></BODY></SAMI>',
  sami: '<SAMI><BODY><SYNC Start=1000>Hello</SYNC></BODY></SAMI>'
};

test('supported subtitle formats validate representative real cue syntax', () => {
  for (const [extension, sample] of Object.entries(formats)) {
    assert.doesNotThrow(() => subtitles.validateInspection(extension, {
      size: Buffer.byteLength(sample), sample
    }, 1024 * 1024), extension);
  }
});

test('headers without playable cues are rejected rather than cached as subtitles', () => {
  for (const [extension, sample] of Object.entries({
    vtt: 'WEBVTT\n\nNOTE no cues yet',
    ass: '[Script Info]\n[Events]\nFormat: Layer, Start, End, Text',
    ssa: '[Script Info]\n[Events]',
    smi: '<SAMI><BODY>No synchronization point</BODY></SAMI>',
    sami: '<SAMI><BODY>No synchronization point</BODY></SAMI>'
  })) {
    assert.throws(() => subtitles.validateInspection(extension, {
      size: Buffer.byteLength(sample), sample
    }, 1024 * 1024), /valid .* cues/i, extension);
  }
});

test('SRT validation rejects malformed cue structure instead of trusting the extension', () => {
  for (const sample of [
    'not subtitles',
    '1\n00:00:02,000 --> 00:00:01,000\nBackwards',
    '1\n00:00:01,000 --> 00:00:02,000\n'
  ]) assert.throws(() => subtitles.validateInspection('srt', { size: Buffer.byteLength(sample), sample }, 1024 * 1024), /valid SRT/i);
});

test('a truncated inspection sample may end mid-cue without invalidating earlier SRT cues', () => {
  const sample = '1\n00:00:01,000 --> 00:00:02,000\nComplete\n\n2\n00:00:';
  assert.doesNotThrow(() => subtitles.validateInspection('srt', { size: 20000, sample, complete: false }, 1024 * 1024));
  assert.throws(() => subtitles.validateInspection('srt', { size: Buffer.byteLength(sample), sample, complete: true }, 1024 * 1024), /valid SRT/i);
});

test('video-to-sidecar mapping is case-insensitive, exact-prefix bounded and tag aware', () => {
  const matches = media.adjacentSubtitles('The.Show.S01E01.2160p.MKV', [
    'THE.SHOW.S01E01.2160P.srt',
    'The.Show.S01E01.2160p.en-US.sdh.vtt',
    'The.Show.S01E01.2160p.jpn.forced.ass',
    'The.Show.S01E01.2160p.commentary.ssa',
    'The.Show.S01E01.2160p2.en.srt',
    'The.Show.S01E01.en.srt',
    'The.Show.S01E01.2160p.en.txt'
  ]);

  assert.deepEqual(matches.map(item => item.name), [
    'THE.SHOW.S01E01.2160P.srt',
    'The.Show.S01E01.2160p.commentary.ssa',
    'The.Show.S01E01.2160p.en-US.sdh.vtt',
    'The.Show.S01E01.2160p.jpn.forced.ass'
  ]);
  const english = matches.find(item => item.language === 'en-us');
  assert(english);
  assert.equal(english.cc, true);
  assert.equal(english.label, 'EN-US · CC · VTT');
  assert.equal(matches.find(item => item.language === 'jpn').forced, true);
});

test('mapping keeps same-title videos isolated across common episode and cut suffixes', () => {
  assert.deepEqual(media.adjacentSubtitles('Movie.mkv', [
    'Movie.srt', 'Movie.en.srt', 'Movie.Extended.srt', 'Movie2.en.srt', 'Movie Night.en.srt'
  ]).map(item => item.name), ['Movie.srt', 'Movie.en.srt', 'Movie.Extended.srt']);
  assert.deepEqual(media.adjacentSubtitles('Show.S01E01.mp4', [
    'Show.S01E01.en.srt', 'Show.S01E010.en.srt', 'Show.S01E02.en.srt'
  ]).map(item => item.name), ['Show.S01E01.en.srt']);
});

console.log('BeanHouseTV subtitle parsing and video mapping tests passed');
