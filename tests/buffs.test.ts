// What an officer's lead does to the squad's own numbers: put on when he takes it over, off however he loses it.
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { BTN } from '../shared/control.ts';
import { HQ_GUN, LEAD, PLAYER, SQUAD_KEYS, TYPES, type SquadType, type Team } from '../shared/defs.ts';
import { buffNote } from '../shared/lead.ts';
import type { MapDef } from '../shared/map.ts';
import { decodeSnapshot, encodeSnapshot } from '../shared/protocol.ts';
import { applyTuning, FIELDS } from '../shared/tuning.ts';
import { World } from '../shared/world.ts';
import { Game, type NewPlayer, type Player, type Soldier, type Squad } from '../sim/game.ts';
import { viewFor } from '../sim/view.ts';
import { ASIDE, SMALL } from './small-map.ts';

afterEach(() => applyTuning({}));
const DT = 1 / 30, OPEN: MapDef = { ...SMALL, points: ASIDE, buildings: [], grass: [], hedges: [] };
const PLAYERS: NewPlayer[] = ([[1, 0, 'officer'], [2, 0, 'officer'], [3, 0, 'commander'], [5, 1, 'officer']] as const).map(([id, team, role]) => ({ id, name: `P${id}`, team, role, color: id }));
const put = (p: Player, x: number, z: number) => { Object.assign(p.ent!, { x, z }); Object.assign(p.c, { x, z }); p.eye = { x, z }; };
const field = (sandbox = false) => {
  const g = new Game(new World(OPEN), { seed: 3, difficulty: 'normal', tickets: 500, sandbox }, PLAYERS); g.freezeAI = true; for (const s of [...g.soldiers]) if (s.sq) g.kill(s); g.step(DT); g.events = [];
  const p = (id: number) => g.players.get(id)!; put(p(1), 0, 0); put(p(2), -60, 40); put(p(5), 60, 50); return { g, me: p(1), mate: p(2), foe: p(5) };
};
let seq = 1; const press = (g: Game, p: Player, b: number, secs = 0, y = 0) => { const n = Math.max(1, Math.round(secs * 60)); for (let i = 0; i < n; i += 2) { for (let k = 0; k < Math.min(2, n - i); k++) p.cmds.push({ s: seq++, b, y, p: 0 }); g.step(DT); } };
const squad = (g: Game, type: SquadType, x = 0, z = 0, team: Team = 0) => { const q = g.spawnSquad(team, type, x, z); q.men.forEach((m, i) => Object.assign(m, { x: x + 1 + i, z, tgt: null, rel: 1e9 })); return q; };
const join = (g: Game, p: Player, q: Squad) => { put(p, q.men[0].x - 1, q.men[0].z); g.joinSquad(p); assert.equal(p.ent!.sq, q); };
const BASE = { hit: 1, taken: 1, pace: 1 }, LED = { hit: LEAD.hit, taken: LEAD.taken, pace: LEAD.pace }, near = (a: number, b: number, by: number, why = '') => assert.ok(Math.abs(a - b) < by, `${why} ${a}, not ${b}`);
const me = (g: Game, p: Player) => decodeSnapshot(encodeSnapshot(viewFor(g, p, true)).buffer).head.me!;

test('every squad on foot has the buff while an officer leads it; vehicles never', () => {
  for (const type of SQUAD_KEYS) {
    const { g, me: p } = field(), q = squad(g, type), other = squad(g, 'rifle', 30, 0); assert.deepEqual(q.mods, BASE); join(g, p, q); assert.deepEqual(q.mods, TYPES[type].vehicle ? BASE : LED, type); assert.deepEqual(other.mods, BASE, 'nobody else'); g.leaveSquad(p); assert.deepEqual(q.mods, BASE, type);
  }
});
test('every way of losing the lead takes it off, and the next officer keeps it on', () => {
  const ways: [string, (g: Game, p: Player) => void][] = [['leaves', (g, p) => g.leaveSquad(p)], ['dies', (g, p) => g.kill(p.ent!)], ['drops out', (g, p) => g.setConnected(p, false)], ['is gone for good', (g, p) => g.removePlayer(p.id)]];
  for (const [how, go] of ways) for (const second of [false, true]) {
    const { g, me: p, mate } = field(), q = squad(g, 'hmg'); join(g, p, q); if (second) join(g, mate, q); go(g, p); assert.equal(q.leader, second ? mate : null); assert.deepEqual(q.mods, second ? LED : BASE, `${how}, ${second}`);
    if (how === 'drops out') { g.setConnected(p, true); assert.deepEqual(q.mods, second ? LED : BASE); } if (second) { go(g, mate); assert.deepEqual(q.mods, BASE, `then the other one ${how}`); }
  }
  const { g } = field(true), c = g.players.get(3)!; g.toggleView(c); const hq = g.world.map.hq[0], q = squad(g, 'rifle', hq.x, hq.z); join(g, c, q); assert.deepEqual(q.mods, LED); g.toggleView(c); assert.ok(c.commanding); assert.deepEqual(q.mods, BASE, 'takes command');
});
test('the numbers start from the unit’s own, and count at once when the host changes them', () => {
  const { g, me: p } = field(), q = squad(g, 'rifle'); join(g, p, q); applyTuning({ 'units.rifle.hit': 0.8, 'units.rifle.taken': 2, 'lead.hit': 0.5, 'lead.taken': 0.5, 'lead.pace': 2 }); g.retuned(); near(q.mods.hit, 0.4, 1e-9); assert.equal(q.mods.taken, 1); assert.equal(q.mods.pace, 2); assert.equal(me(g, p).sq!.pace, 2, 'and the page is told');
  g.leaveSquad(p); assert.deepEqual(q.mods, { hit: 0.8, taken: 2, pace: 1 }); assert.deepEqual(squad(g, 'rifle').mods, { hit: 0.8, taken: 2, pace: 1 }, 'a new one too'); for (const k of ['hit', 'taken', 'pace']) assert.ok(FIELDS.has(`lead.${k}`));
});
test('the computer hits a led squad less often: his men, and him on top of what a player gets', () => {
  applyTuning({ 'combat.vary': 0 });
  const rate = (led: boolean, at: 'man' | 'officer') => { const { g, me: p } = field(), q = squad(g, 'rifle'), gun = squad(g, 'rifle', 15, 0, 1).men[0]; if (led) join(g, p, q); const t = at === 'man' ? q.men[1] : p.ent!, N = 8000; let n = 0; for (let i = 0; i < N; i++) { t.hp = t.maxhp; gun.ammo = 5; (g as unknown as { aiFire(a: Soldier, b: Soldier): void }).aiFire(gun, t); if (t.hp < t.maxhp) n++; } return n / N; };
  const man = rate(false, 'man'); near(rate(true, 'man') / man, LEAD.hit, 0.05, 'his men'); near(rate(true, 'officer') / man, LEAD.hit * PLAYER.hit, 0.05, 'himself'); near(rate(false, 'officer') / man, PLAYER.hit, 0.05, 'an officer on his own has no buff');
});
test('the HQ guns count as the computer', () => {
  const rate = (led: boolean) => { const { g, me: p } = field(), hq = g.world.map.hq[1], x = hq.x - Math.sign(hq.x) * (hq.r + 1), q = squad(g, 'rifle', x, hq.z); if (led) join(g, p, q); let n = 0, all = 0; for (let i = 0; i < 9000; i++) { for (const m of q.men) { m.hp = m.maxhp; m.x = x; m.z = hq.z; m.goal = m.way = null; } q.cx = x; q.cz = hq.z; if (led) put(p, x, hq.z); g.events = []; g.step(DT); for (const e of g.events) if (e.e === 'shot' && e.src === 0) { all++; if (e.hit) n++; } } assert.ok(all > 300, `${all}`); return n / all; };
  near(rate(true), HQ_GUN.acc * LEAD.hit, 0.06); near(rate(false), HQ_GUN.acc, 0.06);
});
test('the damage number counts for bullets and blasts alike, from anybody, for all in the squad', () => {
  applyTuning({ 'lead.taken': 0.5 });
  const loss = (led: boolean) => { const { g, me: p, foe } = field(), q = squad(g, 'rifle'); if (led) join(g, p, q); const out: number[] = []; for (const t of [q.men[1], p.ent!]) for (const by of [30, { bullet: 0, explosion: 60, piercing: 0 }, { bullet: 0, explosion: 0, piercing: 20 }]) for (const src of [null, foe.ent!]) { t.hp = t.maxhp; t.moving = false; g.damage(t, by, src, { x: 20, z: 0 }); out.push(t.maxhp - t.hp); } return out; };
  const alone = loss(false), led = loss(true); assert.ok(alone.every(d => d > 0)); alone.forEach((d, i) => near(led[i], d / 2, 1e-9));
  const { g, me: p } = field(), q = squad(g, 'jeep'); join(g, p, q); const j = q.men[0]; g.damage(j, { bullet: 0, explosion: 0, piercing: 100 }, null); near(j.maxhp - j.hp, 100, 1e-9, 'not in a vehicle');
});
test('he and his men move faster, the other officer too', () => {
  const walk = (pace: number, who: 'lead' | 'second' | 'alone' | 'jeep') => { applyTuning({ 'lead.pace': pace }); const { g, me: p, mate } = field(), q = squad(g, who === 'jeep' ? 'jeep' : 'rifle'); if (who !== 'alone') join(g, p, q); if (who === 'second') join(g, mate, q); const w = who === 'second' ? mate : p; put(w, -30, 0); press(g, w, who === 'jeep' ? BTN.FWD | BTN.DRIVE : BTN.FWD, 3, Math.PI / 2); return w.ent!.x + 30; };
  for (const [who, k] of [['lead', 1.15], ['second', 1.15], ['alone', 1], ['jeep', 1]] as const) near(walk(1.15, who) / walk(1, who), k, 0.01, who);
  const men = (pace: number) => { applyTuning({ 'lead.pace': pace }); const { g, me: p } = field(), q = squad(g, 'rifle', -40, 0); join(g, p, q); put(p, 40, 0); const was = q.men.filter(m => !m.officer).map(m => m.x); for (let i = 0; i < 90; i++) g.step(DT); return q.men.filter(m => !m.officer).reduce((a, m, i) => a + m.x - was[i], 0); }; near(men(1.15) / men(1), 1.15, 0.02);
});
test('he is told in a few words, from the numbers in force', () => {
  assert.equal(buffNote(), 'hit 25% less often, 15% faster'); applyTuning({ 'lead.taken': 0.9, 'lead.pace': 1 }); assert.equal(buffNote(), 'hit 25% less often, 10% less damage'); applyTuning({}); const { g, me: p } = field(), q = squad(g, 'mortar'); g.events = []; put(p, q.men[0].x - 1, 0); g.joinSquad(p); assert.ok(g.events.some(e => e.e === 'msg' && e.player === 1 && e.text.endsWith('all of you: hit 25% less often, 15% faster')));
});
