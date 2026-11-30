import { describe, expect, it, vi } from 'vitest';
import { bakeSatelliteTile } from '../../src/v2/display/satelliteBake';

function render(x: number, y: number, side: number): Uint8Array {
  const bytes = new Uint8Array(3 * side * side * 4);
  for (let plane = 0; plane < 3; plane++) {
    for (let row = 0; row < side; row++) {
      for (let column = 0; column < side; column++) {
        const index = ((plane * side + row) * side + column) * 4;
        bytes.set([x + column, y + row, x + column + 2 * (y + row), plane], index);
      }
    }
  }
  return bytes;
}

describe('Satellite worker tile baking', () => {
  it('keeps global pixel addresses and contiguous planes when baking quadrants', async () => {
    const bake = vi.fn(render);
    const tile = await bakeSatelliteTile(-12, 500, 536, bake, () => false);

    expect(bake.mock.calls).toEqual([
      [-12, 500, 268],
      [256, 500, 268],
      [-12, 768, 268],
      [256, 768, 268],
    ]);
    expect(Buffer.compare(Buffer.from(tile!), Buffer.from(render(-12, 500, 536)))).toBe(0);
  });

  it('drops all planes and skips remaining quadrants when a request is superseded', async () => {
    const bake = vi.fn(render);
    const abort = new AbortController();
    const tile = await bakeSatelliteTile(
      0,
      0,
      536,
      bake,
      () => abort.signal.aborted,
      async () => abort.abort(),
    );

    expect(tile).toBeUndefined();
    expect(bake).toHaveBeenCalledOnce();
    await expect(bakeSatelliteTile(0, 0, 152, bake, () => abort.signal.aborted)).resolves.toBeUndefined();
    expect(bake).toHaveBeenCalledOnce();
  });
});
