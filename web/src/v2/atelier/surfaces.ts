import { area, combine } from './geometry';
import { part } from './document';
import type { Part, Shape, Operation } from './types';

export type Drawing = Operation | 'add' | 'overlay';

/** Drawing on several wings edits all the touched surfaces in one gesture. */
export function drawSurface(parts: Part[], shape: Shape, op: Drawing, selected?: string, moving?: Part) {
  const touched = parts.filter(p => combine([p], [shape], 'intersection').some(a => area(a) > 0.001));
  const source = moving ?? touched.find(p => p.id === selected) ?? touched[0];
  const fresh = () => (moving ? { ...moving, ...shape } : part(shape));
  if (op === 'overlay') {
    const rest = parts.flatMap(p => (!touched.includes(p) ? [p] : combine([p], [shape], 'difference').map((s, i) => (i ? part(s, p) : { ...p, ...s }))));
    const added = fresh();
    return { parts: [...rest, added], selected: added.id };
  }
  if (!parts.length || (!touched.length && op === 'add')) {
    const added = fresh();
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
