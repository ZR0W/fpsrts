// Every map the host can choose in the lobby. A new hand-made map needs one line in MAPS; generated ones come from a seed.
import { BERTAS_LOG } from './bertas-log.ts';
import { CROSSROADS, type MapDef } from './map.ts';
import { ANY_MAP, optionsKey, type MapOptions } from './gen/options.ts';
import { generate } from './mapgen.ts';
import { TWO_BRIDGES } from './two-bridges.ts';

export const MAPS = { crossroads: CROSSROADS, bertas: BERTAS_LOG, twobridges: TWO_BRIDGES } satisfies Record<string, MapDef>;
export type MapKey = keyof typeof MAPS | 'generated';
export const MAP_KEYS: MapKey[] = [...Object.keys(MAPS) as (keyof typeof MAPS)[], 'generated'];
export const MAP_NAME: Record<MapKey, string> = { crossroads: CROSSROADS.name, bertas: BERTAS_LOG.name, twobridges: TWO_BRIDGES.name, generated: 'Generated' };
export const MAP_ABOUT: Record<MapKey, string> = { crossroads: 'hills and farms, equal sides', bertas: 'river village, unequal sides', twobridges: 'canyon, open ground and a city, unequal sides', generated: 'new every time, to your wishes' };
let last: { of: string; map: MapDef } | null = null;
/** the seed and the options only matter for a generated map */
export function mapOf(key: MapKey, seed: number, options: MapOptions = ANY_MAP): MapDef { if (key !== 'generated') return MAPS[key]; const of = `${seed} ${optionsKey(options)}`; if (last?.of !== of) last = { of, map: generate(seed, options) }; return last.map; }
