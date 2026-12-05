// Drive a real browser through: title -> quick battle -> walk, swing, look around. Screenshots along the way.
import { chromium } from '/home/jake/bin/portal-edits/node_modules/playwright-core/index.mjs';
const OUT = process.env.OUT || '/tmp/claude-1000/-home-jake/7b43e590-d98c-46c3-8c62-b0707f179015/scratchpad/pt';
const URL = process.env.URL || 'http://localhost:3018/';
const W = +(process.env.W || 1280), H = +(process.env.H || 720);
const browser = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
const p = await browser.newPage({ viewport: { width: W, height: H } });
const logs = [];
p.on('console', (m) => { if (m.type() !== 'log' || logs.length < 40) logs.push(m.type() + ': ' + m.text()); });
p.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message + '\n' + (e.stack || '').split('\n').slice(0, 4).join('\n')));
await p.goto(URL);
await p.waitForFunction(() => document.querySelector('#loading').classList.contains('gone'), null, { timeout: 60000 });
await p.waitForTimeout(1500);
await p.screenshot({ path: OUT + '-1-title.png' });
await p.click('#btn-quick'); await p.click('#btn-mu-go');
await p.waitForFunction(() => window.__pw && window.__pw.game.active && window.__pw.game.pred, null, { timeout: 30000 });
await p.waitForTimeout(1500);
await p.screenshot({ path: OUT + '-2-spawn.png' });
// Fake pointer lock: tell the input layer it's locked so mouse buttons count.
await p.evaluate(() => { const i = window.__pw.input; i.locked = true; });
// Walk toward the fort for a while (prep keeps attackers at camp; defenders free).
await p.keyboard.down('KeyW');
await p.waitForTimeout(3500);
await p.keyboard.up('KeyW');
await p.screenshot({ path: OUT + '-3-walk.png' });
const info = await p.evaluate(() => { const g = window.__pw.game; return { me: g.me, team: g.myTeam(), pred: g.pred && { x: g.pred.x.toFixed(1), y: g.pred.y.toFixed(1), z: g.pred.z.toFixed(1), sp: g.pred.species }, phase: g.g, avatars: window.__pw.renderer.avatars.size, pending: g.pending.length }; });
console.log(JSON.stringify(info));
await p.mouse.down(); await p.waitForTimeout(400); await p.mouse.up();
await p.waitForTimeout(100);
await p.screenshot({ path: OUT + '-4-swing.png' });
await p.waitForTimeout(8000);
await p.screenshot({ path: OUT + '-5-later.png' });
console.log(logs.join('\n'));
await browser.close();
