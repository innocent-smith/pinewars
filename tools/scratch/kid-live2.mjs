// Kid Gloves, the quieter helps, on a local server (PW_DEV=1; PORT env, default 3118), 2 a side, Kid Gloves on:
//   MODE=siege (default): prints (a screenshot of the golden prints), then as a defender: a broken log by you and the
//     stick let go: is it mended? A friend knocked down beside you: are they got up?
//   MODE=conquest: on a wooden bridge with its rails smashed, stick up straight at the water: do you stay on the deck?
// Usage: [MODE=conquest] node tools/scratch/kid-live2.mjs [outdir]
import { chromium } from '/home/jake/bin/portal-edits/node_modules/playwright-core/index.mjs';
import { mkdirSync } from 'node:fs';
const PORT = process.env.PORT || 3118, OUT = process.argv[2] || '/tmp/kid-out', MODE = process.env.MODE || 'siege';
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
const p = await browser.newPage({ viewport: { width: 800, height: 450 } });
const errs = [];
p.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message));
p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
await p.addInitScript(() => {
  const btn = () => ({ pressed: false, touched: false, value: 0 });
  window.__pad = { id: 'pretend pad', index: 0, connected: true, mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, btn) };
  navigator.getGamepads = () => [window.__pad];
  localStorage.setItem('pw.settings', JSON.stringify({ kid: true, quality: 'low', vol: 0, music: 0 }));
  localStorage.setItem('pw.species', JSON.stringify('wolf'));
  localStorage.setItem('pw.name', JSON.stringify('Kiddo'));
});
await p.goto(`http://localhost:${PORT}/`, { waitUntil: 'commit' });
await p.waitForFunction(() => document.querySelector('#loading').classList.contains('gone'), null, { timeout: 120000 });
await p.click('#btn-create');
await p.waitForSelector('#lobby:not([hidden])');
await p.evaluate(() => window.__pw.net.send({ t: 'settings', size: 2 })); // (the room settings sit behind a gear now)
if (MODE === 'conquest') await p.click('#seg-mode button[data-mode="conquest"]');
await p.waitForTimeout(400);
await p.click('#btn-start');
await p.waitForFunction(() => window.__pw && window.__pw.game.active && window.__pw.game.pred && window.__pw.game.g && window.__pw.game.world.map.id === (location.hash.slice(1) || window.__pw.game.world.map.id), null, { timeout: 90000 });
const dev = (m) => p.evaluate((m) => window.__pw.net.send({ t: 'dev', ...m }), m);
const stick = (x, y) => p.evaluate(([x, y]) => { window.__pad.axes[0] = x; window.__pad.axes[1] = y; }, [x, y]);
const wait = (ms) => p.waitForTimeout(ms);
const me = () => p.evaluate(() => { const G = window.__pw.game, P = G.pred; return P && { x: +P.x.toFixed(2), y: +P.y.toFixed(2), z: +P.z.toFixed(2), yaw: +G.yaw.toFixed(2), build: P.build, help: P.help, team: G.myTeam(), alive: !!G.self?.alive, map: G.world.map.id, phase: G.g[2] }; });
await dev({ live: true });
await wait(1500);
console.log('start', JSON.stringify(await me()));

if (MODE === 'siege') {
  // ---- prints: stick up for a moment toward the outpost, then a look ----
  await dev({ away: 'foes' });
  await stick(0, -1); await wait(2500); await stick(0, 0); await wait(300);
  await p.screenshot({ path: `${OUT}/prints.png` });
  // ---- mend: to the defending side, by a log of the palisade, which then breaks ----
  await p.evaluate(() => window.__pw.net.send({ t: 'switch', team: 1, sp: 'wolf' }));
  await p.waitForFunction(() => window.__pw.game.myTeam() === 1 && window.__pw.game.pred && window.__pw.game.self?.alive, null, { timeout: 60000 });
  await dev({ away: 'foes' }); // (not `live`: in a live round that ends it)
  const log = await p.evaluate(() => {
    const w = window.__pw.game.world; let best = -1, bd = 1e9;
    w.pieces.forEach((q, i) => { if (q.wall && q.k === 'log' && w.alive[i]) { const d = Math.hypot(q.x - 8, q.z + 9.5); if (d < bd) { bd = d; best = i; } } });
    const q = w.pieces[best]; return { id: best, x: q.x, z: q.z, y: q.y };
  });
  // Stand just inside it, facing away (into the yard), and let go of the stick.
  await dev({ x: log.x, z: log.z - 1.6, y: log.y + 1 });
  await wait(1200);
  await p.evaluate(() => { window.__pw.game.yaw = Math.PI; });
  await dev({ piece: log.id });
  await wait(600);
  const before = await p.evaluate((id) => [window.__pw.game.world.alive[id], window.__pw.game.world.hp[id]], log.id);
  let mended = false, building = 0;
  for (let i = 0; i < 12; i++) {
    await wait(700);
    const s = await me();
    if (s.build >= 0) building++;
    const now = await p.evaluate((id) => [window.__pw.game.world.alive[id], window.__pw.game.world.hp[id]], log.id);
    if (now[0]) { mended = true; console.log(`mend: the log is back up after ~${((i + 1) * 0.7).toFixed(1)} s (was ${JSON.stringify(before)}, now ${JSON.stringify(now)}); the kid was seen mending ${building} times`); break; }
  }
  if (!mended) console.log(`mend: NOT back up; steps seen mending ${building}; me ${JSON.stringify(await me())}`);
  await p.screenshot({ path: `${OUT}/mend.png` });
  // ---- help: a friend knocked down beside you ----
  await dev({ x: 0, z: -21, y: 7 });
  await wait(1200);
  await dev({ near: 'mate', d: 1.4, ang: 2.2, down: true, still: true });
  let up = false, helping = 0;
  for (let i = 0; i < 14; i++) {
    await wait(600);
    const s = await me();
    if (s.help) helping++;
    const mate = await p.evaluate(() => { const G = window.__pw.game, s = G.snaps[G.snaps.length - 1]; const q = [...s.players.values()].find((q) => q[11] === G.myTeam() && q[0] !== G.me); return q && { flags: q[7], hp: q[6] }; });
    if (mate && !(mate.flags & 2048) && (mate.flags & 1)) { up = helping > 0; console.log(`help: friend back up after ~${((i + 1) * 0.6).toFixed(1)} s (helping seen ${helping} times)`); break; }
  }
  if (!up) console.log(`help: friend NOT got up by the kid (helping seen ${helping}); me ${JSON.stringify(await me())}`);
} else {
  // ---- bridge: the wooden one at x = +47, rails near the middle smashed ----
  const b = await p.evaluate(() => { const m = window.__pw.game.world.map; return m.bridges.map((b) => ({ x: b.x, z0: b.z0, z1: b.z1, w: b.w })); });
  console.log('bridges', JSON.stringify(b));
  const br = b.reduce((a, c) => (c.x > a.x ? c : a));
  const mid = (br.z0 + br.z1) / 2;
  const rails = await p.evaluate(([x, z]) => { const w = window.__pw.game.world; const out = []; w.pieces.forEach((q, i) => { if (!q.fixed && w.alive[i] && Math.abs(q.x - x) < 3.5 && Math.abs(q.z - z) < 4 && q.k !== 'span') out.push([i, q.k]); }); return out; }, [br.x, mid]);
  console.log('breaking', JSON.stringify(rails));
  await dev({ away: 'foes' });
  await dev({ x: br.x, z: mid, y: 2 });
  await wait(1500);
  for (const [id] of rails) await dev({ piece: id });
  await wait(800);
  // Face the water (+x) and keep the way from pulling, then push straight at it.
  await p.evaluate(() => { window.__pw.game.yaw = -Math.PI / 2; window.__pw.game.kidGloves.route = () => null; });
  const a = await me();
  await stick(0, -1); await wait(4000); await stick(0, 0); await wait(800);
  const c = await me();
  console.log(`bridge: from ${a.x},${a.z} (deck x ${br.x} ± ${br.w / 2}) to ${c.x},${c.y},${c.z}, alive ${c.alive}; ${c.alive && Math.abs(c.x - br.x) < br.w / 2 + 0.3 ? 'STAYED ON' : 'WENT OFF'}`);
  await p.screenshot({ path: `${OUT}/bridge.png` });
  // And without Kid Gloves, the same push does go in (so the test can tell).
  await dev({ x: br.x, z: mid, y: 2 });
  await wait(1500);
  await p.evaluate(() => { window.__pw.game.kid = false; window.__pw.input.kid = false; window.__pw.game.yaw = -Math.PI / 2; });
  await stick(0, -1); await wait(2500); await stick(0, 0); await wait(800);
  const d = await me();
  console.log(`bridge, gloves off: ended at ${d && d.x},${d && d.z}, alive ${d && d.alive}`);
}
console.log('errors:', errs.join(' | ') || 'none');
await browser.close();
