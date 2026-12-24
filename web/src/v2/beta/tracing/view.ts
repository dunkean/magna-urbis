/** Where the sheet is on screen: one CSS matrix per camera, from above or over a tilted map. */
import type { View } from '../../../render/view';
import { createCameraPose, isFreeEye, isTilted, poseCamera } from '../../../render/world/camera';
import { onMap, type Placement, type TracingSheet } from './model';

type Sized = Placement & Pick<TracingSheet, 'width' | 'height'>;
const pose = createCameraPose();
const numbers = (values: readonly number[]): string => values.map(value => value.toPrecision(12)).join(',');

/** The transform of an element as large as the picture, its origin at its top left corner; nothing where a sheet lying
 * on the ground would be of no use (walking, flying). */
export function sheetTransform(sheet: Sized, view: View, width: number, height: number): string | undefined {
  if (isFreeEye(view)) return undefined;
  const zero = onMap(sheet, { x: 0, y: 0 }),
    cos = Math.cos(sheet.turn) * sheet.metresPerPixel,
    sin = Math.sin(sheet.turn) * sheet.metresPerPixel;
  if (!isTilted(view)) {
    const s = view.scale;
    return `matrix(${numbers([cos * s, sin * s, -sin * s, cos * s, (zero.x - view.cx) * s + width / 2, (zero.y - view.cy) * s + height / 2])})`;
  }
  // The level plane through the ground the camera looks at.
  const { eye, right, up, forward, focal } = poseCamera(pose, view, height);
  const column = (dx: number, dy: number, dz: number): [number, number, number] => {
    const along = (axis: Float64Array): number => axis[0] * dx + axis[1] * dy + axis[2] * dz,
      depth = along(forward);
    return [(width / 2) * depth + focal * along(right), (height / 2) * depth - focal * along(up), depth];
  };
  const u = column(cos, sin, 0),
    v = column(-sin, cos, 0),
    o = column(zero.x - eye[0], zero.y - eye[1], pose.plane - eye[2]),
    // Any factor gives the same picture: this one keeps the numbers small.
    unit = 1 / pose.distance;
  return `matrix3d(${numbers([u[0] * unit, u[1] * unit, 0, u[2] * unit, v[0] * unit, v[1] * unit, 0, v[2] * unit, 0, 0, 1, 0, o[0] * unit, o[1] * unit, 0, o[2] * unit])})`;
}
