import { chromium } from '/home/jake/bin/portal-edits/node_modules/playwright-core/index.mjs';
const browser = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await browser.newPage({ viewport: { width: 1100, height: 760 } });
p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
await p.goto('http://localhost:3018/', { waitUntil: 'commit' });
await p.waitForFunction(() => document.querySelector('#loading').classList.contains('gone'), null, { timeout: 120000 });
await p.fill('#name', 'Jake');
await p.click('#btn-create');
await p.waitForFunction(() => !document.querySelector('#lobby').hidden, null, { timeout: 15000 });
await p.evaluate(() => {
  const me = window.__pw.room.you;
  const roster = [{ id: me, name: 'Jake', team: 0, sp: 'wolf' }, { id: 2, name: 'Bramble', team: 0, sp: 'badger', bot: true }, { id: 3, name: 'Thistle', team: 0, sp: 'mole', bot: true },
    { id: 4, name: 'Hazel', team: 1, sp: 'fox', bot: true }, { id: 5, name: 'Rowan', team: 1, sp: 'hare', bot: true }, { id: 6, name: 'Moss', team: 1, sp: 'wolf', bot: true }];
  const board = [{ id: me, k: 9, d: 4, w: 640, c: 12 }, { id: 2, k: 3, d: 6, w: 2310, c: 4 }, { id: 3, k: 2, d: 5, w: 1890, c: 21 }, { id: 4, k: 7, d: 3, w: 40, c: 0 }, { id: 5, k: 5, d: 8, w: 120, c: 0 }, { id: 6, k: 4, d: 6, w: 300, c: 0 }];
  window.__pw.ui.showResults({ winner: 0, results: [151, -1], best: [100, 55], board, roster }, me);
});
await p.waitForTimeout(500);
await p.screenshot({ path: '/tmp/claude-1000/-home-jake/7b43e590-d98c-46c3-8c62-b0707f179015/scratchpad/results.png' });
await browser.close();
