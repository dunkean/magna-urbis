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
