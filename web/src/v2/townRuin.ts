import type { Point, Surface } from '../../../rust/bridge/housesContract';
import type { Parcel } from '../../../rust/bridge/urban';
import type { ArchitectureProgramme, PlacedBuilding } from '../../../rust/bridge/urbanArchitecture';
import { add, dist, dot, lerp, netPolygonArea, norm, perp, polygonArea, polygonCentroid, scale, sub } from '../gen/core/geom';
import { differenceS, intersectionS } from '../gen/geo/bool';
import { readMassing, type MassingPiece } from '../render/cityMassing';
import { Rng } from '../gen/core/rng';

type Shape = Surface[number];
type HistoricBuilding = PlacedBuilding & { programme?: ArchitectureProgramme & { massing?: MassingPiece[] } };

interface Remain {
  shape: Shape;
  massing: MassingPiece;
}

/** Keep the street-facing part of a building while the private rear rooms decay. */
function frontageSurvivor(shape: Shape, front: Point): Surface {
  const center = polygonCentroid(shape.outer);
  const direction = norm(sub(center, front));
  if (!direction.x && !direction.y) return [];
  const across = perp(direction);
  let low = Infinity;
  let high = -Infinity;
  let width = 0;
  for (const point of shape.outer) {
    const relative = sub(point, center);
    const depth = dot(relative, direction);
    low = Math.min(low, depth);
    high = Math.max(high, depth);
    width = Math.max(width, Math.abs(dot(relative, across)));
  }
  const at = (depth: number, side: number) => add(center, add(scale(direction, depth), scale(across, side)));
  const rear = low + 0.53 * (high - low);
  return intersectionS(shape, [at(low - 1, -width - 1), at(rear, -width - 1), at(rear, width + 1), at(low - 1, width + 1)]).filter(piece => netPolygonArea(piece.outer, piece.holes) >= 1);
}

/** Gaps between stubs follow the inherited edges; open interiors and courtyards stay open. */
function wallStubs(shape: Shape, material: string, eave: number, rng: Rng): Remain[] {
  const result: Remain[] = [];
  const sign = Math.sign(polygonArea(shape.outer));
  const edges = shape.outer.map((a, i) => {
    const b = shape.outer[(i + 1) % shape.outer.length];
    return { a, b, length: dist(a, b) };
  });
  edges.sort((a, b) => b.length - a.length);
  for (const [index, { a, b, length }] of edges.slice(0, 6).entries()) {
    if (length < 0.55) continue;
    const direction = norm(sub(b, a));
    const inward = scale(perp(direction), sign * Math.min(0.65, 0.17 * length));
    const intervals =
      length > 5
        ? [
            [rng.range(0,.09), rng.range(.3,.5)],
            [rng.range(.61,.74), rng.range(.81,1)],
          ]
        : [[0.19, 0.74]];
    for (const [from, to] of intervals) {
      const start = lerp(a, b, from);
      const end = lerp(a, b, to);
      const outlines = intersectionS(shape, [start, end, add(end, inward), add(start, inward)]);
      for (const stub of outlines) {
        const height = Math.min(eave, 14) * (index===0 && !result.length ? rng.range(.78,.97) : rng.range(.13,.74));
        result.push({ shape: stub, massing: { floors: 1, eave_m: Math.max(.25,height), rise_m: 0, roof: 'flat', ridges: [], cover: 'ruin', wall: material, openings: 'none' } });
      }
    }
  }
  return result;
}

function frontRoof(source: PlacedBuilding, piece: MassingPiece | undefined, width: number): MassingPiece {
  const wall = source.volumes[0];
  const eave = piece?.eave_m ?? wall?.wall_height_m ?? Math.min(4.5, 2.4 + width * 0.18);
  const rise = piece?.rise_m ?? wall?.roof_height_m ?? width * 0.22;
  return { floors: piece?.floors ?? Math.max(1, wall?.levels.length ?? 1), eave_m: eave, rise_m: rise, roof: rise > 0.1 ? 'hip' : 'flat', ridges: [], cover: piece?.cover ?? 'tile', wall: piece?.wall ?? 'stone', tint: piece?.tint };
}

/** Materialise inherited ruins with the same surviving walls in plan and world views. */
export function townRuin(building: HistoricBuilding, parcel: Parcel | undefined, condition: 'partial-ruin' | 'ruined'): HistoricBuilding {
  const original = readMassing(building.programme, building.footprint, building.id);
  const front = parcel?.front ? lerp(...parcel.front, 0.5) : building.entrance;
  const remains: Remain[] = [];
  const covered: Surface = [];
  let bestIndex = 0;
  let best = Infinity;
  for (const [index, shape] of building.footprint.entries()) {
    const distance = dist(front, polygonCentroid(shape.outer));
    if (distance < best) {
      best = distance;
      bestIndex = index;
    }
  }
  for (const [index, shape] of building.footprint.entries()) {
    const piece = original?.[index];
    const survivor = condition === 'partial-ruin' && index === bestIndex ? frontageSurvivor(shape, front) : [];
    for (const roofed of survivor) {
      covered.push(roofed);
      remains.push({ shape: roofed, massing: frontRoof(building, piece, Math.sqrt(netPolygonArea(roofed.outer, roofed.holes))) });
    }
    const decay = new Rng(building.id+'/collapse/'+index);
    const eave = piece?.eave_m ?? building.volumes[index]?.wall_height_m ?? 3.2;
    for (const broken of survivor.length ? differenceS(shape, survivor) : [shape]) remains.push(...wallStubs(broken, piece?.wall ?? 'stone', eave, decay));
  }
  if (!remains.length) {
    const shape = building.footprint[bestIndex];
    if (shape) remains.push({ shape, massing: { floors: 1, eave_m: 0.35, rise_m: 0, roof: 'flat', ridges: [], cover: 'ruin', wall: 'stone', openings: 'none' } });
  }
  const footprint = remains.map(remain => remain.shape);
  return {
    ...building,
    historicalCondition: condition,
    footprint,
    roof_footprint: covered,
    courtyards: [],
    circulation: [],
    volumes: [],
    useful_area_m2: 0,
    domestic_units: 0,
    programme_outcome: undefined,
    structural_features: [],
    structural_foundations: undefined,
    simplification: 'recipe_volumes',
    cartographic: undefined,
    resolved: null,
    programme: { ...building.programme, role: `${building.programme?.role ?? 'dwelling'}.ruin`, households: 0, state: condition, massing: remains.map(remain => remain.massing) },
  };
}
