// Nobody may look for a way at every step: towards a place that cannot be reached, each search goes over the whole map, and one unit doing that stops the server.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BERTAS_LOG } from '../shared/bertas-log.ts';
import type { SquadType } from '../shared/defs.ts';
import type { MapDef } from '../shared/map.ts';
import { World } from '../shared/world.ts';
import { Game } from '../sim/game.ts';
import { ASIDE, SMALL } from './small-map.ts';

const DT = 1 / 30;
/** four tall walls around (0, 0), `r` metres from it, with no way in, and nothing else */
const box = (r: number): MapDef => ({ ...SMALL, points: ASIDE, grass: [], hedges: [], buildings: [[0, -r, 2 * r + 2, 2, 6], [0, r, 2 * r + 2, 2, 6], [-r, 0, 2, 2 * r + 2, 6], [r, 0, 2, 2 * r + 2, 6]] });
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

/** how many cells the last search looked at */
const visited = (w: World) => { assert.ok(w['stampN'], 'it did search'); return w['shut'].reduce((n, s) => n + +(s === w['stampN']), 0); };
/** searches, and says where the way ends and how many cells that took */
const go = (w: World, sx: number, sz: number, x: number, z: number, r: number) => { const path = w.findPath(sx, sz, x, z, r), end = path.at(-1)!; return { path, end, off: Math.hypot(end.x - x, end.z - z), cells: visited(w) }; };
for (const r of [0.35, 1.3, 1.6]) {
  test(`size ${r}: a search into a sealed pocket costs no more than one to a place beside it, and ends as near`, () => {
    const w = new World(box(8)), beside = go(w, -60, 20, -12, 0, r), into = go(w, -60, 20, 0, 0, r); assert.ok(beside.off < 0.1);
    assert.ok(into.cells <= beside.cells * 2 + 50, `${into.cells} cells, ${beside.cells} to a place beside it`); assert.ok(into.off < 9 + r + 2.2, `${into.off} m off`);
    const out = go(w, 0, 0, 60, 20, r); assert.ok(out.cells <= 64, 'out of the pocket'); assert.ok(Math.abs(out.end.x) < 8 && Math.abs(out.end.z) < 8, 'nobody walks through the wall');
  });
  test(`size ${r}: a target inside the wall, nearer to the pocket than to the open, is approached from the open`, () => {
    const w = new World(box(8)), { end, cells } = go(w, -60, 20, -7.2, 0, r); assert.ok(end.x < -9 && Math.hypot(end.x + 7.2, end.z) < 1.8 + r + 2.2, JSON.stringify(end)); assert.ok(cells < 1500, `${cells} cells`);
  });
  test(`size ${r}: once a wall of the pocket has fallen, the way leads in`, () => {
    const m = box(8), w = new World({ ...m, buildings: m.buildings.map((b, i) => (i === 2 ? [...b.slice(0, 4), 1.15] : b)) }); assert.ok(go(w, -60, 20, 0, 0, r).off > 8);
    assert.ok(w.blast(-8, 0, 12, { bullet: 0, explosion: 9999, piercing: 0 }).length); assert.ok(go(w, -60, 20, 0, 0, r).off < 0.1);
  });
}
test("a jeep's search for a sniper team in the woods of Berta's Log does not go over the whole map", () => {
  const w = new World(BERTAS_LOG), { end, off, cells } = go(w, 100, 60, 195, 91, 1.3), near = go(w, 100, 60, end.x, end.z, 1.3); assert.ok(near.off < 0.1); assert.ok(off < 24.2, `${off} m off`); assert.ok(cells <= near.cells * 2 + 50, `${cells} cells, ${near.cells} to where it ends`);
});
test('a gap too narrow for the grid, but not for a man, is still walked through', () => {
  const m = box(8), w = new World({ ...m, roads: [], grass: [[-20, 0, 6, 6]], /* there might be a quicker way than straight on */ buildings: [...m.buildings.filter((_, i) => i !== 2), [-8, -5.35, 2, 9, 10], [-8, 5.35, 2, 9, 10] /* so high that no crates stand by them, in the gap */] }), { path, cells } = go(w, -30, 0, 0, 0, 0.35); assert.deepEqual(path, [{ x: 0, z: 0 }]); assert.ok(cells < 100, `${cells} cells`);
});
