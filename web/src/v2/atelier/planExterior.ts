import { distToRing } from '../../gen/geo/poly';
import { polygonContains } from '../../gen/core/geom';
import { featureBox } from '../../render/city3d/features';
import { OPENING, LIT_WINDOW } from '../../render/city3d/materials';
import { ringArea, RoofBuilder } from '../../render/city3d/roofGeometry';
import { isBuildingProjection, MINOR_VOLUME_ROLE, type Building3dVisual, type OverviewVolume } from '../../render/urbanBuildingGeometry';
import { alongWall, type Wall } from '../interiors/walls';
import { facadeDetails } from './facadeDetails';
import type { Design, InteriorPlan } from './types';

// A city model may be shared by the library, preview and several placements.
// Bind the measured openings to private copies of the meshes. MU then sees
// the same quads for doors, glass, shutters, porches and timber clearances.
export function planExterior(input: readonly Building3dVisual[], d: Design, plan: InteriorPlan, premiumJoinery = false) {
  const volumes: OverviewVolume[] = [];
  const buildings = input.map(b => {
    if (isBuildingProjection(b)) return b;
    // MU also exports stacks and dormers as raised minor volumes. A
    // ground-level minor volume can instead be a real annex with a door.
    // Its stilt deck is the local ground, including on a raised porch.
    const bodies = (b.volumes as OverviewVolume[])
      .filter(v => v.role !== MINOR_VOLUME_ROLE || v.z_m - (v.stiltHeight_m ?? 0) < b.ground_z_m + 0.3 || !!v.authoredExterior)
      .map(v => {
        if (!v.roof_mesh || v.authoredExterior || v.displayTree || v.fruiting || v.envelope === 'open' || !v.footprint[0]) return v;
        const mesh = v.roof_mesh;
        const copy = { ...v, planned: true, premiumJoinery, roof_mesh: { ...mesh, vertices: mesh.vertices.slice(), faces: mesh.faces.filter(f => !(f as { entrance?: true }).entrance && f.material !== OPENING && f.material !== LIT_WINDOW) } };
        volumes.push(copy);
        return copy;
      });
    return { ...b, volumes: bodies };
  });
  const accents = new RoofBuilder();
  // A native deck raises the house above the plot. Plans start at
  // floor zero. Match each wall separately so a low annex stays low.
  const raised = volumes.filter(v => v.stiltHeight_m);
  const lift = raised.length
    ? (wall: Wall) => {
        const mid = alongWall(wall, wall.length / 2, 0);
        let distance = 0.08,
          height = 0;
        for (const v of raised)
          for (const body of v.footprint)
            for (const ring of [body.outer, ...body.holes]) {
              const gap = distToRing(ring, mid);
              if (gap < distance) {
                distance = gap;
                height = v.stiltHeight_m ?? 0;
              }
            }
        return height;
      }
    : undefined;
  if (!volumes.length) return { buildings, accents, lift };
  const features = facadeDetails(d, plan, lift);
  for (const f of features.faces) {
    const points = f.vertices.map(i => features.vertices[i]);
    if (f.material !== OPENING) {
      accents.face(points, f.material);
      continue;
    }
    const [a, b, , top] = points;
    const at = { x: (a.x + b.x) * 0.5, y: (a.y + b.y) * 0.5 };
    let best = Infinity,
      host: OverviewVolume | undefined;
    for (const v of volumes) {
      const penalty = Math.max(0, v.z_m - a.z, top.z - v.z_m - v.wall_height_m);
      if (penalty > best) continue;
      for (const body of v.footprint)
        for (const ring of [body.outer, ...body.holes]) {
          const distance = distToRing(ring, at) + penalty;
          if (distance < best) {
            host = v;
            best = distance;
          }
        }
    }
    // Never float a window in front of an unrelated native shell.
    if (!host || best > 0.65) continue;
    const mesh = host.roof_mesh;
    const inward = ((b.y - a.y) * f.normal[0] - (b.x - a.x) * f.normal[1]) * ringArea(host.footprint[0].outer) < 0;
    const vertices = (inward ? [points[1], points[0], points[3], points[2]] : points).map(p => mesh.vertices.push(p) - 1);
    mesh.faces.push({ ...f, vertices });
  }
  // A chimney must actually meet a hearth. Intersect its vertical shaft with
  // the topmost roof pan at that point, even when the kitchen is downstairs.
  const stacks: { x: number; y: number }[] = [];
  for (const s of plan.storeys)
    for (const { outline } of s.hearths) {
      if (outline.length < 3) continue;
      const x = outline.reduce((sum, p) => sum + p.x, 0) / outline.length;
      const y = outline.reduce((sum, p) => sum + p.y, 0) / outline.length;
      if (stacks.some(p => Math.hypot(p.x - x, p.y - y) < 0.55)) continue;
      let roof = -Infinity;
      for (const v of volumes)
        for (const f of v.roof_mesh.faces) {
          const [nx, ny, nz] = f.normal;
          if (nz < 0.15 || f.vertices.length < 3) continue;
          const points = f.vertices.map(i => v.roof_mesh.vertices[i]);
          if (!polygonContains(points, { x, y })) continue;
          const p = points[0];
          roof = Math.max(roof, p.z - ((x - p.x) * nx + (y - p.y) * ny) / nz);
        }
      if (!Number.isFinite(roof)) continue;
      stacks.push({ x, y });
      featureBox(accents, x, y, 0.58, 0.54, 1.8, 0, roof - 0.58, 'city3d:detail:chimney@90684e');
      featureBox(accents, x, y, 0.7, 0.66, 0.16, 0, roof + 1.12, 'city3d:detail:cap@bca387');
      featureBox(accents, x, y, 0.42, 0.38, 0.03, 0, roof + 1.28, 'city3d:detail:soot@392f28');
    }
  return { buildings, accents, lift };
}
