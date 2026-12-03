import { SEASON_CALENDAR_FIELDS } from '../../../../../rust/bridge/terrainRenderV2Zones';
import { UNDERDARK_CAVERN_DEFAULTS } from '../../underdarkCavern';
import type { MaterialRecipe, MaterialWorldInputs, PresetSpec, StyleMaterialRecipe } from '../spec';

// Natural water and canopy are drawn in the ground material. The town has no plan ink. At Light quality the ground keeps
// its material and water but drops baked crowns; the embed's fast satellite is this style at Light.
export const preset = {
  embed: { button: 'detail', progress: 'Rendering fast satellite…', studio: true, sharedTown: { preset: 'satellite-2' }, quality: 'light' },
  farTownSilhouette: true,
  label: ['Satellite', 'Satellite'],
  variants: ['render-v2', 'render3d', 'render3d-brush', 'render', 'render-v2-substrate', 'render-v2-moisture', 'render-v2-vegetation', 'render-v2-snow'],
  vegetation: 'procedural-canopy',
  roads: 'rendered',
  water: 'natural',
  town: 'physical',
  text: { look: 'sans', halo: 'strong' },
  light: { crowns: false },
} as const satisfies PresetSpec;

/** Sea ice belongs to the water recipe. These controls affect the land planes. */
export const SURFACE_CALENDAR_FIELDS = SEASON_CALENDAR_FIELDS.filter(({ key }) => !key.startsWith('seaIce'));

export function prepareSatelliteTerrain(style: Extract<StyleMaterialRecipe, { kind: 'physical' | 'paintedMap' }>, world: Extract<MaterialWorldInputs, { kind: 'physical' }>): NonNullable<Extract<MaterialRecipe, { kind: 'physical' }>['terrain']> | undefined {
  if (style.kind === 'physical' && style.cavern) return { kind: 'cavern', ...(world.cave ?? UNDERDARK_CAVERN_DEFAULTS) };
  const { zone } = world.climate;
  const calendar = Object.fromEntries(
    SURFACE_CALENDAR_FIELDS.flatMap(({ key, min, max }) => {
      const value = style.season.calendar[key];
      return typeof value === 'number' && Number.isFinite(value) ? [[key, Math.min(max, Math.max(min, value))]] : [];
    }),
  );
  if (zone || Object.keys(calendar).length) return { kind: 'surface', zone, calendar };
}
