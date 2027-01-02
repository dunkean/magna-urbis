/** The eye around a building: metres from the middle of its lot, x along the street, y towards it, z up. */
import type { BuildingMesh } from './protocol';

type Bounds = BuildingMesh['bounds'];
const FOV = 0.42;
export interface Orbit {
  /** 0 stands in the street in front of the house; turns towards its right side. */
  yaw: number;
  pitch: number;
}
export const ORBITS = { quarter: { yaw: 0.62, pitch: 0.34 }, front: { yaw: 0, pitch: 0.06 }, open: { yaw: 0.3, pitch: 0.98 } } as const satisfies Record<string, Orbit>;

/** One box for the buildings of a row, around a middle of their own: they are seen from the same distance, on one ground line. */
export function rowBox(all: readonly Bounds[]): Bounds {
  let x = 0,
    y = 0,
    top = 0;
  for (const b of all) {
    x = Math.max(x, (b[3] - b[0]) / 2);
    y = Math.max(y, (b[4] - b[1]) / 2);
    top = Math.max(top, b[5]);
  }
  return [-x, -y, 0, x, y, top];
}
/** What shows of an opened building: its walls up to the cut (interiors/model.ts). */
export const openedBounds = ([x0, y0, x1, y1]: readonly [number, number, number, number]): Bounds => [x0 - 0.6, y0 - 0.6, 0, x1 + 0.6, y1 + 0.6, 2.2];
export interface Eye {
  projection: Float32Array;
  eye: [number, number, number];
  target: [number, number, number];
  near: number;
  far: number;
  /** Heights of the picture that a metre takes, a metre away. */
  focal: number;
}
/** Sees all of `box`, moved to the middle of the building at (`x`, `y`). `zoom`: times the distance that fits. */
export function look(box: Bounds, [x, y]: readonly [number, number], orbit: Orbit, aspect: number, margin = 1.1, zoom = 1): Eye {
  const cp = Math.cos(orbit.pitch),
    sp = Math.sin(orbit.pitch),
    cy = Math.cos(orbit.yaw),
    sy = Math.sin(orbit.yaw);
  // Towards the eye, then right and up on the picture.
  const back = [sy * cp, cy * cp, sp],
    right = [cy, -sy, 0],
    up = [-sy * sp, -cy * sp, cp],
    middle = (box[2] + box[5]) / 2,
    tall = Math.tan(FOV / 2),
    wide = tall * aspect;
  let distance = 0,
    radius = 0;
  for (let i = 0; i < 8; i++) {
    const p = [i & 1 ? box[3] : box[0], i & 2 ? box[4] : box[1], (i & 4 ? box[5] : box[2]) - middle],
      dot = (v: number[]): number => p[0] * v[0] + p[1] * v[1] + p[2] * v[2],
      depth = dot(back);
    distance = Math.max(distance, depth + (Math.abs(dot(right)) * margin) / wide, depth + (Math.abs(dot(up)) * margin) / tall);
    radius = Math.max(radius, Math.hypot(p[0], p[1], p[2]));
  }
  distance *= zoom;
  const near = Math.max(0.2, distance - radius * 2.5),
    far = distance + radius * 6 + 20,
    sx = 1 / wide,
    sv = 1 / tall,
    q = 1 / (near - far),
    a = (far + near) * q,
    b = 2 * far * near * q;
  // Columns for metres from the target: clip = P · V, with z of the eye's frame along `back`.
  const projection = new Float32Array(16);
  for (let c = 0; c < 3; c++) {
    projection[c * 4] = sx * right[c];
    projection[c * 4 + 1] = sv * up[c];
    projection[c * 4 + 2] = a * back[c];
    projection[c * 4 + 3] = -back[c];
  }
  projection[14] = -a * distance + b;
  projection[15] = distance;
  return { projection, eye: [x + back[0] * distance, y + back[1] * distance, middle + back[2] * distance], target: [x, y, middle], near, far, focal: 0.5 / tall };
}
