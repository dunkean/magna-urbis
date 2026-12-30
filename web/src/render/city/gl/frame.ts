/**
 * One frame of the GPU town: binds the target, marks the drawn water in the stencil, then draws the plan fills and
 * outlines, quays, wall grounds, streets, lot enclosures, walls and towers, canals, buildings with their shadows and
 * roof pans, and the selection — the order of the Canvas town (canvas/town.ts). Called by renderer.ts with its
 * retained state (`GpuTown`) and the style of the frame's state; it creates nothing and keeps nothing. Widths,
 * thresholds and inks are the look's (render/city/look.ts). One function on purpose: the draw order of a frame reads
 * top to bottom.
 */
import { cityPaletteLook, defaultTownHatch } from '../../style/cityPalette';
import type { CityLayers, CityPalette } from '../model/contract';
import type { Point } from '../../../../../rust/bridge/urban';
import type { CityLod } from '../model/contract';
import { visibleFillRanges, visibleRanges } from '../../cityGlBuild';
import { MID_SCALE, MINOR_ROAD_SCALE, roadDetailShare } from '../../lod';
import { lookRoadWidth } from '../../roadStyle';
import { regionalRoadEdge, regionalRoadFill } from '../../roadSurfaces';
import { BLEND_ROAD_PX } from '../../groundBlend';
import { CITY_LOD_LIMITS, CITY_LOD_OFF } from '../levels';
import { rgba01, type CityGlDraws } from './styleTables';
import { ENCLOSURE_MID_WIDTH, enclosureFade, enclosureJambRank } from '../planLook';
import { MILL_MARKS, castShadowTint } from '../buildingLook';
import { lineCoverage, paintedGroundShadow, type PlanPath } from '../planPath';
import { GRAIN_SHIFT, PAN_EDGE, RIM_DEVICE_MPP, SELECTION, SNOW_SHIFT, WALL_CORE, buildingEdgePx, canalBridgeEdgePx, farTownBuildingsShown, planLineWidthPx, streetEdgePx, streetMaxRank, wallLook, wallMinPx, type StreetMode } from '../look';
import { groundRoadLook } from '../../composition';
import { streetInk } from '../streetLook';
import { COVER_GRAIN_PX_M, COVER_GRAIN_TILE, coverGrainFrame } from '../../buildingMaterials';
import { RUIN_INK, RUIN_PAPER } from '../../cityRuins';
import { MATERIALS } from '../../buildingMaterials';
import { type CityGlWalls } from '../../cityWalls';
// walls hook (cityWalls.ts)
import { streetUsesAlbedo, CityGlDrawOptions, CityGlFrame } from './contract';
import { WATER_BIT } from './shaders';
import { Program } from './programs';
import { FillPack, FillPages, StrokePack } from './packs';
import type { TownDiagnostics } from './diagnostics';
import { TERRACE_PAVING, TERRACE_WALL } from '../../cityMassing';
import { vectorDrawTiming } from '../../style/trace';

const materialExtents = new Float32Array(32).fill(2);
const materialMeans = new Float32Array(32).fill(0.5);
MATERIALS.layers.forEach((layer, i) => {
  materialExtents[i] = layer.extent_m;
  materialMeans[i] = (layer.mean_rgb[0] * 0.3 + layer.mean_rgb[1] * 0.59 + layer.mean_rgb[2] * 0.11) / 255;
});

/** The retained GPU state a frame draws from (renderer.ts owns and replaces it). */
export interface GpuTown {
  gl: WebGL2RenderingContext;
  fillP: Program;
  strokeP: Program;
  discP: Program;
  pavedP: Program;
  tfillP: Program;
  texturedP: Program;
  waterP: Program;
  /** The fills as spatial pages (gl/pages.ts): each pass draws the pages in view one after the other. */
  plan: FillPages<unknown>;
  built: FillPages<unknown> | undefined;
  streets: StrokePack | undefined;
  walls: StrokePack | undefined;
  selection: StrokePack | undefined;
  yards: { runs: StrokePack; jambs: StrokePack } | undefined;
  towers: { vao: WebGLVertexArrayObject; count: number } | undefined;
  water: { vao: WebGLVertexArrayObject; count: number } | undefined;
  wallGl: CityGlWalls;
  origin: Point;
  extent: CityGlDrawOptions['viewport'];
  snowAltitude?: number;
  /** First street stroke that is a crossing. */ streetCrossings: number;
  /** The street strokes are the road surface (square covered ends), not round-capped strokes. */ streetSurface: boolean;
  albedoTex: WebGLTexture | undefined;
  roadBeds?: { texture: WebGLTexture; inverseSize: number; layers: Int32Array };
  buildingMarks?: { pack: StrokePack; shadows: number; ridges: number };
  diagnostic?: TownDiagnostics;
  towerColors: [string, string];
}
/** What the state of a frame draws (renderer.ts styleFrame). */
interface TownFrameStyle {
  palette: CityPalette;
  layers: CityLayers;
  footprint: boolean;
  painted: boolean;
  softStreets: boolean;
  textured: boolean;
  d: CityGlDraws;
  /** Readable garden strokes shown in this frame (renderer.ts gardensOf). */
  gardens?: StrokePack;
}
/** Draws the town of `o` at level `lod`; counts its draws in `frame`. */
export function drawTownFrame(town: GpuTown, o: CityGlDrawOptions, lod: CityLod, style: TownFrameStyle, frame: CityGlFrame): void {
  const { gl, fillP, strokeP, discP, pavedP, tfillP, texturedP, waterP, plan, built, streets, walls, selection, yards, towers, water, wallGl, origin, extent, snowAltitude, streetCrossings, streetSurface, albedoTex, roadBeds, buildingMarks, diagnostic, towerColors } = town,
    mpp = o.metresPerPixel;
  // Without the live look the frame is the plan path of the look (render/city/planPath.ts).
  const planPath: PlanPath | undefined = o.live ? undefined : { painted: style.painted };
  const target = o.target,
    W = target ? target.width : gl.drawingBufferWidth,
    H = target ? target.height : gl.drawingBufferHeight;
  if (target) {
    // Shared context: the frame's target and every state this draw relies on; nothing cleared (the owner's target).
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.STENCIL_TEST);
    gl.colorMask(true, true, true, true);
    gl.stencilMask(0xff);
    gl.blendEquation(gl.FUNC_ADD);
    gl.viewport(0, 0, W, H);
  } else {
    gl.viewport(0, 0, W, H);
    const c = o.clear ?? [0, 0, 0, 0];
    gl.clearColor(c[0] * c[3], c[1] * c[3], c[2] * c[3], c[3]);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }
  const { palette, layers, footprint, painted, softStreets, textured, d, gardens } = style;
  const roofEdges = o.roofEdges !== false;
  const v = o.viewport,
    sx = 2 / (v.maxX - v.minX),
    sy = -2 / (v.maxY - v.minY);
  const view = [sx, sy, -1 - (v.minX - origin.x) * sx, 1 - (v.minY - origin.y) * sy];
  const devPx = (v.maxX - v.minX) / Math.max(1, W);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.disable(gl.DEPTH_TEST);
  // The drawn rivers above the town ground and streets: their capsules mark the stencil (WATER_BIT); blocks,
  // parcels and non-crossing streets are drawn only off it, so the river shows through, bridges and fords over it.
  const wet = !o.waterwaysOnly && !o.overviewTile && !!water && water.count > 0;
  if (wet) {
    const timing = vectorDrawTiming.begin?.(gl, 'Town river mask');
    gl.enable(gl.STENCIL_TEST);
    gl.stencilMask(0xff);
    gl.clearStencil(0);
    if (!target?.freshGroup) gl.clear(gl.STENCIL_BUFFER_BIT);
    gl.stencilFunc(gl.ALWAYS, WATER_BIT, WATER_BIT);
    gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
    gl.stencilMask(WATER_BIT);
    gl.colorMask(false, false, false, false);
    gl.useProgram(waterP.program);
    gl.uniform4fv(waterP.u.uView, view);
    gl.uniform2f(waterP.u.uOrigin, origin.x, origin.y);
    gl.bindVertexArray(water!.vao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, water!.count);
    frame.drawCalls++;
    frame.instances += water!.count;
    gl.colorMask(true, true, true, true);
    gl.stencilMask(0xff);
    gl.disable(gl.STENCIL_TEST);
    if (timing) vectorDrawTiming.end?.();
  }
  /** Draws only off the drawn water (no-op without it). */
  const dry = (on: boolean): void => {
    if (!wet) return;
    if (!on) {
      gl.disable(gl.STENCIL_TEST);
      return;
    }
    gl.enable(gl.STENCIL_TEST);
    gl.stencilFunc(gl.EQUAL, 0, WATER_BIT);
    gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
  };
  gl.activeTexture(gl.TEXTURE0);
  // Binds a material table (unit 1) and the albedo array (unit 2) to a textured program.
  const useTextured = (prog: Program, mats: WebGLTexture | undefined, only: boolean): void => {
    gl.useProgram(prog.program);
    gl.uniform4fv(prog.u.uView, view);
    gl.uniform1i(prog.u.uColors, 0);
    gl.uniform1i(prog.u.uMats, 1);
    gl.uniform1i(prog.u.uAlbedo, 2);
    gl.uniform1fv(prog.u['uExt[0]'], materialExtents);
    gl.uniform1i(prog.u.uOnly, only ? 1 : 0);
    if (prog === tfillP) gl.uniform1fv(prog.u['uMean[0]'], materialMeans);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, mats ?? null);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, albedoTex ?? null);
    gl.activeTexture(gl.TEXTURE0);
  };

  // Fills and outlines.
  gl.useProgram(fillP.program);
  gl.uniform4fv(fillP.u.uView, view);
  gl.uniform1i(fillP.u.uColors, 0);
  gl.uniform4f(fillP.u.uTint, 0, 0, 0, 0);
  gl.uniform1f(fillP.u.uRuinSpacing, 0);
  gl.uniform4f(fillP.u.uHatch, 0, 0, 0, 0);
  gl.uniform1f(fillP.u.uLineAlpha, 0);
  gl.uniform1i(fillP.u.uRoofGrain, 0);
  gl.uniform1i(fillP.u.uGrainMarks, 0);
  // Units of their own: samplers of different types may not share a unit, even unsampled.
  gl.uniform1i(fillP.u.uGrainLay, 5);
  gl.uniform1i(fillP.u.uCoverGrain, 6);
  // The live town: a GL line is one device pixel; the look's strokes are thinner (CSS px), drawn with coverage.
  // Building edges under roof pans show their outer half only. Factor = stroke width in device pixels.
  const dpr = mpp / Math.max(devPx, 1e-9),
    hasPans = !footprint && !!built?.counts.roofs?.triangles;
  const paletteLook = cityPaletteLook(palette),
    parchment = !!paletteLook.engravedPlan;
  const strokePx = (layer: string): number =>
    layer === 'blocks' || layer === 'parcels'
      ? planLineWidthPx(o.live?.lineWidth ?? 0.6)
      : layer === 'roofs'
        ? (paletteLook.roofInk ?? (parchment ? PAN_EDGE.parchment : PAN_EDGE.plan)).widthPx
        : layer === 'buildings'
          ? buildingEdgePx(false, parchment) * (hasPans ? 0.5 : 1)
          : layer === 'buildingFootprints'
            ? buildingEdgePx(true, parchment)
            : layer === 'waterwayBridges'
              ? canalBridgeEdgePx(mpp)
              : 1;
  /** Live parchment hatching over a plan layer (drawCitySteps hatchPattern, world-anchored 7 px lines). */
  const inView = (b: readonly number[]): boolean => !(b[0] > v.maxX || b[2] < v.minX || b[1] > v.maxY || b[3] < v.minY);
  const hatch = (layer: string): void => {
    if (!d.hatch || !plan?.counts[layer]?.triangles) return;
    const [r, g, b] = rgba01(defaultTownHatch.color);
    gl.uniform4f(fillP.u.uHatch, defaultTownHatch.periodPx * mpp, defaultTownHatch.widthPx * mpp, devPx, defaultTownHatch.alpha);
    gl.uniform3f(fillP.u.uHatchColor, r, g, b);
    for (const page of plan.pages) {
      const pack = page.pack,
        l = pack.mesh.layers[layer];
      if (!pack.hatch || !l?.triangles.count || !inView(page.box)) continue;
      gl.bindTexture(gl.TEXTURE_2D, pack.hatch);
      gl.bindVertexArray(pack.tri);
      const ranges = visibleFillRanges(l.chunks, v).triangles;
      for (let i = 0; i < ranges.length; i += 2) {
        const count = ranges[i + 1];
        gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, ranges[i] * 4);
        frame.drawCalls++;
        frame.triangles += count / 3;
      }
    }
    gl.uniform4f(fillP.u.uHatch, 0, 0, 0, 0);
  };
  function outlineStrokes(pages: FillPages<unknown> | undefined, layer: string, width: number, feather = false): void {
    if (!pages?.counts[layer]?.lines) return;
    const u = strokeP.u;
    gl.useProgram(strokeP.program);
    gl.uniform4fv(u.uView, view);
    gl.uniform1i(u.uColors, 0);
    gl.uniform1i(u.uEdgeStyle, 1);
    gl.uniform1i(u.uRoadBeds, 7);
    gl.uniform1f(u.uMpp, mpp);
    gl.uniform1f(u.uDevPx, devPx);
    gl.uniform1f(u.uFade, 1);
    gl.uniform1f(u.uOutlineWidth, Math.max(0.01, width));
    gl.uniform1f(u.uMinPxScale, 1);
    gl.uniform1f(u.uInnerScale, 1);
    gl.uniform4f(u.uOverride, 0, 0, 0, 0);
    gl.uniform1i(u.uPass, 1);
    gl.uniform1i(u.uMaxRank, 15);
    gl.uniform1i(u.uTownStreet, 0);
    gl.uniform1i(u.uStreetDetail, 0);
    gl.uniform2f(u.uFeatureDash, 0, 0);
    gl.uniform2f(u.uUnion, 0, 0);
    gl.uniform1i(u.uRoadFeather, 0);
    gl.uniform1i(u.uBridgeDeck, 0);
    for (const page of pages.pages) {
      const pack = page.pack,
        l = pack.mesh.layers[layer],
        table = feather ? pack.feather : pack.edge;
      if (!pack.outlines || !table || !l?.lines.count || !inView(page.box)) continue;
      const edgeStyle = feather ? null : pack.edgeStyle;
      gl.uniform1i(u.uOutlineStyle, edgeStyle ? 1 : 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, edgeStyle);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, table);
      const ranges = visibleFillRanges(l.chunks, v).lines;
      for (let i = 0; i < ranges.length; i += 2) {
        const count = ranges[i + 1] / 2;
        pack.outlines.bind(ranges[i] / 2);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
        frame.drawCalls++;
        frame.instances += count;
      }
    }
    gl.uniform1f(u.uOutlineWidth, 0);
    gl.useProgram(fillP.program);
  }
  /** A layer of every page in view; `bind`: the page's own extra tables (other units, unit 0 left active). */
  const fills = (pages: FillPages<unknown> | undefined, layer: string, lines: boolean, bind?: (pack: FillPack) => void): void => {
    const c = pages?.counts[layer];
    if (!pages || !c || !(lines ? c.lines : c.triangles)) return;
    if (lines && o.live && !paletteLook.hairlineOutlines && (strokePx(layer) * dpr > 1.001 || (pages === plan && d.detailedLines && (layer === 'blocks' || layer === 'parcels'))) && pages.pages.some(p => p.pack.outlines)) {
      outlineStrokes(pages, layer, strokePx(layer));
      return;
    }
    if (lines) gl.uniform1f(fillP.u.uLineAlpha, lineCoverage(strokePx(layer), dpr, planPath));
    for (const page of pages.pages) {
      const pack = page.pack,
        l = pack.mesh.layers[layer];
      if (!l || !(lines ? l.lines : l.triangles).count || !inView(page.box)) continue;
      bind?.(pack);
      gl.bindTexture(gl.TEXTURE_2D, lines ? pack.edge : pack.fill);
      gl.bindVertexArray(lines ? pack.line : pack.tri);
      // Only the grid chunks in view (consecutive ones merged into one call).
      const ranges = visibleFillRanges(l.chunks, v)[lines ? 'lines' : 'triangles'];
      for (let i = 0; i < ranges.length; i += 2) {
        const count = ranges[i + 1];
        gl.drawElements(lines ? gl.LINES : gl.TRIANGLES, count, gl.UNSIGNED_INT, ranges[i] * 4);
        frame.drawCalls++;
        if (!lines) frame.triangles += count / 3;
      }
    }
    if (lines) gl.uniform1f(fillP.u.uLineAlpha, 0);
  };
  const drawWaterways = (): void => {
    if (!d.waterways) return;
    gl.useProgram(fillP.program);
    fills(plan, 'waterways', false);
    fills(plan, 'waterwayBridges', false);
    fills(plan, 'waterwayBridges', true);
  };
  if (o.waterwaysOnly) {
    drawWaterways();
    gl.bindVertexArray(null);
    return;
  }
  if (o.overviewTile) {
    // At overview the eaves and cast shadows remain visible after mip filtering.
    if (built) {
      // The raster stands for the houses at overview: it carries the look's own shadows, solar or fixed, or none.
      if (typeof o.houseShadows === 'function') {
        o.houseShadows(o.viewport);
        gl.useProgram(fillP.program);
        gl.uniform4fv(fillP.u.uView, view);
      } else if (o.houseShadows === undefined && built.counts.shadows?.triangles) {
        gl.uniform4fv(fillP.u.uTint, castShadowTint(palette, undefined, snowAltitude, true));
        fills(built, 'shadows', false);
        gl.uniform4f(fillP.u.uTint, 0, 0, 0, 0);
      }
      fills(built, 'buildings', false);
      if (o.roof !== 'minimal') fills(built, 'roofs', false);
    }
    gl.bindVertexArray(null);
    return;
  }
  /** Binds a page's material table (unit 1) for a textured pass. */
  const pageMats = (pack: FillPack): void => {
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, pack.mats ?? null);
    gl.activeTexture(gl.TEXTURE0);
  };
  dry(true);
  if (d.activityGround && mpp <= 8) {
    fills(plan, 'activityGround', false);
    fills(plan, 'activityGround', true);
  }
  if (lod === 'far') {
    if (d.footprint && plan.pages.some(p => p.pack.feather)) outlineStrokes(plan, 'footprint', 2.2, true);
    if (d.footprint) fills(plan, 'footprint', false);
    if (d.footprintLines) fills(plan, 'footprint', true);
    hatch('footprint');
  }
  if (lod !== 'far' || d.blocks || d.blockLines || d.parcels || d.parcelLines) {
    if (d.blocks && plan.pages.some(p => p.pack.feather)) outlineStrokes(plan, 'blocks', 2.2, true);
    if (d.blocks) fills(plan, 'blocks', false);
    if (d.blockLines) fills(plan, 'blocks', true);
    hatch('blocks');
    if (d.parcels) fills(plan, 'parcels', false);
    if (d.parcelLines) fills(plan, 'parcels', true);
    if ((d.paved || d.courts) && mpp < 0.3) {
      // setts appear below 0.3 m/px (PAVED_FS `shown`)
      gl.useProgram(pavedP.program);
      gl.uniform4fv(pavedP.u.uView, view);
      gl.uniform1i(pavedP.u.uColors, 0);
      gl.uniform1f(pavedP.u.uMpp, mpp);
      if (d.paved) fills(plan, 'blocks', false);
      fills(plan, 'parcels', false);
      gl.useProgram(fillP.program);
    }
    if (textured && plan.pages.some(p => p.pack.mats)) {
      // plazas: flagstones over the flat fill, outlines redrawn on top
      useTextured(tfillP, undefined, true);
      fills(plan, 'blocks', false, pageMats);
      fills(plan, 'parcels', false, pageMats);
      gl.useProgram(fillP.program);
      gl.uniform4fv(fillP.u.uView, view);
      gl.uniform1i(fillP.u.uColors, 0);
      if (d.blockLines) fills(plan, 'blocks', true);
      if (d.parcelLines) fills(plan, 'parcels', true);
    }
  }
  dry(false);
  if (layers.streets) {
    fills(plan, 'quays', false);
    fills(plan, 'quays', true);
  }
  const wallDraw = { view, lod, palette, enabled: layers.enclosures, night: o.live?.night, water: o.live?.waterColor, dug: o.dugMoats }; // walls hook
  frame.drawCalls += wallGl.draw('ground', wallDraw); // walls hook: ditches and glacis under the streets
  // Strokes: streets (casing then fill), walls (outer then inner line).
  let u = strokeP.u;
  const useStroke = (prog: Program): void => {
    gl.useProgram(prog.program);
    u = prog.u;
    gl.uniform4fv(u.uView, view);
    gl.uniform1i(u.uColors, 0);
    gl.uniform1f(u.uMpp, mpp);
    gl.uniform1f(u.uDevPx, devPx);
    gl.uniform4f(u.uOverride, 0, 0, 0, 0);
    gl.uniform1f(u.uFade, 1);
    gl.uniform1i(u.uTownStreet, 0);
    gl.uniform1i(u.uStreetDetail, 0);
    gl.uniform2f(u.uFeatureDash, 0, 0);
    gl.uniform1f(u.uOutlineWidth, 0);
    gl.uniform1i(u.uOutlineStyle, 0);
    gl.uniform1f(u.uTreads, 0);
    gl.uniform1i(u.uRoadBeds, 7);
    gl.uniform3f(u.uRoadOriginInvSize, 0, 0, 0);
    gl.uniform2f(u.uUnion, 0, 0);
  };
  const rangesOf = (pack: StrokePack, first: number): [number, number][] => (pack.strokes.chunks ? visibleRanges(pack.strokes.chunks, v, c => ({ start: c.first, count: c.count }), 8 * mpp, first) : [[first, pack.strokes.count - first]]);
  const drawRange = (pack: StrokePack, start: number, count: number): void => {
    pack.bind(start);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
    frame.drawCalls++;
    frame.instances += count;
  };
  const strokePaint = (pack: StrokePack, pass: 0 | 1, p: { edgePx: number; inner: number; minPx: number; maxRank: number; crossings: boolean; omitBoardwalks?: boolean }): void => {
    gl.bindTexture(gl.TEXTURE_2D, pass === 1 ? pack.inner : pack.outer);
    gl.uniform1i(u.uPass, pass);
    gl.uniform1f(u.uEdgePx, p.edgePx);
    gl.uniform1f(u.uInnerScale, p.inner);
    gl.uniform1f(u.uMinPxScale, p.minPx);
    gl.uniform1i(u.uMaxRank, p.maxRank);
    gl.uniform1i(u.uCrossings, Number(p.crossings) | (p.omitBoardwalks ? 2 : 0));
  };
  const strokes = (pack: StrokePack | undefined, first: number, pass: 0 | 1, p: Parameters<typeof strokePaint>[2]): void => {
    if (!pack || pack.strokes.count <= first) return;
    strokePaint(pack, pass, p);
    for (const [start, count] of rangesOf(pack, first)) drawRange(pack, start, count);
  };
  useStroke(strokeP);
  // Readable gardens over the plan, under the streets (as the Canvas town): metric widths, butt ends.
  if (gardens) strokes(gardens, 0, 1, { edgePx: 0, inner: 1, minPx: 0, maxRank: 15, crossings: false });
  // Live streets use the same scale bands in the overhead frame and in a drape tile. Their geometry is already
  // resident, even when the town's other tables are replayed from the previous LOD.
  const admission = (limit: number) => (CITY_LOD_OFF ? 1 : Math.max(0, Math.min(1, (0.85 - mpp / limit) / 0.15)));
  const minor = admission(CITY_LOD_LIMITS[1]),
    local = admission(CITY_LOD_LIMITS[2]);
  const maxRank = o.live ? (minor > 0 ? 9 : local > 0 ? 2 : 1) : streetMaxRank(lod);
  const roadRanges = d.streets && streets?.strokes.count ? rangesOf(streets, streets.strokes.firstWithRank[maxRank]) : undefined;
  if (streets && roadRanges?.length) {
    const timing = vectorDrawTiming.begin?.(gl, 'Town streets');
    // Casing, soft edge or shoulder width of the frame's street paint (the look's streetEdgePx; none far).
    const mode: StreetMode = !o.live ? 'ink' : groundRoadLook(o.live.roadLook) ? 'natural' : softStreets && !o.live.night && o.live.roadLook !== 'ink' ? 'soft' : 'ink';
    const modern = !!o.live;
    const detail = modern && streetSurface && (lod === 'near' || lod === 'close');
    const ink = o.live?.emphasis ?? 1;
    const configureStreet = (): void => {
      if (!modern) return;
      gl.uniform1i(u.uTownStreet, mode === 'ink' ? 1 : mode === 'soft' ? 2 : o.live!.roadLook === 'rendered' ? 4 : 3);
      gl.uniform1i(u.uStreetDetail, detail ? 1 : 0);
      if (mode === 'soft') gl.uniform4f(u.uRegional, BLEND_ROAD_PX.highway * mpp, BLEND_ROAD_PX.local * mpp, 0.8 * mpp, 0.8 * mpp);
      else if (mode === 'ink') gl.uniform4f(u.uRegional, regionalRoadFill(true, 1 / mpp, 0), regionalRoadFill(false, 1 / mpp, 0), regionalRoadEdge(true, 1 / mpp) * Math.max(1, ink), regionalRoadEdge(false, 1 / mpp) * Math.max(1, ink));
      else if (o.live!.roadLook === 'natural') gl.uniform4f(u.uRegional, lookRoadWidth('natural', 'major', 0, 1 / mpp), lookRoadWidth('natural', 'minor', 0, 1 / mpp), lookRoadWidth('natural', 'major', 1e9, 1 / mpp), lookRoadWidth('natural', 'minor', 1e9, 1 / mpp));
      // Fade a newly admitted class inside its hysteresis band. Crossings keep their own ink at every scale.
      gl.uniform4f(u.uRankAlpha, local, minor, roadDetailShare(1 / mpp, MINOR_ROAD_SCALE), roadDetailShare(1 / mpp, MID_SCALE));
      gl.uniform1f(u.uTreads, detail ? Math.min(1, Math.max(0, (0.55 - mpp) / 0.16)) : 0);
      const rail = o.colors?.roadEdge ?? (o.live?.night ? '#172538' : streetInk('bridge', 0, palette).casing);
      gl.uniform3fv(u.uRailInk, rgba01(rail).slice(0, 3));
      if (mode === 'natural' && roadBeds) {
        gl.activeTexture(gl.TEXTURE7);
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, roadBeds.texture);
        gl.activeTexture(gl.TEXTURE0);
        gl.uniform1iv(u['uBedLayers[0]'], roadBeds.layers);
        gl.uniform3f(u.uRoadOriginInvSize, origin.x, origin.y, roadBeds.inverseSize);
        gl.uniform1i(u.uRoadCustom, Number(!!o.colors?.road) | (Number(!!o.colors?.track) << 1));
      }
    };
    configureStreet();
    const street = paletteLook.street;
    const edgePx = modern ? streetEdgePx(mode, 'near', street, mpp) * (mode === 'ink' && street?.casingPx !== undefined ? 1 : local * (0.65 + 0.35 * minor)) : lod === 'far' && !(mode === 'ink' && street) ? 0 : streetEdgePx(mode, lod, street, mpp);
    const paint = { edgePx: edgePx * (mode === 'ink' ? Math.max(1, ink) : 1), inner: 1, minPx: 1, maxRank, crossings: true, omitBoardwalks: o.omitBoardwalks };
    // Each pass uses one stencil bit. The river pass already cleared them both on a wet target.
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.clearDepth(1);
    if (!wet) {
      gl.clearStencil(0);
      gl.stencilMask(0xff);
    }
    if (!target?.freshGroup) gl.clear(wet ? gl.DEPTH_BUFFER_BIT : gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
    const streetPass = (pass: 0 | 1): void => {
      strokePaint(streets, pass, paint);
      // The shader derives the priority from the instance. Only water exclusion needs a split.
      gl.colorMask(false, false, false, false);
      gl.depthMask(true);
      gl.depthFunc(gl.LESS);
      gl.uniform2f(u.uUnion, pass === 0 ? 0.5 : 0, -1);
      gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
      for (const [start, count] of roadRanges) {
        const dryCount = wet ? Math.max(0, Math.min(count, streetCrossings - start)) : 0;
        if (dryCount > 0) {
          dry(true);
          drawRange(streets, start, dryCount);
        }
        if (dryCount < count) {
          gl.disable(gl.STENCIL_TEST);
          drawRange(streets, start + dryCount, count - dryCount);
        }
      }
      // Equal depths can occur at adjoining triangles or collinear segments. Blend each sample once.
      gl.colorMask(true, true, true, true);
      gl.depthMask(false);
      gl.depthFunc(gl.EQUAL);
      gl.enable(gl.STENCIL_TEST);
      const bit = 1 << pass;
      gl.stencilMask(bit);
      gl.stencilFunc(gl.NOTEQUAL, bit, bit);
      gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
      gl.uniform2f(u.uUnion, pass === 0 ? 0.5 : 0, 1);
      for (const [start, count] of roadRanges) drawRange(streets, start, count);
      gl.uniform2f(u.uUnion, 0, 0);
    };
    if (d.streetCasing) {
      if (street?.casingFeatherPx) gl.uniform1f(u.uCasingFeather, street.casingFeatherPx);
      streetPass(0);
      if (street?.casingFeatherPx) gl.uniform1f(u.uCasingFeather, 0);
    }
    if (textured && streets.mats && streetUsesAlbedo(o)) {
      useStroke(texturedP);
      useTextured(texturedP, streets.mats, false);
      u = texturedP.u;
      configureStreet();
    }
    // The exact-frame plan normally shades the stone bridge deck.
    gl.uniform1i(u.uBridgeDeck, (o.bridgeDeck ?? !o.live) ? 1 : 0);
    // The shader fades the worn edge in with the street's width in pixels: no level gate, so neither a zoom limit nor a
    // drape tier of another level switches it on or off at once.
    gl.uniform1i(u.uRoadFeather, o.live?.roadLook === 'rendered' && !o.live.night ? 1 : 0);
    if (street?.grain && streets.grain) {
      gl.activeTexture(gl.TEXTURE6);
      gl.bindTexture(gl.TEXTURE_2D, streets.grain);
      gl.activeTexture(gl.TEXTURE0);
      gl.uniform1i(u.uPaperGrain, 6);
      gl.uniform1f(u.uStreetGrain, 1.6 * street.grain);
    }
    streetPass(1);
    gl.depthFunc(gl.LESS);
    gl.depthMask(true);
    gl.disable(gl.DEPTH_TEST);
    gl.stencilMask(0xff);
    gl.disable(gl.STENCIL_TEST);
    if (!target?.freshGroup) gl.clear(gl.DEPTH_BUFFER_BIT);
    if (street?.grain && streets.grain) gl.uniform1f(u.uStreetGrain, 0);
    gl.uniform1i(u.uRoadFeather, 0);
    gl.uniform1i(u.uBridgeDeck, 0);
    if (timing) vectorDrawTiming.end?.();
  }
  if (d.yardGround) {
    gl.useProgram(fillP.program);
    fills(plan, 'yards', false);
  }
  // Lot enclosures (live look; drawLotEnclosures): from the mid level, thinner and fading out across mid; gate jambs
  // near (cart gates) and close (doors). After the streets and quays, before the town walls.
  if (yards && layers.lotEnclosures !== false && !layers.lotEnclosureMeshes && lod !== 'far') {
    useStroke(strokeP);
    const jambs = enclosureJambRank(lod);
    gl.uniform1f(u.uFade, enclosureFade(lod, mpp));
    if (o.live && paletteLook.monochrome && lod !== 'mid') gl.uniform2f(u.uFeatureDash, 2.8, 1.8);
    strokes(yards.runs, 0, 1, { edgePx: 0, inner: 1, minPx: lod === 'mid' ? ENCLOSURE_MID_WIDTH : 1, maxRank: 15, crossings: false });
    gl.uniform1f(u.uFade, 1);
    gl.uniform2f(u.uFeatureDash, 0, 0);
    if (jambs >= 0) strokes(yards.jambs, 0, 1, { edgePx: 0, inner: 1, minPx: 1, maxRank: jambs, crossings: false });
  }
  useStroke(strokeP);
  const wallsTiming = (d.walls || d.towers) && vectorDrawTiming.begin?.(gl, 'Town walls and towers');
  if (d.walls && walls) {
    // Wall instances carry the near minimum width; far walls are thinner (the look's wallMinPx).
    const s = { edgePx: 0, inner: WALL_CORE, minPx: wallMinPx(lod) / wallMinPx('near'), maxRank: 15, crossings: false };
    strokes(walls, 0, 0, s);
    if (d.wallInner) strokes(walls, 0, 1, s);
  }
  if (d.towers && towers?.count) {
    gl.useProgram(discP.program);
    const tower = wallLook('stone', palette, lod, mpp).tower;
    gl.uniform4fv(discP.u.uView, view);
    gl.uniform1f(discP.u.uRadius, tower?.radius ?? 0);
    gl.uniform1f(discP.u.uDevPx, devPx);
    gl.uniform1f(discP.u.uStroke, (tower?.strokePx ?? 0) * mpp);
    gl.uniform4fv(discP.u.uFill, rgba01(towerColors[0]));
    gl.uniform4fv(discP.u.uEdge, rgba01(towerColors[1]));
    gl.bindVertexArray(towers.vao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, towers.count);
    frame.drawCalls++;
    frame.instances += towers.count;
  }
  frame.drawCalls += wallGl.draw('works', wallDraw); // walls hook: outworks, towers, gatehouses, lean-tos
  if (wallsTiming) vectorDrawTiming.end?.();
  drawWaterways();
  if (target) o.eraseCanopy?.(v, extent, W, H);
  const showMarks = d.buildings && !footprint && o.diagnostic === 'none' && lod !== 'far' && (!(o.hideOverviewRoofs ?? o.live?.farTown) || farTownBuildingsShown(mpp));
  const drawBuildingMarks = (first: number, count: number, maxRank: number, tint?: string): void => {
    if (!buildingMarks || count <= 0) return;
    useStroke(strokeP);
    gl.bindTexture(gl.TEXTURE_2D, buildingMarks.pack.inner);
    if (tint) gl.uniform4fv(u.uOverride, rgba01(tint));
    gl.uniform1i(u.uPass, 1);
    gl.uniform1f(u.uEdgePx, 0);
    gl.uniform1f(u.uInnerScale, 1);
    gl.uniform1f(u.uMinPxScale, 1);
    gl.uniform1i(u.uMaxRank, maxRank);
    gl.uniform1i(u.uCrossings, 0);
    buildingMarks.pack.bind(first);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
    frame.drawCalls++;
    frame.instances += count;
  };
  // The sun's house shadows lie on the ground, under the buildings drawn here or by the volume layer above, at the
  // scales where those houses show (beyond them the far raster stands for the houses, its shadows baked in).
  if (typeof o.houseShadows === 'function' && (!(o.hideOverviewRoofs ?? o.live?.farTown) || farTownBuildingsShown(mpp))) o.houseShadows(o.viewport);
  // Buildings above the streets (as in drawCity). On satellite grounds the far raster stands for them above its
  // fade band, whatever the level of detail.
  if (d.buildings && built && (!(o.hideOverviewRoofs ?? o.live?.farTown) || farTownBuildingsShown(mpp))) {
    if (showMarks && paletteLook.naturalMaterials && buildingMarks) drawBuildingMarks(0, buildingMarks.shadows, 0);
    gl.useProgram(fillP.program);
    const minimal = o.roof === 'minimal',
      grainAllowed = o.roof !== 'flat' && !minimal,
      pans = !minimal && !footprint && !!built.counts.roofs?.triangles;
    const buildingLayer = footprint || minimal ? 'buildingFootprints' : 'buildings';
    if (!footprint && built.counts.terraces?.triangles) {
      // Terraces under hillside buildings (drawCity): paving and its retaining wall line, below the building.
      gl.uniform4fv(fillP.u.uTint, rgba01(TERRACE_PAVING));
      fills(built, 'terraces', false);
      gl.uniform4fv(fillP.u.uTint, rgba01(TERRACE_WALL));
      fills(built, 'terraces', true);
      gl.uniform4f(fillP.u.uTint, 0, 0, 0, 0);
    }
    const cast = typeof o.houseShadows === 'object' ? o.houseShadows : undefined;
    if (cast) {
      // The style's own shadows: the bodies shifted south-east (metres, a floor on screen), each sample darkened once.
      const { dx, dy } = paintedGroundShadow(mpp);
      gl.uniform4fv(fillP.u.uView, [view[0], view[1], view[2] + dx * cast.lengthScale * view[0], view[3] + dy * cast.lengthScale * view[1]]);
      gl.uniform4f(fillP.u.uTint, 0, 0, 0, cast.opacity); // straight RGBA: FILL_FS premultiplies
      gl.enable(gl.STENCIL_TEST);
      gl.stencilMask(0xff);
      gl.clearStencil(0);
      gl.clear(gl.STENCIL_BUFFER_BIT);
      gl.stencilFunc(gl.EQUAL, 0, 0xff);
      gl.stencilOp(gl.KEEP, gl.KEEP, gl.INCR);
      fills(built, buildingLayer, false);
      gl.disable(gl.STENCIL_TEST);
      gl.uniform4fv(fillP.u.uView, view);
      gl.uniform4f(fillP.u.uTint, 0, 0, 0, 0);
    } else if (pans && o.houseShadows === undefined) {
      // Massing shadows: each piece's outline swept by its own height (cityMassing.ts).
      gl.uniform4fv(fillP.u.uTint, castShadowTint(palette, planPath, snowAltitude, o.live?.farTown));
      // Live look: each sample shaded once, as the Canvas fills one path per building (its pieces' shadows overlap).
      if (o.live) {
        gl.enable(gl.STENCIL_TEST);
        gl.stencilMask(0xff);
        gl.clearStencil(0);
        gl.clear(gl.STENCIL_BUFFER_BIT);
        gl.stencilFunc(gl.EQUAL, 0, 0xff);
        gl.stencilOp(gl.KEEP, gl.KEEP, gl.INCR);
      }
      fills(built, 'shadows', false);
      if (o.live) gl.disable(gl.STENCIL_TEST);
      gl.uniform4f(fillP.u.uTint, 0, 0, 0, 0);
    } else if (painted && !paletteLook.engravedPlan && o.houseShadows === undefined) {
      // Ground shadow: the same triangles, shifted south-east (metres, with a 1 px floor).
      const { dx, dy } = paintedGroundShadow(mpp);
      gl.uniform4fv(fillP.u.uView, [view[0], view[1], view[2] + dx * view[0], view[3] + dy * view[1]]);
      gl.uniform4fv(fillP.u.uTint, castShadowTint(palette, planPath)); // straight RGBA: FILL_FS premultiplies
      fills(built, buildingLayer, false);
      gl.uniform4fv(fillP.u.uView, view);
      gl.uniform4f(fillP.u.uTint, 0, 0, 0, 0);
    }
    fills(built, buildingLayer, false);
    if (pans) {
      if (grainAllowed && textured && built.pages.some(p => p.pack.mats) && !paletteLook.monochrome) {
        useTextured(tfillP, undefined, false);
        fills(built, 'roofs', false, pageMats);
        gl.useProgram(fillP.program);
        gl.uniform4fv(fillP.u.uView, view);
        gl.uniform1i(fillP.u.uColors, 0);
      } else {
        // Grain and snow use the same anchored atlas at the frame's device scale.
        const grain = grainAllowed && !!o.live?.grain && built.pages.some(p => !!p.pack.grain && !!p.pack.rim);
        let pageGrain: ((pack: FillPack) => void) | undefined;
        if (grain) {
          const gf = coverGrainFrame(devPx);
          gl.uniform1i(fillP.u.uRoofGrain, 1);
          gl.uniform1i(fillP.u.uRims, roofEdges && devPx <= RIM_DEVICE_MPP ? 1 : 0);
          gl.uniform1f(fillP.u.uGrainStrength, gf?.alpha[0] ?? 0);
          gl.uniform1i(fillP.u.uGrainTab, 3);
          gl.uniform1i(fillP.u.uRimTab, 4);
          // The marks: the tile of the frame's level, as coverGrainPattern (no tiles bound: flat pans).
          const marks = !!gf && !!o.live?.grainMarks && built.pages.some(p => !!p.pack.lay);
          gl.uniform1i(fillP.u.uGrainMarks, marks ? 1 : 0);
          if (marks) {
            gl.uniform1f(fillP.u.uGrainLevel, gf.level);
            gl.uniform2f(fillP.u.uOrigin, origin.x, origin.y);
            gl.uniform2f(fillP.u.uGrainShift, GRAIN_SHIFT[0], GRAIN_SHIFT[1]);
            gl.uniform2f(fillP.u.uSnowShift, SNOW_SHIFT[0], SNOW_SHIFT[1]);
            gl.uniform1f(fillP.u.uGrainTile, COVER_GRAIN_TILE * COVER_GRAIN_PX_M);
            gl.activeTexture(gl.TEXTURE6);
            gl.bindTexture(gl.TEXTURE_2D_ARRAY, o.live!.grainMarks!);
            gl.activeTexture(gl.TEXTURE0);
          }
          // Each page's grain data, rim colours and grain lay (units 3, 4, 5).
          pageGrain = pack => {
            gl.activeTexture(gl.TEXTURE3);
            gl.bindTexture(gl.TEXTURE_2D, pack.grain);
            gl.activeTexture(gl.TEXTURE4);
            gl.bindTexture(gl.TEXTURE_2D, pack.rim);
            if (marks) {
              gl.activeTexture(gl.TEXTURE5);
              gl.bindTexture(gl.TEXTURE_2D, pack.lay);
            }
            gl.activeTexture(gl.TEXTURE0);
          };
        }
        fills(built, 'roofs', false, pageGrain);
        if (grain) {
          gl.uniform1i(fillP.u.uRoofGrain, 0);
          gl.uniform1i(fillP.u.uGrainMarks, 0);
        }
      }
      if (roofEdges) fills(built, 'roofs', true);
    }
    if (d.buildingLines && (roofEdges || footprint)) fills(built, buildingLayer, true);
    if (footprint && built.counts.ruins?.triangles) {
      // Only native ruin pieces: roofed parts of a decaying lot stay intact.
      gl.uniform4fv(fillP.u.uTint, rgba01(RUIN_PAPER));
      gl.uniform1f(fillP.u.uRuinSpacing, 3 * mpp);
      fills(built, 'ruins', false);
      gl.uniform1f(fillP.u.uRuinSpacing, 0);
      gl.uniform4fv(fillP.u.uTint, rgba01(RUIN_INK));
      fills(built, 'ruins', true);
      gl.uniform4f(fillP.u.uTint, 0, 0, 0, 0);
    }
  }
  if (showMarks && buildingMarks) {
    const ridgeStart = buildingMarks.pack.strokes.count - buildingMarks.ridges;
    if (paletteLook.naturalMaterials) drawBuildingMarks(buildingMarks.shadows, ridgeStart - buildingMarks.shadows, mpp <= MILL_MARKS.paddles.maxMpp ? 1 : 0);
    if (roofEdges && lod !== 'mid' && o.roof !== 'minimal') drawBuildingMarks(ridgeStart, buildingMarks.ridges, 0, o.colors?.buildingEdge ?? (o.live?.night ? '#6a7987' : undefined));
  }
  if (diagnostic?.fills) {
    const pack = diagnostic.fills;
    gl.useProgram(fillP.program);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, pack.fill);
    gl.bindVertexArray(pack.tri);
    gl.drawElements(gl.TRIANGLES, pack.mesh.triangles.length, gl.UNSIGNED_INT, 0);
    frame.drawCalls++;
    frame.triangles += pack.mesh.triangles.length / 3;
  }
  if (diagnostic?.strokes) {
    useStroke(strokeP);
    gl.uniform2f(u.uFeatureDash, 4, 3);
    strokes(diagnostic.strokes, 0, 1, { edgePx: 0, inner: 1, minPx: 1, maxRank: 15, crossings: true });
  }
  if (selection) {
    useStroke(strokeP);
    gl.uniform4fv(u.uOverride, rgba01(SELECTION.stroke!));
    strokes(selection, 0, 1, { edgePx: 0, inner: 1, minPx: 1, maxRank: 15, crossings: true });
    gl.uniform4f(u.uOverride, 0, 0, 0, 0);
  }
  gl.bindVertexArray(null);
}
