import { expect, it } from 'vitest';
import type { Polygon } from '../../../rust/bridge/housesContract';
import { city3dScene } from '../../src/render/city3d/scene';
import { buildingDefaults } from '../../src/v2/buildingDefaults';
import { standalonePreview, cityVolumePreview } from '../../src/v2/page/buildingWindow';
import { standaloneVolume, validateStandaloneBuilding } from '../../src/v2/standaloneBuildings';

it('varies automatic lot dimensions and wealth reproducibly', () => {
  const defaults = (seed: string) => buildingDefaults('medieval', 'dwelling', seed);
  const a = defaults('first'),
    b = defaults('second');
  expect(defaults('first')).toEqual(a);
  expect([a.width, a.depth]).not.toEqual([b.width, b.depth]);
  expect(a.wealth).not.toBe(b.wealth);
});

it('previews the footprint and roof of the exact standalone draft', () => {
  const shape = {
    outer: [
      { x: -5, y: -3 },
      { x: 5, y: -3 },
      { x: 5, y: 3 },
      { x: -5, y: 3 },
    ],
    holes: [],
  };
  const volume = standaloneVolume({ pack: 'AS-CHI', function: 'workshop', floors: 2, height: 8, parts: [{ label: 'mill-house', shape, massing: { floors: 2, roof: 'hip', eave_m: 6, rise_m: 2, wall: 'brick', cover: 'tile', ridges: [[-2, 0, 2, 0]] } }] });
  const draft = validateStandaloneBuilding({ id: 'standalone-1', center: { x: 100, y: 200 }, angle: 0, ruin: false, culture: 'chinese', role: 'craft.mill', lot: [12, 16], seed: 'test', ...volume });
  const preview = standalonePreview(draft, 'workshop');
  const [building] = city3dScene(preview.scene).buildings;
  expect(building.footprint).toEqual(preview.plan.footprint);
  expect(preview.plan.parcel!.outer[0]).toEqual({ x: 94, y: 192 });
  expect(building.footprint[0].outer[0]).toEqual({ x: 95, y: 197 });
  expect(preview.plan.ridges).toEqual([
    [
      { x: 98, y: 200 },
      { x: 102, y: 200 },
    ],
  ]);
  expect(building.volumes[0].roof_system).toBe('RF-HIP');
});

const lot: Polygon = {
  outer: [
    { x: 4084, y: 4080 },
    { x: 4108, y: 4080 },
    { x: 4108, y: 4112 },
    { x: 4084, y: 4112 },
  ],
  holes: [],
};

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
