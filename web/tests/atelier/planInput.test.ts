import { expect, it } from 'vitest';
import { example } from '../../src/v2/atelier/document';
import { validateDesign } from '../../src/v2/atelier/geometry';
import { planInput } from '../../src/v2/atelier/planInput';
import type { PlanStorey } from '../../src/v2/interiors/contract';

it('ignores names, finishes and roofs, and follows walls, seeds and uses', () => {
  const planned = example(true);
  const [{ outer, holes }] = planned.levels[0].parts;
  planned.levels[0].layout = { rooms: [{ outline: outer, holes, kind: 'hall', body: 0, area: 160 }], doors: [], windows: [], stairs: [], hearths: [], wall: 0.4 } as unknown as PlanStorey;
  const edit = (change: (d: typeof planned) => void) => {
    const next = structuredClone(planned);
    change(next);
    return planInput(validateDesign(next));
  };
  const key = planInput(planned);
  expect(
    edit(d => {
      d.name = 'Renamed';
      d.condition = 'weathered';
      d.levels[0].wallMaterial = 'brick';
      Object.assign(d.levels[1].parts[0], { roof: 'hip', pitch: 35, turn: 90 });
    }),
  ).toBe(key);
  expect(edit(d => d.levels[0].seed++)).not.toBe(key);
  expect(edit(d => (d.levels[0].height += 0.5))).not.toBe(key);
  expect(edit(d => (d.levels[0].parts[0].outer[0].x -= 1))).not.toBe(key);
  expect(edit(d => (d.role = 'dwelling'))).not.toBe(key);
});
