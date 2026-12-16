import { describe, expect, it } from 'vitest';
import type { Layout } from '../../../rust/bridge/urban';
import { milestone, rememberOrigin, timelinePosition, timelineSteps, visitRoofs } from '../../src/v2/townTimeline';

const ring = [
  { x: 10, y: 1 },
  { x: 20, y: 16 },
  { x: 0, y: 18 },
];
const court = [
  { x: 10, y: 9 },
  { x: 12, y: 11 },
  { x: 8, y: 11 },
];
function plan(n: number, walls = 0) {
  return { blocks: Array.from({ length: n }, (_, i) => ({ phase: Math.floor(i / 2) })), streets: Array(n * 2), enclosures: Array(walls) } as Layout;
}

describe('population slider', () => {
  it('stores the geometry of each generated stage, without references to the original buildings', () => {
    const buildings = [{ footprint: [{ outer: structuredClone(ring), holes: [court] }] }];
    const village = rememberOrigin(plan(2), 500, { buildings });
    const town = rememberOrigin(plan(4, 1), 3200, { steps: village, buildings });
    buildings[0].footprint[0].outer[0].x = 30;
    const outlines: unknown[] = [];
    visitRoofs(structuredClone(town[0].roofs!), rings => outlines.push(rings));
    expect(outlines).toEqual([[ring, court]]);
    expect(village).toHaveLength(1);
    expect(town.map(s => s.population)).toEqual([500, 3200]);
    expect(rememberOrigin(plan(2), 600)[0].roofs).toBeUndefined();
  });

  it('visits the same saved steps in either direction and keeps the wall from its recorded stage', () => {
    const stops = [milestone(plan(2), 500), milestone(plan(4, 1), 3200), milestone(plan(6, 1), 6400)];
    for (const n of [6400, 3200, 500, 3200, 6400]) {
      const step = stops.find(s => s.population === n)!;
      expect(timelinePosition(stops, n)).toMatchObject({ stop: step, blocks: step.blocks, walls: step.walls, streets: step.streets });
    }
    expect(timelinePosition(stops, 4800)).toMatchObject({ stop: undefined, blocks: 5, walls: 1 });
    expect(timelinePosition(stops, 3199).walls).toBe(0);
    expect(timelinePosition(stops, 3201)).toMatchObject({ stop: undefined, blocks: 4, walls: 1 });
  });

  it('identifies estimates in an older project, without inventing a saved village', () => {
    const source = Object.assign(plan(4, 1), { phases: [{ kind: 'foundation' }, { kind: 'growth', population: 2700 }], structure: { growth: { originPopulation: 500 } } });
    const steps = timelineSteps({ layout: source, from: 3200 }, plan(6, 1), 6400);
    expect(steps.map(s => s.population)).toEqual([500, 3200, 6400]);
    expect(steps[0]).toMatchObject({ estimated: true, blocks: 2, walls: 0 });
    expect(steps[1].estimated).toBeUndefined();
  });

  it('handles a one-person increase without adding streets', () => {
    const from = plan(2);
    const steps = timelineSteps({ layout: from, from: 500 }, plan(2), 501);
    expect(timelinePosition(steps, 500).progress).toBe(0);
    expect(timelinePosition(steps, 501)).toMatchObject({ progress: 1, streets: 4 });
  });
});
