import { describe, expect, it, vi } from 'vitest';
import type { PlacedBuilding } from '../../../rust/bridge/urbanArchitecture';
import type { World } from '../../src/gen/types';
import { Terrain3dCollisions } from '../../src/render/world/terrain3dCollisions';
import { createViewerNavigation } from '../../src/ui/viewerNavigation';
import type { House } from '../../src/v2/interiors/card';
import type { InteriorPlan, Point } from '../../src/v2/interiors/contract';
import { interiorPlan } from '../../src/v2/interiors/plans';
import { walkFloor as steps } from '../../src/v2/interiors/walkFloor';
import { runSteps } from '../../src/render/cityGlBuild';
import { houseModel, STRIDE } from '../../src/v2/interiors/model';
import { fitFront } from '../../src/v2/interiors/fitFront';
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

const aligned = { ...plan, storeys: [{ ...plan.storeys[0], doors: [{ ...plan.storeys[0].doors[0], at: { x: 100, y: 104 }, along: { x: 0, y: 1 } }, plan.storeys[0].doors[1]] }, plan.storeys[1]] };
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
  const b = {
    id: 'home',
    recipe_id: 'silhouette',
    culture: { culture: 'european-organic' },
    ground_z_m: 0,
    function: 'house',
    entrance: house.card.entrance,
    footprint,
    roof_footprint: footprint,
    volumes: [{ footprint, levels: [{ footprint, z_m: 0, height_m: 6 }], roof_mesh }],
  } as unknown as PlacedBuilding;
  const terrain = { heightAt: () => 0, low: 0, high: 0, width: 1000 },
    index = new Terrain3dCollisions({ buildings: [b] }, terrain);
  const map = { townContent: 1, world: {} as World },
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
  it('uses the drawn door rather than the lot, preserving heading and offset all the way through and back', async () => {
    const { nav, layer } = setup();
    vi.mocked(interiorPlan).mockResolvedValueOnce(aligned);
    nav.setView({ ...nav.camera, cy: 104.09 });
    nav.stride(1, 0, 0.3);
    expect(nav.camera.cx).toBeCloseTo(99.7);
    expect(layer.enter).not.toHaveBeenCalled();
    await enter(nav);
    expect(interiorPlan).toHaveBeenCalledWith(expect.objectContaining({ entrance: { x: 99.96, y: 104 } }), 0, false);
    expect(nav.camera.cx).toBeCloseTo(99.7);
    expect(nav.camera.yaw).toBeCloseTo(Math.PI / 2);
    expect(layer.enter).toHaveBeenCalledOnce();
    for (let i = 0; i < 20; i++) {
      const was = nav.camera;
      nav.stride(i < 10 ? 1 : -1, 0, 0.04);
      expect(nav.camera.cy).toBeCloseTo(104.09);
      expect(nav.camera.yaw).toBeCloseTo(Math.PI / 2);
      expect(Math.abs(nav.camera.cx - was.cx)).toBeCloseTo(0.12);
      expect(Math.abs(nav.camera.eye! - was.eye!)).toBeLessThan(0.05);
    }
    expect(nav.camera.cx).toBeCloseTo(99.7);
    expect(layer.show).toHaveBeenCalledWith([]);
  });
  it('fits a sampled front to the leaf without crossing the end of the room', () => {
    const card = { ...house.card, facadeWidth: 1, entrance: { x: 102.09, y: 108.04 } };
    const fitted = fitFront(structuredClone(plan), card).storeys[0].doors[0];
    expect(fitted.at.x).toBeCloseTo(102.09);
    expect(fitted.at.y).toBeCloseTo(108);
    const limited = fitFront(structuredClone(plan), { ...card, entrance: { x: 104.95, y: 108 } }).storeys[0].doors[0];
    expect(limited.at.x + limited.width / 2).toBeLessThan(105);
  });
  it('never sends the eye to a front on another wall', async () => {
    const { nav, layer } = setup();
    vi.mocked(interiorPlan).mockResolvedValueOnce(plan);
    nav.stride(1, 0, 0.3);
    await Promise.resolve();
    nav.stride(1, 0, 0.1);
    expect(nav.camera.cx).toBeCloseTo(99.7);
    expect(layer.enter).not.toHaveBeenCalled();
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
    vi.mocked(interiorPlan).mockClear().mockResolvedValue(aligned);
    nav.stride(1, 0, 0.3);
    nav.stride(-1, 0, 0.5);
    await Promise.resolve();
    nav.stride(1, 0, 0.6);
    expect(layer.enter).not.toHaveBeenCalled();
    expect(interiorPlan).toHaveBeenCalledTimes(2);
    expect(interiorPlan).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'home' }), 0, false);
    nav.setNavigation('orbit');
  });
  it('keeps the walker inside on a lighting repaint of the same world', async () => {
    const { nav, map, layer } = setup();
    vi.mocked(interiorPlan).mockResolvedValueOnce(aligned);
    nav.stride(1, 0, 0.3);
    await enter(nav);
    const before = nav.camera;
    map.townContent++;
    nav.step();
    expect(nav.camera).toEqual(before);
    expect(layer.show).not.toHaveBeenCalled();
  });
  it.each(['edit', 'new map', 'fly', 'orbit'] as const)('leaves the room on %s', async change => {
    const { nav, map, layer } = setup();
    vi.mocked(interiorPlan).mockResolvedValueOnce(aligned);
    nav.stride(1, 0, 0.3);
    await enter(nav);
    if (change === 'edit') map.world = { ...map.world };
    else if (change === 'new map') nav.contentChanged(1000, true);
    else nav.setNavigation(change);
    nav.step();
    expect(nav.camera.indoor).toBeUndefined();
    expect(layer.show).toHaveBeenCalledWith([]);
    if (change !== 'orbit') expect(nav.camera.cx).toBeCloseTo(99.7);
  });
  it('leaves a line of sight through the pane, with a solid wall around and below it', () => {
    const glazed = structuredClone(plan);
    glazed.storeys[0].windows.push({ at: { x: 100, y: 104 }, along: { x: 0, y: 1 }, width: 1.2, room: 0 });
    const room = walkFloor(house, glazed)!;
    const { data, centre } = room.model;
    // Look out along -x. Project each triangle of the west wall onto its vertical plane.
    const blocked = (y: number, h: number) => {
      for (let i = 0; i < data.length; i += STRIDE * 3) {
        if (data[i] + centre.x > 100.4 || Math.abs(data[i + 3]) < 0.9) continue;
        const cross = [0, 1, 2].map(j => {
          const a = i + j * STRIDE,
            b = i + ((j + 1) % 3) * STRIDE;
          return (data[a + 2] + centre.y - y) * (data[b + 1] - h) - (data[b + 2] + centre.y - y) * (data[a + 1] - h);
        });
        if (Math.min(...cross) >= 0 || Math.max(...cross) <= 0) return true;
      }
      return false;
    };
    expect(blocked(104.23, 1.73)).toBe(false);
    expect(blocked(104, 1.73)).toBe(true);
    expect(blocked(104.23, 0.77)).toBe(true);
    expect(blocked(105, 1.73)).toBe(true);
    room.move(-1.1, 0);
    room.move(0, 104.23 - room.position.y);
    room.move(-10, 0);
    expect(room.position.x).toBeCloseTo(100.5);
  });
  it('uses legs only in the single house and keeps the tabletop solid to the walker', () => {
    const furnished = structuredClone(plan);
    const ground = furnished.storeys[0];
    const count = (onMap: boolean) => houseModel(house, furnished, 0, [1, 1, 1], onMap).count / 3;
    ground.furniture = [];
    const street = count(true),
      single = count(false);
    ground.furniture.push({ kind: 'table', outline: rect(107, 103, 1, 2) });
    expect(count(true) - street).toBe(10);
    expect(count(false) - single).toBeGreaterThan(40);
    const room = walkFloor(house, furnished)!;
    room.move(2, 0); // pass the stairwell on the way to the doorway
    room.move(0, 104 - room.position.y);
    room.move(7, 0);
    expect(room.position.x).toBeCloseTo(106.8);
  });
  it('builds finite furniture and a recessed fire in the occupied mesh', () => {
    const furnished = structuredClone(plan),
      s = furnished.storeys[0];
    s.furniture = (['bench', 'desk', 'stool', 'bed', 'shelf', 'chest', 'barrel'] as const).map((kind, i) => ({ kind, outline: rect(100.5 + i, 100.5, 0.6, 1) }));
    s.hearths = [{ outline: rect(107, 107, 1.5, 0.6) }];
    const { data } = walkFloor(house, furnished)!.model;
    expect(data.every(Number.isFinite)).toBe(true);
    const fire = new Set<number>();
    for (let i = 0; i < data.length; i += STRIDE) if (data[i + 11] === 20) fire.add(data[i + 1]);
    expect(fire.size).toBeGreaterThan(3);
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
    expect(room.move(0, 2)).toBe(true);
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
