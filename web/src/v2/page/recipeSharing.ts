import type { V2Settings } from '../contracts';

export function recipeExportRequest(settings: V2Settings, mods: unknown[], mapSize?: number) {
  return { action: 'serialize', settings: mapSize === undefined ? settings : { ...settings, extent: mapSize, options: { ...settings.options, mapSize } }, mods } as const;
}
