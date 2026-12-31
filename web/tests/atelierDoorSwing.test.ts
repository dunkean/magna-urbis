import { describe, expect, it } from 'vitest';
import type { InteriorPlan, PlanDoor, PlanRoom, Point, RoomUse } from '../src/v2/interiors/contract';
import { paintStorey, type StoreyLook } from '../src/v2/interiors/draw';

// Build an oblique partition so the direction is tested in the door's frame.
const along = { x: 0.6, y: 0.8 };
const point = (s: number, t: number): Point => ({ x: along.x * s - along.y * t, y: along.y * s + along.x * t });
const towardBedroom = ({ x, y }: Point): number => along.x * y - along.y * x;
const room = (kind: RoomUse, from: number, to: number): PlanRoom => ({ kind, body: 0, area: 6 * (to - from), outline: [point(-3, from), point(3, from), point(3, to), point(-3, to)] });
const door: PlanDoor = { at: point(0, 0), along, width: 1, rooms: [0, 1], front: false };
const bedroomKinds: RoomUse[] = ['chamber', 'dormitory', 'host', 'servants', 'cell'];

function drawDoor(opening: PlanDoor, kind: RoomUse, look?: StoreyLook): Point[][] {
  const doorPaths: Point[][] = [];
  let path: Point[] = [];
  const ctx = {
    strokeStyle: '',
    save() {},
    restore() {},
    beginPath() {
      path = [];
    },
    moveTo(x: number, y: number) {
      path.push({ x, y });
    },
    lineTo(x: number, y: number) {
      path.push({ x, y });
    },
    closePath() {},
    fill() {},
    stroke() {
      if (['rgb(110 80 50 / 0.55)', '#6e482c', '#96401f'].includes(this.strokeStyle)) doorPaths.push(path);
    },
  };
  const plan: InteriorPlan = { recipe: 'house', attic: false, fallback: 0, faults: [], storeys: [{ rooms: [room('passage', -6, 0), room(kind, 0, 6)], doors: [opening], windows: [], stairs: [], hearths: [] }] };
  paintStorey(ctx as unknown as CanvasRenderingContext2D, plan, 0, look);
  return doorPaths;
}

describe('Atelier bedroom door drawing', () => {
  it.each(bedroomKinds)('swings into %s for either room order and wall tangent', kind => {
    const roomOrders: PlanDoor['rooms'][] = [
      [0, 1],
      [1, 0],
    ];
    const tangents = [along, { x: -along.x, y: -along.y }];
    for (const rooms of roomOrders) {
      for (const tangent of tangents) {
        const [arc, leaf] = drawDoor({ ...door, rooms, along: tangent }, kind, { bedroomDoorSwing: true });
        expect(arc[0]).toEqual(leaf[1]);
        expect(arc.slice(0, -1).every(p => towardBedroom(p) > 0)).toBe(true);
        expect(towardBedroom(arc[arc.length - 1])).toBeCloseTo(0);
        expect(towardBedroom(leaf[0])).toBeCloseTo(0);
        expect(towardBedroom(leaf[1])).toBeCloseTo(door.width);
      }
    }
  });

  it('keeps the existing swing for regular plans and non-bedroom doors', () => {
    const [, standardLeaf] = drawDoor(door, 'chamber');
    const [, kitchenLeaf] = drawDoor(door, 'kitchen', { bedroomDoorSwing: true });
    expect(towardBedroom(standardLeaf[1])).toBeCloseTo(-door.width);
    expect(kitchenLeaf).toEqual(standardLeaf);
  });

  it('keeps the exterior swing and leaves arches open', () => {
    const exterior: PlanDoor = { ...door, at: point(0, 6), rooms: [1, null], front: true };
    expect(drawDoor(exterior, 'chamber', { bedroomDoorSwing: true })).toEqual(drawDoor(exterior, 'chamber'));
    expect(drawDoor({ ...door, width: 2 }, 'chamber', { bedroomDoorSwing: true })).toEqual([]);
  });
});
