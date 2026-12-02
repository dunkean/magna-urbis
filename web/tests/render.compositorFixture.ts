import { vi } from 'vitest';

export function captureContext() {
  let lost = false;
  const constants = new Map<PropertyKey, number>();
  const canvas = Object.assign(new EventTarget(), { style: {}, width: 0, height: 0, getContext: () => gl, remove() {} });
  const calls = {
    canvas,
    isContextLost: () => lost,
    getExtension: vi.fn((_name: string): unknown => null),
    getParameter: vi.fn((key: number): unknown => (key === gl.RENDERER ? 'mock hardware' : key === gl.MAX_SAMPLES ? 4 : 8192)),
    getInternalformatParameter: vi.fn(() => new Int32Array([4])),
    getError: vi.fn((): number => gl.NO_ERROR),
    fenceSync: vi.fn((): WebGLSync | null => ({})),
    clientWaitSync: vi.fn((): number => gl.TIMEOUT_EXPIRED),
    deleteSync: vi.fn(),
    flush: vi.fn(),
    createFramebuffer: vi.fn((): WebGLFramebuffer | null => ({})),
    createRenderbuffer: vi.fn((): WebGLRenderbuffer | null => ({})),
    createBuffer: vi.fn((): WebGLBuffer | null => ({})),
    createTexture: vi.fn((): WebGLTexture | null => ({})),
    deleteFramebuffer: vi.fn(),
    deleteRenderbuffer: vi.fn(),
    deleteTexture: vi.fn(),
    texStorage2D: vi.fn(),
    texStorage3D: vi.fn(),
    checkFramebufferStatus: vi.fn((): number => gl.FRAMEBUFFER_COMPLETE),
    bindFramebuffer: vi.fn(),
    renderbufferStorageMultisample: vi.fn(),
    blitFramebuffer: vi.fn(),
    viewport: vi.fn(),
    scissor: vi.fn(),
    clear: vi.fn(),
    clearColor: vi.fn(),
    readPixels: vi.fn(),
    enable: vi.fn(),
    disable: vi.fn(),
    depthMask: vi.fn(),
    depthFunc: vi.fn(),
    createQuery: vi.fn((): WebGLQuery | null => ({})),
    beginQuery: vi.fn(),
    endQuery: vi.fn(),
    deleteQuery: vi.fn(),
    getQueryParameter: vi.fn((_query: WebGLQuery, key: number): unknown => (key === gl.QUERY_RESULT_AVAILABLE ? false : 0)),
    createShader: vi.fn((): WebGLShader | null => ({})),
    createProgram: vi.fn((): WebGLProgram | null => ({})),
    createVertexArray: vi.fn((): WebGLVertexArrayObject | null => ({})),
    deleteShader: vi.fn(),
    deleteProgram: vi.fn(),
    deleteVertexArray: vi.fn(),
    getProgramParameter: vi.fn((_program: WebGLProgram, key: number): unknown => key === gl.LINK_STATUS),
    getShaderParameter: vi.fn(() => true),
    getProgramInfoLog: () => 'mock link log',
    shaderSource: vi.fn(),
  };
  const gl = new Proxy(
    { ...calls },
    {
      get(target, key) {
        if (key in target) return target[key as keyof typeof calls];
        if (/^[A-Z_0-9]+$/.test(String(key))) {
          if (!constants.has(key)) constants.set(key, constants.size + 1);
          return constants.get(key);
        }
        return () => {};
      },
    },
  ) as unknown as WebGL2RenderingContext;
  return {
    calls,
    canvas,
    gl,
    complete() {
      calls.clientWaitSync.mockReturnValue(gl.ALREADY_SIGNALED);
    },
    lose() {
      lost = true;
      canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
    },
    restore() {
      lost = false;
      canvas.dispatchEvent(new Event('webglcontextrestored'));
    },
  };
}
