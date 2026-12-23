// The supply truck's medics: men in its circle slowly get better, once their whole squad is out of the fight. And officers, who do so anywhere.
import { OFFICER, SQUAD, SUPPLY } from '../shared/defs.ts';
import { suppressed } from './stance.ts';
import type { Vec2 } from '../shared/world.ts';
import type { Game, Soldier, Squad } from './game.ts';

/** when he last fought. `acted` holds what lastCombat leaves out, because lastCombat also gives a man away in tall grass */
export const fought = (s: Soldier) => Math.max(s.lastCombat, s.acted);

/** nobody in it, the fallen included, has fought for so long, and it is not suppressed */
const calm = (g: Game, q: Squad, secs: number) => !suppressed(q) && q.men.every(m => g.t - fought(m) > secs);

/** One tick for an officer on foot, on his own or with a squad: the faster of HQ and his own rest counts. medics(), which comes later in the tick, adds what a truck does better */
export function rest(g: Game, o: Soldier, dt: number) {
  o.rest = 0; if (!o.alive || o.inactive || o.hp >= o.maxhp) return;
  if (o.sq ? calm(g, o.sq, OFFICER.quiet) : g.t - fought(o) > OFFICER.quiet) o.rest = OFFICER.rest;
  o.hp = Math.min(o.maxhp, o.hp + Math.max(o.rest, g.world.inHQ(o.x, o.z, o.team) ? OFFICER.heal : 0) * dt);
}

/** One tick for the side that has the truck. Vehicles mend by themselves (REPAIR), faster than this. HQ heals its own (updateSquad() and rest()), so there a man only gets what the truck does better */
export function medics(g: Game, truck: Soldier, dt: number) {
  const t = truck.team, reach = SUPPLY.near ** 2, home = (p: Vec2) => g.world.inHQ(p.x, p.z, t), own = (o: Soldier) => Math.max(o.rest, home(o) ? OFFICER.heal : 0);
  const tend = (m: Soldier, hq: number) => {
    const n = SUPPLY.heal - hq; if (n <= 0 || m.hp >= m.maxhp || (m.x - truck.x) ** 2 + (m.z - truck.z) ** 2 >= reach) return;
    m.hp = Math.min(m.maxhp, m.hp + n * dt); m.mended = true;
  };
  for (const s of g.soldiers) if (s.team === t) { s.mended = false; if (s.alive && !s.sq && !s.inactive && g.t - fought(s) > SUPPLY.quiet) tend(s, own(s)); }
  for (const q of g.squads) { // the dead count too: a squad that has just lost a man is in a fight
    if (q.team !== t || !q.alive || q.men.some(m => m.vehicle) || !calm(g, q, SUPPLY.quiet)) continue;
    const hq = !q.fixed && home({ x: q.px, z: q.pz }) ? SQUAD.heal : 0; for (const m of q.men) if (m.alive) tend(m, m.officer ? own(m) : hq);
  }
}
