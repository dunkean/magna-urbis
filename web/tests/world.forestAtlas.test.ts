import { afterEach, describe, expect, it, vi } from 'vitest';
import { gpuContext } from '../src/render/gpu/context';
import { ForestAtlas } from '../src/render/world/forestAtlas';

/** Exercise the real optional allocation and upload checks against a stateful WebGL stub. */
function fixture(width = 3328) {
  const decode = vi.fn(async () => {});
  vi.stubGlobal('Image', class {
    naturalWidth = width;
    naturalHeight = width === 1664 ? 768 : 1536;
    decode = decode;
  });
  const state = new Map<number, unknown>();
  const bindings = new Map<number, unknown>();
  let active = 100;
  const mock = {
    NO_ERROR: 0, NONE: 0, TEXTURE0: 100, ACTIVE_TEXTURE: 1, TEXTURE_BINDING_2D: 2, TEXTURE_2D: 3,
    PIXEL_UNPACK_BUFFER: 4, PIXEL_UNPACK_BUFFER_BINDING: 5, UNPACK_FLIP_Y_WEBGL: 6, UNPACK_PREMULTIPLY_ALPHA_WEBGL: 7,
    UNPACK_COLORSPACE_CONVERSION_WEBGL: 8, UNPACK_ROW_LENGTH: 9, UNPACK_SKIP_PIXELS: 10, UNPACK_SKIP_ROWS: 11,
    RGBA8: 12, TEXTURE_MIN_FILTER: 13, TEXTURE_MAG_FILTER: 14, LINEAR_MIPMAP_LINEAR: 15, LINEAR: 16,
    TEXTURE_WRAP_S: 17, TEXTURE_WRAP_T: 18, CLAMP_TO_EDGE: 19, RGBA: 20, UNSIGNED_BYTE: 21,
    isContextLost: vi.fn(() => false),
    getError: () => 0,
    getParameter: (key: number) => key === 1 ? active : key === 2 ? bindings.get(active) : state.get(key) ?? 4096,
    activeTexture: (unit: number) => { active = unit; },
    bindTexture: (_target: number, texture: unknown) => bindings.set(active, texture),
    bindBuffer: (_target: number, buffer: unknown) => state.set(5, buffer),
    pixelStorei: (name: number, value: number) => state.set(name, value),
    createTexture: vi.fn(() => ({})),
    deleteTexture: vi.fn(),
    texStorage2D: vi.fn(),
    texParameteri: vi.fn(),
    texSubImage2D: vi.fn(),
    generateMipmap: vi.fn(),
    uniform1i: vi.fn(),
  };
  const gl = mock as unknown as WebGL2RenderingContext;
  const atlas = new ForestAtlas(), invalidate = vi.fn();
  const prepare = () => atlas.prepare(gl, invalidate);
  const ledger = gpuContext(gl).ledger;
  return { atlas, gl, mock, state, bindings, decode, prepare, invalidate, ledger };
}

describe('optional forest atlas', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('decodes on demand, uploads in work, and binds a trilinear RGBA8 sheet on a dedicated unit', async () => {
    const { atlas, gl, mock, decode, prepare, invalidate, ledger, bindings } = fixture();
    expect(atlas.bind(gl, null)).toBe(false);
    expect(mock.uniform1i).toHaveBeenCalledWith(null, 1);
    expect(bindings.get(gl.TEXTURE0 + 1)).toBeNull();
    expect(decode).not.toHaveBeenCalled();
    prepare();
    prepare();
    expect(decode).toHaveBeenCalledTimes(1);
    await Promise.resolve();
    expect(invalidate).toHaveBeenCalledTimes(1);
    expect(mock.createTexture).not.toHaveBeenCalled();
    prepare();
    prepare();
    expect(mock.texStorage2D).toHaveBeenCalledWith(gl.TEXTURE_2D, 12, gl.RGBA8, 3328, 1536);
    expect(mock.texParameteri).toHaveBeenCalledWith(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    expect(mock.texParameteri).toHaveBeenCalledWith(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    for (const axis of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) expect(mock.texParameteri).toHaveBeenCalledWith(gl.TEXTURE_2D, axis, gl.CLAMP_TO_EDGE);
    expect(mock.texSubImage2D).toHaveBeenCalledTimes(1);
    expect(mock.generateMipmap).toHaveBeenCalledWith(gl.TEXTURE_2D);
    expect(ledger.stats().owners['world:forest-atlas'].count).toBe(1);
    expect(atlas.bind(gl, null)).toBe(true);
    expect(bindings.get(gl.TEXTURE0 + 1)).toBe(mock.createTexture.mock.results[0].value);
    expect(gl.getParameter(gl.ACTIVE_TEXTURE)).toBe(gl.TEXTURE0);
    atlas.reset(gl, false);
    atlas.reset(gl, false);
    expect(mock.deleteTexture).toHaveBeenCalledTimes(1);
    expect(ledger.used()).toBe(0);
  });

  it.each([false, true])('premultiplies the top-first sheet and restores WebGL state even on upload failure (%s)', async fail => {
    const { atlas, gl, mock, state, bindings, prepare, ledger } = fixture();
    const original = new Map<number, unknown>([
      [gl.PIXEL_UNPACK_BUFFER_BINDING, {}], [gl.UNPACK_FLIP_Y_WEBGL, 1], [gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0],
      [gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, 0x9244], [gl.UNPACK_ROW_LENGTH, 64], [gl.UNPACK_SKIP_PIXELS, 4], [gl.UNPACK_SKIP_ROWS, 6],
    ]);
    original.forEach((value, key) => state.set(key, value));
    const previous = {};
    bindings.set(gl.TEXTURE0, previous);
    gl.activeTexture(gl.TEXTURE0 + 3);
    let during: Map<number, unknown> | undefined;
    mock.texSubImage2D.mockImplementation(() => {
      during = new Map(state);
      if (fail) throw new Error('upload refused');
    });
    prepare();
    await Promise.resolve();
    prepare();
    const uploadState = new Map<number, unknown>();
    for (const key of original.keys()) uploadState.set(key, key === gl.PIXEL_UNPACK_BUFFER_BINDING ? null : Number(key === gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL));
    expect(during).toEqual(uploadState);
    expect(state).toEqual(original);
    expect(bindings.get(gl.TEXTURE0)).toBe(previous);
    expect(gl.getParameter(gl.ACTIVE_TEXTURE)).toBe(gl.TEXTURE0 + 3);
    expect(atlas.bind(gl, null)).toBe(!fail);
    if (fail) expect(ledger.used()).toBe(0);
    atlas.reset(gl, false);
    expect(mock.deleteTexture).toHaveBeenCalledTimes(1);
  });

  it('uses the compact sheet under eight MiB of headroom without exceeding it', async () => {
    const { atlas, gl, mock, prepare, ledger } = fixture(1664);
    ledger.limit = 8 * 1024 * 1024;
    prepare();
    await Promise.resolve();
    prepare();
    expect(atlas.bind(gl, null)).toBe(true);
    expect(mock.texStorage2D).toHaveBeenCalledWith(gl.TEXTURE_2D, 11, gl.RGBA8, 1664, 768);
    expect(ledger.used()).toBeLessThan(ledger.limit);
    atlas.reset(gl, false);
    expect(ledger.used()).toBe(0);
  });

  it.each(['decode', 'size', 'budget'])('retains the old rendering without repeated work on %s failure', async reason => {
    const { atlas, gl, mock, prepare, decode, ledger } = fixture(reason === 'size' ? 2048 : reason === 'budget' ? 1664 : 3328);
    if (reason === 'decode') decode.mockRejectedValueOnce(new Error('missing'));
    if (reason === 'budget') ledger.limit = 1;
    prepare();
    await Promise.resolve();
    prepare();
    prepare();
    expect(decode).toHaveBeenCalledTimes(1);
    expect(mock.createTexture).not.toHaveBeenCalled();
    expect(atlas.bind(gl, null)).toBe(false);
    expect(ledger.used()).toBe(0);
  });

  it('ignores a stale decode and releases lost-context charges without deleting invalid handles', async () => {
    const { atlas, gl, mock, prepare, invalidate, ledger } = fixture();
    prepare();
    atlas.reset(gl, true);
    prepare();
    await Promise.resolve();
    expect(invalidate).toHaveBeenCalledTimes(1);
    prepare();
    expect(ledger.used()).toBeGreaterThan(0);
    atlas.reset(gl, true);
    expect(mock.deleteTexture).not.toHaveBeenCalled();
    expect(ledger.used()).toBe(0);
    expect(atlas.bind(gl, null)).toBe(false);
  });
});
