import { machineDecision } from './machineTier';
import { machineViewDefaults } from './machineView';
import { cityForestSettings } from '../render/cityEnvironment';
import { defaultCityLayoutConfig } from '../render/cityGeneration';
import { RURAL_DETAIL_OPTIONS, type RuralRenderOptions } from '../render/ruralDetails';
// Test hook of the V2 page: the debug grid (web/scripts/sheets/regen.mjs) drives v2.html through it.
// Active only with `?test=1`; it installs `window.__v2Test` and changes nothing else.
//
//   v2.html?test=1&lang=en&profile=local&localServer=http://127.0.0.1:8791
//   await __v2Test.prepare({ decor: 'city-temperate-river-s', culture: 'european-organic', population: 500, seed: 'debug-grid-european-organic',
//                            autoPosition: true, site: 'plain', options: ['townMainRoad'], params: { density: '1.2' } })
//   await __v2Test.run()                       // the decor as the whole world -> placement and roads -> the town
//   await __v2Test.view('2d' | '2d-core' | '2d-b')   // frame the town in the current viewport
//   await __v2Test.code()                      // the short generation code of the prepared town (V2 Share dialog)
//   __v2Test.summary()                         // town, site scores, shore distances, camp extent, activity yard
//   __v2Test.camera3d() / __v2Test.setCamera3d(camera)   // the tilt of the map's camera: { x, y, scale, pitch, yaw, navigation, eye? },
//                                                          // radians, pitch 0 = straight down, yaw clockwise from north; any subset to
//                                                          // set. navigation 'orbit' | 'walk' | 'fly'; a free eye stands at (x, y) at
//                                                          // altitude `eye` (metres as drawn) and its pitch may pass the horizon.
//
// Instrumentation (full guide in web/out/v2-only-1128/v2-instrumentation.md):
//   await __v2Test.prepareRegion(patch)             // configure a fresh world before running stages
//   await __v2Test.exportDecor(query, file, extra)  // catalogue recipe, Rust terrain/roads, .decor download
//   await __v2Test.exportSurface(query, file)       // export fresh neural terrain and register its live source
//   await __v2Test.exportRetainedSurface(file)      // export the decor on screen as .surfacebin
//   prepare({ ..., population: 1000000, site: 'bridge', autoPosition: true, edgeMargin?: 0.13, architecture: 'silhouette' | 'detailed',
//             mix: { culture: 'elven', mode: 'phases' | 'sectors', share: 0.55 }, footprint: { nuclei: 3, separation: 1.6 } })
//   await __v2Test.runStage(id, { reroll? })          // what the sidebar button of a family ('region', 'settlements', 'cities') or of
//                                                      // a stage (stageRegistry.ts ids: 'relief-…', 'settle-sites', 'settle-roads',
//                                                      // 'city-composition', 'city-roads', 'city-quarters', 'city-parcels',
//                                                      // 'city-programme', 'city-buildings'...) does, on the page's city scope; the
//                                                      // land use runs after every town stage -> StageReport: status, error, wallMs,
//                                                      // engine timings, counts (blocks, parcels, sites, buildings, refusals...)
//   __v2Test.stageReport(town?)                       // the same report of the world on screen, without running anything
//   await __v2Test.cityProbe({ town?, raster? })      // { layouts, partitions, raster? } of one town
//   __v2Test.captureRequests(on = true)               // keep the engine requests of the next runs (off: no cost)
//   __v2Test.captured()                               // [{ stage, town?, fields }] of the last run
//   __v2Test.capture(stage, { town?, download? })     // JSON text of one request with its raster: a Rust replay fixture
//   __v2Test.display()                                // backends, GL renderers, WebGPU adapter, fallbacks, losses, programs
//   __v2Test.style()                                  // requested look and ordered layers of the presented frame, with owners, inputs and existing timings
//   await __v2Test.vineProbe(reset = true)          // 3D vine stands: points tried, refused (occupation, ground), stood
//   __v2Test.frameState()                             // read the last frame without requesting a repaint or waiting
//   __v2Test.editTrace.enable()                       // record visible clicks and phase timings of the next local edit
//   __v2Test.editTrace.arm(selector)                  // correlate the next trusted click on this command (optional)
//   __v2Test.editTrace.report()                       // click diagnostics, last local run, renderer milestones and counters
//   await __v2Test.setShotAppearance(preset, season, custom?, trees3d?) // update only the display before framing a capture
//   await __v2Test.buildingDetail(mode?)            // Quality control › Detail of this browser ('minimal' | 'flat' | 'v2' | 'crafted' = Low … Extra):
//                                                     // sets `mode` when given -> { chosen, quality, effective, presented } (roof mode of the look on screen)
//   await __v2Test.settled({ timeout?, view? })       // resolves once a frame of the last look asked and of the camera is
//                                                     // drawn complete (FrameState); rejects with the state and its problems
//   await __v2Test.groundBench({ repeats?, compileRuns?, worldRuns?, tiles?, dump? })
//                                                     // lot 0 ground bench (render/ground/bench.ts; driver web/scripts/ground_bench.mjs):
//                                                     // the ground bake of the look last shown, again on a WebGL2 context of its own:
//                                                     // cold link and first draw per program, world pass and per-pass/tile GPU ms,
//                                                     // the three planes of the first `dump` tiles (base64 RGBA8)
//
//   __v2Test.pick(sx, sy)                             // what a click at that CSS pixel of #map takes: { ground, volume?, at, entities }
//   __v2Test.shapes()                                 // the handles of the selection (page/shapeTools.ts): select, drop, setUse
//
// Wall shape tool (wallShapeEditor.ts), on the 2D map:
//   __v2Test.walls(town?)                             // editable circuits: { town, key, index, ring, gates: [{ id, at, kind }] }
//   __v2Test.wallShapeStart(town, key)                // opens the tool on that circuit (throws when it cannot)
//   __v2Test.wallShapeSession()                       // { town, key, ring, gates, changed: { path, gates } } of the draft
//   __v2Test.wallShapeMoveGate(id, { x, y })          // moves the gate of engine id `id` to the nearest curtain point
//   await __v2Test.wallShapeValidate()                // Validate: writes the override, rebuilds the town, waits for the page
//                                                     // -> { changed, override } (the circuit's saved WallOverride)
//   __v2Test.wallShapeCancel()                        // Cancel: nothing written
//   __v2Test.wallShapeMoveVertex(index, { x, y })     // drags curtain vertex `index` of the draft
//   __v2Test.wallShapeAddGate({ x, y }, kind?)        // adds a gate ('gate' | 'postern') at the nearest curtain point
//   __v2Test.wallShapeGate(id, 'remove' | 'toggle')   // removes a gate, or turns it into a postern and back
//   await __v2Test.wallShapeReset(town, key)          // the wall dialog's "Reset shape and gates" -> { override } after the rebuild
//   await __v2Test.projectRoundTrip()                 // Save (.muproj with the world) then Open, as the page does -> { bytes }
//   await __v2Test.battlemaps()                       // opens the battlemap collection -> { prepare, addPicture, open, close }
//   await __v2Test.decodeCode(code)                   // the recipe a generation code opens: { settings, mods }
// `?debug=display` and `?debug=style` (any page load) show these reports in a corner overlay.
//
// The world is the saved decor (web/decors/<id>.decor): relief, sea, lakes and rivers with their widths
// are its own cells (settings.decor, v2/decorTerrain.ts). Town placement uses ui/cityPlacementRule.ts.
// a Rust site search with the site archetype and the framing edge margin (autoPosition), else the decor's own settlement position.
// Placement and road seeds use the decor's seed. The town seed is `seed`.
// The page imports this module only with `?test=1` (page/bootstrap.ts); its value modules load on the first call.
import type { SettlementSpec, SettlementOutput } from '../../../rust/bridge/settlements';
import type { LayoutConfig, ParcelConfig } from '../../../rust/bridge/urbanConfig';
import { setStepSeed, stepSeed } from '../../../rust/bridge/generationSeed';
import type { View } from '../render/view';
import type { World } from '../gen/types';
import type { UrbanSeedStage, V2Settings, V2UrbanControls } from './contracts';
import type { RustTownSnapshot } from './rustUrban';
import type { FrameState } from './display/readiness';
import type { CapturedRequest } from './requestCapture';
import type { BlockAddress } from './cityCode';
import { displayRecord } from '../render/displayReport';
import { styleReport, type StyleReportInput } from '../render/style/report';
import { TERRAIN_RELIEFS } from './terrainSettings';
import type { CompositionRecipe, PresetId } from '../render/composition';
import type { RoofMode } from '../render/roofMode';
import { editMeasurements, type EditSelection } from './editMeasurements';

export interface V2TestBindings {
  getSettings(): V2Settings;
  getWorld(): World | undefined;
  /** The block address resolver of the Share dialog, so code() encodes block edits the same way. */
  blockAddress?: BlockAddress;
  isBusy(): boolean;
  editSelection?(): EditSelection | undefined;
  load(project: { settings: V2Settings; mods: unknown[] }): Promise<void>;
  /** 'all' (default): the whole chain, every place built. 'main': terrain, placement and the main town only;
   * secondary places stay lazy for the background pass (region.autoBuildPopulation, 0 = never). */
  run(places?: 'all' | 'main'): Promise<void>;
  /** Resolves when the background build of small places has nothing left to do. */
  smallPlacesSettled?(): Promise<void>;
  getViewer(): { getView(): View; setView(view: View): void; setNavigation(mode: 'orbit' | 'walk' | 'fly'): void; navigation(): 'orbit' | 'walk' | 'fly' };
  /** What a click at this CSS pixel of the map would take, without clicking (the page's own picking). */
  pick?(sx: number, sy: number): unknown;
  /** A promise when the hold needs later frames: await it before the screenshot. */
  prepareCapture?(): void | Promise<void>;
  /** Rerolls one town's composition seed and rebuilds that town alone (the "Build town" path). */
  rerollTown?(key: string): void;
  /** Resolves when the progressive display (woods after a town build) has caught up; `signal` ends the wait. */
  displaySettled?(signal?: AbortSignal): Promise<void>;
  /** A stage or family of the chain through the sidebar's own commands (page/stageChain.ts), `reroll` as its reroll
   * button; true once the run completed (`lastRunError` says why not). */
  runStage(id: string, reroll: boolean): Promise<boolean>;
  lastRunError(): string | undefined;
  /** The last frame on screen; undefined when the Minimal or classic path draws the map. */
  frameState(): FrameState | undefined;
  displayReport(): Record<string, unknown>;
  styleReportInput(): StyleReportInput;
  /** Resolves once no look change is owed to the map, counted from the moment it is scheduled (page/appearance.ts);
   * rejects with the failure of the last one. */
  appearanceSettled(signal?: AbortSignal): Promise<void>;
  /** Resolves once the map client has no look or map set-up queued or running; rejects when the last look failed. */
  appearanceIdle(): Promise<void>;
  refreshAppearance(): Promise<void>;
  /** The render request of the last look or map asked of the display: the frame to wait for carries it. */
  renderRequest(): number | undefined;
  setCapture(on: boolean): void;
  /** The handles of the selection (page/shapeTools.ts). */
  shapes?(): unknown;
  captured(): CapturedRequest[] | undefined;
  /** The project as the page's Save writes it (binary `.muproj`, with the world). */
  saveProject?(): Promise<ArrayBuffer>;
  /** The wall shape tool of the page (wallShapeEditor.ts), and the wall dialog's "Reset shape and gates". */
  wallShape?: {
    start(town: string, key: string): boolean;
    session(): unknown;
    moveGate(id: number, p: { x: number; y: number }): boolean;
    moveVertex(index: number, p: { x: number; y: number }): boolean;
    addGate(p: { x: number; y: number }, kind?: 'gate' | 'postern'): boolean;
    gate(id: number, action: 'remove' | 'toggle'): boolean;
    validate(): Promise<boolean>;
    reset(town: string, key: string): Promise<void>;
    stop(): void;
  };
}
interface V2TestRegionPatch {
  options?: Record<string, unknown>;
  extent?: number;
  settlementCount?: number;
  generation?: 'procedural' | 'neural';
  runtime?: Record<string, unknown>;
  terrain?: Record<string, unknown>;
  /** 'all' (default) builds every place; 'main' builds the main town only and leaves the others lazy. */
  places?: 'all' | 'main';
  /** Regional settings merged over the page's, e.g. `{ autoBuildPopulation: 0 }` to keep secondary places lazy. */
  region?: Record<string, unknown>;
}

export interface V2TestRequest {
  decor: string;
  /** Defaults to the first settlement and seed of the decor. */
  culture?: string;
  population?: number;
  seed?: string;
  seeds?: Partial<Record<UrbanSeedStage, string>>;
  /** Uses the Rust site search with `site` and the framing edge margin. Otherwise the decor's settlement position. */
  autoPosition?: boolean;
  site?: string;
  sitePrefs?: SettlementSpec['sitePrefs'];
  position?: { x: number; y: number };
  /** Review option keys and layout or parcel parameters. */
  options?: string[];
  params?: Record<string, string>;
  /** Structured inputs for scenarios that specify layout, parcel and house settings separately. */
  urban?: Pick<V2UrbanControls, 'layout' | 'parcels' | 'houses'>;
  /** Programme intent (`activity` with an activities.json template, or an `isolated-*` intent) and settlement condition. */
  programme?: { intent: string; template?: string };
  state?: string;
  /** Footprint family (sheet `formes`), or footprint fields (megacities: `{ nuclei, separation }`), and fortification override. */
  footprint?: string | Record<string, string | number>;
  fortification?: string;
  /** Building architecture from render/cityContract.ts. Omit to keep the current page setting. */
  architecture?: import('../render/cityContract').CityArchitecture;
  /** Second culture, its distribution across phases or sectors, and share from 0 to 1. */
  mix?: { culture: string; mode?: 'phases' | 'sectors'; share?: number };
  /** Placement edge margin as a share of the map width. Default: the framed margin of the population
   * with `autoPosition` (cityPlacementRule.ts), else the placement default. */
  edgeMargin?: number;
}

/** What a stage run did and what the world on screen holds (`runStage`, `stageReport`). */
export interface V2StageReport {
  stage?: string;
  town?: string;
  status: 'done' | 'failed' | 'not-run' | 'current';
  error?: string;
  /** Wall time of the whole run as the page sees it (engine, transfer, display), and its display part (`v2:show`). */
  wallMs?: number;
  showMs?: number;
  /** Engine timings of the world (stats `ms.*`): `region`, `towns`, `landuse`, `total`, and the town's own stage requests
   * (`town.quarters`, `town.parcels`, `town.programme`, `town.buildingSites`, `town.builtCapacity`, `town.townProjection`...). */
  timings: Record<string, number>;
  counts: { settlements: number; roads: number; quarters: number; blocks: number; parcels: number; sites: number; buildings: number; refusals: number; openSpaces: number };
  /** Counts for the town building pass. */
  buildings?: { architecture: string; stage: string; requests: number; admitted: number; silhouettes: number; refusals: number; openSpaces: number; regenerated: number; refusalCodes: Record<string, number> };
  backend?: { region?: string; urban?: string; terrain?: string; generation?: string };
  warnings: string[];
}

const PARCEL_FLAGS = ['streetAlignedHomes', 'denserSmallholdings'];
/** Review options that are V2 display settings: `appearance.rural.<key>` (render/ruralDetails.ts). */
const RURAL_FLAGS: readonly string[] = RURAL_DETAIL_OPTIONS;
/** Review options that are other V2 display settings: `appearance.city.readableGardens`, `naming.rpgLabels`. */
const DISPLAY_FLAGS = ['readableGardens', 'rpgLabels'];

/** Parse a parameter according to its field default. */
function typed(defaults: Record<string, unknown>, key: string, raw: string): unknown {
  const base = defaults[key];
  if (typeof base === 'boolean') return raw === 'true' || raw === '1' || raw === 'on';
  if (typeof base === 'number' || (base === null && raw.trim() !== '' && Number.isFinite(Number(raw)))) {
    const value = Number(raw);
    if (!Number.isFinite(value)) throw new Error(`PARAMS ${key}: number expected, got ${raw}`);
    return value;
  }
  // Structured settings (the hybrid style sheet) come as JSON.
  if (base !== null && typeof base === 'object') return JSON.parse(raw);
  return raw;
}

/** Layout and parcel settings of the request: review options, parameters, programme, condition, footprint. */
function urbanSettings(req: V2TestRequest, layoutDefaults: Record<string, unknown>, parcelDefaults: Record<string, unknown>): { layout: Partial<LayoutConfig>; parcels: Partial<ParcelConfig>; rural: RuralRenderOptions; options: string[] } {
  const layout: Record<string, unknown> = {},
    parcels: Record<string, unknown> = {},
    rural: Record<string, boolean> = {},
    applied: string[] = [];
  const unknown = (req.options ?? []).filter(key => !PARCEL_FLAGS.includes(key) && !RURAL_FLAGS.includes(key) && !DISPLAY_FLAGS.includes(key) && typeof layoutDefaults[key] !== 'boolean');
  if (unknown.length) throw new Error(`Unknown OPTS: ${unknown.join(', ')}`);
  for (const key of req.options ?? []) {
    applied.push(key);
    if (DISPLAY_FLAGS.includes(key)) continue;
    (PARCEL_FLAGS.includes(key) ? parcels : RURAL_FLAGS.includes(key) ? rural : layout)[key] = true;
  }
  for (const [key, raw] of Object.entries(req.params ?? {})) {
    if (key in layoutDefaults && key !== 'programme' && key !== 'footprint') layout[key] = typed(layoutDefaults, key, raw);
    else if (key in parcelDefaults || PARCEL_FLAGS.includes(key)) parcels[key] = typed({ ...parcelDefaults, streetAlignedHomes: false, denserSmallholdings: false }, key, raw);
    else throw new Error(`Unknown PARAMS key: ${key}`);
  }
  if (req.programme || req.state) layout.programme = { ...(req.programme ?? {}), ...(req.state ? { state: req.state } : {}) };
  if (req.footprint) layout.footprint = typeof req.footprint === 'string' ? { family: req.footprint } : { ...req.footprint };
  if (req.fortification) layout.fortification = req.fortification;
  return { layout: layout as Partial<LayoutConfig>, parcels: parcels as Partial<ParcelConfig>, rural, options: applied };
}

export function mountV2TestHook(bindings: V2TestBindings): void {
  let request: V2TestRequest | undefined;
  const town = () => {
    const world = bindings.getWorld(),
      place = world?.settlements?.[0];
    const snapshot = place ? (world?.debug?.v2RustCities as Record<string, RustTownSnapshot> | undefined)?.[place.key] : undefined;
    return { world, place, snapshot };
  };
  const mainKey = (): string | undefined => {
    const places = bindings.getWorld()?.settlements;
    return (places?.find(place => place.main) ?? places?.[0])?.key;
  };
  /** Timings and counts of the world on screen for the town `key` (default: the main one). */
  const report = (key = mainKey()): V2StageReport => {
    const world = bindings.getWorld(),
      stats = world?.stats ?? {},
      place = world?.settlements?.find(s => s.key === key),
      snapshot = key ? (world?.debug?.v2RustCities as Record<string, RustTownSnapshot> | undefined)?.[key] : undefined;
    const timings: Record<string, number> = {};
    for (const [name, value] of Object.entries(stats)) if (name.startsWith('ms.') && typeof value === 'number') timings[name.slice(3)] = value;
    for (const [stage, ms] of Object.entries(snapshot?.timings ?? {})) timings[`town.${stage}`] = ms;
    const layouts = snapshot?.layouts ?? [],
      partitions = snapshot?.programmePartitions ?? snapshot?.partitions ?? [],
      scene = snapshot?.scene,
      urban = place?.urban ?? (place?.main ? world?.urban : undefined);
    const refusalCodes: Record<string, number> = {};
    for (const refusal of scene?.refusals ?? []) refusalCodes[refusal.code] = (refusalCodes[refusal.code] ?? 0) + 1;
    return {
      ...(key ? { town: key } : {}),
      status: 'current',
      timings,
      counts: {
        settlements: world?.settlements?.length ?? 0,
        roads: world?.roads?.length ?? 0,
        quarters: layouts.reduce((n, layout) => n + ((layout as { quarters?: unknown[] }).quarters?.length ?? 0), 0),
        blocks: layouts.reduce((n, layout) => n + (layout.blocks?.length ?? 0), 0),
        parcels: partitions.reduce((n, partition) => n + (partition.parcels?.length ?? 0), 0),
        sites: snapshot?.sites?.length ?? 0,
        buildings: urban?.buildings?.length ?? 0,
        refusals: scene?.refusals.length ?? 0,
        openSpaces: scene?.open_spaces.length ?? 0,
      },
      ...(snapshot?.stage === 'buildings'
        ? {
            buildings: {
              architecture: String(bindings.getSettings().urban?.architecture ?? 'silhouette'),
              stage: snapshot.stage,
              requests: snapshot.requests?.length ?? snapshot.sites?.length ?? 0,
              admitted: scene?.buildings.length ?? 0,
              silhouettes: scene?.buildings.filter(building => building.recipe_id === 'silhouette').length ?? 0,
              refusals: scene?.refusals.length ?? 0,
              openSpaces: scene?.open_spaces.length ?? 0,
              regenerated: Number(stats[`v2.housesRegenerated:${key}`] ?? 0),
              refusalCodes,
            },
          }
        : {}),
      backend: { region: stats['v2.regionBackend'] as string | undefined, urban: (stats[`v2.urbanBackend:${key}`] ?? stats['v2.urbanBackend']) as string | undefined, terrain: stats.backend as string | undefined, generation: stats.generationBackend as string | undefined },
      warnings: String(stats[`v2.urbanWarnings:${key}`] ?? '')
        .split(' | ')
        .filter(Boolean),
    };
  };
  const mapSize = (): HTMLElement => {
    const map = document.querySelector<HTMLElement>('#map');
    if (!map) throw new Error('No #map viewport');
    return map;
  };
  /** Nearest water cell (sea, lake, river) of the world's own mask, within `reach` metres. */
  const nearWater = (world: World, x: number, y: number, reach: number): number => {
    const grid = world.terrain.height,
      n = grid.w,
      cell = world.mapSize / n,
      k = Math.ceil(reach / cell),
      cx = Math.floor(x / cell),
      cy = Math.floor(y / cell);
    let best = Infinity;
    for (let j = -k; j <= k; j++)
      for (let i = -k; i <= k; i++) {
        const gx = cx + i,
          gy = cy + j;
        if (gx < 0 || gy < 0 || gx >= n || gy >= n) continue;
        const w = world.terrain.water[gy * n + gx];
        if (!w || w === 4) continue;
        best = Math.min(best, Math.hypot((gx + 0.5) * cell - x, (gy + 0.5) * cell - y));
      }
    return best;
  };
  async function prepareRegion(patch: V2TestRegionPatch): Promise<void> {
    const settings = structuredClone(bindings.getSettings());
    Object.assign(settings.options, patch.options ?? {});
    if (patch.region) settings.region = { ...settings.region, ...patch.region } as V2Settings['region'];
    if (patch.runtime) settings.runtime = { ...settings.runtime, ...patch.runtime } as V2Settings['runtime'];
    if (patch.terrain) settings.terrain = { ...settings.terrain, ...patch.terrain } as V2Settings['terrain'];
    if (patch.extent) {
      settings.extent = patch.extent;
      if (!patch.options?.mapDimensions) delete settings.options.mapDimensions;
    } else if (patch.options?.mapDimensions && settings.options.mapDimensions) {
      settings.extent = Math.max(settings.options.mapDimensions.width, settings.options.mapDimensions.height);
    }
    if (patch.settlementCount) settings.settlementCount = patch.settlementCount;
    if (patch.generation) settings.generation = patch.generation;
    request = undefined;
    await bindings.load({ settings, mods: [] });
  }
  const api = {
    ready: true,
    editTrace: editMeasurements({ isBusy: bindings.isBusy, view: () => bindings.getViewer().getView(), selection: bindings.editSelection }),
    /** Resolved hardware tier (including ?machine= overrides); independent of explicit style protection. */
    machine: () => {
      const decision = machineDecision();
      return { ...decision, available3d: machineViewDefaults(decision.tier).available };
    },
    settings: () => structuredClone(bindings.getSettings()),
    loadSettings: (settings: V2Settings) => bindings.load({ settings, mods: [] }),
    groundVariant: () => bindings.getSettings().appearance?.composition?.ground.variant,
    async setShotAppearance(preset: PresetId, season: number, custom?: { ground: Pick<CompositionRecipe['ground'], 'look' | 'variant'> }, trees3d?: boolean) {
      const { writeAppearanceControl } = await import('./renderControls');
      const settings = bindings.getSettings();
      // The modelled 3D trees are a user switch, off by default (machineView.ts): a shot of the tilted trees asks for them.
      if (trees3d !== undefined) writeAppearanceControl(settings, 'appearance.city.trees3d', trees3d);
      writeAppearanceControl(settings, 'appearance.composition.preset', custom ? 'parchment' : preset);
      writeAppearanceControl(settings, 'appearance.composition.effects.season', season);
      writeAppearanceControl(settings, 'appearance.composition.effects.ambience', 'day');
      const recipe = settings.appearance!.composition!;
      recipe.text.visible = false;
      if (custom) {
        recipe.preset = custom.ground.look;
        Object.assign(recipe.ground, custom.ground);
        recipe.vegetation.look = 'painted';
        recipe.landuse.rural = 'off';
        recipe.landuse.urban = 'off';
      }
      await bindings.refreshAppearance();
      return recipe.ground.variant;
    },
    /** The building detail level of the toolbar's Quality control, as its Detail select sets it; `effective` is what a live
     * draw uses (low at Light quality), `presented` the roof mode of the look last presented. */
    async buildingDetail(mode?: RoofMode) {
      const { buildingDetailFor, getBuildingDetailPreference, getDisplayQuality, setBuildingDetailPreference } = await import('../render/displayQuality');
      if (mode) setBuildingDetailPreference(mode);
      const quality = getDisplayQuality();
      return { chosen: getBuildingDetailPreference(), quality, effective: buildingDetailFor(quality), presented: bindings.styleReportInput().presentedLook?.composition.buildings.roof };
    },
    /** Generates a catalogue terrain using the shared Rust bridge and exports it without rendering. */
    async exportDecor(query: string, file: string, extra?: import('./testTerrainExport').CatalogDecorOptions) {
      return (await import('./testTerrainExport')).exportCatalogDecor(query, file, extra);
    },
    async prepare(req: V2TestRequest): Promise<{ mapSize: number; options: string[]; edgeMargin: number; position?: { x: number; y: number } }> {
      const [{ decodeDecor }, { decorBiome, decorClimate, decorClimateZone }, { cityPlacementRequest, framedEdgeMargin }, { defaultSettlementConfig }, { defaultLayoutConfig, defaultParcelConfig }] = await Promise.all([
        import('../ui/decor'),
        import('../ui/decorClimate'),
        import('../ui/cityPlacementRule'),
        import('../../../rust/bridge/settlements'),
        import('../../../rust/bridge/urbanConfig'),
      ]);
      const response = await fetch(`/decors/${encodeURIComponent(req.decor)}.decor`);
      if (!response.ok) throw new Error(`Decor not found: ${req.decor}`);
      const bytes = new Uint8Array(await response.arrayBuffer()),
        decor = decodeDecor(bytes),
        meta = decor.meta,
        width = decor.raster.width;
      const query = new URLSearchParams(meta.query),
        relief = query.get('relief') ?? meta.tags.relief ?? 'flat';
      const original = meta.settlements[0],
        culture = req.culture ?? original?.culture ?? 'european-organic',
        population = req.population ?? original?.population ?? 500,
        seed = req.seed ?? meta.seed;
      const settings = structuredClone(bindings.getSettings());
      delete settings.options.importedHeight;
      delete settings.options.center;
      settings.decor = { id: req.decor, bytes };
      settings.generation = 'procedural';
      // Placement and routes use the decor seed. The town keeps its own seed.
      const placementSeed = meta.seed || seed;
      let draws = setStepSeed(setStepSeed(seed, 'settle-sites', placementSeed), 'settle-roads', placementSeed);
      for (const [stage, draw] of Object.entries(req.seeds ?? {})) draws = setStepSeed(draws, `city/*/${stage}`, draw);
      Object.assign(settings.options, { seed: draws, culture, population, workflow: 'list', mapSize: width, biome: decorBiome(meta) });
      // The decor relief goes to terrain.relief (options.relief only takes the legacy families, as in cityCode).
      settings.terrain = {
        ...settings.terrain,
        ...((TERRAIN_RELIEFS as readonly string[]).includes(relief) ? { relief: relief as NonNullable<V2Settings['terrain']>['relief'] } : {}),
        climate: decorClimateZone(meta),
        climateValues: decorClimate(meta),
        forest: cityForestSettings(query),
      };
      settings.extent = width;
      delete settings.options.mapDimensions;
      settings.settlementCount = 1;
      settings.local = {};
      // Place the town using the requested site criteria.
      const spec: SettlementSpec = {
        key: 'main', // local edits are encoded in the city code only for 'main' or site-N keys
        name: original?.name ?? '',
        population,
        culture,
        sitePrefs: req.sitePrefs ?? {},
        siteType: req.autoPosition ? (req.site ?? 'auto') : (req.position && req.site) || original?.siteType || 'auto',
        ...(req.autoPosition ? {} : { position: req.position ?? (original ? { ...original.center } : { x: width / 2, y: width / 2 }) }),
      };
      const edgeMargin = req.edgeMargin ?? (req.autoPosition ? framedEdgeMargin(population, width) : defaultSettlementConfig().edgeMargin);
      settings.options.cultureMix = req.mix ? { id: req.mix.culture, mode: req.mix.mode ?? 'phases', t: req.mix.share ?? 0.5 } : undefined;
      const placement = cityPlacementRequest({ ...defaultSettlementConfig(), mode: 'list', relief: (TERRAIN_RELIEFS as readonly string[]).includes(relief) ? relief : 'flat', main: spec, list: [spec], edgeMargin });
      // Saved decors keep the road options of their time; exits are now per class and chosen from the region (auto).
      const savedRoads = meta.roadConfig ? (({ exits: _exits, ...rest }) => rest)(meta.roadConfig) : undefined;
      settings.region = { placement, ...(savedRoads ? { roads: savedRoads } : {}), resolution: Math.max(64, Math.min(1024, decor.raster.n)) };
      const urban = urbanSettings(req, defaultCityLayoutConfig() as unknown as Record<string, unknown>, defaultParcelConfig() as unknown as Record<string, unknown>);
      settings.urban = { ...settings.urban, layout: urban.layout, parcels: urban.parcels, ...req.urban, ...(req.architecture ? { architecture: req.architecture } : {}) };
      // Rural details are display settings: outside the composition, so the sheet's later preset switch keeps them.
      settings.appearance = { ...(settings.appearance ?? { style: settings.options.style }), rural: urban.rural };
      settings.appearance.city = { ...settings.appearance.city, readableGardens: urban.options.includes('readableGardens') };
      settings.naming = { ...settings.naming, rpgLabels: urban.options.includes('rpgLabels') };
      delete settings.urban.local;
      request = req;
      await bindings.load({ settings, mods: [] });
      return { mapSize: width, options: urban.options, edgeMargin, ...(spec.position ? { position: spec.position } : {}) };
    },
    /** Town edit: new composition seed for the first town, rebuilt alone; resolves when the page is idle again. */
    async rerollTown(): Promise<void> {
      const { place } = town();
      if (!place || !bindings.rerollTown) throw new Error('No town');
      bindings.rerollTown(place.key);
      while (bindings.isBusy()) await new Promise(resolve => setTimeout(resolve, 20));
      await bindings.displaySettled?.();
    },
    async run(): Promise<void> {
      if (!request) throw new Error('prepare() first');
      await bindings.run();
      await bindings.displaySettled?.();
      const world = bindings.getWorld();
      if (!world?.settlements?.length)
        throw new Error(
          `The chain produced no placed town (stage ${world?.stats?.['v2.stage'] ?? '?'}, backend ${world?.stats?.['v2.regionBackend'] ?? '?'}, requested ${world?.stats?.['settlements.requested'] ?? '?'}, warning: ${world?.stats?.['settlements.warning'] || 'none'})`,
        );
      if (world.stats.decor !== request.decor) throw new Error(`The world is not the saved decor ${request.decor} (terrain backend ${world.stats.backend})`);
    },
    /** Frames the town in the real viewport (#map size): the whole town, its core at 1.4 px/m, an activity yard at 7 px/m. */
    async view(kind: '2d' | '2d-core' | '2d-b'): Promise<View> {
      const { world, place, snapshot } = town();
      if (!world || !place) throw new Error('No town');
      const [{ layoutExtent }, { cityFocusView }] = await Promise.all([import('../../../rust/bridge/urban'), import('../ui/cityPlacementRule')]);
      const extent = layoutExtent(snapshot?.layouts) ?? { center: place.center, radius: place.radius };
      const map = mapSize(),
        w = map.clientWidth,
        h = map.clientHeight,
        yard = api.summary().focus;
      let view: View = yard ? { cx: yard.x, cy: yard.y, scale: 7 } : cityFocusView(extent, w, h);
      if (kind === '2d-core') view = { ...view, scale: 1.4 };
      // Keep the requested frame inside the map.
      const hw = w / (2 * view.scale),
        hh = h / (2 * view.scale);
      if (2 * hw < world.mapSize) view.cx = Math.max(hw, Math.min(world.mapSize - hw, view.cx));
      if (2 * hh < world.mapSize) view.cy = Math.max(hh, Math.min(world.mapSize - hh, view.cy));
      bindings.getViewer().setView(view);
      return bindings.getViewer().getView();
    },
    /** The V2 short generation code of the prepared town: paste it in the V2 Share dialog to generate it again. */
    async code(): Promise<string> {
      const { encodeCityCode } = await import('./cityCode');
      return encodeCityCode(bindings.getSettings(), bindings.blockAddress);
    },
    /** The current world, for capture scripts (engine request replays). */
    world: () => bindings.getWorld(),
    summary() {
      const { world, place, snapshot } = town();
      const urban = (place as any)?.urban ?? (world as any)?.urban;
      const placed = (world?.debug?.v2RustRegion as { placement?: SettlementOutput } | undefined)?.placement?.settlements?.find(s => s.key === place?.key);
      const layout = snapshot?.layouts?.[0];
      // Activity rows frame their working yard: the parcels allocated to the activity, else the first block.
      let focus: { x: number; y: number } | undefined;
      if (request?.programme) {
        const partition = (snapshot?.programmePartitions ?? snapshot?.partitions)?.[0] as any;
        const ids = new Set((partition?.programme?.allocations ?? []).filter((a: any) => ['craft.activity', 'defence.fort', 'commerce.caravanserai'].includes(a.role)).map((a: any) => a.parcelId));
        const ring: { x: number; y: number }[] = (partition?.parcels ?? []).filter((q: any) => ids.has(q.id)).flatMap((q: any) => q.shape.outer);
        const points = ring.length ? ring : (layout?.blocks?.[0]?.shape.outer ?? []);
        if (points.length) focus = { x: points.reduce((s, p) => s + p.x, 0) / points.length, y: points.reduce((s, p) => s + p.y, 0) / points.length };
      }
      let shore: { centreToWaterM: number; builtToWaterM: number } | undefined;
      let campRadius: number | undefined;
      if (world && place) {
        let built = Infinity,
          radius = 150;
        for (const block of layout?.blocks ?? [])
          for (const q of block.shape.outer) {
            built = Math.min(built, nearWater(world, q.x, q.y, 250));
            radius = Math.max(radius, Math.hypot(q.x - place.center.x, q.y - place.center.y));
          }
        shore = { centreToWaterM: Math.round(nearWater(world, place.center.x, place.center.y, 1500)), builtToWaterM: Math.round(built) };
        campRadius = Math.min(radius, 900);
      }
      return {
        ready: true,
        busy: bindings.isBusy(),
        mapSize: world?.mapSize,
        mapDimensions: world?.options.mapDimensions,
        decor: world?.stats.decor,
        town: place ? { key: place.key, x: place.center.x, y: place.center.y, radius: place.radius, archetype: place.archetype, buildings: urban?.buildings?.length ?? 0, scores: placed?.scores, layoutArchetype: (layout as any)?.archetype } : null,
        shore,
        campRadius,
        focus,
      };
    },
    /** Apply test settings without running generation. Use runStage for staged generation. */
    prepareRegion,
    /** Generates a whole region with the page's runtime, optionally building only its main town. */
    async runRegion(patch: V2TestRegionPatch): Promise<void> {
      await prepareRegion(patch);
      await bindings.run(patch.places);
      await bindings.displaySettled?.();
      if (!bindings.getWorld()?.settlements?.length) throw new Error('The region has no placed town');
    },
    async exportSurface(query: string, file: string) {
      const world = bindings.getWorld();
      if (!world) throw new Error('Generate terrain before exporting a surface');
      await (await import('./testTerrainExport')).exportSurfaceSource(world, bindings.getSettings(), query, file);
    },
    /** The regional Rust roads as routed, including their paths and grades. */
    async regionalRoads() {
      const world = bindings.getWorld();
      if (!world) throw new Error('Generate a region before reading its roads');
      return (await import('./roadEditing')).roadOutput(world);
    },
    async exportRetainedSurface(file: string) {
      const world = bindings.getWorld();
      if (!world) throw new Error('Open a retained terrain before exporting its surface');
      const { retainedDecorOf } = await import('./decorTerrain');
      const decor = retainedDecorOf(world.terrain);
      if (!decor) throw new Error('The V2 map is not a saved decor');
      await (await import('./testTerrainExport')).downloadSurface(decor, file);
    },
    /** Generates the recipe as loaded (a shared #city= code with its edits), without reloading it. */
    async generateLoaded(places?: 'all' | 'main'): Promise<void> {
      await bindings.run(places);
      await bindings.displaySettled?.();
    },
    /** Waits until the background build of small places is done (then the display settles), before a shot. */
    async smallPlacesSettled(): Promise<void> {
      await bindings.smallPlacesSettled?.();
      await bindings.displaySettled?.();
    },
    battlemaps: async () => (await import('./battlemap')).openBattlemaps(),
    /** The 2D view (centre in metres, px/m), for capture scripts that move the camera frame by frame. */
    getView: () => bindings.getViewer().getView(),
    setView: (view: View) => {
      bindings.getViewer().setView(view);
      return bindings.getViewer().getView();
    },
    /** Hold the settled presentation for a review-sheet screenshot. */
    prepareCapture: () => bindings.prepareCapture?.(),
    /** What a click at this CSS pixel of the map would take, without clicking: the volume met, the ground point, the entities. */
    pick: (sx: number, sy: number) => bindings.pick?.(sx, sy),
    /** The map's camera, its tilt included (centre, scale, pitch, yaw, navigation). */
    camera3d: () => {
      const view = bindings.getViewer().getView();
      return { x: view.cx, y: view.cy, scale: view.scale, pitch: view.pitch ?? 0, yaw: view.yaw ?? 0, navigation: bindings.getViewer().navigation(), eye: view.eye };
    },
    setCamera3d: (camera: unknown) => {
      const viewer = bindings.getViewer(),
        view = viewer.getView(),
        wanted = (camera ?? {}) as { x?: number; y?: number; scale?: number; pitch?: number; yaw?: number; eye?: number; navigation?: 'orbit' | 'walk' | 'fly' };
      if (wanted.navigation) viewer.setNavigation(wanted.navigation);
      const current = viewer.getView();
      viewer.setView({ cx: wanted.x ?? current.cx, cy: wanted.y ?? current.cy, scale: wanted.scale ?? view.scale, pitch: wanted.pitch ?? current.pitch, yaw: wanted.yaw ?? current.yaw, eye: wanted.eye ?? current.eye });
    },

    // --- instrumentation -----------------------------------------------------------------------------------------------
    /** Runs a family or a stage of the chain exactly as its sidebar button does (page/stageChain.ts: the same targets,
     * city scope and shown stage output), `reroll` as its reroll button. Upstream stages run only when stale; downstream
     * products are kept for reuse. The land use follows every town stage. Reports on the main town unless `town`. */
    async runStage(id: string, options: { town?: string; reroll?: boolean } = {}): Promise<V2StageReport> {
      const shows = performance.getEntriesByName('v2:show').length,
        started = performance.now();
      const done = await bindings.runStage(id, !!options.reroll);
      const wallMs = Math.round(performance.now() - started),
        show = performance.getEntriesByName('v2:show'),
        error = bindings.lastRunError();
      return { ...report(options.town), stage: id, status: done ? 'done' : error ? 'failed' : 'not-run', ...(error ? { error } : {}), wallMs, ...(show.length > shows ? { showMs: Math.round(show[show.length - 1].duration) } : {}) };
    },
    /** The stage report of the world on screen (timings of its last runs, counts), without running anything. */
    stageReport: (town?: string): V2StageReport => report(town),
    /** Resolved inputs for the visual capture of the main town. */
    async cityInputs() {
      const { world, place } = town();
      if (!world || !place) throw new Error('No town');
      const settings = bindings.getSettings();
      const [{ resolveRustUrbanControls }, { URBAN_SEED_STAGES, urbanSeed }] = await Promise.all([import('./rustUrban'), import('./urbanSeeds')]);
      return {
        decor: world.stats.decor,
        decorSeed: stepSeed(settings.options.seed, 'settle-sites'),
        culture: place.culture,
        population: place.population,
        center: place.center,
        seeds: Object.fromEntries(URBAN_SEED_STAGES.map(stage => [stage, urbanSeed(settings, place.key, stage)])),
        urban: resolveRustUrbanControls(settings, place.key, { ...settings.options, culture: place.culture, population: place.population }),
      };
    },
    /** Reports one town (default: the main one): its quarter layouts (center, centers, blocks,
     * quays, phases...), its parcels, and with `raster` the settlement raster they sit on. */
    async cityProbe(options: { town?: string; raster?: boolean } = {}) {
      const world = bindings.getWorld(),
        key = options.town ?? mainKey(),
        place = world?.settlements?.find(s => s.key === key),
        snapshot = key ? (world?.debug?.v2RustCities as Record<string, RustTownSnapshot> | undefined)?.[key] : undefined;
      if (!world || !place) throw new Error('No town');
      const partitions = snapshot?.programmePartitions ?? snapshot?.partitions;
      return { key, center: place.center, radius: place.radius, stage: snapshot?.stage, layouts: snapshot?.layouts, partitions: partitions?.length ? partitions : undefined, ...(options.raster ? { raster: (await import('./rustUrban')).rustSettlementRaster(world) } : {}) };
    },
    /** Keeps the engine requests of the following runs (off by default: no capture cost). */
    captureRequests: (on = true): void => bindings.setCapture(on),
    /** The engine requests of the last run: stage (`sites`, `roads`, `quarters`, `parcels`, `programme`, `buildingSites`,
     * `builtCapacity`, `landuse`), town, number of calls and fields of the last request. */
    captured: () => (bindings.captured() ?? []).map(entry => ({ stage: entry.stage, ...(entry.town ? { town: entry.town } : {}), count: entry.count, fields: Object.keys(entry.request) })),
    /** The circuits the wall shape tool can edit (all towns, or `town`), with their land gates and engine gate ids. */
    async walls(town?: string) {
      const { editableWalls } = await import('./wallShape');
      return editableWalls(bindings.getWorld())
        .filter(wall => !town || wall.town === town)
        .map(wall => ({ town: wall.town, key: wall.key, index: wall.index, ring: wall.source.ring, gates: wall.source.gates }));
    },
    wallShapeStart(town: string, key: string): void {
      if (!bindings.wallShape?.start(town, key)) throw new Error(`The wall tool cannot open ${town}/${key}: no such circuit, the page is busy or the view is tilted`);
    },
    wallShapeSession: () => bindings.wallShape?.session(),
    wallShapeMoveGate(id: number, point: { x: number; y: number }): void {
      if (!bindings.wallShape?.moveGate(id, point)) throw new Error(`No gate ${id} in the open wall session`);
    },
    /** Validate as the panel's button does; resolves once the town is rebuilt and the display caught up. */
    async wallShapeValidate(): Promise<{ changed: boolean; override?: unknown }> {
      const session = bindings.wallShape?.session() as { town?: string; key?: string } | undefined;
      if (!session?.town || !session.key) throw new Error('No wall circuit open: wallShapeStart() first');
      const changed = (await bindings.wallShape?.validate()) ?? false;
      while (bindings.isBusy()) await new Promise(resolve => setTimeout(resolve, 20));
      await bindings.displaySettled?.();
      return { changed, override: structuredClone(bindings.getSettings().urban?.local?.[session.town]?.layout?.overrides?.walls?.[session.key]) };
    },
    wallShapeCancel: () => bindings.wallShape?.stop(),
    shapes: () => bindings.shapes?.(),
    wallShapeMoveVertex(index: number, point: { x: number; y: number }): void {
      if (!bindings.wallShape?.moveVertex(index, point)) throw new Error(`No vertex ${index} in the open wall session`);
    },
    wallShapeAddGate(point: { x: number; y: number }, kind: 'gate' | 'postern' = 'gate'): void {
      if (!bindings.wallShape?.addGate(point, kind)) throw new Error('No wall circuit open: wallShapeStart() first');
    },
    wallShapeGate(id: number, action: 'remove' | 'toggle'): void {
      if (!bindings.wallShape?.gate(id, action)) throw new Error(`No gate ${id} in the open wall session`);
    },
    /** "Reset shape and gates" of the wall dialog; resolves once the town is rebuilt and the display caught up. */
    async wallShapeReset(town: string, key: string): Promise<{ override?: unknown }> {
      await bindings.wallShape?.reset(town, key);
      while (bindings.isBusy()) await new Promise(resolve => setTimeout(resolve, 20));
      await bindings.displaySettled?.();
      return { override: structuredClone(bindings.getSettings().urban?.local?.[town]?.layout?.overrides?.walls?.[key]) };
    },
    /** Saves the project as the page's Save does (binary `.muproj` with the world) and opens it again as Open does. */
    async projectRoundTrip(): Promise<{ bytes: number }> {
      const buffer = await bindings.saveProject?.();
      if (!buffer) throw new Error('The page cannot save its project');
      const bytes = buffer.byteLength;
      const { parseProjectBinary } = await import('./projectBinary');
      await bindings.load(await parseProjectBinary(buffer));
      await bindings.displaySettled?.();
      return { bytes };
    },
    /** The recipe a generation code decodes to, as the Share dialog's Open reads it. */
    async decodeCode(code: string): Promise<{ settings: V2Settings; mods: unknown[] }> {
      const { decodeCityCode } = await import('./cityCode');
      const { settings, mods } = decodeCityCode(code);
      return { settings, mods };
    },
    /** One request of the last run as JSON (typed arrays as plain arrays): the request fields and its raster's fields, the
     * fixture of the Rust replay examples. `download`: also saved as `v2-<stage>[-<town>].json`. */
    capture(stage: string, options: { town?: string; download?: boolean } = {}): string {
      const entries = (bindings.captured() ?? []).filter(entry => entry.stage === stage && (!options.town || entry.town === options.town));
      if (!entries.length) throw new Error(`No captured ${stage} request${options.town ? ` for ${options.town}` : ''}: call captureRequests() before the run`);
      const entry = entries[entries.length - 1],
        json = JSON.stringify(entry.request, (_key, value) => (ArrayBuffer.isView(value) && !(value instanceof DataView) ? Array.from(value as unknown as ArrayLike<number>) : value));
      if (options.download) {
        const link = document.createElement('a');
        link.href = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
        link.download = `v2-${stage}${entry.town ? `-${entry.town}` : ''}.json`;
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      }
      return json;
    },
    /** What draws the map and why (read-only): the compositor or simplified view, material tiles, the GL renderer,
     * the neural WebGPU adapter, the fallbacks and losses, and each GPU program
     * or pipeline with its compile time (`compiling`: still in the driver). */
    display() {
      const record = displayRecord();
      const frame = bindings.styleReportInput();
      const report = styleReport(frame);
      return { ...bindings.displayReport(), ...record, styleReport: report, presentedRequest: frame.presentedRequest, effectiveQuality: frame.tier, programs: record.programs.map(p => ({ ...p, compiling: p.ms === undefined })) };
    },
    style() {
      return styleReport(bindings.styleReportInput());
    },
    /** The 3D vine stands since the last call (terrain3dTrees.ts VINE_PROBE): calls, vineyard patches, points tried, refused
     * by the occupation or the ground, stood, with a refused and a stood point; `reset` clears it after reading. */
    async vineProbe(reset = true) {
      const [{ VINE_PROBE }, { treeRoots }] = await Promise.all([import('../render/terrain3dTrees'), import('../render/vegetation/rootCache')]);
      const copy = { ...JSON.parse(JSON.stringify(VINE_PROBE)), roots: { ...treeRoots.stats } };
      if (reset) Object.assign(VINE_PROBE, { calls: 0, patches: 0, tried: 0, gated: 0, ground: 0, emitted: 0, sample: undefined, point: undefined });
      return copy;
    },
    frameState: () => bindings.frameState(),
    async groundBench(options?: import('../render/ground/bench').GroundBenchOptions) {
      const [{ groundBench }, { latestGroundBake }] = await Promise.all([import('../render/ground/bench'), import('./display/materialTiles')]);
      const bake = latestGroundBake();
      if (!bake) throw new Error('groundBench(): no ground bake configured; show a material style first');
      return groundBench(bake, options);
    },
    /** Resolves once the compositor (or the fallback view, in its own cases) has drawn a frame of the last look asked of
     * the map and of the camera `view` (default: the viewer's) with every layer complete: no generation running, no look
     * change owed (a change counts from the moment it is scheduled), the frame carrying the last render request, the ground
     * tiles of this look uploaded and faded in, water, contours, town and names done,
     * the camera at rest when the frame was presented. Rejects with the failure of the last look, or after `timeout` ms
     * with the frame state and what is still missing (`error.state`, `error.problems`); every wait and repaint stops then.
     * Resolves undefined when no world is displayed. */
    async settled(options: { timeout?: number; view?: View } = {}): Promise<FrameState | undefined> {
      const timeout = options.timeout ?? 180_000,
        deadline = new AbortController(),
        timer = setTimeout(() => deadline.abort(new Error('timeout')), timeout),
        signal = deadline.signal;
      const { frameProblems, nextFrame } = await import('./display/readiness');
      let waiting = 'generation running';
      try {
        while (bindings.isBusy()) {
          signal.throwIfAborted();
          await new Promise(resolve => setTimeout(resolve, 50));
        }
        waiting = 'look change owed';
        await bindings.appearanceSettled(signal);
        await bindings.appearanceIdle();
        waiting = 'display work pending';
        await bindings.displaySettled?.(signal);
        // Two animation frames in a row with nothing missing: the frame on screen is the final one.
        const renderRequest = bindings.renderRequest();
        for (let clean = 0; ;) {
          const state = bindings.frameState(),
            // The viewer can still be easing to a new camera after the display work completes.
            wanted = { view: options.view ?? bindings.getViewer().getView(), request: renderRequest },
            problems = state ? frameProblems(state, wanted) : [];
          if (bindings.isBusy()) problems.push('generation running');
          if (state?.programError) throw Object.assign(new Error(`settled(): ${state.programError}`), { state, problems });
          clean = problems.length ? 0 : clean + 1;
          if (clean >= 2) return state;
          waiting = problems.join('; ');
          await nextFrame(signal);
        }
      } catch (error) {
        if (!signal.aborted) throw error;
        const state = bindings.frameState();
        throw Object.assign(new Error(`settled() timed out after ${timeout} ms: ${waiting}`), { state, problems: waiting.split('; ') });
      } finally {
        clearTimeout(timer);
        deadline.abort(new Error('settled() ended'));
      }
    },
  };
  (window as any).__v2Test = api;
}
