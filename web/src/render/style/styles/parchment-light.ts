import type { LightPresetSpec } from '../spec';

// The light ground drops engraved tree symbols and the overlay uses flat fills.
export const preset = { label: ['Parchment · Fast', 'Parchemin · Rapide'], look: 'parchment', quality: 'light', detail: { groundSymbols: false, simpleRoads: true, boxes: true, flatLanduse: true } } as const satisfies LightPresetSpec;
