// Pine Wars server: serves the game page and runs private rooms over WebSockets.
import http from 'node:http';
import { readFile, writeFile, readdir, mkdir, rename } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { join, normalize, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import { WebSocketServer } from 'ws';
import { Room, warm, SIZES, SIZE } from './room.js';
import { loadDirect, directReady, closeDirect, sawWhoami, isHome, answer } from './direct.js';

const PORT = +(process.env.PORT || 3008);
const ROOT = fileURLToPath(new URL('../dist/', import.meta.url));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff': 'font/woff', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MAX_ROOMS = 60;

// The build this server belongs to. Pages from any other build are asked to reload.
let BUILD = 'dev';
try { BUILD = JSON.parse(readFileSync(new URL('../dist/build.json', import.meta.url), 'utf8')).build; } catch {}

const rooms = new Map();
let nextId = 1;

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/health') {
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify({ ok: true, build: BUILD, direct: directReady(), rooms: rooms.size, players: [...rooms.values()].reduce((n, r) => n + r.clients.size, 0) }));
    return;
  }
  // The server asking itself what the house looks like from outside (see direct.js).
  if (url.pathname.startsWith('/lab/mine/') && process.env.PW_LAB === '1') { labMine(req, res, url.pathname.slice(10)); return; }
  if (url.pathname === '/whereami') { sawWhoami(url.searchParams.get('k'), req.headers['cf-connecting-ip']); res.writeHead(204, { 'cache-control': 'no-store' }); res.end(); return; }
  let path = url.pathname;
  // Invite links look like /r/CODE; they load the same page.
  if (path === '/' || path.startsWith('/r/')) path = '/index.html';
  // Couch play: up to four players on one screen (its panels are this same game page, at /?seat=N).
  if (path === '/couch') path = '/couch.html';
  const file = normalize(join(ROOT, path));
  if (!file.startsWith(ROOT)) { res.writeHead(403); res.end(); return; }
  try {
    const body = await readFile(file);
    res.writeHead(200, {
      'content-type': TYPES[extname(file)] || 'application/octet-stream',
      // Stamped assets (?v=build) never change, so they can be kept; anything else is checked every time.
      'cache-control': extname(file) !== '.html' && url.searchParams.has('v') ? 'public, max-age=31536000, immutable' : 'no-cache',
      'x-content-type-options': 'nosniff',
    });
    res.end(body);
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain' }); res.end('Not found');
  }
});

// The sound lab's recordings (only with PW_LAB=1, which `npm run lab` sets and a deploy never does). A call recorded
// on a voice card is POSTed here and lands in sfx/mine/ as wolf_attack_mine_01.wav, numbered after what's there, so it
// can be measured beside the synth; DELETE moves one into sfx/mine/.deleted/. Only from this machine, only WAVs, only
// there, and only with the lab's own header (which a page on another site can't send here without asking first).
const MINE = fileURLToPath(new URL('../sfx/mine/', import.meta.url));
async function labMine(req, res, id) {
  const done = (code, body = {}) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)); };
  if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress) || req.headers['x-pw-lab'] !== '1') return done(403);
  try {
    if (req.method === 'POST' && /^[a-z0-9_]{1,40}$/.test(id)) {
      const parts = []; let n = 0;
      for await (const b of req) { if ((n += b.length) > 8e6) return done(413); parts.push(b); }
      const wav = Buffer.concat(parts);
      if (wav.toString('latin1', 0, 4) !== 'RIFF' || wav.toString('latin1', 8, 12) !== 'WAVE') return done(400);
      await mkdir(MINE, { recursive: true });
      const have = (await readdir(MINE)).map((f) => f.startsWith(id + '_mine_') && +(/^_mine_(\d+)\.wav$/.exec(f.slice(id.length))?.[1] || 0));
      const file = `${id}_mine_${String(Math.max(0, ...have) + 1).padStart(2, '0')}.wav`;
      await writeFile(MINE + file, wav, { flag: 'wx' });
      return done(200, { file });
    }
    if (req.method === 'DELETE' && /^[a-z0-9_]{1,40}_mine_\d{1,3}\.wav$/.test(id)) {
      await mkdir(MINE + '.deleted', { recursive: true });
      await rename(MINE + id, `${MINE}.deleted/${Date.now()}_${id}`);
      return done(200);
    }
    done(404);
  } catch (e) { done(e.code === 'ENOENT' ? 404 : 500); }
}

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 32 * 1024 });
const keys = new Map(); // key -> client, for opening a second line
const directs = new Set(); // direct lines, which aren't sockets

function makeCode() {
  for (;;) {
    let s = '';
    for (let i = 0; i < 5; i++) s += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
    if (!rooms.has(s)) return s;
  }
}

function cleanName(n) {
  const s = String(n || '').replace(/[^\p{L}\p{N} _.'-]/gu, '').trim().slice(0, 16);
  return s || 'Wanderer';
}

let stopping = false;
wss.on('connection', (ws, req) => {
  if (stopping) { ws.terminate(); return; }
  const c = {
    id: nextId++, lines: new Set([ws]), n: 0, key: '', name: 'Wanderer', room: null, sid: '', quit: false, since: Date.now(), species: 'wolf', team: 0,
    send(o) { this.sendRaw(JSON.stringify(o)); },
    // Every message is numbered and goes down every line the player has open; their page uses the first copy.
    sendRaw(s) {
      const out = '{"n":' + ++this.n + ',' + s.slice(1);
      for (const w of this.lines) if (w.readyState === 1 && w.bufferedAmount < 512 * 1024) w.send(out);
    },
    drop() { for (const w of this.lines) w.terminate(); },
  };
  ws.c = c; ws.alive = true; ws.msgs = 0; ws.ip = req.headers['cf-connecting-ip'] || '';
  ws.on('pong', () => { ws.alive = true; });
  ws.on('message', (data) => onText(ws, data.toString()));
  ws.on('close', (code, why) => onGone(ws, code, why));
  ws.on('error', (e) => console.log(`${new Date().toISOString()} socket error: ${e.code || e.message}`));
});

// A message down one of a player's lines: a socket, or the direct line of someone at home.
function onText(ws, data) {
    if (++ws.msgs > 120) return; // per-second budget, reset by the heartbeat below
    const c = ws.c;
    const tell = (o) => { if (ws.readyState === 1) ws.send(JSON.stringify(o)); }; // to this line alone, unnumbered
    let m;
    try { m = JSON.parse(data); } catch { return; }
    if (!m || typeof m.t !== 'string') return;
    const r = c.room;
    switch (m.t) {
      case 'hello': {
        if (r || ws.direct) return;
        if (BUILD !== 'dev' && m.build !== BUILD) {
          tell({ t: 'err', code: 'update', build: BUILD, msg: 'Pine Wars was just updated. Reload the page to play the new version.' });
          return;
        }
        c.name = cleanName(m.name);
        if (typeof m.sid === 'string') c.sid = m.sid.slice(0, 40);
        if (typeof m.species === 'string') c.species = m.species;
        if (m.mode === 'join') {
          const code = String(m.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
          const room = rooms.get(code);
          if (!room) { tell({ t: 'err', code: 'noroom', msg: `There's no room with the code ${code || '(blank)'}. Check the code, or start your own.` }); return; }
          if (room.clients.size >= 2 * Math.max(...SIZES)) { tell({ t: 'err', code: 'full', msg: 'That room is full.' }); return; }
          room.join(c, m.team);
        } else {
          // Full up: a room being held open for nobody makes way.
          if (rooms.size >= MAX_ROOMS) for (const e of rooms.values()) if (!e.clients.size) { e.close(); rooms.delete(e.code); break; }
          if (rooms.size >= MAX_ROOMS) { tell({ t: 'err', code: 'busy', msg: 'The server is full right now. Try again in a few minutes.' }); return; }
          const room = new Room(makeCode(), (rm) => rooms.delete(rm.code));
          rooms.set(room.code, room);
          if (m.mode === 'quick') { room.settings.size = SIZE; room.settings.bots = true; room.settings.mode = m.battle === 'conquest' ? 'conquest' : 'siege'; }
          room.join(c, m.mode === 'quick' ? m.team : undefined);
          if (m.mode === 'quick') room.start(c);
        }
        c.key = randomBytes(12).toString('hex'); keys.set(c.key, c);
        tell({ t: 'key', key: c.key });
        isHome(ws.ip, () => randomBytes(9).toString('hex')).then((yes) => { if (yes && c.room) tell({ t: 'home' }); });
        break;
      }
      case 'rtc': {
        // A page at home offering a direct line.
        if (!r || ws.direct || !ws.ip || typeof m.sdp !== 'string' || c.asking || directs.size > 40) return;
        c.asking = true; setTimeout(() => { c.asking = false; }, 2000);
        isHome(ws.ip, () => randomBytes(9).toString('hex')).then((yes) => {
          if (!yes || !c.room) return;
          answer(m.sdp, {
            onAnswer: (sdp) => tell({ t: 'rtc', sdp }),
            onLine: (line) => {
              if (!c.room) { line.close(); return; }
              for (const w of [...c.lines]) if (w.direct) w.close();
              line.c = c; c.lines.add(line); directs.add(line);
              console.log(`${new Date().toISOString()} play #${c.id}: at home, direct line open`);
            },
            onText: (line, s) => { if (line.c) onText(line, s); },
            onGone: (line) => { if (line.c && directs.delete(line)) onGone(line, 1000, 'direct line'); },
          });
        });
        break;
      }
      case 'line': {
        // A second line for a player already in a room.
        const o = keys.get(String(m.key));
        if (r || !o || !o.room || o.lines.size >= 5) { ws.close(4001, 'no such player'); return; }
        ws.c = o; o.lines.add(ws);
        break;
      }
      case 'in': if (r && r.game) r.game.queueInput(c.id, m.c, m.v); break;
      case 'team': if (r) r.setTeam(c, m.team); break;
      case 'species': if (r) r.setSpecies(c, m.sp); break;
      case 'switch': if (r) r.change(c, m.team, m.sp); break;
      case 'spawnat': if (r) r.setSpawn(c, m.f); break;
      case 'cheer': if (r && r.game) r.game.cheer(c.id); break;
      case 'settings': if (r) r.setSettings(c, m); break;
      case 'start': if (r) r.start(c); break;
      case 'lobby': if (r) r.backToLobby(c); break;
      case 'quit': c.quit = true; break; // leaving on purpose
      case 'ping': tell({ t: 'pong', c: m.c }); break;
      case 'stat': {
        // How the game is running for a player (numbers only), so a stutter can be traced to the line, the
        // server or their machine. Logged when something's off, else every few reports.
        const v = ['fps', 'slow', 'worst', 'gap', 'gaps', 'still', 'fix', 'late', 'sw', 'sh', 'dw', 'dh'].map((k) => Math.max(0, Math.min(99999, Math.round(+m[k] || 0))));
        c.stats = (c.stats || 0) + 1;
        const off = v[0] < 45 || v[1] > 3 || v[4] > 0 || v[5] > 150 || v[6] > 2 || (v[9] && v[11] && Math.abs((v[10] / v[11]) / (v[8] / v[9]) - 1) > 0.02);
        if (off || c.stats % 6 === 1) console.log(`${new Date().toISOString()} play #${c.id}${off ? ' ROUGH' : ''}: fps ${v[0]}, frames over 50ms ${v[1]} (worst ${v[2]}ms), longest wait for news ${v[3]}ms (over 200ms: ${v[4]}), others stood still ${v[5]}ms, own fixes over 0.3m ${v[6]}, lines ${c.lines.size}${[...c.lines].some((w) => w.direct) ? ' (one direct)' : ''}, slower line ${v[7]}ms behind, picture ${v[8]}x${v[9]} drawn ${v[10]}x${v[11]}${v[9] && v[11] && Math.abs((v[10] / v[11]) / (v[8] / v[9]) - 1) > 0.02 ? ' STRETCHED' : ''}`);
        break;
      }
      case 'dev':
        // Test-only teleport; the deployed server never sets PW_DEV.
        if (process.env.PW_DEV === '1' && r && r.game) {
          const P = r.game.players.get(c.id);
          if (P && P.st && Number.isFinite(m.x) && Number.isFinite(m.z)) { P.st.x = m.x; P.st.z = m.z; P.st.y = (m.y ?? 10); P.st.vy = 0; }
          // Put a bot beside you (mate or foe), hurt yourself as if by one, or hold the bots still (all but `keep`, an id).
          if (P && m.near) { const Q = [...r.game.players.values()].filter((q) => q.bot && q.alive && (q.team === P.team) === (m.near === 'mate'))[m.nth | 0]; if (Q) { if (m.sp && Q.st.species !== m.sp) { Q.want = m.sp; r.game.spawn(Q); } const a = P.st.yaw + (m.ang || 0), d = m.d ?? 2; Object.assign(Q.st, { x: P.st.x - Math.sin(a) * d, z: P.st.z - Math.cos(a) * d, y: P.st.y + 0.1, vx: 0, vz: 0 }); if (Number.isFinite(m.yaw)) { Q.st.yaw = Q.bot.yaw = m.yaw; } if (m.still) Q.bot.think = () => ({ mx: 0, mz: 0, yaw: Q.st.yaw, pitch: 0, b: m.b | 0 }); if (m.wake) delete Q.bot.think; if (Array.isArray(m.taps)) { const t0 = r.game.time, ev = m.every || 1e9; Q.bot.think = () => { const u = (r.game.time - t0) % ev; return { mx: 0, mz: 0, yaw: Q.st.yaw, pitch: 0, b: m.taps.some((t) => u >= t && u < t + 0.07) ? 1 : 0 }; }; } if (m.down) r.game.damage(Q, null, 999, 'wolf', {}); if (Number.isFinite(m.hp)) Q.hp = m.hp; } }
          if (P && Number.isFinite(m.hurt)) { const F = [...r.game.players.values()].find((q) => q.team !== P.team && q.alive); r.game.damage(P, F || null, m.hurt, m.cause || 'wolf', { facing: m.facing, from: [P.st.x, P.st.z - 2], dev: true }); }
          if (m.away) for (const Q of r.game.players.values()) if (Q.bot && Q.id !== m.keep && (m.away !== 'foes' || Q.team !== P.team)) { Q.st.x = 60; Q.st.z = -60; Q.bot.think = () => ({ mx: 0, mz: 0, yaw: 0, pitch: 0, b: 0 }); }
          if (m.live) r.game.phaseT = 0;
          if (Number.isFinite(m.clock)) r.game.phaseT = m.clock;
          if (Number.isFinite(m.ramAt) && r.game.ram) r.game.ram.s = Math.max(0, Math.min(r.game.map.ram.length, m.ramAt));
          if (Array.isArray(m.tickets) && r.game.cq) r.game.tickets = m.tickets.slice(0, 2).map((v) => Math.max(0, Number(v) || 0));
          if (Number.isFinite(m.downT)) for (const Q of r.game.players.values()) if (Q.alive && Q.st.down) Q.downT = m.downT;
          // Something in my paw; a thrown thing coming at me from a foe a few metres in front; counts toward the honors.
          if (P && Number.isInteger(m.carry)) P.st.carry = m.carry;
          if (P && Number.isInteger(m.pelt)) { const F = [...r.game.players.values()].find((q) => q.team !== P.team); const d = m.d ?? 5, fx = -Math.sin(P.st.yaw), fz = -Math.cos(P.st.yaw), sp = 12; r.game.projectiles.push({ id: r.game.nextProj++, kind: 'item', item: m.pelt, owner: F ? F.id : 0, team: 1 - P.team, lag: 0, x: P.st.x + fx * d, y: P.st.y + 1.5, z: P.st.z + fz * d, vx: -fx * sp, vy: 1.6 + (m.up || 0), vz: -fz * sp, life: 5 }); }
          // A friend gets me back on my feet (from wherever they are); a foe of my choosing (who: an id) put 2 m in front of me.
          if (P && m.rise && P.st.down) { const H = [...r.game.players.values()].find((q) => q !== P && q.team === P.team && q.alive && !q.st.down); if (H) r.game.help(H, P.id, 9); }
          if (P && Number.isInteger(m.who)) { const Q = r.game.players.get(m.who); if (Q && Q.alive && Q.bot) { const d = m.d ?? 2; Object.assign(Q.st, { x: P.st.x - Math.sin(P.st.yaw) * d, z: P.st.z - Math.cos(P.st.yaw) * d, y: P.st.y + 0.1, vx: 0, vz: 0, yaw: P.st.yaw + Math.PI }); Q.bot.yaw = Q.st.yaw; Q.bot.think = () => ({ mx: 0, mz: 0, yaw: Q.st.yaw, pitch: 0, b: 0 }); if (Number.isFinite(m.hp)) Q.hp = m.hp; } }
          // The pumpkin nearest me comes up golden (and is there to take).
          if (P && m.gold) { let best = -1, bd = 1e9; r.game.map.pickups.forEach((q, i) => { const d = Math.hypot(q.x - P.st.x, q.z - P.st.z); if (q.kind === 'pumpkin' && d < bd) { bd = d; best = i; } }); if (best >= 0) { r.game.pk[best] = 0; r.game.gold.add(best); } }
          if (P && m.stats && typeof m.stats === 'object') for (const [k, v] of Object.entries(m.stats)) if (k in P.stats && Number.isFinite(v)) P.stats[k] = v;
          if (Number.isInteger(m.piece)) { const pc = r.game.world.pieces[m.piece]; if (pc) r.game.damagePiece(m.piece, Number.isFinite(m.frac) ? pc.hp * m.frac : 1e6, null, m.hx ?? pc.x, pc.y + pc.sy / 2, m.hz ?? pc.z); }
        }
        break;
    }
}

function onGone(ws, code, why) {
    const c = ws.c;
    c.lines.delete(ws);
    if (ws.direct && c.lines.size && c.room) console.log(`${new Date().toISOString()} play #${c.id}: direct line closed`);
    if (c.lines.size && !c.quit) { if (code !== 1000 && code !== 1005) console.log(`${new Date().toISOString()} a line closed: code ${code}${ws.timedOut ? ' (no answer to heartbeat)' : ''}, lines left ${c.lines.size}`); return; }
    if (c.key) { keys.delete(c.key); c.key = ''; }
    for (const w of [...c.lines]) if (w.direct) w.close();
    // Why players leave (no names or addresses), so a dropped connection can be told from a crash.
    if (c.room) console.log(`${new Date().toISOString()} left: code ${code}${why && why.length ? ' ' + String(why).slice(0, 40) : ''}${c.quit ? ' (quit)' : ''}${ws.timedOut ? ' (no answer to heartbeat)' : ''} after ${Math.round((Date.now() - c.since) / 1000)}s, room ${c.room.state}, rooms ${rooms.size}`);
    if (c.room) c.room.leave(c); c.room = null;
}

// Heartbeat: drop dead sockets and reset the message budget each second.
setInterval(() => {
  for (const w of wss.clients) w.msgs = 0;
  // A page pings down its direct line every couple of seconds; one that's gone quiet has gone.
  for (const w of [...directs]) { w.msgs = 0; if (Date.now() - w.heard > 8000) w.close(); }
}, 1000);
setInterval(() => {
  for (const w of wss.clients) {
    if (!w.alive) { w.timedOut = true; w.terminate(); continue; }
    w.alive = false;
    try { w.ping(); } catch {}
  }
}, 15000);

// Report a server that can't keep up.
{
  let due = performance.now() + 500, worst = 0, at = 0;
  setInterval(() => {
    const now = performance.now(); worst = Math.max(worst, now - due); due = now + 500;
    if (worst > 120 && now - at > 30000) { console.log(`${new Date().toISOString()} slow: the server was blocked for ${Math.round(worst)} ms, rooms ${rooms.size}`); at = now; worst = 0; }
  }, 500);
}

// A shutdown (a new version going out): tell everyone, close cleanly, and go.
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => {
  if (stopping) return;
  stopping = true; server.close();
  console.log(`${new Date().toISOString()} ${sig}: shutting down, rooms ${rooms.size}`);
  for (const w of wss.clients) try { w.send('{"t":"bye"}'); w.close(1012, 'restart'); } catch {}
  for (const w of [...directs]) w.close();
  setTimeout(() => { closeDirect(); process.exit(0); }, 400);
});
process.on('uncaughtException', (e) => { console.error(`${new Date().toISOString()} CRASH`, e); process.exit(1); });

warm();
await loadDirect();
server.listen(PORT, () => console.log(`Pine Wars listening on :${PORT}`));
