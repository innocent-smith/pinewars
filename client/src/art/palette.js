// Pine Wars colours. Storybook autumn: warm paper, ink-brown lines, muted greens.
export const INK = '#2a1d15';
export const PAPER = '#f2e4c4';

export const TEAMS = [
  { id: 0, name: 'Russet', main: '#c0502c', dark: '#87341a', light: '#e48a5d', trim: '#f0bd5c', emblem: 'leaf' },
  { id: 1, name: 'Bluebell', main: '#3d6d9b', dark: '#254a6e', light: '#80a8cd', trim: '#ecdfb4', emblem: 'bell' },
];

// Art parameters for each species (gameplay numbers live in shared/species.js).
// Size goes with strength: the badger towers, the wolf stands tall, the mole and beaver are short but heavy, the fox
// and hare are slight. (Heights against one another were read off the concept line-up, docs/concepts/cast-refined-plain.png: an image, so not in git.) Each has a build of its own on top of that:
//   scale: overall size. fp: the size its paws and weapon are drawn at in first person (kept as that view was tuned).
//   wide: girth. leg, torso, arm: their lengths against the common build.
//   chest, belly: the trunk's girth at each, [across, in front, behind], so one is a wedge and another a pear.
//   headW, head: the head's breadth and size. neck: how far its middle rides above the shoulders, in head-heights.
//   fwd: how far forward it's carried. jowl, crown: wider (or narrower) below the eyes and above; flat: a lower skull.
//   armW, legW: thickness of limbs. haunch: how much the thigh swells. paw: size of the paws. foot: [length, breadth].
export const LOOKS = {
  wolf: {
    name: 'Wolf', fur: '#7e7c7d', dark: '#57534f', light: '#eedfc6', nose: '#2b2422', inner: '#e2a08a',
    scale: 1.06, fp: 1.0, wide: 1.08, leg: 1.18, torso: 1.0, arm: 1.0, chest: [1.12, 1.1, 1.02], belly: [0.87, 0.87, 0.9],
    headW: 1.0, head: 0.97, neck: 0.66, fwd: 0.02, jowl: -0.1, crown: 0, flat: 0.06,
    armW: 1.16, legW: 1.5, haunch: 0.1, paw: 1.06, foot: [1.25, 1.36],
    ears: 'point', earLen: 50, earW: 36, snout: 40, tail: 'bush', weapon: 'swordShield',
  },
  badger: {
    name: 'Badger', fur: '#7a736c', dark: '#40342d', light: '#f3e2c6', nose: '#2b2422', inner: '#3a3431',
    scale: 1.16, fp: 0.97, wide: 1.24, leg: 1.03, torso: 1.1, arm: 1.2, chest: [1.15, 1.06, 1.28], belly: [1.0, 1.02, 0.98],
    headW: 1.1, head: 0.96, neck: 0.46, fwd: 0.06, jowl: 0.1, crown: 0, flat: 0.12,
    armW: 1.45, legW: 1.55, haunch: 0, paw: 1.26, foot: [1.3, 1.36],
    ears: 'round', earLen: 18, earW: 20, snout: 30, tail: 'stub', weapon: 'maul',
  },
  hare: {
    name: 'Hare', fur: '#dba262', dark: '#8a5a34', light: '#f5dfbe', nose: '#cf7d6e', inner: '#f0a48c',
    scale: 0.92, fp: 0.94, wide: 1.06, leg: 1.16, torso: 0.9, arm: 1.0, chest: [0.95, 0.96, 0.96], belly: [0.93, 0.94, 1.0],
    headW: 0.9, head: 1.04, neck: 0.7, fwd: 0, jowl: 0.1, crown: -0.12, flat: 0,
    armW: 1.0, legW: 1.6, haunch: 0.06, paw: 0.98, foot: [1.45, 1.36],
    ears: 'long', earLen: 99, earW: 24, snout: 18, tail: 'puff', weapon: 'knives',
  },
  fox: {
    name: 'Fox', fur: '#e2742a', dark: '#3b2a22', light: '#f6e6cc', nose: '#2b2422', inner: '#3b2a22',
    scale: 0.978, fp: 0.95, wide: 0.93, leg: 1.06, torso: 0.96, arm: 1.0, chest: [1.05, 1.07, 1.0], belly: [0.8, 0.83, 0.85],
    headW: 0.98, head: 1.0, neck: 0.64, fwd: 0.015, jowl: -0.16, crown: 0, flat: 0.05,
    armW: 1.05, legW: 1.3, haunch: 0.03, paw: 0.98, foot: [1.08, 1.1],
    ears: 'point', earLen: 65, earW: 44, snout: 42, tail: 'fox', weapon: 'bow',
  },
  mole: {
    name: 'Mole', fur: '#5c3e48', dark: '#38262d', light: '#7d5c66', nose: '#f0a08c', inner: '#f0aa94',
    scale: 0.937, fp: 0.8, wide: 1.36, leg: 0.93, torso: 1.05, arm: 1.0, chest: [1.0, 1.0, 1.1], belly: [1.06, 1.1, 1.04],
    headW: 1.22, head: 1.08, neck: 0.25, fwd: 0.02, jowl: 0, crown: 0, flat: 0,
    armW: 1.42, legW: 1.42, haunch: 0, paw: 1.5, foot: [1.2, 1.28],
    ears: 'none', earLen: 0, earW: 0, snout: 30, tail: 'tiny', weapon: 'pick',
  },
  beaver: {
    name: 'Beaver', fur: '#a05f33', dark: '#633c20', light: '#e6bc8c', nose: '#2b2422', inner: '#6e4a2e', tooth: '#f0a436',
    scale: 0.985, fp: 0.9, wide: 1.26, leg: 0.9, torso: 1.04, arm: 0.96, chest: [0.92, 0.92, 0.95], belly: [1.05, 1.18, 1.04],
    headW: 1.14, head: 1.1, neck: 0.52, fwd: 0, jowl: 0.16, crown: 0, flat: 0.1,
    armW: 1.08, legW: 1.15, haunch: 0, paw: 1.04, foot: [1.3, 1.32],
    ears: 'round', earLen: 12, earW: 14, snout: 22, tail: 'paddle', weapon: 'crossbow',
  },
};
export const SPECIES_ORDER = ['wolf', 'badger', 'hare', 'fox', 'mole', 'beaver'];

// Steel, wood and leather used by weapons in both drawing styles.
export const MAT = {
  steel: '#b9c3c8', steelDark: '#6f7b83', wood: '#b07a46', woodDark: '#7a4e2b', leather: '#7c4a2c',
  brass: '#c9a24a', rope: '#d8c08a',
};

function hex2rgb(h) { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
function rgb2hex(c) { return '#' + c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join(''); }
export function mixHex(a, b, t) { const A = hex2rgb(a), B = hex2rgb(b); return rgb2hex(A.map((v, i) => v + (B[i] - v) * t)); }
export const darken = (h, t) => mixHex(h, '#1e130b', t);
export const lighten = (h, t) => mixHex(h, '#fff7e4', t);
export function hexToRgba(h, a) { const [r, g, b] = hex2rgb(h); return `rgba(${r},${g},${b},${a})`; }
