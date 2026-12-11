/**
 * The building window: one building at a time, generated (culture, building type, house model and variant, seed) or
 * inspected (the building selected on the map), with its name and key data, a slowly turning 3D view and its plan.
 * A generated building goes through the same houses-crate plan call as the
 * houses of a town with compact or detailed architecture (`planUrbanBuildings`), on a flat rectangular lot with one
 * street front; an inspected one is the town's own retained building. Both are displayed through the town's 3D scene
 * adapter (city3dScene) and building pass. Nothing is computed or drawn while the window is closed; closing it
 * releases its form, its WebGL context and its listeners.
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
import { city3dPlanOptions } from '../../render/cityDrawOptions';
import type { UrbanBuildingAppearance } from '../../render/urbanBuildingStyle';
import { siteVisualScene } from '../../ui/urbanSilhouettes';
import { resolveSettingsAppearance } from '../appearance';
import { nativeCityRecords } from '../nativeProducts';
import { townUrban } from '../edits';
import { buildingParcel, entityFacts } from '../entityFacts';
import type { Entity, TownHit } from '../entityPick';
import { buildingTypeOf, compatibleBuildingTypes } from '../urbanEditOptions';
import { mountUrbanControls, catalogueChoiceLabel, type UrbanControls } from '../urbanControls';
import { catalogueIdName } from '../urbanControlSchema';
import { houseModelLabel, houseVariantLabel } from '../houseCatalogueNames';
import { urbanCultureLabel } from '../urbanLabelNames';
import { urbanRoleChoices } from '../urbanRoleNames';
import { architecturePacksOf } from '../activitySites';
import type { BuildingPlan, BuildingTurntable } from '../buildingPreview';
import { $ } from './dom';
import '../buildingWindow.css';

registerMessages(
  Object.fromEntries(
    Object.entries({
      'Building window': 'Fenêtre bâtiment',
      'Building window: generate one building, or see the building selected on the map, in 3D and in plan.': 'Fenêtre bâtiment : générer un bâtiment, ou voir le bâtiment sélectionné sur la carte, en 3D et en plan.',
      'Close the building window': 'Fermer la fenêtre bâtiment',
      Generate: 'Générer',
      'Selected building': 'Bâtiment sélectionné',
      'Generated building': 'Bâtiment généré',
      'Lot width (m)': 'Largeur du lot (m)',
      'Lot depth (m)': 'Profondeur du lot (m)',
      'Building seed': 'Graine du bâtiment',
      'Generate the building': 'Générer le bâtiment',
      'Generating the building…': 'Génération du bâtiment…',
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
  if (state.pickedBuilding === hit) return;
  state.pickedBuilding = hit;
  window.dispatchEvent(new Event(PICKED_EVENT));
}
/** The picked building while it is still the displayed world's. */
function currentPick(state: PageState): TownHit | undefined {
  const hit = state.pickedBuilding;
  return hit && state.world && townUrban(state.world, hit.settlement)?.buildings[hit.index] === hit.building ? hit : undefined;
}

/** The architecture function of a building type in a culture: the programme's lot function (urbanEditOptions
 * buildingTypeOf), market and common lots becoming open space as in the site stage (building_sites/index.rs). */
function functionOf(culture: string, role: string): ArchitectureFunction {
  const own = buildingTypeOf(culture, role).function;
  return (own === 'market' || own === 'common' ? 'open_space' : own in FUNCTION_NAMES ? own : 'collective') as ArchitectureFunction;
}
/** A lot that holds the type's declared useful area on two storeys, never under 10 x 16 m. */
function lotOf(culture: string, role: string): [number, number] {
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
const roleLabel = (role: string): string => translate(urbanRoleChoices().find(choice => choice.value === role)?.label ?? role);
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

/** The same single-lot request for an explicit reroll or an edit of the current house. */
export function generatedBuildingRequest(lot: Polygon, kind: string, culture: string, config: HouseConfig, reroll = false): PlacementRequest {
  if (reroll) {
    const seed = Math.floor(Math.random() * 36 ** 8).toString(36).padStart(8, '0');
    config = { ...config, seed: seed === config.seed ? `${seed}-1` : seed };
  }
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
  plan?: BuildingPlan;
  note?: string;
}

export function mountBuildingWindow(state: PageState, actions: PageActions): void {
  insertHTML(
    $('#select-tool'),
    'afterend',
    `<button id="building-window-tool" type="button" class="measure-tool-button" aria-pressed="false" aria-label="Building window" title="Building window: generate one building, or see the building selected on the map, in 3D and in plan.">${ICON}</button>`,
  );
  const tool = $<HTMLButtonElement>('#building-window-tool');
  let open: { follow(): void; close(): void } | undefined;
  tool.onclick = () => {
    if (open) open.close();
    else {
      open = openWindow(state, actions, () => {
        open = undefined;
        tool.setAttribute('aria-pressed', 'false');
      });
      tool.setAttribute('aria-pressed', 'true');
    }
  };
  window.addEventListener(PICKED_EVENT, () => open?.follow());
}

function openWindow(state: PageState, actions: PageActions, closed: () => void): { follow(): void; close(): void } {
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
<p class="hint building-window-3d-error" role="status" data-l10n-keep hidden></p>
<div class="building-window-views" hidden><div class="building-window-3d" hidden><canvas aria-label="Drag to turn, scroll to zoom." title="Drag to turn, scroll to zoom."></canvas><button type="button" class="quiet small building-window-spin" aria-pressed="true">❚❚</button></div><canvas class="building-window-plan" aria-label="Plan seen from above: footprint, roof outline, ridges and lot." title="Plan seen from above: footprint, roof outline, ridges and lot." hidden></canvas></div>
<p class="hint building-window-note" role="status" data-l10n-keep hidden></p>
<dl class="local-facts-grid building-window-facts" data-l10n-keep></dl>
<section class="building-window-generate" hidden><label class="label" for="building-window-role">Building type</label><select id="building-window-role"></select><div class="control-grid"><div><label class="label" for="building-window-width">Lot width (m)</label><input id="building-window-width" type="number" min="4" max="200" step="1"></div><div><label class="label" for="building-window-depth">Lot depth (m)</label><input id="building-window-depth" type="number" min="4" max="200" step="1"></div></div><label class="label" for="building-window-seed">Building seed</label><input id="building-window-seed" type="text" maxlength="200" spellcheck="false"><div class="building-window-form"></div></section>
<section class="building-window-inspect" hidden><p class="hint">Select a building on the map with the Select tool to see it here.</p><button type="button" class="small building-window-pick">Select on the map</button></section></div>
<button type="button" class="primary building-window-run" hidden>Generate the building</button>`,
  );
  $('.map-area').append(root);
  const q = <T extends HTMLElement>(selector: string): T => root.querySelector<T>(selector)!;
  const body = q<HTMLElement>('.building-window-body'),
    views = q<HTMLElement>('.building-window-views'),
    view3d = q<HTMLElement>('.building-window-3d'),
    previewError = q<HTMLElement>('.building-window-3d-error'),
    note = q<HTMLElement>('.building-window-note'),
    facts = q<HTMLElement>('.building-window-facts'),
    planCanvas = q<HTMLCanvasElement>('.building-window-plan'),
    run = q<HTMLButtonElement>('.building-window-run'),
    spin = q<HTMLButtonElement>('.building-window-spin');
  // The views load with the window (buildingPreview.ts), not with the page.
  let preview: typeof import('../buildingPreview') | undefined,
    turntable: BuildingTurntable | undefined,
    turntableError = '';

  // Generation inputs. The house model form is the house inspector's own (urbanControls, building scope), on a
  // private copy of the settings: what it writes never reaches the project.
  const scope = () => ({ kind: 'building' as const, key: FORM_KEY, id: FORM_ID, defaults: { culture: culture(), ...(pack() ? { pack: pack() } : {}) } as HouseEditConfig });
  const scratch = { ...state.settings, urban: { ...state.settings.urban, backend: state.settings.urban?.backend ?? state.settings.runtime?.backend ?? ('rust' as const), buildings: { [`${FORM_KEY}/${FORM_ID}`]: {} as HouseEditConfig } } };
  const own = (): HouseEditConfig => scratch.urban.buildings[`${FORM_KEY}/${FORM_ID}`] ?? {};
  const culture = (): string => {
    const chosen = own().culture;
    return chosen && chosen !== 'site' ? chosen : state.settings.options.culture;
  };
  /** The form's pack, else the one the site stage gave this culture in a town of the map; else the house model's own. */
  const pack = (): string | undefined => own().pack || (state.world ? architecturePacksOf(state.world).get(culture()) : undefined);
  let form: UrbanControls | undefined,
    formCulture = '';
  const mountForm = (): void => {
    form?.dispose();
    formCulture = culture();
    form = mountUrbanControls(
      q('.building-window-form'),
      () => scratch,
      () => {
        // A new culture brings its own pack, house models and types: the form and the type list start again.
        if (culture() !== formCulture) {
          mountForm();
          fillRoles();
        } else form?.sync();
        if (mode === 'generate') void generate();
        else generated = undefined;
      },
      scope(),
      { hideReset: true },
    );
  };
  const role = q<HTMLSelectElement>('#building-window-role'),
    width = q<HTMLInputElement>('#building-window-width'),
    depth = q<HTMLInputElement>('#building-window-depth'),
    seed = q<HTMLInputElement>('#building-window-seed');
  const fillRoles = (): void => {
    const current = role.value || 'dwelling';
    role.replaceChildren();
    const groups = new Map<string, HTMLOptGroupElement>();
    for (const choice of compatibleBuildingTypes({ culture: culture(), fallbackCulture: state.settings.options.culture, architecture: 'detailed', pack: pack() })) {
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

  const runtime = (): ExecutionRuntime | undefined => (state.settings.urban?.backend === 'native' ? { profile: 'local', server: state.settings.runtime?.localServer ?? 'http://127.0.0.1:8791' } : undefined);
  let styles: Promise<BuildingStyleIndex | undefined> | undefined;
  const styleIndex = (): Promise<BuildingStyleIndex | undefined> =>
    (styles ??= import('../../../../rust/bridge/architecture').then(
      m => m.architecturalStyleIndex(runtime()),
      () => undefined,
    )).catch(() => undefined);

  let mode: 'generate' | 'inspect' = currentPick(state) ? 'inspect' : 'generate',
    generated: Shown | undefined,
    inspected: Shown | undefined,
    generation = 0,
    alive = true;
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
      catalogue = { packs: [], recipes: [], materials: shown.scene?.materials ?? [] };
    const rows: [string, string | undefined][] = [
      ['Culture', translate(urbanCultureLabel(info.culture.culture))],
      ['Architecture pack', catalogueChoiceLabel(catalogue, 'pack', info.culture.pack)],
      ['Building type', typeId && roleLabel(typeId)],
      ['Function', translate(FUNCTION_NAMES[info.function] ?? info.function)],
      ['Model', info.validation === 'preview' ? undefined : modelName(info)],
      ['Detail', translate(info.validation === 'preview' ? 'City volume' : shown.detail || info.validation === 'native' ? 'Detailed' : 'Architectural plan')],
      ['Floors', g.floors === null ? undefined : number(g.floors)],
      ['Height', g.heightM === null ? undefined : metres(g.heightM)],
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
  function appearance(): UrbanBuildingAppearance {
    try {
      const look = city3dPlanOptions(resolveSettingsAppearance(state.settings, state.world ?? undefined, 'view3d')).appearance;
      return { roof: look.roof, colors: look.colors, style: look.style ?? 'cartographic', diagnostic: look.diagnostic === 'uses' ? 'none' : (look.diagnostic ?? 'none') };
    } catch {
      return { style: 'cartographic', diagnostic: 'none' };
    }
  }

  function render(): void {
    if (!alive) return;
    root.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach(tab => tab.setAttribute('aria-selected', String(tab.dataset.mode === mode)));
    run.hidden = q<HTMLElement>('.building-window-generate').hidden = mode !== 'generate';
    q<HTMLElement>('.building-window-inspect').hidden = mode !== 'inspect' || !!inspected;
    const shown = mode === 'generate' ? generated : inspected;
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
    view3d.hidden = !scene || !turntable || !!turntableError;
    planCanvas.hidden = !shown?.plan || !preview;
    views.hidden = view3d.hidden && planCanvas.hidden;
    previewError.hidden = !scene || !turntableError;
    previewError.textContent = previewError.hidden ? '' : translate('3D preview unavailable: {error}').replace('{error}', translate(turntableError));
    note.hidden = !shown?.note;
    note.textContent = shown?.note ?? '';
    if (turntable) {
      try {
        turntable.show(scene && city3dScene(scene, { details: shown.detail && new Map([[shown.detail.id, shown.detail]]) }), appearance());
      } catch (error) {
        showPreviewError(error);
        return;
      }
    }
    drawPlan();
  }

  function drawPlan(): void {
    if (!planCanvas.hidden) preview?.drawBuildingPlan(planCanvas, (mode === 'generate' ? generated : inspected)?.plan);
  }

  async function generate(reroll = false): Promise<void> {
    const call = ++generation;
    const [lotWidth, lotDepth] = [width.valueAsNumber, depth.valueAsNumber].map(v => (Number.isFinite(v) ? Math.min(200, Math.max(4, v)) : 12));
    const lot = rectangle(lotWidth, lotDepth),
      kind = role.value || 'dwelling',
      buildingSeed = seed.value || `${state.settings.options.seed}/building`,
      chosen = culture(),
      house = pack(),
      { culture: _culture, ...edit } = own();
    generated = { note: translate('Generating the building…'), plan: { footprint: [], parcel: lot } };
    render();
    try {
      const [{ planUrbanBuildings }, { defaultHouseConfig }] = await Promise.all([import('../../../../rust/bridge/architecture'), import('../../../../rust/bridge/houses')]);
      if (call !== generation || !alive) return;
      // The town's order (rustUrban.ts): native defaults, the culture's pack, the project's house model, this building's edit.
      const config = mergeHouseEdits(defaultHouseConfig(), { ...(house ? { pack: house } : {}), mode: 'historical_inspired' }, state.settings.urban?.houses?.house_config, edit, { seed: buildingSeed, count: 1 }) as HouseConfig;
      const request = generatedBuildingRequest(lot, kind, chosen, config, reroll);
      seed.value = request.seed;
      const [batch, index] = await Promise.all([planUrbanBuildings({ schema_version: '1', requests: [request] }, runtime()), styleIndex()]);
      if (call !== generation || !alive) return;
      const building = batch.buildings[0];
      if (!building) {
        const refusal = batch.refusals[0];
        generated = {
          title: roleLabel(kind),
          note: translate('No building on this lot: {reason}').replace('{reason}', refusal ? refusal.message : translate('The engine left this lot open.')),
          plan: { footprint: batch.open_spaces[0]?.surface ?? [], parcel: lot, function: 'open_space' },
        };
      } else {
        const info = describeUrbanBuilding(building, index);
        // Names follow the page language: read when drawn.
        generated = {
          get title() {
            return houseModelLabel(info.recipeId, info.label ?? roleLabel(kind), getLanguage());
          },
          scene: { ...batch, buildings: [building] },
          rows: { index, role: kind },
          plan: { footprint: building.footprint, roof: building.roof_footprint, courtyards: building.courtyards, ridges: building.cartographic?.ridges, parcel: lot, entrance: building.entrance, function: building.function },
        };
      }
    } catch (error) {
      if (call !== generation || !alive) return;
      generated = { note: String(error instanceof Error ? error.message : error), plan: { footprint: [], parcel: lot } };
    }
    if (mode === 'generate') render();
    if (generated.scene) void realize(generated);
  }

  function inspect(hit: TownHit): void {
    const world = state.world;
    if (!world || !alive) return;
    if (mode !== 'inspect' || inspected?.entity?.hit !== hit) body.scrollTop = 0;
    mode = 'inspect';
    const b = hit.building as TownHit['building'] & { nativeId?: string };
    const batch = nativeCityRecords(world)?.[hit.settlement]?.scene,
      placed = b.nativeId ? batch?.buildings.find(building => building.id === b.nativeId) : undefined,
      nativeDetail = placed && city3dKind(placed) !== 'silhouette',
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
      rows: placed || volume ? { skip: nativeDetail ? NATIVE_INSPECTED_SKIP : INSPECTED_SKIP } : undefined,
      plan: { ...plan, parcel: buildingParcel(world, hit) },
      note: placed || volume ? undefined : translate('This building has no 3D volume.'),
    };
    // A city volume is already complete. Native plans can gain catalogued labels and exterior detail after the first frame.
    inspected = shown;
    render();
    if (nativeDetail) {
      void styleIndex().then(index => {
        shown.rows = { skip: NATIVE_INSPECTED_SKIP, index };
        if (inspected === shown && mode === 'inspect') render();
      });
      void realize(shown);
    }
  }

  /** The native exterior of a plan (roof meshes, features), realized on demand from its retained plan archive by realizeUrbanBuilding and nativeExteriorDetail. The plan shows until detail arrives. */
  async function realize(shown: Shown): Promise<void> {
    const base = shown.scene?.buildings[0];
    if (!base || city3dKind(base) !== 'compact') return;
    try {
      const [{ realizeUrbanBuilding }, { nativeExteriorDetail }] = await Promise.all([import('../../../../rust/bridge/architecture'), import('../../render/nativeExterior')]);
      const result = await realizeUrbanBuilding(base, runtime(), false, shown.scene);
      shown.detail = nativeExteriorDetail(base, result).building;
    } catch (error) {
      shown.note = translate('Native detail unavailable: {error}').replace('{error}', String(error instanceof Error ? error.message : error));
    }
    if (alive && shown === (mode === 'generate' ? generated : inspected)) render();
  }

  root.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach(tab => {
    tab.onclick = () => {
      if (mode !== tab.dataset.mode) body.scrollTop = 0;
      mode = tab.dataset.mode as typeof mode;
      if (mode === 'generate' && !generated) void generate();
      render();
    };
  });
  spin.onclick = () => {
    if (!turntable) return;
    turntable.setSpinning(!turntable.spinning);
    spin.setAttribute('aria-pressed', String(turntable.spinning));
    spin.textContent = turntable.spinning ? '❚❚' : '▶';
    spin.title = translate(turntable.spinning ? 'Pause the rotation' : 'Resume the rotation');
    spin.setAttribute('aria-label', spin.title);
  };
  spin.title = translate('Pause the rotation');
  spin.setAttribute('aria-label', spin.title);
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
    offLanguage();
    offUnits();
    planResize.disconnect();
    form?.dispose();
    turntable?.dispose();
    root.remove();
    closed();
  }
  q<HTMLButtonElement>('.building-window-close').onclick = close;

  const showPreviewError = (error: unknown): void => {
    if (!alive) return;
    turntableError = String(error instanceof Error ? error.message : error);
    turntable?.dispose();
    turntable = undefined;
    render();
  };
  void import('../buildingPreview')
    .then(module => {
      if (!alive) return;
      preview = module;
      turntable = new module.BuildingTurntable(q<HTMLCanvasElement>('.building-window-3d canvas'), showPreviewError);
      render();
    })
    .catch(showPreviewError);
  /** The map selection changed: show the picked building, or the hint once the selection is cleared. */
  function follow(): void {
    const hit = currentPick(state);
    if (hit) inspect(hit);
    else {
      inspected = undefined;
      render();
    }
  }
  mountForm();
  fillRoles();
  sizeLot();
  const picked = currentPick(state);
  if (picked) inspect(picked);
  else void generate();
  render();
  return { follow, close };
}
