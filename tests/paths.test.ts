// Nobody may look for a way at every step: towards a place that cannot be reached, each search goes over the whole map, and one unit doing that stops the server.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { SquadType } from '../shared/defs.ts';
import type { MapDef } from '../shared/map.ts';
import { World } from '../shared/world.ts';
import { Game } from '../sim/game.ts';
import { SMALL } from './small-map.ts';

const DT = 1 / 30;
/** four tall walls around (0, 0), `r` metres from it, with no way in, and nothing else */
const box = (r: number): MapDef => ({ ...SMALL, grass: [], hedges: [], buildings: [[0, -r, 2 * r + 2, 2, 6], [0, r, 2 * r + 2, 2, 6], [-r, 0, 2, 2 * r + 2, 6], [r, 0, 2, 2 * r + 2, 6]] });
const field = (r = 8) => {
  const g = new Game(new World(box(r)), { seed: 3, difficulty: 'normal', tickets: 500, sandbox: false }, [{ id: 1, name: 'P1', team: 0, role: 'commander', color: 1 }, { id: 2, name: 'P2', team: 1, role: 'commander', color: 2 }, { id: 3, name: 'P3', team: 0, role: 'officer', color: 3 }]);
  g.freezeAI = true; for (const s of [...g.soldiers]) if (s.sq) g.kill(s); g.step(DT); return g;
};
/** how many times anybody looks for a way in that many seconds */
const searches = (g: Game, secs: number, each = () => {}) => {
  const w = g.world, own = w.findPath; let n = 0; w.findPath = (...a) => { n++; return own.apply(w, a); };
  for (let i = 0; i < Math.round(secs * 30); i++) { each(); g.step(DT); g.events = []; } w.findPath = own; return n;
};

for (const type of ['jeep', 'tank', 'rifle'] as SquadType[]) test(`${type}: attacking somebody out of reach and out of sight does not search at every step`, () => {
  const g = field(), q = g.spawnSquad(0, type, -30, 0), foe = g.spawnSquad(1, 'sniper', 0, 0); for (const m of foe.men) Object.assign(m, { x: 0, z: 0 });
  g.order(q, 'attack', 0, 0, foe); searches(g, 20); assert.equal(q.order.k, 'attack'); assert.ok(q.cx > -20, 'it went as near as it could');
  const n = searches(g, 15); assert.ok(n > 0, 'it still looks now and then, in case a wall has fallen'); assert.ok(n <= 60, `${n} searches in 15 s`);
});
for (const type of ['jeep', 'rifle'] as SquadType[]) test(`${type}: a place in the squad that cannot be reached does not make a man search at every step`, () => {
  const g = field(), q = g.spawnSquad(0, type, -30, 0), inside = () => { q.cx = 0; q.cz = 0; }; searches(g, 20, inside);
  const n = searches(g, 10, inside), most = q.men.length * 10 / 0.4 * 1.1; assert.ok(n > 0); assert.ok(n <= most, `${n} searches in 10 s, at most ${most} expected`);
});
test('men who cannot get to their leader do not search at every step', () => {
  const g = field(18), me = g.players.get(3)!, q = g.spawnSquad(0, 'rifle', -40, 0), put = (x: number, z: number) => { Object.assign(me.ent!, { x, z }); Object.assign(me.c, { x, z }); me.eye = { x, z }; };
  put(q.men[0].x - 1, q.men[0].z); g.joinSquad(me); assert.equal(me.ent!.sq, q); const inside = () => put(0, 0); searches(g, 20, inside);
  const n = searches(g, 10, inside), most = (q.men.length - 1) * 10 / 0.5 * 1.1; assert.ok(n > 0); assert.ok(n <= most, `${n} searches in 10 s, at most ${most} expected`);
});
test('a squad still follows a target that moves away', () => {
  const g = field(), q = g.spawnSquad(0, 'jeep', -70, 40), foe = g.spawnSquad(1, 'sniper', -10, 50); g.order(q, 'attack', 0, 0, foe); g.order(foe, 'move', 70, 50);
  for (const s of [...q.men, ...foe.men]) s.hp = s.maxhp = 1e7; searches(g, 40); assert.ok(Math.hypot(q.cx - foe.px, q.cz - foe.pz) < 60, `${Math.hypot(q.cx - foe.px, q.cz - foe.pz)} m behind`);
});
