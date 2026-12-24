// How far bullets go, and what fire does to nerves: how much of it suppresses a squad, how much pins it, and how that adds up.
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { PINNED, SIGHT, STRIKE, STUCK, WEAP, type SquadType, type Team } from '../shared/defs.ts';
import type { MapDef } from '../shared/map.ts';
import { applyTuning, FIELDS } from '../shared/tuning.ts';
import { World } from '../shared/world.ts';
import { Game, suppAt, type Player, type Soldier, type Squad } from '../sim/game.ts';
import { stuck, suppressed } from '../sim/stance.ts';
import { SMALL } from './small-map.ts';

afterEach(() => applyTuning({}));
const FLAT: MapDef = { ...SMALL, buildings: [], grass: [], hedges: [], roads: [], wire: [], fires: [], towers: [], craters: [], points: SMALL.points.map(p => ({ ...p, z: 65 })) }, DT = 1 / 30, world = new World(FLAT);
/** an empty field where everybody is seen and nobody gives orders. 2: an officer */
const field = (seed = 3, map = world) => { const g = new Game(map, { seed, difficulty: 'normal', tickets: 9999, sandbox: false }, ([[1, 0, 'commander'], [2, 0, 'officer'], [3, 1, 'commander']] as const).map(([id, team, role]) => ({ id, name: `P${id}`, team, role, color: id }))); g.freezeAI = true; for (const s of [...g.soldiers]) if (s.sq) g.kill(s); g.reveal = [true, true]; g.events = []; return g; };
const immortal = (q: Squad) => { for (const m of q.men) m.hp = m.maxhp = 1e9; return q; }, inside = (g: Game) => g as unknown as { explode(at: object, team: Team | null, src: null, w: object, id?: number, direct?: Soldier | null): void; suppress(q: Squad, n: number): void; findTarget(s: Soldier, range: number): Soldier | null; playerFire(p: Player): void; history: object[] };
type Gun = [type: SquadType, metres: number, angle?: number];
/** Squads fire for a minute at one that takes it all. The shares of that minute it is suppressed and pinned, its meter on average, and how often a minute it goes from one state to another */
function under(...guns: Gun[]) {
  let supp = 0, pin = 0, mean = 0, turns = 0, n = 0; const seeds = 4, secs = 60;
  for (let seed = 1; seed <= seeds; seed++) {
    const g = field(seed), q = immortal(g.spawnSquad(1, 'rifle', 0, 0)); let was = 0, on = false; g.kill(g.players.get(2)!.officer!);
    for (const [type, d, a = 0] of guns) immortal(g.spawnSquad(0, type, -Math.cos(a) * d, Math.sin(a) * d)).face = Math.PI / 2;
    for (let i = 0; i < secs * 30; i++) { for (const m of q.men) m.rel = 9; g.step(DT); g.events = []; if (!(on ||= q.supp > 0)) { i--; if (g.t > 20) break; continue; } const s = stuck(q) ? 2 : suppressed(q) ? 1 : 0; n++; mean += q.supp; if (s) supp++; if (s === 2) pin++; if (s !== was) turns++; was = s; }
  }
  return { supp: supp / n, pin: pin / n, mean: mean / n, turns: turns / seeds / (secs / 60) };
}
const several = (type: SquadType, n: number, d: number): Gun[] => Array.from({ length: n }, (_, i) => [type, d, (i - (n - 1) / 2) * 0.17]), show = (o: object) => JSON.stringify(o);

test('one rifle squad suppresses now and then from close by, not from further off, and never pins', () => {
  for (const d of [12, 20]) { const r = under(['rifle', d]), h = under(['hmg', d]); assert.ok(d < 20 ? r.supp > 0.1 && r.supp < 0.5 : r.supp === 0, `${d} m: ${show(r)}`); assert.equal(r.pin, 0); assert.ok(r.mean < h.mean * 0.3, `${d} m: ${r.mean} against ${h.mean}`); }
});
test('two rifle squads suppress, four pin, and ten are worth about an HMG at the same distance', () => {
  const two = under(...several('rifle', 2, 20)), four = under(...several('rifle', 4, 20)); assert.ok(two.supp > 0.8 && two.pin < 0.05, show(two)); assert.ok(four.pin > 0.6, show(four));
  for (const d of [12, 20, 27]) { const r = under(...several('rifle', 10, d)), h = under(['hmg', d]); assert.ok(r.mean / h.mean > 0.75 && r.mean / h.mean < 1.3, `${d} m: ${r.mean} against ${h.mean}`); } assert.ok(under(...several('rifle', 10, 12)).pin > 0.4, 'rifles alone can pin');
});
test('one HMG pins most of the time, far off too, and shakes more from close up', () => {
  const far = under(['hmg', 34]), near = under(['hmg', 12]); assert.ok(far.pin > 0.8, show(far)); assert.ok(near.pin > 0.8 && near.mean > far.mean, show(near));
});
test('fire adds up: a second HMG, a mortar or riflemen shake more than an HMG alone, and three mortars pin more than one', () => {
  const one = under(['hmg', 34]); for (const [name, more] of [['HMG', [['hmg', 34, 0.3]]], ['mortar', [['mortar', 42, 0.3]]], ['rifles', several('rifle', 4, 24)]] as [string, Gun[]][]) { const both = under(['hmg', 34], ...more); assert.ok(both.mean > one.mean + 0.15, `with ${name}: ${show(both)}`); }
  const m = under(['mortar', 40]), three = under(...several('mortar', 3, 40)); assert.ok(m.supp > 0.8 && m.pin < 0.6, show(m)); assert.ok(three.pin > m.pin + 0.2, show(three));
});
test('steady fire settles by itself, and a squad does not jump up and down', () => {
  const g = field(), q = g.spawnSquad(1, 'rifle', 0, 0), settle = (rate: number) => { for (let i = 0; i < 1800; i++) { inside(g).suppress(q, rate * DT); g.step(DT); } return q.supp; };
  for (const rate of [0.1, 0.3, 0.6]) assert.ok(Math.abs(settle(rate) - rate / PINNED.fade) < 0.05, `${q.supp}`); assert.ok(settle(50) <= STUCK.most, 'one end for all'); for (const d of [12, 34]) assert.ok(under(['hmg', d]).turns < 30);
  let t = 0; while (suppressed(q)) { g.step(DT); t += DT; } assert.ok(t > 8 && t < 14, `over it in ${t} s`);
});
test('it fades as fast whatever the length of a tick', () => {
  const left = (dt: number) => { const g = field(), q = g.spawnSquad(1, 'rifle', 0, 0); q.supp = 4; for (let i = 0; i < Math.round(1 / dt); i++) g.step(dt); return q.supp; }; assert.ok(Math.abs(left(1 / 10) - left(1 / 60)) < 0.001); assert.ok(Math.abs(left(1 / 30) - 4 * Math.exp(-PINNED.fade)) < 0.001);
});
test('a shot shakes less further out, down to its share at full range, and nothing where it no longer comes', () => {
  const w = WEAP.hmg; assert.equal(suppAt(w, 0), w.supp); assert.ok(Math.abs(suppAt(w, w.range / 2) - w.supp * (1 + w.suppFar!) / 2) < 1e-9); for (const d of [w.range, w.gone!]) assert.ok(Math.abs(suppAt(w, d) - w.supp * w.suppFar!) < 1e-9); assert.equal(suppAt(w, w.gone! + 0.1), 0);
});
test('an explosion shakes a squad once, however many men it catches, and less towards its edge', () => {
  const g = field(), q = immortal(g.spawnSquad(1, 'rifle', 0, 0)), w = WEAP.mortar, blow = (at: (i: number) => number) => { q.supp = 0; q.men.forEach((m, i) => { m.x = at(i); m.z = 0; }); inside(g).explode({ x: 0, z: 0 }, 0, null, w); return q.supp; };
  const one = blow(i => (i ? 30 : 0)); assert.equal(one, w.supp); assert.equal(blow(() => 0), one, 'five men are not shaken five times'); const edge = blow(() => w.radius! * 0.9); assert.ok(edge > 0 && edge < one * 0.4, `${edge}`); assert.equal(blow(() => w.radius! + 1), 0);
  q.men.forEach(m => { m.x = m.z = 0; }); q.supp = 0; inside(g).explode({ x: 0, z: 0 }, 0, null, STRIKE); assert.equal(q.supp, STRIKE.supp);
});
test('each unit has its own nerve', () => {
  const g = field(), q = g.spawnSquad(1, 'rifle', 0, 0), h = g.spawnSquad(1, 'hmg', 0, 9); applyTuning({ 'units.rifle.nerve.resist': 4, 'units.hmg.nerve.suppressed': 3, 'units.hmg.nerve.pinned': 3.5 });
  for (const s of [q, h]) inside(g).suppress(s, 2); assert.equal(q.supp, 0.5); assert.equal(h.supp, 2); assert.ok(!suppressed(q) && !suppressed(h)); q.supp = h.supp = 3.2; assert.ok(stuck(q) && suppressed(h) && !stuck(h)); h.supp = 4; assert.ok(stuck(h));
  h.order.k = 'retreat'; assert.ok(!stuck(h)); const v = g.spawnSquad(1, 'jeep', 20, 0); v.supp = STUCK.most; assert.ok(suppressed(v) && !stuck(v), 'vehicles are never pinned');
});
test('every number of it is in the stat editor', () => {
  for (const p of ['pinned.fade', 'pinned.hold', 'stuck.most', 'strike.supp', 'dump.supp', ...['suppressed', 'pinned', 'resist'].flatMap(k => ['rifle', 'hmg', 'mortar', 'sniper', 'bazooka'].map(u => `units.${u}.nerve.${k}`)), ...['supp', 'suppFar', 'gone', 'range', 'fallFrom', 'fallTo', 'fallMin'].flatMap(k => ['rifle', 'revolver', 'srifle', 'ssmg', 'hmg', 'jeepmg', 'sniper'].map(w => `weapons.${w}.${k}`)), ...['mortar', 'grenade', 'satchel', 'bazooka', 'cannon'].map(w => `weapons.${w}.supp`)]) assert.ok(FIELDS.has(p), p);
});

// ---------- how far bullets go ----------
test('every bullet weapon but the sniper rifle loses damage gradually, starting within its range, and flies beyond it', () => {
  for (const [k, w] of Object.entries(WEAP)) if (w.fallMin !== undefined && k !== 'sniper') assert.ok(w.fallFrom! < w.range && w.range < w.fallTo! && w.fallTo! <= w.gone! && w.fallMin < 1, k);
  assert.ok(WEAP.sniper.range < WEAP.sniper.gone! && WEAP.sniper.gone! <= WEAP.sniper.fallFrom!, 'a sniper’s bullet keeps its full damage until it vanishes');
});
test('a player’s bullet vanishes: past that it hits nobody, breaks no wall and shakes nobody', () => {
  const wall = { x: WEAP.hmg.gone! + 2 - 80, z: 0 }, map = new World({ ...FLAT, buildings: [[wall.x, wall.z, 1.2, 8, 1.15]] }), g = field(3, map), p = g.players.get(2)!; Object.assign(p.ent!, { x: -80, z: 0 }); Object.assign(p.c, { x: -80, z: 0, yaw: Math.PI / 2, pitch: 0, ads: 1, lie: 0 });
  applyTuning({ 'weapons.hmg.spread': 0, 'weapons.hmg.dmg.explosion': 0 }); p.c.wpn = 'hmg';
  const q = immortal(g.spawnSquad(1, 'rifle', 0, 0)), fire = (d: number) => { q.supp = 0; q.men.forEach(m => { m.x = -80 + d; m.z = 0; m.hp = m.maxhp; }); inside(g).history = []; g.events = []; inside(g).playerFire(p); const e = g.events.find(x => x.e === 'shot')!; return { hurt: q.men.some(m => m.hp < m.maxhp), supp: q.supp, flew: Math.hypot((e as { b: { x: number } }).b.x + 80, 0) }; };
  const close = fire(20), out = fire(WEAP.hmg.gone! + 0.7); assert.ok(close.hurt && close.supp > 0, show(close)); assert.ok(!out.hurt && out.supp === 0, show(out)); assert.ok(Math.abs(out.flew - WEAP.hmg.gone!) < 0.5, show(out));
});
test('the computer opens fire no further out than bullets fly', () => {
  applyTuning({ 'weapons.rifle.gone': 12 }); const g = field(), a = immortal(g.spawnSquad(0, 'rifle', 0, 0)); immortal(g.spawnSquad(1, 'hmg', 20, 0)).supp = 0; let n = 0; for (let i = 0; i < 120; i++) { g.step(DT); for (const e of g.events) if (e.e === 'shot' && a.men.some(m => m.id === e.src)) n++; g.events = []; } assert.equal(n, 0);
});
test('an HMG on a hill cannot reach across the map, however good its view', () => {
  const g = field(3, new World({ ...FLAT, hills: [[-60, 0, 30, 30, 12]] })), h = g.spawnSquad(0, 'hmg', -60, 0), q = immortal(g.spawnSquad(1, 'rifle', 0, 0)); h.face = Math.PI / 2; for (let i = 0; i < 300; i++) g.step(DT); assert.equal(q.supp, 0); assert.ok(q.men.every(m => m.hp === m.maxhp));
});
test('a gun prefers those still coming to a pinned squad, but keeps a pinned one if there is nobody else', () => {
  const g = field(), h = immortal(g.spawnSquad(0, 'hmg', 0, 0)), q = g.spawnSquad(1, 'rifle', WEAP.hmg.range - 3, 0), look = () => inside(g).findTarget(h.men[0], WEAP.hmg.range)?.sq; q.supp = STUCK.most; assert.equal(look(), q); q.supp = 0; const r = g.spawnSquad(1, 'rifle', 24, 0); assert.equal(look(), r); r.supp = STUCK.most; assert.equal(look(), q);
});
test('a mortar crew told to attack stops where it can reach, and goes closer only once nobody sees the target', () => {
  const at = (seen: boolean) => { const g = field(), m = g.spawnSquad(0, 'mortar', -80, 0), q = immortal(g.spawnSquad(1, 'rifle', 0, 0)); g.reveal = [seen, seen]; g.order(m, 'attack', 0, 0, q); for (let i = 0; i < 45 * 30; i++) { for (const s of q.men) s.rel = 9; g.step(DT); if (seen) q.supp = 0; } return Math.abs(m.cx - q.px); };
  assert.ok(Math.abs(at(true) - WEAP.mortar.range * 0.8) < 2, `${at(true)}`); assert.ok(at(false) < SIGHT.man + 2, `${at(false)}`);
});
