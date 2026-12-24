// Everything that crosses the network. Clients send small JSON messages, which parseClient() checks field by field;
// nothing a client sends is trusted or passed on unchecked. The server answers with JSON, plus a compact binary
// snapshot of the battlefield 20 times a second.
import { clamp, PINGS, SQUAD_KEYS, STYLE_CHOICES, TICKET_OPTIONS, WEAPON_KEYS, wrapA, type Difficulty, type PingKind, type StyleChoice, type SquadType, type Team, type WeaponKey } from './defs.ts';
import { readOptions, type MapOptions } from './gen/options.ts';
import { SEED_MAX } from './mapgen.ts';
import { MAP_KEYS, type MapKey } from './maps.ts';
import { BTN_ALL, type Cmd, type Ctl } from './control.ts';
import type { Summary } from './probe.ts';
import { FIELDS, readStat, type StatValue, type Tuning } from './tuning.ts';
import type { Vec2, Vec3 } from './world.ts';
import type { Shot } from './flight.ts';

export const PROTOCOL = 25;
export const MAX_MESSAGE = 4096; // bytes a client may send at once
export const CLOSE = { REPLACED: 4001, KICKED: 4002, BAD: 4003, FULL: 4004 } as const;

// ---------- client → server ----------
export type Role = 'commander' | 'officer' | 'spectator';
export type DebugKey = 'ally' | 'foe' | 'reveal' | 'freeze' | 'enemy';
export type ClientMsg =
  | { t: 'hello'; v: number; name: string; token: string; takeover: boolean }
  | { t: 'set'; name?: string; team?: Team; role?: Role; color?: number; ready?: boolean }
  | { t: 'cfg'; map?: MapKey; /** of a generated map */ seed?: number; options?: MapOptions; difficulty?: Difficulty; style?: StyleChoice; tickets?: number; locked?: boolean; cheats?: boolean }
  | { t: 'start'; sandbox: boolean } | { t: 'end' } | { t: 'lobby' } | { t: 'pause'; on: boolean } | { t: 'kick'; id: number } | /** hand the role over */ { t: 'host'; id: number }
  | { t: 'chat'; text: string } | { t: 'loaded' } | { t: 'ping'; n: number } | { t: 'leave' }
  /** has opened or closed the chat while in the field */
  | { t: 'typing'; on: boolean }
  | { t: 'in'; rt: number; c: Cmd[] }
  | { t: 'order'; ids: number[]; k: 'move' | 'amove' | 'stop' | 'retreat'; x: number; z: number; target: number; /** the id of an officer on his own to attack, instead of a squad */ man?: number; q: boolean; /** which way to face on arrival */ face?: number | null }
  | { t: 'build'; type: SquadType } | { t: 'cancel'; i: number } | { t: 'reinf'; ids: number[] } | { t: 'mark'; x: number; z: number; c: PingKind } | { t: 'strike'; x: number; z: number; dir: number }
  /** where newly built squads go; at null: back to the spot in front of HQ */
  | { t: 'rally'; at: Vec2 | null }
  | { t: 'view' } | { t: 'debug'; k: DebugKey }
  /** a cheat: change one balance value (see tuning.ts). v null: back to the config file's; with path '', all of them */
  | { t: 'tune'; path: string; v: StatValue | null }
  /** every 5 s of a match, for the performance log: how this page is doing. gpu: ms a frame, -1 if the browser won't say */
  | { t: 'perf'; view: 'cmd' | 'field' | 'spec'; parts: Partial<Record<PerfPart, Summary>>; gpu: number; calls: number; tris: number; heapMB: number; ping: number }
  /** once per page load: milliseconds for each step, and what it runs on */
  | { t: 'loadinfo'; ms: Record<'download' | 'world' | 'scene' | 'warm', number>; files: number; kb: number; gpu: string; w: number; h: number; low: boolean };
/** gap: time between frames. js: our own work in a frame, made up of the parts after it. snapgap: time between snapshots arriving */
export const PERF_PARTS = ['gap', 'js', 'snapgap', 'decode', 'interpolate', 'control', 'fog', 'units', 'effects', 'scenery', 'labels', 'render', 'hud'] as const;
export type PerfPart = (typeof PERF_PARTS)[number];

const num = (v: unknown, lo: number, hi: number): number => { if (typeof v !== 'number' || !Number.isFinite(v)) throw 0; return clamp(v, lo, hi); };
const int = (v: unknown, lo: number, hi: number): number => { if (!Number.isInteger(v) || (v as number) < lo || (v as number) > hi) throw 0; return v as number; };
const bool = (v: unknown): boolean => { if (typeof v !== 'boolean') throw 0; return v; };
const str = (v: unknown, max: number): string => { if (typeof v !== 'string' || v.length > max * 4) throw 0; return cleanText(v, max); };
const oneOf = <T>(v: unknown, list: readonly T[]): T => { if (!list.includes(v as T)) throw 0; return v as T; };
const ids = (v: unknown): number[] => { if (!Array.isArray(v) || v.length > 16) throw 0; return v.map(i => int(i, 0, 65535)); };
const opt = <T>(v: unknown, f: (v: unknown) => T): T | undefined => (v === undefined ? undefined : f(v));
/** drop control, zero-width and text-direction characters, collapse spaces, and cut to length without splitting an emoji */
export const cleanText = (s: string, max: number) => [...s.replace(/[\p{Cc}\p{Cf}\p{Co}\p{Cs}\u2028\u2029]/gu, '').replace(/\s+/g, ' ').trim()].slice(0, max).join('').trim();

export function parseClient(raw: string): ClientMsg | null {
  try {
    const m = JSON.parse(raw) as Record<string, unknown>; if (typeof m !== 'object' || m === null) return null;
    switch (m.t) {
      case 'hello': return { t: 'hello', v: int(m.v, 0, 1e6), name: str(m.name, 16), token: str(m.token, 64), takeover: bool(m.takeover) };
      case 'set': return { t: 'set', name: opt(m.name, v => str(v, 16)), team: opt(m.team, v => oneOf(v, [0, 1] as const)), role: opt(m.role, v => oneOf(v, ['commander', 'officer', 'spectator'] as const)), color: opt(m.color, v => int(v, 0, 7)), ready: opt(m.ready, bool) };
      case 'cfg': return { t: 'cfg', map: opt(m.map, v => oneOf(v, MAP_KEYS)), seed: opt(m.seed, v => int(v, 1, SEED_MAX)), options: opt(m.options, v => { const o = readOptions(v); if (!o) throw 0; return o; }), difficulty: opt(m.difficulty, v => oneOf(v, ['easy', 'normal', 'hard'] as const)), style: opt(m.style, v => oneOf(v, STYLE_CHOICES)), tickets: opt(m.tickets, v => oneOf(v, TICKET_OPTIONS)), locked: opt(m.locked, bool), cheats: opt(m.cheats, bool) };
      case 'start': return { t: 'start', sandbox: bool(m.sandbox) };
      case 'pause': return { t: 'pause', on: bool(m.on) };
      case 'kick': case 'host': return { t: m.t, id: int(m.id, 0, 65535) };
      case 'chat': { const text = str(m.text, 160); return text ? { t: 'chat', text } : null; }
      case 'typing': return { t: 'typing', on: bool(m.on) };
      case 'end': case 'lobby': case 'loaded': case 'view': case 'leave': return { t: m.t };
      case 'ping': return { t: 'ping', n: num(m.n, 0, 1e12) };
      case 'in': {
        if (!Array.isArray(m.c) || m.c.length > 30) return null;
        return { t: 'in', rt: num(m.rt, 0, 1e7), c: m.c.map((c: unknown) => { if (!Array.isArray(c) || c.length !== 4) throw 0; return { s: int(c[0], 1, 4e9), b: int(c[1], 0, BTN_ALL), y: wrapA(num(c[2], -1e4, 1e4)), p: num(c[3], -1.5, 1.5) }; }) };
      }
      case 'order': return { t: 'order', ids: ids(m.ids), k: oneOf(m.k, ['move', 'amove', 'stop', 'retreat'] as const), x: num(m.x, -1e3, 1e3), z: num(m.z, -1e3, 1e3), target: int(m.target, 0, 65535), man: m.man == null ? 0 : int(m.man, 0, 65535), q: bool(m.q), face: m.face == null ? null : num(m.face, -4, 4) };
      case 'build': return { t: 'build', type: oneOf(m.type, SQUAD_KEYS) };
      case 'cancel': return { t: 'cancel', i: int(m.i, 0, 4) };
      case 'reinf': return { t: 'reinf', ids: ids(m.ids) };
      case 'mark': return { t: 'mark', x: num(m.x, -1e3, 1e3), z: num(m.z, -1e3, 1e3), c: oneOf(m.c, Object.keys(PINGS) as PingKind[]) };
      case 'strike': return { t: 'strike', x: num(m.x, -1e3, 1e3), z: num(m.z, -1e3, 1e3), dir: wrapA(num(m.dir, -10, 10)) };
      case 'rally': { if (m.at === null) return { t: 'rally', at: null }; const at = m.at as Record<string, unknown>; return { t: 'rally', at: { x: num(at.x, -1e3, 1e3), z: num(at.z, -1e3, 1e3) } }; }
      case 'debug': return { t: 'debug', k: oneOf(m.k, ['ally', 'foe', 'reveal', 'freeze', 'enemy'] as const) };
      case 'tune': { if (m.path === '' && m.v === null) return { t: 'tune', path: '', v: null }; const path = m.path as string, def = FIELDS.get(path); if (!def) return null; if (m.v === null) return { t: 'tune', path, v: null }; const v = readStat(path, m.v); return v === null ? null : { t: 'tune', path, v }; }
      case 'perf': {
        const given = m.parts as Record<string, unknown>, parts: Partial<Record<PerfPart, Summary>> = {}; if (typeof given !== 'object' || given === null) return null;
        for (const k of PERF_PARTS) { const v = given[k]; if (v === undefined) continue; if (!Array.isArray(v) || v.length !== 6) return null; parts[k] = v.map(x => num(x, 0, 1e6)) as Summary; }
        return { t: 'perf', view: oneOf(m.view, ['cmd', 'field', 'spec'] as const), parts, gpu: num(m.gpu, -1, 1e4), calls: num(m.calls, 0, 1e6), tris: num(m.tris, 0, 1e9), heapMB: num(m.heapMB, 0, 1e5), ping: num(m.ping, 0, 1e5) };
      }
      case 'loadinfo': { const v = (m.ms ?? {}) as Record<string, unknown>, ms = (k: string) => num(v[k], 0, 1e6); return { t: 'loadinfo', ms: { download: ms('download'), world: ms('world'), scene: ms('scene'), warm: ms('warm') }, files: int(m.files, 0, 1e4), kb: num(m.kb, 0, 1e7), gpu: str(m.gpu, 120), w: int(m.w, 0, 1e5), h: int(m.h, 0, 1e5), low: bool(m.low) }; }
      default: return null;
    }
  } catch { return null; }
}

// ---------- server → client ----------
export type Phase = 'lobby' | 'loading' | 'countdown' | 'playing' | 'results';
export interface LobbyPlayer { id: number; name: string; team: Team; role: Role; color: number; ready: boolean; connected: boolean; host: boolean; inMatch: boolean }
export interface ResultRow { name: string; team: Team; role: Role; color: number; kills: number; deaths: number }
export interface RoomState {
  t: 'room'; phase: Phase; you: number; map: MapKey; /** of the generated map; 0 until one is chosen */ seed: number; /** what the host asked of it */ options: MapOptions; locked: boolean; difficulty: Difficulty; style: StyleChoice; tickets: number; sandbox: boolean; cheats: boolean; /** how many balance values differ from the config files */ tuned: number;
  paused: '' | 'host' | 'hostgone'; count: number; players: LobbyPlayer[];
  results: { winner: Team | null; time: number; tickets: [number, number]; rows: ResultRow[] } | null;
}
export type ServerMsg =
  | RoomState
  | { t: 'welcome'; token: string; you: number }
  | { t: 'denied'; why: string; form: boolean }
  | { t: 'chat'; /** which player */ id: number; from: string; color: number; text: string; team: boolean }
  | { t: 'note'; text: string }
  /** every balance value that differs from the config files, now */
  | { t: 'tuning'; set: Tuning }
  | { t: 'pong'; n: number };

/** things that happen at a moment; `player` / `team` limit who may hear of them */
export type GameEvent =
  | { e: 'shot'; src: number; a: Vec3; b: Vec3; team: Team; big: boolean; hit: boolean; dust: boolean; /** a player's shot: the moment of the match he was seeing */ at?: number }
  | { e: 'shell'; w: 'mortar' | 'grenade' | 'smoke'; src: number; team: Team } & Shot
  | { e: 'proj'; id: number; src: number; a: Vec3; d: Vec3; v: number; team: Team; w: WeaponKey }
  | { e: 'boom'; x: number; z: number; k: number; fire: boolean; /** the projectile that ends here */ id?: number; /** where, if that is well above the ground */ y?: number }
  /** an airstrike was called: bombs fall in T seconds, flying towards `dir` */
  | { e: 'strike'; x: number; z: number; dir: number; T: number; team: Team }
  /** one of its bombs has left the plane and hits here in T seconds */
  | { e: 'bomb'; x: number; z: number; dir: number; T: number; team: Team }
  | { e: 'msg'; text: string; team?: Team; player?: number }
  | { e: 'hurt'; player: number; d: number; x: number; z: number }
  | { e: 'hit'; player: number; kill: boolean }
  /** `spot`: an officer pointing something out to the commander, rather than the commander to the officers */
  | { e: 'mark'; x: number; z: number; name: string; c: PingKind; team: Team; spot: boolean; /** what was spotted, or '' for open ground */ what: string };

export interface SquadInfo {
  id: number; type: SquadType; /** soldiers alive, without officers */ n: number; /** officers in it on foot */ off: number; hp: number; x: number; z: number; o: string; path: number[]; q: number[]; nq: number;
  supp: boolean; pin: boolean; setup: boolean; moving: boolean; cov: string; rep: boolean; lead: number; hq: boolean;
  /** getting men back at HQ: how far along the next one is (0 to 1), or -1 */ fill: number; /** near a supply truck */ fast: boolean; /** its medics are healing somebody in the squad */ heal: boolean;
}
export interface SelfInfo {
  ent: number; hp: number; dead: boolean; wait: number; ep: number; seq: number; c: Ctl; supp: boolean; pin: boolean; cov: string; hq: boolean; rep: boolean; /** near a supply truck */ fast: boolean; /** you are getting better out of combat, or its medics are healing you or somebody in your squad */ heal: boolean;
  /** n, hp: its soldiers, or the vehicle; officers on foot are not among them */ sq: { type: SquadType; n: number; lead: boolean; /** what its buffs make of his own pace (×) */ pace: number; state: 'hold' | 'follow' | 'fight'; hp: number[] } | null; near: SquadType | null;
}
/** refreshed a few times a second rather than in every snapshot */
export interface SlowInfo {
  points: { own: -1 | Team; prog: number; con: boolean }[];
  /** the commander's latest ping of each color, while it lasts */ pings: { x: number; z: number; c: PingKind }[];
  /** smoke canisters burning, either side's: everyone sees them. left: seconds */ smokes: { id: number; x: number; z: number; team: Team; left: number }[];
  /** satchel charges on the ground that this player can see. The page draws the model and marks them nowhere else */ satchels: { id: number; x: number; z: number; team: Team }[];
  /** a cheat: fog of war switched off */ reveal: boolean;
  /** which walls are gone (World.broken) */ broken: string;
  /** what your side knows of each set piece on the map. 0: nothing, 1: where it stands, 2: that it is destroyed */ pieces: number[];
  mates: { id: number; ent: number; up: boolean }[];
  cmd: { mp: number; inc: number; queue: SquadType[]; prod: number; tickets: [number, number]; /** seconds until the next airstrike */ strike: number; squads: SquadInfo[]; /** what officers have pointed out through binoculars; id: which player */ spots: { id: number; x: number; z: number; c: PingKind; what: string }[];
    /** where fire may be called down: see confirmed() in sim/game.ts */ fire: Target[]; /** people play officers on this side, so only they can confirm */ officers: boolean;
    /** where the commander sends newly built squads, if set */ rally: Vec2 | null } | null;
}
/** a confirmed target. left: seconds it still counts, or -1 for as long as a squad watches it */
export interface Target { x: number; z: number; by: 'smoke' | 'ping' | 'squad'; left: number }
export interface SnapHead { T: number; view: 'cmd' | 'field' | 'spec'; team: Team; me: SelfInfo | null; slow?: SlowInfo; ev: GameEvent[] }
export interface Ent {
  id: number; sq: number; x: number; z: number; yaw: number; /** where a turret points, or the middle of a set-up HMG's arc */ tyaw: number; hp: number; color: number; w: WeaponKey; team: Team;
  alive: boolean; moving: boolean; officer: boolean; up: boolean; player: boolean; /** suppressed, or even pinned: anyone who sees him sees it */ supp: boolean; pin: boolean; /** a player on foot, ducking, or on his way down to the ground or up */ crouch: boolean; /** flat on the ground: a player who chose to, or men under fire */ prone: boolean; /** a player who is writing to his team, or has just done so: he gestures as if he spoke */ talk: boolean;
}
export interface Snapshot { head: SnapHead; ents: Ent[] }

/** bytes for one soldier or vehicle */
export const ENT = 16;
const ANG = 10000, POS = 150; // 16-bit positions: steps of 7 mm, up to 218 m from the centre
const F = { ALIVE: 1, MOVING: 2, OFFICER: 4, UP: 8, PLAYER: 16, TEAM: 32, SUPP: 64, PIN: 128 }, CROUCH = 128, PRONE = 64, TALK = 32, WEAPON = 31; // the last ones share a byte with the weapon
const encoder = new TextEncoder(), decoder = new TextDecoder();

export function encodeSnapshot(s: Snapshot): Uint8Array<ArrayBuffer> {
  const j = encoder.encode(JSON.stringify(s.head)), out = new Uint8Array(4 + j.length + s.ents.length * ENT), d = new DataView(out.buffer);
  d.setUint32(0, j.length); out.set(j, 4); let o = 4 + j.length;
  for (const e of s.ents) {
    d.setUint16(o, e.id); d.setUint16(o + 2, e.sq); d.setInt16(o + 4, Math.round(e.x * POS)); d.setInt16(o + 6, Math.round(e.z * POS));
    d.setInt16(o + 8, Math.round(wrapA(e.yaw) * ANG)); d.setInt16(o + 10, Math.round(wrapA(e.tyaw) * ANG));
    d.setUint8(o + 12, e.hp > 0 ? Math.max(1, Math.round(clamp(e.hp, 0, 1) * 255)) : 0); d.setUint8(o + 13, e.color); d.setUint8(o + 14, WEAPON_KEYS.indexOf(e.w) | (e.crouch ? CROUCH : 0) | (e.prone ? PRONE : 0) | (e.talk ? TALK : 0));
    d.setUint8(o + 15, (e.alive ? F.ALIVE : 0) | (e.moving ? F.MOVING : 0) | (e.officer ? F.OFFICER : 0) | (e.up ? F.UP : 0) | (e.player ? F.PLAYER : 0) | (e.team ? F.TEAM : 0) | (e.supp ? F.SUPP : 0) | (e.pin ? F.PIN : 0)); o += ENT;
  }
  return out;
}
export function decodeSnapshot(buf: ArrayBuffer): Snapshot {
  const d = new DataView(buf), n = d.getUint32(0), head = JSON.parse(decoder.decode(new Uint8Array(buf, 4, n))) as SnapHead, ents: Ent[] = [];
  for (let o = 4 + n; o + ENT <= buf.byteLength; o += ENT) {
    const f = d.getUint8(o + 15);
    ents.push({
      id: d.getUint16(o), sq: d.getUint16(o + 2), x: d.getInt16(o + 4) / POS, z: d.getInt16(o + 6) / POS, yaw: d.getInt16(o + 8) / ANG, tyaw: d.getInt16(o + 10) / ANG,
      hp: d.getUint8(o + 12) / 255, color: d.getUint8(o + 13), w: WEAPON_KEYS[d.getUint8(o + 14) & WEAPON], team: f & F.TEAM ? 1 : 0,
      alive: !!(f & F.ALIVE), moving: !!(f & F.MOVING), officer: !!(f & F.OFFICER), up: !!(f & F.UP), player: !!(f & F.PLAYER), supp: !!(f & F.SUPP), pin: !!(f & F.PIN), crouch: !!(d.getUint8(o + 14) & CROUCH), prone: !!(d.getUint8(o + 14) & PRONE), talk: !!(d.getUint8(o + 14) & TALK),
    });
  }
  return { head, ents };
}
