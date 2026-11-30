/**
 * Height layers of the 2D ground, backend-independent: the stack policy of the regional detail layers and of the
 * Render3D refinements (at most two each, the newer cross-faded over the older). Both TerrainGl and TerrainGpu keep their uploaded
 * layers in this shape; only the upload and the release differ.
 */
import { DETAIL_FADE_MS } from './redraw';
import type { HeightLayer } from './contract';

/** An uploaded height layer: the CPU layer, its pyramid, its fade start (performance.now()). */
export interface StackedLayer {
  layer: HeightLayer;
  levels: Float32Array[];
  alpha: number;
  fadeStart: number;
}

/** Adds a layer on top of `stack`, releasing the oldest beyond two. */
export function pushLayer<T extends StackedLayer>(stack: T[], next: T, release: (layer: T | undefined) => void): void {
  stack.push(next);
  while (stack.length > 2) release(stack.shift());
}
/** A detail fully faded in hides the older ones beneath it: they are released. Returns the kept stack. */
export function dropHiddenDetails<T extends StackedLayer>(details: T[], now: number, release: (layer: T | undefined) => void): T[] {
  let opaque = -1;
  for (let i = 0; i < details.length; i++) if (now - details[i].fadeStart >= DETAIL_FADE_MS) opaque = i;
  if (opaque <= 0) return details;
  for (let i = 0; i < opaque; i++) release(details[i]);
  return details.slice(opaque);
}
