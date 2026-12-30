import { describe, expect, it } from 'vitest';
import { assembleFamily } from '../src/render/ground/assemble';
import { PHYSICAL_FAMILY } from '../src/render/ground/families/physical';
import { PAINTED_MAP_FAMILY } from '../src/render/ground/families/painted-map';
import { paddySeason } from '../src/render/ground/modules/landClass';
import { LAND_CLASSES } from '../src/render/style/landClasses';
import { CROP, plantingAt } from '../src/render/world/cropPlants';

describe('rice basins', () => {
  it('fills before transplanting, closes the canopy, drains, ripens and cuts', () => {
    const spring = paddySeason(0.21), summer = paddySeason(0.46), autumn = paddySeason(0.66), cut = paddySeason(0.81);
    expect(spring.uRiceBed[3]).toBe(1);
    expect(spring.uRiceBed[2]).toBeGreaterThan(spring.uRiceBed[0]);
    expect(spring.uRiceLeaf[3]).toBeLessThan(0.25);
    expect(summer.uRiceLeaf[3]).toBeGreaterThan(0.8);
    expect(summer.uRiceLeaf[1]).toBeGreaterThan(summer.uRiceLeaf[0]);
    expect(autumn.uRiceBed[3]).toBe(0);
    expect(autumn.uRiceLeaf[0]).toBeGreaterThan(autumn.uRiceLeaf[1]);
    expect(cut.uRiceLeaf[3]).toBeLessThan(0.3);
    expect(paddySeason(0).uRiceBed[3]).toBe(0);
  });

  it('staggered cross banks leave the alternate row plantable, including at negative coordinates', () => {
    const rows = { x: -50, y: -50, width: 100, n: 1, rgba: Uint8Array.of(0, 128, 255, 255), key: 'rice' };
    const detail = { ...rows, classes: { ...rows, data: Uint8Array.of(128 + LAND_CLASSES.indexOf('paddy') + 1) } };
    for (const y of [10.4, -31.2]) {
      expect(plantingAt(detail, false, 20.16, y)).toBe(0);
      expect(plantingAt(detail, false, 39.84, y)).toBe(CROP.rice);
    }
    for (const y of [31.2, -10.4]) {
      expect(plantingAt(detail, false, 20.16, y)).toBe(CROP.rice);
      expect(plantingAt(detail, false, 39.84, y)).toBe(0);
    }
  });

  it('keeps both maps on the planted grid and excludes cereal strokes and relief', () => {
    const physical = assembleFamily(PHYSICAL_FAMILY);
    const painted = assembleFamily(PAINTED_MAP_FAMILY).find(p => p.pass === 'painted-ground')!.source;
    expect(physical.find(p => p.pass === 'land-holding')!.source).toContain('!paddyClass(landClass)');
    expect(painted).toContain('terraceClass(lc) || paddyClass(lc)');
    for (const source of [physical.find(p => p.pass === 'land-paint')!.source, painted]) {
      expect(source).toContain(`bool paddyClass(int lc) { return (lc & 31) == ${LAND_CLASSES.indexOf('paddy') + 1}; }`);
      expect(source).toContain('mod(floor(q.x) + 1., 2.)');
      const [, across, along] = source.match(/cos\(p\.x\*([\d.]+)\)[^;]+;\s*rows .*?cos\(p\.y\*([\d.]+)\)/)!.map(Number);
      expect(2 * Math.PI / across).toBeCloseTo(0.52, 5);
      expect(2 * Math.PI / along).toBeCloseTo(0.48, 5);
    }
  });
});
