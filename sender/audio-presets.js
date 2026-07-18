'use strict';

// Audio preset -> ffmpeg audio filter chains ("SFX deafening, dialogue
// inaudible"). A preset always forces the audio leg onto the re-encode path;
// the video stream is never touched by a preset alone (copy on direct-play
// and remux plans). Pure mapping module: no fs, no child_process.

const AUDIO_PRESETS = Object.freeze(['dialogue', 'night', 'normalize']);

// Loudness targets. Streaming-style program loudness for daytime viewing,
// a tighter/quieter profile for night mode.
const LOUDNORM_STANDARD = 'loudnorm=I=-16:LRA=11:TP=-1.5';
const LOUDNORM_NIGHT = 'loudnorm=I=-18:LRA=7:TP=-2.0';
// Gentle 2:1 leveling that keeps dialogue above effects without pumping.
const DIALOGUE_DYNAMICS = 'acompressor=ratio=2:threshold=-18dB:attack=20:release=250:makeup=2dB';
// Aggressive 4:1 squeeze with makeup gain so whispers stay audible at low TV volume.
const NIGHT_DYNAMICS = 'acompressor=ratio=4:threshold=-24dB:attack=15:release=200:makeup=6dB';

// ffprobe channel_layout -> member channels. pan= may only reference channels
// that exist in the input layout, so the downmix is built per layout.
const LAYOUT_MEMBERS = Object.freeze({
  '2.1': ['FL', 'FR', 'LFE'],
  '3.0': ['FL', 'FR', 'FC'],
  '3.0(back)': ['FL', 'FR', 'BC'],
  '3.1': ['FL', 'FR', 'FC', 'LFE'],
  '4.0': ['FL', 'FR', 'FC', 'BC'],
  'quad': ['FL', 'FR', 'BL', 'BR'],
  'quad(side)': ['FL', 'FR', 'SL', 'SR'],
  '4.1': ['FL', 'FR', 'FC', 'LFE', 'BC'],
  '5.0': ['FL', 'FR', 'FC', 'BL', 'BR'],
  '5.0(side)': ['FL', 'FR', 'FC', 'SL', 'SR'],
  '5.1': ['FL', 'FR', 'FC', 'LFE', 'BL', 'BR'],
  '5.1(side)': ['FL', 'FR', 'FC', 'LFE', 'SL', 'SR'],
  '6.0': ['FL', 'FR', 'FC', 'BC', 'SL', 'SR'],
  '6.1': ['FL', 'FR', 'FC', 'LFE', 'BC', 'SL', 'SR'],
  '7.0': ['FL', 'FR', 'FC', 'BL', 'BR', 'SL', 'SR'],
  '7.1': ['FL', 'FR', 'FC', 'LFE', 'BL', 'BR', 'SL', 'SR']
});

// Absent, empty and 'off' are the documented no-preset spellings; anything
// else unknown is a client error, never a silent fallback.
function normalizeAudioPreset(value) {
  if (value === undefined || value === null || value === '') return null;
  const preset = String(value).toLowerCase();
  if (preset === 'off') return null;
  if (AUDIO_PRESETS.includes(preset)) return preset;
  const error = new Error(`audioPreset must be one of ${AUDIO_PRESETS.join(', ')}, or off.`);
  error.code = 'INVALID_AUDIO_PRESET';
  error.httpStatus = 400;
  error.retryable = false;
  throw error;
}

// Center-forward stereo downmix: FC carries dialogue, so it lands ~+6 dB
// relative to the fronts (0.5 vs 0.35). Weights sum below 1.3 per side to
// keep headroom ahead of the compressor; LFE is kept low to avoid rumble.
function dialogueDownmix(audio) {
  const channels = Number(audio && audio.channels) || 0;
  if (channels <= 2) return null;
  const layout = String(audio && audio.channelLayout || '').toLowerCase();
  const members = LAYOUT_MEMBERS[layout] || (channels === 6 ? LAYOUT_MEMBERS['5.1'] : channels === 8 ? LAYOUT_MEMBERS['7.1'] : null);
  if (!members) return null;
  const has = name => members.includes(name);
  const left = [], right = [];
  if (has('FC')) { left.push('0.5*FC'); right.push('0.5*FC'); }
  left.push('0.35*FL'); right.push('0.35*FR');
  if (has('BL')) { left.push('0.25*BL'); right.push('0.25*BR'); }
  if (has('SL')) { left.push('0.25*SL'); right.push('0.25*SR'); }
  if (has('BC')) { left.push('0.2*BC'); right.push('0.2*BC'); }
  if (has('LFE')) { left.push('0.15*LFE'); right.push('0.15*LFE'); }
  return `pan=stereo|FL=${left.join('+')}|FR=${right.join('+')}`;
}

// audio: the primary audio stream from analyzeProbe ({ channels,
// channelLayout, ... }) or null/undefined when unknown. Unknown surround
// layouts skip pan and rely on the encoder's default downmix (-ac 2), so the
// dynamics + loudness stages still apply.
function audioFilterChain(preset, audio) {
  if (preset === 'normalize') return LOUDNORM_STANDARD;
  if (preset === 'night') return `${NIGHT_DYNAMICS},${LOUDNORM_NIGHT}`;
  if (preset === 'dialogue') {
    const downmix = dialogueDownmix(audio);
    return `${downmix ? downmix + ',' : ''}${DIALOGUE_DYNAMICS},${LOUDNORM_STANDARD}`;
  }
  throw Object.assign(new Error(`Unknown audio preset "${preset}".`), { code: 'INVALID_AUDIO_PRESET', httpStatus: 400, retryable: false });
}

module.exports = { AUDIO_PRESETS, normalizeAudioPreset, audioFilterChain, dialogueDownmix };
