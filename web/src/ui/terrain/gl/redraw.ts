/**
 * One WebGL2 ground redraw (passes listed in terrain/redraw.ts) for a request: the live view, a world tile or a
 * capture each pass their own look, view, layers, targets and destination; nothing of the renderer is swapped.
 * Owns the live view's intermediate targets, the empty auxiliary texture and the glUniform* bindings of the look's
 * parameter block (terrain/lookParams.ts). Built by TerrainGl for each context (again after a restore).
 */
import { GroundRoadRaster, type GroundRoadPaint } from '../../../render/groundRoads';
import { displayQualityUniform } from '../../../render/displayQuality';
import { setSeasonCalendarGl } from '../../../../../rust/bridge/terrainRenderV2Zones';
import { bindForestBrushes } from '../../../render/forestBrushAtlas';
import { bindCrownClumps, crownClumpMode } from '../../../render/crownClumpAtlas';
import { bindTreeSymbols } from '../../../render/treeSymbols';
import { dropHiddenDetails } from '../layers';
import { hasAuxPass, lookVariant, terrainDrawQuality, variantKey, type TerrainVariant } from '../variant';
import { detailQuad, fadeProgress, lookPalettes, needsPaintedWater, paintedWaterLook, redrawFrame, separateWaterLayer, waterBand, type RedrawFrame, type ViewState } from '../redraw';
import { writeFieldParams, writeLookParams, writeMapParamsAfterWaterLayer, writeWaterLayerParams, type LookBindings, type LookParamsState, type LookTexture } from '../lookParams';
import { GlBakeScratch, GlViewTargets, emptyUintTexture, rgbaTarget, uintTarget, type GlHeightLayer } from './resources';
import { renderRetainedWater, renderRivers, type GlWaterPass } from './passes';
import { bindForest, bindLandDetail } from './forest';
import { bakedGroundLook, type GlPrograms } from './programs';
import { BAKE_BYTES_PER_PIXEL, BAKE_PLANES_BY_NAME, BAKED_PASSES, type BakedPass } from './bakedShaders';
import type { GlInputs } from './inputs';
import type { TerrainLook } from '../contract';

/** What one draw draws, and where. */
export interface GlDrawRequest {
  look: TerrainLook;
  view: ViewState;
  details: GlHeightLayer[];
  enhanced: GlHeightLayer[];
  /** Framebuffer pixel ratio, and the ratio of the CSS-pixel strokes (uDpr). */
  pixelRatio: number;
  stylePixelRatio: number;
  /** The canvas when null. */
  framebuffer: WebGLFramebuffer | null;
  targets: GlViewTargets;
  /** redrawForCapture: the look's own programs, linked now. */
  capturing: boolean;
  /** A live world tile: display quality, never a blocking link. */
  tile: boolean;
}

export interface GlRedrawHooks {
  roads(): GroundRoadPaint | undefined;
  /** Every draw changes the canvas: the fallback presentation of the previous frame is stale. */
  canvasDrawn(): void;
  alive(): boolean;
  /** A layer is still fading in: draw again next frame. */
  animate(): void;
  /** A cast-shadow bake for a new light azimuth has landed in the shore ring (one function, registered once). */
  shoreRingBaked: () => void;
}

export class GlRedraw {
  /** Intermediate targets of the live view (world tiles keep theirs, GlWorldTiles). */
  readonly liveTargets = new GlViewTargets();
  private readonly bakedTargets: GlBakeScratch;
  /** Last frame's GPU submission time, ms (CPU side). */
  drawMs = 0;
  private emptyAux?: WebGLTexture;
  private readonly params: LookBindings;
  /** The request being drawn (the look bindings read its refinements and look). */
  private readonly roadRaster = new GroundRoadRaster();
  private roadRevision = -1;
  private roadTexture?: WebGLTexture;
  private request?: GlDrawRequest;
  private readonly quad = [0, 0, 0, 0];

  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly canvas: HTMLCanvasElement,
    private readonly programs: GlPrograms,
    private readonly inputs: GlInputs,
    private readonly hooks: GlRedrawHooks,
  ) {
    this.params = this.paramBindings();
    this.bakedTargets = new GlBakeScratch(gl);
  }

  lookVariant(look: TerrainLook): TerrainVariant {
    return lookVariant(look, !!this.inputs.forest);
  }
  /** The look's variant once linked; meanwhile the last drawn variant, or the preview, stands in
   * (undefined if none is linked yet). Captures wait for the link. */
  private terrainProgram(look: TerrainLook, wait: boolean, capturing: boolean): WebGLProgram | undefined {
    const v = this.lookVariant(look),
      target = this.programs.map(v, wait);
    // Automated shots (v7 sheets) wait for data-map-variant-ready="1": until then a stand-in variant draws another look.
    const canvas = this.gl.canvas;
    if (typeof HTMLCanvasElement !== 'undefined' && canvas instanceof HTMLCanvasElement) {
      const aux = !hasAuxPass(v) || !!this.programs.aux(v, wait);
      canvas.dataset.mapVariant = variantKey(v);
      canvas.dataset.mapVariantReady = target && aux ? '1' : '0';
    }
    if (target && !capturing) this.programs.prewarm(this.hooks.alive);
    return this.programs.orStandIn(target);
  }

  /** glUniform* writes of the look block on the current program; textures on their units (lookParams.ts). */
  private paramBindings(): LookBindings {
    const gl = this.gl,
      inputs = this.inputs,
      u = (name: string): WebGLUniformLocation | null => this.programs.uniform(name);
    const textureOf = (texture: LookTexture): WebGLTexture => {
      const empty = inputs.empty;
      switch (texture) {
        case 'refined':
          return this.request!.enhanced.at(-1)?.texture ?? empty;
        case 'previousRefined':
          return this.request!.enhanced.at(-2)?.texture ?? empty;
        case 'coast':
          return inputs.coastDistance ?? empty;
        case 'lake':
          return inputs.lake ?? empty;
        case 'overlay':
          return inputs.overlay ?? empty;
        case 'emptyAux':
          return this.emptyUint();
      }
    };
    return {
      int: (name, v) => gl.uniform1i(u(name), v),
      uint: (name, v) => gl.uniform1ui(u(name), v),
      float: (name, v) => gl.uniform1f(u(name), v),
      vec2: (name, x, y) => gl.uniform2f(u(name), x, y),
      vec3: (name, x, y, z) => gl.uniform3f(u(name), x, y, z),
      vec4: (name, x, y, z, w) => gl.uniform4f(u(name), x, y, z, w),
      floats: (name, size, values) => {
        const location = u(name),
          list = values as Float32List;
        if (size === 1) gl.uniform1fv(location, list);
        else if (size === 2) gl.uniform2fv(location, list);
        else if (size === 3) gl.uniform3fv(location, list);
        else gl.uniform4fv(location, list);
      },
      texture: (_name, unit, texture) => {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, textureOf(texture));
      },
      sampler: (name, unit) => gl.uniform1i(u(name), unit),
      // Textures 7 forest field, 8 occupation, 12 banks, 13 beach; 10/11 belong to water.
      forest: enabled => bindForest(gl, u, inputs.forest, inputs.occupation, inputs.empty, enabled, 7, 8, 12, 13),
      landDetail: () => bindLandDetail(gl, u, inputs.landDetail, inputs.empty),
      // Texture 14: baked shore ring and relief light (CPU, shared with the 3D view), only for the natural looks.
      shoreRing: mode => {
        if (mode >= 2) inputs.updateShoreRing(this.request!.look.lighting.azimuth, this.hooks.shoreRingBaked);
        const ring = inputs.shoreRing;
        gl.activeTexture(gl.TEXTURE14);
        gl.bindTexture(gl.TEXTURE_2D, ring?.texture ?? inputs.empty);
        gl.uniform1i(u('uShoreRing'), 14);
        gl.uniform3f(u('uShoreRingRect'), ring?.x ?? 0, ring?.y ?? 0, ring?.width ?? 1);
      },
      landBackdrop: on => {
        const backdrop = on ? inputs.landBackdrop : undefined;
        gl.uniform1i(u('uHasLandBackdrop'), backdrop ? 1 : 0);
        if (!backdrop) return;
        gl.activeTexture(gl.TEXTURE14);
        gl.bindTexture(gl.TEXTURE_2D, backdrop);
        gl.uniform1i(u('uShoreRing'), 14);
      },
      brushes: (enabled, crownDetail, treeSymbols) => {
        // The paper map's tree symbols (mode 0) take the unit of the brushes and clumps (mode 3).
        if (treeSymbols) {
          gl.uniform1i(u('uCrownClumps'), 0);
          bindTreeSymbols(gl, u, treeSymbols, 9);
          return;
        }
        bindForestBrushes(gl, u, enabled, 9);
        // Optional crown clumps on the same unit: painted brushes and clumps never show together.
        bindCrownClumps(gl, u, crownClumpMode(crownDetail, enabled), 9);
      },
      seasonCalendar: (zone, calendar) => setSeasonCalendarGl(gl, u, zone, calendar),
    };
  }
  private emptyUint(): WebGLTexture {
    return (this.emptyAux ??= emptyUintTexture(this.gl));
  }

  /** The satellite uses the unused diagnostic texture unit to read sea-side sediment. */
  private bindEstuaries(texture: WebGLTexture): void {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    this.params.int('uHasOverlay', 2);
  }
  /** Auxiliary pass of the look into the request's aux target, over the base layer, skipped when its inputs did not
   * change; the map program then reads it on unit 15 (uHasAux 0 while the pass is still linking). */
  private renderAux(req: GlDrawRequest, v: TerrainVariant, state: LookParamsState, separateWater: boolean, wait: boolean, estuaries?: WebGLTexture): void {
    const gl = this.gl,
      inputs = this.inputs,
      base = inputs.base!,
      { look, targets, framebuffer } = req,
      { frame, quality } = state;
    if (!hasAuxPass(v)) return;
    const main = this.programs.current,
      aux = this.programs.aux(v, wait);
    if (aux) {
      const key = targets.auxKey.scratch();
      key.length = 0;
      key.push(quality, frame.width, frame.height, frame.origin, frame.px, look.seed, look.climate, look.lighting, look.v2Season, look.v2Calendar, look.layers, look.refinement3d, look.mesh3d, look.style, look.waterLook);
      key.push(inputs.forestVersion, inputs.riverCount, inputs.retainedWater.key, inputs.lakeN, separateWater, !!estuaries, base.layer.width, base.layer.n, req.enhanced.at(-1)?.fadeStart, inputs.coastDistance ? 1 : 0);
      if (targets.auxKey.changed()) {
        targets.aux = uintTarget(gl, frame.width, frame.height, targets.aux);
        this.programs.current = aux;
        gl.useProgram(aux);
        writeLookParams(this.params, state);
        if (estuaries) this.bindEstuaries(estuaries);
        const p = this.params;
        // The same water layer and base relief as the map pass.
        p.int('uWaterLayer', 10);
        p.int('uUseWaterLayer', separateWater ? 1 : 0);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, base.texture);
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, base.cave ?? inputs.empty);
        writeFieldParams(p, base, true);
        p.float('uAlpha', 1);
        p.vec4('uQuad', 0, 0, frame.width, frame.height);
        gl.bindFramebuffer(gl.FRAMEBUFFER, targets.aux.framebuffer);
        gl.disable(gl.BLEND);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
        this.programs.current = main;
        gl.useProgram(main);
        targets.auxKey.store();
      }
    }
    gl.activeTexture(gl.TEXTURE15);
    gl.bindTexture(gl.TEXTURE_2D, aux && targets.aux ? targets.aux.texture : this.emptyUint());
    this.params.int('uAux', 15);
    this.params.int('uHasAux', aux ? 1 : 0);
  }

  private groundRoadTexture(look: TerrainLook, frame: RedrawFrame): WebGLTexture | undefined {
    const paint = this.hooks.roads();
    const canvas = paint && !look.groundCapture && look.treePlane !== 'keys' && this.roadRaster.draw(paint, frame);
    if (!canvas) return undefined;
    if (this.roadRevision !== this.roadRaster.revision) {
      const gl = this.gl;
      this.roadTexture ??= gl.createTexture()!;
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.roadTexture);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
      this.roadRevision = this.roadRaster.revision;
    }
    return this.roadTexture;
  }
  /** One height layer of the map pass: the base opaque, a detail cross-faded over it. Returns true while it fades. */
  private drawLayer(layer: GlHeightLayer, base: boolean, frame: RedrawFrame, now: number, roads?: WebGLTexture): boolean {
    const gl = this.gl,
      p = this.params;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, layer.texture);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, roads ?? layer.cave ?? this.inputs.empty);
    writeFieldParams(p, layer, base);
    if (roads) p.int('uHasCave', 2);
    let fading = false;
    if (base) {
      p.float('uAlpha', 1);
      gl.disable(gl.BLEND);
      p.vec4('uQuad', 0, 0, frame.width, frame.height);
    } else {
      const alpha = fadeProgress(now, layer.fadeStart);
      fading = alpha < 1;
      p.float('uAlpha', 1 - (1 - alpha) ** 2);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      const q = detailQuad(layer.layer, frame, this.quad);
      p.vec4('uQuad', q[0], q[1], q[2], q[3]);
    }
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    return fading;
  }

  /** Draws `req`; false when nothing could be drawn (no base, lost context, no program linked yet). */
  draw(req: GlDrawRequest): boolean {
    if (req.capturing) req = { ...req, look: { ...req.look, displayLight: false } };
    if (req.framebuffer === null) this.hooks.canvasDrawn();
    const gl = this.gl,
      inputs = this.inputs,
      { look, framebuffer } = req,
      base = inputs.base;
    if (!this.hooks.alive() || !base || gl.isContextLost()) return false;
    const exact = req.capturing || framebuffer !== null || look.mesh3d === true,
      wait = req.capturing || framebuffer !== null || look.mesh3d === true;
    // Live world tiles follow display quality; only captures force full. Tiles never wait for a link.
    const quality = terrainDrawQuality(req.look, displayQualityUniform(!exact));
    const variant = this.lookVariant(look),
      baked = bakedGroundLook(look, variant);
    let program: WebGLProgram | undefined;
    if (baked) {
      const ready = this.programs.linked(variant, needsPaintedWater(look, inputs.riverCount, inputs.retainedWater.paths.length), true, wait);
      this.canvas.dataset.mapVariant = variantKey(variant);
      this.canvas.dataset.mapVariantReady = ready ? '1' : '0';
      if (ready) program = this.programs.baked('present', wait);
    } else program = this.terrainProgram(look, wait, req.capturing);
    if (!program) return false;
    this.programs.current = program;
    this.request = req;
    try {
      return this.drawWith(req, program, quality, base, wait, baked);
    } finally {
      this.request = undefined;
    }
  }
  private drawWith(req: GlDrawRequest, program: WebGLProgram, quality: number, base: GlHeightLayer, wait: boolean, baked: boolean): boolean {
    const gl = this.gl,
      inputs = this.inputs,
      { look, framebuffer, targets } = req;
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    const started = performance.now();
    const dpr = req.pixelRatio,
      frame = redrawFrame(req.view, dpr);
    if (framebuffer === null && (this.canvas.width !== frame.width || this.canvas.height !== frame.height)) {
      this.canvas.width = frame.width;
      this.canvas.height = frame.height;
    }
    gl.viewport(0, 0, frame.width, frame.height);
    const palettes = lookPalettes(look),
      v = this.lookVariant(look),
      p = this.params;
    const state: LookParamsState = {
      look,
      quality,
      frame,
      stylePixelRatio: req.stylePixelRatio,
      dpr,
      scale: req.view.view.scale,
      palettes,
      mode: v.mode,
      forest: v.forest,
      base: base.layer,
      refined: req.enhanced.at(-1),
      previousRefined: req.enhanced.at(-2),
      coastal: !!inputs.coastDistance,
      sea: inputs.seaSurface,
      lake: inputs.lake ? inputs.lakeMode : 0,
      lakeN: inputs.lakeN,
      overlay: !!inputs.overlay,
      city: inputs.retainedWater.city,
    };
    const water: GlWaterPass = {
      gl,
      programs: this.programs,
      targets,
      look,
      frame,
      stylePixelRatio: req.stylePixelRatio,
      water: palettes.water,
      painted: quality === 0 && paintedWaterLook(look) && !look.groundCapture,
      band: waterBand(look, inputs.seaSurface, palettes.water),
      waitPainted: req.capturing || look.mesh3d === true,
      empty: inputs.empty,
      lake: inputs.lake,
      lakeMode: inputs.lakeMode,
      lakeN: inputs.lakeN,
      overlay: inputs.overlay,
    };
    const rivers = { vao: inputs.riverVao, count: inputs.riverCount, regime: inputs.riverRegime };
    const separateWater = quality === 0 && separateWaterLayer(look, v.forest);
    if (baked) {
      const animating = this.drawBaked(req, state, base, water, rivers, separateWater);
      this.drawMs = performance.now() - started;
      if (animating) this.hooks.animate();
      return true;
    }
    gl.useProgram(program);
    let animating = writeLookParams(p, state) < 1;
    const now = performance.now();
    p.int('uWaterLayer', 10);
    p.int('uUseWaterLayer', 0);
    gl.activeTexture(gl.TEXTURE10);
    gl.bindTexture(gl.TEXTURE_2D, inputs.empty);
    let estuaries: WebGLTexture | undefined;
    if (separateWater) {
      const target = (targets.water = rgbaTarget(gl, frame.width, frame.height, targets.water));
      gl.activeTexture(gl.TEXTURE10);
      gl.bindTexture(gl.TEXTURE_2D, target.texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.bindTexture(gl.TEXTURE_2D, inputs.empty);
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
      writeWaterLayerParams(p);
      this.drawLayer(base, true, frame, now);
      const raw = renderRivers(water, rivers, target.framebuffer);
      if (inputs.riverEstuaries) estuaries = raw;
      renderRetainedWater(water, inputs.retainedWater, target.framebuffer);
      gl.useProgram(this.programs.current);
      gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
      writeMapParamsAfterWaterLayer(p, look, !!inputs.overlay);
      gl.activeTexture(gl.TEXTURE10);
      gl.bindTexture(gl.TEXTURE_2D, target.texture);
      p.int('uUseWaterLayer', 1);
    }
    this.renderAux(req, v, state, separateWater, wait, estuaries);
    if (estuaries) this.bindEstuaries(estuaries);
    const roadTexture = this.groundRoadTexture(look, frame);
    this.drawLayer(base, true, frame, now, roadTexture);
    for (const detail of req.details) animating = this.drawLayer(detail, false, frame, now, roadTexture) || animating;
    // The live view's details: a detail fully faded in hides (and releases) the older ones.
    if (req.details === inputs.details) inputs.details = dropHiddenDetails(inputs.details, now, inputs.release);
    if (!separateWater && look.treePlane !== 'keys') {
      renderRivers(water, rivers, framebuffer);
      renderRetainedWater(water, inputs.retainedWater, framebuffer);
    }
    gl.disable(gl.BLEND);
    this.drawMs = performance.now() - started;
    if (animating) this.hooks.animate();
    return true;
  }

  private drawBaked(req: GlDrawRequest, state: LookParamsState, base: GlHeightLayer, water: GlWaterPass, rivers: Parameters<typeof renderRivers>[1], separateWater: boolean): boolean {
    const { gl, inputs, programs, params: p } = this,
      { frame } = state,
      { look, framebuffer } = req,
      now = performance.now(),
      scratch = this.bakedTargets;
    let waterTexture = inputs.empty,
      estuaries: WebGLTexture | undefined,
      animating = false;
    const initialized = new Set<BakedPass>();
    // Painted waterways are rasterized once in the tile's footprint, before any forest root or material samples.
    const run = (pass: BakedPass, layer: GlHeightLayer, isBase: boolean, dest: WebGLFramebuffer | null, row: number, rows: number, roads?: WebGLTexture): void => {
      const description = BAKED_PASSES[pass];
      programs.current = programs.baked(pass, false)!;
      gl.useProgram(programs.current);
      if (!initialized.has(pass)) {
        initialized.add(pass);
        animating = writeLookParams(p, state) < 1 || animating;
        p.int('uWaterLayer', 10);
        p.int('uUseWaterLayer', separateWater && pass !== 'mask' ? 1 : 0);
        if (estuaries) this.bindEstuaries(estuaries);
        if (pass === 'mask') writeWaterLayerParams(p);
      }
      const present = pass === 'present';
      gl.viewport(0, 0, frame.width, present ? frame.height : rows);
      p.int('uBakeRow', row);
      gl.activeTexture(gl.TEXTURE10);
      gl.bindTexture(gl.TEXTURE_2D, waterTexture);
      for (const [name, unit] of description.inputs) {
        gl.activeTexture(gl.TEXTURE0 + unit);
        const plane = BAKE_PLANES_BY_NAME.get(name);
        const target = scratch.target(name, plane?.layers);
        gl.bindTexture(plane ? gl.TEXTURE_2D_ARRAY : gl.TEXTURE_2D, target.texture);
        p.int(name, unit);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, dest);
      if (pass === 'land') {
        gl.activeTexture(gl.TEXTURE15);
        gl.bindTexture(gl.TEXTURE_2D, scratch.target('uAux').texture);
        p.int('uAux', 15);
        p.int('uHasAux', 1);
      }
      // drawLayer writes units 0 and 1. The intermediate passes use a full quad even for a detail:
      // water derivatives and the rendered overlap need samples immediately outside the final quad.
      if (present) {
        gl.enable(gl.SCISSOR_TEST);
        gl.scissor(0, row, frame.width, rows);
        animating = this.drawLayer(layer, isBase, frame, now) || animating;
        gl.disable(gl.SCISSOR_TEST);
      } else {
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, layer.texture);
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, roads ?? layer.cave ?? inputs.empty);
        writeFieldParams(p, layer, isBase);
        if (roads) p.int('uHasCave', 2);
        p.float('uAlpha', 1);
        p.vec4('uQuad', 0, 0, frame.width, frame.height);
        gl.disable(gl.BLEND);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
    };
    // Align boundaries to fragment quads so lake-shore derivatives use the same neighbours as the full tile.
    const bytesPerQuadRow = 2 * frame.width * BAKE_BYTES_PER_PIXEL;
    const maxRows = 2 * Math.max(1, Math.floor((28 * 1024 ** 2) / bytesPerQuadRow));
    const strips = Math.ceil(frame.height / maxRows);
    const stripRows = Math.min(frame.height, 2 * Math.ceil(frame.height / (2 * strips)));
    scratch.use(frame.width, stripRows);
    if (separateWater) {
      const target = (req.targets.water = rgbaTarget(gl, frame.width, frame.height, req.targets.water));
      gl.bindTexture(gl.TEXTURE_2D, target.texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      run('mask', base, true, target.framebuffer, 0, frame.height);
      const raw = renderRivers(water, rivers, target.framebuffer);
      if (inputs.riverEstuaries) estuaries = raw;
      renderRetainedWater(water, inputs.retainedWater, target.framebuffer);
      waterTexture = target.texture;
    }
    const roads = this.groundRoadTexture(look, frame);
    for (let row = 0; row < frame.height; row += stripRows) {
      const rows = Math.min(stripRows, frame.height - row);
      const stage = (pass: Exclude<BakedPass, 'mask' | 'present'>, layer: GlHeightLayer, isBase: boolean, roads?: WebGLTexture): void => {
        const definition = BAKED_PASSES[pass];
        const output = 'output' in definition ? definition.output : undefined;
        const name = output?.name ?? (pass === 'crowns' ? 'uAux' : 'bWaterColor');
        run(pass, layer, isBase, scratch.target(name, output?.layers).framebuffer, row, rows, roads);
      };
      stage('crowns', base, true);
      if (look.treePlane === 'keys') {
        // The presenter samples only crown keys. All other sampler bindings still remain complete.
        for (const [name] of BAKED_PASSES.present.inputs) scratch.target(name, BAKE_PLANES_BY_NAME.get(name)?.layers);
        run('present', base, true, framebuffer, row, rows);
        continue;
      }
      const draw = (layer: GlHeightLayer, isBase: boolean): void => {
        stage('surface', layer, isBase);
        stage('environment', layer, isBase);
        if (isBase) {
          stage('waterInputs', layer, isBase);
          stage('waterColor', layer, isBase);
        }
        stage('macro', layer, isBase);
        stage('material', layer, isBase);
        stage('occupation', layer, isBase);
        stage('land', layer, isBase);
        stage('waterMix', layer, isBase, roads);
        run('present', layer, isBase, framebuffer, row, rows);
      };
      draw(base, true);
      for (const layer of req.details) draw(layer, false);
    }
    if (req.details === inputs.details) inputs.details = dropHiddenDetails(inputs.details, now, inputs.release);
    if (!separateWater && look.treePlane !== 'keys') {
      renderRivers(water, rivers, framebuffer);
      renderRetainedWater(water, inputs.retainedWater, framebuffer);
    }
    gl.disable(gl.BLEND);
    return animating;
  }

  forget(): void {
    this.bakedTargets.forget();
  }

  dispose(): void {
    if (this.roadTexture) this.gl.deleteTexture(this.roadTexture);
    if (this.emptyAux) this.gl.deleteTexture(this.emptyAux);
    this.liveTargets.dispose(this.gl);
    this.bakedTargets.dispose();
  }
}
