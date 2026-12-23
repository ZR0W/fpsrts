// What an officer's lead is worth, squad by squad. The server and the page both ask here, and both know the answer to "which kind of squad
// does he lead, if any?" (`led`), so they agree. The numbers are LEAD in config/rules.ts. Only a squad's leader has these, not a second officer in it; what the whole squad gains from being led is in sim/buffs.ts.
import { HMG, LEAD, type SquadType } from './defs.ts';

export type Led = SquadType | null | undefined;
/** seconds a player needs to set a weapon up, or to pack it in */
export const setupTime = (led: Led) => (led === 'hmg' ? LEAD.setup : 1.4);
/** how far a set-up HMG turns to either side. An HMG a player fires is always its squad leader's: see sim/lead.ts */
export const gunArc = (led: boolean) => (led ? LEAD.arc : HMG.arc);
/** how fast his own weapon reloads. A rate, not a time, so that whoever takes the weapon over halfway has neither won nor lost anything */
export const loadRate = (led: Led) => (led === 'bazooka' ? LEAD.load : 1);
/** what everybody in a squad on foot gains while an officer leads it (LEAD, put on by sim/buffs.ts), in a few words; nothing if the host has set it all to 1 */
export function buffNote() {
  const say = (k: number, more: string, less: string) => { const n = Math.round(Math.abs(k - 1) * 100); return n ? (k > 1 ? more : less).replace('#', `${n}%`) : ''; };
  return [say(LEAD.hit, 'hit # more often', 'hit # less often'), say(LEAD.taken, '# more damage', '# less damage'), say(LEAD.pace, '# faster', '# slower')].filter(Boolean).join(', ');
}
/** what the leader is told he brings, in a few words; nothing for squads that gain none of this */
export const LEAD_NOTE: Partial<Record<SquadType, string>> = {
  rifle: 'your men keep firing when pinned', hmg: 'you set up faster, with a wider arc', sniper: 'the computer hits you less often', bazooka: 'you reload faster', mortar: 'your shells land exactly where you aim',
};
