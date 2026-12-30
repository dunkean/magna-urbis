import { afterEach, describe, expect, it, vi } from 'vitest';
import { gpuContext } from '../src/render/gpu/context';
import { ForestAtlas } from '../src/render/world/forestAtlas';

/** Exercise the real optional allocation and upload checks against a stateful WebGL stub. */
function fixture(width?: number, maxSize = 4096) {
  const decode = vi.fn(async () => {});
  vi.stubGlobal('Image', class {
    src = '';
    get naturalWidth() {
      return width ?? (this.src.includes('crowns-ultra') ? 7168 : this.src.includes('crowns-small') ? 896 : this.src.includes('crowns-compact') ? 1792 : 3584);
    }
    get naturalHeight() {
      return this.naturalWidth * 9 / 14;
    }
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
    getParameter: (key: number) => key === 1 ? active : key === 2 ? bindings.get(active) : state.get(key) ?? maxSize,
    activeTexture: (unit: number) => { active = unit; },
    bindTexture: (_target: number, texture: unknown) => bindings.set(active, texture),
    bindBuffer: (_target: number, buffer: unknown) => state.set(5, buffer),
    pixelStorei: (name: number, value: number) => state.set(name, value),
    createTexture: vi.fn((): object | null => ({})),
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

  it('swaps only after decode and never keeps two sheets after switching', async () => {
    const { atlas, gl, prepare, invalidate, ledger } = fixture(undefined, 8192);
    prepare();
    await Promise.resolve();
    prepare();
    atlas.prepare(gl, invalidate, true);
    expect(atlas.side).toBe(256);
    await Promise.resolve();
    atlas.prepare(gl, invalidate, true);
    expect(atlas.side).toBe(512);
    expect(ledger.stats().owners['world:forest-atlas'].count).toBe(1);
    prepare();
    await Promise.resolve();
    prepare();
    expect(atlas.side).toBe(256);
    expect(ledger.stats().owners['world:forest-atlas'].count).toBe(1);
    atlas.reset(gl, false);
  });

  it('uses the smaller Ultra artwork when the largest sheet exceeds the texture size limit', async () => {
    const { atlas, gl, invalidate, decode } = fixture();
    atlas.prepare(gl, invalidate, true);
    await Promise.resolve();
    atlas.prepare(gl, invalidate, true);
    atlas.prepare(gl, invalidate, true);
    expect(atlas.side).toBe(256);
    expect(decode).toHaveBeenCalledTimes(1);
    expect(atlas.detailed).toBe(true);
    atlas.reset(gl, false);
  });

  it('switches both ways with no spare bytes after loading the standard sheet', async () => {
    const { atlas, gl, prepare, invalidate, ledger, mock } = fixture(undefined, 8192);
    prepare();
    await Promise.resolve();
    prepare();
    ledger.limit = ledger.used();
    for (const high of [true, false]) {
      atlas.prepare(gl, invalidate, high);
      await Promise.resolve();
      atlas.prepare(gl, invalidate, high);
      expect(atlas.side).toBe(256);
      expect(atlas.detailed).toBe(high);
      expect(ledger.used()).toBe(ledger.limit);
    }
    expect(mock.createTexture).toHaveBeenCalledTimes(1);
    expect(mock.texSubImage2D).toHaveBeenCalledTimes(3);
    atlas.reset(gl, false);
  });

  it('decodes on demand, uploads in work, and binds a trilinear RGBA8 sheet on a dedicated unit', async () => {
    const { atlas, gl, mock, decode, prepare, invalidate, ledger, bindings } = fixture();
    expect(atlas.side).toBe(0);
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
    expect(mock.texStorage2D).toHaveBeenCalledWith(gl.TEXTURE_2D, 12, gl.RGBA8, 3584, 2304);
    expect(mock.texParameteri).toHaveBeenCalledWith(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    expect(mock.texParameteri).toHaveBeenCalledWith(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    for (const axis of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) expect(mock.texParameteri).toHaveBeenCalledWith(gl.TEXTURE_2D, axis, gl.CLAMP_TO_EDGE);
    expect(mock.texSubImage2D).toHaveBeenCalledTimes(1);
    expect(mock.generateMipmap).toHaveBeenCalledWith(gl.TEXTURE_2D);
    expect(ledger.stats().owners['world:forest-atlas'].count).toBe(1);
    expect(atlas.bind(gl, null)).toBe(true);
    expect(atlas.side).toBe(256);
    expect(bindings.get(gl.TEXTURE0 + 1)).toBe(mock.createTexture.mock.results[0].value);
    expect(gl.getParameter(gl.ACTIVE_TEXTURE)).toBe(gl.TEXTURE0);
    atlas.reset(gl, false);
    atlas.reset(gl, false);
    expect(atlas.side).toBe(0);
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

  it('uses the compact sheet under twelve MiB of headroom without exceeding it', async () => {
    const { atlas, gl, mock, prepare, ledger } = fixture();
    ledger.limit = 12 * 1024 * 1024;
    prepare();
    await Promise.resolve();
    prepare();
    expect(atlas.bind(gl, null)).toBe(true);
    expect(mock.texStorage2D).toHaveBeenCalledWith(gl.TEXTURE_2D, 11, gl.RGBA8, 1792, 1152);
    expect(atlas.side).toBe(128);
    expect(ledger.used()).toBeLessThan(ledger.limit);
    atlas.reset(gl, false);
    expect(ledger.used()).toBe(0);
  });

  it('charges only the required 64px sheet when the ledger is already full', async () => {
    const { atlas, gl, mock, prepare, decode, ledger } = fixture();
    ledger.limit = 0;
    prepare();
    await Promise.resolve();
    for (let i = 0; i < 50; i++) prepare();
    expect(mock.texStorage2D).toHaveBeenCalledWith(gl.TEXTURE_2D, 10, gl.RGBA8, 896, 576);
    expect(atlas.side).toBe(64);
    expect(decode).toHaveBeenCalledTimes(1);
    expect(ledger.used()).toBeGreaterThan(ledger.limit);
    expect(ledger.used()).toBeLessThanOrEqual(2.625 * 1024 * 1024);
    expect(ledger.stats().refused).toBe(0);
    atlas.reset(gl, false);
    expect(ledger.used()).toBe(0);
  });

  it('retries a denied required sheet only after enough space returns', async () => {
    const { atlas, gl, mock, prepare, decode, ledger } = fixture();
    ledger.limit = 0;
    mock.createTexture.mockReturnValueOnce(null);
    prepare();
    await Promise.resolve();
    prepare();
    for (let i = 0; i < 10; i++) {
      ledger.limit += 1024;
      prepare();
      await Promise.resolve();
    }
    expect(decode).toHaveBeenCalledTimes(1);
    expect(atlas.side).toBe(0);
    ledger.limit = 3 * 1024 * 1024;
    prepare();
    await Promise.resolve();
    prepare();
    expect(decode).toHaveBeenCalledTimes(2);
    expect(atlas.side).toBe(64);
    atlas.reset(gl, false);
  });

  it('steps down again if work elsewhere takes the remaining space during decode', async () => {
    const { atlas, gl, mock, prepare, decode, ledger } = fixture();
    prepare();
    await Promise.resolve();
    ledger.limit = 12 * 1024 * 1024;
    prepare();
    await Promise.resolve();
    ledger.limit = 3 * 1024 * 1024;
    prepare();
    await Promise.resolve();
    prepare();
    expect(atlas.side).toBe(64);
    expect(decode).toHaveBeenCalledTimes(3);
    expect(mock.createTexture).toHaveBeenCalledTimes(1);
    atlas.reset(gl, false);
  });

  it.each(['decode', 'allocation', 'upload'])('tries the next sheet after a single %s failure', async reason => {
    const { atlas, gl, mock, prepare, decode, ledger } = fixture();
    if (reason === 'decode') decode.mockRejectedValueOnce(new Error('missing'));
    if (reason === 'allocation') mock.createTexture.mockReturnValueOnce(null);
    if (reason === 'upload') mock.texSubImage2D.mockImplementationOnce(() => { throw new Error('upload refused'); });
    prepare();
    await Promise.resolve();
    prepare();
    await Promise.resolve();
    prepare();
    expect(decode).toHaveBeenCalledTimes(2);
    expect(atlas.side).toBe(128);
    expect(ledger.stats().owners['world:forest-atlas'].count).toBe(1);
    atlas.reset(gl, false);
    expect(ledger.used()).toBe(0);
  });

  it('stops after three allocation refusals and resumes after budget grows', async () => {
    const { atlas, gl, mock, prepare, decode, ledger } = fixture();
    ledger.limit = 48 * 1024 * 1024;
    mock.createTexture.mockReturnValue(null);
    for (let i = 0; i < 12; i++) {
      prepare();
      await Promise.resolve();
    }
    expect(atlas.side).toBe(0);
    expect(decode).toHaveBeenCalledTimes(3);
    expect(ledger.used()).toBe(0);
    mock.createTexture.mockReturnValue({});
    ledger.limit *= 2;
    prepare();
    await Promise.resolve();
    prepare();
    expect(atlas.side).toBe(256);
    expect(decode).toHaveBeenCalledTimes(4);
    atlas.reset(gl, false);
  });

  it.each(['decode', 'size'])('does not retry unusable files (%s) even when more room appears', async reason => {
    const { atlas, gl, mock, prepare, decode, ledger } = fixture(reason === 'size' ? 2048 : undefined);
    if (reason === 'decode') decode.mockRejectedValue(new Error('missing'));
    for (let i = 0; i < 12; i++) {
      prepare();
      await Promise.resolve();
      ledger.limit += 1024;
    }
    expect(decode).toHaveBeenCalledTimes(3);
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
