/**
 * Local edits of a height grid. The display keys its products by the identity of the grid, so an edited relief is a new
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
