// Solid things that are round: tree trunks, rocks, poles, crates and burnt-out wrecks. Walls and houses are boxes (Obstacle in
// world.ts), break, and are few; these never change, and there can be thousands, so they lie in a grid of their own.
import { clamp, mulberry } from './defs.ts';
import type { MapDef } from './map.ts';
import { TRUNK, treesOf } from './trees.ts';
import type { Vec2, Vec3, World } from './world.ts';

export type PostKind = 'tree' | 'rock' | 'pole' | 'leg' | 'flag' | 'crate' | 'barrel' | 'wreck';
/** y: the ground at its middle. low: men see and shoot over it, and it is cover, like a low wall */
export interface Post { kind: PostKind; x: number; z: number; r: number; h: number; y: number; low: boolean; /** size of a tree */ k: number }
/** Routes go round these. They only ignore what stands alone and is thin enough to step round on the way: see aside() */
const ROUND: Record<PostKind, [men: boolean, vehicles: boolean]> = { tree: [false, false] /* vehicles never get into a wood */, rock: [true, true], pole: [false, true], leg: [false, true], flag: [false, false], crate: [true, true], barrel: [true, true], wreck: [true, true] };
/** below this a man looks over it */
const OVER = 1.3;
/** a rock is this wide up to its shoulder, and narrower above */
export const ROCK = { shoulder: 0.62, top: 0.68 };
/** what burns or has burnt out on the ground: a heap this wide and high */
export const WRECK = { r: 1.1, h: 0.75 };
/** half the width between a scenery tower's legs, and how high they are */
export const LEGS = { out: 1.3, h: 6.4 };
/** squares of the grid; and how near its quick test looks */
const SIZE = 5, CLOSE = 2.8;
/** nothing narrower hides a man, though it stops him */
const THIN = 0.19;
/** as in World: a body up to this radius is on foot */
const MAN = 1.15;

/** distance along a ray to an upright cylinder standing at height `base` (a man, a vehicle, a flagpole), or -1 */
export function rayPost(o: Vec3, d: Vec3, x: number, z: number, r: number, h: number, base = 0) {
  const fx = o.x - x, fz = o.z - z, A = d.x * d.x + d.z * d.z, B = 2 * (fx * d.x + fz * d.z), disc = B * B - 4 * A * (fx * fx + fz * fz - r * r); if (disc < 0 || A < 1e-9) return -1;
  const t = (-B - Math.sqrt(disc)) / (2 * A), y = o.y + d.y * t - base;
  if (y > h && d.y < 0) { const top = (base + h - o.y) / d.y; return top >= 0 && top <= (-B + Math.sqrt(disc)) / (2 * A) ? top : -1; } // comes down on it from above
  return t < 0 || y < 0 || y > h ? -1 : t;
}
/** where a line on the map enters a circle (0 to 1), or -1. Whoever stands inside it is not held up by it */
function enters(ax: number, az: number, bx: number, bz: number, x: number, z: number, r: number) {
  const dx = bx - ax, dz = bz - az, fx = ax - x, fz = az - z, A = dx * dx + dz * dz, B = fx * dx + fz * dz, C = fx * fx + fz * fz - r * r; if (B >= 0 || C <= 0) return -1;
  const disc = B * B - A * C; if (disc < 0) return -1; const t = (-B - Math.sqrt(disc)) / A; return t <= 1 ? t : -1;
}

/** everything round and solid on a map, apart from the trees */
function things(map: MapDef, W: World) {
  const out: Post[] = [], put = (kind: PostKind, x: number, z: number, r: number, h: number, k = 1) => out.push({ kind, x, z, r, h, y: W.ground(x, z), low: h < OVER, k });
  const free = (x: number, z: number, gap: number) => Math.abs(x) < W.hx - 2 && Math.abs(z) < W.hz - 2 && W.clearPath(x, z, x, z, gap);
  const toRoad = (x: number, z: number) => { let m = Infinity; for (const line of map.roads) for (let i = 1; i < line.length; i++) { const [a, b] = line[i - 1], ux = line[i][0] - a, uz = line[i][1] - b, t = clamp(((x - a) * ux + (z - b) * uz) / (ux * ux + uz * uz || 1), 0, 1), px = x - a - ux * t, pz = z - b - uz * t; m = Math.min(m, Math.sqrt(px * px + pz * pz)); } return m; };
  for (const [x, z, r, h] of map.rocks ?? []) put('rock', x, z, r, h);
  for (const [x, z] of map.fires) put('wreck', x, z, WRECK.r, WRECK.h);
  for (const [x, z] of map.towers) for (const a of [-LEGS.out, LEGS.out]) for (const b of [-LEGS.out, LEGS.out]) put('leg', x + a, z + b, 0.18, LEGS.h);
  for (const p of map.points) put('flag', p.x, p.z, 0.1, p.vp ? 8 : 6); for (const h of map.hq) put('flag', h.x, h.z + 10, 0.1, 10);
  if (map.poles) for (let x = 6.5; x <= W.hx - 26; x += 13) for (const s of [-1, 1]) { const z = -3.4 * s; if (free(x * s, z, 0.5) && toRoad(x * s, z) > 3.1 && !map.hq.some(h => (h.x - x * s) * (h.x - x * s) + (h.z - z) * (h.z - z) < 36)) put('pole', x * s, z, 0.13, 7); } // telephone poles along the middle: the same for both sides, once turned round
  for (const [cx, cz, w, d, h] of map.buildings) if (h >= 2.5 && h <= 9) { // crates and barrels against the walls. Every building gets the same ones, turned round in the east
    const R = mulberry(77), s = cx < 0 || (cx === 0 && cz < 0) ? 1 : -1;
    for (let k = 0; k < 3; k++) {
      const side = R() < 0.5 ? -1 : 1, ends = R() < 0.5, u = R() - 0.5, box = R() < 0.55, two = R() < 0.4, x = cx + s * (ends ? side * (w / 2 + 0.7) : u * w), z = cz + s * (ends ? u * d : side * (d / 2 + 0.7)); if (toRoad(x, z) < 2.8) continue;
      if (box) { if (free(x, z, 0.2)) put('crate', x, z, 0.5, two ? 1.6 : 0.8); } else for (const b of [0, 0.65]) if (free(x + s * b, z, 0.2)) put('barrel', x + s * b, z, 0.32, 0.9);
    }
  }
  return out;
}

/** some of the posts, by squares of the map. A line asks which squares it crosses and looks only there */
class Grid {
  readonly from: Int32Array; readonly list: Post[]; /** the squares found by the last question: those with something in them */ readonly at: Int32Array; private nx: number; private nz: number; private hx: number; private hz: number; /** squares with something in them or within CLOSE metres */ private busy: Uint8Array;
  constructor(map: MapDef, posts: Post[]) {
    this.hx = map.w / 2; this.hz = map.h / 2; this.nx = Math.ceil(map.w / SIZE); this.nz = Math.ceil(map.h / SIZE); const n = this.nx * this.nz, from = this.from = new Int32Array(n + 1), at: number[] = []; this.at = new Int32Array(n); this.busy = new Uint8Array(n);
    const each = (more: number, f: (c: number, i: number) => void) => posts.forEach((p, i) => { const R = p.r + more; for (let b = this.j(p.z - R); b <= this.j(p.z + R); b++) for (let a = this.i(p.x - R); a <= this.i(p.x + R); a++) f(a + b * this.nx, i); });
    each(0, c => from[c + 1]++); for (let c = 0; c < n; c++) from[c + 1] += from[c]; const next = from.slice(); each(0, (c, i) => { at[next[c]++] = i; }); this.list = Array.from({ length: from[n] }, (_, k) => posts[at[k]]); each(CLOSE, c => { this.busy[c] = 1; });
  }
  private i(x: number) { return clamp(Math.floor((x + this.hx) / SIZE), 0, this.nx - 1); }
  private j(z: number) { return clamp(Math.floor((z + this.hz) / SIZE), 0, this.nz - 1); }
  /** could anything be within CLOSE metres of here? */
  near(x: number, z: number) { return this.busy[this.i(x) + this.j(z) * this.nx] === 1; }
  /** puts the squares within `gap` metres of a line into `at` and returns how many. A post may be in several of them */
  cells(ax: number, az: number, bx: number, bz: number, gap: number) {
    if (ax > bx) { let t = ax; ax = bx; bx = t; t = az; az = bz; bz = t; } const { from, at, nx } = this, i1 = this.i(bx + gap), m = bx - ax > 1e-9 ? (bz - az) / (bx - ax) : 0; let n = 0;
    for (let i = this.i(ax - gap); i <= i1; i++) {
      const x0 = i * SIZE - this.hx, za = m && x0 - gap > ax ? az + (x0 - gap - ax) * m : az, zb = m && x0 + SIZE + gap < bx ? az + (x0 + SIZE + gap - ax) * m : bz, c1 = i + this.j(Math.max(za, zb) + gap) * nx;
      for (let c = i + this.j(Math.min(za, zb) - gap) * nx; c <= c1; c += nx) if (from[c] !== from[c + 1]) at[n++] = c;
    }
    return n;
  }
}

export class Posts {
  readonly all: Post[]; /** what routes of men, and of vehicles, go round */ readonly walls: [Post[], Post[]]; private solid: Grid; private stops: [Grid, Grid]; private loose: [Grid, Grid]; private tall: Grid;
  /** `W` needs its walls and houses already, which trees keep clear of */
  constructor(map: MapDef, W: World) {
    const all = this.all = things(map, W), few = [...all];
    for (const [x, z, k] of treesOf(map, (x, z) => W.inWood(x, z), (x, z, r) => few.every(p => (p.x - x) * (p.x - x) + (p.z - z) * (p.z - z) > (p.r + r) * (p.r + r)) && W.clearPath(x, z, x, z, r))) all.push({ kind: 'tree', x, z, r: TRUNK.r * k, h: TRUNK.h * k, y: W.ground(x, z), low: false, k });
    const grid = (f: (p: Post) => boolean) => new Grid(map, all.filter(f)); this.walls = [all.filter(p => ROUND[p.kind][0]), all.filter(p => ROUND[p.kind][1])];
    this.solid = grid(() => true); this.stops = [new Grid(map, this.walls[0]), new Grid(map, this.walls[1])]; this.loose = [grid(p => !ROUND[p.kind][0]), grid(p => !ROUND[p.kind][1] && p.kind !== 'tree')]; this.tall = grid(p => !p.low && p.r > THIN);
  }
  /** does a straight walk keep `gap` metres from everything that routes go round? */
  clear(ax: number, az: number, bx: number, bz: number, gap: number) {
    const G = this.stops[+(gap > MAN)], n = G.cells(ax, az, bx, bz, gap); if (!n) return true; const { from, at, list } = G, dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
    for (let i = 0; i < n; i++) for (let k = from[at[i]]; k < from[at[i] + 1]; k++) { const p = list[k], t = clamp(((p.x - ax) * dx + (p.z - az) * dz) / l2, 0, 1), x = ax + dx * t - p.x, z = az + dz * t - p.z, r = p.r + gap; if (x * x + z * z < r * r) return false; }
    return true;
  }
  /** is the line from height `ya` to height `yb` cut by a trunk (unless `trunks` is false) or a tall rock? */
  hides(ax: number, az: number, bx: number, bz: number, ya: number, yb: number, trunks: boolean) {
    const G = this.tall, n = G.cells(ax, az, bx, bz, 0); if (!n) return false; const { from, at, list } = G;
    for (let i = 0; i < n; i++) for (let k = from[at[i]]; k < from[at[i] + 1]; k++) {
      const p = list[k]; if (!trunks && p.kind === 'tree') continue; const t = enters(ax, az, bx, bz, p.x, p.z, p.r); if (t < 0) continue; const y = ya + (yb - ya) * t - p.y; if (y >= p.h) continue; if (p.kind !== 'rock' || y < p.h * ROCK.shoulder) return true;
      const u = enters(ax, az, bx, bz, p.x, p.z, p.r * ROCK.top); if (u >= 0 && ya + (yb - ya) * u - p.y < p.h) return true;
    }
    return false;
  }
  /** how far somebody whose eyes are at height `eye` sees along a line, as a share of it: for drawing the fog. `down`: low things stop him too */
  open(ax: number, az: number, bx: number, bz: number, eye: number, down: boolean) {
    const G = down ? this.solid : this.tall, n = G.cells(ax, az, bx, bz, 0), { from, at, list } = G; let far = 1;
    for (let i = 0; i < n; i++) for (let k = from[at[i]]; k < from[at[i] + 1]; k++) { const p = list[k]; if (p.r > THIN && p.y + p.h > eye) { const t = enters(ax, az, bx, bz, p.x, p.z, p.r); if (t >= 0 && t < far) far = t; } } return far;
  }
  /** the first thing a ray meets within `max`, or null. low: only what men look over */
  ray(o: Vec3, d: Vec3, max: number, low = false): { t: number; post: Post } | null {
    const G = this.solid, n = G.cells(o.x, o.z, o.x + d.x * max, o.z + d.z * max, 0), { from, at, list } = G; let t = max, post: Post | null = null;
    for (let i = 0; i < n; i++) for (let k = from[at[i]]; k < from[at[i] + 1]; k++) { const p = list[k]; if (low && !p.low) continue; const q = this.meet(o, d, p); if (q >= 0 && q < t) { t = q; post = p; } } return post && { t, post };
  }
  private meet(o: Vec3, d: Vec3, p: Post) { // each reaches a little into the ground, for those on a slope
    const base = p.y - 1.5; if (p.kind !== 'rock') return rayPost(o, d, p.x, p.z, p.r, p.h + 1.5, base);
    const a = rayPost(o, d, p.x, p.z, p.r, p.h * ROCK.shoulder + 1.5, base), b = rayPost(o, d, p.x, p.z, p.r * ROCK.top, p.h + 1.5, base); return a < 0 ? b : b < 0 ? a : Math.min(a, b);
  }
  /** moves a body of radius `r` (at most CLOSE) out of everything it is in */
  push(e: Vec2, r: number) {
    const G = this.solid; if (!G.near(e.x, e.z)) return; const n = G.cells(e.x, e.z, e.x, e.z, r), { from, at, list } = G;
    for (let i = 0; i < n; i++) for (let k = from[at[i]]; k < from[at[i] + 1]; k++) {
      const p = list[k], x = e.x - p.x, z = e.z - p.z, R = p.r + r, d2 = x * x + z * z; if (d2 >= R * R) continue;
      const d = Math.sqrt(d2); if (d < 1e-6) { e.x = p.x + R; continue; } e.x = p.x + x / d * R; e.z = p.z + z / d * R;
    }
  }
  /** what a circle this wide touches, or null */
  at(x: number, z: number, r: number, low = false): Post | null {
    const G = this.solid, n = G.cells(x, z, x, z, r), { from, at, list } = G; for (let i = 0; i < n; i++) for (let k = from[at[i]]; k < from[at[i] + 1]; k++) { const p = list[k]; if ((!low || p.low) && (p.x - x) * (p.x - x) + (p.z - z) * (p.z - z) < (p.r + r) * (p.r + r)) return p; } return null;
  }
  /** The computer's men and vehicles on their way in direction (ux, uz), a unit vector: turns it past a trunk or a pole that is in the way, since routes don't go round those. `far`: how far he is going. Trunks stand far enough apart for this to do */
  aside(x: number, z: number, ux: number, uz: number, r: number, far: number): Vec2 {
    const G = this.loose[+(r > MAN)]; if (!G.near(x, z)) return { x: ux, z: uz }; let near = Math.min(far, r + 1), by: Post | null = null, off = 0;
    const n = G.cells(x, z, x + ux * near, z + uz * near, r), { from, at, list } = G;
    for (let i = 0; i < n; i++) for (let k = from[at[i]]; k < from[at[i] + 1]; k++) { const p = list[k], px = p.x - x, pz = p.z - z, on = px * ux + pz * uz, side = px * uz - pz * ux; if (on > 0 && on - p.r < near && Math.abs(side) < p.r + r) { near = on - p.r; by = p; off = side; } }
    if (!by) return { x: ux, z: uz }; const s = off > 0 ? -1 : 1, R = by.r + r + 0.08, tx = by.x + uz * s * R - x, tz = by.z - ux * s * R - z, l = Math.sqrt(tx * tx + tz * tz) || 1; return { x: tx / l, z: tz / l };
  }
}
