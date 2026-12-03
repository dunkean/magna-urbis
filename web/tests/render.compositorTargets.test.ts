import { afterEach, expect, it, vi } from 'vitest';
import { captureContext } from './render.compositorFixture';
import { gpuContext } from '../src/render/gpu/context';
import { IdleErrorRead } from '../src/render/gpu/glErrors';
import { createLiveRasterizer, vectorSubmission } from '../src/render/gpu/liveRasterizer';
import { IDENTITY } from '../src/render/gpu/contract';
import { Program } from '../src/render/gpu/program';
import { RecordingCanvas } from '../src/render/gpu/recorder';
import { createGpuTimer } from '../src/render/live/gpuTimer';
import { installOpProbe, type OpGpuTotals } from '../src/render/live/gpuOpProbe';
import { createIsolatedGroup } from '../src/render/live/isolatedGroup';
import { createRasterQuad } from '../src/render/live/rasterQuad';
import { forgetLiveState, resetLiveState } from '../src/render/live/contract';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('attributes isolated vector passes to the moving frame and style that submitted them', () => {
  const { gl, calls } = captureContext();
  calls.getExtension.mockReturnValue({ TIME_ELAPSED_EXT: 50, GPU_DISJOINT_EXT: 51 });
  calls.getParameter.mockReturnValue(false);
  calls.getQueryParameter.mockImplementation((_query, key) => (key === gl.QUERY_RESULT_AVAILABLE ? true : 2000000));
  const totals: OpGpuTotals = { frames: 0, ops: {} };
  const probe = installOpProbe(gl, totals);
  try {
    probe.frame(true);
    probe.layer('overlay');
    expect(probe.group('group clear')).toBe(true);
    probe.endGroup();
    probe.endFrame();
    expect(probe.group('group clear')).toBe(false);
    totals.ops = {};
    probe.frame(true);
    expect(totals.ops).toEqual({});
    expect(probe.group('group resolve')).toBe(true);
    probe.endLayer();
    probe.endFrame();
    probe.frame(false);
    expect(totals.ops['overlay: group resolve']).toEqual([2, 1]);
    probe.frame(true);
    probe.group('group composite');
    probe.endFrame();
    calls.getParameter.mockReturnValueOnce(true);
    probe.frame(false);
    expect(totals.ops['overlay: group composite']).toBeUndefined();
  } finally {
    probe.dispose();
  }
});

it('resets just the state changed by a layer and forgets it on context loss', () => {
  const { gl, calls } = captureContext();
  const target = gl.createFramebuffer()!;
  resetLiveState(gl, target, 12, 8);
  calls.bindFramebuffer.mockClear();
  calls.depthMask.mockClear();
  calls.disable.mockClear();
  resetLiveState(gl, target, 12, 8);
  expect(calls.bindFramebuffer).not.toHaveBeenCalled();
  expect(calls.depthMask).not.toHaveBeenCalled();
  expect(calls.disable).not.toHaveBeenCalled();

  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
  gl.depthMask(false);
  gl.enable(gl.SCISSOR_TEST);
  resetLiveState(gl, target, 12, 8);
  expect(calls.bindFramebuffer.mock.calls).toEqual([
    [gl.READ_FRAMEBUFFER, null],
    [gl.FRAMEBUFFER, target],
  ]);
  expect(calls.depthMask.mock.calls).toEqual([[false], [true]]);
  expect(calls.disable.mock.calls).toEqual([[gl.SCISSOR_TEST]]);

  forgetLiveState(gl);
  resetLiveState(gl, target, 12, 8);
  expect(calls.disable).toHaveBeenCalledTimes(5);
});

it('draws overlapping isolated multiply washes once and restores the normal blend for the next target', () => {
  const { gl } = captureContext();
  const blend = vi.fn();
  gl.blendFuncSeparate = blend;
  const raster = createLiveRasterizer(gl)!;
  const canvas = new RecordingCanvas(64, 64);
  const paint = canvas.getContext('2d')!;
  paint.globalAlpha = 0.6;
  paint.globalCompositeOperation = 'multiply';
  paint.fillRect(2, 2, 36, 36);
  paint.fillRect(8, 8, 36, 36);
  const list = canvas.finish();
  const parts = [{ list, post: IDENTITY, scissor: [0, 0, 64, 64] as [number, number, number, number] }];
  try {
    raster.prepare(list);
    raster.replayLive(parts, null, 64, 64, true);
    expect(blend).toHaveBeenCalledWith(gl.DST_COLOR, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const isolatedDraws = raster.lastStats().drawCalls;
    expect(isolatedDraws).toBeGreaterThan(0);
    raster.replayLive(parts, null, 64, 64);
    expect(blend).toHaveBeenCalledWith(gl.ONE_MINUS_DST_ALPHA, gl.ONE, gl.ONE_MINUS_DST_ALPHA, gl.ONE);
    expect(raster.lastStats().drawCalls).toBeGreaterThan(isolatedDraws);
  } finally {
    raster.dispose();
  }
});

it('checks real-size attachments after a smaller target and releases an incomplete candidate', () => {
  const { gl, calls } = captureContext();
  const group = createIsolatedGroup(gl, 'compositor:isolated');
  const ledger = gpuContext(gl).ledger;
  const small = group.ensure(4, 4, 4);
  expect(small?.samples).toBe(4);
  expect(ledger.used()).toBe(4 * 4 * 36);
  expect(calls.checkFramebufferStatus).toHaveBeenCalledTimes(2);

  calls.checkFramebufferStatus.mockReturnValueOnce(gl.FRAMEBUFFER_INCOMPLETE_ATTACHMENT);
  expect(group.ensure(3840, 2160, 4)).toBeUndefined();
  expect(calls.checkFramebufferStatus).toHaveBeenCalledTimes(3);
  expect(ledger.used()).toBe(4 * 4 * 36);
  expect(ledger.stats().peak).toBe((4 * 4 + 3840 * 2160) * 36);
  expect(calls.deleteFramebuffer).toHaveBeenCalledTimes(2);
  expect(calls.deleteRenderbuffer).toHaveBeenCalledTimes(2);
  expect(calls.deleteTexture).toHaveBeenCalledTimes(1);

  const fallback = group.ensure(3840, 2160);
  expect(fallback?.samples).toBe(1);
  expect(fallback?.fbo).toBe(fallback?.resolve);
  expect(ledger.used()).toBe(3840 * 2160 * 8);
  expect(group.ensure(3840, 2160, 4)).toBeUndefined();
  expect(group.ensure(3840, 2160)).toBe(fallback);
  expect(calls.checkFramebufferStatus).toHaveBeenCalledTimes(4);
  group.drop();
  expect(ledger.used()).toBe(0);
});

it.each(['null texture', 'storage OOM'])('unwinds a partially allocated group after %s', mode => {
  const { gl, calls } = captureContext();
  const group = createIsolatedGroup(gl, 'compositor:isolated');
  if (mode === 'null texture') calls.createTexture.mockReturnValueOnce(null);
  else calls.texStorage2D.mockImplementationOnce(() => calls.getError.mockReturnValueOnce(gl.OUT_OF_MEMORY));
  expect(group.ensure(900, 600, 4)).toBeUndefined();
  expect(gpuContext(gl).ledger.used()).toBe(0);
  expect(calls.deleteRenderbuffer).toHaveBeenCalledTimes(2);
  expect(calls.deleteTexture).toHaveBeenCalledTimes(mode === 'storage OOM' ? 1 : 0);
  expect(calls.createFramebuffer).not.toHaveBeenCalled();
});

it('keeps new multisample storage within the budget before choosing a single-sample target', () => {
  const { gl, calls } = captureContext();
  const { ledger } = gpuContext(gl);
  const group = createIsolatedGroup(gl, 'compositor:isolated');
  ledger.limit = 512 * 512 * 8;
  expect(group.ensure(512, 512, 4)).toBeUndefined();
  expect(calls.createRenderbuffer).not.toHaveBeenCalled();
  expect(group.ensure(512, 512)?.samples).toBe(1);
  expect(ledger.stats()).toMatchObject({ used: ledger.limit, over: 0 });
  group.drop();
});

it('reports idle errors for the shared context after the last submission', () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
  const { gl, calls } = captureContext();
  const report = vi.fn();
  const reader = new IdleErrorRead(gl, report);
  gpuContext(gl).noteUnattributed(gl.OUT_OF_MEMORY);
  calls.getError.mockReturnValueOnce(gl.INVALID_OPERATION);
  reader.schedule();
  vi.advanceTimersByTime(1400);
  reader.schedule();
  vi.advanceTimersByTime(100);
  expect(calls.getError).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1400);
  expect(report.mock.calls).toEqual([[[gl.OUT_OF_MEMORY, gl.INVALID_OPERATION]]]);
  reader.schedule();
  reader.cancel();
  vi.advanceTimersByTime(1500);
  expect(report).toHaveBeenCalledOnce();
});

it('drops unavailable frame queries across another owner’s disjoint and bounds outstanding queries', () => {
  const { gl, calls } = captureContext();
  const ext = { TIME_ELAPSED_EXT: 101, GPU_DISJOINT_EXT: 102 };
  calls.getExtension.mockReturnValue(ext);
  let disjoint = false;
  calls.getParameter.mockImplementation(() => {
    const value = disjoint;
    disjoint = false;
    return value;
  });
  const record = vi.fn();
  const timer = createGpuTimer(gl, record);
  timer.begin();
  timer.end();
  const old = calls.beginQuery.mock.calls[0][1] as WebGLQuery;
  disjoint = true;
  gpuContext(gl).timer.current();
  timer.begin();
  timer.end();
  expect(calls.deleteQuery.mock.calls).toEqual([[old]]);

  for (let i = 0; i < 10; i++) {
    timer.begin();
    timer.end();
  }
  expect(calls.createQuery).toHaveBeenCalledTimes(5);
  expect(record).not.toHaveBeenCalled();
  calls.getQueryParameter.mockImplementation((_query, key) => (key === gl.QUERY_RESULT_AVAILABLE ? true : 3e6));
  timer.begin();
  timer.end();
  expect(record.mock.calls).toEqual([
    [3, false],
    [3, false],
    [3, false],
    [3, false],
  ]);
  timer.dispose();
  expect(calls.deleteQuery).toHaveBeenCalledTimes(5);
});

it('releases pending vector shaders with their program, idempotently', () => {
  const { gl, calls } = captureContext();
  const program = Program.start(gl, 'fan', { submitted: 0 });
  expect(program.ready).toBe(false);
  program.dispose();
  program.dispose();
  expect(calls.deleteShader).toHaveBeenCalledTimes(2);
  expect(calls.deleteProgram.mock.calls).toEqual([[program.handle]]);
  expect(calls.getProgramParameter).not.toHaveBeenCalled();
});

it('counts live vector compile submissions without counting the pending-program poll', () => {
  const { gl, calls } = captureContext();
  calls.getExtension.mockReturnValue({ COMPLETION_STATUS_KHR: 101 });
  const raster = createLiveRasterizer(gl)!;
  expect(raster.warm()).toBe(false);
  const submitted = vectorSubmission(gl);
  expect(submitted).toBeGreaterThan(0);
  expect(raster.warm()).toBe(false);
  expect(vectorSubmission(gl)).toBe(submitted);
  raster.dispose();
  expect(calls.deleteShader).toHaveBeenCalledTimes(2 * submitted);
  expect(calls.deleteProgram).toHaveBeenCalledTimes(submitted);
});

it('prepares and draws a vector list when its mesh worker stops', () => {
  class MeshWorker {
    static current: MeshWorker;
    onerror?: () => void;
    terminate = vi.fn();
    postMessage = vi.fn();
    constructor() {
      MeshWorker.current = this;
    }
  }
  vi.stubGlobal('Worker', MeshWorker);
  const { gl } = captureContext();
  const raster = createLiveRasterizer(gl)!;
  const canvas = new RecordingCanvas(64, 64);
  canvas.getContext('2d')!.fillRect(5, 5, 54, 54);
  const list = canvas.finish(),
    wake = vi.fn();
  for (let i = 0; i < 16 && !raster.warm(); i++) {
    // Let each live program link before checking replay for late work.
  }
  const steps = raster.prepareSteps(list, wake);
  expect(steps.next().done).toBe(false);
  expect(steps.next()).toMatchObject({ done: false, value: 'worker' });
  const worker = MeshWorker.current,
    submitted = vectorSubmission(gl);
  worker.onerror!();
  expect(worker.terminate).toHaveBeenCalledOnce();
  expect(wake).toHaveBeenCalledOnce();
  expect(steps.next().done).toBe(true);
  expect(vectorSubmission(gl)).toBeGreaterThan(submitted);
  raster.replayLive([{ list, post: IDENTITY, scissor: [0, 0, 64, 64] }], null, 64, 64);
  expect(raster.lastStats().drawCalls).toBeGreaterThan(0);
  expect(raster.liveTally().late).toBe(0);
  raster.dispose();
});

it('keeps sprite textures resident while a replacement list uploads', () => {
  const { gl, calls } = captureContext();
  const raster = createLiveRasterizer(gl)!;
  const imageList = () => {
    const canvas = new RecordingCanvas(64, 64);
    canvas.getContext('2d')!.drawImage({ width: 7680, height: 4608 } as HTMLCanvasElement, 0, 0, 64, 64);
    return canvas.finish();
  };
  const shown = imageList(),
    replacement = imageList();
  for (let i = 0; i < 16 && !raster.warm(); i++) {
    // A replay of the held list should issue no late allocations.
  }
  raster.prepare(shown);
  raster.replayLive([], null, 64, 64);
  const steps = raster.prepareSteps(replacement);
  expect(steps.next().done).toBe(false);
  expect(calls.createTexture).toHaveBeenCalledTimes(2);
  raster.replayLive([{ list: shown, post: IDENTITY, scissor: [0, 0, 64, 64] }], null, 64, 64);
  expect(calls.createTexture).toHaveBeenCalledTimes(2);
  expect(raster.liveTally().late).toBe(0);
  steps.return(undefined);
  raster.dispose();
});

it('releases every unowned quad object if the VAO allocation fails', () => {
  const { gl, calls } = captureContext();
  calls.createVertexArray.mockReturnValueOnce(null);
  expect(createRasterQuad(gl)).toBeUndefined();
  expect(calls.deleteShader).toHaveBeenCalledTimes(2);
  expect(calls.deleteProgram).toHaveBeenCalledOnce();
  expect(calls.deleteVertexArray).not.toHaveBeenCalled();
});

it('declares highp sampling coordinates in both quad stages', () => {
  const { gl, calls } = captureContext();
  const quad = createRasterQuad(gl);
  expect(quad).toBeDefined();
  expect(calls.shaderSource).toHaveBeenNthCalledWith(1, expect.anything(), expect.stringContaining('out highp vec2 vUv'));
  expect(calls.shaderSource).toHaveBeenNthCalledWith(2, expect.anything(), expect.stringContaining('in highp vec2 vUv'));
  quad!.dispose();
});
