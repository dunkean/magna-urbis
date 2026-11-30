import type { PresetSpec } from '../spec';

// Satellite material with paper wash, parchment lettering and custom water inks.
export const preset = { variants: ['parchment-render'], contours: true, vegetation: 'procedural-canopy', roads: 'rendered', water: 'natural', town: 'physical' } as const satisfies PresetSpec;
