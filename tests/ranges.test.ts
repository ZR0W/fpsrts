// docs/unit-ranges: the picture and the tables must show the numbers that are in the config now.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { DOCS, md, odd, place, PNG, RUN, stale, stampOf, svg, units } from '../scripts/ranges.ts';
import { SQUAD_KEYS, TYPES, WEAP } from '../shared/defs.ts';
import { applyTuning } from '../shared/tuning.ts';

afterEach(() => applyTuning({}));
test('the range picture and table in docs/ match the config', () => {
  assert.deepEqual(stale(), [], `these files in docs/ are out of date. Run: ${RUN}`);
  assert.ok(readFileSync(join(DOCS, PNG)).includes(stampOf(svg())), `docs/${PNG} was drawn from an older picture. Run: ${RUN} (it needs Google Chrome)`);
});
test('the range report reads the config afresh', () => {
  const was = [svg(), md()]; assert.ok(!was[0].includes('opens fire 41.5 m')); applyTuning({ 'weapons.rifle.range': 41.5, 'sight.man': 52, 'weapons.rifle.fallFrom': 44, 'weapons.mortar.min': 17 });
  const s = svg(), t = md(); for (const w of ['opens fire 41.5 m', 'sees 52 m', 'less damage from 44 m', 'not within 17 m']) assert.ok(s.includes(w), w); assert.match(t, /\| Riflemen \| Rifle \| 41\.5 m \|  \| 52 m \| 44 m \|/); assert.equal(stale().length, 2);
  applyTuning({}); assert.deepEqual([svg(), md()], was);
});
test('every unit is in the picture and the table, and an oddity goes once its number is put right', () => {
  const s = svg(), t = md(); for (const name of ['Officer', 'Lookout tower', ...SQUAD_KEYS.map(k => TYPES[k].name)]) { assert.ok(s.includes(`>${name}<`), name); assert.ok(t.includes(`| ${name} |`), name); } assert.equal(units().length, SQUAD_KEYS.length + 2);
  const has = (re: RegExp) => odd().some(o => re.test(o)); assert.ok(!has(/one step/) && has(/never reach that line/) && has(/further than they see/)); applyTuning({ 'weapons.sniper.fallFrom': 45 }); assert.ok(!has(/never reach that line/));
  applyTuning(Object.fromEntries(Object.entries(WEAP).filter(([, w]) => w.fallMin !== undefined).flatMap(([k, w]) => [[`weapons.${k}.fallFrom`, w.range + 5], [`weapons.${k}.fallTo`, w.range + 5]]))); assert.ok(has(/one step/) && has(/never reach that line/)); applyTuning({ 'sight.man': 60, 'sight.sniper': 80 }); assert.ok(!has(/further than they see/));
});
test('labels in the picture keep clear of each other', () => {
  const at = place([20, 28.6, 32, 45, 45, 48].map(r => ({ r, k: 'fire', say: 'opens fire at this' }))).map(l => l.at).sort((a, b) => a - b); for (let i = 1; i < at.length; i++) assert.ok(at[i] - at[i - 1] >= 3.4, at.join(' '));
});
