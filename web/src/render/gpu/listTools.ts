import type { DisplayList, DrawOp } from './contract';

/** Index of the first op after the mark `name`, or -1 when the list has no such mark. */
export function markIndex(list: DisplayList, name: string): number {
  if (list.marks) for (const m of list.marks) if (m.name === name) return m.at;
  return -1;
}

/** The ops before `at` and the ops from `at` on, as two lists of the same canvas. The ops are shared, not copied. */
export function splitList(list: DisplayList, at: number): [DisplayList, DisplayList] {
  const n = Math.max(0, Math.min(list.ops.length, Math.floor(at)));
  const part = (ops: readonly DrawOp[]): DisplayList => ({ width: list.width, height: list.height, ops, stats: { ...list.stats, ops: ops.length }, ...(list.unsupported !== undefined ? { unsupported: list.unsupported } : {}) });
  return [part(list.ops.slice(0, n)), part(list.ops.slice(n))];
}
