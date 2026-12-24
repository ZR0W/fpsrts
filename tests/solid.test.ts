// Trees, rocks, poles and barbed wire: what stops at them, what goes round them, and that everybody has the same ones.
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { BERTAS_LOG } from '../shared/bertas-log.ts';
import { BTN, newCtl, stepControl, throwAim, type Ctl } from '../shared/control.ts';
import { kitOf, PLAYER, TYPES, WIRE, type SquadType } from '../shared/defs.ts';
import { CROSSROADS, type MapDef } from '../shared/map.ts';
import { generate, goodSeed } from '../shared/mapgen.ts';
import { rockFits, scatterRocks } from '../shared/rocks.ts';
import { applyTuning } from '../shared/tuning.ts';
import { World } from '../shared/world.ts';
import { aliveMen, Game, type NewPlayer } from '../sim/game.ts';
import { viewFor } from '../sim/view.ts';
import { ASIDE, SMALL } from './small-map.ts';

afterEach(() => applyTuning({}));
const DT = 1 / 30, BARE: MapDef = { ...SMALL, points: ASIDE, buildings: [], grass: [], hedges: [], roads: [], wire: [], fires: [], craters: [], towers: [] };
/** a wood in the middle; a tall rock to the south and a low one further on */
const M: MapDef = { ...BARE, woods: [[0, 0, 14]], rocks: [[0, 40, 2, 3], [-30, 40, 2, 1.1]] }, W = new World(M), trees = W.posts.all.filter(p => p.kind === 'tree'), [tall, low] = W.posts.all.filter(p => p.kind === 'rock');
/** a tree with some room to its west */
const tree = trees.find(t => trees.every(q => q === t || Math.abs(q.z - t.z) > 1.5 || q.x > t.x || q.x < t.x - 6))!;
const OFF: NewPlayer = { id: 1, name: 'Off', team: 0, role: 'officer', color: 1 };
const game = (w: World, players: NewPlayer[] = []) => { const g = new Game(w, { seed: 7, difficulty: 'normal', tickets: 300, sandbox: false }, players); g.freezeAI = true; for (const s of [...g.soldiers]) if (s.sq) g.kill(s); g.step(DT); g.events = []; return g; };
const go = (g: Game, s: number) => { for (let i = 0; i < s * 30; i++) { g.step(DT); g.events = []; } };
const drive = (c: Ctl, w: World, b: number, n: number) => { for (let i = 0; i < n; i++) stepControl(c, { s: 1, b, y: c.drive ? 0 : c.yaw, p: 0 }, w, { supp: false, kit: kitOf(null, c.wpn) }); };

test('a player walks into a trunk and a rock and stops, and slides past if he is a little to one side', () => {
  for (const p of [tree, tall, low]) {
    const c = newCtl(p.x - p.r - 2, p.z, Math.PI / 2); let near = 9; for (let i = 0; i < 240; i++) { drive(c, W, BTN.FWD, 1); near = Math.min(near, Math.hypot(c.x - p.x, c.z - p.z)); } assert.ok(near > p.r + 0.349, `${p.kind}: ${near}`); assert.ok(c.x < p.x, `${p.kind}: dead ahead it stops him, at ${c.x - p.x}`);
    const d = newCtl(p.x - p.r - 2, p.z + p.r * 0.7, Math.PI / 2); drive(d, W, BTN.FWD, p === tree ? 90 : 240); assert.ok(d.x > p.x, `${p.kind}: he gets round`);
  }
});
test('two copies of the map move a player alike, to the last digit', () => {
  const run = (w: World) => { const c = newCtl(-20, 1, Math.PI / 2); for (let i = 0; i < 900; i++) { c.yaw = Math.PI / 2 + Math.sin(i / 40); drive(c, w, BTN.FWD | (i % 300 < 150 ? BTN.SPRINT : 0), 1); } return [c.x, c.z]; }; assert.deepEqual(run(W), run(new World(structuredClone(M))));
});
test('jeeps and tanks stop at a rock and at a telephone pole; a wood stays closed to them', () => {
  const w = new World({ ...M, poles: true }), pole = w.posts.all.find(p => p.kind === 'pole' && Math.abs(p.x) > 20)!; assert.ok(pole);
  for (const p of [tall, low, pole]) for (const [wpn, r] of [['jeepmg', 1.3], ['cannon', 1.6]] as const) { const c = newCtl(p.x - 8, p.z, Math.PI / 2, wpn); c.drive = true; for (let i = 0; i < 400; i++) { drive(c, w, BTN.DRIVE | BTN.FWD, 1); assert.ok(Math.hypot(c.x - p.x, c.z - p.z) > p.r + r - 0.001); } assert.ok(c.x < p.x, `${wpn} at the ${p.kind}`); }
  const e = { x: tree.x, z: tree.z }; for (let i = 0; i < 60; i++) W.pushOut(e, 1.6); assert.ok(!W.inWood(e.x, e.z));
});
test('trunks, rocks and poles stop bullets, rockets and grenades', () => {
  for (const p of [tree, tall, low]) { const o = { x: p.x - p.r - 1.5, y: 0.5, z: p.z }, h = W.rayHit(o, { x: 1, y: 0, z: 0 }); assert.equal(h.post, p); assert.ok(Math.abs(h.t - 1.5) < 0.01, `${p.kind}: ${h.t}`); }
  assert.ok(W.rayWorld({ x: low.x - 5, y: 1.5, z: low.z }, { x: 1, y: 0, z: 0 }) > 9, 'over a low rock'); assert.ok(W.rayWorld({ x: tall.x, y: 9, z: tall.z }, { x: 0, y: -1, z: 0 }) > 5);
  { const c = newCtl(tall.x - 6, tall.z, Math.PI / 2, 'grenade'), a = throwAim(c, W); assert.ok(a.x < tall.x, 'a grenade bounces off a tall rock'); }
  const g = game(W, [OFF]), foe = g.spawnSquad(1, 'rifle', tall.x + 6, tall.z), me = g.players.get(1)!; for (const m of foe.men) Object.assign(m, { x: tall.x + 5, z: tall.z, rel: 1e9, hp: 1e6, maxhp: 1e6 });
  const shoot = (z: number) => { for (const m of foe.men) { m.hp = 1e6; m.x = tall.x + 5; m.z = z; } Object.assign(me.ent!, { x: tall.x - 6, z }); Object.assign(me.c, { x: tall.x - 6, z, yaw: Math.PI / 2, cd: 0, pitch: -0.03 }); g.step(DT); const n = me.lastSeq; for (let k = 1; k < 20; k++) { me.cmds.push({ s: n + k, b: BTN.TRIG | BTN.FIRE | BTN.ADS, y: Math.PI / 2, p: -0.03 }); if (k % 2) g.step(DT); } return foe.men.reduce((a, m) => a + 1e6 - m.hp, 0); };
  assert.equal(shoot(tall.z), 0, 'a player shoots the rock'); assert.ok(shoot(tall.z - 8) > 0, 'and hits beside it');
  const flown = (z: number) => { const h = game(W), b = h.spawnSquad(0, 'bazooka', tall.x - 14, z), t = h.spawnSquad(1, 'tank', tall.x + 5, z); h.projectiles.push({ id: 1, p: { x: tall.x - 14, y: 1.2, z }, d: { x: 1, y: 0, z: 0 }, left: 60, team: 0, src: b.men[0], w: 'bazooka' }); for (const m of b.men) m.rel = 1e9; Object.assign(t.men[0], { x: tall.x + 5, z, rel: 1e9 }); const was = t.men[0].hp; go(h, 1); return was - t.men[0].hp; };
  assert.equal(flown(tall.z), 0, 'a rocket ends at the rock'); assert.ok(flown(tall.z - 8) > 0);
});
test('trunks and tall rocks block sight and the fog; low rocks only for those who duck, and they are cover', () => {
  const past = (p: { x: number; z: number; r: number }, ha?: number, hb?: number) => W.sight(p.x - p.r - 3, p.z, p.x + p.r + 3, p.z, ha, hb); const lone = new World({ ...BARE, rocks: M.rocks });
  assert.equal(past(tree), Infinity); assert.equal(past(tall), Infinity); assert.equal(past(low), 0); assert.equal(past(tall, 1.6, 9), 0, 'a tower sees over it');
  assert.equal(W.lowWall(low.x - 4, low.z, low.x + 4, low.z, 0.9, 0.9), true); assert.equal(W.lowWall(low.x - 4, low.z - 5, low.x + 4, low.z - 5, 0.9, 0.9), false);
  assert.ok(Math.abs(lone.reach(tall.x - 10, tall.z, 1, 0, 45) - 8) < 0.01); assert.ok(lone.reach(low.x - 10, low.z, 1, 0, 45) > 20); assert.ok(lone.reach(low.x - 10, low.z, 1, 0, 45, 1) < 8.1);
  assert.equal(W.terrainCover(low.x + low.r + 1, low.z), 'wall'); assert.equal(W.terrainCover(tall.x + tall.r + 1, tall.z), null); assert.equal(W.terrainCover(tree.x + 0.7, tree.z), 'wood');
  const g = game(lone), a = g.spawnSquad(0, 'rifle', tall.x - 6, tall.z), b = g.spawnSquad(1, 'rifle', tall.x + 6, tall.z); for (const m of a.men) Object.assign(m, { x: tall.x - 6, z: tall.z }); for (const m of b.men) Object.assign(m, { x: tall.x + 6, z: tall.z }); g.computeVis(); assert.equal(g.vis[0].size, 0, 'two squads with a rock between them');
});
test('an officer still sees a man of whom only the middle is behind a trunk', () => {
  const g = game(W, [OFF]), me = g.players.get(1)!, q = g.spawnSquad(1, 'rifle', 0, 0), m = q.men[0]; for (const o of q.men.slice(1)) g.kill(o); Object.assign(me.ent!, { x: tree.x - 7, z: tree.z }); me.eye = { x: tree.x - 7, z: tree.z }; Object.assign(m, { x: tree.x + 0.8, z: tree.z });
  assert.ok(viewFor(g, me, true).ents.some(e => e.id === m.id));
});
test('barbed wire: a quarter of the pace for men, bad for a jeep, next to nothing for a tank, and in the stat editor', () => {
  const w = new World({ ...BARE, wire: [[0, -20, 0, 20]] }), at = (b: Parameters<World['climb']>[4]) => w.climb(0, 0, 1, 0, b); assert.deepEqual([at(false), at(true), at('tracks')], [WIRE.men, WIRE.wheels, WIRE.tracks]); assert.equal(w.climb(4, 0, 1, 0), 1); assert.ok(WIRE.men <= 0.3 && WIRE.wheels < 0.5 && WIRE.tracks > 0.7);
  const secs = (z: number) => { const c = newCtl(-3, z, Math.PI / 2); let n = 0; while (c.x < 3) { drive(c, w, BTN.FWD, 1); n++; } return n / 60; }; assert.ok(secs(0) > secs(30) + 1.2, `${secs(0)} s against ${secs(30)}`); assert.ok(Math.abs(secs(30) - 6 / PLAYER.speed) < 0.05);
  applyTuning({ 'wire.men': 0.5 }); assert.equal(at(false), 0.5);
});
test('squads go round wire when that is quicker, straight through when it is not, and tanks do not care', () => {
  const w = new World({ ...BARE, wire: [[0, -10, 0, 10], [40, -60, 40, 60]] }), length = (p: { x: number; z: number }[], x: number, z: number) => p.reduce((a, q) => { const l = Math.hypot(q.x - x, q.z - z); x = q.x; z = q.z; return a + l; }, 0);
  const wired = (from: number[], to: number[], r?: number, tracks = false) => { let [x, z] = from, n = 0; for (const p of w.findPath(from[0], from[1], to[0], to[1], r, tracks)) { const l = Math.hypot(p.x - x, p.z - z); for (let s = 0; s < l; s += 0.25) if (w.floorAt(x + (p.x - x) * s / l, z + (p.z - z) * s / l) === 'wire') n++; x = p.x; z = p.z; } return n; };
  assert.equal(wired([-20, 7], [20, 7]), 0, 'round the end'); assert.ok(length(w.findPath(-20, 7, 20, 7), -20, 7) < 46); assert.ok(wired([30, 0], [50, 0]) > 0, 'a long belt is crossed'); assert.equal(wired([-20, 9], [20, 9], 1.3), 0, 'a jeep'); assert.ok(wired([-20, 9], [20, 9], 1.6, true) > 0, 'a tank');
});
test('squads walk round rocks and through woods without getting stuck, whatever way they come', () => {
  for (const type of ['rifle', 'hmg', 'jeep', 'tank'] as SquadType[]) for (let k = 0; k < 8; k++) {
    const a = k / 8 * Math.PI * 2 + 0.05, car = !!TYPES[type].vehicle, [cx, cz] = car ? [tall.x, tall.z] : [0, 0], R = car ? 14 : 24, g = game(W), q = g.spawnSquad(0, type, cx + Math.sin(a) * R, cz + Math.cos(a) * R), to = { x: cx - Math.sin(a) * R, z: cz - Math.cos(a) * R };
    g.order(q, k % 2 ? 'move' : 'amove', to.x, to.z); go(g, 2 * R / TYPES[type].speed * 2.1 + 3); for (const m of q.men) { assert.ok(Math.hypot(m.x - to.x, m.z - to.z) < 8, `${type} from side ${k}: a man is ${Math.hypot(m.x - to.x, m.z - to.z).toFixed(1)} m off`); assert.ok(!m.moving, `${type}: still trying to get somewhere`); assert.equal(W.posts.at(m.x, m.z, 0.3), null); }
  }
});
test('a squad ordered to stop inside a wood settles, and retreats out of it', () => {
  for (const t of trees.slice(0, 12)) { const g = game(W), q = g.spawnSquad(0, 'rifle', t.x - 20, t.z); g.order(q, 'move', t.x, t.z); go(g, 16); assert.ok(q.men.every(m => !m.moving), 'they stand still'); g.order(q, 'retreat'); go(g, 26); assert.ok(aliveMen(q).every(m => m.x < -60), 'and get home'); }
});
test('men led by a player keep up with him through the trees', () => {
  const g = game(W, [OFF]), me = g.players.get(1)!, q = g.spawnSquad(0, 'rifle', -22, 0); Object.assign(me.ent!, { x: -22, z: 0 }); Object.assign(me.c, { x: -22, z: 0 }); g.joinSquad(me); assert.equal(q.leader, me);
  for (let i = 0; i < 30 * 22; i++) { for (let k = 0; k < 2; k++) me.cmds.push({ s: me.lastSeq + k + 1, b: me.c.x < 26 ? BTN.FWD : 0, y: Math.PI / 2 + Math.sin(i / 25) * 0.3, p: 0 }); g.step(DT); g.events = []; } assert.ok(me.c.x > 20, `${me.c.x}`); go(g, 5); for (const m of q.men) assert.ok(Math.hypot(m.x - me.c.x, m.z - me.c.z) < 16, `${m.x}, ${m.z}`);
});

test('the same map gives the same trees, apart from each other and from everything else', () => {
  for (const map of [BERTAS_LOG, generate(5)]) {
    const w = new World(structuredClone(map)), again = new World(structuredClone(map)); assert.deepEqual(w.posts.all, again.posts.all); const t = w.posts.all.filter(p => p.kind === 'tree'), rest = w.posts.all.filter(p => p.kind !== 'tree'); assert.ok(t.length > 500, `${t.length} trees`);
    const by = new Map<number, typeof t>(); for (const p of t) { const k = Math.floor(p.x / 4) + Math.floor(p.z / 4) * 1000; by.set(k, [...by.get(k) ?? [], p]); }
    for (const p of t) { assert.ok(w.inWood(p.x, p.z)); for (const i of [-1, 0, 1]) for (const j of [-1, 0, 1]) for (const q of by.get(Math.floor(p.x / 4) + i + (Math.floor(p.z / 4) + j) * 1000) ?? []) assert.ok(q === p || Math.hypot(q.x - p.x, q.z - p.z) >= 1.89); for (const q of rest) assert.ok(Math.hypot(q.x - p.x, q.z - p.z) > q.r + p.r + 0.7); }
  }
});
test('rocks lie on hills, clear of roads, points, houses, water and crossings, on every map', () => {
  for (const [map, name] of [[CROSSROADS, 'Crossroads'], [BERTAS_LOG, "Berta's Log"], ...[1, 2, 3, 5, 8, 13].map(s => [generate(s), `seed ${s}`])] as [MapDef, string][]) { assert.ok(map.rocks!.length > 40, name); for (const [x, z, r, h] of map.rocks!) { assert.ok(rockFits(map, x, z, r), `${name}: ${x}, ${z}`); assert.ok(r >= 0.5 && r <= 3 && h >= 0.6 && h <= 3.5 && (h <= 1.2 || h >= 1.8), `${name}: size ${r}, ${h}`); } }
  assert.deepEqual(scatterRocks(generate(5), 5), generate(5).rocks); assert.notDeepEqual(scatterRocks(generate(5), 6), generate(5).rocks); assert.deepEqual(scatterRocks(BARE, 1), [], 'no hills, no rocks');
});
test('rocks fit maps of any size, with several rivers and few points', () => {
  const big: MapDef = { ...BARE, w: 640, h: 500, hq: [{ x: -290, z: 0, r: 18 }, { x: 290, z: 0, r: 18 }], points: [{ x: 0, z: 0, name: 'A', vp: true }], hills: [[-120, -100, 90, 80, 14], [150, 120, 80, 90, 12], [40, -180, 60, 40, 9]], rivers: [{ half: 7, line: [[-60, -250], [-50, 250]] }, { half: 5, line: [[90, -250], [80, 250]] }], bridges: [], fords: [], woods: [[-200, 100, 25]] };
  const rocks = big.rocks = scatterRocks(big, 9); assert.ok(rocks.length > 30); assert.ok(rocks.every(([x, z, r]) => rockFits(big, x, z, r))); const w = new World(big); assert.ok(w.posts.all.some(p => p.kind === 'tree'));
});
test('Crossroads is the same from both ends', () => {
  const key = (x: number, z: number, r: number, k: string) => `${k} ${(x + 0).toFixed(2)} ${(z + 0).toFixed(2)} ${r}`.replace(/-0\.00/g, '0.00'), all = new World(CROSSROADS).posts.all.filter(p => !(p.kind === 'flag' && Math.abs(p.x) === 168)), set = new Set(all.map(p => key(p.x, p.z, p.r, p.kind))); for (const p of all) assert.ok(set.has(key(-p.x, -p.z, p.r, p.kind)), `${p.kind} at ${p.x}, ${p.z}`);
  const wire = CROSSROADS.wire.map(v => v.join()); for (const v of CROSSROADS.wire) assert.ok(wire.includes(v.map(n => -n || 0).join()));
});
test('belts of wire leave the roads open', () => { for (const map of [CROSSROADS, BERTAS_LOG, generate(4)]) { const w = new World(map); for (const line of map.roads) for (let i = 1; i < line.length; i++) for (let u = 0; u <= 1; u += 0.01) assert.notEqual(w.floorAt(line[i - 1][0] + (line[i][0] - line[i - 1][0]) * u, line[i - 1][1] + (line[i][1] - line[i - 1][1]) * u), 'wire', map.name); } });
test('AI against AI: nobody gets stuck, and matches end', () => {
  for (const map of [BERTAS_LOG, generate(goodSeed(9))]) { const g = new Game(new World(map), { seed: 11, difficulty: 'normal', tickets: 150, sandbox: false }, []), was = new Map<number, number[]>(); let stuck = 0, moved = 0;
    while (g.over === null && g.t < 1800) { g.step(DT); g.events = []; if (Math.round(g.t * 30) % 150) continue; for (const s of g.soldiers) { const p = was.get(s.id); if (s.alive && s.moving && p?.[2] && !s.sq?.supp) { moved++; if (Math.hypot(p[0] - s.x, p[1] - s.z) < 0.5) stuck++; } was.set(s.id, [s.x, s.z, +s.moving]); } }
    assert.notEqual(g.over, null); assert.ok(moved > 200 && stuck < moved * 0.01, `${stuck} of ${moved}`); }
});
