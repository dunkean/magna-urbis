import { riverSegmentsInBox } from '../../riverCapsules';
import { diagnosticKey, TownDiagnostics } from './diagnostics';
import { roofSunKey } from '../../roofPlaneLight';
import { planLineWidthPx } from '../planLook';
import { buildingMarkColors, buildingMarkSteps, type BuildingMarkStrokes } from './buildingMarks';
import { StreetBeds } from './streetBeds';
import { roadGroundKey } from '../../roadStyle';
/**
 * The GPU town renderer: the retained state of one town scene on one WebGL2 context and its lifecycle.
 *
 * Geometry is built and uploaded once per scene (setScene) and once per building set (setBuildings); a view,
 * palette, layer or level-of-detail change rewrites per-feature colour tables (styleTables.ts), never geometry; a
 * frame (frame.ts) sets uniforms and issues a fixed handful of draws. Two owners: `createCityGlRenderer` on its own
 * canvas (exact-frame plans), which uploads when a build
 * completes and handles context loss; `createCityGlRendererOn` on the live compositor's context (the live town
 * layer), where packing, uploads, table preparation and program links are sliced and run from the owner's work.
 * One closure on purpose: programs, packs, state keys and pending commits change together at every upload, context
 * loss and dispose, and nothing outside reads them except a frame, which receives them as `GpuTown`.
 */
import { cityPaletteLook } from '../../style/cityPalette';
import type { Point } from '../../../../../rust/bridge/urban';
import { firstBuilding, sameBuildingTier, buildingById, type BuildingSet } from './buildingSet';
import type { CityLayers, CityLod, CityPalette, CityScene } from '../model/contract';
import { selectCityLod } from '../levels';
import { buildGardenStrokes, buildStreetStrokes, buildTowers, cityOrigin, fillMesh, packBuildingsSteps, packPlanSteps, runSteps, STROKE_STRIDE, type CityGlFillMesh, type CityGlFillSource, type CityGlStrokes } from '../../cityGlBuild';
import { buildingColorsSteps, DEFAULT_LAYERS, gardenColors, planColorsSteps, planMaterialTable, roofMaterialTable, streetColorsSteps, streetMaterialTable, type CityGlDraws, type TownStyleState } from './styleTables';
import { SELECTION, gardenBedsShown } from '../look';
import { YardStrokeBuilder, yardColors } from '../../cityGlYards';
import type { YardBoundary } from '../../cityLotEnclosures';
import { isBlended } from '../../groundBlend';
import { mapLandSnowKey, roofSeasonKey } from '../../seasonPalette';
import { loadMaterialImages, uploadMaterialArrays } from '../../buildingMaterials';
import { cityWallDetails, cityWallColors, cityWallStrokes, createCityGlWalls, type CityGlWalls } from '../../cityWalls'; // walls hook (cityWalls.ts)
import { streetUsesAlbedo, CityGlDrawOptions, CityGlFrame, CityGlBuildStats, CityGlRenderer, CityGlSharedRenderer, CityGlCreateOptions } from './contract';
import { FILL_VS, FILL_FS, PAVED_VS, PAVED_FS, STROKE_VS, STROKE_FS, TFILL_VS, TFILL_FS, DISC_VS, DISC_FS, WATER_VS, WATER_FS, strokeVariant } from './shaders';
import { Program, PendingProgram, startProgram, programLinked, finishProgram, compile, deletePending } from './programs';
import { tableRows, replaceBufferParts, FillPack, FillPages, StrokePack, crossingStart, type CellColors, type CellPaint, type FillPage } from './packs';
import { changedStreets, sameWalls, sameYards } from './sceneChanges';
import { CellPageMesh, type MeshCell } from './cellMesh';
import { planDrawOrder, buildingDrawOrder, CITY_EDIT_CELL, planEditCells, cellsInRects, drawPageKey, sameBuildingPage, samePlanPage, splitBuildingsSteps, splitPlanSteps, type CityGlBuildingPage, type CityGlPlanPage } from './pages';
import { drawTownFrame } from './frame';
import { Triangulator } from './triangulator';
import { cityGlPick } from './hostTools';
import { SOFTWARE_GL } from '../../softwareGl';
import { gpuContext } from '../../gpu/context';
import { countWork } from '../../workCount';

const defaultWorkers = (): number => Math.max(0, Math.min(4, ((globalThis.navigator?.hardwareConcurrency ?? 2) >> 1) - 1));
export function createCityGlRenderer(canvas: HTMLCanvasElement | OffscreenCanvas, create: CityGlCreateOptions = {}): CityGlRenderer {
  const maybe = canvas.getContext('webgl2', { antialias: create.antialias ?? true, premultipliedAlpha: true, alpha: true, depth: true, stencil: true, preserveDrawingBuffer: false, failIfMajorPerformanceCaveat: !create.allowSoftware }) as WebGL2RenderingContext | null;
  if (!maybe) throw new Error(create.allowSoftware ? 'WebGL2 indisponible' : 'WebGL2 matériel indisponible');
  const gl: WebGL2RenderingContext = maybe;
  if (!create.allowSoftware) {
    const info = gl.getExtension('WEBGL_debug_renderer_info'),
      name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    if (SOFTWARE_GL.test(name)) {
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      throw new Error(`WebGL2 logiciel (${name})`);
    }
  }
  const core = cityGlCore(gl, canvas, create, false);
  return Object.assign(core, {
    canvas,
    resize(width?: number, height?: number): void {
      const el = canvas as HTMLCanvasElement,
        dpr = globalThis.devicePixelRatio || 1;
      const w = Math.max(1, Math.round(width ?? (el.clientWidth || canvas.width / dpr) * dpr)),
        h = Math.max(1, Math.round(height ?? (el.clientHeight || canvas.height / dpr) * dpr));
      if (canvas.width !== w) canvas.width = w;
      if (canvas.height !== h) canvas.height = h;
    },
  });
}
/** A cityGl renderer on a context owned by someone else (the live compositor's shared WebGL2 context). Throws when a
 * program does not compile. Every draw takes its target from `options.target`. */
export function createCityGlRendererOn(gl: WebGL2RenderingContext, create: Pick<CityGlCreateOptions, 'onInvalidate'> = {}): CityGlSharedRenderer {
  return cityGlCore(gl, undefined, create, true);
}
/** The renderer on `gl`. `canvas`: the renderer's own canvas (context events handled here); `deferUpload`: built meshes
 * wait for `upload()` instead of being uploaded when their build completes. */
function cityGlCore(gl: WebGL2RenderingContext, canvas: HTMLCanvasElement | OffscreenCanvas | undefined, create: CityGlCreateOptions, deferUpload: boolean): CityGlSharedRenderer {
  let fillP: Program, strokeP: Program, discP: Program, pavedP: Program, tfillP: Program, texturedP: Program, waterP: Program;
  let streetBeds = new StreetBeds(gl);
  let diagnostics = new TownDiagnostics(gl),
    drapeDiagnostics = new TownDiagnostics(gl);
  const diagnosticsOf = (o: CityGlDrawOptions): TownDiagnostics => (o.drapeTile ? drapeDiagnostics : diagnostics);
  const streetLook = (o: CityGlDrawOptions) => (o.layers?.streets !== false ? o.live : undefined);
  let waterInput: { scene: CityScene; rivers: Float32Array } | undefined;
  let water: { source: Float32Array; vbo: WebGLBuffer; vao: WebGLVertexArrayObject; count: number } | undefined,
    streetCrossings = 0;
  // Textured materials: the albedo array (loaded lazily on the first textured draw) and the key of each uploaded material table.
  let albedoTex: WebGLTexture | undefined,
    albedoLoading = false,
    albedoFailed = false,
    planMaterialsReady = false,
    streetMatKey = '',
    builtMatKey = '';
  // The fills as spatial pages (pages.ts): an edit packs, triangulates, colours and uploads only the pages it changed.
  let plan: FillPages<CityGlPlanPage> | undefined, built: FillPages<CityGlBuildingPage> | undefined, streets: StrokePack | undefined, walls: StrokePack | undefined, selection: StrokePack | undefined;
  let towers: { vbo: WebGLBuffer; vao: WebGLVertexArrayObject; count: number; bytes: number; parts: readonly ArrayBuffer[] } | undefined;
  let scene: CityScene | undefined,
    buildings: BuildingSet | undefined,
    snowAltitude: number | undefined,
    origin: Point = { x: 0, y: 0 };
  let streetSurface = true;
  let sceneRevision: number | undefined, buildingRevision: number | undefined;
  let planMesh: PageBuild<CityGlPlanPage>[] | undefined, builtMesh: PageBuild<CityGlBuildingPage>[] | undefined, streetData: CityGlStrokes | undefined, wallData: CityGlStrokes | undefined, towerData: ArrayBuffer[] | undefined;
  let styleKey = '',
    streetKey = '',
    wallKey = '',
    builtKey = '',
    draws: CityGlDraws | undefined,
    towerColors: [string, string] = ['#5a5248', '#2f2a24'];
  let buildingMarks: { pack: StrokePack; shadows: number; ridges: number } | undefined;
  let markStrokes: BuildingMarkStrokes | undefined;
  let selectionKey = '',
    lastLod: CityLod | undefined,
    generation = 0,
    buildingGeneration = 0,
    lost = false,
    disposed = false,
    lastFrame: CityGlFrame | undefined;
  let buildStats: CityGlBuildStats | undefined, buildingStats: CityGlBuildStats | undefined;
  // Deferred uploads (shared context): the commits of the last completed builds, run by `upload()`.
  let commitPlan: (() => number) | undefined, commitBuildings: (() => number) | undefined;
  // Lot enclosures of the live look (setYards): instances, the looks of their features, the palette of their colours.
  let yards: { runs: StrokePack; jambs: StrokePack; looks: YardBoundary[]; palette: string } | undefined;
  let yardPalette: CityPalette | undefined;
  // Readable gardens: their strokes packed for a scene the first time a frame shows them, coloured by the look (`key`).
  let gardens: { scene: CityScene; pack: StrokePack | undefined; key: string } | undefined;
  // Sliced packing (shared context): resumable packers advanced by `step()`, oldest first; `done(false)` drops one.
  interface PackJob {
    kind: 'scene' | 'buildings';
    steps: Generator<void, void>;
    done(finished: boolean): void;
    fail(error: unknown): void;
  }
  const packJobs: PackJob[] = [];
  const packed = (kind: PackJob['kind'], steps: Generator<void, void>): Promise<boolean> =>
    new Promise((done, fail) => {
      packJobs.push({ kind, steps, done, fail });
      invalidate();
    });
  /** Drops the packings in progress (all, or the building sets only): their setScene / setBuildings return unfinished. */
  const abortPacking = (all: boolean): void => {
    for (let i = packJobs.length - 1; i >= 0; i--)
      if (all || packJobs[i].kind === 'buildings') {
        const [job] = packJobs.splice(i, 1);
        job.done(false);
      }
  };
  const abortedStats = (start: number): CityGlBuildStats => ({ packMs: 0, triangulateMs: 0, assembleMs: 0, uploadMs: 0, workers: 0, totalMs: performance.now() - start });
  const triangulator = new Triangulator();
  // On its own canvas the renderer is the plan path of the look (render/city/planPath.ts): its own street floors.
  const planPath = !deferUpload;

  let wallGl: CityGlWalls; // walls hook: detailed fortifications (cityWalls.ts)
  function init(): void {
    fillP = compile(gl, FILL_VS, FILL_FS);
    strokeP = compile(gl, strokeVariant(STROKE_VS, 0), strokeVariant(STROKE_FS, 0));
    discP = compile(gl, DISC_VS, DISC_FS);
    pavedP = compile(gl, PAVED_VS, PAVED_FS);
    tfillP = compile(gl, TFILL_VS, TFILL_FS);
    texturedP = compile(gl, strokeVariant(STROKE_VS, 3), strokeVariant(STROKE_FS, 3));
    waterP = compile(gl, WATER_VS, WATER_FS);
    wallGl = createCityGlWalls(gl); // walls hook
  }
  // Shared context: the same programs linked without blocking (`programsStep`, from the owner's work), never on first
  // use; the private canvas compiles them at once as before.
  const parallelLink = deferUpload && !!gl.getExtension('KHR_parallel_shader_compile');
  const programDefs: Array<[string, string, (p: Program) => void]> = [
    [
      FILL_VS,
      FILL_FS,
      p => {
        fillP = p;
      },
    ],
    [
      strokeVariant(STROKE_VS, 0),
      strokeVariant(STROKE_FS, 0),
      p => {
        strokeP = p;
      },
    ],
    [
      DISC_VS,
      DISC_FS,
      p => {
        discP = p;
      },
    ],
    [
      PAVED_VS,
      PAVED_FS,
      p => {
        pavedP = p;
      },
    ],
    [
      TFILL_VS,
      TFILL_FS,
      p => {
        tfillP = p;
      },
    ],
    [
      strokeVariant(STROKE_VS, 3),
      strokeVariant(STROKE_FS, 3),
      p => {
        texturedP = p;
      },
    ],
    [
      WATER_VS,
      WATER_FS,
      p => {
        waterP = p;
      },
    ],
  ];
  const linking: { pending: PendingProgram; set: (p: Program) => void; done: boolean }[] = [];
  let programsReady = !deferUpload,
    wallsMade = !deferUpload;
  const madePrograms = (): Program[] => [fillP, strokeP, discP, pavedP, tfillP, texturedP, waterP].filter(p => !!p);
  if (!deferUpload) init();
  /** The pages of a build on the GPU: the kept ones as they are (made again only when a later upload let them go), the
   * others from their new mesh; the pages of `previous` not kept are released. */
  function pagesOn<T>(builds: readonly PageBuild<T>[], previous: FillPages<T> | undefined): FillPages<T> {
    const old = new Map(previous?.pages.map(p => [p.key, p]));
    const groups = new Map<number, MeshCell<T>[]>();
    for (const b of builds) {
      const key = drawPageKey(b.key);
      let cells = groups.get(key);
      if (!cells) groups.set(key, (cells = []));
      cells.push({ key: b.key, part: b.part, order: b.order, mesh: b.mesh! });
    }
    const pages: FillPage<T>[] = [];
    for (const [key, cells] of groups) {
      const held = old.get(key);
      old.delete(key);
      if (held) {
        const dirty = cells.filter(c => held.geometry.cells.get(c.key)?.mesh !== c.mesh);
        if (!dirty.length && held.geometry.cells.size === cells.length && cells.every(c => held.geometry.cells.get(c.key)!.order === c.order)) {
          pages.push(held);
          continue;
        }
        const groupsOfCells = new Set(cells.map(c => c.key));
        const removed = [...held.geometry.cells.keys()].filter(key => !groupsOfCells.has(key));
        if (held.geometry.patch(cells, held.pack.uploadRange, held.pack.moveIndices)) {
          for (const key of removed) held.pack.removeCell(key);
          for (const c of dirty) held.pack.invalidateCell(c.key);
          held.box = held.geometry.box;
          pages.push(held);
          continue;
        }
        held.pack.dispose();
      }
      const geometry = new CellPageMesh(cells);
      pages.push({ key, geometry, box: geometry.box, pack: new FillPack(gl, geometry.mesh) });
    }
    for (const p of old.values()) p.pack.dispose();
    return new FillPages(pages);
  }
  function* prepareColors<T>(pages: FillPages<T>, key: string, make: (c: MeshCell<T>) => Generator<void, CellColors>, current: () => boolean): Generator<void, void> {
    for (const page of pages.pages) {
      if (page.pack.has(key)) continue;
      const patches: CellPaint[] = [];
      for (const cell of page.geometry.cells.values()) {
        if (!page.pack.needsCell(key, cell.key)) continue;
        const colors = yield* make(cell);
        if (!current()) return;
        patches.push({ cell: cell.key, first: page.geometry.slots.get(cell.key)!.feature.start, colors });
      }
      page.pack.colors(key, patches);
      const active = pages === plan ? styleKey : builtKey;
      if (active && active !== key) page.pack.table(active);
    }
    pages.forget(key);
  }
  function* preparePlan(pl: FillPages<CityGlPlanPage>, key: string, style: TownStyleState) {
    yield* prepareColors(
      pl,
      key,
      function* (c) {
        const pc = yield* planColorsSteps(c.part.plan, c.mesh, style);
        return { ...pc, extra: { hatch: pc.hatch, feather: pc.feather, edgeStyle: pc.edgeStyle } };
      },
      () => plan === pl,
    );
  }
  function* prepareBuildings(bb: FillPages<CityGlBuildingPage>, key: string, style: TownStyleState) {
    yield* prepareColors(
      bb,
      key,
      function* (c) {
        const bc = yield* buildingColorsSteps(c.part.buildings, style);
        return { ...bc, extra: bc.roofGrain };
      },
      () => built === bb,
    );
  }
  let uploadedWallDetails: ReturnType<typeof cityWallDetails> | undefined;
  let uploadedWalls: CityGlStrokes | undefined, uploadedStreets: CityGlStrokes | undefined;
  let yardBuilder: YardStrokeBuilder | undefined, yardOrigin: Point | undefined;
  let yardSources: readonly (readonly YardBoundary[] | undefined)[] | undefined;
  const streetPaintDirty = new Set<number>(),
    streetMaterialDirty = new Set<number>();
  function uploadPlan(changes?: { base: CityGlStrokes; indices: readonly number[] }): number {
    const t = performance.now(),
      previous = plan;
    plan = planMesh ? pagesOn(planMesh, previous) : (previous?.dispose(), undefined);
    if (changes && streets && changes.base === uploadedStreets && streetData?.parts) {
      if (streetData !== uploadedStreets) streets.replaceParts(streetData, changes.indices);
      for (const i of changes.indices) streetPaintDirty.add(i);
      for (const i of changes.indices) streetMaterialDirty.add(i);
      if (tableRows(streets.layout, changes.base.streets?.length ?? 0) !== tableRows(streets.layout, scene?.streets.length ?? 0)) {
        streetKey = streetMatKey = '';
      }
    } else if (streetData !== uploadedStreets || !streets) {
      streets?.dispose();
      streets = streetData && new StrokePack(gl, streetData);
      streetKey = streetMatKey = '';
      streetPaintDirty.clear();
      streetMaterialDirty.clear();
    }
    streetCrossings = crossingStart(streetData);
    uploadedStreets = streetData;
    if (wallData !== uploadedWalls || !walls) {
      if (walls?.strokes.parts && wallData?.parts) walls.replaceParts(wallData);
      else {
        walls?.dispose();
        walls = wallData && new StrokePack(gl, wallData);
      }
      const details = scene && cityWallDetails(scene);
      if (!uploadedWallDetails || !details || details.length !== uploadedWallDetails.length || details.some((d, i) => d !== uploadedWallDetails![i])) wallGl.upload(scene, origin);
      uploadedWallDetails = details;
      wallKey = '';
      if (towerData) {
        towers ??= { vao: gl.createVertexArray()!, vbo: gl.createBuffer()!, count: 0, bytes: 0, parts: [] };
        const data = replaceBufferParts(gl, towers.vbo, towers.bytes, towers.parts, towerData);
        towers.vbo = data.vbo;
        towers.bytes = data.bytes;
        towers.count = towerData.reduce((n, p) => n + p.byteLength / 8, 0);
        towers.parts = towerData;
        gl.bindVertexArray(towers.vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, towers.vbo);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
        gl.vertexAttribDivisor(0, 1);
        gl.bindVertexArray(null);
      }
    }
    uploadedWalls = wallData;
    styleKey = selectionKey = '';
    planMaterialsReady = false;
    selection?.dispose();
    selection = undefined;
    return performance.now() - t;
  }
  function uploadBuildings(): number {
    const t = performance.now();
    built = builtMesh ? pagesOn(builtMesh, built) : (built?.dispose(), undefined);
    buildingMarks?.pack.dispose();
    buildingMarks = undefined;
    if (markStrokes) {
      const pack = new StrokePack(gl, markStrokes.strokes);
      pack.colors(buildingMarkColors, buildingMarkColors);
      buildingMarks = { pack, shadows: markStrokes.shadows, ridges: markStrokes.ridges };
    }
    builtKey = builtMatKey = '';
    selectionKey = '';
    selection?.dispose();
    selection = undefined;
    return performance.now() - t;
  }
  const invalidate = (): void => {
    if (!disposed) create.onInvalidate?.();
  };
  const onLost = (e: Event): void => {
    e.preventDefault();
    lost = true;
    invalidate();
  };
  const onRestored = (): void => {
    // Old GL objects are invalid after restoration. Keep Canvas active until
    // programmes and the latest retained CPU meshes have all been reuploaded.
    lost = true;
    plan = built = streets = walls = selection = undefined;
    towers = undefined;
    uploadedWallDetails = undefined;
    yards = undefined;
    yardSources = undefined;
    gardens = undefined;
    uploadedStreets = uploadedWalls = undefined;
    streetBeds = new StreetBeds(gl);
    water = undefined;
    waterInput = undefined;
    albedoTex = undefined;
    albedoLoading = false;
    try {
      init();
      // Every page made again from its mesh (no previous pages: the old handles are dead).
      uploadPlan();
      uploadBuildings();
      lost = false;
    } catch (error) {
      console.warn('Restauration WebGL de la ville indisponible, Canvas 2D utilisé', error);
    } finally {
      invalidate();
    }
  };
  canvas?.addEventListener('webglcontextlost', onLost as EventListener);
  canvas?.addEventListener('webglcontextrestored', onRestored as EventListener);

  /** The meshes of the pages a build packed again, triangulated in one run. `kind`: the plan or the buildings, each
   * triangulating only the polygons its last packing did not hold. */
  async function buildFills<T>(builds: PageBuild<T>[], workers: number, kind: 'plan' | 'buildings', current: () => boolean): Promise<{ triangulateMs: number; assembleMs: number; workers: number } | undefined> {
    const fresh = builds.filter(b => b.source);
    if (!fresh.length) return { triangulateMs: 0, assembleMs: 0, workers: 0 };
    let t = performance.now();
    const regions = fresh.map(b => ({ key: b.key, polygons: b.source!.polygons }));
    const run = await triangulator.run(
      regions,
      workers,
      kind,
      builds.map(b => b.key),
      current,
    );
    if (!run) return undefined;
    const { results, workers: used } = run;
    const triangulateMs = performance.now() - t;
    t = performance.now();
    fresh.forEach((b, i) => {
      b.mesh = fillMesh(b.source!, results[i]);
      b.source = undefined;
    });
    return { triangulateMs, assembleMs: performance.now() - t, workers: used };
  }

  /** Keys and style state of a draw: the plan tables depend on the level of detail, streets and buildings do not. */
  function buildStyleState(o: CityGlDrawOptions, lod: CityLod, seasonKey: string, roadKey: string) {
    const palette = o.palette ?? 'growth',
      layers = { ...DEFAULT_LAYERS, ...o.layers };
    const footprint = o.buildingStyle === 'silhouette';
    const painted = !footprint && !!o.paintedBuildings;
    const style: TownStyleState = {
      buildingStyle: o.buildingStyle,
      roof: o.roof,
      view: o.view,
      lod,
      palette,
      layers,
      buildingsVisible: o.buildingsVisible ?? true,
      diagnostic: o.diagnostic ?? 'none',
      refusedParcels: o.refusedParcels,
      painted,
      blended: o.groundBlend ?? isBlended(),
      colors: o.colors,
      live: o.live,
    };
    const live = o.live,
      key = JSON.stringify([
        o.view,
        lod,
        palette,
        layers,
        style.buildingsVisible,
        o.roof,
        live?.cave,
        o.buildingStyle,
        style.diagnostic,
        refusedKey(o.refusedParcels),
        style.blended,
        live && [live.roadLook, live.waterColor, live.lineWidth, live.farTown, live.night, live.urban, live.survey, live.activityGround],
        cityPaletteLook(palette).engravedPlan ? seasonKey : '',
      ]);
    const softStreets = live?.roadLook === 'wash' || (!!style.blended && !(o.textured && !cityPaletteLook(palette).monochrome)),
      sKey = JSON.stringify([palette, softStreets, o.colors?.road, o.colors?.roadEdge, o.colors?.track, live?.roadLook, live?.regionalInk, live?.emphasis, live?.night, roadKey]);
    // Both the vector tables and the overview raster use these roof fills. Only the vectors use ink and grain.
    const roofFillKey = JSON.stringify([o.view, palette, style.diagnostic, o.buildingStyle, o.roof, painted, o.colors?.building, seasonKey, live && [live.roadLook === 'rendered', live.night, live.cave], roofSunKey(live?.roofSun)]);
    const bKey = JSON.stringify([roofFillKey, o.colors?.buildingEdge, live?.grain]);
    return { palette, layers, footprint, painted, style, key, softStreets, sKey, bKey, roofFillKey, bedMask: streetData?.bedMask ?? 0, bedKey: streetBeds.keyFor(streetLook(o), streetData?.bedMask ?? 0), wallPaintKey: `${palette}|${Number(!!o.live?.night)}` };
  }
  const styleStates = new WeakMap<object, Map<string, ReturnType<typeof buildStyleState>>>();
  function stateOf(o: CityGlDrawOptions, lod: CityLod) {
    const key = o.layers?.lotEnclosureMeshes ? lod + ':drape' : lod;
    let states = o.lookIdentity && styleStates.get(o.lookIdentity);
    const held = states?.get(key);
    // The layer assigns a fresh identity when season or road pigments change. A replay still uses its prepared tables.
    if (held && held.bedMask === (streetData?.bedMask ?? 0)) return held;
    const season = roofSeasonKey();
    const roads = o.live?.roadLook === 'rendered' || o.live?.roadLook === 'natural' ? roadGroundKey() + '|' + mapLandSnowKey() : '';
    const state = buildStyleState(o, lod, season, roads);
    if (o.lookIdentity) {
      if (!states) styleStates.set(o.lookIdentity, (states = new Map()));
      states.set(key, state);
    }
    return state;
  }
  function* prepareStreets(s: CityScene, st: ReturnType<typeof stateOf>, o: CityGlDrawOptions) {
    if (st.layers.streets && cityPaletteLook(st.palette).street?.grain) streets?.prepareGrain();
    if (streetKey !== st.sKey || streetPaintDirty.size) {
      const changed = streetKey === st.sKey ? [...streetPaintDirty].filter(i => i < s.streets.length).sort((a, b) => a - b) : undefined;
      const sc = yield* streetColorsSteps(s, st.palette, st.softStreets, o.colors, o.live, changed);
      if (s !== scene) return;
      if (changed) {
        for (let j = 0; j < changed.length;) {
          let end = j + 1;
          while (end < changed.length && changed[end] === changed[end - 1] + 1) end++;
          streets?.patchColors(changed[j], sc.outer.subarray(j * 4, end * 4), sc.inner.subarray(j * 4, end * 4));
          j = end;
        }
      } else streets?.colors(sc.outer, sc.inner);
      streetKey = st.sKey;
      streetPaintDirty.clear();
    }
    if (wallKey !== st.wallPaintKey) {
      const wc = cityWallColors(s, st.palette, o.live?.night);
      walls?.colors(wc.outer, wc.inner);
      towerColors = wc.tower;
      wallKey = st.wallPaintKey;
    }
  }
  const outlinesNeeded = (o: CityGlDrawOptions, lod: CityLod): boolean =>
    !!o.live &&
    !!o.target &&
    !cityPaletteLook(o.palette).hairlineOutlines &&
    ((o.metresPerPixel * o.target.width) / Math.max(1e-6, o.viewport.maxX - o.viewport.minX) > 1.001 || !!o.groundBlend || lod === 'close' || o.view === 'roles' || !!o.refusedParcels?.size || (o.live.lineWidth ?? 0) > 1);
  function* prepareOutlines(o: CityGlDrawOptions, lod: CityLod): Generator<void, void> {
    if (!outlinesNeeded(o, lod)) return;
    for (const pages of [plan, o.buildingsVisible === false ? undefined : built]) for (const page of pages?.pages ?? []) yield* page.pack.prepareOutlines();
  }
  const diagnosticsFor = (o: CityGlDrawOptions, lod: CityLod, layers: CityLayers): string => (o.live ? diagnosticKey(layers, lod === 'close' || lod === 'near', !!o.centersVisible, planLineWidthPx(o.live.lineWidth ?? 0.6)) : '');
  const selectionOf = (o: CityGlDrawOptions): string => (o.selectedId === undefined && o.selectedParcel === undefined ? '' : `${o.buildingStyle ?? ''}|${o.selectedId ?? ''}|${o.selectedParcel ?? ''}`);
  function prepareSelection(o: CityGlDrawOptions): void {
    const key = selectionOf(o);
    if (key === selectionKey) return;
    selection?.dispose();
    selection = key ? selectionStrokes(o) : undefined;
    selectionKey = key;
  }
  function requestAlbedo(): void {
    if (albedoTex || albedoLoading || albedoFailed) return;
    albedoLoading = true;
    loadMaterialImages()
      .then(images => {
        if (disposed || lost || gl.isContextLost()) return;
        albedoTex = uploadMaterialArrays(gl, images, false).albedo;
        invalidate();
      })
      .catch(error => {
        albedoFailed = true;
        invalidate();
        console.warn('Town materials unavailable', error);
      })
      .finally(() => {
        albedoLoading = false;
      });
  }
  function colorYards(palette: CityPalette): void {
    yardPalette = palette;
    if (!yards || yards.palette === palette) return;
    const c = yardColors(yards.looks, palette);
    yards.runs.colors(c.line, c.line);
    yards.jambs.colors(c.jamb, c.jamb);
    yards.palette = palette;
  }
  /** What a draw state needs on the GPU besides the meshes: street strokes of the road-surface switch, colour and
   * material tables, the drawn water. Each is rebuilt only when its state key changes (plan tables are kept per key),
   * so a frame of a known state only reads them; `prepareSteps` builds the heavy tables ahead in slices. Requires a
   * scene and a plan. */
  function styleFrame(o: CityGlDrawOptions, lod: CityLod) {
    const s = scene!,
      pl = plan!;
    const state = stateOf(o, lod);
    const { palette, layers, footprint, painted, style, key, softStreets, sKey, bKey } = state;
    // Road surface layer toggled: rebuild the street strokes (round caps, one width when off).
    const surface = layers.roadSurface !== false;
    if (surface !== streetSurface) {
      streetSurface = surface;
      if (scene && origin && !lost && !gl.isContextLost()) {
        streetData = buildStreetStrokes(scene, origin, surface, planPath);
        streets?.dispose();
        streets = new StrokePack(gl, streetData);
        uploadedStreets = streetData;
        streetMatKey = '';
        streetCrossings = crossingStart(streetData);
        streetKey = '';
      }
    }
    // Colour tables: rebuilt only when the state changes (plan tables of recent states are kept).
    if (key !== styleKey) {
      // Only the pages that lack the tables of this state compute them.
      if (!pl.has(key)) runSteps(preparePlan(pl, key, style));
      draws = pl.table(key)!.draws;
      styleKey = key;
    }
    if (sKey !== streetKey || streetPaintDirty.size || wallKey !== state.wallPaintKey) runSteps(prepareStreets(s, state, o));
    if (built && style.buildingsVisible && bKey !== builtKey) {
      if (!built.has(bKey)) runSteps(prepareBuildings(built, bKey, style));
      built.table(bKey);
      builtKey = bKey;
    }
    // Lot enclosures (live look): a few texels per look, by palette.
    colorYards(palette);
    if (!deferUpload && o.textured) requestAlbedo();
    const textured = !!o.textured && !!albedoTex;
    if (textured) {
      // Plaza materials belong to the plan geometry, so the drape and camera use the same tables at any LOD.
      if (!planMaterialsReady) {
        for (const page of pl.pages) page.pack.materials('plan', page.geometry, (p, m) => planMaterialTable(p.plan, m));
        planMaterialsReady = true;
      }
      if (streets && streetUsesAlbedo(o) && (streetMatKey !== 'on' || streetMaterialDirty.size)) {
        if (streetMatKey !== 'on') streets.materials(streetMaterialTable(s));
        else for (const i of streetMaterialDirty) if (i < s.streets.length) streets.patchMaterials(i, streetMaterialTable(s, [i]));
        streetMaterialDirty.clear();
        streetMatKey = 'on';
      }
      if (built && style.buildingsVisible && builtMatKey !== bKey) {
        for (const page of built.pages) page.pack.materials(bKey, page.geometry, p => roofMaterialTable(p.buildings, style));
        builtMatKey = bKey;
      }
    }
    const rivers = o.water?.length ? o.water : undefined;
    if (rivers !== waterInput?.rivers || (rivers && waterInput?.scene !== s)) {
      const previous = water;
      // Survives camera and LOD changes. A new native plan can add an approach outside the old
      // bounds even if the water pass itself did not change.
      let local: Float32Array | undefined;
      if (rivers) {
        const box = { ...s.extent };
        for (const street of s.streets)
          for (let i = 0; i < street.joined.stroke.length; i++) {
            const { x, y } = street.joined.stroke[i],
              reach = (street.joined.widths[i] || street.width) / 2 + 8;
            box.minX = Math.min(box.minX, x - reach);
            box.maxX = Math.max(box.maxX, x + reach);
            box.minY = Math.min(box.minY, y - reach);
            box.maxY = Math.max(box.maxY, y + reach);
          }
        local = riverSegmentsInBox(rivers, box);
      }
      if (local?.length) {
        const vbo = gl.createBuffer(),
          vao = gl.createVertexArray();
        if (!vbo || !vao) {
          gl.deleteBuffer(vbo);
          gl.deleteVertexArray(vao);
          throw new Error('Could not allocate the town river mask');
        }
        gl.bindVertexArray(vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
        gl.bufferData(gl.ARRAY_BUFFER, local, gl.STATIC_DRAW);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 36, 0);
        gl.vertexAttribDivisor(0, 1);
        gl.enableVertexAttribArray(1);
        gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 36, 16);
        gl.vertexAttribDivisor(1, 1);
        gl.bindVertexArray(null);
        water = { source: local, vbo, vao, count: Math.floor(local.length / 9) };
      } else water = undefined;
      waterInput = rivers ? { scene: s, rivers } : undefined;
      if (previous) {
        gl.deleteBuffer(previous.vbo);
        gl.deleteVertexArray(previous.vao);
      }
    }
    wallGl.prepare(lod, o.dugMoats, layers.enclosures);
    const g = gardensOf(o, state, lod, true);
    return { palette, layers, footprint, painted, softStreets, textured, d: draws!, gardens: g === 'missing' ? undefined : g };
  }
  /** The garden strokes a frame draws (undefined: none shown); `make`: pack and colour them when missing. */
  function gardensOf(o: CityGlDrawOptions, st: ReturnType<typeof stateOf>, lod: CityLod, make: boolean): StrokePack | 'missing' | undefined {
    if (gardens && gardens.scene !== scene) {
      gardens.pack?.dispose();
      gardens = undefined;
    }
    if (!o.readableGardens || !scene || !gardenBedsShown({ view: o.view, lod, layers: st.layers })) return undefined;
    const c = gardenColors(st.style);
    if (gardens?.key === c.key) return gardens.pack;
    if (!make) return 'missing';
    if (!gardens) {
      const data = buildGardenStrokes(scene, origin);
      gardens = { scene, pack: data.count ? new StrokePack(gl, data) : undefined, key: '' };
    }
    gardens.pack?.colors(c.table, c.table);
    gardens.key = c.key;
    return gardens.pack;
  }
  const renderer: CityGlSharedRenderer = {
    gl,
    get ready() {
      return programsReady && !disposed && !lost && !gl.isContextLost() && !!scene && !!plan;
    },
    get programsLinked() {
      return programsReady;
    },
    programsStep() {
      if (programsReady || disposed || gl.isContextLost()) return false;
      if (parallelLink) {
        // All compiles and links issued at once; finished as the driver completes them, polled on later calls.
        if (!linking.length) for (const [vs, fs, set] of programDefs) linking.push({ pending: startProgram(gl, vs, fs), set, done: false });
        for (const l of linking)
          if (!l.done && programLinked(gl, l.pending, true)) {
            // Done first: a failed link releases its program and shaders itself (finishProgram).
            l.done = true;
            l.set(finishProgram(gl, l.pending));
          }
        if (linking.some(l => !l.done)) return true;
      } else if (linking.length < programDefs.length) {
        // No parallel compile: one program per call.
        const [vs, fs, set] = programDefs[linking.length],
          pending = startProgram(gl, vs, fs);
        linking.push({ pending, set, done: true });
        set(finishProgram(gl, pending));
        return true;
      }
      // The detailed walls' program (cityWalls.ts links it at once): alone in its call.
      if (!wallsMade) {
        wallGl = createCityGlWalls(gl);
        wallsMade = true;
        return true;
      } // walls hook
      programsReady = true;
      invalidate();
      return false;
    },
    check(o) {
      if (!renderer.ready) return 'scene not uploaded';
      if (o.textured && !albedoTex && !albedoFailed) return 'textured materials';
      const lod = o.lod ?? selectCityLod(o.metresPerPixel, lastLod),
        st = stateOf(o, lod),
        buildings = st.style.buildingsVisible ? built : undefined;
      if (o.textured && albedoTex && (!planMaterialsReady || (buildings && builtMatKey !== st.bKey) || (streets && streetUsesAlbedo(o) && (streetMatKey !== 'on' || streetMaterialDirty.size)))) return 'material tables';
      if ((st.layers.roadSurface !== false) !== streetSurface) return 'street surface';
      if (st.key !== styleKey && !plan!.has(st.key)) return 'plan tables';
      if (outlinesNeeded(o, lod) && [plan, buildings].some(pages => pages?.pages.some(p => p.pack.mesh.lines.length && !p.pack.outlines))) return 'outline strokes';
      if (!diagnosticsOf(o).ready(scene!, diagnosticsFor(o, lod, st.layers))) return 'diagnostic geometry';
      if (!o.drapeTile && selectionOf(o) !== selectionKey) return 'selection outline';
      if (!streetBeds.ready(st.bedKey)) return 'road bed pigments';
      if (st.sKey !== streetKey || streetPaintDirty.size || wallKey !== st.wallPaintKey) return 'street tables';
      if (!wallGl.ready(lod, o.dugMoats, st.layers.enclosures)) return 'moat detail';
      if (buildings && st.bKey !== builtKey && !buildings.has(st.bKey)) return 'building tables';
      const rivers = o.water?.length ? o.water : undefined;
      if (rivers !== waterInput?.rivers || (rivers && waterInput?.scene !== scene)) return 'water';
      if (yards && yards.palette !== st.palette) return 'enclosure colours';
      if (gardensOf(o, st, lod, false) === 'missing') return 'garden beds';
      return '';
    },
    roofPaintKey(o) {
      return stateOf(o, o.lod ?? selectCityLod(o.metresPerPixel, lastLod)).roofFillKey;
    },
    get hasWaterways() {
      return !!draws?.waterways;
    },
    get buildingsReady() {
      return !!built;
    },
    get pendingUpload() {
      return !!commitPlan || !!commitBuildings;
    },
    upload() {
      if (!programsReady || disposed || lost || gl.isContextLost()) return false;
      const p = commitPlan,
        b = commitBuildings;
      commitPlan = commitBuildings = undefined;
      const planMs = p?.() ?? 0,
        buildingsMs = b?.() ?? 0;
      if (p || b) countWork('town.upload');
      gl.bindVertexArray(null); // StrokePack leaves its VAO bound: nothing of ours stays bound in the shared context
      if (p && buildStats) buildStats.uploadMs = planMs + buildingsMs;
      else if (b && buildingStats) buildingStats.uploadMs = buildingsMs;
      return !!p || !!b;
    },
    prepare(o) {
      if (!renderer.ready) return;
      runSteps(prepareOutlines(o, o.lod ?? selectCityLod(o.metresPerPixel, lastLod)));
      if (o.textured) requestAlbedo();
      runSteps(streetBeds.prepare(streetLook(o), streetData?.bedMask ?? 0));
      const lod = o.lod ?? selectCityLod(o.metresPerPixel, lastLod);
      const style = styleFrame(o, lod);
      runSteps(diagnosticsOf(o).prepare(scene!, origin, diagnosticsFor(o, lod, style.layers)));
      if (!o.drapeTile) prepareSelection(o);
      gl.bindVertexArray(null);
    },
    *prepareSteps(o) {
      if (!renderer.ready || commitPlan || commitBuildings) return;
      if (o.textured && !albedoTex && !albedoFailed) {
        requestAlbedo();
        return;
      }
      const lod = o.lod ?? selectCityLod(o.metresPerPixel, lastLod),
        st = stateOf(o, lod),
        pl = plan!,
        s = scene!;
      // The heavy tables (a pass over every block and parcel, every building and pan, every street) in slices, kept
      // per key; then the rest of the state at once, which finds them kept.
      if (!pl.has(st.key)) {
        yield* preparePlan(pl, st.key, st.style);
        if (plan !== pl) return;
        if (styleKey) pl.table(styleKey);
      }
      yield* prepareOutlines(o, lod);
      const bb = st.style.buildingsVisible ? built : undefined;
      if (bb && !bb.has(st.bKey)) {
        yield* prepareBuildings(bb, st.bKey, st.style);
        if (built !== bb) return;
        if (builtKey) bb.table(builtKey);
      }
      // These resources each hold one state. Keep the drawn ones alive until the candidate can use all of its own.
      let nextDiagnostics: TownDiagnostics | undefined, nextBeds: StreetBeds | undefined;
      try {
        const key = diagnosticsFor(o, lod, st.layers);
        if (!diagnosticsOf(o).ready(s, key)) {
          nextDiagnostics = new TownDiagnostics(gl);
          yield* nextDiagnostics.prepare(s, origin, key);
        }
        if (!streetBeds.ready(st.bedKey)) {
          nextBeds = new StreetBeds(gl);
          yield* nextBeds.prepare(streetLook(o), st.bedMask);
          if (!nextBeds.ready(st.bedKey)) return;
        }
        if (scene !== s) return;
        yield* prepareStreets(s, st, o);
        if (scene !== s) return;
        if (nextDiagnostics) {
          diagnosticsOf(o).dispose();
          if (o.drapeTile) drapeDiagnostics = nextDiagnostics;
          else diagnostics = nextDiagnostics;
          nextDiagnostics = undefined;
        }
        if (nextBeds?.ready(st.bedKey)) {
          streetBeds.dispose();
          streetBeds = nextBeds;
          nextBeds = undefined;
        }
        if (!o.drapeTile) prepareSelection(o);
        styleFrame(o, lod);
        gl.bindVertexArray(null);
      } finally {
        nextDiagnostics?.dispose();
        nextBeds?.dispose();
      }
    },
    setYards(lists) {
      if (!scene || lost || gl.isContextLost()) return false;
      if (!yardOrigin || yardOrigin.x !== origin.x || yardOrigin.y !== origin.y) {
        yardBuilder = new YardStrokeBuilder(origin);
        yardOrigin = origin;
        yardSources = undefined;
      }
      if (yardSources && sameYards(yardSources, lists)) {
        yardSources = lists;
        return false;
      }
      yardSources = lists;
      const lookCount = yardBuilder!.looks.length,
        y = yardBuilder!.build(lists);
      if (y && yards) {
        yards.runs.replaceParts(y.runs);
        yards.jambs.replaceParts(y.jambs);
        yards.looks = y.looks;
        if (y.looks.length !== lookCount) yards.palette = '';
      } else if (y) {
        yards = { runs: new StrokePack(gl, y.runs), jambs: new StrokePack(gl, y.jambs), looks: y.looks, palette: '' };
      } else if (yards) {
        yards.runs.dispose();
        yards.jambs.dispose();
        yards = undefined;
      } else return false;
      if (yardPalette) colorYards(yardPalette);
      gl.bindVertexArray(null);
      return true;
    },
    get packing() {
      return packJobs.length > 0;
    },
    step(budgetMs) {
      const t = performance.now();
      while (packJobs.length) {
        const job = packJobs[0];
        try {
          for (;;) {
            if (job.steps.next().done) {
              packJobs.shift();
              job.done(true);
              break;
            }
            if (performance.now() - t >= budgetMs) return true;
          }
        } catch (error) {
          packJobs.shift();
          job.fail(error);
        }
      }
      return false;
    },
    async setScene(next, nextBuildings, options = {}) {
      countWork('town.packScene');
      const gen = ++generation,
        start = performance.now(),
        workers = options.workers ?? defaultWorkers();
      const t = performance.now();
      let o = cityOrigin(next);
      const out: { plan?: PageBuild<CityGlPlanPage>[]; streets?: CityGlStrokes; walls?: CityGlStrokes; towers?: ArrayBuffer[]; built?: PageBuild<CityGlBuildingPage>[]; marks?: BuildingMarkStrokes } = {};
      let streetUpdate: { base: CityGlStrokes; indices: readonly number[] } | undefined;
      let packedSurface = streetSurface;
      const pack = function* (): Generator<void, void> {
        // The pages whose elements are those of a drawn page keep its GPU data; the others are packed again.
        const edit = options.edit;
        const dirty = edit && edit.previous === sceneRevision && plan && !lost && !gl.isContextLost() ? cellsInRects(edit.rects) : undefined;
        const planDirty = dirty && scene ? planEditCells(scene, next, dirty) : undefined;
        const localBuildings = dirty && (dirty.size || buildings === nextBuildings) && buildingRevision === sceneRevision && built && nextBuildings && sameBuildingTier(buildings, nextBuildings);
        if (planDirty && dirty) for (const key of planDirty) dirty.add(key);
        if (next === scene && planMesh) out.plan = planMesh;
        else {
          out.plan = yield* cellBuilds(
            plan,
            planDirty,
            (pages, cells) => splitPlanSteps(next, CITY_EDIT_CELL, pages, cells),
            samePlanPage,
            () => planDrawOrder(next),
          );
          if (!out.plan.length) {
            const part = { key: -1, order: [], plan: next, blocks: [], parcels: [], footprint: [], quays: [], waterways: [], yards: [], activityGround: [] };
            out.plan = [{ key: -1, order: [], part, mesh: plan?.pages.find(p => p.key === -1)?.geometry.cells.get(-1)?.mesh }];
          }
        }
        if (nextBuildings)
          out.built = yield* cellBuilds(
            built,
            localBuildings ? dirty : undefined,
            (pages, cells) => splitBuildingsSteps(nextBuildings, CITY_EDIT_CELL, pages, cells),
            sameBuildingPage,
            () => buildingDrawOrder(nextBuildings),
          );
        if (plan || built) o = origin;
        for (const b of out.plan) if (!b.mesh) b.source = yield* packPlanSteps(b.part.plan, o);
        yield;
        const keepOrigin = o.x === origin.x && o.y === origin.y;
        const changed = keepOrigin && scene ? changedStreets(scene, next) : undefined;
        packedSurface = streetSurface;
        if (changed && streetData && scene) {
          streetUpdate = { base: streetData, indices: changed };
          out.streets = changed.length || scene.streets.length !== next.streets.length ? buildStreetStrokes(next, o, packedSurface, planPath, streetData, new Set(changed)) : streetData;
        } else out.streets = buildStreetStrokes(next, o, packedSurface, planPath);
        yield;
        if (keepOrigin && scene && sameWalls(scene, next)) {
          out.walls = wallData;
          out.towers = towerData;
        } else {
          out.walls = cityWallStrokes(next, o, keepOrigin && scene && wallData ? { scene, strokes: wallData } : undefined);
          const details = cityWallDetails(next),
            oldDetails = scene && cityWallDetails(scene);
          out.towers = next.walls.map((w, i) => (keepOrigin && scene?.walls[i] === w && !!details[i] === !!oldDetails?.[i] && towerData?.[i] ? towerData[i] : details[i] ? new ArrayBuffer(0) : (buildTowers({ ...next, walls: [w] }, o).buffer as ArrayBuffer)));
        }
        yield; // walls hook
        if (out.built) {
          countWork('town.planHouseMesh');
          out.marks = yield* buildingMarkSteps(nextBuildings, o);
          for (const b of out.built) if (!b.mesh) b.source = yield* packBuildingsSteps(b.part.buildings, o);
        }
      };
      // Shared context: packed in slices by `step()`; a newer scene drops every packing in progress.
      if (deferUpload) {
        abortPacking(true);
        commitPlan = commitBuildings = undefined;
        if (!(await packed('scene', pack()))) return abortedStats(start);
      } else runSteps(pack());
      const packMs = performance.now() - t;
      if (gen !== generation) return abortedStats(start);
      const sd = out.streets!,
        wd = out.walls!,
        td = out.towers!,
        pb = out.plan!,
        bb = out.built;
      const current = (): boolean => gen === generation;
      const [p, b] = await Promise.all([buildFills(pb, workers, 'plan', current), bb && buildFills(bb, workers, 'buildings', current)]);
      if (!p || !current()) return abortedStats(start);
      const commit = (): number => {
        sceneRevision = options.revision;
        scene = next;
        origin = o;
        planMesh = pb;
        streetData = packedSurface === streetSurface ? sd : buildStreetStrokes(next, o, streetSurface, planPath);
        wallData = wd;
        towerData = td;
        return lost || gl.isContextLost() ? 0 : uploadPlan(streetUpdate);
      };
      const commitBuilt = (): number => {
        buildings = nextBuildings;
        markStrokes = out.marks;
        builtMesh = bb;
        snowAltitude = firstBuilding(buildings)?.snowAltitude;
        buildingRevision = options.revision;
        return lost || gl.isContextLost() ? 0 : uploadBuildings();
      };
      buildingGeneration++;
      let uploadMs = 0;
      if (deferUpload) {
        commitPlan = commit;
        commitBuildings = commitBuilt;
      } else uploadMs = commit() + commitBuilt();
      buildStats = { packMs, triangulateMs: p.triangulateMs + (b?.triangulateMs ?? 0), assembleMs: p.assembleMs + (b?.assembleMs ?? 0), uploadMs, workers: p.workers, totalMs: performance.now() - start };
      invalidate();
      return buildStats;
    },
    async setBuildings(next, options = {}) {
      countWork('town.packBuildings');
      const gen = ++buildingGeneration,
        start = performance.now(),
        workers = options.workers ?? defaultWorkers(),
        o = origin;
      const t = performance.now();
      const out: { built?: PageBuild<CityGlBuildingPage>[]; marks?: BuildingMarkStrokes } = {};
      const pack = function* (): Generator<void, void> {
        if (!next) return;
        // Only the pages of the set that differ from the drawn ones (a tier swap of one large town, an edit).
        const edit = options.edit,
          dirty = built && edit && buildingRevision === edit.previous && sameBuildingTier(buildings, next) && !lost && !gl.isContextLost() ? cellsInRects(edit.rects) : undefined;
        out.built = yield* cellBuilds(
          built,
          dirty,
          (pages, cells) => splitBuildingsSteps(next, CITY_EDIT_CELL, pages, cells),
          sameBuildingPage,
          () => buildingDrawOrder(next),
        );
        for (const b of out.built) if (!b.mesh) b.source = yield* packBuildingsSteps(b.part.buildings, o);
        out.marks = yield* buildingMarkSteps(next, origin);
      };
      if (deferUpload) {
        abortPacking(false);
        commitBuildings = undefined;
        if (!(await packed('buildings', pack()))) return abortedStats(start);
      } else runSteps(pack());
      const packMs = performance.now() - t;
      if (gen !== buildingGeneration) return abortedStats(start);
      const source = out.built,
        current = (): boolean => gen === buildingGeneration,
        b = source && (await buildFills(source, workers, 'buildings', current));
      if ((source && !b) || !current()) return abortedStats(start);
      const commit = (): number => {
        buildingRevision = options.revision;
        buildings = next;
        markStrokes = out.marks;
        snowAltitude = firstBuilding(buildings)?.snowAltitude;
        builtMesh = source;
        return lost || gl.isContextLost() ? 0 : uploadBuildings();
      };
      let uploadMs = 0;
      if (deferUpload) commitBuildings = commit;
      else uploadMs = commit();
      buildingStats = { packMs, triangulateMs: b?.triangulateMs ?? 0, assembleMs: b?.assembleMs ?? 0, uploadMs, workers: b?.workers ?? 0, totalMs: performance.now() - start };
      invalidate();
      return buildingStats;
    },
    draw(o) {
      const start = performance.now(),
        lod = o.lod ?? selectCityLod(o.metresPerPixel, lastLod);
      if (!o.overviewTile && !o.drapeTile) lastLod = lod;
      const frame: CityGlFrame = { lod, drawCalls: 0, instances: 0, triangles: 0, cpuMs: 0 };
      if (renderer.ready && scene && plan) {
        const style = styleFrame(o, lod);
        if (!deferUpload && !o.drapeTile) prepareSelection(o);
        const diagnostic = diagnosticsFor(o, lod, style.layers) ? diagnosticsOf(o) : undefined;
        drawTownFrame(
          {
            gl,
            fillP,
            strokeP,
            discP,
            pavedP,
            tfillP,
            texturedP,
            waterP,
            plan,
            built,
            streets,
            walls,
            selection: o.drapeTile ? undefined : selection,
            yards,
            towers,
            water,
            wallGl,
            origin,
            extent: scene.extent,
            snowAltitude,
            streetCrossings,
            streetSurface,
            albedoTex,
            roadBeds: streetBeds.get(stateOf(o, lod).bedKey),
            buildingMarks,
            diagnostic,
            towerColors,
          },
          o,
          lod,
          style,
          frame,
        );
      }
      frame.cpuMs = performance.now() - start;
      if (!o.waterwaysOnly && !o.overviewTile && !o.drapeTile) lastFrame = frame;
      return frame;
    },
    pick(point, o) {
      if (!scene) return {};
      const lod = o?.lod ?? (o?.metresPerPixel ? selectCityLod(o.metresPerPixel, lastLod) : (lastLod ?? 'near'));
      const showBuildings = (o?.buildingsVisible ?? true) && (lod === 'near' || lod === 'close') && (!o?.view || o.view === 'buildings' || o.view === 'roles');
      return cityGlPick(scene, showBuildings ? buildings : undefined, point);
    },
    stats() {
      const fs = (pages?: FillPages<unknown>) => {
        if (!pages) return undefined;
        const out = { vertices: 0, triangles: 0, edges: 0, features: 0 };
        for (const { geometry } of pages.pages) {
          const c = geometry.counts;
          out.vertices += c.vertices;
          out.triangles += c.triangles;
          out.features += c.features;
          out.edges += c.edges;
        }
        return out;
      };
      return {
        plan: fs(plan),
        buildings: fs(built),
        pages: (plan?.pages.length ?? 0) + (built?.pages.length ?? 0),
        streets: streetData?.count ?? 0,
        walls: wallData?.count ?? 0,
        towers: towers?.count ?? 0,
        gpuBytes:
          streetBeds.bytes +
          diagnostics.bytes +
          drapeDiagnostics.bytes +
          (buildingMarks?.pack.bytes ?? 0) +
          (plan?.bytes ?? 0) +
          (built?.bytes ?? 0) +
          (streets?.bytes ?? 0) +
          (streets?.grainBytes ?? 0) +
          (walls?.bytes ?? 0) +
          (towers?.bytes ?? 0) +
          (wallGl?.bytes ?? 0) +
          (water?.source.byteLength ?? 0),
        build: buildStats,
        buildingsBuild: buildingStats,
        frame: lastFrame,
        renderer: gpuContext(gl).renderer(),
      };
    },
    dispose() {
      disposed = true;
      generation++;
      buildingGeneration++;
      triangulator.dispose();
      plan?.dispose();
      built?.dispose();
      streets?.dispose();
      walls?.dispose();
      selection?.dispose();
      if (towers) {
        gl.deleteBuffer(towers.vbo);
        gl.deleteVertexArray(towers.vao);
      }
      for (const p of madePrograms()) gl.deleteProgram(p.program);
      for (const l of linking) if (!l.done) deletePending(gl, l.pending);
      if (water) {
        gl.deleteBuffer(water.vbo);
        gl.deleteVertexArray(water.vao);
        water = undefined;
      }
      if (albedoTex) gl.deleteTexture(albedoTex);
      if (wallsMade) wallGl.dispose(); // walls hook
      canvas?.removeEventListener('webglcontextlost', onLost as EventListener);
      canvas?.removeEventListener('webglcontextrestored', onRestored as EventListener);
      commitPlan = commitBuildings = undefined;
      abortPacking(true);
      streetBeds.dispose();
      diagnostics.dispose();
      drapeDiagnostics.dispose();
      buildingMarks?.pack.dispose();
      buildingMarks = markStrokes = undefined;
      if (yards) {
        yards.runs.dispose();
        yards.jambs.dispose();
        yards = undefined;
      }
      gardens?.pack?.dispose();
      gardens = undefined;
      plan = built = streets = walls = selection = undefined;
      towers = undefined;
      scene = undefined;
      buildings = undefined;
      planMesh = builtMesh = undefined;
    },
  };

  function selectionStrokes(o: CityGlDrawOptions): StrokePack | undefined {
    if (!scene) return undefined;
    const b = o.selectedId === undefined ? undefined : buildingById(buildings, o.selectedId);
    const parcel = o.selectedParcel ?? (o.selectedId === undefined ? undefined : scene.parcelById.get(o.selectedId));
    const shapes = b !== undefined ? (o.buildingStyle === 'silhouette' ? (b.footprint ?? b.building.footprint) : b.surface) : parcel !== undefined && scene.parcels[parcel] ? [scene.parcels[parcel].shape] : [];
    const rings = shapes.flatMap(s => [s.outer, ...(s.holes ?? [])]).filter(r => r.length >= 2);
    if (!rings.length) return undefined;
    const n = rings.reduce((s, r) => s + r.length, 0),
      buffer = new ArrayBuffer(n * STROKE_STRIDE * 4),
      f = new Float32Array(buffer),
      u32 = new Uint32Array(buffer);
    let k = 0;
    for (const r of rings)
      for (let i = 0; i < r.length; i++) {
        const a = r[i],
          c = r[(i + 1) % r.length],
          j = k++ * STROKE_STRIDE;
        f[j] = a.x - origin.x;
        f[j + 1] = a.y - origin.y;
        f[j + 2] = c.x - origin.x;
        f[j + 3] = c.y - origin.y;
        f[j + 4] = 0;
        f[j + 5] = SELECTION.widthPx!;
        f[j + 6] = 0;
        u32[j + 7] = 0;
        u32[j + 8] = 0;
      }
    return new StrokePack(gl, { data: buffer, count: k, firstWithRank: [] }, true);
  }
  return renderer;
}
/** A page of a build: kept from the drawn fills, or packed again (`source`, then `mesh` once triangulated). */
interface PageBuild<T> {
  key: number;
  part: T;
  order: readonly number[];
  source?: CityGlFillSource;
  mesh?: CityGlFillMesh;
}
function* cellBuilds<T extends { key: number; order: number[] }>(
  previous: FillPages<T> | undefined,
  dirty: Set<number> | undefined,
  split: (pages?: ReadonlySet<number>, only?: ReadonlySet<number>) => Generator<void, Map<number, T>>,
  same: (a: T, b: T) => boolean,
  drawOrder: () => Map<number, number>,
): Generator<void, PageBuild<T>[]> {
  const parts = yield* split(undefined, dirty);
  let order: Map<number, number> | undefined;
  if (dirty && previous) {
    // Changed ordinals can interleave a roof or shadow with a clean neighbour. Refresh the source order
    // in those draw pages only. Their clean geometry and colour tables stay on the GPU.
    const shifted = new Set<number>();
    for (const k of dirty) {
      const page = drawPageKey(k),
        old = previous.byKey.get(page)?.geometry.cells.get(k),
        next = parts.get(k);
      if (old?.order.length !== next?.order.length || (old && next && !old.order.every((v, i) => v === next.order[i]))) shifted.add(page);
    }
    if (shifted.size) {
      for (const [k, p] of yield* split(shifted)) parts.set(k, p);
      if (previous.pages.length > 1 || [...shifted].some(k => !previous.byKey.has(k))) order = drawOrder();
    }
  }
  const builds = matchPages(parts, previous, same, dirty);
  if (previous && !dirty) {
    order = new Map();
    for (const k of parts.keys()) {
      const page = drawPageKey(k);
      if (!order.has(page)) order.set(page, order.size);
    }
  }
  if (order) {
    const rank = order;
    builds.sort((a, b) => rank.get(drawPageKey(a.key))! - rank.get(drawPageKey(b.key))!);
  }
  return builds;
}
function matchPages<T extends { key: number; order: number[] }>(cells: ReadonlyMap<number, T>, previous: FillPages<T> | undefined, same: (a: T, b: T) => boolean, dirty?: ReadonlySet<number>): PageBuild<T>[] {
  const result: PageBuild<T>[] = [],
    visited = new Set<number>();
  for (const page of previous?.pages ?? [])
    for (const old of page.geometry.cells.values()) {
      const part = cells.get(old.key);
      if (part) {
        visited.add(old.key);
        const equalOrder = old.order.length === part.order.length && old.order.every((n, i) => part.order[i] === n);
        if ((dirty && !dirty.has(old.key)) || same(old.part, part)) {
          result.push({ ...old, order: equalOrder ? old.order : part.order });
          continue;
        }
        result.push({ key: part.key, part, order: equalOrder ? old.order : part.order });
      } else if (dirty && old.key !== -1 && !dirty.has(old.key)) result.push(old);
    }
  for (const [key, part] of cells) if (!visited.has(key)) result.push({ key, part, order: part.order });
  return result;
}
const refusedIds = new WeakMap<ReadonlySet<string>, number>();
let refusedNext = 1;
function refusedKey(set?: ReadonlySet<string>): string {
  if (!set?.size) return '';
  let id = refusedIds.get(set);
  if (!id) {
    id = refusedNext++;
    refusedIds.set(set, id);
  }
  return `${id}:${set.size}`;
}
