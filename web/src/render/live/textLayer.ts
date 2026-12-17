/**
 * Live names (contract.ts): the placed names and symbols of the cartography as instanced quads from a glyph atlas.
 *
 * `work` rasterizes the glyphs of the last placement (CanvasRenderer.liveText) into the atlas and uploads their
 * instances, in slices; `draw` only submits the batches. The instances keep their anchors in map metres, so the names
 * of a placement follow the map while the view moves. They settle once they come from
 * a placement made for the frame's own view; while the instances of a new placement are prepared, those of the
 * previous one stay on screen.
 *
 * A tilted frame (render/world/contract.ts) draws the same instances with the camera of the frame, through a second
 * program (the top view keeps its own, untouched). Each instance carries the height of the terrain under its anchor,
 * read once when the instance is made:
 *  - a name with one anchor (a town, a place, a symbol) stands at its anchor on the terrain: the anchor is projected,
 *    the glyphs keep their size and their offsets in screen pixels;
 *  - a name along a path (a river, a street: one anchor per glyph) lies flat on the ground, each glyph a quad in the
 *    world at the placement's scale: it follows its path as the map does, foreshortened with it. Screen-sized glyphs
 *    on projected anchors would overlap wherever the path runs away from the eye.
 * The names are those placed for the top view of the frame's centre and scale; they fade out where the ground is seen
 * at less than about half that scale (far away, towards the horizon), where they would pile up, and are dropped
 * behind the eye. They are not hidden by the relief in front of them.
 *
 * The whole layer, toponyms and labels, softens a little as the relief rises (`tiltedNamesOpacity`) and stays
 * readable in the full 3D view, where names are edited and picked too. A turned top view keeps them.
 */
import type { Allocation } from '../gpu/allocation';
import { gpuContext } from '../gpu/context';
import { Retained } from './retained';
import { fontString } from '../labelStyles';
import type { GlyphPos, PlacedMapLabel } from '../mapLabels';
import type { LiveFrame, LiveLayer, LiveLayerStats, LiveTextOptions, LiveTextPlacement } from './contract';
import type { WorldRelief } from '../world/contract';
import { startVolumeProgram, volumeProgramLinked } from '../world/volumes';
import { GLYPH_ATLAS_SIZE, GlyphAtlas, type AtlasSprite, type TextColour } from './glyphAtlas';

type PlacementView = Pick<LiveTextPlacement, 'view' | 'w' | 'h'>;
export interface LiveGlyphAnchor {
  worldX: number;
  worldY: number;
  offsetX: number;
  offsetY: number;
  angle: number;
}

/** Mirrors CanvasRenderer.movedPlacement, including a symbol whose screen position differs from label.x/y. */
export function liveGlyphAnchor(source: PlacementView, placed: PlacedMapLabel, glyph: GlyphPos, followWorld = !!placed.path || placed.glyphs.some(g => g.a !== 0)): LiveGlyphAnchor {
  const { view, w, h } = source;
  if (followWorld) return { worldX: (glyph.x - w / 2) / view.scale + view.cx, worldY: (glyph.y - h / 2) / view.scale + view.cy, offsetX: 0, offsetY: 0, angle: glyph.a };
  if (placed.symbol?.anchor) {
    const anchor = liveSymbolAnchor(source, placed.symbol);
    return { ...anchor, offsetX: anchor.offsetX + glyph.x - placed.symbol.x, offsetY: anchor.offsetY + glyph.y - placed.symbol.y, angle: glyph.a };
  }
  const ax = placed.symbol?.x ?? (placed.label.x - view.cx) * view.scale + w / 2;
  const ay = placed.symbol?.y ?? (placed.label.y - view.cy) * view.scale + h / 2;
  return { worldX: placed.symbol ? (ax - w / 2) / view.scale + view.cx : placed.label.x, worldY: placed.symbol ? (ay - h / 2) / view.scale + view.cy : placed.label.y, offsetX: glyph.x - ax, offsetY: glyph.y - ay, angle: glyph.a };
}

export function liveSymbolAnchor(source: PlacementView, symbol: NonNullable<PlacedMapLabel['symbol']>): LiveGlyphAnchor {
  if (symbol.anchor) {
    const { x, y } = symbol.anchor;
    return { worldX: x, worldY: y, offsetX: symbol.x - ((x - source.view.cx) * source.view.scale + source.w / 2), offsetY: symbol.y - ((y - source.view.cy) * source.view.scale + source.h / 2), angle: 0 };
  }
  return { worldX: (symbol.x - source.w / 2) / source.view.scale + source.view.cx, worldY: (symbol.y - source.h / 2) / source.view.scale + source.view.cy, offsetX: 0, offsetY: 0, angle: 0 };
}

/** Floats of an instance: anchor (2), offset (2), angle, bounds (4), atlas rectangle (4), colour (4), then for the
 * tilted frames the height of the terrain at the anchor (m, at full relief) and 1 for a glyph that lies on the ground. */
const INSTANCE_FLOATS = 19;
const ATTRIBUTE_SIZES = [2, 2, 1, 4, 4, 4, 2];
/** Scale of the ground under a name over the scale at the centre of the view: names fade out between these. */
const FADE_FROM = 0.58,
  FADE_TO = 0.4;
/** Share of the relief shown (FrameCamera.rise) between which the names soften on a tilting map. */
const TILT_FADE_FROM = 0.3,
  TILT_FADE_TO = 0.9;
/** Opacity the names keep in the full 3D view: they stay readable over the relief, a little softer than from above. */
export const TILTED_NAMES_FLOOR = 0.85;
/** Opacity of the names at a rise of the relief: 1 in the top view, TILTED_NAMES_FLOOR in the 3D view; never 0, so the
 * names (and their edits) are seen and picked in both views. */
export function tiltedNamesOpacity(rise: number): number {
  const t = Math.max(0, Math.min(1, (TILT_FADE_TO - rise) / (TILT_FADE_TO - TILT_FADE_FROM)));
  return TILTED_NAMES_FLOOR + (1 - TILTED_NAMES_FLOOR) * t * t * (3 - 2 * t);
}
const VERTEX = `#version 300 es
precision highp float;
layout(location=0) in vec2 aWorld;
layout(location=1) in vec2 aOffset;
layout(location=2) in float aAngle;
layout(location=3) in vec4 aBounds;
layout(location=4) in vec4 aUV;
layout(location=5) in vec4 aColour;
uniform vec4 uWorldToPixel;
uniform vec2 uViewport;
uniform float uDpr;
out vec2 vUV;
out vec4 vColour;
void main() {
  vec2 corner = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1));
  vec2 local = aBounds.xy + corner * aBounds.zw;
  float c = cos(aAngle), s = sin(aAngle);
  vec2 rotated = vec2(c * local.x - s * local.y, s * local.x + c * local.y);
  vec2 px = aWorld * uWorldToPixel.xy + uWorldToPixel.zw + (aOffset + rotated) * uDpr;
  gl_Position = vec4(px.x * 2.0 / uViewport.x - 1.0, 1.0 - px.y * 2.0 / uViewport.y, 0.0, 1.0);
  vUV = aUV.xy + corner * aUV.zw;
  vColour = aColour;
}`;
const TILTED_VERTEX = `#version 300 es
precision highp float;
layout(location=0) in vec2 aWorld;
layout(location=1) in vec2 aOffset;
layout(location=2) in float aAngle;
layout(location=3) in vec4 aBounds;
layout(location=4) in vec4 aUV;
layout(location=5) in vec4 aColour;
layout(location=6) in vec2 aGround;
// Positions relative to the camera's target -> clip space.
uniform mat4 uProjection;
// The origin of the anchors relative to the target (x, y), and minus the height of the target.
uniform vec3 uOrigin;
// Share of the relief shown, CSS pixels per metre of the placement, device pixels per CSS pixel, depth of the target.
uniform vec4 uScale;
uniform vec2 uViewport;
uniform float uOpacity;
out vec2 vUV;
out vec4 vColour;
void main() {
  vec2 corner = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1));
  vec2 local = aBounds.xy + corner * aBounds.zw;
  float c = cos(aAngle), s = sin(aAngle);
  vec2 placed = aOffset + vec2(c * local.x - s * local.y, s * local.x + c * local.y);
  vec3 anchor = vec3(aWorld + uOrigin.xy, aGround.x * uScale.x + uOrigin.z);
  vec4 clip = uProjection * vec4(anchor, 1.0);
  // clip.w is the depth of the anchor: the ground there is seen at (depth of the target / depth) of the view's scale.
  float fade = clip.w > 0.0 ? smoothstep(${FADE_TO}, ${FADE_FROM}, uScale.w / clip.w) : 0.0;
  if (fade <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  // On the ground: the pixels of the placement are metres of the map (x east, y south), at the anchor's height.
  else if (aGround.y > 0.5) gl_Position = uProjection * vec4(anchor.xy + placed / uScale.y, anchor.z, 1.0);
  else gl_Position = vec4(clip.xy / clip.w + placed * uScale.z * vec2(2.0, -2.0) / uViewport, 0.0, 1.0);
  vUV = aUV.xy + corner * aUV.zw;
  vColour = aColour * (fade * uOpacity);
}`;
const FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D uAtlas;
in vec2 vUV;
in vec4 vColour;
out vec4 outColour;
void main() { outColour = vColour * texture(uAtlas, vUV).a; }
`;

interface TextProgram {
  handle: WebGLProgram;
  world: WebGLUniformLocation | null;
  viewport: WebGLUniformLocation | null;
  dpr: WebGLUniformLocation | null;
  atlas: WebGLUniformLocation | null;
}
interface TiltedProgram {
  handle: WebGLProgram;
  projection: WebGLUniformLocation | null;
  origin: WebGLUniformLocation | null;
  scale: WebGLUniformLocation | null;
  viewport: WebGLUniformLocation | null;
  opacity: WebGLUniformLocation | null;
  atlas: WebGLUniformLocation | null;
}
interface CpuBatch {
  page: number;
  values: number[];
}
interface GpuBatch {
  page: number;
  count: number;
  vao: WebGLVertexArrayObject;
  buffer: WebGLBuffer;
  charge: Allocation;
}
interface LabelWork {
  placed: PlacedMapLabel;
  followWorld: boolean;
  halo: number;
  fill: TextColour;
  stroke: TextColour;
  glyph: number;
  pass: 0 | 1;
  symbolDone: boolean;
}
interface TextWork {
  atlas: GlyphAtlas;
  source: LiveTextPlacement;
  /** The relief the heights of the anchors are read from. */
  relief: WorldRelief | undefined;
  dpr: number;
  label: number;
  current?: LabelWork;
  passes: Map<number, number[]>[];
  queue?: CpuBatch[];
  upload: number;
  batches: GpuBatch[];
  glyphs: number;
  symbols: number;
}

function textProgram(gl: WebGL2RenderingContext, program: WebGLProgram): TextProgram {
  return { handle: program, world: gl.getUniformLocation(program, 'uWorldToPixel'), viewport: gl.getUniformLocation(program, 'uViewport'), dpr: gl.getUniformLocation(program, 'uDpr'), atlas: gl.getUniformLocation(program, 'uAtlas') };
}
function tiltedProgram(gl: WebGL2RenderingContext, program: WebGLProgram): TiltedProgram {
  return {
    handle: program,
    projection: gl.getUniformLocation(program, 'uProjection'),
    origin: gl.getUniformLocation(program, 'uOrigin'),
    scale: gl.getUniformLocation(program, 'uScale'),
    viewport: gl.getUniformLocation(program, 'uViewport'),
    opacity: gl.getUniformLocation(program, 'uOpacity'),
    atlas: gl.getUniformLocation(program, 'uAtlas'),
  };
}

function uploadBatch(gl: WebGL2RenderingContext, cpu: CpuBatch, noteSubmission: () => void): GpuBatch {
  const vao = gl.createVertexArray(),
    buffer = gl.createBuffer();
  if (!vao || !buffer) {
    if (vao) gl.deleteVertexArray(vao);
    if (buffer) gl.deleteBuffer(buffer);
    throw new Error('Cannot allocate live text instances');
  }
  try {
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    const data = new Float32Array(cpu.values);
    noteSubmission();
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    let offset = 0;
    for (let attribute = 0; attribute < ATTRIBUTE_SIZES.length; attribute++) {
      gl.enableVertexAttribArray(attribute);
      gl.vertexAttribPointer(attribute, ATTRIBUTE_SIZES[attribute], gl.FLOAT, false, INSTANCE_FLOATS * 4, offset * 4);
      gl.vertexAttribDivisor(attribute, 1);
      offset += ATTRIBUTE_SIZES[attribute];
    }
    gl.bindVertexArray(null);
    const charge = gpuContext(gl).ledger.charge({ owner: 'text:instances', priority: 'required', bytes: data.byteLength })!;
    return { vao, buffer, charge, page: cpu.page, count: cpu.values.length / INSTANCE_FLOATS };
  } catch (error) {
    gl.deleteVertexArray(vao);
    gl.deleteBuffer(buffer);
    throw error;
  }
}

/** `height`: the terrain under the anchor; `lies`: the glyph is one of a name along a path (it has its own anchor). */
function appendInstance(pass: Map<number, number[]>, sprite: AtlasSprite, anchor: LiveGlyphAnchor, colour: TextColour, origin: PlacementView['view'], height: number, lies: boolean): void {
  let values = pass.get(sprite.page);
  if (!values) pass.set(sprite.page, (values = []));
  // Retain metre anchors about one fixed placement origin, avoiding large float32 products at street zoom.
  values.push(
    anchor.worldX - origin.cx,
    anchor.worldY - origin.cy,
    anchor.offsetX,
    anchor.offsetY,
    anchor.angle,
    sprite.left,
    sprite.top,
    sprite.width,
    sprite.height,
    sprite.x / GLYPH_ATLAS_SIZE,
    sprite.y / GLYPH_ATLAS_SIZE,
    sprite.w / GLYPH_ATLAS_SIZE,
    sprite.h / GLYPH_ATLAS_SIZE,
    colour[0],
    colour[1],
    colour[2],
    colour[3],
    height,
    lies ? 1 : 0,
  );
}

/** Check the glyphs in the submitted text batch against that frame's viewport and distance fade. */
function drawnTextIds(source: LiveTextPlacement, frame: LiveFrame, relief: WorldRelief | undefined): string[] {
  const { camera, width, height, dpr } = frame;
  const [sx, sy, tx, ty] = frame.worldToPixel;
  const matrix = camera.targetViewProjection;
  const intersects = (anchor: LiveGlyphAnchor, radius: number): boolean => {
    let x = anchor.worldX * sx + tx;
    let y = anchor.worldY * sy + ty;
    if (camera.tilted) {
      const rx = anchor.worldX - camera.target[0];
      const ry = anchor.worldY - camera.target[1];
      const rz = (relief?.heightAt(anchor.worldX, anchor.worldY) ?? 0) * camera.rise - camera.target[2];
      const depth = matrix[3] * rx + matrix[7] * ry + matrix[11] * rz + matrix[15];
      if (depth <= 0 || camera.distance / depth <= FADE_TO) return false;
      x = (1 + (matrix[0] * rx + matrix[4] * ry + matrix[8] * rz + matrix[12]) / depth) * width / 2;
      y = (1 - (matrix[1] * rx + matrix[5] * ry + matrix[9] * rz + matrix[13]) / depth) * height / 2;
    }
    x += anchor.offsetX * dpr;
    y += anchor.offsetY * dpr;
    const r = radius * dpr;
    return x + r >= 0 && x - r <= width && y + r >= 0 && y - r <= height;
  };
  const ids = [];
  for (const placed of source.placed) {
    const followWorld = !!placed.path || placed.glyphs.some(g => g.a !== 0);
    if (placed.glyphs.some(g => g.ch !== ' ' && intersects(liveGlyphAnchor(source, placed, g, followWorld), Math.hypot(g.w, g.size) / 2))
      || (placed.symbol && intersects(liveSymbolAnchor(source, placed.symbol), placed.symbol.r))) ids.push(placed.label.id);
  }
  return ids;
}

export function createLiveTextLayer(gl: WebGL2RenderingContext, options: LiveTextOptions): LiveLayer {
  let submitted = false;
  const noteSubmission = (): void => {
    submitted = true;
  };
  let atlas = new GlyphAtlas(gl, noteSubmission);
  const counters: LiveLayerStats = { drawCalls: 0, triangles: 0, ms: 0, glyphs: 0, symbols: 0, instances: 0, atlasPages: 0, atlasSprites: 0, atlasBytes: 0, atlasUploads: 0, instanceUploads: 0, pendingLabels: 0, workMs: 0, errors: 0 };
  let program: TextProgram | undefined, textHandle: WebGLProgram | undefined, pending: TextWork | undefined;
  /** The program of the tilted frames, made in the first work slice of a tilted frame. A failure only costs the names
   * of the tilted frames: the top view does not use it. */
  let tilted: TiltedProgram | undefined,
    tiltedHandle: WebGLProgram | undefined,
    tiltedFailed = false;
  const placement = new Retained<number, Pick<TextWork, 'source' | 'batches' | 'relief'>>();
  let pendingTicket = -1;
  let disposed = false;

  function dropBatches(list: GpuBatch[], deleteHandles: boolean): void {
    for (const batch of list) {
      if (deleteHandles) {
        gl.deleteVertexArray(batch.vao);
        gl.deleteBuffer(batch.buffer);
      }
      batch.charge.release();
    }
    list.length = 0;
  }

  function dropPending(deleteHandles = true): void {
    if (pending) {
      dropBatches(pending.batches, deleteHandles);
      if (pending.atlas !== atlas) pending.atlas.reset(deleteHandles);
    }
    pending = undefined;
  }

  function dropInstances(deleteHandles = true): void {
    if (placement.shown) dropBatches(placement.shown.batches, deleteHandles);
    dropPending(deleteHandles);
    placement.reset();
    counters.glyphs = 0;
    counters.symbols = 0;
    counters.instances = 0;
    counters.pendingLabels = 0;
    counters.drawCalls = 0;
    counters.triangles = 0;
    counters.ms = 0;
  }

  /** A single glyph/pass or symbol is the smallest work unit, so long names yield between sprites. */
  function prepareOne(state: TextWork): void {
    const { source, atlas } = state;
    if (!state.current) {
      const placed = source.placed[state.label],
        st = placed.label.st;
      state.current = {
        placed,
        followWorld: !!placed.path || placed.glyphs.some(g => g.a !== 0),
        halo: Math.max(2.4, placed.size * (st.haloWidth ?? 0.26)),
        fill: atlas.colour(st.color, placed.opacity ?? 1),
        stroke: atlas.colour(st.halo ?? source.palette.lab.halo, (st.haloOpacity ?? source.palette.lab.haloOp) * (placed.opacity ?? 1)),
        glyph: 0,
        pass: 0,
        symbolDone: false,
      };
      return;
    }
    const item = state.current,
      placed = item.placed,
      st = placed.label.st;
    if (item.glyph < placed.glyphs.length) {
      const glyph = placed.glyphs[item.glyph];
      if (glyph.ch === ' ') {
        item.glyph++;
        return;
      }
      const font = fontString(st, Math.round(glyph.size * 10) / 10, st.family ?? source.family);
      const sprites = atlas.glyph(font, glyph.ch, item.pass === 0 ? item.halo : 0, state.dpr);
      const anchor = liveGlyphAnchor(source, placed, glyph, item.followWorld),
        height = state.relief ? state.relief.heightAt(anchor.worldX, anchor.worldY) : 0;
      for (const sprite of sprites) appendInstance(state.passes[item.pass], sprite, anchor, item.pass === 0 ? item.stroke : item.fill, source.view, height, item.followWorld);
      if (item.pass === 0) item.pass = 1;
      else {
        item.pass = 0;
        item.glyph++;
        state.glyphs++;
      }
      return;
    }
    if (placed.symbol && !item.symbolDone) {
      const sprites = atlas.symbol(st.symbol, placed.symbol.r, state.dpr, 0, st.iconSet),
        anchor = liveSymbolAnchor(source, placed.symbol),
        height = state.relief ? state.relief.heightAt(anchor.worldX, anchor.worldY) : 0;
      if (placed.label.kind === 'population') {
        for (const sprite of atlas.symbol(st.symbol, placed.symbol.r, state.dpr, item.halo, st.iconSet)) {
          appendInstance(state.passes[0], sprite, anchor, item.stroke, source.view, height, false);
        }
      }
      for (const sprite of sprites) appendInstance(state.passes[2], sprite, anchor, item.fill, source.view, height, false);
      item.symbolDone = true;
      state.symbols++;
      return;
    }
    state.label++;
    state.current = undefined;
  }

  function refreshAtlasStats(): void {
    counters.atlasPages = atlas.pages;
    counters.atlasSprites = atlas.size;
    counters.atlasUploads = atlas.uploads;
    counters.atlasBytes = atlas.pages * GLYPH_ATLAS_SIZE * GLYPH_ATLAS_SIZE * 4;
    counters.pendingLabels = pending ? pending.source.placed.length - pending.label : 0;
  }

  /** The program of a tilted frame and its camera: the batches are then drawn as in the top view. */
  function useTilted(frame: LiveFrame, p: TiltedProgram): void {
    const { cx: originX, cy: originY, scale: placedScale } = placement.shown!.source.view;
    const camera = frame.camera,
      target = camera.target;
    gl.useProgram(p.handle);
    gl.uniformMatrix4fv(p.projection, false, camera.targetViewProjection);
    gl.uniform3f(p.origin, originX - target[0], originY - target[1], -target[2]);
    gl.uniform4f(p.scale, camera.rise, placedScale, frame.dpr, camera.distance);
    gl.uniform2f(p.viewport, frame.width, frame.height);
    gl.uniform1f(p.opacity, tiltedNamesOpacity(camera.rise));
    gl.uniform1i(p.atlas, 0);
  }
  /** The 3D view shows no name. */
  const hidden = (frame: LiveFrame): boolean => frame.camera.tilted && tiltedNamesOpacity(frame.camera.rise) <= 0;

  return {
    name: 'text',
    isolated: false,
    tilts: true,
    submittedWork: () => submitted,
    ready(frame): boolean {
      if (hidden(frame)) return true;
      if (frame.camera.tilted && !tilted) return false;
      return !options.placement() || (!disposed && !!placement.shown);
    },
    work(budgetMs, frame): boolean {
      submitted = false;
      if (disposed) return false;
      const source = options.placement();
      if (!source) {
        dropInstances();

        return false;
      }
      if (!frame) return true;
      // Nothing is prepared for names the frame does not show; the next frame of the top view carries on.
      if (hidden(frame)) return false;
      if (frame.camera.tilted && !tilted && !tiltedFailed) {
        try {
          tiltedHandle ??= startVolumeProgram(gl, TILTED_VERTEX, FRAGMENT, noteSubmission);
          if (!volumeProgramLinked(gl, tiltedHandle, 'Tilted names')) return true;
          tilted = tiltedProgram(gl, tiltedHandle);
        } catch (error) {
          if (tiltedHandle) gl.deleteProgram(tiltedHandle);
          tiltedHandle = undefined;
          tiltedFailed = true;
          console.warn('Live names: no program for the tilted view, the names are hidden while the map is tilted.', error);
        }
      }
      const ground = options.terrain();
      const ticket = placement.request(source.revision, frame.dpr, ground);
      if (ticket !== pendingTicket && pending) dropPending();
      if (placement.current || placement.status === 'failed') return false;
      if (!(budgetMs > 0)) return true;
      const started = performance.now(),
        deadline = started + budgetMs;
      try {
        if (!pending) {
          // Glyph masks have no colour. Keep the atlas and the shown instances while preparing another palette.
          pendingTicket = ticket;
          const masks = placement.shown && (source.family !== placement.shown.source.family || frame.dpr !== placement.version) ? new GlyphAtlas(gl, noteSubmission) : atlas;
          pending = { atlas: masks, source, relief: ground, dpr: frame.dpr, label: 0, passes: [new Map(), new Map(), new Map()], upload: 0, batches: [], glyphs: 0, symbols: 0 };
        }
        while (pending && performance.now() < deadline) {
          if (!program) {
            textHandle ??= startVolumeProgram(gl, VERTEX, FRAGMENT, noteSubmission);
            if (!volumeProgramLinked(gl, textHandle, 'Live names')) break;
            program = textProgram(gl, textHandle);
          }
          const state = pending;
          if (!state.queue) {
            if (state.label < state.source.placed.length) {
              prepareOne(state);
              continue;
            }
            state.queue = [];
            // Pass-major order is fixed before upload: every halo, then every fill, then every symbol.
            for (const pass of state.passes) for (const [page, values] of pass) state.queue.push({ page, values });
            state.passes.length = 0;
          } else if (state.upload < state.queue.length) {
            state.batches.push(uploadBatch(gl, state.queue[state.upload++], noteSubmission));
            counters.instanceUploads++;
          } else {
            if (placement.shown) dropBatches(placement.shown.batches, true);
            if (atlas !== state.atlas) atlas.dispose();
            atlas = state.atlas;
            placement.promote(ticket, { source: state.source, batches: state.batches, relief: state.relief });
            counters.glyphs = state.glyphs;
            counters.symbols = state.symbols;
            counters.instances = 0;
            for (const batch of state.batches) counters.instances += batch.count;
            pending = undefined;

            options.invalidate();
          }
        }
      } catch {
        if (!program && textHandle) {
          gl.deleteProgram(textHandle);
          textHandle = undefined;
        }
        // The last ready placement and its atlas survive a failed replacement.
        dropPending();
        placement.reject(ticket);
        counters.errors++;
      }
      counters.workMs = performance.now() - started;
      refreshAtlasStats();
      return !!pending;
    },
    draw(frame): void {
      const started = performance.now();
      counters.drawCalls = 0;
      counters.triangles = 0;
      const batches = placement.shown?.batches;
      if (disposed || !options.placement() || !program || !batches?.length || hidden(frame) || (frame.camera.tilted && !tilted)) {
        counters.ms = performance.now() - started;
        return;
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, frame.target);
      gl.viewport(0, 0, frame.width, frame.height);
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.STENCIL_TEST);
      gl.disable(gl.CULL_FACE);
      gl.disable(gl.SCISSOR_TEST);
      gl.colorMask(true, true, true, true);
      gl.depthMask(false);
      gl.enable(gl.BLEND);
      gl.blendEquation(gl.FUNC_ADD);
      gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindSampler(0, null);
      if (frame.camera.tilted) useTilted(frame, tilted!);
      else {
        const m = frame.worldToPixel,
          { cx: originX, cy: originY } = placement.shown!.source.view;
        gl.useProgram(program.handle);
        gl.uniform4f(program.world, m[0], m[1], m[2] + originX * m[0], m[3] + originY * m[1]);
        gl.uniform2f(program.viewport, frame.width, frame.height);
        gl.uniform1f(program.dpr, frame.dpr);
        gl.uniform1i(program.atlas, 0);
      }
      for (let i = 0; i < batches.length; i++) {
        const batch = batches[i];
        gl.bindTexture(gl.TEXTURE_2D, atlas.texture(batch.page));
        gl.bindVertexArray(batch.vao);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, batch.count);
        counters.drawCalls++;
        counters.triangles += batch.count * 2;
      }
      gl.bindVertexArray(null);
      if (options.reportDrawn && !frame.exportBackground) {
        const shown = placement.shown!;
        options.reportDrawn(drawnTextIds(shown.source, frame, shown.relief));
      }
      counters.ms = performance.now() - started;
    },
    invalidate(): void {
      placement.invalidate();
      dropPending();
    },
    contextLost(): void {
      dropInstances(false);
      program = undefined;
      tilted = undefined;
      textHandle = tiltedHandle = undefined;
      tiltedFailed = false;
      atlas.reset(false);
      refreshAtlasStats();
    },
    stats(): LiveLayerStats {
      return counters;
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      dropInstances();
      atlas.dispose();
      refreshAtlasStats();
      if (textHandle) gl.deleteProgram(textHandle);
      if (tiltedHandle) gl.deleteProgram(tiltedHandle);
      textHandle = tiltedHandle = undefined;
      program = tilted = undefined;
    },
  };
}
