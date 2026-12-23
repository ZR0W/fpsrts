// The supply truck's medics: who gets better near it, what keeps them away, and who is told.
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { BTN } from '../shared/control.ts';
import { OFFICER, PINNED, REPAIR, SATCHEL, SQUAD, SQUAD_KEYS, SUPPLY, TYPES, type SquadType, type Team } from '../shared/defs.ts';
import type { MapDef } from '../shared/map.ts';
import { decodeSnapshot, encodeSnapshot } from '../shared/protocol.ts';
import { applyTuning } from '../shared/tuning.ts';
import { World } from '../shared/world.ts';
import { aliveMen, Game, type Player, type Soldier, type Squad } from '../sim/game.ts';
import { viewFor } from '../sim/view.ts';
import { SMALL } from './small-map.ts';

afterEach(() => applyTuning({}));
const DT = 1 / 30, OPEN: MapDef = { ...SMALL, buildings: [], grass: [], hedges: [], supply: 0 };
/** a truck of the Allies that stays at x, 0, and nobody else but the players */
const field = (x = 0, map = OPEN) => {
  const g = new Game(new World(map), { seed: 3, difficulty: 'normal', tickets: 500, sandbox: false }, ([[1, 0, 'officer'], [2, 1, 'officer'], [3, 0, 'commander'], [4, 1, 'commander'], [5, 0, 'officer'], [6, 0, 'spectator']] as const).map(([id, team, role]) => ({ id, name: `P${id}`, team, role, color: id })));
  g.freezeAI = true; for (const s of [...g.soldiers]) if (s.sq) g.kill(s); g.supply.sq = g.spawnSquad(0, 'truck', x, 0); g.supply.think = 1e9; g.events = []; return { g, me: g.players.get(1)!, foe: g.players.get(2)!, truck: g.supply.sq.men[0] };
};
const go = (g: Game, s: number) => { for (let i = 0; i < Math.round(s * 30); i++) { g.step(DT); g.events = []; } };
const put = (p: Player, x: number, z: number) => { Object.assign(p.ent!, { x, z }); Object.assign(p.c, { x, z }); p.eye = { x, z }; };
let seq = 1; const press = (g: Game, p: Player, b: number, secs = 0) => { const n = Math.max(1, Math.round(secs * 60)); for (let i = 0; i < n; i += 2) { for (let k = 0; k < Math.min(2, n - i); k++) p.cmds.push({ s: seq++, b, y: 0, p: 0 }); g.step(DT); } };
const squad = (g: Game, team: Team, type: SquadType, x: number, z = 0, hp = 20) => { const q = g.spawnSquad(team, type, x, z); for (const m of q.men) m.hp = hp; return q; };
const near = (a: number, b: number, why = '') => assert.ok(Math.abs(a - b) < 0.6, `${why} ${a}, not ${b}`), hp = (q: Squad) => q.men.map(m => m.hp), hurt = (q: Squad) => q.men.every(m => m.hp === 20);
const foot = SQUAD_KEYS.filter(t => !TYPES[t].vehicle), told = (g: Game, id: number) => decodeSnapshot(encodeSnapshot(viewFor(g, g.players.get(id)!, true)).buffer).head;

test('every squad on foot and officers get better in the circle, but not outside it, and not the enemy', () => {
  applyTuning({ 'officer.rest': 0 }); /* what officers do by themselves: tests/lead.test.ts */ assert.equal(foot.length, 5); assert.ok(SUPPLY.heal < SQUAD.heal && SUPPLY.heal < OFFICER.heal, 'HQ is quicker');
  for (const type of foot) { const { g } = field(), a = squad(g, 0, type, 10), b = squad(g, 0, type, 0, SUPPLY.near + 8), e = squad(g, 1, type, -10); for (const m of [...a.men, ...b.men, ...e.men]) m.rel = 1e9; e.mortarCd = a.mortarCd = 1e9; go(g, 4); for (const h of hp(a)) near(h, 20 + 4 * SUPPLY.heal, type); assert.ok(hurt(b), `${type} outside`); assert.ok(hurt(e), `${type} of the enemy`); }
  const { g, me, foe } = field(), far = g.players.get(5)!; put(me, 5, 5); put(foe, 40, 40); put(far, -40, 40); for (const p of [me, foe, far]) p.ent!.hp = 50; go(g, 4); near(me.ent!.hp, 50 + 4 * SUPPLY.heal); assert.equal(foe.ent!.hp, 50); assert.equal(far.ent!.hp, 50);
  put(foe, 5, -5); foe.ent!.hp = 50; go(g, 4); assert.equal(foe.ent!.hp, 50, 'an enemy officer beside it');
});
test('nobody gets better while one of the squad has just fired, been hit or fallen', () => {
  const stop = (what: (g: Game, q: Squad) => void, type: SquadType = 'rifle') => { const { g } = field(), q = squad(g, 0, type, 10); go(g, 1); const was = q.men[1].hp; assert.ok(was > 20); what(g, q); const at = q.men[1].hp; go(g, SUPPLY.quiet - 0.2); assert.equal(q.men[1].hp, at, 'still in the fight'); assert.ok(!q.men.some(m => m.mended)); go(g, 1.2); near(q.men[1].hp, at + SUPPLY.heal, 'starts again'); };
  stop((g, q) => g.damage(q.men[0], 1, null)); stop((g, q) => { g.damage(q.men[0], 999, null); assert.ok(!q.men[0].alive); });
  stop((g, q) => { const e = squad(g, 1, 'rifle', 35, 0, 1e5); for (const m of e.men) { m.maxhp = 1e5; m.rel = 1e9; } for (const m of q.men.slice(1)) m.rel = 1e9; for (let i = 0; i < 300 && q.men[0].lastCombat < 0; i++) g.step(DT); assert.ok(q.men[0].lastCombat > 0, 'he fired'); for (const m of e.men) g.kill(m); });
});
test('one shot dead, and his replacement from the truck does not hide it', () => {
  const { g } = field(), q = squad(g, 0, 'rifle', 10), m = q.men[1]; g.damage(q.men[0], 999, null); assert.equal(aliveMen(q).length, 4); g.supply.manT = SUPPLY.every - 1; go(g, 2); assert.equal(aliveMen(q).length, 5, 'the new man is here'); go(g, SUPPLY.quiet - 2.3); assert.equal(m.hp, 20); go(g, 1.3); near(m.hp, 25);
});
test('not while suppressed', () => { const { g } = field(), q = squad(g, 0, 'rifle', 10); const at = TYPES.rifle.nerve.suppressed; q.supp = at + 1; go(g, Math.log((at + 1) / (at * PINNED.hold)) / PINNED.fade - 0.1); assert.ok(hurt(q)); go(g, 1.1); near(q.men[0].hp, 25); });
test('a mortar crew that is shelling is in the fight, but its shells give it away no more than before', () => {
  const { g } = field(), q = squad(g, 0, 'mortar', 10), e = squad(g, 1, 'rifle', 50, 0, 1e6); for (const m of e.men) m.rel = 1e9; g.reveal[0] = true; let shells = 0; for (let i = 0; i < 40 * 30; i++) { g.step(DT); shells += g.events.filter(x => x.e === 'shell').length; g.events = []; if (shells) break; } assert.equal(shells, 1);
  const was = hp(q); go(g, 3); assert.deepEqual(hp(q), was); assert.equal(q.men[0].lastCombat, -99);
});
test('players: shots, throws and the satchel charge count, and so does what they did before changing bodies', () => {
  const calm = (g: Game, s: Soldier, why: string) => { const was = s.hp; go(g, SUPPLY.quiet - 0.5); assert.equal(s.hp, was, why); go(g, 1.5); assert.ok(s.hp > was, `${why}: then it goes on`); };
  for (const [slot, why] of [[BTN.SLOT1, 'revolver'], [BTN.SLOT2, 'grenade'], [BTN.SLOT3, 'smoke']] as const) { const { g, me } = field(); put(me, 10, 0); me.ent!.hp = 50; press(g, me, slot); press(g, me, 0, 1); press(g, me, BTN.TRIG | BTN.FIRE); assert.ok(g.t - me.ent!.lastCombat < 0.1, why); calm(g, me.ent!, why); }
  { const { g, me } = field(); put(me, -40, 0); press(g, me, BTN.SLOT5); press(g, me, BTN.FIRE, SATCHEL.plant + 0.1); assert.ok(me.c.laid); put(me, 10, 0); me.ent!.hp = 50; press(g, me, BTN.SETUP); assert.ok(!me.c.laid); assert.equal(me.ent!.lastCombat, -99, 'setting it off gives nobody away'); calm(g, me.ent!, 'satchel'); }
  const { g, me } = field(), q = squad(g, 0, 'rifle', 10); put(me, q.men[0].x, q.men[0].z); me.ent!.hp = 50; me.ent!.lastCombat = g.t; press(g, me, BTN.USE); assert.equal(me.ent!.sq, q); assert.equal(me.officer!.hp, 50); let was = hp(q); go(g, 3); assert.deepEqual(hp(q), was, 'he brings his fight along');
  go(g, 4); assert.ok(q.men.every(m => m.hp > 20), 'a led squad, its leader too'); assert.ok(me.officer!.hp > 50, 'and that is his own body'); me.ent!.lastCombat = g.t; press(g, me, BTN.USE); assert.equal(me.ent, me.officer); calm(g, me.officer!, 'and takes it with him');
});
test('it stops at full health, brings nobody back, and stops when the truck is gone', () => {
  const { g, truck } = field(), q = squad(g, 0, 'hmg', 10), most = TYPES.hmg.hp, dead = q.men[2]; q.men[0].hp = most - 1; g.supply.manT = -1e9; g.kill(dead); go(g, 1); assert.equal(q.men[0].hp, most); assert.ok(!q.men[0].mended); assert.ok(q.men[1].mended); assert.equal(dead.hp, 0); assert.ok(!dead.alive);
  g.kill(truck); go(g, DT); const was = q.men[1].hp; assert.ok(!q.men[1].mended); go(g, 5); assert.equal(q.men[1].hp, was); assert.ok(was < most);
});
test('at HQ it adds nothing to the healing there, unless the host makes it the faster one', () => {
  const run = (heal: number) => { applyTuning({ 'supply.heal': heal }); const { g, me } = field(-80), q = squad(g, 0, 'rifle', -78); put(me, -80, 5); me.ent!.hp = 50; go(g, 2); return [q.men[0].hp, me.ent!.hp]; };
  let [a, b] = run(SUPPLY.heal); near(a, 20 + 2 * SQUAD.heal); near(b, 50 + 2 * OFFICER.heal); [a, b] = run(15); near(a, 50); near(b, 80);
});
test('the host can change it during a match', () => {
  const { g } = field(), q = squad(g, 0, 'rifle', 10); applyTuning({ 'supply.heal': 20 }); go(g, 1); near(q.men[0].hp, 40); applyTuning({ 'supply.heal': 0 }); go(g, 1); near(q.men[0].hp, 40); assert.ok(!q.men[0].mended);
  applyTuning({ 'supply.quiet': 1 }); g.damage(q.men[1], 1, null); const was = q.men[0].hp; go(g, 2); near(q.men[0].hp, was + SUPPLY.heal); applyTuning({ 'supply.near': 3 }); const at = q.men[0].hp; go(g, 1); assert.equal(q.men[0].hp, at);
});
test('jeeps and tanks beside it mend by themselves as everywhere, no faster, and the truck never does', () => {
  assert.ok(REPAIR.rate > SUPPLY.heal); const { g, truck } = field(), all = (['jeep', 'tank'] as const).flatMap((t, i) => [squad(g, 0, t, 10, i * 8 - 4, 100), squad(g, 0, t, -60, i * 20 - 10, 100)]); truck.hp = 100; for (const q of all) q.men[0].lastCombat = 0; go(g, REPAIR.after - 0.1); assert.ok(all.every(q => q.men[0].hp === 100)); go(g, 4.1); for (const q of all) near(q.men[0].hp, 100 + 4 * REPAIR.rate); assert.ok(all.every(q => !q.men[0].mended)); assert.equal(truck.hp, 100);
});
test('the officer and his commander are told while it happens, and nobody else', () => {
  const { g, me, foe } = field(), q = squad(g, 0, 'rifle', 10), idle = squad(g, 0, 'sniper', -10, 0, TYPES.sniper.hp); put(me, 5, 5); put(foe, 20, 5); for (const m of [...q.men, ...idle.men]) m.rel = 1e9; go(g, 1);
  const cards = () => Object.fromEntries(told(g, 3).slow!.cmd!.squads.map(s => [s.id, s.heal])); assert.deepEqual(cards(), { [q.id]: true, [idle.id]: false }); assert.equal(told(g, 1).me!.heal, false, 'he is well himself'); me.ent!.hp = 50; go(g, DT); assert.equal(told(g, 1).me!.heal, true);
  for (const id of [2, 4, 6]) assert.ok(!JSON.stringify(told(g, id)).includes('"heal":true'), `player ${id}`); assert.ok(!('mended' in viewFor(g, foe, true).ents[0]));
  g.damage(q.men[0], 1, null); go(g, DT); assert.equal(cards()[q.id], false); q.supp = 0; me.ent!.hp = me.ent!.maxhp; for (const m of q.men) m.lastCombat = -99; put(me, q.men[0].x, q.men[0].z); press(g, me, BTN.USE); go(g, 1); assert.equal(me.ent!.sq, q); me.ent!.hp = me.ent!.maxhp; go(g, DT); assert.equal(told(g, 1).me!.heal, true, 'one of his men');
});
