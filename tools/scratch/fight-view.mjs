import { chromium } from '/home/jake/bin/portal-edits/node_modules/playwright-core/index.mjs';
const OUT = '/tmp/claude-1000/-home-jake/7b43e590-d98c-46c3-8c62-b0707f179015/scratchpad/fight';
const browser = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
const p = await browser.newPage({ viewport: { width: 1000, height: 562 } });
const errs = [];
p.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message));
p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
await p.goto('http://localhost:3018/', { waitUntil: 'commit' });
await p.waitForFunction(() => document.querySelector('#loading').classList.contains('gone'), null, { timeout: 120000 });
await p.click('#btn-quick'); await p.click('#btn-mu-go');
await p.waitForFunction(() => window.__pw && window.__pw.game.active && window.__pw.game.pred && window.__pw.game.g && window.__pw.game.g[2] === 'live', null, { timeout: 40000 });
await p.evaluate(() => { window.__pw.input.locked = true; });
await p.waitForTimeout(14000);
// Watch from the berm beside the gate, where the fighting is.
await p.evaluate(() => window.__pw.net.send({ t: 'dev', x: 7, z: -3, y: 12 }));
await p.waitForTimeout(1200);
for (let i = 0; i < 4; i++) {
  await p.evaluate(() => {
    const g = window.__pw.game, pr = g.pred; if (!pr) return;
    // Face the nearest creature.
    let best = null, bd = 1e9;
    for (const a of window.__pw.renderer.avatars.values()) { if (!a.group.visible) continue; const d = a.group.position.distanceTo(window.__pw.renderer.camera.position); if (d < bd && d > 2) { bd = d; best = a; } }
    if (best) { g.yaw = Math.atan2(-(best.group.position.x - pr.x), -(best.group.position.z - pr.z)); g.pitch = -0.15; }
  });
  await p.waitForTimeout(900);
  await p.screenshot({ path: `${OUT}-${i}.png` });
}
console.log('errors:', errs.join(' | ') || 'none');
await browser.close();
