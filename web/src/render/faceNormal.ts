import type { Point, Vertex3 } from '../../../rust/bridge/housesContract';

type Normal = [number, number, number];
type Facing = 'up' | 'winding' | 'silk' | Point;

/** Newell normal of a ring. A point orients the normal away from that centre. */
export function newellNormal(points: readonly Readonly<Vertex3>[], facing: Facing = 'up', minimum = 1e-9): Normal | undefined {
  const centre = typeof facing === 'object' ? facing : undefined;
  let nx = 0,
    ny = 0,
    nz = 0,
    mx = 0,
    my = 0;
  const first = points[0];
  let a = first;
  for (let i = 1; i <= points.length; i++) {
    const b = i === points.length ? first : points[i];
    nx += (a.y - b.y) * (a.z + b.z);
    ny += (a.z - b.z) * (a.x + b.x);
    nz += (a.x - b.x) * (a.y + b.y);
    if (centre) {
      mx += a.x;
      my += a.y;
    }
    a = b;
  }
  let length = Math.hypot(nx, ny, nz);
  if (facing === 'silk') {
    // A collapsed silk frame uses the zero vector, so its ribbons have no plane offset.
    length ||= 1;
    if (length <= 1e-6) return [0, 0, 1];
  }
  if (length < minimum) return undefined;
  let sign = 1;
  if (facing === 'up') sign = nz < 0 ? -1 : 1;
  else if (centre) sign = nx * (mx / points.length - centre.x) + ny * (my / points.length - centre.y) < 0 ? -1 : 1;
  return [(sign * nx) / length, (sign * ny) / length, (sign * nz) / length];
}
