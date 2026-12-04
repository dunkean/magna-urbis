import { expect, it, vi } from 'vitest';
import { Retained } from '../src/render/live/retained';

it('cannot install an iterator from a superseded request', () => {
  const drawing = new Retained<string, string>();
  const a = drawing.request('a');
  const b = drawing.request('b');
  const stale = vi.fn(function* () {
    return 'old drawing';
  });
  expect(drawing.advance(a, stale, 0, () => 0)).toBe(false);
  expect(stale).not.toHaveBeenCalled();
  drawing.advance(
    b,
    function* () {
      return 'new drawing';
    },
    0,
    () => 0,
  );
  expect(drawing.shown).toBe('new drawing');
});

it('keeps the complete drawing through reversal and refusal, retries, and discards completions from a lost context', () => {
  const drawing = new Retained<string, string>();
  expect(drawing.status).toBe('empty');
  drawing.promote(drawing.request('a'), 'sharp roads');
  const cancelled = vi.fn();
  const building = drawing.request('b', 1);
  expect(drawing.request('b', 1)).toBe(building);
  expect(
    drawing.advance(
      building,
      function* () {
        try {
          yield 'worker';
          return 'revised roads';
        } finally {
          cancelled();
        }
      },
      0,
      () => 0,
    ),
  ).toBe(true);
  expect(drawing.status).toBe('held');
  drawing.request('a');
  expect(cancelled).toHaveBeenCalledOnce();
  expect(drawing.current).toBe(true);
  expect(drawing.promote(building, 'late')).toBe(false);
  const refused = drawing.request('b', 2);
  drawing.reject(refused);
  expect(drawing.status).toBe('failed');
  expect(drawing.shown).toBe('sharp roads');
  drawing.invalidate();
  const retry = drawing.request('b', 2);
  expect(drawing.promote(retry, 'revised roads')).toBe(true);
  expect(drawing.shown).toBe('revised roads');
  const lost = drawing.request('c');
  drawing.reset();
  expect(drawing.promote(lost, 'dead handles')).toBe(false);
  expect(drawing.shown).toBeUndefined();
  expect(drawing.promote(drawing.request('c'), 'restored')).toBe(true);
});
