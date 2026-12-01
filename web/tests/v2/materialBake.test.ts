import { describe, expect, it, vi } from 'vitest';
import { bakeMaterialTile } from '../../src/v2/display/materialBake';
import type { MaterialTilePayload } from '../../src/v2/display/materialTileProtocol';

function render(x: number, y: number, side: number, constantPlanes: MaterialTilePayload['header']['constantPlanes'] = [null, null, null]): MaterialTilePayload {
  const count = constantPlanes.filter(plane => plane === null).length;
  const bytes = new Uint8Array(count * side * side * 4);
  for (let plane = 0; plane < count; plane++) {
    for (let row = 0; row < side; row++) {
      for (let column = 0; column < side; column++) {
        const index = ((plane * side + row) * side + column) * 4;
        bytes.set([x + column, y + row, x + column + 2 * (y + row), plane], index);
      }
    }
  }
  return { header: { layoutVersion: 1, heightEncoding: { min: 0, span: 200 }, constantPlanes }, bytes };
}

describe('Material worker tile baking', () => {
  it('keeps global pixel addresses and contiguous planes when baking quadrants', async () => {
    const bake = vi.fn(render);
    const tile = await bakeMaterialTile(-12, 500, 536, bake, () => false);

    expect(bake.mock.calls).toEqual([
      [-12, 500, 268],
      [256, 500, 268],
      [-12, 768, 268],
      [256, 768, 268],
    ]);
    expect(Buffer.compare(Buffer.from(tile!.bytes), Buffer.from(render(-12, 500, 536).bytes))).toBe(0);
  });

  it('combines only the stored planes when slices declare a constant plane', async () => {
    const constantPlanes = [null, [128, 128, 0, 0], null] as const;
    const bake = (x: number, y: number, size: number) => render(x, y, size, constantPlanes);
    const tile = await bakeMaterialTile(0, 0, 536, bake, () => false);
    expect(tile?.header.constantPlanes).toEqual(constantPlanes);
    expect(Buffer.compare(Buffer.from(tile!.bytes), Buffer.from(bake(0, 0, 536).bytes))).toBe(0);
  });

  it('drops all planes and skips remaining quadrants when a request is superseded', async () => {
    const bake = vi.fn(render);
    const abort = new AbortController();
    const tile = await bakeMaterialTile(
      0,
      0,
      536,
      bake,
      () => abort.signal.aborted,
      async () => abort.abort(),
    );

    expect(tile).toBeUndefined();
    expect(bake).toHaveBeenCalledOnce();
    await expect(bakeMaterialTile(0, 0, 152, bake, () => abort.signal.aborted)).resolves.toBeUndefined();
    expect(bake).toHaveBeenCalledOnce();
  });
});
