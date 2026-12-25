import { expect, it } from 'vitest';
import { heightPatch } from '../../src/render/heightPatch';
import { movedCoast } from '../../src/render/shoreEdit';
import { seaDistanceSurface } from '../../src/render/terrainWater';

const n = 512,
  width = 8000;
/** A coast across the map, with a cape pushed out when `cape` says so. */
const relief = (cape: boolean): Float32Array =>
  Float32Array.from({ length: n * n }, (_, i) => {
    const x = i % n,
      y = Math.floor(i / n),
      land = 260 - y + 20 * Math.sin(x / 40);
    return cape && Math.hypot(x - 300, y - 290) < 30 ? Math.max(land, 8) : land;
  });
const surface = (height: Float32Array) => {
  const field = { data: height, n };
  return seaDistanceSurface({ height, resolution: n, width, x: 0, y: 0, field });
};

it('measures the sea again around a moved shore as the whole map would', () => {
  const [before, after] = [relief(false), relief(true)],
    coast = surface(before),
    raster = { x: 0, y: 0, width, n: coast.n, data: coast.distance },
    field = { x: 0, y: 0, width, n, data: after };
  for (const [from, to, rect] of [
    [raster, after, { x0: 268, y0: 258, x1: 332, y1: 322 }],
    [{ ...raster, data: surface(after).distance }, before, { x0: 268, y0: 258, x1: 332, y1: 322 }],
  ] as const) {
    const moved = movedCoast(from, { ...field, data: to }, rect),
      whole = surface(to).distance,
      changed = heightPatch(from.data, moved.data)!;
    let worst = 0;
    // Around the change; past the reach of the brush the sea keeps its colours until the stroke becomes the map.
    for (let y = rect.y0; y <= rect.y1; y++) for (let x = rect.x0; x <= rect.x1; x++) worst = Math.max(worst, Math.abs(moved.data[y * n + x] - whole[y * n + x]));
    // Far at sea the window only knows the least distance.
    expect(worst).toBeLessThan(80);
    expect(Math.abs(moved.data[262 * n + 300] - whole[262 * n + 300])).toBeLessThan(0.5);
    expect(changed.x1 - changed.x0).toBeLessThan(200);
    expect(moved.data[10 * n + 10]).toBe(from.data[10 * n + 10]);
  }
});
