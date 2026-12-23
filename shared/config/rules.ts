// The rules of combat and the economy: cover, suppression, healing, manpower, the airstrike and the supply truck.
// What each number means, and its limits: shared/tuning.ts.
import type { Takes } from './units.ts';

/** What the target's state does to a bullet that hits: the share of its damage he receives, whoever fired it. Explosions and anti-armor damage don't ask.
 *  Lying down counts whether he crawls or not, crouching whether he walks or not. Then his cover, if it is between him and the gun: `wall` is a low wall, sandbags,
 *  a wood or a friendly vehicle beside him, `house` one that still has its roof, `grass` tall grass. Vehicles are only still, moving or retreating */
export const RECEIVED = { still: 0.6, moving: 0.5, crouch: 0.45, prone: 0.3, retreat: 0.3, wall: 0.5, house: 0.4, grass: 0.65 };
/** How often the computer's shots hit is up to the shooter: his weapon's accuracy, times these, and never above `most`. `vary`: every hit does up to this much more or less damage.
 *  `retreatDmg`: the share of blast and anti-armor damage a retreating squad takes; for bullets see RECEIVED */
export const COMBAT = { vary: 0.2, most: 0.95, atVehicle: 1.25, fromMovingVehicle: 0.75, retreatDmg: 0.5 };
/** Walls, sandbags and window sills that can break. `takes`: the share of each kind of damage that wears them down. The piece hit directly gets the full hit, those around it the explosion */
export const WALLS: { takes: Takes } = { takes: { bullet: 0, explosion: 1.5, piercing: 0.375 } };
/** in cover, blasts do this much less harm; for bullets see RECEIVED. `vehicle`: metres from a friendly vehicle that count as cover */
export const COVER = { blast: 0.75, houseBlast: 0.6, vehicle: 4 };
/** Every squad has one meter, and every shot and explosion that comes its way adds to it, whatever fired it: `supp` in weapons.ts says how much, `nerve` in units.ts divides it by the squad's
 *  `resist` and says how high the meter is when the squad counts as suppressed or pinned. It loses the share `fade` of itself a second, so steady fire settles at what comes in a second ÷ `fade`.
 *  It is over once the meter has sunk to `hold` times that height, so that nobody jumps up and down between two rounds.
 *  Suppressed men throw themselves to the ground. That protects them as lying down protects anybody, and no further. `aim`: how often their own shots still hit, so that a machine gun
 *  holds off a squad it no longer kills. `move`, `walk`: pace of a squad, and of a player. Bazooka and mortar crews reload at `reload` times the speed and scatter `wild` times as wide */
export const PINNED = { fade: 0.4, hold: 0.85, aim: 0.17, move: 0.8, walk: 0.7, reload: 0.5, wild: 2.5 };
/** Pinned squads cannot advance (retreat still works) and the computer's men stop shooting; a player is thrown to the ground and only crawls, at `crawl` times his pace unless crawling is slower anyway, and can still shoot. Vehicles are never pinned.
 *  `most`: where the meter ends, the same for all weapons, low enough to get over soon. Each HMG round shakes every enemy squad within `near` metres of where it lands */
export const STUCK = { most: 4.5, crawl: 0.35, near: 8 };
/** A mortar crew ranges in. Its first shell on a place lands up to `first` metres off, and `shells` shells later up to `best` metres; an officer's shells land exactly where he aims.
 *  A place is not a man: when the aim moves, it keeps the share of its progress that is left of `keep` metres. A target near the place counts as `stay` metres nearer, so the crew does not hop between two squads.
 *  Moving, packing up, or `quiet` seconds ready to fire without firing, and it starts again */
export const MORTAR = { first: 12, best: 2, shells: 5, keep: 16, stay: 12, quiet: 12 };
/** A set-up HMG fires only `arc` radians to either side of where it was laid. A computer crew with enemies only outside that waits `wait` seconds, then
 *  spends `pack` seconds packing up before it sets up again facing them. After `calm` quiet seconds it turns back to the way it was told to face */
export const HMG = { arc: 0.42, wait: 1, pack: 1.4, calm: 5 };
/** What a player who leads a squad on foot changes, besides his own aim. Riflemen: his men fire on while pinned, and when suppressed hit `aim` times as often as usual instead of PINNED.aim.
 *  HMG: he sets up or packs in within `setup` seconds instead of 1.4, and covers `arc` radians to either side instead of HMG.arc. Sniper: the computer hits him `hidden` times as often instead of PLAYER.hit.
 *  Bazooka: he reloads `load` times as fast, which makes 3.9 s of 5.5.
 *  Every squad on foot, himself and other officers in it included, is better while he leads: the computer's bullets hit it `hit` times as often, it receives `taken` times the damage of every
 *  kind from everybody, and goes `pace` times as fast. Those three are a buff on the squad's own numbers: sim/buffs.ts. Jeeps and tanks gain nothing. The other rules are in shared/lead.ts and sim/lead.ts */
export const LEAD = { aim: 0.4, setup: 0.8, arc: 0.56, hidden: 0.45, load: 1.41, hit: 0.75, taken: 1, pace: 1.15 };
/** an officer's grenades. `again`: seconds until a thrown one is replaced; `speed`, `fall`, `lift`: how it flies, and how far above the sight it is thrown (radians) */
export const GRENADE = { again: 12, speed: 18, fall: 12, lift: 0.22 };
/** An officer's smoke canisters, thrown like a grenade. Where one lands it marks a confirmed target. `again`: seconds until a thrown one is replaced; `last`: seconds it smokes */
export const SMOKE = { again: 30, last: 45 };
/** Fire from above needs someone on the ground: it may only be aimed within `radius` metres of a confirmed target, which is an officer's smoke or an officer's ping.
 *  A side without human officers confirms with its squads instead, once they have watched an enemy for `aiSpot` seconds */
export const FIRE = { radius: 25, aiSpot: 4 };
/** An officer's satchel charge, one at a time. `plant`: seconds of holding still to plant it; `again`: seconds from one going off until the next can be planted */
export const SATCHEL = { plant: 2, again: 45 };
/** A player ducking. `speed`: pace; `eye`: height of his eyes, below the 1.15 m low walls; `height`: how tall he is to a shot;
 *  `time`: seconds that getting down or up takes. The gun waits that long, so nobody shoots from a height he is not at yet */
export const CROUCH = { time: 0.2, speed: 0.5, eye: 1, height: 1.15 };
/** Lying down. `down`, `up`: seconds it takes a player, who can't fire meanwhile; `speed`: his pace crawling; `eye`: height of his eyes; `height`: how tall anybody on the ground is to a shot, suppressed men too */
export const PRONE = { down: 0.8, up: 1, speed: 0.25, eye: 0.35, height: 0.55 };
/** Slopes. Pace drops by `up` for each metre climbed in a metre walked, but not below `least`, and rises by `down` for each metre going down, up to `most` */
export const SLOPE = { up: 1.8, down: 0.9, least: 0.35, most: 1.3 };
/** pace on each kind of ground, next to open ground. A bridge is a road; woods count as tall grass */
export const GROUND = { men: { road: 1.15, grass: 0.8, sand: 0.65 }, vehicle: { road: 1.3, grass: 0.6, sand: 0.5 } };
/** pace through barbed wire, for men, for wheels (Jeep, supply truck) and for a tank's tracks, next to open ground */
export const WIRE = { men: 0.25, wheels: 0.3, tracks: 0.85 };
/** `hit`: men in water receive this much more of a bullet's damage. They have no cover, and can neither duck nor lie down; `body`: how wide they are for a player's bullets, against 0.38 m on land */
export const WADE = { hit: 1.5, body: 0.6 };
/** metres at which a man, or a sniper, uncovers the map for his side */
export const SIGHT = { man: 36, sniper: 55 };
/** What an officer sees with his own eyes, in metres. The fog begins at `fog` and hides everything from `eye` on; through a scope or binoculars from `scoped` on, and it begins later in proportion.
 *  The server sends him nobody beyond that, and binoculars ping no further. The commander's view has nothing to do with it */
export const VIEW = { fog: 20, eye: 110, scoped: 170 };
/** `retreat`: how much faster than usual a retreating squad runs, however hard it is being shot at */
export const SQUAD = { retreat: 1.5, reinforceCost: 30, /** seconds at HQ for each man */ reinforceTime: 4, /** health a second at HQ */ heal: 8 };
/** vehicles mend themselves at `rate` health a second, `after` seconds without fighting */
export const REPAIR = { after: 8, rate: 14 };
/** the guns that protect each HQ. A man who stands still receives 28 of their damage */
export const HQ_GUN = { dmg: { bullet: 46.7, explosion: 0, piercing: 0 }, radius: 2.5, edge: 0.2, acc: 0.75, gap: 0.45, reach: 6 };
/** manpower: at the start, the most a side can save up, a minute for nothing, a minute for each sector. `cap`: squads a side. `capture`: points a second towards 100 for one squad */
export const ECONOMY = { start: 400, most: 1500, base: 225, sector: 28, cap: 12, capture: 7 };
/** The supply truck of the side named in the map. The first comes after `first` seconds, the next `again` seconds after one is lost. Friends within `near` metres fire and reload
 *  `rate` times as fast, and every `every` seconds one of their squads gets a man back for nothing. Its medics heal men in the
 *  circle by `heal` health a second, `quiet` seconds after anybody in their squad last fired or was hit, and never while it is suppressed. Whoever destroys it gains `loot` manpower */
export const SUPPLY = { first: 120, again: 150, near: 25, rate: 1.35, every: 10, heal: 5, quiet: 6, loot: 300 };
/** the commander's airstrike: bombs along a strip `len` by `wid` metres, `delay` seconds after the call. A bomb's anti-armor damage counts for vehicles whose hull is within `reach` metres */
export const STRIKE = { cost: 200, cd: 75, first: 60, delay: 6, len: 40, wid: 11, bombs: 12, gap: 0.11, dmg: { bullet: 0, explosion: 170, piercing: 391 }, radius: 7.5, edge: 0.2, reach: 3.3, /** suppression from each bomb, see weapons.ts */ supp: 2.5 };
