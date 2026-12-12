// A room is a private lobby reached by its code or invite link. It runs one match at a time.
import { Game } from './game.js';
import { pickSpecies } from './bot.js';
import { SPECIES_IDS } from '../shared/species.js';
import { SIM_DT } from '../shared/sim.js';
import { MODES } from '../shared/maps.js';

const BOT_NAMES = ['Bramble', 'Thistle', 'Moss', 'Rowan', 'Hazel', 'Burdock', 'Sorrel', 'Juniper', 'Fern', 'Alder', 'Clover', 'Nettle',
  'Briar', 'Teasel', 'Pip', 'Wren', 'Acorn', 'Tansy', 'Yarrow', 'Bracken', 'Hawthorn', 'Sloe', 'Pebble', 'Larch',
  'Sedge', 'Gorse', 'Heather', 'Willow', 'Aspen', 'Burr', 'Catkin', 'Mallow', 'Lichen', 'Rush', 'Ivy', 'Hemlock'];

// Creatures a side the host can choose, and the one a new room (and Quick play) starts with.
export const SIZES = [2, 4, 6, 8, 12, 16];
export const SIZE = 16;

// Build everything a first match builds (each map's routes, warm code), so the first one of each kind doesn't stall.
export function warm() {
  for (const mode of MODES) {
    const r = new Room('WARM', () => {});
    r.settings.size = 6; r.settings.mode = mode;
    const c = { id: 0, name: 'warm', species: 'fox', send() {}, sendRaw() {} };
    r.join(c); r.start(c); r.stop();
    for (let i = 0; i < 600; i++) { r.game.step(); if (i % 2) r.sendSnapshot(); }
    r.close();
  }
}

export class Room {
  constructor(code, onEmpty) {
    this.code = code;
    this.onEmpty = onEmpty;
    this.clients = new Map();
    this.bots = new Map(); // id -> { id, name, team, species }
    this.host = null;
    this.settings = { size: SIZE, bots: true, mode: 'siege' };
    this.state = 'lobby';
    this.game = null;
    this.timer = null;
    this.nextBot = 100000;
    this.lastResult = null;
    this.past = new Map(); // players who dropped mid-match: page id -> { team, stats }
    this.emptyT = null;
  }

  humans(team) { let n = 0; for (const c of this.clients.values()) if (team == null || c.team === team) n++; return n; }

  // want: the side they'd like, if any. (Only asked for when it was chosen, so it wins over the side a player had
  // before they dropped out; coming back from a drop, nothing is asked and they go back to their old side.)
  join(c, want) {
    // The same page coming back before its old socket was noticed to be dead: let the old one go.
    if (c.sid) for (const o of [...this.clients.values()]) if (o !== c && o.sid === c.sid) { o.room = null; this.leave(o); o.drop(); }
    clearTimeout(this.emptyT); this.emptyT = null;
    c.room = this;
    const past = c.sid && this.past.get(c.sid);
    c.team = this.roomOn(want) ? want
      : past && this.humans(past.team) < this.settings.size ? past.team
      : this.humans(0) <= this.humans(1) ? 0 : 1;
    if (!SPECIES_IDS.includes(c.species)) c.species = 'wolf';
    this.clients.set(c.id, c);
    if (this.host == null) this.host = c.id;
    if (this.game) {
      this.fillBots();
      const P = this.game.addPlayer({ id: c.id, name: c.name, team: c.team, species: c.species });
      if (past) P.stats = past.stats;
      c.send({ t: 'init', ...this.game.initFor() });
      if (!this.timer) this.run();
    }
    this.broadcastRoom();
  }

  leave(c) {
    this.clients.delete(c.id);
    if (this.game) {
      const P = this.game.players.get(c.id);
      if (P && c.sid) this.past.set(c.sid, { team: c.team, stats: P.stats });
      this.game.removePlayer(c.id);
    }
    if (this.host === c.id) this.host = this.clients.size ? this.clients.keys().next().value : null;
    if (!this.clients.size) {
      // Nobody left. Hold the room (and its battle) where it is for a minute in case the connection dropped.
      this.stop();
      clearTimeout(this.emptyT);
      // (A lobby with no battle in it isn't worth keeping as long.)
      if (!c.quit) this.emptyT = setTimeout(() => this.onEmpty(this), this.game ? 60000 : 20000);
      else this.onEmpty(this);
      return;
    }
    if (this.game) this.fillBots();
    this.broadcastRoom();
  }

  // Is there a place on that side for another player? Bots don't count: they make way.
  roomOn(team) { return (team === 0 || team === 1) && this.humans(team) < this.settings.size; }

  // In the lobby.
  setTeam(c, team) {
    if (this.game) { this.change(c, team); return; }
    if (c.team === team || !this.roomOn(team)) return;
    c.team = team;
    this.broadcastRoom();
  }

  // Mid-battle: another creature, the other side, or both at once.
  change(c, team, sp) {
    const g = this.game, P = g && g.players.get(c.id);
    if (!P) return;
    if (team !== 0 && team !== 1) team = c.team;
    const side = team !== c.team, now = Date.now();
    if (side) {
      const no = (g.round === 1 || g.cq) && g.phase === 'end' ? 'The battle is over.'
        : !this.roomOn(team) ? 'That side is full of players.'
        : now - (c.movedAt || 0) < 2000 ? 'Give it a moment before switching sides again.' : '';
      if (no) { c.send({ t: 'note', msg: no }); return; }
      c.movedAt = now;
      c.team = team;
    }
    if (SPECIES_IDS.includes(sp)) c.species = P.want = sp;
    g.change(P, team);
    if (side) this.fillBots();
    this.broadcastRoom();
  }

  // Conquest: where to come back after being knocked out.
  setSpawn(c, i) {
    const P = this.game && this.game.players.get(c.id);
    if (P && this.game.cq) this.game.setSpawn(P, i);
  }

  setSpecies(c, sp) {
    if (!SPECIES_IDS.includes(sp)) return;
    c.species = sp;
    if (this.game) { const P = this.game.players.get(c.id); if (P) { P.want = sp; this.game.latePick(P); } }
    this.broadcastRoom();
  }

  setSettings(c, s) {
    if (c.id !== this.host) return;
    if (SIZES.includes(s.size)) this.settings.size = s.size;
    if (typeof s.bots === 'boolean') this.settings.bots = s.bots;
    // (The kind of battle can only change between battles.)
    if (MODES.includes(s.mode) && !this.game) this.settings.mode = s.mode;
    if (this.game) this.fillBots();
    this.broadcastRoom();
  }

  // Keep each side at the chosen size: bots fill the gaps and step aside when someone joins.
  fillBots() {
    const want = this.settings.bots ? this.settings.size : 0;
    for (const team of [0, 1]) {
      const humans = this.humans(team);
      // The last to go is taken from the end: one that's knocked out, if there is one.
      const up = (b) => { const P = this.game && this.game.players.get(b.id); return !P ? 0 : !P.alive ? 2 : P.st.down ? 1 : 0; };
      const mine = [...this.bots.values()].filter((b) => b.team === team).sort((a, b) => up(a) - up(b));
      let need = Math.max(0, want - humans) - mine.length;
      while (need < 0) { const b = mine.pop(); this.bots.delete(b.id); if (this.game) this.game.removePlayer(b.id); need++; }
      while (need > 0) {
        const used = new Set([...this.bots.values()].map((b) => b.name));
        const name = BOT_NAMES.find((n) => !used.has(n)) || 'Twig';
        const atk = this.game ? (this.game.cq ? Math.random() < 0.5 : this.game.attackers() === team) : team === 0;
        // (What's on this side already, players and bots, as they'll next come back, so bots keep to its share of foxes.)
        const others = [...[...this.clients.values()].filter((c) => c.team === team).map((c) => c.species),
          ...[...this.bots.values()].filter((o) => o.team === team).map((o) => { const P = this.game && this.game.players.get(o.id); return (P && (P.want || P.st.species)) || o.species; })];
        const b = { id: this.nextBot++, name, team, species: pickSpecies(atk, others, want) };
        this.bots.set(b.id, b);
        if (this.game) this.game.addPlayer({ ...b, bot: true });
        need--;
      }
    }
  }

  start(c) {
    if (c && c.id !== this.host) return;
    if (this.game) return;
    this.state = 'playing';
    this.lastResult = null;
    this.game = new Game(this);
    for (const cl of this.clients.values()) this.game.addPlayer({ id: cl.id, name: cl.name, team: cl.team, species: cl.species });
    this.bots.clear();
    this.fillBots();
    this.past.clear();
    this.sendInit();
    this.broadcastRoom();
    this.run();
  }

  run() {
    this.stop();
    let last = performance.now(), acc = 0, n = 0;
    this.timer = setInterval(() => {
      const now = performance.now();
      acc += Math.min(0.25, (now - last) / 1000); last = now;
      // A few steps at most before letting messages through, so one slow moment can't snowball.
      for (let k = 0; acc >= SIM_DT && k < 4; k++) {
        acc -= SIM_DT;
        if (!this.game) return;
        this.game.step();
        if (++n % 2 === 0 && this.game) this.sendSnapshot(); // (the step may have ended the match)
      }
    }, 1000 / 60);
  }

  close() { clearTimeout(this.emptyT); this.emptyT = null; this.stop(); this.game = null; }

  stop() { if (this.timer) clearInterval(this.timer); this.timer = null; }

  onMatchOver(winner) {
    const g = this.game;
    this.lastResult = { winner, mode: g.mode, results: g.results.map((r) => (r === false || r == null ? -1 : Math.round(r))), best: g.best.map((b) => Math.round(b * 10) / 10), posts: g.cq ? undefined : g.taken, postsOf: g.cq ? undefined : g.posts.length, board: g.scoreboard(), honors: g.honors(), roster: this.roster(),
      held: g.cq ? g.flags.map((f) => f.own) : undefined, tickets0: g.cq ? g.ticketsStart : undefined, hist: g.cq ? (g.cqHist || []).slice(-200) : undefined };
    this.broadcast({ t: 'over', ...this.lastResult });
    this.stop();
    this.game = null;
    this.state = 'lobby';
    this.bots.clear();
    this.broadcastRoom();
  }

  backToLobby(c) {
    if (c.id !== this.host || !this.game) return;
    this.stop(); this.game = null; this.state = 'lobby'; this.bots.clear();
    this.broadcast({ t: 'over', winner: null, results: [], board: [], roster: [] });
    this.broadcastRoom();
  }

  sendInit() {
    const init = { t: 'init', ...this.game.initFor() };
    this.broadcast(init);
  }

  sendSnapshot() {
    if (!this.game) return;
    const base = JSON.stringify(this.game.snapshot());
    const body = base.slice(1);
    for (const c of this.clients.values()) {
      const me = this.game.selfState(c.id);
      c.sendRaw('{"me":' + JSON.stringify(me) + ',' + body);
    }
  }

  roster() {
    const list = [];
    for (const c of this.clients.values()) list.push({ id: c.id, name: c.name, team: c.team, sp: c.species, bot: false, host: c.id === this.host });
    for (const b of this.bots.values()) {
      const P = this.game && this.game.players.get(b.id);
      list.push({ id: b.id, name: b.name, team: b.team, sp: P && P.st ? P.st.species : b.species, bot: true });
    }
    return list;
  }

  broadcastRoom() {
    for (const c of this.clients.values()) c.send({ t: 'room', code: this.code, you: c.id, host: this.host, state: this.state, settings: this.settings, roster: this.roster(), last: this.lastResult });
  }

  broadcast(o) { const s = JSON.stringify(o); for (const c of this.clients.values()) c.sendRaw(s); }
}
