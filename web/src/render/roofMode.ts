/** Building detail levels, low to extra. Roof edge ink is a separate style option (`composition.buildings.edges`). */
export const ROOF_MODES = ['minimal', 'flat', 'v2', 'crafted'] as const;
export type RoofMode = (typeof ROOF_MODES)[number];
export const DEFAULT_ROOF_MODE: RoofMode = 'v2';
