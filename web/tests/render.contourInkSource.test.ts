import { expect, it, vi } from 'vitest';
import { ContourInk } from '../src/v2/display/contours';
import { createContourInk, type OverlayInk } from '../src/render/live/contourInk';
import type { MapState } from '../src/v2/display/mapState';
import { cityContourPaths } from '../src/render/cityContours';

vi.mock('../src/render/live/contourInk', () => ({ createContourInk: vi.fn() }));
vi.mock('../src/render/composition', async actual => ({ ...(await actual<typeof import('../src/render/composition')>()), contourDrawOf: () => ({ detail: 'fixed', sparse: false, opacity: 1 }) }));
vi.mock('../../rust/bridge/fantasyPainting', () => ({ isFantasyStyle: () => false }));
vi.mock('../src/v2/terrainSettings', () => ({ effectiveTerrainSettings: () => ({ relief: 'hills' }) }));
vi.mock('../src/render/terrainStyle', () => ({ terrainStyle: (_style: string, colors?: { contour: string }) => ({ palette: { contour: colors?.contour ?? '#987654', contourOpacity: 0.4, contourThinW: 1, contourIndexW: 1.6 } }) }));
vi.mock('../src/render/cityContours', () => ({ cityContourPaths: vi.fn() }));

it('uses the displayed elevation field at every zoom, retains it across looks and never requests contour paths', () => {
  const raw = new Float32Array(16),
    displayed = new Float32Array(64);
  const map = {
    townContent: 0,
    resolved: { composition: { variant: 'atlas', recipe: { ground: { variant: 'atlas' } } }, ground: { style: 'atlas', contours: true }, palette: {} },
    native: { width: 6000, resolution: 4, height: raw, field: { n: 8, data: displayed }, caveMask: new Uint8Array() },
    world: { mapSize: 6000 },
    exportLayers: {},
    layers: () => ({ relief: true }),
  } as unknown as MapState;
  vi.mocked(createContourInk).mockReturnValue({ dispose: vi.fn() } as unknown as OverlayInk);
  const contours = new ContourInk(map);
  contours.createLiveInk({} as WebGL2RenderingContext);
  const source = vi.mocked(createContourInk).mock.lastCall![1];
  const first = source()!;
  expect(first).toMatchObject({ side: 8, size: 6000, intervals: [5, 5, 5] });
  expect(first.data).toBe(displayed);
  expect(source()).toBe(first);
  map.townContent++;
  expect(source()).toBe(first);
  const r = map.resolved!;
  map.resolved = { ...r, composition: { ...r.composition, recipe: { ...r.composition.recipe, ground: { ...r.composition.recipe.ground, variant: 'topographic' } } }, palette: { ...r.palette, colors: { ...r.palette.colors, contour: '#008000' } } };
  expect(source()).toMatchObject({ intervals: [20, 10, 5], rgba: [0, 128 / 255, 0, 0.4] });
  expect(source()!.data).toBe(displayed);
  map.exportLayers = { terrain: false };
  expect(source()).toBeUndefined();
  map.exportLayers = {};
  map.native = { ...map.native!, field: undefined };
  expect(source()!.data).toBe(raw);
  expect(source()!.side).toBe(4);
  expect(cityContourPaths).not.toHaveBeenCalled();
});
