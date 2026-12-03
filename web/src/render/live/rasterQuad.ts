import { createTexture } from '../gpu/targets';
import { gpuContext } from '../gpu/context';

export interface RasterQuad {
  /** Premultiplied source-over quad; corners in clip space, (x0, y0) is the texel (0, 0). */
  draw(texture: WebGLTexture, x0: number, y0: number, x1: number, y1: number, opacity: number, u0?: number, v0?: number, u1?: number, v1?: number, smoothEdges?: boolean, multiplyGroup?: boolean): void;
  dispose(): void;
}

const QUAD_VS = `#version 300 es
uniform vec4 uRect;
uniform vec4 uUv;
out highp vec2 vUv;
void main() {
  vec2 c = vec2(float(gl_VertexID & 1), float((gl_VertexID >> 1) & 1));
  vUv = mix(uUv.xy, uUv.zw, c);
  gl_Position = vec4(mix(uRect.xy, uRect.zw, c), 0.0, 1.0);
}`;
const QUAD_FS = `#version 300 es
precision mediump float;
uniform sampler2D uTex;
uniform float uOpacity;
uniform bool uSmoothEdges;
uniform bool uMultiplyGroup;
uniform highp vec4 uUv;
in highp vec2 vUv;
out vec4 color;
float edgeSignal(vec4 rgba) {
  return dot(rgba, vec4(0.299, 0.587, 0.114, 0.5)) - (uMultiplyGroup ? 1.0 - rgba.a : 0.0);
}
void main() {
  vec4 mid = texture(uTex, vUv);
  if (uSmoothEdges) {
    highp vec2 pixel = 1.0 / vec2(textureSize(uTex, 0));
    highp vec2 low = uUv.xy + pixel * 0.5;
    highp vec2 high = uUv.zw - pixel * 0.5;
    vec4 west = texture(uTex, clamp(vUv - vec2(pixel.x, 0.0), low, high));
    vec4 east = texture(uTex, clamp(vUv + vec2(pixel.x, 0.0), low, high));
    float m = edgeSignal(mid);
    float threshold = max(0.06, m * 0.12);
    float x = max(abs(m - edgeSignal(west)), abs(m - edgeSignal(east)));
    // Both axes change along a stair step. Filter across that edge, leaving aligned edges and flat paint alone.
    if (x > threshold) {
      vec4 south = texture(uTex, clamp(vUv - vec2(0.0, pixel.y), low, high));
      vec4 north = texture(uTex, clamp(vUv + vec2(0.0, pixel.y), low, high));
      float y = max(abs(m - edgeSignal(south)), abs(m - edgeSignal(north)));
      if (y > threshold) mid = mix(mid, x > y ? (west + east) * 0.5 : (south + north) * 0.5, 0.35);
    }
  }
  // The wash stores T = premultiplied RGB + (1 - alpha). Multiply alone is T *= 1 - srcAlpha + srcRGB.
  if (uMultiplyGroup) mid.rgb = clamp(mid.rgb - (1.0 - mid.a), vec3(0.0), vec3(mid.a));
  color = mid * uOpacity;
}`;

export function createRasterQuad(gl: WebGL2RenderingContext): RasterQuad | undefined {
  let vs: WebGLShader | null = null,
    fs: WebGLShader | null = null,
    program: WebGLProgram | null = null,
    vao: WebGLVertexArrayObject | null = null;
  let quad: RasterQuad | undefined;
  try {
    vs = gl.createShader(gl.VERTEX_SHADER);
    fs = gl.createShader(gl.FRAGMENT_SHADER);
    program = gl.createProgram();
    vao = gl.createVertexArray();
    if (!vs || !fs || !program || !vao) return;
    gl.shaderSource(vs, QUAD_VS);
    gl.compileShader(vs);
    gl.shaderSource(fs, QUAD_FS);
    gl.compileShader(fs);
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      console.warn('Live compositor: quad program', gl.getProgramInfoLog(program));
      return;
    }
    gl.detachShader(program, vs);
    gl.detachShader(program, fs);
    const handle = program,
      array = vao;
    const rect = gl.getUniformLocation(program, 'uRect'),
      uv = gl.getUniformLocation(program, 'uUv'),
      alpha = gl.getUniformLocation(program, 'uOpacity'),
      edges = gl.getUniformLocation(program, 'uSmoothEdges'),
      multiply = gl.getUniformLocation(program, 'uMultiplyGroup');
    let smooth = false,
      whiteBase = false;
    gl.useProgram(program);
    gl.uniform1i(gl.getUniformLocation(program, 'uTex'), 0);
    quad = {
      draw(texture, x0, y0, x1, y1, opacity, u0 = 0, v0 = 0, u1 = 1, v1 = 1, smoothEdges = false, multiplyGroup = false) {
        gl.useProgram(handle);
        gl.bindVertexArray(array);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.uniform4f(rect, x0, y0, x1, y1);
        gl.uniform4f(uv, u0, v0, u1, v1);
        gl.uniform1f(alpha, opacity);
        if (whiteBase !== multiplyGroup) {
          whiteBase = multiplyGroup;
          gl.uniform1i(multiply, Number(whiteBase));
        }
        if (smooth !== smoothEdges) {
          smooth = smoothEdges;
          gl.uniform1i(edges, Number(smooth));
        }
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      },
      dispose() {
        gl.deleteProgram(handle);
        gl.deleteVertexArray(array);
      },
    };
    return quad;
  } finally {
    if (!gl.isContextLost()) {
      gl.useProgram(null);
      if (vs) gl.deleteShader(vs);
      if (fs) gl.deleteShader(fs);
      if (!quad) {
        if (program) gl.deleteProgram(program);
        if (vao) gl.deleteVertexArray(vao);
      }
    }
  }
}

/** Export furniture is uploaded premultiplied and lives just long enough for its tile's composite. */
export function uploadFurniture(gl: WebGL2RenderingContext, source: HTMLCanvasElement): { texture: WebGLTexture; dispose(): void } | undefined {
  const { width, height } = source;
  if (!width || !height) return;
  const image = createTexture(gl, { owner: 'compositor:furniture', priority: 'required', format: 'RGBA8', width, height });
  if (!image.ok) return;
  const texture = image.handle;
  const dispose = () => {
    if (!gl.isContextLost()) gl.deleteTexture(texture);
    image.allocation.release();
  };
  let uploaded = false;
  try {
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 1);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, source);
    if (gl.isContextLost() || gpuContext(gl).readDebugError() !== gl.NO_ERROR) return;
    uploaded = true;
    return { texture, dispose };
  } finally {
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0);
    gl.bindTexture(gl.TEXTURE_2D, null);
    if (!uploaded) dispose();
  }
}
