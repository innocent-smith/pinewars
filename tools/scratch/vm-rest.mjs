// The badger's first blow in first person from standing still: node vm-rest.mjs out.png [frames] [to]
import { execSync } from 'node:child_process'; import { chromium } from '/home/jake/bin/portal-edits/node_modules/playwright-core/index.mjs'; import esbuild from 'esbuild';
const S = '/tmp/claude-1000/-home-jake/7b43e590-d98c-46c3-8c62-b0707f179015/scratchpad'; await esbuild.build({ entryPoints: ['/home/jake/pinewars/tools/scratch/vm-test.js'], bundle: true, outfile: '/home/jake/pinewars/tools/scratch/vm-test.bundle.js', format: 'iife', logLevel: 'error' });
const b = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }); const p = await b.newPage({ viewport: { width: 480, height: 270 } }); p.on('pageerror', (e) => console.log('ERR', e.message)); await p.goto('file:///home/jake/pinewars/tools/scratch/vm-test.html'); await p.waitForFunction('window.READY', null, { timeout: 60000 });
const out = process.argv[2], F = +(process.argv[3] || 6), T = +(process.argv[4] || 0.3), sp = process.env.SP || 'badger'; execSync(`rm -f ${S}/vmr-*.png`);
for (let i = 0; i < F; i++) {
  const at = (T * i) / (F - 1), frames = [];
  for (let t = -1; t < 0; t += 1 / 60) frames.push([t, {}]);
  if (i > 0) for (let t = 0; t <= at + 1e-6; t += 1 / 120) frames.push([t, { swing: t, swingN: 1, combo: 0, lungeK: 1, holdT: -1 }]);
  await p.evaluate(([sp, fr]) => { const base = (window.T0 = (window.T0 || 0) + 10); window.shot(sp, fr.map(([t, s]) => [t + base, s])); }, [sp, frames]);
  await p.screenshot({ path: `${S}/vmr-${String(i).padStart(3, '0')}.png` });
}
await b.close(); execSync(`ffmpeg -y -loglevel error -nostdin -start_number 0 -i ${S}/vmr-%03d.png -frames:v 1 -vf "scale=320:-1,tile=${F}x1" ${out}`);
