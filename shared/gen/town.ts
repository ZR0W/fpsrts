// Towns and villages: a plan of streets first, then buildings side by side along them, close together in the middle and thinner towards the edge.
import { BUILDINGS, kindNo, type BuildingKind } from '../buildings.ts';
import { apart, type Dice, type P } from './kit.ts';

export interface Town {
  x: number; z: number; big: boolean; /** straight streets on the 4 m lattice, the main one first */ streets: [P, P][];
  /** all of it [x, z, width, depth] */ box: number[]; /** how many buildings it wants */ homes: number;
}
/** What stands along the streets, by how far out it is: the middle, the rest, and the edge. `gap`: metres to the next one; `back`: metres from the middle of the street to the front; `skip`: empty plots.
 *  Another kind of building needs a row in shared/buildings.ts and a weight here */
export const PLOTS: { upTo: number; mix: Partial<Record<BuildingKind, number>>; gap: [number, number]; back: number; skip: number }[] = [
  { upTo: 0.45, mix: { townhouse: 6, shop: 3, hall: 0.6 }, gap: [1, 2], back: 5, skip: 0.04 },
  { upTo: 0.8, mix: { townhouse: 2, cottage: 4, shop: 1, works: 0.3 }, gap: [3, 7], back: 5, skip: 0.15 },
  { upTo: 9, mix: { cottage: 5, farmhouse: 2, barn: 1 }, gap: [6, 14], back: 6, skip: 0.3 },
];

/** lays out the streets. `ok`: may a street run here */
export function plan(D: Dice, x: number, z: number, homes: number, ok: (x: number, z: number) => boolean): Town {
  const big = homes > 16, flat = D.chance(0.5), at = (u: number, v: number): P => (flat ? [x + u, z + v] : [x + v, z + u]), four = (v: number) => 4 * Math.round(v / 4), streets: [P, P][] = [];
  /** from (u, v) as far as it can go, in steps of 4 m */
  const run = (u: number, v: number, along: boolean, want: number) => { let l = 0; const s = want < 0 ? -4 : 4; while (Math.abs(l) < Math.abs(want) && ok(...at(along ? u + l + s : u, along ? v : v + l + s))) l += s; return l; };
  const add = (u: number, v: number, along: boolean, lo: number, hi: number) => { const a = run(u, v, along, lo), b = run(u, v, along, hi); if (b - a >= 12) streets.push(along ? [at(u + a, v), at(u + b, v)] : [at(u, v + a), at(u, v + b)]); return [a, b]; };
  const reach = four(big ? D.r(30, 38) + homes * 0.9 : 12 + homes * D.r(1.8, 2.6)), [lo, hi] = add(0, 0, true, -four(reach * D.r(0.8, 1.1)), four(reach * D.r(0.8, 1.1)));
  if (big) {
    const side: number[][] = [[0, ...add(0, 0, false, -four(D.r(36, 60)), four(D.r(36, 60)))]]; for (const s of [-1, 1, -2, 2]) { const u = s * four(D.r(34, 42)); if (Math.abs(s) > 1 && D.chance(0.4)) continue; if (u > lo + 10 && u < hi - 10) side.push([u, ...add(u, 0, false, D.chance(0.85) ? -four(D.r(28, 56)) : 0, D.chance(0.85) ? four(D.r(28, 56)) : 0)]); }
    if (side.length > 1) for (const s of [-1, 1]) if (D.chance(0.8)) { const v = s * four(D.r(34, 40)), us = side.filter(q => (s < 0 ? q[1] <= v : q[2] >= v)).map(q => q[0]); if (us.length > 1) add(us[0], v, true, Math.min(...us) - us[0], Math.max(...us) - us[0]); } // a back lane between the side streets
  } else if (D.chance(0.65)) { const u = D.chance(0.5) ? 0 : four(D.r(lo, hi) * 0.5); add(u, 0, false, D.chance(0.7) ? -four(D.r(16, 28)) : 0, D.chance(0.7) ? four(D.r(16, 28)) : 0); }
  const xs = streets.flatMap(s => [s[0][0], s[1][0]]), zs = streets.flatMap(s => [s[0][1], s[1][1]]), x0 = Math.min(x, ...xs) - 14, x1 = Math.max(x, ...xs) + 14, z0 = Math.min(z, ...zs) - 14, z1 = Math.max(z, ...zs) + 14;
  return { x, z, big, streets, box: [(x0 + x1) / 2, (z0 + z1) / 2, x1 - x0, z1 - z0], homes };
}

const odd = (v: number) => 2 * Math.round((v - 1) / 2) + 1;
/** Fills the plots from the middle outwards. `put` places a building if it fits, and `wall` a garden wall. Returns how many there are */
export function build(D: Dice, T: Town, church: boolean, put: (h: number[]) => boolean, wall: (w: number[]) => void) {
  interface Row { a: P; along: boolean; dir: number; side: number; t: number; end: number; last: number[] | null }
  const rows: Row[] = []; let n = 0, holy = church;
  const start = () => { for (const [a, b] of T.streets) { // each side of each street, both ways from the spot nearest to the middle
    const along = a[1] === b[1], k = along ? 0 : 1, lo = Math.min(a[k], b[k]), hi = Math.max(a[k], b[k]), from = Math.min(hi, Math.max(lo, along ? T.x : T.z)), at: P = along ? [from, a[1]] : [a[0], from];
    for (const side of [-1, 1]) for (const dir of [-1, 1]) if ((dir > 0 ? hi - from : from - lo) > 6) rows.push({ a: at, along, dir, side, t: 0, end: dir > 0 ? hi - from : from - lo, last: null });
  } };
  const far = (r: Row) => { const u = r.a[0] + (r.along ? r.dir * r.t : r.side * 9), v = r.a[1] + (r.along ? r.side * 9 : r.dir * r.t); return Math.max(Math.abs(u - T.x), Math.abs(v - T.z)); }, size = Math.max(T.box[2], T.box[3]) / 2 - 14;
  for (const again of [false, true]) { start(); while (n < T.homes && rows.length) { // the second round fills the plots the first one left empty
    let r = rows[0]; for (const q of rows) if (far(q) < far(r)) r = q; const band = PLOTS.find(p => far(r) / size * (T.big ? 1 : 1.5) + (T.big ? 0 : 0.35) < p.upTo) ?? PLOTS[PLOTS.length - 1];
    const now = holy && r.t > 5, kind: BuildingKind = now ? 'church' : D.odds(band.mix), type = BUILDINGS[kind], [w, d] = D.pick(type.sizes); if (r.t + w / 2 > r.end + 4) { if (w > 10 && r.t + 5 < r.end + 4 && !now) { r.t += 0.5; continue; } rows.splice(rows.indexOf(r), 1); continue; }
    if (!now && !again && D.chance(band.skip)) { r.t += w; r.last = null; continue; }
    let off = odd(band.back + d / 2); if (off < band.back + d / 2) off += 2; const mid = r.t + w / 2, x = odd(r.along ? r.a[0] + r.dir * mid : r.a[0] + r.side * off), z = odd(r.along ? r.a[1] + r.side * off : r.a[1] + r.dir * mid), h = [x, z, r.along ? w : d, r.along ? d : w, Math.round(D.r(...type.tall) * 10) / 10, kindNo(kind)];
    if (!put(h)) { r.t += 2; r.last = null; continue; } n++; if (now) holy = false;
    if (r.last) { const gap = apart(h, r.last); if (gap > 7 && D.chance(0.55)) { const m = r.along ? [(h[0] + (h[0] > r.last[0] ? -h[2] : h[2]) / 2 + r.last[0] + (h[0] > r.last[0] ? r.last[2] : -r.last[2]) / 2) / 2, r.a[1] + r.side * 5.6, gap - 5, 1.2] : [r.a[0] + r.side * 5.6, (h[1] + (h[1] > r.last[1] ? -h[3] : h[3]) / 2 + r.last[1] + (h[1] > r.last[1] ? r.last[3] : -r.last[3]) / 2) / 2, 1.2, gap - 5]; wall(m); } } // a garden wall in the gap
    if (D.chance(T.big ? 0.3 : 0.4)) { const back = off + d / 2 + D.r(5, 9); wall(r.along ? [x, r.a[1] + r.side * back, w, 1.2] : [r.a[0] + r.side * back, z, 1.2, w]); }
    r.last = h; r.t = Math.abs((r.along ? x - r.a[0] : z - r.a[1])) + w / 2 + D.r(...band.gap);
  } }
  return n;
}
