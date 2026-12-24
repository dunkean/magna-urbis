import { expect, it } from 'vitest';
import type { PlacedBuilding } from '../../rust/bridge/urbanArchitecture';
import { translateBuilding, translateLand } from '../src/render/translateTown';

const massing = () => [
  {
    eave_m: 5,
    ridges: [[1, 2, 3, 4]],
    footing: { terrace: { ring: [[1, 2]], wall_m: 1 } },
    volumes: [{ ring: [[1, 2]], ridges: [[1, 2, 3, 4]], pans: [[1, 2, 9, 3, 4, 9]], gables: [[1, 2, 9]], pan_snow_sources: [null, [1, 2, 9]], features: [{ kind: 'dome', x: 1, y: 2, h: 3 }] }],
  },
];
const moved = [
  {
    eave_m: 5,
    ridges: [[11, 22, 13, 24]],
    footing: { terrace: { ring: [[11, 22]], wall_m: 1 } },
    volumes: [{ ring: [[11, 22]], ridges: [[11, 22, 13, 24]], pans: [[11, 22, 9, 13, 24, 9]], gables: [[11, 22, 9]], pan_snow_sources: [null, [11, 22, 9]], features: [{ kind: 'dome', x: 11, y: 22, h: 3 }] }],
  },
];

it('moves the roofs and volumes of a building with its town', () => {
  const building = { transform: { origin: { x: 0, y: 0 } }, footprint: [], roof_footprint: [], courtyards: [], circulation: [], entrance: { x: 0, y: 0 }, structural_features: [], volumes: [], programme: { role: 'house', massing: massing() } } as unknown as PlacedBuilding;
  expect((translateBuilding(building, 10, 20) as unknown as { programme: unknown }).programme).toEqual({ role: 'house', massing: moved });
  expect(translateLand([{ id: 'site', programme: { massing: massing() } }], 10, 20)).toEqual([{ id: 'site', programme: { massing: moved } }]);
});
