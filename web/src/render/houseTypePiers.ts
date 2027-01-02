/** The open ground floor of a modern block: a few thick piers of concrete set back under its walls, in place of the posts every raised
 * building stands on. */
import type { OverviewVolume } from './urbanBuildingGeometry';
import type { RoofMesh } from './city3d/types';
import { RoofBuilder } from './city3d/roofGeometry';
import { featureBox } from './city3d/features';
import { pointInRing } from './util';

const CONCRETE = 'city3d:wall:concrete@a8a7a1',
  THICK = 0.45,
  BACK = 0.7,
  SPAN = 5.4;

export function onPiers(v: OverviewVolume): OverviewVolume {
  const ring = v.footprint[0]?.outer,
    lift = v.stiltHeight_m;
  if (!ring || !lift) return v;
  const { vertices, faces } = v.roof_mesh,
    under = (f: RoofMesh['faces'][number]): boolean => f.material === v.materials.roof_frame && f.vertices.every(i => vertices[i].z < v.z_m + 0.5),
    posts = faces.filter(under).flatMap(f => f.vertices.map(i => vertices[i])),
    piers = new RoofBuilder();
  // Along the longest wall and across it.
  const [a, b] = ring.map((p, i) => [p, ring[(i + 1) % ring.length]] as const).reduce((best, e) => (Math.hypot(e[1].x - e[0].x, e[1].y - e[0].y) > Math.hypot(best[1].x - best[0].x, best[1].y - best[0].y) ? e : best)),
    long = Math.hypot(b.x - a.x, b.y - a.y) || 1,
    [ux, uy] = [(b.x - a.x) / long, (b.y - a.y) / long],
    s = ring.map(p => (p.x - a.x) * ux + (p.y - a.y) * uy),
    t = ring.map(p => (p.y - a.y) * ux - (p.x - a.x) * uy),
    row = (from: number, to: number): number[] => {
      const n = Math.max(1, Math.round((to - from) / SPAN));
      return Array.from({ length: n + 1 }, (_, i) => from + ((to - from) * i) / n);
    };
  for (const along of row(Math.min(...s) + BACK, Math.max(...s) - BACK))
    for (const across of row(Math.min(...t) + BACK, Math.max(...t) - BACK)) {
      const x = a.x + along * ux - across * uy,
        y = a.y + along * uy + across * ux;
      if (!pointInRing(ring, x, y)) continue;
      // Down to where the post nearest to it stood: the ground may fall away under the block.
      const foot = posts.reduce((best, p) => (p.z < v.z_m - 1 && Math.hypot(p.x - x, p.y - y) < best.d ? { d: Math.hypot(p.x - x, p.y - y), z: p.z } : best), { d: Infinity, z: v.z_m - lift }).z;
      featureBox(piers, x, y, THICK, THICK, v.z_m - foot, Math.atan2(uy, ux), foot, CONCRETE);
    }
  const made = piers.mesh(),
    start = vertices.length;
  return { ...v, roof_mesh: { ...v.roof_mesh, vertices: [...vertices, ...made.vertices], faces: [...faces.filter(f => !under(f)), ...made.faces.map(f => ({ ...f, vertices: f.vertices.map(i => i + start) }))] } };
}
