// The computer commander. It only uses the same orders a human has, and only knows what its side can see, so it can
// later be replaced by something smarter (or moved to a worker thread) without touching the rules.
//
// Each kind of squad thinks differently:
//   riflemen         take and hold points, in groups
//   tanks            go where most of the riflemen are going
//   jeeps            hunt mortars, snipers and supply trucks, otherwise stay near the riflemen
//   support teams    (HMG, mortar, sniper, bazooka) stay put, and move up only once enough friends are in front of them
// The personality (AiStyle) decides what gets built, how large the groups are, how much is held back, and when to run.
import { confirms, dd2, other, SQUAD, STRIKE, TYPES, type AiStyle, type SquadType, type Team } from '../shared/defs.ts';
import type { Vec2 } from '../shared/world.ts';
import { aliveMen, type Game, type Soldier, type Squad } from './game.ts';

interface StyleDef {
  /** the mix of squads it works towards */ mix: Partial<Record<SquadType, number>>; tankAt: number;
  /** rifle squads sent to the same point */ group: number;
  /** men (a tank counts as 5) who must be in front before a support team moves up */ need: number;
  /** how far behind them it stops, as a share of the normal distance */ standoff: number;
  /** pull back when this share of the squad or less is left */ retreat: number;
  /** who stays behind on captured points: nobody, someone on each ★, someone everywhere */ guard: 'none' | 'vp' | 'all';
  /** how strongly it answers an attack on its points, and how much visible enemies put it off */ defend: number; fear: number;
  /** dislike of points deep in enemy ground */ timid: number;
  /** moves as one army; `spare` is the share of rifle squads that take other points meanwhile, `gather` the longest wait in seconds */ ball?: { spare: number; gather: number };
}
export const STYLE: Record<AiStyle, StyleDef> = {
  balanced: { mix: { rifle: 4, hmg: 0.7, bazooka: 0.8, mortar: 0.4, sniper: 0.3, jeep: 0.3, tank: 1 }, tankAt: 240, group: 2, need: 7, standoff: 1, retreat: 0.4, guard: 'vp', defend: 1, fear: 1.5, timid: 0 },
  aggressive: { mix: { rifle: 4, jeep: 0.6, tank: 0.6, bazooka: 0.6, hmg: 0.6 }, tankAt: 240, group: 2, need: 4, standoff: 0.7, retreat: 0.2, guard: 'none', defend: 0.3, fear: 0, timid: 0 },
  deathball: { mix: { rifle: 4, tank: 1.3, bazooka: 0.7, mortar: 0.7, hmg: 0.7 }, tankAt: 200, group: 1, need: 5, standoff: 0.8, retreat: 0.2, guard: 'none', defend: 0.6, fear: 0, timid: 0, ball: { spare: 0.34, gather: 20 } },
  turtle: { mix: { rifle: 4, hmg: 2, mortar: 1, bazooka: 0.8, sniper: 0.2, tank: 0.5 }, tankAt: 300, group: 1, need: 4, standoff: 0.7, retreat: 0.4, guard: 'all', defend: 1.5, fear: 2.5, timid: 250 },
};
/** how far behind the riflemen each support team likes to be */
const STANDOFF: Partial<Record<SquadType, number>> = { hmg: 10, bazooka: 8, sniper: 18, mortar: 25 };
export const isSupport = (t: SquadType) => STANDOFF[t] !== undefined;
/** what an AI side remembers between decisions (death ball only) */
export interface Brain { obj: number; strike: boolean; since: number }

const dist = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.z - b.z), at = (q: Squad): Vec2 => ({ x: q.px, z: q.pz });
const weight = (q: Squad) => (q.type === 'tank' ? 5 : q.type === 'jeep' ? 2 : aliveMen(q).length);
const fighting = (q: Squad) => !!q.mtgt || q.men.some(m => m.alive && m.tgt?.alive);

export function commanderAI(g: Game, t: Team) {
  const tm = g.teams[t], S = STYLE[tm.style], mine = g.squadsOf(t), foes = [...g.vis[t]].filter(s => s.alive);
  const ready: Squad[] = [];
  for (const sq of mine) if (!sq.leader && sq.order.k !== 'retreat' && !recover(g, t, sq, S.retreat)) ready.push(sq);
  const post = strongpoint(g, t); if (post && tm.strikeCd <= 0) g.airstrike(t, post.x, post.z, g.rnd(-Math.PI, Math.PI)); // refused while the manpower is short
  if (!post || tm.strikeCd > 8 || mine.length < 5) build(g, t, S, mine, foes.some(s => s.vehicle)); /* otherwise it saves up for that strike */ // after recover(): refilling a squad is far cheaper than a new one

  const rifles = ready.filter(q => q.type === 'rifle');
  const threat = g.points.map(p => p.own === t && (p.contested || foes.some(s => dd2(s.x, s.z, p.x, p.z) < 20 ** 2)));
  if (S.ball) deathBall(g, t, S, ready, rifles, threat); else for (const q of rifles) takePoints(g, t, S, q, rifles, threat);

  // everyone who can be followed, including squads led by players
  const front = mine.filter(q => !isSupport(q.type) && q.type !== 'jeep' && q.order.k !== 'retreat' && !g.world.inHQ(q.px, q.pz, t));
  for (const q of ready) {
    if (q.type === 'tank') { if (!S.ball) withRifles(g, t, q, rifles); } else if (q.type === 'jeep') hunt(g, t, q, foes, rifles); else if (isSupport(q.type)) supportTeam(g, t, S, q, front, mine);
  }
  bombers(g, t, foes);
}

/** The nearest manned tower or mortar pit that this side has found and may bomb: like any airstrike, that takes a confirmed target. Riflemen alone cannot deal with one, bombs can */
function strongpoint(g: Game, t: Team) {
  let best: Vec2 | null = null, bd = Infinity; if (t === 0) for (const p of g.world.pieces) if (p.kind !== 'dump' && g.pieces[p.i].seen[t] && g.standing(p) && g.pieces[p.i].sqs.some(q => q.alive) && g.confirmedAt(t, p.x, p.z)) { const d = depth(g, t, p); if (d < bd) { bd = d; best = p; } } return best;
}
/** calls an airstrike on the thickest group of enemies in sight and at a confirmed target, if it is worth the manpower */
function bombers(g: Game, t: Team, foes: Soldier[]) {
  const tm = g.teams[t]; if (tm.strikeCd > 0 || tm.mp < STRIKE.cost + 100) return; const at = g.confirmed(t); if (!at.length) return; let best: Soldier | null = null, bn = 6;
  for (const f of foes) { if (!confirms(at, f.x, f.z)) continue; let n = 0; for (const o of foes) if (dd2(f.x, f.z, o.x, o.z) < 10 ** 2) n += o.w === 'truck' ? 6 : o.vehicle ? 3 : o.moving ? 0.6 : 1; if (n >= bn) { bn = n + 0.01; best = f; } }
  if (best) g.airstrike(t, best.x, best.z, g.rnd(-Math.PI, Math.PI));
}
/** Sends a worn-down squad home and keeps it there until it is fit again. Returns true while it is out of action. */
function recover(g: Game, t: Team, sq: Squad, limit: number) {
  const full = TYPES[sq.type].men, men = aliveMen(sq), home = g.world.inHQ(sq.px, sq.pz, t), worn = full > 1 ? men.length <= Math.max(1, full * limit) : men[0].hp < men[0].maxhp * 0.3;
  if (!home) { if (worn) { sq.post = -1; g.order(sq, 'retreat'); } return worn; }
  g.reinforce(sq); // one man every few seconds, while the manpower lasts
  const now = aliveMen(sq); return (sq.refill && g.teams[t].mp >= SQUAD.reinforceCost) || now.length < full * 0.75 || now.some(m => m.hp < m.maxhp * 0.7);
}

function build(g: Game, t: Team, S: StyleDef, mine: Squad[], armorSeen: boolean) {
  const tm = g.teams[t]; if (tm.queue.length >= 2 || mine.some(q => g.world.inHQ(q.px, q.pz, t) && aliveMen(q).length < TYPES[q.type].men && tm.mp < SQUAD.reinforceCost * 3)) return;
  const have = (k: SquadType) => mine.filter(q => q.type === k).length + tm.queue.filter(q => q === k).length;
  let best: SquadType = 'rifle', bs = Infinity;
  if (have('rifle') >= 2) for (const k of Object.keys(S.mix) as SquadType[]) {
    if (k === 'tank' && g.t < S.tankAt) continue; const s = (have(k) + 0.5) / (S.mix[k]! + (k === 'bazooka' && armorSeen ? 1.5 : 0)); if (s < bs) { bs = s; best = k; }
  }
  g.queueBuild(t, best);
}

// ---------- riflemen ----------
function go(g: Game, sq: Squad, i: number, spread = 4) { const p = g.points[i]; sq.post = i; g.order(sq, 'amove', p.x + g.rnd(-spread, spread), p.z + g.rnd(-spread, spread)); }
/** how far along the line from our HQ to theirs, 0 to 1 */
export function depth(g: Game, t: Team, p: Vec2) { const a = g.world.map.hq[t], b = g.world.map.hq[other(t)], dx = b.x - a.x, dz = b.z - a.z; return ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz); }
function leading(g: Game, t: Team) { let n = 0; for (const p of g.points) if (p.vp) n += p.own === t ? 1 : p.own === other(t) ? -1 : 0; return n > 0; }

function choosePoint(g: Game, t: Team, S: StyleDef, from: Vec2, posted: number[], threat: boolean[], current = -1) {
  let best = 0, bs = Infinity;
  g.points.forEach((p, i) => {
    let s = dist(p, from) + g.rnd(0, 12) - (p.vp ? 30 : 0) - (i === current ? 40 : 0); const n = posted[i];
    if (threat[i]) s -= 40 * S.defend; else if (p.own === t) s += 150;
    s += n === 0 ? 0 : n < S.group ? -20 : 45 * (n - S.group + 1); // join a friend who is going there, but don't all go
    for (const e of g.vis[t]) if (e.alive && dd2(e.x, e.z, p.x, p.z) < 25 ** 2) s += e.w === 'truck' ? -25 : S.fear * (e.vehicle ? 5 : 1); // a supply truck is a prize
    s += S.timid * Math.max(0, depth(g, t, p) - 0.55);
    if (s < bs) { bs = s; best = i; }
  });
  return best;
}
function takePoints(g: Game, t: Team, S: StyleDef, sq: Squad, rifles: Squad[], threat: boolean[]) {
  if (fighting(sq)) return; const p = sq.post >= 0 ? g.points[sq.post] : null, near = !!p && dist(p, at(sq)) < 8;
  if (sq.order.k !== 'idle' && !(p && p.own === t && !threat[sq.post] && dist(p, at(sq)) > 25)) return; // on its way, and still needed there
  if (p && (p.own !== t || p.contested)) { if (!near) go(g, sq, sq.post); return; } // stay until it is ours
  const others = rifles.filter(q => q !== sq && q.post === sq.post).length, help = threat.some((x, i) => x && i !== sq.post && dist(g.points[i], at(sq)) < 70);
  if (p && near && !others && !(help && S.defend >= 1) && (S.guard === 'all' || (S.guard === 'vp' && p.vp)) && (leading(g, t) || rifles.length > 3)) return; // keep watch
  const posted = g.points.map((_, i) => rifles.filter(q => q !== sq && q.post === i).length), next = choosePoint(g, t, S, at(sq), posted, threat, p && p.own === t ? -1 : sq.post);
  if (next !== sq.post || !near) go(g, sq, next);
}

/** Everything that can attack moves as one mass: gather, take a point together, go on to the next. A few rifle squads take the quiet points behind. */
function deathBall(g: Game, t: Team, S: StyleDef, ready: Squad[], rifles: Squad[], threat: boolean[]) {
  const b = g.teams[t].brain, spare = [...rifles].sort((a, q) => a.id - q.id).slice(0, Math.floor(rifles.length * S.ball!.spare)), ball = ready.filter(q => (q.type === 'rifle' || q.type === 'tank') && !spare.includes(q));
  for (const q of spare) takePoints(g, t, { ...S, timid: 200 }, q, spare, threat); if (!ball.length) return;
  const close = (q: Squad) => ball.filter(o => dist(at(o), at(q)) < 25), hub = ball.reduce((a, q) => (close(q).length > close(a).length ? q : a)), together = close(hub).length;
  if (b.obj < 0 || (g.points[b.obj].own === t && !threat[b.obj])) b.obj = choosePoint(g, t, S, at(hub), g.points.map(() => 0), threat);
  if (b.strike && together < Math.min(2, ball.length)) { b.strike = false; b.since = g.t; }
  if (!b.strike && (together >= Math.max(Math.min(3, g.t / 40), ball.length * 0.6) || g.t - b.since > S.ball!.gather)) b.strike = true;
  for (const q of ball) {
    if (b.strike) { const far = dist(g.points[b.obj], at(q)) > 10; if (q.post !== b.obj ? !fighting(q) || q.order.k === 'idle' : q.order.k === 'idle' && far && !fighting(q)) go(g, q, b.obj, q.type === 'tank' ? 7 : 5); }
    else if (q !== hub && q.order.k === 'idle' && dist(at(q), at(hub)) > 20) { q.post = -1; g.order(q, 'amove', hub.px + g.rnd(-8, 8), hub.pz + g.rnd(-8, 8)); }
  }
}

// ---------- vehicles ----------
function withRifles(g: Game, t: Team, sq: Squad, rifles: Squad[]) {
  if (sq.order.k !== 'idle' || fighting(sq)) return; let best = -1, bs = 0;
  g.points.forEach((p, i) => { const n = rifles.filter(q => q.post === i).length; if (!n) return; const s = n * 30 + (p.own === t ? 0 : 40) + (p.vp ? 10 : 0) + (i === sq.post ? 15 : 0) - dist(p, at(sq)) * 0.3 + 100; if (s > bs) { bs = s; best = i; } });
  if (best >= 0 && dist(g.points[best], at(sq)) > 14) go(g, sq, best, 7);
}
function hunt(g: Game, t: Team, sq: Squad, foes: { sq: Squad | null; x: number; z: number; w: string }[], rifles: Squad[]) {
  if (sq.order.k === 'attack' || fighting(sq)) return; const risky = (x: number, z: number) => foes.some(e => (e.w === 'cannon' || e.w === 'bazooka') && dd2(e.x, e.z, x, z) < 40 ** 2);
  let prey: Squad | null = null, bd = 80; for (const e of foes) if (e.sq && (e.sq.type === 'mortar' || e.sq.type === 'sniper' || e.sq.type === 'truck') && !risky(e.x, e.z)) { const d = dist(e, at(sq)); if (d < bd) { bd = d; prey = e.sq; } }
  if (prey) { sq.post = -1; g.order(sq, 'attack', 0, 0, prey); return; }
  if (sq.order.k === 'idle') withRifles(g, t, sq, rifles);
}

// ---------- support teams ----------
/** Stays where it is, set up. Moves only when enough of our men are well in front, to a spot behind them, in cover if there is any. */
function supportTeam(g: Game, t: Team, S: StyleDef, sq: Squad, front: Squad[], mine: Squad[]) {
  if (sq.order.k !== 'idle' || fighting(sq)) return;
  const me = at(sq), hq = g.world.map.hq[t], span = dist(hq, g.world.map.hq[other(t)]), mineDepth = depth(g, t, me) * span, back = STANDOFF[sq.type]! * S.standoff, alone = !front.some(f => dist(at(f), me) < 35);
  let lead: Squad | null = null, bd = 100;
  for (const f of front) {
    if (depth(g, t, at(f)) * span < mineDepth + (alone ? -10 : back + 8)) continue; // beside or behind us
    const d = dist(at(f), me); if (d < bd && front.reduce((n, o) => n + (dist(at(o), at(f)) < 30 ? weight(o) : 0), 0) >= S.need) { bd = d; lead = f; }
  }
  if (!lead) return; const l = dist(at(lead), hq) || 1, dest = { x: lead.px - (lead.px - hq.x) / l * back, z: lead.pz - (lead.pz - hq.z) / l * back }; if (dist(dest, me) < 12) return;
  const taken = mine.filter(q => q !== sq && isSupport(q.type)).map(q => (q.order.k === 'idle' ? at(q) : { x: q.order.x, z: q.order.z })); let spot = dest, bs = Infinity;
  for (let i = 0; i < 16; i++) {
    const c = { x: dest.x + g.rnd(-7, 7), z: dest.z + g.rnd(-7, 7) }; if (!g.world.clearPath(c.x, c.z, c.x, c.z, 1) || g.world.wading(c.x, c.z)) continue;
    const s = dist(c, dest) + (g.world.terrainCover(c.x, c.z) ? 0 : 8) - g.world.ground(c.x, c.z) * 0.8 + taken.filter(p => dist(p, c) < 5).length * 12; if (s < bs) { bs = s; spot = c; }
  }
  g.order(sq, 'amove', spot.x, spot.z);
}
