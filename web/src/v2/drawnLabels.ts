import type { LiveTextPlacement } from '../render/live/contract';

let drawn: Set<string> | undefined;
let placement: Pick<LiveTextPlacement, 'placed' | 'view' | 'w' | 'h'> | undefined;
const listeners = new Set<() => void>();

export function reportDrawnLabels(ids: Iterable<string | undefined>, placed?: typeof placement): void {
  placement = placed;
  const next = new Set<string>();
  for (const id of ids) if (id) next.add(id);
  if (drawn && drawn.size === next.size && [...next].every(id => drawn!.has(id))) return;
  drawn = next;
  listeners.forEach(listener => listener());
}
/** Where the straight names are written, in CSS pixels from their anchor: a name stands beside its place, not on it. */
export function writtenBoxes(): Map<string, { x0: number; y0: number; x1: number; y1: number }> {
  const boxes = new Map<string, { x0: number; y0: number; x1: number; y1: number }>();
  if (!placement) return boxes;
  const { placed, view, w, h } = placement;
  for (const { label, glyphs, path } of placed) {
    if (path || !glyphs.length) continue;
    const x = w / 2 + (label.x - view.cx) * view.scale,
      y = h / 2 + (label.y - view.cy) * view.scale,
      box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    for (const glyph of glyphs) {
      box.x0 = Math.min(box.x0, glyph.x - glyph.w / 2 - x);
      box.x1 = Math.max(box.x1, glyph.x + glyph.w / 2 - x);
      box.y0 = Math.min(box.y0, glyph.y - glyph.size / 2 - y);
      box.y1 = Math.max(box.y1, glyph.y + glyph.size / 2 - y);
    }
    boxes.set(label.id, box);
  }
  return boxes;
}
/** Undefined until a renderer has reported a frame. */
export function drawnLabelIds(): ReadonlySet<string> | undefined {
  return drawn;
}

/** Diagnostics (scripts/v2_live_names_check.mjs, console): the ids drawn by the last presented frame and the name
 * updates applied without a whole display (MapRenderer.updateNames). */
const namesDebug = { drawn: (): string[] => [...(drawn ?? [])], updates: 0 };
if (typeof document !== 'undefined') (globalThis as unknown as Record<string, unknown>).__muNames = namesDebug;
export function noteNamesOnlyUpdate(): void {
  namesDebug.updates++;
}

export function onDrawnLabelsChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
