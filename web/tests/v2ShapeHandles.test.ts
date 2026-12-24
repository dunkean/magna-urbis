import { describe, expect, it } from 'vitest';
import { composeTransforms, ringCentroid, transformRing, validateTransform } from '../src/v2/buildingPlacement';
import { pulledHouse, shownAxis } from '../src/v2/houseShape';
import { followBoundary } from '../src/v2/shapeBoundary';
import { pulledShape, shapeBox } from '../src/v2/shapeHandles';
import { pulledWall } from '../src/v2/page/shapeTools';

const box = (x: number, y: number, w: number, h: number) => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + h },
  { x, y: y + h },
];
const near = (a: readonly { x: number; y: number }[], b: readonly { x: number; y: number }[]) => {
  expect(a).toHaveLength(b.length);
  a.forEach((p, i) => {
    expect(p.x).toBeCloseTo(b[i].x, 6);
    expect(p.y).toBeCloseTo(b[i].y, 6);
  });
};

describe('pulled shapes', () => {
  it('moves a point, a side and adds a point', () => {
    const shape = { points: box(0, 0, 10, 10), closed: true };
    expect(pulledShape(shape, { part: 'point', index: 2 }, { x: 10, y: 10 }, { x: 12, y: 13 })[2]).toEqual({ x: 12, y: 13 });
    near(pulledShape(shape, { part: 'edge', index: 1 }, { x: 10, y: 5 }, { x: 14, y: 5 }), box(0, 0, 14, 10));
    expect(pulledShape(shape, { part: 'edge', index: 0, insert: true }, { x: 5, y: 0 }, { x: 5, y: -3 })[1]).toEqual({ x: 5, y: -3 });
  });
  it('resizes from a corner with the opposite corner in place, along the walls', () => {
    const turned = transformRing(box(0, 0, 10, 6), { dx: 0, dy: 0, angle: 30 }, { x: 5, y: 3 }),
      frame = shapeBox(turned),
      corner = turned.reduce((best, p) => (p.x + p.y > best.x + best.y ? p : best)),
      k = [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ].findIndex(([su, sv]) => Math.hypot(frame.c.x + su * frame.hu * frame.u.x - sv * frame.hv * frame.u.y - corner.x, frame.c.y + su * frame.hu * frame.u.y + sv * frame.hv * frame.u.x - corner.y) < 1e-6),
      pulled = pulledShape({ points: turned, closed: true }, { part: 'corner', index: k }, corner, { x: corner.x + 2, y: corner.y + 1 });
    expect(pulled.some(p => Math.hypot(p.x - corner.x - 2, p.y - corner.y - 1) < 1e-6)).toBe(true);
    const opposite = turned[(turned.indexOf(corner) + 2) % 4];
    expect(pulled.some(p => Math.hypot(p.x - opposite.x, p.y - opposite.y) < 1e-6)).toBe(true);
  });
});

describe('house transforms', () => {
  it('gives back the pulled footprint, after a first turn and resize too', () => {
    const source = box(100, 50, 10, 6);
    let kept: ReturnType<typeof validateTransform> | undefined,
      shown = source;
    const grips = [
      { part: 'turn', index: 0 },
      { part: 'corner', index: 2 },
      { part: 'edge', index: -2 },
      { part: 'whole', index: 0 },
    ] as const;
    for (const grip of grips) {
      const axis = shownAxis(source, kept),
        turned = kept?.angle ?? 0,
        frame = shapeBox(shown, true, ((axis + turned) * Math.PI) / 180),
        pulled = pulledShape({ points: shown, closed: true }, grip, { x: 108, y: 60 }, { x: 110, y: 61 }, false, frame);
      kept = validateTransform(composeTransforms(kept, pulledHouse(shown, pulled, grip.part, axis, turned)));
      shown = transformRing(source, kept, ringCentroid(source));
      near(shown, pulled);
    }
  });
  it('refuses a size out of bounds', () => {
    expect(() => validateTransform({ dx: 0, dy: 0, angle: 0, stretch: { along: 40, across: 1, axis: 0 } })).toThrow();
  });
});

describe('shared boundaries', () => {
  it('carries the neighbour along a moved side, a moved corner and an added point', () => {
    const a = box(0, 0, 10, 10),
      b = box(10, 0, 10, 10);
    near(followBoundary(b, a, box(0, 0, 13, 10))!, box(13, 0, 7, 10));
    const added = pulledShape({ points: a, closed: true }, { part: 'edge', index: 1, insert: true }, { x: 10, y: 5 }, { x: 12, y: 5 });
    expect(followBoundary(b, a, added)!.some(p => Math.hypot(p.x - 12, p.y - 5) < 1e-6)).toBe(true);
    expect(followBoundary(box(30, 0, 5, 5), a, box(0, 0, 13, 10))).toBeUndefined();
  });
  it('moves only the shared part of a longer side', () => {
    const lot = box(0, 0, 10, 10),
      long = box(10, -10, 10, 30),
      out = followBoundary(long, lot, box(0, 0, 12, 10))!;
    expect(out).toContainEqual({ x: 12, y: 0 });
    expect(out).toContainEqual({ x: 12, y: 10 });
    expect(out).toContainEqual({ x: 10, y: -10 });
  });
});

describe('pulled walls', () => {
  const source = { ring: box(0, 0, 100, 100), gates: [{ id: 1, at: { x: 50, y: 0 }, kind: 'gate' as const }] };
  it('keeps the gate on its side', () => {
    const wall = pulledWall(source, [{ x: 0, y: -10 }, { x: 100, y: -10 }, ...source.ring.slice(2)])!;
    expect(wall.gates[0].at).toEqual({ x: 50, y: -10 });
    const added = pulledWall(source, pulledShape({ points: source.ring, closed: true }, { part: 'edge', index: 1, insert: true }, { x: 100, y: 50 }, { x: 120, y: 50 }))!;
    expect(added.ring).toHaveLength(5);
    expect(added.ring[2]).toEqual({ x: 120, y: 50 });
  });
});
