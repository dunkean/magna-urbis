/** The mesh of a home from its plan (planRecord.ts), as the 3D view takes it. */
import type { MaterialSlots, Vertex3 } from '../../../../rust/bridge/housesContract';
import { RoofBuilder } from '../city3d/roofGeometry';
import type { RoofMesh } from '../city3d/types';
import type { ShapePlan } from './planRecord';
import { shapeSolid, type ShapeDetail } from './solid';

/** The whole solid of a plan, standing at `ground`. */
export function shapeMesh(plan: ShapePlan, materials: MaterialSlots, ground: number, detail: ShapeDetail): RoofMesh {
  const roof = new RoofBuilder();
  shapeSolid(
    {
      face: (points: Vertex3[], material: string) =>
        roof.face(
          points.map(p => ({ x: p.x, y: p.y, z: p.z + ground })),
          material,
        ),
    },
    plan,
    materials,
    detail,
  );
  return roof.mesh();
}
