// The balance values: damage types, falloff, and the host's stat editor, whose limits must hold whatever a client sends.
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { OFFICER, RECEIVED, STRIKE, TYPES, WEAP, type Damage } from '../shared/defs.ts';
import { parseClient } from '../shared/protocol.ts';
import { applyTuning, FIELDS, ownerOf, readStat, sourceOf, statNow } from '../shared/tuning.ts';
import { World } from '../shared/world.ts';
import { Game, type Soldier } from '../sim/game.ts';
import { SMALL } from './small-map.ts';

const world = new World(SMALL), game = () => { const g = new Game(world, { seed: 3, difficulty: 'normal', tickets: 300, sandbox: false }, [{ id: 1, name: 'A', team: 0, role: 'officer', color: 1 }]); g.freezeAI = true; return g; };
afterEach(() => applyTuning({}));

test('every value can be read, set to either limit, and put back', () => {
  assert.ok(FIELDS.size > 200, `${FIELDS.size} values`);
  for (const f of FIELDS.values()) {
    assert.equal(statNow(f.path), f.def, f.path); assert.ok(ownerOf(f.path) && sourceOf(f.path).startsWith('shared/config/'), f.path); if (typeof f.def !== 'number') continue;
    for (const v of [f.lo, f.hi]) { applyTuning({ [f.path]: v }); assert.equal(statNow(f.path), v, f.path); }
  }
  applyTuning({}); for (const f of FIELDS.values()) assert.equal(statNow(f.path), f.def, f.path);
});
test('a value from outside is held to its limits, or refused', () => {
  assert.equal(readStat('weapons.rifle.dmg.bullet', 1e9), 5000); assert.equal(readStat('units.rifle.men', 2.6), 3); assert.equal(readStat('units.rifle.men', -4), 1);
  for (const [p, v] of [['weapons.rifle.dmg.bullet', 'x'], ['weapons.rifle.dmg.bullet', NaN], ['weapons.rifle.dmg.bullet', null], ['weapons.rifle.dmg.toString', 1], ['weapons.rifle.auto', 1], ['weapons.rifle.name', 'x'], ['__proto__.x', 1], ['units.tank.drive.r', 1], [5, 5]]) assert.equal(readStat(p, v), null, String(p));
  const say = (o: object) => parseClient(JSON.stringify({ t: 'tune', ...o })); assert.deepEqual(say({ path: '', v: null }), { t: 'tune', path: '', v: null }); assert.deepEqual(say({ path: 'weapons.rifle.dmg.piercing', v: 7 }), { t: 'tune', path: 'weapons.rifle.dmg.piercing', v: 7 });
  for (const o of [{}, { path: '', v: 1 }, { path: 'nope', v: 1 }, { path: 'constructor', v: null }, { path: ['weapons.rifle.dmg.bullet'], v: 1 }]) assert.equal(say(o), null);
});
test('what gets through depends on the damage type and on the unit', () => {
  const g = game(), lost = (s: Soldier, w: { dmg: Damage }) => { s.hp = s.maxhp; g.damage(s, w.dmg, null); return Math.round(s.maxhp - s.hp); };
  const tank = g.spawnSquad(1, 'tank', 0, 40).men[0], jeep = g.spawnSquad(1, 'jeep', 10, 40).men[0];
  assert.deepEqual([WEAP.rifle, WEAP.mortar, WEAP.bazooka].map(w => lost(tank, w)), [1, 10, 401]); assert.deepEqual([WEAP.rifle, WEAP.mortar].map(w => lost(jeep, w)), [Math.round(28 * RECEIVED.still), 95]);
  applyTuning({ 'units.tank.takes.bullet': 0.5, 'weapons.mortar.dmg.piercing': 60 }); assert.equal(lost(tank, WEAP.rifle), 20 * RECEIVED.still); assert.equal(lost(tank, WEAP.mortar), 310); assert.equal(lost(tank, STRIKE), tank.maxhp, 'one bomb destroys it');
});
test('bullets lose damage with distance as the config says', () => {
  const g = game(), at = (d: number) => { // a man and his target in the open, every shot a hit
    const a = g.spawnSquad(0, 'rifle', -40, 60).men[0], b = g.spawnSquad(1, 'tank', -40 + d, 60).men[0]; a.x = -40; a.z = b.z = 60; b.x = -40 + d;
    (g as unknown as { aiFire(a: Soldier, b: Soldier): void }).aiFire(a, b); return b.maxhp - b.hp;
  };
  applyTuning({ 'weapons.rifle.acc': 1, 'weapons.rifle.accFar': 1, 'combat.vary': 0, 'units.tank.takes.bullet': 1, 'weapons.rifle.fallFrom': 10, 'weapons.rifle.fallTo': 30, 'weapons.rifle.fallMin': 0.5 });
  const k = RECEIVED.still, near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a}, not ${b}`); near(at(8), 40 * k); near(at(20), 30 * k); near(at(35), 20 * k);
});
test('a change of health reaches men already in the field, and they keep the share they had', () => {
  const g = game(), q = g.spawnSquad(0, 'rifle', -40, 60), m = q.men[0], o = g.players.get(1)!.officer!; m.hp = m.maxhp / 2;
  applyTuning({ 'units.rifle.hp': 300, 'officer.hp': 500 }); g.retuned(); assert.deepEqual([m.hp, m.maxhp, q.men[1].hp, o.maxhp], [150, 300, 300, 500]);
  applyTuning({}); g.retuned(); assert.ok(Math.abs(m.hp - 50) < 1e-6 && Math.abs(o.hp - OFFICER.hp) < 1e-6); assert.equal(m.maxhp, TYPES.rifle.hp);
});
