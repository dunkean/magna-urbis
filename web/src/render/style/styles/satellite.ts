import type { PresetSpec } from '../spec';

// Natural water and canopy are drawn in the ground material. The town has no plan ink.
export const preset = {
  farTownSilhouette: true,
  label: ['Satellite', 'Satellite'],
  variants: ['render-v2', 'render3d', 'render3d-brush', 'render', 'render-v2-substrate', 'render-v2-moisture', 'render-v2-vegetation', 'render-v2-snow'],
  vegetation: 'procedural-canopy',
  roads: 'rendered',
  water: 'natural',
  town: 'physical',
  text: { look: 'sans', halo: 'strong' },
  lightPreset: 'satellite-light',
} as const satisfies PresetSpec;
