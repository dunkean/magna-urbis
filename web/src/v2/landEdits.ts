/**
 * Land use changed by hand: a short list of edits in the recipe (`settings.landEdits`), each a shape the user moved,
 * retyped, removed or drew. The list is applied over the generated land use, so an unedited map is untouched and a new
 * generation of the land takes the edits again. The generated areas an edit cut stay with the layer (`replaced`): every
 * application starts from the generated land, whatever was edited before.
 */
import type { Farmstead, LandArea, LandKind, LandUseLayer, Polygon, Polyline, PolyH, Vec2, World } from '../gen/types';
import { tryDifference, tryIntersection } from '../gen/geo/bool';
import { changedBox, sameShape, windowed } from './ringWindow';
import { cutArea } from './sculpt/landStroke';
import { featureNameKey, pointKey } from '../gen/names/identity';
import { bbox, pointInShape, ringArea, urbanLayers } from './zoneLayers';
import { distToRing } from '../gen/geo/poly';
import type { EditRect } from './localEditRegion';

/** What a shape can become: the base kinds and the classes that look different on the map. */
export const LAND_TYPES = ['field', 'paddy', 'terrace', 'orchard', 'vineyard', 'olive', 'palm-garden', 'garden', 'market-garden', 'meadow', 'hay-meadow', 'pasture', 'commons', 'forest', 'marsh', 'reed'] as const;
export type LandType = (typeof LAND_TYPES)[number];
const PARENT: Partial<Record<LandType, LandKind>> = { paddy: 'field', terrace: 'field', vineyard: 'orchard', olive: 'orchard', 'palm-garden': 'orchard', 'market-garden': 'garden', 'hay-meadow': 'meadow', reed: 'marsh' };
export const landTypeOf = (area: Pick<LandArea, 'kind' | 'landClass'>): LandType => ((LAND_TYPES as readonly string[]).includes(area.landClass ?? '') ? (area.landClass as LandType) : area.kind);
export const kindOfType = (type: LandType): Pick<LandArea, 'kind' | 'landClass'> => (PARENT[type] ? { kind: PARENT[type]!, landClass: type } : { kind: type as LandKind });

export interface LandEdit {
  id: string;
  /** The map it was made on (`landEditsOn`): another seed or extent leaves it out. */
  on: string;
  /** The generated ground the edit replaces: free again under the new shape. */
  ground: PolyH[];
  /** The shape as drawn; water, towns and farm lots are cut out of it on the map. Absent: removed. */
  area?: LandArea;
  /** The ground is cleared of the shapes drawn before too (the brush that clears). */
  wipe?: boolean;
  /** A generated farm, known by its place: removed, or moved to `to` with its new way to the road. `own`: the
   * farm as generated, for a generation that draws the farms elsewhere (new towns and roads move them). */
  farm?: { at: Vec2; to?: Vec2; drive?: Polyline; own?: Farmstead };
}
export const landEditsOn = (world: Pick<World, 'seed' | 'mapSize'>): string => `${world.seed}:${Math.round(world.mapSize)}`;
/** The edits of this map. */
export const landEditsOf = (settings: { landEdits?: LandEdit[] }, world: Pick<World, 'seed' | 'mapSize'>): LandEdit[] => {
  const on = landEditsOn(world);
  return (settings.landEdits ?? []).filter(edit => edit.on === on);
};

const MAX_EDITS = 5000;
const MAX_POINTS = 500000;
const isPoint = (p: unknown): p is Vec2 => !!p && Number.isFinite((p as Vec2).x) && Number.isFinite((p as Vec2).y);
const isRing = (value: unknown): value is Polygon => Array.isArray(value) && value.length >= 3 && value.length <= MAX_POINTS && value.every(isPoint);
const isFarm = (own: Farmstead): boolean => !!own && isPoint(own.pos) && isRing(own.yard) && Array.isArray(own.buildings) && own.buildings.every(isRing) && (own.lot === undefined || isRing(own.lot));
export function validateLandEdits(value: unknown): asserts value is LandEdit[] {
  const wrong = (): never => {
    throw new Error('Invalid land edits.');
  };
  if (!Array.isArray(value) || value.length > MAX_EDITS) return wrong();
  for (const edit of value) {
    if (!edit || typeof edit.id !== 'string' || !/^land-\d{1,9}$/.test(edit.id) || typeof edit.on !== 'string' || !Array.isArray(edit.ground)) wrong();
    if (!edit.ground.every((g: PolyH) => g && isRing(g.outer) && Array.isArray(g.holes) && g.holes.every(isRing))) wrong();
    const { area, farm } = edit;
    if (farm !== undefined && !(isPoint(farm.at) && (farm.to === undefined || isPoint(farm.to)) && (farm.drive === undefined || (Array.isArray(farm.drive) && farm.drive.length <= MAX_POINTS && farm.drive.every(isPoint))) && (farm.own === undefined || isFarm(farm.own)))) wrong();
    if (
      area !== undefined &&
      (!isRing(area.poly) || !(LAND_TYPES as readonly string[]).includes(area.kind) || (area.holes !== undefined && !(Array.isArray(area.holes) && area.holes.every(isRing))) || (area.strips !== undefined && !(Array.isArray(area.strips) && area.strips.every(isRing))))
    )
      wrong();
  }
}

export function nextLandEditId(edits: readonly LandEdit[]): string {
  return `land-${1 + edits.reduce((n, e) => Math.max(n, Number(e.id.slice(5)) || 0), 0)}`;
}
const grid = (v: number): number => Math.round(v * 10) / 10;
export const roundRing = (ring: Polygon): Polygon => ring.map(p => ({ x: grid(p.x), y: grid(p.y) }));

/** Direction of the longest side: the way a field is ploughed and an orchard planted. */
function longestSide(ring: Polygon): number {
  let best = 0,
    angle = 0;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length],
      length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length > best) {
      best = length;
      angle = Math.atan2(b.y - a.y, b.x - a.x);
    }
  });
  return angle;
}
/** The strips of a holding over its new outline: the ones it had, continued at the same width and direction. */
export function stripsOver(ring: Polygon, angle: number, old: readonly Polygon[]): Polygon[] {
  const across = { x: -Math.sin(angle), y: Math.cos(angle) },
    along = { x: Math.cos(angle), y: Math.sin(angle) },
    span = (points: Polygon, d: Vec2): [number, number] => points.reduce<[number, number]>(([lo, hi], p) => [Math.min(lo, p.x * d.x + p.y * d.y), Math.max(hi, p.x * d.x + p.y * d.y)], [Infinity, -Infinity]);
  const widths = old
    .map(strip => span(strip, across))
    .map(([lo, hi]) => hi - lo)
    .sort((a, b) => a - b);
  const width = Math.max(2, widths[widths.length >> 1] ?? 0),
    [lo, hi] = span(ring, across),
    [from, to] = span(ring, along),
    phase = old.length ? span(old[0], across)[0] : lo,
    first = Math.floor((lo - phase) / width),
    last = Math.ceil((hi - phase) / width);
  if (last - first > 400) return [];
  const at = (u: number, v: number): Vec2 => ({ x: along.x * u + across.x * v, y: along.y * u + across.y * v }),
    out: Polygon[] = [];
  for (let k = first; k < last; k++) {
    const v0 = phase + k * width,
      v1 = v0 + width,
      // A band of the holding is the holding without the two sides of the band.
      below = { outer: [at(from - 9, lo - 9), at(to + 9, lo - 9), at(to + 9, v0), at(from - 9, v0)], holes: [] },
      above = { outer: [at(from - 9, v1), at(to + 9, v1), at(to + 9, hi + 9), at(from - 9, hi + 9)], holes: [] };
    const cuts = [...(v0 > lo ? [below] : []), ...(v1 < hi ? [above] : [])];
    const cut = cuts.length ? tryDifference({ outer: ring, holes: [] }, ...cuts) : { failed: false, pieces: [{ outer: ring, holes: [] }] };
    if (cut.failed) return [];
    for (const piece of cut.pieces) if (ringArea(piece.outer) > width * 2) out.push(piece.outer);
  }
  return out;
}
/** The area of a type over a ring; `from`: the area it replaces, whose rows, strips and crop carry on. */
export function areaOf(type: LandType, poly: Polygon, from?: LandArea, holes?: Polygon[]): LandArea {
  const { kind, landClass } = kindOfType(type),
    same = from && landTypeOf(from) === type ? from : undefined,
    area: LandArea = { kind, ...(landClass ? { landClass } : {}), poly, ...(holes?.length ? { holes } : {}) };
  if (from?.rank !== undefined) area.rank = from.rank;
  if (same?.nameKey) area.nameKey = same.nameKey;
  if (same?.stage) area.stage = same.stage;
  if (same?.cultivation) area.cultivation = same.cultivation;
  if (kind !== 'field' && kind !== 'orchard' && kind !== 'garden') return area;
  area.stripAngle = from?.stripAngle ?? longestSide(poly);
  if (same?.rowSpacing !== undefined) area.rowSpacing = same.rowSpacing;
  if (kind !== 'field') return area;
  if (same?.strips?.length) {
    const strips = same.poly === poly ? same.strips : stripsOver(poly, area.stripAngle, same.strips);
    if (strips.length) return { ...area, strips };
  }
  return { ...area, fieldLayout: 'parcel' };
}

/** A drawn field larger than this (m²) is worked as several parcels, of about this much ground each, as the generated ones. */
const PARCEL_GROUND = 14000,
  PARCEL = 9500,
  MOST_PARCELS = 400;
const parcelsOfArea = new WeakMap<LandArea, LandArea[]>();
/** The parcels of a field drawn by hand: cut in two again and again, never in the middle nor quite square, along lines that bend a
 * little; a large part may be ploughed another way than its neighbour. Each parcel has its own crop. One crop over a wide stroke made
 * a single flat stain, and even bands a chequerboard. The same area always gives the same parcels. */
export function fieldParcels(area: LandArea): LandArea[] {
  const groundOf = ({ outer, holes }: PolyH): number => ringArea(outer) - holes.reduce((sum, hole) => sum + ringArea(hole), 0),
    whole: PolyH = { outer: area.poly, holes: area.holes ?? [] },
    ground = groundOf(whole);
  if (area.kind !== 'field' || area.strips?.length || ground < PARCEL_GROUND) return [area];
  const known = parcelsOfArea.get(area);
  if (known) return known;
  const span = (points: Polygon, dx: number, dy: number): [number, number] => points.reduce<[number, number]>(([lo, hi], p) => [Math.min(lo, p.x * dx + p.y * dy), Math.max(hi, p.x * dx + p.y * dy)], [Infinity, -Infinity]),
    // Fixed to the ground: the parcels of a field do not depend on the edits made before it.
    chance = (a: number, b: number): number => {
      const h = Math.sin((a + area.poly[0].x) * 127.1 + (b + area.poly[0].y) * 311.7) * 43758.5453;
      return h - Math.floor(h);
    },
    usual = Math.max(PARCEL, ground / MOST_PARCELS),
    out: LandArea[] = [];
  /** `id`: the way of cuts that led to this part. False when it could not be cut. */
  function divide(part: PolyH, angle: number, id: number, depth: number): boolean {
    const size = groundOf(part),
      along = { x: Math.cos(angle), y: Math.sin(angle) },
      [u0, u1] = span(part.outer, along.x, along.y),
      [v0, v1] = span(part.outer, -along.y, along.x),
      [long, wide] = [u1 - u0, v1 - v0];
    if (depth > 14 || size < 0.3 * usual || (size < usual * 2 ** (1.7 * chance(id, 1) - 0.6) && long < 4.5 * wide && wide < 1.6 * long)) {
      if (size > 1) out.push({ ...area, stripAngle: angle, poly: part.outer, holes: part.holes.length ? part.holes : undefined, rank: 100000 + Math.floor(chance(id + 0.5, 0.25) * 100000) });
      return true;
    }
    // Across the rows once they are long, along them otherwise.
    const across = long > (1.7 + 1.4 * chance(id, 2)) * wide,
      [from, to, low, high] = across ? [u0, u1, v0 - 9, v1 + 9] : [v0, v1, u0 - 9, u1 + 9],
      bend = Math.min(7, 0.05 * (high - low)),
      at = (off: number, run: number): Vec2 => {
        const [u, v] = across ? [off, run] : [run, off];
        return { x: along.x * u - along.y * v, y: along.y * u + along.x * v };
      },
      cut = (go: number) => {
        const lean = 0.28 * (chance(id, 3 + go) - 0.5),
          place = from + (to - from) * (0.32 + 0.36 * chance(id, 4 + go)),
          away = Math.abs(lean) * (high - low) + (to - from) + 20,
          line = [0, 0.28, 0.6, 1].map((t, i) => {
            const run = low + (high - low) * t;
            return at(place + lean * (run - (low + high) / 2) + (i % 3 ? 2 * bend * (chance(id, 5 + i) - 0.5) : 0), run);
          });
        return [-1, 1].map(side => {
          const rim = [...line, at(place + side * away, high), at(place + side * away, low)];
          return tryIntersection(part, { outer: across === side > 0 ? rim : rim.reverse(), holes: [] });
        });
      };
    // Along a wavy edge a cut may leave scraps: another place is tried.
    let sides = cut(0);
    for (let go = 20; go < 120 && sides.some(side => side.pieces.some(piece => groundOf(piece) < 0.12 * usual)); go += 20) sides = cut(go);
    if (sides.some(side => side.failed)) return false;
    return sides.every((side, k) =>
      side.pieces.every((piece, i) => {
        const next = id * 2 + k + 0.13 * i,
          free = size > 5 * usual,
          turn = !free ? 0 : chance(next, 9) < 0.25 ? Math.PI / 2 : 0.7 * (chance(next, 10) - 0.5);
        return divide(piece, angle + turn, next, depth + 1);
      }),
    );
  }
  if (!divide(whole, area.stripAngle ?? longestSide(area.poly), 1, 0)) return [area];
  parcelsOfArea.set(area, out);
  return out;
}

const hashes = new WeakMap<LandEdit, number>();
/** An edit is replaced, never changed: a large wood is read once. */
function hashOf(edit: LandEdit): number {
  let h = hashes.get(edit);
  if (h !== undefined) return h;
  h = 2166136261;
  const text = JSON.stringify(edit);
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  hashes.set(edit, h);
  return h;
}
const signature = (edits: readonly LandEdit[]): string => `${edits.length}:${(edits.reduce((h, edit) => Math.imul(h ^ hashOf(edit), 16777619), 2166136261) >>> 0).toString(36)}`;
/** The land use as the generation left it. */
export function generatedAreas(landuse: LandUseLayer): LandArea[] {
  if (!landuse.replaced) return landuse.areas;
  const kept = landuse.areas.filter(area => !area.hand),
    out: LandArea[] = [];
  let k = 0;
  for (const { at, area } of landuse.replaced) {
    while (out.length < at && k < kept.length) out.push(kept[k++]);
    out.push(area);
  }
  while (k < kept.length) out.push(kept[k++]);
  return out;
}
const sameFarm = (farm: Farmstead, at: Vec2): boolean => Math.hypot(farm.pos.x - at.x, farm.pos.y - at.y) < 1;
type Triple = number[];
/** The volumes of a farm building stand in map metres: every plan coordinate moves with it, heights stay. */
function movedMassing(piece: unknown, dx: number, dy: number): unknown {
  const flat = (values: Triple, stride: number): Triple => values.map((v, i) => (i % stride === 0 ? v + dx : i % stride === 1 ? v + dy : v)),
    ring = (points: Triple[]): Triple[] => points.map(p => flat(p, p.length)),
    faces = (list: (Triple | null)[]): (Triple | null)[] => list.map(face => face && flat(face, 3));
  const move = (value: Record<string, unknown>): Record<string, unknown> => {
    const out = { ...value };
    if (out.ring) out.ring = ring(out.ring as Triple[]);
    if (out.ridges) out.ridges = (out.ridges as Triple[]).map(line => flat(line, 2));
    for (const key of ['pans', 'gables', 'pan_snow_sources']) if (out[key]) out[key] = faces(out[key] as Triple[]);
    if (out.features) out.features = (out.features as Vec2[]).map(f => ({ ...f, x: f.x + dx, y: f.y + dy }));
    if (out.volumes) out.volumes = (out.volumes as Record<string, unknown>[]).map(move);
    const footing = out.footing as { terrace?: { ring: Triple[] } } | undefined;
    if (footing?.terrace) out.footing = { ...footing, terrace: { ...footing.terrace, ring: ring(footing.terrace.ring) } };
    return out;
  };
  return move(piece as Record<string, unknown>);
}
export function movedFarm(farm: Farmstead, to: Vec2, drive: Polyline = []): Farmstead {
  const dx = to.x - farm.pos.x,
    dy = to.y - farm.pos.y,
    at = <T extends Vec2>(p: T): T => ({ ...p, x: p.x + dx, y: p.y + dy }),
    ring = (points: Vec2[]): Vec2[] => points.map(at);
  return {
    ...farm,
    // It keeps the name of the place it was generated at.
    nameKey: farm.nameKey ?? featureNameKey({ ...farm }, 'farm', pointKey(farm.pos)),
    pos: at(farm.pos),
    buildings: farm.buildings.map(ring),
    yard: ring(farm.yard),
    drive,
    ...(farm.lot ? { lot: ring(farm.lot) } : {}),
    ...(farm.parts ? { parts: farm.parts.map(part => ({ ...part, poly: ring(part.poly), ...(part.massing ? { massing: part.massing.map(piece => movedMassing(piece, dx, dy)) } : {}) })) } : {}),
    ...(farm.plots ? { plots: farm.plots.map(plot => ({ ...plot, poly: ring(plot.poly) })) } : {}),
    ...(farm.walls ? { walls: farm.walls.map(ring) } : {}),
    ...(farm.trees ? { trees: farm.trees.map(at) } : {}),
    ...(farm.gate ? { gate: at(farm.gate) } : {}),
    ...(farm.entry ? { entry: at(farm.entry) } : {}),
  };
}
/** The farm as generated, for one already moved too. */
export const generatedFarm = (world: World, at: Vec2): Farmstead | undefined => [...(world.landuse?.farmsReplaced ?? []), ...(world.landuse?.farmsteads.filter(farm => !farm.hand) ?? [])].find(farm => sameFarm(farm, at));
/** The farms of the generation with the edits of farms applied; the same list when none is edited. */
function editedFarms(landuse: LandUseLayer, edits: readonly LandEdit[]): Pick<LandUseLayer, 'farmsteads' | 'farmsReplaced'> {
  const generated = landuse.farmsReplaced ? [...landuse.farmsteads.filter(farm => !farm.hand), ...landuse.farmsReplaced] : landuse.farmsteads,
    farms = edits.filter(edit => edit.farm);
  if (!farms.length) return { farmsteads: generated };
  const replaced: Farmstead[] = [],
    found = new Set<LandEdit>(),
    put = (farm: Farmstead, edit: LandEdit): Farmstead => ({ ...movedFarm(farm, edit.farm!.to!, edit.farm!.drive), hand: edit.id });
  let farmsteads = generated.flatMap(farm => {
    const edit = farms.find(({ farm: moved }) => sameFarm(farm, moved!.at));
    if (!edit) return [farm];
    found.add(edit);
    replaced.push(farm);
    return edit.farm!.to ? [put(farm, edit)] : [];
  });
  const kept = farms.flatMap(edit => (!found.has(edit) && edit.farm!.to && edit.farm!.own ? [put(edit.farm!.own, edit)] : []));
  if (kept.length) {
    // The farms drawn there meanwhile give way.
    const boxes = kept.map(farm => bbox(farm.lot ?? farm.yard));
    farmsteads = farmsteads.filter(farm => {
      const free = !!farm.hand || !boxes.some(box => meet(box, bbox(farm.lot ?? farm.yard)));
      if (!free) replaced.push(farm);
      return free;
    });
    farmsteads.push(...kept);
  }
  return { farmsteads, ...(replaced.length ? { farmsReplaced: replaced } : {}) };
}
const CROPPED = new Set<LandKind>(['field', 'orchard', 'garden']);
function ranked(areas: readonly LandArea[]): LandArea[] {
  let rank = 0;
  return areas.map(area => (CROPPED.has(area.kind) ? (area.rank === undefined ? { ...area, rank: rank++ } : (rank++, area)) : area));
}
type Box = readonly [number, number, number, number];
const meet = (a: Box, b: Box): boolean => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];
/** Water, towns and farm lots a drawn shape leaves out. */
function obstacles(world: World): { shape: PolyH; box: Box }[] {
  const out: PolyH[] = [];
  for (const { urban } of urbanLayers(world)) out.push(...(urban.footprintH?.length ? urban.footprintH : (urban.footprint ?? []).map(outer => ({ outer, holes: [] }))));
  for (const outer of world.landuse?.reserve ?? []) out.push({ outer, holes: [] });
  for (const farm of world.landuse?.farmsteads ?? []) {
    const outer = farm.lot ?? farm.yard;
    if (outer?.length > 2) out.push({ outer, holes: [] });
  }
  const water = world.terrain.waterGeometry;
  if (water?.length) for (const [outer, ...holes] of water) out.push({ outer, holes });
  else out.push(...world.terrain.lakes.map(outer => ({ outer, holes: [] })), ...world.terrain.coastline.map(outer => ({ outer, holes: world.terrain.islands ?? [] })));
  return out.filter(shape => shape.outer?.length > 2).map(shape => ({ shape, box: bbox(shape.outer) }));
}

/** The area without the shapes; the same one when they only touch it. Its strips stay where they were, in their order. */
function cutHolding(area: LandArea, shapes: { shape: PolyH; box: Box }[]): LandArea[] {
  const box = bbox(area.poly),
    near = shapes.filter(shape => meet(shape.box, box));
  if (!near.length) return [area];
  // The generated ground of an edit is this very area.
  if (near.some(({ shape }) => sameShape(shape, { outer: area.poly, holes: area.holes ?? [] }))) return [];
  const pieces = cutArea(area, near).filter(piece => piece === area || ringArea(piece.poly) > 1),
    size = (a: LandArea): number => ringArea(a.poly) - (a.holes ?? []).reduce((sum, hole) => sum + ringArea(hole), 0);
  if (pieces.reduce((sum, piece) => sum + size(piece), 0) > size(area) - 1) return [area];
  if (!area.strips?.length || pieces.length !== 1) return pieces;
  const strips = area.strips.flatMap(strip => {
    const cut = tryDifference(
      { outer: strip, holes: [] },
      ...near.flatMap(({ shape }) => {
        const part = windowed(shape, box);
        return part ? [part === 'covers' ? shape : part] : [];
      }),
    );
    if (cut.failed) return [strip];
    // A strip wholly gone leaves an empty one: the crops go by their order.
    return cut.pieces.length ? cut.pieces.slice(0, 1).map(piece => piece.outer) : [[strip[0], strip[0], strip[0]]];
  });
  const { fieldLayout: _layout, ...piece } = pieces[0];
  return [{ ...piece, ...(area.fieldLayout ? { fieldLayout: area.fieldLayout } : {}), strips }];
}

type Boxed = { shape: PolyH; box: Box };
const boxed = (shapes: readonly PolyH[]): Boxed[] => shapes.map(shape => ({ shape, box: bbox(shape.outer) }));
/** The part of the shapes inside a box. */
function within(shapes: readonly Boxed[], [x0, y0, x1, y1]: Box): Boxed[] {
  const frame: PolyH = {
    outer: [
      { x: x0, y: y0 },
      { x: x1, y: y0 },
      { x: x1, y: y1 },
      { x: x0, y: y1 },
    ],
    holes: [],
  };
  return shapes.flatMap(one => {
    const part = meet(one.box, [x0, y0, x1, y1]) ? windowed(one.shape, [x0, y0, x1, y1]) : undefined;
    if (!part) return [];
    if (part === 'covers') return boxed([frame]);
    const { pieces, failed } = tryIntersection(part, frame);
    return failed ? [one] : boxed(pieces);
  });
}
/** Whether one shape lies in the other by more than a common side drawn twice (3 m), read at some of their points. */
function overlapping(area: LandArea, { shape, box }: Boxed): boolean {
  const own = bbox(area.poly),
    part = meet(box, own) ? windowed(shape, own) : undefined;
  if (!part) return false;
  if (part === 'covers') return true;
  const deep = (points: Polygon, { outer, holes }: PolyH): boolean => {
    const step = Math.ceil(points.length / 48);
    return points.some((p, i) => i % step === 0 && pointInShape(p, outer, holes) && [outer, ...holes].every(ring => distToRing(ring, p) > 3));
  };
  return (
    deep(area.poly, part) ||
    deep(
      part.outer.filter(p => p.x > own[0] && p.x < own[2] && p.y > own[1] && p.y < own[3]),
      { outer: area.poly, holes: area.holes ?? [] },
    )
  );
}

/** The land use with exactly these edits; the same layer when it already carries them. */
export function withLandEdits(world: World, edits: readonly LandEdit[]): World {
  const landuse = world.landuse;
  if (!landuse || (!edits.length && !landuse.replaced)) return world;
  const generated = generatedAreas(landuse),
    { replaced: _replaced, edits: _edits, farmsReplaced: _farms, ...rest } = landuse,
    layer = { ...rest, ...editedFarms(landuse, edits) };
  if (!edits.length) return { ...world, landuse: { ...layer, areas: generated } };
  const base = ranked(generated),
    blocked = obstacles({ ...world, landuse: { ...landuse, farmsteads: layer.farmsteads } });
  let current = base.map((area, at) => ({ at, list: [area] })),
    drawn: LandArea[] = [];
  const lots = layer.farmsteads.flatMap(farm => (farm.hand ? [{ outer: farm.lot ?? farm.yard, holes: [] }] : [])).map(shape => ({ shape, box: bbox(shape.outer) }));
  if (lots.length)
    current = current.map(entry => {
      const list = cutHolding(entry.list[0], lots);
      return list.length === 1 && list[0] === entry.list[0] ? entry : { at: entry.at, list };
    });
  for (const edit of edits) {
    // A generated shape already fits its neighbours and the water: only the ground it gained is cut.
    const [from] = edit.ground,
      own = edit.ground.length === 1 && !edit.wipe ? base.findIndex(one => one.poly.length === from.outer.length && sameShape(from, { outer: one.poly, holes: one.holes ?? [] })) : -1,
      gained = own >= 0 && edit.area ? changedBox(from.outer, edit.area.poly) : undefined;
    const pieces = edit.area ? (own < 0 ? fieldParcels(edit.area).flatMap(area => cutArea(area, blocked)) : cutArea(edit.area, gained ? within(blocked, gained) : [])) : [],
      over = boxed(edit.area ? [{ outer: edit.area.poly, holes: edit.area.holes ?? [] }] : edit.wipe ? edit.ground : []),
      // The ground an edit frees is generated ground: a shape drawn there since stays.
      cleared = [...boxed(edit.ground), ...over],
      gain = gained ? within(over, gained) : [];
    const without = (area: LandArea, shapes: typeof over): LandArea[] => cutHolding(area, shapes),
      cut = (area: LandArea): LandArea[] => without(area, own < 0 || cleared.some(shape => overlapping(area, shape)) ? cleared : gain);
    current = current.map(entry => {
      const list = entry.at === own ? [] : entry.list.flatMap(cut);
      return list.length === entry.list.length && list.every((piece, i) => piece === entry.list[i]) ? entry : { at: entry.at, list };
    });
    drawn = drawn.flatMap(area => without(area, over));
    drawn.push(...pieces.filter(piece => ringArea(piece.poly) > 1).map(piece => ({ ...piece, hand: edit.id })));
  }
  const replaced: { at: number; area: LandArea }[] = [],
    areas: LandArea[] = [];
  for (const { at, list } of current) {
    if (list.length === 1 && list[0] === base[at]) {
      areas.push(list[0]);
      continue;
    }
    replaced.push({ at, area: base[at] });
    areas.push(...list.map(piece => ({ ...piece, hand: 'cut' })));
  }
  return { ...world, landuse: { ...layer, areas: [...areas, ...drawn], replaced, edits: signature(edits) } };
}

/** The generation made the land again, or a project brought another land use: the edits are missing. */
export const landEditsMissing = (world: World, edits: readonly LandEdit[]): boolean => !!world.landuse && (world.landuse.edits ?? '') !== (edits.length ? signature(edits) : '');

/** The box of the ground an edit changed. */
export function editBox(...edits: (LandEdit | undefined)[]): EditRect | undefined {
  const rings = edits.flatMap(edit => (edit ? [...edit.ground.map(g => g.outer), ...(edit.area ? [edit.area.poly] : [])] : []));
  if (!rings.length) return undefined;
  const boxes = rings.map(bbox);
  return { x0: Math.min(...boxes.map(b => b[0])), y0: Math.min(...boxes.map(b => b[1])), x1: Math.max(...boxes.map(b => b[2])), y1: Math.max(...boxes.map(b => b[3])) };
}
