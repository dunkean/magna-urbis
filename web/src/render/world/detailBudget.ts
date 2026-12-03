/**
 * Adaptive 3D detail shared by the town volumes and the modelled trees: a factor (1 = the fixed thresholds and budgets,
 * the floor kept by weak machines) raised while the moving frames keep the display's pace and lowered when they fall
 * behind it. The layers multiply their size thresholds and triangle budgets by it (buildingsLayer.ts, treesLayer.ts).
 *
 * Only the intervals between frames of a gesture are measured: a resting view draws on demand, its gaps are not frame
 * times. The pace is the mean interval of the last frames over the display's period (DisplayPace). The factor moves
 * by small steps, up slowly and down faster, with a dead band between the two triggers; a lowering remembers its level
 * as a ceiling for a while, so the factor does not climb straight back into the same stall. A gesture by itself never
 * changes the factor: only measured frame times do.
 */

/** Frame intervals outside this range are not gesture frames (a pause, or two notes of the same frame). */
const MIN_GAP_MS = 4,
  MAX_GAP_MS = 120;
/** The shortest interval taken as the display's (a 144 Hz refresh). */
const BEST_MIN_MS = 1000 / 144;
/** Intervals measured for the pace: about half a second at 60 Hz. */
const PACE_WINDOW = 32;
/** The display's period is a low percentile of the window: late frames do not move it, nor does one short interval
 * after a long one (their sum is two refreshes). Measured only once the window holds this many intervals. */
const PERIOD_PERCENTILE = 0.2,
  PERIOD_MIN_SAMPLES = 8;
/** Common refresh rates (Hz): an estimate within `SNAP` of one of their periods is taken as that period. */
const REFRESH_RATES = [30, 48, 50, 60, 72, 75, 85, 90, 100, 120, 144];
const SNAP = 0.06;
/** One interval weighs at most this many periods in the mean: a single hitch is one late frame, not a slow gesture. */
const HITCH_CAP = 3;
/** Keeping pace: the pace within this ratio of the display's period. Falling behind: beyond the second. */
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

const snapPeriod = (ms: number): number => {
  for (const rate of REFRESH_RATES) if (Math.abs(ms * rate - 1000) <= 1000 * SNAP) return 1000 / rate;
  return ms;
};

/**
 * The pace of a gesture's frames against the display's refresh. The intervals of the last frames are kept; their low
 * percentile, snapped to a common refresh rate, estimates the display's period, which is remembered across gestures
 * and creeps up slowly so that a display that slows down (another refresh rate, throttling) is followed. The pace is
 * the mean interval of the window, each interval capped at a few periods: jitter cancels out in the mean, and one
 * hitch counts as one late frame. Shared by the detail factor and the compositor's work budget.
 */
export class DisplayPace {
  /** The display's period (ms); Infinity until measured. */
  period = Infinity;
  private readonly gaps = new Float64Array(PACE_WINDOW);
  private readonly sorted = new Float64Array(PACE_WINDOW);
  private count = 0;
  private next = 0;
  /** Intervals measured in the window. */
  get samples(): number {
    return this.count;
  }
  /** One interval (ms) between two frames of a gesture. */
  add(gap: number): void {
    this.gaps[this.next] = gap;
    this.next = (this.next + 1) % PACE_WINDOW;
    if (this.count < PACE_WINDOW) this.count++;
    const crept = this.period * 1.002;
    if (this.count < PERIOD_MIN_SAMPLES) {
      if (Number.isFinite(crept)) this.period = crept;
      return;
    }
    const n = this.count,
      sorted = this.sorted.subarray(0, n);
    sorted.set(this.gaps.subarray(0, n));
    sorted.sort();
    const estimate = Math.max(BEST_MIN_MS, snapPeriod(sorted[Math.floor(PERIOD_PERCENTILE * (n - 1))]));
    this.period = Math.min(crept, estimate);
  }
  /** Mean interval of the window (ms), each interval capped at `HITCH_CAP` periods; 0 when nothing is measured. */
  mean(): number {
    if (!this.count) return 0;
    const cap = Number.isFinite(this.period) ? this.period * HITCH_CAP : Infinity;
    let sum = 0;
    for (let i = 0; i < this.count; i++) sum += Math.min(this.gaps[i], cap);
    return sum / this.count;
  }
  /** Mean interval over the period: 1 keeps the display's pace; 0 while the period is unknown. */
  ratio(): number {
    return Number.isFinite(this.period) ? this.mean() / this.period : 0;
  }
  /** A pause: the next gesture measures its own frames; the period is kept. */
  clear(): void {
    this.count = this.next = 0;
  }
  /** Forgets everything, the period included. */
  reset(): void {
    this.clear();
    this.period = Infinity;
  }
}

export class DetailBudget {
  private lastAt = -Infinity;
  private readonly pace = new DisplayPace();
  /** Gesture time measured since the last pause (ms). */
  private measured = 0;
  private factor: number;
  private changedAt = -Infinity;
  private ceiling = Infinity;
  private ceilingUntil = -Infinity;
  /** `start`: the factor before any measurement (the floor by default); the trees start at 1 and may also go below it. */
  constructor(
    private readonly floor = 1,
    private readonly max = 3,
    private readonly start = floor,
  ) {
    this.factor = start;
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
      this.pace.clear();
      return;
    }
    this.measured += gap;
    this.pace.add(gap);
    if (now >= this.ceilingUntil) this.ceiling = Infinity;
    // Decide on half a second of one gesture at least: its first frames include the start-up of the gesture.
    if (this.measured < DECIDE_AFTER_MS || this.pace.samples < PERIOD_MIN_SAMPLES) return;
    const ratio = this.pace.ratio();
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
  /** Forgets the measurements (a new display, a lost context); the factor returns to its start. */
  reset(): void {
    this.lastAt = this.changedAt = this.ceilingUntil = -Infinity;
    this.ceiling = Infinity;
    this.pace.reset();
    this.measured = 0;
    this.factor = this.start;
  }
}

/** The controller of the page's 3D detail. */
export const detailBudget = new DetailBudget();
