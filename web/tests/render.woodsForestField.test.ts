import { describe, expect, it } from 'vitest';
import { fieldWoodsKeep } from '../src/render/cartography/woods';
import { canopyMarks } from '../src/render/canopy';
import { TileIndex, boxesOf } from '../src/render/tileindex';
import type { TextureLayer } from '../src/render/scene';
import type { ForestField, ForestOccupation } from '../../rust/bridge/terrainForest';

/** A 960 m map: forest field cover and stand height bytes on the west half, none on the east; occupation free (no class). */
function forest(cls = 0): { field: ForestField; occupation: ForestOccupation } {
  const n = 32,
    rgba = new Uint8Array(n * n * 4),
    occ = new Uint8Array(n * n * 4);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      rgba.set(i < n / 2 ? [240, 120, 60, 255] : [0, 0, 0, 255], (j * n + i) * 4);
      // Open far negative, woods distance 0 (neutral), the class, root room saturated.
      occ.set([0, 128, cls, 255], (j * n + i) * 4);
    }
  return { field: { x: 0, y: 0, width: 960, n, rgba, key: 'woods' }, occupation: { x: 0, y: 0, width: 960, n, rgba: occ, key: 'occupation' } };
}

describe('vector woods follow the forest field (R5-4)', () => {
  it('stand where the field has a stand, not past it, and never on a field or town class', () => {
    const mark = (x: number) => ({ x, y: 480, r: 1, k: 0.2 });
    expect(fieldWoodsKeep(forest(), mark(200), 6.1, true)).toBe(true);
    // No stand height in the field (treeline, water, clearing): no crown, whatever the land use says.
    expect(fieldWoodsKeep(forest(), mark(760), 6.1, true)).toBe(false);
    // Cultivated fields (1) and towns (7) carry no woods (the Painted map's rules).
    expect(fieldWoodsKeep(forest(1), mark(200), 6.1, true)).toBe(false);
    expect(fieldWoodsKeep(forest(7), mark(200), 6.1, true)).toBe(false);
  });

  it('places canopy crowns on the field inside a wood tile, beyond its land-use polygon', () => {
    // A small land-use wood at the tile's corner: the field carries the woods over the whole west half.
    const poly = [
      { x: 10, y: 10 },
      { x: 40, y: 10 },
      { x: 40, y: 40 },
      { x: 10, y: 40 },
    ];
    const layer: TextureLayer = { kind: 'forest', areas: [{ poly }] as TextureLayer['areas'], index: new TileIndex(960, 256, boxesOf([poly]), 'overlap') };
    const tile = layer.index.tilesInRect({ minX: 0, minY: 0, maxX: 960, maxY: 960 })[0];
    const woods = forest();
    const polygonOnly = canopyMarks(layer, tile, 'seed'),
      followed = canopyMarks(layer, tile, 'seed', () => true).filter(m => fieldWoodsKeep(woods, m, 6.1 * m.r, true));
    expect(polygonOnly.every(m => m.x >= 10 && m.x <= 40 && m.y >= 10 && m.y <= 40)).toBe(true);
    expect(followed.some(m => m.x > 60 || m.y > 60)).toBe(true);
  });
});
