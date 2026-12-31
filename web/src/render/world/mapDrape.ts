/**
 * The map drape (contract.ts): what lies flat on the ground above it, baked into world tiles that the terrain of a
 * tilted frame shows over the ground tiles (terrainShader.ts). Owned by the live compositor (render/live/compositor.ts),
 * which gives it the `DrapeSource` of each flat layer in their order (the vector water, the cartography overlay, the
 * town plan), runs `work` in its slices and hands `tiles` to the frame (`LiveFrame.drape`).
 * Sources contain no names: overlay recordings discard Canvas text before making their lists, the GPU town plan
 * and water draw geometry only. Names, including flat river and street names, belong to the live text layer alone.
 *
 * One tile per key holds every source, rather than one pyramid per layer: the terrain then reads one more texture
 * whatever the number of layers, the order and the blending of the layers are settled once at the bake (each isolated
 * source is drawn in its own group and laid over with its opacity, as the compositor does in the top view), and the
 * memory is that of one pyramid. The price: a change of one source bakes the tiles again with all of them.
 *
 * The tiling is the ground's (512 pixel tiles, tier k = 2^k x 2^k tiles), so the terrain picks one tier per square for
 * both. Ground and drape pages are batched together. The atlas starts with coarse coverage,
 * and grows as visible tiles need room: up to the tilted view's own need as required storage, past it as optional cache. Idle overhead work prepares and retains only coarse coverage; the atlas
 * can keep previously visited detail until the shared budget needs its memory.
 * A tilted view of 1600 x 1000 CSS pixels
 * over a 40 km map draws up to 59 distinct tiles at one device pixel per CSS pixel and 102 at two (41 and 75 at 55 degrees;
 * tests/world.drapeBudget.test.ts), in either quality, plus the 5 coarse tiles and the layer a bake goes into. A
 * view of 2560 x 1440 at 55 or 70 degrees asks for up to 95 at one device pixel and 177 at two. If the budget fills,
 * the nearest tiles take priority and far squares use their ancestors (`stats.full`).
 *
 * Baking: `work` bakes what the squares of the last tilted frame asked for (tilePyramid.ts: tier 0 first, then the
 * covers two tiers up of the tiles with nothing nearer, then the closest visible squares), one
 * step per slice while the view moves. A tile is baked by each source in turn painting its retained picture
 * of the tile's square with its own GPU renderer in this context, into a layer no tile is shown from; a source whose
 * picture is long to make paints it in steps, and the bake then spans several slices (`baking`). A change to a source's
 * paint inputs queues new tiles while those already on screen keep showing. Least recently shown tiles are evicted; tiers 0
 * and 1 never, nor a tile the last frame shows. The atlas grows before evicting when the budget allows, so revisiting
 * an orbit or zoom level can reuse the tiles of the earlier view.
 *
 * Line widths: tier k has 512 * 2^k / mapSize pixels per metre, and the terrain picks for a square the coarsest tier
 * at least as dense as the screen at the square's nearest corner (footprint.ts): across the view axis a tile texel is
 * between a half and one screen pixel there (down to about a third at the far corner of the square). A source draws a
 * tile as the top view of 1 / DRAPE_LINE_SCALE of the tile's density, stretched: what the map sizes in screen pixels
 * (road casings, hairlines, symbols) is DRAPE_LINE_SCALE wider in texels, so on screen between 0.67 and 1.33 of its
 * width in the top view instead of 0.5 to 1. Each tier is drawn anew for its own scale: a road keeps its width in
 * pixels from the foreground to the horizon, as it does across the zooms of the top view, and the generalisation of
 * the cartography (which roads, which fields) follows the distance.
 */
import { gpuContext } from '../gpu/context';
import { resetLiveState, type CoverageQuery } from '../live/contract';
import { createIsolatedGroup, type GroupTarget } from '../live/isolatedGroup';
import { MAX_SCALE, type Rect4 } from '../view';
import { CROWN_COVERAGE, type DrapeCanvas, type DrapeFrame, type DrapeKey, type DrapeSource, type DrapeTile, type DrapeTiles } from './contract';
import { DrapeAtlas } from './drapeAtlas';
import { TilePyramid, tileKey } from './tilePyramid';
import { startVolumeProgram, volumeProgramLinked } from './volumes';

/** Device pixels of a tile: the ground's (groundLayer.ts), so both pyramids share their tiers. */
const TILE = 512;
const TILE_BYTES = TILE * TILE * 4;
/** How much wider than in a top view of the tile's own density the sources draw what is sized in screen pixels. */
const DRAPE_LINE_SCALE = 4 / 3;
/** Tiers 0 and 1 (5 tiles) are baked whatever the view and never evicted. */
export const DRAPE_COARSE_TIERS = 2;
const COARSE_LAYERS = (4 ** DRAPE_COARSE_TIERS - 1) / 3 + 1;
const MAX_TIER = 20;
/** A source that is not ready is asked again after this delay. */
const RETRY_MS = 50;
/** Storage pressure can change as the other context owners release their candidates. */
const ALLOCATION_RETRY_MS = 500;
/** Slices in a row that may retry a refused or capped atlas without a bake or a camera move in between: a device
 * whose memory is really exhausted then stops asking (`stats.withheld` says what waits) instead of spinning. */
const FULL_RETRIES = 4;
/** Tiles a slice may pass over because a source cannot start them yet (a town plan under way): each costs one `ready`
 * of every source. They are asked again after RETRY_MS, when the slice clears them. */
const DEFERRALS_PER_SLICE = 8;
/** Tiles baked to their end in one slice, when the slice has the time. */
const TILES_PER_SLICE = 4;

/** Baseline cache size (one MiB per layer). Two visited footprints can grow past it within the context budget. */
export const drapeLayers = (quality: 'full' | 'light'): number => (quality === 'light' ? 144 : 192) - COARSE_LAYERS;

export const DRAPE_PUT_VS = `#version 300 es
uniform vec4 uRect;
uniform vec4 uUv;
out vec2 vUv;
void main() {
  vec2 c = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1));
  vUv = mix(uUv.xy, uUv.zw, c);
  gl_Position = vec4(mix(uRect.xy, uRect.zw, c), 0.0, 1.0);
}`;
export const DRAPE_PUT_FS = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform float uOpacity;
in vec2 vUv;
out vec4 outColor;
void main() { outColor = texture(uTex, vUv) * uOpacity; }`;

interface GlState {
  /** Framebuffer of the layer being baked. */
  layer: WebGLFramebuffer;
  program: WebGLProgram;
  uRect: WebGLUniformLocation | null;
  uUv: WebGLUniformLocation | null;
  uOpacity: WebGLUniformLocation | null;
  vao: WebGLVertexArrayObject;
}

export interface MapDrapeStats {
  /** Tiles baked (stale ones included) and tiles the drape can hold. */
  tiles: number;
  capacity: number;
  /** GPU bytes of the sampled atlas pages. */
  bytes: number;
  /** Tiles the last tilted frame wanted (and coarse tiles) still to bake. */
  pending: number;
  /** 1 when the last slice found no layer for a tile: the frame shows more tiles than the drape holds. */
  full: number;
  /** Wanted tiles left unbaked because the atlas is full and gave up retrying (0 otherwise): the view is not settled. */
  withheld: number;
  /** Tiles baked since the context was created, the main-thread time of the last one, and the longest step. */
  baked: number;
  /** Bakes that replaced a resident tile after its paint inputs changed. */
  repainted: number;
  /** The paint inputs that last invalidated the whole atlas. */
  invalidatedBy?: string;
  bakeMs: number;
  stepMs: number;
}

interface MapDrapeOptions {
  /** Side of the map in metres (0: no map). */
  mapSize(): number;
  /** Asks for a new frame (a tile arrived). */
  invalidate(): void;
  /** Tilt uses its own tile-sized paint target. The compositor can return the unused overhead targets under pressure. */
  releaseFlatTargets?(): void;
}

/** The tile being baked, across slices: its key, the layer it goes into, the source it has reached and how many times
 * that source has painted, the main-thread time spent so far. */
interface Baking {
  tier: number;
  ix: number;
  iy: number;
  slot: number;
  coverage: number;
  source: number;
  step: number;
  ms: number;
}

export class MapDrape {
  readonly stats: MapDrapeStats = { tiles: 0, capacity: 0, bytes: 0, pending: 0, full: 0, withheld: 0, baked: 0, repainted: 0, bakeMs: 0, stepMs: 0 };
  /** The tiles as the terrain of a tilted frame reads them. */
  readonly tiles: DrapeTiles;
  readonly captureTiles: DrapeTiles;
  private state?: GlState;
  private program?: WebGLProgram;
  private readonly atlas: DrapeAtlas;
  private readonly pyramid = new TilePyramid(DRAPE_COARSE_TIERS);
  private readonly group: ReturnType<typeof createIsolatedGroup>;
  private openedGroup?: GroupTarget;
  /** Map side the tiles were baked for; they are dropped when it changes. */
  private gridSize = 0;
  private readonly seen: { key: DrapeKey; source: DrapeSource; revision?: number }[] = [];
  private readonly keys: DrapeKey[] = [];
  private blockedUntil = 0;
  /** When the tiles deferred for a source not ready are asked again (TilePyramid.deferred). */
  private deferredUntil = 0;
  private retryLayersAt = 0;
  private compactAfter = 0;
  private compactTimer?: ReturnType<typeof setTimeout>;
  /** Slices in a row that ended full without a bake, a resize or a moving frame (FULL_RETRIES). */
  private fullRetries = 0;
  private painted = false;
  private wasTilted = false;
  private baking?: Baking;
  /** The tile being baked, as the sources see it. */
  private readonly queries: (CoverageQuery | undefined)[] = [];
  private readonly coverageRevisions: number[] = [];
  private readonly maskFor = (tier: number, x: number, y: number, held: number, channels = -1): number => {
    if (!tier) return 0; // The pinned root must always carry the full plan.
    const side = this.gridSize / 2 ** tier;
    let mask = 0;
    const minX = x * side,
      minY = y * side,
      maxX = (x + 1) * side,
      maxY = (y + 1) * side;
    for (let i = 0; i < this.queries.length; i++) {
      const query = this.queries[i],
        bit = 1 << i;
      if (!(channels & bit)) continue;
      // A prepared upright stand can bridge the end of a gesture without baking its flat marks back in.
      if (query?.covers(minX, minY, maxX, maxY) || (held & bit && query?.soon?.(minX, minY, maxX, maxY))) mask |= bit;
    }
    return mask;
  };
  private readonly rect = { minX: 0, minY: 0, maxX: 1, maxY: 1 };
  private readonly canvas: DrapeCanvas & { scale: number; step: number; coverage: number };

  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly options: MapDrapeOptions,
  ) {
    this.group = createIsolatedGroup(gl, 'drape:group');
    this.atlas = new DrapeAtlas(gl, TILE);
    const pyramid = this.pyramid;
    this.tiles = {
      tilePixels: TILE,
      mapSize: () => this.gridSize,
      finestTier: dpr => this.finestTier(dpr),
      revision: () => {
        this.refreshCoverage();
        return pyramid.revision;
      },
      begin: () => pyramid.begin(),
      recent: (tier, x, y, out) => pyramid.recent(tier, x, y, out) && this.atlas.location(out.layer, out),
      resolve: (squareTier: number, sx: number, sy: number, tier: number, priority: number, out: DrapeTile, retainFiner?: boolean) => pyramid.resolve(squareTier, sx, sy, tier, priority, out, retainFiner) && this.atlas.location(out.layer, out),
      // The atlas may have grown since: the layer keeps its number, not its page.
      hold: (tile, slot) => pyramid.hold(tile, slot) && this.atlas.location(slot, tile),
      pageCount: () => this.atlas.pageCount,
      page: index => this.atlas.page(index),
    };
    this.captureTiles = { ...this.tiles, recent: undefined, begin() {}, resolve: (tier, x, y, wanted, _priority, out) => pyramid.read(tier, x, y, wanted, out) && this.atlas.location(out.layer, out) };
    this.canvas = {
      rect: this.rect,
      coverage: 0,
      pixels: TILE,
      scale: 1,
      step: 0,
      put: (texture, uWest, vNorth, uEast, vSouth, opacity, uMin, vMin, uMax, vMax) => this.put(texture, uWest, vNorth, uEast, vSouth, opacity, uMin, vMin, uMax, vMax),
      group: () => this.openGroup(),
      putGroup: opacity => this.putGroup(opacity),
    };
  }

  get magnifiedInk(): boolean {
    return this.pyramid.hasMagnifiedInk;
  }

  private sources: readonly DrapeSource[] = [];
  private coverageDeferred = false;
  private refreshCoverage(): void {
    const sources = this.sources,
      pyramid = this.pyramid;
    let coverageChanged = false,
      channels = 0;
    for (const source of sources)
      if (source.coverage)
        for (const { channel, query } of source.coverage) {
          channels |= 1 << channel;
          // Keep the live callbacks attached even when a town or a new
          // look arrives mid-gesture. The full table waits until rest.
          if (this.coverageDeferred && !(CROWN_COVERAGE & (1 << channel))) continue;
          const current = query(),
            revision = current?.revision() ?? -1;
          if (this.queries[channel] !== current || this.coverageRevisions[channel] !== revision) coverageChanged = true;
          this.queries[channel] = current;
          this.coverageRevisions[channel] = revision;
        }
    for (let i = 0; i < this.queries.length; i++)
      if (!(channels & (1 << i)) && this.queries[i]) {
        this.queries[i] = undefined;
        coverageChanged = true;
      }
    // The bake under way goes on: a coverage that flips with the camera every frame abandoned it every frame, and the
    // tile never landed. It lands with the coverage it was painted for and is baked again in place (TilePyramid).
    if (coverageChanged) pyramid.updateCoverage(this.maskFor);
  }

  /** Finest tier baked at this pixel ratio: the ground's (the zoom limit of the 2D map). */
  private finestTier(dpr: number): number {
    return this.gridSize > 0 ? Math.max(0, Math.min(MAX_TIER, Math.ceil(Math.log2((MAX_SCALE * dpr) / (TILE / this.gridSize)) - 1e-9))) : 0;
  }

  private ensure(): GlState | undefined {
    if (this.state) return this.state;
    const gl = this.gl;
    const program = (this.program ??= startVolumeProgram(gl, DRAPE_PUT_VS, DRAPE_PUT_FS, () => {
      this.painted = true;
    }));
    let layer: WebGLFramebuffer | null = null,
      vao: WebGLVertexArrayObject | null = null;
    try {
      if (!volumeProgramLinked(gl, program, 'Map drape')) return;
      layer = gl.createFramebuffer();
      vao = gl.createVertexArray();
      if (!layer || !vao) throw new Error('Could not create map drape draw objects');
      gl.useProgram(program);
      gl.uniform1i(gl.getUniformLocation(program, 'uTex'), 0);
      return (this.state = { layer, vao, program, uRect: gl.getUniformLocation(program, 'uRect'), uUv: gl.getUniformLocation(program, 'uUv'), uOpacity: gl.getUniformLocation(program, 'uOpacity') });
    } catch (error) {
      gl.deleteFramebuffer(layer);
      gl.deleteVertexArray(vao);
      gl.deleteProgram(program);
      this.program = undefined;
      throw error;
    } finally {
      if (layer && vao) gl.useProgram(null);
    }
  }

  private release(lost = this.gl.isContextLost()): void {
    const gl = this.gl,
      s = this.state;
    if (!lost) {
      if (s) {
        gl.deleteFramebuffer(s.layer);
        gl.deleteVertexArray(s.vao);
      }
      if (this.program) gl.deleteProgram(this.program);
    }
    this.atlas.release(lost);
    this.sources = [];
    this.queries.length = this.coverageRevisions.length = 0;
    if (lost) this.group.contextLost();
    else this.group.drop();
    this.state = undefined;
    this.program = undefined;
    this.baking = undefined;
    this.openedGroup = undefined;
    this.retryLayersAt = this.fullRetries = 0;
    this.compactAfter = 0;
    clearTimeout(this.compactTimer);
    this.compactTimer = undefined;
    this.wasTilted = false;
    this.pyramid.reset(0);
    this.stats.tiles = this.stats.capacity = this.stats.bytes = this.stats.pending = this.stats.full = this.stats.withheld = 0;
  }

  // --- the tile being baked, as the sources paint it (DrapeCanvas) ---------------------------------------------------

  private put(texture: WebGLTexture, uWest: number, vNorth: number, uEast: number, vSouth: number, opacity: number, uMin = 0, vMin = 0, uMax = 1, vMax = 1): void {
    const gl = this.gl,
      s = this.state;
    if (!s || uEast === uWest || vSouth === vNorth) return;
    // The part of the tile the texture covers: where its coordinates are inside the window, along each axis.
    const du = uEast - uWest,
      dv = vSouth - vNorth,
      a = Math.max(0, Math.min(1, Math.min((uMin - uWest) / du, (uMax - uWest) / du))),
      b = Math.max(0, Math.min(1, Math.max((uMin - uWest) / du, (uMax - uWest) / du))),
      c = Math.max(0, Math.min(1, Math.min((vMin - vNorth) / dv, (vMax - vNorth) / dv))),
      d = Math.max(0, Math.min(1, Math.max((vMin - vNorth) / dv, (vMax - vNorth) / dv)));
    if (!(b > a && d > c)) return;
    resetLiveState(gl, s.layer, TILE, TILE);
    gl.useProgram(s.program);
    gl.bindVertexArray(s.vao);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    // Row 0 of a tile is its north edge, as in the ground tiles: the north of the picture goes to the bottom of the
    // framebuffer.
    gl.uniform4f(s.uRect, a * 2 - 1, c * 2 - 1, b * 2 - 1, d * 2 - 1);
    gl.uniform4f(s.uUv, uWest + du * a, vNorth + dv * c, uWest + du * b, vNorth + dv * d);
    gl.uniform1f(s.uOpacity, opacity);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindVertexArray(null);
    gl.useProgram(null);
  }
  private openGroup(): WebGLFramebuffer {
    const gl = this.gl;
    const samples = Math.max(1, Math.min(4, gpuContext(gl).limits().maxSamples));
    const group = (this.openedGroup = this.group.ensure(TILE, TILE, samples) ?? this.group.ensure(TILE, TILE, 1));
    if (!group) throw new Error('Could not allocate a map drape paint target.');
    const fbo = group.fbo;
    resetLiveState(gl, fbo, TILE, TILE);
    gl.clearColor(0, 0, 0, 0);
    gl.clearDepth(1);
    gl.clearStencil(0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
    return fbo;
  }
  private putGroup(opacity: number): void {
    const gl = this.gl,
      target = this.openedGroup;
    this.openedGroup = undefined;
    if (!target || !(opacity > 0)) return;
    if (target.samples > 1) {
      // The blit obeys the scissor and the colour mask the source may have left.
      gl.disable(gl.SCISSOR_TEST);
      gl.colorMask(true, true, true, true);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, target.fbo);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, target.resolve);
      gl.blitFramebuffer(0, 0, TILE, TILE, 0, 0, TILE, TILE, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    }
    // Drawn with y up: its north is at v = 1.
    this.put(target.texture, 0, 1, 1, 0, Math.min(1, opacity));
  }

  // --- baking ----------------------------------------------------------------------------------------------------------

  /** Gives up the bake under way: its layer is free again. */
  private abandon(): void {
    if (this.baking) this.pyramid.discard(this.baking.slot);
    this.baking = undefined;
  }

  private sourceReady(source: DrapeSource, deadline: number): boolean {
    if (source.ready(this.canvas)) return true;
    if (!source.prepare) return false;
    try {
      if (!source.prepare(Math.max(0, deadline - performance.now()))) return false;
    } catch (error) {
      this.painted = true;
      throw error;
    }
    this.painted = true;
    return source.ready(this.canvas);
  }

  /** One step of baking: starts the tile `next` of the pyramid names when none is under way, then lets the source it
   * has reached paint once. 'baked': the tile is complete; 'more': it goes on; 'none': nothing to bake; 'wait': a
   * source is not ready; 'full': no layer can be freed for the tile. */
  private step(s: GlState, sources: readonly DrapeSource[], next: () => boolean, canGrow: boolean, deadline: number): 'baked' | 'more' | 'none' | 'wait' | 'full' {
    const gl = this.gl,
      pyramid = this.pyramid,
      canvas = this.canvas;
    let baking = this.baking;
    if (!baking) {
      if (!next()) return 'none';
      const { tier, ix, iy } = pyramid,
        rect = this.rect,
        side = this.gridSize / 2 ** tier;
      if (canGrow && pyramid.needsRoom(tier, ix, iy)) return 'full';
      rect.minX = ix * side;
      rect.minY = iy * side;
      rect.maxX = rect.minX + side;
      rect.maxY = rect.minY + side;
      // The tile has its own raster scale. Screen DPR chooses the sampled tier.
      canvas.scale = TILE / DRAPE_LINE_SCALE / side;
      canvas.step = 0;
      canvas.coverage = this.pyramid.coverageFor(tier, ix, iy);
      // Asked first: a tile is baked with all its sources or not at all, and a refusal must not cost an eviction.
      for (let i = 0; i < sources.length; i++) if (!this.sourceReady(sources[i], deadline)) return 'wait';
      const slot = pyramid.spare(tier, ix, iy);
      if (slot < 0) return 'full';
      this.atlas.attach(s.layer, slot);
      resetLiveState(gl, s.layer, TILE, TILE);
      gl.clearColor(0, 0, 0, 0);
      this.painted = true;
      gl.clear(gl.COLOR_BUFFER_BIT);
      baking = this.baking = { tier, ix, iy, slot, coverage: canvas.coverage, source: 0, step: 0, ms: 0 };
    }
    if (baking.source < sources.length) {
      // A source that starts after another is asked again: the bake spans slices, and the source's own work between
      // them may have changed what it was ready with (the town's tables), which `paint` would then make in one go.
      canvas.step = baking.step;
      if (baking.source > 0 && baking.step === 0 && !this.sourceReady(sources[baking.source], deadline)) return 'wait';
      resetLiveState(gl, s.layer, TILE, TILE);
      let more = false;
      try {
        this.painted = true;
        more = sources[baking.source].paint(canvas) === true;
      } finally {
        this.openedGroup = undefined;
      }
      if (more) baking.step++;
      else {
        baking.source++;
        baking.step = 0;
      }
      if (baking.source < sources.length) return 'more';
    }
    const repaint = pyramid.baked(baking.tier, baking.ix, baking.iy, baking.slot, baking.coverage);
    if (repaint) this.stats.repainted++;
    this.baking = undefined;
    return repaint === undefined ? 'full' : 'baked';
  }

  /** One slice of baking for the last frame, with the sources of the flat layers in their order, bottom first. True
   * while tiles are pending. The compositor calls this between settled overhead frames for coarse coverage.
   * A slice always makes one step so a small budget cannot starve the drape. */
  work(budgetMs: number, frame: DrapeFrame | undefined, sources: readonly DrapeSource[]): boolean {
    const gl = this.gl,
      now = performance.now(),
      pyramid = this.pyramid,
      stats = this.stats;
    this.painted = this.atlas.submitted = false;
    if (gl.isContextLost()) return false;
    if (!frame) return false;
    const tilted = frame.camera.tilted;
    this.coverageDeferred = tilted && !!frame.moving;
    // Standing trees move every frame. Reconcile their stamps on the visible
    // addresses only, leaving roads and the other coverage channels alone.
    pyramid.deferCoverage(this.coverageDeferred, CROWN_COVERAGE);
    if (!tilted && frame.moving) return false;
    if (this.wasTilted && !tilted) {
      pyramid.begin();
      if (this.baking && this.baking.tier >= DRAPE_COARSE_TIERS) this.abandon();
    }
    this.wasTilted = tilted;
    const size = this.options.mapSize();
    if (!(size > 0) || !sources.length) {
      if (this.program) {
        this.release();
        if (tilted) this.options.invalidate();
      }
      return false;
    }
    const s = this.ensure();
    if (!s) return true;
    const atlas = this.atlas;
    if (size !== this.gridSize) {
      this.gridSize = size;
      this.abandon();
      pyramid.reset(atlas.layers);
      stats.full = 0;
      this.retryLayersAt = 0;
      if (atlas.layers > COARSE_LAYERS) atlas.resize(COARSE_LAYERS, s.layer, pyramid);
    }
    if (!atlas.layers && !atlas.resize(COARSE_LAYERS, s.layer, pyramid)) return false;
    const finest = Math.min(this.finestTier(frame.dpr), tilted ? MAX_TIER : DRAPE_COARSE_TIERS - 1);
    const layers = atlas.layers;
    const cacheLimit = tilted ? drapeLayers(frame.quality) : COARSE_LAYERS;
    const fullTilt = tilted && frame.quality === 'full';
    // Growth waits for rest. A full-quality gesture also holds the entire
    // atlas, so neither the requested nor the presented footprint can resize it.
    const keepSize = fullTilt && frame.moving;
    // At high DPR a single visible footprint can exceed the historical tile cache. Count distinct requests only under pressure.
    const demand = tilted && !frame.moving && pyramid.hasMissingRequests && layers >= cacheLimit && pyramid.size >= layers - 1 ? pyramid.requestedCapacity(finest, cacheLimit) : 0;
    const limit = Math.max(cacheLimit, Math.ceil(demand / 16) * 16);
    const ledger = gpuContext(gl).ledger,
      maxLayers = gpuContext(gl).limits().maxArrayLayers;
    // The view's own need: what the last tilted frame shows and wants, with the covers of its tiles, the coarse tiers and
    // the layer of a bake, charged as required like the ground's view pages (groundLayer.ts viewPages). Grown as optional
    // storage, the atlas waited for room the other owners of the context did not give back: it stayed at a few dozen
    // layers, filled from the centre of the view outwards, and the foreground at the edges of a steep 1440p tilt kept the
    // coarse tiers, its town plan missing in tile-shaped holes.
    const viewNeed = tilted && !keepSize ? Math.min(2 * cacheLimit, Math.ceil(pyramid.requestedCapacity(finest) / 16) * 16) : 0;
    // The baseline cache is the drape's own: it holds the view just left beside this one, at a quarter of what the ground
    // pays per tile. Given up for the other owners' overdraft, every pan or turn back showed the map (rivers, roads,
    // streets) from tier 0 or 1 until its tiles were baked again.
    const reserved = fullTilt ? cacheLimit : 0;
    const growTo =
      frame.moving || now < this.retryLayersAt || this.baking
        ? 0
        : layers < viewNeed && pyramid.hasMissingRequests
          ? Math.min(viewNeed, layers + maxLayers)
          : stats.full && layers < limit
            ? Math.min(limit, layers + maxLayers, Math.max(layers + 32, pyramid.requestedCapacity(finest)))
            : // Keep a small reserve once the active view has filled most of its refinement storage.
              tilted && layers > COARSE_LAYERS && layers < cacheLimit && pyramid.size >= layers - 4 && (reserved || ledger.available() >= 16 * TILE_BYTES)
              ? Math.min(cacheLimit, layers + Math.min(maxLayers, 16))
              : 0;
    if (tilted && ((growTo - layers) * TILE_BYTES > ledger.available() || ledger.used() > ledger.limit)) this.options.releaseFlatTargets?.();
    const excess = Math.max(0, Math.ceil((ledger.used() - ledger.limit) / TILE_BYTES));
    const target = excess && !keepSize ? Math.max(COARSE_LAYERS, viewNeed, reserved, pyramid.presentedCapacity(), layers - excess) : layers;
    // A shrink allocates a replacement atlas and copies every live tile. During
    // a wheel gesture the presented footprint can drop by just a few layers
    // every frame. Let the footprint settle through short pauses and reversals.
    // A demotion to light quality still releases its storage immediately.
    if (keepSize) this.compactAfter = now + 800;
    const hold = fullTilt && now < this.compactAfter;
    if (hold && layers > target && !frame.moving && this.compactTimer === undefined) {
      // One wake-up under pressure, no polling frames while the camera is idle.
      this.compactTimer = setTimeout(
        () => {
          this.compactTimer = undefined;
          this.options.invalidate();
        },
        Math.ceil(this.compactAfter - now),
      );
    }
    if (!hold && layers > target && now >= this.retryLayersAt) {
      this.abandon();
      if (atlas.resize(target, s.layer, pyramid)) {
        this.fullRetries = 0;
        stats.capacity = atlas.layers - 1;
        stats.bytes = atlas.bytes;
        if (tilted) this.options.invalidate();
        // Present the copied picture before spending another slice replacing any of its tiles.
        return true;
      } else this.retryLayersAt = now + ALLOCATION_RETRY_MS;
    } else if (growTo) {
      const required = growTo <= Math.max(viewNeed, reserved),
        desired = required ? growTo : Math.min(growTo, layers + Math.floor(ledger.available() / TILE_BYTES));
      const smaller = Math.floor((desired + layers) / 2);
      if (desired <= layers || (!atlas.resize(desired, s.layer, pyramid, required) && !(smaller > layers && atlas.resize(smaller, s.layer, pyramid, required)))) this.retryLayersAt = now + ALLOCATION_RETRY_MS;
      else this.fullRetries = 0;
    }
    stats.capacity = atlas.layers - 1;
    stats.bytes = atlas.bytes;
    const seen = this.seen,
      keys = this.keys;
    keys.length = sources.length;
    for (let i = 0; i < sources.length; i++) {
      const key = sources[i].key(frame.camera.pitch);
      if (!key) {
        stats.pending = Math.max(1, pyramid.pending(finest));
        // Nothing can bake until the source is ready, and its own invalidate brings the next slice: the top view's
        // warm-up does not keep a work frame per refresh (a failed overlay, a town waiting for an atlas).
        return tilted;
      }
      keys[i] = key;
    }
    this.sources = sources;
    this.refreshCoverage();
    let whole = seen.length !== sources.length ? 'layers' : undefined,
      changes: Rect4[] | undefined;
    for (let i = 0; i < sources.length; i++) {
      const source = sources[i],
        key = keys[i],
        revision = source.revision?.(),
        previous = seen[i];
      if (!whole && ((previous.source === source && previous.revision !== revision) || previous.key.length !== key.length || key.some((input, j) => !Object.is(input, previous.key[j])))) {
        const boxes = previous.source === source && previous.revision !== undefined ? source.contentChanges?.(previous.revision) : undefined;
        if (!boxes || (!boxes.length && previous.revision === revision)) whole = key[0];
        else if (boxes.length) (changes ??= []).push(...boxes);
      }
      seen[i] = { key, source, revision };
    }
    seen.length = sources.length;
    if (whole) {
      if (pyramid.size) stats.invalidatedBy = whole;
      pyramid.stale();
      this.abandon();
    } else if (changes) {
      const boxes = changes;
      const affected = (tier: number, x: number, y: number): boolean => {
        const side = size / 2 ** tier,
          pad = (32 * DRAPE_LINE_SCALE * side) / TILE;
        return boxes.some(box => x * side - pad <= box.maxX && box.minX <= (x + 1) * side + pad && y * side - pad <= box.maxY && box.minY <= (y + 1) * side + pad);
      };
      pyramid.staleWhere(affected);
      const baking = this.baking;
      if (baking && affected(baking.tier, baking.ix, baking.iy)) this.abandon();
    }
    let pending = false,
      baked = 0;
    if (now < this.blockedUntil) pending = !!this.baking || pyramid.pending(finest) > 0;
    else {
      // Deferred tiles are asked again once the retry delay has passed, not every slice.
      if (pyramid.deferred.size && now >= this.deferredUntil) pyramid.deferred.clear();
      let deferrals = 0;
      const deadline = performance.now() + budgetMs;
      const canGrow = !frame.moving && stats.capacity + 1 < limit && now >= this.retryLayersAt;
      // After visible work and its parents, use spare space in the regular
      // cache for the foreground that a wider orbit would bring into view.
      const next = () => {
        if (!tilted) return pyramid.nextCoarse(finest, frame.view.cx / size, frame.view.cy / size);
        if ((atlas.layers === COARSE_LAYERS && pyramid.nextCoarse(finest)) || pyramid.next(finest)) return true;
        if (frame.moving) return false;
        return pyramid.nextParent() || (fullTilt && !pyramid.deferred.size && (!canGrow || pyramid.size < atlas.layers - 1) && pyramid.nextRetreat(frame.view.cx / size, frame.view.cy / size));
      };
      stats.full = 0;
      try {
        for (let steps = 0; ; steps++) {
          const t = performance.now();
          // Several tiles a slice while the view moves too, within its time: at one a frame, the roads and the streets of a
          // zoom stayed blurred until well after its end.
          if (steps > deferrals && (baked >= (tilted ? TILES_PER_SLICE : 1) || t >= deadline)) {
            pending = !!this.baking || next() || pyramid.deferred.size > 0;
            break;
          }
          const before = this.baking?.ms ?? 0,
            result = this.step(s, sources, next, canGrow, deadline);
          if (result === 'none') {
            // Only deferred tiles are left: asked again after the delay, not every slice.
            if (pyramid.deferred.size) {
              this.blockedUntil = this.deferredUntil;
              pending = true;
            }
            break;
          }
          if (result === 'wait') {
            // A tile not started yet (no layer taken) waits alone: the next one is tried, a few per slice.
            if (!this.baking && deferrals < DEFERRALS_PER_SLICE) {
              deferrals++;
              if (!pyramid.deferred.size) this.deferredUntil = performance.now() + RETRY_MS;
              pyramid.deferred.add(tileKey(pyramid.tier, pyramid.ix, pyramid.iy));
              continue;
            }
            this.blockedUntil = performance.now() + RETRY_MS;
            pending = true;
            break;
          }
          // No layer can be freed before the next frame marks what it still shows. At rest nothing else brings that
          // frame: the slices go on (throttled to the allocation retry) while the atlas may still grow, a few times.
          if (result === 'full') {
            stats.full = 1;
            if (frame.moving) this.fullRetries = 0;
            else if (this.fullRetries < FULL_RETRIES && (canGrow || (now < this.retryLayersAt && stats.capacity + 1 < limit))) {
              this.fullRetries++;
              this.blockedUntil = Math.max(this.blockedUntil, this.retryLayersAt);
              pending = true;
            }
            break;
          }
          const ms = performance.now() - t;
          if (ms > stats.stepMs) stats.stepMs = ms;
          if (result === 'more') this.baking!.ms = before + ms;
          else {
            stats.bakeMs = before + ms;
            stats.baked++;
            baked++;
            this.fullRetries = 0;
          }
        }
      } catch (error) {
        this.abandon();
        throw error;
      } finally {
        resetLiveState(gl, null, frame.width, frame.height);
      }
    }
    stats.tiles = pyramid.size;
    // A full atlas that gave up retrying is not settled: what waits is reported as withheld, not as nothing pending.
    const left = pyramid.pending(finest);
    stats.withheld = stats.full && !pending && !pyramid.needs(0, 0, 0) ? left : 0;
    stats.pending = stats.withheld ? 0 : left;
    if (baked && tilted) this.options.invalidate();
    return pending;
  }

  submittedWork(): boolean {
    return this.painted || this.atlas.submitted;
  }

  /** Retire the atlas when the ground or look invalidates the entire drape. */
  forget(): void {
    this.release();
  }

  /** Every GL handle is dead; the next tilted frame builds them again. */
  contextLost(): void {
    this.release(true);
    this.gridSize = 0;
    this.seen.length = 0;
    this.blockedUntil = 0;
  }

  dispose(): void {
    this.release();
    this.gridSize = 0;
  }
}
