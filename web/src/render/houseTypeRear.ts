/** The walls of a documented house that stand on no street: fewer and plainer windows than the front, a light in the gable, a door
 * to the yard. A wall is blind only where a neighbour stands against it. */
import { TOUCH, type Party } from './houseNeighbours';
import type { HouseLayout } from './houseTypes';
import type { BuildingVector, OverviewVolume } from './urbanBuildingGeometry';
import type { RoofMesh } from './city3d/types';
import { LIT_WINDOW, OPENING } from './city3d/materials';

/** The house as its door sees it: the middle of its street wall, the way along it and the way out. */
export interface Door {
  layout: HouseLayout;
  x: number;
  y: number;
  ux: number;
  uy: number;
  nx: number;
  ny: number;
  z: number;
  walls: readonly OverviewVolume[];
  on(px: number, py: number): boolean;
}
type Point = { x: number; y: number };
const within = ({ x, y }: Point, ring: readonly Point[]): boolean => {
  let odd = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) if (ring[i].y > y !== ring[j].y > y && x < ((ring[j].x - ring[i].x) * (y - ring[i].y)) / (ring[j].y - ring[i].y) + ring[i].x) odd = !odd;
  return odd;
};
/** A neighbour hides the point of a wall when one of its own walls faces it there. `dx`, `dy`: the way along the wall of the house. */
const closed = ({ x, y }: Point, dx: number, dy: number, z: number, party: readonly Party[]): boolean =>
  party.some(([ax, ay, bx, by, high]) => {
    const long = Math.hypot(bx - ax, by - ay) || 1,
      s = ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / long;
    return z < high && Math.abs(dx * (by - ay) - dy * (bx - ax)) < 0.35 * long && s > -0.3 && s < long + 0.3 && Math.abs((x - ax) * (by - ay) - (y - ay) * (bx - ax)) / long < TOUCH;
  });

/** The volumes of a house with the windows of its type on its free walls, in place of those every building is given. */
export function freeWalls(volumes: readonly OverviewVolume[], own: readonly Door[], seed: number, party: readonly Party[]): OverviewVolume[] {
  const { layout, x, y, ux, uy, nx, ny, z } = own[0],
    { style, record } = layout,
    step = Math.max(1.6, layout.width / Math.max(1, layout.bays)),
    bodies = volumes.filter(v => v.role !== 'minor' && v.footprint[0]),
    main = own[0].walls;
  let yardDoor = false;
  const draw = (n: number): number => (Math.imul(seed ^ (n * 2971 + 41), 2654435761) >>> 0) / 2 ** 32;
  return volumes.map((v, vi) => {
    const mesh = v.roof_mesh;
    if (!mesh || v.role === 'minor' || !v.footprint[0] || v.envelope === 'open') return v;
    const ring = (v.levels?.[0]?.footprint?.[0] ?? v.footprint[0]).outer,
      way = Math.sign(ring.reduce((s, p, i) => s + p.x * ring[(i + 1) % ring.length].y - ring[(i + 1) % ring.length].x * p.y, 0)) || 1,
      low = v.z_m - z,
      high = low + v.wall_height_m,
      // The body of the street keeps its floors; another has storeys of its own.
      kin = main.includes(v) || layout.levels.some(level => Math.abs(level - high) < 0.06),
      n = Math.max(1, Math.round(v.wall_height_m / Math.max(2.3, record.storey))),
      floors = kin ? layout.levels.slice(0, -1).filter(level => level > low - 0.1 && level < high - 1.5) : Array.from({ length: n }, (_, k) => low + (k * v.wall_height_m) / n);
    const vertices = [...mesh.vertices],
      // The openings a slope leaves bare under the floor stay.
      faces: RoofMesh['faces'] = mesh.faces.filter(f => (f.material !== OPENING && f.material !== LIT_WINDOW) || Math.max(...f.vertices.map(i => mesh.vertices[i].z)) < v.z_m + 0.3);
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length],
        long = Math.hypot(b.x - a.x, b.y - a.y);
      if (long < 2 || own.some(street => street.walls.includes(v) && street.on(a.x, a.y) && street.on(b.x, b.y))) return;
      const [dx, dy] = [(b.x - a.x) / long, (b.y - a.y) / long],
        [ox, oy] = [way * dy, -way * dx],
        at = (s: number, out: number): Point => ({ x: a.x + dx * s + ox * out, y: a.y + dy * s + oy * out }),
        rear = -(ox * nx + oy * ny) > 0.7;
      const light = (s: number, wide: number, bottom: number, top: number, door = false): boolean => {
        const p = at(s, 0.45),
          mid = (bottom + top) / 2;
        if (s - wide / 2 < 0.25 || s + wide / 2 > long - 0.25 || closed(at(s, 0), dx, dy, mid, party)) return false;
        if (bodies.some(o => o !== v && o.z_m - z < top && o.z_m - z + o.wall_height_m + o.roof_height_m * 0.5 > bottom && within(p, o.footprint[0].outer))) return false;
        const start = vertices.length,
          ends = way > 0 ? [s - wide / 2, s + wide / 2] : [s + wide / 2, s - wide / 2];
        for (const [end, up] of [
          [0, bottom],
          [1, bottom],
          [1, top],
          [0, top],
        ])
          vertices.push({ ...at(ends[end], 0.04), z: z + up });
        faces.push({ vertices: [0, 1, 2, 3].map(k => start + k), normal: [ox, oy, 0] as BuildingVector, material: draw(start + vi) < 0.5 ? LIT_WINDOW : OPENING, kind: 'gable', ...(door ? { entrance: true } : {}) } as RoofMesh['faces'][number]);
        return true;
      };
      let doorAt = Infinity;
      if (rear && !yardDoor && low < 0.3 && floors.length) {
        // The way through the house comes out here.
        const way = layout.openings.find(o => o.kind === 'passage'),
          wide = way ? way.width : Math.min(1, Math.max(0.8, style.door[0])),
          s = way ? (x + ux * way.x - a.x) * dx + (y + uy * way.x - a.y) * dy : long * (0.25 + 0.5 * draw(i + 17));
        if (light(s, wide, low + 0.03, Math.min(low + Math.max(1.8, Math.min(2.1, style.door[1])), high - 0.15), true)) {
          yardDoor = true;
          doorAt = s;
        }
      }
      floors.forEach((floor, k) => {
        const storey = (floors[k + 1] ?? high) - floor,
          told = style.levels?.[Math.min(layout.levels.indexOf(floor) < 0 ? k : layout.levels.indexOf(floor), style.levels.length - 1)],
          small = !!told && told.share < 0.6,
          [w, h] = told?.window ?? [Math.min(style.window[0], 1.4) * 0.85, style.window[1] * 0.9],
          // The wall of a stair or a store has fewer lights than one with rooms behind.
          gap = small ? 4.2 : step * (rear ? 1.35 : 1.8) * (floor - low < 0.3 ? 1.35 : 1),
          count = Math.max(1, Math.min(12, Math.floor((long - 0.7) / gap))),
          bottom = floor + Math.min(told?.sill ?? 0.95, Math.max(0.3, storey - h - 0.3)),
          top = Math.min(bottom + h, floor + storey - 0.2);
        if (top - bottom < 0.3) return;
        for (let c = 0; c < count; c++) {
          const s = ((c + 0.5) * long) / count + (style.joinery || count < 2 ? 0 : (draw(c * 13 + k * 5 + i) - 0.5) * 0.5);
          if (Math.abs(s - doorAt) < w / 2 + 0.9 && floor - low < 0.3) continue;
          light(s, w, bottom, top);
        }
      });
      // A light to the store under the roof, in the gable it stands behind.
      const peak = Math.max(
        0,
        ...mesh.faces
          .filter(f => f.kind === 'gable' && f.normal[0] * ox + f.normal[1] * oy > 0.95)
          .flatMap(f =>
            f.vertices
              .map(j => mesh.vertices[j])
              .filter(p => Math.abs((p.x - a.x) * ox + (p.y - a.y) * oy) < 0.3)
              .map(p => p.z - z),
          ),
      );
      if (peak > high + 2.1) light(long / 2, 0.55, high + 0.55, high + 1.3);
    });
    return { ...v, roof_mesh: { ...mesh, vertices, faces } };
  });
}
