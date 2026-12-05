// Quick battle, then hop near the gate to watch the bots fight.
import { chromium } from '/home/jake/bin/portal-edits/node_modules/playwright-core/index.mjs';
const OUT = '/tmp/claude-1000/-home-jake/7b43e590-d98c-46c3-8c62-b0707f179015/scratchpad/p2';
const browser = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const logs = [];
p.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message));
p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') logs.push(m.type() + ': ' + m.text()); });
await p.goto('http://localhost:3018/');
await p.waitForFunction(() => document.querySelector('#loading').classList.contains('gone'), null, { timeout: 60000 });
await p.click('#btn-quick'); await p.click('#btn-mu-go');
await p.waitForFunction(() => window.__pw && window.__pw.game.active && window.__pw.game.pred, null, { timeout: 30000 });
await p.evaluate(() => { window.__pw.input.locked = true; });
// Wait for the live phase (8 s prep) then jump to the field in front of the gate.
await p.waitForFunction(() => window.__pw.game.g && window.__pw.game.g[2] === 'live', null, { timeout: 20000 });
await p.waitForTimeout(9000);
await p.evaluate(() => window.__pw.net.send({ t: 'dev', x: 3, z: 6, y: 4 }));
await p.waitForTimeout(1500);
await p.evaluate(() => { window.__pw.game.yaw = 0.15; window.__pw.game.pitch = -0.05; });
await p.waitForTimeout(800);
await p.screenshot({ path: OUT + '-a.png' });
await p.waitForTimeout(2500);
await p.screenshot({ path: OUT + '-b.png' });
// Into the yard to look at the banner and huts.
await p.evaluate(() => window.__pw.net.send({ t: 'dev', x: -4, z: -12, y: 4 }));
await p.waitForTimeout(1500);
await p.evaluate(() => { window.__pw.game.yaw = 0.3; window.__pw.game.pitch = 0.05; });
await p.waitForTimeout(800);
await p.screenshot({ path: OUT + '-c.png' });
const st = await p.evaluate(() => { const g = window.__pw.game; return { g: g.g, hp: g.self && g.self.hp, alive: g.self && g.self.alive, avatars: window.__pw.renderer.avatars.size, broken: [...window.__pw.world.alive].filter((a) => !a).length }; });
console.log(JSON.stringify(st));
console.log(logs.slice(0, 20).join('\n'));
await browser.close();
