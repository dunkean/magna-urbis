import type { Layout, Shape } from '../../../rust/bridge/urban';
import type { RoadChanges } from './urbanRoadEditing';
import { differenceS, intersectionS, mpArea } from '../gen/geo/bool';
import { frontageMotion } from './streetDrag';
import { contourProblem } from './contourGeometry';
import { ribbon } from '../gen/geo/offset';

const bounds = (s: Shape) => ({
  x0: Math.min(...s.outer.map(p => p.x)),
  y0: Math.min(...s.outer.map(p => p.y)),
  x1: Math.max(...s.outer.map(p => p.x)),
  y1: Math.max(...s.outer.map(p => p.y)),
});
const overlaps = (a: ReturnType<typeof bounds>, b: ReturnType<typeof bounds>) => a.x0 <= b.x1 && a.x1 >= b.x0 && a.y0 <= b.y1 && a.y1 >= b.y0;
/** Keep block indexes and all untouched objects stable, including when a new street splits an island. */
export function roadBlockScope(layout: Layout, changes: RoadChanges): { layout: Layout; affected: Set<number> } {
  const width = Math.max(6, ...layout.streets.flatMap(s => s.widths));
  const corridors = [...changes.old, ...changes.next]
    .filter(p => p.length > 1)
    .map(p => ({
      outer: ribbon(
        p,
        p.map(() => width + 6),
      ),
      holes: [],
    }));
  const tests = corridors.map(shape => ({ shape, box: bounds(shape) })),
    affected = new Set<number>(),
    blocks = layout.blocks.slice();
  const streets = layout.streets
    .filter(s => s.path.length > 1)
    .map(s => ({
      outer: ribbon(
        s.path,
        s.widths.map(w => Math.max(0.5, w)),
      ),
      holes: [],
    }));
  const moves = (changes.moves ?? []).filter(m => m.layout === layout.key).map(m => ({ box: bounds({ outer: ribbon(m.old, m.width + 3), holes: [] }), follow: frontageMotion(m) }));
  const cuts = streets.map(shape => ({ shape, box: bounds(shape) }));
  for (const [index, block] of layout.blocks.entries()) {
    const box = bounds(block.shape);
    if (!tests.some(t => overlaps(box, t.box) && mpArea(intersectionS(block.shape, t.shape)) > 0.01)) continue;
    affected.add(index);
    // Recover the ground on the retreating side too. Clipping alone cuts
    // both sides on successive drags, leaving a gap where the street was.
    let shape = block.shape;
    if (!block.kind.startsWith('reserve:precinct:')) {
      for (const move of moves) {
        if (!overlaps(box, move.box)) continue;
        const outer = move.follow(shape.outer);
        if (outer !== shape.outer && !contourProblem({ ...shape, outer })) shape = { ...shape, outer };
      }
    }
    const movedBox = shape === block.shape ? box : bounds(shape);
    const nearby = cuts.filter(c => overlaps(movedBox, c.box)).map(c => c.shape);
    const pieces = nearby.length ? differenceS(shape, ...nearby) : [shape];
    // A castle or a cloister whose edge alone is touched keeps its ground and its buildings: only the whole plan places one.
    if (block.kind.startsWith('reserve:precinct:') && pieces.length === 1 && mpArea(pieces) > 0.95 * mpArea([block.shape])) {
      affected.delete(index);
      continue;
    }
    // A fully occupied island keeps an empty shape at its old index, never reindexes its neighbours.
    blocks[index] = { ...block, shape: pieces[0] ?? { outer: [], holes: [] } };
    for (const shape of pieces.slice(1)) {
      affected.add(blocks.length);
      blocks.push({ ...block, shape });
    }
  }
  return { layout: affected.size ? { ...layout, blocks } : layout, affected };
}
