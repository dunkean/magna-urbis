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
});
