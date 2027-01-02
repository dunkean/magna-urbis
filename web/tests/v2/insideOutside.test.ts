import { describe, expect, it } from 'vitest';
import type { PlacedBuilding } from '../../../rust/bridge/urbanArchitecture';
import { placedHouse } from '../../src/v2/interiors/card';
import type { Point } from '../../src/v2/interiors/contract';
import { massesOf } from '../../src/v2/interiors/masses';
import { insideRing } from '../../src/v2/interiors/walls';

const rect = (x0: number, y0: number, x1: number, y1: number): Point[] => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];
const round = (r: number, n: number): Point[] => Array.from({ length: n }, (_, i) => ({ x: r * Math.cos((i / n) * 2 * Math.PI), y: r * Math.sin((i / n) * 2 * Math.PI) }));
const volume = (ring: Point[], eave_m: number, floors: number, more = {}) => ({ ring: ring.map(p => [p.x, p.y]), eave_m, floors, rise_m: 1.5, roof: 'hip', ridges: [], cover: 'thatch', wall: 'plaster', tone: 0.5, ...more });
function home(ring: Point[], ...volumes: ReturnType<typeof volume>[]): PlacedBuilding {
  const footprint = [{ outer: ring, holes: [] }];
  return {
    id: 'seen',
    parcel_id: 'seen',
    footprint,
    roof_footprint: footprint,
    volumes: [],
    ground_z_m: 0,
    function: 'house',
    entrance: { x: 0, y: 20 },
    culture: { culture: 'sahel' },
    recipe_id: 'silhouette',
    programme: { role: 'dwelling.house', massing: [{ ...volumes[0], ring: undefined, volumes }] },
  } as unknown as PlacedBuilding;
}
const toWall = (p: Point, ring: readonly Point[]): number =>
  Math.min(
    ...ring.map((a, i) => {
      const b = ring[(i + 1) % ring.length],
        t = Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / ((b.x - a.x) ** 2 + (b.y - a.y) ** 2)));
      return Math.hypot(p.x - a.x - (b.x - a.x) * t, p.y - a.y - (b.y - a.y) * t);
    }),
  );

describe('the walls a floor plan is given', () => {
  const cases: [string, PlacedBuilding, number][] = [
    ['a house of two storeys', home(rect(-4, -5, 4, 5), volume(rect(-4, -5, 4, 5), 5.6, 2)), 2],
    ['a round hut of short facets', home(round(3, 12), volume(round(3, 12), 2.6, 1, { roof: 'cone' })), 1],
  ];
  it('has the door of its main body on a free wall, not behind its own annexes', () => {
    const shed = { openings: 'none' },
      building = home(rect(-8, -5, 8, 5), volume(rect(-4, -5, 4, 5), 4, 1), volume(rect(4, -5, 8, 5), 3, 1, shed), volume(rect(-8, -5, -4, 5), 3, 1, shed)),
      doors = placedHouse(building, [])!.card.outside!.openings.filter(o => o.kind === 'door');
    expect(doors.length).toBeGreaterThan(0);
    for (const { a, b } of doors) expect(Math.abs((a.y + b.y) / 2)).toBeCloseTo(5, 0);
  });
  it.each(cases)('are those of %s, with its openings on them', (_, building, floors) => {
    const card = placedHouse(building, [])!.card,
      { openings } = card.outside!;
    expect(card.bodies).toHaveLength(1);
    expect(card.bodies[0].floors).toBe(floors);
    expect(openings.filter(o => o.kind === 'door' && !o.floor).length).toBeGreaterThan(0);
    for (const { a, b, floor, sill, head } of openings) {
      const ring = card.bodies[0].upper?.[floor - 1]?.length ? card.bodies[0].upper[floor - 1] : card.bodies[0].outline,
        m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
        l = Math.hypot(b.x - a.x, b.y - a.y);
      expect(floor).toBeLessThan(floors);
      expect(toWall(m, ring)).toBeLessThan(0.1);
      // The rooms are on the left of the way from `a` to `b`.
      expect(insideRing(ring, { x: m.x - ((b.y - a.y) / l) * 0.3, y: m.y + ((b.x - a.x) / l) * 0.3 })).toBe(true);
      expect(head).toBeGreaterThan(sill);
    }
  });

  it('keeps what stands beside the rooms, and leaves an open bay open', () => {
    const box = (ring: Point[], low: number, high: number, sides = [0, 1, 2, 3], lid = true) => [
      ...sides.map(i => [
        { ...ring[i], z: low },
        { ...ring[(i + 1) % 4], z: low },
        { ...ring[(i + 1) % 4], z: high },
        { ...ring[i], z: high },
      ]),
      ...(lid ? [ring.map(p => ({ ...p, z: high }))] : []),
    ];
    const room = { outer: rect(0, 0, 6, 5), holes: [] },
      tank = rect(8, 0, 10, 2),
      bay = rect(0, 5, 6, 7);
    const found = massesOf([...box(room.outer, 0, 3), ...box(tank, 0, 1.5), ...box(bay, 0, 3, [1, 3], false)], 0, 0, [room]);
    expect(found).toHaveLength(1);
    expect(found[0].height).toBeCloseTo(1.5);
    expect(insideRing(found[0].ring, { x: 9, y: 1 })).toBe(true);
  });
});
