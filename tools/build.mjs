// Builds dist/: index.html, style.css and one bundled game.js, stamped with a build id.
// The id goes into the asset URLs (so browsers and Cloudflare can never mix versions) and into
// dist/build.json (so the server can turn away a page from an older build).
import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
const root = new URL('..', import.meta.url).pathname;
mkdirSync(root + 'dist', { recursive: true });
const r = await build({
  entryPoints: [root + 'client/src/main.js'], bundle: true, minify: process.env.DEV !== '1', sourcemap: process.env.DEV === '1',
  format: 'iife', target: 'es2020', outfile: root + 'dist/game.js', legalComments: 'none', metafile: true, logLevel: 'warning',
  define: { __LAB__: String(process.env.LAB === '1') }, // the sound lab's picks, in a lab build only (client/src/lab-picks.js)
});
// The sounds are made by a worker of its own (client/src/synth-worker.js).
await build({ entryPoints: [root + 'client/src/synth-worker.js'], bundle: true, minify: process.env.DEV !== '1', format: 'iife', target: 'es2020', outfile: root + 'dist/synth.js', legalComments: 'none', logLevel: 'warning' });
const css = readFileSync(root + 'client/style.css');
writeFileSync(root + 'dist/style.css', css);
const id = createHash('sha1').update(readFileSync(root + 'dist/game.js')).update(readFileSync(root + 'dist/synth.js')).update(css).digest('hex').slice(0, 10);
const html = readFileSync(root + 'client/index.html', 'utf8')
  .replace('<meta charset="utf-8">', `<meta charset="utf-8">\n<meta name="pw-build" content="${id}">`)
  .replace('href="/style.css"', `href="/style.css?v=${id}"`)
  .replace('src="/game.js"', `src="/game.js?v=${id}"`);
if (!html.includes(`game.js?v=${id}`) || !html.includes(`style.css?v=${id}`)) throw new Error('build: asset URLs not stamped');
writeFileSync(root + 'dist/index.html', html);
writeFileSync(root + 'dist/build.json', JSON.stringify({ build: id, at: new Date().toISOString() }) + '\n');
const bytes = Object.values(r.metafile.outputs).reduce((n, o) => n + o.bytes, 0);
console.log(`built dist/ ${id} (game.js ${(bytes / 1024).toFixed(0)} KB)`);
// The sound lab (soundlab.html) is built only when asked for (LAB=1, `npm run lab`), so a deploy never carries it.
const LAB = ['soundlab.html', 'soundlab.js', 'soundlab.css'];
if (process.env.LAB === '1') {
  await build({ entryPoints: [root + 'client/src/soundlab.js'], bundle: true, minify: false, format: 'iife', target: 'es2020', outfile: root + 'dist/soundlab.js', legalComments: 'none', logLevel: 'warning' });
  writeFileSync(root + 'dist/soundlab.css', readFileSync(root + 'client/soundlab.css'));
  writeFileSync(root + 'dist/soundlab.html', readFileSync(root + 'client/soundlab.html', 'utf8').replace('<meta charset="utf-8">', `<meta charset="utf-8">\n<meta name="pw-build" content="${id}">`));
  console.log('built the sound lab: /soundlab.html');
} else for (const f of LAB) rmSync(root + 'dist/' + f, { force: true });
