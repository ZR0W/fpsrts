// A tank's gun scatters, and far more on the move: for the computer and for a player. It is still worth having.
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { BTN, newCtl, spreadOf } from '../shared/control.ts';
import { PLAYER, TYPES, WEAP, type SquadType, type Team, type WeaponKey } from '../shared/defs.ts';
import type { MapDef } from '../shared/map.ts';
import { applyTuning } from '../shared/tuning.ts';
import { World } from '../shared/world.ts';
import { Game, type Player, type Soldier } from '../sim/game.ts';
import { ASIDE, SMALL } from './small-map.ts';

afterEach(() => applyTuning({}));
const DT = 1 / 30, OPEN: MapDef = { ...SMALL, points: ASIDE, buildings: [], grass: [], hedges: [], hills: [] }, X = -20, Z = 30;
type Inside = { aiFire(a: Soldier, b: Soldier): void; playerFire(p: Player): void; flyProjectile(q: object, dt: number): boolean };
const make = (seed: number) => { const g = new Game(new World(OPEN), { seed, difficulty: 'normal', tickets: 500, sandbox: false }, [{ id: 1, name: 'A', team: 0, role: 'officer', color: 1 }]); g.freezeAI = true; for (const s of [...g.soldiers]) if (s.sq) g.kill(s); g.soldiers = g.soldiers.filter(s => s.alive); return { g, p: g.players.get(1)! }; };
const place = (g: Game, team: Team, type: SquadType, x: number, z: number) => { const q = g.spawnSquad(team, type, x, z); q.men.forEach((m, i) => Object.assign(m, { x: x + (i % 2) * 1.6, z: z + (i - (q.men.length - 1) / 2) * 2.3, rel: 1e9, yaw: 0 })); return q; };
/** shots at something `d` metres off. direct: the share that hits it square on, hurt: the share that does it harm, dead: riflemen killed with each shot, as if they had their usual health */
function shoot(by: 'computer' | 'player', gun: 'tank' | 'bazooka', d: number, moving: boolean, at: 'man' | 'squad' | 'tank', shots = 400) {
  const { g, p } = make(9), from = place(g, 0, gun, X, Z), q = place(g, 1, at === 'tank' ? 'tank' : 'rifle', X + d, Z), w = WEAP[gun === 'tank' ? 'cannon' : 'bazooka'], I = g as unknown as Inside;
  if (at === 'man') { for (const m of q.men.slice(1)) { m.alive = false; } g.soldiers = g.soldiers.filter(s => s.alive); q.men = [q.men[0]]; q.men[0].z = Z; q.men[0].x = X + d; } for (const m of q.men) m.maxhp = m.hp = 1e6;
  let direct = 0, hurt = 0, dead = 0; const s = from.men[0]; if (by === 'player') { Object.assign(p.ent!, { x: X - 3, z: Z }); Object.assign(p.c, { x: X - 3, z: Z }); g.joinSquad(p); assert.equal(p.ent, s); }
  for (let i = 0; i < shots; i++) {
    for (const m of q.men) m.hp = m.maxhp; g.projectiles = []; s.x = X; s.z = Z; s.moving = moving; const t = q.men[i % q.men.length];
    if (by === 'computer') { s.ammo = 5; I.aiFire(s, t); } else { const c = p.c, eye = 2.95, y = 1.1, r = Math.hypot(t.x - X, t.z - Z); Object.assign(c, { x: X, z: Z, yaw: Math.atan2(t.x - X, t.z - Z), tur: 0, pitch: Math.atan2(y - eye, r), kick: 0, moving, steer: 0 }); I.playerFire(p); }
    const b = g.projectiles[0]; assert.ok(b); g.events = []; while (I.flyProjectile(b, DT)); const lost = q.men.map(m => m.maxhp - m.hp); dead += lost.filter(l => l >= TYPES.rifle.hp).length; if (lost.some(l => l > 1)) hurt++; if (q.men.some(m => m.maxhp - m.hp >= w.dmg.piercing)) direct++;
  }
  return { direct: direct / shots, hurt: hurt / shots, dead: dead / shots };
}
if (process.env.TABLE) for (const by of ['computer', 'player'] as const) for (const at of ['man', 'squad', 'tank'] as const) for (const d of [20, 35]) for (const mv of [false, true]) { const r = shoot(by, 'tank', d, mv, at, 2000); console.log(`${by} v ${at} ${d} m ${mv ? 'moving' : 'still'}: square ${Math.round(r.direct * 100)}% harm ${Math.round(r.hurt * 100)}% dead ${r.dead.toFixed(2)}`); }

test('spread: a vehicle has its own, by driving or turning its hull; men keep theirs', () => {
  const c = newCtl(0, 0, 0, 'cannon'), w = WEAP.cannon; c.drive = true; assert.equal(spreadOf(c, false), w.spread); c.moving = true; assert.equal(spreadOf(c, false), w.spread * w.moveMiss!); c.moving = false; c.steer = -1; assert.equal(spreadOf(c, false), w.spread * w.moveMiss!);
  for (const wpn of ['revolver', 'bazooka'] as WeaponKey[]) { const m = newCtl(0, 0, 0, wpn); m.moving = true; assert.equal(spreadOf(m, false), WEAP[wpn].spread * PLAYER.moveSpread); }
});
test('turning on the spot spoils a player’s aim, and standing still brings it back', () => {
  const { g, p } = make(1); place(g, 0, 'tank', X, Z); Object.assign(p.ent!, { x: X - 3, z: Z }); Object.assign(p.c, { x: X - 3, z: Z }); g.joinSquad(p); assert.equal(p.c.wpn, 'cannon'); let s = 1; const press = (b: number, n: number) => { for (let i = 0; i < n; i++) { p.cmds.push({ s: s++, b: b | BTN.DRIVE, y: 0, p: 0 }, { s: s++, b: b | BTN.DRIVE, y: 0, p: 0 }); g.step(DT); } };
  press(0, 5); assert.equal(spreadOf(p.c, false), WEAP.cannon.spread); press(BTN.LEFT, 15); assert.ok(!p.c.moving); assert.ok(spreadOf(p.c, false) > WEAP.cannon.spread * 2); press(0, 30); assert.equal(spreadOf(p.c, false), WEAP.cannon.spread);
});
test('the computer’s shells miss now and then standing at 35 m, and mostly on the move', () => {
  const near = shoot('computer', 'tank', 20, false, 'tank'), far = shoot('computer', 'tank', 35, false, 'tank'), go = shoot('computer', 'tank', 35, true, 'tank'); assert.ok(near.direct > 0.85, `20 m ${near.direct}`); assert.ok(far.direct > 0.5 && far.direct < 0.9, `35 m ${far.direct}`); assert.ok(go.direct < far.direct * 0.6, `moving ${go.direct}`);
  const men = shoot('computer', 'tank', 35, false, 'squad'), run = shoot('computer', 'tank', 35, true, 'squad'); assert.ok(men.dead > 0.6, `a blast still tells: ${men.dead}`); assert.ok(run.dead < men.dead * 0.75, `${run.dead} of ${men.dead}`);
});
test('a player’s shells scatter too, and more on the move', () => {
  const still = shoot('player', 'tank', 35, false, 'squad'), go = shoot('player', 'tank', 35, true, 'squad'), tank = shoot('player', 'tank', 35, false, 'tank'), run = shoot('player', 'tank', 35, true, 'tank'); assert.ok(tank.direct > 0.9, `at a tank, standing: ${tank.direct}`); assert.ok(run.direct < tank.direct - 0.1, `moving: ${run.direct}`); assert.ok(still.dead > 0.8, `${still.dead}`); assert.ok(go.dead < still.dead * 0.85, `${go.dead} of ${still.dead}`);
});
test('the number for the move is what counts, and a bazooka crew has none', () => {
  const at = (k: number) => { applyTuning({ 'weapons.cannon.moveMiss': k }); return shoot('computer', 'tank', 35, true, 'tank').direct; }; assert.equal(at(1), shoot('computer', 'tank', 35, false, 'tank').direct); assert.ok(at(1) > at(3) && at(3) > at(8)); applyTuning({}); assert.equal(shoot('computer', 'bazooka', 30, true, 'tank').direct, shoot('computer', 'bazooka', 30, false, 'tank').direct);
});
