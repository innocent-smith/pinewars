// Kid Gloves on a touch screen (a pretend iPad, in landscape): no stick, a tap is where to go. Local server (PW_DEV=1;
// PORT env, default 3118). A 2-a-side room as host, Kid Gloves on, foes sent away first. Checks, in turn:
//   spot:  a tap on open ground ahead and to the right: is that the spot picked, does the ring show, does the kid walk
//          there and stop (and no stick ever shows)?
//   side:  a tap near the left edge: the kid turns left and walks there.
//   hold:  a finger held out on the right: the kid keeps turning round that way while it's down; let go and it stops.
//   sky:   a tap high in the sky: a spot a good way off that way.
//   foe:   a foe stood still 9 m off to one side, tapped: is it the one gone after, and do blows land?
//   crate: the nearest crate, tapped from 6 m off: is it the one to break, and does it get smashed?
//   river: (MODE=conquest) by the river at Brackenford: a tap on the water picks this bank, and a tap on the far bank
//          heads for a bridge, not into the water.
//   fuzz:  random taps, holds and slides all over the picture, knocked down and out on the way: no page errors, and
//          the frames keep coming.
// Usage: [MODE=conquest] [ONLY=spot,foe] node tools/scratch/kid-tap.mjs [outdir]   (screenshots go there). Headless runs a few frames a second, so game
// time crawls: the waits are long.
import { chromium, devices } from '/home/jake/bin/portal-edits/node_modules/playwright-core/index.mjs';
import { mkdirSync } from 'node:fs';
const PORT = process.env.PORT || 3118, OUT = process.argv[2] || '/tmp/kid-out';
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext({ ...devices['iPad (gen 7) landscape'], deviceScaleFactor: 1 });
const p = await ctx.newPage();
const errs = [];
p.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message));
p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
await p.addInitScript(() => {
  localStorage.setItem('pw.settings', JSON.stringify({ kid: true, quality: 'low', vol: 0, music: 0 }));
  localStorage.setItem('pw.species', JSON.stringify('wolf'));
  localStorage.setItem('pw.name', JSON.stringify('Kiddo'));
  // (Did the stick ever show?)
  window.__stickSeen = false;
  new MutationObserver(() => { const s = document.querySelector('#touch .stick'); if (s && s.classList.contains('on')) window.__stickSeen = true; }).observe(document, { subtree: true, attributes: true, attributeFilter: ['class'] });
});
await p.goto(`http://localhost:${PORT}/`, { waitUntil: 'commit' });
await p.waitForFunction(() => document.querySelector('#loading').classList.contains('gone'), null, { timeout: 120000 });
await p.tap('#btn-create');
await p.waitForSelector('#lobby:not([hidden])');
await p.evaluate(() => window.__pw.net.send({ t: 'settings', size: 2 })); // (the room settings sit behind a gear here)
if (process.env.MODE === 'conquest') await p.tap('#seg-mode button[data-mode="conquest"]');
await p.waitForTimeout(300);
await p.tap('#btn-start');
await p.waitForFunction(() => window.__pw && window.__pw.game.active && window.__pw.game.pred && window.__pw.game.g, null, { timeout: 90000 });
console.log('input mode', await p.evaluate(() => window.__pw.input.mode), 'viewport', JSON.stringify(p.viewportSize()));
const dev = (m) => p.evaluate((m) => window.__pw.net.send({ t: 'dev', ...m }), m);
const wait = (ms) => p.waitForTimeout(ms);
const cdp = await ctx.newCDPSession(p);
const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts });
const tap = async (x, y) => { await touch('touchStart', [{ x, y, id: 1 }]); await wait(90); await touch('touchEnd', []); };
const st = () => p.evaluate(() => {
  const G = window.__pw.game, P = G.pred, K = G.kidGloves, fx = G.r.fx;
  return P && { x: +P.x.toFixed(2), z: +P.z.toFixed(2), yaw: +G.yaw.toFixed(3), v: +Math.hypot(P.vx, P.vz).toFixed(2), swingN: P.swingN,
    tap: K.tap && { x: +K.tap.x.toFixed(2), z: +K.tap.z.toFixed(2), id: K.tap.id, piece: K.tap.piece, path: K.tap.path ? K.tap.path.length : -1 },
    ring: fx.spot ? +(fx.spot.visible ? fx.spot.material.opacity : 0).toFixed(2) : -1, target: K.target, team: G.myTeam(), gone: K.tapGone };
});
// Where a spot in the world is on the page (and whether it's in front).
const onPage = (x, y, z) => p.evaluate(([x, y, z]) => {
  const G = window.__pw.game, cam = G.r.camera, b = G.r.renderer.domElement.getBoundingClientRect();
  const v = cam.position.clone().set(x, y, z).project(cam);
  return { x: b.left + ((v.x + 1) / 2) * b.width, y: b.top + ((1 - v.y) / 2) * b.height, front: v.z < 1 };
}, [x, y, z]);
const ground = (x, z) => p.evaluate(([x, z]) => window.__pw.game.world.ground(x, z), [x, z]);
const vw = p.viewportSize();
// The battle kept going for the whole test: its clock topped up every few seconds (taking the outposts starts a new stage
// with a fresh clock) and, in Conquest, the tickets too.
await p.evaluate(() => setInterval(() => { const G = window.__pw.game; if (G.g && G.g[2] === 'live') window.__pw.net.send({ t: 'dev', clock: 3000, tickets: [999, 999] }); }, 4000));
// Before each step: nothing left over from the step before (a foe sent away is still being chased otherwise).
const fresh = async () => { await p.evaluate(() => window.__pw.game.kidGloves.clearTap()); await wait(300); };
const results = {};
// (ONLY=crate,fuzz runs just those.)
const want = (k) => !process.env.ONLY || process.env.ONLY.split(',').includes(k);

await dev({ live: true });
await wait(1500);
await dev({ clock: 3000 }); // (a long battle: the test outlasts the usual clock)
await dev({ away: 'foes' });
await wait(1500);

// ---- spot ----
if (want('spot')) {
  await fresh();
  const s0 = await st();
  const f = [-Math.sin(s0.yaw), -Math.cos(s0.yaw)], r = [Math.cos(s0.yaw), -Math.sin(s0.yaw)];
  const tx = s0.x + f[0] * 8 + r[0] * 3, tz = s0.z + f[1] * 8 + r[1] * 3;
  const sc = await onPage(tx, await ground(tx, tz), tz);
  console.log(`spot: from ${s0.x},${s0.z} yaw ${s0.yaw}; tapping (${sc.x.toFixed(0)}, ${sc.y.toFixed(0)}) for ground spot ${tx.toFixed(2)},${tz.toFixed(2)}`);
  await tap(sc.x, sc.y);
  await wait(1200);
  const s1 = await st();
  console.log('spot: picked', JSON.stringify(s1.tap), 'ring', s1.ring);
  const picked = s1.tap ? Math.hypot(s1.tap.x - tx, s1.tap.z - tz) : -1;
  await p.screenshot({ path: `${OUT}/tap-spot.png` });
  let arrived = null, last = s1;
  for (let i = 0; i < 40; i++) {
    await wait(1000);
    last = await st();
    const d = Math.hypot(last.x - tx, last.z - tz);
    if (i % 4 === 0) console.log(`spot t=${i + 1}s at ${last.x},${last.z} d=${d.toFixed(2)} v=${last.v} tap=${last.tap ? 'yes' : 'no'} ring=${last.ring}`);
    if (!last.tap) { arrived = d; break; }
  }
  await wait(1500);
  const s2 = await st();
  const dEnd = Math.hypot(s2.x - tx, s2.z - tz);
  console.log(`spot: picked ${picked.toFixed(2)} m from the aim; ${arrived != null ? 'ARRIVED' : 'did NOT arrive'}; stands ${dEnd.toFixed(2)} m from it, speed ${s2.v}, ring ${s2.ring}`);
  results.spot = picked >= 0 && picked < 0.8 && arrived != null && dEnd < 1.2 && s2.v < 0.3 && s1.ring > 0.3;
}

// ---- side ----
if (want('side')) {
  await fresh();
  const s0 = await st();
  await tap(vw.width * 0.05, vw.height * 0.62);
  await wait(800);
  const s1 = await st();
  console.log('side: picked', JSON.stringify(s1.tap));
  let got = false;
  for (let i = 0; i < 40; i++) { await wait(1000); const s = await st(); if (!s.tap) { got = true; break; } }
  const s2 = await st();
  const dy = Math.atan2(Math.sin(s2.yaw - s0.yaw), Math.cos(s2.yaw - s0.yaw));
  console.log(`side: turned ${dy.toFixed(2)} rad (+ is left), moved ${Math.hypot(s2.x - s0.x, s2.z - s0.z).toFixed(1)} m, ${got ? 'arrived' : 'did NOT arrive'}`);
  results.side = dy > 0.3 && got;
}

// ---- hold ----
if (want('hold')) {
  await fresh();
  const s0 = await st();
  await touch('touchStart', [{ x: vw.width * 0.97, y: vw.height * 0.6, id: 2 }]);
  let turned = 0, prev = s0.yaw, t1 = null;
  for (let i = 0; i < 14; i++) { await wait(1000); const s = await st(); if (!t1) t1 = s.tap; if (i % 3 === 0) console.log(`hold t=${i + 1}s at ${s.x},${s.z} yaw ${s.yaw} tap ${JSON.stringify(s.tap)}`); turned += Math.atan2(Math.sin(s.yaw - prev), Math.cos(s.yaw - prev)); prev = s.yaw; }
  const s1 = await st();
  // (The spot follows the finger: it's picked again and again under it as the view turns, so it moves on round.)
  const spotMoved = t1 && s1.tap ? Math.hypot(s1.tap.x - t1.x, s1.tap.z - t1.z) : 0;
  console.log(`hold: finger held on the right 14 s: turned ${turned.toFixed(2)} rad (- is right), moved ${Math.hypot(s1.x - s0.x, s1.z - s0.z).toFixed(1)} m, the spot moved on ${spotMoved.toFixed(1)} m, tap ${JSON.stringify(s1.tap)}`);
  await p.screenshot({ path: `${OUT}/tap-hold.png` });
  await touch('touchEnd', []);
  for (let i = 0; i < 25; i++) { await wait(1000); const s = await st(); if (!s.tap) break; }
  await wait(1500);
  const s2 = await st(), s3 = (await wait(1500), await st());
  console.log(`hold: after letting go: tap ${s3.tap ? 'still set' : 'done'}, moving ${Math.hypot(s3.x - s2.x, s3.z - s2.z).toFixed(2)} m in 1.5 s`);
  results.hold = turned < -0.9 && spotMoved > 3 && !s3.tap && Math.hypot(s3.x - s2.x, s3.z - s2.z) < 0.3;
}

// ---- sky ----
if (want('sky')) {
  await fresh();
  const s0 = await st();
  await tap(vw.width * 0.5, vw.height * 0.04);
  await wait(800);
  const s1 = await st();
  const far = s1.tap ? Math.hypot(s1.tap.x - s0.x, s1.tap.z - s0.z) : -1;
  console.log(`sky: tap at the top picked a spot ${far.toFixed(1)} m off`, JSON.stringify(s1.tap));
  results.sky = far > 20;
  // (Done with that: a tap right at the feet stops it.)
  await wait(4000);
  const s2 = await st();
  console.log(`sky: walked ${Math.hypot(s2.x - s0.x, s2.z - s0.z).toFixed(1)} m toward it in 4 s`);
  results.sky = results.sky && Math.hypot(s2.x - s0.x, s2.z - s0.z) > 2;
  await tap(vw.width * 0.5, vw.height * 0.97);
  for (let i = 0; i < 10; i++) { await wait(1000); const s = await st(); if (!s.tap) break; }
}

// ---- foe ----
if (want('foe')) {
  await fresh();
  await dev({ near: 'foe', d: 9, ang: -0.45, still: true });
  await wait(2500);
  const foe = await p.evaluate(() => {
    const G = window.__pw.game, me = G.myTeam();
    for (const [id, a] of G.r.avatars) if (id !== G.me && a.team !== me && a.group.visible && a.deadAt < 0) { const q = a.group.position; return { id, x: q.x, y: q.y, z: q.z }; }
    return null;
  });
  const hp0 = await p.evaluate(() => { const G = window.__pw.game, s = G.snaps[G.snaps.length - 1], me = G.myTeam(); return [...s.players.values()].filter((q) => q[11] !== me).map((q) => [q[0], q[6]]); });
  const sc = foe && await onPage(foe.x, foe.y + 0.8, foe.z);
  console.log('foe:', JSON.stringify(foe), 'on page', JSON.stringify(sc), 'foe hp', JSON.stringify(hp0));
  if (foe && sc.front && sc.x > 0 && sc.x < vw.width) {
    // A finger a little off them still counts.
    await tap(sc.x + 12, sc.y - 10);
    await wait(800);
    const s1 = await st();
    console.log('foe: tap', JSON.stringify(s1.tap));
    let landed = false;
    for (let i = 0; i < 30; i++) {
      await wait(1000);
      const hp = await p.evaluate((id) => { const G = window.__pw.game, s = G.snaps[G.snaps.length - 1], q = s.players.get(id); return q ? q[6] : -1; }, foe.id);
      const s = await st();
      if (i % 3 === 0) console.log(`foe t=${i + 1}s me ${s.x},${s.z} foe hp ${hp} target ${s.target} swings ${s.swingN}`);
      if (i === 5) await p.screenshot({ path: `${OUT}/tap-foe.png` });
      const h0 = hp0.find((q) => q[0] === foe.id);
      if (hp >= 0 && h0 && hp < h0[1]) { landed = true; console.log(`foe: blows landed (${h0[1]} -> ${hp}) after ${i + 1}s`); break; }
    }
    results.foe = s1.tap && s1.tap.id === foe.id && landed;
  } else { console.log('foe: not on the page to tap'); results.foe = false; }
}

// ---- crate ----
if (want('crate')) {
  await fresh();
  await dev({ away: 'foes' });
  const C = await p.evaluate(() => {
    const G = window.__pw.game, W = G.world, P = G.pred;
    let best = null, bd = 1e9;
    W.pieces.forEach((q, i) => { if (q.k === 'crate' && W.alive[i] && !q.fixed) { const d = Math.hypot(q.x - P.x, q.z - P.z); if (d < bd) { bd = d; best = { id: i, x: q.x, y: q.y, z: q.z, sy: q.sy, sz: q.sz }; } } });
    return best;
  });
  if (C) {
    // Stood 6 m off it (on its +z side), facing it.
    const sx = C.x, sz = C.z + C.sz / 2 + 6;
    await dev({ x: sx, z: sz, y: (await ground(sx, sz)) + 0.6 });
    await wait(1500);
    await p.evaluate(() => { const G = window.__pw.game; G.yaw = 0; G.pitch = -0.04; });
    await wait(1200);
    const sc = await onPage(C.x, C.y + C.sy / 2, C.z);
    console.log('crate:', JSON.stringify(C), 'me', JSON.stringify(await st()), 'on page', JSON.stringify(sc), 'in the way', JSON.stringify(await p.evaluate((C) => {
      const G = window.__pw.game, o = G.r.camera.position, dx = C.x - o.x, dy = C.y + C.sy / 2 - o.y, dz = C.z - o.z, D = Math.hypot(dx, dy, dz);
      const h = G.world.raycast(o.x, o.y, o.z, dx / D, dy / D, dz / D, D + 2); return h && { kind: h.kind, id: h.id, t: +h.t.toFixed(2), D: +D.toFixed(2), k: h.kind === 'piece' ? G.world.pieces[h.id].k : '' };
    }, C)));
    await tap(sc.x, sc.y);
    await wait(800);
    const s1 = await st();
    console.log('crate: tapped crate', C.id, 'picked', JSON.stringify(s1.tap));
    let broke = false;
    const hp0 = await p.evaluate((id) => window.__pw.game.world.hp[id], C.id);
    for (let i = 0; i < 45; i++) {
      await wait(1000);
      if (!(await p.evaluate((id) => window.__pw.game.world.alive[id], C.id))) { broke = true; console.log(`crate: SMASHED after ${i + 1}s`); break; }
      if (i % 3 === 0) console.log(`crate t=${i + 1}s`, JSON.stringify(await st()), JSON.stringify(await p.evaluate((id) => { const G = window.__pw.game, K = G.kidGloves, W = G.world, q = W.pieces[id], P = G.pred; return { piece: K.piece, hp: W.hp[id], phase: G.g && G.g[2], d: +Math.hypot(Math.max(q.x - q.sx / 2, Math.min(P.x, q.x + q.sx / 2)) - P.x, Math.max(q.z - q.sz / 2, Math.min(P.z, q.z + q.sz / 2)) - P.z).toFixed(2), pitch: +G.pitch.toFixed(2) }; }, C.id)));
    }
    const hp1 = await p.evaluate((id) => window.__pw.game.world.hp[id], C.id);
    if (!broke) console.log(`crate: not smashed yet, hp ${hp0} -> ${hp1} (headless swings come slowly)`);
    results.crate = !!s1.tap && s1.tap.piece === C.id && (broke || hp1 < hp0);
    for (let i = 0; i < 10; i++) { await wait(1000); if (!(await st()).tap) break; }
  } else { console.log('crate: none on this map'); }
}

// ---- river ----
if (process.env.MODE === 'conquest' && want('river')) {
  await fresh();
  await dev({ away: 'foes' });
  let R = await p.evaluate(() => {
    const G = window.__pw.game, K = G.kidGloves, W = G.world;
    for (const b of W.map.bridges || []) {
      if (K.bank(b.x, b.z0 - 2) === 0 || K.bank(b.x, b.z1 + 2) === 0) continue;
      for (const off of [14, -14, 10, -10, 18, -18]) {
        const x = b.x + off, zm = (b.z0 + b.z1) / 2;
        if (!W.deep(x, zm)) continue;
        let za = zm, zb = zm;
        while (W.deep(x, za) && za > zm - 40) za -= 0.5;
        while (W.deep(x, zb) && zb < zm + 40) zb += 0.5;
        if (K.bank(x, za - 3) === K.bank(x, zb + 3) || K.bank(x, za - 3) === 0 || K.bank(x, zb + 3) === 0) continue;
        return { bx: b.x, x, zm, za: za - 3, zb: zb + 4, level: W.water.level, ga: W.ground(x, za - 3), gb: W.ground(x, zb + 4) };
      }
    }
    return { none: true, bridges: (W.map.bridges || []).map((b) => ({ x: +b.x.toFixed(1), z0: +b.z0.toFixed(1), z1: +b.z1.toFixed(1), ends: [K.bank(b.x, b.z0 - 2), K.bank(b.x, b.z1 + 2)], midDeep: [14, -14].map((o) => W.deep(b.x + o, (b.z0 + b.z1) / 2)) })) };
  });
  console.log('river: test spot', JSON.stringify(R));
  if (R && R.none) R = null;
  if (R) {
    await dev({ x: R.x, z: R.za, y: R.ga + 0.6 });
    await wait(1500);
    await p.evaluate(() => { const G = window.__pw.game; G.yaw = Math.PI; G.pitch = -0.04; }); // (facing over the river)
    await wait(1500);
    const sw = await onPage(R.x, R.level, R.zm);
    await tap(sw.x, sw.y);
    await wait(800);
    const w1 = await p.evaluate(() => { const G = window.__pw.game, K = G.kidGloves, t = K.tap; return t && { x: t.x, z: t.z, deep: G.world.deep(t.x, t.z), bank: K.bank(t.x, t.z), mine: K.bank(G.pred.x, G.pred.z) }; });
    console.log('river: a tap on the water picked', JSON.stringify(w1));
    for (let i = 0; i < 12; i++) { await wait(1000); if (!(await st()).tap) break; }
    await p.evaluate(() => { const G = window.__pw.game; G.yaw = Math.PI; }); await wait(1200);
    const sb = await onPage(R.x, R.gb, R.zb);
    await tap(sb.x, sb.y);
    await wait(1000);
    const b1 = await p.evaluate(() => { const G = window.__pw.game, K = G.kidGloves, t = K.tap, P = G.pred; return t && { x: +t.x.toFixed(1), z: +t.z.toFixed(1), bank: K.bank(t.x, t.z), mine: K.bank(P.x, P.z), hop: t.hop && { x: t.hop.from.x, z: +t.hop.from.z.toFixed(1), bridge: t.hop.b.x }, path: t.path ? t.path.length : -1 }; });
    console.log('river: a tap on the far bank picked', JSON.stringify(b1));
    await p.screenshot({ path: `${OUT}/tap-river.png` });
    let wet = false, crossed = false, closer = 0;
    const d0 = b1 && b1.hop ? await p.evaluate((h) => Math.hypot(window.__pw.game.pred.x - h.x, window.__pw.game.pred.z - h.z), b1.hop) : 0;
    for (let i = 0; i < 45; i++) {
      await wait(1000);
      const r = await p.evaluate(() => { const G = window.__pw.game, K = G.kidGloves, P = G.pred; return P && { x: P.x, z: P.z, y: +P.y.toFixed(2), bank: K.bank(P.x, P.z), deep: G.world.deep(P.x, P.z) && P.y < G.world.water.level, tap: !!K.tap, gone: K.tapGone, hop: K.tap && K.tap.hop && { to: [K.tap.hop.to.x, +K.tap.hop.to.z.toFixed(1)], on: K.tap.hop.on } }; });
      if (!r) break;
      if (r.deep) wet = true;
      if (b1 && r.bank === b1.bank) { crossed = true; console.log(`river: CROSSED after ${i + 1}s, at ${r.x.toFixed(1)},${r.z.toFixed(1)}`); break; }
      if (b1 && b1.hop) closer = d0 - Math.hypot(r.x - b1.hop.x, r.z - b1.hop.z);
      if (i % 5 === 0 || !r.tap) console.log(`river t=${i + 1}s at ${r.x.toFixed(1)},${r.z.toFixed(1)} y ${r.y} bank ${r.bank} tap ${r.tap} hop ${JSON.stringify(r.hop)} ended: ${r.gone}`);
      if (!r.tap) {
        await p.screenshot({ path: `${OUT}/tap-river-end.png` });
        console.log('river: what is round the kid:', JSON.stringify(await p.evaluate(() => {
          const G = window.__pw.game, W = G.world, P = G.pred, out = [];
          W.pieces.forEach((q, i) => { if (W.alive[i] && Math.abs(q.x - P.x) < q.sx / 2 + 2 && Math.abs(q.z - P.z) < q.sz / 2 + 2) out.push([q.k, +q.x.toFixed(1), +q.y.toFixed(1), +q.z.toFixed(1), q.sx, q.sy, q.sz]); });
          const trees = (W.circlesIn(P.x - 2, P.z - 2, P.x + 2, P.z + 2) || []).map((i) => { const c = W.circles[i]; return [+c.x.toFixed(1), +c.z.toFixed(1), c.r, c.y0, c.y1]; });
          return { me: [+P.x.toFixed(2), +P.y.toFixed(2), +P.z.toFixed(2)], yaw: +G.yaw.toFixed(2), pieces: out, trees, ground: +W.ground(P.x, P.z).toFixed(2) };
        })));
        break;
      }
    }
    console.log(`river: crossed ${crossed}, went into deep water ${wet}, got ${closer.toFixed(1)} m closer to the bridge`);
    results.river = !!w1 && !w1.deep && w1.bank === w1.mine && !!b1 && !!b1.hop && !wet && (crossed || closer > 3);
  } else results.river = false;
}

// ---- fuzz ----
if (want('fuzz')) {
  await fresh();
  const rnd = (a, b) => a + Math.random() * (b - a);
  for (let i = 0; i < 24; i++) {
    // (Clear of Menu, top left, and Cheer, bottom right.)
    const x = rnd(0.1, 0.85) * vw.width, y = rnd(0.14, 0.85) * vw.height, kind = i % 3;
    if (kind === 0) await tap(x, y);
    else if (kind === 1) { await touch('touchStart', [{ x, y, id: 3 }]); await wait(700); await touch('touchEnd', []); }
    else { await touch('touchStart', [{ x, y, id: 4 }]); for (let k = 1; k <= 5; k++) { await touch('touchMove', [{ x: x + k * 25, y: y - k * 10, id: 4 }]); await wait(60); } await touch('touchEnd', []); }
    await wait(300);
    if (i === 8) { await dev({ hurt: 999 }); await wait(600); console.log('fuzz: knocked down', JSON.stringify(await p.evaluate(() => { const P = window.__pw.game.pred; return P && { down: !!P.down }; }))); }
    if (i === 14) { await dev({ hurt: 999 }); await wait(500); console.log('fuzz: knocked out?', await p.evaluate(() => !window.__pw.game.pred)); await wait(7000); }
  }
  await wait(2000);
  // (A throw in the game's frame stops the frames: the last one would be long ago.)
  // (A throw in the game's frame stops the frames for good: still the same last frame 5 s on means frozen.)
  const fa = await p.evaluate(() => window.__pw.game.frameAt);
  await wait(5000);
  const fb = await p.evaluate(() => window.__pw.game.frameAt);
  const since = await p.evaluate(() => performance.now() - window.__pw.game.frameAt);
  console.log('fuzz: state', JSON.stringify(await p.evaluate(() => { const G = window.__pw.game; return { active: G.active, phase: G.g && G.g[2], screens: [...document.querySelectorAll('section.screen, .overlay')].filter((e) => !e.hidden).map((e) => e.id) }; })));
  await p.screenshot({ path: `${OUT}/tap-fuzz.png` });
  const alive = await p.evaluate(() => !!window.__pw.game.pred);
  console.log(`fuzz: last frame ${since.toFixed(0)} ms ago, frames moving on ${fb > fa}, back up ${alive}`);
  results.fuzz = fb > fa;
}

const seen = await p.evaluate(() => window.__stickSeen);
console.log('stick shown at any time:', seen);
results.noStick = !seen;
console.log('RESULTS', JSON.stringify(results));
console.log('errors:', errs.join(' | ') || 'none');
await browser.close();
