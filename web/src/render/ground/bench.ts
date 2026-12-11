/**
 * The ground bench (design §4.1, lot 0), run in the page by the test hook (`__v2Test.groundBench`) and driven by
 * web/scripts/ground_bench.mjs. On a WebGL2 context of its own, it takes the ground bake the map last configured (its
 * family, recipe and world grids) and measures:
 * - compile: every program of the family, cold (a fresh never-taken branch in each main defeats the browser's program
 *   cache and the driver's, which a comment alone does not reach), one at a time, link (compile + LINK_STATUS) and first
 *   draw (1x1 targets of the real formats, read back) apart;
 * - world: the world passes drawn again `worldRuns` times (GPU ms, EXT_disjoint_timer_query_webgl2);
 * - tiles: a fixed tile set baked `repeats` times back to back (after `warmup` uncounted ones) by a GroundBaker of its
 *   own, GPU ms per pass and tile;
 * - planes: the three planes of the first `dump` tiles, read after the first and the last repeat (`stable`: equal).
 * Nothing here touches the map's own context or baker.
 */
import { MATERIAL_TILE_GUTTER, MATERIAL_TILE_PIXELS } from '../live/contract';
import fixture from '../../../scripts/ground-compare/fixtures/bench.json';
import type { GpuFormat } from '../gpu/allocation';
import { gpuContext } from '../gpu/context';
import { createTexture, framebufferComplete } from '../gpu/targets';
import type { MaterialRecipe } from '../style/spec';
import { assembleFamily, type GroundFamily, type GroundTargetFormat } from './assemble';
import { BAKE_VERTEX, GroundBaker, type GroundTiming } from './baker';
import type { AnyGroundBakeContext } from './module';
import { PAGE_MIP_LEVELS } from './pageMips';

export interface GroundBenchTile {
  level: number;
  x: number;
  y: number;
}

export interface GroundBenchOptions {
  repeats?: number;
  /** Repeats baked first and not counted (GPU clocks, first real-size draws). */
  warmup?: number;
  compileRuns?: number;
  worldRuns?: number;
  tiles?: readonly GroundBenchTile[];
  /** The first `dump` tiles of the set give their planes. */
  dump?: number;
}

export interface GroundBenchResult {
  family: string;
  recipe: MaterialRecipe;
  renderer: string;
  timer: boolean;
  side: number;
  worldWidth: number;
  compile: { pass: string; kind: string; bytes: number; samplers: number; linkMs: number[]; drawMs: number[] }[];
  /** GPU ms of each world pass draw, by pass. */
  world: Record<string, { repeat: number; ms: number }[]>;
  /** GPU ms per (tile, pass) draw and per tile, in bake order. */
  passes: (GroundBenchTile & { repeat: number; pass: string; ms: number })[];
  tiles: (GroundBenchTile & { repeat: number; ms: number })[];
  /** Base64 RGBA8 of each plane, `side` x `side`, rows bottom-up as read. */
  dumps: { level: number; x: number; y: number; planes: string[]; stable: boolean }[];
  wallMs: number;
}

/** Centre and off-centre tiles of four tiers: the root, the town scale and two closer ones. */
export const GROUND_BENCH_TILES: readonly GroundBenchTile[] = fixture.tiles;

const frame = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 4));

function base64(bytes: Uint8Array): string {
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

function checkGl(gl: WebGL2RenderingContext, stage: string): void {
  const error = gpuContext(gl).takeUnattributed()[0] ?? gl.getError();
  if (error !== gl.NO_ERROR || gl.isContextLost()) throw new Error(`Ground bench: ${stage} failed (WebGL error 0x${error.toString(16)})`);
}

function checkFramebuffer(gl: WebGL2RenderingContext, framebuffer: WebGLFramebuffer, stage: string): void {
  if (!framebufferComplete(gl, framebuffer)) throw new Error(`Ground bench: incomplete framebuffer for ${stage}`);
}

function texture(gl: WebGL2RenderingContext, format: GroundTargetFormat, side: number, layers?: number) {
  const made = createTexture(gl, { owner: layers ? 'bench:page' : 'bench:first-draw', format: format.toUpperCase() as GpuFormat, width: side, height: side, layers, levels: layers ? PAGE_MIP_LEVELS : 1, filter: 'nearest' });
  if (!made.ok) throw new Error(`Ground bench: could not allocate ${format} texture (${made.reason})`);
  return {
    handle: made.handle,
    dispose() {
      gl.deleteTexture(made.handle);
      made.allocation.release();
    },
  };
}

/** Cold link and first draw of every program of the family, one at a time, `runs` times. */
function compileTimes(gl: WebGL2RenderingContext, family: GroundFamily, runs: number): GroundBenchResult['compile'] {
  if (!runs) return [];
  const assembled = assembleFamily(family);
  const rows = assembled.map(pass => ({ pass: pass.pass, kind: pass.kind, bytes: pass.strippedBytes, samplers: pass.samplers.length, linkMs: [] as number[], drawMs: [] as number[] }));
  const framebuffer = gl.createFramebuffer();
  if (!framebuffer) throw new Error('Ground bench: could not create first-draw framebuffer');
  let floatSampler: ReturnType<typeof texture> | undefined, integerSampler: ReturnType<typeof texture> | undefined;
  try {
    floatSampler = texture(gl, 'rgba8', 1);
    integerSampler = texture(gl, 'rgba32ui', 1);
    for (let run = 0; run < runs; run++)
      for (const [index, pass] of assembled.entries()) {
        // A never-taken branch on a fresh literal: a comment alone changes neither the HLSL/SPIR-V nor the driver's cache key.
        const nonce = 1 + Math.floor(Math.random() * 0x7ffffff0);
        const source = pass.source.replace(/void main\(\)\s*\{/, open => `${open}\n  if (uLoopZero == ${nonce}) discard;`);
        if (source === pass.source) throw new Error(`Ground bench: no main in ${family.name}/${pass.pass}`);
        const started = performance.now();
        const vertex = gl.createShader(gl.VERTEX_SHADER),
          fragment = gl.createShader(gl.FRAGMENT_SHADER),
          program = gl.createProgram();
        const targets: ReturnType<typeof texture>[] = [];
        try {
          if (!vertex || !fragment || !program) throw new Error(`Ground bench: no program or shader handle for ${family.name}/${pass.pass}`);
          gl.shaderSource(vertex, BAKE_VERTEX.replace('\n', `\n// ground bench ${nonce}\n`));
          gl.compileShader(vertex);
          gl.shaderSource(fragment, source);
          gl.compileShader(fragment);
          gl.attachShader(program, vertex);
          gl.attachShader(program, fragment);
          gl.linkProgram(program);
          const linked = gl.getProgramParameter(program, gl.LINK_STATUS);
          rows[index].linkMs.push(performance.now() - started);
          if (!linked) throw new Error(`Ground bench: ${family.name}/${pass.pass} failed to link: ${gl.getShaderInfoLog(fragment) || gl.getProgramInfoLog(program)}`);
          const formats: GroundTargetFormat[] = pass.final ? ['rgba8', 'rgba8', 'rgba8'] : pass.outputs.map(output => output.format);
          for (const format of formats) targets.push(texture(gl, format, 1));
          gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
          targets.forEach((target, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, target.handle, 0));
          gl.drawBuffers(targets.map((_, i) => gl.COLOR_ATTACHMENT0 + i));
          gl.viewport(0, 0, 1, 1);
          gl.useProgram(program);
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D, floatSampler.handle);
          gl.activeTexture(gl.TEXTURE1);
          gl.bindTexture(gl.TEXTURE_2D, integerSampler.handle);
          const activeUniforms = Number(gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS));
          for (let uniform = 0; uniform < activeUniforms; uniform++) {
            const info = gl.getActiveUniform(program, uniform);
            if (info?.type === gl.UNSIGNED_INT_SAMPLER_2D) gl.uniform1i(gl.getUniformLocation(program, info.name), 1);
          }
          checkFramebuffer(gl, framebuffer, pass.pass);
          checkGl(gl, `prepare first draw of ${pass.pass}`);
          gl.readBuffer(gl.COLOR_ATTACHMENT0);
          const bytes = formats[0] === 'rgba8';
          const readFormat = bytes ? gl.RGBA : gl.getParameter(gl.IMPLEMENTATION_COLOR_READ_FORMAT);
          const readType = bytes ? gl.UNSIGNED_BYTE : gl.UNSIGNED_INT;
          const pixel = bytes ? new Uint8Array(4) : new Uint32Array(4);
          const drawn = performance.now();
          // The live warm-up's clipped strip forces pipeline creation on real target formats. Readback waits for the GPU process.
          gl.drawArrays(gl.TRIANGLE_STRIP, 4, 3);
          gl.readPixels(0, 0, 1, 1, readFormat, readType, pixel);
          rows[index].drawMs.push(performance.now() - drawn);
          checkGl(gl, `first draw of ${pass.pass}`);
        } finally {
          gl.useProgram(null);
          gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
          targets.forEach((_, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, null, 0));
          gl.bindFramebuffer(gl.FRAMEBUFFER, null);
          for (const target of targets) target.dispose();
          gl.deleteProgram(program);
          gl.deleteShader(vertex);
          gl.deleteShader(fragment);
        }
      }
    return rows;
  } finally {
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, null);
    integerSampler?.dispose();
    floatSampler?.dispose();
    gl.deleteFramebuffer(framebuffer);
  }
}

/** The three planes of the page layers 0..2, read back. */
function readPlanes(gl: WebGL2RenderingContext, page: WebGLTexture, side: number): Uint8Array[] {
  const framebuffer = gl.createFramebuffer();
  if (!framebuffer) throw new Error('Ground bench: could not create plane readback framebuffer');
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  try {
    const planes = [0, 1, 2].map(layer => {
      gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, page, 0, layer);
      gl.readBuffer(gl.COLOR_ATTACHMENT0);
      checkFramebuffer(gl, framebuffer, `plane ${layer} readback`);
      const bytes = new Uint8Array(side * side * 4);
      gl.readPixels(0, 0, side, side, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
      return bytes;
    });
    checkGl(gl, 'plane readback');
    return planes;
  } finally {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(framebuffer);
  }
}

const equal = (a: Uint8Array[], b: Uint8Array[]): boolean => a.every((plane, p) => plane.length === b[p].length && plane.every((v, i) => v === b[p][i]));

async function drain(baker: GroundBaker, gl: WebGL2RenderingContext, timings: GroundTiming[]): Promise<GroundTiming[]> {
  gl.flush();
  for (let waited = 0; baker.pendingTimings() > 0; waited++) {
    if (waited > 5000) throw new Error('Ground bench: timer results never arrived');
    await frame();
  }
  return timings.splice(0);
}

export async function groundBench(bake: { context: AnyGroundBakeContext; family: GroundFamily }, options: GroundBenchOptions = {}): Promise<GroundBenchResult> {
  const started = performance.now();
  const { context, family } = bake;
  const repeats = options.repeats ?? 50,
    tiles = options.tiles ?? GROUND_BENCH_TILES,
    dump = Math.min(options.dump ?? 3, tiles.length);
  const warmup = options.warmup ?? 5,
    worldRuns = options.worldRuns ?? 10,
    compileRuns = options.compileRuns ?? 5;
  if (
    ![
      [repeats, 1],
      [dump, 0],
      [warmup, 0],
      [worldRuns, 0],
      [compileRuns, 0],
    ].every(([value, minimum]) => Number.isSafeInteger(value) && value >= minimum)
  )
    throw new Error('Ground bench: invalid repeat, dump or compile counts');
  const canvas = new OffscreenCanvas(1, 1);
  const gl = canvas.getContext('webgl2', { antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' });
  if (!gl) throw new Error('Ground bench: no WebGL2 context');
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const renderer = String(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
  const side = MATERIAL_TILE_PIXELS + 2 * MATERIAL_TILE_GUTTER;
  let baker: GroundBaker | undefined, page: ReturnType<typeof texture> | undefined;
  try {
    const timer = gpuContext(gl).timer.extension !== null;
    const compile = compileTimes(gl, family, compileRuns);
    const timings: GroundTiming[] = [];
    baker = new GroundBaker(gl, { timing: sample => timings.push(sample) });
    const deadline = performance.now() + 180_000;
    for (;;) {
      const state = baker.link(family);
      if (state === 'failed') throw new Error(`Ground bench: ${family.name} failed to link`);
      if (state === 'ready') break;
      if (gl.isContextLost() || performance.now() >= deadline) throw new Error(`Ground bench: ${family.name} did not finish linking`);
      await frame();
    }
    while (!baker.warm(family)) {
      if (gl.isContextLost() || performance.now() >= deadline) throw new Error(`Ground bench: ${family.name} did not finish warming`);
    }
    for (;;) {
      const state = baker.prepare(context, family);
      if (state === 'failed') throw new Error(`Ground bench: ${family.name} failed`);
      if (state === 'ready') break;
      if (gl.isContextLost() || performance.now() >= deadline) throw new Error(`Ground bench: ${family.name} did not finish preparation`);
      await frame();
    }
    // The warm-up and first world draws are timed too: their results are dropped.
    await drain(baker, gl, timings);
    const world: GroundBenchResult['world'] = {};
    for (let run = 0; run < worldRuns; run++) {
      baker.forgetWorld();
      if (baker.prepare(context, family) !== 'ready') throw new Error(`Ground bench: ${family.name} world repeat ${run} did not prepare`);
      for (const sample of await drain(baker, gl, timings)) {
        if (sample.kind !== 'pass' || sample.address || sample.family !== family.name) throw new Error('Ground bench: unexpected sample during world timing');
        (world[sample.pass] ??= []).push({ repeat: run, ms: sample.ms });
      }
    }
    page = texture(gl, 'rgba8', side, 3);
    const target = { page: page.handle, layer: 0, stride: 1, levels: PAGE_MIP_LEVELS };
    const first: Uint8Array[][] = [],
      last: Uint8Array[][] = [];
    const passes: GroundBenchResult['passes'] = [],
      timed: GroundBenchResult['tiles'] = [];
    for (let repeat = -warmup; repeat < repeats; repeat++) {
      baker.begin();
      for (const [index, tile] of tiles.entries()) {
        baker.bake(context, family, target, { ...tile, pixels: MATERIAL_TILE_PIXELS, gutter: MATERIAL_TILE_GUTTER });
        if (index < dump && (repeat === 0 || repeat === repeats - 1)) (repeat === 0 ? first : last)[index] = readPlanes(gl, target.page, side);
      }
      baker.end();
      const samples = await drain(baker, gl, timings);
      checkGl(gl, `tile repeat ${repeat}`);
      if (repeat < 0) continue;
      for (const sample of samples) {
        if (!sample.address || sample.family !== family.name) throw new Error('Ground bench: unexpected sample during tile timing');
        if (sample.kind === 'pass') passes.push({ repeat, ...sample.address, pass: sample.pass, ms: sample.ms });
        else timed.push({ repeat, ...sample.address, ms: sample.ms });
      }
    }
    const dumps = tiles.slice(0, dump).map((tile, index) => ({ ...tile, planes: first[index].map(base64), stable: repeats > 1 && equal(first[index], last[index]) }));
    return { family: family.name, recipe: context.recipe, renderer, timer, side, worldWidth: context.source.height.width, compile, world, passes, tiles: timed, dumps, wallMs: performance.now() - started };
  } finally {
    baker?.dispose();
    page?.dispose();
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}
