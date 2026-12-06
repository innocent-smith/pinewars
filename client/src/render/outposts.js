// Siege's outposts, the Lodge and the Well: each a pole flying the defenders' banner over an inked ring, the banner
// sliding down as the attackers pull it, and a signal fire the attackers light when it's theirs, its smoke seen from
// the fort. Also the beacons on the gate towers, lit when the fort opens, and the fort's own ring, which isn't drawn
// until then. Built by the renderer for a map with outposts; update() runs every frame.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { outlined, painted, trs } from '../art/toon.js';
import { makeBanner } from '../art/world.js';
import { TEAMS, MAT } from '../art/palette.js';
import { groundHeight } from '../../../shared/terrain.js';
import { campFire } from './renderer.js';

const POLE = { top: 6.3, bottom: 2.4 };
const ease = (k) => k * k * (3 - 2 * k);

// A flat shape laid over the ground round (cx, cz), each corner lifted to the ground beneath it: the outposts stand
// on gentle slopes, where a flat ring would float or sink.
function drape(geo, cx, cy, cz, lift) {
  geo.rotateX(-Math.PI / 2);
  const p = geo.getAttribute('position');
  for (let i = 0; i < p.count; i++) p.setY(i, groundHeight(cx + p.getX(i), cz + p.getZ(i)) - cy + lift);
  p.needsUpdate = true;
  return geo;
}

export function buildOutposts(r, scene, map, worldMat, ringTex) {
  const out = { posts: [], stage: 2, defenders: 0, ringIn: null, beacons: [], pulses: [], smokeT: 0 };

  for (const o of map.outposts) {
    const pole = outlined(mergeGeometries([
      painted(new THREE.CylinderGeometry(0.07, 0.09, 6.5, 7), MAT.woodDark, trs(0, 3.25, 0)),
      painted(new THREE.SphereGeometry(0.15, 8, 6), MAT.brass, trs(0, 6.55, 0)),
    ]), worldMat, 0.0022);
    pole.position.set(o.pole.x, o.pole.y, o.pole.z);
    scene.add(pole);
    const flags = [0, 1].map((t) => { const b = makeBanner(t, 1.3, 1.9); b.visible = false; scene.add(b); return b; });
    // (Its own copy of the ink ring, so it can turn the drawing rather than the mesh, which is fitted to the ground.)
    const tex = ringTex.clone(); tex.center.set(0.5, 0.5); tex.needsUpdate = true;
    const ring = new THREE.Mesh(drape(new THREE.PlaneGeometry(o.r * 2, o.r * 2, 18, 18), o.x, o.y, o.z, 0.07),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
    ring.position.set(o.x, o.y, o.z);
    scene.add(ring);
    const arc = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.72, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 }));
    arc.position.set(o.x, o.y, o.z);
    scene.add(arc);
    // The signal fire, unlit until the outpost falls.
    const camp = campFire(r, scene, o.fire.x, o.fire.z, worldMat);
    camp.fire.visible = false;
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: r.glowTex, color: '#ffb46a', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, opacity: 0 }));
    glow.position.set(0, 0.7, 0); glow.scale.setScalar(5); camp.fire.add(glow);
    out.posts.push({ o, flags, ring, arc, k: -1, cont: false, taken: false, camp, glow, lit: 0, raise: null, bellAt: 0 });
  }

  // Beacons on the gate towers' roofs, under their pennants (and gone with them if a tower falls).
  for (const pn of r.pennants) {
    const flame = new THREE.Sprite(new THREE.SpriteMaterial({ map: r.fx.fireTex, transparent: true, depthWrite: false }));
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: r.glowTex, color: '#ffb46a', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    flame.position.y = glow.position.y = 0.35;
    flame.visible = glow.visible = false;
    pn.group.add(flame, glow);
    out.beacons.push({ pn, flame, glow, flare: 0, ph: Math.random() * 6 });
  }

  // Which side holds the outposts' banners until they're taken.
  out.setDefenders = (team) => {
    out.defenders = team;
    for (const p of out.posts) p.flags.forEach((f, i) => { f.visible = i === (p.taken ? 1 - team : team); });
  };

  // Where things stand: each outpost's pull (hundredths, or -1 once taken), which are in dispute, and who's attacking.
  // Taken ones go straight to the attackers' banner over a lit fire (a battle joined under way, or a new round).
  out.setPosts = (view, cont, attackers) => {
    out.posts.forEach((p, i) => {
      const v = view?.[i] ?? 0, taken = v < 0, k = taken ? 1 : v / 100;
      if (taken !== p.taken) {
        p.taken = taken; p.raise = null;
        p.camp.fire.visible = taken; p.lit = taken ? 1 : 0;
        p.ring.visible = !taken; p.ring.material.opacity = 1;
        p.flags.forEach((f, t) => { f.visible = t === (taken ? attackers : 1 - attackers); });
      }
      const kk = taken ? 0 : Math.round(Math.min(1, Math.max(0, k)) * 240) / 240;
      if (kk !== p.k) {
        p.k = kk; p.arc.geometry.dispose();
        p.arc.geometry = kk > 0 ? drape(new THREE.RingGeometry(p.o.r * 0.78, p.o.r * 0.94, 72, 1, Math.PI / 2, Math.PI * 2 * kk), p.o.x, p.o.y, p.o.z, 0.08) : new THREE.BufferGeometry();
      }
      p.arc.material.color.set(TEAMS[attackers].main);
      p.cont = !taken && !!(cont & (1 << i));
      if (!p.raise) for (const f of p.flags) f.position.set(p.o.pole.x + 0.07, p.o.pole.y + (taken ? POLE.top : POLE.top - (POLE.top - POLE.bottom) * k), p.o.pole.z);
    });
  };

  // The moment one falls: the defenders' banner drops away, the attackers' runs up the pole, the fire catches.
  out.take = (i, attackers) => {
    const p = out.posts[i]; if (!p) return;
    p.taken = true; p.k = 0; p.arc.geometry.dispose(); p.arc.geometry = new THREE.BufferGeometry();
    p.flags.forEach((f, t) => { f.visible = t === attackers; });
    p.raise = { t: 0 };
    p.camp.fire.visible = true; p.lit = 0.01;
    // (The snapshot that says it's taken is read just before this, and hides the ring at once: fade it from full.)
    p.ring.visible = true; p.ring.material.opacity = 1;
    const { x, z } = p.o.fire, y = groundHeight(x, z);
    for (let k = 0; k < 6; k++) r.fx.puff(x, y + 0.6, z, { size: 0.8, grow: 3, life: 1.6, vy: 2 + k * 0.4, tex: r.fx.smokeTex[0] });
    for (let k = 0; k < 14; k++) r.fx.ember(x + (Math.random() - 0.5) * 0.8, y + 0.5, z + (Math.random() - 0.5) * 0.8);
    r.fx.leafBurst(p.o.pole.x, p.o.pole.y + POLE.top + 0.4, p.o.pole.z, 40);
    pulse(p.o, attackers);
  };

  // A ring of color bursting outward across the ground.
  const pulse = (o, team) => {
    const m = new THREE.Mesh(new THREE.RingGeometry(0.86, 1, 48), new THREE.MeshBasicMaterial({ color: TEAMS[team].main, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide, fog: true }));
    m.rotation.x = -Math.PI / 2; m.position.set(o.x, o.y + 0.12, o.z); scene.add(m);
    out.pulses.push({ m, t: 0, r: o.r });
  };

  // Stage 1 (the outposts) or 2 (the fort). Opening the fort lights the beacons and draws its ring in, unless it's
  // only being set (instant: a battle joined under way, or a new round).
  out.setStage = (stage, instant) => {
    const was = out.stage;
    out.stage = stage;
    const fort = stage === 2;
    if (r.ring) {
      r.ring.visible = fort; r.capArc.visible = fort;
      if (fort && was === 1 && !instant) { out.ringIn = { t: 0 }; r.ring.scale.setScalar(0.01); r.ring.material.opacity = 0; }
      else { out.ringIn = null; r.ring.scale.setScalar(1); r.ring.material.opacity = 1; }
    }
    for (const b of out.beacons) {
      b.flame.visible = b.glow.visible = fort;
      b.flare = fort && was === 1 && !instant ? 1 : 0;
    }
    if (fort && was === 1 && !instant) pulse(map.objective, 1 - out.defenders);
  };

  out.update = (dt, t, gust, flagT) => {
    const c = r.camera.position;
    for (const p of out.posts) {
      for (const f of p.flags) if (f.visible) f.userData.wave(flagT, 1 + gust * 1.2);
      // The attackers' banner hauled up the pole.
      if (p.raise) {
        p.raise.t += dt;
        const k = ease(Math.min(1, p.raise.t / 1.6));
        for (const f of p.flags) f.position.set(p.o.pole.x + 0.07, p.o.pole.y + POLE.bottom + (POLE.top - POLE.bottom) * k, p.o.pole.z);
        if (k >= 1) p.raise = null;
      }
      // The ring turns while it's being taken; the arc throbs while it's in dispute. Once taken, the ring fades: there's
      // nothing left to stand on it for, and the fire and the banner say whose it is.
      if (p.k > 0 && !p.cont) p.ring.material.map.rotation += dt * 0.3;
      if (p.taken && p.ring.visible && (p.ring.material.opacity -= dt / 1.5) <= 0) p.ring.visible = false;
      p.arc.material.opacity = p.cont ? 0.4 + 0.35 * Math.abs(Math.sin(t * 7)) : 0.72;
      if (!p.lit) continue;
      // The fire: catching over a second or two, then a steady blaze and a column of smoke that rises over the field.
      p.lit = Math.min(1, p.lit + dt * 0.6);
      const [fx0, fy0, fz0] = p.camp.spot, fd = Math.hypot(c.x - fx0, c.z - fz0), L = ease(p.lit);
      for (const f of p.camp.flames) {
        const u = f.userData, k = (0.85 + Math.sin(t * 11 + u.ph) * 0.1 + Math.sin(t * 6.7 + u.ph * 1.7) * 0.08) * (0.3 + 0.9 * L);
        f.scale.set(u.sc * k * 1.1, u.sc * k * 1.45, 1);
        f.position.y = u.y + (k - 0.85) * 0.3;
      }
      p.glow.material.opacity = 0.35 + 0.4 * Math.max(0, (r.tod - 0.25) / 0.75) + Math.sin(t * 13) * 0.04;
      if ((p.smokeT = (p.smokeT || 0) - dt) <= 0 && fd < 160) {
        p.smokeT = 0.42 + Math.random() * 0.12;
        r.fx.puff(fx0 + (Math.random() - 0.5) * 0.4, fy0 + 1.3, fz0 + (Math.random() - 0.5) * 0.4, { vy: 2.6 + Math.random() * 0.6, vx: 0.35 + gust * 0.8, vz: 0.1, size: 0.9, grow: 4.6, life: 6.5, drag: 0.12, tex: r.fx.smokeTex[0] });
      }
      if (fd < 60 && Math.random() < dt * 6) r.fx.ember(fx0 + (Math.random() - 0.5) * 0.5, fy0 + 0.7, fz0 + (Math.random() - 0.5) * 0.5);
    }
    // The fort's ring drawing itself in round the banner.
    if (out.ringIn && r.ring) {
      out.ringIn.t += dt;
      const k = ease(Math.min(1, out.ringIn.t / 1.3));
      r.ring.scale.setScalar(0.01 + 0.99 * k); r.ring.material.opacity = k;
      if (k >= 1) out.ringIn = null;
    }
    // Beacons: a great flare as they catch, then a flicker.
    for (const b of out.beacons) {
      if (!b.flame.visible) continue;
      b.flare = Math.max(0, b.flare - dt * 0.7);
      const f = 0.85 + Math.sin(t * 12 + b.ph) * 0.08 + Math.sin(t * 7.1 + b.ph * 2) * 0.07, big = 1 + 1.8 * Math.sin(Math.min(1, b.flare) * Math.PI * 0.5) * b.flare;
      b.flame.scale.set(0.7 * f * big, 0.95 * f * big, 1);
      b.glow.scale.setScalar(3.4 * big); b.glow.material.opacity = 0.6 * f;
      if (b.flare > 0.2 && Math.random() < dt * 30) { const w = b.pn.group.position; r.fx.ember(w.x + (Math.random() - 0.5) * 0.5, w.y + 0.5, w.z + (Math.random() - 0.5) * 0.5); }
    }
    out.pulses = out.pulses.filter((q) => {
      q.t += dt;
      const k = q.t / 1.1;
      if (k >= 1) { scene.remove(q.m); q.m.geometry.dispose(); q.m.material.dispose(); return false; }
      const rr = q.r * (0.3 + 1.5 * (1 - (1 - k) * (1 - k)));
      q.m.scale.set(rr, rr, 1); q.m.material.opacity = 0.85 * (1 - k);
      return true;
    });
  };

  return out;
}
