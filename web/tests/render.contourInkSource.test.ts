import { afterEach, expect, it, vi } from 'vitest';
import { ContourInk } from '../src/v2/display/contours';
import { createContourInk, type ContourInkSource } from '../src/render/live/contourInk';
import { cityContourPaths, cityContourPathsPending } from '../src/render/cityContours';
import { effectiveTerrainSettings } from '../src/v2/terrainSettings';
import type { MapState } from '../src/v2/display/mapState';
import { prepareContourTiles } from '../src/render/cartography/contourTiles';
import { strokeSegments } from '../src/render/gpu/tessellate';

vi.mock('../src/render/live/contourInk', () => ({ createContourInk: vi.fn() }));

it('splits a map-spanning isoline into bounded uploads with identical normals at a mixed-detail tile seam', () => {
  const transfer: Transferable[] = [];
  const tiles = prepareContourTiles({ thin: 'M1,3L30,3L38,3L40,4L40.4,4.4L42,6L157,6', index: '' }, 160, 8, transfer).thin;
  expect(tiles.length).toBe(16);
  expect(tiles.every(t => t.maxX - t.minX <= 10 && t.full.points.length / 2 <= 4096)).toBe(true);
  expect(new Set(transfer).size).toBe(transfer.length);
  const options = { width: 1, cap: 'butt' as const, join: 'round' as const, miterLimit: 2, contourLine: true as const };
  const left = strokeSegments(tiles[3].far!, options, false).segments;
  const right = strokeSegments(tiles[4].full, options, false).segments;
  expect([...left.slice(-6, -4)]).toEqual([...right.slice(0, 2)]);
  expect([...left.slice(-2)]).toEqual([...right.slice(4, 6)]);
});
vi.mock('../src/render/composition', async importOriginal => ({ ...(await importOriginal<typeof import('../src/render/composition')>()), contourDrawOf: () => ({ detail: 'fixed', sparse: false, opacity: 1 }) }));
vi.mock('../../rust/bridge/fantasyPainting', () => ({ isFantasyStyle: () => false }));
vi.mock('../src/v2/terrainSettings', () => ({ effectiveTerrainSettings: vi.fn(() => ({ relief: 'hills' })) }));
vi.mock('../src/render/terrainStyle', () => ({ terrainStyle: (_style: string, colors?: { contour: string }) => ({ palette: { contour: colors?.contour ?? '#987654', contourOpacity: 0.4, contourThinW: 1, contourIndexW: 1.6 } }) }));
vi.mock('../src/render/cityContours', () => ({ cityContourPaths: vi.fn(), cityContourPathsPending: vi.fn(), cityContoursPending: () => 1 }));
afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

it('does not record the nonzero-interval placeholder while the fixed terrain set is still in its worker', () => {
  vi.useFakeTimers();
  const map = {
    resolved: { composition: { recipe: { ground: { look: 'atlas', variant: 'atlas' } } }, ground: { style: 'atlas', contours: true }, palette: {} },
    native: { width: 6000, caveMask: new Uint8Array() },
    world: { mapSize: 6000 },
    exportLayers: {},
    layers: () => ({ relief: true }),
  } as unknown as MapState;
  let source!: (scale: number) => ContourInkSource | null | undefined;
  vi.mocked(createContourInk).mockImplementation((_gl, read) => {
    source = read;
    return undefined;
  });
  const contours = new ContourInk(map);
  contours.createLiveInk({} as WebGL2RenderingContext);
  vi.mocked(cityContourPaths).mockReturnValue({ step: 5, thin: '', index: '' });
  vi.mocked(cityContourPathsPending).mockReturnValue(true);
  expect(source(1)).toBeNull();
  vi.mocked(cityContourPathsPending).mockReturnValue(false);
  vi.mocked(cityContourPaths).mockReturnValue({ step: 5, thin: 'M0.00,0.00L10.00,20.00', index: 'M20.00,30.00L40.00,50.00' });
  const retained = source(1)!;
  retained.applyLook?.();
  expect(retained.list.ops).toHaveLength(2);
  const first = retained.list.ops[0];
  if (first.type !== 'stroke' || first.paint.kind !== 'color') throw new Error('Expected retained contour strokes');
  expect(first.widthAt?.(8)).toBeCloseTo(0.8);
  expect(source(1)!.list).toBe(retained.list);
  expect(source(1)).toBe(retained);
  map.resolved = { ...map.resolved!, palette: { ...map.resolved!.palette, colors: { ...map.resolved!.palette.colors, contour: '#008000' } } };
  const recoloured = source(1)!;
  expect(recoloured.list).toBe(retained.list);
  expect(first.paint.rgba[0]).toBeCloseTo(152 / 255);
  recoloured.applyLook?.();
  expect(first.paint.rgba[0]).toBe(0);
  expect(first.paint.rgba[1]).toBeCloseTo(128 / 255);
  expect(first.paint.rgba[3]).toBeCloseTo(0.4);
  retained.applyLook?.();
  expect(first.paint.rgba[0]).toBeCloseTo(152 / 255);
  for (let i = 0; i < 20; i++) contours.contourLook();
  expect(effectiveTerrainSettings).toHaveBeenCalledTimes(1);
  map.townContent = 1;
  contours.contourLook();
  expect(effectiveTerrainSettings).toHaveBeenCalledTimes(2);
  expect(source(1)).toBe(recoloured);
  expect(source(1)!.list).toBe(retained.list);
  map.exportLayers.terrain = false;
  map.townContent++;
  expect(source(1)).toBeUndefined();
  map.exportLayers.terrain = true;
  map.townContent++;
  expect(source(1)!.list).toBe(retained.list);
  // Appearance.apply bumps townContent before replacing the resolved inputs: an intervening lookup must not
  // cache the previous look under the incoming revision and serve atlas geometry/ink to topographic.
  map.townContent++;
  source(1);
  const beforeSwitch = source(1)!;
  const r = map.resolved!;
  map.resolved = { ...r, composition: { ...r.composition, recipe: { ...r.composition.recipe, ground: { ...r.composition.recipe.ground, variant: 'topographic' } } } };
  vi.mocked(cityContourPaths).mockReturnValue({ step: 2.5, thin: 'M5.00,5.00L15.00,25.00', index: 'M25.00,35.00L45.00,55.00' });
  expect(source(1)!.list).not.toBe(beforeSwitch.list);
  expect(vi.mocked(cityContourPaths).mock.lastCall?.[3]).toBe(true);
  const calls = vi.mocked(effectiveTerrainSettings).mock.calls.length;
  map.settings = {} as NonNullable<MapState['settings']>;
  contours.contourLook();
  expect(effectiveTerrainSettings).toHaveBeenCalledTimes(calls + 1);
});

it('streams the fine geometry of the visible contour tile and preserves the held coarse paths elsewhere', () => {
  const paths = { step: 1, thin: 'M40,20L40.5,20.1L42,22L52,21M4800,4800L4800.5,4801L4820,4810', index: '' };
  const map = {
    resolved: { composition: { recipe: { ground: { look: 'atlas', variant: 'atlas' } } }, ground: { style: 'atlas', contours: true }, palette: {} },
    native: { width: 6000, caveMask: new Uint8Array() },
    world: { mapSize: 6000 },
    exportLayers: {},
    layers: () => ({ relief: true }),
  } as unknown as MapState;
  let source!: (scale: number) => ContourInkSource | null | undefined;
  vi.mocked(createContourInk).mockImplementation((_gl, read) => {
    source = read;
    return undefined;
  });
  vi.mocked(cityContourPaths).mockReturnValue(paths);
  vi.mocked(cityContourPathsPending).mockReturnValue(false);
  new ContourInk(map).createLiveInk({} as WebGL2RenderingContext);
  const base = source(1)!;
  const near = { minX: 0, minY: 0, maxX: 100, maxY: 100 },
    far = { minX: 4700, minY: 4700, maxX: 4900, maxY: 4900 };
  const local = base.refine!(near, base.list)!;
  expect(local.areas).toHaveLength(1);
  expect(base.refine!(near, base.list)!.list).toBe(local.list);
  expect(base.refine!(near, local.list)).toBeUndefined();
  const a = base.list.ops.at(-1),
    b = local.list.ops.at(-1);
  if (a?.type !== 'stroke' || b?.type !== 'stroke') throw Error('Expected tiled contour strokes');
  expect(b.paths[0].geometry(1).points.length).toBeGreaterThan(a.paths[0].geometry(1).points.length);
  expect(b.paths[1]).toBe(a.paths[1]);
  const remote = base.refine!(far, local.list)!;
  expect(remote.areas).toHaveLength(1);
  expect(base.refine!(far, remote.list)).toBeUndefined();
});
