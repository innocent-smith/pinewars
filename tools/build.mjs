// Builds dist/: index.html, style.css and one bundled game.js, stamped with a build id.
// The id goes into the asset URLs (so browsers and Cloudflare can never mix versions) and into
// dist/build.json (so the server can turn away a page from an older build).
import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execSync } from 'node:child_process';
const root = new URL('..', import.meta.url).pathname;
const git = (args) => execSync('git ' + args, { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
mkdirSync(root + 'dist', { recursive: true });
const r = await build({
  entryPoints: [root + 'client/src/main.js'], bundle: true, minify: process.env.DEV !== '1', sourcemap: process.env.DEV === '1',
  format: 'iife', target: 'es2020', outfile: root + 'dist/game.js', legalComments: 'none', metafile: true, logLevel: 'warning',
  define: { __LAB__: String(process.env.LAB === '1') }, // the sound lab's picks, in a lab build only (client/src/lab-picks.js)
});
// The sounds are made by a worker of its own (client/src/synth-worker.js).
await build({ entryPoints: [root + 'client/src/synth-worker.js'], bundle: true, minify: process.env.DEV !== '1', format: 'iife', target: 'es2020', outfile: root + 'dist/synth.js', legalComments: 'none', logLevel: 'warning' });
// Couch play's page (couch.html): it only holds the panels, each of which is the game page itself.
await build({ entryPoints: [root + 'client/src/couch.js'], bundle: true, minify: process.env.DEV !== '1', format: 'iife', target: 'es2020', outfile: root + 'dist/couch.js', legalComments: 'none', logLevel: 'warning' });
// Keep the lettering available on networks that block third-party fonts. The asset hashes in the
// bundled CSS also update the build id whenever a font or illustration changes.
await build({
  entryPoints: [root + 'client/style.css'], outfile: root + 'dist/style.css', bundle: true,
  loader: { '.woff2': 'file', '.woff': 'file', '.svg': 'file' }, assetNames: 'art/[name]-[hash]',
});
for (const pkg of ['@fontsource/alegreya-sans', '@fontsource-variable/grenze-gotisch']) {
  writeFileSync(root + 'dist/art/' + pkg.split('/')[1] + '-LICENSE.txt', readFileSync(root + 'node_modules/' + pkg + '/LICENSE'));
}
const css = readFileSync(root + 'dist/style.css');
// The recorded sounds (client/sounds/, from tools/ship-sounds.mjs) in one file, with an index of where each take is.
const SND = root + 'client/sounds/';
let pack = Buffer.alloc(0);
if (existsSync(SND + 'sounds.json')) {
  const index = {}, bufs = []; let at = 0;
  for (const [name, { gain, files }] of Object.entries(JSON.parse(readFileSync(SND + 'sounds.json', 'utf8')))) {
    index[name] = { gain, parts: files.map((f) => { const b = readFileSync(SND + f); bufs.push(b); at += b.length; return [at - b.length, b.length]; }) };
  }
  pack = Buffer.concat(bufs);
  writeFileSync(root + 'dist/sounds.bin', pack);
  writeFileSync(root + 'dist/sounds.json', JSON.stringify(index));
} else for (const f of ['sounds.bin', 'sounds.json']) rmSync(root + 'dist/' + f, { force: true });
// The title theme (client/music/theme.mp3), fetched on its own so the game never waits for it.
const THEME = root + 'client/music/theme.mp3';
const theme = existsSync(THEME) ? readFileSync(THEME) : Buffer.alloc(0);
if (theme.length) writeFileSync(root + 'dist/theme.mp3', theme); else rmSync(root + 'dist/theme.mp3', { force: true });
const id = createHash('sha1').update(readFileSync(root + 'dist/game.js')).update(readFileSync(root + 'dist/synth.js')).update(readFileSync(root + 'dist/couch.js')).update(readFileSync(root + 'client/couch.html')).update(css).update(pack).update(theme).digest('hex').slice(0, 10);
const html = readFileSync(root + 'client/index.html', 'utf8')
  .replace('<meta charset="utf-8">', `<meta charset="utf-8">\n<meta name="pw-build" content="${id}">`)
  .replace('href="/style.css"', `href="/style.css?v=${id}"`)
  .replace('src="/game.js"', `src="/game.js?v=${id}"`);
if (!html.includes(`game.js?v=${id}`) || !html.includes(`style.css?v=${id}`)) throw new Error('build: asset URLs not stamped');
writeFileSync(root + 'dist/index.html', html);
const couch = readFileSync(root + 'client/couch.html', 'utf8')
  .replace('<meta charset="utf-8">', `<meta charset="utf-8">\n<meta name="pw-build" content="${id}">`)
  .replace('href="/style.css"', `href="/style.css?v=${id}"`)
  .replace('src="/couch.js"', `src="/couch.js?v=${id}"`);
if (!couch.includes(`couch.js?v=${id}`) || !couch.includes(`style.css?v=${id}`)) throw new Error('build: couch asset URLs not stamped');
writeFileSync(root + 'dist/couch.html', couch);
// The commit it's built from too, so anyone can see what's live at /build.json (tools/ship.sh --status). The server
// deploying itself passes PW_COMMIT (it builds from an export, with no .git); "dirty" means changes not committed.
let commit = process.env.PW_COMMIT || '', dirty = false;
if (!commit) try { commit = git('rev-parse HEAD'); dirty = git('status --porcelain --untracked-files=no') !== ''; } catch {}
writeFileSync(root + 'dist/build.json', JSON.stringify({ build: id, at: new Date().toISOString(), ...(commit && { commit }), ...(dirty && { dirty }) }) + '\n');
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
