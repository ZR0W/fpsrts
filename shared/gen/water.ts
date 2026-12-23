// Rivers, streams and lakes of a generated map, and the places where they can be crossed.
import { curve, len, onto, r1, sq, type Dice, type P } from './kit.ts';

export interface River { line: P[]; half: number; kind: 'river' | 'stream' | 'lake' }
/** a place for a bridge or ford, from bank to bank. `built` once a road uses it */
export interface Crossing { a: P; b: P; x: number; z: number; river: number; built: '' | 'bridge' | 'ford' }
/** dry: nothing. edge: along one side of the map. across: between the two bases. along: from base to base. branch: one with a stream or two running into it. streams: small ones, easy to cross. lake: a lake, perhaps with a stream */
export type Water = 'dry' | 'edge' | 'across' | 'along' | 'branch' | 'streams' | 'lake';

/** metres to the water's edge: negative in the water, and no more than `most` */
export function shoreOf(rivers: River[], most = 60) {
  const segs = rivers.flatMap(({ line, half }) => line.slice(1).map((q, i) => { const p = line[i]; return { p, q, half, x: (p[0] + q[0]) / 2, z: (p[1] + q[1]) / 2, R: len(q[0] - p[0], q[1] - p[1]) / 2 + half + most }; }));
  return (x: number, z: number) => { let m = most; for (const s of segs) if (Math.abs(x - s.x) < s.R && Math.abs(z - s.z) < s.R) m = Math.min(m, onto(x, z, s.p, s.q).d - s.half); return m; };
}

export function rivers(D: Dice, kind: Water, W: number, H: number, hq: { x: number; z: number }[]): River[] {
  const X = W / 2, Z = H / 2, out: River[] = [], [a, b] = hq, L = len(b.x - a.x, b.z - a.z), ax = (b.x - a.x) / L, az = (b.z - a.z) / L;
  const beyond = (x: number, z: number) => Math.abs(x) > X + 60 || Math.abs(z) > Z + 60;
  /** a winding line through (x, z), out over both edges of the map. one: only the way (dx, dz) points */
  const flow = (x: number, z: number, dx: number, dz: number, wild: number, one = false): P[] => {
    const l = len(dx, dz), ux = dx / l, uz = dz / l, way = (s: number) => { const p: P[] = []; for (let t = 62; t < 1200; t += 62) { const off = beyond(x + ux * s * t, z + uz * s * t) ? 0 : D.r(-wild, wild); p.push([r1(x + ux * s * t - uz * off), r1(z + uz * s * t + ux * off)]); if (beyond(x + ux * s * t, z + uz * s * t)) break; } return p; };
    return curve([...(one ? [] : way(-1).reverse()), [r1(x), r1(z)], ...way(1)], 5);
  };
  const clear = (v: River) => { const s = shoreOf([v]); return hq.every(h => s(h.x, h.z) >= 27); };
  const tryFor = (make: () => River) => { for (let k = 0; k < 24; k++) { const v = make(); if (clear(v)) { out.push(v); return; } } };
  const mid = (lo: number, hi: number, side = 0): P => { const u = D.r(lo, hi); return [a.x + (b.x - a.x) * u - az * side, a.z + (b.z - a.z) * u + ax * side]; };
  const across = (half: number, lo = 0.36, hi = 0.64) => tryFor(() => { const [x, z] = mid(lo, hi), k = D.r(-0.75, 0.75); return { half: r1(half), kind: 'river', line: flow(x, z, -az + ax * k, ax + az * k, 24) }; });
  const stream = () => tryFor(() => { const into = out[0], half = r1(D.r(2.6, 3.8)); if (into) { const inner = into.line.filter(([x, z]) => Math.abs(x) < X * 0.7 && Math.abs(z) < Z * 0.7), p = D.pick(inner.length ? inner : into.line); return { half, kind: 'stream', line: flow(p[0], p[1], D.r(-1, 1) || 1, D.r(-1, 1), 20, true) }; } return { half, kind: 'stream', line: flow(D.r(-0.5, 0.5) * X, D.r(-0.5, 0.5) * Z, D.r(-1, 1) || 1, D.r(-1, 1), 26) }; });
  if (kind === 'across') { across(D.r(6, 10)); if (D.chance(0.25)) stream(); }
  if (kind === 'along') tryFor(() => { const [x, z] = mid(0.4, 0.6, D.pick([-1, 1]) * D.r(34, 70)), k = D.r(-0.3, 0.3); return { half: r1(D.r(5, 8)), kind: 'river', line: flow(x, z, ax - az * k, az + ax * k, 22) }; });
  if (kind === 'edge') tryFor(() => { const s = D.pick([-1, 1]), tilt = D.r(-0.12, 0.12); return { half: r1(D.r(8, 14)), kind: 'river', line: flow(0, s * (Z - D.r(14, 34)), 1, tilt, 12) }; });
  if (kind === 'branch') { D.chance(0.6) ? across(D.r(6, 9)) : tryFor(() => ({ half: r1(D.r(5, 8)), kind: 'river', line: flow(D.r(-0.4, 0.4) * X, D.r(-0.4, 0.4) * Z, D.r(-1, 1) || 1, D.r(-1, 1), 26) })); stream(); if (D.chance(0.5)) stream(); }
  if (kind === 'streams') { const n = D.n(2, 3); tryFor(() => { const [x, z] = mid(0.3, 0.7), k = D.r(-1, 1); return { half: r1(D.r(2.8, 4)), kind: 'stream', line: flow(x, z, -az + ax * k, ax + az * k, 28) }; }); for (let i = 1; i < n; i++) stream(); }
  if (kind === 'lake') {
    for (let i = 0, n = D.n(1, 2); i < n; i++) tryFor(() => { const [x, z] = mid(0.25, 0.75, D.r(-90, 90)), dx = D.r(-1, 1), dz = D.r(-1, 1), l = len(dx, dz) || 1, k = D.r(6, 16); return { half: r1(D.r(13, 22)), kind: 'lake', line: [[r1(x - dx / l * k), r1(z - dz / l * k)], [r1(x + D.r(-4, 4)), r1(z + D.r(-4, 4))], [r1(x + dx / l * k), r1(z + dz / l * k)]] }; });
    if (out.length && D.chance(0.6)) stream();
  }
  return out;
}

/** every place where a road could cross, straight over and with dry ground at both ends */
export function crossings(list: River[], W: number, H: number, hq: { x: number; z: number }[]): Crossing[] {
  const out: Crossing[] = [], shore = shoreOf(list);
  list.forEach((v, river) => {
    if (v.kind === 'lake') return; const R = v.half + 8.5; let last = -Infinity, way = 0;
    for (let i = 1; i < v.line.length - 1; i++) {
      const [x, z] = v.line[i], p = v.line[i - 1], q = v.line[i + 1], l = len(q[0] - p[0], q[1] - p[1]) || 1, nx = (q[1] - p[1]) / l, nz = -(q[0] - p[0]) / l; way += len(x - p[0], z - p[1]); if (way - last < 30) continue;
      const a: P = [r1(x - nx * R), r1(z - nz * R)], b: P = [r1(x + nx * R), r1(z + nz * R)];
      if ([a, b].every(([ex, ez]) => Math.abs(ex) < W / 2 - 14 && Math.abs(ez) < H / 2 - 14 && shore(ex, ez) > 6.5 && hq.every(h => sq(h.x - ex) + sq(h.z - ez) > 900))) { out.push({ a, b, x, z, river, built: '' }); last = way; }
    }
  });
  return out;
}
