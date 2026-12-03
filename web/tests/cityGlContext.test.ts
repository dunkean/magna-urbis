import { InstanceRanges } from '../src/render/city/live/instanceRanges';
import { NightLamps } from '../src/render/city/live/nightLamps';
import { nightHouseLights } from '../src/render/cityNight';
import { describe, expect, it, vi } from 'vitest';
import type { Layout, Partition } from '../../rust/bridge/urban';
import type { PlacedBuilding } from '../../rust/bridge/urbanArchitecture';
import { buildCityBuildings, buildCityScene } from '../src/render/cityCanvas';
import { createCityGlRenderer, createCityGlRendererOn } from '../src/render/city/gl/renderer';
import type { CityGlDrawOptions } from '../src/render/city/gl/contract';
import { FillPack, StrokePack, tableLayout, tableRows, tableTexel } from '../src/render/city/gl/packs';
import { compile, deletePending, startProgram } from '../src/render/city/gl/programs';
import { FarRasters, type FarTown } from '../src/render/city/live/farRasters';
import { gpuContext } from '../src/render/gpu/context';
import { fullMipLevels, shapeBytes } from '../src/render/gpu/allocation';
import type { LiveFrame } from '../src/render/live/contract';

const MAX_TEXTURE_SIZE = 0x0d33,
  MAX_SAMPLES = 0x8d57;
function context() {
  const driver = { lost: false, compileSucceeds: true, maxTextureSize: 16384 };
  let resource = 0;
  const operations = {
    isContextLost: () => driver.lost,
    createProgram: vi.fn(() => ({ resource: ++resource })),
    createShader: () => ({ resource: ++resource }),
    createBuffer: () => ({ resource: ++resource }),
    createVertexArray: vi.fn(() => ({ resource: ++resource })),
    deleteVertexArray: vi.fn(),
    vertexAttribPointer: vi.fn(),
    createTexture: vi.fn(() => ({ resource: ++resource })),
    createFramebuffer: () => ({ resource: ++resource }),
    createRenderbuffer: () => ({ resource: ++resource }),
    deleteShader: vi.fn(),
    deleteProgram: vi.fn(),
    deleteTexture: vi.fn(),
    getError: () => 0,
    checkFramebufferStatus: () => 0x8cd5,
    getParameter: (name: number) => (name === MAX_TEXTURE_SIZE ? driver.maxTextureSize : name === MAX_SAMPLES ? 4 : undefined),
    getShaderParameter: () => driver.compileSucceeds,
    getShaderInfoLog: () => 'simulated restored driver failure',
    // A shader that does not compile fails the link of its program, as on a real driver.
    getProgramParameter: (_program: unknown, name: number) => (name === 2 ? 0 : driver.compileSucceeds),
    getExtension: () => null,
    bufferData: vi.fn(),
    bufferSubData: vi.fn(),
    texImage2D: vi.fn(),
    texSubImage2D: vi.fn(),
    viewport: vi.fn(),
    drawElements: vi.fn(),
  };
  const gl = new Proxy(
    { ...operations, ACTIVE_UNIFORMS: 2, MAX_TEXTURE_SIZE, MAX_SAMPLES, MAX_RENDERBUFFER_SIZE: 0x84e8, NO_ERROR: 0, FRAMEBUFFER_COMPLETE: 0x8cd5, drawingBufferWidth: 800, drawingBufferHeight: 600 },
    {
      get(target, key) {
        return key in target ? target[key as keyof typeof target] : typeof key === 'string' && /^[A-Z_0-9]+$/.test(key) ? 1 : () => undefined;
      },
    },
  ) as unknown as WebGL2RenderingContext;
  const canvas = new EventTarget() as EventTarget & { getContext(): WebGL2RenderingContext };
  canvas.getContext = () => gl;
  return { canvas, driver, operations };
}

it('retains the newest CPU scene during context loss and reuploads it before notifying the host', async () => {
  const { canvas, driver, operations } = context();
  const notify = vi.fn(),
    renderer = createCityGlRenderer(canvas as unknown as HTMLCanvasElement, { allowSoftware: true, onInvalidate: notify });
  const programs = operations.createProgram.mock.calls.length; // per context: plan, stroke variants, discs, paving, walls
  const sceneAt = (x: number, id: string) => {
    const shape = {
      outer: [
        { x, y: 0 },
        { x: x + 20, y: 0 },
        { x: x + 20, y: 20 },
        { x, y: 20 },
      ],
      holes: [],
    };
    return buildCityScene(
      [{ key: id, quarters: [], blocks: [{ shape, kind: 'urban', quarter: 0, axis: { x: 1, y: 0 } }], streets: [], enclosures: [], phases: [] } as unknown as Layout],
      [{ key: id, parcels: [{ id, shape, use: 'plot', block: 0, axis: { x: 1, y: 0 } }] } as unknown as Partition],
    );
  };
  const draw = () => renderer.draw({ viewport: { minX: 0, minY: 0, maxX: 200, maxY: 30 }, metresPerPixel: 0.2, view: 'parcels' });
  expect(renderer.ready).toBe(false);
  await renderer.setScene(sceneAt(0, 'first'), undefined, { workers: 0 });
  expect(renderer.ready).toBe(true);
  expect(notify).toHaveBeenCalledOnce();
  expect(draw().drawCalls).toBeGreaterThan(0);
  driver.lost = true;
  expect(renderer.ready).toBe(false); // Physical loss precedes the DOM event.
  const event = new Event('webglcontextlost', { cancelable: true });
  canvas.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(true);
  expect(notify).toHaveBeenCalledTimes(2);
  const uploads = operations.bufferData.mock.calls.length,
    viewports = operations.viewport.mock.calls.length;
  expect(draw().drawCalls).toBe(0);
  expect(operations.viewport).toHaveBeenCalledTimes(viewports);
  await renderer.setScene(sceneAt(100, 'latest'), undefined, { workers: 0 });
  expect(operations.bufferData).toHaveBeenCalledTimes(uploads);
  expect(renderer.ready).toBe(false);
  expect(renderer.pick({ x: 110, y: 10 }, { view: 'parcels', metresPerPixel: 0.2 })).toMatchObject({ kind: 'parcel', id: 'latest' });
  expect(notify).toHaveBeenCalledTimes(3);
  driver.lost = false;
  canvas.dispatchEvent(new Event('webglcontextrestored'));
  expect(renderer.ready).toBe(true);
  expect(notify).toHaveBeenCalledTimes(4);
  expect(operations.createProgram).toHaveBeenCalledTimes(2 * programs);
  expect(operations.bufferData.mock.calls.length).toBeGreaterThan(uploads);
  expect(draw().drawCalls).toBeGreaterThan(0);
  expect(renderer.pick({ x: 110, y: 10 }, { view: 'parcels', metresPerPixel: 0.2 })).toMatchObject({ id: 'latest' });
  const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
  try {
    driver.lost = true;
    canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
    driver.lost = false;
    driver.compileSucceeds = false;
    canvas.dispatchEvent(new Event('webglcontextrestored'));
    expect(renderer.ready).toBe(false);
    expect(warning).toHaveBeenCalledOnce();
    expect(notify).toHaveBeenCalledTimes(6);
    expect(draw().drawCalls).toBe(0);
  } finally {
    warning.mockRestore();
    renderer.dispose();
  }
  canvas.dispatchEvent(new Event('webglcontextrestored'));
  expect(notify).toHaveBeenCalledTimes(6);
  expect(renderer.ready).toBe(false);
});

it('keeps draw and allocation counts stable across a house edit in a multi-page town, then issues no further uploads', async () => {
  const { canvas, operations } = context(),
    renderer = createCityGlRenderer(canvas as unknown as HTMLCanvasElement, { allowSoftware: true });
  const shape = (x: number) => ({
    outer: [
      { x, y: 0 },
      { x: x + 12, y: 0 },
      { x: x + 12, y: 8 },
      { x, y: 8 },
    ],
    holes: [],
  });
  const plan = buildCityScene([{ key: 'town', quarters: [], blocks: [{ shape: shape(5), kind: 'urban', quarter: 0, axis: { x: 1, y: 0 } }], streets: [], enclosures: [], phases: [] } as unknown as Layout], []);
  const house = (x: number, id: string) => ({ id, function: 'domestic', footprint: [shape(x)], roof_footprint: [] }) as unknown as PlacedBuilding;
  const rest = [house(302, 'near'), house(3600, 'far')],
    set = (x: number) => buildCityBuildings({ buildings: [house(x, 'edit'), ...rest] }, plan, { roofs: false });
  const draw = () => renderer.draw({ viewport: { minX: -10, minY: -10, maxX: 3800, maxY: 20 }, metresPerPixel: 0.2, lod: 'close', view: 'buildings' });
  try {
    await renderer.setScene(plan, set(10), { workers: 0, revision: 10 });
    const draws = draw().drawCalls,
      counts = renderer.stats();
    expect(counts.pages).toBe(3);
    expect(draws).toBeGreaterThan(0);
    for (const op of [operations.bufferData, operations.bufferSubData, operations.texImage2D, operations.texSubImage2D]) op.mockClear();
    await renderer.setScene(plan, set(11), { workers: 0, revision: 11, edit: { previous: 10, rects: [{ x0: 8, y0: -1, x1: 30, y1: 10 }] } });
    expect(draw().drawCalls).toBe(draws);
    expect(operations.bufferData).not.toHaveBeenCalled();
    expect(operations.texImage2D).not.toHaveBeenCalled();
    const geometryBytes = operations.bufferSubData.mock.calls.reduce((n, c) => n + (c[2] as ArrayBufferView).byteLength, 0);
    // The four rectangle corners occur in the body and footprint passes. The unchanged trailing Y stays resident.
    expect(geometryBytes).toBe(60);
    const textureBytes = operations.texSubImage2D.mock.calls.reduce((n, c) => n + (c.at(-1) as ArrayBufferView).byteLength, 0);
    expect(textureBytes).toBe(8);
    operations.bufferSubData.mockClear();
    operations.texSubImage2D.mockClear();
    expect(draw().drawCalls).toBe(draws);
    expect(operations.bufferSubData).not.toHaveBeenCalled();
    expect(operations.texSubImage2D).not.toHaveBeenCalled();
  } finally {
    renderer.dispose();
  }
});

it('updates house lights against the uploaded revision and leaves a distant cell resident', () => {
  const { canvas, operations } = context(),
    lamps = new NightLamps(canvas.getContext()),
    plan = buildCityScene([], []);
  const house = (x: number) =>
    ({
      id: 'home',
      function: 'mixed',
      footprint: [
        {
          outer: [
            { x, y: 0 },
            { x: x + 8, y: 0 },
            { x: x + 8, y: 8 },
            { x, y: 8 },
          ],
          holes: [],
        },
      ],
      roof_footprint: [],
    }) as unknown as PlacedBuilding;
  const far = house(3300),
    make = (x: number) => buildCityBuildings({ buildings: [house(x), far] }, plan, { roofs: false });
  const first = make(10);
  lamps.step(plan, [first], false, { revision: 1 });
  const expected: number[] = [];
  nightHouseLights(house(11), (x, y, r, a) => expected.push(x, y, r, a));
  expect(expected.length).toBeGreaterThan(0);
  operations.bufferData.mockClear();
  operations.bufferSubData.mockClear();
  const next = make(11),
    houses = [next];
  lamps.step(plan, houses, false, { revision: 2, edit: { previous: 1, rects: [{ x0: 0, y0: -2, x1: 32, y1: 16 }] } });
  expect(operations.bufferData).not.toHaveBeenCalled();
  expect(operations.bufferSubData.mock.calls.map(call => Array.from(call[2] as Float32Array)).flat()).toEqual(Array.from(Float32Array.from(expected)));
  operations.bufferSubData.mockClear();
  lamps.step(plan, houses, false, { revision: 2 });
  expect(operations.bufferSubData).not.toHaveBeenCalled();
  lamps.drop(true);
});
it('compacts removed instances without leaving holes and copies resident records when the instance buffer grows', () => {
  const { canvas, operations } = context(),
    ranges = new InstanceRanges(canvas.getContext(), 3);
  ranges.replace('first', [1, 2, 3]);
  ranges.replace('second', [4, 5, 6]);
  ranges.flush();
  operations.bufferSubData.mockClear();
  ranges.replace('first', []);
  ranges.flush();
  expect(ranges.count).toBe(1);
  expect(Array.from(operations.bufferSubData.mock.calls[0][2] as Float32Array)).toEqual([4, 5, 6]);
  operations.bufferSubData.mockClear();
  ranges.replace('large', new Float32Array(90).fill(9));
  ranges.flush();
  expect(operations.bufferSubData.mock.calls[0][1]).toBe(12);
  expect(ranges.count).toBe(31);
  ranges.dispose();
});

it('reuses street range bindings on each depth and paint pass and releases them with their buffer', () => {
  const { canvas, operations } = context();
  const pack = new StrokePack(canvas.getContext(), { data: new ArrayBuffer(160), count: 4, firstWithRank: [], streetSlots: [] });
  for (const start of [1, 2, 0, 1, 2, 0]) pack.bind(start);
  expect(operations.createVertexArray).toHaveBeenCalledTimes(3);
  expect(operations.vertexAttribPointer).toHaveBeenCalledTimes(9);
  pack.dispose();
  expect(operations.deleteVertexArray).toHaveBeenCalledTimes(3);
});

it('addresses feature tables in rows the context can hold, identically on upload and in the shader', () => {
  for (const [max, width] of [
    [16384, 4096],
    [2048, 2048],
  ] as const) {
    const { canvas, driver, operations } = context();
    driver.maxTextureSize = max;
    const gl = canvas.getContext(),
      layout = tableLayout(gl);
    expect(layout.width).toBe(width);
    for (const f of [2047, 2048, 4095, 4096]) {
      // TABLE_TEXEL (shaders.ts) takes its shift from the width of the table it reads.
      const shift = width === 4096 ? 12 : 11;
      expect(tableTexel(layout, f)).toEqual([f & ((1 << shift) - 1), f >> shift]);
      expect(tableTexel(layout, f)).toEqual([f % width, Math.floor(f / width)]);
    }
    expect(() => tableRows(layout, max * width + 1)).toThrow(/exceeds/);
    const mesh = { origin: { x: 0, y: 0 }, positions: new Float32Array(), vertexFeatures: new Uint32Array(), triangles: new Uint32Array(), lines: new Uint32Array(), layers: {}, featureCount: 4097 };
    const pack = new FillPack(gl, mesh);
    operations.texImage2D.mockClear();
    operations.texSubImage2D.mockClear();
    const patch = (first: number, extra?: Uint8Array) => ({ cell: first, first, colors: { fill: new Uint8Array(8), line: new Uint8Array(8), ...(extra && { extra: { hatch: extra } }) } });
    pack.colors('day', [patch(2047), patch(4095)]);
    const rows = Math.ceil(4097 / width);
    expect(operations.texImage2D.mock.calls.map(c => c.slice(3, 5))).toEqual([
      [width, rows],
      [width, rows],
    ]);
    const writes = new Set(operations.texSubImage2D.mock.calls.map(c => c.slice(2, 5).join(',')));
    expect([...writes].sort()).toEqual((width === 4096 ? ['2047,0,2', '4095,0,1', '0,1,1'] : ['2047,0,1', '0,1,1', '2047,1,1', '0,2,1']).sort());
    // Every table texture is counted, the optional per-state ones included.
    const table = rows * width * 4;
    expect(pack.bytes).toBe(2 * table);
    pack.colors('night', [patch(0, new Uint8Array(8))]);
    expect(pack.bytes).toBe(5 * table);
    for (let variant = 0; variant < 4; variant++) pack.colors(`look ${variant}`, [patch(0)]);
    pack.table('day');
    pack.colors('incoming', [patch(0)]);
    expect(pack.has('day')).toBe(true);
    expect(pack.has('night')).toBe(false);
    pack.dispose();
  }
});

it('releases the program and both shaders of a failed link, and of an abandoned start', () => {
  const { canvas, driver, operations } = context();
  const gl = canvas.getContext();
  driver.compileSucceeds = false;
  expect(() => compile(gl, 'vs', 'fs')).toThrow(/cityGl link/);
  expect(operations.deleteShader).toHaveBeenCalledTimes(2);
  expect(operations.deleteProgram).toHaveBeenCalledTimes(1);
  deletePending(gl, startProgram(gl, 'vs', 'fs'));
  expect(operations.deleteShader).toHaveBeenCalledTimes(4);
  expect(operations.deleteProgram).toHaveBeenCalledTimes(2);
});

describe('far-town rasters under the context ledger', () => {
  /** A town of one 2 km building box at `x`: a 1,018-texel raster. */
  const town = (x: number) => ({ plan: {}, buildings: { items: [{}], bins: { boxes: [{ minX: x, minY: 0, maxX: x + 2000, maxY: 2000 }] } } }) as unknown as FarTown;
  const side = 1018,
    raster = shapeBytes({ format: 'RGBA8', width: side, height: side, levels: fullMipLevels(side, side) }),
    bake = side * side * 4 * 4;
  const view = (x: number) => ({ minX: x, minY: 0, maxX: x + 2000, maxY: 2000 });

  it('keys roof fills by their paint, independently of vector-only options', () => {
    const { canvas } = context();
    const renderer = createCityGlRendererOn(canvas.getContext());
    const options: CityGlDrawOptions = { viewport: view(0), metresPerPixel: 4, palette: 'painted-map', view: 'buildings', live: { roadLook: 'rendered', emphasis: 1 } };
    const key = renderer.roofPaintKey(options);
    expect(renderer.roofPaintKey({ ...options, roofEdges: true, colors: { buildingEdge: '#a75599' }, live: { ...options.live!, grain: true } })).toBe(key);
    expect(renderer.roofPaintKey({ ...options, colors: { building: '#a75599' } })).not.toBe(key);
    expect(renderer.roofPaintKey({ ...options, live: { ...options.live!, cave: true } })).not.toBe(key);
    renderer.dispose();
  });

  it('bakes the towns in view first, evicts out of view for them, keeps vector roofs while one is owed, and returns every byte', () => {
    const { canvas } = context();
    const gl = canvas.getContext(),
      ledger = gpuContext(gl).ledger;
    ledger.limit = 3 * raster + bake;
    const far = new FarRasters(gl),
      towns = [town(30000), town(10000), town(0), town(20000)],
      baked: number[] = [];
    const work = (at: number) => far.work(towns, 'look', view(at), rect => baked.push(rect.minX + 18));
    far.link(false);
    expect(work(0)).toBe(true);
    // The town in view comes first, then the others nearest first while they fit without evicting anything.
    expect(baked).toEqual([0]);
    expect(far.missingIn(towns, 'look', view(0))).toBe(false);
    while (work(0));
    expect(baked).toEqual([0, 10000, 20000]);
    expect(far.count).toBe(3);
    expect(ledger.stats().peak).toBeLessThanOrEqual(ledger.limit);
    // The fourth does not fit: out of view it waits, and keeps its vector roofs.
    expect(far.missingIn(towns, 'look', view(30000))).toBe(true);
    // In view, the least recently drawn raster out of view makes room for it.
    far.draw({ rect: view(10000), now: 5, worldToClip: new Float32Array(9) } as unknown as LiveFrame, 'look', 1, false, { drawCalls: 0, triangles: 0, ms: 0 });
    far.draw({ rect: view(20000), now: 6, worldToClip: new Float32Array(9) } as unknown as LiveFrame, 'look', 1, false, { drawCalls: 0, triangles: 0, ms: 0 });
    expect(work(30000)).toBe(true);
    expect(baked).toEqual([0, 10000, 20000, 30000]);
    expect(far.missingIn(towns, 'look', view(30000))).toBe(false);
    expect(far.missingIn(towns, 'look', view(0))).toBe(true);
    expect(ledger.stats().peak).toBeLessThanOrEqual(ledger.limit);
    // Finished towns are not looked at again: one more slice examines only the evicted town.
    const examined = far.examined;
    expect(work(30000)).toBe(false);
    expect(far.examined - examined).toBe(1);
    far.drop(true);
    expect(ledger.used()).toBe(0);
  });

  it('keeps the vector roofs of a town in view that cannot fit at all', () => {
    const { canvas } = context();
    const gl = canvas.getContext();
    gpuContext(gl).ledger.limit = raster;
    const far = new FarRasters(gl),
      towns = [town(0)];
    expect(far.work(towns, 'look', view(0), () => {})).toBe(true);
    expect(far.count).toBe(0);
    expect(far.missingIn(towns, 'look', view(0))).toBe(true);
    expect(far.work(towns, 'look', view(0), () => {})).toBe(false);
    expect(gpuContext(gl).ledger.used()).toBe(0);
  });

  it('uses the vector roofs of the new paint until its visible rasters are ready', () => {
    const { canvas } = context();
    const gl = canvas.getContext();
    const far = new FarRasters(gl);
    const towns = [town(0), town(30000)];
    const rect = { ...view(0), maxX: 32000 };
    const frame = { rect, now: 5, worldToClip: new Float32Array(9) } as unknown as LiveFrame;
    const painted = (key: string) => {
      const stats = { drawCalls: 0, triangles: 0, ms: 0 };
      far.draw(frame, key, 1, false, stats);
      return stats.drawCalls;
    };
    far.link(false);
    while (far.work(towns, 'winter', rect, () => {}));
    expect(painted('winter')).toBe(2);
    expect(far.missingIn(towns, 'summer', rect)).toBe(true);
    expect(painted('summer')).toBe(0);
    expect(far.work(towns, 'summer', rect, () => {})).toBe(true);
    expect(far.missingIn(towns, 'summer', rect)).toBe(true);
    expect(painted('summer')).toBe(1);
    expect(far.work(towns, 'summer', rect, () => {})).toBe(true);
    expect(far.missingIn(towns, 'summer', rect)).toBe(false);
    expect(painted('summer')).toBe(2);
    far.drop(true);
  });
});
