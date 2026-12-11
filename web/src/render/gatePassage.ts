import type { Enclosure, Point } from '../../../rust/bridge/urban';

type Gatehouse = NonNullable<Enclosure['gatehouses']>[number];

/** Distances along the curtain occupied by the land passage between its two wall faces. */
export function gatePassageCut(house: Gatehouse, gate: Point, tangent: Point, inner: number, outer: number): [number, number] {
  const [a, b] = house.passage;
  const dx = b.x - a.x, dy = b.y - a.y, length = Math.hypot(dx, dy);
  const half = (house.passage_width_m || 6) / 2;
  if (!length) return [-half, half];
  // The native passage points outward. Express its four corners as (station, outward offset).
  const sign = dx * tangent.y - dy * tangent.x >= 0 ? 1 : -1;
  const normal = { x: sign * tangent.y, y: -sign * tangent.x };
  const corner = (p: Point, side: number) => {
    const x = p.x - gate.x - side * dy / length, y = p.y - gate.y + side * dx / length;
    return { s: x * tangent.x + y * tangent.y, d: x * normal.x + y * normal.y };
  };
  const corners = [corner(a, -half), corner(b, -half), corner(b, half), corner(a, half)];
  const stations: number[] = [];
  for (let i = 0; i < corners.length; i++) {
    const p = corners[i], q = corners[(i + 1) % corners.length];
    if (p.d >= inner && p.d <= outer) stations.push(p.s);
    for (const face of [inner, outer]) {
      if ((p.d < face) === (q.d < face)) continue;
      stations.push(p.s + (q.s - p.s) * (face - p.d) / (q.d - p.d));
    }
  }
  return stations.length ? [Math.min(...stations), Math.max(...stations)] : [-half, half];
}
