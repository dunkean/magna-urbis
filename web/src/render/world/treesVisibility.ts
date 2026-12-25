import { TREE_PLAN_ANGLE } from '../../../../rust/bridge/treeOwnership';
/** Camera-dependent coverage of modelled trees. The layer can skip selection and streaming when the view is
 * overhead or the landscape around the target outgrows the modelled radius. */
import type { LiveFrame } from '../live/contract';
import { TREE_SIZE_M } from './treesBlocks';
import { clampTreeDistance } from '../terrain3dTrees';
import type { WorldRelief } from './contract';

const smooth = (x: number): number => {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
};

export class TreeCoverage {
  /** The target sets the zoom fade. Eye clearance keeps the foreground as the orbit lowers.
   * Distant trees fade independently in the draw shader. */
  opacity(frame: LiveFrame, relief: WorldRelief, radius: number): number {
    radius = clampTreeDistance(radius);
    const camera = frame.camera;
    if (camera.pitch <= TREE_PLAN_ANGLE) return 0;
    const clearance = camera.eye[2] - relief.heightAt(camera.eye[0], camera.eye[1]) * camera.rise;
    const eyeCoverage = 1 - smooth((clearance / radius - 0.35) / 0.45);
    if (eyeCoverage === 1) return 1;
    const pixels = (TREE_SIZE_M * camera.focal * camera.rise * Math.sin(camera.pitch)) / (frame.dpr * Math.max(0.5, camera.distance));
    const targetCoverage = smooth((pixels - 1) / 3) * (1 - smooth((camera.distance / radius - 0.6) / 0.65));
    return Math.max(eyeCoverage, targetCoverage);
  }
}

/** Approach (TreeCoverage.opacity) at which the trees stand up, and below which they lie down again. */
const STAND = { enter: 0.5, leave: 0.35 } as const;
const RISE_MS = 600;
/** Locked trees ("Always 3D trees") only stand up between the plan and the tilted view: briefly. */
const LOCKED_RISE_MS = 200;
/** A view not drawn for this long opens with its trees as they rest. */
const UNSEEN_MS = 1000;

/** The opacity the standing trees are drawn with. A view at rest shows each tree once: standing over a crown-free ground, or
 * painted flat in it. Drawn at the approach itself, a whole range of low orbits rested on half-dissolved trees over their
 * flat crowns, two trees for every root. The dissolve belongs to time: between the two it lasts RISE_MS, then ends. */
export class TreeRise {
  private up = false;
  private from = 0;
  private since = -Infinity;
  private value = 0;
  private seen = -Infinity;
  /** The dissolve needs the next frame. */
  get moving(): boolean {
    return this.value !== Number(this.up);
  }
  reset(now = -Infinity): 0 {
    this.seen = now;
    this.up = false;
    this.since = -Infinity;
    return (this.value = this.from = 0);
  }
  at(approach: number, frame: Pick<LiveFrame, 'now' | 'exportBackground'>, locked = false): number {
    const now = Number.isFinite(frame.now) ? frame.now : performance.now(),
      up = approach >= (this.up ? STAND.leave : STAND.enter);
    if (up !== this.up) {
      this.up = up;
      this.from = this.value;
      this.since = now;
    }
    // A view that opens and a still picture show their trees as they rest. A zoom that runs past either end of the approach
    // lets the trees finish: cut short, the whole forest came or went in one frame.
    const opens = now - this.seen > UNSEEN_MS && approach === Number(up);
    this.seen = now;
    if (opens || frame.exportBackground !== undefined) {
      this.since = -Infinity;
      return (this.value = Number(up));
    }
    const step = Math.max(0, now - this.since) / (locked ? LOCKED_RISE_MS : RISE_MS);
    return (this.value = up ? Math.min(1, this.from + step) : Math.max(0, this.from - step));
  }
}
