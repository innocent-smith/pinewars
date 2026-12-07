// A whole visit in pictures, for comparing one build's feel with another's: the title, choosing, the muster, a fight,
// a knockout dealt, knocked down, knocked out, a round's end and the results.
// PW_CORE=<playwright-core/index.mjs> node tools/scratch/joy-tour.mjs <tag> [siege|conquest]
import { serve, open, battle, dev, drive, look, shot, ROOT } from './joy-lib.mjs';
import { mkdirSync } from 'node:fs';
const [,, tag = 'x', mode = 'siege'] = process.argv;
const OUT = process.env.OUT || `${ROOT}/tools/scratch/out`;
mkdirSync(OUT, { recursive: true });
const PORT = +(process.env.PORT || 3161);
const S = await serve(PORT);
process.on('uncaughtException', (e) => { console.log('TEST ERROR', e.message.slice(0, 800)); S.stop(); process.exit(1); });
const { b, p, errs } = await open(PORT, { sp: process.env.SP || 'wolf' });
const f = (n) => `${OUT}/${tag}-${mode}-${n}.png`;
const wait = (ms) => p.waitForTimeout(ms);

await wait(2500); await shot(p, f('01-title'));
await p.evaluate(() => { document.querySelector('#name').value = 'Juniper'; });
await p.click('#btn-quick'); await wait(1200); await shot(p, f('02-choose'));
if (mode === 'conquest') await p.click('#mu-mode button[data-mode="conquest"]');
await p.click('.side[data-role="attack"]').catch(() => {});
await p.click('#btn-mu-go');
await p.waitForFunction(() => window.__pw.game.active && window.__pw.game.pred, null, { timeout: 120000 });
await drive(p, 'return {}');
await wait(mode === 'conquest' ? 9500 : 2500); await shot(p, f('03-muster'));
if (await p.evaluate(() => window.__pw.game.g?.[2] === 'prep')) await dev(p, { live: 1 }); await wait(700); await shot(p, f('04-horn'));
await wait(2600); await shot(p, f('05-hud'));

// A foe in front of me, standing still: three blows, then whatever it takes.
const me = () => p.evaluate(() => { const g = window.__pw.game; return { x: g.pred?.x, z: g.pred?.z, yaw: g.yaw, hp: g.self?.hp, alive: g.self?.alive, down: !!g.pred?.down }; });
await dev(p, { away: 'foes' }); await wait(300);
await dev(p, { near: 'foe', d: 1.7, still: 1, sp: 'badger' }); await wait(900);
await look(p, (await me()).yaw, -0.05);
await drive(p, 'return { attack: n % 26 < 4 }');
await wait(620); await shot(p, f('06-hit'));
await wait(2600); await shot(p, f('07-hit2'));
await wait(4200); await shot(p, f('08-knockdown'));
await wait(3000); await shot(p, f('09-after'));
await drive(p, 'return {}');

// Knocked down myself, then out.
await dev(p, { hurt: 999 }); await wait(1600); await shot(p, f('10-down'));
await dev(p, { hurt: 999 }); await wait(2200); await shot(p, f('11-out'));
await wait(3500); await shot(p, f('12-out-later'));
await p.waitForFunction(() => window.__pw.game.self && window.__pw.game.self.alive, null, { timeout: 60000 }).catch(() => {});
await wait(900); await shot(p, f('13-back'));

// The end of it.
if (mode === 'conquest') await dev(p, { tickets: [3, 60] }); else await dev(p, { clock: 2 });
await wait(4500); await shot(p, f('14-round-over'));
if (mode !== 'conquest') { // round two: straight to its end as well
  await p.waitForFunction(() => window.__pw.game.g && window.__pw.game.g[0] === 1 && window.__pw.game.g[2] !== 'end', null, { timeout: 60000 }).catch(() => {});
  await wait(1500); await shot(p, f('15-round-two'));
  await dev(p, { live: 1 }); await wait(1200); await dev(p, { clock: 2 }); await wait(4500); await shot(p, f('16-round-two-over'));
}
await p.waitForFunction(() => !document.querySelector('#results').hidden, null, { timeout: 90000 }).catch(() => console.log('no results screen'));
await wait(1800); await shot(p, f('17-results'));
await p.click('#btn-res-scores').catch(() => {}); await wait(500); await shot(p, f('18-scores'));
console.log('errors', [...new Set(errs)].join(' | ') || 'none');
console.log('server:', S.log().split('\n').filter((l) => /CRASH|Error|error/.test(l)).slice(0, 5).join('\n') || 'clean');
await b.close(); S.stop();
setTimeout(() => process.exit(0), 300);
