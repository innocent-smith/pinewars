// Paper standees: every creature drawn by code in ink and watercolour, front, side and back,
// then die-cut like a board-game piece. Drawn once at load into a texture atlas.
import { Pen, dieCut } from './paint2d.js';
import { INK, LOOKS, TEAMS, MAT, darken, lighten, mixHex } from './palette.js';

export const CELL_W = 320, CELL_H = 420;
export const VIEWS = ['front', 'side', 'back'];

// Key body positions for a species, in canvas pixels (feet at the bottom centre).
function rigFor(L) {
  const s = L.scale * 1.25, wd = L.wide;
  const cx = CELL_W / 2, gy = CELL_H - 12;
  const footH = 9 * s, legLen = 40 * s;
  const hipY = gy - footH - legLen;
  const bodyH = 86 * s;
  const top = hipY - bodyH * 0.86, bot = hipY + bodyH * 0.14;
  const sh = 30 * s * wd, hw = 38 * s * wd;
  const hrx = 46 * s * L.headW, hry = 40 * s;
  const hy = L.ears === 'none' ? top - hry * 0.18 : top - hry * 0.5;
  return { s, wd, cx, gy, footH, legLen, hipY, bodyH, top, bot, sh, hw, hrx, hry, hy, legX: 17 * s * wd, sideW: hw * 0.74 };
}

// ---------- shared parts ----------

function plume(pen, x0, y0, x1, y1, bend, w, n = 14) {
  // Centre line is a quadratic curve; width swells in the middle and narrows to a soft point.
  const mx = (x0 + x1) / 2 + bend[0], my = (y0 + y1) / 2 + bend[1];
  const P = (t) => [(1 - t) * (1 - t) * x0 + 2 * (1 - t) * t * mx + t * t * x1, (1 - t) * (1 - t) * y0 + 2 * (1 - t) * t * my + t * t * y1];
  const left = [], right = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, p = P(t), q = P(Math.min(1, t + 0.01)), r = P(Math.max(0, t - 0.01));
    const dx = q[0] - r[0], dy = q[1] - r[1], L = Math.hypot(dx, dy) || 1;
    const nx = -dy / L, ny = dx / L;
    const ww = w * (0.35 + 0.65 * Math.sin(Math.PI * Math.min(1, t * 1.15))) * (t > 0.92 ? (1 - t) / 0.08 : 1);
    const fluff = i % 2 ? 1.08 : 0.94;
    left.push([p[0] + nx * ww * fluff, p[1] + ny * ww * fluff]);
    right.push([p[0] - nx * ww / fluff, p[1] - ny * ww / fluff]);
  }
  return pen.jit([...left, ...right.reverse()], 0.8);
}

function tail(pen, L, R, view) {
  const { s, cx, hipY, gy, sideW } = R;
  const t = L.tail;
  if (t === 'puff') {
    if (view === 'front') return;
    const x = view === 'side' ? cx - sideW - 4 * s : cx;
    pen.paint(pen.ell(x, hipY - 14 * s, 13 * s, 12 * s, 0, 12, 0.12), L.light, { ink: 2.4 });
    return;
  }
  if (t === 'tiny') {
    if (view === 'front') return;
    const x = view === 'side' ? cx - sideW : cx;
    pen.line([[x, hipY - 6 * s], [x - (view === 'side' ? 14 : 4) * s, hipY + 10 * s], [x - (view === 'side' ? 22 : -6) * s, hipY + 16 * s]], 4 * s, L.inner);
    return;
  }
  if (t === 'stub') {
    if (view === 'front') return;
    const x = view === 'side' ? cx - sideW + 4 * s : cx;
    const tip = view === 'side' ? [x - 24 * s, hipY - 4 * s] : [x + 2 * s, hipY + 12 * s];
    pen.paint(plume(pen, x, hipY - 16 * s, tip[0], tip[1], [0, -4 * s], 10 * s, 8), L.fur, { ink: 2.6 });
    return;
  }
  // Bushy tails: wolf and fox.
  const big = t === 'fox' ? 1.25 : 1;
  let pts;
  if (view === 'front') pts = plume(pen, cx + 14 * s, hipY - 4 * s, cx + 78 * s * big, hipY + 6 * s, [8 * s, -36 * s], 15 * s * big);
  else if (view === 'side') pts = plume(pen, cx - sideW + 8 * s, hipY - 22 * s, cx - sideW - 78 * s * big, hipY + 12 * s, [-6 * s, -24 * s * big], 17 * s * big);
  else pts = plume(pen, cx, hipY - 26 * s, cx + 18 * s, gy - 18 * s, [26 * s, 0], 19 * s * big);
  const path = pen.paint(pts, L.fur, { hatch: 0.35 });
  // Tip: white for the fox, dark for the wolf.
  const ctx = pen.ctx;
  ctx.save(); ctx.clip(path);
  const tip = pts[Math.floor(pts.length / 2)];
  pen.paint(pen.ell(tip[0], tip[1], 26 * s * big, 22 * s * big), t === 'fox' ? L.light : L.dark, { ink: 0, edge: 3 });
  ctx.restore();
  pen.inkStroke(path, 3);
}

function legs(pen, L, R, view) {
  const { s, cx, hipY, gy, footH, legX, sideW } = R;
  if (view === 'side') {
    for (const [dx, col] of [[-8 * s, darken(L.dark, 0.2)], [6 * s, L.dark]]) {
      pen.paint(pen.limb(cx + dx, hipY - 6 * s, cx + dx + 2 * s, gy - footH, 13 * s, 11 * s), col, { hatch: 0.3 });
      pen.paint(pen.ell(cx + dx + 10 * s, gy - footH * 0.6, 17 * s, 8 * s), darken(col, 0.15), { ink: 2.6 });
    }
    return;
  }
  for (const sg of [-1, 1]) {
    pen.paint(pen.limb(cx + sg * legX, hipY - 6 * s, cx + sg * (legX + 2 * s), gy - footH, 13 * s, 11 * s), L.dark, { hatch: 0.3 });
    pen.paint(pen.ell(cx + sg * (legX + 4 * s), gy - footH * 0.6, 16 * s, 8 * s), darken(L.dark, 0.15), { ink: 2.6 });
  }
}

function torso(pen, L, R, T, view) {
  const { s, cx, top, bot, hipY, sh, hw, sideW } = R;
  let body;
  if (view === 'side') {
    body = pen.jit([[cx - sideW * 0.8, top + 4 * s], [cx + sideW * 0.5, top], [cx + sideW, top + 30 * s], [cx + sideW * 1.05, bot - 18 * s],
      [cx + sideW * 0.7, bot], [cx - sideW * 0.8, bot], [cx - sideW * 1.1, bot - 20 * s], [cx - sideW * 1.05, top + 30 * s]]);
  } else {
    body = pen.jit([[cx - sh, top + 2 * s], [cx, top - 6 * s], [cx + sh, top + 2 * s], [cx + hw * 1.04, top + 36 * s], [cx + hw * 1.1, bot - 16 * s],
      [cx + hw * 0.76, bot], [cx, bot + 4 * s], [cx - hw * 0.76, bot], [cx - hw * 1.1, bot - 16 * s], [cx - hw * 1.04, top + 36 * s]]);
  }
  pen.paint(body, L.fur, { hatch: 0.35 });
  if (view === 'front') pen.paint(pen.ell(cx, top + 16 * s, 16 * s, 18 * s), L.id === 'mole' ? L.light : L.light, { ink: 2.2 });

  // The tabard in team colours, with a zig-zag hem.
  const hemY = bot + 14 * s;
  let tab;
  if (view === 'side') {
    tab = [[cx - sideW * 0.55, top + 8 * s], [cx + sideW * 0.55, top + 6 * s], [cx + sideW * 1.02, top + 40 * s], [cx + sideW * 1.1, hemY - 6 * s]];
    for (let i = 0; i <= 6; i++) tab.push([cx + sideW * 1.1 - (i / 6) * sideW * 2.2, hemY + (i % 2 ? 7 * s : -2 * s)]);
    tab.push([cx - sideW * 1.1, top + 40 * s]);
  } else {
    const neck = view === 'front' ? top + 30 * s : top + 6 * s;
    tab = [[cx - sh * 0.75, top + 6 * s], [cx, neck], [cx + sh * 0.75, top + 6 * s], [cx + hw * 1.02, top + 40 * s], [cx + hw * 1.08, hemY - 8 * s]];
    for (let i = 0; i <= 8; i++) tab.push([cx + hw * 1.08 - (i / 8) * hw * 2.16, hemY + (i % 2 ? 8 * s : -2 * s)]);
    tab.push([cx - hw * 1.02, top + 40 * s]);
  }
  pen.paint(pen.jit(tab, 0.9), T.main, { hatch: 0.4 });
  // Trim line just inside the hem.
  const ctx = pen.ctx;
  ctx.save(); ctx.strokeStyle = T.trim; ctx.lineWidth = 3 * s; ctx.setLineDash([6 * s, 4 * s]);
  ctx.beginPath();
  const w = view === 'side' ? sideW * 1.02 : hw * 1.0;
  ctx.moveTo(cx - w, hemY - 8 * s); ctx.lineTo(cx + w, hemY - 8 * s); ctx.stroke(); ctx.restore();
  // Belt.
  const by = hipY - 12 * s, bw = view === 'side' ? sideW * 1.08 : hw * 1.06;
  pen.paint(pen.jit([[cx - bw, by - 5 * s], [cx + bw, by - 6 * s], [cx + bw, by + 5 * s], [cx - bw, by + 6 * s]], 0.8), MAT.leather, { ink: 2.4, edge: 2 });
  if (view !== 'back') {
    const bx = view === 'side' ? cx + sideW * 0.7 : cx;
    pen.paint(pen.jit([[bx - 7 * s, by - 7 * s], [bx + 7 * s, by - 7 * s], [bx + 7 * s, by + 7 * s], [bx - 7 * s, by + 7 * s]], 0.6), MAT.brass, { ink: 2.2, edge: 2 });
  }
  if (view === 'front') emblem(pen, cx, top + 56 * s, 13 * s, T);
  if (view === 'back') emblem(pen, cx, top + 46 * s, 20 * s, T);
}

export function emblem(pen, x, y, r, T) {
  if (T.emblem === 'leaf') {
    // Oak leaf: lobed outline and a midrib.
    const pts = [];
    for (let i = 0; i < 22; i++) {
      const t = (i / 22) * Math.PI * 2;
      const lobe = 1 + 0.16 * Math.cos(t * 5);
      pts.push([x + Math.cos(t) * r * 0.62 * lobe, y + Math.sin(t) * r * lobe]);
    }
    pen.paint(pen.jit(pts, 0.5), T.trim, { ink: 2, edge: 2 });
    pen.line([[x, y - r * 0.9], [x + 1, y], [x, y + r * 1.35]], 1.8);
  } else {
    // Bluebell: a bell with a scalloped mouth hanging from a curved stem.
    pen.line([[x - r * 0.9, y - r * 1.1], [x - r * 0.1, y - r * 1.3], [x + r * 0.2, y - r * 0.6]], 2);
    const pts = [[x - r * 0.5, y - r * 0.5], [x + r * 0.5, y - r * 0.6], [x + r * 0.75, y + r * 0.6], [x + r * 0.95, y + r * 0.95],
      [x + r * 0.45, y + r * 0.75], [x, y + r * 1.0], [x - r * 0.45, y + r * 0.75], [x - r * 0.95, y + r * 0.95], [x - r * 0.75, y + r * 0.6]];
    pen.paint(pen.jit(pts, 0.5), T.trim, { ink: 2, edge: 2 });
  }
}

// ---------- heads ----------

function eye(pen, x, y, s, sg, small = false) {
  const rx = (small ? 3.2 : 6.5) * s, ry = (small ? 3.2 : 8) * s;
  pen.paint(pen.ell(x, y, rx, ry, 0, 12, 0.05), '#1c1410', { wash: false, ink: 1.4 });
  pen.dot(x - rx * 0.3, y - ry * 0.35, (small ? 1 : 2.1) * s, '#fffaf0');
  if (!small) pen.line([[x - sg * 8 * s, y - 9 * s], [x + sg * 7 * s, y - 15 * s]], 3.6 * s * 0.8);
}

function headFront(pen, L, R) {
  const { s, cx, hy, hrx, hry } = R;
  const ctx = pen.ctx;
  // Ears sit behind the head.
  for (const sg of [-1, 1]) earFront(pen, L, R, sg);
  // Head with cheek fluff for the canines.
  const n = 26, pts = [];
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2;
    let k = 1 + pen.rand(-0.025, 0.025);
    const cheek = (t > 0.12 * Math.PI && t < 0.38 * Math.PI) || (t > 0.62 * Math.PI && t < 0.88 * Math.PI);
    if (cheek && (L.id === 'wolf' || L.id === 'fox')) k *= i % 2 ? 1.12 : 0.97;
    pts.push([cx + Math.cos(t) * hrx * k, hy + Math.sin(t) * hry * k * (t > 0 && t < Math.PI ? 1.02 : 1)]);
  }
  const base = L.id === 'badger' ? L.light : L.fur;
  const head = pen.paint(pts, base, { hatch: 0.25 });

  ctx.save(); ctx.clip(head);
  if (L.id === 'badger') {
    for (const sg of [-1, 1]) {
      const st = pen.jit([[cx + sg * 0.16 * hrx, hy - hry * 1.05], [cx + sg * 0.6 * hrx, hy - hry * 0.95], [cx + sg * 0.6 * hrx, hy + 0.05 * hry],
        [cx + sg * 0.34 * hrx, hy + 0.42 * hry], [cx + sg * 0.17 * hrx, hy + 0.12 * hry]], 1);
      pen.paint(st, L.dark, { ink: 0, edge: 3 });
    }
  } else if (L.id === 'fox') {
    pen.paint(pen.ell(cx, hy + hry * 0.62, hrx * 0.86, hry * 0.5), L.light, { ink: 0, edge: 3 });
  } else if (L.id === 'wolf') {
    pen.paint(pen.ell(cx, hy - hry * 0.75, hrx * 0.55, hry * 0.45), L.dark, { ink: 0, edge: 3 });
    pen.paint(pen.ell(cx, hy + hry * 0.6, hrx * 0.7, hry * 0.42), L.light, { ink: 0, edge: 3 });
  } else if (L.id === 'mole') {
    pen.paint(pen.ell(cx, hy - hry * 0.2, hrx * 0.9, hry * 0.6), lighten(L.fur, 0.08), { ink: 0, edge: 3 });
  }
  ctx.restore();
  pen.inkStroke(head, 3);

  const sm = L.id === 'mole';
  for (const sg of [-1, 1]) eye(pen, cx + sg * hrx * (sm ? 0.28 : 0.36), hy - hry * (sm ? 0.05 : 0.02), s, sg, sm);
  // Muzzle, nose and mouth.
  const my = hy + hry * 0.4;
  if (!sm) pen.paint(pen.ell(cx, my, hrx * 0.34, hry * 0.3), L.id === 'badger' ? L.light : lighten(L.light, 0.1), { ink: 2.2, edge: 3 });
  const ny = hy + hry * (sm ? 0.32 : 0.22);
  if (sm) {
    pen.paint(pen.ell(cx, ny, 15 * s, 11 * s), L.nose, { ink: 2.4, edge: 3 });
    pen.dot(cx - 4 * s, ny + 1 * s, 2 * s, darken(L.nose, 0.4)); pen.dot(cx + 4 * s, ny + 1 * s, 2 * s, darken(L.nose, 0.4));
  } else {
    const nw = (L.id === 'hare' ? 5 : 9) * s;
    pen.paint(pen.jit([[cx - nw, ny - 3 * s], [cx + nw, ny - 3 * s], [cx, ny + nw * 0.9]], 0.5), L.nose, { ink: 2, edge: 2 });
    pen.dot(cx - nw * 0.35, ny - 1 * s, 1.6 * s, '#fff6e6');
    const mo = ny + nw * 0.9;
    pen.line([[cx, mo], [cx, mo + 5 * s]], 2);
    pen.line([[cx - 8 * s, mo + 6 * s], [cx - 4 * s, mo + 9 * s], [cx, mo + 5 * s], [cx + 4 * s, mo + 9 * s], [cx + 8 * s, mo + 6 * s]], 2);
  }
  if (L.id === 'hare' || sm) {
    for (const sg of [-1, 1]) for (const k of [-1, 0, 1]) {
      pen.line([[cx + sg * 14 * s, ny + 4 * s + k * 3 * s], [cx + sg * 34 * s, ny + k * 7 * s]], 1.2);
    }
  }
  if (sm) goggles(pen, R, 'front');
}

function earFront(pen, L, R, sg) {
  const { s, cx, hy, hrx, hry } = R;
  if (L.ears === 'none') return;
  if (L.ears === 'long') {
    const bx = cx + sg * hrx * 0.34, by = hy - hry * 0.7;
    const tx = bx + sg * 26 * s, ty = by - L.earLen * s;
    const ear = pen.limb(bx, by, tx, ty, L.earW * 0.45 * s, L.earW * 0.55 * s);
    pen.paint(ear, L.fur, { hatch: 0.3 });
    pen.paint(pen.limb(bx + sg * 2 * s, by - 10 * s, tx, ty + 10 * s, L.earW * 0.18 * s, L.earW * 0.28 * s), L.inner, { ink: 1.4, edge: 2 });
    pen.paint(pen.ell(tx, ty - 4 * s, L.earW * 0.5 * s, 11 * s), L.dark, { ink: 2 });
    return;
  }
  if (L.ears === 'round') {
    const ex = cx + sg * hrx * 0.78, ey = hy - hry * 0.62;
    pen.paint(pen.ell(ex, ey, L.earW * s * 0.6, L.earLen * s * 0.7), L.dark, { ink: 2.4 });
    pen.paint(pen.ell(ex, ey - 2 * s, L.earW * s * 0.4, L.earLen * s * 0.4), L.light, { ink: 1.4, edge: 2 });
    return;
  }
  // Pointed ears.
  const bx = cx + sg * hrx * 0.5, by = hy - hry * 0.55;
  const tip = [bx + sg * 18 * s, by - L.earLen * s];
  const ear = pen.jit([[bx - sg * L.earW * 0.6 * s, by + 4 * s], [tip[0], tip[1]], [bx + sg * L.earW * 0.75 * s, by + 10 * s]], 1);
  pen.paint(ear, L.id === 'fox' ? L.fur : L.fur, { hatch: 0.3 });
  const inner = pen.jit([[bx - sg * L.earW * 0.25 * s, by + 2 * s], [tip[0] - sg * 2 * s, tip[1] + 12 * s], [bx + sg * L.earW * 0.45 * s, by + 6 * s]], 0.6);
  pen.paint(inner, L.inner, { ink: 1.4, edge: 2 });
}

function goggles(pen, R, view) {
  const { s, cx, hy, hrx, hry } = R;
  if (view === 'front') {
    pen.line([[cx - hrx * 0.95, hy - hry * 0.45], [cx, hy - hry * 0.62], [cx + hrx * 0.95, hy - hry * 0.45]], 4 * s, MAT.leather);
    for (const sg of [-1, 1]) {
      pen.paint(pen.ell(cx + sg * 17 * s, hy - hry * 0.55, 13 * s, 11 * s), MAT.brass, { ink: 2.4, edge: 3 });
      pen.paint(pen.ell(cx + sg * 17 * s, hy - hry * 0.55, 8 * s, 6.5 * s), '#8fb7c2', { ink: 1.6, edge: 2 });
      pen.dot(cx + sg * 17 * s - 3 * s, hy - hry * 0.55 - 2 * s, 2 * s, '#f6fbff');
    }
  } else if (view === 'side') {
    const hx = cx + 6 * s;
    pen.line([[hx - hrx * 0.7, hy - hry * 0.2], [hx + hrx * 0.2, hy - hry * 0.62]], 4 * s, MAT.leather);
    pen.paint(pen.ell(hx + hrx * 0.3, hy - hry * 0.62, 8 * s, 11 * s, 0.3), MAT.brass, { ink: 2.4, edge: 3 });
    pen.paint(pen.ell(hx + hrx * 0.33, hy - hry * 0.62, 4 * s, 7 * s, 0.3), '#8fb7c2', { ink: 1.4, edge: 2 });
  } else {
    pen.line([[cx - hrx * 0.98, hy - hry * 0.3], [cx, hy - hry * 0.5], [cx + hrx * 0.98, hy - hry * 0.3]], 5 * s, MAT.leather);
  }
}

function headSide(pen, L, R) {
  const { s, cx, hy, hrx, hry } = R;
  const hx = cx + 6 * s, sm = L.id === 'mole';
  const sn = L.snout * s;
  // Ear(s) behind the skull.
  if (L.ears === 'long') {
    for (const [dx, col] of [[-10 * s, darken(L.fur, 0.15)], [0, L.fur]]) {
      const bx = hx - hrx * 0.15 + dx, by = hy - hry * 0.7;
      const tx = bx - 40 * s, ty = by - L.earLen * s * 0.95;
      pen.paint(pen.limb(bx, by, tx, ty, L.earW * 0.45 * s, L.earW * 0.6 * s), col, { hatch: 0.3 });
      if (dx === 0) pen.paint(pen.limb(bx - 4 * s, by - 12 * s, tx + 4 * s, ty + 10 * s, L.earW * 0.16 * s, L.earW * 0.26 * s), L.inner, { ink: 1.4, edge: 2 });
      pen.paint(pen.ell(tx, ty - 2 * s, L.earW * 0.55 * s, 11 * s, -0.4), L.dark, { ink: 2 });
    }
  } else if (L.ears === 'point') {
    const bx = hx - hrx * 0.2, by = hy - hry * 0.6;
    pen.paint(pen.jit([[bx - 18 * s, by + 8 * s], [bx - 10 * s, by - L.earLen * s], [bx + 14 * s, by + 4 * s]], 1), L.fur, { hatch: 0.3 });
    pen.paint(pen.jit([[bx - 9 * s, by + 4 * s], [bx - 8 * s, by - L.earLen * s + 14 * s], [bx + 6 * s, by + 2 * s]], 0.6), L.inner, { ink: 1.4, edge: 2 });
  } else if (L.ears === 'round') {
    pen.paint(pen.ell(hx - hrx * 0.45, hy - hry * 0.66, L.earW * 0.6 * s, L.earLen * 0.7 * s), L.dark, { ink: 2.4 });
  }
  // Snout first, then the skull overlaps its root like a cheek.
  const snout = pen.jit([[hx + hrx * 0.3, hy - hry * 0.42], [hx + hrx * 0.55 + sn * 0.6, hy - hry * 0.1], [hx + hrx * 0.62 + sn, hy + hry * 0.12],
    [hx + hrx * 0.6 + sn, hy + hry * 0.36], [hx + hrx * 0.4 + sn * 0.5, hy + hry * 0.52], [hx + hrx * 0.1, hy + hry * 0.62]], 0.8);
  const snoutCol = L.id === 'badger' ? L.light : L.fur;
  const sp = pen.paint(snout, snoutCol, { hatch: 0.2 });
  const ctx = pen.ctx;
  ctx.save(); ctx.clip(sp);
  pen.paint(pen.ell(hx + hrx * 0.5 + sn * 0.5, hy + hry * 0.5, sn * 0.75 + 10 * s, hry * 0.24), L.id === 'mole' ? lighten(L.fur, 0.1) : L.light, { ink: 0, edge: 3 });
  ctx.restore(); pen.inkStroke(sp, 3);

  const skull = pen.ell(hx, hy, hrx * 0.78, hry, 0, 22, 0.025);
  const head = pen.paint(skull, L.id === 'badger' ? L.light : L.fur, { hatch: 0.3 });
  ctx.save(); ctx.clip(head);
  if (L.id === 'badger') {
    pen.paint(pen.jit([[hx - hrx, hy - hry * 0.6], [hx + hrx * 0.2, hy - hry * 0.55], [hx + hrx * 0.9, hy + hry * 0.05], [hx + hrx * 0.5, hy + hry * 0.25], [hx - hrx, hy - hry * 0.05]], 1), L.dark, { ink: 0, edge: 3 });
  } else if (L.id === 'fox' || L.id === 'wolf') {
    pen.paint(pen.ell(hx + hrx * 0.25, hy + hry * 0.75, hrx * 0.7, hry * 0.45), L.light, { ink: 0, edge: 3 });
  }
  ctx.restore(); pen.inkStroke(head, 3);
  if (L.id === 'badger') pen.paint(pen.ell(hx + hrx * 0.62 + sn * 0.92, hy + hry * 0.18, 7 * s, 6 * s), L.nose, { ink: 1.6 });

  // Nose at the tip of the snout.
  const nx = hx + hrx * 0.62 + sn, ny = hy + hry * 0.16;
  if (sm) pen.paint(pen.ell(nx - 2 * s, ny + 4 * s, 12 * s, 10 * s), L.nose, { ink: 2.2, edge: 3 });
  else if (L.id !== 'badger') pen.paint(pen.ell(nx - 2 * s, ny, (L.id === 'hare' ? 4 : 7) * s, (L.id === 'hare' ? 4 : 6) * s), L.nose, { ink: 1.8 });
  pen.line([[hx + hrx * 0.45, hy + hry * 0.5], [hx + hrx * 0.4 + sn * 0.75, hy + hry * 0.42]], 2);
  if (L.id === 'hare' || sm) for (const k of [-1, 0, 1]) pen.line([[nx - 10 * s, ny + 6 * s + k * 3 * s], [nx + 10 * s, ny + 2 * s + k * 8 * s]], 1.1);
  eye(pen, hx + hrx * (sm ? 0.38 : 0.32), hy - hry * (sm ? 0.0 : 0.1), s, 1, sm);
  if (sm) goggles(pen, R, 'side');
}

function headBack(pen, L, R) {
  const { s, cx, hy, hrx, hry } = R;
  const head = pen.paint(pen.ell(cx, hy, hrx, hry, 0, 24, 0.025), L.id === 'badger' ? L.dark : L.fur, { hatch: 0.35 });
  const ctx = pen.ctx;
  ctx.save(); ctx.clip(head);
  if (L.id === 'badger') pen.paint(pen.ell(cx, hy - hry * 0.3, hrx * 0.22, hry * 1.1), L.light, { ink: 0, edge: 3 });
  else if (L.id === 'wolf') pen.paint(pen.ell(cx, hy - hry * 0.4, hrx * 0.6, hry * 0.7), L.dark, { ink: 0, edge: 3 });
  ctx.restore(); pen.inkStroke(head, 3);
  // Ears in front of the head from behind.
  for (const sg of [-1, 1]) {
    if (L.ears === 'long') {
      const bx = cx + sg * hrx * 0.34, by = hy - hry * 0.7, tx = bx + sg * 26 * s, ty = by - L.earLen * s;
      pen.paint(pen.limb(bx, by, tx, ty, L.earW * 0.45 * s, L.earW * 0.55 * s), L.fur, { hatch: 0.35 });
      pen.paint(pen.ell(tx, ty - 4 * s, L.earW * 0.5 * s, 11 * s), L.dark, { ink: 2 });
    } else if (L.ears === 'point') {
      const bx = cx + sg * hrx * 0.5, by = hy - hry * 0.55, tip = [bx + sg * 18 * s, by - L.earLen * s];
      pen.paint(pen.jit([[bx - sg * L.earW * 0.6 * s, by + 4 * s], tip, [bx + sg * L.earW * 0.75 * s, by + 10 * s]], 1), L.id === 'fox' ? L.dark : L.fur, { hatch: 0.4 });
    } else if (L.ears === 'round') {
      pen.paint(pen.ell(cx + sg * hrx * 0.78, hy - hry * 0.62, L.earW * s * 0.6, L.earLen * s * 0.7), L.dark, { ink: 2.4 });
    }
  }
  if (L.id === 'mole') goggles(pen, R, 'back');
}

// ---------- weapons ----------

function sword(pen, hx, hy, tx, ty, s) {
  const dx = tx - hx, dy = ty - hy, L = Math.hypot(dx, dy), ux = dx / L, uy = dy / L, px = -uy, py = ux;
  const g = 14 * s; // guard sits a little past the hand
  const gx = hx + ux * g, gy = hy + uy * g, w = 7 * s;
  const blade = [[gx + px * w, gy + py * w], [tx - ux * 16 * s + px * w * 0.8, ty - uy * 16 * s + py * w * 0.8], [tx, ty], [tx - ux * 16 * s - px * w * 0.8, ty - uy * 16 * s - py * w * 0.8], [gx - px * w, gy - py * w]];
  pen.paint(pen.jit(blade, 0.5), MAT.steel, { ink: 2.6, edge: 3, detail: (ctx) => { ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = 2 * s; ctx.beginPath(); ctx.moveTo(gx + px * 2 * s, gy + py * 2 * s); ctx.lineTo(tx - ux * 20 * s + px * 2 * s, ty - uy * 20 * s + py * 2 * s); ctx.stroke(); } });
  pen.line([[gx + ux * 4 * s, gy + uy * 4 * s], [tx - ux * 22 * s, ty - uy * 22 * s]], 1.4);
  pen.paint(pen.limb(gx - px * 17 * s, gy - py * 17 * s, gx + px * 17 * s, gy + py * 17 * s, 4 * s, 4 * s), MAT.brass, { ink: 2.4, edge: 2 });
  pen.paint(pen.limb(hx - ux * 12 * s, hy - uy * 12 * s, gx, gy, 4 * s, 4 * s), MAT.leather, { ink: 2.2, edge: 2 });
  pen.paint(pen.ell(hx - ux * 15 * s, hy - uy * 15 * s, 6 * s, 6 * s), MAT.brass, { ink: 2.2, edge: 2 });
}

function roundShield(pen, x, y, r, T, sx = 1, back = false) {
  const outer = pen.paint(pen.ell(x, y, r * sx, r, 0, 26, 0.02), back ? MAT.wood : '#8a8f94', { ink: 3, hatch: 0.3 });
  if (back) {
    const ctx = pen.ctx; ctx.save(); ctx.clip(outer);
    for (let i = -2; i <= 2; i++) pen.line([[x + i * r * 0.36 * sx, y - r], [x + i * r * 0.36 * sx, y + r]], 1.6);
    ctx.restore();
    pen.paint(pen.jit([[x - r * 0.6 * sx, y - 5], [x + r * 0.6 * sx, y - 7], [x + r * 0.6 * sx, y + 5], [x - r * 0.6 * sx, y + 7]], 0.6), MAT.leather, { ink: 2 });
    return;
  }
  pen.paint(pen.ell(x, y, r * 0.84 * sx, r * 0.84, 0, 24, 0.02), T.main, { ink: 2, hatch: 0.35 });
  if (sx > 0.5) {
    pen.paint(pen.ell(x, y, r * 0.3 * sx, r * 0.3), '#9aa1a6', { ink: 2.2 });
    pen.dot(x - r * 0.1 * sx, y - r * 0.1, r * 0.08, '#f4f6f6');
    // Painted stripe band in the trim colour.
    pen.line([[x - r * 0.8 * sx, y + r * 0.5], [x - r * 0.35 * sx, y + r * 0.55], [x + r * 0.35 * sx, y + r * 0.55], [x + r * 0.8 * sx, y + r * 0.5]], 3, T.trim);
  }
}

function maul(pen, x0, y0, x1, y1, s) {
  const dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy), ux = dx / L, uy = dy / L, px = -uy, py = ux;
  pen.paint(pen.limb(x0, y0, x1, y1, 5 * s, 5.5 * s), MAT.wood, { ink: 2.6, edge: 2 });
  const hw = 26 * s, hl = 19 * s;
  const head = [[x1 + px * hw - ux * hl, y1 + py * hw - uy * hl], [x1 + px * hw + ux * hl, y1 + py * hw + uy * hl], [x1 - px * hw + ux * hl, y1 - py * hw + uy * hl], [x1 - px * hw - ux * hl, y1 - py * hw - uy * hl]];
  pen.paint(pen.jit(head, 1.2), MAT.woodDark, { ink: 3, hatch: 0.4 });
  for (const k of [-0.62, 0.62]) {
    const bx = x1 + px * hw * k, by = y1 + py * hw * k;
    pen.paint(pen.jit([[bx - ux * hl * 1.05 + px * 4 * s, by - uy * hl * 1.05 + py * 4 * s], [bx + ux * hl * 1.05 + px * 4 * s, by + uy * hl * 1.05 + py * 4 * s], [bx + ux * hl * 1.05 - px * 4 * s, by + uy * hl * 1.05 - py * 4 * s], [bx - ux * hl * 1.05 - px * 4 * s, by - uy * hl * 1.05 - py * 4 * s]], 0.5), MAT.steelDark, { ink: 2, edge: 2 });
  }
}

function knife(pen, hx, hy, tx, ty, s) {
  const dx = tx - hx, dy = ty - hy, L = Math.hypot(dx, dy), ux = dx / L, uy = dy / L, px = -uy, py = ux;
  const gx = hx + ux * 9 * s, gy = hy + uy * 9 * s;
  pen.paint(pen.jit([[gx + px * 5 * s, gy + py * 5 * s], [tx - ux * 8 * s + px * 4 * s, ty - uy * 8 * s + py * 4 * s], [tx, ty], [gx - px * 3 * s, gy - py * 3 * s]], 0.4), MAT.steel, { ink: 2.2, edge: 2 });
  pen.paint(pen.limb(gx - px * 9 * s, gy - py * 9 * s, gx + px * 9 * s, gy + py * 9 * s, 3 * s, 3 * s), MAT.brass, { ink: 2, edge: 2 });
  pen.paint(pen.limb(hx - ux * 9 * s, hy - uy * 9 * s, gx, gy, 3.5 * s, 3.5 * s), MAT.leather, { ink: 2, edge: 2 });
}

function bow(pen, x, y, h, s, dir = 1, thin = false) {
  // Curved stave bulging in direction `dir`, with a straight string.
  const pts = [];
  for (let i = 0; i <= 12; i++) {
    const t = i / 12, yy = y - h / 2 + t * h;
    const bulge = Math.sin(Math.PI * t) * (thin ? 10 : 26) * s * dir;
    pts.push([x + bulge, yy]);
  }
  const left = pts.map(([px, py]) => [px - 3.5 * s, py]), right = pts.map(([px, py]) => [px + 3.5 * s, py]).reverse();
  pen.line([[x, y - h / 2 + 4 * s], [x, y + h / 2 - 4 * s]], 1.3, '#efe2c2');
  pen.paint(pen.jit([...left, ...right], 0.4), MAT.wood, { ink: 2.4, edge: 2 });
  pen.paint(pen.limb(x + Math.sin(Math.PI * 0.5) * (thin ? 10 : 26) * s * dir, y - 12 * s, x + (thin ? 10 : 26) * s * dir, y + 12 * s, 5 * s, 5 * s), MAT.leather, { ink: 2 });
}

function quiver(pen, x0, y0, x1, y1, s, T) {
  // Fletchings poke out of the open end at (x1,y1).
  for (const k of [-1, 0, 1]) {
    const fx = x1 + k * 7 * s, fy = y1 - 6 * s;
    pen.paint(pen.jit([[fx - 4 * s, fy + 8 * s], [fx - 5 * s, fy - 14 * s], [fx, fy - 18 * s], [fx + 5 * s, fy - 14 * s], [fx + 4 * s, fy + 8 * s]], 0.5), k === 0 ? T.trim : '#e8e0cc', { ink: 1.8, edge: 2 });
  }
  pen.paint(pen.limb(x0, y0, x1, y1, 11 * s, 13 * s), MAT.leather, { ink: 2.6, hatch: 0.35 });
  pen.line([[x1 - 12 * s, y1 + 10 * s], [x1 + 12 * s, y1 + 8 * s]], 2.4, MAT.brass);
}

function pick(pen, hx, hy, tx, ty, s) {
  const dx = tx - hx, dy = ty - hy, L = Math.hypot(dx, dy), ux = dx / L, uy = dy / L, px = -uy, py = ux;
  pen.paint(pen.limb(hx - ux * 22 * s, hy - uy * 22 * s, tx, ty, 4.5 * s, 5 * s), MAT.wood, { ink: 2.6, edge: 2 });
  const hw = 46 * s;
  const head = [];
  for (let i = 0; i <= 10; i++) {
    const t = i / 10, k = (t - 0.5) * 2, arc = (1 - k * k) * 14 * s;
    head.push([tx + px * hw * k + ux * arc, ty + py * hw * k + uy * arc]);
  }
  for (let i = 10; i >= 0; i--) {
    const t = i / 10, k = (t - 0.5) * 2, arc = (1 - k * k) * 14 * s, th = (1 - Math.abs(k)) * 9 * s + 1.5 * s;
    head.push([tx + px * hw * k + ux * (arc - th), ty + py * hw * k + uy * (arc - th)]);
  }
  pen.paint(pen.jit(head, 0.4), MAT.steelDark, { ink: 2.6, edge: 2 });
}

function keg(pen, x, y, w, h, s) {
  const k = pen.paint(pen.jit([[x - w * 0.42, y - h / 2], [x + w * 0.42, y - h / 2], [x + w / 2, y], [x + w * 0.42, y + h / 2], [x - w * 0.42, y + h / 2], [x - w / 2, y]], 1), MAT.wood, { ink: 2.8, hatch: 0.4 });
  for (const f of [-0.3, 0.3]) pen.line([[x - w * 0.47, y + f * h], [x, y + f * h + 2 * s], [x + w * 0.47, y + f * h]], 3.4 * s, MAT.steelDark);
  pen.line([[x + w * 0.1, y - h / 2], [x + w * 0.22, y - h / 2 - 12 * s], [x + w * 0.1, y - h / 2 - 22 * s]], 2.2, MAT.rope);
  pen.dot(x + w * 0.1, y - h / 2 - 24 * s, 4 * s, '#f3b13c');
  return k;
}

function hand(pen, L, x, y, s, big = false) {
  const col = L.id === 'mole' ? L.inner : L.dark;
  pen.paint(pen.ell(x, y, (big ? 13 : 9.5) * s, (big ? 11 : 9) * s), col, { ink: 2.4, edge: 2 });
  if (big) for (const k of [-1, 0, 1]) pen.line([[x + k * 6 * s, y + 6 * s], [x + k * 7 * s, y + 13 * s]], 2);
}

function arm(pen, L, T, x0, y0, x1, y1, s) {
  // Sleeve in team colour over the upper arm, fur below.
  pen.paint(pen.limb(x0, y0, x1, y1, 11 * s, 9 * s), L.fur, { hatch: 0.3 });
  const mx = x0 + (x1 - x0) * 0.5, my = y0 + (y1 - y0) * 0.5;
  pen.paint(pen.limb(x0, y0, mx, my, 12.5 * s, 11 * s), T.dark, { ink: 2.4, hatch: 0.3 });
}

// ---------- poses ----------

function poseFront(pen, L, T, R, layer) {
  const { s, cx, top, sh, hipY, hw } = R;
  const big = L.id === 'mole';
  switch (L.weapon) {
    case 'swordShield':
      if (layer === 'front') {
        const hx = cx - sh - 22 * s, hy = top + 64 * s;
        arm(pen, L, T, cx - sh, top + 12 * s, hx, hy, s);
        sword(pen, hx, hy, hx - 26 * s, top - 96 * s, s);
        hand(pen, L, hx, hy, s);
        arm(pen, L, T, cx + sh, top + 12 * s, cx + sh + 8 * s, top + 56 * s, s);
        roundShield(pen, cx + sh + 6 * s, top + 64 * s, 42 * s, T);
      }
      break;
    case 'maul':
      if (layer === 'front') {
        const h1 = [cx + sh * 0.6, top + 34 * s], h2 = [cx - sh * 0.55, top + 78 * s];
        arm(pen, L, T, cx + sh, top + 12 * s, h1[0], h1[1], s);
        arm(pen, L, T, cx - sh, top + 12 * s, h2[0], h2[1], s);
        maul(pen, cx - sh * 1.25, top + 108 * s, cx + sh * 1.45, top - 26 * s, s);
        hand(pen, L, h1[0], h1[1], s); hand(pen, L, h2[0], h2[1], s);
      }
      break;
    case 'knives':
      if (layer === 'front') for (const sg of [-1, 1]) {
        const hx = cx + sg * (sh + 18 * s), hy = top + 72 * s;
        arm(pen, L, T, cx + sg * sh, top + 12 * s, hx, hy, s);
        knife(pen, hx, hy, hx + sg * 20 * s, hy - 46 * s, s);
        hand(pen, L, hx, hy, s);
      }
      break;
    case 'bow':
      if (layer === 'behind') quiver(pen, cx + sh * 0.2, top + 70 * s, cx - sh - 4 * s, top - 22 * s, s, T);
      if (layer === 'front') {
        const bx = cx + sh + 24 * s, by = top + 40 * s;
        arm(pen, L, T, cx + sh, top + 12 * s, bx, by, s);
        bow(pen, bx, by, 140 * s, s, 1);
        hand(pen, L, bx + 26 * s, by, s);
        const hx = cx - sh - 10 * s, hy = top + 72 * s;
        arm(pen, L, T, cx - sh, top + 12 * s, hx, hy, s);
        hand(pen, L, hx, hy, s);
      }
      break;
    case 'pick':
      if (layer === 'behind') keg(pen, cx + sh * 0.75, top - 6 * s, 52 * s, 62 * s, s);
      if (layer === 'front') {
        const hx = cx - sh - 16 * s, hy = top + 54 * s;
        arm(pen, L, T, cx - sh, top + 12 * s, hx, hy, s);
        pick(pen, hx, hy, hx + 10 * s, top - 74 * s, s);
        hand(pen, L, hx, hy, s, big);
        const lx = cx + sh + 12 * s, ly = top + 70 * s;
        arm(pen, L, T, cx + sh, top + 12 * s, lx, ly, s);
        hand(pen, L, lx, ly, s, big);
      }
      break;
  }
}

function poseSide(pen, L, T, R, layer) {
  const { s, cx, top, sideW, hipY } = R;
  const big = L.id === 'mole';
  const fx = cx + sideW; // front edge of the body
  switch (L.weapon) {
    case 'swordShield':
      if (layer === 'behind') {
        // Far arm holds the shield; we see its rim side-on in front of the chest.
        roundShield(pen, fx + 16 * s, top + 58 * s, 44 * s, T, 0.34);
      } else {
        const hx = fx + 10 * s, hy = top + 54 * s;
        arm(pen, L, T, cx - 4 * s, top + 14 * s, hx, hy, s);
        sword(pen, hx, hy, hx + 62 * s, top - 70 * s, s);
        hand(pen, L, hx, hy, s);
      }
      break;
    case 'maul':
      if (layer === 'front') {
        const hx = fx - 2 * s, hy = top + 44 * s;
        maul(pen, hx + 14 * s, hy + 26 * s, cx - sideW - 46 * s, top - 34 * s, s);
        arm(pen, L, T, cx - 2 * s, top + 14 * s, hx, hy, s);
        hand(pen, L, hx, hy, s);
      }
      break;
    case 'knives':
      if (layer === 'behind') {
        const hx = cx - sideW - 12 * s, hy = top + 66 * s;
        knife(pen, hx, hy, hx - 30 * s, hy - 26 * s, s);
        hand(pen, L, hx, hy, s);
      } else {
        const hx = fx + 16 * s, hy = top + 58 * s;
        arm(pen, L, T, cx, top + 14 * s, hx, hy, s);
        knife(pen, hx, hy, hx + 44 * s, hy - 20 * s, s);
        hand(pen, L, hx, hy, s);
      }
      break;
    case 'bow':
      if (layer === 'behind') quiver(pen, cx - 4 * s, top + 74 * s, cx - sideW - 18 * s, top - 14 * s, s, T);
      else {
        const bx = fx + 40 * s, by = top + 44 * s;
        pen.line([[bx - 6 * s, by], [cx + 4 * s, by + 2 * s]], 2.2, MAT.woodDark);
        bow(pen, bx, by, 140 * s, s, 1, true);
        arm(pen, L, T, cx, top + 14 * s, bx + 4 * s, by, s);
        hand(pen, L, bx + 6 * s, by, s);
        hand(pen, L, cx + 8 * s, by + 4 * s, s);
      }
      break;
    case 'pick':
      if (layer === 'behind') keg(pen, cx - sideW - 12 * s, top + 34 * s, 50 * s, 62 * s, s);
      else {
        const hx = fx + 12 * s, hy = top + 56 * s;
        arm(pen, L, T, cx, top + 14 * s, hx, hy, s);
        pick(pen, hx, hy, hx + 28 * s, top - 64 * s, s);
        hand(pen, L, hx, hy, s, big);
      }
      break;
  }
}

function poseBack(pen, L, T, R, layer) {
  const { s, cx, top, sh, hipY } = R;
  const big = L.id === 'mole';
  switch (L.weapon) {
    case 'swordShield':
      if (layer === 'behind') {
        const hx = cx + sh + 22 * s, hy = top + 64 * s;
        sword(pen, hx, hy, hx + 26 * s, top - 96 * s, s);
      } else {
        arm(pen, L, T, cx + sh, top + 12 * s, cx + sh + 22 * s, top + 64 * s, s);
        hand(pen, L, cx + sh + 22 * s, top + 64 * s, s);
        arm(pen, L, T, cx - sh, top + 12 * s, cx - sh - 8 * s, top + 56 * s, s);
        roundShield(pen, cx - sh - 6 * s, top + 64 * s, 42 * s, T, 1, true);
      }
      break;
    case 'maul':
      if (layer === 'behind') maul(pen, cx + sh * 1.25, top + 108 * s, cx - sh * 1.45, top - 26 * s, s);
      else for (const sg of [-1, 1]) arm(pen, L, T, cx + sg * sh, top + 12 * s, cx + sg * sh * 0.8, top + 60 * s, s);
      break;
    case 'knives':
      if (layer === 'behind') for (const sg of [-1, 1]) { const hx = cx + sg * (sh + 18 * s), hy = top + 72 * s; knife(pen, hx, hy, hx + sg * 20 * s, hy - 46 * s, s); }
      else for (const sg of [-1, 1]) { const hx = cx + sg * (sh + 18 * s), hy = top + 72 * s; arm(pen, L, T, cx + sg * sh, top + 12 * s, hx, hy, s); hand(pen, L, hx, hy, s); }
      break;
    case 'bow':
      if (layer === 'behind') bow(pen, cx - sh - 24 * s, top + 40 * s, 140 * s, s, -1);
      else {
        arm(pen, L, T, cx - sh, top + 12 * s, cx - sh - 22 * s, top + 40 * s, s);
        arm(pen, L, T, cx + sh, top + 12 * s, cx + sh + 10 * s, top + 72 * s, s);
        hand(pen, L, cx + sh + 10 * s, top + 72 * s, s);
        quiver(pen, cx - sh * 0.2, top + 76 * s, cx + sh + 4 * s, top - 18 * s, s, T);
      }
      break;
    case 'pick':
      if (layer === 'behind') pick(pen, cx + sh + 16 * s, top + 54 * s, cx + sh + 6 * s, top - 74 * s, s);
      else {
        for (const sg of [-1, 1]) arm(pen, L, T, cx + sg * sh, top + 12 * s, cx + sg * (sh + 14 * s), top + 60 * s, s);
        hand(pen, L, cx + sh + 14 * s, top + 60 * s, s, big);
        keg(pen, cx, top + 44 * s, 70 * s, 80 * s, s);
      }
      break;
  }
}

// ---------- assembly ----------

export function drawCreature(speciesId, teamId, view, seed = 3) {
  const L = { id: speciesId, ...LOOKS[speciesId] };
  const T = TEAMS[teamId];
  const R = rigFor(L);
  const c = document.createElement('canvas'); c.width = CELL_W; c.height = CELL_H;
  const pen = new Pen(c.getContext('2d'), seed * 97 + view.length * 13 + teamId);
  if (view === 'front') {
    tail(pen, L, R, view);
    poseFront(pen, L, T, R, 'behind');
    legs(pen, L, R, view);
    torso(pen, L, R, T, view);
    poseFront(pen, L, T, R, 'front');
    headFront(pen, L, R);
  } else if (view === 'side') {
    poseSide(pen, L, T, R, 'behind');
    tail(pen, L, R, view);
    legs(pen, L, R, view);
    torso(pen, L, R, T, view);
    poseSide(pen, L, T, R, 'front');
    headSide(pen, L, R);
  } else {
    poseBack(pen, L, T, R, 'behind');
    legs(pen, L, R, view);
    torso(pen, L, R, T, view);
    headBack(pen, L, R);
    poseBack(pen, L, T, R, 'front');
    tail(pen, L, R, view);
  }
  return dieCut(c, 6, 2.5);
}

// One atlas per species and team: front | side | back, with a gutter so mipmaps do not bleed.
export const GUTTER = 8;
export function drawAtlas(speciesId, teamId) {
  const a = document.createElement('canvas');
  a.width = (CELL_W + GUTTER * 2) * 3; a.height = CELL_H + GUTTER * 2;
  const x = a.getContext('2d');
  VIEWS.forEach((v, i) => x.drawImage(drawCreature(speciesId, teamId, v), GUTTER + i * (CELL_W + GUTTER * 2), GUTTER));
  return a;
}

// ---------- first-person hands, drawn as if by the same illustrator ----------

export function drawViewmodel(speciesId, teamId) {
  const L = { id: speciesId, ...LOOKS[speciesId] };
  const T = TEAMS[teamId];
  const W = 640, H = 480;
  const make = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; return c; };
  const right = make(), left = make();
  const s = 2.6;
  const pr = new Pen(right.getContext('2d'), 41), pl = new Pen(left.getContext('2d'), 43);
  const fpArm = (pen, x0, y0, x1, y1) => {
    pen.paint(pen.limb(x0, y0, x1, y1, 34, 26), L.fur, { hatch: 0.35 });
    pen.paint(pen.limb(x0, y0, x0 + (x1 - x0) * 0.55, y0 + (y1 - y0) * 0.55, 40, 34), T.dark, { hatch: 0.4, ink: 4 });
    pen.line([[x0 + (x1 - x0) * 0.55 - 30, y0 + (y1 - y0) * 0.55 + 18], [x0 + (x1 - x0) * 0.55 + 30, y0 + (y1 - y0) * 0.55 - 10]], 5, T.trim);
  };
  const paw = (pen, x, y, r = 28) => {
    const col = L.id === 'mole' ? L.inner : L.dark;
    pen.paint(pen.ell(x, y, r, r * 0.9), col, { ink: 4, hatch: 0.3 });
    for (const k of [-1, 0, 1]) pen.line([[x - 10 + k * 12, y - r * 0.5], [x - 6 + k * 12, y + r * 0.2]], 2.4);
  };
  switch (L.weapon) {
    case 'swordShield':
      sword(pr, 470, 360, 330, 40, s);
      fpArm(pr, 640, 520, 470, 365); paw(pr, 470, 360);
      fpArm(pl, -20, 540, 150, 420);
      roundShield(pl, 170, 380, 150, T);
      break;
    case 'maul':
      maul(pr, 600, 560, 330, 130, s);
      fpArm(pr, 660, 520, 500, 400); paw(pr, 500, 400);
      fpArm(pl, -20, 560, 160, 470); paw(pl, 160, 470);
      break;
    case 'knives':
      knife(pr, 470, 380, 360, 210, s); fpArm(pr, 640, 540, 470, 385); paw(pr, 470, 380);
      knife(pl, 170, 380, 280, 210, s); fpArm(pl, 0, 540, 170, 385); paw(pl, 170, 380);
      break;
    case 'bow':
      bow(pl, 250, 250, 440, s, -1);
      fpArm(pl, -20, 540, 220, 260); paw(pl, 222, 255);
      pr.line([[150, 250], [520, 330]], 5, MAT.woodDark);
      pr.paint(pr.jit([[150, 250], [176, 236], [180, 262]], 0.4), MAT.steel, { ink: 3 });
      fpArm(pr, 660, 540, 520, 335); paw(pr, 520, 330);
      break;
    case 'pick':
      pick(pr, 500, 380, 420, 70, s);
      fpArm(pr, 660, 540, 500, 385); paw(pr, 500, 380, 34);
      fpArm(pl, -20, 560, 150, 460); paw(pl, 150, 460, 34);
      break;
  }
  return { right, left };
}
