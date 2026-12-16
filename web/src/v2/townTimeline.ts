import type { Layout } from '../../../rust/bridge/urban';
import type { TownGrowth } from './contracts';

/** Only the previous quarter drawings are needed. Buildings and cadastral
 * products are always derived from the drawing that the main map uses. */
export interface TownMilestone {
  population: number;
  layout?: Layout;
  bytes?: number;
}
interface Source {
  from: number;
  layout: Layout;
  steps?: TownMilestone[];
  bytes?: number;
}

export function timelineStops(source: Source, target: number): number[] {
  const values = [source.layout.structure?.growth?.originPopulation, ...(source.steps ?? []).map(s => s.population), source.from, target];
  return [...new Set(values.filter((n): n is number => typeof n === 'number' && Number.isInteger(n) && n > 0 && n <= target))].sort((a, b) => a - b);
}

/** Keep earlier plans within an 8 MiB budget. The most recent origin already
 * lives in growthSource, never copy it into its own list of steps. */
export function rememberOrigin(from: number, previous?: Source): TownMilestone[] {
  if (!previous) return [];
  const plans = new Map((previous.steps ?? []).map(step => [step.population, step]));
  plans.set(previous.from, { population: previous.from, layout: previous.layout, bytes: previous.bytes });
  let remaining = 8 * 1024 * 1024;
  return timelineStops(previous, from)
    .filter(n => n < from)
    .reverse()
    .map(population => {
      const plan = plans.get(population);
      if (!plan?.layout) return { population };
      const bytes = plan.bytes ?? new TextEncoder().encode(JSON.stringify(plan.layout)).byteLength;
      if (bytes > remaining) return { population };
      remaining -= bytes;
      return { population, layout: plan.layout, bytes };
    })
    .reverse();
}

/** Prefer a real drawing. If it was evicted, reconstruct from the closest
 * earlier retained plan, or from the original village in an older project. */
export function timelineAnchor(source: Source, population: number): TownMilestone {
  if (population >= source.from) return { population: source.from, layout: source.layout };
  const saved = source.steps?.filter(s => s.population <= population && s.layout).sort((a, b) => b.population - a.population)[0];
  return saved ?? { population: Math.min(population, timelineStops(source, source.from)[0]) };
}

export function selectPopulation(growth: TownGrowth, population: number): TownGrowth {
  const { from, target } = growth;
  return population === target ? { from, target } : { from, target, at: population };
}
