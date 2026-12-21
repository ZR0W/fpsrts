// The rally point: where the commander sends newly built squads. Who may set it, where it may stand, and what the new squads do.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import type { WebSocket } from 'ws';
import { Room } from '../server/room.ts';
import { ECONOMY, HQ_GUN, SQUAD_KEYS, TYPES, vehicleOf, type SquadType, type Team } from '../shared/defs.ts';
import { mapOf } from '../shared/maps.ts';
import { goodSeed } from '../shared/mapgen.ts';
import { decodeSnapshot, parseClient, PROTOCOL, type ServerMsg, type SlowInfo, type Snapshot } from '../shared/protocol.ts';
import { World } from '../shared/world.ts';
import { Game, type NewPlayer, type Squad } from '../sim/game.ts';
import { setRally } from '../sim/rally.ts';
import { viewFor } from '../sim/view.ts';
import { SMALL } from './small-map.ts';

const small = new World(SMALL), berta = new World(mapOf('bertas', 0)), DT = 1 / 30;
const man = (id: number, team: Team, role: NewPlayer['role']): NewPlayer => ({ id, name: `P${id}`, team, role, color: id }), CMD = man(1, 0, 'commander'), OFF = man(2, 0, 'officer'), FOE = man(3, 1, 'commander'), SPEC = man(4, 0, 'spectator');
/** a match without the squads it starts with, and with a computer that does nothing */
const quiet = (world = small, players = [CMD, OFF, FOE, SPEC], sandbox = false) => { const g = new Game(world, { seed: 7, difficulty: 'normal', tickets: 300, sandbox }, players); g.freezeAI = true; for (const q of g.squads) if (!q.fixed) for (const m of q.men) g.kill(m); g.step(DT); g.events = []; return g; };
const run = (g: Game, s: number) => { for (let i = 0; i < Math.round(s * 30); i++) { g.step(DT); g.events = []; } };
/** builds a squad at once, the way the queue does */
const build = (g: Game, type: SquadType, t: Team = 0): Squad => { const tm = g.teams[t], old = new Set(g.squads); tm.mp = 1000; assert.equal(g.queueBuild(t, type), null); tm.prodT = 1e6; g.step(DT); return g.squads.find(q => !old.has(q))!; };
const dist = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z), end = (q: Squad) => q.path.at(-1) ?? { x: q.cx, z: q.cz };
const shown = (g: Game, id: number) => viewFor(g, g.players.get(id)!, true).head.slow!.cmd?.rally;

test('without a rally point new squads wait in front of HQ, as ever', () => {
  const g = quiet(), q = build(g, 'rifle'); assert.equal(g.teams[0].rally, null); assert.equal(q.order.k, 'move'); assert.equal(q.order.x, g.hqX(0, 20)); assert.ok(Math.abs(q.order.z) <= 12);
});
test('new squads walk to the rally point; it can be moved and taken away again', () => {
  const g = quiet(); assert.equal(setRally(g, 0, { x: -40, z: -15 }), null); assert.deepEqual(g.teams[0].rally, { x: -40, z: -15 }); assert.equal(g.teams[1].rally, null, 'only for this side');
  const q = build(g, 'rifle'); assert.equal(q.order.k, 'move'); run(g, 30); assert.equal(q.order.k, 'idle'); assert.ok(dist({ x: q.px, z: q.pz }, { x: -40, z: -15 }) < 3);
  setRally(g, 0, { x: -40, z: 15 }); assert.ok(dist(build(g, 'rifle').order, { x: -40, z: 15 }) < 1); assert.equal(q.order.k, 'idle', 'the first squad stays');
  setRally(g, 0, null); assert.equal(g.teams[0].rally, null); assert.equal(build(g, 'rifle').order.x, g.hqX(0, 20)); assert.equal(build(g, 'rifle', 1).order.x, g.hqX(1, 20));
});
test('squads built in a row do not stand on each other, and all get there', () => {
  for (const at of [{ x: -40, z: -15 }, { x: -60, z: -26 }, { x: -98, z: -68 }]) {
    const g = quiet(); setRally(g, 0, at); const p = g.teams[0].rally!, sqs = (['rifle', 'tank', 'hmg', 'jeep', 'rifle', 'tank', 'mortar', 'rifle'] as SquadType[]).map(t => build(g, t));
    run(g, 60); for (const q of sqs) { assert.equal(q.order.k, 'idle'); assert.ok(dist({ x: q.px, z: q.pz }, p) < (at.x < -90 ? 36 : 21), `${q.type} ${q.px},${q.pz}`); for (const o of sqs) if (o !== q) assert.ok(dist({ x: q.cx, z: q.cz }, { x: o.cx, z: o.cz }) > 5, `${q.type} and ${o.type} at ${JSON.stringify(at)}`); }
  }
});
test('a spot is free again once the squad there has left', () => {
  const g = quiet(); setRally(g, 0, { x: -40, z: -15 }); const a = build(g, 'rifle'); run(g, 25); assert.ok(dist(build(g, 'rifle').order, a.order.k === 'idle' ? { x: a.cx, z: a.cz } : a.order) > 5);
  for (const q of g.squadsOf(0)) g.order(q, 'move', 0, 30); assert.ok(dist(build(g, 'rifle').order, { x: -40, z: -15 }) < 1);
});
test('it moves to the nearest spot men can reach, or says no', () => {
  const g = quiet(), inside = { x: -60, z: -32 }; /* a solid building */ assert.match(setRally(g, 0, inside)!, /moved/i); const p = g.teams[0].rally!; assert.ok(small.clearPath(p.x, p.z, p.x, p.z, 0.7)); assert.ok(dist(p, inside) < 8);
  assert.equal(setRally(g, 0, { x: 900, z: -900 }), null); const q = g.teams[0].rally!; assert.ok(Math.abs(q.x) <= small.hx - 2 && Math.abs(q.z) <= small.hz - 2, 'clamped to the map');
  const was = { ...g.teams[0].rally! }; assert.match(setRally(g, 0, { x: 80, z: 5 })!, /enemy HQ/); assert.match(setRally(g, 0, { x: 86 - 16 - HQ_GUN.reach + 1, z: 0 })!, /enemy HQ/); assert.deepEqual(g.teams[0].rally, was, 'refused: the old one stays');
  assert.equal(setRally(g, 1, { x: 80, z: 5 }), null, 'their own HQ is fine');
});
test('walled in on all sides: refused, and a wall that rises later breaks nothing', () => {
  const ring = (r: number) => [[0, -r, 2 * r, 1.2, 3], [0, r, 2 * r, 1.2, 3], [-r, 0, 1.2, 2 * r, 3], [r, 0, 1.2, 2 * r, 3]], W = new World({ ...SMALL, points: [], buildings: [...ring(17), [-94, 0, 7, 14, 6]] as typeof SMALL.buildings, hedges: [], wire: [], grass: [] });
  const g = quiet(W); assert.match(setRally(g, 0, { x: 0, z: 0 })!, /can't get there/); assert.equal(g.teams[0].rally, null);
  g.teams[0].rally = { x: 0, z: 0 }; const q = build(g, 'rifle'), t = build(g, 'tank'); run(g, 60); for (const s of [q, t]) { assert.equal(s.order.k, 'idle'); assert.ok(Number.isFinite(s.px + s.pz) && s.px > -70, `went as near as it could: ${s.px}`); }
});
test('men on dry land; vehicles stop as close as they can, clear of woods and water', () => {
  const g = quiet(berta), W = g.world, [wx, wz] = W.map.woods![0]; assert.ok(W.inWood(wx, wz)); setRally(g, 0, { x: wx, z: wz }); const p = g.teams[0].rally!; assert.ok(dist(p, { x: wx, z: wz }) < 13);
  for (const type of ['tank', 'jeep', 'tank', 'rifle'] as SquadType[]) { const e = end(build(g, type)), r = vehicleOf(TYPES[type].weapon)?.r; if (r) assert.ok(W.clearPath(e.x, e.z, e.x, e.z, r), `${type} can stand there`); else assert.ok(dist(e, p) < 20); }
  let wet = 0; const river = W.map.rivers![0] as unknown; assert.ok(river);
  for (let x = -W.hx + 6; x < W.hx; x += 9) for (let z = -W.hz + 6; z < W.hz && wet < 12; z += 9) if (W.wading(x, z)) { wet++; const no = setRally(g, 0, { x, z }), a = g.teams[0].rally!; assert.ok(!W.wading(a.x, a.z), 'never in the river'); if (!/can't/.test(no ?? '')) assert.ok(dist(a, { x, z }) < 13); } assert.ok(wet > 3);
});
test('on every map a random spot either works for every squad type or is refused', () => {
  for (const [name, W] of [['crossroads', new World(mapOf('crossroads', 0))], ['bertas', berta], ['generated', new World(mapOf('generated', goodSeed(5)))]] as const) {
    let a = 9; const r = () => (a = (a * 16807) % 2147483647) / 2147483647, g = quiet(W); let set = 0, foe = 0;
    for (let i = 0; i < 25; i++) {
      const at = { x: (r() - 0.5) * W.map.w, z: (r() - 0.5) * W.map.h }; g.teams[0].rally = null; const why = setRally(g, 0, at), p = g.teams[0].rally as { x: number; z: number } | null; if (!p) { assert.ok(why); if (/enemy HQ/.test(why)) foe++; continue; } set++;
      const h = W.map.hq[0], way = W.findPath(h.x + 8, h.z, p.x, p.z).at(-1)!; assert.ok(dist(way, p) < 0.6, `${name}: ${JSON.stringify([at, p, way])}`); assert.ok(!W.inHQ(p.x, p.z, 1) && !W.wading(p.x, p.z)); assert.ok(dist(at, p) < 13);
      const q = build(g, SQUAD_KEYS[i % SQUAD_KEYS.length]), e = end(q), rad = vehicleOf(TYPES[q.type].weapon)?.r; assert.ok(W.clearPath(e.x, e.z, e.x, e.z, rad ?? 0.35), `${name}: ${q.type}`); assert.ok(!W.inHQ(e.x, e.z, 1)); if (!rad) assert.ok(dist(e, p) < 21); for (const m of q.men) g.kill(m);
    }
    assert.ok(set > 12, `${name}: ${set} of 25 set, ${foe} at the enemy HQ`);
  }
});
test('only the commander is told of it', () => {
  const g = quiet(); setRally(g, 0, { x: -40.04, z: -15 }); assert.deepEqual(shown(g, 1), { x: -40, z: -15 }); assert.equal(shown(g, 2), undefined, 'an officer gets no command data'); assert.equal(shown(g, 3), null, 'the enemy commander sees only his own'); assert.equal(shown(g, 4), null, 'nor do spectators');
  for (const id of [2, 3, 4]) assert.ok(!JSON.stringify(viewFor(g, g.players.get(id)!, true)).includes('"rally":{')); setRally(g, 0, null); assert.equal(shown(g, 1), null);
});
test('in the sandbox it stays while its owner is in the field, hidden there', () => {
  const g = quiet(small, [CMD], true), p = g.players.get(1)!; setRally(g, 0, { x: -40, z: -15 }); assert.ok(shown(g, 1)); g.toggleView(p); assert.ok(!p.commanding); assert.equal(shown(g, 1), undefined); assert.ok(dist(build(g, 'rifle').order, { x: -40, z: -15 }) < 1); g.toggleView(p); assert.deepEqual(shown(g, 1), { x: -40, z: -15 });
});
test('a computer standing in ignores it, and it counts again when the commander is back', () => {
  const g = quiet(); setRally(g, 0, { x: -40, z: -15 }); g.teams[0].ai = true; assert.equal(build(g, 'rifle').order.x, g.hqX(0, 20)); g.freezeAI = false; run(g, 90); assert.ok(g.squadsOf(0).some(q => q.post >= 0), 'the computer gives its own orders'); assert.deepEqual(g.teams[0].rally, { x: -40, z: -15 });
  g.teams[0].ai = false; const q = build(g, 'rifle'); assert.ok(dist(q.order, { x: -40, z: -15 }) < 21);
});
test('a match without a rally point uses the same random numbers as before', () => {
  const g = quiet(), h = quiet(); let calls = 0; const rng = g.rng; Object.assign(g, { rng: () => (calls++, rng()) }); const a = build(g, 'rifle'), b = build(h, 'rifle'); assert.deepEqual([a.order.x, a.order.z, a.cz], [b.order.x, b.order.z, b.cz]); assert.ok(calls >= 2 + TYPES.rifle.men * 4);
});
test('the message is checked field by field', () => {
  const p = (at: unknown) => parseClient(JSON.stringify({ t: 'rally', at })); assert.deepEqual(p(null), { t: 'rally', at: null }); assert.deepEqual(p({ x: 1, z: 2, y: 3 }), { t: 'rally', at: { x: 1, z: 2 } }); assert.deepEqual(p({ x: 1e30, z: -1e30 }), { t: 'rally', at: { x: 1000, z: -1000 } });
  for (const bad of [undefined, NaN, 5, 'x', [], {}, { x: 1 }, { x: '1', z: 2 }, { x: null, z: 2 }, { x: NaN, z: 1 }, [1, 2], true]) if (bad === undefined || !Number.isNaN(bad)) assert.equal(p(bad), null, JSON.stringify(bad)); assert.equal(parseClient('{"t":"rally","at":{"x":1e999,"z":0}}'), null);
});

// ---------- through the real room ----------
class Sock extends EventEmitter { readyState = 1; bufferedAmount = 0; log: ServerMsg[] = []; snap: Snapshot | null = null; closed = 0; slow: SlowInfo | null = null; send(d: string | Uint8Array<ArrayBuffer>) { if (typeof d === 'string') this.log.push(JSON.parse(d) as ServerMsg); else { this.snap = decodeSnapshot(d.buffer); this.slow = this.snap.head.slow ?? this.slow; } } ping() { this.emit('pong'); } close(c = 1) { this.closed = c; this.readyState = 3; this.emit('close'); } terminate() { this.close(); } say(m: object | string) { this.emit('message', typeof m === 'string' ? m : JSON.stringify(m), false); } }
const wait = async (f: () => unknown, what: string) => { for (let i = 0; i < 400; i++) { if (f()) return; await new Promise(r => setTimeout(r, 20)); } throw new Error(`timed out: ${what}`); };
test('officers, enemies and spectators cannot set it, and spam does no harm', async () => {
  const errors: string[] = [], room = new Room({ countdownMs: 10, log: s => { if (/error/.test(s)) errors.push(s); } }), game = () => (room as unknown as { game: Game | null }).game!; room.start();
  try {
    const join = (name: string, team: Team, role: string, host = '') => { const s = new Sock(); room.connect(s as unknown as WebSocket, '127.0.0.1'); s.say({ t: 'hello', v: PROTOCOL, name, host, token: '', takeover: true }); s.say({ t: 'set', team, role }); s.say({ t: 'set', ready: true }); return s; };
    const c = join('Cmd', 0, 'commander', room.hostKey), o = join('Off', 0, 'officer'), e = join('Foe', 1, 'commander'), s = join('Spec', 0, 'spectator'); c.say({ t: 'start', sandbox: false }); for (const x of [c, o, e, s]) x.say({ t: 'loaded' }); await wait(() => c.snap && o.snap && e.snap && s.snap, 'match');
    const hq = game().world.map.hq[0], at = { x: hq.x + 40, z: hq.z }, mine = () => game().teams[0].rally; for (const x of [o, s, e]) x.say({ t: 'rally', at }); assert.equal(mine(), null); for (const x of [o, s]) x.say({ t: 'rally', at: null });
    c.say({ t: 'rally', at }); assert.ok(mine()); const was = { ...mine()! }; for (const x of [o, s, e]) x.say({ t: 'rally', at: null }); assert.deepEqual(mine(), was, 'nobody else can take it away');
    for (const bad of ['{"t":"rally"}', '{"t":"rally","at":{"x":NaN,"z":1}}', '{"t":"rally","at":{"x":1e999,"z":1}}', '{"t":"rally","at":[]}']) c.say(bad); assert.deepEqual(mine(), was); assert.equal(c.closed, 0);
    await wait(() => c.slow?.cmd?.rally, 'the commander sees it'); for (const x of [o, s, e]) { x.slow = null; await wait(() => x.slow, 'slow'); assert.ok(!x.slow!.cmd?.rally); }
    let paths = 0; const W = game().world, find = W.findPath.bind(W); W.findPath = (...a) => { paths++; return find(...a); }; for (let i = 0; i < 100; i++) c.say({ t: 'rally', at: { x: hq.x + 30 + i, z: hq.z + 10 } }); assert.ok(paths < 80, `${paths} searches for 100 messages`); c.say({ t: 'rally', at: null }); assert.equal(mine(), null, 'taking it away always works');
    c.say({ t: 'end' }); await wait(() => !game(), 'end'); c.say({ t: 'rally', at }); assert.deepEqual(errors, []);
  } finally { room.stop(); }
});
test('the cap on squads still fits round one point', () => {
  const g = quiet(); setRally(g, 0, { x: -40, z: -12 }); const sqs = Array.from({ length: ECONOMY.cap }, () => build(g, 'rifle')); for (const q of sqs) for (const o of sqs) if (o !== q) assert.ok(dist(q.order, o.order) > 5);
});
