/** The five draws of a row. The same address always shows the same buildings. */
import { Rng } from '../gen/core/rng';
import type { FreePlotRequest } from '../../../rust/bridge/urbanFreePlot';

export const DRAWS = 5;
export const FIRST_SEEDS = '1';
export const seedsOf = (base: string): string[] => Array.from({ length: DRAWS }, (_, i) => `${base}-${i + 1}`);
/** A short base nobody has seen yet. */
export const freshBase = (random = Math.random): string =>
  Math.floor(36 ** 4 + random() * 35 * 36 ** 4)
    .toString(36)
    .slice(0, 5);
/** The part of the town a house stands in: its seed chooses it, as its lot and its means. Other buildings keep the engine's own choice. */
export function zoneOf(role: string, seed: string): FreePlotRequest['zone'] {
  if (!role.startsWith('dwelling') || role === 'dwelling.farm') return undefined;
  const zones = ['core', 'core', 'middle', 'middle', 'edge', 'faubourg'] as const;
  return zones[Math.min(zones.length - 1, Math.floor(new Rng(seed).fork('zone').range(0, zones.length)))];
}
