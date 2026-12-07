// Conquest's little paper map: the river and its bridges, the crags, buildings and woods, the banners in the colours
// of whoever holds them, friends as dots and you as an arrow. Turned so your own camp is at the bottom.
import { TEAMS, INK } from './art/palette.js';
import { BAR } from '../../shared/species.js';

const S = 220; // drawn size in pixels (shown smaller by CSS)

export class Minimap {
  constructor(el) {
    this.el = el;
    this.cv = document.createElement('canvas'); this.cv.width = this.cv.height = S;
    el.appendChild(this.cv);
    this.x = this.cv.getContext('2d');
    this.bg = null; this.map = null; this.at = 0;
  }

  // The part of the world shown: the field of play, a little beyond.
  span(map) { return (map.bounds || 74) + 4; }

  // Paint the ground once per map: earth and grass, worn paths, water, rock, buildings, trees.
  paintBackground(map) {
    const c = document.createElement('canvas'); c.width = c.height = S;
    const x = c.getContext('2d'), img = x.createImageData(S, S), d = img.data, W = this.span(map);
    const level = map.water ? map.water.level : -1e9;
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
      const wx = ((i + 0.5) / S) * 2 * W - W, wz = ((j + 0.5) / S) * 2 * W - W;
      const h = map.ground(wx, wz), k = (j * S + i) * 4;
      let col;
      if (h < level - 0.05) { const deep = Math.min(1, (level - h) / 1.3); col = [143 - deep * 60, 182 - deep * 50, 170 - deep * 30]; }
      else {
        const r = map.road ? map.road(wx, wz) : 0, lift = Math.max(-0.2, Math.min(0.25, h * 0.05));
        col = [168 + lift * 120, 176 + lift * 100, 104 + lift * 60];
        if (r > 0.2) { const t = Math.min(1, r); col = col.map((v, n) => v + ([206, 170, 112][n] - v) * t * 0.8); }
      }
      d[k] = col[0]; d[k + 1] = col[1]; d[k + 2] = col[2]; d[k + 3] = 255;
    }
    x.putImageData(img, 0, 0);
    const px = (v) => ((v + W) / (2 * W)) * S;
    // Rock, as blocks.
    x.fillStyle = '#8c8272';
    for (const cave of map.caves || []) for (const id of [...cave.cells, ...cave.roofs]) { const p = map.pieces[id]; x.fillRect(px(p.x - p.sx / 2), px(p.z - p.sz / 2), (p.sx / (2 * W)) * S + 0.5, (p.sz / (2 * W)) * S + 0.5); }
    // Trees, as dark blots.
    x.fillStyle = 'rgba(56, 84, 48, .55)';
    for (const t of map.trees) { const r = Math.max(1.2, (t.s * 2.2 / (2 * W)) * S); x.beginPath(); x.arc(px(t.x), px(t.z), r, 0, 7); x.fill(); }
    // Buildings and walls.
    x.fillStyle = 'rgba(122, 82, 50, .9)';
    for (const p of map.pieces) if (['panel', 'thatch', 'log', 'pillar', 'ruin'].includes(p.k)) x.fillRect(px(p.x - p.sx / 2), px(p.z - p.sz / 2), Math.max(1, (p.sx / (2 * W)) * S), Math.max(1, (p.sz / (2 * W)) * S));
    // Bridges, with an inked edge.
    for (const b of map.bridges || []) {
      x.fillStyle = b.kind === 'wood' ? '#b98758' : '#c3b9a0';
      const bx = px(b.x - b.w / 2 - 0.3), bz = px(b.z0), bw = ((b.w + 0.6) / (2 * W)) * S, bl = ((b.z1 - b.z0) / (2 * W)) * S;
      x.fillRect(bx, bz, bw, bl); x.strokeStyle = INK; x.lineWidth = 1; x.strokeRect(bx, bz, bw, bl);
    }
    // The river's banks, inked.
    if (map.river) {
      x.strokeStyle = 'rgba(42,29,21,.55)'; x.lineWidth = 1.2;
      for (const sg of [-1, 1]) {
        x.beginPath();
        for (let wx = -W; wx <= W; wx += 2) { const z = map.river.zAt(wx, sg * (map.river.halfW(wx) + 0.6)); if (wx === -W) x.moveTo(px(wx), px(z)); else x.lineTo(px(wx), px(z)); }
        x.stroke();
      }
    }
    // The weirs: a white line of broken water across the river.
    if (map.river) for (const wx of map.weirs || []) {
      const hw = map.river.halfW(wx);
      x.strokeStyle = '#f4efdc'; x.lineWidth = 2; x.setLineDash([2, 1.5]);
      x.beginPath(); x.moveTo(px(wx), px(map.river.zAt(wx, -hw))); x.lineTo(px(wx), px(map.river.zAt(wx, hw))); x.stroke(); x.setLineDash([]);
    }
    // The camps.
    for (const [t, pen] of (map.pens || []).entries()) {
      x.strokeStyle = TEAMS[t].main; x.lineWidth = 2; x.setLineDash([3, 2]);
      x.beginPath(); x.arc(px(pen.x), px(pen.z), (pen.r / (2 * W)) * S, 0, 7); x.stroke(); x.setLineDash([]);
    }
    return c;
  }

  // A still picture of a map for the lobby: the ground, and its banners (or Pinehold's banner in the yard).
  static preview(cv, map) {
    const m = new Minimap(document.createElement('div'));
    const bg = m.paintBackground(map), x = cv.getContext('2d'), W = m.span(map), S2 = cv.width;
    x.clearRect(0, 0, S2, S2); x.drawImage(bg, 0, 0, S2, S2);
    const px = (v) => ((v + W) / (2 * W)) * S2;
    const marks = map.flags ? map.flags.map((f) => [f.x, f.z, f.id]) : map.objective ? [[map.objective.x, map.objective.z, '⚑']] : [];
    for (const [fx, fz, id] of marks) {
      x.beginPath(); x.arc(px(fx), px(fz), 17, 0, 7); x.fillStyle = '#efe3c3'; x.fill(); x.strokeStyle = INK; x.lineWidth = 3; x.stroke();
      x.fillStyle = INK; x.font = '900 23px "Alegreya Sans", sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(id, px(fx), px(fz) + 0.5);
    }
  }

  // A spot on the map (as fractions across and down it) to where that is in the world.
  world(fx, fy, map, team) { const W = this.span(map), f = team === 1 ? -1 : 1; return [(fx * 2 - 1) * W * f, (fy * 2 - 1) * W * f]; }

  // s: { map, flags view (cq), me { x, z, yaw }, team, allies [[x, z]], bars (() => barricades standing), open (which banners can take you, when choosing), fell }. Redrawn a few times a second.
  draw(s, now) {
    if (now - this.at < 110 && this.map === s.map) return;
    this.at = now;
    if (this.map !== s.map) { this.map = s.map; this.bg = this.paintBackground(s.map); }
    const x = this.x, W = this.span(s.map), flip = s.team === 1;
    const px = (wx, wz) => { let u = ((wx + W) / (2 * W)) * S, v = ((wz + W) / (2 * W)) * S; if (flip) { u = S - u; v = S - v; } return [u, v]; };
    x.save();
    x.clearRect(0, 0, S, S);
    if (flip) { x.translate(S, S); x.rotate(Math.PI); }
    x.drawImage(this.bg, 0, 0);
    x.restore();
    // Banners.
    const v = s.cq;
    (s.map.flags || []).forEach((f, i) => {
      const own = v ? v[2 + i * 4] : -1, c = v ? v[3 + i * 4] / 100 : 0, cont = v && v[4 + i * 4], by = v ? v[5 + i * 4] : -1;
      // Being pulled away from whoever holds it, or fought over: it throbs.
      const hot = cont || (own >= 0 && by >= 0 && by !== own);
      const [u, w] = px(f.x, f.z), r = 9 + (hot ? Math.sin(now / 90) * 1.8 : 0);
      // Choosing where to come back: the ones that can't take you go faint.
      x.globalAlpha = s.open && !s.open[i] ? 0.4 : 1;
      if (hot) { x.beginPath(); x.arc(u, w, r + 5 + Math.sin(now / 140) * 1.5, 0, 7); x.strokeStyle = 'rgba(176,50,28,.75)'; x.lineWidth = 2; x.stroke(); }
      x.beginPath(); x.arc(u, w, r, 0, 7); x.fillStyle = own >= 0 ? TEAMS[own].main : '#efe3c3'; x.fill();
      // How far it's been pulled, round the rim.
      if (Math.abs(c) > 0.02 && (own < 0 || Math.abs(c) < 0.999)) { x.beginPath(); x.arc(u, w, r + 2.2, -Math.PI / 2, -Math.PI / 2 + Math.abs(c) * Math.PI * 2); x.strokeStyle = TEAMS[c > 0 ? 1 : 0].main; x.lineWidth = 3; x.stroke(); }
      x.beginPath(); x.arc(u, w, r, 0, 7); x.strokeStyle = INK; x.lineWidth = 2; x.stroke();
      x.fillStyle = own >= 0 ? '#fbf1d8' : INK; x.font = '900 14px "Alegreya Sans", "Trebuchet MS", sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
      x.fillText(f.id, u, w + 0.5);
      x.globalAlpha = 1;
    });
    // Barricades: a short brown stroke along each.
    if (s.bars) for (const u of s.bars()) {
      x.beginPath();
      for (const g of u.segs) {
        if (!g) continue;
        const h = BAR.len * 0.5, [a, b] = px(g[0] - Math.cos(g[3]) * h, g[2] + Math.sin(g[3]) * h), [c, d] = px(g[0] + Math.cos(g[3]) * h, g[2] - Math.sin(g[3]) * h);
        x.moveTo(a, b); x.lineTo(c, d);
      }
      x.lineCap = 'round'; x.strokeStyle = INK; x.lineWidth = 4.5; x.stroke(); x.strokeStyle = '#a0703f'; x.lineWidth = 2.5; x.stroke();
    }
    // Friends.
    x.fillStyle = TEAMS[s.team].main; x.strokeStyle = INK; x.lineWidth = 1.2;
    for (const [ax, az] of s.allies || []) { const [u, w] = px(ax, az); x.beginPath(); x.arc(u, w, 3, 0, 7); x.fill(); x.stroke(); }
    // Knocked out: where you've chosen to come back, ringed and beating.
    if (s.pick != null) {
      const f = s.pick >= 0 ? s.map.flags[s.pick] : s.map.pens?.[s.team];
      if (f) {
        const [u, w] = px(f.x, f.z), k = (now / 700) % 1;
        x.beginPath(); x.arc(u, w, 13 + k * 10, 0, 7); x.strokeStyle = `rgba(217,162,63,${(1 - k) * 0.95})`; x.lineWidth = 3; x.stroke();
        x.beginPath(); x.arc(u, w, 13, 0, 7); x.strokeStyle = '#d9a23f'; x.lineWidth = 4; x.stroke();
        x.beginPath(); x.arc(u, w, 13, 0, 7); x.strokeStyle = INK; x.lineWidth = 1.2; x.stroke();
      }
    }
    // You: an arrow the way you're facing.
    if (s.me && s.fell) {
      // Knocked out: a cross where you fell.
      const [u, w] = px(s.me.x, s.me.z);
      for (const [c, lw] of [[INK, 5], ['#fbf1d8', 2.4]]) { x.beginPath(); x.moveTo(u - 5, w - 5); x.lineTo(u + 5, w + 5); x.moveTo(u + 5, w - 5); x.lineTo(u - 5, w + 5); x.lineCap = 'round'; x.strokeStyle = c; x.lineWidth = lw; x.stroke(); }
    } else if (s.me) {
      const [u, w] = px(s.me.x, s.me.z);
      // Facing (-sin yaw, -cos yaw) in the world; turned with the map.
      let dx = -Math.sin(s.me.yaw), dz = -Math.cos(s.me.yaw); if (flip) { dx = -dx; dz = -dz; }
      const a = Math.atan2(dz, dx);
      x.save(); x.translate(u, w); x.rotate(a);
      x.beginPath(); x.moveTo(8, 0); x.lineTo(-5, 5); x.lineTo(-2.5, 0); x.lineTo(-5, -5); x.closePath();
      x.fillStyle = '#fbf1d8'; x.fill(); x.strokeStyle = INK; x.lineWidth = 2; x.stroke();
      x.restore();
    }
  }
}
