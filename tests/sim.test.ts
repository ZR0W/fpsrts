// The rules, checked without any network or graphics: the prototype's smoke test, plus roles, reconnects and secrecy.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BTN, eyeHeight, newCtl, stepControl, throwAim } from '../shared/control.ts';
import { FIRE, FOLLOW_R, GRENADE, HMG, kitOf, PINNED, RECEIVED, PING_TIME, OFFICER, SMOKE, ECONOMY, SQUAD, sightOf, STRIKE, STUCK, TYPES, PLAYER, WEAP, wrapA } from '../shared/defs.ts';
import { SMALL } from './small-map.ts';
import { decodeSnapshot, encodeSnapshot, parseClient } from '../shared/protocol.ts';
import { World } from '../shared/world.ts';
import { aliveMen, Game, type NewPlayer, type Player } from '../sim/game.ts';
import { isSupport } from '../sim/ai.ts';
import { suppressed } from '../sim/stance.ts';
import { viewFor } from '../sim/view.ts';

const world = new World(SMALL), DT = 1 / 30;
const CMD: NewPlayer = { id: 1, name: 'Cmd', team: 0, role: 'commander', color: 0 }, OFF: NewPlayer = { id: 2, name: 'Off', team: 0, role: 'officer', color: 1 }, OFF2: NewPlayer = { ...OFF, id: 3, name: 'Off2', color: 2 };
const run = (g: Game, s: number) => { for (let i = 0; i < Math.round(s * 30); i++) { g.step(DT); g.events = []; } };
/** a match where the enemy does nothing */
const quiet = (players = [CMD, OFF], sandbox = false, seed = 7) => { const g = new Game(world, { seed, difficulty: 'normal', tickets: 300, sandbox }, players); g.freezeAI = true; for (const q of g.squadsOf(1)) for (const m of q.men) g.kill(m); g.step(DT); g.events = []; return g; };
const warp = (p: Player, x: number, z: number) => { p.ent!.x = p.c.x = x; p.ent!.z = p.c.z = z; };
let seq = 1; const press = (g: Game, p: Player, b: number, secs = 0, yaw = p.c.yaw, pitch = 0) => { const n = Math.max(1, Math.round(secs * 60)); for (let i = 0; i < n; i += 2) { for (let k = 0; k < Math.min(2, n - i); k++) p.cmds.push({ s: seq++, b, y: yaw, p: pitch }); g.step(DT); } };

test('paths go round buildings', () => {
  let cur = { x: -20, z: -9 }; const path = world.findPath(-20, -9, 20, 9);
  assert.ok(path.length > 1); for (const p of path) { assert.ok(world.clearPath(cur.x, cur.z, p.x, p.z)); cur = p; }
});
test('every route is walkable, at a width that fits a man, a jeep or a tank', () => {
  let a = 5; const r = () => (a = (a * 16807) % 2147483647) / 2147483647, spot = (m: number) => { for (;;) { const x = (r() - 0.5) * 190, z = (r() - 0.5) * 130; if (world.clearPath(x, z, x, z, m)) return { x, z }; } };
  for (const R of [0.35, 1.3, 1.6]) for (let i = 0; i < 500; i++) { const s = spot(R + 0.1), t = spot(R + 0.1); let c = s; for (const p of world.findPath(s.x, s.z, t.x, t.z, R)) { assert.ok(world.clearPath(c.x, c.z, p.x, p.z, R - 0.07), `radius ${R}: ${JSON.stringify([s, t, c, p])}`); c = p; } assert.ok(Math.hypot(c.x - t.x, c.z - t.z) < 3); }
});
test('nobody is left behind a wall', () => {
  for (const type of ['rifle', 'tank'] as const) for (const [x0, z0, x1, z1] of [[-60, -45, -22, 55], [-40, -14, 30, 20], [-60, 22, 20, -60], [20, -55, -50, 30]]) { const g = quiet(); for (const s of g.squadsOf(0)) for (const m of s.men) g.kill(m); const q = g.spawnSquad(0, type, x0, z0); g.order(q, 'move', x1, z1); run(g, 70); assert.equal(q.order.k, 'idle'); for (const m of q.men) assert.ok(!m.moving && Math.hypot(m.x - x1, m.z - z1) < 8, `${type} ${[x0, z0, x1, z1]}: ${m.x},${m.z}`); }
});
test('a retreating squad runs, however hard it is being shot at', () => {
  const pace = (k: 'move' | 'retreat', supp: number) => { const g = quiet(), q = g.spawnSquad(0, 'rifle', 0, 0); q.supp = supp; g.order(q, k, -60, 0); let way = 0; for (let i = 0; i < 90; i++) { const { cx, cz } = q; if (supp) q.supp = supp; g.step(DT); way += Math.hypot(q.cx - cx, q.cz - cz); } return way / 3; };
  const walk = pace('move', 0), run2 = pace('retreat', 2.5); assert.ok(Math.abs(walk - TYPES.rifle.speed) < 0.2, `walks ${walk}`); assert.ok(Math.abs(run2 - walk * SQUAD.retreat) < 0.2, `runs ${run2}`); assert.ok(Math.abs(pace('move', 2.5) - walk * PINNED.move) < 0.2, 'suppression still slows everyone else');
  const g = quiet(), q = g.spawnSquad(0, 'rifle', 0, 0), shown = () => viewFor(g, g.players.get(1)!, true).head.slow!.cmd!.squads.find(x => x.id === q.id)!.supp; q.supp = 2.5; g.step(DT); assert.ok(shown()); g.order(q, 'retreat'); g.step(DT); assert.ok(!shown()); g.order(q, 'stop'); g.step(DT); assert.ok(shown(), 'calling off the retreat does not shake it off');
});
test('a ping names an enemy the officer can see, and never one he cannot', () => {
  const g = quiet(), p = g.players.get(2)!, at = (x: number, z: number) => { g.spot(p, x, z); return g.teams[0].spots.get('2red')!.what; }; p.c.wpn = 'binoc';
  const tank = g.spawnSquad(1, 'tank', p.ent!.x + 30, p.ent!.z).men[0]; p.seen.clear(); p.viewTime = g.t;
  assert.notEqual(at(tank.x - 1.9, tank.z), 'enemy Tank', 'not seen yet'); p.seen.set(tank.id, g.t); assert.equal(at(tank.x - 1.9, tank.z), 'enemy Tank'); assert.notEqual(at(tank.x - 8, tank.z), 'enemy Tank', 'too far from it');
  const q = g.points[0]; assert.equal(at(q.x, q.z), q.name);
});
test('the computer refills a worn squad at HQ before sending it out', () => {
  const g = quiet([OFF]), q = g.squadsOf(0)[0]; q.men.slice(1).forEach(m => g.kill(m)); q.cx = -50; q.men[0].x = -50; g.teams[0].mp = 0; g.teams[0].bonus = 0; g.freezeAI = false; run(g, 25); assert.ok(world.inHQ(q.px, q.pz, 0)); assert.equal(aliveMen(q).length, 1); run(g, 10); assert.ok(world.inHQ(q.px, q.pz, 0), 'waits');
  g.teams[0].mp = 200; run(g, SQUAD.reinforceTime * 2); const n = aliveMen(q).length; assert.ok(n > 1 && n < 5, `${n} men`); assert.ok(world.inHQ(q.px, q.pz, 0), 'stays until it is full'); run(g, SQUAD.reinforceTime * 3); assert.equal(aliveMen(q).length, 5); run(g, 12); assert.ok(!world.inHQ(q.px, q.pz, 0), 'back to the front');
});
test('support teams stay put until enough friends are in front, then set up behind them', () => {
  for (const type of ['hmg', 'sniper', 'bazooka', 'mortar'] as const) {
    const g = quiet([OFF, OFF2]); assert.ok(isSupport(type)); for (const q of g.squadsOf(0)) for (const m of q.men) g.kill(m); g.teams[0].mp = -1e6; const s = g.spawnSquad(0, type, -60, 2); g.step(DT); g.freezeAI = false; const x = s.px; run(g, 15); assert.ok(Math.abs(s.px - x) < 4, `${type} waits`);
    const r = [0, 1].map(k => { const q = g.spawnSquad(0, 'rifle', -16, k * 6 - 3), p = g.players.get(2 + k)!; warp(p, q.px, q.pz); g.joinSquad(p); return q; }); assert.ok(r.every(q => q.leader)); run(g, 35); assert.ok(s.px > x + 5, `${type} moved up to ${s.px}`); assert.ok(s.px < r[0].px - 3, 'but stays behind'); const y = s.px; run(g, 15); assert.ok(Math.abs(s.px - y) < 1, 'and stays there');
  }
});
test('personalities build different armies', () => {
  const army = (style: 'aggressive' | 'deathball' | 'turtle') => { const n: Record<string, number> = {}; for (let seed = 1; seed <= 24; seed++) { const g = new Game(world, { seed, difficulty: 'normal', tickets: 300, sandbox: false, style }, [OFF]); assert.equal(g.teams[1].style, style); assert.equal(g.teams[0].style, 'balanced'); const seen = new Set<number>(); while (g.over === null && g.t < 900) { run(g, 1); for (const q of g.squadsOf(1)) if (!seen.has(q.id)) { seen.add(q.id); n[q.type] = (n[q.type] ?? 0) + 1; } } } return n; };
  const a = army('aggressive'), t = army('turtle'), d = army('deathball'); const share = (n: Record<string, number>, ...k: string[]) => k.reduce((x, y) => x + (n[y] ?? 0), 0) / Object.values(n).reduce((x, y) => x + y), dug = (n: Record<string, number>) => share(n, 'hmg', 'mortar'); assert.ok(dug(t) > 0.25 && dug(t) > dug(a) * 2 && dug(t) > dug(d) * 1.5, JSON.stringify([a, d, t])); assert.ok(share(d, 'tank') > share(t, 'tank'), JSON.stringify([d, t])); /* only a few tanks a match, so it takes many matches to tell */ assert.deepEqual(parseClient('{"t":"cfg","style":"turtle"}')!.t, 'cfg'); assert.equal(parseClient('{"t":"cfg","style":"cheater"}'), null);
});
test('queued orders run in turn and a plain order replaces them', () => {
  const g = quiet(), q = g.squadsOf(0)[0];
  g.order(q, 'move', -60, -20); g.order(q, 'amove', -52, -42, null, true); g.order(q, 'move', -40, -30, null, true);
  assert.equal(q.queue.length, 2); run(g, 45);
  assert.equal(q.order.k, 'idle'); assert.ok(Math.hypot(q.px + 40, q.pz + 30) < 3);
  g.order(q, 'move', -50, -38); g.order(q, 'move', -60, -38, null, true); g.order(q, 'move', -70, 0); assert.equal(q.queue.length, 0);
});
test('infantry captures points and raises income; a jeep cannot capture', () => {
  const g = quiet(); g.order(g.squadsOf(0)[0], 'move', -52, -42); g.spawnSquad(0, 'jeep', -52, 42); const before = g.income(0); run(g, 45);
  assert.equal(g.points[0].own, 0); assert.ok(g.income(0) > before); assert.equal(g.points[1].prog, 0);
});
test('building costs manpower, takes time and respects the cap', () => {
  const g = quiet(); g.teams[0].mp = 1500; const n = g.squadsOf(0).length;
  assert.equal(g.queueBuild(0, 'hmg'), null); assert.equal(g.teams[0].mp, 1500 - TYPES.hmg.cost); run(g, TYPES.hmg.build + 1); assert.equal(g.squadsOf(0).length, n + 1);
  for (let i = 0; i < 20; i++) { g.teams[0].mp = 1500; g.queueBuild(0, 'rifle'); run(g, 5); } assert.ok(g.squadsOf(0).length + g.teams[0].queue.length <= ECONOMY.cap);
});
test('combat kills; jeeps shrug off part of a bullet and repair only out of combat', () => {
  const g = quiet(); const a = g.spawnSquad(0, 'rifle', -10, 40), b = g.spawnSquad(1, 'rifle', 15, 40); run(g, 40); assert.ok(aliveMen(a).length + aliveMen(b).length < 10);
  const h = quiet(), j = h.spawnSquad(0, 'jeep', -45, 0).men[0]; h.damage(j, 100, null); assert.equal(Math.round(j.maxhp - j.hp), Math.round(70 * RECEIVED.still)); run(h, 5); assert.equal(Math.round(j.maxhp - j.hp), Math.round(70 * RECEIVED.still)); run(h, 8); assert.ok(j.maxhp - j.hp < 5);
});
test('holding more victory points drains tickets and ends the match', () => {
  const g = quiet(); g.points[2].own = g.points[3].own = 0; g.points[4].own = 1; run(g, 10);
  assert.ok(Math.abs(g.teams[1].tickets - 295) < 0.1); g.teams[1].tickets = 0.1; run(g, 1); assert.equal(g.over, 0);
});
test('a commander has no body and an officer cannot command or switch view', () => {
  const g = quiet(), c = g.players.get(1)!, o = g.players.get(2)!;
  assert.equal(c.officer, null); assert.ok(g.canCommand(c)); assert.ok(!g.canCommand(o));
  g.toggleView(o); g.toggleView(c); assert.ok(!o.commanding); assert.ok(c.commanding);
});
test('the sandbox keeps the Tab switch, but only back at HQ', () => {
  const g = quiet([CMD], true), p = g.players.get(1)!; assert.ok(p.commanding); g.toggleView(p); assert.ok(!p.commanding);
  warp(p, 0, 0); g.toggleView(p); assert.ok(!p.commanding); warp(p, -80, 0); g.toggleView(p); assert.ok(p.commanding);
});
test('officers join squads, take the crew weapon, share a squad and hand it over', () => {
  const g = quiet([CMD, OFF, OFF2]), a = g.players.get(2)!, b = g.players.get(3)!, q = g.spawnSquad(0, 'hmg', -60, 30); run(g, 1);
  warp(a, q.px, q.pz); g.joinSquad(a); assert.equal(a.c.wpn, 'hmg'); assert.equal(q.leader, a);
  g.order(q, 'move', 0, 0); assert.equal(q.order.k, 'idle'); // the commander can't pull it away
  warp(b, q.px, q.pz); g.joinSquad(b); assert.ok(['srifle', 'ssmg'].includes(b.c.wpn), b.c.wpn); assert.equal(q.leader, a);
  g.leaveSquad(a); assert.equal(q.leader, b); assert.equal(a.ent, a.officer); assert.equal(a.c.wpn, 'revolver'); g.leaveSquad(b); assert.equal(q.leader, null);
});
test('an officer who joins takes over the gun as it is, and hands it back the same way', () => {
  const g = quiet(), p = g.players.get(2)!, q = g.spawnSquad(0, 'hmg', -60, 30), gun = q.men.find(m => m.w === 'hmg')!; run(g, WEAP.hmg.setup! + 2); const arc = q.arc!; assert.ok(q.arc !== null);
  gun.ammo = 17; p.c.ammo.revolver = 5; warp(p, q.px, q.pz); g.joinSquad(p); assert.equal(p.ent, p.officer); assert.ok(['srifle', 'ssmg'].includes(gun.w), gun.w); assert.equal(p.c.ammo.hmg, 17); assert.equal(p.c.set, 1, 'the gun stays set up'); assert.equal(p.c.setDir, arc); run(g, 0.5); assert.equal(p.c.set, 1);
  p.c.ammo.hmg = 9; const at = { x: gun.x, z: gun.z }; warp(p, gun.x + 1, gun.z); g.leaveSquad(p); assert.equal(gun.w, 'hmg'); assert.equal(gun.ammo, 9); assert.equal(p.c.ammo.revolver, 5, 'his own weapon is as he left it'); run(g, 0.5);
  assert.ok(q.setupT >= WEAP.hmg.setup! && q.arc !== null && Math.abs(q.arc - arc) < 0.01, 'still set up'); assert.ok(Math.hypot(gun.x - at.x, gun.z - at.z) < 0.4);
  // half-way through a reload, and through setting up
  const r = g.spawnSquad(0, 'rifle', -60, 45); run(g, 1); for (const m of r.men) { m.ammo = 0; m.rel = 1.5; } warp(p, r.px, r.pz); g.joinSquad(p); assert.equal(p.c.ammo.rifle, WEAP.rifle.mag, 'he has a rifle of his own'); p.c.ammo.rifle = 0; g.leaveSquad(p); g.joinSquad(p); assert.equal(p.c.ammo.rifle, 0); assert.ok(p.c.rel > 0); g.leaveSquad(p); assert.equal(r.men[0].ammo, 0);
  const n = g.spawnSquad(0, 'hmg', -60, 58); run(g, 0.5); n.setupT = WEAP.hmg.setup! / 2; warp(p, n.px, n.pz); g.joinSquad(p); assert.ok(Math.abs(p.c.set - 0.5) < 0.01 && p.c.setting); run(g, 0.1);
});
test('a mortar crew keeps its set-up and its wait for the next shell', () => {
  const g = quiet(), p = g.players.get(2)!, q = g.spawnSquad(0, 'mortar', -60, 30); run(g, 1); q.setupT = 99; q.mortarCd = WEAP.mortar.crewGap!; warp(p, q.px, q.pz); g.joinSquad(p);
  assert.equal(p.c.wpn, 'mortar'); assert.equal(p.c.set, 1); assert.ok(Math.abs(p.c.rel - WEAP.mortar.reload) < 0.01); g.leaveSquad(p); assert.ok(q.setupT >= WEAP.mortar.setup!); assert.ok(Math.abs(q.mortarCd - WEAP.mortar.crewGap!) < 0.01);
});
test('officers are told who is suppressed or pinned; pinned men stay where they are, also behind a player', () => {
  const g = quiet(), p = g.players.get(2)!, q = g.spawnSquad(0, 'rifle', -60, 30); run(g, 2); warp(p, q.px, q.pz); g.joinSquad(p); const ent = () => viewFor(g, p, false).ents.find(e => e.id === q.men.find(m => !m.ctl)!.id)!;
  assert.ok(!ent().supp); q.supp = 1.6; assert.ok(ent().supp && !ent().pin); q.supp = 4; assert.ok(ent().pin); warp(p, p.c.x + 15, p.c.z); const was = q.men.map(m => m.x); for (let i = 0; i < 30; i++) { q.supp = 4; run(g, 1 / 30); }
  q.men.forEach((m, i) => { if (!m.ctl) { assert.equal(m.x, was[i]); assert.ok(!m.moving); } });
});
test('a jeep takes one driver and drives', () => {
  const g = quiet([CMD, OFF, OFF2]), a = g.players.get(2)!, b = g.players.get(3)!, q = g.spawnSquad(0, 'jeep', -60, 0); run(g, 0.5); warp(a, -58, 0); warp(b, -58, 0.5);
  g.joinSquad(a); g.joinSquad(b); assert.ok(a.c.drive); assert.equal(b.ent, b.officer);
  const x = q.men[0].x; press(g, a, BTN.FWD | BTN.DRIVE, 2); assert.ok(q.men[0].x - x > 8);
});
test('a set-up HMG sees over low walls', () => { const c = newCtl(0, 0, 0, 'hmg'); for (let i = 0; i < 120; i++) stepControl(c, { s: i + 1, b: i ? 0 : BTN.SETUP, y: 0, p: 0 }, world, { supp: false, kit: ['hmg'] }); assert.equal(c.set, 1); assert.ok(eyeHeight(c) > 1.35); });
test('a player shoots what they aim at, and is credited', () => {
  const g = quiet(), p = g.players.get(2)!, foe = g.spawnSquad(1, 'rifle', -50, 60); g.soldiers.filter(s => s.sq === foe).slice(1).forEach(m => g.kill(m)); const m = foe.men[0]; g.vis[0].clear();
  for (let i = 0; i < 600 && m.alive; i++) { m.tgt = null; m.rt = 9; p.ent!.hp = 100; warp(p, -60, m.z); p.viewTime = g.t; press(g, p, i % 15 ? 0 : BTN.TRIG, 0, Math.atan2(m.x - p.c.x, m.z - p.c.z), -0.04); }
  assert.ok(!m.alive); assert.equal(p.kills, 1);
});
test('players walk at the pace of riflemen', () => {
  const g = quiet(), p = g.players.get(2)!, q = g.squadsOf(0)[0]; warp(p, -80, 25); run(g, 1); const x = p.ent!.x; press(g, p, BTN.FWD, 2, Math.PI / 2); const walked = p.ent!.x - x;
  g.order(q, 'move', -20, 3); run(g, 1); const cx = q.cx; run(g, 2); assert.ok(Math.abs(walked - (q.cx - cx)) < 0.5, `${walked} against ${q.cx - cx}`);
});
test('a joined squad holds, then follows and spreads out once the officer has gone ahead', () => {
  const g = quiet(), p = g.players.get(2)!, q = g.spawnSquad(0, 'rifle', -56, 3); run(g, 2); warp(p, q.px, q.pz); g.joinSquad(p); const men = q.men.filter(m => !m.ctl); run(g, 2);
  for (const m of men) assert.ok(Math.hypot(m.x - p.ent!.x, m.z - p.ent!.z) > 1.5, 'nobody stands in the officer\'s face'); const at = men.map(m => [m.x, m.z]);
  press(g, p, BTN.FWD, 2.5, -Math.PI / 2); men.forEach((m, i) => assert.ok(Math.hypot(m.x - at[i][0], m.z - at[i][1]) < 3, 'no running around')); assert.ok(men.filter((m, i) => Math.hypot(m.x - at[i][0], m.z - at[i][1]) < 0.1).length >= 2, 'most stay put'); assert.equal(g.squadState(q), 'hold');
  warp(p, -35, 3); g.step(DT); assert.equal(g.squadState(q), 'follow'); run(g, 14); assert.equal(g.squadState(q), 'hold');
  for (const a of men) { assert.ok(Math.hypot(a.x - p.ent!.x, a.z - p.ent!.z) < FOLLOW_R); for (const b of men) if (a !== b) assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > 2.5, 'spread out'); }
});
test('an officer alone carries a revolver, grenades, smoke and binoculars', () => {
  const g = quiet(), p = g.players.get(2)!; assert.equal(p.c.wpn, 'revolver'); press(g, p, BTN.SLOT2); assert.equal(p.c.wpn, 'grenade'); press(g, p, BTN.SLOT3); assert.equal(p.c.wpn, 'smoke'); press(g, p, BTN.SLOT4); assert.equal(p.ent!.w, 'binoc'); press(g, p, 0, 0.5); g.events = [];
  press(g, p, BTN.TRIG | BTN.FIRE, 1); assert.ok(!g.events.some(e => e.e === 'shot')); assert.equal(p.c.ads, 1); press(g, p, BTN.SWITCH); assert.equal(p.c.wpn, 'revolver');
  press(g, p, BTN.SLOT4); g.setConnected(p, false); run(g, 0.2); assert.equal(p.ent!.w, 'revolver'); assert.deepEqual(kitOf('hmg', 'hmg'), ['hmg']);
});
test('bullets barely scratch a tank; a kneeling player destroys it with two rockets', () => {
  const g = quiet(), p = g.players.get(2)!, t = g.spawnSquad(1, 'tank', -20, 60).men[0], q = g.spawnSquad(0, 'bazooka', -55, 60); g.damage(t, 100, null); assert.ok(Math.abs(t.maxhp - t.hp - 3 * RECEIVED.still) < 1e-9);
  for (const m of q.men.slice(1)) g.kill(m); warp(p, q.px, q.pz); g.joinSquad(p); assert.equal(p.c.wpn, 'bazooka'); const aim = () => Math.atan2(t.x - p.c.x, t.z - p.c.z), go = (b: number, s: number) => { for (let i = 0; i < s * 30; i++) { t.rel = 9; press(g, p, i ? 0 : b, 1 / 30, aim(), -0.01); } };
  press(g, p, BTN.TRIG, 0, aim()); assert.equal(g.projectiles.length, 0, 'must kneel first'); go(BTN.SETUP, 2); assert.equal(p.c.set, 1); go(BTN.TRIG, 7); assert.ok(t.alive && t.hp < 400, `hp ${t.hp}`); go(BTN.TRIG, 3); assert.ok(!t.alive); assert.equal(p.kills, 1);
});
test('a set-up HMG soon suppresses a squad that comes at it, and pins it before it arrives; pinned men lie down, which helps against bullets, not blasts', () => {
  const g = quiet(), h = g.spawnSquad(0, 'hmg', -70, 60), q = g.spawnSquad(1, 'rifle', -15, 57); g.order(q, 'move', -70, 60); h.setupT = 9; let first = 0, low = 0; while (!g.stuck(q) && g.t < 60) { for (const m of q.men) m.hp = m.maxhp; run(g, 0.1); if (!first && q.supp > 0) first = g.t; if (!low && suppressed(q)) low = g.t; } assert.ok(first && low - first < 3, `took ${low - first}`); assert.ok(g.stuck(q) && Math.hypot(q.px - h.px, q.pz - h.pz) > 10, `pinned at ${Math.hypot(q.px - h.px, q.pz - h.pz)} m`);
  const m = q.men.find(x => x.alive)!; Object.assign(m, { x: -15, z: 57, moving: false }); /* standing in the open */ const lost = (blast: boolean) => { m.hp = m.maxhp; g.damage(m, blast ? { bullet: 0, explosion: 20, piercing: 0 } : 20, null); return m.maxhp - m.hp; }; q.supp = 2; const pinned = lost(false), blast = lost(true); q.supp = 0; const free = lost(false);
  assert.ok(Math.abs(pinned - 20 * RECEIVED.prone) < 0.01 && Math.abs(free - 20 * RECEIVED.still) < 0.01, `${pinned} of ${free}`); assert.equal(blast, 20);
});
test('a set-up HMG fires only inside its arc, and packs up to face a flank', () => {
  const g = quiet(), h = g.spawnSquad(0, 'hmg', -70, 60), gun = h.men[0]; h.face = Math.PI / 2; run(g, 3); assert.ok(Math.abs(wrapA(h.arc! - Math.PI / 2)) < 0.1, `arc ${h.arc}`);
  const q = g.spawnSquad(1, 'rifle', -70, 45); for (const m of q.men) { m.rel = 999; m.hp = m.maxhp = 1e6; } const was = h.arc!; let turned = 0, fired = 0; const from = g.t;
  while (g.t - from < 12 && !fired) { g.events = []; g.step(DT); if (h.arc === null && !turned) turned = g.t - from; for (const e of g.events) if (e.e === 'shot' && e.src === gun.id) { fired = g.t - from; assert.ok(h.arc !== null && Math.abs(wrapA(h.arc - was)) > HMG.arc, 'only once it has turned'); assert.ok(Math.abs(wrapA(Math.atan2(e.b.x - gun.x, e.b.z - gun.z) - h.arc!)) < HMG.arc + 0.15); } }
  assert.ok(turned >= 0.9 && fired - turned > 3.4, `turned ${turned}, fired ${fired}`);
});
test('an HMG told which way to face sets up that way, turns to a flank, and turns back when it is quiet', () => {
  const g = quiet(), h = g.spawnSquad(0, 'hmg', -76, 60), near = (a: number | null, b: number) => a !== null && Math.abs(wrapA(a - b)) < 0.02; g.order(h, 'move', -70, 60, null, false, Math.PI / 2); run(g, 8); assert.equal(h.order.k, 'idle'); assert.ok(near(h.arc, Math.PI / 2), `arc ${h.arc}`);
  const q = g.spawnSquad(1, 'rifle', -70, 45); for (const m of q.men) { m.rel = 999; m.hp = m.maxhp = 1e6; } run(g, 8); assert.ok(near(h.hold, Math.PI / 2) && h.away && !near(h.arc, Math.PI / 2), 'turned to the flank');
  for (const m of q.men) g.kill(m); run(g, 14); assert.ok(near(h.arc, Math.PI / 2), `back to ${h.arc}`); g.order(h, 'move', -76, 60); assert.equal(h.hold, null, 'a new order clears it');
  const k = g.spawnSquad(1, 'rifle', -76, 45); for (const m of k.men) { m.rel = 999; m.hp = m.maxhp = 1e6; } g.order(h, 'move', -70, 60, null, false, 0); let first: number | null = null; for (let i = 0; i < 300 && first === null; i++) { run(g, DT); if (h.order.k === 'idle') first = h.arc; } assert.ok(near(first, 0), 'an enemy in sight does not change where it sets up');
  assert.equal((parseClient('{"t":"order","ids":[1],"k":"move","x":0,"z":0,"target":0,"q":false,"face":1.5}') as { face: number }).face, 1.5); assert.equal(parseClient('{"t":"order","ids":[1],"k":"move","x":0,"z":0,"target":0,"q":false,"face":"x"}'), null);
});
test('a player on an HMG is held to the same arc', () => { const c = newCtl(0, 0, 0, 'hmg'); for (let i = 0; i < 120; i++) stepControl(c, { s: i + 1, b: i ? 0 : BTN.SETUP, y: i < 100 ? 0 : 2, p: 0 }, world, { supp: false, kit: ['hmg'] }); assert.ok(Math.abs(c.yaw - HMG.arc) < 1e-6, `${c.yaw}`); });
test('suppression slows squads a little, spoils bazooka and mortar fire, and is shown to everyone who sees them', () => {
  const pace = (supp: number) => { const g = quiet(), q = g.spawnSquad(0, 'rifle', 0, 0); g.order(q, 'move', -60, 0); run(g, 1); const x = q.cx, z = q.cz; for (let i = 0; i < 30; i++) { q.supp = supp; g.step(DT); } return Math.hypot(q.cx - x, q.cz - z); }; assert.ok(Math.abs(pace(2) / pace(0) - PINNED.move) < 0.05, `${pace(2)} of ${pace(0)}`);
  const fire = (type: 'bazooka' | 'mortar', supp: number) => { const g = quiet(), b = g.spawnSquad(0, type, -70, 60), t = g.spawnSquad(1, 'jeep', -42, 60).men[0], miss: number[] = []; t.maxhp = 1e7; for (let i = 0; i < 90 * 30; i++) { b.supp = supp; t.hp = t.maxhp; t.rel = 99; for (const m of b.men) m.hp = m.maxhp; g.events = []; g.step(DT); for (const e of g.events) if (e.e === 'shell') miss.push(Math.hypot(e.b.x - t.x, e.b.z - t.z)); else if (e.e === 'proj') miss.push(Math.abs(wrapA(Math.atan2(e.d.x, e.d.z) - Math.atan2(t.x - e.a.x, t.z - e.a.z)))); } return { n: miss.length, off: miss.reduce((a, x) => a + x, 0) / miss.length }; };
  for (const type of ['bazooka', 'mortar'] as const) { const calm = fire(type, 0), shaken = fire(type, 2); assert.ok(calm.n > 8 && shaken.n < calm.n * 0.7, `${type}: ${shaken.n} shots against ${calm.n}`); assert.ok(shaken.off > calm.off * 1.4, `${type}: ${shaken.off} wide against ${calm.off}`); }
  const g = quiet(), q = g.spawnSquad(1, 'rifle', g.players.get(2)!.ent!.x + 12, g.players.get(2)!.ent!.z); run(g, 0.5); q.supp = 2; const told = (id: number) => decodeSnapshot(encodeSnapshot(viewFor(g, g.players.get(id)!, true)).buffer).ents.filter(e => e.sq === q.id); assert.ok(told(1).length && told(1).every(e => e.supp)); assert.ok(told(2).length && told(2).every(e => e.supp));
});
test('an HMG stops a squad that attacks head on and long holds off two, and a second direction beats it', () => {
  /** how many of ten crews are left after a minute, and how many seconds they last on average */
  const fight = (...from: [number, number][]) => { let held = 0, secs = 0; for (let seed = 1; seed <= 10; seed++) { const g = quiet([CMD], false, seed); for (const q of g.squadsOf(0)) for (const m of q.men) g.kill(m); const h = g.spawnSquad(0, 'hmg', -70, 60); h.face = Math.PI / 2; run(g, 3); for (const [x, z] of from) g.order(g.spawnSquad(1, 'rifle', x, z), 'amove', -70, 60); const t = g.t; while (h.alive && g.t - t < 60) run(g, 0.5); secs += (g.t - t) / 10; if (h.alive) held++; } return { held, secs }; };
  const one = fight([-15, 60]), front = fight([-15, 60], [-15, 66]), side = fight([-15, 60], [-70, 12]); assert.ok(one.held >= 8, `held ${one.held} of 10 against one`); assert.ok(front.secs > 45 && front.secs > side.secs * 1.4, `${front.secs} s head on, ${side.secs} from two sides`); assert.ok(side.held <= 2, `held ${side.held} of 10 from two sides`);
});
test('pinned men hold their fire until it lifts; suppressed ones, and a pinned player, still shoot', () => {
  const shots = (type: 'rifle' | 'bazooka' | 'mortar' | 'hmg', supp: number) => {
    const g = quiet(), q = g.spawnSquad(0, type, 0, 0), d = type === 'mortar' ? 30 : 18, foe = g.spawnSquad(1, 'rifle', d, 0); let n = 0; run(g, 6); // set up and ready
    for (const m of [...q.men, ...foe.men]) m.hp = m.maxhp = 1e6; for (let i = 0; i < 450; i++) { q.supp = supp; foe.supp = 0; g.step(DT); for (const e of g.events) if ((e.e === 'shot' || e.e === 'shell' || e.e === 'proj') && q.men.some(m => m.id === e.src)) n++; g.events = []; } return n;
  };
  for (const type of ['rifle', 'hmg', 'bazooka', 'mortar'] as const) { assert.equal(shots(type, STUCK.most), 0, `${type} pinned`); assert.ok(shots(type, 2) > 0, `${type} suppressed`); }
  const g = quiet(), p = g.players.get(2)!, q = g.spawnSquad(0, 'rifle', 0, 0); warp(p, 0.5, 0); g.joinSquad(p); assert.ok(p.ent!.sq === q); q.supp = STUCK.most; g.step(DT); const had = p.c.ammo[p.c.wpn]; for (let i = 0; i < 60; i++) { q.supp = STUCK.most; press(g, p, BTN.TRIG); } assert.ok(p.c.ammo[p.c.wpn] < had, 'the player fires all the same, once he is on the ground');
});
test('a pinned squad cannot advance but can retreat, and enough shells pin one as a machine gun does', () => {
  const g = quiet(), q = g.spawnSquad(1, 'rifle', 0, 0); g.order(q, 'move', -60, 0); run(g, 1); const hold = () => { const x = q.cx, z = q.cz; for (let i = 0; i < 30; i++) { q.supp = STUCK.most; g.step(DT); } return Math.hypot(q.cx - x, q.cz - z); }; assert.ok(hold() < 0.01); assert.ok(g.stuck(q)); assert.ok(viewFor(g, g.players.get(1)!, true).ents.filter(e => e.sq === q.id).every(e => e.pin)); g.order(q, 'retreat'); assert.ok(hold() > 2);
  const r = g.spawnSquad(1, 'rifle', 20, 50); for (let i = 0; i < 8; i++) (g as unknown as { explode(a: object, team: number, src: null, w: object): void }).explode({ x: r.px, z: r.pz }, 0, null, { ...WEAP.mortar, dmg: { bullet: 0, explosion: 1e-9, piercing: 0 } }); assert.ok(g.stuck(r)); assert.equal(r.supp, STUCK.most, 'the same end for every weapon');
  const t = g.spawnSquad(1, 'jeep', 30, 40); t.supp = STUCK.most; assert.ok(!g.stuck(t), 'vehicles keep moving');
});
test('mortars barely mark a tank or shake its crew; shells, rockets and bombs do', () => {
  const blow = (w: object) => { const g = quiet(), q = g.spawnSquad(1, 'tank', -20, 60), t = q.men[0]; (g as unknown as { explode(a: object, team: number, src: null, w: object, id?: number, direct?: object | null): void }).explode({ x: t.x, z: t.z }, 0, null, w, undefined, w === WEAP.bazooka || w === WEAP.cannon ? t : null); return { lost: (t.maxhp - t.hp) / t.maxhp, shaken: suppressed(q) }; }, m = blow(WEAP.mortar);
  assert.ok(m.lost < 1 / 80); assert.ok(!m.shaken); for (const w of [WEAP.bazooka, WEAP.cannon, STRIKE]) assert.ok(blow(w).lost > 1 / 4.5);
});
test('a player drives a tank; the gun swings round and its shell blasts a group', () => {
  const g = quiet(), p = g.players.get(2)!, q = g.spawnSquad(0, 'tank', -60, 56), tank = q.men[0], foe = g.spawnSquad(1, 'rifle', -30, 56); run(g, 0.1); warp(p, -57, 56); g.joinSquad(p); assert.equal(p.c.wpn, 'cannon'); assert.ok(p.c.drive); const x = tank.x; press(g, p, BTN.FWD | BTN.DRIVE, 2, 0); assert.ok(tank.x - x > 3 && tank.x - x < 12, `drove ${tank.x - x}`);
  press(g, p, BTN.DRIVE, 0.5, 2); assert.ok(p.c.tur > 0.3 && p.c.tur < 1, 'the turret takes time'); const aim = (b: number, n: number) => { for (let i = 0; i < n; i++) press(g, p, BTN.DRIVE | b, 1 / 30, wrapA(Math.atan2(foe.px - p.c.x, foe.pz - p.c.z) - p.c.yaw), -0.1); };
  aim(0, 60); const hp = () => foe.men.reduce((a, m) => a + m.hp, 0), was = hp(); aim(BTN.TRIG, 45); assert.ok(was - hp() > 80, `damage ${was - hp()}`); assert.equal(p.c.ammo.cannon, 0);
});
test('AI crews use the new weapons, and riflemen ignore tanks', () => {
  const g = quiet(), t = g.spawnSquad(1, 'tank', 0, 62).men[0], b = g.spawnSquad(0, 'bazooka', -22, 66); run(g, 12); assert.ok(t.hp < t.maxhp - 100 || !b.alive, `tank ${t.hp}`); assert.ok(b.men.some(m => m.hp < m.maxhp), 'the tank shoots back');
  const h = quiet(), k = h.spawnSquad(1, 'tank', 0, 60), s = h.spawnSquad(0, 'rifle', -25, 62); k.men[0].rel = 99; run(h, 2); assert.ok(s.men.every(m => m.tgt === null));
  let killed = 0; for (let seed = 1; seed <= 8; seed++) { const n = quiet(undefined, false, seed), v = n.spawnSquad(1, 'rifle', -42, 64); n.spawnSquad(0, 'sniper', -95, 64); run(n, 40); killed += 5 - aliveMen(v).length; } // many seeds: one sniper can be unlucky
  assert.ok(killed >= 8, `sniped from beyond rifle range: ${killed}`); assert.ok(sightOf('sniper') > sightOf('rifle'));
});
test('a flood of commands cannot make a player faster', () => {
  const g = quiet(), p = g.players.get(2)!; warp(p, -80, 25); run(g, 1); const x = p.ent!.x;
  for (let i = 0; i < 30; i++) { for (let k = 0; k < 20; k++) p.cmds.push({ s: seq++, b: BTN.FWD, y: Math.PI / 2, p: 0 }); g.step(DT); } assert.ok(p.ent!.x - x < PLAYER.speed * 1.45, `moved ${p.ent!.x - x}`);
});
test('death in a squad: the squad survives, the officer returns at HQ', () => {
  const g = quiet(), p = g.players.get(2)!, q = g.spawnSquad(0, 'rifle', -40, 30); run(g, 1); warp(p, q.px, q.pz); g.joinSquad(p); g.damage(p.ent!, 999, null);
  assert.ok(p.dead); assert.ok(q.alive); assert.equal(q.leader, null); assert.equal(aliveMen(q).length, 5, 'he was one more'); run(g, OFFICER.respawn + 0.5); assert.ok(!p.dead); assert.ok(world.inHQ(p.ent!.x, p.ent!.z, 0));
});
test('a dropped officer steps out of the squad, the computer runs him, and reconnecting takes him back', () => {
  const g = quiet(), p = g.players.get(2)!, q = g.spawnSquad(0, 'rifle', -40, 30); run(g, 1); warp(p, q.px, q.pz); g.joinSquad(p); const body = p.ent;
  g.setConnected(p, false); assert.equal(q.leader, null); g.order(q, 'move', -50, 20); run(g, 3); g.setConnected(p, true); assert.equal(p.ent, body); assert.equal(body, p.officer); assert.equal(body!.sq, null); assert.equal(q.leader, null); assert.ok(Math.abs(p.c.x - body!.x) < 0.01);
  g.setConnected(p, false); g.kill(body!); assert.ok(p.dead); run(g, 7); g.setConnected(p, true); assert.equal(p.ent, p.officer); assert.equal(p.ent!.ctl, p);
  g.removePlayer(2); assert.ok(!g.soldiers.includes(p.officer!)); run(g, 1);
});
test('teams without a commander get an AI one; teams without humans get the difficulty bonus', () => {
  const g = new Game(world, { seed: 1, difficulty: 'hard', tickets: 300, sandbox: false }, [OFF]); assert.ok(g.teams[0].ai && g.teams[1].ai); assert.ok(g.income(1) > g.income(0));
  const h = new Game(world, { seed: 1, difficulty: 'hard', tickets: 300, sandbox: false }, [CMD, { ...CMD, id: 5, team: 1 }]); assert.ok(!h.teams[0].ai && !h.teams[1].ai); assert.equal(h.income(0), h.income(1));
});
test('hidden enemies are never sent', () => {
  const g = quiet(), far = g.spawnSquad(1, 'rifle', 60, 0), c = g.players.get(1)!, o = g.players.get(2)!; run(g, 1);
  const sees = (p: Player) => viewFor(g, p, true).ents.some(e => e.sq === far.id); assert.ok(!sees(c)); // out of sight of every friendly
  warp(o, 2, 9); o.eye = { x: 2, z: 9 }; for (const m of far.men) { m.x = 22; m.z = 9; } o.seen.clear(); assert.ok(!sees(o), 'behind a house'); o.eye = { x: 2, z: 20 }; assert.ok(sees(o), 'in the open');
  assert.equal(viewFor(g, o, true).head.slow!.cmd, null); // no economy, tickets or squad list in the field
});
test('snapshots survive the trip', () => {
  const g = new Game(world, { seed: 3, difficulty: 'normal', tickets: 300, sandbox: false }, [CMD, OFF]); run(g, 20); const s = viewFor(g, g.players.get(2)!, true), d = decodeSnapshot(encodeSnapshot(s).buffer);
  assert.deepEqual(d.head, JSON.parse(JSON.stringify(s.head))); assert.equal(d.ents.length, s.ents.length);
  s.ents.forEach((e, i) => { assert.equal(d.ents[i].id, e.id); assert.equal(d.ents[i].w, e.w); assert.ok(Math.abs(d.ents[i].x - e.x) < 0.01 && Math.abs(wrapA(d.ents[i].yaw - e.yaw)) < 0.01); });
});
test('malformed messages are rejected', () => {
  for (const bad of ['', '{', 'null', '[]', '{"t":"nope"}', '{"t":"build","type":"plane"}', '{"t":"build","type":"__proto__"}', '{"t":"in","rt":1,"c":[[1,0,null,0]]}', '{"t":"in","rt":1,"c":[[1.5,0,0,0]]}', '{"t":"order","ids":[-1],"k":"move","x":0,"z":0,"target":0,"q":false}', '{"t":"order","ids":[1],"k":"attack","x":0,"z":0,"target":0,"q":false}', `{"t":"in","rt":1,"c":[${Array(31).fill('[1,0,0,0]').join()}]}`, '{"t":"set","color":99}', '{"t":"chat","text":"   "}']) assert.equal(parseClient(bad), null, bad);
  assert.deepEqual(parseClient('{"t":"chat","text":" hi\\u0000\\u202e  there "}'), { t: 'chat', text: 'hi there' });
});
test('the same seed plays the same match', () => {
  const play = () => { const g = new Game(world, { seed: 42, difficulty: 'normal', tickets: 150, sandbox: false }, [OFF]); run(g, 240); return JSON.stringify([g.teams, g.soldiers.map(s => [s.id, s.x, s.z, s.hp])]); }; assert.equal(play(), play());
});
test('AI against AI plays to a finish, quickly enough to run in real time', t => {
  const g = new Game(world, { seed: 5, difficulty: 'normal', tickets: 300, sandbox: false }, [OFF]); const t0 = performance.now(); let n = 0, worst = 0;
  while (g.over === null && n < 30 * 60 * 40) { const a = performance.now(); g.step(DT); worst = Math.max(worst, performance.now() - a); g.events = []; n++; }
  t.diagnostic(`winner ${g.over} after ${(g.t / 60).toFixed(1)} min; mean tick ${((performance.now() - t0) / n).toFixed(2)} ms, worst ${worst.toFixed(1)} ms`); assert.notEqual(g.over, null); for (const s of g.soldiers) assert.ok(Number.isFinite(s.x + s.z + s.hp));
});

test('a commando is tougher, and his grenades blow up where the ring shows, run out and come back', () => {
  const g = quiet(), p = g.players.get(2)!; assert.equal(p.ent!.maxhp, OFFICER.hp); warp(p, -40, 0); const foe = g.spawnSquad(1, 'rifle', 60, 60);
  press(g, p, BTN.SLOT2); press(g, p, 0, 0.5, Math.PI / 2, 0.1); const at = throwAim(p.c, g.world), d = Math.hypot(at.x + 40, at.z); assert.ok(d > 8 && d < 30, `lands ${d} m away`);
  for (const m of foe.men) { m.x = at.x; m.z = at.z; } foe.cx = at.x; foe.cz = at.z; g.events = []; press(g, p, BTN.TRIG, 0, Math.PI / 2, 0.1); assert.ok(g.events.some(e => e.e === 'shell' && e.w === 'grenade')); assert.equal(p.c.ammo.grenade, 1);
  const hp = foe.men.reduce((a, m) => a + m.hp, 0); press(g, p, 0, at.T + 0.2, Math.PI / 2, 0.1); assert.ok(foe.men.reduce((a, m) => a + Math.max(0, m.hp), 0) < hp - 100, 'it hurts'); for (const m of foe.men) g.kill(m);
  press(g, p, 0, 1); press(g, p, BTN.TRIG); assert.equal(p.c.ammo.grenade, 0); g.events = []; press(g, p, 0, 1); press(g, p, BTN.TRIG); assert.ok(!g.events.some(e => e.e === 'shell'), 'none left');
  const q = g.spawnSquad(0, 'rifle', p.c.x + 2, p.c.z); g.step(DT); g.joinSquad(p); assert.equal(p.ent!.sq, q); g.leaveSquad(p); assert.equal(p.c.ammo.grenade, 0, 'a squad is no grenade shop'); press(g, p, 0, GRENADE.again + 1); assert.equal(p.c.ammo.grenade, 1);
});
test('reinforcing at HQ brings men back one at a time, and stops when the squad leaves', () => {
  const g = quiet(), q = g.squadsOf(0)[0], hq = g.world.map.hq[0], full = TYPES.rifle.men; run(g, 0.2); for (const m of q.men.slice(1)) g.kill(m); g.teams[0].mp = 1000;
  assert.ok(g.reinforce(q)); run(g, SQUAD.reinforceTime * 0.8); assert.equal(aliveMen(q).length, 1); run(g, SQUAD.reinforceTime * 0.4); assert.equal(aliveMen(q).length, 2); run(g, SQUAD.reinforceTime * 3); assert.equal(aliveMen(q).length, full); assert.ok(!q.refill);
  assert.ok(!g.reinforce(q), 'nobody is missing'); for (const m of q.men.slice(1)) g.kill(m); assert.ok(g.reinforce(q)); g.order(q, 'move', hq.x + 60, hq.z); run(g, 15); const n = aliveMen(q).length; assert.ok(!q.refill && n < full); run(g, 10); assert.equal(aliveMen(q).length, n);
  assert.ok(!g.reinforce(q), 'not away from HQ'); g.order(q, 'retreat'); assert.ok(g.reinforce(q), 'but it can be asked for on the way back'); run(g, 60); assert.equal(aliveMen(q).length, full);
  for (const m of q.men.slice(1)) g.kill(m); g.teams[0].mp = 0; const inc = g.income; g.income = () => 0; g.reinforce(q); run(g, 10); assert.equal(aliveMen(q).length, 1, 'no manpower, no men'); g.income = inc;
});
test('a red and a green ping stand side by side', () => {
  const g = quiet(), p = g.players.get(2)!; p.c.wpn = 'binoc'; g.spot(p, p.ent!.x + 10, 0, 'red'); g.spot(p, p.ent!.x + 20, 0, 'green'); g.spot(p, p.ent!.x + 30, 0, 'green'); const s = viewFor(g, g.players.get(1)!, true).head.slow!.cmd!.spots;
  assert.deepEqual(s.map(x => x.c).sort(), ['green', 'red']); g.teams[0].pings = { red: { x: 1, z: 2, until: 99 }, green: { x: 3, z: 4, until: 99 } }; assert.equal(viewFor(g, p, true).head.slow!.pings.length, 2);
});

/** a match whose commander has the aircraft and the manpower for a strike */
const armed = (players?: NewPlayer[]) => { const g = quiet(players); for (const t of g.teams) { t.strikeCd = 0; t.mp = 1000; } return g; };
const CALL = /Not confirmed/, R = FIRE.radius;
test('an airstrike is refused where no officer has confirmed a target, and costs nothing', () => {
  const g = armed(), foe = g.spawnSquad(1, 'rifle', 0, 0), ours = g.spawnSquad(0, 'rifle', -12, 0); for (const q of [foe, ours]) for (const m of q.men) { m.rel = 1e9; m.maxhp = m.hp = 1e6; } run(g, FIRE.aiSpot + 2); assert.ok(g.vis[0].has(foe.men[0]));
  const mp = g.teams[0].mp; assert.match(g.airstrike(0, 0, 0, 0)!, /officer must mark/); assert.equal(g.teams[0].mp, mp); assert.equal(g.teams[0].strikeCd, 0); assert.equal(g.strikes.length, 0, 'squads do not confirm while somebody plays an officer');
  g.teams[0].pings.red = { x: 0, z: 0, until: 1e9 }; assert.match(g.airstrike(0, 0, 0, 0)!, CALL, 'nor does the commander himself');
});
test('smoke is thrown like a grenade, hurts nobody, and lets the commander strike near it until it burns out', () => {
  const g = armed(), p = g.players.get(2)!; warp(p, -40, 0); press(g, p, BTN.SLOT3); press(g, p, 0, 0.5, Math.PI / 2, 0.1); const at = throwAim(p.c, g.world), foe = g.spawnSquad(1, 'rifle', at.x, at.z); for (const m of foe.men) m.rel = 1e9; g.events = [];
  press(g, p, BTN.TRIG, 0, Math.PI / 2, 0.1); assert.equal(p.c.ammo.smoke, WEAP.smoke.mag - 1); assert.ok(g.events.some(e => e.e === 'shell' && e.w === 'smoke')); assert.match(g.airstrike(0, at.x, at.z, 0)!, CALL, 'still in the air');
  const hp = foe.men.reduce((a, m) => a + m.hp, 0); press(g, p, 0, at.T + 0.2, Math.PI / 2, 0.1); assert.equal(foe.men.reduce((a, m) => a + m.hp, 0), hp); assert.equal(g.smokes.length, 1); const s = g.smokes[0]; assert.ok(Math.hypot(s.x - at.x, s.z - at.z) < 0.5);
  assert.ok(g.confirmedAt(0, s.x + R - 1, s.z)); assert.ok(!g.confirmedAt(0, s.x + R + 1, s.z)); assert.ok(!g.confirmedAt(1, s.x, s.z), 'only for the side that threw it'); assert.match(g.airstrike(0, s.x, s.z + R + 1, 0)!, CALL); assert.equal(g.airstrike(0, s.x, s.z + R - 1, 0), null);
  g.strikes = []; g.teams[0].strikeCd = 0; g.teams[0].mp = 1000; run(g, SMOKE.last - 2); assert.ok(g.confirmedAt(0, s.x, s.z)); run(g, 3); assert.equal(g.smokes.length, 0); assert.match(g.airstrike(0, s.x, s.z, 0)!, CALL, 'burnt out');
});
test('everyone sees smoke, but only its commander is told where fire may fall', () => {
  const g = quiet([CMD, OFF, { ...CMD, id: 4, team: 1 }, { ...OFF, id: 5, team: 1 }]); g.dropSmoke(0, 5, 6); const slow = (id: number) => viewFor(g, g.players.get(id)!, true).head.slow!;
  for (const id of [1, 2, 4, 5]) assert.deepEqual(slow(id).smokes.map(s => [s.x, s.z, s.team, s.left]), [[5, 6, 0, SMOKE.last]]); assert.deepEqual(slow(1).cmd!.fire, [{ x: 5, z: 6, by: 'smoke', left: SMOKE.last }]); assert.deepEqual(slow(4).cmd!.fire, []); assert.equal(slow(5).cmd, null);
});
test('smoke canisters run out and come back one at a time, whatever squad he has been in', () => {
  const g = quiet(), p = g.players.get(2)!; press(g, p, BTN.SLOT3); press(g, p, 0, 0.5); for (let i = 0; i < 4; i++) { press(g, p, BTN.TRIG); press(g, p, 0, 1); } assert.equal(p.c.ammo.smoke, 0); assert.equal(g.smokes.length + g.shells.length, WEAP.smoke.mag);
  const q = g.spawnSquad(0, 'rifle', p.c.x + 2, p.c.z); g.step(DT); g.joinSquad(p); assert.equal(p.ent!.sq, q); g.leaveSquad(p); assert.equal(p.c.ammo.smoke, 0); press(g, p, 0, SMOKE.again - 2); assert.equal(p.c.ammo.smoke, 1);
});
test('an officer ping of either color confirms a target until it fades', () => {
  for (const c of ['red', 'green'] as const) {
    const g = armed(), p = g.players.get(2)!, x = p.ent!.x + 60; p.c.wpn = 'binoc'; g.spot(p, x, 0, c); assert.match(g.airstrike(0, x + R + 1, 0, 0)!, CALL); assert.equal(g.airstrike(0, x + R - 1, 0, 0), null);
    g.strikes = []; g.teams[0].strikeCd = 0; g.teams[0].mp = 1000; run(g, PING_TIME - 1); assert.ok(g.confirmedAt(0, x, 0)); run(g, 1.5); assert.match(g.airstrike(0, x, 0, 0)!, CALL);
  }
});
test('without a human officer, squads confirm the enemies they have watched for long enough', () => {
  const g = armed([CMD]), foe = g.spawnSquad(1, 'rifle', 0, 0), ours = g.spawnSquad(0, 'rifle', -12, 0); for (const q of [foe, ours]) for (const m of q.men) { m.rel = 1e9; m.maxhp = m.hp = 1e6; }
  run(g, FIRE.aiSpot - 0.5); assert.match(g.airstrike(0, foe.px, foe.pz, 0)!, /squads must watch/); run(g, 1); const [t] = viewFor(g, g.players.get(1)!, true).head.slow!.cmd!.fire; assert.ok(t.by === 'squad' && t.left === -1 && Math.hypot(t.x - foe.px, t.z - foe.pz) < 1, JSON.stringify(t)); assert.equal(g.airstrike(0, foe.px, foe.pz, 0), null);
  for (const m of ours.men) g.kill(m); run(g, 0.5); assert.ok(!g.confirmedAt(0, foe.px, foe.pz), 'nobody watches them any more'); g.reveal[0] = true; run(g, FIRE.aiSpot + 1); assert.ok(g.vis[0].has(foe.men[0]) && !g.confirmedAt(0, foe.px, foe.pz), 'the fog cheat confirms nothing');
});
test('the computer commander strikes only confirmed targets', () => {
  // twenty riflemen in a heap, in plain sight of one squad
  const heap = (players: NewPlayer[]) => { const g = armed(players); for (let i = 0; i < 4; i++) g.spawnSquad(1, 'rifle', 0, 0); g.spawnSquad(0, 'rifle', -14, 0); for (const s of g.soldiers) { s.rel = 1e9; s.hp = s.maxhp = 1e6; } g.teams[0].ai = true; g.freezeAI = false; g.teams[1].ai = false; g.teams[0].queue = []; g.income = () => 0; return g; };
  const until = (g: Game, s: number) => { while (g.t < s && !g.strikes.length) { g.teams[0].mp = 1000; g.teams[0].aiT = Math.min(g.teams[0].aiT, 0.3); g.step(DT); g.events = []; } return g.strikes.length; };
  const a = heap([]); assert.equal(until(a, FIRE.aiSpot - 0.5), 0, 'too soon'); assert.equal(until(a, FIRE.aiSpot + 4), 1); assert.ok(a.confirmedAt(0, a.strikes[0].x, a.strikes[0].z));
  const b = heap([OFF]); assert.equal(until(b, 12), 0, 'its officer has not marked anything'); b.dropSmoke(0, 0, 0); assert.equal(until(b, 16), 1);
});
