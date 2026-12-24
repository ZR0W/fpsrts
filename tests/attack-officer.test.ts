// Attacking officers: a commander can send squads after an officer on his own, or after a squad an officer leads.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import type { WebSocket } from 'ws';
import { Command } from '../client/command.ts';
import { Room } from '../server/room.ts';
import { WEAP, type SquadType } from '../shared/defs.ts';
import { decodeSnapshot, parseClient, PROTOCOL, type Ent, type ServerMsg, type Snapshot } from '../shared/protocol.ts';
import { applyTuning } from '../shared/tuning.ts';
import { World } from '../shared/world.ts';
import { Game, type NewPlayer, type Player, type Soldier, type Squad } from '../sim/game.ts';
import { viewFor } from '../sim/view.ts';
import { SMALL } from './small-map.ts';

const flat = new World({ ...SMALL, buildings: [], hedges: [], wire: [], grass: [], fires: [], towers: [], roads: [], points: [{ x: 0, z: 60, name: 'Far' }] }), DT = 1 / 30;
const man = (id: number, team: 0 | 1, role: NewPlayer['role']): NewPlayer => ({ id, name: `P${id}`, team, role, color: id });
/** only a commander, and an enemy commander and officer; the officer stands at x, z and nobody shoots unless `fire` */
function field(x: number, z = 0, fire = false) {
  const g = new Game(flat, { seed: 7, difficulty: 'normal', tickets: 300, sandbox: false }, [man(1, 0, 'commander'), man(2, 1, 'officer'), man(3, 1, 'commander')]); g.freezeAI = true; for (const q of g.squads) for (const m of q.men) g.kill(m); g.step(DT); g.events = [];
  if (!fire) (g as unknown as { aiFire: () => void }).aiFire = () => {}; const p = g.players.get(2)!; put(p, x, z); g.computeVis(); return { g, p, o: p.officer! };
}
const put = (p: Player, x: number, z: number) => { const s = p.ent!; s.x = p.c.x = x; s.z = p.c.z = z; };
const run = (g: Game, s: number, each = () => {}) => { for (let i = 0; i < Math.round(s * 30); i++) { each(); g.step(DT); g.events = []; } };
const until = (g: Game, s: number, done: () => boolean) => { for (let i = 0; i < s * 30 && !done(); i++) { g.step(DT); g.events = []; } return done(); };
const near = (q: Squad, x: number, z: number) => Math.hypot(q.cx - x, q.cz - z);
const card = (g: Game, q: Squad) => viewFor(g, g.players.get(1)!, true).head.slow!.cmd!.squads.find(s => s.id === q.id)!;
/** a squad that needs no eyes of its own: a scout beside the officer keeps him in sight until he is taken away */
const scout = (g: Game, x: number, z: number) => { const s = g.spawnSquad(0, 'rifle', x, z, 1); g.computeVis(); return s; };
const inside = (g: Game) => g as unknown as { findTarget(s: Soldier, range: number): Soldier | null };

test('the message can name an officer, and nothing but a whole number in range', () => {
  const m = { t: 'order', ids: [1], k: 'move', x: 1, z: 2, target: 0, q: false }, read = (o: object) => parseClient(JSON.stringify({ ...m, ...o }));
  assert.equal((read({ man: 77 }) as { man: number }).man, 77); assert.equal((read({}) as { man: number }).man, 0, 'left out');
  for (const bad of [-1, 1.5, 65536, '7', true, [7], {}]) assert.equal(read({ man: bad }), null, JSON.stringify(bad));
});

const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
class Wire extends EventEmitter { OPEN = 1; readyState = 1; bufferedAmount = 0; got: ServerMsg[] = []; snap: Snapshot | null = null;
  constructor(room: Room, name: string, team: number, role: string) { super(); room.connect(this as unknown as WebSocket, '127.0.0.1'); this.say({ t: 'hello', v: PROTOCOL, name, token: '', takeover: true }); this.say({ t: 'set', team, role }); this.say({ t: 'set', ready: true }); }
  send(d: string | Uint8Array<ArrayBuffer>) { if (typeof d === 'string') this.got.push(JSON.parse(d) as ServerMsg); else this.snap = decodeSnapshot(d.buffer); } say(m: object) { this.emit('message', JSON.stringify(m), false); } ping() { this.emit('pong'); } terminate() {} close() {} }
test('the server takes an enemy officer on his own whom the side can see, and nobody else', async () => {
  const errors: string[] = [], room = new Room({ countdownMs: 10, log: s => { if (/error/.test(s)) errors.push(s); } }), a = new Wire(room, 'A', 0, 'commander'), b = new Wire(room, 'B', 1, 'officer'), c = new Wire(room, 'C', 0, 'officer'); room.start();
  try {
    a.say({ t: 'start', sandbox: false }); for (const w of [a, b, c]) w.say({ t: 'loaded' }); for (let i = 0; i < 400 && !a.snap; i++) await wait(20); room.stop(); assert.ok(a.snap);
    const g = (room as unknown as { game: Game }).game, of = (t: number) => [...g.players.values()].find(p => p.team === t && p.role === 'officer')!, p = of(1), o = p.officer!, mine = of(0).officer!, q = g.squadsOf(0).find(s => !s.leader)!; assert.ok(o && mine && q);
    const order = (id: number, more: object = {}) => { q.order = { k: 'idle', x: 0, z: 0, sq: null, face: null, man: null, seen: null }; q.queue = []; a.say({ t: 'order', ids: [q.id], k: 'move', x: 5, z: 5, target: 0, man: id, q: false, ...more }); return q.order; };
    g.vis[0].add(o); let r = order(o.id); assert.equal(r.k, 'attack'); assert.equal(r.man, o); assert.equal(order(o.id, { k: 'amove' }).man, o, 'attack-move as well'); assert.equal(order(o.id, { k: 'stop' }).man, null);
    assert.equal(order(mine.id).k, 'move', 'his own officer'); const other = g.squadsOf(1)[0].men[0]; g.vis[0].add(other); assert.equal(order(other.id).k, 'move', 'a man in a squad'); assert.equal(order(q.men[0].id).k, 'move');
    g.vis[0].delete(o); r = order(o.id); assert.equal(r.k, 'move', 'unseen'); assert.equal(r.man, null); assert.deepEqual([r.x, r.z], [5, 5], 'nor is it told where he is'); g.vis[0].add(o);
    o.inactive = true; assert.equal(order(o.id).k, 'move', 'put away in a vehicle'); o.inactive = false; o.alive = false; assert.equal(order(o.id).k, 'move', 'dead'); o.alive = true; assert.equal(order(65000).k, 'move', 'nobody');
    b.say({ t: 'order', ids: [q.id], k: 'move', x: 0, z: 0, target: 0, man: mine.id, q: false }); assert.equal(q.order.man, null, 'officers give no orders'); assert.deepEqual(errors, []);
  } finally { room.stop(); }
});

test('a squad chases him while its side can see him', () => {
  const { g, p, o } = field(20), q = g.spawnSquad(0, 'rifle', -60, 0), s = scout(g, 24, 10); g.order(q, 'attack', 0, 0, o); assert.equal(q.order.man, o);
  run(g, 4); assert.ok(near(q, -60, 0) > 5); assert.deepEqual(card(g, q).path, [20, 0]); assert.equal(card(g, q).o, 'attack'); put(p, 20, 40); run(g, 1); assert.deepEqual(card(g, q).path, [20, 40]);
  assert.ok(until(g, 40, () => near(q, 20, 40) < WEAP.rifle.range)); run(g, 5); assert.equal(q.order.k, 'attack'); assert.ok(q.men.every(m => m.tgt === o)); assert.ok(s.alive);
});
test('out of sight: they go to where he was last seen, and give up there', () => {
  const { g, p, o } = field(10), q = g.spawnSquad(0, 'rifle', -80, 0), s = scout(g, 14, 10); g.order(q, 'attack', 0, 0, o); g.order(q, 'move', 10, 20, null, true); run(g, 1);
  for (const m of s.men) g.kill(m); put(p, 90, 60); g.computeVis(); run(g, 1); assert.equal(q.order.seen, false); const c = card(g, q); assert.deepEqual(c.path, [10, 0], 'no word of where he is'); let best = 1e9;
  assert.ok(until(g, 60, () => (best = Math.min(best, near(q, 10, 0)), q.order.k !== 'attack'))); assert.ok(best < 1, `${best}`); assert.equal(q.order.k, 'move', 'and on with the queue'); assert.ok(near(q, 10, 0) < 1);
});
test('seen again on the way: the chase goes on', () => {
  const { g, p, o } = field(10), q = g.spawnSquad(0, 'rifle', -80, 0), s = scout(g, 14, 10); g.order(q, 'attack', 0, 0, o); run(g, 1); for (const m of s.men) g.kill(m); put(p, 90, 60); g.computeVis(); run(g, 1); assert.equal(q.order.seen, false);
  put(p, 0, 40); scout(g, 4, 44); run(g, 1); assert.equal(q.order.seen, true); assert.deepEqual(card(g, q).path, [0, 40]); assert.ok(until(g, 40, () => near(q, 0, 40) < WEAP.rifle.range));
});
test('the order ends with his death, and does not carry on to the same man at HQ', () => {
  const { g, o } = field(10), q = g.spawnSquad(0, 'rifle', -80, 0), w = g.spawnSquad(0, 'rifle', -80, 10); scout(g, 14, 10); g.order(q, 'attack', 0, 0, o); g.order(w, 'move', -70, 10); g.order(w, 'attack', 0, 0, o, true); run(g, 0.5); assert.equal(card(g, w).nq, 1);
  g.kill(o); run(g, 0.1); assert.equal(q.order.k, 'idle'); assert.equal(w.queue.length, 0, 'queued ones too'); assert.ok(until(g, 40, () => o.alive)); run(g, 2); assert.equal(q.order.k, 'idle'); assert.equal(w.order.k, 'idle');
});
test('dead out of sight: nothing tells the commander, and nobody follows him to HQ', () => {
  const { g, p, o } = field(10), q = g.spawnSquad(0, 'rifle', -85, 0), s = scout(g, 14, 10); g.order(q, 'attack', 0, 0, o); run(g, 0.5); for (const m of s.men) g.kill(m); put(p, 90, 60); g.computeVis(); run(g, 1); g.kill(o); run(g, 0.5);
  assert.equal(q.order.k, 'attack'); assert.deepEqual(card(g, q).path, [10, 0]); assert.ok(until(g, 60, () => q.order.k === 'idle')); assert.ok(near(q, 10, 0) < 1);
});
test('he joins a squad: the order goes on to it if they see that; if he leaves, it stays there', () => {
  const { g, p, o } = field(10), q = g.spawnSquad(0, 'rifle', -80, 0), foe = g.spawnSquad(1, 'rifle', 12, 0); scout(g, 14, 25); g.order(q, 'attack', 0, 0, o); run(g, 0.5); g.joinSquad(p); assert.equal(o.sq, foe); run(g, 0.1);
  assert.equal(q.order.sq, foe); assert.equal(q.order.man, null); g.leaveSquad(p); run(g, 1); assert.equal(o.sq, null); assert.equal(q.order.sq, foe); assert.equal(q.order.man, null); assert.equal(q.order.k, 'attack');
  for (const m of foe.men) g.kill(m); run(g, 0.1); assert.equal(q.order.k, 'idle', 'and ends with it');
});
test('he drives off in a jeep: they attack the jeep; if they did not see him get in, they know nothing of it', () => {
  for (const seen of [true, false]) {
    const { g, p, o } = field(10), q = g.spawnSquad(0, 'bazooka', -80, 0), jeep = g.spawnSquad(1, 'jeep', 12, 0), s = scout(g, 14, 25); g.order(q, 'attack', 0, 0, o); run(g, 0.5);
    if (!seen) { for (const m of s.men) g.kill(m); g.computeVis(); } g.joinSquad(p); assert.equal(o.inactive, true); if (!seen) { put(p, 80, 60); g.computeVis(); } run(g, 0.5);
    if (seen) assert.equal(q.order.sq, jeep); else { assert.equal(q.order.sq, null); assert.deepEqual(card(g, q).path, [10, 0]); for (const m of [...jeep.men]) g.kill(m); assert.ok(until(g, 40, () => !p.dead)); run(g, 1); assert.equal(q.order.man, null); }
  }
});
test('queued orders wait their turn', () => {
  const { g, o } = field(10), q = g.spawnSquad(0, 'rifle', -80, 0); scout(g, 14, 10); g.order(q, 'move', -70, 0); g.order(q, 'attack', 0, 0, o, true); assert.equal(q.order.k, 'move'); g.step(DT); assert.deepEqual(card(g, q).q, [10, 0]); run(g, 8); assert.equal(q.order.man, o);
});
test('a queued target that is out of sight shows only where he was last seen', () => {
  const { g, p, o } = field(10), q = g.spawnSquad(0, 'rifle', -80, 0), s = scout(g, 14, 10); g.order(q, 'move', -40, 0); g.order(q, 'attack', 0, 0, o, true); run(g, 0.5); for (const m of s.men) g.kill(m); put(p, 90, 60); g.computeVis(); run(g, 1); assert.deepEqual(card(g, q).q, [10, 0]);
});

test('every kind of squad shoots at him', t => {
  t.after(() => applyTuning({})); applyTuning({ 'weapons.bazooka.miss': 0 }); // who is shot at, not how well: a rocket's scatter can miss one man for a minute
  for (const type of ['rifle', 'hmg', 'sniper', 'bazooka', 'mortar', 'jeep', 'tank'] as SquadType[]) {
    const { g, o } = field(0, 0, true); o.maxhp = o.hp = 1e5; const q = g.spawnSquad(0, type, -30, 0); if (type === 'mortar') scout(g, -14, 0); g.computeVis(); g.order(q, 'attack', 0, 0, o); run(g, 25); assert.ok(o.hp < 1e5, type); assert.equal(q.order.man, o, type);
  }
});
test('a mortar crew, a bazooka and an HMG go for him rather than what they would choose', () => {
  { const { g, o } = field(0), q = g.spawnSquad(0, 'mortar', -40, 0), foe = g.spawnSquad(1, 'rifle', -5, 6); scout(g, -14, 0); foe.men.forEach(m => { m.hp = m.maxhp = 1e5; }); run(g, 0.5); assert.equal(q.mtgt?.sq, foe); g.order(q, 'attack', 0, 0, o); run(g, 0.5); assert.equal(q.mtgt, o); }
  { const { g, o } = field(0), q = g.spawnSquad(0, 'bazooka', -25, 0), b = q.men.find(m => m.w === 'bazooka')!, tank = g.spawnSquad(1, 'tank', -5, 8).men[0], look = () => inside(g).findTarget(b, WEAP.bazooka.range); g.computeVis(); assert.equal(look(), tank); g.order(q, 'attack', 0, 0, o); assert.equal(look(), o); }
  { const { g, p, o } = field(0), q = g.spawnSquad(0, 'hmg', -25, 0); q.face = Math.PI / 2; const gun = q.men.find(m => m.w === 'hmg')!; g.spawnSquad(1, 'rifle', -5, 0).men.forEach(m => { m.hp = m.maxhp = 1e5; }); put(p, -25, 25); run(g, 4); assert.ok(q.arc !== null && Math.abs(q.arc - Math.PI / 2) < 0.5); assert.notEqual(gun.tgt, o); g.order(q, 'attack', 0, 0, o); run(g, 8); assert.equal(gun.tgt, o, 'turned round'); assert.ok(Math.abs(q.arc!) < 0.5); }
});
test('a squad an officer leads is attacked like any other, he included', () => {
  const { g, p, o } = field(20), foe = g.spawnSquad(1, 'rifle', 21, 0), q = g.spawnSquad(0, 'rifle', -60, 0); scout(g, 24, 25); g.joinSquad(p); assert.equal(foe.leader, p); g.order(q, 'attack', 0, 0, foe); for (const m of foe.men) if (m !== o) g.kill(m); assert.ok(foe.alive);
  assert.ok(until(g, 40, () => q.men.some(m => m.tgt === o))); assert.equal(q.order.sq, foe);
});

test('on the page: clicking an enemy officer names him, or the squad he is in; friendly ones are not picked', () => {
  type Said = { man: number; target: number }; const sent: Said[] = [], marks: number[] = [], ents: Partial<Ent>[] = [];
  const stage = { toScreen: (x: number, _y: number, z: number) => ({ x: x * 10, y: z * 10 }), groundAt: (x: number, y: number) => ({ x: x / 10, z: y / 10 }), fx: { marker: (_x: number, _z: number, c: number) => marks.push(c) } };
  const c = Object.assign(Object.create(Command.prototype) as object, { sel: new Set([4]), m: { view: 'cmd', frozen: false, team: 0, ents, stage, world: { stand: () => 0 }, net: { send: (m: Said) => sent.push(m) } } }) as unknown as { aimAt(k: string, x: number, y: number, q: boolean, a: boolean): void; manAt(x: number, y: number, ok: (e: Ent) => boolean): Ent | null };
  ents.push({ id: 50, sq: 0, x: 10, z: 10, team: 1, alive: true, officer: true }, { id: 51, sq: 9, x: 30, z: 30, team: 1, alive: true, officer: true }, { id: 52, sq: 0, x: 50, z: 50, team: 0, alive: true, officer: true });
  for (const k of ['move', 'amove']) { c.aimAt(k, 102, 98, false, true); assert.deepEqual([sent.at(-1)!.man, sent.at(-1)!.target], [50, 0]); } assert.deepEqual(marks, [0xff5a4a, 0xff5a4a]);
  c.aimAt('move', 300, 300, false, true); assert.deepEqual([sent.at(-1)!.man, sent.at(-1)!.target], [0, 9], 'in a squad: the squad'); c.aimAt('move', 500, 500, false, true); assert.deepEqual([sent.at(-1)!.man, sent.at(-1)!.target], [0, 0]);
  const free = new Set([4]); assert.equal(c.manAt(500, 500, e => free.has(e.sq)), null, 'selecting passes over a friendly officer');
});
