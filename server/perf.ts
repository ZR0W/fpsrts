// Writes down how the server and every player's browser are doing, and what happens in the room: lines of JSON in logs/.
// `npm run perf` turns the newest file into a readable report. Lines hold player numbers and roles, never names or addresses.
import { createWriteStream, mkdirSync, readdirSync, rmSync, type WriteStream } from 'node:fs';
import { cpus, totalmem } from 'node:os';
import { join } from 'node:path';
import { PerformanceObserver } from 'node:perf_hooks';
import { Probe, Stat, type Summary } from '../shared/probe.ts';
import type { ClientMsg } from '../shared/protocol.ts';

export interface PlayerNet { id: number; role: string; snaps: number; bytes: number; /** part of bytes: soldiers and vehicles */ ents: number; /** snapshots not sent because the connection was too far behind */ skipped: number; /** most bytes waiting to go out */ queued: number; /** network round trip, worst in this window */ rtt: number }
/** something that happened in the room. Never put a name, an address or anything a player typed in one */
export type RoomEvent = 'opened' | 'page' | 'joined' | 'refused' | 'dropped' | 'returned' | 'left' | 'host' | 'phase' | 'loaded';
export type RoomLine = { k: 'room'; t: number; what: RoomEvent; id?: number } & Record<string, string | number | boolean | undefined>;
export type Line =
  | { k: 'start'; at: string; node: string; cpu: string; cores: number; memGB: number; files: { n: number; bytes: number; ms: number; largest: [string, number][] } }
  | { k: 'match' | 'over'; t: number; players: string[] }
  | RoomLine
  | { k: 'window'; t: number; secs: number; phase: string; parts: Record<string, Summary>; /** share of one processor core this program used; share of the whole PC in use */ cpu: number; pc: number; heapMB: number; rssMB: number; gc: Summary; /** game seconds dropped because the server could not keep up */ lost: number; counts: Record<string, number>; http: { n: number; bytes: number; ms: number }; msgs: Record<string, number>; net: PlayerNet[] }
  | { k: 'slow'; t: number; ms: number; late: number; parts: Record<string, number>; counts: Record<string, number> }
  | ({ k: 'client'; t: number; id: number; role: string } & Omit<Extract<ClientMsg, { t: 'perf' }>, 't'>)
  | ({ k: 'load'; t: number; id: number } & Omit<Extract<ClientMsg, { t: 'loadinfo' }>, 't'>);
export interface PerfOptions { dir: string; windowMs?: number; keep?: number; maxBytes?: number; log?: (s: string) => void }

/** a tick that works this long, or starts this late, gets a line of its own (a tick must fit in 33 ms) */
const SLOW_WORK = 20, SLOW_LATE = 100, ROOM_LINES = 40;
const r1 = (v: number) => Math.round(v * 10) / 10, pcTimes = () => { let idle = 0, all = 0; for (const c of cpus()) { idle += c.times.idle; for (const v of Object.values(c.times)) all += v; } return { idle, all }; };

export class PerfLog {
  readonly probe = new Probe(() => performance.now()); readonly file: string;
  private o: Required<PerfOptions>; private out: WriteStream | null; private done: Promise<void>; private size = 0; private t0 = performance.now(); private since = this.t0;
  private cpu = process.cpuUsage(); private pc = pcTimes(); private gc = new Stat(); private watch: PerformanceObserver;
  private http = { n: 0, bytes: 0, ms: 0 }; private msgs: Record<string, number> = {}; private net = new Map<number, PlayerNet>(); private lost = 0; private slow = 0; private events = 0; private lastClient = new Map<number, number>(); private warned = 0;
  private match = { from: 0, work: 0, worst: 0 };

  constructor(o: PerfOptions) {
    this.o = { windowMs: 5000, keep: 20, maxBytes: 50e6, log: () => {}, ...o }; mkdirSync(o.dir, { recursive: true });
    const old = readdirSync(o.dir).filter(f => /^perf-.*\.jsonl$/.test(f)).sort(); for (const f of old.slice(0, Math.max(0, old.length - this.o.keep + 1))) rmSync(join(o.dir, f), { force: true });
    this.file = join(o.dir, `perf-${new Date().toISOString().replace(/[:.]/g, '-')}.jsonl`); this.out = createWriteStream(this.file, { flags: 'a' });
    const s = this.out; this.done = new Promise(ok => s.once('close', () => ok())); s.on('error', e => { this.out = null; this.o.log(`performance log stopped: ${e.message}`); }); // never the game's problem
    this.watch = new PerformanceObserver(l => { for (const e of l.getEntries()) this.gc.add(e.duration); }); this.watch.observe({ entryTypes: ['gc'] });
  }
  close() { this.watch.disconnect(); this.out?.end(); this.out = null; return this.done; }
  private get t() { return r1((performance.now() - this.t0) / 1000); }
  private write(l: Line) { if (!this.out) return; const s = `${JSON.stringify(l)}\n`; if ((this.size += s.length) > this.o.maxBytes) { this.o.log('performance log is full and has stopped'); this.out.end(); this.out = null; return; } this.out.write(s); }

  start(files: { path: string; bytes: number }[], ms: number) {
    const c = cpus(); this.write({ k: 'start', at: new Date().toISOString(), node: process.version, cpu: c[0]?.model.trim() ?? '?', cores: c.length, memGB: Math.round(totalmem() / 2 ** 30), files: { n: files.length, bytes: files.reduce((a, f) => a + f.bytes, 0), ms: r1(ms), largest: [...files].sort((a, b) => b.bytes - a.bytes).slice(0, 8).map(f => [f.path, f.bytes]) } });
  }
  served(bytes: number, ms: number) { this.http.n++; this.http.bytes += bytes; this.http.ms = Math.max(this.http.ms, r1(ms)); }
  message(type: string, ms: number) { this.msgs[type] = (this.msgs[type] ?? 0) + 1; this.probe.add('messages', ms); }
  player(id: number, role: string) { let p = this.net.get(id); if (!p) this.net.set(id, (p = { id, role, snaps: 0, bytes: 0, ents: 0, skipped: 0, queued: 0, rtt: 0 })); return p; }
  client(id: number, role: string, m: Extract<ClientMsg, { t: 'perf' }>) { // a page sends one every 5 s; ignore anything faster, so nobody can fill the disk
    const now = performance.now(); if (now - (this.lastClient.get(id) ?? -1e9) < 2000) return; this.lastClient.set(id, now); const { t: _, ...rest } = m; this.write({ k: 'client', t: this.t, id, role, ...rest });
  }
  load(id: number, m: Extract<ClientMsg, { t: 'loadinfo' }>) { const { t: _, ...rest } = m; this.write({ k: 'load', t: this.t, id, ...rest }); }
  /** the lobby's story. Only so many in each window, so nobody can fill the disk by joining and leaving */
  room(what: RoomEvent, info: Record<string, string | number | boolean | undefined> = {}) { if (this.events++ < ROOM_LINES) this.write({ k: 'room', t: this.t, what, ...info }); }
  matchStart(players: string[]) { this.match = { from: performance.now(), work: 0, worst: 0 }; this.write({ k: 'match', t: this.t, players }); }
  matchOver(players: string[]) {
    const m = this.match, ms = performance.now() - m.from; this.write({ k: 'over', t: this.t, players }); if (m.work) this.o.log(`performance: the server was busy ${(m.work / ms * 100).toFixed(1)} % of the time, slowest tick ${m.worst.toFixed(0)} ms of 33. Full report: npm run perf`);
  }

  /** once per server tick that ran the match: how long it worked, how late the timer called it, and game time it had to drop */
  tick(work: number, late: number, lost: number, counts: () => Record<string, number>) {
    this.probe.add('tick', work); this.probe.add('late', Math.max(0, late)); this.lost += lost; const m = this.match; m.work += work; m.worst = Math.max(m.worst, work);
    if ((work > SLOW_WORK || late > SLOW_LATE) && this.slow++ < 5) { const { tick: _t, late: _l, ...parts } = this.probe.cur; this.write({ k: 'slow', t: this.t, ms: r1(work), late: r1(late), parts: Object.fromEntries(Object.entries(parts).filter(([, v]) => v > 0.1).sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, r1(v)])), counts: counts() }); }
  }
  /** call often; writes a line each time a window is full */
  poll(phase: string, counts: () => Record<string, number>) {
    const now = performance.now(), span = now - this.since; if (span < this.o.windowMs) return; this.since = now;
    const cpu = process.cpuUsage(this.cpu), pc = pcTimes(), mem = process.memoryUsage(), all = pc.all - this.pc.all;
    if (this.net.size || this.http.n || Object.keys(this.msgs).length) this.write({
      k: 'window', t: this.t, secs: r1(span / 1000), phase, parts: this.probe.take(), cpu: r1((cpu.user + cpu.system) / span / 10), pc: all > 0 ? r1(100 - (pc.idle - this.pc.idle) / all * 100) : 0, heapMB: r1(mem.heapUsed / 2 ** 20), rssMB: r1(mem.rss / 2 ** 20), gc: this.gc.sum(), lost: r1(this.lost), counts: counts(), http: this.http, msgs: this.msgs, net: [...this.net.values()],
    }); else this.probe.take();
    if (this.lost > 0.2 && now - this.warned > 30_000) { this.warned = now; this.o.log(`the server fell behind by ${this.lost.toFixed(1)} s. Details: npm run perf`); }
    this.cpu = process.cpuUsage(); this.pc = pc; this.gc = new Stat(); this.http = { n: 0, bytes: 0, ms: 0 }; this.msgs = {}; this.net.clear(); this.lost = 0; this.slow = 0; this.events = 0;
  }
}
