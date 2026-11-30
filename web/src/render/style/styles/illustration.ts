import type { PresetSpec } from '../spec';

// The exact Canvas stack draws washes below vector water and stamps above roads and rivers.
export const preset = { label: ['Illustration', 'Illustration'], variants: ['fantasy-color', 'fantasy-ink'], vegetation: 'painted', urban: 'subtle', blocks: true, hidden: true } as const satisfies PresetSpec;
