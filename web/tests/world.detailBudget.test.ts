import { describe, expect, it } from 'vitest';
import { DetailBudget } from '../src/render/world/detailBudget';

/** Feeds `seconds` of gesture frames at `interval` ms from `start`; returns the time reached. */
function gesture(budget: DetailBudget, start: number, seconds: number, interval: number | (() => number), moving = true): number {
  let now = start;
  while (now < start + seconds * 1000) {
    now += typeof interval === 'number' ? interval : interval();
    budget.note(now, moving);
  }
  return now;
}

describe('adaptive 3D detail', () => {
  it('raises the detail gradually while gestures keep the display pace, up to its maximum', () => {
    const budget = new DetailBudget(1, 3);
    let now = gesture(budget, 0, 1, 16.7);
    const early = budget.value;
    expect(early).toBeGreaterThan(1);
    expect(early).toBeLessThan(1.5);
    now = gesture(budget, now, 20, 16.7);
    expect(budget.value).toBe(3);
  });

  it('lowers it when the frames fall behind, recovers slowly, and never goes under the floor', () => {
    const budget = new DetailBudget(1, 3);
    let now = gesture(budget, 0, 20, 16.7);
    expect(budget.value).toBe(3);
    now = gesture(budget, now, 1.5, 33.4);
    const lowered = budget.value;
    expect(lowered).toBeLessThan(3);
    now = gesture(budget, now, 10, 50);
    expect(budget.value).toBe(1);
    // Back to pace: a gradual climb, capped for a while below the level that stalled.
    now = gesture(budget, now, 1, 16.7);
    expect(budget.value).toBeLessThan(1.5);
  });

  it('ignores resting views and pauses: a gesture by itself changes nothing', () => {
    const budget = new DetailBudget(1, 3);
    gesture(budget, 0, 5, 16.7, false);
    expect(budget.value).toBe(1);
    // Frames 200 ms apart are separate redraws, not a slow gesture.
    const now = gesture(budget, 10000, 5, 200);
    expect(budget.value).toBe(1);
    gesture(budget, now, 0.2, 16.7);
    expect(budget.value).toBe(1);
  });

  it('holds its level inside the dead band between keeping pace and falling behind', () => {
    const budget = new DetailBudget(1, 3);
    let now = gesture(budget, 0, 3, 16.7);
    const level = budget.value;
    // Alternating 16.7 and 25 ms frames: about 1.25 times the best interval.
    let odd = false;
    now = gesture(budget, now, 5, () => ((odd = !odd) ? 16.7 : 25));
    expect(budget.value).toBe(level);
  });
  it('keeps raising on a 60 Hz display whose frame times jitter by 2 ms', () => {
    const budget = new DetailBudget(1, 3);
    let seed = 7;
    const random = (): number => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    gesture(budget, 0, 20, () => 1000 / 60 + (random() * 2 - 1) * 2);
    expect(budget.value).toBe(3);
  });

  it('does not lower the detail for a single hitch', () => {
    const budget = new DetailBudget(1, 3);
    let now = gesture(budget, 0, 20, 1000 / 60);
    expect(budget.value).toBe(3);
    // A late frame then an early one (their sum is two refreshes), later one long stall.
    budget.note((now += 25), true);
    budget.note((now += 8), true);
    now = gesture(budget, now, 2, 1000 / 60);
    budget.note((now += 100), true);
    gesture(budget, now, 5, 1000 / 60);
    expect(budget.value).toBe(3);
  });

  it('follows a 144 Hz display, and lowers the detail when the frames fall to half its rate', () => {
    const budget = new DetailBudget(1, 3);
    let flip = false;
    const now = gesture(budget, 0, 20, () => 1000 / 144 + ((flip = !flip) ? 0.4 : -0.4));
    expect(budget.value).toBe(3);
    gesture(budget, now, 1.5, 2000 / 144);
    expect(budget.value).toBeLessThan(3);
  });
});
