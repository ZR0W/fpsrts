// What a bullet does depends on how the man it hits stands, lies or runs, and on his cover, whoever fired it. Whether the computer hits is up to the shooter.
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { COMBAT, COVER, CROUCH, HQ_GUN, PINNED, PLAYER, PRONE, RECEIVED, TYPES, WADE, WEAP, type SquadType, type Team } from '../shared/defs.ts';
import { BTN, eyeHeight } from '../shared/control.ts';
import type { MapDef } from '../shared/map.ts';
import { decodeSnapshot, encodeSnapshot } from '../shared/protocol.ts';
import { applyTuning, FIELDS } from '../shared/tuning.ts';
import { World } from '../shared/world.ts';
import { Game, type Soldier } from '../sim/game.ts';
import { lowBody, received } from '../sim/stance.ts';
import { viewFor } from '../sim/view.ts';
import { ASIDE, SMALL } from './small-map.ts';

afterEach(() => applyTuning({}));
const EMPTY: MapDef = { ...SMALL, points: ASIDE, buildings: [], grass: [], hedges: [], roads: [] }, DT = 1 / 30, R = RECEIVED;
const near = (a: number, b: number, why = '', by = 1e-6) => assert.ok(Math.abs(a - b) < by, `${why} ${a}, not ${b}`);
const field = (map: MapDef = EMPTY) => {
  const g = new Game(new World(map), { seed: 5, difficulty: 'normal', tickets: 500, sandbox: false }, [{ id: 1, name: 'A', team: 0, role: 'officer', color: 1 }, { id: 2, name: 'B', team: 1, role: 'officer', color: 2 }]);
  g.freezeAI = true; for (const s of [...g.soldiers]) if (s.sq) g.kill(s); g.events = []; for (const p of g.players.values()) { p.ent!.x = p.c.x = -60; p.ent!.z = p.c.z = -40; } return g;
};
const one = (g: Game, team: Team, type: SquadType, x: number, z = 0) => { const q = g.spawnSquad(team, type, x, z, 1), m = q.men[0]; m.x = x; m.z = z; m.w = type === 'rifle' ? 'rifle' : m.w; q.cx = q.px = x; q.cz = q.pz = z; m.hp = m.maxhp = 1e6; m.rel = 1e9; return m; };
const lost = (s: Soldier) => s.maxhp - s.hp;
/** the ways a target of the computer's can be, and the share that goes with each */
const WAYS: [string, number, (m: Soldier) => void][] = [
  ['standing still', R.still, () => {}], ['moving', R.moving, m => { m.moving = true; }], ['suppressed', R.prone, m => { m.sq!.supp = TYPES.rifle.nerve.suppressed + 0.5; }], ['pinned', R.prone, m => { m.sq!.supp = TYPES.rifle.nerve.pinned + 0.5; }],
  ['crawling', R.prone, m => { m.sq!.supp = TYPES.rifle.nerve.suppressed + 0.5; m.moving = true; }], ['retreating', R.retreat, m => { m.sq!.order.k = 'retreat'; m.moving = true; }], ['retreating under fire', R.retreat, m => { m.sq!.order.k = 'retreat'; m.sq!.supp = 4; }],
];
/** the kinds of cover, for a man at (0, 0) shot at from the west, and the share that goes with each */
const COVERS: [string, number, MapDef, (g: Game) => void][] = [
  ['in the open', 1, EMPTY, () => {}], ['low wall', R.wall, { ...EMPTY, buildings: [[-1.2, 0, 1.2, 20, 1.15]] }, () => {}], ['wood', R.wall, { ...EMPTY, woods: [[0, 0, 8, 8]] } as MapDef, () => {}],
  ['friendly jeep', R.wall, EMPTY, g => { one(g, 1, 'jeep', 2.5, 2.5); }], ['house', R.house, { ...EMPTY, houses: [[0, 0, 12, 10, 4]] }, () => {}], ['tall grass', R.grass, { ...EMPTY, grass: [[0, 0, 8, 8]] }, () => {}],
];

/** the computer's rifle at that man: what one hit does */
const byComputer = (g: Game, m: Soldier) => { const s = one(g, 0, 'rifle', -20), fire = (g as unknown as { aiFire(a: Soldier, b: Soldier): void }).aiFire.bind(g); for (let i = 0; i < 200 && !lost(m); i++) fire(s, m); s.x = -70; return lost(m); };
/** a player's rifle: his real line of fire, aimed at the middle of what shows of him */
const byPlayer = (g: Game, m: Soldier, x = -20, z = 0) => {
  const p = g.players.get(1)!, o = p.ent!; o.x = p.c.x = x; o.z = p.c.z = z; p.c.wpn = o.w = 'rifle'; p.c.ammo.rifle = 5; p.viewTime = g.t; const low = lowBody(g.world, m), y = low === 2 ? PRONE.height * 0.7 : low ? CROUCH.height * 0.8 : 1.45; // over a low wall
  g.rnd = () => 0; p.c.yaw = Math.atan2(m.x - x, m.z - z); p.c.pitch = Math.atan2(y - eyeHeight(p.c), Math.hypot(m.x - x, m.z - z)); (g as unknown as { playerFire(q: object): void }).playerFire(p); return lost(m);
};

test('every state, every kind of cover: a hit does the same whoever fired it', () => {
  applyTuning({ 'combat.vary': 0, 'weapons.rifle.fallFrom': 30 });
  for (const [cn, ck, map, more] of COVERS) for (const [n, k, set] of WAYS) {
    const make = () => { const g = field(map); more(g); g.step(DT); const z = cn === 'house' ? (sill => (sill.z0 + sill.z1) / 2)(g.world.houses[0].walls.find(o => o.low && o.x1 < -5)!) : 0 /* at a window */, m = one(g, 1, 'rifle', 0, z); set(m); return { g, m }; }, want = 40 * k * ck;
    { const { g, m } = make(); near(byComputer(g, m), want, `computer, ${n}, ${cn}:`); }
    { const { g, m } = make(), got = byPlayer(g, m, -20, m.z), hidden = lowBody(g.world, m) === 2 && (cn === 'low wall' || cn === 'house'); near(got, hidden ? 0 : want, `player, ${n}, ${cn}:`); } // a wall that is really in the way stops a player's bullet
  }
});
test('the numbers the owner gave: a man standing still, by cover', () => { near(R.still * R.wall, 0.3); near(R.still * R.house, 0.24); near(R.still * R.grass, 0.39); near(R.moving, 0.5); near(R.crouch, 0.45); near(R.prone, 0.3); near(R.retreat, 0.3); });
test('a suppressed man gets exactly what a player lying down gets, and nothing else', () => {
  const g = field(), a = one(g, 1, 'rifle', 0), p = g.players.get(2)!, b = p.ent!, from = { x: -20, z: 0 }; b.x = p.c.x = 5; b.z = p.c.z = 5; a.sq!.supp = 2; p.c.prone = true; p.c.lie = 1;
  assert.equal(lowBody(g.world, a), 2); assert.equal(lowBody(g.world, b), 2); near(received(g, a, from, 1.3), R.prone); near(received(g, b, from, 1.3), R.prone); p.c.moving = b.moving = true; near(received(g, b, from, 1.3), R.prone, 'crawling');
  p.c.prone = false; for (const lie of [0.99, 0.5, 0.01]) { p.c.lie = lie; near(received(g, b, from, 1.3), R.crouch, 'half-way he only counts as crouching'); } p.c.lie = 0; p.c.crouch = true; near(received(g, b, from, 1.3), R.crouch, 'crouching, moving'); p.c.crouch = false; near(received(g, b, from, 1.3), R.moving); b.moving = false; near(received(g, b, from, 1.3), R.still);
  applyTuning({ 'received.prone': 0.9 }); near(received(g, a, from, 1.3), 0.9, 'read afresh each time');
});
test('a low wall covers only from its far side, and not against somebody high above', () => {
  const map: MapDef = { ...EMPTY, buildings: [[-1.2, 0, 1.2, 20, 1.15]] }, g = field(map), m = one(g, 1, 'rifle', 0);
  near(received(g, m, { x: -20, z: 0 }, 1.3), R.still * R.wall, 'in front'); near(received(g, m, { x: 20, z: 0 }, 1.3), R.still, 'from behind'); near(received(g, m, { x: 0, z: 25 }, 1.3), R.still, 'from the flank'); near(received(g, m, { x: -5, z: 0 }, 9), R.still, 'from above');
  applyTuning({ 'weapons.rifle.fallFrom': 30 }); near(byPlayer(g, m, 20, 0), 40 * R.still, 'a flanking player');
});
test('explosions and anti-armor hits do not ask how he stands', () => {
  for (const [n, , set] of WAYS) {
    const g = field(), m = one(g, 1, 'rifle', 0); set(m); const k = n.startsWith('retreat') ? COMBAT.retreatDmg : 1;
    g.damage(m, { bullet: 0, explosion: 100, piercing: 0 }, null, { x: -5, z: 0 }); near(lost(m), 100 * k, n); m.hp = m.maxhp; g.damage(m, { bullet: 0, explosion: 0, piercing: 100 }, null, { x: -5, z: 0 }); near(lost(m), 100 * k, n);
  }
  const g = field(COVERS[1][2]), m = one(g, 1, 'rifle', 0); g.explode({ x: 0, z: 0 }, 0, null, WEAP.mortar); near(lost(m), 95 * COVER.blast);
});
test('vehicles: still, moving or retreating, and no cover', () => {
  const g = field(COVERS[1][2]), t = one(g, 1, 'tank', 0), j = one(g, 1, 'jeep', 0, 5), from = { x: -20, z: 0 }; j.sq!.supp = 4; near(received(g, t, from, 1.3), R.still); near(received(g, j, from, 1.3), R.still, 'a shaken crew lies nowhere'); j.moving = true; near(received(g, j, from, 1.3), R.moving);
  j.sq!.order.k = 'retreat'; near(received(g, j, from, 1.3), R.retreat); g.damage(t, 100, null, from); near(lost(t), 100 * TYPES.tank.takes.bullet * R.still);
});
test('in water nothing helps, and everything hurts more', () => {
  const g = field({ ...EMPTY, rivers: [{ line: [[0, -70], [0, 70]], half: 8 }], hills: [] } as MapDef), m = one(g, 1, 'rifle', 0), from = { x: -20, z: 0 }; assert.ok(g.world.wading(0, 0)); near(received(g, m, from, 1.3), R.still * WADE.hit); m.moving = true; near(received(g, m, from, 1.3), R.moving * WADE.hit); m.sq!.supp = 4; assert.equal(lowBody(g.world, m), 0); near(received(g, m, from, 1.3), R.moving * WADE.hit, 'nobody lies down in it');
});
test('HQ guns: a man who stands still receives 28, as before, and the rest by the same table', () => {
  near(HQ_GUN.dmg.bullet * R.still, 28, '', 0.1); const hq = SMALL.hq[1], g = field(), m = one(g, 0, 'rifle', hq.x - 10, hq.z); m.sq!.supp = 0; let last = 0, hits = 0; for (let i = 0; i < 90; i++) { g.step(DT); if (lost(m) > last) { hits++; near((lost(m) - last) / (HQ_GUN.dmg.bullet * (m.moving ? R.moving : R.still)), 1); last = lost(m); } } assert.ok(hits > 2);
});
test('whether the computer hits is up to the shooter alone', () => {
  const rate = (set: (s: Soldier, t: Soldier, g: Game) => void, type: SquadType = 'rifle', d = 20, at?: SquadType) => { const g = field(); let t = one(g, 1, at ?? 'rifle', 0), s = one(g, 0, type, -d), h = 0; const n = 4000; for (let i = 0; i < n; i++) { s.sq!.supp = t.sq!.supp = 0; set(s, t, g); t.hp = t.maxhp; (g as unknown as { aiFire(a: Soldier, b: Soldier): void }).aiFire(s, t); if (lost(t)) h++; } return h / n; };
  const w = WEAP.rifle, full = w.acc * (1 - (1 - w.accFar!) * 20 / w.range), is = (a: number, b: number, why: string) => near(a, b, why, 0.03);
  is(rate(() => {}), full, 'standing'); is(rate((_, t) => { t.moving = true; }), full, 'moving'); is(rate((_, t) => { t.sq!.supp = 2; }), full, 'suppressed target'); is(rate((_, t) => { t.sq!.order.k = 'retreat'; }), full, 'retreating');
  is(rate(s => { s.sq!.supp = 2; }), full * PINNED.aim, 'suppressed shooter'); is(rate(() => {}, 'rifle', 20, 'jeep'), full * COMBAT.atVehicle, 'vehicle'); is(rate(() => {}, 'sniper', 3, 'jeep'), COMBAT.most, 'never better than the cap'); is(rate(() => {}, 'sniper', 1), 0.95, 'sniper');
  is(rate((_, t, g) => { t.ctl = g.players.get(2)!; t.ctl.c.wpn = 'rifle'; }), full * PLAYER.hit, 'a player'); assert.deepEqual([WEAP.rifle.acc, WEAP.revolver.acc, WEAP.hmg.acc, WEAP.jeepmg.acc, WEAP.sniper.acc], [0.79, 0.6, 0.54, 0.5, 0.95]); near(PINNED.aim, 1 / 6, '', 0.01);
});
test('men under fire lie down, for everybody who sees them; retreating, wading and driving ones do not', () => {
  const g = field(), p = g.players.get(1)!, m = one(g, 1, 'rifle', -50, -40), j = one(g, 1, 'jeep', -50, -44); const told = () => decodeSnapshot(encodeSnapshot(viewFor(g, p, true)).buffer).ents.find(e => e.id === m.id)!;
  assert.equal(told().prone, false); m.sq!.supp = 1.5; assert.equal(told().prone, true); assert.equal(told().w, 'rifle'); m.sq!.supp = 4; assert.ok(told().prone && told().pin); m.sq!.order.k = 'retreat'; assert.equal(told().prone, false); j.sq!.supp = 4; assert.equal(lowBody(g.world, j), 0);
});
test('a shot at a man on the ground meets a body as low and as long as it looks', () => {
  const shoot = (side: boolean, along: number, y: number, supp = 2) => { // from 15 m, at a spot `along` metres behind his head and y above the ground
    const g = field(), m = one(g, 1, 'rifle', 0), p = g.players.get(1)!, o = p.ent!; m.sq!.supp = supp; m.yaw = -Math.PI / 2; o.x = p.c.x = side ? along : -15; o.z = p.c.z = side ? -15 : 0; p.c.wpn = o.w = 'rifle'; p.viewTime = g.t; g.rnd = () => 0; const at = { x: along, z: 0 }, d = Math.hypot(at.x - o.x, at.z - o.z);
    p.c.yaw = Math.atan2(at.x - o.x, at.z - o.z); p.c.pitch = Math.atan2(y - eyeHeight(p.c), d); (g as unknown as { playerFire(q: object): void }).playerFire(p); return lost(m) > 0; };
  assert.ok(shoot(false, 0, 0.3)); assert.ok(!shoot(false, 0, 0.9), 'over him'); assert.ok(shoot(false, 0, 0.9, 0), 'a standing man is hit there'); for (const a of [0, 0.5, 1, 1.4]) assert.ok(shoot(true, a, 0.25), `from the side, ${a} m behind his head`); assert.ok(!shoot(true, -0.7, 0.25)); assert.ok(!shoot(true, 2, 0.25)); assert.ok(!shoot(true, 1, 0.25, 0), 'nobody is behind a standing man');
});
test('the shooter sees the man lying where the hit is judged', () => { // the server looks back in time for the stance too
  const g = field(), m = one(g, 1, 'rifle', 0), p = g.players.get(1)!, o = p.ent!; o.x = p.c.x = -15; o.z = p.c.z = 0; for (let i = 0; i < 9; i++) { m.sq!.supp = 2; g.step(DT); } const then = g.t; for (let i = 0; i < 5; i++) { m.sq!.supp = 0; g.step(DT); }
  const at = (y: number, t: number) => { m.hp = m.maxhp; m.x = m.z = 0; p.c.wpn = o.w = 'rifle'; p.c.ammo.rifle = 5; p.c.kick = 0; g.rnd = () => 0; p.viewTime = t; p.c.yaw = Math.PI / 2; p.c.pitch = Math.atan2(y - eyeHeight(p.c), 15); (g as unknown as { playerFire(q: object): void }).playerFire(p); return lost(m) > 0; }; assert.ok(!at(1.2, then)); assert.ok(at(0.3, then)); assert.ok(at(1.2, g.t));
});
test('the stat editor has the table in one place', () => { const all = [...FIELDS.values()].filter(f => f.path.startsWith('received.')); assert.equal(all.length, 8); assert.equal(all.filter(f => /^Damage received: /.test(f.label)).length, 5); assert.equal(BTN.PRONE & 0xfffff, 0); for (const old of ['combat.atMoving', 'cover.hit', 'cover.houseHit', 'crouch.hit', 'pinned.hit', 'pinned.dmg']) assert.ok(!FIELDS.has(old), old); });
