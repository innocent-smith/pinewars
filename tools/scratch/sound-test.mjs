import { chromium } from '/home/jake/bin/portal-edits/node_modules/playwright-core/index.mjs';
const browser = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
const p = await browser.newPage({ viewport: { width: 600, height: 400 } });
const errs = [];
p.on('pageerror', (e) => errs.push(e.message));
p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
await p.goto('http://localhost:3018/', { waitUntil: 'commit' });
await p.waitForFunction(() => window.__pw && document.querySelector('#loading').classList.contains('gone'), null, { timeout: 120000 });
const res = await p.evaluate(async () => {
  const A = window.__pw.audio; A.initAudio();
  await new Promise((r) => setTimeout(r, 300));
  const out = {};
  for (const n of A.SOUND_NAMES) {
    A.play(n, null, 1, 1);
    let mx = 0; const t0 = performance.now();
    while (performance.now() - t0 < 350) { mx = Math.max(mx, A.peak()); await new Promise((r) => setTimeout(r, 15)); }
    out[n] = +mx.toFixed(3);
    await new Promise((r) => setTimeout(r, 250));
  }
  for (const sp of ['wolf', 'badger', 'hare', 'fox', 'mole']) for (const k of ['attack', 'hurt', 'die', 'cry']) {
    A.voice(sp, k, null, Math.random());
    let mx = 0; const t0 = performance.now();
    while (performance.now() - t0 < 500) { mx = Math.max(mx, A.peak()); await new Promise((r) => setTimeout(r, 15)); }
    out['v:' + sp + ':' + k] = +mx.toFixed(3);
    await new Promise((r) => setTimeout(r, 300));
  }
  A.startMusic(); let m = 0; for (let i = 0; i < 40; i++) { m = Math.max(m, A.peak()); await new Promise((r) => setTimeout(r, 50)); } out.music = +m.toFixed(3); A.stopMusic();
  await new Promise((r) => setTimeout(r, 800));
  A.startAmbience(); m = 0; for (let i = 0; i < 80; i++) { m = Math.max(m, A.peak()); await new Promise((r) => setTimeout(r, 50)); } out.ambience = +m.toFixed(3);
  return out;
});
console.log(Object.entries(res).map(([k, v]) => `${k.padEnd(12)} ${v}`).join('\n'));
console.log('errors:', errs.join(' | ') || 'none');
await browser.close();
