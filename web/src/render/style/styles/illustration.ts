import type { PresetSpec } from '../spec';

// The material wash sits under vector water. The compositor draws foreground stamps after roads and rivers.
export const preset = { label: ['Illustration', 'Illustration'], variants: ['fantasy-color', 'fantasy-ink'], vegetation: 'painted', urban: 'subtle', blocks: true, hidden: true } as const satisfies PresetSpec;
