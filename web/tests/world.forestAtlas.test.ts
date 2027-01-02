import { afterEach, describe, expect, it, vi } from 'vitest';
import { CLIMATE_ZONES } from '../../rust/bridge/terrainClimate';
import { gpuContext } from '../src/render/gpu/context';
import { floraOf, TREE_SPECIES, zoneSpecies } from '../src/render/vegetation/species';
import { ForestAtlas } from '../src/render/world/forestAtlas';
import { SprayTable } from '../src/render/world/forestSprays';

/** The temperate zone: a strip of pictures per species. */
const STRIPS = zoneSpecies('temperate').length,
  SIDES = [256, 128, 64].map(side => side * STRIPS);
const decoded = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
};

/** Exercise the real optional allocation and upload checks against a stateful WebGL stub. */
function fixture(width?: number) {
  const decode = vi.fn(async () => {});
  vi.stubGlobal(
    'Image',
    class {
      src = '';
      get naturalWidth() {
        return width ?? (this.src.includes('-small') ? 896 : this.src.includes('-compact') ? 1792 : 3584);
      }
      get naturalHeight() {
        return this.naturalWidth / 14;
      }
      decode = decode;
    },
  );
  const state = new Map<number, unknown>();
  const bindings = new Map<number, unknown>();
  let active = 100;
  const mock = {
    NO_ERROR: 0,
    NONE: 0,
    TEXTURE0: 100,
    ACTIVE_TEXTURE: 1,
    TEXTURE_BINDING_2D: 2,
    TEXTURE_2D: 3,
    PIXEL_UNPACK_BUFFER: 4,
    PIXEL_UNPACK_BUFFER_BINDING: 5,
    UNPACK_FLIP_Y_WEBGL: 6,
    UNPACK_PREMULTIPLY_ALPHA_WEBGL: 7,
    UNPACK_COLORSPACE_CONVERSION_WEBGL: 8,
    UNPACK_ROW_LENGTH: 9,
    UNPACK_SKIP_PIXELS: 10,
    UNPACK_SKIP_ROWS: 11,
    RGBA8: 12,
    TEXTURE_MIN_FILTER: 13,
    TEXTURE_MAG_FILTER: 14,
    LINEAR_MIPMAP_LINEAR: 15,
    LINEAR: 16,
    TEXTURE_WRAP_S: 17,
    TEXTURE_WRAP_T: 18,
    CLAMP_TO_EDGE: 19,
    RGBA: 20,
    UNSIGNED_BYTE: 21,
    isContextLost: vi.fn(() => false),
    getError: () => 0,
    getParameter: (key: number) => (key === 1 ? active : key === 2 ? bindings.get(active) : (state.get(key) ?? 4096)),
    activeTexture: (unit: number) => {
      active = unit;
    },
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
    uniform1fv: vi.fn(),
  };
  const gl = mock as unknown as WebGL2RenderingContext;
  const atlas = new ForestAtlas(),
    invalidate = vi.fn();
  const prepare = () => atlas.prepare(gl, 0, invalidate);
  const ledger = gpuContext(gl).ledger;
  return { atlas, gl, mock, state, bindings, decode, prepare, invalidate, ledger };
}

describe('optional forest atlas', () => {
  it('keeps the pictures of every climate under nine species', () => {
    for (const zone of CLIMATE_ZONES) expect(zoneSpecies(zone).length, zone).toBeLessThanOrEqual(9);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('keeps cacti to the dry Americas and tree euphorbias to their own lands', () => {
    expect(['native-pueblo', 'rajput-fort', 'kraal', 'medina'].map(people => floraOf([people], 1))).toEqual(['cactus', 'euphorbia', 'euphorbia', 'common']);
    expect(Array.from({ length: 1000 }, (_, seed) => floraOf([], seed)).filter(flora => flora === 'cactus').length / 1000).toBeCloseTo(0.3, 1);
  });

  it('fetches the sprays once, sends them from a work slice without moving the texture units, and asks again for a refused texture only with more room', async () => {
    const { gl, mock, bindings, ledger, invalidate } = fixture(),
      file = vi.fn(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(12 * 312 * TREE_SPECIES.length) })),
      sprays = new SprayTable();
    vi.stubGlobal('fetch', file);
    mock.createTexture.mockReturnValueOnce(null);
    sprays.prepare(gl, invalidate);
    await decoded();
    expect(invalidate).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 10; i++) sprays.prepare(gl, invalidate);
    expect(mock.createTexture).toHaveBeenCalledTimes(1);
    expect(sprays.ready).toBe(false);
    ledger.limit += 1;
    const previous = {};
    bindings.set(gl.TEXTURE0, previous);
    gl.activeTexture(gl.TEXTURE0 + 3);
    sprays.prepare(gl, invalidate);
    expect(sprays.ready).toBe(true);
    expect(gl.getParameter(gl.ACTIVE_TEXTURE)).toBe(gl.TEXTURE0 + 3);
    expect(sprays.bind(gl, null)).toBe(true);
    expect(bindings.get(gl.TEXTURE0)).toBe(previous);
    expect(bindings.get(gl.TEXTURE0 + 2)).toBe(mock.createTexture.mock.results[1].value);
    expect(file).toHaveBeenCalledTimes(1);
    sprays.reset(gl, false);
    expect(ledger.used()).toBe(0);
  });

  it('decodes on demand, uploads in work, and binds a trilinear RGBA8 sheet on a dedicated unit', async () => {
    const { atlas, gl, mock, decode, prepare, invalidate, ledger, bindings } = fixture();
    expect(atlas.side).toBe(0);
    expect(atlas.bind(gl, null, null)).toBe(false);
    expect(mock.uniform1i).toHaveBeenCalledWith(null, 1);
    expect(bindings.get(gl.TEXTURE0 + 1)).toBeNull();
    expect(decode).not.toHaveBeenCalled();
    prepare();
    prepare();
    expect(decode).toHaveBeenCalledTimes(1 * STRIPS);
    await decoded();
    expect(invalidate).toHaveBeenCalledTimes(1);
    expect(mock.createTexture).not.toHaveBeenCalled();
    prepare();
    prepare();
    expect(mock.texStorage2D).toHaveBeenCalledWith(gl.TEXTURE_2D, 12, gl.RGBA8, 3584, SIDES[0]);
    expect(mock.texParameteri).toHaveBeenCalledWith(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    expect(mock.texParameteri).toHaveBeenCalledWith(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    for (const axis of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) expect(mock.texParameteri).toHaveBeenCalledWith(gl.TEXTURE_2D, axis, gl.CLAMP_TO_EDGE);
    expect(mock.texSubImage2D).toHaveBeenCalledTimes(STRIPS);
    expect(mock.generateMipmap).toHaveBeenCalledWith(gl.TEXTURE_2D);
    expect(ledger.stats().owners['world:forest-atlas'].count).toBe(1);
    expect(atlas.bind(gl, null, null)).toBe(true);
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
      [gl.PIXEL_UNPACK_BUFFER_BINDING, {}],
      [gl.UNPACK_FLIP_Y_WEBGL, 1],
      [gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0],
      [gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, 0x9244],
      [gl.UNPACK_ROW_LENGTH, 64],
      [gl.UNPACK_SKIP_PIXELS, 4],
      [gl.UNPACK_SKIP_ROWS, 6],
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
    await decoded();
    prepare();
    const uploadState = new Map<number, unknown>();
    for (const key of original.keys()) uploadState.set(key, key === gl.PIXEL_UNPACK_BUFFER_BINDING ? null : Number(key === gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL));
    expect(during).toEqual(uploadState);
    expect(state).toEqual(original);
    expect(bindings.get(gl.TEXTURE0)).toBe(previous);
    expect(gl.getParameter(gl.ACTIVE_TEXTURE)).toBe(gl.TEXTURE0 + 3);
    expect(atlas.bind(gl, null, null)).toBe(!fail);
    if (fail) expect(ledger.used()).toBe(0);
    atlas.reset(gl, false);
    expect(mock.deleteTexture).toHaveBeenCalledTimes(1);
  });

  it('uses the compact sheet under twelve MiB of headroom without exceeding it', async () => {
    const { atlas, gl, mock, prepare, ledger } = fixture();
    ledger.limit = 12 * 1024 * 1024;
    prepare();
    await decoded();
    prepare();
    expect(atlas.bind(gl, null, null)).toBe(true);
    expect(mock.texStorage2D).toHaveBeenCalledWith(gl.TEXTURE_2D, 11, gl.RGBA8, 1792, SIDES[1]);
    expect(atlas.side).toBe(128);
    expect(ledger.used()).toBeLessThan(ledger.limit);
    atlas.reset(gl, false);
    expect(ledger.used()).toBe(0);
  });

  it('charges only the required 64px sheet when the ledger is already full', async () => {
    const { atlas, gl, mock, prepare, decode, ledger } = fixture();
    ledger.limit = 0;
    prepare();
    await decoded();
    for (let i = 0; i < 50; i++) prepare();
    expect(mock.texStorage2D).toHaveBeenCalledWith(gl.TEXTURE_2D, 10, gl.RGBA8, 896, SIDES[2]);
    expect(atlas.side).toBe(64);
    expect(decode).toHaveBeenCalledTimes(1 * STRIPS);
    expect(ledger.used()).toBeGreaterThan(ledger.limit);
    expect(ledger.used()).toBeLessThanOrEqual(2.625 * 1024 * 1024);
    expect(ledger.stats().refused).toBe(0);
    atlas.reset(gl, false);
    expect(ledger.used()).toBe(0);
  });

  it('keeps its share for the full sheet on a desktop whose ground pages fill the ledger', async () => {
    const { atlas, gl, prepare, ledger } = fixture();
    ledger.charge({ owner: 'ground', bytes: ledger.limit, priority: 'required' });
    prepare();
    await decoded();
    prepare();
    expect(atlas.side).toBe(256);
    atlas.reset(gl, false);
  });

  it('retries a denied required sheet only after enough space returns', async () => {
    const { atlas, gl, mock, prepare, decode, ledger } = fixture();
    ledger.limit = 0;
    mock.createTexture.mockReturnValueOnce(null);
    prepare();
    await decoded();
    prepare();
    for (let i = 0; i < 10; i++) {
      ledger.limit += 1024;
      prepare();
      await decoded();
    }
    expect(decode).toHaveBeenCalledTimes(1 * STRIPS);
    expect(atlas.side).toBe(0);
    ledger.limit = 3 * 1024 * 1024;
    prepare();
    await decoded();
    prepare();
    expect(decode).toHaveBeenCalledTimes(2 * STRIPS);
    expect(atlas.side).toBe(64);
    atlas.reset(gl, false);
  });

  it('steps down again if work elsewhere takes the remaining space during decode', async () => {
    const { atlas, gl, mock, prepare, decode, ledger } = fixture();
    prepare();
    await decoded();
    ledger.limit = 12 * 1024 * 1024;
    prepare();
    await decoded();
    ledger.limit = 3 * 1024 * 1024;
    prepare();
    await decoded();
    prepare();
    expect(atlas.side).toBe(64);
    expect(decode).toHaveBeenCalledTimes(3 * STRIPS);
    expect(mock.createTexture).toHaveBeenCalledTimes(1);
    atlas.reset(gl, false);
  });

  it.each(['decode', 'allocation', 'upload'])('tries the next sheet after a single %s failure', async reason => {
    const { atlas, gl, mock, prepare, decode, ledger } = fixture();
    if (reason === 'decode') decode.mockRejectedValueOnce(new Error('missing'));
    if (reason === 'allocation') mock.createTexture.mockReturnValueOnce(null);
    if (reason === 'upload')
      mock.texSubImage2D.mockImplementationOnce(() => {
        throw new Error('upload refused');
      });
    prepare();
    await decoded();
    prepare();
    await decoded();
    prepare();
    expect(decode).toHaveBeenCalledTimes(2 * STRIPS);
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
      await decoded();
    }
    expect(atlas.side).toBe(0);
    expect(decode).toHaveBeenCalledTimes(3 * STRIPS);
    expect(ledger.used()).toBe(0);
    mock.createTexture.mockReturnValue({});
    ledger.limit *= 2;
    prepare();
    await decoded();
    prepare();
    expect(atlas.side).toBe(256);
    expect(decode).toHaveBeenCalledTimes(4 * STRIPS);
    atlas.reset(gl, false);
  });

  it.each(['decode', 'size'])('does not retry unusable files (%s) even when more room appears', async reason => {
    const { atlas, gl, mock, prepare, decode, ledger } = fixture(reason === 'size' ? 2048 : undefined);
    if (reason === 'decode') decode.mockRejectedValue(new Error('missing'));
    for (let i = 0; i < 12; i++) {
      prepare();
      await decoded();
      ledger.limit += 1024;
    }
    expect(decode).toHaveBeenCalledTimes(3 * STRIPS);
    expect(mock.createTexture).not.toHaveBeenCalled();
    expect(atlas.bind(gl, null, null)).toBe(false);
    expect(ledger.used()).toBe(0);
  });

  it('ignores a stale decode and releases lost-context charges without deleting invalid handles', async () => {
    const { atlas, gl, mock, prepare, invalidate, ledger } = fixture();
    prepare();
    atlas.reset(gl, true);
    prepare();
    await decoded();
    expect(invalidate).toHaveBeenCalledTimes(1);
    prepare();
    expect(ledger.used()).toBeGreaterThan(0);
    atlas.reset(gl, true);
    expect(mock.deleteTexture).not.toHaveBeenCalled();
    expect(ledger.used()).toBe(0);
    expect(atlas.bind(gl, null, null)).toBe(false);
  });
});
