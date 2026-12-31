import { expect, it } from 'vitest';
import type { World } from '../src/gen/types';
import type { PlacedBuilding } from '../../rust/bridge/urbanArchitecture';
import { internLocalEdit, packLocalEdit } from '../src/v2/localEditIntern';
import { editedTownScopes, localEditRegions, localOccupationRegions } from '../src/v2/localEditRegion';
import { townGroundRevision } from '../src/v2/display/townGround';
import { nativeCityRecords } from '../src/v2/nativeProducts';
import type { RustTownSnapshot } from '../src/v2/rustUrban';

const ring = (x: number, y = 100, w = 12) => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + w },
  { x, y: y + w },
];
const house = (id: string, x: number, roof = 'gable', w = 12): PlacedBuilding => ({ id, parcel_id: id, culture: { culture: 'roman-core' }, function: 'domestic', footprint: [{ outer: ring(x, 100, w), holes: [] }], volumes: [{ roof }] }) as unknown as PlacedBuilding;

function fixture(biome = 'temperate'): World {
  const terrain = { height: { w: 1, h: 1, cell: 1024, data: new Float32Array(1) }, seaFraction: 0, water: new Uint8Array(1), lakes: [], rivers: [] };
  const buildings = Array.from({ length: 40 }, (_, i) => house('main-' + i, 20 + i * 20));
  const layout = { key: 'main', streets: [{ role: 'radial', rank: 0, path: ring(10, 90, 900).slice(0, 2), widths: [7, 7] }], quarters: [], blocks: [], warnings: [] };
  const snapshot = { stage: 'buildings', layouts: [layout], scene: { buildings, open_spaces: [], refusals: [] } } as unknown as RustTownSnapshot;
  const settlement = { key: 'main', main: true, detail: 'main', population: 2000, culture: 'roman-core', center: { x: 400, y: 105 } };
  return { seed: 's', options: { biome }, mapSize: 1024, terrain, roads: [], landuse: { areas: [], farmsteads: [], reserve: [] }, stats: {}, settlements: [settlement], debug: { v2RustCities: { main: snapshot } } } as unknown as World;
}

/** The same world with building `index` replaced (every other record keeps its object). */
function edited(world: World, index: number, building: PlacedBuilding): World {
  const cities = nativeCityRecords(world)!,
    town = cities.main;
  const buildings = town.scene!.buildings.slice();
  buildings[index] = building as never;
  const snapshot = { ...town, scene: { ...town.scene!, buildings } };
  return { ...world, settlements: world.settlements!.map(place => ({ ...place })), debug: { ...world.debug, v2RustCities: { ...cities, main: snapshot } } };
}

it('scopes a variant on a kept footprint to the volumes, never to the ground occupation', () => {
  const world = fixture();
  const variant = edited(world, 5, house('main-5', 120, 'hip'));
  const rects = localEditRegions(world, variant)!;
  expect(rects.length).toBe(1);
  expect(rects[0].x0).toBeLessThanOrEqual(120);
  expect(rects[0].x1).toBeGreaterThanOrEqual(132);
  expect(localOccupationRegions(world, variant)).toEqual([]);
});

it('scopes a changed footprint to its old and new surfaces on the ground', () => {
  const world = fixture();
  const wider = edited(world, 5, house('main-5', 120, 'gable', 18));
  const occupation = localOccupationRegions(world, wider)!;
  expect(occupation.length).toBe(1);
  expect(occupation[0].x0).toBeLessThanOrEqual(120);
  expect(occupation[0].x1).toBeGreaterThanOrEqual(138);
  // Far buildings stay outside the region.
  expect(occupation[0].x1).toBeLessThan(20 + 20 * 10);
  // A removed building frees its ground.
  const cities = nativeCityRecords(world)!;
  const removed = { ...world, debug: { ...world.debug, v2RustCities: { main: { ...cities.main, scene: { ...cities.main.scene!, buildings: cities.main.scene!.buildings.filter((_, i) => i !== 7) } } } } } as World;
  expect(localOccupationRegions(world, removed)!.length).toBe(1);
});

it('keeps the ground between distant old and new quarter sites untouched', () => {
  const world = fixture();
  const moved = edited(world, 5, house('main-5', 840));
  const { rects, occupation } = editedTownScopes(world, moved, 'main');
  for (const boxes of [rects, occupation]) {
    expect(boxes).toHaveLength(2);
    expect(boxes!.some(r => r.x0 <= 120 && r.x1 >= 132)).toBe(true);
    expect(boxes!.some(r => r.x0 <= 840 && r.x1 >= 852)).toBe(true);
    expect(boxes!.some(r => r.x0 <= 480 && r.x1 >= 480)).toBe(false);
  }
});

it('refreshes just the new waterfront after a harbour assignment', () => {
  const world = fixture();
  const next = structuredClone(world);
  const layout = nativeCityRecords(next)!.main.layouts[0];
  layout.structure = {
    version: 1,
    mechanism: 'harbour',
    family: 'port',
    reserve: [],
    allocated: [],
    centers: [],
    districts: [],
    history: [],
    metrics: { targetArea: 0, allocatedArea: 0, streetArea: 0, reservedArea: 0, grossDensity: 0, plannedPopulation: 0, shortfallArea: 0, components: 0, accessAdded: 0 },
    quays: [{ kind: 'jetty', parcelId: 'pier', shape: { outer: ring(100, 800), holes: [] }, material: 'timber', deck_z_m: 2 }],
  };
  const { rects } = editedTownScopes(world, { ...next, terrain: world.terrain, roads: world.roads, landuse: world.landuse }, 'main');
  expect(rects).toHaveLength(1);
  expect(rects![0].y0).toBeGreaterThan(700);
  expect(rects![0].y1).toBeGreaterThanOrEqual(812);
});

it('carries both scopes across the worker boundary', () => {
  const world = fixture();
  const variant = edited(world, 3, house('main-3', 80, 'flat'));
  expect(editedTownScopes(world, variant, 'main').occupation).toEqual([]);
  const { delta } = packLocalEdit(world, variant, 'main');
  expect(delta.rects?.length).toBe(1);
  expect(delta.occupationRects).toEqual([]);
  const interned = internLocalEdit(world, structuredClone(delta));
  expect(localEditRegions(world, interned)?.length).toBe(1);
  expect(localOccupationRegions(world, interned)).toEqual([]);
});

it('keeps the ground revision for a kept footprint and moves it for a new one', () => {
  const world = fixture();
  const revisions = (w: World) => ({ cities: { main: Object.keys(w).length + Math.random() }, settlements: Math.random() });
  const first = townGroundRevision(undefined, world, revisions(world));
  const variant = edited(world, 5, house('main-5', 120, 'hip'));
  expect(townGroundRevision(world, variant, revisions(variant))).toBe(first);
  const wider = edited(variant, 6, house('main-6', 140, 'gable', 18));
  expect(townGroundRevision(variant, wider, revisions(wider))).not.toBe(first);
  // The underdark lights its ground from the settlements: it always follows them.
  const cave = fixture('underdark');
  const caveFirst = townGroundRevision(undefined, cave, revisions(cave));
  const caveVariant = edited(cave, 5, house('main-5', 120, 'hip'));
  expect(townGroundRevision(cave, caveVariant, revisions(caveVariant))).not.toBe(caveFirst);
});
