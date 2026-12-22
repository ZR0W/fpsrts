// An officer's satchel charge on the ground. stepControl() counts the seconds of planting and the wait for the next one, and
// Ctl.laid says that his is lying somewhere; where it lies, and who may know that, is kept here.
import { SATCHEL, sightOf, WEAP, type Team } from '../shared/defs.ts';
import type { Game, Player } from './game.ts';

export interface Satchel { id: number; x: number; z: number; team: Team; owner: Player }

/** how high it stands, and from how far an officer can make it out */
const TALL = 0.3, NOTICE = 45;

export function detonate(g: Game, p: Player) {
  const s = g.satchels.find(q => q.owner === p); if (!s) return; if (p.ent) p.ent.acted = g.t; g.satchels = g.satchels.filter(q => q !== s);
  g.explode(s, s.team, p.ent, { ...WEAP.satchel, radius: WEAP.satchel.radius!, low: true, own: true });
}
/** its owner is dead or gone, and so is his charge, without a bang. The wait for the next one starts */
export function loseSatchel(g: Game, p: Player) { g.satchels = g.satchels.filter(q => q.owner !== p); if (p.c.laid) { p.c.laid = false; p.c.satch = SATCHEL.again; } p.c.plant = 0; }

/** The charges this player can see. The page draws them and nothing else tells of them, so an enemy who could not see one must not get it */
export function satchelsFor(g: Game, p: Player, view: 'cmd' | 'field' | 'spec') {
  if (!g.satchels.length) return [];
  /** metres that count for seeing it from here: hills, walls and even low walls hide it, grass makes it further */
  const far = (x: number, z: number, up: number, s: Satchel) => (g.world.lowWall(x, z, s.x, s.z, up, TALL) ? Infinity : Math.hypot(s.x - x, s.z - z) + g.world.sight(x, z, s.x, s.z, up, TALL));
  return g.satchels.filter(s => {
    if (view === 'spec') return true;
    if (view === 'cmd') return s.team === p.team || g.reveal[p.team] || g.soldiers.some(o => o.alive && !o.inactive && o.team === p.team && (o.x - s.x) ** 2 + (o.z - s.z) ** 2 <= sightOf(o.w) ** 2 && far(o.x, o.z, o.vehicle ? 2.2 : 1.6, s) <= sightOf(o.w));
    const { x, z } = p.eye, dx = s.x - x, dz = s.z - z, d = Math.hypot(dx, dz); if (s.owner === p) return true; if (s.team === p.team) return d <= NOTICE * 2; if (d > NOTICE) return false;
    const up = p.c.drive ? 2.95 : 1.7, ox = d ? dz / d : 0, oz = d ? -dx / d : 0; return [0, 1, -1].some(k => far(x + ox * k, z + oz * k, up, s) <= NOTICE); // also from a step to either side, as for men
  }).map(({ id, x, z, team }) => ({ id, x: Math.round(x * 100) / 100, z: Math.round(z * 100) / 100, team }));
}
