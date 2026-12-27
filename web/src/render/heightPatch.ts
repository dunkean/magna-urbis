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

/** Where two byte grids of `n` texels a side differ (no cell at all when they are the same): from the noted edits, else
 * read once, in a few milliseconds, and noted. */
export function bytePatch(from: Uint8Array, to: Uint8Array, n: number): GridRect | undefined {
  if (from.length !== to.length) return undefined;
  const known = patchBetween(from, to);
  if (known) return known;
  const words = from.length === 4 * n * n && !(from.byteOffset % 4) && !(to.byteOffset % 4),
    rect = words ? differingRect(new Uint32Array(from.buffer, from.byteOffset, n * n), new Uint32Array(to.buffer, to.byteOffset, n * n), n) : differingRect(from, to, from.length / n);
  if (!words) {
    const channels = from.length / (n * n);
    rect.x0 = Math.floor(rect.x0 / channels);
    rect.x1 = Math.floor(rect.x1 / channels);
  }
  if (!edits.has(to)) notePatch(from, to, rect);
  return rect;
}
function differingRect<T extends Uint8Array | Uint32Array>(a: T, b: T, stride: number): GridRect {
  let first = 0,
    last = a.length - 1;
  while (first <= last && a[first] === b[first]) first++;
  if (first > last) return { x0: 0, y0: 0, x1: -1, y1: -1 };
  while (a[last] === b[last]) last--;
  const y0 = Math.floor(first / stride),
    y1 = Math.floor(last / stride);
  let x0 = stride - 1,
    x1 = 0;
  for (let y = y0; y <= y1; y++) {
    const row = y * stride;
    for (let x = 0; x < x0; x++) if (a[row + x] !== b[row + x]) x0 = x;
    for (let x = stride - 1; x > x1; x--) if (a[row + x] !== b[row + x]) x1 = x;
  }
  return { x0, y0, x1: Math.max(x0, x1), y1 };
}
