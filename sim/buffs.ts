// What makes a squad better or worse than its unit's numbers. Every squad carries its own `mods`; whatever hits, hurts or moves it
// reads them there and never asks why they are what they are. They are the unit's own values times those of every buff
// it has right now. For another buff (an aura, a veteran's rank) add a line to BUFFS and call refreshMods() when it comes or goes.
import { LEAD, TYPES } from '../shared/defs.ts';
import type { Player, Squad } from './game.ts';

/** `hit`: how often the computer's bullets hit anybody in the squad (×). `taken`: damage they receive, of every kind and from everybody (×). `pace`: how fast they go (×) */
export interface Mods { hit: number; taken: number; pace: number }
/** what each buff multiplies by, or null while the squad doesn't have it */
const BUFFS: ((sq: Squad) => Mods | null)[] = [
  sq => (sq.leader && !TYPES[sq.type].vehicle ? LEAD : null), // an officer leads it on foot
];
/** works a squad's mods out afresh: when it is made, when a buff comes or goes, and when the host changes a number */
export function refreshMods(sq: Squad) {
  const { hit, taken } = TYPES[sq.type], m = (sq.mods = { hit, taken, pace: 1 });
  for (const buff of BUFFS) { const b = buff(sq); if (b) { m.hit *= b.hit; m.taken *= b.taken; m.pace *= b.pace; } }
}
/** Who leads the squad from now on, if anybody. Nothing else may write `leader`, or the buff would not follow it */
export function setLeader(sq: Squad, p: Player | null) { sq.leader = p; refreshMods(sq); }
