// Generated maps. A seed (and what the host asked for) becomes a map in stages, each with random numbers of its own:
//   plan → headquarters → water → towns → hills → sites → roads → Axis set pieces → buildings → fields and woods → what the war left
// Later stages only build where the earlier ones left room. The pieces they work with are in shared/gen/. The same seed gives the same
// map everywhere: only plain arithmetic, no sin, cos or pow.
import { panels } from './buildings.ts';
import { clamp, type PieceKind } from './defs.ts';
import { apart, dice, inside, len, noise, r1, sq, toBox, toPath, turned, type P } from './gen/kit.ts';
import { COUNTRIES, districts, shrunk, spotIn } from './gen/land.ts';
import { ANY_MAP, type MapOptions } from './gen/options.ts';
import { FARMS, HAMLETS, VILLAGES, WORKS_PARTS, type Part } from './gen/parts.ts';
import { Roads } from './gen/roads.ts';
import { build, plan, type Town } from './gen/town.ts';
import { crossings, rivers, shoreOf, type Crossing, type Water } from './gen/water.ts';
import type { MapDef, PointDef, SetPieceDef } from './map.ts';
import { rocky } from './rocks.ts';
import { PIECE_R, World } from './world.ts';

/** seeds the host can type */
export const SEED_MAX = 999999;
/** What a generated map may cost to draw and to simulate, kept well below Berta's Log: 95 houses, 2210 obstacles, 25600 m² of woods and 11800 m² of tall grass. tests/bench.ts measures it */
export const LIMITS = { houses: 90, obstacles: 2200, woods: 11000, grass: 7000 };
/** metres from side to side, how many capture points (whatever the size), and how many of them have a star */
const SIDES = { small: [300, 332], medium: [340, 384], large: [392, 428] }, COUNT = { sparse: [5, 7], normal: [8, 11], dense: [12, 15] }, STARS = { one: 1, three: 3, five: 5 };
/** what a capture point stands on */
type Site = 'square' | 'street' | 'village' | 'hamlet' | 'works' | 'farm' | 'hill' | 'crossing';
const NAMES: Record<Site, string[]> = {
  square: ['Market square', 'Town hall', 'Old town'], street: ['Station', 'Post office', 'Brewery', 'Hospital', 'Schoolhouse', 'Bakery', 'Tram stop', 'Theatre'],
  village: ['Church', 'Chapel', 'Village green', 'Crossroads', 'Abbey', 'Long hall', 'Parish house', 'Inn'], hamlet: ['Mill', 'Orchard', 'Dairy', 'Forge', 'Vineyard', 'Hop garden', 'Stables', 'Cooperage', 'Beehives', 'Bakehouse', 'Rectory', 'Smithy', 'Old well', 'Cider press', 'Manor'],
  works: ['Brickworks', 'Sawmill', 'Rail yard', 'Tannery', 'Foundry', 'Gasworks', 'Cement works', 'Depot'], farm: ['Tithe barn', 'North farm', 'Long acre', 'Sheepfold', 'Hay barn', 'Old farm', 'Granary', 'Paddock', 'Turnip field'],
  hill: ['Hilltop', 'Windmill hill', 'Quarry', 'Lookout', 'Gallows hill', 'The ridge', 'Beacon', 'Bald hill', 'Cairn'], crossing: ['Bridge', 'Lock house', 'Ferry house', 'Weir', 'Toll house', 'Riverside', 'Boathouse', 'Watermill', 'Towpath'],
};

/** Always a complete map, but not always a good one: see `flaw` */
export function generate(seed: number, options: MapOptions = ANY_MAP): MapDef {
  // ---------- plan: how big, how many points, what kind of country ----------
  const T = dice(seed, 'plan'), ask = <K extends string>(v: K | 'random', odds: Record<K, number>): K => { const own = T.odds(odds); return v === 'random' ? own : v; };
  const side = SIDES[ask(options.size, { small: 1, medium: 1.3, large: 1.3 })], side2 = T.chance(0.3) ? SIDES[T.pick(['small', 'medium', 'large'] as const)] : side, four = (v: number) => 4 * Math.round(v / 4), long = four(T.r(side[0], side[1])), W = long, H = options.size === 'random' ? four(T.r(side2[0], side2[1])) : four(T.r(side[0], side[1])), X = W / 2, Z = H / 2;
  const range = COUNT[ask(options.points, { sparse: 1, normal: 1.4, dense: 1 })], stars = STARS[ask(options.stars, { one: 1, three: 2, five: 1.4 })], count = Math.max(stars + 2, T.n(range[0], range[1]));
  const wet = ask(options.water, { dry: 1.3, river: 2, streams: 1.3, lakes: 0.8 }), water: Water = wet === 'dry' ? 'dry' : wet === 'lakes' ? 'lake' : wet === 'river' ? T.odds({ across: 2, along: 1.3, edge: 0.8 }) : T.odds({ branch: 1.2, streams: 1 });
  const homes = ask(options.homes, { farms: 1, villages: 1.5, town: 1.4 }), relief = ask(options.relief, { flat: 1, rolling: 1.6, steep: 1 }), country = T.pick(COUNTRIES), crowding = T.odds({ even: 1, knot: 1.2, front: 0.8 });
  const snap = (v: number, side: number) => 4 * Math.round((v - 2 + side / 2) / 4) + 2 - side / 2, spot = (x: number, z: number): P => [snap(x, W), snap(z, H)]; // the middles of the 4 m squares the roads run on

  // ---------- headquarters: always the Allies further west, but the front can lie at any slant ----------
  const Q = dice(seed, 'hq'), hq = ((): { x: number; z: number; r: number }[] => {
    let best: number[] = [], bs = -1; for (let k = 0; k < 40 && bs < 0; k++) { const a = [Q.r(-X + 34, -X * 0.45), Q.r(-Z + 34, Z - 34)], b = [Q.r(X * 0.45, X - 34), Q.r(-Z + 34, Z - 34)]; if (Math.min(X + a[0], Z - Math.abs(a[1])) > 50 || Math.min(X - b[0], Z - Math.abs(b[1])) > 50) continue; const l = len(b[0] - a[0], b[1] - a[1]); if (l > X * 1.45 && Math.abs(b[1] - a[1]) < (b[0] - a[0]) * 1.1) { best = [...a, ...b]; bs = l; } }
    if (bs < 0) best = [-X + 34, 0, X - 34, 0]; const [ax, az] = spot(best[0], best[1]), [bx, bz] = spot(best[2], best[3]); return [{ x: ax, z: az, r: 18 }, { x: bx, z: bz, r: 18 }];
  })();
  const L = len(hq[1].x - hq[0].x, hq[1].z - hq[0].z), ax = (hq[1].x - hq[0].x) / L, az = (hq[1].z - hq[0].z) / L, depth = (x: number, z: number) => ((x - hq[0].x) * ax + (z - hq[0].z) * az) / L, aside = (x: number, z: number) => (z - hq[0].z) * ax - (x - hq[0].x) * az;
  const toHQ = (x: number, z: number) => Math.min(...hq.map(h => len(h.x - x, h.z - z))), rim = (x: number, z: number) => Math.min(X - Math.abs(x), Z - Math.abs(z)), somewhere = (D: typeof Q, edge: number): P => [D.r(edge - X, X - edge), D.r(edge - Z, Z - edge)];

  // ---------- water ----------
  const flows = rivers(dice(seed, 'water'), water, W, H, hq), shore = shoreOf(flows), cross = crossings(flows, W, H, hq);

  // ---------- towns and villages: only their streets for now ----------
  const S = dice(seed, 'towns'), towns: Town[] = [], street = (x: number, z: number) => shore(x, z) > 7 && rim(x, z) > 20 && toHQ(x, z) > 44 && towns.every(t => apart(t.box, [x, z, 0, 0]) > 16);
  const settle = (want: number, room: number, lo: number, hi: number) => { for (let k = 0; k < 60; k++) { const [x, z] = spot(...somewhere(S, want > 16 && k < 40 ? 84 : 48)), u = depth(x, z); if (u < lo || u > hi || toHQ(x, z) < (want > 16 ? 92 : 70) || shore(x, z) < room || towns.some(t => apart(t.box, [x, z, 0, 0]) < 42)) continue; const t = plan(S, x, z, want, street); if (want > 16 && t.streets.length < 5 && k < 50) continue; towns.push(t); return; } };
  if (homes === 'town') { settle(S.n(50, 66), 16, 0.25, 0.75); if (S.chance(0.5)) settle(S.n(6, 9), 14, 0.15, 0.85); }
  if (homes === 'villages') for (let i = 0, n = S.n(2, 4); i < n; i++) settle(S.n(7, 14), 14, 0.15, 0.85);
  if (homes === 'farms' && S.chance(0.6)) settle(S.n(5, 8), 14, 0.2, 0.8);
  const toTown = (x: number, z: number) => { let m = 999; for (const t of towns) m = Math.min(m, apart(t.box, [x, z, 0, 0])); return m; };

  // ---------- hills: where they gather is random too, so some maps have a ridge and some a bowl ----------
  const U = dice(seed, 'hills'), hills: number[][] = [], hill = (x: number, z: number, a: number, b: number, h: number) => hills.push([Math.round(x), Math.round(z), Math.round(a), Math.round(b), r1(h)]);
  { const [few, most, lo, hi] = { flat: [9, 13, 2, 4], rolling: [17, 23, 4, 8], steep: [20, 27, 6, 11.5] }[relief], rough = noise(seed + 77, 110), area = W * H / 128000;
    if (relief !== 'flat' && U.chance(0.45)) { const [x, z] = somewhere(U, 70), k = U.r(-1, 1), l = len(1, k), n = U.n(3, 5); for (let i = 0; i < n; i++) { const t = (i - (n - 1) / 2) * 46, up = U.chance(0.5); const px = x + (up ? k : 1) / l * t, pz = z + (up ? 1 : k) / l * t; if (shore(px, pz) > 20) hill(px, pz, U.r(38, 54), U.r(34, 48), U.r(lo + 1, hi + 1)); } } // a ridge
    for (let i = 0, n = Math.round(U.n(few, most) * area); i < n; i++) { let at = somewhere(U, 0), best = -1; for (let k = 0; k < 5; k++) { const p = somewhere(U, 0), v = rough(...p) + (rim(...p) < 40 ? 0.25 : 0) - (shore(...p) < 24 ? 1 : 0) - (toTown(...p) < 0 ? 0.6 : 0); if (v > best) { best = v; at = p; } } const k = 0.5 + rough(...at) * 0.7; hill(at[0], at[1], U.r(32, 60), U.r(30, 52), clamp(U.r(lo, hi) * k * 1.2, 1.5, 12)); } }
  const height = (x: number, z: number) => { let y = 0; for (const q of hills) { const d = 1 - sq((x - q[0]) / q[2]) - sq((z - q[1]) / q[3]); if (d > 0) y += q[4] * d * d; } return y * clamp(shore(x, z) / 18, 0, 1); };

  // ---------- capture points: the towns first, then whatever the country offers. Few or many, close together here and far apart there ----------
  const V = dice(seed, 'points'), spots: { x: number; z: number; site: Site }[] = [], knot = somewhere(V, 70), clash = (x: number, z: number, gap: number) => spots.some(p => len(p.x - x, p.z - z) < gap);
  const settled = towns.map(t => ({ t, order: V.rnd() + (t.big ? -9 : 0) })).sort((a, b) => a.order - b.order).map(v => v.t);
  for (const t of settled) if (spots.length < count) spots.push({ x: t.x, z: t.z, site: t.big ? 'square' : 'village' });
  for (const t of settled) if (t.big) { // a big town is worth more than one point
    const ends = t.streets.flatMap(([a, b]) => [a, b, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as P]).map(p => spot(...p)), n = Math.min(Math.round(count * V.r(0.15, 0.4)), 4); for (let i = 0; i < n && ends.length; i++) { const p = V.take(ends); if (clash(p[0], p[1], 34) || toHQ(p[0], p[1]) < 62) { i--; continue; } spots.push({ x: p[0], z: p[1], site: 'street' }); }
  }
  const spread = (x: number, z: number) => (crowding === 'knot' ? clamp(len(x - knot[0], z - knot[1]) / (Math.min(X, Z) * 0.8), 0.55, 1.4) : crowding === 'front' ? clamp(0.6 + Math.abs(depth(x, z) - 0.5) * 2, 0.6, 1.4) : 1), kinds: Partial<Record<Site, number>> = { hamlet: homes === 'farms' ? 2 : 3, works: 1.2, farm: homes === 'farms' ? 4 : 1.5, hill: relief === 'steep' ? 3 : relief === 'rolling' ? 1.8 : 0.4, crossing: cross.length ? 2 : 0 };
  for (let k = 0, D = Math.sqrt(W * H / count) * 0.82; k < 900 && spots.length < count; k++) {
    if (k % 25 === 24) D = Math.max(D * 0.93, 44); const site = V.odds(kinds); let [x, z] = somewhere(V, 32);
    if (site === 'crossing') { const c = V.pick(cross), [p, q] = V.chance(0.5) ? [c.a, c.b] : [c.b, c.a], l = len(p[0] - q[0], p[1] - q[1]); x = p[0] + (p[0] - q[0]) / l * 14; z = p[1] + (p[1] - q[1]) / l * 14; }
    if (site === 'hill') { for (let i = 0; i < 12; i++) { let bx = 0, bz = 0, best = height(x, z); for (const [a, b] of [[6, 0], [-6, 0], [0, 6], [0, -6]]) { const y = height(x + a, z + b); if (y > best) { best = y; bx = a; bz = b; } } x += bx; z += bz; } if (height(x, z) < (relief === 'flat' ? 1.5 : 4)) continue; }
    [x, z] = spot(x, z); if (rim(x, z) < 30 || toHQ(x, z) < 60 || shore(x, z) < (site === 'crossing' ? 13 : 20) || toTown(x, z) < 20 || clash(x, z, Math.max(44, D * spread(x, z)))) continue; spots.push({ x, z, site });
  }
  // the stars: in a row towards the enemy, along the front, all in one place, or anywhere. A little nearer to the Allies, who have to get past the strongpoints
  const shape = V.pick(['chain', 'front', 'hold', 'apart'] as const), worthy = spots.filter(p => { const u = depth(p.x, p.z); return u > 0.16 && u < 0.78; }), starred: typeof spots = [], hold = towns.find(t => t.big) ?? { x: hq[0].x + ax * L * V.r(0.34, 0.5), z: hq[0].z + az * L * V.r(0.34, 0.5) };
  while (starred.length < stars) {
    const left = (worthy.length >= stars ? worthy : spots).filter(p => !starred.includes(p)), i = starred.length, goal = (i + 1) / (stars + 1) * 0.6 + 0.14; if (!left.length) break; let best = left[0], bs = -Infinity;
    for (const p of left) { const u = depth(p.x, p.z), off = Math.abs(aside(p.x, p.z)), near = starred.length ? Math.min(...starred.map(s => len(s.x - p.x, s.z - p.z))) : 0; let s = (p.site === 'square' ? 40 : p.site === 'village' ? 20 : 0) + V.r(0, 10); s += shape === 'chain' ? -Math.abs(u - goal) * L - off * 0.4 : shape === 'front' ? -Math.abs(u - 0.44) * L * 1.2 + near * 0.3 : shape === 'hold' ? -len(p.x - hold.x, p.z - hold.z) : near * 0.8 - Math.abs(u - 0.44) * L * (i ? 0.2 : 1); if (s > bs) { bs = s; best = p; } } starred.push(best);
  }
  const pool = Object.fromEntries(Object.entries(NAMES).map(([k, v]) => [k, [...v]])) as typeof NAMES, points: PointDef[] = spots.map(p => ({ x: p.x, z: p.z, name: V.take(pool[p.site].length ? pool[p.site] : pool.hamlet), ...(starred.includes(p) ? { vp: true } : {}) }));
  const toPoint = (x: number, z: number) => { let m = 999; for (const p of points) m = Math.min(m, len(p.x - x, p.z - z)); return m; };

  // ---------- roads: every one takes the cheapest way there is, along the others where it can ----------
  const N = dice(seed, 'roads'), bumpy = noise(seed + 5, 42), roads = new Roads(W, H, (x, z) => (rim(x, z) < 8 || shore(x, z) < 5 || hq.some((h, t) => Math.abs(x - h.x - (t ? 14 : -14)) < 7 && Math.abs(z - h.z) < 10) ? Infinity : (toTown(x, z) < 4 ? 6 : 1) + bumpy(x, z) * 3.4 + (shore(x, z) < 9 ? 1 : 0)), height, cross);
  for (const t of towns) for (const [a, b] of t.streets) roads.street(a, b);
  const used: Crossing[] = [], use = (c: Crossing) => { if (c.built) return; c.built = !used.length || N.chance(flows[c.river].kind === 'stream' ? 0.4 : 0.6) ? 'bridge' : 'ford'; used.push(c); };
  const base: P[] = hq.map(h => [h.x, h.z]), ends: P[] = spots.map(p => [p.x, p.z]), mid = [...starred].sort((a, b) => Math.abs(depth(a.x, a.z) - 0.5) - Math.abs(depth(b.x, b.z) - 0.5))[0] ?? { x: 0, z: 0 };
  roads.link(base[0], [mid.x, mid.z], 0.5, use); roads.link([mid.x, mid.z], base[1], 0.5, use);
  { const done: P[] = [base[0], [mid.x, mid.z], base[1]], todo = [...ends.filter(([x, z]) => x !== mid.x || z !== mid.z), ...towns.filter(t => !spots.some(p => p.x === t.x && p.z === t.z)).map((t): P => [t.x, t.z])];
    while (todo.length) { let bi = 0, to = done[0], bd = Infinity; todo.forEach((p, i) => { for (const q of done) { const d = len(p[0] - q[0], p[1] - q[1]); if (d < bd) { bd = d; bi = i; to = q; } } }); const [p] = todo.splice(bi, 1); roads.link(p, to, 0.45, use); done.push(p); } // everything joined up, nearest first
    for (const h of base) { const near = [...ends].sort((a, b) => len(a[0] - h[0], a[1] - h[1]) - len(b[0] - h[0], b[1] - h[1])).slice(0, 3); for (const p of near) if (N.chance(0.55)) roads.link(h, p, 0.9, use); } // more than one way out of a base
    for (let i = 0, n = N.n(2, 4) + Math.round(count / 6); i < n; i++) { const p = N.pick(ends), others = ends.filter(q => q !== p).sort((a, b) => len(a[0] - p[0], a[1] - p[1]) - len(b[0] - p[0], b[1] - p[1])).slice(0, 4); if (others.length) roads.link(p, N.pick(others), 1.5, use); } // and ways round
    for (let i = 0; i < 6 && cross.length && used.length < 2 && flows.some(f => f.kind === 'river'); i++) { const c = N.pick(cross); roads.link(c.a, c.b, 9, use); }
    flows.forEach((_, i) => { // bridges can be blown up for good, so each river that is crossed has a ford too, if there is room for one
      const mine = used.filter(c => c.river === i); if (!mine.length || mine.some(c => c.built === 'ford')) return; if (mine.length > 1) { mine[mine.length - 1].built = 'ford'; return; }
      const [m] = mine, more = cross.filter(c => c.river === i && !c.built).sort((p, q) => len(p.x - m.x, p.z - m.z) - len(q.x - m.x, q.z - m.z)); for (const c of more.slice(0, 5)) if (roads.link(m.a, c.a, 0.5, use) && roads.link(c.a, c.b, 9, use) && c.built) { c.built = 'ford'; return; }
    }); }
  const lines = roads.lines(), bridges: number[][] = [], fords: number[][] = [], sand: number[][] = []; for (const c of used) { const half = flows[c.river].half; (c.built === 'bridge' ? bridges : fords).push([...c.a, ...c.b, c.built === 'bridge' ? 4 : 7]); if (c.built === 'ford') sand.push([r1(c.x), r1(c.z), r1(half + 6), r1(half + 6)]); }
  const toRoad = (x: number, z: number) => { let m = 999; for (const l of lines) m = Math.min(m, toPath(x, z, l)); return m; }, roadGap = (b: number[], most: number) => { let m = Infinity; for (const l of lines) m = Math.min(m, toBox(l, b, most)); return m; };

  // ---------- the set pieces, on the Axis side, before anything is built in their way ----------
  const A = dice(seed, 'pieces'), setpieces: SetPieceDef[] = [], toPiece = (x: number, z: number) => { let m = 999; for (const p of setpieces) m = Math.min(m, len(p.x - x, p.z - z) - PIECE_R[p.kind]); return m; };
  const place = (kind: PieceKind, lo: number, hi: number, worth: (x: number, z: number) => number) => {
    const R = PIECE_R[kind]; for (const ease of [1, 0.6]) { // on a full map the second round asks for less room
      let best: P | null = null, bs = -Infinity; for (let k = 0; k < 320; k++) { const at = somewhere(A, 22), x = 2 * Math.round(at[0] / 2) || 0, z = 2 * Math.round(at[1] / 2) || 0, u = depth(x, z); if (u < lo || u > hi || toPoint(x, z) < 26 || shore(x, z) < R + 9 || toHQ(x, z) < 36 || toTown(x, z) < 6 * ease || toRoad(x, z) < R + 5 || toPiece(x, z) < 38 * ease) continue; const s = worth(x, z); if (s > bs) { bs = s; best = [x, z]; } }
      if (best) { setpieces.push({ kind, x: best[0], z: best[1] }); return; }
    }
  };
  const watch = (x: number, z: number) => height(x, z) * 3 - Math.abs(toPoint(x, z) - 32), hide = (x: number, z: number) => { let up = 0; for (let k = 1; k <= 4; k++) up = Math.max(up, height(x - k * 9 * ax, z - k * 9 * az)); return (up - height(x, z)) * 4 - Math.abs(toPoint(x, z) - 45) * 0.8 - Math.max(0, 14 - toRoad(x, z)); };
  place('tower', 0.6, 0.86, watch); place('mortar', 0.66, 0.92, hide); place('dump', 0.6, 0.94, (x, z) => -Math.abs(toRoad(x, z) - 13) + A.r(0, 6)); const more = A.pick(['tower', 'mortar', null] as const); if (more === 'tower') place('tower', 0.64, 0.92, watch); if (more === 'mortar') place('mortar', 0.66, 0.94, hide);

  // ---------- buildings: the towns along their streets, then a hand-made part at each other point, then farms ----------
  const B = dice(seed, 'buildings'), houses: number[][] = [], blocks: number[][] = hq.map((h, t) => [h.x + (t ? 14 : -14), h.z, 8, 14, 6]), walls: number[][] = [], grass: number[][] = [], fields: number[][][] = [], hedges: number[][] = [], wire: number[][] = [], fires: number[][] = []; let load = setpieces.length * 10;
  const dry = ([x, z, w, d]: number[], gap: number) => shore(x, z) > gap + (w + d) / 2 || [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 0]].every(([a, b]) => shore(x + a * w / 2, z + b * d / 2) > gap), open = (b: number[], gap: number) => points.every(p => apart(b, [p.x, p.z, 0, 0]) >= gap);
  const free = (b: number[], road: number, gap: number) => rim(b[0], b[1]) > 14 && toHQ(b[0], b[1]) > 30 && setpieces.every(p => apart(b, [p.x, p.z, 0, 0]) >= PIECE_R[p.kind] + 4) && houses.every(o => apart(b, o) >= gap) && blocks.every(o => apart(b, o) >= gap) && roadGap(b, 8) >= road;
  const home = (h: number[], road: number, gap: number, clear: number) => { if (houses.length >= LIMITS.houses || load + panels(h[2], h[3]) > LIMITS.obstacles - 160 || !dry(h, 5) || !open(h, clear) || !walls.every(o => apart(h, o) >= 2.4) || !free(h, road, gap)) return false; houses.push(h); load += panels(h[2], h[3]); return true; };
  const wall = (v: number[]) => { v = [r1(v[0]), r1(v[1]), r1(v[2]), r1(v[3]), 1.15]; if (load > LIMITS.obstacles - 90 || !dry(v, 4) || !open(v, 3.4) || !free(v, 3.4, 2.2) || !walls.every(o => apart(v, o) > 2.6)) return; walls.push(v); load += Math.ceil(Math.max(v[2], v[3]) / 4); };
  const spire = (x: number, z: number) => { const v = [x, z, 6, 6, 13]; if (dry(v, 5) && open(v, 4.4) && free(v, 3.2, 0) && walls.every(o => apart(v, o) > 2)) blocks.push(v); };
  for (const t of settled) { const n = houses.length; build(B, t, B.chance(0.8), h => home(h, 2.9, 2, t.big && h[0] !== t.x ? 7 : 5), wall); const c = houses.slice(n).find(h => h[5] === 6); if (c) for (const [a, b] of [[c[2] / 2 + 3, 0], [-c[2] / 2 - 3, 0], [0, c[3] / 2 + 3], [0, -c[3] / 2 - 3]]) { const k = blocks.length; spire(c[0] + a, c[1] + b); if (blocks.length > k) break; } }
  const lay = (part: Part, cx: number, cz: number, most: number) => {
    const list = (k: number) => part.houses.map(([x, z, w, d, h, kind]) => { const [a, b] = turned(k, x, z); return [cx + a, cz + b, k & 4 ? d : w, k & 4 ? w : d, h ?? 3.2, kind ?? 0]; }), fits = (k: number) => list(k).filter(v => dry(v, 5) && open(v, 4.4) && free(v, 3.7, 4)).length;
    let way = 0, got = -1; const from = B.n(0, 7); for (let i = 0; i < 8; i++) { const k = (i + from) % 8, n = fits(k); if (n > got) { got = n; way = k; } } let n = 0; for (const v of list(way)) if (n < most && home(v, 3.7, 4, 4.4)) n++;
    const spin = (x: number, z: number): P => { const [a, b] = turned(way, x, z); return [cx + a, cz + b]; }, quarter = !!(way & 4); if (part.tower && n > 3) spire(...spin(part.tower[0], part.tower[1]));
    for (const [x, z, w, d] of part.walls) wall([...spin(x, z), quarter ? d : w, quarter ? w : d]); for (const [x, z, a, b] of part.grass ?? []) grass.push([...spin(x, z), quarter ? b : a, quarter ? a : b]); for (const f of part.fields ?? []) fields.push(f.map(([x, z]) => spin(x, z)));
    for (const [x, z] of part.hedges ?? []) hedges.push(spin(x, z)); for (const [a, b, c, d] of part.wire ?? []) wire.push([...spin(a, b), ...spin(c, d)]); for (const [x, z] of part.fires ?? []) fires.push(spin(x, z)); return n;
  };
  { const deck = <T>(l: readonly T[]) => { let d: T[] = []; return () => { if (!d.length) d = [...l]; return B.take(d); }; }, village = deck(VILLAGES), hamlet = deck(HAMLETS), works = deck(WORKS_PARTS), farm = deck(FARMS), rest = spots.map((p, i) => ({ ...p, vp: !!points[i].vp })).filter(p => p.site !== 'square' && p.site !== 'street' && p.site !== 'village').sort((a, b) => +b.vp - +a.vp);
    rest.forEach((p, i) => { const share = Math.max(1, Math.floor((LIMITS.houses - 2 - houses.length) / (rest.length - i))); if (p.site === 'hill') { for (const s of [-1, 1]) for (const k of [-3.5, 0, 3.5]) hedges.push([p.x + s * 17, p.z + k]); wall([p.x - 8, p.z, 1.2, 8]); wall([p.x, p.z - 9, 8, 1.2]); wall([p.x + 8, p.z + 3, 1.2, 6]); return; } const big = p.vp && p.site === 'hamlet' && homes !== 'farms'; lay(big ? village() : p.site === 'works' ? works() : p.site === 'farm' ? farm() : hamlet(), p.x, p.z, Math.min(share, big ? 9 : 5)); });
    const sites: P[] = []; for (let k = 0, most = B.n(2, homes === 'town' ? 3 : 7); k < 220 && sites.length < most && houses.length < LIMITS.houses - 4; k++) { const x = 2 * Math.round(B.r(36 - X, X - 36) / 2), z = 2 * Math.round(B.r(34 - Z, Z - 34) / 2); if (toPoint(x, z) < 42 || toTown(x, z) < 24 || toHQ(x, z) < 46 || shore(x, z) < 22 || toPiece(x, z) < 30 || sites.some(s => len(s[0] - x, s[1] - z) < 60) || toRoad(x, z) > 44) continue; sites.push([x, z]); lay(farm(), x, z, 3); } }
  for (const c of used) for (const [e, o] of [[c.a, c.b], [c.b, c.a]]) { const l = len(e[0] - o[0], e[1] - o[1]), ux = (e[0] - o[0]) / l, uz = (e[1] - o[1]) / l, flat = Math.abs(ux) < Math.abs(uz); for (const s of [-1, 1]) wall([e[0] + ux * 5 - uz * s * 12, e[1] + uz * 5 + ux * s * 12, flat ? 8 : 1.2, flat ? 1.2 : 8]); } // sandbags to each side of a crossing

  // ---------- the country in between: each district has one use, and shows it ----------
  const F = dice(seed, 'land'), woods: number[][] = []; let left = LIMITS.woods; const solid = [...houses, ...blocks], boxGap = (x: number, z: number) => { let m = 999; for (const o of solid) m = Math.min(m, len(Math.max(0, Math.abs(o[0] - x) - o[2] / 2), Math.max(0, Math.abs(o[1] - z) - o[3] / 2))); return m; };
  const copse = (x: number, z: number, most: number) => { let R = Math.min(most, toRoad(x, z) - 4.5, toPoint(x, z) - 15, toHQ(x, z) - 24, boxGap(x, z) - 4.5, shore(x, z) - 3); for (const p of setpieces) R = Math.min(R, len(p.x - x, p.z - z) - PIECE_R[p.kind] - (p.kind === 'tower' ? 12 : 5)); R = Math.floor(R); if (R < 3 || 3.1416 * R * R > left) return; left -= 3.1416 * R * R; woods.push([Math.round(x), Math.round(z), R]); };
  const land = districts(F, country, W, H, toTown, height), ploughed = (poly: P[]) => poly.every((p, i) => { const q = poly[(i + 1) % poly.length]; return rim(...p) > 2 && [0, 0.33, 0.67].every(u => { const x = p[0] + (q[0] - p[0]) * u, z = p[1] + (q[1] - p[1]) * u; return shore(x, z) > 5 && toHQ(x, z) > 24; }); }) && !towns.some(t => inside(poly, t.x, t.z) || poly.some(p => apart(t.box, [p[0], p[1], 0, 0]) < 0)) && !solid.some(h => inside(poly, h[0], h[1]));
  const rows = (poly: P[], gap: number, chance: number, size: number) => poly.forEach((p, i) => { const q = poly[(i + 1) % poly.length], l = len(q[0] - p[0], q[1] - p[1]); if (F.chance(chance)) for (let t = 4; t < l - 3; t += gap) copse(p[0] + (q[0] - p[0]) * t / l, p[1] + (q[1] - p[1]) * t / l, size); });
  for (const d of [...land].sort((a, b) => +(b.use === 'forest') - +(a.use === 'forest'))) {
    const inner = shrunk(d, 0.92), tuft = (n: number, a: number, b: number) => { for (let i = 0; i < n; i++) { const [x, z] = spotIn(F, inner); grass.push([Math.round(x), Math.round(z), Math.round(F.r(a, b)), Math.round(F.r(a, b) * 0.8)]); } };
    if (d.use === 'crops') { for (const k of [0.92, 0.75, 0.58, 0.42]) { const f = shrunk(d, k); if (ploughed(f)) { fields.push(f); break; } } if (country === 'hedgerows') rows(d.edge, 8, 0.45, 3); }
    if (d.use === 'pasture') { rows(d.edge, country === 'hedgerows' ? 7 : 13, country === 'hedgerows' ? 0.7 : 0.35, 3); tuft(1, 6, 10); if (F.chance(0.5)) { const [x, z] = spotIn(F, inner); wall(F.chance(0.5) ? [x, z, F.r(8, 16), 1.2] : [x, z, 1.2, F.r(8, 16)]); } }
    if (d.use === 'orchard') { const xs = inner.map(p => p[0]), zs = inner.map(p => p[1]); for (let x = Math.min(...xs) + 6; x < Math.max(...xs); x += 11) for (let z = Math.min(...zs) + 6; z < Math.max(...zs); z += 11) if (inside(inner, x, z)) copse(x, z, 3); }
    if (d.use === 'forest') for (let i = 0; i < 16; i++) { const [x, z] = spotIn(F, inner); copse(x, z, F.r(7, 16)); } if (d.use === 'copses') for (let i = 0; i < 7; i++) { const [x, z] = spotIn(F, inner); copse(x, z, F.r(3, 8)); }
    if (d.use === 'meadow') tuft(4, 7, 14); if (d.use === 'bare') { tuft(1, 5, 9); const [x, z] = spotIn(F, inner); copse(x, z, 4); }
  }
  for (const f of flows) for (const [x, z] of f.line) if (F.chance(0.3) && rim(x, z) > 10) { const a = F.r(-1, 1), b = F.r(-1, 1), l = len(a, b) || 1, R = f.half + F.r(7, 11); copse(x + a / l * R, z + b / l * R, 4); } // trees along the water
  let mown = LIMITS.grass; const tall = grass.filter(([x, z, a, b]) => { const R = Math.max(a, b), area = 3.1416 * a * b; if (area > mown || toPoint(x, z) < R + 5 || toHQ(x, z) < R + 16 || rim(x, z) < 8 || toRoad(x, z) < Math.min(a, b) - 1 || shore(x, z) < 2 || boxGap(x, z) < 3) return false; mown -= area; return true; });
  const clear = fields.filter(f => f.every(([x, z]) => rim(x, z) > 2 && shore(x, z) > 5 && toHQ(x, z) > 24));

  // ---------- what the war left: most of it along the front, and around the stars ----------
  const G = dice(seed, 'war'), front = G.r(0.44, 0.62), battle = (): P => { for (let k = 0; k < 30; k++) { const p = somewhere(G, 14), d = (depth(...p) - front) * 7, s = G.chance(0.35) ? 1 : 1 / (1 + d * d * 4); if (G.chance(s)) return p; } return somewhere(G, 14); };
  const busy = (x: number, z: number, gap: number) => toRoad(x, z) < 3.2 || rim(x, z) < 6 || shore(x, z) < 3 || toPoint(x, z) < 8 || boxGap(x, z) < gap || walls.some(b => apart(b, [x, z, 0, 0]) < gap) || toPiece(x, z) < 3 || woods.some(w => len(w[0] - x, w[1] - z) < w[2] + 1) || toHQ(x, z) < 22, row = (x: number, z: number, upright: boolean) => { for (const k of [-3.5, 0, 3.5]) hedges.push(upright ? [x, z + k] : [x + k, z]); };
  for (const p of points) if (p.vp || G.chance(0.35)) row(p.x + G.pick([-1, 1]) * G.r(18, 26), p.z + G.r(-16, 16), G.chance(0.6)); for (let i = 0; i < 4; i++) row(...battle(), G.chance(0.7));
  const traps = hedges.map(([x, z]) => [r1(x), r1(z)]).filter(([x, z], i, all) => !busy(x, z, 2.8) && !all.slice(0, i).some(o => len(o[0] - x, o[1] - z) < 2.5)).slice(0, 48);
  for (let i = 0; i < 16; i++) { const [x, z] = battle().map(r1), l = G.r(7, 12); wire.push([x, z, r1(x - az * l + G.r(-2, 2)), r1(z + ax * l + G.r(-2, 2))]); } const strung = wire.filter(([a, b, c, d]) => [0, 0.25, 0.5, 0.75, 1].every(u => !busy(a + (c - a) * u, b + (d - b) * u, 1.5))).slice(0, 11);
  for (let i = 0; i < 9; i++) fires.push(battle().map(r1)); const burning = fires.filter(([x, z]) => !busy(x, z, 2)).slice(0, 8), craters: number[][] = []; for (let i = 0; i < 130; i++) { const [x, z] = battle().map(r1), k = r1(G.r(1, 2.4)); if (shore(x, z) > 3 && toHQ(x, z) > 20) craters.push([x, z, k]); }
  return rocky({ name: `Generated ${seed}`, w: W, h: H, green: true, supply: 0, /* the Allies get the truck, to make up for the strongpoints */ hq, points, hills, ...(flows.length ? { rivers: flows.map(({ line, half }) => ({ line, half })), bridges, fords, sand } : {}), woods, fields: clear, grass: tall, houses, buildings: [...blocks, ...walls], hedges: traps, roads: lines, wire: strung, fires: burning, craters, towers: [], setpieces }, seed);
}

/** What is wrong with a generated map, or null. The world is built from it, so this is what men and tanks would really find there. A lopsided map is fine */
export function flaw(M: MapDef): string | null {
  const stars = M.points.filter(p => p.vp).length; if (stars % 2 !== 1 || stars > 5) return 'an even number of stars, or too many'; if (M.points.length < Math.max(5, stars + 2)) return 'too few points';
  for (const k of ['tower', 'mortar', 'dump'] as const) if (!M.setpieces!.some(p => p.kind === k)) return `no room for a ${k}`;
  if (M.houses.length > LIMITS.houses) return 'too many houses'; if (M.houses.length < 8) return 'too few houses'; const w = new World(M); if (w.obs.length > LIMITS.obstacles) return 'too many obstacles';
  for (const c of [...(M.bridges ?? []), ...(M.fords ?? [])]) for (const [x, z] of [[c[0], c[1]], [c[2], c[3]]]) if (w.land(x, z) <= -0.2) return 'a crossing ends in the water';
  for (const h of w.houses) for (const x of [h.x0, h.x1]) for (const z of [h.z0, h.z1]) if (w.land(x, z) <= -0.3) return 'a house in the river';
  for (const r of [1.6, 1.3, 0.35]) for (const [t, h] of M.hq.entries()) for (const p of M.points) { const end = w.findPath(h.x + (t ? -12 : 12), h.z, p.x, p.z, r).at(-1)!; if (len(end.x - p.x, end.z - p.z) >= 3) return `no way to ${p.name}`; }
  return null;
}
/** this seed, or the next one after it that gives a good map */
export function goodSeed(seed: number, options: MapOptions = ANY_MAP) { for (let s = seed, k = 0; k < 200; k++, s = s % SEED_MAX + 1) if (!flaw(generate(s, options))) return s; throw new Error(`No good map near seed ${seed}`); }
