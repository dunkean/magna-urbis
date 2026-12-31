import { expect, it } from 'vitest';
import { DEFAULTS } from '../src/gen/options';
import { illustrationFrame } from '../src/v2/visibleMap';

const world = { mapSize: 1000, options: { ...DEFAULTS, mapDimensions: { width: 1000, height: 500 } } };
const frame = { view: { cx: 50, cy: 250, scale: 2 }, width: 400, height: 300 };

it('clips paper and context together at the top and left of a rectangular map', () => {
  expect(illustrationFrame(frame, world)).toEqual({ left: 100, top: 150, width: 300, height: 150, view: { cx: 75, cy: 287.5, scale: 2 } });
});

it('cuts all four margins at overview and rejects a completely empty view', () => {
  const overview = { ...frame, view: { cx: 500, cy: 500, scale: 0.2 } };
  expect(illustrationFrame(overview, world)).toMatchObject({ left: 100, top: 100, width: 200, height: 100, view: overview.view });
  expect(illustrationFrame({ ...frame, view: { ...frame.view, cx: -300 } }, world)).toBeUndefined();
});

it('keeps the original framing for an oblique view', () => {
  const tilted = { ...frame, view: { ...frame.view, pitch: 0.8 } };
  expect(illustrationFrame(tilted, world)).toEqual({ ...tilted, left: 0, top: 0 });
});
