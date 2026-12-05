// Close look at pieces falling: break palisade logs in front of the camera with the fall slowed 4x.
import { chromium } from '/home/jake/bin/portal-edits/node_modules/playwright-core/index.mjs';
const OUT = '/tmp/claude-1000/-home-jake/7b43e590-d98c-46c3-8c62-b0707f179015/scratchpad/c2';
const browser = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await browser.newPage({ viewport: { width: 900, height: 506 } });
p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
await p.goto('http://localhost:3018/', { waitUntil: 'commit' });
await p.waitForFunction(() => document.querySelector('#loading').classList.contains('gone'), null, { timeout: 120000 });
await p.click('#btn-quick'); await p.click('#btn-mu-go');
await p.waitForFunction(() => window.__pw && window.__pw.game.active && window.__pw.game.pred && window.__pw.game.g && window.__pw.game.g[2] === 'live', null, { timeout: 40000 });
await p.evaluate(() => { window.__pw.input.locked = true; document.querySelector('#hud').style.opacity = 0; document.querySelector('#viewmodel')?.remove?.(); });
const SX = +(process.env.SX ?? -9), SZ = +(process.env.SZ ?? 1);
await p.evaluate(([x, z]) => window.__pw.net.send({ t: 'dev', x, z, y: 12 }), [SX, SZ]);
await p.waitForTimeout(1800);
const info = await p.evaluate(() => {
  const w = window.__pw.world, g = window.__pw.game;
  const me = g.pred;
  // The nearest few wall logs in front of us.
  const logs = w.pieces.filter((q) => q.k === 'log' && w.alive[q.id]).map((q) => [q, Math.hypot(q.x - me.x, q.z - me.z)]).sort((a, b) => a[1] - b[1]).slice(0, 3).map(([q]) => q);
  const c = logs[0];
  g.yaw = Math.atan2(-(c.x - me.x), -(c.z - me.z));
  g.pitch = 0.05;
  // Slow the fall down so the frames catch it.
  const pr = window.__pw.renderer.pieces, up = pr.update.bind(pr);
  pr.update = (dt) => up(dt * +(new URLSearchParams(location.search).get('slow') || 1));
  return { logs: logs.map((q) => q.id), at: [me.x.toFixed(1), me.z.toFixed(1)], log: [c.x, c.y, c.z, c.sy] };
});
console.log(JSON.stringify(info));
await p.waitForTimeout(500);
await p.screenshot({ path: OUT + '-0.png' });
for (const id of info.logs) await p.evaluate(([id, hz]) => { const q = window.__pw.world.pieces[id]; const me = window.__pw.game.pred; window.__pw.net.send({ t: 'dev', piece: id, hx: q.x, hz: q.z + hz }); }, [id, +(process.env.HZ || 0.6)]);
for (let i = 1; i <= 5; i++) { await p.waitForTimeout(+(process.env.STEP || 250)); await p.screenshot({ path: OUT + '-' + i + '.png' }); console.log(i, await p.evaluate(() => [window.__pw.renderer.t.toFixed(2), [...window.__pw.renderer.pieces.falling.values()].map((f) => f.t.toFixed(2)).join(',')].join(' '))); }
await browser.close();
