/** Visible portions of a roof polygon's sides, ordered by side and position. */
export type RoofOutline = [side: number, from: number, to: number][];

/** Split sides at the ends of each visible stretch, keeping the ring in order. */
export function splitRoofOutline<T>(ring: readonly T[], lines: RoofOutline, interpolate: (a: T, b: T, t: number) => T): { points: T[]; omitOutline: number[] } {
  const points: T[] = [],
    omitOutline: number[] = [];
  let j = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i],
      b = ring[(i + 1) % ring.length],
      at = (t: number): T => (t === 0 ? a : interpolate(a, b, t));
    let end = 0;
    while (lines[j]?.[0] === i) {
      const [, from, to] = lines[j++];
      if (from > end) {
        omitOutline.push(points.length);
        points.push(at(end));
      }
      points.push(at(from));
      end = to;
    }
    if (end < 1) {
      omitOutline.push(points.length);
      points.push(at(end));
    }
  }
  return { points, omitOutline };
}
