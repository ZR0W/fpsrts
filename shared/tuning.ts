// Which balance values the host can change while playing (a cheat), what each one means, and its limits. The values
// themselves are in config/. Every number there must be listed here or skipped on purpose: starting the game checks it.
import { clamp, DAMAGE_KINDS, type DamageKind } from './defs.ts';
import { COMBAT, COVER, CROUCH, ECONOMY, FIRE, GRENADE, GROUND, HMG, HQ_GUN, LEAD, MORTAR, PINNED, PRONE, RECEIVED, REPAIR, SATCHEL, SIGHT, SLOPE, SMOKE, SQUAD, STRIKE, STUCK, SUPPLY, VIEW, WADE, WALLS, WIRE } from './config/rules.ts';
import { BRIDGE, DUMP, MORTAR_PIT, TOWER } from './config/setpieces.ts';
import { OFFICER, PLAYER, TYPES } from './config/units.ts';
import { WEAP } from './config/weapons.ts';

export type StatValue = number | boolean;
/** the values that differ from the config files, by path: { 'weapons.rifle.dmg.bullet': 55 } */
export type Tuning = Record<string, StatValue>;
export interface Field { path: string; label: string; def: StatValue; lo: number; hi: number; whole: boolean }

/** name, lowest, highest, and whether it has to be a whole number */
type Spec = [label: string, lo: number, hi: number, whole?: true];
const share = (label: string, hi = 5): Spec => [label, 0, hi];
/** the three kinds of damage, each with a label of its own */
const kinds = (at: string, spec: (name: string) => Spec) => Object.fromEntries((Object.keys(DAMAGE_KINDS) as DamageKind[]).map(k => [`${at}.${k}`, spec(DAMAGE_KINDS[k])]));
const TAKES = kinds('takes', n => share(`${n} damage taken (×)`)), HURTS = kinds('dmg', n => [`${n} damage`, 0, 5000]);
const UNIT: Record<string, Spec> = {
  cost: ['Cost (manpower)', 0, 1500, true], build: ['Build time (s)', 0.5, 120], men: ['Men', 1, 10, true], hp: ['Health (each)', 1, 10000], speed: ['Speed (m/s)', 0.5, 20],
  ...TAKES, hit: ['How often the computer’s shots hit it (×)', 0, 5], taken: ['Damage received, of every kind (×)', 0, 5],
  'nerve.suppressed': ['Suppressed above', 0.1, 40], 'nerve.pinned': ['Pinned above', 0.1, 40], 'nerve.resist': ['Resistance to suppression: divides what comes in', 0.05, 20],
  'drive.max': ['Player: top speed (m/s)', 0.5, 30], 'drive.rev': ['Player: reverse speed (m/s)', 0.5, 20], 'drive.acc': ['Player: acceleration', 0.5, 30], 'drive.turn': ['Player: turning (rad/s)', 0.1, 6], 'drive.aiTurn': ['Computer: turning (rad/s)', 0.1, 6],
  'drive.hitR': ['Hitbox: radius (m)', 0.2, 4], 'drive.h': ['Hitbox: height (m)', 0.5, 6],
};
const WEAPON: Record<string, Spec> = {
  ...HURTS, range: ['Range the computer opens fire at (m)', 1, 200], min: ['Minimum range (m)', 0, 100], acc: ['Computer: chance to hit up close', 0, 0.95], accFar: ['Computer: share of that left at full range', 0, 1],
  miss: ['Computer: scatter (m)', 0, 30], missPer: ['Computer: extra scatter per metre', 0, 1], fallFrom: ['Full damage up to (m)', 0, 500], fallTo: ['Damage stops dropping at (m)', 0, 500], fallMin: ['Share of damage left there', 0, 1],
  radius: ['Explosion: radius (m)', 0, 30], edge: ['Explosion: share of damage at the edge', 0, 1], reach: ['Bullet and anti-armor damage: reaches vehicles within (m)', 0, 30], rof: ['Shots a second', 0.05, 20], crewGap: ['Computer: seconds between shots', 0.2, 60], mag: ['Shots before reloading', 1, 500, true], reload: ['Reload time (s)', 0.1, 30],
  supp: ['Suppression from each shot up close, or in the middle of the explosion', 0, 20], suppFar: ['Share of a shot’s suppression left at full range', 0, 2], gone: ['Bullets vanish after (m)', 1, 500], moveMiss: ['Scatter while the vehicle moves (×)', 0, 20], setup: ['Set-up time (s)', 0.1, 20], speed: ['Flight speed (m/s)', 5, 200], spread: ['Player: spread (rad)', 0, 0.3], adsSpread: ['Player: share of spread when aiming', 0, 1], kick: ['Player: recoil (rad)', 0, 0.3], 'scope.0': ['Lowest zoom (×)', 1, 20], 'scope.1': ['Highest zoom (×)', 1, 20],
};
const BLAST = { ...HURTS, radius: WEAPON.radius, edge: WEAPON.edge, reach: WEAPON.reach, supp: WEAPON.supp };
const RULES: Record<string, [title: string, values: object, specs: Record<string, Spec>]> = {
  officer: ['Officer', OFFICER, { hp: ['Health', 1, 10000], heal: ['Healing at HQ (health/s)', 0, 1000], rest: ['Healing anywhere, out of combat (health/s)', 0, 1000], quiet: ['That healing starts after quiet seconds', 0, 120], respawn: ['Seconds until a new one arrives', 0.5, 120], ...TAKES }],
  player: ['Any player on foot', PLAYER, { speed: ['Walking speed (m/s)', 0.5, 20], sprint: ['Sprinting (×)', 1, 5], aimSpeed: ['Speed while aiming (×)', 0.05, 2], moveSpread: ['Spread while moving (×)', 0, 10], suppSpread: ['Spread while suppressed (×)', 0, 10], hit: ['How often the computer hits you (×)', 0, 3] }],
  grenade: ['Throwing grenades', GRENADE, { again: ['Seconds until the next one', 0.5, 120], speed: ['Throwing speed (m/s)', 4, 40], fall: ['Gravity', 2, 40], lift: ['Thrown above the sight by (rad)', -0.5, 1] }],
  smoke: ['Smoke canisters', SMOKE, { again: ['Seconds until the next one', 0.5, 300], last: ['Smokes and marks a target for (s)', 1, 600] }],
  satchel: ['Planting satchel charges', SATCHEL, { plant: ['Seconds to plant one', 0.1, 30], again: ['Seconds until the next one', 0, 600] }],
  received: ['Damage received from bullets', RECEIVED, { still: ['Damage received: standing still (×)', 0, 2], moving: ['Damage received: moving (×)', 0, 2], crouch: ['Damage received: crouching (×)', 0, 2], prone: ['Damage received: prone, crawling or suppressed (×)', 0, 2], retreat: ['Damage received: retreating (×)', 0, 2], wall: ['… and behind a low wall, sandbags or a vehicle, or in a wood (×)', 0, 2], house: ['… and in a building with a roof (×)', 0, 2], grass: ['… and in tall grass (×)', 0, 2] }],
  mortar: ['Mortar crews', MORTAR, { first: ['Scatter of the first shell (m)', 0, 40], best: ['Scatter once ranged in (m)', 0, 40], shells: ['Shells until then', 1, 30, true], keep: ['Starts again if the target is further from the last one than (m)', 0.5, 100], stay: ['Another target has to be nearer by (m)', 0, 75], quiet: ['Starts again after this many quiet seconds', 1, 120] }],
  prone: ['Lying down', PRONE, { down: ['Seconds to get down', 0.02, 5], up: ['Seconds to get up', 0.02, 5], speed: ['Crawling speed (×)', 0.02, 2], eye: ['Height of the eyes (m)', 0.15, 1], height: ['Hitbox: height, suppressed men too (m)', 0.2, 1.9] }],
  crouch: ['Crouching players', CROUCH, { time: ['Seconds to get down or up', 0.02, 3], speed: ['Speed (×)', 0.05, 2], eye: ['Height of the eyes (m)', 0.3, 1.6], height: ['Hitbox: height (m)', 0.3, 1.9] }],
  slope: ['Hills', SLOPE, { up: ['Uphill: speed lost for each metre of climb', 0, 10], down: ['Downhill: speed gained for each metre of drop', 0, 10], least: ['Uphill: never slower than (×)', 0.05, 1], most: ['Downhill: never faster than (×)', 1, 3] }],
  ground: ['Kinds of ground', GROUND, { 'men.road': ['Men on a road (×)', 0.1, 3], 'men.grass': ['Men in tall grass (×)', 0.1, 3], 'men.sand': ['Men on sand (×)', 0.1, 3], 'vehicle.road': ['Vehicles on a road (×)', 0.1, 3], 'vehicle.grass': ['Vehicles in tall grass (×)', 0.1, 3], 'vehicle.sand': ['Vehicles on sand (×)', 0.1, 3] }],
  wire: ['Barbed wire', WIRE, { men: ['Men (×)', 0.05, 3], wheels: ['Jeeps and trucks (×)', 0.05, 3], tracks: ['Tanks (×)', 0.05, 3] }],
  combat: ['Hitting and damage', COMBAT, { vary: ['Computer: damage varies by (±)', 0, 1], most: ['Computer: no shot hits more often than', 0, 1], atVehicle: ['Computer: accuracy against vehicles (×)', 0, 5], fromMovingVehicle: ['Computer: accuracy from a moving vehicle (×)', 0, 5], retreatDmg: share('Blast and anti-armor damage taken while retreating (×)') }],
  walls: ['Walls, sandbags and window sills', WALLS, TAKES],
  cover: ['Cover from blasts', COVER, { blast: ['Blast damage to men in cover (×)', 0, 2], houseBlast: ['Blast damage to men in buildings (×)', 0, 2], vehicle: ['A vehicle gives cover within (m)', 0, 20] }],
  pinned: ['Suppressed squads', PINNED, { fade: ['Share of the suppression that fades each second', 0, 5], hold: ['Over once the meter is below this share of where it began', 0.05, 1], aim: ['Their own accuracy (×)', 0, 2], move: ['Squad speed (×)', 0, 2], walk: ['Player speed (×)', 0, 2], reload: ['Bazooka and mortar reload speed (×)', 0.05, 3], wild: ['Bazooka and mortar scatter (×)', 0, 10] }],
  stuck: ['Pinned squads', STUCK, { most: ['Suppression goes no higher than', 0.1, 40], crawl: ['Player speed, if crawling is not slower (×)', 0, 2], near: ['Each heavy MG round suppresses squads within (m)', 0, 50] }],
  hmg: ['Heavy MG crews', HMG, { arc: ['Arc to either side (rad)', 0.05, 3.14], wait: ['Seconds before they turn', 0, 30], pack: ['Seconds to pack up', 0, 30], calm: ['Quiet seconds before they turn back', 0, 120] }],
  lead: ['Leading a squad', LEAD, { aim: ['Riflemen: accuracy while suppressed (×)', 0, 2], setup: ['HMG: seconds to set up or pack in', 0.1, 20], arc: ['HMG: arc to either side (rad)', 0.05, 3.14], hidden: ['Sniper: how often the computer hits him (×)', 0, 3], load: ['Bazooka: reload speed (×)', 0.1, 5], hit: ['Whole squad: how often the computer’s bullets hit it (×)', 0, 5], taken: ['Whole squad: damage received, of every kind (×)', 0, 5], pace: ['Whole squad: speed (×)', 0.1, 5] }],
  wade: ['In water', WADE, { hit: ['Damage received from bullets (×)', 0, 5], body: ['Width to a player’s bullets (m)', 0.1, 3] }],
  sight: ['Sight', SIGHT, { man: ['Men and vehicles see (m)', 5, 300], sniper: ['Snipers see (m)', 5, 300] }],
  view: ['How far officers see', VIEW, { fog: ['Fog begins at (m)', 0, 300], eye: ['Fog hides everything beyond (m)', 10, 500], scoped: ['… through a scope or binoculars, which ping as far (m)', 10, 500] }],
  squad: ['Squads', SQUAD, { retreat: ['Retreating speed (×)', 0.5, 5], reinforceCost: ['Reinforcing: manpower a man', 0, 500, true], reinforceTime: ['Reinforcing: seconds a man', 0.1, 60], heal: ['Healing at HQ (health/s)', 0, 1000] }],
  repair: ['Vehicle repair', REPAIR, { after: ['Starts after quiet seconds', 0, 120], rate: ['Health a second', 0, 1000] }],
  hqGun: ['HQ guns', HQ_GUN, { ...HURTS, radius: WEAPON.radius, edge: WEAPON.edge, acc: ['Chance to hit', 0, 1], gap: ['Seconds between shots', 0.05, 30], reach: ['Reach beyond the HQ zone (m)', 0, 100] }],
  economy: ['Manpower and sectors', ECONOMY, { start: ['At the start of a match', 0, 5000, true], most: ['Most a side can save', 100, 10000, true], base: ['Income a minute', 0, 5000], sector: ['Extra a minute for each sector', 0, 1000], cap: ['Squads a side', 1, 24, true], capture: ['Capture speed (points/s)', 0.5, 100] }],
  supply: ['Supply truck', SUPPLY, { first: ['First one after (s)', 0, 1800], again: ['Next one after a loss (s)', 1, 1800], near: ['Reach (m)', 1, 100], rate: ['Fire rate nearby (×)', 0.1, 5], every: ['Seconds for each free man', 0.5, 300], heal: ['Healing nearby, out of combat (health/s)', 0, 1000], quiet: ['Healing starts after quiet seconds', 0, 120], loot: ['Manpower for destroying it', 0, 5000, true] }],
  strike: ['Airstrike', STRIKE, { ...BLAST, cost: ['Cost (manpower)', 0, 1500, true], cd: ['Seconds between airstrikes', 0, 600], first: ['First one after (s)', 0, 1800], delay: ['Warning (s)', 0.5, 60], len: ['Length of the strip (m)', 5, 150], wid: ['Width of the strip (m)', 1, 60], bombs: ['Bombs', 1, 40, true], gap: ['Seconds between bombs', 0.02, 3] }],
  fire: ['Confirmed targets', FIRE, { radius: ['An airstrike must be aimed within (m)', 1, 200], aiSpot: ['Without officers: seconds a squad must watch an enemy', 0, 60] }],
  mortarPit: ['Mortar emplacement', MORTAR_PIT, { crew: ['Men (from the next match)', 1, 8, true] }],
  tower: ['Lookout tower', TOWER, { height: ['Height of the platform (m)', 3, 15], teams: ['Sniper teams on it (from the next match)', 0, 4, true], aim: ['Computer: accuracy of its men (×)', 0, 3], hp: ['Health', 1, 10000], ...TAKES }],
  dump: ['Fuel and ammo dump', DUMP, { hp: ['Health', 1, 10000], ...TAKES, ...BLAST }],
  bridge: ['Bridges', BRIDGE, { hp: ['Health', 1, 10000], ...TAKES }],
};
export const ruleTitle = (k: string) => RULES[k][0];

/** values nobody can change: they would do nothing, or the map is built around them */
const SKIP = (path: string, def: StatValue) => /\.drive\.r$|^units\.(jeep|tank|truck)\.nerve\.pinned$|^units\.truck\.(cost|build|men)$|^units\.(jeep|tank)\.men$|^weapons\.truck\.|^weapons\.binoc\.(?!scope)|^weapons\.grenade\.(range|reload)$|^weapons\.satchel\.(range|rof|mag|reload|kick)$|^weapons\.smoke\.(dmg\.\w+|range|reload|supp)$/.test(path) || (/^weapons\..*\.(acc|spread)$/.test(path) && def === 0);

interface Slot extends Field { obj: Record<string, unknown>; key: string }
const SLOTS = new Map<string, Slot>();
function walk(obj: Record<string, unknown>, path: string, rest: string, specs: Record<string, Spec>) {
  for (const [key, v] of Object.entries(obj)) {
    const p = `${path}.${key}`, r = rest ? `${rest}.${key}` : key; if (typeof v === 'object' && v !== null) { walk(v as Record<string, unknown>, p, r, specs); continue; }
    if (key === 'auto') { if (!SKIP(p, true) && 'fallMin' in obj) SLOTS.set(p, { obj, key, path: p, label: 'Player: fully automatic', def: v as boolean, lo: 0, hi: 0, whole: false }); continue; }
    if (typeof v !== 'number' || SKIP(p, v)) continue; const s = specs[r]; if (!s) throw new Error(`${p} is missing from shared/tuning.ts`);
    if (v < s[1] || v > s[2] || (s[3] && !Number.isInteger(v))) throw new Error(`${p}: ${v} is outside its limits in shared/tuning.ts`);
    SLOTS.set(p, { obj, key, path: p, label: s[0], def: v, lo: s[1], hi: s[2], whole: !!s[3] });
  }
}
for (const [k, v] of Object.entries(TYPES)) walk(v as unknown as Record<string, unknown>, `units.${k}`, '', UNIT);
for (const [k, v] of Object.entries(WEAP)) if (k !== 'truck' && k !== 'binoc') walk(v as unknown as Record<string, unknown>, `weapons.${k}`, '', WEAPON);
walk(WEAP.binoc.scope as unknown as Record<string, unknown>, 'weapons.binoc.scope', 'scope', WEAPON);
for (const [k, [, v, specs]] of Object.entries(RULES)) walk(v as Record<string, unknown>, k, '', specs);

export const FIELDS: ReadonlyMap<string, Field> = SLOTS;
export const statNow = (path: string) => { const s = SLOTS.get(path)!; return s.obj[s.key] as StatValue; };
/** makes a value sent by the host safe to use; null: no such value, or not of the right kind */
export function readStat(path: unknown, v: unknown): StatValue | null {
  const s = typeof path === 'string' ? SLOTS.get(path) : undefined; if (!s || typeof v !== typeof s.def) return null;
  if (typeof v !== 'number') return v as boolean;
  return Number.isFinite(v) ? clamp(s.whole ? Math.round(v) : v, s.lo, s.hi) : null;
}
/** puts everything back as the config files have it, then makes these changes. A path that is not in the editor, such as one an older version had, counts for nothing */
export function applyTuning(t: Tuning) { for (const s of SLOTS.values()) { const v = Object.hasOwn(t, s.path) ? readStat(s.path, t[s.path]) : null; s.obj[s.key] = v ?? s.def; } }
export const showStat = (v: StatValue) => (typeof v === 'boolean' ? (v ? 'yes' : 'no') : String(v));
/** what a value belongs to: "Rifle", "Tank", "Cover" */
export function ownerOf(path: string) { const [a, b] = path.split('.'); return a === 'units' ? TYPES[b as keyof typeof TYPES].name : a === 'weapons' ? WEAP[b as keyof typeof WEAP].name : RULES[a][0]; }
/** where a value is written down, for making a change last */
export function sourceOf(path: string) {
  const [a, ...r] = path.split('.'), file = a === 'weapons' ? 'weapons.ts' : a === 'units' || a === 'officer' || a === 'player' ? 'units.ts' : a === 'mortarPit' || a === 'tower' || a === 'dump' || a === 'bridge' ? 'setpieces.ts' : 'rules.ts', name = a === 'units' ? 'TYPES' : a === 'weapons' ? 'WEAP' : { hqGun: 'HQ_GUN', mortarPit: 'MORTAR_PIT' }[a] ?? a.toUpperCase();
  return `shared/config/${file}: ${name}.${r.join('.')}`;
}
