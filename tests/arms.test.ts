// What men carry: the officer's revolver, and the weaker weapons of the men beside a crew's gun.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { afterShot, BTN, newCtl, stepControl } from '../shared/control.ts';
import { kitOf, SQUAD_KEYS, TYPES, unitName, WEAP, WEAPON_KEYS, type SquadType, type WeaponDef, type WeaponKey } from '../shared/defs.ts';
import type { MapDef } from '../shared/map.ts';
import { FIELDS } from '../shared/tuning.ts';
import { World } from '../shared/world.ts';
import { Game, type Squad } from '../sim/game.ts';
import { armFor } from '../sim/lead.ts';
import { SMALL } from './small-map.ts';

const DT = 1 / 30, OPEN: MapDef = { ...SMALL, buildings: [], grass: [], hedges: [] }, CREWS = SQUAD_KEYS.filter(t => TYPES[t].heavy), ESCORTS = ['srifle', 'ssmg'] as const;
const falloff = (w: WeaponDef, d: number) => 1 - (1 - w.fallMin!) * Math.min(1, Math.max(0, d - w.fallFrom!) / (w.fallTo! - w.fallFrom! || 1));
const field = () => { const g = new Game(new World(OPEN), { seed: 5, difficulty: 'normal', tickets: 500, sandbox: false }, [{ id: 1, name: 'A', team: 0, role: 'officer', color: 1 }]); g.freezeAI = true; for (const s of [...g.soldiers]) if (s.sq) g.kill(s); g.step(DT); return g; };
const arms = (q: Squad) => q.men.filter(m => m.alive).map(m => m.w), count = (q: Squad, w: WeaponKey) => arms(q).filter(x => x === w).length;
/** damage a second a computer's man does to somebody standing at d metres, reloads included, before how the target stands counts */
const deals = (w: WeaponKey, d: number) => { const W = WEAP[w]; return d > W.range ? 0 : W.mag * W.dmg.bullet * W.acc * (1 - (1 - W.accFar!) * d / W.range) * falloff(W, d) / ((W.mag - 1) / W.rof * 1.075 + W.reload); };

test('the men beside a crew’s gun take turns with support rifles and support SMGs; riflemen all have the full rifle', () => {
  const g = field(); for (const type of CREWS) { const q = g.spawnSquad(0, type, 0, 0), T = TYPES[type]; assert.equal(arms(q)[0], T.heavy); assert.equal(count(q, 'srifle') + count(q, 'ssmg'), T.men - 1); assert.ok(Math.abs(count(q, 'srifle') - count(q, 'ssmg')) <= 1, `${type}: ${arms(q)}`); }
  assert.deepEqual(new Set(arms(g.spawnSquad(0, 'rifle', 0, 0))), new Set(['rifle'])); assert.equal(TYPES.rifle.second, undefined);
  const lone = Array.from({ length: 6 }, () => arms(g.spawnSquad(0, 'sniper', 0, 0))[1]); for (const w of ESCORTS) assert.equal(lone.filter(x => x === w).length, 3, `${lone}`);
  for (const w of ESCORTS) assert.equal(unitName(w), 'rifleman');
});
test('a man who comes back, takes over the gun or gives it up leaves the crew mixed', () => {
  const g = field(), add = (q: Squad) => (g as unknown as { addMan(q: Squad, x: number, z: number): void }).addMan(q, 0, 0);
  for (const gone of ESCORTS) { const q = g.spawnSquad(0, 'hmg', 0, 0); g.kill(q.men.find(m => m.w === gone)!); add(q); assert.deepEqual(arms(q).sort(), ['hmg', ...ESCORTS].sort()); }
  const q = g.spawnSquad(0, 'hmg', 0, 0), gun = q.men[0]; g.kill(gun); assert.equal(count(q, 'hmg'), 1, 'somebody picks it up'); add(q); assert.deepEqual(arms(q).sort(), ['hmg', ...ESCORTS].sort());
  const h = field(), s = h.spawnSquad(0, 'sniper', 0, 0), esc = s.men[1].w, p = h.players.get(1)!; Object.assign(p.ent!, { x: s.men[0].x, z: s.men[0].z }); Object.assign(p.c, { x: s.men[0].x, z: s.men[0].z }); h.joinSquad(p); assert.equal(p.ent!.sq, s); assert.equal(p.c.wpn, 'sniper'); assert.notEqual(s.men[0].w, esc, 'the sniper gets the other kind'); assert.ok(ESCORTS.some(w => w === s.men[0].w));
});
test('who gets what draws no random numbers', () => { const g = field(), q = g.spawnSquad(0, 'sniper', 0, 0); (g as { rng: () => number }).rng = () => { throw new Error('drawn'); }; for (let i = 0; i < 3; i++) assert.equal(armFor(q), armFor(q)); });
test('support weapons are about half as good in each way, reach less far, and the SMG is no better than the rifle', () => {
  const half = (a: number, b: number, why: string) => assert.ok(a / b >= 0.4 && a / b <= 0.6, `${why}: ${a} of ${b}`), s = WEAP.srifle, r = WEAP.rifle; half(s.dmg.bullet, r.dmg.bullet, 'damage'); half(s.acc, r.acc, 'accuracy'); assert.ok(s.supp < r.supp); assert.ok(s.range < r.range && s.gone! < r.gone! && WEAP.ssmg.range < s.range);
  for (let d = 0; d <= 22; d += 2) { assert.ok(deals('ssmg', d) <= deals('srifle', d), `at ${d} m: SMG ${deals('ssmg', d)}, rifle ${deals('srifle', d)}`); assert.ok(deals('srifle', d) < deals('rifle', d) * 0.35, `at ${d} m`); }
});
test('escorts of either kind fight, once the enemy is near enough for them', () => {
  for (const w of ESCORTS) for (const type of ['sniper', 'hmg'] as SquadType[]) for (const [d, fires] of [[WEAP[w].range - 3, true], [WEAP[w].range + 4, false]] as const) {
    const g = field(), q = g.spawnSquad(0, type, 0, 0), foe = g.spawnSquad(1, 'truck', 0, d); q.men = q.men.slice(0, 2); g.soldiers = [...q.men, ...foe.men]; const m = q.men[1]; Object.assign(q.men[0], { inactive: true }); m.w = w; m.ammo = WEAP[w].mag; foe.men[0].hp = 1e9; let n = 0;
    Object.assign(foe.men[0], { w: 'rifle', vehicle: false }); foe.type = 'rifle'; foe.men[0].inactive = false; for (let i = 0; i < 90; i++) { g.events = []; Object.assign(m, { x: 0, z: 0 }); Object.assign(foe.men[0], { x: 0, z: d, cd: 9 }); foe.supp = q.supp = 0; g.step(DT); n += g.events.filter(e => e.e === 'shot' && e.src === m.id).length; } assert.equal(n > 0, fires, `${type} ${w} at ${d} m: ${n} shots`);
  }
});
test('the revolver is the officer’s own weapon: six slow, hard shots that lose most of their force by 30 m', () => {
  const R = WEAP.revolver, c = newCtl(0, 0, 0), world = new World(OPEN); assert.equal(c.wpn, 'revolver'); assert.deepEqual([kitOf(null, 'revolver')[0], ...kitOf('rifle', 'rifle')], ['revolver', 'rifle', 'revolver']); assert.ok(!(WEAPON_KEYS as string[]).includes('smg')); assert.ok(WEAPON_KEYS.length < 32, 'room for the flags in its byte');
  assert.equal(falloff(R, 10), 1); assert.ok(Math.abs(falloff(R, 30) - 0.25) < 1e-9); assert.ok(R.dmg.bullet > 40 && R.dmg.bullet < 100);
  let shots = 0, t = 0; const fire = (b: number) => { const r = stepControl(c, { s: 1, b, y: 0, p: 0 }, world, { supp: false, kit: ['revolver'] }) === 'fire'; if (r) { shots++; afterShot(c); } t += 1 / 60; return r; };
  for (let i = 0; i < 120; i++) fire(BTN.FIRE | (i ? 0 : BTN.TRIG)); assert.equal(shots, 1, 'one for each pull of the trigger'); while (shots < 6 && t < 20) fire(BTN.FIRE | BTN.TRIG); assert.equal(shots, 6); assert.ok(c.rel > 0, 'and then he reloads'); const from = t; while (!fire(BTN.FIRE | BTN.TRIG) && t < 20); assert.ok(Math.abs(t - from - R.reload) < 0.1);
});
test('all three can be changed in the stat editor', () => { for (const w of ['revolver', ...ESCORTS]) for (const k of ['dmg.bullet', 'range', 'acc', 'fallFrom', 'fallTo', 'fallMin', 'gone', 'rof', 'mag', 'supp', 'suppFar', 'spread']) assert.ok(FIELDS.has(`weapons.${w}.${k}`), `${w} ${k}`); });
