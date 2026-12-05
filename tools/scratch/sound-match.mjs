// Matches the ready-made sounds (synth.js) to the live ones they replace, by loudness, and writes client/src/sound-levels.js.
// TRIM: what's been nudged by hand, in dB. New sounds with no live version are matched to a stand-in.
import { chromium } from '/home/jake/bin/portal-edits/node_modules/playwright-core/index.mjs'; import { spawn } from 'node:child_process'; import { writeFileSync } from 'node:fs';
import { SOUNDS, render, SR } from '../../client/src/synth.js'; import { measure } from './sound-cal.mjs';
const AS = { hitKnife: ['hit', -2], hitPick: ['hit', 0], tock: ['clang', 0], ting: ['clang', -2], chop: ['knock', 0], knockHeavy: ['knock', 4], lute: ['capTick', 0] };
const TRIM = { hitHeavy: 1, knockHeavy: 1, step: 1, stepWood: 0, boom: 1, hurt: -1, hitmark: 2, ui: 1, jingle: 1, fanfare: 1, 'howl': 1 };
const PORT = 3072, srv = spawn('node', ['server/index.js'], { cwd: '/home/jake/pinewars', env: { ...process.env, PORT } }); await new Promise((r) => srv.stdout.on('data', (d) => /listening/.test(d) && r()));
const b = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] }); const p = await b.newPage({ viewport: { width: 200, height: 120 } }); p.on('pageerror', (e) => console.log('ERR', e.message));
await p.goto(`http://localhost:${PORT}/`, { waitUntil: 'commit' }); await p.waitForFunction(() => document.querySelector('#loading')?.classList.contains('gone'), null, { timeout: 90000 });
await p.evaluate(() => { window.requestAnimationFrame = () => 0; });
const live = async (name, secs, sp) => { let best = []; for (let k = 0; k < 3; k++) { const a = await p.evaluate(async ([n, s, sp]) => Array.from(await window.__pw.audio.renderLive(n, s, sp)), [name, secs, sp]); best.push(measure(Float32Array.from(a), 44100).loud); } return best.sort((x, y) => x - y)[1]; };
const names = await p.evaluate(() => window.__pw.audio.SOUND_NAMES), out = {}, rows = [];
for (const n of Object.keys(SOUNDS)) { const [sp, kind] = n.split('.'); let ref, db = TRIM[n] || 0; if (kind) ref = await live(kind, 1.2, sp); else if (names.includes(n)) ref = await live(n, 3); else { ref = await live(AS[n][0], 1); db += AS[n][1]; } let m = 0; for (let k = 0; k < SOUNDS[n][0]; k++) m += measure(render(n, k)).loud / SOUNDS[n][0]; const g = (ref / m) * 10 ** (db / 20); out[n] = +g.toFixed(3); rows.push([n, ref.toFixed(3), m.toFixed(3), g.toFixed(2)]); }
for (const r of rows) console.log(r.map((x) => x.padEnd(15)).join(''));
console.log('not made:', names.filter((n) => !SOUNDS[n]).join(' ') || 'none');
writeFileSync('/home/jake/pinewars/client/src/sound-levels.js', `// The ready-made sounds' sample rate, and how loud each is played (worked out by tools/scratch/sound-match.mjs).\nexport const SR = ${SR};\nexport const LEVEL = ${JSON.stringify(out).replace(/"([a-zA-Z]+)":/g, ' $1:').replace(/"([a-z]+\.[a-z]+)":/g, " '$1':")};\n`);
await b.close(); srv.kill('SIGTERM'); setTimeout(() => process.exit(0), 300);
