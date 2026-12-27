import { afterEach, expect, it, vi } from 'vitest';
import type { LiveFrame } from '../src/render/live/contract';
import { FarmTreeIndex } from '../src/render/farmTrees';
import { TREE_STRIDE, type TreeInputs } from '../src/render/terrain3dTrees';
import { RootJobs, type RootMessage, type RootReply } from '../src/render/vegetation/rootJobs';
import { rootBlockSteps, treeRoots, type RootBlock } from '../src/render/vegetation/rootCache';
import { seatedTrees, treeRootSource } from '../src/render/vegetation/rootSource';
import { RootWorkers, type RootJob } from '../src/render/vegetation/rootWorkers';
import { createFrameCamera, frameCamera } from '../src/render/world/camera';
import { GroundShape } from '../src/render/world/groundShape';
import { TerrainHeights } from '../src/render/world/heights';
import type { TreeYards } from '../src/render/world/paintedTrees3d';
import { createWorldTreesLayer } from '../src/render/world/treesLayer';
import { treeWater } from '../src/render/world/treesWater';

const WIDTH = 1920;
const noise = (i: number): number => (Math.imul(i ^ (i >>> 7), 0x9e3779b1) >>> 0) / 2 ** 32;
const bytes = (n: number, at: (x: number, y: number, k: number) => number): Uint8Array => Uint8Array.from({ length: n * n * 4 }, (_, i) => at((i >> 2) % n, Math.floor((i >> 2) / n), i & 3));

/** A wood on rough ground by the sea, with a river, a lake, fields, an orchard, a vineyard, a clearing, a farm and a levelled town block. */
function wood() {
  const n = 96,
    on = 480,
    dn = 960;
  const heights = new TerrainHeights(
    Float32Array.from({ length: n * n }, (_, i) => 3 * ((i % n) - 12) + 40 * noise(i)),
    n,
    WIDTH,
    0,
    1.7,
    true,
  );
  const shape = new GroundShape(WIDTH);
  for (let j = 300; j < 420; j++) for (let i = 300; i < 420; i++) shape.level(i, j, 0.05 * (i - 360) + noise(i * j));
  const square = (x: number, y: number, side: number) => [
    { x, y },
    { x: x + side, y: y + 3 },
    { x: x + side - 4, y: y + side },
    { x: x + 2, y: y + side },
  ];
  const orchard = square(980, 610, 90),
    vines = square(800, 620, 60);
  const within = (x: number, y: number, cell: number, ring: { x: number; y: number }[]) => (x + 0.5) * cell > ring[0].x && (x + 0.5) * cell < ring[2].x && (y + 0.5) * cell > ring[0].y && (y + 0.5) * cell < ring[2].y;
  const water = treeWater({
    raster: { n: 64, width: WIDTH, water: new Uint8Array(64 * 64) },
    rivers: Float32Array.of(300, 0, 900, 1900, 6, 14, 1, 0, 0),
    drawn: {
      coast: { x: 0, y: 0, width: WIDTH, n: 64, data: Float32Array.from({ length: 4096 }, (_, i) => 30 * (6 - (i % 64))) },
      lakeCoverage: { x: 0, y: 0, width: WIDTH, n: 128, data: Uint8Array.from({ length: 128 * 128 }, (_, i) => (Math.hypot((i % 128) - 80, Math.floor(i / 128) - 30) < 8 ? 255 : 0)) },
    },
  });
  const inputs: Omit<TreeInputs, 'height'> = {
    field: { x: 0, y: 0, width: WIDTH, n: 120, rgba: bytes(120, (x, y, k) => [235, 90 + 60 * noise(x + 7 * y), 90, 128][k]), bank: bytes(120, (_x, _y, k) => [140, 128, 40, 0][k]), key: 'wood' },
    occupation: {
      x: 0,
      y: 0,
      width: WIDTH,
      n: on,
      key: 'land',
      rgba: bytes(on, (x, y, k) => {
        const planted = within(x, y, 4, orchard) || within(x, y, 4, vines);
        return [planted || y > 300 ? 180 : 60, 128, planted ? 4 : y > 300 ? 1 : 0, 255][k];
      }),
      clearings: [{ outer: square(1100, 900, 70) }],
      detail: {
        x: 0,
        y: 0,
        width: WIDTH,
        n: dn,
        rgba: bytes(dn, (_x, _y, k) => [0, 0, 0, 255][k]),
        key: 'detail',
        orchards: [
          { poly: orchard, holes: [square(1010, 640, 15)], along: [1, 0], landClass: 'olive' },
          { poly: vines, along: [1, 0], landClass: 'vineyard', rowSpacing: 2.1 },
        ],
      },
    },
    seed: 90210,
    climate: { temperature: 9, precipitation: 850 },
    climateZone: 'temperate',
    calendar: { larch: 0.4 },
    renderV2: 1,
    zone: 4,
    season: 0.3,
    water,
    farms: new FarmTreeIndex([
      {
        pos: { x: 700, y: 700 },
        trees: [
          { x: 700, y: 700 },
          { x: 706, y: 701 },
        ],
      } as never,
    ]),
  };
  const yards = { blockKey: () => '', modelled: (bx: number, by: number) => (bx === 7 && by === 7 ? [{ x: 720, y: 715, radius: 3, tint: 0.4, kind: 'conifer', deciduous: false }] : []) } as unknown as TreeYards;
  return { inputs, heights, shape, yards };
}

const made = (steps: Generator<void, RootBlock>): RootBlock => {
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
};

/** A worker whose messages are cloned and transferred as a real one's, answering when told to. */
class FakeWorker {
  static all: FakeWorker[] = [];
  static broken = false;
  onmessage?: (event: { data: RootReply }) => void;
  onerror?: (event: { message: string }) => void;
  readonly jobs = new RootJobs();
  readonly seen: RootMessage[] = [];
  readonly replies: RootReply[] = [];
  constructor() {
    FakeWorker.all.push(this);
  }
  postMessage(message: RootMessage, transfer: Transferable[]): void {
    const received = structuredClone(message, { transfer: transfer as never });
    this.seen.push(received);
    const reply = this.jobs.handle(received);
    if (reply) this.replies.push(reply);
  }
  terminate(): void {}
  static answer(): void {
    for (const worker of FakeWorker.all)
      if (FakeWorker.broken) worker.onerror?.({ message: 'broken' });
      else for (const reply of worker.replies.splice(0)) worker.onmessage?.({ data: structuredClone(reply) });
  }
}
afterEach(() => {
  FakeWorker.all = [];
  FakeWorker.broken = false;
  vi.unstubAllGlobals();
  treeRoots.clear();
});

it('makes in a worker the very block the page makes, and sends an edit its own rasters only', () => {
  vi.stubGlobal('Worker', FakeWorker);
  const { inputs, heights, shape, yards } = wood(),
    page = seatedTrees(inputs, heights, shape),
    workers = new RootWorkers();
  const check = (source: typeof inputs, reference: TreeInputs, blocks: [number, number][]): number => {
    const plain = treeRootSource(source, heights, shape)!;
    expect(workers.publish(plain, Infinity)).toBe(true);
    let trees = 0;
    for (const [bx, by] of blocks) {
      const area = [bx * 96, by * 96, bx * 96 + 96, by * 96 + 96] as const,
        job = workers.request(bx, by, [...source.farms!.in(...area)], yards.modelled(bx, by)) as RootJob;
      expect(job.block).toBeUndefined();
      FakeWorker.answer();
      const expected = made(rootBlockSteps(reference, bx, by, yards));
      expect(job.block).toEqual(expected);
      expect(new Uint8Array(job.block!.data.buffer)).toEqual(new Uint8Array(expected.data.buffer));
      trees += expected.count;
    }
    return trees;
  };
  // The river, the lake, the shore, the shaped ground with the farm and town trees, the orchard and vineyard, the clearing, the fields.
  expect(
    check(inputs, page, [
      [4, 3],
      [12, 4],
      [3, 6],
      [7, 7],
      [8, 6],
      [10, 6],
      [11, 9],
      [15, 14],
    ]),
  ).toBeGreaterThan(2000);
  // The page's arrays are still its own.
  expect(heights.data.length).toBe(96 * 96);
  const before = FakeWorker.all.map(worker => worker.seen.length),
    occupation = { ...inputs.occupation!, rgba: inputs.occupation!.rgba.map((v, i) => (i % 4 === 2 && v === 1 ? 7 : v)), key: 'edited' },
    edited = { ...inputs, occupation };
  check(edited, seatedTrees(edited, heights, shape), [
    [15, 14],
    [8, 6],
  ]);
  FakeWorker.all.forEach((worker, i) => expect(worker.seen.slice(before[i]).filter(message => message.kind === 'array')).toHaveLength(1));
  workers.dispose();
});

function stand(source: ReturnType<typeof wood>, answer?: () => void) {
  const uploads: string[] = [];
  const gl = new Proxy(
    {
      getProgramParameter: () => true,
      getExtension: () => null,
      bufferData: (_target: number, data: Float32Array | Uint16Array) => {
        if (data instanceof Float32Array && data.length % TREE_STRIDE === 0 && data.length > 500) uploads.push(Buffer.from(data.buffer, data.byteOffset, data.byteLength).toString('base64'));
      },
    } as Record<string, unknown>,
    { get: (target, name: string) => target[name] ?? (name.startsWith('create') ? () => ({}) : () => undefined) },
  ) as unknown as WebGL2RenderingContext;
  const layer = createWorldTreesLayer(gl, { inputs: () => source.inputs, terrain: () => source.heights, yardTrees: () => source.yards, distance: () => 500, shown: () => true, invalidate: () => {} }),
    camera = createFrameCamera(),
    view = { cx: 900, cy: 700, scale: 4, pitch: 0.7, yaw: 0 };
  frameCamera(camera, view, 1600, 900, 1600, 900, 1, source.heights);
  const frame = { gl, view, cssW: 1600, cssH: 900, width: 1600, height: 900, dpr: 1, camera } as unknown as LiveFrame;
  let waited = false;
  layer.draw(frame);
  for (let i = 0; i < 2000 && layer.work!(50, frame); i++) {
    waited ||= layer.pendingPresentation();
    layer.draw(frame);
    answer?.();
  }
  expect(layer.work!(50, frame)).toBe(false);
  layer.dispose();
  return { uploads: uploads.sort(), waited };
}

it('stands the same trees with workers, without them and after they fail', () => {
  const source = wood();
  source.heights.shape = source.shape;
  const page = stand(source).uploads;
  expect(page.length).toBeGreaterThan(20);
  vi.stubGlobal('Worker', FakeWorker);
  treeRoots.clear();
  const workers = stand(source, FakeWorker.answer);
  expect(FakeWorker.all.some(worker => worker.seen.some(message => message.kind === 'block'))).toBe(true);
  expect(workers.waited).toBe(true);
  expect(workers.uploads.length).toBe(page.length);
  expect(workers.uploads.every((block, i) => block === page[i])).toBe(true);
  treeRoots.clear();
  FakeWorker.all = [];
  FakeWorker.broken = true;
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const fallback = stand(source, FakeWorker.answer).uploads;
  expect(warn).toHaveBeenCalledOnce();
  expect(fallback.every((block, i) => block === page[i])).toBe(true);
  warn.mockRestore();
});
