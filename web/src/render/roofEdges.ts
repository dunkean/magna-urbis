import type { BuildingTriangle } from './urbanBuildingGeometry';

/** Plan area (m²) from which a horizontal face of a wall material is inked: the rim of a parapet, the top of a stair head. */
const RIM_AREA = 0.1;

export const isRoofFittingMaterial = (material: string): boolean => /^city3d:detail:(?:chimney|flue|flashing|skylight|plant)(?:$|[-@])/.test(material);
/** A parapet stands over the outline of its flat roof: its rim, a level face of the wall's material, takes the edges the
 * roof's own pan would show. Sloped and vertical wall faces, openings and small ledges take none. */
function isRim({ normal, points }: BuildingTriangle): boolean {
  if (normal[2] < 0.999 * lengthOf(normal)) return false;
  const [a, b, c] = points;
  return Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2 >= RIM_AREA;
}

const lengthOf = (v: readonly number[]): number => Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]);
/** Numbers the corners of a building to the millimetre: the same place, the same number. */
class Corners {
  private next = 0;
  private size = 1024;
  private heads = new Int32Array(this.size).fill(-1);
  private links = new Int32Array(this.size);
  private places = new Float64Array(3 * this.size);
  of(p: readonly number[]): number {
    const x = Math.round(p[0] * 1000),
      y = Math.round(p[1] * 1000),
      z = Math.round(p[2] * 1000),
      hash = Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791);
    let slot = (hash ^ (hash >>> 15)) & (this.size - 1);
    for (let i = this.heads[slot]; i >= 0; i = this.links[i]) if (this.places[3 * i] === x && this.places[3 * i + 1] === y && this.places[3 * i + 2] === z) return i;
    if (this.next === this.size) {
      this.grow();
      slot = (hash ^ (hash >>> 15)) & (this.size - 1);
    }
    const i = this.next++;
    this.places[3 * i] = x;
    this.places[3 * i + 1] = y;
    this.places[3 * i + 2] = z;
    this.links[i] = this.heads[slot];
    return (this.heads[slot] = i);
  }
  private grow(): void {
    this.size *= 2;
    const places = new Float64Array(3 * this.size);
    places.set(this.places);
    this.places = places;
    this.heads = new Int32Array(this.size).fill(-1);
    this.links = new Int32Array(this.size);
    for (let i = 0; i < this.next; i++) {
      const hash = Math.imul(places[3 * i], 73856093) ^ Math.imul(places[3 * i + 1], 19349663) ^ Math.imul(places[3 * i + 2], 83492791),
        slot = (hash ^ (hash >>> 15)) & (this.size - 1);
      this.links[i] = this.heads[slot];
      this.heads[slot] = i;
    }
  }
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
  const edges = new Map<number, number>();
  const corners = new Corners();
  for (let face = 0; face < triangles.length; face++) {
    const { surface, normal, points, material, materials, hiddenEdge, roofInk } = triangles[face],
      id = material ?? materials.cladding;
    if (surface !== 'roof' || normal[2] <= 0.001 || (organic ? /^city3d:(road|water)/ : /^city3d:(tree|road|water)/).test(id) || /^city3d:detail:stone-wall-/.test(id) || (!wallCap && id.startsWith('city3d:wall') && !isRim(triangles[face]))) continue;
    if (living && ORGANIC.test(id)) living[face] = 1;
    const k0 = corners.of(points[0]),
      k1 = corners.of(points[1]),
      k2 = corners.of(points[2]);
    const length = lengthOf(normal);
    // Composed pan fragments carry their architectural ink; matching only drops coplanar seams and marks inner widths.
    masks[face] = roofInk ?? 7;
    for (let i = 0; i < 3; i++) {
      const start = (i + 1) % 3,
        bit = 1 << i;
      if (start === hiddenEdge) {
        masks[face] &= ~bit;
        continue;
      }
      const a = i === 0 ? k1 : i === 1 ? k2 : k0,
        b = i === 0 ? k2 : i === 1 ? k0 : k1;
      const key = a < b ? a * 0x4000000 + b : b * 0x4000000 + a;
      const first = edges.get(key);
      if (first === undefined) {
        edges.set(key, face * 8 + bit);
        continue;
      }
      const other = first >>> 3,
        otherBit = first & 7;
      const n = triangles[other].normal,
        cos = (normal[0] * n[0] + normal[1] * n[1] + normal[2] * n[2]) / (length * lengthOf(n));
      if (wallCap || normal === n || cos >= 0.99999 || (living?.[face] && living[other] && cos >= ORGANIC_SMOOTH)) {
        masks[other] &= ~(otherBit | (otherBit << 3));
        masks[face] &= ~(bit | (bit << 3));
      } else if (splitWidths) {
        masks[other] |= (masks[other] & otherBit) << 3;
        masks[face] |= (masks[face] & bit) << 3;
      }
    }
  }
  return masks;
}
