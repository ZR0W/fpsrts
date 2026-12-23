// npm run ranges     draws docs/unit-ranges.svg and .png and writes docs/unit-ranges.md from the numbers in shared/config.
// Run it after changing a range, a sight or a falloff there: tests/ranges.test.ts compares the files with what this would write now.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { crc32 } from 'node:zlib';
import { eyeHeight, newCtl } from '../shared/control.ts';
import { GRENADE, OFFICER, PINNED, sightOf, SQUAD_KEYS, STUCK, TOWER, TYPES, WEAP, type SquadDef, type WeaponKey } from '../shared/defs.ts';
import { DECK } from '../shared/world.ts';

export const DOCS = join(import.meta.dirname, '../docs'), SVG = 'unit-ranges.svg', PNG = 'unit-ranges.png', MD = 'unit-ranges.md', RUN = 'npm run ranges';
const n1 = (v: number) => String(Math.round(v * 10) / 10), m = (v: number) => `${n1(v)} m`, pc = (v: number) => `${Math.round(v * 100)}%`;
/** how far an officer can throw on level ground, from the height of his eyes and at the best angle */
export const throwRange = () => { const { speed: v, fall: g } = GRENADE; return v / g * Math.sqrt(v * v + 2 * g * eyeHeight(newCtl(0, 0, 0))); };

interface Unit { name: string; w: WeaponKey; /** what the rest of the team carries */ escorts: WeaponKey[]; men: number; kind: 'men' | 'car' | 'tank' | 'tower' }
const escortsOf = (T: SquadDef) => (T.heavy ? [T.weapon, T.second] : []).filter(w => w !== undefined);
export function units(): Unit[] {
  const out: Unit[] = [{ name: 'Officer', w: 'revolver', escorts: [], men: 1, kind: 'men' }];
  for (const k of SQUAD_KEYS) { const T = TYPES[k]; out.push({ name: T.name, w: T.heavy ?? T.weapon, escorts: escortsOf(T), men: T.men, kind: k === 'tank' ? 'tank' : T.vehicle ? 'car' : 'men' }); }
  out.push({ name: 'Lookout tower', w: TYPES.sniper.heavy!, escorts: escortsOf(TYPES.sniper), men: TOWER.teams * TYPES.sniper.men, kind: 'tower' }); return out;
}
/** a weapon's name in the middle of a sentence */
const low = (w: WeaponKey) => WEAP[w].name.toLowerCase().replace(/\bs?mg\b/, s => s.toUpperCase());
const steps = (w: WeaponKey) => WEAP[w].fallFrom === WEAP[w].fallTo;

// ---------- the picture ----------
/** pixels to a metre, metres of width for each unit, metres shown behind it */
const S = 4, LANE = 40, BACK = 20, LEFT = 56, HEAD = 128;
/** the first three slots of a palette checked for color blindness; each also has its own kind of line */
const LINE = {
  fire: 'stroke="#257de0" stroke-width="2.5"', second: 'stroke="#257de0" stroke-width="1.2"', min: 'stroke="#191919" stroke-width="1.5" stroke-dasharray="1 3" stroke-linecap="round"',
  sight: 'stroke="#f47230" stroke-width="2.5" stroke-dasharray="9 5"', fall: 'stroke="#00b894" stroke-width="2.5" stroke-dasharray="2 4"',
};
type Mark = { r: number; k: keyof typeof LINE; say: string };
function marks(u: Unit): Mark[] {
  const w = WEAP[u.w], out: Mark[] = [{ r: w.range, k: 'fire', say: `opens fire ${m(w.range)}` }, { r: sightOf(u.w), k: 'sight', say: `sees ${m(sightOf(u.w))}` }];
  if (w.min) out.push({ r: w.min, k: 'min', say: `not within ${m(w.min)}` });
  for (const w of u.escorts) out.push({ r: WEAP[w].range, k: 'second', say: `${low(w)} ${m(WEAP[w].range)}` });
  if (u.name === 'Officer') out.push({ r: throwRange(), k: 'second', say: `throws ${m(throwRange())}` });
  if (w.fallMin !== undefined) { if (!steps(u.w)) out.push({ r: w.fallFrom!, k: 'fall', say: `less damage from ${m(w.fallFrom!)}` }); out.push({ r: w.fallTo!, k: 'fall', say: `${pc(w.fallMin)} damage from ${m(w.fallTo!)}` }); }
  return out;
}
/** Where each label goes: just above or below its own line at the middle of the lane, clear of every other label and line. In metres from the unit */
export function place(all: Mark[]) {
  const H = 14 / S, taken: number[] = [], out: { mark: Mark; at: number }[] = [];
  for (const mark of [...all].sort((a, b) => b.r - a.r)) {
    const half = Math.min(mark.r, mark.say.length * 0.8), sag = mark.r - Math.sqrt(mark.r ** 2 - half ** 2); // how far its line has curved down at the ends of the label
    const cost = (at: number) => { let c = at > mark.r ? at - mark.r : mark.r - sag - at; for (const t of taken) if (Math.abs(t - at) < H) c += 1000; for (const o of all) if (o !== mark && Math.abs(o.r - at) < H * 0.6) c += 30; if (at < 5) c += 1000; return c; };
    let best = mark.r + H * 0.75; for (let k = 0; k < 40; k++) for (const s of [1, -1]) { const at = mark.r + s * (H * 0.75 + k * 0.5) - (s < 0 ? sag : 0); if (cost(at) < cost(best)) best = at; }
    taken.push(best); out.push({ mark, at: best });
  }
  return out;
}
const text = (x: number, y: number, s: string, more = '') => `<text x="${n1(x)}" y="${n1(y)}" ${more}>${s.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</text>`;
function figure(u: Unit, x: number, y: number) {
  const box = (w: number, h: number, dy = 0, fill = '#191919') => `<rect x="${n1(x - w / 2 * S)}" y="${n1(y - h / 2 * S + dy * S)}" width="${n1(w * S)}" height="${n1(h * S)}" rx="2" fill="${fill}"/>`, man = (dx: number, dy: number) => `<circle cx="${n1(x + dx * S)}" cy="${n1(y + dy * S)}" r="3" fill="#191919" stroke="#fff" stroke-width="1"/>`;
  if (u.kind === 'tank') return box(3.2, 6) + box(0.5, 5, -3.5); if (u.kind === 'car') return box(2, 4) + box(0.4, 2, -2);
  if (u.kind === 'tower') return `<rect x="${n1(x - DECK * S)}" y="${n1(y - DECK * S)}" width="${n1(DECK * 2 * S)}" height="${n1(DECK * 2 * S)}" fill="#fff" stroke="#191919" stroke-width="1.5"/>` + Array.from({ length: Math.min(u.men, 9) }, (_, i) => man((i % 2 ? 1 : -1) * 1.1, (Math.floor(i / 2) - (Math.ceil(Math.min(u.men, 9) / 2) - 1) / 2) * 2.2)).join('');
  return Array.from({ length: u.men }, (_, i) => man((i - (u.men - 1) / 2) * 2.3, i % 2 && u.men > 3 ? 1.6 : 0)).join('');
}
export function svg() {
  const all = units().map(u => ({ u, list: marks(u) })), top = Math.ceil((Math.max(...all.flatMap(a => a.list.map(q => q.r))) + 8) / 5) * 5, W = LEFT + all.length * LANE * S + 16, y0 = HEAD + top * S, bottom = y0 + BACK * S, H = bottom + 62, o: string[] = [];
  o.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="Liberation Sans, Arial, Helvetica, sans-serif" font-size="12" fill="#191919">`, '<title>How far every unit shoots and sees, from above and to one scale</title>', `<rect width="${W}" height="${H}" fill="#fff"/>`);
  o.push(text(LEFT, 32, 'How far every unit shoots and sees', 'font-size="20" font-weight="bold"'), text(LEFT, 52, 'Seen from above, all to one scale, every unit facing up the page. Each unit has its own strip, which cuts its circles off at the sides.', 'fill="#666"'));
  const key: [keyof typeof LINE, string, number][] = [['fire', 'opens fire (computer)', 200], ['sight', 'sees enemies for its side', 222], ['fall', 'bullets do less damage beyond', 252], ['second', 'escorts’ guns, officer’s throw', 246], ['min', 'too close to hit', 150]]; let x = LEFT;
  for (const [k, s, w] of key) { o.push(`<line x1="${x}" x2="${x + 36}" y1="80" y2="80" fill="none" ${LINE[k]}/>`, text(x + 44, 84, s)); x += w; }
  for (let d = 0; d <= top; d += 25) o.push(`<line x1="${LEFT}" x2="${W - 16}" y1="${y0 - d * S}" y2="${y0 - d * S}" stroke="#e7e7e7"/>`, text(LEFT - 8, y0 - d * S + 4, d ? `${d} m` : '0', 'text-anchor="end" fill="#666"'));
  all.forEach(({ u, list }, i) => {
    const l = LEFT + i * LANE * S, c = l + LANE * S / 2;
    o.push(`<clipPath id="c${i}"><rect x="${l + 3}" y="${HEAD - 8}" width="${LANE * S - 6}" height="${bottom - HEAD + 8}"/></clipPath>`, `<g clip-path="url(#c${i})" fill="none">`, `<circle cx="${c}" cy="${y0}" r="${n1(WEAP[u.w].range * S)}" fill="#257de0" fill-opacity="0.07"/>`);
    if (WEAP[u.w].min) o.push(`<circle cx="${c}" cy="${y0}" r="${n1(WEAP[u.w].min! * S)}" fill="#fff"/>`);
    for (const q of list) o.push(`<circle cx="${c}" cy="${y0}" r="${n1(q.r * S)}" ${LINE[q.k]}/>`);
    o.push('</g>', figure(u, c, y0));
    for (const { mark, at } of place(list)) o.push(text(c, y0 - at * S + 4, mark.say, 'text-anchor="middle" stroke="#fff" stroke-width="4" stroke-linejoin="round" paint-order="stroke"'));
    if (i) o.push(`<line x1="${l}" x2="${l}" y1="${HEAD - 8}" y2="${bottom + 40}" stroke="#c2c2c2"/>`);
    const team = u.kind === 'tower' ? `${TOWER.teams} sniper teams, ${n1(TOWER.height)} m up` : u.escorts.length ? `1 ${low(u.w)}, ${u.men - 1} escort${u.men > 2 ? 's' : ''}` : u.men > 1 ? `${u.men} rifles` : WEAP[u.w].name;
    o.push(text(c, bottom + 20, u.name, 'text-anchor="middle" font-size="14" font-weight="bold"'), text(c, bottom + 38, team, 'text-anchor="middle" fill="#666"'));
  });
  const sx = W - 16 - 25 * S; o.push(`<path d="M${sx} 44v8h${25 * S}v-8" fill="none" stroke="#191919" stroke-width="1.5"/>`, text(sx + 12.5 * S, 40, '25 m', 'text-anchor="middle"'), '</svg>'); return o.join('\n') + '\n';
}

// ---------- the text ----------
/** what is strange about the numbers, worked out from them: a line goes when its number is put right. How the rules use them is in sim/game.ts: findTarget, spots, computeVis, updateMortar and updateSquad */
export function odd(): string[] {
  const out: string[] = [], teams = SQUAD_KEYS.map(k => ({ T: TYPES[k], w: TYPES[k].heavy ?? TYPES[k].weapon })), guns = [...new Set<WeaponKey>(['revolver', ...teams.map(t => t.w), ...teams.flatMap(t => escortsOf(t.T))])], list = (a: string[]) => a.join(', ');
  const bullets = guns.filter(w => WEAP[w].fallMin !== undefined), step = bullets.filter(steps), never = bullets.filter(w => WEAP[w].fallFrom! >= WEAP[w].range);
  if (step.length) out.push(`**Bullet damage drops in one step, not gradually.** Full damage up to a line, and past it at once ${list([...new Set(step.map(w => pc(WEAP[w].fallMin!)))])}: ${list(step.map(w => `${low(w)} at ${m(WEAP[w].fallFrom!)}`))}. The config has the same distance for \`fallFrom\` and \`fallTo\`.`);
  if (never.length) out.push(`**The computer’s men never reach that line.** They open fire only within range, and the line is further out (${list(never.map(w => `${low(w)} ${n1(WEAP[w].fallFrom! / WEAP[w].range)}×`))} the range). So falloff only counts for players, whose bullets fly up to 150 m whatever the weapon’s range.`);
  const blind = teams.filter(({ w }) => w !== 'mortar' && WEAP[w].range > sightOf(w));
  if (blind.length) out.push(`**Some shoot further than they see.** ${list(blind.map(({ T, w }) => `${T.name}: ${m(WEAP[w].range)} against ${m(sightOf(w))}`))}. A man looks for targets as far as his weapon reaches, while his sight only decides what his side knows. So they shoot at enemies that their own commander can’t see on the map, unless somebody else is closer.`);
  const M = WEAP.mortar, eye = sightOf('mortar'); if (M.range > eye) out.push(`**A mortar team can’t use its range alone.** It reaches ${m(M.range)}, but only shells what its side can see, and its own men see ${m(eye)}. Beyond that somebody else has to look: a sniper sees ${m(sightOf('sniper'))}.`);
  if (M.range > 55) out.push(`**A mortar team ordered to attack walks closer than it needs to.** It goes on to ${m(55 * 0.8)} before it stops, and it can’t fire while it walks, though it reaches ${m(M.range)}. At that distance its own men can see the target, but it stops there even if somebody else is already watching. The game works with a fixed 55 m here (\`updateSquad\` in \`sim/game.ts\`) instead of the range in the config.`);
  const near = WEAP.hmg.range / Math.sqrt(3); out.push(`**A heavy MG lets go of pinned men beyond ${m(near)}.** To move on to those still coming, a crew multiplies the square of the distance to a pinned squad by three, and compares that with the square of its range (${m(WEAP.hmg.range)}). A pinned squad further than ${m(near)} then counts as out of range altogether, even if it is the only target, unless the crew was ordered to attack it. The squad gets up again once its suppression has sunk from at most ${n1(STUCK.most)} to ${n1(STUCK.at)}, ${n1((STUCK.most - STUCK.at) / PINNED.fade)} s later. Changing this would make heavy MGs much stronger, so it is left as it is.`);
  const lone = teams.filter(({ T, w }) => T.heavy && w !== 'mortar' && WEAP[w].range * 0.8 > Math.max(...escortsOf(T).map(e => WEAP[e].range))); if (lone.length) out.push(`**Escorts that stay silent.** A squad ordered to attack stops at 80% of its main weapon’s range: ${list(lone.map(({ T, w }) => `${T.name} at ${m(WEAP[w].range * 0.8)}`))}. The other men’s guns reach less far (${list([...new Set(lone.flatMap(({ T }) => escortsOf(T)))].map(e => `${low(e)} ${m(WEAP[e].range)}`))}), so they take little or no part.`);
  const gap = WEAP.cannon.range - WEAP.bazooka.range; if (gap > 0) out.push(`**A tank fires first at a bazooka team.** It opens fire at ${m(WEAP.cannon.range)}, the bazooka at ${m(WEAP.bazooka.range)}: the team has to cross ${m(gap)} under fire, or wait round a corner.`);
  if (WEAP.jeepmg.range < WEAP.rifle.range) out.push(`**Riflemen outrange a jeep.** Its gun opens fire at ${m(WEAP.jeepmg.range)}, their rifles at ${m(WEAP.rifle.range)}.`);
  const far = throwRange(); out.push(`**The grenade’s \`range\` in the config (${m(WEAP.grenade.range)}) does nothing.** How far one flies follows from the throwing speed and gravity in \`GRENADE\`: at most ${m(far)} on level ground${far < WEAP.grenade.range ? ', which is less' : ''}. Smoke canisters fly the same way.`);
  return out;
}
export function md() {
  const row = (name: string, who: string, w: WeaponKey) => { const d = WEAP[w]; return `| ${name} | ${who} | ${m(d.range)} | ${d.min ? m(d.min) : ''} | ${m(sightOf(w))} | ${d.fallMin === undefined ? '' : m(d.fallFrom!)} | ${d.fallMin === undefined ? '' : `${pc(d.fallMin)} from ${m(d.fallTo!)}`} | ${d.radius && d.dmg.explosion ? `${m(d.radius)}, ${pc(d.edge ?? 0)} at the edge` : ''} |`; }, rows: string[] = [];
  for (const u of units()) { rows.push(row(u.name, WEAP[u.w].name, u.w)); for (const w of u.escorts) rows.push(row('', `${WEAP[w].name} (escort)`, w)); }
  const G = WEAP.grenade; rows.splice(1, 0, `|  | ${G.name}, thrown | ${m(throwRange())} |  | ${m(sightOf('grenade'))} |  |  | ${m(G.radius!)}, ${pc(G.edge ?? 0)} at the edge |`);
  return `# How far every unit shoots and sees

This page is written by \`${RUN}\` from the numbers in \`shared/config\`. Don’t edit it: change the config and run that again.

![Every unit from above, to one scale, with circles for the distance at which it opens fire, how far it sees, and where its bullets lose damage](${SVG})

The same picture as a [PNG](${PNG}).

| Unit | Weapon | Opens fire at | Not closer than | Sees | Full damage up to | Damage left | Blast |
|---|---|---|---|---|---|---|---|
${rows.join('\n')}

- **Opens fire at** is for the computer’s men. A player can shoot at any distance; bullets fly up to 150 m. The officer’s number counts only while no player is moving him.
- **Sees** is how far a man uncovers the map for his commander. Hills, walls and tall grass shorten it. A player on the ground sees whatever isn’t hidden, up to 210 m.
- An officer has ${n1(OFFICER.hp)} health; his grenades do ${n1(G.dmg.explosion)} damage in the middle of the blast.
- The men on a **lookout tower** have the ranges of any sniper team. Standing ${n1(TOWER.height)} m up they also see and shoot over walls, and the computer’s shots from up there hit ${n1(TOWER.aim)} times as often.

## Odd things in these numbers

None of these has been changed. They are here to decide about.

${odd().map(s => `- ${s}`).join('\n')}
`;
}

// ---------- the files ----------
/** says in the PNG which SVG it was made from, so the test can tell an old one */
export const stampOf = (s: string) => createHash('sha256').update(s).digest('hex');
function stamped(png: Buffer, s: string) {
  const body = Buffer.from(`tEXtsource\0${stampOf(s)}`, 'latin1'), len = Buffer.alloc(4), crc = Buffer.alloc(4); len.writeUInt32BE(body.length - 4); crc.writeUInt32BE(crc32(body)); const at = png.length - 12; /* before IEND */ return Buffer.concat([png.subarray(0, at), len, body, crc, png.subarray(at)]);
}
/** what has to be in docs/, and whether it is */
export const stale = () => [[SVG, svg()], [MD, md()]].filter(([f, s]) => { try { return readFileSync(join(DOCS, f), 'utf8').replace(/\r\n/g, '\n') !== s; } catch { return true; } }).map(([f]) => f);
async function draw(s: string) {
  const { chromium } = await import('playwright-core'), [, w, h] = /width="(\d+)" height="(\d+)"/.exec(s)!, b = await chromium.launch({ channel: 'chrome' });
  try { const p = await b.newPage({ viewport: { width: +w, height: +h }, deviceScaleFactor: 2 }); await p.setContent(`<body style="margin:0">${s}`); return stamped(await p.screenshot(), s); } finally { await b.close(); }
}
if (process.argv[1] === import.meta.filename) {
  const s = svg(); writeFileSync(join(DOCS, SVG), s); writeFileSync(join(DOCS, MD), md()); console.log(`Wrote docs/${SVG} and docs/${MD}`);
  try { writeFileSync(join(DOCS, PNG), await draw(s)); console.log(`Wrote docs/${PNG}`); } catch (e) { console.error(`docs/${PNG} was not made: it needs Google Chrome.\n${(e as Error).message}`); process.exitCode = 1; }
}
