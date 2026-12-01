import type { BuildingTriangle } from './urbanBuildingGeometry';

/** Plan area (m²) from which a horizontal face of a wall material is inked: the rim of a parapet, the top of a stair head. */
const RIM_AREA = 0.1;

export const isRoofFittingMaterial = (material: string): boolean => /^city3d:detail:(?:chimney|flue|flashing|skylight|plant)(?:$|[-@])/.test(material);
/** A parapet stands over the outline of its flat roof: its rim, a level face of the wall's material, takes the edges the
 * roof's own pan would show. Sloped and vertical wall faces, openings and small ledges take none. */
function isRim({ normal, points }: BuildingTriangle): boolean {
  if (normal[2] < 0.999 * Math.hypot(...normal)) return false;
  const [a, b, c] = points;
  return Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2 >= RIM_AREA;
}

/** Bits 0–2 mark visible sides opposite each vertex. With splitWidths, bits 3–5 mark the shared sides between different pans.
 * Key both endpoints in three dimensions so overlapping roofs at different heights stay distinct. */
export function roofEdgeMasks(triangles: readonly BuildingTriangle[], wallCap = false, splitWidths = false): Uint8Array {
  const masks = new Uint8Array(triangles.length);
  const edges = new Map<string, { face: number; bit: number }>();
  for (let face = 0; face < triangles.length; face++) {
    const { surface, normal, points, material, materials, hiddenEdge, roofInk } = triangles[face],
      id = material ?? materials.cladding;
    if (surface !== 'roof' || normal[2] <= 0.001 || /^city3d:(tree|road|water)|^city3d:detail:stone-wall-/.test(id) || (!wallCap && id.startsWith('city3d:wall') && !isRim(triangles[face]))) continue;
    const keys = points.map(p => p.map(v => Math.round(v * 1000)).join(','));
    const length = Math.hypot(...normal);
    // Composed pan fragments carry their architectural ink; matching only drops coplanar seams and marks inner widths.
    masks[face] = roofInk ?? 7;
    for (let i = 0; i < 3; i++) {
      const start = (i + 1) % 3,
        bit = 1 << i;
      if (start === hiddenEdge) {
        masks[face] &= ~bit;
        continue;
      }
      const a = keys[start],
        b = keys[(i + 2) % 3];
      const key = a < b ? `${a}|${b}` : `${b}|${a}`;
      const first = edges.get(key);
      if (!first) {
        edges.set(key, { face, bit });
        continue;
      }
      const n = triangles[first.face].normal;
      if (wallCap || normal === n || normal[0] * n[0] + normal[1] * n[1] + normal[2] * n[2] >= 0.99999 * length * Math.hypot(...n)) {
        masks[first.face] &= ~(first.bit | (first.bit << 3));
        masks[face] &= ~(bit | (bit << 3));
      } else if (splitWidths) {
        masks[first.face] |= (masks[first.face] & first.bit) << 3;
        masks[face] |= (masks[face] & bit) << 3;
      }
    }
  }
  return masks;
}
