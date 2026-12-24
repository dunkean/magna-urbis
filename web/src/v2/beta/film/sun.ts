/**
 * The sun of a film: the light of an hour of the map's own day (sceneClock.ts). The direct light and the shadows are the
 * map's; the colour of dawn, dusk and night is one tint multiplied over the picture, on the page and in what is saved.
 */
import type { TerrainLighting } from '../../../render/terrainLighting';
import { settingsComposition } from '../../appearance';
import type { V2Settings } from '../../contracts';
import { DEFAULT_SCENE, sceneSun } from '../../sceneClock';

export interface FilmLight {
  azimuth: number;
  altitude: number;
  lighting: TerrainLighting;
  /** Multiplied over the picture; absent in full day. */
  tint?: string;
}
/** Colour of the light by height of the sun, degrees: night, dusk, low sun, day. */
const TINTS = [
  [-14, 66, 80, 138],
  [-6, 108, 116, 172],
  [-1, 206, 158, 156],
  [4, 255, 216, 172],
  [14, 255, 255, 255],
] as const;
/** Height at which the low sun gives its full light. */
const FULL_LIGHT = 8;

export function tintAt(altitude: number): string | undefined {
  const above = TINTS.findIndex(([height]) => altitude < height);
  if (above < 0) return undefined;
  const high = TINTS[above],
    low = TINTS[Math.max(0, above - 1)],
    t = high === low ? 0 : (altitude - low[0]) / (high[0] - low[0]);
  return `rgb(${[1, 2, 3].map(c => Math.round(low[c] + (high[c] - low[c]) * t)).join(' ')})`;
}
export function clockTime(hour: number): string {
  const minutes = Math.min(1439, Math.round(hour * 60));
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}
export const sunOf = (settings: V2Settings, hour: number): { azimuth: number; altitude: number } => sceneSun({ ...(settings.scene ?? DEFAULT_SCENE), time: clockTime(hour) });

export function filmLight(settings: V2Settings, hour: number): FilmLight {
  const { azimuth, altitude } = sunOf(settings, hour),
    base = settingsComposition(settings).effects.lighting;
  return { azimuth, altitude, tint: tintAt(altitude), lighting: { ...base, enabled: altitude > 0, azimuth, elevation: Math.max(5, altitude), strength: (base.strength || 1) * Math.max(0, Math.min(1, altitude / FULL_LIGHT)) } };
}
