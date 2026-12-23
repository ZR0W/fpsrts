// The kinds of buildings a map can have. A house in a MapDef names its kind by its place in BUILDING_KEYS, as the 6th number.
// To add one, add a row here and give it a weight in PLOTS (shared/gen/town.ts), or use it in a hand-made part (shared/gen/parts.ts).
export type BuildingKind = 'cottage' | 'farmhouse' | 'townhouse' | 'shop' | 'hall' | 'barn' | 'church' | 'works';
export interface BuildingType {
  name: string;
  /** [along the street, back from it] in metres, even numbers. The long side has the doors */
  sizes: [number, number][];
  /** height of its walls: from, to */
  tall: [number, number];
  /** colors to choose from */
  walls: number[]; roofs: number[];
  /** height of the roof, next to an ordinary one */
  pitch: number; chimneys: number;
}
export const BUILDINGS: Record<BuildingKind, BuildingType> = {
  cottage: { name: 'Cottage', sizes: [[8, 8], [10, 8]], tall: [3.2, 3.2], walls: [0xc9bda2, 0xb9ac93, 0xd2c6a8], roofs: [0x7a4636, 0x8a6a45, 0x6b5a48], pitch: 1.1, chimneys: 1 },
  farmhouse: { name: 'Farmhouse', sizes: [[12, 8], [12, 10]], tall: [3.4, 3.6], walls: [0xb7a88a, 0xa89e8a], roofs: [0x7a4636, 0x5d5f5a], pitch: 1.3, chimneys: 2 },
  townhouse: { name: 'Town house', sizes: [[8, 8], [10, 8], [10, 10]], tall: [4.6, 5.6], walls: [0xc2b08c, 0xb58f76, 0xa9a08e, 0xcabf9f, 0x9f8f80], roofs: [0x5d5f5a, 0x7a4636, 0x4f5358], pitch: 1.2, chimneys: 2 },
  shop: { name: 'Shop', sizes: [[10, 8], [12, 8]], tall: [3.8, 4.4], walls: [0xa5806a, 0xb9a273, 0x8f9a8c], roofs: [0x5d5f5a, 0x6b5a48], pitch: 0.8, chimneys: 1 },
  hall: { name: 'Hall', sizes: [[16, 10], [18, 10]], tall: [5, 5.6], walls: [0xc7bb9f, 0xb0a48c], roofs: [0x4f5358, 0x7a4636], pitch: 1.6, chimneys: 2 },
  barn: { name: 'Barn', sizes: [[16, 10], [20, 10]], tall: [4.4, 4.8], walls: [0x6f5a43, 0x7b5140, 0x857560], roofs: [0x6b5a48, 0x4f5358], pitch: 1.7, chimneys: 0 },
  church: { name: 'Church', sizes: [[16, 10]], tall: [5.6, 5.6], walls: [0xaaa496], roofs: [0x4f5358], pitch: 2.1, chimneys: 0 },
  works: { name: 'Workshop', sizes: [[18, 12], [20, 12]], tall: [4.8, 5.4], walls: [0x8d5a48, 0x94685a, 0x857d72], roofs: [0x4f5358, 0x565049], pitch: 0.6, chimneys: 1 },
};
export const BUILDING_KEYS = Object.keys(BUILDINGS) as BuildingKind[];
/** the number that stands for a kind in a MapDef */
export const kindNo = (k: BuildingKind) => BUILDING_KEYS.indexOf(k);
/** how many pieces of wall a house is made of, each one an obstacle: see World.house() */
export function panels(w: number, d: number) {
  const run = (l: number) => (l < 2.4 ? 1 : 2 * Math.max(1, Math.round(l / 5)) + 1), long = Math.max(w, d), side = Math.min(w, d); return 4 * run((long - 2.2) / 2) + 2 * run(side);
}
