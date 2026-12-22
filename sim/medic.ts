// The supply truck's medics: men in its circle slowly get better, once their whole squad is out of the fight.
import { OFFICER, PINNED, SQUAD, SUPPLY } from '../shared/defs.ts';
import type { Vec2 } from '../shared/world.ts';
import type { Game, Soldier } from './game.ts';

/** when he last fought. `acted` holds what lastCombat leaves out, because lastCombat also gives a man away in tall grass */
export const fought = (s: Soldier) => Math.max(s.lastCombat, s.acted);

/** One tick for the side that has the truck. Vehicles mend by themselves (REPAIR), faster than this. HQ heals its own (updateSquad() and step()), so there a man only gets what the truck does better */
export function medics(g: Game, truck: Soldier, dt: number) {
  const t = truck.team, reach = SUPPLY.near ** 2, quiet = (s: Soldier) => g.t - fought(s) > SUPPLY.quiet, home = (p: Vec2) => g.world.inHQ(p.x, p.z, t);
  const tend = (m: Soldier, hq: number) => {
    const n = SUPPLY.heal - hq; if (n <= 0 || m.hp >= m.maxhp || (m.x - truck.x) ** 2 + (m.z - truck.z) ** 2 >= reach) return;
    m.hp = Math.min(m.maxhp, m.hp + n * dt); m.mended = true;
  };
  for (const s of g.soldiers) if (s.team === t) { s.mended = false; if (s.alive && !s.sq && !s.inactive && quiet(s)) tend(s, home(s) ? OFFICER.heal : 0); }
  for (const q of g.squads) { // the dead count too: a squad that has just lost a man is in a fight
    if (q.team !== t || !q.alive || q.men.some(m => m.vehicle) || q.supp > PINNED.at || !q.men.every(quiet)) continue;
    const hq = !q.fixed && home({ x: q.px, z: q.pz }) ? SQUAD.heal : 0; for (const m of q.men) if (m.alive) tend(m, hq);
  }
}
