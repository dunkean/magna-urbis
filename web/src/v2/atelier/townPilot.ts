import type { PlacementBatch, PlacedBuilding } from '../../../../rust/bridge/urbanArchitecture';
import type { Parcel } from '../../../../rust/bridge/urban';
import type { RustTownSnapshot } from '../rustUrban';
import type { Shape } from './types';
import { hash } from '../../render/city3d/massing';
import { standaloneFarmstead } from '../standaloneBuildings';
import { area } from './geometry';
import { poleOf } from '../../gen/names/pole';
import { toGeom } from '../../gen/geo/bool';
import polygonClipping from '../../vendor/polygonClipping';
import { projectCity } from './projection';
import { catalogueExterior } from './catalogueDraw';
import { uses } from './catalogue';
import { familyOf } from '../interiors/families';
import type { World } from '../../gen/types';
import { nativeCityRecords } from '../nativeProducts';
import { projectRustTown } from '../rustTownProjection';
import type { TourStop } from '../../render/ultraPilot';

type Source = PlacedBuilding & { programme?: { role?: string; atelierSeed?: number; wealth?: number; landmark?: boolean; state?: string } };
type Replacement = { building: PlacedBuilding; stop: TourStop };
const cache = new WeakMap<Source, { parcel: Parcel; key: string; result?: Replacement }>();

// Fit in the direction of the actual frontage. A parcel's bounding box
// is only a starting point. The full footprint still has to fit the plot.
export function lotFrame(parcel: Parcel, home: PlacedBuilding) {
  const ring = parcel.shape.outer;
  const [a, b] = parcel.front ?? [ring[0], ring[1]];
  let angle = Math.atan2(b.y - a.y, b.x - a.x);
  const c = Math.cos(angle),
    s = Math.sin(angle);
  const u = ring.map(p => p.x * c + p.y * s),
    v = ring.map(p => p.y * c - p.x * s);
  const lo = Math.min(...u),
    hi = Math.max(...u),
    back = Math.min(...v),
    front = Math.max(...v);
  const x = (lo + hi) / 2,
    y = (front + back) / 2;
  const center = { x: x * c - y * s, y: x * s + y * c };
  if ((home.entrance.y - center.y) * c - (home.entrance.x - center.x) * s < 0) angle += Math.PI;
  return { center, angle: (angle * 180) / Math.PI, width: hi - lo, depth: front - back };
}

export function insidePlot(parts: Shape[], plot: Shape) {
  const difference = polygonClipping.difference as (a: ReturnType<typeof toGeom>, b: ReturnType<typeof toGeom>) => ReturnType<typeof toGeom>;
  return (
    parts.length > 0 &&
    parts.every(p => p.outer.length >= 3 && area(p) > 0.01) &&
    // Preserve the city's absolute doubles. The editor's bounded local
    // millimetre grid rejects far-away plots and short cadastral edges.
    parts.every(part => difference(toGeom(part), toGeom(plot)).length === 0)
  );
}

async function replace(b: Source, parcel: Parcel, seed: number): Promise<Replacement | undefined> {
  const role = b.programme!.role!,
    culture = b.culture.culture;
  const frame = lotFrame(parcel, b);
  const { width, depth } = frame;
  if (!Number.isFinite(width + depth) || Math.min(width, depth) < 5) return;
  const wealth = b.programme?.wealth ?? 0.5;
  const trials = [0.91, 0.78, 0.65].map(ratio => ({ ...frame, width: width * ratio, depth: depth * ratio }));
  // A crooked fort lot can taper to a point on one side. Its largest
  // clear circle gives a second centre, away from the narrow tip.
  if (b.programme?.landmark || !parcel.front) {
    const { p, r } = poleOf(parcel.shape.outer, parcel.shape.holes);
    const angle = (Math.atan2(p.x - b.entrance.x, b.entrance.y - p.y) * 180) / Math.PI;
    for (const factor of [2.05, 1.67, 1.405]) trials.push({ center: p, angle, width: r * factor, depth: r * factor });
  }
  trials.push({ ...frame, width: width * 0.53, depth: depth * 0.53 });
  for (const { center, angle, width: w, depth: h } of trials) {
    const lot = { width: Math.min(190, w), depth: Math.min(190, h), wealth };
    if (Math.min(lot.width, lot.depth) < 4) continue;
    const variant = b.programme?.landmark && Math.max(w, h) < 9 && familyOf(role) === 'watch' ? 'tower.round' : 'auto';
    const d = await catalogueExterior({ version: 1, name: role, role, culture, seed, lot, levels: [] }, variant, true, id => id);
    const model = projectCity(d, center);
    // A tower on a triangular lot can fit corner first. Limit the search
    // to small free-standing landmarks, retaining the street-facing side.
    const turns = b.programme?.landmark && Math.max(...model.lot) < 13 ? [0, 15, -15, 30, -30, 45, -45] : [0];
    for (const turn of turns) {
      const site = standaloneFarmstead({ ...model, angle: angle + turn });
      if (!site.parts?.length || site.parts.some(p => p.massing?.length !== 1)) continue;
      const footprint = site.parts.map(part => ({ outer: part.poly, holes: part.holes ?? [] }));
      if (!insidePlot(footprint, parcel.shape)) continue;
      const occupied = footprint.reduce((sum, p) => sum + area(p), 0);
      if (occupied < b.footprint.reduce((sum, p) => sum + area(p), 0) * 0.32) continue;
      const programme = { ...b.programme, atelierSeed: d.massingSeed ?? d.seed, atelierVariant: d.variant, atelierLot: d.lot, massing: site.parts.map(p => p.massing![0]) };
      const height = model.height ?? 6;
      const building = { ...b, transform: { ...b.transform, orientation_deg: angle + turn }, footprint, roof_footprint: footprint, entrance: site.entry ?? b.entrance, programme };
      return { building, stop: { id: b.id, role, label: uses[role] ?? role, center, angle: angle + turn, height, size: Math.max(model.lot[0], model.lot[1], height * 1.35), seed: d.seed } };
    }
  }
}

// Work from the native allocation on every draw. Shared plots cannot
// safely be given to one occupant. Never mutate the saved source.
export async function pilotTown(source: PlacementBatch, cities: readonly RustTownSnapshot[], current: () => boolean, roll = 0) {
  const lots = new Map<string, Parcel>(),
    counts = new Map<string, number>();
  for (const city of cities) for (const part of city.partitions ?? []) for (const p of part.parcels) if (p.id) lots.set(p.id, p);
  for (const b of source.buildings) counts.set(b.parcel_id, (counts.get(b.parcel_id) ?? 0) + 1);
  const candidates = (source.buildings as Source[]).filter(b => {
    const role = b.programme?.role;
    return role && uses[role] && b.recipe_id === 'silhouette' && b.function !== 'open_space' && !b.historicalCondition && !b.programme?.state && counts.get(b.parcel_id) === 1 && lots.has(b.parcel_id);
  });
  const rank = (b: Source) => (b.programme?.landmark ? 0 : /^(dwelling\.(row|shop|house)|dwelling)$/.test(b.programme!.role!) ? 2 : 1);
  candidates.sort((a, b) => rank(a) - rank(b) || b.useful_area_m2 - a.useful_area_m2);
  const replacements = new Map<PlacedBuilding, PlacedBuilding>(),
    stops: TourStop[] = [];
  let last = performance.now(),
    attempts = 0,
    failed = 0;
  for (const b of candidates) {
    if (!current()) return source;
    if (attempts >= 144 || replacements.size >= 80) break;
    attempts++;
    const parcel = lots.get(b.parcel_id)!;
    const key = b.id + '|' + b.programme!.role + '|' + b.culture.culture;
    const trySeed = async (value: string) => {
      try {
        return await replace(b, parcel, hash(value) % 999999);
      } catch (error) {
        if (++failed <= 3) console.warn('Workshop plot retained', b.programme?.role, error);
      }
    };
    // Freeze the cohort with draw zero, including when opening a later
    // draw directly. A tighter variant must not evict another household.
    let item = cache.get(b);
    if (!item || item.parcel !== parcel || item.key !== key) {
      item = { parcel, key, result: await trySeed(key) };
      cache.set(b, item);
    }
    if (item.result) {
      let chosen = item.result;
      if (roll && current()) {
        const requested = key + '|' + roll;
        chosen = (await trySeed(requested)) ?? (await trySeed(requested + '|retry')) ?? item.result;
      }
      replacements.set(b, chosen.building);
      stops.push(chosen.stop);
    }
    if (performance.now() - last > 12) {
      await new Promise(resolve => setTimeout(resolve, 0));
      last = performance.now();
    }
  }
  if (!current() || !stops.length) return source;
  const scene = { ...source, buildings: source.buildings.map(b => replacements.get(b) ?? b) };
  draws.set(scene, { source, stops, roll });
  return scene;
}

const draws = new WeakMap<PlacementBatch, { source: PlacementBatch; stops: TourStop[]; roll: number }>();

function primary(world?: World) {
  return world?.settlements?.find(place => place.main || place.key === 'main');
}

export function townDraw(world?: World) {
  const place = primary(world);
  const scene = place && nativeCityRecords(world)?.[place.key]?.scene;
  return scene && draws.get(scene);
}

// The scene is a product of the city generator. Reproject it through MU's
// standard path so picking, 2D footprints and the volume pass share IDs.
export async function rollTownWorld(world: World, roll: number, current: () => boolean) {
  const place = primary(world);
  const records = nativeCityRecords(world);
  const town = place && records?.[place.key];
  if (!place || !town?.scene?.buildings.length || !town.partitions || !town.layouts?.length || world.stats['v2.cityOutput']) return world;
  const source = draws.get(town.scene)?.source ?? town.scene;
  // A transferred or previously saved draw lacks its original allocation.
  if (source.buildings.some(b => (b as Source).programme?.atelierSeed !== undefined)) return world;
  const scene = await pilotTown(source, [town], current, roll);
  if (scene === source || !current()) return world;
  const snapshot = { ...town, scene };
  const projection = projectRustTown(snapshot, place.population, place.culture);
  const urban = { ...(place.urban ?? projection), buildings: projection.buildings, masses: projection.masses };
  return { ...world, urban, settlements: world.settlements?.map(p => (p === place ? { ...p, urban } : p)), debug: { ...world.debug, v2RustCities: { ...records, [place.key]: snapshot } } };
}

export async function seedTown(world: World, current: () => boolean) {
  const roll = Number(new URLSearchParams(location.search).get('tirage'));
  try {
    return await rollTownWorld(world, Number.isSafeInteger(roll) && roll > 0 && roll <= 999999 ? roll : 0, current);
  } catch (error) {
    console.warn('Using native city', error);
    return world;
  }
}
