// The match itself. Runs only on the server: no graphics, no networking, no clock and no Math.random,
// so a match can be replayed from its seed and tested at any speed.
import {
  ECONOMY, CAP_R, clamp, COLORS, confirms, dd2, DIFFICULTY, FIRE, FOLLOW_R, HMG, JOIN_RANGE, kitOf, lerp, MAX_QUEUE, PINNED, mulberry, OFFICER, other, PING_TIME, VIEW,
  SQUAD, REPAIR, sightOf, SMOKE, STRIKE, STUCK, SUPPLY, TAU, turn, TYPES, unitName, COVER, vehicleOf, WADE, WEAP, whyNoFire, wrapA, AI_STYLES, type AiStyle, type StyleChoice,
  type Difficulty, type PingKind, type Rng, type SquadType, type Team, type WeaponKey, COMBAT, HQ_GUN, type Damage, type WeaponDef,
  hurt, parts, share, DUMP, MORTAR, MORTAR_PIT, PIECES, TOWER,
} from '../shared/defs.ts';
import { afterShot, aimDir, BTN, eyeHeight, mortarAim, newCtl, spreadOf, stepControl, type Cmd, type Ctl } from '../shared/control.ts';
import { mortarShot, thrownShot, type Shot } from '../shared/flight.ts';
import { favor, ranged, scatterAt, type Ranged } from './mortar.ts';
import { buffNote, LEAD_NOTE } from '../shared/lead.ts';
import type { Probe } from '../shared/probe.ts';
import type { GameEvent, Target } from '../shared/protocol.ts';
import { onFeet } from '../shared/stance.ts';
import { DECK, rayPost, World, type Obstacle, type Piece, type Vec2, type Vec3 } from '../shared/world.ts';
import { commanderAI, depth, type Brain } from './ai.ts';
import { behindWall, ducked, sightTo } from './crouch.ts';
import { heightOf, lowBody, rayMan, received, stuck, suppressed, type Pose } from './stance.ts';
import { fought, medics, rest } from './medic.ts';
import { armFor, playerHit, shakenAim, soldiersOf, steady, stepIn, stepOut } from './lead.ts';
import { refreshMods, setLeader, type Mods } from './buffs.ts';
import { detonate, loseSatchel, type Satchel } from './satchel.ts';
import { rallyPlace } from './rally.ts';

export type OrderKind = 'move' | 'amove' | 'attack' | 'stop' | 'retreat';
export interface Order { k: 'idle' | OrderKind; x: number; z: number; sq: Squad | null; /** which way to face on arrival */ face: number | null;
  /** attack: an officer on his own, instead of a squad */ man: Soldier | null;
  /** Attack: an order given on an officer on his own only follows what its side can see. true: in sight; false: out of sight, and x, z is where he was last seen; null: an order on a squad, which is followed anywhere */ seen: boolean | null }
export interface Soldier {
  id: number; team: Team; sq: Squad | null; w: WeaponKey; hp: number; maxhp: number; x: number; z: number; yaw: number; tyaw: number;
  cd: number; ammo: number; /** what a player left in his other weapons */ mags: Record<WeaponKey, number> | null; rel: number; rt: number; tgt: Soldier | null; alive: boolean; deadT: number; moving: boolean;
  /** the player whose keys move this body right now */ ctl: Player | null;
  officer: boolean; color: number; inactive: boolean; vehicle: boolean; lastCombat: number; /** near a supply truck: fires and reloads faster */ fast: boolean;
  /** when he last fought in a way that lastCombat leaves out: see fought() in medic.ts */ acted: number; /** the medics are at work on him */ mended: boolean; /** an officer: health a second he is getting back by himself */ rest: number;
  // in a squad led by a player: stay put, or run to a place near the leader (follow) or to cover
  follow: boolean; goal: Vec2 | null; way: Vec2 | null; /** `way` is as near as he can get: nothing lies beyond it */ wayEnd: boolean; wayT: number; coverT: number;
}
export interface Squad {
  id: number; team: Team; type: SquadType; men: Soldier[]; cx: number; cz: number; px: number; pz: number; face: number;
  order: Order; queue: Order[]; path: Vec2[]; repath: number; setupT: number; /** the suppression meter, and what it had made of the squad a tick ago (1: suppressed, 2: pinned): that takes a little less to go on. Ask suppressed() and stuck() in stance.ts */ supp: number; shook: 0 | 1 | 2; leader: Player | null;
  mortarCd: number; mtgt: Soldier | null; /** what a mortar crew has ranged in on */ ranged: Ranged | null; moving: boolean; alive: boolean;
  /** the computer commander's plan: which point this squad is meant to be at, or -1 */ post: number;
  /** how long the squad has been waiting for stragglers */ waitT: number;
  /** the middle of a set-up HMG's arc, and how long its crew has seen enemies only outside it */ arc: number | null; turnT: number;
  /** which way an HMG was told to face, whether it has turned to a flank since, and for how long nothing has been in sight */ hold: number | null; away: boolean; calmT: number;
  /** told to fill up at HQ, and seconds spent on the next man */ refill: boolean; fillT: number;
  /** the set piece it mans: nobody commands it, and it never moves */ fixed: Piece | null;
  /** its own hit, damage and pace modifiers, buffs included: see buffs.ts */ mods: Mods;
}
/** seconds an officer goes on gesturing after he has sent a message, so that a quick one shows too */
export const TALK_TIME = 1.5;
export interface Player {
  id: number; name: string; team: Team; role: 'commander' | 'officer' | 'spectator'; color: number; connected: boolean;
  /** true while this player sees the command view (always for commanders; toggled with Tab in the sandbox) */ commanding: boolean;
  officer: Soldier | null; ent: Soldier | null; c: Ctl; dead: boolean; respawn: number; epoch: number;
  cmds: Cmd[]; tokens: number; lastSeq: number; viewTime: number; kills: number; deaths: number;
  eye: Vec2; seen: Map<number, number>;
  /** has the chat open, or sent something a moment ago: game time until which he still makes the gesture. See talk() */ typing: boolean; talkT: number;
}
export interface Shell { x: number; z: number; t: number; T: number; team: Team; src: Soldier; w: 'mortar' | 'grenade' | 'smoke' }
/** a smoke canister burning on the ground */
export interface Smoke { id: number; x: number; z: number; team: Team; until: number }
export interface GameConfig { seed: number; difficulty: Difficulty; tickets: number; sandbox: boolean; cheats?: boolean; style?: StyleChoice }
export interface NewPlayer { id: number; name: string; team: Team; role: Player['role']; color: number }
interface TeamState { mp: number; queue: SquadType[]; prodT: number; tickets: number; hqCd: number; aiT: number; ai: boolean; style: AiStyle; brain: Brain; bonus: number; /** seconds until an airstrike can be called */ strikeCd: number; /** the commander's latest ping of each color */ pings: Partial<Record<PingKind, { x: number; z: number; until: number }>>; /** each officer's latest pings to the commander */ spots: Map<string, Spot>; /** enemy squads our own squads can see, and since when; kept only while nobody plays an officer */ watched: Map<number, { x: number; z: number; since: number }>; /** where the commander sends newly built squads: see rally.ts */ rally: Vec2 | null }
interface Spot { id: number; x: number; z: number; c: PingKind; what: string; until: number }
interface Strike { x: number; z: number; dir: number; t: number; n: number; team: Team; /** where the bombs in the air will land, in order */ falling: Vec2[] }
/** seconds from leaving the plane to the ground: nobody is told where a bomb lands before that */
export const BOMB_FALL = 1.2;
/** the share of a bullet's damage left after so many metres */
const falloff = (w: WeaponDef, d: number) => (w.fallMin === undefined || d <= w.fallFrom! ? 1 : d >= w.fallTo! ? w.fallMin : lerp(1, w.fallMin, (d - w.fallFrom!) / (w.fallTo! - w.fallFrom!)));
/** what one shot adds to the suppression of whoever is so many metres from the gun: less and less up to the range of the weapon, nothing where its bullets no longer come */
export const suppAt = (w: WeaponDef, d: number) => (d > goneAt(w) ? 0 : w.supp * lerp(1, w.suppFar ?? 1, Math.min(1, d / w.range)));
const goneAt = (w: WeaponDef) => w.gone ?? Infinity;
/** how far the computer's men look for targets: no further than a bullet flies */
const reachOf = (w: WeaponDef) => Math.min(w.range, goneAt(w));
/** what goes off. `reach`: see WeaponDef; only things that land by themselves have it */
interface Blast { dmg: Damage; radius?: number; edge?: number; reach?: number; supp?: number; speed?: number; /** goes off at ground level: walls shield those behind them */ low?: boolean; /** a dump going up: bigger, and it burns */ big?: boolean; /** spares nobody: his own side feels it too, and so does whoever set it off */ all?: boolean }
interface Projectile { id: number; p: Vec3; d: Vec3; left: number; team: Team; src: Soldier; w: WeaponKey }

const idle = (): Order => ({ k: 'idle', x: 0, z: 0, sq: null, face: null, man: null, seen: null });
export const aliveMen = (sq: Squad) => sq.men.filter(m => m.alive);
const BOTH: Team[] = [0, 1];

export class Game {
  readonly world: World; readonly cfg: GameConfig; readonly rng: Rng;
  t = 0; private nextId = 1; private visT = 0;
  teams: TeamState[]; squads: Squad[] = []; soldiers: Soldier[] = []; shells: Shell[] = []; projectiles: Projectile[] = []; strikes: Strike[] = []; smokes: Smoke[] = []; satchels: Satchel[] = []; private projId = 1;
  points: { x: number; z: number; name: string; vp: boolean; own: -1 | Team; prog: number; contested: boolean }[];
  vis: [Set<Soldier>, Set<Soldier>] = [new Set(), new Set()];
  players = new Map<number, Player>();
  over: Team | null = null; events: GameEvent[] = [];
  private vehicles: Soldier[] = [];
  /** the supply truck, if the map has one. t: seconds until the next. post: the point it is driving to */ supply: { t: number; sq: Squad | null; post: number; think: number; manT: number } = { t: SUPPLY.first, sq: null, post: -1, think: 0, manT: 0 };
  /** for each of the map's set pieces: who mans it, and which sides know where it is */ pieces: { sqs: Squad[]; seen: [boolean, boolean] }[] = [];
  private history: { t: number; pos: Map<number, Pose> }[] = [];
  /** cheats: a side that sees everything, and a computer commander that does nothing */ reveal: [boolean, boolean] = [false, false]; freezeAI = false;

  /** measures each part of step() for the performance log; null: nothing is measured */ probe: Probe | null = null;

  constructor(world: World, cfg: GameConfig, players: NewPlayer[]) {
    this.world = new World(world.map); /* its own copy: walls break */ this.cfg = cfg; this.rng = mulberry(cfg.seed);
    this.teams = BOTH.map(() => ({ mp: ECONOMY.start, queue: [], prodT: 0, tickets: cfg.tickets, hqCd: 0, aiT: 1, ai: false, style: 'balanced' as AiStyle, brain: { obj: -1, strike: false, since: 0 }, bonus: 1, strikeCd: STRIKE.first, pings: {}, spots: new Map(), watched: new Map(), rally: null }));
    this.points = world.map.points.map(p => ({ x: p.x, z: p.z, name: p.name, vp: !!p.vp, own: -1, prog: 0, contested: false }));
    for (const p of players) this.addPlayer(p);
    for (const t of BOTH) {
      const humans = players.some(p => p.team === t && p.role !== 'spectator');
      this.teams[t].ai = !humans || (!cfg.sandbox && !players.some(p => p.team === t && p.role === 'commander'));
      if (!humans) { // an AI commander helping human officers stays balanced
        this.teams[t].bonus = DIFFICULTY[cfg.difficulty].bonus; const all = Object.keys(AI_STYLES) as AiStyle[];
        this.teams[t].style = !cfg.style || cfg.style === 'random' ? all[Math.floor(this.rng() * all.length)] : cfg.style;
      }
      this.spawnSquad(t, 'rifle', this.hqX(t, 12), world.map.hq[t].z);
    }
    for (const p of this.world.pieces) this.manPiece(p);
    this.computeVis();
  }

  // ---------- small helpers ----------
  rnd(a: number, b: number) { return a + this.rng() * (b - a); }
  /** does anyone in this list see that soldier? Within 5 m nothing hides you */
  private seenBy(eyes: Soldier[], e: Soldier) { return eyes.some(o => this.spots(o, e, sightOf(o.w))); }
  /** the x coordinate `d` metres in front of a team's HQ */
  hqX(t: Team, d: number) { return this.world.map.hq[t].x + (t ? -d : d); }
  private facing(t: Team) { return t ? -Math.PI / 2 : Math.PI / 2; }
  cover(x: number, z: number, t: Team) { return this.world.wading(x, z) ? null : this.world.terrainCover(x, z) ?? (this.vehicles.some(v => v.alive && v.team === t && dd2(v.x, v.z, x, z) < COVER.vehicle ** 2) ? 'vehicle' : null); }
  owned(t: Team) { return this.points.filter(p => p.own === t).length; }
  private vps(t: Team) { return this.points.filter(p => p.vp && p.own === t).length; }
  income(t: Team) { return Math.round((ECONOMY.base + ECONOMY.sector * this.owned(t)) * this.teams[t].bonus); }
  /** the squads a commander has, so not the supply truck or the men of a set piece */
  squadsOf(t: Team) { return this.squads.filter(q => q.alive && q.team === t && q.type !== 'truck' && !q.fixed); }
  say(text: string, to: { team?: Team; player?: number }) { this.events.push({ e: 'msg', text, ...to }); }

  // ---------- players ----------
  private addPlayer(n: NewPlayer) {
    const p: Player = {
      ...n, connected: true, commanding: n.role === 'commander' || (this.cfg.sandbox && n.role !== 'spectator'), officer: null, ent: null,
      c: newCtl(0, 0, 0), dead: false, respawn: 0, epoch: 0, cmds: [], tokens: 0, lastSeq: 0, viewTime: 0, kills: 0, deaths: 0, eye: { x: 0, z: 0 }, seen: new Map(), typing: false, talkT: 0,
    };
    this.players.set(p.id, p);
    if (n.role === 'officer' || (this.cfg.sandbox && n.role === 'commander')) {
      const o = this.mkSoldier(n.team, null, 'revolver', OFFICER.hp, 0, 0);
      o.officer = true; o.color = n.color % COLORS.length; p.officer = o; this.placeOfficer(p);
    }
  }
  private placeOfficer(p: Player) {
    const o = p.officer!, hq = this.world.map.hq[p.team];
    Object.assign(o, { alive: true, hp: o.maxhp, inactive: false, moving: false, deadT: 0, w: 'revolver', ammo: WEAP.revolver.mag, mags: null, rel: 0, cd: 0, x: this.hqX(p.team, 2), z: hq.z + 4 + (p.id % 6) * 1.2, yaw: this.facing(p.team) });
    p.dead = false; this.takeBody(p, o, false, true); if (!p.connected || p.commanding) o.ctl = null;
  }
  /** Point a player's controls at a soldier. He takes over what the man was doing: rounds left, a reload under way, a gun that is set up. handBack() is the other half */
  takeBody(p: Player, s: Soldier, keepYaw = false, fresh = false) {
    const yaw = keepYaw ? p.c.yaw : s.yaw, { ammo: { grenade, smoke }, nade, smk, laid, satch } = p.c;
    const c = (p.c = newCtl(s.x, s.z, yaw, s.w)), w = WEAP[s.w], sq = s.sq; if (s.mags) Object.assign(c.ammo, s.mags); c.ammo[s.w] = s.ammo; c.rel = s.rel; c.cd = Math.max(0, s.cd); if (s.w === 'cannon') c.tur = c.look = wrapA(s.tyaw - s.yaw);
    if (s.w === 'mortar' && sq) c.rel = clamp(sq.mortarCd - (w.crewGap! - w.reload), 0, w.reload); // a crew counts the time between shells instead
    if (w.setup && sq) { c.set = clamp(sq.setupT / w.setup, 0, 1); c.setting = c.set > 0 && c.set < 1; c.setTo = c.set > 0; c.setDir = s.w === 'hmg' && sq.arc !== null ? sq.arc : c.set > 0 ? s.yaw : yaw; }
    if (!fresh) { Object.assign(p.c.ammo, { grenade, smoke }); p.c.nade = nade; p.c.smk = smk; } /* stepping in and out of a squad doesn't refill his pockets */ p.c.laid = laid; p.c.satch = satch; /* not even dying brings the next charge sooner */ p.c.drive = s.vehicle; if (p.ent && !fresh) s.acted = Math.max(s.acted, fought(p.ent)); /* nor does it take him out of a fight */ p.ent = s; s.ctl = p; s.tgt = null; p.eye = { x: s.x, z: s.z }; p.epoch++;
  }
  /** a player lets go of a soldier, who carries on from there */
  handBack(p: Player, s: Soldier) {
    const c = p.c, sq = s.sq, w = WEAP[s.w]; s.moving = false; if (s.ctl !== p) return; s.ctl = null; if (s.w === 'jeepmg') return; /* its gunner fires by himself, and counts his own rounds */ s.mags = { ...c.ammo }; s.ammo = c.ammo[s.w]; s.rel = c.rel; s.cd = c.cd; if (!sq) return;
    if (s.w === 'mortar') sq.mortarCd = c.rel > 0 ? c.rel + w.crewGap! - w.reload : Math.max(0, sq.mortarCd);
    if (w.setup) { sq.setupT = c.set * w.setup; sq.arc = s.w === 'hmg' && c.set >= 1 ? c.setDir : null; if (c.set > 0) sq.face = c.setDir; }
  }
  private releaseSquad(p: Player) { // the next player in the squad leads it, or it goes back to the commander
    const s = p.ent, sq = s?.sq; if (!s || !sq) return; if (s === p.officer) { stepOut(this, p); return; }
    this.handBack(p, s);
    if (sq.leader !== p) return; this.settle(sq);
    setLeader(sq, sq.men.find(m => m.alive && m.ctl)?.ctl ?? null);
    if (!sq.leader) this.unled(sq, s, 0);
  }
  /** nobody leads the squad any more: it waits for orders round this man. back: how far behind him its middle is, so that he already stands in his place, see updateSquad() */
  unled(sq: Squad, s: Vec2, back: number) { sq.order = idle(); sq.queue = []; sq.path = []; sq.cx = s.x - Math.sin(sq.face) * back; sq.cz = s.z - Math.cos(sq.face) * back; }
  takeLead(p: Player, sq: Squad) { setLeader(sq, p); this.settle(sq); sq.order = idle(); sq.path = []; sq.queue = []; }
  /** everyone stays where they are until the leader has gone well ahead */
  settle(sq: Squad) { for (const m of sq.men) { m.follow = false; m.goal = m.way = null; m.coverT = 1.5; } }
  squadState(sq: Squad): 'hold' | 'follow' | 'fight' { const men = sq.men.filter(m => m.alive && !m.ctl); return men.some(m => m.follow) ? 'follow' : men.some(m => m.tgt?.alive) ? 'fight' : 'hold'; }
  setConnected(p: Player, on: boolean) {
    if (p.connected === on) return;
    p.typing = false; p.connected = on; p.cmds = []; p.tokens = 0; p.lastSeq = 0; p.epoch++;
    const s = p.ent; if (!s || p.dead || p.commanding) return;
    if (!on) { if (s.sq) this.releaseSquad(p); else this.handBack(p, s); return; }
    if (s.ctl) { p.officer!.inactive = false; this.placeOfficer(p); return; } // somebody else took that body meanwhile
    this.takeBody(p, s);
    if (s.sq && !s.sq.leader) this.takeLead(p, s.sq);
  }
  /** An officer in the field opens the chat, closes it, or has `said` something. Everyone who sees him sees him talk, but only viewFor() says to whom, and nobody is sent the words from here */
  talk(p: Player, on: boolean, said = false) { const here = p.role !== 'spectator' && !p.commanding && !p.dead && p.connected; p.typing = on && here; if (said && here) p.talkT = this.t + TALK_TIME; }
  removePlayer(id: number) {
    const p = this.players.get(id); if (!p) return;
    this.setConnected(p, false); this.players.delete(id); loseSatchel(this, p); for (const [k, s] of this.teams[p.team].spots) if (s.id === id) this.teams[p.team].spots.delete(k);
    if (p.officer) this.soldiers = this.soldiers.filter(s => s !== p.officer);
    if (p.role === 'commander' && !this.hasCommander(p.team)) this.teams[p.team].ai = true;
  }
  hasCommander(t: Team) { return [...this.players.values()].some(p => p.team === t && p.role === 'commander' && p.connected); }
  /** does somebody play an officer on this side? */
  hasOfficer(t: Team) { return [...this.players.values()].some(p => p.team === t && p.role === 'officer' && p.connected); }
  canCommand(p: Player) { return p.role !== 'spectator' && p.commanding && this.over === null; }

  /** What an officer is pointing at. Only enemies he can see count, where they stood on his screen, so a ping can't feel around for hidden ones */
  private nameSpot(p: Player, x: number, z: number) {
    const when = clamp(p.viewTime, this.t - 0.4, this.t); let best: Soldier | null = null, bd = 0.8;
    for (const s of this.soldiers) { if (!s.alive || s.inactive || s.team === p.team || !p.seen.has(s.id)) continue; const q = this.past(s, when), d = Math.hypot(q.x - x, q.z - z) - (vehicleOf(s.w)?.hitR ?? 0.4); if (d < bd) { bd = d; best = s; } }
    if (best) return `enemy ${unitName(best.w)}`;
    const at = this.pieceNear(x, z); if (at && this.standing(at)) { if (p.ent && this.world.los(p.ent.x, p.ent.z, at.x, at.z)) this.pieces[at.i].seen[p.team] = true; return `${p.team ? '' : 'enemy '}${PIECES[at.kind].toLowerCase()}`; }
    if (this.world.houses.some(h => x > h.x0 - 0.5 && x < h.x1 + 0.5 && z > h.z0 - 0.5 && z < h.z1 + 0.5)) return 'house';
    return this.world.inHQ(x, z, other(p.team)) ? 'enemy HQ' : this.points.find(q => dd2(q.x, q.z, x, z) < CAP_R * CAP_R)?.name ?? '';
  }
  /** an officer with binoculars up points something out to the commander */
  spot(p: Player, x: number, z: number, c: PingKind = 'red') {
    if (p.role === 'spectator' || p.commanding || p.dead || !p.ent || p.c.wpn !== 'binoc' || this.over !== null || Math.abs(x) > this.world.hx || Math.abs(z) > this.world.hz || Math.hypot(x - p.ent.x, z - p.ent.z) > VIEW.scoped + 5) return;
    const what = this.nameSpot(p, x, z); this.teams[p.team].spots.set(p.id + c, { id: p.id, x, z, c, what, until: this.t + PING_TIME }); this.events.push({ e: 'mark', x, z, name: p.name, c, team: p.team, spot: true, what });
    this.say(this.hasCommander(p.team) || this.cfg.sandbox ? 'Pinged for your commander' : 'Pinged: the computer may call an airstrike there', { player: p.id });
  }

  nearSquadMan(p: Player): Soldier | null {
    if (!p.ent || p.dead || p.ent !== p.officer || p.ent.sq) return null;
    let best: Soldier | null = null, bd = JOIN_RANGE;
    for (const s of this.soldiers) {
      if (!s.alive || s.team !== p.team || !s.sq || s.ctl || s.w === 'truck' || s.sq.fixed || s.sq.order.k === 'retreat') continue;
      const d = Math.hypot(s.x - p.ent.x, s.z - p.ent.z) - (s.vehicle ? 1.8 : 0); if (d < bd) { bd = d; best = s; }
    }
    return best;
  }
  joinSquad(p: Player) {
    const near = this.nearSquadMan(p); if (!near) return;
    const sq = near.sq!, o = p.officer!, T = TYPES[sq.type]; this.handBack(p, o);
    if (near.vehicle) { o.inactive = true; o.tgt = null; this.takeLead(p, sq); this.takeBody(p, near); this.say(near.w === 'jeepmg' ? 'Driving the Jeep — your gunner fires on his own' : 'Driving the Tank — the gun follows where you look', { player: p.id }); return; }
    stepIn(this, p, sq); const lead = sq.leader === p, note = [LEAD_NOTE[sq.type], buffNote()].filter(Boolean).join('; all of you: '); this.say(lead ? `You lead the ${T.name}${note ? `: ${note}` : ''}` : `Joined ${sq.leader!.name}'s ${T.name}${buffNote() && `. All of you: ${buffNote()}`}`, { player: p.id });
  }
  leaveSquad(p: Player) {
    const s = p.ent, o = p.officer; if (!s || !s.sq || !o || p.dead) return; if (s === o) { const T = TYPES[s.sq.type]; stepOut(this, p); this.takeBody(p, o, true); this.say(`Left the ${T.name}`, { player: p.id }); return; }
    const yaw = wrapA(p.c.yaw + p.c.look), name = TYPES[s.sq.type].name;
    this.releaseSquad(p);
    const r = vehicleOf(s.w)!.r + 0.9; o.x = s.x + Math.cos(s.yaw) * r; o.z = s.z - Math.sin(s.yaw) * r;
    this.world.pushOut(o, 0.35); o.inactive = false; o.yaw = yaw; if (o.w !== 'revolver') { o.w = 'revolver'; o.ammo = o.mags?.revolver ?? WEAP.revolver.mag; o.rel = 0; }
    this.takeBody(p, o); this.say(`Left the ${name}`, { player: p.id });
  }
  /** sandbox only: the prototype's Tab switch, including the walk back to HQ */
  toggleView(p: Player) {
    if (!this.cfg.sandbox || !p.officer || p.role === 'spectator') return;
    if (p.dead) { this.say('Your officer is still being replaced…', { player: p.id }); return; }
    if (p.commanding) { p.commanding = false; this.takeBody(p, p.officer); return; }
    if (!this.world.inHQ(p.ent!.x, p.ent!.z, p.team)) { this.say('Return to the HQ zone to take command', { player: p.id }); return; }
    if (p.ent!.sq) this.leaveSquad(p);
    this.handBack(p, p.officer); p.commanding = true; p.typing = false; p.talkT = 0; p.epoch++;
  }

  // ---------- creating things ----------
  private mkSoldier(team: Team, sq: Squad | null, w: WeaponKey, hp: number, x: number, z: number): Soldier {
    const yaw = this.facing(team);
    const s: Soldier = { id: this.nextId++, team, sq, w, hp, maxhp: hp, x, z, yaw, tyaw: yaw, cd: this.rnd(0, 1), ammo: WEAP[w].mag, mags: null, rel: 0, rt: this.rnd(0, 0.4), tgt: null, alive: true, deadT: 0, moving: false, ctl: null, officer: false, color: 255, inactive: false, vehicle: !!vehicleOf(w), lastCombat: -99, fast: false, acted: -99, mended: false, rest: 0, follow: false, goal: null, way: null, wayEnd: false, wayT: 0, coverT: 0 };
    this.soldiers.push(s); return s;
  }
  spawnSquad(team: Team, type: SquadType, x: number, z: number, men = TYPES[type].men): Squad {
    const T = TYPES[type];
    const sq: Squad = { id: this.nextId++, team, type, men: [], cx: x, cz: z, px: x, pz: z, face: this.facing(team), order: idle(), queue: [], path: [], repath: 0, setupT: 0, supp: 0, shook: 0, leader: null, mortarCd: 3, mtgt: null, ranged: null, moving: false, alive: true, post: -1, waitT: 0, arc: null, turnT: 0, hold: null, away: false, calmT: 0, refill: false, fillT: 0, fixed: null, mods: { hit: 1, taken: 1, pace: 1 } }; refreshMods(sq);
    for (let i = 0; i < men; i++) sq.men.push(this.mkSoldier(team, sq, i === 0 && T.heavy ? T.heavy : armFor(sq), T.hp, x + this.rnd(-2, 2), z + this.rnd(-2, 2)));
    this.squads.push(sq); return sq;
  }

  // ---------- set pieces: a mortar, a tower or a dump that belongs to the Axis ----------
  private manPiece(p: Piece) {
    const sqs: Squad[] = [], put = (type: SquadType, men: number, r: number, from: number, of: number) => {
      const sq = this.spawnSquad(1, type, p.x, p.z, men); sq.fixed = p; sqs.push(sq);
      sq.men.forEach((m, i) => { const a = (from + i + 0.5) / of * TAU, k = type === 'mortar' && !i ? 0 : r; m.x = p.x + Math.sin(a) * k; m.z = p.z + Math.cos(a) * k; });
    };
    if (p.kind === 'mortar') put('mortar', MORTAR_PIT.crew, 1.6, 0, MORTAR_PIT.crew);
    if (p.kind === 'tower') for (let i = 0, n = TYPES.sniper.men; i < TOWER.teams; i++) put('sniper', n, DECK - 0.8, i * n, TOWER.teams * n);
    this.pieces.push({ sqs, seen: [false, true] });
  }
  /** one of a tower's crew, up on its platform */
  private onTower(s: Soldier) { return s.sq?.fixed?.kind === 'tower'; }
  /** not destroyed yet. For a mortar the crew counts */
  standing(p: Piece) { return p.ob ? !p.ob.broken : this.pieces[p.i].sqs.some(q => q.alive); }
  /** what a side knows of each set piece. 0: nothing, 1: where it stands, 2: that it is destroyed */
  pieceStates(t: Team | null) { return this.world.pieces.map(p => (t !== null && !this.reveal[t] && !this.pieces[p.i].seen[t] ? 0 : this.standing(p) ? 1 : 2)); }
  private pieceNear(x: number, z: number) { return this.world.pieces.find(p => Math.abs(x - p.x) < 4.6 && Math.abs(z - p.z) < 4.6); }
  /** the men of a set piece turn towards their targets, and that is all they do */
  private holdPost(sq: Squad, men: Soldier[], dt: number) {
    sq.setupT += dt; for (const m of men) { const t = m.tgt?.alive ? m.tgt : sq.mtgt; if (t && m.w !== 'mortar') m.yaw = turn(m.yaw, Math.atan2(t.x - m.x, t.z - m.z), 5 * dt); }
    sq.px = men.reduce((a, m) => a + m.x, 0) / men.length; sq.pz = men.reduce((a, m) => a + m.z, 0) / men.length; if (sq.type === 'mortar') this.updateMortar(sq, men, dt);
  }
  /** a wall has given way. If it was a tower, everyone on it goes down with it; a dump blows up; a bridge takes the vehicles on it into the river */
  private fell(o: Obstacle, src: Soldier | null) {
    if (o.body === 'bridge') { this.bridgeDown(o, src); return; } if (!o.body) return; const p = this.world.pieces[o.piece], { x, z } = p; this.lost(p);
    if (o.body === 'dump') { this.explode(p, null, src, { ...DUMP, big: true }); return; }
    for (const q of this.pieces[p.i].sqs) for (const m of q.men) this.damage(m, { bullet: 0, explosion: 1e6, piercing: 0 }, src?.team === m.team ? null : src, { x, z });
  }
  private bridgeDown(o: Obstacle, src: Soldier | null) {
    const W = this.world, x = (o.x0 + o.x1) / 2, z = (o.z0 + o.z1) / 2, near = this.points.find(p => dd2(p.x, p.z, x, z) < 40 ** 2); for (const t of BOTH) this.say(`A bridge${near ? ` near ${near.name}` : ''} has been destroyed`, { team: t });
    for (const s of [...this.soldiers]) if (s.alive && s.vehicle && W.inSpan(o, s.x, s.z) && W.wading(s.x, s.z)) this.damage(s, { bullet: 0, explosion: 1e6, piercing: 1e6 }, src?.team === s.team ? null : src, { x, z });
    for (const q of this.squads) if (q.alive && q.path.length && W.crosses(o, { x: q.cx, z: q.cz }, q.path)) { if (q.order.k === 'attack') q.repath = 0; else q.path = this.route(q, q.order.x, q.order.z); } // whoever meant to cross it looks for another way
  }
  private lost(p: Piece) { const n = PIECES[p.kind]; this.pieces[p.i].seen[0] = true; this.say(`Enemy ${n.toLowerCase()} destroyed`, { team: 0 }); this.say(`${n} lost`, { team: 1 }); }

  // ---------- orders: a plain order replaces everything; a queued one waits its turn; stop and retreat always clear ----------
  order(sq: Squad, k: OrderKind, x = 0, z = 0, target: Squad | Soldier | null = null, queued = false, face: number | null = null) {
    if (sq.leader || !sq.alive || sq.fixed) return; const man = target && !('men' in target) ? target : null; if (man) ({ x, z } = man);
    const o: Order = { k, x: clamp(x, -this.world.hx + 2, this.world.hx - 2), z: clamp(z, -this.world.hz + 2, this.world.hz - 2), sq: target && 'men' in target ? target : null, face, man, seen: man ? true : null };
    if (queued && k !== 'stop' && k !== 'retreat' && (sq.order.k !== 'idle' || sq.queue.length)) { if (sq.queue.length < 12) sq.queue.push(o); return; }
    sq.queue = []; this.startOrder(sq, o);
  }
  private nextOrder(sq: Squad) { const { face } = sq.order; sq.order = idle(); sq.path = []; const o = sq.queue.shift(); if (o) this.startOrder(sq, o); else if (face !== null) { sq.face = face; if (TYPES[sq.type].heavy === 'hmg') sq.hold = face; } }
  /** Keeps an attack order on its target, with x, z where that is, and says whether there is still something to attack. An officer who joins a squad in sight becomes an order on that squad.
   *  Out of sight nothing is found out: not that he died, nor that he joined one. They just go and look where he was last seen */
  private track(t: Team, o: Order) {
    if (o.seen === null) { if (o.sq) { o.x = o.sq.px; o.z = o.sq.pz; } return !!o.sq?.alive; }
    const vis = this.vis[t], see = (s: Soldier) => s.alive && !s.inactive && vis.has(s);
    if (o.man) {
      const s = o.man, p = [...this.players.values()].find(p => p.officer === s); if (!s.alive || !p || p.dead) { if (!s.alive && vis.has(s)) return false; o.man = null; } // forget him: he comes back at HQ as the same soldier
      else { const q = p.ent?.sq; /* a driver's own body is put away */ if (q?.men.some(see)) { o.sq = q; o.man = null; } }
    }
    if (o.sq && !o.sq.alive) { if (o.sq.men.some(m => vis.has(m))) return false; o.sq = null; }
    if (o.man && see(o.man)) { o.seen = true; o.x = o.man.x; o.z = o.man.z; } else if (o.sq?.men.some(see)) { o.seen = true; o.x = o.sq.px; o.z = o.sq.pz; } else o.seen = false; return true;
  }
  /** is this enemy what the squad was told to attack? */
  private wanted(sq: Squad | null, e: Soldier) { const o = sq?.order; return o?.k === 'attack' && (o.man ? e === o.man : !!o.sq && e.sq === o.sq); }
  private startOrder(sq: Squad, o: Order) {
    sq.hold = null; sq.away = false;
    if (o.k === 'stop' || o.k === 'idle') { sq.order = idle(); sq.path = []; return; }
    if (o.k === 'attack') { sq.order = o; sq.path = []; sq.repath = 0; return; }
    if (o.k === 'retreat') { o.x = this.hqX(sq.team, 6) + this.rnd(-4, 4); o.z = this.world.map.hq[sq.team].z + this.rnd(-8, 8); }
    sq.order = o; sq.path = this.route(sq, o.x, o.z);
  }

  private route(sq: Squad, x: number, z: number) { return this.world.findPath(sq.cx, sq.cz, x, z, vehicleOf(TYPES[sq.type].weapon)?.r, sq.type === 'tank'); }

  // ---------- combat ----------
  /** the share of each kind of damage that gets through to this soldier or vehicle */
  private takes(t: Soldier) { return (t.sq && !t.officer ? TYPES[t.sq.type] : OFFICER).takes; }
  /** Hurts one soldier or vehicle. A plain number is bullet damage. `from`: where it came from, `up`: how far above the ground there. How he stands and what covers him counts for bullets only: see received() */
  damage(t: Soldier, by: Damage | number, src: Soldier | null, from: Vec2 = src ?? t, up = src?.vehicle ? 2 : 1.3) {
    if (!t.alive || this.over !== null) return;
    if (typeof by === 'number') by = { bullet: by, explosion: 0, piercing: 0 };
    const dmg = hurt(by, this.takes(t), by.bullet > 0 ? received(this, t, from, up) : 1, t.sq?.order.k === 'retreat' ? COMBAT.retreatDmg : 1) * (t.sq?.mods.taken ?? 1);
    t.lastCombat = this.t; t.hp -= dmg;
    if (t.ctl) this.events.push({ e: 'hurt', player: t.ctl.id, d: dmg / 60, x: from.x, z: from.z });
    const killed = t.hp <= 0;
    // a jeep's AI gunner does the shooting, so only count bullets the player fired himself
    if (src?.ctl && src.w !== 'jeepmg') { this.events.push({ e: 'hit', player: src.ctl.id, kill: killed }); if (killed) src.ctl.kills++; }
    if (killed) this.kill(t);
  }
  kill(s: Soldier) {
    if (!s.alive) return;
    s.alive = false; s.hp = 0; s.deadT = 0; s.tgt = null; s.moving = false;
    if (s.vehicle) this.events.push({ e: 'boom', x: s.x, z: s.z, k: s.w === 'cannon' ? 2.2 : 1.6, fire: true });
    if (s.w === 'truck') { const t = other(s.team); this.teams[t].mp = Math.min(ECONOMY.most, this.teams[t].mp + SUPPLY.loot); this.say(`Enemy supply truck destroyed: +${SUPPLY.loot} manpower`, { team: t }); this.say('Our supply truck has been destroyed', { team: s.team }); }
    const owner = [...this.players.values()].find(p => p.ent === s);
    if (owner) {
      owner.dead = true; owner.typing = false; owner.talkT = 0; owner.respawn = OFFICER.respawn; owner.deaths++; owner.epoch++; onFeet(owner.c); loseSatchel(this, owner);
      this.releaseSquad(owner); s.ctl = null; owner.ent = owner.officer;
    }
    const sq = s.sq; if (!sq) return;
    if (sq.fixed?.kind === 'tower' && !sq.fixed.ob!.broken) { const { x, z } = sq.fixed, k = (DECK + 0.7) / Math.max(Math.abs(s.x - x), Math.abs(s.z - z), 0.01); s.x = x + (s.x - x) * k; s.z = z + (s.z - z) * k; } // over the rail
    const heavy = TYPES[sq.type].heavy;
    if (heavy && s.w === heavy) { // someone picks up the crew weapon
      const n = sq.men.find(m => m.alive && !m.ctl) ?? sq.men.find(m => m.alive);
      if (n) { n.w = heavy; n.ammo = WEAP[heavy].mag; n.rel = 0; if (n.ctl) Object.assign(n.ctl.c, { wpn: heavy, ammo: { ...n.ctl.c.ammo, [heavy]: WEAP[heavy].mag }, rel: 0, set: 0, setting: false, ads: 0 }); }
    }
    if (!aliveMen(sq).length) { sq.alive = false; if (sq.fixed?.kind === 'mortar') this.lost(sq.fixed); }
  }
  private suppress(sq: Squad | null, n: number) { if (sq) sq.supp = Math.max(sq.supp, Math.min(STUCK.most, sq.supp + n / TYPES[sq.type].nerve.resist)); }
  /** A shot shakes whoever it was meant for, or struck, and every other enemy squad within `near` metres of where it lands: each of them once, less further from the gun, and a crew only as far as shots get through its armor */
  private shake(w: WeaponDef, from: Soldier, hit: Soldier | null, b: Vec2, near: number) {
    const feel = (m: Soldier) => { if (m.sq) this.suppress(m.sq, suppAt(w, Math.hypot(m.x - from.x, m.z - from.z)) * share(w.dmg, TYPES[m.sq.type].takes)); };
    if (hit) feel(hit); if (near) for (const sq of this.squads) if (sq !== hit?.sq && sq.alive && sq.team !== from.team) { const m = sq.men.find(q => q.alive && dd2(q.x, q.z, b.x, b.z) < near ** 2); if (m) feel(m); }
  }
  /** pinned: too much fire to go on */
  stuck(sq: Squad | null) { return stuck(sq); }
  private pinned(s: Soldier) { return !s.vehicle && suppressed(s.sq) && s.sq!.order.k !== 'retreat'; }
  /** Can they see each other well enough, within `range`? Tall grass shortens it, except for someone who has just been fighting. */
  private spots(a: Soldier, b: Soldier, range: number) {
    const d = Math.sqrt(dd2(a.x, a.z, b.x, b.z)); if (d > range) return false;
    const more = sightTo(this.world, a, b); return more < Infinity && (d + more <= range || d < 6 || this.t - b.lastCombat < 1.5);
  }
  /** the middle of the arc a computer-run gun is held to, if any */
  private arcOf(s: Soldier) { return s.w === 'hmg' && !s.ctl ? s.sq?.arc ?? null : null; }
  private inArc(s: Soldier, x: number, z: number) { const a = this.arcOf(s); return a === null || Math.abs(wrapA(Math.atan2(x - s.x, z - s.z) - a)) <= HMG.arc; }
  /** which way a standing man looks: at his target, else `rest`; a set-up gun stays in its arc */
  private look(m: Soldier, rest: number) { const a = this.arcOf(m), want = m.tgt?.alive ? Math.atan2(m.tgt.x - m.x, m.tgt.z - m.z) : a ?? rest; return a === null ? want : wrapA(a + clamp(wrapA(want - a), -HMG.arc, HMG.arc)); }
  /** a set-up HMG crew that can only see enemies outside its arc packs up and turns to the nearest, or to whom it was told to attack */
  private turnGun(s: Soldier, range: number, since: number) {
    const sq = s.sq!, told = sq.order.k === 'attack' && !!(sq.order.man ?? sq.order.sq), other = (e: Soldier) => told && !this.wanted(sq, e); if (s.tgt && !other(s.tgt)) { sq.turnT = 0; return; }
    const t = this.findTarget(s, range, true); if (t) sq.calmT = 0; if (!t || (s.tgt && other(t))) sq.turnT = 0;
    if (!t && sq.away && sq.hold !== null && (sq.calmT += since) >= HMG.calm) { sq.away = false; sq.calmT = 0; this.relay(sq, sq.hold); return; }
    if (!t || (s.tgt && other(t)) || (sq.turnT += since) < HMG.wait) return; sq.away = true; this.relay(sq, Math.atan2(t.x - s.x, t.z - s.z)); s.tgt = t;
  }
  private relay(sq: Squad, face: number) { sq.turnT = 0; sq.arc = null; sq.setupT = -HMG.pack; sq.face = face; }
  private findTarget(s: Soldier, range: number, anywhere = false) {
    let best: Soldier | null = null, bd = Infinity; const man = s.sq?.order.k === 'attack' ? s.sq.order.man : null, w = WEAP[s.w], hunts = s.w === 'bazooka' && w.dmg.piercing > 0;
    for (const e of this.soldiers) {
      if (!e.alive || e.inactive || e.team === s.team) continue;
      let d = dd2(s.x, s.z, e.x, e.z); if (d > range * range || (!anywhere && !this.inArc(s, e.x, e.z))) continue;
      const pref = this.wanted(s.sq, e); if (hunts && e === man && this.spots(s, e, range)) return e; // unless it was told to get this very man
      if (e.vehicle && !pref && share(w.dmg, TYPES[e.sq!.type].takes) < 0.1) continue; // don't waste bullets on a tank
      const sooner = hunts && e.vehicle && !!best && !best.vehicle; if (hunts && !e.vehicle && best?.vehicle) continue; // a bazooka is for vehicles: men only while there is none to shoot at
      if (pref) d *= 0.4; else if (s.w === 'hmg' && stuck(e.sq)) d *= 3; // rather those still coming, if there are any
      if ((d < bd || sooner) && this.spots(s, e, range)) { bd = d; best = e; }
    }
    return best;
  }
  private aiFire(s: Soldier, t: Soldier) {
    const w = WEAP[s.w], d = Math.hypot(t.x - s.x, t.z - s.z), gs = this.world.stand(s.x, s.z), gt = this.world.stand(t.x, t.z);
    if (w.speed) { // aim where a vehicle will be; at a man's feet, where a blast gets him even if it misses, or at the middle of him if only a direct hit counts
      const was = this.past(t, this.t - 0.3), lead = d / w.speed / 0.3, e = (w.miss! + d * w.missPer!) * (this.pinned(s) ? PINNED.wild : 1) * (s.vehicle && s.moving ? w.moveMiss ?? 1 : 1), y = s.vehicle ? 1.95 : 1.3;
      const to = { x: t.x + (t.x - was.x) * lead + this.rnd(-e, e), y: gt + (t.vehicle ? 1 : w.dmg.explosion > 0 ? 0.2 : heightOf(lowBody(this.world, t)) / 2), z: t.z + (t.z - was.z) * lead + this.rnd(-e, e) };
      this.launch(s, { x: s.x, y: gs + y, z: s.z }, to, s.w); s.lastCombat = this.t; s.cd = 1 / w.rof; if (--s.ammo <= 0) s.rel = w.reload * this.rnd(1, 1.25); return;
    }
    let p = Math.min(COMBAT.most, w.acc) * (1 - (1 - w.accFar!) * d / w.range); // what the target does changes the damage, not this: see damage()
    if (t.vehicle) p *= COMBAT.atVehicle; if (t.ctl) p *= playerHit(t);
    if (t.sq) p *= t.sq.mods.hit;
    if (s.vehicle && s.moving) p *= COMBAT.fromMovingVehicle; if (this.onTower(s)) p *= TOWER.aim;
    if (suppressed(s.sq)) p *= shakenAim(s.sq!);
    const low = lowBody(this.world, t), hit = this.rng() < Math.min(COMBAT.most, p), off = () => (hit ? 0 : this.rnd(-1.2, 1.2));
    const lies = lowBody(this.world, s) === 2, fy = s.vehicle ? s.tyaw : s.yaw, reach = s.vehicle ? 1 : 0.85, back = s.vehicle ? 0.9 : 0;
    const a: Vec3 = { x: s.x + Math.sin(fy) * reach - Math.sin(s.yaw) * back, y: gs + (s.vehicle ? 2 : lies ? 0.4 : s.w === 'hmg' ? 1.15 : 1.27), z: s.z + Math.cos(fy) * reach - Math.cos(s.yaw) * back };
    const b: Vec3 = { x: t.x + off(), y: gt + (hit ? (low ? heightOf(low) - 0.2 : 1.1) : this.rnd(0, 1.2)), z: t.z + off() };
    this.events.push({ e: 'shot', src: s.id, a, b, team: s.team, big: s.vehicle || s.w === 'hmg', hit, dust: this.rng() < 0.6 });
    s.lastCombat = this.t; s.cd = 1 / w.rof * this.rnd(0.85, 1.3); if (--s.ammo <= 0) s.rel = w.reload;
    this.impact(w, b, s.team, s, hit ? t : null, null, hit ? falloff(w, d) * this.rnd(1 - COMBAT.vary, 1 + COMBAT.vary) : 1);
    this.shake(w, s, t, t, s.w === 'hmg' ? STUCK.near : 0); // whether it hits or not
  }
  /** A bullet ends here, in a man or vehicle (`hit`), in a wall, or in neither. `k`: what distance and luck leave of the direct hit. If it carries an explosion, that goes off */
  private impact(w: WeaponDef | typeof HQ_GUN, at: Vec3, team: Team, src: Soldier | null, hit: Soldier | null, wall: Obstacle | null, k = 1, from?: Vec2, up?: number) {
    const dmg = parts(w.dmg, k, 1);
    if (dmg.explosion > 0) this.explode(at, team, src, { dmg, radius: w.radius, edge: w.edge, low: true }, undefined, hit, wall);
    else if (hit) this.damage(hit, dmg, src, from, up); else if (wall && this.world.wear(wall, dmg)) this.fell(wall, src);
  }
  private fireShell(src: Soldier, s: Shot, w: Shell['w'] = 'mortar') {
    this.shells.push({ ...s.b, t: 0, T: s.T, team: src.team, src, w }); this.events.push({ e: 'shell', w, src: src.id, team: src.team, ...s });
  }
  /** a rocket or tank shell: flies straight, and goes off on the first thing it meets */
  private launch(src: Soldier, a: Vec3, to: Vec3, w: WeaponKey) {
    const l = Math.hypot(to.x - a.x, to.y - a.y, to.z - a.z) || 1, d = { x: (to.x - a.x) / l, y: (to.y - a.y) / l, z: (to.z - a.z) / l }, id = this.projId++;
    this.projectiles.push({ id, p: { ...a }, d, left: 150, team: src.team, src, w }); this.events.push({ e: 'proj', id, src: src.id, a, d, v: WEAP[w].speed!, team: src.team, w });
  }
  private flyProjectile(q: Projectile, dt: number) {
    const go = Math.min(q.left, WEAP[q.w].speed! * dt), wall = this.world.rayHit(q.p, q.d, go); let best = wall.t, direct: Soldier | null = null;
    for (const s of this.soldiers) {
      if (!s.alive || s.inactive || s.team === q.team) continue; const V = vehicleOf(s.w), t = V ? rayPost(q.p, q.d, s.x, s.z, V.hitR, V.h, this.world.stand(s.x, s.z)) : rayMan(this.world, q.p, q.d, { x: s.x, z: s.z, yaw: s.yaw, low: lowBody(this.world, s) }, 0.4); if (t >= 0 && t < best) { best = t; direct = s; }
    }
    const end = direct !== null || best < go || q.left <= go, at = Math.max(0, end && !direct ? best - 0.3 : best); // go off just in front of a wall, not inside it
    q.p.x += q.d.x * at; q.p.y += q.d.y * at; q.p.z += q.d.z * at; q.left -= go;
    if (end) this.explode(q.p, q.team, q.src, WEAP[q.w], q.id, direct, direct ? null : wall.ob); return !end;
  }
  /** Something goes off: hurts the other side around a spot, or everybody there (`all`), and knocks down walls. `direct`, `wall`: whoever or whatever it hit square on. Who gets which part of the damage: shared/damage.ts */
  explode(at: Vec2 & { y?: number }, team: Team | null, src: Soldier | null, w: Blast, id?: number, direct: Soldier | null = null, wall: Obstacle | null = null) {
    const R = w.radius ?? 0, landed = w.reach !== undefined, D = w.dmg, solid = D.bullet > 0 || D.piercing > 0, { x, z } = at, gy = this.world.ground(x, z), up = (at.y ?? this.world.stand(x, z)) - gy /* how far above the ground: it matters to men on a tower, and below one */, shaken = new Map<Squad, number>();
    this.events.push({ e: 'boom', x, z, k: Math.round(clamp(R / 5.2, 0.7, w.big ? 3 : 1.5) * 10) / 10, fire: !!w.big, id, ...(up > 3 && { y: gy + up }) });
    for (const s of [...this.soldiers]) {
      if (!s.alive || s.inactive || (s.team === team && !w.all)) continue;
      const high = this.onTower(s) ? this.world.stand(s.x, s.z) - this.world.ground(s.x, s.z) : 0, gap = high ? Math.max(0, high - up, up - high - 1.9) : up > 3 ? up - 1.9 : 0;
      const far = Math.hypot(s.x - x, s.z - z), d = s === direct ? 0 : Math.hypot(Math.max(0, far - (s.vehicle ? 1.2 : 0)), gap);
      const hit = s === direct || (landed && solid && Math.hypot(Math.max(0, far - (vehicleOf(s.w)?.hitR ?? 0.4)), gap) <= (s.vehicle ? w.reach! : 0)), blast = D.explosion > 0 && (s === direct || d < R); if (!hit && !blast) continue;
      if ((w.speed || w.low) && s !== direct && (!this.world.los(x, z, s.x, s.z, 1, 1) || behindWall(this.world, x, z, Math.max(0.3, up), s))) continue; // a wall shields those behind it
      const near = !blast ? 0 : s === direct ? 1 : 1 - (1 - (w.edge ?? 0)) * d / R; let k = near; if (k && !s.vehicle) { const c = this.cover(s.x, s.z, s.team); if (c) k *= c === 'house' ? COVER.houseBlast : COVER.blast; }
      const T = this.takes(s); if (s.sq) shaken.set(s.sq, Math.max(shaken.get(s.sq) ?? 0, near * T.explosion, hit && D.bullet > 0 ? T.bullet : 0, hit && D.piercing > 0 ? T.piercing : 0)); this.damage(s, parts(D, hit ? 1 : 0, k), src?.team === s.team ? null : src, at, Math.max(0.3, up));
    }
    for (const [sq, much] of shaken) this.suppress(sq, (w.supp ?? 0) * Math.min(1, much)); // once a squad, as its hardest hit man feels it
    if (this.over === null) for (const o of this.world.blast(x, z, R, D, wall, landed)) this.fell(o, src);
  }

  // ---------- a human pulling the trigger ----------
  /** where a soldier was at an earlier moment, and how he held himself, so players hit what they saw on their own screen */
  private past(s: Soldier, t: number): Pose {
    const now = { x: s.x, z: s.z, yaw: s.yaw, low: lowBody(this.world, s) };
    const H = this.history;
    for (let i = H.length - 1; i > 0; i--) if (H[i - 1].t <= t && t <= H[i].t) {
      const a = H[i - 1].pos.get(s.id), b = H[i].pos.get(s.id); if (!a || !b) return now;
      const u = (t - H[i - 1].t) / (H[i].t - H[i - 1].t || 1); return { x: lerp(a.x, b.x, u), z: lerp(a.z, b.z, u), yaw: a.yaw, low: a.low };
    }
    return now;
  }
  private playerFire(p: Player) {
    const c = p.c, e = p.ent!, w = WEAP[c.wpn], supp = suppressed(e.sq);
    e.lastCombat = this.t;
    if (c.wpn === 'mortar') { const { x, z } = mortarAim(c); this.fireShell(e, mortarShot(e, { x, z }, this.world)); afterShot(c); return; } // exactly where he aims
    if (c.wpn === 'grenade' || c.wpn === 'smoke') { const s = thrownShot(c, this.world), ang = this.rng() * TAU, r = this.rng() * (supp ? 1.5 : 0.4); s.b.x += Math.cos(ang) * r; s.b.z += Math.sin(ang) * r; this.fireShell(e, s, c.wpn); afterShot(c); return; }
    const sp = spreadOf(c, supp), gy = this.world.ground(c.x, c.z), o: Vec3 = { x: c.x, y: gy + eyeHeight(c), z: c.z }, d = aimDir(c, this.rnd(-sp, sp), this.rnd(-sp, sp), this.rnd(-sp, sp));
    if (w.speed) { // fly from the weapon to whatever the sight is on
      const n = this.world.rayWorld(o, d), from = c.drive ? { x: c.x, y: gy + 1.95, z: c.z } : { x: o.x, y: o.y - 0.1, z: o.z }; this.launch(e, from, { x: o.x + d.x * n, y: o.y + d.y * n, z: o.z + d.z * n }, c.wpn); afterShot(c); return;
    }
    const wall = this.world.rayHit(o, d, w.gone); /* that far it flies, and no further */ let best = wall.t, hit: Soldier | null = null;
    const when = clamp(p.viewTime, this.t - 0.4, this.t);
    for (const s of this.soldiers) {
      if (!s.alive || s.inactive || s.team === e.team) continue;
      const q = this.past(s, when), V = vehicleOf(s.w), t = V ? rayPost(o, d, q.x, q.z, V.hitR, V.h, this.world.stand(q.x, q.z)) : rayMan(this.world, o, d, q, this.world.wading(q.x, q.z) ? WADE.body : 0.38); if (t < 0 || t >= best) continue;
      best = t; hit = s;
    }
    const b: Vec3 = { x: o.x + d.x * best, y: o.y + d.y * best, z: o.z + d.z * best };
    this.events.push({ e: 'shot', src: e.id, a: { x: o.x + d.x * 0.8, y: o.y - 0.15, z: o.z + d.z * 0.8 }, b, team: e.team, big: c.wpn === 'hmg', hit: !!hit, dust: true, at: when });
    const back = hit ? 0 : Math.min(best, 0.3); // an explosion goes off just in front of a wall, not inside it
    this.impact(w, { x: b.x - d.x * back, y: b.y - d.y * back, z: b.z - d.z * back }, e.team, e, hit, hit ? null : wall.ob, falloff(w, best));
    this.shake(w, e, hit, b, c.wpn === 'hmg' ? STUCK.near : hit ? 0 : 3);
    afterShot(c);
  }
  private runPlayer(p: Player) {
    p.tokens = Math.min(20, p.tokens + 2); // 60 commands per second of game time, however fast a client sends them
    while (p.cmds.length && p.tokens >= 1) {
      const cmd = p.cmds.shift()!; p.tokens--; p.lastSeq = cmd.s;
      const s = p.ent; if (!s || p.dead || p.commanding || s.ctl !== p) continue;
      if (cmd.b & BTN.USE) { if (s.sq) this.leaveSquad(p); else this.joinSquad(p); continue; }
      const r = stepControl(p.c, cmd, this.world, { supp: suppressed(s.sq), pin: stuck(s.sq), pace: s.sq?.mods.pace, fast: s.fast, led: s.sq?.leader === p ? s.sq.type : null, kit: kitOf(s.sq?.type, p.c.wpn) });
      s.x = p.c.x; s.z = p.c.z; s.yaw = p.c.yaw; s.moving = p.c.moving; s.w = p.c.wpn; if (s.w === 'cannon') s.tyaw = wrapA(s.yaw + p.c.tur); p.eye = { x: s.x, z: s.z };
      if (r === 'fire') this.playerFire(p); else if (r === 'plant') this.satchels.push({ id: this.nextId++, x: s.x, z: s.z, team: p.team, owner: p }); else if (r === 'detonate') detonate(this, p); else if (r === 'setup') this.say(p.c.wpn === 'bazooka' ? 'Right-click to kneel and aim first' : `Right-click to set up the ${p.c.wpn === 'hmg' ? 'HMG' : 'mortar'}`, { player: p.id });
    }
    if (p.tokens >= 20 && p.ent?.ctl === p) p.ent.moving = false; // gone quiet
  }

  // ---------- squads ----------
  private updateSquad(sq: Squad, dt: number) {
    const men = aliveMen(sq); if (!men.length) { sq.alive = false; return; }
    sq.supp *= Math.exp(-PINNED.fade * dt); if (sq.supp < 0.001) sq.supp = 0; sq.shook = stuck(sq) ? 2 : suppressed(sq) ? 1 : 0;
    if (sq.fixed) { this.holdPost(sq, men, dt); return; }
    const T = TYPES[sq.type], o = sq.order, lead = sq.leader; const spd = T.speed * (!lead && o.k === 'retreat' ? SQUAD.retreat : suppressed(sq) ? PINNED.move : 1) * sq.mods.pace; let moving = false;
    if (lead?.ent) { sq.cx = lead.ent.x; sq.cz = lead.ent.z; sq.face = lead.c.yaw; const gun = men.find(m => m.w === T.heavy); moving = gun && !gun.ctl ? gun.moving : lead.ent.moving; }
    else {
      let halt = false; if (sq.queue.some(n => n.seen !== null)) sq.queue = sq.queue.filter(n => n.seen === null || this.track(sq.team, n));
      if (o.k === 'attack') {
        if (!this.track(sq.team, o)) this.nextOrder(sq);
        else if (o.seen === false) { if (sq.repath < Infinity) { sq.path = this.route(sq, o.x, o.z); sq.repath = Infinity; } if (!sq.path.length) this.nextOrder(sq); } // lost him: to where he was last seen, once
        else { if (sq.repath === Infinity) { sq.path = []; sq.repath = 0; }
          let rng = reachOf(WEAP[T.heavy ?? T.weapon]) * 0.8;
          if (sq.type === 'mortar' && o.seen === null) { sq.calmT = o.sq!.men.some(m => m.alive && this.vis[sq.team].has(m)) ? 0 : sq.calmT + dt; if (sq.calmT > MORTAR.quiet) rng = Math.min(rng, sightOf('mortar') * 0.8); } // nobody sees them any more: go and look
          if (Math.hypot(o.x - sq.cx, o.z - sq.cz) > rng || (sq.type !== 'mortar' && !this.world.los(sq.cx, sq.cz, o.x, o.z))) {
            sq.repath -= dt; if (sq.repath <= 0) /* not sooner, even at the end of the path: if the target is out of reach, each search goes over the whole map */ { sq.path = this.route(sq, o.x, o.z); sq.repath = 1.5; }
          } else { halt = true; sq.face = Math.atan2(o.x - sq.cx, o.z - sq.cz); }
        }
      }
      if (o.k === 'amove' && !this.world.wading(sq.cx, sq.cz)) /* nobody stops to fight in a river */ halt = sq.type === 'mortar' ? !!sq.mtgt : men.some(m => m.tgt?.alive);
      if (stuck(sq)) halt = true;
      if (!halt && sq.path.length) {
        const wp = sq.path[0], dx = wp.x - sq.cx, dz = wp.z - sq.cz, d = Math.hypot(dx, dz);
        // wait for anyone who has fallen behind, though not for ever
        const behind = men.some(m => !m.ctl && dd2(m.x, m.z, sq.cx, sq.cz) > 81); sq.waitT = behind ? sq.waitT + dt : 0;
        let ease = 1; if (d > 0.01 && sq.waitT < 6) for (const m of men) if (!m.ctl) ease = Math.min(ease, (9 - ((sq.cx - m.x) * dx + (sq.cz - m.z) * dz) / d) / 5); // and go easy once somebody trails by more than 4 m, in deep sand beside a road say, so that nobody has to stop
        const step = behind && sq.waitT < 6 ? 0 : spd * (d > 0.01 ? this.world.climb(sq.cx, sq.cz, dx / d, dz / d, sq.type === 'tank' ? 'tracks' : T.vehicle) : 1) * Math.max(0.25, ease) * dt;
        if (d > 0.01) sq.face = turn(sq.face, Math.atan2(dx, dz), 6 * dt);
        if (d <= step) { sq.cx = wp.x; sq.cz = wp.z; sq.path.shift(); if (!sq.path.length && (o.k !== 'attack' || o.seen === false)) this.nextOrder(sq); }
        else { sq.cx += dx / d * step; sq.cz += dz / d * step; }
        moving = true;
      }
      if (!moving && sq.order.k === 'idle' && (sq.hold === null || sq.away)) { const t = men.find(m => m.tgt?.alive)?.tgt; if (t) sq.face = turn(sq.face, Math.atan2(t.x - sq.cx, t.z - sq.cz), 3 * dt); }
    }
    sq.moving = moving; sq.setupT = moving ? 0 : sq.setupT + dt;
    if (T.heavy === 'hmg') {
      if (lead) sq.hold = null; const gun = men.find(m => m.w === 'hmg'); if (!gun || gun.ctl || sq.setupT < WEAP.hmg.setup!) sq.arc = null; else sq.arc ??= sq.hold !== null && !sq.away ? sq.hold : this.look(gun, sq.face);
      if (sq.arc !== null && !lead) sq.face = sq.arc; // the crew stays lined up behind the gun
    }
    // each man walks to his place in the formation
    const held = stuck(sq);
    const fx = Math.sin(sq.face), fz = Math.cos(sq.face), n = men.length; let k = 0;
    for (let i = 0; i < n; i++) {
      const m = men[i]; if (m.ctl) continue; if (held) { m.moving = false; if (steady(sq)) m.yaw = turn(m.yaw, this.look(m, m.yaw), 4 * dt); continue; } // pinned: down where he is
      if (lead?.ent) { this.besideLeader(m, lead.ent, k++, n - 1, spd, dt); continue; }
      let lat: number, back: number;
      if (m.w === T.heavy) { lat = 0; back = -0.5; }
      else { lat = (i - (n - 1) / 2) * 2.3; back = (i % 2) * 1.6; }
      let px = sq.cx, pz = sq.cz; // his place, pulled in towards the middle if a wall is in the way
      for (const s of [1, 0.5]) { const x = sq.cx + (fz * lat - fx * back) * s, z = sq.cz - (fx * lat + fz * back) * s; if (this.world.clearPath(sq.cx, sq.cz, x, z, 0.4)) { px = x; pz = z; break; } }
      const V = vehicleOf(m.w), slot = { x: px, z: pz }; this.world.posts.push(slot, V?.r ?? 0.35); px = slot.x; pz = slot.z; // nobody can stand in a tree
      const d = Math.hypot(px - m.x, pz - m.z), to = this.wayTo(m, px, pz, V?.r ?? 0.35, dt), hop = Math.hypot(to.x - m.x, to.z - m.z) || 1, { x: ux, z: uz } = this.world.posts.aside(m.x, m.z, (to.x - m.x) / hop, (to.z - m.z) / hop, V?.r ?? 0.35, hop);
      if (V) { // a car turns towards its slot and drives forward, slowing in tight turns
        m.moving = d > 0.8;
        if (m.moving) { const want = Math.atan2(ux, uz); m.yaw = turn(m.yaw, want, V.aiTurn * dt); const st = Math.min(hop, spd * 1.3 * Math.max(m.w === 'cannon' ? 0 : 0.15, Math.cos(wrapA(want - m.yaw))) * this.world.climb(m.x, m.z, Math.sin(m.yaw), Math.cos(m.yaw), m.w === 'cannon' ? 'tracks' : true) * dt); m.x += Math.sin(m.yaw) * st; m.z += Math.cos(m.yaw) * st; }
        this.world.pushOut(m, V.r); continue;
      }
      m.moving = d > 0.3;
      if (m.moving) { const st = Math.min(hop, spd * 1.5 * this.world.climb(m.x, m.z, ux, uz) * dt); m.x += ux * st; m.z += uz * st; m.yaw = turn(m.yaw, Math.atan2(ux, uz), 8 * dt); }
      else m.yaw = turn(m.yaw, this.look(m, sq.face), 5 * dt);
      this.world.pushOut(m, 0.35);
    }
    sq.px = men.reduce((a, m) => a + m.x, 0) / n; sq.pz = men.reduce((a, m) => a + m.z, 0) / n;
    if (sq.type === 'mortar') this.updateMortar(sq, men, dt);
    if (this.world.inHQ(sq.px, sq.pz, sq.team)) { sq.supp = 0; for (const m of men) if (!m.officer) m.hp = Math.min(m.maxhp, m.hp + SQUAD.heal * dt); }
    if (sq.refill) this.refill(sq, soldiersOf(sq).length, dt);
  }
  /** men come back one at a time while the squad stays at HQ, as long as the manpower lasts */
  private refill(sq: Squad, n: number, dt: number) {
    const tm = this.teams[sq.team], home = this.world.inHQ(sq.px, sq.pz, sq.team); if (n >= TYPES[sq.type].men || (!home && sq.order.k !== 'retreat')) { sq.refill = false; return; }
    if (!home || (sq.fillT += dt) < SQUAD.reinforceTime) return; if (tm.mp < SQUAD.reinforceCost) { sq.fillT = SQUAD.reinforceTime; return; }
    tm.mp -= SQUAD.reinforceCost; sq.fillT = 0; this.addMan(sq, this.hqX(sq.team, 6), this.world.map.hq[sq.team].z); if (soldiersOf(sq).length >= TYPES[sq.type].men) { sq.refill = false; this.say(`${TYPES[sq.type].name} back to full strength`, { team: sq.team }); }
  }
  private addMan(sq: Squad, x: number, z: number) {
    const T = TYPES[sq.type], since = Math.max(...sq.men.map(fought)); /* the dead are forgotten here, but not that they fell just now */ sq.men = aliveMen(sq); sq.men.push(this.mkSoldier(sq.team, sq, T.heavy && !sq.men.some(m => m.w === T.heavy) ? T.heavy : armFor(sq), T.hp, x, z)); sq.men.at(-1)!.acted = since;
  }
  /** the next step towards a place: straight there if nothing is in the way, otherwise round it */
  private wayTo(m: Soldier, x: number, z: number, r: number, dt: number): Vec2 {
    const near = (p: Vec2) => dd2(p.x, p.z, m.x, m.z) < (r > 1 ? 1.2 : 0.4) ** 2;
    if ((m.wayT -= dt) <= 0 || (m.way && !m.wayEnd && near(m.way))) {
      m.wayT = 0.4; m.way = null; m.wayEnd = false; if (!this.world.clearPath(m.x, m.z, x, z, r - 0.06)) { const p = this.world.findPath(m.x, m.z, x, z, r, m.w === 'cannon'); const next = p.find(q => !near(q)); m.way = next ?? p[p.length - 1]; m.wayEnd = !next; }
    }
    return m.way ?? { x, z };
  }
  /** A man in a player's squad holds his ground and fights from there. Once the leader is well away he runs to his own place around them. */
  private besideLeader(m: Soldier, L: Soldier, k: number, n: number, spd: number, dt: number) {
    if (!m.follow && dd2(m.x, m.z, L.x, L.z) > FOLLOW_R ** 2) m.follow = true;
    if ((m.wayT -= dt) <= 0 && m.follow) { // it runs on while he stands, so that he sets off at once, but does not search again and again if he cannot get any nearer
      const a = (k + 0.5) / n * TAU, r = 4.5 + (k % 2) * 2.5, spot = { x: L.x + Math.sin(a) * r, z: L.z + Math.cos(a) * r }; this.world.pushOut(spot, 0.6);
      const route = this.world.findPath(m.x, m.z, spot.x, spot.z); m.goal = route.at(-1) ?? spot; /* as near as he can get: a spot right beside a wall is out of reach */ m.way = route[0]; m.wayT = 0.5;
    }
    if (!m.goal && dd2(m.x, m.z, L.x, L.z) < 1.6 ** 2) { // in the leader's face: step to whichever side is nearer
      const rx = -Math.cos(L.yaw), rz = Math.sin(L.yaw), side = (m.x - L.x) * rx + (m.z - L.z) * rz < 0 ? -1 : 1, to = { x: L.x + rx * side * 2.4 - Math.sin(L.yaw) * 0.6, z: L.z + rz * side * 2.4 - Math.cos(L.yaw) * 0.6 };
      this.world.pushOut(to, 0.4); if (dd2(to.x, to.z, L.x, L.z) > 1.7 ** 2) m.goal = m.way = to;
    }
    if (!m.goal && m.tgt?.alive && (m.coverT -= dt) <= 0) { // in a fight, step into cover if there is some close by
      m.coverT = 4;
      if (!this.cover(m.x, m.z, m.team)) for (let i = 0; i < 12; i++) {
        const a = this.rnd(0, TAU), r = 1.5 + i * 0.4, x = m.x + Math.sin(a) * r, z = m.z + Math.cos(a) * r;
        if (this.world.terrainCover(x, z) && this.world.clearPath(m.x, m.z, x, z) && dd2(x, z, L.x, L.z) < (FOLLOW_R - 2) ** 2) { m.goal = m.way = { x, z }; break; }
      }
    }
    m.moving = !!m.goal;
    if (m.goal && m.way) {
      const dx = m.way.x - m.x, dz = m.way.z - m.z, d = Math.hypot(dx, dz);
      if (d > 0.01) { const u = this.world.posts.aside(m.x, m.z, dx / d, dz / d, 0.35, d), st = Math.min(d, spd * 1.35 * this.world.climb(m.x, m.z, u.x, u.z) * dt); m.x += u.x * st; m.z += u.z * st; m.yaw = turn(m.yaw, Math.atan2(u.x, u.z), 8 * dt); }
      if (dd2(m.x, m.z, m.goal.x, m.goal.z) < 0.5) { m.follow = false; m.goal = m.way = null; } else if (d < 0.3) m.wayT = 0;
    } else m.yaw = turn(m.yaw, this.look(m, Math.atan2(m.x - L.x, m.z - L.z)), 4 * dt); // otherwise watch outwards
    this.world.pushOut(m, 0.35);
  }
  private updateMortar(sq: Squad, men: Soldier[], dt: number) { // crews fire at anything their team can see
    const g = men.find(m => m.w === 'mortar'), w = WEAP.mortar, shaken = !!g && this.pinned(g); sq.mortarCd -= dt * (shaken ? PINNED.reload : 1) * (g?.fast ? SUPPLY.rate : 1); sq.mtgt = null;
    if (sq.ranged && (!g || g.ctl || sq.setupT < w.setup! || (sq.mortarCd <= 0 && (sq.ranged.quiet += dt) > MORTAR.quiet))) sq.ranged = null; if (!g || g.ctl || sq.order.k === 'retreat') return;
    const inRange = (d: number) => d >= w.min! && d <= w.range; let bd = 1e9;
    for (const e of this.vis[sq.team]) { if (!e.alive || (e.vehicle && hurt(w.dmg, TYPES[e.sq!.type].takes) < w.dmg.explosion)) continue; /* shells do little to a tank */ const d = Math.hypot(e.x - g.x, e.z - g.z); if (inRange(d) && d - favor(sq.ranged, e) < bd) { bd = d - favor(sq.ranged, e); sq.mtgt = e; } }
    const o = sq.order, want = o.k === 'attack' ? (o.man ? [o.man] : o.sq?.men)?.find(m => m.alive && !m.inactive && this.vis[sq.team].has(m)) : null;
    if (want && inRange(Math.hypot(want.x - g.x, want.z - g.z))) sq.mtgt = want;
    const t = sq.mtgt; if (!t || stuck(sq) || sq.setupT <= w.setup! || sq.mortarCd > 0) return;
    const a = this.rng() * TAU, r = this.rng() * scatterAt(sq.ranged, t) * (shaken ? PINNED.wild : 1); sq.ranged = ranged(sq.ranged, t);
    g.yaw = Math.atan2(t.x - g.x, t.z - g.z); this.fireShell(g, mortarShot(g, { x: t.x + Math.cos(a) * r, z: t.z + Math.sin(a) * r }, this.world)); sq.mortarCd = w.crewGap!; g.acted = this.t;
  }
  private updateSoldierAI(s: Soldier, dt: number) {
    if (!s.alive || s.inactive || s.w === 'truck' || (s.ctl && s.w !== 'jeepmg')) return; // a jeep's gunner keeps shooting while a player drives
    if (s.w === 'binoc' || s.w === 'grenade' || s.w === 'smoke' || s.w === 'satchel') { s.w = 'revolver'; s.ammo = s.mags?.revolver ?? WEAP.revolver.mag; } // the player holding them has dropped out
    if (stuck(s.sq) && !steady(s.sq)) return; // pinned: heads down, hands on their helmets. Nor do they reload or get ready to shoot, or the whole squad would fire the moment it lifts
    const w = WEAP[s.w], far = reachOf(w), fast = s.fast ? SUPPLY.rate : 1; s.cd -= dt * fast;
    if (s.rel > 0) { s.rel -= dt * fast * (w.miss !== undefined && this.pinned(s) ? PINNED.reload : 1); if (s.rel <= 0) s.ammo = w.mag; return; }
    if (s.w === 'mortar') return;
    s.rt -= dt; if (s.rt <= 0) { const since = s.rt = 0.35 + this.rng() * 0.25; s.tgt = this.findTarget(s, far); if (this.arcOf(s) !== null) this.turnGun(s, far, since); }
    const t = s.tgt; if (!t || !t.alive || t.inactive || !this.inArc(s, t.x, t.z)) { s.tgt = null; return; }
    if (s.sq?.order.k === 'retreat' || (w.setup && (!s.sq || s.sq.setupT < w.setup))) return;
    const want = Math.atan2(t.x - s.x, t.z - s.z);
    if (!s.sq) s.yaw = turn(s.yaw, want, 6 * dt);
    if (s.vehicle) { const tank = s.w === 'cannon'; s.tyaw = turn(s.tyaw, want, (tank ? 1.2 : 4) * dt); if (Math.abs(wrapA(want - s.tyaw)) > (tank ? 0.06 : 0.3)) return; }
    if (s.cd <= 0 && !ducked(this.world, s, t)) this.aiFire(s, t);
  }

  // ---------- battlefield ----------
  computeVis() {
    for (const T of BOTH) {
      const set = this.vis[T], eyes = this.soldiers.filter(s => s.alive && !s.inactive && s.team === T); set.clear();
      const squads = this.hasOfficer(T) ? [] : eyes.filter(s => s.sq), found = new Map<number, Soldier[]>();
      for (const e of this.soldiers) {
        if (e.team === T || e.inactive) continue; const seen = squads.length > 0 && this.seenBy(squads, e);
        if (seen && e.alive) { const k = e.sq?.id ?? e.id, men = found.get(k); if (men) men.push(e); else found.set(k, [e]); }
        if (seen || this.reveal[T] || this.world.inHQ(e.x, e.z, T) || (eyes.length > squads.length && this.seenBy(eyes, e))) set.add(e);
      }
      const was = this.teams[T].watched; this.teams[T].watched = new Map([...found].map(([k, m]) => [k, { x: m.reduce((a, s) => a + s.x, 0) / m.length, z: m.reduce((a, s) => a + s.z, 0) / m.length, since: was.get(k)?.since ?? this.t }]));
      for (const p of this.world.pieces) { const q = this.pieces[p.i]; q.seen[T] ||= eyes.some(o => { const d = Math.hypot(o.x - p.x, o.z - p.z), far = sightOf(o.w); return d < far && d + this.world.sight(o.x, o.z, p.x, p.z) <= far; }); }
    }
  }
  private updatePoints(dt: number) {
    for (const p of this.points) {
      const c = [0, 0];
      for (const sq of this.squads) if (sq.alive && !sq.fixed && !TYPES[sq.type].vehicle && sq.order.k !== 'retreat' && dd2(sq.px, sq.pz, p.x, p.z) < CAP_R * CAP_R) c[sq.team]++;
      p.contested = c[0] > 0 && c[1] > 0; if (p.contested || !(c[0] + c[1])) continue;
      p.prog = clamp(p.prog + (c[0] ? 1 : -1) * ECONOMY.capture * Math.min(2, c[0] + c[1]) * dt, -100, 100);
      const was = p.own;
      if (p.prog >= 100) p.own = 0; else if (p.prog <= -100) p.own = 1; else if ((p.own === 0 && p.prog <= 0) || (p.own === 1 && p.prog >= 0)) p.own = -1;
      if (was === p.own) continue;
      for (const t of BOTH) {
        if (p.own === t) this.say(`${p.name} captured`, { team: t });
        else if (p.own === other(t)) this.say(`${p.name} taken by the enemy`, { team: t });
        else if (was === t) this.say(`${p.name} neutralised`, { team: t });
      }
    }
  }
  private updateEconomy(dt: number) {
    for (const t of BOTH) {
      const tm = this.teams[t], h = this.world.map.hq[t];
      tm.mp = Math.min(ECONOMY.most, tm.mp + this.income(t) / 60 * dt);
      if (tm.queue.length && (tm.prodT += dt) >= TYPES[tm.queue[0]].build) {
        const type = tm.queue.shift()!; tm.prodT = 0;
        const sq = this.spawnSquad(t, type, this.hqX(t, 8), h.z + this.rnd(-6, 6)), to = tm.rally && !tm.ai ? rallyPlace(this, sq) : { x: this.hqX(t, 20), z: h.z + this.rnd(-12, 12) }; this.order(sq, 'move', to.x, to.z); // a computer standing in for the commander has its own plans
        this.say(`${TYPES[type].name} ready at HQ`, { team: t });
      }
      tm.strikeCd = Math.max(0, tm.strikeCd - dt); tm.hqCd -= dt; if (tm.hqCd > 0) continue; // the HQ gun protects the base
      let best: Soldier | null = null, bd = (h.r + HQ_GUN.reach) ** 2;
      for (const e of this.soldiers) if (e.alive && !e.inactive && e.team !== t && !behindWall(this.world, this.hqX(t, -5), h.z, 6, e)) { const d = dd2(e.x, e.z, h.x, h.z); if (d < bd) { bd = d; best = e; } }
      if (!best) continue;
      const hit = this.rng() < HQ_GUN.acc * (best.sq?.mods.hit ?? 1); tm.hqCd = HQ_GUN.gap;
      this.events.push({ e: 'shot', src: 0, a: { x: this.hqX(t, -5), y: this.world.ground(this.hqX(t, -5), h.z) + 6, z: h.z }, b: { x: best.x + (hit ? 0 : this.rnd(-1, 1)), y: this.world.ground(best.x, best.z) + 1.1, z: best.z }, team: t, big: true, hit, dust: !hit });
      this.impact(HQ_GUN, { x: best.x, y: this.world.stand(best.x, best.z) + 1.1, z: best.z }, t, null, hit ? best : null, null, 1, { x: this.hqX(t, -5), z: h.z }, 6);
    }
    const d = this.vps(0) - this.vps(1); if (d) this.teams[d > 0 ? 1 : 0].tickets -= Math.abs(d) * 0.5 * dt;
    for (const t of BOTH) if (this.teams[t].tickets <= 0 && this.over === null) { this.teams[t].tickets = 0; this.over = other(t); }
  }
  /** The supply truck drives itself to the point its side holds furthest forward, parks just behind it, and moves up with the front. It never turns back. */
  private updateSupply(dt: number) {
    const t = this.world.map.supply, S = this.supply; if (t === undefined) return; const W = this.world;
    if (!S.sq?.alive) {
      if (S.sq) { S.sq = null; S.t = SUPPLY.again; for (const s of this.soldiers) s.fast = s.mended = false; } if ((S.t -= dt) > 0) return;
      S.sq = this.spawnSquad(t, 'truck', this.hqX(t, 9), W.map.hq[t].z); S.post = -1; S.think = 0; S.manT = 0;
      this.say('A supply truck is on its way to the front. Keep it alive', { team: t }); this.say(`An enemy supply truck is heading for the front. Destroy it for ${SUPPLY.loot} manpower`, { team: other(t) });
    }
    const sq = S.sq, v = sq.men[0], near = (s: Vec2) => dd2(s.x, s.z, v.x, v.z) < SUPPLY.near ** 2;
    if ((S.think -= dt) <= 0) { S.think = 4; this.sendTruck(t, sq, v); }
    for (const s of this.soldiers) if (s.team === t) s.fast = s.alive && !s.inactive && s !== v && near(s);
    medics(this, v, dt);
    const short = this.squadsOf(t).filter(q => !TYPES[q.type].vehicle && q.order.k !== 'retreat' && near({ x: q.px, z: q.pz }) && soldiersOf(q).length < TYPES[q.type].men); if (!short.length) { S.manT = 0; return; }
    if ((S.manT += dt) < SUPPLY.every) return; S.manT = 0; const gone = (q: Squad) => TYPES[q.type].men - soldiersOf(q).length;
    const r = vehicleOf('truck')!.r + 0.8; this.addMan(short.reduce((a, q) => (gone(q) > gone(a) ? q : a)), v.x - Math.sin(v.yaw) * r * 1.6, v.z - Math.cos(v.yaw) * r * 1.6); // he climbs out at the back
  }
  private sendTruck(t: Team, sq: Squad, v: Soldier) {
    const S = this.supply, W = this.world, home = W.map.hq[t], gap = (p: Vec2) => Math.hypot(p.x - home.x, p.z - home.z), ours = this.points.map((p, i) => i).filter(i => this.points[i].own === t); let best = -1, bs = -Infinity;
    for (const i of ours) { const p = this.points[i], men = this.soldiers.filter(s => s.alive && s.team === t && s.sq && s !== v && dd2(s.x, s.z, p.x, p.z) < 40 ** 2).length, s = depth(this, t, p) * 220 + (p.contested ? 40 : 0) + (p.vp ? 15 : 0) + men * 3 + (i === S.post ? 25 : 0); if (s > bs) { bs = s; best = i; } }
    if (best < 0) { if (S.post >= 0) return; best = this.points.reduce((b, p, i) => (gap(p) < gap(this.points[b]) ? i : b), 0); } // nothing is ours yet: the nearest
    if (best === S.post || (S.post >= 0 && depth(this, t, this.points[best]) < depth(this, t, v) - 0.03)) return; S.post = best;
    const p = this.points[best], a0 = Math.atan2(home.x - p.x, home.z - p.z); let at: Vec2 = p;
    look: for (const r of [13, 10, 17]) for (const a of [0, 0.5, -0.5, 1, -1, 1.5, -1.5]) { const x = p.x + Math.sin(a0 + a) * r, z = p.z + Math.cos(a0 + a) * r; if (W.clearPath(x, z, x, z, 1.8) && !W.wading(x, z)) { at = { x, z }; break look; } }
    this.order(sq, 'move', at.x, at.z);
  }
  /** returns the reason it was refused, or null */
  queueBuild(t: Team, type: SquadType): string | null {
    const tm = this.teams[t], T = TYPES[type];
    if (tm.mp < T.cost) return 'Not enough manpower';
    if (tm.queue.length >= MAX_QUEUE) return 'Build queue is full';
    if (this.squadsOf(t).length + tm.queue.length >= ECONOMY.cap) return 'Squad cap reached';
    tm.mp -= T.cost; tm.queue.push(type); return null;
  }
  /** Every target this side has confirmed: its officers' smoke and pings. With nobody playing an officer, also the enemy squads its own have watched for long enough */
  confirmed(t: Team): Target[] {
    const tm = this.teams[t], out: Target[] = [], add = (by: Target['by'], p: Vec2, until: number) => { if (this.t < until) out.push({ x: p.x, z: p.z, by, left: until === Infinity ? -1 : until - this.t }); };
    for (const s of this.smokes) if (s.team === t) add('smoke', s, s.until); for (const s of tm.spots.values()) add('ping', s, s.until); for (const w of tm.watched.values()) if (this.t - w.since >= FIRE.aiSpot) add('squad', w, Infinity); return out;
  }
  /** the rule for all fire from above: may this side aim it here? */
  confirmedAt(t: Team, x: number, z: number) { return confirms(this.confirmed(t), x, z); }
  /** a smoke canister starts to burn, and marks a target for its side */
  dropSmoke(t: Team, x: number, z: number) {
    this.smokes.push({ id: this.nextId++, x, z, team: t, until: this.t + SMOKE.last }); const near = this.points.find(p => dd2(p.x, p.z, x, z) < 20 ** 2); this.say(`Smoke marks a target${near ? ` at ${near.name}` : ''}: an airstrike can hit there for ${SMOKE.last} s`, { team: t });
  }
  /** bombs along a strip centred on a spot, flying towards `dir`. Returns the reason it was refused, or null */
  airstrike(t: Team, x: number, z: number, dir: number): string | null {
    const tm = this.teams[t], h = this.world.map.hq[other(t)]; x = clamp(x, -this.world.hx, this.world.hx); z = clamp(z, -this.world.hz, this.world.hz);
    if (tm.strikeCd > 0) return `Aircraft are not ready: ${Math.ceil(tm.strikeCd)} s`;
    if (tm.mp < STRIKE.cost) return `An airstrike costs ${STRIKE.cost} manpower`;
    if (dd2(x, z, h.x, h.z) < (h.r + STRIKE.len / 2) ** 2) return 'Too close to the enemy HQ: its guns keep aircraft away';
    if (!this.confirmedAt(t, x, z)) return whyNoFire(this.hasOfficer(t));
    tm.mp -= STRIKE.cost; tm.strikeCd = STRIKE.cd; this.strikes.push({ x, z, dir, t: STRIKE.delay, n: 0, team: t, falling: [] }); this.events.push({ e: 'strike', x, z, dir, T: STRIKE.delay, team: t }); return null;
  }
  private flyStrike(s: Strike, dt: number) {
    s.t -= dt; for (let i = s.n + s.falling.length, T; i < STRIKE.bombs && (T = s.t + (i - s.n) * STRIKE.gap) <= BOMB_FALL; i++) { // the plane lets go of the next one
      const a = ((i + 0.5) / STRIKE.bombs - 0.5) * STRIKE.len, b = this.rnd(-0.5, 0.5) * STRIKE.wid, fx = Math.sin(s.dir), fz = Math.cos(s.dir), at = { x: s.x + fx * a + fz * b, z: s.z + fz * a - fx * b }; s.falling.push(at); this.events.push({ e: 'bomb', ...at, dir: s.dir, T: Math.max(0, T), team: s.team });
    }
    for (; s.t <= 0 && s.falling.length; s.t += STRIKE.gap, s.n++) this.explode(s.falling.shift()!, s.team, null, STRIKE);
    return s.n < STRIKE.bombs || !!s.falling.length;
  }
  cancelBuild(t: Team, i: number) {
    const tm = this.teams[t], type = tm.queue[i]; if (!type) return;
    tm.mp = Math.min(ECONOMY.most, tm.mp + TYPES[type].cost); tm.queue.splice(i, 1); if (i === 0) tm.prodT = 0;
  }
  /** starts filling a squad up at HQ, or as soon as it gets there if it is retreating. False: it can't, or needs nobody */
  reinforce(sq: Squad) {
    if (!sq.alive || soldiersOf(sq).length >= TYPES[sq.type].men || (sq.order.k !== 'retreat' && !this.world.inHQ(sq.px, sq.pz, sq.team))) return false;
    if (!sq.refill) { sq.refill = true; sq.fillT = 0; } return true;
  }

  /** balance values have changed: whoever is already in the field keeps the share of his health he had */
  retuned() { this.world.retuned(); for (const sq of this.squads) refreshMods(sq); for (const s of this.soldiers) { const most = s.sq && !s.officer ? TYPES[s.sq.type].hp : OFFICER.hp; if (most !== s.maxhp) { s.hp *= most / s.maxhp; s.maxhp = most; } } }

  // ---------- one tick ----------
  step(dt: number) {
    if (this.over !== null) return; const P = this.probe; P?.mark();
    this.t += dt;
    this.vehicles = this.soldiers.filter(s => s.vehicle && s.alive);
    for (const p of this.players.values()) this.runPlayer(p);
    P?.lap('players');
    for (const v of this.vehicles) if (v.alive && v.hp < v.maxhp && v.w !== 'truck' && this.t - v.lastCombat > REPAIR.after) v.hp = Math.min(v.maxhp, v.hp + REPAIR.rate * dt);
    this.visT -= dt; if (this.visT <= 0) { this.visT = 0.25; this.computeVis(); }
    P?.lap('vision');
    for (const sq of this.squads) if (sq.alive) this.updateSquad(sq, dt);
    P?.lap('squads');
    for (const s of [...this.soldiers]) this.updateSoldierAI(s, dt);
    for (const p of this.players.values()) {
      const o = p.officer; if (!o) continue;
      if (p.dead) { p.c.satch = Math.max(0, p.c.satch - dt); if ((p.respawn -= dt) <= 0) this.placeOfficer(p); }
      else rest(this, o, dt);
    }
    P?.lap('soldiers');
    this.shells = this.shells.filter(s => { if ((s.t += dt) < s.T) return true; if (s.w === 'smoke') this.dropSmoke(s.team, s.x, s.z); else this.explode(s, s.team, s.src, { ...WEAP[s.w], low: s.w === 'grenade' }); return false; });
    this.smokes = this.smokes.filter(s => this.t < s.until);
    this.strikes = this.strikes.filter(s => this.flyStrike(s, dt));
    this.projectiles = this.projectiles.filter(q => this.flyProjectile(q, dt));
    this.squads = this.squads.filter(q => q.alive);
    P?.lap('combat');
    this.updatePoints(dt); this.updateEconomy(dt); this.updateSupply(dt); P?.lap('economy');
    for (const t of BOTH) {
      const tm = this.teams[t]; if (!tm.ai || this.freezeAI) continue;
      if ((tm.aiT -= dt) <= 0) { tm.aiT = 1.5; commanderAI(this, t); }
    }
    P?.lap('ai');
    const officers = new Set([...this.players.values()].map(p => p.officer));
    this.soldiers = this.soldiers.filter(s => s.alive || (s.deadT += dt) < 20 || officers.has(s));
    this.history.push({ t: this.t, pos: new Map(this.soldiers.map(s => [s.id, { x: s.x, z: s.z, yaw: s.yaw, low: lowBody(this.world, s) }])) }); if (this.history.length > 20) this.history.shift();
    P?.lap('cleanup');
  }
}
