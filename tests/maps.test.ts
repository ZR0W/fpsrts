// Rules every map in the list must keep, and how rivers, bridges, fords and woods behave.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CAP_R, type Team } from '../shared/defs.ts';
import { MAP_KEYS, MAPS } from '../shared/maps.ts';
import { WATER, World } from '../shared/world.ts';
import { Game } from '../sim/game.ts';

for (const key of MAP_KEYS) test(`${MAPS[key].name}: both sides can reach every point, on foot and by tank`, () => {
  const M = MAPS[key], w = new World(M); assert.ok(Math.max(M.w, M.h) <= 430 && M.w % 2 === 0 && M.h % 2 === 0, 'positions are sent in 16 bits, and the path grid is 2 m'); assert.ok(M.hq[0].x < M.hq[1].x, 'the Allies start in the west');
  for (const [t, h] of M.hq.entries()) for (const p of M.points) for (const r of [0.35, 1.3, 1.6]) { const end = w.findPath(h.x + (t ? -12 : 12), h.z, p.x, p.z, r).at(-1)!; assert.ok(Math.hypot(end.x - p.x, end.z - p.z) < 3, `side ${t}, ${p.name}, size ${r}: stopped at ${end.x}, ${end.z}`); }
  const g = new Game(w, { seed: 1, difficulty: 'normal', tickets: 300, sandbox: false }, []); for (const t of [0, 1] as Team[]) { const q = g.squadsOf(t)[0]; assert.ok(w.inHQ(q.cx, q.cz, t), 'the first squad starts at home'); }
  for (const H of w.houses) { for (const [x, z] of [[H.x0, H.z0], [H.x1, H.z0], [H.x0, H.z1], [H.x1, H.z1]]) assert.ok(w.land(x, z) > -0.3, `a house at ${x}, ${z} stands in the river`); assert.ok(M.points.every(p => Math.hypot(Math.max(H.x0 - p.x, 0, p.x - H.x1), Math.max(H.z0 - p.z, 0, p.z - H.z1)) > 3 && CAP_R > 3)); }
  for (const list of [M.bridges ?? [], M.fords ?? []]) for (const [a, b, c, d] of list) for (const [x, z] of [[a, b], [c, d]]) assert.ok(w.land(x, z) > -0.2, `a crossing ends in the water at ${x}, ${z}`);
});

const M = MAPS.bertas, world = new World(M), mid = (c: number[]) => ({ x: (c[0] + c[2]) / 2, z: (c[1] + c[3]) / 2 });
test('deep water stops everyone; bridges and fords carry them', () => {
  const [x, z] = M.rivers![0].line[24]; assert.ok(world.land(x, z) < WATER - 1); // well upstream of any crossing
  for (const r of [0.35, 1.6]) { const e = { x, z }; for (let i = 0; i < 40; i++) world.pushOut(e, r); assert.ok(world.ground(e.x, e.z) > WATER - 0.3, `still in the river at ${world.ground(e.x, e.z)}`); }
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
