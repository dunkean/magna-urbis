import type { World } from '../../src/gen/types';
import { nativeCityRecords } from '../../src/v2/nativeProducts';
import { describe, it, expect } from 'vitest';
import type { PlacementBatch, PlacedBuilding } from '../../../rust/bridge/urbanArchitecture';
import type { Parcel } from '../../../rust/bridge/urban';
import type { RustTownSnapshot } from '../../src/v2/rustUrban';
import { rectangle } from '../../src/v2/atelier/geometry';
import { insidePlot, lotFrame, pilotTown, rollTownWorld, townDraw } from '../../src/v2/atelier/townPilot';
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
  it('leaves shared plots and interrupted jobs alone', async () => {
    const shared = { ...source, buildings: [...source.buildings, ...source.buildings] };
    expect((await pilotTown(shared, town, () => true)).buildings).toEqual(shared.buildings);
    expect(await pilotTown(source, town, () => false)).toBe(source);
  });
});
