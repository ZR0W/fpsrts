// Every weapon. Change a number, start the game again, and it counts for everyone. The host can also try values out
// during a match: see "Edit unit stats" under cheats. What each number means, and its limits: shared/tuning.ts.
import type { DamageKind, WeaponKey } from '../defs.ts';

// kind         how it hurts: a unit's `takes` in units.ts says what share of each kind gets through
// range, min   metres at which the computer's men open fire
// acc, accFar  chance to hit for the computer's men: up close, and the share of it left at full range
// miss, missPer  how far off the computer's rockets and tank shells land: metres, plus metres for each metre of distance. A mortar's: MORTAR in rules.ts
// fallFrom, fallTo, fallMin  bullets do full damage up to `fallFrom` metres, dropping to `fallMin` of it at `fallTo`
// radius, edge blasts: how far they reach, and the share of the damage left at the very edge
// av           damage multiplier against vehicles
// rof          shots a second. crewGap: seconds between shots of a computer crew, where that differs
// mag, reload  shots before reloading, and the seconds that takes
// spread, adsSpread, kick, auto, scope  a player's own gun: scatter (radians), share of it left when aiming, recoil, full auto, zoom
// supp         how much one shot suppresses. setup: seconds to set up. speed: metres a second, for rockets and shells
export interface WeaponDef {
  name: string; kind: DamageKind; dmg: number; range: number; min?: number; acc: number; accFar?: number; miss?: number; missPer?: number;
  fallFrom?: number; fallTo?: number; fallMin?: number; radius?: number; edge?: number; av?: number; rof: number; crewGap?: number; mag: number; reload: number;
  supp: number; setup?: number; speed?: number; spread: number; adsSpread?: number; kick: number; auto: boolean; scope?: [number, number];
}
export const WEAP: Record<WeaponKey, WeaponDef> = {
  rifle: {
    name: 'Rifle', kind: 'bullet', dmg: 40, range: 38, acc: 0.55, accFar: 0.55, fallFrom: 60.8, fallTo: 60.8, fallMin: 0.6,
    rof: 0.8, mag: 5, reload: 2.2, supp: 0.04, spread: 0.003, adsSpread: 0.3, kick: 0.05, auto: false,
  },
  smg: {
    name: 'Submachine gun', kind: 'bullet', dmg: 14, range: 20, acc: 0.5, accFar: 0.55, fallFrom: 32, fallTo: 32, fallMin: 0.6,
    rof: 10, mag: 30, reload: 2, supp: 0.03, spread: 0.03, adsSpread: 0.3, kick: 0.012, auto: true,
  },
  hmg: {
    name: 'Heavy MG', kind: 'bullet', dmg: 16, range: 48, acc: 0.38, accFar: 0.55, fallFrom: 76.8, fallTo: 76.8, fallMin: 0.6,
    rof: 9, mag: 100, reload: 4.5, supp: 0.3, setup: 2.2, spread: 0.012, adsSpread: 0.3, kick: 0.006, auto: true,
  },
  jeepmg: {
    name: 'Mounted MG', kind: 'bullet', dmg: 10, range: 34, acc: 0.35, accFar: 0.55, fallFrom: 54.4, fallTo: 54.4, fallMin: 0.6,
    rof: 7, mag: 60, reload: 3, supp: 0.09, spread: 0.02, adsSpread: 0.3, kick: 0, auto: true,
  },
  sniper: {
    name: 'Sniper rifle', kind: 'bullet', dmg: 170, range: 75, acc: 0.8, accFar: 0.55, fallFrom: 120, fallTo: 120, fallMin: 0.6,
    rof: 0.5, mag: 5, reload: 3.2, supp: 0.5, spread: 0.035, adsSpread: 0.01, kick: 0.06, auto: false, scope: [2, 8],
  },
  mortar: {
    name: 'Mortar', kind: 'explosion', dmg: 95, range: 75, min: 14, acc: 0, radius: 5.5, edge: 0.2,
    rof: 0.3, crewGap: 5.5, mag: 1, reload: 3, supp: 1, setup: 2, spread: 0, kick: 0.08, auto: false,
  },
  grenade: { // mag: how many an officer carries. They come back one at a time: see GRENADE in rules.ts
    name: 'Grenades', kind: 'explosion', dmg: 80, range: 30, acc: 0, radius: 4.5, edge: 0.2,
    rof: 1.2, mag: 2, reload: 0, supp: 1, spread: 0, kick: 0.02, auto: false,
  },
  smoke: { // hurts nobody; mag works as for grenades: see SMOKE in rules.ts
    name: 'Smoke canisters', kind: 'explosion', dmg: 0, range: 0, acc: 0,
    rof: 1.2, mag: 2, reload: 0, supp: 0, spread: 0, kick: 0.02, auto: false,
  },
  satchel: { // an officer's: see SATCHEL in rules.ts. Its owner is not spared
    name: 'Satchel charge', kind: 'piercing', dmg: 400, range: 0, acc: 0, radius: 7, edge: 0.15, av: 3.5,
    rof: 1, mag: 1, reload: 0, supp: 1, spread: 0, kick: 0, auto: false,
  },
  bazooka: {
    name: 'Bazooka', kind: 'piercing', dmg: 90, range: 45, acc: 0, miss: 0.3, missPer: 0.025, radius: 2.5, edge: 0.2, av: 4,
    rof: 1, mag: 1, reload: 5.5, supp: 1, setup: 1.2, speed: 42, spread: 0.006, adsSpread: 0.3, kick: 0.05, auto: false,
  },
  cannon: {
    name: 'Tank gun', kind: 'piercing', dmg: 140, range: 55, acc: 0, miss: 0.3, missPer: 0.025, radius: 7, edge: 0.2, av: 2.5,
    rof: 1, mag: 1, reload: 5, supp: 1, speed: 75, spread: 0.003, adsSpread: 0.3, kick: 0.03, auto: false,
  },
  binoc: { name: 'Binoculars', kind: 'bullet', dmg: 0, range: 0, acc: 0, rof: 1, mag: 0, reload: 0, supp: 0, spread: 0, kick: 0, auto: false, scope: [3, 10] },
  truck: { name: 'Supply truck', kind: 'bullet', dmg: 0, range: 0, acc: 0, rof: 1, mag: 0, reload: 0, supp: 0, spread: 0, kick: 0, auto: false }, // unarmed
};
