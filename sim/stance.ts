// How a man stands, lies or runs, and what that does to the bullets that come his way. The numbers: RECEIVED in shared/config/rules.ts.
import { CROUCH, PINNED, PRONE, RECEIVED, TYPES, WADE } from '../shared/defs.ts';
import { lowOf, type Low } from '../shared/stance.ts';
import { rayPost, type Vec2, type Vec3, type World } from '../shared/world.ts';
import type { Game, Soldier, Squad } from './game.ts';

/** Under enough fire to throw itself to the ground: its meter is above what its nerve takes. A retreating squad keeps running, which is up to the caller */
export const suppressed = (sq: Squad | null) => { if (!sq) return false; const { nerve: n, vehicle } = TYPES[sq.type]; return sq.supp > (vehicle ? n.suppressed : Math.min(n.suppressed, n.pinned)) * (sq.shook ? PINNED.hold : 1); };
/** too much of it to go on. Vehicles never are, nor is a squad that retreats */
export const stuck = (sq: Squad | null) => !!sq && !TYPES[sq.type].vehicle && sq.supp > TYPES[sq.type].nerve.pinned * (sq.shook === 2 ? PINNED.hold : 1) && sq.order.k !== 'retreat';

const retreats = (s: Soldier) => s.sq?.order.k === 'retreat';
/** Everything asks this: what he counts as, how tall he is to a shot, and how others see him. Suppressed and pinned men throw themselves to the ground, except those who
 *  retreat or stand in water. A player chooses for himself; stepStance() throws him down when he is pinned */
export function lowBody(w: World, s: Soldier): Low {
  if (s.vehicle || !s.alive) return 0; if (s.ctl) return lowOf(s.ctl.c);
  return suppressed(s.sq) && !retreats(s) && !w.wading(s.x, s.z) ? 2 : 0;
}
export const heightOf = (low: Low) => (low === 2 ? PRONE.height : low ? CROUCH.height : 1.9);

/** Is his cover between him and a gun `up` metres above the ground there? A low wall covers him only from its far side, and not from so high up that all of him shows over it. Everything else covers him from all sides */
export function coverFrom(g: Game, s: Soldier, from: Vec2, up: number) {
  const c = s.vehicle ? null : g.cover(s.x, s.z, s.team); return c === 'wall' && !g.world.lowWall(from.x, from.z, s.x, s.z, up, 0.4) ? null : c;
}
/** the share of a bullet's damage he receives from a gun there */
export function received(g: Game, s: Soldier, from: Vec2, up: number) {
  const R = RECEIVED, wet = !s.vehicle && g.world.wading(s.x, s.z), low = lowBody(g.world, s);
  const k = retreats(s) ? R.retreat : low === 2 && !wet ? R.prone : low === 1 && !wet ? R.crouch : s.moving ? R.moving : R.still; if (wet) return k * WADE.hit;
  const c = coverFrom(g, s, from, up); return k * (!c ? 1 : c === 'house' ? R.house : c === 'grass' ? R.grass : R.wall);
}

/** where a man is, or was: how low, and which way his head points if he lies */
export interface Pose extends Vec2 { low: Low; yaw: number }
/** How far along a ray a man on foot is hit, or -1. Somebody on the ground is a low row from his head, at his place, back to his shins, just as he is drawn */
export function rayMan(w: World, o: Vec3, d: Vec3, q: Pose, r: number) {
  const h = heightOf(q.low); let best = rayPost(o, d, q.x, q.z, r, h, w.stand(q.x, q.z)); if (q.low < 2) return best;
  for (const back of [0.55, 1.1]) { const x = q.x - Math.sin(q.yaw) * back, z = q.z - Math.cos(q.yaw) * back, t = rayPost(o, d, x, z, r, h, w.stand(x, z)); if (t >= 0 && (best < 0 || t < best) && w.clearPath(q.x, q.z, x, z, 0)) best = t; }
  return best;
}
