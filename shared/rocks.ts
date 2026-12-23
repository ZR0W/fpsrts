// Boulders for a map with hills: outcrops on steep flanks and crests, in clusters strung along the slope, never anywhere that
// a road, a point, a house, a crossing or a set piece needs. Works on any finished MapDef. Plain arithmetic only, no sin or
// cos, so every browser gets the same ones.
import { mulberry } from './defs.ts';
import type { MapDef } from './map.ts';
import { PIECE_R, terrainOf } from './world.ts';

/** Metres kept free between a rock and anything else, so that a tank (3.2 m wide) can always pass between the two */
const PASS = 3.8;
/** one outcrop to so many square metres of map, at most; and metres between two */
const EACH = 3000, BETWEEN = 15;
/** ground this steep (metres up for each metre) can have rocks, and from STEEP on always wants them */
const SLOPING = 0.15, STEEP = 0.4;

const len = (x: number, z: number) => Math.sqrt(x * x + z * z), r1 = (v: number) => Math.round(v * 10) / 10 || 0;
const toLine = (x: number, z: number, line: number[][]) => { let m = Infinity; for (let i = 1; i < line.length; i++) { const [a, b] = line[i - 1], ux = line[i][0] - a, uz = line[i][1] - b, t = Math.max(0, Math.min(1, ((x - a) * ux + (z - b) * uz) / (ux * ux + uz * uz || 1))); m = Math.min(m, len(x - a - ux * t, z - b - uz * t)); } return m; };
const toBox = (x: number, z: number, [a, b, w, d]: number[]) => len(Math.max(0, Math.abs(x - a) - w / 2), Math.max(0, Math.abs(z - b) - d / 2));
const inside = (x: number, z: number, f: number[][]) => { let odd = false; for (let i = 0, j = f.length - 1; i < f.length; j = i++) if (f[i][1] > z !== f[j][1] > z && x < (f[j][0] - f[i][0]) * (z - f[i][1]) / (f[j][1] - f[i][1]) + f[i][0]) odd = !odd; return odd; };

/** may a rock of radius `r` lie here? */
export function rockFits(M: MapDef, x: number, z: number, r: number) {
  const gap = r + PASS, off = (l: number[]) => len(l[0] - x, l[1] - z);
  return Math.abs(x) < M.w / 2 - gap && Math.abs(z) < M.h / 2 - gap && M.hq.every(h => len(h.x - x, h.z - z) > h.r + gap) && M.points.every(p => len(p.x - x, p.z - z) > 12 + r)
    && M.roads.every(l => toLine(x, z, l) > gap + 0.5) && (M.rivers ?? []).every(v => toLine(x, z, v.line) > v.half + gap) && [...(M.bridges ?? []), ...(M.fords ?? [])].every(c => toLine(x, z, [[c[0], c[1]], [c[2], c[3]]]) > c[4] + gap + 4)
    && M.houses.every(b => toBox(x, z, b) > gap) && M.buildings.every(b => toBox(x, z, b) > gap) && (M.setpieces ?? []).every(p => len(p.x - x, p.z - z) > PIECE_R[p.kind] + gap + 2) && M.hedges.every(l => off(l) > gap) && M.fires.every(l => off(l) > gap) && M.towers.every(l => off(l) > gap + 2)
    && M.wire.every(([a, b, c, d]) => toLine(x, z, [[a, b], [c, d]]) > gap) && (M.woods ?? []).every(w => { const m = off(w) - w[2]; return m > gap || m < -r; }) && !(M.fields ?? []).some(f => inside(x, z, f));
}

/** [x, z, radius, height] of every rock */
export function scatterRocks(M: MapDef, seed: number): number[][] {
  if (!M.hills?.length) return []; const rnd = mulberry(Math.imul(seed, 40503) ^ 0x0c4a6), r = (a: number, b: number) => a + rnd() * (b - a), { h: land, nx } = terrainOf(M), nz = land.length / nx;
  const y = (x: number, z: number) => land[Math.max(0, Math.min(nx - 1, Math.round((x + M.w / 2) / 2))) + Math.max(0, Math.min(nz - 1, Math.round((z + M.h / 2) / 2))) * nx];
  const out: number[][] = [], area = M.w * M.h, most = Math.round(area / EACH), sites: number[][] = [];
  for (let k = Math.round(area / 25); k > 0 && sites.length < most; k--) {
    const x = r(-M.w / 2, M.w / 2), z = r(-M.h / 2, M.h / 2), luck = rnd(), gx = (y(x + 4, z) - y(x - 4, z)) / 8, gz = (y(x, z + 4) - y(x, z - 4)) / 8, slope = len(gx, gz), top = y(x, z);
    const crest = top > 3 && top - (y(x + 12, z) + y(x - 12, z) + y(x, z + 12) + y(x, z - 12)) / 4 > 1.1; if (luck > (slope - SLOPING) / (STEEP - SLOPING) && !(crest && luck < 0.5)) continue; if (sites.some(s => len(s[0] - x, s[1] - z) < BETWEEN)) continue;
    // along the slope, so that an outcrop is a ledge to lie behind; on a crest any way will do
    const ux = slope > 0.05 ? -gz / slope : 1, uz = slope > 0.05 ? gx / slope : 0, mine: number[][] = []; let at = 0, last = 0;
    for (let i = 0, n = 2 + Math.floor(rnd() * 4); i < n; i++) {
      const big = !i || rnd() < 0.3, R = r1(big ? r(1.3, 2.5) : r(0.6, 1.2)), H = r1(big && rnd() < 0.7 ? Math.min(3.4, Math.max(1.9, R * r(1, 1.5))) : Math.min(1.2, R * r(0.65, 1) + 0.3)), side = i % 2 ? 1 : -1;
      at = i < 2 ? (last + R) * 0.85 * side * Math.min(1, i) : -at + side * R * 0.8; last = R; const off = r(-0.9, 0.9), px = r1(x + ux * at - uz * off), pz = r1(z + uz * at + ux * off); if (rockFits(M, px, pz, R) && y(px, pz) > 0.3) mine.push([px, pz, R, H]); else if (!i) break;
    }
    if (mine.length) { sites.push([x, z]); out.push(...mine); }
  }
  return out;
}
/** lays the rocks on a finished map and returns it */
export function rocky(M: MapDef, seed: number): MapDef { M.rocks = scatterRocks(M, seed); return M; }
