// How a hit hurts. Every weapon has three damage numbers, for bullets, explosions and anti-armor charges, and any of them can
// be 0. Every unit, wall and set piece has a `takes`: the share of each that gets through. What a weapon does to
// something is each number times its share, added up.
//   bullet, piercing  only for what is hit directly
//   explosion         for everything within the weapon's `radius`, less further out. Whatever is hit directly gets all of it.
//                     With a radius of 0 only what is hit directly feels it
// What is hit directly: a bullet, rocket or tank shell stops at it. Mortar shells, grenades, satchel charges and bombs just
// land somewhere: they hit whoever and whatever is on that very spot, and vehicles whose hull is within `reach` metres.
import type { DamageKind } from './defs.ts';

/** damage of each kind, or the share of each kind that gets through */
export type Damage = Record<DamageKind, number>;
/** what is left of a hit after armor. `bullets`: the share of the bullet damage he receives as he stands, lies or runs, `others`: of everything else */
export const hurt = (d: Damage, takes: Damage, bullets = 1, others = 1) => d.bullet * takes.bullet * bullets + (d.explosion * takes.explosion + d.piercing * takes.piercing) * others;
export const total = (d: Damage) => d.bullet + d.explosion + d.piercing;
/** the share of this weapon's harm that gets through; a weapon that does none counts as bullets */
export const share = (d: Damage, takes: Damage) => (total(d) > 0 ? hurt(d, takes) / total(d) : takes.bullet);
/** the parts of a hit: `direct` for bullets and anti-armor, `blast` for the explosion */
export const parts = (d: Damage, direct: number, blast: number): Damage => ({ bullet: d.bullet * direct, explosion: d.explosion * blast, piercing: d.piercing * direct });
