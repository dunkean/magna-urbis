import type { LineCap, LineJoin, PathGeometry } from './contract';
import { CONTOUR_STRIDE, DISC_STRIDE, JOIN_STRIDE, SEGMENT_STRIDE, fillMesh, strokeSegments, type SolidRule } from './tessellate';
import type { Box } from './transforms';

export const GEOMETRY_BATCH_BYTES = 4 * 1024 * 1024;
export interface StrokeRange {
  box: Box;
  first: number;
  floats: number;
}
interface Mesh {
  data: Float32Array;
  ranges?: StrokeRange[];
  /** Fills: plain triangles drawn without the stencil (tessellate.ts fillMesh). */
  solid?: SolidRule;
  compact?: boolean;
}
export interface MeshBlock {
  data: Float32Array;
  parts: { index: number; first: number; floats: number; ranges?: StrokeRange[]; solid?: SolidRule; compact?: boolean }[];
}
export interface MeshBatch {
  /** `rules`: the fill rules asked for (tessellate.ts EVENODD | NONZERO bits). */
  fans: { geometry: PathGeometry; rules: number }[];
  /** Fills as solid triangles where exact (default), else stencil fans only. */
  solid: boolean;
  strokes: { geometry: PathGeometry; cap: LineCap; join: LineJoin; contourLine?: true }[];
}
export type PackedMeshes = [MeshBlock[], MeshBlock[], MeshBlock[], MeshBlock[]];

/** Bin long paths without splitting their joins, caps or dash phase. The ranges share a single allocation. */
function spatialMesh(data: Float32Array, stride: number, kind: 0 | 1 | 2 | 3): Mesh {
  if (data.length < 768 * stride) return { data };
  type Bin = { box: [number, number, number, number]; offsets: number[] };
  const bins = new Map<string, Bin>(),
    cell = 512;
  for (let at = 0; at < data.length; at += stride) {
    const ax = data[at],
      ay = data[at + 1],
      bx = kind === 1 ? ax : data[at + 2],
      by = kind === 1 ? ay : data[at + 3],
      x = kind === 0 ? (ax + bx) / 2 : bx,
      y = kind === 0 ? (ay + by) / 2 : by,
      cx = kind === 3 ? data[at + 4] : x,
      cy = kind === 3 ? data[at + 5] : y,
      key = `${Math.floor((kind === 3 ? (ax + bx + cx) / 3 : x) / cell)},${Math.floor((kind === 3 ? (ay + by + cy) / 3 : y) / cell)}`;
    // The inflated join vertex bounds the join. The other points only give its directions.
    const x0 = kind === 3 ? Math.min(ax, bx, cx) : kind === 0 ? Math.min(ax, bx) : x,
      y0 = kind === 3 ? Math.min(ay, by, cy) : kind === 0 ? Math.min(ay, by) : y,
      x1 = kind === 3 ? Math.max(ax, bx, cx) : kind === 0 ? Math.max(ax, bx) : x,
      y1 = kind === 3 ? Math.max(ay, by, cy) : kind === 0 ? Math.max(ay, by) : y;
    let bin = bins.get(key);
    if (!bin) bins.set(key, (bin = { box: [x0, y0, x1, y1], offsets: [] }));
    bin.box[0] = Math.min(bin.box[0], x0);
    bin.box[1] = Math.min(bin.box[1], y0);
    bin.box[2] = Math.max(bin.box[2], x1);
    bin.box[3] = Math.max(bin.box[3], y1);
    bin.offsets.push(at);
  }
  if (bins.size <= 1) return { data };
  const packed = new Float32Array(data.length),
    ranges: StrokeRange[] = [];
  let first = 0;
  for (const { box, offsets } of bins.values()) {
    ranges.push({ box, first, floats: offsets.length * stride });
    for (const offset of offsets) for (let i = 0; i < stride; i++) packed[first++] = data[offset + i];
  }
  return { data: packed, ranges };
}

function pack(meshes: Mesh[]): MeshBlock[] {
  const blocks: MeshBlock[] = [];
  let parts: MeshBlock['parts'] = [],
    floats = 0;
  const flush = (): void => {
    if (!floats) return;
    const data = parts.length === 1 ? meshes[parts[0].index].data : new Float32Array(floats);
    if (parts.length > 1) for (const part of parts) data.set(meshes[part.index].data, part.first);
    blocks.push({ data, parts });
    parts = [];
    floats = 0;
  };
  meshes.forEach(({ data, ranges, solid, compact }, index) => {
    if (!data.length) return;
    if ((floats + data.length) * 4 > GEOMETRY_BATCH_BYTES) flush();
    parts.push({ index, ranges, solid, compact, first: floats, floats: data.length });
    floats += data.length;
  });
  flush();
  return blocks;
}

/** Pack each attribute layout independently so paths in draw order can share an instanced draw. */
export function packMeshes(batch: MeshBatch): PackedMeshes {
  const strokes = batch.strokes.map(({ geometry, cap, join, contourLine }) => strokeSegments(geometry, { width: 1, cap, join, miterLimit: 1, contourLine }, false));
  return [
    pack(
      batch.fans.map(({ geometry, rules }) => {
        const mesh = fillMesh(geometry, batch.solid, rules);
        return { ...mesh, ...spatialMesh(mesh.data, 6, 3) };
      }),
    ),
    pack(strokes.map((mesh, i) => spatialMesh(mesh.segments, batch.strokes[i].contourLine ? CONTOUR_STRIDE : SEGMENT_STRIDE, 0))),
    pack(strokes.map(mesh => spatialMesh(mesh.discs, DISC_STRIDE, 1))),
    pack(strokes.map(mesh => spatialMesh(mesh.joins, JOIN_STRIDE, 2))),
  ];
}

/** `diagnostics`: tally the fills (tessellate.ts fillDiagnostics), under the test hook only. */
export type MeshRequest = { id: number; batch: MeshBatch; diagnostics?: boolean };
export type MeshResponse = { id: number; meshes: PackedMeshes; error?: never; diagnostics?: Record<string, number> } | { id: number; error: string; meshes?: never; diagnostics?: never };
