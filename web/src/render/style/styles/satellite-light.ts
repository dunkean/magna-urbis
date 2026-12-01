import type { LightPresetSpec } from '../spec';

// The light ground keeps its material and water but drops baked crowns and brushes. Modelled trees remain eligible in tilt.
export const preset = {
  embed: { button: 'detail', progress: 'Rendering fast satellite…', studio: true, sharedTown: { preset: 'satellite-2' }, ground: 'render3d', preferCanvas: true },
  label: ['Satellite · Fast', 'Satellite · Rapide'],
  look: 'satellite',
  quality: 'light',
  detail: { crowns: false, simpleRoads: true, boxes: true },
} as const satisfies LightPresetSpec;
