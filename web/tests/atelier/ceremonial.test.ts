import { describe, expect, it } from 'vitest';
import { distToRing } from '../../src/gen/geo/poly';
import { ceremonial } from '../../src/v2/atelier/ceremonial';
import { example } from '../../src/v2/atelier/document';
import { combine, validateDesign } from '../../src/v2/atelier/geometry';
import { footprint, size } from '../../src/v2/atelier/planFootprint';
import { roofPatches } from '../../src/v2/atelier/sceneRoof';
import { roofSurfaces } from '../../src/v2/atelier/roofLayer';

describe('ceremonial estates', () => {
  it('tiles the stepped tomb roofs even when opposite ridge vertices coincide', () => {
    const culture = 'european-organic';
    for (const [role, seed] of [
      ['mausoleum', 1763],
      ['mausoleum', 4789],
      ['tomb', 1763],
    ] as const) {
      const estate = ceremonial(role, culture, 38, 42, 0.55, seed);
      const d = validateDesign({ ...example(true), role, culture, seed, ...estate });
      for (const pan of roofSurfaces(d, 0)) {
        const patches = roofPatches(pan, 6.55, { roof: 'hip', pitch: 35, wall: 'ashlar', cover: 'slate' });
        expect(patches.some(f => f.kind === 'cover')).toBe(true);
        expect(patches.every(f => f.points.every(p => Number.isFinite(p.z)))).toBe(true);
      }
    }
  });
  for (const role of ['elite.palace', 'funerary.mausoleum']) {
    it('keeps the threshold, the central drum and the upper ranges connected for ' + role, () => {
      const topologies = new Set<string>();
      const base = example(true);
      for (const [seed, culture] of ['medina', 'european-organic', 'elven', 'persian', 'byzantine-greek'].entries()) {
        const [width, depth] = [
          [38, 42],
          [104, 100],
          [200, 200],
          [50, 130],
          [160, 45],
        ][seed];
        const estate = ceremonial(role, culture, width, depth, 0.8, seed);
        const d = validateDesign({ ...base, role, culture, seed, ...estate });
        const ground = footprint(d.levels[0]);
        expect(distToRing(ground.land[0].outer, estate.entrance)).toBeLessThan(0.002);
        expect(ground.bodies[0]).toHaveLength(role === 'funerary.mausoleum' ? 8 : 4);
        expect(d.levels.some(l => l.parts.some(p => (p.extra ?? 0) > 7))).toBe(true);
        for (const [i, level] of d.levels.entries()) {
          const { bodies, land } = footprint(level);
          expect(land).toHaveLength(1);
          expect(size(land)).toBeCloseTo(size(level.parts), 6);
          expect(bodies).toHaveLength(level.parts.length);
          expect(bodies.flat().every(p => Math.abs(p.x) <= width / 2 && Math.abs(p.y) <= depth / 2)).toBe(true);
          if (i) expect(combine(land, footprint(d.levels[i - 1]).land, 'difference')).toHaveLength(0);
        }
        topologies.add([ground.bodies.length, ground.land[0].holes.length, ground.programs.filter(p => p === 'tower').length].join('/'));
      }
      expect(topologies.size).toBeGreaterThan(1);
    });
  }
});
