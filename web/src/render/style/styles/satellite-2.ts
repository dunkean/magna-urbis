import type { PresetSpec } from '../spec';

// The Painted Satellite stack selects the physical paper wash and replays its authored sea ink.
export const preset = {
  farTownSilhouette: true,
  solarHouseShadows: true,
  label: ['Painted satellite', 'Satellite peint'],
  variants: ['parchment-render'],
  vegetation: 'procedural-canopy',
  roads: 'rendered',
  water: 'natural',
  town: 'physical',
  light: { crowns: false },
} as const satisfies PresetSpec;
