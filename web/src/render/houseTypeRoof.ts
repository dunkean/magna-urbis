/** An old timber roof close up: the ridge settles between its gables and the slopes follow it, by a hand's width at most.
 * Every other detail keeps the straight roof, whose outline this one shares. */
import type { Vertex3 } from '../../../rust/bridge/housesContract';
import type { RoofMesh } from './city3d/types';
import type { OverviewVolume } from './urbanBuildingGeometry';
import { RecentCache } from './recentCache';
import { hash } from './city3d/massing';
import { newellNormal } from './faceNormal';

const settled = new RecentCache<OverviewVolume, OverviewVolume>();
/** Where the slopes bend, as shares of the ridge. */
const BENDS = [0.22, 0.5, 0.78];

export function settledRoof(volume: OverviewVolume): OverviewVolume {
  if (!volume.bareFrame || !volume.overview_roof_faces || volume.roof_height_m < 1) return volume;
  const known = settled.get(volume);
  if (known) return known;
  const source = volume.roof_mesh,
    [start, end] = volume.overview_roof_faces,
    eave = volume.z_m + volume.wall_height_m,
    slopes = source.faces.slice(start, end).filter(f => f.material === volume.materials.cladding && f.normal[2] > 0.1),
    peak = Math.max(...slopes.flatMap(f => f.vertices.map(i => source.vertices[i].z))),
    ridge = slopes.flatMap(f => f.vertices.map(i => source.vertices[i])).filter(p => p.z > peak - 0.06);
  let out = volume;
  // The two ends of the ridge.
  let a = ridge[0],
    b = ridge[0],
    long = 0;
  for (const p of ridge)
    for (const q of ridge) {
      const d = Math.hypot(p.x - q.x, p.y - q.y);
      if (d > long) [a, b, long] = [p, q, d];
    }
  if (long > 4) {
    const seed = hash(volume.id) >>> 0,
      depth = (0.35 + (0.65 * (seed % 97)) / 97) * Math.min(0.17, long * 0.013),
      ux = (b.x - a.x) / long,
      uy = (b.y - a.y) / long,
      along = (p: Vertex3) => ((p.x - a.x) * ux + (p.y - a.y) * uy) / long,
      sunk = (p: Vertex3): Vertex3 => {
        const t = Math.max(0, Math.min(1, along(p)));
        return { ...p, z: p.z - depth * 4 * t * (1 - t) * Math.max(0, Math.min(1, (p.z - eave) / (peak - eave))) };
      };
    // Both slopes bend where either has a corner on the ridge: their edges match, and the ridge tiles run on.
    const bends = [...new Set([...BENDS, ...ridge.map(along).filter(t => t > 1e-3 && t < 1 - 1e-3)].map(t => Math.round(t * 1e6) / 1e6))].sort((p, q) => p - q);
    const mesh: RoofMesh = { ...source, vertices: [...source.vertices], faces: [] };
    let first = 0,
      last = 0;
    source.faces.forEach((face, i) => {
      if (i === start) first = mesh.faces.length;
      if (i < start || i >= end || face.material !== volume.materials.cladding || face.normal[2] < 0.1) mesh.faces.push(face);
      else {
        let rest = face.vertices.map(k => source.vertices[k]);
        for (const bend of [...bends, Infinity]) {
          const piece = bend === Infinity ? rest : half(rest, p => bend - along(p));
          if (bend !== Infinity) rest = half(rest, p => along(p) - bend);
          if (piece.length < 3) continue;
          const points = piece.map(sunk),
            at = mesh.vertices.length,
            normal = newellNormal(points, 'up', 1e-8);
          if (!normal) continue;
          mesh.vertices.push(...points);
          // The ink of a drawn map has no place on a close roof: its marks went by the corners of the whole pan.
          mesh.faces.push({ material: face.material, kind: face.kind, normal, vertices: points.map((_, k) => at + k) });
        }
      }
      if (i === end - 1) last = mesh.faces.length;
    });
    out = { ...volume, roof_mesh: mesh, overview_roof_faces: [first, last] };
  }
  settled.set(volume, out);
  return out;
}

/** The part of a convex polygon where `side` is positive. */
function half(points: Vertex3[], side: (p: Vertex3) => number): Vertex3[] {
  const out: Vertex3[] = [];
  points.forEach((p, i) => {
    const q = points[(i + 1) % points.length],
      // A corner on the cut itself belongs to both pieces.
      [d, e] = [side(p), side(q)].map(v => (Math.abs(v) < 1e-5 ? 0 : v));
    if (d >= 0) out.push(p);
    if (d > 0 !== e > 0 && Math.abs(d - e) > 1e-9) {
      const t = d / (d - e);
      if (t > 1e-6 && t < 1 - 1e-6) out.push({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t, z: p.z + (q.z - p.z) * t });
    }
  });
  return out;
}
