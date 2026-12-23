/** City GPU renderer — lot enclosures (fences, hedges and walls on parcel limits) as stroke instances, for the live
 * compositor's town layer. Same runs and gates as drawLotEnclosures (cityLotEnclosures.ts, yardStyle.ts yardRuns):
 * one feature per look (material, culture, fence style), widths in metres with the look's minimum pixel width, runs
 * butt-ended unless closed; gate jambs as short ticks across the gap (rank 0: cart gates, 1: doors). Colours come from
 * yardStyle per palette (`yardColors`), so a palette change rewrites a few texels, never the instances. */
import type { Point } from '../../../rust/bridge/urban';
import type { CityPalette } from './city/model/contract';
import type { YardBoundary } from './cityLotEnclosures';
import { traceYardRuns, yardStyle, type YardGate, type YardRun } from './yardStyle';
import { META, orderedStrokes, putPolyline, STROKE_STRIDE, strokeWriter, type CityGlStrokes } from './cityGlBuild';

export interface CityGlYards {
  runs: CityGlStrokes;
  jambs: CityGlStrokes;
  looks: YardBoundary[];
}
const MATERIALS: YardBoundary['material'][] = ['hedge', 'fence', 'wall'];
/** Half length of a jamb tick and the gap from which a gate is a cart gate (m), as drawLotEnclosures. */
const JAMB = 0.6,
  CART = 2.4;

/** The strokes of one town: its runs by material, in the order they are painted, and its gate jambs. */
interface TownYards {
  source: readonly YardBoundary[];
  runs: ArrayBuffer[];
  jambs: ArrayBuffer;
}
const NONE = new ArrayBuffer(0);
/** One buffer per town and material: an edited town writes its own again, the others keep theirs on the GPU. */
export class YardStrokeBuilder {
  private towns: (TownYards | undefined)[] = [];
  readonly looks: YardBoundary[] = [];
  private lookIndex = new Map<string, number>();
  constructor(private origin: Point) {}
  private look(e: YardBoundary): number {
    const key = `${e.material}/${e.culture ?? ''}/${e.fenceStyle ?? ''}`;
    let look = this.lookIndex.get(key);
    if (look === undefined) {
      this.lookIndex.set(key, (look = this.looks.length));
      this.looks.push(e);
    }
    return look;
  }
  private runs(runs: readonly YardRun[]): ArrayBuffer {
    if (!runs.length) return NONE;
    const w = strokeWriter(runs.reduce((n, r) => n + r.path.length, 0));
    for (const { path, closed, source: e } of runs) {
      const look = this.look(e),
        style = yardStyle(e.material, e.culture, 'terrain', e.fenceStyle);
      putPolyline(w, closed ? [...path, path[0]] : path, this.origin, style.width, style.minPx, look, e.material === 'fence' ? META.dashed : 0, !closed);
    }
    return w.buffer.slice(0, w.n * STROKE_STRIDE * 4);
  }
  private jambs(gates: readonly YardGate[]): ArrayBuffer {
    if (!gates.length) return NONE;
    const w = strokeWriter(gates.length * 2);
    for (const { a, b, source: e } of gates) {
      const look = this.look(e),
        len = Math.hypot(b.x - a.x, b.y - a.y);
      if (!(len > 0)) continue;
      const style = yardStyle(e.material, e.culture, 'terrain', e.fenceStyle),
        nx = (-(b.y - a.y) / len) * JAMB,
        ny = ((b.x - a.x) / len) * JAMB;
      for (const p of [a, b])
        putPolyline(
          w,
          [
            { x: p.x - nx, y: p.y - ny },
            { x: p.x + nx, y: p.y + ny },
          ],
          this.origin,
          style.width * 0.7,
          1.3,
          look,
          len >= CART ? 0 : 1,
          true,
        );
    }
    return w.buffer.slice(0, w.n * STROKE_STRIDE * 4);
  }
  build(lists: readonly (readonly YardBoundary[] | undefined)[]): CityGlYards | undefined {
    const traced = lists.map((list, i) => (list?.length && this.towns[i]?.source !== list ? traceYardRuns(list) : undefined)),
      towns = lists.map((list, i): TownYards | undefined => (!list?.length ? undefined : traced[i] ? { source: list, runs: [], jambs: NONE } : this.towns[i]));
    // Material by material over the towns, then the gates: the order they are painted in, which numbers the looks.
    MATERIALS.forEach((material, m) =>
      traced.forEach((t, i) => {
        if (t) towns[i]!.runs[m] = this.runs(t.runs.filter(r => r.source.material === material));
      }),
    );
    traced.forEach((t, i) => {
      if (t) towns[i]!.jambs = this.jambs(t.gates);
    });
    this.towns = towns;
    const runs = MATERIALS.flatMap((_, m) => towns.flatMap(t => (t?.runs[m].byteLength ? [t.runs[m]] : []))),
      jambs = towns.flatMap(t => (t?.jambs.byteLength ? [t.jambs] : []));
    if (!runs.length && !jambs.length) return;
    return { runs: orderedStrokes(runs), jambs: orderedStrokes(jambs), looks: this.looks };
  }
}
/** Colour tables of the looks for a palette: the stroke (colour, opacity) and the jambs (opaque). */
export function yardColors(looks: readonly YardBoundary[], palette: CityPalette): { line: Uint8Array; jamb: Uint8Array } {
  const n = Math.max(1, looks.length),
    line = new Uint8Array(n * 4),
    jamb = new Uint8Array(n * 4);
  const put = (out: Uint8Array, i: number, hex: string, alpha: number): void => {
    const v = parseInt(hex.slice(1, 7), 16) || 0;
    out[i * 4] = (v >> 16) & 255;
    out[i * 4 + 1] = (v >> 8) & 255;
    out[i * 4 + 2] = v & 255;
    out[i * 4 + 3] = Math.round(Math.max(0, Math.min(1, alpha)) * 255);
  };
  looks.forEach((e, i) => {
    const s = yardStyle(e.material, e.culture, palette, e.fenceStyle);
    put(line, i, s.color, s.alpha);
    put(jamb, i, s.jamb, 1);
  });
  return { line, jamb };
}
