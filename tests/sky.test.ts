// The birds: every page sees the same flock, it stays above the hills, and a shot takes only what it goes through.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { makeSquawk } from '../client/audio.ts';
import { BIRDS, Flight, Sky } from '../client/gfx/sky.ts';
import { MAPS } from '../shared/maps.ts';
import { World } from '../shared/world.ts';

const world = new World(MAPS.crossroads);
/** a moment when the flock with this number is over the middle of the map */
const over = (f: Flight, no = 0) => { let best = 0, d = Infinity; for (let t = no * BIRDS.every; t < (no + 1) * BIRDS.every; t += 0.5) { f.seek(t); const b = f.birds()[0], m = b ? Math.hypot(b.x, b.z) : Infinity; if (m < d) { d = m; best = t; } } f.seek(best); return best; };

test('a flock comes only now and then, and two pages see the same one', () => {
  const a = new Flight(world), b = new Flight(world); let sky = 0, n = 0; for (let t = 0; t < BIRDS.every * 6; t += 0.5) { a.seek(t); n++; if (a.birds().length) sky++; } assert.ok(sky / n > 0.4 && sky / n < 0.8, `${sky / n}`);
  b.seek(over(a, 3)); assert.deepEqual(a.birds(), b.birds()); assert.ok(a.birds().length >= BIRDS.fewest && a.birds().length <= BIRDS.most);
});
test('a flock crosses the whole map within its turn, above every hill', () => {
  for (const map of Object.values(MAPS)) { const w = new World(map), f = new Flight(w); for (let no = 0; no < 12; no++) {
    over(f, no); const c = f.birds()[0]; assert.ok(Math.hypot(c.x, c.z) < 70, `${map.name} ${no}: comes near the middle`); f.seek((no + 1) * BIRDS.every - 0.01); assert.equal(f.birds().length, 0, 'gone before the next');
    for (let t = no * BIRDS.every; t < (no + 1) * BIRDS.every; t += 1) { f.seek(t); for (const b of f.birds()) if (Math.abs(b.x) < w.hx && Math.abs(b.z) < w.hz) assert.ok(b.y - w.ground(b.x, b.z) > 12, `${map.name} ${no}`); }
  } }
});
test('a shot takes the bird it goes through, once, and no other shot does', () => {
  const f = new Flight(world); const t = over(f), n = f.birds().length, p = f.birds()[0], o = { x: p.x + 20, y: 1.6, z: p.z }, past = { x: o.x + (p.x - o.x) * 3, y: o.y + (p.y - o.y) * 3, z: o.z + (p.z - o.z) * 3 }, half = { x: (o.x + p.x) / 2, y: (o.y + p.y) / 2, z: (o.z + p.z) / 2 };
  assert.equal(f.shoot(o, half).length, 0, 'a wall stopped it'); assert.equal(f.shoot(o, { ...past, y: 1.6 }).length, 0, 'fired along the ground'); assert.ok(f.shoot(o, past).some(b => b.i === p.i)); assert.ok(f.birds().length < n); assert.ok(!f.shoot(o, past).some(b => b.i === p.i));
  f.seek(t + 1); assert.ok(!f.birds().some(b => b.i === p.i), 'it stays gone'); f.seek(t + BIRDS.every); f.seek(t); assert.equal(f.birds().length, n, 'the next flock is whole');
});
test('every page loses the same bird, however late it hears of the shot', () => {
  const near = new Flight(world), late = new Flight(world), t = over(near), p = near.birds()[0], o = { x: p.x + 15, y: 1.6, z: p.z + 15 }, b = { x: o.x + (p.x - o.x) * 2, y: o.y + (p.y - o.y) * 2, z: o.z + (p.z - o.z) * 2 };
  late.seek(t + 0.4); const hit = near.shoot(o, b, t).map(q => q.i), then = late.shoot(o, b, t); assert.ok(hit.includes(p.i)); assert.deepEqual(then.map(q => q.i), hit); assert.ok(Math.hypot(then[0].x - p.x, then[0].z - p.z) > 1, 'it bursts where that page shows it');
});
test('feathers fly out, sink to the ground and are cleared away, and stand still while paused', () => {
  const s = new Sky(new THREE.Scene(), world), y0 = world.ground(0, 0) + 20; s.burst({ x: 0, y: y0, z: 0 }); assert.ok(s.feathers.length > 20);
  s.update(1, 0, null); assert.ok(s.feathers.every(f => f.y === y0)); for (let i = 0; i < 60; i++) s.update(1, 1 / 60, null); const far = Math.max(...s.feathers.map(f => Math.hypot(f.x, f.y - y0, f.z))); assert.ok(far > 1.5 && far < 8, `${far}`);
  for (let i = 0; i < 60 * 12; i++) { s.update(1, 1 / 60, null); for (const f of s.feathers) assert.ok(f.y >= world.surface(f.x, f.z) - 0.3); } assert.ok(s.feathers.some(f => f.y < world.surface(f.x, f.z) + 0.1), 'some have landed'); for (let i = 0; i < 60 * 12; i++) s.update(1, 1 / 60, null); assert.equal(s.feathers.length, 0);
  for (let i = 0; i < 40; i++) s.burst({ x: 0, y: y0, z: 0 }); assert.ok(s.feathers.length <= 480); s.update(1, 0.01, { x: 0, y: 2, z: 0 }); s.clear(); assert.equal(s.feathers.length, 0);
});
test('the squawk is loud, never clips and ends in silence', () => { const d = makeSquawk(48000); assert.ok(d.every(v => Number.isFinite(v) && Math.abs(v) <= 0.901)); assert.ok(Math.abs(d.at(-1)!) < 0.01); });
