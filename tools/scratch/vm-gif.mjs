// A short first-person clip driven by the real sim: SP=wolf taps a combo then holds for a lunge;
// SP=fox looses two arrows, reloading after each. Frames go to a GIF via ffmpeg.
import { chromium } from '/home/jake/bin/portal-edits/node_modules/playwright-core/index.mjs';
import { execSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { World } from '../../shared/physics.js';
import { buildMap } from '../../shared/map.js';
import { groundHeight } from '../../shared/terrain.js';
import { stepPlayer, newPlayerState, BTN, SIM_DT } from '../../shared/sim.js';
const S = '/home/jake/pinewars/tools/scratch/out';
const SP = process.env.SP || 'wolf';
const dir = `${S}/gif-${SP}`; rmSync(dir, { recursive: true, force: true }); mkdirSync(dir);
const world = new World(buildMap());
const p = newPlayerState(SP, 0, 0, 40, 0); p.y = groundHeight(0, 40);
// Button script by step (30 a second).
const held = SP === 'fox'
  ? (i) => (i >= 10 && i < 40) || (i >= 60 && i < 112)
  : (i) => i === 6 || i === 18 || i === 30 || (i >= 80 && i < 104);
// LEAPONLY=1: just a hold and its lunge.
const only = process.env.LEAPONLY;
const N = only ? 75 : SP === 'fox' ? 170 : 140;
const frames = [];
for (let i = 0; i < N; i++) {
  stepPlayer(p, { mx: 0, mz: 0, yaw: 0, pitch: 0, b: (only ? i >= 4 && i < 32 : held(i)) ? BTN.attack : 0 }, world, SIM_DT);
  p.vx = p.vz = 0; p.x = 0; p.z = 40; if (i === 0) p.onGround = true;
  frames.push(JSON.parse(JSON.stringify(p)));
}
const browser = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const pg = await browser.newPage({ viewport: { width: 480, height: 270 } });
pg.on('pageerror', (e) => console.log('ERR', e.message));
await pg.goto('file:///home/jake/pinewars/tools/scratch/vm-test.html');
await pg.waitForFunction('window.READY');
for (const [i, st] of frames.entries()) {
  await pg.evaluate(([sp, f]) => window.shot(sp, f), [SP, [[3 + i * SIM_DT, st]]]);
  await pg.screenshot({ path: `${dir}/f${String(i).padStart(3, '0')}.png` });
}
await browser.close();
execSync(`ffmpeg -loglevel error -y -framerate 30 -i ${dir}/f%03d.png -vf "fps=30,split[a][b];[a]palettegen=max_colors=128[p];[b][p]paletteuse=dither=bayer" ${S}/fp-${SP}.gif`);
console.log(`${S}/fp-${SP}.gif`);
