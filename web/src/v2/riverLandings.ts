import type { Quay } from '../../../rust/bridge/urban';

/** The plan keeps the full river bed for crossings and perennial flow. A drawn spring
 * narrows inside it. Extend only the wet edge and its posts over that exposed bank,
 * leaving the path, the back of the stage and the hauled-out boat in place. */
export function fitRiverLandings(works: Quay[], clearance: (x: number, y: number) => number): Quay[] {
  let result = works;
  for (let i = 0; i < works.length; i++) {
    const deck = works[i];
    if (deck.kind !== 'landing' || deck.shape.outer.length !== 4) continue;
    let end = i + 1;
    while (works[end]?.kind === 'post') end++;
    if (end === i + 1 || works[end]?.kind !== 'boat-ashore') continue;
    // Rust lay_landing orders its strip from the two water-side corners.
    const [a, b, c, d] = deck.shape.outer;
    const width = Math.hypot(a.x - d.x, a.y - d.y);
    if (!width || width >= Math.hypot(a.x - b.x, a.y - b.y)) continue;
    const gap = Math.max(clearance(a.x, a.y), clearance(b.x, b.y));
    if (gap <= 0 || gap >= width) continue;
    const move = (p: typeof a) => ({ x: p.x + ((a.x - d.x) * (gap + 0.15)) / width, y: p.y + ((a.y - d.y) * (gap + 0.15)) / width });
    const left = move(a),
      right = move(b);
    if (clearance(left.x, left.y) > 0 || clearance(right.x, right.y) > 0 || clearance((left.x + right.x) / 2, (left.y + right.y) / 2) > 0) continue;
    if (result === works) result = works.slice();
    result[i] = { ...deck, shape: { ...deck.shape, outer: [left, right, c, d] } };
    for (let j = i + 1; j < end; j++) {
      const post = works[j];
      result[j] = { ...post, shape: { ...post.shape, outer: post.shape.outer.map(move) } };
    }
  }
  return result;
}
