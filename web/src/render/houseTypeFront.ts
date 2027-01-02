/** The street wall of a documented house (houseTypes.ts): its own doors, shops and windows in place of the generic ones, and
 * close up the work they are made of, as geometry: jetties on their joists and brackets, arches, string courses, eaves on
 * rafter tails, blind niches, portals, stalls, hoists and the signs of a trade. */
import type { PlacedBuilding } from '../../../rust/bridge/urbanArchitecture';
import type { RoofMesh } from './city3d/types';
import type { BuildingVector, OverviewVolume } from './urbanBuildingGeometry';
import { RecentCache } from './recentCache';
import { RoofBuilder } from './city3d/roofGeometry';
import { LIT_WINDOW, OPENING } from './city3d/materials';
import { hash } from './city3d/massing';
import { facadeOpenings } from './houseFronts';
import { frontTimber } from './houseFrontPaint';
import { buildHouseFront, type HouseFront } from './houseFrontKit';
import { ARCH, RISE, arc, arcade, arched, leans, revealOf, skin, spring, steppedBack, type Stretch, type Trim } from './houseTypeWall';
import { doorLeaf, doorsteps, shopBoards, shopfront, sign } from './houseTypeDoor';
import { onPiers } from './houseTypePiers';
import { townOf, type Party, type Town } from './houseNeighbours';
import { gable, niches } from './houseTypeGable';
import { freeWalls } from './houseTypeRear';
import { bench, surround, woodOf } from './houseTypeScreen';
import { atTheWall } from './houseUltraWall';
import { threshold } from './houseUltra';
import { HIGH_FLOOR, casement, dormer, planeOf, sideWindows, stackHead } from './houseTypeWindow';
import { balconies, garage } from './houseBalcony';
import { trim } from './houseTrim';
import { trimmings } from './houseTypeFine';
import { builtByTrades, houseLayout, houseRecord, sideLayouts, type ArchShape, type HouseLayout, type HouseRecord, type Opening } from './houseTypes';
import { houseKey } from './buildingPalette';
import { plasteredTimber } from './houseWallArt';

const oak = 'city3d:wall:wood@4f3b2b',
  board = 'city3d:wall:wood@6b5038',
  stone = 'city3d:wall:ashlar@c3b596',
  iron = 'city3d:detail:iron@3b3a39',
  rope = 'city3d:wall:wood@a08a5e';
/** Limewashes, and the older daub of a bay that was done again. */
const WASHES = ['e2dac6', 'd8c6a2', 'cbb79a', 'd6cdbd', 'c6b18c', 'd9cbb8'].map(c => 'city3d:wall:plaster@' + c);
const SHUTTERS = ['6b5038', '5d6e58', '7a4c3e', '566468', '8b704d', '4b4a3c'].map(c => 'city3d:detail:shutter@' + c);

interface Street {
  layout: HouseLayout;
  /** Middle of the wall, its direction, and the way out of the house. */
  x: number;
  y: number;
  ux: number;
  uy: number;
  nx: number;
  ny: number;
  z: number;
  /** Walls that stand on the street, lowest first. */
  walls: OverviewVolume[];
  /** Whether a point of a wall stands in its face. */
  on(px: number, py: number): boolean;
}
/** The wall of a layout among the volumes of its house, which stands behind it. */
function streetAt(layout: HouseLayout, volumes: readonly OverviewVolume[]): Street | undefined {
  const [ax, ay, bx, by] = layout.record.edge,
    ux = (bx - ax) / layout.width,
    uy = (by - ay) / layout.width,
    x = (ax + bx) / 2,
    y = (ay + by) / 2,
    over = (px: number, py: number) => (px - x) * uy - (py - y) * ux,
    on = (px: number, py: number) => Math.abs((px - x) * ux + (py - y) * uy) < layout.width / 2 + 0.15 + layout.insets[0] && layout.insets.some(inset => Math.abs(Math.abs(over(px, py)) - inset) < 0.08),
    walls = volumes.filter(v => v.footprint[0].outer.filter(p => on(p.x, p.y)).length > 1).sort((a, b) => a.z_m - b.z_m);
  if (!walls.length) return;
  const way = walls.reduce((sum, v) => sum + v.footprint[0].outer.reduce((n, p) => n + over(p.x, p.y), 0), 0) > 0 ? -1 : 1;
  const [nx, ny] = [way * uy, -way * ux],
    skew: [number, number] = [0, 0],
    ring = walls[0].footprint[0].outer;
  ring.forEach((p, i) => {
    const q = [ring[(i + 1) % ring.length], ring[(i + ring.length - 1) % ring.length]].find(q => !on(q.x, q.y)),
      back = q ? (p.x - q.x) * nx + (p.y - q.y) * ny : 0;
    if (q && on(p.x, p.y) && back > 0.3 * Math.hypot(q.x - p.x, q.y - p.y)) skew[(p.x - x) * ux + (p.y - y) * uy < 0 ? 0 : 1] = ((q.x - p.x) * ux + (q.y - p.y) * uy) / back;
  });
  return { layout: { ...layout, skew }, x, y, ux, uy, nx, ny, z: walls[0].z_m, walls, on };
}
const streets = new RecentCache<PlacedBuilding, Street[]>();
/** The walls of a documented house on its streets, that of its door first; none for any other building. */
function streetsOf(building: PlacedBuilding): Street[] {
  const known = streets.get(building);
  if (known) return known;
  const found = houseRecord(building),
    culture = building.culture?.culture ?? '',
    layout = found && houseLayout(found.record, culture, houseKey(building)),
    all = (building.volumes as OverviewVolume[]).filter(v => v.role !== 'minor' && v.footprint.length),
    first =
      layout &&
      streetAt(
        layout,
        all.filter(v => v.id.startsWith(`${building.id}:city3d:${found.piece}:`)),
      ),
    out = first ? [first, ...sideLayouts(layout, culture, houseKey(building)).flatMap(side => streetAt(side, all) ?? [])] : [];
  streets.set(building, out);
  return out;
}

/** How close a house is drawn: from afar, as High draws it near the camera, with the trim of Extra (`houseTrim.ts`), or that of Ultra. */
export type Closeness = 0 | 1 | 2 | 3;
const trimAt = (close: Closeness): Trim => Math.max(0, close - 1) as Trim;
const houses = [0, 1, 2, 3].map(() => new RecentCache<PlacedBuilding, { town?: Town; beside?: string; typed: PlacedBuilding }>());
/** The building with the openings of its type on the street; itself when it has none. `close`: over 0, with the thickness of its street
 * wall, whose face `houseRelief` draws. */
export function typedHouse(building: PlacedBuilding, close: Closeness): PlacedBuilding {
  const cache = houses[close],
    town = townOf(building),
    known = cache.get(building);
  if (known && known.town === town) return known.typed;
  const beside = town?.beside(building);
  // Another edit of the town, nothing beside this house.
  if (known && known.beside === beside) {
    known.town = town;
    return known.typed;
  }
  const own = streetsOf(building);
  const typed = own.length
    ? {
        ...building,
        volumes: freeWalls(building.volumes as OverviewVolume[], own, hash(houseKey(building)) >>> 0, (building as { programme?: { party?: Party[] } }).programme?.party ?? town?.party(building, own[0].z) ?? []).map((free, i) => {
          // The streets know a volume as the town gave it.
          const v = (building.volumes as OverviewVolume[])[i],
            seed = hash(houseKey(building)) >>> 0,
            faces = own.filter(street => street.walls.includes(v)),
            open = faces.reduce((w, street) => reopened(w, v, street, seed, close), free),
            set = close && faces.length ? { ...open, levels: steppedBack(v, faces, trimAt(close)) } : open;
          const stood = own[0].layout.style.joinery === 'flush' ? onPiers(set) : set;
          if (!close) return plain(stood, own, bare(houseKey(building)), seed);
          return framed(v.role !== 'minor' ? sideWindows(stood, own[0].layout, seed) : stood, own, bare(houseKey(building)), close);
        }),
      }
    : building;
  cache.set(building, { town, beside, typed });
  return typed;
}

/** Seven timber houses in ten show their posts on every wall; the others are rendered over, like Lady Row in York. */
const bare = (id: string): boolean => (hash(id) >>> 4) % 10 < 7;
/** The timber house whose posts are rendered over, in the towns that plaster their timber: the shader draws none on its walls. */
export const renderedOver = (building: PlacedBuilding): boolean => {
  if (!building.volumes || !plasteredTimber.has(building.culture?.culture ?? '')) return false;
  return streetsOf(building).length ? !bare(houseKey(building)) : !building.volumes.some(v => frontTimber(v.id));
};
/** The limewash of dwelling `unit` of a timber house. */
const washOf = (seed: number, unit: number): string => WASHES[((seed >>> 5) + unit * (1 + (seed % 4))) % WASHES.length];
const framed = (v: OverviewVolume, own: readonly Street[], shown: boolean, close: Closeness): OverviewVolume =>
  shown && v.role !== 'minor' && v.materials.coating.startsWith('city3d:wall:timber') ? { ...v, bareFrame: { studs: own[0].layout.style.studs ?? 1.1, fronts: own.map(({ nx, ny }) => [nx, ny]), proud: close > 2 ? 0.05 : undefined } } : v;
/** From afar the same house keeps the limewash of its street wall and its stone footing, which `renders` and `wallFrame` draw close up. */
const plain = (v: OverviewVolume, own: readonly Street[], shown: boolean, seed: number): OverviewVolume => {
  if (v.role === 'minor' || !v.materials.coating.startsWith('city3d:wall:timber')) return v;
  const wash = own[0].layout.style.diele ? undefined : washOf(seed, 0);
  return { ...v, farWalls: { footing: shown, street: wash && (shown ? wash.replace(':plaster@', ':timber@') : wash), fronts: own.filter(street => street.walls.includes(v) || street.walls.some(w => w.id === v.id)).map(({ nx, ny }) => [nx, ny]) } };
};

/** A volume with the openings of one street wall in place of the plain ones. `v` is the volume as the town gave it. */
function reopened(drawn: OverviewVolume, v: OverviewVolume, street: Street, seed: number, close: Closeness): OverviewVolume {
  const { layout, x, y, ux, uy, nx, ny, z } = street,
    { levels, insets, openings } = layout,
    mesh = new RoofBuilder(),
    first = v === street.walls[0],
    last = v === street.walls[street.walls.length - 1],
    low = v.z_m - z,
    high = last ? Infinity : low + v.wall_height_m;
  const out = (px: number, py: number) => (px - x) * nx + (py - y) * ny;
  const gone = new Set(
    facadeOpenings(drawn)
      .filter(o => !layout.side || Math.abs((o.x - x) * ux + (o.y - y) * uy) < layout.width / 2)
      .filter(o => Math.abs(o.ux * ux + o.uy * uy) > 0.985 && insets.some(inset => Math.abs(out(o.x, o.y) + inset - 0.04) < 0.13))
      .map(o => `${o.x.toFixed(3)},${o.y.toFixed(3)},${o.bottom.toFixed(3)}`),
  );
  const source = drawn.roof_mesh;
  for (const face of source.faces) {
    if (gone.size && face.vertices.length === 4) {
      const [a, b] = face.vertices.map(i => source.vertices[i]);
      if (gone.has(`${((a.x + b.x) / 2).toFixed(3)},${((a.y + b.y) / 2).toFixed(3)},${a.z.toFixed(3)}`)) continue;
    }
    const start = mesh.vertices.length;
    mesh.vertices.push(...face.vertices.map(i => source.vertices[i]));
    mesh.faces.push({ ...face, vertices: face.vertices.map((_, i) => start + i) });
  }
  const point = (s: number, d: number, h: number) => ({ x: x + ux * s + nx * d, y: y + uy * s + ny * d, z: z + h });
  const normal: BuildingVector = [nx, ny, 0],
    // The vertices of a wall run anticlockwise seen from the street.
    turn = ux * ny - uy * nx > 0;
  const quad = (points: ReturnType<typeof point>[], material: string, entrance = false, framed = false, sheet = false) => {
    const start = mesh.vertices.length;
    mesh.vertices.push(...(turn ? [points[1], points[0], ...points.slice(2).reverse()] : points));
    mesh.faces.push({ vertices: points.map((_, i) => start + i), normal, material, kind: 'gable', ...(entrance ? { entrance: true as const } : {}), ...(framed ? { framed: true as const } : {}), ...(sheet ? { sheet: true as const } : {}) } as RoofMesh['faces'][number]);
  };
  const patch = (points: ReturnType<typeof point>[], [s, d, h]: [number, number, number], material: string) => {
    const [a, b, c] = points,
      n: BuildingVector = [(b.y - a.y) * (c.z - a.z) - (b.z - a.z) * (c.y - a.y), (b.z - a.z) * (c.x - a.x) - (b.x - a.x) * (c.z - a.z), (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)],
      way = n[0] * (ux * s + nx * d) + n[1] * (uy * s + ny * d) + n[2] * h < 0 ? -1 : 1,
      long = way * (Math.hypot(...n) || 1),
      start = mesh.vertices.length;
    mesh.vertices.push(...(way < 0 ? [...points].reverse() : points));
    mesh.faces.push({ vertices: points.map((_, i) => start + i), normal: n.map(k => k / long) as BuildingVector, material, kind: 'gable' } as RoofMesh['faces'][number]);
  };
  openings.forEach((o, i) => {
    if (o.bottom < low - 0.01 || o.bottom >= high - 0.01) return;
    if (o.behind !== undefined) dormer(o, layout, v.materials.coating, v.materials.cladding, patch, point);
    const recessed = close && o.floor < insets.length && !o.out,
      d = planeOf(o, layout) + (recessed ? -revealOf(v.materials.coating, trimAt(close)) : close && o.kind === 'window' ? 0.012 : 0.04),
      l = o.x - o.width / 2,
      r = o.x + o.width / 2,
      round = arched(o, layout),
      head = round ? spring(o) : o.top,
      foot = o.bottom || 0.02,
      material = o.kind === 'hatch' || o.kind === 'passage' || o.closed ? 'city3d:wall:wood@393126' : (Math.imul(seed ^ (i * 151 + 1), 2654435761) >>> 0) % 2 ? LIT_WINDOW : OPENING;
    quad(
      [point(l, d, foot), point(r, d, foot), point(r, d, head), point(l, d, head)],
      material,
      o.kind === 'door' || o.kind === 'portal',
      !!close && (o.kind === 'window' || o.kind === 'door' || o.kind === 'portal' || o.kind === 'passage'),
      !!close && o.kind === 'shop' && !o.boards && builtByTrades(layout.style),
    );
    if (!round) return;
    const rise = o.top - head;
    quad(
      Array.from({ length: ARCH + 1 }, (_, k) => {
        const [s, up] = arc(ARCH - k, o.arch);
        return point(o.x + (s * o.width) / 2, d, head + up * rise);
      }),
      material,
    );
  });
  // What hangs over the street has an underside.
  if (!first) {
    const floor = levels.findIndex(h => Math.abs(h - low) < 0.06),
      below = insets[floor - 1],
      own = insets[floor] ?? 0;
    if (floor > 0 && below > own + 0.01) {
      const start = mesh.vertices.length,
        half = layout.width / 2,
        [back, front] = [leans(layout, floor - 1), leans(layout, floor)];
      mesh.vertices.push(point(back[0] - half, -below, low), point(half + back[1], -below, low), point(half + front[1], -own, low), point(front[0] - half, -own, low));
      mesh.faces.push({ vertices: [0, 1, 2, 3].map(i => start + i), normal: [0, 0, -1], material: layout.record.walk ? v.materials.coating : board, kind: 'slab' });
    }
  }
  return { ...drawn, roof_mesh: mesh.mesh() };
}

type Relief = { volume: OverviewVolume; near: RoofMesh; fine: RoofMesh };
const reliefs = [0, 1, 2].map(() => new RecentCache<PlacedBuilding, Relief | null>());
/** The carpentry and masonry of the street wall. `fine`: the small parts of the highest detail. `trimmed`: with what Extra and Ultra add. */
export function houseRelief(building: PlacedBuilding, trimmed: Trim = 0): Relief | null {
  const cache = reliefs[trimmed],
    known = cache.get(building);
  if (known !== undefined) return known;
  const own = streetsOf(building);
  let relief = null;
  if (own.length) {
    const drawn = own.map(street => relieved(building, street, trimmed));
    relief = { volume: drawn[0].volume, near: joinedMesh(drawn.map(d => d.near)), fine: joinedMesh(drawn.map(d => d.fine)) };
  }
  cache.set(building, relief);
  return relief;
}
function joinedMesh(meshes: readonly RoofMesh[]): RoofMesh {
  if (meshes.length === 1) return meshes[0];
  const out = new RoofBuilder();
  for (const { vertices, faces } of meshes) {
    const start = out.vertices.length;
    for (const p of vertices) out.vertices.push(p);
    for (const face of faces) out.faces.push({ ...face, vertices: face.vertices.map(i => start + i) });
  }
  return out.mesh();
}
/** The ways the eaves of a house look whose rafters its street wall draws. */
export const drawnEaves = (building: PlacedBuilding): (readonly [number, number])[] => streetsOf(building).flatMap(({ layout, nx, ny }) => (layout.style.eaves && !layout.record.rise ? [[nx, ny] as const] : []));
export const hasGutters = (building: PlacedBuilding): boolean => !!streetsOf(building)[0]?.layout.style.gutter;
function relieved(building: PlacedBuilding, street: Street, trimmed: Trim): Relief {
  const { layout, x, y, nx, ny, z, walls } = street,
    top = walls[walls.length - 1],
    // The front kit runs its x the other way on half of the walls.
    way = street.ux * ny - street.uy * nx > 0 ? 1 : -1,
    depth = revealOf(top.materials.coating, trimmed),
    size = { width: layout.width, depth: 1, height: top.wall_height_m, floor: 0, seed: hash(houseKey(building)) >>> 0, wall: top.materials.coating, cover: top.materials.cladding };
  const draw = (parts: (g: Kit) => void) => buildHouseFront({ x, y, z, nx, ny }, size, g => parts(mirrored(g, way)));
  // The stacks are drawn once, with the first wall.
  const shaftAt = (px: number, py: number) => {
    const shaft = (building.volumes as OverviewVolume[]).find(v => v.role === 'minor' && !v.roof_height_m && v.footprint[0] && v.footprint[0].outer.every(p => Math.hypot(p.x - px, p.y - py) < 0.75));
    return shaft ? [{ at: [(px - x) * street.ux + (py - y) * street.uy, (px - x) * nx + (py - y) * ny] as const, z: shaft.z_m + shaft.wall_height_m - z, wall: shaft.materials.coating }] : [];
  };
  const heads = (layout.record.stacks ?? []).flatMap(p => shaftAt(...p)),
    holes = layout.record.hole ? shaftAt(...layout.record.hole) : [];
  const near = (g: Kit) => {
    work(g, layout, bare(houseKey(building)), depth, trimmed > 1);
    balconies(g, layout, trimmed > 0);
    garage(g, layout, depth);
    if (trimmed) trim(g, layout, depth);
    if (trimmed > 1) {
      threshold(g, layout);
      atTheWall(g, layout);
    }
    heads.forEach((s, k) => stackHead(g, layout, s.at, s.z, s.wall, k));
    // The dark of the hole inside its collar.
    for (const { at, z } of holes) g.box(at[0] - 0.27, at[0] + 0.27, at[1] - 0.27, at[1] + 0.27, z - 0.05, z + 0.006, 'city3d:detail:room@1d1a17');
    galleries(g, layout.record, (px, py) => [(px - x) * street.ux + (py - y) * street.uy, (px - x) * nx + (py - y) * ny]);
  };
  return { volume: top, near: draw(near), fine: draw(g => trimmings(g, layout, depth)) };
}

type Kit = Pick<HouseFront, 'box' | 'face' | 'beam' | 'post' | 'wall' | 'cover' | 'seed'>;
/** The kit with x running along the edge of the record. */
function mirrored(g: HouseFront, way: number): Kit {
  const p = ([x, y, z]: BuildingVector): BuildingVector => [way * x, y, z];
  return {
    wall: g.wall,
    cover: g.cover,
    seed: g.seed,
    box: (x0, x1, ...rest) => (way > 0 ? g.box(x0, x1, ...rest) : g.box(-x1, -x0, ...rest)),
    face: (points, material) => g.face((way > 0 ? points : [...points].reverse()).map(p), material),
    beam: (a, b, width, material) => g.beam(p(a), p(b), width, material),
    post: (x, ...rest) => g.post(way * x, ...rest),
  };
}
/** A band of masonry `thick` wide over an arch, standing `proud` of the wall at `d`. */
function archivolt(g: Kit, o: Opening, d: number, thick: number, proud: number, material: string, head = spring(o)): void {
  const rise = o.top - head,
    half = o.width / 2;
  const at = (k: number, grow: number, y: number): BuildingVector => {
    const [s, up] = arc(ARCH - k, o.arch);
    return [o.x + s * (half + grow), y, head + up * (rise + grow)];
  };
  for (let k = 0; k < ARCH; k++) {
    g.face([at(k, 0, d + proud), at(k + 1, 0, d + proud), at(k + 1, thick, d + proud), at(k, thick, d + proud)].reverse(), material);
    g.face([at(k, thick, d + proud), at(k + 1, thick, d + proud), at(k + 1, thick, d), at(k, thick, d)].reverse(), material);
  }
}
/** The arches between the posts of its galleries, on the street or round its court. `at`: along the street wall and out of it. */
function galleries(g: Kit, record: HouseRecord, at: (x: number, y: number) => [number, number]): void {
  for (const { shape, thick, bays, lines } of record.galleries ?? [])
    for (const [ax, ay, bx, by, floor, top] of lines) {
      const [a, b] = [at(ax, ay), at(bx, by)],
        long = Math.hypot(b[0] - a[0], b[1] - a[1]),
        [tx, ty] = [(b[0] - a[0]) / long, (b[1] - a[1]) / long],
        row: Kit = {
          ...g,
          face: (points, material) =>
            g.face(
              points.map(([s, d, z]): BuildingVector => [a[0] + tx * s - ty * d, a[1] + ty * s + tx * d, z]),
              material,
            ),
        },
        step = (long - thick) / bays,
        open = step - thick,
        base = Math.max(floor + 1.6, top - open * RISE[shape]);
      for (let i = 0; i < bays; i++) arcade(row, thick + i * step, thick + i * step + open, -thick / 2, thick / 2, base, top, g.wall, shape);
    }
}

/** The openings between the piers of the public walk under a house, along its street wall. */
const walkPier = (posts: boolean): number => (posts ? 0.28 : 0.5);
export const walkArches = ({ bays, width }: HouseLayout, posts: boolean, pier = walkPier(posts)): [number, number][] => Array.from({ length: bays }, (_, i) => [(i / bays - 0.5) * (width - pier) + pier / 2, ((i + 1) / bays - 0.5) * (width - pier) - pier / 2]);
/** `full`: doors and windows drawn as bodies, for Ultra. */
function work(g: Kit, h: HouseLayout, shown: boolean, depth: number, full: boolean): void {
  const { style, trade, record, levels, insets, width, bays, openings } = h,
    half = width / 2,
    floors = record.floors,
    eave = levels[floors],
    framed = g.wall.includes(':timber'),
    // Without dressed stone, rings and sills are of the wall itself.
    dressed = style.surround ? g.wall : stone,
    masonry = framed ? oak : dressed;
  const plane = (floor: number) => -(insets[floor] ?? 0);
  for (let k = 1; k < floors; k++) {
    const under = plane(k - 1),
      over = plane(k),
      z = levels[k];
    // A floor of concrete stands out over the street on nothing but its slab.
    if (style.joinery === 'flush' && !framed && over > under + 0.01) g.box(-half, half, under, over + 0.03, z - 0.2, z + 0.02, dressed);
    else if ((record.jetty || record.insets) && over > under + 0.01) {
      const [first, last] = leans(h, k - 1),
        // Of what runs from one wall to the other, the ends stay under the floor on both.
        place = (share: number, edge: number) => edge - half + Math.max(0, first) + share * (width - 2 * edge - Math.max(0, first) + Math.min(0, last));
      // Joists run out over the street; the sill of the next wall lies on their ends, brackets carry the posts.
      for (let n = Math.round(width / 0.55), i = 0; i <= n; i++) {
        const x = place(i / n, 0.1);
        g.box(x - 0.075, x + 0.075, under, over + 0.07, z - 0.19, z - 0.01, oak);
      }
      g.box(-half, half, over - 0.05, over + 0.06, z, z + 0.2, oak);
      g.box(first - half, half + last, under, under + 0.05, z - 0.42, z - 0.2, oak);
      for (let i = 0; i <= bays; i++) {
        const x = place(i / bays, 0.12);
        // Brackets are cut from crooked timber: they leave the post steeply and bend out under the sill.
        g.beam([x, under + 0.03, z - 1.15], [x, under + 0.14, z - 0.62], 0.17, oak);
        g.beam([x, under + 0.13, z - 0.66], [x, over + 0.02, z - 0.2], 0.17, oak);
      }
    } else if (style.course) g.box(-half, half, over, over + 0.08, z - 0.09, z + 0.07, dressed);
    else if (style.diele) g.box(-half, half, over, over + 0.06, z - 0.06, z + 0.06, g.wall);
  }
  if (record.walk) {
    // Carpentry carries a walk before any wall of wood; arches are for masonry.
    const posts = framed || g.wall.includes(':wood'),
      pier = walkPier(posts),
      head = levels[1],
      lift = RISE[style.arch ?? 'round'];
    for (const [left, right] of walkArches(h, posts)) {
      if (posts) {
        g.box(left, right, -0.28, 0, head - 0.3, head, oak);
        g.beam([left, -0.14, head - 0.95], [left + 0.6, -0.14, head - 0.3], 0.16, oak);
        g.beam([right, -0.14, head - 0.95], [right - 0.6, -0.14, head - 0.3], 0.16, oak);
      } else {
        const base = Math.max(1.9, head - (right - left) * lift - 0.35);
        arcade(g, left, right, -pier, 0.002, base, head, g.wall, style.arch);
        archivolt(g, { kind: 'passage', floor: 0, x: (left + right) / 2, width: right - left, bottom: 0, top: Math.min(base + (right - left) * lift, head - 0.25), arch: style.arch }, 0, 0.18, 0.05, dressed, base);
      }
    }
    if (!posts)
      for (let i = 0; i <= bays; i++) {
        const x = (i / bays - 0.5) * (width - pier),
          z = Math.max(1.9, head - ((width - pier) / bays - pier) * lift - 0.35);
        g.box(Math.max(-half, x - pier / 2 - 0.05), Math.min(half, x + pier / 2 + 0.05), -pier - 0.05, 0.06, z - 0.16, z, dressed);
        g.box(Math.max(-half, x - pier / 2 - 0.05), Math.min(half, x + pier / 2 + 0.05), -pier - 0.05, 0.06, 0, 0.28, dressed);
      }
  }
  renders(g, h, depth);
  openings.forEach((o, i) => {
    const d = planeOf(o, h),
      l = o.x - o.width / 2,
      r = o.x + o.width / 2;
    if (arched(o, h)) archivolt(g, o, d, o.kind === 'portal' ? 0.34 : 0.2, o.kind === 'portal' ? 0.12 : 0.07, style.diele && o.kind === 'window' ? g.wall : dressed);
    if (o.kind === 'portal') for (const x of [l - 0.34, r]) g.box(x, x + 0.34, d, d + 0.12, 0, spring(o), dressed);
    if (o.kind === 'passage' && framed) {
      for (const x of [l - 0.14, r]) g.box(x, x + 0.14, d, d + 0.07, 0, o.top, oak);
      g.box(l - 0.14, r + 0.14, d, d + 0.09, o.top, o.top + 0.2, oak);
    }
    if (o.boards) shopBoards(g, h, o, depth);
    else if (o.kind === 'shop' && builtByTrades(style)) shopfront(g, h, o, depth);
    else if (o.kind === 'shop') {
      if (o.bottom > 0) {
        // A stall board let down on the street, and the other half of the shutter raised over it.
        g.box(l, r, d, d + 0.55, o.bottom - 0.06, o.bottom, board);
        for (const x of [l + 0.12, r - 0.12]) g.beam([x, d + 0.03, o.bottom - 0.5], [x, d + 0.48, o.bottom - 0.07], 0.07, oak);
      } else g.box(l + 0.5, r, d - 0.02, d + 0.14, 0, 0.85, dressed);
      const z = Math.min(o.top + 0.06, levels[1] - 0.25),
        low = z - 0.3;
      if (!record.walk) {
        g.face(
          [
            [l - 0.1, d + 0.85, low],
            [r + 0.1, d + 0.85, low],
            [r + 0.1, d, z],
            [l - 0.1, d, z],
          ].reverse() as BuildingVector[],
          framed || style.filling ? board : g.cover,
        );
        g.face(
          [
            [l - 0.1, d + 0.85, low - 0.05],
            [r + 0.1, d + 0.85, low - 0.05],
            [r + 0.1, d, z - 0.05],
            [l - 0.1, d, z - 0.05],
          ],
          board,
        );
        g.box(l - 0.1, r + 0.1, d + 0.81, d + 0.86, low - 0.08, low, board);
        for (const x of [l, r]) g.beam([x, d + 0.02, low - 0.45], [x, d + 0.78, low - 0.04], 0.07, oak);
      }
    }
    // Nobody tells the frame of a window more than 25 m over the street: the painted one stays at the back of its reveal.
    if (o.kind === 'window' && o.floor > HIGH_FLOOR && o.floor < floors) g.box(l - 0.1, r + 0.1, d - depth, d + 0.07, o.bottom - 0.1, o.bottom, masonry);
    else if (o.kind === 'window') casement(g, h, o, i, o.floor < floors && !o.out ? depth : 0, SHUTTERS[(g.seed >>> 3) % SHUTTERS.length], full);
    if (style.surround && o.behind === undefined && !o.out && o.floor <= HIGH_FLOOR && (o.kind === 'window' || o.kind === 'door')) surround(g, h, o, depth);
    // Each household paints its own door.
    if (o.kind === 'door' || o.kind === 'portal') doorsteps(g, h, o);
    if (o.kind === 'door' || o.kind === 'portal' || o.kind === 'passage') doorLeaf(g, h, o, depth, style.filling ? woodOf(g.seed) : SHUTTERS[((g.seed >>> 2) + i * 3) % SHUTTERS.length], full);
  });
  if (style.bench) bench(g, h);
  if (h.stepped) niches(g, h, eave);
  if (record.oriel) oriel(g, record.oriel, levels);
  if (style.eaves && !record.rise) {
    // Tiles on boards over rafter tails.
    const e = style.eaves,
      z = eave + 0.02;
    g.face(
      [
        [-half, e, z - 0.16],
        [half, e, z - 0.16],
        [half, -0.02, z + 0.02],
        [-half, -0.02, z + 0.02],
      ].reverse() as BuildingVector[],
      g.cover,
    );
    g.face(
      [
        [-half, e, z - 0.2],
        [half, e, z - 0.2],
        [half, 0, z - 0.03],
        [-half, 0, z - 0.03],
      ],
      board,
    );
    g.box(-half, half, e - 0.03, e, z - 0.23, z - 0.15, g.cover);
    for (let n = Math.round(width / 0.6), i = 0; i <= n; i++) {
      const x = (i / n - 0.5) * (width - 0.16);
      g.beam([x, -0.02, z - 0.12], [x, e - 0.06, z - 0.27], 0.11, oak);
    }
  }
  if (framed && record.rise) {
    if (shown) gable(g, h, eave, record.rise);
    // Barge boards along the slopes, on the ends of the purlins.
    for (const side of [-1, 1]) {
      g.beam([side * (half + 0.02), 0.2, eave - 0.05], [0, 0.2, eave + record.rise + 0.02], 0.2, oak);
      for (const t of [0.05, 0.5]) g.box(side * half * (1 - t) - 0.08, side * half * (1 - t) + 0.08, 0, 0.24, eave + record.rise * t - 0.22, eave + record.rise * t - 0.06, oak);
    }
  }
  if (trade.loft || style.diele) hoist(g, h, eave);
  if (!h.side) sign(g, h);
}

/** What carries a room built out over the street: brackets from the wall, the joists and boards of its floor, and its corner posts. */
function oriel(g: Kit, [x, wide, out]: [number, number, number], levels: number[]): void {
  const [l, r] = [x - wide / 2, x + wide / 2],
    z = levels[1],
    eave = levels[levels.length - 1],
    n = Math.max(1, Math.round(wide / 1.3));
  g.face(
    [
      [l, 0, z - 0.02],
      [r, 0, z - 0.02],
      [r, out, z - 0.02],
      [l, out, z - 0.02],
    ],
    board,
  );
  for (let i = 0; i <= n; i++) {
    const s = l + 0.08 + (i / n) * (wide - 0.16);
    g.box(s - 0.07, s + 0.07, 0, out + 0.04, z - 0.18, z - 0.02, oak);
    g.beam([s, 0.03, z - 0.3 - 0.9 * out], [s, out - 0.06, z - 0.18], 0.13, oak);
  }
  for (const level of levels.slice(1, -1)) g.box(l - 0.02, r + 0.02, out - 0.02, out + 0.05, level, level + 0.16, oak);
  for (const s of [l, r - 0.1]) g.box(s, s + 0.1, out - 0.02, out + 0.03, z, eave, oak);
}

/** The face of the street wall, storey by storey. Between posts each dwelling of a row has its own limewash, behind the double post
 * of its party wall, and one bay was done again in most old houses. */
function renders(g: Kit, h: HouseLayout, depth: number): void {
  const { record, style, insets, levels, width, bays } = h,
    units = record.units ?? 1,
    framed = g.wall.includes(':timber'),
    washed = framed && !style.diele,
    wash = (u: number) => (washed ? washOf(g.seed, u) : g.wall),
    patch = washed && g.seed % 5 < 3 ? { floor: (g.seed >>> 7) % record.floors, bay: (g.seed >>> 9) % bays, material: WASHES[(g.seed >>> 11) % WASHES.length] } : undefined;
  for (let k = 0; k < record.floors; k++) {
    const marks = new Set(Array.from({ length: units + 1 }, (_, u) => (u / units - 0.5) * width)),
      bay = patch?.floor === k ? [(patch.bay / bays - 0.5) * width, ((patch.bay + 1) / bays - 0.5) * width] : undefined;
    bay?.forEach(x => marks.add(x));
    const at = [...marks].sort((a, b) => a - b).filter((x, i, all) => !i || x - all[i - 1] > 1e-6),
      stretches: Stretch[] = at.slice(1).map((to, i) => {
        const from = at[i],
          x = (from + to) / 2;
        return { from, to, material: bay && x > bay[0] && x < bay[1] ? patch!.material : wash(Math.min(units - 1, Math.floor((x / width + 0.5) * units))) };
      });
    skin(g, h, k, stretches, depth, framed ? oak : g.wall);
    for (let u = 1; framed && u < units; u++) {
      const x = (u / units - 0.5) * width,
        y = -(insets[k] ?? 0);
      for (const side of [-0.17, 0.03]) g.box(x + side, x + side + 0.14, y, y + 0.075, levels[k] + (k ? 0 : 0.34), levels[k + 1], oak);
    }
  }
}

/** A beam over the topmost hatch of the wall, with its pulley and rope. The small light of a store in the slope of the roof has none. */
function hoist(g: Kit, h: HouseLayout, eave: number): void {
  const hatch = h.openings.filter(o => o.kind === 'hatch' && (o.behind ?? 0) < 0.1).sort((a, b) => b.top - a.top)[0];
  if (!hatch) return;
  const z = Math.max(hatch.top + 0.25, h.record.rise ? eave + h.record.rise * 0.8 : 0);
  g.beam([hatch.x, -0.1, z], [hatch.x, 0.95, z], 0.16, oak);
  g.post(hatch.x, 0.85, z - 0.32, z - 0.1, 0.09, iron, 6);
  g.box(hatch.x - 0.015, hatch.x + 0.015, 0.84, 0.87, hatch.bottom - 0.3, z - 0.3, rope);
}
