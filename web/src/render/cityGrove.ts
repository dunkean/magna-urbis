/** Town grove (cityGrove): the grove that grows between the buildings of a forest culture, and the timber walkways that link
 * its tree platforms (tree dwellings and giant trees). Display-only derivation from the layouts (blocks, streets)
 * and the placed buildings (footprints, tree-dwelling massing), shared by the 2D plan and the 3D city, deterministic
 * (positions hash on world coordinates and the layout key; no dependence on draw order). */
import type { Layout, Point, Shape } from '../../../rust/bridge/urban';
import type { ArchitectureVolume, PlacedBuilding } from '../../../rust/bridge/urbanArchitecture';
import type { MaterialSlots } from '../../../rust/bridge/housesContract';
import { pieceVolumes, readMassing } from './cityMassing';
import type { Box, CityBuildings, CityParcel } from './city/model/contract';
import { CITY_EDIT_CELL, cellsInRects, cellCandidates, cellBox, type CellRect } from './city/gl/pages';
import type { TreeDwelling } from './cityTrees';
import { roofPlaneLight } from './roofPlaneLight';
import { mapCrownSeason, mapGroundSnow, mapSeasonKey } from './seasonPalette';
import { GROVE_BLOCK, GROVE_STRIDE, GROVE_TRUNK_COLOR, type GroveBlock, type GroveInstances } from './city3d/groveInstances';
import { lazyRoof } from './city3d/packedRoof';
import type { TreeSite } from './paintedTrees';
import type { OverviewVolume } from './urbanBuildingGeometry';
import { pointInRing, smoothstep } from './util';

/** Culture data: trunk spacing of the grove between the buildings (m), share of giant trees carrying a platform,
 * longest walkway span (m), share of the grid kept (clearings). A culture absent here grows no town grove. */
const TOWN_CANOPY: Readonly<Record<string, { spacing: number; giants: number; span: number; keep: number }>> = { elven: { spacing: 9.5, giants: 0.22, span: 32, keep: 0.86 } };
const DEFAULT_SPAN = 30;

interface CanopyLobe {
  x: number;
  y: number;
  r: number;
  z: number;
  tone: number;
}
export interface CanopyTree {
  x: number;
  y: number;
  /** Crown radius (m). */ r: number;
  /** Trunk height under the crown (m). */ h: number;
  trunk: number;
  seed: number;
  lobes: CanopyLobe[];
  /** Who planted it and where (the painted tree families, paintedTrees.ts). */
  culture: string;
  site: TreeSite;
  /** Platform deck above the ground (m), radius (m); giants and tree dwellings. */ deck?: number;
  deckR?: number;
  dwelling?: boolean;
}
interface CanopyWalkway {
  a: Point;
  b: Point;
  /** Deck heights above the local ground at a and b (m). */ za: number;
  zb: number;
}
interface CanopyStair {
  x: number;
  y: number;
  /** Radius of the spiral around the trunk (m). */ r: number;
  trunk: number;
  z: number;
}
export interface CityCanopy {
  trees: CanopyTree[];
  dwellings: CanopyTree[];
  walkways: CanopyWalkway[];
  stairs: CanopyStair[];
  /** Mean ground altitude of the buildings (m): snow line of the crowns. */ altitude: number;
}

const EMPTY: CityCanopy = { trees: [], dwellings: [], walkways: [], stairs: [], altitude: 0 };
function hash2(x: number, y: number, salt: number): number {
  let h = Math.imul(Math.round(x * 8) | 0, 0x27d4eb2d) ^ Math.imul(Math.round(y * 8) | 0, 0x165667b1) ^ Math.imul(salt | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function hashText(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}
function edgeDistance(ring: readonly Point[], x: number, y: number): number {
  let d = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[j],
      b = ring[i],
      dx = b.x - a.x,
      dy = b.y - a.y,
      l = dx * dx + dy * dy;
    const t = l > 0 ? Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / l)) : 0;
    d = Math.min(d, Math.hypot(a.x + dx * t - x, a.y + dy * t - y));
  }
  return d;
}
function segmentsCross(a: Point, b: Point, c: Point, d: Point): boolean {
  const o = (p: Point, q: Point, r: Point): number => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
}
const segmentPointDistance = (a: Point, b: Point, p: Point): number => {
  const dx = b.x - a.x,
    dy = b.y - a.y,
    l = dx * dx + dy * dy,
    t = l > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l)) : 0;
  return Math.hypot(a.x + dx * t - p.x, a.y + dy * t - p.y);
};

/** Bins of items by bounding box, on a square grid. */
class Bins<T> {
  private cells = new Map<number, T[]>();
  constructor(private size: number) {}
  private key(i: number, j: number): number {
    return (i + 32768) * 65536 + (j + 32768);
  }
  add(item: T, x0: number, y0: number, x1: number, y1: number): void {
    for (let i = Math.floor(x0 / this.size); i <= Math.floor(x1 / this.size); i++)
      for (let j = Math.floor(y0 / this.size); j <= Math.floor(y1 / this.size); j++) {
        const k = this.key(i, j);
        let c = this.cells.get(k);
        if (!c) this.cells.set(k, (c = []));
        c.push(item);
      }
  }
  near(x0: number, y0: number, x1: number, y1: number): Set<T> {
    const out = new Set<T>();
    for (let i = Math.floor(x0 / this.size); i <= Math.floor(x1 / this.size); i++) for (let j = Math.floor(y0 / this.size); j <= Math.floor(y1 / this.size); j++) for (const t of this.cells.get(this.key(i, j)) ?? []) out.add(t);
    return out;
  }
}

/** Irregular broadleaf crown: a dark lower layer, a body of lobes and a lit top, all from one seed. */
function lobesOf(x: number, y: number, r: number, h: number, seed: number): CanopyLobe[] {
  const out: CanopyLobe[] = [],
    n = 4 + Math.floor(hash2(x, y, seed + 1) * 3),
    phase = hash2(x, y, seed + 2) * Math.PI * 2;
  out.push({ x, y, r: r * 0.62, z: h + r * 0.35, tone: 0.45 });
  for (let i = 0; i < n; i++) {
    const a = phase + (i * Math.PI * 2) / n + (hash2(x, y, seed + 10 + i) - 0.5) * 0.9,
      d = r * (0.36 + 0.2 * hash2(x, y, seed + 20 + i));
    const lr = r * (0.42 + 0.16 * hash2(x, y, seed + 30 + i));
    out.push({ x: x + Math.cos(a) * d, y: y + Math.sin(a) * d, r: lr, z: h + r * (0.05 + 0.3 * hash2(x, y, seed + 40 + i)), tone: 0.2 + 0.4 * hash2(x, y, seed + 50 + i) });
  }
  const a = phase + 2.2;
  out.push({ x: x - r * 0.12 + Math.cos(a) * r * 0.1, y: y - r * 0.14 + Math.sin(a) * r * 0.1, r: r * 0.42, z: h + r * 0.75, tone: 1 });
  return out;
}

/** Tree dwellings of the placed buildings, as canopy trees (their crowns are the dwelling's own lobes). */
const dwellingCache = new WeakMap<PlacedBuilding, { tree: CanopyTree; culture: string }[]>();
function dwellingTrees(b: PlacedBuilding): { tree: CanopyTree; culture: string }[] {
  const out: { tree: CanopyTree; culture: string }[] = [];
  const hit = dwellingCache.get(b);
  if (hit) return hit;
  {
    const massing = readMassing((b as PlacedBuilding & { programme?: unknown }).programme, b.footprint, b.id);
    if (massing)
      b.footprint.forEach((shape, i) => {
        for (const v of massing[i] ? pieceVolumes(shape, massing[i]) : []) {
          const t: TreeDwelling | undefined = v.tree;
          if (!t) continue;
          const top = t.platforms.reduce<TreeDwelling['platforms'][number] | undefined>((best, p) => (!best || p.height > best.height ? p : best), undefined);
          const x = t.center.x,
            y = t.center.y;
          const culture = b.culture?.culture ?? '';
          out.push({
            culture,
            tree: {
              x,
              y,
              r: t.radius,
              h: t.height,
              trunk: t.trunkRadius,
              seed: hashText(b.id) + i,
              dwelling: true,
              culture,
              site: 'dwelling',
              lobes: t.crowns.map(c => ({ x: c.x, y: c.y, r: (c.rx + c.ry) / 2, z: c.z, tone: c.tone ?? 0.5 })),
              deck: top ? top.height + 0.22 : undefined,
              deckR: top?.radius,
            },
          });
        }
      });
  }
  dwellingCache.set(b, out);
  return out;
}

const CACHE = new WeakMap<object, WeakMap<object, CityCanopy>>();

/** The parcel uses that grow trees: the site, the chance that a parcel has any, and its crowns per 100 m² (at least
 * one, at most `most`). */
const PLANTED: Readonly<Record<string, { site: TreeSite; chance: number; per100: number; most: number }>> = {
  plot: { site: 'yard', chance: 0.85, per100: 0.25, most: 3 },
  garden: { site: 'yard', chance: 0.95, per100: 0.4, most: 4 },
  court: { site: 'court', chance: 0.95, per100: 0.2, most: 2 },
  common: { site: 'park', chance: 0.9, per100: 0.5, most: 14 },
  place: { site: 'square', chance: 0.5, per100: 0.12, most: 6 },
};
const ringArea = (ring: readonly Point[]): number => Math.abs(ring.reduce((sum, p, i) => sum + p.x * ring[(i + 1) % ring.length].y - ring[(i + 1) % ring.length].x * p.y, 0)) / 2;

interface YardGrove {
  use: string;
  culture: string;
  trees: readonly CanopyTree[];
}
type YardBuilding = Pick<PlacedBuilding, 'footprint' | 'roof_footprint'>;
interface YardGroves {
  scale: number;
  buildings: ReadonlySet<YardBuilding>;
  /** The trees of each planted lot, by its shape: an edit gives back the shapes it left alone. */
  lots: WeakMap<CityParcel['shape'], YardGrove>;
}
/** The last yard trees made round each building. */
const yardGroves = new WeakMap<YardBuilding, YardGroves[]>();
type Bounds = readonly [number, number, number, number];
const ringBounds = (ring: readonly Point[]): Bounds => {
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (const p of ring) {
    if (p.x < x0) x0 = p.x;
    if (p.x > x1) x1 = p.x;
    if (p.y < y0) y0 = p.y;
    if (p.y > y1) y1 = p.y;
  }
  return [x0, y0, x1, y1];
};
const roofsOf = (b: YardBuilding): readonly Shape[] => (b.roof_footprint.length ? b.roof_footprint : b.footprint);
const boundsMeet = (a: Bounds, b: Bounds, reach: number): boolean => a[0] - reach <= b[2] && b[0] - reach <= a[2] && a[1] - reach <= b[3] && b[1] - reach <= a[3];

/** Yard, park and square crowns rooted in open space within the retained parcels, with the culture of their layout. The
 * trees of a lot depend on its shape and the roofs over it: after an edit, the lots no changed roof reaches keep theirs. */
export function* yardCanopySteps(parcels: readonly CityParcel[], buildings: readonly Pick<PlacedBuilding, 'footprint' | 'roof_footprint'>[], radiusScale: number, layouts: readonly Pick<Layout, 'culture'>[]): Generator<void, CanopyTree[]> {
  // A crown (1.36 to 2.15 m, times the scale) stands clear of the roofs around it.
  const reach = 2.15 * Math.max(1, radiusScale) + 0.28;
  let held: YardGroves | undefined;
  for (let i = 0; !held && i < buildings.length; i++) held = yardGroves.get(buildings[i])?.find(groves => groves.scale === radiusScale);
  const now = new Set<YardBuilding>(buildings),
    changed: Bounds[] = [];
  if (held) for (const list of [buildings.filter(b => !held.buildings.has(b)), [...held.buildings].filter(b => !now.has(b))]) for (const b of list) for (const shape of roofsOf(b)) changed.push(ringBounds(shape.outer));
  const lots: YardGroves['lots'] = new WeakMap(),
    groves: (readonly CanopyTree[])[] = [],
    todo: { at: number; parcel: CityParcel; box: Bounds; culture: string }[] = [];
  for (const parcel of parcels) {
    const { shape, use, layout } = parcel;
    if (shape.outer.length < 3 || !PLANTED[use]) continue;
    const culture = layouts[layout]?.culture ?? '',
      was = held?.lots.get(shape),
      box = ringBounds(shape.outer);
    if (was && was.use === use && was.culture === culture && !changed.some(roof => boundsMeet(box, roof, reach))) {
      groves.push(was.trees);
      lots.set(shape, was);
    } else {
      todo.push({ at: groves.length, parcel, box, culture });
      groves.push([]);
    }
  }
  const roofs = new Bins<Shape>(16);
  if (todo.length) {
    const area = todo.reduce<Bounds>((all, { box }) => [Math.min(all[0], box[0]), Math.min(all[1], box[1]), Math.max(all[2], box[2]), Math.max(all[3], box[3])], [Infinity, Infinity, -Infinity, -Infinity]);
    for (let i = 0; i < buildings.length; i++) {
      if (i > 0 && i % 128 === 0) yield;
      for (const shape of roofsOf(buildings[i])) {
        if (shape.outer.length < 3) continue;
        const box = ringBounds(shape.outer);
        if (boundsMeet(area, box, reach)) roofs.add(shape, ...box);
      }
    }
  }
  for (let i = 0; i < todo.length; i++) {
    if (i > 0 && i % 64 === 0) yield;
    const { at, parcel, box, culture } = todo[i],
      trees = yardLotTrees(parcel, box, culture, radiusScale, roofs);
    groves[at] = trees;
    lots.set(parcel.shape, { use: parcel.use, culture, trees });
  }
  const made: YardGroves = { scale: radiusScale, buildings: now, lots };
  for (const b of buildings) yardGroves.set(b, [made, ...(yardGroves.get(b) ?? []).filter(groves => groves.scale !== radiusScale).slice(0, 1)]);
  return groves.flat();
}

function yardLotTrees({ shape: { outer, holes }, id, use }: CityParcel, [x0, y0, x1, y1]: Bounds, culture: string, radiusScale: number, roofs: Bins<Shape>): CanopyTree[] {
  const trees: CanopyTree[] = [],
    planted = PLANTED[use],
    seed = id ? hashText(id) : Math.floor(hash2(x0, y0, 71) * 0xffffffff);
  if (hash2(x0, y0, seed) > planted.chance) return trees;
  const count = Math.max(1, Math.min(planted.most, Math.round((ringArea(outer) / 100) * planted.per100)));
  for (let k = 0; k < count; k++) {
    const salt = seed + 97 * k;
    const radius = 1.36 + 0.79 * hash2(x1, y1, salt + 2);
    let tree: CanopyTree | undefined;
    for (let attempt = 0; attempt < 10; attempt++) {
      const base = attempt < 6 ? radius : radius * 0.82;
      const wanted = base * radiusScale;
      const x = x0 + (x1 - x0) * hash2(x0, y0, salt + 4 + 2 * attempt);
      const y = y0 + (y1 - y0) * hash2(x0, y0, salt + 5 + 2 * attempt);
      if (!pointInRing(outer, x, y) || holes.some(hole => pointInRing(hole, x, y))) continue;
      let r = Math.min(wanted, edgeDistance(outer, x, y) / 0.82);
      for (const hole of holes) r = Math.min(r, edgeDistance(hole, x, y) / 0.84);
      // Crowns of one park touch at most, they never stack.
      for (let j = 0; j < trees.length; j++) r = Math.min(r, Math.hypot(trees[j].x - x, trees[j].y - y) - trees[j].r * 0.8);
      if (r < base) continue;
      const clear = r + 0.28;
      for (const shape of roofs.near(x - clear, y - clear, x + clear, y + clear)) {
        const hole = shape.holes.find(ring => pointInRing(ring, x, y));
        const distance = hole ? edgeDistance(hole, x, y) : pointInRing(shape.outer, x, y) ? 0 : edgeDistance(shape.outer, x, y);
        r = Math.min(r, distance - 0.28);
        if (r < base) break;
      }
      if (r < base) continue;
      // Keep the largest safe crown where a roof or parcel edge limits the requested size.
      if (!tree || r > tree.r) tree = { x, y, r, h: 1.05 + base * 0.73, trunk: 0.16, seed: salt >>> 0, lobes: [], culture, site: planted.site };
      if (r === wanted) break;
    }
    if (tree) trees.push(tree);
  }
  return trees;
}

/** Canopy of every layout whose culture has a town grove, and walkways between the tree platforms. */
export function cityCanopy(layouts: readonly Layout[] | undefined, buildings: readonly PlacedBuilding[] | undefined): CityCanopy {
  if (!layouts?.length || !buildings?.length) return EMPTY;
  let byBuildings = CACHE.get(layouts);
  if (!byBuildings) CACHE.set(layouts, (byBuildings = new WeakMap()));
  let canopy = byBuildings.get(buildings);
  if (!canopy) byBuildings.set(buildings, (canopy = deriveCanopy(layouts, buildings)));
  return canopy;
}

function deriveCanopy(layouts: readonly Layout[], buildings: readonly PlacedBuilding[], cell?: Box): CityCanopy {
  const groves = layouts.filter(l => TOWN_CANOPY[l.culture]);
  const dwellingList = buildings.flatMap(dwellingTrees);
  if (!groves.length && !dwellingList.length) return EMPTY;
  // Building cores block trunks and walkways; tree dwellings block grove trunks under their crowns.
  const cores: { ring: Point[]; core: Point[] }[] = [];
  const coreBins = new Bins<number>(32);
  for (const b of buildings) {
    const massing = readMassing((b as PlacedBuilding & { programme?: unknown }).programme, b.footprint, b.id);
    b.footprint.forEach((shape, i) => {
      if (massing?.[i]?.volumes?.some(v => v.form === 'tree') || shape.outer.length < 3) return;
      const ring = shape.outer,
        cx = ring.reduce((s, p) => s + p.x, 0) / ring.length,
        cy = ring.reduce((s, p) => s + p.y, 0) / ring.length;
      const xs = ring.map(p => p.x),
        ys = ring.map(p => p.y);
      coreBins.add(cores.length, Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys));
      cores.push({ ring, core: ring.map(p => ({ x: cx + (p.x - cx) * 0.7, y: cy + (p.y - cy) * 0.7 })) });
    });
  }
  const dwellingBins = new Bins<number>(32);
  dwellingList.forEach((d, i) => dwellingBins.add(i, d.tree.x - d.tree.r, d.tree.y - d.tree.r, d.tree.x + d.tree.r, d.tree.y + d.tree.r));
  const trees: CanopyTree[] = [];
  for (const layout of groves) {
    const cfg = TOWN_CANOPY[layout.culture],
      s = cfg.spacing,
      salt = hashText(layout.key);
    for (const block of layout.blocks) {
      const ring = block.shape.outer;
      if (ring.length < 3) continue;
      const xs = ring.map(p => p.x),
        ys = ring.map(p => p.y);
      for (let i = Math.floor(Math.max(Math.min(...xs), cell?.minX ?? -Infinity) / s); i <= Math.floor(Math.min(Math.max(...xs), cell?.maxX ?? Infinity) / s); i++)
        for (let j = Math.floor(Math.max(Math.min(...ys), cell?.minY ?? -Infinity) / s); j <= Math.floor(Math.min(Math.max(...ys), cell?.maxY ?? Infinity) / s); j++) {
          if (hash2(i, j, salt) > cfg.keep) continue;
          const x = (i + 0.1 + 0.8 * hash2(i, j, salt + 1)) * s,
            y = (j + 0.1 + 0.8 * hash2(i, j, salt + 2)) * s;
          if (cell && (x < cell.minX || y < cell.minY || x >= cell.maxX || y >= cell.maxY)) continue;
          if (!pointInRing(ring, x, y) || block.shape.holes.some(h => pointInRing(h, x, y))) continue;
          const edge = edgeDistance(ring, x, y);
          if (edge < 1.6) continue;
          let clear = Infinity;
          for (const k of coreBins.near(x - 12, y - 12, x + 12, y + 12)) {
            const c = cores[k];
            clear = Math.min(clear, pointInRing(c.ring, x, y) ? -1 : edgeDistance(c.ring, x, y));
            if (clear < 1.3) break;
          }
          if (clear < 1.3) continue;
          let underDwelling = false;
          for (const k of dwellingBins.near(x, y, x, y)) {
            const d = dwellingList[k].tree;
            if (Math.hypot(d.x - x, d.y - y) < d.r * 0.85 + 1.5) {
              underDwelling = true;
              break;
            }
          }
          if (underDwelling) continue;
          const giant = hash2(i, j, salt + 3) < cfg.giants;
          // Crowns overhang the lots and the buildings, not more than a few metres over a street.
          const r = Math.max(2.4, Math.min(s * (giant ? 1.15 + 0.3 * hash2(i, j, salt + 4) : 0.5 + 0.38 * hash2(i, j, salt + 4)), edge + 2.6));
          const h = r * (0.85 + 0.35 * hash2(i, j, salt + 5)) + 2.2,
            trunk = 0.22 + r * (giant ? 0.09 : 0.06),
            seed = (salt + i * 7919 + j * 104729) >>> 0;
          const deck = giant ? Math.min(14, Math.max(6, h * 0.82)) : undefined;
          trees.push({ x, y, r, h, trunk, seed, culture: layout.culture, site: 'grove', lobes: lobesOf(x, y, r, h, seed), ...(deck ? { deck, deckR: Math.max(trunk + 1.4, r * 0.42) } : {}) });
        }
    }
  }
  const dwellings = dwellingList.map(d => d.tree);
  if (cell) return { trees, dwellings: dwellings.filter(t => t.x >= cell.minX && t.x < cell.maxX && t.y >= cell.minY && t.y < cell.maxY), stairs: [], walkways: [], altitude: 0 };
  const { walkways, stairs } = linkPlatforms([...dwellings.filter(d => d.deck), ...trees.filter(t => t.deck)], dwellingList.map(d => TOWN_CANOPY[d.culture]?.span).find(Boolean) ?? groves.map(l => TOWN_CANOPY[l.culture].span)[0] ?? DEFAULT_SPAN, cores, coreBins);
  const altitude = buildings.reduce((s, b) => s + (b.ground_z_m || 0), 0) / buildings.length;
  return { trees, dwellings, walkways, stairs, altitude };
}

/** Only crowns are instanced by the live GL look. Walkways/stairs are a town-wide spanning forest used by the
 * exact and volume renderers. A trunk depends on cores within 12 m and on the actual radii of tree dwellings. */
export class LiveCrownCells {
  private crops = new Map<number, CityCanopy>();
  private blockers = new Map<number, Set<PlacedBuilding>>();
  private influence = new Map<PlacedBuilding, Set<number>>();
  private blocks = new Map<number, { layout: Layout; block: Layout['blocks'][number] }[]>();
  private layouts?: readonly Layout[];
  private buildings?: readonly PlacedBuilding[];
  private base?: CityBuildings;
  private result: CityCanopy[] = [];
  set(layouts: readonly Layout[], buildings: readonly PlacedBuilding[], base: CityBuildings, rects?: readonly CellRect[]): readonly CityCanopy[] {
    const dirty = new Set<number>(),
      groves = layouts.filter(l => TOWN_CANOPY[l.culture]);
    const oldGroves = this.layouts?.filter(l => TOWN_CANOPY[l.culture]) ?? [];
    const changedLayout = groves.length !== oldGroves.length || groves.some((l, i) => l.key !== oldGroves[i].key || l.culture !== oldGroves[i].culture || l.blocks !== oldGroves[i].blocks);
    if (changedLayout) {
      const previous = this.blocks;
      this.blocks = new Map();
      for (const layout of groves)
        for (const block of layout.blocks) {
          const ring = block.shape.outer;
          if (!ring.length) continue;
          const rect = ringRect(ring, 0);
          for (const key of cellsInRects([rect])) {
            let list = this.blocks.get(key);
            if (!list) this.blocks.set(key, (list = []));
            list.push({ layout, block });
          }
        }
      for (const key of new Set([...previous.keys(), ...this.blocks.keys()])) {
        const a = previous.get(key) ?? [],
          b = this.blocks.get(key) ?? [];
        if (a.length !== b.length || a.some((x, i) => x.block !== b[i].block || x.layout.key !== b[i].layout.key || x.layout.culture !== b[i].layout.culture)) dirty.add(key);
      }
    }
    if (this.buildings !== buildings || !!groves.length !== !!oldGroves.length) {
      const local = rects && this.base && !!groves.length === !!oldGroves.length ? cellsInRects(rects) : undefined;
      const candidates = (set: CityBuildings) => new Set([...cellCandidates(set.bins, set.items.length, local, CITY_EDIT_CELL)].map(i => set.items[i].building));
      const before = local ? candidates(this.base!) : new Set(this.influence.keys());
      const after = local ? candidates(base) : new Set(buildings);
      const reset = !!groves.length !== !!oldGroves.length;
      for (const b of before)
        if (reset || !after.has(b)) {
          for (const k of this.influence.get(b) ?? []) {
            const group = this.blockers.get(k)!;
            group.delete(b);
            if (!group.size) this.blockers.delete(k);
            dirty.add(k);
          }
          this.influence.delete(b);
        }
      for (const b of after)
        if (reset || !before.has(b)) {
          const bounds: CellRect[] = groves.length ? b.footprint.filter(s => s.outer.length).map(s => ringRect(s.outer, 12)) : [];
          for (const { tree: t } of dwellingTrees(b)) bounds.push({ x0: t.x - t.r, y0: t.y - t.r, x1: t.x + t.r, y1: t.y + t.r });
          const keys = cellsInRects(bounds);
          if (keys.size) this.influence.set(b, keys);
          for (const k of keys) {
            let group = this.blockers.get(k);
            if (!group) this.blockers.set(k, (group = new Set()));
            group.add(b);
            dirty.add(k);
          }
        }
      if (!!this.buildings?.length !== !!buildings.length) for (const k of this.blocks.keys()) dirty.add(k);
    }
    if (!this.layouts || !!this.layouts.length !== !!layouts.length) for (const k of this.blockers.keys()) dirty.add(k);
    this.layouts = layouts;
    this.buildings = buildings;
    this.base = base;
    for (const key of dirty) {
      const groups = new Map<Layout, Layout['blocks']>();
      for (const { layout, block } of this.blocks.get(key) ?? []) {
        let group = groups.get(layout);
        if (!group) groups.set(layout, (group = []));
        group.push(block);
      }
      const canopy =
        layouts.length && buildings.length
          ? deriveCanopy(
              [...groups].map(([l, blocks]) => ({ ...l, blocks })),
              [...(this.blockers.get(key) ?? [])],
              cellBox(key),
            )
          : EMPTY;
      if (canopy.trees.length || canopy.dwellings.length) this.crops.set(key, canopy);
      else this.crops.delete(key);
    }
    if (dirty.size) {
      this.result = [...this.crops.values()];
      // The cells preserve local crown edits. Platform links require the whole
      // reachable graph, so build it only for towns that have platforms.
      const platforms = this.result.some(c => c.trees.some(t => !!t.deck) || c.dwellings.some(t => !!t.deck));
      if (platforms) {
        const { walkways, stairs, altitude } = cityCanopy(layouts, buildings);
        this.result.push({ trees: [], dwellings: [], walkways, stairs, altitude });
      }
    }
    return this.result;
  }
}
function ringRect(ring: readonly Point[], pad: number): CellRect {
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (const p of ring) {
    x0 = Math.min(x0, p.x);
    x1 = Math.max(x1, p.x);
    y0 = Math.min(y0, p.y);
    y1 = Math.max(y1, p.y);
  }
  return { x0: x0 - pad, y0: y0 - pad, x1: x1 + pad, y1: y1 + pad };
}
/** Walkways: the minimum spanning forest of the platforms closer than `span`, plus a few short loops; never across a
 * building core or another trunk, never steeper than 1:3. One spiral stair per linked group, and a few more. */
function linkPlatforms(nodes: CanopyTree[], span: number, cores: { ring: Point[]; core: Point[] }[], coreBins: Bins<number>): { walkways: CanopyWalkway[]; stairs: CanopyStair[] } {
  if (nodes.length < 2) return { walkways: [], stairs: [] };
  const bins = new Bins<number>(span);
  nodes.forEach((n, i) => bins.add(i, n.x, n.y, n.x, n.y));
  const edge = (i: number, j: number): CanopyWalkway | undefined => {
    const p = nodes[i],
      q = nodes[j],
      d = Math.hypot(q.x - p.x, q.y - p.y);
    if (d > span || d < 1) return undefined;
    const ux = (q.x - p.x) / d,
      uy = (q.y - p.y) / d,
      ra = (p.deckR ?? 1) * 0.92,
      rb = (q.deckR ?? 1) * 0.92;
    if (d - ra - rb < 1.5) return undefined;
    const a = { x: p.x + ux * ra, y: p.y + uy * ra },
      b = { x: q.x - ux * rb, y: q.y - uy * rb };
    if (Math.abs(p.deck! - q.deck!) > (d - ra - rb) / 3) return undefined;
    for (const k of coreBins.near(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.max(a.x, b.x), Math.max(a.y, b.y))) {
      const core = cores[k].core;
      if (pointInRing(core, a.x, a.y) || pointInRing(core, b.x, b.y)) return undefined;
      for (let m = 0, n = core.length - 1; m < core.length; n = m++) if (segmentsCross(a, b, core[n], core[m])) return undefined;
    }
    for (const k of bins.near(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.max(a.x, b.x), Math.max(a.y, b.y))) {
      if (k === i || k === j) continue;
      const o = nodes[k];
      if (segmentPointDistance(a, b, o) < o.trunk + 0.8) return undefined;
    }
    return { a, b, za: p.deck!, zb: q.deck! };
  };
  const candidates: { i: number; j: number; d: number }[] = [];
  nodes.forEach((n, i) => {
    for (const j of bins.near(n.x - span, n.y - span, n.x + span, n.y + span))
      if (j > i) {
        const d = Math.hypot(nodes[j].x - n.x, nodes[j].y - n.y);
        if (d <= span) candidates.push({ i, j, d });
      }
  });
  candidates.sort((a, b) => a.d - b.d || a.i - b.i || a.j - b.j);
  const parent = nodes.map((_, i) => i),
    find = (i: number): number => {
      while (parent[i] !== i) i = parent[i] = parent[parent[i]];
      return i;
    };
  const walkways: CanopyWalkway[] = [],
    degree = new Array<number>(nodes.length).fill(0);
  const accepted = new Bins<CanopyWalkway>(span);
  const accept = (w: CanopyWalkway): boolean => {
    const x0 = Math.min(w.a.x, w.b.x),
      y0 = Math.min(w.a.y, w.b.y),
      x1 = Math.max(w.a.x, w.b.x),
      y1 = Math.max(w.a.y, w.b.y);
    for (const other of accepted.near(x0, y0, x1, y1)) if (segmentsCross(w.a, w.b, other.a, other.b)) return false;
    accepted.add(w, x0, y0, x1, y1);
    walkways.push(w);
    return true;
  };
  const extras: { i: number; j: number; d: number }[] = [];
  for (const c of candidates) {
    const ri = find(c.i),
      rj = find(c.j);
    if (ri === rj) {
      if (c.d < span * 0.62) extras.push(c);
      continue;
    }
    const w = edge(c.i, c.j);
    if (!w || !accept(w)) continue;
    parent[ri] = rj;
    degree[c.i]++;
    degree[c.j]++;
  }
  for (const c of extras) {
    if (hash2(nodes[c.i].x + nodes[c.j].x, nodes[c.i].y + nodes[c.j].y, 77) > 0.22 || degree[c.i] > 3 || degree[c.j] > 3) continue;
    const w = edge(c.i, c.j);
    if (!w || !accept(w)) continue;
    degree[c.i]++;
    degree[c.j]++;
  }
  // Stairs: the first platform of every linked group, and about one platform in eight.
  const stairs: CanopyStair[] = [],
    seen = new Set<number>();
  nodes.forEach((n, i) => {
    if (!degree[i]) return;
    const root = find(i);
    if (seen.has(root) && hash2(n.x, n.y, 91) > 0.13) return;
    seen.add(root);
    stairs.push({ x: n.x, y: n.y, r: n.trunk + 0.9, trunk: n.trunk, z: n.deck! });
  });
  return { walkways, stairs };
}

// ------------------------------------------------------------------ 2D plan

export interface CanopyInk {
  shade: string;
  dark: string;
  mid: string;
  light: string;
  stroke?: string;
  wood: string;
  rail: string;
  flat?: boolean;
}
export const INKS: Record<string, CanopyInk> = {
  parchment: { shade: 'rgba(46,38,24,0.26)', dark: '#4f6139', mid: '#71844c', light: '#9fac6c', stroke: '#3a432a', wood: '#b08c5c', rail: '#5b4330' },
  copperplate: { shade: 'rgba(0,0,0,0)', dark: '#efe5ca', mid: '#efe5ca', light: '#efe5ca', stroke: '#33261a', wood: '#d3c39c', rail: '#33261a', flat: true },
  blueprint: { shade: 'rgba(0,0,0,0)', dark: '#17407c', mid: '#17407c', light: '#17407c', stroke: '#9fbfee', wood: '#1f4f96', rail: '#e6efff', flat: true },
  terrain: { shade: 'rgba(0,0,0,0.32)', dark: '#2a4421', mid: '#3f632f', light: '#6c8f45', wood: '#a7845a', rail: '#4d3826' },
  atlas: { shade: 'rgba(30,30,20,0.24)', dark: '#58764a', mid: '#7c9c62', light: '#a9c48a', stroke: '#465a3a', wood: '#b9976a', rail: '#5d4632' },
  ink: { shade: 'rgba(0,0,0,0)', dark: '#c9d3b0', mid: '#c9d3b0', light: '#c9d3b0', stroke: '#56654a', wood: '#efe6d2', rail: '#4b3d2c', flat: true },
  growth: { shade: 'rgba(0,0,0,0)', dark: '#cbd6b4', mid: '#cbd6b4', light: '#cbd6b4', stroke: '#5c6b4a', wood: '#efe6d2', rail: '#4b3d2c', flat: true },
};
/** Crown greens of the town trees, darkest first: the tree dwellings' 3D crowns (city3d/materials.ts TREE_CROWNS), the grove's
 * 3D crowns and the 2D crowns on natural grounds. Close tones: a lit top lobe stays foliage, never a pale cap. */
const CROWN_GREENS = ['5a7b41', '5d7f44', '618347', '65874a'];
/** Shade direction of the plan (south-east, as the building shadows), per metre of height. */
export const SHADE = { x: 0.32, y: 0.42 };

// Natural grounds (satellite and the other material styles): every crown is its lobes seen from above, each lobe a
// pre-shaded sprite. A sprite carries the light of the roofs (roofPlaneLight: NW sun, SE fill) on a dome, leaf clumps
// lit and shaded by the same sun, darker gaps between clumps, and an alpha rim broken by the clumps (no ink line).
// Colours: the 3D crown greens (CROWN_GREENS), so the plan shows the 3D trees seen from above; each tree takes one of
// the four close greens (small natural variation, one coherent town). The season comes from the map calendar: winter
// silvers the leaves (winterLeaf), autumn and spring tint them as the vector wood tone does (seasonPalette
// woodTone), snow settles on the lit clump tops where the ground is snowy (mapGroundSnow at the town's altitude, times
// the calendar's crown snow). Sprites are built once per season, snow and night state, then drawn once per lobe.

/** Sprite side (px) and lighting variants per green. */
const SPRITE = 112,
  VARIANTS = 4;
type Rgb = [number, number, number];
/** Sun direction in the plan (toward the sun, world y southwards), as roofPlaneLight. */
const SUN = { x: -0.7 / Math.hypot(0.7, 0.36), y: -0.36 / Math.hypot(0.7, 0.36) };
const SNOW_RGB: Rgb = [0.945, 0.953, 0.937];
/** Leaf tints of autumn and spring, shared by every town crown (the painted brushes too, paintedTrees.ts). */
export const AUTUMN_LEAF: Readonly<Rgb> = [0.718, 0.541, 0.243],
  SPRING_LEAF: Readonly<Rgb> = [0.651, 0.737, 0.447];
/** The old trees a forest town lives in keep their leaves all winter, silvered by the cold: bare, the whole town was a brown heap. */
const WINTER_LEAF: Readonly<Rgb> = [0.54, 0.62, 0.56];
/** Share of the season's crown snow a leafy town crown shows: under all of it the grove was one white sheet. */
const TOWN_CROWN_SNOW = 0.5;
/** A leaf colour of the town's own trees (grove and dwellings) where the season leaves the wild woods `leaf` of their leaves. */
export const winterLeaf = (green: Readonly<Rgb>, leaf: number): Rgb => mixRgb(green, WINTER_LEAF, 0.65 * (1 - Math.max(0, Math.min(1, leaf))));
type SpriteCanvas = OffscreenCanvas | HTMLCanvasElement;
interface CrownSprites {
  key: string;
  lobes: SpriteCanvas[][];
}
let crownSprites: CrownSprites | undefined;

const spriteCanvas = (size: number): SpriteCanvas | undefined => (typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(size, size) : typeof document !== 'undefined' ? Object.assign(document.createElement('canvas'), { width: size, height: size }) : undefined);
const spriteContext = (c: SpriteCanvas): CanvasRenderingContext2D | null => c.getContext('2d') as CanvasRenderingContext2D | null;
const rgbOf = (hex: string): Rgb => {
  const v = parseInt(hex, 16);
  return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
};
const mixRgb = (a: Readonly<Rgb>, b: Readonly<Rgb>, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const scaleRgb = (a: Rgb, k: number): Rgb => [a[0] * k, a[1] * k, a[2] * k];
/** Smooth value noise on the integer lattice. */
function valueNoise(x: number, y: number, seed: number): number {
  const i = Math.floor(x),
    j = Math.floor(y),
    fx = x - i,
    fy = y - j,
    sx = fx * fx * (3 - 2 * fx),
    sy = fy * fy * (3 - 2 * fy);
  const a = hash2(i, j, seed),
    b = hash2(i + 1, j, seed),
    c = hash2(i, j + 1, seed),
    d = hash2(i + 1, j + 1, seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}
/** Leaf clump relief across a lobe of unit radius (0..1): a few clumps per radius and a finer second octave. */
const clumps = (u: number, v: number, seed: number): number => 0.68 * valueNoise(u * 3.4 + 7, v * 3.4 + 3, seed) + 0.32 * valueNoise(u * 7.9 + 1, v * 7.9 + 5, seed + 17);

type CrownSeason = ReturnType<typeof mapCrownSeason>;
/** townCrownColor as a shader applies it to any green, `green * scale + offset`, and the snow the lit tops of the crowns hold, as their sprites. */
export function townCrownTint(altitude: number): { offset: Rgb; scale: number; snow: number } {
  const season = mapCrownSeason(),
    offset = townCrownColor([0, 0, 0]);
  return { offset, scale: townCrownColor([1, 1, 1])[0] - offset[0], snow: TOWN_CROWN_SNOW * Math.min(1, mapGroundSnow(altitude) * season.crownSnow * 1.25) };
}
/** The leaves of a town crown at a date: its green under the autumn, winter or spring tint. */
function crownFoliage(green: Readonly<Rgb>, season: CrownSeason): Rgb {
  const deciduous = 1 - Math.max(0, Math.min(1, season.evergreen));
  return mixRgb(winterLeaf(mixRgb(green, AUTUMN_LEAF, 0.35 * season.autumn * deciduous), season.leaf), SPRING_LEAF, 0.15 * season.spring * deciduous);
}
/** The colour a 3D town crown takes at the map's date, as its 2D sprite does: its leaves (the snow is the roofs'). */
export function townCrownColor(green: Readonly<Rgb>): Rgb {
  return crownFoliage(green, mapCrownSeason());
}
function buildCrownSprites(key: string, night: boolean, groundSnow: number): CrownSprites | undefined {
  const season = mapCrownSeason();
  const snow = TOWN_CROWN_SNOW * Math.min(1, groundSnow * season.crownSnow * 1.25),
    dim = night ? 0.42 : 1;
  const lobes: SpriteCanvas[][] = [],
    e = 0.06;
  for (let g = 0; g < CROWN_GREENS.length; g++) {
    const foliage = crownFoliage(rgbOf(CROWN_GREENS[g]), season);
    const row: SpriteCanvas[] = [];
    for (let k = 0; k < VARIANTS; k++) {
      const canvas = spriteCanvas(SPRITE),
        c2 = canvas && spriteContext(canvas);
      if (!canvas || !c2) return undefined;
      const img = c2.createImageData(SPRITE, SPRITE),
        seed = 101 + g * 31 + k * 7;
      for (let y = 0; y < SPRITE; y++)
        for (let x = 0; x < SPRITE; x++) {
          const u = ((x + 0.5) / SPRITE) * 2 - 1,
            w = ((y + 0.5) / SPRITE) * 2 - 1,
            rr = Math.hypot(u, w);
          if (rr > 1) continue;
          const h = clumps(u, w, seed),
            toward = clumps(u + SUN.x * e, w + SUN.y * e, seed);
          // The rim follows the clumps: a lobe ends in rounded leaf masses, not on a circle.
          const rim = 0.8 + 0.2 * h;
          const a = 1 - smoothstep(rim - 0.05, rim + 0.04, rr);
          if (a <= 0) continue;
          const q = Math.min(1, rr / (rim + 0.04)),
            z = Math.sqrt(Math.max(0, 1 - q * q));
          let tone = 1 + (roofPlaneLight([u * 0.85, w * 0.85, z * 1.1 + 0.2]) - 1) * 0.5; // the dome under the roofs' sun
          tone *= 1 + Math.max(-0.35, Math.min(0.35, (h - toward) * 3)); // clump faces toward or away from the sun
          tone *= 0.74 + 0.26 * smoothstep(0.22, 0.62, h); // gaps between clumps
          tone *= 0.8 + 0.2 * z; // occlusion toward the lobe edge
          let c = scaleRgb(foliage, tone);
          if (snow > 0) c = mixRgb(c, scaleRgb(SNOW_RGB, Math.min(1.04, 0.72 + 0.3 * tone)), snow * smoothstep(0.35, 0.8, 0.55 * z + 0.6 * h));
          c = scaleRgb(c, dim);
          const i = (y * SPRITE + x) * 4;
          img.data[i] = Math.round(255 * Math.min(1, c[0]));
          img.data[i + 1] = Math.round(255 * Math.min(1, c[1]));
          img.data[i + 2] = Math.round(255 * Math.min(1, c[2]));
          img.data[i + 3] = Math.round(255 * a);
        }
      c2.putImageData(img, 0, 0);
      row.push(canvas);
    }
    lobes.push(row);
  }
  return { key, lobes };
}

export function townCrownSpriteKey(altitude: number, night: boolean): string {
  return `${mapSeasonKey()}|${mapGroundSnow(altitude).toFixed(3)}|${night ? 1 : 0}`;
}
export function townCrownSprites(altitude: number, night: boolean): CrownSprites | undefined {
  const key = townCrownSpriteKey(altitude, night);
  if (crownSprites?.key !== key) crownSprites = buildCrownSprites(key, night, mapGroundSnow(altitude));
  return crownSprites;
}
const crownGreen = (seed: number): number => (seed >>> 3) % CROWN_GREENS.length;
export const townCrownSpriteIndex = (seed: number, lobe: number): number => crownGreen(seed) * VARIANTS + ((seed + lobe * 5) % VARIANTS);

// ------------------------------------------------------------------ 3D

type Mesh = ArchitectureVolume['roof_mesh'];
const TRUNK = `city3d:tree:trunk@${GROVE_TRUNK_COLOR.toString(16)}`,
  TIMBER = 'city3d:wall:timber';
const CROWN = CROWN_GREENS.map(hex => parseInt(hex, 16));

function addFace(mesh: Mesh, points: { x: number; y: number; z: number }[], material: string): void {
  if (points.length < 3) return;
  const a = points[0],
    b = points[1],
    c = points[2];
  let nx = (b.y - a.y) * (c.z - a.z) - (b.z - a.z) * (c.y - a.y),
    ny = (b.z - a.z) * (c.x - a.x) - (b.x - a.x) * (c.z - a.z),
    nz = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  const l = Math.hypot(nx, ny, nz) || 1;
  nx /= l;
  ny /= l;
  nz /= l;
  const base = mesh.vertices.length;
  mesh.vertices.push(...points);
  mesh.faces.push({ vertices: points.map((_, i) => base + i), normal: [nx, ny, nz], material, kind: 'slab' });
}
/** Lofted ring sections (outward faces). */
function loft(mesh: Mesh, rings: { x: number; y: number; z: number }[][], material: string, cap = false): void {
  for (let k = 1; k < rings.length; k++) {
    const a = rings[k - 1],
      b = rings[k];
    for (let i = 0; i < a.length; i++) {
      const j = (i + 1) % a.length;
      addFace(mesh, [a[i], a[j], b[j], b[i]], material);
    }
  }
  if (cap) addFace(mesh, rings[rings.length - 1], material);
}
/** A rounded lobe: flattened underside, broad shoulders, domed top. */
function treeDetails(mesh: Mesh, decks: Mesh, t: CanopyTree, ground: number, light: boolean, lean: Point): void {
  // Limbs from the upper trunk to the outer lobes.
  const top = { x: t.x + lean.x * 0.7, y: t.y + lean.y * 0.7, z: ground + t.h * 0.7 };
  for (const l of t.lobes.slice(1, light ? 3 : 5)) {
    const w = t.trunk * 0.38,
      end = { x: l.x, y: l.y, z: ground + l.z + l.r * 0.1 },
      dx = end.x - top.x,
      dy = end.y - top.y,
      d = Math.hypot(dx, dy) || 1;
    const nx = (-dy / d) * w,
      ny = (dx / d) * w;
    addFace(
      mesh,
      [
        { x: top.x + nx, y: top.y + ny, z: top.z },
        { x: top.x - nx, y: top.y - ny, z: top.z },
        { x: end.x - nx * 0.5, y: end.y - ny * 0.5, z: end.z },
        { x: end.x + nx * 0.5, y: end.y + ny * 0.5, z: end.z },
      ],
      TRUNK,
    );
    addFace(
      mesh,
      [
        { x: top.x, y: top.y, z: top.z + w },
        { x: top.x + nx, y: top.y + ny, z: top.z },
        { x: end.x + nx * 0.5, y: end.y + ny * 0.5, z: end.z },
        { x: end.x, y: end.y, z: end.z + w * 0.5 },
      ],
      TRUNK,
    );
  }
  if (t.deck && !t.dwelling) {
    // giant tree: a ring deck around the trunk with its rail posts
    const z = ground + t.deck,
      m = light ? 8 : 12,
      r = t.deckR!;
    const outer = Array.from({ length: m }, (_, i) => {
      const a = (i / m) * Math.PI * 2;
      return { x: t.x + (lean.x * t.deck!) / t.h + Math.cos(a) * r, y: t.y + (lean.y * t.deck!) / t.h + Math.sin(a) * r };
    });
    addFace(
      decks,
      outer.map(p => ({ ...p, z })),
      TIMBER,
    );
    addFace(
      mesh,
      [...outer].reverse().map(p => ({ ...p, z: z - 0.25 })),
      TIMBER,
    );
    loft(mesh, [outer.map(p => ({ ...p, z: z - 0.25 })), outer.map(p => ({ ...p, z }))], TIMBER);
    if (!light) loft(mesh, [outer.map(p => ({ ...p, z: z + 0.9 })), outer.map(p => ({ ...p, z: z + 1.0 }))], TIMBER);
  }
}
/** `top`: the mesh that takes the upper face (none: hidden). `under`: with its lower face. `sides`: of the four walls, 0 is
 * the end at `a`, 2 the end at `b`. */
interface BoxFaces {
  top?: Mesh;
  under: boolean;
  sides: readonly number[];
}
function box(mesh: Mesh, a: Point, b: Point, half: number, z0a: number, z1a: number, z0b: number, z1b: number, material: string, faces: BoxFaces = { top: mesh, under: true, sides: [0, 1, 2, 3] }): void {
  const dx = b.x - a.x,
    dy = b.y - a.y,
    l = Math.hypot(dx, dy) || 1,
    nx = (-dy / l) * half,
    ny = (dx / l) * half;
  const p = [
    { x: a.x + nx, y: a.y + ny },
    { x: a.x - nx, y: a.y - ny },
    { x: b.x - nx, y: b.y - ny },
    { x: b.x + nx, y: b.y + ny },
  ];
  const lo = [z0a, z0a, z0b, z0b],
    hi = [z1a, z1a, z1b, z1b];
  if (faces.top)
    addFace(
      faces.top,
      p.map((q, i) => ({ ...q, z: hi[i] })),
      material,
    );
  if (faces.under)
    addFace(
      mesh,
      [...p].reverse().map((q, i) => ({ ...q, z: lo[3 - i] })),
      material,
    );
  for (const i of faces.sides) {
    const j = (i + 1) % 4;
    addFace(
      mesh,
      [
        { ...p[i], z: lo[i] },
        { ...p[j], z: lo[j] },
        { ...p[j], z: hi[j] },
        { ...p[i], z: hi[i] },
      ],
      material,
    );
  }
}
/** A slightly sagging plank deck with posts and hand rails, end to end. The faces between two spans, under the rails and at
 * the ends of the posts are not made: a large elven town holds thousands of spans. */
const walkwaySpans = (w: CanopyWalkway): number => Math.max(2, Math.ceil(Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) / 3.2));
function walkwayMesh(mesh: Mesh, decks: Mesh, w: CanopyWalkway, ga: number, gb: number): void {
  const l = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y),
    steps = walkwaySpans(w),
    sag = Math.min(0.9, l * 0.025);
  const at = (t: number): { p: Point; z: number } => ({ p: { x: w.a.x + (w.b.x - w.a.x) * t, y: w.a.y + (w.b.y - w.a.y) * t }, z: (ga + w.za) * (1 - t) + (gb + w.zb) * t - sag * 4 * t * (1 - t) });
  const dx = (w.b.x - w.a.x) / l,
    dy = (w.b.y - w.a.y) / l,
    side = (p: Point, k: number): Point => ({ x: p.x - dy * k, y: p.y + dx * k });
  for (let s = 0; s < steps; s++) {
    const A = at(s / steps),
      B = at((s + 1) / steps);
    box(mesh, A.p, B.p, 0.75, A.z - 0.2, A.z, B.z - 0.2, B.z, TIMBER, { top: decks, under: true, sides: s === 0 ? [0, 1, 3] : s === steps - 1 ? [1, 2, 3] : [1, 3] });
    for (const k of [-0.7, 0.7]) {
      box(mesh, side(A.p, k), side(B.p, k), 0.05, A.z + 0.95, A.z + 1.05, B.z + 0.95, B.z + 1.05, TIMBER, { top: mesh, under: false, sides: [1, 3] });
      const post = side(A.p, k);
      box(mesh, { x: post.x - dx * 0.06, y: post.y - dy * 0.06 }, { x: post.x + dx * 0.06, y: post.y + dy * 0.06 }, 0.06, A.z, A.z + 1.05, A.z, A.z + 1.05, TIMBER, { under: false, sides: [0, 1, 2, 3] });
    }
  }
}
/** Spiral stair around a trunk, from the ground to the platform. */
function stairMesh(mesh: Mesh, s: CanopyStair, ground: number): void {
  const steps = Math.max(8, Math.round(s.z / 0.45)),
    turn = Math.max(1, s.z / 6);
  for (let k = 0; k < steps; k++) {
    const a = (k / steps) * turn * Math.PI * 2,
      z = ground + (s.z * (k + 1)) / steps;
    const inner = { x: s.x + Math.cos(a) * s.trunk, y: s.y + Math.sin(a) * s.trunk },
      outer = { x: s.x + Math.cos(a) * (s.r + 0.6), y: s.y + Math.sin(a) * (s.r + 0.6) };
    box(mesh, inner, outer, 0.32, z - 0.1, z, z - 0.1, z, TIMBER);
  }
}

const MATERIALS: MaterialSlots = { frame: TIMBER, infill: TIMBER, coating: TIMBER, base: TIMBER, cladding: TIMBER, roof_frame: TIMBER };
const emptyMesh = (): Mesh => ({ vertices: [], faces: [], edges: [], groups: [] });
/** The trees, walkways or stairs of one chunk, as one building. Its mesh is made when it is read and not kept: as objects, those
 * of a town of 18,000 people held 800 MB. Its `decks` faces come first: they alone are its shape from afar. */
function placed(id: string, parts: readonly CanopyPart[], decks: number, footprint: Shape[], low: number, high: number, origin: Point): PlacedBuilding {
  const make = (): Mesh => {
    const mesh = emptyMesh(),
      details = emptyMesh();
    for (const part of parts) part(details, mesh);
    const first = mesh.vertices.length;
    for (const vertex of details.vertices) mesh.vertices.push(vertex);
    for (const face of details.faces) mesh.faces.push({ ...face, vertices: face.vertices.map(i => first + i) });
    return mesh;
  };
  const volume: OverviewVolume = {
    overview_roof_faces: [0, decks],
    id,
    footprint,
    levels: [],
    z_m: low,
    wall_height_m: high - low,
    roof_height_m: 0,
    roof_system: 'RF-FLAT',
    roof_pitch_deg: 0,
    overhang_m: 0,
    roof_spec: {} as ArchitectureVolume['roof_spec'],
    materials: MATERIALS,
    role: 'main',
    envelope: 'open',
    roof_mesh: emptyMesh(),
    foundation: { footprint: [], z_min_m: low, z_max_m: low },
  };
  lazyRoof(volume, make);
  return {
    id,
    parcel_id: '',
    function: 'open_space',
    culture: { culture: '', pack: '', mode: 'inspired', borrowing: null } as unknown as PlacedBuilding['culture'],
    recipe_id: 'city3d-canopy',
    variant_id: 'canopy',
    transform: { origin, orientation_deg: 0 },
    ground_z_m: low,
    footprint,
    roof_footprint: footprint,
    courtyards: [],
    circulation: [],
    entrance: origin,
    access_id: '',
    volumes: [volume],
    useful_area_m2: 0,
    domestic_units: 0,
    structural_features: [],
    simplification: 'recipe_volumes',
    diagnostics: [],
    resolved: null,
  } as unknown as PlacedBuilding;
}
const scalePacked = (rgb: number, k: number): number => [16, 8, 0].reduce((out, shift) => out | (Math.min(255, Math.round(((rgb >> shift) & 255) * k)) << shift), 0);
/** Above this many grove trees, each one takes its light mesh (fewer sides and lobes). */
const LIGHT_GROVE_FROM = 1500;
/** Adds a tree's limbs, a walkway or a stair to a chunk's mesh, its deck apart. */
type CanopyPart = (mesh: Mesh, decks: Mesh) => void;
interface CanopyChunk {
  parts: CanopyPart[];
  /** Deck faces its parts make. */
  decks: number;
  footprint: Shape[];
  low: number;
  high: number;
  origin: Point;
}
export interface City3dCanopy {
  buildings: PlacedBuilding[];
  instances: GroveInstances;
}
const EMPTY_3D: City3dCanopy = { buildings: [], instances: { light: false, blocks: [] } };

/** Use the original instance order to recolour just the lobes, keeping the trunks and all the seated town meshes. */
export function paintGroveCrowns(canopy: CityCanopy, instances: GroveInstances, crown: (t: CanopyTree) => number): GroveInstances {
  const blocks = instances.blocks.map(block => ({ ...block, lobes: block.lobes.slice() }));
  const byCell = new Map(blocks.map(block => [block.origin.join(':'), { block, next: 10 }]));
  for (const tree of canopy.trees) {
    const bx = Math.floor(tree.x / GROVE_BLOCK) * GROVE_BLOCK,
      by = Math.floor(tree.y / GROVE_BLOCK) * GROVE_BLOCK,
      cell = byCell.get(`${bx}:${by}`)!;
    const tint = crown(tree);
    for (const [j, lobe] of tree.lobes.entries()) {
      if (instances.light && j > 0 && j < tree.lobes.length - 1 && j % 2 === 0) continue;
      cell.block.lobes[cell.next] = scalePacked(tint, 0.72 + 0.32 * lobe.tone);
      cell.next += GROVE_STRIDE;
    }
  }
  return { light: instances.light, painted: true, blocks };
}
/** The grove seats once on the shaped ground. Only the unique limbs, platforms, walkways and stairs are baked. `crown`:
 * the packed colour of a tree's crown (its painted family's tint), lit lobes lighter; the 3D greens without it. */
export function city3dCanopy(canopy: CityCanopy, heightAt?: (x: number, y: number) => number, crown?: (t: CanopyTree) => number): City3dCanopy {
  const steps = city3dCanopySteps(canopy, heightAt, crown);
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

export function* city3dCanopySteps(canopy: CityCanopy, heightAt?: (x: number, y: number) => number, crown?: (t: CanopyTree) => number): Generator<void, City3dCanopy> {
  if (!canopy.trees.length && !canopy.walkways.length && !canopy.stairs.length) return EMPTY_3D;
  const CHUNK = 48,
    chunks = new Map<string, CanopyChunk>();
  const blocks = new Map<string, Omit<GroveBlock, 'trunks' | 'lobes'> & { trunks: number[]; lobes: number[] }>();
  const ground = (x: number, y: number): number => {
    const h = heightAt?.(x, y);
    return Number.isFinite(h) ? h! : 0;
  };
  const chunk = (kind: string, x: number, y: number): CanopyChunk => {
    const key = `${kind}:${Math.floor(x / CHUNK)}:${Math.floor(y / CHUNK)}`;
    let c = chunks.get(key);
    if (!c) chunks.set(key, (c = { parts: [], decks: 0, footprint: [], low: Infinity, high: -Infinity, origin: { x, y } }));
    return c;
  };
  const light = canopy.trees.length > LIGHT_GROVE_FROM;
  // One ground per chunk (the lowest trunk foot): the display exaggeration lifts a chunk with its relief.
  const lows = new Map<string, number>();
  const grounds = canopy.trees.map(t => {
    const k = `${Math.floor(t.x / CHUNK)}:${Math.floor(t.y / CHUNK)}`;
    const g = ground(t.x, t.y);
    lows.set(k, Math.min(lows.get(k) ?? Infinity, g));
    return g;
  });
  for (let i = 0; i < canopy.trees.length; i++) {
    if (i > 0 && i % 64 === 0) yield;
    const t = canopy.trees[i];
    const c = chunk('grove', t.x, t.y),
      g = grounds[i],
      low = lows.get(`${Math.floor(t.x / CHUNK)}:${Math.floor(t.y / CHUNK)}`)!,
      high = g + t.h + t.r * 1.6,
      lean = { x: (hash2(t.x, t.y, 5) - 0.5) * t.r * 0.18, y: (hash2(t.x, t.y, 6) - 0.5) * t.r * 0.18 };
    c.parts.push((mesh, decks) => treeDetails(mesh, decks, t, g, light, lean));
    if (t.deck && !t.dwelling) c.decks++;

    const bx = Math.floor(t.x / GROVE_BLOCK) * GROVE_BLOCK,
      by = Math.floor(t.y / GROVE_BLOCK) * GROVE_BLOCK,
      key = `${bx}:${by}`;
    let b = blocks.get(key);
    if (!b) blocks.set(key, (b = { origin: [bx, by], bounds: [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity], trunks: [], lobes: [] }));
    b.trunks.push(t.x - bx, t.y - by, g, low, t.trunk, t.h, lean.x, lean.y, Math.cos(t.seed), Math.sin(t.seed), GROVE_TRUNK_COLOR, 1);
    const bounds = b.bounds;
    bounds[0] = Math.min(bounds[0], t.x - t.trunk * 2.16 - Math.abs(lean.x));
    bounds[1] = Math.min(bounds[1], t.y - t.trunk * 2.16 - Math.abs(lean.y));
    bounds[2] = Math.min(bounds[2], low);
    bounds[3] = Math.max(bounds[3], t.x + t.trunk * 2.16 + Math.abs(lean.x));
    bounds[4] = Math.max(bounds[4], t.y + t.trunk * 2.16 + Math.abs(lean.y));
    bounds[5] = Math.max(bounds[5], high);
    const tint = crown?.(t);
    t.lobes.forEach((l, j) => {
      if (light && j > 0 && j < t.lobes.length - 1 && j % 2 === 0) return;
      const x = l.x + lean.x,
        y = l.y + lean.y,
        z = g + l.z;
      b.lobes.push(x - bx, y - by, z, low, l.r, l.r, 0, 0, 0, 0, tint === undefined ? CROWN[Math.min(CROWN.length - 1, Math.floor(l.tone * CROWN.length))] : scalePacked(tint, 0.72 + 0.32 * l.tone), 0);
      bounds[0] = Math.min(bounds[0], x - l.r);
      bounds[1] = Math.min(bounds[1], y - l.r);
      bounds[2] = Math.min(bounds[2], z - l.r * 0.25);
      bounds[3] = Math.max(bounds[3], x + l.r);
      bounds[4] = Math.max(bounds[4], y + l.r);
      bounds[5] = Math.max(bounds[5], z + l.r * 0.85);
    });
    c.footprint.push({
      outer: [
        { x: t.x - t.trunk, y: t.y - t.trunk },
        { x: t.x + t.trunk, y: t.y - t.trunk },
        { x: t.x + t.trunk, y: t.y + t.trunk },
        { x: t.x - t.trunk, y: t.y + t.trunk },
      ],
      holes: [],
    });
    c.low = Math.min(c.low, low);
    c.high = Math.max(c.high, high);
  }
  let work = 0;
  for (const w of canopy.walkways) {
    if (++work % 24 === 0) yield;
    const ga = ground(w.a.x, w.a.y),
      gb = ground(w.b.x, w.b.y),
      c = chunk('walk', (w.a.x + w.b.x) / 2, (w.a.y + w.b.y) / 2);
    c.parts.push((mesh, decks) => walkwayMesh(mesh, decks, w, ga, gb));
    c.decks += walkwaySpans(w);
    const dx = w.b.x - w.a.x,
      dy = w.b.y - w.a.y,
      l = Math.hypot(dx, dy) || 1,
      nx = (-dy / l) * 0.75,
      ny = (dx / l) * 0.75;
    c.footprint.push({
      outer: [
        { x: w.a.x + nx, y: w.a.y + ny },
        { x: w.a.x - nx, y: w.a.y - ny },
        { x: w.b.x - nx, y: w.b.y - ny },
        { x: w.b.x + nx, y: w.b.y + ny },
      ],
      holes: [],
    });
    c.low = Math.min(c.low, ga, gb);
    c.high = Math.max(c.high, ga + w.za + 1.1, gb + w.zb + 1.1);
  }
  for (const s of canopy.stairs) {
    if (++work % 24 === 0) yield;
    const g = ground(s.x, s.y),
      c = chunk('walk', s.x, s.y);
    c.parts.push(mesh => stairMesh(mesh, s, g));
    c.footprint.push({
      outer: [
        { x: s.x - s.r, y: s.y - s.r },
        { x: s.x + s.r, y: s.y - s.r },
        { x: s.x + s.r, y: s.y + s.r },
        { x: s.x - s.r, y: s.y + s.r },
      ],
      holes: [],
    });
    c.low = Math.min(c.low, g);
    c.high = Math.max(c.high, g + s.z);
  }
  return {
    buildings: [...chunks.entries()].map(([key, c]) => placed(`city3d-canopy:${key}`, c.parts, c.decks, c.footprint, c.low, c.high, c.origin)),
    instances: { light, blocks: [...blocks.values()].map(b => ({ ...b, trunks: Float32Array.from(b.trunks), lobes: Float32Array.from(b.lobes) })) },
  };
}
