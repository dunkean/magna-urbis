import { expect, it } from 'vitest';
import type { PlacedBuilding } from '../../rust/bridge/urbanArchitecture';
import { city3dScene } from '../src/render/city3d/scene';
import { Neighbourhood } from '../src/render/houseNeighbours';
import { typedHouse } from '../src/render/houseTypeFront';
import type { HouseRecord } from '../src/render/houseTypes';
import { besideKey, outsideOf } from '../src/v2/interiors/outside';
import type { Building3dScene } from '../src/render/urbanBuildingGeometry';
import { BlockGrouping, blockPart, TownAltitudes, worldPaint, worldSeat, type BuildingBlock } from '../src/render/world/buildingsBlocks';
import { BuildingColorSlots } from '../src/render/world/buildingsSlots';
import { BuildingBlockCache, type BuildingLevel } from '../src/render/world/buildingsCache';

const WIDTH = 8,
  DEPTH = 9;
/** A town house of `floors` whose left wall stands at `x`, its front on y = 0. */
const house = (x: number, floors: number): PlacedBuilding => {
  const ring = [
      [x, 0],
      [x + WIDTH, 0],
      [x + WIDTH, -DEPTH],
      [x, -DEPTH],
    ],
    eave = 3.2 + 2.8 * (floors - 1),
    footprint = [{ outer: ring.map(([x, y]) => ({ x, y })), holes: [] }],
    front: HouseRecord = { type: 'traufenhaus', who: 'merchant', edge: [x, 0, x + WIDTH, 0], ground: 3.2, storey: 2.8, floors, means: 0.5, shop: false },
    roof = { eave_m: eave, rise_m: 3, roof: 'gable', ridges: [[x, -4.5, x + WIDTH, -4.5]], cover: 'tile', wall: 'brick', tone: 0.5 },
    source = {
      id: `house-${x}`,
      footprint,
      roof_footprint: footprint,
      ground_z_m: 0,
      height_m: eave + 3,
      culture: { culture: 'hanseatic' },
      volumes: [],
      structural_features: [],
      programme: { role: 'dwelling.house', massing: [{ floors, ...roof, front, volumes: [{ ring, floors, ...roof }] }] },
    };
  return city3dScene({ schema_version: '1', generator_version: '', buildings: [source as unknown as PlacedBuilding], refusals: [], open_spaces: [] }).buildings[0] as PlacedBuilding;
};
/** The feet of the windows on the right wall of a house. */
const feet = (b: PlacedBuilding, x: number): number[] =>
  typedHouse(b, 0).volumes.flatMap(v => v.roof_mesh.faces.filter(f => /:(opening|lit)(@|$)/.test(f.material ?? '') && f.normal[0] > 0.9 && Math.abs(v.roof_mesh.vertices[f.vertices[0]].x - x) < 0.2).map(f => Math.min(...f.vertices.map(i => v.roof_mesh.vertices[i].z))));

/** Puts the houses in one town. */
const settle = (...buildings: PlacedBuilding[]): void => {
  const all = new Neighbourhood();
  for (const b of buildings) {
    const ring = b.footprint[0].outer;
    all.add(b, [Math.min(...ring.map(p => p.x)), -DEPTH, Math.max(...ring.map(p => p.x)), 0]);
  }
};

it('opens a side wall over the neighbour only, and all of it once nobody stands there', () => {
  const tall = house(0, 4),
    low = house(WIDTH + 0.1, 1);
  settle(tall);
  expect(Math.min(...feet(tall, WIDTH))).toBeLessThan(3);
  settle(tall, low);
  const over = feet(tall, WIDTH);
  expect(over.length).toBeGreaterThan(0);
  expect(Math.min(...over)).toBeGreaterThan(3.2);
});

it('gives a floor plan the windows that the neighbour leaves open', () => {
  const tall = house(0, 4),
    low = house(WIDTH + 0.1, 1),
    sideFloors = (): number[] =>
      outsideOf(tall)!
        .outside.openings.filter(o => Math.abs(o.a.x - WIDTH) < 0.2 && Math.abs(o.b.x - WIDTH) < 0.2)
        .map(o => o.floor);
  settle(tall);
  const alone = besideKey(tall);
  expect(Math.min(...sideFloors())).toBe(0);
  settle(tall, low);
  expect(besideKey(tall)).not.toBe(alone);
  expect(sideFloors().length).toBeGreaterThan(0);
  expect(Math.min(...sideFloors())).toBeGreaterThan(0);
});

const relief = { heightAt: () => 0 } as never;
const grouped = (...buildings: PlacedBuilding[]): BuildingBlock[] => {
  const grouping = new BlockGrouping({ buildings } as unknown as Building3dScene, relief, 1);
  grouping.step(Infinity);
  return grouping.blocks;
};
const meshOf = (...buildings: PlacedBuilding[]): Float32Array => {
  const [block] = grouped(...buildings),
    paint = worldPaint({ buildings } as unknown as Building3dScene, { style: 'cartographic', diagnostic: 'none', roof: 'crafted' }, new TownAltitudes(), undefined, new BuildingColorSlots());
  return blockPart(block, 0, paint, worldSeat(relief, 1), 0, 1);
};

it('inks a house that lost its neighbour as one that never had any', () => {
  const kept = house(0, 4),
    beside = meshOf(kept, house(WIDTH + 0.1, 1)),
    alone = meshOf(kept);
  expect(alone.length).not.toBe(beside.length);
  expect(Buffer.from(alone.buffer).equals(Buffer.from(meshOf(house(0, 4)).buffer))).toBe(true);
});

it('builds a block again when a house beside one of its own, in the next block, goes', () => {
  const left = house(256 - WIDTH - 0.1, 4),
    right = house(256, 1),
    far = house(400, 1),
    gl = new Proxy({}, { get: (_, key) => (key === 'getParameter' ? () => 0 : key === 'getExtension' ? () => null : () => ({})) }) as WebGL2RenderingContext;
  /** The levels the block of the left house keeps once the town is `after`. */
  const keeps = (...after: PlacedBuilding[]): number => {
    const cache = new BuildingBlockCache(gl, () => undefined),
      next = new BuildingBlockCache(gl, () => undefined);
    cache.setBlocks(grouped(left, right, far));
    cache.slots.forEach(slot => (slot.levels[0] = { bytes: 0 } as BuildingLevel));
    next.adoptBlocks(grouped(...after), cache, () => true);
    return next.slots.find(slot => slot.block.buildings.includes(left))!.levels.filter(Boolean).length;
  };
  expect(grouped(left, right)).toHaveLength(2);
  expect(keeps(left, right)).toBe(1);
  expect(keeps(left, far)).toBe(0);
  expect(keeps(left, house(256, 2), far)).toBe(0);
});
