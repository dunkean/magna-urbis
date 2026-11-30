import type { LightPresetSpec } from '../spec';

// The light ground keeps its material and water but drops baked crowns and brushes. Modelled trees remain eligible in tilt.
export const preset = { look: 'satellite', quality: 'light' } as const satisfies LightPresetSpec;
