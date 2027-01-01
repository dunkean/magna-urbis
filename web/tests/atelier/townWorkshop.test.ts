import { example, level, part } from '../../src/v2/atelier/document';
import { designInside, fitOrigin, localPlot, offset, projectionOffset } from '../../src/v2/atelier/plotLimit';
import { editingPlot } from '../../src/v2/atelier/sharedPlot';
import { insidePlot } from '../../src/v2/atelier/plotLimit';
import { lotFrame } from '../../src/v2/atelier/lotFit';
import { engineScene, engineWorld } from '../../src/v2/atelier/townScene';
import { drawTown, drawTowns, rollBuilding, runTowns } from '../../src/v2/atelier/townWorkshop';
import { changeWorkshopBuilding, followWorkshopChange, projectWorkshopEdit } from '../../src/v2/atelier/workshopEdit';
import { applyBuildingEdits, buildingSignature, separateBuildingEdits, type BuildingEdit } from '../../src/v2/edits';
import type { V2Settings } from '../../src/v2/contracts';
import { rerollUrbanSeeds } from '../../src/v2/urbanSeeds';
import type { World } from '../../src/gen/types';
import { nativeCityRecords } from '../../src/v2/nativeProducts';
import { describe, it, expect } from 'vitest';
import type { PlacementBatch, PlacedBuilding } from '../../../rust/bridge/urbanArchitecture';
import type { Parcel } from '../../../rust/bridge/urban';
import type { RustTownSnapshot } from '../../src/v2/rustUrban';
import { rectangle } from '../../src/v2/atelier/geometry';
import { readMassing } from '../../src/render/cityMassing';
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
/** Another draw of every building of the town. */
const rerolled = (i: number) => {
  const settings = bare();
  for (let n = 0; n < i; n++) rerollUrbanSeeds(settings, ['main'], 'houses');
  return settings;
};
const draw = (scene: PlacementBatch, city = town, settings = bare()) => drawTown(scene, city, { settings, town: 'main' }, () => true);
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

it('previews distinct compact kasbahs in a secondary town without editing the map, then replays the accepted design', async () => {
  const shape = rectangle({ x: 100, y: 100 }, { x: 133.2, y: 133.2 });
  const home = { ...source.buildings[0], culture: { culture: 'medina' }, programme: { role: 'defence.kasbah', landmark: true, wealth: 0.38 } };
  const scene = { ...source, buildings: [home], open_spaces: [] };
  const city = { scene, partitions: [{ parcels: [{ ...parcel, shape, front: shape.outer.slice(0, 2) }] }], sites: [{ id: home.id, parcel_id: 'p', surface: home.footprint }], layouts: [{ blocks: [], quarters: [], streets: [], culture: 'medina' }] };
  const world = { stats: {}, debug: { v2RustCities: { village: city } }, settlements: [{ key: 'village', population: 900, culture: 'medina' }] } as unknown as World;
  const settings = (seed: string) => ({ options: { seed: 'seed' }, urban: { buildings: { ['village/' + home.id]: { seed } } }, local: {} }) as unknown as V2Settings;
  const first = (await rollBuilding(world, settings('A'), 'village', home.id, () => true))!;
  const shown = nativeCityRecords(first.world)!.village.scene!.buildings[0];
  const next = (await rollBuilding(world, settings('B'), 'village', home.id, () => true, shown))!;
  const accepted = nativeCityRecords(next.world)!.village.scene!.buildings[0];
  expect(nativeCityRecords(world)!.village.scene!.buildings[0]).toBe(home);
  expect(insidePlot(accepted.footprint, shape)).toBe(true);
  expect(accepted.footprint.map(p => JSON.stringify(p)).sort()).not.toEqual(shown.footprint.map(p => JSON.stringify(p)).sort());
  const reopened = await drawTowns(world, next.settings, () => true);
  expect(nativeCityRecords(reopened)!.village.scene!.buildings[0]).toEqual(accepted);
});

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
    expect(designInside(example(true), localPlot(plot, { x: 125.999, y: 115 }))).toBe(false);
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

describe('Monuments of the workshop in a town', () => {
  it('leaves the houses to the engine, drawn and rolled', async () => {
    const home = { ...source.buildings[0], programme: { role: 'dwelling.house', wealth: 0.5 } };
    const scene = { ...source, buildings: [home], open_spaces: [] };
    expect(await draw(scene)).toBe(scene);
    const main = { ...town, scene, sites: [{ id: home.id, parcel_id: 'p', surface: home.footprint }], layouts: [{ blocks: [], quarters: [], streets: [], culture: 'european-organic' }] };
    const world = { stats: {}, debug: { v2RustCities: { main } }, settlements: [{ key: 'main', population: 4000, culture: 'european-organic' }] } as unknown as World;
    const settings = bare();
    settings.urban!.buildings![`main/${home.id}`] = { seed: 'other' };
    expect(await rollBuilding(world, settings, 'main', home.id, () => true)).toBeUndefined();
  });
  it('rerolls a single stable in the inspector and replays its accepted seed without touching neighbours', async () => {
    const home = { ...source.buildings[0], programme: { role: 'commerce.stable', wealth: 0.6 } };
    const neighbour = { ...source.buildings[0], id: 'q/b', parcel_id: 'q', roof_footprint: [] };
    const main = { ...town, scene: { ...source, open_spaces: [], buildings: [home, neighbour] }, sites: [{ id: 'p/request', parcel_id: 'p', surface: home.footprint }], layouts: [{ blocks: [], quarters: [], streets: [], culture: 'european-organic' }] };
    let world = { stats: {}, debug: { v2RustCities: { main } }, settlements: [{ key: 'main', population: 4000, culture: 'european-organic' }] } as unknown as World;
    const settings = { options: { seed: 'seed' }, urban: { buildings: {} }, local: {} } as unknown as V2Settings;
    const shapes = new Set<string>(),
      ranges = new Set<number>();
    for (let i = 0; i < 8; i++) {
      settings.urban!.buildings!['main/p/request'] = { seed: 'test-' + i };
      const next = await rollBuilding(world, settings, 'main', home.id, () => true);
      expect(next).toBeDefined();
      world = next!.world;
      const scene = nativeCityRecords(world)!.main.scene!;
      const drawn = scene.buildings[0];
      expect(scene.buildings[1]).toBe(neighbour);
      expect(insidePlot(drawn.footprint, shape)).toBe(true);
      shapes.add(JSON.stringify(drawn.footprint));
      ranges.add(drawn.footprint.length);
      expect(city3dScene(scene).buildings[0].volumes.length).toBeGreaterThan(0);
      const full = await draw(main.scene, main as unknown as RustTownSnapshot, next!.settings);
      expect(full.buildings[0]).toEqual(drawn);
    }
    expect(shapes.size).toBe(8);
    expect(ranges.size).toBeGreaterThanOrEqual(2);
  });
  it('recognises roofed service previews without converting empty land, open sites or household deficits', async () => {
    const programme = { role: 'commerce.stable', deficit: { cause: 'pente' }, massing: [{ roof: 'gable', eave_m: 4, cover: 'tile' }] };
    const home = { ...source.buildings[0], function: 'open_space' as const, diagnostics: ['silhouette:preview'], programme };
    const run = async (item: PlacedBuilding) => (await draw({ ...source, buildings: [item] })).buildings[0];
    const visible = await run(home);
    expect(visible.function).toBe('workshop');
    expect(home.function).toBe('open_space');
    expect(visible.footprint).not.toEqual(home.footprint);
    for (const plain of [
      { ...home, diagnostics: [] },
      { ...home, domestic_units: 1 },
      { ...home, programme: { ...programme, role: 'open.common' } },
      { ...home, programme: { ...programme, massing: [] } },
    ])
      expect(await run(plain)).toBe(plain);
  });
  it('varies compact stables and respects a tapering frontage on every draw', async () => {
    const triangle = {
      ...parcel,
      shape: {
        outer: [
          { x: 100, y: 100 },
          { x: 120, y: 100 },
          { x: 100, y: 118 },
        ],
        holes: [],
      },
      front: [
        { x: 100, y: 100 },
        { x: 120, y: 100 },
      ],
    };
    const home = { ...source.buildings[0], programme: { role: 'horse_stable' }, footprint: [rectangle({ x: 101, y: 101 }, { x: 109, y: 108 })] };
    const city = { partitions: [{ parcels: [triangle] }] } as unknown as RustTownSnapshot;
    const forms = new Set<string>();
    for (let i = 0; i < 6; i++) {
      const after = await draw({ ...source, buildings: [home] }, city, rerolled(i));
      const parts = after.buildings[0].footprint;
      expect(after.buildings[0]).not.toBe(home);
      expect(insidePlot(parts, triangle.shape)).toBe(true);
      forms.add(JSON.stringify(parts));
    }
    expect(forms.size).toBe(6);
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
  it('keeps archive identities, uses real catalogue geometry and lets the city raise the new roofs', async () => {
    const old = structuredClone(source);
    const display = await draw(source);
    expect(source).toEqual(old);
    const b = display.buildings[0] as PlacedBuilding & { programme: unknown };
    expect(b).not.toBe(source.buildings[0]);
    expect(b.id).toBe(source.buildings[0].id);
    expect(insidePlot(b.footprint, shape)).toBe(true);
    expect(readMassing(b.programme, b.footprint)?.length).toBeGreaterThan(1);
    expect(city3dScene(display).buildings[0].volumes.length).toBeGreaterThan(1);
    expect((await draw(source)).buildings[0]).toBe(b);
    expect((await draw(structuredClone(source))).buildings[0].footprint).toEqual(b.footprint);
  });
  it('uses the available space inside a triangular landmark plot away from the editor origin', async () => {
    const lot = {
      ...parcel,
      front: null,
      shape: {
        outer: [
          { x: 20884, y: 1089.5 },
          { x: 20893.7, y: 1066.8 },
          { x: 20899.4, y: 1082.8 },
        ],
        holes: [],
      },
    };
    const base = { ...source.buildings[0], entrance: { x: 20889, y: 1078 }, programme: { role: 'civic.clocktower', landmark: true }, footprint: [{ outer: rectangle({ x: 91, y: 78 }, { x: 95, y: 81 }).outer.map(({ x, y }) => ({ x: x + 20800, y: y + 1000 })), holes: [] }] };
    const scene = await draw({ ...source, buildings: [base] }, { partitions: [{ parcels: [lot] }] } as unknown as RustTownSnapshot);
    expect(scene.buildings[0]).not.toBe(base);
    expect(insidePlot(scene.buildings[0].footprint, lot.shape)).toBe(true);
  });
  it('draws the town again from the buildings of the engine, its streets kept, and keeps the towns a run left alone', async () => {
    const streets = [{ path: parcel.front }];
    const b = source.buildings[0];
    const main = { ...town, scene: { ...source, open_spaces: [] }, sites: [{ ...b, offset: 0, surface: b.footprint, preview: true }], layouts: [{ blocks: [], quarters: [], streets: [], culture: 'european-organic' }] };
    const world = { stats: {}, debug: { v2RustCities: { main } }, settlements: [{ key: 'main', urban: { streets, masses: [], buildings: [] }, culture: 'european-organic', population: 4000 }] } as unknown as World;
    const first = await drawTowns(world, rerolled(0), () => true),
      scene = (w: World) => nativeCityRecords(w)!.main.scene!;
    expect(engineScene(nativeCityRecords(first)!.main)).toBe(main.scene);
    expect(scene(engineWorld(first))).toBe(main.scene);
    let given: World | undefined;
    const second = await runTowns(
      first,
      rerolled(1),
      ['main'],
      async base => (given = base!),
      () => true,
    );
    expect(scene(given!)).toBe(main.scene);
    expect(scene(second).buildings[0].footprint).not.toEqual(scene(first).buildings[0].footprint);
    expect(second.urban?.streets).toBe(streets);
    expect(second.urban).toBe(second.settlements![0].urban);
    expect(second.urban?.masses).toEqual(scene(second).buildings[0].footprint);
    expect(second.urban?.buildings.map(b => b.poly)).toEqual(second.urban?.masses.map(m => m.outer));
    // Another town is drawn: this one comes back as it was.
    expect(
      await runTowns(
        first,
        rerolled(1),
        ['other'],
        async base => base!,
        () => true,
      ),
    ).toBe(first);
    // A saved map loses the link to the engine's scene: its sites give the outlines back.
    const reopened = structuredClone(first);
    expect(engineScene(nativeCityRecords(reopened)!.main)!.buildings[0].footprint).toEqual(b.footprint);
    expect((await drawTowns(reopened, rerolled(1), () => true)).urban).toEqual(second.urban);
  });
  it('honours per-house and stage seeds and keeps the neighbouring parcel unchanged for local edits', async () => {
    const city = {
      ...town,
      sites: [
        { id: 'p/request', parcel_id: 'p' },
        { id: 'q/request', parcel_id: 'q' },
      ],
      partitions: [{ parcels: [parcel, { ...parcel, id: 'q' }] }],
    } as unknown as RustTownSnapshot;
    const batch = { ...source, buildings: [source.buildings[0], { ...source.buildings[0], id: 'q/b', parcel_id: 'q' }] };
    const settings = bare();
    const run = async () => (await draw(batch, city, settings)).buildings;
    const first = await run();
    settings.urban!.buildings!['main/p/request'] = { seed: 'from-inspector' };
    const next = await run();
    expect(next[0].footprint).not.toEqual(first[0].footprint);
    expect(next[1]).toEqual(first[1]);
    expect(await run()).toEqual(next);
    settings.urban!.buildings!['main/p/request'] = { seed: 'from-inspector', wealth: 0.9 };
    const edited = await run();
    expect(edited[0]).not.toBe(next[0]);
    expect(edited[1]).toBe(next[1]);
    const fresh = await draw(structuredClone(batch), structuredClone(city), settings);
    expect(fresh.buildings).toEqual(edited);
    rerollUrbanSeeds(settings, ['main'], 'houses');
    expect((await run())[1].footprint).not.toEqual(first[1].footprint);
  });
  it('invalidates inherited edits after the retained quarter layout changes', async () => {
    const site = { id: 'p/building', parcel_id: 'p', surface: source.buildings[0].footprint };
    const district = (shape: Parcel['shape']) => [{ quarters: [{ shape }] }] as RustTownSnapshot['layouts'];
    const city = { ...town, sites: [site], layouts: district(shape) } as RustTownSnapshot;
    const settings = { options: { seed: 'seed' }, urban: { local: { main: { layout: { overrides: { quarters: { 0: { houseConfig: { seed: 'quarter' } } } } } } } }, local: {} } as unknown as V2Settings;
    const run = async () => (await draw(source, city, settings)).buildings[0];
    const inside = await run();
    expect(await run()).toBe(inside);
    city.layouts = district(rectangle({ x: 0, y: 0 }, { x: 8, y: 8 }));
    const outside = await run();
    expect(outside.footprint).not.toEqual(inside.footprint);
    city.layouts = district(shape);
    expect(await run()).toEqual(inside);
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
  it('leaves shared plots and interrupted jobs alone', async () => {
    const shared = { ...source, buildings: [...source.buildings, ...source.buildings] };
    expect((await draw(shared)).buildings).toEqual(shared.buildings);
    expect(await drawTown(source, town, { settings: bare(), town: 'main' }, () => false)).toBe(source);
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
