// What a player's ducking or lying down changes for everyone else. World.sight() ignores low walls on purpose, because standing men look and
// shoot over them. Eyes below the top of a wall do not, and that works both ways: whoever could see him, he could see.
// Suppressed men lie down too, but that hides them from nobody's sight here: they put their heads up to look and shoot, and suppression is not to protect them.
import { CROUCH, PRONE } from '../shared/defs.ts';
import { lowOf } from '../shared/stance.ts';
import type { World } from '../shared/world.ts';
import type { Soldier } from './game.ts';

/** a player on foot who has chosen to be down: 1 crouching, 2 lying */
const chosen = (s: Soldier) => (s.ctl && !s.vehicle ? lowOf(s.ctl.c) : 0);
export const crouches = (s: Soldier) => chosen(s) > 0;
const lowEyes = (s: Soldier) => (chosen(s) === 2 ? PRONE.eye : CROUCH.eye);
const eyes = (s: Soldier) => (s.vehicle ? 2.2 : crouches(s) ? lowEyes(s) : 1.6);

/** World.sight() from one soldier to another, except that low walls, sandbags and window sills hide a man who is down, and block his own view.
 *  Hills and grass treat a man who lies like one who crouches: lying down makes nobody harder to spot in the open */
export function sightTo(w: World, a: Soldier, b: Soldier) {
  const down = crouches(b), up = crouches(a), hb = b.vehicle ? 1.8 : down ? CROUCH.eye : 1.2, ha = up ? CROUCH.eye : eyes(a);
  return (down || up) && w.lowWall(a.x, a.z, b.x, b.z, eyes(a), down ? lowEyes(b) : hb) ? Infinity : w.sight(a.x, a.z, b.x, b.z, ha, hb);
}
/** is he down behind something, seen from `up` metres above that spot? */
export const behindWall = (w: World, x: number, z: number, up: number, s: Soldier) => crouches(s) && w.lowWall(x, z, s.x, s.z, up, lowEyes(s));
/** he has ducked since this man took aim */
export const ducked = (w: World, by: Soldier, s: Soldier) => behindWall(w, by.x, by.z, eyes(by), s);
