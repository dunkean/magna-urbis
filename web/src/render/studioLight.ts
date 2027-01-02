/**
 * Optional studio lighting of the tilted map: the light of the house workshop, switched on by the user (visualEffects.ts,
 * off by default). The compositor asks once per frame and every layer reads the same answer (LiveFrame.studio).
 */
import { buildingDetailFor } from './displayQuality';
import type { MaterialLight } from './live/materialLight';
import type { RoofMode } from './roofMode';
import { studioEffects, updateEffects, visualEffects, type StudioEffect } from './visualEffects';

export type StudioLight = Readonly<Record<StudioEffect, boolean>>;

/** The detail levels that offer the options: their houses near the camera must be crafted. */
const STUDIO_LEVELS: readonly RoofMode[] = ['ultra'];
export const studioLevel = (mode: RoofMode): boolean => STUDIO_LEVELS.includes(mode);

/** What the user switched on at a detail level; undefined when nothing is. */
export function studioChoice(mode: RoofMode | undefined): StudioLight | undefined {
  if (!mode || !studioLevel(mode)) return undefined;
  const effects = visualEffects(mode);
  return studioEffects.some(name => effects[name]) ? effects : undefined;
}

/** The studio light of a frame: by day, tilted, in a style whose ground is lit by the sun. */
export function frameStudio(tilted: boolean, quality: 'full' | 'light', light: MaterialLight | undefined): StudioLight | undefined {
  if (!tilted || !light || light.night || light.strength <= 0) return undefined;
  if ((light.mode ?? 'physical') !== 'physical') return undefined;
  return studioChoice(buildingDetailFor(quality));
}

/** How much farther the haze of every layer starts under the workshop sun. */
export const STUDIO_HAZE_REACH = 2.5;

let refused: (() => void) | undefined;
/** The page says in one line that the options were switched off. */
export function onStudioRefused(tell: () => void): void {
  refused = tell;
}
/** A program or a texture of the options could not be made: they switch themselves off and the map goes on without them. */
export function refuseStudio(error: unknown): void {
  console.warn('Studio lighting switched off', error);
  // Never inside a frame: the listeners redraw the map.
  setTimeout(() => {
    const on = STUDIO_LEVELS.filter(mode => studioChoice(mode));
    if (!on.length) return;
    const off = Object.fromEntries(studioEffects.map(name => [name, false])) as Record<StudioEffect, boolean>;
    for (const mode of on) updateEffects(mode, off);
    refused?.();
  });
}
