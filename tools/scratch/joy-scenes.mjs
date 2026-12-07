// The same staged moments played on one build or another, for a before and after: stills, and short clips cut from
// a recording of the whole session. Needs a PW_DEV server (it starts one) and ffmpeg for the clips.
// PW_CORE=<playwright-core/index.mjs> [PW_ROOT=<another checkout>] node tools/scratch/joy-scenes.mjs <tag> [a] [b] [c]
import { serve, open, battle, dev, drive, look, shot, HERE } from './joy-lib.mjs';
import { mkdirSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
const [,, tag = 'x', ...only] = process.argv;
const want = (s) => !only.length || only.includes(s);
const OUT = process.env.OUT || `${HERE}/tools/scratch/out/scenes`;
mkdirSync(OUT, { recursive: true });
const PORT = +(process.env.PORT || 3171);
const S = await serve(PORT);
process.on('uncaughtException', (e) => { console.log('TEST ERROR', e.message.slice(0, 800)); S.stop(); process.exit(1); });
const f = (n) => `${OUT}/${tag}-${n}.png`;
const allErrs = [];

const hook = (p) => p.evaluate(() => { const g = window.__pw.game; if (g.__hooked) return; g.__hooked = 1; window.__ev = []; const o = g.event.bind(g); g.event = (e) => { window.__ev.push([performance.now(), ...e]); return o(e); }; });
const until = (p, expr, timeout = 8000) => p.waitForFunction(expr, null, { timeout, polling: 'raf' }).then(() => true).catch(() => false);
const me = (p) => p.evaluate(() => { const g = window.__pw.game; return { id: g.me, x: g.pred?.x, y: g.pred?.y, z: g.pred?.z, yaw: g.yaw, hp: g.self?.hp, alive: g.self?.alive, down: !!g.pred?.down, team: g.myTeam() }; });
// A session: a page in a battle, recorded. clip(name, secs) marks a stretch of the recording starting now.
async function session(name, opts, body) {
  const vdir = `${OUT}/video-${tag}-${name}`; rmSync(vdir, { recursive: true, force: true });
  const DONE = ['move', 'look', 'strike', 'block', 'kick', 'jump', 'skill', 'riposte', 'combo', 'heavy', 'draw', 'spray', 'mend', 'cheer', 'throw', 'help', 'build', 'dash', 'lunge', 'charge', 'keg', 'smoke', 'howl', 'wall', 'skill:wolf', 'skill:fox', 'skill:badger', 'skill:hare', 'skill:mole', 'skill:beaver'];
  const { b, ctx, p, errs, t0 } = await open(PORT, { ...opts, video: vdir, store: opts.coach ? {} : { 'pw.coach': DONE } });
  const wait = (ms) => p.waitForTimeout(ms), clips = [];
  const clip = (n, secs, lead = 0.35) => clips.push([n, Math.max(0, (Date.now() - t0) / 1000 - lead), secs + lead]);
  try { await body({ p, wait, clip }); } catch (e) { console.log(`${name}: THREW ${e.message.split('\n')[0].slice(0, 300)}`); }
  const wallEnd = (Date.now() - t0) / 1000;
  const video = p.video(); await ctx.close(); const path = video ? await video.path() : null; await b.close();
  // (The recording is shorter than the session: it begins late. Its end is the session's end, so count back from there.)
  let late = 0;
  if (path) try { late = Math.max(0, wallEnd - +execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', path]).toString().trim()); } catch {}
  console.log(`${name}: session ${wallEnd.toFixed(1)} s, recording begins ${late.toFixed(1)} s in`);
  for (const [n, at0, secs] of clips) {
    if (!path) break;
    const at = Math.max(0, at0 - late);
    try { execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', at.toFixed(2), '-t', secs.toFixed(2), '-i', path, '-an', '-vf', `scale=${opts.w > 900 || !opts.w ? 960 : opts.w}:-2`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '27', '-movflags', '+faststart', `${OUT}/${tag}-${n}.mp4`]); } catch (e) { console.log('clip failed', n, String(e.message).slice(0, 200)); }
  }
  allErrs.push(...errs.map((e) => `${name}: ${e}`));
}
const horn = async (p) => { if (await p.evaluate(() => window.__pw.game.g?.[2] === 'prep')) await dev(p, { live: 1 }); };
const faceMe = async (p, o) => { const m = await me(p); await dev(p, { still: 1, yaw: m.yaw + Math.PI, ...o }); };

// ---- a: a wolf's battle. The cheer, name tags, a knockout, pumpkins, a call for help, the honors. ----
if (want('a')) await session('a', { sp: 'wolf' }, async ({ p, wait, clip }) => {
  await battle(p, { side: 'attack', name: 'Pippa' }); await drive(p, 'return {}'); await hook(p);
  await dev(p, { clock: 45 }); await wait(2200); // (the muster is held while the cheer is staged)
  console.log('a: attacking', await p.evaluate(() => window.__pw.game.myTeam() === window.__pw.game.g?.[1]), 'g', JSON.stringify(await p.evaluate(() => window.__pw.game.g)));
  // A quiet spot in front of the camp, out of the crowd, for everything staged here (the bots fight on meanwhile).
  // (The flattest clear ground inside the attackers' pen, in front of the tents, facing the fort.)
  const quiet = await p.evaluate(() => {
    const W = window.__pw.world, L = W.map.pickups || []; let best = null;
    for (let x = -9; x <= 9; x += 1) for (let z = 43; z <= 50; z += 1) {
      if (Math.hypot(x, z - 54) > 9.5) continue;
      const y = W.ground(x, z); let rough = 0, blocked = false;
      for (let a = 0; a < 6.28; a += 0.4) { for (const d of [1.5, 3, 4.5]) rough = Math.max(rough, Math.abs(W.ground(x + Math.sin(a) * d, z + Math.cos(a) * d) - y)); if (W.raycast(x, y + 1.2, z, Math.sin(a), 0, Math.cos(a), 6)) blocked = true; }
      if (blocked || L.some((q) => Math.hypot(q.x - x, q.z - z) < 7)) continue;
      if (!best || rough < best.rough) best = { x, z, rough };
    }
    return best;
  }) || { x: 6.2, z: 45.3 };
  console.log('a: staged at', JSON.stringify(quiet));
  const home = async () => { await dev(p, { x: quiet.x, z: quiet.z, y: 12 }); await wait(900); await look(p, 0, -0.03); };
  await home();
  // The cheer, waiting for the horn with three of my own side in front of me.
  await faceMe(p, { near: 'mate', nth: 0, d: 3.1, ang: 0 }); await faceMe(p, { near: 'mate', nth: 1, d: 3.6, ang: 0.5 }); await faceMe(p, { near: 'mate', nth: 2, d: 3.5, ang: -0.5 });
  await wait(900); await shot(p, f('cheer-0')); clip('cheer', 3.2);
  await wait(350); await p.keyboard.press('KeyC'); await wait(330); await shot(p, f('cheer-1')); await wait(650); await shot(p, f('cheer-2')); await wait(1700);
  // The horn; then who's a player and who's a bot.
  await horn(p); await wait(4200);
  await home();
  await faceMe(p, { near: 'mate', nth: 0, d: 3.0, ang: 0.28 }); await faceMe(p, { near: 'mate', nth: 1, d: 3.3, ang: -0.3 });
  await wait(500);
  await p.evaluate(() => { // (a bot stands in for a second player: the page is told it's one)
    const g = window.__pw.game, t = g.myTeam(); let best = null, bd = 9;
    const fx = g.pred.x - Math.sin(g.yaw) * 3, fz = g.pred.z - Math.cos(g.yaw) * 3; // (whoever is standing in front of me)
    for (const [id, info] of g.roster) { if (!info.bot || info.team !== t) continue; const q = g.posOf(id); if (!q) continue; const d = Math.hypot(q[0] - fx, q[2] - fz); if (d < bd) { bd = d; best = id; } }
    if (best != null) { const info = g.roster.get(best); info.bot = false; info.name = 'Odette'; g.r.dropAvatar(best); }
  });
  await wait(700); await shot(p, f('tags'));
  // A knockout: the mark at the crosshair, and what the feed says once they're out.
  // (From here every bot is sent off and held still, so nothing wanders into what's staged.)
  await dev(p, { away: 'all' }); await wait(300); await home();
  await faceMe(p, { near: 'foe', d: 1.9, sp: 'badger' }); await wait(900);
  await look(p, (await me(p)).yaw, -0.05);
  await p.evaluate(() => { window.__ev.length = 0; });
  clip('ko', 9, 0);
  await drive(p, 'return { attack: n % 26 < 4 }');
  const id = (await me(p)).id;
  if (await until(p, `window.__ev.some((e) => e[1] === 'down' && e[3] === ${id})`, 15000)) { await p.evaluate(() => new Promise((r) => setTimeout(() => { const h = document.querySelector('#hitmarker'); clearTimeout(window.__pw.ui.koT); h.style.animationPlayState = 'paused'; r(); }, 190))); await p.screenshot({ path: f('ko-mark') }); await p.evaluate(() => { const h = document.querySelector('#hitmarker'); h.style.animationPlayState = ''; h.classList.remove('on', 'ko'); }); }
  await until(p, `window.__ev.some((e) => e[1] === 'die' && e[3] === ${id})`, 9000); await wait(500); await shot(p, f('ko-feed'));
  await drive(p, 'return {}'); await wait(1200);
  // A pumpkin thrown at a foe...
  await faceMe(p, { near: 'foe', d: 3.2, sp: 'wolf', hp: 400 }); await wait(700);
  await dev(p, { carry: 2 }); await look(p, (await me(p)).yaw, 0.1); await wait(500); await shot(p, f('pumpkin-held'));
  await p.evaluate(() => { window.__ev.length = 0; }); clip('pumpkin-foe', 3.6);
  await wait(300); await drive(p, 'return { attack: n < 2 }');
  if (await until(p, `window.__ev.some((e) => e[1] === 'splat')`, 4000)) { await wait(950); await shot(p, f('pumpkin-foe')); await wait(900); await shot(p, f('pumpkin-foe-2')); }
  console.log('a: pumpkin thrown', JSON.stringify(await p.evaluate(() => window.__ev.filter((e) => e[1] === 'splat').map((e) => e.slice(2).map((v) => (typeof v === 'number' ? Math.round(v * 10) / 10 : v))))));
  await drive(p, 'return {}'); await wait(2400);
  // ...and one landing on me.
  await dev(p, { away: 'all' }); await wait(300); await home();
  await p.evaluate(() => { window.__ev.length = 0; }); clip('pumpkin-me', 3.8);
  await wait(300); await dev(p, { pelt: 2, d: 5 });
  if (await until(p, `window.__ev.some((e) => e[1] === 'splat')`, 4000)) { await wait(450); await shot(p, f('pumpkin-me')); }
  await wait(3200);
  // Knocked down, and calling for help.
  await dev(p, { hurt: 999 }); await wait(1500); await shot(p, f('down-0')); clip('down-call', 2.4);
  await wait(300); await p.keyboard.press('KeyC'); await wait(230); await shot(p, f('down-call')); await wait(1600);
});

// ---- b: a fox. A hive on its stump, shot from five metres with a foe beside it; then smoke over the bees. ----
if (want('b')) await session('b', { sp: 'fox' }, async ({ p, wait, clip }) => {
  await battle(p, { side: 'attack' }); await drive(p, 'return {}'); await hook(p); await wait(1500);
  await horn(p); await wait(4200); await dev(p, { away: 'all' }); await wait(300);
  const at = await p.evaluate(() => {
    const W = window.__pw.world, L = W.map.pickups, EYE = 1.5;
    for (const h of L.filter((q) => q.kind === 'hive')) for (let a = 0; a < 6.28; a += 0.3) {
      const d = 5.5, x = h.x + Math.sin(a) * d, z = h.z + Math.cos(a) * d, gy = W.ground(x, z), ey = gy + EYE, ty = h.y + 0.67;
      const dx = h.x - x, dy = ty - ey, dz = h.z - z, len = Math.hypot(dx, dy, dz);
      if (Math.abs(gy - h.y) > 0.5 || W.raycast(x, ey, z, dx / len, dy / len, dz / len, len - 0.5, { arrow: true })) continue;
      return { x, z, y: gy + 0.1, yaw: Math.atan2(-dx, -dz), pitch: Math.asin(dy / len) };
    }
    return null;
  });
  if (!at) { console.log('b: no clear line to a hive'); return; }
  await dev(p, { x: at.x, z: at.z, y: at.y }); await wait(500); await look(p, at.yaw, at.pitch + 0.012); await wait(300);
  await dev(p, { near: 'foe', d: 4.6, ang: 0.26, still: 1, yaw: at.yaw + Math.PI, sp: 'badger', hp: 400 }); await wait(900);
  await shot(p, f('hive-0')); await p.evaluate(() => { window.__ev.length = 0; }); clip('hive', 5.2);
  await wait(300); await drive(p, 'return { attack: n < 75 }');
  const hit = await until(p, `window.__ev.some((e) => e[1] === 'splat' && e[2] === 4)`, 3500);
  if (!hit) await wait(300);
  await wait(250); await shot(p, f('hive-1')); await wait(1100); await shot(p, f('hive-2')); await drive(p, 'return {}'); await wait(1500);
  // Smoke over the bees (walk up to them first, so the cloud covers them).
  clip('smoke', 4);
  await dev(p, { x: at.x - Math.sin(at.yaw) * 2.6, z: at.z - Math.cos(at.yaw) * 2.6, y: at.y + 0.3 }); await wait(500);
  await drive(p, 'return { ability: n < 2 }'); await wait(1600); await shot(p, f('smoke-bees')); await wait(1500);
  console.log('b: hive burst', hit, 'stings', await p.evaluate(() => window.__ev.filter((e) => e[1] === 'hit' && e[9] === 2).length));
});

// ---- d: the end of a battle the bots have fought, and the honors. (What I did is set by hand: three knockouts,
// five perfect blocks, two ripostes, six cheers.) ----
if (want('d')) await session('d', { sp: 'wolf' }, async ({ p, wait, clip }) => {
  await battle(p, { side: 'attack', name: 'Pippa' }); await drive(p, 'return {}'); await hook(p); await wait(1500);
  await horn(p); await wait(26000);
  await dev(p, { stats: { k: 3, pb: 5, rip: 2, cheer: 6 } });
  await dev(p, { clock: 2 }); await wait(4500);
  await until(p, `window.__pw.game.g && window.__pw.game.g[0] === 1 && window.__pw.game.g[2] !== 'end'`, 60000);
  await wait(1200); await horn(p); await wait(14000); await dev(p, { clock: 2 });
  if (await until(p, `!document.querySelector('#results').hidden`, 90000)) { clip('results', 4.5, 0.1); await wait(3600); await shot(p, f('results')); await wait(900); }
});

// ---- c: a phone, held sideways. The buttons in a fight, and knocked down. ----
if (want('c')) await session('c', { sp: 'wolf', w: 844, h: 390, touch: true, dsf: 2 }, async ({ p, wait }) => {
  await p.evaluate(() => { document.querySelector('#name').value = 'Juniper'; });
  await p.tap('#btn-quick');
  for (let i = 0; i < 4; i++) { await p.tap('#mu-pick .side[data-role="attack"]', { timeout: 3000 }).catch(() => {}); if (await p.waitForFunction(() => document.querySelector('#mu-pick .side[data-role="attack"]')?.getAttribute('aria-pressed') === 'true', null, { timeout: 1200 }).then(() => true).catch(() => false)) break; }
  await p.tap('#btn-mu-go');
  await p.waitForFunction(() => window.__pw.game.active && window.__pw.game.pred, null, { timeout: 120000 });
  await wait(2500); await horn(p); await wait(4500); await shot(p, f('touch-hud'));
  await dev(p, { hurt: 999 }); await wait(1600); await shot(p, f('touch-down'));
});

console.log('errors', [...new Set(allErrs)].join(' | ') || 'none');
console.log('server:', S.log().split('\n').filter((l) => /CRASH|Error|error/.test(l)).slice(0, 5).join('\n') || 'clean');
S.stop(); setTimeout(() => process.exit(0), 300);
