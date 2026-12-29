import { area, combine } from './geometry';
import { part } from './document';
import type { Part, Shape, Operation } from './types';

export type Drawing = Operation | 'add' | 'overlay';

export function freeSurface(shape: Shape, neighbours: Part[]): Shape[] {
  const overlap = neighbours.length && combine([shape], neighbours, 'intersection').length;
  return overlap ? combine([shape], neighbours, 'difference') : [shape];
}

/** Drawing on several wings edits all the touched surfaces in one gesture. */
export function drawSurface(parts: Part[], shape: Shape, op: Drawing, selected?: string, moving?: Part) {
  if (op === 'add') {
    const neighbours = parts.filter(p => p.id !== moving?.id);
    const free = freeSurface(shape, neighbours);
    if (!free.length) return;
    free.sort((a, b) => area(b) - area(a));
    const added = free.map((piece, i) => (moving && i === 0 ? { ...moving, ...piece } : part(piece, moving)));
    const movedAt = parts.findIndex(p => p.id === moving?.id);
    neighbours.splice(movedAt < 0 ? neighbours.length : movedAt, 0, ...added);
    return { parts: neighbours, selected: added[0].id };
  }
  const touched = parts.filter(p => combine([p], [shape], 'intersection').some(a => area(a) > 0.001));
  const source = touched.find(p => p.id === selected) ?? touched[0];
  if (op === 'overlay') {
    const rest = parts.flatMap(p => (!touched.includes(p) ? [p] : combine([p], [shape], 'difference').map((s, i) => (i ? part(s, p) : { ...p, ...s }))));
    const added = part(shape);
    return { parts: [...rest, added], selected: added.id };
  }
  if (!parts.length) {
    const added = part(shape);
    return { parts: [...parts, added], selected: added.id };
  }
  const targets = op === 'union' && !touched.length ? parts.filter(p => !selected || p.id === selected) : touched;
  if (!targets.length) return;
  const others = parts.filter(p => !targets.includes(p));
  const results =
    op === 'difference' || op === 'intersection'
      ? targets.flatMap(p =>
          combine([p], [shape], op)
            .sort((a, b) => area(b) - area(a))
            .map((s, i) => (i ? part(s, p) : { ...p, ...s })),
        )
      : combine(targets, [shape], 'union')
          .sort((a, b) => area(b) - area(a))
          .map((s, i) => (i || !source ? part(s, source) : { ...source, ...s }));
  if (!results.length && !others.length) return;
  return { parts: [...others, ...results], selected: results[0]?.id ?? others[0]?.id };
}
