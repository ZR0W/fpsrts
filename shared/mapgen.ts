// Generated maps. A seed picks a layout (where the river, the roads and the hills run), then hand-made parts are fitted
// into it: villages and farms at the capture points, bridges and fords where roads meet the river, the Axis set pieces,
// woods and fields in between. The same seed gives the same map everywhere: only plain arithmetic, no sin, cos or pow.
import { clamp, mulberry, type PieceKind } from './defs.ts';
import type { MapDef, PointDef, SetPieceDef } from './map.ts';
import { rocky } from './rocks.ts';
import { PIECE_R, World } from './world.ts';

/** seeds the host can type */
export const SEED_MAX = 999999;
/** What a generated map may cost to draw and to simulate, kept well below Berta's Log: 95 houses, 2210 obstacles, 25600 m² of woods and 11800 m² of tall grass. tests/bench.ts measures it */
export const LIMITS = { houses: 64, obstacles: 1500, woods: 11000, grass: 7000 };

type P = [number, number];
type Rnd = () => number;
/** a hand-made part, around a capture point at (0, 0) or on its own. houses [x, z, w, d, h] with odd x and z; walls [x, z, w, d]; the rest as in MapDef */
interface Part { houses: number[][]; walls: number[][]; grass?: number[][]; fields?: number[][][]; hedges?: number[][]; wire?: number[][]; fires?: number[][]; tower?: number[] }

/** the important points: a village around an open middle */
const VILLAGES: Part[] = [
  { // a church square
    houses: [[-13, -15, 10, 16, 5], [13, -13, 10, 8], [17, 7, 8, 10], [-15, 9, 10, 8], [3, 19, 10, 8], [-31, -9, 8, 8], [29, -19, 8, 8], [-29, 17, 8, 10], [19, 27, 8, 8]], tower: [-5, -9],
    walls: [[9, 1, 1.2, 8], [-8, 2, 1.2, 6], [-3, 12, 8, 1.2], [-22, 1, 1.2, 10], [25, -7, 10, 1.2]], fires: [[-21, -27]],
  },
  { // two rows along a street
    houses: [[-19, -9, 10, 8], [-5, -11, 8, 8], [9, -11, 10, 8], [25, -9, 8, 10], [-21, 9, 8, 10], [-7, 11, 10, 8], [11, 11, 8, 8], [25, 11, 10, 8], [-35, -11, 10, 8], [-1, -27, 8, 8]],
    walls: [[-12, 5, 1.2, 8], [18, -4, 1.2, 8], [3, 19, 10, 1.2], [-13, -19, 10, 1.2], [34, 0, 1.2, 10]], fires: [[14, 24]],
  },
  { // yards inside garden walls
    houses: [[-11, -13, 12, 10, 3.4], [13, -11, 8, 10], [-15, 13, 8, 8], [11, 15, 12, 8], [-29, 3, 8, 10], [27, 5, 8, 8], [1, -29, 10, 8], [-27, -23, 8, 8]],
    walls: [[-8, 3, 1.2, 8], [8, -2, 1.2, 6], [-22, -8, 1.2, 12], [-1, 14, 10, 1.2], [20, -3, 10, 1.2], [18, 24, 12, 1.2], [-12, -23, 12, 1.2]], grass: [[-20, 26, 9, 7]], fires: [[29, 17]],
  },
  { // around a long hall
    houses: [[1, -15, 18, 10, 4.5], [-19, -7, 8, 10], [21, -5, 8, 8], [-15, 11, 10, 8], [15, 13, 8, 10], [-1, 23, 10, 8], [-33, 9, 8, 8], [31, 11, 8, 8]],
    walls: [[-6, 9, 8, 1.2], [9, 4, 1.2, 8], [-10, -3, 1.2, 6], [27, -14, 10, 1.2], [-25, 20, 1.2, 10]], grass: [[27, 25, 9, 8]],
  },
];
/** the ordinary points: a few houses, or one farm */
const HAMLETS: Part[] = [
  { houses: [[-13, -11, 12, 10, 3.4], [13, 9, 8, 8], [11, -15, 10, 8], [-17, 13, 8, 8]], walls: [[13, -4, 1.2, 10], [-2, 14, 12, 1.2], [-21, 0, 1.2, 10]], grass: [[24, -8, 9, 8], [-8, 27, 12, 8]] },
  { houses: [[-15, 9, 20, 10, 4.5], [11, 13, 8, 8], [-11, -15, 10, 8]], walls: [[2, 14, 1.2, 8], [10, -6, 1.2, 10], [-22, -7, 12, 1.2]], grass: [[-28, 24, 11, 8], [22, -17, 10, 9]], fires: [[19, 21]] },
  { houses: [[11, -11, 10, 8], [-13, -9, 8, 10], [1, 17, 10, 8]], walls: [[-9, 7, 1.2, 10], [13, 5, 10, 1.2], [0, -14, 8, 1.2]], grass: [[-24, 12, 11, 10], [27, 4, 9, 11]], hedges: [[20, -2], [20, 1.5], [20, 5]] },
  { houses: [[-13, 9, 10, 10], [13, -9, 8, 10], [15, 13, 10, 8], [-9, -19, 8, 8], [-29, -1, 8, 8]], walls: [[-6, -9, 10, 1.2], [8, 6, 1.2, 8], [-22, -10, 1.2, 10]], grass: [[27, -20, 9, 9]], fires: [[-24, 13]] },
  { houses: [[-9, -13, 8, 8], [13, 11, 12, 10, 3.4]], walls: [[-12, 4, 1.2, 12], [4, -10, 10, 1.2], [11, 0, 1.2, 8], [-4, 13, 10, 1.2]], grass: [[-23, 14, 12, 9], [22, -14, 12, 9]], wire: [[-20, -10, -20, 2]] },
];
/** out in the country, away from every point */
const FARMS: Part[] = [
  { houses: [[-7, -5, 10, 8], [9, 5, 8, 10]], walls: [[8, -5, 10, 1.2], [-6, 8, 12, 1.2], [-16, 2, 1.2, 10]], grass: [[-26, -8, 10, 12], [12, 22, 13, 8]], fields: [[[16, -24], [44, -18], [38, 8], [18, 4]], [[-34, 12], [-8, 14], [-12, 36], [-38, 32]]] },
  { houses: [[1, -7, 12, 8]], walls: [[-9, 0, 1.2, 10], [2, 4, 12, 1.2]], grass: [[-20, 2, 9, 13]], fields: [[[12, -20], [36, -26], [40, 4], [13, 6]], [[-12, 12], [16, 11], [20, 34], [-16, 32]]] },
  { houses: [[-9, 5, 8, 10], [7, 7, 10, 8], [3, -11, 8, 8]], walls: [[-2, 14, 14, 1.2], [15, -2, 1.2, 12], [-10, -6, 8, 1.2]], grass: [[24, 14, 10, 8], [-22, -16, 11, 9]], fields: [[[-40, -4], [-18, -2], [-20, 24], [-44, 18]]] },
  { houses: [[-3, 1, 10, 8]], walls: [[8, 0, 1.2, 12], [-3, -9, 14, 1.2]], grass: [[20, 6, 10, 12], [-10, 20, 14, 7]], fields: [[[-36, -22], [-12, -26], [-14, 2], [-34, 4]]] },
];
const NAMES = {
  vp: ['Church', 'Market square', 'Old town', 'Chapel', 'Town hall', 'Crossroads', 'Abbey', 'Long hall'],
  point: ['Mill', 'Orchard', 'Sawmill', 'Tithe barn', 'Quarry', 'Brickworks', 'Dairy', 'Rail yard', 'Forge', 'Tannery', 'Vineyard', 'Hop garden', 'Stables', 'Schoolhouse', 'Lock house', 'Cooperage'],
};

const sq = (v: number) => v * v, len = (x: number, z: number) => Math.sqrt(x * x + z * z), r1 = (v: number) => Math.round(v * 10) / 10 || 0;
const even = (v: number) => 2 * Math.round(v / 2) || 0;
/** the spot on a line nearest to (x, z), and how far that is */
function onto(x: number, z: number, a: number[], b: number[]) { const ux = b[0] - a[0], uz = b[1] - a[1], t = clamp(((x - a[0]) * ux + (z - a[1]) * uz) / (ux * ux + uz * uz || 1), 0, 1), px = a[0] + ux * t, pz = a[1] + uz * t; return { x: px, z: pz, d: len(x - px, z - pz) }; }
const toPath = (x: number, z: number, line: number[][]) => { let m = Infinity; for (let i = 1; i < line.length; i++) m = Math.min(m, onto(x, z, line[i - 1], line[i]).d); return m; };
/** the gap between a line and an upright box around (x, z): sampled every metre, which is close enough here */
function toBox(line: number[][], x: number, z: number, w: number, d: number) {
  let m = Infinity; const R = w / 2 + d / 2 + 12;
  for (let i = 1; i < line.length; i++) { const a = line[i - 1], b = line[i]; if (onto(x, z, a, b).d > R) continue; const n = Math.ceil(len(b[0] - a[0], b[1] - a[1])) || 1; for (let k = 0; k <= n; k++) { const px = a[0] + (b[0] - a[0]) * k / n, pz = a[1] + (b[1] - a[1]) * k / n; m = Math.min(m, len(Math.max(0, Math.abs(px - x) - w / 2), Math.max(0, Math.abs(pz - z) - d / 2))); } }
  return m;
}
const apart = (a: number[], b: number[]) => Math.max(Math.abs(a[0] - b[0]) - (a[2] + b[2]) / 2, Math.abs(a[1] - b[1]) - (a[3] + b[3]) / 2);
/** a smooth curve through the points (Catmull-Rom) */
function curve(p: P[], k: number) {
  const out: P[] = [], q = (i: number) => p[clamp(i, 0, p.length - 1)];
  for (let i = 0; i < p.length - 1; i++) for (let s = 0; s < k; s++) { const t = s / k, a = q(i - 1), b = q(i), c = q(i + 1), d = q(i + 2), at = (n: 0 | 1) => r1(0.5 * (2 * b[n] + (c[n] - a[n]) * t + (2 * a[n] - 5 * b[n] + 4 * c[n] - d[n]) * t * t + (3 * b[n] - a[n] - 3 * c[n] + d[n]) * t * t * t)); out.push([at(0), at(1)]); }
  out.push(p[p.length - 1]); return out;
}
/** the eight ways to lay a part down: turned by quarters, and mirrored */
const TURNS = [0, 1, 2, 3, 4, 5, 6, 7], turned = (k: number, x: number, z: number): P => { const a = k & 1 ? -x : x, b = k & 2 ? -z : z; return k & 4 ? [b, a] : [a, b]; };

/** Always a complete map, but not always a good one: see `flaw` */
export function generate(seed: number): MapDef {
  const rnd: Rnd = mulberry(Math.imul(seed, 2654435761) >>> 0), r = (a: number, b: number) => a + rnd() * (b - a), n = (a: number, b: number) => Math.floor(r(a, b + 1)), pick = <T>(l: T[]) => l[Math.floor(rnd() * l.length)], take = <T>(l: T[]) => l.splice(Math.floor(rnd() * l.length), 1)[0];
  const W = 400, H = 320, X = W / 2, Z = H / 2, flip = rnd() < 0.5 ? -1 : 1, layout = pick(['valley', 'valley', 'banks', 'banks', 'ridge'] as const);
  // ---------- headquarters, and the river ----------
  const slant = layout === 'banks' ? r(62, 88) : r(-45, 45), hq = [{ x: -166, z: even(-slant * flip), r: 18 }, { x: 166, z: even(slant * flip), r: 18 }], half = r1(r(7, 9)), rivers: { line: P[]; half: number }[] = [];
  if (layout === 'valley') { const tilt = r(-45, 45); rivers.push({ half, line: curve([-240, -160, -80, 0, 80, 160, 240].map((z, i): P => [r1(tilt * z / 160 + (i % 6 ? r(-24, 24) : 0)), z]), 5) }); }
  if (layout === 'banks') { const rise = r(48, 72) * flip; rivers.push({ half, line: curve([-280, -200, -120, -40, 40, 120, 200, 280].map((x, i): P => [x, r1(-rise * x / 200 + (i % 7 ? r(-17, 17) : 0))]), 5) }); } // from one side's corner to the other's: the enemy is across the water
  const river = rivers[0]?.line, shore = (x: number, z: number) => (river ? toPath(x, z, river) - half : Infinity);
  // ---------- capture points: five columns on three lanes ----------
  const vp = [...NAMES.vp], names = [...NAMES.point], points: PointDef[] = [], lanes: PointDef[][] = [[], [], []], laneZ = [-88, 0, 88].map(z => z + r(-14, 14));
  const add = (lane: number, x: number, z: number, main: boolean) => {
    for (let k = 0; k < 40 && shore(x, z) < 23; k++) { let best = -Infinity, bx = 0, bz = 0; for (const [a, b] of [[4, 0], [-4, 0], [0, 4], [0, -4]]) { const s = shore(x + a, z + b); if (s > best) { best = s; bx = a; bz = b; } } x += bx; z += bz; } // climb out of the river bed
    const p: PointDef = { x: even(clamp(x, -130, 130)), z: even(clamp(z, -122, 122)), name: take(main ? vp : names), ...(main ? { vp: true } : {}) }; if (shore(p.x, p.z) < 20 || points.some(q => len(q.x - p.x, q.z - p.z) < 44)) return; points.push(p); lanes[lane].push(p);
  };
  for (const l of [0, 1, 2]) add(l, r(-16, 16), laneZ[l], true);
  const near = n(0, 2), far = n(0, 2); // each side gets the same number: the lane left out differs
  for (const side of [-1, 1]) { const out = side * flip > 0 ? 2 - near : near, gone = side * flip > 0 ? 2 - far : far; for (const l of [0, 1, 2]) { if (l !== out) add(l, side * r(50, 62), laneZ[l] + r(-16, 16), false); if (l !== gone) add(l, side * r(100, 116), laneZ[l] * 0.86 + r(-14, 14), false); } }
  // ---------- roads, and a crossing wherever one meets the river ----------
  const roads: P[][] = [], bridges: number[][] = [], fords: number[][] = [], sand: number[][] = [];
  const crossings: { a: P; b: P }[] = [], wet = (x: number, z: number) => shore(x, z) < 1.5 && !crossings.some(c => onto(x, z, c.a, c.b).d < 1);
  const drowned = (line: P[]) => { if (river) for (let i = 1; i < line.length; i++) { const [a, b] = [line[i - 1], line[i]], k = Math.ceil(len(b[0] - a[0], b[1] - a[1]) / 2); for (let j = 0; j <= k; j++) if (wet(a[0] + (b[0] - a[0]) * j / k, a[1] + (b[1] - a[1]) * j / k)) return true; } return false; };
  const bent = (a: P, b: P): P[] => { const l = len(b[0] - a[0], b[1] - a[1]); if (l < 36) return [a, b]; for (let k = 0; k < 4; k++) { const off = r(-0.13, 0.13) * l, u = r(0.4, 0.6), m: P = [r1(a[0] + (b[0] - a[0]) * u - (b[1] - a[1]) / l * off), r1(a[1] + (b[1] - a[1]) * u + (b[0] - a[0]) / l * off)]; if (!drowned([a, m, b])) return [a, m, b]; } return [a, b]; };
  const leg = (a: P, b: P): P[] | null => {
    let hit: { x: number; z: number; i: number } | null = null; if (river) for (let i = 1; i < river.length && !hit; i++) { const [p, q] = [river[i - 1], river[i]], ux = b[0] - a[0], uz = b[1] - a[1], vx = q[0] - p[0], vz = q[1] - p[1], D = ux * vz - uz * vx; if (Math.abs(D) < 1e-9) continue; const t = ((p[0] - a[0]) * vz - (p[1] - a[1]) * vx) / D, s = ((p[0] - a[0]) * uz - (p[1] - a[1]) * ux) / D; if (t >= 0 && t <= 1 && s >= 0 && s <= 1) hit = { x: a[0] + ux * t, z: a[1] + uz * t, i }; }
    if (!hit) { const way = bent(a, b); return drowned(way) ? null : way; }
    let c = crossings.find(c => len((c.a[0] + c.b[0]) / 2 - hit.x, (c.a[1] + c.b[1]) / 2 - hit.z) < 46);
    if (!c) {
      const [p, q] = [river![Math.max(0, hit.i - 2)], river![Math.min(river!.length - 1, hit.i + 1)]], l = len(q[0] - p[0], q[1] - p[1]), nx = (q[1] - p[1]) / l, nz = -(q[0] - p[0]) / l, R = half + 8.5; c = { a: [r1(hit.x - nx * R), r1(hit.z - nz * R)], b: [r1(hit.x + nx * R), r1(hit.z + nz * R)] }; if (Math.max(Math.abs(hit.x) - X, Math.abs(hit.z) - Z) > -26) return null;
      const bridge = crossings.length === 1 ? !bridges.length : crossings.length ? rnd() < 0.5 : rnd() < 0.7; crossings.push(c); (bridge ? bridges : fords).push([...c.a, ...c.b, bridge ? 4 : 7]); if (!bridge) sand.push([r1(hit.x), r1(hit.z), r1(half + 6), r1(half + 6)]);
    }
    const way = (p: P, q: P) => len(p[0] - a[0], p[1] - a[1]) + len(q[0] - b[0], q[1] - b[1]), [p, q] = way(c.a, c.b) <= way(c.b, c.a) ? [c.a, c.b] : [c.b, c.a], out = [...bent(a, p), ...bent(q, b)]; return drowned(out) ? null : out;
  };
  const road = (stops: P[]) => { let line: P[] = []; for (let i = 1; i < stops.length; i++) { const l = leg(stops[i - 1], stops[i]); if (l) line.push(...(line.length ? l.slice(1) : l)); else { if (line.length) roads.push(line); line = []; } } if (line.length) roads.push(line); };
  const at = (p: { x: number; z: number }): P => [p.x, p.z], gates = [at(hq[0]), at(hq[1])]; for (const l of lanes) l.sort((a, b) => a.x - b.x);
  for (const l of lanes) road([gates[0], ...l.map(at), gates[1]]);
  const link = (x: number, reach: number) => road(lanes.map(l => l.filter(p => Math.abs(p.x - x) < reach).sort((a, b) => Math.abs(a.x - x) - Math.abs(b.x - x))[0]).filter(Boolean).map(at)); link(0, 40); link(pick([-1, 1]) * 108, 26); if (rnd() < 0.5) link(pick([-1, 1]) * 56, 24);
  const toRoad = (x: number, z: number) => { let m = Infinity; for (const l of roads) m = Math.min(m, toPath(x, z, l)); return m; };
  const roadGap = (b: number[]) => { let m = Infinity; for (const l of roads) m = Math.min(m, toBox(l, b[0], b[1], b[2], b[3])); return m; };
  const toPoint = (x: number, z: number) => { let m = Infinity; for (const p of points) m = Math.min(m, len(p.x - x, p.z - z)); return m; }, toHQ = (x: number, z: number) => Math.min(...hq.map(h => len(h.x - x, h.z - z))), rim = (x: number, z: number) => Math.min(X - Math.abs(x), Z - Math.abs(z));
  // ---------- hills: high ground at the edges, some between the lanes, and one long ridge when there is no river ----------
  const hills: number[][] = []; const hill = (x: number, z: number, a: number, b: number, h: number) => hills.push([Math.round(x), Math.round(z), Math.round(a), Math.round(b), r1(h)]);
  if (layout === 'ridge') { const tilt = r(-35, 35), z0 = r(-20, 20); for (const z of [-120, -62, 0, 62, 120]) hill(tilt * z / 120 + r(-10, 10), z + z0 * 0.3, r(44, 58), r(40, 52), r(6, 10)); }
  for (const s of [-1, 1]) { for (let i = 0; i < 3; i++) hill((i - 1) * 125 + r(-35, 35), s * r(128, 152), r(48, 66), r(34, 46), r(7, 11)); hill(s * r(176, 196), r(-60, 60), r(34, 46), r(44, 60), r(5, 9)); }
  for (let i = 0, k = n(7, 10); i < k; i++) { const x = r(-140, 140), z = r(-112, 112); if (shore(x, z) > 26) hill(x, z, r(34, 54), r(32, 48), r(4.5, 8)); }
  const height = (x: number, z: number) => { let y = 0; for (const q of hills) { const d = 1 - sq((x - q[0]) / q[2]) - sq((z - q[1]) / q[3]); if (d > 0) y += q[4] * d * d; } return y * clamp(shore(x, z) / 18, 0, 1); };
  // ---------- the set pieces, on the Axis side ----------
  const setpieces: SetPieceDef[] = [], depth = (x: number, z: number) => { const ax = hq[1].x - hq[0].x, az = hq[1].z - hq[0].z; return ((x - hq[0].x) * ax + (z - hq[0].z) * az) / (ax * ax + az * az); };
  const place = (kind: PieceKind, lo: number, hi: number, worth: (x: number, z: number) => number) => {
    let best: P | null = null, bs = -Infinity; const R = PIECE_R[kind];
    for (let k = 0; k < 260; k++) { const x = even(r(-60, 170)), z = even(r(-130, 130)), d = depth(x, z); if (d < lo || d > hi || rim(x, z) < 22 || toPoint(x, z) < 26 || shore(x, z) < R + 9 || len(x - hq[0].x, z - hq[0].z) < 130 || toHQ(x, z) < 36 || toRoad(x, z) < R + 5 || setpieces.some(p => len(p.x - x, p.z - z) < 44)) continue; const s = worth(x, z); if (s > bs) { bs = s; best = [x, z]; } }
    if (best) setpieces.push({ kind, x: best[0], z: best[1] });
  };
  const watch = (x: number, z: number) => height(x, z) * 3 - Math.abs(toPoint(x, z) - 32), hide = (x: number, z: number) => { let up = 0; for (let k = 1; k <= 4; k++) up = Math.max(up, height(x - k * 9, z)); return (up - height(x, z)) * 4 - Math.abs(toPoint(x, z) - 45) * 0.8 - lanesNear(x, z); }, lanesNear = (x: number, z: number) => Math.max(0, 14 - toRoad(x, z));
  place('tower', 0.62, 0.85, watch); place('mortar', 0.68, 0.9, hide); place('dump', 0.62, 0.9, (x, z) => -Math.abs(toRoad(x, z) - 13) + r(0, 6));
  const more = pick(['tower', 'mortar', null] as const); if (more === 'tower') place('tower', 0.66, 0.9, watch); if (more === 'mortar') place('mortar', 0.68, 0.92, hide);
  // ---------- parts, each laid the way that keeps most of its houses ----------
  const houses: number[][] = [], buildings: number[][] = hq.map((h, t) => [h.x + (t ? 14 : -14), h.z, 8, 14, 6]), grass: number[][] = [], fields: number[][][] = [], hedges: number[][] = [], wire: number[][] = [], fires: number[][] = [], church: number[][] = [], solid = () => [...houses, ...church];
  const free = (b: number[], road: number, gap: number) => rim(b[0], b[1]) > 14 && roadGap(b) >= road && solid().every(o => apart(b, o) >= gap) && setpieces.every(p => apart(b, [p.x, p.z, 0, 0]) >= PIECE_R[p.kind] + 4) && toHQ(b[0], b[1]) > 30;
  const dry = ([x, z, w, d]: number[], gap: number) => shore(x, z) > gap + (w + d) / 2 || [[-1, -1], [1, -1], [-1, 1], [1, 1]].every(([a, b]) => shore(x + a * w / 2, z + b * d / 2) > gap);
  const openPoint = (b: number[], gap: number) => points.every(p => apart(b, [p.x, p.z, 0, 0]) >= gap);
  const lay = (part: Part, cx: number, cz: number, most: number) => {
    const homes = (k: number) => { const out: number[][] = []; for (const [x, z, w, d, h] of part.houses) { const [a, b] = turned(k, x, z), v = [cx + a, cz + b, k & 4 ? d : w, k & 4 ? w : d, h ?? 3.2]; if (out.length < most && dry(v, 5) && openPoint(v, 4.4) && free(v, 3.7, 4) && out.every(o => apart(v, o) >= 4)) out.push(v); } return out; };
    let way = 0, kept: number[][] = []; const from = Math.floor(rnd() * 8); for (const i of TURNS) { const k = (i + from) % 8, got = homes(k); if (got.length > kept.length) { kept = got; way = k; } } houses.push(...kept);
    const spin = (x: number, z: number): P => { const [a, b] = turned(way, x, z); return [cx + a, cz + b]; }, quarter = !!(way & 4);
    if (part.tower) { const v = [...spin(part.tower[0], part.tower[1]), 6, 6, 13]; if (dry(v, 5) && openPoint(v, 4.4) && free(v, 3.7, -9) && houses.every(o => apart(v, o) >= 0 || apart(v, o) < -9)) church.push(v); }
    for (const [x, z, w, d] of part.walls) { const v = [...spin(x, z), quarter ? d : w, quarter ? w : d, 1.15]; if (dry(v, 4) && openPoint(v, 3.4) && free(v, 3.4, 2.2) && buildings.every(o => apart(v, o) > 2.6)) buildings.push(v); }
    for (const [x, z, a, b] of part.grass ?? []) grass.push([...spin(x, z), quarter ? b : a, quarter ? a : b]); for (const f of part.fields ?? []) fields.push(f.map(([x, z]) => spin(x, z)));
    for (const [x, z] of part.hedges ?? []) hedges.push(spin(x, z)); for (const [a, b, c, d] of part.wire ?? []) wire.push([...spin(a, b), ...spin(c, d)]); for (const [x, z] of part.fires ?? []) fires.push(spin(x, z));
  };
  const villages = [...VILLAGES], hamlets = [...HAMLETS, ...HAMLETS]; for (const p of points) lay(p.vp ? take(villages) : take(hamlets), p.x, p.z, p.vp ? 9 : 5);
  const farms = [...FARMS, ...FARMS], sites: P[] = []; for (let k = 0, most = n(4, 6); k < 200 && sites.length < most; k++) { const x = even(r(-165, 165)), z = even(r(-128, 128)); if (toPoint(x, z) < 42 || toHQ(x, z) < 46 || rim(x, z) < 30 || shore(x, z) < 24 || sites.some(s => len(s[0] - x, s[1] - z) < 62) || setpieces.some(p => len(p.x - x, p.z - z) < 34) || toRoad(x, z) > 40) continue; sites.push([x, z]); lay(take(farms), x, z, 3); }
  for (const c of crossings) for (const [e, o] of [[c.a, c.b], [c.b, c.a]]) { // sandbags to each side of a crossing
    const l = len(e[0] - o[0], e[1] - o[1]), ux = (e[0] - o[0]) / l, uz = (e[1] - o[1]) / l, flat = Math.abs(ux) < Math.abs(uz); for (const s of [-1, 1]) { const v = [r1(e[0] + ux * 5 - uz * s * 12), r1(e[1] + uz * 5 + ux * s * 12), flat ? 8 : 1.2, flat ? 1.2 : 8, 1.15]; if (dry(v, 3) && openPoint(v, 4) && free(v, 3.4, 3) && buildings.every(b => apart(v, b) > 2.6)) buildings.push(v); }
  }
  // ---------- woods, long grass, and what the war left ----------
  const woods: number[][] = []; let left = LIMITS.woods; const boxGap = (x: number, z: number) => { let m = Infinity; for (const o of solid()) m = Math.min(m, len(Math.max(0, Math.abs(o[0] - x) - o[2] / 2), Math.max(0, Math.abs(o[1] - z) - o[3] / 2))); return m; };
  const copse = (x: number, z: number, most: number) => { let R = Math.min(most, toRoad(x, z) - 4.5, toPoint(x, z) - 15, toHQ(x, z) - 24, boxGap(x, z) - 4.5, shore(x, z) - 3); for (const p of setpieces) R = Math.min(R, len(p.x - x, p.z - z) - PIECE_R[p.kind] - (p.kind === 'tower' ? 12 : 5)); R = Math.floor(R); if (R < 3 || 3.1416 * R * R > left) return; left -= 3.1416 * R * R; woods.push([Math.round(x), Math.round(z), R]); };
  for (let i = 0; i < 24; i++) { const x = r(-180, 180), z = r(-146, 146), big = r(9, 19); copse(x, z, big); for (let k = 0; k < 3; k++) copse(x + r(-1.4, 1.4) * big, z + r(-1.4, 1.4) * big, big * r(0.4, 0.8)); } for (let i = 0; i < 30; i++) copse(r(-190, 190), r(-150, 150), r(3, 6));
  for (let i = 0; i < 26; i++) grass.push([Math.round(r(-170, 170)), Math.round(r(-135, 135)), Math.round(r(7, 14)), Math.round(r(6, 11))]);
  for (let i = 0; i < 40; i++) { const x = r(-185, 185), z = r(-145, 145), a = r(12, 22), b = r(9, 16), k = r(-0.6, 0.6), R = a + b * 0.6, spot = (u: number, v: number) => [r1(x + u * a - v * b * k + r(-2, 2)), r1(z + u * a * k + v * b + r(-2, 2))]; if (toRoad(x, z) > R && toPoint(x, z) > R + 8 && shore(x, z) > R + 4 && boxGap(x, z) > a && fields.every(f => len(f[0][0] + f[2][0] - 2 * x, f[0][1] + f[2][1] - 2 * z) > 2 * R + 34)) fields.push([spot(-1, -1), spot(1, -1), spot(1, 1), spot(-1, 1)]); }
  let mown = LIMITS.grass; const tall = grass.filter(([x, z, a, b]) => { const R = Math.max(a, b), area = 3.1416 * a * b; if (area > mown || toPoint(x, z) < R + 5 || toHQ(x, z) < R + 16 || rim(x, z) < 8 || toRoad(x, z) < Math.min(a, b) - 1 || shore(x, z) < 2) return false; mown -= area; return true; });
  const clear = fields.filter(f => f.every(([x, z]) => rim(x, z) > 2 && shore(x, z) > 6 && toHQ(x, z) > 24)), busy = (x: number, z: number, gap: number) => toRoad(x, z) < 3.2 || rim(x, z) < 6 || shore(x, z) < 3 || toPoint(x, z) < 8 || boxGap(x, z) < gap || buildings.some(b => apart(b, [x, z, 0, 0]) < gap) || setpieces.some(p => len(p.x - x, p.z - z) < PIECE_R[p.kind] + 3) || woods.some(w => len(w[0] - x, w[1] - z) < w[2] + 1) || toHQ(x, z) < 22;
  const row = (list: number[][], x: number, z: number, upright: boolean) => { for (const k of [-3.5, 0, 3.5]) list.push(upright ? [x, z + k] : [x + k, z]); };
  for (const p of points) if (p.vp || rnd() < 0.4) row(hedges, p.x + pick([-1, 1]) * r1(r(18, 26)), p.z + r1(r(-16, 16)), rnd() < 0.6); const traps = hedges.map(([x, z]) => [r1(x), r1(z)]).filter(([x, z], i, all) => !busy(x, z, 2.8) && !all.slice(0, i).some(o => len(o[0] - x, o[1] - z) < 2.5));
  for (let i = 0; i < 12; i++) { const x = r1(r(-120, 120)), z = r1(r(-120, 120)), up = rnd() < 0.7; wire.push(up ? [x, z, r1(x + r(-3, 3)), r1(z + r(7, 11))] : [x, z, r1(x + r(7, 11)), r1(z + r(-3, 3))]); } const strung = wire.filter(([a, b, c, d]) => [0, 0.25, 0.5, 0.75, 1].every(u => !busy(a + (c - a) * u, b + (d - b) * u, 1.5))).slice(0, 9);
  for (let i = 0; i < 8; i++) fires.push([r1(r(-150, 150)), r1(r(-120, 120))]); const burning = fires.filter(([x, z]) => !busy(x, z, 2)).slice(0, 8);
  const craters: number[][] = []; for (let i = 0; i < 110; i++) { const x = r1(r(-180, 180)), z = r1(r(-145, 145)), k = r1(r(1, 2.4)); if (shore(x, z) > 3 && toHQ(x, z) > 20) craters.push([x, z, k]); }
  return rocky({ name: `Generated ${seed}`, w: W, h: H, green: true, supply: 0, /* the Allies get the truck, to make up for the strongpoints */ hq, points, hills, ...(rivers.length ? { rivers, bridges, fords, sand } : {}), woods, fields: clear, grass: tall, houses, buildings: [...buildings, ...church], hedges: traps, roads, wire: strung, fires: burning, craters, towers: [], setpieces }, seed);
}

/** What is wrong with a generated map, or null. The world is built from it, so this is what men and tanks would really find there */
export function flaw(M: MapDef): string | null {
  const count = (k: PieceKind) => M.setpieces!.filter(p => p.kind === k).length, vps = M.points.filter(p => p.vp).length, east = M.points.filter(p => !p.vp && p.x > 0).length, west = M.points.length - vps - east;
  if (vps !== 3 || M.points.length < 9) return 'too few points'; if (Math.abs(east - west) > 1) return 'points unevenly shared'; if (!count('tower') || !count('mortar') || !count('dump')) return 'no room for the set pieces';
  if (M.rivers && M.bridges!.length + M.fords!.length < 2) return 'too few crossings'; if (M.rivers && !M.bridges!.length) return 'no bridge'; if (M.houses.length > LIMITS.houses) return 'too many houses'; if (M.houses.length < 24) return 'too few houses';
  const w = new World(M); if (w.obs.length > LIMITS.obstacles) return 'too many obstacles';
  for (const c of [...(M.bridges ?? []), ...(M.fords ?? [])]) for (const [x, z] of [[c[0], c[1]], [c[2], c[3]]]) if (w.land(x, z) <= -0.2) return 'a crossing ends in the water';
  for (const h of w.houses) for (const x of [h.x0, h.x1]) for (const z of [h.z0, h.z1]) if (w.land(x, z) <= -0.3) return 'a house in the river';
  for (const r of [1.6, 1.3, 0.35]) for (const [t, h] of M.hq.entries()) for (const p of M.points) { const end = w.findPath(h.x + (t ? -12 : 12), h.z, p.x, p.z, r).at(-1)!; if (len(end.x - p.x, end.z - p.z) >= 3) return `no way to ${p.name}`; }
  return null;
}
/** this seed, or the next one after it that gives a good map */
export function goodSeed(seed: number) { for (let s = seed, k = 0; k < 200; k++, s = s % SEED_MAX + 1) if (!flaw(generate(s))) return s; throw new Error(`No good map near seed ${seed}`); }
