import { expect, it, vi } from 'vitest';
import { courtFinish, withRuinedCourts } from '../../src/render/city/courtFinish';
import { DEFAULT_LAYERS, planColors, type TownStyleState } from '../../src/render/city/gl/styleTables';
import { buildCityScene } from '../../src/render/city/model/scene';
import type { CityAllocation, CityParcel } from '../../src/render/city/model/contract';
import { cityGlPlanMesh } from '../../src/render/city/gl/hostTools';

vi.mock('../../src/render/ultraPilot', () => ({ ultraTown: true }));

const home: CityAllocation = { demandId: 'd', role: 'dwelling.house', culture: 'european-organic', function: 'domestic', wealth: 0.81, landmark: false };

it('paves wealthy and public courts and leaves gardens, farms and working yards alone', () => {
  const finish = (changes: Partial<CityAllocation>, use = 'plot') => courtFinish({ use, allocation: { ...home, ...changes } });
  expect(finish({})).toBe('setts');
  expect(finish({ wealth: 0.49 })).toBeUndefined();
  expect(finish({ role: 'dwelling.mansion', wealth: 0.5 })).toBe('setts');
  expect(finish({ role: 'civic.townhall', wealth: 0.5, function: 'collective' }, 'compound')).toBe('setts');
  expect(finish({ role: 'civic.townhall', landmark: true, wealth: 0.5, function: 'collective' }, 'reserve')).toBe('setts');
  expect(finish({ culture: 'cyberpunk' })).toBe('slabs');
  for (const use of ['garden', 'reserve', 'residual', 'place', 'market', 'common']) expect(finish({}, use)).toBeUndefined();
  for (const role of ['dwelling.farm', 'commerce.stable', 'craft.smithy', 'open.garden', 'funerary.mausoleum']) expect(finish({ role, landmark: true })).toBeUndefined();
});

it('routes only the selected plots to the cached close paving pass independently of cadastral outlines', () => {
  const scene = buildCityScene([]);
  const shape = {
    outer: [
      { x: 0, y: 0 },
      { x: 8, y: 0 },
      { x: 8, y: 9 },
      { x: 0, y: 9 },
    ],
    holes: [],
  };
  const source: CityParcel['source'] = { shape, block: 0, use: 'plot', front: null, axis: { x: 1, y: 0 }, rank: 0 };
  scene.parcels = [home, { ...home, wealth: 0.2 }, { ...home, culture: 'cyberpunk' }].map((allocation, index) => ({
    index, use: 'plot', shape, allocation, layout: 0, block: 0, zone: 'residential', peripheral: false, source,
  }));
  const changed = withRuinedCourts(scene, [
    { parcel: 0, building: { historicalCondition: 'partial-ruin' } },
    { parcel: 2, building: { programme: { state: 'ruined' } } },
  ]);
  expect(changed.parcels.map(courtFinish)).toEqual([undefined, undefined, undefined]);
  expect(changed.parcels[1]).toBe(scene.parcels[1]);
  const restored = withRuinedCourts(scene, [{ parcel: 0, building: { historicalCondition: 'vacant' } }]);
  expect(restored).toBe(scene);
  expect(restored.parcels.map(courtFinish)).toEqual(['setts', undefined, 'slabs']);
  const mesh = cityGlPlanMesh(scene);
  const state: TownStyleState = { view: 'buildings', palette: 'terrain', layers: { ...DEFAULT_LAYERS, parcelOverlay: false }, buildingsVisible: false, diagnostic: 'none', lod: 'close', roof: 'crafted', live: { activityGround: true, roadLook: 'natural', emphasis: 1 } };
  const colors = planColors(scene, mesh, state);
  const at = mesh.layers.parcels.features[0] * 4;
  expect(colors.draws.courts).toBe(true);
  expect([...colors.fill.slice(at, at + 12)]).toEqual([1, 0, 0, 0, 0, 0, 0, 0, 2, 0, 0, 0]);
  for (const change of [{ lod: 'far' }, { lod: 'near' }, { view: 'roles' }, { diagnostic: 'access' }, { roof: 'v2' }, { palette: 'parchment' }, { live: undefined }] as Partial<TownStyleState>[]) {
    expect(planColors(scene, mesh, { ...state, ...change }).draws.courts).toBeFalsy();
  }
});
