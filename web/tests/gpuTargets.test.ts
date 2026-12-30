import { describe, expect, it, vi } from 'vitest';
import { contextBudget, contextGeneration, gpuContext } from '../src/render/gpu/context';
import { checkedRun, createBuffer, createRenderbuffer, createTexture, framebufferComplete } from '../src/render/gpu/targets';
import { deleteFence, GpuStageError, insertFence, pollFence } from '../src/render/gpu/submission';

/** A WebGL2 stand-in: real constants, scripted error flags, a canvas whose `webglcontextlost` listeners can be fired. */
function mockGl(options: { errors?: number[]; nullTexture?: boolean; status?: number; maxTextureSize?: number; disjoint?: boolean[]; fence?: number | null } = {}) {
  const errors = [...(options.errors ?? [])];
  const listeners: (() => void)[] = [];
  let lost = false;
  const disjoint = [...(options.disjoint ?? [])];
  const gl = {
    NO_ERROR: 0,
    CONTEXT_LOST_WEBGL: 0x9242,
    OUT_OF_MEMORY: 0x505,
    INVALID_OPERATION: 0x502,
    TEXTURE0: 0x84c0,
    TEXTURE_2D: 0xde1,
    TEXTURE_2D_ARRAY: 0x8c1a,
    TEXTURE_MIN_FILTER: 1,
    TEXTURE_MAG_FILTER: 2,
    TEXTURE_WRAP_S: 3,
    TEXTURE_WRAP_T: 4,
    CLAMP_TO_EDGE: 5,
    NEAREST: 6,
    LINEAR: 7,
    LINEAR_MIPMAP_LINEAR: 8,
    RGBA8: 0x8058,
    DEPTH24_STENCIL8: 0x88f0,
    RENDERBUFFER: 0x8d41,
    FRAMEBUFFER: 0x8d40,
    FRAMEBUFFER_COMPLETE: 0x8cd5,
    PIXEL_PACK_BUFFER: 0x88eb,
    STREAM_READ: 0x88e1,
    MAX_TEXTURE_SIZE: 10,
    MAX_ARRAY_TEXTURE_LAYERS: 11,
    MAX_RENDERBUFFER_SIZE: 12,
    MAX_SAMPLES: 13,
    SYNC_GPU_COMMANDS_COMPLETE: 20,
    ALREADY_SIGNALED: 21,
    TIMEOUT_EXPIRED: 22,
    CONDITION_SATISFIED: 23,
    WAIT_FAILED: 24,
    canvas: { addEventListener: (type: string, listener: () => void) => type === 'webglcontextlost' && listeners.push(listener) },
    isContextLost: () => lost,
    getError: vi.fn(() => errors.shift() ?? 0),
    getParameter: vi.fn((name: number) => (name === 10 ? (options.maxTextureSize ?? 4096) : name === 11 ? 256 : name === 99 ? disjoint.shift() : 4096)),
    getExtension: vi.fn((name: string) => (name === 'EXT_disjoint_timer_query_webgl2' ? { TIME_ELAPSED_EXT: 98, GPU_DISJOINT_EXT: 99 } : null)),
    createTexture: vi.fn(() => (options.nullTexture ? null : {})),
    createRenderbuffer: vi.fn(() => ({})),
    createBuffer: vi.fn(() => ({})),
    deleteTexture: vi.fn(),
    deleteRenderbuffer: vi.fn(),
    deleteBuffer: vi.fn(),
    activeTexture: vi.fn(),
    bindTexture: vi.fn(),
    texStorage2D: vi.fn(),
    texStorage3D: vi.fn(),
    texParameteri: vi.fn(),
    texParameterf: vi.fn(),
    bindRenderbuffer: vi.fn(),
    renderbufferStorage: vi.fn(),
    renderbufferStorageMultisample: vi.fn(),
    bindBuffer: vi.fn(),
    bufferData: vi.fn(),
    bindFramebuffer: vi.fn(),
    checkFramebufferStatus: vi.fn(() => options.status ?? 0x8cd5),
    fenceSync: vi.fn(() => (options.fence === null ? null : {})),
    flush: vi.fn(),
    clientWaitSync: vi.fn(() => options.fence ?? 21),
    deleteSync: vi.fn(),
  };
  return { gl: gl as unknown as WebGL2RenderingContext, mock: gl, lose: () => ((lost = true), listeners.forEach(l => l())), restore: () => (lost = false) };
}

const page = { owner: 'ground:page', format: 'RGBA8' as const, width: 536, height: 536, layers: 48 };

describe('checked GPU storage', () => {
  it('only reads the anisotropy limit once per context generation when streaming pages', () => {
    const { gl, mock, lose, restore } = mockGl();
    gpuContext(gl);
    mock.getExtension.mockReturnValue({ TEXTURE_MAX_ANISOTROPY_EXT: 21, MAX_TEXTURE_MAX_ANISOTROPY_EXT: 22 } as never);
    const upload = () => createTexture(gl, { ...page, anisotropy: 4 });
    expect(upload().ok && upload().ok).toBe(true);
    expect(mock.getParameter.mock.calls.filter(([key]) => key === 22)).toHaveLength(1);
    expect(mock.texParameterf).toHaveBeenCalledTimes(2);
    lose();
    restore();
    expect(upload().ok).toBe(true);
    expect(mock.getParameter.mock.calls.filter(([key]) => key === 22)).toHaveLength(2);
  });

  it('only reads GL errors in a production context with explicit GL debugging', () => {
    vi.stubEnv('MODE', 'production');
    vi.stubGlobal('location', { search: '?test=1&debug=display' });
    try {
      const live = mockGl({ errors: [0x502] });
      expect(createTexture(live.gl, page).ok).toBe(true);
      expect(checkedRun(live.gl, () => {})).toBe(live.gl.NO_ERROR);
      expect(live.mock.getError).not.toHaveBeenCalled();
      expect(checkedRun(live.gl, live.lose)).toBe(live.gl.CONTEXT_LOST_WEBGL);
      const work = vi.fn();
      expect(checkedRun(live.gl, work)).toBe(live.gl.CONTEXT_LOST_WEBGL);
      expect(work).not.toHaveBeenCalled();
      expect(live.mock.getError).not.toHaveBeenCalled();

      vi.stubGlobal('location', { search: '?debug=display&debug=gl' });
      const debug = mockGl({ errors: [0, 0x505] });
      expect(checkedRun(debug.gl, () => {})).toBe(debug.gl.OUT_OF_MEMORY);
      expect(debug.mock.getError).toHaveBeenCalledTimes(2);
    } finally {
      vi.unstubAllEnvs();
      vi.unstubAllGlobals();
    }
  });

  it('charges a created texture and returns the charge on deletion', () => {
    const { gl, mock } = mockGl();
    const made = createTexture(gl, page);
    expect(made.ok).toBe(true);
    expect(mock.texStorage3D).toHaveBeenCalledWith(mock.TEXTURE_2D_ARRAY, 1, mock.RGBA8, 536, 536, 48);
    expect(gpuContext(gl).ledger.stats().owners['ground:page'].bytes).toBe(536 * 536 * 48 * 4);
    if (made.ok) made.allocation.release();
    expect(gpuContext(gl).ledger.used()).toBe(0);
  });

  it('fails without throwing on a null handle, an out-of-memory flag, a size past the limits or the budget', () => {
    const nullHandle = mockGl({ nullTexture: true });
    expect(createTexture(nullHandle.gl, page)).toEqual({ ok: false, reason: 'create' });
    expect(gpuContext(nullHandle.gl).ledger.used()).toBe(0);

    // The first read is the pre-drain (clean), the second finds the allocation's own error.
    const oom = mockGl({ errors: [0, 0x505] });
    expect(createTexture(oom.gl, page)).toEqual({ ok: false, reason: 'storage', code: 0x505 });
    expect(oom.mock.deleteTexture).toHaveBeenCalledTimes(1);
    expect(gpuContext(oom.gl).ledger.used()).toBe(0);

    const small = mockGl({ maxTextureSize: 512 });
    expect(createTexture(small.gl, page)).toEqual({ ok: false, reason: 'limits' });
    expect(small.mock.texStorage3D).not.toHaveBeenCalled();

    const tight = mockGl();
    gpuContext(tight.gl).ledger.limit = 1024;
    expect(createTexture(tight.gl, page)).toEqual({ ok: false, reason: 'budget' });
    expect(createTexture(tight.gl, { ...page, priority: 'required' }).ok).toBe(true);
  });

  it('returns the handle, the charge and the binding when the storage call throws', () => {
    const { gl, mock } = mockGl();
    mock.texStorage3D.mockImplementationOnce(() => {
      throw new TypeError('bad format');
    });
    expect(() => createTexture(gl, page)).toThrow('bad format');
    expect(mock.deleteTexture).toHaveBeenCalledTimes(1);
    expect(mock.bindTexture.mock.calls.at(-1)).toEqual([mock.TEXTURE_2D_ARRAY, null]);
    expect(gpuContext(gl).ledger.used()).toBe(0);
  });

  it('hands an error queued before the allocation to the context, not to the owner', () => {
    const { gl } = mockGl({ errors: [0x502, 0, 0] });
    expect(createTexture(gl, page).ok).toBe(true);
    expect(gpuContext(gl).takeUnattributed()).toEqual([0x502]);
    expect(gpuContext(gl).takeUnattributed()).toEqual([]);
  });

  it('only reads renderer metadata once per live context generation', () => {
    const { gl, mock, lose, restore } = mockGl();
    const context = gpuContext(gl);
    expect(context.renderer()).toBe('4096');
    expect(context.renderer()).toBe('4096');
    expect(mock.getParameter).toHaveBeenCalledTimes(1);
    lose();
    expect(context.renderer()).toBe('');
    expect(mock.getParameter).toHaveBeenCalledTimes(1);
    restore();
    expect(context.renderer()).toBe('4096');
    expect(mock.getParameter).toHaveBeenCalledTimes(2);
  });

  it('sizes multisampled renderbuffers and buffers, and reports an incomplete framebuffer', () => {
    const { gl, mock } = mockGl({ status: 0x8cd6 });
    const color = createRenderbuffer(gl, { owner: 'compositor:isolated', format: 'RGBA8', width: 100, height: 100, samples: 4 });
    expect(color.ok && color.allocation.bytes).toBe(100 * 100 * 16);
    expect(mock.renderbufferStorageMultisample).toHaveBeenCalledWith(mock.RENDERBUFFER, 4, mock.RGBA8, 100, 100);
    const pack = createBuffer(gl, { owner: 'ground:miniature', bytes: 92416, target: mock.PIXEL_PACK_BUFFER, usage: mock.STREAM_READ });
    expect(pack.ok && pack.allocation.bytes).toBe(92416);
    expect(framebufferComplete(gl, {} as WebGLFramebuffer)).toBe(false);
  });

  it('keeps separate limits, generations and timer epochs per context, and clears them on loss', () => {
    const a = mockGl({ disjoint: [false, true, false] }),
      b = mockGl();
    gpuContext(a.gl).ledger.limit = contextBudget('light');
    expect(gpuContext(b.gl).ledger.limit).toBe(contextBudget('full'));
    expect(createTexture(a.gl, page).ok).toBe(true);
    expect(createTexture(b.gl, page).ok).toBe(true);

    const timer = gpuContext(a.gl).timer,
      begun = timer.current();
    // A disjoint seen by any owner invalidates every sample that began before it, pending or arrived.
    expect(timer.valid(begun)).toBe(false);
    expect(timer.valid(timer.current())).toBe(true);
    expect(gpuContext(b.gl).timer.current()).toBe(0);

    a.lose();
    expect(contextGeneration(a.gl)).toBe(1);
    expect(contextGeneration(b.gl)).toBe(0);
    expect(gpuContext(a.gl).ledger.used()).toBe(0);
    expect(gpuContext(b.gl).ledger.used()).toBe(536 * 536 * 48 * 4);
    expect(createTexture(a.gl, page)).toEqual({ ok: false, reason: 'lost' });
  });
});

describe('GPU submission results', () => {
  it('polls fences without waiting and separates pending, signalled, failed and lost', () => {
    const pending = mockGl({ fence: 22 });
    expect(pollFence(pending.gl, insertFence(pending.gl))).toBe('pending');
    expect(pending.mock.clientWaitSync).toHaveBeenCalledWith(expect.anything(), 0, 0);
    const done = mockGl();
    const fence = insertFence(done.gl);
    expect(pollFence(done.gl, fence)).toBe('signaled');
    deleteFence(done.gl, fence);
    expect(done.mock.deleteSync).toHaveBeenCalledTimes(1);
    const failed = mockGl({ fence: 24 });
    expect(pollFence(failed.gl, insertFence(failed.gl))).toBe('failed');
    const none = mockGl({ fence: null });
    expect(pollFence(none.gl, insertFence(none.gl))).toBe('failed');
    const lost = mockGl({ fence: 22 });
    const before = insertFence(lost.gl);
    lost.lose();
    lost.restore();
    expect(pollFence(lost.gl, before)).toBe('lost');
    deleteFence(lost.gl, before);
    expect(lost.mock.deleteSync).not.toHaveBeenCalled();
  });

  it('names the stage, owner, generation and revision of a failure', () => {
    const error = new GpuStageError('link', 'ground', 'The Physical ground programs failed to link', 2, 7);
    expect(error).toBeInstanceOf(Error);
    expect(error).toMatchObject({ stage: 'link', owner: 'ground', generation: 2, revision: 7, name: 'GpuStageError' });
  });
});
