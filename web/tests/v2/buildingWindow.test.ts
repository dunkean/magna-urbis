import { afterEach, expect, it, vi } from 'vitest';
import { planUrbanBuildings } from '../../../rust/bridge/architecture';
import { defaultHouseConfig } from '../../../rust/bridge/houses';
import type { Polygon } from '../../../rust/bridge/housesContract';
import type { PlacedBuilding } from '../../../rust/bridge/urbanArchitecture';
import { city3dScene } from '../../src/render/city3d/scene';
import { cityVolumePreview, generatedBuildingRequest } from '../../src/v2/page/buildingWindow';

vi.mock('../../../rust/bridge/houses', async importOriginal => {
  const actual = await importOriginal<typeof import('../../../rust/bridge/houses')>();
  const { readFile } = await import('node:fs/promises');
  return {
    ...actual,
    compileHousesModule: async () => WebAssembly.compile(await readFile(new URL('../../../rust/pkg/houses/magna_urbis_houses_wasm_bg.wasm', import.meta.url))),
  };
});

afterEach(() => vi.restoreAllMocks());

const lot: Polygon = {
  outer: [{ x: 4084, y: 4080 }, { x: 4108, y: 4080 }, { x: 4108, y: 4112 }, { x: 4084, y: 4112 }],
  holes: [],
};

it('gives Generate a fresh seed and a different house on the same lot', async () => {
  vi.spyOn(Math, 'random').mockReturnValue(0.125);
  const config = { ...defaultHouseConfig(), seed: 'fixed-building', count: 1 };
  const initial = generatedBuildingRequest(lot, 'dwelling', 'medieval', config),
    rerolled = generatedBuildingRequest(lot, 'dwelling', 'medieval', config, true);
  expect(initial.seed).toBe(config.seed);
  expect(rerolled.seed).not.toBe(initial.seed);
  expect(rerolled.config?.seed).toBe(rerolled.seed);

  const first = await planUrbanBuildings({ schema_version: '1', requests: [initial] });
  const second = await planUrbanBuildings({ schema_version: '1', requests: [rerolled] });
  expect(first.buildings, JSON.stringify(first.refusals)).toHaveLength(1);
  expect(second.buildings, JSON.stringify(second.refusals)).toHaveLength(1);
  const geometry = (building: PlacedBuilding) => ({
    footprint: building.footprint,
    roof: building.roof_footprint,
    bodies: building.volumes.map(v => [v.wall_height_m, v.roof_height_m, v.roof_system]),
  });
  expect(geometry(second.buildings[0])).not.toEqual(geometry(first.buildings[0]));
});

it('raises a building without a native id into a preview using its mapped footprint, height and roof', () => {
  const preview = cityVolumePreview({ kind: 'house', poly: lot.outer, height: 8, storeys: 2, roof: 'gable', material: 'brick' }, 'town:0', 'medieval');
  expect(preview).toBeDefined();
  const [building] = city3dScene(preview!.scene).buildings;
  expect(building.footprint).toEqual([lot]);
  const [volume] = building.volumes;
  expect(volume.wall_height_m + volume.roof_height_m).toBeCloseTo(8);
  expect(volume.roof_system).toBe('RF-GABLE');
  expect(volume.roof_mesh?.faces.length).toBeGreaterThan(0);
  expect(preview!.plan.ridges).toHaveLength(1);
});
