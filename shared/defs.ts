// What the server (which decides) and the client (which predicts and labels) share. The balance numbers are in config/.
import { TYPES } from './config/units.ts';
import { FIRE, SIGHT } from './config/rules.ts';
export * from './config/units.ts';
export * from './config/weapons.ts';
export * from './config/rules.ts';
export * from './config/setpieces.ts';
export * from './damage.ts';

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
  { name: 'Allies', css: '#5aa0ff', hex: 0x5c7591, dark: 0x343f4d, /** its officers' smoke */ smoke: 0xa05cf0 },
  { name: 'Axis', css: '#ff6a55', hex: 0x8c5747, dark: 0x4a3029, smoke: 0xf2c230 },
];
export const COLORS = ['#ffd24a', '#4fd1c5', '#f472b6', '#a3e635', '#c084fc', '#fb923c', '#f4f4f5', '#38bdf8'];

export type SquadType = 'rifle' | 'hmg' | 'mortar' | 'jeep' | 'sniper' | 'bazooka' | 'tank' | 'truck';
export type WeaponKey = 'rifle' | 'hmg' | 'jeepmg' | 'mortar' | 'sniper' | 'bazooka' | 'cannon' | 'binoc' | 'grenade' | 'truck' | 'smoke' | 'satchel' | 'revolver' | 'srifle' | 'ssmg';
export const WEAPON_KEYS: WeaponKey[] = ['rifle', 'hmg', 'jeepmg', 'mortar', 'sniper', 'bazooka', 'cannon', 'binoc', 'grenade', 'truck', 'smoke', 'satchel', 'revolver', 'srifle', 'ssmg'];
/** how something hurts: bullets, blasts, or shaped and solid charges made to go through armor. The rules for them: damage.ts */
export type DamageKind = 'bullet' | 'explosion' | 'piercing';
export const DAMAGE_KINDS: Record<DamageKind, string> = { bullet: 'Bullet', explosion: 'Explosion', piercing: 'Anti-armor' };
/** what a commander can build */
export const SQUAD_KEYS: SquadType[] = ['rifle', 'hmg', 'mortar', 'jeep', 'sniper', 'bazooka', 'tank'];

/** how a vehicle drives, going by its weapon; undefined for men */
export const vehicleOf = (w: WeaponKey) => (w === 'jeepmg' ? TYPES.jeep : w === 'cannon' ? TYPES.tank : w === 'truck' ? TYPES.truck : undefined)?.drive;
/** the weapons a player can switch between: on foot alone, or in a squad of this type */
export const kitOf = (type: SquadType | null | undefined, w: WeaponKey): readonly WeaponKey[] => (!type ? ['revolver', 'grenade', 'smoke', 'binoc', 'satchel'] : type === 'rifle' ? ['rifle', 'revolver'] : [w]);
/** weapons that are thrown: they need no aiming, show where they will land, and come back one at a time */
export const isThrown = (w: WeaponKey) => w === 'grenade' || w === 'smoke';
/** may fire from above be aimed here, given a side's confirmed targets? The server decides with it, and the page shows the same */
export const confirms = (targets: readonly { x: number; z: number }[], x: number, z: number) => targets.some(p => dd2(p.x, p.z, x, z) <= FIRE.radius ** 2);
export const whyNoFire = (officers: boolean) => (officers ? `Not confirmed: an officer must mark a target within ${FIRE.radius} m, with smoke or a binocular ping` : `Not confirmed: your squads must watch an enemy within ${FIRE.radius} m of there for ${FIRE.aiSpot} s`);
const UNIT: Partial<Record<WeaponKey, string>> = { hmg: 'heavy MG', mortar: 'mortar', sniper: 'sniper', bazooka: 'bazooka', jeepmg: 'Jeep', cannon: 'Tank', truck: 'supply truck' };
/** what to call a man or vehicle, going by his weapon */
export const unitName = (w: WeaponKey) => UNIT[w] ?? 'rifleman';
/** how far a soldier reveals the map for the commander */
export const sightOf = (w: WeaponKey) => (w === 'sniper' ? SIGHT.sniper : SIGHT.man);
/** the emplacements a map can have: see config/setpieces.ts */
export type PieceKind = 'mortar' | 'tower' | 'dump';
export const PIECES: Record<PieceKind, string> = { mortar: 'Mortar emplacement', tower: 'Lookout tower', dump: 'Fuel and ammo dump' };
/** the two pings */
export const PINGS = { red: '#ff4b3e', green: '#5fe36b' };
export type PingKind = keyof typeof PINGS;
export const FOLLOW_R = 14, JOIN_RANGE = 4.5, CAP_R = 9, MAX_QUEUE = 5, PING_TIME = 45, /** how far binoculars can see and ping */ SPOT_RANGE = 260;
export const CHEAT_MP = 500;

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
