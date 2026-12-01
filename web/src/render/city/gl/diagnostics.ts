import type { Point, Shape } from '../../../../../rust/bridge/urban';
import { centroid } from '../model/geometry';
import { META, CityGlPacker, fillMesh, orderedStrokes, putPolyline, STROKE_STRIDE, strokeWriter, triangulatePolygons, type CityGlFillSource } from '../../cityGlBuild';
import type { CityLayers, CityScene } from '../model/contract';
import { FillPack, StrokePack, type CellPaint } from './packs';
import { rgba01 } from './styleTables';

const ACCESS: Record<string, string> = { public: '#26815d', collective: '#456fba', private: '#aa6dad', unserved: '#cc383c', reserved: '#81725b', attached: '#91a36d' };
const DIAGNOSTIC_FLAGS = ['fronts', 'axes', 'access', 'reserve', 'allocated', 'quarters', 'centers'] as const;
export type DiagnosticFlags = Pick<CityLayers, (typeof DIAGNOSTIC_FLAGS)[number] | 'parcelOverlay'>;
export function diagnosticKey(layers: DiagnosticFlags, near: boolean, labels: boolean, width: number): string {
  if (!layers.fronts && !layers.axes && !layers.access && !layers.reserve && !layers.allocated && !layers.quarters && !layers.centers) return '';
  const active = DIAGNOSTIC_FLAGS.map(flag => Number(layers[flag] && (flag === 'centers' ? labels : ['fronts', 'axes', 'access'].includes(flag) ? near && layers.parcelOverlay !== false : true))).join('');
  return active.includes('1') ? active + ':' + width : '';
}
interface Line {
  points: readonly Point[];
  width: number;
  color: string;
  closed?: boolean;
  dashed?: boolean;
  pixelSegment?: boolean;
  alpha?: number;
}
interface Area {
  shape: Shape;
  color: string;
  alpha: number;
}
/** Diagnostic geometry has its own layer so it stays visible over roofs and streets. */
export class TownDiagnostics {
  private scene?: CityScene;
  private key = '';
  fills?: FillPack;
  strokes?: StrokePack;
  constructor(private readonly gl: WebGL2RenderingContext) {}

  ready(scene: CityScene, key: string): boolean {
    return !key || (this.scene === scene && this.key === key);
  }
  *prepare(scene: CityScene, origin: Point, key: string): Generator<void, void> {
    if (this.ready(scene, key)) return;
    const [bits, lineWidth] = key.split(':');
    const [fronts, axes, access, reserve, allocated, quarters, centers] = [...bits].map(b => b === '1');
    const width = Number(lineWidth);
    const lines: Line[] = [],
      areas: Area[] = [];
    const polygon = (shape: Shape, stroke: string, px: number, ink?: string, alpha = 1, dashed = false): void => {
      if (shape.outer.length < 3) return;
      if (ink) areas.push({ shape, color: ink, alpha });
      for (const ring of [shape.outer, ...shape.holes]) if (ring.length > 2) lines.push({ points: ring, width: px, color: stroke, closed: true, dashed });
    };
    if (fronts || axes || access)
      for (const [i, p] of scene.parcels.entries()) {
        if (i && i % 512 === 0) yield;
        const raw = p.source;
        if (fronts && raw.front?.length) lines.push({ points: raw.front, width: 2 * width, color: '#a92d34' });
        if (access && raw.access) {
          const color = ACCESS[raw.access.kind];
          if (color) for (const shape of p.ground ?? [p.shape]) polygon(shape, color, 1.5 * width, color, 0.25);
        }
        if (axes && raw.axis && raw.shape.outer.length) {
          const c = centroid([raw.shape]);
          if (c)
            lines.push({
              points: [
                { x: c.x - raw.axis.x * 4, y: c.y - raw.axis.y * 4 },
                { x: c.x + raw.axis.x * 4, y: c.y + raw.axis.y * 4 },
              ],
              width,
              color: '#396781',
            });
        }
      }
    for (const layout of scene.layouts) {
      if (reserve) for (const s of layout.structure?.reserve ?? []) for (const shape of scene.ground?.clip(s) ?? [s]) polygon(shape, '#416784', 1.5 * width, '#6a8eb1', 0.08, true);
      if (allocated) for (const s of layout.structure?.allocated ?? []) for (const shape of scene.ground?.clip(s) ?? [s]) polygon(shape, '#8a632d', 2 * width, '#c0a366', 0.12);
      if (quarters) for (const q of layout.quarters) polygon(q.shape, '#5e5147', 1.5 * width);
      if (centers)
        for (const c of layout.structure?.centers ?? []) {
          const { x, y } = c.point;
          lines.push({
            points: [
              { x: x - 5, y },
              { x: x + 5, y },
            ],
            width: 2,
            color: '#a43526',
            pixelSegment: true,
          });
          lines.push({
            points: [
              { x, y: y - 5 },
              { x, y: y + 5 },
            ],
            width: 2,
            color: '#a43526',
            pixelSegment: true,
          });
        }
      yield;
    }
    this.dispose();
    if (areas.length) {
      const packer = new CityGlPacker(origin);
      const fill = new Uint8Array(areas.length * 4),
        line = new Uint8Array(fill.length);
      for (const [i, area] of areas.entries()) {
        packer.add(area.shape, i);
        fill.set(
          rgba01(area.color, area.alpha).map(v => Math.round(v * 255)),
          i * 4,
        );
      }
      const polygons = packer.done();
      const bounds = [scene.extent.minX, scene.extent.minY, scene.extent.maxX, scene.extent.maxY] as [number, number, number, number];
      const range: [number, number] = [0, areas.length];
      const source: CityGlFillSource = { origin, featureCount: areas.length, polygons, layers: { sites: { features: range, polygons: range, chunks: [{ box: bounds, polygons: range }] } } };
      this.fills = new FillPack(this.gl, fillMesh(source, triangulatePolygons(polygons)));
      this.fills.colors(key, [{ first: 0, cell: 0, colors: { fill, line } } satisfies CellPaint]);
    }
    if (lines.length) {
      const colors: number[] = [];
      const features = new Map<string, number>();
      const buffers = lines.map(l => {
        const id = l.color + ':' + (l.alpha ?? 1);
        let feature = features.get(id);
        if (feature === undefined) {
          feature = features.size;
          features.set(id, feature);
          colors.push(...rgba01(l.color, l.alpha ?? 1).map(v => Math.round(v * 255)));
        }
        const points = l.closed ? [...l.points, l.points[0]] : l.points;
        const w = strokeWriter(points.length - 1);
        putPolyline(w, points, origin, 0, l.width, feature, l.dashed ? META.dashed : l.pixelSegment ? META.pixelSegment : 0, !l.closed);
        return w.buffer.slice(0, w.n * STROKE_STRIDE * 4);
      });
      this.strokes = new StrokePack(this.gl, orderedStrokes(buffers));
      const table = Uint8Array.from(colors);
      this.strokes.colors(table, table);
    }
    this.scene = scene;
    this.key = key;
  }
  get bytes(): number {
    return (this.fills?.bytes ?? 0) + (this.strokes?.bytes ?? 0);
  }
  dispose(): void {
    this.fills?.dispose();
    this.strokes?.dispose();
    this.fills = this.strokes = this.scene = undefined;
    this.key = '';
  }
}
