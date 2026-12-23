// Rules every map in the list must keep, and how rivers, bridges, fords and woods behave.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CAP_R, SUPPLY, TYPES, type Team } from '../shared/defs.ts';
import { MAP_KEYS, MAP_NAME, mapOf, MAPS } from '../shared/maps.ts';
import { WATER, World } from '../shared/world.ts';
import { aliveMen, Game } from '../sim/game.ts';

for (const key of MAP_KEYS) test(`${MAP_NAME[key]}: both sides can reach every point, on foot and by tank`, () => {
  const M = mapOf(key, 1), w = new World(M); assert.ok(Math.max(M.w, M.h) <= 430 && M.w % 2 === 0 && M.h % 2 === 0, 'positions are sent in 16 bits, and the path grid is 2 m'); assert.ok(M.hq[0].x < M.hq[1].x, 'the Allies start in the west');
  for (const [t, h] of M.hq.entries()) for (const p of M.points) for (const r of [0.35, 1.3, 1.6]) { const end = w.findPath(h.x + (t ? -12 : 12), h.z, p.x, p.z, r).at(-1)!; assert.ok(Math.hypot(end.x - p.x, end.z - p.z) < 3, `side ${t}, ${p.name}, size ${r}: stopped at ${end.x}, ${end.z}`); }
  const g = new Game(w, { seed: 1, difficulty: 'normal', tickets: 300, sandbox: false }, []); for (const t of [0, 1] as Team[]) { const q = g.squadsOf(t)[0]; assert.ok(w.inHQ(q.cx, q.cz, t), 'the first squad starts at home'); }
  for (const v of [...M.houses, ...M.buildings]) assert.ok(v.length === 5 && v[4] > 0, `no height: ${v}`);
  for (const [x, z] of M.fires) assert.ok(w.land(x, z) > WATER, `a fire in the river at ${x}, ${z}`);
  for (const H of w.houses) { for (const [x, z] of [[H.x0, H.z0], [H.x1, H.z0], [H.x0, H.z1], [H.x1, H.z1]]) assert.ok(w.land(x, z) > -0.3, `a house at ${x}, ${z} stands in the river`); assert.ok(M.points.every(p => Math.hypot(Math.max(H.x0 - p.x, 0, p.x - H.x1), Math.max(H.z0 - p.z, 0, p.z - H.z1)) > 3 && CAP_R > 3)); }
  for (const list of [M.bridges ?? [], M.fords ?? []]) for (const [a, b, c, d] of list) for (const [x, z] of [[a, b], [c, d]]) assert.ok(w.land(x, z) > -0.2, `a crossing ends in the water at ${x}, ${z}`);
});

const M = MAPS.bertas, world = new World(M), mid = (c: number[]) => ({ x: (c[0] + c[2]) / 2, z: (c[1] + c[3]) / 2 });
test('deep water stops vehicles, men wade it slowly, bridges and fords carry everyone', () => {
  const [x, z] = M.rivers![0].line[24]; assert.ok(world.land(x, z) < WATER - 0.8); // well upstream of any crossing
  const man = { x, z }; world.pushOut(man, 0.35); assert.deepEqual(man, { x, z }); assert.ok(world.wading(x, z) && world.climb(x, z, 1, 0) <= 0.45, 'deeper is slower');
  { const r = 1.6, e = { x, z }; for (let i = 0; i < 40; i++) world.pushOut(e, r); assert.ok(world.ground(e.x, e.z) > WATER - 0.3, `still in the river at ${world.ground(e.x, e.z)}`); }
  for (const c of M.bridges!) for (const r of [0.35, 1.6]) { const p = mid(c), e = { ...p }; world.pushOut(e, r); assert.deepEqual(e, p); assert.ok(world.ground(p.x, p.z) > 0.4); assert.ok(world.clearPath(c[0], c[1], c[2], c[3], r)); }
  for (const c of M.fords!) { const p = mid(c); assert.ok(world.wading(p.x, p.z)); assert.ok(world.clearPath(c[0], c[1], c[2], c[3], 1.6)); assert.ok(world.climb(p.x, p.z, 1, 0) < 0.7, 'wading is slow'); }
  const path = [{ x: M.hq[0].x, z: M.hq[0].z }, ...world.findPath(M.hq[0].x, M.hq[0].z, M.points[0].x, M.points[0].z, 1.6)]; // never through deep water, all the way
  for (let i = 1; i < path.length; i++) for (let u = 0; u <= 1; u += 0.02) { const px = path[i - 1].x + (path[i].x - path[i - 1].x) * u, pz = path[i - 1].z + (path[i].z - path[i - 1].z) * u; assert.ok(world.ground(px, pz) > WATER - 0.5, `${px}, ${pz}`); }
});
test('you can see and shoot across the river', () => { const { x, z } = mid(M.bridges![0]); assert.equal(world.sight(x - 25, z - 3, x - 25, z - 4), 0); const [a, b, c, d] = M.bridges![0]; assert.ok(world.los(a, b, c, d)); });
test('woods hide men and keep vehicles out', () => {
  const [x, z, r] = M.woods![0]; assert.ok(world.inWood(x, z)); assert.equal(world.terrainCover(x, z), 'wood'); assert.ok(world.sight(x - r - 4, z, x, z) > 30, 'trees hide whoever stands deep inside');
  const man = { x, z }, tank = { x, z }; world.pushOut(man, 0.35); assert.deepEqual(man, { x, z }); for (let i = 0; i < 60; i++) world.pushOut(tank, 1.6); assert.ok(!world.inWood(tank.x, tank.z));
});
test('AI against AI on the village plays to a finish', () => { const g = new Game(new World(M), { seed: 5, difficulty: 'normal', tickets: 150, sandbox: false }, []); while (g.over === null && g.t < 1800) { g.step(1 / 30); g.events = []; } assert.notEqual(g.over, null); });

test('a bridge cannot be climbed from the water, or fallen off', () => {
  for (const [a, b, c, d, half] of M.bridges!) { const l = Math.hypot(c - a, d - b), nx = (d - b) / l, nz = -(c - a) / l, { x, z } = mid([a, b, c, d]);
    for (const [from, way] of [[half + 3, -1], [half - 2, 1]]) { const e = { x: x + nx * from, z: z + nz * from }, up = world.onBridge(e.x, e.z); for (let i = 0; i < 300; i++) { e.x += nx * way * 0.05; e.z += nz * way * 0.05; world.pushOut(e, 0.35); } assert.equal(world.onBridge(e.x, e.z), up); } }
});
test('men take the bridge when it is near, and wade when it is not', () => {
  const wet = (ax: number, az: number, bx: number, bz: number) => { let c = { x: ax, z: az }, n = 0; for (const p of world.findPath(ax, az, bx, bz)) { const l = Math.hypot(p.x - c.x, p.z - c.z); for (let s = 0; s < l; s += 0.5) if (world.wading(c.x + (p.x - c.x) * s / l, c.z + (p.z - c.z) * s / l)) n += 0.5; c = p; } assert.ok(Math.hypot(c.x - bx, c.z - bz) < 2); return n; };
  for (const [a, b, c, d] of M.bridges!) { const l = Math.hypot(c - a, d - b), nx = (d - b) / l * 12, nz = -(c - a) / l * 12; assert.equal(wet(a + nx, b + nz, c + nx, d + nz), 0); }
  const line = M.rivers![0].line, i = 20 /* 48 m from the nearest */, [x, z] = line[i], [px, pz] = line[i - 1], l = Math.hypot(x - px, z - pz), nx = (z - pz) / l * 16, nz = -(x - px) / l * 16; assert.ok(wet(x + nx, z + nz, x - nx, z - nz) > 8, 'far from any crossing they wade');
});
const game = () => { const g = new Game(world, { seed: 3, difficulty: 'normal', tickets: 500, sandbox: false }, []); g.freezeAI = true; return g; }, go = (g: Game, s: number) => { for (let i = 0; i < s * 30; i++) { g.step(1 / 30); g.events = []; } };
test('men in the water are hit more often', () => {
  const lost = (x: number, z: number) => { let n = 0; for (let seed = 1; seed <= 12; seed++) { const g = new Game(world, { seed, difficulty: 'normal', tickets: 500, sandbox: false }, []); g.freezeAI = true; for (const s of [...g.soldiers]) g.kill(s); const a = g.spawnSquad(0, 'rifle', x, z), b = g.spawnSquad(1, 'rifle', x, z + 22); for (const m of b.men) m.hp = m.maxhp = 1e6; for (const m of a.men) m.hp = m.maxhp = 1e6; go(g, 20); n += a.men.reduce((q, m) => q + 1e6 - m.hp, 0); } return n; };
  const i = M.rivers![0].line[24]; const inWater = lost(i[0], i[1]); let dry = 0; const spot = M.points[8]; dry = lost(spot.x, spot.z); assert.ok(inWater > dry * 1.2, `${inWater} against ${dry}`);
});
test('the supply truck drives to the front, helps there, and pays whoever destroys it', () => {
  const g = game(), front = M.points.findIndex(p => p.name === 'Church'), p = g.points[front]; p.own = 1; p.prog = -100; for (const s of g.squadsOf(0)) for (const m of s.men) g.kill(m); g.teams[0].ai = false; go(g, SUPPLY.first + 1);
  const t = g.supply.sq!; assert.ok(t.alive && t.team === 1); assert.ok(!g.squadsOf(1).includes(t), 'nobody commands it'); go(g, 90); const v = t.men[0]; assert.ok(Math.hypot(v.x - p.x, v.z - p.z) < 22, `stopped at ${v.x}, ${v.z}`); assert.ok(!v.moving);
  const q = g.spawnSquad(1, 'rifle', v.x + 8, v.z), far = g.spawnSquad(1, 'rifle', v.x + 60, v.z); for (const s of [q, far]) for (const m of s.men.slice(2)) g.kill(m); go(g, 1); assert.ok(aliveMen(q).every(m => m.fast) && aliveMen(far).every(m => !m.fast));
  go(g, SUPPLY.every); assert.equal(aliveMen(q).length, 3); go(g, SUPPLY.every); assert.equal(aliveMen(q).length, 4); go(g, SUPPLY.every * 3); assert.equal(aliveMen(q).length, TYPES.rifle.men); assert.equal(aliveMen(far).length, 2);
  p.own = -1; p.prog = 0; const back = M.points.findIndex(x => x.name === 'Long hall'); g.points[back].own = 1; g.points[back].prog = -100; for (const s of [q, far]) for (const m of s.men) g.kill(m); const x = v.x; go(g, 20); assert.ok(Math.abs(v.x - x) < 1, 'it does not turn back');
  g.teams[0].mp = 100; g.kill(v); assert.equal(g.teams[0].mp, 100 + SUPPLY.loot); go(g, SUPPLY.again - 5); assert.ok(!g.supply.sq?.alive); go(g, 8); assert.ok(g.supply.sq?.alive, 'another one comes');
});
