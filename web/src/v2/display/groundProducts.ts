/** The material revision of the GPU ground and the illustration stamp plan for the retained V2 scene. */
import type { World } from '../../gen/types';
import type { ResolvedAppearance } from '../../render/appearanceRecipe';
import type { V2Settings } from '../contracts';
import { setRoadCanopy } from '../../render/roadStyle';
import { v2BuildingOccupation, v2DisplayForest } from '../displayForest';
import type { ForestOccupation } from '../../../../rust/bridge/terrainForest';
import { brushClearance, brushOptions, type StampProduct } from '../../render/live/stampProducts';
import { climateOf, type TerrainData } from '../../../../rust/bridge/terrain';
import { displayBiomeName, displayTerrainSettings } from '../displayBiome';
import { materialLight, type MaterialLight } from '../../render/live/materialLight';
import { roofSceneSun } from '../../render/roofPlaneLight';
import type { TerrainLighting } from '../../render/terrainLighting';
import { styleStack } from '../../render/style/spec';
import { moatEnvelopeKey } from '../../render/moatEnvelope';
import { underdarkSceneLook } from '../../render/underdarkLighting';
import { nativeCitiesOf, terrainWaterRevision } from '../nativeProducts';
import { retainTerrainDisplayPreparation } from '../displayPrep';
import type { Ground } from './contract';
import type { MapState } from './mapState';
import { isUnderdarkBiome } from '../../gen/biomes';
import { landPatch, localOccupationRegions } from '../localEditRegion';
import { notePatch, unionRect } from '../../render/heightPatch';
import { noteDisplayRenderer } from '../../render/displayReport';
import { MaterialTiles } from './materialTiles';
import { satelliteFringe } from './satelliteFringe';
import { carryTerrainSource, materialCaveRaster, materialConfiguration, materialSource, materialTerrainSource } from './materialInputs';
import type { MaterialConfiguration, MaterialSource } from '../../render/ground/source';
import type { RenderMilestone } from '../../render/live/contract';
import { GpuStageError } from '../../render/gpu/submission';
import { hexToRgb } from '../../render/styles';

/** Prepare retained material inputs while the Minimal view is on screen. */
function warmMaterialFields(world: World, terrain: TerrainData): void {
  if (isUnderdarkBiome(world.options.biome)) return;
  retainTerrainDisplayPreparation(world);
  materialTerrainSource(terrain, world.terrain);
  if (world.landuse || nativeCitiesOf(world).length) void Promise.resolve(v2BuildingOccupation(world).read()).catch(() => {});
}

/** A field or a wood edited by hand: the new rasters differ from the held ones over it only (the ground keeps its tiles). */
function noteLandPatch(before: World, from: MaterialSource, after: World, to: MaterialSource): void {
  if (!landPatch(before, after)) return;
  const rects = localOccupationRegions(before, after);
  if (!rects?.length) return;
  const rect = rects.map(r => ({ ...r })).reduce((a, b) => unionRect(a, b));
  for (const input of ['occupation', 'landDetail', 'landClass'] as const) {
    const a = from[input]?.data,
      b = to[input]?.data;
    if (a && b && a !== b) notePatch(a, b, rect);
  }
}

export class GroundProducts implements Ground {
  private tiles?: MaterialTiles;
  private materialInput?: { terrain: TerrainData; key: string; forest: string; satellite: boolean; source: MaterialSource; occupation?: ForestOccupation; world: World };
  private materialLook?: { appearance: ResolvedAppearance; terrain: TerrainData; world: World; settings: V2Settings; water: boolean; woods: boolean; key: string; configuration?: MaterialConfiguration };
  private materialPatch?: Promise<void>;
  private materialPatchAbort?: AbortController;
  materialPresentedRevision?: number;
  waitingForGroundFields = false;
  vegetationRevision?: string;
  materialRivers?: Float32Array;
  stampProduct?: StampProduct;
  private stampWork?: Promise<void>;
  private stampPlan?: { world: World; source: MaterialSource; key: string; plan: Promise<Float32Array>; abort: AbortController };
  /** The ground family of the request's revision is not linked and warmed on the compositor's context yet: settled by
   * the ground layer's `family-ready` milestone, which is what `programs-ready` marks (the CPU fields are `fields-ready`). */
  private family?: { revision: number; promise: Promise<void>; resolve: () => void };
  /** The highest revision whose family was ready on some context. */
  private familyReady = 0;
  /** Why the current revision cannot be shown: terminal for this request (readiness rejects, nothing stays pending). */
  programError?: unknown;

  constructor(private readonly map: MapState) {}

  private get material(): MaterialConfiguration | undefined {
    const { resolved: r, native: terrain, world, settings } = this.map;
    if (!r || !terrain || !world || !settings) return undefined;
    const water = this.map.exportLayers.water !== false && r.ground.layers.water && r.composition.networks.water.visible;
    const woods = this.map.exportLayers.landuse !== false;
    const held = this.materialLook;
    if (held?.appearance === r && held.terrain === terrain && held.world === world && held.settings === settings && held.water === water && held.woods === woods) return held.configuration;
    const effective = displayTerrainSettings(settings, world.mapSize);
    const coldDesertPlots = effective.climateZone === 'steppe' && displayBiomeName(settings, world) === 'desert';
    const stack = styleStack(r);
    const cities = nativeCitiesOf(world);
    const moats = cities
      .map(city => moatEnvelopeKey(city.layouts))
      .filter(Boolean)
      .join('|');
    const key = JSON.stringify([
      stack?.material,
      stack?.passes.find(pass => pass.id === 'stamps')?.inputs,
      stack?.passes.find(pass => pass.id === 'cave')?.inputs.settings,
      stack?.quality.effective,
      r.ground.style,
      effective.climateZone,
      coldDesertPlots,
      climateOf(effective),
      effective.hydrology?.riverMode,
      terrainWaterRevision(terrain, world.terrain),
      water,
      woods,
      moats,
    ]);
    const material = held?.terrain === terrain && held.world.seed === world.seed && held.key === key ? held.configuration : materialConfiguration(terrain, effective, r, world, cities, water, moats);
    const prepared = coldDesertPlots && material ? { ...material, coldDesertPlots } : material;
    const configuration = !woods && prepared?.recipe.kind === 'paper' && prepared.recipe.paper.symbols ? { ...prepared, recipe: { ...prepared.recipe, paper: { ...prepared.recipe.paper, symbols: undefined } } } : prepared;
    this.materialLook = { appearance: r, terrain, world, settings, water, woods, key, configuration };
    return configuration;
  }

  get materialPassKey(): string | undefined {
    return this.material ? `${this.map.resolved?.target === 'export' ? 'export:' : ''}${this.materialLook!.key}` : undefined;
  }

  get materialWaterKey(): string | undefined {
    return this.ownsMaterialWater ? this.material?.waterGeometryKey : undefined;
  }

  get ownsMaterialGround(): boolean {
    return !!this.material;
  }

  get ownsMaterialWater(): boolean {
    if (this.map.exportLayers.terrain === false) return false;
    const recipe = this.material?.recipe;
    return recipe?.kind === 'physical' ? recipe.water.visible : recipe?.kind === 'paintedMap' && recipe.paintedMap.water.visible;
  }

  get ownsMaterialCaverns(): boolean {
    const recipe = this.material?.recipe;
    const terrain = this.map.native;
    return !!terrain && ((recipe?.kind === 'physical' && recipe.terrain?.kind === 'cavern') || (recipe?.kind === 'paper' && !!recipe.paper.cavern)) && !!materialCaveRaster(terrain, this.map.world?.terrain);
  }

  get ownsMaterialStamps(): boolean {
    return this.material?.recipe.kind === 'illustration';
  }

  get materialBackend() {
    return this.tiles?.backend;
  }

  get materialRevision(): number | undefined {
    return this.ownsMaterialGround ? this.tiles?.contentRevision() : undefined;
  }

  cancelMaterialPatch(): void {
    this.materialPatchAbort?.abort();
    this.materialPatchAbort = this.materialPatch = undefined;
    this.waitingForGroundFields = false;
  }

  /** The GPU family of the current revision while it links and warms on the compositor's context. */
  get programWork(): Promise<void> | undefined {
    return this.family?.promise;
  }

  /** After the passes of a request: its GPU milestone is now owed by the live ground layer (`family-ready`), unless
   * that revision's family is already ready. A failure reaches `programError` through `bakeFailed`. */
  prepareMaterial(): void {
    const revision = this.materialRevision;
    if (revision === undefined || this.map.webglUnavailable || this.programError) return;
    if (this.familyReady >= revision) {
      this.map.request?.mark('programs-ready');
      return;
    }
    if (this.family?.revision === revision) return;
    let resolve!: () => void;
    const promise = new Promise<void>(done => (resolve = done));
    this.family = { revision, promise, resolve };
  }

  /** The ground layer's milestones (MaterialGroundTiles.milestone), for the revisions of this map's tiles. */
  private milestone(event: RenderMilestone): void {
    if (event.kind === 'root-presented') this.materialPresentedRevision = event.revision;
    if (event.kind !== 'family-ready') return;
    this.familyReady = Math.max(this.familyReady, event.revision);
    // A failure on an earlier context is over once this one linked the family.
    if (this.programError instanceof GpuStageError && this.programError.generation < event.generation) this.programError = undefined;
    const pending = this.family;
    if (!pending || event.revision < pending.revision) return;
    this.family = undefined;
    pending.resolve();
    this.map.request?.mark('programs-ready');
  }

  /** The CPU products of the look are done (an export then bakes through its own readback), or why they failed. */
  async materialReady(): Promise<void> {
    while (this.forestJob) await this.forestJob;
    if (this.programError) throw this.programError;
  }

  beginAppearance(): void {
    if (this.programError) this.map.passes.reset('terrainLook');
    this.programError = undefined;
    this.family = undefined;
  }

  terrainLookPass(): Promise<void> | void {
    const material = this.material;
    if (!material) throw new Error('The selected map style has no material recipe.');
    return this.materialLookPass(material);
  }

  /** The relief brush gave the map on screen another relief, the rest of the map being the same. */
  followRelief(from: TerrainData, to: TerrainData): boolean {
    const tiles = this.tiles;
    if (!tiles || this.materialPatch || !this.adoptRelief(from, to)) return false;
    const material = this.material;
    if (!material) return false;
    const held = this.materialInput?.terrain === to ? this.materialInput.source : undefined;
    tiles.configure(held ?? materialTerrainSource(to, this.map.world?.terrain), material, tiles.lighting());
    return true;
  }
  /** The light of the look, while the sun of a film stands in for it. */
  private lookLight?: MaterialLight;
  followSun(lighting: TerrainLighting | undefined): boolean {
    const tiles = this.tiles;
    if (!tiles) return false;
    this.lookLight ??= tiles.lighting();
    tiles.relight(lighting ? { ...this.lookLight, ...roofSceneSun(lighting) } : this.lookLight);
    if (!lighting) this.lookLight = undefined;
    return true;
  }
  /** The ground on screen is the last one asked for. */
  get presented(): boolean {
    return !this.tiles || this.materialPresentedRevision === this.tiles.contentRevision();
  }
  /** Fields made for `from` (woods, occupied ground) serve `to` when only its heights moved. */
  private adoptRelief(from: TerrainData, to: TerrainData): boolean {
    if (from === to) return true;
    if (!carryTerrainSource(from, to)) return false;
    const input = this.materialInput;
    if (input?.terrain === from) this.materialInput = { ...input, terrain: to, source: { ...input.source, height: materialTerrainSource(to, this.map.world?.terrain).height } };
    const look = this.materialLook;
    if (look?.terrain === from && from.globalMaxHeight === to.globalMaxHeight && from.globalMinHeight === to.globalMinHeight) this.materialLook = { ...look, terrain: to };
    return true;
  }

  private materialLookPass(material: MaterialConfiguration): Promise<void> | void {
    const map = this.map,
      terrain = map.native!,
      world = map.world!,
      r = map.resolved!,
      settings = map.settings!,
      stack = styleStack(r)!;
    if (this.materialInput) this.adoptRelief(this.materialInput.terrain, terrain);
    this.cancelMaterialPatch();
    const tiles = (this.tiles ??= new MaterialTiles({
      invalidate: () => {
        if (map.disposed || !this.ownsMaterialGround) return;
        map.invalidate();
      },
      failed: error => {
        // A revision the map no longer shows fails for nobody.
        if (map.disposed || !this.ownsMaterialGround || (error.revision !== undefined && error.revision !== tiles.contentRevision())) return;
        this.programError = error;
        this.family = undefined;
        this.cancelMaterialPatch();
        map.invalidate();
      },
      milestone: event => {
        if (!map.disposed) this.milestone(event);
      },
    }));
    const ground = stack.passes.find(pass => pass.id === 'ground')?.inputs;
    const style = stack.material;
    const cavern = material.recipe.kind === 'physical' && material.recipe.terrain?.kind === 'cavern';
    const mode = style.kind === 'physical' && style.relief && !style.diagnostic && !cavern ? (style.land === 'neural' ? 'hillshade' : 'physical') : stack.modules.includes('hillshade') ? 'hillshade' : 'unlit';
    const townGlow = cavern ? underdarkSceneLook(world.options.biome, r.composition.ambience, world.settlements).townGlow : undefined;
    // Painted satellite is Satellite's material washed with its paper at lighting time (materialLight.ts paperMaterial).
    const paper = style.kind === 'physical' && style.paper && !cavern ? (hexToRgb(style.paper.color).map(channel => channel / 255) as [number, number, number]) : undefined;
    const light = materialLight(ground?.lighting ?? r.ground.lighting, { mode, townGlow, night: ground?.moonlight ?? false, heightMin: material.heightEncoding.min, heightSpan: material.heightEncoding.span, paper });
    this.lookLight = undefined;
    this.materialRivers = material.rivers;
    const terrainSource = materialTerrainSource(terrain, world.terrain);
    const stamps = material.recipe.kind === 'illustration' ? stack.passes.find(pass => pass.id === 'stamps')?.inputs : undefined;
    const needsForest = !!stamps || stack.modules.some(module => module === 'forest' || module === 'symbols' || module === 'brushes');
    const needsOccupation = needsForest || stack.modules.includes('occupation');
    const occupation = needsOccupation && material.recipe.kind !== 'flat' ? v2BuildingOccupation(world) : undefined;
    const forestKey = JSON.stringify(needsForest ? [world.seed, r.keys.forest, map.input().forestEffective, map.scene?.revisions.hydrology] : null),
      fieldKey = JSON.stringify([forestKey, occupation?.key]);
    this.vegetationRevision = needsForest ? fieldKey : undefined;
    const held = this.materialInput?.terrain === terrain ? this.materialInput : undefined;
    const satellite = style.kind === 'physical' && !style.diagnostic && !cavern && style.land === 'zoned';
    const matching = held?.key === fieldKey && held.satellite === satellite;
    const source = needsOccupation ? (held?.source ?? terrainSource) : terrainSource;
    const patch = occupation && !matching;
    noteDisplayRenderer('ground', 'GPU ground bake + WebGL2 light');
    if (!stamps) {
      this.clearStamps();
      tiles.releaseStampWorker();
    }
    if (!patch) {
      tiles.configure(source, material, light);
      if (stamps) this.planStamps(tiles, source, world, settings, r, matching ? held.occupation : undefined);
      return;
    }

    // Keep the installed fields while roads, land use or towns prepare their replacement. Installing a bare root
    // between complete field sets would displace the ground and discard the visible tile refinements twice. A new forest
    // (a display biome) keeps the whole previous look until its field lands: the new colours over the old woods were
    // baked once, then every visible tile again with the new woods (fb5 OPEN biome change).
    // The first look of a world has nothing installed: its bare ground (no woods, no towns' occupation) bakes at once,
    // or the paper showed through until the fields landed (fb5 Painted map first display).
    const canReuseFields = held ? held.forest === forestKey && held.satellite === satellite : !this.materialInput;
    this.waitingForGroundFields = !canReuseFields;
    // The iframe waits for the full detailed view before presenting it; a bare root there would be replaced immediately.
    if (canReuseFields && (held || !map.planarTown)) tiles.configure(source, material, light);
    const started = performance.now();
    const cancel = (this.materialPatchAbort = new AbortController());
    const forest = needsForest ? v2DisplayForest(world, settings, r) : undefined;
    const work = (this.materialPatch = Promise.all([forest, occupation.read()])
      .then(([field, land]) => {
        cancel.signal.throwIfAborted();
        setRoadCanopy(field, land);
        const source = materialSource(terrainSource, field, land);
        if (satellite && land && source.occupation) source.occupation.data = satelliteFringe(land, nativeCitiesOf(world));
        this.materialInput = { terrain, key: fieldKey, forest: forestKey, satellite, source, occupation: land, world };
        if (held) noteLandPatch(held.world, held.source, world, source);
        performance.measure('material:retained-inputs', { start: started });
        tiles.configure(source, material, light);
        this.waitingForGroundFields = false;
        this.prepareMaterial();
        if (stamps) this.planStamps(tiles, source, world, settings, r, land);
      })
      .then(
        () => {
          if (this.materialPatch !== work) return;
          this.materialPatch = this.materialPatchAbort = undefined;
          map.invalidate();
        },
        error => {
          if (this.materialPatch !== work || cancel.signal.aborted) return;
          this.cancelMaterialPatch();
          this.programError = error;
          map.invalidate();
        },
      ));
    // The first root of a terrain is useful only with its fields. Later revisions can keep drawing the held ground.
    if (!held) return work;
  }

  private clearStamps(): void {
    this.stampPlan?.abort.abort();
    this.stampPlan = this.stampProduct = this.stampWork = undefined;
  }

  private planStamps(tiles: MaterialTiles, source: MaterialSource, world: World, settings: V2Settings, appearance: ResolvedAppearance, occupation?: ForestOccupation): void {
    const stack = styleStack(appearance)!;
    const pass = stack.passes.find(pass => pass.id === 'stamps')!;
    const { temperature, precipitation } = climateOf(displayTerrainSettings(settings, world.mapSize));
    const options = brushOptions(pass.inputs, { temperature, rainfall: precipitation }, stack.quality.effective === 'full');
    const key = JSON.stringify(options);
    if (this.stampPlan?.world !== world || this.stampPlan.source !== source || this.stampPlan.key !== key) {
      this.clearStamps();
      const abort = new AbortController();
      const plan = tiles.brushStamps(source, options, brushClearance(world, occupation), abort.signal);
      this.stampPlan = { world, source, key, plan, abort };
    }
    const candidate = this.stampPlan;
    const work = (this.stampWork = candidate.plan.then(
      plan => {
        if (this.stampWork !== work || !this.ownsMaterialStamps || this.map.disposed) return;
        this.stampProduct = { atlas: pass.inputs.atlas, plan, size: options.size, holdings: occupation?.detail };
        this.stampWork = undefined;
        this.map.invalidate();
      },
      error => {
        if (this.stampWork !== work || candidate.abort.signal.aborted || this.map.disposed) return;
        this.clearStamps();
        this.programError = error;
        this.map.invalidate();
      },
    ));
  }

  ownsPaperWoods(): boolean {
    const material = this.material?.recipe;
    return material?.kind === 'paper' && !!material.paper.symbols;
  }

  /** Start the next shaded look's occupation work while the Minimal map is preparing. */
  warmMinimalMaterials(): void {
    const { world, native: terrain } = this.map;
    if (world && terrain) warmMaterialFields(world, terrain);
  }
  get forestJob(): Promise<void> | undefined {
    return this.materialPatch ?? this.stampWork;
  }

  miniGround(): HTMLCanvasElement | undefined {
    return this.tiles?.preview();
  }

  groundTiles(): MaterialTiles | undefined {
    return this.tiles;
  }

  dispose(): void {
    this.cancelMaterialPatch();
    this.clearStamps();
    this.tiles?.dispose();
  }
}
