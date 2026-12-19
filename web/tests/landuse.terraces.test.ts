import { describe, expect, it } from 'vitest';
import type { LandUseLayer } from '../src/gen/types';
import { withParentClasses } from '../src/gen/landuse/landClasses';
import { LAND_CLASSES, ROW_LEVEL_SHIFT } from '../src/render/style/landClasses';
import { holdingCrops, landDetail } from '../src/ui/landDetail';

function hillside(): LandUseLayer {
  const band = (y: number) => [
    { x: 0, y },
    { x: 50, y: y + 8 },
    { x: 100, y },
  ];
  const strips = Array.from({ length: 10 }, (_, i) => [...band(i * 10), ...band((i + 1) * 10).reverse()]);
  const poly = [...band(0), ...band(100).reverse()];
  const layer: LandUseLayer = {
    areas: [
      { kind: 'terrace' as LandUseLayer['areas'][number]['kind'], poly, strips },
      { kind: 'field', poly: poly.map(p => ({ x: p.x + 100, y: p.y })) },
    ],
    reserve: [],
    farmsteads: [],
  };
  return withParentClasses(layer);
}

describe('terraced fields on the physical and painted ground', () => {
  it('keeps one crop across the treads after mapping the native terrace to the field slot', () => {
    const layer = hillside();
    const area = layer.areas[0];
    expect(area).toMatchObject({ kind: 'field', landClass: 'terrace' });
    const { tone, strips } = holdingCrops(layer).get(area)!;
    expect(strips).toHaveLength(10);
    expect(new Set(strips).size).toBeGreaterThan(1);
    expect(strips.every(t => t > 0.7 && t < 1 && Math.abs(t - tone) <= 0.045)).toBe(true);
  });

  it('follows the bent risers and advertises them only on rasters that include the strips', () => {
    const layer = hillside();
    const fine = landDetail(layer)!;
    const distance = (x: number, y: number) => fine.rgba[4 * ((y - fine.y) * fine.n + x - fine.x) + 3];
    // At x = 50 the riser peaks at y = 58, well above the straight chord at y = 50.
    expect(distance(50, 58)).toBeLessThan(distance(50, 53));
    expect(distance(50, 58)).toBeLessThan(distance(150, 58));
    const id = LAND_CLASSES.indexOf('terrace') + 1;
    expect(id).toBe(11); // terraceClass in inputs.glsl
    const levels = (detail: typeof fine) => new Set(detail.classes!.data);
    expect(levels(fine)).toEqual(new Set([0, id | (7 << ROW_LEVEL_SHIFT)]));
    expect(levels(landDetail(layer, undefined, 32)!)).toEqual(new Set([0, id | (4 << ROW_LEVEL_SHIFT)]));
    const coarse = hillside();
    coarse.areas[0].strips = [];
    expect(levels(landDetail(coarse)!)).toEqual(new Set([0, id | (4 << ROW_LEVEL_SHIFT)]));
  });
});
