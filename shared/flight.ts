// The flight of everything that is lobbed: grenades, smoke canisters and mortar shells. The server fires what this file works out,
// every page draws it in the air, and the aiming arc shows it beforehand, so what you aim with is what flies.
import { GRENADE, WEAP } from './defs.ts';
import { eyeHeight, mortarAim, throwAim, type Ctl } from './control.ts';
import type { Vec2, Vec3, World } from './world.ts';

/** a: where it leaves the hand or the tube, `up` metres above the ground. b: where it comes down. T: seconds until then. apex: how far it rises above the straight line.
 *  wall: it met a wall this many metres up, and spends the last so many seconds dropping to its foot */
export interface Shot { a: Vec2; b: Vec2; T: number; apex: number; up: number; wall?: [metres: number, seconds: number] }
/** what a shell lands on: the ground, the water, or a tower's platform */
const floor = (world: World, x: number, z: number) => Math.max(world.stand(x, z), world.surface(x, z));
/** a point ahead of a man, to his right and `h` above the ground he stands on */
function from(world: World, p: Vec2, yaw: number, ahead: number, right: number, h: number) {
  const s = Math.sin(yaw), c = Math.cos(yaw), a = { x: p.x + s * ahead - c * right, z: p.z + c * ahead + s * right }; return { a, up: world.ground(p.x, p.z) + h - world.ground(a.x, a.z) };
}
/** A grenade or canister thrown now. The curve is worked out from the eye (throwAim) and drawn from the right hand, a foot away from it */
export function thrownShot(c: Ctl, world: World): Shot {
  const { x, z, T, wall } = throwAim(c, world), drop = Math.sqrt(2 * wall / GRENADE.fall);
  return { ...from(world, c, c.yaw, 0.3, 0.3, eyeHeight(c) - 0.3), b: { x, z }, T: T + drop, apex: GRENADE.fall * T * T / 8, ...(wall > 0 && { wall: [wall, drop] }) };
}
/** A mortar shell to a spot. It goes over everything: no wall or hill stops it on the way */
export function mortarShot(p: Vec2, b: Vec2, world: World): Shot {
  const d = Math.hypot(b.x - p.x, b.z - p.z); return { ...from(world, p, Math.atan2(b.x - p.x, b.z - p.z), 1, 0.12, 1.2), b, T: 1.3 + d / 28, apex: 6 + d * 0.35 };
}
/** what would fly if he fired now, or null if his weapon isn't one that is lobbed or he has none left */
export function aimedShot(c: Ctl, world: World): Shot | null {
  return c.drive ? null : c.wpn === 'mortar' ? mortarShot(c, mortarAim(c), world) : (c.wpn === 'grenade' || c.wpn === 'smoke') && c.ammo[c.wpn] > 0 && WEAP[c.wpn].mag > 0 ? thrownShot(c, world) : null;
}

/** the same with heights above sea level, worked out once a flight. hit: where the curve ends, `wall` above the floor. curve: seconds until then */
export interface Path { a: Vec3; b: Vec3; T: number; apex: number; wall: number; curve: number }
export function pathOf(s: Shot, world: World): Path {
  return { a: { ...s.a, y: world.ground(s.a.x, s.a.z) + s.up }, b: { ...s.b, y: floor(world, s.b.x, s.b.z) }, T: s.T, apex: s.apex, wall: s.wall?.[0] ?? 0, curve: s.T - (s.wall?.[1] ?? 0) };
}
/** where it is after t seconds */
export function alongPath(p: Path, t: number, out: Vec3): Vec3 {
  const u = Math.min(1, t / p.curve), k = p.wall && t > p.curve ? (t - p.curve) / (p.T - p.curve) : 0;
  out.x = p.a.x + (p.b.x - p.a.x) * u; out.z = p.a.z + (p.b.z - p.a.z) * u;
  out.y = p.a.y + (p.b.y + p.wall - p.a.y) * u + 4 * p.apex * u * (1 - u) - p.wall * k * k; return out;
}
