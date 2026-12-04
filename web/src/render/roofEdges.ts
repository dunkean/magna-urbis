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

/** Living surfaces: the crowns and trunks of tree dwellings, the cuticle, pores and gills of myconid fruiting bodies. */
const ORGANIC = /^city3d:tree:|^city3d:cover:(?:cuticle|pores|fungal)|^city3d:detail:lamella/;
/** Cosine of the widest angle between two faces of a living surface that still reads as one smooth surface. */
const ORGANIC_SMOOTH = 0.5;

/** Bits 0–2 mark visible sides opposite each vertex. With splitWidths, bits 3–5 mark the shared sides between different pans.
 * Key both endpoints in three dimensions so overlapping roofs at different heights stay distinct. `organic`: the
 * living surfaces take a pen outline (tree crowns and trunks included), with no seam between their facets where the
 * surface bends smoothly: only their rims, open borders and sharp creases are inked. */
export function roofEdgeMasks(triangles: readonly BuildingTriangle[], wallCap = false, splitWidths = false, organic = false): Uint8Array {
  const masks = new Uint8Array(triangles.length);
  const living = organic ? new Uint8Array(triangles.length) : undefined;
  const edges = new Map<string, { face: number; bit: number }>();
  for (let face = 0; face < triangles.length; face++) {
    const { surface, normal, points, material, materials, hiddenEdge, roofInk } = triangles[face],
      id = material ?? materials.cladding;
    if (surface !== 'roof' || normal[2] <= 0.001 || (organic ? /^city3d:(road|water)/ : /^city3d:(tree|road|water)/).test(id) || /^city3d:detail:stone-wall-/.test(id) || (!wallCap && id.startsWith('city3d:wall') && !isRim(triangles[face]))) continue;
    if (living && ORGANIC.test(id)) living[face] = 1;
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
      const n = triangles[first.face].normal,
        cos = (normal[0] * n[0] + normal[1] * n[1] + normal[2] * n[2]) / (length * Math.hypot(...n));
      if (wallCap || normal === n || cos >= 0.99999 || (living?.[face] && living[first.face] && cos >= ORGANIC_SMOOTH)) {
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
