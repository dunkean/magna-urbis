import { expect, it, vi } from 'vitest';
import type { DisplayList, DrawOp, Mat } from '../src/render/gpu/contract';
import { SPRITE_STRIDE } from '../src/render/gpu/contract';
import { createLiveRasterizer } from '../src/render/gpu/liveRasterizer';
import { visibleOps } from '../src/render/gpu/opIndex';
import { RecPath2D } from '../src/render/gpu/path';
import { RecordingCanvas, type RecordingContext } from '../src/render/gpu/recorder';
import { gpuContext } from '../src/render/gpu/context';
import { compose, overlaps, scale, transformedBox, union, type Box } from '../src/render/gpu/transforms';

vi.mock('../src/render/gpu/opIndex', async importOriginal => {
  const actual = await importOriginal<typeof import('../src/render/gpu/opIndex')>();
  return { ...actual, visibleOps: vi.fn(actual.visibleOps) };
});

const TILE = 256;
const line = (x0: number, y0: number, x1: number, y1: number): RecPath2D => {
  const path = new RecPath2D();
  path.moveTo(x0, y0);
  path.lineTo(x1, y1);
  return path;
};

/** A world drawing: many distant marks around a tile with an erase, clips, a clear, a global destination-in with an
 * empty source and a translucent road network of two ops (shared coverage) crossing the tile seam at x = 256. */
function world(sprites: boolean): DisplayList {
  const canvas = new RecordingCanvas(8192, 8192),
    ctx = canvas.getContext('2d')! as unknown as RecordingContext & CanvasRenderingContext2D;
  for (let k = 0; k < 400; k++) {
    const x = 600 + (k % 20) * 370,
      y = 600 + Math.floor(k / 20) * 370;
    ctx.fillStyle = k % 2 ? '#c04020' : '#2040c0';
    ctx.fillRect(x, y, 40, 30);
    if (k % 5 === 0) {
      ctx.strokeStyle = k % 10 ? 'rgba(10, 80, 20, 0.5)' : '#103010';
      ctx.lineWidth = 3 + (k % 7);
      ctx.lineJoin = k % 3 ? 'round' : 'miter';
      ctx.stroke(line(x, y, x + 60, y + 20));
    }
    if (sprites && k % 50 === 0) ctx.drawImage({ width: 16, height: 16 } as HTMLCanvasElement, x, y);
  }
  ctx.save();
  ctx.beginPath();
  ctx.rect(100, 100, 120, 120);
  ctx.clip();
  ctx.fillStyle = '#806040';
  ctx.fillRect(40, 40, 400, 400);
  ctx.restore();
  ctx.globalCompositeOperation = 'destination-out';
  ctx.fillStyle = '#000000';
  ctx.fillRect(150, 30, 60, 60);
  ctx.globalCompositeOperation = 'source-over';
  ctx.clearRect(7000, 7000, 50, 50);
  ctx.save();
  ctx.beginPath();
  ctx.rect(5000, 5000, 100, 100);
  ctx.clip();
  ctx.globalCompositeOperation = 'destination-in';
  ctx.beginPath();
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = 'rgba(200, 180, 60, 0.6)';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokePaths([line(180, 150, 330, 170), line(330, 170, 420, 260), line(3000, 3000, 3100, 3050)], () => 4);
  ctx.strokePaths([line(250, 60, 262, 240), line(6000, 900, 6100, 950)], () => 7);
  ctx.globalCompositeOperation = 'destination-in';
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.fill();
  return canvas.finish();
}

/** The replay's own per-op bounds test: op box under the composed matrix with the exact stroke pad. */
function reaches(op: DrawOp, post: Mat, dpr: number, view: Box): boolean {
  if (op.type === 'clear' || op.composite === 'destination-in') return true;
  if (op.type === 'sprites') {
    let box: Box = [Infinity, Infinity, -Infinity, -Infinity];
    const v = op.instances;
    for (let i = 0, k = 0; i < op.count; i++, k += SPRITE_STRIDE) box = union(box, transformedBox([v[k + 4], v[k + 5], v[k + 4] + v[k + 6], v[k + 5] + v[k + 7]], [v[k + 8], v[k + 9], v[k + 10], v[k + 11], v[k + 12], v[k + 13]]));
    return overlaps(transformedBox(box, op.transform ? compose(post, op.transform) : post, 1), view);
  }
  const m = compose(post, op.transform);
  let pad = 1;
  if (op.type === 'stroke') {
    const s = scale(m),
      width = op.widthAt ? op.widthAt(s / dpr) * dpr : op.width * s,
      k = op.contourLine ? 1 : Math.max(op.cap === 'square' ? Math.SQRT2 : 1, op.join === 'miter' ? op.miterLimit : 1) / 2;
    pad = k * Math.max(1, width) + (op.contourLine ? 2 : 1);
  }
  let box: Box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const path of op.paths) box = union(box, path.bounds());
  return overlaps(transformedBox(box, m, pad), view);
}

it('keeps every op a target can see, in order, and leaves distant ones out', () => {
  const list = world(true),
    view: Box = [0, 0, TILE, TILE];
  const turn = Math.PI / 6;
  const posts: [Mat, number][] = [
    [[1, 0, 0, 1, 0, 0], 1],
    [[1, 0, 0, 1, -128, -64], 1],
    [[0.5, 0, 0, 0.5, -1500, -1500], 0.5],
    [[3, 0, 0, 3, -900, -480], 2],
    [[2 * Math.cos(turn), 2 * Math.sin(turn), -2 * Math.sin(turn), 2 * Math.cos(turn), 100, -300], 2],
  ];
  expect(visibleOps(list, posts[0][0], 1, view)).toBeNull();
  const always = list.ops.flatMap((op, i) => (op.type === 'clear' || op.composite === 'destination-in' ? [i] : []));
  expect(always.length).toBe(3);
  for (const [post, dpr] of posts) {
    const shown = visibleOps(list, post, dpr, view)!;
    expect(shown).not.toBeNull();
    const kept = [...shown];
    expect(kept).toEqual([...new Set(kept)].sort((a, b) => a - b));
    const expected = list.ops.flatMap((op, i) => (reaches(op, post, dpr, view) ? [i] : []));
    expect(expected.filter(i => !kept.includes(i))).toEqual([]);
    for (const i of always) expect(kept).toContain(i);
    expect(kept.length).toBeLessThan(list.ops.length / 4);
  }
  // A view over the whole drawing visits every op.
  expect(visibleOps(list, [1 / 40, 0, 0, 1 / 40, 40, 40], 1, view)).toBeNull();
});

/** Every GL call of a replay, arguments copied. */
function glLog() {
  const log: unknown[][] = [];
  const constants = new Map<string, number>();
  const parallel = { COMPLETION_STATUS_KHR: 0x91b1 };
  const fixed: Record<string, (...args: unknown[]) => unknown> = {
    isContextLost: () => false,
    getExtension: (name: unknown) => (name === 'KHR_parallel_shader_compile' ? parallel : null),
    getParameter: () => 8192,
    getError: () => 0,
    getProgramParameter: () => 1,
    getShaderParameter: () => true,
    getActiveUniform: () => null,
    getUniformLocation: (_program: unknown, name: unknown) => name,
  };
  const gl = new Proxy({} as Record<string, unknown>, {
    get(_target, key: string) {
      if (/^[A-Z_0-9]+$/.test(key)) {
        if (!constants.has(key)) constants.set(key, constants.size + 1);
        return constants.get(key);
      }
      if (key === 'canvas') return undefined;
      return (...args: unknown[]) => {
        log.push([key, ...args.map(a => (ArrayBuffer.isView(a) ? Array.from(a as Float32Array) : a))]);
        if (key in fixed) return fixed[key](...args);
        return key.startsWith('create') ? {} : undefined;
      };
    },
  }) as unknown as WebGL2RenderingContext;
  return { gl, log };
}

it('replays a tile through the index with the same GL calls as a full scan', () => {
  const { gl, log } = glLog(),
    raster = createLiveRasterizer(gl)!,
    list = world(false);
  try {
    expect(raster.warm()).toBe(true);
    raster.prepare(list);
    for (const [post, dpr] of [
      [[1, 0, 0, 1, -128, -64], 1],
      [[2, 0, 0, 2, -300, -200], 2],
    ] as [Mat, number][]) {
      const replay = (): unknown[][] => {
        log.length = 0;
        raster.replayLive([{ list, post, scissor: [0, 0, 8192, 8192], dpr }], null, TILE, TILE);
        return log.slice();
      };
      replay();
      const indexed = replay();
      const shown = vi.mocked(visibleOps).mock.results.at(-1)!.value as Int32Array | null;
      expect(shown?.length).toBeLessThan(list.ops.length / 4);
      vi.mocked(visibleOps).mockReturnValueOnce(null);
      const full = replay();
      expect(indexed.some(call => String(call[0]).startsWith('draw'))).toBe(true);
      expect(indexed).toEqual(full);
    }
  } finally {
    raster.dispose();
  }
});

it('charges retained vector buffers to the context ledger and returns them once', () => {
  const { gl } = glLog(),
    ledger = gpuContext(gl).ledger,
    raster = createLiveRasterizer(gl)!;
  expect(raster.warm()).toBe(true);
  raster.prepare(world(true));
  const owners = ledger.stats().owners;
  expect(owners['vector:geometry'].bytes).toBeGreaterThan(0);
  expect(owners['vector:sprites'].bytes).toBe(8 * SPRITE_STRIDE * 4);
  expect(ledger.used()).toBe(owners['vector:geometry'].bytes + owners['vector:sprites'].bytes);
  expect(raster.bytes()).toBeGreaterThanOrEqual(ledger.used());
  raster.dropContext();
  expect(ledger.used()).toBe(0);
  raster.dispose();
  expect(ledger.used()).toBe(0);
});
