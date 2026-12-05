// The badger's blows in first person through their fast part: node vm-maul.mjs out.png [steps e.g. 0,1,2,3] [frames]
import { execSync } from 'node:child_process'; import { chromium } from '/home/jake/bin/portal-edits/node_modules/playwright-core/index.mjs'; import esbuild from 'esbuild';
const S = '/tmp/claude-1000/-home-jake/7b43e590-d98c-46c3-8c62-b0707f179015/scratchpad'; await esbuild.build({ entryPoints: ['/home/jake/pinewars/tools/scratch/vm-test.js'], bundle: true, outfile: '/home/jake/pinewars/tools/scratch/vm-test.bundle.js', format: 'iife', logLevel: 'error' });
const { swingDef, SPECIES } = await import('/home/jake/pinewars/shared/species.js');
const b = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }); const p = await b.newPage({ viewport: { width: 480, height: 270 } }); p.on('pageerror', (e) => console.log('ERR', e.message)); await p.goto('file:///home/jake/pinewars/tools/scratch/vm-test.html'); await p.waitForFunction('window.READY', null, { timeout: 60000 });
const out = process.argv[2], steps = (process.argv[3] || '0,1,2,3').split(',').map(Number), F = +(process.argv[4] || 8), sp = process.env.SP || 'badger'; let n = 0; execSync(`rm -f ${S}/vmm-*.png`);
for (const step of steps) {
  const d = swingDef(SPECIES[sp].weapon, step), heavy = step >= 2, sT = heavy ? 0.15 : 0.11, fT = heavy ? 0.18 : 0.13, wE = Math.max(0.03, d.windup - sT / 2), t0 = wE - 0.08, t1 = wE + sT + fT;
  const times = [];
  for (let i = 0; i < F; i++) {
    const at = t0 + ((t1 - t0) * i) / (F - 1); times.push(at.toFixed(2)); const frames = [];
    if (step === 3) for (let t = 0; t < 0.6; t += 1 / 60) frames.push([t - 0.7, { lungeC: t, swing: -1 }]); else for (let t = -0.3; t < 0; t += 1 / 60) frames.push([t, {}]);
    for (let t = 0; t <= at + 1e-6; t += 1 / 120) frames.push([t, { swing: t, swingN: 1, combo: step, lungeK: 1, holdT: -1 }]);
    await p.evaluate(([sp, fr]) => { const base = (window.T0 = (window.T0 || 0) + 10); window.shot(sp, fr.map(([t, s]) => [t + base, s])); }, [sp, frames]);
    await p.screenshot({ path: `${S}/vmm-${String(n++).padStart(3, '0')}.png` });
  }
  console.log('ABCL'[step], times.join(' '), 'hit', d.windup.toFixed(2));
}
await b.close(); execSync(`ffmpeg -y -loglevel error -nostdin -start_number 0 -i ${S}/vmm-%03d.png -frames:v 1 -vf "scale=320:-1,tile=${F}x${steps.length}" ${out}`);
