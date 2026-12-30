import { expect, it } from 'vitest';
import { keptCity, keptIsolatedScene } from '../../src/v2/atelier/citySource';
import { readDesign } from '../../src/v2/atelier/document';
import { rectangle } from '../../src/v2/atelier/geometry';
import { isolatedSiteDesign } from '../../src/v2/atelier/isolatedSites';
import type { CityPlacementRequest } from '../../src/ui/urbanSilhouettes';

const first = rectangle({ x: 4401, y: 4402 }, { x: 4411, y: 4412 });
const equipment = rectangle({ x: 4414, y: 4402 }, { x: 4417, y: 4410 });
const mass = { floors: 2, eave_m: 6.4, rise_m: 1.2, roof: 'gable', ridges: [[4406, 4402, 4406, 4412]], wall: 'timber', cover: 'thatch' };

function site() {
  const request = {
    id: 'preview-atelier:test', parcel_id: 'p-1', function: 'workshop',
    culture: { culture: 'european-organic', pack: 'european-organic', mode: 'historical_inspired', borrowing: null },
    preview: [first, equipment],
    accesses: [],
    terrain: { ground_z_m: 10 },
    programme: {
      role: 'craft.activity',
      activity: { template: 'forest_sawmill', archetypes: ['tool_shed', 'sawpit'], forms: ['shed', 'pit'] },
      massing: [mass, { ...mass, floors: 0, eave_m: 0.3, rise_m: 0, roof: 'flat', ridges: [] }],
    },
  };
  return request;
}

it('opens and saves the native floors and retains the installation only as exterior', async () => {
  const request = site();
  const design = await isolatedSiteDesign([request as unknown as CityPlacementRequest], 'Sawmill');
  const reopened = readDesign(JSON.stringify(design));
  expect(reopened.levels).toHaveLength(2);
  expect(reopened.levels.flatMap(l => l.parts.map(p => p.siteBody))).toEqual([0, 0]);
  expect(reopened.isolated?.bodies.map(b => [b.archetype, b.form, !!b.installation])).toEqual([
    ['tool_shed', 'shed', false], ['sawpit', 'pit', true],
  ]);
  expect(keptCity(reopened)?.pieces?.map(p => [p.label, p.massing.floors, p.massing.eave_m])).toEqual([
    ['shed', 2, 6.4], ['pit', 0, 0.3],
  ]);
  expect(keptIsolatedScene(reopened)?.buildings[0]).toMatchObject({
    id: request.id, programme: { activity: request.programme.activity },
  });
});

it('refuses misaligned native arrays without creating an editor document', async () => {
  const request = site();
  request.programme.activity.forms.pop();
  await expect(isolatedSiteDesign([request as unknown as CityPlacementRequest], 'Invalid site')).rejects.toThrow();
});
