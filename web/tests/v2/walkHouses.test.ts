import { describe, expect, it, vi } from 'vitest';
import type { PlacedBuilding } from '../../../rust/bridge/urbanArchitecture';
import { Terrain3dCollisions } from '../../src/render/world/terrain3dCollisions';
import { createViewerNavigation } from '../../src/ui/viewerNavigation';
import type { House } from '../../src/v2/interiors/card';
import type { InteriorPlan, Point } from '../../src/v2/interiors/contract';
import { interiorPlan } from '../../src/v2/interiors/plans';
import { walkFloor as steps } from '../../src/v2/interiors/walkFloor';
import { runSteps } from '../../src/render/cityGlBuild';
import { walkHouses } from '../../src/v2/interiors/walkHouses';

vi.mock('../../src/v2/interiors/plans', () => ({ interiorPlan: vi.fn() }));
const walkFloor = (house: House, plan: InteriorPlan) => runSteps(steps(house, plan));
async function enter(nav: ReturnType<typeof createViewerNavigation>) {
  await vi.waitFor(
    () => {
      if (!nav.camera.indoor) nav.stride(1, 0, 0.05);
      expect(nav.camera.indoor).toBe(true);
    },
    { interval: 5 },
  );
}
const rect = (x: number, y: number, w: number, h: number): Point[] => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + h },
  { x, y: y + h },
];
const outer = rect(100, 100, 10, 8),
  footprint = [{ outer, holes: [] }];
const house: House = { card: { id: 'home', bodies: [{ outline: outer, floors: 2 }], role: 'dwelling.house', entrance: { x: 102, y: 108 }, neighbours: [] }, footprint, eaves: [6] };
const stairs = [{ foot: { x: 102, y: 106.42 }, head: { x: 102, y: 102.58 }, outline: rect(101.5, 103, 1, 3) }];
const plan: InteriorPlan = {
  recipe: 'house',
  attic: false,
  fallback: 0,
  faults: [],
  storeys: [
    {
      rooms: [
        { kind: 'hall', body: 0, area: 40, outline: rect(100, 100, 5, 8) },
        { kind: 'store', body: 0, area: 40, outline: rect(105, 100, 5, 8) },
      ],
      doors: [
        { at: { x: 102, y: 108 }, along: { x: 1, y: 0 }, width: 1, rooms: [0, null], front: true },
        { at: { x: 105, y: 104 }, along: { x: 0, y: 1 }, width: 0.85, rooms: [0, 1], front: false },
      ],
      windows: [],
      stairs,
      hearths: [],
      furniture: [{ kind: 'bed', outline: rect(107, 103, 1, 2) }],
    },
    { rooms: [{ kind: 'chamber', body: 0, area: 80, outline: outer }], doors: [], windows: [], stairs, hearths: [] },
  ],
};

function setup() {
  const roof_mesh = {
    faces: [{ vertices: [0, 1, 2, 3], entrance: true }],
    vertices: [
      { x: 100 - 0.04, y: 104.5, z: 0 },
      { x: 100 - 0.04, y: 103.5, z: 0 },
      { x: 100 - 0.04, y: 103.5, z: 2 },
      { x: 100 - 0.04, y: 104.5, z: 2 },
    ],
  };
  const b = { id: 'home', recipe_id: 'silhouette', ground_z_m: 0, function: 'house', entrance: house.card.entrance, footprint, volumes: [{ footprint, levels: [{ footprint, z_m: 0, height_m: 6 }], roof_mesh }] } as unknown as PlacedBuilding;
  const terrain = { heightAt: () => 0, low: 0, high: 0, width: 1000 },
    index = new Terrain3dCollisions({ buildings: [b] }, terrain);
  const map = { townContent: 1 },
    layer = { enter: vi.fn(() => true), show: vi.fn() };
  index.interiors = walkHouses(
    index,
    map,
    () => layer,
    () => terrain,
  );
  const nav = createViewerNavigation(
    () => true,
    () => {},
  );
  nav.setWalkCollisions(() => index);
  nav.setView({ cx: 98, cy: 104, scale: 4, yaw: Math.PI / 2 });
  nav.setNavigation('walk');
  return { nav, map, layer };
}
describe('Walk at a house door', () => {
  it('waits outside for the worker and returns through the same street door even when the plan faces another way', async () => {
    const { nav, layer } = setup();
    vi.mocked(interiorPlan).mockResolvedValueOnce(plan);
    nav.stride(1, 0, 0.3);
    expect(nav.camera.cx).toBeCloseTo(99.7);
    expect(layer.enter).not.toHaveBeenCalled();
    await enter(nav);
    expect(nav.camera.cx).toBeCloseTo(102);
    expect(nav.camera.yaw).toBeCloseTo(0);
    expect(layer.enter).toHaveBeenCalledOnce();
    nav.stride(-1, 0, 0.05);
    expect(nav.camera.cx).toBeCloseTo(99.7);
    expect(nav.camera.cy).toBeCloseTo(104);
    expect(layer.show).toHaveBeenCalledWith([]);
  });
  it('keeps walls and missing plans closed', async () => {
    const { nav, layer } = setup();
    vi.mocked(interiorPlan).mockClear().mockRejectedValueOnce(new Error('offline'));
    nav.setView({ ...nav.camera, cy: 102 });
    nav.stride(1, 0, 0.3);
    expect(interiorPlan).not.toHaveBeenCalled();
    nav.setView({ ...nav.camera, cy: 104 });
    nav.stride(1, 0, 0.05);
    await Promise.resolve();
    nav.stride(1, 0, 0.05);
    expect(nav.camera.cx).toBeCloseTo(99.7);
    expect(layer.enter).not.toHaveBeenCalled();
  });
  it('discards a late plan when the walker has moved away', async () => {
    const { nav, layer } = setup();
    vi.mocked(interiorPlan).mockClear().mockResolvedValue(plan);
    nav.stride(1, 0, 0.3);
    nav.stride(-1, 0, 0.5);
    await Promise.resolve();
    nav.stride(1, 0, 0.6);
    expect(layer.enter).not.toHaveBeenCalled();
    expect(interiorPlan).toHaveBeenCalledTimes(2);
    expect(interiorPlan).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'home' }), 0, false);
    nav.setNavigation('orbit');
  });
  it.each(['edit', 'new map', 'fly', 'orbit'] as const)('leaves the room on %s', async change => {
    const { nav, map, layer } = setup();
    vi.mocked(interiorPlan).mockResolvedValueOnce(plan);
    nav.stride(1, 0, 0.3);
    await enter(nav);
    if (change === 'edit') map.townContent++;
    else if (change === 'new map') nav.contentChanged(1000, true);
    else nav.setNavigation(change);
    nav.step();
    expect(nav.camera.indoor).toBeUndefined();
    expect(layer.show).toHaveBeenCalledWith([]);
    if (change !== 'orbit') expect(nav.camera.cx).toBeCloseTo(99.7);
  });
  it('stops at a partition, slides through its opening, then stops at a bed', () => {
    const room = walkFloor(house, plan)!;
    room.move(7, 0);
    expect(room.position.x).toBeCloseTo(104.725);
    room.move(0, 104 - room.position.y);
    room.move(5, 0);
    expect(room.position.x).toBeCloseTo(106.8);
  });
  it('follows individual treads, walks the landing and descends the same well', () => {
    const room = walkFloor(house, plan)!;
    expect(room.height).toBeCloseTo(0.15);
    room.move(0, -2.9);
    expect(room.height).toBeCloseTo(1.75);
    room.move(0, -2);
    expect(room.height).toBeCloseTo(3.15);
    room.move(4, 0);
    expect(room.position.x).toBeCloseTo(106);
    room.move(-4, 0);
    room.move(0, 2);
    expect(room.height).toBeCloseTo(1.75);
    room.move(0, 2.7);
    expect(room.height).toBeCloseTo(0.15);
    expect(room.move(0, 1)).toBe(true);
  });
  it('keeps the walker on the right flight where storeys share the same well', () => {
    const room = walkFloor(house, { ...plan, storeys: [...plan.storeys, plan.storeys[1]] })!;
    room.move(0, -5);
    room.move(1, 0);
    room.move(0, 5);
    room.move(-1, 0);
    room.move(0, -5);
    expect(room.height).toBeCloseTo(6.15);
    room.move(0, 5);
    expect(room.height).toBeCloseTo(3.15);
  });
});
