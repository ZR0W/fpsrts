// Geometry over one map: ground height, line of sight, cover, collision, path finding and which walls still stand.
// The server and every client build it from the same map, so they agree; only the list of broken walls is sent.
import { BUILDING_KEYS, type BuildingKind } from './buildings.ts';
import { BRIDGE, clamp, DUMP, GROUND, hurt, lerp, parts, SLOPE, TOWER, WALLS, WIRE, type Damage, type PieceKind } from './defs.ts';
import type { MapDef, SetPieceDef } from './map.ts';
import { Posts, type Post } from './posts.ts';
import type { Probe } from './probe.ts';
export { rayPost } from './posts.ts';

/** y: the ground it stands on. house: which house it belongs to, or -1. hp: what explosions have left of it. piece: which set piece it belongs to, or -1. body: the tower, dump or bridge itself, rather than a wall. A bridge stops nobody, and its box is only the one around it: see Bridge */
export interface Obstacle { i: number; x0: number; x1: number; z0: number; z1: number; y: number; h: number; low: boolean; hedge: boolean; house: number; hp: number; max: number; broken: boolean; piece: number; body: 'tower' | 'dump' | 'bridge' | null }
/** ob: the thing to destroy. A mortar has none: it is its crew that counts */
export interface Piece { i: number; kind: PieceKind; x: number; z: number; y: number; ob: Obstacle | null }
/** `at`: as in MapDef.bridges. (ux, uz): the way it runs, for `len` metres. rails: its sides, where it stands over water [x0, z0, x1, z1]: nobody climbs up or down there. ob: its health, and whether it still stands */
export interface Bridge { at: number[]; len: number; ux: number; uz: number; rails: number[][]; ob: Obstacle }
/** along: the axis the two door walls run along */
export interface House { x0: number; x1: number; z0: number; z1: number; y: number; h: number; walls: Obstacle[]; along: 'x' | 'z'; /** what it looks like; null: a plain house */ kind: BuildingKind | null }
export interface Vec2 { x: number; z: number }
export interface Vec3 { x: number; y: number; z: number }
const CELL = 2, BUCKET = 10, REACH = 2;
export const DOOR = 2.2, WALL = 0.3, /** a window opens from SILL up to LINTEL, and is WIDE times as wide as the solid wall beside it */ SILL = 0.9, LINTEL = 2.4, WIDE = 2, GRASS_H = 1.5, /** height of the water's surface */ WATER = -0.6, TREE_H = 7;
/** set pieces: how much level ground each one needs around its middle, and half the width of a tower's platform */
export const PIECE_R: Record<PieceKind, number> = { mortar: 4.6, tower: 3.4, dump: 5.2 }, DECK = 2.2;
/** a metre of tall grass counts as this many extra metres of distance when somebody tries to see through it */
const GRASS = 3;

/** where the line enters the box grown by `inf` (0 to 1), or -1 */
function segBox(ax: number, az: number, bx: number, bz: number, o: Obstacle, inf: number) {
  let t0 = 0, t1 = 1;
  for (let k = 0; k < 2; k++) {
    const a = k ? az : ax, d = k ? bz - az : bx - ax, lo = (k ? o.z0 : o.x0) - inf, hi = (k ? o.z1 : o.x1) + inf;
    if (Math.abs(d) < 1e-9) { if (a < lo || a > hi) return -1; continue; }
    const ta = (lo - a) / d, tb = (hi - a) / d;
    t0 = Math.max(t0, Math.min(ta, tb)); t1 = Math.min(t1, Math.max(ta, tb));
    if (t0 > t1) return -1;
  }
  return t0;
}

// ---------- the ground, worked out once for each map ----------
/** grass: 1 tall grass, 2 trees. floor: what feet and wheels meet on each square metre (see FLOOR). tanks: metres to the nearest place closed to vehicles, deep water or trees (negative: inside), one value per metre, with every bridge standing. shore: see shoreOf() */
interface Terrain { shore: (x: number, z: number) => number; nx: number; h: Float32Array; grass: Uint8Array; floor: Uint8Array; tanks: Float32Array | null; /** the round things on it, once a World has been built */ posts: Posts | null }
/** distance to a line from (a, b) to (c, d) */
const toLine = (x: number, z: number, a: number, b: number, c: number, d: number) => { const ux = c - a, uz = d - b, t = clamp(((x - a) * ux + (z - b) * uz) / (ux * ux + uz * uz || 1), 0, 1), px = x - a - ux * t, pz = z - b - uz * t; return Math.sqrt(px * px + pz * pz); };
/** the gap between a straight walk and a straight fence: 0 if they cross */
function apart(ax: number, az: number, bx: number, bz: number, [c, d, e, f]: number[]) {
  const side = (px: number, pz: number, qx: number, qz: number, x: number, z: number) => (qx - px) * (z - pz) - (qz - pz) * (x - px);
  if (side(ax, az, bx, bz, c, d) * side(ax, az, bx, bz, e, f) < 0 && side(c, d, e, f, ax, az) * side(c, d, e, f, bx, bz) < 0) return 0;
  return Math.min(toLine(ax, az, c, d, e, f), toLine(bx, bz, c, d, e, f), toLine(c, d, ax, az, bx, bz), toLine(e, f, ax, az, bx, bz));
}
/** kinds of ground that change the pace, by their number in Terrain.floor; 0 is open ground */
const FLOOR = [null, 'grass', 'sand', 'road', 'wire'] as const, /** half the width of a road, as painted in client/gfx/scenery.ts */ ROAD = 2;
/** half the width of a belt of barbed wire */
export const BELT = 1.25;
/** who is moving: a man, something on wheels, or something on tracks */
export type Body = boolean | 'tracks';
const wireFor = (b: Body) => (b === 'tracks' ? WIRE.tracks : b ? WIRE.wheels : WIRE.men);
/** blk: which cells are too close to an obstacle for a body of some size. area: which cells it can get to from each other */
interface Grid { blk: Uint8Array; area: Int32Array }
/** What a metre costs a walker (or a vehicle) in each cell of the path grid, next to open level ground. low: the cheapest there is; far: metres of dearer ground, at least, before the nearest cell cheaper than open ground.
 *  road, grass, sand, wire: the balance values it was worked out from */
interface Going { road: number; grass: number; sand: number; wire: number; cost: Float32Array; low: number; far: Float32Array }
/** a metre of water counts as this many extra metres when men choose a route, the climb down the bank and up again included */
const WET = 2.5;
/** the search for a route leans this much towards its target. It then looks at far fewer cells, and routes get no more than this much worse (about a thousandth, on the whole) */
const HASTE = 1.06;
const STEP_I = [-1, 1, 0, 0, -1, 1, -1, 1], STEP_J = [0, 0, -1, 1, -1, -1, 1, 1];
/** distances to water and woods are only worked out this far: nothing needs to know more */
const FAR = 20;
/** metres from the water's edge, at most FAR; negative in the river */
function shoreOf(map: MapDef) {
  if (!map.rivers) return () => FAR; const hx = map.w / 2, hz = map.h / 2, n = map.w + 1, known = new Float32Array(n * (map.h + 1)).fill(FAR), segs = map.rivers.flatMap(({ line, half }) => line.slice(1).map((p, i) => [...line[i], ...p, half]));
  for (const [a, b, c, d, half] of segs) { // asked for many times on whole metres, so those are worked out first
    const R = half + FAR; spots(map, Math.min(a, c) - R, Math.max(a, c) + R, Math.min(b, d) - R, Math.max(b, d) + R, 0, (x, z) => { const k = x + hx + (z + hz) * n, m = toLine(x, z, a, b, c, d) - half; if (m < known[k]) known[k] = m; });
  }
  return (x: number, z: number) => { const i = x + hx, j = z + hz; if (i % 1 === 0 && j % 1 === 0) return known[i + j * n]; let m = FAR; for (const [a, b, c, d, half] of segs) m = Math.min(m, toLine(x, z, a, b, c, d) - half); return m; };
}
/** every whole metre (off = 0) or middle of a square metre (off = 0.5) in a box, cut off at the edge of the map */
function spots(map: MapDef, x0: number, x1: number, z0: number, z1: number, off: number, f: (x: number, z: number) => void) {
  const hx = map.w / 2, hz = map.h / 2, top = 2 * off; for (let z = Math.max(-hz, Math.floor(z0)) + off; z <= Math.min(hz - top, Math.ceil(z1)) + off; z++) for (let x = Math.max(-hx, Math.floor(x0)) + off; x <= Math.min(hx - top, Math.ceil(x1)) + off; x++) f(x, z);
}
const within = (list: number[][] | undefined, x: number, z: number) => { let m = FAR; for (const [a, b, c, d, half] of list ?? []) m = Math.min(m, toLine(x, z, a, b, c, d) - half); return m; };
/** Terrain.tanks for one spot on a whole metre, away from woods: how far from deep water, given the bridges that stand */
const banks = (map: MapDef, shore: Terrain['shore'], bridges: number[][] | undefined, x: number, z: number) => { const s = shore(x, z); return s < FAR ? Math.max(s, -within(bridges, x, z), -within(map.fords, x, z)) : FAR; };
const made = new WeakMap<MapDef, Terrain>();
const smooth = (u: number) => { const k = clamp(u, 0, 1); return k * k * (3 - 2 * k); };
const hash = (i: number, j: number) => { let n = Math.imul(i, 374761393) + Math.imul(j, 668265263); n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };
const noise = (x: number, z: number) => { const i = Math.floor(x), j = Math.floor(z), u = smooth(x - i), v = smooth(z - j); return lerp(lerp(hash(i, j), hash(i + 1, j), u), lerp(hash(i, j + 1), hash(i + 1, j + 1), u), v); };
export function terrainOf(map: MapDef): Terrain { // plain arithmetic only (no sin or exp), so every browser gets exactly the same ground
  const old = made.get(map); if (old) return old;
  const hx = map.w / 2, hz = map.h / 2, nx = map.w / CELL + 1, nz = map.h / CELL + 1, h = new Float32Array(nx * nz), grass = new Uint8Array(map.w * map.h);
  const shore = shoreOf(map);
  if (map.hills) {
    const hills = map.hills, each = (f: (x: number, z: number) => number) => { for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) h[i + j * nx] = f(i * CELL - hx, j * CELL - hz); };
    const raw = (x: number, z: number) => { let y = noise(x / 23 + 50, z / 23 + 50) * 1.6; for (let i = 0; i < hills.length; i++) { const q = hills[i], a = (x - q[0]) / q[2]; if (a >= 1 || a <= -1) continue; const b = (z - q[1]) / q[3], d = a * a + b * b; if (d < 1) y += q[4] * (1 - d) ** 2; } return y; };
    const edge = (x: number, z: number) => raw(x, z) * smooth((Math.min(hx - Math.abs(x), hz - Math.abs(z)) - 2) / 18) * (map.rivers ? smooth((shore(x, z) - 2) / 18) : 1), gap = (a: number[], x: number, z: number) => Math.sqrt((a[0] - x) ** 2 + (a[1] - z) ** 2);
    // level places [x, z, radius, height]: flat inside the radius, blended into the slopes and into each other outside it. Houses near a point share its level
    const flat = map.hq.map(q => [q.x, q.z, q.r + 3, 0]), near = map.points.map(p => [p.x, p.z, 11, edge(p.x, p.z)]);
    const share = (x: number, z: number) => { if (!map.rivers) return near.find(p => gap(p, x, z) < 42)?.[3] ?? edge(x, z); let sum = 1, top = edge(x, z); for (const p of near) { const k = 4 * (1 - smooth((gap(p, x, z) - 14) / 46)); sum += k; top += k * p[3]; } return top / sum * smooth((shore(x, z) + 2) / 20); }; // on a river map the levels fade into each other, and down to the bank
    const level = [...flat, ...near, ...map.houses.map(([x, z, w, d]) => [x, z, Math.sqrt(w * w + d * d) / 2 + 1, share(x, z)]), ...(map.setpieces ?? []).map(p => [p.x, p.z, PIECE_R[p.kind] + 1, share(p.x, p.z)])];
    each((x, z) => {
      let top = edge(x, z), sum = 1; for (let i = 0; i < level.length; i++) { const p = level[i], far = p[2] + 24, dx = p[0] - x, dz = p[1] - z; if (dx > far || dx < -far || dz > far || dz < -far) continue; const u = smooth((gap(p, x, z) - p[2]) / 24); if (u < 1) { const k = Math.min(1e6, (1 - u) / (u + 1e-9)); top += p[3] * k; sum += k; } } top /= sum;
      if (map.rivers) { const s = shore(x, z); if (s < 3) top = top * smooth(s / 3) - lerp(0.95, 1.6, smooth(within(map.fords, x, z) / 4)) * smooth((2 - s) / 5); } return top; // the river bed, shallower at a ford
    });
  }
  const round = ([cx, cz, rx, rz]: number[], kind: number) => spots(map, cx - rx, cx + rx, cz - rz, cz + rz, 0.5, (x, z) => { if (((x - cx) / rx) ** 2 + ((z - cz) / rz) ** 2 < 1 && shore(x, z) >= 1) grass[Math.floor(x + hx) + Math.floor(z + hz) * map.w] = kind; });
  for (const g of map.grass) round(g, 1);
  for (const [cx, cz, w, d] of map.houses) spots(map, cx - w / 2 - 2, cx + w / 2 + 2, cz - d / 2 - 2, cz + d / 2 + 2, 0.5, (x, z) => { if (Math.abs(x - cx) < w / 2 + 1 && Math.abs(z - cz) < d / 2 + 1) grass[Math.floor(x + hx) + Math.floor(z + hz) * map.w] = 0; });
  for (const p of map.setpieces ?? []) { const r = PIECE_R[p.kind]; spots(map, p.x - r, p.x + r, p.z - r, p.z + r, 0.5, (x, z) => { grass[Math.floor(x + hx) + Math.floor(z + hz) * map.w] = 0; }); }
  for (const [x, z, r] of map.woods ?? []) round([x, z, r, r], 2);
  // the same order as they are painted in: sand, roads over it, tall grass over both; then barbed wire, house floors, which are open ground, and bridges
  const floor = new Uint8Array(map.w * map.h), lay = (x: number, z: number, kind: number) => { floor[Math.floor(x + hx) + Math.floor(z + hz) * map.w] = kind; };
  for (let k = 0; k < grass.length; k++) if (grass[k] === 2) floor[k] = 1;
  for (const [cx, cz, rx, rz] of map.sand ?? []) spots(map, cx - rx, cx + rx, cz - rz, cz + rz, 0.5, (x, z) => { const a = (x - cx) / rx, b = (z - cz) / rz; if (a * a + b * b < 1) lay(x, z, 2); });
  for (const line of map.roads) for (let i = 1; i < line.length; i++) { const [a, b] = line[i - 1], [c, d] = line[i]; spots(map, Math.min(a, c) - ROAD, Math.max(a, c) + ROAD, Math.min(b, d) - ROAD, Math.max(b, d) + ROAD, 0.5, (x, z) => { if (toLine(x, z, a, b, c, d) <= ROAD) lay(x, z, 3); }); }
  for (let k = 0; k < grass.length; k++) if (grass[k] === 1) floor[k] = 1;
  for (const [a, b, c, d] of map.wire) spots(map, Math.min(a, c) - BELT, Math.max(a, c) + BELT, Math.min(b, d) - BELT, Math.max(b, d) + BELT, 0.5, (x, z) => { if (toLine(x, z, a, b, c, d) <= BELT) lay(x, z, 4); });
  for (const [cx, cz, w, d] of map.houses) spots(map, cx - w / 2, cx + w / 2, cz - d / 2, cz + d / 2, 0.5, (x, z) => { if (Math.abs(x - cx) < w / 2 && Math.abs(z - cz) < d / 2) lay(x, z, 0); });
  for (const [a, b, c, d, half] of map.bridges ?? []) { const l = Math.sqrt((c - a) ** 2 + (d - b) ** 2), ux = (c - a) / l, uz = (d - b) / l, R = l / 2 + half, mx = (a + c) / 2, mz = (b + d) / 2; spots(map, mx - R, mx + R, mz - R, mz + R, 0.5, (x, z) => { const t = (x - a) * ux + (z - b) * uz, e = (x - a) * uz - (z - b) * ux; if (t >= 0 && t <= l && e >= -half && e <= half) lay(x, z, 3); }); }
  let tanks: Float32Array | null = null;
  if (map.rivers || map.woods) {
    const n = map.w + 1, near = tanks = new Float32Array(n * (map.h + 1)).fill(FAR);
    for (const [wx, wz, r] of map.woods ?? []) spots(map, wx - r - FAR, wx + r + FAR, wz - r - FAR, wz + r + FAR, 0, (x, z) => { const k = x + hx + (z + hz) * n; near[k] = Math.min(near[k], Math.sqrt((x - wx) ** 2 + (z - wz) ** 2) - r); });
    for (let j = 0, k = 0; j <= map.h; j++) for (let i = 0; i <= map.w; i++, k++) { near[k] = Math.min(near[k], banks(map, shore, map.bridges, i - hx, j - hz)); }
  }
  const t: Terrain = { shore, nx, h, grass, floor, tanks, posts: null }; made.set(map, t); return t;
}

export class World {
  readonly map: MapDef; readonly hx: number; readonly hz: number; readonly obs: Obstacle[] = []; readonly houses: House[] = []; readonly pieces: Piece[] = []; private towers: Piece[] = [];
  /** client: the set pieces this side has not found yet, which its maps don't show */ unseen = new Set<number>();
  /** which obstacles are broken, four to a hex digit */ broken = '';
  /** for the performance log */ probe: Probe | null = null; sights = 0;
  readonly bridges: Bridge[] = []; /** which bridges are down, and what follows from it: the sides of those that stand, and Terrain.tanks without the others */ private down = ''; private rails: number[][] = []; private tanks: Float32Array | null;
  /** tree trunks, rocks, poles and everything else that is round and never breaks */ readonly posts!: Posts;
  private ter: Terrain; private bw: number; private bh: number; private buckets: Obstacle[][] = [];
  private gw: number; private gh: number; private grids = new Map<number, Grid>(); /** the same without walls and houses: it stays as it is when a wall falls */ private bare = new Map<number, Uint8Array>();
  private g: Float32Array; private h: Float32Array; private from: Int32Array; private stamp: Int32Array; private shut: Int32Array; private stampN = 0;

  constructor(map: MapDef) {
    this.map = map; this.hx = map.w / 2; this.hz = map.h / 2; this.ter = terrainOf(map); this.tanks = this.ter.tanks;
    this.bw = Math.ceil(map.w / BUCKET); this.bh = Math.ceil(map.h / BUCKET); this.gw = map.w / CELL; this.gh = map.h / CELL;
    const n = this.gw * this.gh; this.g = new Float32Array(n); this.h = new Float32Array(n); this.from = new Int32Array(n); this.stamp = new Int32Array(n); this.shut = new Int32Array(n);
    for (const at of map.bridges ?? []) {
      const [a, b, c, d, half] = at, l = Math.sqrt((c - a) ** 2 + (d - b) ** 2), ux = (c - a) / l, uz = (d - b) / l, ex = Math.abs(uz) * half, ez = Math.abs(ux) * half, rails: number[][] = [];
      this.bridges.push({ at, len: l, ux, uz, rails, ob: { i: -1, x0: Math.min(a, c) - ex, x1: Math.max(a, c) + ex, z0: Math.min(b, d) - ez, z1: Math.max(b, d) + ez, y: 0, h: 0.5, low: true, hedge: false, house: -1, hp: BRIDGE.hp, max: BRIDGE.hp, broken: false, piece: -1, body: 'bridge' } });
      for (const s of [-half, half]) { let from = -1, to = 0; for (let t = 0; t <= l; t += 0.5) if (this.land(a + ux * t - uz * s, b + uz * t + ux * s) < -0.15) { if (from < 0) from = t; to = t; } if (from >= 0) rails.push([a + ux * from - uz * s, b + uz * from + ux * s, a + ux * to - uz * s, b + uz * to + ux * s]); }
    }
    for (const [x, z, w, d, h] of map.buildings) {
      if (h >= 2.5) { this.put(x - w / 2, x + w / 2, z - d / 2, z + d / 2, h, Infinity); continue; }
      this.wall(x, z, w, d, h);
    }
    for (const v of map.houses) this.house(v);
    for (const [x, z] of map.hedges) this.put(x - 0.55, x + 0.55, z - 0.55, z + 0.55, 1, Infinity).hedge = true;
    for (const p of map.setpieces ?? []) this.piece(p);
    for (const { ob } of this.bridges) { ob.i = this.obs.length; this.obs.push(ob); } this.rails = this.bridges.flatMap(b => b.rails);
    this.index(); this.posts = this.ter.posts ??= new Posts(map, this); this.grid(0.9); this.going(false); this.going(true); this.going('tracks'); // ready before the first order of the match
  }
  private put(x0: number, x1: number, z0: number, z1: number, h: number, hp: number, house = -1, y = this.ground((x0 + x1) / 2, (z0 + z1) / 2)) {
    const o: Obstacle = { i: this.obs.length, x0, x1, z0, z1, y, h, low: h < 2.5, hedge: false, house, hp, max: hp, broken: false, piece: -1, body: null }; this.obs.push(o); return o;
  }
  /** low walls: short pieces that follow the ground and break one at a time */
  private wall(x: number, z: number, w: number, d: number, h: number, piece = -1) {
    const along = w >= d, len = along ? w : d, k = Math.ceil(len / 4);
    for (let i = 0; i < k; i++) { const a = -len / 2 + i / k * len, b = a + len / k; this.put(along ? x + a : x - w / 2, along ? x + b : x + w / 2, along ? z - d / 2 : z + a, along ? z + d / 2 : z + b, h, 120).piece = piece; }
  }
  /** Sandbags on three sides, and for a tower or a dump the thing itself: an obstacle whose health, once gone, tells every client it has fallen, as with any wall */
  private piece({ kind, x, z }: SetPieceDef) {
    const i = this.pieces.length, P: Piece = { i, kind, x, z, y: this.ground(x, z), ob: null }; this.pieces.push(P);
    const body = (k: 'tower' | 'dump', w: number, d: number, h: number, hp: number) => { P.ob = Object.assign(this.put(x - w / 2, x + w / 2, z - d / 2, z + d / 2, h, hp), { piece: i, body: k }); };
    if (kind === 'tower') { body('tower', DECK * 2, DECK * 2, 1.15, TOWER.hp); this.towers.push(P); return; }
    if (kind === 'dump') body('dump', 3.6, 2.8, 1.7, DUMP.hp); const [back, side, len] = kind === 'dump' ? [3.6, 3.4, 5.6] : [3, 3, 5.4];
    this.wall(x - back, z, 1.2, side * 2 + 1.2, 1.15, i); for (const s of [-side, side]) this.wall(x - back + 0.6 + len / 2, z + s, len, 1.2, 1.15, i);
  }
  /** walls in panels: a door in the middle of two opposite sides, windows (a low sill you can shoot over) in between */
  private house([x, z, w, d, h, kind]: number[]) {
    const n = this.houses.length, y = this.ground(x, z), along = w >= d ? 'x' : 'z', H: House = { x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2, y, h, walls: [], along, kind: BUILDING_KEYS[kind] ?? null }; this.houses.push(H);
    const side = (alongX: boolean, at: number, a: number, b: number, window: boolean) => H.walls.push(alongX ? this.put(a, b, at - WALL / 2, at + WALL / 2, window ? SILL : h, window ? 100 : 150, n, y) : this.put(at - WALL / 2, at + WALL / 2, a, b, window ? SILL : h, window ? 100 : 150, n, y));
    for (const alongX of [true, false]) for (const s of [-1, 1]) {
      const at = alongX ? z + s * d / 2 : x + s * w / 2, c = alongX ? x : z, L = alongX ? w : d, door = alongX === (along === 'x');
      const run = (a: number, b: number) => { const k = b - a < 2.4 ? 1 : 2 * Math.max(1, Math.round((b - a) / 5)) + 1, part = (b - a) / ((k + 1) / 2 + (k - 1) / 2 * WIDE), edge = (i: number) => (i === k ? b : a + part * (Math.ceil(i / 2) + Math.floor(i / 2) * WIDE)); for (let i = 0; i < k; i++) side(alongX, at, edge(i), edge(i + 1), i % 2 === 1); };
      if (door) { run(c - L / 2, c - DOOR / 2); run(c + DOOR / 2, c + L / 2); } else run(c - L / 2, c + L / 2);
    }
  }
  /** after any wall appears or goes: refresh the lookup table, the path grids and the text sent to clients */
  private index() {
    this.buckets = Array.from({ length: this.bw * this.bh }, () => []); this.grids.clear(); let s = '';
    for (let k = 0; k < this.obs.length; k += 4) { let v = 0; for (let b = 0; b < 4; b++) if (this.obs[k + b]?.broken) v |= 1 << b; s += v.toString(16); } this.broken = s; this.span();
    for (const o of this.obs) if (!o.broken && o.body !== 'bridge') for (let j = this.bj(o.z0 - REACH); j <= this.bj(o.z1 + REACH); j++) for (let i = this.bi(o.x0 - REACH); i <= this.bi(o.x1 + REACH); i++) this.buckets[i + j * this.bw].push(o);
  }
  /** after a bridge goes, or is back for the next match: the river below it is a river again, for feet, wheels and routes */
  private span() {
    const down = this.bridges.map(b => +b.ob.broken).join(''); if (down === this.down || (!this.down && !down.includes('1'))) return; this.down = down;
    const up = this.bridges.filter(b => !b.ob.broken), at = up.map(b => b.at), { map, hx, hz } = this, { shore } = this.ter; this.rails = up.flatMap(b => b.rails); this.tall = null; this.ways = [null, null, null]; this.bare.clear(); this.tanks = this.ter.tanks;
    if (up.length === this.bridges.length || !this.tanks) return; const near = this.tanks = this.tanks.slice();
    for (const { ob: o } of this.bridges) if (o.broken) spots(map, o.x0 - FAR, o.x1 + FAR, o.z0 - FAR, o.z1 + FAR, 0, (x, z) => { let m = banks(map, shore, at, x, z); for (const [wx, wz, r] of map.woods ?? []) m = Math.min(m, Math.sqrt((x - wx) ** 2 + (z - wz) ** 2) - r); near[x + hx + (z + hz) * (map.w + 1)] = m; });
  }
  private bi(x: number) { return clamp(Math.floor((x + this.hx) / BUCKET), 0, this.bw - 1); }
  private bj(z: number) { return clamp(Math.floor((z + this.hz) / BUCKET), 0, this.bh - 1); }
  /** tests the obstacles near a line (some of them twice) until one test says yes */
  private along(ax: number, az: number, bx: number, bz: number, hit: (o: Obstacle) => boolean) {
    if (ax > bx) { [ax, bx] = [bx, ax]; [az, bz] = [bz, az]; } const i0 = this.bi(ax), i1 = this.bi(bx), m = bx - ax > 1e-9 ? (bz - az) / (bx - ax) : 0;
    for (let i = i0; i <= i1; i++) {
      const za = i === i0 ? az : az + (i * BUCKET - this.hx - ax) * m, zb = i === i1 ? bz : az + ((i + 1) * BUCKET - this.hx - ax) * m;
      for (let j = this.bj(Math.min(za, zb)); j <= this.bj(Math.max(za, zb)); j++) for (const o of this.buckets[i + j * this.bw]) if (hit(o)) return true;
    }
    return false;
  }

  // ---------- walls that break ----------
  /** Something goes off here: wears down walls, towers and dumps in reach and returns those that gave way. `hit`: the one it struck, which gets the full hit.
   *  `landed`: it came down here by itself, and so strikes whatever stands on this spot */
  blast(x: number, z: number, R: number, dmg: Damage, hit: Obstacle | null = null, landed = false) {
    const P = this.probe, t0 = P ? P.now() : 0;
    const gone: Obstacle[] = [];
    for (const o of this.obs) {
      if (o.broken || o.max === Infinity) continue; const d = this.gapTo(o, x, z), full = o === hit || (landed && d === 0); if (!full && d >= R) continue;
      o.hp -= hurt(parts(dmg, full ? 1 : 0, full ? 1 : 1 - 0.8 * d / R), this.takes(o)); if (o.hp <= 0) { o.broken = true; gone.push(o); }
    }
    if (gone.length) this.index(); P?.add('wall damage', P.now() - t0); return gone;
  }
  /** metres from here to an obstacle, seen from above */
  private gapTo(o: Obstacle, x: number, z: number) {
    if (o.body !== 'bridge') return Math.hypot(Math.max(o.x0 - x, 0, x - o.x1), Math.max(o.z0 - z, 0, z - o.z1));
    const { at: [a, b, , , half], len, ux, uz } = this.bridges.find(q => q.ob === o)!, t = (x - a) * ux + (z - b) * uz; return Math.hypot(Math.max(-t, 0, t - len), Math.max(Math.abs((x - a) * uz - (z - b) * ux) - half, 0));
  }
  /** is this spot on or under a bridge, or where it used to be? */
  inSpan(o: Obstacle, x: number, z: number) { return this.gapTo(o, x, z) === 0; }
  /** does a route from here lead over (or under) this bridge? */
  crosses(o: Obstacle, from: Vec2, path: Vec2[]) { const { at } = this.bridges.find(q => q.ob === o)!; return path.some((p, i) => { const q = i ? path[i - 1] : from; return apart(q.x, q.z, p.x, p.z, at) <= at[4]; }); }
  private takes(o: Obstacle) { return (o.body === 'tower' ? TOWER : o.body === 'dump' ? DUMP : o.body === 'bridge' ? BRIDGE : WALLS).takes; }
  /** a direct hit on a wall, a tower, a dump or a bridge without an explosion. True: that was the end of it */
  wear(o: Obstacle, dmg: Damage) { if (o.broken || o.max === Infinity) return false; o.hp -= hurt(dmg, this.takes(o)); if (o.hp > 0) return false; o.broken = true; this.index(); return true; }
  /** the balance values have changed: towers, dumps and bridges keep the share of their health they had */
  retuned() { for (const { ob: o } of [...this.pieces, ...this.bridges]) if (o) { const most = (o.body === 'tower' ? TOWER : o.body === 'dump' ? DUMP : BRIDGE).hp; if (most !== o.max) { o.hp *= most / o.max; o.max = most; } } }
  /** client: take over the server's list. Returns the walls that changed */
  setBroken(key: string) {
    if (key === this.broken) return []; const out: Obstacle[] = [];
    for (const o of this.obs) { const b = !!(parseInt(key[o.i >> 2] ?? '0', 16) & (1 << (o.i & 3))); if (b !== o.broken) { o.broken = b; out.push(o); } }
    this.index(); return out;
  }
  /** a house keeps its roof, and protects those inside, while more than half its walls stand */
  roofUp(h: House) { return h.walls.filter(o => !o.broken).length > h.walls.length / 2; }
  houseAt(x: number, z: number) { for (const h of this.houses) if (x > h.x0 && x < h.x1 && z > h.z0 && z < h.z1) return h; return null; }

  // ---------- water and woods ----------
  /** metres to the nearest place a vehicle cannot go: deep water or trees. Men (`r` up to 1.15) go anywhere */
  private room(x: number, z: number, r: number) {
    const f = this.tanks; if (!f || r <= 1.15) return FAR;
    const n = this.map.w + 1, fx = clamp(x + this.hx, 0, this.map.w - 0.001), fz = clamp(z + this.hz, 0, this.map.h - 0.001), i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, k = i + j * n;
    return lerp(lerp(f[k], f[k + 1], u), lerp(f[k + n], f[k + n + 1], u), v);
  }
  /** does a straight line keep `gap` metres from water and trees (vehicles), or from the sides of bridges (men)? */
  private dry(ax: number, az: number, bx: number, bz: number, gap: number) {
    if (!this.ter.tanks) return true; if (gap <= 1.15) { const x0 = Math.min(ax, bx) - gap, x1 = Math.max(ax, bx) + gap, z0 = Math.min(az, bz) - gap, z1 = Math.max(az, bz) + gap; for (const r of this.rails) if (!(r[0] < x0 && r[2] < x0) && !(r[0] > x1 && r[2] > x1) && !(r[1] < z0 && r[3] < z0) && !(r[1] > z1 && r[3] > z1) && apart(ax, az, bx, bz, r) < gap) return false; return true; } const l = Math.hypot(bx - ax, bz - az);
    for (let s = 0; ;) { const k = l ? s / l : 0, free = this.room(lerp(ax, bx, k), lerp(az, bz, k), gap) - gap; if (free < 0) return false; if (s >= l) return true; s = Math.min(l, s + Math.max(0.4, free)); }
  }
  /** standing in water: men can wade any river, vehicles only a ford */
  wading(x: number, z: number) { return !!this.map.rivers && this.ground(x, z) < WATER - 0.05; }
  inWood(x: number, z: number) { return this.plants(x, z) === 2; }
  /** on a bridge that still stands */
  onBridge(x: number, z: number) { return !!this.map.bridges && this.deck(x, z) > -1; }
  private deck(x: number, z: number) { // the height of a bridge here, or -Infinity
    for (const { at: [a, b, , , half], len: l, ux, uz, ob } of this.bridges) {
      if (ob.broken || x < ob.x0 || x > ob.x1 || z < ob.z0 || z > ob.z1) continue;
      const t = (x - a) * ux + (z - b) * uz; if (t < 0 || t > l || Math.abs((x - a) * uz - (z - b) * ux) > half) continue;
      return 0.5 * smooth(Math.min(t, l - t) / 5);
    }
    return -Infinity;
  }

  // ---------- ground and sight ----------
  /** what feet, wheels and shells meet: the land, or a bridge over it */
  ground(x: number, z: number) { const y = this.land(x, z); return this.map.bridges ? Math.max(y, this.deck(x, z)) : y; }
  /** the tower whose platform is over this spot. Nobody can walk under one, so whoever is here is up there */
  towerAt(x: number, z: number) { for (const t of this.towers) if (Math.abs(x - t.x) <= DECK && Math.abs(z - t.z) <= DECK && !t.ob!.broken) return t; return null; }
  /** what a man's feet are on: the ground, or a tower's platform */
  stand(x: number, z: number) { const y = this.ground(x, z); return this.towers.length && this.towerAt(x, z) ? y + TOWER.height : y; }
  /** the ground or the water, whichever is higher */
  surface(x: number, z: number) { const y = this.ground(x, z); return this.map.rivers && y < WATER ? WATER : y; }
  land(x: number, z: number) { // the same two triangles per square as the mesh on screen
    if (!this.map.hills) return 0;
    const { nx, h } = this.ter, fx = clamp((x + this.hx) / CELL, 0, nx - 1.001), fz = clamp((z + this.hz) / CELL, 0, h.length / nx - 1.001), i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, k = i + j * nx;
    return u + v <= 1 ? h[k] + (h[k + 1] - h[k]) * u + (h[k + nx] - h[k]) * v : h[k + nx + 1] + (h[k + nx] - h[k + nx + 1]) * (1 - u) + (h[k + 1] - h[k + nx + 1]) * (1 - v);
  }
  /** which way the ground faces */
  normal(x: number, z: number): Vec3 { const a = this.ground(x - 1, z) - this.ground(x + 1, z), b = this.ground(x, z - 1) - this.ground(x, z + 1), l = Math.hypot(a, 2, b); return { x: a / l, y: 2 / l, z: b / l }; }
  /** Pace in a direction (a unit vector), next to open level ground: slower uphill, faster down, and by the kind of ground. Water is slow whatever lies under it, and slower the deeper it is */
  climb(x: number, z: number, dx: number, dz: number, vehicle: Body = false) {
    const y = this.ground(x, z), k = this.map.hills ? this.slope(this.ground(x + dx, z + dz) - y) : 1;
    return k * (this.map.rivers && y < WATER - 0.05 ? clamp(0.75 - 0.35 * (WATER - y), 0.4, 0.6) : this.footing(x, z, vehicle));
  }
  /** `rise`: metres up for each metre walked */
  private slope(rise: number) { return rise > 0 ? Math.max(SLOPE.least, 1 - SLOPE.up * rise) : Math.min(SLOPE.most, 1 - SLOPE.down * rise); }
  /** what is underfoot here, leaving water aside */
  floorAt(x: number, z: number) { const i = Math.floor(x + this.hx), j = Math.floor(z + this.hz), { w, h } = this.map; return i >= 0 && j >= 0 && i < w && j < h && !this.wreck(x, z) ? FLOOR[this.ter.floor[i + j * w]] : null; }
  /** where a bridge has come down: what is left of it is no road */
  private wreck(x: number, z: number) { return this.down.includes('1') && this.bridges.some(b => b.ob.broken && this.inSpan(b.ob, x, z)); }
  private footing(x: number, z: number, vehicle: Body) { const f = this.floorAt(x, z); return f === 'wire' ? wireFor(vehicle) : f ? GROUND[vehicle ? 'vehicle' : 'men'][f] : 1; }
  /** Can something `ha` above the ground see something `hb` above it? Infinity: hidden by a hill, a wall, a trunk or a rock. Otherwise the metres that tall grass and trees add to the distance. `trunks` false: a single trunk hides nobody */
  sight(ax: number, az: number, bx: number, bz: number, ha = 1.6, hb = 1.2, trunks = true) {
    this.sights++; const ya = this.stand(ax, az) + ha, yb = this.stand(bx, bz) + hb, d = Math.hypot(bx - ax, bz - az);
    if (this.along(ax, az, bx, bz, o => { if (o.low) return false; const t = segBox(ax, az, bx, bz, o, 0); return t >= 0 && lerp(ya, yb, t) < o.y + o.h; }) || this.posts.hides(ax, az, bx, bz, ya, yb, trunks)) return Infinity;
    const n = Math.ceil(d / CELL); let thick = 0;
    for (let k = 1; k < n; k++) { const u = k / n, x = lerp(ax, bx, u), z = lerp(az, bz, u), over = lerp(ya, yb, u) - this.ground(x, z); if (over < 0) return Infinity; if (over < TREE_H) { const p = this.plants(x, z); if (p === 2 || (p === 1 && over < GRASS_H)) thick++; } }
    return thick ? thick * d / n * GRASS : 0;
  }
  /** Does a low wall, a row of sandbags or a window sill cut the line between two heights above the ground? sight() leaves those out: only someone crouching, or a thing on the ground, has to ask */
  lowWall(ax: number, az: number, bx: number, bz: number, ha: number, hb: number) {
    const o = { x: ax, y: this.stand(ax, az) + ha, z: az }, d = { x: bx - ax, y: this.stand(bx, bz) + hb - o.y, z: bz - az };
    return this.along(ax, az, bx, bz, b => { if (!b.low) return false; const t = this.rayBlock(o, d, b.x0, b.x1, b.y - 1, b.y + b.h, b.z0, b.z1); return t >= 0 && t < 1; }) || !!this.posts.ray(o, d, 1, true);
  }
  los(ax: number, az: number, bx: number, bz: number, ha?: number, hb?: number, trunks?: boolean) { return this.sight(ax, az, bx, bz, ha, hb, trunks) < Infinity; }
  /** how far a man sees a standing man in one direction, before a hill, a wall or tall grass stops him (for drawing the fog). `up`: his eyes; below 1.6 he crouches, and low walls stop him too */
  reach(x: number, z: number, dx: number, dz: number, range: number, up = 1.6) {
    const eye = this.stand(x, z) + up; let wall = range, rise = -Infinity, grass = 0;
    this.along(x, z, x + dx * range, z + dz * range, o => { if (!o.low || up < 1.6) { const t = segBox(x, z, x + dx * range, z + dz * range, o, 0); if (t >= 0 && o.y + o.h > eye) wall = Math.min(wall, t * range); } return false; }); wall = Math.min(wall, range * this.posts.open(x, z, x + dx * range, z + dz * range, eye, up < 1.6));
    for (let s = CELL; s < wall; s += CELL) {
      const px = x + dx * s, pz = z + dz * s, g = this.ground(px, pz); if ((g + 1.2 - eye) / s < rise) return s - CELL; rise = Math.max(rise, (g - eye) / s);
      if (this.inGrass(px, pz)) grass += CELL * GRASS; if (s + grass > range) return s;
    }
    return wall;
  }
  /** can something walk straight there, keeping `gap` metres (at most 2) from every obstacle? Trunks and poles don't count for men: they step round those (see Posts.aside) */
  clearPath(ax: number, az: number, bx: number, bz: number, gap = 0.8) { return this.dry(ax, az, bx, bz, gap) && !this.along(ax, az, bx, bz, o => segBox(ax, az, bx, bz, o, gap) >= 0) && (!this.posts /* they are only being put up */ || this.posts.clear(ax, az, bx, bz, gap)); }
  inGrass(x: number, z: number) { return this.plants(x, z) > 0; }
  private plants(x: number, z: number) { const i = Math.floor(x + this.hx), j = Math.floor(z + this.hz), { w, h } = this.map; return i >= 0 && j >= 0 && i < w && j < h ? this.ter.grass[i + j * w] : 0; }
  terrainCover(x: number, z: number): 'house' | 'grass' | 'wood' | 'wall' | null {
    if (this.towers.length && this.towerAt(x, z)) return null; /* the sandbags are at its foot, 6 m below them */ const h = this.houseAt(x, z); if (h && this.roofUp(h)) return 'house'; const p = this.plants(x, z); if (p) return p === 2 ? 'wood' : 'grass';
    return this.buckets[this.bi(x) + this.bj(z) * this.bw].some(o => o.low && x > o.x0 - 1.6 && x < o.x1 + 1.6 && z > o.z0 - 1.6 && z < o.z1 + 1.6) || this.posts.at(x, z, 1.6, true) ? 'wall' : null;
  }
  inHQ(x: number, z: number, t: number) { const h = this.map.hq[t]; return (x - h.x) ** 2 + (z - h.z) ** 2 < h.r * h.r; }

  pushOut(e: Vec2, r: number) {
    for (const o of this.buckets[this.bi(e.x) + this.bj(e.z) * this.bw]) {
      if (e.x > o.x0 - r && e.x < o.x1 + r && e.z > o.z0 - r && e.z < o.z1 + r) {
        const l = e.x - (o.x0 - r), rr = o.x1 + r - e.x, u = e.z - (o.z0 - r), d = o.z1 + r - e.z, m = Math.min(l, rr, u, d);
        if (m === l) e.x -= l; else if (m === rr) e.x += rr; else if (m === u) e.z -= u; else e.z += d;
      }
    }
    this.posts.push(e, r);
    if (r <= 1.15) for (const [a, b, c, d] of this.rails) { // a bridge's side keeps you on it, or off it
      const ux = c - a, uz = d - b, l2 = ux * ux + uz * uz, t = ((e.x - a) * ux + (e.z - b) * uz) / l2; if (t < 0 || t > 1) continue; const l = Math.sqrt(l2), s = ((e.x - a) * uz - (e.z - b) * ux) / l; if (Math.abs(s) >= r) continue; const go = (s < 0 ? -r : r) - s; e.x += uz / l * go; e.z -= ux / l * go;
    }
    for (let k = 0; k < 2 && this.ter.tanks && r > 1.15; k++) { // back to the bank, or out from under the trees
      const s = r - this.room(e.x, e.z, r); if (s <= 0) break; const gx = this.room(e.x + 0.5, e.z, r) - this.room(e.x - 0.5, e.z, r), gz = this.room(e.x, e.z + 0.5, r) - this.room(e.x, e.z - 0.5, r), l = Math.hypot(gx, gz); if (l < 1e-6) break; e.x += gx / l * s; e.z += gz / l * s;
    }
    e.x = clamp(e.x, -this.hx + 1, this.hx - 1); e.z = clamp(e.z, -this.hz + 1, this.hz - 1);
  }

  /** distance along a 3D ray to an obstacle, or -1 */
  rayBox(o: Vec3, d: Vec3, b: Obstacle) {
    const y0 = b.y - 1, base = this.rayBlock(o, d, b.x0, b.x1, y0, b.y + b.h + (b.low ? 0 : 0.5), b.z0, b.z1); if (b.body !== 'tower') return base;
    let t = base; const top = b.y + TOWER.height, near = (k: number) => { if (k > 0 && (t <= 0 || k < t)) t = k; }; // and above its sandbags the platform and four legs, with open air between them
    near(this.rayBlock(o, d, b.x0, b.x1, top - 0.35, top, b.z0, b.z1)); for (const x of [b.x0, b.x1 - 0.35]) for (const z of [b.z0, b.z1 - 0.35]) near(this.rayBlock(o, d, x, x + 0.35, y0, top, z, z + 0.35)); return t;
  }
  private rayBlock(o: Vec3, d: Vec3, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) {
    let t0 = 0, t1 = 1e9;
    const test = (oa: number, da: number, lo: number, hi: number) => {
      if (Math.abs(da) < 1e-9) return oa >= lo && oa <= hi;
      const ta = (lo - oa) / da, tb = (hi - oa) / da;
      t0 = Math.max(t0, Math.min(ta, tb)); t1 = Math.min(t1, Math.max(ta, tb)); return t0 <= t1;
    };
    return test(o.x, d.x, x0, x1) && test(o.y, d.y, y0, y1) && test(o.z, d.z, z0, z1) ? t0 : -1;
  }
  /** how far a bullet flies before it meets a wall or the ground */
  rayWorld(o: Vec3, d: Vec3, max = 150) { return this.rayHit(o, d, max).t; }
  /** the same, and which obstacle or trunk or rock it met (neither: the ground, or nothing). A shot that comes down on a bridge, or hits it from the side, meets the bridge */
  rayHit(o: Vec3, d: Vec3, max = 150): { t: number; ob: Obstacle | null; post: Post | null } {
    let t = max, ob: Obstacle | null = null;
    this.along(o.x, o.z, o.x + d.x * max, o.z + d.z * max, b => { const k = this.rayBox(o, d, b); if (k > 0 && k < t) { t = k; ob = b; } return false; });
    const p = this.posts.ray(o, d, t); if (p) t = p.t; const g = this.rayGround(o, d, t); if (g >= t) return p ? { t, ob: null, post: p.post } : { t, ob, post: null }; if (!this.bridges.length) return { t: g, ob: null, post: null };
    const x = o.x + d.x * (g + 0.02), z = o.z + d.z * (g + 0.02); return { t: g, ob: this.bridges.find(b => !b.ob.broken && this.inSpan(b.ob, x, z))?.ob ?? null, post: null };
  }
  rayGround(o: Vec3, d: Vec3, max: number) {
    if (!this.map.hills) return d.y < 0 ? Math.min(max, -o.y / d.y) : max;
    const under = (t: number) => o.y + d.y * t < this.surface(o.x + d.x * t, o.z + d.z * t), step = 1.5;
    for (let a = 0; a < max; a += step) {
      let lo = a, hi = Math.min(max, a + step); if (!under(hi)) { if (d.y >= 0 && o.y + d.y * hi > 40) return max; continue; }
      for (let k = 0; k < 8; k++) { const m = (lo + hi) / 2; if (under(m)) hi = m; else lo = m; } return hi;
    }
    return max;
  }

  // ---------- path finding ----------
  private cellOf(x: number, z: number) { return clamp(Math.floor((x + this.hx) / CELL), 0, this.gw - 1) + clamp(Math.floor((z + this.hz) / CELL), 0, this.gh - 1) * this.gw; }
  private cellPt(c: number): Vec2 { return { x: -this.hx + ((c % this.gw) + 0.5) * CELL, z: -this.hz + (Math.floor(c / this.gw) + 0.5) * CELL }; }
  /** which cells are too close to water, trees, rocks and the like, or the side of a bridge */
  private terrain(gap: number) {
    let b = this.bare.get(gap); if (b) return b; b = new Uint8Array(this.gw * this.gh); this.bare.set(gap, b); const { gw, gh, hx, hz } = this;
    for (const p of this.posts.walls[+(gap > 1.15)]) { const R = p.r + gap; for (let j = Math.max(0, Math.floor((p.z - R + hz) / CELL)); j < gh && (j + 0.5) * CELL - hz < p.z + R; j++) for (let i = Math.max(0, Math.floor((p.x - R + hx) / CELL)); i < gw && (i + 0.5) * CELL - hx < p.x + R; i++) { const x = (i + 0.5) * CELL - hx - p.x, z = (j + 0.5) * CELL - hz - p.z; if (x * x + z * z < R * R) b[i + j * gw] = 1; } }
    if (gap <= 1.15) { for (const r of this.rails) for (let j = 0, c = 0; j < gh; j++) for (let i = 0; i < gw; i++, c++) { const x = (i + 0.5) * CELL - hx, z = (j + 0.5) * CELL - hz; if (x > Math.min(r[0], r[2]) - 2 && x < Math.max(r[0], r[2]) + 2 && toLine(x, z, r[0], r[1], r[2], r[3]) < 1.01) b[c] = 1; } }
    else if (this.ter.tanks) {
      const free = new Float32Array(gw * gh); for (let j = 0, c = 0; j < gh; j++) for (let i = 0; i < gw; i++, c++) if ((free[c] = this.room((i + 0.5) * CELL - hx, (j + 0.5) * CELL - hz, gap)) < gap) b[c] = 1;
      // two free cells can still have a tight spot between them, beside the end of a small bridge say: the tighter of the two is closed
      for (let j = 0, c = 0; j < gh; j++) for (let i = 0; i < gw; i++, c++) if (free[c] >= gap && free[c] < gap + 1.5) for (let q = 0; q < 8; q++) { const x = i + STEP_I[q], z = j + STEP_J[q], o = x + z * gw; if (x < 0 || z < 0 || x >= gw || z >= gh || free[o] < free[c]) continue; if ([0.25, 0.5, 0.75].some(u => this.room((lerp(i, x, u) + 0.5) * CELL - hx, (lerp(j, z, u) + 0.5) * CELL - hz, gap) < gap - 0.1)) { b[c] = 1; break; } }
    }
    return b;
  }
  /** which cells are too close to an obstacle, worked out once for each body size and again when a wall falls */
  private grid(gap: number): Grid {
    const old = this.grids.get(gap); if (old) return old; const b = this.terrain(gap).slice(), { gw, gh, hx, hz } = this;
    for (const o of this.obs) if (!o.broken && o.body !== 'bridge') for (let j = Math.max(0, Math.floor((o.z0 - gap + hz) / CELL)); j < gh && (j + 0.5) * CELL - hz < o.z1 + gap; j++) for (let i = Math.max(0, Math.floor((o.x0 - gap + hx) / CELL)); i < gw && (i + 0.5) * CELL - hx < o.x1 + gap; i++) if ((i + 0.5) * CELL - hx > o.x0 - gap && (j + 0.5) * CELL - hz > o.z0 - gap) b[i + j * gw] = 1;
    if (gap > 1) for (const H of this.houses) if (this.roofUp(H)) for (let j = Math.floor((H.z0 + hz) / CELL); j * CELL - hz < H.z1; j++) for (let i = Math.floor((H.x0 + hx) / CELL); i * CELL - hx < H.x1; i++) b[i + j * gw] = 1; // no parking in the parlour
    const made = { blk: b, area: this.areas(b) }; this.grids.set(gap, made); return made;
  }
  /** Numbers the parts of a grid that are cut off from each other, from 1 on; 0 is a blocked cell. Steps along the sides are enough: search() goes from corner to corner only where both cells beside the corner are free */
  private areas(blk: Uint8Array) {
    const { gw, from: todo } = this, n = blk.length, area = new Int32Array(n); let id = 0;
    for (let c0 = 0; c0 < n; c0++) {
      if (blk[c0] || area[c0]) continue; area[c0] = ++id; todo[0] = c0; let k = 1;
      while (k) {
        const c = todo[--k], i = c % gw;
        if (i > 0 && !blk[c - 1] && !area[c - 1]) { area[c - 1] = id; todo[k++] = c - 1; } if (i < gw - 1 && !blk[c + 1] && !area[c + 1]) { area[c + 1] = id; todo[k++] = c + 1; }
        if (c >= gw && !blk[c - gw] && !area[c - gw]) { area[c - gw] = id; todo[k++] = c - gw; } if (c < n - gw && !blk[c + gw] && !area[c + gw]) { area[c + gw] = id; todo[k++] = c + gw; }
      }
    }
    return area;
  }
  /** the height of the ground in the middle of each cell, and the steepest way from one to the next */
  private tall: Float32Array | null = null; private steep = 0;
  private heights() {
    if (this.tall) return this.tall; const { gw } = this, H = this.tall = new Float32Array(gw * this.gh); this.steep = 0; if (!this.map.hills) return H;
    for (let c = 0; c < H.length; c++) { const p = this.cellPt(c); H[c] = this.ground(p.x, p.z); if (c % gw) this.steep = Math.max(this.steep, Math.abs(H[c] - H[c - 1]) / CELL); if (c >= gw) this.steep = Math.max(this.steep, Math.abs(H[c] - H[c - gw]) / CELL); }
    this.steep *= 1.5; /* corner to corner it is at most 1.42 times as steep */ return H;
  }
  /** What each cell costs men or vehicles. Worked out again as soon as the host has changed one of the numbers behind it. Slopes are not in it, as they depend on the direction */
  private ways: (Going | null)[] = [null, null, null];
  private going(vehicle: Body): Going {
    const { road, grass, sand } = GROUND[vehicle ? 'vehicle' : 'men'], wire = wireFor(vehicle), at = vehicle === 'tracks' ? 2 : +vehicle, old = this.ways[at]; if (old && old.road === road && old.grass === grass && old.sand === sand && old.wire === wire) return old;
    const { gw, gh } = this, n = gw * gh, cost = new Float32Array(n), far = new Float32Array(n).fill(Infinity); let low = 1; const { floor } = this.ter, w = this.map.w, each = [1, 1 / grass, 1 / sand, 1 / road, 1 / wire], H = this.heights(), wet = !!this.map.rivers;
    for (let c = 0; c < n; c++) {
      if (wet && H[c] < WATER - 0.05) { cost[c] = 1 + WET; continue; } // as in wading()
      if (this.down.includes('1')) { const p = this.cellPt(c); if (this.wreck(p.x, p.z)) { cost[c] = 1; continue; } }
      const i = c % gw, a = i * CELL + (c - i) / gw * CELL * w; cost[c] = (each[floor[a]] + each[floor[a + 1]] + each[floor[a + w]] + each[floor[a + w + 1]]) / 4; if (cost[c] < 1) { far[c] = 0; low = Math.min(low, cost[c]); }
    }
    const near = (c: number, i: number, j: number, di: number, dj: number, l: number) => { if (i + di >= 0 && i + di < gw && j + dj >= 0 && j + dj < gh) far[c] = Math.min(far[c], far[c + di + dj * gw] + l); };
    for (let c = 0; c < n; c++) { const i = c % gw, j = (c - i) / gw; near(c, i, j, -1, 0, 2); near(c, i, j, -1, -1, 2.82); near(c, i, j, 0, -1, 2); near(c, i, j, 1, -1, 2.82); }
    for (let c = n - 1; c >= 0; c--) { const i = c % gw, j = (c - i) / gw; near(c, i, j, 1, 0, 2); near(c, i, j, 1, 1, 2.82); near(c, i, j, 0, 1, 2); near(c, i, j, -1, 1, 2.82); }
    for (let c = 0; c < n; c++) far[c] = Math.max(0, far[c] - 1.42); // half of the last step is on the cheaper cell already
    return this.ways[at] = { road, grass, sand, wire, cost, low, far };
  }
  /** what a straight walk costs, in metres of open level ground. Gives up, with Infinity, once it is more than `most` */
  private toll(ax: number, az: number, bx: number, bz: number, cost: Float32Array, most = Infinity) {
    const l = Math.hypot(bx - ax, bz - az), n = Math.ceil(l / CELL), hills = !!this.map.hills, d = l / n; let sum = 0, y = hills ? this.ground(ax, az) : 0;
    for (let k = 0; k < n; k++) {
      const u = (k + 0.5) / n; const w = cost[this.cellOf(lerp(ax, bx, u), lerp(az, bz, u))]; let m = d * w;
      if (hills) { const v = (k + 1) / n, y1 = this.ground(lerp(ax, bx, v), lerp(az, bz, v)); if (w <= WET) m /= this.slope((y1 - y) / d); y = y1; } sum += m; if (sum > most) return Infinity;
    }
    return sum;
  }
  /** the nearest free cell, if possible one that can be reached from the point without crossing a wall */
  private freeNear(x: number, z: number, blk: Uint8Array, r: number) {
    const c = this.cellOf(x, z), ci = c % this.gw, cj = Math.floor(c / this.gw); let any = -1, best = -1, ad = Infinity, bd = Infinity;
    for (let ring = 0; ring < 14; ring++) {
      for (let j = cj - ring; j <= cj + ring; j++) for (let i = ci - ring; i <= ci + ring; i++) {
        if (Math.max(Math.abs(i - ci), Math.abs(j - cj)) !== ring || i < 0 || j < 0 || i >= this.gw || j >= this.gh || blk[i + j * this.gw]) continue;
        const k = i + j * this.gw, p = this.cellPt(k), d = Math.hypot(p.x - x, p.z - z); if (d < ad) { ad = d; any = k; } if (d < bd && this.clearPath(x, z, p.x, p.z, r - 0.06)) { bd = d; best = k; }
      }
      if (best >= 0 || (any >= 0 && ring > 4)) break;
    }
    return best >= 0 ? best : any >= 0 ? any : c;
  }
  /** the cell of this area that is nearest to a point, and of equally near ones the nearest to the start */
  private nearestIn(id: number, area: Int32Array, x: number, z: number, sx: number, sz: number) {
    const { gw, gh } = this, c = this.cellOf(x, z), ci = c % gw, cj = (c - ci) / gw; let best = -1, bd = Infinity, bs = Infinity;
    for (let ring = 0; ring < Math.max(gw, gh) && (ring - 0.5) * CELL <= bd; ring++) for (let j = Math.max(0, cj - ring); j <= Math.min(gh - 1, cj + ring); j++) {
      for (let i = ci - ring, step = Math.abs(j - cj) === ring ? 1 : 2 * ring; i <= ci + ring; i += step) {
        if (i < 0 || i >= gw || area[i + j * gw] !== id) continue; const p = this.cellPt(i + j * gw), d = Math.hypot(p.x - x, p.z - z); if (d > bd + 0.001) continue;
        const ds = Math.hypot(p.x - sx, p.z - sz); if (d < bd - 0.001 || ds < bs) { bd = d; bs = ds; best = i + j * gw; }
      }
    }
    return best;
  }

  /** The quickest way, by A* on a 2 m grid and then pulled straight, for a body of radius r: 1 m or more is a vehicle, which has its own pace on each kind of ground; `tracks`: it hardly minds barbed wire. Ends as close as it can get if the target is inside something. */
  findPath(sx: number, sz: number, tx: number, tz: number, r = 0.35, tracks = false): Vec2[] {
    const P = this.probe, t0 = P ? P.now() : 0, path = this.search(sx, sz, tx, tz, r, tracks); P?.add('path finding', P.now() - t0); return path;
  }
  private search(sx: number, sz: number, tx: number, tz: number, r: number, tracks: boolean): Vec2[] {
    const line = r < 1 ? 0.8 : r + 0.05, { blk, area } = this.grid(r < 1 ? 0.9 : r + 0.1), { cost: W, low, far } = this.going(tracks ? 'tracks' : r >= 1), H = this.heights();
    const { gw, gh, g: gS, h: hS, from, stamp, shut } = this, straight = this.clearPath(sx, sz, tx, tz, line) ? this.toll(sx, sz, tx, tz, W) : Infinity;
    // The least that `d` metres can cost, from height `y0` to `y1`, of which at least `off` are not on a road (unless none are). Going down never saves more than going up the same way costs, so the hills between don't matter
    const { up, down, least, most } = SLOPE, k = Math.min(up, down, this.steep ? (1 / least - 1) / this.steep : 0), dear = (1 - low) / most, bound = (d: number, y0: number, y1: number, off: number) => low * Math.max(0, d + k * (y1 - y0)) + dear * Math.min(d, off);
    if (straight < Infinity) { const a = this.cellOf(sx, sz), b = this.cellOf(tx, tz); if (straight <= bound(Math.hypot(tx - sx, tz - sz), H[a], H[b], far[a] + far[b]) + 1) return [{ x: tx, z: tz }]; }
    // there may be a quicker way round, by a road say. It need not look further than the straight way costs; the grid's zigzags make a route look up to 8% longer than it is
    const s = this.freeNear(sx, sz, blk, r), N = ++this.stampN, limit = straight * 1.08; let t = this.freeNear(tx, tz, blk, r);
    if (area[s] && area[s] !== area[t]) { // no way there: rather than look everywhere, go as close as possible. If there is no free cell round the start either, the search ends at once anyway
      if (straight < Infinity) return [{ x: tx, z: tz }]; t = this.nearestIn(area[s], area, tx, tz, sx, sz);
    }
    const hf: number[] = [], hc: number[] = []; // a heap: the best guess at each route's whole cost, and the cell it has got to
    const push = (f: number, c: number) => { let i = hf.length; hf.push(f); hc.push(c); while (i) { const p = (i - 1) >> 1; if (hf[p] <= f) break; hf[i] = hf[p]; hc[i] = hc[p]; i = p; } hf[i] = f; hc[i] = c; };
    const drop = () => { // takes the best one off
      const f = hf.pop()!, c = hc.pop()!, n = hf.length; if (!n) return; let i = 0;
      for (;;) { let m = 2 * i + 1; if (m >= n) break; if (m + 1 < n && hf[m + 1] < hf[m]) m++; if (hf[m] >= f) break; hf[i] = hf[m]; hc[i] = hc[m]; i = m; } hf[i] = f; hc[i] = c;
    };
    const ti = t % gw, tj = Math.floor(t / gw), yt = H[t], ft = far[t], apart = (i: number, j: number) => { const a = Math.abs(i - ti), b = Math.abs(j - tj); return a > b ? 2 * a + 0.82 * b : 2 * b + 0.82 * a; };
    gS[s] = hS[s] = 0; from[s] = -1; stamp[s] = N; push(0, s);
    let found = false, near = s, nearest = Infinity; // if there is no way there, go as close as possible
    while (hf.length) {
      const c = hc[0]; drop(); if (shut[c] === N) continue; shut[c] = N; // already been here, by a shorter way
      if (c === t) { found = true; break; }
      const ci = c % gw, cj = (c - ci) / gw, gc = gS[c], wc = W[c], yc = H[c], gap = apart(ci, cj); if (gap < nearest) { nearest = gap; near = c; }
      for (let q = 0; q < 8; q++) { // straight on first, then the corners
        const di = STEP_I[q], dj = STEP_J[q], i = ci + di, j = cj + dj; if (i < 0 || j < 0 || i >= gw || j >= gh) continue;
        const nc = i + j * gw; if (blk[nc] || shut[nc] === N || (q > 3 && (blk[c + di] || blk[c + dj * gw]))) continue;
        const seen = stamp[nc] === N, wn = W[nc], d = q > 3 ? 2.83 : 2, flat = d * (wc + wn) / 2; if (seen && gc + flat / most >= gS[nc]) continue; // cannot be shorter, not even downhill
        const rise = (H[nc] - yc) / d, g = gc + (wc > WET || wn > WET ? flat : flat / (rise > 0 ? Math.max(least, 1 - up * rise) : Math.min(most, 1 - down * rise)));
        if (seen && g >= gS[nc] - 0.001) continue; // the margin matters: gS is rounded, and without it equal routes are queued over and over
        if (!seen) hS[nc] = bound(apart(i, j), H[nc], yt, far[nc] + ft) * HASTE; const f = g + hS[nc]; if (g + hS[nc] / HASTE > limit) continue; stamp[nc] = N; gS[nc] = g; from[nc] = c; push(f, nc);
      }
    }
    if (!found && straight < Infinity) return [{ x: tx, z: tz }];
    const end = found ? t : near, ep = this.cellPt(end), cells: number[] = []; for (let c = end; c !== -1; c = from[c]) cells.push(c); cells.reverse();
    const pts = cells.map(c => this.cellPt(c)), cost = cells.map(c => gS[c]); if (this.clearPath(ep.x, ep.z, tx, tz, line)) { pts.push({ x: tx, z: tz }); cost.push(gS[end] + this.toll(ep.x, ep.z, tx, tz, W)); }
    const out: Vec2[] = [], n = pts.length; let cur: Vec2 = { x: sx, z: sz }, i = 0, spent = -Math.hypot(pts[0].x - sx, pts[0].z - sz), whole = 0;
    // cut corners wherever the way is clear, but never where the route itself is quicker (it follows a road, or goes round water or a hill)
    const leg = (a: Vec2, b: Vec2, most: number) => (this.clearPath(a.x, a.z, b.x, b.z, line) ? this.toll(a.x, a.z, b.x, b.z, W, most) : Infinity), short = (j: number) => {
      const p = pts[j], way = cost[j] - spent, one = leg(cur, p, way + 0.5); if (one === Infinity) return false; if (one < way * 0.92) return true;
      let m = -1, off = 2, l = Math.hypot(p.x - cur.x, p.z - cur.z); for (let q = i; q < j; q++) { const d = Math.abs((pts[q].x - cur.x) * (p.z - cur.z) - (pts[q].z - cur.z) * (p.x - cur.x)) / l; if (d > off) { off = d; m = q; } }
      return m < 0 || leg(cur, pts[m], one) + leg(pts[m], p, one) >= one; // the grid's zigzags hide up to 8% of what a route saves: see if a single corner, where it bends out furthest, does better
    };
    while (i < n) { // the furthest point it can go straight to: halve the way until one will do, then close in on the last that does
      let no = n, j = n - 1; while (j > i && !short(j)) { no = j; j = (i + j) >> 1; } while (no - j > 1) { const m = (j + no) >> 1; if (short(m)) j = m; else no = m; }
      if (straight < Infinity) whole += this.toll(cur.x, cur.z, pts[j].x, pts[j].z, W); out.push(pts[j]); cur = pts[j]; spent = cost[j]; i = j + 1;
    }
    return whole > straight * 0.98 - 0.5 ? [{ x: tx, z: tz }] : out; // not worth a detour
  }
}
