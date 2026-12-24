// Map registry. Each map is a MapDef built with the helpers in mapkit.ts.
export * from './mapkit.ts';
import type { AdSlot, MapDef } from './mapkit.ts';
import { buildDowntown } from './maps/downtown.ts';
import { buildDocks } from './maps/docks.ts';
import { buildWhiteout } from './maps/whiteout.ts';
import { buildEmber } from './maps/ember.ts';

export const MAPS: Readonly<Record<string, MapDef>> = {
  downtown: buildDowntown(),
  docks: buildDocks(),
  whiteout: buildWhiteout(),
  ember: buildEmber(),
};
/** Battle-royale island. */
export const ROYALE_MAP = 'ember';
/** Arena maps (votes, private arena rooms). */
export const MAP_IDS = Object.keys(MAPS).filter((m) => m !== ROYALE_MAP);
export const DEFAULT_MAP = 'downtown';
export const getMap = (id: string): MapDef => MAPS[id] ?? MAPS[DEFAULT_MAP];

/** Every sponsor slot across all maps (ids are unique). */
export const ALL_AD_SLOTS: readonly AdSlot[] = Object.values(MAPS).flatMap((m) => m.adSlots);
