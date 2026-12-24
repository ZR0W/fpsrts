// Slopes, roads, tall grass and sand: how fast men, squads and vehicles go on them, and which way they choose to go.
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { BERTAS_LOG } from '../shared/bertas-log.ts';
import { BTN, newCtl, stepControl } from '../shared/control.ts';
import { GROUND, PLAYER, SQUAD, TYPES, type SquadType, type WeaponKey } from '../shared/defs.ts';
import { CROSSROADS, type MapDef } from '../shared/map.ts';
import { generate, goodSeed } from '../shared/mapgen.ts';
import { applyTuning } from '../shared/tuning.ts';
import { World } from '../shared/world.ts';
import { Game, type NewPlayer, type Squad } from '../sim/game.ts';
import { SMALL } from './small-map.ts';

afterEach(() => applyTuning({}));
const DT = 1 / 30, OFF: NewPlayer = { id: 1, name: 'Off', team: 0, role: 'officer', color: 1 };
const BARE: MapDef = { ...SMALL, buildings: [], grass: [], hedges: [], roads: [], wire: [], fires: [], craters: [], towers: [] };
/** flat country: a road to the east at z = -40, tall grass around z = 0, sand around z = 40, open ground in between */
const FLAT = new World({ ...BARE, roads: [[[-60, -40], [60, -40]]], grass: [[0, 0, 60, 10]], sand: [[0, 40, 60, 12]] });
/** one big hill: along z = 0 the west side goes up, the east side down */
const HILL = new World({ ...BARE, points: [{ x: -80, z: 60, name: 'A', vp: true }, { x: 80, z: -60, name: 'B' }], hills: [[0, 0, 62, 62, 13]] });
const game = (w: World, players: NewPlayer[] = []) => { const g = new Game(w, { seed: 7, difficulty: 'normal', tickets: 300, sandbox: false }, players); g.freezeAI = true; for (const s of [...g.soldiers]) if (s.sq) g.kill(s); g.step(DT); g.events = []; return g; };
const FLOORS = { road: -40, grass: 0, sand: 40, open: 20 } as const;
/** metres a second of a squad marching east along z, after it has got going; and how far its men get from its middle. `men`: measure the men, not the middle */
function march(w: World, type: SquadType, x: number, z: number, secs = 5, order: 'move' | 'retreat' = 'move') {
  const g = game(w), q = g.spawnSquad(0, type, x, z); q.face = Math.PI / 2; q.path = [{ x: x + 60, z }]; q.order = { k: order } as Squad['order']; let far = 0;
  const go = (s: number) => { for (let i = 0; i < Math.round(s / DT); i++) { g.step(DT); g.events = []; for (const m of q.men) far = Math.max(far, Math.hypot(m.x - q.cx, m.z - q.cz)); } };
  go(1.5); const a = q.px, c = q.cx; go(secs); return { men: (q.px - a) / secs, middle: (q.cx - c) / secs, far };
}
/** metres a second of a player going east */
function stroll(w: World, x: number, z: number, wpn: WeaponKey = 'revolver', secs = 2, warm = 0) {
  const c = newCtl(x, z, Math.PI / 2, wpn), kit: WeaponKey[] = [wpn]; if (wpn !== 'revolver') c.drive = true; const b = BTN.FWD | (c.drive ? BTN.DRIVE : 0), y = c.drive && wpn === 'jeepmg' ? 0 : Math.PI / 2; let s = 1;
  for (let i = 0; i < warm * 60; i++) stepControl(c, { s: s++, b, y, p: 0 }, w, { supp: false, kit }); c.x = x; const from = c.x; for (let i = 0; i < secs * 60; i++) stepControl(c, { s: s++, b, y, p: 0 }, w, { supp: false, kit }); return (c.x - from) / secs;
}
const near = (a: number, b: number, off: number, what: string) => assert.ok(Math.abs(a - b) <= off, `${what}: ${a.toFixed(3)}, expected ${b.toFixed(3)}`);

test('every squad is much slower up a hill, and faster down it', () => {
  for (const type of ['rifle', 'hmg', 'mortar', 'jeep', 'tank'] as const) {
    const flat = march(FLAT, type, -40, 20, 4), up = march(HILL, type, -48, 0, 4), down = march(HILL, type, 15, 0, 4); near(flat.men, TYPES[type].speed, 0.1, `${type} on the flat`);
    assert.ok(up.men < flat.men * 0.75, `${type} up: ${up.men}`); assert.ok(down.men > flat.men * 1.1, `${type} down: ${down.men}`); assert.ok(up.far < 9 && down.far < 9, `${type} stays together: ${up.far}, ${down.far}`);
  }
});
test('so is a player, on foot and driving', () => {
  for (const wpn of ['revolver', 'jeepmg', 'cannon'] as const) { const warm = wpn === 'revolver' ? 0 : 3, secs = wpn === 'jeepmg' ? 1.5 : 3, flat = stroll(FLAT, -40, 20, wpn, secs, warm), up = stroll(HILL, -45, 0, wpn, secs, warm), down = stroll(HILL, 20, 0, wpn, secs, warm); assert.ok(up < flat * 0.75, `${wpn} up: ${up} against ${flat}`); assert.ok(down > flat * 1.1, `${wpn} down: ${down} against ${flat}`); }
});
test('men who follow a player feel the hill too', () => {
  const pace = (w: World, x: number, z: number) => { // the leader is far ahead: they run after him
    const g = game(w, [OFF]), p = g.players.get(1)!, q = g.spawnSquad(0, 'rifle', x, z); p.ent!.x = p.c.x = x; p.ent!.z = p.c.z = z; g.joinSquad(p); assert.equal(q.leader, p); p.ent!.x = p.c.x = x + 40;
    const men = q.men.filter(m => m.alive && !m.ctl); assert.ok(men.length >= 4); for (let i = 0; i < 15; i++) g.step(DT); const a = men.map(m => m.x); for (let i = 0; i < 60; i++) { g.step(DT); g.events = []; } return men.reduce((n, m, i) => n + (m.x - a[i]) / 2, 0) / men.length;
  };
  const flat = pace(FLAT, -40, 20), up = pace(HILL, -48, 0), down = pace(HILL, 10, 0); assert.ok(up < flat * 0.75, `up ${up}, flat ${flat}`); assert.ok(down > flat * 1.08, `down ${down}, flat ${flat}`); const grass = pace(FLAT, -40, 0); near(grass / flat, GROUND.men.grass, 0.06, 'in tall grass');
});
test('roads are quick, tall grass and sand are slow, and more so for vehicles', () => {
  for (const [name, z] of Object.entries(FLOORS)) {
    const men = name === 'open' ? 1 : GROUND.men[name as 'road'], car = name === 'open' ? 1 : GROUND.vehicle[name as 'road'];
    for (const type of ['rifle', 'hmg', 'jeep', 'tank'] as const) { const m = march(FLAT, type, -50, z, type === 'tank' ? 8 : 4); /* a slow tank: longer, so that how it sets off counts for less */ near(m.men / TYPES[type].speed, TYPES[type].vehicle ? car : men, 0.05, `${type} on ${name}`); near(m.men, m.middle, 0.1, `${type} on ${name}: the men keep up`); }
    near(march(FLAT, 'rifle', -50, z, 4, 'retreat').men / TYPES.rifle.speed / SQUAD.retreat, men, 0.05, `retreating on ${name}`);
    near(stroll(FLAT, -40, z) / PLAYER.speed, men, 0.01, `a player on ${name}`); near(stroll(FLAT, -40, z, 'jeepmg', 2, 4) / TYPES.jeep.drive!.max, car, 0.02, `driving a jeep on ${name}`); near(stroll(FLAT, -40, z, 'cannon', 2, 4) / TYPES.tank.drive!.max, car, 0.02, `driving a tank on ${name}`);
  }
});
test('the ground is what is painted: roads 4 m wide, tall grass over roads, roads over sand', () => {
  const w = new World({ ...BARE, roads: [[[-60, 0], [60, 0]]], grass: [[-30, 0, 10, 10]], sand: [[30, 0, 10, 10]] });
  for (const [x, z, what] of [[0, 1.9, 'road'], [0, -1.9, 'road'], [0, 2.1, null], [0, -2.1, null], [-30, 0, 'grass'], [30, 0, 'road'], [30, 3, 'sand'], [30, 11, null], [70, 0, null]] as const) assert.equal(w.floorAt(x, z), what, `${x}, ${z}`);
  const b = new World(BERTAS_LOG), wood = BERTAS_LOG.woods!.find(([x, z]) => b.floorAt(x, z) !== 'road')!; assert.equal(b.floorAt(wood[0], wood[1]), 'grass', 'woods count as tall grass'); for (const [a, c, d, e] of BERTAS_LOG.bridges!) assert.equal(b.floorAt((a + d) / 2, (c + e) / 2), 'road', 'so is a bridge');
});
test('water is as slow as ever, whatever is under it', () => {
  const M: MapDef = { ...HILL.map, hills: [[0, 60, 10, 10, 1]], rivers: [{ line: [[0, -70], [0, 70]], half: 8 }], fords: [[-10, 0, 10, 0, 6]], bridges: [], sand: [[0, 0, 14, 14]] }, a = new World(M), b = new World({ ...M, sand: [], roads: [[[-60, 0], [60, 0]]] });
  assert.ok(a.wading(0, 0)); for (const car of [false, true]) { assert.equal(a.climb(0, 0, 1, 0, car), b.climb(0, 0, 1, 0, car)); assert.ok(a.climb(0, 0, 0, 1, car) >= 0.35 && a.climb(0, 0, 0, 1, car) < 0.65); }
});
test('a squad with its outer men in sand beside a road neither stretches nor stops', () => {
  const w = new World({ ...BARE, roads: [[[-90, 0], [90, 0]]], sand: [[0, 0, 90, 30]] });
  for (const type of ['rifle', 'hmg', 'bazooka'] as const) {
    const g = game(w), q = g.spawnSquad(0, type, -60, 0); g.order(q, 'move', 40, 0); let far = 0, back = 0, slow = 0; const was = new Map(q.men.map(m => [m, m.x])); let cx = q.cx;
    for (let i = 0; i < 30 * 22; i++) { g.step(DT); g.events = []; for (const m of q.men) { far = Math.max(far, Math.hypot(m.x - q.cx, m.z - q.cz)); if (i > 60 && m.x < was.get(m)! - 0.02) back++; was.set(m, m.x); } if (i > 60 && q.cx - cx < TYPES[type].speed * GROUND.men.sand * DT * 0.9) slow++; cx = q.cx; }
    assert.ok(far < 9, `${type}: ${far} m apart`); assert.equal(back, 0, `${type}: nobody jumps back`); assert.equal(slow, 0, `${type}: it never waits`); assert.ok(q.cx > 0, `${type}: got to ${q.cx}`);
  }
});

/** seconds that a route takes, at 1 m/s on open ground */
const time = (w: World, from: { x: number; z: number }, path: { x: number; z: number }[], car = false) => { let c = from, t = 0; for (const p of path) { const l = Math.hypot(p.x - c.x, p.z - c.z), n = Math.ceil(l * 2); for (let i = 0; i < n; i++) t += l / n / w.climb(c.x + (p.x - c.x) * (i + 0.5) / n, c.z + (p.z - c.z) * (i + 0.5) / n, (p.x - c.x) / l, (p.z - c.z) / l, car); c = p; } return t; };
const share = (w: World, from: { x: number; z: number }, path: { x: number; z: number }[], what: string) => { let c = from, n = 0, all = 0; for (const p of path) { const l = Math.hypot(p.x - c.x, p.z - c.z); for (let s = 0; s < l; s += 0.5) { all++; if (w.floorAt(c.x + (p.x - c.x) * s / l, c.z + (p.z - c.z) * s / l) === what) n++; } c = p; } return n / all; };
test('a route takes a road when that is quicker, and only then', () => {
  const w = new World({ ...BARE, roads: [[[-90, 0], [90, 0]]] }), go = (z: number, r: number, x = 60) => { const s = { x: -x, z }; return share(w, s, w.findPath(-x, z, x, z, r), 'road'); };
  assert.ok(go(9, 0.35) > 0.7, 'men, 9 m from it'); assert.ok(go(14, 1.6) > 0.7, 'a tank, 14 m from it'); for (const r of [0.35, 1.6]) assert.deepEqual(w.findPath(-60, 60, 60, 60, r), [{ x: 60, z: 60 }], 'too far away'); assert.deepEqual(w.findPath(-6, 9, 6, 9), [{ x: 6, z: 9 }], 'too short a way');
  applyTuning({ 'ground.men.road': 1 }); assert.equal(go(9, 0.35), 0, 'no quicker, no reason to go'); assert.ok(go(14, 1.6) > 0.7, 'men and vehicles have their own numbers'); applyTuning({ 'ground.men.road': 2 }); assert.ok(go(20, 0.35) > 0.5, 'changed during the match');
});
test('routes go round deep sand, tall grass and steep hills when that is quicker', () => {
  const sand = new World({ ...BARE, sand: [[0, 0, 12, 12]] }), s = { x: -40, z: 0 }; for (const r of [0.35, 1.6]) { const p = sand.findPath(-40, 0, 40, 0, r); assert.ok(share(sand, s, p, 'sand') < 0.15 && time(sand, s, p, r > 1) < time(sand, s, [{ x: 40, z: 0 }], r > 1) * 0.95, `sand, radius ${r}`); }
  const knoll = new World({ ...HILL.map, hills: [[0, 0, 32, 32, 13]] }), a = { x: -45, z: 0 }, path = knoll.findPath(-45, 0, 55, 0); assert.ok(time(knoll, a, path) < time(knoll, a, [{ x: 55, z: 0 }]) * 0.9, 'round the hill'); applyTuning({ 'slope.up': 0, 'slope.down': 0 }); assert.deepEqual(knoll.findPath(-45, 0, 55, 0), [{ x: 55, z: 0 }], 'no slopes, straight over');
});
test('on every kind of map, routes can be walked and are never much slower than the straight way', () => {
  let a = 5; const r = () => (a = (a * 16807) % 2147483647) / 2147483647; for (const M of [CROSSROADS, BERTAS_LOG, generate(goodSeed(5))]) { const w = new World(M); let old = 0, now = 0;
    for (const R of [0.35, 1.3, 1.6]) for (let i = 0; i < 60; i++) {
      const spot = () => { for (;;) { const x = (r() - 0.5) * (M.w - 10), z = (r() - 0.5) * (M.h - 10); if (w.clearPath(x, z, x, z, R + 0.1) && !(R > 1 && w.houseAt(x, z))) return { x, z }; } }, s = spot(), t = spot(); let c = s; const path = w.findPath(s.x, s.z, t.x, t.z, R);
      for (const p of path) { assert.ok(w.clearPath(c.x, c.z, p.x, p.z, R - 0.07), `${M.name}, radius ${R}: ${JSON.stringify([s, t, c, p])}`); c = p; }
      if (w.clearPath(s.x, s.z, t.x, t.z, R < 1 ? 0.8 : R + 0.05)) { old += time(w, s, [t], R > 1); now += time(w, s, path, R > 1); }
    } assert.ok(now < old, `${M.name}: ${now} s, straight ${old} s`); }
});
test('server and pages work out the same movement on every ground, also after the host changes it', () => {
  for (const M of [CROSSROADS, BERTAS_LOG]) for (const wpn of ['revolver', 'jeepmg', 'cannon'] as const) {
    const A = new World(M), B = new World(M), at = [...M.grass, ...M.sand ?? [], ...M.roads.map(l => l[1])], a = newCtl(at[0][0], at[0][1], 0.3, wpn), b = newCtl(at[0][0], at[0][1], 0.3, wpn), floors = new Set<string | null>(); if (wpn !== 'revolver') a.drive = b.drive = true; let n = 9; const r = () => (n = (n * 16807) % 2147483647) / 2147483647; let keys: number = BTN.FWD, y = 0.3;
    for (let i = 0; i < 6000; i++) { if (i === 3000) applyTuning({ 'ground.men.grass': 0.4, 'ground.vehicle.road': 1.8, 'slope.up': 3 }); if (i % 180 === 0) { const [x, z] = at[Math.floor(r() * at.length)]; a.x = b.x = x; a.z = b.z = z; } if (i % 90 === 0) { keys = BTN.FWD | (r() < 0.4 ? BTN.LEFT : 0) | (r() < 0.3 ? BTN.SPRINT : 0) | (a.drive ? BTN.DRIVE : 0); y = r() * 6 - 3; } const cmd = { s: i, b: keys, y, p: 0 }; for (const [c, w] of [[a, A], [b, B]] as const) stepControl(c, cmd, w, { supp: false, kit: [wpn] }); floors.add(A.floorAt(a.x, a.z)); }
    assert.deepEqual(a, b); assert.ok(floors.size > 2, `${[...floors]}`); applyTuning({});
  }
});
test('the host can change slopes and ground during a match', () => {
  const g = game(FLAT), q = g.spawnSquad(0, 'rifle', -50, 40); g.order(q, 'move', 50, 40); q.path = [{ x: 50, z: 40 }]; const secs = (s: number) => { const x = q.cx; for (let i = 0; i < s * 30; i++) { g.step(DT); g.events = []; } return (q.cx - x) / s; };
  secs(1); near(secs(3), TYPES.rifle.speed * GROUND.men.sand, 0.1, 'before'); applyTuning({ 'ground.men.sand': 1.5 }); g.retuned(); secs(1); near(secs(3), TYPES.rifle.speed * 1.5, 0.15, 'after');
  const x = -40, was = HILL.climb(x, 0, 1, 0); assert.ok(was < 0.8); applyTuning({ 'slope.up': 0 }); assert.equal(HILL.climb(x, 0, 1, 0), 1); applyTuning({ 'slope.up': 10, 'slope.least': 0.5 }); assert.equal(HILL.climb(x, 0, 1, 0), 0.5);
});
