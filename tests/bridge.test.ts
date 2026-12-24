// Bridges, of hand-made and generated maps alike: what brings them down, and what happens then.
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { BERTAS_LOG } from '../shared/bertas-log.ts';
import { BTN } from '../shared/control.ts';
import { BRIDGE, hurt, SATCHEL, total, TYPES, WEAP, type Damage, type SquadType } from '../shared/defs.ts';
import type { MapDef } from '../shared/map.ts';
import { generate, goodSeed } from '../shared/mapgen.ts';
import { applyTuning } from '../shared/tuning.ts';
import { TWO_BRIDGES } from '../shared/two-bridges.ts';
import { World, type Bridge } from '../shared/world.ts';
import { Game, type Soldier } from '../sim/game.ts';
import { viewFor } from '../sim/view.ts';
import { ASIDE, SMALL } from './small-map.ts';

afterEach(() => applyTuning({}));
/** a river from north to south, a bridge over it at z = 0 and one on the slant further south */
const RIVER: MapDef = { ...SMALL, points: ASIDE, buildings: [], grass: [], hedges: [], roads: [], hills: [[0, 60, 10, 10, 1]], rivers: [{ line: [[0, -70], [0, 70]], half: 8 }], bridges: [[-13, 0, 13, 0, 4], [-13, 34, 13, 46, 4]] };
let river = generate(goodSeed(1)); for (let s = 2; !river.bridges?.length; s++) river = generate(goodSeed(s));
const MAPS: [string, MapDef][] = [['small', RIVER], ["Berta's Log", BERTAS_LOG], ['Two Bridges', TWO_BRIDGES], ['generated', river]];
const field = (map = RIVER) => {
  const g = new Game(new World(map), { seed: 3, difficulty: 'normal', tickets: 500, sandbox: false }, [{ id: 1, name: 'A', team: 0, role: 'officer', color: 1 }, { id: 2, name: 'B', team: 1, role: 'commander', color: 2 }]);
  g.freezeAI = true; for (const s of [...g.soldiers]) if (s.sq && !s.sq.fixed) g.kill(s); g.events = []; return g;
};
type Inside = { explode(at: object, team: number | null, src: null, w: object): void; launch(s: Soldier, a: object, b: object, w: string): void };
const inside = (g: Game) => g as unknown as Inside, go = (g: Game, s: number) => { for (let i = 0; i < s * 30; i++) g.step(1 / 30); };
const mid = ({ at: [a, b, c, d] }: Bridge) => ({ x: (a + c) / 2, z: (b + d) / 2 }), RUIN: Damage = { bullet: 0, explosion: 1e5, piercing: 0 };
const fall = (g: Game, b: Bridge) => { const { x, z } = mid(b); inside(g).explode({ x, z }, null, null, { dmg: RUIN, radius: 0.1, reach: 0 }); assert.ok(b.ob.broken); };

test('nearly as tough as a tank, bullets do nothing, the rest does all it can, and one satchel charge is just enough', () => {
  assert.ok(BRIDGE.hp >= TYPES.tank.hp / 2 && BRIDGE.hp < TYPES.tank.hp); assert.deepEqual(BRIDGE.takes, { bullet: 0, explosion: 1, piercing: 1 });
  const { dmg } = WEAP.satchel; assert.ok(dmg.explosion > 0 && dmg.piercing > 0); assert.ok(hurt(dmg, BRIDGE.takes) > BRIDGE.hp); assert.ok(hurt(dmg, TYPES.tank.takes) > TYPES.tank.hp, 'and still destroys a tank');
  for (const w of ['mortar', 'grenade', 'bazooka', 'cannon'] as const) assert.ok(total(WEAP[w].dmg) < BRIDGE.hp, `${w}: never with one hit`);
});
test('an officer blows one up with his satchel charge', () => {
  const g = field(), p = g.players.get(1)!, [b, other] = g.world.bridges; let s = 1; const press = (n: number, k: number) => { for (let i = 0; i < k; i++) { p.cmds.push({ s: s++, b: n, y: 0, p: 0 }, { s: s++, b: n, y: 0, p: 0 }); g.step(1 / 30); } };
  const put = (x: number, z: number) => { Object.assign(p.ent!, { x, z }); Object.assign(p.c, { x, z }); }; put(2, 1); press(BTN.SLOT5, 1); press(BTN.FIRE, Math.ceil((SATCHEL.plant + 0.1) * 30)); assert.ok(p.c.laid); put(-30, 0); assert.ok(!b.ob.broken); press(BTN.SETUP, 1);
  assert.ok(b.ob.broken); assert.ok(!other.ob.broken); assert.equal(other.ob.hp, other.ob.max); for (const team of [0, 1]) assert.ok(g.events.some(e => e.e === 'msg' && e.team === team && /bridge.*destroyed/.test(e.text)));
});
test('rockets and tank shells count in full where they strike, bullets never', () => {
  for (const [w, n] of [['bazooka', 2], ['cannon', 3]] as const) for (const k of [0, 1]) {
    const g = field(), b = g.world.bridges[k], { x, z } = mid(b), src = g.spawnSquad(0, w === 'cannon' ? 'tank' : 'bazooka', -30, z).men[0]; src.cd = 1e9;
    for (let i = 1; i <= n; i++) { inside(g).launch(src, { x: x - 6, y: 3, z }, { x, y: 0.5, z }, w); go(g, 0.4); assert.ok(Math.abs(Math.max(0, b.ob.max - i * total(WEAP[w].dmg)) - Math.max(0, b.ob.hp)) < 1e-6, `${w} ${i}`); } assert.ok(b.ob.broken);
  }
  const { world: W } = field(), [b] = W.bridges, down = W.rayHit({ x: 0, y: 5, z: 0 }, { x: 0, y: -1, z: 0 }), side = W.rayHit({ x: 0, y: 0, z: 20 }, { x: 0, y: 0, z: -1 }); assert.equal(down.ob, b.ob); assert.equal(side.ob, b.ob); assert.ok(Math.abs(side.t - 16) < 0.1);
  for (let i = 0; i < 500; i++) assert.ok(!W.wear(b.ob, WEAP.sniper.dmg)); assert.equal(b.ob.hp, b.ob.max); assert.equal(W.rayHit({ x: 0, y: 5, z: 20 }, { x: 0, y: -1, z: 0 }).ob, null, 'the river is not a bridge');
});
test('a blast beside a slanting bridge is measured to the bridge, not to the box around it', () => {
  const W = new World(RIVER), b = W.bridges[1], { ob: o } = b; W.blast(o.x0 + 1, o.z1 - 1, 5, { bullet: 0, explosion: 100, piercing: 0 }); assert.equal(o.hp, o.max); W.blast(o.x0 + 1, o.z1 - 1, 12, { bullet: 0, explosion: 100, piercing: 0 }); assert.ok(o.hp < o.max);
});
for (const [name, map] of MAPS) test(`${name}: with its bridge gone the river is a river again`, () => {
  const W = new World(map), whole = new World(map); assert.ok(W.bridges.length);
  for (const b of W.bridges) {
    const { x, z } = mid(b), [a, c, d, e] = b.at; assert.ok(W.onBridge(x, z) && !W.wading(x, z) && W.clearPath(a, c, d, e, 1.6)); const dry = W.findPath(a, c, d, e, 1.6); assert.ok(Math.hypot(dry.at(-1)!.x - d, dry.at(-1)!.z - e) < 2);
    W.blast(x, z, 0.1, RUIN, null, true); assert.ok(b.ob.broken); assert.ok(!W.onBridge(x, z) && W.wading(x, z)); assert.equal(W.ground(x, z), W.land(x, z)); assert.notEqual(W.floorAt(x, z), 'road'); assert.ok(!W.clearPath(a, c, d, e, 1.6), 'closed to vehicles'); assert.ok(W.climb(x, z, 1, 0) < 0.65);
    const man = { x, z }; W.pushOut(man, 0.35); assert.deepEqual(man, { x, z }); const tank = { x: a, z: c }; for (let i = 0; i < 200; i++) { tank.x += b.ux * 0.2; tank.z += b.uz * 0.2; W.pushOut(tank, 1.6); } assert.ok(!W.wading(tank.x, tank.z) || map.fords?.length);
    const s = b.at[4] + 3; let q = { x: x + b.uz * s, z: z - b.ux * s }; for (let i = 0; i < 2 * s / 0.05; i++) { q.x -= b.uz * 0.05; q.z += b.ux * 0.05; W.pushOut(q, 0.35); } assert.ok(Math.hypot(q.x - (x - b.uz * s), q.z - (z + b.ux * s)) < 1.5, 'no rail in the way');
    const way = W.findPath(a, c, d, e).at(-1)!; assert.ok(Math.hypot(way.x - d, way.z - e) < 2, 'men still get across');
  }
  const page = new World(map); assert.equal(page.setBroken(W.broken).length, W.bridges.length); for (let i = 0; i < 300; i++) { const x = (i * 37) % (map.w - 4) - map.w / 2 + 2, z = (i * 53) % (map.h - 4) - map.h / 2 + 2, p = { x, z }, q = { x, z }; page.pushOut(p, 1.6); W.pushOut(q, 1.6); assert.deepEqual(p, q); assert.equal(page.ground(x, z), W.ground(x, z)); }
  page.setBroken('0'.repeat(page.broken.length)); for (const b of page.bridges) { const { x, z } = mid(b), [a, c, d, e] = b.at; assert.ok(page.onBridge(x, z)); assert.ok(page.clearPath(a, c, d, e, 1.6)); assert.deepEqual(page.findPath(a, c, d, e, 1.6), whole.findPath(a, c, d, e, 1.6), 'whole again for the next match'); }
});
test('vehicles on it fall with it, men end up in the water, and those near it are left alone', () => {
  const g = field(), [b] = g.world.bridges, one = (t: SquadType, x: number, z = 0) => { const s = g.spawnSquad(0, t, x, z).men[0]; Object.assign(s, { x, z }); return s; }, on = one('tank', 0), end = one('jeep', -12), away = one('jeep', -20), man = one('rifle', 1, 2);
  fall(g, b); assert.ok(!on.alive); assert.ok(end.alive && away.alive && man.alive); assert.ok(g.world.wading(man.x, man.z)); assert.equal(viewFor(g, g.players.get(1)!, true).head.slow!.broken, g.world.broken);
});
test('a tank on its way to the bridge turns to the other one, and stays on its bank once both are gone', () => {
  const g = field(), [a, b] = g.world.bridges, sq = g.spawnSquad(0, 'tank', -30, 0), m = sq.men[0]; g.order(sq, 'move', 30, 0); go(g, 1); assert.ok(g.world.crosses(a.ob, { x: sq.cx, z: sq.cz }, sq.path)); fall(g, a); assert.ok(!g.world.crosses(a.ob, { x: sq.cx, z: sq.cz }, sq.path)); assert.ok(g.world.crosses(b.ob, { x: sq.cx, z: sq.cz }, sq.path));
  go(g, 45); assert.ok(m.alive && m.x > 20, `at ${m.x}, ${m.z}`); fall(g, b); g.order(sq, 'move', -30, 0); go(g, 30); assert.ok(m.alive && m.x > 6 && !g.world.wading(m.x, m.z), `at ${m.x}, ${m.z}`);
});
test('the host can change its numbers during a match', () => { const g = field(), { ob } = g.world.bridges[0]; ob.hp /= 2; applyTuning({ 'bridge.hp': 400 }); g.retuned(); assert.deepEqual([ob.hp, ob.max], [200, 400]); });
