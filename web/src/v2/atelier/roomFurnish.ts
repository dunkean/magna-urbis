/** Manual placement checks stay local. Automatic contents come exclusively from MU. */
import init, { furnish_rooms_json } from '../../../../rust/pkg/interiors/magna_urbis_interiors_wasm.js';
import wasmUrl from '../../../../rust/pkg/interiors/magna_urbis_interiors_wasm_bg.wasm?url&inline';
import { compileWasm } from '../../../../rust/bridge/wasmRuntime';
import { add, bbox, norm, perp, polygonArea, polygonCentroid, polygonContains, scale, sub } from '../../gen/core/geom';
import { Rng } from '../../gen/core/rng';
import { isSimple, segSegT } from '../../gen/geo/poly';
import { ARCH, OUTER_WALL, PARTITION, type FittingKind, type PlanFitting, type PlanStorey, type Point, type RoomUse } from '../interiors/contract';
import { FITTINGS } from '../interiors/furniture';
import { alongWall, wallsOf } from '../interiors/walls';

// The standalone editor loads the same module as the map's worker. Initialise
// once so a room edit and its undo snapshot remain one synchronous operation.
await init({ module_or_path: await compileWasm(wasmUrl) });

// Keep the editor's precise function on the plan. Only MU's input and the
// manual "remove one" control need the corresponding furnishing recipe.
export const refinements = {
  scriptorium: 'office',
  dispensary: 'laboratory',
  council: 'common',
  grimoire: 'library',
  potions: 'laboratory',
  runes: 'laboratory',
  scrying: 'bath',
  relics: 'sacristy',
  reagents: 'archive',
  wards: 'armoury',
  divination: 'study',
  talismans: 'reception',
} as const;
function nativePurpose(purpose: string) {
  return Object.hasOwn(refinements, purpose) ? refinements[purpose as keyof typeof refinements] : purpose;
}

// Only used by the manual “remove one” control, never for placement.
const recipes: Record<RoomUse, FittingKind[]> = {
  hall: ['table', 'bench'],
  parlour: ['table', 'stool'],
  passage: [],
  kitchen: ['fire', 'table'],
  buttery: ['barrel'],
  store: ['crates'],
  shop: ['counter', 'shelf'],
  workshop: ['workbench'],
  host: ['bed', 'chest'],
  stable: ['stall', 'trough'],
  tack: ['rack'],
  gateway: [],
  brewhouse: ['fire', 'barrel'],
  privy: ['bench'],
  landing: [],
  gallery: [],
  chamber: ['bed'],
  dormitory: ['bed'],
  closet: ['shelf'],
  servants: ['bed'],
  lumber: ['crates'],
  loft: ['crates'],
  choir: ['altar'],
  porch: [],
  tower: ['rack'],
  stage: ['stage'],
  cell: ['bed'],
  court: [],
  ground: [],
};
const special = new Map<string, FittingKind[]>([
  ['classroom', ['desk', 'bench']],
  ['library', ['shelf', 'desk']],
  ['burial', ['grave']],
  ['refectory', ['table', 'bench']],
  ['sanctuary', recipes.choir],
  ['nave', ['bench']],
  ['sacristy', ['chest', 'shelf']],
  ['armoury', ['rack']],
  ['guardroom', ['rack', 'table']],
  ['throne', ['throne']],
  ['common', ['table', 'bench']],
  ['study', ['table', 'stool']],
  ['office', ['desk', 'stool']],
  ['infirmary', ['bed', 'table']],
  ['archive', ['shelf']],
  ['laboratory', ['workbench', 'shelf']],
  ['bath', ['pool']],
  ['prayer', ['rug']],
  ['reception', ['counter']],
]);

function box(c: Point, u: Point, length: number, depth: number): Point[] {
  const x = scale(u, length / 2),
    y = scale(perp(u), depth / 2);
  return [sub(sub(c, x), y), sub(add(c, x), y), add(add(c, x), y), add(sub(c, x), y)];
}

type Bounds = ReturnType<typeof bbox>;
const intersects = (a: Bounds, b: Bounds) => a.maxX >= b.minX && b.maxX >= a.minX && a.maxY >= b.minY && b.maxY >= a.minY;
const obstacle = (ring: Point[]) => ({ ring, bounds: bbox(ring) });
type Obstacle = ReturnType<typeof obstacle>;
function crosses(a: Point[], b: Point[]): boolean {
  for (let i = 0; i < a.length; i++) for (let j = 0; j < b.length; j++) if (segSegT(a[i], a[(i + 1) % a.length], b[j], b[(j + 1) % b.length])) return true;
  return false;
}
function hits(ring: Point[], list: Obstacle[]): boolean {
  const bounds = bbox(ring);
  return list.some(o => intersects(bounds, o.bounds) && (polygonContains(o.ring, ring[0]) || polygonContains(ring, o.ring[0]) || crosses(ring, o.ring)));
}

export function inRoom(s: PlanStorey, index: number, item: PlanFitting): boolean {
  return !!s.rooms[index] && polygonContains(s.rooms[index].outline, polygonCentroid(item.outline));
}

const thin = (kind: FittingKind) => kind === 'rug' || kind === 'sand' || kind === 'path';
function floorOf(s: PlanStorey, index: number, ignore?: PlanFitting) {
  const ring = s.rooms[index].outline,
    bounds = bbox(ring),
    wall = s.wall ?? OUTER_WALL,
    half = (s.partition ?? PARTITION) / 2;
  const fixed: Obstacle[] = [],
    access: Obstacle[] = [],
    windows: Obstacle[] = [],
    solids: Obstacle[] = [],
    mats: Obstacle[] = [];
  const keep = (list: Obstacle[], outline: Point[]) => {
    const o = obstacle(outline);
    if (intersects(o.bounds, bounds)) list.push(o);
  };
  // Avoid rebuilding distant wings. Keep touching neighbours so that shared
  // edges get exactly the partition or open zone shown by the renderer.
  const rooms = s.rooms.filter(r => intersects(bounds, bbox(r.outline)));
  for (const w of wallsOf({ ...s, rooms, doors: [], windows: [] })) {
    const c = alongWall(w, w.length / 2, w.outer ? w.thick / 2 : 0);
    keep(fixed, box(c, w.along, w.length, w.thick));
  }
  for (const d of s.doors) {
    const leaf = d.width > ARCH ? 0.75 : Math.max(0.75, Math.min(0.95, d.width));
    const deep = leaf + (d.rooms[1] === null ? wall : half);
    keep(access, box(d.at, norm(d.along), d.width + 0.1, 2 * deep));
  }
  for (const w of s.windows) if (w.room === index) keep(windows, box(w.at, norm(w.along), w.width + 0.1, 2 * (wall + 0.5)));
  const axis = { x: 1, y: 0 };
  for (const stair of s.stairs) {
    keep(fixed, stair.outline);
    for (const p of [stair.foot, stair.head]) {
      keep(access, box(p, axis, 1, 1));
    }
  }
  for (const h of s.hearths) {
    keep(fixed, h.outline);
    keep(access, box(polygonCentroid(h.outline), axis, 1.8, 1.8));
  }
  for (const item of s.grounds ?? []) if (!thin(item.kind) && item.kind !== 'dais') keep(fixed, item.outline);
  const mark = (item: PlanFitting) => keep(thin(item.kind) ? mats : solids, item.outline);
  for (const item of s.furniture ?? []) if (item !== ignore) mark(item);

  // The full edges must fit, including across narrow re-entrant notches.
  const holds = (outline: Point[]) => polygonContains(ring, outline[0]) && !crosses(outline, ring) && !hits(outline, fixed);
  function clear({ kind, outline }: PlanFitting) {
    if (!holds(outline)) return false;
    if (thin(kind)) return !hits(outline, mats);
    if ((FITTINGS[kind].height > 1 || kind === 'fire') && hits(outline, windows)) return false;
    return !hits(outline, solids) && !hits(outline, access);
  }
  return { clear };
}

export function canPlace(s: PlanStorey, index: number, item: PlanFitting, ignore?: PlanFitting): boolean {
  const { outline } = item;
  return !!s.rooms[index] && Math.abs(polygonArea(outline)) > 1e-5 && isSimple(outline) && floorOf(s, index, ignore).clear(item);
}

/** Remove one random non-essential fitting, leaving the last item of each
 * required type and all manually pinned items in place. */
export function lightenRoom(s: PlanStorey, index: number, seed: number): boolean {
  const room = s.rooms[index];
  const recipe = special.get(nativePurpose(room.purpose ?? '')) ?? recipes[room.kind];
  const local = (s.furniture ?? []).filter(f => inRoom(s, index, f));
  const required = new Set<PlanFitting>();
  for (const kind of recipe) {
    const first = local.find(f => f.kind === kind && f.pinned) ?? local.find(f => f.kind === kind);
    if (first) required.add(first);
  }
  const candidates = local.filter(f => !f.pinned && !required.has(f));
  if (!candidates.length) return false;
  const rng = new Rng('lighten/' + seed + '/' + index + '/' + local.length);
  const item = candidates[rng.int(0, candidates.length - 1)];
  s.furniture = s.furniture!.filter(f => f !== item);
  return true;
}

/** One pass per storey. Keep manual furniture and the original order of every
 * unselected set. The native solver sees all remaining obstacles. */
export function furnishRooms(s: PlanStorey, rooms: number[], seed: number, role: string, recipe: string): string[] {
  if (!rooms.length) return [];
  const keep = (s.furniture ?? []).filter(f => f.pinned || !rooms.some(i => inRoom(s, i, f)));
  const nativeRooms = s.rooms.map(r => (r.purpose && Object.hasOwn(refinements, r.purpose) ? { ...r, purpose: nativePurpose(r.purpose) } : r));
  const input = JSON.stringify({ storey: { ...s, rooms: nativeRooms, furniture: keep }, rooms, seed: String(seed), role, recipe });
  const result = JSON.parse(furnish_rooms_json(input)) as PlanFitting[];
  const available = 1024 - keep.length;
  s.furniture = keep.concat(result.slice(0, Math.max(0, available)));
  return result.length > available ? ['Limite de 1 024 meubles atteinte sur ce niveau.'] : [];
}

export function furnishRoom(s: PlanStorey, index: number, seed: number): string[] {
  const room = s.rooms[index];
  if (!room || room.outline.length < 3) return ['Pièce introuvable.'];
  const warnings = furnishRooms(s, [index], seed, '', 'house');
  if (['chamber', 'dormitory', 'servants', 'cell'].includes(room.kind) && !s.furniture?.some(f => f.kind === 'bed' && inRoom(s, index, f))) warnings.push('Pas de place pour un lit.');
  return warnings;
}
