// Every unit: what it costs, how tough it is, how it moves. Its weapons are in weapons.ts.
// What each number means, and its limits: shared/tuning.ts.
import type { Damage, SquadType, WeaponKey } from '../defs.ts';

/** the share of each kind of damage that gets through: 1 is all of it, 0.1 a tenth */
export type Takes = Damage;
const flesh = (): Takes => ({ bullet: 1, explosion: 1, piercing: 1 });

/** top speed forward and back, acceleration and turning for a player at the wheel; aiTurn: turning with the computer driving; r: hull for driving round things; hitR, h: how wide and tall it is to a shot */
export interface Drive { max: number; rev: number; acc: number; turn: number; aiTurn: number; r: number; hitR: number; h: number }
/** `suppressed`, `pinned`: how high the suppression meter must be for that. `resist`: incoming suppression is divided by this, so 2 takes half */
export interface Nerve { suppressed: number; pinned: number; resist: number }
const nerve = (suppressed = 1, pinned = 2.5, resist = 1): Nerve => ({ suppressed, pinned, resist });
export interface SquadDef {
  name: string; short: string; /** manpower */ cost: number; /** seconds */ build: number; men: number; /** for each man */ hp: number; /** metres a second, with the computer walking or driving */ speed: number;
  takes: Takes; /** how well the squad stands up to being shot at */ nerve: Nerve;
  /** The squad's own hit and damage modifiers, before any buff such as an officer's lead. `hit`: how often the computer's shots hit it (×). `taken`: damage it receives, of every kind and from everybody (×) */ hit: number; taken: number;
  weapon: WeaponKey; /** what every other man of a crew carries instead of `weapon`: see armFor() in sim/lead.ts */ second?: WeaponKey; /** what one man of the team carries instead */ heavy?: WeaponKey; vehicle?: boolean; drive?: Drive;
}
export const TYPES: Record<SquadType, SquadDef> = {
  rifle: { name: 'Riflemen', short: 'RIF', cost: 240, build: 12, men: 5, hp: 100, speed: 3.2, takes: flesh(), nerve: nerve(), hit: 1, taken: 1, weapon: 'rifle' },
  hmg: { name: 'HMG Team', short: 'HMG', cost: 280, build: 15, men: 3, hp: 85, speed: 2.7, takes: flesh(), nerve: nerve(), hit: 1, taken: 1, weapon: 'srifle', second: 'ssmg', heavy: 'hmg' },
  mortar: { name: 'Mortar Team', short: 'MOR', cost: 300, build: 17, men: 3, hp: 85, speed: 2.7, takes: flesh(), nerve: nerve(), hit: 1, taken: 1, weapon: 'srifle', second: 'ssmg', heavy: 'mortar' },
  sniper: { name: 'Sniper Team', short: 'SNI', cost: 320, build: 16, men: 2, hp: 75, speed: 3.2, takes: flesh(), nerve: nerve(), hit: 1, taken: 1, weapon: 'srifle', second: 'ssmg', heavy: 'sniper' },
  bazooka: { name: 'Bazooka Team', short: 'BAZ', cost: 300, build: 16, men: 3, hp: 90, speed: 3, takes: flesh(), nerve: nerve(), hit: 1, taken: 1, weapon: 'srifle', second: 'ssmg', heavy: 'bazooka' },
  jeep: {
    name: 'Jeep', short: 'JEP', cost: 250, build: 14, men: 1, hp: 260, speed: 6.5, takes: { bullet: 0.35, explosion: 1, piercing: 1 }, nerve: nerve(), hit: 1, taken: 1, weapon: 'jeepmg',
    vehicle: true, drive: { max: 10, rev: 4, acc: 6, turn: 1.4, aiTurn: 2.4, r: 1.3, hitR: 1.4, h: 1.8 },
  },
  tank: {
    name: 'Tank', short: 'TNK', cost: 480, build: 28, men: 1, hp: 1200, speed: 3.6, takes: { bullet: 0.03, explosion: 0.1, piercing: 1 }, nerve: nerve(), hit: 1, taken: 1, weapon: 'cannon',
    vehicle: true, drive: { max: 4.8, rev: 3, acc: 3, turn: 0.8, aiTurn: 1, r: 1.6, hitR: 1.9, h: 2.4 },
  },
  truck: { // runs by itself: see SUPPLY in rules.ts
    name: 'Supply truck', short: 'SUP', cost: 0, build: 0, men: 1, hp: 700, speed: 4.5, takes: { bullet: 0.3, explosion: 0.8, piercing: 1 }, nerve: nerve(), hit: 1, taken: 1, weapon: 'truck',
    vehicle: true, drive: { max: 7, rev: 3, acc: 4, turn: 1.2, aiTurn: 1.5, r: 1.6, hitR: 1.7, h: 2.7 },
  },
};
/** An officer, on his own or with a squad on foot. `heal`: health a second at HQ; `rest`: anywhere else, once he and his squad have been out of combat for `quiet` seconds and are not suppressed. The faster one counts */
export const OFFICER = { hp: 220, heal: 10, rest: 3, quiet: 8, respawn: 6, takes: flesh() };
/** any player on foot */
export const PLAYER = { speed: 3.2, sprint: 1.35, aimSpeed: 0.55, moveSpread: 1.8, suppSpread: 1.6, hit: 0.7 };
