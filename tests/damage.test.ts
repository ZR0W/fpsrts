// The three kinds of damage: any weapon may do any mix of them, and what is hit directly feels more than what stands near.
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { COMBAT, COVER, DAMAGE_KINDS, DUMP, hurt, HQ_GUN, OFFICER, RECEIVED, SQUAD_KEYS, STRIKE, TOWER, TYPES, WALLS, WEAP, WEAPON_KEYS, type Damage, type DamageKind, type SquadType, type WeaponKey } from '../shared/defs.ts';
import type { MapDef } from '../shared/map.ts';
import { parseClient } from '../shared/protocol.ts';
import { applyTuning, FIELDS, readStat, type Tuning } from '../shared/tuning.ts';
import { World, type Obstacle, type Vec3 } from '../shared/world.ts';
import { Game, type NewPlayer, type Soldier } from '../sim/game.ts';
import { ASIDE, SMALL } from './small-map.ts';

afterEach(() => applyTuning({}));
const DT = 1 / 30, EMPTY: MapDef = { ...SMALL, points: ASIDE, buildings: [], grass: [], hedges: [] }, near = (a: number, b: number, s = '') => assert.ok(Math.abs(a - b) < 1e-6, `${s} ${a}, not ${b}`);
type Inside = { explode(at: object, team: number | null, src: Soldier | null, w: object, id?: number, direct?: Soldier | null, wall?: Obstacle | null): void; aiFire(a: Soldier, b: Soldier): void; findTarget(s: Soldier, range: number): Soldier | null; launch(s: Soldier, a: Vec3, b: Vec3, w: WeaponKey): void };
const make = (map = EMPTY, players: NewPlayer[] = []) => { const g = new Game(new World(map), { seed: 5, difficulty: 'normal', tickets: 500, sandbox: false }, players); g.freezeAI = true; for (const s of [...g.soldiers]) if (s.sq && !s.sq.fixed) g.kill(s); g.soldiers = g.soldiers.filter(s => s.alive); g.events = []; return g; };
const inside = (g: Game) => g as unknown as Inside;
/** one man or vehicle that stands still and does not shoot */
const one = (g: Game, team: 0 | 1, type: SquadType, x: number, z = 0, w?: WeaponKey) => { const q = g.spawnSquad(team, type, x, z), m = (w && q.men.find(o => o.w === w)) || q.men[0]; for (const o of q.men) if (o !== m) g.kill(o); q.men = [m]; g.soldiers = g.soldiers.filter(o => o.alive); Object.assign(m, { x, z, rel: 1e9 }); q.cx = q.px = x; q.cz = q.pz = z; g.events = []; return m; };
const lost = (s: Soldier) => s.maxhp - s.hp, tough = (s: Soldier) => { s.hp = s.maxhp = 1e5; return s; }, go = (g: Game, s: number) => { for (let i = 0; i < s * 30; i++) g.step(DT); };
const mix = (w: WeaponKey, d: Partial<Damage>, more: Tuning = {}) => applyTuning({ ...more, ...Object.fromEntries(Object.entries(d).map(([k, v]) => [`weapons.${w}.dmg.${k}`, v])) });

test('what each weapon is made of', () => {
  const made = (d: Damage) => (Object.keys(DAMAGE_KINDS) as DamageKind[]).filter(k => d[k] > 0).join('+');
  assert.deepEqual(Object.fromEntries(WEAPON_KEYS.map(k => [k, made(WEAP[k].dmg)])), { rifle: 'bullet', hmg: 'bullet', jeepmg: 'bullet', sniper: 'bullet', mortar: 'explosion', grenade: 'explosion', bazooka: 'explosion+piercing', cannon: 'explosion+piercing', satchel: 'explosion+piercing', binoc: '', truck: '', smoke: '', revolver: 'bullet', srifle: 'bullet', ssmg: 'bullet' });
  assert.equal(made(STRIKE.dmg), 'explosion+piercing'); assert.equal(made(HQ_GUN.dmg), 'bullet'); assert.equal(made(DUMP.dmg), 'explosion');
});
test('hits to kill', () => {
  const hits = (d: Damage, k: SquadType | 'officer') => { const u = k === 'officer' ? OFFICER : TYPES[k]; return Math.ceil(u.hp / hurt(d, u.takes) - 1e-9); }, row = (d: Damage) => [...SQUAD_KEYS, 'truck' as const, 'officer' as const].map(k => hits(d, k));
  // riflemen, HMG, mortar, jeep, sniper, bazooka, tank, truck, officer
  assert.deepEqual(row(WEAP.rifle.dmg), [3, 3, 3, 10, 2, 3, 667, 59, 6]); assert.deepEqual(row(WEAP.sniper.dmg), [1, 1, 1, 3, 1, 1, 157, 14, 2]); assert.deepEqual(row(WEAP.mortar.dmg), [2, 1, 1, 3, 1, 1, 85, 10, 3]);
  assert.deepEqual(row(WEAP.bazooka.dmg), [2, 1, 1, 3, 1, 1, 2, 8, 3]); assert.deepEqual(row(WEAP.cannon.dmg), [1, 1, 1, 1, 1, 1, 1, 3, 1]); assert.deepEqual(row(WEAP.satchel.dmg), [1, 1, 1, 1, 1, 1, 1, 1, 1]); near(hurt(STRIKE.dmg, TYPES.tank.takes), 1972);
});
test('a rocket nearly kills the rifleman it hits and only scratches the one beside him', () => {
  const g = make(), src = one(g, 0, 'bazooka', -20), a = one(g, 1, 'rifle', 0), b = one(g, 1, 'rifle', 0, 0.9); inside(g).launch(src, { x: -20, y: 1.3, z: 0 }, { x: 0, y: 1, z: 0 }, 'bazooka'); go(g, 1);
  near(lost(a), 90); assert.ok(lost(b) > 0 && lost(b) < WEAP.bazooka.dmg.explosion, `beside him ${lost(b)}`); assert.ok(g.events.some(e => e.e === 'boom'), 'it is still seen to go off');
  const c = one(g, 1, 'rifle', 0, 10), t = one(g, 1, 'tank', 0, 20); inside(g).launch(src, { x: -20, y: 1.3, z: 10 }, { x: -0.6, y: 0, z: 10 }, 'bazooka'); inside(g).launch(src, { x: -20, y: 1.3, z: 20 }, { x: -2.2, y: 0, z: 20 }, 'bazooka'); go(g, 1); assert.ok(lost(c) <= 10, `at his feet ${lost(c)}`); assert.ok(lost(t) <= 1, `just short of a tank ${lost(t)}`); t.hp = t.maxhp;
  inside(g).launch(src, { x: -20, y: 1.3, z: 20 }, { x: 0, y: 1, z: 20 }, 'bazooka'); go(g, 1); near(lost(t), 5 * 80 + 1);
});
test('a tank shell: all of it for what it hits, the explosion for those around it', () => {
  const g = make(), src = one(g, 0, 'tank', -30), t = tough(one(g, 1, 'tank', 0)), men = [1, 2, 2.9, 3.1].map(z => tough(one(g, 1, 'rifle', 0, z))); inside(g).explode({ x: 0, y: 1, z: 0 }, 0, src, WEAP.cannon, undefined, t);
  near(lost(t), 5 * 240 + 4); [1, 2, 2.9].forEach((d, i) => near(lost(men[i]), 40 * (1 - 0.8 * d / 3), `${d} m`)); assert.equal(lost(men[3]), 0); t.hp = t.maxhp; inside(g).explode({ x: 1.2, y: 0, z: 0 }, 0, src, WEAP.cannon); near(lost(t), 4, 'a near miss');
  const h = make(), m = tough(one(h, 1, 'rifle', 0)); inside(h).explode({ x: 0.3, y: 1, z: 0 }, 0, null, WEAP.cannon, undefined, m); near(lost(m), 280, 'a direct hit counts as the middle');
});
test('cover, retreat and suppression each touch their own part of a mix', () => {
  mix('cannon', { bullet: 10, explosion: 100, piercing: 1 }); const g = make(), m = tough(one(g, 1, 'rifle', 0)), q = m.sq!, hit = () => { m.hp = m.maxhp; inside(g).explode({ x: 0, y: 1, z: 0 }, 0, null, WEAP.cannon, undefined, m); return lost(m); };
  near(hit(), 10 * RECEIVED.still + 101); q.supp = 2; near(hit(), 10 * RECEIVED.prone + 101, 'lying down helps against the bullets'); q.order.k = 'retreat'; near(hit(), 10 * RECEIVED.retreat + 101 * COMBAT.retreatDmg, 'half of the rest'); q.order.k = 'idle'; q.supp = 0;
  one(g, 1, 'jeep', 2); g.step(DT); q.supp = 0; near(hit(), 10 * RECEIVED.still * RECEIVED.wall + 1 + 100 * COVER.blast, 'cover helps against bullets and the blast, not the rocket');
});
test('a rifle with an explosion: it goes off where the bullet lands, for a player and for the computer', () => {
  mix('rifle', { explosion: 50 }, { 'weapons.rifle.acc': 1, 'weapons.rifle.accFar': 1, 'weapons.rifle.fallFrom': 30, 'combat.vary': 0, 'combat.most': 1 });
  const g = make(), a = one(g, 0, 'rifle', -20), b = tough(one(g, 1, 'rifle', 0)), c = tough(one(g, 1, 'rifle', 0, 1)); inside(g).aiFire(a, b); near(lost(b), 40 * RECEIVED.still + 50); near(lost(c), 50 * (1 - 0.8 / 2.5), 'the man beside him');
  applyTuning({ 'weapons.rifle.dmg.explosion': 50, 'weapons.rifle.acc': 0 }); b.hp = b.maxhp; for (let i = 0; i < 20; i++) inside(g).aiFire(a, b); assert.ok(lost(b) > 20 * 50 * 0.3 && lost(b) < 20 * 50, 'near misses count now');
  mix('rifle', { explosion: 50 }, { 'weapons.rifle.radius': 0, 'weapons.rifle.accFar': 1, 'weapons.rifle.fallFrom': 30, 'combat.most': 1 }); b.hp = b.maxhp; c.hp = c.maxhp; b.sq!.supp = 0; WEAP.rifle.acc = 5; inside(g).aiFire(a, b); assert.ok(lost(b) > 69); assert.equal(lost(c), 0, 'radius 0: only what it hits'); assert.ok(Number.isFinite(b.hp));
  // a player, at a wall with somebody just in front of it
  mix('revolver', { explosion: 40 }, { 'weapons.revolver.spread': 0 }); const h = make({ ...EMPTY, buildings: [[0, 0, 1.2, 20, 1.15]] }, [{ id: 1, name: 'A', team: 0, role: 'officer', color: 1 }]), p = h.players.get(1)!, o = h.world.obs.find(w => w.low && w.z0 <= 0.2 && w.z1 > 0.2)!, foe = tough(one(h, 1, 'rifle', -1.4, 1.2));
  Object.assign(p.ent!, { x: -12, z: 0.2 }); Object.assign(p.c, { x: -12, z: 0.2, yaw: Math.PI / 2, wpn: 'revolver' }); p.cmds.push({ s: 1, b: 16 | 256 | 64, y: Math.PI / 2, p: -0.07 }); (h as unknown as { playerFire(q: object): void }).playerFire(Object.assign(p, { c: { ...p.c, pitch: -0.07 } })); assert.ok(lost(foe) > 5, 'whoever stands by the wall'); assert.ok(o.hp < o.max, 'and it wears the wall');
});
test('a mortar shell with a bullet and an anti-armor part hits who it falls on, and vehicles within its reach', () => {
  mix('mortar', { bullet: 200, piercing: 300 }, { 'weapons.mortar.reach': 1 }); const g = make(), on = tough(one(g, 1, 'rifle', 0.3)), by = tough(one(g, 1, 'rifle', 0, 1)); inside(g).explode({ x: 0, z: 0 }, 0, null, WEAP.mortar); near(lost(on), 200 * RECEIVED.still + 300 + 95 * (1 - 0.8 * 0.3 / 5.5)); near(lost(by), 95 * (1 - 0.8 / 5.5));
  const t = tough(one(g, 1, 'tank', 0, 30)), r = TYPES.tank.drive!.hitR, at = (d: number) => { t.hp = t.maxhp; inside(g).explode({ x: r + d, z: 30 }, 0, null, WEAP.mortar); return lost(t); }; assert.ok(at(0.95) > 300); assert.ok(at(1.05) < 10);
});
test('satchel charges and bombs kill armor within reach of its hull, not beyond', () => {
  for (const [w, most] of [[WEAP.satchel, 6850], [STRIKE, 1972]] as const) for (const type of ['jeep', 'tank', 'truck'] as const) {
    const g = make(), v = tough(one(g, 1, type, 0)), r = TYPES[type].drive!.hitR, at = (d: number) => { v.hp = v.maxhp; inside(g).explode({ x: r + d, z: 0 }, 0, null, w); return lost(v); }; if (type === 'tank') { v.hp = v.maxhp; inside(g).explode({ x: 0, z: 0 }, 0, null, w); near(lost(v), most, 'on top of it'); }
    assert.ok(at(w.reach! - 0.01) > w.dmg.piercing, `${type} inside`); assert.ok(at(w.reach! + 0.01) < w.dmg.explosion, `${type} outside`);
  }
  const g = make(), m = tough(one(g, 1, 'rifle', 2)); inside(g).explode({ x: 0, z: 0 }, 0, null, WEAP.satchel); near(lost(m), 500 * (1 - 0.7 * 2 / 10), 'reach is for vehicles; men feel the explosion');
  const s = make({ ...EMPTY, buildings: [[3, 0, 1, 20, 5]] }), t = one(s, 1, 'tank', 5.6); inside(s).explode({ x: 1, z: 0 }, 0, null, { ...WEAP.satchel, low: true }); assert.equal(t.hp, t.maxhp, 'a high wall shields it'); const own = one(s, 0, 'tank', -1); inside(s).explode({ x: 1, z: 0 }, 0, null, STRIKE); assert.equal(own.hp, own.maxhp, 'nobody hurts his own side');
});
test('an explosion loses strength with distance as before', () => {
  for (const [w, v] of [['mortar', [95, 57, 19]], ['grenade', [80, 48, 16]], ['cannon', [40, 24, 8]], ['satchel', [500, 325, 150]]] as const) { const g = make(), m = tough(one(g, 1, 'rifle', 0)), R = WEAP[w].radius!; [0.41 / R, 0.5, 0.99999].forEach((u, i) => { m.hp = m.maxhp; inside(g).explode({ x: R * u, z: 0 }, 0, null, { ...WEAP[w], reach: undefined }); assert.ok(Math.abs(lost(m) - v[i] * (i ? 1 : 1 - (1 - WEAP[w].edge!) * u)) < 0.01, `${w} ${u}: ${lost(m)}`); }); }
});
test('walls, sills, tower and dump: hits to break', () => {
  const W = new World({ ...EMPTY, buildings: [[-40, 0, 1.2, 4, 1.15]], houses: [[0, 0, 12, 10, 4]], setpieces: [{ kind: 'tower', x: 40, z: 0 }, { kind: 'dump', x: 40, z: 40 }] } as MapDef), H = W.houses[0], things = [W.obs.find(o => o.max === 120)!, H.walls.find(o => o.max === 150)!, H.walls.find(o => o.max === 100)!, W.pieces[0].ob!, W.pieces[1].ob!];
  const hits = (o: Obstacle, w: { dmg: Damage; radius?: number }) => { o.hp = o.max; o.broken = false; let n = 0; while (!o.broken && n < 99) { n++; W.blast((o.x0 + o.x1) / 2, (o.z0 + o.z1) / 2, w.radius ?? 0, w.dmg, o); } o.hp = o.max; o.broken = false; return n; };
  assert.deepEqual((['mortar', 'grenade', 'bazooka', 'cannon', 'satchel'] as const).map(k => things.map(o => hits(o, WEAP[k]))), [[1, 2, 1, 4, 3], [1, 2, 1, 4, 3], [3, 4, 3, 11, 8], [1, 1, 1, 4, 3], [1, 1, 1, 1, 1]]); assert.deepEqual(things.map(o => hits(o, STRIKE)), [1, 1, 1, 2, 1]);
  for (const o of W.obs) o.hp = o.max; for (const o of things.slice(0, 4)) { assert.ok(!W.wear(o, WEAP.sniper.dmg)); assert.equal(o.hp, o.max, 'bullets do nothing'); } assert.equal(WALLS.takes.bullet + TOWER.takes.bullet, 0);
  applyTuning({ 'walls.takes.bullet': 1 }); assert.ok(W.wear(things[0], WEAP.sniper.dmg), 'unless the host says so');
});
test('three rockets break the piece of low wall they strike, and only chip the others', () => {
  const g = make({ ...EMPTY, buildings: [[0, 0, 1.2, 20, 1.15]] }), src = one(g, 0, 'bazooka', -20), low = g.world.obs.filter(o => o.max === 120), z = (low[2].z0 + low[2].z1) / 2; assert.ok(low.length > 3); for (let i = 0; i < 3; i++) { assert.ok(!low[2].broken); inside(g).launch(src, { x: -20, y: 1.3, z }, { x: 0, y: 0.6, z }, 'bazooka'); go(g, 1); } assert.deepEqual(low.filter(o => o.broken), [low[2]]); assert.ok(low.every(o => o.broken || o.max - o.hp <= 3 * WEAP.bazooka.dmg.explosion * WALLS.takes.explosion));
});
test('bazooka crews shoot at men only while there is no vehicle to shoot at', () => {
  const g = make(), b = one(g, 0, 'bazooka', 0, 0, 'bazooka'), man = one(g, 1, 'rifle', 8), look = () => inside(g).findTarget(b, WEAP.bazooka.range); assert.equal(look(), man); const t = one(g, 1, 'tank', 31); assert.equal(look(), t, 'however near the men are'); b.sq!.order = { ...b.sq!.order, k: 'attack', sq: man.sq }; assert.equal(look(), t); b.sq!.order = { ...b.sq!.order, k: 'idle', sq: null };
  const j = one(g, 1, 'jeep', 30); assert.equal(look(), j, 'the nearest vehicle'); t.x = j.x = WEAP.bazooka.range + 6; assert.equal(look(), man, 'out of range'); const r = one(g, 0, 'rifle', 0, 3); j.x = 30; assert.equal(inside(g).findTarget(r, 38), man, 'riflemen as ever');
});
test('who shoots at a tank follows from the numbers', () => {
  const g = make(), r = one(g, 0, 'rifle', 0); one(g, 1, 'tank', 20); const look = () => inside(g).findTarget(r, 38); assert.equal(look(), null); mix('rifle', { piercing: 30 }); assert.ok(look(), 'a rifle that goes through armor is worth firing');
  const shells = (d: Partial<Damage>) => { mix('mortar', d); const h = make(); h.spawnSquad(0, 'mortar', 0, 0); tough(one(h, 1, 'tank', 30)); h.computeVis(); go(h, 6); return h.shells.length + h.events.filter(e => e.e === 'shell').length > 0; }; assert.ok(!shells({})); assert.ok(shells({ piercing: 300 }));
});
test('a blast shakes a crew as far as its strongest part gets through', () => {
  const g = make(), t = tough(one(g, 1, 'tank', 0)), shake = (w: object, direct: Soldier | null) => { t.sq!.supp = 0; t.hp = t.maxhp; inside(g).explode({ x: 0, y: 1, z: 0 }, 0, null, w, undefined, direct); return t.sq!.supp; };
  near(shake(WEAP.mortar, null), 0.1 * WEAP.mortar.supp); near(shake(WEAP.cannon, null), 0.1 * WEAP.cannon.supp); near(shake(WEAP.cannon, t), WEAP.cannon.supp); near(shake(WEAP.bazooka, t), WEAP.bazooka.supp); near(shake(STRIKE, null), STRIKE.supp); near(shake(WEAP.bazooka, null), 0.1 * WEAP.bazooka.supp);
});
test('the stat editor has the three fields for every weapon that does harm, worded like the units’', () => {
  for (const at of [...WEAPON_KEYS.filter(k => !['binoc', 'truck', 'smoke'].includes(k)).map(k => `weapons.${k}`), 'strike', 'hqGun', 'dump']) { assert.deepEqual(['bullet', 'explosion', 'piercing'].map(k => FIELDS.get(`${at}.dmg.${k}`)?.label), ['Bullet damage', 'Explosion damage', 'Anti-armor damage'], at); for (const k of ['radius', 'edge']) assert.ok(FIELDS.has(`${at}.${k}`), `${at}.${k}`); }
  for (const at of ['units.tank', 'officer', 'tower', 'dump', 'walls']) assert.deepEqual(['bullet', 'explosion', 'piercing'].map(k => FIELDS.get(`${at}.takes.${k}`)?.label), ['Bullet damage taken (×)', 'Explosion damage taken (×)', 'Anti-armor damage taken (×)'], at);
  assert.ok(![...FIELDS].some(([p, f]) => /\.(kind|av|wallDmg)$/.test(p) || /armor-piercing/i.test(f.label) || p.startsWith('weapons.smoke.dmg')));
});
test('settings from before the three numbers are left out and break nothing', () => {
  const old = { 'weapons.rifle.dmg': 55, 'weapons.cannon.kind': 'explosion', 'weapons.bazooka.av': 9, 'strike.dmg': 5, 'strike.av': 3, 'hqGun.dmg': 1, 'dump.av': 2, 'combat.wallDmg': 9, 'units.tank.hp': 999 } as unknown as Tuning, was = JSON.stringify([WEAP, STRIKE, HQ_GUN, DUMP]);
  applyTuning(old); assert.equal(JSON.stringify([WEAP, STRIKE, HQ_GUN, DUMP]), was); assert.equal(TYPES.tank.hp, 999, 'the rest counts'); for (const [p, v] of Object.entries(old)) if (p !== 'units.tank.hp') { assert.equal(readStat(p, v), null, p); assert.equal(parseClient(JSON.stringify({ t: 'tune', path: p, v })), null, p); }
});
