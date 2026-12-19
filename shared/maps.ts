// Every map the host can choose in the lobby. A new map needs one line here.
import { BERTAS_LOG } from './bertas-log.ts';
import { CROSSROADS, type MapDef } from './map.ts';

export const MAPS = { crossroads: CROSSROADS, bertas: BERTAS_LOG } satisfies Record<string, MapDef>;
export type MapKey = keyof typeof MAPS;
export const MAP_KEYS = Object.keys(MAPS) as MapKey[];
export const MAP_ABOUT: Record<MapKey, string> = { crossroads: 'hills and farms, equal sides', bertas: 'river village, unequal sides' };
