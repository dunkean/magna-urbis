import { expect, test } from 'vitest';
import { example } from '../src/v2/atelier/document';
import { area, combine, validateDesign } from '../src/v2/atelier/geometry';
import { quickWings } from '../src/v2/atelier/quickWings';
import { raiseVolume } from '../src/v2/atelier/volumes';

test.each(['court', 'open', 'cross', 'keep'] as const)('independent adjacent ranges in %s', preset => {
  const d = example(true, true);
  quickWings(d, preset, 42, 36, 3);
  const design = validateDesign(d);
  expect(design.levels).toHaveLength(3);
  const { parts } = design.levels[0];
  const land = combine(parts, [], 'union');
  expect(land).toHaveLength(1);
  expect(land[0].holes).toHaveLength(['court', 'keep'].includes(preset) ? 1 : 0);
  expect(area(land[0])).toBeCloseTo(parts.reduce((sum, p) => sum + area(p), 0));
  const top = design.levels[2];
  raiseVolume(design, 2, top.parts[0].id);
  expect(design.levels[3].parts).toHaveLength(1);
  expect(() => quickWings(design, preset, 24, 24, 1)).toThrow();
});
