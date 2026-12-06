// Siege's battering ram, drawn: a frame on four wheels under a hide roof, with a log slung inside from the ridge and
// the attackers' pennant on top. It's knocked together piece by piece when it's made, rolls along its track on the
// ground, draws its log back and slams it into the gate, and falls apart when it's broken. update() runs every frame.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { outlined, painted, trs } from '../art/toon.js';
import { makeBanner } from '../art/world.js';
import { MAT } from '../art/palette.js';
import { groundHeight } from '../../../shared/terrain.js';
import { RAM, NOSE, along, ends } from '../../../shared/ram.js';

const WHEEL = 0.42, HIDE = '#6e4a32', HIDE_DARK = '#5a3a27';
const BACK = 0.65; // how far the log's ropes swing back when it's drawn (radians)
const ease = (k) => k * k * (3 - 2 * k);
const pop = (k) => { const c = 1.7; return 1 + (c + 1) * Math.pow(k - 1, 3) + c * Math.pow(k - 1, 2); }; // overshoots, then settles

export function buildRam(r, scene, map, worldMat) {
  const L = RAM.len, Wd = RAM.wide, H = RAM.tall, hx = Wd / 2, hz = L / 2;
  const group = new THREE.Group();
  group.visible = false;
  scene.add(group);
  const part = (mesh, delay) => { group.add(mesh); parts.push({ mesh, delay }); return mesh; };
  const parts = [];

  // Four wheels, each its own so it can turn.
  const wheelGeo = mergeGeometries([
    painted(new THREE.CylinderGeometry(WHEEL, WHEEL, 0.16, 12), MAT.woodDark, trs(0, 0, 0, 0, 0, Math.PI / 2)),
    painted(new THREE.CylinderGeometry(0.11, 0.11, 0.22, 8), MAT.steelDark, trs(0, 0, 0, 0, 0, Math.PI / 2)),
    ...[0, 1, 2].map((i) => painted(new THREE.BoxGeometry(0.07, WHEEL * 1.85, 0.07), MAT.wood, trs(0.02, 0, 0, (i / 3) * Math.PI))),
  ]);
  const wheels = [];
  for (const [x, z] of [[-hx, -hz + 0.5], [hx, -hz + 0.5], [-hx, hz - 0.5], [hx, hz - 0.5]]) {
    const w = outlined(wheelGeo.clone(), worldMat, 0.0022);
    w.position.set(x + Math.sign(x) * 0.1, WHEEL, z);
    wheels.push(part(w, 0));
  }
  // The frame: sills, corner posts, top rails and cross beams.
  const top = H - 0.8, beam = (x, y, z, sx, sy, sz, c = MAT.wood) => painted(new THREE.BoxGeometry(sx, sy, sz), c, trs(x, y, z));
  part(outlined(mergeGeometries([
    beam(-hx, WHEEL, 0, 0.16, 0.18, L), beam(hx, WHEEL, 0, 0.16, 0.18, L),
    beam(0, WHEEL, -hz + 0.5, Wd, 0.14, 0.14, MAT.woodDark), beam(0, WHEEL, hz - 0.5, Wd, 0.14, 0.14, MAT.woodDark),
    ...[[-hx, -hz], [hx, -hz], [-hx, hz], [hx, hz], [-hx, 0], [hx, 0]].map(([x, z]) => beam(x, (WHEEL + top) / 2, z * 0.94, 0.14, top - WHEEL, 0.14)),
    beam(-hx, top, 0, 0.14, 0.14, L), beam(hx, top, 0, 0.14, 0.14, L),
    beam(0, top, -hz * 0.94, Wd, 0.12, 0.12, MAT.woodDark), beam(0, top, hz * 0.94, Wd, 0.12, 0.12, MAT.woodDark),
    // The ridge the log hangs from.
    beam(0, H, 0, 0.12, 0.12, L + 0.2, MAT.woodDark),
  ]), worldMat, 0.0022), 0.35);
  // The roof: two pitches of hide, open at the ends so the log can be seen.
  const pitch = Math.atan2(H - top, hx + 0.12), slope = Math.hypot(H - top, hx + 0.12) + 0.08;
  part(outlined(mergeGeometries([
    painted(new THREE.BoxGeometry(slope, 0.07, L + 0.3), HIDE, trs(-(hx + 0.12) / 2, (top + H) / 2 + 0.03, 0, 0, 0, pitch)),
    painted(new THREE.BoxGeometry(slope, 0.07, L + 0.3), HIDE_DARK, trs((hx + 0.12) / 2, (top + H) / 2 + 0.03, 0, 0, 0, -pitch)),
    // Lashings across the hides.
    ...[-1, 0, 1].flatMap((k) => [-1, 1].map((sd) => painted(new THREE.BoxGeometry(slope + 0.02, 0.09, 0.06), MAT.rope, trs(sd * (hx + 0.12) / 2, (top + H) / 2 + 0.05, k * hz * 0.7, 0, 0, -sd * pitch)))),
  ]), worldMat, 0.0022), 0.7);
  // The log, slung from the ridge on two ropes, with its iron-shod head forward. Hung like that it stays level as it
  // swings: the ropes turn about the ridge and the log rides on their ends.
  const swing = new THREE.Group();
  swing.position.set(0, H - 0.05, 0.1);
  const drop = H - 0.05 - 1.15;
  const log = outlined(mergeGeometries([
    painted(new THREE.CylinderGeometry(0.17, 0.19, L + 0.5, 10), '#8a5b34', trs(0, 0, -0.15, Math.PI / 2)),
    painted(new THREE.CylinderGeometry(0.21, 0.2, 0.42, 10), MAT.steelDark, trs(0, 0, -NOSE + 0.31, Math.PI / 2)),
    painted(new THREE.SphereGeometry(0.2, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), MAT.steel, trs(0, 0, -NOSE + 0.1, -Math.PI / 2)),
  ]), worldMat, 0.0022);
  log.position.y = -drop;
  swing.add(log);
  const ropeGeo = painted(new THREE.CylinderGeometry(0.025, 0.025, drop, 5), MAT.rope, trs(0, -drop / 2, 0));
  const ropes = [-0.9, 0.9].map((z) => { const rp = outlined(ropeGeo.clone(), worldMat, 0.0022); rp.position.z = z; swing.add(rp); return rp; });
  part(swing, 1.0);
  // The attackers' pennant on the ridge at the back.
  const poleG = outlined(painted(new THREE.CylinderGeometry(0.035, 0.04, 1.1, 6), MAT.woodDark, trs(0, H + 0.55, hz - 0.2)), worldMat, 0.0022);
  part(poleG, 1.3);
  const flags = [0, 1].map((t) => { const b = makeBanner(t, 0.55, 0.75); b.position.set(0.03, H + 1.05, hz - 0.2); b.rotation.y = Math.PI / 2; b.visible = false; group.add(b); return b; });

  const out = { group, s: 0, target: 0, team: 0, alive: false, build: null, swingK: 0, slamK: 0, draw: 0, dustT: 0, moving: 0, held: false };

  // Where things stand: [cm along, health (-1 broken), moving 1 / rolling back 2 / held 4, log drawn back %], or 0.
  out.set = (v, attackers, instant = false) => {
    out.team = attackers;
    flags.forEach((f, t) => { f.visible = t === attackers; });
    const alive = Array.isArray(v) && v[1] >= 0;
    if (!alive) { group.visible = false; out.alive = false; return; }
    out.target = v[0] / 100; out.moving = v[2] & 1 ? 1 : v[2] & 2 ? -1 : 0; out.held = !!(v[2] & 4); out.draw = v[3] / 100;
    if (!out.alive || instant || Math.abs(out.target - out.s) > 3) out.s = out.target;
    out.alive = true; group.visible = true;
  };

  // A new ram, knocked together where it stands.
  out.made = () => {
    out.build = { t: 0 };
    for (const p of parts) p.mesh.scale.setScalar(0.01);
  };

  // Its log slams into the gate.
  out.strike = () => { out.slamK = 1; };

  // Broken: it falls apart into planks and dust.
  out.broke = (x, y, z) => {
    group.visible = false; out.alive = false; out.build = null;
    for (let k = 0; k < 4; k++) r.fx.splinters(x + (Math.random() - 0.5) * 1.6, y + 0.6 + Math.random() * 1.4, z + (Math.random() - 0.5) * 1.6, k % 2 ? MAT.wood : HIDE, 8, 4.5, 0.3);
    for (let k = 0; k < 6; k++) r.fx.puff(x + (Math.random() - 0.5) * 2, y + 0.4, z + (Math.random() - 0.5) * 2, { size: 0.9, grow: 2.4, life: 1.6, vy: 0.8 });
  };

  // Where its head is, for sounds and the gate's dust.
  out.nose = () => { const e = ends(along(map.ram, out.s)); return [e.nx, groundHeight(e.nx, e.nz) + 1.2, e.nz]; };
  out.at = () => { const p = along(map.ram, out.s); return [p.x, groundHeight(p.x, p.z) + 1, p.z]; };

  out.update = (dt, t, flagT, gust) => {
    if (!group.visible) return;
    // Ease toward where the server has it (it moves slowly, a step or two behind is fine).
    const was = out.s;
    out.s += (out.target - out.s) * Math.min(1, dt * 6);
    const p = along(map.ram, out.s), e = ends(p);
    const gn = groundHeight(e.nx, e.nz), gt = groundHeight(e.tx, e.tz);
    group.position.set(p.x, (gn + gt) / 2 - 0.02, p.z);
    group.rotation.set(Math.atan2(gn - gt, NOSE + RAM.len / 2), p.yaw, 0, 'YXZ');
    const ds = out.s - was;
    for (const w of wheels) w.rotation.x -= ds / WHEEL;
    // Dust at the wheels when it's on the move.
    if (Math.abs(ds) > 0.002 && (out.dustT -= dt) <= 0) {
      out.dustT = 0.18;
      const w = wheels[Math.floor(Math.random() * 4)].getWorldPosition(new THREE.Vector3());
      r.fx.puff(w.x, w.y - WHEEL + 0.1, w.z, { size: 0.28, grow: 1.4, life: 0.8, vy: 0.4, drag: 2 });
    }
    // The log: drawn back as the server says, slammed home when it strikes, then a swing or two settling.
    // (Drawn back, the ropes turn so their ends, and the log on them, swing toward the tail: a negative turn.)
    if (out.slamK > 0) {
      out.slamK = Math.max(0, out.slamK - dt * 2.2);
      const u = 1 - out.slamK;
      out.swingK = -BACK * (1 - ease(Math.min(1, u * 5))) + 0.16 * Math.sin(u * 15) * out.slamK;
    } else out.swingK += (-BACK * ease(Math.min(1, out.draw)) - out.swingK) * Math.min(1, dt * 8);
    const th = -out.swingK;
    log.position.set(0, -drop * Math.cos(th), drop * Math.sin(th));
    for (const rp of ropes) rp.rotation.x = out.swingK;
    for (const f of flags) if (f.visible) f.userData.wave(flagT * 1.3, 1 + gust * 1.2);
    // Being built: each part pops into place in turn.
    if (out.build) {
      out.build.t += dt;
      let done = true;
      for (const q of parts) { const k = Math.max(0, Math.min(1, (out.build.t - q.delay) / 0.45)); q.mesh.scale.setScalar(Math.max(0.01, pop(k))); if (k < 1) done = false; }
      const kf = Math.max(0, Math.min(1, (out.build.t - 1.4) / 0.45));
      for (const f of flags) f.scale.setScalar(Math.max(0.01, pop(kf)));
      if (kf < 1) done = false;
      if (done) out.build = null;
    }
  };

  return out;
}
