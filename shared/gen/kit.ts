// Tools for the map generator: random streams, smooth noise and a little geometry.
// Only + - * / and Math.sqrt, never sin, cos, pow or hypot: those may differ between browsers, and everybody must get the same map.
import { clamp, mulberry } from '../defs.ts';

export type P = [number, number];
/** Random numbers for one stage of the generator. Each stage has its own, so that a change to one does not reshuffle the others */
export function dice(seed: number, stage: string) {
  let h = Math.imul(seed ^ 0x5bd1e995, 2654435761); for (let i = 0; i < stage.length; i++) { h = Math.imul(h ^ stage.charCodeAt(i), 16777619); h ^= h >>> 15; }
  const rnd = mulberry(h), r = (a: number, b: number) => a + rnd() * (b - a);
  return {
    rnd, r, /** a whole number from a to b */ n: (a: number, b: number) => Math.floor(r(a, b + 1)), chance: (p: number) => rnd() < p, pick: <T>(l: readonly T[]) => l[Math.floor(rnd() * l.length)], take: <T>(l: T[]) => l.splice(Math.floor(rnd() * l.length), 1)[0],
    /** one of the keys, as often as its weight says */
    odds: <K extends string>(w: Partial<Record<K, number>>): K => { const all = Object.entries(w) as [K, number][]; let sum = 0; for (const [, v] of all) sum += v; let x = rnd() * sum; for (const [k, v] of all) if ((x -= v) < 0) return k; return all[all.length - 1][0]; },
  };
}
export type Dice = ReturnType<typeof dice>;

export const sq = (v: number) => v * v, len = (x: number, z: number) => Math.sqrt(x * x + z * z), r1 = (v: number) => Math.round(v * 10) / 10 || 0;
const ease = (u: number) => u * u * (3 - 2 * u);
/** smooth random hills and hollows, 0 to 1, about `size` metres across */
export function noise(seed: number, size: number) {
  const at = (i: number, j: number) => { let n = Math.imul(i, 374761393) + Math.imul(j, 668265263) + Math.imul(seed, 1442695041); n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };
  return (x: number, z: number) => { x /= size; z /= size; const i = Math.floor(x), j = Math.floor(z), u = ease(x - i), v = ease(z - j), a = at(i, j), b = at(i, j + 1); return (a + (at(i + 1, j) - a) * u) * (1 - v) + (b + (at(i + 1, j + 1) - b) * u) * v; };
}

/** the spot on a line nearest to (x, z), and how far that is */
export function onto(x: number, z: number, a: number[], b: number[]) { const ux = b[0] - a[0], uz = b[1] - a[1], t = clamp(((x - a[0]) * ux + (z - a[1]) * uz) / (ux * ux + uz * uz || 1), 0, 1), px = a[0] + ux * t, pz = a[1] + uz * t; return { x: px, z: pz, t, d: len(x - px, z - pz) }; }
export const toPath = (x: number, z: number, line: number[][]) => { let m = Infinity; for (let i = 1; i < line.length; i++) m = Math.min(m, onto(x, z, line[i - 1], line[i]).d); return m; };
/** the gap between two upright boxes [x, z, width, depth]; negative if they overlap */
export const apart = (a: number[], b: number[]) => Math.max(Math.abs(a[0] - b[0]) - (a[2] + b[2]) / 2, Math.abs(a[1] - b[1]) - (a[3] + b[3]) / 2);
/** the gap between a line and an upright box: sampled every metre, which is close enough here */
export function toBox(line: number[][], [x, z, w, d]: number[], most = 12) {
  let m = Infinity; const R = w / 2 + d / 2 + most;
  for (let i = 1; i < line.length; i++) { const a = line[i - 1], b = line[i]; if (onto(x, z, a, b).d > R) continue; const n = Math.ceil(len(b[0] - a[0], b[1] - a[1])) || 1; for (let k = 0; k <= n; k++) { const px = a[0] + (b[0] - a[0]) * k / n, pz = a[1] + (b[1] - a[1]) * k / n; m = Math.min(m, len(Math.max(0, Math.abs(px - x) - w / 2), Math.max(0, Math.abs(pz - z) - d / 2))); } }
  return m;
}
/** a smooth curve through the points (Catmull-Rom), k steps between each two */
export function curve(p: P[], k: number) {
  const out: P[] = [], q = (i: number) => p[clamp(i, 0, p.length - 1)];
  for (let i = 0; i < p.length - 1; i++) for (let s = 0; s < k; s++) { const t = s / k, a = q(i - 1), b = q(i), c = q(i + 1), d = q(i + 2), at = (n: 0 | 1) => r1(0.5 * (2 * b[n] + (c[n] - a[n]) * t + (2 * a[n] - 5 * b[n] + 4 * c[n] - d[n]) * t * t + (3 * b[n] - a[n] - 3 * c[n] + d[n]) * t * t * t)); out.push([at(0), at(1)]); }
  out.push(p[p.length - 1]); return out;
}
/** leaves out the points that are within `tol` metres of the line without them (Douglas-Peucker) */
export function simpler(p: P[], tol: number): P[] {
  if (p.length < 3) return p; let far = 0, at = 0; for (let i = 1; i < p.length - 1; i++) { const { d } = onto(p[i][0], p[i][1], p[0], p[p.length - 1]); if (d > far) { far = d; at = i; } }
  if (far <= tol && len(p[0][0] - p[p.length - 1][0], p[0][1] - p[p.length - 1][1]) > 0) return [p[0], p[p.length - 1]]; return [...simpler(p.slice(0, at + 1), tol).slice(0, -1), ...simpler(p.slice(at), tol)];
}
/** cuts off the part of a polygon that is nearer to b than to a */
export function nearer(poly: P[], a: P, b: P): P[] {
  const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2, nx = b[0] - a[0], nz = b[1] - a[1], side = (p: P) => (p[0] - mx) * nx + (p[1] - mz) * nz, out: P[] = [];
  for (let i = 0; i < poly.length; i++) { const p = poly[i], q = poly[(i + 1) % poly.length], s = side(p), t = side(q); if (s <= 0) out.push(p); if ((s < 0 && t > 0) || (s > 0 && t < 0)) { const u = s / (s - t); out.push([p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u]); } }
  return out;
}
export const inside = (poly: P[], x: number, z: number) => { let yes = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [a, b] = poly[i], [c, d] = poly[j]; if ((b > z) !== (d > z) && x < (c - a) * (z - b) / (d - b) + a) yes = !yes; } return yes; };
/** the eight ways to lay a part down: turned by quarters, and mirrored */
export const turned = (k: number, x: number, z: number): P => { const a = k & 1 ? -x : x, b = k & 2 ? -z : z; return k & 4 ? [b, a] : [a, b]; };
