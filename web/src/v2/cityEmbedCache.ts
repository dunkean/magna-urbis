import { digestValue, readUrbanCache, writeUrbanCache, tryWriteUrbanCache } from '../../../rust/bridge/urbanResultCache';
import type { ExternalCityHints } from './externalCity/types';
import { DEFAULT_EMBED_SIZE, type EmbedOptions } from './cityEmbedOptions';
import type { Rect4, View } from '../render/view';
import type { World } from '../gen/types';
import type { CityDetailStyle, CityPreviewMode, DetailedCityResult, CityPreviewResult, FmgRoadInk } from './cityPreviewMap';

const build = import.meta.env.VITE_BUILD_COMMIT + ':' + import.meta.env.VITE_BUILD_DATE;
/** The embed's own generation recipe (cityEmbedGeneration.ts): a change there must not reopen older cached towns. */
const EMBED_GENERATION = 15;
const MAX_MAP_BYTES = 2 * 1024 * 1024;

export async function compactPreviewKey(hints: ExternalCityHints, threaded: boolean, local = false, options: EmbedOptions = {}): Promise<string | undefined> {
  // The built artifact identifies its renderer, generator and geometry format.
  if (!globalThis.crypto?.subtle) return undefined;
  let engine = 'web';
  if (local) {
    const response = await fetch('http://127.0.0.1:8791/status', { cache: 'no-store', signal: AbortSignal.timeout(1200) });
    const status = await response.json();
    if (!response.ok || typeof status.build !== 'string') return undefined;
    engine = 'native:' + status.build;
  }
  return 'fmg-preview:' + (await digestValue([build, EMBED_GENERATION, engine, threaded, hints, options.size ?? DEFAULT_EMBED_SIZE]));
}

export async function readCompactPreview(key: string): Promise<CityPreviewResult | undefined> {
  // Third-party storage can be unavailable or slow. Do not hold up a cold generation.
  let timeout: number | undefined;
  try {
    return await Promise.race([
      readUrbanCache<CityPreviewResult>(key),
      new Promise<undefined>(resolve => {
        timeout = window.setTimeout(resolve, 80);
      }),
    ]);
  } finally {
    window.clearTimeout(timeout);
  }
}

export function saveCompactPreview(key: string, view: CityPreviewResult): void {
  const geometry = view.map.geometry;
  const ink = view.map.fmgRoads;
  const bytes = geometry.coords.byteLength + geometry.rings.byteLength + (ink ? 2 * (ink.roads.length + ink.trails.length) : 0) + 2048;
  if (bytes <= MAX_MAP_BYTES) void writeUrbanCache(key, view, bytes);
}
export const readCityLayout = (key: string) => readUrbanCache<World>(key + ':layout');
export const saveCityLayout = (key: string, world: World) => tryWriteUrbanCache(key + ':layout', world);

/** The last detailed overview, with its style. `tier` names the world it was drawn from (the compact layout or the resumed buildings). */
export interface SavedCityView {
  image: Blob;
  tier: CityPreviewMode;
  style: CityDetailStyle;
  bounds: Rect4;
  size: number;
  fmgRoads?: FmgRoadInk;
  view: View;
  width: number;
  height: number;
}

export const readCityView = (key: string) => readUrbanCache<SavedCityView>(key + ':overview');
export const readCityWorld = (key: string) => readUrbanCache<DetailedCityResult>(key + ':detailed');
export const saveCityWorld = (key: string, data: DetailedCityResult) => writeUrbanCache(key + ':detailed', data);

export async function saveCityView(key: string, value: SavedCityView): Promise<boolean> {
  const ink = value.fmgRoads;
  return tryWriteUrbanCache(key + ':overview', value, value.image.size + (ink ? 2 * (ink.roads.length + ink.trails.length) : 0) + 512);
}
