import type { Layout, Point, Shape } from '../../../rust/bridge/urban';

/** Growth preserves the geometry prefix. Only the changing building outlines
 * need to be recorded separately, never earlier worlds or Rust sessions. */
export interface TownMilestone {
  population: number;
  blocks: number;
  streets: number;
  walls: number;
  roofs?: Float32Array;
  estimated?: boolean;
}

export function milestone(layout: Layout, population: number): TownMilestone {
  return { population, blocks: layout.blocks.length, streets: layout.streets.length, walls: layout.enclosures?.length ?? 0 };
}

/** Per footprint: ring count, then vertex count and x/y pairs for each ring. */
function packRoofs(buildings: readonly { footprint: Shape[] }[], budget: number): Float32Array | undefined {
  let length = 0;
  for (const building of buildings)
    for (const { outer, holes } of building.footprint) {
      length += 2 + 2 * outer.length;
      for (const hole of holes) length += 1 + 2 * hole.length;
      if (length * 4 > budget) return;
    }
  const data = new Float32Array(length);
  let i = 0;
  function ring(points: Point[]) {
    data[i++] = points.length;
    for (const p of points) {
      data[i++] = p.x;
      data[i++] = p.y;
    }
  }
  for (const building of buildings)
    for (const { outer, holes } of building.footprint) {
      data[i++] = 1 + holes.length;
      ring(outer);
      holes.forEach(ring);
    }
  return data;
}

export function visitRoofs(data: Float32Array, visit: (rings: Point[][]) => void): void {
  let i = 0;
  while (i < data.length) {
    const count = data[i++];
    if (!Number.isInteger(count) || count < 1 || count > data.length - i) return;
    const rings: Point[][] = [];
    for (let h = 0; h < count; h++) {
      const length = data[i++];
      if (!Number.isInteger(length) || length < 0 || length * 2 > data.length - i) return;
      const ring: Point[] = [];
      for (let j = 0; j < length; j++) ring.push({ x: data[i++], y: data[i++] });
      rings.push(ring);
    }
    if (rings[0].length) visit(rings);
  }
}

export function rememberOrigin(layout: Layout, population: number, previous?: { steps?: TownMilestone[]; buildings?: readonly { footprint: Shape[] }[] }): TownMilestone[] {
  const current = milestone(layout, population);
  const earlier = previous?.steps?.filter(s => s.population < population) ?? [];
  // Keep the most recent outlines within 8 MiB per city. Older stages still
  // retain their actual street, block and wall counts for a plan-only view.
  let budget = 8 * 1024 * 1024;
  if (previous?.buildings?.length) current.roofs = packRoofs(previous.buildings, budget);
  budget -= current.roofs?.byteLength ?? 0;
  for (let i = earlier.length - 1; i >= 0; i--) {
    const bytes = earlier[i].roofs?.byteLength ?? 0;
    if (bytes > budget) earlier[i] = { ...earlier[i], roofs: undefined };
    else budget -= bytes;
  }
  return [...earlier, current];
}

/** Early projects only have the most recent source. Their earlier growth
 * phases give block boundaries but no exact street counts or buildings. */
export function timelineSteps(source: { layout: Layout; from: number; steps?: TownMilestone[] }, final: Layout, target: number): TownMilestone[] {
  const steps = source.steps?.slice() ?? [milestone(source.layout, source.from)];
  const phases = source.layout.phases ?? [];
  let population = source.layout.structure?.growth?.originPopulation;
  if (population && population < steps[0].population) {
    const past: TownMilestone[] = [];
    for (const [phase, item] of phases.entries()) {
      if (item.kind !== 'growth' || population >= steps[0].population) continue;
      const blocks = source.layout.blocks.findIndex(b => (b.phase ?? 0) >= phase);
      if (blocks > 0) {
        const streets = Math.round((source.layout.streets.length * blocks) / source.layout.blocks.length);
        past.push({ population, blocks, streets, walls: item.zone === 'faubourg' ? steps[0].walls : 0, estimated: true });
      }
      population += Math.round(item.population);
    }
    steps.unshift(...past);
  }
  return [...steps, milestone(final, target)];
}

export function timelinePosition(steps: TownMilestone[], population: number) {
  const next = steps.findIndex(s => s.population >= population);
  const index = next < 0 ? steps.length - 1 : Math.max(1, next);
  const a = steps[index - 1],
    b = steps[index];
  const progress = Math.max(0, Math.min(1, (population - a.population) / (b.population - a.population)));
  const interpolate = (start: number, end: number) => start + Math.floor((end - start) * progress);
  return { index, progress, blocks: interpolate(a.blocks, b.blocks), streets: interpolate(a.streets, b.streets), walls: progress === 1 ? b.walls : a.walls, stop: progress === 1 ? b : progress === 0 ? a : undefined };
}
