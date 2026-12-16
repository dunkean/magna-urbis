import { describe, expect, it } from 'vitest';
import type { Settlement, World } from '../../src/gen/types';
import type { Layout } from '../../../rust/bridge/urban';
import { rememberOrigin, selectPopulation, timelineAnchor, timelineStops } from '../../src/v2/townTimeline';
import { destinationSketch, historicalPreviewSketch, previewArrival, previewInterval, visitRoofs } from '../../src/v2/townPreview';
import { defaultSettings } from '../../src/v2/settings';
import { parseProject, serializeProject } from '../../src/v2/project';
import { setTownGrowth, validTownGrowth } from '../../src/v2/townGrowth';
import { townPopulationAndRadius } from '../../src/v2/townNeighbours';

const plan = (walls: number): Layout => ({ key: 'main', culture: 'european-organic', center: { x: 0, y: 0 }, quarters: [], streets: [], blocks: [], enclosures: Array(walls), warnings: [] });

describe('population slider', () => {
  it('retains the range when selecting an earlier stage and saving the project', () => {
    const settings = defaultSettings();
    const growth = { from: 3200, target: 6400 };
    setTownGrowth(settings, 'main', selectPopulation(growth, 500));
    const reopened = parseProject(serializeProject(settings)).settings;
    expect(reopened.local.main.population).toBe(500);
    expect(reopened.urban?.local?.main.growth).toEqual({ ...growth, at: 500 });
    expect(townPopulationAndRadius({ stats: {} } as World, reopened, { key: 'main', population: 6400 } as Settlement).population).toBe(500);
    expect(selectPopulation({ ...growth, at: 500 }, 6400)).toEqual(growth);
    for (const at of [0, -5, 1.2, 6401, NaN, '100']) expect(validTownGrowth({ ...growth, at })).toBe(false);
  });

  it('restores a saved circuit exactly and grows from the closest real drawing', () => {
    const village = { from: 500, layout: plan(0) };
    const town = { from: 3200, layout: plan(1), steps: rememberOrigin(3200, village) };
    const city = { from: 6400, layout: plan(2), steps: rememberOrigin(6400, town) };
    expect(timelineStops(city, 21000)).toEqual([500, 3200, 6400, 21000]);
    expect(timelineAnchor(city, 500).layout).toBe(village.layout);
    expect(timelineAnchor(city, 3200).layout).toBe(town.layout);
    expect(timelineAnchor(city, 4800).layout).toBe(town.layout);
    expect(timelineAnchor(city, 6400).layout).toBe(city.layout);
    expect(timelineAnchor(city, 21000).layout).toBe(city.layout);
  });

  it('does not store the latest origin twice or duplicate subsequent steps when branching', () => {
    const village = { from: 500, layout: plan(0) };
    const town = { from: 3200, layout: plan(1), steps: rememberOrigin(3200, village) };
    expect(rememberOrigin(1500, town).map(s => s.population)).toEqual([500]);
    expect(rememberOrigin(500, town)).toEqual([]);
    expect(timelineStops(village, 501)).toEqual([500, 501]);
  });

  it('keeps the original population even without a cached plan', () => {
    const previous = { from: 500, layout: plan(0), bytes: 9 * 1024 * 1024 };
    const source = { from: 3200, layout: plan(1), steps: rememberOrigin(3200, previous) };
    expect(source.steps).toEqual([{ population: 500 }]);
    expect(timelineAnchor(source, 1700)).toEqual({ population: 500 });
    const old = Object.assign(plan(1), { structure: { growth: { originPopulation: 500 } } });
    expect(timelineStops({ layout: old, from: 3200 }, 6400)).toEqual([500, 3200, 6400]);
  });
});

describe('growth preview', () => {
  it('uses the fetched street plan when a recovery date draws the older peak', () => {
    const sketch = destinationSketch(plan(0), 4000)!;
    const recovered = historicalPreviewSketch(sketch, 4000, 6400);
    expect(recovered).toMatchObject({ population: 6400, estimated: true });
    expect(recovered.streets).toBe(sketch.streets);
    expect(historicalPreviewSketch(sketch, 4000, 4000)).toBe(sketch);
    expect(() => historicalPreviewSketch(sketch, 2000, 6400)).toThrow('different historical stage');
  });
  it('distinguishes known plans from the estimated interval and a missing destination', () => {
    const plans = [500, 3200, 6400].map(population => ({ population }));
    expect(previewInterval(plans, 3200)).toEqual({ low: plans[1], high: plans[1], progress: 0 });
    expect(previewInterval(plans, 4800)).toEqual({ low: plans[1], high: plans[2], progress: 0.5 });
    expect(previewInterval(plans, 21000)).toEqual({ low: plans[2], high: plans[2], progress: 0 });
  });

  it('reaches a distant block along a main street before a closer off-axis one', () => {
    const origin = { x: 0, y: 0 },
      along = { x: 130, y: 0 },
      across = { x: 0, y: 80 };
    const blocks = [origin, along, across].map(p => ({ shape: { outer: [p], holes: [] } }));
    const street = { path: [origin, along], widths: [6], rank: 1, role: 'main' };
    const start = { population: 500, blocks: blocks.slice(0, 1), streets: [] };
    const end = { population: 3200, blocks, streets: [street] };
    const arrival = previewArrival(start, end);
    expect(arrival(origin)).toBe(0);
    expect(arrival(along)).toBeLessThan(arrival(across));
    expect(previewArrival(start, { ...end, streets: [] })(along)).toBeGreaterThan(arrival(along));
  });

  it('stores the destination drawing without simulation products and preserves courtyards', () => {
    const outer = [
      { x: 0, y: 0 },
      { x: 40, y: 0 },
      { x: 0, y: 40 },
    ];
    const holes = [outer.map(({ x, y }) => ({ x: 2 + x / 2, y: 2 + y / 2 }))];
    const sketch = destinationSketch(plan(0), 21000, [{ footprint: [{ outer, holes }] }])!;
    expect(sketch).not.toHaveProperty('quarters');
    const rings: unknown[] = [];
    visitRoofs(sketch.roofs!, r => rings.push(r));
    expect(rings).toEqual([[outer, ...holes]]);
  });
});
