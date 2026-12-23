// Lying down, key Z: how long it takes, that nobody fires meanwhile, how low his eyes and his body are, and that the page and the server agree.
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { aimDir, BTN, BTN_ALL, CMD_DT, eyeHeight, newCtl, stepControl, type Ctl } from '../shared/control.ts';
import { CROUCH, kitOf, PLAYER, PRONE, STUCK, TYPES, WEAP, type SquadType, type WeaponKey } from '../shared/defs.ts';
import type { MapDef } from '../shared/map.ts';
import { decodeSnapshot, encodeSnapshot, parseClient, type Ent } from '../shared/protocol.ts';
import { lowOf, shifting } from '../shared/stance.ts';
import { applyTuning } from '../shared/tuning.ts';
import { World } from '../shared/world.ts';
import { Game, type Player, type Soldier } from '../sim/game.ts';
import { lowBody, suppressed } from '../sim/stance.ts';
import { viewFor } from '../sim/view.ts';
import { at, D, dir, J, joints, man, settle, type Doing } from '../client/gfx/rig.ts';
import { ASIDE, SMALL } from './small-map.ts';

afterEach(() => applyTuning({}));
const DT = 1 / 30, EMPTY: MapDef = { ...SMALL, points: ASIDE, buildings: [], grass: [], hedges: [], roads: [] }, WALL: MapDef = { ...EMPTY, buildings: [[0, 0, 1.2, 20, 1.15]] }, RIVER = { ...EMPTY, rivers: [{ line: [[0, -70], [0, 70]], half: 8 }], hills: [] } as MapDef;
const field = (map = EMPTY) => {
  const g = new Game(new World(map), { seed: 3, difficulty: 'normal', tickets: 500, sandbox: false }, ([[1, 0], [2, 1]] as const).map(([id, team]) => ({ id, name: `P${id}`, team, role: 'officer', color: id })));
  g.freezeAI = true; for (const s of [...g.soldiers]) if (s.sq) g.kill(s); g.events = []; return { g, me: g.players.get(1)!, foe: g.players.get(2)! };
};
const put = (p: Player, x: number, z: number, yaw = p.c.yaw) => { Object.assign(p.ent!, { x, z, yaw }); Object.assign(p.c, { x, z, yaw }); p.eye = { x, z }; };
let seq = 1; const press = (g: Game, p: Player, b: number, secs = 0) => { const n = Math.max(1, Math.round(secs * 60)); for (let i = 0; i < n; i += 2) { for (let k = 0; k < Math.min(2, n - i); k++) p.cmds.push({ s: seq++, b, y: p.c.yaw, p: 0 }); g.step(DT); } };
const lie = (g: Game, p: Player) => { press(g, p, BTN.PRONE); press(g, p, 0, 1.2); assert.equal(p.c.lie, 1); };
const alone = (w: World, c: Ctl, env = {}) => (b: number, n = 1) => { let r = null; for (let i = 0; i < n; i++) r = stepControl(c, { s: 1, b, y: 0, p: 0 }, w, { supp: false, kit: kitOf(null, c.wpn), ...env }); return r; };
const until = (step: (b: number) => unknown, b: number, done: () => boolean) => { let n = 0; while (!done() && n < 600) { step(b); n++; } return n * CMD_DT; };
const near = (a: number, b: number, by = 0.03) => assert.ok(Math.abs(a - b) < by, `${a}, not ${b}`);

test('Z lies down and gets up again, much slower than ducking, and he crawls', () => {
  const c = newCtl(0, 0, 0), step = alone(new World(EMPTY), c); assert.ok(PRONE.down > CROUCH.time * 2 && PRONE.up > PRONE.down); step(BTN.PRONE); assert.ok(shifting(c)); near(until(step, 0, () => c.lie >= 1) + CMD_DT, PRONE.down); assert.equal(lowOf(c), 2); assert.equal(eyeHeight(c), PRONE.eye); step(0, 60); assert.ok(c.prone, 'no need to hold it');
  const z = c.z; step(BTN.FWD, 60); near(c.z - z, PLAYER.speed * PRONE.speed, 0.01); step(BTN.PRONE); near(until(step, 0, () => c.lie <= 0) + CMD_DT, PRONE.up); assert.equal(lowOf(c), 0); assert.ok(eyeHeight(c) > 1.5); applyTuning({ 'prone.down': 0.1, 'prone.eye': 0.6 }); step(BTN.PRONE); step(0, 8); assert.equal(eyeHeight(c), 0.6, 'read afresh each time');
});
test('ducking, running and Space all lead off the ground; running takes effect once he is up', () => {
  const c = newCtl(0, 0, 0), step = alone(new World(EMPTY), c), down = () => { c.crouch = false; c.prone = true; c.lie = 1; };
  down(); step(BTN.CROUCH); assert.ok(!c.prone && c.crouch); near(until(step, 0, () => !shifting(c)) + CMD_DT, PRONE.up); assert.equal(lowOf(c), 1); step(BTN.PRONE); step(0, 60); assert.equal(lowOf(c), 2, 'and from crouching down again'); step(BTN.PRONE); step(0, 70); assert.equal(lowOf(c), 0, 'Z stands him up');
  down(); step(BTN.BRAKE); assert.ok(!c.prone); step(0, 70); assert.equal(lowOf(c), 0); down(); step(BTN.SPRINT); assert.ok(c.prone, 'shift alone does nothing'); let z = c.z; step(BTN.FWD | BTN.SPRINT, 50); assert.ok(!c.prone); assert.ok(c.z - z < PLAYER.speed * PRONE.speed, 'not running yet'); step(BTN.FWD | BTN.SPRINT, 20); z = c.z; step(BTN.FWD | BTN.SPRINT, 60); near(c.z - z, PLAYER.speed * PLAYER.sprint, 0.01);
  c.crouch = true; step(BTN.BRAKE); assert.ok(c.crouch, 'Space is only for a man on the ground');
});
test('eyes go down and up without a jump', () => { const c = newCtl(0, 0, 0), step = alone(new World(EMPTY), c); let was = eyeHeight(c); for (const b of [BTN.PRONE, BTN.CROUCH, BTN.PRONE, BTN.PRONE]) for (let i = 0; i < 70; i++) { step(i ? 0 : b); const h = eyeHeight(c); if (c.lie > 0 && !(b === BTN.CROUCH && !i)) assert.ok(Math.abs(h - was) < 0.05, `${was} to ${h}`); was = h; } });
test('nobody fires on the way down or up; on the ground he does, and throws, and aims no better', () => {
  for (const [w, sq] of [['rifle', 'rifle'], ['revolver', 'rifle'], ['sniper', 'sniper'], ['grenade', null]] as [WeaponKey, SquadType | null][]) {
    const c = newCtl(0, 0, 0, w), step = alone(new World(EMPTY), c, { kit: kitOf(sq, w) }), all = BTN.TRIG | BTN.FIRE; step(0, 5); c.cd = 0; assert.equal(step(BTN.PRONE | all), null); while (shifting(c)) if (step(all) === 'fire') assert.equal(c.lie, 1, w); assert.ok(c.lie === 1); c.cd = 0; c.ammo[w] = 2; assert.equal(step(all), 'fire', `${w}: lying`);
    c.cd = 0; c.ammo[w] = 2; assert.equal(step(BTN.PRONE | all), null); while (shifting(c)) if (step(all) === 'fire') assert.equal(c.lie, 0, w); c.cd = 0; assert.equal(step(all), 'fire', `${w}: up again`);
  }
  const c = newCtl(0, 0, 0, 'satchel'), step = alone(new World(EMPTY), c); step(BTN.PRONE | BTN.FIRE); step(BTN.FIRE, 30); assert.equal(c.plant, 0, 'nor does he plant a charge'); step(BTN.FIRE, 40); assert.ok(c.plant > 0, 'lying down he can'); step(BTN.SWITCH); assert.ok(c.prone);
});
test('weapons that are set up, deep water and vehicles: nobody lies there', () => {
  for (const w of ['hmg', 'mortar', 'bazooka'] as WeaponKey[]) { const c = newCtl(0, 0, 0, w), step = alone(new World(EMPTY), c, { kit: [w] }); step(BTN.PRONE); step(0, 60); assert.ok(c.lie >= 1, `${w}: carried, he can`); assert.equal(step(BTN.TRIG), 'setup'); step(BTN.SETUP); assert.ok(!c.prone, 'setting it up gets him up'); step(0, 120); assert.ok(c.set === 1 && c.lie === 0); step(BTN.PRONE, 1); step(0, 60); assert.equal(c.lie, 0); assert.ok(eyeHeight(c) > 1.15); assert.equal(step(BTN.TRIG), 'fire'); }
  const c = newCtl(-30, 0, 0), river = new World(RIVER), step = alone(river, c); step(BTN.PRONE); step(0, 60); assert.equal(c.lie, 1); c.x = 0; assert.ok(river.wading(0, c.z)); step(0); assert.equal(c.lie, 0); step(BTN.PRONE); assert.equal(c.lie, 0); const d = newCtl(0, 0, 0, 'jeepmg'); d.drive = true; alone(river, d)(BTN.PRONE | BTN.DRIVE); assert.ok(!d.prone);
});
test('pinned he is thrown to the ground, still fires, and has to get up himself', () => {
  const { g, me } = field(); put(me, 0, 0); const q = g.spawnSquad(0, 'rifle', 0, 0); g.joinSquad(me); assert.equal(me.ent!.sq, q); const under = (supp: number, b: number, n: number) => { let shots = 0; for (let i = 0; i < n; i++) { q.supp = supp; g.events = []; press(g, me, b); shots += g.events.filter(e => e.e === 'shot' && e.src === me.ent!.id).length; } return shots; };
  under(TYPES.rifle.nerve.suppressed + 0.5, 0, 60); assert.equal(me.c.lie, 0, 'suppressed, it is his own choice'); assert.equal(lowBody(g.world, me.ent!), 0); assert.ok(q.men.filter(m => !m.ctl).every(m => lowBody(g.world, m) === 2), 'his men lie'); under(STUCK.most, 0, 60); assert.equal(me.c.lie, 1); under(STUCK.most, BTN.PRONE, 1); under(STUCK.most, 0, 5); assert.equal(me.c.lie, 1, 'no getting up'); assert.ok(under(STUCK.most, BTN.TRIG, 90) > 0); under(0, 0, 60); assert.ok(me.c.prone); under(0, BTN.PRONE, 1); under(0, 0, 70); assert.equal(me.c.lie, 0);
});
test('the key travels, and the page works out the same as the server', () => {
  assert.equal(BTN_ALL & BTN.PRONE, BTN.PRONE); assert.ok(parseClient(JSON.stringify({ t: 'in', rt: 0, c: [[1, BTN.PRONE, 0, 0]] })));
  for (const map of [WALL, RIVER]) { const { g, me } = field(map), W = new World(map), q = g.spawnSquad(0, 'hmg', 5, 3); put(me, 5, 3); g.joinSquad(me); let c: Ctl = JSON.parse(JSON.stringify(me.c)), a = 7; const r = () => (a = (a * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 1800; i++) { if (i === 900) { g.leaveSquad(me); c = JSON.parse(JSON.stringify(me.c)); } const supp = i % 400 > 250 ? STUCK.most : i % 400 > 150 ? 1.7 : 0; if (!(i % 2)) q.supp = supp; const own = me.ent!.sq, env = { supp: suppressed(own), pin: g.stuck(own), pace: own?.mods.pace, led: own?.leader === me ? own.type : null, kit: kitOf(own?.type, c.wpn) };
      const cmd = { s: seq++, b: (r() < 0.03 ? BTN.PRONE : 0) | (r() < 0.02 ? BTN.CROUCH : 0) | (r() < 0.8 ? BTN.FWD : 0) | (r() < 0.03 ? BTN.SPRINT : 0) | (r() < 0.02 ? BTN.BRAKE : 0) | (r() < 0.02 ? BTN.SETUP : 0) | (r() < 0.6 ? BTN.FIRE | BTN.TRIG : 0) | (r() < 0.02 ? BTN.SLOT5 : 0) | (r() < 0.02 ? BTN.SLOT1 : 0), y: r() * 6 - 3, p: 0 };
      if (stepControl(c, cmd, W, env) === 'fire') { c.kick += WEAP[c.wpn].kick; if (c.ammo[c.wpn] <= 0) { c.rel = WEAP[c.wpn].reload; c.ads = 0; } } me.cmds.push(cmd); (g as unknown as { runPlayer(p: Player): void }).runPlayer(me); assert.deepEqual(JSON.parse(JSON.stringify(c)), JSON.parse(JSON.stringify(me.c)), `step ${i}`); if (i % 2) g.step(DT); }
  }
});
test('others are told, in the same sixteen bytes, for every weapon', () => {
  const { g, me, foe } = field(); put(me, 10, 0); put(foe, 30, 0); const told = () => decodeSnapshot(encodeSnapshot(viewFor(g, foe, true)).buffer).ents.find(e => e.id === me.ent!.id)!; press(g, me, BTN.PRONE); assert.ok(told().crouch && !told().prone, 'on his way he looks like one who ducks'); press(g, me, 0, 1); assert.ok(told().prone && !told().crouch);
  const e = told(); for (const w of Object.keys(WEAP) as WeaponKey[]) for (const [prone, crouch] of [[true, false], [false, true], [false, false]]) { const x = decodeSnapshot(encodeSnapshot({ head: viewFor(g, foe, false).head, ents: [{ ...e, w, prone, crouch } as Ent] }).buffer).ents[0]; assert.deepEqual([x.w, x.prone, x.crouch], [w, prone, crouch]); }
});
const shoot = (g: Game, foe: Player, at: Soldier, y: number) => { const c = foe.c, hp = at.hp; c.wpn = foe.ent!.w = 'rifle'; c.ammo.rifle = 5; c.kick = 0; foe.viewTime = g.t; const rnd = g.rnd; g.rnd = () => 0; c.yaw = Math.atan2(at.x - c.x, at.z - c.z); c.pitch = Math.atan2(y - eyeHeight(c), Math.hypot(at.x - c.x, at.z - c.z)); (g as unknown as { playerFire(p: Player): void }).playerFire(foe); g.rnd = rnd; return hp - at.hp; };
test('bullets go over him, unless they are aimed at the ground', () => {
  const { g, me, foe } = field(); put(me, 0, 0, Math.PI / 2); put(foe, 20, 0); me.ent!.hp = me.ent!.maxhp = 1e6; lie(g, me); for (const y of [0.8, 1.1, 1.5]) assert.equal(shoot(g, foe, me.ent!, y), 0, `${y} m`); assert.ok(shoot(g, foe, me.ent!, 0.3) > 0);
  press(g, me, BTN.PRONE); assert.ok(shifting(me.c)); press(g, me, 0, 0.5); assert.ok(shoot(g, foe, me.ent!, 0.9) > 0, 'getting up he is as tall as one who crouches'); assert.equal(shoot(g, foe, me.ent!, 1.4), 0);
});
test('behind a low wall: not hit, not seen, and he cannot shoot over it either', () => {
  const { g, me, foe } = field(WALL); put(me, 1.2, 0, -Math.PI / 2); put(foe, -20, 0); me.ent!.hp = me.ent!.maxhp = 1e6; const q = g.spawnSquad(1, 'rifle', -20, 5); for (const m of q.men) m.x = -20; lie(g, me); const far = () => g.world.rayWorld({ x: me.c.x, y: eyeHeight(me.c), z: 0 }, aimDir(me.c)); assert.ok(far() < 1); const hp = me.ent!.hp; for (let i = 0; i < 300; i++) g.step(DT); assert.equal(me.ent!.hp, hp);
  for (const y of [0.2, 0.5, 0.9]) assert.equal(shoot(g, foe, me.ent!, y), 0); foe.seen.clear(); assert.ok(!viewFor(g, foe, false).ents.some(e => e.id === me.ent!.id)); me.c.yaw = -Math.PI / 2; press(g, me, BTN.PRONE); press(g, me, 0, 1.2); assert.ok(far() > 20); for (let i = 0; i < 300; i++) g.step(DT); assert.ok(me.ent!.hp < hp, 'up again, he is fair game');
});
test('in the open a man on the ground is as easy to spot as one who crouches', () => {
  for (const b of [BTN.CROUCH, BTN.PRONE]) { const { g, me } = field(); put(me, 0, 0); const q = g.spawnSquad(1, 'rifle', -30, 0); for (const m of q.men) { m.x = -30; m.rel = 1e9; } press(g, me, b); press(g, me, 0, 1.5); assert.ok(g.vis[1].has(me.ent!)); }
});
test('dying, dropping out and joining: he starts on his feet', () => {
  const { g, me } = field(); lie(g, me); g.kill(me.ent!); assert.equal(lowOf(me.c), 0); for (let i = 0; i < 240; i++) g.step(DT); assert.ok(!me.dead && !me.c.prone); lie(g, me); g.setConnected(me, false); assert.equal(lowBody(g.world, me.ent!), 0); g.setConnected(me, true); assert.equal(me.c.lie, 0);
  const q = g.spawnSquad(0, 'jeep', me.ent!.x + 2, me.ent!.z); lie(g, me); press(g, me, BTN.USE); assert.equal(me.ent!.sq, q); assert.ok(!me.c.prone && me.c.drive);
});
test('drawn, a man on the ground is as low as his hitbox, and his head is where his eyes are', () => {
  for (const [name, o, v] of [['still', {}, 0], ['crawling', {}, 0.8], ['firing', { firing: true }, 0], ['pinned', { pin: true }, 0], ['a wall behind him', { cramped: true }, 0], ['pinned, a wall behind him', { cramped: true, pin: true }, 0], ['at a set-up HMG', { w: 'hmg', up: true }, 0], ['pinned at it', { w: 'hmg', up: true, pin: true }, 0], ['beside a mortar', { w: 'mortar', up: true }, 0]] as [string, Partial<Doing>, number][]) {
    const m = man(), d: Doing = { w: 'rifle', speed: v, alive: true, up: false, low: true, pin: false, crouch: false, kneel: false, firing: false, cramped: false, front: true, variant: 0.5, ...o }; m.vf = v; for (let i = 0; i < 120; i++) { settle(m, d, 1 / 60, v / 60, 0, 0, 0); joints(m, i / 60); const top = Math.max(at[J.neck + 1] + dir[D.headY + 1] * 0.33, at[J.hips + 1] + 0.15); if (i > 60) assert.ok(top < PRONE.height + 0.04 && top > 0.25, `${name}: ${top}`); }
    const head = at[J.neck + 2]; assert.ok(head > -0.4 && head < 0.3, `${name}: head ${head}`); for (const i of [J.ankleL, J.ankleR]) assert.ok(at[i + 1] < 0.2 && at[i + 2] < head - 0.4, `${name}: his legs are on the ground behind him`);
  }
});
