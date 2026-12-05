// Hand-drawn 2D painting helpers: wobbly ink lines over watercolour washes.
// Everything is drawn once into canvases at load time, never per frame.
import { rng } from './rng.js';
import { INK, darken, hexToRgba } from './palette.js';

const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

export function smoothPath(pts, closed = true) {
  const p = new Path2D();
  const n = pts.length;
  if (n < 2) return p;
  if (closed) {
    const m0 = mid(pts[n - 1], pts[0]);
    p.moveTo(m0[0], m0[1]);
    for (let i = 0; i < n; i++) {
      const a = pts[i], m = mid(a, pts[(i + 1) % n]);
      p.quadraticCurveTo(a[0], a[1], m[0], m[1]);
    }
    p.closePath();
  } else {
    p.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < n - 1; i++) {
      const m = mid(pts[i], pts[i + 1]);
      p.quadraticCurveTo(pts[i][0], pts[i][1], m[0], m[1]);
    }
    p.lineTo(pts[n - 1][0], pts[n - 1][1]);
  }
  return p;
}

function bounds(pts) {
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const [x, y] of pts) { if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; }
  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 };
}

export class Pen {
  constructor(ctx, seed = 1) { this.ctx = ctx; this.r = rng(seed); }
  rand(a = -1, b = 1) { return a + (b - a) * this.r(); }

  // Wobbly ellipse as a point list.
  ell(cx, cy, rx, ry, rot = 0, n = 18, wob = 0.035) {
    const pts = [], c = Math.cos(rot), s = Math.sin(rot);
    for (let i = 0; i < n; i++) {
      const t = (i / n) * Math.PI * 2, k = 1 + this.rand(-wob, wob);
      const x = Math.cos(t) * rx * k, y = Math.sin(t) * ry * k;
      pts.push([cx + x * c - y * s, cy + x * s + y * c]);
    }
    return pts;
  }

  // Jitter a hand-placed polygon a little so it never looks ruled.
  jit(pts, wob = 1.2) { return pts.map(([x, y]) => [x + this.rand(-wob, wob), y + this.rand(-wob, wob)]); }

  // Tapered capsule from (x0,y0) radius r0 to (x1,y1) radius r1.
  limb(x0, y0, x1, y1, r0, r1, n = 7) {
    const dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy) || 1;
    const ux = dx / L, uy = dy / L, px = -uy, py = ux;
    const pts = [];
    // Round cap at the far end, then round cap at the near end; the sides join them.
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI; // 0..pi sweeping around end 1
      const cx = Math.cos(a), sx = Math.sin(a);
      pts.push([x1 + px * r1 * cx + ux * r1 * sx, y1 + py * r1 * cx + uy * r1 * sx]);
    }
    for (let i = 0; i <= n; i++) {
      const a = Math.PI + (i / n) * Math.PI;
      const cx = Math.cos(a), sx = Math.sin(a);
      pts.push([x0 + px * r0 * cx + ux * r0 * sx, y0 + py * r0 * cx + uy * r0 * sx]);
    }
    return this.jit(pts, 0.6);
  }

  inkStroke(path, w = 3, color = INK) {
    const ctx = this.ctx;
    ctx.save();
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.strokeStyle = color; ctx.lineWidth = w;
    ctx.stroke(path);
    // A second, fainter pass slightly off the first reads as a pen going over the line twice.
    ctx.globalAlpha = 0.3; ctx.lineWidth = w * 0.55;
    ctx.translate(this.rand(-1.3, 1.3), this.rand(-1.3, 1.3));
    ctx.stroke(path);
    ctx.restore();
  }

  // Fill a shape with a watercolour wash, then ink it.
  paint(pts, color, o = {}) {
    const ctx = this.ctx, path = smoothPath(pts, true), b = bounds(pts);
    ctx.save();
    ctx.fillStyle = color; ctx.fill(path);
    ctx.clip(path);
    if (o.wash !== false) {
      const g = ctx.createLinearGradient(b.x0, b.y0, b.x1, b.y1);
      g.addColorStop(0, 'rgba(255,248,226,0.34)');
      g.addColorStop(0.42, 'rgba(255,248,226,0)');
      g.addColorStop(0.7, 'rgba(60,30,12,0.04)');
      g.addColorStop(1, 'rgba(60,30,12,0.3)');
      ctx.fillStyle = g; ctx.fillRect(b.x0 - 2, b.y0 - 2, b.w + 4, b.h + 4);
      // Pigment blooms: soft uneven patches like paint pooling on paper.
      const blooms = Math.min(12, 2 + Math.floor((b.w * b.h) / 1400));
      for (let i = 0; i < blooms; i++) {
        const x = b.x0 + this.r() * b.w, y = b.y0 + this.r() * b.h;
        const rr = 4 + this.r() * Math.max(6, Math.min(b.w, b.h) * 0.45);
        const gg = ctx.createRadialGradient(x, y, 0, x, y, rr);
        gg.addColorStop(0, this.r() < 0.55 ? 'rgba(50,25,10,0.09)' : 'rgba(255,246,222,0.12)');
        gg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = gg; ctx.fillRect(x - rr, y - rr, rr * 2, rr * 2);
      }
      // Wet edge: pigment collects where the wash dried.
      ctx.globalAlpha = 0.42; ctx.strokeStyle = darken(color, 0.38); ctx.lineWidth = o.edge ?? 6;
      ctx.stroke(path); ctx.globalAlpha = 1;
    }
    if (o.detail) o.detail(ctx, b);
    ctx.restore();
    if (o.ink !== 0) this.inkStroke(path, o.ink ?? 3);
    return path;
  }

  line(pts, w = 3, color = INK, closed = false) {
    this.inkStroke(smoothPath(pts, closed), w, color);
  }

  dot(x, y, r, color) {
    const ctx = this.ctx;
    ctx.save(); ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); ctx.restore();
  }
}

// Turn a transparent drawing into a die-cut cardboard piece: a cream border with a darker cut edge.
export function dieCut(src, border = 7, edge = 2.5, cream = '#f6ecd4', edgeColor = '#a8875e') {
  const w = src.width, h = src.height;
  const grow = (r, color) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const x = c.getContext('2d');
    const steps = 20;
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      x.drawImage(src, Math.cos(a) * r, Math.sin(a) * r);
    }
    x.drawImage(src, 0, 0);
    x.globalCompositeOperation = 'source-in';
    x.fillStyle = color; x.fillRect(0, 0, w, h);
    return c;
  };
  const out = document.createElement('canvas'); out.width = w; out.height = h;
  const o = out.getContext('2d');
  o.drawImage(grow(border + edge, edgeColor), 0, 0);
  o.drawImage(grow(border, cream), 0, 0);
  o.drawImage(src, 0, 0);
  return out;
}

// Paper grain: fibres and tooth, tileable enough for an overlay.
export function paperCanvas(size = 256, seed = 11) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const x = c.getContext('2d');
  const r = rng(seed);
  const img = x.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    const v = 200 + r() * 55;
    img.data[i * 4] = v; img.data[i * 4 + 1] = v; img.data[i * 4 + 2] = v; img.data[i * 4 + 3] = 255;
  }
  x.putImageData(img, 0, 0);
  // Soften the static into tooth, then lay fibres over it.
  x.globalAlpha = 0.5; x.drawImage(c, 1, 0); x.drawImage(c, 0, 1); x.globalAlpha = 1;
  x.strokeStyle = 'rgba(120,100,70,0.12)'; x.lineWidth = 0.7;
  for (let i = 0; i < size / 2; i++) {
    const sx = r() * size, sy = r() * size, a = r() * Math.PI, l = 4 + r() * 14;
    x.beginPath(); x.moveTo(sx, sy); x.quadraticCurveTo(sx + Math.cos(a) * l * 0.5 + r() * 3, sy + Math.sin(a) * l * 0.5, sx + Math.cos(a) * l, sy + Math.sin(a) * l); x.stroke();
  }
  return c;
}
