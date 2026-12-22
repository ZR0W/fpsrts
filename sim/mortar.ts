// How a mortar crew ranges in: wide at first, closer with every shell on the same place. Officers don't use this, they hit what they aim at.
import { clamp, MORTAR } from '../shared/defs.ts';
import type { Vec2 } from '../shared/world.ts';

/** the place a crew is shelling, how many shells of progress it has there, and for how long it could have fired and didn't */
export interface Ranged { x: number; z: number; n: number; quiet: number }
/** the share of a crew's progress that still counts at another spot */
const kept = (r: Ranged | null, p: Vec2) => (r ? clamp(1 - Math.hypot(p.x - r.x, p.z - r.z) / MORTAR.keep, 0, 1) : 0);
/** how much nearer a target counts because the crew has already ranged in around it: all of `stay` near the last shell's aim, nothing further off than `keep` */
export const favor = (r: Ranged | null, p: Vec2) => MORTAR.stay * kept(r, p);
/** the furthest off the next shell can land at this spot. It shrinks by the same share with each shell */
export function scatterAt(r: Ranged | null, p: Vec2) { const best = Math.max(0.1, MORTAR.best), first = Math.max(best, MORTAR.first); return first * (best / first) ** Math.min(1, (r ? r.n * kept(r, p) : 0) / MORTAR.shells); }
/** after a shell on this spot */
export const ranged = (r: Ranged | null, p: Vec2): Ranged => ({ x: p.x, z: p.z, n: Math.min(MORTAR.shells, (r ? r.n * kept(r, p) : 0) + 1), quiet: 0 });
