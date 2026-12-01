import type { Point } from '../../../../../rust/bridge/urban';
import { orderedStrokes, putPolyline, STROKE_STRIDE, strokeWriter, type CityGlStrokes } from '../../cityGlBuild';
import { millMarkGeometry } from '../model/millMarks';
import { MILL_MARKS } from '../buildingLook';
import { buildingTowns, type BuildingSet } from './buildingSet';
import { rgba01 } from './styleTables';

/** The marks share one instance buffer. The shadows are first so they can be laid below the roofs. */
export interface BuildingMarkStrokes {
  strokes: CityGlStrokes;
  shadows: number;
  ridges: number;
}
export function* buildingMarkSteps(set: BuildingSet | undefined, origin: Point): Generator<void, BuildingMarkStrokes | undefined> {
  const shadows: ArrayBuffer[] = [],
    marks: ArrayBuffer[] = [],
    ridges: ArrayBuffer[] = [];
  let i = 0;
  if (!set) return;
  for (const town of buildingTowns(set))
    for (const item of town.set.items) {
      if (++i % 512 === 0) yield;
      if (item.roofRidges?.length) {
        const roof = strokeWriter(item.roofRidges.length);
        for (const { a, b, kind } of item.roofRidges) putPolyline(roof, [a, b], origin, 0, 0.8, kind === 'valley' ? 5 : 4, 0, true);
        if (roof.n) ridges.push(roof.buffer.slice(0, roof.n * STROKE_STRIDE * 4));
      }
      if (!item.marks?.length) continue;
      const m = millMarkGeometry(item);
      const shadow = strokeWriter(m.shadow.length),
        detail = strokeWriter(m.wheels.length + m.sails.length + m.paddles.length);
      for (const line of m.shadow) putPolyline(shadow, line, origin, m.cloth * MILL_MARKS.shadow.clothShare, MILL_MARKS.shadow.minPx, 0, 0, true);
      for (const { axis, width } of m.wheels) putPolyline(detail, axis, origin, width, 0, 1, 0, true);
      for (const line of m.sails) putPolyline(detail, line, origin, MILL_MARKS.sails.minWidth, MILL_MARKS.sails.widthPx, 2, 0, true);
      for (const line of m.paddles) putPolyline(detail, line, origin, MILL_MARKS.paddles.minWidth, MILL_MARKS.paddles.widthPx, 3, 1, true);
      if (shadow.n) shadows.push(shadow.buffer.slice(0, shadow.n * STROKE_STRIDE * 4));
      if (detail.n) marks.push(detail.buffer.slice(0, detail.n * STROKE_STRIDE * 4));
    }
  if (!marks.length && !ridges.length) return;
  const count = (parts: ArrayBuffer[]): number => parts.reduce((n, p) => n + p.byteLength / (STROKE_STRIDE * 4), 0);
  return { strokes: orderedStrokes([...shadows, ...marks, ...ridges]), shadows: count(shadows), ridges: count(ridges) };
}
export const buildingMarkColors = Uint8Array.from([...rgba01('#000000', 0.4), ...rgba01(MILL_MARKS.wheel.fill), ...rgba01(MILL_MARKS.sails.ink, 0.92), ...rgba01(MILL_MARKS.paddles.ink, 0.7), ...rgba01('#393a31'), ...rgba01('#736e53')], x => Math.round(x * 255));
