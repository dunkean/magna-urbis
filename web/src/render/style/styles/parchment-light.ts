import type { LightPresetSpec } from '../spec';

// The light ground drops engraved tree symbols and the overlay uses flat fills.
export const preset = { label: ['Parchment · Fast', 'Parchemin · Rapide'], look: 'parchment', quality: 'light' } as const satisfies LightPresetSpec;
