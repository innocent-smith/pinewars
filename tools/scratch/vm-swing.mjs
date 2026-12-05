// First-person swing strips: one row per combo step (A, B, heavy C, lunge) for a species (SP env).
import { chromium } from '/home/jake/bin/portal-edits/node_modules/playwright-core/index.mjs';
import { execSync } from 'node:child_process';
import { SPECIES, swingDef } from '../../shared/species.js';
const OUT = '/tmp/claude-1000/-home-jake/7b43e590-d98c-46c3-8c62-b0707f179015/scratchpad/vmsw';
const SP = process.env.SP || 'wolf';
const STEPS = (process.env.STEPS || '0,1,2,3').split(',').map(Number);
const browser = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await browser.newPage({ viewport: { width: 400, height: 225 } });
p.on('pageerror', (e) => console.log('ERR', e.message));
await p.goto('file:///home/jake/pinewars/tools/scratch/vm-test.html');
await p.waitForFunction('window.READY');
const w = SPECIES[SP].weapon;
const files = [];
for (const step of STEPS) {
  const d = swingDef(w, step);
  const quick = SP === 'hare', heavy = step === 2;
  const sT = quick ? 0.07 : heavy ? 0.15 : 0.11, fT = quick ? 0.08 : heavy ? 0.18 : 0.13;
  const wE = Math.max(0.03, d.windup - sT / 2);
  const times = [wE * 0.5, wE, wE + sT * 0.5, wE + sT, wE + sT + fT];
  const row = [];
  if (step === 3) {
    // Charging, then the thrust.
    const fr = []; for (let t = 0; t <= 0.7; t += 1 / 30) fr.push([2 + t, { lungeC: t, swing: -1 }]);
    await p.evaluate(([sp, f]) => window.shot(sp, f), [SP, fr]);
    let f = `${OUT}-${step}-c.png`; await p.screenshot({ path: f }); row.push(f);
    times.shift();
  }
  for (const [i, tt] of times.entries()) {
    const st = { swing: tt, combo: step, swingN: step + 1, lungeK: 1, holdT: -1 };
    await p.evaluate(([sp, f]) => window.shot(sp, f), [SP, [[5 + tt, st]]]);
    const f = `${OUT}-${step}-${i}.png`; await p.screenshot({ path: f }); row.push(f);
  }
  files.push(...row);
}
await browser.close();
execSync(`node /home/jake/pinewars/tools/tile.mjs ${OUT}-${SP}.png 5 400 225 ${files.join(' ')}`);
console.log(`${OUT}-${SP}.png`);
