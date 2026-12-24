// What one player is allowed to know. Anything left out here never leaves the server, so a modified client can't show it:
// a commander gets their own side plus enemies in sight; an officer only gets what isn't hidden behind buildings.
import { CROUCH, SQUAD, REPAIR, TYPES, VIEW, WEAP } from '../shared/defs.ts';
import { seesTo } from '../shared/control.ts';
import type { PingKind } from '../shared/defs.ts';
import type { Ent, GameEvent, SelfInfo, SlowInfo, SnapHead, Snapshot, SquadInfo } from '../shared/protocol.ts';
import { heightOf, lowBody, stuck, suppressed } from './stance.ts';
import { soldiersOf } from './lead.ts';
import { satchelsFor } from './satchel.ts';
import { aliveMen, type Game, type Order, type Player, type Soldier, type Squad } from './game.ts';

const LINGER = 0.5; // seconds a man stays known after stepping out of sight

export function viewFor(g: Game, p: Player, slow: boolean): Snapshot {
  const view: SnapHead['view'] = p.role === 'spectator' ? 'spec' : p.commanding ? 'cmd' : 'field';
  const known = new Set<number>(), ents: Ent[] = [];
  for (const s of g.soldiers) if (!s.inactive && canSee(g, p, s, view)) { known.add(s.id); ents.push(pack(g, s)); }
  for (const [id, t] of p.seen) if (g.t - t > LINGER) p.seen.delete(id);
  const head: SnapHead = { T: g.t, view, team: p.team, me: view === 'field' ? self(g, p) : null, ev: g.events.filter(e => hears(g, p, e, view, known)) };
  if (slow) head.slow = slowInfo(g, p, view, known);
  return { head, ents };
}

function canSee(g: Game, p: Player, s: Soldier, view: SnapHead['view']) {
  if (view === 'spec') return true;
  if (view === 'cmd') return s.team === p.team || g.vis[p.team].has(s);
  if (s === p.ent || (s.sq && s.sq === p.ent?.sq)) return true;
  const { x, z } = p.eye, dx = s.x - x, dz = s.z - z, d = Math.hypot(dx, dz);
  if (d > (p.dead ? VIEW.eye : seesTo(p.c))) return false; // lost in the fog, friend or foe
  // look from the eye and from a step to either side, so nobody pops into view as you round a corner
  const ox = d ? dz / d * 1.5 : 0, oz = d ? -dx / d * 1.5 : 0;
  // A man who is down behind a low wall, by choice or under fire, is left out once less than 5 cm of him shows. The officer's own ducking doesn't count: he could be up again before the next snapshot
  // A trunk is narrower than a man, so his shoulders always show: on screen it covers what it covers
  const low = lowBody(g.world, s), up = p.c.drive ? 2.95 : 1.7, top = s.vehicle ? 2.4 : low ? CROUCH.height - 0.05 : 1.9, los = (a: number, b: number) => g.world.los(a, b, s.x, s.z, up, top, false) && !(low && g.world.lowWall(a, b, s.x, s.z, up, heightOf(low) - 0.05));
  if (d < 6 || los(x, z) || los(x + ox, z + oz) || los(x - ox, z - oz)) { p.seen.set(s.id, g.t); return true; }
  return p.seen.has(s.id);
}
function pack(g: Game, s: Soldier): Ent {
  const setup = WEAP[s.w].setup, low = lowBody(g.world, s);
  return {
    id: s.id, sq: s.sq?.id ?? 0, x: s.x, z: s.z, yaw: s.yaw, tyaw: s.vehicle ? s.tyaw : s.w === 'hmg' ? (s.ctl ? s.ctl.c.setDir : s.sq?.arc ?? s.yaw) : 0, hp: s.hp / s.maxhp, color: s.ctl ? s.ctl.color : s.color, w: s.w, team: s.team,
    alive: s.alive, moving: s.moving, officer: s.officer, up: !!setup && (s.ctl ? s.ctl.c.set >= 1 : !!s.sq && s.sq.setupT >= setup), player: !!s.ctl,
    supp: suppressed(s.sq) && s.sq!.order.k !== 'retreat', pin: stuck(s.sq), crouch: low === 1, prone: low === 2, talk: !!s.ctl && s.alive && (s.ctl.typing || g.t < s.ctl.talkT),
  };
}
function hears(g: Game, p: Player, e: GameEvent, view: SnapHead['view'], known: Set<number>) {
  switch (e.e) {
    case 'msg': return e.player === undefined ? e.team === p.team && view !== 'spec' : e.player === p.id;
    case 'hurt': case 'hit': return e.player === p.id;
    case 'mark': return view === 'spec' || (e.team === p.team && (!e.spot || view === 'cmd'));
    case 'shot': case 'shell':
      if (view === 'spec' || e.team === p.team || known.has(e.src)) return true;
      // an unseen shooter: officers still see and hear it go by; commanders only learn of it if it lands on their men
      return view === 'field' ? Math.hypot(e.b.x - p.eye.x, e.b.z - p.eye.z) < 90 : e.e === 'shell' || e.src === 0;
    case 'proj': return view === 'spec' || e.team === p.team || known.has(e.src) || (view === 'field' && Math.hypot(e.a.x - p.eye.x, e.a.z - p.eye.z) < 120);
    case 'strike': return e.team === p.team || view === 'spec' || (view === 'field' ? Math.hypot(e.x - p.eye.x, e.z - p.eye.z) < 130 : g.soldiers.some(s => s.team === p.team && s.alive && Math.hypot(s.x - e.x, s.z - e.z) < 45)); // red smoke warns anyone close by
    case 'bomb': return e.team === p.team || view === 'spec' || (view === 'field' ? Math.hypot(e.x - p.eye.x, e.z - p.eye.z) < 130 : g.soldiers.some(s => s.team === p.team && s.alive && Math.hypot(s.x - e.x, s.z - e.z) < 60));
    case 'boom': return view !== 'cmd' || e.k > 1 || g.soldiers.some(s => s.team === p.team && s.alive && Math.hypot(s.x - e.x, s.z - e.z) < 60);
  }
}
const cov = (g: Game, vehicle: boolean, x: number, z: number, t: Squad['team']) => (vehicle ? '' : g.world.wading(x, z) ? 'water' : g.cover(x, z, t) ?? '');
function self(g: Game, p: Player): SelfInfo {
  const s = p.ent!, sq = s.sq, near = g.nearSquadMan(p);
  return {
    ent: p.dead ? 0 : s.id, hp: p.dead ? 0 : s.hp / s.maxhp, dead: p.dead, wait: p.respawn, ep: p.epoch, seq: p.lastSeq, c: p.c, supp: suppressed(sq), pin: stuck(sq),
    cov: cov(g, s.vehicle, s.x, s.z, s.team), fast: s.fast, heal: s.rest > 0 || (sq ? sq.men.some(m => m.mended) : s.mended), hq: g.world.inHQ(s.x, s.z, p.team), rep: s.vehicle && s.hp < s.maxhp && g.t - s.lastCombat > REPAIR.after,
    sq: sq && !p.dead ? { type: sq.type, n: soldiersOf(sq).length, lead: sq.leader === p, pace: sq.mods.pace, state: g.squadState(sq), hp: sq.men.filter(m => !m.officer).map(m => Math.round(m.hp / m.maxhp * 100) / 100) } : null, near: near ? near.sq!.type : null,
  };
}
const r1 = (v: number) => Math.round(v * 10) / 10;
function squadInfo(g: Game, q: Squad, known: Set<number>): SquadInfo {
  const T = TYPES[q.type], men = aliveMen(q), own = soldiersOf(q), o = q.order, path: number[] = [], at = (t: Squad | null) => t && t.alive && t.men.some(m => known.has(m.id)) ? [r1(t.px), r1(t.pz)] : [];
  // an order on an officer knows where he was last seen, and nothing since
  const aim = (n: Order) => (n.seen === null ? at(n.sq) : [r1(n.x), r1(n.z)]); if (o.k === 'attack') path.push(...aim(o)); else for (const w of q.path) path.push(r1(w.x), r1(w.z));
  const v = T.vehicle ? men[0] : null;
  return {
    id: q.id, type: q.type, n: own.length, off: men.length - own.length, hp: own.reduce((a, m) => a + m.hp / m.maxhp, 0) / T.men, x: r1(q.px), z: r1(q.pz), o: o.k, path,
    q: q.queue.flatMap(n => (n.k === 'attack' ? aim(n) : [r1(n.x), r1(n.z)])), nq: q.queue.length, supp: suppressed(q) && q.order.k !== 'retreat', pin: stuck(q), setup: !!T.heavy && q.setupT >= (WEAP[T.heavy].setup ?? 0), moving: q.moving,
    cov: cov(g, !!v, q.px, q.pz, q.team), fill: q.refill && !!men.length ? Math.min(1, q.fillT / SQUAD.reinforceTime) : -1, fast: men.some(m => m.fast), heal: men.some(m => m.mended), rep: !!v && v.hp < v.maxhp && g.t - v.lastCombat > REPAIR.after, lead: q.leader?.id ?? -1, hq: g.world.inHQ(q.px, q.pz, q.team),
  };
}
function slowInfo(g: Game, p: Player, view: SnapHead['view'], known: Set<number>): SlowInfo {
  const tm = g.teams[p.team], field = view === 'field';
  return {
    points: g.points.map(q => ({ own: q.own, prog: field ? 0 : Math.round(q.prog), con: !field && q.contested })),
    pings: view === 'spec' ? [] : (Object.keys(tm.pings) as PingKind[]).flatMap(c => { const q = tm.pings[c]!; return g.t < q.until ? [{ x: r1(q.x), z: r1(q.z), c }] : []; }), smokes: g.smokes.map(s => ({ id: s.id, x: r1(s.x), z: r1(s.z), team: s.team, left: r1(s.until - g.t) })), satchels: satchelsFor(g, p, view), reveal: g.reveal[p.team], broken: g.world.broken,
    pieces: g.pieceStates(view === 'spec' ? null : p.team),
    mates: [...g.players.values()].filter(m => m.role !== 'spectator' && (m.team === p.team || view === 'spec')).map(m => ({ id: m.id, ent: m.ent && !m.dead && known.has(m.ent.id) ? m.ent.id : 0, up: !m.dead })),
    cmd: field ? null : {
      mp: Math.floor(tm.mp), inc: g.income(p.team), queue: [...tm.queue], prod: tm.queue.length ? tm.prodT / TYPES[tm.queue[0]].build : 0,
      tickets: [g.teams[0].tickets, g.teams[1].tickets], strike: Math.ceil(tm.strikeCd), squads: view === 'spec' ? [] : g.squadsOf(p.team).map(q => squadInfo(g, q, known)),
      spots: view === 'spec' ? [] : [...tm.spots.values()].filter(s => g.t < s.until).map(s => ({ id: s.id, x: r1(s.x), z: r1(s.z), c: s.c, what: s.what })),
      fire: view === 'spec' ? [] : g.confirmed(p.team).map(f => ({ ...f, x: r1(f.x), z: r1(f.z), left: r1(f.left) })), officers: g.hasOfficer(p.team), rally: view === 'cmd' && tm.rally ? { x: r1(tm.rally.x), z: r1(tm.rally.z) } : null,
    },
  };
}
