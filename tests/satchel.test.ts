// The officer's satchel charge: planting, setting it off, who may know of it, and what becomes of it.
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { BTN, newCtl, stepControl, type Ctl, type FireResult } from '../shared/control.ts';
import { kitOf, OFFICER, SATCHEL, TYPES, WEAP, type SquadType } from '../shared/defs.ts';
import type { MapDef } from '../shared/map.ts';
import { decodeSnapshot, encodeSnapshot } from '../shared/protocol.ts';
import { applyTuning } from '../shared/tuning.ts';
import { World } from '../shared/world.ts';
import { Game, type Player } from '../sim/game.ts';
import { viewFor } from '../sim/view.ts';
import { ASIDE, SMALL } from './small-map.ts';

afterEach(() => applyTuning({}));
const DT = 1 / 30, EMPTY: MapDef = { ...SMALL, points: ASIDE, buildings: [], grass: [], hedges: [] };
const field = (map = EMPTY) => {
  const g = new Game(new World(map), { seed: 3, difficulty: 'normal', tickets: 500, sandbox: false }, ([[1, 0, 'officer'], [2, 1, 'officer'], [3, 0, 'commander'], [4, 1, 'commander'], [5, 0, 'officer'], [6, 0, 'spectator']] as const).map(([id, team, role]) => ({ id, name: `P${id}`, team, role, color: id })));
  g.freezeAI = true; for (const s of [...g.soldiers]) if (s.sq && !s.sq.fixed) g.kill(s); g.events = []; return { g, me: g.players.get(1)!, foe: g.players.get(2)! };
};
const put = (p: Player, x: number, z: number) => { Object.assign(p.ent!, { x, z }); Object.assign(p.c, { x, z }); p.eye = { x, z }; };
let seq = 1; const press = (g: Game, p: Player, b: number, secs = 0) => { const n = Math.max(1, Math.round(secs * 60)); for (let i = 0; i < n; i += 2) { for (let k = 0; k < Math.min(2, n - i); k++) p.cmds.push({ s: seq++, b, y: 0, p: 0 }); g.step(DT); } };
const go = (g: Game, s: number) => { for (let i = 0; i < s * 30; i++) g.step(DT); };
const plant = (g: Game, p: Player, x: number, z: number) => { put(p, x, z); press(g, p, BTN.SLOT5); press(g, p, BTN.FIRE, SATCHEL.plant + 0.1); assert.ok(p.c.laid); };
const known = (g: Game, id: number) => decodeSnapshot(encodeSnapshot(viewFor(g, g.players.get(id)!, true)).buffer).head.slow!.satchels;
const still = (g: Game, team: 0 | 1, type: SquadType, x: number, z: number) => { const q = g.spawnSquad(team, type, x, z); for (const m of q.men) Object.assign(m, { x, z, rel: 1e9 }); return q; };

test('key 5, for an officer on his own only', () => {
  assert.equal(kitOf(null, 'revolver')[4], 'satchel'); for (const t of ['rifle', 'hmg', 'jeep', 'tank'] as const) assert.ok(!kitOf(t, TYPES[t].weapon).includes('satchel'));
  const { g, me } = field(); press(g, me, BTN.SLOT5); assert.equal(me.c.wpn, 'satchel'); assert.equal(me.ent!.w, 'satchel'); press(g, me, BTN.TRIG | BTN.FIRE | BTN.ADS, 0.3); assert.equal(me.c.ads, 0); assert.ok(!g.events.some(e => e.e === 'shot' || e.e === 'proj')); press(g, me, BTN.SWITCH); assert.equal(me.c.wpn, 'revolver');
});
test('hold to plant: letting go, moving or changing weapon starts it over', () => {
  const w = new World(EMPTY), c = newCtl(0, 0, 0, 'satchel'), step = (b: number, secs = 0): FireResult => { let r: FireResult = null; for (let i = 0; i < Math.max(1, Math.round(secs * 60)); i++) r = stepControl(c, { s: 1, b, y: i / 50, p: 0 }, w, { supp: false, kit: kitOf(null, c.wpn) }) ?? r; return r; }, most = SATCHEL.plant - 0.1;
  for (const stop of [0, BTN.FIRE | BTN.FWD, BTN.FIRE | BTN.LEFT, BTN.FIRE | BTN.SLOT1]) { step(BTN.SLOT5); assert.equal(step(BTN.FIRE, most), null); assert.ok(Math.abs(c.plant - most) < 0.02 || stop); step(stop); assert.equal(c.plant, 0); step(BTN.SLOT5); assert.equal(step(BTN.FIRE, most), null, 'from the start again'); step(0); assert.ok(!c.laid); }
  step(BTN.TRIG, 3); assert.equal(c.plant, 0, 'clicks do not add up'); assert.equal(step(BTN.FIRE, SATCHEL.plant + 0.05), 'plant'); assert.ok(c.laid); assert.equal(c.plant, 0); assert.equal(step(BTN.FIRE, 5), null, 'one at a time'); applyTuning({ 'satchel.plant': 0.5 }); c.laid = false; assert.equal(step(BTN.FIRE, 0.55), 'plant');
});
test('it lies where he stood; right-click sets it off from anywhere, then he waits for the next', () => {
  const { g, me } = field(); plant(g, me, 10, 5); assert.deepEqual(g.satchels.map(s => [s.x, s.z, s.team]), [[10, 5, 0]]); put(me, -70, -40); press(g, me, BTN.SLOT1); press(g, me, BTN.SETUP); assert.equal(g.satchels.length, 1, 'not with another weapon in hand'); press(g, me, BTN.SLOT5); assert.equal(me.c.satch, 0, 'no waiting while it lies there');
  press(g, me, BTN.SETUP); assert.equal(g.satchels.length, 0); const b = g.events.find(e => e.e === 'boom')!; assert.ok(b.e === 'boom' && b.x === 10 && b.z === 5); assert.ok(!me.c.laid); assert.ok(me.c.satch > SATCHEL.again - 0.1); g.events = []; press(g, me, BTN.SETUP); assert.ok(!g.events.some(e => e.e === 'boom'), 'nothing left to set off');
  press(g, me, BTN.FIRE, SATCHEL.plant + 1); assert.ok(!me.c.laid, 'too soon'); press(g, me, 0, SATCHEL.again - SATCHEL.plant - 1); press(g, me, BTN.FIRE, SATCHEL.plant + 0.2); assert.ok(me.c.laid);
});
test('the page works out the same as the server', () => {
  const { g, me } = field(); put(me, 5, 5); const c: Ctl = JSON.parse(JSON.stringify(me.c)), did: FireResult[] = []; const script: [number, number][] = [[BTN.SLOT5, 1], [BTN.FIRE, 60], [BTN.FIRE | BTN.FWD, 5], [BTN.FIRE, 130], [BTN.CROUCH, 1], [BTN.LEFT, 60], [BTN.FWD | BTN.SPRINT, 200], [BTN.SETUP, 1], [0, 30], [BTN.FIRE, 140], [BTN.CROUCH, 2]];
  for (const [b, n] of script) for (let i = 0; i < n; i++) { const cmd = { s: seq++, b, y: 0.5, p: 0.1 }; me.cmds.push(cmd); g.step(DT); did.push(stepControl(c, cmd, g.world, { supp: false, kit: kitOf(null, c.wpn) })); assert.deepEqual(JSON.parse(JSON.stringify(me.c)), JSON.parse(JSON.stringify(c))); } assert.deepEqual(did.filter(Boolean), ['plant', 'detonate']);
});
test('what it does: everybody near it, his friends too, but only the enemies count for him', () => {
  const { g, me } = field(); plant(g, me, 10, 0); const foes = still(g, 1, 'rifle', 12, 0), ours = still(g, 0, 'rifle', 11, 1), jeep = still(g, 0, 'jeep', 10, -2).men[0], mate = g.players.get(5)!; put(mate, 10, 2); put(me, 15.5, 0); g.events = []; press(g, me, BTN.SETUP);
  assert.ok(foes.men.every(m => !m.alive)); assert.ok(ours.men.every(m => !m.alive), 'his own men'); assert.ok(!jeep.alive, 'his own jeep'); assert.ok(mate.dead, 'another officer'); assert.equal(mate.deaths, 1); assert.ok(me.ent!.hp < OFFICER.hp && me.ent!.alive, `owner: ${me.ent!.hp}`); assert.equal(me.kills, 5); assert.ok(g.events.some(e => e.e === 'hurt' && e.player === 1)); assert.equal(g.events.filter(e => e.e === 'hit' && e.player === 1).length, 5, 'hurting himself or his friends is no hit');
  const h = field(); plant(h.g, h.me, 10, 0); press(h.g, h.me, BTN.SETUP); assert.ok(h.me.dead, 'standing on it is the end'); assert.equal(h.me.kills, 0); assert.equal(h.me.deaths, 1); assert.equal(h.g.satchels.length, 0);
});
test('friends are shaken by it as well; grenades and shells spare them', () => {
  const { g, me } = field(); plant(g, me, 10, 0); const near = still(g, 0, 'rifle', 15, 0), wall = near.men.map(m => m.hp); put(me, -40, 0); press(g, me, BTN.SETUP); assert.ok(near.supp > 0); assert.ok(near.men.every((m, i) => m.hp < wall[i]));
  for (const w of ['grenade', 'mortar', 'cannon', 'bazooka'] as const) { const f = field(), q = still(f.g, 0, 'rifle', 11, 0); (f.g as unknown as { explode(a: object, t: number, s: null, w: object): void }).explode({ x: 10, z: 0 }, 0, null, WEAP[w]); assert.ok(q.men.every(m => m.hp === m.maxhp), w); assert.equal(q.supp, 0); }
});
test('jeep, tank, house, tower and dump', () => {
  const beside = (type: SquadType, d: number) => { const { g, me } = field(); plant(g, me, 10, 0); const v = still(g, 1, type, 10 + d, 0).men[0]; put(me, -40, 0); press(g, me, BTN.SETUP); return Math.max(0, v.hp) / v.maxhp; }; assert.equal(beside('jeep', 2), 0); assert.equal(beside('tank', 2), 0, 'against its side'); assert.ok(beside('tank', 3.5) < 0.3, 'at its nose: nearly'); assert.ok(beside('tank', 6) > 0.2);
  { const { g, me } = field({ ...EMPTY, houses: [[20, 0, 12, 10, 4]] }), H = g.world.houses[0]; plant(g, me, 13.4, 3); const far = H.walls.filter(o => o.x0 > 25); put(me, -40, 0); press(g, me, BTN.SETUP); assert.ok(H.walls.some(o => o.x1 < 15 && o.broken), 'opens the wall'); assert.ok(far.every(o => !o.broken), 'not the far side'); }
  { const { g, me } = field({ ...EMPTY, houses: [[20, 0, 12, 10, 4]] }); plant(g, me, 20, 0); const q = still(g, 1, 'rifle', 22, 1); put(me, -40, 0); press(g, me, BTN.SETUP); assert.ok(q.men.every(m => !m.alive), 'indoors'); assert.ok(!g.world.roofUp(g.world.houses[0])); }
  for (const kind of ['tower', 'dump'] as const) { const { g, me } = field({ ...EMPTY, setpieces: [{ kind, x: 20, z: 0 }] }), p = g.world.pieces[0]; for (const s of g.soldiers) s.rel = 1e9; plant(g, me, p.ob!.x1 + 0.4, 0); put(me, -40, 0); const men = g.pieces[0].sqs.flatMap(q => q.men); press(g, me, BTN.SETUP); assert.ok(!g.standing(p), kind); assert.equal(me.kills, men.length, 'whoever was up there counts for him'); }
  { const { g, me, foe } = field({ ...EMPTY, buildings: [[12, 0, 1, 20, 5]] }); plant(g, me, 10, 0); put(foe, 13, 0); put(me, 14, 1); press(g, me, BTN.SETUP); assert.equal(foe.ent!.hp, OFFICER.hp, 'a high wall shields'); assert.equal(me.ent!.hp, OFFICER.hp, 'its owner too'); }
  { const B: MapDef = { ...EMPTY, rivers: [{ line: [[0, -70], [0, 70]], half: 8 }], bridges: [[-12, 0, 12, 0, 3]] }, { g, me } = field(B); plant(g, me, 0, 0); assert.ok(g.world.onBridge(0, 0)); const q = still(g, 1, 'rifle', 2, 0); put(me, -40, 0); press(g, me, BTN.SETUP); assert.ok(q.men.every(m => !m.alive), 'on a bridge'); }
});
test('who may know: his own side, and enemies who really see it', () => {
  const { g, me, foe } = field({ ...EMPTY, buildings: [[10, 0, 1, 20, 5], [-20, 0, 1.2, 20, 1.15]] }); plant(g, me, 0, 0); put(me, -60, 40); put(foe, 40, 0); const { id } = g.satchels[0], all = [{ id, x: 0, z: 0, team: 0 }];
  assert.deepEqual([1, 5, 3, 6].map(i => known(g, i)), [all, known(g, 5), all, all]); put(g.players.get(5)!, 10, 40); assert.deepEqual(known(g, 5), all, 'a friend nearby'); assert.deepEqual([known(g, 2), known(g, 4)], [[], []], 'behind a house'); put(foe, 0, 20); assert.deepEqual(known(g, 2), all, 'in plain sight'); assert.deepEqual(known(g, 4), all, 'and so his commander knows'); put(foe, -40, 0); assert.deepEqual([known(g, 2), known(g, 4)], [[], []], 'a low wall hides it'); put(foe, 0, 69); assert.deepEqual([known(g, 2), known(g, 4)], [[], []], 'too far off to notice');
  put(foe, 40, 0); g.reveal[1] = true; assert.deepEqual(known(g, 4), all, 'the cheat'); assert.deepEqual(known(g, 2), []); g.reveal[1] = false; press(g, me, BTN.SLOT5); press(g, me, BTN.SETUP); for (const i of [1, 2, 3, 4, 5, 6]) assert.deepEqual(known(g, i), []);
  const v = field({ ...EMPTY, grass: [[0, 0, 12, 12]] }); plant(v.g, v.me, 0, 0); put(v.foe, 20, 0); assert.deepEqual(known(v.g, 2), [], 'lost in the grass'); put(v.foe, 4, 0); assert.equal(known(v.g, 2).length, 1);
  const text = JSON.stringify(viewFor(v.g, v.g.players.get(3)!, true).head); assert.equal(text.split('"satchels"').length, 2); assert.ok(!v.g.events.some(e => e.e === 'mark' || e.e === 'msg'), 'planting it tells nobody');
});
test('it is lost when he dies, on his own or in a squad, and the next one takes its time', () => {
  for (const squad of [false, true]) {
    const { g, me } = field(); plant(g, me, 10, 0); if (squad) { still(g, 0, 'rifle', 11, 0); press(g, me, BTN.USE); assert.ok(me.ent!.sq); assert.ok(me.c.laid, 'still his'); assert.equal(g.satchels.length, 1); press(g, me, BTN.SETUP | BTN.SLOT5); assert.equal(g.satchels.length, 1, 'nothing to set it off with'); }
    g.events = []; g.kill(me.ent!); assert.equal(g.satchels.length, 0); assert.ok(!g.events.some(e => e.e === 'boom'), 'without a bang'); assert.ok(!me.c.laid); go(g, OFFICER.respawn + 0.5); assert.ok(!me.dead); const left = SATCHEL.again - OFFICER.respawn; assert.ok(Math.abs(me.c.satch - left) < 1, `${me.c.satch}`); assert.ok(!me.c.laid);
  }
});
test('it outlasts joining and leaving a squad, and a lost connection, but not its owner', () => {
  const { g, me } = field(); plant(g, me, 10, 0); still(g, 0, 'rifle', 11, 0); press(g, me, BTN.USE); press(g, me, BTN.USE); assert.equal(me.ent, me.officer); assert.ok(me.c.laid); press(g, me, BTN.SLOT5); g.setConnected(me, false); go(g, 1); assert.equal(me.ent!.w, 'revolver', 'the computer uses his gun'); assert.equal(g.satchels.length, 1); g.setConnected(me, true); assert.ok(me.c.laid); put(me, -30, 0); press(g, me, BTN.SLOT5); press(g, me, 0, 0.4); press(g, me, BTN.SETUP); assert.equal(g.satchels.length, 0);
  still(g, 0, 'rifle', -29, 0); const was = me.c.satch; press(g, me, BTN.USE); assert.ok(was - me.c.satch < 0.1); press(g, me, 0, 2); assert.ok(Math.abs(was - me.c.satch - 2) < 0.2, 'counts down there too');
  const o = field(); plant(o.g, o.me, 10, 0); o.g.setConnected(o.me, false); o.g.kill(o.me.officer!); assert.equal(o.g.satchels.length, 0, 'killed while he was away'); const r = field(); plant(r.g, r.me, 10, 0); r.g.removePlayer(1); assert.equal(r.g.satchels.length, 0); assert.ok(WEAP.satchel.radius);
});
