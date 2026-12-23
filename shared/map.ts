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
  /** belts of barbed wire [x0, z0, x1, z1]: very slow to cross, except for a tank (see WIRE) */
  wire: number[][];
  /** boulders [x, z, radius, height]: they stop everything. Up to 1.2 m high men see and shoot over them and have cover; from about 1.8 m they also hide whoever is behind. shared/rocks.ts scatters them over the hills of a generated map */
  rocks?: number[][];
  /** burning heaps, solid and knee-high, and wooden towers on four solid legs that nobody can climb [x, z] */
  fires: number[][]; towers: number[][];
  /** scenery only */
  craters: number[][];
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
  wire: both([[-34, -50, -22, -42], [-66, 40, -54, 46], [-12, -42, -1, -42], [8, -42, 16, -42], [-127, -63, -119, -55], [-104, 92, -92, 88], [-70, -118, -58, -120]], 2),
  fires: both([[-44, -44], [-26, 36], [-9, -36], [-74, -18], [-112, -56], [-86, 44], [-130, 60], [-24, -104]]),
  craters,
  rocks: both([ // ledges on the flanks and tops of the hills
    [-115.4, 104.7, 2.5, 3.2], [-112.4, 103, 1.5, 1.2], [-118.4, 107.6, 0.9, 1], [-109.6, 102.5, 2.4, 2.8], [-121.3, 108.2, 1.1, 1.2], [-106.3, -95.2, 1.9, 1.2], [-103.9, -95.7, 1, 1.2], [-109.5, -94.6, 1, 1.1], [-102.2, -96.5, 1.3, 1.2], [-112.4, -93.9, 2.4, 3.3], [-98.9, 105.5, 1.8, 1.2], [-97.2, 104, 0.8, 1],
    [-28.8, -81.2, 2.5, 1.2], [-28.2, -78.1, 1.2, 1.2], [-132.2, 89.5, 1.6, 1.9], [-133.4, 91.1, 0.8, 1], [-60.8, -41.4, 2.2, 2.2], [-63.4, -40.5, 1, 1.1], [-57.9, -43.4, 1, 1.2], [-65.1, -40.1, 1.1, 1.1], [-56.9, -45.1, 0.9, 1], [-119.9, 15.7, 1.4, 1.9], [-122, 16.2, 1, 1.1], [-117.6, 14.4, 0.7, 0.9],
    [-122.9, 17, 0.8, 0.9], [-80.1, -99.8, 2.1, 2.9], [-80.5, -103.2, 1.9, 1.2], [-79.6, -95.8, 0.7, 0.9], [-161.5, 97.8, 2, 2.2], [-161.3, 100.1, 0.7, 0.8], [-124.7, 73.4, 1.4, 1.9], [-126.8, 73, 1.1, 1.2], [-50.4, 19.8, 1.7, 1.2], [-21, -53.1, 2.2, 3.2], [-23, -54.8, 0.9, 1.1], [-18.2, -51.1, 1, 1],
    [-144.2, 80.7, 1.3, 1.2], [-145.6, 81.8, 0.7, 0.9], [-142.6, 78.7, 1.1, 1.2], [-94.7, -109.6, 2.4, 2.9], [-96.9, -111.7, 1.2, 1.2], [-37.4, -36.8, 1.7, 1.2], [-35.2, -36.8, 0.9, 1], [-153.6, 66.8, 2, 2], [-156.6, 67, 1.2, 1.2], [-150.5, 65.1, 1, 1], [-157.4, -109.2, 1.4, 1.9], [-157.8, -106.9, 1.1, 1.2],
    [-155.6, -111.2, 0.6, 0.8], [-158.3, -105.7, 1, 1.1], [-118.3, -117.1, 1.5, 1.2], [-120.5, -115.5, 1.1, 1.1], [-115.5, -116.7, 0.7, 0.9], [-119.2, -25.1, 1.8, 1.2], [-117.1, -27, 1.4, 1.2], [-122.7, -24.2, 1, 1],
  ]),
  towers: both([[-160, -90], [-160, 90], [-70, -122], [-20, 122]]),
};
