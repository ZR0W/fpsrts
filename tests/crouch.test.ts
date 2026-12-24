// A player ducking: what it does to his eyes, his pace and his hitbox, and what a low wall then hides from players and from the computer.
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { aimDir, BTN, BTN_ALL, eyeHeight, newCtl, stepControl, type Ctl } from '../shared/control.ts';
import { CROUCH, HQ_GUN, kitOf, PLAYER, PRONE, RECEIVED, TOWER, WEAP, type SquadType, type WeaponKey } from '../shared/defs.ts';
import type { MapDef } from '../shared/map.ts';
import { decodeSnapshot, encodeSnapshot, parseClient } from '../shared/protocol.ts';
import { applyTuning } from '../shared/tuning.ts';
import { World } from '../shared/world.ts';
import { Game, type Player, type Soldier } from '../sim/game.ts';
import { viewFor } from '../sim/view.ts';
import { ASIDE, SMALL } from './small-map.ts';

afterEach(() => applyTuning({}));
const DT = 1 / 30, EMPTY: MapDef = { ...SMALL, points: ASIDE, buildings: [], grass: [], hedges: [], roads: [] };
/** a low wall across the middle, from z = -10 to 10. Our man crouches just east of it: the west is the far side */
const WALL: MapDef = { ...EMPTY, buildings: [[0, 0, 1.2, 20, 1.15]] }, BEHIND = 1;
/** player 1: an officer of the Allies, player 2: one of the Axis, 3 and 4: the commanders */
const field = (map = WALL) => {
  const g = new Game(new World(map), { seed: 3, difficulty: 'normal', tickets: 500, sandbox: false }, ([[1, 0, 'officer'], [2, 1, 'officer'], [3, 0, 'commander'], [4, 1, 'commander']] as const).map(([id, team, role]) => ({ id, name: `P${id}`, team, role, color: id })));
  g.freezeAI = true; for (const s of [...g.soldiers]) if (s.sq && !s.sq.fixed) g.kill(s); g.events = []; return { g, me: g.players.get(1)!, foe: g.players.get(2)!, boss: g.players.get(3)!, enemy: g.players.get(4)! };
};
const put = (p: Player, x: number, z: number, yaw = p.c.yaw) => { Object.assign(p.ent!, { x, z, yaw }); Object.assign(p.c, { x, z, yaw }); p.eye = { x, z }; };
let seq = 1; const press = (g: Game, p: Player, b: number, secs = 0, yaw = p.c.yaw, pitch = 0) => { const n = Math.max(1, Math.round(secs * 60)); for (let i = 0; i < n; i += 2) { for (let k = 0; k < Math.min(2, n - i); k++) p.cmds.push({ s: seq++, b, y: yaw, p: pitch }); g.step(DT); } };
const go = (g: Game, s: number) => { for (let i = 0; i < s * 30; i++) g.step(DT); };
const duck = (g: Game, p: Player) => { press(g, p, BTN.CROUCH); assert.ok(p.c.crouch); go(g, 0.3); };
const last = (g: Game, team: 0 | 1, type: SquadType, x: number, z: number) => { const q = g.spawnSquad(team, type, x, z); for (const m of q.men) { m.hp = m.maxhp = 1e6; m.x = x; } return q; };
/** the share of a man's health the computer's squad takes in some seconds */
const harm = (g: Game, s: Soldier, secs: number) => { s.hp = s.maxhp = 1e6; go(g, secs); return 1e6 - s.hp; };
const sees = (g: Game, p: Player, s: Soldier) => decodeSnapshot(encodeSnapshot(viewFor(g, p, true)).buffer).ents.find(e => e.id === s.id);

test('C goes down and up again: lower eyes, slower, and shift stands you up', () => {
  const w = new World(EMPTY), c = newCtl(0, 0, 0), step = (b: number, n = 1, env = {}) => { for (let i = 0; i < n; i++) stepControl(c, { s: 1, b, y: 0, p: 0 }, w, { supp: false, kit: kitOf(null, c.wpn), ...env }); }, pace = (b: number, env = {}) => { const z = c.z; step(b, 60, env); return c.z - z; };
  const up = eyeHeight(c); assert.ok(Math.abs(pace(BTN.FWD) - PLAYER.speed) < 0.01); step(BTN.CROUCH); assert.ok(c.crouch); assert.equal(eyeHeight(c), CROUCH.eye); assert.ok(CROUCH.eye < up); step(0, 30); assert.ok(c.crouch, 'a toggle: no need to hold it');
  assert.ok(Math.abs(pace(BTN.FWD) - PLAYER.speed * CROUCH.speed) < 0.01); step(BTN.BACK | BTN.SPRINT, 5); assert.ok(c.crouch, 'nobody sprints backwards'); step(BTN.SPRINT); assert.ok(c.crouch, 'shift alone does nothing');
  assert.ok(Math.abs(pace(BTN.FWD, { pin: true }) - PLAYER.speed * PRONE.speed) < 0.01, 'pinned he is on the ground and crawls'); step(BTN.FWD | BTN.SPRINT); assert.ok(!c.crouch); step(0, 70); assert.equal(c.lie, 0); step(BTN.CROUCH); step(BTN.CROUCH); assert.ok(!c.crouch); applyTuning({ 'crouch.eye': 0.7 }); step(BTN.CROUCH); assert.equal(eyeHeight(c), 0.7, 'read afresh each time');
});
test('getting up or down takes a moment before the next shot', () => {
  const w = new World(EMPTY), c = newCtl(0, 0, 0, 'rifle'), kit = kitOf('rifle', 'rifle'), step = (b: number) => stepControl(c, { s: 1, b, y: 0, p: 0 }, w, { supp: false, kit }); step(0);
  assert.equal(step(BTN.CROUCH | BTN.TRIG), null); let n = 0; while (step(BTN.TRIG) !== 'fire') n++; assert.ok(n > 5 && n < 20, `${n} steps`);
});
test('set-up weapons, water and vehicles have their own height', () => {
  const w = new World(EMPTY), step = (c: Ctl, b: number, n = 1) => { for (let i = 0; i < n; i++) stepControl(c, { s: 1, b, y: 0, p: 0 }, w, { supp: false, kit: [c.wpn] }); };
  for (const wpn of ['hmg', 'mortar', 'bazooka'] as WeaponKey[]) { const c = newCtl(0, 0, 0, wpn); step(c, BTN.CROUCH); assert.ok(c.crouch, `${wpn}: carried, it can duck`); step(c, BTN.SETUP); assert.ok(!c.crouch, 'setting up ends it'); step(c, BTN.CROUCH, 1); assert.ok(!c.crouch); step(c, 0, 120); assert.equal(c.set, 1); step(c, BTN.CROUCH); assert.ok(!c.crouch, 'a set-up weapon keeps its own'); assert.ok(eyeHeight(c) > 1.15); step(c, BTN.SETUP); step(c, 0, 120); step(c, BTN.CROUCH); assert.ok(c.crouch, 'packed up again'); }
  const d = newCtl(0, 0, 0, 'jeepmg'); d.drive = true; step(d, BTN.CROUCH | BTN.DRIVE); assert.ok(!d.crouch);
  const river = new World({ ...EMPTY, rivers: [{ line: [[0, -70], [0, 70]], half: 8 }], hills: [] }), c = newCtl(-30, 0, Math.PI / 2); assert.ok(river.wading(0, 0)); stepControl(c, { s: 1, b: BTN.CROUCH, y: 0, p: 0 }, river, { supp: false, kit: ['revolver'] }); assert.ok(c.crouch); c.x = 0; stepControl(c, { s: 1, b: 0, y: 0, p: 0 }, river, { supp: false, kit: ['revolver'] }); assert.ok(!c.crouch, 'nobody ducks under water');
});
test('the key travels, and the page works out the same as the server', () => {
  const raw = (b: number) => parseClient(JSON.stringify({ t: 'in', rt: 0, c: [[1, b, 0, 0]] })); for (const b of [BTN.CROUCH, BTN.SLOT5, BTN_ALL]) assert.ok(raw(b)); assert.equal(raw(BTN_ALL + 1), null); assert.equal(Object.values(BTN).reduce((a, b) => a | b, 0), BTN_ALL);
  const { g, me } = field(), W = g.world; put(me, 5, 3); let c: Ctl = JSON.parse(JSON.stringify(me.c)); let a = 9; const r = () => (a = (a * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 900; i++) { // the page runs ahead, with everything a player might press
    const cmd = { s: seq++, b: (r() < 0.06 ? BTN.CROUCH : 0) | (r() < 0.8 ? BTN.FWD : 0) | (r() < 0.05 ? BTN.SPRINT : 0) | (r() < 0.05 ? BTN.SETUP : 0) | (r() < 0.7 ? BTN.FIRE | BTN.TRIG : 0) | (r() < 0.02 ? BTN.SLOT5 : 0) | (r() < 0.01 ? BTN.SLOT1 : 0), y: r() * 6 - 3, p: 0 };
    stepControl(c, cmd, W, { supp: false, kit: kitOf(null, c.wpn) }) === 'fire' && c.ammo[c.wpn] >= 0 && (c.kick += WEAP[c.wpn].kick, c.ammo[c.wpn] <= 0 && (c.rel = WEAP[c.wpn].reload, c.ads = 0)); me.cmds.push(cmd); if (i % 2) g.step(DT);
    if (i % 2) assert.deepEqual(JSON.parse(JSON.stringify(c)), JSON.parse(JSON.stringify(me.c)), `step ${i}`); if (i % 60 === 59) c = JSON.parse(JSON.stringify(me.c));
  }
});
test('others see him duck', () => { const { g, me, foe } = field(EMPTY); put(me, 10, 0); put(foe, 30, 0); duck(g, me); assert.equal(sees(g, foe, me.ent!)!.crouch, true); press(g, me, BTN.CROUCH); assert.equal(sees(g, foe, me.ent!)!.crouch, false); });

test('players: bullets and rockets go over him in the open, or stop at the wall, except from behind, the flank or above', () => {
  const shoot = (map: MapDef, x: number, z: number, w: WeaponKey, down: boolean, y: number, high = 0) => { // aimed at height y above the ground where he is
    const { g, me, foe } = field(map); put(me, BEHIND, 0); put(foe, x, z); if (down) duck(g, me); foe.c.wpn = foe.ent!.w = w; foe.c.ammo[w] = 5; foe.c.set = WEAP[w].setup ? 1 : 0; foe.c.setDir = Math.atan2(BEHIND - x, -z); if (high) g.world.ground = (a: number, b: number) => (a < -15 ? high : 0);
    const eye = high + eyeHeight(foe.c), d = Math.hypot(x - BEHIND, z), hp = (me.ent!.hp = me.ent!.maxhp = 1e4), rnd = g.rnd; g.rnd = () => 0; foe.viewTime = g.t; const pitch = Math.atan2(y - eye, d - 0.38), b = BTN.TRIG; foe.c.cd = 0;
    foe.cmds.push({ s: seq++, b, y: Math.atan2(BEHIND - x, -z), p: pitch }); g.step(DT); g.rnd = rnd; go(g, 1.5); return hp - me.ent!.hp;
  };
  for (const w of ['rifle', 'sniper', 'hmg'] as WeaponKey[]) {
    assert.ok(shoot(EMPTY, -20, 0, w, false, 1.6) > 0, 'standing, a shot at the head hits'); assert.equal(shoot(EMPTY, -20, 0, w, true, 1.6), 0, 'down, it goes over him'); assert.ok(shoot(EMPTY, -20, 0, w, true, 0.8) > 0, 'he is still there to be hit');
    assert.ok(shoot(WALL, -20, 0, w, false, 1.5) > 0); for (const y of [0.2, 0.5, 0.8, 1, 1.1]) assert.equal(shoot(WALL, -20, 0, w, true, y), 0, `${w} at ${y} m stops at the wall`);
    assert.ok(shoot(WALL, 20, 0, w, true, 0.8) > 0, 'from behind'); assert.ok(shoot(WALL, BEHIND, 20, w, true, 0.8) > 0, 'from the flank'); assert.ok(shoot(WALL, -20, 0, w, true, 1.3, 9) > 0, 'from high ground, down onto his head');
  }
  // a rocket on the wall bursts there: the wall takes it, this once
  assert.ok(shoot(WALL, -20, 0, 'bazooka', false, 1.5) > 60); assert.equal(shoot(WALL, -20, 0, 'bazooka', true, 0.9), 0); assert.ok(shoot(WALL, 20, 0, 'bazooka', true, 0.8) > 60); assert.equal(shoot(EMPTY, -20, 0, 'bazooka', true, 1.5), 0, 'over his head');
});
test('a shot is judged by the height he had on the shooter\'s screen', () => {
  for (const [then, hit] of [[false, true], [true, false]] as const) {
    const { g, me, foe } = field(EMPTY); put(me, 0, 0); put(foe, -20, 0); foe.c.wpn = foe.ent!.w = 'rifle'; if (then) duck(g, me); go(g, 0.4); foe.viewTime = g.t; me.cmds.push({ s: seq++, b: BTN.CROUCH, y: 0, p: 0 }); g.step(DT); assert.equal(me.c.crouch, !then); g.step(DT); g.rnd = () => 0; const hp = me.ent!.hp; foe.cmds.push({ s: seq++, b: BTN.TRIG, y: Math.PI / 2, p: 0 }); foe.c.cd = 0; g.step(DT); assert.equal(me.ent!.hp < hp, hit);
  }
});
test('the trade-off: his own shots meet the wall in front of him', () => {
  const { g, me } = field(); put(me, BEHIND, 0); const far = () => { const o = { x: BEHIND, y: eyeHeight(me.c), z: 0 }; me.c.yaw = -Math.PI / 2; me.c.pitch = 0; return g.world.rayWorld(o, aimDir(me.c)); }; assert.ok(far() > 60); duck(g, me); assert.ok(far() < 1);
});
test('the computer: behind the wall he is not seen or shot from the far side', () => {
  for (const type of ['rifle', 'hmg', 'sniper', 'jeep', 'tank', 'bazooka'] as SquadType[]) {
    const { g, me, enemy } = field(); put(me, BEHIND, 0); duck(g, me); last(g, 1, type, -18, 0); go(g, 1); assert.equal(harm(g, me.ent!, 12), 0, `${type}: not a scratch`); assert.ok(!g.vis[1].has(me.ent!)); assert.ok(!sees(g, enemy, me.ent!), 'their commander does not know');
    press(g, me, BTN.CROUCH); assert.ok(harm(g, me.ent!, 12) > 0, `${type}: up again, he is fair game`);
  }
});
test('the computer: from behind, the flank, high ground and a tower he is hit', () => {
  for (const [x, z] of [[20, 0], [1, 25]]) { const { g, me } = field(); put(me, BEHIND, 0); duck(g, me); last(g, 1, 'rifle', x, z); assert.ok(harm(g, me.ent!, 10) > 0, `from ${x},${z}`); assert.ok(g.vis[1].has(me.ent!)); }
  { const { g, me } = field(); g.world.ground = (x: number) => (x < -12 ? 8 : 0); put(me, BEHIND, 0); duck(g, me); last(g, 1, 'rifle', -14, 0); assert.ok(harm(g, me.ent!, 10) > 0, 'high ground looks over the wall'); }
  { const { g, me } = field({ ...WALL, setpieces: [{ kind: 'tower', x: -14, z: 0 }] }); put(me, 1.6, 0); duck(g, me); assert.ok(TOWER.height > 3); assert.ok(harm(g, me.ent!, 15) > 0, 'so does a tower'); }
});
test('a squad that has him in its sights loses him the moment he ducks', () => {
  const { g, me } = field(); put(me, BEHIND, 0); const q = last(g, 1, 'rifle', -18, 0); harm(g, me.ent!, 6); assert.ok(q.men.some(m => m.tgt === me.ent)); me.cmds.push({ s: seq++, b: BTN.CROUCH, y: 0, p: 0 }); for (const m of q.men) { m.rt = 9; m.cd = 0; } assert.equal(harm(g, me.ent!, 3), 0);
});
test('in the open he only receives less of the damage', () => {
  const total = (down: boolean) => { const { g, me } = field(EMPTY); put(me, 0, 0); if (down) duck(g, me); last(g, 1, 'rifle', -20, 0); return harm(g, me.ent!, 240); }, k = total(true) / total(false); assert.ok(Math.abs(k - RECEIVED.crouch / RECEIVED.still) < 0.12, `${k.toFixed(2)} of the usual`);
});
test('mortar crews and the HQ guns lose him too', () => {
  const { g, me } = field(); put(me, BEHIND, 0); duck(g, me); last(g, 1, 'mortar', -35, 0); last(g, 1, 'rifle', -20, 0); go(g, 1); g.events = []; go(g, 15); assert.ok(!g.events.some(e => e.e === 'shell')); press(g, me, BTN.CROUCH); go(g, 15); assert.ok(g.events.some(e => e.e === 'shell'));
  const hq = SMALL.hq[1], { g: h, me: m } = field({ ...EMPTY, buildings: [[hq.x - 12, 0, 1.2, 20, 1.15]] }); put(m, hq.x - 12.95, 0); assert.ok(harm(h, m.ent!, 5) > HQ_GUN.dmg.bullet); duck(h, m); assert.equal(harm(h, m.ent!, 5), 0); put(m, hq.x - 11, 0); assert.ok(harm(h, m.ent!, 5) > 0);
});
test('blasts on the ground: the wall shields him, once. What comes from above does not care', () => {
  const near = (w: 'grenade' | 'mortar', down: boolean) => { const { g, me, foe } = field(); put(me, BEHIND, 0); if (down) duck(g, me); const hp = me.ent!.hp; g.shells.push({ x: -1.2, z: 0, t: 0, T: 0, team: 1, src: foe.ent!, w }); g.step(DT); return hp - me.ent!.hp; };
  assert.ok(near('grenade', false) > 0); assert.equal(near('grenade', true), 0); assert.ok(near('mortar', true) > 0);
});
test('an officer is not sent a man he cannot see over a wall, and nothing pops', () => {
  const { g, me, foe } = field(); put(me, BEHIND, 0); put(foe, -20, 0); foe.seen.clear(); assert.ok(sees(g, foe, me.ent!)); me.cmds.push({ s: seq++, b: BTN.CROUCH, y: 0, p: 0 }); g.step(DT); assert.ok(sees(g, foe, me.ent!), 'seen going down'); go(g, 1); viewFor(g, foe, false); assert.ok(!sees(g, foe, me.ent!));
  put(foe, 20, 0); assert.ok(sees(g, foe, me.ent!)); go(g, 1); foe.seen.clear(); put(foe, -2, 0); assert.ok(sees(g, foe, me.ent!), 'right at the wall you look down on him'); go(g, 1); foe.seen.clear(); put(foe, 1, 30); assert.ok(sees(g, foe, me.ent!), 'and round its end');
  // hidden from the far side means no more than 5 cm of him showed: worked out for many places
  for (let d = 2; d < 60; d += 3) for (let b = 0.96; b < 6; b += 0.4) { put(foe, -d, 0); put(me, b, 0); foe.seen.clear(); if (!sees(g, foe, me.ent!)) assert.ok(CROUCH.height - (1.62 + (1.15 - 1.62) * (d + b) / (d + 0.6)) < 0.12, `${d}, ${b}`); }
});
test('a crouching man looks no further than the wall for his side, and the fog agrees', () => {
  const { g, me } = field(); put(me, BEHIND, 0); const q = last(g, 1, 'rifle', -15, 0); for (const m of q.men) { m.rel = 1e9; m.z = 0; } go(g, 0.5); assert.ok(q.men.some(m => g.vis[0].has(m))); const W = g.world; assert.ok(W.reach(BEHIND, 0, -1, 0, 45) > 40); duck(g, me); assert.ok(!q.men.some(m => g.vis[0].has(m))); assert.ok(W.reach(BEHIND, 0, -1, 0, 45, CROUCH.eye) < 1); assert.ok(W.reach(BEHIND, 0, 1, 0, 45, CROUCH.eye) > 40);
});
test('window sills hide a man whose eyes are below them; otherwise most of him', () => {
  const HOUSE: MapDef = { ...EMPTY, houses: [[0, 0, 12, 10, 4]] }, { g, me, foe } = field(HOUSE), sill = g.world.houses[0].walls.find(o => o.low && o.x1 < -5)!, z = (sill.z0 + sill.z1) / 2; put(me, sill.x1 + 0.5, z); put(foe, -30, z); duck(g, me);
  const from = { x: -30, y: 1.62, z }, to = (y: number) => { const l = Math.hypot(30 + me.ent!.x, y - 1.62); return g.world.rayWorld(from, { x: (30 + me.ent!.x) / l, y: (y - 1.62) / l, z: 0 }) < l - 0.1; }; assert.ok(to(0.2) && to(0.6) && to(0.85), 'his body is covered');
  applyTuning({ 'crouch.eye': 0.8, 'crouch.height': 0.9 }); last(g, 1, 'rifle', -25, z).men.forEach(m => { m.z = z; }); go(g, 1); assert.equal(harm(g, me.ent!, 8), 0, 'with eyes below the sill');
});
test('dying, dropping out, joining and driving: he always starts on his feet', () => {
  const { g, me } = field(EMPTY); duck(g, me); g.setConnected(me, false); go(g, 0.1); assert.equal(sees(g, g.players.get(3)!, me.ent!)!.crouch, false, 'the computer stands him up'); g.setConnected(me, true); assert.ok(!me.c.crouch);
  duck(g, me); g.kill(me.ent!); assert.ok(!me.c.crouch); go(g, 8); assert.ok(!me.dead && !me.c.crouch); const q = last(g, 0, 'jeep', me.ent!.x + 2, me.ent!.z); duck(g, me); press(g, me, BTN.USE); assert.equal(me.ent!.sq, q); assert.ok(!me.c.crouch && me.c.drive); press(g, me, BTN.CROUCH | BTN.DRIVE); assert.ok(!me.c.crouch); press(g, me, BTN.USE); assert.equal(me.ent, me.officer); assert.ok(!me.c.crouch);
});
