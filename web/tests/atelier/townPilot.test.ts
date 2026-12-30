import type { V2Settings } from '../../src/v2/contracts';
import { rerollUrbanSeeds } from '../../src/v2/urbanSeeds';
import type { World } from '../../src/gen/types';
import { nativeCityRecords } from '../../src/v2/nativeProducts';
import { describe, it, expect } from 'vitest';
import type { PlacementBatch, PlacedBuilding } from '../../../rust/bridge/urbanArchitecture';
import type { Parcel } from '../../../rust/bridge/urban';
import type { RustTownSnapshot } from '../../src/v2/rustUrban';
import { rectangle } from '../../src/v2/atelier/geometry';
import { insidePlot, lotFrame, pilotTown, allocation, rollTownWorld, townDraw } from '../../src/v2/atelier/townPilot';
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
const town = [{ partitions: [{ parcels: [parcel] }] }] as unknown as RustTownSnapshot[];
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

describe('Ultra city display pilot', () => {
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
    const display = await pilotTown(source, town, () => true);
    expect(source).toEqual(old);
    const b = display.buildings[0] as PlacedBuilding & { programme: unknown };
    expect(b).not.toBe(source.buildings[0]);
    expect(b.id).toBe(source.buildings[0].id);
    expect(insidePlot(b.footprint, shape)).toBe(true);
    expect(readMassing(b.programme, b.footprint)?.length).toBeGreaterThan(1);
    expect(city3dScene(display).buildings[0].volumes.length).toBeGreaterThan(1);
    expect((await pilotTown(source, town, () => true)).buildings[0]).toBe(b);
    expect((await pilotTown(structuredClone(source), town, () => true)).buildings[0].footprint).toEqual(b.footprint);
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
    const scene = await pilotTown({ ...source, buildings: [base] }, [{ partitions: [{ parcels: [lot] }] }] as unknown as RustTownSnapshot[], () => true);
    expect(scene.buildings[0]).not.toBe(base);
    expect(insidePlot(scene.buildings[0].footprint, lot.shape)).toBe(true);
  });
  it('rerolls actual volumes independently of the road layout and replays exactly', async () => {
    const first = await pilotTown(source, town, () => true);
    const second = await pilotTown(source, town, () => true, 1);
    expect(second.buildings[0].footprint).not.toEqual(first.buildings[0].footprint);
    expect(second.buildings[0].parcel_id).toBe(first.buildings[0].parcel_id);
    expect(await pilotTown(source, town, () => true)).toEqual(first);
  });
  it('reprojects the city, keeps the streets and replays from the allocation', async () => {
    const streets = [{ path: parcel.front }];
    const main = { ...town[0], scene: { ...source, open_spaces: [] }, layouts: [{ blocks: [], quarters: [], streets: [], culture: 'european-organic' }] };
    const world = { stats: {}, debug: { v2RustCities: { main } }, settlements: [{ key: 'main', urban: { streets, masses: [], buildings: [] }, culture: 'european-organic', population: 4000 }] } as unknown as World;
    const run = (base: World, i: number) => rollTownWorld(base, i, () => true);
    const first = await run(world, 0),
      second = await run(first, 1);
    expect(nativeCityRecords(allocation(first))!.main.scene).toBe(main.scene);
    expect(townDraw(second)?.roll).toBe(1);
    expect(townDraw(second)?.stops.map(s => s.id)).toEqual(townDraw(first)?.stops.map(s => s.id));
    expect((await run(structuredClone(world), 1)).urban).toEqual(second.urban);
    expect((nativeCityRecords(second)!.main.scene!.buildings[0] as unknown as { programme: { atelierSeed: number } }).programme.atelierSeed).toBe(townDraw(second)?.stops[0].seed);
    expect(second.urban?.streets).toBe(streets);
    expect(second.urban).toBe(second.settlements![0].urban);
    expect(second.urban?.masses).not.toEqual(first.urban?.masses);
    const snapshot = nativeCityRecords(second)!.main;
    expect(second.urban?.masses).toEqual(snapshot.scene!.buildings[0].footprint);
    expect(second.urban?.buildings.map(b => b.poly)).toEqual(second.urban?.masses.map(m => m.outer));
    expect(snapshot.buildingIds.length).toBe(second.urban?.buildings.length);
    expect((await run(second, 0)).urban).toEqual(first.urban);
    expect(main.scene.buildings[0]).toBe(source.buildings[0]);
  });
  it('recovers the original sites after a saved map loses the live draw cache', async () => {
    const b = source.buildings[0];
    const site = { ...b, offset: 0, surface: b.footprint, preview: true };
    const main = { ...town[0], scene: { ...source, open_spaces: [] }, sites: [site], layouts: [{ blocks: [], quarters: [], streets: [], culture: 'european-organic' }] };
    const base = { stats: {}, debug: { v2RustCities: { main } }, settlements: [{ key: 'main', population: 4000, culture: 'european-organic' }] } as unknown as World;
    const run = (world: World, i: number) => rollTownWorld(world, i, () => true);
    const live = await run(base, 2),
      reopened = structuredClone(live);
    expect(townDraw(reopened)?.roll).toBe(2);
    expect(nativeCityRecords(allocation(reopened))!.main.scene!.buildings[0].footprint).toEqual(b.footprint);
    expect((await run(reopened, 3)).urban).toEqual((await run(base, 3)).urban);
  });
  it('honours per-house and stage seeds and keeps the neighbouring parcel unchanged for local edits', async () => {
    const city = {
      ...town[0],
      sites: [
        { id: 'p/request', parcel_id: 'p' },
        { id: 'q/request', parcel_id: 'q' },
      ],
      partitions: [{ parcels: [parcel, { ...parcel, id: 'q' }] }],
    } as unknown as RustTownSnapshot;
    const batch = { ...source, buildings: [source.buildings[0], { ...source.buildings[0], id: 'q/b', parcel_id: 'q' }] };
    const settings = { options: { seed: 'seed' }, urban: { buildings: {} }, local: {} } as unknown as V2Settings;
    const run = async () => (await pilotTown(batch, [city], () => true, 0, { town: 'main', settings })).buildings;
    const first = await run();
    settings.urban!.buildings!['main/p/request'] = { seed: 'from-inspector' };
    const next = await run();
    expect(next[0].footprint).not.toEqual(first[0].footprint);
    expect(next[1]).toEqual(first[1]);
    expect(await run()).toEqual(next);
    const rolled = () => pilotTown(batch, [city], () => true, 2, { town: 'main', settings });
    const before = (await rolled()).buildings;
    settings.urban!.buildings!['main/p/request'] = { seed: 'from-inspector', wealth: 0.9 };
    const edited = (await rolled()).buildings;
    expect(edited[0]).not.toBe(before[0]);
    expect(edited[1]).toBe(before[1]);
    expect((await rolled()).buildings[0]).toBe(edited[0]);
    const fresh = await pilotTown(structuredClone(batch), [structuredClone(city)], () => true, 2, { town: 'main', settings });
    expect(fresh.buildings).toEqual(edited);
    rerollUrbanSeeds(settings, ['main'], 'houses');
    expect((await run())[1].footprint).not.toEqual(first[1].footprint);
  });
  it('invalidates inherited edits after the retained quarter layout changes', async () => {
    const site = { id: 'p/building', parcel_id: 'p', surface: source.buildings[0].footprint };
    const district = (shape: Parcel['shape']) => [{ quarters: [{ shape }] }] as RustTownSnapshot['layouts'];
    const city = { ...town[0], sites: [site], layouts: district(shape) } as RustTownSnapshot;
    const settings = { options: { seed: 'seed' }, urban: { local: { main: { layout: { overrides: { quarters: { 0: { houseConfig: { seed: 'quarter' } } } } } } } }, local: {} } as unknown as V2Settings;
    const run = async () => (await pilotTown(source, [city], () => true, 1, { town: 'main', settings })).buildings[0];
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
    const { drawExterior } = await import('../../src/v2/atelier/townPilot');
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
    expect((await pilotTown(shared, town, () => true)).buildings).toEqual(shared.buildings);
    expect(await pilotTown(source, town, () => false)).toBe(source);
  });
});
