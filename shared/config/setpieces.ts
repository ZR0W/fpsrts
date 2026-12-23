// The Axis emplacements a map can have: a dug-in mortar, a lookout tower and a fuel and ammo dump. Where they stand is up to the map (MapDef.setpieces). And its bridges (MapDef.bridges).
// What each number means, and its limits: shared/tuning.ts.
import type { Damage } from '../defs.ts';
import type { Takes } from './units.ts';

/** a mortar team behind sandbags that never moves. It is out of action once its crew is dead */
export const MORTAR_PIT = { crew: 3 };
/** a wooden tower. `teams`: sniper teams on its platform when the match starts. Whoever is up there dies when it falls. They see and shoot over walls,
 *  and pay for it by hitting only `aim` times as often as on the ground: that makes a tower worth about two sniper teams on the ground where maps put it (tests/tower.test.ts) */
export const TOWER: { height: number; teams: number; aim: number; hp: number; takes: Takes } = { height: 6, teams: 2, aim: 0.7, hp: 320, takes: { bullet: 0, explosion: 1, piercing: 0.25 } };
/** Every bridge of a map. Bullets do nothing to it; explosions and anti-armor charges do all they can. Nearly as tough as a tank, but one satchel charge planted on it brings it down.
 *  Vehicles over the water fall with it. After that men wade there, and vehicles need another crossing */
export const BRIDGE: { hp: number; takes: Takes } = { hp: 1100, takes: { bullet: 0, explosion: 1, piercing: 1 } };
/** crates and fuel drums. `takes`: what hurts it. The rest is the blast when it goes up, which spares neither side */
export const DUMP: { hp: number; takes: Takes; dmg: Damage; radius: number; edge: number; reach: number; supp: number } = { hp: 220, takes: { bullet: 0.3, explosion: 1, piercing: 0.22 }, dmg: { bullet: 0, explosion: 260, piercing: 0 }, radius: 13, edge: 0.15, reach: 3, supp: 4 };
