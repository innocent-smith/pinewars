// Tile screenshots into one sheet using the browser: node tools/tile.mjs out.png cols w h a.png b.png ...
import { chromium } from '/home/jake/bin/portal-edits/node_modules/playwright-core/index.mjs';
import { readFileSync } from 'node:fs';
const [,, out, cols, w, h, ...files] = process.argv;
const browser = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome' });
const rows = Math.ceil(files.length / +cols);
const p = await browser.newPage({ viewport: { width: +cols * (+w + 6), height: rows * (+h + 6) } });
const imgs = files.map((f) => `<img src="data:image/png;base64,${readFileSync(f).toString('base64')}" style="width:${w}px;height:${h}px">`).join('');
await p.setContent(`<body style="margin:0;background:#2a1d15;display:grid;grid-template-columns:repeat(${cols},${w}px);gap:6px">${imgs}</body>`);
await p.screenshot({ path: out, fullPage: true });
await browser.close();
