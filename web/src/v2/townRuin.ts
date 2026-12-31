import type { Point, Surface } from '../../../rust/bridge/housesContract';
import type { Parcel } from '../../../rust/bridge/urban';
import type { ArchitectureProgramme, PlacedBuilding } from '../../../rust/bridge/urbanArchitecture';
import { add, dist, dot, lerp, netPolygonArea, norm, perp, polygonArea, polygonCentroid, scale, sub } from '../gen/core/geom';
import { differenceS, intersectionS } from '../gen/geo/bool';
import { readMassing, type MassingPiece } from '../render/cityMassing';
import { cultureHouseLook } from '../render/farmRoofs';
import { hash } from '../render/city3d/massing';
import { Rng } from '../gen/core/rng';

type Shape = Surface[number];
type HistoricBuilding = PlacedBuilding & { programme?: ArchitectureProgramme & { massing?: MassingPiece[] } };

interface Remain {
  shape: Shape;
  massing: MassingPiece;
}

// A composite piece may use a neutral envelope around a timber ground floor.
export function ruinFinish(piece: MassingPiece | undefined, culture: string) {
  const facing = piece?.volumes?.find(v => !v.minor && !v.base_m);
  return { wall: facing?.wall ?? piece?.wall ?? cultureHouseLook(culture).wall, tone: facing?.tone ?? piece?.tone, tint: facing?.tint ?? piece?.tint };
}

/** Keep the street-facing part of a building while the private rear rooms decay. */
function frontageSurvivor(shape: Shape, front: Point, fraction = 0.53): Surface {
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
  const rear = low + fraction * (high - low);
  return intersectionS(shape, [at(low - 1, -width - 1), at(rear, -width - 1), at(rear, width + 1), at(low - 1, width + 1)]).filter(piece => netPolygonArea(piece.outer, piece.holes) >= 1);
}

/** Gaps between stubs follow the inherited edges; open interiors and courtyards stay open. */
function wallStubs(shape: Shape, finish: ReturnType<typeof ruinFinish>, eave: number, rng: Rng): Remain[] {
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
            [rng.range(0, 0.09), rng.range(0.3, 0.5)],
            [rng.range(0.61, 0.74), rng.range(0.81, 1)],
          ]
        : [[0.19, 0.74]];
    for (const [from, to] of intervals) {
      const start = lerp(a, b, from);
      const end = lerp(a, b, to);
      const outlines = intersectionS(shape, [start, end, add(end, inward), add(start, inward)]);
      for (const stub of outlines) {
        const height = Math.min(eave, 14) * (index === 0 && !result.length ? rng.range(0.78, 0.97) : rng.range(0.13, 0.74));
        result.push({ shape: stub, massing: { floors: 1, eave_m: Math.max(0.25, height), rise_m: 0, roof: 'flat', ridges: [], cover: 'ruin', ...finish, openings: 'none' } });
      }
    }
  }
  return result;
}

function frontRoof(source: PlacedBuilding, piece: MassingPiece | undefined, width: number): MassingPiece {
  const wall = source.volumes[0];
  const eave = piece?.eave_m ?? wall?.wall_height_m ?? Math.min(4.5, 2.4 + width * 0.18);
  const rise = piece?.rise_m ?? wall?.roof_height_m ?? width * 0.22;
  return { floors: piece?.floors ?? Math.max(1, wall?.levels.length ?? 1), eave_m: eave, rise_m: rise, roof: rise > 0.1 ? 'hip' : 'flat', ridges: [], cover: piece?.cover ?? 'tile', ...ruinFinish(piece, source.culture.culture) };
}

// Keep the full footprint for placement and editing. Only one wing loses
// a rear section, with a much smaller loss than a historic partial ruin.
export function damagedWing(parts: readonly Remain[], entrance: Point | undefined, seed: string, culture: string) {
  const rng = new Rng(seed).fork('early-collapse');
  let index = -1,
    best = 0;
  parts.forEach(({ shape, massing }, i) => {
    if (massing.cover === 'ruin' || massing.yardFrame || massing.eave_m < 1.5) return;
    const score = netPolygonArea(shape.outer, shape.holes) * rng.range(0.55, 1);
    if (score > best) {
      index = i;
      best = score;
    }
  });
  if (index < 0) return;
  const { shape, massing: m } = parts[index];
  const front = entrance ?? shape.outer[0];
  const fraction = rng.range(0.71, 0.84);
  const clipped = frontageSurvivor(shape, front, fraction);
  const standing = clipped.length ? clipped : frontageSurvivor(shape, shape.outer[0], fraction);
  if (!standing.length) return;
  const finish = ruinFinish(m, culture);
  const stubs = differenceS(shape, standing).flatMap(end => wallStubs(end, finish, m.eave_m, rng));
  if (!stubs.length) return;
  // Do not reuse the original roof panels: they span the new breach.
  const surviving: Remain[] = standing.map(body => ({ shape: body, massing: { floors: m.floors, eave_m: m.eave_m, rise_m: m.rise_m, roof: m.rise_m > 0.1 ? 'hip' : 'flat', ridges: [], cover: m.cover, ...finish } }));
  return { index, remains: surviving.concat(stubs) };
}

/** The necropolis also contains maintained sanctuaries and occupied houses.
 * Reserve full collapse for disused properties and explicit ruin roles. */
export function necropolisCondition(culture: string, role: string, seed: string, occupied = false) {
  if (role.endsWith('.ruin')) return 'ruin';
  if (culture !== 'necropolis' || /^(open|garden|water|harbour|port|health)\.|cemetery|necropolis|infirmary|hospital|hospice|market/.test(role)) return;
  const roll = hash(seed + '/' + role + '/decay') / 0x100000000;
  const eligible = /^(dwelling|storage|funerary|rural|craft)(\.|$)|^mausoleum$/.test(role);
  if (!occupied && eligible && roll < 0.26) return 'ruin';
  if (roll < (eligible ? 0.57 : 0.22)) return 'neglected';
}

export function necropolisBuilding(b: HistoricBuilding): PlacedBuilding {
  const role = b.programme?.role;
  if (!role || b.historicalCondition || b.programme?.state || b.function === 'open_space' || role.endsWith('.ruin')) return b;
  const condition = necropolisCondition(b.culture.culture, role, b.id, b.domestic_units > 0 || !!b.programme?.landmark);
  if (!condition) return b;
  const pieces = readMassing(b.programme, b.footprint, b.id);
  if (!pieces || pieces.some(m => m.cover === 'ruin')) return b;
  if (condition === 'ruin') return townRuin(b, undefined, 'ruined');
  const parts = b.footprint.map((shape, i) => ({ shape, massing: pieces[i] }));
  const damage = damagedWing(parts, b.entrance, b.id, b.culture.culture);
  if (!damage) return b;
  parts.splice(damage.index, 1, ...damage.remains);
  // An early collapse does not evict residents or change a service's role.
  const result = { ...b, footprint: parts.map(p => p.shape), roof_footprint: parts.filter(p => p.massing.cover !== 'ruin').map(p => p.shape), programme: { ...b.programme, state: 'partial-ruin', massing: parts.map(p => p.massing) } };
  return result;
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
    const decay = new Rng(building.id + '/collapse/' + index);
    const eave = piece?.eave_m ?? building.volumes[index]?.wall_height_m ?? 3.2;
    const finish = ruinFinish(piece, building.culture.culture);
    for (const broken of survivor.length ? differenceS(shape, survivor) : [shape]) remains.push(...wallStubs(broken, finish, eave, decay));
  }
  if (!remains.length) {
    const shape = building.footprint[bestIndex];
    if (shape) remains.push({ shape, massing: { floors: 1, eave_m: 0.35, rise_m: 0, roof: 'flat', ridges: [], cover: 'ruin', ...ruinFinish(original?.[bestIndex], building.culture.culture), openings: 'none' } });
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
