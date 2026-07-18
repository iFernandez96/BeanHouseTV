'use strict';

const assert = require('assert');
const { TARGET, classifyProbe } = require('../media-compatibility');

function video(overrides = {}) {
  return {
    index: 0, codec_type: 'video', codec_name: 'h264', profile: 'High', level: 41,
    width: 1920, height: 1080, pix_fmt: 'yuv420p', avg_frame_rate: '24000/1001',
    bit_rate: '12000000', color_transfer: 'bt709', color_primaries: 'bt709', color_space: 'bt709',
    ...overrides
  };
}

function audio(overrides = {}) {
  return { index: 1, codec_type: 'audio', codec_name: 'aac', profile: 'LC', channels: 2, channel_layout: 'stereo', sample_rate: '48000', bit_rate: '192000', tags: { language: 'eng' }, ...overrides };
}

function subtitle(overrides = {}) {
  return { index: 2, codec_type: 'subtitle', codec_name: 'subrip', tags: { language: 'eng', title: 'English' }, disposition: { default: 1, forced: 0 }, ...overrides };
}

function probe(streams, formatOverrides = {}) {
  return { streams, format: { format_name: 'mov,mp4,m4a,3gp,3g2,mj2', duration: '3600', bit_rate: '12500000', ...formatOverrides } };
}

const cases = [
  {
    name: 'H.264 High/AAC MP4 direct plays', fileName: 'film.mp4',
    input: probe([video(), audio(), subtitle()]), expected: 'direct_play', reason: 'profile_match'
  },
  {
    name: 'AV1 Main 10-bit HDR10 MP4 direct plays', fileName: 'hdr.mp4',
    input: probe([video({ codec_name: 'av1', profile: 'Main', level: 13, width: 3840, height: 2160, pix_fmt: 'yuv420p10le', avg_frame_rate: '60/1', bit_rate: '35000000', color_transfer: 'smpte2084', color_primaries: 'bt2020', color_space: 'bt2020nc' }), audio()]),
    expected: 'direct_play', reason: 'hdr_supported'
  },
  {
    name: 'HEVC in MOV requires remux', fileName: 'camera.mov',
    input: probe([video({ codec_name: 'hevc', profile: 'Main', level: 123, pix_fmt: 'yuv420p', bit_rate: '30000000' }), audio()]),
    expected: 'remux_needed', reason: 'container_remux'
  },
  {
    name: 'VP9 in Matroska requires WebM remux', fileName: 'film.mkv',
    input: probe([video({ codec_name: 'vp9', profile: 'Profile 0', level: 31, pix_fmt: 'yuv420p', bit_rate: '15000000' }), audio({ codec_name: 'opus' })], { format_name: 'matroska,webm' }),
    expected: 'remux_needed', reason: 'container_remux'
  },
  {
    name: 'H.264 High 10 requires conversion', fileName: 'high10.mkv',
    input: probe([video({ profile: 'High 10', pix_fmt: 'yuv420p10le' }), audio()], { format_name: 'matroska,webm' }),
    expected: 'conversion_needed', reason: 'video_profile_unsupported'
  },
  {
    name: 'HEVC Main10 HDR10 uses the physically verified Q7F capability', fileName: 'main10.mkv',
    input: probe([video({ codec_name: 'hevc', profile: 'Main 10', level: 153, width: 3840, height: 2160, avg_frame_rate: '60/1', pix_fmt: 'yuv420p10le', bit_rate: '65000000', color_transfer: 'smpte2084', color_primaries: 'bt2020', color_space: 'bt2020nc' }), audio()], { format_name: 'matroska,webm', bit_rate: '65500000' }),
    expected: 'direct_play', reason: 'device_verified_main10'
  },
  {
    name: '4K H.264 120 fps requires conversion', fileName: 'fast.mp4',
    input: probe([video({ width: 3840, height: 2160, level: 51, avg_frame_rate: '120/1', bit_rate: '50000000' }), audio()]),
    expected: 'conversion_needed', reason: 'video_frame_rate_exceeded'
  },
  {
    name: 'H.264 over 60 Mbps requires conversion', fileName: 'high-bitrate.mp4',
    input: probe([video({ bit_rate: '61000000' }), audio()], { bit_rate: '61500000' }),
    expected: 'conversion_needed', reason: 'video_bitrate_exceeded'
  },
  {
    name: 'DTS-only audio requires conversion', fileName: 'dts.mkv',
    input: probe([video(), audio({ codec_name: 'dts', profile: 'DTS', bit_rate: '1500000' })], { format_name: 'matroska,webm' }),
    expected: 'conversion_needed', reason: 'audio_codec_conversion'
  },
  {
    name: 'AAC alternate keeps DTS media direct playable', fileName: 'dual-audio.mkv',
    input: probe([video(), audio(), audio({ index: 2, codec_name: 'dts', profile: 'DTS', bit_rate: '1500000' })], { format_name: 'matroska,webm' }),
    expected: 'direct_play', reason: 'alternate_audio_required'
  },
  {
    name: 'missing H.264 profile is unknown', fileName: 'unknown-profile.mp4',
    input: probe([video({ profile: undefined }), audio()]), expected: 'unknown', reason: 'video_profile_unknown'
  },
  {
    name: 'missing bitrate is unknown', fileName: 'unknown-rate.mp4',
    input: probe([video({ bit_rate: undefined }), audio()], { bit_rate: undefined }), expected: 'unknown', reason: 'video_bitrate_unknown'
  },
  {
    name: 'unrecognized video codec is unknown', fileName: 'future.mkv',
    input: probe([video({ codec_name: 'future_codec' }), audio()], { format_name: 'matroska,webm' }), expected: 'unknown', reason: 'video_codec_unverified'
  },
  {
    name: 'audio-only input is unsupported', fileName: 'audio.mp4',
    input: probe([audio()]), expected: 'unsupported', reason: 'video_missing'
  },
  {
    name: 'unsupported image subtitles do not falsely claim subtitle support', fileName: 'pgs.mkv',
    input: probe([video(), audio(), subtitle({ codec_name: 'hdmv_pgs_subtitle' })], { format_name: 'matroska,webm' }), expected: 'direct_play', reason: 'subtitle_not_direct'
  }
];

for (const item of cases) {
  const result = classifyProbe(item.input, { fileName: item.fileName });
  assert.strictEqual(result.decision, item.expected, item.name);
  assert.strictEqual(result.green, item.expected === 'direct_play', `${item.name}: green state`);
  if (result.green) assert.ok(result.reasons.every(reason => reason.severity !== 'error'), `${item.name}: green result contains an error reason`);
  assert.ok(result.reasons.some(reason => reason.code === item.reason), `${item.name}: expected ${item.reason}; got ${result.reasons.map(reason => reason.code).join(', ')}`);
  assert.strictEqual(result.target.model, 'SAMSUNG_2025_UHD_REFERENCE');
  assert.strictEqual(result.target.modelGroup, '25TV_PREMIUM4');
  assert.strictEqual(result.schemaVersion, 1);
}

const detailed = classifyProbe(cases[1].input, { fileName: cases[1].fileName });
assert.deepStrictEqual(detailed.media.container.ffprobeNames, ['mov', 'mp4', 'm4a', '3gp', '3g2', 'mj2']);
assert.strictEqual(detailed.media.video[0].profile, 'Main');
assert.strictEqual(detailed.media.video[0].bitDepth, 10);
assert.strictEqual(detailed.media.video[0].frameRate, 60);
assert.strictEqual(detailed.media.video[0].bitrate, 35000000);
assert.strictEqual(detailed.media.video[0].hdr, 'hdr10_pq');
assert.strictEqual(detailed.media.audio[0].channels, 2);
assert.strictEqual(detailed.media.audio[0].sampleRate, 48000);
assert.strictEqual(classifyProbe({}, { fileName: 'empty.mp4' }).green, false);
assert.deepStrictEqual(TARGET.model, 'SAMSUNG_2025_UHD_REFERENCE');
assert.strictEqual(TARGET.firmwareEvidence.hevcMain10, true);
assert.strictEqual(TARGET.firmwareEvidence.hdr10, true);

console.log(`Samsung media compatibility tests passed (${cases.length} table cases)`);
