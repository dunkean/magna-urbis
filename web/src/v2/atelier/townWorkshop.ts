/**
 * The workshop in the towns. The engine draws every house; the workshop draws the monuments and public buildings that
 * have a model of their own (a church, a fort, a hospital, a stable), and the buildings changed by hand. Every run of
 * the engine on a town goes through `runTowns`, so that an edit of a road or a wall keeps them too.
 */
import { rerollSeed } from '../../../../rust/bridge/generationSeed';
import type { Parcel } from '../../../../rust/bridge/urban';
import type { PlacementBatch, PlacedBuilding } from '../../../../rust/bridge/urbanArchitecture';
import type { LayoutConfig, ParcelConfig } from '../../../../rust/bridge/urbanConfig';
import { scopedHouseEdit, siteBlock, siteQuarter, type HouseEditConfig } from '../../../../rust/bridge/urbanHouseEdits';
import type { World } from '../../gen/types';
import { hash } from '../../render/city3d/massing';
import type { V2Settings } from '../contracts';
import { houseKey, withHouseEdit, withWorkshop } from '../houseRecords';
import { getLanguage } from '../i18n';
import { familyOf } from '../interiors/families';
import { nativeCityRecords } from '../nativeProducts';
import { withHandEdits } from '../nativeSceneEdits';
import type { RustTownSnapshot } from '../rustUrban';
import { HouseFitError } from '../urbanEditOptions';
import { parcelEditPending } from '../urbanEditMerge';
import { urbanSeed } from '../urbanSeeds';
import { uses } from './catalogue';
import { fitLot, visualUse, type Fitted, type Source } from './lotFit';
import type { Plot } from './plotLimit';
import { checkSharedEdits, editingPlot } from './sharedPlot';
import { drawnByWorkshop, engineScene, engineWorld, keepSource, withTownScene } from './townScene';
import { projectWorkshopEdit } from './workshopEdit';

interface Recipe {
  settings: V2Settings;
  town: string;
}
type Current = () => boolean;
/** Buildings tried in a town, so that a metropolis does not hold the run. */
const MOST = 144;
/** The draws of one building before its lot keeps the one of the engine. */
const TRIES = 4;
const SLICE_MS = 12;

/** The buildings the workshop draws by itself. The houses are those of the engine: one kind of house in a town. */
const isMonument = (b: Source): boolean => !!b.programme?.landmark || ['hospital', 'stable'].includes(familyOf(b.programme?.role ?? ''));
const isShown = (b: Source): boolean => !!b.programme?.role && !!uses[b.programme.role] && b.recipe_id === 'silhouette' && !!visualUse(b) && !b.historicalCondition && !b.programme.state && !drawnByWorkshop(b);

/** Scope membership belongs to the immutable source geometry, independently of the chosen material or seed. */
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

/** The form edit of each lot (its own, its block's, its quarter's) and the draw of the town. */
function choices(city: RustTownSnapshot, { settings, town }: Recipe) {
  const edits = new Map<string, HouseEditConfig>();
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

/** The building of the workshop for one lot, always the same for the same seeds. `ready`: called before each try, false to
 * stop. */
async function drawLot(b: Source, parcel: Parcel, edit: HouseEditConfig | undefined, salt: string, ready: () => boolean | Promise<boolean>): Promise<Fitted | undefined> {
  const key = [b.id, b.programme!.role, b.culture.culture, ...(salt ? [salt] : []), ...(edit?.seed ? ['house', edit.seed] : [])].join('|');
  for (let attempt = 0; attempt < (edit ? TRIES : 1); attempt++) {
    if (!(await ready())) return;
    try {
      const fitted = await fitLot(b, parcel, hash(key + (attempt ? '|retry' + attempt : '')) % 999999, edit);
      if (fitted) return fitted;
    } catch (error) {
      console.warn('The building of the engine is kept', b.programme?.role, error);
      return;
    }
  }
}

const drawn = new WeakMap<PlacedBuilding, { parcel: Parcel; asked: string; fitted?: Fitted }>();

/** A scene of the engine with its monuments and the buildings changed by hand. `report` names those whose lot no longer
 * takes their drawing. */
export async function drawTown(source: PlacementBatch, city: RustTownSnapshot, recipe: Recipe, current: Current, report?: (building: string) => void): Promise<PlacementBatch> {
  const { edits, salt } = choices(city, recipe),
    lots = new Map((city.partitions ?? []).flatMap(part => part.parcels.flatMap(p => (p.id ? [[p.id, p] as const] : [])))),
    onLot = new Map<string, PlacedBuilding[]>();
  for (const b of source.buildings) onLot.set(b.parcel_id, [...(onLot.get(b.parcel_id) ?? []), b]);
  const replacements = new Map<PlacedBuilding, PlacedBuilding>();
  const monuments = (source.buildings as Source[])
    .filter(b => isShown(b) && isMonument(b) && lots.has(b.parcel_id) && onLot.get(b.parcel_id)!.length === 1)
    .sort((a, b) => b.useful_area_m2 - a.useful_area_m2 || (a.id < b.id ? -1 : 1))
    .filter((b, i) => i < MOST || edits.has(b.parcel_id));
  let last = performance.now();
  const ready = async (): Promise<boolean> => {
    if (performance.now() - last > SLICE_MS) {
      await new Promise(resolve => setTimeout(resolve, 0));
      last = performance.now();
    }
    return current();
  };
  for (const b of monuments) {
    const parcel = lots.get(b.parcel_id)!,
      edit = edits.get(b.parcel_id),
      asked = JSON.stringify([salt, edit]);
    let held = drawn.get(b);
    if (held?.parcel !== parcel || held.asked !== asked) {
      held = { parcel, asked, fitted: await drawLot(b, parcel, edit, salt, ready) };
      if (!current()) return source;
      drawn.set(b, held);
    }
    if (held.fitted) replacements.set(b, held.fitted.building);
  }
  if (!current()) return source;
  const shared = new Set<string>();
  for (const b of source.buildings) {
    const edit = recipe.settings.workshopBuildings?.[houseKey(recipe.town, b.id)],
      parcel = lots.get(b.parcel_id);
    if (!edit) continue;
    try {
      if (!parcel || edit.parcel !== b.parcel_id) throw new HouseFitError('Another lot.');
      replacements.set(b, projectWorkshopEdit(b, parcel, edit));
      if (onLot.get(b.parcel_id)!.length > 1) shared.add(b.parcel_id);
    } catch {
      // The document stays in the project: an undo, or a wider lot, brings the building back.
      report?.(b.id);
    }
  }
  for (const lot of shared) {
    const peers = onLot.get(lot)!,
      edited = peers.filter(b => replacements.has(b));
    checkSharedEdits(peers, replacements);
    for (const b of edited) if (!replacements.has(b)) report?.(b.id);
  }
  if (!replacements.size) return source;
  const scene = { ...source, buildings: source.buildings.map(b => replacements.get(b) ?? b) };
  keepSource(scene, source);
  return scene;
}

/** The towns of `world` with their monuments and hand drawings. `before`: the map the run started from, whose towns left
 * alone are already drawn. */
export async function drawTowns(world: World, settings: V2Settings, current: Current, before?: World, report?: (building: string) => void): Promise<World> {
  if (world.stats['v2.cityOutput'] && !['city-buildings', 'city-houses'].includes(String(world.stats['v2.cityOutput']))) return world;
  let out = world;
  const old = nativeCityRecords(before);
  for (const [key, town] of Object.entries(nativeCityRecords(world) ?? {})) {
    if (!current()) return world;
    if (!town.scene?.buildings.length || !town.partitions || !town.layouts?.length || (before && town.scene === old?.[key]?.scene)) continue;
    const scene = await drawTown(engineScene(town)!, town, { settings, town: key }, current, report && (id => report(houseKey(key, id))));
    out = withTownScene(out, key, scene);
  }
  return current() ? out : world;
}

/** One run of the engine on towns: it starts from its own buildings, and its result takes those of the workshop. `keys`:
 * the towns it draws, all of them without a list. */
export async function runTowns(base: World | undefined, settings: V2Settings, keys: readonly string[] | undefined, run: (base: World | undefined) => Promise<World>, current: Current, report?: (building: string) => void): Promise<World> {
  const result = await run(base && engineWorld(base, keys));
  return current() ? drawTowns(result, settings, current, base, report) : result;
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

/** The die of the inspector for a building the workshop draws: a monument, or one of several buildings on a lot, which
 * the engine cannot draw alone. Undefined for the others: the engine draws their lot again. */
export async function rollBuilding(world: World, settings: V2Settings, townKey: string, id: string, current: Current, preview?: PlacedBuilding): Promise<{ world: World; settings: V2Settings } | undefined> {
  const town = nativeCityRecords(world)?.[townKey],
    scene = town?.scene,
    source = engineScene(town);
  if (!town || !scene || !source || !town.layouts?.length) return;
  const home = source.buildings.find(b => b.id === id) as Source | undefined,
    before = scene.buildings.find(b => b.id === id);
  if (!home || !before) return;
  // Another use (an inn made a fort) needs the allocation and the checks of the engine first.
  const selected = settings.urban?.local?.[townKey]?.parcels?.overrides?.parcels?.[home.parcel_id];
  if (town.editState && parcelEditPending(town.editState, home.parcel_id, selected)) return;
  if (selected?.role && selected.role !== 'auto' && selected.role !== home.programme?.role) return;
  const parcel = town.partitions?.flatMap(p => p.parcels).find(p => p.id === home.parcel_id);
  if (!parcel) return;
  const shape = editingPlot(parcel.shape, before, withHandEdits(world, townKey, scene).buildings),
    shared = !!(shape as Plot).neighbours;
  if (!shared && (!isMonument(home) || drawnByWorkshop(home))) return;
  const requests = town.sites?.filter(s => s.parcel_id === home.parcel_id),
    site = requests?.find(s => s.id === id) ?? requests?.[0];
  if (!shared && !site) return;
  const request = { ...(site ?? { surface: before.footprint, parcel_id: home.parcel_id }), ...(shared && { id }) } as NonNullable<RustTownSnapshot['sites']>[number],
    key = houseKey(townKey, request.id),
    own = settings.urban?.buildings?.[key];
  if (!own?.seed || (own.culture && own.culture !== home.culture.culture)) return;
  const { edits, salt } = choices({ ...town, sites: [request] }, { settings, town: townKey }),
    edit = edits.get(home.parcel_id);
  const lot = shared ? { ...parcel, shape } : parcel,
    footprint = outlineSignature(before),
    last = preview && outlineSignature(preview);
  // The accepted seed draws the same building again. Another arrangement first, then another outline, never a tint alone.
  let chosen: { fitted: Fitted; seed: string } | undefined,
    seed = own.seed;
  for (let attempt = 0; attempt < TRIES && current(); attempt++) {
    const fitted = await drawLot(home, lot, { ...edit, seed }, salt, current);
    const outline = fitted && outlineSignature(fitted.building);
    if (fitted && outline !== footprint && outline !== last) {
      const other = (preview ?? before).footprint.length !== fitted.building.footprint.length;
      if (other || !chosen) chosen = { fitted, seed };
      if (other) break;
    }
    seed = rerollSeed(seed, ['house']);
  }
  if (!current()) return;
  if (!chosen) {
    const french = getLanguage() === 'fr';
    if (home.programme?.role === 'defence.kasbah') throw new HouseFitError(french ? 'Aucun autre plan de kasbah ne tient ici. Relancez le dé pour essayer un autre plan.' : 'No other kasbah plan fits here. Roll again to try another plan.');
    if (shared) throw new HouseFitError(french ? 'Aucune variante ne tient dans la sous-parcelle disponible. Le bâtiment est conservé.' : 'No variant fits the available sublot. The building was kept.');
    return;
  }
  const { building, center, angle } = chosen.fitted;
  const after = { ...scene, buildings: scene.buildings.map(b => (b === before ? building : b)) };
  keepSource(after, source);
  let next = withHouseEdit(settings, key, { ...own, seed: chosen.seed });
  if (shared) {
    const document = (building as { programme?: { workshop?: { source: string } } }).programme?.workshop;
    if (!document) throw Error('Missing shared plot design');
    next = withWorkshop(next, key, { source: document.source, center, angle, parcel: home.parcel_id });
  }
  return { world: withTownScene(world, townKey, after), settings: next };
}

/** A lot drawn by the engine before it is on the map, with the buildings of the workshop. */
export async function previewLot(base: World, settings: V2Settings, town: string, lot: PlacementBatch): Promise<PlacementBatch> {
  const snapshot = nativeCityRecords(base)?.[town];
  return snapshot ? drawTown(lot, snapshot, { settings, town }, () => true) : lot;
}
