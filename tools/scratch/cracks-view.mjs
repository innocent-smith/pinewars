// Damage a row of wall logs by growing amounts to see the cracks; then the same trees calm vs in a gust.
import { chromium } from '/home/jake/bin/portal-edits/node_modules/playwright-core/index.mjs';
const OUT = '/tmp/claude-1000/-home-jake/7b43e590-d98c-46c3-8c62-b0707f179015/scratchpad/cr';
const browser = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await browser.newPage({ viewport: { width: 900, height: 506 } });
p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('CONSOLE', m.text().slice(0, 300)); });
await p.goto('http://localhost:3018/', { waitUntil: 'commit' });
await p.waitForFunction(() => document.querySelector('#loading').classList.contains('gone'), null, { timeout: 120000 });
await p.click('#btn-quick'); await p.click('#btn-mu-go');
await p.waitForFunction(() => window.__pw && window.__pw.game.active && window.__pw.game.pred && window.__pw.game.g && window.__pw.game.g[2] === 'live', null, { timeout: 40000 });
await p.evaluate(() => { window.__pw.input.locked = true; document.querySelector('#hud').style.opacity = 0; });
const SX = +(process.env.SX ?? -9), SZ = +(process.env.SZ ?? 1);
await p.evaluate(([x, z]) => window.__pw.net.send({ t: 'dev', x, z, y: 12 }), [SX, SZ]);
await p.waitForTimeout(1800);
if (process.env.CLOSE) {
  // Step up to about 3 m from the nearest log, on the outside of the wall.
  const to = await p.evaluate(() => {
    const w = window.__pw.world, me = window.__pw.game.pred;
    const c = w.pieces.filter((q) => q.k === 'log' && w.alive[q.id]).sort((a, b) => Math.hypot(a.x - me.x, a.z - me.z) - Math.hypot(b.x - me.x, b.z - me.z))[0];
    const dx = me.x - c.x, dz = me.z - c.z, d = Math.hypot(dx, dz);
    return [c.x + dx / d * 3.2, c.z + dz / d * 3.2];
  });
  await p.evaluate(([x, z]) => window.__pw.net.send({ t: 'dev', x, z, y: 12 }), to);
  await p.waitForTimeout(1500);
}
const info = await p.evaluate(() => {
  const w = window.__pw.world, g = window.__pw.game, me = g.pred;
  const logs = w.pieces.filter((q) => q.k === 'log' && w.alive[q.id]).map((q) => [q, Math.hypot(q.x - me.x, q.z - me.z)]).sort((a, b) => a[1] - b[1]).slice(0, 5).map(([q]) => q);
  const c = logs[0];
  g.yaw = Math.atan2(-(c.x - me.x), -(c.z - me.z)); g.pitch = 0.1;
  return { logs: logs.map((q) => q.id) };
});
const fr = [0.3, 0.45, 0.6, 0.75, 0.9];
for (let i = 0; i < info.logs.length; i++) await p.evaluate(([id, f]) => window.__pw.net.send({ t: 'dev', piece: id, frac: f }), [info.logs[i], fr[i]]);
await p.waitForTimeout(1200);
await p.screenshot({ path: OUT + '-0.png' });
// Trees: look out over the forest, calm then gusting.
await p.evaluate(() => { const g = window.__pw.game; g.yaw += Math.PI; g.pitch = 0.15; });
await p.waitForTimeout(500);
for (const [i, t] of [[1, 140.0], [2, 0]]) {
  const T = await p.evaluate((want) => {
    const f = (t) => Math.max(0, Math.sin(t * 0.21) * 0.65 + Math.sin(t * 0.53 + 1.7) * 0.35) ** 1.5;
    let best = 0, bt = 0;
    for (let t = 30; t < 200; t += 0.05) { const v = f(t); if (want ? v > best : (bt === 0 && v === 0)) { best = v; bt = t; } }
    window.__pw.renderer.t = bt; return [bt, best];
  }, t);
  await p.waitForTimeout(60);
  await p.screenshot({ path: OUT + '-' + i + '.png' });
  console.log('gust frame', i, T);
}
await browser.close();
