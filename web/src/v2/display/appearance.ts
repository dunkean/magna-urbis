/**
 * The appearance passes: `set()` turns a world, its settings and a resolved appearance into the products of the
 * display (v2/display/*Products.ts), running only the passes whose key moved (v2/passes/pass.ts).
 *
 *   terrainLook                     : groundProducts.ts
 *   water, frame                     : waterProducts.ts
 *   cartography, overlays, semantic  : cartographyProducts.ts
 *   city                             : townProducts.ts
 *
 * Called by MapRenderer.set for the page's map and for each export renderer. It is the one caller of the pass
 * methods, which is why it holds the product objects themselves and not their read-only contract. The view on screen
 * is told when the passes begin and end (it keeps the previous picture meanwhile) and which of them ran.
 */
import { ambienceLook } from '../../render/style/ambience';
import { seedHash } from '../../../../rust/bridge/terrainAdjust';
import { floraOf, setMapFlora } from '../../render/vegetation/species';
import { retainTerrainDisplayPreparation } from '../displayPrep';
import { RenderReadiness } from '../../render/renderReadiness';
import { getLanguage } from '../i18n';
import { getDistanceUnit } from '../units';
import type { World } from '../../gen/types';
import type { V2Settings } from '../contracts';
import type { ResolvedAppearance } from '../../render/appearanceRecipe';
import type { ExportLayers } from '../../render/exportLayers';
import { mapRoadTones, setRoadGround } from '../../render/roadStyle';
import { setMapClimateZone, setMapSeason, setMapSnowRelief, snowReliefOf } from '../../render/seasonPalette';
import { terrainStyle } from '../../render/terrainStyle';
import { cityBuildingAppearance } from '../../render/cityDrawOptions';
import { displayBiomeName, displayTerrainSettings } from '../displayBiome';
import { renderScene } from '../renderScene';
import { townGroundRevision } from './townGround';
import { productRevision } from '../../render/displayProduct';
import { activityScene } from '../activitySites';
import { PASS_ORDER, passKeys, type PassName } from '../passes/pass';
import { moatEnvelopeKey } from '../../render/moatEnvelope';
import { nativeCitiesOf } from '../nativeProducts';
import { drawnNativeCities } from '../nativeSceneEdits';
import type { CartographyProducts } from './cartographyProducts';
import type { AppearanceListener } from './contract';
import type { GroundProducts } from './groundProducts';
import type { MapState } from './mapState';
import type { TownProducts } from './townProducts';
import type { WaterProducts } from './waterProducts';

const GROUND_PASSES: readonly PassName[] = ['terrainLook', 'water', 'frame'];
const MAP_PASSES = PASS_ORDER.filter(name => !GROUND_PASSES.includes(name) && name !== 'city');

/** Plan marks and labels can change over the currently visible roofs. */
function townPicture(r: ResolvedAppearance): string {
  // The relief slider changes a vertex uniform. Freezing the whole previous
  // frame here would force a synchronous readback for each input.
  const { layers: _layers, exaggeration: _scale, ...city } = r.city;
  return JSON.stringify([r.styleId, r.quality, city, cityBuildingAppearance(r), r.ground.season, r.ground.calendar, r.ground.lighting, r.ground.layers.relief]);
}

export class AppearancePasses {
  constructor(
    private readonly map: MapState,
    private readonly products: { ground: GroundProducts; water: WaterProducts; cartography: CartographyProducts; town: TownProducts },
  ) {}

  async apply(world: World, settings: V2Settings, r: ResolvedAppearance, layers: Partial<ExportLayers>, request: RenderReadiness, view: AppearanceListener): Promise<void> {
    const map = this.map,
      { ground, water, cartography, town } = this.products;
    const previous = { request: map.request, world: map.world, scene: map.scene, settings: map.settings, resolved: map.resolved, exportLayers: map.exportLayers, native: map.native };
    map.request = request;
    ground.beginAppearance();
    const holdTown = previous.world !== world || !previous.resolved || townPicture(previous.resolved) !== townPicture(r);
    const holdVegetation = previous.settings?.appearance?.biome !== settings.appearance?.biome || previous.resolved?.keys.forest !== r.keys.forest;
    view.beginAppearanceChange(holdTown || holdVegetation);
    try {
      map.townContent++;
      map.settings = settings;
      map.resolved = r;
      layers = { ...(r.cartography.roads ? {} : { roads: false }), ...layers };
      map.exportLayers = layers;
      const scene = renderScene(world, settings);
      map.world = world;
      map.scene = scene;
      if (map.webglUnavailable) {
        if (r.target === 'export') throw new Error('The WebGL compositor is unavailable for export.');
        map.stats.style = r.ground.style;
        map.stats.renderer = 'Simplified Canvas 2D';
        map.stats.terrainBackend = undefined;
        request.mark('fields-ready');
        return;
      }
      retainTerrainDisplayPreparation(world);
      map.native = scene.terrain;
      if (r.target === 'export' && !ground.ownsMaterialGround) throw new Error('The selected map style has no material tiles for export.');
      if (previous.native !== map.native) performance.mark('mu:terrain-data');
      const effective = displayTerrainSettings(settings, world.mapSize);
      setMapSeason(r.ground.season, effective.climateZone, r.ground.calendar);
      setMapClimateZone(effective.climateZone, effective.climateValues);
      setMapFlora(
        floraOf(
          (world.settlements ?? []).map(place => place.culture ?? world.options?.culture ?? ''),
          seedHash(world.seed),
        ),
      );
      // Streets, roads and squares take the snow of the land they cross (seasonPalette mapLandSnow).
      setMapSnowRelief(snowReliefOf(scene.terrain));
      setRoadGround(
        world.landuse,
        world.mapSize,
        // The ground of the roads keeps its summer tones: their own snow follows the date (roadStyle.ts roadTone).
        mapRoadTones(r, displayBiomeName(settings, world), effective.climateZone),
        ambienceLook(r.composition.ambience).moonlight,
        r.composition.networks.roads.look === 'rendered' ? world.terrain : undefined,
      );
      const effectiveKey = JSON.stringify([effective.climate, effective.climateValues, effective.climateZone, effective.hydrology?.riverMode]);
      // The forest field grows from the displayed climate (displayForest.ts): a display biome lays out its own woods.
      const forestKey = JSON.stringify([effective.forest, effective.climateValues, effective.climateZone]);
      const worldSig = JSON.stringify([world.mapSize, world.seed, world.options.biome, getLanguage(), getDistanceUnit(), settings.naming?.mode, settings.naming?.mapLanguage, settings.naming?.script]);
      // The moats of the towns cut the streams they take in (waterProducts.ts): the water pass follows their runs only.
      const moats = nativeCitiesOf(world)
        .map(city => moatEnvelopeKey(city.layouts))
        .filter(Boolean)
        .join('|');
      const activities = productRevision(activityScene(world));
      const cityPreview = world.stats['v2.cityOutput'] ? JSON.stringify([world.stats['v2.cityOutput'], world.stats['v2.cityOutputKeys']]) : undefined;
      const handEdits = drawnNativeCities(world).map(productRevision).join();
      const townGround = townGroundRevision(previous.world, world, scene.revisions);
      map.input = () => ({
        r,
        revisions: scene.revisions,
        layers,
        material: ground.materialPassKey,
        materialWater: ground.materialWaterKey,
        effective: effectiveKey,
        climateZone: effective.climateZone,
        forestEffective: forestKey,
        worldSig,
        moats,
        activities,
        cityPreview,
        handEdits,
        townGround,
      });
      if (r.target === 'view2d' && r.ground.style === 'minimal' && world !== previous.world) ground.warmMinimalMaterials();
      map.paper = terrainStyle(r.styleId, r.palette.colors).palette.paper;
      // What the ground shader itself lays under and around the map (setLook `background`): the live ground tiles' paper.
      map.groundPaper = terrainStyle(r.ground.style, r.palette.colors).palette.paper;
      // Compile retained water after its passes. Cartography reads the resulting ink when it records a frame.
      let vectors: Promise<void> | undefined;
      const startVectors = (): void => {
        const refresh = water.refreshStaleVectors();
        if (refresh) {
          vectors = refresh;
          void refresh.catch(() => {});
        }
      };
      const after = (run: () => void | Promise<void>) => (): Promise<void> => {
        startVectors();
        return step(run);
      };
      const keys = () => passKeys(map.input());
      const runners: Record<PassName, () => void | Promise<void>> = {
        terrainLook: () =>
          step(async () => {
            await ground.terrainLookPass();
            water.invalidateVectors();
          }),
        water: () => step(() => water.waterPass()),
        frame: () => step(() => water.framePass()),
        cartography: after(() => cartography.cartographyPass()),
        overlays: after(() => cartography.overlaysPass()),
        semantic: after(() => cartography.semanticPass()),
        city: after(async () => {
          await town.cityPass();
          view.prepareVolumes();
        }),
      };
      let ran: PassName[];
      if (r.target === 'view2d' && !Object.keys(layers).length) {
        ran = await map.passes.run(keys, runners, GROUND_PASSES);
        // Start city plan preparation once the ground producer has its inputs.
        // The live plan's paint hooks read water and semantics when the view draws.
        const [mapPasses, city] = await Promise.allSettled([map.passes.run(keys, runners, MAP_PASSES), map.passes.run(keys, runners, ['city'])]);
        if (mapPasses.status === 'rejected') throw mapPasses.reason;
        if (city.status === 'rejected') throw city.reason;
        ran.push(...mapPasses.value, ...city.value);
      } else ran = await map.passes.run(keys, runners);
      request.mark('fields-ready');
      // The GPU milestone comes from the live ground layer; an export bakes through its own readback loop.
      ground.prepareMaterial();
      startVectors();
      await vectors;
      if (!ran.includes('city')) town.repaint();
      map.stats.passes = ran;
      view.contentChanged(previous.resolved);
    } catch (error) {
      // Restore the previous renderer state; every pass re-runs next time (a partial update must not look current).
      Object.assign(map, previous);
      map.passes.reset();
      ground.cancelMaterialPatch();
      water.rollback();
      throw error;
    } finally {
      view.endAppearanceChange();
    }
    map.stats.style = r.ground.style;
    map.stats.renderer = 'GPU material tiles + WebGL2 compositor';
    map.stats.terrainBackend = ground.materialBackend;
  }
}

/** One pass, after a turn of the event loop: promise continuations alone do not let input handlers or the progress card paint. */
async function step(run: () => void | Promise<void>): Promise<void> {
  await new Promise<void>(resolve => setTimeout(resolve, 0));
  await run();
}
