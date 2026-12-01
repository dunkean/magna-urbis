export interface MinimalPoint {
  x: number;
  y: number;
}
export interface MinimalFeature {
  layer: string;
  points: readonly MinimalPoint[];
  holes?: readonly (readonly MinimalPoint[])[];
  closed?: boolean;
}
/** Preserve islands in the retained flat water-ring list, independent of authored winding. */
export function* minimalWaterPolygons(rings: readonly (readonly MinimalPoint[])[]): Generator<MinimalFeature> {
  const ordered = rings
    .filter(ring => ring.length >= 3)
    .map(points => {
      let minX = Infinity,
        minY = Infinity,
        maxX = -Infinity,
        maxY = -Infinity,
        area = 0;
      for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
        const p = points[i];
        minX = Math.min(minX, p.x);
        minY = Math.min(minY, p.y);
        maxX = Math.max(maxX, p.x);
        maxY = Math.max(maxY, p.y);
        area += points[j].x * p.y - p.x * points[j].y;
      }
      return { points, minX, minY, maxX, maxY, area: Math.abs(area), depth: 0, holes: [] as (readonly MinimalPoint[])[] };
    })
    .sort((a, b) => b.area - a.area);
  const contains = (ring: readonly MinimalPoint[], p: MinimalPoint): boolean => {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[i],
        b = ring[j];
      if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
    }
    return inside;
  };
  for (let i = 0; i < ordered.length; i++) {
    const ring = ordered[i],
      p = ring.points[0];
    for (let j = i - 1; j >= 0; j--) {
      const parent = ordered[j];
      if (p.x < parent.minX || p.x > parent.maxX || p.y < parent.minY || p.y > parent.maxY || !contains(parent.points, p)) continue;
      ring.depth = parent.depth + 1;
      if (ring.depth % 2) parent.holes.push(ring.points);
      break;
    }
  }
  for (const ring of ordered) if (ring.depth % 2 === 0) yield { layer: 'water', points: ring.points, holes: ring.holes, closed: true };
}
