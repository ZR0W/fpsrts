// The Axis set pieces: a mortar pit, a lookout tower and a dump, on the small flat map.
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { DUMP, FIRE, MORTAR_PIT, STRIKE, TOWER, TYPES, WEAP, type SquadType, type Team } from '../shared/defs.ts';
import type { MapDef, SetPieceDef } from '../shared/map.ts';
import { decodeSnapshot, encodeSnapshot } from '../shared/protocol.ts';
import { applyTuning } from '../shared/tuning.ts';
import { World } from '../shared/world.ts';
import { aliveMen, Game } from '../sim/game.ts';
import { commanderAI } from '../sim/ai.ts';
import { viewFor } from '../sim/view.ts';
import { ASIDE, SMALL } from './small-map.ts';

afterEach(() => applyTuning({}));
/** an empty field with these on it, and nobody but their crews */
const field = (...setpieces: SetPieceDef[]) => {
  const M: MapDef = { ...SMALL, points: ASIDE, buildings: [], grass: [], hedges: [], setpieces }, g = new Game(new World(M), { seed: 3, difficulty: 'normal', tickets: 500, sandbox: false }, [{ id: 1, name: 'A', team: 0, role: 'officer', color: 1 }, { id: 2, name: 'B', team: 0, role: 'commander', color: 2 }, { id: 3, name: 'C', team: 1, role: 'commander', color: 3 }]);
  g.freezeAI = true; for (const s of [...g.soldiers]) if (s.sq && !s.sq.fixed) g.kill(s); return g;
};
const go = (g: Game, s: number) => { for (let i = 0; i < s * 30; i++) g.step(1 / 30); };
const last = (g: Game, team: Team, type: SquadType, x: number, z: number) => { const q = g.spawnSquad(team, type, x, z); for (const m of q.men) m.hp = m.maxhp = 1e6; return q; };
const mid = { x: 20, z: 0 };
/** an officer's smoke, burning there */
const mark = (g: Game) => { g.smokes.push({ id: 9999, x: mid.x, z: mid.z, team: 0, until: 1e9 }); };

test('a mortar pit: the crew never moves, shells what the Axis can see, and killing it is the end of the pit', () => {
  const g = field({ kind: 'mortar', ...mid }), p = g.world.pieces[0], q = g.pieces[0].sqs[0]; assert.equal(aliveMen(q).length, MORTAR_PIT.crew); assert.ok(!g.squadsOf(1).includes(q), 'nobody commands it');
  const at = q.men.map(m => [m.x, m.z]), foe = last(g, 0, 'rifle', mid.x - 45, 0); last(g, 1, 'sniper', mid.x - 5, 20); let shells = 0; g.order(q, 'move', 0, 0); g.order(q, 'retreat');
  for (let i = 0; i < 20 * 30; i++) { g.step(1 / 30); shells += g.events.filter(e => e.e === 'shell' && e.team === 1).length; g.events = []; } assert.ok(shells >= 2, `${shells} shells`); assert.ok(foe.men.some(m => m.hp < 1e6)); assert.deepEqual(q.men.map(m => [m.x, m.z]), at);
  assert.ok(g.standing(p)); for (const m of [...q.men]) g.kill(m); assert.ok(!g.standing(p)); assert.equal(g.pieceStates(0)[0], 2); assert.ok(g.events.some(e => e.e === 'msg' && e.team === 0 && /destroyed/.test(e.text)));
});
test('a tower: sniper teams start on it and see over a wall that hides them from the ground', () => {
  const g = field({ kind: 'tower', ...mid }), p = g.world.pieces[0], W = g.world, men = g.pieces[0].sqs.flatMap(q => q.men); assert.equal(men.length, TOWER.teams * TYPES.sniper.men); assert.equal(men.filter(m => m.w === 'sniper').length, TOWER.teams);
  for (const m of men) assert.equal(W.stand(m.x, m.z), W.ground(m.x, m.z) + TOWER.height); assert.equal(W.stand(mid.x + 4, mid.z), W.ground(mid.x + 4, mid.z)); const o = { x: mid.x - 1, z: mid.z }; W.pushOut(o, 0.35); assert.ok(!W.towerAt(o.x, o.z), 'nobody walks in under it');
  const tall = new World({ ...g.world.map, buildings: [[mid.x - 8, 0, 2, 20, 4.4]] }); assert.ok(tall.los(mid.x, 0, mid.x - 40, 0)); applyTuning({ 'tower.height': 3 }); assert.ok(!tall.los(mid.x, 0, mid.x - 40, 0)); applyTuning({});
  const foe = last(g, 0, 'rifle', mid.x - 50, 0); go(g, 15); assert.ok(foe.men.some(m => m.hp < 1e6), 'they shoot from up there'); assert.ok(g.standing(p));
});
test('men can be shot off a tower, by the computer and by a player looking up', () => {
  const g = field({ kind: 'tower', ...mid }), men = g.pieces[0].sqs.flatMap(q => q.men); last(g, 0, 'rifle', mid.x - 22, 0); last(g, 0, 'rifle', mid.x - 22, 8); go(g, 60); assert.ok(men.every(m => !m.alive), 'riflemen clear it'); assert.ok(men.every(m => !g.world.towerAt(m.x, m.z)), 'they fall over the edge'); assert.ok(g.standing(g.world.pieces[0]), 'bullets do nothing to the tower');
  const h = field({ kind: 'tower', ...mid }), me = h.players.get(1)!, m = h.pieces[0].sqs[0].men[0]; for (const s of h.soldiers) s.rel = 1e9; Object.assign(me.ent!, { x: m.x - 20, z: m.z }); Object.assign(me.c, { x: m.x - 20, z: m.z, wpn: 'rifle' });
  me.c.yaw = Math.PI / 2; me.c.pitch = Math.atan2(TOWER.height + 1.2 - 1.62, 20); applyTuning({ 'weapons.rifle.spread': 0 }); h.step(1 / 30); (h as unknown as { playerFire(p: typeof me): void }).playerFire(me); const left = () => h.pieces[0].sqs.flatMap(q => q.men).reduce((n, q) => n + Math.max(0, q.hp), 0), hp = left(); assert.ok(hp < h.pieces[0].sqs.flatMap(q => q.men).reduce((n, q) => n + q.maxhp, 0), 'hit from the ground');
  const lie = me.c.pitch; me.c.pitch = 0; (h as unknown as { playerFire(p: typeof me): void }).playerFire(me); assert.equal(left(), hp, 'a level shot passes under him'); assert.ok(lie > 0.2);
});
test('explosives bring a tower down, with everyone on it, and rockets hit its platform', () => {
  const g = field({ kind: 'tower', ...mid }), W = g.world, p = W.pieces[0], men = g.pieces[0].sqs.flatMap(q => q.men), boom = (n: number) => { for (let i = 0; i < n; i++) (g as unknown as { explode(a: object, t: Team, s: null, w: object): void }).explode({ x: mid.x - 2.4, z: 0 }, 0, null, WEAP.mortar); };
  assert.ok(Math.abs(W.rayWorld({ x: mid.x - 20, y: TOWER.height - 0.1, z: 0 }, { x: 1, y: 0, z: 0 }) - 17.8) < 0.1, 'the platform'); assert.equal(W.rayWorld({ x: mid.x - 20, y: 3, z: 0 }, { x: 1, y: 0, z: 0 }, 60), 60, 'air between the legs');
  boom(1); assert.ok(men.every(m => m.hp === m.maxhp), 'a blast at its foot does not reach the platform'); assert.ok(g.standing(p)); boom(Math.ceil(TOWER.hp / WEAP.mortar.dmg.explosion)); assert.ok(!g.standing(p)); assert.ok(men.every(m => !m.alive)); assert.equal(W.stand(mid.x, 0), W.ground(mid.x, 0)); assert.ok(W.clearPath(mid.x - 6, 0, mid.x + 6, 0), 'the way is free');
});
test('a dump: blasts and enough bullets set it off, and it hurts both sides and the walls around it', () => {
  const g = field({ kind: 'dump', ...mid }), W = g.world, p = W.pieces[0], near = [g.spawnSquad(0, 'rifle', mid.x + 5, 0), g.spawnSquad(1, 'rifle', mid.x + 5, 0)], far = g.spawnSquad(0, 'rifle', mid.x + DUMP.radius + 8, 0), before = W.broken;
  for (let i = 0, n = Math.ceil(DUMP.hp / (WEAP.rifle.dmg.bullet * DUMP.takes.bullet)); i < n; i++) { assert.ok(g.standing(p), `gone after ${i} shots`); if (W.wear(p.ob!, WEAP.rifle.dmg)) (g as unknown as { fell(o: object, s: null): void }).fell(p.ob!, null); }
  assert.ok(!g.standing(p)); for (const q of near) assert.ok(q.men.every(m => !m.alive)); assert.ok(far.men.every(m => m.hp === m.maxhp)); assert.notEqual(W.broken, before); assert.ok(W.obs.filter(o => o.piece === 0 && !o.body && o.broken).length > 1, 'its own sandbags go too'); assert.ok(g.events.some(e => e.e === 'boom' && e.fire && e.k > 2));
  const h = field({ kind: 'dump', ...mid }); h.teams[0].strikeCd = 0; h.teams[0].mp = 1000; assert.match(h.airstrike(0, mid.x, 0, 0)!, /officer must mark/); mark(h); assert.equal(h.airstrike(0, mid.x, 0, 0), null); go(h, STRIKE.delay + 3); assert.ok(!h.standing(h.world.pieces[0]));
});
test('the computer bombs a tower, and saves up for it, only once the target is confirmed', () => {
  const known = () => { const g = field({ kind: 'tower', ...mid }); g.pieces[0].seen[0] = true; Object.assign(g.teams[0], { strikeCd: 0, mp: 1000 }); return g; };
  const g = known(); commanderAI(g, 0); assert.equal(g.strikes.length, 0, 'found, but nobody has marked it'); assert.equal(g.teams[0].queue.length, 1, 'so it goes on building'); mark(g); commanderAI(g, 0); assert.equal(g.strikes.length, 1); assert.deepEqual([g.strikes[0].x, g.strikes[0].z], [mid.x, mid.z]);
  const h = known(); h.teams[0].strikeCd = 5; for (let i = 0; i < 5; i++) h.spawnSquad(0, 'rifle', -70, i * 6 - 12); mark(h); commanderAI(h, 0); assert.equal(h.teams[0].queue.length, 0, 'saves up'); h.smokes = []; commanderAI(h, 0); assert.equal(h.teams[0].queue.length, 1, 'but not for a target it may not bomb');
});
test('with nobody playing an officer, squads that watch a tower confirm it for the computer', () => {
  const g = field({ kind: 'tower', ...mid }); g.players.get(1)!.connected = false; assert.ok(!g.hasOfficer(0)); last(g, 0, 'rifle', mid.x - 30, 0); for (const m of g.pieces[0].sqs.flatMap(q => q.men)) m.hp = m.maxhp = 1e6; Object.assign(g.teams[0], { strikeCd: 0, mp: 1000 });
  go(g, FIRE.aiSpot - 1); commanderAI(g, 0); assert.equal(g.strikes.length, 0, 'too soon'); go(g, 2); commanderAI(g, 0); assert.equal(g.strikes.length, 1); assert.ok(Math.abs(g.strikes[0].x - mid.x) < 1);
});
test('one dump sets off the next, and a config change reaches those already standing', () => {
  const g = field({ kind: 'dump', x: 20, z: 0 }, { kind: 'dump', x: 30, z: 0 }), [a, b] = g.world.pieces; a.ob!.hp = 1; b.ob!.hp /= 2; applyTuning({ 'dump.hp': DUMP.hp * 2 }); g.retuned(); assert.equal(b.ob!.hp, b.ob!.max / 2); applyTuning({}); g.retuned();
  g.world.wear(a.ob!, { bullet: 0, explosion: 99, piercing: 0 }); (g as unknown as { fell(o: object, s: null): void }).fell(a.ob!, null); assert.ok(!g.standing(a) && !g.standing(b));
});
test('a side learns of a set piece by seeing it, or when an officer pings it, and then remembers', () => {
  const g = field({ kind: 'dump', ...mid }), [ada, bo, cy] = [1, 2, 3].map(i => g.players.get(i)!), slow = (p: typeof ada) => decodeSnapshot(encodeSnapshot(viewFor(g, p, true)).buffer).head.slow!.pieces; go(g, 0.5); assert.deepEqual([slow(bo), slow(cy)], [[0], [1]]);
  const scout = g.spawnSquad(0, 'rifle', mid.x - 30, 0); go(g, 0.5); assert.deepEqual(slow(bo), [1]); for (const m of [...scout.men]) g.kill(m); go(g, 0.5); assert.deepEqual(slow(bo), [1]);
  const h = field({ kind: 'tower', ...mid }), me = h.players.get(1)!; for (const s of h.soldiers) s.rel = 1e9; Object.assign(me.ent!, { x: -60, z: 0 }); Object.assign(me.c, { x: -60, z: 0, wpn: 'binoc' }); h.spot(me, mid.x - 2, 0); assert.equal(h.pieceStates(0)[0], 1); assert.ok(h.events.some(e => e.e === 'mark' && e.what === 'enemy lookout tower'));
});
