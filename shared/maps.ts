// Every map the host can choose in the lobby. A new hand-made map needs one line in MAPS; generated ones come from a seed.
import { BERTAS_LOG } from './bertas-log.ts';
import { CROSSROADS, type MapDef } from './map.ts';
import { generate } from './mapgen.ts';
import { TWO_BRIDGES } from './two-bridges.ts';

export const MAPS = { crossroads: CROSSROADS, bertas: BERTAS_LOG, twobridges: TWO_BRIDGES } satisfies Record<string, MapDef>;
export type MapKey = keyof typeof MAPS | 'generated';
export const MAP_KEYS: MapKey[] = [...Object.keys(MAPS) as (keyof typeof MAPS)[], 'generated'];
export const MAP_NAME: Record<MapKey, string> = { crossroads: CROSSROADS.name, bertas: BERTAS_LOG.name, twobridges: TWO_BRIDGES.name, generated: 'Generated' };
export const MAP_ABOUT: Record<MapKey, string> = { crossroads: 'hills and farms, equal sides', bertas: 'river village, unequal sides', twobridges: 'canyon, open ground and a city, unequal sides', generated: 'new for every seed' };
let last: { seed: number; map: MapDef } | null = null;
/** the seed only matters for a generated map */
export function mapOf(key: MapKey, seed: number): MapDef { if (key !== 'generated') return MAPS[key]; if (last?.seed !== seed) last = { seed, map: generate(seed) }; return last.map; }
