/** Building detail levels, low to Ultra. Roof edge ink is a separate style option (`composition.buildings.edges`). */
export const ROOF_MODES = ['minimal', 'flat', 'v2', 'crafted', 'ultra'] as const;
export type RoofMode = (typeof ROOF_MODES)[number];
export const DEFAULT_ROOF_MODE: RoofMode = 'v2';
/** Extra and Ultra share the detailed architectural mesh and surface atlas. */
export const craftedMode = (mode?: RoofMode): boolean => mode === 'crafted' || mode === 'ultra';
/** Ultra changes buildings alone. Vegetation keeps its Extra settings and caches. */
export const sceneryMode = (mode: RoofMode) => (mode === 'ultra' ? 'crafted' : mode);
