import { beforeEach, expect, it, vi } from 'vitest';
import { createContourInk, type ContourInkSource } from '../src/render/live/contourInk';
import type { LiveFrame } from '../src/render/live/contract';
import { createTexture } from '../src/render/gpu/targets';
import { HeightTextureSlot } from '../src/render/world/heightTexture';
import { volumeProgramLinked } from '../src/render/world/volumes';

vi.mock('../src/render/live/contract', () => ({ resetLiveState: vi.fn() }));
vi.mock('../src/render/gpu/targets', () => ({
  createTexture: vi.fn((_gl: unknown, shape: { width: number }) => ({ ok: true, handle: {}, allocation: { bytes: shape.width ** 2 * 4, generation: 0, release: vi.fn() } })),
  checkedRun: (_gl: unknown, submit: () => void) => {
    submit();
    return 0;
  },
}));
vi.mock('../src/render/gpu/context', () => ({ contextGeneration: () => 0 }));
vi.mock('../src/render/world/volumes', () => ({ startVolumeProgram: vi.fn(() => ({})), uniformsOf: (_gl: unknown, _program: unknown, names: string[]) => Object.fromEntries(names.map(name => [name, name])), volumeProgramLinked: vi.fn(() => true) }));
beforeEach(() => vi.clearAllMocks());

function fixture() {
  const mock = {
    getExtension: () => ({}),
    isContextLost: () => false,
    deleteProgram: vi.fn(),
    useProgram: vi.fn(),
    activeTexture: vi.fn(),
    bindTexture: vi.fn(),
    uniform1i: vi.fn(),
    uniform4f: vi.fn(),
    uniform1f: vi.fn(),
    uniform2f: vi.fn(),
    uniform3f: vi.fn(),
    enable: vi.fn(),
    blendFunc: vi.fn(),
    drawArrays: vi.fn(),
    TRIANGLE_STRIP: 5,
    NO_ERROR: 0,
    texSubImage2D: vi.fn(),
    pixelStorei: vi.fn(),
    bindBuffer: vi.fn(),
    deleteTexture: vi.fn(),
  };
  const initial: ContourInkSource = { data: new Float32Array([0, 5, 10, 15]), side: 2, size: 100, intervals: [20, 5, 1], thin: 1, index: 1, rgba: [0.2, 0.3, 0.1, 0.5] };
  let source: ContourInkSource | undefined = initial;
  const frame = (scale: number): LiveFrame => ({ view: { scale }, worldToPixel: [scale * 2, scale * 2, 25, 35], target: null, width: 800, height: 600, dpr: 2 }) as unknown as LiveFrame;
  const ink = createContourInk(mock as unknown as WebGL2RenderingContext, () => source);
  return {
    mock,
    initial,
    ink,
    frame,
    set(value: typeof source) {
      source = value;
    },
    paint(scale: number) {
      const f = frame(scale);
      expect(ink.work(1, f)).toBe(false);
      ink.draw(f);
    },
  };
}

it('draws the complete height field with two triangles, reusing the grid through zoom, pan, recolour and hide/show', () => {
  const f = fixture();
  for (const scale of [0.06, 0.13, 0.15, 0.53, 0.56]) f.paint(scale);
  expect(f.mock.uniform1f.mock.calls.map(call => call[1])).toEqual([20, 20, 5, 5, 1]);
  f.set(undefined);
  f.paint(1);
  expect(f.ink.visible()).toBe(false);
  expect(f.mock.drawArrays).toHaveBeenCalledTimes(5);
  f.set({ ...f.initial, rgba: [1, 0, 0, 0.9] });
  f.paint(1);
  expect(f.mock.uniform4f).toHaveBeenCalledWith('uInk', 1, 0, 0, 0.9);
  expect(f.mock.drawArrays).toHaveBeenLastCalledWith(5, 0, 4);
  expect(createTexture).toHaveBeenCalledTimes(1);
  expect(f.ink.stats()).toMatchObject({ drawCalls: 1, triangles: 2, bytes: 16 });
});

it('waits for the program, replaces the grid on terrain change and reacquires it after a context loss', () => {
  const f = fixture();
  vi.mocked(volumeProgramLinked).mockReturnValueOnce(false);
  expect(f.ink.work(1, f.frame(1))).toBe(true);
  expect(createTexture).not.toHaveBeenCalled();
  f.paint(1);
  const previous = f.ink.content();
  const next = { ...f.initial, data: new Float32Array([5, 6, 7, 8]) };
  f.set(next);
  vi.mocked(createTexture).mockImplementationOnce(() => {
    throw Error('allocation');
  });
  expect(() => f.ink.work(1, f.frame(1))).toThrow('allocation');
  expect(f.ink.content()).toBe(previous);
  expect(f.mock.deleteTexture).not.toHaveBeenCalled();
  f.paint(1);
  expect(f.ink.content()).toBe(next);
  expect(f.mock.deleteTexture).toHaveBeenCalledTimes(1);
  f.ink.contextLost();
  expect(f.ink.visible()).toBe(false);
  expect(f.ink.ready()).toBe(false);
  f.paint(1);
  expect(f.ink.content()).toBe(next);
  f.ink.dispose();
  expect(f.mock.deleteTexture).toHaveBeenCalledTimes(2);
});

it('feathers the painted stroke and adds nested lines without moving its main interval', () => {
  const f = fixture();
  f.set({ ...f.initial, intervals: [20, 20, 20], painted: true });
  f.paint(0.7);
  expect(f.mock.uniform3f).toHaveBeenLastCalledWith('uPaint', 0.68, 0, 0);
  f.paint(4);
  expect(f.mock.uniform3f).toHaveBeenLastCalledWith('uPaint', 0.68, 0.62, 0);
  f.paint(22);
  expect(f.mock.uniform3f).toHaveBeenLastCalledWith('uPaint', 0.68, 0.62, 0.5);
  expect(f.mock.uniform1f.mock.calls.map(call => call[1])).toEqual([20, 20, 20]);
});

it('streams a large replacement in bounded rows and shares the upload and lifetime with the tilted terrain', () => {
  const f = fixture();
  f.paint(1);
  const old = f.ink.content(),
    next = { ...f.initial, data: new Float32Array(1024 ** 2), side: 1024 };
  const relief = new HeightTextureSlot(f.mock as unknown as WebGL2RenderingContext);
  f.set(next);
  expect(f.ink.work(1, f.frame(1))).toBe(true);
  expect(f.ink.content()).toBe(old);
  expect(relief.prepare(next.data, 1024)).toBe(false);
  expect(f.ink.work(1, f.frame(1))).toBe(true);
  expect(relief.prepare(next.data, 1024)).toBe(true);
  f.paint(1);
  expect(createTexture).toHaveBeenCalledTimes(2);
  expect(f.mock.texSubImage2D.mock.calls.slice(1).map(call => call.slice(3, 6))).toEqual([
    [0, 1024, 256],
    [256, 1024, 256],
    [512, 1024, 256],
    [768, 1024, 256],
  ]);
  f.ink.dispose();
  expect(f.mock.deleteTexture).toHaveBeenCalledTimes(1);
  relief.dispose();
  expect(f.mock.deleteTexture).toHaveBeenCalledTimes(2);
});
