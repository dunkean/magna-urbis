import { describe, expect, it } from 'vitest';
import contract from '../../rust/crates/core/src/landuse/classes.json';
import { LAND_CLASSES, LAND_CLASS_LOOKS, ROW_LEVEL_SHIFT, landClassUniforms, rowSpacingOfLevel } from '../src/render/style/landClasses';
import { landClassRaster } from '../src/ui/landDetail';
import { PALETTES } from '../src/render/styles';
import type { LandUseLayer } from '../src/gen/types';

describe('land-use class looks (LU-5)', () => {
  it('gives every refined class of the contract a look and a GPU slot', () => {
    const refined = Object.entries(contract.classes as Record<string, { parent?: string }>)
      .filter(([, c]) => c.parent)
      .map(([id]) => id);
    expect(LAND_CLASSES).toEqual(refined);
    for (const id of LAND_CLASSES) expect(LAND_CLASS_LOOKS[id].label).toHaveLength(2);
    const { uLandClassTint, uLandClassShape } = landClassUniforms();
    // landClass.glsl declares 17 entries: "no class" then the refined classes.
    expect(uLandClassTint).toHaveLength(17 * 4);
    expect(uLandClassShape).toHaveLength(17 * 4);
  });

  it('rasterises each class area to its id and leaves the rest at 0', () => {
    const square = (x: number) => [
      { x, y: 0 },
      { x: x + 100, y: 0 },
      { x: x + 100, y: 100 },
      { x, y: 100 },
    ];
    const layer: LandUseLayer = {
      areas: [
        { kind: 'orchard', landClass: 'vineyard', rowSpacing: 2.6, poly: square(0) },
        { kind: 'field', poly: square(200) },
        { kind: 'pasture', landClass: 'paddock', poly: square(400) },
      ],
      farmsteads: [],
      reserve: [],
    };
    const raster = landClassRaster(layer)!;
    const at = (x: number, y: number) => raster.data[Math.floor((y - raster.y) / (raster.width / raster.n)) * raster.n + Math.floor((x - raster.x) / (raster.width / raster.n))];
    // Low five bits: the class; top three: the row spacing level (4, the class period, without a spacing).
    expect(at(50, 50) & 31).toBe(LAND_CLASSES.indexOf('vineyard') + 1);
    expect(rowSpacingOfLevel('vineyard', at(50, 50) >> ROW_LEVEL_SHIFT)).toBeCloseTo(2.6, 0);
    // forest.glsl orchardCrown and orchardRows.ts ORCHARD_CLASS_TREES name the olive and palm classes by these ids.
    expect([LAND_CLASSES.indexOf('olive') + 1, LAND_CLASSES.indexOf('palm-garden') + 1]).toEqual([6, 7]);
    expect(at(450, 50)).toBe((LAND_CLASSES.indexOf('paddock') + 1) | (4 << ROW_LEVEL_SHIFT));
    expect(at(250, 50)).toBe(0);
  });

  it('declares per style which classes have their own look; the others keep the parent', () => {
    expect(PALETTES.parchment.landClasses.hatch).toBe(true);
    expect(PALETTES.parchment.landClasses.classes).toContain('vineyard');
    expect(PALETTES.cadastre.landClasses.outline).toBe(true);
    expect(PALETTES.engraving.landClasses.classes).toEqual([]);
  });
});
