/**
 * The cartography of the map: the overlay renderer (render/canvas.ts: roads, land use, vegetation symbols, names,
 * legend and cartouche) with its canvas, the semantic land-use state it paints through a hook, and the whole-map
 * overlay rasters of an export with explicit layers.
 *
 * Holds the cartography, overlays and semantic passes of `set()`. A renderer whose configuration is unchanged is
 * updated in place (dirty regions). Looks share its canvas, path caches and GPU layer.
 */
import { ambienceLook } from '../../render/style/ambience';
import { GROUND_STYLES } from '../../render/style';
import { rasterizeSvg as imageOf } from '../../render/svgRaster';
import { getLanguage } from '../i18n';
import { getDistanceUnit } from '../units';
import { cityOverlayLandKinds, cityOverlayLandKey, cityCountrysideCanvasOptions, cityOverlayPlanMarks } from '../../render/cityEnvironment';
import type { World, LandKind } from '../../gen/types';
import { createCanvasRenderer, type CanvasRenderer } from '../../render/canvas';
import { mapSeasonKey, seasonalPalette } from '../../render/seasonPalette';
import { regionalGroundRoads } from '../../render/groundRoads';
import { mapRoadTones, roadGroundKey, type RoadStyle } from '../../render/roadStyle';
import { displayWorld } from '../../render/displayWorld';
import { withRuralDetails, type RuralRenderOptions } from '../../render/ruralDetails';
import { buildingOccupationShapes } from '../../ui/forestOccupation';
import { nativeCitiesOf } from '../nativeProducts';
import { activityScene } from '../activitySites';
import { climatePalette } from '../../render/biomes';
import type { Palette } from '../../render/styles';
import { displayBiomeName, displayTerrainSettings } from '../displayBiome';
import { renderSvg } from '../../render/svg';
import type { TerrainData } from '../../../../rust/bridge/terrain';
import { settlementRaster, type SettlementRaster } from '../../../../rust/bridge/settlements';
import { landBackdrop, v1LandCanvas } from '../../render/v1Landscape';
import type { LandBackdrop } from '../../render/cartography/contract';
import { punchWoods } from '../../render/treeSymbols';
import { riverSegments } from '../../ui/vectorWaterRender';
import { hydrologySegments, hydrologyWaterColour } from '../../../../rust/bridge/hydrologyRender';
import { LAND_ORDER, buildScene, type SceneMask, type Scene } from '../../render/scene';
import { drawRuralSemantic, ruralSemanticLegend, urbanSemanticLegend } from '../../render/semanticLayer';
import { contourDrawOf } from '../../render/composition';
import { hasRetainedInk } from '../../render/cartography/mapRecording';
import type { SemanticLegendEntry } from '../../render/legend';
import { sceneDirty, worldDirty, changedShapes, shapeKey, mergeRects } from '../../render/sceneDiff';
import type { LineLayer } from '../../render/scene';
import type { Rect } from '../../render/tileindex';
import { seedSubset } from '../../../../rust/bridge/generationSeed';
import { isUnderdarkBiome } from '../../gen/biomes';
import { cityRegionalNetwork } from '../../render/cityBridges';
import type { View } from '../../render/view';
import type { ViewRasterRegion } from '../../render/viewRaster';
import type { Cartography, DisplayParts, Ground, SemanticState, WorldBox } from './contract';
import type { MapState } from './mapState';
import { paintedBrushes } from './paintedBrushes';
import { localEditRegions } from '../localEditRegion';
import { growRect } from '../../render/cartography/geometry';

/** Pixel width of the whole-map renderSvg overlay of exports. */
const EXPORT_OVERLAY_PX = 4096;
/** The overlay decorations (tree marks, brushes) follow the map, not a town's own variations: rerolling a town must not reshuffle every wood. */
const displaySeed = (seed: string): string => seedSubset(seed, key => !key.startsWith('city/'));
/** Building footprints and activity yards: the woods clear around them (the cartography buildingClearings hook). */
const clearingBuildings = (world: World) => [...nativeCitiesOf(world).flatMap(city => city.scene?.buildings ?? []), ...(activityScene(world)?.buildings ?? [])];
/** Reach of the overlay products derived from a changed shape (forest wash fringe 140 m, lone trees 120 m, clearings, sprites). */
const DERIVED_REACH = 220;
/** The palette of the overlay (no frame of its own, no drawing grid without decor), one object per resolved palette. */
const overlayPalettes = [new WeakMap<Palette, Palette>(), new WeakMap<Palette, Palette>()];
function overlayPalette(source: Palette, decor: boolean): Palette {
  const known = overlayPalettes[decor ? 1 : 0];
  let found = known.get(source);
  if (!found) known.set(source, (found = { ...source, frameKind: 'none', ...(decor ? {} : { grid: null }) }));
  return found;
}
/** Ordered paths of the ground road pass, as it queries them in each changed part of the map. */
function groundRoadPaths(layers: readonly LineLayer[], box?: Rect): string[] {
  return layers.flatMap(layer => {
    const paths = box ? layer.index.query(box).map(i => layer.lines[i]) : layer.lines;
    return paths.length ? [`${layer.name}:${layer.kind}:${layer.role}:${layer.width}:${layer.pavement}`, ...paths.map(path => shapeKey(path))] : [];
  });
}
const samePaths = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((path, i) => path === b[i]);

export class CartographyProducts implements Cartography {
  renderer?: CanvasRenderer;
  readonly overlay = document.createElement('canvas');
  private roadsOnGround = false;
  private roadSource?: { scene: Scene; world: World; key: string; gpu: Ground['gpu']; roads: LineLayer[] };
  private syncGroundRoads(scene: Scene): void {
    const r = this.map.resolved!,
      layers = this.map.exportLayers,
      ground = this.parts.ground,
      source = this.map.native;
    this.roadsOnGround = !!(
      ground.gpuActive &&
      ground.gpu?.setGroundRoads &&
      source &&
      !(source.field?.cave ?? source.caveMask)?.length &&
      !Object.keys(layers).length &&
      r.target !== 'export' &&
      r.ground.traits.family === 'material' &&
      r.composition.networks.roads.look === 'rendered'
    );
    const key = JSON.stringify([this.roadsOnGround, r.keys.roads, r.quality, roadGroundKey(), mapSeasonKey(), r.cartography.landuse]),
      held = this.roadSource,
      sameLook = held?.key === key && held.gpu === ground.gpu;
    if (sameLook && held.scene === scene) return;
    const world = this.map.world!,
      roads = this.roadsOnGround ? scene.lines.filter(l => (l.role === 'road' ? r.composition.networks.roads.visible : r.cartography.landuse && (l.role === 'drive' || l.name === 'field-ways'))) : [];
    this.roadSource = { scene, world, key, gpu: ground.gpu, roads };
    if (!roads.length && (!held?.roads.length || held.gpu !== ground.gpu)) return;
    const local = sameLook ? localEditRegions(held.world, world) : undefined;
    let changed: Rect[] | undefined;
    if (local) {
      const reach = Math.max(...[...roads, ...held!.roads].map(l => l.width), (8 * world.mapSize) / 1024);
      changed = local.map(r => growRect({ minX: r.x0, minY: r.y0, maxX: r.x1, maxY: r.y1 }, reach)).filter(box => !samePaths(groundRoadPaths(held!.roads, box), groundRoadPaths(roads, box)));
      if (!changed.length) return;
    } else if (sameLook && samePaths(groundRoadPaths(held.roads), groundRoadPaths(roads))) return;
    ground.gpu?.setGroundRoads(roads.length ? regionalGroundRoads(roads, this.roadStyle) : undefined, changed);
    ground.dropBackground(changed);
  }
  private roadStyle = (): RoadStyle => {
    const r = this.map.resolved!;
    return { look: r.composition.networks.roads.look, emphasis: r.composition.networks.roads.emphasis, night: ambienceLook(r.composition.ambience).moonlight, colors: r.palette.colors, simple: r.quality === 'light' };
  };
  private drawingKey = '';
  private landRaster?: { terrain: TerrainData; raster: SettlementRaster };
  private dryLand?: { raster: SettlementRaster; key: string; canvas: HTMLCanvasElement };
  /** For the renderer's semantic hook (render/cartography/contract.ts `arrivals`, `provisional`): the water rasters
   * (view, whole map) last seen and how many have arrived, the draws made without a product still being made. */
  private semanticWaterView?: object;
  private semanticWaterBase?: object;
  private semanticWaterViews = 0;
  private provisionalDraws = 0;

  constructor(
    private readonly map: MapState,
    private readonly parts: Pick<DisplayParts, 'ground' | 'water' | 'contours' | 'town'>,
  ) {}

  private exactGroundWoods?: boolean;
  private groundWoods = (): boolean => this.exactGroundWoods ?? this.parts.ground.ownsPaperWoods();

  paintOverlay(view: View, pixelW: number, pixelH: number, stepwise: boolean, groundWoods?: boolean): HTMLCanvasElement | undefined {
    if (!this.renderer) return undefined;
    if (this.overlay.width !== pixelW) this.overlay.width = pixelW;
    if (this.overlay.height !== pixelH) this.overlay.height = pixelH;
    this.exactGroundWoods = groundWoods;
    try {
      this.renderer.draw(view, { stepwise });
      return this.overlay;
    } finally {
      this.exactGroundWoods = undefined;
    }
  }

  /** Whole-map SVG rasters. Rural semantics are drawn between physical land use and the rest of the overlay. */
  exportRaster?: Cartography['exportRaster'];
  private dryBackdrop(): typeof this.dryLand {
    const t = this.map.native,
      r = this.map.resolved!;
    if (!t || this.parts.ground.ownsMaterialGround || !GROUND_STYLES[r.composition.variant].shadedLandBackdrop || !r.ground.layers.relief) return undefined;
    if (this.landRaster?.terrain !== t) this.landRaster = { terrain: t, raster: settlementRaster(t) };
    // Every course cuts the backdrop, dry beds included: their symbols are drawn in the vector water below.
    const raster = this.landRaster.raster,
      biome = displayBiomeName(this.map.settings, this.map.world),
      water = { ...this.parts.water.waterDisplay(), season: undefined },
      key = JSON.stringify([biome, r.composition.networks.water.visible, water]);
    // The summer sheet, once per terrain, biome and water: a new date only lays its tint and snow over it.
    if (this.dryLand?.raster !== raster || this.dryLand.key !== key) {
      const rivers = !r.composition.networks.water.visible ? undefined : t.water ? riverSegments(t.water, water) : t.hydrology ? hydrologySegments(t.hydrology, hydrologyWaterColour(r.ground.style, r.palette.colors)) : undefined;
      this.dryLand = { raster, key, canvas: v1LandCanvas(raster, 'parchment', biome, rivers) };
    }
    return this.dryLand;
  }

  prepareGroundWoods(owned: boolean): void {
    if (owned) this.parts.ground.gpu?.setLandBackdrop(this.dryBackdrop()?.canvas);
  }

  /** The parchment tints multiply over the lit ground, transparent on the water below. */
  private landBackdrop(groundWoods: boolean): LandBackdrop | HTMLCanvasElement | null {
    const backdrop = this.dryBackdrop();
    if (!backdrop) return null;
    // Woods painted by the ground (render/treeSymbols.ts): the ground draws this land under them, the overlay keeps it
    // only around them, so they show through (its tints are still masked by the whole land: `land`, whose alpha no
    // date changes).
    const { canvas: dry, raster } = backdrop,
      world = this.map.world!,
      areas = world.landuse?.areas;
    if (groundWoods) this.parts.ground.gpu?.setLandBackdrop(dry);
    const summer = groundWoods && areas ? punchWoods(dry, areas, world.mapSize) : dry;
    return isUnderdarkBiome(world.options.biome) ? summer : landBackdrop(summer, raster, this.map.native!.globalMaxHeight);
  }
  private shown?: { source: World; key: string; world: World };
  private shownWorld(): World {
    const world = this.map.world!,
      layers = this.map.exportLayers,
      r = this.map.resolved!;
    // The city renderer owns native plans and houses. Cartography draws vegetation, regional roads and names.
    const hideUrban = this.map.scene!.capabilities.nativeCities || layers.city === false;
    const { revisions, capabilities } = this.map.scene!;
    const key = JSON.stringify([capabilities.nativeCities, hideUrban, layers.roads, r.city.visible, revisions.roads, revisions.cities, revisions.settlements, revisions.names, revisions.landuse, revisions.terrain, this.ruralDetails()]);
    if (this.shown?.source === world && this.shown.key === key) return this.shown.world;
    let shown = withRuralDetails(displayWorld(world, { roads: layers.roads, city: hideUrban ? false : undefined }, r.city.visible), this.ruralDetails());
    const seed = displaySeed(world.seed);
    // Around native towns the regional roads and decks are owned as in 3D: the town draws its approaches and decks.
    const layouts = this.map.scene!.capabilities.nativeCities ? nativeCitiesOf(world).flatMap(city => city.layouts ?? []) : [];
    if (layouts.length) shown = { ...shown, ...cityRegionalNetwork(shown.roads, shown.bridges, layouts) };
    if (shown.seed !== seed) shown = { ...shown, seed };
    this.shown = { source: world, key, world: shown };
    return shown;
  }
  /** The rural details the shown world carries: the appearance's, none when the land-use export layer is hidden. */
  private ruralDetails(): RuralRenderOptions {
    return this.map.exportLayers.landuse === false ? {} : this.map.resolved!.cartography.rural;
  }
  /** Land classes the vector overlay paints. A material ground draws the physical land use in its shader, so the overlay keeps only the vegetation symbols asked for. */
  private overlayLandKinds(): true | ((kind: LandKind) => boolean) {
    return cityOverlayLandKinds(this.map.resolved!);
  }
  /** Overlay renderer (names, roads, land use, painted/vegetation symbols); the natural layers it does not own are masked, not faked. */
  async cartographyPass(): Promise<void> {
    const world = this.map.world!,
      r = this.map.resolved!,
      layers = this.map.exportLayers,
      scene = this.map.scene!;
    const brushes = r.cartography.painted ? ((await paintedBrushes()) ?? undefined) : undefined;
    const shown = this.shownWorld();
    const landuse = layers.landuse !== false && r.cartography.landuse;
    // The physical land use keeps its own vegetation drawing only where the composition asks for it on the vector overlay; the semantic layer is separate (hook below).
    const mask: SceneMask = { water: false, contours: false, landuse: !landuse ? false : this.overlayLandKinds() };
    const v = scene.revisions,
      content = JSON.stringify([v.roads, v.landuse, v.settlements, v.terrain, v.cities, scene.capabilities.nativeCities, layers.roads, layers.city, r.city.visible, world.mapSize, shown.seed, world.options.biome]),
      landKey = landuse ? cityOverlayLandKey(r) : false,
      sceneKey = JSON.stringify(['scene', content, landKey]);
    const built = this.map.shared.cache.get(sceneKey, () => buildScene(shown, undefined, { mask }));
    this.syncGroundRoads(built);
    const mapStyle = r.palette.mapStyle,
      biome = displayBiomeName(this.map.settings, world),
      decor = layers.decor !== false;
    const palette = (): Palette => seasonalPalette(overlayPalette(climatePalette(mapStyle, biome), decor));
    const countryside = cityCountrysideCanvasOptions(r, world.mapSize, () => this.map.resolved ?? r);
    const look = { palette, colors: r.palette.colors, brushes, vegetation: r.vegetation.symbols, mask, fullLanduse: countryside.fullLanduse, roadLook: r.composition.networks.roads.look };
    // The rural details travel on the shown world's land use, outside the scene: a change makes a new renderer.
    const config = JSON.stringify([v.terrain, shown.seed, world.mapSize, world.options.biome, getLanguage(), getDistanceUnit(), this.ruralDetails()]);
    const previous = this.cartographyState;
    const drawingKey = JSON.stringify([
      r.composition.networks.roads.look,
      r.composition.ambience,
      r.quality,
      this.roadsOnGround,
      r.cartography.landuseForestTone,
      !this.parts.ground.ownsMaterialGround && !!GROUND_STYLES[r.composition.variant].shadedLandBackdrop && r.ground.layers.relief,
      r.ground.traits.family === 'material',
      r.vegetation.symbols,
      !!brushes,
      landuse,
      landKey,
      countryside.fullLanduse && LAND_ORDER.filter(countryside.fullLanduse),
      !!GROUND_STYLES[r.composition.variant].fieldStrips,
      r.composition.networks.water.visible,
    ]);
    const lookKey = JSON.stringify([drawingKey, mapStyle, biome, decor, r.palette.colors]);
    this.drawingKey = drawingKey;
    const state = { config, content, lookKey, scene: built, world: shown, names: v.names };
    if (this.renderer && previous?.config === config) {
      if (lookKey !== previous.lookKey) this.renderer.setLook(look);
      if (previous.scene === built && previous.names === v.names) {
        this.cartographyState = state;
        this.map.stats.cartographyUpdate = 'retained';
        this.map.passes.reset('overlays');
        return;
      }
      const started = performance.now();
      const dirty = previous.lookKey === lookKey && previous.scene !== built ? sceneDirty(previous.scene, built) : undefined;
      if (dirty) {
        const extra: Rect[] = worldDirty(previous.world, shown, 300);
        changedShapes(
          clearingBuildings(previous.world),
          clearingBuildings(shown),
          b => `${b.id}|${shapeKey(b.footprint[0]?.outer ?? [])}`,
          b => b.footprint[0]?.outer ?? [],
          extra,
        );
        const rects = mergeRects([...dirty, ...extra].map(d => ({ minX: d.minX - DERIVED_REACH, minY: d.minY - DERIVED_REACH, maxX: d.maxX + DERIVED_REACH, maxY: d.maxY + DERIVED_REACH })));
        const next: Scene = { ...built, dirty: rects };
        if (this.renderer.update(shown, next)) {
          this.cartographyState = state;
          this.map.stats.cartographyUpdate = { dirty: rects.length, area: Math.round((rects.reduce((sum, d) => sum + (d.maxX - d.minX) * (d.maxY - d.minY), 0) / (world.mapSize * world.mapSize)) * 1000) / 10, ms: Math.round(performance.now() - started) };
          performance.measure('v2:cartography-dirty', { start: started });
          this.map.passes.reset('overlays');
          return;
        }
      } else if (this.renderer.update(shown, built, undefined, previous.content === content && previous.world === shown && previous.lookKey !== lookKey)) {
        this.cartographyState = state;
        this.map.stats.cartographyUpdate = 'updated';
        this.map.passes.reset('overlays');
        return;
      }
    }
    this.renderer?.dispose();
    this.map.stats.cartographyUpdate = 'rebuilt';
    const map = this.map;
    const semanticLook = (): string =>
      `${this.drawingKey}|${this.semantic?.key ?? ''}|c${this.parts.contours.contourLook()?.landform ?? ''}:${JSON.stringify(contourDrawOf(this.map.resolved?.composition.recipe))}|w${this.parts.water.waterAboveLand() ? JSON.stringify([this.map.resolved!.keys.water, this.parts.water.regime]) : ''}|v${this.map.volumeBuildings ? 1 : 0}${this.map.volumeBuildings ? '' : `|roof:${this.map.resolved?.composition.buildings.roof ?? r.composition.buildings.roof}`}`;
    this.renderer = createCanvasRenderer(this.overlay, shown, mapStyle, {
      ...countryside,
      ...look,
      separateText: true,
      textSources: () => this.parts.town.city?.scenes(),
      buildingClearings: () => buildingOccupationShapes({ buildings: clearingBuildings(this.map.world!) } as never)?.map(shape => shape.outer) ?? [],
      volumeBuildings: () => this.map.volumeBuildings,
      transparentBackground: true,
      groundCaverns: () => this.parts.ground.ownsMaterialCaverns || (this.parts.ground.gpuActive && this.map.resolved?.ground.traits.family === 'material'),
      terrain: (_world, _palette, groundWoods) => this.landBackdrop(groundWoods),
      scene: built,
      urbanPlan: () => !!this.map.resolved && cityOverlayPlanMarks(this.map.resolved),
      roadStyle: this.roadStyle,
      regionalRoadsOnGround: () => this.roadsOnGround,
      // Read per frame: a new look repaints the raster tiles through `key`, never the cartography pass.
      semantic: {
        createInk: gl => this.parts.contours.createLiveInk(gl),
        key: () => `${semanticLook()}|${this.parts.contours.revision}|${this.parts.water.waterAboveLand() ? JSON.stringify(this.parts.water.vectorView?.region) : ''}`,
        look: semanticLook,
        arrivals: () => {
          const water = this.parts.water;
          if (water.waterAboveLand() && (water.vectorView !== this.semanticWaterView || water.vectorBase !== this.semanticWaterBase)) {
            this.semanticWaterView = water.vectorView;
            this.semanticWaterBase = water.vectorBase;
            this.semanticWaterViews++;
          }
          return this.parts.contours.revision + this.semanticWaterViews;
        },
        provisional: () => this.provisionalDraws,
        draw: (ctx, rect, mpp, quality) => {
          if (!hasRetainedInk(ctx)) this.parts.contours.paintContours(ctx, rect, mpp, quality === 'light');
          this.paintRural(ctx, rect, mpp, quality === 'light');
          this.parts.water.cutWater(ctx, rect);
          // Contour paths still in the worker, or a finer water mask on its way (cutWater used the whole-map raster, or
          // nothing, while the raster of the view is made): this draw is redone when they arrive. A mask that is final
          // for the view (the view's raster, or the whole-map one with no request in flight) does not move. Tilted, the
          // drape reaches the horizon: only what the raster on its way covers is redone.
          const water = this.parts.water,
            covers = (region?: ViewRasterRegion): boolean => !!region && region.x <= rect.minX && region.y <= rect.minY && region.x + region.width >= rect.maxX && region.y + region.height >= rect.maxY,
            coarser = !covers(water.vectorView?.region) && (!water.vectorBase || (water.tilted ? covers(water.vectorDue) : water.vectorPending));
          if ((!hasRetainedInk(ctx) && this.parts.contours.pendingAt(mpp)) || (water.waterAboveLand() && !!water.vectors && coarser)) this.provisionalDraws++;
        },
        legend: () => this.semanticLegend(),
      },
      invalidate: () => this.map.invalidate(),
      groundTrees: this.groundWoods,
      land: () => (this.groundWoods() ? this.dryLand?.canvas : undefined),
      get dpr() {
        return map.dpr;
      },
    });
    this.cartographyState = state;
    this.map.passes.reset('overlays');
  }
  private cartographyState?: { config: string; content: string; lookKey: string; scene: Scene; world: World; names: number };
  /** Labels, legend and cartouche on the overlay renderer; the explicit-layers export raster. */
  async overlaysPass(): Promise<void> {
    const r = this.map.resolved!,
      layers = this.map.exportLayers;
    if (this.cartographyState) this.syncGroundRoads(this.cartographyState.scene);
    this.renderer!.setOverlays({ text: r.composition.text, labels: layers.labels !== false && r.cartography.labels, legend: layers.decor !== false && r.cartography.legend, cartouche: layers.decor !== false && r.cartography.cartouche });
    this.exportRaster = undefined;
    if (r.target === 'export' || Object.keys(layers).length === 0) return;
    const sources = r.cartography.painted ? (await import('../../render/assets/brushAssets')).BRUSH_SOURCES : undefined;
    this.semanticPass(true); // the legend reads the semantic state, which may not be computed yet at this point
    const landuseOn = layers.landuse !== false && r.cartography.landuse;
    // Rural semantics sit above the physical land use but below roads and labels: with a semantic look on, the land use is its own raster (exportGround) under the semantics.
    const split = landuseOn && this.semantic!.rural !== 'off';
    const biome = displayBiomeName(this.map.settings, this.map.world);
    const zone = displayTerrainSettings(this.map.settings!, this.map.world!.mapSize).climateZone;
    const groundWoods = this.parts.ground.ownsPaperWoods(true),
      landKinds = this.overlayLandKinds();
    const common = {
      width: EXPORT_OVERLAY_PX,
      style: r.palette.mapStyle,
      colors: r.palette.colors,
      buildings: r.city.visible,
      contours: false,
      landuseKinds: groundWoods ? (kind: LandKind) => kind !== 'forest' && (landKinds === true || landKinds(kind)) : landKinds === true ? undefined : landKinds,
      text: r.composition.text,
      labels: false,
      brushes: sources,
      vegetation: r.vegetation.symbols,
      roadGround: mapRoadTones(r, biome, zone),
      roadLook: r.composition.networks.roads.look,
      roadEmphasis: r.composition.networks.roads.emphasis,
      roadNight: ambienceLook(r.composition.ambience).moonlight,
    };
    const rasterOf = async (svg: string) => {
      const document = new DOMParser().parseFromString(svg, 'image/svg+xml');
      document.querySelectorAll('.layer-decor').forEach(frame => frame.remove());
      return imageOf(new XMLSerializer().serializeToString(document.documentElement));
    };
    const land = split
      ? await rasterOf(renderSvg(this.shownWorld(), { ...common, layers: { background: false, terrain: false, water: false, landuse: true, city: false, streets: false, roads: false, labels: false, decor: false }, landuse: true, legend: false, cartouche: false }))
      : undefined;
    const overlay = await rasterOf(
      renderSvg(this.shownWorld(), {
        ...common,
        layers: { ...layers, background: false, terrain: false, water: false, ...(split ? { landuse: false } : {}) },
        landuse: landuseOn && !split,
        legend: r.cartography.legend,
        cartouche: r.cartography.cartouche,
        semanticLegend: this.semanticLegend(),
      }),
    );
    this.exportRaster = { overlay, land, groundWoods };
  }
  /** Semantic land use state: looks, opacity and classes. Painted per frame from the canonical polygons (cartography hook, export branch of ExactFrame.paint, city hook), so nothing else re-runs. */
  semantic?: SemanticState;
  semanticPass(inline = false): void | Promise<void> {
    const c = this.map.resolved!.composition.landuse,
      layers = this.map.exportLayers,
      shown = layers.landuse !== false,
      before = this.semantic;
    const rural = shown ? c.rural : 'off',
      urban = shown ? c.urban : 'off';
    this.semantic = {
      rural,
      urban,
      opacity: c.opacity,
      classes: c.classes,
      key: JSON.stringify([
        rural,
        urban,
        c.opacity,
        Object.entries(c.classes)
          .filter(([, on]) => !on)
          .map(([kind]) => kind),
      ]),
    };
    // The overlays pass runs before this one and its key ignores the semantic state, yet the exported legend embeds it:
    // redo it now when the state moved (the inline call from the overlays pass is already up to date).
    if (!inline && before && before.key !== this.semantic.key && this.renderer) return this.overlaysPass();
  }
  paintRural(ctx: CanvasRenderingContext2D, viewport: WorldBox, mpp: number, light = false): boolean {
    const s = this.semantic;
    const lineView = !!(this.map.resolved && GROUND_STYLES[this.map.resolved.composition.variant].fieldStrips);
    return !!s && s.rural !== 'off' && drawRuralSemantic(ctx, this.map.world?.landuse, { look: s.rural, opacity: s.opacity, mpp, viewport, classes: s.classes, patterns: !light && !lineView, fieldStrips: lineView });
  }
  private semanticLegend(): SemanticLegendEntry[] {
    const s = this.semantic;
    return s ? [...ruralSemanticLegend(this.map.world?.landuse, s.classes, s.rural), ...urbanSemanticLegend(this.parts.town.city?.scenes() ?? [], s.urban)] : [];
  }
  retainedBytes(): number {
    return this.renderer?.retainedBytes() ?? 0;
  }
  dispose(): void {
    this.renderer?.dispose();
  }
}
