/**
 * The vector rasterizer bound to the live compositor's WebGL2 context (render/live/contract.ts), used by the overlay
 * layer (render/live/overlayLayer.ts). It never resizes a canvas, never clears colour and never presents: it draws
 * into the framebuffer it is given and leaves its own state behind for the caller to restore (`resetLiveState`).
 *
 * The per-frame rule of the live layers holds here: `warm` and `prepare`, called from the layer's `work`, make every
 * program, buffer and texture a replay needs; `replayLive` creates nothing (what it still had to make is counted in
 * `liveTally().late`) and never reads error flags.
 */
import { GpuRasterError, type ClipNode, type DisplayList, type GeometryPreparationStep, type LivePart, type LiveRasterizer } from './contract';
import { packMeshes, type MeshRequest, type MeshResponse, type PackedMeshes } from './meshPacking';
import { Program } from './program';
import { ListReplayer, replayOpProbe } from './replay';
import { GeometryBatch, RECORDED_TOLERANCE, type VectorCommands } from './resources';
import { SHADERS, type ProgramKind } from './shaders';

const contextCommands = new WeakMap<WebGL2RenderingContext, VectorCommands>();
const commandsFor = (gl: WebGL2RenderingContext): VectorCommands => {
  let commands = contextCommands.get(gl);
  if (!commands) contextCommands.set(gl, (commands = { submitted: 0 }));
  return commands;
};
export const vectorSubmission = (gl: WebGL2RenderingContext): number => contextCommands.get(gl)?.submitted ?? 0;

/** Debug A/B under the test hook (`?test=1&fills=stencil`): every fill keeps its stencil fan, as before solid fills. */
const STENCIL_FILLS = typeof location !== 'undefined' && /[?&]test=1\b/.test(location.search) && /[?&]fills=stencil\b/.test(location.search);

const FILL_DIAGNOSTICS = typeof location !== 'undefined' && /[?&]test=1(&|$)/.test(location.search);
let geometryWorker: Worker | undefined,
  meshId = 0;
const requests = new Map<number, (reply: MeshResponse) => void>();

function workerForGeometry(): Worker {
  if (geometryWorker) return geometryWorker;
  const worker = new Worker(new URL('./geometryWorker.ts', import.meta.url), { type: 'module' });
  geometryWorker = worker;
  worker.onmessage = ({ data }: MessageEvent<MeshResponse>) => {
    if (FILL_DIAGNOSTICS && data.diagnostics) {
      const total = ((globalThis as { __fillDiag?: Record<string, number> }).__fillDiag ??= {});
      for (const [key, value] of Object.entries(data.diagnostics)) total[key] = (total[key] ?? 0) + value;
    }
    const resolve = requests.get(data.id);
    requests.delete(data.id);
    resolve?.(data);
  };
  worker.onerror = worker.onmessageerror = () => {
    worker.terminate();
    if (geometryWorker !== worker) return;
    geometryWorker = undefined;
    const stopped = [...requests];
    requests.clear();
    for (const [id, resolve] of stopped) resolve({ id, error: 'Vector geometry worker stopped' });
  };
  return worker;
}

function* prepareMeshes(batch: GeometryBatch, solid: boolean, wake?: () => void): Generator<GeometryPreparationStep, PackedMeshes> {
  const input = batch.request(solid);
  if (!wake || typeof Worker === 'undefined') return packMeshes(input);
  let worker: Worker;
  try {
    worker = workerForGeometry();
  } catch {
    return packMeshes(input);
  }
  const result: { reply?: MeshResponse } = {};
  const id = ++meshId;
  requests.set(id, response => {
    result.reply = response;
    wake();
  });
  try {
    try {
      worker.postMessage({ id, batch: input, diagnostics: FILL_DIAGNOSTICS } satisfies MeshRequest);
    } catch {
      return packMeshes(input);
    }
    while (!result.reply) yield 'worker';
    return result.reply.meshes ?? packMeshes(input);
  } finally {
    requests.delete(id);
  }
}

class LiveListRasterizer extends ListReplayer implements LiveRasterizer {
  /** Every program is linked and checked (`warm`). */
  private warmed = false;
  private parallel: { readonly COMPLETION_STATUS_KHR: number } | null | undefined;
  private readonly commands: VectorCommands;
  constructor(gl: WebGL2RenderingContext) {
    const commands = commandsFor(gl);
    super(gl, RECORDED_TOLERANCE, commands);
    this.commands = commands;
    this.resources.solidFills = !STENCIL_FILLS;
  }
  /** A shared context: state the private one never leaves its default, and that the winding stencil depends on. */
  protected resetForeignState(): void {
    const gl = this.gl;
    gl.frontFace(gl.CCW);
    gl.disable(gl.RASTERIZER_DISCARD);
    gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    gl.disable(gl.POLYGON_OFFSET_FILL);
  }
  liveTally(): { readonly fan: number; readonly solid: number; readonly stroke: number; readonly sprite: number; readonly late: number } {
    return this.tally;
  }
  warm(): boolean {
    if (this.warmed) return true;
    if (this.lost) return false;
    const gl = this.gl;
    if (!this.vao) {
      this.vao = gl.createVertexArray();
      if (!this.vao) throw new GpuRasterError('Cannot allocate vector vertex array');
    }
    if (this.parallel === undefined) this.parallel = gl.getExtension('KHR_parallel_shader_compile');
    let done = true;
    for (const kind of Object.keys(SHADERS) as ProgramKind[]) {
      let p = this.programs.get(kind);
      if (!p) {
        p = Program.start(gl, kind, this.commands);
        this.programs.set(kind, p);
        // Without the extension the check waits for the link: one program per call.
        if (!this.parallel) {
          p.settle(null);
          return false;
        }
      }
      // With it, every program was started in the first call and compiles in the driver's threads; poll.
      if (!p.settle(this.parallel)) done = false;
    }
    this.warmed = done;
    return done;
  }
  /** Uploads what the list needs before the first replay. */
  prepare(list: DisplayList): void {
    for (const _ of this.prepareSteps(list)) {
      /* Synchronous callers. */
    }
  }
  *prepareSteps(list: DisplayList, wake?: () => void): Generator<GeometryPreparationStep> {
    if (this.lost || list.unsupported) return;
    const resources = this.resources,
      clips = new Set<ClipNode>();
    let batch = new GeometryBatch(),
      complete = false;
    const upload = function* (): Generator<GeometryPreparationStep> {
      resources.uploadGeometry(batch, yield* prepareMeshes(batch, resources.solidFills, wake));
      batch = new GeometryBatch();
    };
    replayOpProbe.tagList?.(list);
    resources.beginPreparation();
    try {
      for (const op of list.ops) {
        for (let n = op.clip; n && !clips.has(n); n = n.parent) {
          clips.add(n);
          batch.fan(resources.geometry(n.path, n.transform), n.rule);
          if (batch.full) yield* upload();
          yield;
        }
        if (op.type === 'sprites') {
          const mask = op.landTint ? 'land' : op.tint ? 'pen' : op.contourTint ? 'contour' : undefined;
          if (mask && !this.programs.has(mask)) {
            const program = Program.start(this.gl, mask, this.commands);
            program.settle(null);
            this.programs.set(mask, program);
            yield;
          }
          resources.texture(op.source, op.smoothing);
          if (op.landTint) resources.texture(op.landTint.heights, true);
          resources.uploadSprites(op);
          yield;
          continue;
        }
        if (op.type === 'clear') continue;
        if (op.type === 'fill') {
          for (const path of op.paths) {
            batch.fan(resources.geometry(path, op.transform), op.rule);
            if (batch.full) yield* upload();
            yield;
          }
          if (op.paint.kind === 'pattern') resources.texture(op.paint.source, op.paint.smoothing);
        } else {
          for (const path of op.paths) {
            batch.stroke(resources.geometry(path, op.transform), op);
            if (batch.full) yield* upload();
            yield;
          }
          if (op.paint.kind === 'pattern') resources.texture(op.paint.source, op.paint.smoothing);
        }
      }
      if (batch.fans.size || batch.strokes.length) yield* upload();
      for (let i = 0; i < list.ops.length; i++) {
        this.prepareRanges(list.ops[i]);
        if (i + 1 < list.ops.length) yield;
      }
      complete = true;
    } finally {
      resources.endPreparation(complete);
    }
  }
  replayLive(parts: readonly LivePart[], target: WebGLFramebuffer | null, width: number, height: number, multiplyGroup = false): void {
    this.multiplyGroup = multiplyGroup;
    if (this.lost) throw new GpuRasterError('Vector WebGL2 context lost or disposed', true);
    const gl = this.gl,
      start = performance.now(),
      stats = this.stats,
      tally = this.tally,
      resources = this.resources;
    stats.drawCalls = stats.triangles = stats.ms = stats.clips = stats.ops = 0;
    stats.synced = false;
    tally.fan = tally.solid = tally.stroke = tally.sprite = tally.late = 0;
    resources.late = 0;
    resources.counting = true;
    try {
      if (!(width > 0 && height > 0)) throw new GpuRasterError('Vector target must have positive dimensions');
      this.width = width;
      this.height = height;
      resources.epoch++;
      this.setup(target);
      for (let i = 0; i < parts.length; i++) {
        const part = parts[i],
          scissor = part.scissor;
        const x0 = Math.max(0, Math.round(scissor[0])),
          y0 = Math.max(0, Math.round(scissor[1]));
        const x1 = Math.min(width, Math.round(scissor[2])),
          y1 = Math.min(height, Math.round(scissor[3]));
        if (!(x1 > x0 && y1 > y0)) continue;
        gl.enable(gl.SCISSOR_TEST);
        gl.scissor(x0, height - y1, x1 - x0, y1 - y0);
        this.replayList(part.list, part.post, false, part.dpr);
      }
    } catch (error) {
      if (error instanceof GpuRasterError) throw error;
      throw new GpuRasterError(`Vector replay: ${String(error)}`, this.lost);
    } finally {
      gl.disable(gl.SCISSOR_TEST);
      gl.colorMask(true, true, true, true);
      gl.stencilMask(0xff);
      gl.bindVertexArray(null);
      resources.counting = false;
      if (stats.drawCalls || stats.clips) this.commands.submitted++;
      tally.late = resources.late;
      stats.ms = performance.now() - start;
    }
  }
  dropContext(): void {
    this.warmed = false;
    this.parallel = undefined;
    // Every handle died with the context: forget them without a GL call.
    this.resources.drop();
    this.programs.clear();
    this.bound = null;
    this.vao = null;
  }
}

/** A rasterizer for the live compositor's context. Null when the context cannot be used. */
export function createLiveRasterizer(gl: WebGL2RenderingContext): LiveRasterizer | null {
  try {
    return gl.isContextLost() ? null : new LiveListRasterizer(gl);
  } catch {
    return null;
  }
}
