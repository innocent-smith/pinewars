// Local game: the camp's ribbons before, as the clock runs down and as they snap; then a defender mending a
// breach and the gate, and shooting down over the wall. Steps the picture by hand so each moment can be caught.
import { chromium } from '/home/jake/bin/portal-edits/node_modules/playwright-core/index.mjs';
import { spawn, execSync } from 'node:child_process';
const S = '/tmp/claude-1000/-home-jake/7b43e590-d98c-46c3-8c62-b0707f179015/scratchpad', PORT = 3061, only = process.argv[2] || 'ribbons,mend';
const srv = spawn('node', ['server/index.js'], { cwd: '/home/jake/pinewars', env: { ...process.env, PORT, PW_DEV: '1' } });
await new Promise((r) => srv.stdout.on('data', (d) => /listening/.test(d) && r()));
process.on('uncaughtException', (e) => { console.log('TEST ERROR', e.message.split('\n')[0]); srv.kill('SIGKILL'); process.exit(1); });
const b = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const W = 800, H = 450, errs = [];
const open = async (sp) => { const p = await b.newPage({ viewport: { width: W, height: H } }); p.on('pageerror', (e) => errs.push(e.message)); await p.addInitScript((s) => localStorage.setItem('pw.species', JSON.stringify(s)), sp); await p.goto(`http://localhost:${PORT}/`, { waitUntil: 'commit' }); await p.waitForFunction(() => document.querySelector('#loading')?.classList.contains('gone'), null, { timeout: 90000 }); return p; };
const ready = (p) => p.waitForFunction(() => window.__pw.game.active && window.__pw.game.pred, null, { timeout: 60000 });
const inp = (o) => ({ dyaw: 0, dpitch: 0, mx: 0, mz: 0, attack: false, block: false, jump: false, ability: false, build: false, ...o });
const sheet = (files, out, cols) => execSync(`ffmpeg -loglevel error -y ${files.map((f) => '-i ' + f).join(' ')} -filter_complex "xstack=inputs=${files.length}:fill=black:layout=${files.map((_, i) => `${(i % cols) * W}_${Math.floor(i / cols) * H}`).join('|')}" -frames:v 1 ${out}`);
if (only.includes('ribbons')) {
  const p = await open('wolf'); await p.click('#btn-quick'); await p.click('#btn-mu-go'); await ready(p);
  const shots = []; const snap = async (n) => { const f = `${S}/rib-${n}.png`; await p.screenshot({ path: f }); shots.push(f); };
  await p.evaluate((i) => { const g = window.__pw.game; g.yaw = 0; g.pitch = -0.02; g.input.sample = () => i; }, inp({ mz: 1 }));
  await p.waitForFunction(() => window.__pw.game.g[3] < 45, null, { timeout: 20000 }); console.log('pushed against the ribbons, at', await p.evaluate(() => { const g = window.__pw.game, P = g.world.map.pen; return (P.r - Math.hypot(g.pred.x - P.x, g.pred.z - P.z)).toFixed(2) + 'm inside; fixes ' + g.stat.fix; }));
  await p.evaluate((i) => { const g = window.__pw.game; g.yaw = 0.5; g.input.sample = () => i; }, inp({})); await p.waitForTimeout(400); await snap('a');
  await p.evaluate(() => { window.__raf = requestAnimationFrame; window.requestAnimationFrame = () => 0; }); await p.waitForTimeout(1200);
  // By hand from here: taut in the last second, then the snap.
  await p.evaluate(() => { const g = window.__pw.game, R = g.r; g.pred.x = 2; g.pred.z = 45; g.prev = { x: 2, y: g.pred.y, z: 45 }; R.prepLeft = 0.4; for (let i = 0; i < 30; i++) R.ribbons.update(0.03, R.t += 0.03, 0.3, 0.4, R.camera.position, R.light.sun.color.clone().set('#fff')); R.camera.position.set(3, g.pred.y + 1.4, 47); R.camera.rotation.set(0, 0.25, 0, 'YXZ'); R.render(0.001, true); }); await snap('b');
  await p.evaluate(() => { const R = window.__pw.game.r; R.prepLeft = null; R.ribbons.snap(); });
  for (const [n, dt] of [['c', 0.08], ['d', 0.1], ['e', 0.2], ['f', 1.2]]) { await p.evaluate((d) => window.__pw.game.r.render(d, true), dt); await snap(n); }
  sheet(shots, `${S}/ribbons.png`, 2); await p.close();
}
if (only.includes('mend')) {
  const p = await open(process.argv[3] || 'badger'); await p.click('#btn-create'); await p.waitForFunction(() => window.__pw.room, null, { timeout: 20000 });
  await p.evaluate(() => { const n = window.__pw.net; n.send({ t: 'settings', size: 2 }); n.send({ t: 'settings', bots: false }); n.send({ t: 'team', team: 1 }); }); await p.waitForTimeout(700);
  await p.evaluate(() => window.__pw.net.send({ t: 'start' })); await ready(p);
  console.log('defending', await p.evaluate(() => window.__pw.game.myTeam() !== window.__pw.game.g[1]));
  const shots = []; const snap = async (n) => { const f = `${S}/mend-${n}.png`; await p.screenshot({ path: f }); shots.push(f); };
  await p.evaluate((i) => { const g = window.__pw.game, F = g.world.map.fort; g.yaw = Math.PI; g.pitch = -0.05; g.input.sample = () => i; const n = window.__pw.net; const logs = g.world.pieces.filter((q) => q.k === 'log' && q.wall && Math.abs(q.z - F.z1) < 0.01 && q.x > 3 && q.x < 4.7); for (const l of logs) n.send({ t: 'dev', x: 3.9, z: F.z1 - 1.8, y: F.floor + 0.1, piece: l.id }); window.__logs = logs.map((l) => l.id); }, inp({}));
  await p.waitForTimeout(3500); await snap('a'); await p.evaluate(() => { const g = window.__pw.game, F = g.world.map.fort; window.__pw.net.send({ t: 'dev', x: 4, z: F.z1 - 14, y: F.floor + 0.2 }); g.pitch = 0.05; }); await p.waitForFunction(() => window.__pw.game.g[2] === 'live', null, { timeout: 20000 }); await p.waitForTimeout(2500); await snap('mark'); await p.evaluate(() => { const g = window.__pw.game, F = g.world.map.fort; window.__pw.net.send({ t: 'dev', x: 3.9, z: F.z1 - 1.8, y: F.floor + 0.1 }); g.pitch = -0.05; }); await p.waitForTimeout(800);
  await p.evaluate((i) => { window.__pw.game.input.sample = () => i; }, inp({ build: true })); await p.waitForTimeout(1300); await snap('b');
  await p.waitForFunction(() => window.__logs.some((id) => window.__pw.game.world.alive[id]), null, { timeout: 15000 }); await p.waitForTimeout(250); await snap('c');
  await p.waitForFunction(() => window.__logs.every((id) => window.__pw.game.world.alive[id]), null, { timeout: 30000 }).catch(() => {}); console.log('logs back', await p.evaluate(() => window.__logs.map((id) => window.__pw.game.world.alive[id]).join('')), 'fixes', await p.evaluate(() => window.__pw.game.stat.fix));
  await p.evaluate((i) => { const g = window.__pw.game, F = g.world.map.fort; g.input.sample = () => i; const d = g.world.pieces.filter((q) => q.k === 'door'); for (const q of d) window.__pw.net.send({ t: 'dev', x: 0.6, z: F.z1 - 2.2, y: F.floor + 0.1, piece: q.id }); }, inp({ build: true })); await p.waitForTimeout(4200); await snap('d');
  await p.evaluate((i) => { const g = window.__pw.game, F = g.world.map.fort; g.input.sample = () => i; g.pitch = -0.6; window.__pw.net.send({ t: 'dev', x: 11, z: F.z1 - 0.7, y: F.floor + 2.4 }); }, inp({})); await p.waitForTimeout(2500); await snap('e');
  await p.evaluate((i) => { const g = window.__pw.game, F = g.world.map.fort; g.pitch = -0.1; g.yaw = Math.PI; window.__pw.net.send({ t: 'dev', x: 11, z: F.z1 - 6.5, y: F.floor + 0.3 }); }, inp({})); await p.waitForTimeout(2500); await snap('f');
  sheet(shots, `${S}/mend.png`, 2); await p.close();
}
console.log('errors', errs.join(' | ') || 'none'); await b.close(); srv.kill('SIGTERM'); setTimeout(() => process.exit(0), 600);
