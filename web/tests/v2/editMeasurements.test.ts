import { afterEach, expect, it, vi } from 'vitest';
import { editMeasurements } from '../../src/v2/editMeasurements';
import { beginLocalEditTrace, setLocalEditTrace } from '../../src/v2/localEditTrace';

afterEach(() => {
  setLocalEditTrace();
  performance.clearMarks('v2:render:first-useful-frame');
  performance.clearMarks('v2:render:visible-complete');
  vi.unstubAllGlobals();
});

it('records only while enabled and keeps milestones of the edited render request', () => {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('document', { visibilityState: 'visible' });
  const work = { 'volumes.meshBuildingVisits': 8 };
  vi.stubGlobal('__muWork', work);
  const measurements = editMeasurements({ isBusy: () => false, view: () => ({ cx: 0, cy: 0, scale: 1 }) });
  expect(beginLocalEditTrace).toBeUndefined();
  measurements.enable();
  const run = beginLocalEditTrace?.({ action: 'town', town: 'main', stage: 'buildings' });
  expect(measurements.status()).toBe('running');
  run?.phase('showStart');
  performance.mark('v2:render:first-useful-frame', { detail: { request: 17 } });
  performance.mark('v2:render:first-useful-frame', { detail: { request: 18 } });
  performance.mark('v2:render:visible-complete', { detail: { request: 18 } });
  run?.phase('unlocked');
  work['volumes.meshBuildingVisits'] += 3;
  run?.finish('done', undefined, 18);
  work['volumes.meshBuildingVisits']++;
  expect(measurements.status()).toBe('done');
  const report = measurements.report().run;
  expect(report?.command.town).toBe('main');
  expect(report?.render.map(entry => entry.name)).toEqual(['v2:render:first-useful-frame', 'v2:render:visible-complete']);
  expect(report?.durationsMs.firstUsefulFrame).toBe(report?.render[0].ms);
  expect(report?.durationsMs.visibleComplete).toBe(report?.render[1].ms);
  expect(report?.work).toEqual({ 'volumes.meshBuildingVisits': 3 });
  expect(report?.durationsMs.interactive).toBeGreaterThanOrEqual(0);
  expect(report?.durationsMs.workerCompute).toBeUndefined();
  measurements.enable(false);
  expect(beginLocalEditTrace).toBeUndefined();
  expect(measurements.report()).toEqual({ clicks: [], run: undefined });
});
