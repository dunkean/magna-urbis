import type { Layout } from '../../../rust/bridge/urban';
import type { TownEvent, TownGrowth } from './contracts';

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
  const { at: _at, ...rest } = growth;
  return population === rest.target && !rest.leg ? rest : { ...rest, at: population };
}

export const endpoints = (g: TownGrowth) => [g.from, g.target, ...(g.legs ?? [])];

export function selectLeg(g: TownGrowth, leg: number, population = endpoints(g)[leg + 1]): TownGrowth {
  const { leg: _leg, ...other } = g;
  return selectPopulation(leg ? { ...other, leg } : other, population);
}

export function appendLeg(g: TownGrowth, population: number): TownGrowth {
  const legs = [...(g.legs ?? []), population];
  return selectLeg({ ...g, legs }, legs.length);
}

/** Leg order, then travel direction, then insertion order at the same instant.
 * Never infer age or event membership from the last map the user inspected. */
export function historyAt(g: TownGrowth) {
  const points = endpoints(g);
  const leg = g.leg ?? 0;
  const population = g.at ?? points[leg + 1];
  const reached = points.slice(0, leg + 1).concat(population);
  // Early plans retained from a previous extension predate the current origin.
  if (!leg && g.from < g.target && population < g.from) reached.shift();
  const peak = Math.max(...reached);
  const direction = (i: number) => Math.sign(points[i + 1] - points[i]);
  const events = (g.events ?? []).filter(e => e.leg < leg || (e.leg === leg && direction(leg) * (e.population - population) <= 0)).sort((a, b) => a.leg - b.leg || direction(a.leg) * (a.population - b.population));
  const milestones: { event: Exclude<TownEvent, { kind: 'use' | 'weather' }> | { kind: 'checkpoint' }; peak: number }[] = [];
  const occupation: { population: number; abandonment: number }[] = [];
  if (population < peak) {
    for (let i = reached.lastIndexOf(peak); i < reached.length - 1; i++) {
      let last: number | undefined;
      for (const event of events)
        if (event.leg === i && event.kind === 'weather') {
          occupation.push({ population: event.population, abandonment: event.exposure });
          last = event.population;
        }
      if (last !== reached[i + 1]) occupation.push({ population: reached[i + 1], abandonment: 0 });
    }
  }
  const uses: Extract<TownEvent, { kind: 'use' }>[] = [];
  let culture: string | undefined;
  for (const event of events) {
    if (event.kind === 'weather') continue;
    if (event.kind === 'use') uses.push(event);
    else {
      const boundary = Math.max(...points.slice(0, event.leg + 1), event.population);
      if (event.kind === 'culture') {
        culture = event.culture;
        // The settlement changes culture immediately. Its built fabric
        // changes only when there is new construction beyond this date.
        if (boundary === peak) continue;
      }
      milestones.push({ event, peak: boundary });
    }
  }
  // A new record high extends the previous peak. Preserve completed
  // expansion plans without rebuilding their houses, even after recovery.
  let record = g.from;
  for (const n of reached.slice(1, -1)) {
    if (n > record && n < peak && !milestones.some(m => m.peak === n)) milestones.push({ event: { kind: 'checkpoint' }, peak: n });
    record = Math.max(record, n);
  }
  for (const use of uses) {
    const n = Math.max(...points.slice(0, use.leg + 1), use.population);
    if (n > g.from && n < peak && !milestones.some(m => m.peak === n)) milestones.push({ event: { kind: 'checkpoint' }, peak: n });
  }
  milestones.sort((a, b) => a.peak - b.peak);
  return { leg, population, peak, reached, milestones, culture, occupation, uses };
}

// A manually drawn circuit is uniquely identified by its founding date.
export const drawnCircuitKey = (event: Pick<TownEvent, 'leg' | 'population'>) => 'growth-drawn-' + event.leg + '-' + event.population;

export function removeTownEvent(g: TownGrowth, event: TownEvent): TownGrowth {
  const key = event.kind === 'wall' && event.path && drawnCircuitKey(event);
  return { ...g, events: g.events?.filter(e => e !== event && !(key && e.kind === 'wall' && e.remove === key)) };
}

export function withEvent(g: TownGrowth, event: TownEvent): TownGrowth {
  // Revising the path must keep any same-date retirement after it.
  if (event.kind === 'wall' && event.path) {
    const prior = g.events?.find(e => e.kind === 'wall' && e.path && e.leg === event.leg && e.population === event.population);
    if (prior) return { ...g, events: g.events?.map(e => (e === prior ? event : e)) };
  }
  const events = (g.events ?? []).filter(
    e => e.leg !== event.leg || e.population !== event.population || e.kind !== event.kind || (e.kind === 'use' && event.kind === 'use' && e.parcelId !== event.parcelId) || (e.kind === 'wall' && event.kind === 'wall' && (e.remove !== event.remove || !!e.path !== !!event.path)),
  );
  return { ...g, events: [...events, event] };
}
