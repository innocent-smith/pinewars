// The sky: a brushed wash of color, a ring of far mountains, clouds shaded from wherever the sun really is, the sun,
// the moon and the birds. Everything is painted once at load; a time of day or a weather only changes colors (look()).
import * as THREE from 'three';
import { rng } from './rng.js';
import { Pen } from './paint2d.js';

const TAU = Math.PI * 2, DEG = Math.PI / 180;
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const tri = (v) => Math.abs((((v % 1) + 1) % 1) - 0.5) * 4 - 1; // a zigzag, -1..1

// Soft blotches that repeat without a seam, three different ones in red, green and blue. The dome reads them for the
// unevenness of a brushed wash, for high streaks of cloud and for a gray day's cloud deck.
function washTexture() {
  const N = 256, data = new Uint8Array(N * N * 4).fill(255);
  for (let ch = 0; ch < 3; ch++) {
    const f = new Float32Array(N * N); let amp = 0.5;
    for (const cells of [4, 8, 16, 32]) {
      const R = rng(900 + ch * 37 + cells), g = Float32Array.from({ length: cells * cells }, () => R()), step = N / cells;
      for (let y = 0; y < N; y++) {
        const gy = y / step, y0 = Math.floor(gy), ty = gy - y0, sy = ty * ty * (3 - 2 * ty), ya = (y0 % cells) * cells, yb = ((y0 + 1) % cells) * cells;
        for (let x = 0; x < N; x++) {
          const gx = x / step, x0 = Math.floor(gx), tx = gx - x0, sx = tx * tx * (3 - 2 * tx), xa = x0 % cells, xb = (x0 + 1) % cells;
          f[y * N + x] += amp * ((g[ya + xa] * (1 - sx) + g[ya + xb] * sx) * (1 - sy) + (g[yb + xa] * (1 - sx) + g[yb + xb] * sx) * sy);
        }
      }
      amp *= 0.5;
    }
    let lo = 1e9, hi = -1e9; for (const v of f) { if (v < lo) lo = v; if (v > hi) hi = v; }
    for (let i = 0; i < N * N; i++) data[i * 4 + ch] = Math.round(((f[i] - lo) / (hi - lo)) * 255);
  }
  const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  return t;
}

// What each sort of cloud is heaped from: rows of round billows on a flat base, and turrets of them climbing off it.
// `size` is the picture; a row is [its middle, how far up, half its width, how many billows, how big]; a turret is
// [where, from how far up, to how far up, how big at its foot].
const CLOUDS = {
  puff: { size: [512, 256], rows: [[256, 0, 172, 7, 48], [262, 40, 104, 4, 46]], towers: [[232, 70, 122, 42], [312, 66, 96, 34]], bumps: 20 },
  heap: { size: [512, 416], rows: [[256, 0, 180, 8, 52], [250, 50, 130, 5, 54]], towers: [[298, 90, 268, 60], [204, 80, 188, 52], [372, 70, 138, 44]], bumps: 40 },
  scrap: { size: [256, 128], rows: [[128, 0, 84, 5, 24], [124, 20, 38, 2, 22]], towers: [], bumps: 5 },
  bank: { size: [1024, 256], rows: [[512, 0, 430, 14, 46], [300, 40, 110, 4, 42], [650, 38, 150, 5, 46]], towers: [[290, 70, 112, 38], [640, 70, 134, 44], [824, 44, 92, 34]], bumps: 26 },
};

// A cloud as the shader wants it: not a picture but its shape. Red and green are which way the surface faces at each
// point (so the sun can light it from any side, at any hour), blue is how far in from the edge it is (for the ink line
// and for the bright rim of a cloud with the sun behind it), and alpha is the cloud itself.
function cloudTexture(kind, seed, scale = 1) {
  const { size: [W0, H0], rows, towers, bumps } = CLOUDS[kind], R = rng(seed * 131 + kind.length * 17), base = Math.round(H0 * 0.085);
  const balls = [];
  for (const [cx, up, half, n, big] of rows) for (let i = 0; i < n; i++) {
    const u = n > 1 ? i / (n - 1) : 0.5, hump = Math.sin(Math.PI * u) ** 0.7, r = big * (0.58 + 0.42 * hump) * (0.86 + 0.28 * R());
    balls.push([cx + (u - 0.5) * 2 * half + (R() - 0.5) * (half / n) * 0.9, base + up + r * 0.45 + hump * big * 0.25, r, (R() - 0.5) * r * 0.5]);
  }
  for (const [cx, from, to, big] of towers) {
    let x = cx + (R() - 0.5) * 16, y = base + from, r = big * (0.9 + 0.2 * R());
    while (y < base + to) { balls.push([x, y, r, (R() - 0.5) * r * 0.4]); y += r * (0.7 + 0.3 * R()); x += (R() - 0.5) * r * 0.7; r *= 0.86; }
  }
  // Smaller billows budding off the tops of the big ones.
  for (let i = 0, main = balls.length; i < bumps; i++) {
    const [px, py, pr, pz] = balls[Math.floor(R() * main)], a = 0.3 + R() * (Math.PI - 0.6), r = pr * (0.26 + 0.24 * R());
    balls.push([px + Math.cos(a) * pr * 0.84, py + Math.sin(a) * pr * 0.84, r, pz + pr * 0.4]);
  }
  for (const b of balls) { b[0] = clamp(b[0], b[2] + 3, W0 - b[2] - 3); b[1] = Math.min(b[1], H0 - b[2] - 3); }
  let midX = 0, wide = 0; for (const b of balls) midX += b[0] / balls.length; for (const b of balls) wide = Math.max(wide, Math.abs(b[0] - midX) + b[2]);
  const W = Math.round(W0 * scale), H = Math.round(H0 * scale), n = W * H;
  const depth = new Float32Array(n).fill(-1e9), inside = new Float32Array(n).fill(-1e9), nx = new Float32Array(n), ny = new Float32Array(n);
  for (const [bx0, by0, br0, bz0] of balls) {
    const bx = bx0 * scale, by = by0 * scale, br = br0 * scale, bz = bz0 * scale;
    const x0 = Math.max(0, Math.floor(bx - br - 2)), x1 = Math.min(W - 1, Math.ceil(bx + br + 2)), y0 = Math.max(0, Math.floor(by - br - 2)), y1 = Math.min(H - 1, Math.ceil(by + br + 2));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const dx = x + 0.5 - bx, dy = y + 0.5 - by, d2 = dx * dx + dy * dy, i = y * W + x, e = br - Math.sqrt(d2);
      if (e > inside[i]) inside[i] = e;
      if (e > 0) { const z = bz + Math.sqrt(br * br - d2); if (z > depth[i]) { depth[i] = z; nx[i] = dx / br; ny[i] = dy / br; } }
    }
  }
  const data = new Uint8Array(n * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, Y = (y + 0.5) / scale, X = (x + 0.5) / scale, e = inside[i] / scale;
    // Each billow's own roundness, and the roundness of the whole heap over it, so the light models the cloud as one
    // thing and not as a bag of marbles. The flat base faces straight down.
    const gx = (X - midX) / wide, gy = (Y - base) / (H0 - base) - 0.38, low = smooth(base + 4, base + 34, Y);
    let ax = nx[i] * 0.46 + gx * 0.66, ay = ny[i] * 0.46 + gy * 0.95;
    ay = ay * low - 0.85 * (1 - low); ax *= 0.3 + 0.7 * low;
    const len = Math.hypot(ax, ay); if (len > 0.98) { ax *= 0.98 / len; ay *= 0.98 / len; }
    data[i * 4] = Math.round((ax * 0.5 + 0.5) * 255); data[i * 4 + 1] = Math.round((ay * 0.5 + 0.5) * 255);
    data[i * 4 + 2] = Math.round(clamp(e / 40) * 255);
    // (The base fades off rather than ending in a line.)
    data[i * 4 + 3] = Math.round(clamp(e * scale + 0.5) * smooth(base - 12, base + 18, Y) * 255);
  }
  const t = new THREE.DataTexture(data, W, H, THREE.RGBAFormat);
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  t.userData.aspect = H0 / W0;
  return t;
}

// The far mountains, painted round a ring as four numbers a point for the shader to color: which way the slope faces
// (red: left or right), snow (green), how far off that range is (blue) and whether there is mountain there at all.
// Laid out for a picture 4096 across and 512 tall, which is all the way round and from 23 m under the horizon to 127 m
// over it; half that size on a machine that needs it.
function mountainTexture(W) {
  const s = W / 4096, H = Math.round(512 * s), R = rng(77), data = new Uint8Array(W * H * 4);
  const bell = (u, c, w) => { const d = ((((u - c + 0.5) % 1) + 1) % 1) - 0.5; return Math.exp(-((d / w) ** 2)); };
  // How high the range stands each way you look (0.5 is north, 0.25 east): a great peak in the north with a high
  // shoulder to the east of it, a pair in the west with a gap between them where the sun goes down, low country south.
  const stand = (u) => clamp(0.36 + 0.64 * bell(u, 0.5, 0.05) + 0.34 * bell(u, 0.31, 0.05) + 0.3 * bell(u, 0.755, 0.02) + 0.32 * bell(u, 0.845, 0.022) - 0.36 * bell(u, 0.8, 0.012) - 0.2 * bell(u, 0.06, 0.07) - 0.16 * bell(u, 0.64, 0.03) + 0.12 * bell(u, 0.93, 0.03), 0.02, 1);
  const peaks = [];
  const add = (x, top, half, far, round = false) => peaks.push({ x, top, half, far, round, bend: 0.85 + R() * 0.45, lean: (R() - 0.5) * 0.5, seed: R() * 100, snow: top > 356 ? top - (top - 334) * (0.55 + R() * 0.25) : 1e9, rib: [0.3 + R() * 0.25, 0.3 + R() * 0.25] });
  for (let x = R() * 60; x < 4096; x += 64 + R() * 84) { const top = 150 + stand(x / 4096) * (232 + R() * 96); add(x, top, (top - 70) * (0.5 + R() * 0.36), 1); }
  add(2048, 494, 262, 1); add(1930, 428, 176, 1); add(2196, 408, 190, 1); // the great peak and its shoulders
  for (let x = R() * 60; x < 4096; x += 58 + R() * 70) { const top = 128 + stand(x / 4096 + 0.008) * (150 + R() * 64); add(x, top, (top - 64) * (0.7 + R() * 0.5), 0.5); }
  for (let x = R() * 60; x < 4096; x += 80 + R() * 90) add(x, 104 + (38 + R() * 56) * (0.62 + 0.38 * stand(x / 4096)), 150 + R() * 130, 0, true); // wooded foothills
  // Painted from the back forward, and in each range the tall ones first, so the lower stand in front.
  peaks.sort((a, b) => b.far - a.far || b.top - a.top);
  const P = new Float32Array(512); { const r = rng(5); for (let i = 0; i < 512; i++) P[i] = r(); }
  const n1 = (v, seed) => { const i = Math.floor(v), f = v - i, a = P[(i * 31 + (seed | 0) * 17) & 511], b = P[((i + 1) * 31 + (seed | 0) * 17) & 511]; return a + (b - a) * f * f * (3 - 2 * f); };
  for (const p of peaks) {
    // Where the lit face meets the shaded one: a crooked line down from the summit. And a rib part way down each
    // flank, with a sliver of the other light on its inner side.
    const rows = Math.ceil(p.top) + 2, split = new Float32Array(rows);
    for (let y = 0; y < rows; y++) { const dn = p.top - y; split[y] = p.x + p.lean * dn + (tri(y / 27 + p.seed) * 10 + tri(y / 11 + p.seed * 1.7) * 4.5) * Math.min(1, dn / 60); }
    const edge = (X) => { const t = Math.abs(X - p.x) / p.half; if (t >= 1) return 0; return p.round ? p.top * Math.cos((t * Math.PI) / 2) ** 0.9 + (n1(X / 9, p.seed) - 0.5) * 5 * (1 - t) : p.top * (1 - t ** p.bend) + ((n1(X / 26, p.seed) - 0.5) * 22 + (n1(X / 7, p.seed + 9) - 0.5) * 8) * (1 - t) * Math.min(1, t * 6 + 0.25); };
    const ribs = p.round ? [] : [-1, 1].map((side, j) => { const x = p.x + side * p.half * p.rib[j]; return { side, x, y: edge(x) }; });
    const x0 = Math.floor((p.x - p.half) * s), x1 = Math.ceil((p.x + p.half) * s);
    for (let cx = x0; cx <= x1; cx++) {
      const X = (cx + 0.5) / s, top = edge(X); if (top <= 0) continue;
      const col = ((cx % W) + W) % W, yTop = Math.min(H - 1, top * s), full = Math.floor(yTop), snowAt = p.snow + tri(X / 15 + p.seed) * 9 + tri(X / 6.1 + p.seed) * 4;
      for (let y = 0; y <= full; y++) {
        const Y = (y + 0.5) / s, i = (y * W + col) * 4;
        // (The top point is only part mountain: it takes the place of what's behind when it's more than half.)
        if (y === full) { const part = yTop - full; if (data[i + 3] === 255) { if (part < 0.5) continue; } else data[i + 3] = Math.max(data[i + 3], Math.round(part * 255)); } else data[i + 3] = 255;
        let right = X > split[Math.min(rows - 1, Y | 0)];
        for (const b of ribs) if (Y < b.y) { const dn = b.y - Y, out = b.x + b.side * dn * 0.36 + tri(Y / 13 + p.seed) * 3, inn = b.x - b.side * dn * 0.1; if (b.side < 0 ? X > out && X < inn : X > inn && X < out) right = b.side < 0; }
        data[i] = right ? 255 : 0; data[i + 1] = Y > snowAt - (right ? 0 : 12) ? 255 : 0; data[i + 2] = p.far * 255;
      }
    }
  }
  const t = new THREE.DataTexture(data, W, H, THREE.RGBAFormat);
  t.wrapS = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  return t;
}

const canvasTexture = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; };

// The colors of everything up there at three hours: a bright afternoon, the gold before sunset, and dusk.
const KEYS = Object.fromEntries(Object.entries({
  zen: ['#4a8cc0', '#4d7fb8', '#2b3570'], high: ['#7db6d6', '#93b4cc', '#705f9c'], low: ['#cfe3df', '#f3d6ac', '#ee9a78'],
  glow: ['#fff3cf', '#ffdc96', '#ffbd76'], anti: ['#cfe3df', '#e8b9b0', '#e39ab0'],
  cLit: ['#fffaf0', '#fff0d2', '#ffc8a0'], cMid: ['#e4e7ee', '#ecd2c0', '#d08f98'], cShade: ['#b0bbd0', '#b9a9b8', '#6f6a98'], cInk: ['#5c6274', '#6a5560', '#3f3a66'], cRim: ['#ffffff', '#fff2c0', '#ffd890'],
  rockLit: ['#aab8c8', '#cfb5a0', '#d99c8c'], rockShade: ['#7d8da8', '#8f8aa2', '#5f5a8c'], snowLit: ['#fbfaf2', '#ffe9c8', '#ffc2a6'], snowShade: ['#c0cde0', '#c4b4c6', '#8a80b0'],
  footLit: ['#86a08c', '#a09d7c', '#8c7080'], footShade: ['#62807a', '#727674', '#4c4a70'], mInk: ['#55627a', '#5f566c', '#3b3760'],
  sun: ['#ffffff', '#ffe0b0', '#ff9d5c'], hills: ['#ffffff', '#dcc6c2', '#b89aa6'],
}).map(([k, v]) => [k, v.map((h) => new THREE.Color(h))]));

const DOME_FRAG = `
uniform vec3 zen, high, low, hor, bot, glow, anti, cirrusCol, deckHi, deckLo, sunAt;
uniform float haze, stars, belt, cirrus, cover, time;
uniform sampler2D wash;
varying vec3 vP;
float hash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
void main() {
  vec3 d = normalize(vP); float h = d.y, e = max(h, 0.0);
  float s = max(0.0, dot(d, sunAt));
  float toSun = dot(normalize(d.xz + vec2(1e-5)), normalize(sunAt.xz)) * 0.5 + 0.5;
  // The wash: the air along the horizon, a pale band over it, then the blue deepening all the way up.
  vec3 c = mix(hor, low, smoothstep(0.03, 0.16, e));
  c = mix(c, high, smoothstep(0.1, 0.42, e));
  c = mix(c, zen, smoothstep(0.34, 0.95, e));
  // Paler and warmer the sun's way, deeper with your back to it.
  c = mix(c, glow, haze * 0.3 * toSun * toSun * (1.0 - smoothstep(0.0, 0.3, e)));
  c *= 1.0 - 0.1 * (1.0 - toSun) * smoothstep(0.1, 0.6, e);
  // Across from a low sun, the pink band of evening, and under it the blue of the land's own shadow.
  float away = (1.0 - toSun) * (1.0 - toSun);
  c = mix(c, anti, belt * away * smoothstep(0.04, 0.13, e) * (1.0 - smoothstep(0.14, 0.36, e)));
  c = mix(c, high * 0.86, belt * 0.5 * away * (1.0 - smoothstep(0.03, 0.1, e)));
  if (h < 0.0) c = mix(hor, bot, smoothstep(0.0, 0.25, -h));
  // Brushed on, not sprayed: the wash is a little uneven, and pools paler in places low down.
  vec2 q = d.xz / (e + 0.3);
  vec3 w = texture2D(wash, q * 0.21 + vec2(time * 0.0011, 0.0)).rgb;
  c *= 1.0 + (w.r - 0.5) * 0.085;
  c = mix(c, low, clamp((w.g - 0.5) * 0.3, 0.0, 1.0) * (1.0 - smoothstep(0.0, 0.7, e)));
  // Warm round the sun, most of all low down.
  c = mix(c, glow, haze * (0.42 * pow(s, 12.0) * (1.0 - smoothstep(0.08, 0.6, e)) + 0.4 * pow(s, 60.0)));
  // High, thin cloud, combed out along the wind (which blows the way the cloud shadows run on the ground).
  vec2 p = d.xz / (e + 0.2), pw = vec2(dot(p, vec2(0.857, 0.514)), dot(p, vec2(-0.514, 0.857)));
  float c1 = texture2D(wash, pw * vec2(0.19, 0.8) + vec2(time * 0.0019, 0.0)).g;
  float c2 = texture2D(wash, pw * vec2(0.55, 2.3) + vec2(time * 0.003, 0.37)).b;
  float ci = smoothstep(0.56, 0.82, c1 * 0.62 + c2 * 0.4) * smoothstep(0.5, 0.72, texture2D(wash, pw * 0.085 + vec2(time * 0.0012, 0.61)).r) * smoothstep(0.08, 0.34, e) * cirrus;
  // A gray day's cloud: one deck from edge to edge, with darker bellies and paler breaks in it.
  float deck = 0.0; vec3 dk = deckHi;
  if (cover > 0.01) {
    float o = texture2D(wash, pw * 0.06 + vec2(time * 0.0016, time * 0.0007)).b * 0.68 + texture2D(wash, pw * 0.19 - vec2(time * 0.0011, 0.0)).r * 0.32;
    dk = mix(deckHi, deckLo, smoothstep(0.3, 0.72, o));
    dk = mix(dk, deckLo * 0.92, smoothstep(0.66, 0.84, o) * 0.5);
    deck = cover * smoothstep(-0.01, 0.14, e);
  }
  // The first stars of the evening, where no cloud covers them.
  if (stars > 0.01 && h > 0.08) {
    vec3 g = d * 90.0, id = floor(g); float r = hash(id);
    float st = step(0.985, r) * smoothstep(0.32, 0.05, length(fract(g) - 0.5)) * smoothstep(0.08, 0.4, h);
    c += vec3(1.0, 0.95, 0.85) * st * stars * (0.4 + 0.6 * fract(r * 91.0)) * (0.8 + 0.2 * sin(time * (1.5 + r * 4.0) + r * 60.0)) * (1.0 - ci) * (1.0 - deck);
  }
  c = mix(c, mix(cirrusCol, glow, 0.5 * pow(s, 3.0)), ci * 0.5);
  c = mix(c, dk, deck);
  gl_FragColor = vec4(c, 1.0);
  #include <colorspace_fragment>
  gl_FragColor.rgb += (hash(vec3(gl_FragCoord.xy, 1.0)) - 0.5) / 255.0;
}`;

const CLOUD_VERT = `
varying vec2 vUv; varying vec3 vR, vU, vF, vW;
void main() {
  vUv = uv; mat3 m = mat3(modelMatrix);
  vR = normalize(m * vec3(1.0, 0.0, 0.0)); vU = normalize(m * vec3(0.0, 1.0, 0.0)); vF = normalize(m * vec3(0.0, 0.0, 1.0));
  vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
// Three flat tones with clean edges between them, as a painter would block a cloud in: lit, turned away, and under.
const CLOUD_FRAG = `
uniform sampler2D map; uniform vec3 lit, mid, shade, ink, rim, air, sunAt, middle; uniform float opacity, airK, inkK;
varying vec2 vUv; varying vec3 vR, vU, vF, vW;
void main() {
  vec4 t = texture2D(map, vUv);
  if (t.a < 0.004) discard;
  vec2 n = t.rg * 2.0 - 1.0;
  vec3 N = normalize(n.x * vR + n.y * vU + sqrt(max(0.0, 1.0 - dot(n, n))) * vF);
  // (Lit from the sun's side and from above, but never flat-on: a cloud with the sun right behind you would be one
  // white shape, and a painter would still round it.)
  float l = dot(N, normalize(sunAt - vF * dot(sunAt, vF) * 0.62 + vec3(0.0, 0.3, 0.0)));
  vec3 c = mix(shade, mid, smoothstep(-0.12, -0.05, l));
  c = mix(c, lit, smoothstep(0.3, 0.37, l));
  // With the sun behind it, a cloud's thin edges light up.
  vec3 V = normalize(vW - cameraPosition);
  c = mix(c, rim, pow(max(dot(V, sunAt), 0.0), 5.0) * (1.0 - smoothstep(0.0, 0.42, t.b)) * 0.85);
  // A thin ink line along the top.
  c = mix(c, ink, (1.0 - smoothstep(0.03, 0.075, t.b)) * smoothstep(-0.45, 0.05, n.y) * inkK);
  // Low down and far off, it pales into the air.
  vec3 at = vW - middle;
  c = mix(c, air, airK * (1.0 - smoothstep(0.03, 0.26, at.y / length(at.xz))));
  gl_FragColor = vec4(c, t.a * opacity);
  #include <colorspace_fragment>
}`;

const RANGE_FRAG = `
uniform sampler2D map; uniform vec2 texel; uniform vec3 rockLit, rockShade, snowLit, snowShade, footLit, footShade, ink, air, sunAt; uniform float opacity, airK;
varying vec2 vUv;
void main() {
  vec4 t = texture2D(map, vUv);
  // (The picture is coarser than the screen: the edges are drawn sharp again from how fast they change.)
  float fa = fwidth(t.a) * 0.7 + 1e-4, a = smoothstep(0.5 - fa, 0.5 + fa, t.a);
  if (a < 0.01) discard;
  float th = vUv.x * 6.2831853, fr = fwidth(t.r) * 0.7 + 1e-4, right = smoothstep(0.5 - fr, 0.5 + fr, t.r);
  vec3 T = vec3(cos(th), 0.0, -sin(th)), I = -vec3(sin(th), 0.0, cos(th));
  float l = dot(normalize(mix(-T, T, right) * 0.85 + I * 0.5 + vec3(0.0, 0.5, 0.0)), sunAt);
  float lit = smoothstep(-0.02, 0.1, l) * 0.62 + smoothstep(0.45, 0.6, l) * 0.38, far = t.b;
  vec3 c = mix(mix(footShade, footLit, lit), mix(rockShade, rockLit, lit), smoothstep(0.1, 0.45, far));
  c = mix(c, mix(snowShade, snowLit, lit), smoothstep(0.4, 0.6, t.g));
  // An ink line where a range ends against the sky or against the range behind it.
  vec4 up = texture2D(map, vUv + vec2(0.0, texel.y * 2.4));
  c = mix(c, ink, max(1.0 - smoothstep(0.3, 0.7, up.a), smoothstep(0.12, 0.3, abs(up.b - far))) * 0.5);
  // The farther off and the lower down, the more of the air there is in front of it.
  c = mix(c, air, clamp(airK * (1.0 - smoothstep(0.1, 0.66, vUv.y)) + airK * 0.42 * far, 0.0, 0.97));
  gl_FragColor = vec4(c, a * opacity);
  #include <colorspace_fragment>
}`;

export function buildSky(scene, { fine = true } = {}) {
  // It all goes most of the way along with whoever is looking, so the horizon is as far off from one end of the map
  // as from the other.
  const root = new THREE.Group(); scene.add(root);
  const col = (hex) => ({ value: new THREE.Color(hex) });
  const U = {
    zen: col('#4a8cc0'), high: col('#7db6d6'), low: col('#cfe3df'), hor: col('#e6d9b9'), bot: col('#efe0bf'), glow: col('#fff3cf'), anti: col('#cfe3df'),
    cirrusCol: col('#fffaf0'), deckHi: col('#b6bec2'), deckLo: col('#7e8990'), sunAt: { value: new THREE.Vector3(0, 1, 0) },
    haze: { value: 1 }, stars: { value: 0 }, belt: { value: 0 }, cirrus: { value: 1 }, cover: { value: 0 }, time: { value: 0 }, wash: { value: washTexture() },
    lit: col('#fffaf0'), mid: col('#e4e7ee'), shade: col('#b0bbd0'), ink: col('#5c6274'), rim: col('#ffffff'), middle: { value: root.position }, cloudK: { value: 1 }, inkK: { value: 0.6 },
    rockLit: col('#aab8c8'), rockShade: col('#7d8da8'), snowLit: col('#fbfaf2'), snowShade: col('#c0cde0'), footLit: col('#86a08c'), footShade: col('#62807a'), mInk: col('#55627a'), rangeK: { value: 1 }, rangeAir: { value: 0.62 },
  };
  const sky = new THREE.Mesh(new THREE.SphereGeometry(450, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: Object.fromEntries(['zen', 'high', 'low', 'hor', 'bot', 'glow', 'anti', 'cirrusCol', 'deckHi', 'deckLo', 'sunAt', 'haze', 'stars', 'belt', 'cirrus', 'cover', 'time', 'wash'].map((k) => [k, U[k]])),
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: DOME_FRAG,
  }));
  sky.renderOrder = -20; root.add(sky);

  // A hand-painted sun where the light comes from, and a moon that comes up across from it as it goes down.
  const sun = new THREE.Sprite(new THREE.SpriteMaterial({ fog: false, depthWrite: false, transparent: true, map: canvasTexture(256, 256, (x) => {
    const g = x.createRadialGradient(128, 128, 20, 128, 128, 128);
    g.addColorStop(0, 'rgba(255,240,200,0.9)'); g.addColorStop(0.35, 'rgba(255,230,170,0.35)'); g.addColorStop(1, 'rgba(255,230,170,0)');
    x.fillStyle = g; x.fillRect(0, 0, 256, 256);
    const pen = new Pen(x, 4);
    pen.paint(pen.ell(128, 128, 38, 38, 0, 20, 0.02), '#fbe6a6', { ink: 3, edge: 6 });
    for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU; pen.line([[128 + Math.cos(a) * 50, 128 + Math.sin(a) * 50], [128 + Math.cos(a) * (64 + (i % 2) * 10), 128 + Math.sin(a) * (64 + (i % 2) * 10)]], 3, '#c99a4a'); }
  }) }));
  const moon = new THREE.Sprite(new THREE.SpriteMaterial({ fog: false, depthWrite: false, transparent: true, opacity: 0, map: canvasTexture(256, 256, (x) => {
    const g = x.createRadialGradient(128, 128, 30, 128, 128, 128);
    g.addColorStop(0, 'rgba(238,236,255,0.5)'); g.addColorStop(0.4, 'rgba(226,226,255,0.16)'); g.addColorStop(1, 'rgba(226,226,255,0)');
    x.fillStyle = g; x.fillRect(0, 0, 256, 256);
    const pen = new Pen(x, 9);
    pen.paint(pen.ell(128, 128, 46, 46, 0, 22, 0.015), '#f3efdf', { ink: 2.5, edge: 5 });
    // Its seas, in thin gray.
    x.save(); x.beginPath(); x.arc(128, 128, 44, 0, TAU); x.clip(); x.fillStyle = 'rgba(128,132,160,0.3)';
    for (const [mx, my, mr, sq] of [[112, 112, 15, 0.8], [140, 104, 9, 1], [146, 134, 13, 0.7], [118, 146, 8, 1.2], [100, 134, 6, 1]]) { x.beginPath(); x.ellipse(mx, my, mr, mr * sq, 0.4, 0, TAU); x.fill(); }
    x.restore();
  }) }));
  sun.renderOrder = moon.renderOrder = -11; root.add(sun, moon);

  // The mountains that close the valley in.
  const rangeTex = mountainTexture(fine ? 4096 : 2048);
  const range = new THREE.Mesh(new THREE.CylinderGeometry(385, 385, 150, 96, 1, true), new THREE.ShaderMaterial({
    side: THREE.BackSide, transparent: true, depthWrite: false, fog: false,
    uniforms: { map: { value: rangeTex }, texel: { value: new THREE.Vector2(1 / rangeTex.image.width, 1 / rangeTex.image.height) }, rockLit: U.rockLit, rockShade: U.rockShade, snowLit: U.snowLit, snowShade: U.snowShade, footLit: U.footLit, footShade: U.footShade, ink: U.mInk, air: U.hor, sunAt: U.sunAt, opacity: U.rangeK, airK: U.rangeAir },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: RANGE_FRAG,
  }));
  range.position.y = 52; range.renderOrder = -9; root.add(range);

  // Nearer than those, a ring of hills in two hazy layers and the far edge of the forest, pine upon pine.
  const hillTex = canvasTexture(2048, 256, (x) => {
    const R = rng(44);
    for (const [base, amp, fill, edge] of [[120, 70, '#a8b9b1', '#7f908a'], [170, 45, '#8ea592', '#5f7564']]) {
      const pts = [];
      for (let i = 0; i <= 64; i++) { const u = i / 64; pts.push([u * 2048, base - (Math.sin(u * Math.PI * 6 + base) * 0.5 + 0.5) * amp * (0.5 + R() * 0.5) - R() * 12]); }
      x.beginPath(); x.moveTo(0, 256); for (const [px, py] of pts) x.lineTo(px, py); x.lineTo(2048, 256); x.closePath();
      x.fillStyle = fill; x.fill();
      x.beginPath(); pts.forEach(([px, py], i) => (i ? x.lineTo(px, py) : x.moveTo(px, py))); x.strokeStyle = edge; x.lineWidth = 3; x.stroke();
    }
    for (const [base, fill, hgt, gap] of [[206, '#7d9483', 22, 9], [226, '#6b8674', 30, 12]]) {
      x.fillStyle = fill; x.fillRect(0, base, 2048, 256 - base);
      for (let px = -10; px < 2060; px += gap * (0.5 + R() * 0.9)) { const h = hgt * (0.55 + R() * 0.7), w = h * 0.36; x.beginPath(); x.moveTo(px - w, base + 4); x.lineTo(px - w * 0.35, base - h * 0.4); x.lineTo(px - w * 0.6, base - h * 0.4); x.lineTo(px, base - h); x.lineTo(px + w * 0.6, base - h * 0.4); x.lineTo(px + w * 0.35, base - h * 0.4); x.lineTo(px + w, base + 4); x.fill(); }
    }
  });
  hillTex.wrapS = THREE.RepeatWrapping; hillTex.repeat.x = 3;
  const hills = new THREE.Mesh(new THREE.CylinderGeometry(340, 340, 80, 64, 1, true), new THREE.MeshBasicMaterial({ map: hillTex, side: THREE.BackSide, transparent: true, depthWrite: false, fog: false, opacity: 0.9 }));
  hills.position.y = 12; hills.renderOrder = -8; root.add(hills);

  // The clouds. Each is a flat card facing the middle of the valley, far enough off that it never shows as one.
  const r = rng(12), shapes = {}, plane = new THREE.PlaneGeometry(1, 1), clouds = [];
  const shape = (kind, n) => (shapes[kind + n] ||= cloudTexture(kind, n + 1, fine ? 1 : 0.5));
  const cloud = (kind, n, a, d, el, wide, speed, order, airK) => {
    const map = shape(kind, n), tall = wide * map.userData.aspect, y = Math.tan(el * DEG) * d + tall * 0.42;
    const m = new THREE.Mesh(plane, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide, vertexShader: CLOUD_VERT, fragmentShader: CLOUD_FRAG,
      uniforms: { map: { value: map }, lit: U.lit, mid: U.mid, shade: U.shade, ink: U.ink, rim: U.rim, air: U.hor, sunAt: U.sunAt, middle: U.middle, opacity: U.cloudK, airK: { value: airK }, inkK: U.inkK },
    }));
    m.scale.set(wide * (r() < 0.5 ? -1 : 1), tall, 1); m.rotation.order = 'YXZ'; m.rotation.x = Math.atan2(y * 0.6, d); m.renderOrder = order;
    m.userData = { a, d, y, speed }; root.add(m); clouds.push(m);
  };
  // Long banks lying along the horizon, behind the mountains.
  for (let i = 0, n = fine ? 8 : 6; i < n; i++) cloud('bank', i % 3, (i / n) * TAU + r() * 0.5, 392, 2.6 + r() * 3.4, 200 + r() * 110, 0.0005, -10, 0.8);
  // Two great towers of it: one across from the afternoon sun, where the light falls full on it, and one in the south.
  cloud('heap', 0, -20 * DEG, 345, 4.5, 215, 0.0008, -7, 0.62); cloud('heap', 1, 100 * DEG, 340, 5.5, 165, 0.0008, -7, 0.62);
  // The day's ordinary cloud, at every size, and small scraps of it riding high.
  for (let i = 0, n = fine ? 10 : 7; i < n; i++) cloud(i % 3 === 2 ? 'heap' : 'puff', 2 + (i % 4), (i / n) * TAU + 0.6 + r() * 0.5, 270 + r() * 60, 8 + r() * 15, 58 + r() * 72, 0.0014 + r() * 0.0012, -7, 0.5);
  for (let i = 0, n = fine ? 7 : 4; i < n; i++) { cloud(i % 2 ? 'scrap' : 'puff', i % 3, (i / n) * TAU + 1.9 + r() * 0.7, 280, 26 + r() * 22, 28 + r() * 30, 0.003 + r() * 0.002, -7, 0.3); clouds[clouds.length - 1].userData.high = true; }

  // Birds wheeling over the forest: ink strokes with two wing positions.
  const birdTex = [0, 1].map((up) => canvasTexture(64, 32, (x) => {
    x.strokeStyle = '#2a1d15'; x.lineWidth = 3.2; x.lineCap = 'round'; x.lineJoin = 'round';
    x.beginPath();
    if (up) { x.moveTo(4, 8); x.quadraticCurveTo(18, 6, 32, 20); x.quadraticCurveTo(46, 6, 60, 8); }
    else { x.moveTo(6, 22); x.quadraticCurveTo(18, 12, 32, 18); x.quadraticCurveTo(46, 12, 58, 22); }
    x.stroke();
  }));
  const birds = [];
  for (let i = 0; i < 7; i++) {
    const b = new THREE.Sprite(new THREE.SpriteMaterial({ map: birdTex[0], fog: true, transparent: true, depthWrite: false }));
    b.scale.set(1.8, 0.9, 1);
    b.userData = { c: [r() * 60 - 30, -10 + r() * 40], rad: 25 + r() * 35, h: 28 + r() * 16, sp: (0.1 + r() * 0.08) * (r() < 0.5 ? -1 : 1), ph: r() * 6 };
    scene.add(b); birds.push(b);
  }

  const sunV = new THREE.Vector3(), gray = new THREE.Color();
  return {
    sky, clouds, birds, sun, moon, hills, range,
    update(t, camera) {
      U.time.value = t;
      if (camera) root.position.set(camera.position.x * 0.9, 0, camera.position.z * 0.9);
      for (const c of clouds) { const u = c.userData, a = u.a + u.speed * t; c.position.set(Math.cos(a) * u.d, u.y, Math.sin(a) * u.d); c.rotation.y = Math.atan2(-Math.cos(a), -Math.sin(a)); }
      for (const b of birds) {
        const u = b.userData, a = u.ph + t * u.sp;
        b.position.set(u.c[0] + Math.cos(a) * u.rad, u.h + Math.sin(t * 0.7 + u.ph) * 2, u.c[1] + Math.sin(a) * u.rad);
        // Flap a few beats, then glide.
        b.material.map = birdTex[Math.sin(t * 1.3 + u.ph) > -0.2 ? Math.floor(t * 7 + u.ph * 3) % 2 : 0];
      }
    },
    // The whole sky for an hour (0 a bright afternoon, 1 dusk) and a weather. `light` is where the sun's light comes
    // from and `fog` is the color the far ground fades to, which the foot of the sky has to match.
    look(k, wx, light, fog) {
      const key = (name, into) => { const [a, b, c] = KEYS[name]; return k < 0.5 ? into.copy(a).lerp(b, k * 2) : into.copy(b).lerp(c, k * 2 - 1); };
      const mist = wx === 'mist', rain = wx === 'drizzle', fair = !mist && !rain;
      // (The sun you see sinks further than the light does: the light stops short so the shadows don't run on for ever.)
      sunV.copy(light); sunV.y *= 1 - 0.33 * k * k; sunV.normalize(); U.sunAt.value.copy(sunV);
      for (const n of ['zen', 'high', 'low', 'glow', 'anti']) key(n, U[n].value);
      U.hor.value.copy(U.low.value).lerp(fog, 0.72); U.bot.value.copy(fog).multiplyScalar(0.94);
      key('cLit', U.lit.value); key('cMid', U.mid.value); key('cShade', U.shade.value); key('cInk', U.ink.value); key('cRim', U.rim.value);
      for (const n of ['rockLit', 'rockShade', 'snowLit', 'snowShade', 'footLit', 'footShade', 'mInk']) key(n, U[n].value);
      if (mist) {
        // Mist: the sky is the mist, a little brighter overhead, and nothing far off shows through it.
        U.zen.value.lerp(fog, 0.6); U.high.value.lerp(fog, 0.8); U.low.value.lerp(fog, 0.92); U.hor.value.copy(fog);
        U.deckHi.value.copy(fog).multiplyScalar(1.03); U.deckLo.value.copy(fog).multiplyScalar(0.93);
        for (const n of ['lit', 'mid', 'shade', 'ink']) U[n].value.lerp(fog, 0.6);
      } else if (rain) {
        // Rain: gray from edge to edge, and what cloud hangs under the deck is dark.
        gray.set('#8e989e').lerp(fog, 0.2).multiplyScalar(1 - 0.22 * k);
        U.zen.value.lerp(gray, 0.85); U.high.value.lerp(gray, 0.85); U.low.value.lerp(fog, 0.85); U.hor.value.copy(fog);
        U.deckHi.value.set('#b4bcc0').lerp(fog, 0.35).multiplyScalar(1 - 0.2 * k); U.deckLo.value.set('#78838b').lerp(fog, 0.15).multiplyScalar(1 - 0.25 * k);
        U.lit.value.lerp(gray.set('#a3acb2'), 0.85); U.mid.value.lerp(gray.set('#868f97'), 0.85); U.shade.value.lerp(gray.set('#69737b'), 0.85); U.ink.value.lerp(gray.set('#454d55'), 0.8); U.rim.value.copy(U.lit.value);
        for (const n of ['rockLit', 'rockShade', 'snowLit', 'snowShade', 'footLit', 'footShade']) U[n].value.lerp(gray.set('#6f7a84'), 0.7);
      }
      U.cirrusCol.value.copy(U.lit.value);
      U.haze.value = fair ? 1 : mist ? 0.5 : 0.22;
      U.stars.value = rain ? 0 : Math.max(0, (k - 0.45) / 0.55) * (mist ? 0.4 : 1);
      U.belt.value = fair ? smooth(0.3, 0.9, k) * 0.85 : 0;
      U.cirrus.value = fair ? 1 - 0.2 * k : 0; U.cover.value = fair ? 0 : mist ? 0.7 : 1;
      // (Under a rain sky the small high clouds are above the deck, out of sight.)
      for (const c of clouds) c.visible = !(rain && c.userData.high);
      U.cloudK.value = fair ? 1 : mist ? 0.3 : 0.42; U.inkK.value = fair ? 0.6 : rain ? 0.12 : 0.4;
      U.rangeK.value = fair ? 1 : mist ? 0.1 : 0.75; U.rangeAir.value = fair ? 0.62 : rain ? 0.84 : 0.95;
      sun.position.copy(sunV).multiplyScalar(420); sun.scale.setScalar(89 * (1 + 0.5 * k * k));
      key('sun', sun.material.color); sun.material.opacity = fair ? 1 : mist ? 0.55 : 0.12;
      // The moon: full, since it stands across from the sun, and climbing as the sun sinks.
      const el = (11 + 9 * k) * DEG, az = Math.atan2(-sunV.z, -sunV.x) + 0.42;
      moon.position.set(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el)).multiplyScalar(420); moon.scale.setScalar(92);
      moon.material.opacity = (fair ? 1 : mist ? 0.35 : 0) * smooth(0.52, 0.85, k);
      key('hills', hills.material.color); hills.material.opacity = mist ? 0.12 : rain ? 0.5 : 0.9;
    },
  };
}
