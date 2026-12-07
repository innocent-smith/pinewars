// Brackenford's own scenery, for Conquest: the river and its bridges, the crags with caves running through them, five
// banners (each rising and falling on its pole as the sides pull it their way), the mill wheels, and a camp for each
// side. Built by the renderer (renderer.buildWorld) when a battle here begins; update() runs every frame.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { toonMaterial, outlined, outlinedInstanced, painted, trs, shared } from '../art/toon.js';
import { plantField, plantTexture, blade, stemLine, bushGeometry, pineGeometry, rockGeometry, makeBanner } from '../art/world.js';
import { Pen } from '../art/paint2d.js';
import { TEAMS, MAT, INK, mixHex } from '../art/palette.js';
import { emblem } from '../art/standee.js';
import { groundHeight } from '../../../shared/terrain.js';
import { rng, noise2 } from '../art/rng.js';
import { CampRibbons } from './ribbon.js';
import { tentGeometry, campFire, ribbonSet } from './renderer.js';
import { play, setRiver } from '../audio.js';
import { lump, creeper, ball, leaf, between as laid, tint as shapeTint, lanternPost } from './piece-shapes.js';

const N = noise2(83);
const NEUTRAL = { main: '#ece0c0', dark: '#a8916a', trim: '#5b4a3a' };

// Colour each face of a shape by where it is (one colour per face, like the boulders).
function faceTint(geo, fn) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.computeVertexNormals();
  const p = g.getAttribute('position'), n = g.getAttribute('normal'), arr = new Float32Array(p.count * 3), c = new THREE.Color();
  for (let i = 0; i < p.count; i += 3) {
    const cx = (p.getX(i) + p.getX(i + 1) + p.getX(i + 2)) / 3, cy = (p.getY(i) + p.getY(i + 1) + p.getY(i + 2)) / 3, cz = (p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2)) / 3;
    c.set(fn(cx, cy, cz, n.getX(i), n.getY(i), n.getZ(i), i / 3));
    for (let j = 0; j < 3; j++) { arr[(i + j) * 3] = c.r; arr[(i + j) * 3 + 1] = c.g; arr[(i + j) * 3 + 2] = c.b; }
  }
  if (g.getAttribute('uv')) g.deleteAttribute('uv');
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}

export function buildConquest(r, scene, map, worldMat) {
  const fine = r.quality === 'high';
  const L = map.water.level, R = map.river;
  const out = { flags: [], wheels: [], shafts: [], glows: [], t: 0 };
  r.torches = [];

  // ---------------- the river ----------------
  // What stands in the current: each bridge's piles, the stone bridge's piers, the mill wheels. (x, z, radius)
  const piles = [];
  for (const b of map.bridges) {
    const len = b.z1 - b.z0;
    if (b.kind === 'wood') {
      const nb = Math.max(2, Math.round(len / 2.3));
      for (let i = 0; i <= nb; i++) { const z = b.z0 + (i / nb) * len; if (groundHeight(b.x, z) < L - 0.3) piles.push([b.x, z, b.w / 2 + 0.1]); }
    } else {
      const arches = Math.max(2, Math.round(len / 3.6));
      for (let a = 1; a < arches; a++) { const z = b.z0 + (a / arches) * len; if (groundHeight(b.x, z) < L - 0.3) piles.push([b.x, z, b.w / 2 + 0.25]); }
    }
  }
  for (const m of map.mills) piles.push([m.x, m.z, 1.2]);
  if (!fine) piles.length = 0;
  const PILES = fine ? 24 : 1; // (no wakes on Fast: it's a loop for every pixel of water)
  const pileU = Array.from({ length: PILES }, (_, i) => new THREE.Vector3(...(piles[i] || [0, 0, 0])));
  {
    const cols = fine ? 200 : 120, rows = fine ? 30 : 20, pos = [], dep = [], idx = [];
    for (let i = 0; i <= cols; i++) {
      const x = -116 + (232 * i) / cols, hw = R.halfW(x) + 3.6;
      for (let j = 0; j <= rows; j++) {
        // (Rows bunched toward the banks, where the shore line is drawn.)
        const u = j / rows, v = -hw + 2 * hw * (0.5 - 0.5 * Math.cos(u * Math.PI));
        const z = R.zAt(x, v);
        pos.push(x, L, z); dep.push(L - groundHeight(x, z));
      }
    }
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) { const a = i * (rows + 1) + j, b = a + rows + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aDepth', new THREE.Float32BufferAttribute(dep, 1));
    g.setIndex(idx);
    const mat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
        uTime: { value: 0 }, uDeep: { value: new THREE.Color('#2f6670') }, uMid: { value: new THREE.Color('#4f8a86') }, uShallow: { value: new THREE.Color('#8fb59a') },
        uFoam: { value: new THREE.Color('#f4efdc') }, uInk: { value: new THREE.Color(INK) }, uSky: { value: new THREE.Color('#cfe0e0') }, uLight: { value: new THREE.Color('#ffffff') },
        uFlow: { value: map.water.flow || -1 }, uPiles: { value: pileU }, uSun: { value: new THREE.Vector3(-0.6, 0.6, 0.2) }, uGlint: { value: new THREE.Color('#fff4d6') },
      }]),
      vertexShader: `
        attribute float aDepth;
        varying float vDepth; varying vec3 vW;
        #include <fog_pars_vertex>
        void main() {
          vDepth = aDepth;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vW = wp.xyz;
          vec4 mvPosition = viewMatrix * wp;
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: `
        uniform float uTime; uniform float uFlow;
        uniform vec3 uDeep; uniform vec3 uMid; uniform vec3 uShallow; uniform vec3 uFoam; uniform vec3 uInk; uniform vec3 uSky; uniform vec3 uLight;
        uniform sampler2D uPaper;
        uniform vec3 uPiles[${PILES}];
        uniform vec3 uSun; uniform vec3 uGlint; uniform float uCloud; uniform float uWindT; uniform float uGust;
        varying float vDepth; varying vec3 vW;
        #include <fog_pars_fragment>
        float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + 1.0), f.x), f.y); }
        void main() {
          float d = vDepth;
          if (d < -0.05) discard;
          vec2 q = vW.xz;
          // Flat bands of colour, like the toon shading: shallows, the run, the deep.
          float k = smoothstep(0.05, 0.55, d) * 0.5 + smoothstep(0.7, 1.4, d) * 0.5;
          vec3 col = k < 0.5 ? mix(uShallow, uMid, smoothstep(0.18, 0.32, k)) : mix(uMid, uDeep, smoothstep(0.68, 0.82, k));
          // Long pale streaks drifting downstream, quicker out in the deep.
          float sp = 0.6 + 0.9 * smoothstep(0.2, 1.3, d);
          vec2 sq = vec2(q.x * 0.2 - uFlow * uTime * sp * 0.26, q.y * 1.15 + vn(q * 0.09) * 2.2);
          float n = vn(sq) * 0.7 + vn(sq * 2.3 + 4.0) * 0.3;
          // Thin lines of current, drawn where the noise crosses a level (so they run with the flow), and a fainter
          // sheen between them.
          float lw = fwidth(n) * 1.1 + 0.003;
          float line = (1.0 - smoothstep(lw, lw * 2.4, abs(n - 0.7))) + (1.0 - smoothstep(lw, lw * 2.4, abs(n - 0.42))) * 0.35;
          float sheen = smoothstep(0.72, 0.8, n) * 0.25;
          float deepK = smoothstep(0.15, 0.5, d);
          col = mix(col, uFoam, min(1.0, line * 0.6 + sheen) * deepK);
          // Small ripples catching the light.
          float rp = vn(vec2(q.x * 1.3 - uFlow * uTime * 0.9, q.y * 1.3 + uTime * 0.2));
          col = mix(col, mix(uFoam, uSky, 0.4), smoothstep(0.86, 0.9, rp) * 0.35 * smoothstep(0.1, 0.4, d));
          // White water round whatever stands in the current, and a wake trailing off downstream.
          float wk = 0.0;
          for (int i = 0; i < ${PILES}; i++) {
            vec3 pl = uPiles[i];
            if (pl.z <= 0.0) continue;
            vec2 dd = q - pl.xy;
            float along = dd.x * uFlow, across = abs(dd.y);
            if (along < -pl.z - 2.0 || along > 14.0 || across > pl.z + 3.0) continue;
            float ring = 1.0 - smoothstep(pl.z * 0.55, pl.z * 0.55 + 0.35, length(dd * vec2(1.0, 1.6)));
            float trail = along > 0.0 ? exp(-along * 0.28) * (1.0 - smoothstep(0.25 + along * 0.06, 0.6 + along * 0.1, abs(across - pl.z * 0.35))) : 0.0;
            float chop = 0.55 + 0.45 * sin(along * 2.6 - uTime * 5.0 + across * 3.0);
            wk = max(wk, max(ring * (0.8 + 0.2 * chop), trail * chop));
          }
          col = mix(col, uFoam, wk * 0.75 * smoothstep(0.05, 0.3, d));
          // Lacy foam where it laps the bank, and an ink line at the very edge.
          float lap = 0.1 + 0.05 * sin(q.x * 1.9 + uTime * 1.6) + 0.04 * sin(q.y * 2.7 - uTime * 1.1);
          float foam = 1.0 - smoothstep(lap * 0.6, lap, d);
          col = mix(col, uFoam, foam * 0.85);
          float fw = max(fwidth(d), 1e-3);
          col = mix(col, uInk, (1.0 - smoothstep(fw * 0.5, fw * 2.2, abs(d - 0.012))) * 0.6);
          // The sky in it, more the flatter you look across it.
          vec3 V = normalize(cameraPosition - vW);
          float fres = pow(1.0 - max(V.y, 0.0), 4.0);
          col = mix(col, uSky, fres * 0.5);
${fine ? `
          // Cat's-paws: patches of wind-ruffled water drifting across, darker and finely rippled, more in a gust.
          // (Not on Fast, where every pixel of water counts.)
          vec2 wp = q * 0.11 + uWindT * vec2(0.9, 0.5) * 0.35;
          float paw = smoothstep(0.58, 0.78, vn(wp) * 0.7 + vn(wp * 2.7 + 3.0) * 0.3) * (0.35 + 0.65 * uGust) * deepK;
          float ripl = vn(q * 6.0 + uWindT * 2.0);
          col = mix(col, col * 0.82 + uSky * 0.08, paw * (0.45 + 0.25 * ripl));` : ''}
          // Sunlight glittering on the ripples, toward the sun.
          vec3 Rf = reflect(-V, vec3(0.0, 1.0, 0.0));
          float toSun = max(dot(Rf, normalize(uSun)), 0.0);
          float sparkle = smoothstep(0.8, 0.86, vn(q * 2.2 + vec2(-uFlow * uTime * 1.1, uTime * 0.35))) * smoothstep(0.9, 0.995, toSun);
          col += uGlint * sparkle * 0.9 * smoothstep(0.1, 0.4, d);
          col *= uLight;
          // The clouds' shadows crossing (as on the ground).
          if (uCloud > 0.01) {
            vec2 cp = q + uWindT * vec2(1.5, 0.9);
            float cs = smoothstep(0.52, 0.6, vn(cp * 0.03) * 0.72 + vn(cp * 0.075 + 7.0) * 0.28);
            col *= mix(vec3(1.0), vec3(0.66, 0.7, 0.8), cs * uCloud);
          }
          float grain = texture2D(uPaper, gl_FragCoord.xy / 256.0).r;
          col *= 0.88 + 0.18 * grain;
          gl_FragColor = vec4(col, smoothstep(-0.05, 0.05, d));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
      fog: true, transparent: true,
    });
    mat.uniforms.uPaper = shared.paper; mat.uniforms.uCloud = shared.cloud; mat.uniforms.uWindT = shared.wind; mat.uniforms.uGust = shared.gust;
    const water = new THREE.Mesh(g, mat);
    water.name = 'water'; water.renderOrder = 2; water.frustumCulled = false;
    scene.add(water);
    out.water = water;
  }

  // ---------------- the weirs ----------------
  // A low line of dressed stones across the river up past the east bridge and down past the west one, the water
  // spilling white over it. (Out in the deep, where nobody can stand, so it's only drawn.)
  {
    const blocks = [], RW = rng(66), flow = map.water.flow || -1;
    out.weirs = [];
    for (const x0 of map.weirs || []) {
      const hw = R.halfW(x0) + 0.7;
      for (let v = -hw; v <= hw + 0.01; v += 0.64) {
        const z = R.zAt(x0, v), h = 0.7 + RW() * 0.06;
        blocks.push(faceTint(new THREE.BoxGeometry(0.85, h, 0.6).applyMatrix4(trs(x0 + (RW() - 0.5) * 0.08, L + 0.06 - h / 2 + (RW() - 0.5) * 0.05, z, 0, (RW() - 0.5) * 0.12, 0)), (x, y, zz, nx, ny) => (ny > 0.5 ? mixHex('#7f8a62', '#a3a08a', N(x * 3, zz * 3)) : mixHex('#6f6a5e', '#8e877a', N(x * 2 + y, zz * 2)))));
      }
      // The white water: a strip spilling off the downstream side, streaked and running with the current.
      // (How white each corner is lives in the strip itself, so the picture can scroll freely over it: a solid sheet at
      // the lip, and streaks that thin out downstream.)
      const cols = 8, rows = 14, pos = [], uv = [], idx = [], sheetA = [], streakA = [];
      for (let i = 0; i <= cols; i++) for (let j = 0; j <= rows; j++) {
        const u = i / cols, v = -hw + (2 * hw * j) / rows, x = x0 + flow * (0.3 + u * 4.6), edge = Math.min(1, (hw - Math.abs(v)) / 0.8);
        pos.push(x, L + 0.012, R.zAt(x, v)); uv.push((j / rows) * 3, u * 1.5);
        sheetA.push(1, 1, 1, Math.max(0, 1 - u / 0.3) ** 1.4 * 0.92 * edge); streakA.push(1, 1, 1, (1 - u) ** 1.3 * edge);
      }
      for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) { const a = i * (rows + 1) + j, b = a + rows + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); }
      const mk = (col) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4)); g.setIndex(idx); return g; };
      out.weirs.push({ x: x0, z: R.zAt(x0, 0), hw, g: mk(streakA), sheet: mk(sheetA) });
    }
    scene.add(outlined(mergeGeometries(blocks.map((q) => (q.index ? q.toNonIndexed() : q)), false), worldMat, 0.002));
    // The foam picture: streaks thinning out downstream (u runs down the strip, so the fade is down the picture).
    const c = document.createElement('canvas'); c.width = 128; c.height = 128;
    const x = c.getContext('2d');
    for (let i = 0; i < 150; i++) {
      const px = Math.random() * 128, py = Math.random() * 128, len = 10 + Math.random() * 34;
      x.strokeStyle = `rgba(255,252,240,${0.45 + Math.random() * 0.5})`; x.lineWidth = 2 + Math.random() * 4; x.lineCap = 'round';
      x.beginPath(); x.moveTo(px, py); x.lineTo(px + (Math.random() - 0.5) * 6, py + len); x.stroke();
    }
    const tex = new THREE.CanvasTexture(c); tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.colorSpace = THREE.SRGBColorSpace;
    const tex2 = tex.clone(); tex2.needsUpdate = true;
    // (Two layers, scrolling at different speeds, so the white water churns.)
    out.weirFoam = [tex, tex2];
    for (const W of out.weirs) {
      // (Two-sided: laid out downstream, which on the west weir runs the other way.)
      const sh = new THREE.Mesh(W.sheet, new THREE.MeshBasicMaterial({ color: '#f7f3e4', vertexColors: true, transparent: true, depthWrite: false, fog: true, side: THREE.DoubleSide }));
      sh.renderOrder = 3; scene.add(sh);
      for (const [t, k] of [[tex, 1], [tex2, 0.65]]) {
        const m = new THREE.Mesh(W.g, new THREE.MeshBasicMaterial({ map: t, vertexColors: true, transparent: true, depthWrite: false, fog: true, opacity: k, side: THREE.DoubleSide }));
        m.renderOrder = 4; scene.add(m);
      }
    }
    // A glassy lip of foam right along the stones.
    for (const W of out.weirs) {
      const lip = [];
      for (let j = 0; j <= 20; j++) { const v = -W.hw + (2 * W.hw * j) / 20; lip.push(new THREE.Vector3(W.x + flow * 0.4, L + 0.03, R.zAt(W.x + flow * 0.4, v))); }
      const tube = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(lip), 30, 0.09, 4, false);
      const m = new THREE.Mesh(tube, new THREE.MeshBasicMaterial({ color: '#f4efdc', fog: true })); m.renderOrder = 3; scene.add(m);
    }
  }

  // ---------------- bridges ----------------
  {
    const parts = [], bare = [], R0 = rng(5);
    const plank = ['#a8774a', '#b98758', '#9a6a40', '#c29361'];
    for (const b of map.bridges) {
      const len = b.z1 - b.z0, top = b.top, cx = b.x;
      if (b.kind === 'wood') {
        // Planks across, each a little out of true, with a gap between.
        const n = Math.round(len / 0.34);
        for (let i = 0; i < n; i++) {
          const z = b.z0 + ((i + 0.5) / n) * len, w = b.w - 0.08 - R0() * 0.12;
          parts.push(painted(new THREE.BoxGeometry(w, 0.1, len / n - 0.05), plank[i % 4], trs(cx + (R0() - 0.5) * 0.06, top - 0.05 - R0() * 0.02, z, 0, (R0() - 0.5) * 0.03, (R0() - 0.5) * 0.02)));
        }
        // Stringers along under the planks, cross beams, and piles down into the river.
        for (const s of [-1, 1]) parts.push(painted(new THREE.BoxGeometry(0.22, 0.3, len), '#7a5232', trs(cx + s * (b.w / 2 - 0.4), top - 0.25, b.z0 + len / 2)));
        const nb = Math.max(2, Math.round(len / 2.3));
        for (let i = 0; i <= nb; i++) {
          const z = b.z0 + (i / nb) * len;
          parts.push(painted(new THREE.BoxGeometry(b.w + 0.25, 0.22, 0.24), '#6d4a2c', trs(cx, top - 0.48, z)));
          const g = groundHeight(cx, z);
          if (g > L - 0.1) continue;
          for (const s of [-1, 1]) {
            const h = top - 0.5 - (g - 0.3);
            const pile = new THREE.CylinderGeometry(0.15, 0.18, h, 7);
            parts.push(faceTint(pile.translate(0, h / 2, 0).translate(cx + s * (b.w / 2 - 0.15), g - 0.3, z), (x, y) => (y < L + 0.05 ? mixHex('#3f4a38', '#5c5a44', Math.max(0, Math.min(1, (y - L + 0.8) / 0.8))) : '#6b4a2e')));
            // A brace from one pile to the other.
            if (i % 2 === 0) parts.push(painted(new THREE.BoxGeometry(0.1, 0.12, b.w * 1.25), '#5d3f27', trs(cx, (top - 0.5 + L) / 2 + 0.2, z, 0, Math.PI / 2, s * 0.45)));
          }
        }
        // Stones heaped under each end.
        for (const z of [b.z0, b.z1]) for (let k = 0; k < 7; k++) {
          const sx = cx + (R0() - 0.5) * (b.w + 0.6), sz = z + (z === b.z0 ? 1 : -1) * (0.4 + R0() * 1.8), s = 0.3 + R0() * 0.35;
          parts.push(faceTint(new THREE.IcosahedronGeometry(s, 0).translate(sx, groundHeight(sx, sz) + s * 0.3, sz), (x, y, z2, nx, ny) => (ny > 0.5 ? '#8f9363' : '#8b8577')));
        }
      } else {
        // Stone: a cobbled deck, sides pierced by round arches, a low wall each side.
        const segZ = Math.max(4, Math.round(len / 0.55));
        const deck = new THREE.BoxGeometry(b.w, 0.36, len, 6, 1, segZ);
        parts.push(faceTint(deck.translate(cx, top - 0.18, b.z0 + len / 2), () => '#8d8471'));
        // Paved in worn slabs, laid in rows with the joints broken, no two the same width.
        {
          const rows = Math.max(3, Math.round(len / 0.56)), rd = len / rows, wIn = b.w - 0.9, tonesD = ['#b9ae95', '#a99f88', '#c4baa0', '#9e957f', '#b0a68e'];
          for (let j = 0; j < rows; j++) {
            let x = -wIn / 2, first = true;
            while (x < wIn / 2 - 0.1) {
              let w = (first && j % 2 ? 0.34 : 0.5) + R0() * 0.42; first = false;
              if (wIn / 2 - (x + w) < 0.3) w = wIn / 2 - x;
              parts.push(lump(w - 0.03, 0.07, rd - 0.03, 900 + j * 17 + Math.round(x * 50), tonesD[Math.floor(R0() * 5)], R0() < 0.12 ? 0.9 : 0, 0.2, [2, 1, 2]).applyMatrix4(trs(cx + x + w / 2, top - 0.008 + (R0() - 0.5) * 0.012, b.z0 + (j + 0.5) * rd, (R0() - 0.5) * 0.02, (R0() - 0.5) * 0.04, (R0() - 0.5) * 0.02)));
              x += w;
            }
          }
        }
        // Low arches, a little flattened: the deck is only a pace above the water.
        const arches = Math.max(2, Math.round(len / 3.6));
        const sh = new THREE.Shape();
        const lo = map.water.level - 1.9, deckLo = top - 0.36;
        sh.moveTo(0, lo); sh.lineTo(len, lo); sh.lineTo(len, deckLo); sh.lineTo(0, deckLo); sh.lineTo(0, lo);
        for (let a = 0; a < arches; a++) {
          const zc = ((a + 0.5) / arches) * len, aw = (len / arches) * 0.37, spring = L - 0.15, ah = deckLo - 0.3 - spring;
          // (Holes have to lie inside the shape: the arch's legs stop just above its foot.)
          const hole = new THREE.Path();
          hole.moveTo(zc - aw, lo + 0.05); hole.lineTo(zc - aw, spring); hole.absellipse(zc, spring, aw, ah, Math.PI, 0, true); hole.lineTo(zc + aw, lo + 0.05); hole.lineTo(zc - aw, lo + 0.05);
          sh.holes.push(hole);
        }
        const wall = new THREE.ExtrudeGeometry(sh, { depth: b.w - 0.1, bevelEnabled: false, curveSegments: fine ? 10 : 6 });
        wall.rotateY(-Math.PI / 2); wall.translate(cx + (b.w - 0.1) / 2, 0, b.z0);
        parts.push(faceTint(wall, (x, y, z, nx, ny) => {
          const wet = y < L + 0.35, band = Math.floor(y * 2.4 + Math.floor(z * 1.1) % 2 * 0.5) % 3;
          return wet ? mixHex('#4f5a48', '#6b6f5a', Math.max(0, Math.min(1, (y - L + 0.9)))) : ['#b3a88f', '#a39882', '#bdb299'][band];
        }));
        // A ring of wedge stones round each arch on both faces, the keystone proud of the rest.
        const tonesP = ['#aea38b', '#b9ae95', '#a2987f', '#c1b79e'];
        for (let a = 0; a < arches; a++) {
          const zc = b.z0 + ((a + 0.5) / arches) * len, aw = (len / arches) * 0.37, spring = L - 0.15, ah = deckLo - 0.3 - spring, nv = 9;
          for (const s of [-1, 1]) for (let k = 0; k < nv; k++) {
            const th = (Math.PI * (k + 0.5)) / nv, cz = Math.cos(th), sy = Math.sin(th), key = k === (nv - 1) / 2;
            const nl = Math.hypot(cz / aw, sy / ah), ny = sy / ah / nl, nz = cz / aw / nl, rad = key ? 0.42 : 0.27, arc = (Math.PI * Math.hypot(aw * sy, ah * cz)) / nv;
            parts.push(lump(key ? 0.22 : 0.14, rad, arc - 0.02, 700 + k + a * 9, key ? '#d0c6ad' : tonesP[(k + a) % 4], 0, 0.14).applyMatrix4(trs(cx + s * ((b.w - 0.1) / 2 + (key ? 0.05 : 0.02)), spring + ah * sy + ny * rad * 0.42, zc + aw * cz + nz * rad * 0.42, Math.atan2(nz, ny), 0, 0)));
          }
        }
        // Parapets: two courses of squared stones, their joints staggered, under mossy cap stones; a pier at each
        // end with a stone acorn on it.
        const stoneAcorn = (r, m) => [
          shapeTint(new THREE.SphereGeometry(r * 1.16, 8, 3, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), '#9d947e', m.clone().multiply(trs(0, r * 1.08, 0))),
          shapeTint(new THREE.CylinderGeometry(r * 1.2, r * 1.16, r * 0.16, 8), '#a8a089', m.clone().multiply(trs(0, r * 1.1, 0))),
          shapeTint(new THREE.SphereGeometry(r, 8, 5), '#cfc6ae', m.clone().multiply(trs(0, r * 1.3, 0, 0, 0, 0, 1, 1.3, 1))),
          shapeTint(new THREE.ConeGeometry(r * 0.18, r * 0.34, 5), '#9d947e', m.clone().multiply(trs(0, r * 2.68, 0))),
        ];
        for (const s of [-1, 1]) {
          const px = cx + s * (b.w / 2 - 0.22), z0p = b.z0 + 0.62, lenP = len - 1.24, n = Math.max(2, Math.round(lenP / 0.92)), lb = lenP / n, sd = s > 0 ? 50 : 0;
          for (let i = 0; i < n; i++) parts.push(lump(0.42, 0.4, lb - 0.03, 300 + i * 7 + sd, tonesP[(i * 3 + (s > 0 ? 1 : 0)) % 4], 0.05, 0.12).applyMatrix4(trs(px + (R0() - 0.5) * 0.025, top + 0.2, z0p + (i + 0.5) * lb, 0, (R0() - 0.5) * 0.03, 0)));
          for (let i = 0; i <= n; i++) {
            const l2 = i === 0 || i === n ? lb / 2 : lb, zc = z0p + (i === 0 ? lb / 4 : i === n ? lenP - lb / 4 : i * lb);
            parts.push(lump(0.42, 0.34, l2 - 0.03, 400 + i * 11 + sd, tonesP[(i * 5 + 2) % 4], 0.05, 0.12).applyMatrix4(trs(px + (R0() - 0.5) * 0.025, top + 0.57, zc, 0, (R0() - 0.5) * 0.03, 0)));
          }
          const ncap = Math.max(2, Math.round(lenP / 0.74)), lc = lenP / ncap;
          for (let i = 0; i < ncap; i++) parts.push(lump(0.56, 0.14, lc - 0.025, 500 + i * 13 + sd, ['#c9bfa5', '#bfb59c', '#d0c6ad'][i % 3], 0.9, 0.2).applyMatrix4(trs(px, top + 0.81 + (R0() - 0.5) * 0.015, z0p + (i + 0.5) * lc, (R0() - 0.5) * 0.03, 0, (R0() - 0.5) * 0.04)));
          for (const ze of [b.z0 + 0.31, b.z1 - 0.31]) {
            parts.push(lump(0.62, 0.5, 0.6, 600, '#a59b84', 0.05, 0.1).applyMatrix4(trs(px, top + 0.25, ze)));
            parts.push(lump(0.58, 0.5, 0.56, 601, '#b6ac93', 0.05, 0.1).applyMatrix4(trs(px, top + 0.75, ze, 0, 0.04, 0)));
            parts.push(lump(0.72, 0.14, 0.7, 602, '#c9bfa5', 0.8, 0.16).applyMatrix4(trs(px, top + 1.07, ze)));
            parts.push(...stoneAcorn(0.13, trs(px, top + 1.12, ze)));
          }
          // Ivy over the wall and down toward the water, a different place on each side.
          for (const f of s > 0 ? [0.24, 0.71] : [0.38, 0.86]) {
            const zi = b.z0 + len * f, pts = [];
            for (let i = 0; i <= 10; i++) { const t = i / 10, w = Math.sin(i * 1.9 + f * 9) * 0.07; pts.push(t < 0.2 ? [px - s * 0.2 + s * (t / 0.2) * 0.5, top + 0.9, zi + w] : [px + s * 0.3, top + 0.88 - ((t - 0.2) / 0.8) * (1.5 + f), zi + w + (t - 0.2) * 0.3]); }
            const c = creeper(pts, (q) => (q[1] > top + 0.89 ? [0, 1, 0] : [s, 0, 0]), R0, { size: 0.17 });
            bare.push(...c.stem, ...c.leaves);
          }
        }
        // Somebody's fishing rod, propped on the wall and left to mind itself: the float sits on the water below.
        if (b.z0 + b.z1 > 0) {
          const s = 1, px = cx + s * (b.w / 2 - 0.22), zm = b.z0 + len * 0.55, tip = [px + s * 0.98, top + 2.2, zm + 0.2];
          bare.push(shapeTint(new THREE.CylinderGeometry(0.012, 0.024, 2.55, 5), '#7a5a36', laid(px - s * 0.25, top + 0.02, zm - 0.04, ...tip)));
          bare.push(shapeTint(new THREE.CylinderGeometry(0.005, 0.005, tip[1] - L, 3), '#efe8d6', trs(tip[0], (tip[1] + L) / 2, tip[2])));
          bare.push(ball(0.06, '#d0452f', trs(tip[0], L + 0.03, tip[2])), ball(0.045, '#f4eedc', trs(tip[0], L + 0.075, tip[2])));
          // And the creel beside it, a fish's tail out of the top.
          parts.push(shapeTint(new THREE.CylinderGeometry(0.15, 0.12, 0.22, 8), (x, y) => (Math.floor((y + 0.11) / 0.044) % 2 ? '#c9a35a' : '#b08a45'), trs(px - s * 0.42, top + 0.11, zm + 0.42)));
          parts.push(shapeTint(new THREE.TorusGeometry(0.15, 0.018, 4, 9), '#8f6c33', trs(px - s * 0.42, top + 0.22, zm + 0.42, Math.PI / 2, 0, 0)));
          parts.push(shapeTint(new THREE.ConeGeometry(0.07, 0.14, 4), '#7d9bb0', trs(px - s * 0.4, top + 0.29, zm + 0.44, Math.PI, 0.6, 0.2, 1, 1, 0.3)));
        }
      }
    }
    if (bare.length) scene.add(new THREE.Mesh(mergeGeometries(bare.map((q) => (q.index ? q.toNonIndexed() : q)), false), worldMat));
    const g = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)), false);
    const m = outlined(g, worldMat, 0.0021);
    scene.add(m);
  }

  // ---------------- crags and caves ----------------
  {
    const rockMat = toonMaterial({ vertexColors: true, wet: true, detail: { scale: 0.3 } });
    const parts = [];
    const seg = fine ? [4, 5, 4] : [2, 3, 2];
    for (const cave of map.caves) {
      // Which cells are rock, roofed tunnel, or open: a face is only rough where it looks out on open air or a tunnel.
      const kind = new Map();
      const key = (x, z) => `${Math.round(x)},${Math.round(z)}`;
      for (const id of cave.cells) { const p = map.pieces[id]; kind.set(key(p.x, p.z), 'rock'); }
      for (const id of cave.roofs) { const p = map.pieces[id]; kind.set(key(p.x, p.z), 'roof'); }
      const C = map.pieces[cave.cells[0]].sx;
      // The top of the crag, flowing from cell to cell: each cell's own height, blended with its neighbours'.
      const topOf = new Map();
      for (const id of [...cave.cells, ...cave.roofs]) { const p = map.pieces[id]; topOf.set(key(p.x, p.z), p.y + p.sy); }
      const topAt = (x, z) => {
        const fx = (x - cave.x) / C, fz = (z - cave.z) / C, i0 = Math.floor(fx), j0 = Math.floor(fz), u = fx - i0, v = fz - j0;
        let sum = 0, wsum = 0;
        for (const [di, dj, w] of [[0, 0, (1 - u) * (1 - v)], [1, 0, u * (1 - v)], [0, 1, (1 - u) * v], [1, 1, u * v]]) {
          const h = topOf.get(key(cave.x + (i0 + di) * C, cave.z + (j0 + dj) * C));
          if (h != null) { sum += h * w; wsum += w; }
        }
        return (wsum > 0 ? sum / wsum : cave.floor + 3.6) + (N(x * 0.5 + 7, z * 0.5) - 0.5) * 0.7;
      };
      const roofY = cave.floor + 3.35;
      const block = (p, roof) => {
        const g = mergeVertices((() => { const bx = new THREE.BoxGeometry(1, 1, 1, ...seg); bx.deleteAttribute('normal'); bx.deleteAttribute('uv'); return bx; })(), 1e-4);
        const pos = g.getAttribute('position');
        const open = (dx, dz) => { const k = kind.get(key(p.x + dx * C, p.z + dz * C)); return roof ? !k : k !== 'rock'; };
        const oxp = open(1, 0), oxn = open(-1, 0), ozp = open(0, 1), ozn = open(0, -1);
        for (let i = 0; i < pos.count; i++) {
          const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
          let wx = p.x + x * p.sx * 1.08, wz = p.z + z * p.sz * 1.08;
          const ox = (x > 0.49 && oxp) || (x < -0.49 && oxn), oz = (z > 0.49 && ozp) || (z < -0.49 && ozn);
          const top = y > 0.49, bottom = y < -0.49;
          let wy = p.y + (y + 0.5) * p.sy;
          if (top) wy = topAt(wx, wz);
          else if (roof && bottom) wy = roofY + Math.max(0, N(wx * 0.8, wz * 0.8) - 0.45) * 0.35;
          else if (roof) wy = roofY + (y + 0.5) * (topAt(wx, wz) - roofY);
          else wy = p.y + (y + 0.5) * (topAt(wx, wz) - p.y);
          // Rough where it faces the open: lumps, a foot that spreads, rounded where two open faces meet.
          const n = (N(wx * 0.42 + 11, wz * 0.42 + wy * 0.35) - 0.5) * 0.9 + (N(wx * 1.4, wz * 1.4 + wy * 1.1) - 0.5) * 0.3;
          const h = Math.max(0, Math.min(1, (wy - cave.floor) / 4.5));
          const batter = roof ? 0 : (0.35 - h * 0.55);
          const round = ox && oz ? 0.45 : 0;
          if (ox) wx += Math.sign(x) * (batter - 0.1 + n * 0.55 - round);
          if (oz) wz += Math.sign(z) * (batter - 0.1 + n * 0.55 - round);
          // (The top's open edges roll over a little.)
          if (top && (ox || oz)) wy -= 0.35 + round * 0.4;
          pos.setXYZ(i, wx, wy, wz);
        }
        return faceTint(g, (x, y, z, nx, ny) => {
          if (ny > 0.5) return N(x * 0.6 + 3, z * 0.6) > 0.35 ? mixHex('#6c8742', '#8fa857', N(x * 1.7, z * 1.7)) : mixHex('#8d8676', '#a39b88', N(x, z));
          if (ny < -0.5) return mixHex('#3f3934', '#544c44', N(x * 1.3, z * 1.3));
          const st = Math.floor(y * 1.5 + N(x * 0.3, z * 0.3) * 2.2) % 3, low = Math.max(0, Math.min(1, (y - cave.floor) / 1.4));
          // Moss and grass hanging over the lip; a damp, darker foot.
          const lip = Math.max(0, Math.min(1, (y - (topAt(x, z) - 0.6)) / 0.5));
          return mixHex(mixHex('#574f45', ['#8c8272', '#a0968a', '#7f776b'][(st + 3) % 3], 0.3 + low * 0.7), '#6f8843', lip * 0.75);
        });
      };
      for (const id of cave.cells) parts.push(block(map.pieces[id], false));
      for (const id of cave.roofs) parts.push(block(map.pieces[id], true));
      // Bushes and a few stunted pines up on top of the rock.
      const RT = rng(cave.x > 0 ? 61 : 62);
      cave.tops = [];
      for (const id of cave.cells) {
        const p = map.pieces[id];
        if (RT() < 0.55) cave.tops.push([p.x + (RT() - 0.5) * 1.2, p.z + (RT() - 0.5) * 1.2, RT() < 0.25 ? 'pine' : 'bush', 0.5 + RT() * 0.5, topAt(p.x, p.z) - 0.2]);
      }
    }
    const g = mergeGeometries(parts, false);
    const m = outlined(g, rockMat, 0.0024);
    scene.add(m);
    // Stalactites: drips of stone hanging from the cave roofs, well above anyone's head.
    {
      const drops = [], RS = rng(53);
      for (const cave of map.caves) {
        const roofY = cave.floor + 3.35;
        for (const id of cave.roofs) {
          const p = map.pieces[id], n = 1 + Math.floor(RS() * 3);
          for (let k = 0; k < n; k++) {
            const len = 0.25 + RS() * 0.65, rad = 0.07 + RS() * 0.1, x = p.x + (RS() - 0.5) * 1.6, z = p.z + (RS() - 0.5) * 1.6;
            const g = new THREE.ConeGeometry(rad, len, 5, 1);
            g.rotateX(Math.PI);
            drops.push(faceTint(g.applyMatrix4(trs(x, roofY + 0.05 - len / 2, z, (RS() - 0.5) * 0.15, RS() * 6, 0)), (xx, yy) => mixHex('#4a433c', '#8c8476', Math.max(0, Math.min(1, (roofY - yy) / len)))));
          }
        }
      }
      if (drops.length) scene.add(outlined(mergeGeometries(drops, false), toonMaterial({ vertexColors: true, wet: true }), 0.0018));
    }
    // Glow-worms: pinpricks of blue-green light all over the cave roofs, each one slowly brightening and fading.
    {
      const pts = [], ph = [], RW = rng(77);
      for (const cave of map.caves) {
        const roofY = cave.floor + 3.35;
        for (const id of cave.roofs) {
          const p = map.pieces[id], n = 10 + Math.floor(RW() * 10);
          for (let k = 0; k < n; k++) { pts.push(p.x + (RW() - 0.5) * p.sx * 1.05, roofY - 0.03 - RW() * 0.05, p.z + (RW() - 0.5) * p.sz * 1.05); ph.push(RW() * 6.28, 0.4 + RW() * 0.9); }
        }
      }
      if (pts.length) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
        g.setAttribute('ph', new THREE.Float32BufferAttribute(ph, 2));
        const mat = new THREE.ShaderMaterial({
          uniforms: { uT: { value: 0 }, uMap: { value: r.glowTex }, uScale: { value: 300 } },
          vertexShader: `attribute vec2 ph; uniform float uT, uScale; varying float vA;
            void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv;
              vA = 0.35 + 0.65 * pow(0.5 + 0.5 * sin(uT * ph.y + ph.x), 2.0);
              gl_PointSize = clamp(0.24 * uScale / -mv.z, 2.0, 16.0); }`,
          fragmentShader: `uniform sampler2D uMap; varying float vA;
            void main() { float a = texture2D(uMap, gl_PointCoord).a * vA; if (a < 0.02) discard; gl_FragColor = vec4(vec3(0.35, 0.9, 1.0) * a * 1.3, a); }`,
          transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
        });
        const worms = new THREE.Points(g, mat);
        worms.frustumCulled = false;
        scene.add(worms); out.worms = worms;
      }
    }
    // Cobwebs strung across corners where a tunnel meets the rock and the roof.
    {
      const c = document.createElement('canvas'); c.width = c.height = 128;
      const x = c.getContext('2d'); x.strokeStyle = 'rgba(240,236,226,0.75)'; x.lineWidth = 1.3;
      const A = [4, 4], B = [124, 4], Cc = [64, 124], M = [64, 44];
      for (const q of [A, B, Cc]) { x.beginPath(); x.moveTo(...M); x.lineTo(...q); x.stroke(); }
      for (let i = 0; i < 9; i++) { const u = i / 8, P = [A, B, Cc].map((q) => [M[0] + (q[0] - M[0]) * u, M[1] + (q[1] - M[1]) * u]); x.beginPath(); x.moveTo(...P[0]); x.quadraticCurveTo(64, P[0][1] + 6 * u, ...P[1]); x.quadraticCurveTo(P[1][0] - 8 * u, (P[1][1] + P[2][1]) / 2, ...P[2]); x.quadraticCurveTo(P[0][0] + 8 * u, (P[0][1] + P[2][1]) / 2, ...P[0]); x.globalAlpha = 0.5 + u * 0.5; x.stroke(); }
      const webTex = new THREE.CanvasTexture(c); webTex.colorSpace = THREE.SRGBColorSpace;
      const pos = [], uv = [], RWb = rng(91);
      for (const cave of map.caves) {
        const C = map.pieces[cave.cells[0]].sx, roofY = cave.floor + 3.35;
        const rock = new Set(cave.cells.map((id) => { const p = map.pieces[id]; return `${Math.round(p.x)},${Math.round(p.z)}`; }));
        for (const id of cave.roofs) {
          const p = map.pieces[id];
          for (const [dx, dz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
            if (!rock.has(`${Math.round(p.x + dx * C)},${Math.round(p.z)}`) || !rock.has(`${Math.round(p.x)},${Math.round(p.z + dz * C)}`) || RWb() < 0.4) continue;
            // (Pulled in off the corner, since the rough rock bulges past its cell.)
            const cx = p.x + dx * (C * 0.5 - 0.5), cz = p.z + dz * (C * 0.5 - 0.5), s = 0.6 + RWb() * 0.45;
            pos.push(cx - dx * s, roofY - 0.02, cz, cx, roofY - 0.02, cz - dz * s, cx - dx * 0.08, roofY - s * 1.1, cz - dz * 0.08);
            uv.push(0, 1, 1, 1, 0.5, 0);
          }
        }
      }
      if (pos.length) {
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
        scene.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: webTex, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: true, opacity: 0.8 })));
      }
    }
    // Scree: loose stones fallen at the foot of the rock where it looks out on open ground.
    {
      const stones = [], RS = rng(29);
      for (const cave of map.caves) {
        const cells = new Set([...cave.cells, ...cave.roofs].map((id) => { const p = map.pieces[id]; return `${Math.round(p.x)},${Math.round(p.z)}`; }));
        for (const id of cave.cells) {
          const p = map.pieces[id];
          for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            if (cells.has(`${Math.round(p.x + dx * p.sx)},${Math.round(p.z + dz * p.sz)}`)) continue;
            for (let k = 0; k < 3; k++) {
              if (RS() < 0.35) continue;
              const along = (RS() - 0.5) * p.sx, out1 = p.sx / 2 + 0.25 + RS() * 0.35;
              const x = p.x + dx * out1 + (dz ? along : 0), z = p.z + dz * out1 + (dx ? along : 0);
              stones.push([x, groundHeight(x, z) - 0.05, z, 0.16 + RS() * RS() * 0.3, RS() * 6]);
            }
          }
        }
      }
      if (stones.length) {
        const im = outlinedInstanced(rockGeometry(17, 0), toonMaterial({ vertexColors: true, wet: true, detail: { scale: 0.5 } }), stones.length, 0.003);
        stones.forEach(([x, y, z, sc, a], i) => im.mesh.setMatrixAt(i, trs(x, y, z, 0, a, 0, sc)));
        im.mesh.instanceMatrix.needsUpdate = true;
        scene.add(im.mesh, im.line);
      }
    }
    // Roots and ivy hanging from the rock over each cave mouth (no ink: a line round a thin strand is a black stick).
    {
      const strands = [], RR = rng(41);
      for (const cave of map.caves) {
        const C = map.pieces[cave.cells[0]].sx, roofY = cave.floor + 3.35;
        const solid = new Set([...cave.cells, ...cave.roofs].map((id) => { const p = map.pieces[id]; return `${Math.round(p.x)},${Math.round(p.z)}`; }));
        for (const id of cave.roofs) {
          const p = map.pieces[id];
          for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            if (solid.has(`${Math.round(p.x + dx * C)},${Math.round(p.z + dz * C)}`)) continue;
            // An edge of the roof that looks out: a fringe along it.
            for (let k = 0; k < 9; k++) {
              const along = (RR() - 0.5) * C * 1.05, len = 0.4 + RR() * 0.9, ivy = RR() < 0.45;
              const x = p.x + dx * (C / 2 + 0.02) + (dz ? along : 0), z = p.z + dz * (C / 2 + 0.02) + (dx ? along : 0);
              const g = new THREE.PlaneGeometry(ivy ? 0.22 : 0.06, len, 1, 3), pos = g.getAttribute('position');
              for (let i = 0; i < pos.count; i++) { const u = 0.5 - pos.getY(i) / len; pos.setX(i, pos.getX(i) * (1 - u * 0.6) + Math.sin(u * 5 + k) * 0.03); pos.setZ(i, u * u * 0.12); }
              g.translate(0, -len / 2, 0);
              strands.push(faceTint(g.applyMatrix4(trs(x, roofY + 0.05, z, 0, Math.atan2(dx, dz), 0)), (xx, yy) => (ivy ? mixHex('#4f6f33', '#7e9a48', Math.max(0, Math.min(1, roofY - yy))) : mixHex('#4a3a2c', '#6e5640', RR()))));
            }
          }
        }
      }
      if (strands.length) { const m = new THREE.Mesh(mergeGeometries(strands, false), toonMaterial({ vertexColors: true, side: THREE.DoubleSide, wet: true })); m.name = 'plants'; scene.add(m); }
    }
    {
      const tops = map.caves.flatMap((c) => c.tops || []);
      for (const [k, geo] of [['bush', bushGeometry(7, fine ? 1 : 0)], ['pine', pineGeometry(31, { fine, tiers: 4, wide: 1.4 })]]) {
        const list = tops.filter((t) => t[2] === k);
        if (!list.length) continue;
        const im = outlinedInstanced(geo, toonMaterial({ vertexColors: true, sway: k === 'pine', wet: true }), list.length, 0.0022, k === 'pine');
        list.forEach(([x, z, , s2, y], i) => im.mesh.setMatrixAt(i, trs(x, y, z, 0, i * 2.1, 0, k === 'pine' ? s2 * 0.7 : s2 * 1.3)));
        im.mesh.instanceMatrix.needsUpdate = true;
        scene.add(im.mesh, im.line);
      }
    }

    // Dark under the rock: a map of where it's roofed over, softened at the mouths.
    const S = 256, W = 160, c = document.createElement('canvas'); c.width = c.height = S;
    const x = c.getContext('2d');
    x.fillStyle = '#000'; x.fillRect(0, 0, S, S);
    x.fillStyle = '#fff';
    const px = (v) => ((v + W / 2) / W) * S;
    // (Each roofed cell a little larger than itself, so the tunnel walls are well inside the dark.)
    for (const cell of map.caveCells) x.fillRect(px(cell.x - cell.s / 2 - 0.7), px(cell.z - cell.s / 2 - 0.7), ((cell.s + 1.4) / W) * S, ((cell.s + 1.4) / W) * S);
    const c2 = document.createElement('canvas'); c2.width = c2.height = S;
    const x2 = c2.getContext('2d'); x2.filter = 'blur(1.6px)'; x2.drawImage(c, 0, 0);
    const tex = new THREE.CanvasTexture(c2); tex.flipY = false; tex.colorSpace = THREE.NoColorSpace; tex.magFilter = THREE.LinearFilter;
    if (shared.cave.value && shared.cave.value.isCanvasTexture) shared.cave.value.dispose();
    shared.cave.value = tex;
    shared.caveBox.value.set(-W / 2, -W / 2, W, 1);
    shared.caveRoof.value = map.caves[0].floor + 3.35;
    out.caveData = x2.getImageData(0, 0, S, S).data; out.caveS = S; out.caveW = W;

    // In the caves: lanterns along the walls, glowing toadstools at their feet, and a shaft of light down through
    // the hole over each chamber.
    // Each lantern: a post and arm (merged with all the others into one mesh), and its flame and glow, which flicker.
    const lanternParts = [];
    const lantern = (lx, lz, ly, rot) => {
      const m = new THREE.Matrix4().makeRotationY(rot).setPosition(lx, ly, lz);
      for (const g of [
        painted(new THREE.CylinderGeometry(0.05, 0.06, 1.7, 6), MAT.woodDark, trs(0, 0.85, 0)),
        painted(new THREE.BoxGeometry(0.5, 0.05, 0.05), MAT.woodDark, trs(0.22, 1.68, 0)),
        painted(new THREE.CylinderGeometry(0.1, 0.12, 0.24, 6), '#4a3c30', trs(0.42, 1.44, 0)),
        painted(new THREE.ConeGeometry(0.14, 0.12, 6), '#3a2e26', trs(0.42, 1.6, 0)),
      ]) lanternParts.push((g.index ? g.toNonIndexed() : g).applyMatrix4(m));
      const at = new THREE.Vector3(0.42, 1.45, 0).applyMatrix4(m);
      const gr = new THREE.Group();
      const flame = new THREE.Sprite(new THREE.SpriteMaterial({ map: r.fx.fireTex, transparent: true, depthWrite: false }));
      flame.scale.setScalar(0.28);
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: r.glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
      glow.scale.setScalar(3.4);
      gr.add(flame, glow);
      gr.position.copy(at);
      gr.userData = { flame, glow, ph: Math.random() * 6, always: true, lampY: 0, lampK: 0.75, fs: 0.26 };
      scene.add(gr); r.torches.push(gr);
      return gr;
    };
    // A lantern on a post beside each cave mouth, lit at dusk so the way in can be found.
    for (const cave of map.caves) {
      const C = map.pieces[cave.cells[0]].sx;
      // (The hole over the chamber is no way in.)
      const solid = new Set([...[...cave.cells, ...cave.roofs].map((id) => { const p = map.pieces[id]; return `${Math.round(p.x)},${Math.round(p.z)}`; }), ...cave.sky.map(([x, z]) => `${Math.round(x)},${Math.round(z)}`)]);
      const mouths = [];
      for (const id of cave.roofs) {
        const p = map.pieces[id];
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (!solid.has(`${Math.round(p.x + dx * C)},${Math.round(p.z + dz * C)}`)) mouths.push([p.x + dx * C * 0.5, p.z + dz * C * 0.5, dx, dz]);
      }
      // (A tunnel two cells wide has two mouth cells side by side: one lantern for the pair, at its outer edge.)
      const groups = [];
      for (const q of mouths) { const g = groups.find((G) => G[0][2] === q[2] && G[0][3] === q[3] && G.some((o) => Math.hypot(o[0] - q[0], o[1] - q[1]) < C * 1.6)); if (g) g.push(q); else groups.push([q]); }
      for (const side of groups) {
        if (side.length < 2) continue; // (a notch in a tunnel's side, not a mouth)
        const [mx, mz, dx, dz] = side[0], sx = dz, sz = -dx;
        const far = side.reduce((best, q) => ((q[0] - mx) * sx + (q[1] - mz) * sz > (best[0] - mx) * sx + (best[1] - mz) * sz ? q : best), side[0]);
        const px = far[0] + dx * 1.3 + sx * 1.35, pz = far[1] + dz * 1.3 + sz * 1.35;
        const g = lantern(px, pz, groundHeight(px, pz) - 0.05, Math.atan2(sz, -sx));
        g.userData.always = false; g.visible = false;
      }
    }
    const pools = [];
    const capGeo = mergeGeometries([new THREE.SphereGeometry(0.09, 7, 4, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 0.1, 0), new THREE.CylinderGeometry(0.02, 0.025, 0.1, 5).translate(0, 0.05, 0)].map((q) => (q.index ? q.toNonIndexed() : q)));
    const caps = [];
    for (const cave of map.caves) {
      const open = new Set(cave.roofs.map((id) => { const p = map.pieces[id]; return `${Math.round(p.x)},${Math.round(p.z)}`; }));
      const solid = new Set(cave.cells.map((id) => { const p = map.pieces[id]; return `${Math.round(p.x)},${Math.round(p.z)}`; }));
      let n = 0;
      const RR = rng(cave.x > 0 ? 3 : 4);
      for (const id of cave.roofs) {
        const p = map.pieces[id];
        for (const [dx, dz] of [[2, 0], [-2, 0], [0, 2], [0, -2]]) {
          if (!solid.has(`${Math.round(p.x + dx)},${Math.round(p.z + dz)}`)) continue;
          // A lantern by every few stretches of wall, set back against the rock.
          if ((n++ % 8) === 0) { const g = lantern(p.x + dx * 0.33, p.z + dz * 0.33, cave.floor, Math.atan2(-dx, -dz) - Math.PI / 2); pools.push([g.position.x, g.position.z]); }
          for (let k = 0; k < 3; k++) if (RR() < 0.55) caps.push([p.x + dx * 0.36 + (RR() - 0.5) * (dz ? 1.6 : 0.2), cave.floor + 0.02, p.z + dz * 0.36 + (RR() - 0.5) * (dx ? 1.6 : 0.2), 0.7 + RR() * 0.9]);
        }
      }
      void open;
      // A still pool on the floor under the hole in the roof, where the rain has come in, with a few stones round it.
      for (const [sx, sz] of cave.sky) {
        const c = document.createElement('canvas'); c.width = c.height = 128;
        const x = c.getContext('2d'), g = x.createRadialGradient(64, 64, 6, 64, 64, 62);
        g.addColorStop(0, '#2c4a52'); g.addColorStop(0.7, '#3d6168'); g.addColorStop(0.9, '#6f8f8a'); g.addColorStop(1, 'rgba(111,143,138,0)');
        x.fillStyle = g; x.beginPath(); x.ellipse(64, 64, 62, 54, 0.3, 0, 7); x.fill();
        x.strokeStyle = 'rgba(255,248,220,0.7)'; x.lineWidth = 3; x.beginPath(); x.arc(58, 60, 30, 3.6, 4.6); x.stroke();
        x.strokeStyle = 'rgba(42,29,21,0.55)'; x.lineWidth = 2; x.beginPath(); x.ellipse(64, 64, 58, 50, 0.3, 0, 7); x.stroke();
        const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
        const pool = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 2.2), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, fog: true, polygonOffset: true, polygonOffsetFactor: -2 }));
        pool.rotation.x = -Math.PI / 2; pool.position.set(sx + 0.3, groundHeight(sx + 0.3, sz) + 0.02, sz + 0.2); scene.add(pool);
      }
      // The shaft of light.
      for (const [sx, sz] of cave.sky) {
        const h = 5.6, shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.35, h, 14, 1, true), new THREE.MeshBasicMaterial({ map: shaftTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, opacity: 0.42, fog: false, color: '#fff2c8' }));
        shaft.position.set(sx, cave.floor + h / 2, sz); shaft.rotation.z = 0.08;
        scene.add(shaft); out.shafts.push(shaft);
        // Dust turning slowly in the beam.
        const n = 40, pos = new Float32Array(n * 3), seed = [];
        for (let i = 0; i < n; i++) { const a = Math.random() * 6.28, rr = Math.random() * 1.1; pos.set([sx + Math.cos(a) * rr, cave.floor + Math.random() * h, sz + Math.sin(a) * rr], i * 3); seed.push([a, rr, Math.random() * 6.28]); }
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        const dust = new THREE.Points(g, new THREE.PointsMaterial({ map: r.glowTex, color: '#fff3cf', size: 0.07, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.8, fog: false }));
        dust.userData = { sx, sz, floor: cave.floor, h, seed };
        scene.add(dust); out.dust = (out.dust || []).concat(dust);
      }
    }
    if (caps.length) {
      const mat = new THREE.MeshBasicMaterial({ color: '#9ff0d0', fog: true });
      const im = new THREE.InstancedMesh(capGeo, mat, caps.length), cc = new THREE.Color();
      caps.forEach(([cx, cy, cz, s], i) => { im.setMatrixAt(i, trs(cx, cy, cz, 0, i, 0, s)); im.setColorAt(i, cc.set(i % 3 ? '#9ff0d0' : '#c6f7a0')); });
      im.instanceMatrix.needsUpdate = true; scene.add(im);
      // A soft glow over each little clump (all of them one cloud of points).
      const gp = [];
      for (let i = 0; i < caps.length; i += 3) gp.push(caps[i][0], caps[i][1] + 0.18, caps[i][2]);
      const gg = new THREE.BufferGeometry(); gg.setAttribute('position', new THREE.Float32BufferAttribute(gp, 3));
      const gm = new THREE.PointsMaterial({ map: r.glowTex, color: '#7de8c8', size: 1.3, sizeAttenuation: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, opacity: 0.5 });
      scene.add(new THREE.Points(gg, gm));
      out.glowMat = gm;
    }
    if (lanternParts.length) scene.add(outlined(mergeGeometries(lanternParts, false), worldMat, 0.002));
    // A warm pool of light on the floor under each cave lantern (all one mesh).
    if (pools.length) {
      const c = document.createElement('canvas'); c.width = c.height = 64;
      const x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 2, 32, 32, 31);
      g.addColorStop(0, 'rgba(255,190,110,0.9)'); g.addColorStop(0.5, 'rgba(255,170,90,0.35)'); g.addColorStop(1, 'rgba(255,160,80,0)');
      x.fillStyle = g; x.fillRect(0, 0, 64, 64);
      const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
      const geo = mergeGeometries(pools.map(([px, pz]) => new THREE.PlaneGeometry(3.4, 3.4).rotateX(-Math.PI / 2).translate(px, groundHeight(px, pz) + 0.03, pz)));
      // (No fog: on light that's added, fog only tints it toward the fog's colour, grey discs in the mist.)
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.32, fog: false, polygonOffset: true, polygonOffsetFactor: -2 }));
      scene.add(m);
    }
  }

  // ---------------- banners ----------------
  {
    const ring = ringTexture();
    for (const f of map.flags) {
      const tall = f.cave ? 2.95 : 7.2, g = new THREE.Group();
      g.position.set(f.x, f.y, f.z);
      g.add(outlined(mergeGeometries([
        painted(new THREE.CylinderGeometry(0.08, 0.11, tall, 7), MAT.woodDark, trs(0, tall / 2, 0)),
        painted(new THREE.SphereGeometry(0.17, 8, 6), MAT.brass, trs(0, tall + 0.08, 0)),
        ...Array.from({ length: 7 }, (_, i) => { const a = (i / 7) * 6.283; return painted(new THREE.IcosahedronGeometry(0.22 + (i % 3) * 0.04, 0), ['#8b8a84', '#9b988f', '#77766f'][i % 3], trs(Math.cos(a) * 0.38, 0.08, Math.sin(a) * 0.38, i, i, 0, 1, 0.7, 1)); }),
      ].map((q) => (q.index ? q.toNonIndexed() : q))), worldMat, 0.0022));
      const bw = f.cave ? 0.95 : 1.5, bh = f.cave ? 1.25 : 2.15;
      const banners = [-1, 0, 1].map((t) => { const b = flagBanner(t, f.id, bw, bh); b.position.set(0.09, tall - 0.1, 0); b.visible = t === -1; g.add(b); return b; });
      // (In a cave there's no wind to turn it: hang it across the chamber, to be seen from every tunnel.)
      if (f.cave) g.rotation.y = f.x > 0 ? Math.PI / 4 : -3 * Math.PI / 4;
      scene.add(g);
      // The ring on the ground, and the arc inside it that fills as a side pulls the banner its way.
      const rm = new THREE.Mesh(new THREE.PlaneGeometry(f.r * 2, f.r * 2), new THREE.MeshBasicMaterial({ map: ring, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, fog: true }));
      rm.rotation.x = -Math.PI / 2; rm.position.set(f.x, f.y + 0.06, f.z);
      const arc = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.6, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, fog: true }));
      arc.rotation.x = -Math.PI / 2; arc.position.set(f.x, f.y + 0.07, f.z);
      // A faint wash of the holder's colour inside the ring.
      const wash = new THREE.Mesh(new THREE.CircleGeometry(f.r * 0.78, 40), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, fog: true }));
      wash.rotation.x = -Math.PI / 2; wash.position.set(f.x, f.y + 0.05, f.z); wash.visible = false;
      scene.add(rm, arc, wash);
      out.flags.push({ f, group: g, banners, tall, ring: rm, arc, wash, washK: 0, k: -2, c: 0, own: -1, cont: false, y: tall - 0.1, shown: -1 });
    }
  }

  // ---------------- torches, lit at dusk ----------------
  // At both ends of every bridge, by the mill doors, and on the isle: the pinch points glow at night.
  {
    const posts = [], spots = [];
    for (const b of map.bridges) for (const z of [b.z0 - 1.2, b.z1 + 1.2]) for (const sd of [-1, 1]) {
      const x = b.x + sd * (b.w / 2 + 0.55);
      if (groundHeight(x, z) < L + 0.2) continue;
      spots.push([x, z, sd > 0 ? Math.PI : 0]);
    }
    for (const m of map.mills) spots.push([m.x - 0.9 * m.s, m.wall + m.s * 5.6, Math.PI / 2]);
    for (const h of map.herons || []) spots.push([h.x * 0.55, h.z * 0.55 + 1.6 * Math.sign(h.x), h.x > 0 ? Math.PI : 0]);
    // (Each a lantern post: a crooked pole, an iron crook, a little roofed lamp. The lamp is lit at dusk.)
    const lampBare = [];
    spots.forEach(([x, z, rot], si) => {
      const post = lanternPost(si), PM = new THREE.Matrix4().makeRotationY(rot).setPosition(x, groundHeight(x, z) - 0.04, z);
      for (const q of post.lined) posts.push(q.applyMatrix4(PM));
      for (const q of post.bare) lampBare.push(q.applyMatrix4(PM));
      const gr = new THREE.Group();
      const flame = new THREE.Sprite(new THREE.SpriteMaterial({ map: r.fx.fireTex, transparent: true, depthWrite: false }));
      flame.scale.setScalar(0.2);
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: r.glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
      glow.scale.setScalar(3.2);
      gr.add(flame, glow); gr.position.set(...post.lamp).applyMatrix4(PM);
      gr.userData = { flame, glow, ph: Math.random() * 6, lampY: 0, fs: 0.2 };
      gr.visible = false;
      scene.add(gr); r.torches.push(gr);
    });
    if (posts.length) { const pm = outlined(mergeGeometries(posts.map((q) => (q.index ? q.toNonIndexed() : q)), false), worldMat, 0.002); pm.add(new THREE.Mesh(mergeGeometries(lampBare.map((q) => (q.index ? q.toNonIndexed() : q)), false), worldMat)); scene.add(pm); }
  }

  // ---------------- the herons on the isle ----------------
  // Weathered stone birds on plinths: long legs, a body with folded wings, an S of a neck and a dagger of a beak,
  // greened with moss on everything that faces the sky.
  if (map.herons) {
    const stone = (g, m) => faceTint((g.index ? g.toNonIndexed() : g).applyMatrix4(m), (x, y, z, nx, ny) => (ny > 0.45 && N(x * 3 + 5, z * 3 + y) > 0.35 ? mixHex('#7d9148', '#93a65a', N(x * 6, z * 6)) : mixHex('#a39b88', '#beb6a1', N(x * 4 + y * 3, z * 4))));
    const parts = [];
    const neck = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 1.72, 0.1), new THREE.Vector3(0, 2.0, 0.28), new THREE.Vector3(0, 2.25, 0.08), new THREE.Vector3(0, 2.5, 0.2)]);
    const local = [
      [lump(1.08, 0.3, 1.08, 41, '#a39b88', 0, 0.1), trs(0, 0.15, 0, 0, 0.05, 0)],
      [lump(0.92, 0.27, 0.92, 43, '#a39b88', 0, 0.1), trs(0, 0.43, 0, 0, -0.04, 0)],
      [lump(1.0, 0.1, 1.0, 47, '#a39b88', 0, 0.16), trs(0, 0.61, 0, 0, 0.03, 0)],
      [new THREE.CylinderGeometry(0.035, 0.045, 0.75, 5), trs(-0.12, 0.98, 0)],
      [new THREE.CylinderGeometry(0.035, 0.045, 0.75, 5), trs(0.12, 0.98, -0.05)],
      [new THREE.SphereGeometry(0.32, 9, 7), trs(0, 1.5, 0, -0.35, 0, 0, 0.85, 0.7, 1.35)],
      [new THREE.ConeGeometry(0.2, 0.55, 6), trs(0, 1.42, -0.48, -1.9, 0, 0, 1.2, 1, 0.5)],
      [new THREE.TubeGeometry(neck, 10, 0.075, 6, false), trs(0, 0, 0)],
      [new THREE.SphereGeometry(0.12, 8, 6), trs(0, 2.54, 0.24, 0, 0, 0, 0.9, 0.85, 1.25)],
      [new THREE.ConeGeometry(0.045, 0.42, 6), trs(0, 2.52, 0.55, Math.PI / 2, 0, 0)],
      [new THREE.ConeGeometry(0.03, 0.3, 4), trs(0, 2.66, 0.05, -0.9, 0, 0)],
    ];
    // What the valley's folk have left on them: a daisy chain round one neck, a knitted scarf round the other, and a
    // bowl of acorns and berries at each one's feet.
    const gifts = [], small = [];
    map.herons.forEach((h, hi) => {
      const place = new THREE.Matrix4().makeRotationY(h.face).setPosition(h.x, h.y - 0.08, h.z);
      for (const [g, m] of local) parts.push(stone(g.clone(), place.clone().multiply(m)));
      const neckAt = place.clone().multiply(trs(0, 1.86, 0.2, 0.5, 0, 0));
      if (hi % 2 === 0) {
        for (let i = 0; i < 11; i++) {
          const a = (i / 11) * 6.283, F = neckAt.clone().multiply(trs(Math.cos(a) * 0.125, Math.sin(i * 2.4) * 0.012, Math.sin(a) * 0.125, 0, -a + Math.PI / 2, 0));
          for (let q = 0; q < 5; q++) small.push(ball(0.022, '#fbf6ea', F.clone().multiply(trs(Math.cos(q * 1.257) * 0.03, Math.sin(q * 1.257) * 0.03, 0.01, 0, 0, 0, 1, 1, 0.5)), 5, 3));
          small.push(ball(0.018, '#f0c24a', F.clone().multiply(trs(0, 0, 0.02)), 5, 3));
          if (i % 2) small.push(leaf(0.07, '#6f9a3c').applyMatrix4(F.clone().multiply(trs(0.03, -0.03, -0.01, 0, 0, 2.2))));
        }
      } else {
        gifts.push(shapeTint(new THREE.TorusGeometry(0.105, 0.045, 6, 12), (x, y) => (Math.round(((Math.atan2(y, x) + Math.PI) / 6.283) * 12) % 3 ? '#c4523b' : '#f0e4c8'), neckAt.clone().multiply(trs(0, 0, 0, Math.PI / 2, 0, 0))));
        gifts.push(shapeTint(new THREE.BoxGeometry(0.1, 0.42, 0.035, 1, 6, 1), (x, y) => (Math.floor((y + 0.21) / 0.07) % 3 ? '#c4523b' : '#f0e4c8'), neckAt.clone().multiply(trs(0.1, -0.22, 0.08, -0.5, 0, 0.12))));
        for (let q = 0; q < 4; q++) small.push(shapeTint(new THREE.CylinderGeometry(0.006, 0.006, 0.05, 3), '#f0e4c8', neckAt.clone().multiply(trs(0.1, -0.22, 0.08, -0.5, 0, 0.12)).multiply(trs(-0.036 + q * 0.024, -0.23, 0))));
      }
      const fx = Math.sin(h.face), fz = Math.cos(h.face), bx = h.x + fx * 1.2 - fz * 0.1, bz = h.z + fz * 1.2 + fx * 0.1, by = groundHeight(bx, bz);
      gifts.push(shapeTint(new THREE.SphereGeometry(0.17, 9, 4, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), (x, y) => mixHex('#9a6a40', '#6f4a2a', Math.max(0, -y / 0.17)), trs(bx, by + 0.1, bz, 0, 0, 0, 1, 0.6, 1)));
      gifts.push(shapeTint(new THREE.TorusGeometry(0.168, 0.016, 4, 10), '#b98758', trs(bx, by + 0.1, bz, Math.PI / 2, 0, 0)));
      [['#c58d4b', 0.04], ['#b8382e', 0.032], ['#c58d4b', 0.04], ['#5c5fa8', 0.03], ['#b8382e', 0.032], ['#c58d4b', 0.038]].forEach(([c, rr], i) => small.push(ball(rr, c, trs(bx + Math.cos(i * 1.05) * 0.075, by + 0.105 + (i % 2) * 0.015, bz + Math.sin(i * 1.05) * 0.075, 0, 0, 0, 1, c === '#c58d4b' ? 1.25 : 1, 1))));
    });
    scene.add(outlined(mergeGeometries(parts, false), worldMat, 0.0022));
    if (gifts.length) scene.add(outlined(mergeGeometries(gifts.map((q) => (q.index ? q.toNonIndexed() : q)), false), worldMat, 0.0016));
    if (small.length) scene.add(new THREE.Mesh(mergeGeometries(small.map((q) => (q.index ? q.toNonIndexed() : q)), false), worldMat));
    // Candles left at the foot of each heron, burning down in clusters.
    const wax = [], RC = rng(88);
    out.candles = [];
    for (const h of map.herons) {
      const fx = Math.sin(h.face), fz = Math.cos(h.face), sx = fz, sz = -fx;
      for (let k = 0; k < 6; k++) {
        const side = (RC() - 0.5) * 0.9, out1 = 0.62 + RC() * 0.25, x = h.x + fx * out1 + sx * side, z = h.z + fz * out1 + sz * side, y = groundHeight(x, z) - 0.02;
        const tall = 0.09 + RC() * 0.22, rad = 0.03 + RC() * 0.02;
        wax.push(painted(new THREE.CylinderGeometry(rad, rad * 1.08, tall, 7), ['#f1e6c8', '#e9dcb8', '#f6eed6'][k % 3], trs(x, y + tall / 2, z)));
        wax.push(painted(new THREE.CylinderGeometry(rad * 1.6, rad * 1.9, 0.02, 7), '#efe3c2', trs(x, y + 0.01, z)));
        out.candles.push([x, y + tall + 0.05, z, RC() * 6]);
      }
    }
    scene.add(outlined(mergeGeometries(wax.map((q) => (q.index ? q.toNonIndexed() : q)), false), worldMat, 0.0015));
    // Their flames and glows: one cloud of points each (one draw apiece, not two dozen), flickering in the shader.
    const pts = out.candles.flatMap((q) => q.slice(0, 3)), ph = out.candles.map((q) => q[3]);
    const cloud = (tex, size, color, glow) => {
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); g.setAttribute('ph', new THREE.Float32BufferAttribute(ph, 1));
      const m = new THREE.Points(g, new THREE.ShaderMaterial({
        uniforms: { uT: { value: 0 }, uMap: { value: tex }, uScale: { value: 300 }, uK: { value: 1 }, uCol: { value: new THREE.Color(color) } },
        vertexShader: `attribute float ph; uniform float uT, uScale; varying float vF;
          void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv;
            vF = 0.8 + 0.12 * sin(uT * 11.0 + ph) + 0.08 * sin(uT * 17.3 + ph * 3.0);
            gl_PointSize = clamp(${size.toFixed(2)} * vF * uScale / -mv.z, 1.0, 64.0); }`,
        fragmentShader: `uniform sampler2D uMap; uniform float uK; uniform vec3 uCol; varying float vF;
          void main() { vec4 c = texture2D(uMap, vec2(gl_PointCoord.x, 1.0 - gl_PointCoord.y)); float a = c.a * uK * vF; if (a < 0.03) discard; gl_FragColor = vec4(c.rgb * uCol${glow ? ' * a, a' : ', a'}); }`,
        transparent: true, depthWrite: false, blending: glow ? THREE.AdditiveBlending : THREE.NormalBlending,
      }));
      m.frustumCulled = false; scene.add(m); return m;
    };
    out.candleFx = [cloud(r.fx.fireTex, 0.13, '#ffffff', false), cloud(r.glowTex, 0.8, '#ffc37a', true)];
  }

  // ---------------- the mill wheels ----------------
  for (const m of map.mills) {
    const R2 = m.r, parts = [];
    for (const s of [-0.32, 0.32]) {
      parts.push(painted(new THREE.TorusGeometry(R2, 0.07, 5, fine ? 24 : 16), '#6d4a2c', trs(0, 0, s)));
      parts.push(painted(new THREE.TorusGeometry(R2 * 0.55, 0.05, 4, 14), '#7a5232', trs(0, 0, s)));
      for (let i = 0; i < 8; i++) { const a = (i / 8) * 6.283; parts.push(painted(new THREE.BoxGeometry(R2 * 2, 0.09, 0.09), '#7a5232', trs(0, 0, s, 0, 0, a))); }
    }
    for (let i = 0; i < 14; i++) { const a = (i / 14) * 6.283; parts.push(painted(new THREE.BoxGeometry(0.06, 0.55, 0.78), i % 2 ? '#a8774a' : '#9a6a40', trs(Math.cos(a) * (R2 - 0.18), Math.sin(a) * (R2 - 0.18), 0, 0, 0, a))); }
    parts.push(painted(new THREE.CylinderGeometry(0.22, 0.22, 0.9, 10), '#5d3f27', trs(0, 0, 0, Math.PI / 2, 0, 0)));
    const wheel = outlined(mergeGeometries(parts.map((q) => (q.index ? q.toNonIndexed() : q))), worldMat, 0.002);
    const grp = new THREE.Group(); grp.add(wheel); grp.position.set(m.x, m.y, m.z);
    // The axle back to the house wall.
    const axLen = Math.abs(m.wall - m.z);
    const axle = outlined(painted(new THREE.CylinderGeometry(0.1, 0.1, axLen, 8), '#5d3f27', trs(m.x, m.y, (m.z + m.wall) / 2, Math.PI / 2, 0, 0)), worldMat, 0.002);
    scene.add(grp, axle);
    const W = { grp, m, splashT: 0 };
    out.wheels.push(W);
    // Inside the house: a plank floor, the pit wheel turning in its slot on the same axle, and the millstones on
    // their frame under the grain hopper; sacks in the corner and a lantern from the roof. (In the house's own terms:
    // lx along the river wall, lz in from it.)
    {
      const s2 = m.s, P = (lx, lz) => [m.x + s2 * lx, m.wall + s2 * lz], by = m.base, inside = [];
      // Planks running in from the wall, one cut short round the pit wheel's slot.
      // (The pit wheel turns across the planks, in a slot cut through every one it crosses.)
      for (let i = 0; i < 19; i++) {
        const lx = -2.75 + i * 0.305, slot = Math.abs(lx) < 1.0;
        for (const [a0, a1] of slot ? [[0.12, 0.36], [0.76, 4.9]] : [[0.12, 4.9]]) { const [x, z] = P(lx, (a0 + a1) / 2); inside.push(painted(new THREE.BoxGeometry(0.29, 0.04, a1 - a0), ['#8a6440', '#7d5a3a', '#94704a'][i % 3], trs(x, by + 0.02, z))); }
      }
      // The frame (legs and top) and the two stones; the hopper above on its posts.
      const [fx, fz] = P(1.6, 1.0);
      for (const [ox, oz] of [[-0.7, -0.6], [0.7, -0.6], [-0.7, 0.6], [0.7, 0.6]]) inside.push(painted(new THREE.BoxGeometry(0.14, 0.8, 0.14), '#6d4a2c', trs(fx + ox, by + 0.4, fz + oz)));
      inside.push(painted(new THREE.BoxGeometry(1.7, 0.12, 1.45), '#7a5232', trs(fx, by + 0.86, fz)));
      inside.push(faceTint(new THREE.CylinderGeometry(0.62, 0.64, 0.16, 16).applyMatrix4(trs(fx, by + 1.0, fz)), (x, y, z, nx, ny) => (ny > 0.5 ? mixHex('#aaa290', '#c2baa5', N(x * 5, z * 5)) : '#8f8875')));
      for (const [ox, oz] of [[-0.55, -0.5], [0.55, -0.5], [-0.55, 0.5], [0.55, 0.5]]) inside.push(painted(new THREE.BoxGeometry(0.08, 1.1, 0.08), '#6d4a2c', trs(fx + ox, by + 1.45, fz + oz)));
      const hop = new THREE.CylinderGeometry(0.48, 0.12, 0.5, 4, 1, true); hop.rotateY(Math.PI / 4);
      inside.push(painted(hop, '#8a6440', trs(fx, by + 1.75, fz)));
      // Sacks of grain and flour in the far corner.
      for (const [lx, lz, h, tilt] of [[-2.3, 0.55, 0.6, 0.05], [-1.75, 0.5, 0.52, -0.15], [-2.3, 1.15, 0.48, 0.25], [-2.35, 4.3, 0.55, -0.1]]) {
        const g = new THREE.SphereGeometry(0.28, 9, 7), pp = g.getAttribute('position');
        for (let i = 0; i < pp.count; i++) { const y = pp.getY(i); pp.setY(i, y > 0 ? y * 1.35 : y * 0.7); pp.setX(i, pp.getX(i) * (1 - Math.max(0, y) * 0.5)); pp.setZ(i, pp.getZ(i) * (1 - Math.max(0, y) * 0.5)); }
        g.computeVertexNormals();
        const [x, z] = P(lx, lz);
        inside.push(faceTint(g.applyMatrix4(trs(x, by + h * 0.42, z, tilt, lx * 3, 0)), (xx, yy) => mixHex('#e2d5b4', '#c9b98f', N(xx * 6, yy * 6))));
      }
      // A broom by the door, and a lantern hung from the ridge.
      { const [x, z] = P(2.5, 4.55); inside.push(painted(new THREE.CylinderGeometry(0.025, 0.025, 1.3, 5), '#8a6440', trs(x, by + 0.75, z, 0.18 * s2, 0, 0.1))); inside.push(painted(new THREE.ConeGeometry(0.13, 0.32, 6), '#c9a85a', trs(x, by + 0.12, z - 0.12 * s2))); }
      const [lx0, lz0] = P(0.4, 2.6);
      inside.push(painted(new THREE.CylinderGeometry(0.012, 0.012, 0.55, 4), '#3a2e26', trs(lx0, by + 2.25, lz0)));
      inside.push(painted(new THREE.CylinderGeometry(0.1, 0.12, 0.22, 6), '#4a3c30', trs(lx0, by + 1.87, lz0)));
      scene.add(outlined(mergeGeometries(inside.map((q) => (q.index ? q.toNonIndexed() : q)), false), worldMat, 0.002));
      const lamp = new THREE.Group(), flame = new THREE.Sprite(new THREE.SpriteMaterial({ map: r.fx.fireTex, transparent: true, depthWrite: false })), glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: r.glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
      flame.scale.setScalar(0.22); glow.scale.setScalar(2.6); lamp.add(flame, glow); lamp.position.set(lx0, by + 1.88, lz0);
      lamp.userData = { flame, glow, ph: Math.random() * 6, always: true, lampY: 0, lampK: 0.6, fs: 0.2 };
      scene.add(lamp); r.torches.push(lamp);
      // The pit wheel: cogs round a spoked wheel, on the axle below the floor, its top half up through the slot.
      const gp = [];
      gp.push(painted(new THREE.TorusGeometry(0.72, 0.07, 5, 18), '#6d4a2c'));
      for (let i = 0; i < 4; i++) gp.push(painted(new THREE.BoxGeometry(1.44, 0.08, 0.08), '#7a5232', trs(0, 0, 0, 0, 0, (i / 4) * Math.PI)));
      for (let i = 0; i < 16; i++) { const a = (i / 16) * 6.283; gp.push(painted(new THREE.BoxGeometry(0.14, 0.1, 0.12), '#8a6440', trs(Math.cos(a) * 0.82, Math.sin(a) * 0.82, 0, 0, 0, a))); }
      gp.push(painted(new THREE.CylinderGeometry(0.13, 0.13, 0.3, 8), '#5d3f27', trs(0, 0, 0, Math.PI / 2, 0, 0)));
      const gear = new THREE.Group(); gear.add(outlined(mergeGeometries(gp.map((q) => (q.index ? q.toNonIndexed() : q))), worldMat, 0.002));
      const [gx, gz] = P(0, 0.55); gear.position.set(gx, m.y, gz);
      // The upper stone turns (it's drawn apart from the frame for that).
      const runner = outlined(mergeGeometries([faceTint(new THREE.CylinderGeometry(0.6, 0.6, 0.14, 16), (x, y, z, nx, ny) => (ny > 0.5 ? mixHex('#b5ad99', '#cdc5af', N(x * 7 + 3, z * 7)) : '#948d7a')), painted(new THREE.CylinderGeometry(0.1, 0.1, 0.16, 8), '#5f584c')].map((q) => (q.index ? q.toNonIndexed() : q))), worldMat, 0.002);
      const rg = new THREE.Group(); rg.add(runner); rg.position.set(fx, by + 1.16, fz);
      scene.add(gear, rg);
      W.gear = gear; W.runner = rg;
    }
    // By the door on the yard side: a spare millstone leaning on the wall, and sacks of flour.
    {
      const s2 = m.s, door = m.wall + s2 * 5.25, by = m.base, dress = [];
      const stone = new THREE.CylinderGeometry(0.72, 0.72, 0.24, 18);
      dress.push(faceTint(stone.applyMatrix4(trs(m.x + 1.9 * s2, by + 0.68, door + 0.05 * s2, Math.PI / 2 - 0.22 * s2, 0, 0)), (x, y, z, nx, ny, nz) => (Math.abs(nz) > 0.7 ? mixHex('#a59d8a', '#bdb59f', N(x * 4, y * 4)) : '#8f8875')));
      dress.push(painted(new THREE.CylinderGeometry(0.16, 0.16, 0.26, 10), '#6d665a', trs(m.x + 1.9 * s2, by + 0.68, door + 0.06 * s2, Math.PI / 2 - 0.22 * s2, 0, 0)));
      for (const [ox, oz, h, tilt] of [[-1.5, 0.05, 0.62, 0.08], [-2.05, 0.1, 0.55, -0.12], [-1.75, 0.55, 0.5, 0.2], [-2.35, 0.55, 0.42, 0.35]]) {
        const g = new THREE.SphereGeometry(0.3, 9, 7), pp = g.getAttribute('position');
        for (let i = 0; i < pp.count; i++) { const y = pp.getY(i); pp.setY(i, y > 0 ? y * 1.35 : y * 0.7); pp.setX(i, pp.getX(i) * (1 - Math.max(0, y) * 0.5)); pp.setZ(i, pp.getZ(i) * (1 - Math.max(0, y) * 0.5)); }
        g.computeVertexNormals();
        dress.push(faceTint(g.applyMatrix4(trs(m.x + ox * s2, by + h * 0.42, door + oz * s2, tilt, ox * 3, 0)), (x, y) => mixHex('#e2d5b4', '#c9b98f', N(x * 6, y * 6))));
        dress.push(painted(new THREE.TorusGeometry(0.1, 0.025, 4, 8), '#a08055', trs(m.x + ox * s2, by + h * 0.42 + 0.32, door + oz * s2, Math.PI / 2, 0, 0)));
      }
      scene.add(outlined(mergeGeometries(dress.map((q) => (q.index ? q.toNonIndexed() : q)), false), worldMat, 0.002));
    }
  }

  // ---------------- the shrine floor ----------------
  // Worn flagstones in rings round the isle's banner, many gone, the grass between.
  {
    const f = map.flags.find((q) => q.id === 'C');
    if (f) {
      const stones = [], RF = rng(57);
      for (let ring = 0; ring < 4; ring++) {
        const rad = 1.0 + ring * 0.95, n = Math.round((rad * Math.PI * 2) / 0.95);
        for (let k = 0; k < n; k++) {
          if (RF() < 0.3 + ring * 0.08) continue;
          const a = (k / n) * Math.PI * 2 + ring * 0.4 + (RF() - 0.5) * 0.08, x = f.x + Math.cos(a) * rad, z = f.z + Math.sin(a) * rad;
          if (groundHeight(x, z) < L + 0.1) continue;
          stones.push([x, groundHeight(x, z) + 0.012, z, a + (RF() - 0.5) * 0.5, 0.42 + RF() * 0.1, RF()]);
        }
      }
      // (Each a worn slab, no corner square, bedded into the slope it lies on.)
      const g = lump(0.86, 0.09, 0.78, 21, '#b3aa94', 0, 0.3);
      const im = outlinedInstanced(faceTint(g, (x, y, z, nx, ny, nz, f) => (ny > 0.5 ? ['#b3aa94', '#bcb39d', '#aaa18b'][f % 3] : '#8f8877')), worldMat, stones.length, 0.0025);
      const cc = new THREE.Color();
      const up = new THREE.Vector3(0, 1, 0), nrm = new THREE.Vector3(), q0 = new THREE.Quaternion(), q1 = new THREE.Quaternion(), mm = new THREE.Matrix4();
      stones.forEach(([x, y, z, a, sc, k], i) => {
        nrm.set(groundHeight(x - 0.4, z) - groundHeight(x + 0.4, z), 0.8, groundHeight(x, z - 0.4) - groundHeight(x, z + 0.4)).normalize();
        q0.setFromUnitVectors(up, nrm).multiply(q1.setFromAxisAngle(up, -a));
        im.mesh.setMatrixAt(i, mm.compose(new THREE.Vector3(x, y, z), q0, new THREE.Vector3(sc / 0.42, 1, (sc / 0.42) * (0.8 + k * 0.25)))); im.mesh.setColorAt(i, cc.set(k < 0.3 ? '#9fa47a' : k < 0.6 ? '#c9c2ad' : '#b9b19c'));
      });
      im.mesh.instanceMatrix.needsUpdate = true; if (im.mesh.instanceColor) im.mesh.instanceColor.needsUpdate = true;
      scene.add(im.mesh, im.line);
    }
  }

  // ---------------- the mill boats ----------------
  // A little rowing boat moored a stone's throw from each mill, out in the deep, tied to a post on the bank.
  {
    const hull = () => {
      // A box pinched to a point at the bow and rounded off at the stern, its sides flared out from a narrow keel.
      const g = new THREE.BoxGeometry(2.6, 0.45, 1.0, 10, 2, 4), pp = g.getAttribute('position');
      for (let i = 0; i < pp.count; i++) {
        const x = pp.getX(i), y = pp.getY(i), z = pp.getZ(i), u = (x + 1.3) / 2.6, up = (y + 0.225) / 0.45;
        const beam = Math.sin(Math.min(1, u * 1.15) * Math.PI * 0.5 + 0.35) * (u > 0.7 ? 1 - ((u - 0.7) / 0.3) ** 2 * 0.95 : 1);
        pp.setXYZ(i, x, y + (u > 0.75 ? (u - 0.75) * 0.5 : 0), z * beam * (0.55 + 0.45 * up));
      }
      g.computeVertexNormals();
      return g;
    };
    out.boats = [];
    for (const m of map.mills) {
      const sd = Math.sign(R.riverV(m.x, m.z)) || 1, x = m.x + 7 * -Math.sign(m.x), v = sd * (R.halfW(x) - 1.0), z = R.zAt(x, v);
      const parts = [
        painted(hull(), '#8a5a36'),
        painted(new THREE.BoxGeometry(2.4, 0.06, 0.95), '#6d4a2c', trs(0, 0.2, 0, 0, 0, 0, 1, 1, 0.92)),
        ...[-0.55, 0.35].map((sx) => painted(new THREE.BoxGeometry(0.16, 0.05, 0.86), '#b08a5a', trs(sx, 0.12, 0))),
        ...[-1, 1].map((sz) => painted(new THREE.CylinderGeometry(0.025, 0.025, 2.1, 5), '#9a7a52', trs(-0.1, 0.17, sz * 0.25, 0, 0, Math.PI / 2 + sz * 0.05))),
        ...[-1, 1].map((sz) => painted(new THREE.BoxGeometry(0.42, 0.02, 0.1), '#9a7a52', trs(-1.05, 0.17, sz * 0.25))),
      ];
      const boat = outlined(mergeGeometries(parts.map((q) => (q.index ? q.toNonIndexed() : q))), worldMat, 0.002);
      const gr = new THREE.Group(); gr.add(boat);
      const yaw = Math.atan2(-(R.zAt(x + 1, v) - z), 1);
      gr.position.set(x, L - 0.12, z); gr.rotation.y = yaw; scene.add(gr);
      // The post on the bank, and the rope from it to the bow (sagging a little).
      // (Both boats lie bow upstream, so the post is by the bow at both mills.)
      const px = x + 1.0, pz = R.zAt(px, sd * (R.halfW(px) + 1.1)), py = groundHeight(px, pz);
      scene.add(outlined(painted(new THREE.CylinderGeometry(0.07, 0.09, 1.1, 6), MAT.woodDark, trs(px, py + 0.45, pz)).toNonIndexed(), worldMat, 0.002));
      const bow = new THREE.Vector3(1.25, 0.32, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw).add(gr.position);
      const top = new THREE.Vector3(px, py + 0.85, pz), mid = top.clone().lerp(bow, 0.5); mid.y -= 0.3;
      const rope = new THREE.Mesh(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(top, mid, bow), 10, 0.015, 4), new THREE.MeshBasicMaterial({ color: '#c8b48a', fog: true }));
      scene.add(rope);
      out.boats.push({ gr, yaw, ph: Math.random() * 6, y: L - 0.12 });
    }
  }

  // ---------------- the yard sheds ----------------
  // Each mill yard's lean-to: hay heaped at the back, a spare cart wheel against the wall, a rake and a fork.
  {
    const kit = [];
    for (const s2 of [1, -1]) {
      const cx = -26.5 * s2, cz = 10.5 * s2, P = (lx, lz) => [cx + s2 * lx, cz + s2 * lz], by = groundHeight(cx, cz);
      { const [x, z] = P(-0.6, -0.75); const g = new THREE.SphereGeometry(0.75, 9, 6); g.scale(1.3, 0.55, 0.8); kit.push(faceTint(g.applyMatrix4(trs(x, by + 0.12, z)), (xx, yy) => mixHex('#d9b65a', '#c49a3e', N(xx * 5, yy * 9)))); }
      { const [x, z] = P(1.2, -1.15); const rim = new THREE.TorusGeometry(0.55, 0.05, 5, 16); kit.push(painted(rim, '#6d4a2c', trs(x, by + 0.58, z, -0.18 * s2, 0, 0))); for (let k = 0; k < 4; k++) kit.push(painted(new THREE.BoxGeometry(1.08, 0.04, 0.04), '#7a5232', trs(x, by + 0.58, z, -0.18 * s2, 0, (k / 4) * Math.PI))); kit.push(painted(new THREE.CylinderGeometry(0.1, 0.1, 0.14, 8), '#5d3f27', trs(x, by + 0.58, z, Math.PI / 2 - 0.18 * s2, 0, 0))); }
      for (const [lx, fork] of [[1.75, false], [-1.6, true]]) {
        const [x, z] = P(lx, -1.2);
        kit.push(painted(new THREE.CylinderGeometry(0.022, 0.022, 1.6, 5), '#9a7a52', trs(x, by + 0.8, z + 0.12 * s2, -0.15 * s2, 0, 0.05)));
        if (fork) for (let k = -1; k <= 1; k++) kit.push(painted(new THREE.CylinderGeometry(0.01, 0.006, 0.3, 4), '#6f6a62', trs(x + k * 0.05, by + 1.72, z + 0.0, -0.15 * s2, 0, 0)));
        else kit.push(painted(new THREE.BoxGeometry(0.42, 0.04, 0.05), '#6d4a2c', trs(x, by + 1.6, z, -0.15 * s2, 0, 0)));
      }
    }
    scene.add(outlined(mergeGeometries(kit.map((q) => (q.index ? q.toNonIndexed() : q)), false), worldMat, 0.002));
  }

  // ---------------- camps ----------------
  {
    r.camps = [];
    const ribbons = [];
    map.pens.forEach((pen, team) => {
      const s = team === 0 ? 1 : -1;
      const tents = outlinedInstanced(tentGeometry(team), worldMat, 6, 0.0022);
      [[-9, 4], [9, 4], [-8.5, -4.5], [8.5, -4.5], [-4, 8], [4, 8]].forEach(([x, z], i) => { const px = pen.x + x * s, pz = pen.z + z * s; tents.mesh.setMatrixAt(i, trs(px, groundHeight(px, pz) - 0.05, pz, 0, i * 0.7 + (s < 0 ? Math.PI : 0), 0)); });
      tents.mesh.instanceMatrix.needsUpdate = true;
      scene.add(tents.mesh, tents.line);
      const fz = pen.z + 2 * s;
      const { fire, spot, flames } = campFire(r, scene, pen.x, fz, worldMat, false);
      // A pot on a tripod over the fire, and logs round it to sit on.
      {
        const gy0 = groundHeight(pen.x, fz), kit = [];
        for (let k = 0; k < 3; k++) {
          const a = (k / 3) * Math.PI * 2 + 0.5, fx0 = Math.cos(a) * 0.95, fz0 = Math.sin(a) * 0.95, len = Math.hypot(0.95, 1.75);
          const g = new THREE.CylinderGeometry(0.035, 0.045, len, 5); g.translate(0, len / 2, 0);
          g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(-fx0, 1.75, -fz0).normalize()));
          kit.push(painted(g, MAT.woodDark, trs(pen.x + fx0, gy0, fz + fz0)));
        }
        kit.push(painted(new THREE.CylinderGeometry(0.008, 0.008, 0.5, 3), '#2a2420', trs(pen.x, gy0 + 1.48, fz)));
        const pot = new THREE.SphereGeometry(0.26, 10, 7, 0, Math.PI * 2, Math.PI * 0.18, Math.PI * 0.82); pot.scale(1, 0.85, 1);
        kit.push(painted(pot, '#2f2b28', trs(pen.x, gy0 + 1.05, fz)));
        kit.push(painted(new THREE.TorusGeometry(0.2, 0.025, 4, 12), '#3d3833', trs(pen.x, gy0 + 1.25, fz, Math.PI / 2, 0, 0)));
        for (let k = 0; k < 3; k++) {
          const a = (k / 3) * Math.PI * 2 + 1.55, lx = pen.x + Math.cos(a) * 1.9, lz = fz + Math.sin(a) * 1.9;
          // (Laid on its side, then turned to lie across the line to the fire.)
          kit.push(painted(new THREE.CylinderGeometry(0.2, 0.22, 1.3, 8), k % 2 ? '#7a5232' : '#6d4a2c', trs(lx, groundHeight(lx, lz) + 0.19, lz, 0, -a - Math.PI / 2, Math.PI / 2)));
        }
        scene.add(outlined(mergeGeometries(kit.map((q) => (q.index ? q.toNonIndexed() : q)), false), worldMat, 0.002));
        (out.pots ||= []).push([pen.x, gy0 + 1.3, fz]);
      }
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: r.glowTex, color: '#ffb46a', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, opacity: 0 }));
      glow.position.set(0, 0.6, 0); glow.scale.setScalar(6); fire.add(glow);
      r.camps.push({ spot, flames, glow });
      ribbons.push(new CampRibbons(scene, { ...pen, face: -s }, worldMat));
      // The side's own great banner, so the camp can be told from afar.
      const bx = pen.x + 6.5 * s, bz = pen.z - 3.5 * s, by = groundHeight(bx, bz);
      const hp = outlined(mergeGeometries([
        painted(new THREE.CylinderGeometry(0.1, 0.14, 9, 7), MAT.woodDark, trs(0, 4.5, 0)),
        painted(new THREE.SphereGeometry(0.2, 8, 6), MAT.brass, trs(0, 9.1, 0)),
        painted(new THREE.BoxGeometry(2.2, 0.08, 0.08), MAT.woodDark, trs(1.0, 8.75, 0)),
      ].map((q) => (q.index ? q.toNonIndexed() : q))), worldMat, 0.0022);
      hp.position.set(bx, by, bz); scene.add(hp);
      const hb = makeBanner(team, 2.0, 3.2); hb.position.set(bx + 0.05, by + 8.7, bz); scene.add(hb);
      out.homeBanners = (out.homeBanners || []).concat(hb);
    });
    r.ribbons = ribbonSet(ribbons, true);
    // Bunting in the side's colours, strung from tent pole to tent pole.
    const flagsGeo = [];
    map.pens.forEach((pen, team) => {
      const s = team === 0 ? 1 : -1, T = TEAMS[team], cols = [T.main, '#f3ead2', T.trim || T.main];
      const top = ([x, z]) => { const px = pen.x + x * s, pz = pen.z + z * s; return new THREE.Vector3(px, groundHeight(px, pz) - 0.05 + 2.95, pz); };
      const poles = [[-9, 4], [-4, 8], [4, 8], [9, 4]].map(top);
      for (let k = 0; k < poles.length - 1; k++) {
        const a = poles[k], b = poles[k + 1], len = a.distanceTo(b), n = Math.floor(len / 0.42);
        const at = (u) => new THREE.Vector3().lerpVectors(a, b, u).add(new THREE.Vector3(0, -Math.sin(u * Math.PI) * 0.55, 0));
        // The cord.
        for (let i = 0; i < 12; i++) { const p0 = at(i / 12), p1 = at((i + 1) / 12), mid = p0.clone().add(p1).multiplyScalar(0.5), d = p1.clone().sub(p0); const g = new THREE.CylinderGeometry(0.012, 0.012, d.length(), 3); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())); g.translate(mid.x, mid.y, mid.z); flagsGeo.push(painted(g, '#3a2e26')); }
        // The pennants hanging off it.
        for (let i = 1; i < n; i++) {
          const u0 = (i - 0.35) / n, u1 = (i + 0.35) / n, p0 = at(u0), p1 = at(u1), tip = at(i / n).add(new THREE.Vector3(0, -0.32, 0));
          const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([p0.x, p0.y, p0.z, p1.x, p1.y, p1.z, tip.x, tip.y, tip.z], 3)); g.computeVertexNormals();
          flagsGeo.push(painted(g, cols[i % 3]));
        }
      }
    });
    if (flagsGeo.length) { const m = new THREE.Mesh(mergeGeometries(flagsGeo.map((q) => (q.index ? q.toNonIndexed() : q)), false), toonMaterial({ vertexColors: true, side: THREE.DoubleSide })); m.name = 'plants'; scene.add(m); }
  }

  // ---------------- signposts ----------------
  // Where the paths leave each camp and come to the bridges: arms pointing the way to the banners. (Laid out from the
  // south camp; the north's are the same turned round.)
  {
    const SIGNS = [
      [4.5, 50.5, ['A', 'C', 'B']],
      [5.2, 21.5, ['C', 'E', 'D']],
      [-41.5, 15.5, ['D', 'A']],
      [45.5, 19.5, ['E', 'B']],
    ];
    const wood = [], boards = [], faces = [];
    const textTex = new Map();
    const tex = (id, name) => {
      if (textTex.has(id)) return textTex.get(id);
      const c = document.createElement('canvas'); c.width = 256; c.height = 48;
      const x = c.getContext('2d');
      x.fillStyle = '#3a2a1e'; x.font = '900 30px Georgia, "Times New Roman", serif'; x.textBaseline = 'middle';
      x.fillText(id, 16, 26); x.font = 'italic 700 25px Georgia, "Times New Roman", serif'; x.fillText(name, 50, 26);
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
      textTex.set(id, t); return t;
    };
    for (const s of [1, -1]) for (const [lx, lz, ids] of SIGNS) {
      const x = lx * s, z = lz * s, y = groundHeight(x, z);
      wood.push(painted(new THREE.CylinderGeometry(0.07, 0.09, 2.35, 6), MAT.woodDark, trs(x, y + 1.1, z, 0.03, 0, -0.02)));
      wood.push(painted(new THREE.ConeGeometry(0.1, 0.16, 6), '#5a4030', trs(x, y + 2.35, z)));
      ids.forEach((id0, k) => {
        // (Turned round, A is E and B is D.)
        const id = s > 0 ? id0 : { A: 'E', B: 'D', C: 'C', D: 'B', E: 'A' }[id0];
        const f = map.flags.find((q) => q.id === id); if (!f) return;
        const yaw = Math.atan2(f.x - x, f.z - z) - Math.PI / 2, h = y + 2.0 - k * 0.32;
        // The board, pointed at its far end.
        const sh = new THREE.Shape([[0.06, -0.12], [1.05, -0.12], [1.2, 0], [1.05, 0.12], [0.06, 0.12]].map(([a, b]) => new THREE.Vector2(a, b)));
        const g = new THREE.ExtrudeGeometry(sh, { depth: 0.05, bevelEnabled: false }); g.translate(0, 0, -0.025);
        const m = new THREE.Matrix4().makeRotationY(yaw).setPosition(x, h, z).multiply(new THREE.Matrix4().makeRotationZ((k - 1) * 0.03));
        boards.push(painted(g, ['#b08a5a', '#a37e50', '#b99565'][k % 3]).applyMatrix4(m));
        // Lettering on both faces, each reading the right way round.
        for (const side of [1, -1]) {
          const pg = new THREE.PlaneGeometry(1.0, 0.19);
          if (side < 0) pg.rotateY(Math.PI);
          pg.translate(0.58, 0, 0.027 * side);
          faces.push([pg.applyMatrix4(m), tex(id, f.name)]);
        }
      });
    }
    scene.add(outlined(mergeGeometries([...wood, ...boards].map((q) => (q.index ? q.toNonIndexed() : q)), false), worldMat, 0.002));
    // (One mesh for each name, wherever it's written.)
    for (const t of new Set(faces.map((q) => q[1]))) scene.add(new THREE.Mesh(mergeGeometries(faces.filter((q) => q[1] === t).map((q) => q[0])), new THREE.MeshBasicMaterial({ map: t, transparent: true, fog: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 })));
  }

  // ---------------- reeds and lily pads ----------------
  {
    const RR = rng(19), reedSpots = [], pads = [];
    for (let i = 0; i < 9000 && reedSpots.length < (fine ? 900 : 380); i++) {
      const x = (RR() - 0.5) * 170, side = RR() < 0.5 ? -1 : 1, v = side * (R.halfW(x) + RR() * 2.6), z = R.zAt(x, v);
      const g = groundHeight(x, z);
      if (g < L - 0.35 || g > L + 0.55) continue;
      if (map.bridges.some((b) => Math.abs(x - b.x) < b.w / 2 + 1.5 && z > b.z0 - 2 && z < b.z1 + 2)) continue;
      if (map.mills.some((m) => Math.hypot(m.x - x, m.z - z) < 4)) continue;
      // In clumps.
      if (N(x * 0.15 + 5, z * 0.15) < 0.45) continue;
      reedSpots.push([x, z, 0.7 + RR() * 0.6]);
    }
    const reedTex = plantTexture(96, 128, (x) => {
      for (let i = 0; i < 9; i++) { const bx = 10 + i * 9.5, lean = (i % 3 - 1) * 7, h = 70 + (i * 37) % 45; blade(x, bx, 128, bx + lean, 128 - h, 3.2, ['#6d8a3c', '#83994a', '#5f7d36', '#9aae55'][i % 4]); }
      for (const [bx, h] of [[24, 96], [52, 112], [74, 88]]) { stemLine(x, bx, 128, bx + 2, 128 - h, 2.2, '#6a7f3a'); x.fillStyle = '#6b4a2c'; x.strokeStyle = 'rgba(42,29,21,.6)'; x.lineWidth = 1.4; x.beginPath(); x.ellipse(bx + 2, 128 - h + 9, 4, 10, 0, 0, 7); x.fill(); x.stroke(); }
    });
    plantField(scene, reedTex, reedSpots, { w: 1.0, h: 1.7, sway: 0.7, yOf: (x, z) => Math.max(groundHeight(x, z), L - 0.25) });
    for (let i = 0; i < 4000 && pads.length < (fine ? 160 : 70); i++) {
      const x = (RR() - 0.5) * 170, side = RR() < 0.5 ? -1 : 1, v = side * (R.halfW(x) - RR() * 1.6), z = R.zAt(x, v);
      const g = groundHeight(x, z);
      if (g > L - 0.2 || Math.abs(x) < 20 || (map.weirs || []).some((w) => Math.abs(x - (w + (map.water.flow || -1) * 2.5)) < 4.5)) continue; // (none on the isle or in the weirs' white water)
      if (map.bridges.some((b) => Math.abs(x - b.x) < b.w / 2 + 3 && z > b.z0 - 3 && z < b.z1 + 3)) continue;
      if (N(x * 0.2 + 40, z * 0.2) < 0.5) continue;
      pads.push([x, z, 0.35 + RR() * 0.35, RR() * 6.28, RR() < 0.18]);
    }
    const padShape = new THREE.Shape(); padShape.moveTo(0, 0); padShape.absarc(0, 0, 1, 0.35, Math.PI * 2 - 0.05, false); padShape.lineTo(0, 0);
    const padGeo = new THREE.ShapeGeometry(padShape, 10); padGeo.rotateX(-Math.PI / 2);
    const padMesh = new THREE.InstancedMesh(padGeo, toonMaterial({ color: '#6f9a45', side: THREE.DoubleSide }), pads.length);
    const cc = new THREE.Color();
    pads.forEach(([x, z, s, a], i) => { padMesh.setMatrixAt(i, trs(x, L + 0.02, z, 0, a, 0, s, 1, s)); padMesh.setColorAt(i, cc.set(i % 3 ? '#6f9a45' : '#86ac52')); });
    padMesh.instanceMatrix.needsUpdate = true; padMesh.name = 'plants';
    scene.add(padMesh);
    const blooms = pads.filter((p) => p[4]);
    if (blooms.length) {
      const fl = outlinedInstanced(mergeGeometries([new THREE.ConeGeometry(0.16, 0.14, 7, 1, true).translate(0, 0.07, 0), new THREE.SphereGeometry(0.06, 6, 4).translate(0, 0.08, 0)].map((q) => painted(q.toNonIndexed(), '#f6dfe6'))), worldMat, blooms.length, 0.0018);
      blooms.forEach(([x, z, s], i) => fl.mesh.setMatrixAt(i, trs(x + s * 0.2, L + 0.03, z, 0, i, 0, 1.2)));
      fl.mesh.instanceMatrix.needsUpdate = true; scene.add(fl.mesh, fl.line);
    }
    // Frogs sitting on some of the pads: in with a plop if anyone comes near, back up a while later.
    const P = (g, c, m) => (g = painted(g, c, m), g.index ? g.toNonIndexed() : g);
    const frogGeo = mergeGeometries([
      P(new THREE.SphereGeometry(0.1, 8, 6), '#8cb648', trs(0, 0.06, 0, -0.35, 0, 0, 0.95, 0.6, 1.15)),
      P(new THREE.SphereGeometry(0.075, 7, 5), '#e8e09a', trs(0, 0.035, 0.03, 0, 0, 0, 1, 0.5, 1.1)),
      ...[-1, 1].flatMap((sd) => [
        P(new THREE.SphereGeometry(0.032, 6, 5), '#9cc455', trs(sd * 0.045, 0.12, 0.07)),
        P(new THREE.SphereGeometry(0.016, 5, 4), '#2a2a1e', trs(sd * 0.05, 0.135, 0.09)),
        P(new THREE.SphereGeometry(0.05, 6, 5), '#79a23e', trs(sd * 0.09, 0.03, -0.06, 0, 0, 0, 0.7, 0.55, 1.5)),
      ]),
    ]);
    const frogPads = pads.filter((p, i) => !p[4] && i % 9 === 4).slice(0, 10);
    // (All drawn as one: each frog's own transform is kept on a stand-in and copied in every frame.)
    const frogIM = outlinedInstanced(frogGeo, worldMat, Math.max(1, frogPads.length), 0.0016);
    scene.add(frogIM.mesh, frogIM.line); out.frogIM = frogIM.mesh;
    frogIM.mesh.frustumCulled = frogIM.line.frustumCulled = false;
    out.frogs = frogPads.map(([x, z, sc, a], i) => {
      const m = new THREE.Object3D();
      m.position.set(x, L + 0.025, z); m.rotation.y = a; m.scale.setScalar(1.6);
      m.updateMatrix(); frogIM.mesh.setMatrixAt(i, m.matrix);
      return { m, x, z, yaw: a, state: 'sit', t: 0, back: 0, ph: i };
    });
  }

  // ---------------- life on the river ----------------
  // Leaves riding the current, dragonflies over the shallows by day, mist on the water toward evening.
  {
    const nLeaves = fine ? 70 : 28;
    const leafGeo = new THREE.ShapeGeometry((() => { const sh = new THREE.Shape(); sh.moveTo(0, -0.12); sh.quadraticCurveTo(0.08, 0, 0, 0.12); sh.quadraticCurveTo(-0.08, 0, 0, -0.12); return sh; })(), 3);
    leafGeo.rotateX(-Math.PI / 2);
    const leaves = new THREE.InstancedMesh(leafGeo, new THREE.MeshBasicMaterial({ color: '#ffffff', side: THREE.DoubleSide, fog: true }), nLeaves);
    const cc = new THREE.Color();
    out.leaves = Array.from({ length: nLeaves }, (_, i) => { leaves.setColorAt(i, cc.set(['#c8a640', '#9db04f', '#d98a3a', '#b8c25a', '#a8743f'][i % 5])); return { x: 0, v: 0, a: Math.random() * 6.28, spin: (Math.random() - 0.5) * 0.6, s: 0.8 + Math.random() * 0.6, live: false }; });
    leaves.frustumCulled = false; scene.add(leaves); out.leafMesh = leaves;
    // Dragonflies: a slim blue body and two pairs of glassy wings.
    const df = mergeGeometries([
      painted(new THREE.CylinderGeometry(0.012, 0.02, 0.2, 5), '#2f6fa8', trs(0, 0, 0, Math.PI / 2, 0, 0)),
      painted(new THREE.SphereGeometry(0.025, 6, 4), '#244e78', trs(0, 0, -0.1)),
      ...[-1, 1].flatMap((sd) => [painted(new THREE.PlaneGeometry(0.16, 0.035), '#e6f2f6', trs(sd * 0.085, 0.005, -0.04, -Math.PI / 2, 0, 0)), painted(new THREE.PlaneGeometry(0.14, 0.03), '#e6f2f6', trs(sd * 0.075, 0.005, 0.01, -Math.PI / 2, 0, 0))]),
    ].map((q) => (q.index ? q.toNonIndexed() : q)));
    const nFlies = fine ? 7 : 3;
    const flies = new THREE.InstancedMesh(df, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, fog: true, transparent: true, opacity: 0.9 }), nFlies);
    flies.frustumCulled = false; scene.add(flies); out.flyMesh = flies;
    out.flies = Array.from({ length: nFlies }, () => ({ x: 0, y: 0, z: 0, tx: 0, ty: 0, tz: 0, yaw: 0, next: 0, live: false }));
    // Mist: soft wisps drifting low over the water.
    const mc = document.createElement('canvas'); mc.width = 128; mc.height = 64;
    { const x = mc.getContext('2d'); const gr = x.createRadialGradient(64, 32, 4, 64, 32, 62); gr.addColorStop(0, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = gr; x.save(); x.scale(1, 0.5); x.fillRect(0, 0, 128, 128); x.restore(); }
    const mTex = new THREE.CanvasTexture(mc);
    out.mistMat = new THREE.SpriteMaterial({ map: mTex, transparent: true, depthWrite: false, opacity: 0, fog: true, color: '#f4f1ea' });
    out.mist = Array.from({ length: fine ? 9 : 5 }, () => { const sp = new THREE.Sprite(out.mistMat); sp.scale.set(13, 2.6, 1); sp.visible = false; scene.add(sp); return { sp, x: 0, v: 0, live: false }; });
    out.mistK = 0;
    // A fish now and then, leaping clear of the water near you.
    const fishGeo = mergeGeometries([
      painted(new THREE.SphereGeometry(0.1, 8, 6), '#9fb0b2', trs(0, 0, 0, 0, 0, 0, 0.7, 0.8, 2.2)),
      painted(new THREE.ConeGeometry(0.09, 0.14, 4), '#7f9294', trs(0, 0, -0.28, -Math.PI / 2, 0, 0, 1, 1, 0.35)),
    ].map((q) => (q.index ? q.toNonIndexed() : q)));
    out.fish = { mesh: outlined(fishGeo, worldMat, 0.002), t: -1, next: 3 };
    // Fish under the surface: dark shapes gliding in the shallows near you, darting off when anyone comes close.
    {
      const c = document.createElement('canvas'); c.width = 64; c.height = 128;
      const x = c.getContext('2d'); x.filter = 'blur(2px)'; x.fillStyle = '#000';
      x.beginPath(); x.ellipse(32, 52, 13, 34, 0, 0, 7); x.fill();
      x.beginPath(); x.moveTo(32, 80); x.lineTo(18, 116); x.lineTo(32, 104); x.lineTo(46, 116); x.closePath(); x.fill();
      const tex = new THREE.CanvasTexture(c);
      const g = new THREE.PlaneGeometry(0.32, 0.64); g.rotateX(-Math.PI / 2);
      const n = 7, im = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({ map: tex, color: '#10303a', transparent: true, opacity: 0.38, depthWrite: false, fog: true }), n);
      im.renderOrder = 3; im.frustumCulled = false;
      for (let i = 0; i < n; i++) im.setMatrixAt(i, new THREE.Matrix4().makeScale(0, 0, 0));
      scene.add(im);
      out.shoal = { im, fish: Array.from({ length: n }, (_, i) => ({ live: false, x: 0, z: 0, yaw: 0, sp: 0.4, dart: 0, ph: i * 1.3, s: 1.0 + Math.random() * 0.7 })) };
    }
    out.fish.mesh.visible = false; scene.add(out.fish.mesh);
    // A grey heron: stands in the shallows, pecks now and then, and flaps off along the river when anyone comes near.
    {
      const gr = new THREE.Group(), body = new THREE.Group(), neck = new THREE.Group();
      const P = (g, c, m) => painted(g, c, m);
      body.add(outlined(mergeGeometries([
        P(new THREE.SphereGeometry(0.2, 9, 7), '#9aa3a8', trs(0, 0, 0, 0, 0, 0, 0.8, 0.75, 1.6)),
        P(new THREE.ConeGeometry(0.12, 0.3, 5), '#7f888e', trs(0, -0.02, -0.38, -Math.PI / 2 - 0.3, 0, 0, 1.2, 1, 0.4)),
      ].map((q) => (q.index ? q.toNonIndexed() : q))), worldMat, 0.002));
      neck.add(outlined(mergeGeometries([
        P(new THREE.CylinderGeometry(0.035, 0.05, 0.42, 6), '#e4e6e2', trs(0, 0.2, 0.06, 0.35, 0, 0)),
        P(new THREE.SphereGeometry(0.065, 8, 6), '#eef0ec', trs(0, 0.42, 0.14, 0, 0, 0, 0.9, 0.85, 1.25)),
        P(new THREE.BoxGeometry(0.02, 0.02, 0.18), '#2a2a2a', trs(0, 0.47, 0.08, 0.3, 0, 0)),
        P(new THREE.ConeGeometry(0.022, 0.24, 5), '#d8a440', trs(0, 0.41, 0.31, Math.PI / 2, 0, 0)),
      ].map((q) => (q.index ? q.toNonIndexed() : q))), worldMat, 0.002));
      neck.position.set(0, 0.08, 0.22); body.add(neck);
      const legs = outlined(mergeGeometries([-0.05, 0.05].map((x) => P(new THREE.CylinderGeometry(0.012, 0.012, 0.62, 4), '#b48a3c', trs(x, -0.31, 0)))), worldMat, 0.0018);
      const wings = [-1, 1].map((sd) => { const w = new THREE.Group(); w.add(outlined(P(new THREE.SphereGeometry(0.2, 7, 5), '#868f95', trs(sd * 0.3, 0, -0.05, 0, 0, 0, 1.6, 0.18, 0.9)).toNonIndexed(), worldMat, 0.0018)); w.position.set(sd * 0.1, 0.06, 0); body.add(w); return w; });
      body.position.y = 0.62; gr.add(body, legs);
      gr.scale.setScalar(1.15); gr.visible = false;
      scene.add(gr);
      out.heron = { gr, body, neck, legs, wings, state: 'none', t: 0, x: 0, z: 0, y: 0, yaw: 0, from: null, to: null, peckAt: 2 };
    }
    // Bats roosting in the caves: a cloud of them bursts out past whoever first comes in after a quiet spell.
    {
      const sh = new THREE.Shape([[0, 0.02], [0.13, 0.05], [0.27, 0.07], [0.24, -0.01], [0.19, -0.035], [0.15, -0.005], [0.1, -0.05], [0.05, -0.02], [0, -0.04]].map(([x, y]) => new THREE.Vector2(x, y)));
      const wingGeo = new THREE.ShapeGeometry(sh); wingGeo.rotateX(-Math.PI / 2);
      const bodyGeo = mergeGeometries([new THREE.SphereGeometry(0.045, 6, 5).scale(0.8, 0.7, 1.5), new THREE.ConeGeometry(0.014, 0.04, 4).translate(-0.016, 0.04, 0.05), new THREE.ConeGeometry(0.014, 0.04, 4).translate(0.016, 0.04, 0.05)].map((q) => (q.index ? q.toNonIndexed() : q)));
      const mat = new THREE.MeshBasicMaterial({ color: '#2c2329', side: THREE.DoubleSide, fog: true });
      out.bats = [];
      for (let i = 0; i < 16; i++) {
        const g = new THREE.Group(), body = new THREE.Mesh(bodyGeo, mat), wl = new THREE.Mesh(wingGeo, mat), wr = new THREE.Mesh(wingGeo, mat);
        wr.scale.x = -1; g.add(body, wl, wr); g.scale.setScalar(1.5); g.visible = false; scene.add(g);
        out.bats.push({ g, wl, wr, curve: null, t: 0, dur: 1, ph: Math.random() * 6 });
      }
      // Each cave's mouths: where its roofed tunnels look out on the open, and which way is out.
      for (const cave of map.caves) {
        const C = map.pieces[cave.cells[0]].sx;
        // (Not out through the hole over the chamber: that's straight up, into the rock round it.)
        const solid = new Set([...[...cave.cells, ...cave.roofs].map((id) => { const p = map.pieces[id]; return `${Math.round(p.x)},${Math.round(p.z)}`; }), ...cave.sky.map(([x, z]) => `${Math.round(x)},${Math.round(z)}`)]);
        cave.mouths = [];
        for (const id of cave.roofs) {
          const p = map.pieces[id];
          for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (!solid.has(`${Math.round(p.x + dx * C)},${Math.round(p.z + dz * C)}`)) cave.mouths.push({ x: p.x + dx * C * 0.5, z: p.z + dz * C * 0.5, dx, dz });
        }
        cave.quiet = 25;
      }
    }
    // A duck family: a drake, a duck and her ducklings paddling along under one bank. They dabble, bottoms up, now
    // and then, and scatter across the stream, quacking, when anyone comes near.
    {
      const P = (g, c, m) => (g = painted(g, c, m), g.index ? g.toNonIndexed() : g);
      const duckGeo = (body, head, small) => mergeGeometries([
        P(new THREE.SphereGeometry(0.15, 9, 7), body, trs(0, 0.06, 0, 0, 0, 0, 1, 0.75, 1.6)),
        P(new THREE.ConeGeometry(0.07, 0.14, 5), small ? body : '#3b3430', trs(0, 0.12, -0.25, -Math.PI / 2 - 0.55, 0, 0, 1, 1, 0.6)),
        P(new THREE.SphereGeometry(0.085, 8, 6), head, trs(0, small ? 0.2 : 0.24, small ? 0.17 : 0.19)),
        P(new THREE.BoxGeometry(0.07, 0.025, 0.1), small ? '#e0a33c' : '#e6b23a', trs(0, small ? 0.19 : 0.225, small ? 0.26 : 0.29)),
        ...(small ? [] : [P(new THREE.CylinderGeometry(0.062, 0.072, 0.03, 8), head === '#2f6b3c' ? '#f4f1e6' : head, trs(0, 0.16, 0.16, 0.5, 0, 0))]),
      ]);
      const wingGeo = (c) => P(new THREE.SphereGeometry(0.1, 7, 5), c, trs(0.03, 0, -0.04, 0, 0, 0, 0.55, 0.35, 1.5));
      const kinds = [['#8a6a4a', '#7a5a3e', 1, '#6e5238'], ['#9c8f80', '#2f6b3c', 1, '#7d7266'], ['#c9a64a', '#d8b85a', 0.55], ['#c9a64a', '#d8b85a', 0.55], ['#c9a64a', '#d8b85a', 0.55]];
      const wake = (() => {
        const cv = document.createElement('canvas'); cv.width = cv.height = 128;
        const x = cv.getContext('2d'); x.strokeStyle = 'rgba(255,255,255,0.85)'; x.lineCap = 'round';
        for (const [w, a] of [[5, 1], [3, 0.6]]) { x.globalAlpha = a; x.lineWidth = w; x.beginPath(); x.moveTo(14, 124 - (w - 3) * 14); x.quadraticCurveTo(52, 40, 64, 6); x.quadraticCurveTo(76, 40, 114, 124 - (w - 3) * 14); x.stroke(); }
        const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
      })();
      // (The mother's wings are her own, to flap; the drake's are part of him; the ducklings are drawn as one.)
      const kids = outlinedInstanced(duckGeo(kinds[2][0], kinds[2][1], true), worldMat, 3, 0.0018);
      scene.add(kids.mesh, kids.line); out.ducklings = kids.mesh;
      // (Hidden until the family is placed; never culled, as the bounds would be worked out while hidden.)
      for (let k = 0; k < 3; k++) kids.mesh.setMatrixAt(k, new THREE.Matrix4().makeScale(0, 0, 0));
      kids.mesh.frustumCulled = kids.line.frustumCulled = false;
      out.ducks = kinds.map(([body, head, sc, wing], i) => {
        const g = i >= 2 ? new THREE.Object3D() : new THREE.Group(), bodyG = new THREE.Group();
        const geo = i === 1 ? mergeGeometries([duckGeo(body, head, false), ...[-1, 1].map((sd) => P(new THREE.SphereGeometry(0.1, 7, 5), wing, trs(sd * 0.15, 0.1, -0.06, 0, 0, 0, 0.55, 0.35, 1.5)))]) : duckGeo(body, head, sc < 1);
        if (i < 2) bodyG.add(outlined(geo, worldMat, 0.0018));
        const wings = i === 0 ? [-1, 1].map((sd) => { const w = new THREE.Group(); const m = outlined(wingGeo(wing), worldMat, 0.0015); m.position.x = sd * 0.03; w.add(m); w.position.set(sd * 0.12, 0.1, -0.02); w.scale.x = sd; bodyG.add(w); return w; }) : [];
        let wk = null;
        if (i < 2) { wk = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 1.1), new THREE.MeshBasicMaterial({ map: wake, transparent: true, depthWrite: false, opacity: 0.5, fog: true })); wk.rotation.x = -Math.PI / 2; wk.position.set(0, 0.012, -0.45); g.add(wk); }
        g.add(bodyG); g.scale.setScalar(sc * 1.4); g.visible = false;
        if (i < 2) scene.add(g);
        return { g, bodyG, wings, wk, adult: i < 2, x: 0, z: 0, yaw: 0, sp: 0, ph: i * 1.7, dab: null, dabAt: 3 + i * 2 };
      });
      out.duck = { state: 'none', x: 0, v: 0, dir: 1, sd: 1, flee: 0, t: 0 };
    }
    // Hens in each mill yard: pecking about, and off in a flurry, clucking, when anyone runs through.
    {
      const P = (g, c, m) => (g = painted(g, c, m), g.index ? g.toNonIndexed() : g);
      const henGeo = mergeGeometries([
        P(new THREE.SphereGeometry(0.15, 8, 6), '#ffffff', trs(0, 0.25, 0, 0, 0, 0, 0.85, 0.8, 1.15)),
        P(new THREE.ConeGeometry(0.09, 0.2, 5), '#ffffff', trs(0, 0.36, -0.16, -0.6, 0, 0)),
        P(new THREE.SphereGeometry(0.075, 7, 5), '#ffffff', trs(0, 0.42, 0.13)),
        P(new THREE.BoxGeometry(0.02, 0.06, 0.07), '#d8402c', trs(0, 0.5, 0.13)),
        P(new THREE.ConeGeometry(0.022, 0.06, 4), '#e8b030', trs(0, 0.42, 0.22, Math.PI / 2, 0, 0)),
        ...[-1, 1].map((sd) => P(new THREE.CylinderGeometry(0.012, 0.012, 0.14, 4), '#e0a030', trs(sd * 0.05, 0.08, 0))),
      ]);
      const yards = map.flags.filter((f) => f.id === 'A' || f.id === 'E');
      const n = yards.length * 4, im = outlinedInstanced(henGeo, worldMat, Math.max(1, n), 0.002);
      im.mesh.frustumCulled = im.line.frustumCulled = false;
      const cc = new THREE.Color();
      out.hens = [];
      yards.forEach((f, yi) => { for (let k = 0; k < 4; k++) { const i = yi * 4 + k, a = Math.random() * 6.28, d = 1.5 + Math.random() * 3; im.mesh.setColorAt(i, cc.set(['#fbf4e6', '#c98a4a', '#fbf4e6', '#8a5a36'][k])); const hx = f.x + Math.cos(a) * d, hz = f.z + Math.sin(a) * d; out.hens.push({ cx: f.x, cz: f.z, x: hx, z: hz, yaw: a, tx: hx, tz: hz, t: Math.random() * 3, peck: 0, run: 0 }); } });
      if (im.mesh.instanceColor) im.mesh.instanceColor.needsUpdate = true;
      scene.add(im.mesh, im.line); out.henIM = im.mesh;
    }
    // A ring of colour bursting out from a banner when it changes hands.
    out.pulses = [];
    out.pulse = (i, team) => {
      const f = map.flags[i]; if (!f) return;
      const m = new THREE.Mesh(new THREE.RingGeometry(0.86, 1, 48), new THREE.MeshBasicMaterial({ color: team >= 0 ? TEAMS[team].main : '#efe3c3', transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide, fog: true }));
      m.rotation.x = -Math.PI / 2; m.position.set(f.x, f.y + 0.12, f.z); scene.add(m);
      out.pulses.push({ m, t: 0, r: f.r });
    };
  }
  const LM = new THREE.Matrix4(), LQ = new THREE.Quaternion(), LV = new THREE.Vector3(), LS = new THREE.Vector3(), LE = new THREE.Euler();
  const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
  const HM = new THREE.Matrix4(), HV = new THREE.Vector3(), HQ = new THREE.Quaternion(), HE = new THREE.Euler(), HS = new THREE.Vector3(1, 1, 1);
  const riverLife = (dt, t) => {
    const c = r.camera.position, flow = map.water.flow || -1;
    // Leaves: ride the current near you; any that drift too far start again upstream.
    out.leaves.forEach((l, i) => {
      const lx = l.x - c.x;
      if (!l.live || Math.abs(lx) > 55) {
        l.live = true; l.x = c.x - flow * (20 + Math.random() * 35) * (Math.random() < 0.8 ? 1 : -0.5); l.v = (Math.random() - 0.5) * 2 * (R.halfW(l.x) - 0.5);
      }
      const depthK = Math.max(0, 1 - Math.abs(l.v) / Math.max(1, R.halfW(l.x)));
      l.x += flow * (0.5 + 1.1 * depthK) * dt; l.a += l.spin * dt;
      const z = R.zAt(l.x, l.v);
      // (Out of the water, or on the isle: gone.)
      if (groundHeight(l.x, z) > L - 0.25) { l.live = false; LM.makeScale(0, 0, 0); out.leafMesh.setMatrixAt(i, LM); return; }
      LM.compose(LV.set(l.x, L + 0.025 + Math.sin(t * 2 + i) * 0.01, z), LQ.setFromEuler(LE.set(0, l.a, 0)), LS.set(l.s, 1, l.s));
      out.leafMesh.setMatrixAt(i, LM);
    });
    out.leafMesh.instanceMatrix.needsUpdate = true;
    // Dragonflies: hover, then dart to a new spot over the shallows near you. Only by day, and not in the rain.
    const day = r.tod < 0.62 && r.weather !== 'drizzle';
    out.flies.forEach((f, i) => {
      if (!day) { if (f.live) { f.live = false; out.flyMesh.setMatrixAt(i, LM.makeScale(0, 0, 0)); } return; }
      const pick = () => { const x = c.x + (Math.random() - 0.5) * 36, sd = Math.random() < 0.5 ? -1 : 1, v = sd * (R.halfW(x) + (Math.random() - 0.3) * 2.2); f.tx = x; f.tz = R.zAt(x, v); f.ty = L + 0.4 + Math.random() * 0.9; };
      if (!f.live || Math.hypot(f.x - c.x, f.z - c.z) > 40) { pick(); f.x = f.tx; f.y = f.ty; f.z = f.tz; f.live = true; f.next = t + Math.random(); }
      if (t > f.next) { pick(); f.next = t + 0.5 + Math.random() * 1.8; }
      const k = Math.min(1, dt * 6);
      const dx = f.tx - f.x, dz = f.tz - f.z;
      if (Math.hypot(dx, dz) > 0.05) f.yaw = Math.atan2(dx, dz);
      f.x += dx * k; f.y += (f.ty - f.y) * k + Math.sin(t * 9 + i) * 0.004; f.z += dz * k;
      LM.compose(LV.set(f.x, f.y, f.z), LQ.setFromEuler(LE.set(0, f.yaw, Math.sin(t * 60 + i) * 0.15)), LS.set(1.4, 1, 1.4));
      out.flyMesh.setMatrixAt(i, LM);
    });
    out.flyMesh.instanceMatrix.needsUpdate = true;
    // A fish leaps: up out of the current in an arc, a plop and a ring where it went back in.
    {
      const F = out.fish;
      if (F.t < 0) {
        if ((F.next -= dt) <= 0) {
          F.next = 4 + Math.random() * 7;
          const edge = Math.abs(R.riverV(c.x, c.z)) - R.halfW(c.x);
          if (edge < 25) {
            const fw = r.camera.getWorldDirection(LV), x = c.x + fw.x * (8 + Math.random() * 14) + (Math.random() - 0.5) * 8;
            const v = (Math.random() - 0.5) * 1.6 * R.halfW(x), z = R.zAt(x, v);
            if (groundHeight(x, z) < L - 0.6) { F.t = 0; F.x = x; F.z = z; F.dir = flow * (0.8 + Math.random() * 0.5); play('plop', [x, L, z], 0.5, 1.25); }
          }
        }
      } else {
        F.t += dt;
        const u = F.t / 0.62;
        if (u >= 1) { F.t = -1; F.mesh.visible = false; play('plop', [F.x + F.dir * 1.1, L, F.z], 0.6, 0.9); r.fx.puff(F.x + F.dir * 1.1, L + 0.05, F.z, { size: 0.2, grow: 2.2, life: 0.5, vy: 0.2, drag: 3 }); }
        else {
          F.mesh.visible = true;
          F.mesh.position.set(F.x + F.dir * 1.1 * u, L - 0.1 + Math.sin(u * Math.PI) * 0.75, F.z);
          F.mesh.rotation.set(-Math.cos(u * Math.PI) * 1.1, F.dir > 0 ? Math.PI / 2 : -Math.PI / 2, 0, 'YXZ');
        }
      }
    }
    // The fish in the shallows.
    if (out.shoal) {
      const S = out.shoal, near = (x, z) => { let d = Math.hypot(x - c.x, z - c.z); for (const a of r.avatars.values()) if (a.group.visible) d = Math.min(d, Math.hypot(a.group.position.x - x, a.group.position.z - z)); return d; };
      const depth = (x, z) => L - groundHeight(x, z);
      S.fish.forEach((f, i) => {
        if (!f.live || Math.hypot(f.x - c.x, f.z - c.z) > 30) {
          f.live = false;
          for (let k = 0; k < 6; k++) {
            const x = c.x + (Math.random() - 0.5) * 36, sd = Math.random() < 0.5 ? -1 : 1, v = sd * (R.halfW(x) - 0.6 - Math.random() * 2.2), z = R.zAt(x, v), d = depth(x, z);
            if (d < 0.35 || d > 1.8 || Math.hypot(x - c.x, z - c.z) < 5) continue;
            Object.assign(f, { live: true, x, z, yaw: Math.random() * 6.28, dart: 0 }); break;
          }
          if (!f.live) { S.im.setMatrixAt(i, ZERO); return; }
        }
        if (f.dart <= 0 && near(f.x, f.z) < 3.2) { f.dart = 0.8; f.yaw += Math.PI * (0.6 + Math.random() * 0.8); }
        f.dart -= dt;
        const sp = f.dart > 0 ? 3.2 : 0.35 + 0.15 * Math.sin(t * 0.7 + f.ph);
        f.yaw += (f.dart > 0 ? 0 : Math.sin(t * 0.5 + f.ph * 2) * 0.6) * dt;
        let nx = f.x + Math.sin(f.yaw) * sp * dt, nz = f.z + Math.cos(f.yaw) * sp * dt;
        // (Keep to water of the right depth: turn back from the bank or the deep.)
        const d = depth(nx, nz);
        if (d < 0.3 || d > 2) { f.yaw += Math.PI * 0.7; nx = f.x; nz = f.z; }
        f.x = nx; f.z = nz;
        const wig = Math.sin(t * (f.dart > 0 ? 18 : 6) + f.ph) * 0.18;
        S.im.setMatrixAt(i, trs(f.x, L + 0.006, f.z, 0, f.yaw + Math.PI + wig, 0, f.s, 1, f.s)); // (the picture's head is at its far end)
      });
      S.im.instanceMatrix.needsUpdate = true;
    }
    // The heron.
    {
      const H = out.heron, cam = c;
      const shallow = (near) => {
        for (let k = 0; k < 30; k++) {
          const x = near.x + (Math.random() - 0.5) * 70, sd = Math.random() < 0.5 ? -1 : 1, v = sd * (R.halfW(x) + 0.35 + Math.random() * 0.45), z = R.zAt(x, v), g = groundHeight(x, z);
          if (g > L - 0.25 && g < L + 0.02 && Math.abs(x) < 95 && !map.bridges.some((b) => Math.abs(x - b.x) < 5 && z > b.z0 - 3 && z < b.z1 + 3) && Math.hypot(x - cam.x, z - cam.z) > 14) return { x, z, y: Math.max(g, L - 0.18) };
        }
        return null;
      };
      // Nearest creature (or you).
      let near = Math.hypot(H.x - cam.x, H.z - cam.z);
      for (const a of r.avatars.values()) if (a.group.visible) near = Math.min(near, Math.hypot(a.group.position.x - H.x, a.group.position.z - H.z));
      H.t += dt;
      if (H.state === 'none' || (H.state === 'stand' && Math.hypot(H.x - cam.x, H.z - cam.z) > 75)) {
        const s0 = day ? shallow(cam) : null;
        if (s0) { Object.assign(H, s0); H.state = 'stand'; H.t = 0; H.yaw = Math.random() * 6.28; H.gr.visible = true; } else H.gr.visible = false;
      } else if (H.state === 'stand') {
        // Pecking at the water now and then; off at a fright.
        if ((H.peckAt -= dt) <= 0) { H.peckAt = 2 + Math.random() * 5; H.peck = 0; }
        if (H.peck != null) { H.peck += dt; if (H.peck > 0.7) H.peck = null; }
        H.neck.rotation.x = H.peck != null ? Math.sin(Math.min(1, H.peck / 0.7) * Math.PI) * 1.3 : Math.sin(H.t * 0.8) * 0.05;
        if (near < 8 || !day) {
          const to = day ? shallow({ x: H.x + flow * (30 + Math.random() * 25), z: H.z }) : null;
          H.state = 'fly'; H.t = 0; H.from = { x: H.x, y: H.y, z: H.z }; H.to = to || { x: H.x + flow * 60, y: L + 8, z: H.z + 10 };
          H.yaw = Math.atan2(H.to.x - H.x, H.to.z - H.z);
          play('flutter', [H.x, H.y + 1, H.z], 0.8, 0.8); play('caw', [H.x, H.y + 1, H.z], 0.35, 0.55);
        }
        H.wings.forEach((w) => { w.rotation.z = 0; });
        H.legs.visible = true;
      } else if (H.state === 'fly') {
        const dist = Math.hypot(H.to.x - H.from.x, H.to.z - H.from.z), dur = Math.max(2, dist / 6), u = Math.min(1, H.t / dur);
        H.x = H.from.x + (H.to.x - H.from.x) * u; H.z = H.from.z + (H.to.z - H.from.z) * u;
        H.y = H.from.y + (H.to.y - H.from.y) * u + Math.sin(u * Math.PI) * 4.5;
        const flap = Math.sin(H.t * (u < 0.15 ? 16 : 9)) * (u > 0.85 ? 0.5 : 1);
        H.wings.forEach((w, i) => { w.rotation.z = (i ? -1 : 1) * flap * 0.9; });
        H.neck.rotation.x = 0.6; H.legs.visible = u < 0.1 || u > 0.9;
        if (u >= 1) { if (H.to.y > L + 2) { H.state = 'none'; H.gr.visible = false; } else { H.state = 'stand'; H.t = 0; } }
      }
      H.gr.position.set(H.x, H.y, H.z); H.gr.rotation.y = H.yaw;
      H.body.rotation.x = H.state === 'fly' ? -0.25 : 0;
    }
    // The ducks: the mother leads along the bank (in the river's own terms: along it, and across it), the rest follow.
    {
      const D = out.duck, ok = (x, v) => {
        const z = R.zAt(x, v);
        return groundHeight(x, z) < L - 0.12 && Math.abs(x) > 19 && Math.abs(x) < 92 && !map.bridges.some((b) => Math.abs(x - b.x) < b.w / 2 + 3.5) && !map.mills.some((m) => Math.abs(x - m.x) < 6 && Math.sign(m.z - R.zAt(m.x, 0)) === Math.sign(v));
      };
      const lead = out.ducks[0];
      if (D.state === 'none' || Math.hypot(lead.x - c.x, lead.z - c.z) > 80) {
        for (let k = 0; k < 20; k++) {
          const x = c.x + (Math.random() - 0.5) * 80, sd = Math.random() < 0.5 ? -1 : 1, v = sd * (R.halfW(x) - 1.4);
          if (!ok(x, v) || Math.hypot(x - c.x, R.zAt(x, v) - c.z) < 18) continue;
          Object.assign(D, { state: 'paddle', x, v, sd, dir: Math.random() < 0.5 ? -1 : 1, flee: 0 });
          out.ducks.forEach((d, i) => { d.x = x - D.dir * i * 0.55; d.z = R.zAt(d.x, v); d.yaw = D.dir > 0 ? Math.PI / 2 : -Math.PI / 2; d.g.visible = true; });
          break;
        }
      }
      if (D.state === 'paddle') {
        // Anyone near, or a splash: off across the stream, away from them, quacking.
        let near = Math.hypot(lead.x - c.x, lead.z - c.z), from = c;
        for (const a of r.avatars.values()) if (a.group.visible) { const d = Math.hypot(a.group.position.x - lead.x, a.group.position.z - lead.z); if (d < near) { near = d; from = a.group.position; } }
        if (near < 6.5 && D.flee <= 0) {
          D.flee = 3.5; D.dir = Math.sign(lead.x - from.x) || D.dir;
          play('quack', [lead.x, L, lead.z], 0.8); setTimeout(() => play('quack', [lead.x, L, lead.z], 0.6, 1.15), 260);
          out.ducks[0].wingT = 0;
        }
        D.flee -= dt;
        const fast = D.flee > 0, sp = fast ? 2.2 : 0.32;
        let nx = D.x + D.dir * sp * dt, want = fast ? -D.sd * (R.halfW(D.x) * 0.45) : D.sd * (R.halfW(D.x) - 1.4 + Math.sin(t * 0.13) * 0.5);
        if (!ok(nx + D.dir * 2, D.v)) { D.dir = -D.dir; nx = D.x; }
        D.v += (want - D.v) * Math.min(1, dt * (fast ? 0.9 : 0.3));
        if (!fast && D.flee < -20 && Math.random() < dt * 0.02) D.dir = -D.dir;
        D.x = nx; D.t += dt;
        // (Once calm again, the far bank is home now.)
        if (fast && D.flee < 0.1) D.sd = Math.sign(D.v) || D.sd;
        out.ducks.forEach((d, i) => {
          let tx, tz;
          if (i === 0) { tx = D.x; tz = R.zAt(D.x, D.v); }
          else { const a = out.ducks[i - 1]; tx = a.x - Math.sin(a.yaw) * 0.55 * (i > 1 ? 0.8 : 1); tz = a.z - Math.cos(a.yaw) * 0.55 * (i > 1 ? 0.8 : 1); }
          const dx = tx - d.x, dz = tz - d.z, dist = Math.hypot(dx, dz);
          if (i === 0 || dist > 0.05) {
            const k = i === 0 ? 1 : Math.min(1, dt * (fast ? 6 : 2.5));
            d.x += dx * k; d.z += dz * k;
            if (dist > 0.01) { const y = Math.atan2(dx, dz); let dy = y - d.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); d.yaw += dy * Math.min(1, dt * 5); }
          }
          d.sp = i === 0 ? sp : dist * (fast ? 6 : 2.5);
          // Bottoms up now and then, when calm.
          if (!fast && d.adult && (d.dabAt -= dt) <= 0) { d.dabAt = 5 + Math.random() * 9; d.dab = 0; }
          let tip = 0;
          if (d.dab != null) { d.dab += dt; tip = Math.sin(Math.min(1, d.dab / 1.6) * Math.PI); if (d.dab > 1.6) d.dab = null; }
          d.g.visible = Math.hypot(d.x - c.x, d.z - c.z) < 50;
          d.g.position.set(d.x, L - 0.03 + Math.sin(t * 2.2 + d.ph) * 0.012, d.z);
          d.g.rotation.y = d.yaw;
          d.bodyG.rotation.x = tip * 1.25 + (fast ? -0.12 : 0);
          d.bodyG.position.y = tip * 0.05;
          if (d.wk) { d.wk.material.opacity = Math.min(0.55, 0.12 + d.sp * 0.3); d.wk.scale.set(1 + d.sp * 0.25, 1 + d.sp * 0.4, 1); }
          if (i >= 2) { d.g.updateMatrix(); out.ducklings.setMatrixAt(i - 2, d.g.visible ? d.g.matrix : ZERO); }
          // The mother flaps, pattering over the water, as they flee.
          if (d.wings.length) { const f = fast && i === 0 ? Math.sin(t * 22) * 0.9 : 0; d.wings[0].rotation.z = f; d.wings[1].rotation.z = -f; }
        });
        out.ducklings.instanceMatrix.needsUpdate = true;
        if (fast && (D.splT = (D.splT || 0) - dt) <= 0) { D.splT = 0.09; r.fx.puff(lead.x, L + 0.05, lead.z, { size: 0.1, grow: 1.6, life: 0.35, vy: 0.6, drag: 3 }); }
      }
    }
    // The frogs.
    if (out.frogs) {
      for (const f of out.frogs) {
        f.t += dt;
        if (f.state === 'sit') {
          // (Too small to see from far off: not drawn at all.)
          f.m.visible = Math.abs(f.x - c.x) < 40 && Math.abs(f.z - c.z) < 40;
          if (!f.m.visible) continue;
          let near = Math.hypot(f.x - c.x, f.z - c.z);
          for (const a of r.avatars.values()) if (a.group.visible) near = Math.min(near, Math.hypot(a.group.position.x - f.x, a.group.position.z - f.z));
          // (A throat that puffs now and then.)
          f.m.scale.y = 1.6 * (1 + Math.max(0, Math.sin(f.t * 1.7 + f.ph * 2)) ** 8 * 0.18);
          if (near < 4.2) {
            // Toward the deeper water.
            const v = R.riverV(f.x, f.z), dir = -Math.sign(v) || 1;
            f.to = { x: f.x + (Math.random() - 0.5) * 0.6, z: R.zAt(f.x, v + dir * (0.9 + Math.random() * 0.5)) };
            f.yaw = Math.atan2(f.to.x - f.x, f.to.z - f.z); f.m.rotation.y = f.yaw;
            f.state = 'jump'; f.t = 0;
          }
        } else if (f.state === 'jump') {
          const u = Math.min(1, f.t / 0.42);
          f.m.position.set(f.x + (f.to.x - f.x) * u, L + 0.025 + Math.sin(u * Math.PI) * 0.45, f.z + (f.to.z - f.z) * u);
          f.m.rotation.x = -0.6 + u * 1.4; f.m.scale.set(1.6, 1.6, 1.6 * (1 + 0.6 * Math.sin(u * Math.PI)));
          if (u >= 1) {
            f.state = 'gone'; f.back = 20 + Math.random() * 25; f.m.visible = false;
            r.fx.puff(f.to.x, L + 0.06, f.to.z, { size: 0.12, grow: 2, life: 0.4, vy: 0.7, drag: 3 });
            play('plop', [f.to.x, L, f.to.z], 0.55, 0.85 + Math.random() * 0.3);
          }
        } else if ((f.back -= dt) <= 0 && Math.hypot(f.x - c.x, f.z - c.z) > 12) {
          f.state = 'sit'; f.m.visible = true; f.m.position.set(f.x, L + 0.025, f.z); f.m.rotation.x = 0; f.m.scale.setScalar(1.6);
        }
      }
      out.frogs.forEach((f, i) => { f.m.updateMatrix(); out.frogIM.setMatrixAt(i, f.m.visible ? f.m.matrix : ZERO); });
      out.frogIM.instanceMatrix.needsUpdate = true;
      // Toward evening (or in the rain) they sing from the shallows.
      if ((r.tod > 0.6 || r.weather === 'drizzle') && (out.croakT = (out.croakT ?? 3) - dt) <= 0) {
        out.croakT = 1.2 + Math.random() * 4;
        const edge = Math.abs(R.riverV(c.x, c.z)) - R.halfW(c.x);
        if (edge < 25) {
          const x = c.x + (Math.random() - 0.5) * 40, sd = Math.random() < 0.5 ? -1 : 1, z = R.zAt(x, sd * (R.halfW(x) + 0.3));
          play('croak', [x, L + 0.1, z], 0.5 + Math.random() * 0.3, 0.85 + Math.random() * 0.35);
        }
      }
    }
    // The hens.
    if (out.hens) {
      out.hens.forEach((h, i) => {
        if (Math.abs(h.cx - c.x) > 45 || Math.abs(h.cz - c.z) > 45) { out.henIM.setMatrixAt(i, ZERO); return; }
        h.t -= dt;
        let nearD = Math.hypot(h.x - c.x, h.z - c.z), from = c;
        for (const a of r.avatars.values()) if (a.group.visible) { const d = Math.hypot(a.group.position.x - h.x, a.group.position.z - h.z); if (d < nearD) { nearD = d; from = a.group.position; } }
        if (nearD < 2.6 && h.run <= 0) {
          // Away from them, fast, with a hop or two.
          const a = Math.atan2(h.x - from.x, h.z - from.z) + (Math.random() - 0.5) * 0.8;
          h.tx = h.x + Math.sin(a) * 3.5; h.tz = h.z + Math.cos(a) * 3.5; h.run = 0.9;
          if (Math.random() < 0.6) play('cluck', [h.x, groundHeight(h.x, h.z) + 0.4, h.z], 0.6, 1.1 + Math.random() * 0.3);
        } else if (h.t <= 0 && h.run <= 0) {
          // Wander a step or two, or stop to peck.
          h.t = 1 + Math.random() * 3;
          if (Math.random() < 0.55) { const a = Math.random() * 6.28, d = 1 + Math.random() * 4.5; h.tx = h.cx + Math.cos(a) * d; h.tz = h.cz + Math.sin(a) * d; } else { h.tx = h.x; h.tz = h.z; h.peck = 1.2; }
        }
        h.run -= dt; h.peck -= dt;
        // (Back toward the yard if it has strayed.)
        if (Math.hypot(h.tx - h.cx, h.tz - h.cz) > 7) { h.tx = h.cx + (h.tx - h.cx) * 0.5; h.tz = h.cz + (h.tz - h.cz) * 0.5; }
        const dx = h.tx - h.x, dz = h.tz - h.z, d = Math.hypot(dx, dz), sp = h.run > 0 ? 4 : 0.7;
        if (d > 0.05) { const st = Math.min(d, sp * dt); h.x += (dx / d) * st; h.z += (dz / d) * st; let dy = Math.atan2(dx, dz) - h.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); h.yaw += dy * Math.min(1, dt * 10); }
        const moving = d > 0.05, hop = h.run > 0 ? Math.abs(Math.sin(t * 16 + i)) * 0.12 : moving ? Math.abs(Math.sin(t * 12 + i)) * 0.03 : 0;
        const pk = h.peck > 0 ? Math.max(0, Math.sin(t * 9 + i)) * 0.6 : 0;
        // (Turned first, then tipped forward about its own side-to-side line: Euler order YXZ.)
        HM.compose(HV.set(h.x, groundHeight(h.x, h.z) + hop, h.z), HQ.setFromEuler(HE.set(pk, h.yaw, 0, 'YXZ')), HS);
        out.henIM.setMatrixAt(i, HM);
      });
      out.henIM.instanceMatrix.needsUpdate = true;
    }
    // The bats: is anyone in a cave that's been quiet a while? Then out they come, past them.
    if ((out.batT = (out.batT || 0) - dt) <= 0) {
      out.batT = 0.25;
      for (const cave of map.caves) {
        let who = null;
        const inside = (x, y, z) => Math.abs(x - cave.x) < 14 && Math.abs(z - cave.z) < 10 && out.caveAt(x, z, y) > 0.6;
        if (inside(c.x, c.y, c.z)) who = c;
        for (const a of r.avatars.values()) if (!who && a.group.visible && inside(a.group.position.x, a.group.position.y + 1, a.group.position.z)) who = a.group.position;
        if (!who) { cave.quiet += 0.25; continue; }
        if (cave.quiet > 40 && cave.mouths.length && !out.bats.some((b) => b.curve)) {
          // Out through the mouth nearest to them, from roosts all over the roof.
          let m = cave.mouths[0];
          for (const q of cave.mouths) if (Math.hypot(q.x - who.x, q.z - who.z) < Math.hypot(m.x - who.x, m.z - who.z)) m = q;
          const roofY = cave.floor + 3.35, V = (x, y, z) => new THREE.Vector3(x, y, z);
          out.bats.forEach((b, i) => {
            const side = (Math.random() - 0.5) * 2;
            b.curve = new THREE.CatmullRomCurve3([
              V(cave.x + (Math.random() - 0.5) * 8, roofY - 0.15, cave.z + (Math.random() - 0.5) * 4),
              V((cave.x + m.x) / 2 + (Math.random() - 0.5) * 2, roofY - 0.5 - Math.random() * 0.8, (cave.z + m.z) / 2 + (Math.random() - 0.5) * 2),
              V(m.x - m.dx * 0.8 + m.dz * side * 0.7, roofY - 0.7 - Math.random() * 0.7, m.z - m.dz * 0.8 + m.dx * side * 0.7),
              V(m.x + m.dx * 6 + m.dz * side * 4, roofY + 1.5 + Math.random() * 2, m.z + m.dz * 6 + m.dx * side * 4),
              V(m.x + m.dx * 26 + m.dz * side * 22, roofY + 14 + Math.random() * 8, m.z + m.dz * 26 + m.dx * side * 22),
            ]);
            b.t = -i * 0.05 - Math.random() * 0.4; b.dur = 4 + Math.random() * 1.5;
          });
          play('flutter', [m.x, roofY - 1, m.z], 0.9, 1.5); play('squeak', [m.x, roofY - 1, m.z], 0.7);
          setTimeout(() => { play('flutter', [m.x + m.dx * 4, roofY, m.z + m.dz * 4], 0.7, 1.7); play('squeak', [m.x + m.dx * 3, roofY, m.z + m.dz * 3], 0.5, 1.1); }, 600);
        }
        cave.quiet = 0;
      }
    }
    for (const b of out.bats) {
      if (!b.curve) continue;
      b.t += dt;
      const u = b.t / b.dur;
      if (u < 0) continue;
      if (u >= 1) { b.curve = null; b.g.visible = false; continue; }
      // (A moment to drop off the roof, then flat out.)
      const e = u < 0.1 ? 5 * u * u : u - 0.05;
      const p = b.curve.getPointAt(Math.min(1, e)), ahead = b.curve.getPointAt(Math.min(1, e + 0.02));
      b.g.visible = true;
      b.g.position.set(p.x + Math.sin(b.t * 9 + b.ph) * 0.12, p.y + Math.sin(b.t * 13 + b.ph) * 0.1, p.z + Math.cos(b.t * 8 + b.ph) * 0.12);
      b.g.lookAt(ahead.x, ahead.y, ahead.z);
      const f = Math.sin(b.t * 34 + b.ph) * 1.0;
      b.wl.rotation.z = f; b.wr.rotation.z = -f;
    }
    // A wooden bridge creaks underfoot now and then.
    if ((out.creakT = (out.creakT || 2) - dt) <= 0) {
      out.creakT = 2.5 + Math.random() * 4;
      for (const b of map.bridges) if (b.kind === 'wood' && Math.abs(c.x - b.x) < b.w / 2 && c.z > b.z0 && c.z < b.z1 && c.y < b.top + 2.2) play('creak', [c.x, b.top, c.z], 0.35, 0.8 + Math.random() * 0.3);
    }
    // Mist: thicker toward evening and in the mist.
    const want = Math.max(0, (r.tod - 0.45) * 0.9) + (r.weather === 'mist' ? 0.35 : 0);
    out.mistK += (want - out.mistK) * Math.min(1, dt);
    out.mistMat.opacity = Math.min(0.55, out.mistK);
    for (const m of out.mist) {
      if (out.mistK < 0.02) { m.sp.visible = false; continue; }
      if (!m.live || Math.abs(m.x - c.x) > 60) { m.live = true; m.x = c.x - flow * (Math.random() * 100 - 40); m.v = (Math.random() - 0.5) * 2 * R.halfW(m.x); }
      m.x += flow * 0.35 * dt;
      m.sp.position.set(m.x, L + 0.5, R.zAt(m.x, m.v)); m.sp.visible = true;
    }
    // Banner pulses.
    out.pulses = out.pulses.filter((p) => {
      p.t += dt;
      const k = p.t / 1.1;
      if (k >= 1) { scene.remove(p.m); p.m.geometry.dispose(); p.m.material.dispose(); return false; }
      const rr = p.r * (0.3 + 1.5 * (1 - (1 - k) * (1 - k)));
      p.m.scale.set(rr, rr, 1); p.m.material.opacity = 0.85 * (1 - k);
      return true;
    });
  };

  // ---------------- every frame ----------------
  out.lanterns = r.torches.slice();
  out.update = (dt, t, gust) => {
    out.t = t;
    riverLife(Math.min(dt, 0.1), t);
    // Lanterns far off aren't worth drawing (they're deep in the rock anyway).
    if ((out.lanT = (out.lanT || 0) - dt) <= 0) { out.lanT = 0.3; const c = r.camera.position; for (const g of out.lanterns) g.visible = Math.hypot(g.position.x - c.x, g.position.z - c.z) < 60 && (!!g.userData.always || r.tod > 0.4); } // (and the torches only at dusk, as the renderer has it)
    // The river heard from wherever you stand (looked at a few times a second).
    if ((out.riverT = (out.riverT || 0) - dt) <= 0) {
      out.riverT = 0.25;
      const c = r.camera.position, edge = Math.abs(R.riverV(c.x, c.z)) - R.halfW(c.x);
      setRiver(Math.max(0, 1 - Math.max(0, edge) / 26) * (c.y > L - 0.5 ? 1 : 0.3));
    }
    out.water.material.uniforms.uTime.value = t;
    // A storm over the valley when it rains: now and then the sky flashes white, twice, and the thunder follows.
    if (r.weather === 'drizzle') {
      if ((out.boltT = (out.boltT ?? 12 + Math.random() * 15) - dt) <= 0) {
        out.boltT = 22 + Math.random() * 25;
        const c = r.camera.position, under = out.caveAt(c.x, c.z, c.y), k = (1 - under * 0.8) * (0.7 + Math.random() * 0.3);
        let el = document.getElementById('pw-flash');
        if (!el) { el = document.createElement('div'); el.id = 'pw-flash'; el.style.cssText = 'position:fixed;inset:0;pointer-events:none;background:#eef0ff;opacity:0;mix-blend-mode:screen'; r.renderer.domElement.after(el); }
        el.animate([{ opacity: 0 }, { opacity: 0.55 * k, offset: 0.06 }, { opacity: 0.08 * k, offset: 0.22 }, { opacity: 0.4 * k, offset: 0.34 }, { opacity: 0 }], { duration: 650, easing: 'ease-out' });
        // (Near or far: sometimes a crack right overhead, mostly a roll from down the valley.)
        const close = Math.random() < 0.3;
        setTimeout(() => { if (r.weather === 'drizzle') play('thunder', null, (close ? 0.9 : 0.55) * (1 - under * 0.4), close ? 1.2 : 0.9); }, close ? 350 : 1200 + Math.random() * 2000);
      }
    }
    // The moored boats rock on the current.
    for (const B of out.boats || []) { B.gr.position.y = B.y + Math.sin(t * 1.3 + B.ph) * 0.025; B.gr.rotation.set(Math.sin(t * 1.1 + B.ph) * 0.04, B.yaw + Math.sin(t * 0.4 + B.ph) * 0.04, Math.sin(t * 0.9 + B.ph * 2) * 0.025, 'YXZ'); }
    // Steam off the camp pots.
    for (const q of out.pots || []) if ((q[3] = (q[3] ?? 0) - dt) <= 0) { q[3] = 0.35 + Math.random() * 0.3; const c = r.camera.position; if (Math.hypot(c.x - q[0], c.z - q[2]) < 40) r.fx.puff(q[0] + (Math.random() - 0.5) * 0.15, q[1], q[2] + (Math.random() - 0.5) * 0.15, { vy: 0.5, vx: 0.15, vz: 0, size: 0.12, grow: 2.2, life: 1.6, drag: 0.5 }); }
    // The white water over the weirs: churning, spray, and its rush when you're near.
    if (out.weirFoam) {
      out.weirFoam[0].offset.set(t * 0.05, -t * 0.55); out.weirFoam[1].offset.set(-t * 0.03 + 0.37, -t * 0.32 + 0.5);
      const c = r.camera.position;
      for (const W of out.weirs) {
        const d = Math.hypot(c.x - W.x, c.z - W.z);
        if (d > 45) continue;
        if ((W.sprayT = (W.sprayT ?? 0) - dt) <= 0) {
          W.sprayT = 0.08 + Math.random() * 0.1;
          const v = (Math.random() - 0.5) * 2 * W.hw, x = W.x + (map.water.flow || -1) * 0.5;
          r.fx.puff(x, L + 0.12, R.zAt(x, v), { vy: 0.5 + Math.random() * 0.6, vx: (map.water.flow || -1) * 0.8, vz: 0, size: 0.25, grow: 1.6, life: 0.8, drag: 2 });
        }
        if (d < 26 && (W.rushT = (W.rushT ?? 0) - dt) <= 0) { W.rushT = 0.35 + Math.random() * 0.3; play('splash', [W.x, L, W.z + (Math.random() - 0.5) * W.hw], 0.12 + 0.18 * (1 - d / 26), 0.6 + Math.random() * 0.3); }
      }
    }
    for (const w of out.wheels) {
      w.grp.rotation.z -= dt * 0.55;
      if (w.gear) { w.gear.rotation.z = w.grp.rotation.z; w.runner.rotation.y += dt * 1.4; }
      // Water thrown off the paddles.
      const c = r.camera.position, d = Math.hypot(c.x - w.m.x, c.z - w.m.z);
      if (d < 45 && (w.splashT -= dt) <= 0) {
        w.splashT = 0.12 + Math.random() * 0.2;
        const a = -Math.PI / 2 + (Math.random() - 0.3) * 0.9;
        r.fx.puff(w.m.x + Math.cos(a) * w.m.r, L + 0.15, w.m.z + (Math.random() - 0.5) * 0.6, { vy: 0.8 + Math.random(), vx: -0.6, vz: 0, size: 0.22, grow: 1.3, life: 0.7, drag: 2 });
      }
      // Each paddle slapping into the water, heard close by.
      if (d < 22 && (w.slapT = (w.slapT ?? 0) - dt) <= 0) { w.slapT = 0.45 + Math.random() * 0.25; play('plop', [w.m.x, L, w.m.z], 0.32, 0.7 + Math.random() * 0.25); if (Math.random() < 0.3) play('creak', [w.m.x, w.m.y, w.m.z], 0.2, 0.7 + Math.random() * 0.2); }
    }
    for (const F of out.flags) for (const b of F.banners) if (b.visible) b.userData.wave(t * (1 + 0.7 * gust), 1 + gust * 1.2);
    for (const b of out.homeBanners || []) b.userData.wave(t * 0.8 * (1 + 0.7 * gust), 1 + gust * 1.4);
    for (const s of out.shafts) s.material.opacity = 0.3 + Math.sin(t * 0.4) * 0.05;
    // The dust in the beams drifts down and round, and starts again at the top (only near you).
    for (const d of out.dust || []) {
      const u = d.userData, c = r.camera.position;
      if (Math.hypot(c.x - u.sx, c.z - u.sz) > 30) continue;
      const p = d.geometry.getAttribute('position');
      u.seed.forEach(([a0, rr, ph], i) => {
        let y = p.getY(i) - dt * 0.12;
        if (y < u.floor + 0.1) y = u.floor + u.h - 0.2;
        const a = a0 + t * 0.15 + ph;
        p.setXYZ(i, u.sx + Math.cos(a) * rr * (0.85 + 0.15 * Math.sin(t + ph)), y, u.sz + Math.sin(a) * rr);
      });
      p.needsUpdate = true;
    }
    if (out.glowMat) out.glowMat.opacity = 0.42 + Math.sin(t * 1.3) * 0.1;
    if (out.candleFx) { const sc = r.renderer.domElement.height * 0.5; out.candleFx.forEach((m, i) => { const u = m.material.uniforms; u.uT.value = t; u.uScale.value = sc; if (i) u.uK.value = 0.25 + 0.45 * Math.min(1, r.tod * 1.4); }); }
    if (out.worms) { const u = out.worms.material.uniforms; u.uT.value = t; u.uScale.value = r.renderer.domElement.height * 0.5; }
    for (const F of out.flags) {
      if (F.k > 0 && !F.cont) F.ring.rotation.z += dt * 0.25;
      F.arc.material.opacity = F.cont ? 0.4 + 0.35 * Math.abs(Math.sin(t * 7)) : 0.7;
      // The wash fades in (or out) as a side takes (or loses) it.
      const wk = F.own >= 0 ? 1 : 0;
      F.washK += (wk - F.washK) * Math.min(1, dt * 2);
      F.wash.visible = F.washK > 0.01;
      if (F.wash.visible) { if (F.own >= 0) F.wash.material.color.set(TEAMS[F.own].main); F.wash.material.opacity = 0.16 * F.washK * (F.cont ? 0.6 + 0.4 * Math.abs(Math.sin(t * 5)) : 1); }
      // The banner glides to where it's meant to be on the pole.
      const want = F.wantY ?? F.y;
      F.y += (want - F.y) * Math.min(1, dt * 4);
      for (const b of F.banners) b.position.y = F.y;
    }
  };
  // Conquest at a glance from the server: [tickets, tickets, then per banner holder, pull -100..100, in dispute, pulling side].
  out.setFlags = (v) => {
    if (!v) return;
    out.flags.forEach((F, i) => {
      const own = v[2 + i * 4], c = v[3 + i * 4] / 100, cont = !!v[4 + i * 4];
      F.own = own; F.c = c; F.cont = cont;
      // Which banner shows: nobody's while it's at the middle, else the side it's pulled toward.
      const shown = Math.abs(c) < 0.04 && own < 0 ? -1 : c > 0 ? 1 : 0;
      if (shown !== F.shown) { F.shown = shown; F.banners.forEach((b, j) => { b.visible = j - 1 === shown; }); }
      const top = F.tall - 0.1, low = F.f.cave ? 1.6 : 2.6;
      F.wantY = shown === -1 ? low + (top - low) * 0.55 : low + (top - low) * Math.abs(c);
      const k = Math.round(Math.abs(c) * 120) / 120;
      if (k !== F.k || shown !== F.arcSide) {
        F.k = k; F.arcSide = shown;
        F.arc.geometry.dispose();
        F.arc.geometry = k > 0.005 && shown >= 0 ? new THREE.RingGeometry(F.f.r * 0.8, F.f.r * 0.94, 72, 1, Math.PI / 2, Math.PI * 2 * k) : new THREE.BufferGeometry();
        if (shown >= 0) F.arc.material.color.set(TEAMS[shown].main);
      }
    });
  };
  // Dusk dims the water and brings the sky's colour into it.
  out.timeOfDay = (k, wx) => {
    const u = out.water.material.uniforms;
    u.uSun.value.copy(r.sunDir).normalize();
    u.uGlint.value.set('#fff4d6').lerp(new THREE.Color('#ffc07a'), k).multiplyScalar(wx === 'fair' ? 1 : wx === 'mist' ? 0.35 : 0.1);
    u.uLight.value.set('#ffffff').lerp(new THREE.Color('#c9a39a'), k);
    u.uSky.value.set('#cfe0e0').lerp(new THREE.Color('#f0b48a'), k);
    if (wx === 'drizzle') { u.uLight.value.multiplyScalar(0.86); u.uSky.value.lerp(new THREE.Color('#a9b1b5'), 0.6); }
    shared.caveTint.value.setRGB(0.3, 0.29, 0.42).lerp(new THREE.Color(0.24, 0.22, 0.36), k);
  };
  // How far in under a cave's roof a spot is (0 out in the open .. 1 deep inside).
  out.caveAt = (x, z, y) => {
    if (y > shared.caveRoof.value + 0.3) return 0;
    const S = out.caveS, px = Math.floor(((x + out.caveW / 2) / out.caveW) * S), pz = Math.floor(((z + out.caveW / 2) / out.caveW) * S);
    if (px < 0 || pz < 0 || px >= S || pz >= S) return 0;
    return out.caveData[(pz * S + px) * 4] / 255;
  };
  return out;
}

// A banner for a flag pole: nobody's (cream, the letter in ink) or a side's (its colour, emblem and letter).
function flagBanner(team, letter, w, h) {
  const T = team < 0 ? NEUTRAL : TEAMS[team];
  const c = document.createElement('canvas'); c.width = 128; c.height = 192;
  const x = c.getContext('2d');
  const pen = new Pen(x, 31 + team * 7 + letter.charCodeAt(0));
  const pts = [[6, 6], [122, 6], [122, 150], [96, 186], [64, 160], [32, 186], [6, 150]];
  pen.paint(pen.jit(pts, 1), T.main, { ink: 3.5 });
  pen.line([[10, 20], [118, 20]], 4, T.trim);
  if (team >= 0) emblem(pen, 64, 128, 15, T);
  x.font = '900 70px Georgia, "Times New Roman", serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.lineJoin = 'round'; x.lineWidth = 7; x.strokeStyle = INK; x.strokeText(letter, 64, team >= 0 ? 72 : 88);
  x.fillStyle = team >= 0 ? T.trim : '#f6ecd4'; x.fillText(letter, 64, team >= 0 ? 72 : 88);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const geo = new THREE.PlaneGeometry(w, h, 6, 4); geo.translate(w / 2, -h / 2, 0);
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, side: THREE.FrontSide, alphaTest: 0.5, fog: true }));
  // The back, with the picture turned round so the letter reads the right way from behind too.
  const back = tex.clone(); back.wrapS = THREE.RepeatWrapping; back.repeat.x = -1; back.offset.x = 1; back.needsUpdate = true;
  mesh.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: back, side: THREE.BackSide, alphaTest: 0.5, fog: true })));
  const base = geo.getAttribute('position').array.slice();
  mesh.userData.wave = (t, amp = 1) => {
    const p = geo.getAttribute('position');
    for (let i = 0; i < p.count; i++) { const bx = base[i * 3], by = base[i * 3 + 1]; p.setZ(i, Math.sin(t * 3 + bx * 3 + by * 0.8) * 0.12 * amp * (bx / w) + Math.sin(t * 5.3 + bx * 5 - by) * 0.03 * (amp - 1) * (bx / w)); }
    p.needsUpdate = true;
  };
  return mesh;
}

let ringTex = null;
function ringTexture() {
  if (ringTex) return ringTex;
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const pen = new Pen(c.getContext('2d'), 3);
  for (let i = 0; i < 48; i++) {
    const a0 = (i / 48) * Math.PI * 2, a1 = a0 + 0.08;
    pen.line([[256 + Math.cos(a0) * 236, 256 + Math.sin(a0) * 236], [256 + Math.cos((a0 + a1) / 2) * 238, 256 + Math.sin((a0 + a1) / 2) * 238], [256 + Math.cos(a1) * 236, 256 + Math.sin(a1) * 236]], 7, '#3a2a1e');
  }
  ringTex = new THREE.CanvasTexture(c); ringTex.colorSpace = THREE.SRGBColorSpace;
  return ringTex;
}

let shaftTex = null;
function shaftTexture() {
  if (shaftTex) return shaftTex;
  const c = document.createElement('canvas'); c.width = 64; c.height = 128;
  const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 0, 128);
  g.addColorStop(0, 'rgba(255,245,210,0.0)'); g.addColorStop(0.15, 'rgba(255,245,210,0.55)'); g.addColorStop(0.85, 'rgba(255,240,200,0.35)'); g.addColorStop(1, 'rgba(255,240,200,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 128);
  // Streaks of brighter dust down the beam.
  for (let i = 0; i < 9; i++) { x.fillStyle = `rgba(255,250,230,${0.08 + (i % 3) * 0.05})`; x.fillRect(4 + i * 7, 0, 2 + (i % 2), 128); }
  shaftTex = new THREE.CanvasTexture(c); shaftTex.colorSpace = THREE.SRGBColorSpace;
  return shaftTex;
}
