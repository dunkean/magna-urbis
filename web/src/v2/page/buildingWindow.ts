import { editOnMap } from '../interiors/editOnMap';
/**
 * The building window: one building at a time, generated (culture, building type, seed) or
 * inspected (the building selected on the map), with its name and key data, a slowly turning 3D view and its plan.
 */
import { ultraTown } from '../../render/ultraPilot';
import type { PageActions, PageState } from './contract';
import type { Point, Polygon } from '../../../../rust/bridge/housesContract';
import type { ArchitectureFunction, ArchitectureProgramme, PlacementBatch } from '../../../../rust/bridge/urbanArchitecture';
import type { ExecutionRuntime } from '../../ui/executionProfile';
import type { FreePlotRequest } from '../../../../rust/bridge/urbanFreePlot';
import { Rng } from '../../gen/core/rng';
import { mountParameterForm, readSettingPath, writeSettingPath } from '../parameterForm';
import { loadEditScript } from '../newBuild';
import { insertHTML, numberLocale, onLanguageChange, registerMessages, translate } from '../i18n';
import { displayUnit, formatDistance, getDistanceUnit, onUnitsChange, unitFactor } from '../units';
import { describeUrbanBuilding } from '../../render/buildingInspection';
import { city3dScene } from '../../render/city3d/scene';
import { orientedBox, surfaceArea } from '../../render/city3d/roofGeometry';
import type { MassingPiece, MassingRoof } from '../../render/cityMassing';
import { siteVisualScene } from '../../ui/urbanSilhouettes';
import { buildingSignature, sameBody, townUrban } from '../edits';
import { buildingParcel, entityFacts } from '../entityFacts';
import type { Entity, TownHit } from '../entityPick';
import { buildingTypeOf, compatibleBuildingTypes } from '../urbanEditOptions';
import { localFields, catalogueChoiceLabel } from '../urbanControls';
import { urbanCultureChoices, urbanField } from '../urbanControlSchema';
import { urbanCultureLabel } from '../urbanLabelNames';
import { urbanRoleChoices } from '../urbanRoleNames';
import { HOUSE_PREVIEW_EVENT, housePreview } from './housePreview';
import type { BuildingTurntable } from '../buildingPreview';
import { drawBuildingPlan, type BuildingPlan } from '../buildingPreviewPlan';
import { houseAt, houseOf, placedAt, placedHouse, roleOf, shownScene, type House } from '../interiors/card';
import { aloneAt, buildingAppearance, compound, displayScene, openHouse, openInteriorOf, selectedStandalone } from '../interiors/open';
import { editWorkshopCopy, workshopPlan } from '../interiors/workshop';
import { paintPlanCanvas } from '../interiors/sheet';
import { planForDisplay } from '../interiors/plans';
import { M as INSIDE } from '../interiors/messages';
import { $ } from './dom';
import { farmPlacedBuildings } from '../../render/farmRoofs';
import { CASTLE, CASTLE_MIN, castlePlan } from '../standaloneCastle';
import { standaloneFarmstead, standaloneIdOf, nextStandaloneId, standaloneBuildingsOf, standaloneVolume, validateStandaloneBuilding, checkStandalonePlacement, MAX_WORKSHOP_BYTES, type StandaloneBuilding } from '../standaloneBuildings';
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
      'Workshop building': 'Bâtiment de l’atelier',
      'Load a .mub.json': 'Charger un .mub.json',
      'Last workshop transfer': 'Dernier envoi de l’atelier',
      'Open in workshop': 'Ouvrir dans l’atelier',
      'Inspect placement': 'Inspecter le bâtiment',
      'Loading the workshop document…': 'Chargement du document de l’atelier…',
      'Send a building from the workshop first.': 'Envoyez d’abord un bâtiment depuis l’atelier.',
      'The map projects overhangs to the ground and simplifies courtyard roofs. Floor plans include the original basements.': 'Sur la carte, les porte-à-faux sont projetés au sol et les toits sur cour sont simplifiés. Les plans conservent les sous-sols d’origine.',
      'The floor plans show the original building before it fell into ruin.': 'Les plans montrent le bâtiment d’origine avant sa mise en ruine.',
      'Lot width (m)': 'Largeur du lot (m)',
      'Lot depth (m)': 'Profondeur du lot (m)',
      'Building seed': 'Graine du bâtiment',
      'Another building': 'Un autre bâtiment',
      'Lot, seed and architecture': 'Parcelle, graine et architecture',
      'Leave the dimensions empty to vary the lot with the seed.': 'Laissez les dimensions vides pour faire varier la parcelle avec la graine.',
      'Choose a spot outside the towns.': 'Choisissez un emplacement hors des villes.',
      'Generating the building…': 'Génération du bâtiment…',
      'Loading 3D preview…': 'Chargement de l’aperçu 3D…',
      'A watchtower needs at least 8 m on each side.': 'Une tour de guet exige au moins 8 m de chaque côté.',
      'This type is an open space.': 'Ce type correspond à un espace libre.',
      'No standalone building fits this lot. Try another size or type.': 'Aucun bâtiment isolé ne tient sur cette parcelle. Essayez une autre taille ou un autre type.',
      'Retry 3D preview': 'Réessayer l’aperçu 3D',
      'Select a building on the map with the Select tool to see it here.': 'Sélectionnez un bâtiment sur la carte avec l’outil Sélectionner pour le voir ici.',
      'Select on the map': 'Sélectionner sur la carte',
      'Pause the rotation': 'Mettre la rotation en pause',
      'Resume the rotation': 'Reprendre la rotation',
      'Drag to turn, scroll to zoom.': 'Faites glisser pour tourner, la molette pour zoomer.',
      'No building on this lot: {reason}': 'Aucun bâtiment sur ce lot : {reason}',
      'The engine left this lot open.': 'Le moteur a laissé ce lot libre.',
      'This building has no 3D volume.': 'Ce bâtiment n’a pas de volume 3D.',
      '3D preview unavailable: {error}': 'Aperçu 3D indisponible : {error}',
      'WebGL2 is unavailable.': 'WebGL2 est indisponible.',
      'The WebGL context was lost.': 'Le contexte WebGL a été perdu.',
      'The 3D preview could not be loaded.': 'L’aperçu 3D n’a pas pu être chargé.',
      'Plan seen from above: footprint, roof outline, ridges and lot.': 'Plan vu de dessus : emprise, contour du toit, faîtages et lot.',
      'Architecture pack': 'Pack architectural',
      Function: 'Fonction',
      Floors: 'Niveaux',
      Footprint: 'Emprise',
      Dimensions: 'Dimensions',
      'Roof systems': 'Toitures',
      Materials: 'Matériaux',
      Capacity: 'Capacité',
      '{units} household(s) · {area} useful': '{units} ménage(s) · {area} utiles',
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
const FUNCTION_NAMES: Record<ArchitectureFunction, string> = { domestic: 'Domestic', mixed: 'Domestic and shop', workshop: 'Craft', warehouse: 'Storage', collective: 'Collective', open_space: 'Unbuilt' };
const loneSelection = new WeakMap<PageState, Entity>();
/** The building the map selection holds (entity sheet pick, refresh and close; house inspector), null once cleared. One
 * page state, read by the window when it opens and followed while it is open. */
export function pickBuilding(state: PageState, hit: TownHit | null, entity?: Entity): void {
  const previous = state.pickedBuilding;
  const lone = !hit && entity && ['farm', 'isolated', 'tower', 'gate'].includes(entity.kind) ? entity : undefined;
  const changed = loneSelection.get(state) !== lone;
  if (lone) loneSelection.set(state, lone);
  else loneSelection.delete(state);
  if (!changed && (previous === hit || (previous && hit && previous.settlement === hit.settlement && previous.index === hit.index && previous.building === hit.building))) return;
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

/** A lot that holds the type's declared useful area on two storeys, never under 10 x 16 m. */
function lotOf(culture: string, role: string): [number, number] {
  if (role === CASTLE) return [52, 64];
  if (role === 'dwelling.farm') return [32, 40];
  if (role.startsWith('dwelling')) return [12, 18];
  const side = Math.sqrt(((buildingTypeOf(culture, role).area ?? 600) / 2) * 1.6);
  return [Math.max(10, Math.round(side)), Math.max(16, Math.round(side * 1.3))];
}
const INSPECTED_SKIP = new Set(['Culture', 'Building type', 'Floors', 'Height', 'Footprint', 'Architecture pack', 'Function']);
const roleLabel = (role: string): string => (role === CASTLE ? translate('European castle') : translate(urbanRoleChoices().find(choice => choice.value === role)?.label ?? role));
const rectangle = (width: number, depth: number, center = { x: LOT_CENTRE, y: LOT_CENTRE }): Polygon => {
  const x0 = center.x - width / 2,
    x1 = center.x + width / 2,
    y0 = center.y - depth / 2,
    y1 = center.y + depth / 2;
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

export function buildingDefaults(culture: string, role: string, seed: string) {
  const rng = new Rng(seed).fork('lot');
  const [width, depth] = lotOf(culture, role);
  return { width: Math.min(200, Math.round(width * rng.range(0.85, 1.35))), depth: Math.min(200, Math.round(depth * rng.range(0.9, 1.3))), wealth: rng.range(0.2, 0.9) };
}

// Pick a noticeably different automatic lot before asking the engine for a single new building.
function freshSeed(culture: string, role: string, previous: string): string {
  const before = buildingDefaults(culture, role, previous);
  let seed = previous;
  for (let i = 0; i < 8; i++) {
    seed = Math.floor(Math.random() * 36 ** 8)
      .toString(36)
      .padStart(8, '0');
    if (seed === previous) continue;
    const next = buildingDefaults(culture, role, seed);
    if ((next.width !== before.width || next.depth !== before.depth) && Math.abs(next.wealth - before.wealth) > 0.2) return seed;
  }
  return seed === previous ? `${seed}-1` : seed;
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

interface Shown {
  title?: string;
  entity?: Entity;
  scene?: PlacementBatch;
  /** `role`: the building type id when the building does not carry its programme. */
  rows?: { skip?: ReadonlySet<string>; role?: string };
  display?: { scene: ReturnType<typeof city3dScene> };
  plan?: BuildingPlan;
  note?: string;
  ruins?: ReturnType<typeof city3dScene>;
  brokenScene?: PlacementBatch;
  house?: House;
  brokenHouse?: House;
  made?: StandaloneBuilding;
  pack?: string;
}

// Use the very same parts, roofs and local coordinates that a placed building contributes to the map.
export function standalonePreview(made: StandaloneBuilding, fn: ArchitectureFunction): { scene: PlacementBatch; plan: BuildingPlan } {
  const farm = standaloneFarmstead(made),
    buildings = farmPlacedBuildings([farm], () => 0),
    footprint = buildings.flatMap(b => b.footprint),
    ridges = (farm.parts ?? [])
      .flatMap(p => (p.massing as MassingPiece[] | undefined) ?? [])
      .flatMap(p => p.volumes?.flatMap(v => v.ridges) ?? p.ridges)
      .map(([x, y, x1, y1]): [Point, Point] => [
        { x, y },
        { x: x1, y: y1 },
      ]);
  return { scene: { schema_version: '1', generator_version: 'silhouette', buildings, refusals: [], open_spaces: [] }, plan: { footprint, roof: footprint, ridges, parcel: rectangle(...made.lot, made.center), entrance: farm.entry, function: fn } };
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
  mountStandaloneSync(state, actions);
  let open: ReturnType<typeof openWindow> | undefined;
  let refreshing = false;
  const show = (placing: boolean): void => {
    open = openWindow(state, actions, placing, () => {
      open = undefined;
      tool.disabled = state.busy;
      tool.setAttribute('aria-pressed', 'false');
    });
    tool.setAttribute('aria-pressed', 'true');
  };
  tool.onclick = () => (open ? open.close() : show(false));
  openPlacing = () => {
    if (state.busy) return;
    if (open) open.place();
    else show(true);
  };
  const setBusy = actions.setBusy;
  actions.setBusy = (...args) => {
    setBusy(...args);
    tool.disabled = state.busy && !open;
    open?.syncPlacement();
  };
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
  window.addEventListener(HOUSE_PREVIEW_EVENT, () => open?.refresh());
}

function openWindow(state: PageState, actions: PageActions, placing: boolean, closed: () => void): { follow(): void; refresh(): void; close(): void; place(): void; syncPlacement(): void } {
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
<div class="building-window-placed-actions" id="building-window-import" hidden>
  <input id="building-window-file" type="file" accept=".json,application/json" hidden>
  <button type="button" class="small quiet" id="building-window-load">Load a .mub.json</button>
  <button type="button" class="small quiet" id="building-window-transfer">Last workshop transfer</button>
</div>
<div class="building-window-3d-error" hidden><p class="hint" role="status" data-l10n-keep></p><button type="button" class="small building-window-retry">Retry 3D preview</button></div>
<div class="building-window-views" hidden>
  <div class="building-window-3d" hidden>
    <canvas aria-label="Drag to turn, scroll to zoom." title="Drag to turn, scroll to zoom." hidden></canvas>
    <p class="hint building-window-loading" role="status" hidden>Loading 3D preview…</p>
    <button type="button" class="quiet small building-window-spin" aria-pressed="true" hidden>❚❚</button>
  </div>
  <div class="building-window-plans"><canvas class="building-window-plan" aria-label="Plan seen from above: footprint, roof outline, ridges and lot." title="Plan seen from above: footprint, roof outline, ridges and lot." hidden></canvas>
  <canvas class="building-window-plan building-window-floor" hidden></canvas></div>
</div>
<button type="button" class="small building-window-inside" hidden></button>
<button type="button" class="small quiet" id="building-window-workshop" hidden>Open in workshop</button>
<p class="hint building-window-note" role="status" data-l10n-keep hidden></p>
<section class="building-window-generate" hidden><label class="label" for="building-window-culture">Culture</label><select id="building-window-culture"></select><label class="label" for="building-window-role">Building type</label><select id="building-window-role"></select><details><summary>Lot, seed and architecture</summary><p class="hint">Leave the dimensions empty to vary the lot with the seed.</p><div class="control-grid"><div><label class="label" for="building-window-width">Lot width (m)</label><input id="building-window-width" type="number" min="4" max="200" step="1"></div><div><label class="label" for="building-window-depth">Lot depth (m)</label><input id="building-window-depth" type="number" min="4" max="200" step="1"></div></div><label class="label" for="building-window-seed">Building seed</label><input id="building-window-seed" type="text" maxlength="200" spellcheck="false"><div class="building-window-form"></div></details></section>
<section class="building-window-place" hidden><p class="hint">Choose a spot outside the towns.</p><label class="checkline"><input id="building-window-ruin" type="checkbox"><span>Ruin</span></label><label class="label" for="building-window-angle">Rotation (°)</label><input id="building-window-angle" type="number" min="-360" max="360" step="15" value="0" title="Turn with R / Shift+R while placing."><label class="label" for="building-window-placed">Placed buildings</label><select id="building-window-placed"></select><p class="hint building-window-placed-empty">No building placed yet.</p><div class="building-window-placed-actions"><button type="button" class="small quiet" data-placed="move">Move</button><button type="button" class="small quiet" data-placed="apply">Apply rotation and ruin</button><button type="button" class="small quiet" data-placed="replace">Replace with this building</button><button type="button" class="small quiet" data-placed="delete">Delete</button></div><p class="hint building-window-place-status" role="status" data-l10n-keep hidden></p></section>
<dl class="local-facts-grid building-window-facts" data-l10n-keep></dl>
<section class="building-window-inspect" hidden><p class="hint">Select a building on the map with the Select tool to see it here.</p><button type="button" class="small building-window-pick">Select on the map</button></section></div>
<footer class="building-window-buttons" hidden><button type="button" class="building-window-run">Another building</button><button type="button" class="primary building-window-place-run" title="Place this building on the map, outside the towns.">Place on the map</button></footer>`,
  );
  $('.map-area').append(root);
  const q = <T extends HTMLElement>(selector: string): T => root.querySelector<T>(selector)!;
  const body = q<HTMLElement>('.building-window-body'),
    views = q<HTMLElement>('.building-window-views'),
    view3d = q<HTMLElement>('.building-window-3d'),
    previewError = q<HTMLElement>('.building-window-3d-error'),
    previewLoading = q<HTMLElement>('.building-window-loading'),
    insideButton = q<HTMLButtonElement>('.building-window-inside'),
    workshopButton = q<HTMLButtonElement>('#building-window-workshop'),
    imports = q<HTMLElement>('#building-window-import'),
    note = q<HTMLElement>('.building-window-note'),
    facts = q<HTMLElement>('.building-window-facts'),
    planCanvas = q<HTMLCanvasElement>('.building-window-plan'),
    floorCanvas = q<HTMLCanvasElement>('.building-window-floor'),
    run = q<HTMLButtonElement>('.building-window-run'),
    spin = q<HTMLButtonElement>('.building-window-spin');
  let viewCanvas = q<HTMLCanvasElement>('.building-window-3d canvas'),
    turntable: BuildingTurntable | undefined,
    turntableError = '',
    previewLoadingTask: Promise<void> | undefined,
    spinning = true;

  const edit: Partial<Pick<FreePlotRequest, 'wealth' | 'overrides'>> = {};
  const cultures = q<HTMLSelectElement>('#building-window-culture');
  const culture = () => cultures.value;
  const fillCultures = () => {
    const chosen = culture() || state.settings.options.culture;
    cultures.replaceChildren(...urbanCultureChoices().map(({ value, label }) => new Option(translate(label), value)));
    if (Array.from(cultures.options).some(option => option.value === chosen)) cultures.value = chosen;
  };
  const fields = localFields({ kind: 'building', key: 'building-window', id: 'generated' }).filter(field => field.path.startsWith('overrides.'));
  const form = mountParameterForm(
    q('.building-window-form'),
    [...fields, urbanField('wealth', 0.5, 'advanced')].map(field => ({ ...field, id: 'building-window-' + field.path.replace('.', '-'), emptyLabel: 'Automatic', placeholder: 'Automatic' })),
    {
      getValue: path => readSettingPath(edit, path),
      setValue: (path, value) => {
        writeSettingPath(edit, path, value);
        form.sync();
        void generate();
      },
    },
  );
  const role = q<HTMLSelectElement>('#building-window-role'),
    width = q<HTMLInputElement>('#building-window-width'),
    depth = q<HTMLInputElement>('#building-window-depth'),
    seed = q<HTMLInputElement>('#building-window-seed');
  const fillRoles = (): void => {
    const current = role.value || 'dwelling',
      chosen = culture();
    role.replaceChildren(new Option(translate('European castle'), CASTLE));
    const groups = new Map<string, HTMLOptGroupElement>();
    for (const choice of compatibleBuildingTypes({ culture: chosen, fallbackCulture: state.settings.options.culture })) {
      if (['common', 'market', 'open_space'].includes(buildingTypeOf(chosen, choice.value).function)) continue;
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
  cultures.onchange = () => {
    if (edit.overrides) delete edit.overrides.roof;
    form.sync();
    fillRoles();
    void generate();
  };
  role.onchange = () => {
    width.value = depth.value = '';
    void generate();
  };
  width.onchange = depth.onchange = seed.onchange = () => void generate();
  seed.value = `${state.settings.options.seed}/building`;
  run.onclick = () => {
    body.scrollTop = 0;
    void generate(true);
  };

  const runtime = (): ExecutionRuntime | undefined => ((state.settings.urban?.backend ?? state.settings.runtime?.backend) === 'native' ? { profile: 'local', server: state.settings.runtime?.localServer ?? 'http://127.0.0.1:8791' } : undefined);
  let mode: 'generate' | 'inspect' = !placing && (currentPick(state) || loneSelection.has(state)) ? 'inspect' : 'generate',
    generated: Shown | undefined,
    inspected: Shown | undefined,
    inspectedWorld = state.world,
    inspectedBatch: PlacementBatch | undefined,
    generation: AbortController | undefined,
    reconciling = false,
    alive = true;
  const active = (): Shown | undefined => (mode === 'generate' ? generated : inspected);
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
    if (shown.made?.atelier) {
      const { role, culture, lot, storeys, height } = shown.made;
      return [
        [translate('Building type'), roleLabel(role)],
        ...(!shown.entity ? [[translate('Culture'), translate(urbanCultureLabel(culture))] as [string, string]] : []),
        [translate('Dimensions'), `${metres(lot[0])} × ${metres(lot[1])}`],
        [translate('Floors'), number(storeys ?? 1)],
        [translate('Height'), height === undefined ? '—' : metres(height)],
      ];
    }
    const building = shown.scene?.buildings[0];
    if (!building || !shown.rows) return [];
    const { skip = new Set(), role } = shown.rows,
      info = describeUrbanBuilding(building),
      typeId = role ?? info.programme?.role ?? undefined,
      g = info.geometry,
      floors = g.floors ?? shown.made?.storeys,
      height = g.heightM ?? shown.made?.height,
      catalogue = { packs: [], recipes: [], materials: shown.scene?.materials ?? [] };
    const rows: [string, string | undefined][] = [
      ['Culture', translate(urbanCultureLabel(info.culture.culture))],
      ['Architecture pack', catalogueChoiceLabel(catalogue, 'pack', shown.pack ?? info.culture.pack)],
      ['Building type', typeId && roleLabel(typeId)],
      ['Function', translate(FUNCTION_NAMES[(shown.plan?.function as ArchitectureFunction) ?? info.function] ?? info.function)],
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
    imports.hidden = q<HTMLElement>('.building-window-buttons').hidden = q<HTMLElement>('.building-window-place').hidden = mode !== 'generate';
    q<HTMLElement>('.building-window-generate').hidden = mode !== 'generate' || (!!generated?.made?.atelier && !generated.rows);
    if (mode === 'generate') syncPlacement();
    q<HTMLElement>('.building-window-inspect').hidden = mode !== 'inspect' || !!inspected;
    const shown = active();
    const copy = shown?.made?.atelier ?? shown?.house?.atelier;
    workshopButton.hidden = !copy && !(shown?.entity && shownHouse(shown, false));
    const sheet = shown?.entity && state.world ? entityFacts(shown.entity, { world: state.world, settings: state.settings, reachedPopulation: actions.reachedPopulation }) : undefined,
      title = copy?.name ?? sheet?.title ?? shown?.title;
    q('#building-window-type').textContent = copy ? translate('Workshop building') : (sheet?.type ?? translate(shown ? 'Generated building' : 'Building window'));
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
    const broken = mode === 'generate' && ruin.checked;
    if (broken && shown?.scene && !shown.brokenScene) {
      const draft = draftOf('standalone-preview');
      if (draft) {
        draft.center = { x: LOT_CENTRE, y: LOT_CENTRE };
        draft.angle = 0;
        shown.brokenScene = { ...shown.scene, buildings: farmPlacedBuildings([standaloneFarmstead(draft)], () => 0) };
      }
    }
    const scene = broken ? shown?.brokenScene : shown?.scene;
    view3d.hidden = !scene || !!turntableError;
    viewCanvas.hidden = !turntable;
    spin.hidden = !turntable;
    previewLoading.hidden = !!turntable || view3d.hidden;
    planCanvas.hidden = !shown?.plan;
    views.hidden = view3d.hidden && planCanvas.hidden;
    previewError.hidden = !scene || !turntableError;
    previewError.querySelector('p')!.textContent = previewError.hidden ? '' : translate('3D preview unavailable: {error}').replace('{error}', translate(turntableError));
    insideButton.hidden = !scene?.buildings.length;
    insideButton.textContent = translate(INSIDE.open);
    insideButton.title = translate(INSIDE.openHelp);
    const message = copy ? translate(broken || shown?.made?.ruin ? 'The floor plans show the original building before it fell into ruin.' : 'The map projects overhangs to the ground and simplifies courtyard roofs. Floor plans include the original basements.') : shown?.note;
    note.hidden = !message;
    note.textContent = message ?? '';
    updateSpin();
    drawPlan();
    drawFloor();
    if (turntable) {
      try {
        if (broken && scene && shown) shown.ruins ??= displayScene(scene);
        else if (scene && shown && !shown.display) shown.display = { scene: displayScene(scene) };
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
    const plan = mode === 'generate' && ruin.checked && shown?.plan ? { ...shown.plan, roof: undefined, ridges: undefined } : shown?.plan,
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
    placedActions = q<HTMLElement>('.building-window-place .building-window-placed-actions'),
    placeStatus = q<HTMLElement>('.building-window-place-status');
  insertHTML(placedActions, 'afterbegin', '<button type="button" class="small quiet" data-placed="inspect">Inspect placement</button>');
  let onMap = false;
  function placementAngle(): number {
    const value = angleInput.valueAsNumber;
    return Number.isFinite(value) ? Math.max(-360, Math.min(360, value)) : 0;
  }
  const placedBuildings = (): StandaloneBuilding[] => standaloneBuildingsOf(state.settings);
  const selectedPlaced = (): StandaloneBuilding | undefined => placedBuildings().find(b => b.id === placedList.value);
  const placedLabel = (b: StandaloneBuilding): string => {
    const type = b.atelier ? `${b.atelier.name} · ${b.id}` : `${roleLabel(b.role)} · ${translate(urbanCultureLabel(b.culture))}`;
    return b.ruin ? translate('{type} in ruins').replace('{type}', type) : type;
  };
  /** The generated building as a standalone record (no position yet). */
  function draftOf(id = nextStandaloneId(state.settings)): StandaloneBuilding | undefined {
    const draft = generated?.made;
    if (!draft) return;
    return { ...draft, id, center: { x: 0, y: 0 }, angle: placementAngle(), ruin: ruin.checked };
  }
  function syncPlacement(): void {
    // A narrow screen needs the map to place the building on.
    root.classList.toggle('building-window-placing', onMap);
    const list = placedBuildings(),
      current = placedList.value;
    placedList.replaceChildren(...list.map(b => new Option(placedLabel(b), b.id)));
    if (list.some(b => b.id === current)) placedList.value = current;
    else if (list[0]?.atelier && !generated?.made?.atelier) {
      angleInput.value = String(list[0].angle);
      ruin.checked = list[0].ruin;
    }
    placedList.hidden = placedActions.hidden = !list.length;
    placedEmpty.hidden = !!list.length;
    const busy = onMap || state.busy || !state.world;
    run.disabled = onMap || state.busy || !!generation;
    imports.inert = onMap || state.busy;
    q<HTMLElement>('.building-window-generate').inert = onMap || state.busy;
    q<HTMLElement>('.building-window-place').inert = onMap || state.busy;
    q<HTMLButtonElement>('[data-mode="generate"]').disabled = onMap || state.busy;
    placeButton.disabled = busy || !generated?.made;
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
  ruin.onchange = render;
  angleInput.onchange = () => drawPlan();
  placedList.onchange = () => {
    // The controls edit the selected placed building.
    const b = selectedPlaced();
    if (!b) return;
    angleInput.value = String(b.angle);
    ruin.checked = b.ruin;
    status();
    render();
  };
  placedActions.querySelectorAll<HTMLButtonElement>('[data-placed]').forEach(button => {
    button.onclick = async () => {
      const b = selectedPlaced();
      if (!b || onMap || state.busy) return;
      status();
      const action = button.dataset.placed;
      if (action === 'inspect') {
        const farms = state.world?.landuse?.farmsteads ?? [];
        const index = farms.findIndex(farm => standaloneIdOf(farm) === b.id);
        if (index >= 0) pickBuilding(state, null, { kind: 'farm', index, point: b.center, rings: farms[index].buildings });
      } else if (action === 'move') placeInteractively({ ...b, angle: placementAngle(), ruin: ruin.checked });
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

  const fileInput = q<HTMLInputElement>('#building-window-file');
  q<HTMLButtonElement>('#building-window-load').onclick = () => fileInput.click();
  fileInput.onchange = () => {
    const file = fileInput.files?.[0];
    fileInput.value = '';
    if (file) void loadWorkshop(file);
  };
  q<HTMLButtonElement>('#building-window-transfer').onclick = () => void loadWorkshop();
  workshopButton.onclick = () => {
    const shown = active();
    const copy = shown?.made?.atelier ?? shown?.house?.atelier;
    if (shown?.entity) return editOnMap(state, actions, shown.entity, shown.title ?? roleOf(shown.scene?.buildings[0] ?? {}));
    if (copy) void editWorkshopCopy(copy.name, copy, (message, error) => actions.toast(message, error));
  };
  async function loadWorkshop(file?: File): Promise<void> {
    cancelGeneration();
    const call = (generation = new AbortController());
    status();
    body.scrollTop = 0;
    generated = { note: translate('Loading the workshop document…') };
    render();
    try {
      if (file && file.size > MAX_WORKSHOP_BYTES) throw Error('8 MB maximum');
      const { placementKey, readPlacement } = await loadEditScript(() => import('../atelier/placement'));
      const source = file ? await file.text() : localStorage.getItem(placementKey);
      if (call.signal.aborted) return;
      if (source === null) throw Error(translate('Send a building from the workshop first.'));
      const made = readPlacement(source, { x: LOT_CENTRE, y: LOT_CENTRE });
      const fn = buildingTypeOf(made.culture, made.role).function;
      generated = { made, ...standalonePreview(made, Object.hasOwn(FUNCTION_NAMES, fn) ? (fn as ArchitectureFunction) : 'collective') };
      ruin.checked = false;
      angleInput.value = '0';
    } catch (error) {
      if (call.signal.aborted) return;
      generated = { note: String(error instanceof Error ? error.message : error) };
    }
    generation = undefined;
    render();
  }

  async function generate(reroll = false): Promise<void> {
    cancelGeneration();
    const call = new AbortController();
    generation = call;
    const kind = role.value,
      chosen = kind === CASTLE ? 'medieval' : culture(),
      previous = seed.value.trim() || `${state.settings.options.seed}/building`,
      key = (seed.value = reroll ? freshSeed(chosen, kind, previous) : previous),
      defaults = buildingDefaults(chosen, kind, key);
    const dimension = (field: HTMLInputElement, auto: number) => {
      field.min = String(kind === CASTLE ? CASTLE_MIN : 4);
      field.placeholder = String(auto);
      if (!field.value) return auto;
      return (field.valueAsNumber = Math.min(200, Math.max(4, field.valueAsNumber)));
    };
    const lotWidth = dimension(width, defaults.width),
      lotDepth = dimension(depth, defaults.depth),
      lot = rectangle(lotWidth, lotDepth);
    cultures.hidden = q<HTMLElement>('[for="building-window-culture"]').hidden = kind === CASTLE;
    q<HTMLElement>('.building-window-form').hidden = kind === CASTLE;
    if (kind === CASTLE && (!ultraTown || Math.min(lotWidth, lotDepth) < CASTLE_MIN)) {
      generation = undefined;
      if (Math.min(lotWidth, lotDepth) < CASTLE_MIN) {
        generated = { note: translate('Castle lots must measure at least 36 m on each side.') };
      } else {
        const size: [number, number] = [lotWidth, lotDepth];
        const castle: StandaloneBuilding = { id: 'standalone-preview', center: { x: LOT_CENTRE, y: LOT_CENTRE }, angle: 0, lot: size, role: CASTLE, culture: 'medieval', ruin: false, seed: seed.value, ...castlePlan(size, seed.value) };
        generated = {
          made: castle,
          get title() {
            return translate('European castle');
          },
          ...standalonePreview(castle, 'collective'),
        };
      }
      render();
      return;
    }
    generated = { note: translate('Generating the building…'), plan: { footprint: [], parcel: lot } };
    render();
    try {
      if (ultraTown) {
        const [{ drawExterior }, { projectCity }, { hash }] = await Promise.all([import('../atelier/townPilot'), import('../atelier/projection'), import('../../render/city3d/massing')]);
        const d = await drawExterior(kind, chosen, hash(key) % 999999, { width: lotWidth, depth: lotDepth, wealth: edit.wealth ?? defaults.wealth }, 'auto', { overrides: edit.overrides });
        if (call.signal.aborted) return;
        const made = projectCity(d, { x: LOT_CENTRE, y: LOT_CENTRE }, JSON.stringify(d));
        const fn = buildingTypeOf(chosen, kind).function;
        generated = { made, ...standalonePreview(made, Object.hasOwn(FUNCTION_NAMES, fn) ? (fn as ArchitectureFunction) : 'collective'), rows: { role: kind }, title: roleLabel(kind) };
        generation = undefined;
        if (mode === 'generate') render();
        return;
      }
      const { urbanFreePlot } = await loadEditScript(() => import('../../../../rust/bridge/urbanFreePlot'));
      if (call.signal.aborted) return;
      const result = await urbanFreePlot({ role: kind, culture: chosen, width: lotWidth, depth: lotDepth, seed: key, wealth: edit.wealth ?? defaults.wealth, overrides: edit.overrides }, runtime());
      if (call.signal.aborted) return;
      const entrance = { x: 0, y: lotDepth / 2 };
      const made = validateStandaloneBuilding({ id: 'standalone-preview', center: { x: LOT_CENTRE, y: LOT_CENTRE }, angle: 0, culture: chosen, role: kind, lot: [lotWidth, lotDepth], seed: key, ruin: false, entrance, ...standaloneVolume(result) });
      const { scene, plan } = standalonePreview(made, result.function);
      generated = {
        get title() {
          return roleLabel(kind);
        },
        scene,
        made,
        rows: { role: kind },
        pack: result.pack,
        plan,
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
    if (oldHit?.building !== hit.building) body.scrollTop = 0;
    inspectedWorld = world;
    inspectedBatch = batch;
    const placed = next?.scene?.buildings[0] ?? placedAt(batch, b),
      urban = townUrban(world, hit.settlement),
      volume = placed ? undefined : cityVolumePreview(b, `${hit.settlement}:${hit.index}`, urban?.culture ?? state.settings.options.culture);
    const centre = b.poly.reduce((sum, p) => ({ x: sum.x + p.x / b.poly.length, y: sum.y + p.y / b.poly.length }), { x: 0, y: 0 });
    const entity: Entity = { kind: 'building', town: hit.settlement, index: hit.index, rings: [b.poly, ...(b.courtyards ?? [])], point: centre, hit };
    const plan = placed
      ? { footprint: placed.footprint, roof: placed.roof_footprint, courtyards: placed.courtyards, ridges: placed.cartographic?.ridges, entrance: placed.entrance, function: placed.function }
      : (volume?.plan ?? { footprint: [{ outer: b.poly, holes: b.courtyards ?? [] }] });
    const shown: Shown = {
      entity,
      scene: placed && batch ? { ...batch, buildings: [placed] } : volume?.scene,
      rows: placed || volume ? { skip: INSPECTED_SKIP } : undefined,
      plan: { ...plan, parcel: buildingParcel(world, hit) },
      note: placed || volume ? said : translate('This building has no 3D volume.'),
    };
    inspected = shown;
    render();
  }

  function shownHouse(shown: Shown, broken: boolean): House | undefined {
    if (shown.entity?.hit && state.world) {
      const { hit } = shown.entity,
        preview = housePreview(state, hit)?.scene?.buildings[0];
      return (shown.house ??= preview ? placedHouse(preview, shownScene(state.world, hit.settlement)?.buildings.filter(other => other.parcel_id !== preview.parcel_id) ?? []) : houseAt(state.world, hit));
    }
    if (!broken && shown.house) return shown.house;
    if (broken && shown.brokenHouse) return shown.brokenHouse;
    const made = shown.made,
      scene = broken ? shown.brokenScene : shown.scene;
    if (!made || !scene?.buildings.length) return;
    const building = scene.buildings.length > 1 ? compound(scene.buildings, shown.plan?.entrance) : scene.buildings[0];
    const role = broken ? 'ruin' : made.role || roleOf(building);
    const house = houseOf({ ...building, id: 'generated:' + made.seed }, role, [], made.storeys ?? 1, made.height);
    if (house) house.atelier = made.atelier;
    return (shown[broken ? 'brokenHouse' : 'house'] = house);
  }
  let floorRequest = 0;
  function drawFloor(): void {
    const mine = ++floorRequest,
      shown = active(),
      house = shown && shownHouse(shown, mode === 'generate' && ruin.checked);
    floorCanvas.hidden = !house;
    if (!house) return;
    floorCanvas.title = translate(INSIDE.open);
    floorCanvas.setAttribute('aria-label', translate(INSIDE.plan));
    if (house.atelier) {
      void workshopPlan(house.atelier)
        .then(({ plan, card, ground }) => {
          if (alive && mine === floorRequest) paintPlanCanvas(floorCanvas, card, plan, ground);
        })
        .catch(error => {
          if (!alive || mine !== floorRequest) return;
          floorCanvas.hidden = true;
          note.hidden = false;
          note.textContent = String(error);
        });
      return;
    }
    void planForDisplay(house.card, state.settings.interiors?.[house.card.id] ?? 0).then(plan => {
      if (alive && mine === floorRequest) paintPlanCanvas(floorCanvas, house.card, plan, 0);
    });
  }
  floorCanvas.onclick = () => insideButton.click();
  insideButton.onclick = () => {
    const shown = active(),
      title = q('#building-window-title').textContent || translate(INSIDE.open);
    if (!shown) return;
    if (shown.entity) {
      openInteriorOf(state, actions, shown.entity, title);
      return;
    }
    const house = shownHouse(shown, ruin.checked);
    if (house) void openHouse(state, actions, house, title, ruin.checked ? shown.brokenScene : shown.scene);
  };

  root.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach(tab => {
    tab.onclick = () => turnTo(tab.dataset.mode as typeof mode);
  });
  function turnTo(next: typeof mode): void {
    if (mode === next) return;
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
    fillCultures();
    fillRoles();
    render();
  });
  const offUnits = onUnitsChange(render);
  const planResize = new ResizeObserver(() => {
    drawPlan();
    drawFloor();
  });
  planResize.observe(planCanvas);
  function close(): void {
    if (!alive) return;
    alive = false;
    if (onMap) cancelStandalonePlacement();
    cancelGeneration();
    offLanguage();
    offUnits();
    planResize.disconnect();
    form.dispose();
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
    previewLoadingTask = loadEditScript(() => import('../buildingPreview')).then(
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
        body.scrollTop = 0;
        mode = 'inspect';
      }
      inspect(hit);
      return;
    }
    const entity = loneSelection.get(state),
      alone = entity && state.world && aloneAt(state.world, entity);
    if (entity && alone) {
      cancelGeneration();
      mode = 'inspect';
      inspectedWorld = state.world;
      inspectedBatch = alone.scene;
      const house = placedHouse(alone.home, []),
        made = selectedStandalone(state, entity);
      if (house) house.atelier = made?.atelier;
      if (made) {
        if (!placedList.options.length) syncPlacement();
        placedList.value = made.id;
        angleInput.value = String(made.angle);
        ruin.checked = made.ruin;
      }
      if (inspected?.entity?.index !== entity.index || inspected?.entity?.kind !== entity.kind) body.scrollTop = 0;
      inspected = { entity, scene: alone.scene, house, made, plan: { footprint: alone.home.footprint, entrance: alone.home.entrance, function: alone.home.function } };
      render();
      return;
    }
    inspected = undefined;
    inspectedWorld = state.world;
    inspectedBatch = undefined;
    render();
  }
  function refresh(): void {
    if (mode === 'generate') return syncPlacement();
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
  fillCultures();
  fillRoles();
  if (mode === 'inspect') follow();
  else void generate();
  return { follow, refresh, close, syncPlacement, place: () => turnTo('generate') };
}
