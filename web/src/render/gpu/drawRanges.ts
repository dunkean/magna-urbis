import type { Slice } from './resources';
import { overlaps, union, type Box } from './transforms';

/** Contiguous primitives in one arena page. Children keep their upload order for blending. */
export interface DrawRange {
  box: Box;
  slice: Slice;
  offset: number;
  floats: number;
  children?: [DrawRange, DrawRange];
}
const adjacent = (a: DrawRange, b: DrawRange): boolean => a.slice.page === b.slice.page && a.offset + a.floats * 4 === b.offset;
const parentRange = (a: DrawRange, b: DrawRange): DrawRange => ({ box: union(a.box, b.box), slice: a.slice, offset: a.offset, floats: a.floats + b.floats, children: [a, b] });

export function addRanges(out: DrawRange[], slice: Slice | null, box: Box): void {
  if (!slice) return;
  if (!slice.ranges) out.push({ box, slice, offset: slice.offset, floats: slice.floats });
  else for (const range of slice.ranges) out.push({ box: range.box, slice, offset: slice.offset + range.first * 4, floats: range.floats });
}

export function rangeTrees(ranges: DrawRange[]): DrawRange[] {
  const tree = (from: number, to: number): DrawRange => {
    if (to - from === 1) return ranges[from];
    const mid = (from + to) >>> 1,
      a = tree(from, mid),
      b = tree(mid, to);
    return parentRange(a, b);
  };
  const roots: DrawRange[] = [];
  let from = 0;
  for (let i = 1; i <= ranges.length; i++) {
    const a = ranges[i - 1],
      b = ranges[i];
    if (b && adjacent(a, b)) continue;
    roots.push(tree(from, i));
    from = i;
  }
  return roots;
}

/** Consecutive Canvas strokes may paint together only while their expanded bounds are disjoint.
 * The minimum gap lets a reprojected frame pick the largest safe batch without visiting each path. */
export interface StrokeRun {
  box: Box;
  gap: number;
  ranges: DrawRange[][];
  children?: [StrokeRun, StrokeRun];
}
export function strokeRunTree(leaves: StrokeRun[], from = 0, to = leaves.length): StrokeRun | undefined {
  if (from === to) return;
  if (to - from === 1) return leaves[from];
  const mid = (from + to) >>> 1,
    a = strokeRunTree(leaves, from, mid)!,
    b = strokeRunTree(leaves, mid, to)!;
  const gap = Math.min(a.gap, b.gap, Math.max(a.box[0] - b.box[2], b.box[0] - a.box[2], a.box[1] - b.box[3], b.box[1] - a.box[3]));
  const ranges = a.ranges.map((left, k) => {
    const right = b.ranges[k],
      last = left[left.length - 1],
      first = right[0];
    if (!last) return right;
    if (!first) return left;
    return adjacent(last, first) ? [...left.slice(0, -1), parentRange(last, first), ...right.slice(1)] : [...left, ...right];
  });
  return { box: union(a.box, b.box), gap, ranges, children: [a, b] };
}
export function visibleStrokeRuns(node: StrokeRun, view: Box, diameter: number, draw: (ranges: DrawRange[][]) => void): void {
  if (!overlaps(view, node.box)) return;
  if (!node.children || node.gap > diameter) draw(node.ranges);
  else {
    visibleStrokeRuns(node.children[0], view, diameter, draw);
    visibleStrokeRuns(node.children[1], view, diameter, draw);
  }
}

/** A network's overall bounds can contain empty land between its stored runs. Caps and joins have their own bounds. */
export function rangesOverlap(groups: DrawRange[][], view: Box): boolean {
  const hit = (r: DrawRange): boolean => overlaps(view, r.box) && (!r.children || hit(r.children[0]) || hit(r.children[1]));
  for (const roots of groups) for (const root of roots) if (hit(root)) return true;
  return false;
}

/** A fully visible page is one draw. At the viewport edge only the intersected parts need visiting. */
export function visibleRanges(roots: readonly DrawRange[], view: Box, emit: (slice: Slice, offset: number, floats: number) => void): void {
  let first: DrawRange | undefined,
    floats = 0;
  const visit = (r: DrawRange): void => {
    if (!overlaps(view, r.box)) return;
    if (r.children && !(view[0] <= r.box[0] && view[1] <= r.box[1] && view[2] >= r.box[2] && view[3] >= r.box[3])) {
      visit(r.children[0]);
      visit(r.children[1]);
      return;
    }
    if (first && (first.slice.page !== r.slice.page || first.offset + floats * 4 !== r.offset)) {
      emit(first.slice, first.offset, floats);
      first = undefined;
      floats = 0;
    }
    first ??= r;
    floats += r.floats;
  };
  for (const root of roots) visit(root);
  if (first) emit(first.slice, first.offset, floats);
}
