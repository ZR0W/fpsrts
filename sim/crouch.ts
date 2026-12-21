// What a player's ducking changes for everyone else. World.sight() ignores low walls on purpose, because standing men look and
// shoot over them. Eyes below the top of a wall do not, and that works both ways: whoever could see him, he could see.
import { CROUCH } from '../shared/defs.ts';
import type { World } from '../shared/world.ts';
import type { Soldier } from './game.ts';

export const crouches = (s: Soldier) => !!s.ctl?.c.crouch && !s.vehicle;
/** how tall a man is to a shot */
export const tall = (low: boolean) => (low ? CROUCH.height : 1.9);
const eyes = (s: Soldier) => (s.vehicle ? 2.2 : crouches(s) ? CROUCH.eye : 1.6);

/** World.sight() from one soldier to another, except that low walls, sandbags and window sills hide a man who crouches, and block his own view */
export function sightTo(w: World, a: Soldier, b: Soldier) {
  const down = crouches(b), hb = b.vehicle ? 1.8 : down ? CROUCH.eye : 1.2;
  return (down || crouches(a)) && w.lowWall(a.x, a.z, b.x, b.z, eyes(a), hb) ? Infinity : w.sight(a.x, a.z, b.x, b.z, eyes(a), hb);
}
/** is he down behind something, seen from `up` metres above that spot? */
export const behindWall = (w: World, x: number, z: number, up: number, s: Soldier) => crouches(s) && w.lowWall(x, z, s.x, s.z, up, CROUCH.eye);
/** he has ducked since this man took aim */
export const ducked = (w: World, by: Soldier, s: Soldier) => behindWall(w, by.x, by.z, eyes(by), s);
