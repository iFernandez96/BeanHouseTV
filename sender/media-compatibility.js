'use strict';

const path = require('path');

const TARGET = Object.freeze({
  manufacturer: 'Samsung',
  model: 'SAMSUNG_2025_UHD_REFERENCE',
  year: 2025,
  modelGroup: '25TV_PREMIUM4',
  firmwareEvidence: Object.freeze({
    verifiedAt: '2026-07-15',
    hevcMain10: true,
    hdr10: true,
    maxVerifiedWidth: 3840,
    maxVerifiedHeight: 2160,
    maxVerifiedFps: 60,
    maxVerifiedMbps: 65.9
  }),
  specification: 'https://developer.samsung.com/smarttv/develop/specifications/media-specifications/2025-tv-video-specifications.html',
  modelGroups: 'https://developer.samsung.com/smarttv/develop/specifications/tv-model-groups.html'
});

const SAMPLE_RATES = new Set([8000, 11025, 12000, 16000, 22050, 24000, 32000, 44100, 48000]);
const DIRECT_AUDIO = new Set(['aac', 'ac3', 'eac3', 'mp2', 'mp3', 'opus', 'ac4', 'mpegh_3d_audio', 'pcm_s16le', 'pcm_s16be', 'pcm_s24le', 'pcm_s24be', 'pcm_alaw', 'pcm_mulaw', 'adpcm_ima_wav', 'adpcm_ms']);
const CONVERTIBLE_AUDIO = new Set(['dts', 'truehd', 'flac', 'vorbis', 'wma1', 'wma2', 'wmav1', 'wmav2', 'wmavoice', 'amr_nb', 'amr_wb', 'qcelp']);
const DIRECT_SUBTITLES = new Set(['subrip', 'srt', 'ass', 'ssa', 'webvtt', 'mov_text', 'text']);
const VIDEO_RULES = Object.freeze({
  h264: { label: 'H.264', containers: ['mp4', 'matroska', 'mov', 'mpegts'], profiles: ['baseline', 'constrained baseline', 'main', 'high'], maxWidth: 4096, maxHeight: 2160, maxFps: 60, fhdFps: 120, maxMbps: 60, maxBits: 8, fhdLevel: 42, uhdLevel: 51 },
  hevc: { label: 'HEVC', containers: ['mp4', 'matroska', 'mpegts'], profiles: ['main', 'main 10'], maxWidth: 4096, maxHeight: 2160, maxFps: 60, fhdFps: 120, maxMbps: 80, maxBits: 10, fhdLevel: 41, uhdLevel: 52 },
  av1: { label: 'AV1', containers: ['mp4', 'matroska', 'webm', 'mpegts'], maxWidth: 3840, maxHeight: 2160, maxFps: 120, maxMbps: 40, maxBits: 10 },
  vp9: { label: 'VP9', containers: ['webm'], profiles: ['profile 0', 'profile 2', '0', '2'], maxWidth: 3840, maxHeight: 2160, maxFps: 60, maxMbps: 80, maxBits: 10 },
  vp8: { label: 'VP8', containers: ['webm'], maxWidth: 1920, maxHeight: 1080, maxFps: 60, maxMbps: 20, maxBits: 8 },
  mjpeg: { label: 'Motion JPEG', containers: ['mp4', 'matroska', 'mov', 'mpegts'], maxWidth: 4096, maxHeight: 2160, maxFps: 30, maxMbps: 80, maxBits: 8 },
  mpeg4: { label: 'MPEG-4 Part 2', containers: ['mp4', 'matroska', 'mov', 'mpegts'], maxWidth: 1920, maxHeight: 1080, maxFps: 60, maxMbps: 20, maxBits: 8 },
  mpeg2video: { label: 'MPEG-2', containers: ['matroska', 'mpegts'], maxWidth: 1920, maxHeight: 1080, maxFps: 60, maxMbps: 20, maxBits: 8 },
  mpeg1video: { label: 'MPEG-1', containers: ['matroska', 'mpegts'], maxWidth: 1920, maxHeight: 1080, maxFps: 60, maxMbps: 20, maxBits: 8 }
});
const KNOWN_CONVERTIBLE_VIDEO = new Set(['vc1', 'wmv1', 'wmv2', 'wmv3', 'h263', 'flv1', 'theora', 'prores', 'dnxhd', 'dvvideo']);

function finiteNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : null;
}

function ratio(value) {
  if (typeof value === 'number') return Number.isFinite(value) && value > 0 ? value : null;
  const match = /^(\d+(?:\.\d+)?)(?:\/(\d+(?:\.\d+)?))?$/.exec(String(value || '').trim());
  if (!match) return null;
  const numerator = Number(match[1]), denominator = Number(match[2] || 1);
  return denominator > 0 && numerator > 0 ? numerator / denominator : null;
}

function normalizedLevel(value, codec) {
  const level = finiteNumber(value);
  if (level === null || level === 0 || level === 99) return null;
  if (codec === 'hevc') {
    const hevcLevels = { 30: 10, 60: 20, 63: 21, 90: 30, 93: 31, 120: 40, 123: 41, 150: 50, 153: 51, 156: 52, 180: 60, 183: 61, 186: 62 };
    return hevcLevels[level] || null;
  }
  return level < 10 ? Math.round(level * 10) : Math.round(level);
}

function bitDepth(stream) {
  const explicit = finiteNumber(stream.bits_per_raw_sample) || finiteNumber(stream.bits_per_sample);
  if (explicit) return explicit;
  const pixelFormat = String(stream.pix_fmt || '').toLowerCase();
  const match = /(?:p|gbrp|gray)(9|10|12|14|16)(?:le|be)?$/.exec(pixelFormat) || /p0(10|12|16)(?:le|be)?$/.exec(pixelFormat) || /(?:^|[^0-9])(9|10|12|14|16)(?:le|be)?$/.exec(pixelFormat);
  if (match) return Number(match[1]);
  if (/^(?:nv12|nv21|yuyv422|uyvy422)$/.test(pixelFormat)) return 8;
  if (/^(?:yuv|yuva|nv|rgb|bgr|gbrp|gray).*(?:p|420|422|444|24|32)(?:le|be)?$/.test(pixelFormat)) return 8;
  return null;
}

function extensionContainer(fileName) {
  const extension = path.extname(String(fileName || '')).toLowerCase();
  if (['.mp4', '.m4v'].includes(extension)) return 'mp4';
  if (extension === '.mov') return 'mov';
  if (extension === '.mkv') return 'matroska';
  if (extension === '.webm') return 'webm';
  if (['.ts', '.m2ts', '.mts'].includes(extension)) return 'mpegts';
  return null;
}

function formatContainer(formatName) {
  const names = String(formatName || '').toLowerCase().split(',');
  if (names.includes('webm') && names.includes('matroska')) return null;
  if (names.includes('webm')) return 'webm';
  if (names.includes('matroska')) return 'matroska';
  if (names.includes('mpegts')) return 'mpegts';
  if (names.some(name => ['mov', 'mp4', 'm4a', '3gp', '3g2', 'mj2'].includes(name))) return 'mp4';
  return null;
}

function hdrKind(value) {
  const transfer = String(value || '').toLowerCase();
  if (transfer === 'smpte2084') return 'hdr10_pq';
  if (transfer === 'arib-std-b67') return 'hlg';
  if (['bt709', 'bt470bg', 'smpte170m', 'gamma22', 'gamma28', 'iec61966-2-1'].includes(transfer)) return 'sdr';
  return transfer ? 'unknown' : null;
}

function streamBitrate(stream, format, videoCount) {
  const direct = finiteNumber(stream.bit_rate);
  if (direct) return { value: direct, source: 'stream' };
  const aggregate = finiteNumber(format && format.bit_rate);
  if (aggregate && videoCount === 1) return { value: aggregate, source: 'format_upper_bound' };
  return { value: null, source: null };
}

function analyzeProbe(probe, options = {}) {
  const format = probe && probe.format && typeof probe.format === 'object' ? probe.format : {};
  const streams = probe && Array.isArray(probe.streams) ? probe.streams : [];
  const fileContainer = extensionContainer(options.fileName);
  const detectedContainer = formatContainer(format.format_name);
  const container = fileContainer || detectedContainer;
  const videos = streams.filter(stream => stream && stream.codec_type === 'video' && !(stream.disposition && Number(stream.disposition.attached_pic) === 1));
  const audios = streams.filter(stream => stream && stream.codec_type === 'audio');
  const subtitles = streams.filter(stream => stream && stream.codec_type === 'subtitle');
  return {
    container: { name: container, extension: path.extname(String(options.fileName || '')).toLowerCase() || null, ffprobeNames: String(format.format_name || '').split(',').filter(Boolean) },
    durationSeconds: finiteNumber(format.duration),
    bitrate: finiteNumber(format.bit_rate),
    video: videos.map(stream => {
      const bitrate = streamBitrate(stream, format, videos.length);
      return {
        index: finiteNumber(stream.index), codec: String(stream.codec_name || '').toLowerCase() || null,
        profile: String(stream.profile || '').trim() || null, level: normalizedLevel(stream.level, String(stream.codec_name || '').toLowerCase()),
        width: finiteNumber(stream.width), height: finiteNumber(stream.height), pixelFormat: String(stream.pix_fmt || '') || null,
        bitDepth: bitDepth(stream), frameRate: ratio(stream.avg_frame_rate) || ratio(stream.r_frame_rate),
        bitrate: bitrate.value, bitrateSource: bitrate.source, colorTransfer: String(stream.color_transfer || '') || null,
        colorPrimaries: String(stream.color_primaries || '') || null, colorSpace: String(stream.color_space || '') || null,
        hdr: hdrKind(stream.color_transfer), codecTag: String(stream.codec_tag_string || '') || null
      };
    }),
    audio: audios.map(stream => ({
      index: finiteNumber(stream.index), codec: String(stream.codec_name || '').toLowerCase() || null,
      profile: String(stream.profile || '').trim() || null, channels: finiteNumber(stream.channels),
      channelLayout: String(stream.channel_layout || '') || null, sampleRate: finiteNumber(stream.sample_rate),
      bitrate: finiteNumber(stream.bit_rate), language: stream.tags && stream.tags.language ? String(stream.tags.language) : null
    })),
    subtitles: subtitles.map(stream => ({
      index: finiteNumber(stream.index), codec: String(stream.codec_name || '').toLowerCase() || null,
      language: stream.tags && stream.tags.language ? String(stream.tags.language) : null,
      title: stream.tags && stream.tags.title ? String(stream.tags.title) : null,
      forced: !!(stream.disposition && Number(stream.disposition.forced) === 1),
      default: !!(stream.disposition && Number(stream.disposition.default) === 1)
    }))
  };
}

function classifyProbe(probe, options = {}) {
  const media = analyzeProbe(probe, options);
  const reasons = [];
  let needsRemux = false, needsVideoConversion = false, needsAudioConversion = false, unknown = false, unsupported = false;
  const add = (code, severity, message, streamType, streamIndex) => {
    const reason = { code, severity, message, ...(streamType ? { streamType } : {}), ...(streamIndex !== null && streamIndex !== undefined ? { streamIndex } : {}) };
    reasons.push(reason);
    return reason;
  };

  if (!media.container.name) {
    unknown = true;
    add('container_unknown', 'error', 'The container could not be identified.', 'container');
  }
  if (!media.video.length) {
    unsupported = true;
    add('video_missing', 'error', 'No playable video stream was found.', 'video');
  }
  if (media.video.length > 1) add('multiple_video_streams', 'warning', 'Multiple video streams were found; only the primary stream is evaluated for playback.', 'video');

  const video = media.video[0];
  if (video) {
    const rule = VIDEO_RULES[video.codec];
    if (!video.codec) {
      unknown = true;
      add('video_codec_unknown', 'error', 'The video codec is missing from probe data.', 'video', video.index);
    } else if (!rule) {
      if (KNOWN_CONVERTIBLE_VIDEO.has(video.codec)) {
        needsVideoConversion = true;
        add('video_codec_conversion', 'error', `${video.codec.toUpperCase()} is not directly supported by this 2025 Samsung profile; video conversion is required.`, 'video', video.index);
      } else {
        unknown = true;
        add('video_codec_unverified', 'error', `${video.codec.toUpperCase()} is not covered by the anonymized 2025 UHD capability profile.`, 'video', video.index);
      }
    } else {
      if (media.container.name && !rule.containers.includes(media.container.name)) {
        needsRemux = true;
        add('container_remux', 'error', `${rule.label} is supported, but not in the ${media.container.name} container; remuxing is required.`, 'container');
      }
      if (!video.width || !video.height) {
        unknown = true;
        add('video_dimensions_unknown', 'error', 'Video dimensions are missing.', 'video', video.index);
      } else if (video.width > rule.maxWidth || video.height > rule.maxHeight) {
        needsVideoConversion = true;
        add('video_resolution_exceeded', 'error', `${video.width}×${video.height} exceeds the ${rule.maxWidth}×${rule.maxHeight} limit for ${rule.label}.`, 'video', video.index);
      }
      if (!video.frameRate) {
        unknown = true;
        add('video_frame_rate_unknown', 'error', 'Video frame rate is missing.', 'video', video.index);
      } else {
        const fhd = video.width && video.height && video.width <= 1920 && video.height <= 1080;
        const maxFps = fhd && rule.fhdFps ? rule.fhdFps : rule.maxFps;
        if (video.frameRate > maxFps + 0.01) {
          needsVideoConversion = true;
          add('video_frame_rate_exceeded', 'error', `${video.frameRate.toFixed(3)} fps exceeds the ${maxFps} fps limit for ${rule.label} at this resolution.`, 'video', video.index);
        }
      }
      if (!video.bitrate) {
        unknown = true;
        add('video_bitrate_unknown', 'error', 'Video bitrate is missing.', 'video', video.index);
      } else if (video.bitrate > rule.maxMbps * 1000000) {
        needsVideoConversion = true;
        add('video_bitrate_exceeded', 'error', `${(video.bitrate / 1000000).toFixed(1)} Mbps exceeds the ${rule.maxMbps} Mbps limit for ${rule.label}.`, 'video', video.index);
      }
      if (!video.pixelFormat || !video.bitDepth) {
        unknown = true;
        add('video_bit_depth_unknown', 'error', 'Pixel format or bit depth is missing.', 'video', video.index);
      } else if (video.bitDepth > rule.maxBits) {
        needsVideoConversion = true;
        add('video_bit_depth_exceeded', 'error', `${video.bitDepth}-bit ${rule.label} is outside this model profile's ${rule.maxBits}-bit direct-play limit.`, 'video', video.index);
      }
      if (rule.profiles) {
        if (!video.profile) {
          unknown = true;
          add('video_profile_unknown', 'error', `${rule.label} profile is missing.`, 'video', video.index);
        } else if (!rule.profiles.includes(video.profile.toLowerCase())) {
          needsVideoConversion = true;
          add('video_profile_unsupported', 'error', `${video.profile} is not a supported ${rule.label} profile for this model group.`, 'video', video.index);
        }
      }
      if (video.codec === 'hevc' && video.profile && video.profile.toLowerCase() === 'main 10' && video.bitDepth === 10) {
        add('device_verified_main10', 'info', 'HEVC Main10 is verified on this physical Q7F; use the original stream.', 'video', video.index);
      }
      if (rule.fhdLevel || rule.uhdLevel) {
        if (!video.level) {
          unknown = true;
          add('video_level_unknown', 'error', `${rule.label} level is missing.`, 'video', video.index);
        } else {
          const fhd = video.width && video.height && video.width <= 1920 && video.height <= 1080;
          const maxLevel = fhd ? rule.fhdLevel : rule.uhdLevel;
          if (video.level > maxLevel) {
            needsVideoConversion = true;
            add('video_level_exceeded', 'error', `${rule.label} level ${(video.level / 10).toFixed(1)} exceeds the ${(maxLevel / 10).toFixed(1)} limit at this resolution.`, 'video', video.index);
          }
        }
      }
      if (!video.colorTransfer) {
        add('hdr_transfer_unreported', 'warning', 'HDR transfer metadata is not reported; playback is evaluated as SDR.', 'video', video.index);
      } else if (video.hdr === 'unknown') {
        unknown = true;
        add('hdr_transfer_unknown', 'error', `${video.colorTransfer} transfer characteristics are not verified for this TV.`, 'video', video.index);
      } else if (video.hdr === 'hdr10_pq' || video.hdr === 'hlg') {
        add('hdr_supported', 'info', `${video.hdr === 'hdr10_pq' ? 'HDR10/PQ' : 'HLG'} transfer metadata is supported by the target TV.`, 'video', video.index);
      }
    }
  }

  let directAudioCount = 0;
  const nonDirectAudioReasons = [];
  for (const audio of media.audio) {
    if (!audio.codec) {
      unknown = true;
      add('audio_codec_unknown', 'error', 'An audio stream has no codec identifier.', 'audio', audio.index);
      continue;
    }
    let direct = DIRECT_AUDIO.has(audio.codec) || (audio.codec === 'vorbis' && media.container.name === 'webm');
    if (audio.codec === 'dts' || /^wma/.test(audio.codec)) direct = false;
    if (!direct) {
      if (CONVERTIBLE_AUDIO.has(audio.codec)) {
        nonDirectAudioReasons.push(add('audio_codec_conversion', 'error', `${audio.codec.toUpperCase()} audio is not directly supported and must be converted.`, 'audio', audio.index));
      } else {
        unknown = true;
        add('audio_codec_unverified', 'error', `${audio.codec.toUpperCase()} audio is not covered by this TV profile.`, 'audio', audio.index);
      }
      continue;
    }
    if (!audio.channels) {
      unknown = true;
      add('audio_channels_unknown', 'error', `Channel count is missing for ${audio.codec.toUpperCase()} audio.`, 'audio', audio.index);
      direct = false;
    } else if (audio.channels > 6) {
      add('audio_channels_exceeded', 'error', `${audio.channels}-channel ${audio.codec.toUpperCase()} exceeds the verified 5.1-channel path.`, 'audio', audio.index);
      direct = false;
    }
    if (!audio.sampleRate) {
      unknown = true;
      add('audio_sample_rate_unknown', 'error', `Sample rate is missing for ${audio.codec.toUpperCase()} audio.`, 'audio', audio.index);
      direct = false;
    } else if (!SAMPLE_RATES.has(audio.sampleRate)) {
      add('audio_sample_rate_conversion', 'error', `${audio.sampleRate} Hz is outside Samsung's published 8–48 kHz sample-rate set.`, 'audio', audio.index);
      direct = false;
    }
    if (direct) directAudioCount += 1;
  }
  if (media.audio.length && directAudioCount === 0 && !unknown) needsAudioConversion = true;
  if (media.audio.length && directAudioCount > 0 && directAudioCount < media.audio.length) {
    for (const reason of nonDirectAudioReasons) {
      reason.severity = 'warning';
      reason.message = reason.message.replace(' and must be converted.', '; this alternate track must not be selected.');
    }
    add('alternate_audio_required', 'warning', 'At least one audio track is directly playable; unsupported tracks must not be selected.', 'audio');
  }
  if (!media.audio.length) add('audio_missing', 'warning', 'No audio stream was found.', 'audio');

  for (const subtitle of media.subtitles) {
    if (!subtitle.codec) add('subtitle_codec_unknown', 'warning', 'A subtitle track has no codec identifier.', 'subtitle', subtitle.index);
    else if (!DIRECT_SUBTITLES.has(subtitle.codec)) add('subtitle_not_direct', 'warning', `${subtitle.codec.toUpperCase()} subtitles may be unavailable without extraction or conversion.`, 'subtitle', subtitle.index);
  }

  if (needsAudioConversion && directAudioCount > 0) needsAudioConversion = false;
  let decision;
  if (unsupported) decision = 'unsupported';
  else if (unknown) decision = 'unknown';
  else if (needsVideoConversion || needsAudioConversion) decision = 'conversion_needed';
  else if (needsRemux) decision = 'remux_needed';
  else decision = 'direct_play';

  const summaries = {
    direct_play: 'This video can play as-is on the configured 2025 UHD capability profile.',
    remux_needed: 'The media codecs fit the TV, but the container must be changed without re-encoding.',
    conversion_needed: 'One or more streams exceed the TV profile and must be converted.',
    unsupported: 'This input does not contain a playable video program.',
    unknown: 'Compatibility cannot be verified from the available media metadata.'
  };
  if (!reasons.length) add('profile_match', 'info', 'Container and stream limits match the published Samsung profile.');
  return {
    schemaVersion: 1,
    target: TARGET,
    decision,
    green: decision === 'direct_play',
    summary: summaries[decision],
    requirements: { remux: needsRemux, videoConversion: needsVideoConversion, audioConversion: needsAudioConversion },
    reasons,
    media
  };
}

module.exports = { TARGET, analyzeProbe, classifyProbe };
