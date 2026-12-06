// Pine Wars colours. Storybook autumn: warm paper, ink-brown lines, muted greens.
export const INK = '#2a1d15';
export const PAPER = '#f2e4c4';

export const TEAMS = [
  { id: 0, name: 'Russet', main: '#c0502c', dark: '#87341a', light: '#e48a5d', trim: '#f2c879', emblem: 'leaf' },
  { id: 1, name: 'Bluebell', main: '#3d6d9b', dark: '#254a6e', light: '#80a8cd', trim: '#ecdfb4', emblem: 'bell' },
];

// Art parameters for each species (gameplay numbers live in shared/species.js).
export const LOOKS = {
  wolf: {
    name: 'Wolf', fur: '#8f949c', dark: '#5a5e68', light: '#e3ded2', nose: '#2b2422', inner: '#c9a396',
    scale: 1.0, wide: 1.0, headW: 1.0, ears: 'point', earLen: 44, earW: 30, snout: 40, tail: 'bush', weapon: 'swordShield',
  },
  badger: {
    name: 'Badger', fur: '#7a736c', dark: '#34302e', light: '#f1ebde', nose: '#2b2422', inner: '#3a3431',
    scale: 0.97, wide: 1.3, headW: 1.08, ears: 'round', earLen: 18, earW: 20, snout: 30, tail: 'stub', weapon: 'maul',
  },
  hare: {
    name: 'Hare', fur: '#c4935f', dark: '#86603e', light: '#f3e4c7', nose: '#b4675f', inner: '#e3a99c',
    scale: 0.94, wide: 0.86, headW: 0.92, ears: 'long', earLen: 100, earW: 24, snout: 18, tail: 'puff', weapon: 'knives',
  },
  fox: {
    name: 'Fox', fur: '#d4702b', dark: '#3b2a22', light: '#f6eddd', nose: '#2b2422', inner: '#3b2a22',
    scale: 0.95, wide: 0.92, headW: 0.98, ears: 'point', earLen: 46, earW: 32, snout: 42, tail: 'fox', weapon: 'bow',
  },
  mole: {
    name: 'Mole', fur: '#4c4352', dark: '#2c2631', light: '#706578', nose: '#e39b98', inner: '#e7aaa4',
    scale: 0.8, wide: 1.2, headW: 1.25, ears: 'none', earLen: 0, earW: 0, snout: 30, tail: 'tiny', weapon: 'pick',
  },
  beaver: {
    name: 'Beaver', fur: '#8a5a34', dark: '#5a3820', light: '#c8a27a', nose: '#2b2422', inner: '#6e4a2e', tooth: '#e39a3a',
    scale: 0.9, wide: 1.22, headW: 1.1, ears: 'round', earLen: 12, earW: 14, snout: 22, tail: 'paddle', weapon: 'crossbow',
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
