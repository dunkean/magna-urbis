/**
 * Local edits of a height grid (and of the byte grids of the ground: bytePatch). The display keys its products by the identity of the grid, so an edited relief is a new
 * grid; noting where it differs from the one it was made from lets the height textures and the ground tiles redo that
 * rectangle only, for the next edit, an undo, or several edits skipped at once.
 */
export interface GridRect {
  /** Inclusive cells. */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
/** Edits form a tree: a stroke after an undo starts a new branch. A node keeps no grid alive. */
interface Edit {
  parent?: Edit;
  rect?: GridRect;
  depth: number;
}
const edits = new WeakMap<object, Edit>();
/** Longest way followed between two grids; beyond it they count as unrelated. */
const MAX_STEPS = 512;

export const unionRect = (a: GridRect | undefined, b: GridRect): GridRect => (a ? { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) } : b);

/** `to` is `from` with other heights inside `rect` only. */
export const noteHeightPatch = (from: Float32Array, to: Float32Array, rect: GridRect): void => notePatch(from, to, rect);
/** Where two grids can differ, when both come from the same one by noted local edits. */
export const heightPatch = (from: Float32Array | undefined, to: Float32Array | undefined): GridRect | undefined => (from && to && from.length === to.length ? patchBetween(from, to) : undefined);

/** The same record for any product keyed by identity: the land use, its rasters (rect in metres). */
export function notePatch(from: object, to: object, rect: GridRect): void {
  let parent = edits.get(from);
  if (!parent) edits.set(from, (parent = { depth: 0 }));
  edits.set(to, { parent, rect, depth: parent.depth + 1 });
}
export function patchBetween(from: object | undefined, to: object | undefined): GridRect | undefined {
  if (!from || !to || from === to) return undefined;
  let a = edits.get(from),
    b = edits.get(to),
    rect: GridRect | undefined;
  for (let step = 0; a && b && a !== b && step < MAX_STEPS; step++) {
    if (a.depth >= b.depth) {
      if (a.rect) rect = unionRect(rect, a.rect);
      a = a.parent;
    } else {
      if (b.rect) rect = unionRect(rect, b.rect);
      b = b.parent;
    }
  }
  return a && a === b ? rect : undefined;
}

/** Where two byte grids of `n` texels a side differ (no cell at all when they are the same): read once, inside the noted
 * edits when there are some, else everywhere (some 20 ms on a town's ground), and noted. */
export function bytePatch(from: Uint8Array, to: Uint8Array, n: number): GridRect | undefined {
  if (from.length !== to.length) return undefined;
  const known = patchBetween(from, to),
    words = from.length === 4 * n * n && !(from.byteOffset % 4) && !(to.byteOffset % 4),
    channels = words ? 1 : from.length / (n * n),
    within = known && { x0: known.x0 * channels, y0: known.y0, x1: (known.x1 + 1) * channels - 1, y1: known.y1 },
    rect = words ? differingRect(new Uint32Array(from.buffer, from.byteOffset, n * n), new Uint32Array(to.buffer, to.byteOffset, n * n), n, within) : differingRect(from, to, from.length / n, within);
  if (!words) {
    rect.x0 = Math.floor(rect.x0 / channels);
    rect.x1 = Math.floor(rect.x1 / channels);
  }
  if (!edits.has(to)) notePatch(from, to, rect);
  return rect;
}
function differingRect<T extends Uint8Array | Uint32Array>(a: T, b: T, stride: number, within: GridRect = { x0: 0, y0: 0, x1: stride - 1, y1: a.length / stride - 1 }): GridRect {
  let x0 = within.x1 + 1,
    x1 = within.x0 - 1,
    y0 = -1,
    y1 = -1;
  for (let y = within.y0; y <= within.y1; y++) {
    const row = y * stride;
    let left = within.x0,
      right = within.x1;
    while (left <= right && a[row + left] === b[row + left]) left++;
    if (left > right) continue;
    while (a[row + right] === b[row + right]) right--;
    if (y0 < 0) y0 = y;
    y1 = y;
    x0 = Math.min(x0, left);
    x1 = Math.max(x1, right);
  }
  return y0 < 0 ? { x0: 0, y0: 0, x1: -1, y1: -1 } : { x0, y0, x1, y1 };
}
