'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const render = require('../js/subtitle-render.js');

test('normalizeSubtitleText strips a UTF-8 BOM and reports the change', () => {
  const result = render.normalizeSubtitleText('﻿1\n00:00:01,000 --> 00:00:02,000\nHello\n');
  assert.equal(result.changed, true);
  assert.equal(result.text.startsWith('1\n'), true);
});

test('normalizeSubtitleText normalizes CRLF and lone CR to LF', () => {
  const result = render.normalizeSubtitleText('a\r\nb\rc\nd');
  assert.equal(result.text, 'a\nb\nc\nd');
  assert.equal(result.changed, true);
});

test('normalizeSubtitleText leaves clean UTF-8 LF text untouched', () => {
  const clean = '1\n00:00:01,000 --> 00:00:02,000\nHello\n';
  const result = render.normalizeSubtitleText(clean);
  assert.equal(result.changed, false);
  assert.equal(result.text, clean);
});

test('sanitizeCueMarkup escapes HTML so raw markup never reaches the DOM', () => {
  assert.equal(render.sanitizeCueMarkup('5 < 6 & "x"'), '5 &lt; 6 &amp; &quot;x&quot;');
  assert.equal(render.sanitizeCueMarkup('<script>alert(1)</script>hi'), 'alert(1)hi');
  assert.equal(render.sanitizeCueMarkup('<img src=x onerror=alert(1)>ok'), 'ok');
});

test('sanitizeCueMarkup keeps italic, bold and underline styling', () => {
  assert.equal(render.sanitizeCueMarkup('<i>He said</i> <b>no</b> <u>now</u>'), '<i>He said</i> <b>no</b> <u>now</u>');
  assert.equal(render.sanitizeCueMarkup('<I>upper</I>'), '<i>upper</i>');
});

test('sanitizeCueMarkup strips font tags and ASS override blocks', () => {
  assert.equal(render.sanitizeCueMarkup('<font color="#ff0">{\\an8}Top line</font>'), 'Top line');
  assert.equal(render.sanitizeCueMarkup('{\\i1}slanted{\\i0}'), 'slanted');
});

test('sanitizeCueMarkup closes unbalanced styling tags', () => {
  assert.equal(render.sanitizeCueMarkup('<i>never closed'), '<i>never closed</i>');
  assert.equal(render.sanitizeCueMarkup('stray close</i> text'), 'stray close text');
});

test('sanitizeCueMarkup renders multi-line cues as <br> from \\n, CRLF and <br> input', () => {
  assert.equal(render.sanitizeCueMarkup('line one\nline two'), 'line one<br>line two');
  assert.equal(render.sanitizeCueMarkup('line one\r\nline two'), 'line one<br>line two');
  assert.equal(render.sanitizeCueMarkup('line one<br/>line two'), 'line one<br>line two');
});

test('sanitizeCueMarkup drops blank lines and caps runaway cues', () => {
  assert.equal(render.sanitizeCueMarkup('  \n\nonly line\n   '), 'only line');
  const lines = render.sanitizeCueMarkup('a\nb\nc\nd\ne\nf').split('<br>');
  assert.equal(lines.length, 4);
  assert.equal(render.sanitizeCueMarkup(''), '');
  assert.equal(render.sanitizeCueMarkup(null), '');
});

test('subtitlePathForms tries the raw absolute path first, then a file:// URI', () => {
  const forms = render.subtitlePathForms('/opt/usr/app-content/content/movie.srt');
  assert.deepEqual(forms.map(entry => entry.form), ['raw', 'file_uri']);
  assert.equal(forms[0].path, '/opt/usr/app-content/content/movie.srt');
  assert.equal(forms[1].path, 'file:///opt/usr/app-content/content/movie.srt');
});

test('subtitlePathForms percent-encodes unsafe URI characters in the file form', () => {
  const forms = render.subtitlePathForms('/mnt/removable/My Movie #1.srt');
  assert.equal(forms[0].path, '/mnt/removable/My Movie #1.srt');
  assert.equal(forms[1].path, 'file:///mnt/removable/My%20Movie%20%231.srt');
});

test('subtitlePathForms accepts an existing file:// URI and derives the raw form', () => {
  const forms = render.subtitlePathForms('file:///mnt/removable/My%20Movie.srt');
  assert.deepEqual(forms.map(entry => entry.form), ['raw', 'file_uri']);
  assert.equal(forms[0].path, '/mnt/removable/My Movie.srt');
});

test('subtitlePathForms rejects relative and empty paths', () => {
  assert.deepEqual(render.subtitlePathForms('videos/movie.srt'), []);
  assert.deepEqual(render.subtitlePathForms(''), []);
});

test('clampCueDuration falls back for missing durations and caps extremes', () => {
  assert.equal(render.clampCueDuration(0), render.DEFAULT_CUE_MS);
  assert.equal(render.clampCueDuration('bogus'), render.DEFAULT_CUE_MS);
  assert.equal(render.clampCueDuration(-5), render.DEFAULT_CUE_MS);
  assert.equal(render.clampCueDuration(2500), 2500);
  assert.equal(render.clampCueDuration(600000), render.MAX_CUE_MS);
});

test('cue state shows sanitized text and expires on schedule', () => {
  let time = 1000;
  const state = render.createCueState({ now: () => time });
  const shown = state.show('<i>Hello</i>\nWorld', 2000);
  assert.equal(shown.visible, true);
  assert.equal(shown.html, '<i>Hello</i><br>World');
  assert.equal(shown.expiresAt, 3000);
  time = 2999;
  assert.equal(state.tick().visible, true);
  time = 3000;
  const expired = state.tick();
  assert.equal(expired.visible, false);
  assert.equal(expired.lastClearReason, 'expired');
});

test('cue state treats an empty firmware cue as a clear signal', () => {
  const state = render.createCueState({ now: () => 0 });
  state.show('visible text', 4000);
  const cleared = state.show('   ', 4000);
  assert.equal(cleared.visible, false);
  assert.equal(cleared.lastClearReason, 'empty_cue');
});

test('cue state clears across seek, suspend and track changes', () => {
  const state = render.createCueState({ now: () => 0 });
  state.show('one', 4000);
  assert.equal(state.onSeek().visible, false);
  assert.equal(state.snapshot().lastClearReason, 'seek');
  state.show('two', 4000);
  assert.equal(state.onSuspend().visible, false);
  assert.equal(state.snapshot().lastClearReason, 'suspend');
  state.show('three', 4000);
  assert.equal(state.onTrackChange().visible, false);
  assert.equal(state.snapshot().lastClearReason, 'track_change');
  assert.equal(state.snapshot().shownCount, 3);
});

test('cue state survives show after clear and counts renders for diagnostics', () => {
  let time = 0;
  const state = render.createCueState({ now: () => time });
  state.show('a', 1000);
  state.clear('stop');
  time = 50;
  const again = state.show('b', 1000);
  assert.equal(again.visible, true);
  assert.equal(again.shownCount, 2);
  assert.equal(again.expiresAt, 1050);
});
