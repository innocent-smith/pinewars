import { serve, open, battle, dev, drive, look, shot, HERE } from './joy-lib.mjs';
const PORT = 3175, S = await serve(PORT);
const { b, p, errs } = await open(PORT, { sp: 'wolf', w: 640, h: 360, store: { 'pw.coach': ['strike', 'lunge', 'block', 'riposte', 'draw', 'kick', 'spray', 'cheer', 'skill:wolf'] } });
const wait = (ms) => p.waitForTimeout(ms);
await battle(p, { side: 'attack' }); await drive(p, 'return {}'); await dev(p, { clock: 60 }); await wait(1500);
const m = await p.evaluate(() => { const g = window.__pw.game; return { x: g.pred.x, z: g.pred.z, yaw: g.yaw }; });
console.log('spawn', JSON.stringify(m));
let i = 0;
for (const [f, r] of [[6, 9], [6, -9], [0, 13], [0, -13], [13, 0], [12, 10], [12, -10], [-6, 14]]) {
  const x = m.x - Math.sin(m.yaw) * f + Math.cos(m.yaw) * r, z = m.z - Math.cos(m.yaw) * f - Math.sin(m.yaw) * r;
  await dev(p, { x, z, y: 12 }); await wait(1300); await look(p, m.yaw, -0.03); await wait(200);
  const at = await p.evaluate(() => { const g = window.__pw.game; return [g.pred.x.toFixed(1), g.pred.z.toFixed(1)]; });
  console.log(i, f, r, 'asked', x.toFixed(1), z.toFixed(1), 'at', at.join(','));
  await shot(p, `${HERE}/tools/scratch/out/spot-${i++}.png`);
}
await b.close(); S.stop(); setTimeout(() => process.exit(0), 300);
