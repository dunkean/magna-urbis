import { Retained } from './retained';
/**
 * The paper looks without the tile baker: Topographic, Atlas, Minimal, Cadastre, Parchment, Illuminated, the
 * elevation sheets and every other paper recipe without scalloped marks. A flat recipe (one colour) is a scissored
 * clear. Otherwise one full-screen pass evaluates the paper
 * family's own modules (paperGround: ramp, relief, grain, hatch, coast, wood wash; paperMarks: plain wood marks under
 * 4 m per pixel; paperFinish: cavern ink, coast blend) at each pixel of the frame from the world grids, and lights the
 * result as the baked tiles are lit (materialLight.ts, unlit and hillshade modes).
 *
 * There is no tile, no tier and no bake budget: a pan or a zoom only changes four uniforms, the detail follows the
 * pixel footprint continuously, and another paper look is new uniforms over the same grids (GroundInputs keeps a grid
 * whose raster did not change).
 *
 * Scalloped marks (Engraving) gather 49 crowns and sort them for each pixel: that recipe, every other family,
 * and the tilted frames (the drape over the relief mesh) stay with the baked layer this one wraps. Under a direct look
 * at rest it gets only frameless idle slices (family prewarm, this look's root, the tilt relief), never view tiles. A
 * baked look replaces the direct picture only once the baker holds that look's own root.
 */
import MAIN from './directGround.glsl?raw';
import COMMON from '../ground/glsl/common.glsl?raw';
import { MOONLIGHT_GLSL } from '../materialLook';
import { glslSamplers, inputSections, orderModules } from '../ground/assemble';
import { GROUND_MODULES } from '../ground/moduleRegistry';
import { GroundInputs } from '../ground/inputs';
import { acquireGroundPrograms, setGroundUniform, type GroundProgram, type GroundPrograms } from '../ground/programs';
import { PAPER_MARK_FOOTPRINT, paperSymbolMode, type PaperRecipeJson } from '../ground/modules/paper/paper';
import { allocateBakeTexture, releaseBakeTexture, type BakeTexture } from '../ground/storage';
import type { AnyGroundBakeContext, AnyGroundModule, GroundBakeContext, GroundInput } from '../ground/module';
import { canvasColor } from '../gpu/colors';
import { contextGeneration } from '../gpu/context';
import { GpuStageError } from '../gpu/submission';
import { DirectCache } from './directCache';
import { GroundMiniature } from './groundMiniature';
import { ROOT_SIDE } from './groundPages';
import { MATERIAL_ROOT_PIXELS, MATERIAL_TILE_GUTTER, type LiveFrame, type LiveGroundOptions, type LiveLayer, type LiveLayerStats } from './contract';
import type { createLiveGroundLayer } from './groundLayer';

type BakedGround = ReturnType<typeof createLiveGroundLayer>;

const HEADER = '#version 300 es\nprecision highp float;\nprecision highp int;\nprecision highp sampler2D;\nprecision highp usampler2D;\n';
/** Byte grids read through inputs.glsl's shared `bytes` section. */
const BYTE_GRIDS = new Set<GroundInput>(['forest', 'bank', 'occupation', 'landDetail']);

export interface DirectProgramSource {
  source: string;
  modules: readonly AnyGroundModule[];
  required: ReadonlySet<GroundInput>;
  samplers: readonly string[];
}

let assembled: DirectProgramSource | undefined;
/** The fragment source of the direct pass: the common bake API, the input sections its modules read, the paper
 * modules in dependency order, then directGround.glsl. Built once: every paper look shares it. */
export function directPaperProgram(): DirectProgramSource {
  if (assembled) return assembled;
  const modules = orderModules(['paperGround', 'paperMarks', 'paperFinish'], GROUND_MODULES);
  const required = new Set<GroundInput>(modules.flatMap(module => module.inputs));
  const { preamble, sections } = inputSections();
  const wanted = new Set<string>([...required, ...([...required].some(input => BYTE_GRIDS.has(input)) ? ['bytes'] : [])]);
  const chosen = [...sections].filter(([name]) => wanted.has(name)).map(([, text]) => text);
  const source = [HEADER, COMMON, preamble, ...chosen, MOONLIGHT_GLSL, ...modules.map(module => `// module ${module.name}\n${module.glsl}`), MAIN].join('\n');
  return (assembled = { source, modules, required, samplers: glslSamplers(source) });
}

const directContexts = new WeakMap<AnyGroundBakeContext, AnyGroundBakeContext | null>();
/** The context the direct pass draws for a bake context, or undefined when the baker must draw it: a recipe of another
 * family, or scalloped wood marks. Without symbols the occupation grid is never read (uPaperSymbols 0): it is left out,
 * so the inputs neither build its mips nor upload it. */
export function directPaperContext(context: AnyGroundBakeContext): AnyGroundBakeContext | undefined {
  let direct = directContexts.get(context);
  if (direct === undefined) {
    direct = null;
    const symbols = context.recipe.kind === 'paper' ? paperSymbolMode(context as GroundBakeContext<PaperRecipeJson>) : 2;
    if (symbols === 1 || (symbols === 0 && !context.source.occupation)) direct = context;
    else if (symbols === 0) direct = { ...context, source: { ...context.source, occupation: undefined } };
    directContexts.set(context, direct);
  }
  return direct ?? undefined;
}

/** World x, y of pixel (0, 0), metres per pixel, and the row flip of directGround.glsl's uDirectView. */
type DirectView = readonly [number, number, number, number];
/** directGround.glsl uDirectCrowns. */
const OPAQUE = 0,
  CROWNS_IN_ALPHA = 1,
  CROWNS_ALONE = 2;

/** The ground layer of the compositor: the baked one's interface, and the crowns the paper looks lay over their vector water. */
export type DirectGround = BakedGround & { crownsOverWater(frame: LiveFrame): (() => void) | undefined };

export function createDirectGroundLayer(gl: WebGL2RenderingContext, options: LiveGroundOptions, baked: BakedGround): DirectGround {
  const program = directPaperProgram();
  const stats: LiveLayerStats = { drawCalls: 0, triangles: 0, ms: 0, direct: 1, pending: 0, fading: 0, tiles: 0, presentedRevision: -1, materialPending: 0 };
  const miniature = new GroundMiniature(gl);
  /** The paper of a moving view: only the cells a pan or zoom exposes are rendered (directCache.ts). */
  const cache = new DirectCache(gl, baked.yieldTopView);
  let programs: GroundPrograms | undefined;
  let linked: GroundProgram | undefined;
  let inputs: GroundInputs | undefined;
  let failure: GpuStageError | undefined;
  let submitted = false;
  /** The bake context whose inputs are on the GPU (the one drawn), its revision, and the milestones sent for it. */
  const drawing = new Retained<number, AnyGroundBakeContext>();
  let familyReady = -1;
  let rootPresented = -1;
  let miniatureRevision = -1;
  let miniatureTarget: { texture: BakeTexture; framebuffer: WebGLFramebuffer } | undefined;
  let paperCss = '';
  let paper: [number, number, number] = [1, 1, 1];
  /** The last frame was drawn by the direct pass (the baked layer's stats describe the others). */
  let drewDirect = false;
  /** Where the ground of the last direct frame came from (crownsOverWater). */
  let crownSource: 'grid' | 'pass' | undefined;
  /** The last look the direct pass drew as the current one: it stands in, until the next look can be drawn, rather
   * than a baked root of an older look. */
  let lastDrawn: 'flat' | 'paper' | undefined;
  let shownFlat: readonly number[] | undefined;

  /** The revision and its direct context, when the current look is one the direct pass draws; `flat` is the albedo
   * of a flat recipe (a paper look without ramp, relief, grain or symbols), one colour. */
  type DirectLook = { revision: number; context: AnyGroundBakeContext; flat?: readonly number[] };
  let lookupContext: AnyGroundBakeContext | undefined,
    lookupRevision = -1,
    directLook: DirectLook | undefined;
  function current(): DirectLook | undefined {
    const renderer = options.renderer(),
      context = renderer?.groundBake()?.context;
    if (!renderer || !context) return undefined;
    const revision = renderer.contentRevision();
    if (failure?.revision === revision) return undefined;
    if (lookupContext !== context || lookupRevision !== revision) {
      lookupContext = context;
      lookupRevision = revision;
      const paper = context.recipe.kind === 'flat' ? context : directPaperContext(context);
      directLook = paper ? { revision, context: paper, flat: context.recipe.kind === 'flat' ? context.recipe.albedo : undefined } : undefined;
    }
    return directLook;
  }

  /** Inputs of some paper look are on the GPU and the program is linked: the pass can draw (the current look, or the
   * previous paper look while the current one uploads). */
  const drawable = (): boolean => !!linked && !!drawing.shown;

  /** A flat look is the map square in one colour: a scissored clear, lit as the flat normal is (no hillshade gain). */
  function fill(frame: LiveFrame, albedo: readonly number[]): void {
    const [sx, sy, tx, ty] = frame.worldToPixel,
      size = options.mapSize();
    const x0 = Math.max(0, Math.round(tx)),
      x1 = Math.min(frame.width, Math.round(size * sx + tx)),
      y0 = Math.max(0, Math.round(ty)),
      y1 = Math.min(frame.height, Math.round(size * sy + ty));
    if (x1 <= x0 || y1 <= y0) return;
    const [r, g, b] = albedo.map(v => Math.min(1, Math.max(0, v)));
    const night = options.renderer()?.lighting().night;
    // materialLook.ts MOONLIGHT_GLSL
    const y = 0.35 + 0.2126 * r + 0.7152 * g + 0.0722 * b;
    if (night) gl.clearColor(r * 0.16 + 0.018 * y, g * 0.23 + 0.029 * y, b * 0.38 + 0.065 * y, 1);
    else gl.clearColor(r, g, b, 1);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(x0, frame.height - y1, x1 - x0, y1 - y0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.disable(gl.SCISSOR_TEST);
  }

  function paperRgb(): [number, number, number] {
    const css = options.paper();
    if (css !== paperCss) {
      paperCss = css;
      const rgba = canvasColor(css);
      paper = rgba && rgba !== 'invalid' ? [rgba[0], rgba[1], rgba[2]] : [1, 1, 1];
    }
    return paper;
  }

  /** Links the program (in parallel where the driver can), then uploads the grids of `context`. True once both are done. */
  function prepare(context: AnyGroundBakeContext, revision: number, deadline: number): boolean {
    const ticket = drawing.request(revision, context);
    const generation = contextGeneration(gl);
    if (programs?.generation !== generation) {
      programs?.release(false);
      programs = acquireGroundPrograms(gl, generation);
      linked = undefined;
    }
    if (!linked) {
      const started = programs.start(program.source, () => (submitted = true));
      const state = programs.settle(started, 'direct paper');
      if (state === 'failed') throw new GpuStageError('link', 'ground', 'The direct paper ground program failed to link', generation, revision);
      if (state === 'pending') return false;
      linked = started;
      gl.useProgram(linked.handle);
      program.samplers.forEach((name, unit) => {
        const sampler = linked!.uniforms.get(name);
        if (sampler) gl.uniform1i(sampler.location, unit);
      });
      gl.useProgram(null);
    }
    inputs ??= new GroundInputs(gl);
    const before = inputs.submissionCount;
    const done = inputs.update(context, program.modules, program.required, deadline);
    if (inputs.submissionCount !== before) submitted = true;
    if (!done) return false;
    if (!drawing.current) {
      drawing.promote(ticket, context);
      // New uniforms: the program binds them on its next draw.
      linked.bound = undefined;
    }
    return true;
  }

  /** One full-target pass of the current inputs. The caller binds the target and its viewport. */
  function pass(view: DirectView, mapSize: number, lit: boolean, crowns = OPAQUE): void {
    const handle = linked!,
      values = inputs!.uniforms();
    gl.useProgram(handle.handle);
    if (handle.bound !== values) {
      for (const name in values) setGroundUniform(gl, handle, name, values[name]);
      handle.bound = values;
    }
    const light = options.renderer()?.lighting();
    setGroundUniform(gl, handle, 'uDirectView', view);
    setGroundUniform(gl, handle, 'uDirectMap', [0, 0, mapSize, mapSize]);
    setGroundUniform(gl, handle, 'uDirectSun', light ? [...light.direction, light.strength] : [0, 0, 1, 0]);
    setGroundUniform(gl, handle, 'uDirectMode', lit && light?.mode === 'hillshade' ? 1 : 0);
    setGroundUniform(gl, handle, 'uDirectNight', lit && light?.night ? 1 : 0);
    setGroundUniform(gl, handle, 'uDirectCrowns', crowns);
    program.samplers.forEach((name, unit) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, inputs!.texture(name) ?? null);
    });
    // The ground is opaque: no blending reads the target back. The crowns alone lie over the water.
    if (crowns !== CROWNS_ALONE) gl.disable(gl.BLEND);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.enable(gl.BLEND);
    for (let unit = program.samplers.length - 1; unit >= 0; unit--) {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, null);
    }
    gl.useProgram(null);
  }

  /** A frame from the retained grid (directCache.ts), keyed by everything the pass reads besides the view. At rest the
   * grid is shown at its own footprint, so the frame that ends a pan is the same picture as the moving ones. Export
   * frames draw the exact pass. */
  function cached(frame: LiveFrame): boolean {
    if (frame.exportBackground !== undefined) return false;
    const light = options.renderer()?.lighting(),
      mapSize = options.mapSize();
    const key = [drawing.shown, inputs!.uniforms(), mapSize, light?.mode, light?.night, light?.strength, ...(light?.direction ?? [])];
    const drawn = cache.draw({ worldToPixel: frame.worldToPixel, width: frame.width, height: frame.height, mapSize, now: frame.now }, frame.target, key, view => pass(view, mapSize, true, CROWNS_IN_ALPHA), !frame.moving);
    stats.cachedCells = cache.rendered;
    return drawn;
  }

  /** The bare albedo of the whole map at the root's size and gutter, copied for the overview without a stall. */
  function startMiniature(): void {
    if (!miniatureTarget) {
      const texture = allocateBakeTexture(gl, { owner: 'ground:miniature', priority: 'optional', format: 'RGBA8', width: ROOT_SIDE, height: ROOT_SIDE, layers: 1 });
      const framebuffer = gl.createFramebuffer();
      if (!framebuffer) {
        releaseBakeTexture(gl, texture);
        return;
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
      gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, texture.handle, 0, 0);
      miniatureTarget = { texture, framebuffer };
    }
    const size = options.mapSize(),
      metres = size / MATERIAL_ROOT_PIXELS;
    gl.bindFramebuffer(gl.FRAMEBUFFER, miniatureTarget.framebuffer);
    gl.viewport(0, 0, ROOT_SIDE, ROOT_SIDE);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    pass([-MATERIAL_TILE_GUTTER * metres, -MATERIAL_TILE_GUTTER * metres, metres, 0], size, false);
    miniature.start(miniatureTarget.texture.handle, 0, ROOT_SIDE, drawing.key!);
    submitted = true;
  }

  function releaseMiniature(): void {
    miniature.release();
    if (miniatureTarget) {
      if (!gl.isContextLost()) gl.deleteFramebuffer(miniatureTarget.framebuffer);
      releaseBakeTexture(gl, miniatureTarget.texture);
    }
    miniatureTarget = undefined;
  }

  /** The previous direct look can still be drawn. */
  const standIn = (): boolean => lastDrawn === 'flat' || (lastDrawn === 'paper' && drawable());
  /** The revision the baker's last work slice started on: its `materialPending` is 0 when its root was that one's. */
  let bakedRevision = -1;
  /** The baker's root is the current revision's, not a root of an older look. */
  const bakedCurrent = (): boolean => bakedRevision === options.renderer()?.contentRevision() && baked.stats?.().materialPending === 0;
  function bakedWork(budgetMs: number, frame: LiveFrame | undefined, directIdle = false): boolean {
    bakedRevision = options.renderer()?.contentRevision() ?? -1;
    const more = baked.work?.(budgetMs, frame, directIdle) ?? false;
    submitted ||= baked.submittedWork?.() ?? true;
    return more;
  }

  /** The direct pass draws the top view of this frame: the current look, or the previous direct look until the next
   * one can be drawn. A baked look takes over only with its own root: an older look's root left in the baker (Painted
   * map between Topographic and Satellite) is never shown. */
  function directFrame(frame: LiveFrame): boolean {
    if (frame.camera.tilted) return false;
    const now = current();
    if (now) return !!now.flat || drawable() || standIn();
    return standIn() && !(baked.ready(frame) && bakedCurrent());
  }

  function draw(frame: LiveFrame): void {
    const started = performance.now();
    const [sx, sy, tx, ty] = frame.worldToPixel;
    if (frame.exportBackground !== false) {
      const [r, g, b] = paperRgb();
      gl.clearColor(r, g, b, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
    const now = current();
    const currentPaper = !!now && !now.flat && drawable() && drawing.matches(now.revision, now.context);
    const flat = now?.flat ?? (!currentPaper && lastDrawn === 'flat' ? shownFlat : undefined);
    stats.cachedCells = -1;
    crownSource = undefined;
    if (flat) fill(frame, flat);
    else if (cached(frame)) crownSource = 'grid';
    else {
      pass([-tx / sx, -ty / sy, 1 / sx, frame.height], options.mapSize(), true);
      crownSource = 'pass';
    }
    if (now?.flat) {
      shownFlat = now.flat;
      lastDrawn = 'flat';
    } else if (currentPaper) lastDrawn = 'paper';
    stats.drawCalls = 1;
    stats.triangles = 2;
    stats.ms = performance.now() - started;
    const presented = now && (now.flat || drawing.matches(now.revision, now.context)) ? now.revision : -1;
    stats.presentedRevision = presented;
    stats.materialPending = Number(presented < 0);
    if (presented >= 0 && rootPresented !== presented) {
      rootPresented = presented;
      options.renderer()?.milestone?.({ kind: 'root-presented', revision: presented, generation: contextGeneration(gl), at: performance.now() });
      // The next work slice, after a frame, copies the miniature.
      options.invalidate();
    }
  }

  /** The crowns of the bank trees again, over the water just drawn: from the grid the ground of this frame was shown from,
   * or by the exact pass where it was drawn directly. */
  function crownsOverWater(frame: LiveFrame): (() => void) | undefined {
    if (!drewDirect || !crownSource || !directPaperMarks()) return undefined;
    const [sx, sy, tx, ty] = frame.worldToPixel;
    if (sx <= 0 || 1 / sx >= PAPER_MARK_FOOTPRINT) return undefined;
    return crownSource === 'grid' ? () => cache.drawCrowns() : () => pass([-tx / sx, -ty / sy, 1 / sx, frame.height], options.mapSize(), true, CROWNS_ALONE);
  }
  /** The picture on screen has plain wood marks at all. */
  const directPaperMarks = (): boolean => !!drawing.shown && !!inputs && paperSymbolMode(drawing.shown as GroundBakeContext<PaperRecipeJson>) === 1;

  function work(budgetMs: number, frame: LiveFrame | undefined): boolean {
    const renderer = options.renderer();
    if (!renderer || gl.isContextLost()) return false;
    const copy = miniature.poll();
    if (copy && copy.revision === drawing.key) renderer.rootBaked(copy.revision, copy.albedo, copy.side);
    const now = current();
    if (!now) return false;
    if (now.flat) {
      if (familyReady !== now.revision) {
        familyReady = now.revision;
        renderer.milestone?.({ kind: 'family-ready', revision: now.revision, generation: contextGeneration(gl), family: 'flat', at: performance.now() });
        options.invalidate();
      }
      if (rootPresented === now.revision && miniatureRevision !== now.revision) {
        miniatureRevision = now.revision;
        const albedo = new Uint8Array(ROOT_SIDE * ROOT_SIDE * 4),
          [r, g, b] = now.flat.map(v => Math.round(Math.min(1, Math.max(0, v)) * 255));
        for (let i = 0; i < albedo.length; i += 4) albedo.set([r, g, b, 255], i);
        renderer.rootBaked(now.revision, albedo, ROOT_SIDE);
      }
      return false;
    }
    try {
      if (!prepare(now.context, now.revision, performance.now() + budgetMs)) return true;
    } catch (error) {
      // The baked layer draws this look from now on: the page shows it, only slower.
      drawing.reject(drawing.request(now.revision, now.context));
      failure = error instanceof GpuStageError ? error : new GpuStageError('inputs', 'ground', String(error), contextGeneration(gl), now.revision, undefined, { cause: error });
      console.warn('Direct paper ground unavailable, the baked ground draws the paper looks.', error);
      options.invalidate();
      return false;
    } finally {
      gl.bindFramebuffer(gl.FRAMEBUFFER, frame?.target ?? null);
    }
    if (familyReady !== now.revision) {
      familyReady = now.revision;
      renderer.milestone?.({ kind: 'family-ready', revision: now.revision, generation: contextGeneration(gl), family: 'paper', at: performance.now() });
      options.invalidate();
    }
    // The overview's miniature once the root of this revision is on screen, as the baked layer sends it.
    if (rootPresented === now.revision && miniatureRevision !== now.revision && !frame?.moving) {
      miniatureRevision = now.revision;
      try {
        startMiniature();
      } catch (error) {
        // Only the overview misses it (no room in the ledger): the ground is shown regardless.
        console.warn('Direct paper ground: no miniature.', error);
      } finally {
        gl.bindFramebuffer(gl.FRAMEBUFFER, frame?.target ?? null);
        if (frame) gl.viewport(0, 0, frame.width, frame.height);
      }
    }
    if (miniature.pending) options.invalidate();
    return false;
  }

  return {
    name: 'ground',
    tilts: true,
    covers: tilted => (tilted ? baked.covers(true) : !!current()?.flat || drawable() || standIn() || baked.covers(false)),
    eraseTownCanopy: (viewport, town, width, height) => {
      if (!drewDirect) baked.eraseTownCanopy(viewport, town, width, height);
    },
    overlaysUnderCanopy: frame => !directFrame(frame) && baked.overlaysUnderCanopy(frame),
    eraseOverlayCanopy: frame => baked.eraseOverlayCanopy(frame),
    yieldTopView: baked.yieldTopView,
    crownsOverWater,
    materialLight: () => baked.materialLight?.(),
    drawAtmosphere: baked.drawAtmosphere,

    ready(frame) {
      return frame.width > 0 && (directFrame(frame) || baked.ready(frame));
    },

    draw(frame) {
      drewDirect = directFrame(frame);
      if (drewDirect) draw(frame);
      else baked.draw(frame);
    },

    work(budgetMs, frame) {
      submitted = false;
      const started = performance.now();
      // The baked layer works for what it draws: tilted frames, and the looks the direct pass cannot draw.
      const direct = frame?.camera.tilted ? false : !!current();
      if (direct) baked.yieldTopView();
      const pending = direct ? work(budgetMs, frame) : bakedWork(budgetMs, frame);
      // Under a direct look at rest, the rest of the slice goes to the baker without a frame: it warms the default
      // family (the first switch to Satellite), bakes this look's root and prepares the relief (the first tilt), and
      // no view tile. Neither the view's readiness nor its frames wait for it; it asks for its own frames.
      if (direct && !pending && frame && !frame.moving && rootPresented === current()?.revision) {
        const left = budgetMs - (performance.now() - started);
        if (left > 1) bakedWork(left, undefined, true);
      }
      stats.pending = Number(direct && pending);
      // The ground's memory includes what the baked layer holds for a tilt.
      stats.bytes = baked.stats?.().bytes ?? 0;
      return pending;
    },

    submittedWork: () => submitted,
    failure: () => (current() ? undefined : baked.failure?.()),

    contextLost() {
      // Handles died with the context; its ledger forgot their charges.
      programs = linked = inputs = miniatureTarget = lastDrawn = shownFlat = undefined;
      cache.forget();
      drawing.reset();
      familyReady = rootPresented = miniatureRevision = -1;
      failure = undefined;
      miniature.forget();
      stats.presentedRevision = -1;
      baked.contextLost?.();
    },

    stats() {
      if (drewDirect) return stats;
      // The compositor keeps the keys of earlier frames: the baked frames say they are not direct.
      const own = baked.stats?.() ?? stats;
      own.direct = 0;
      return own;
    },

    dispose() {
      inputs?.dispose();
      programs?.release(gl.isContextLost());
      releaseMiniature();
      cache.dispose();
      programs = linked = inputs = undefined;
      baked.dispose();
    },
  };
}
