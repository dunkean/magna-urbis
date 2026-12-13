/**
 * Picking of a drawn name in screen pixels, through the projection of the view on screen: the top view and the tilted
 * one alike. A standing name is drawn at the projection of its anchor, a name along a path follows the projected path,
 * so the distance of a click to a name is measured there, never in metres of the ground (which a perspective stretches
 * towards the horizon and shrinks under the eye).
 */
import type { ScreenProjection } from '../render/world/camera';

export interface PickPoint {
  x: number;
  y: number;
}

/** Screen distance (CSS pixels) of `click` to the projected point or path; Infinity where nothing projects (behind the eye). */
export function screenLabelDistance(projection: ScreenProjection, click: readonly [number, number], anchor: PickPoint, path?: readonly PickPoint[]): number {
  const out: [number, number] = [0, 0];
  let best = projection.project(anchor.x, anchor.y, out) ? Math.hypot(out[0] - click[0], out[1] - click[1]) : Infinity;
  if (path && path.length > 1) {
    let px = 0,
      py = 0,
      previous = false;
    for (const p of path) {
      const ok = projection.project(p.x, p.y, out);
      if (ok && previous) best = Math.min(best, segmentDistance(click[0], click[1], px, py, out[0], out[1]));
      else if (ok) best = Math.min(best, Math.hypot(out[0] - click[0], out[1] - click[1]));
      previous = ok;
      px = out[0];
      py = out[1];
    }
  }
  return best;
}

function segmentDistance(x: number, y: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax,
    dy = by - ay,
    length = dx * dx + dy * dy,
    t = length > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / length)) : 0;
  return Math.hypot(x - (ax + t * dx), y - (ay + t * dy));
}

/** The screen position of a ground point (the click, as the host gives it in metres), or undefined behind the eye. */
export function screenOf(projection: ScreenProjection, point: PickPoint): [number, number] | undefined {
  const out: [number, number] = [0, 0];
  return projection.project(point.x, point.y, out) ? out : undefined;
}
