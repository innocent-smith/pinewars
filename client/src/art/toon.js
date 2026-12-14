// The illustrated 3D look shared by everything in the world:
//  - three-band toon shading with warm light and cool, purple-brown shadows
//  - paper grain over every surface
//  - ink outlines (inverted hulls) whose width wobbles a few times a second, like redrawn frames
import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { paperCanvas } from './paint2d.js';
import { INK } from './palette.js';

export const shared = {
  boil: { value: 0 },
  paper: { value: null },
  cracks: { value: null },
  wind: { value: 0 },  // seconds, for swaying trees
  gust: { value: 0 },  // 0 calm .. 1 a strong gust
  cloud: { value: 0 }, // how strongly the clouds' shadows show as they cross
  wet: { value: 0 },   // 0 dry .. 1 soaked by drizzle
  // Under rock: a map of where caves are roofed over (red = how deep in), the square of the world it covers
  // (x0, z0, size, on), and the height of the roofs' undersides.
  cave: { value: null },
  caveBox: { value: new THREE.Vector4(0, 0, 1, 0) },
  caveRoof: { value: 0 },
  caveTint: { value: new THREE.Color(0.3, 0.29, 0.42) },
  detail: { value: null }, // brush streaks, wood grain and stone pitting (see detailCanvas)
};

// Ink cracks for damaged pieces. Each line's grey level is the damage at which it shows (white never
// shows), so cracks start small, creep along, and branch as a piece weakens.
function crackCanvas(size = 256, seed = 31) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, size, size);
  let a = seed;
  const r = () => { a = (a * 16807) % 2147483647; return a / 2147483647; };
  const segs = [];
  const crack = (px, py, ang, t0, n, w) => {
    let t = t0;
    for (let j = 0; j < n; j++) {
      ang += (r() - 0.5) * 0.9;
      const l = 9 + r() * 14, qx = px + Math.cos(ang) * l, qy = py + Math.sin(ang) * l;
      segs.push([px, py, qx, qy, Math.min(0.97, t), w]);
      if (r() < 0.28 && w > 1.2) crack(qx, qy, ang + (r() < 0.5 ? 1 : -1) * (0.6 + r() * 0.6), t + 0.1, 3 + Math.floor(r() * 4), w * 0.62);
      px = qx; py = qy; t += 0.045; w *= 0.93;
    }
  };
  for (let i = 0; i < 7; i++) crack(r() * size, r() * size, r() * 6.283, 0.15 + r() * 0.3, 6 + Math.floor(r() * 5), 6);
  // Highest threshold first, so where lines cross the earliest one wins.
  segs.sort((p, q) => q[4] - p[4]);
  x.lineCap = 'round';
  for (const [px, py, qx, qy, t, w] of segs) {
    const v = Math.round(t * 255);
    x.strokeStyle = `rgb(${v},${v},${v})`; x.lineWidth = w;
    for (const [ox, oy] of [[0, 0], [size, 0], [0, size], [-size, 0], [0, -size]]) {
      x.beginPath(); x.moveTo(px + ox, py + oy); x.lineTo(qx + ox, qy + oy); x.stroke();
    }
  }
  return c;
}

// What a brush leaves on flat color, in three layers that tile (each used where it suits: see DETAIL_FRAG):
//   red: dry-brush streaks running up the picture, lighter and darker than the mid gray that changes nothing;
//   green: ink lines of wood grain running the same way, with a knot here and there (white is no line);
//   blue: the pits, chips and hairline cracks of stone and old iron (white is none).
function detailCanvas(size = 512, seed = 23) {
  let a = seed;
  const r = () => { a = (a * 16807) % 2147483647; return a / 2147483647; };
  const layer = (bg, draw) => {
    const c = document.createElement('canvas'); c.width = c.height = size;
    const x = c.getContext('2d'); x.fillStyle = bg; x.fillRect(0, 0, size, size); x.lineCap = 'round'; x.lineJoin = 'round';
    // Everything is drawn nine times over, a tile apart, so what runs off one edge comes in at the other.
    const tiled = (fn) => { for (const ox of [-size, 0, size]) for (const oy of [-size, 0, size]) { x.save(); x.translate(ox, oy); fn(); x.restore(); } };
    draw(x, tiled);
    return x.getImageData(0, 0, size, size).data;
  };
  const streaks = layer('rgb(128,128,128)', (x, tiled) => {
    // Broad soft patches first, then the strokes of a dry brush over them.
    for (let i = 0; i < 26; i++) {
      const px = r() * size, py = r() * size, rx = 20 + r() * 50, ry = 50 + r() * 120, v = r() < 0.5 ? 60 : 205, al = 0.05 + r() * 0.06;
      tiled(() => { const g = x.createRadialGradient(0, 0, 0, 0, 0, 1); g.addColorStop(0, `rgba(${v},${v},${v},${al})`); g.addColorStop(1, `rgba(${v},${v},${v},0)`); x.save(); x.translate(px, py); x.scale(rx, ry); x.fillStyle = g; x.beginPath(); x.arc(0, 0, 1, 0, 7); x.fill(); x.restore(); });
    }
    for (let i = 0; i < 1500; i++) {
      const px = r() * size, py = r() * size, l = 26 + r() * r() * 230, w = 1.2 + r() * r() * 7, lean = (r() - 0.5) * 0.09, light = r() < 0.46;
      const v = light ? 232 : 34, al = (light ? 0.05 : 0.045) + r() * 0.1;
      tiled(() => { x.strokeStyle = `rgba(${v},${v},${v},${al})`; x.lineWidth = w; x.beginPath(); x.moveTo(px, py); x.quadraticCurveTo(px + lean * l * 0.5 + (r() - 0.5) * 3, py + l * 0.5, px + lean * l, py + l); x.stroke(); });
    }
  });
  const grain = layer('#fff', (x, tiled) => {
    // Lines that run the whole height and meet themselves at the top, wandering, breaking off and starting again.
    const knots = Array.from({ length: 6 }, () => [r() * size, r() * size, 7 + r() * 9]);
    for (let i = 0; i < 58; i++) {
      const x0 = (i + r() * 0.8) * (size / 58), amp = 1.5 + r() * 5, n1 = 1 + Math.floor(r() * 3), n2 = 3 + Math.floor(r() * 4), ph = r() * 6.283, ph2 = r() * 6.283, w = 0.9 + r() * r() * 2.1, dark = 30 + r() * 110;
      const at = (y) => {
        let px = x0 + Math.sin((y / size) * 6.283 * n1 + ph) * amp + Math.sin((y / size) * 6.283 * n2 + ph2) * amp * 0.3;
        // Grain parts round a knot and closes again past it.
        for (const [kx, ky, kr] of knots) for (const oy of [-size, 0, size]) { const dy = (y - ky - oy) / (kr * 2.6), dx = px - kx; if (Math.abs(dy) < 1 && Math.abs(dx) < kr * 3) px += Math.sign(dx || 1) * kr * 1.15 * (1 - dy * dy) ** 2 * Math.max(0, 1 - Math.abs(dx) / (kr * 3)); }
        return px;
      };
      let y = r() * 40;
      while (y < size) {
        const len = 30 + r() * 190, y1 = Math.min(size, y + len);
        tiled(() => { x.strokeStyle = `rgb(${dark},${dark},${dark})`; x.lineWidth = w; x.beginPath(); for (let q = y; q <= y1; q += 6) (q === y ? x.moveTo(at(q), q) : x.lineTo(at(q), q)); x.stroke(); });
        y = y1 + 8 + r() * 60;
      }
    }
    for (const [kx, ky, kr] of knots) tiled(() => {
      for (const [k, v, w] of [[1, 70, 1.8], [0.62, 110, 1.3], [0.3, 60, 0]]) { x.beginPath(); x.ellipse(kx, ky, kr * k * 0.62, kr * k * 1.25, 0, 0, 7); if (w) { x.strokeStyle = `rgb(${v},${v},${v})`; x.lineWidth = w; x.stroke(); } else { x.fillStyle = `rgb(${v},${v},${v})`; x.fill(); } }
    });
  });
  const pits = layer('#fff', (x, tiled) => {
    for (let i = 0; i < 420; i++) { const px = r() * size, py = r() * size, rad = 0.7 + r() * r() * 3.4, v = 40 + r() * 120; tiled(() => { x.fillStyle = `rgb(${v},${v},${v})`; x.beginPath(); x.ellipse(px, py, rad, rad * (0.6 + r() * 0.5), r() * 3, 0, 7); x.fill(); }); }
    // Chips: small three- and four-cornered flakes off the surface, lightly marked.
    for (let i = 0; i < 46; i++) { const px = r() * size, py = r() * size, rad = 4 + r() * 9, n = 3 + Math.floor(r() * 3), t0 = r() * 6.283, pts = Array.from({ length: n }, (_, k) => [px + Math.cos(t0 + (k / n) * 6.283) * rad * (0.6 + r() * 0.6), py + Math.sin(t0 + (k / n) * 6.283) * rad * (0.6 + r() * 0.6)]); tiled(() => { x.fillStyle = 'rgb(196,196,196)'; x.beginPath(); pts.forEach(([qx, qy], k) => (k ? x.lineTo(qx, qy) : x.moveTo(qx, qy))); x.closePath(); x.fill(); x.strokeStyle = 'rgb(120,120,120)'; x.lineWidth = 1; x.stroke(); }); }
    for (let i = 0; i < 22; i++) {
      let px = r() * size, py = r() * size, ang = r() * 6.283; const pts = [[px, py]];
      for (let k = 0, n = 4 + Math.floor(r() * 7); k < n; k++) { ang += (r() - 0.5) * 1.1; px += Math.cos(ang) * (8 + r() * 14); py += Math.sin(ang) * (8 + r() * 14); pts.push([px, py]); }
      tiled(() => { x.strokeStyle = 'rgb(70,70,70)'; x.lineWidth = 1 + r() * 0.8; x.beginPath(); pts.forEach(([qx, qy], k) => (k ? x.lineTo(qx, qy) : x.moveTo(qx, qy))); x.stroke(); });
    }
  });
  const c = document.createElement('canvas'); c.width = c.height = size;
  const x = c.getContext('2d'), out = x.createImageData(size, size);
  for (let i = 0; i < size * size * 4; i += 4) { out.data[i] = streaks[i]; out.data[i + 1] = grain[i]; out.data[i + 2] = pits[i]; out.data[i + 3] = 255; }
  x.putImageData(out, 0, 0);
  return c;
}

let gradient = null;
function gradientMap() {
  if (gradient) return gradient;
  const data = new Uint8Array([56, 56, 146, 255, 255]);
  gradient = new THREE.DataTexture(data, data.length, 1, THREE.RedFormat);
  gradient.minFilter = gradient.magFilter = THREE.NearestFilter;
  gradient.generateMipmaps = false;
  gradient.needsUpdate = true;
  return gradient;
}

export function initToon() {
  if (!shared.cracks.value) {
    const t = new THREE.CanvasTexture(crackCanvas());
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.NoColorSpace;
    shared.cracks.value = t;
  }
  if (!shared.cave.value) {
    const t = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
    t.needsUpdate = true;
    shared.cave.value = t;
  }
  if (!shared.detail.value) {
    const t = new THREE.CanvasTexture(detailCanvas());
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.NoColorSpace; t.anisotropy = 8;
    shared.detail.value = t;
  }
  if (!shared.paper.value) {
    const t = new THREE.CanvasTexture(paperCanvas(256, 5));
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.NoColorSpace;
    shared.paper.value = t;
  }
}

// Trees lean with the wind: more at the top, out of step with their neighbours, harder in a gust.
const SWAY_PARS = `
uniform float uWind;
uniform float uGust;
vec3 pwSway(vec3 p, mat4 im) {
  float k = max(p.y, 0.0) / 7.0; k *= k;
  float ph = im[3].x * 0.13 + im[3].z * 0.17;
  float a = uGust * 0.5 + sin(uWind * 1.3 + ph) * (0.07 + 0.16 * uGust);
  float b = sin(uWind * 0.9 + ph * 1.7) * (0.04 + 0.08 * uGust);
  vec3 wd = vec3(0.85, 0.0, 0.53) * a + vec3(-0.53, 0.0, 0.85) * b;
  mat3 m = mat3(im);
  return p + transpose(m) * (wd * k) / dot(m[0], m[0]);
}
`;
// A willow's tresses hang and swing below where they are tied: aHang is how far each point is free to move.
const HANG_PARS = `
attribute float aHang;
`;
const HANG_VERT = `
#ifdef USE_INSTANCING
  {
    float hph = instanceMatrix[3].x * 0.13 + instanceMatrix[3].z * 0.17 + position.x * 1.9 + position.z * 1.4 - position.y * 0.35;
    float ha = uGust * 0.9 + sin(uWind * 1.7 + hph) * (0.3 + 0.5 * uGust);
    float hb = sin(uWind * 1.15 + hph * 1.7) * (0.2 + 0.3 * uGust);
    vec3 hw = vec3(0.85, 0.0, 0.53) * ha + vec3(-0.53, 0.0, 0.85) * hb;
    mat3 hm = mat3(instanceMatrix);
    transformed += transpose(hm) * (hw * aHang) / dot(hm[0], hm[0]);
  }
#endif
`;
const OWN_VERT_PARS = `
varying vec3 vCrackPos;
varying vec3 vCrackN;
varying float vLie;
`;
const OWN_VERT = `
  {
    vec3 isc = vec3(1.0); float iid = 0.0;
    #ifdef USE_INSTANCING
      isc = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
      iid = float(gl_InstanceID);
    #endif
    // Fixed to the piece (not the world), so cracks and grain ride along when it leans or falls.
    vCrackPos = position * isc + vec3(fract(iid * 0.618), fract(iid * 0.377), fract(iid * 0.291)) * 9.0;
    vCrackN = abs(normal);
    // A timber lying down (a deck, a rail, a step) has its grain along its length: 1 along x, 2 along z.
    vLie = isc.y < 0.62 * max(isc.x, isc.z) ? (isc.x >= isc.z ? 1.0 : 2.0) : 0.0;
  }
`;
const OWN_FRAG_PARS = 'varying vec3 vCrackPos;\nvarying vec3 vCrackN;\nvarying float vLie;\n';
const CRACK_VERT_PARS = 'attribute float aDmg;\nvarying float vDmg;\n';
const CRACK_VERT = '  vDmg = aDmg;\n';
const CRACK_FRAG_PARS = 'varying float vDmg;\nuniform sampler2D uCracks;\n';
// The painted layer over a thing's flat colors, laid on by whichever of its three sides a face looks out of, before
// the light is worked out (so it's banded with everything else). What color a face is says what it's made of: browns
// are wood and take the grain, grays are stone and iron and take the pitting, greens are leaves and take nothing.
const DETAIL_FRAG_PARS = 'uniform sampler2D uDetail;\n';
const DETAIL_FRAG = (scale, grain, streak) => `
  {
    vec3 dn = vCrackN, dq = vCrackPos * ${scale.toFixed(3)};
    // (On a slope, a roof's say, the grain runs down it: along whichever way the face leans.)
      vec2 duv = dn.y > 0.7 ? (max(dn.x, dn.z) > 0.16 ? (dn.x > dn.z ? dq.zx : dq.xz) : (vLie > 1.5 ? dq.xz : dq.zx)) : (dn.x > dn.z ? (vLie > 0.5 ? dq.yz : dq.zy) : (vLie > 0.5 ? dq.yx : dq.xy));
    vec3 dt = texture2D(uDetail, duv).rgb;
    vec3 dc = diffuseColor.rgb;
    float dmax = max(dc.r, max(dc.g, dc.b)), dmin = min(dc.r, min(dc.g, dc.b));
    float gr = dc.g / max(dc.r, 1e-3);
    float leafK = smoothstep(0.98, 1.08, gr);
    float woodK = smoothstep(0.2, 0.3, gr) * (1.0 - smoothstep(0.56, 0.66, gr)) * smoothstep(0.02, 0.06, dmax);
    float stoneK = (1.0 - smoothstep(0.26, 0.38, (dmax - dmin) / max(dmax, 1e-3))) * smoothstep(0.03, 0.08, dmax);
      // Straw (yellow, well short of green): strands, as dark lines between them and pale ones along them.
      float strawK = ${grain > 0 ? "1.0" : "0.0"} * smoothstep(0.7, 0.78, gr) * (1.0 - smoothstep(0.9, 0.97, gr)) * smoothstep(0.36, 0.5, (dmax - dmin) / max(dmax, 1e-3));
      vec3 st2 = texture2D(uDetail, duv * vec2(2.3, 0.9) + 0.37).rgb;
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.7, 0.6, 0.4), (1.0 - st2.g) * strawK * 0.6);
      diffuseColor.rgb *= 1.0 + (st2.r - 0.5) * 0.5 * strawK;
    diffuseColor.rgb *= mix(1.0, 0.8 + 0.4 * dt.r, (1.0 - leafK) * ${streak.toFixed(2)});
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.5, 0.4, 0.34), (1.0 - dt.g) * woodK * ${grain.toFixed(2)});
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.6, 0.58, 0.6), (1.0 - dt.b) * stoneK * ${(grain * 0.9).toFixed(2)});
    // Stone also wears lichen: soft blotches of sage and ochre (never on iron, which is cold, nor on pale cloth).
    {
      float lz = pwSoft(duv * 5.3 + 3.1) * 0.6 + pwSoft(duv * 13.0 + 7.7) * 0.4;
      float lk = smoothstep(0.6, 0.67, lz) * stoneK * smoothstep(0.0, 0.03, dc.r - dc.b) * (1.0 - smoothstep(0.6, 0.75, dmax)) * ${grain > 0 ? '1.0' : '0.0'};
      diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.36, 0.41, 0.17), vec3(0.6, 0.42, 0.13), step(0.62, pwSoft(duv * 1.9 + 11.0))), lk * 0.42);
    }
  }
`;
const CRACK_FRAG = `
  if (vDmg > 0.05) {
    vec3 cn = vCrackN;
    vec2 cuv = (cn.x > cn.y && cn.x > cn.z) ? vCrackPos.zy : ((cn.y > cn.z) ? vCrackPos.xz : vCrackPos.xy);
    float cv = texture2D(uCracks, cuv * 0.45).r;
    float crack = 1.0 - smoothstep(vDmg - 0.06, vDmg, cv);
    outgoingLight = mix(outgoingLight, outgoingLight * vec3(0.22, 0.16, 0.13), crack * 0.92);
  }
`;
const WORLD_VERT_PARS = 'varying vec3 vWorldAt;\n';
const WORLD_VERT = `
  {
    vec4 hp = vec4(transformed, 1.0);
    #ifdef USE_INSTANCING
      hp = instanceMatrix * hp;
    #endif
    vWorldAt = (modelMatrix * hp).xyz;
  }
`;
const WORLD_FRAG_PARS = `varying vec3 vWorldAt;
uniform sampler2D uPaper;
uniform sampler2D uCave;
uniform vec4 uCaveBox;
uniform float uCaveRoof;
uniform vec3 uCaveTint;
uniform float uCloud;
uniform float uSky;
float pwHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float pwSoft(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(pwHash(i), pwHash(i + vec2(1.0, 0.0)), f.x), mix(pwHash(i + vec2(0.0, 1.0)), pwHash(i + 1.0), f.x), f.y); }
`;
const WORLD_FRAG = `
  float pwCave = 0.0;
  {
    float grain = texture2D(uPaper, gl_FragCoord.xy / 256.0).r;
    outgoingLight *= 0.86 + 0.2 * grain;
    // In under the rock of a cave (dimmed at the end, after any puddles).
    if (uCaveBox.w > 0.5) {
      vec2 cuv = (vWorldAt.xz - uCaveBox.xy) / uCaveBox.z;
      if (cuv.x > 0.0 && cuv.y > 0.0 && cuv.x < 1.0 && cuv.y < 1.0) pwCave = texture2D(uCave, cuv).r * (1.0 - smoothstep(uCaveRoof + 0.15, uCaveRoof + 0.7, vWorldAt.y));
    }
    // Clouds passing over: broad, soft-edged patches of cooler light, drifting on the wind.
    if (uCloud > 0.01) {
      vec2 cp = vWorldAt.xz + uSky * vec2(1.5, 0.9);
      float cs = smoothstep(0.52, 0.6, pwSoft(cp * 0.03) * 0.72 + pwSoft(cp * 0.075 + 7.0) * 0.28);
      outgoingLight *= mix(vec3(1.0), vec3(0.66, 0.7, 0.8), cs * uCloud);
    }
  }
  #ifdef PW_CONTOURS
  {
    // Ink contour lines on sloping ground, like a hand-drawn map: they crowd together on steep banks.
    vec3 wn = normalize((vec4(normal, 0.0) * viewMatrix).xyz);
    float slope = 1.0 - wn.y;
    float hh = vWorldAt.y / 0.6;
    float fw = max(fwidth(hh), 1e-4);
    float dist = min(fract(hh), 1.0 - fract(hh));
    float line = 1.0 - smoothstep(fw * 0.7, fw * 1.8, dist);
    float far = length(vWorldAt - cameraPosition);
    float strength = smoothstep(0.035, 0.12, slope) * (1.0 - smoothstep(30.0, 75.0, far));
    outgoingLight = mix(outgoingLight, outgoingLight * vec3(0.4, 0.31, 0.25), line * strength * 0.45);
  }
  #endif
`;

// Rain soaks the world: wood and earth go darker, and puddles gather on flat bare ground with a
// pale sky reflection and an inked rim.
const WET_FRAG = `
  #ifdef PW_WET
  if (uWet > 0.001) {
    outgoingLight *= 1.0 - 0.15 * uWet;
    #ifdef PW_CONTOURS
    {
      vec3 wn = normalize((vec4(normal, 0.0) * viewMatrix).xyz);
      float flatK = smoothstep(0.975, 0.995, wn.y);
      float bare = smoothstep(0.03, 0.12, diffuseColor.r - diffuseColor.g);
      vec2 q = vWorldAt.xz;
      float pn = sin(q.x * 0.53 + sin(q.y * 0.41) * 1.9) * sin(q.y * 0.49 + sin(q.x * 0.33) * 2.1) + sin(q.x * 1.9 + q.y * 1.4) * 0.12;
      float wetK = smoothstep(0.5, 1.0, uWet) * flatK * bare * (1.0 - pwCave);
      float pud = smoothstep(0.34, 0.37, pn) * wetK;
      float rim = (smoothstep(0.3, 0.335, pn) - smoothstep(0.35, 0.385, pn)) * wetK;
      // (Linear colour: these read as a mid blue-grey on screen.)
      vec3 refl = vec3(0.11, 0.14, 0.17);
      #ifdef USE_FOG
        refl = mix(refl, fogColor * 0.45, 0.4);
      #endif
      // Pale streaks of reflected sky across the water.
      float streak = smoothstep(0.86, 0.98, sin(q.x * 3.7 + q.y * 1.3 + sin(q.y * 2.1) * 0.8));
      refl = mix(refl, vec3(0.55, 0.6, 0.63), streak * 0.6);
      outgoingLight = mix(outgoingLight, refl, pud * 0.85);
      outgoingLight = mix(outgoingLight, outgoingLight * vec3(0.4, 0.31, 0.25), rim * 0.7);
    }
    #endif
  }
  #endif
`;

// In under the rock of a cave: dim and cool, deepest away from its mouths.
const CAVE_FRAG = `
  if (pwCave > 0.0) outgoingLight *= mix(vec3(1.0), uCaveTint, pwCave);
`;

// A cast shadow is the same flat tone as any other shade, with a clean edge. Where the sun only grazes a face the
// shadow map can't tell lit from unlit, so there it has no say (the face is in half-light anyway).
const SHADE_LIGHTS = () => THREE.ShaderChunk.lights_fragment_begin.replace(
  /directLight\.color \*= \( directLight\.visible && receiveShadow \) \? (getShadow\( directionalShadowMap[^;]*?\)) : 1\.0;/,
  `if ( directLight.visible && receiveShadow ) {
			vec2 pwEdge = abs( vDirectionalShadowCoord[ i ].xy / vDirectionalShadowCoord[ i ].w - 0.5 );
			pwShade = mix( smoothstep( 0.3, 0.7, ( $1 - 1.0 ) / max( directionalLightShadow.shadowIntensity, 0.01 ) + 1.0 ), 1.0, smoothstep( 0.43, 0.495, max( pwEdge.x, pwEdge.y ) ) );
			pwShade = mix( 1.0, pwShade, directionalLightShadow.shadowIntensity );
		}`);
const SHADE_PARS = () => THREE.ShaderChunk.lights_toon_pars_fragment
  .replace('void RE_Direct_Toon(', 'float pwShade = 1.0;\nvoid RE_Direct_Toon(')
  .replace('vec3 irradiance = getGradientIrradiance( geometryNormal, directLight.direction ) * directLight.color;',
    `vec3 pwTone = getGradientIrradiance( geometryNormal, directLight.direction );
	float pwK = mix( 1.0, pwShade, smoothstep( 0.06, 0.3, dot( geometryNormal, directLight.direction ) ) );
	vec3 irradiance = min( pwTone, mix( vec3( PW_SHADE ), vec3( 1.0 ), pwK ) ) * directLight.color;`)
  .replace('struct ToonMaterial', '#define PW_SHADE 0.22\nstruct ToonMaterial');

// A soft edge of sky light round a creature, stronger toward the sun, so it stands clear of what's behind.
const RIM_FRAG = `
  {
    vec3 rv = normalize( vViewPosition );
    float rk = 1.0 - max( dot( normalize( normal ), rv ), 0.0 );
    float up = ( vec4( normal, 0.0 ) * viewMatrix ).y * 0.5 + 0.5;
    // Reflected sky in the shade. Preserve dark ink and the local colors of the two teams.
    outgoingLight += diffuseColor.rgb * vec3(0.09, 0.12, 0.17) * up;
    vec3 edge = vec3(0.14, 0.18, 0.24) + diffuseColor.rgb * 0.6;
    #if NUM_DIR_LIGHTS > 0
      float sun = smoothstep(0.0, 0.75, dot(normal, directionalLights[0].direction));
      edge += directionalLights[0].color * vec3(0.48, 0.40, 0.27) * sun;
    #endif
    outgoingLight += edge * smoothstep(0.54, 0.78, rk) * (0.08 + 0.31 * up);
  }
`;

function addWorldLook(material) {
  const contours = !!material.userData.contours, rim = !!material.userData.rim;
  const sway = !!material.userData.sway, hang = material.userData.sway === 'hang', cracks = !!material.userData.cracks, wet = !!material.userData.wet;
  // detail: true, or { scale: tiles to the meter, grain: how dark the ink of the grain is, streak: how strong the brush }.
  const dOpt = material.userData.detail, detail = dOpt ? { scale: 0.5, grain: 0.55, streak: 0.8, ...(dOpt === true ? {} : dOpt) } : null;
  const own = cracks || !!detail;
  material.onBeforeCompile = (sh) => {
    sh.uniforms.uPaper = shared.paper; sh.uniforms.uCloud = shared.cloud; sh.uniforms.uSky = shared.wind;
    sh.uniforms.uCave = shared.cave; sh.uniforms.uCaveBox = shared.caveBox; sh.uniforms.uCaveRoof = shared.caveRoof; sh.uniforms.uCaveTint = shared.caveTint;
    if (sway) { sh.uniforms.uWind = shared.wind; sh.uniforms.uGust = shared.gust; }
    if (cracks) sh.uniforms.uCracks = shared.cracks;
    if (detail) sh.uniforms.uDetail = shared.detail;
    if (wet) sh.uniforms.uWet = shared.wet;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + WORLD_VERT_PARS + (sway ? SWAY_PARS : '') + (hang ? HANG_PARS : '') + (own ? OWN_VERT_PARS : '') + (cracks ? CRACK_VERT_PARS : ''))
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + (sway ? '#ifdef USE_INSTANCING\n transformed = pwSway(transformed, instanceMatrix);\n#endif\n' : '') + (hang ? HANG_VERT : ''))
      .replace('#include <project_vertex>', '#include <project_vertex>\n' + WORLD_VERT + (own ? OWN_VERT : '') + (cracks ? CRACK_VERT : ''));
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <lights_toon_pars_fragment>', SHADE_PARS()).replace('#include <lights_fragment_begin>', SHADE_LIGHTS())
      .replace('#include <common>', '#include <common>\n' + WORLD_FRAG_PARS + (own ? OWN_FRAG_PARS : '') + (cracks ? CRACK_FRAG_PARS : '') + (detail ? DETAIL_FRAG_PARS : '') + (wet ? 'uniform float uWet;\n' : ''))
      .replace('#include <color_fragment>', '#include <color_fragment>' + (detail ? DETAIL_FRAG(detail.scale, detail.grain, detail.streak) : ''))
      .replace('#include <opaque_fragment>', (rim ? RIM_FRAG : '') + WORLD_FRAG + (wet ? WET_FRAG : '') + (cracks ? CRACK_FRAG : '') + CAVE_FRAG + '\n#include <opaque_fragment>');
  };
  if (contours) material.defines = { ...(material.defines || {}), PW_CONTOURS: '' };
  if (wet) material.defines = { ...(material.defines || {}), PW_WET: '' };
  material.customProgramCacheKey = () => 'pw-world6' + (contours ? '-contours' : '') + (sway ? '-sway' : '') + (hang ? '-hang' : '') + (cracks ? '-cracks' : '') + (wet ? '-wet' : '') + (rim ? '-rim' : '') + (detail ? '-detail' + detail.scale + '/' + detail.grain + '/' + detail.streak : '');
  return material;
}

// The toon material. Use vertexColors for merged multi-colour models.
export function toonMaterial(opts = {}) {
  initToon();
  const { contours, sway, cracks, wet, skin, detail, ...rest } = opts;
  const m = new THREE.MeshToonMaterial({ gradientMap: gradientMap(), ...rest });
  m.userData.contours = !!contours;
  m.userData.sway = sway || false;   // true, or 'hang' for strands that swing below their ties
  m.userData.cracks = !!cracks;
  m.userData.wet = !!wet; m.userData.rim = !!skin; m.userData.detail = detail || null;
  return addWorldLook(m);
}

// ---------- ink outlines ----------

const OUTLINE_VERT = `
  uniform float uWidth;
  uniform float uBoil;
  #include <common>
  #include <fog_pars_vertex>
  #include <skinning_pars_vertex>
  #ifdef PW_SWAY
  ${SWAY_PARS}
  #endif
  void main() {
    vec3 transformed = position, objectNormal = normal;
    #ifdef USE_SKINNING
      #include <skinbase_vertex>
      #include <skinnormal_vertex>
      #include <skinning_vertex>
    #endif
    vec4 wp = vec4(transformed, 1.0);
    vec3 n = objectNormal;
    #ifdef USE_INSTANCING
      #ifdef PW_SWAY
        wp.xyz = pwSway(wp.xyz, instanceMatrix);
      #endif
      wp = instanceMatrix * wp;
      n = mat3(instanceMatrix) * n;
    #endif
    wp = modelMatrix * wp;
    n = normalize(mat3(modelMatrix) * n);
    vec4 vp = viewMatrix * wp;
    float dist = max(-vp.z, 0.6);
    // Width changes a little from place to place and from "frame" to frame of the boil.
    float j = sin(dot(wp.xyz, vec3(7.3, 5.1, 6.7)) + uBoil * 4.17) * 0.5 + 0.5;
    float w = uWidth * min(dist, 34.0) * (0.7 + 0.6 * j);
    wp.xyz += n * w;
    vec4 mvPosition = viewMatrix * wp;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;
const OUTLINE_FRAG = `
  uniform vec3 uColor;
  #include <common>
  #include <fog_pars_fragment>
  void main() {
    gl_FragColor = vec4(uColor, 1.0);
    #include <fog_fragment>
  }
`;

const outlineMats = new Map();
export function outlineMaterial(width = 0.0022, color = INK, sway = false) {
  const key = width + color + (sway ? 'sway' : '');
  if (outlineMats.has(key)) return outlineMats.get(key);
  const m = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uWidth: { value: width }, uColor: { value: new THREE.Color(color) } }]),
    vertexShader: OUTLINE_VERT,
    fragmentShader: OUTLINE_FRAG,
    side: THREE.BackSide,
    fog: true,
  });
  m.uniforms.uBoil = shared.boil;
  if (sway) { m.defines = { PW_SWAY: '' }; m.uniforms.uWind = shared.wind; m.uniforms.uGust = shared.gust; }
  outlineMats.set(key, m);
  return m;
}

// Hulls need smooth normals, even on boxes, or the outline splits at hard corners.
export function outlineGeometry(geo) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', geo.getAttribute('position').clone());
  if (geo.index) g.setIndex(geo.index.clone());
  const m = mergeVertices(g, 1e-3);
  m.computeVertexNormals();
  return m;
}

export function outlined(geo, mat, width) {
  const group = new THREE.Group();
  const mesh = new THREE.Mesh(geo, mat);
  const line = new THREE.Mesh(outlineGeometry(geo), outlineMaterial(width));
  group.add(mesh, line);
  group.userData.mesh = mesh;
  return group;
}

// lineGeo: what to ink, when that's less than the whole shape (the small fittings on a thing are left without a line).
export function outlinedInstanced(geo, mat, count, width, sway = false, lineGeo = geo) {
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  const line = new THREE.InstancedMesh(outlineGeometry(lineGeo), outlineMaterial(width, INK, sway), count);
  line.instanceMatrix = mesh.instanceMatrix;
  mesh.frustumCulled = line.frustumCulled = false;
  return { mesh, line };
}

// ---------- geometry helpers for vertex-coloured models ----------

export function painted(geo, color, matrix) {
  const g = geo.index ? geo : geo;
  if (g.getAttribute('uv')) g.deleteAttribute('uv');
  if (matrix) g.applyMatrix4(matrix);
  const c = new THREE.Color(color);
  const n = g.getAttribute('position').count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _s = new THREE.Vector3();
export function trs(x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
  _e.set(rx, ry, rz); _q.setFromEuler(_e); _v.set(x, y, z); _s.set(sx, sy, sz);
  return new THREE.Matrix4().compose(_v.clone(), _q.clone(), _s.clone());
}

// Ticks the outline "boil" at a hand-animation frame rate.
let boilT = 0;
export function tickToon(dt) {
  boilT += dt;
  if (boilT > 0.14) { boilT = 0; shared.boil.value = (shared.boil.value + 1) % 7; }
}
