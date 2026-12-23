// The one room this server hosts: who is in it, the lobby, the match clock, and what happens when somebody drops out.
import { randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import type { WebSocket } from 'ws';
import { CHEAT_MP, clamp, COLORS, ECONOMY, MAX_PLAYERS, other, PING_TIME, SQUAD, TEAMS, type Difficulty, type StyleChoice, type Team } from '../shared/defs.ts';
import { applyTuning, FIELDS, ownerOf, showStat, statNow, type StatValue, type Tuning } from '../shared/tuning.ts';
import { ANY_MAP, optionsKey } from '../shared/gen/options.ts';
import { goodSeed, SEED_MAX } from '../shared/mapgen.ts';
import { mapOf, type MapKey } from '../shared/maps.ts';
import { CLOSE, encodeSnapshot, ENT, parseClient, PROTOCOL, type ClientMsg, type Phase, type Role, type RoomState, type ServerMsg } from '../shared/protocol.ts';
import { World } from '../shared/world.ts';
import { Game, type Player } from '../sim/game.ts';
import { setRally } from '../sim/rally.ts';
import { viewFor } from '../sim/view.ts';
import type { PerfLog } from './perf.ts';

export const TICK = 1 / 30;
export interface RoomOptions { holdMs?: number; standInMs?: number; loadMs?: number; countdownMs?: number; /** how long a connection may stay without asking for a place */ idleMs?: number; /** this PC's own address, to tell in the log who plays on it */ self?: string; log?: (s: string) => void; perf?: PerfLog }
interface Member {
  id: number; token: string; name: string; team: Team; role: Role; color: number; ready: boolean; host: boolean; inMatch: boolean; loaded: boolean;
  conn: Conn | null; goneAt: number;
}
interface Conn { ws: WebSocket; ip: string; member: Member | null; budget: number; budgetAt: number; dropped: number; alive: boolean; openedAt: number; marks: number; rallies: number; talks: number; pingAt: number; rtt: number; /** sent its load times already */ told: boolean; /** has asked for a place, so it is a page of ours, perhaps waiting on the join form */ greeted: boolean }

const same = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };

export class Room {
  private opt: Required<Pick<RoomOptions, 'holdMs' | 'standInMs' | 'loadMs' | 'countdownMs' | 'idleMs' | 'self' | 'log'>>;
  private members: Member[] = []; private conns = new Set<Conn>();
  private nextId = 1; private map: MapKey = 'crossroads'; private seed = 0; private options = ANY_MAP;
  phase: Phase = 'lobby'; game: Game | null = null;
  private locked = false; private difficulty: Difficulty = 'normal'; private style: StyleChoice = 'random'; private tickets = 300; private sandbox = false; private cheats = false; private tuning: Tuning = {}; private tuned = '{}'; private userPaused = false;
  private phaseAt = 0; private loadFrom = 0; private results: RoomState['results'] = null;
  private perf: PerfLog | undefined; private last = 0; private acc = 0; private snapAcc = 0; private snapN = 0; private timers: NodeJS.Timeout[] = [];

  constructor(o: RoomOptions = {}) {
    this.perf = o.perf;
    this.opt = { holdMs: o.holdMs ?? 120_000, standInMs: o.standInMs ?? 20_000, loadMs: o.loadMs ?? 30_000, countdownMs: o.countdownMs ?? 3000, idleMs: o.idleMs ?? 60_000, self: o.self ?? '', log: o.log ?? (() => {}) };
  }
  start() { this.last = performance.now(); this.timers.push(setInterval(() => this.tick(), 8), setInterval(() => this.heartbeat(), 2500)); this.perf?.room('opened', this.settings()); }
  stop() { this.timers.forEach(clearInterval); this.timers = []; applyTuning({}); }

  // ---------- connections ----------
  connect(ws: WebSocket, ip: string) {
    const c: Conn = { ws, ip, member: null, budget: 240, budgetAt: performance.now(), dropped: 0, alive: true, openedAt: performance.now(), marks: 0, rallies: 0, talks: 0, pingAt: 0, rtt: 0, told: false, greeted: false };
    this.conns.add(c);
    ws.on('pong', () => { c.alive = true; if (c.pingAt) c.rtt = Math.max(c.rtt, performance.now() - c.pingAt); c.pingAt = 0; });
    ws.on('close', code => this.disconnected(c, code));
    ws.on('message', (data, binary) => {
      c.alive = true; if (!this.conns.has(c)) return;
      // 120 messages a second with room for bursts; a normal client sends about 35
      const now = performance.now(); c.budget = Math.min(240, c.budget + (now - c.budgetAt) * 0.12) - 1; c.budgetAt = now;
      if (c.budget < 0) { if (++c.dropped > 200) ws.close(CLOSE.BAD, 'Too many messages'); return; }
      const m = binary ? null : parseClient(String(data));
      if (!m) { if (++c.dropped > 20) ws.close(CLOSE.BAD, 'Bad messages'); return; }
      try { if (m.t === 'hello') this.hello(c, m); else if (c.member?.conn === c) this.handle(c, c.member, m); else if (m.t === 'ping') this.pong(c, m.n); } // the join form pings too: unanswered, it would think the server is gone
      catch (e) { this.opt.log(`error handling "${m.t}": ${(e as Error).stack}`); }
      this.perf?.message(m.t, performance.now() - now);
    });
  }
  private send(c: Conn | null, m: ServerMsg) { if (c && c.ws.readyState === 1) c.ws.send(JSON.stringify(m)); }
  private pong(c: Conn, n: number) { this.send(c, { t: 'pong', n }); }
  private heartbeat() { // a connection that misses a whole round is dead, even if the network never said so
    const now = performance.now();
    for (const c of this.conns) {
      if (!c.alive || (!c.greeted && now - c.openedAt > this.opt.idleMs)) { c.ws.terminate(); continue; }
      c.alive = false; c.marks = c.rallies = c.talks = 0; if (c.ws.readyState === 1) { c.pingAt = performance.now(); c.ws.ping(); }
    }
  }

  private hello(c: Conn, m: Extract<ClientMsg, { t: 'hello' }>) {
    if (c.member) return; c.greeted = true; const samePC = c.ip === this.opt.self;
    /** `short` is for the log */
    const deny = (short: string, why: string, form = true) => { this.perf?.room(short ? 'refused' : 'page', short ? { why: short, samePC } : { samePC }); this.send(c, { t: 'denied', why, form }); };
    if (m.v !== PROTOCOL) return deny('old page', 'The game was updated. Refresh this page.', false);
    const back = m.token ? this.members.find(p => same(p.token, m.token)) : undefined;
    if (back) {
      if (back.conn && !m.takeover) return deny('place in use', '');
      const old = back.conn, away = old ? 0 : Math.round((performance.now() - back.goneAt) / 100) / 10; this.perf?.room('returned', { id: back.id, away, tookOver: !!old, host: back.host, samePC }); this.attach(c, back);
      if (old) { old.member = null; old.ws.close(CLOSE.REPLACED, 'Opened in another tab'); }
      this.opt.log(`${back.name} reconnected`); return;
    }
    if (!m.name) return deny(m.token ? 'place gone' : '', ''); // a returning tab whose place is gone: show the form
    if (this.locked) return deny('locked', 'The host has locked the room.');
    if (this.members.length >= MAX_PLAYERS) return deny('full', `The room is full (${MAX_PLAYERS} players).`);
    const p: Member = {
      id: this.nextId++, token: randomBytes(16).toString('hex'), name: this.freeName(m.name), team: 0, role: this.freeCommander(0) ? 'commander' : 'officer',
      color: COLORS.findIndex((_, i) => !this.members.some(x => x.color === i)), ready: false, host: !this.members.length, inMatch: false, loaded: false, conn: null, goneAt: 0,
    };
    this.members.push(p); this.perf?.room('joined', { id: p.id, role: p.role, side: p.team + 1, host: p.host, samePC, players: this.members.length }); this.attach(c, p); this.opt.log(`${p.name} joined from ${c.ip}${p.host ? ' (host)' : ''}`);
  }
  private attach(c: Conn, p: Member) {
    c.member = p; p.conn = c; p.goneAt = 0; p.loaded = false;
    const g = this.player(p); if (g) { g.seen.clear(); this.game!.setConnected(g, true); if (p.role === 'commander' && this.game!.teams[p.team].ai) this.game!.teams[p.team].ai = false; }
    this.send(c, { t: 'welcome', token: p.token, you: p.id }); this.send(c, { t: 'tuning', set: this.inForce() }); this.broadcast();
  }
  private disconnected(c: Conn, code: number) {
    this.conns.delete(c); const p = c.member; if (!p || p.conn !== c) return;
    p.conn = null; p.goneAt = performance.now(); this.opt.log(`${p.name} lost connection`); this.perf?.room('dropped', { id: p.id, code, host: p.host, phase: this.phase });
    const g = this.player(p); if (g && this.game) this.game.setConnected(g, false);
    this.broadcast();
  }
  private remove(p: Member, why: string) {
    this.members = this.members.filter(x => x !== p); this.game?.removePlayer(p.id);
    if (p.conn) { const c = p.conn; p.conn = null; c.member = null; c.ws.close(CLOSE.KICKED, why); }
    this.opt.log(`${p.name} left (${why})`); this.perf?.room('left', { id: p.id, why, host: p.host, players: this.members.length });
    if (!this.members.length) this.locked = false; // or nobody could ever get in again
    else if (p.host) this.makeHost(this.members.find(x => x.conn) ?? this.members[0], p); // they are in the order they joined
    this.broadcast();
  }
  /** there is always exactly one host: the first to join, until they hand it over or their place is gone */
  private makeHost(p: Member, from: Member) { this.perf?.room('host', { id: p.id, from: from.id }); for (const x of this.members) x.host = x === p; this.opt.log(`${p.name} is now the host`); for (const x of this.members) this.note(x, x === p ? 'You are now the host' : `${p.name} is now the host`); this.broadcast(); }
  private player(p: Member): Player | undefined { return p.inMatch ? this.game?.players.get(p.id) : undefined; }

  // ---------- lobby ----------
  private freeCommander(t: Team, but?: Member) { return !this.members.some(p => p !== but && p.team === t && p.role === 'commander'); }
  private freeName(want: string, but?: Member) { let n = want; for (let i = 2; this.members.some(p => p !== but && p.name.toLowerCase() === n.toLowerCase()); i++) n = `${[...want].slice(0, 12).join('')} (${i})`; return n; }
  private note(p: Member, text: string) { this.send(p.conn, { t: 'note', text }); }
  private state(you: Member): RoomState {
    return {
      t: 'room', phase: this.phase, you: you.id, map: this.map, seed: this.seed, options: this.options, locked: this.locked, difficulty: this.difficulty, style: this.style, tickets: this.tickets, sandbox: this.sandbox, cheats: this.cheats, tuned: Object.keys(this.inForce()).length, paused: this.pauseReason(),
      count: this.phase === 'countdown' ? Math.max(0, (this.phaseAt + this.opt.countdownMs - performance.now()) / 1000) : 0, results: this.results,
      players: this.members.map(p => ({ id: p.id, name: p.name, team: p.team, role: p.role, color: p.color, ready: p.ready, connected: !!p.conn, host: p.host, inMatch: p.inMatch })),
    };
  }
  private broadcast() { for (const p of this.members) this.send(p.conn, this.state(p)); }
  private setPhase(ph: Phase, info: Record<string, number> = {}) { this.phase = ph; this.phaseAt = performance.now(); this.perf?.room('phase', { phase: ph, ...info, ...(ph === 'loading' && this.settings()) }); this.broadcast(); }
  /** for the log */
  private settings() { return { map: this.map, ...(this.map === 'generated' && { seed: this.seed, options: optionsKey(this.options) }), difficulty: this.difficulty, style: this.style, tickets: this.tickets, sandbox: this.sandbox, cheats: this.cheats, locked: this.locked }; }
  /** the host's changes to the balance values only count while cheats are allowed, but are remembered */
  private inForce(): Tuning { return this.cheats || this.sandbox ? this.tuning : {}; }
  private retune() {
    const set = this.inForce(), key = JSON.stringify(set); if (key === this.tuned) return; this.tuned = key;
    applyTuning(set); this.game?.retuned(); for (const p of this.members) this.send(p.conn, { t: 'tuning', set });
  }
  private tune(p: Member, path: string, v: StatValue | null) {
    if (!this.cheats && !this.sandbox) return this.note(p, 'Turn on cheats in the lobby to change unit stats');
    const f = FIELDS.get(path), was = f && statNow(path); if (!f) this.tuning = {}; else { const { [path]: _, ...rest } = this.tuning; this.tuning = v === null || v === f.def ? rest : { ...rest, [path]: v }; }
    const before = this.tuned; this.retune(); if (this.tuned === before) { this.send(p.conn, { t: 'tuning', set: this.inForce() }); return; } // puts right what the host typed
    for (const x of this.members) this.note(x, f ? `Cheat: ${ownerOf(path)}, ${f.label}: ${showStat(was!)} → ${showStat(statNow(path))}` : 'Cheat: all unit stats are back to normal'); // no secret cheating
    this.broadcast();
  }
  private pauseReason(): RoomState['paused'] {
    if (this.phase !== 'playing') return '';
    const h = this.members.find(p => p.host); // if the host's browser drops, everyone waits for it, until its place expires
    return h && h.inMatch && !h.conn ? 'hostgone' : this.userPaused ? 'host' : '';
  }

  private handle(c: Conn, p: Member, m: ClientMsg) {
    switch (m.t) {
      case 'ping': this.pong(c, m.n); return;
      case 'chat': this.chat(p, m.text); return;
      case 'typing': { const g = this.player(p); if (g && (!m.on || ++c.talks <= 10)) this.game!.talk(g, m.on); return; } // also while paused, or he would go on for ever
      case 'leave': this.remove(p, 'Left the room'); return;
      case 'set': this.setMember(p, m); return;
      case 'loaded': if (p.inMatch && !p.loaded) this.perf?.room('loaded', { id: p.id, ms: Math.round(performance.now() - Math.max(this.loadFrom, c.openedAt)), phase: this.phase }); p.loaded = true; return;
      case 'perf': if (this.phase === 'playing' && p.inMatch) this.perf?.client(p.id, p.role, m); return;
      case 'loadinfo': if (!c.told) { c.told = true; this.perf?.load(p.id, m); } return;
      case 'cfg': case 'start': case 'kick': case 'host': case 'pause': case 'end': case 'lobby': case 'tune': if (p.host) this.hostCommand(p, m); else this.note(p, 'Only the host can do that'); return;
      default: this.play(c, p, m);
    }
  }
  private chat(from: Member, text: string) { // in a match, chat stays within your own team
    const g = this.player(from); if (g) this.game!.talk(g, false, true);
    const team = this.phase !== 'lobby' && this.phase !== 'results' && from.inMatch;
    for (const p of this.members) if (!team || (p.inMatch && (p.team === from.team || p.role === 'spectator') && (from.role !== 'spectator' || p.role === 'spectator'))) this.send(p.conn, { t: 'chat', id: from.id, from: from.name, color: from.color, text, team });
  }
  private setMember(p: Member, m: Extract<ClientMsg, { t: 'set' }>) {
    if (this.phase !== 'lobby') return this.note(p, 'Teams and roles are fixed until the match ends');
    if (m.name) p.name = this.freeName(m.name, p);
    const team = m.team ?? p.team, role = m.role ?? p.role;
    if (team !== p.team || role !== p.role) {
      if (role === 'commander' && !this.freeCommander(team, p)) { if (m.role) this.note(p, 'That side already has a commander'); else { p.team = team; p.role = 'officer'; p.ready = false; } }
      else { p.team = team; p.role = role; p.ready = false; }
    }
    if (m.color !== undefined) { if (this.members.some(x => x !== p && x.color === m.color)) this.note(p, 'That color is taken'); else p.color = m.color; }
    if (m.ready !== undefined) p.ready = m.ready;
    this.broadcast();
  }
  private hostCommand(p: Member, m: ClientMsg) {
    if (m.t === 'tune') this.tune(p, m.path, m.v);
    else if (m.t === 'cfg') {
      if (m.locked !== undefined) this.locked = m.locked;
      if (this.phase === 'lobby') { this.map = m.map ?? this.map; const other = m.options && optionsKey(m.options) !== optionsKey(this.options); this.options = m.options ?? this.options; if (m.seed || other || (this.map === 'generated' && !this.seed)) this.sow(p, m.seed ?? (this.seed || undefined), other); this.difficulty = m.difficulty ?? this.difficulty; this.style = m.style ?? this.style; this.tickets = m.tickets ?? this.tickets; this.cheats = m.cheats ?? this.cheats; this.retune(); }
      this.broadcast();
    } else if (m.t === 'kick') { const k = this.members.find(x => x.id === m.id); if (k && k !== p) this.remove(k, 'Removed by the host'); }
    else if (m.t === 'host') { const x = this.members.find(x => x.id === m.id); if (!x || x === p) return; if (!x.conn) return this.note(p, `${x.name} is not connected`); this.makeHost(x, p); }
    else if (m.t === 'pause') { if (this.phase === 'playing') { this.userPaused = m.on; this.broadcast(); } }
    else if (m.t === 'end') { if (this.phase === 'playing' && this.game) this.finish(null); else if (this.phase === 'loading' || this.phase === 'countdown') this.toLobby(); }
    else if (m.t === 'lobby') { if (this.phase === 'results') this.toLobby(); }
    else if (m.t === 'start') {
      if (this.phase !== 'lobby') return;
      const here = this.members.filter(x => x.conn), waiting = here.filter(x => x !== p && !x.ready);
      if (waiting.length) return this.note(p, `Waiting for ${waiting.map(x => x.name).join(', ')} to be ready`);
      if (!here.some(x => x.role !== 'spectator')) return this.note(p, 'At least one player must be a commander or an officer');
      for (const x of this.members) { x.inMatch = !!x.conn; x.loaded = false; }
      this.sandbox = m.sandbox; this.retune(); this.userPaused = false; this.results = null; this.acc = this.snapAcc = 0; this.snapN = 0;
      const t0 = performance.now(); this.game = new Game(new World(mapOf(this.map, this.seed, this.options)), { seed: randomInt(2 ** 31), difficulty: this.difficulty, style: this.style, tickets: this.tickets, sandbox: m.sandbox, cheats: this.cheats }, here.map(x => ({ id: x.id, name: x.name, team: x.team, role: x.role, color: x.color })));
      if (this.perf) { this.game.probe = this.game.world.probe = this.perf.probe; this.perf.matchStart(this.who()); }
      this.opt.log(`${m.sandbox ? 'sandbox' : 'match'} starting with ${here.length} player(s)`); this.loadFrom = performance.now(); this.setPhase('loading', { players: here.length, ms: Math.round(this.loadFrom - t0) });
    }
  }
  /** settles on a seed that makes a good map: the one asked for, or the next one that does */
  private sow(p: Member, want?: number, anew = false) { if (want === this.seed && !anew) return; this.seed = goodSeed(want ?? randomInt(1, SEED_MAX + 1), this.options); if (want && want !== this.seed) this.note(p, `Seed ${want} makes no good map, so it is seed ${this.seed} instead`); }
  private who() { return this.members.filter(p => p.inMatch).map(p => `player ${p.id}, ${p.role}, side ${p.team + 1}`); }
  private counts(): Record<string, number> { const g = this.game; if (!g) return {}; let broken = 0; for (const o of g.world.obs) if (o.broken) broken++; return { players: g.players.size, soldiers: g.soldiers.length, squads: g.squads.length, projectiles: g.projectiles.length + g.shells.length, broken, sights: g.world.sights }; }
  private toLobby() { if (this.game) this.perf?.matchOver(this.who()); this.game = null; this.results = null; this.sandbox = false; this.retune(); for (const p of this.members) { p.ready = false; p.inMatch = false; } this.setPhase('lobby'); }
  private finish(winner: Team | null) {
    const g = this.game!;
    this.results = { winner, time: g.t, tickets: [Math.ceil(g.teams[0].tickets), Math.ceil(g.teams[1].tickets)], rows: [...g.players.values()].map(p => ({ name: p.name, team: p.team, role: p.role, color: p.color, kills: p.kills, deaths: p.deaths })) };
    this.opt.log(`match over after ${Math.round(g.t)} s`); this.perf?.matchOver(this.who()); this.game = null; this.setPhase('results');
  }

  // ---------- orders during a match ----------
  private play(c: Conn, p: Member, m: ClientMsg) {
    const g = this.game, me = this.player(p); if (!g || !me || this.phase !== 'playing' || this.pauseReason()) return;
    if (m.t === 'in') {
      me.viewTime = m.rt;
      for (const cmd of m.c) if (cmd.s > (me.cmds.at(-1)?.s ?? me.lastSeq) && me.cmds.length < 90) me.cmds.push(cmd);
      return;
    }
    if (m.t === 'view') return g.toggleView(me);
    if (m.t === 'debug') {
      if (!p.host || !(g.cfg.sandbox || g.cfg.cheats)) return; const tell = (s: string) => { for (const x of this.members) if (x.inMatch) this.note(x, `Cheat: ${s}`); }; // no secret cheating
      if (m.k === 'ally' || m.k === 'foe') { const t = m.k === 'ally' ? p.team : other(p.team); g.teams[t].mp = Math.min(ECONOMY.most, g.teams[t].mp + CHEAT_MP); tell(`+${CHEAT_MP} manpower for the ${TEAMS[t].name}`); }
      else if (m.k === 'reveal') { g.reveal[p.team] = !g.reveal[p.team]; g.computeVis(); tell(`fog of war ${g.reveal[p.team] ? 'off' : 'on'} for the ${TEAMS[p.team].name}`); }
      else if (!g.cfg.sandbox) return;
      else if (m.k === 'freeze') { g.freezeAI = !g.freezeAI; this.note(p, `Enemy commander ${g.freezeAI ? 'frozen' : 'active'}`); }
      else { const e = other(p.team); if (g.squads.length < 40) g.spawnSquad(e, 'rifle', g.hqX(e, 60), g.world.map.hq[e].z + g.rnd(-10, 10)); }
      return;
    }
    if (m.t === 'mark' && !me.commanding) { if (++c.marks <= 4) g.spot(me, m.x, m.z, m.c); return; }
    if (!g.canCommand(me)) return;
    const mine = (ids: number[]) => g.squads.filter(q => q.alive && q.team === me.team && q.type !== 'truck' && ids.includes(q.id));
    if (m.t === 'build') { const why = g.queueBuild(me.team, m.type); if (why) this.note(p, why); }
    else if (m.t === 'cancel') g.cancelBuild(me.team, m.i);
    else if (m.t === 'reinf') { let any = false; for (const q of mine(m.ids)) if (g.reinforce(q)) any = true; if (!any) this.note(p, `Reinforce: the squad must be short of men, and at HQ or retreating there (${SQUAD.reinforceCost} MP and ${SQUAD.reinforceTime} s a man)`); }
    else if (m.t === 'mark') { if (++c.marks > 4) return; g.teams[me.team].pings[m.c] = { x: m.x, z: m.z, until: g.t + PING_TIME }; g.events.push({ e: 'mark', x: m.x, z: m.z, name: p.name, c: m.c, team: me.team, spot: false, what: '' }); }
    else if (m.t === 'rally') { if (m.at && ++c.rallies > 8) return; /* each one takes a few searches for a way there */ const why = setRally(g, me.team, m.at); if (why) this.note(p, why); }
    else if (m.t === 'strike') { const why = g.airstrike(me.team, m.x, m.z, m.dir); if (why) this.note(p, why); }
    else if (m.t === 'order') {
      const sqs = mine(m.ids), foe = m.target ? g.squads.find(q => q.id === m.target && q.alive && q.team !== me.team && q.men.some(s => g.vis[me.team].has(s))) : m.man ? g.soldiers.find(s => s.id === m.man && s.officer && !s.sq && s.alive && !s.inactive && s.team !== me.team && g.vis[me.team].has(s)) : undefined;
      sqs.forEach((q, i) => {
        if (foe && m.k !== 'stop' && m.k !== 'retreat') return g.order(q, 'attack', 0, 0, foe, m.q);
        const a = i / sqs.length * Math.PI * 2, r = sqs.length > 1 ? 4 + sqs.length : 0; g.order(q, m.k, m.x + Math.cos(a) * r, m.z + Math.sin(a) * r, null, m.q, m.face);
      });
    }
  }

  // ---------- clock ----------
  private tick() {
    const now = performance.now(), raw = (now - this.last) / 1000, dt = Math.min(0.25, raw); this.last = now; this.perf?.poll(this.phase, () => { const c = this.counts(); if (this.game) this.game.world.sights = 0; return c; });
    for (const p of [...this.members]) if (!p.conn && now - p.goneAt > this.opt.holdMs) this.remove(p, 'Timed out');
    const inMatch = this.members.filter(p => p.inMatch);
    // nobody may switch roles mid-match, so while a commander is away the computer gives the orders
    if (this.game && !this.sandbox) for (const p of inMatch) if (p.role === 'commander' && !p.conn && now - p.goneAt > this.opt.standInMs) this.game.teams[p.team].ai = true;
    if (this.phase === 'loading') {
      if (!inMatch.length) this.toLobby(); else if (now - this.phaseAt > this.opt.loadMs || inMatch.every(p => p.loaded || !p.conn)) this.setPhase('countdown');
    } else if (this.phase === 'countdown') { if (now - this.phaseAt >= this.opt.countdownMs) this.setPhase('playing'); }
    if (this.phase !== 'playing' || !this.game) { this.acc = 0; return; }
    if (!inMatch.length) return this.toLobby();
    this.perf?.probe.begin(); const t0 = performance.now(), paused = !!this.pauseReason(), before = this.snapAcc, n0 = this.snapN;
    try {
      if (!this.pauseReason()) for (this.acc += dt; this.acc >= TICK; this.acc -= TICK) { this.game.step(TICK); this.snapAcc += TICK; }
      else if (this.snapAcc < 0.05) this.snapAcc += dt; // keep views fresh for anyone who reconnects during a pause
      if (this.snapAcc >= 0.05 - 1e-6) { this.snapAcc = clamp(this.snapAcc - 0.05, 0, 0.04); this.sendSnapshots(inMatch); }
      if (this.game.over !== null) this.finish(this.game.over);
    } catch (e) { // a bug in the rules must not take the whole server down with it
      this.opt.log(`match stopped by an error: ${(e as Error).stack}`); for (const p of this.members) this.note(p, 'The match hit an error and was stopped'); this.toLobby();
    }
    // the timer fires far more often than there is work: only count the calls that did some
    if (this.perf && !paused && (this.snapN !== n0 || this.snapAcc !== before)) this.perf.tick(performance.now() - t0, raw * 1000 - 8, raw - dt, () => this.counts());
  }
  private sendSnapshots(to: Member[]) {
    const g = this.game!, slow = this.snapN++ % 4 === 0, P = this.perf?.probe;
    for (const p of to) {
      const ws = p.conn?.ws, me = g.players.get(p.id); if (!ws || !me || ws.readyState !== 1) continue;
      const s = this.perf?.player(p.id, p.role); if (s) { s.queued = Math.max(s.queued, ws.bufferedAmount); s.rtt = Math.max(s.rtt, Math.round(p.conn!.rtt)); p.conn!.rtt = 0; }
      if (ws.bufferedAmount > 200_000) { if (s) s.skipped++; continue; } // a struggling connection skips frames instead of falling further behind
      P?.mark(); const view = viewFor(g, me, slow); P?.lap(`view ${view.head.view}`); const data = encodeSnapshot(view); P?.lap('encode'); ws.send(data); P?.lap('send');
      if (s) { s.snaps++; s.bytes += data.length; s.ents += view.ents.length * ENT; }
    }
    g.events = [];
  }
}
