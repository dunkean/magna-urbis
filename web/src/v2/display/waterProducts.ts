/** Retained water geometry, diagnostics and town water crossings. */
import { profileVectorFeature } from '../../render/gpu/recorder';
import { isUnderdarkBiome } from '../../gen/biomes';
import { styleStack } from '../../render/style/spec';
import { terrainLandClip } from '../../../../rust/bridge/terrainCoast';
import { climateOf, type TerrainData } from '../../../../rust/bridge/terrain';
import { compileWaterInk, type WaterInk } from '../../render/live/waterInk';
import type { RecPath2D } from '../../render/gpu/path';
import { paintedSeaReplay } from '../../render/paintedSea';
import { GROUND_STYLES } from '../../render/style';
import { seaDistanceSurface } from '../../render/terrainWater';
import { waterLiningSvg } from '../../render/waterLining';
import { ambienceLook } from '../../render/style/ambience';
import { cityWaterCutsLand } from '../../render/cityEnvironment';
import { isLiveMapRecording } from '../../render/cartography/mapRecording';
import { retainedDecorOf } from '../decorTerrain';
import { decorWaterSvg } from '../../ui/decorWater';
import { terrainStyle } from '../../render/terrainStyle';
import { displayTerrainSettings } from '../displayBiome';
import { drawnWaterKey } from '../../render/waterRegime';
import { vectorWaterSvg, vectorOverlaySvg, riverSegments, type WaterDisplay, type VectorOverlay } from '../../ui/vectorWaterRender';
import { hydrologySegments, renderHydrology } from '../../../../rust/bridge/hydrologyRender';
import type { HydrologyOverlay } from '../../../../rust/bridge/hydrology';
import { isFantasyStyle } from '../../../../rust/bridge/fantasyPainting';
import { isResourceDiagnostic } from '../../render/displayDiagnostics';
import { resourceOverlayBody } from '../resourceLayer';
import { nativeCitiesOf } from '../nativeProducts';
import { marineTerrain } from '../terrainProjection';
import { MoatEnvelopes, moatEnvelopeKey } from '../../render/moatEnvelope';
import { projectedRiverSegments } from './materialInputs';
import type { DisplayParts, Water } from './contract';
import type { MapState } from './mapState';

export class WaterProducts implements Water {
  private waterSvg = '';
  private frameSvg = '';
  private inkKey = '';
  private readonly paths = new WeakMap<TerrainData, Map<string, RecPath2D>>();
  private vectorsDirty = false;
  private passGeneration = 0;
  private inkGeneration = 0;
  private streetMask?: { source: object; key: string; network?: object; segments?: Float32Array };
  streetWater?: Float32Array;
  ink?: WaterInk;
  revision = 0;

  constructor(
    private readonly map: MapState,
    private readonly parts: Pick<DisplayParts, 'ground'>,
  ) {}

  private waterDisplay(): WaterDisplay {
    const r = this.map.resolved!,
      t = this.map.native!,
      effective = displayTerrainSettings(this.map.settings!, this.map.world!.mapSize);
    return {
      style: r.ground.traits.fantasy && r.composition.networks.water.look === 'natural' ? 'render3d' : r.ground.style,
      colors: r.palette.colors,
      showLakes: r.ground.lakes,
      showOxbows: r.ground.oxbows,
      riverArea: t.water?.riverArea ?? 0.02,
      riverMode: effective.hydrology?.riverMode ?? 'vector',
      overlay: r.diagnostic.startsWith('v-') ? (r.diagnostic as VectorOverlay) : 'none',
      season: { zone: effective.climateZone, season: r.ground.season, calendar: r.ground.calendar },
    };
  }
  /** Drawn regime of the date the water was last drawn for (waterRegime.ts drawnWaterKey). */
  regime = '';
  /** Retain the water and hydrology shapes in world coordinates. */
  async waterPass(): Promise<void> {
    const generation = ++this.passGeneration;
    ++this.inkGeneration;
    performance.mark('mu:water-2d-requested');
    const t = this.map.native!,
      r = this.map.resolved!,
      style = r.ground.style,
      colors = r.palette.colors,
      layers = this.map.layers(),
      water = this.waterDisplay();
    this.regime = water.season ? drawnWaterKey(water.season) : '';
    const ink = r.composition.networks.water.look === 'ink',
      visible = layers.water && r.composition.networks.water.visible;
    // The next compositor frame that draws this water marks `mu:water-2d-shown`.
    this.waterShownDue = visible && !!(t.water || t.hydrology || retainedDecorOf(this.map.world!.terrain));
    const materialWater = this.parts.ground.ownsMaterialWater;
    const cityWater = materialWater ? this.parts.ground.materialRivers : undefined;
    const decor = retainedDecorOf(this.map.world!.terrain);
    const cities = !materialWater && visible ? nativeCitiesOf(this.map.world!) : [];
    const layouts = cities.flatMap(city => city.layouts);
    const moats = new MoatEnvelopes(layouts);
    const display: WaterDisplay = { ...water, style: ink ? r.palette.mapStyle : 'render3d', cut: moats.empty ? undefined : points => moats.courseCut(points), cutKey: moats.empty ? undefined : cities.map(city => moatEnvelopeKey(city.layouts)).join('|') };
    let svg = decor && visible && !materialWater ? decorWaterSvg(decor, ink ? r.palette.mapStyle : 'render3d', water.showLakes, colors) : '';
    const ownership = styleStack(r)?.passes.find(pass => pass.id === 'water')?.inputs;
    if (this.parts.ground.ownsMaterialGround && ownership?.sea && visible && t.globalMinHeight < 0 && !isUnderdarkBiome(this.map.world!.options.biome)) {
      const coast = marineTerrain(t, decor?.raster);
      const outline = `M0,0H${t.width}V${t.width}H0Z${terrainLandClip(coast)}`;
      if (r.ground.traits.paperMap && !ink) {
        const climate = climateOf(displayTerrainSettings(this.map.settings!, this.map.world!.mapSize));
        svg += paintedSeaReplay(coast, outline, ownership.ramp, climate);
      } else {
        const sea = terrainStyle(ink ? r.palette.mapStyle : style, colors).palette.seaFill;
        svg += `<path class="water-sea" d="${outline}" fill="${sea}" fill-rule="evenodd"/>`;
        const lining = GROUND_STYLES[ink ? r.palette.mapStyle : style].waterLining;
        if (lining) svg += waterLiningSvg(seaDistanceSurface(coast), lining);
      }
    }
    if (t.water && visible) {
      if (!materialWater) {
        svg += vectorWaterSvg(t.water, display, !ink);
      }
      if (water.overlay !== 'none') svg += vectorOverlaySvg(t.water, water.overlay, t.conditioning?.delta ? { values: t.conditioning.delta, n: t.conditioning.n } : undefined);
    }
    if (t.hydrology) {
      const diagnostic = r.diagnostic !== 'none' && !r.diagnostic.startsWith('v-') && r.diagnostic !== 'elevation' && !isResourceDiagnostic(r.diagnostic) ? (r.diagnostic as HydrologyOverlay) : 'none';
      const hydrology = water.showLakes ? t.hydrology : { ...t.hydrology, lakeOffsets: t.hydrology.lakeOffsets.slice(0, 1), lakePoints: t.hydrology.lakePoints.slice(0, 0) };
      svg += renderHydrology(hydrology, diagnostic, !materialWater && visible, ink ? r.palette.mapStyle : 'render3d', true, colors);
    }
    if (isResourceDiagnostic(r.diagnostic)) {
      const resources = await resourceOverlayBody(this.map.world!, r, this.map.resourceSource);
      if (generation !== this.passGeneration) return;
      svg += resources.svg;
      if (resources.error) this.map.stats.resourcesError = resources.error;
      else delete this.map.stats.resourcesError;
    }
    let streetWater = cityWater;
    if (!materialWater && visible) {
      const saved = this.map.world!.terrain.rivers;
      const source = t.water ?? t.hydrology ?? saved;
      const key = JSON.stringify([display.style, display.riverMode, display.riverArea, display.showLakes, display.showOxbows, display.cutKey, this.regime, t.water?.widthScale ?? t.water?.rivers?.widthScale]);
      const cached = this.streetMask;
      if (cached?.source === source && cached.key === key && cached.network === t.water?.rivers) streetWater = cached.segments;
      else {
        const segments = t.water ? riverSegments(t.water, display) : t.hydrology ? hydrologySegments(t.hydrology, '#285e62') : projectedRiverSegments(saved, moats);
        streetWater = segments.length ? segments : undefined;
        this.streetMask = { source, key, network: t.water?.rivers, segments: streetWater };
      }
    }
    this.cityWater = cityWater;
    this.streetWater = streetWater;
    this.waterSvg = svg;
    this.vectorsDirty = true;
  }
  /** The water pass of the current map produced water that no frame has drawn yet. */
  waterShownDue = false;
  noteWaterShown(): void {
    this.waterShownDue = false;
    performance.mark('mu:water-2d-shown');
  }
  /** The map frame when the relief (which draws its own) is hidden. */
  framePass(): void {
    const r = this.map.resolved!,
      t = this.map.native!,
      layers = this.map.layers();
    this.frameSvg = !layers.relief && layers.frame ? `<rect width="${t.width}" height="${t.width}" fill="none" stroke="${terrainStyle(r.ground.style, r.palette.colors).palette.frame}" stroke-width="1.2" vector-effect="non-scaling-stroke"/>` : '';
    this.vectorsDirty = true;
  }
  /** The look of the ground changed: the night grading of the vector water follows it. */
  invalidateVectors(): void {
    this.vectorsDirty = true;
  }
  /** Compile a changed water or frame body. */
  refreshStaleVectors(): Promise<void> | undefined {
    return this.vectorsDirty ? this.refreshVectors() : undefined;
  }
  /** Retain the last installed ink when an appearance pass fails. */
  rollback(): void {
    ++this.passGeneration;
    ++this.inkGeneration;
    this.vectorsDirty = false;
  }
  private async refreshVectors(): Promise<void> {
    const generation = ++this.inkGeneration;
    this.vectorsDirty = false;
    const r = this.map.resolved!;
    const night = ambienceLook(r.composition.ambience).moonlight && r.composition.networks.water.look === 'natural';
    const key = `${night}|${this.waterSvg}|${this.frameSvg}`;
    if (key === this.inkKey) return;
    const terrain = this.map.native!;
    let paths = this.paths.get(terrain);
    if (!paths) this.paths.set(terrain, (paths = new Map()));
    const [water, frame] = await Promise.all([compileWaterInk(this.waterSvg, night, paths), compileWaterInk(this.frameSvg, false, paths)]);
    if (generation !== this.inkGeneration) return;
    this.ink =
      water || frame
        ? {
            paint(ctx, scale) {
              water?.paint(ctx, scale);
              frame?.paint(ctx, scale);
            },
          }
        : undefined;
    this.waterInk = water;
    this.frameInk = frame;
    this.inkKey = key;
    this.revision++;
  }

  /** Palettes whose ink water must read above the land-use tints (atlas, topographic). */
  waterAboveLand(): boolean {
    const r = this.map.resolved;
    return !!r && cityWaterCutsLand(r);
  }
  private waterInk?: WaterInk;
  private frameInk?: WaterInk;
  /** Ink lakes and rivers belong between land use and roads. Record them there once, together with the
   * overlay they replace. Material water and the map frame retain their independent pass. */
  get standaloneInk(): WaterInk | undefined {
    return this.waterAboveLand() ? this.frameInk : this.ink;
  }
  paintAboveLand(ctx: CanvasRenderingContext2D, scale: number): void {
    if (!this.waterAboveLand() || !this.waterInk || this.map.exportLayers.water === false) return;
    profileVectorFeature(ctx, 'Water');
    ctx.save();
    // Export has a water layer underneath. The live overlay owns its paper water, even if a separate contour raster could not be allocated.
    ctx.globalCompositeOperation = isLiveMapRecording(ctx) ? 'source-over' : 'destination-out';
    this.waterInk.paint(ctx, scale);
    ctx.restore();
  }

  cityWater?: Float32Array;
}
