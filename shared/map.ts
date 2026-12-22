// Map data. A new map is another MapDef: heights, the path grid, the ground and the props are all built from it.
import type { PieceKind } from './defs.ts';

export interface PointDef { x: number; z: number; name: string; vp?: boolean }
/** a static emplacement of the Axis, open to the east. See config/setpieces.ts */
export interface SetPieceDef { kind: PieceKind; x: number; z: number }
export interface MapDef {
  name: string; w: number; h: number;
  hq: { x: number; z: number; r: number }[];
  points: PointDef[];
  /** smooth hills [x, z, rx, rz, height]. The ground is levelled around HQs, points and houses. None: a flat map */
  hills?: number[][];
  /** houses you can walk into and blow apart [x, z, width, depth, height, kind]. The kind is a place in BUILDING_KEYS (buildings.ts) and only changes how it looks; without one it is a plain house. Odd centres, so the doors line up with the path grid */
  houses: number[][];
  /** solid blocks [x, z, width, depth, height]; height < 2.5 is a low wall: blocks movement, not sight, gives cover, and can be destroyed */
  buildings: number[][];
  /** tall-grass ellipses [x, z, rx, rz]: cover, hard to see through, and slow going */
  grass: number[][];
  /** tank traps [x, z] */
  hedges: number[][];
  /** lines of [x, z] points, 4 m wide: quick going */
  roads: number[][][];
  /** water men can wade, slowly and in the open, and vehicles only cross on a bridge or at a ford: the middle line as [x, z] points, and half the width */
  rivers?: { line: number[][]; half: number }[];
  /** crossings [x0, z0, x1, z1, half width], from bank to bank. A bridge can be destroyed (see BRIDGE). A ford is shallow water: slow going */
  bridges?: number[][]; fords?: number[][];
  /** circles of trees [x, z, radius]: hard to see into, cover for men, closed to vehicles */
  woods?: number[][];
  /** the side that gets a supply truck now and then (see SUPPLY) */
  supply?: 0 | 1;
  setpieces?: SetPieceDef[];
  /** ellipses of sand [x, z, rx, rz]: slow going */
  sand?: number[][];
  /** scenery only: ploughed fields (polygons), green country instead of dust, telephone poles along the middle */
  fields?: number[][][]; green?: boolean; poles?: boolean;
  /** scenery only */
  wire: number[][]; fires: number[][]; craters: number[][]; towers: number[][];
}

/** the maps the host can choose from are listed in shared/maps.ts */

/** the west half is written out; the east half is the same turned by 180°, so neither side has an advantage */
const both = (list: number[][], pairs = 1) => list.flatMap(v => [v, v.map((n, i) => (i < pairs * 2 ? -n || 0 : n))]);

const hedges: number[][] = [];
for (const z of [-21, -17.5, -14]) hedges.push([-48, z]);
for (const x of [-9, -5.5, 5.5, 9]) hedges.push([x, -60]);
for (const z of [46, 49.5, 53]) hedges.push([-72, z]);
for (const z of [-84, -80.5, -77]) hedges.push([-72, z]);
for (const z of [-9, -5.5, 5.5, 9]) hedges.push([-118, z]);
const craters: number[][] = [];
{ let a = 99; const r = () => { a = (a * 16807) % 2147483647; return a / 2147483647; }; for (let i = 0; i < 190; i++) craters.push([(r() - 0.5) * 340, (r() - 0.5) * 235, 1 + r() * 2.2]); }

export const CROSSROADS: MapDef = {
  name: 'Crossroads', w: 380, h: 260, poles: true,
  hq: [{ x: -168, z: 0, r: 18 }, { x: 168, z: 0, r: 18 }],
  points: [
    { x: 0, z: 0, name: 'Crossroads', vp: true }, { x: 0, z: -88, name: 'Quarry', vp: true }, { x: 0, z: 88, name: 'Chapel', vp: true },
    { x: -95, z: -60, name: 'Farm' }, { x: 95, z: 60, name: 'Depot' }, { x: -95, z: 60, name: 'Mill' }, { x: 95, z: -60, name: 'Orchard' },
    { x: -62, z: -8, name: 'West ridge' }, { x: 62, z: 8, name: 'East ridge' }, { x: -48, z: -100, name: 'Sawmill' }, { x: 48, z: 100, name: 'Rail yard' },
  ],
  hills: both([
    [-62, -8, 40, 54, 4.5], [-30, -48, 34, 30, 7], [-34, 56, 38, 34, 8], [-118, -98, 50, 36, 10], [-128, 92, 46, 40, 11], [-128, -34, 30, 26, 5], [-118, 28, 28, 24, 4], [0, -94, 46, 42, 6], [-62, 108, 34, 26, 6],
  ]),
  houses: both([
    [-17, -15, 12, 10, 3.4], [-19, 15, 10, 8, 3.2], [-3, -27, 10, 8, 3.2], [-35, 1, 8, 10, 3.2],
    [-15, -97, 12, 8, 3.2], [15, -81, 8, 8, 3.2], [-107, -71, 12, 10, 3.4], [-83, -49, 8, 8, 3.2], [-107, 49, 10, 8, 3.2], [-83, 71, 10, 8, 3.2],
    [-61, -25, 8, 8, 3.2], [-59, -111, 10, 8, 3.2], [-141, -31, 8, 8, 3.2], [-137, 37, 10, 8, 3.2],
  ]),
  buildings: both([
    [-181, 0, 8, 14, 6],
    [-8, 11, 8, 1.2, 1.15], [-11, -3, 1.2, 8, 1.15], [-28, -30, 1.2, 12, 1.15], [-30, 24, 12, 1.2, 1.15], [-12, -76, 12, 1.2, 1.15], [12, -98, 1.2, 10, 1.15],
    [-82, -66, 1.2, 12, 1.15], [-96, -44, 12, 1.2, 1.15], [-82, 54, 1.2, 12, 1.15], [-100, 74, 12, 1.2, 1.15], [-50, -4, 1.2, 16, 1.15], [-54, 12, 10, 1.2, 1.15],
    [-36, -94, 1.2, 12, 1.15], [-44, -84, 10, 1.2, 1.15], [-40, 70, 12, 1.2, 1.15], [-24, 88, 1.2, 12, 1.15], [-44, 38, 1.2, 10, 1.15], [-132, 4, 1.2, 14, 1.15], [-90, 0, 1.2, 12, 1.15],
  ]),
  grass: both([
    [-40, -26, 13, 9], [-48, 22, 14, 9], [-18, -54, 14, 10], [-14, 42, 12, 10], [-72, -38, 11, 8], [-74, 30, 13, 10], [-30, -78, 11, 8], [-30, 104, 14, 9], [-60, 62, 13, 10], [-66, -62, 12, 9],
    [-112, -40, 12, 9], [-118, 74, 13, 10], [-124, -78, 16, 11], [-88, 96, 16, 10], [-90, -104, 15, 9], [-148, -62, 14, 12], [-150, 64, 14, 12], [-108, 8, 10, 14], [-146, 20, 9, 8], [-16, -114, 12, 7], [-2, 58, 12, 7], [-76, 4, 8, 11], [-148, 108, 16, 10],
  ]),
  hedges: both(hedges),
  roads: [
    [[-168, 0], [-120, -46], [-95, -60], [-48, -100], [0, -88], [50, -70], [95, -60], [130, -40], [168, 0]], [[-168, 0], [-130, 40], [-95, 60], [-50, 70], [0, 88], [48, 100], [95, 60], [120, 46], [168, 0]],
    [[-168, 0], [-100, -4], [-62, -8], [-26, 0], [0, 0], [26, 0], [62, 8], [100, 4], [168, 0]], [[0, -88], [4, -50], [0, 0], [-4, 50], [0, 88]], [[-95, -60], [-95, 60]], [[95, 60], [95, -60]],
  ],
  wire: both([[-34, -50, -22, -42], [-66, 40, -54, 46], [-8, -42, 8, -42], [-124, -58, -116, -50], [-104, 92, -92, 88], [-70, -118, -58, -120]], 2),
  fires: both([[-44, -44], [-26, 36], [-9, -36], [-74, -18], [-112, -56], [-86, 44], [-130, 60], [-24, -104]]),
  craters,
  towers: both([[-160, -90], [-160, 90], [-70, -122], [-20, 122]]),
};
