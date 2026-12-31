import { rerollSeed } from '../../../../rust/bridge/generationSeed';
import { withHouseEdit } from '../page/housePreview';
import { readDesign } from './document';
import { getLanguage } from '../i18n';
import type { PlacementBatch, PlacedBuilding } from '../../../../rust/bridge/urbanArchitecture';
import type { Parcel } from '../../../../rust/bridge/urban';
import type { RustTownSnapshot } from '../rustUrban';
import type { Design, Shape } from './types';
import { hash } from '../../render/city3d/massing';
import { standaloneFarmstead } from '../standaloneBuildings';
import { area } from './geometry';
import { poleOf } from '../../gen/names/pole';
import { insidePlot, type Plot } from './plotLimit';
import { cellarLand, checkSharedEdits, editingPlot } from './sharedPlot';
import { withHandEdits } from '../nativeSceneEdits';
export { insidePlot } from './plotLimit';
import { projectCity } from './projection';
import { catalogueExterior } from './catalogueDraw';
import { uses } from './catalogue';
import { familyOf, isSite } from '../interiors/families';
import { buildingTypeOf, HouseFitError } from '../urbanEditOptions';
import { readMassing } from '../../render/cityMassing';
import type { FreePlotRequest } from '../../../../rust/bridge/urbanFreePlot';
import type { LayoutConfig, ParcelConfig } from '../../../../rust/bridge/urbanConfig';
import type { V2Settings } from '../contracts';
import { parcelEditPending } from '../urbanEditMerge';
import { urbanSeed } from '../urbanSeeds';
import { massingRoofs, scopedHouseEdit, siteBlock, siteQuarter, type HouseEditConfig } from '../../../../rust/bridge/urbanHouseEdits';
import type { World } from '../../gen/types';
import { nativeCityRecords } from '../nativeProducts';
import { siteVisualScene } from '../../ui/urbanSilhouettes';
import { projectTownEdit } from '../rustTownProjection';
import type { TourStop } from '../../render/ultraPilot';

type Source = PlacedBuilding & { programme?: { role?: string; atelierSeed?: number; wealth?: number; landmark?: boolean; state?: string } };
type Replacement = { building: PlacedBuilding; stop: TourStop };
// The native scene is immutable. Keep only the baseline and the latest
// variation per source identity, even after thousands of rerolls.
type Fit = { parcel: Parcel; key: string; result?: Replacement; last?: { signature: string; chosen?: Replacement } };
const cache = new WeakMap<Source, Fit>();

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

// Use the very same recipe in the city, the house preview and the free plot.
export async function drawExterior(role: string, culture: string, seed: number, lot: NonNullable<Design['lot']>, variant: string, edit?: Pick<FreePlotRequest, 'overrides'>) {
  const d = await catalogueExterior({ version: 1, name: role, role, culture, seed, lot, levels: [] }, variant, true, id => id);
  const style = edit?.overrides;
  if (!style || !Object.values(style).some(v => v != null)) return d;
  // A local edit must also reach the editable surfaces. The kept city shell
  // otherwise wins over them during projection.
  delete d.city;
  if (style.floors && style.floors > 0 && style.floors <= 40 && d.levels.length) {
    const n = style.floors;
    d.levels = d.levels.slice(0, n);
    while (d.levels.length < n) {
      const next = structuredClone(d.levels.at(-1)!);
      next.id = 'extra-' + d.levels.length;
      next.parts = next.parts.map((part, i) => ({ ...part, id: next.id + '-' + i }));
      d.levels.push(next);
    }
  }
  for (const level of d.levels) {
    if (style.infill) level.wallMaterial = style.infill;
    for (const part of level.parts) {
      if (style.cladding) part.coverMaterial = style.cladding;
      if (style.roof && massingRoofs[style.roof]) part.roof = massingRoofs[style.roof] as typeof part.roof;
      if (style.roof_pitch_deg != null) part.pitch = style.roof_pitch_deg;
    }
  }
  return d;
}

// The native feasibility pass can mark a service as open land even
// though siteVisualScene already shows a fully roofed preview on it.
// Classify only that visual copy. The allocation, terrain deficit and
// population remain the native generator's, including on the next run.
function visualUse(b: Source): PlacedBuilding['function'] | undefined {
  if (b.function !== 'open_space') return b.function;
  const role = b.programme?.role;
  if (!role || isSite(familyOf(role)) || b.domestic_units || !b.diagnostics?.includes('silhouette:preview')) return;
  const mass = readMassing(b.programme, b.footprint);
  if (!mass?.some(p => p.eave_m >= 2 && p.cover !== 'ruin' && !p.yardFrame)) return;
  const use = buildingTypeOf(b.culture.culture, role).function;
  if (use === 'workshop' || use === 'warehouse' || use === 'collective') return use;
}

async function replace(b: Source, parcel: Parcel, seed: number, edit?: HouseEditConfig): Promise<Replacement | undefined> {
  const role = b.programme!.role!,
    culture = b.culture.culture;
  const use = visualUse(b);
  if (!use) return;
  const frame = lotFrame(parcel, b);
  const { width, depth } = frame;
  if (!Number.isFinite(width + depth) || Math.min(width, depth) < 5) return;
  const wealth = edit?.wealth ?? b.programme?.wealth ?? 0.5;
  // The secondary centre of a tapering lot takes a full polygon search.
  // Defer it until all three ordinary sizes have failed.
  function* trials() {
    for (const ratio of [0.91, 0.78, 0.65]) yield { ...frame, width: width * ratio, depth: depth * ratio };
    if (b.programme?.landmark || !parcel.front || edit?.seed || familyOf(role) === 'stable') {
      const { p, r } = poleOf(parcel.shape.outer, parcel.shape.holes);
      const angle = (Math.atan2(p.x - b.entrance.x, b.entrance.y - p.y) * 180) / Math.PI;
      for (const factor of [2.05, 1.67, 1.405]) yield { center: p, angle, width: r * factor, depth: r * factor };
    }
    yield { ...frame, width: width * 0.53, depth: depth * 0.53 };
  }
  const minimumArea = b.footprint.reduce((sum, p) => sum + area(p), 0) * 0.32;
  for (const { center, angle, width: w, depth: h } of trials()) {
    const lot = { width: Math.min(190, w), depth: Math.min(190, h), wealth };
    if (Math.min(lot.width, lot.depth) < 4) continue;
    const variant = b.programme?.landmark && Math.max(w, h) < 9 && familyOf(role) === 'watch' ? 'tower.round' : 'auto';
    const d = await drawExterior(role, culture, seed, lot, variant, edit);
    // The native lot already drew the necropolis condition before candidate
    // selection. Never draw again when replacing its exterior.
    const model = projectCity(culture === 'necropolis' ? { ...d, condition: undefined } : d, center);
    // A tower on a triangular lot can fit corner first. Limit the search
    // to small free-standing landmarks, retaining the street-facing side.
    const turns = b.programme?.landmark && Math.max(...model.lot) < 13 ? [0, 15, -15, 30, -30, 45, -45] : [0];
    for (const turn of turns) {
      const site = standaloneFarmstead({ ...model, angle: angle + turn });
      if (!site.parts?.length || site.parts.some(p => p.massing?.length !== 1)) continue;
      const footprint = site.parts.map(part => ({ outer: part.poly, holes: part.holes ?? [] }));
      if (!insidePlot(footprint, parcel.shape)) continue;
      const occupied = footprint.reduce((sum, p) => sum + area(p), 0);
      if (occupied < minimumArea) continue;
      const programme = { ...b.programme, atelierSeed: d.massingSeed ?? d.seed, atelierVariant: d.variant, atelierLot: d.lot, atelierCenter: center, massing: site.parts.map(p => p.massing![0]) };
      const height = model.height ?? 6;
      // A sublot depends on the other edits on this plot. Save the exact
      // accepted design and frame so replay never depends on draw order.
      const building = (parcel.shape as Plot).neighbours
        ? projectWorkshopEdit(b, parcel, { source: JSON.stringify(d), center, angle: angle + turn, parcel: b.parcel_id })
        : { ...b, function: use, transform: { ...b.transform, orientation_deg: angle + turn }, footprint, roof_footprint: footprint, entrance: site.entry ?? b.entrance, programme };
      return { building, stop: { id: b.id, role, label: uses[role] ?? role, center, angle: angle + turn, height, size: Math.max(model.lot[0], model.lot[1], height * 1.35), seed: d.seed } };
    }
  }
}

// Automatic draws use whole lots. A targeted draw supplies its own
// clipped sublot and never mutates the native allocation.
type Recipe = { settings: V2Settings; town: string; manualOnly?: boolean };
// Scope membership belongs to the immutable source geometry, independently
// of the chosen material or seed. Do not retain obsolete layouts or lots.
function membership(locate: typeof siteQuarter) {
  const layouts = new WeakMap<RustTownSnapshot['layouts'], WeakMap<object, string | undefined>>();
  return (geometry: RustTownSnapshot['layouts'], site: NonNullable<RustTownSnapshot['sites']>[number]) => {
    let sites = layouts.get(geometry);
    if (!sites) {
      sites = new WeakMap();
      layouts.set(geometry, sites);
    }
    if (!sites.has(site)) sites.set(site, locate(geometry, site));
    return sites.get(site);
  };
}
const quarterFor = membership(siteQuarter);
const blockFor = membership(siteBlock);

function choices(city: RustTownSnapshot, recipe?: Recipe) {
  const edits = new Map<string, HouseEditConfig>();
  if (!recipe) return { edits, salt: '' };
  const { settings, town } = recipe;
  const local = settings.urban?.local?.[town];
  const layout = (local?.layout ?? {}) as LayoutConfig,
    parcels = (local?.parcels ?? {}) as ParcelConfig;
  const quarters = Object.values(layout.overrides?.quarters ?? {}).some(e => e.houseConfig);
  const blocks = Object.values(parcels.overrides?.blocks ?? {}).some(e => e.houseConfig);
  for (const site of city.sites ?? []) {
    const own = settings.urban?.buildings?.[town + '/' + site.id] ?? settings.urban?.buildings?.[site.id];
    if (!own && !quarters && !blocks && !parcels.overrides?.parcels?.[site.parcel_id]?.houseConfig) continue;
    const patch = scopedHouseEdit(layout, parcels, quarters ? quarterFor(city.layouts, site) : undefined, site.parcel_id, own, blocks ? blockFor(city.layouts, site) : undefined);
    if (patch.seed || patch.wealth != null || patch.overrides) edits.set(site.parcel_id, patch);
  }
  const base = urbanSeed(settings, town);
  const salt = (['houses', 'buildings'] as const)
    .map(stage => urbanSeed(settings, town, stage))
    .map(s => (s === base ? '' : s))
    .join('|')
    .replace(/^\|$/, '');
  return { edits, salt };
}
export async function pilotTown(source: PlacementBatch, cities: readonly RustTownSnapshot[], current: () => boolean, roll = 0, recipe?: Recipe) {
  const { edits, salt } = choices(cities[0], recipe);
  const lots = new Map<string, Parcel>(),
    counts = new Map<string, number>();
  for (const city of cities) for (const part of city.partitions ?? []) for (const p of part.parcels) if (p.id) lots.set(p.id, p);
  for (const b of source.buildings) counts.set(b.parcel_id, (counts.get(b.parcel_id) ?? 0) + 1);
  const candidates = (source.buildings as Source[]).filter(b => {
    const role = b.programme?.role;
    if (recipe?.manualOnly && !edits.get(b.parcel_id)?.seed) return false;
    return role && uses[role] && b.recipe_id === 'silhouette' && visualUse(b) && !b.historicalCondition && !b.programme?.state && counts.get(b.parcel_id) === 1 && lots.has(b.parcel_id);
  });
  const rank = (b: Source) => (b.programme?.landmark || ['hospital', 'stable'].includes(familyOf(b.programme!.role!)) ? 0 : /^(dwelling\.(row|shop|house)|dwelling)$/.test(b.programme!.role!) ? 2 : 1);
  // A native edit appends the regenerated house to the batch. Equal-sized
  // neighbours must not start or stop using the workshop as a side effect.
  const ranks = new Map(candidates.map(b => [b, rank(b)]));
  candidates.sort((a, b) => ranks.get(a)! - ranks.get(b)! || b.useful_area_m2 - a.useful_area_m2 || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const replacements = new Map<PlacedBuilding, PlacedBuilding>(),
    stops: TourStop[] = [];
  let last = performance.now(),
    regular = 0,
    attempts = 0,
    failed = 0;
  for (const b of candidates) {
    if (!current()) return source;
    const edit = edits.get(b.parcel_id);
    // Hand-picked houses, even the smallest shop far down the street,
    // have their own budget and cannot displace an automatic draw.
    const automatic = attempts < 144 && regular < 80;
    if (!automatic && !edits.size) break;
    if (!automatic && !edit) continue;
    if (automatic) attempts++;
    const parcel = lots.get(b.parcel_id)!;
    const root = b.id + '|' + b.programme!.role + '|' + b.culture.culture;
    const key = root + (salt ? '|' + salt : '');
    const errorsBefore = failed;
    const trySeed = async (value: string, patch?: HouseEditConfig) => {
      try {
        // A targeted reroll can reject several seeds within a single parcel.
        // Leave the same time slice for input as between two different plots.
        if (performance.now() - last > 12) {
          await new Promise(resolve => setTimeout(resolve, 0));
          last = performance.now();
          if (!current()) return;
        }
        return await replace(b, parcel, hash(value) % 999999, patch);
      } catch (error) {
        if (++failed <= 3) console.warn('Workshop plot retained', b.programme?.role, error);
      }
    };
    // Freeze the cohort with draw zero, including when opening a later
    // draw directly. A tighter variant must not evict another household.
    let item = cache.get(b);
    if (!item || item.parcel !== parcel || item.key !== key) {
      // A one-off sublot is reserved only for this targeted draw.
      const sublot = (parcel.shape as Plot).neighbours;
      item = { parcel, key, result: sublot ? undefined : await trySeed(key) };
      if (current() && failed === errorsBefore) cache.set(b, item);
    }
    if (automatic && item.result) regular++;
    let chosen = item.result;
    if (!current()) return source;
    if (edit || (chosen && roll)) {
      // Scope edits can change materials and wealth without changing the seed.
      const signature = JSON.stringify([roll, edit]);
      if (item.last?.signature === signature) chosen = item.last.chosen;
      else {
        const requested = key + (edit?.seed ? '|house|' + edit.seed : '') + (roll ? '|' + roll : '');
        if (edit) {
          chosen = await trySeed(requested, edit);
          for (let retry = 1; retry <= 3 && !chosen && current(); retry++) chosen = await trySeed(requested + '|retry' + retry, edit);
        } else {
          let next = await trySeed(requested);
          if (!next && current()) next = await trySeed(requested + '|retry');
          chosen = next ?? chosen;
        }
        if (!current()) return source;
        if (failed === errorsBefore) item.last = { signature, chosen };
      }
    }
    if (chosen) {
      replacements.set(b, chosen.building);
      stops.push(chosen.stop);
    }
    if (performance.now() - last > 12) {
      await new Promise(resolve => setTimeout(resolve, 0));
      last = performance.now();
    }
  }
  if (current() && recipe?.settings.workshopBuildings) {
    const shared = new Map<string, PlacedBuilding[]>();
    for (const b of source.buildings) {
      const edit = recipe.settings.workshopBuildings[recipe.town + '/' + b.id];
      const parcel = lots.get(b.parcel_id);
      if (!edit || !parcel || edit.parcel !== b.parcel_id) continue;
      if (counts.get(b.parcel_id)! > 1 && !shared.has(b.parcel_id)) shared.set(b.parcel_id, []);
      try {
        replacements.set(b, projectWorkshopEdit(b, parcel, edit));
      } catch {
        // A later street edit can shrink the parcel. Keep the document for undo.
      }
    }
    if (shared.size) {
      for (const b of source.buildings) shared.get(b.parcel_id)?.push(b);
      for (const group of shared.values()) checkSharedEdits(group, replacements);
    }
  }
  if (!current() || !replacements.size) return source;
  const scene = { ...source, buildings: source.buildings.map(b => replacements.get(b) ?? b) };
  draws.set(scene, { source, stops, roll, recipe });
  return scene;
}

const draws = new WeakMap<PlacementBatch, { source: PlacementBatch; stops: TourStop[]; roll: number; recipe?: Recipe }>();

function primary(world?: World) {
  return world?.settlements?.find(place => place.main || place.key === 'main');
}

export function townDraw(world?: World, key?: string) {
  const place = key ? world?.settlements?.find(p => p.key === key) : primary(world);
  const town = place && nativeCityRecords(world)?.[place.key];
  const scene = town?.scene;
  if (!scene) return;
  const cached = draws.get(scene);
  if (cached || !town.sites?.length) return cached;
  // Worker transfers and saved maps lose the WeakMap. Recover the native
  // footprints from MU's retained sites, never from the fitted workshop wings.
  const tagged = (scene.buildings as Source[]).filter(b => b.programme?.atelierSeed != null);
  if (!tagged.length) return;
  const ids = new Set(tagged.map(b => b.id));
  const native = siteVisualScene(town.sites.filter(site => ids.has(site.id)));
  const byId = new Map(native.buildings.map(b => [b.id, b]));
  if (tagged.some(b => byId.get(b.id)?.parcel_id !== b.parcel_id)) return;
  const source = { ...scene, buildings: scene.buildings.map(b => byId.get(b.id) ?? b) };
  const stops = tagged.map(b => {
    const role = b.programme!.role!;
    const points = b.footprint.flatMap(p => p.outer);
    const xs = points.map(p => p.x),
      ys = points.map(p => p.y);
    const left = Math.min(...xs),
      right = Math.max(...xs),
      top = Math.min(...ys),
      bottom = Math.max(...ys);
    return { id: b.id, role, label: uses[role] ?? role, seed: b.programme!.atelierSeed!, center: { x: (left + right) / 2, y: (top + bottom) / 2 }, angle: b.transform.orientation_deg, height: 6, size: Math.max(right - left, bottom - top) };
  });
  const restored = { source, stops, roll: Number(world?.stats['v2.atelierRoll']) || 0 };
  draws.set(scene, restored);
  return draws.get(scene);
}

// The scene is a product of the city generator. Reproject it through MU's
// standard path so picking, 2D footprints and the volume pass share IDs.
export async function rollTownWorld(world: World, roll: number, current: () => boolean, settings?: V2Settings) {
  const place = primary(world);
  const town = place && nativeCityRecords(world)?.[place.key];
  if (!place || !town?.scene?.buildings.length || !town.partitions || !town.layouts?.length || (world.stats['v2.cityOutput'] && !['city-buildings', 'city-houses'].includes(String(world.stats['v2.cityOutput'])))) return world;
  const draw = townDraw(world);
  const source = draw?.source ?? town.scene;
  // Older saves without a matching native site must keep their geometry.
  if (source.buildings.some(b => (b as Source).programme?.atelierSeed !== undefined)) return world;
  const recipe = settings ? { settings, town: place.key } : draw?.recipe;
  const scene = await pilotTown(source, [town], current, roll, recipe);
  if (scene === source || !current()) return world;
  const shown = projectScene(world, place, town, scene);
  shown.stats = { ...world.stats, 'v2.atelierRoll': roll };
  return shown;
}

export function projectScene(world: World, place: NonNullable<ReturnType<typeof primary>>, town: RustTownSnapshot, scene: PlacementBatch) {
  const records = nativeCityRecords(world);
  const snapshot = { ...town, scene };
  const urban = projectTownEdit(snapshot, town, place.urban, place.population, place.culture);
  return { ...world, urban: place === primary(world) ? urban : world.urban, settlements: world.settlements?.map(p => (p === place ? { ...p, urban } : p)), debug: { ...world.debug, v2RustCities: { ...records, [place.key]: snapshot } } };
}

// Ignore the emission order of towers and wings. A shuffle is not a new plan.
function outlineSignature(building: PlacedBuilding) {
  return building.footprint
    .map(({ outer }) =>
      outer
        .map(p => Math.round(p.x * 100) + ',' + Math.round(p.y * 100))
        .sort()
        .join(';'),
    )
    .sort()
    .join('|');
}

// A die in the inspector changes one allocation. Keep all other buildings
// by identity, including those outside the automatic workshop cohort.
export async function rollBuilding(world: World, settings: V2Settings, townKey: string, id: string, current: () => boolean, preview?: PlacedBuilding) {
  const town = nativeCityRecords(world)?.[townKey];
  const place = world.settlements?.find(p => p.key === townKey);
  const scene = town?.scene;
  if (!town || !place || !scene || !town.layouts?.length) return;
  const previous = townDraw(world, townKey);
  const source = previous?.source ?? scene;
  const home = source.buildings.find(b => b.id === id) as Source | undefined;
  const before = scene.buildings.find(b => b.id === id);
  if (!home || !before) return;
  // A role change (e.g. inn -> fort) needs the same native allocation,
  // capacity and fit checks as Regenerate. Let generation.ts do that run
  // with the new seed, then the workshop can vary the resulting building.
  const selected = settings.urban?.local?.[townKey]?.parcels?.overrides?.parcels?.[home.parcel_id];
  if (town.editState && parcelEditPending(town.editState, home.parcel_id, selected)) return;
  if (selected?.role && selected.role !== 'auto' && selected.role !== home.programme?.role) return;
  const parcel = town.partitions?.flatMap(p => p.parcels).find(p => p.id === home.parcel_id);
  if (!parcel) return;
  const visible = withHandEdits(world, townKey, scene);
  const shape = editingPlot(parcel.shape, before, visible.buildings);
  const shared = !!shape.neighbours;
  if (!shared && home.programme?.atelierSeed != null) return;
  const requests = town.sites?.filter(s => s.parcel_id === home.parcel_id);
  const request = requests?.find(s => s.id === id) ?? requests?.[0];
  const site = shared ? { offset: 0, preview: true, function: home.function, culture: home.culture, ground_z_m: home.ground_z_m, access_id: home.access_id, entrance: home.entrance, ...request, id, parcel_id: home.parcel_id, surface: before.footprint } : request;
  if (!site) return;
  const key = townKey + '/' + site.id;
  const own = settings.urban?.buildings?.[key];
  if (!own?.seed || (own.culture && own.culture !== home.culture.culture)) return;
  const roll = previous?.roll ?? 0;
  const local: RustTownSnapshot = { ...town, sites: [site], partitions: town.partitions?.filter(p => p.parcels.includes(parcel)).map(p => ({ ...p, parcels: [shared ? { ...parcel, shape } : parcel] })) };
  const lot = { ...source, buildings: [home] };
  // Replaying the previous workshop document here would mask the draw.
  const drawSettings = settings.workshopBuildings ? { ...settings, workshopBuildings: undefined } : settings;
  // Keep the accepted recipe reproducible on reload. Try a different
  // arrangement first, then a different footprint, never a tint alone.
  let fallback: { building: PlacedBuilding; stop: TourStop; seed: string } | undefined;
  let seed = own.seed;
  const footprint = outlineSignature(before);
  const last = preview && outlineSignature(preview);
  for (let attempt = 0; attempt < 4 && current(); attempt++) {
    const edited = attempt === 0 ? drawSettings : withHouseEdit(drawSettings, key, { ...own, seed });
    const result = await pilotTown(lot, [local], current, roll, { settings: edited, town: townKey });
    const stop = draws.get(result)?.stops[0];
    const building = result.buildings[0];
    const candidate = stop && outlineSignature(building);
    if (stop && candidate !== footprint && candidate !== last) {
      const match = { building, stop, seed };
      if ((preview ?? before).footprint.length !== building.footprint.length) {
        fallback = match;
        break;
      }
      fallback ??= match;
    }
    seed = rerollSeed(seed, ['house']);
  }
  if (!current()) return;
  if (!fallback && home.programme?.role === 'defence.kasbah') throw new HouseFitError(getLanguage() === 'fr' ? 'Aucun autre plan de kasbah ne tient ici. Relancez le dé pour essayer un autre plan.' : 'No other kasbah plan fits here. Roll again to try another plan.');
  if (!fallback && shared) throw new HouseFitError(getLanguage() === 'fr' ? 'Aucune variante ne tient dans la sous-parcelle disponible. Le bâtiment est conservé.' : 'No variant fits the available sublot. The building was kept.');
  if (!fallback) return;
  const { building, stop } = fallback;
  const after = { ...scene, buildings: scene.buildings.map(b => (b === before ? building : b)) };
  const stops = [...(previous?.stops ?? []).filter(s => s.id !== id), stop];
  const result = projectScene(world, place, town, after);
  const recipe = { settings: withHouseEdit(settings, key, { ...own, seed: fallback.seed }), town: townKey };
  if (shared) {
    const doc = (building as { programme?: { workshop?: { source: string } } }).programme?.workshop;
    if (!doc) throw Error('Missing shared plot design');
    recipe.settings.workshopBuildings = { ...settings.workshopBuildings, [key]: { source: doc.source, center: stop.center, angle: stop.angle, parcel: home.parcel_id } };
  }
  draws.set(after, { source, stops, roll, recipe });
  return { world: result, settings: recipe.settings };
}

export async function previewLot(base: World, settings: V2Settings, town: string, lot: PlacementBatch) {
  const snapshot = nativeCityRecords(base)?.[town];
  if (!snapshot) return lot;
  return pilotTown(lot, [snapshot], () => true, townDraw(base)?.roll ?? 0, { settings, town });
}

// The native generator must never reuse workshop polygons as its cadastral
// input. It owns the allocation, the workshop owns only the final shapes.
export function allocation(world: World) {
  const place = primary(world);
  const town = place && nativeCityRecords(world)?.[place.key];
  const draw = townDraw(world);
  return place && town && draw ? projectScene(world, place, town, draw.source) : world;
}

export async function seedTown(world: World, current: () => boolean, settings?: V2Settings, retainedRoll?: number) {
  const roll = retainedRoll ?? Number(new URLSearchParams(location.search).get('tirage'));
  try {
    let result = await rollTownWorld(world, Number.isSafeInteger(roll) && roll > 0 && roll <= 999999 ? roll : 0, current, settings);
    // Secondary towns keep native silhouettes except for explicitly drawn lots.
    if (!settings) return result;
    const keys = new Set([...Object.keys(settings.urban?.buildings ?? {}), ...Object.keys(settings.workshopBuildings ?? {})].map(key => key.split('/')[0]));
    for (const key of keys) {
      if (!current()) return world;
      const place = result.settlements?.find(p => p.key === key);
      const town = nativeCityRecords(result)?.[key];
      if (!place || place === primary(result) || !town?.scene || !town.partitions || !town.layouts?.length) continue;
      const source = townDraw(result, key)?.source ?? town.scene;
      const scene = await pilotTown(source, [town], current, 0, { settings, town: key, manualOnly: true });
      if (scene !== source) result = projectScene(result, place, town, scene);
    }
    return result;
  } catch (error) {
    console.warn('Using native city', error);
    return world;
  }
}

export type WorkshopEdit = NonNullable<V2Settings['workshopBuildings']>[string];

export function projectWorkshopEdit(b: Source, parcel: Parcel, edit: WorkshopEdit) {
  const d = readDesign(edit.source);
  const model = projectCity(d, edit.center, edit.source);
  const site = standaloneFarmstead({ ...model, angle: edit.angle });
  const parts = site.parts ?? [];
  const footprint = parts.map(p => ({ outer: p.poly, holes: p.holes ?? [] }));
  const workshopCellars = cellarLand(d, edit.center, edit.angle);
  if (!parts.length || parts.some(p => p.massing?.length !== 1) || !insidePlot(footprint.concat(workshopCellars), parcel.shape)) {
    if ((parcel.shape as Plot).neighbours)
      throw new HouseFitError(getLanguage() === 'fr' ? 'Le bâtiment sort de la sous-parcelle disponible. Vérifiez le contour et les bâtiments voisins.' : 'The building extends beyond the available sublot. Check the boundary and adjacent buildings.');
    throw Error(getLanguage() === 'fr' ? 'Le bâtiment déborde de la parcelle. Réduisez son emprise.' : 'The building extends beyond its plot.');
  }
  const programme = { ...b.programme, role: d.role, atelierSeed: d.massingSeed ?? d.seed, workshop: model.atelier, workshopCellars, workshopFrame: { center: edit.center, angle: edit.angle }, massing: parts.map(p => p.massing![0]) };
  return { ...b, function: visualUse(b) ?? b.function, culture: { ...b.culture, culture: d.culture }, transform: { ...b.transform, orientation_deg: edit.angle }, footprint, roof_footprint: footprint, entrance: site.entry ?? b.entrance, programme };
}

export function changeWorkshopBuilding(world: World, townKey: string, id: string, edit: WorkshopEdit): World {
  const place = world.settlements?.find(p => p.key === townKey);
  const town = nativeCityRecords(world)?.[townKey];
  const scene = town?.scene;
  const parcel = town?.partitions?.flatMap(p => p.parcels).find(p => p.id === edit.parcel);
  const before = scene?.buildings.find(b => b.id === id);
  if (!place || !town || !scene || !parcel || !before || before.parcel_id !== edit.parcel) throw Error(getLanguage() === 'fr' ? 'La parcelle a changé.' : 'The plot changed.');
  const visible = withHandEdits(world, townKey, scene);
  const shape = editingPlot(parcel.shape, before, visible.buildings);
  const building = projectWorkshopEdit(before, { ...parcel, shape }, edit);
  const after = { ...scene, buildings: scene.buildings.map(b => (b === before ? building : b)) };
  const original = draws.get(scene) ?? { source: scene, stops: [], roll: 0 };
  draws.set(after, original);
  return projectScene(world, place, town, after);
}
