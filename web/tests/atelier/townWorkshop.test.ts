import { example, level, part } from '../../src/v2/atelier/document';
import { designInside, fitOrigin, localPlot, offset, projectionOffset } from '../../src/v2/atelier/plotLimit';
import { editingPlot } from '../../src/v2/atelier/sharedPlot';
import { insidePlot } from '../../src/v2/atelier/plotLimit';
import { lotFrame } from '../../src/v2/atelier/lotFit';
import { drawTown, rollBuilding } from '../../src/v2/atelier/townWorkshop';
import { changeWorkshopBuilding, followWorkshopChange, projectWorkshopEdit } from '../../src/v2/atelier/workshopEdit';
import { applyBuildingEdits, buildingSignature, separateBuildingEdits, type BuildingEdit } from '../../src/v2/edits';
import type { V2Settings } from '../../src/v2/contracts';
import { rerollUrbanSeeds } from '../../src/v2/urbanSeeds';
import type { World } from '../../src/gen/types';
import { nativeCityRecords } from '../../src/v2/nativeProducts';
import { describe, it, expect } from 'vitest';
import type { PlacementBatch } from '../../../rust/bridge/urbanArchitecture';
import type { Parcel } from '../../../rust/bridge/urban';
import type { RustTownSnapshot } from '../../src/v2/rustUrban';
import { rectangle } from '../../src/v2/atelier/geometry';
import { city3dScene } from '../../src/render/city3d/scene';

const shape = rectangle({ x: 100, y: 100 }, { x: 144, y: 152 });
const parcel = {
  id: 'p',
  shape,
  front: [
    { x: 100, y: 100 },
    { x: 144, y: 100 },
  ],
} as Parcel;
const town = { partitions: [{ parcels: [parcel] }] } as unknown as RustTownSnapshot;
const bare = (seed = 'seed') => ({ options: { seed }, urban: { buildings: {} }, local: {} }) as unknown as V2Settings;
const draw = (scene: PlacementBatch, city = town, settings = bare()) => drawTown(scene, city, { settings, town: 'main' });
const source = {
  buildings: [
    {
      id: 'p/building',
      parcel_id: 'p',
      function: 'collective',
      recipe_id: 'silhouette',
      ground_z_m: 2,
      transform: { orientation_deg: 0 },
      culture: { culture: 'european-organic' },
      programme: { role: 'worship.monastery', wealth: 0.4, landmark: true },
      footprint: [rectangle({ x: 115, y: 110 }, { x: 130, y: 125 })],
      entrance: { x: 120, y: 100 },
      structural_features: [],
      volumes: [],
    },
  ],
} as unknown as PlacementBatch;

describe('Shared MU plots', () => {
  const box = (x: number, x2: number, y = 110, y2 = 120) => rectangle({ x, y }, { x: x2, y: y2 });
  const a = { ...source.buildings[0], id: 'a', footprint: [box(102, 118)], programme: { role: 'commerce.stable' } };
  const b = { ...a, id: 'b', footprint: [box(124, 140)], entrance: { x: 132, y: 100 } };
  const batch = { ...source, open_spaces: [], buildings: [a, b] };
  const main = { ...town, scene: batch, layouts: [{ blocks: [], quarters: [], streets: [], culture: 'european-organic' }], sites: [a, b].map(home => ({ id: home.id, parcel_id: 'p', surface: home.footprint })) } as unknown as RustTownSnapshot;
  const world = { stats: {}, debug: { v2RustCities: { main } }, settlements: [{ key: 'main', population: 4000, culture: 'european-organic' }] } as unknown as World;
  const edit = (x: number, y = 115) => ({ center: { x, y }, angle: 0, parcel: 'p', source: JSON.stringify(example(true)) });
  const visible = (w: World) => nativeCityRecords(w)!.main.scene!.buildings;

  it('reuses the untouched neighbour and its plot alias across two workshop changes', () => {
    const first = changeWorkshopBuilding(world, 'main', b.id, edit(126));
    const next = changeWorkshopBuilding(first, 'main', b.id, edit(127));
    expect(next.urban!.buildings[0]).toBe(first.urban!.buildings[0]);
    expect(next.urban!.buildings[1]).not.toBe(first.urban!.buildings[1]);
    expect(next.urban!.parcels).toBe(first.urban!.parcels);
    expect(nativeCityRecords(next)!.main.buildingIds).toEqual(visible(next).flatMap(b => b.footprint.map(() => b.id)));
  });

  it('accepts a party wall, rejects real overlap and reserves overhanging cellars', () => {
    const plot = editingPlot(shape, b, batch.buildings);
    expect(plot.holes).toHaveLength(1);
    expect(designInside(example(true), localPlot(plot, { x: 126, y: 115 }))).toBe(true);
    // A millimetre is the rounding of the town, a centimetre is not.
    expect(designInside(example(true), localPlot(plot, { x: 125.999, y: 115 }))).toBe(true);
    expect(designInside(example(true), localPlot(plot, { x: 125.99, y: 115 }))).toBe(false);
    const changed = changeWorkshopBuilding(world, 'main', b.id, edit(126));
    expect(visible(changed)[0]).toBe(a);
    expect(changed.urban!.buildings.map(h => (h as { nativeRequestId?: string }).nativeRequestId)).toEqual(['a', 'b']);
    expect(() => changeWorkshopBuilding(world, 'main', b.id, edit(125))).toThrow();
    const d = example(true);
    d.basements = 1;
    d.levels.unshift(level([part(box(-10, 8, -5, 5))]));
    const cellar = { ...edit(126), source: JSON.stringify(d) };
    expect(() => changeWorkshopBuilding(world, 'main', b.id, cellar)).toThrow();
    const next = changeWorkshopBuilding(world, 'main', b.id, { ...edit(128), source: cellar.source });
    expect(() => changeWorkshopBuilding(next, 'main', a.id, edit(111))).toThrow();
  });

  it('keeps the houses moved and removed by hand, on the map and in the saved one', () => {
    const shownOnly = changeWorkshopBuilding(world, 'main', b.id, edit(126));
    const [left, right] = shownOnly.urban!.buildings as (World['urban'] & object)['buildings'];
    const of = (house: typeof left, index: number, extra: Partial<BuildingEdit>): BuildingEdit => ({ type: 'building', settlement: 'main', index, nativeId: (house as { nativeId?: string }).nativeId, signature: buildingSignature(house), patch: {}, ...extra });
    const mods = [of(left, 0, { op: 'transform', transform: { dx: 0, dy: 25, angle: 0 } }), of(right, 1, { op: 'protect', keep: right }), of(right, 1, { op: 'transform', transform: { dx: 0, dy: 10, angle: 0 } })];
    const shown = applyBuildingEdits(shownOnly, mods).world;
    const next = changeWorkshopBuilding(shown, 'main', b.id, edit(128)),
      followed = followWorkshopChange(mods, shown, next, 'main', b.id);
    const { pristine, world: after } = separateBuildingEdits(next, followed);
    const top = (w: World, i: number) => Math.min(...w.urban!.buildings[i].poly.map(p => p.y));
    expect(top(after, 0)).toBeCloseTo(top(pristine, 0) + 25);
    expect(top(after, 1)).toBeCloseTo(top(pristine, 1) + 10);
    const reopened = applyBuildingEdits(structuredClone(pristine), followed);
    expect(reopened.skipped).toBe(0);
    expect(reopened.conflicts).toEqual([]);
    expect(reopened.world.urban!.buildings.map(h => h.poly)).toEqual(after.urban!.buildings.map(h => h.poly));
  });

  it('retains existing detached wings on both sides of a neighbour crossing the lot', () => {
    const wall = { ...b, footprint: [box(120, 124, 100, 152)] };
    const home = { ...a, footprint: [...a.footprint, box(130, 134)] };
    const plot = editingPlot(shape, home, [home, wall]);
    expect(plot.wings).toHaveLength(1);
    expect(insidePlot(home.footprint, plot)).toBe(true);
    expect(insidePlot([box(117, 129)], plot)).toBe(false);
    const rotated = localPlot(plot, { x: 102, y: 115 }, 30);
    expect(
      insidePlot(
        home.footprint.map(p => localPlot(p, { x: 102, y: 115 }, 30)),
        rotated,
      ),
    ).toBe(true);
    expect(insidePlot([box(130, 134)], editingPlot(shape, a, [a, wall]))).toBe(false);
  });

  it('restores two saved edits together, even when one uses the former site of the other', async () => {
    const run = async (x: number) => {
      const settings = { local: {}, options: { seed: 'seed' }, workshopBuildings: { 'main/a': edit(132), 'main/b': edit(x, 140) } } as unknown as V2Settings;
      return (await draw(batch, main, settings)).buildings;
    };
    const restored = await run(116);
    expect(restored[0].footprint).toEqual(b.footprint);
    expect(restored[1]).not.toBe(b);
    // A changed street has invalidated B, so the original B again prevents A.
    expect(await run(146)).toEqual(batch.buildings);
  });

  it('rerolls only the second id and reopens its exact accepted shape', async () => {
    const settings = { local: {}, options: { seed: 'seed' }, urban: { buildings: { 'main/b': { seed: 'stable-2' } } } } as unknown as V2Settings;
    const rolled = await rollBuilding(world, settings, 'main', 'b', () => true);
    expect(rolled).toBeDefined();
    const [left, right] = visible(rolled!.world);
    expect(left).toBe(a);
    expect(right.footprint).not.toEqual(b.footprint);
    expect(insidePlot(right.footprint, editingPlot(shape, b, batch.buildings))).toBe(true);
    const saved = structuredClone(rolled!.settings);
    expect(Object.keys(saved.workshopBuildings!)).toEqual(['main/b']);
    const restored = await draw(batch, main, saved);
    expect(restored.buildings[0]).toBe(a);
    expect(restored.buildings[1].footprint).toEqual(right.footprint);
    saved.urban!.buildings!['main/b'] = { seed: 'stable-3' };
    const again = await rollBuilding(rolled!.world, saved, 'main', 'b', () => true);
    expect(visible(again!.world)[0]).toBe(a);
    expect(visible(again!.world)[1].footprint).not.toEqual(right.footprint);
  });

  it('keeps the previous plan when there is no safe draw in a narrow strip', async () => {
    const wall = { ...a, footprint: [box(100, 141, 100, 152)] };
    const slim = { ...b, footprint: [box(141, 144)] };
    const scene = { ...batch, buildings: [wall, slim] };
    const w = { ...world, debug: { v2RustCities: { main: { ...main, scene } } } } as unknown as World;
    const settings = { local: {}, options: { seed: 'seed' }, urban: { buildings: { 'main/b': { seed: 'stable-4' } } } } as unknown as V2Settings;
    await expect(rollBuilding(w, settings, 'main', 'b', () => true)).rejects.toThrow(/sublot|sous-parcelle/);
    expect(visible(w)).toEqual([wall, slim]);
  });
});

describe('The buildings of the engine in a town', () => {
  it.each(['dwelling.house', 'worship.cathedral', 'commerce.stable', 'civic.hospital'])('keeps %s as the engine drew it, and lets the engine roll it', async role => {
    const home = { ...source.buildings[0], programme: { role, wealth: 0.5, landmark: true } };
    const scene = { ...source, buildings: [home], open_spaces: [] };
    expect(draw(scene)).toBe(scene);
    const main = { ...town, scene, sites: [{ id: home.id, parcel_id: 'p', surface: home.footprint }], layouts: [{ blocks: [], quarters: [], streets: [], culture: 'european-organic' }] };
    const world = { stats: {}, debug: { v2RustCities: { main } }, settlements: [{ key: 'main', population: 4000, culture: 'european-organic' }] } as unknown as World;
    const settings = bare();
    settings.urban!.buildings![`main/${home.id}`] = { seed: 'other' };
    expect(await rollBuilding(world, settings, 'main', home.id, () => true)).toBeUndefined();
  });
  it('keeps a fixed survey origin on an oblique lot, including after an asymmetric extension', () => {
    const origin = { x: 122, y: 126 },
      angle = 37;
    const plot = localPlot(shape, origin, angle);
    const d = example(true);
    d.levels[0].parts.push(part(rectangle({ x: 8, y: 0 }, { x: 15, y: 4 })));
    expect(designInside(d, plot)).toBe(true);
    const center = offset(origin, projectionOffset(d), angle);
    const after = projectWorkshopEdit(source.buildings[0], parcel, { center, angle, parcel: 'p', source: JSON.stringify(d) });
    const mapped = after.footprint.flatMap(p => p.outer);
    const expected = offset(origin, { x: -8, y: -5 }, angle);
    expect(mapped.some(q => Math.hypot(q.x - expected.x, q.y - expected.y) < 1e-6)).toBe(true);
    d.levels.push(level([part(rectangle({ x: 5, y: -1 }, { x: 86, y: 1 }))]));
    expect(designInside(d, plot)).toBe(false);
    expect(fitOrigin(d, plot)).toBeUndefined();
    const courtyard = { ...plot, holes: [rectangle({ x: 1, y: 1 }, { x: 3, y: 3 }).outer] };
    expect(designInside(example(true), courtyard)).toBe(false);
  });

  it('faces the street and rejects holes and parts over the boundary', () => {
    expect(Math.abs(lotFrame(parcel, source.buildings[0]).angle)).toBeCloseTo(180);
    const courtyard = { ...shape, holes: [rectangle({ x: 112, y: 114 }, { x: 128, y: 125 }).outer] };
    expect(insidePlot(source.buildings[0].footprint, courtyard)).toBe(false);
    expect(insidePlot([rectangle({ x: 114, y: 140 }, { x: 152, y: 150 })], shape)).toBe(false);
  });
  it('clips re-entrant plots even if all four corners of a building are on land', () => {
    const notch = {
      outer: [
        [0, 0],
        [12, 0],
        [12, 12],
        [7, 12],
        [7, 4],
        [5, 4],
        [5, 12],
        [0, 12],
      ].map(([x, y]) => ({ x, y })),
      holes: [],
    };
    expect(insidePlot([rectangle({ x: 1, y: 2 }, { x: 11, y: 10 })], notch)).toBe(false);
    expect(insidePlot([shape], shape)).toBe(true);
    expect(insidePlot(source.buildings[0].footprint, { outer: shape.outer.slice().reverse(), holes: [] })).toBe(true);
  });
  it('keeps urban care facilities in the medical family and provides editable envelopes', async () => {
    const { familyOf } = await import('../../src/v2/interiors/families');
    const { drawExterior } = await import('../../src/v2/atelier/lotFit');
    for (const [role, culture] of [
      ['civic.hospice', 'european-organic'],
      ['civic.infirmary', 'european-organic'],
      ['civic.clinic', 'cyberpunk'],
      ['civic.healer', 'barbarian'],
    ]) {
      expect(familyOf(role)).toBe('hospital');
      const design = await drawExterior(role, culture, 733, { width: 27, depth: 33, wealth: 0.4 }, 'auto');
      expect(design.role).toBe(role);
      expect(design.levels[0].parts.length).toBeGreaterThan(0);
    }
  });
});

it('lets the native allocation apply a pending fort choice before rerolling the old inn', async () => {
  const home = { ...source.buildings[0], programme: { role: 'commerce.inn', wealth: 0.6 } };
  const main = { ...town, scene: { ...source, buildings: [home] }, layouts: [{ streets: [], blocks: [], quarters: [] }] };
  const world = { debug: { v2RustCities: { main } }, settlements: [{ key: 'main' }] } as unknown as World;
  const settings = { urban: { local: { main: { parcels: { overrides: { parcels: { p: { role: 'defence.fort' } } } } } } } } as unknown as V2Settings;
  expect(await rollBuilding(world, settings, 'main', home.id, () => true)).toBeUndefined();
});

it('carries a bridge, both towers and the edited rooms through city projection and back', async () => {
  const { placedHouse } = await import('../../src/v2/interiors/card');
  const { workshopPlan } = await import('../../src/v2/interiors/workshop');
  const { planAt } = await import('../../src/v2/atelier/placement');
  const { area } = await import('../../src/v2/atelier/geometry');
  const d = example(false);
  const a = part(rectangle({ x: 0, y: 0 }, { x: 6, y: 6 }));
  const b = part(rectangle({ x: 14, y: 0 }, { x: 20, y: 6 }));
  const bridge = part(rectangle({ x: 0, y: 0 }, { x: 20, y: 6 }));
  d.levels = [level([a, b], 4), level([bridge], 3)];
  for (const l of d.levels) l.layout = { rooms: l.parts.map((p, body) => ({ kind: 'hall', body, area: area(p), outline: p.outer })), doors: [], windows: [], stairs: [], hearths: [] };
  const edit = { source: JSON.stringify(d), center: { x: 120, y: 125 }, angle: 90, parcel: 'p' };
  const home = projectWorkshopEdit(source.buildings[0], parcel, edit);
  const scene = city3dScene({ ...source, buildings: [home] });
  const { volumes, ground_z_m } = scene.buildings[0];
  expect(volumes).toHaveLength(3);
  const above = volumes.filter(v => v.z_m > ground_z_m);
  expect(above).toHaveLength(1);
  expect(above[0]).toMatchObject({ z_m: ground_z_m + 4, wall_height_m: 3 });
  const ground = volumes.filter(v => v.z_m === ground_z_m);
  expect(ground.map(v => area(v.footprint[0]))).toEqual([36, 36]);
  const house = placedHouse(home, [home])!;
  const prepared = await workshopPlan(house.atelier!);
  const plan = planAt(prepared, edit.center, edit.angle);
  expect(plan.storeys.map(s => s.rooms.map(r => r.area))).toEqual([[36, 36], [120]]);
  expect(plan.storeys[0].rooms[0].outline[0]).toEqual({ x: 123, y: 115 });
  expect(prepared.design.levels.map(l => l.parts.length)).toEqual([2, 1]);
  const lower = plan.cutaway(0, false);
  const upper = plan.cutaway(1, false);
  expect(upper.floor - lower.floor).toBeCloseTo(4);
  expect(lower.count).toBeGreaterThan(0);
  expect(upper.count).toBeGreaterThan(lower.count);
  expect(upper.data.every(Number.isFinite)).toBe(true);
  expect(lower.centre).toEqual(edit.center);
  expect(lower.corners).toContainEqual({ x: 123, y: 135 });
  expect(lower.corners).toContainEqual({ x: 123, y: 115 });
});

it('outlines both the tower and main hall from either pick, excluding the other building on their plot', async () => {
  const { buildingRings } = await import('../../src/v2/page/worldPicking');
  const buildings = ['castle', 'castle', 'stables'].map((nativeId, i) => ({ nativeId, nativeParcelId: 'p', kind: 'collective', poly: rectangle({ x: i * 8, y: 0 }, { x: i * 8 + 8, y: 8 }).outer }));
  const world = { urban: { buildings } } as unknown as World;
  for (const index of [0, 1]) {
    expect(buildingRings(world, { settlement: 'main', index, building: buildings[index] })).toEqual([buildings[0].poly, buildings[1].poly]);
  }
});
