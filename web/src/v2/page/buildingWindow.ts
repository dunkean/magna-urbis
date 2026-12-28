/**
 * The building window: one building at a time, generated (culture, building type, house model and variant, seed) or
 * inspected (the building selected on the map), with its name and key data, a slowly turning 3D view and its plan.
 * Generation uses the town's volumes on a free plot. A dwelling can also show a separate detailed model.
 */
import type { PageActions, PageState } from './contract';
import type { HouseConfig, Point, Polygon } from '../../../../rust/bridge/housesContract';
import type { ArchitectureFunction, ArchitectureProgramme, PlacedBuilding, PlacementBatch, PlacementRequest } from '../../../../rust/bridge/urbanArchitecture';
import type { BuildingStyleIndex } from '../../../../rust/bridge/buildingStyles';
import type { ExecutionRuntime } from '../../ui/executionProfile';
import { applyHouseEdit, mergeHouseEdits, type HouseEditConfig } from '../../../../rust/bridge/urbanHouseEdits';
import { getLanguage, insertHTML, numberLocale, onLanguageChange, registerMessages, translate } from '../i18n';
import { displayUnit, formatDistance, getDistanceUnit, onUnitsChange, unitFactor } from '../units';
import { describeUrbanBuilding } from '../../render/buildingInspection';
import { city3dKind, city3dScene } from '../../render/city3d/scene';
import { orientedBox, surfaceArea } from '../../render/city3d/roofGeometry';
import type { MassingPiece, MassingRoof } from '../../render/cityMassing';
import { siteVisualScene } from '../../ui/urbanSilhouettes';
import { buildingSignature, sameBody, townUrban } from '../edits';
import { buildingParcel, entityFacts } from '../entityFacts';
import type { Entity, TownHit } from '../entityPick';
import { buildingTypeOf, compatibleBuildingTypes } from '../urbanEditOptions';
import { mountUrbanControls, catalogueChoiceLabel, type UrbanControls } from '../urbanControls';
import { catalogueIdName, houseControlDefaults } from '../urbanControlSchema';
import { houseModelLabel, houseVariantLabel } from '../houseCatalogueNames';
import { urbanCultureLabel } from '../urbanLabelNames';
import { urbanRoleChoices } from '../urbanRoleNames';
import { HOUSE_PREVIEW_EVENT, housePreview } from './housePreview';
import type { BuildingTurntable } from '../buildingPreview';
import { BuildingPreviewDetails } from '../buildingPreviewDetail';
import { drawBuildingPlan, type BuildingPlan } from '../buildingPreviewPlan';
import { hasInterior, houseAt, houseOf, placedAt, roleOf, shownScene, type House } from '../interiors/card';
import { buildingAppearance, openHouse } from '../interiors/open';
import { M as INSIDE } from '../interiors/messages';
import { $ } from './dom';
import { farmPlacedBuildings } from '../../render/farmRoofs';
import { CASTLE, CASTLE_MIN, castlePlan } from '../standaloneCastle';
import { standaloneFarmstead, nextStandaloneId, standaloneBuildingsOf, standaloneVolume, validateStandaloneBuilding, checkStandalonePlacement, type StandaloneBuilding } from '../standaloneBuildings';
import { cancelStandalonePlacement, checkMessage, deleteStandalone, mountStandaloneSync, rotatedPlan, saveStandalone, startStandalonePlacement } from './standalonePlacement';
import '../buildingWindow.css';

registerMessages(
  Object.fromEntries(
    Object.entries({
      'Building window': 'Fenêtre bâtiment',
      'Building window: generate one building, or see the building selected on the map, in 3D and in plan.': 'Fenêtre bâtiment : générer un bâtiment, ou voir le bâtiment sélectionné sur la carte, en 3D et en plan.',
      'Close the building window': 'Fermer la fenêtre bâtiment',
      Generate: 'Générer',
      'European castle': 'Château européen',
      'Castle lots must measure at least 36 m on each side.': 'Le lot du château doit mesurer au moins 36 m de côté.',
      'Selected building': 'Bâtiment sélectionné',
      'Generated building': 'Bâtiment généré',
      'Lot width (m)': 'Largeur du lot (m)',
      'Lot depth (m)': 'Profondeur du lot (m)',
      'Building seed': 'Graine du bâtiment',
      'Generate the building': 'Générer le bâtiment',
      'Generating the building…': 'Génération du bâtiment…',
      'Loading 3D preview…': 'Chargement de l’aperçu 3D…',
      'Back to city volume': 'Retour au volume urbain',
      'Return to the city volume to place this building.': 'Revenez au volume urbain pour placer ce bâtiment.',
      'A watchtower needs at least 8 m on each side.': 'Une tour de guet exige au moins 8 m de chaque côté.',
      'This type is an open space.': 'Ce type correspond à un espace libre.',
      'No standalone building fits this lot. Try another size or type.': 'Aucun bâtiment isolé ne tient sur cette parcelle. Essayez une autre taille ou un autre type.',
      'Load exterior detail': 'Charger le détail extérieur',
      'Loading exterior detail…': 'Chargement du détail extérieur…',
      'Retry 3D preview': 'Réessayer l’aperçu 3D',
      'Select a building on the map with the Select tool to see it here.': 'Sélectionnez un bâtiment sur la carte avec l’outil Sélectionner pour le voir ici.',
      'Select on the map': 'Sélectionner sur la carte',
      'Pause the rotation': 'Mettre la rotation en pause',
      'Resume the rotation': 'Reprendre la rotation',
      'Drag to turn, scroll to zoom.': 'Faites glisser pour tourner, la molette pour zoomer.',
      'No building on this lot: {reason}': 'Aucun bâtiment sur ce lot : {reason}',
      'The engine left this lot open.': 'Le moteur a laissé ce lot libre.',
      'This building has no 3D volume.': 'Ce bâtiment n’a pas de volume 3D.',
      'Native detail unavailable: {error}': 'Détail natif indisponible : {error}',
      '3D preview unavailable: {error}': 'Aperçu 3D indisponible : {error}',
      'WebGL2 is unavailable.': 'WebGL2 est indisponible.',
      'The WebGL context was lost.': 'Le contexte WebGL a été perdu.',
      'The 3D preview could not be loaded.': 'L’aperçu 3D n’a pas pu être chargé.',
      'Plan seen from above: footprint, roof outline, ridges and lot.': 'Plan vu de dessus : emprise, contour du toit, faîtages et lot.',
      'Architecture pack': 'Pack architectural',
      Model: 'Modèle',
      Function: 'Fonction',
      Floors: 'Niveaux',
      Footprint: 'Emprise',
      Dimensions: 'Dimensions',
      'Roof systems': 'Toitures',
      Materials: 'Matériaux',
      Capacity: 'Capacité',
      '{units} household(s) · {area} useful': '{units} ménage(s) · {area} utiles',
      'City volume': 'Volume urbain',
      'Architectural plan': 'Plan architectural',
      Detailed: 'Détaillé',
      Detail: 'Détail',
      Domestic: 'Habitat',
      'Domestic and shop': 'Habitat et boutique',
      Craft: 'Artisanat',
      Storage: 'Entrepôt',
      Collective: 'Collectif',
      Unbuilt: 'Non bâti',
      'Replace with this building': 'Remplacer par ce bâtiment',
      'Turn with R / Shift+R while placing.': 'Tournez avec R / Maj+R pendant la pose.',
    }).map(([en, fr]) => [en, { en, fr }]),
  ),
);

const ICON =
  '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" d="M3.5 11 11 4.5l7.5 6.5M5.5 9.5V19h6"/><path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" d="m14 20.5.6-3 5-5 2.4 2.4-5 5z"/></svg>';
export const PICKED_EVENT = 'v2-building-picked';
/** The lot of a generated building is centred here (map metres): every coordinate stays positive. */
const LOT_CENTRE = 4096;
const FORM_KEY = 'building-window',
  FORM_ID = 'generated';
const FUNCTION_NAMES: Record<ArchitectureFunction, string> = { domestic: 'Domestic', mixed: 'Domestic and shop', workshop: 'Craft', warehouse: 'Storage', collective: 'Collective', open_space: 'Unbuilt' };
/** The building the map selection holds (entity sheet pick, refresh and close; house inspector), null once cleared. One
 * page state, read by the window when it opens and followed while it is open. */
export function pickBuilding(state: PageState, hit: TownHit | null): void {
  const previous = state.pickedBuilding;
  if (previous === hit || (previous && hit && previous.settlement === hit.settlement && previous.index === hit.index && previous.building === hit.building)) return;
  state.pickedBuilding = hit;
  window.dispatchEvent(new Event(PICKED_EVENT));
}
/** The picked building while it is still the displayed world's. */
function currentPick(state: PageState): TownHit | undefined {
  const hit = state.pickedBuilding;
  return hit && state.world && townUrban(state.world, hit.settlement)?.buildings[hit.index] === hit.building ? hit : undefined;
}

type RetainedBuilding = TownHit['building'] & { nativeId?: string; nativeRequestId?: string };

/** Rebind a pick by identity after regeneration. A reused array offset or nearby footprint is insufficient. */
export function refreshedBuildingPick(world: NonNullable<PageState['world']>, hit: TownHit): TownHit | undefined {
  const buildings = townUrban(world, hit.settlement)?.buildings as RetainedBuilding[] | undefined;
  if (!buildings) return;
  if (buildings[hit.index] === hit.building) return hit;
  const before = hit.building as RetainedBuilding;
  if (before.nativeId) {
    const index = sameBody(buildings, before, building => building.nativeId === before.nativeId);
    if (index >= 0) return { settlement: hit.settlement, index, building: buildings[index] };
    if (!before.nativeRequestId) return;
  }
  const signature = !before.nativeId && !before.nativeRequestId ? buildingSignature(before) : undefined;
  let index = -1;
  for (let i = 0; i < buildings.length; i++) {
    const candidate = buildings[i];
    const same = before.nativeRequestId ? candidate.nativeRequestId === before.nativeRequestId : !candidate.nativeId && !candidate.nativeRequestId && buildingSignature(candidate) === signature;
    if (!same) continue;
    if (index >= 0) return;
    index = i;
  }
  if (index >= 0) return { settlement: hit.settlement, index, building: buildings[index] };
}

/** The architecture function of a building type in a culture: the programme's lot function (urbanEditOptions
 * buildingTypeOf), market and common lots becoming open space as in the site stage (building_sites/index.rs). */
function functionOf(culture: string, role: string): ArchitectureFunction {
  const own = buildingTypeOf(culture, role).function;
  return (own === 'market' || own === 'common' ? 'open_space' : own in FUNCTION_NAMES ? own : 'collective') as ArchitectureFunction;
}
/** A lot that holds the type's declared useful area on two storeys, never under 10 x 16 m. */
function lotOf(culture: string, role: string): [number, number] {
  if (role === CASTLE) return [52, 64];
  if (role === 'dwelling.farm') return [32, 40];
  if (role.startsWith('dwelling')) return [12, 18];
  const side = Math.sqrt(((buildingTypeOf(culture, role).area ?? 600) / 2) * 1.6);
  return [Math.max(10, Math.round(side)), Math.max(16, Math.round(side * 1.3))];
}
/** A house model's name and its variant's, in the page language (the style index and catalogue labels are French). */
function modelName(info: ReturnType<typeof describeUrbanBuilding>): string {
  const language = getLanguage(),
    variant = info.variantLabel ? houseVariantLabel(info.variantLabel, language) : info.variantId !== 'default' ? info.variantId : '';
  return `${houseModelLabel(info.recipeId, info.label ?? catalogueIdName(info.recipeId), language)}${variant ? ` · ${variant}` : ''}`;
}
const NATIVE_INSPECTED_SKIP = new Set(['Culture', 'Building type', 'Floors', 'Height', 'Footprint']);
const INSPECTED_SKIP = new Set([...NATIVE_INSPECTED_SKIP, 'Architecture pack', 'Function']);
const roleLabel = (role: string): string => (role === CASTLE ? translate('European castle') : translate(urbanRoleChoices().find(choice => choice.value === role)?.label ?? role));
const rectangle = (width: number, depth: number): Polygon => {
  const x0 = LOT_CENTRE - width / 2,
    x1 = LOT_CENTRE + width / 2,
    y0 = LOT_CENTRE - depth / 2,
    y1 = LOT_CENTRE + depth / 2;
  return {
    outer: [
      { x: x0, y: y0 },
      { x: x1, y: y0 },
      { x: x1, y: y1 },
      { x: x0, y: y1 },
    ],
    holes: [],
  };
};

function freshSeed(previous: string): string {
  const seed = Math.floor(Math.random() * 36 ** 8)
    .toString(36)
    .padStart(8, '0');
  return seed === previous ? `${seed}-1` : seed;
}

/** The same single-lot request for an explicit reroll or an edit of the current house. */
export function generatedBuildingRequest(lot: Polygon, kind: string, culture: string, config: HouseConfig, reroll = false): PlacementRequest {
  if (reroll) config = { ...config, seed: freshSeed(config.seed) };
  const land = [lot],
    front = lot.outer,
    fn = functionOf(culture, kind);
  return applyHouseEdit(
    {
      id: FORM_ID,
      parcel_id: FORM_ID,
      cadastral: land,
      buildable: land,
      reserves: [],
      roof_domain: land,
      accesses: [{ id: 'street', segment: [front[3], front[2]], kind: 'public', width_m: 6 }],
      party_boundaries: [],
      neighbors: [],
      culture: { culture, pack: config.pack, mode: config.mode, borrowing: null },
      function: fn,
      seed: config.seed,
      terrain: { origin: { x: LOT_CENTRE, y: LOT_CENTRE }, ground_z_m: 0, gradient: [0, 0], water_z_m: null, max_foundation_step_m: 1.5 },
      parcel_fit: true,
      programme: { role: kind, wealth: 0.5, ...(fn === 'domestic' ? { households: 1 } : {}) },
    },
    config,
  );
}

const VOLUME_ROOFS: Record<NonNullable<TownHit['building']['roof']>, MassingRoof> = {
  gable: 'gable',
  hip: 'hip',
  flat: 'flat',
  dome: 'dome',
  pyramidal: 'pyramid',
  pagoda: 'hip',
  'thatch-round': 'cone',
  none: 'flat',
  'tiled-hip': 'hip',
  conical: 'cone',
  barrel: 'barrel',
  terraced: 'flat',
};

/** Map buildings with only an urban footprint still have a city volume, using the map's massing renderer. */
export function cityVolumePreview(building: TownHit['building'], id: string, culture: string): { scene: PlacementBatch; plan: BuildingPlan } | undefined {
  const footprint = [{ outer: building.poly, holes: building.courtyards ?? [] }],
    box = orientedBox(building.poly);
  if (!box || !Number.isFinite(box.area) || surfaceArea(footprint) <= 0) return;
  const shape = (building.roof && VOLUME_ROOFS[building.roof]) || 'gable',
    roof = shape !== 'flat' && footprint[0].holes.length ? 'ring' : shape,
    floors = Math.max(1, building.storeys ?? 1),
    height = building.height != null && Number.isFinite(building.height) && building.height > 0 ? building.height : undefined,
    pitch = roof === 'dome' || roof === 'barrel' ? 1 : 0.65,
    rise = roof === 'flat' ? 0 : Math.min(7, box.halfWidth * pitch, height === undefined ? Infinity : height * 0.6);
  const eave = height === undefined ? (building.roof === 'none' ? 1.2 : 3 * floors) : height - rise;
  const ridges: [Point, Point][] = [];
  if (roof === 'gable' || roof === 'hip' || roof === 'barrel') {
    const half = roof === 'hip' ? Math.max(0, box.half - box.halfWidth) : box.half,
      end = (distance: number): Point => ({ x: box.center.x + box.axis.x * distance, y: box.center.y + box.axis.y * distance });
    if (half > 0) ridges.push([end(-half), end(half)]);
  }
  const fn: ArchitectureFunction = Object.hasOwn(FUNCTION_NAMES, building.kind) ? (building.kind as ArchitectureFunction) : building.kind === 'house' || building.kind === 'outbuilding' ? 'domestic' : 'collective';
  const programme: ArchitectureProgramme & { massing: MassingPiece[] } = {
    massing: [{ floors, eave_m: eave, rise_m: rise, roof, wall: building.material ?? 'plaster', cover: building.roof === 'thatch-round' ? 'thatch' : roof === 'flat' ? 'earth' : 'tile', ridges: ridges.map(([a, b]) => [a.x, a.y, b.x, b.y]) }],
  };
  const scene = siteVisualScene([{ id, parcel_id: id, offset: 0, function: fn, culture: { culture, pack: '', mode: 'historical_inspired', borrowing: null }, programme, surface: footprint, preview: true, ground_z_m: 0, entrance: box.center, access_id: '' }]);
  scene.buildings[0].transform = { origin: box.center, orientation_deg: ((building.orientation ?? Math.atan2(box.axis.y, box.axis.x)) * 180) / Math.PI };
  return { scene, plan: { footprint, roof: footprint, ridges, function: fn } };
}

/** What the window shows: the selected entity's facts, the architecture rows of `scene`'s building, its native exterior
 * once realized (`detail`), its plan and a note. */
interface Shown {
  title?: string;
  entity?: Entity;
  scene?: PlacementBatch;
  /** `role`: the building type id when the building does not carry its programme. */
  rows?: { index?: BuildingStyleIndex; skip?: ReadonlySet<string>; role?: string };
  detail?: PlacedBuilding;
  detailError?: string;
  runtime?: ExecutionRuntime;
  display?: { detail?: PlacedBuilding; scene: ReturnType<typeof city3dScene> };
  plan?: BuildingPlan;
  note?: string;
  /** The inputs a generated building was made from (standalone placement records them). */
  castle?: StandaloneBuilding;
  ruins?: ReturnType<typeof city3dScene>;
  made?: StandaloneBuilding;
  dwelling?: PlacementRequest;
  detailScene?: PlacementBatch;
}

let openPlacing = (): void => {};
/** Opens the building window on a new building to place, whatever is selected on the map. */
export const placeNewBuilding = (): void => openPlacing();

export function mountBuildingWindow(state: PageState, actions: PageActions): void {
  insertHTML(
    $('#select-tool'),
    'afterend',
    `<button id="building-window-tool" type="button" class="measure-tool-button" aria-pressed="false" aria-label="Building window" title="Building window: generate one building, or see the building selected on the map, in 3D and in plan.">${ICON}</button>`,
  );
  const tool = $<HTMLButtonElement>('#building-window-tool');
  const details = new BuildingPreviewDetails();
  mountStandaloneSync(state, actions);
  let open: ReturnType<typeof openWindow> | undefined;
  let refreshing = false;
  const show = (placing: boolean): void => {
    open = openWindow(state, actions, details, placing, () => {
      open = undefined;
      tool.setAttribute('aria-pressed', 'false');
    });
    tool.setAttribute('aria-pressed', 'true');
  };
  tool.onclick = () => (open ? open.close() : show(false));
  openPlacing = () => (open ? open.place() : show(true));
  window.addEventListener(PICKED_EVENT, () => {
    if (!refreshing) open?.follow();
  });
  // The entity sheet also follows world updates, by point. The preview keeps the exact building that was selected.
  const refreshEntitySheet = actions.refreshEntitySheet;
  actions.refreshEntitySheet = () => {
    refreshing = true;
    try {
      refreshEntitySheet();
    } finally {
      refreshing = false;
      open?.refresh();
    }
  };
  window.addEventListener('v2-recipe-change', () => open?.refresh());
  window.addEventListener(HOUSE_PREVIEW_EVENT, () => open?.follow());
}

function openWindow(state: PageState, actions: PageActions, details: BuildingPreviewDetails, placing: boolean, closed: () => void): { follow(): void; refresh(): void; close(): void; place(): void } {
  const root = document.createElement('aside');
  root.id = 'building-window';
  root.className = 'building-window glass';
  root.setAttribute('aria-labelledby', 'building-window-type building-window-title');
  insertHTML(
    root,
    'beforeend',
    `<header class="building-window-head"><div><span class="eyebrow" id="building-window-type" data-l10n-keep></span><h2 id="building-window-title" data-l10n-keep></h2></div><button type="button" class="quiet building-window-close" aria-label="Close the building window" title="Close the building window">×</button></header>
<div class="building-window-tabs" role="tablist"><button type="button" role="tab" data-mode="generate">Generate</button><button type="button" role="tab" data-mode="inspect">Selected building</button></div>
<div class="building-window-body" tabindex="0">
<div class="building-window-3d-error" hidden><p class="hint" role="status" data-l10n-keep></p><button type="button" class="small building-window-retry">Retry 3D preview</button></div>
<div class="building-window-views" hidden>
  <div class="building-window-3d" hidden>
    <canvas aria-label="Drag to turn, scroll to zoom." title="Drag to turn, scroll to zoom." hidden></canvas>
    <p class="hint building-window-loading" role="status" hidden>Loading 3D preview…</p>
    <button type="button" class="quiet small building-window-spin" aria-pressed="true" hidden>❚❚</button>
  </div>
  <canvas class="building-window-plan" aria-label="Plan seen from above: footprint, roof outline, ridges and lot." title="Plan seen from above: footprint, roof outline, ridges and lot." hidden></canvas>
</div>
<button type="button" class="small building-window-inside" hidden></button>
<button type="button" class="small building-window-detail" hidden>Load exterior detail</button>
<p class="hint building-window-note" role="status" data-l10n-keep hidden></p>
<section class="building-window-generate" hidden><label class="label" for="building-window-role">Building type</label><select id="building-window-role"></select><div class="control-grid"><div><label class="label" for="building-window-width">Lot width (m)</label><input id="building-window-width" type="number" min="4" max="200" step="1"></div><div><label class="label" for="building-window-depth">Lot depth (m)</label><input id="building-window-depth" type="number" min="4" max="200" step="1"></div></div><label class="label" for="building-window-seed">Building seed</label><input id="building-window-seed" type="text" maxlength="200" spellcheck="false"><div class="building-window-form"></div></section>
<section class="building-window-place" hidden><h3 class="label">Place on the map</h3><label class="checkline"><input id="building-window-ruin" type="checkbox"><span>Ruin</span></label><label class="label" for="building-window-angle">Rotation (°)</label><input id="building-window-angle" type="number" min="-360" max="360" step="15" value="0" title="Turn with R / Shift+R while placing."><button type="button" class="small building-window-place-run" title="Place this building on the map, outside the towns.">Place on the map</button><label class="label" for="building-window-placed">Placed buildings</label><select id="building-window-placed"></select><p class="hint building-window-placed-empty">No building placed yet.</p><div class="building-window-placed-actions"><button type="button" class="small quiet" data-placed="move">Move</button><button type="button" class="small quiet" data-placed="apply">Apply rotation and ruin</button><button type="button" class="small quiet" data-placed="replace">Replace with this building</button><button type="button" class="small quiet" data-placed="delete">Delete</button></div><p class="hint building-window-place-status" role="status" data-l10n-keep hidden></p></section>
<dl class="local-facts-grid building-window-facts" data-l10n-keep></dl>
<section class="building-window-inspect" hidden><p class="hint">Select a building on the map with the Select tool to see it here.</p><button type="button" class="small building-window-pick">Select on the map</button></section></div>
<button type="button" class="primary building-window-run" hidden>Generate the building</button>`,
  );
  $('.map-area').append(root);
  const q = <T extends HTMLElement>(selector: string): T => root.querySelector<T>(selector)!;
  const body = q<HTMLElement>('.building-window-body'),
    views = q<HTMLElement>('.building-window-views'),
    view3d = q<HTMLElement>('.building-window-3d'),
    previewError = q<HTMLElement>('.building-window-3d-error'),
    previewLoading = q<HTMLElement>('.building-window-loading'),
    detailButton = q<HTMLButtonElement>('.building-window-detail'),
    insideButton = q<HTMLButtonElement>('.building-window-inside'),
    note = q<HTMLElement>('.building-window-note'),
    facts = q<HTMLElement>('.building-window-facts'),
    planCanvas = q<HTMLCanvasElement>('.building-window-plan'),
    run = q<HTMLButtonElement>('.building-window-run'),
    spin = q<HTMLButtonElement>('.building-window-spin');
  let viewCanvas = q<HTMLCanvasElement>('.building-window-3d canvas'),
    turntable: BuildingTurntable | undefined,
    turntableError = '',
    previewLoadingTask: Promise<void> | undefined,
    spinning = true;

  // The form edits a private copy of the settings.
  const scope = () => ({ kind: 'building' as const, key: FORM_KEY, id: FORM_ID, defaults: { culture: state.settings.options.culture } });
  const scratch = { ...state.settings, urban: { ...state.settings.urban, backend: state.settings.urban?.backend ?? state.settings.runtime?.backend ?? ('rust' as const), buildings: { [`${FORM_KEY}/${FORM_ID}`]: {} as HouseEditConfig } } };
  const own = (): HouseEditConfig => scratch.urban.buildings[`${FORM_KEY}/${FORM_ID}`] ?? {};
  const culture = (): string => {
    const chosen = own().culture;
    return chosen && chosen !== 'site' ? chosen : state.settings.options.culture;
  };
  let form: UrbanControls | undefined,
    formCulture = '';
  const mountForm = (): void => {
    form?.dispose();
    formCulture = culture();
    form = mountUrbanControls(
      q('.building-window-form'),
      () => scratch,
      () => {
        // Regroup the roles for the new culture.
        if (culture() !== formCulture) {
          mountForm();
          fillRoles();
        } else form?.sync();
        if (mode === 'generate') void generate();
        else generated = undefined;
      },
      scope(),
      { cityVolume: true, extras: [] },
    );
  };
  const role = q<HTMLSelectElement>('#building-window-role'),
    width = q<HTMLInputElement>('#building-window-width'),
    depth = q<HTMLInputElement>('#building-window-depth'),
    seed = q<HTMLInputElement>('#building-window-seed');
  const fillRoles = (): void => {
    const current = role.value || 'dwelling';
    role.replaceChildren(new Option(translate('European castle'), CASTLE));
    const groups = new Map<string, HTMLOptGroupElement>();
    for (const choice of compatibleBuildingTypes({ culture: culture(), fallbackCulture: state.settings.options.culture, architecture: 'silhouette' })) {
      const option = new Option(translate(choice.label), choice.value);
      if (!choice.group) role.append(option);
      else {
        let group = groups.get(choice.group);
        if (!group) {
          group = document.createElement('optgroup');
          group.label = translate(choice.group);
          groups.set(choice.group, group);
          role.append(group);
        }
        group.append(option);
      }
    }
    role.value = Array.from(role.options).some(option => option.value === current) ? current : 'dwelling';
  };
  const sizeLot = (): void => {
    [width.valueAsNumber, depth.valueAsNumber] = lotOf(culture(), role.value);
  };
  role.onchange = () => {
    sizeLot();
    void generate();
  };
  width.onchange = depth.onchange = seed.onchange = () => void generate();
  seed.value = `${state.settings.options.seed}/building`;
  run.onclick = () => {
    body.scrollTop = 0;
    void generate(true);
  };

  const runtime = (): ExecutionRuntime | undefined => ((state.settings.urban?.backend ?? state.settings.runtime?.backend) === 'native' ? { profile: 'local', server: state.settings.runtime?.localServer ?? 'http://127.0.0.1:8791' } : undefined);
  const styles = new Map<string, Promise<BuildingStyleIndex | undefined>>();
  function styleIndex(source?: ExecutionRuntime): Promise<BuildingStyleIndex | undefined> {
    const key = source?.profile === 'local' ? source.server : 'wasm';
    const cached = styles.get(key);
    if (cached) return cached;
    const requested = import('../../../../rust/bridge/architecture')
      .then(m => m.architecturalStyleIndex(source))
      .catch(() => {
        styles.delete(key);
        return undefined;
      });
    styles.set(key, requested);
    return requested;
  }

  let mode: 'generate' | 'inspect' = !placing && currentPick(state) ? 'inspect' : 'generate',
    generated: Shown | undefined,
    inspected: Shown | undefined,
    inspectedWorld = state.world,
    inspectedBatch: PlacementBatch | undefined,
    generation: AbortController | undefined,
    detailRequest: { shown: Shown; controller: AbortController } | undefined,
    reconciling = false,
    alive = true;
  const active = (): Shown | undefined => (mode === 'generate' ? generated : inspected);
  function cancelDetail(): void {
    detailRequest?.controller.abort();
    detailRequest = undefined;
  }
  function cancelGeneration(): void {
    if (!generation) return;
    generation.abort();
    generation = undefined;
    generated = undefined;
  }
  const number = (value: number, decimals = 0): string => value.toLocaleString(numberLocale(), { maximumFractionDigits: decimals });
  const metres = (value: number): string => formatDistance(value, getDistanceUnit(), numberLocale());
  const surface = (value: number): string => {
    const unit = displayUnit('m²', getDistanceUnit());
    return `${number(value / unitFactor(unit))} ${unit}`;
  };

  /** The architecture rows of a retained building, after the facts its caller already gives. */
  function architectureRows(shown: Shown): [string, string][] {
    const building = shown.detail ?? shown.scene?.buildings[0];
    if (!building || !shown.rows) return [];
    const { index, skip = new Set(), role } = shown.rows,
      info = describeUrbanBuilding(building, index),
      typeId = role ?? info.programme?.role ?? undefined,
      g = info.geometry,
      floors = g.floors ?? shown.made?.storeys,
      height = g.heightM ?? shown.made?.height,
      catalogue = { packs: [], recipes: [], materials: shown.scene?.materials ?? [] };
    const rows: [string, string | undefined][] = [
      ['Culture', translate(urbanCultureLabel(info.culture.culture))],
      ['Architecture pack', catalogueChoiceLabel(catalogue, 'pack', info.culture.pack)],
      ['Building type', typeId && roleLabel(typeId)],
      ['Function', translate(FUNCTION_NAMES[info.function] ?? info.function)],
      ['Model', info.validation === 'preview' ? undefined : modelName(info)],
      ['Detail', translate(info.validation === 'preview' ? 'City volume' : shown.detail || info.validation === 'native' ? 'Detailed' : 'Architectural plan')],
      ['Floors', floors == null ? undefined : number(floors)],
      ['Height', height == null ? undefined : metres(height)],
      ['Footprint', surface(g.footprintAreaM2)],
      ['Dimensions', g.widthM !== null && g.depthM !== null ? `${metres(g.widthM)} × ${metres(g.depthM)}` : undefined],
      ['Roof systems', info.roofSystems.map(id => catalogueChoiceLabel(catalogue, 'overrides.roof', id)).join(', ') || undefined],
      ['Materials', [...new Set(Object.values(info.materials.bySlot).flat())].map(id => catalogueChoiceLabel(catalogue, 'overrides.frame', id)).join(', ') || undefined],
      [
        'Capacity',
        info.capacity.status === 'native'
          ? translate('{units} household(s) · {area} useful')
              .replace('{units}', number(info.capacity.domesticUnits ?? 0))
              .replace('{area}', surface(info.capacity.usefulAreaM2 ?? 0))
          : undefined,
      ],
    ];
    return rows.filter((row): row is [string, string] => !!row[1] && !skip.has(row[0])).map(([label, value]) => [translate(label), value]);
  }
  function render(): void {
    if (!alive) return;
    if (mode === 'inspect' && inspected && inspectedWorld !== state.world) {
      refresh();
      return;
    }
    root.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach(tab => tab.setAttribute('aria-selected', String(tab.dataset.mode === mode)));
    run.hidden = q<HTMLElement>('.building-window-generate').hidden = q<HTMLElement>('.building-window-place').hidden = mode !== 'generate';
    if (mode === 'generate') syncPlacement();
    q<HTMLElement>('.building-window-inspect').hidden = mode !== 'inspect' || !!inspected;
    const shown = active();
    const sheet = shown?.entity && state.world ? entityFacts(shown.entity, { world: state.world, settings: state.settings, reachedPopulation: actions.reachedPopulation }) : undefined,
      title = sheet?.title ?? shown?.title;
    q('#building-window-type').textContent = sheet?.type ?? translate(shown ? 'Generated building' : 'Building window');
    q('#building-window-title').textContent = title ?? '';
    q('#building-window-title').hidden = !title;
    facts.replaceChildren();
    for (const [label, value] of [...(sheet?.facts ?? []), ...(shown ? architectureRows(shown) : [])]) {
      const term = document.createElement('dt'),
        detail = document.createElement('dd');
      term.textContent = label;
      detail.textContent = value;
      facts.append(term, detail);
    }
    facts.hidden = !facts.childElementCount;
    const scene = shown?.scene;
    view3d.hidden = !scene || !!turntableError;
    viewCanvas.hidden = !turntable;
    spin.hidden = !turntable;
    previewLoading.hidden = !!turntable || view3d.hidden;
    planCanvas.hidden = !shown?.plan;
    views.hidden = view3d.hidden && planCanvas.hidden;
    previewError.hidden = !scene || !turntableError;
    previewError.querySelector('p')!.textContent = previewError.hidden ? '' : translate('3D preview unavailable: {error}').replace('{error}', translate(turntableError));
    const base = scene?.buildings[0],
      detailLoading = !!detailRequest && detailRequest.shown === shown;
    const broken = mode === 'generate' && ruin.checked;
    detailButton.hidden = broken || !base || !shown || !canLoadDetail(shown, base);
    insideButton.hidden = broken || !insideRole(shown);
    insideButton.textContent = translate(INSIDE.open);
    insideButton.title = translate(INSIDE.openHelp);
    detailButton.disabled = detailLoading;
    detailButton.textContent = translate(shown?.detailScene ? 'Back to city volume' : detailLoading ? 'Loading exterior detail…' : 'Load exterior detail');
    const message = detailLoading
      ? translate('Loading exterior detail…')
      : shown?.detailError
        ? translate('Native detail unavailable: {error}').replace('{error}', shown.detailError)
        : shown?.detailScene
          ? translate('Return to the city volume to place this building.')
          : shown?.note;
    note.hidden = !message;
    note.textContent = message ?? '';
    updateSpin();
    drawPlan();
    if (turntable) {
      try {
        if (broken && scene && shown) {
          if (!shown.ruins) {
            const draft = draftOf('standalone-preview');
            if (draft) {
              draft.center = { x: LOT_CENTRE, y: LOT_CENTRE };
              draft.angle = 0;
              const buildings = farmPlacedBuildings([standaloneFarmstead(draft)], () => 0);
              shown.ruins = city3dScene({ schema_version: '1', generator_version: 'silhouette', buildings, refusals: [], open_spaces: [] });
            }
          }
        } else if (scene && shown && (!shown.display || shown.display.detail !== shown.detail)) {
          const detail = shown.detail;
          shown.display = { detail, scene: city3dScene(shown.detailScene ?? scene, { details: detail && new Map([[detail.id, detail]]) }) };
        }
        turntable.show(broken ? shown?.ruins : shown?.display?.scene, buildingAppearance(state), shown);
      } catch (error) {
        showPreviewError(error);
      }
    } else if (scene && !turntableError) {
      loadPreview();
    }
  }

  let drawnPlan: BuildingPlan | undefined,
    planWidth = 0,
    planHeight = 0,
    planAngle = 0;
  function drawPlan(): void {
    if (planCanvas.hidden || !alive) return;
    const shown = active();
    const plan = shown?.detailScene && shown.detail ? { footprint: shown.detail.footprint, roof: shown.detail.roof_footprint, ridges: shown.detail.cartographic?.ridges, parcel: shown.plan?.parcel, entrance: shown.detail.entrance, function: shown.detail.function } : shown?.plan,
      width = planCanvas.clientWidth,
      height = planCanvas.clientHeight,
      // The generated building is shown turned as it will stand on the map.
      turn = mode === 'generate' ? placementAngle() : 0;
    if (!width || !height || (plan === drawnPlan && width === planWidth && height === planHeight && turn === planAngle)) return;
    drawBuildingPlan(planCanvas, plan && turn ? rotatedPlan(plan, turn, { x: LOT_CENTRE, y: LOT_CENTRE }) : plan);
    drawnPlan = plan;
    planWidth = width;
    planHeight = height;
    planAngle = turn;
  }

  // Standalone placement (E30): the generated building, intact or in ruins, placed outside the towns.
  const ruin = q<HTMLInputElement>('#building-window-ruin'),
    angleInput = q<HTMLInputElement>('#building-window-angle'),
    placeButton = q<HTMLButtonElement>('.building-window-place-run'),
    placedList = q<HTMLSelectElement>('#building-window-placed'),
    placedEmpty = q<HTMLElement>('.building-window-placed-empty'),
    placedActions = q<HTMLElement>('.building-window-placed-actions'),
    placeStatus = q<HTMLElement>('.building-window-place-status');
  let onMap = false;
  function placementAngle(): number {
    const value = angleInput.valueAsNumber;
    return Number.isFinite(value) ? Math.max(-360, Math.min(360, value)) : 0;
  }
  const placedBuildings = (): StandaloneBuilding[] => standaloneBuildingsOf(state.settings);
  const selectedPlaced = (): StandaloneBuilding | undefined => placedBuildings().find(b => b.id === placedList.value);
  const placedLabel = (b: StandaloneBuilding): string => {
    const type = `${roleLabel(b.role)} · ${translate(urbanCultureLabel(b.culture))}`;
    return b.ruin ? translate('{type} in ruins').replace('{type}', type) : type;
  };
  /** The generated building as a standalone record (no position yet). */
  function draftOf(id = nextStandaloneId(state.settings)): StandaloneBuilding | undefined {
    const draft = generated?.castle ?? generated?.made;
    if (!draft || generated?.detailScene) return;
    return { ...draft, id, center: { x: 0, y: 0 }, angle: placementAngle(), ruin: ruin.checked };
  }
  let settling: ReturnType<typeof setTimeout> | undefined;
  function syncPlacement(): void {
    clearTimeout(settling);
    // A narrow screen needs the map to place the building on.
    root.classList.toggle('building-window-placing', onMap);
    // Refreshed in the middle of an edit (a road, an undo): the buttons come back once it is done.
    if (state.busy && root.isConnected) settling = setTimeout(syncPlacement, 200);
    const list = placedBuildings(),
      current = placedList.value;
    placedList.replaceChildren(...list.map(b => new Option(placedLabel(b), b.id)));
    if (list.some(b => b.id === current)) placedList.value = current;
    placedList.hidden = placedActions.hidden = !list.length;
    placedEmpty.hidden = !!list.length;
    const busy = onMap || state.busy || !state.world;
    placeButton.disabled = busy || !draftOf('standalone-check');
    placedActions.querySelectorAll<HTMLButtonElement>('button').forEach(button => {
      button.disabled = busy || (button.dataset.placed === 'replace' && !draftOf('standalone-check'));
    });
  }
  const status = (message?: string, error = false): void => {
    placeStatus.hidden = !message;
    placeStatus.textContent = message ?? '';
    placeStatus.classList.toggle('error', error);
  };
  function placeInteractively(draft: StandaloneBuilding): void {
    onMap = true;
    status();
    syncPlacement();
    startStandalonePlacement(state, actions, draft, {
      turned: angle => {
        if (!alive) return;
        angleInput.value = String(angle);
        drawPlan();
      },
      done: placed => {
        onMap = false;
        if (!alive) return;
        syncPlacement();
        if (placed) {
          placedList.value = placed.id;
          syncPlacement();
        }
      },
    });
  }
  placeButton.onclick = () => {
    const draft = draftOf();
    if (!draft) status(translate('Generate a building first.'), true);
    else placeInteractively(draft);
  };
  function updateRuin(): void {
    if (generated && ruin.checked) {
      cancelDetail();
      generated.detailScene = undefined;
      generated.detail = undefined;
    }
    render();
  }
  ruin.onchange = updateRuin;
  angleInput.onchange = () => drawPlan();
  placedList.onchange = () => {
    // The controls edit the selected placed building.
    const b = selectedPlaced();
    if (!b) return;
    angleInput.value = String(b.angle);
    ruin.checked = b.ruin;
    status();
    updateRuin();
  };
  placedActions.querySelectorAll<HTMLButtonElement>('[data-placed]').forEach(button => {
    button.onclick = async () => {
      const b = selectedPlaced();
      if (!b || onMap || state.busy) return;
      status();
      const action = button.dataset.placed;
      if (action === 'move') placeInteractively({ ...b, angle: placementAngle(), ruin: ruin.checked });
      else if (action === 'delete') {
        if (await deleteStandalone(state, actions, b.id)) syncPlacement();
      } else {
        const next = action === 'replace' ? draftOf(b.id) : { ...b, angle: placementAngle(), ruin: ruin.checked };
        if (!next || !state.world) return;
        next.center = { ...b.center };
        const check = checkStandalonePlacement(state.world, placedBuildings(), next, b.id);
        if (!check.ok) {
          status(checkMessage(check), true);
          return;
        }
        if (await saveStandalone(state, actions, next)) {
          actions.toast('Building updated.');
          syncPlacement();
        }
      }
    };
  });

  async function generate(reroll = false): Promise<void> {
    cancelGeneration();
    cancelDetail();
    const call = new AbortController();
    generation = call;
    const [lotWidth, lotDepth] = [width.valueAsNumber, depth.valueAsNumber].map(v => (Number.isFinite(v) ? Math.min(200, Math.max(4, v)) : 12));
    const lot = rectangle(lotWidth, lotDepth),
      kind = role.value || 'dwelling',
      buildingSeed = seed.value || `${state.settings.options.seed}/building`,
      chosen = culture(),
      source = runtime(),
      { culture: _culture, ...edit } = own();
    width.min = depth.min = String(kind === CASTLE ? CASTLE_MIN : 4);
    q<HTMLElement>('.building-window-form').hidden = kind === CASTLE;
    if (kind === CASTLE) {
      generation = undefined;
      if (Math.min(lotWidth, lotDepth) < CASTLE_MIN) {
        generated = { note: translate('Castle lots must measure at least 36 m on each side.') };
      } else {
        seed.value = reroll
          ? Math.floor(Math.random() * 36 ** 8)
              .toString(36)
              .padStart(8, '0')
          : buildingSeed;
        const size: [number, number] = [lotWidth, lotDepth];
        const castle: StandaloneBuilding = { id: 'standalone-preview', center: { x: LOT_CENTRE, y: LOT_CENTRE }, angle: 0, lot: size, role: CASTLE, culture: 'medieval', ruin: false, seed: seed.value, ...castlePlan(size, seed.value) };
        const farm = standaloneFarmstead(castle);
        const buildings = farmPlacedBuildings([farm], () => 0);
        generated = {
          castle,
          get title() {
            return translate('European castle');
          },
          scene: { schema_version: '1', generator_version: 'silhouette', buildings, refusals: [], open_spaces: [] },
          plan: { footprint: buildings.flatMap(b => b.footprint), parcel: lot, entrance: farm.entry, function: 'collective' },
        };
      }
      render();
      return;
    }
    generated = { note: translate('Generating the building…'), plan: { footprint: [], parcel: lot } };
    render();
    try {
      const { urbanFreePlot } = await import('../../../../rust/bridge/urbanFreePlot');
      if (call.signal.aborted) return;
      const config = mergeHouseEdits(houseControlDefaults(), state.settings.urban?.houses?.house_config, edit) as HouseConfig;
      const { roof, floors, roof_pitch_deg } = config.overrides;
      const key = reroll ? freshSeed(buildingSeed) : buildingSeed;
      seed.value = key;
      const result = await urbanFreePlot({ role: kind, culture: chosen, width: lotWidth, depth: lotDepth, seed: key, wealth: config.wealth, overrides: { roof, floors, roof_pitch_deg } }, source);
      if (call.signal.aborted) return;
      const entrance = { x: 0, y: lotDepth / 2 };
      const made = validateStandaloneBuilding({ id: 'standalone-preview', center: { x: LOT_CENTRE, y: LOT_CENTRE }, angle: 0, culture: chosen, role: kind, lot: [lotWidth, lotDepth], seed: key, ruin: false, entrance, ...standaloneVolume(result) });
      const farm = standaloneFarmstead(made);
      const parts = farm.parts!;
      const footprint = parts.map(p => ({ outer: p.poly, holes: p.holes ?? [] }));
      const massing = parts.map(p => p.massing![0] as MassingPiece);
      const ridges = massing
        .flatMap(p => p.volumes?.flatMap(v => v.ridges) ?? p.ridges)
        .map(([x, y, x1, y1]): [Point, Point] => [
          { x, y },
          { x: x1, y: y1 },
        ]);
      const programme = { wealth: config.wealth, massing };
      const scene = siteVisualScene([
        {
          id: FORM_ID,
          parcel_id: FORM_ID,
          offset: 0,
          function: result.function,
          culture: { culture: chosen, pack: result.pack, mode: 'historical_inspired', borrowing: null },
          programme,
          surface: footprint,
          preview: true,
          ground_z_m: 0,
          entrance: farm.entry!,
          access_id: 'street',
        },
      ]);
      generated = {
        get title() {
          return roleLabel(kind);
        },
        scene,
        made,
        runtime: source,
        rows: { role: kind },
        dwelling: kind.startsWith('dwelling') ? generatedBuildingRequest(lot, kind, chosen, { ...config, pack: result.pack, recipe: config.pack === result.pack ? config.recipe : null, seed: key, count: 1 }) : undefined,
        plan: { footprint, roof: footprint, ridges, parcel: lot, entrance: farm.entry, function: result.function },
      };
    } catch (error) {
      if (call.signal.aborted) return;
      generated = { title: roleLabel(kind), note: translate('No building on this lot: {reason}').replace('{reason}', translate(String(error instanceof Error ? error.message : error))), plan: { footprint: [], parcel: lot } };
    }
    generation = undefined;
    if (mode === 'generate') render();
  }

  function inspect(hit: TownHit): void {
    const world = state.world;
    if (!world || !alive) return;
    const b = hit.building as RetainedBuilding;
    // The changes of its form that are not on the map yet are shown first.
    const next = housePreview(state, hit),
      batch = next?.scene ?? shownScene(world, hit.settlement),
      said = next && (next.refusal ?? translate(next.waiting ? INSIDE.previewWait : INSIDE.previewReady)),
      oldHit = inspected?.entity?.hit;
    if (oldHit?.building === hit.building && oldHit.settlement === hit.settlement && oldHit.index === hit.index && inspectedBatch === batch && inspectedWorld === world && inspected?.note === said) {
      render();
      return;
    }
    if (mode === 'inspect') cancelDetail();
    if (oldHit?.building !== hit.building) body.scrollTop = 0;
    inspectedWorld = world;
    inspectedBatch = batch;
    const placed = next?.scene?.buildings[0] ?? placedAt(batch, b),
      nativeDetail = placed && city3dKind(placed) !== 'silhouette',
      urban = townUrban(world, hit.settlement),
      volume = placed ? undefined : cityVolumePreview(b, `${hit.settlement}:${hit.index}`, urban?.culture ?? state.settings.options.culture),
      source = runtime();
    const centre = b.poly.reduce((sum, p) => ({ x: sum.x + p.x / b.poly.length, y: sum.y + p.y / b.poly.length }), { x: 0, y: 0 });
    const entity: Entity = { kind: 'building', town: hit.settlement, index: hit.index, rings: [b.poly, ...(b.courtyards ?? [])], point: centre, hit };
    const plan = placed
      ? { footprint: placed.footprint, roof: placed.roof_footprint, courtyards: placed.courtyards, ridges: placed.cartographic?.ridges, entrance: placed.entrance, function: placed.function }
      : (volume?.plan ?? { footprint: [{ outer: b.poly, holes: b.courtyards ?? [] }] });
    const shown: Shown = {
      entity,
      scene: placed && batch ? { ...batch, buildings: [placed] } : volume?.scene,
      rows: placed || volume ? { skip: nativeDetail ? NATIVE_INSPECTED_SKIP : INSPECTED_SKIP } : undefined,
      runtime: source,
      detail: placed && details.get(placed, source),
      plan: { ...plan, parcel: buildingParcel(world, hit) },
      note: placed || volume ? said : translate('This building has no 3D volume.'),
    };
    inspected = shown;
    render();
    if (nativeDetail) loadStyleIndex(shown);
  }

  function loadStyleIndex(shown: Shown): void {
    void styleIndex(shown.runtime).then(index => {
      if (!alive || !shown.rows || !index || (shown !== generated && shown !== inspected)) return;
      shown.rows.index = index;
      if (active() === shown) render();
    });
  }

  /** The use of the shown building, when it has rooms. */
  function insideRole(shown: Shown | undefined): string | undefined {
    const building = shown?.scene?.buildings[0],
      role = shown?.made?.role ?? (building && roleOf(building)) ?? '';
    return building && !shown?.castle && hasInterior(role) ? role : undefined;
  }
  insideButton.onclick = () => {
    const shown = active(),
      scene = shown?.detailScene ?? shown?.scene,
      role = insideRole(shown),
      building = shown?.detailScene ? shown.detail : scene?.buildings[0];
    if (!shown || !scene || !building || !role) return;
    let house: House | undefined;
    if (shown.entity?.hit && state.world) house = houseAt(state.world, shown.entity.hit);
    else {
      const { floors, heightM } = describeUrbanBuilding(building, shown.rows?.index).geometry;
      house = houseOf({ ...building, id: `generated:${shown.made!.seed}` }, role, [], floors ?? 1, heightM ? heightM * 0.65 : undefined);
    }
    if (house) void openHouse(state, actions, house, q('#building-window-title').textContent || translate(INSIDE.open), scene);
  };

  function canLoadDetail(shown: Shown, base: PlacedBuilding): boolean {
    if (shown.made) return !!shown.dwelling;
    return !shown.detail && city3dKind(base) === 'compact' && roleOf(base).startsWith('dwelling');
  }
  detailButton.onclick = async () => {
    const shown = active(),
      scene = shown?.scene,
      base = scene?.buildings[0];
    if (!shown || !scene || !base || !canLoadDetail(shown, base) || detailRequest) return;
    if (shown.detailScene) {
      shown.detailScene = undefined;
      shown.detail = undefined;
      render();
      return;
    }
    const controller = new AbortController();
    detailRequest = { shown, controller };
    shown.detailError = undefined;
    render();
    try {
      let plan = scene;
      if (shown.dwelling) {
        const { planUrbanBuildings } = await import('../../../../rust/bridge/architecture');
        controller.signal.throwIfAborted();
        plan = await planUrbanBuildings({ schema_version: '1', requests: [shown.dwelling] }, shown.runtime, { cancelled: () => controller.signal.aborted });
        controller.signal.throwIfAborted();
        if (!plan.buildings.length) throw new Error(plan.refusals[0]?.message ?? translate('The engine left this lot open.'));
      }
      const detail = await details.request(plan.buildings[0], plan, shown.runtime, controller.signal);
      if (!controller.signal.aborted) {
        shown.detail = detail;
        if (shown.dwelling) shown.detailScene = plan;
      }
    } catch (error) {
      if (!controller.signal.aborted) shown.detailError = String(error instanceof Error ? error.message : error);
    } finally {
      if (detailRequest?.controller === controller) {
        detailRequest = undefined;
        if (active() === shown) render();
      }
    }
  };

  root.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach(tab => {
    tab.onclick = () => turnTo(tab.dataset.mode as typeof mode);
  });
  function turnTo(next: typeof mode): void {
    if (mode === next) return;
    cancelDetail();
    cancelGeneration();
    body.scrollTop = 0;
    mode = next;
    if (mode === 'generate' && !generated) void generate();
    else if (mode === 'inspect') refresh();
    else render();
  }
  spin.onclick = () => {
    spinning = !spinning;
    turntable?.setSpinning(spinning);
    updateSpin();
  };
  function updateSpin(): void {
    spin.setAttribute('aria-pressed', String(spinning));
    spin.textContent = spinning ? '❚❚' : '▶';
    spin.title = translate(spinning ? 'Pause the rotation' : 'Resume the rotation');
    spin.setAttribute('aria-label', spin.title);
  }
  q<HTMLButtonElement>('.building-window-pick').onclick = () => {
    const select = document.querySelector<HTMLButtonElement>('#select-tool');
    if (select?.getAttribute('aria-pressed') !== 'true') select?.click();
  };
  // The header moves the window over the map.
  const head = q<HTMLElement>('.building-window-head');
  const docked = matchMedia('(max-width: 800px), (pointer: coarse) and (max-height: 500px)');
  head.addEventListener('pointerdown', event => {
    if (event.button !== 0 || (event.target as Element).closest('button') || docked.matches) return;
    const start = { x: event.clientX, y: event.clientY, left: root.offsetLeft, top: root.offsetTop },
      area = root.parentElement!;
    head.setPointerCapture(event.pointerId);
    const move = (e: PointerEvent): void => {
      const right = area.clientWidth - root.offsetWidth - (start.left + e.clientX - start.x),
        top = Math.min(area.clientHeight - root.offsetHeight - 12, start.top + e.clientY - start.y);
      root.style.setProperty('--building-window-right', `${right}px`);
      root.style.setProperty('--building-window-top', `${top}px`);
    };
    const up = (): void => {
      head.removeEventListener('pointermove', move);
      head.removeEventListener('pointerup', up);
      head.removeEventListener('pointercancel', up);
    };
    head.addEventListener('pointermove', move);
    head.addEventListener('pointerup', up);
    head.addEventListener('pointercancel', up);
  });

  const offLanguage = onLanguageChange(() => {
    fillRoles();
    render();
  });
  const offUnits = onUnitsChange(render);
  const planResize = new ResizeObserver(drawPlan);
  planResize.observe(planCanvas);
  function close(): void {
    if (!alive) return;
    alive = false;
    if (onMap) cancelStandalonePlacement();
    cancelGeneration();
    cancelDetail();
    offLanguage();
    offUnits();
    planResize.disconnect();
    form?.dispose();
    turntable?.dispose();
    root.remove();
    closed();
  }
  q<HTMLButtonElement>('.building-window-close').onclick = close;

  function showPreviewError(error: unknown): void {
    if (!alive) return;
    turntableError = String(error instanceof Error ? error.message : error);
    turntable?.dispose();
    turntable = undefined;
    render();
  }
  function loadPreview(): void {
    if (previewLoadingTask) return;
    previewLoadingTask = import('../buildingPreview').then(
      module => {
        previewLoadingTask = undefined;
        if (!alive || !active()?.scene) return;
        try {
          turntable = new module.BuildingTurntable(viewCanvas, showPreviewError);
          turntable.setSpinning(spinning);
          render();
        } catch (error) {
          showPreviewError(error);
        }
      },
      () => {
        previewLoadingTask = undefined;
        showPreviewError(new Error('The 3D preview could not be loaded.'));
      },
    );
  }
  q<HTMLButtonElement>('.building-window-retry').onclick = () => {
    const canvas = viewCanvas.cloneNode(false) as HTMLCanvasElement;
    viewCanvas.replaceWith(canvas);
    viewCanvas = canvas;
    turntableError = '';
    render();
  };
  /** The map selection changed: show the picked building, or the hint once the selection is cleared. */
  function follow(): void {
    if (reconciling) return;
    const hit = currentPick(state);
    if (hit) {
      if (mode !== 'inspect') {
        cancelGeneration();
        cancelDetail();
        body.scrollTop = 0;
        mode = 'inspect';
      }
      inspect(hit);
      return;
    }
    if (mode === 'inspect') cancelDetail();
    inspected = undefined;
    inspectedWorld = state.world;
    inspectedBatch = undefined;
    render();
  }
  function refresh(): void {
    if (mode === 'generate') syncPlacement();
    const previous = inspected?.entity?.hit,
      world = state.world;
    if (previous && world !== inspectedWorld) {
      const verified = world && inspectedWorld && world.seed === inspectedWorld.seed && world.mapSize === inspectedWorld.mapSize ? refreshedBuildingPick(world, previous) : undefined;
      reconciling = true;
      try {
        pickBuilding(state, verified ?? null);
      } finally {
        reconciling = false;
      }
      if (verified) inspect(verified);
      else follow();
    } else if (mode === 'inspect') follow();
  }
  mountForm();
  fillRoles();
  sizeLot();
  const picked = currentPick(state);
  if (picked && mode === 'inspect') inspect(picked);
  else void generate();
  return { follow, refresh, close, place: () => turnTo('generate') };
}
