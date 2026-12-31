import type { PlacementBatch } from '../../../rust/bridge/urbanArchitecture';
import type { MassingPiece } from '../render/cityMassing';
import type { CityBuilding } from '../ui/urbanSilhouettes';

type Vertex = [number, number];
/** A roof pavilion drawn on the 1..9 intersections of a ten-unit square. Heights in metres. */
export interface CulturePavilion {
  contour: Vertex[];
  height: number;
  rise: number;
}

const cross = (a: Vertex, b: Vertex, p: Vertex) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
const edgeLength = (a: Vertex, b: Vertex) => Math.hypot(b[0] - a[0], b[1] - a[1]);

/** Every other point must lie strictly inside each edge's half-plane. This also rejects
 * repeated vertices, collinear edges and stars whose local turns all have the same sign. */
export function validPavilion(value: unknown): value is CulturePavilion {
  if (!value || typeof value !== 'object' || Object.keys(value).some(k => !['contour', 'height', 'rise'].includes(k))) return false;
  const { contour, height, rise } = value as CulturePavilion;
  if (!Number.isFinite(height) || height < 1 || height > 6 || !Number.isFinite(rise) || rise < 0 || rise > 4) return false;
  if (!Array.isArray(contour) || contour.length < 3 || contour.length > 12) return false;
  if (!contour.every(p => Array.isArray(p) && p.length === 2 && p.every(n => Number.isInteger(n) && n >= 1 && n <= 9))) return false;
  const sign = Math.sign(cross(contour[0], contour[1], contour[2]));
  let twiceArea = 0;
  for (const [i, a] of contour.entries()) {
    const j = (i + 1) % contour.length,
      b = contour[j];
    if (contour.some((p, index) => index !== i && index !== j && sign * cross(a, b, p) <= 0)) return false;
    twiceArea += a[0] * b[1] - a[1] * b[0];
  }
  return Math.abs(twiceArea) >= 12;
}

/** Align to the long wall, independent of map rotation. A convex supporting roof and
 * a margin on every edge keep the entire addition over the original house. */
function fitPavilion(ring: Vertex[], contour: Vertex[]): Vertex[] | undefined {
  if (ring.length < 3 || ring.length > 48 || !ring.every(p => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]))) return;
  let longest = 0,
    ux = 0,
    uy = 0;
  for (const [i, a] of ring.entries()) {
    const b = ring[(i + 1) % ring.length],
      length = edgeLength(a, b);
    if (length > longest) {
      longest = length;
      ux = (b[0] - a[0]) / length;
      uy = (b[1] - a[1]) / length;
    }
  }
  const u = ring.map(([x, y]) => x * ux + y * uy);
  const v = ring.map(([x, y]) => y * ux - x * uy);
  const left = Math.min(...u),
    top = Math.min(...v);
  const width = Math.max(...u) - left,
    depth = Math.max(...v) - top;
  if (!(width >= 3 && depth >= 3)) return;
  const upper = contour.map(([x, y]): Vertex => {
    const a = left + (x * width) / 10,
      b = top + (y * depth) / 10;
    return [ux * a - uy * b, uy * a + ux * b];
  });
  const sign = Math.sign(cross(ring[0], ring[1], upper[0]));
  for (const [i, a] of ring.entries()) {
    const b = ring[(i + 1) % ring.length],
      length = edgeLength(a, b);
    if (!length || ring.some(p => sign * cross(a, b, p) < -1e-6) || upper.some(p => sign * cross(a, b, p) < 0.25 * length)) return;
  }
  if (upper.some((a, i) => edgeLength(a, upper[(i + 1) % upper.length]) < 0.6)) return;
  return sign * cross(upper[0], upper[1], upper[2]) < 0 ? upper.reverse() : upper;
}

/** Swap the pitched roof for a flat terrace and a raised, independently roofed body.
 * The base is still the ground footprint. This changes neither floors nor population. */
function withPavilion(building: CityBuilding, recipe: CulturePavilion): CityBuilding {
  if (building.function !== 'domestic' && building.function !== 'mixed') return building;
  const programme = building.programme as (CityBuilding['programme'] & { massing?: MassingPiece[]; workshop?: unknown }) | undefined;
  if (building.footprint.length !== 1 || building.footprint[0].holes.length || programme?.workshop || programme?.landmark || programme?.massing?.length !== 1) return building;
  // The old roof takes its own dormers and chimneys with it. Never cut through
  // another wing, a porch on the ground, or a hand-authored volume.
  const body = programme.massing[0];
  if (!body || body.yardFrame || (body.volumes && !Array.isArray(body.volumes))) return building;
  const main = body.volumes?.filter(v => !v.minor || !v.base_m);
  const original = main?.[0];
  if ((main?.length ?? 0) > 1 || original?.base_m || original?.form || original?.stilts_m || original?.minor) return building;
  const ring = original?.ring ?? building.footprint[0].outer.map(({ x, y }): Vertex => [x, y]);
  const terrace = original?.eave_m ?? body.eave_m;
  if (!(terrace > 0) || !Number.isFinite(terrace) || !Array.isArray(ring)) return building;
  const upper = fitPavilion(ring, recipe.contour);
  if (!upper) return building;
  const roof = recipe.rise > 0 ? 'pyramid' : 'flat';
  const massing: MassingPiece = {
    ...body,
    roof,
    ridges: [],
    eave_m: terrace,
    rise_m: recipe.height + recipe.rise,
    wall: original?.wall ?? body.wall,
    cover: original?.cover ?? body.cover,
    tint: original?.tint ?? body.tint,
    tone: original?.tone ?? body.tone,
    volumes: [
      { ring, floors: original?.floors ?? body.floors, eave_m: terrace, rise_m: 0, roof: 'flat', ridges: [], openings: original?.openings ?? body.openings },
      { ring: upper, floors: 1, base_m: terrace, eave_m: terrace + recipe.height, rise_m: recipe.rise, roof, ridges: [] },
    ],
  };
  const changed = { ...programme, massing: [massing] };
  return { ...building, programme: changed, diagnostics: [...building.diagnostics, 'culture:pavilion'] };
}

/** Only freshly projected silhouettes enter here. The native sites and the shared silhouette cache stay unchanged. */
export function applyCulturePavilion(scene: PlacementBatch, recipe: CulturePavilion, kept: (building: CityBuilding) => boolean): PlacementBatch {
  if (!validPavilion(recipe)) throw new Error('Invalid roof pavilion.');
  const buildings = scene.buildings.map(b => (kept(b) ? b : withPavilion(b, recipe)));
  return buildings.some((b, i) => b !== scene.buildings[i]) ? { ...scene, buildings } : scene;
}
