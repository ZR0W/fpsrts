// Generated maps: the same for everybody, always playable, never too heavy, and not all alike.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BUILDING_KEYS, BUILDINGS, panels } from '../shared/buildings.ts';
import { ANY_MAP, MAP_OPTIONS, OPTION_KEYS, readOptions, type MapOptions } from '../shared/gen/options.ts';
import type { MapDef } from '../shared/map.ts';
import { flaw, generate, goodSeed, LIMITS, SEED_MAX } from '../shared/mapgen.ts';
import { mapOf } from '../shared/maps.ts';
import { PIECE_R, World } from '../shared/world.ts';
import { Game } from '../sim/game.ts';
import { depth } from '../sim/ai.ts';

const stars = (M: MapDef) => M.points.filter(p => p.vp).length, many = (n: number, o: MapOptions = ANY_MAP) => Array.from({ length: n }, (_, i) => generate(i + 1, o)), mean = (l: number[]) => l.reduce((a, b) => a + b, 0) / l.length;
test('the same seed and options always give the same map, whatever was made before it', () => {
  const a = JSON.stringify(generate(7)), other = JSON.stringify(generate(8)), town = { ...ANY_MAP, homes: 'town' } as const; assert.equal(JSON.stringify(generate(7)), a); assert.notEqual(other, a); assert.equal(JSON.stringify(mapOf('generated', 7)), a); assert.equal(JSON.stringify(mapOf('generated', 7, town)), JSON.stringify(generate(7, town))); assert.equal(JSON.stringify(mapOf('generated', 7)), a);
  const M = generate(7), [p, q] = [new World(M), new World(generate(7))]; assert.equal(JSON.stringify(p.obs), JSON.stringify(q.obs)); for (let x = 1 - M.w / 2; x < M.w / 2; x += 7) for (let z = 1 - M.h / 2; z < M.h / 2; z += 7) assert.equal(p.ground(x, z), q.ground(x, z));
});
/** both sides to every point on foot and by tank, dry houses and crossings, and the limits are all in flaw() */
function check(seed: number, o: MapOptions = ANY_MAP) {
  const s = flaw(generate(seed, o)) ? goodSeed(seed + 1, o) : seed, M = generate(s, o), at = `seed ${s}`; assert.ok(s - seed <= 4, `${at}: too far from ${seed}`);
  assert.ok(stars(M) % 2 === 1 && stars(M) <= 5, `${at}: ${stars(M)} stars`); assert.ok(M.w % 4 === 0 && M.h % 4 === 0 && Math.max(M.w, M.h) <= 430 && Math.min(M.w, M.h) >= 300, `${at}: ${M.w} x ${M.h}`); assert.ok(M.houses.length <= LIMITS.houses && M.points.length >= 5 && M.points.length <= 15, at);
  assert.equal(new Set(M.points.map(p => p.name)).size, M.points.length, `${at}: two points with one name`); for (const [x, z, , , , kind] of M.houses) assert.ok(Math.abs(x % 2) === 1 && Math.abs(z % 2) === 1 && (kind === undefined || BUILDING_KEYS[kind]), `${at}: doors line up with the path grid`);
  for (const p of M.setpieces!) { const R = PIECE_R[p.kind], d = depth({ world: { map: M } } as Game, 0, p); assert.ok(d > 0.45, `${at}: ${p.kind} at depth ${d} is not on the Axis side`); for (const q of M.points) assert.ok(Math.hypot(q.x - p.x, q.z - p.z) >= 22, at); for (const [x, z, w, h] of [...M.houses, ...M.buildings]) assert.ok(Math.max(Math.abs(x - p.x) - w / 2, Math.abs(z - p.z) - h / 2) > R, `${at}: something stands in the ${p.kind}`); }
}
for (const from of [1, 14, 27, 40]) test(`seeds ${from} to ${Math.min(50, from + 12)} give good maps`, () => { for (let s = from; s <= Math.min(50, from + 12); s++) check(s); });
test('every option gives good maps too, alone and in the tightest mixtures', () => {
  let s = 1; for (const k of OPTION_KEYS) for (const v of Object.keys(MAP_OPTIONS[k].values)) if (v !== 'random') { check(s += 7, { ...ANY_MAP, [k]: v }); check(s += 7, { ...ANY_MAP, [k]: v }); }
  for (const o of [{ size: 'small', points: 'dense', stars: 'five', water: 'streams', homes: 'town' }, { size: 'small', water: 'lakes', relief: 'steep', homes: 'villages', points: 'dense' }, { size: 'large', points: 'sparse', stars: 'one', water: 'dry', homes: 'farms' }] as Partial<MapOptions>[]) for (let i = 0; i < 4; i++) check(s += 7, { ...ANY_MAP, ...o });
});
test('the options do what they say', () => {
  for (const [stop, n] of [['one', 1], ['three', 3], ['five', 5]] as const) for (const M of many(6, { ...ANY_MAP, stars: stop })) assert.equal(stars(M), n);
  for (const M of many(8, { ...ANY_MAP, size: 'small' })) assert.ok(Math.max(M.w, M.h) <= 332); for (const M of many(8, { ...ANY_MAP, size: 'large' })) assert.ok(Math.min(M.w, M.h) >= 392); for (const M of many(8, { ...ANY_MAP, water: 'dry' })) assert.equal(M.rivers, undefined); for (const M of many(8, { ...ANY_MAP, points: 'dense' })) assert.ok(M.points.length >= 11);
  const near = (M: MapDef) => Math.max(...M.points.map(p => M.houses.filter(h => Math.abs(h[0] - p.x) < 75 && Math.abs(h[1] - p.z) < 75).length)), towns = many(12, { ...ANY_MAP, homes: 'town' }).map(near), farms = many(12, { ...ANY_MAP, homes: 'farms' }).map(near); assert.ok(mean(towns) >= 28, `${mean(towns)} houses in a town`); assert.ok(mean(farms) < mean(towns) / 2);
  const top = (r: MapOptions['relief']) => mean(many(8, { ...ANY_MAP, relief: r }).map(M => Math.max(...M.hills!.map(h => h[4])))); assert.ok(top('flat') < 5 && top('steep') > 8);
  assert.deepEqual(readOptions({ size: 'large' }), { ...ANY_MAP, size: 'large' }); for (const bad of [null, 5, { size: 'huge' }, { size: 3 }, { homes: 'toString' }]) assert.equal(readOptions(bad), null);
});
test('left to the seed, maps differ: in size, water, points, stars and what they are built of', () => {
  const all = many(60), sizes = new Set(all.map(M => `${M.w} ${M.h}`)), rivers = new Set(all.map(M => M.rivers?.length ?? 0)); assert.ok(sizes.size > 40); assert.ok(rivers.size >= 4); for (const n of [1, 3, 5]) assert.ok(all.filter(M => stars(M) === n).length >= 6, `${n} stars`);
  const area = all.map(M => M.w * M.h), count = all.map(M => M.points.length), [a, c] = [mean(area), mean(count)], tie = mean(area.map((v, i) => (v - a) * (count[i] - c))) / Math.sqrt(mean(area.map(v => (v - a) ** 2)) * mean(count.map(v => (v - c) ** 2))); assert.ok(Math.abs(tie) < 0.35, `more points on bigger maps: ${tie.toFixed(2)}`); assert.ok(Math.min(...count) <= 6 && Math.max(...count) >= 13);
  for (const k of BUILDING_KEYS) assert.ok(all.some(M => M.houses.some(h => BUILDING_KEYS[h[5]] === k)), `no ${k} anywhere`); for (const M of many(12, { ...ANY_MAP, homes: 'town' })) assert.ok(new Set(M.houses.map(h => h[5])).size >= 4, 'a town of one kind of house');
});
test('the generator knows how many obstacles a house of each kind is made of', () => { const M = generate(1); for (const k of BUILDING_KEYS) for (const [w, d] of BUILDINGS[k].sizes) for (const h of [[1, 1, w, d, 4], [1, 1, d, w, 4]]) assert.equal(new World({ ...M, houses: [h] }).houses[0].walls.length, panels(w, d), `${k} ${w} x ${d}`); });
test('seeds go round at the end of the range', () => { const s = goodSeed(SEED_MAX); assert.ok(s === SEED_MAX || s < 20); });
test('AI against AI on a generated map plays to a finish', () => { const g = new Game(new World(generate(goodSeed(3))), { seed: 5, difficulty: 'normal', tickets: 150, sandbox: false }, []); while (g.over === null && g.t < 1800) { g.step(1 / 30); g.events = []; } assert.notEqual(g.over, null); assert.ok(g.points.some(p => p.own >= 0)); });
