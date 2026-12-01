/** Rust material and illustration products for the retained V2 scene. */
import type { World } from '../../gen/types';
import type { ResolvedAppearance } from '../../render/appearanceRecipe';
import type { V2Settings } from '../contracts';
import { setRoadCanopy } from '../../render/roadStyle';
import { v2DisplayForestAsync, v2ForestOccupationParts, withBuildingOccupationAsync } from '../displayForest';
import { localEditRegions } from '../localEditRegion';
import { fingerprintBytes } from '../terrainFingerprint';
import type { ForestOccupation } from '../../../../rust/bridge/terrainForest';
import { brushClearance, brushOptions, type StampProduct } from '../../render/live/stampProducts';
import { climateOf, type TerrainData } from '../../../../rust/bridge/terrain';
import { activityScene } from '../activitySites';
import { displayTerrainSettings } from '../displayBiome';
import { materialLight } from '../../render/live/materialLight';
import { styleStack } from '../../render/style/spec';
import { moatEnvelopeKey } from '../../render/moatEnvelope';
import { underdarkSceneLook } from '../../render/underdarkLighting';
import { nativeCitiesOf, nativeTerrainLayer } from '../nativeProducts';
import { retainTerrainDisplayPreparation } from '../displayPrep';
import type { Ground } from './contract';
import type { MapState } from './mapState';
import { isUnderdarkBiome } from '../../gen/biomes';
import { noteDisplayRenderer } from '../../render/displayReport';
import { MaterialTiles } from './materialTiles';
import { materialCaveRaster, materialConfiguration, materialSource, materialSourceIdentity, materialTerrainSource } from './materialInputs';
import type { MaterialConfiguration, MaterialSource } from './materialTileProtocol';

function prepareGroundOccupation(world: World, region?: Parameters<typeof withBuildingOccupationAsync>[2]) {
  const parts = v2ForestOccupationParts(world);
  const coverage = parts.occupation.then(base => {
    const buildings = [...nativeCitiesOf(world).flatMap(city => city.scene?.buildings ?? []), ...(activityScene(world)?.buildings ?? [])];
    return withBuildingOccupationAsync(base, { buildings }, region);
  });
  const full = Promise.all([coverage, parts.occupation, parts.detail]).then(([occupation, base, detail]) => occupation && { ...occupation, detail: base ? detail : undefined });
  return { coverage, full };
}

/** Prepare retained material inputs while the Minimal view is on screen. */
function warmMaterialFields(world: World, terrain: TerrainData, parts = () => prepareGroundOccupation(world)): void {
  if (isUnderdarkBiome(world.options.biome)) return;
  retainTerrainDisplayPreparation(world);
  const source = materialTerrainSource(terrain, world.terrain);
  const forest = nativeTerrainLayer(world)?.v2ForestField;
  const worldId = materialWorldId(world, terrain);
  void materialSourceIdentity(materialSource(source, forest), worldId);
  if (world.landuse || nativeCitiesOf(world).length) {
    void parts()
      .full.then(land => materialSourceIdentity(materialSource(source, forest, land), worldId))
      .catch(() => {});
  }
}

function materialWorldId(world: World, terrain: TerrainData): string {
  return fingerprintBytes(new TextEncoder().encode(JSON.stringify(['v2-ground', world.seed, terrain.x, terrain.y, terrain.width])));
}

export class GroundProducts implements Ground {
  private tiles?: MaterialTiles;
  private materialInput?: { terrain: TerrainData; world: World; key: string; source: MaterialSource; occupation?: ForestOccupation };
  private materialLook?: { appearance: ResolvedAppearance; terrain: TerrainData; world: World; settings: V2Settings; water: boolean; woods: boolean; key: string; configuration?: MaterialConfiguration };
  private materialPatch?: Promise<void>;
  private materialPatchAbort?: AbortController;
  materialPresentedRevision?: number;
  private rootPresentation?: { revision: number; resolve: () => void };

  allowMaterialPatch(): void {
    this.rootPresentation?.resolve();
    this.rootPresentation = undefined;
  }
  materialRivers?: Float32Array;
  stampProduct?: StampProduct;
  private stampWork?: Promise<void>;
  private stampPlan?: { world: World; source: MaterialSource; key: string; plan: Promise<Float32Array>; abort: AbortController };
  programWork?: Promise<void>;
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
    const stack = styleStack(r);
    const cities = nativeCitiesOf(world);
    const moats = cities.map(city => moatEnvelopeKey(city.layouts)).join('|');
    const key = JSON.stringify([
      stack?.material,
      stack?.passes.find(pass => pass.id === 'stamps')?.inputs,
      stack?.passes.find(pass => pass.id === 'cave')?.inputs.settings,
      stack?.quality.effective,
      r.ground.style,
      effective.climateZone,
      climateOf(effective),
      effective.hydrology?.riverMode,
      water,
      woods,
      moats,
    ]);
    const prepared = held?.terrain === terrain && held.world === world && held.key === key ? held.configuration : materialConfiguration(terrain, effective, r, world.seed, cities, water, moats);
    const configuration = !woods && prepared?.recipe.kind === 'paper' && prepared.recipe.paper.symbols ? { ...prepared, recipe: { ...prepared.recipe, paper: { ...prepared.recipe.paper, symbols: undefined } } } : prepared;
    this.materialLook = { appearance: r, terrain, world, settings, water, woods, key, configuration };
    return configuration;
  }

  get materialPassKey(): string | undefined {
    return this.material ? `${this.map.resolved?.target === 'export' ? 'export:' : ''}${this.materialLook!.key}` : undefined;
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

  materialEvidence(revision: number) {
    return this.tiles?.evidence(revision);
  }

  noteMaterialPresented(revision: number): void {
    if (revision < 0) return;
    this.materialPresentedRevision = revision;
    const pending = this.rootPresentation;
    if (!pending || pending.revision !== revision) return;
    this.rootPresentation = undefined;
    performance.mark('material:provisional-presented', { detail: { revision, request: this.map.request?.id } });
    pending.resolve();
  }

  cancelMaterialPatch(): void {
    this.materialPatchAbort?.abort();
    this.materialPatchAbort = this.materialPatch = this.rootPresentation = undefined;
  }

  prepareMaterial(): Promise<void> {
    const request = this.map.request;
    const pending = (this.programWork = (this.tiles?.ready() ?? Promise.resolve()).then(
      () => {
        if (this.programWork !== pending || this.map.request !== request) return;
        this.programWork = undefined;
        if (!this.forestJob) request?.mark('programs-ready');
        if (!this.map.disposed) this.map.invalidate();
      },
      error => {
        if (this.programWork === pending) {
          this.programWork = undefined;
          this.programError = error;
          this.map.invalidate();
        }
        throw error;
      },
    ));
    void pending.catch(() => {});
    return pending;
  }

  async materialReady(): Promise<void> {
    while (this.forestJob) await this.forestJob;
    await this.programWork;
    if (this.programError) throw this.programError;
    this.map.request?.mark('programs-ready');
  }

  beginAppearance(): void {
    this.programError = undefined;
    this.programWork = undefined;
  }

  terrainLookPass(): void {
    const material = this.material;
    if (!material) throw new Error('The selected map style has no material recipe.');
    this.materialLookPass(material);
  }

  private materialLookPass(material: MaterialConfiguration): void {
    const map = this.map,
      terrain = map.native!,
      world = map.world!,
      r = map.resolved!,
      settings = map.settings!,
      stack = styleStack(r)!;
    this.cancelMaterialPatch();
    const tiles = (this.tiles ??= new MaterialTiles(
      () => {
        if (map.disposed || !this.ownsMaterialGround) return;
        map.invalidate();
      },
      error => {
        if (map.disposed || !this.ownsMaterialGround) return;
        this.programError = error;
        this.cancelMaterialPatch();
        map.invalidate();
      },
    ));
    const ground = stack.passes.find(pass => pass.id === 'ground')?.inputs;
    const style = stack.material;
    const cavern = material.recipe.kind === 'physical' && material.recipe.terrain?.kind === 'cavern';
    const mode = style.kind === 'physical' && style.relief && !style.diagnostic && !cavern ? (style.land === 'neural' ? 'hillshade' : 'physical') : stack.modules.includes('hillshade') ? 'hillshade' : 'unlit';
    const townGlow = cavern ? underdarkSceneLook(world.options.biome, r.composition.ambience, world.settlements).townGlow : undefined;
    const light = materialLight(ground?.lighting ?? r.ground.lighting, { mode, townGlow, night: ground?.moonlight ?? false, heightMin: material.heightEncoding.min, heightSpan: material.heightEncoding.span });
    this.materialRivers = material.rivers;
    const terrainSource = materialTerrainSource(terrain, world.terrain);
    const worldId = materialWorldId(world, terrain);
    const stamps = material.recipe.kind === 'illustration' ? stack.passes.find(pass => pass.id === 'stamps')?.inputs : undefined;
    const needsForest = !!stamps || stack.modules.some(module => module === 'forest' || module === 'symbols' || module === 'brushes');
    const needsOccupation = needsForest || stack.modules.includes('occupation');
    const fieldKey = JSON.stringify([needsForest, needsOccupation, r.keys.forest, map.input().forestEffective]);
    const held = this.materialInput;
    const matching = held?.terrain === terrain && held.key === fieldKey;
    const source = matching ? held.source : terrainSource;
    const patch = material.recipe.kind !== 'flat' && needsOccupation && (!matching || held.world !== world);
    const root = tiles.configure(source, worldId, material, light, patch);
    noteDisplayRenderer('ground', tiles.backend === 'native-material' ? 'Rust native tiles + WebGL2 light' : 'Rust WASM tiles + WebGL2 light');
    if (!stamps || patch) this.clearStamps();
    if (!patch) {
      if (stamps) this.planStamps(tiles, source, world, settings, r, root, matching ? held.occupation : undefined);
      return;
    }

    const started = performance.now();
    const cancel = (this.materialPatchAbort = new AbortController());
    const revision = tiles.contentRevision();
    const presented =
      r.target === 'export' || this.map.webglUnavailable
        ? Promise.resolve()
        : new Promise<void>((resolve, reject) => {
            this.rootPresentation = { revision, resolve };
            cancel.signal.addEventListener('abort', () => reject(cancel.signal.reason), { once: true });
          });
    const forest = needsForest ? v2DisplayForestAsync(world, settings, r) : Promise.resolve(undefined);
    const occupation = this.groundOccupationProducts().full;
    const work = (this.materialPatch = Promise.all([root, presented, forest, occupation])
      .then(async ([, , field, land]) => {
        cancel.signal.throwIfAborted();
        setRoadCanopy(field, land);
        const source = materialSource(terrainSource, field, land);
        this.materialInput = { terrain, world, key: fieldKey, source, occupation: land };
        performance.measure('material:retained-inputs', { start: started });
        const patched = tiles.configure(source, worldId, material, light);
        if (stamps) this.planStamps(tiles, source, world, settings, r, patched, land);
        await patched;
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
  }

  private clearStamps(): void {
    this.stampPlan?.abort.abort();
    this.stampPlan = this.stampProduct = this.stampWork = undefined;
  }

  private planStamps(tiles: MaterialTiles, source: MaterialSource, world: World, settings: V2Settings, appearance: ResolvedAppearance, root: Promise<unknown>, occupation?: ForestOccupation): void {
    const stack = styleStack(appearance)!;
    const pass = stack.passes.find(pass => pass.id === 'stamps')!;
    const { temperature, precipitation } = climateOf(displayTerrainSettings(settings, world.mapSize));
    const options = brushOptions(pass.inputs, { temperature, rainfall: precipitation }, stack.quality.effective === 'full');
    const key = JSON.stringify(options);
    if (this.stampPlan?.world !== world || this.stampPlan.source !== source || this.stampPlan.key !== key) {
      this.clearStamps();
      const abort = new AbortController();
      const plan = root.then(() => {
        abort.signal.throwIfAborted();
        return tiles.brushStamps(options, brushClearance(world, occupation), abort.signal);
      });
      this.stampPlan = { world, source, key, plan, abort };
    }
    const candidate = this.stampPlan;
    const work = (this.stampWork = candidate.plan.then(
      plan => {
        if (this.stampWork !== work || this.map.world !== world || !this.ownsMaterialStamps || this.map.disposed) return;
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

  private occupationCache?: { world: World; revision: string; products: ReturnType<typeof prepareGroundOccupation>; merged?: ForestOccupation };
  /** Start the next shaded look's occupation work while the Minimal map is preparing. */
  warmMinimalMaterials(): void {
    const { world, native: terrain } = this.map;
    if (world && terrain) warmMaterialFields(world, terrain, () => this.groundOccupationProducts());
  }
  private groundOccupationProducts(): ReturnType<typeof prepareGroundOccupation> {
    const world = this.map.world!,
      v = this.map.scene!.revisions;
    const revision = JSON.stringify([v.roads, v.landuse, v.cities, v.settlements]);
    if (this.occupationCache?.world !== world || this.occupationCache.revision !== revision) {
      // A local town edit merges the buildings again only where it changed them (localEditRegion.ts).
      const held = this.occupationCache,
        rects = held?.merged ? localEditRegions(held.world, world) : undefined,
        region = rects && held?.merged ? { previous: held.merged, rects } : undefined;
      const products = prepareGroundOccupation(world, region);
      products.full.then(
        merged => {
          if (this.occupationCache?.products === products) this.occupationCache.merged = merged;
        },
        () => {
          if (this.occupationCache?.products === products) this.occupationCache = undefined;
        },
      );
      this.occupationCache = { world, revision, products };
    }
    return this.occupationCache.products;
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
