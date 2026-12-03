import { afterEach, expect, it, vi } from 'vitest';
import { contourRaster, paintContourRaster, type ContourRaster } from '../src/render/contourRaster';
import { IDENTITY, SPRITE_STRIDE, type DisplayList, type LiveRasterizer } from '../src/render/gpu/contract';
import { createLiveRasterizer } from '../src/render/gpu/liveRasterizer';
import { RecordingCanvas } from '../src/render/gpu/recorder';
import { RecPath2D } from '../src/render/gpu/path';

afterEach(() => vi.unstubAllGlobals());

// Exercise the real recorder, replay and LRU without allocating an 8192-square test canvas.
function glProbe() {
  const calls = {
    isContextLost: () => false,
    getExtension: () => ({ COMPLETION_STATUS_KHR: 0x91b1 }),
    getParameter: () => 8192,
    getError: () => gl.NO_ERROR,
    checkFramebufferStatus: () => gl.FRAMEBUFFER_COMPLETE,
    getProgramParameter: () => 1,
    getShaderParameter: () => true,
    getActiveUniform: () => ({ name: 'uContourTint' }),
    getUniformLocation: (_program: unknown, name: string) => name,
    uniform4f: vi.fn(),
    bufferSubData: vi.fn(),
    texImage2D: vi.fn(),
    texStorage2D: vi.fn(),
    texSubImage2D: vi.fn(),
    generateMipmap: vi.fn(),
    texParameteri: vi.fn(),
    deleteTexture: vi.fn(),
  };
  const constants = new Map<string, number>();
  const gl: WebGL2RenderingContext = new Proxy(calls, {
    get(target, key: string) {
      if (key in target) return target[key as keyof typeof calls];
      if (/^[A-Z_0-9]+$/.test(key)) {
        if (!constants.has(key)) constants.set(key, constants.size + 1);
        return constants.get(key);
      }
      return key.startsWith('create') ? () => ({}) : () => {};
    },
  }) as unknown as WebGL2RenderingContext;
  return { gl, calls };
}

function plate(worldSize = 8192) {
  const getContext = vi.fn(() => ({ setTransform() {}, getImageData: () => ({ data: new Uint8ClampedArray([19, 63, 0, 255]) }) }));
  vi.stubGlobal('document', { createElement: () => ({ getContext }) });
  const result = contourRaster({ width: worldSize }, { thin: '', index: '' }, { contourIndexW: 1.6 }, true);
  expect(getContext).toHaveBeenCalledWith('2d', { alpha: false, willReadFrequently: true });
  return result;
}

const tint = { rgba: [0.25, 0.125, 0.75, 0.375] as const };
const image = (side: number) => ({ width: side, height: side }) as HTMLCanvasElement;
function band(coverage?: ContourRaster, ordinary?: HTMLCanvasElement) {
  const recorder = new RecordingCanvas(32, 32),
    ctx = recorder.getContext('2d')!;
  if (ordinary) ctx.drawImage(ordinary, 0, 0);
  if (coverage) paintContourRaster(ctx, coverage, tint, 0, 0, 32, 32);
  return recorder.finish();
}
function replay(raster: LiveRasterizer, list: DisplayList) {
  raster.replayLive([{ list, post: IDENTITY, scissor: [0, 0, 32, 32] }], null, 32, 32);
}
function prepareAndReplay(raster: LiveRasterizer, list: DisplayList) {
  raster.prepare(list);
  replay(raster, list);
}

it('packs the paths of a retained drawing into one upload and leaves replay upload-free', () => {
  const { gl, calls } = glProbe(),
    raster = createLiveRasterizer(gl)!;
  const canvas = new RecordingCanvas(128, 128),
    ctx = canvas.getContext('2d')!;
  for (let x = 1; x < 97; x++) {
    const path = new RecPath2D();
    path.moveTo(x, 0);
    path.lineTo(x, 20);
    ctx.stroke(path);
  }
  const list = canvas.finish();
  expect(raster.warm()).toBe(true);
  raster.prepare(list);
  expect(calls.bufferSubData).toHaveBeenCalledOnce();
  replay(raster, list);
  replay(raster, list);
  expect(calls.bufferSubData).toHaveBeenCalledOnce();
  expect(raster.liveTally().late).toBe(0);
  raster.dispose();
});

it('shares one immutable coverage plate across rasterizers in the same context', () => {
  const produced = plate();
  function uploads(coverage: ContourRaster) {
    const { gl, calls } = glProbe();
    const ink = createLiveRasterizer(gl)!,
      drape = createLiveRasterizer(gl)!;
    try {
      const initial = band(coverage);
      ink.prepare(initial);
      replay(ink, initial);
      const inkTextureBytes = ink.bytes() - SPRITE_STRIDE * Float32Array.BYTES_PER_ELEMENT;
      for (let i = 0; i < 6; i++) {
        // A drawing without contours ages their texture. New ordinary sprites in the next prepare trigger the LRU.
        prepareAndReplay(drape, band(undefined, image(32)));
        prepareAndReplay(drape, band(coverage, image(32)));
      }
      return { count: calls.texImage2D.mock.calls.filter(args => args[5] === coverage.canvas).length + calls.texStorage2D.mock.calls.filter(args => args[2] === gl.RG8).length, inkTextureBytes };
    } finally {
      ink.dispose();
      drape.dispose();
    }
  }
  // Same-sized untagged source follows the original mipmapped RGBA path and reproduces all seven uploads.
  expect(uploads({ ...produced, canvas: image(8192) })).toEqual({ count: 7, inkTextureBytes: Math.ceil((8192 ** 2 * 4 * 4) / 3) });
  expect(uploads(produced)).toEqual({ count: 1, inkTextureBytes: Math.ceil((8192 ** 2 * 2 * 4) / 3) });
});

it('keeps ordinary and contour draws of the same source lossless in either order', () => {
  const produced = plate(1024),
    ordinary = image(produced.canvas.width);
  const { gl, calls } = glProbe(),
    raster = createLiveRasterizer(gl)!;
  try {
    const recorder = new RecordingCanvas(32, 32),
      ctx = recorder.getContext('2d')!;
    ctx.drawImage(produced.canvas, 0, 0);
    paintContourRaster(ctx, produced, tint, 0, 0, 32, 32);
    paintContourRaster(ctx, { ...produced, canvas: ordinary }, tint, 0, 0, 32, 32);
    ctx.drawImage(ordinary, 0, 0);
    const list = recorder.finish();
    expect(raster.warm()).toBe(true);
    raster.prepare(list);
    expect(calls.texImage2D.mock.calls).toEqual([[gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, ordinary]]);
    expect(calls.texStorage2D).toHaveBeenCalledWith(gl.TEXTURE_2D, 12, gl.RG8, 2048, 2048);
    expect(calls.texSubImage2D).toHaveBeenCalledTimes(8);
    expect(calls.texSubImage2D.mock.calls.map(args => [args[3], args[5], args[8].byteLength])).toEqual(Array.from({ length: 8 }, (_, i) => [i * 256, 256, 1024 ** 2]));
    expect([...calls.texSubImage2D.mock.calls[0][8].subarray(0, 2)]).toEqual([19, 63]);
    expect(calls.generateMipmap).toHaveBeenCalledTimes(2);
    expect(calls.texParameteri).toHaveBeenCalledWith(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    replay(raster, list);
    expect(calls.texImage2D).toHaveBeenCalledOnce();
    expect(calls.uniform4f).toHaveBeenCalledWith('uContourTint', ...tint.rgba);
    expect(raster.liveTally()).toMatchObject({ late: 0, sprite: 8 });
  } finally {
    raster.dispose();
  }
});

it('evicts coverage under pressure and uploads it afresh after context loss and in a second context', () => {
  const coverage = plate(),
    list = band(coverage);
  const first = glProbe(),
    second = glProbe();
  const raster = createLiveRasterizer(first.gl)!,
    other = createLiveRasterizer(second.gl)!;
  try {
    raster.prepare(list);
    other.prepare(list);
    const uploads = (probe: ReturnType<typeof glProbe>) => probe.calls.texStorage2D.mock.calls.filter(args => args[2] === probe.gl.RG8).length;
    expect(uploads(first)).toBe(1);
    expect(uploads(second)).toBe(1);
    // The last completed preparation stays resident, so first replace it and advance past the plate's last use; then a
    // texture that no longer fits beside the plate under the 256 MiB texture budget evicts it.
    prepareAndReplay(raster, band());
    raster.prepare(band(undefined, image(6656)));
    expect(first.calls.deleteTexture).toHaveBeenCalledTimes(1);
    raster.prepare(list);
    expect(uploads(first)).toBe(2);
    raster.dropContext();
    expect(first.calls.deleteTexture).toHaveBeenCalledTimes(1);
    expect(raster.bytes()).toBe(0);
    raster.prepare(list);
    expect(uploads(first)).toBe(3);
    other.prepare(list);
    expect(uploads(second)).toBe(1);
  } finally {
    raster.dispose();
    other.dispose();
  }
  expect(first.calls.deleteTexture).toHaveBeenCalledTimes(2);
  expect(second.calls.deleteTexture).toHaveBeenCalledOnce();
});
