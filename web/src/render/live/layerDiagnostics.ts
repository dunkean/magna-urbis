/** Optional layer probes used by groundLayer, buildingsLayer and treesLayer. Owns observational counters and coarse-tile history; rendering and work decisions never read them. */
import type { LiveFrame, LiveLayerStats } from './contract';

/** Committed browser probes use ?test=1. Console callers can opt in before creating a layer with __muLayerDiagnostics. */
export function layerDiagnosticsEnabled(): boolean {
  const enabled = (globalThis as { __muLayerDiagnostics?: boolean }).__muLayerDiagnostics;
  return enabled ?? (typeof location !== 'undefined' && new URLSearchParams(location.search).get('test') === '1');
}

export class GroundDiagnostics {
  private coarseSince = new Map<number, number>();
  private coarseNext = new Map<number, number>();
  constructor(private readonly stats: LiveLayerStats) {
    Object.assign(stats, { otherTier: 0, drapeOtherTier: 0, coarseAgeMs: 0 });
  }
  ancestor(key: number, now: number): void {
    this.coarseNext.set(key, this.coarseSince.get(key) ?? now);
  }
  topFrame(now: number): void {
    let oldest = now;
    for (const since of this.coarseNext.values()) oldest = Math.min(oldest, since);
    this.stats.otherTier = this.coarseNext.size;
    this.stats.coarseAgeMs = now - oldest;
    [this.coarseSince, this.coarseNext] = [this.coarseNext, this.coarseSince];
    this.coarseNext.clear();
  }
  tiltedFrame(otherTier: number, drapeOtherTier: number): void {
    this.stats.otherTier = otherTier;
    this.stats.drapeOtherTier = drapeOtherTier;
  }
  /** A refinement tile was baked for `frame`: logged in `globalThis.__muGroundBakes` (the last 256, oldest first) with
   * where its centre lies on that frame's screen (x, y in -1..1; `behind` when it is behind the eye of a tilted frame),
   * to check that the view's tiles come first. The centre is taken at the height of the camera target. */
  baked(tier: number, ix: number, iy: number, mapSize: number, frame: LiveFrame | undefined): void {
    const log = ((globalThis as { __muGroundBakes?: GroundBake[] }).__muGroundBakes ??= []);
    const span = mapSize / 2 ** tier,
      x = (ix + 0.5) * span,
      y = (iy + 0.5) * span;
    let sx = NaN,
      sy = NaN,
      behind = false;
    if (frame?.camera.tilted) {
      const m = frame.camera.targetViewProjection,
        t = frame.camera.target,
        rx = x - t[0],
        ry = y - t[1];
      const w = m[3] * rx + m[7] * ry + m[15];
      sx = (m[0] * rx + m[4] * ry + m[12]) / w;
      sy = (m[1] * rx + m[5] * ry + m[13]) / w;
      behind = w <= 0;
    } else if (frame) {
      const m = frame.worldToClip;
      sx = m[0] * x + m[3] * y + m[6];
      sy = m[1] * x + m[4] * y + m[7];
    }
    log.push({ tier, ix, iy, sx: Math.round(sx * 100) / 100, sy: Math.round(sy * 100) / 100, behind, at: Math.round(performance.now()) });
    if (log.length > 256) log.splice(0, log.length - 256);
  }
}

export interface GroundBake {
  tier: number;
  ix: number;
  iy: number;
  sx: number;
  sy: number;
  behind: boolean;
  at: number;
}

export class BuildingDiagnostics {
  constructor(private readonly stats: LiveLayerStats) {
    Object.assign(stats, { blocks: 0, sliceMs: 0, demoted: 0 });
  }
  frame(): void {
    this.stats.blocks = 0;
  }
  selection(): void {
    this.stats.blocks = this.stats.demoted = 0;
  }
  block(): void {
    this.stats.blocks++;
  }
  demoted(): void {
    this.stats.demoted++;
  }
  slice(started: number): void {
    const ms = performance.now() - started;
    if (ms > this.stats.sliceMs) this.stats.sliceMs = ms;
  }
}

/** The 300 m target disc is a pitch-sweep probe, independent of the tree distance and budget. */
const INNER_METRES = 300;
export class TreeDiagnostics {
  private buildMs = 0;
  constructor(private readonly stats: LiveLayerStats) {
    Object.assign(stats, { inner: 0, front: 0, coarser: 1, thinner: 1, blocks: 0, built: 0, blockMs: 0, sliceMs: 0 });
  }
  selection(): void {
    this.stats.inner = this.stats.front = this.stats.blocks = 0;
  }
  block(counts: Int32Array, from: number, to: number, minX: number, minY: number, side: number, tx: number, ty: number, gx: number, gy: number, far: number): void {
    let count = 0;
    for (let i = from; i < to; i++) count += counts[i];
    if (Math.hypot(Math.max(tx - minX, minX + side - tx), Math.max(ty - minY, minY + side - ty)) <= INNER_METRES) this.stats.inner += count;
    if (Math.hypot(Math.max(minX - gx, 0, gx - minX - side), Math.max(minY - gy, 0, gy - minY - side)) <= far) this.stats.front += count;
    this.stats.blocks++;
  }
  levels(coarser: number, thinner: number): void {
    this.stats.coarser = coarser;
    this.stats.thinner = thinner;
  }
  /** `ms`: the time a worker already spent on it. */
  startBlock(ms = 0): void {
    this.buildMs = ms;
  }
  step<Y, R>(steps: Iterator<Y, R>): IteratorResult<Y, R> {
    const started = performance.now(),
      result = steps.next();
    this.buildMs += performance.now() - started;
    return result;
  }
  built(): void {
    this.stats.blockMs = this.buildMs;
    this.stats.built++;
  }
  slice(started: number): void {
    const ms = performance.now() - started;
    if (ms > this.stats.sliceMs) this.stats.sliceMs = ms;
  }
}
