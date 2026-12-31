import { describe, expect, it } from 'vitest';
import type { CityScene } from '../src/render/city/model/contract';
import { shapeBox, SpatialBins } from '../src/render/city/model/geometry';
import { townGardens } from '../src/render/readableGardens';
import { LAND_CLASSES } from '../src/render/style/landClasses';
import type { Building3dScene } from '../src/render/urbanBuildingGeometry';
import { BANK_STRIDE } from '../src/render/world/bankPlants';
import { CROP } from '../src/render/world/cropPlants';
import { groundCoverSteps } from '../src/render/world/groundCover';
import { TUFT } from '../src/render/world/sward';
import { SITE, TownGrass } from '../src/render/world/townGrass';
import { treeBuildings } from '../src/render/world/treesBuildings';

const rect = (x: number, y: number, w: number, h: number) => ({
  outer: [
    { x, y },
    { x: x + w, y },
    { x: x + w, y: y + h },
    { x, y: y + h },
  ],
  holes: [],
});
const parcel = (use: string, shape = rect(0, 0, 8, 8)) => ({ use, shape, layout: 0, block: 0, source: { front: null } });
function plan(parcels: ReturnType<typeof parcel>[], street = false): CityScene {
  const extent = shapeBox(rect(0, 0, 64, 64));
  const joined = {
    path: [
      { x: 0, y: 4 },
      { x: 8, y: 4 },
    ],
    pathWidths: [2, 2],
  };
  return { parcels, extent, streets: street ? [{ width: 2, joined }] : [], bins: { parcels: new SpatialBins(parcels.map(p => shapeBox(p.shape))), streets: new SpatialBins(street ? [extent] : []), blocks: new SpatialBins([]) } } as unknown as CityScene;
}

function cover(scene: CityScene, cls = 7, buildings?: Building3dScene, wet = false, room = 255) {
  const field = { x: 0, y: 0, width: 64, n: 1, rgba: new Uint8Array(4), key: 'test' };
  const detail = { ...field, rgba: Uint8Array.of(0, 128, 255, 255), classes: { ...field, data: Uint8Array.of(128 + LAND_CLASSES.indexOf('paddy') + 1) } };
  const occupation = { ...field, rgba: Uint8Array.of(255, 0, cls, room), detail };
  const inputs = { field, occupation, seed: 27, season: 0.5, climate: { temperature: 14, precipitation: 890 }, zone: 1, renderV2: 1, water: () => Number(wet), height: () => 22 };
  const steps = groundCoverSteps(inputs, 0, 0, treeBuildings(buildings), new TownGrass([scene], buildings));
  let step = steps.next();
  while (!step.done) step = steps.next();
  const { count, grass, data } = step.value;
  expect(grass).toBe(count);
  return Array.from({ length: count }, (_, i) => {
    const b = i * BANK_STRIDE;
    return { x: data[b], y: data[b + 1], height: data[b + 3], kind: data[b + 5] };
  });
}

describe('Extra town grass', () => {
  it('distinguishes gardens, short back yards and parks from mineral ground', () => {
    const garden = cover(plan([parcel('garden')]));
    const yard = cover(plan([parcel('plot')]));
    const park = cover(plan([parcel('common')]));
    expect(yard.length).toBeGreaterThan(0);
    expect(yard.length).toBeLessThan(garden.length);
    expect(yard.every(p => p.height <= 0.16)).toBe(true);
    expect(park.length).toBeGreaterThan(0);
    expect(park.every(p => p.kind === TUFT.meadow)).toBe(true);
    expect(garden.every(p => p.kind === TUFT.grazed)).toBe(true);
    for (const use of ['court', 'place', 'market', 'reserve', 'compound']) expect(cover(plan([parcel(use)]))).toEqual([]);
    expect(cover(plan([parcel('garden')]), 7, undefined, true)).toEqual([]);
    expect(cover(plan([]))).toEqual([]);
  });

  it('excludes streets including shoulders and overlapping hard surfaces even on wild texels', () => {
    const scene = plan([parcel('garden'), parcel('place', rect(0, 0, 3, 8))], true);
    for (const cls of [0, 7]) {
      const roots = cover(scene, cls);
      expect(roots.length).toBeGreaterThan(0);
      expect(roots.every(p => Math.abs(p.y - 4) >= 1.68 && p.x >= 3.32)).toBe(true);
    }
  });

  it('resolves occupied texels only with precise geometry, keeping patios and access clear', () => {
    const scene = plan([parcel('garden')]);
    const footprint = { ...rect(0, 0, 4, 8), holes: [rect(1, 2, 2, 4).outer] };
    const buildings = { buildings: [{ footprint: [footprint], circulation: [rect(4, 3, 4, 2)] }] } as unknown as Building3dScene;
    expect(cover(scene, 8)).toEqual([]);
    const roots = cover(scene, 8, buildings);
    expect(roots.length).toBeGreaterThan(0);
    expect(roots.every(p => p.x >= 4.5 && (p.y < 3 || p.y > 5))).toBe(true);
    for (const cls of [9, 11, 12, 13]) expect(cover(scene, cls, buildings)).toEqual([]);
  });

  it('recovers bare garden corners lost in the coarse mask but keeps paved plots and real houses clear', () => {
    const buildings = { buildings: [{ footprint: [rect(0, 0, 3, 8)] }] } as unknown as Building3dScene;
    const garden = plan([parcel('garden')]);
    expect(cover(garden, 8, undefined, false, 0)).toEqual([]);
    const roots = cover(garden, 8, buildings, false, 0);
    expect(roots.length).toBeGreaterThan(0);
    expect(roots.every(p => p.x >= 3.5)).toBe(true);
    const mansion = { ...parcel('plot'), allocation: { role: 'dwelling.mansion', function: 'domestic', culture: 'european-organic' } };
    expect(cover(plan([mansion]), 7, buildings)).toEqual([]);
  });

  it('protects the same kitchen garden path and beds as the plan, preserving rice on agricultural land', () => {
    const scene = plan([parcel('garden', rect(0, 0, 20, 20)), parcel('plot', rect(21, 0, 6, 20))]);
    const at = new TownGrass([scene], undefined, true).patch(0, 0, 32)!;
    const [chunk] = townGardens(scene.parcels);
    expect(chunk.beds.length).toBeGreaterThan(0);
    for (const [a, b] of [...chunk.paths, ...chunk.beds]) expect(at((a.x + b.x) / 2, (a.y + b.y) / 2)).toBe(SITE.hard);
    const rice = cover(plan([parcel('garden')]), 1);
    expect(rice.length).toBeGreaterThan(0);
    expect(rice.every(p => p.kind === CROP.rice)).toBe(true);
  });
});
