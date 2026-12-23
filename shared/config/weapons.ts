// Every weapon. Change a number, start the game again, and it counts for everyone. The host can also try values out
// during a match: see "Edit unit stats" under cheats. What each number means, and its limits: shared/tuning.ts.
import type { Damage, WeaponKey } from '../defs.ts';

// dmg          damage of each kind, in any mix. Bullet and anti-armor (piercing) damage hurts only what is hit directly, explosion
//              damage everything within `radius`. A unit's `takes` in units.ts says what share of each kind gets through, and RECEIVED
//              in rules.ts what share of a bullet's damage a target receives: a man standing still gets 60% of the number here
// radius, edge the explosion: how far it reaches, and the share of it left at the very edge. Without explosion damage they do nothing
// reach        for what lands instead of hitting something: vehicles whose hull is this near (metres) get the bullet and anti-armor damage too
// range, min   metres at which the computer's men open fire
// acc, accFar  chance to hit for the computer's men, whatever the target does: up close, and the share of it left at full range
// miss, missPer  how far off the computer's rockets and tank shells land: metres, plus metres for each metre of distance. A mortar's: MORTAR in rules.ts
// fallFrom, fallTo, fallMin  bullets do full damage up to `fallFrom` metres, dropping to `fallMin` of it at `fallTo`
// rof          shots a second. crewGap: seconds between shots of a computer crew, where that differs
// mag, reload  shots before reloading, and the seconds that takes
// spread, adsSpread, kick, auto, scope  a player's own gun: scatter (radians), share of it left when aiming, recoil, full auto, zoom
// gone         metres after which a bullet vanishes: it hurts and suppresses nobody beyond that, whoever fired it
// moveMiss     how many times as far off shells land while the vehicle that fires them is moving; for a player also while its hull turns
// supp         how much one shot suppresses up close, or an explosion in its middle (one squad feels it once, however many men it catches). suppFar: the share of a
//              shot's left at `range`: it falls in a straight line up to there, and stays the same from there to `gone`. All fire adds up on one meter: see PINNED in rules.ts. setup: seconds to set up. speed: metres a second, for rockets and shells
export interface WeaponDef {
  name: string; dmg: Damage; range: number; min?: number; acc: number; accFar?: number; miss?: number; missPer?: number;
  fallFrom?: number; fallTo?: number; fallMin?: number; radius?: number; edge?: number; reach?: number; rof: number; crewGap?: number; mag: number; reload: number;
  supp: number; suppFar?: number; gone?: number; moveMiss?: number; setup?: number; speed?: number; spread: number; adsSpread?: number; kick: number; auto: boolean; scope?: [number, number];
}
export const WEAP: Record<WeaponKey, WeaponDef> = {
  rifle: {
    name: 'Rifle', dmg: { bullet: 40, explosion: 0, piercing: 0 }, range: 28, acc: 0.79, accFar: 0.55, fallFrom: 15, fallTo: 45, fallMin: 0.3, radius: 2.5, edge: 0.2,
    rof: 0.8, mag: 5, reload: 2.2, supp: 0.055, suppFar: 0.4, gone: 55, spread: 0.003, adsSpread: 0.3, kick: 0.05, auto: false,
  },
  hmg: {
    name: 'Heavy MG', dmg: { bullet: 16, explosion: 0, piercing: 0 }, range: 36, acc: 0.54, accFar: 0.55, fallFrom: 18, fallTo: 52, fallMin: 0.3, radius: 2.5, edge: 0.2,
    rof: 9, mag: 100, reload: 4.5, supp: 0.28, suppFar: 0.36, gone: 60, setup: 2.2, spread: 0.012, adsSpread: 0.3, kick: 0.006, auto: true,
  },
  jeepmg: {
    name: 'Mounted MG', dmg: { bullet: 10, explosion: 0, piercing: 0 }, range: 26, acc: 0.5, accFar: 0.55, fallFrom: 14, fallTo: 42, fallMin: 0.3, radius: 2.5, edge: 0.2,
    rof: 7, mag: 60, reload: 3, supp: 0.12, suppFar: 0.4, gone: 50, spread: 0.02, adsSpread: 0.3, kick: 0, auto: true,
  },
  sniper: {
    name: 'Sniper rifle', dmg: { bullet: 170, explosion: 0, piercing: 0 }, range: 55, acc: 0.95, accFar: 0.55, fallFrom: 45, fallTo: 80, fallMin: 0.5, radius: 2.5, edge: 0.2,
    rof: 0.5, mag: 5, reload: 3.2, supp: 0.5, suppFar: 0.5, gone: 90, spread: 0.035, adsSpread: 0.01, kick: 0.06, auto: false, scope: [2, 8],
  },
  mortar: {
    name: 'Mortar', dmg: { bullet: 0, explosion: 95, piercing: 0 }, range: 60, min: 14, acc: 0, radius: 5.5, edge: 0.2, reach: 0,
    rof: 0.3, crewGap: 5.5, mag: 1, reload: 3, supp: 2, setup: 2, spread: 0, kick: 0.08, auto: false,
  },
  grenade: { // mag: how many an officer carries. They come back one at a time: see GRENADE in rules.ts
    name: 'Grenades', dmg: { bullet: 0, explosion: 80, piercing: 0 }, range: 30, acc: 0, radius: 4.5, edge: 0.2, reach: 0,
    rof: 1.2, mag: 2, reload: 0, supp: 2, spread: 0, kick: 0.02, auto: false,
  },
  smoke: { // hurts nobody; mag works as for grenades: see SMOKE in rules.ts
    name: 'Smoke canisters', dmg: { bullet: 0, explosion: 0, piercing: 0 }, range: 0, acc: 0,
    rof: 1.2, mag: 2, reload: 0, supp: 0, spread: 0, kick: 0.02, auto: false,
  },
  satchel: { // an officer's: see SATCHEL in rules.ts. Nobody is spared, friends included
    name: 'Satchel charge', dmg: { bullet: 0, explosion: 400, piercing: 1360 }, range: 0, acc: 0, radius: 7, edge: 0.15, reach: 3.5,
    rof: 1, mag: 1, reload: 0, supp: 4, spread: 0, kick: 0, auto: false,
  },
  bazooka: {
    name: 'Bazooka', dmg: { bullet: 0, explosion: 0, piercing: 360 }, range: 32, acc: 0, miss: 0.3, missPer: 0.025, radius: 2.5, edge: 0.2,
    rof: 1, mag: 1, reload: 5.5, supp: 1, setup: 1.2, speed: 42, spread: 0.006, adsSpread: 0.3, kick: 0.05, auto: false,
  },
  cannon: {
    name: 'Tank gun', dmg: { bullet: 0, explosion: 140, piercing: 350 }, range: 40, acc: 0, miss: 0.5, missPer: 0.06, moveMiss: 3, radius: 7, edge: 0.2,
    rof: 1, mag: 1, reload: 5, supp: 2, speed: 75, spread: 0.012, adsSpread: 0.3, kick: 0.03, auto: false,
  },
  binoc: { name: 'Binoculars', dmg: { bullet: 0, explosion: 0, piercing: 0 }, range: 0, acc: 0, rof: 1, mag: 0, reload: 0, supp: 0, spread: 0, kick: 0, auto: false, scope: [3, 10] },
  truck: { name: 'Supply truck', dmg: { bullet: 0, explosion: 0, piercing: 0 }, range: 0, acc: 0, rof: 1, mag: 0, reload: 0, supp: 0, spread: 0, kick: 0, auto: false }, // unarmed
  revolver: { // an officer's own: hits hard up close and hardly at all further off. `range` and `acc` count only while no player is moving him
    name: 'Revolver', dmg: { bullet: 60, explosion: 0, piercing: 0 }, range: 18, acc: 0.6, accFar: 0.5, fallFrom: 10, fallTo: 30, fallMin: 0.25, radius: 2.5, edge: 0.2,
    rof: 1.4, mag: 6, reload: 2.6, supp: 0.08, suppFar: 0.4, gone: 45, spread: 0.016, adsSpread: 0.3, kick: 0.045, auto: false,
  },
  srifle: { // the other men of a crew carry this one or the next, turn and turn about: about half as good as the riflemen's
    name: 'Support rifle', dmg: { bullet: 20, explosion: 0, piercing: 0 }, range: 22, acc: 0.4, accFar: 0.55, fallFrom: 12, fallTo: 35, fallMin: 0.3, radius: 2.5, edge: 0.2,
    rof: 0.8, mag: 5, reload: 2.2, supp: 0.028, suppFar: 0.4, gone: 45, spread: 0.006, adsSpread: 0.3, kick: 0.05, auto: false,
  },
  ssmg: { // slow for a submachine gun, or it would beat the rifle
    name: 'Support SMG', dmg: { bullet: 7, explosion: 0, piercing: 0 }, range: 13, acc: 0.33, accFar: 0.55, fallFrom: 7, fallTo: 22, fallMin: 0.3, radius: 2.5, edge: 0.2,
    rof: 3, mag: 20, reload: 3, supp: 0.015, suppFar: 0.4, gone: 30, spread: 0.04, adsSpread: 0.3, kick: 0.012, auto: true,
  },
};
