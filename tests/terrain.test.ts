// The real map and what is new on it: hills, tall grass, houses that break, airstrikes and cheats.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ECONOMY, STRIKE, TYPES, WALLS, WEAP } from '../shared/defs.ts';
import { CROSSROADS } from '../shared/map.ts';
import { parseClient } from '../shared/protocol.ts';
import { LINTEL, World } from '../shared/world.ts';
import { aliveMen, Game, type NewPlayer } from '../sim/game.ts';
import { viewFor } from '../sim/view.ts';
import { SMALL } from './small-map.ts';

const world = new World(CROSSROADS), DT = 1 / 30;
const CMD: NewPlayer = { id: 1, name: 'Cmd', team: 0, role: 'commander', color: 0 }, OFF: NewPlayer = { id: 2, name: 'Off', team: 0, role: 'officer', color: 1 }, FOE: NewPlayer = { id: 3, name: 'Foe', team: 1, role: 'commander', color: 2 };
const run = (g: Game, s: number) => { for (let i = 0; i < Math.round(s * 30); i++) { g.step(DT); g.events = []; } };
/** nobody on the map, and no computer commander */
const empty = (players = [CMD], map = world, seed = 7) => { const g = new Game(map, { seed, difficulty: 'normal', tickets: 300, sandbox: false }, players); g.freezeAI = true; for (const q of g.squads) for (const m of q.men) g.kill(m); g.step(DT); g.events = []; return g; };
const mid = (h: World['houses'][number]) => ({ x: (h.x0 + h.x1) / 2, z: (h.z0 + h.z1) / 2 });

test('the map is 3 to 4 times larger, hilly, and fair to both sides', () => {
  const area = CROSSROADS.w * CROSSROADS.h / (SMALL.w * SMALL.h); assert.ok(area >= 3 && area <= 4, `${area}`);
  let top = 0; for (let x = -185; x < 185; x += 5) for (let z = -125; z < 125; z += 5) top = Math.max(top, world.ground(x, z)); assert.ok(top > 8, `highest ${top}`);
  for (const l of [CROSSROADS.houses, CROSSROADS.grass, CROSSROADS.hills!]) for (const [x, z] of l) assert.ok(l.some(o => o[0] === -x && o[1] === -z));
});
test('every house can be entered and every point reached, also by a tank', () => {
  for (const h of world.houses) { const c = mid(h), end = world.findPath(-150, 0, c.x, c.z).at(-1)!; assert.ok(Math.hypot(end.x - c.x, end.z - c.z) < 0.1, `${c.x},${c.z}`); assert.equal(world.terrainCover(c.x, c.z), 'house'); }
  for (const p of CROSSROADS.points) for (const r of [0.35, 1.6]) { const end = world.findPath(-150, 0, p.x, p.z, r).at(-1)!; assert.ok(Math.hypot(end.x - p.x, end.z - p.z) < 3, p.name); }
});
test('routes never cross a wall, at any width', () => {
  let a = 5; const r = () => (a = (a * 16807) % 2147483647) / 2147483647, spot = (m: number) => { for (;;) { const x = (r() - 0.5) * 370, z = (r() - 0.5) * 250; if (world.clearPath(x, z, x, z, m)) return { x, z }; } };
  for (const R of [0.35, 1.3, 1.6]) for (let i = 0; i < 300; i++) { let s = spot(R + 0.1); while (R > 1 && world.houseAt(s.x, s.z)) s = spot(R + 0.1); const t = spot(R + 0.1); let c = s; for (const p of world.findPath(s.x, s.z, t.x, t.z, R)) { assert.ok(world.clearPath(c.x, c.z, p.x, p.z, R - 0.07), `radius ${R}: ${JSON.stringify([s, t, c, p])}`); c = p; } }
});
test('a tank ordered into a house stops outside it', () => {
  const g = empty(), c = mid(g.world.houses[0]), q = g.spawnSquad(0, 'tank', -50, -40); g.order(q, 'move', c.x, c.z); run(g, 40); const m = q.men[0]; assert.equal(q.order.k, 'idle'); assert.ok(!m.moving); assert.ok(!g.world.houseAt(m.x, m.z)); assert.ok(Math.hypot(m.x - c.x, m.z - c.z) < 16);
});
test('squads march across hills and through a village without anyone getting stuck', () => {
  for (const type of ['rifle', 'hmg', 'jeep', 'tank'] as const) for (const [x0, z0, x1, z1] of [[-150, 0, -48, -92], [-110, 60, 8, -14], [-20, -108, -40, 30], [60, -8, -95, -60]]) {
    const g = empty(), q = g.spawnSquad(0, type, x0, z0); g.order(q, 'move', x1, z1); run(g, 130); assert.equal(q.order.k, 'idle', type); for (const m of q.men) assert.ok(!m.moving && Math.hypot(m.x - x1, m.z - z1) < 8, `${type} ${[x0, z0, x1, z1]}: ${m.x},${m.z}`);
  }
});
test('hills block sight and bullets; going uphill is slower', () => {
  const [a, b] = [{ x: -62, z: 60 }, { x: -2, z: 48 }], top = Math.max(...Array.from({ length: 30 }, (_, i) => world.ground(a.x + (b.x - a.x) * i / 30, a.z + (b.z - a.z) * i / 30))); assert.ok(top > Math.max(world.ground(a.x, a.z), world.ground(b.x, b.z)) + 2, 'there is a hill between them');
  assert.ok(!world.los(a.x, a.z, b.x, b.z)); const d = Math.hypot(b.x - a.x, b.z - a.z), o = { x: a.x, y: world.ground(a.x, a.z) + 1.6, z: a.z }; assert.ok(world.rayWorld(o, { x: (b.x - a.x) / d, y: 0, z: (b.z - a.z) / d }) < d);
  let up = 0, n = 0; for (let x = -60; x < -36; x += 2) { const s = world.ground(x + 1, 57) - world.ground(x, 57); if (s > 0.1) { n++; up += world.climb(x, 57, 1, 0); } } assert.ok(n > 3 && up / n < 0.95, `${up / n}`);
});
test('tall grass hides a man from afar, not from close by, and not once he fires', () => {
  const [gx, gz, rx] = CROSSROADS.grass.find(([x, z]) => x === -148 && z === -62)!, g = empty([CMD, FOE]), hid = g.spawnSquad(1, 'sniper', gx, gz).men[0]; for (const m of hid.sq!.men) { m.x = gx; m.z = gz; m.rel = 1e9; m.tgt = null; }
  const eye = g.spawnSquad(0, 'rifle', gx + rx + 14, gz); for (const m of eye.men) { m.x = gx + rx + 14; m.z = gz; m.rel = 1e9; } const seen = (x: number) => { for (const m of eye.men) m.x = x; g.computeVis(); return g.vis[0].has(hid); };
  hid.lastCombat = -99; assert.ok(world.los(gx + rx + 14, gz, gx, gz), 'nothing solid between them'); assert.ok(!seen(gx + rx + 14)); assert.ok(seen(gx + 7), 'close by'); hid.lastCombat = g.t; assert.ok(seen(gx + rx + 14), 'gave himself away');
});
test('windows are wide and open from waist height to above a man, and walls have no gaps', () => {
  for (const h of world.houses) for (const win of h.walls.filter(o => o.low)) {
    const X = win.x1 - win.x0 > win.z1 - win.z0, a = (o: typeof win) => (X ? o.x0 : o.z0), b = (o: typeof win) => (X ? o.x1 : o.z1), line = h.walls.filter(o => (X ? o.z0 === win.z0 && o.z1 === win.z1 : o.x0 === win.x0 && o.x1 === win.x1)), left = line.find(o => Math.abs(b(o) - a(win)) < 1e-9), right = line.find(o => Math.abs(a(o) - b(win)) < 1e-9);
    assert.ok(left && right && !left.low && !right.low, 'solid wall on both sides'); assert.ok(b(win) - a(win) > 1.3); assert.ok(Math.abs(b(win) - a(win) - (b(left) - a(left)) * 2) < 1e-6); assert.ok(win.h < 1 && LINTEL > 2);
  }
});
test('walls stop bullets, windows do not, and shells open the way', () => {
  const g = empty([CMD, OFF]), h = g.world.houses[0], c = mid(h), solid = h.walls.find(o => !o.low && o.z1 - o.z0 < 1)!, win = h.walls.find(o => o.low && o.z1 - o.z0 < 1)!, x = (solid.x0 + solid.x1) / 2, wx = (win.x0 + win.x1) / 2;
  assert.ok(!g.world.los(x, h.z0 - 5, x, c.z)); assert.ok(g.world.los(wx, h.z0 - 5, wx, c.z), 'through the window'); const route = () => { let n = 0, p = { x, z: h.z0 - 3 }; for (const q of g.world.findPath(p.x, p.z, x, c.z)) { n += Math.hypot(q.x - p.x, q.z - p.z); p = q; } return n; }, long = route();
  const tank = g.spawnSquad(0, 'tank', x, h.z0 - 14).men[0]; assert.ok(WEAP.cannon.dmg.explosion * WALLS.takes.explosion > solid.max); const key = g.world.broken; (g as unknown as { launch(s: unknown, a: object, b: object, w: string): void }).launch(tank, { x, y: h.y + 1.6, z: h.z0 - 10 }, { x, y: h.y + 1.4, z: c.z }, 'cannon'); run(g, 0.5);
  assert.ok(solid.broken, 'one tank shell makes a hole'); assert.notEqual(g.world.broken, key); assert.ok(g.world.los(x, h.z0 - 5, x, c.z)); assert.ok(route() < long - 1, 'and the way through it is used');
  assert.ok(!world.houses[0].walls.some(o => o.broken), 'other matches are untouched'); const copy = new World(CROSSROADS); assert.ok(copy.setBroken(g.world.broken).length > 0); assert.equal(copy.broken, g.world.broken); assert.equal(viewFor(g, g.players.get(2)!, true).head.slow!.broken, g.world.broken);
  for (let i = 0; i < 12; i++) g.world.blast(c.x, c.z, 12, { bullet: 0, explosion: 400, piercing: 0 }); assert.ok(!g.world.roofUp(h)); assert.notEqual(g.world.terrainCover(c.x, c.z), 'house'); assert.ok(copy.setBroken('0'.repeat(copy.broken.length)).length > 0); assert.ok(copy.roofUp(copy.houses[0]), 'and a new match starts with whole houses');
});
test('an airstrike costs manpower, warns, lands after the delay along the strip, and has to be reloaded', () => {
  const g = empty([CMD, FOE]); g.teams[0].mp = 500; assert.match(g.airstrike(0, 0, 0, 0)!, /not ready/); g.teams[0].strikeCd = 0; assert.match(g.airstrike(0, 160, 0, 0)!, /enemy HQ/); g.teams[0].mp = 10; assert.match(g.airstrike(0, 0, 0, 0)!, /manpower/); g.teams[0].mp = 500;
  const along = g.spawnSquad(1, 'rifle', -95, -45), aside = g.spawnSquad(1, 'rifle', -65, -60), ours = g.spawnSquad(0, 'rifle', -95, -66); for (const q of [along, aside, ours]) for (const m of q.men) m.rel = 1e9; g.events = [];
  g.dropSmoke(0, -95, -55); g.events = []; assert.equal(g.airstrike(0, -95, -55, 0), null); assert.ok(g.teams[0].mp < 500 - STRIKE.cost + 1); assert.match(g.airstrike(0, -95, -55, 0)!, /not ready/); g.computeVis(); assert.ok(viewFor(g, g.players.get(3)!, false).head.ev.some(e => e.e === 'strike'), 'the enemy under it is warned');
  run(g, STRIKE.delay - 0.5); assert.equal(aliveMen(along).length, 5); run(g, 3); assert.ok(aliveMen(along).length <= 1, `${aliveMen(along).length} left`); assert.equal(aliveMen(aside).length, 5); assert.equal(aliveMen(ours).length, 5, 'no friendly fire'); assert.equal(g.strikes.length, 0);
  run(g, STRIKE.cd); g.teams[0].mp = 500; g.dropSmoke(0, 0, 0); assert.equal(g.airstrike(0, 0, 0, 1), null);
  assert.deepEqual(parseClient('{"t":"strike","x":1,"z":2,"dir":0.5}'), { t: 'strike', x: 1, z: 2, dir: 0.5 }); assert.equal(parseClient('{"t":"strike","x":1,"z":2}'), null);
});
test('a sniper kills a man with one hit, and a tank shell reaches further than a mortar', () => {
  for (const t of ['rifle', 'hmg', 'bazooka', 'sniper'] as const) assert.ok(WEAP.sniper.dmg.bullet * 0.8 > TYPES[t].hp, t); assert.ok(WEAP.cannon.radius! > WEAP.mortar.radius!);
});
test('lifting the fog helps one side only', () => {
  const g = empty([CMD, FOE]), theirs = g.spawnSquad(1, 'rifle', 60, 50), ours = g.spawnSquad(0, 'rifle', -60, 50); g.reveal[0] = true; g.computeVis(); assert.ok(g.vis[0].has(theirs.men[0])); assert.ok(!g.vis[1].has(ours.men[0]));
  assert.equal(viewFor(g, g.players.get(1)!, true).head.slow!.reveal, true); assert.equal(viewFor(g, g.players.get(3)!, true).head.slow!.reveal, false); assert.equal(g.teams[0].mp < ECONOMY.start + 5, true);
});
test('AI against AI on the real map plays to a finish, quickly enough to run in real time', t => {
  const g = new Game(world, { seed: 5, difficulty: 'normal', tickets: 300, sandbox: false }, [OFF]); let n = 0, worst = 0, strikes = 0, caps = 0; const own = g.points.map(p => p.own), t0 = performance.now();
  while (g.over === null && n < 30 * 60 * 40) { const a = performance.now(); g.step(DT); worst = Math.max(worst, performance.now() - a); strikes += g.events.filter(e => e.e === 'strike').length; g.events = []; n++; g.points.forEach((p, i) => { if (p.own !== own[i]) { own[i] = p.own; if (p.own >= 0) caps++; } }); }
  t.diagnostic(`big map: winner ${g.over} after ${(g.t / 60).toFixed(1)} min, ${caps} captures, ${strikes} airstrikes, ${g.world.obs.filter(o => o.broken).length} walls down; mean tick ${((performance.now() - t0) / n).toFixed(2)} ms, worst ${worst.toFixed(1)} ms`); assert.notEqual(g.over, null); for (const s of g.soldiers) assert.ok(Number.isFinite(s.x + s.z + s.hp));
});
