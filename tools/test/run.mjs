// npm test: runs the fast rule checks from tools/netsim plus the Conquest bot battles, a few at a time.
// Most netsim scripts always exit 0 and say how they did in their last lines, so each one here is judged by
// its exit code AND its output: it must print the pass line and nothing that looks like a failure.
// node tools/test/run.mjs [name ...]   (names filter, e.g. `npm test -- conquest guard`)
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { cpus } from 'node:os';
const root = fileURLToPath(new URL('../..', import.meta.url)).replace(/\/$/, '');
const allPass = /all \d+ checks pass\s*$/;
const BAD = /\bFAIL|FAILED|PROBLEMS|THREW|NONE finished|[1-9]\d* wrong/;
const T = [
  { name: 'n64', file: 'tools/test/n64-check.mjs', noRoot: true, pass: allPass },
  // The rules, one creature or skill at a time.
  { name: 'bow', file: 'tools/netsim/bow-test.mjs', pass: allPass },
  { name: 'kick', file: 'tools/netsim/kick-test.mjs', pass: allPass },
  { name: 'beaver', file: 'tools/netsim/beaver-test.mjs', pass: allPass },
  { name: 'dash', file: 'tools/netsim/dash-test.mjs', pass: allPass },
  { name: 'guard', file: 'tools/netsim/guard-test.mjs', pass: allPass },
  { name: 'riposte', file: 'tools/netsim/riposte-test.mjs', pass: allPass },
  { name: 'perfect', file: 'tools/netsim/perfect-test.mjs', pass: allPass },
  { name: 'turns', file: 'tools/netsim/turns-test.mjs', pass: allPass },
  { name: 'regen', file: 'tools/netsim/regen-test.mjs', pass: allPass },
  { name: 'reel', file: 'tools/netsim/reel-test.mjs', pass: allPass },
  { name: 'pickup', file: 'tools/netsim/pickup-test.mjs', pass: allPass },
  { name: 'truce', file: 'tools/netsim/truce-test.mjs', pass: allPass },
  { name: 'down', file: 'tools/netsim/down-test.mjs', pass: allPass },
  { name: 'cheer', file: 'tools/netsim/cheer-test.mjs', pass: allPass },
  { name: 'charge', file: 'tools/netsim/charge-test.mjs', pass: allPass },
  { name: 'sneak', file: 'tools/netsim/sneak-test.mjs', pass: allPass },
  { name: 'switch', file: 'tools/netsim/switch-test.mjs', pass: allPass },
  { name: 'mend', file: 'tools/netsim/mend-test.mjs', pass: /\d+ ok, 0 failed\s*$/ },
  { name: 'walk', file: 'tools/netsim/walk-test.mjs', pass: /all ok\s*$/ },
  { name: 'lines', file: 'tools/netsim/lines-test.mjs', pass: /0 wrong[\s\S]*one line, gap: ok\s+silent other line, gap: ok\s*$/ },
  // The server staying up.
  { name: 'badspecies', file: 'tools/netsim/badspecies.mjs', pass: /no harm\s*$/ },
  { name: 'matchend', file: 'tools/netsim/matchend.mjs', pass: /12 matches ended: 12 told the players, server would have crashed 0 times/ },
  { name: 'fuzz-siege', file: 'tools/netsim/fuzz-mode.mjs', args: ['2'], env: { MODE: 'siege' }, pass: /finished[\s\S]*books balance\s*$/ },
  { name: 'fuzz-conquest', file: 'tools/netsim/fuzz-mode.mjs', args: ['2'], env: { MODE: 'conquest' }, pass: /finished[\s\S]*books balance\s*$/ },
  // The Updates notes on the title screen are well formed.
  { name: 'updates', file: 'tools/test/updates-check.mjs', noRoot: true, pass: allPass },
  // Everyone gets an honor at the end, and the right one.
  { name: 'honors', file: 'tools/test/honors-check.mjs', noRoot: true, pass: allPass },
  // Siege's stages: the outposts, then the fort, with hand-placed creatures.
  { name: 'siege-stages', file: 'tools/test/siege-stages.mjs', noRoot: true, pass: allPass },
  { name: 'siege-ram', file: 'tools/test/siege-ram.mjs', noRoot: true, pass: allPass },
  // Conquest, played out by bots (seeded, so a failure replays the same way).
  { name: 'conquest-6v6', file: 'tools/test/conquest-sim.mjs', args: ['3', '6', '1'], noRoot: true, pass: allPass },
  { name: 'conquest-2v2', file: 'tools/test/conquest-sim.mjs', args: ['2', '2', '101'], noRoot: true, pass: allPass },
  { name: 'conquest-8v8', file: 'tools/test/conquest-sim.mjs', args: ['1', '8', '201'], noRoot: true, pass: allPass },
  { name: 'conquest-16v16', file: 'tools/test/conquest-sim.mjs', args: ['1', '16', '301'], noRoot: true, pass: allPass },
];
const want = process.argv.slice(2);
const list = want.length ? T.filter((t) => want.some((w) => t.name.includes(w))) : T;
if (!list.length) { console.error('no tests match', want.join(' ')); process.exit(2); }
const TIMEOUT = 180e3, JOBS = Math.max(1, Math.min(4, cpus().length));

function run(t) {
  return new Promise((done) => {
    const t0 = Date.now(), args = [t.file, ...(t.noRoot ? [] : [root]), ...(t.args || [])];
    const p = spawn(process.execPath, args, { cwd: root, env: { ...process.env, ...t.env } });
    let out = ''; p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { out += d; });
    const kill = setTimeout(() => { out += `\n(timed out after ${TIMEOUT / 1000} s)`; p.kill('SIGKILL'); }, TIMEOUT);
    p.on('close', (code, sig) => {
      clearTimeout(kill);
      const why = code !== 0 ? `exit ${code ?? sig}` : BAD.test(out) ? 'printed a failure' : !t.pass.test(out) ? 'no pass line' : null;
      done({ t, ok: !why, why, out, secs: (Date.now() - t0) / 1000 });
    });
  });
}

const t0 = Date.now(), queue = [...list], results = [];
await Promise.all(Array.from({ length: JOBS }, async () => {
  while (queue.length) { const r = await run(queue.shift()); results.push(r); const last = r.out.trim().split('\n').pop(); console.log(`${r.ok ? 'ok  ' : 'FAIL'} ${r.t.name.padEnd(14)} ${r.secs.toFixed(1).padStart(5)} s  ${r.ok ? last : r.why}`); }
}));
const bad = results.filter((r) => !r.ok);
for (const r of bad) console.log(`\n---- ${r.t.name} (${r.why}): node ${r.t.file}${r.t.noRoot ? '' : ' .'} ${(r.t.args || []).join(' ')}\n${r.out.trim()}`);
console.log(`\n${results.length - bad.length} of ${results.length} passed in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
process.exit(bad.length ? 1 : 0);
