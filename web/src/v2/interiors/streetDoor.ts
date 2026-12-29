import { polygonContains } from '../../gen/core/geom';
import { streetBuilding } from '../../render/city3d/scene';
import { silhouetteBuilding } from '../../render/city3d/silhouette';
import type { Point } from './contract';
import type { PlacedBuilding } from '../../../../rust/bridge/urbanArchitecture';
import { ringArea } from '../../render/city3d/roofGeometry';
import { facadeEdge, facadeOpenings } from '../../render/houseFronts';

/** A building can show several door leaves. Always use the actual opening touched, never a window or blank wall. */
export function streetDoors(b: PlacedBuilding) {
  return (b.volumes ?? []).flatMap(v => {
    const doors = facadeOpenings(v).filter(o => o.door && !(o.bottom < v.z_m - 0.2));
    if (!doors.length) return [];
    return v.footprint.flatMap(({ outer }) => {
      const winding = Math.sign(ringArea(outer));
      return outer.flatMap((p, i) => {
        const edge = facadeEdge(p, outer[(i + 1) % outer.length], winding);
        return doors.filter(edge.onEdge).map(d => ({ ...d, nx: edge.nx, ny: edge.ny }));
      });
    });
  });
}

/** The lot chooses between actual leaves. Prefer a full doorway on an outside wall, clear of adjoining wings and neighbours. */
export function streetFront(b: PlacedBuilding, neighbours: Point[][]) {
  // The cutaway and the house window use the source placement. In 2D the street mesh may not exist yet.
  const rendered = streetBuilding(b) ?? (b.volumes?.length || !b.roof_footprint || !b.culture || !('programme' in b) ? b : silhouetteBuilding(b));
  const doors = streetDoors(rendered);
  if (doors.length < 2) return doors[0];
  const lot = b.entrance;
  if (lot) doors.sort((a, c) => Math.hypot(a.x - lot.x, a.y - lot.y) - Math.hypot(c.x - lot.x, c.y - lot.y));
  const rings = b.footprint.map(s => s.outer);
  const external = doors.filter(d =>
    rings.some(r => {
      const winding = Math.sign(ringArea(r));
      return r.some((p, i) => {
        const edge = facadeEdge(p, r[(i + 1) % r.length], winding);
        return edge.onEdge(d) && edge.nx * d.nx + edge.ny * d.ny > 0.999 && Math.min(edge.along(d), edge.len - edge.along(d)) >= 0.64;
      });
    }),
  );
  return (
    external.find(d =>
      [-0.55, 0, 0.55].every(s => {
        const p = { x: d.x + 0.66 * d.nx + s * d.ny, y: d.y + 0.66 * d.ny - s * d.nx };
        return !rings.some(r => polygonContains(r, p)) && !neighbours.some(r => polygonContains(r, p));
      }),
    ) ??
    external[0] ??
    doors[0]
  );
}
