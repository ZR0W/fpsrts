// What the host can ask of a generated map. Everything is left to the seed ('random') until somebody picks something.
export const MAP_OPTIONS = {
  size: { name: 'Size', values: { random: 'Any size', small: 'Small', medium: 'Medium', large: 'Large' } },
  points: { name: 'Sectors', values: { random: 'Any number', sparse: 'Few', normal: 'Some', dense: 'Many' } },
  stars: { name: 'Star sectors', values: { random: '1, 3 or 5', one: '1', three: '3', five: '5' } },
  water: { name: 'Water', values: { random: 'Any', dry: 'None', river: 'One river', streams: 'Several', lakes: 'Lakes' } },
  homes: { name: 'Buildings', values: { random: 'Any', farms: 'Farms', villages: 'Villages', town: 'One big town' } },
  relief: { name: 'Hills', values: { random: 'Any', flat: 'Low', rolling: 'Rolling', steep: 'High' } },
} as const;
export type OptionKey = keyof typeof MAP_OPTIONS;
export type MapOptions = { [K in OptionKey]: keyof (typeof MAP_OPTIONS)[K]['values'] };
export const OPTION_KEYS = Object.keys(MAP_OPTIONS) as OptionKey[];
export const ANY_MAP: MapOptions = { size: 'random', points: 'random', stars: 'random', water: 'random', homes: 'random', relief: 'random' };
/** the options in whatever a page sent, with 'random' for anything missing; null if one of them does not exist */
export function readOptions(v: unknown): MapOptions | null {
  if (typeof v !== 'object' || !v) return null; const out: Record<string, string> = { ...ANY_MAP };
  for (const k of OPTION_KEYS) { const x = (v as Record<string, unknown>)[k]; if (x === undefined) continue; if (typeof x !== 'string' || !Object.hasOwn(MAP_OPTIONS[k].values, x)) return null; out[k] = x; } return out as MapOptions;
}
/** a short name for one choice of options, to compare them by */
export const optionsKey = (o: MapOptions) => OPTION_KEYS.map(k => o[k]).join();
