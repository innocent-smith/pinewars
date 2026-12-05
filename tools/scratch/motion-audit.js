// Bot battles, drawn (without drawing) at 60 a second from 15-a-second snapshots like the game, looking for pops and sliding feet.
import * as THREE from 'three';
import { Game } from '../../server/game.js';
import { SPECIES, SPECIES_IDS, swingDef } from '../../shared/species.js';
import { Renderer } from '../../client/src/render/renderer.js';
const noop = () => {}; let sd = 5; const real = Math.random;
const g = new Game(new Proxy({}, { get: () => noop }));
for (let i = 0; i < 10; i++) g.addPlayer({ id: i + 1, name: 'b', team: i % 2, species: SPECIES_IDS[Math.floor(i / 2)], bot: true });
// Only the posing part of the renderer is used, on a stand-in for the rest.
const R = Object.create(Renderer.prototype); Object.assign(R, { avatars: new Map(), scene: new THREE.Scene(), t: 0, quality: 'low', world: g.world, weather: 'fair', cheer: null, shadows: false, camera: new THREE.PerspectiveCamera(), fx: new Proxy({ puffTex: [0, 0, 0] }, { get: (o, k) => (k in o ? o[k] : () => ({ position: new THREE.Vector3(), rotation: {}, visible: true })) }), trails: [] });
R.camera.position.set(0, 12, 0); R.trailFor = () => ({ push: noop, clear: noop }); R.stepPrint = noop; R.setFlash = noop; R.fallenMarks = noop;
const snaps = []; const dtS = 1 / 30; let simT = 0, tick = 0; const take = () => { const s = g.snapshot(); const m = new Map(); for (const r of s.p) m.set(r[0], r.slice()); snaps.push({ t: simT, m }); if (snaps.length > 8) snaps.shift(); };
const worst = []; const stats = { frames: 0, slide: {}, slideT: {}, pops: {} }; const prev = new Map(); const _v = new THREE.Vector3();
const state = (c, f, sw, s) => [s.down ? 'down' : '', !s.alive ? 'dead' : '', s.air ? 'air' : '', s.blocking ? 'block' : '', s.lungeC ? 'ready' : '', s.lunging ? 'lunge' : '', s.stunned ? 'stun' : '', s.charging ? 'charge' : '', s.dashing ? 'dash' : '', s.kicking ? 'kick' : '', s.helping ? 'help' : '', s.building ? 'build' : '', s.draw > 0 ? 'draw' : '', s.nocking ? 'nock' : ''].filter(Boolean).join('+') || 'plain';
const la = (a, b, t) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;
window.audit = (secs) => {
  const end = simT + secs; let drawT = simT;
  while (simT < end) {
    g.step(); simT += dtS; tick++; for (const e of g.events) { if (e[0] === 'hit') { if (e[4]) { const a = R.avatars.get(e[2]); if (a) a.guardAt = R.t; } else R.hurtAvatar(e[2], null); } if (e[0] === 'ab') R.abilityAvatar(e[1], e[2]); if (e[0] === 'down' || (e[0] === 'die' && !e[7])) { const a = R.avatars.get(e[1]); if (a) a.fall = ['back', 'front', 'left', 'right'][tick % 4]; } } g.events = [];
    if (tick % 2 === 0) take();
    while (drawT < simT - 0.14 && snaps.length > 3) {
      drawT += 1 / 60; R.t = drawT; stats.frames++; let b = snaps.find((q) => q.t >= drawT) || snaps[snaps.length - 1], i = snaps.indexOf(b), a = snaps[Math.max(0, i - 1)]; const k = b.t > a.t ? Math.min(1, (drawT - a.t) / (b.t - a.t)) : 1;
      for (const [id, pb] of b.m) { const pa = a.m.get(id) || pb, t = Math.hypot(pb[1] - pa[1], pb[3] - pa[3]) > 400 ? 1 : k, sp = SPECIES_IDS[pb[9]], fl = pb[7];
        let av = R.avatars.get(id); if (!av) { av = R.avatar(id, sp, pb[11], 'x', true); }
        const s = { x: (pa[1] + (pb[1] - pa[1]) * t) / 100, y: (pa[2] + (pb[2] - pa[2]) * t) / 100, z: (pa[3] + (pb[3] - pa[3]) * t) / 100, yaw: la(pa[4] / 1000, pb[4] / 1000, t), pitch: (pa[5] + (pb[5] - pa[5]) * t) / 1000, speed: pb[12] / 10, swingN: pb[8], combo: pb[13] | 0, draw: pb[10] / 100 / (SPECIES[sp].weapon.draw || 1), lungeC: !!(fl & 128), nocking: !!(fl & 256), lunging: !!(fl & 512), building: !!(fl & 1024), down: !!(fl & 2048), helping: !!(fl & 4096), kicking: !!(fl & 16384), blocking: !!(fl & 2), stunned: !!(fl & 8), charging: !!(fl & 16), air: !(fl & 4), rallied: false, dashing: !!(fl & 64), enemy: false, alive: !!(fl & 1), showTag: false, hpFrac: 1 };
        R.camera.position.set(s.x, s.y + 2, s.z + 2); R.camera.updateMatrixWorld();
        R.poseAvatar(av, s); const c = av.c; av.group.updateMatrixWorld(true);
        const P = prev.get(id), now = { st: state(c, fl, 0, s), x: s.x, y: s.y, z: s.z, yaw: c.root.rotation.y, sp, alive: s.alive, p: {}, vis: av.group.visible };
        for (const n of ['head', 'handR', 'handL', 'hips', 'footR', 'footL', 'foreR', 'shinL', 'chest']) { _v.setFromMatrixPosition(c.bones[n].matrixWorld); now.p[n] = [_v.x - 0, _v.y, _v.z, c.bones[n].position.y]; }
        if (P && P.sp === sp && Math.hypot(s.x - P.x, s.z - P.z) < 0.6 && s.alive === P.alive && P.vis && av.group.visible) {
          for (const n of Object.keys(now.p)) { // how far it moved beyond what the body did
            const d = Math.hypot(now.p[n][0] - P.p[n][0] - (s.x - P.x), now.p[n][1] - P.p[n][1] - (s.y - P.y), now.p[n][2] - P.p[n][2] - (s.z - P.z)) * 60;
            const key = n + ' ' + (P.st === now.st ? now.st : P.st + '>' + now.st), o = stats.pops[key] || (stats.pops[key] = [0, 0, '']); o[1]++; if (d > o[0]) { o[0] = d; o[2] = `${sp} t${drawT.toFixed(2)} combo${s.combo} swT${(R.t - av.swingAt).toFixed(2)} spd${s.speed}`; } }
          if (!s.air && !s.down && s.alive && !s.charging && !s.dashing) for (const n of ['footR', 'footL']) { const low = now.p[n][1] - s.y < c.F.footH + 0.018 && P.p[n][1] - P.y < c.F.footH + 0.018; if (low) { const sl = Math.hypot(now.p[n][0] - P.p[n][0], now.p[n][2] - P.p[n][2]) * 60, kind = sp + (s.speed > 0.6 ? ' going' : ' still'); stats.slide[kind] = (stats.slide[kind] || 0) + sl; stats.slideT[kind] = (stats.slideT[kind] || 0) + 1; } }
        }
        now.dbg = { w: +c.m.w.toFixed(2), air: +c.m.air.toFixed(2), dir: +(c.m.dir ?? 0).toFixed(2), ph: +(av.phase % 6.283).toFixed(2), sp: s.speed, vx: +av.vx.toFixed(1), vz: +av.vz.toFixed(1), L: [c.bones.footL.position.x, c.bones.footL.position.y, c.bones.footL.position.z].map((q) => +q.toFixed(2)), R: [c.bones.footR.position.x, c.bones.footR.position.y, c.bones.footR.position.z].map((q) => +q.toFixed(2)), x: +s.x.toFixed(2), z: +s.z.toFixed(2), y: +s.y.toFixed(2), yaw: +s.yaw.toFixed(2) };
        if (P && P.st === 'plain' && now.st === 'plain' && P.sp === sp) for (const n of ['footR', 'footL']) { const d = Math.hypot(c.bones[n].position.x - P.raw[n][0], c.bones[n].position.y - P.raw[n][1], c.bones[n].position.z - P.raw[n][2]) * 60; if (d > 17 && (window.DBG = window.DBG || []).length < 8) window.DBG.push(sp + ' ' + n + ' ' + d.toFixed(0) + '\n  was ' + JSON.stringify(P.dbg) + '\n  now ' + JSON.stringify(now.dbg)); }
        now.raw = { footR: c.bones.footR.position.toArray(), footL: c.bones.footL.position.toArray() };
        prev.set(id, now);
      }
    }
  }
  const slide = Object.fromEntries(Object.keys(stats.slide).sort().map((k) => [k, +(stats.slide[k] / stats.slideT[k]).toFixed(2)]));
  const pops = Object.entries(stats.pops).filter(([, o]) => o[0] > 9).sort((a, b) => b[1][0] - a[1][0]).slice(0, 34).map(([k, o]) => `${k}: ${o[0].toFixed(0)} m/s (${o[2]})`);
  return { frames: stats.frames, slide, pops };
};
window.READY = true;
