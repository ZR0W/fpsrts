// Generated maps: the same for everybody, always playable, and never too heavy.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { flaw, generate, goodSeed, LIMITS, SEED_MAX } from '../shared/mapgen.ts';
import { mapOf } from '../shared/maps.ts';
import { PIECE_R, World } from '../shared/world.ts';
import { Game } from '../sim/game.ts';
import { depth } from '../sim/ai.ts';

test('the same seed always gives the same map, whatever was made before it', () => {
  const a = JSON.stringify(generate(7)), other = JSON.stringify(generate(8)); assert.equal(JSON.stringify(generate(7)), a); assert.notEqual(other, a); assert.equal(JSON.stringify(mapOf('generated', 7)), a);
  const [p, q] = [new World(generate(7)), new World(generate(7))]; assert.equal(JSON.stringify(p.obs), JSON.stringify(q.obs)); for (let x = -199; x < 199; x += 7) for (let z = -159; z < 159; z += 7) assert.equal(p.ground(x, z), q.ground(x, z));
});
// Both sides to every point on foot and by tank, dry houses and crossings, and the limits are all in flaw(); fifty of them in four parts
for (const from of [1, 14, 27, 40]) test(`seeds ${from} to ${Math.min(50, from + 12)} give good maps`, () => {
  for (let seed = from; seed <= Math.min(50, from + 12); seed++) {
    const s = flaw(generate(seed)) ? goodSeed(seed + 1) : seed, M = generate(s), at = `seed ${s}`; assert.ok(s - seed <= 8, `${at}: too far from ${seed}`);
    assert.ok(M.houses.length <= LIMITS.houses && M.points.length >= 9, at); assert.equal(new Set(M.points.map(p => p.name)).size, M.points.length, at); for (const [x, z] of M.houses) assert.ok(Math.abs(x % 2) === 1 && Math.abs(z % 2) === 1, `${at}: doors line up with the path grid`);
    for (const p of M.setpieces!) { const R = PIECE_R[p.kind], d = depth({ world: { map: M } } as Game, 0, p); assert.ok(d > 0.45, `${at}: ${p.kind} at depth ${d} is not on the Axis side`); for (const q of M.points) assert.ok(Math.hypot(q.x - p.x, q.z - p.z) >= 22, at); for (const [x, z, w, h] of [...M.houses, ...M.buildings]) assert.ok(Math.max(Math.abs(x - p.x) - w / 2, Math.abs(z - p.z) - h / 2) > R, `${at}: something stands in the ${p.kind}`); }
  }
});
test('seeds go round at the end of the range', () => { const s = goodSeed(SEED_MAX); assert.ok(s === SEED_MAX || s < 20); });
test('AI against AI on a generated map plays to a finish', () => { const g = new Game(new World(generate(goodSeed(3))), { seed: 5, difficulty: 'normal', tickets: 150, sandbox: false }, []); while (g.over === null && g.t < 1800) { g.step(1 / 30); g.events = []; } assert.notEqual(g.over, null); assert.ok(g.points.some(p => p.own >= 0)); });
