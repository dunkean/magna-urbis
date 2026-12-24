import { describe, expect, it } from 'vitest';
import { placeProps } from '../../src/v2/battlemap/ground/props';
import { insideRing, ringDistance, segmentDistance } from '../../src/v2/battlemap/ground/shapes';
import type { BattleScene } from '../../src/v2/battlemap/ground/scene';

const square = (x: number, y: number, w: number, h: number): number[] => [x, y, x + w, y, x + w, y + h, x, y + h];
const house = (id: string, x: number, y: number, role = '') => ({ id, rings: [square(x, y, 12, 8)], role, use: 'domestic' });
const scene: BattleScene = {
  rect: { x: 0, y: 0, width: 60, height: 40 },
  houses: [house('a', 4, 4), house('b', 30, 4, 'commerce.inn'), house('c', 4, 26, 'storage.warehouse'), house('d', 44, 28)],
  ways: [
    {
      path: [
        { x: 0, y: 18 },
        { x: 60, y: 18 },
      ],
      half: 3,
      street: true,
    },
  ],
  waters: [[square(24, 28, 8, 8)]],
  rivers: [],
  crowns: [[20, 8, 2]],
  markets: [[square(0, 13, 60, 10)]],
  sheds: [],
  orchard: [],
  fixtures: [square(29, 17, 2, 2)],
  doors: [{ a: { x: 9, y: 12 }, b: { x: 10.2, y: 12 }, building: 'a', width: 1.2 }],
  lights: [],
  fences: [
    {
      points: [
        { x: 0, y: 36 },
        { x: 60, y: 36 },
      ],
      closed: false,
    },
  ],
};

describe('the goods of a battle', () => {
  const props = placeProps(scene);
  it('are placed the same way twice', () => {
    expect(props.length).toBeGreaterThan(8);
    expect(placeProps(scene)).toEqual(props);
    expect(props.some(p => p.kind === 'stall')).toBe(true);
  });
  it('leave the walls, the doors, the water and the wells alone', () => {
    for (const { x, y } of props) {
      expect(scene.houses.some(h => insideRing(h.rings[0], x, y))).toBe(false);
      expect(ringDistance(scene.waters[0][0], x, y)).toBeGreaterThan(0);
      expect(ringDistance(scene.fixtures[0], x, y)).toBeGreaterThan(0.3);
      expect(Math.abs(y - 36)).toBeGreaterThan(0.2);
      expect(Math.hypot(x - 9.6, y - 12)).toBeGreaterThan(1.5);
    }
  });
  it('leave the ways free, stalls apart', () => {
    for (const { kind, x, y } of props) if (kind !== 'stall') expect(segmentDistance(x, y, 0, 18, 60, 18)).toBeGreaterThanOrEqual(3);
  });
});
