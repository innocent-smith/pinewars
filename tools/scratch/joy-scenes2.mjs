// Round two of the joy pass, staged the same way as joy-scenes.mjs: the same moments played on one build or another.
// PW_CORE=<playwright-core/index.mjs> [PW_ROOT=<another checkout>] node tools/scratch/joy-scenes2.mjs <tag> [e] [f] [g] [h]
import { serve, open, battle, dev, drive, look, shot, HERE } from './joy-lib.mjs';
import { mkdirSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
const [,, tag = 'x', ...only] = process.argv;
const want = (s) => !only.length || only.includes(s);
const OUT = process.env.OUT || `${HERE}/tools/scratch/out/scenes`;
mkdirSync(OUT, { recursive: true });
const PORT = +(process.env.PORT || 3173);
const S = await serve(PORT);
process.on('uncaughtException', (e) => { console.log('TEST ERROR', e.message.slice(0, 800)); S.stop(); process.exit(1); });
const f = (n) => `${OUT}/${tag}-${n}.png`;
const allErrs = [];

const hook = (p) => p.evaluate(() => { const g = window.__pw.game; if (g.__hooked) return; g.__hooked = 1; window.__ev = []; const o = g.event.bind(g); g.event = (e) => { window.__ev.push([performance.now(), ...e]); return o(e); }; });
const until = (p, expr, timeout = 8000) => p.waitForFunction(expr, null, { timeout, polling: 'raf' }).then(() => true).catch(() => false);
const me = (p) => p.evaluate(() => { const g = window.__pw.game; return { id: g.me, x: g.pred?.x, y: g.pred?.y, z: g.pred?.z, yaw: g.yaw, hp: g.self?.hp, alive: g.self?.alive, down: !!g.pred?.down, team: g.myTeam() }; });
const clear = (p) => p.evaluate(() => { window.__ev.length = 0; });
async function session(name, opts, body) {
  const vdir = `${OUT}/video-${tag}-${name}`; rmSync(vdir, { recursive: true, force: true });
  const DONE = ['move', 'look', 'strike', 'block', 'kick', 'jump', 'skill', 'riposte', 'combo', 'heavy', 'draw', 'spray', 'mend', 'cheer', 'throw', 'help', 'build', 'dash', 'lunge', 'charge', 'keg', 'smoke', 'howl', 'wall', 'skill:wolf', 'skill:fox', 'skill:badger', 'skill:hare', 'skill:mole', 'skill:beaver'];
  const { b, ctx, p, errs, t0 } = await open(PORT, { ...opts, video: vdir, store: { 'pw.coach': DONE } });
  const wait = (ms) => p.waitForTimeout(ms), clips = [];
  const clip = (n, secs, lead = 0.35) => clips.push([n, Math.max(0, (Date.now() - t0) / 1000 - lead), secs + lead]);
  try { await body({ p, wait, clip }); } catch (e) { console.log(`${name}: THREW ${e.message.split('\n')[0].slice(0, 300)}`); }
  const wallEnd = (Date.now() - t0) / 1000;
  const video = p.video(); await ctx.close(); const path = video ? await video.path() : null; await b.close();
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
// The flattest clear ground inside the attackers' pen, in front of the tents, facing the fort.
const quietSpot = (p) => p.evaluate(() => {
  const W = window.__pw.world, L = W.map.pickups || []; let best = null;
  for (let x = -9; x <= 9; x += 1) for (let z = 43; z <= 50; z += 1) {
    if (Math.hypot(x, z - 54) > 9.5) continue;
    const y = W.ground(x, z); let rough = 0, blocked = false;
    for (let a = 0; a < 6.28; a += 0.4) { for (const d of [1.5, 3, 4.5]) rough = Math.max(rough, Math.abs(W.ground(x + Math.sin(a) * d, z + Math.cos(a) * d) - y)); if (W.raycast(x, y + 1.2, z, Math.sin(a), 0, Math.cos(a), 6)) blocked = true; }
    if (blocked || L.some((q) => Math.hypot(q.x - x, q.z - z) < 7)) continue;
    if (!best || rough < best.rough) best = { x, z, rough };
  }
  return best;
}).then((q) => q || { x: 0, z: 46 });

// ---- e: a wolf. A high five, thanks from a friend got up just in time, a bot calling for help, three in a row. ----
if (want('e')) await session('e', { sp: 'wolf' }, async ({ p, wait, clip }) => {
  await battle(p, { side: 'attack', name: 'Pippa' }); await drive(p, 'return {}'); await hook(p);
  await dev(p, { clock: 45 }); await wait(2200);
  const quiet = await quietSpot(p), id = (await me(p)).id;
  const home = async () => { await dev(p, { x: quiet.x, z: quiet.z, y: 12 }); await wait(900); await look(p, 0, -0.03); };
  await dev(p, { away: 'all' }); await wait(300); await home();
  // A high five, waiting for the horn: one friend right in front of me, two more a little way off.
  await faceMe(p, { near: 'mate', nth: 0, d: 1.75, ang: 0 }); await faceMe(p, { near: 'mate', nth: 1, d: 3.8, ang: 0.62 }); await faceMe(p, { near: 'mate', nth: 2, d: 3.8, ang: -0.62 });
  await wait(900); await look(p, 0, 0.06); await shot(p, f('five-0')); await clear(p); clip('five', 3.4);
  await wait(350); await p.keyboard.press('KeyC');
  if (await until(p, `window.__ev.some((e) => e[1] === 'hi')`, 1500)) { const w = await p.evaluate(() => window.__ev.find((e) => e[1] === 'hi')[4]); await wait(w + 110); } else await wait(600);
  await shot(p, f('five-1')); await wait(260); await shot(p, f('five-2')); await wait(1900);
  console.log('e: high five', JSON.stringify(await p.evaluate(() => window.__ev.filter((e) => e[1] === 'hi' || e[1] === 'ch').map((e) => e.slice(1)))));
  // The horn; then every bot is sent off and held still, so nothing wanders into what's staged.
  await horn(p); await wait(4200); await dev(p, { away: 'all' }); await wait(300); await home();
  // Thanks: a friend on the ground in front of me with moments left, and I get them up.
  await dev(p, { near: 'mate', nth: 0, d: 1.5, ang: 0, still: 1, down: 1 }); await wait(2600);
  await look(p, 0, -0.42); await wait(200); await shot(p, f('thanks-0'));
  await dev(p, { downT: 2.2 }); await clear(p); clip('thanks', 6.4);
  await wait(250); await drive(p, 'return { build: true }');
  if (await until(p, `window.__ev.some((e) => e[1] === 'up')`, 6000)) {
    await drive(p, 'return {}'); await look(p, 0, 0.12);
    if (await until(p, `window.__ev.some((e) => e[1] === 'ch' && e[5])`, 1200)) await wait(450 + 260); else await wait(700);
    await shot(p, f('thanks-1')); await wait(500); await shot(p, f('thanks-2'));
  } else console.log('e: nobody got up');
  await drive(p, 'return {}'); await wait(2600);
  console.log('e: thanks', JSON.stringify(await p.evaluate(() => window.__ev.filter((e) => e[1] === 'up' || e[1] === 'ch').map((e) => e.slice(1)))));
  // A bot calls: a friend falls a few metres off.
  await dev(p, { away: 'all' }); await wait(300); await home(); await look(p, 0, -0.08);
  await clear(p); clip('botcall', 4.4, 0.1);
  await dev(p, { near: 'mate', nth: 1, d: 6.5, ang: 0.12, still: 1, down: 1 });
  if (await until(p, `window.__ev.some((e) => e[1] === 'ch' && e[3] === 1)`, 3200)) await wait(170);
  await shot(p, f('botcall')); await wait(1700);
  console.log('e: bot call', JSON.stringify(await p.evaluate(() => window.__ev.filter((e) => e[1] === 'ch').map((e) => e.slice(1)))));
  // Three in a row.
  await dev(p, { away: 'all' }); await wait(300); await home();
  for (let k = 0; k < 3; k++) {
    await clear(p);
    await faceMe(p, { near: 'foe', nth: k, d: 1.8, sp: 'badger', hp: 1 }); await wait(800);
    await look(p, (await me(p)).yaw, -0.05);
    if (k === 2) clip('streak', 4.6, 0.2);
    await drive(p, 'return { attack: n % 26 < 4 }');
    const got = await until(p, `window.__ev.some((e) => e[1] === 'down' && e[3] === ${id})`, 8000);
    await drive(p, 'return {}'); if (!got) console.log('e: no knockdown', k);
    await wait(k === 2 ? 900 : 1500);
  }
  await shot(p, f('streak')); await wait(1500);
});

// ---- f: a fox. A pumpkin shot where it lies; a golden one found, thrown, and worn; a fish in the face. ----
if (want('f')) await session('f', { sp: 'fox' }, async ({ p, wait, clip }) => {
  await battle(p, { side: 'attack', name: 'Pippa' }); await drive(p, 'return {}'); await hook(p); await wait(1500);
  await horn(p); await wait(4200); await dev(p, { away: 'all' }); await wait(300);
  // A pumpkin with a clear place to stand d metres from it, on level ground, nearer to it than to any other.
  const spot = (i, d) => p.evaluate(([i, d]) => {
    const W = window.__pw.world, L = W.map.pickups, EYE = 1.5, h = L[i];
    for (let a = 0; a < 6.28; a += 0.3) {
      const x = h.x + Math.sin(a) * d, z = h.z + Math.cos(a) * d, gy = W.ground(x, z), ey = gy + EYE, ty = h.y + 0.24;
      const dx = h.x - x, dy = ty - ey, dz = h.z - z, len = Math.hypot(dx, dy, dz);
      if (Math.abs(gy - h.y) > 0.4 || W.raycast(x, ey, z, dx / len, dy / len, dz / len, len - 0.4, { arrow: true })) continue;
      if (L.some((q, j) => j !== i && q.kind === 'pumpkin' && Math.hypot(q.x - x, q.z - z) < d + 0.6)) continue;
      return { x, z, y: gy + 0.1, yaw: Math.atan2(-dx, -dz), pitch: Math.asin(dy / len), a };
    }
    return null;
  }, [i, d]);
  const gourds = await p.evaluate(() => window.__pw.world.map.pickups.map((q, i) => (q.kind === 'pumpkin' ? i : -1)).filter((i) => i >= 0));
  let A = -1, at = null;
  for (const i of gourds) { at = await spot(i, 5.5); if (at) { A = i; break; } }
  if (!at) { console.log('f: no pumpkin with a clear line'); return; }
  // An arrow into a pumpkin where it lies.
  await dev(p, { x: at.x, z: at.z, y: at.y }); await wait(600); await look(p, at.yaw, at.pitch + 0.014); await wait(400);
  await shot(p, f('gourd-0')); await clear(p); clip('gourd', 4.6);
  await wait(300); await drive(p, 'return { attack: n < 75 }');
  const burst = await until(p, `window.__ev.some((e) => e[1] === 'splat')`, 3600);
  await wait(burst ? 130 : 200); await shot(p, f('gourd-1')); await wait(700); await shot(p, f('gourd-2')); await drive(p, 'return {}'); await wait(1400);
  console.log('f: pumpkin shot', burst, JSON.stringify(await p.evaluate(() => window.__ev.filter((e) => e[1] === 'splat').map((e) => e.slice(2)))));
  // A golden one: seen from a little way off, picked up, thrown at a foe.
  let B = -1, bt = null;
  for (const i of gourds) { if (i === A) continue; bt = await spot(i, 3.2); if (bt) { B = i; break; } }
  if (!bt) { console.log('f: no second pumpkin to stand by'); return; }
  const h = await p.evaluate((i) => { const q = window.__pw.world.map.pickups[i]; return { x: q.x, y: q.y, z: q.z }; }, B);
  await dev(p, { x: bt.x, z: bt.z, y: bt.y }); await wait(600); await dev(p, { gold: 1 }); await look(p, bt.yaw, bt.pitch + 0.05); await wait(1300);
  await shot(p, f('gold-lying')); clip('gold', 10.5, 0.2); await wait(1300);
  await dev(p, { x: h.x + Math.sin(bt.a) * 1.0, z: h.z + Math.cos(bt.a) * 1.0, y: h.y + 0.15 }); await wait(500); await look(p, bt.yaw, -0.5);
  await clear(p); await drive(p, 'return { build: n < 4 }');
  const took = await until(p, `window.__ev.some((e) => e[1] === 'grab')`, 2500);
  await wait(650); await look(p, bt.yaw, 0.02); await wait(250); await shot(p, f('gold-found'));
  console.log('f: took', took, JSON.stringify(await p.evaluate(() => window.__ev.filter((e) => e[1] === 'grab').map((e) => e.slice(1)))));
  await faceMe(p, { near: 'foe', d: 3.3, sp: 'wolf', hp: 400 }); await wait(900);
  await look(p, (await me(p)).yaw, 0.1); await wait(300); await clear(p);
  await drive(p, 'return { attack: n < 2 }');
  if (await until(p, `window.__ev.some((e) => e[1] === 'splat')`, 4000)) { await wait(140); await shot(p, f('gold-burst')); await wait(1000); await shot(p, f('gold-hat')); }
  await drive(p, 'return {}'); await wait(5200);
  // A fish, full in the face.
  await dev(p, { carry: 3 }); await wait(500); await clear(p); clip('fish', 3.2);
  await wait(300); await drive(p, 'return { attack: n < 2 }');
  if (await until(p, `window.__ev.some((e) => e[1] === 'splat')`, 4000)) { await wait(230); await shot(p, f('fish')); }
  await drive(p, 'return {}'); await wait(1500);
});

// ---- g: the honors, with the golden pumpkin found (set by hand, on top of whatever the battle gave me). ----
if (want('g')) await session('g', { sp: 'wolf' }, async ({ p, wait, clip }) => {
  await battle(p, { side: 'attack', name: 'Pippa' }); await drive(p, 'return {}'); await hook(p); await wait(1500);
  await horn(p); await wait(26000);
  await dev(p, { stats: { k: 2, gold: 1, five: 4, nick: 1, up: 2 } });
  await dev(p, { clock: 2 }); await wait(4500);
  await until(p, `window.__pw.game.g && window.__pw.game.g[0] === 1 && window.__pw.game.g[2] !== 'end'`, 60000);
  await wait(1200); await horn(p); await wait(14000); await dev(p, { clock: 2 });
  if (await until(p, `!document.querySelector('#results').hidden`, 90000)) { clip('results2', 4.5, 0.1); await wait(3600); await shot(p, f('results2')); await wait(900); }
});

// ---- h: a phone, held sideways: the settings, from the title. ----
if (want('h')) await session('h', { sp: 'wolf', w: 844, h: 390, touch: true, dsf: 2 }, async ({ p, wait }) => {
  await wait(1500); await p.tap('#btn-settings'); await wait(900);
  await p.evaluate(() => { const el = document.querySelector('#s-invert'); if (el) el.scrollIntoView({ block: 'center' }); }); await wait(400);
  await shot(p, f('settings'));
});

// ---- i: payback. The first foe knocks me down, a friend gets me up, and I knock that foe down in turn. ----
if (want('i')) await session('i', { sp: 'wolf' }, async ({ p, wait, clip }) => {
  await battle(p, { side: 'attack', name: 'Pippa' }); await drive(p, 'return {}'); await hook(p); await wait(1500);
  await horn(p); await wait(4200); await dev(p, { away: 'all' }); await wait(300);
  const quiet = await quietSpot(p), id = (await me(p)).id;
  await dev(p, { x: quiet.x, z: quiet.z, y: 12 }); await wait(900); await look(p, 0, -0.03);
  await dev(p, { hurt: 999 }); await wait(1600);
  const foe = await p.evaluate(() => window.__pw.game.nemesis || window.__pw.game.killer || 0);
  await dev(p, { rise: 1 }); await wait(3200); await look(p, 0, -0.05);
  console.log('i: knocked down by', foe, 'standing again', !(await me(p)).down);
  await clear(p); await dev(p, { who: foe, d: 1.8, hp: 1 }); await wait(900);
  clip('payback', 4.6, 0.2);
  await drive(p, 'return { attack: n % 26 < 4 }');
  const got = await until(p, `window.__ev.some((e) => e[1] === 'down' && e[3] === ${id})`, 8000);
  await drive(p, 'return {}');
  await wait(900);
  await shot(p, f('payback')); await wait(1200);
  console.log('i: payback landed', got);
});

console.log('errors', [...new Set(allErrs)].join(' | ') || 'none');
console.log('server:', S.log().split('\n').filter((l) => /CRASH|Error|error/.test(l)).slice(0, 5).join('\n') || 'clean');
S.stop(); setTimeout(() => process.exit(0), 300);
