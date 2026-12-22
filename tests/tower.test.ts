// A lookout tower ought to be worth about two sniper teams standing on the ground in the same place.
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { sightOf, TOWER, TYPES, type SquadType } from '../shared/defs.ts';
import type { MapDef } from '../shared/map.ts';
import { generate, goodSeed } from '../shared/mapgen.ts';
import { applyTuning } from '../shared/tuning.ts';
import { World } from '../shared/world.ts';
import { Game } from '../sim/game.ts';
import { SMALL } from './small-map.ts';

afterEach(() => applyTuning({}));
const match = (M: MapDef, seed: number) => { const g = new Game(new World(M), { seed, difficulty: 'normal', tickets: 1e9, sandbox: false }, []); g.freezeAI = true; g.soldiers = g.soldiers.filter(s => s.sq?.fixed?.kind === 'tower'); g.squads = g.squads.filter(q => q.fixed?.kind === 'tower'); return g; };
/** The Allies attack one tower, or two sniper teams where it stood, in one wave after another until its men are dead. Returns the manpower that cost them */
function attack(M: MapDef, tower: boolean, wave: SquadType[], seed: number) {
  const g = match(M, seed), W = g.world, all = W.pieces.filter(p => p.kind === 'tower'), p = all[seed % all.length]; let crew = g.pieces[p.i].sqs, foes: typeof crew = [], loss = 0;
  if (!tower) { W.wear(p.ob!, { bullet: 0, explosion: 1e9, piercing: 0 }); g.soldiers = []; g.squads = []; crew = [-3, 3].map(d => g.spawnSquad(1, 'sniper', p.x, p.z + d)); } else { g.squads = [...crew]; g.soldiers = crew.flatMap(q => q.men); }
  const from = { x: p.x - 8, z: p.z }, h = M.hq[0]; let left = 95; for (const q of W.findPath(from.x, from.z, h.x + 14, h.z)) { const l = Math.hypot(q.x - from.x, q.z - from.z), k = Math.min(1, left / (l || 1)); from.x += (q.x - from.x) * k; from.z += (q.z - from.z) * k; if ((left -= l) <= 0) break; }
  const damage = g.damage.bind(g); g.damage = (t, ...a) => { const was = t.hp; damage(t, ...a); if (t.team === 0 && t.sq) { const T = TYPES[t.sq.type]; loss += (was - Math.max(0, t.hp)) / t.maxhp * T.cost / T.men; } };
  while (g.t < 240 && crew.some(q => q.alive)) {
    if (!foes.some(q => q.alive)) foes = wave.map((k, i) => g.spawnSquad(0, k, from.x, from.z + (i - (wave.length - 1) / 2) * 7)); for (const q of foes) if (q.alive && q.order.k === 'idle') g.order(q, 'amove', p.x - 4, p.z);
    g.step(1 / 30); g.events = [];
  }
  return loss;
}
test('on generated maps a tower costs its attackers about as much as two sniper teams on the ground', () => {
  const maps = Array.from({ length: 12 }, (_, i) => generate(goodSeed((i + 1) * 7))), waves: SquadType[][] = [['rifle', 'rifle'], ['rifle', 'rifle', 'rifle'], ['sniper', 'sniper'], ['mortar', 'rifle'], ['rifle', 'rifle', 'sniper', 'mortar']], say: string[] = []; let sum = 0;
  for (const w of waves) { let up = 0, down = 0; for (let i = 0; i < 36; i++) { up += attack(maps[i % 12], true, w, i * 37 + 5); down += attack(maps[i % 12], false, w, i * 37 + 5); } sum += Math.log(up / down); say.push(`${w.join('+')} ${(up / down).toFixed(2)}`); }
  const k = Math.exp(sum / waves.length); assert.ok(k > 0.65 && k < 1.5, `a tower is worth ${k.toFixed(2)} times two sniper teams (${say.join(', ')}): change TOWER.aim in shared/config/setpieces.ts`);
});
const field = () => match({ ...SMALL, buildings: [], grass: [], hedges: [], setpieces: [{ kind: 'tower', x: 20, z: 0 }] }, 3);
test('the sandbags at a tower\'s foot are no cover for the men on its platform, but still are for men beside it', () => {
  const g = field(), men = g.pieces[0].sqs.flatMap(q => q.men); assert.ok(men.length); for (const m of men) assert.equal(g.cover(m.x, m.z, 1), null); assert.equal(g.cover(20 - 3, 0, 0), 'wall');
});
test('men on a tower hit TOWER.aim times as often as on the ground, whatever the host sets it to', () => {
  const share = (aim: number, up = true) => { // one shot after another at a man who cannot die
    applyTuning({ 'tower.aim': aim, 'weapons.sniper.acc': 0.8, 'weapons.sniper.accFar': 1 }); const g = field(), s = up ? g.pieces[0].sqs[0].men.find(m => m.w === 'sniper')! : g.spawnSquad(1, 'sniper', 20, 30).men[0], t = g.spawnSquad(0, 'rifle', -10, 0).men[0]; t.hp = t.maxhp = 1e9; let hits = 0;
    for (let i = 0; i < 3000; i++) { t.sq!.supp = 0; const was = t.hp; (g as unknown as { aiFire(a: object, b: object): void }).aiFire(s, t); if (t.hp < was) hits++; } return hits / 3000;
  };
  assert.ok(Math.abs(share(0.5) - 0.4) < 0.04); assert.ok(Math.abs(share(1) - 0.8) < 0.04); assert.ok(Math.abs(share(0.5, false) - 0.8) < 0.04, 'on the ground it changes nothing');
});
test('a side sees what the men on its tower can see: over a wall, and as far as a sniper does anywhere', () => {
  const g = match({ ...SMALL, buildings: [[10, 0, 2, 30, 5]], grass: [], hedges: [], setpieces: [{ kind: 'tower', x: 20, z: 0 }] }, 3), at = (d: number) => { const m = g.spawnSquad(0, 'rifle', 20 - d, 0).men[0]; m.x = 20 - d; m.z = 0; g.computeVis(); return g.vis[1].has(m); };
  assert.ok(at(sightOf('sniper') - 5)); assert.ok(!at(sightOf('sniper') + 5)); assert.ok(TOWER.height > 5); applyTuning({ 'tower.height': 3 }); assert.ok(!at(sightOf('sniper') - 5), 'a tower lower than the wall sees nothing behind it');
});
