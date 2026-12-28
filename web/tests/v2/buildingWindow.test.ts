import { expect, it } from 'vitest';
import type { Polygon } from '../../../rust/bridge/housesContract';
import { city3dScene } from '../../src/render/city3d/scene';
import { cityVolumePreview } from '../../src/v2/page/buildingWindow';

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
