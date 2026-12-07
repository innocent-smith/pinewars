// Shared by the joy-*.mjs scripts: a local PW_DEV server, a page in a battle, and helpers to stage moments in it.
// PW_CORE names a playwright-core to use (default: the one on Jake's box); CHROME a browser, if not Playwright's own.
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

// PW_ROOT: another checkout to serve (an older build, to compare with); pictures still go under this one (HERE).
export const HERE = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const ROOT = process.env.PW_ROOT || HERE;
const core = process.env.PW_CORE || '/home/jake/bin/portal-edits/node_modules/playwright-core/index.mjs';
const { chromium } = await import(core);

export async function serve(port) {
  const srv = spawn('node', ['server/index.js'], { cwd: ROOT, env: { ...process.env, PORT: port, PW_DEV: '1' } });
  let log = '';
  srv.stdout.on('data', (d) => { log += d; }); srv.stderr.on('data', (d) => { log += d; });
  await new Promise((r) => { const t = setInterval(() => { if (/listening/.test(log)) { clearInterval(t); r(); } }, 100); });
  return { srv, log: () => log, stop: () => srv.kill('SIGTERM') };
}

// A page on the title screen. opts: w, h, quality, sp (creature), settings (more of pw.settings), video (a folder), touch.
export async function open(port, opts = {}) {
  const { w = 1280, h = 720, quality = 'high', sp = 'wolf', settings = {}, video = null, touch = false, store = {} } = opts;
  const b = await chromium.launch({ ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}), args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio'] });
  if (video) mkdirSync(video, { recursive: true });
  const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: opts.dsf || 1, hasTouch: touch, isMobile: touch, ...(video ? { recordVideo: { dir: video, size: { width: w, height: h } } } : {}) });
  const p = await ctx.newPage();
  const t0 = Date.now(); // (when the video, if any, begins)
  const errs = [];
  p.on('pageerror', (e) => errs.push('PAGE ' + e.message + ' ' + (e.stack || '').split('\n').slice(1, 3).join(' ')));
  p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 300)); });
  await p.addInitScript(([q, sp, settings, store]) => {
    localStorage.setItem('pw.settings', JSON.stringify({ quality: q, ...settings }));
    localStorage.setItem('pw.species', JSON.stringify(sp));
    for (const [k, v] of Object.entries(store)) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
  }, [quality, sp, settings, store]);
  await p.goto(`http://localhost:${port}/`, { waitUntil: 'commit' });
  await p.waitForFunction(() => document.querySelector('#loading')?.classList.contains('gone'), null, { timeout: 120000 });
  return { b, ctx, p, errs, t0 };
}

// From the title into a quick battle, as the creature and side asked for. Leaves the battle mustering.
export async function battle(p, { mode = 'siege', sp = null, side = null, name = 'Juniper' } = {}) {
  await p.evaluate((n) => { document.querySelector('#name').value = n; }, name);
  await p.click('#btn-quick');
  if (mode === 'conquest') await p.click('#mu-mode button[data-mode="conquest"]');
  if (side) for (let i = 0; i < 4; i++) { // (the screen is still arriving: press until it has taken)
    await p.click(`#mu-pick .side[data-role="${side}"]`, { timeout: 3000 }).catch(() => {});
    if (await p.waitForFunction((r) => document.querySelector(`#mu-pick .side[data-role="${r}"]`)?.getAttribute('aria-pressed') === 'true', side, { timeout: 1200 }).then(() => true).catch(() => false)) break;
  }
  if (sp) await p.click(`#mu-pick .pick[data-sp="${sp}"]`).catch(() => {});
  await p.click('#btn-mu-go');
  await p.waitForFunction((m) => window.__pw.game.active && window.__pw.game.pred && (m !== 'conquest' || window.__pw.world.map.id === 'brackenford'), mode, { timeout: 120000 });
}

export const dev = (p, m) => p.evaluate((m) => window.__pw.net.send({ t: 'dev', ...m }), m);
export const frames = (p, n = 3) => p.evaluate((n) => new Promise((res) => { let k = 0; const f = () => (++k >= n ? res() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
// Take the stick: `fn` (a string of a function body given the frame number n) is what the player presses from now on.
export const drive = (p, body) => p.evaluate((body) => {
  const P = window.__pw; let n = 0; const f = new Function('n', 'P', body);
  P.input.locked = true;
  P.input.sample = () => ({ mx: 0, mz: 0, dyaw: 0, dpitch: 0, attack: false, block: false, jump: false, ability: false, build: false, ...(f(n++, P) || {}) });
  const c = document.querySelector('#clickplay'); if (c) c.style.display = 'none';
}, body);
export const look = (p, yaw, pitch = 0) => p.evaluate(([y, pt]) => { window.__pw.game.yaw = y; window.__pw.game.pitch = pt; }, [yaw, pitch]);
export const shot = async (p, file) => { await frames(p, 3); await p.screenshot({ path: file }); return file; };
