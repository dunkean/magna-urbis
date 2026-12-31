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
import { getLanguage } from '../i18n';
import { getDistanceUnit } from '../units';
import { cityOverlayLandKinds, cityOverlayLandKey, cityCountrysideCanvasOptions, cityOverlayPlanMarks } from '../../render/cityEnvironment';
import type { World, LandKind } from '../../gen/types';
import { createLiveCartography, type LiveCartography } from '../../render/retainedCartography';
import { seasonalPalette } from '../../render/seasonPalette';
import { type RoadStyle } from '../../render/roadStyle';
import { displayWorld } from '../../render/displayWorld';
import { withRuralDetails, type RuralRenderOptions } from '../../render/ruralDetails';
import { buildingOccupationShapes } from '../../ui/forestOccupation';
import { nativeCitiesOf } from '../nativeProducts';
import { drawnNativeCities } from '../nativeSceneEdits';
import { activityScene } from '../activitySites';
import { farmPaints } from '../buildingPalettes';
import { climatePalette } from '../../render/biomes';
import type { Palette } from '../../render/styles';
import { displayBiomeName } from '../displayBiome';
import { LAND_ORDER, buildScene, type SceneMask, type Scene } from '../../render/scene';
import { cityPaletteLook } from '../../render/style/cityPalette';
import { drawRuralSemantic, ruralSemanticLegend, urbanSemanticLegend } from '../../render/semanticLayer';
import { hasRetainedInk } from '../../render/cartography/mapRecording';
import type { SemanticLegendEntry } from '../../render/legend';
import { sceneDirty, worldDirty, changedShapes, shapeKey, mergeRects } from '../../render/sceneDiff';
import type { Rect } from '../../render/tileindex';
import { seedSubset } from '../../../../rust/bridge/generationSeed';
import { blendTone } from '../../render/groundBlend';
import { approachMask } from '../../render/cartography/approachMask';
import { cityRegionalNetwork } from '../../render/cityBridges';
import type { Cartography, DisplayParts, SemanticState, WorldBox } from './contract';
import type { MapState } from './mapState';
import { paintedBrushes } from './paintedBrushes';
import { v2BuildingOccupation, v2DisplayForest } from '../displayForest';
import { woodsLook } from '../treeLook';
import type { ForestField, ForestOccupation } from '../../../../rust/bridge/terrainForest';

/** The overlay decorations (tree marks, brushes) follow the map, not a town's own variations: rerolling a town must not reshuffle every wood. */
const displaySeed = (seed: string): string => seedSubset(seed, key => !key.startsWith('city/'));
/** Building footprints and activity yards: the woods clear around them (the cartography buildingClearings hook). */
const clearingBuildings = (world: World) => [...drawnNativeCities(world).flatMap(city => city.scene?.buildings ?? []), ...(activityScene(world)?.buildings ?? [])];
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
export class CartographyProducts implements Cartography {
  renderer?: LiveCartography;
  readonly overlay = document.createElement('canvas');
  private roadStyle = (): RoadStyle => {
    const r = this.map.resolved!;
    return { look: r.composition.networks.roads.look, emphasis: r.composition.networks.roads.emphasis, night: ambienceLook(r.composition.ambience).moonlight, colors: r.palette.colors, simple: r.quality === 'light' };
  };
  private mask?: { shown: World; paths: ReturnType<typeof approachMask> };
  private townRoadTone = () => {
    const r = this.map.resolved!;
    return r.city.visible && r.city.layers.streets && this.map.exportLayers.streets !== false && this.map.scene?.capabilities.nativeCities ? blendTone(r.city.palette) : undefined;
  };
  private outsideTownStreets = (P: new () => Path2D): Path2D | undefined => {
    if (!this.townRoadTone()) return;
    const shown = this.shownWorld();
    if (this.mask?.shown !== shown) {
      const layouts = nativeCitiesOf(this.map.world!).flatMap(city => city.layouts ?? []);
      this.mask = { shown, paths: approachMask(shown, layouts) };
    }
    return this.mask.paths(P);
  };
  private drawingKey = '';
  private provisionalDraws = 0;

  constructor(
    private readonly map: MapState,
    private readonly parts: Pick<DisplayParts, 'ground' | 'water' | 'contours' | 'town'>,
  ) {}

  private groundWoods = (): boolean => this.parts.ground.ownsPaperWoods();
  /** The forest field and occupation the vector woods follow (cartography/woods.ts, R5-4). */
  private woodsForest?: { field: ForestField; occupation?: ForestOccupation };
  private async forestOfWoods(world: World, r: NonNullable<MapState['resolved']>): Promise<{ field: ForestField; occupation?: ForestOccupation } | undefined> {
    // The forest field follows the display settings (biome, climate). Without them (a map not yet configured), the
    // woods draw as plain land-use areas rather than failing the whole overlay pass.
    const settings = this.map.settings;
    if (!settings) return undefined;
    const [field, occupation] = await Promise.all([v2DisplayForest(world, settings, woodsLook(r)), v2BuildingOccupation(world).read()]);
    return field && { field, occupation };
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
    // The canopy and brushed woods stand on the forest field (usually retained with the terrain, so ready at once).
    this.woodsForest = r.vegetation.symbols === 'canopy' || brushes ? await this.forestOfWoods(world, r) : undefined;
    const shown = this.shownWorld();
    const landuse = layers.landuse !== false && r.cartography.landuse;
    // The physical land use keeps its own vegetation drawing only where the composition asks for it on the vector overlay; the semantic layer is separate (hook below).
    const mask: SceneMask = { water: false, contours: false, landuse: !landuse ? false : this.overlayLandKinds() };
    const v = scene.revisions,
      content = JSON.stringify([v.roads, v.landuse, v.settlements, v.terrain, v.cities, scene.capabilities.nativeCities, layers.roads, layers.city, r.city.visible, world.mapSize, shown.seed, world.options.biome]),
      landKey = landuse ? cityOverlayLandKey(r) : false,
      sceneKey = JSON.stringify(['scene', content, landKey]);
    const built = this.map.shared.cache.get(sceneKey, () => buildScene(shown, undefined, { mask }));
    const mapStyle = r.palette.mapStyle,
      biome = displayBiomeName(this.map.settings, world),
      decor = layers.decor !== false;
    const palette = (): Palette => seasonalPalette(overlayPalette(climatePalette(mapStyle, biome), decor));
    const countryside = cityCountrysideCanvasOptions(r, world.mapSize, () => this.map.resolved ?? r);
    const look = { palette, colors: r.palette.colors, brushes, vegetation: r.vegetation.symbols, mask, fullLanduse: countryside.fullLanduse, roadLook: r.composition.networks.roads.look };
    // The rural details travel on the shown world's land use, outside the scene: a change makes a new renderer.
    const config = JSON.stringify([v.terrain, shown.seed, world.mapSize, world.options.biome, getLanguage(), getDistanceUnit(), this.ruralDetails(), this.woodsForest?.field.key]);
    const previous = this.cartographyState;
    const drawingKey = JSON.stringify([
      r.composition.networks.roads.look,
      r.composition.ambience,
      r.quality,
      r.cartography.landuseForestTone,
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
    const farms = () => (!map.volumeBuildings && map.world ? farmPaints(map.world, map.settings?.palettes) : undefined);
    const semanticLook = (): string =>
      `${this.drawingKey}|${this.semantic?.key ?? ''}|w${this.parts.water.waterAboveLand() ? JSON.stringify([this.map.resolved!.keys.water, this.parts.water.regime, this.parts.water.revision]) : ''}|v${this.map.volumeBuildings ? 1 : 0}${this.map.volumeBuildings ? '' : `|roof:${this.map.resolved?.composition.buildings.roof ?? r.composition.buildings.roof}|${farms()?.key ?? ''}`}`;
    this.renderer = createLiveCartography(this.overlay, shown, mapStyle, {
      ...countryside,
      ...look,
      separateText: true,
      textSources: () => this.parts.town.city?.scenes(),
      heightGrid: () => {
        const t = this.map.native,
          data = t?.field?.data ?? t?.height;
        return t && data && { data, side: t.field?.n ?? t.resolution, size: t.width };
      },
      buildingClearings: () => buildingOccupationShapes({ buildings: clearingBuildings(this.map.world!) } as never)?.map(shape => shape.outer) ?? [],
      volumeBuildings: () => this.map.volumeBuildings,
      farmPaints: () => farms()?.paints,
      transparentBackground: true,
      groundCaverns: () => this.parts.ground.ownsMaterialCaverns,
      scene: built,
      urbanPlan: () => !!this.map.resolved && cityOverlayPlanMarks(this.map.resolved),
      roadStyle: this.roadStyle,
      outsideTownStreets: this.outsideTownStreets,
      townRoadTone: this.townRoadTone,
      // Read per frame: a new look repaints the raster tiles through `key`, never the cartography pass.
      semantic: {
        createInk: gl => this.parts.contours.createLiveInk(gl),
        embeddedRevision: () => (this.parts.water.waterAboveLand() ? this.parts.water.revision : 0),
        key: () => `${semanticLook()}|${this.parts.contours.revision}|${this.parts.water.revision}`,
        look: semanticLook,
        arrivals: () => this.parts.contours.revision + this.parts.water.revision,
        provisional: () => this.provisionalDraws,
        draw: (ctx, rect, mpp, quality) => {
          const contours = !hasRetainedInk(ctx);
          if (contours) this.parts.contours.paintContours(ctx, rect, mpp, quality === 'light');
          this.paintRural(ctx, rect, mpp, quality === 'light');
          this.parts.water.paintAboveLand(ctx, 1 / mpp);
          if (contours && this.parts.contours.pendingAt(mpp)) this.provisionalDraws++;
        },
        legend: () => this.semanticLegend(),
      },
      invalidate: () => this.map.invalidate(),
      groundTrees: this.groundWoods,
      forest: () => this.woodsForest,
      get dpr() {
        return map.dpr;
      },
    });
    this.cartographyState = state;
    this.map.passes.reset('overlays');
  }
  private cartographyState?: { config: string; content: string; lookKey: string; scene: Scene; world: World; names: number };
  /** A rename, a moved label, a hidden or styled name on the same map: only the names of the renderer change. The
   * scene, tiles, live layers and the cartography pass stay; `world` becomes the map's source. False when no
   * renderer shows this map yet (the caller then runs a whole update). */
  updateNames(world: World): boolean {
    const renderer = this.renderer,
      shown = this.shown,
      state = this.cartographyState;
    if (!renderer || !shown || !state || shown.world.mapSize !== world.mapSize) return false;
    const next: World = { ...shown.world, names: world.names, mapAnnotations: world.mapAnnotations };
    if (!renderer.updateNames(next)) return false;
    this.shown = { source: world, key: shown.key, world: next };
    this.cartographyState = { ...state, world: next };
    this.map.stats.cartographyUpdate = 'names';
    return true;
  }
  overlaysPass(): void {
    const r = this.map.resolved!,
      layers = this.map.exportLayers;
    this.renderer!.setOverlays({ text: r.composition.text, labels: layers.labels !== false && r.cartography.labels, legend: layers.decor !== false && r.cartography.legend, cartouche: layers.decor !== false && r.cartography.cartouche });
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
        this.semanticTones,
      ]),
    };
    // The overlays pass runs before this one and its key ignores the semantic state, yet the exported legend embeds it:
    // redo it now when the state moved (the inline call from the overlays pass is already up to date).
    if (!inline && before && before.key !== this.semantic.key && this.renderer) return this.overlaysPass();
  }
  paintRural(ctx: CanvasRenderingContext2D, viewport: WorldBox, mpp: number, light = false): boolean {
    const s = this.semantic;
    const lineView = !!(this.map.resolved && GROUND_STYLES[this.map.resolved.composition.variant].fieldStrips);
    return !!s && s.rural !== 'off' && drawRuralSemantic(ctx, this.map.world?.landuse, { look: s.rural, opacity: s.opacity, mpp, viewport, classes: s.classes, patterns: !light && !lineView, fieldStrips: lineView, tones: this.semanticTones });
  }
  private get semanticTones() {
    return cityPaletteLook(this.map.resolved?.city.palette).semanticTones;
  }
  private semanticLegend(): SemanticLegendEntry[] {
    const s = this.semantic;
    return s ? [...ruralSemanticLegend(this.map.world?.landuse, s.classes, s.rural, this.semanticTones), ...urbanSemanticLegend(this.parts.town.city?.scenes() ?? [], s.urban, this.semanticTones)] : [];
  }
  retainedBytes(): number {
    return this.renderer?.retainedBytes() ?? 0;
  }
  dispose(): void {
    this.renderer?.dispose();
  }
}
