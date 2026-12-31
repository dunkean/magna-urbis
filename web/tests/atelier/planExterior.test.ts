import { expect, it } from 'vitest';
import { projectCity } from '../../src/v2/atelier/projection';
import { planExterior } from '../../src/v2/atelier/planExterior';
import { level, part } from '../../src/v2/atelier/document';
import { rectangle } from '../../src/v2/atelier/geometry';
import type { Design, InteriorPlan } from '../../src/v2/atelier/types';
import { standaloneFarmstead } from '../../src/v2/standaloneBuildings';
import { city3dFarmBuildings, city3dFarmSources } from '../../src/render/city3d/display';
import { eachBuildingTriangle, isBuildingProjection } from '../../src/render/urbanBuildingGeometry';
import { LIT_WINDOW, OPENING } from '../../src/render/city3d/materials';

it('replaces MU openings with the measured thresholds and only caps actual hearths', () => {
  const shape = rectangle({ x: -6, y: -4 }, { x: 6, y: 4 });
  const d: Design = { version: 1, role: 'dwelling', variant: 'auto', name: 'Maison', culture: 'european-organic', seed: 631, levels: [level([part(shape)], 3.3)] };
  const city = projectCity(d, { x: 0, y: 0 });
  // This is the native raised decoration that survived suppressing only
  // craftedRoofFitting. It must not be copied as a second chimney.
  const volumes = city.pieces![0].massing.volumes!;
  volumes.push({
    ...volumes[0],
    minor: true,
    base_m: 4,
    eave_m: 6,
    roof: 'flat',
    rise_m: 0,
    pans: [],
    gables: [],
    ring: [
      [-2, -1],
      [-1.4, -1],
      [-1.4, -0.4],
      [-2, -0.4],
    ],
  });
  const input = city3dFarmBuildings(city3dFarmSources([standaloneFarmstead(city)], undefined, undefined), {});
  const plan: InteriorPlan = {
    recipe: 'house',
    culture: d.culture,
    storeys: [
      {
        rooms: [{ outline: shape.outer, kind: 'hall', area: 96, body: 0 }],
        stairs: [],
        hearths: [],
        doors: [{ at: { x: 3, y: 4 }, along: { x: 1, y: 0 }, rooms: [0, null], width: 1.2, front: true }],
        windows: [{ at: { x: -2, y: 4 }, along: { x: 1, y: 0 }, room: 0, width: 0.9 }],
      },
    ],
    attic: false,
    fallback: 0,
    faults: [],
  };
  const inspect = () => {
    const { buildings, accents } = planExterior(input, d, plan);
    const first = buildings[0];
    if (isBuildingProjection(first)) throw Error('Missing house volumes');
    expect(first.volumes.some(v => v.role === 'minor')).toBe(false);
    expect(input[0].volumes?.some(v => v.role === 'minor')).toBe(true);
    const centers: number[] = [],
      doors: number[] = [];
    for (const b of buildings)
      eachBuildingTriangle(
        b,
        t => {
          if ([OPENING, LIT_WINDOW].includes(t.material ?? '')) {
            const xs = t.points.map(p => p[0]);
            (t.entrance ? doors : centers).push(Math.round((Math.min(...xs) + Math.max(...xs)) / 2));
          }
          expect(t.material ?? '').not.toContain('chimney');
        },
        false,
        undefined,
        0,
        false,
        true,
        true,
      );
    return { doors, centers, chimney: accents.faces.some(f => f.material.includes('chimney')) };
  };
  expect(inspect()).toEqual({ doors: [3, 3], centers: [-2, -2], chimney: false });
  plan.storeys[0].windows = [];
  plan.storeys[0].hearths = [{ outline: rectangle({ x: -3, y: -2 }, { x: -2, y: -1 }).outer }];
  expect(inspect()).toEqual({ doors: [3, 3], centers: [], chimney: true });
  // The wall and deck are above the plot, but the measured plan is
  // identical. Both openings must move by the height of the stilts.
  volumes[0].stilts_m = 1.97;
  volumes[0].minor = true;
  plan.storeys[0].windows = [{ at: { x: -2, y: 4 }, along: { x: 1, y: 0 }, room: 0, width: 0.9 }];
  const raised = city3dFarmBuildings(city3dFarmSources([standaloneFarmstead(city)], undefined, undefined), {});
  const result = planExterior(raised, d, plan);
  const z: number[] = [];
  for (const b of result.buildings)
    eachBuildingTriangle(
      b,
      t => {
        if ([OPENING, LIT_WINDOW].includes(t.material ?? '')) z.push(Math.min(...t.points.map(p => p[2])));
      },
      false,
      undefined,
      0,
      false,
      true,
      true,
    );
  expect(z.sort()).toEqual([1.98, 1.98, 2.9, 2.9]);
});
