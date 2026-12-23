// Where every tree of a map's woods stands. The server and every browser work it out from the map and get the same ones, so
// the trunk on screen is the trunk that stops you: plain arithmetic only, no sin or cos.
import { mulberry } from './defs.ts';
import type { MapDef } from './map.ts';

/** the trunk of a tree of size 1: how thick, and how high up to its lowest leaves */
export const TRUNK = { r: 0.27, h: 3.7 };
/** Metres between two trunks, and from a trunk to anything else solid, so that a man always fits through. The computer's men count on it: they step round trunks without looking for a route */
const APART = 1.9, ASIDE = 0.8;
/** trees outgrow this grid of squares at one to a square */
const SQUARE = 3;

/** [x, z, size] of every tree. `inWood`: what the ground says, which leaves out rivers, houses and set pieces; `free`: is there room for something this wide? */
export function treesOf(map: MapDef, inWood: (x: number, z: number) => boolean, free: (x: number, z: number, r: number) => boolean) {
  const rnd = mulberry(4711), hx = map.w / 2, hz = map.h / 2, nx = Math.ceil(map.w / SQUARE), nz = Math.ceil(map.h / SQUARE), at = new Map<number, number[]>(), todo = new Set<number>();
  for (const [x, z, r] of map.woods ?? []) for (let j = Math.max(0, Math.floor((z - r + hz) / SQUARE)); j < nz && j * SQUARE - hz < z + r; j++) for (let i = Math.max(0, Math.floor((x - r + hx) / SQUARE)); i < nx && i * SQUARE - hx < x + r; i++) todo.add(i + j * nx);
  const crowded = (c: number, x: number, z: number) => { for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const t = at.get(c + i + j * nx); if (t && (t[0] - x) * (t[0] - x) + (t[1] - z) * (t[1] - z) < APART * APART) return true; } return false; };
  for (const c of todo) {
    if (rnd() > 0.86) continue; const i = c % nx, j = (c - i) / nx;
    for (let k = 0; k < 4; k++) {
      const x = Math.round(((i + rnd()) * SQUARE - hx) * 100) / 100, z = Math.round(((j + rnd()) * SQUARE - hz) * 100) / 100, size = Math.round((0.75 + rnd() * 0.5) * 100) / 100;
      if (!inWood(x, z) || !map.woods!.some(w => (w[0] - x) * (w[0] - x) + (w[1] - z) * (w[1] - z) < (w[2] - 0.6) * (w[2] - 0.6)) || crowded(c, x, z) || !free(x, z, TRUNK.r * size + ASIDE)) continue;
      at.set(c, [x, z, size]); break;
    }
  }
  return [...at.values()];
}
