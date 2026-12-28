import { expect, it } from 'vitest';
import { EditSteps } from '../../src/v2/page/editProgress';

it('keeps one forward bar when terrain reveals roads and a town and the worker restarts its counters', () => {
  const steps = new EditSteps();
  const progress = (completed: number, total = 10) => steps.progress({ stage: 'terrain', label: '', completed, total });
  expect(steps.count).toBe('1/…');
  expect(progress(8)).toBe(40);
  expect(progress(0, 0)).toBe(40);
  expect(steps.afterTerrain(3)).toBe(50);
  expect(progress(0)).toBe(50);
  expect(steps.count).toBe('1/4');
  expect(steps.next()).toBe(50);
  expect(steps.count).toBe('2/4');
  const roads = progress(9);
  expect(roads).toBeGreaterThan(50);
  expect(progress(1)).toBe(roads);
  expect(steps.next()).toBeGreaterThan(roads);
  expect(steps.count).toBe('3/4');
  expect(steps.next()).toBeLessThan(100);
  expect(steps.count).toBe('4/4');
  expect(progress(10)).toBe(100);
});
