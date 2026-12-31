import { describe, expect, it, vi } from 'vitest';
import { paintCrowns, placeProps, placePropsSteps } from '../../src/v2/battlemap/ground/props';
import { finish } from '../../src/v2/battlemap/slices';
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
  it('can pause for a browser task and resume with the same goods', async () => {
    const steps = placePropsSteps(scene);
    const next = vi.spyOn(steps, 'next');
    const clock = vi.spyOn(performance, 'now').mockReturnValueOnce(0).mockReturnValueOnce(20);
    try {
      const task = finish(steps);
      await Promise.resolve();
      expect(next).toHaveBeenCalledTimes(1);
      expect(await task).toEqual(props);
    } finally {
      clock.mockRestore();
      next.mockRestore();
    }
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

describe('battlemap foliage', () => {
  it('keeps the original every-seventh-pixel colour at a clipped edge and splits the leaves into batches', () => {
    const width = 24,
      height = 18;
    const data = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < width * height; i++) data.set([140 + (i % 23), 100 + (i % 43), i % 109, i % 3 ? 255 : 0], i * 4);
    const read = vi.fn(() => ({ data }));
    let leaves = 0,
      fills = 0,
      base = '';
    const ctx = {
      canvas: { width, height },
      getTransform: () => ({ a: 8, e: 0, f: 0 }),
      getImageData: read,
      beginPath() {},
      arc() {},
      ellipse() {
        leaves++;
      },
      fill() {
        if (++fills === 2) base = String(ctx.fillStyle);
      },
    } as unknown as CanvasRenderingContext2D;
    const steps = paintCrowns(
      ctx,
      {
        ...scene,
        crowns: [
          [0.5, 0.5, 4],
          [100, 100, 2],
        ],
      },
      [0.62, -0.42],
    );
    let previous = 0;
    for (const _ of steps) {
      expect(leaves - previous).toBeLessThanOrEqual(128);
      previous = leaves;
    }
    expect(leaves - previous).toBeLessThanOrEqual(128);
    expect(leaves).toBe(448); // The second crown is entirely out of frame.
    expect(read).toHaveBeenCalledTimes(1);

    // Original sampling square, 26 px across and centred on (4, 4).
    const sum = [0, 0, 0];
    let count = 0;
    for (let k = 0; k < 26 * 26; k += 7) {
      const x = (k % 26) - 9,
        y = Math.floor(k / 26) - 9;
      const i = (y * width + x) * 4;
      if (x < 0 || y < 0 || x >= width || y >= height || !data[i + 3]) continue;
      for (let c = 0; c < 3; c++) sum[c] += data[i + c];
      count++;
    }
    expect(base).toBe(`rgb(${sum.map(v => Math.round((v / count) * 0.5)).join(' ')})`);
  });
});
