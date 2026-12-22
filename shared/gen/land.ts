// What the open country is used for. The map is cut into districts, each with one use, and the odds of each use follow from the kind of country,
// how close the nearest buildings are and how steep it is.
import { inside, len, nearer, r1, type Dice, type P } from './kit.ts';

export type Country = 'farmland' | 'hedgerows' | 'forest' | 'heath';
export const COUNTRIES: Country[] = ['farmland', 'hedgerows', 'forest', 'heath'];
export type Use = 'crops' | 'pasture' | 'orchard' | 'forest' | 'copses' | 'meadow' | 'bare';
/** how often each use comes up in each kind of country */
const ODDS: Record<Country, Record<Use, number>> = {
  farmland: { crops: 9, pasture: 3, orchard: 2, forest: 1.5, copses: 2, meadow: 2, bare: 1 },
  hedgerows: { crops: 5, pasture: 7, orchard: 3, forest: 1, copses: 2, meadow: 2, bare: 0 },
  forest: { crops: 2, pasture: 2, orchard: 0, forest: 9, copses: 4, meadow: 2, bare: 1 },
  heath: { crops: 1, pasture: 2, orchard: 0, forest: 1, copses: 4, meadow: 6, bare: 5 },
};
export interface District { x: number; z: number; use: Use; edge: P[] }

/** `close`: metres to the nearest settlement. `steep`: metres of hill at a spot */
export function districts(D: Dice, country: Country, W: number, H: number, close: (x: number, z: number) => number, steep: (x: number, z: number) => number): District[] {
  const size = D.r(52, 82), nx = Math.max(3, Math.round(W / size)), nz = Math.max(3, Math.round(H / size)), at: P[] = []; for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) at.push([((i + D.r(0.12, 0.88)) / nx - 0.5) * W, ((j + D.r(0.12, 0.88)) / nz - 0.5) * H]);
  return at.map((c, i) => {
    let edge: P[] = [[-W / 2, -H / 2], [W / 2, -H / 2], [W / 2, H / 2], [-W / 2, H / 2]]; at.forEach((o, k) => { if (k !== i && len(o[0] - c[0], o[1] - c[1]) < size * 3) edge = nearer(edge, c, o); });
    const odds = { ...ODDS[country] }, near = close(...c), up = steep(...c); if (near < 60) { odds.orchard *= 2.5; odds.pasture *= 1.5; odds.forest *= 0.3; } if (up > 4) { odds.crops *= 0.3; odds.forest = odds.forest * 2 + 1; odds.bare += 1; } return { x: c[0], z: c[1], use: D.odds(odds), edge };
  });
}
/** the district drawn in towards its middle: 1 is all of it */
export const shrunk = (d: District, k: number): P[] => { let x = 0, z = 0; for (const [a, b] of d.edge) { x += a / d.edge.length; z += b / d.edge.length; } return d.edge.map(([a, b]): P => [r1(x + (a - x) * k), r1(z + (b - z) * k)]); };
/** a random spot in a polygon */
export function spotIn(D: Dice, poly: P[]): P { const xs = poly.map(p => p[0]), zs = poly.map(p => p[1]), a = Math.min(...xs), b = Math.max(...xs), c = Math.min(...zs), d = Math.max(...zs); for (let i = 0; i < 30; i++) { const x = D.r(a, b), z = D.r(c, d); if (inside(poly, x, z)) return [x, z]; } return poly[0]; }
