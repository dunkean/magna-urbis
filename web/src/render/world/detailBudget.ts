/**
 * Adaptive 3D detail shared by the town volumes and the modelled trees: a factor (1 = the fixed thresholds and budgets,
 * the floor kept by weak machines) raised while the moving frames keep the display's pace and lowered when they fall
 * behind it. The layers multiply their size thresholds and triangle budgets by it (buildingsLayer.ts, treesLayer.ts).
 *
 * Only the intervals between frames of a gesture are measured: a resting view draws on demand, its gaps are not frame
 * times. The interval is smoothed over about 0.6 s and compared with the best interval seen (the display's refresh).
 * The factor moves by small steps, up slowly and down faster, with a dead band between the two triggers; a lowering
 * remembers its level as a ceiling for a while, so the factor does not climb straight back into the same stall. A
 * gesture by itself never changes the factor: only measured frame times do.
 */

/** Frame intervals outside this range are not gesture frames (a pause, or two notes of the same frame). */
const MIN_GAP_MS = 4,
  MAX_GAP_MS = 120;
/** The shortest interval taken as the display's (a 144 Hz refresh). */
const BEST_MIN_MS = 1000 / 144;
/** Smoothing time constant of the interval (ms). */
const SMOOTH_MS = 600;
/** Keeping pace: the smoothed interval within this ratio of the best one. Falling behind: beyond the second. */
const KEEPS_PACE = 1.12,
  BEHIND = 1.35;
/** Steps of the factor and the least time between two of them (ms). */
const RAISE = 1.12,
  LOWER = 1.25,
  RAISE_EVERY_MS = 700,
  LOWER_EVERY_MS = 300;
/** How long a lowering caps the factor (ms). */
const CEILING_MS = 8000;
/** Gesture time measured before the factor may change (ms). */
const DECIDE_AFTER_MS = 500;

export class DetailBudget {
  private lastAt = -Infinity;
  private best = Infinity;
  private smooth = 0;
  /** Gesture time measured since the last pause (ms). */
  private measured = 0;
  private factor: number;
  private changedAt = -Infinity;
  private ceiling = Infinity;
  private ceilingUntil = -Infinity;
  constructor(
    private readonly floor = 1,
    private readonly max = 3,
  ) {
    this.factor = floor;
  }
  /** The detail factor, `floor` to `max`. */
  get value(): number {
    return this.factor;
  }
  /** One presented frame at `now` (ms); `moving`: a frame of a gesture. */
  note(now: number, moving: boolean): void {
    if (!Number.isFinite(now)) return;
    const gap = now - this.lastAt;
    if (gap < MIN_GAP_MS && gap >= 0) return;
    this.lastAt = now;
    if (!moving || !(gap <= MAX_GAP_MS)) {
      this.measured = 0;
      return;
    }
    this.measured += gap;
    // The best interval creeps up so that a display that slows down (another refresh rate, throttling) is followed.
    // Two frames closer than a 144 Hz display's are a redraw in between, not the display's pace.
    this.best = Math.max(BEST_MIN_MS, Math.min(this.best * 1.002, gap));
    this.smooth = this.smooth ? this.smooth + (gap - this.smooth) * (1 - Math.exp(-gap / SMOOTH_MS)) : gap;
    const ratio = this.smooth / this.best;
    if (now >= this.ceilingUntil) this.ceiling = Infinity;
    // Decide on half a second of one gesture at least: its first frames include the start-up of the gesture.
    if (this.measured < DECIDE_AFTER_MS) return;
    if (ratio > BEHIND && this.factor > this.floor && now - this.changedAt >= LOWER_EVERY_MS) {
      this.ceiling = this.factor / RAISE;
      this.ceilingUntil = now + CEILING_MS;
      this.factor = Math.max(this.floor, this.factor / LOWER);
      this.changedAt = now;
    } else if (ratio < KEEPS_PACE && now - this.changedAt >= RAISE_EVERY_MS) {
      const next = Math.min(this.max, this.ceiling, this.factor * RAISE);
      if (next > this.factor) {
        this.factor = next;
        this.changedAt = now;
      }
    }
  }
  /** Forgets the measurements (a new display, a lost context); the factor returns to its floor. */
  reset(): void {
    this.lastAt = this.changedAt = this.ceilingUntil = -Infinity;
    this.best = this.ceiling = Infinity;
    this.smooth = this.measured = 0;
    this.factor = this.floor;
  }
}

/** The controller of the page's 3D detail. */
export const detailBudget = new DetailBudget();
