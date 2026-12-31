import { describe, expect, it, vi } from 'vitest';
import { gpuContext } from '../src/render/gpu/context';
import type { GroundFamily } from '../src/render/ground/assemble';
import { groundBaker, GroundBaker, type GroundTiming } from '../src/render/ground/baker';
import { GroundInputs } from '../src/render/ground/inputs';
import type { AnyGroundBakeContext, GroundInput, GroundModule, GroundTextureData } from '../src/render/ground/module';
import { GroundTimer } from '../src/render/ground/timing';

function mockGl({ parallel = false, timer = false, uniforms = {} }: { parallel?: boolean; timer?: boolean; uniforms?: Record<string, 'FLOAT' | 'SAMPLER_2D' | 'UNSIGNED_INT_SAMPLER_2D'> } = {}) {
  const canvas = new EventTarget();
  const constants = new Map<string, number>();
  const constant = (name: string): number => {
    let value = constants.get(name);
    if (value === undefined) constants.set(name, (value = constants.size + 1));
    return value;
  };
  let lost = false;
  let error = constant('NO_ERROR');
  let disjoint = false;
  let readyQueries = true;
  let open = false;
  let next = 0;
  const handle = (): { id: number } | null => ({ id: ++next });
  const names = Object.keys(uniforms);
  const mock = {
    canvas,
    isContextLost: () => lost,
    getError: vi.fn(() => {
      const code = error;
      error = constant('NO_ERROR');
      return code;
    }),
    getParameter: vi.fn((name: number) => {
      if (name !== constant('GPU_DISJOINT_EXT')) return 4096;
      const value = disjoint;
      disjoint = false;
      return value;
    }),
    getExtension: vi.fn((name: string) => {
      if (parallel && name === 'KHR_parallel_shader_compile') return { COMPLETION_STATUS_KHR: constant('COMPLETION_STATUS_KHR') };
      if (timer && name === 'EXT_disjoint_timer_query_webgl2') return { TIME_ELAPSED_EXT: constant('TIME_ELAPSED_EXT'), GPU_DISJOINT_EXT: constant('GPU_DISJOINT_EXT') };
      return null;
    }),
    getProgramParameter: vi.fn((_program: object, key: number) => {
      if (key === constant('ACTIVE_UNIFORMS')) return names.length;
      return key === constant('LINK_STATUS');
    }),
    getActiveUniform: vi.fn((_program: object, index: number) => ({ name: names[index], type: constant(uniforms[names[index]]) })),
    getUniformLocation: vi.fn((_program: object, name: string) => name),
    checkFramebufferStatus: vi.fn(() => constant('FRAMEBUFFER_COMPLETE')),
    getQueryParameter: vi.fn((_query: object, key: number) => (key === constant('QUERY_RESULT_AVAILABLE') ? readyQueries : 2_000_000)),
    beginQuery: vi.fn(() => {
      expect(open).toBe(false);
      open = true;
    }),
    endQuery: vi.fn(() => {
      expect(open).toBe(true);
      open = false;
    }),
    createTexture: vi.fn(handle),
    createShader: vi.fn(handle),
    createProgram: vi.fn(handle),
    createFramebuffer: vi.fn(handle),
    createQuery: vi.fn(handle),
    deleteTexture: vi.fn(),
    deleteShader: vi.fn(),
    deleteProgram: vi.fn(),
    deleteQuery: vi.fn(),
    texStorage2D: vi.fn(),
    texSubImage2D: vi.fn(),
    framebufferTexture2D: vi.fn(),
    uniform1fv: vi.fn(),
    drawArrays: vi.fn(),
  };
  const gl = new Proxy(mock, {
    get(target, key) {
      if (key in target) return Reflect.get(target, key);
      if (typeof key !== 'string') return undefined;
      if (key === key.toUpperCase()) return constant(key);
      const fn = vi.fn();
      Reflect.set(target, key, fn);
      return fn;
    },
  }) as unknown as WebGL2RenderingContext;
  return {
    gl,
    mock,
    error: (code: number) => (error = code),
    disjoint: () => (disjoint = true),
    readyQueries: (ready: boolean) => (readyQueries = ready),
    lose: () => {
      lost = true;
      open = false;
      canvas.dispatchEvent(new Event('webglcontextlost'));
    },
    restore: () => (lost = false),
  };
}

function context(value = 0, n = 4, width = 1024): AnyGroundBakeContext {
  const recipe = { kind: 'flat', schemaVersion: 1, albedo: [0, 0, 0], height: value } as const;
  const heightEncoding = { min: 0, span: 256 };
  return { recipe, source: { height: { x: 0, y: 0, width, n, data: new Float32Array(n * n) } }, heightEncoding, configuration: { recipe, heightEncoding, waterGeometryKey: '', riverRegime: false } };
}

const valueModule: GroundModule<Extract<AnyGroundBakeContext['recipe'], { kind: 'flat' }>> = { name: 'value', requires: [], inputs: [], glsl: 'uniform float uValue;', uniforms: context => ({ uValue: context.recipe.height }) };

function family(name: string, value: number, main = 'void main() { oPlane0 = vec4(uValue); }'): GroundFamily {
  return { name, matches: () => true, registry: new Map([['value', valueModule]]), context: input => ({ ...input, recipe: { ...input.recipe, height: value } as typeof input.recipe }), passes: [{ name: 'finish', kind: 'tile', modules: ['value'], main }] };
}

const externalPage = { page: {} as WebGLTexture, layer: 0, stride: 1 };
const root = { level: 0, x: 0, y: 0, pixels: 128, gutter: 12 };

function prepare(baker: GroundBaker, input: AnyGroundBakeContext, look: GroundFamily): void {
  for (let step = 0; step < 100; step++) {
    if (baker.link(look) === 'ready' && baker.warm(look) && baker.prepare(input, look, Infinity) === 'ready') return;
  }
  throw new Error(`The ${look.name} fixture never became ready`);
}

describe('ground baker ownership', () => {
  it('shares exact sources and warming across looks and binds each look on the shared handle', () => {
    const { gl, mock } = mockGl({ uniforms: { uValue: 'FLOAT' } });
    const baker = new GroundBaker(gl);
    const otherOwner = new GroundBaker(gl);
    expect(baker.tilesAllowed(true, 7)).toBe(2);
    expect(baker.tilesAllowed(false, 16)).toBe(4);
    const common = context();
    const first = family('first', 11);
    const second = family('second', 22);
    for (const [owner, look] of [
      [baker, first],
      [otherOwner, second],
      [baker, first],
      [baker, second],
    ] as const) {
      prepare(owner, common, look);
      owner.bake(common, look, externalPage, root);
      owner.end();
    }
    expect(mock.createProgram).toHaveBeenCalledTimes(1);
    expect(mock.drawArrays.mock.calls.filter(call => call[1] === 4)).toHaveLength(1);
    expect(mock.uniform1fv.mock.calls).toEqual([
      ['uValue', [11]],
      ['uValue', [22]],
      ['uValue', [11]],
      ['uValue', [22]],
    ]);
    expect(gpuContext(gl).ledger.stats().owners['bake:inputs']).toBeUndefined();
    prepare(otherOwner, common, family('third', 33, 'void main() { oPlane0 = vec4(uValue * 2.0); }'));
    expect(mock.createProgram).toHaveBeenCalledTimes(2);
    expect(gpuContext(gl).ledger.stats().owners['bake:warm'].count).toBe(3);
    otherOwner.dispose();
    expect(mock.deleteProgram).not.toHaveBeenCalled();
    baker.dispose();
    expect(mock.deleteProgram).toHaveBeenCalledTimes(2);
    expect(gpuContext(gl).ledger.used()).toBe(0);
  });

  it('deletes shaders and the program when live pending links are disposed', () => {
    const { gl, mock } = mockGl({ parallel: true });
    const baker = new GroundBaker(gl);
    expect(baker.link(family('pending', 0))).toBe('compiling');
    baker.dispose();
    baker.dispose();
    expect(mock.deleteShader).toHaveBeenCalledTimes(2);
    expect(mock.deleteProgram).toHaveBeenCalledTimes(1);
  });

  it('cleans up partial program construction and starts fresh after loss while linking', () => {
    const { gl, mock, lose, restore } = mockGl({ parallel: true });
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const baker = groundBaker(gl);
      mock.createShader.mockReturnValueOnce(null);
      expect(baker.link(family('partial', 0))).toBe('failed');
      expect(mock.deleteShader).toHaveBeenCalledTimes(1);
      expect(mock.deleteProgram).toHaveBeenCalledTimes(1);
      const look = family('pending', 0);
      expect(baker.link(look)).toBe('compiling');
      lose();
      restore();
      expect(baker.link(look)).toBe('failed');
      expect(groundBaker(gl)).not.toBe(baker);
      expect(groundBaker(gl).link(look)).toBe('compiling');
      expect(mock.createProgram).toHaveBeenCalledTimes(3);
      expect(mock.deleteProgram).toHaveBeenCalledTimes(1);
      groundBaker(gl).dispose();
    } finally {
      warning.mockRestore();
    }
  });

  it('keeps the previous complete world storage when a real-size candidate FBO is incomplete', () => {
    const { gl, mock } = mockGl();
    const baker = new GroundBaker(gl);
    const make = (name: string): GroundFamily => ({
      ...family(name, 0),
      passes: [
        { name: 'fields', kind: 'world', modules: [], main: 'void main() { oField = uvec4(0u); }', outputs: [{ name: 'field', format: 'rg32ui' }], metres: 2 },
        { name: 'finish', kind: 'tile', modules: [], main: 'void main() { oPlane0 = vec4(1.0); }', reads: ['field'] },
      ],
    });
    const original = make('original');
    const compatible = make('compatible');
    const input = context();
    prepare(baker, input, original);
    expect(gpuContext(gl).ledger.stats().owners['bake:world'].bytes).toBe(512 ** 2 * 8);
    mock.drawArrays.mockClear();
    prepare(baker, input, compatible);
    expect(mock.drawArrays).not.toHaveBeenCalled();

    mock.checkFramebufferStatus.mockReturnValueOnce(gl.FRAMEBUFFER_INCOMPLETE_ATTACHMENT);
    expect(() => baker.prepare(context(0, 4, 1536), compatible, Infinity)).toThrow(/incomplete/);
    const stats = gpuContext(gl).ledger.stats().owners['bake:world'];
    expect(stats.bytes).toBe(512 ** 2 * 8);
    expect(stats.peak).toBe((512 ** 2 + 768 ** 2) * 8);
    prepare(baker, input, original);
    expect(mock.drawArrays).not.toHaveBeenCalled();
    const refreshed = context();
    prepare(baker, refreshed, original);
    expect(mock.drawArrays).toHaveBeenCalledTimes(1);

    const waiting: GroundFamily = { ...family('waiting', 0), registry: new Map([['value', { ...valueModule, textures: () => new Promise<readonly GroundTextureData[]>(() => {}) }]]) };
    expect(baker.link(waiting)).toBe('compiling');
    expect(baker.link(waiting)).toBe('ready');
    expect(baker.warm(waiting)).toBe(true);
    mock.drawArrays.mockClear();
    gpuContext(gl).ledger.limit = 1;
    expect(baker.prepare(refreshed, waiting, Infinity)).toBe('compiling');
    expect(gpuContext(gl).ledger.stats().owners['bake:world'].bytes).toBe(0);
    prepare(baker, refreshed, original);
    expect(mock.drawArrays).toHaveBeenCalledTimes(1);
    baker.dispose();
  });

  it('allocates no skipped outputs and refuses optional scratch before drawing a refinement', () => {
    const { gl, mock } = mockGl({ uniforms: { uSkipped: 'UNSIGNED_INT_SAMPLER_2D' } });
    const baker = new GroundBaker(gl);
    const look: GroundFamily = {
      ...family('scratch', 0),
      passes: [
        {
          name: 'first',
          kind: 'tile',
          modules: [],
          main: 'void main() {}',
          outputs: [
            { name: 'a', format: 'rgba32ui' },
            { name: 'b', format: 'rgba32ui' },
          ],
        },
        { name: 'skipped', kind: 'tile', modules: [], main: 'void main() {}', outputs: [{ name: 'skipped', format: 'rgba32ui' }], reads: ['a'], skip: () => true },
        { name: 'finish', kind: 'tile', modules: [], main: 'void main() { oPlane0 = vec4(1.0); }', reads: ['b', 'skipped'] },
      ],
    };
    const input = context();
    prepare(baker, input, look);
    const ledger = gpuContext(gl).ledger;
    ledger.limit = 200_000;
    mock.drawArrays.mockClear();
    baker.bake(input, look, externalPage, root);
    expect(mock.drawArrays).toHaveBeenCalledTimes(2);
    expect(ledger.stats().owners['bake:scratch'].bytes).toBe(2 * 152 ** 2 * 16);
    const outputs = mock.framebufferTexture2D.mock.calls
      .filter(call => call[3])
      .slice(-2)
      .map(call => call[3]);
    expect(new Set(outputs).size).toBe(2);
    expect(() => baker.bake(input, look, externalPage, { ...root, pixels: 512, level: 1 })).toThrow(/budget/);
    expect(mock.drawArrays).toHaveBeenCalledTimes(2);
    expect(ledger.stats().owners['bake:scratch'].count).toBe(2);
    baker.dispose();
    expect(ledger.used()).toBe(0);
  });

  const retryFamily: GroundFamily = {
    ...family('retry', 0),
    passes: [
      { name: 'first', kind: 'tile', modules: [], main: 'void main() {}', outputs: [{ name: 'a', format: 'rgba32ui' }] },
      { name: 'detail', kind: 'tile', modules: [], main: 'void main() {}', outputs: [{ name: 'b', format: 'rgba32ui' }], reads: ['a'], skip: (_, metres) => metres > 6 },
      { name: 'finish', kind: 'tile', modules: [], main: 'void main() { oPlane0 = vec4(1.0); }', reads: ['a', 'b'] },
    ],
  };

  it('keeps recently used visible attachments under pressure until navigation pauses', () => {
    const { gl, mock } = mockGl();
    const baker = new GroundBaker(gl),
      input = context();
    const clock = vi.spyOn(performance, 'now').mockReturnValue(100);
    try {
      gpuContext(gl).ledger.limit = 200_000;
      prepare(baker, input, retryFamily);
      const tile = { ...root, pixels: 512, level: 1 };
      baker.bake(input, retryFamily, externalPage, tile, false, true);
      mock.checkFramebufferStatus.mockClear();
      clock.mockReturnValue(1200);
      prepare(baker, input, retryFamily);
      baker.bake(input, retryFamily, externalPage, tile, false, true);
      expect(mock.checkFramebufferStatus).not.toHaveBeenCalled();
      clock.mockReturnValue(3500);
      prepare(baker, input, retryFamily);
      expect(gpuContext(gl).ledger.stats().owners['bake:scratch'].bytes).toBe(0);
    } finally {
      clock.mockRestore();
      baker.dispose();
    }
  });

  it('rebuilds incomplete scratch once before drawing, retiring the other variant’s cached framebuffer', () => {
    const { gl, mock } = mockGl();
    const baker = new GroundBaker(gl),
      input = context();
    prepare(baker, input, retryFamily);
    baker.bake(input, retryFamily, externalPage, root);
    const retained = mock.createFramebuffer.mock.results.at(-2)!.value;
    mock.checkFramebufferStatus.mockClear().mockReturnValueOnce(gl.FRAMEBUFFER_INCOMPLETE_ATTACHMENT);
    mock.drawArrays.mockClear();
    baker.bake(input, retryFamily, externalPage, { ...root, level: 1 });
    expect(mock.checkFramebufferStatus).toHaveBeenCalledTimes(3); // rejected detail, fresh first and detail
    expect(mock.drawArrays).toHaveBeenCalledTimes(3);
    expect(gl.deleteFramebuffer).toHaveBeenCalledWith(retained);
    expect(gpuContext(gl).ledger.stats().owners['bake:scratch'].count).toBe(2);
    vi.mocked(gl.bindFramebuffer).mockClear();
    baker.bake(input, retryFamily, externalPage, root);
    expect(gl.bindFramebuffer).not.toHaveBeenCalledWith(gl.FRAMEBUFFER, retained);
    baker.dispose();
    expect(gpuContext(gl).ledger.used()).toBe(0);
  });

  it('stops after the second incomplete scratch without drawing or keeping partial attachments', () => {
    const { gl, mock } = mockGl();
    const baker = new GroundBaker(gl),
      input = context();
    prepare(baker, input, retryFamily);
    mock.drawArrays.mockClear();
    mock.checkFramebufferStatus.mockClear().mockReturnValue(gl.FRAMEBUFFER_INCOMPLETE_ATTACHMENT);
    expect(() => baker.bake(input, retryFamily, externalPage, root)).toThrow(/bake:scratch failed \(incomplete\)/);
    expect(mock.checkFramebufferStatus).toHaveBeenCalledTimes(2);
    expect(mock.drawArrays).not.toHaveBeenCalled();
    expect(gpuContext(gl).ledger.stats().owners['bake:scratch'].bytes).toBe(0);
    baker.dispose();
    expect(gl.deleteFramebuffer).toHaveBeenCalledTimes(mock.createFramebuffer.mock.calls.length);
    expect(gpuContext(gl).ledger.used()).toBe(0);
  });

  it('does not retry a scratch check that lost the context', () => {
    const { gl, mock, lose } = mockGl();
    const baker = new GroundBaker(gl),
      input = context();
    prepare(baker, input, retryFamily);
    mock.drawArrays.mockClear();
    mock.checkFramebufferStatus.mockClear().mockImplementationOnce(() => {
      lose();
      return gl.FRAMEBUFFER_INCOMPLETE_ATTACHMENT;
    });
    expect(() => baker.bake(input, retryFamily, externalPage, root)).toThrow(/bake:scratch failed \(lost\)/);
    expect(mock.checkFramebufferStatus).toHaveBeenCalledTimes(1);
    expect(mock.drawArrays).not.toHaveBeenCalled();
    expect(baker.lost).toBe(true);
  });

  it('keeps scratch outputs attached and shares sampler binds across tiles in a slice', () => {
    const { gl, mock } = mockGl({ uniforms: { uHeight: 'SAMPLER_2D', uStage: 'UNSIGNED_INT_SAMPLER_2D' } });
    const height: GroundModule = { name: 'height', requires: [], inputs: ['height'], glsl: 'uniform sampler2D uHeight;', uniforms: () => ({}) };
    const look: GroundFamily = {
      name: 'retained',
      matches: () => true,
      registry: new Map([['height', height]]),
      passes: [
        { name: 'intermediate', kind: 'tile', modules: ['height'], main: 'void main() { oStage = uvec4(texelFetch(uHeight, ivec2(0), 0)); }', outputs: [{ name: 'stage', format: 'rgba32ui' }] },
        { name: 'finish', kind: 'tile', modules: ['height'], reads: ['stage'], main: 'void main() { oPlane0 = vec4(texelFetch(uStage, ivec2(0), 0)) + texelFetch(uHeight, ivec2(0), 0); }' },
      ],
    };
    const baker = new GroundBaker(gl),
      input = context();
    try {
      prepare(baker, input, look);
      baker.begin();
      baker.bake(input, look, externalPage, root);
      mock.framebufferTexture2D.mockClear();
      vi.mocked(gl.bindTexture).mockClear();
      vi.mocked(gl.uniform1i).mockClear();
      baker.bake(input, look, { ...externalPage, layer: 1 }, { ...root, x: 1 });
      expect(mock.framebufferTexture2D).not.toHaveBeenCalled();
      expect(gl.bindTexture).not.toHaveBeenCalled();
      expect(gl.uniform1i).not.toHaveBeenCalled();
      baker.end();
      expect(vi.mocked(gl.bindTexture).mock.calls).toEqual([
        [gl.TEXTURE_2D, null],
        [gl.TEXTURE_2D, null],
      ]);
      expect(gl.activeTexture).toHaveBeenLastCalledWith(gl.TEXTURE0);
    } finally {
      baker.dispose();
    }
  });
});

describe('staged ground inputs', () => {
  const noModules: readonly GroundModule[] = [];
  const height = new Set<GroundInput>(['height']);

  it('limits each upload chunk and keeps previous usable textures on a flagged replacement failure', () => {
    const { gl, mock, error } = mockGl();
    const inputs = new GroundInputs(gl);
    const first = context(0, 1024);
    expect(inputs.update(first, noModules, height, 0)).toBe(false);
    expect(inputs.texture('uHeight')).toBeUndefined();
    expect(mock.texSubImage2D).not.toHaveBeenCalled();
    expect(inputs.update(first, noModules, height, 0)).toBe(false);
    expect(mock.texSubImage2D.mock.calls[0].slice(1, 6)).toEqual([0, 0, 0, 1024, 256]);
    expect(inputs.update(first, noModules, height, Infinity)).toBe(true);
    const old = inputs.texture('uHeight');
    const ledger = gpuContext(gl).ledger;
    const bytes = ledger.used();

    mock.texSubImage2D.mockImplementationOnce(() => error(gl.OUT_OF_MEMORY));
    expect(() => inputs.update(context(), noModules, height, Infinity)).toThrow(/WebGL/);
    expect(inputs.texture('uHeight')).toBe(old);
    expect(mock.deleteTexture).not.toHaveBeenCalledWith(old);
    expect(ledger.used()).toBe(bytes);

    expect(inputs.update(context(), noModules, height, Infinity)).toBe(true);
    expect(inputs.texture('uHeight')).not.toBe(old);
    expect(mock.deleteTexture).toHaveBeenCalledWith(old);
    inputs.dispose();
    expect(ledger.used()).toBe(0);
  });

  it('discards a late atlas on look switch and can stage an unrelated family afterward', async () => {
    const { gl, mock } = mockGl();
    const inputs = new GroundInputs(gl);
    const none = new Set<GroundInput>();
    const plain = context();
    let arrived!: (textures: readonly GroundTextureData[]) => void;
    const atlas = new Promise<readonly GroundTextureData[]>(resolve => (arrived = resolve));
    const painted = [{ ...valueModule, textures: () => atlas }];
    expect(inputs.update(plain, noModules, none, Infinity)).toBe(true);
    expect(inputs.update(context(), painted, none, Infinity)).toBe(false);
    expect(inputs.update(plain, noModules, none, Infinity)).toBe(true);
    arrived([{ name: 'uAtlas', data: new Uint8Array(4), width: 1, height: 1, format: 'rgba8', filter: 'nearest' }]);
    await atlas;
    expect(inputs.update(plain, noModules, none, Infinity)).toBe(true);
    expect(mock.createTexture).not.toHaveBeenCalled();
    expect(inputs.update(plain, noModules, height, Infinity)).toBe(true);
    expect(mock.createTexture).toHaveBeenCalledTimes(1);
    expect(inputs.texture('uAtlas')).toBeUndefined();
    inputs.dispose();
  });
});

describe('ground timer', () => {
  it('starts each diagnostic query after pass setup and ends it before detaching the outputs', () => {
    const { gl, mock } = mockGl({ timer: true, uniforms: { uValue: 'FLOAT' } });
    const samples: GroundTiming[] = [];
    const baker = new GroundBaker(gl, { timing: sample => samples.push(sample) });
    try {
      const input = context();
      const look = family('timed', 11);
      prepare(baker, input, look);
      baker.bake(input, look, externalPage, root);
      baker.end();
      expect(baker.pendingTimings()).toBe(0);

      const [begin] = mock.beginQuery.mock.invocationCallOrder;
      const draw = mock.drawArrays.mock.invocationCallOrder.at(-1)!;
      const [end] = mock.endQuery.mock.invocationCallOrder;
      expect(mock.uniform1fv.mock.invocationCallOrder.at(-1)).toBeLessThan(begin);
      expect(begin).toBeLessThan(draw);
      expect(draw).toBeLessThan(end);
      expect(end).toBeLessThan(mock.framebufferTexture2D.mock.invocationCallOrder.at(-1)!);
      expect(samples.map(sample => sample.kind)).toEqual(['pass', 'tile']);
    } finally {
      baker.dispose();
    }
  });

  it('bounds unready live queries and drops every spanning query after another owner sees a disjoint', () => {
    const { gl, mock, disjoint, readyQueries } = mockGl({ timer: true });
    const timer = new GroundTimer(gl);
    readyQueries(false);
    for (let i = 0; i < 1000; i++) {
      timer.startSlice();
      timer.endTile(timer.beginTile('physical', root), true);
    }
    expect(timer.poll()).toBe(16);
    expect(mock.createQuery).toHaveBeenCalledTimes(16);
    disjoint();
    gpuContext(gl).timer.current();
    expect(timer.poll()).toBe(0);
    expect(mock.deleteQuery).toHaveBeenCalledTimes(16);
    readyQueries(true);
    expect(timer.poll()).toBe(0);
    expect(timer.tileMs).toBeUndefined();
    timer.startSlice();
    timer.endTile(timer.beginTile('physical', root), true);
    expect(timer.poll()).toBe(0);
    expect(timer.tileMs).toBe(2);
    timer.dispose(false);
    expect(mock.deleteQuery).toHaveBeenCalledTimes(mock.createQuery.mock.calls.length);
  });

  it('only emits pass detail on request and does not add a nested tile query', () => {
    const { gl, mock } = mockGl({ timer: true });
    const samples: GroundTiming[] = [];
    const timer = new GroundTimer(gl, { timing: sample => samples.push(sample) });
    const marks = vi.spyOn(performance, 'mark');
    try {
      const address = { level: 2, x: 3, y: 4 };
      const tile = timer.beginTile('physical', address);
      expect(tile).toBeUndefined();
      timer.end(timer.beginPass('physical', 'one'), true);
      timer.end(timer.beginPass('physical', 'two'), true);
      timer.endTile(tile, true);
      expect(timer.poll()).toBe(0);
      expect(samples).toEqual([
        { kind: 'pass', family: 'physical', pass: 'one', address, ms: 2 },
        { kind: 'pass', family: 'physical', pass: 'two', address, ms: 2 },
        { kind: 'tile', family: 'physical', address, ms: 4 },
      ]);
      expect(mock.beginQuery).toHaveBeenCalledTimes(2);
      expect(marks).not.toHaveBeenCalled();
    } finally {
      marks.mockRestore();
      timer.dispose(false);
    }
  });
});
