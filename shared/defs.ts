// Every balance number, shared by the server (which decides) and the client (which predicts and labels).
export const TAU = Math.PI * 2;
export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** a direction as a compass reads it, in degrees: 0 is north (the top of the map), 90 is east */
export const compass = (yaw: number) => (((180 - yaw * 360 / TAU) % 360) + 360) % 360;
export const wrapA = (a: number) => { a = a % TAU; return a > Math.PI ? a - TAU : a < -Math.PI ? a + TAU : a; };
export const turn = (a: number, b: number, m: number) => a + clamp(wrapA(b - a), -m, m);
export const dd2 = (ax: number, az: number, bx: number, bz: number) => (ax - bx) ** 2 + (az - bz) ** 2;

export type Team = 0 | 1;
export const other = (t: Team): Team => (t ? 0 : 1);
export const TEAMS = [
  { name: 'Allies', css: '#5aa0ff', hex: 0x5c7591, dark: 0x343f4d },
  { name: 'Axis', css: '#ff6a55', hex: 0x8c5747, dark: 0x4a3029 },
];
export const COLORS = ['#ffd24a', '#4fd1c5', '#f472b6', '#a3e635', '#c084fc', '#fb923c', '#f4f4f5', '#38bdf8'];

export type SquadType = 'rifle' | 'hmg' | 'mortar' | 'jeep' | 'sniper' | 'bazooka' | 'tank' | 'truck';
export type WeaponKey = 'rifle' | 'smg' | 'hmg' | 'jeepmg' | 'mortar' | 'sniper' | 'bazooka' | 'cannon' | 'binoc' | 'grenade' | 'truck';
export const WEAPON_KEYS: WeaponKey[] = ['rifle', 'smg', 'hmg', 'jeepmg', 'mortar', 'sniper', 'bazooka', 'cannon', 'binoc', 'grenade', 'truck'];
/** what a commander can build */
export const SQUAD_KEYS: SquadType[] = ['rifle', 'hmg', 'mortar', 'jeep', 'sniper', 'bazooka', 'tank'];

export interface SquadDef { name: string; short: string; cost: number; build: number; men: number; hp: number; speed: number; weapon: WeaponKey; heavy?: WeaponKey; vehicle?: boolean; /** share of a bullet's damage that gets through */ armor?: number; /** the same for blasts from weapons without an `av` */ plate?: number }
export const TYPES: Record<SquadType, SquadDef> = {
  rifle: { name: 'Riflemen', short: 'RIF', cost: 240, build: 12, men: 5, hp: 100, speed: 3.2, weapon: 'rifle' },
  hmg: { name: 'HMG Team', short: 'HMG', cost: 280, build: 15, men: 3, hp: 85, speed: 2.7, weapon: 'rifle', heavy: 'hmg' },
  mortar: { name: 'Mortar Team', short: 'MOR', cost: 300, build: 17, men: 3, hp: 85, speed: 2.7, weapon: 'rifle', heavy: 'mortar' },
  jeep: { name: 'Jeep', short: 'JEP', cost: 250, build: 14, men: 1, hp: 260, speed: 6.5, weapon: 'jeepmg', vehicle: true, armor: 0.35 },
  sniper: { name: 'Sniper Team', short: 'SNI', cost: 320, build: 16, men: 2, hp: 75, speed: 3.2, weapon: 'rifle', heavy: 'sniper' },
  bazooka: { name: 'Bazooka Team', short: 'BAZ', cost: 300, build: 16, men: 3, hp: 90, speed: 3, weapon: 'rifle', heavy: 'bazooka' },
  tank: { name: 'Tank', short: 'TNK', cost: 480, build: 28, men: 1, hp: 1200, speed: 3.6, weapon: 'cannon', vehicle: true, armor: 0.03, plate: 0.1 },
  truck: { name: 'Supply truck', short: 'SUP', cost: 0, build: 0, men: 1, hp: 700, speed: 4.5, weapon: 'truck', vehicle: true, armor: 0.3, plate: 0.8 }, // runs by itself: see SUPPLY
};
/** a player walks at a rifleman's pace */
export const WALK = TYPES.rifle.speed, SPRINT = 1.35;
/** how vehicles handle: top speed forward and back, acceleration, turning, and the size of the hull */
export const VEHICLE = {
  jeepmg: { max: 10, rev: 4, acc: 6, turn: 1.4, ai: 2.4, r: 1.3, hitR: 1.4, h: 1.8 },
  cannon: { max: 4.8, rev: 3, acc: 3, turn: 0.8, ai: 1, r: 1.6, hitR: 1.9, h: 2.4 },
  truck: { max: 7, rev: 3, acc: 4, turn: 1.2, ai: 1.5, r: 1.6, hitR: 1.7, h: 2.7 },
};
export const vehicleOf = (w: WeaponKey) => VEHICLE[w as keyof typeof VEHICLE] as (typeof VEHICLE)['jeepmg'] | undefined;
/** the weapons a player can switch between: on foot alone, or in a squad of this type */
export const kitOf = (type: SquadType | null | undefined, w: WeaponKey): readonly WeaponKey[] => (!type ? ['smg', 'grenade', 'binoc'] : type === 'rifle' ? ['rifle', 'smg'] : [w]);
// radius: explodes; speed: flies there in a straight line; av: damage multiplier against vehicles; scope: lowest and highest zoom
// range/dmg/rof/acc/supp drive AI shooting; spread/kick/auto/mag/reload drive a player's own gun
export interface WeaponDef { name: string; range: number; min?: number; dmg: number; radius?: number; rof: number; acc: number; mag: number; reload: number; spread: number; kick: number; auto: boolean; supp: number; setup?: number; speed?: number; av?: number; adsSpread?: number; scope?: [number, number] }
export const WEAP: Record<WeaponKey, WeaponDef> = {
  rifle: { name: 'Rifle', range: 38, dmg: 40, rof: 0.8, acc: 0.55, mag: 5, reload: 2.2, spread: 0.003, kick: 0.05, auto: false, supp: 0.04 },
  smg: { name: 'Submachine gun', range: 20, dmg: 14, rof: 10, acc: 0.5, mag: 30, reload: 2.0, spread: 0.03, kick: 0.012, auto: true, supp: 0.03 },
  hmg: { name: 'Heavy MG', range: 48, dmg: 16, rof: 9, acc: 0.38, mag: 100, reload: 4.5, spread: 0.012, kick: 0.006, auto: true, supp: 0.3, setup: 2.2 },
  jeepmg: { name: 'Mounted MG', range: 34, dmg: 10, rof: 7, acc: 0.35, mag: 60, reload: 3, spread: 0.02, kick: 0, auto: true, supp: 0.09 },
  mortar: { name: 'Mortar', range: 75, min: 14, dmg: 95, radius: 5.5, rof: 0.3, acc: 0, mag: 1, reload: 3.0, spread: 0, kick: 0.08, auto: false, supp: 1, setup: 2 },
  sniper: { name: 'Sniper rifle', range: 75, dmg: 170, rof: 0.5, acc: 0.8, mag: 5, reload: 3.2, spread: 0.035, kick: 0.06, auto: false, supp: 0.5, adsSpread: 0.01, scope: [2, 8] },
  bazooka: { name: 'Bazooka', range: 45, dmg: 90, radius: 2.5, rof: 1, acc: 0, mag: 1, reload: 5.5, spread: 0.006, kick: 0.05, auto: false, supp: 1, setup: 1.2, speed: 42, av: 4 },
  cannon: { name: 'Tank gun', range: 55, dmg: 140, radius: 7, rof: 1, acc: 0, mag: 1, reload: 5, spread: 0.003, kick: 0.03, auto: false, supp: 1, speed: 75, av: 2.5 },
  binoc: { name: 'Binoculars', range: 0, dmg: 0, rof: 1, acc: 0, mag: 0, reload: 0, spread: 0, kick: 0, auto: false, supp: 0, scope: [3, 10] },
  grenade: { name: 'Grenades', range: 30, dmg: 80, radius: 4.5, rof: 1.2, acc: 0, mag: 2, reload: 0, spread: 0, kick: 0.02, auto: false, supp: 1 }, // mag: how many he carries. They come back one at a time, see GRENADE
  truck: { name: 'Supply truck', range: 0, dmg: 0, rof: 1, acc: 0, mag: 0, reload: 0, spread: 0, kick: 0, auto: false, supp: 0 },
};

const UNIT: Partial<Record<WeaponKey, string>> = { hmg: 'heavy MG', mortar: 'mortar', sniper: 'sniper', bazooka: 'bazooka', jeepmg: 'Jeep', cannon: 'Tank', truck: 'supply truck' };
/** what to call a man or vehicle, going by his weapon */
export const unitName = (w: WeaponKey) => UNIT[w] ?? 'rifleman';
/** how far a soldier reveals the map for the commander */
export const sightOf = (w: WeaponKey) => (w === 'sniper' ? 70 : SIGHT);
/** Suppressed men hug the ground: the computer's bullets hit them this much less often, and any bullet does this much less harm. Blasts ignore it.
 *  `aim`: how often their own shots still hit, so that a machine gun holds off a squad it no longer kills. `move`, `walk`: pace of
 *  a squad, and of a player. Bazooka and mortar crews reload at `reload` times the speed and scatter `wild` times as wide */
export const PINNED = { hit: 0.6, dmg: 0.4, aim: 0.2, move: 0.8, walk: 0.7, reload: 0.5, wild: 2.5 };
/** Sustained HMG fire goes further and pins a squad: above `at` it cannot advance (retreat still works), its shots hit `aim` as often, and a player only crawls.
 *  Nothing but an HMG raises the meter past `at`; `most` is where it ends, high enough to last through a reload. Each HMG round shakes every enemy squad within `near` metres of where it lands */
export const STUCK = { at: 2.5, most: 4.5, aim: 0.02, crawl: 0.35, near: 8 };
/** A set-up HMG fires only this far (radians) to either side of where it was laid. A computer crew with enemies only outside that waits `wait` seconds, then
 *  spends `pack` seconds packing up before it sets up again facing them. After `calm` quiet seconds it turns back to the way it was told to face */
export const HMG_ARC = 0.42, HMG_TURN = { wait: 1, pack: 1.4, calm: 5 };
/** a retreating squad runs this much faster than its usual pace, however hard it is being shot at */
export const RETREAT_SPEED = 1.5;
/** officers are commandos: tougher than a rifleman (100), with grenades. `again`: seconds until a thrown one is replaced; `speed`, `fall`, `lift`: how it flies, and how far above the sight it is thrown (radians) */
export const OFFICER_HP = 220, GRENADE = { again: 12, speed: 18, fall: 12, lift: 0.22 };
/** men in water are hit this much more often, have no cover and cannot duck; `body`: how wide they are for a player's bullets, against 0.38 m on land */
export const WADE = { hit: 1.5, body: 0.6 };
/** The supply truck of the side named in the map. The first comes after `first` seconds, the next `again` seconds after one is lost. Friends within `near` metres fire and reload
 *  `rate` times as fast, and every `every` seconds one of their squads gets a man back for nothing. Whoever destroys it gains `loot` manpower */
export const SUPPLY = { first: 120, again: 150, near: 25, rate: 1.35, every: 10, loot: 300 };
/** the two pings */
export const PINGS = { red: '#ff4b3e', green: '#5fe36b' };
export type PingKind = keyof typeof PINGS;
export const FOLLOW_R = 14, PING_TIME = 45, /** how far binoculars can see and ping */ SPOT_RANGE = 260;
export const SIGHT = 45, CAP_R = 9, POP = 12, MOVE_SUPP = 1, VEHICLE_COVER = 4, REPAIR_AFTER = 8, REPAIR_RATE = 14;
export const START_MP = 400, MAX_MP = 1500, MAX_QUEUE = 5, REINFORCE_COST = 30, /** seconds at HQ for each man */ REINFORCE_TIME = 4, RESPAWN = 6, JOIN_RANGE = 4.5;
/** the commander's airstrike: bombs along a strip `len` by `wid` metres, `delay` seconds after the call */
export const STRIKE = { cost: 200, cd: 75, first: 60, delay: 6, len: 40, wid: 11, bombs: 12, gap: 0.11, dmg: 170, radius: 7.5, av: 2.4 };
export const CHEAT_MP = 500;
export const BASE_INCOME = 225, SECTOR_INCOME = 28;

export type Difficulty = 'easy' | 'normal' | 'hard';
export const DIFFICULTY: Record<Difficulty, { name: string; bonus: number }> = {
  easy: { name: 'Easy', bonus: 0.85 }, normal: { name: 'Normal', bonus: 1.2 }, hard: { name: 'Hard', bonus: 1.6 },
};
export type AiStyle = 'balanced' | 'aggressive' | 'deathball' | 'turtle';
export type StyleChoice = AiStyle | 'random';
export const AI_STYLES: Record<AiStyle, string> = { balanced: 'Balanced', aggressive: 'Aggressive', deathball: 'Death ball', turtle: 'Turtle' };
export const STYLE_CHOICES: StyleChoice[] = ['random', 'balanced', 'aggressive', 'deathball', 'turtle'];
export const TICKET_OPTIONS = [150, 300, 500];
export const MAX_PLAYERS = 8;

export type Rng = () => number;
export function mulberry(seed: number): Rng {
  let a = seed | 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
