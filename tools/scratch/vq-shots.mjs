// Pictures of the world from set places, for comparing one build's look with another's.
// node tools/scratch/vq-shots.mjs <tag> [siege|conquest] [spots,comma,list]
// Starts a server of its own (PORT, default 3141) and stops it after. Writes OUT/<tag>-<mode>-<spot>.png.
// PW_CORE names a playwright-core to use (default: the one on Jake's box); CHROME a browser, if not Playwright's own.
const core = process.env.PW_CORE || '/home/jake/bin/portal-edits/node_modules/playwright-core/index.mjs';
const { chromium } = await import(core);
import { spawn } from 'node:child_process';
const [,, tag = 'x', mode = 'siege', only = ''] = process.argv;
const PORT = process.env.PORT || 3141, OUT = process.env.OUT || 'tools/scratch/out';
const W = +(process.env.W || 1600), H = +(process.env.H || 900);
const srv = spawn('node', ['server/index.js'], { cwd: new URL('../..', import.meta.url).pathname, env: { ...process.env, PORT, PW_DEV: '1' } });
await new Promise((r) => srv.stdout.on('data', (d) => /listening/.test(d) && r()));
process.on('uncaughtException', (e) => { console.log('TEST ERROR', e.message.slice(0, 600)); srv.kill('SIGKILL'); process.exit(1); });
// FPS=1: no pictures; the browser is let run as fast as it can and each spot's frame rate is counted instead.
const FPS = !!process.env.FPS;
const b = await chromium.launch({ ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}), args: FPS ? ['--disable-gpu-vsync', '--disable-frame-rate-limit'] : [] });
const p = await b.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: +(process.env.DSF || 1) });
const errs = [];
p.on('pageerror', (e) => errs.push('PAGE ' + e.message));
p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
await p.addInitScript(([q, sp]) => { localStorage.setItem('pw.settings', JSON.stringify({ quality: q })); localStorage.setItem('pw.species', JSON.stringify(sp)); }, [process.env.Q || 'high', process.env.SP || 'wolf']);
await p.goto(`http://localhost:${PORT}/`, { waitUntil: 'commit' });
await p.waitForFunction(() => document.querySelector('#loading')?.classList.contains('gone'), null, { timeout: 120000 });
await p.click('#btn-quick');
if (mode === 'conquest') await p.click('#mu-mode button[data-mode="conquest"]');
await p.click('#btn-mu-go');
await p.waitForFunction((m) => window.__pw.game.active && window.__pw.game.pred && (m !== 'conquest' || window.__pw.world.map.id === 'brackenford'), mode, { timeout: 120000 });
await p.waitForTimeout(3500);
// Everyone else out of the picture, the weather fair, the hour fixed, and no stepping the picture down.
await p.evaluate(([tod, wx]) => {
  const r = window.__pw.renderer; r.keepShadows = true;
  window.__pw.net.send({ t: 'dev', x: 60, z: 60, away: 'all' });
  r.setTimeOfDay(+tod, true); r.setWeather(wx);
  document.querySelectorAll('#hud').forEach((e) => { e.style.visibility = 'hidden'; });
  const orig = r.render.bind(r);
  r.render = (dt, vm) => { for (const a of r.avatars.values()) a.group.visible = !!window.__showAvatars; if (window.__view) { window.__view(); return orig(dt, false); } return orig(dt, vm); };
}, [process.env.TOD || 0, process.env.WX || 'fair']);
// [name, camera x, y, z, look at x, y, z]; a negative camera height is that far above the ground there.
const ALL = {
  siege: [
    // The ground and what grows on it.
    ['meadow', -14, -1.6, 40, -22, 0.4, 20],
    ['meadow-low', 16, -0.55, 40, 22, 0.3, 30],
    ['turf-down', -18, -1.6, 36, -19.2, 0, 34.2],
    ['grass-near', 16.5, -1.3, 41, 18.6, 0, 37.4],
    ['grass-long', 11, -1.6, 47, 24, 0.4, 24],
    ['road', 1.2, -1.6, 38, 0, 0.2, 22],
    ['road-down', 2.6, -1.5, 33, 1.2, 0, 31.6],
    ['bank', 22, -1.6, 2, 12, 2, -6],
    // Scenery.
    ['gate', 0, -1.7, 6, 0, 1.6, -6],
    ['gate-close', 3.2, -1.6, -1.2, 0.6, 1.4, -6],
    ['wall', 14, -1.7, 3.5, 9, 1.6, -6],
    ['tower', -9, -1.7, 1, -4.4, 4.2, -7.5],
    ['yard', 0, -1.7, -9.5, -6, 0.6, -18],
    ['hut', -6, -1.7, -24, -13, 1.2, -28],
    ['lodge', -22, -1.7, 21.5, -27.5, 1.2, 14],
    ['well', 23.2, -1.9, 21.4, 28, 1.4, 16],
    ['stakes', -4.2, -1.5, 11, -7, 0.5, 8],
    ['logpile', 16.4, -1.3, 22.2, 13, 0.6, 19],
    ['hay', 2.6, -1.2, 16.6, 0, 0.5, 14],
    ['crates', -2.4, -1.5, -12.0, -5.5, 0.5, -15],
    ['roofs', -2, -3.4, -18, -11, 2.6, -27],
    ['camp', 5, -1.7, 47, -2, 1, 57],
    ['pine', -40, -1.7, 34, -46, 3.2, 28],
    ['rock', 19, -1.4, 24, 21, 0.4, 21],
    ['over', 30, 26, 44, 0, 3, -8],
  ],
  conquest: [
    ['meadow', -14, -1.6, 44, -30, 0.4, 20],
    ['bank', -20, -1.7, 18, 0, 0, 5],
    ['water', 9, -1.3, 13, 2, -0.6, 6],
    ['stone-bridge', 9, 1.2, 13, 0, 0.2, 7],
    ['wood-bridge', -38, 2.2, 13, -47, 0, -4],
    ['mill', -30, 3, 0, -39, 1, 6],
    ['millyard', -36, -1.7, 15.5, -39, 0.8, 9],
    ['cave', 36, -1.7, 48, 35, 1.5, 34],
    ['shrine', 5.5, -1.6, 6.5, 0, 1.2, 0],
    ['weir', 52, -1.7, 12, 60, -1, 4],
    ['camp', 3, -1.7, 53, -1, 1.2, 64],
    ['sign', 3.5, -1.7, 47.6, 4.5, 1.7, 50.5],
    ['oak', -9, -1.7, 9, 0, 3.5, 0],
    ['over', 0, 60, 70, 0, 0, 0],
  ],
}[mode];
// Close looks at one willow of each sort (plain, with a door, with a swing), found by the rule the page draws them by.
// (PICK=n takes the n-th of each sort instead of the first.)
if (mode === 'conquest') {
  const trees = await p.evaluate(() => window.__pw.world.map.trees.map((t) => [t.x, t.z, t.s, t.kind || '']));
  const want = { willow: [0, 0.56], 'willow-door': [0.56, 0.78], 'willow-swing': [0.78, 1] };
  for (const [name, [lo, hi]] of Object.entries(want)) {
    const pick = trees.map((t, i) => [t, i]).filter(([t, i]) => { const h = ((i * 2654435761) >>> 0) / 4294967296; return t[3] === 'willow' && h >= lo && h < hi; })[+(process.env.PICK || 0)];
    if (!pick) continue;
    const [[x, z, s], i] = pick, a = (i * 2.3) % 6.28;
    ALL.push([name, x + Math.sin(a) * 8.5 * s, -2.2, z + Math.cos(a) * 8.5 * s, x, 2.9 * s, z]);
    ALL.push([name + '-close', x + Math.sin(a + 0.12) * 4.4 * s, -1.5, z + Math.cos(a + 0.12) * 4.4 * s, x, 1.2 * s, z]);
    ALL.push([name + '-front', x + Math.sin(a - 0.2) * 9 * s, -2.0, z + Math.cos(a - 0.2) * 9 * s, x, 2.4 * s, z]);
    ALL.push([name + '-side', x + Math.sin(a + 1.9) * 8.5 * s, -2.2, z + Math.cos(a + 1.9) * 8.5 * s, x, 2.9 * s, z]);
  }
}
// Close looks at the stonework: each shrine column and fallen wall, a heron, and the stone bridge's parapet from its deck.
if (mode === 'conquest') {
  const pcs = await p.evaluate(() => ({ list: window.__pw.world.map.pieces.filter((q) => ['pillar', 'ruin', 'parapet'].includes(q.k)).map((q) => [q.k, q.x, q.y, q.z, q.sx, q.sy, q.sz]), herons: window.__pw.world.map.herons || [] }));
  pcs.list.filter((q) => q[0] === 'pillar').forEach(([, x, y, z, sx, sy], i) => ALL.push([`pillar-${i}`, x + 2.3 + sy * 0.5, -1.6, z + 1.6 + sy * 0.4, x, sy * 0.52, z]));
  pcs.list.filter((q) => q[0] === 'ruin').forEach(([, x, y, z, sx, sy, sz], i) => ALL.push([`ruin-${i}`, x + (sz > sx ? 3.6 : 1.4), -1.5, z + (sz > sx ? 1.2 : 3.4), x, sy * 0.45, z]));
  pcs.herons.forEach((h, i) => ALL.push([`heron-${i}`, h.x + Math.sin(h.face) * 3.4 + 1.2, -1.5, h.z + Math.cos(h.face) * 3.4 + 1.0, h.x, 1.35, h.z]));
  const par = pcs.list.filter((q) => q[0] === 'parapet')[0];
  if (par) {
    const [, x, y, z, sx, sy, sz] = par, top = y + 0.05;
    ALL.push(['parapet', x + 1.5, top + 1.5, z - sz / 2 + 0.6, x - 0.1, top + 0.45, z - sz / 2 + 3.6]);
    ALL.push(['parapet-end', x + 2.6, top + 1.7, z - sz / 2 - 2.4, x, top + 0.5, z - sz / 2 + 0.4]);
  }
}
// The valley folk's own things (dressing.js says where it put them): the first of each sort, from the front.
{
  const marks = await p.evaluate(() => window.__pw.renderer.scene.getObjectByName('folk')?.userData.marks || []);
  const seen = {};
  for (const [what, x, z, turn] of marks) {
    const n = (seen[what] = (seen[what] || 0) + 1); if (n > 2) continue;
    const d = what === 'toadhouse' ? 2.6 : what === 'washing' ? 4.2 : 3.6, h = what === 'toadhouse' ? 0.6 : 1.3;
    ALL.push([`${what}-${n - 1}`, x + Math.sin(turn + 0.35) * d, -1.35, z + Math.cos(turn + 0.35) * d, x, h, z]);
  }
}
// Close looks at the first camp fire and the first two lantern posts (wherever this map has them).
{
  const f = await p.evaluate(() => ({ camp: (window.__pw.renderer.camps || [])[0]?.spot, lamps: (window.__pw.renderer.torches || []).slice(0, 2).map((t) => [t.position.x, t.position.y, t.position.z]) }));
  if (f.camp) { const [x, y, z] = f.camp; ALL.push(['campfire', x + 2.3, y + 1.15, z - 2.5, x, y + 0.25, z]); ALL.push(['campfire-wide', x - 3.4, y + 1.5, z - 4.6, x, y + 0.3, z]); }
  f.lamps.forEach(([x, y, z], i) => ALL.push([`lantern-${i}`, x + (x > 0 ? -2.0 : 2.0), y + 0.1, z + 2.6, x, y - 0.55, z]));
}
// SPOTS_OUT=file writes every spot as worked out here; SPOTS_IN=file uses that list instead, so an older build
// (which has no lantern posts or toadstool houses to find) is photographed from the very same places.
if (process.env.SPOTS_OUT) (await import('node:fs')).writeFileSync(process.env.SPOTS_OUT, JSON.stringify(ALL));
if (process.env.SPOTS_IN) { ALL.length = 0; ALL.push(...JSON.parse((await import('node:fs')).readFileSync(process.env.SPOTS_IN, 'utf8'))); }
// PRE=script runs that in the page first (say, to thin the turf as a slow machine would have it).
if (process.env.PRE) console.log('pre', JSON.stringify(await p.evaluate(process.env.PRE)));
// TURF=file:name lays the turf to one of the layouts in an AB file before the pictures are taken.
if (process.env.TURF) { const [file, nm] = process.env.TURF.split(':'); await p.evaluate((lv) => window.__pw.renderer.setTurf(lv || undefined), JSON.parse((await import('node:fs')).readFileSync(file, 'utf8'))[nm]); }
const SPOTS = ALL.filter((s) => !only || only.split(',').some((o) => s[0] === o || s[0].startsWith(o + '-')));
const frames = (n) => p.evaluate((n) => new Promise((res) => { let i = 0; const f = () => (++i >= n ? res() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
for (const [name, x, y, z, tx, ty, tz] of SPOTS) {
  await p.evaluate(([x, y, z, tx, ty, tz]) => {
    const r = window.__pw.renderer, g = window.__pw.world.ground(x, z);
    const cy = y < 0 ? g - y : y, lookY = y < 0 ? ty + window.__pw.world.ground(tx, tz) : ty;
    window.__view = () => { r.camera.position.set(x, cy, z); r.camera.lookAt(tx, lookY, tz); r.camera.updateMatrixWorld(); };
  }, [x, y, z, tx, ty, tz]);
  await frames(12);
  // AB=file: no pictures. The file names turf layouts ({ name: rings, ... }; null is the game's own), and each spot
  // gets the time a frame takes with each, drawn turn about in short runs within the one page so that whatever else
  // the machine is doing falls on all alike. The middle run's time is given, in ms.
  // REP=n draws each layout n times over (default 1), and the time given is then one drawing's share of what the
  // layout adds to a frame with no turf: a small cost made large enough to stand clear of a busy machine's noise.
  if (process.env.AB) {
    const sets = JSON.parse((await import('node:fs')).readFileSync(process.env.AB, 'utf8'));
    const out = await p.evaluate(async ([sets, REP]) => {
      const r = window.__pw.renderer, gl = r.renderer.getContext(), px = new Uint8Array(4), names = Object.keys(sets);
      // (A build from before the turf was laid in tiles has one mesh and no way to lay another: that one is timed as it is.)
      const was = !r.setTurf && r.turf;
      if (was) { const g = new r.scene.constructor(); r.scene.remove(was); g.add(was); for (let i = 1; i < REP; i++) g.add(was.clone()); r.scene.add(g); r.turf = g; g.userData.place = () => {}; names.length = 0; names.push('as built'); }
      const groups = was ? [r.turf] : names.map((n) => { r.setTurf(sets[n] || undefined); r.turf.userData.place(r.camera); for (const m of [...r.turf.children]) for (let i = 1; i < REP; i++) r.turf.add(m.clone()); return r.turf; });
      const bare = { visible: true }; names.push('(no turf)'); groups.push(bare);
      for (const g of groups) if (g !== bare) r.scene.add(g);
      const show = (i) => { groups.forEach((g, j) => { g.visible = i === j; }); r.turf = groups[i] === bare ? null : groups[i]; };
      const sync = () => { for (const g of groups) if (g.children) { const n = g.children.length / REP; g.children.forEach((m, i) => { if (i >= n) m.visible = g.children[i % n].visible; }); } };
      const run = (n) => { for (let i = 0; i < n; i++) { if (r.turf) { r.turf.userData.place(r.camera); sync(); } r.render(0.016, false); } gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); };
      const times = names.map(() => []);
      for (let b = 0; b < 24; b++) {
        for (let k = 0; k < names.length; k++) { const i = (k + b) % names.length; show(i); run(3); const t0 = performance.now(); run(10); times[i].push((performance.now() - t0) / 10); }
        await new Promise((res) => setTimeout(res, 0));
      }
      const info = names.map((n, i) => { show(i); r.render(0.016, false); return r.renderer.info.render.triangles; });
      const laid = (() => { show(0); const t0 = performance.now(); for (let i = 0; i < 2000; i++) r.turf.userData.place(r.camera); return (performance.now() - t0) / 2000; })();
      names.pop(); groups.pop(); show(names.length - 1); groups.slice(0, -1).forEach((g) => r.scene.remove(g));
      if (was) { r.scene.remove(r.turf); r.scene.add(was); r.turf = was; }
      else for (const m of [...r.turf.children].slice(r.turf.children.length / REP)) r.turf.remove(m);
      const mid = (t) => t.sort((a, b) => a - b)[t.length >> 1], none = mid(times[names.length]), tri0 = info[names.length];
      return names.map((n, i) => [n, (mid(times[i]) - none) / REP, (info[i] - tri0) / REP]).concat([['(a frame with no turf)', none, tri0], ['(choosing tiles, first layout)', laid, 0]]);
    }, [sets, +(process.env.REP || 1)]);
    console.log('ab', name.padEnd(12), out.map(([n, ms, tris]) => `${n} ${ms.toFixed(3)} ms ${(tris / 1e3).toFixed(0)}K tris`).join(' | '));
    continue;
  }
  if (FPS) { const n = await p.evaluate(() => new Promise((res) => { let i = 0; const t0 = performance.now(); const f = () => { i++; if (performance.now() - t0 >= 3000) res((i * 1000) / (performance.now() - t0)); else requestAnimationFrame(f); }; requestAnimationFrame(f); })); console.log('fps', name, n.toFixed(1), JSON.stringify(await p.evaluate(() => ({ calls: window.__pw.renderer.renderer.info.render.calls, tris: window.__pw.renderer.renderer.info.render.triangles })))); continue; }
  await p.screenshot({ path: `${OUT}/${tag}-${mode}-${name}.png` });
}
console.log('errors', [...new Set(errs)].join(' | ') || 'none', '| shots', SPOTS.length, JSON.stringify(await p.evaluate(() => ({ calls: window.__pw.renderer.renderer.info.render.calls, tris: window.__pw.renderer.renderer.info.render.triangles, shadows: window.__pw.renderer.shadows, sharp: window.__pw.renderer.sharpAt }))));
await b.close(); srv.kill('SIGTERM'); setTimeout(() => process.exit(0), 300);
