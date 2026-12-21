// The commander's rally point: where newly built squads walk to. It decides where the point may stand and spreads the
// squads round it. No random numbers here: a match in which nobody sets one replays exactly as it did without this file.
import { clamp, dd2, HQ_GUN, other, TAU, TYPES, vehicleOf, type Team } from '../shared/defs.ts';
import type { Vec2 } from '../shared/world.ts';
import type { Game, Squad } from './game.ts';

/** metres the point may be moved to a spot men can reach; further away it is refused instead */
const MOST = 12;
/** metres between squads: a rifle squad stands about 9 m wide */
const GAP = 8, NEAR = 6;
const MAN = 0.8; // the room findPath() keeps between men and walls

const gap = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.z - b.z);
/** places on rings round a spot, the nearest first */
const rings = (p: Vec2, step: number, most: number): Vec2[] => { const out: Vec2[] = []; for (let r = step; r <= most; r += step) { const n = Math.max(6, Math.round(TAU * r / step)); for (let i = 0; i < n; i++) out.push({ x: p.x + Math.sin(i / n * TAU) * r, z: p.z + Math.cos(i / n * TAU) * r }); } return out; };
/** in reach of the guns at the enemy's HQ */
const gunned = (g: Game, t: Team, p: Vec2) => { const h = g.world.map.hq[other(t)]; return dd2(p.x, p.z, h.x, h.z) < (h.r + HQ_GUN.reach) ** 2; };
/** somewhere to stand: on the map, dry, out of the guns' reach and `r` metres from anything solid */
function free(g: Game, t: Team, p: Vec2, r: number) { const W = g.world; return Math.abs(p.x) <= W.hx - 2 && Math.abs(p.z) <= W.hz - 2 && !W.wading(p.x, p.z) && !gunned(g, t, p) && W.clearPath(p.x, p.z, p.x, p.z, r); }
/** where somebody walking there from HQ ends up: there, or as close as he can get */
function arrive(g: Game, t: Team, p: Vec2, r?: number): Vec2 { return g.world.findPath(g.hqX(t, 8), g.world.map.hq[t].z, p.x, p.z, r).at(-1)!; }

/** Sets the point, or takes it away with null. It moves a little if men can't stand exactly there. Returns what to tell the commander: why it was refused, or that it was moved */
export function setRally(g: Game, t: Team, at: Vec2 | null): string | null {
  const tm = g.teams[t], W = g.world; if (!at) { tm.rally = null; return null; }
  const want = { x: clamp(at.x, -W.hx + 2, W.hx - 2), z: clamp(at.z, -W.hz + 2, W.hz - 2) }; if (gunned(g, t, want)) return 'Too close to the enemy HQ: its guns would kill new squads';
  let spot: Vec2 | null = arrive(g, t, want);
  if (!free(g, t, spot, MAN - 0.05)) { let tries = 8; const from = spot; spot = null; for (const p of rings(from, 2, MOST)) { if (!free(g, t, p, MAN)) continue; if (gap(arrive(g, t, p), p) < 0.5) { spot = p; break; } if (!--tries) break; } } // in a river: the nearest bank
  if (!spot || gap(spot, want) > MOST) return "New squads can't get there: choose another spot for the rally point";
  tm.rally = spot; return gap(spot, want) > 1.5 ? 'Rally point moved to the nearest spot your men can reach' : null;
}

/** Where a new squad goes: the point itself, or the first place round it where no other squad stands or is heading. Vehicles, which can't go everywhere men can, gather as close to it as they get */
export function rallyPlace(g: Game, sq: Squad): Vec2 {
  const t = sq.team, W = g.world, body = vehicleOf(TYPES[sq.type].weapon)?.r, r = body ? body + 0.1 : MAN, hub = arrive(g, t, g.teams[t].rally!, body);
  const others = g.squadsOf(t).filter(q => q !== sq).map(q => (q.order.k === 'move' || q.order.k === 'amove' ? q.order : { x: q.cx, z: q.cz })), taken = (p: Vec2) => others.some(o => gap(o, p) < NEAR);
  if (!taken(hub)) return hub;
  const spots = rings(hub, GAP, GAP * 4).filter(p => free(g, t, p, r) && !taken(p) && !(body && W.houseAt(p.x, p.z)));
  const dry = (p: Vec2) => [0.25, 0.5, 0.75].every(k => !W.wading(hub.x + (p.x - hub.x) * k, hub.z + (p.z - hub.z) * k)), beside = spots.find(p => W.clearPath(hub.x, hub.z, p.x, p.z, r) && dry(p)); if (beside) return beside;
  for (const p of spots.slice(0, 6)) if (gap(arrive(g, t, p, body), p) < 0.5) return p; // round a corner
  return hub;
}
