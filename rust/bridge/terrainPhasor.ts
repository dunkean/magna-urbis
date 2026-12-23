/** Compact procedural source policy and Phasor settings. No WASM/GPU imports. */
import type { TerrainSettings } from './terrain';
import { seedHash } from './terrainAdjust';
import { stepSeed } from './generationSeed';
import { sourceDefinition } from './terrainDefinition';

export const COMPACT_RELIEFS = ['flat', 'hills', 'valley', 'canyon', 'mountains', 'mixed', 'high-mountains'] as const;
export type PhasorQuality = 'fast' | 'balanced' | 'detailed';
export interface PhasorSettings {
  quality?: PhasorQuality;
  intensity?: number;
}
export const COMPACT_VERSION = 'compact-erosion-phasor-v2-summits';
export const COMPACT_PROFILES = {
  temperate: { incision: 1, thermal: 1, amplitude: 1, wavelength: 1 },
  oceanic: { incision: 1.2, thermal: 1.3, amplitude: 0.7, wavelength: 1.15 },
  mediterranean: { incision: 0.95, thermal: 0.85, amplitude: 1.15, wavelength: 0.9 },
  arid: { incision: 0.65, thermal: 0.65, amplitude: 1.3, wavelength: 0.85 },
  cold: { incision: 0.7, thermal: 1.5, amplitude: 0.5, wavelength: 1.2 },
  tropical: { incision: 1.4, thermal: 1.25, amplitude: 0.85, wavelength: 0.9 },
} as const;
export const compactProfile = (s: Pick<TerrainSettings, 'climate'>) => COMPACT_PROFILES[s.climate ?? 'temperate'];
/** Soft regional coverage retains variations above the old smoothstep's upper cutoff.
 * Used by the GPU uplift before erosion, not as detail painted onto a flat summit. */
export function compactMountainWeight(distribution: number, mountainMix: number): number {
  const x = (distribution + (mountainMix - 0.5) * 1.4) / 0.28;
  return 0.5 + (0.5 * x) / Math.sqrt(1 + x * x);
}
export function validatePhasorSettings(value?: PhasorSettings): void {
  if (value?.quality !== undefined && !['fast', 'balanced', 'detailed'].includes(value.quality)) throw new Error('Unknown compact Phasor quality.');
  if (value?.intensity !== undefined && (!Number.isFinite(value.intensity) || value.intensity < 0 || value.intensity > 2)) throw new Error('Compact Phasor intensity must be between 0 and 2.');
}
export function compactBudget(settings: Pick<TerrainSettings, 'width' | 'phasor'>): { n: number; steps: number } {
  validatePhasorSettings(settings.phasor);
  const quality = settings.phasor?.quality ?? 'balanced';
  const cell = quality === 'fast' ? 100 : quality === 'detailed' ? 40 : 65;
  return { n: Math.max(64, Math.min(384, Math.ceil((settings.width * 1.44) / cell / 16) * 16)), steps: quality === 'fast' ? 8 : quality === 'detailed' ? 20 : 12 };
}
/** Preserve physical extent, uplift dose and incision coefficient when changing the grid. */
export function configureCompactPlan(original: Float32Array, settings: TerrainSettings, coast?: Float32Array): { parameters: Float32Array; surface: Float32Array } {
  const a = original.slice(),
    budget = compactBudget(settings),
    profile = compactProfile(settings);
  const previousCell = a[4],
    oldSteps = a[13];
  a[2] = budget.n;
  a[4] = (settings.width * 1.44) / budget.n;
  a[13] = budget.steps;
  a[19] *= oldSteps / a[13];
  a[22] *= (a[4] / previousCell) * profile.incision;
  a[16] = 0; // Phasor replaces the legacy fine ridged texture.
  if (settings.relief === 'flat') a[12] *= 0.06;
  // Structural ridges belong to uplift before erosion, including ordinary mountains.
  if (settings.relief === 'mountains') a[32] = 0.55;
  else if (settings.relief === 'mixed') a[32] = 0.55 * Math.sqrt(settings.mountainMix);
  a[37] *= profile.thermal;
  a[38] = 0; // No post-drainage domain warp.
  const surface = (coast ?? a.slice(24, 32)).slice();
  surface[0] = budget.n + 24;
  surface[1] = settings.width / budget.n;
  surface[2] = -12 * surface[1];
  if (coast) {
    surface[3] = Math.min(2, surface[3]);
  } else {
    surface[3] = 0;
  }
  return { parameters: a, surface };
}
export function phasorUniforms(settings: TerrainSettings, coast = false): Float32Array {
  validatePhasorSettings(settings.phasor);
  const profile = compactProfile(settings);
  return new Float32Array([
    sourceDefinition(settings).spacing,
    seedHash(stepSeed(settings.generalSeed ?? settings.seed, 'relief-phasor')) & 65535,
    coast ? 0 : (settings.phasor?.intensity ?? 1) * profile.amplitude,
    Math.max(48, Math.min(160, settings.motifSize / 24)) * profile.wavelength,
    ...new Array(12).fill(0),
  ]);
}
