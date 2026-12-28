import { expect, it } from 'vitest';
import type { World } from '../../src/gen/types';
import { screenProjection } from '../../src/render/world/camera';
import { placementOverview, placementPaths } from '../../src/v2/placementOverview';

it('shows only unbuilt footprints at a readable scale and highlights only regional roads until construction finishes', () => {
  const center = { x: 500, y: 500 };
  const path = [center, { x: 600, y: 500 }];
  const world = {
    mapSize: 1000,
    settlements: [
      { key: 'main', main: true, center, radius: 100 },
      { key: 'small', center: path[1], radius: 4 },
      { key: 'built', urban: {} },
    ],
    roads: [{ path }, { path, urban: {} }],
  } as unknown as World;
  const view = { cx: 500, cy: 500, scale: 0.5 };
  const projection = screenProjection(view, 500, 500);
  const plan = placementOverview(world)!;
  const paths = placementPaths(plan, projection, view.scale, true);
  expect(paths.marks).toContain('M200 250a50 50');
  expect(paths.marks).toContain('M294 250a6 6');
  expect(paths.roads).toBe('M250.0 250.0L300.0 250.0');
  const tilted = screenProjection({ ...view, pitch: 0.6 }, 500, 500);
  expect(placementPaths(plan, tilted, view.scale, true).marks.match(/M/g)).toHaveLength(2);
  world.urban = {} as World['urban'];
  expect(placementOverview(world)?.sites.map(s => s.key)).toEqual(['small']);
  world.settlements![1].urban = world.urban;
  expect(placementOverview(world)).toBeUndefined();
});
