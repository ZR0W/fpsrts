// How a player on foot holds himself: standing, crouching or lying down. The server and the page both run stepStance(), as
// part of stepControl(), so it may use nothing that only one of them knows.
import { CROUCH, PRONE, clamp, lerp } from './defs.ts';

/** 0: on his feet, 1: crouching, 2: lying down */
export type Low = 0 | 1 | 2;
export interface Stance {
  /** ducking. Of a man who lies down: where he came from, or where he is getting up to */ crouch: boolean;
  /** wants to lie. Getting there and back takes a while: */ prone: boolean; /** how far down he is: 0 not at all, 1 flat on the ground */ lie: number;
}
/** What he counts as. On the way down or up he is neither hidden nor covered like a man on the ground yet: he counts as crouching */
export const lowOf = (c: Stance): Low => (c.lie >= 1 ? 2 : c.lie > 0 || c.crouch ? 1 : 0);
/** on his way down or up: he can't fire */
export const shifting = (c: Stance) => c.lie > 0 && c.lie < 1;
/** the height of his eyes, without a weapon that has a height of its own */
export const eyesOf = (c: Stance) => { const up = c.crouch ? CROUCH.eye : 1.62; return c.lie >= 1 ? PRONE.eye : c.lie > 0 ? lerp(up, PRONE.eye, c.lie) : up; };
export const onFeet = (c: Stance) => { c.crouch = c.prone = false; c.lie = 0; };
/** C, Z, and whether he runs or presses the key that gets a lying man up. `set`: he is at a weapon that has its own height, `wet`: the water is too deep, `pin`: pinned, which throws a man to the ground */
export function stepStance(c: Stance & { cd: number }, crouch: boolean, prone: boolean, run: boolean, rise: boolean, set: boolean, wet: boolean, pin: boolean, dt: number) {
  const was = c.crouch, down = c.prone;
  if (crouch) { c.crouch = down || !c.crouch; c.prone = false; }
  if (prone) { c.prone = !c.prone; if (!c.prone) c.crouch = false; }
  if (run || (rise && (c.prone || c.lie > 0))) c.crouch = c.prone = false;
  if (pin) c.prone = true;
  if (set || wet) c.crouch = c.prone = false;
  if (wet) c.lie = 0; else if (c.prone) c.lie = clamp(c.lie + dt / PRONE.down, 0, 1); else if (c.lie > 0) c.lie = clamp(c.lie - dt / PRONE.up, 0, 1);
  if (c.crouch !== was) c.cd = Math.max(c.cd, CROUCH.time);
}
