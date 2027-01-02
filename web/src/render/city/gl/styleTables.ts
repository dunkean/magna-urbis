import { visualEffects } from '../../visualEffects';
import { courtFinish } from '../courtFinish';
import { cityPaletteLook } from '../../style/cityPalette';
import { defaultTownHatch } from '../../style/cityPalette';
import type { CityFillPlan } from '../../cityGlBuild';
/**
 * Style tables of the GPU town: the per-feature colour tables (RGBA8, straight alpha) and the list of draws for one
 * (view, level of detail, palette, layers) state. Called by renderer.ts (styleFrame, prepareSteps).
 *
 * Every value is asked of the town's look (render/city/look.ts) and written as the flat equivalent a colour table
 * can hold: the fills of an element as one source-over colour, its outline, its hatch strength; a street as the bed
 * and casing of its paint, patterns as their flat tone; a pan as its colour, with the per-pan data the shader needs
 * for what depends on the frame's scale. Two users, one fold: the live town (`state.live`) and the plan path (the
 * renderer on its own canvas), whose standing differences are rules of the look (planPath.ts).
 */
import type { Point } from '../../../../../rust/bridge/urban';
import type { CityBuildings, CityLayers, CityLod, CityPalette, CityScene, CityView } from '../model/contract';
import type { CityGlFillMesh } from '../../cityGlBuild';
import type { RenderColors } from '../../customColors';
import { MATERIALS, coverLayer, placeLayer, streetLayer } from '../../buildingMaterials';
import { mapGroundSnow } from '../../seasonPalette';
import { regionalStreetKind } from '../../roadSurfaces';
import { emphasisAlpha, roadToneAt, roadVergeTone, type RoadInk } from '../../roadStyle';
import type { RoadLook, SemanticLook } from '../../composition';
import { urbanSemanticPaint } from '../../semanticLayer';
import { caveRoof, nightRoof } from '../../cityNight';
import { layoutStreetPavements, layoutStreetPavings } from '../../roadPavement';
import { isBoardwalk } from '../../cityGround';
import { atLeast } from '../levels';
import { CANAL, REFUSED_PARCEL, blockOps, flatFill, footprintOps, gardenPaint, outlineOf, parcelOps, parcelsShown, planFrame, quayPaint, rgb, type PaintOp } from '../planLook';
import { RIM_DEVICE_MPP, SNOW_SHADE_LIGHT, buildingBody, buildingGroundSnow, roofFrame, roofPanBare, roofPanLighting, roofPanPaint, roofPansShown, snowMantle } from '../buildingLook';
import { streetBase, streetFrame, streetLook, type StreetPaint } from '../streetLook';
import { PAVED_ALPHA, planPathPan, type PlanPath } from '../planPath';
import type { RoofMode } from '../../roofMode';

export interface TownStyleState {
  view: CityView;
  roof?: RoofMode;
  lod: CityLod;
  palette: CityPalette;
  layers: CityLayers;
  buildingStyle?: 'geometric' | 'cartographic' | 'silhouette';
  buildingsVisible: boolean;
  diagnostic: 'none' | 'uses' | string;
  refusedParcels?: ReadonlySet<string>;
  /** Render background: painted building silhouettes (function tints, landmarks, dark edges). */
  painted?: boolean;
  /** Blended ground and streets (groundBlend.ts). */
  blended?: boolean;
  /** Custom display colours (road, roadEdge, track, building, buildingEdge), as in drawCity. */
  colors?: RenderColors;
  /** The live town (the compositor's layer). Absent: the plan path (the look's planPath.ts). */
  live?: CityGlLiveLook;
}
/** What the live town reads from the appearance besides the plan state. */
export interface CityGlLiveLook {
  roofSun?: import('../../roofPlaneLight').RoofSun;
  roadLook: RoadLook;
  regionalInk?: RoadInk;
  night?: boolean;
  cave?: boolean;
  urban?: { look: SemanticLook; opacity: number };
  activityGround?: boolean;
  /** Survey parcels remain visible at town overview. */ survey?: boolean;
  emphasis: number;
  /** Canal water (townWaterColour). */ waterColor?: string;
  /** Natural grounds without textured materials: roof grain, uneven snow and wall rims. */ grain?: boolean;
  /** With `grain`: the grain tiles as one texture (render/world/buildingsGrain.ts, complete), so the pans show the
   * Canvas town's grain marks (absent: flat pans). Set per frame by the owner of the texture. */ grainMarks?: WebGLTexture;
  /** Plan line width setting, CSS px (the look's planLineWidthPx gives the stroke). */ lineWidth?: number;
  /** Satellite grounds: the far raster stands for the buildings above its fade band, so the frame's scale, not its
   * level of detail, decides whether they are drawn (the look's farTownBuildingsShown). */ farTown?: boolean;
}
export const DEFAULT_LAYERS: CityLayers = { reserve: false, allocated: false, centers: false, domains: true, quarters: false, blocks: true, streets: true, enclosures: true, parcels: true, gardens: true, places: true, fronts: false, axes: false, access: false };

/** Which draws a state issues. */
export interface CityGlDraws {
  footprint: boolean;
  footprintLines: boolean;
  blocks: boolean;
  blockLines: boolean;
  parcels: boolean;
  parcelLines: boolean;
  streets: boolean;
  streetCasing: boolean;
  walls: boolean;
  wallInner: boolean;
  towers: boolean;
  buildings: boolean;
  buildingLines: boolean;
  /** Paved squares (render background): the sett pass over blocks and parcels. */
  paved?: boolean;
  courts?: boolean;
  /** The parchment hatching pass (blocks, far footprint) and the canals (live town). */
  hatch?: boolean;
  waterways?: boolean;
  yardGround?: boolean;
  activityGround?: boolean;
  detailedLines?: boolean;
}

// ---------------------------------------------------------------- colour helpers
function put(out: Uint8Array, i: number, color: string | undefined, alpha = 1): void {
  if (!color || alpha <= 0) {
    out[i * 4 + 3] = 0;
    return;
  }
  const v = rgb(color);
  out[i * 4] = (v >> 16) & 255;
  out[i * 4 + 1] = (v >> 8) & 255;
  out[i * 4 + 2] = v & 255;
  out[i * 4 + 3] = Math.round(Math.min(1, alpha) * 255);
}
/** The plan path of a state (absent for the live town): the look reads it at each rule it differs on. */
const planPathOf = (s: TownStyleState): PlanPath | undefined => (s.live ? undefined : { painted: s.buildingStyle !== 'silhouette' && !!s.painted });
// ---------------------------------------------------------------- plan
export interface CityGlPlanColors {
  fill: Uint8Array;
  line: Uint8Array;
  draws: CityGlDraws;
  /** Parchment hatching: strength per feature (A byte), or none. */ hatch?: Uint8Array;
  feather?: Uint8Array;
  /** Width and dash lengths in 1/16 CSS px. */
  edgeStyle?: Uint8Array;
}
/** Features coloured between two pauses of the resumable colour tables. */
const COLOR_STEP = 512;
/** Runs resumable colour steps to their end. */
function finish<T>(steps: Generator<void, T>): T {
  for (;;) {
    const r = steps.next();
    if (r.done) return r.value;
  }
}
function putRgba(out: Uint8Array, i: number, c: { r: number; g: number; b: number; alpha: number }): void {
  out[i * 4] = Math.round(c.r);
  out[i * 4 + 1] = Math.round(c.g);
  out[i * 4 + 2] = Math.round(c.b);
  out[i * 4 + 3] = Math.round(Math.min(1, c.alpha) * 255);
}
/** The paint operations of one element as its table entries: the fills as one source-over colour, the outline (the
 * feather of a wash is not one), the hatch strength. Returns what was written. */
function putPaintOps(tables: Omit<CityGlPlanColors, 'draws'>, feature: number, ops: readonly PaintOp[], dash = false): { filled: boolean; lined: boolean; hatched: boolean; paved: boolean } {
  const flat = flatFill(ops),
    edge = outlineOf(ops),
    hatch = tables.hatch ? ops.find(op => op.hatch) : undefined;
  const paved = !!flat && ops.some(op => op.paved && op.fill);
  if (flat) putRgba(tables.fill, feature, paved ? { ...flat, alpha: PAVED_ALPHA } : flat);
  if (edge) {
    put(tables.line, feature, edge.stroke, edge.alpha ?? 1);
    if (tables.edgeStyle) {
      const o = 4 * feature;
      tables.edgeStyle[o] = Math.round(Math.min(15, edge.widthPx ?? 1) * 16);
      if (dash) {
        tables.edgeStyle[o + 1] = 4 * 16;
        tables.edgeStyle[o + 2] = 3 * 16;
      }
    }
  }
  const feather = tables.feather && ops.find(op => op.feather);
  if (feather) put(tables.feather!, feature, feather.stroke, feather.alpha ?? 1);
  if (hatch) put(tables.hatch!, feature, defaultTownHatch.color, hatch.alpha ?? 1);
  return { filled: !!flat, lined: !!edge, hatched: !!hatch, paved };
}
/** Colours of the plan mesh (footprint, blocks, parcels, quays, canals) and the draw list. */
export const planColors = (scene: CityScene, mesh: Pick<CityGlFillMesh, 'layers' | 'featureCount'>, s: TownStyleState): CityGlPlanColors => finish(planColorsSteps(scene, mesh, s));
/** `planColors` in resumable steps (the live town layer: a few milliseconds per call between frames). */
export function* planColorsSteps(scene: CityFillPlan, mesh: Pick<CityGlFillMesh, 'layers' | 'featureCount'>, s: TownStyleState): Generator<void, CityGlPlanColors> {
  const { view, lod, layers, live } = s,
    footprint = s.buildingStyle === 'silhouette';
  const plan = planFrame({ view, lod, palette: s.palette, layers, width: live?.lineWidth ?? 0.6, night: live?.night, groundBlend: !!s.blended, roadLook: live?.roadLook, planPath: planPathOf(s) });
  const paletteLook = cityPaletteLook(s.palette);
  const semantic = live?.urban && urbanSemanticPaint(live.urban.look, live.urban.opacity, paletteLook.semanticTones);
  const bytes = mesh.featureCount * 4;
  const detailed = !!live && !paletteLook.uniformPlanEdges;
  const tables: Omit<CityGlPlanColors, 'draws'> = {
    fill: new Uint8Array(bytes),
    line: new Uint8Array(bytes),
    hatch: plan.parchment && !plan.blend ? new Uint8Array(bytes) : undefined,
    feather: detailed && plan.blend ? new Uint8Array(bytes) : undefined,
    edgeStyle: detailed ? new Uint8Array(bytes) : undefined,
  };
  const draws: CityGlDraws = {
    footprint: false,
    footprintLines: false,
    blocks: false,
    blockLines: false,
    parcels: false,
    parcelLines: false,
    streets: layers.streets,
    streetCasing: layers.streets,
    walls: layers.enclosures,
    wallInner: layers.enclosures && (lod !== 'far' || !!paletteLook.stoneWall),
    towers: layers.enclosures && (lod !== 'far' || !!paletteLook.stoneWall),
    // On satellite grounds the frame's scale decides (frame.ts, farTownBuildingsShown): the tables allow them. Flat
    // footprints show in every view, except on the plan path (planPath.ts).
    buildings: s.buildingsVisible && (footprint || !!live?.farTown || !!paletteLook.planRoofsAtOverview || atLeast(lod, 'near')) && ((footprint && !!live) || view === 'buildings' || view === 'roles'),
    buildingLines: false,
  };
  draws.buildingLines = draws.buildings;
  const done = (): CityGlPlanColors => ({ ...tables, draws });
  if (layers.streets && mesh.layers.quays)
    (scene.quays ?? []).forEach((q, i) => {
      const f = mesh.layers.quays.features[0] + i,
        paint = quayPaint(plan, q.kind, q.material);
      put(tables.fill, f, paint?.fill, paint?.fillAlpha ?? 0);
      put(tables.line, f, paint?.line, paint?.lineAlpha ?? 0);
    });
  // The canals over the town ground, with their bridges and lock gates (the plan path leaves them to its Canvas overlay).
  if (live && layers.waterways !== false && (layers.streets || layers.waterways) && mesh.layers.waterways) {
    const w = mesh.layers.waterways,
      b = mesh.layers.waterwayBridges;
    for (let f = w.features[0]; f < w.features[1]; f++) put(tables.fill, f, live.waterColor ?? CANAL.water);
    if (b)
      for (let f = b.features[0]; f < b.features[1]; f++) {
        put(tables.fill, f, CANAL.bridge);
        put(tables.line, f, CANAL.bridgeEdge);
      }
    draws.waterways = w.features[1] > w.features[0] || (!!b && b.features[1] > b.features[0]);
  }
  const yards = mesh.layers.yards;
  if (yards && live && layers.lotEnclosures !== false && !paletteLook.bareYards && lod !== 'far') {
    for (let i = yards.features[0]; i < yards.features[1]; i++) {
      if ((i + 1) % COLOR_STEP === 0) yield;
      put(tables.fill, i, paletteLook.monochrome ? '#d6c9a5' : '#b6ad84', 0.1);
    }
    draws.yardGround = true;
  }
  const sites = mesh.layers.activityGround;
  if (sites && live?.activityGround && lod !== 'far' && s.diagnostic === 'none') {
    for (const [i, site] of (scene.activityGround ?? []).entries()) {
      if ((i + 1) % COLOR_STEP === 0) yield;
      put(tables.fill, sites.features[0] + i, site.fill, site.stroke ? 0.85 : 1);
      put(tables.line, sites.features[0] + i, site.stroke);
    }
    draws.activityGround = true;
  }
  if (lod === 'far') {
    const f0 = mesh.layers.footprint.features[0];
    for (let i = 0; i < scene.footprint.length; i++) {
      if ((i + 1) % COLOR_STEP === 0) yield;
      const r = putPaintOps(tables, f0 + i, footprintOps(plan));
      draws.footprint ||= r.filled;
      draws.footprintLines ||= r.lined;
      draws.hatch ||= r.hatched;
    }
    if (!semantic) return done();
  }
  const b0 = mesh.layers.blocks.features[0];
  // Parchment's blocks paint the town floor. Keep the same base wash even in a coarse drape tile.
  const townFloor = lod === 'far' && !footprint && live && paletteLook.farBlockWash ? { ...plan, lod: 'mid' as const, layers: { ...plan.layers, planLines: false } } : undefined;
  for (let i = 0; i < scene.blocks.length; i++) {
    if ((i + 1) % COLOR_STEP === 0) yield;
    const b = scene.blocks[i],
      ops = lod === 'far' && !townFloor ? undefined : blockOps(townFloor ?? plan, b, scene.enclosureProfiles?.[b.layout]?.hideLotLines),
      tint = semantic?.(b);
    if (!ops && !tint) continue;
    const paint = ops ?? [];
    if (tint?.alpha) paint.push({ fill: tint.fill, alpha: tint.alpha });
    if (tint && live!.urban!.look === 'outlines' && s.layers.planLines !== false) paint.push({ stroke: tint.line, alpha: tint.lineAlpha, widthPx: tint.widthPx });
    const dashed = detailed && !plan.blend && lod === 'close' && b.kind.startsWith('reserve');
    const r = putPaintOps(tables, b0 + i, paint, dashed);
    draws.detailedLines ||= r.lined && (dashed || (outlineOf(paint)?.widthPx ?? 0) > 1);
    draws.blocks ||= r.filled;
    draws.blockLines ||= r.lined;
    draws.hatch ||= r.hatched;
    draws.paved ||= r.paved;
  }
  const p0 = mesh.layers.parcels.features[0];
  const showParcels = parcelsShown(plan) || (live?.survey && lod === 'mid' && parcelsShown({ ...plan, lod: 'near' }));
  // The tilted view draws the actual roofs in the volume layer. Its ground
  // tiles can therefore have buildingsVisible=false even with houses on.
  const courts = live && !live.cave && paletteLook.naturalMaterials && lod === 'close' && view === 'buildings' && visualEffects(s.roof).courts && s.diagnostic === 'none' && (s.buildingsVisible || live.activityGround);
  if (showParcels || courts)
    for (let i = 0; i < scene.parcels.length; i++) {
      if ((i + 1) % COLOR_STEP === 0) yield;
      const p = scene.parcels[i],
        ops = showParcels && parcelOps(live?.survey && lod === 'mid' ? { ...plan, lod: 'close' } : plan, p, scene.enclosureProfiles?.[p.layout]?.hideLotLines);
      const finish = courts && courtFinish(p);
      if (finish) {
        // The flat pass skips zero alpha. Preserve the plan's outlines
        // while replacing any reserve tint beneath a built landmark.
        const index = (p0 + i) * 4;
        tables.fill[index + 2] = live?.night ? 255 : 0;
        tables.fill[index] = finish === 'slabs' ? 2 : 1;
        draws.courts = true;
      }
      if (!ops) continue;
      const dashed = detailed && !plan.blend && lod === 'close' && p.use === 'reserve';
      const r = putPaintOps(tables, p0 + i, finish ? ops.map(op => ({ ...op, fill: undefined })) : ops, dashed);
      draws.detailedLines ||= r.lined && (dashed || (outlineOf(ops)?.widthPx ?? 0) > 1);
      draws.parcels ||= r.filled;
      draws.parcelLines ||= r.lined;
      draws.paved ||= r.paved;
    }
  if (layers.parcelOverlay !== false && layers.planLines !== false && atLeast(lod, 'near') && s.refusedParcels?.size)
    scene.parcels.forEach((p, i) => {
      if (p.id && s.refusedParcels!.has(p.id)) {
        putPaintOps(tables, p0 + i, [REFUSED_PARCEL]);
        draws.parcelLines = true;
        draws.detailedLines ||= detailed;
      }
    });
  return done();
}
/** Colours of the readable garden strokes (feature 0: paths, 1: beds), the look's `gardenPaint`, and their key. */
export function gardenColors(s: TownStyleState): { table: Uint8Array; key: string } {
  const plan = planFrame({ view: s.view, lod: s.lod, palette: s.palette, layers: s.layers, width: s.live?.lineWidth ?? 0.6, night: s.live?.night, groundBlend: !!s.blended, roadLook: s.live?.roadLook, planPath: planPathOf(s) }),
    paint = gardenPaint(plan),
    table = new Uint8Array(8);
  put(table, 0, paint.path);
  put(table, 1, paint.bed);
  return { table, key: `${paint.path}|${paint.bed}` };
}
// ---------------------------------------------------------------- buildings
/** The live town on natural grounds: per pan, R = grain family (1 + COVER_GRAINS index, 0 none), G = grain gain (grainGain,
 * 0 where the Canvas town lays no grain), B = uneven snow strength of a snow patch, A = flags (1: shaded snow,
 * 2: masonry wall rim); and the rim colour of those rims (drawn as the wall top below .55 device m/px). `lay`: how the
 * Canvas town lays the grain tile on the pan (coverGrainPattern): RG = downslope direction over 2π, BA = building age
 * (the tile shift GRAIN_SHIFT · age), both 16-bit. */
export interface CityGlRoofGrain {
  grain: Uint8Array;
  rim: Uint8Array;
  lay: Uint8Array;
}
/** Writes a value in [0, 1) as 16 bits at `o` (high byte first). */
function put16(out: Uint8Array, o: number, value: number): void {
  const v = Math.max(0, Math.min(65535, Math.round(value * 65535)));
  out[o] = v >> 8;
  out[o + 1] = v & 255;
}
/** Colours of the building mesh (feature = item index, then one per roof pan, then one cast shadow per item). */
export const buildingColors = (buildings: CityBuildings | undefined, s: TownStyleState): { fill: Uint8Array; line: Uint8Array; roofGrain?: CityGlRoofGrain } => finish(buildingColorsSteps(buildings, s));
/** `buildingColors` in resumable steps: bodies, roof pans and cast shadows as the look paints them. On a natural ground
 * (and `live.grain`) also the per-pan data the shader needs for what depends on the frame's scale: the grain family
 * and gain, the snow mantle of a patch, the wall-rim colour (CityGlRoofGrain). */
export function* buildingColorsSteps(buildings: CityBuildings | undefined, s: TownStyleState): Generator<void, { fill: Uint8Array; line: Uint8Array; roofGrain?: CityGlRoofGrain }> {
  const items = buildings?.items ?? [],
    roofs = buildings?.roofs,
    count = Math.max(1, items.length + (roofs ? roofs.shapes.length + items.length : 0));
  const fill = new Uint8Array(count * 4),
    line = new Uint8Array(count * 4),
    footprint = s.buildingStyle === 'silhouette';
  const planPath = planPathOf(s),
    body = { view: s.view, palette: s.palette, footprint, diagnostic: s.diagnostic, colors: s.colors, planPath },
    bodies: string[] = [];
  for (let i = 0; i < items.length; i++) {
    if ((i + 1) % COLOR_STEP === 0) yield;
    const paint = buildingBody(body, items[i], !!roofs && s.roof !== 'minimal');
    const ownColor = s.diagnostic === 'none' && s.view !== 'roles' && !s.colors?.building;
    const fillColor = ownColor && s.live?.cave ? caveRoof(paint.fill) : ownColor && s.live?.night ? nightRoof(paint.fill, !!cityPaletteLook(s.palette).engravedPlan) : paint.fill;
    put(fill, i, fillColor);
    put(line, i, paint.stroke, paint.strokeAlpha);
    bodies.push(paint.fill);
  }
  // Pans and shadows show in the buildings view only (the look's roofPansShown); their features stay hidden otherwise.
  if (s.roof === 'minimal' || !roofs || !roofPansShown({ view: s.view, footprint, diagnostic: s.diagnostic, planPath })) return { fill, line };
  if (planPath) {
    // The plan path's own pan rule (the look's planPathPan).
    for (let k = 0; k < roofs.shapes.length; k++) {
      if ((k + 1) % COLOR_STEP === 0) yield;
      const pan = planPathPan(body, items[roofs.owner[k]], roofs, k, bodies[roofs.owner[k]]);
      put(fill, items.length + k, pan.color);
      put(line, items.length + k, pan.edge, roofs.patch?.[k] ? 0 : pan.edgeAlpha);
    }
    for (let i = 0; i < items.length; i++) put(fill, items.length + roofs.shapes.length + i, '#000000', 1);
    return { fill, line };
  }
  // The pan as a roof, and as the wall top where a rim shows (the frame's device scale decides, in the shader).
  const state = { palette: s.palette, diagnostic: s.diagnostic, colors: s.colors, dpr: 1, night: s.live?.night, cave: s.live?.cave, rendered: s.live?.roadLook === 'rendered', sun: s.live?.roofSun },
    f = roofFrame({ ...state, mpp: 2 * RIM_DEVICE_MPP }),
    rimmed = roofFrame({ ...state, mpp: RIM_DEVICE_MPP });
  const out = (f.natural || f.painted) && s.roof !== 'flat' && s.live?.grain ? { grain: new Uint8Array(count * 4), rim: new Uint8Array(count * 4), lay: new Uint8Array(count * 4) } : undefined;
  for (let k = 0; k < roofs.shapes.length; k++) {
    if ((k + 1) % COLOR_STEP === 0) yield;
    const item = items[roofs.owner[k]],
      feature = items.length + k;
    if (!item) continue;
    const ground = buildingGroundSnow(item);
    // Without snow on the ground a snow patch repeats the pan under it.
    if (roofs.patch?.[k] && !ground) continue;
    const lighting = roofPanLighting(f, item, roofs, k);
    const pan = roofPanPaint(f, item, roofs, k, ground, lighting);
    put(fill, feature, pan.color);
    put(line, feature, f.edge.color, roofs.snow?.[k] || roofs.patch?.[k] ? 0 : f.edge.alpha);
    if (!out) continue;
    const o = feature * 4,
      snowed = !!(lighting.snow && ground);
    if (!snowed && roofPanBare(roofs, k, ground) && roofs.grain?.[k]) {
      out.grain[o] = roofs.grain[k];
      out.grain[o + 1] = Math.round(Math.max(0, Math.min(1, pan.gain)) * 255);
    }
    if (snowed && roofs.patch?.[k]) {
      out.grain[o + 2] = Math.max(1, Math.round(snowMantle(lighting.snow, ground) * 255));
      if (lighting.light < SNOW_SHADE_LIGHT) out.grain[o + 3] |= 1;
    }
    if (out.grain[o] || out.grain[o + 2]) {
      const turn = (roofs.dir[k] ?? 0) / (2 * Math.PI);
      put16(out.lay, o, turn - Math.floor(turn));
      put16(out.lay, o + 2, Math.max(0, Math.min(1, item.age ?? 0.5)));
    }
    const rim = rimmed.rims ? roofPanPaint(rimmed, item, roofs, k, ground, lighting) : undefined;
    if (rim?.wallRim) {
      out.grain[o + 3] |= 2;
      put(out.rim, feature, rim.color);
    }
  }
  for (let i = 0; i < items.length; i++) put(fill, items.length + roofs.shapes.length + i, '#000000', 1);
  return { fill, line, roofGrain: out };
}
// ---------------------------------------------------------------- streets
/** A street paint as one colour: a colour as it is; the ground-textured road paint as the road tone of the ground at
 * `at` (the paved tone for an asphalt street); a material as the colour that stands for it; no grain. */
function flatStreetPaint(paint: StreetPaint, at: Point): string | undefined {
  if (typeof paint === 'string') return paint;
  if ('grain' in paint || 'traffic' in paint) return undefined;
  if ('material' in paint) return paint.fallback;
  return paint.verge ? roadVergeTone() : roadToneAt(at.x, at.y, paint.road, paint.style);
}
/** Street colours: outer = casing, inner = fill (feature = street index): the bed and the casing (shoulder, soft edge
 * or ink casing) of the look's street paint at one pixel per metre, without its marks. */
export const streetColors = (scene: CityScene, palette: CityPalette, blended = false, custom?: RenderColors, live?: CityGlLiveLook): { outer: Uint8Array; inner: Uint8Array } => finish(streetColorsSteps(scene, palette, blended, custom, live));
/** `streetColors` in resumable steps. */
export function* streetColorsSteps(scene: CityScene, palette: CityPalette, blended = false, custom?: RenderColors, live?: CityGlLiveLook, indices?: readonly number[]): Generator<void, { outer: Uint8Array; inner: Uint8Array }> {
  const n = Math.max(1, indices?.length ?? scene.streets.length),
    outer = new Uint8Array(n * 4),
    inner = new Uint8Array(n * 4);
  const frame = streetFrame({ lod: 'near', palette, mpp: 1, layers: { roadSurface: false }, night: live?.night, paintNight: live?.night, roadLook: live?.roadLook, roadEmphasis: live?.emphasis ?? 1, groundBlend: blended, colors: custom, paintColors: custom });
  for (let i = 0; i < (indices?.length ?? scene.streets.length); i++) {
    if ((i + 1) % COLOR_STEP === 0) yield;
    const s = scene.streets[indices?.[i] ?? i],
      layout = scene.layouts[s.layout],
      path = s.street.path,
      mid = path[path.length >> 1] ?? { x: 0, y: 0 };
    const region = regionalStreetKind(s.role, s.rank);
    if (region && live?.regionalInk && (live.roadLook === 'ink' || region === 'track')) {
      if (region === 'track') put(inner, i, live.regionalInk.track, 0.8 * live.regionalInk.trackAlpha * emphasisAlpha(live.emphasis));
      else {
        put(outer, i, live.regionalInk.edge, Math.min(1, emphasisAlpha(live.emphasis)));
        put(inner, i, live.regionalInk.fill);
      }
      continue;
    }
    const base = streetBase(streetLook(frame, s, { pavement: layoutStreetPavements(layout)?.[s.index], paving: layoutStreetPavings(layout)?.[s.index], population: layout?.programme?.population }));
    put(outer, i, base.casing && flatStreetPaint(base.casing.paint, mid), base.casing?.alpha ?? 1);
    put(inner, i, base.fill && flatStreetPaint(base.fill.paint, mid), base.fill?.alpha ?? 1);
  }
  return { outer, inner };
}
export const rgba01 = (color: string, alpha = 1): [number, number, number, number] => {
  const v = rgb(color);
  return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255, alpha];
};

// ---------------------------------------------------------------- textured materials
// Per-feature material tables (RGBA8, same layout as the colour tables): R = layer + 1 (0: none, keep the flat colour),
// G = roof downslope angle (0..255 → 0..2π) or street direction; B = brightness × 128, A = roof tint flag.
const matPut = (out: Uint8Array, i: number, layer: number, g: number, bright: number, roof = false): void => {
  out[i * 4] = layer < 0 ? 0 : layer + 1;
  out[i * 4 + 1] = g;
  out[i * 4 + 2] = Math.max(0, Math.min(255, Math.round(bright * 128)));
  out[i * 4 + 3] = roof ? 255 : 0;
};
/** Roof pans keep their flat tint; the shader recentres texture detail around its mean. */
export function roofMaterialTable(buildings: CityBuildings | undefined, s: TownStyleState): Uint8Array {
  const items = buildings?.items ?? [],
    roofs = buildings?.roofs,
    n = items.length + (roofs ? roofs.shapes.length + items.length : 0),
    out = new Uint8Array(Math.max(1, n) * 4);
  if (!roofs || s.view === 'roles' || s.diagnostic === 'uses' || !!cityPaletteLook(s.palette).monochrome) return out;
  for (let k = 0; k < roofs.shapes.length; k++) {
    const b = items[roofs.owner[k]],
      snow = roofs.snow?.[k] && mapGroundSnow(b.snowAltitude ?? b.building.ground_z_m);
    const layer = snow ? -1 : coverLayer(roofs.cover[k]);
    if (layer < 0) continue;
    matPut(out, items.length + k, layer, Math.round((((roofs.dir[k] ?? 0) / (2 * Math.PI) + 1) % 1) * 255), 1, true);
  }
  return out;
}
/** Plan fills drawn textured: plazas (place / market blocks and parcels). */
export function planMaterialTable(scene: CityFillPlan, mesh: Pick<CityGlFillMesh, 'layers' | 'featureCount'>): Uint8Array {
  const out = new Uint8Array(mesh.featureCount * 4),
    layer = placeLayer();
  const b0 = mesh.layers.blocks.features[0],
    p0 = mesh.layers.parcels.features[0];
  scene.blocks.forEach((b, i) => {
    if (b.kind === 'place') matPut(out, b0 + i, layer, 0, 1);
  });
  scene.parcels.forEach((p, i) => {
    if (p.use === 'place' || p.use === 'market') matPut(out, p0 + i, layer, 0, 1);
  });
  return out;
}
/** Street surfaces by role and rank; planks (timber decks) run along the street. */
export function streetMaterialTable(scene: CityScene, indices?: readonly number[]): Uint8Array {
  const out = new Uint8Array(Math.max(1, indices?.length ?? scene.streets.length) * 4);
  // Narrow bridges are timber decks (planks along the span); wider ones are stone paving.
  for (let i = 0; i < (indices?.length ?? scene.streets.length); i++) {
    const st = scene.streets[indices?.[i] ?? i];
    const planks = isBoardwalk(st.role) || (st.role === 'bridge' && st.width < 4),
      layer = planks ? MATERIALS.road.bridge_timber : streetLayer(st.role, st.rank);
    matPut(out, i, layer, planks ? 1 : 0, 1);
  }
  return out;
}
