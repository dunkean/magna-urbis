import type { V2Settings } from '../contracts';
import { sharedSettings } from '../gameNotes';

export function recipeExportRequest(recipe: V2Settings, mods: unknown[], mapSize?: number) {
  const settings = sharedSettings(recipe);
  return { settings: mapSize === undefined ? settings : { ...settings, extent: mapSize, options: { ...settings.options, mapSize } }, mods } as const;
}
