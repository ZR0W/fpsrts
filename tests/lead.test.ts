// Officers in squads: one man more with his own body, the squad's weapon in his hands, what his lead is worth, and nothing to be gained by coming and going.
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { afterShot, BTN, newCtl, stepControl, type Cmd, type Ctl } from '../shared/control.ts';
import { RECEIVED, HMG, kitOf, LEAD, OFFICER, PINNED, PLAYER, SATCHEL, SQUAD, SQUAD_KEYS, STUCK, SUPPLY, TYPES, WEAP, wrapA, type SquadType, type Team } from '../shared/defs.ts';
import { gunArc } from '../shared/lead.ts';
import type { MapDef } from '../shared/map.ts';
import { decodeSnapshot, encodeSnapshot } from '../shared/protocol.ts';
import { applyTuning } from '../shared/tuning.ts';
import { World } from '../shared/world.ts';
import { aliveMen, Game, type NewPlayer, type Player, type Soldier, type Squad } from '../sim/game.ts';
import { playerHit, shakenAim, soldiersOf } from '../sim/lead.ts';
import { viewFor } from '../sim/view.ts';
import { SMALL } from './small-map.ts';

afterEach(() => applyTuning({}));
const DT = 1 / 30, OPEN: MapDef = { ...SMALL, buildings: [], grass: [], hedges: [] };
const PLAYERS: NewPlayer[] = ([[1, 0, 'officer'], [2, 0, 'officer'], [3, 0, 'commander'], [4, 1, 'commander'], [5, 1, 'officer'], [6, 0, 'spectator']] as const).map(([id, team, role]) => ({ id, name: `P${id}`, team, role, color: id }));
const field = (map = OPEN, sandbox = false) => {
  const g = new Game(new World(map), { seed: 3, difficulty: 'normal', tickets: 500, sandbox }, PLAYERS); g.freezeAI = true; for (const s of [...g.soldiers]) if (s.sq) g.kill(s); g.step(DT); g.events = [];
  const p = (id: number) => g.players.get(id)!; put(p(1), 0, 0); put(p(2), -60, 40); put(p(5), 60, 50); return { g, me: p(1), mate: p(2), foe: p(5) };
};
const put = (p: Player, x: number, z: number) => { Object.assign(p.ent!, { x, z }); Object.assign(p.c, { x, z }); p.eye = { x, z }; };
const go = (g: Game, s: number) => { for (let i = 0; i < Math.round(s * 30); i++) { g.step(DT); g.events = []; } };
let seq = 1; const press = (g: Game, p: Player, b: number, secs = 0, y = p.c.yaw) => { const n = Math.max(1, Math.round(secs * 60)); for (let i = 0; i < n; i += 2) { for (let k = 0; k < Math.min(2, n - i); k++) p.cmds.push({ s: seq++, b, y, p: 0 }); g.step(DT); } };
/** a squad that stands about and never fires; its special weapon, if any, is 1 m from x, z */
const squad = (g: Game, type: SquadType, x = 0, z = 0, team: Team = 0) => { const q = g.spawnSquad(team, type, x, z); q.men.forEach((m, i) => Object.assign(m, { x: x + 1 + i, z, tgt: null })); return q; };
const join = (g: Game, p: Player, q: Squad) => { put(p, q.men[0].x - 1, q.men[0].z); press(g, p, BTN.USE); assert.equal(p.ent!.sq, q); };
const holds = (q: Squad, w: string) => q.men.filter(m => m.alive && m.w === w), told = (g: Game, p: Player) => decodeSnapshot(encodeSnapshot(viewFor(g, p, true)).buffer);
const foot = SQUAD_KEYS.filter(t => !TYPES[t].vehicle), near = (a: number, b: number, by = 0.6, why = '') => assert.ok(Math.abs(a - b) < by, `${why} ${a}, not ${b}`);

test('he joins as one more man, where he stands, with his own health, and takes the special weapon', () => {
  for (const type of foot) {
    const { g, me } = field(), q = squad(g, type), T = TYPES[type], heavy = T.heavy, was = [...q.men]; me.ent!.hp = 150; me.ent!.lastCombat = g.t; put(me, 0, 0); press(g, me, BTN.USE);
    assert.equal(me.ent, me.officer); assert.equal(me.ent!.sq, q); assert.ok(!me.ent!.inactive); near(me.ent!.x, 0, 0.01); assert.equal(q.men.length, T.men + 1); assert.ok(was.every(m => m.alive && q.men.includes(m)));
    assert.equal(me.ent!.hp, 150); assert.equal(me.ent!.maxhp, OFFICER.hp); assert.equal(me.c.wpn, heavy ?? 'rifle'); assert.equal(me.ent!.w, me.c.wpn); if (heavy) assert.equal(holds(q, heavy).length, 1, 'one gun, not two'); assert.equal(heavy ? holds(q, 'srifle').length + holds(q, 'ssmg').length : holds(q, 'rifle').length, heavy ? T.men : T.men + 1);
    assert.deepEqual([...kitOf(type, me.c.wpn)], heavy ? [heavy] : ['rifle', 'revolver'], 'none of his own things'); for (const b of [BTN.SLOT2, BTN.SLOT3, BTN.SLOT4, BTN.SLOT5]) press(g, me, b); assert.ok(['rifle', 'revolver', heavy].includes(me.c.wpn));
    press(g, me, BTN.USE); assert.equal(me.ent!.sq, null); assert.equal(me.ent!.w, 'revolver'); assert.equal(me.c.wpn, 'revolver'); assert.deepEqual(q.men, was); if (heavy) assert.equal(holds(q, heavy).length, 1); assert.equal(q.leader, null); assert.ok(q.alive);
  }
});
test('hits do him the harm they do an officer, not a man of that squad', () => {
  applyTuning({ 'units.sniper.takes.bullet': 0.5 }); const { g, me } = field(), q = squad(g, 'sniper'); join(g, me, q); const was = me.ent!.hp, esc = q.men[0], h = esc.hp; me.ent!.moving = esc.moving = false; g.damage(me.ent!, 40, null); g.damage(esc, 40, null); near(was - me.ent!.hp, 40 * RECEIVED.still, 0.01); near(h - esc.hp, 20 * RECEIVED.still, 0.01);
  applyTuning({ 'units.sniper.hp': 150 }); g.retuned(); assert.equal(me.ent!.maxhp, OFFICER.hp); assert.equal(esc.maxhp, 150);
});
test('the gun he takes over is as its crew left it, and the crew gets it back as he leaves it', () => {
  const { g, me } = field(), q = squad(g, 'hmg'), gun = q.men[0]; go(g, WEAP.hmg.setup! + 1); gun.ammo = 40; const arc = q.arc!; assert.ok(arc !== null); put(me, gun.x - 1, gun.z); press(g, me, BTN.USE); assert.equal(me.c.ammo.hmg, 40); assert.equal(me.c.set, 1); near(me.c.setDir, arc, 0.01); assert.equal(gun.ammo, WEAP[gun.w].mag);
  gun.ammo = 2; me.c.ammo.hmg = 0; me.c.rel = 3; for (const m of q.men) if (m !== gun && m !== me.ent) m.x = 12; put(me, gun.x + 1, gun.z); press(g, me, BTN.USE); assert.equal(gun.w, 'hmg'); assert.equal(gun.ammo, 0); near(gun.rel, 3, 0.1); assert.ok(q.setupT >= WEAP.hmg.setup!, 'still set up'); press(g, me, BTN.USE); assert.equal(gun.ammo, 2, 'his own weapon is as he left it'); near(me.c.rel, 3, 0.2);
});
test('a gun that is set up out of reach has to be set up again, both ways', () => {
  const { g, me } = field(), q = squad(g, 'hmg'); go(g, WEAP.hmg.setup! + 1); const gun = q.men.find(m => m.w === 'hmg')!, other = q.men.find(m => m !== gun)!; for (const m of q.men) if (m !== gun) Object.assign(m, { x: 20, z: 0 }); Object.assign(gun, { x: 24, z: 0 }); put(me, 19, 0); g.joinSquad(me); assert.equal(me.c.wpn, 'hmg'); assert.equal(me.c.set, 0);
  press(g, me, BTN.SETUP); press(g, me, 0, 1); assert.equal(me.c.set, 1); for (const m of q.men) if (m !== me.ent) Object.assign(m, { x: 30, z: 0 }); Object.assign(other, { x: 26 }); press(g, me, BTN.USE); assert.equal(other.w, 'hmg', 'the nearest man takes it'); assert.ok(q.setupT < 0.2); assert.equal(q.arc, null);
});
test('coming and going gains nothing: health, rounds, reloads, throws, the satchel charge', () => {
  for (const type of foot) {
    const { g, me } = field(), q = squad(g, type), c = () => me.c; me.ent!.hp = 90; me.ent!.lastCombat = g.t; Object.assign(c().ammo, { revolver: 4, grenade: 0, smoke: 0, rifle: 1 }); c().satch = 40; const t0 = g.t, heavy = TYPES[type].heavy;
    join(g, me, q); if (heavy) c().ammo[heavy] = 0; c().rel = 2.5; if (type === 'rifle') c().ammo.rifle = 0; const swaps = 14; for (let i = 0; i < swaps; i++) { press(g, me, BTN.USE); assert.equal(!!me.ent!.sq, i % 2 === 1); }
    assert.ok(me.ent!.sq === q); assert.equal(me.ent!.hp, 90); assert.equal(q.men.length, TYPES[type].men + 1); assert.equal(c().ammo.revolver, 4); assert.equal(c().ammo.grenade, 0); assert.equal(c().ammo.smoke, 0); assert.ok(c().satch <= 40 && c().satch > 40 - (g.t - t0)); assert.equal(c().ammo[heavy ?? 'rifle'], 0, type); assert.ok(c().rel > 1, `${type}: ${c().rel}`);
    press(g, me, BTN.USE); assert.equal(c().ammo.revolver, 4);
  }
  const { g, me } = field(), q = squad(g, 'sniper'); join(g, me, q); press(g, me, 0, 0.5); press(g, me, BTN.TRIG); const cd = me.c.cd; assert.ok(cd > 1.5); press(g, me, BTN.USE); press(g, me, BTN.USE); near(me.c.cd, cd - 2 * DT, 0.05, 'nor the wait for the next shot');
});
test('a rifle fires no faster for joining again, and a mortar crew no sooner', () => {
  const { g, me } = field(), q = squad(g, 'rifle'); join(g, me, q); press(g, me, 0, 0.5); press(g, me, BTN.TRIG); press(g, me, BTN.USE); press(g, me, BTN.USE); assert.ok(me.c.cd > 1); assert.equal(me.c.ammo.rifle, WEAP.rifle.mag - 1);
  const m = squad(g, 'mortar', 30, 0); m.mortarCd = 2; press(g, me, BTN.USE); put(me, 30, 0); press(g, me, BTN.USE); assert.equal(me.ent!.sq, m); press(g, me, BTN.USE); near(m.mortarCd, 2 - 2 * DT, 0.05);
});
test('dying: the gun goes to a soldier as it was, he comes back alone', () => {
  const { g, me } = field(), q = squad(g, 'bazooka'); join(g, me, q); me.c.ammo.bazooka = 0; me.c.rel = 4; g.kill(me.ent!); assert.ok(me.dead); assert.equal(q.men.length, 3); assert.equal(me.officer!.sq, null); assert.equal(q.leader, null); assert.ok(q.alive); const [b] = holds(q, 'bazooka'); assert.equal(b.ammo, 0); assert.equal(b.rel, 4); assert.equal(holds(q, 'bazooka').length, 1);
  g.order(q, 'move', 20, 0); assert.equal(q.order.k, 'move', 'the commander has it back'); go(g, OFFICER.respawn + 0.3); assert.ok(!me.dead); assert.equal(me.ent, me.officer); assert.equal(me.ent!.hp, OFFICER.hp); assert.equal(me.c.wpn, 'revolver'); assert.equal(me.ent!.sq, null);
});
test('losing the connection, leaving the match and taking command all take him out of the squad', () => {
  { const { g, me } = field(), q = squad(g, 'hmg'); join(g, me, q); me.ent!.hp = 120; me.ent!.lastCombat = g.t; g.setConnected(me, false); assert.equal(q.men.length, 3); assert.equal(holds(q, 'hmg').length, 1); assert.equal(q.leader, null); assert.equal(me.officer!.sq, null); assert.equal(me.officer!.w, 'revolver'); go(g, 1); g.setConnected(me, true); assert.equal(me.ent, me.officer); assert.equal(me.ent!.hp, 120); assert.equal(me.c.wpn, 'revolver'); assert.equal(me.ent!.ctl, me); }
  { const { g, me } = field(), q = squad(g, 'hmg'); join(g, me, q); g.removePlayer(1); assert.equal(q.men.length, 3); assert.ok(!g.soldiers.includes(me.officer!)); go(g, 1); assert.ok(q.alive); }
  { const { g } = field(OPEN, true), c = g.players.get(3)!; g.toggleView(c); const hq = g.world.map.hq[0], q = squad(g, 'mortar', hq.x, hq.z); join(g, c, q); g.toggleView(c); assert.ok(c.commanding); assert.equal(c.officer!.sq, null); assert.equal(holds(q, 'mortar').length, 1); assert.equal(q.men.length, 3); g.toggleView(c); assert.equal(c.c.wpn, 'revolver'); assert.equal(c.ent!.sq, null); }
});
test('a second officer is one more of the crew; the weapon follows the lead', () => {
  const { g, me, mate } = field(), q = squad(g, 'hmg'); join(g, me, q); put(mate, q.men[1].x, 1); press(g, mate, BTN.USE); assert.equal(mate.ent!.sq, q); const own = mate.c.wpn; assert.ok(own === 'srifle' || own === 'ssmg', own); assert.equal(q.men.length, 5); assert.equal(soldiersOf(q).length, 3); assert.equal(q.leader, me); assert.ok(!told(g, mate).head.me!.sq!.lead);
  me.c.ammo.hmg = 33; mate.c.ammo[own] = 2; put(mate, me.c.x + 1, 0); g.events = []; press(g, me, BTN.USE); assert.equal(q.leader, mate); assert.equal(mate.c.wpn, 'hmg'); assert.equal(mate.ent!.w, 'hmg'); assert.equal(mate.c.ammo.hmg, 33); assert.equal(holds(q, 'hmg').length, 1); assert.ok(g.events.some(e => e.e === 'msg' && e.player === 2 && /You lead the HMG Team now/.test(e.text)));
  g.kill(mate.ent!); assert.equal(holds(q, 'hmg').length, 1); assert.equal(q.men.length, 3); assert.equal(q.leader, null);
});
test('with all its soldiers dead the squad lives on through him, fills up at HQ to its usual number, and ends when he goes', () => {
  const { g, me } = field(), hq = g.world.map.hq[0], q = squad(g, 'hmg', hq.x, hq.z), T = TYPES.hmg; join(g, me, q); for (const m of soldiersOf(q)) g.kill(m); go(g, 0.2); assert.ok(q.alive); assert.equal(aliveMen(q).length, 1); const mp = g.teams[0].mp = 1000; const inc = g.income; g.income = () => 0;
  assert.ok(g.reinforce(q)); go(g, SQUAD.reinforceTime * T.men + 1); assert.equal(soldiersOf(q).length, T.men); assert.equal(aliveMen(q).length, T.men + 1); assert.equal(mp - g.teams[0].mp, T.men * SQUAD.reinforceCost); assert.ok(!q.refill); assert.ok(!g.reinforce(q)); assert.equal(holds(q, 'hmg').length, 1); g.income = inc;
  const c = told(g, g.players.get(3)!).head.slow!.cmd!.squads[0]; assert.equal(c.n, 3); assert.equal(c.off, 1); near(c.hp, 1, 0.01); for (const m of soldiersOf(q)) g.kill(m); assert.ok(q.alive); press(g, me, BTN.USE); assert.ok(!q.alive); go(g, 0.1); assert.ok(!g.squads.includes(q)); assert.ok(me.ent!.alive && me.ent!.ctl === me && me.c.wpn === 'revolver');
  const r = squad(g, 'rifle', hq.x, hq.z); join(g, me, r); for (const m of soldiersOf(r)) g.kill(m); g.kill(me.ent!); assert.ok(!r.alive);
});
test('the supply truck counts soldiers, not him', () => {
  const { g, me } = field({ ...OPEN, supply: 0 }), q = squad(g, 'rifle'); g.supply.sq = g.spawnSquad(0, 'truck', 8, 8); g.supply.think = 1e9; join(g, me, q); g.kill(q.men[0]); go(g, SUPPLY.every + 0.5); assert.equal(soldiersOf(q).length, 5); go(g, SUPPLY.every + 0.5); assert.equal(soldiersOf(q).length, 5);
});
test('a jeep or tank is driven from inside, as ever', () => {
  for (const type of ['jeep', 'tank'] as const) { const { g, me } = field(), q = squad(g, type), v = q.men[0]; put(me, 0, 0); me.ent!.hp = 77; me.ent!.lastCombat = g.t; press(g, me, BTN.USE); assert.equal(me.ent, v); assert.equal(q.men.length, 1); assert.ok(me.officer!.inactive); assert.equal(told(g, g.players.get(3)!).head.slow!.cmd!.squads[0].off, 0); press(g, me, BTN.USE); assert.equal(me.ent, me.officer); assert.equal(me.ent!.hp, 77); assert.ok(q.alive); press(g, me, BTN.USE); g.kill(v); assert.ok(me.dead); go(g, OFFICER.respawn + 0.3); assert.equal(me.ent!.hp, OFFICER.hp); }
});

test('officers get better anywhere after some quiet seconds, slowly, and are told', () => {
  const { g, me } = field(); me.ent!.hp = 100; me.ent!.lastCombat = g.t; go(g, OFFICER.quiet - 0.2); assert.equal(me.ent!.hp, 100); assert.ok(!told(g, me).head.me!.heal); go(g, 5.2); near(me.ent!.hp, 100 + 5 * OFFICER.rest); assert.ok(told(g, me).head.me!.heal); assert.ok(OFFICER.rest < SUPPLY.heal && OFFICER.quiet > SUPPLY.quiet, 'the medics are better');
  me.ent!.hp = me.ent!.maxhp - 1; go(g, 1); assert.equal(me.ent!.hp, OFFICER.hp); assert.ok(!told(g, me).head.me!.heal);
});
test('leading on foot too, but not his men, nor while any of them fights or the squad is suppressed', () => {
  const { g, me } = field(), q = squad(g, 'rifle'); join(g, me, q); me.ent!.hp = 100; q.men[1].hp = 50; go(g, 2); near(me.ent!.hp, 100 + 2 * OFFICER.rest); assert.equal(q.men[1].hp, 50); let was = me.ent!.hp; g.damage(q.men[2], 1, null); go(g, OFFICER.quiet - 0.2); assert.equal(me.ent!.hp, was); go(g, 1.2); near(me.ent!.hp, was + OFFICER.rest);
  was = me.ent!.hp; q.supp = TYPES.rifle.nerve.suppressed + 0.5; go(g, 1); assert.ok(me.ent!.hp - was < 0.1); press(g, me, BTN.USE); go(g, 1); assert.ok(me.ent!.hp > was + 2);
  const j = squad(g, 'jeep'); put(me, 0, 0); g.joinSquad(me); assert.ok(me.officer!.inactive); was = me.officer!.hp; go(g, 2); assert.equal(me.officer!.hp, was, 'not at the wheel'); assert.ok(j.alive);
});
test('HQ, the truck and his own rest never add up: the fastest counts', () => {
  for (const led of [false, true]) {
    const hq = OPEN.hq[0], { g, me } = field({ ...OPEN, supply: 0 }), at = (x: number, z: number) => { put(me, x, z); if (led) for (const m of soldiersOf(q)) Object.assign(m, { x, z }); me.ent!.hp = 60; for (const m of q.men) m.hp = Math.min(m.hp, 20); const was = me.ent!.hp; go(g, 2); return (me.ent!.hp - was) / 2; }; const q = squad(g, 'rifle'); if (led) join(g, me, q);
    near(at(0, 0), OFFICER.rest, 0.15); near(at(hq.x, hq.z), OFFICER.heal, 0.15, 'HQ'); g.supply.sq = g.spawnSquad(0, 'truck', 0, 10); g.supply.think = 1e9; near(at(0, 0), SUPPLY.heal, 0.2, 'truck'); g.supply.sq.men[0].x = hq.x; g.supply.sq.men[0].z = hq.z; near(at(hq.x, hq.z), OFFICER.heal, 0.15, 'both');
  }
});

/** plays the same keys on the server and, from what the server tells the page, on a copy of the body */
function twin(type: SquadType, script: (i: number) => number, yaw: (i: number) => number, n = 500, second = false) {
  const { g, me, mate } = field(), q = squad(g, type); if (second) join(g, mate, q); join(g, me, q); press(g, me, 0, 0.5); const info = () => told(g, me).head.me!; let c: Ctl = structuredClone(info().c); const out: Ctl[] = [];
  for (let i = 0; i < n; i += 2) { const m = info(), cmds: Cmd[] = [0, 1].map(k => ({ s: seq++, b: script(i + k), y: wrapA(yaw(i + k)), p: 0 })); me.cmds.push(...cmds.map(x => ({ ...x }))); g.step(DT); for (const x of cmds) if (stepControl(c, x, g.world, { supp: m.supp, pin: m.pin, pace: m.sq?.pace, fast: m.fast, led: m.sq?.lead ? m.sq.type : null, kit: kitOf(m.sq?.type, c.wpn) }) === 'fire') afterShot(c); assert.deepEqual(JSON.parse(JSON.stringify(c)), JSON.parse(JSON.stringify(me.c)), `${type}, step ${i}`); out.push(structuredClone(c)); c = structuredClone(c); }
  return out;
}
test('page and server agree on every bonus', () => {
  for (const second of [false, true]) for (const type of foot) twin(type, i => (i === 5 || i === 300 ? BTN.SETUP : i % 90 === 80 ? BTN.TRIG | BTN.FIRE : i % 50 < 10 ? BTN.FWD : 0), i => i / 40, 500, second);
});
test('the leader of an HMG team sets it up and packs it in faster, and turns it further', () => {
  const run = twin('hmg', i => (i === 0 || i === 200 ? BTN.SETUP : 0), i => (i < 100 ? 0 : 1.5), 300), up = run.findIndex(c => c.set >= 1) * 2 / 60, down = (run.findIndex((c, i) => i > 100 && c.set <= 0) * 2 - 200) / 60; near(up, LEAD.setup, 0.06); near(down, LEAD.setup, 0.06); near(run[90].yaw, LEAD.arc, 0.001); assert.ok(LEAD.arc > HMG.arc && Math.round(LEAD.arc * 180 / Math.PI) === 32);
  const c = newCtl(0, 0, 0, 'hmg'), w = new World(OPEN); let n = 0; for (stepControl(c, { s: 1, b: BTN.SETUP, y: 0, p: 0 }, w, { supp: false, kit: ['hmg'] }); c.set < 1; n++) stepControl(c, { s: 1, b: 0, y: 0, p: 0 }, w, { supp: false, kit: ['hmg'] }); near(n / 60, 1.4, 0.05); stepControl(c, { s: 1, b: 0, y: 2, p: 0 }, w, { supp: false, kit: ['hmg'] }); near(c.yaw, HMG.arc, 0.001); assert.equal(gunArc(false), HMG.arc);
});
test('the leader of a bazooka team reloads faster; stepping out halfway wins nothing', () => {
  const { g, me } = field(), q = squad(g, 'bazooka'); join(g, me, q); me.c.ammo.bazooka = 0; me.c.rel = WEAP.bazooka.reload; const t = g.t; while (me.c.rel > 0) press(g, me, 0, DT); near(g.t - t, WEAP.bazooka.reload / LEAD.load, 0.1); assert.equal(me.c.ammo.bazooka, 1);
  me.c.rel = 3; press(g, me, BTN.USE); assert.ok(Math.abs(holds(q, 'bazooka')[0].rel - 3) < 0.1);
});
test('pinned riflemen fire on if a player leads them, without moving; nobody else does', () => {
  const shots = (type: SquadType, lead: boolean) => {
    const { g, me } = field(), q = squad(g, type), e = squad(g, 'rifle', 18, 0, 1); if (lead) join(g, me, q); const esc = soldiersOf(q); go(g, 1); for (const m of [...q.men, ...e.men]) { m.maxhp = 1e6; m.hp = 1e6; } for (const m of e.men) m.rel = 1e9; const at = esc.map(m => [m.x, m.z]); let n = 0;
    for (let i = 0; i < 300; i++) { q.supp = STUCK.most; e.supp = 0; g.step(DT); for (const v of g.events) if ((v.e === 'shot' || v.e === 'proj' || v.e === 'shell') && esc.some(m => m.id === v.src)) n++; g.events = []; } assert.deepEqual(esc.map(m => [m.x, m.z]), at); if (n) for (const m of esc) assert.ok(Math.abs(wrapA(Math.atan2(e.px - m.x, e.pz - m.z) - m.yaw)) < 0.4, 'they face the enemy'); return n;
  };
  assert.ok(shots('rifle', true) > 15); assert.equal(shots('rifle', false), 0); for (const t of ['hmg', 'sniper', 'bazooka', 'mortar'] as const) assert.equal(shots(t, true), 0, t);
});
test('led riflemen hit better while suppressed, and the computer hits a sniper leader less: only the leader', () => {
  const { g, me, mate } = field(), q = squad(g, 'rifle'), s = squad(g, 'sniper', 30, 0); assert.equal(shakenAim(q), PINNED.aim); join(g, me, q); assert.equal(shakenAim(q), LEAD.aim); assert.equal(shakenAim(s), PINNED.aim); assert.equal(playerHit(me.ent!), PLAYER.hit); press(g, me, BTN.USE); assert.equal(shakenAim(q), PINNED.aim);
  join(g, me, s); put(mate, 31, 1); press(g, mate, BTN.USE); assert.equal(mate.ent!.sq, s); assert.equal(playerHit(me.ent!), LEAD.hidden); assert.equal(playerHit(mate.ent!), PLAYER.hit);
  const rate = (hidden: number) => { applyTuning({ 'lead.hidden': hidden, 'combat.vary': 0 }); const f = field(), t = squad(f.g, 'sniper'), e = squad(f.g, 'rifle', 20, 0, 1); join(f.g, f.me, t); let n = 0; const o = f.me.ent!; for (let i = 0; i < 3000; i++) { o.hp = 1e6; e.men[0].ammo = 5; (f.g as unknown as { aiFire(a: Soldier, b: Soldier): void }).aiFire(e.men[0], o); if (o.hp < 1e6) n++; } return n / 3000; }; near(rate(0.45) / rate(0.7), 0.45 / 0.7, 0.08);
});
test('he is told what he brings, and who is in the squad; the enemy learns no more than before', () => {
  const { g, me, foe } = field(), q = squad(g, 'hmg'); put(me, 0, 0); g.events = []; g.joinSquad(me); assert.ok(g.events.some(e => e.e === 'msg' && e.player === 1 && /You lead the HMG Team: you set up faster/.test(e.text))); me.ent!.hp = 110; q.men[0].hp = 0.5 * 85; g.step(DT); const v = told(g, me).head.me!; near(v.hp, 0.5, 0.02); assert.deepEqual([v.sq!.n, v.sq!.hp.length], [3, 3], 'his own health is not among theirs');
  put(foe, 20, 0); foe.viewTime = g.t; const seen = told(g, foe), e = seen.ents.find(x => x.id === me.ent!.id)!; assert.ok(e.player && e.w === 'hmg'); assert.ok(!JSON.stringify(seen.head).includes('"off"')); assert.ok(!('rest' in e));
});
test('the satchel charge waits for him, but he cannot set it off from inside the squad', () => {
  const { g, me } = field(); press(g, me, BTN.SLOT5); press(g, me, BTN.FIRE, SATCHEL.plant + 0.1); assert.ok(me.c.laid); const q = squad(g, 'bazooka', 5, 0); join(g, me, q); press(g, me, BTN.SLOT5); press(g, me, BTN.SETUP); assert.equal(g.satchels.length, 1); press(g, me, BTN.USE); press(g, me, BTN.SLOT5); press(g, me, 0, 0.4); press(g, me, BTN.SETUP); assert.equal(g.satchels.length, 0);
});
