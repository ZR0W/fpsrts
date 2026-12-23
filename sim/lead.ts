// Officers and the squads they lead on foot. He joins as one more man, with his own body and health, and takes over the squad's
// special weapon just as it is; the soldier who had it carries what the rest of the crew do meanwhile. Whoever leads a squad has that weapon, so when he goes
// it passes to the next officer who leads, or back to a soldier. Rounds, reloads and set-up stay with the weapon, so coming and going gains nothing.
// Driving a vehicle is different, as he sits inside it: see joinSquad() in game.ts.
import { fullAmmo } from '../shared/control.ts';
import { LEAD, PINNED, PLAYER, TYPES, WEAP, type WeaponKey } from '../shared/defs.ts';
import { setLeader } from './buffs.ts';
import { fought } from './medic.ts';
import type { Game, Player, Soldier, Squad } from './game.ts';

/** metres from a weapon that is set up within which another man can take it over without packing it in */
const REACH = 3;
/** seconds to get a different weapon ready, as when a player changes his */
const SWAP = 0.35;

/** the squad's own men who are alive, without officers: what counts for its strength and for filling it up */
export const soldiersOf = (sq: Squad) => sq.men.filter(m => m.alive && !m.officer);
/** What the next man of this squad without its special weapon carries. A crew's two kinds take turns: whichever fewer of the others (all but `him`) have. Even,
 *  the squad's number decides, so that teams with a single such man differ. No random numbers, so matches replay */
export function armFor(sq: Squad, him?: Soldier): WeaponKey {
  const { weapon: a, second: b } = TYPES[sq.type], n = (w: WeaponKey) => sq.men.filter(m => m.alive && m !== him && m.w === w).length; if (!b) return a;
  const d = n(a) - n(b); return d < 0 || (d === 0 && sq.id % 2 === 0) ? a : b;
}
/** is this man a player who leads his squad? */
const leads = (s: Soldier) => !!s.ctl && s.sq?.leader === s.ctl;

// ---------- what his lead is worth to the computer's side of things; what the whole squad gains is in buffs.ts, the rest in shared/lead.ts ----------
/** riflemen whose leader is a player keep firing while pinned */
export const steady = (sq: Squad | null) => sq?.type === 'rifle' && !!sq.leader;
/** how often a suppressed squad's shots still hit */
export const shakenAim = (sq: Squad) => (steady(sq) ? LEAD.aim : PINNED.aim);
/** how often the computer hits a player */
export const playerHit = (s: Soldier) => (s.sq?.type === 'sniper' && leads(s) ? LEAD.hidden : PLAYER.hit);

// ---------- joining and leaving ----------
/** Puts another weapon in his hands: `from` whoever had it, as it is, or his own, with the rounds that were left in it. The one he had keeps its rounds for later */
function arm(s: Soldier, w: WeaponKey, from?: { ammo: number; rel: number }) {
  if (s.w === w && !from) return;
  s.mags = { ...(s.mags ?? fullAmmo()), [s.w]: s.ammo }; s.w = w; s.ammo = from ? from.ammo : s.mags[w]; s.rel = from ? from.rel : s.ammo > 0 ? 0 : WEAP[w].reload; s.tgt = null;
}
/** the squad's special weapon goes from one man to another. Too far from where it is set up, it has to be set up again */
function pass(sq: Squad, a: Soldier, b: Soldier) {
  const w = a.w, { ammo, rel, cd } = a; arm(b, w, { ammo, rel }); b.cd = Math.max(cd, SWAP);
  if (Math.hypot(a.x - b.x, a.z - b.z) > REACH) { sq.setupT = 0; sq.arc = null; }
}

/** he joins a squad on foot, where he stands. game.ts has already let go of his body */
export function stepIn(g: Game, p: Player, sq: Squad) {
  const o = p.officer!, T = TYPES[sq.type], gun = T.heavy && sq.men.find(m => m.alive && !m.ctl && m.w === T.heavy);
  if (!sq.leader) g.takeLead(p, sq);
  if (gun) { pass(sq, gun, o); arm(gun, armFor(sq, gun)); gun.cd = SWAP; } else { arm(o, armFor(sq)); o.cd = Math.max(o.cd, SWAP); }
  o.sq = sq; sq.men.push(o); g.takeBody(p, o, true);
}

/** He is no longer in the squad: he left, died, lost his connection or took command. His body stays where it is, in nobody's hands, with his own weapon */
export function stepOut(g: Game, p: Player) {
  const o = p.officer!, sq = o.sq!, heavy = TYPES[sq.type].heavy; g.handBack(p, o); // which puts the state of a gun into the squad
  sq.men = sq.men.filter(m => m !== o); o.sq = null; o.moving = false; let men = sq.men.filter(m => m.alive); if (men[0]) men[0].acted = Math.max(men[0].acted, fought(o)); // the fight he was in is still theirs
  if (sq.leader === p) { g.settle(sq); setLeader(sq, men.find(m => m.ctl)?.ctl ?? null); }
  let at: Soldier | undefined; const next = sq.leader;
  if (men.length && heavy && o.w === heavy) {
    const far = (m: Soldier) => (m.x - o.x) ** 2 + (m.z - o.z) ** 2; at = next?.ent ?? men.reduce((a, m) => (far(m) < far(a) ? m : a));
    if (next) g.handBack(next, at); pass(sq, o, at); if (next) g.takeBody(next, at, true); o.cd = SWAP;
  }
  if (next && next !== p && at) g.say(`You lead the ${TYPES[sq.type].name} now, and have its ${WEAP[heavy!].name}`, { player: next.id });
  arm(o, 'revolver'); o.cd = Math.max(o.cd, SWAP);
  if (!men.length) sq.alive = false; // he was the last of them
  else if (!next) g.unled(sq, at ?? o, at ? 0.5 : 0);
}
