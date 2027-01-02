import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Keep real style selection and height calculations. The canvas supplies
// opaque white albedo so even a single premultiplied pixel is detectable.
vi.mock('../src/render/houseRoofArt', async importOriginal => ({ ...(await importOriginal<typeof import('../src/render/houseRoofArt')>()), paintHouseRoof: vi.fn() }));
vi.mock('../src/render/houseWallArt', async importOriginal => ({ ...(await importOriginal<typeof import('../src/render/houseWallArt')>()), paintHouseWall: vi.fn() }));

function context() {
  const uploads: { layer: number; level: number; rgba: Uint8ClampedArray }[] = [];
  const storage = vi.fn(),
    deleted = vi.fn();
  const gl = {
    createTexture: () => ({}),
    deleteTexture: deleted,
    texStorage3D: storage,
    isContextLost: () => false,
    getExtension: () => null,
    bindTexture: vi.fn(),
    texParameteri: vi.fn(),
    texSubImage3D(_target: number, level: number, _x: number, _y: number, layer: number, _w: number, _h: number, _d: number, _format: number, _type: number, rgba: Uint8ClampedArray) {
      uploads.push({ layer, level, rgba: rgba.slice() });
    },
  } as unknown as WebGL2RenderingContext;
  return { gl, uploads, storage, deleted };
}

describe('house texture array', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubGlobal('document', { createElement: vi.fn(() => ({ getContext: () => ({ drawImage: vi.fn(), getImageData: (_x: number, _y: number, width: number, height: number) => ({ width, height, data: new Uint8ClampedArray(width * height * 4).fill(255) }) }) })) });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('uploads height once on cold Ultra and upgrades an already active Extra context independently', async () => {
    const { HouseSurfaceTexture, houseSurfaceLayer } = await import('../src/render/houseSurfaceTexture');
    houseSurfaceLayer('roof', '', 'tile');
    houseSurfaceLayer('wall', 'barbarian-norse', 'wood');
    houseSurfaceLayer('wall', '', 'brick');
    const extra = context(),
      city = context();
    const normal = new HouseSurfaceTexture(extra.gl),
      ultra = new HouseSurfaceTexture(city.gl, true);
    for (let i = 0; i < 3; i++) {
      normal.step();
      ultra.step();
    }
    expect(document.createElement).toHaveBeenCalledTimes(27);
    expect(city.uploads).toHaveLength(27);
    expect(extra.uploads).toHaveLength(27);
    for (const { layer, level, rgba } of city.uploads) {
      expect(rgba[0]).toBe(255);
      expect(extra.uploads[layer * 9 + level].rgba[3]).toBe(255);
      if (layer === 2) expect(rgba[3]).toBe(255);
      else expect(rgba[3]).toBeLessThan(245);
    }
    const base = city.uploads[0].rgba;
    expect(city.uploads[1].rgba[3]).toBe(new Uint8ClampedArray([(base[3] + base[7] + base[1027] + base[1031]) / 4])[0]);
    // One layer a call. The brick wall has no height of its own.
    expect(normal.upgradeRelief()).toBe(true);
    expect(extra.uploads).toHaveLength(27 + 9);
    expect(normal.reliefPending).toBe(true);
    normal.enableRoofRelief();
    expect(normal.reliefPending).toBe(false);
    expect(extra.uploads).toHaveLength(27 + 18);
    expect(extra.uploads[27].rgba[3]).toBe(base[3]);
    normal.dispose();
    ultra.lost();
    ultra.step();
    expect(document.createElement).toHaveBeenCalledTimes(27);
    expect(city.uploads[27].rgba[3]).toBe(base[3]);
    ultra.dispose();
    const reopened = new HouseSurfaceTexture(city.gl, true);
    reopened.step();
    expect(document.createElement).toHaveBeenCalledTimes(36);
    expect(city.uploads[36].rgba[3]).toBe(base[3]);
    reopened.dispose();
  });

  it('grows without changing existing texture IDs or retaining old GPU charges', async () => {
    const { HouseSurfaceTexture, houseSurfaceLayer, houseSurfaceCount } = await import('../src/render/houseSurfaceTexture');
    const { gpuContext } = await import('../src/render/gpu/context');
    const { gl, uploads, storage, deleted } = context();
    const atlas = new HouseSurfaceTexture(gl, true);
    const first = houseSurfaceLayer('roof', '', 'tile');
    expect(atlas.step()).toBe(true);
    const original = atlas.texture;
    const ledger = gpuContext(gl).ledger;
    const bytes = ledger.used();
    expect(storage.mock.calls[0][5]).toBe(16);
    for (const material of 'ashlar coral earth brick wood joinery wattle bamboo hide trunk steel glass concrete snow door window'.split(' ')) {
      houseSurfaceLayer('wall', '', material);
    }
    expect(houseSurfaceCount()).toBe(17);
    for (let i = 1; i < 17; i++) atlas.step();
    expect(atlas.ready).toBe(17);
    expect(houseSurfaceLayer('roof', '', 'tile')).toBe(first);
    expect(storage).toHaveBeenCalledTimes(2);
    expect(storage.mock.calls[1][5]).toBe(32);
    expect(deleted).toHaveBeenCalledWith(original);
    expect(ledger.used()).toBe(2 * bytes);
    expect(
      uploads
        .slice(-17 * 9)
        .filter(m => !m.level)
        .map(m => m.layer),
    ).toEqual(Array.from({ length: 17 }, (_, i) => i));
    expect(uploads[16 * 9].rgba[3]).toBe(uploads[0].rgba[3]);
    atlas.dispose();
    expect(ledger.used()).toBe(0);
  });

  it('loads the drawings in view alone, over blanks that leave the other faces plain', async () => {
    const { HouseSurfaceTexture, houseSurfaceLayer, drawingSet, addDrawing } = await import('../src/render/houseSurfaceTexture');
    const materials = 'ashlar coral earth brick wood joinery wattle bamboo hide trunk steel glass'.split(' '),
      layers = materials.map(material => houseSurfaceLayer('wall', '', material));
    const { gl, uploads } = context(),
      atlas = new HouseSurfaceTexture(gl),
      wanted = drawingSet();
    addDrawing(wanted, layers[11]);
    expect(atlas.has(wanted)).toBe(false);
    // Eleven blanks take two slices.
    expect(atlas.step(undefined, wanted)).toBe(false);
    expect(atlas.step(undefined, wanted)).toBe(true);
    expect([atlas.has(wanted), atlas.count, atlas.ready]).toEqual([true, 1, 12]);
    expect([...uploads[0].rgba.slice(0, 4)]).toEqual([209, 209, 209, 255]);
    addDrawing(wanted, layers[2]);
    expect(atlas.step(undefined, wanted)).toBe(true);
    expect(uploads.at(-1)!.layer).toBe(layers[2] - 1);
    while (!atlas.step());
    expect(atlas.count).toBe(12);
    atlas.dispose();
  });
});
