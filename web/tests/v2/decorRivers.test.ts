import { describe, expect, it } from 'vitest';
import type { River } from '../../src/gen/types';
import { cropWaterSvg } from '../../src/ui/decorWater';
import type { Decor } from '../../src/ui/decor';
import { alignDecorEstuaries } from '../../src/v2/decorEstuary';
import { decorTerrainLayer } from '../../src/v2/decorTerrain';

function savedBend(): Decor {
  const n = 20,
    size = n * n;
  const water = new Uint8Array(size),
    riverIds = new Int32Array(size).fill(-1),
    riverWidth = new Float32Array(size);
  const cells = [
    [2, 2],
    [3, 2],
    [4, 2],
    [5, 2],
    [5, 3],
    [5, 4],
    [5, 5],
    [6, 5],
    [7, 5],
    [8, 5],
    [8, 6],
    [8, 7],
    [8, 8],
  ];
  for (const [x, y] of cells) {
    const i = y * n + x;
    water[i] = 3;
    riverIds[i] = 21;
    riverWidth[i] = 1;
  }
  return { meta: { tags: {}, waterSvg: '<path d="M2,2L5,2L5,5Z" fill="#123456"/>' }, raster: { n, width: n, water, riverIds, riverWidth, height: new Float32Array(size), waterLevel: new Float32Array(size) } } as unknown as Decor;
}

describe('rivers restored from a saved decor', () => {
  it('keeps every segment of a narrow winding channel inside its own water cells', async () => {
    const decor = savedBend(),
      raster = decor.raster;
    const { rivers } = await decorTerrainLayer(decor, 'bend');
    expect(rivers).toHaveLength(1);
    const [river] = rivers;
    expect(river.width).toHaveLength(river.path.length);
    for (let i = 1; i < river.path.length; i++) {
      const a = river.path[i - 1],
        b = river.path[i];
      for (let j = 0; j < 32; j++) {
        const t = (j + 0.5) / 32;
        const x = Math.floor(a.x + (b.x - a.x) * t),
          y = Math.floor(a.y + (b.y - a.y) * t);
        expect(raster.riverIds[y * raster.n + x]).toBe(river.id);
      }
    }
  });

  it('retains consecutive editable reaches on the paired axis of a split saltwater mouth', () => {
    const raster = savedBend().raster;
    raster.water.fill(0);
    raster.riverIds.fill(-1);
    for (let x = 2; x < 18; x++) {
      const i = 10 * raster.n + x;
      raster.water[i] = x < 7 ? 3 : 1;
      if (x < 7) raster.riverIds[i] = 4;
    }
    const ribbon = '<path data-coastal-mouths="1" d="M2,9L8,9L12,8L17,7L17,14L12,13L8,12L2,12Z"/>';
    const reaches: River[] = [
      [
        { x: 2, y: 10.5 },
        { x: 6, y: 10.5 },
      ],
      [
        { x: 8, y: 9 },
        { x: 16, y: 8 },
      ],
      [
        { x: 9, y: 12 },
        { x: 17, y: 13 },
      ],
    ].map(path => ({ path, width: [3, 4], id: 4, mouth: 'sea' }));
    const corrected = alignDecorEstuaries(reaches, raster, ribbon);
    expect(corrected).toHaveLength(3);
    expect(corrected.map(r => r.mouth)).toEqual(['river', 'river', 'sea']);
    expect(corrected[0].path.at(-1)).toEqual(corrected[1].path[0]);
    expect(corrected[1].path.at(-1)).toEqual(corrected[2].path[0]);
    for (const reach of corrected) {
      expect(reach.path.every(p => p.y === 10.5)).toBe(true);
      expect(reach.width).toHaveLength(reach.path.length);
    }
    expect(corrected[2].path.at(-1)).toEqual({ x: 17, y: 10.5 });
    const cropped = cropWaterSvg('<path data-coastal-mouths="1" d="M6,14L12,14L16,13L21,12L21,19L16,18L12,17L6,17Z"/>', 4, 5, raster.width);
    expect(alignDecorEstuaries(reaches, raster, cropped)).toEqual(corrected);
    expect(alignDecorEstuaries(corrected, raster, ribbon)).toBe(corrected);
    expect(alignDecorEstuaries(reaches, raster, '<path d="M0,0Z"/>')).toBe(reaches);
  });
});
