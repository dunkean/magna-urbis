/** Retained water geometry, diagnostics and town water crossings. */
import { isUnderdarkBiome } from '../../gen/biomes';
import { styleStack } from '../../render/style/spec';
import { terrainLandClip } from '../../../../rust/bridge/terrainCoast';
import { climateOf, type TerrainData } from '../../../../rust/bridge/terrain';
import { compileWaterInk, type WaterInk } from '../../render/live/waterInk';
import type { RecPath2D } from '../../render/gpu/path';
import { paintedSeaReplay } from '../../render/paintedSea';
import { ambienceLook } from '../../render/style/ambience';
import { cityWaterCutsLand } from '../../render/cityEnvironment';
import { retainedDecorOf } from '../decorTerrain';
import { decorWaterSvg } from '../../ui/decorWater';
import { terrainStyle } from '../../render/terrainStyle';
import { displayTerrainSettings } from '../displayBiome';
import { drawnWaterKey } from '../../render/waterRegime';
import { vectorWaterSvg, vectorRiversSvg, vectorOverlaySvg, type WaterDisplay, type VectorOverlay } from '../../ui/vectorWaterRender';
import { renderHydrology } from '../../../../rust/bridge/hydrologyRender';
import type { HydrologyOverlay } from '../../../../rust/bridge/hydrology';
import { isFantasyStyle } from '../../../../rust/bridge/fantasyPainting';
import { isResourceDiagnostic } from '../../render/displayDiagnostics';
import { resourceOverlayBody } from '../resourceLayer';
import { nativeCitiesOf } from '../nativeProducts';
import { MoatEnvelopes, moatEnvelopeKey } from '../../render/moatEnvelope';
import { cavernPathD } from '../../render/caverns';
import type { DisplayParts, Water } from './contract';
import type { MapState } from './mapState';

export class WaterProducts implements Water {
  private waterSvg = '';
  private frameSvg = '';
  private inkKey = '';
  private readonly paths = new WeakMap<TerrainData, Map<string, RecPath2D>>();
  private vectorsDirty = false;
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
    performance.mark('mu:water-2d-requested');
    this.cityWater = undefined;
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
    if (materialWater) this.cityWater = this.parts.ground.materialRivers;
    const cities = nativeCitiesOf(this.map.world!);
    const moats = new MoatEnvelopes(cities.flatMap(city => city.layouts));
    const vectorDisplay: WaterDisplay = {
      ...water,
      style: ink ? r.palette.mapStyle : materialWater ? style : 'render3d',
      material: !ink && materialWater,
      cut: moats.empty ? undefined : points => moats.courseCut(points),
      cutKey: moats.empty ? undefined : cities.map(city => moatEnvelopeKey(city.layouts)).join('|'),
    };
    const surfaceRivers = (body: string): string => {
      if (!body) return '';
      const cave = this.map.world!.terrain.caverns;
      const land = cave ? cavernPathD(cave.floor) : t.globalMinHeight < 0 ? terrainLandClip(t) : '';
      return land ? `<clipPath id="river-surface-land"><path d="${land}" clip-rule="evenodd"/></clipPath><g clip-path="url(#river-surface-land)">${body}</g>` : body;
    };
    const decor = retainedDecorOf(this.map.world!.terrain);
    let svg = decor && visible ? decorWaterSvg(decor, ink ? r.palette.mapStyle : 'render3d', water.showLakes, colors) : '';
    const ownership = styleStack(r)?.passes.find(pass => pass.id === 'water')?.inputs;
    if (this.parts.ground.ownsMaterialGround && ownership?.sea && visible && t.globalMinHeight < 0 && !isUnderdarkBiome(this.map.world!.options.biome)) {
      const outline = `M0,0H${t.width}V${t.width}H0Z${terrainLandClip(t)}`;
      if (r.ground.traits.paperMap && !ink) {
        const climate = climateOf(displayTerrainSettings(this.map.settings!, this.map.world!.mapSize));
        svg += paintedSeaReplay(t, outline, ownership.ramp, climate);
      } else {
        const sea = terrainStyle(ink ? r.palette.mapStyle : style, colors).palette.seaFill;
        svg += `<path class="water-sea" d="${outline}" fill="${sea}" fill-rule="evenodd"/>`;
      }
    }
    if (t.water && visible) {
      svg += ink || !materialWater || isFantasyStyle(style) ? vectorWaterSvg(t.water, vectorDisplay, !ink) : surfaceRivers(vectorRiversSvg(t.water, vectorDisplay));
      if (water.overlay !== 'none') svg += vectorOverlaySvg(t.water, water.overlay, t.conditioning?.delta ? { values: t.conditioning.delta, n: t.conditioning.n } : undefined);
    }
    if (t.hydrology) {
      const diagnostic = r.diagnostic !== 'none' && !r.diagnostic.startsWith('v-') && r.diagnostic !== 'elevation' && !isResourceDiagnostic(r.diagnostic) ? (r.diagnostic as HydrologyOverlay) : 'none';
      const hydrology = water.showLakes ? t.hydrology : { ...t.hydrology, lakeOffsets: t.hydrology.lakeOffsets.slice(0, 1), lakePoints: t.hydrology.lakePoints.slice(0, 0) };
      if (materialWater && !ink && !t.water && visible) {
        const riverOnly = { ...hydrology, lakeOffsets: hydrology.lakeOffsets.slice(0, 1), lakePoints: hydrology.lakePoints.subarray(0, 0) };
        svg += surfaceRivers(renderHydrology(riverOnly, 'none', true, style, false, colors));
      }
      svg += renderHydrology(hydrology, diagnostic, (ink || !materialWater) && visible, ink ? r.palette.mapStyle : 'render3d', true, colors);
    }
    if (isResourceDiagnostic(r.diagnostic)) {
      const resources = await resourceOverlayBody(this.map.world!, r, this.map.resourceSource);
      svg += resources.svg;
      if (resources.error) this.map.stats.resourcesError = resources.error;
      else delete this.map.stats.resourcesError;
    }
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
    this.vectorsDirty = false;
  }
  private async refreshVectors(): Promise<void> {
    this.vectorsDirty = false;
    const r = this.map.resolved!;
    const night = ambienceLook(r.composition.ambience).moonlight && r.composition.networks.water.look === 'natural';
    const key = `${night}|${this.waterSvg}|${this.frameSvg}`;
    if (key === this.inkKey) return;
    const terrain = this.map.native!;
    let paths = this.paths.get(terrain);
    if (!paths) this.paths.set(terrain, (paths = new Map()));
    const [water, frame] = await Promise.all([compileWaterInk(this.waterSvg, night, paths), compileWaterInk(this.frameSvg, false, paths)]);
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
    this.inkKey = key;
    this.revision++;
  }

  /** Palettes whose ink water must read above the land-use tints (atlas, topographic). */
  waterAboveLand(): boolean {
    const r = this.map.resolved;
    return !!r && cityWaterCutsLand(r);
  }
  private waterInk?: WaterInk;
  cutWater(ctx: CanvasRenderingContext2D, scale: number): void {
    if (!this.waterAboveLand() || !this.waterInk) return;
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    this.waterInk.paint(ctx, scale);
    ctx.restore();
  }

  cityWater?: Float32Array;
}
