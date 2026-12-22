// Mortar crews range in on a place; an officer hits what he aims at.
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { mortarAim } from '../shared/control.ts';
import { MORTAR, PINNED, WEAP, type Team } from '../shared/defs.ts';
import type { MapDef } from '../shared/map.ts';
import { applyTuning } from '../shared/tuning.ts';
import { World } from '../shared/world.ts';
import { Game, type Player, type Soldier, type Squad } from '../sim/game.ts';
import { favor, ranged, scatterAt, type Ranged } from '../sim/mortar.ts';
import { SMALL } from './small-map.ts';

afterEach(() => applyTuning({}));
const EMPTY: MapDef = { ...SMALL, buildings: [], grass: [], hedges: [], roads: [] }, DT = 1 / 30, P = { x: 0, z: 0 };
const field = (map = EMPTY, seed = 3) => { const g = new Game(new World(map), { seed, difficulty: 'normal', tickets: 500, sandbox: false }, ([[1, 0, 'officer'], [3, 0, 'commander'], [4, 1, 'commander']] as const).map(([id, team, role]) => ({ id, name: `P${id}`, team, role, color: id }))); g.freezeAI = true; for (const s of [...g.soldiers]) if (s.sq && !s.sq.fixed) g.kill(s); g.events = []; g.reveal = [true, true]; return g; };
/** a lone man who neither dies nor shoots */
const mark = (g: Game, x: number, z: number, team: Team = 1) => { const q = g.spawnSquad(team, 'rifle', x, z); for (const m of q.men.slice(1)) g.kill(m); const m = q.men[0]; Object.assign(m, { hp: 1e9, maxhp: 1e9, rel: 1e9 }); put(m, x, z); return m; };
/** moves him, and the place his squad keeps him at */
const put = (m: Soldier, x: number, z: number) => { Object.assign(m, { x, z }); Object.assign(m.sq!, { cx: x, cz: z, px: x, pz: z }); };
/** fires n shells, and gives how far off each of them was and how far it could have been */
const shells = (g: Game, q: Squad, n: number, each?: (k: number) => void) => { const off: { miss: number; x: number; z: number }[] = []; for (let i = 0; i < n * 30 * 30 && off.length < n; i++) { g.step(DT); for (const e of g.events) if (e.e === 'shell' && q.men.some(m => m.id === e.src)) { off.push({ miss: Math.hypot(e.b.x - q.mtgt!.x, e.b.z - q.mtgt!.z), x: q.mtgt!.x, z: q.mtgt!.z }); each?.(off.length); } g.events = []; } return off; };
const settled = (n: number, p = P) => { let r: Ranged | null = null; for (let i = 0; i < n; i++) r = ranged(r, p); return r; };

test('the scatter shrinks from the first shell to the sixth, and then stays', () => {
  const s = Array.from({ length: 9 }, (_, n) => scatterAt(settled(n), P)); assert.equal(s[0], MORTAR.first); for (let i = 1; i <= MORTAR.shells; i++) assert.ok(s[i] < s[i - 1]); assert.ok(Math.abs(s[MORTAR.shells] - MORTAR.best) < 1e-9); assert.equal(s[8], s[MORTAR.shells]);
});
test('a few metres cost little of it, a new place all of it', () => {
  const r = settled(9), at = (x: number) => scatterAt(r, { x, z: 0 }); assert.ok(at(3) < 3, `${at(3)}`); assert.ok(at(8) > at(3)); assert.equal(at(MORTAR.keep), MORTAR.first); let q = settled(9)!; for (let i = 1; i <= 20; i++) q = ranged(q, { x: i * 2, z: 0 }); assert.ok(scatterAt(q, { x: 42, z: 0 }) < 3, 'a target that creeps stays under fire'); assert.ok(favor(r, P) === MORTAR.stay && favor(r, { x: 50, z: 0 }) === 0 && favor(null, P) === 0);
});
test('no setting breaks it', () => { for (const [first, best] of [[0, 0], [0, 5], [40, 0], [3, 9]]) { applyTuning({ 'mortar.first': first, 'mortar.best': best }); for (const n of [0, 1, 5]) { const s = scatterAt(settled(n), P); assert.ok(Number.isFinite(s) && s >= best && s <= Math.max(first, best, 0.1), `${first} ${best} ${n}: ${s}`); } } });
test('a crew walks its shells in on a man standing still', () => {
  const sum = Array(8).fill(0), top = Array(8).fill(0), N = 25; for (let k = 0; k < N; k++) { const g = field(EMPTY, k + 1), q = g.spawnSquad(0, 'mortar', -40, 0); mark(g, 10, 0); shells(g, q, 8).forEach((o, i) => { sum[i] += o.miss / N; top[i] = Math.max(top[i], o.miss); }); }
  assert.ok(sum[0] > 4 && top[0] <= MORTAR.first, `${sum}`); for (const i of [5, 6, 7]) assert.ok(top[i] <= MORTAR.best + 1e-9, `${top}`); assert.ok(sum[0] > sum[2] && sum[2] > sum[5], `${sum}`);
});
test('a new target far off, moving, packing up, a player on it and a long silence start it again', () => {
  const ready = () => { const g = field(), q = g.spawnSquad(0, 'mortar', -40, 0), foe = mark(g, 10, 0); shells(g, q, 7); assert.equal(q.ranged!.n, MORTAR.shells); return { g, q, foe }; }, go = (g: Game, s: number) => { for (let i = 0; i < s * 30; i++) g.step(DT); };
  { const { g, q, foe } = ready(); put(foe, 10, 40); shells(g, q, 1); assert.equal(q.ranged!.n, 1); }
  { const { g, q, foe } = ready(); put(foe, 10, 3); shells(g, q, 1); assert.ok(q.ranged!.n > 4); }
  { const { g, q } = ready(); g.order(q, 'move', -40, 20); go(g, 1); assert.equal(q.ranged, null); }
  { const { g, q } = ready(); q.setupT = 0; go(g, 0.1); assert.equal(q.ranged, null); }
  { const { g, q, foe } = ready(); g.kill(foe); go(g, WEAP.mortar.crewGap! + MORTAR.quiet - 1); assert.ok(q.ranged); go(g, 2); assert.equal(q.ranged, null); }
  { const { g, q } = ready(), p = g.players.get(1)!; p.ent!.x = p.c.x = q.px; p.ent!.z = p.c.z = q.pz; g.joinSquad(p); assert.equal(p.c.wpn, 'mortar'); go(g, 0.1); assert.equal(q.ranged, null); }
});
test('it stays on its place between equal targets, but not when another is much nearer or it is told to attack', () => {
  const g = field(), q = g.spawnSquad(0, 'mortar', -40, 0), a = mark(g, 10, 14), b = mark(g, 10.5, -14); shells(g, q, 6); const on = q.mtgt!, other = on === a ? b : a; assert.equal(q.ranged!.n, 5);
  const seen = shells(g, q, 6, k => { put(other, k % 2 ? 6 : 14, other.z); }); assert.ok(seen.every(s => Math.sign(s.z) === Math.sign(on.z)), 'no hopping'); assert.equal(q.ranged!.n, MORTAR.shells);
  put(other, -15, 0); shells(g, q, 1); assert.equal(q.mtgt, other); g.order(q, 'attack', 0, 0, on.sq!); q.setupT = 9; g.step(DT); assert.equal(q.mtgt, on);
});
test('a suppressed crew still scatters wider', () => {
  const far = (supp: number) => { let n = 0; for (let k = 0; k < 12; k++) { const g = field(EMPTY, k + 1), q = g.spawnSquad(0, 'mortar', -40, 0); mark(g, 10, 0); for (let i = 0, c = 0; i < 90 * 30 && c < 6; i++) { q.supp = supp; g.step(DT); for (const e of g.events) if (e.e === 'shell') { c++; n += Math.hypot(e.b.x - 10, e.b.z); } g.events = []; } } return n; }; const calm = far(0), shaken = far(2); assert.ok(shaken > calm * (PINNED.wild - 0.7), `${shaken} against ${calm}`);
});
test('a mortar pit ranges in as well', () => {
  const g = field({ ...EMPTY, setpieces: [{ kind: 'mortar', x: 20, z: 0 }] }), q = g.pieces[0].sqs[0]; mark(g, -30, 0, 0); const o = shells(g, q, 10); assert.equal(q.ranged!.n, MORTAR.shells); assert.ok(o.slice(5).every(x => x.miss <= MORTAR.best), JSON.stringify(o));
});
test('an officer\'s shell lands exactly where he aims, suppressed or not', () => {
  for (const supp of [0, 4]) for (const pitch of [-0.5, 0, 0.6]) { const g = field(), q = g.spawnSquad(0, 'mortar', -40, 0), p = g.players.get(1)!; p.ent!.x = p.c.x = q.px; p.ent!.z = p.c.z = q.pz; g.joinSquad(p); Object.assign(p.c, { set: 1, yaw: 1.4, pitch }); q.supp = supp; const a = mortarAim(p.c); (g as unknown as { playerFire(p: Player): void }).playerFire(p); const s = g.shells[0]; assert.deepEqual([s.x, s.z], [a.x, a.z]); }
});
