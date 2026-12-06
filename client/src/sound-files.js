// The recorded sounds: takes picked in the sound lab and put into the game with tools/ship-sounds.mjs. tools/build.mjs
// packs them into dist/sounds.bin with an index, dist/sounds.json ({ name: { gain, parts: [[offset, bytes], ...] } }).
// They're fetched once the title screen is up, and each sound plays its own synthesized takes until its files are in
// (or for good, if a browser can't decode them).
import { setOverride } from './audio.js';

// Buffers scaled by one gain.
export function scaled(raws, g) {
  return raws.map((raw) => {
    const out = new AudioBuffer({ length: raw.length, numberOfChannels: raw.numberOfChannels, sampleRate: raw.sampleRate });
    for (let ch = 0; ch < raw.numberOfChannels; ch++) { const src = raw.getChannelData(ch), o = new Float32Array(src.length); for (let i = 0; i < src.length; i++) o[i] = src[i] * g; out.copyToChannel(o, ch); }
    return out;
  });
}

// Resolves once every sound that could be decoded is in place, with the names put in.
export async function useRecorded() {
  if (typeof OfflineAudioContext === 'undefined' || typeof AudioBuffer === 'undefined') return [];
  const build = document.querySelector('meta[name="pw-build"]')?.content, v = build ? `?v=${build}` : '';
  const index = await fetch('/sounds.json' + v).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (!index) return [];
  const bin = await fetch('/sounds.bin' + v).then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null);
  if (!bin) return [];
  const decoder = new OfflineAudioContext(1, 1, 44100), done = [];
  for (const [name, { gain, parts }] of Object.entries(index)) {
    try {
      const raws = await Promise.all(parts.map(([o, n]) => decoder.decodeAudioData(bin.slice(o, o + n))));
      setOverride(name, scaled(raws, gain));
      done.push(name);
    } catch {}
  }
  return done;
}
