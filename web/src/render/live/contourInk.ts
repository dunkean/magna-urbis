import { Retained } from './retained';
/** Contour coverage over the land wash and below water and roads, also used when baking the map drape. */
import { CONTOUR_THIN_OPACITY, type Rgba } from '../gpu/contract';
import { CANVAS_MAP_STROKES, mapStrokeWidth } from '../strokes';
import { HeightTextureSlot } from '../world/heightTexture';
import { startVolumeProgram, uniformsOf, volumeProgramLinked } from '../world/volumes';
import { resetLiveState, type LiveFrame, type LiveLayerStats } from './contract';

export interface ContourInkSource {
  data: Float32Array;
  side: number;
  size: number;
  intervals: readonly [number, number, number];
  survey?: boolean;
  painted?: boolean;
  rgba: Rgba;
  thin: number;
  index: number;
}
type InkFrame = Pick<LiveFrame, 'view' | 'worldToPixel' | 'target' | 'width' | 'height' | 'dpr'> & { drapeTile?: boolean };
export interface OverlayInk {
  visible(): boolean;
  content(): ContourInkSource | undefined;
  revision(): number;
  ready(): boolean;
  work(budgetMs: number, frame: LiveFrame): boolean;
  submittedWork(): boolean;
  draw(frame: InkFrame): void;
  stats(): LiveLayerStats;
  contextLost(): void;
  dispose(): void;
}

const VERTEX = `#version 300 es
uniform vec4 uMap;
out vec2 vUv;
void main() {
  vUv = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  gl_Position = vec4(uMap.xy + vUv * uMap.zw, 0.0, 1.0);
}`;
/** The survey uses the same spline and nested elevations in plan and on the displaced terrain. */
export const contourHeightGlsl = (linear: boolean) => `
vec4 weights(float t) {
  float t2 = t*t, t3 = t2*t, s = 1.0-t;
  return vec4(s*s*s, 3.0*t3-6.0*t2+4.0, -3.0*t3+3.0*t2+3.0*t+1.0, t3)/6.0;
}
float contourHeight(sampler2D heights, vec2 uv) {
  vec2 size = vec2(textureSize(heights, 0));
  vec2 p = uv * size - 0.5;
  vec4 x = weights(fract(p.x)), y = weights(fract(p.y));
  ${
    linear
      ? `// Pair spline weights into four hardware bilinear samples of the same sixteen control points.
  vec2 sx = vec2(x.x+x.y,x.z+x.w), sy = vec2(y.x+y.y,y.z+y.w);
  vec2 lo = (floor(p)-0.5+vec2(x.y/sx.x,y.y/sy.x))/size;
  vec2 hi = (floor(p)+1.5+vec2(x.w/sx.y,y.w/sy.y))/size;
  return dot(sy,vec2(dot(sx,vec2(texture(heights,lo).r,texture(heights,vec2(hi.x,lo.y)).r)),
                     dot(sx,vec2(texture(heights,vec2(lo.x,hi.y)).r,texture(heights,hi).r))));`
      : `
  ivec2 first = ivec2(floor(p))-1, last = ivec2(size)-1;
  float h=0.0;
  for(int j=0;j<4;j++) for(int i=0;i<4;i++) h+=x[i]*y[j]*texelFetch(heights,clamp(first+ivec2(i,j),ivec2(0),last),0).r;
  return h;`
  }
}
`;

export const surveyContourGlsl = `
// Pixels to the nearest level of an interval. A plateau at an exact contour height has no crossing. Zero and submerged
// levels carry no ink.
float contourReach(float h, float grad, float stepM) {
  float level = max(1.0,floor(h/stepM+0.5))*stepM;
  return abs(h-level)/max(grad,0.000001);
}
float contourCoverage(float distancePx, float widthPx) {
  return clamp(0.5*(widthPx+1.0)-distancePx,0.0,min(widthPx,1.0));
}
float surveyLine(float h, float grad, float stepM, float widthPx) {
  return contourCoverage(contourReach(h,grad,stepM),widthPx) * (1.0-smoothstep(0.4,0.75,grad/stepM));
}
// Each coarser step is a subset of the previous elevations. The step only changes once the dropped lines have faded.
float surveyContour(float h, float grad, float interval, vec2 widths) {
  float fine = grad <= 2.0*interval ? 1.0 : grad <= 10.0*interval ? 5.0 : grad <= 50.0*interval ? 25.0 : 125.0;
  float stepM = fine*interval;
  float low = (fine == 1.0 ? ${CONTOUR_THIN_OPACITY} : 1.0)*surveyLine(h,grad,stepM,fine == 1.0 ? widths.x : widths.y);
  return max(low,surveyLine(h,grad,5.0*stepM,widths.y)) * smoothstep(0.000001,0.00001,grad);
}
`;

const fragment = (linear: boolean) => `#version 300 es
precision highp float;
precision highp sampler2D;
uniform sampler2D uHeight;
uniform float uContourInterval;
uniform bool uSurvey;
uniform vec2 uWidths;
uniform vec3 uPaint; // feather radius and opacity of the two finer, nested intervals
uniform vec4 uInk;
in vec2 vUv;
out vec4 color;
${contourHeightGlsl(linear)}
${surveyContourGlsl}
float ink(float distancePx, float grad, float stepM, float widthPx) {
  float coverage = contourCoverage(distancePx,widthPx);
  if (uPaint.x > 0.0) {
    float edge = 0.5 + uPaint.x;
    coverage = min(widthPx,1.0)*(1.0-smoothstep(0.5*widthPx-edge,0.5*widthPx+edge,distancePx));
  }
  // Suppress unresolved repetitions before they alias.
  float resolved = 1.0-smoothstep(0.28,0.55,grad/stepM);
  return coverage * resolved * smoothstep(0.000001,0.00001,grad);
}
void main() {
  float h = contourHeight(uHeight,vUv), grad = length(vec2(dFdx(h),dFdy(h)));
  if (uSurvey) {
    float a = uInk.a*surveyContour(h,grad,uContourInterval,uWidths);
    color = vec4(uInk.rgb*a,a);
    return;
  }
  float stepM = uContourInterval, indexM = 5.0*stepM;
  float distancePx = contourReach(h,grad,stepM);
  float firstM = stepM/5.0, secondM = stepM/25.0;
  // The deepest active interval also contains all the original elevations. Pixels too far from it cannot receive ink.
  float nearest = uPaint.z > 0.0 ? contourReach(h,grad,secondM) : uPaint.y > 0.0 ? contourReach(h,grad,firstM) : distancePx;
  if (nearest >= 0.5*(max(uWidths.x,uWidths.y)+1.0)+uPaint.x) discard;
  float a = max(${CONTOUR_THIN_OPACITY}*ink(distancePx,grad,stepM,uWidths.x), ink(contourReach(h,grad,indexM),grad,indexM,uWidths.y));
  if (uPaint.y > 0.0) a = max(a,uPaint.y*ink(contourReach(h,grad,firstM),grad,firstM,0.9*uWidths.x));
  if (uPaint.z > 0.0) a = max(a,uPaint.z*ink(nearest,grad,secondM,0.8*uWidths.x));
  a *= uInk.a;
  color = vec4(uInk.rgb*a,a);
}`;

const BAND_EDGES = [0, 0.125, 0.5, Infinity] as const;
/** The interval (0 far, 1 middle, 2 close) a view shows, held a little past its edge while zooming. */
export function contourBand(scale: number, held?: number): number {
  if (held !== undefined && scale >= BAND_EDGES[held] * 0.9 && scale < BAND_EDGES[held + 1] * 1.1) return held;
  return scale < BAND_EDGES[1] ? 0 : scale < BAND_EDGES[2] ? 1 : 2;
}
/** Widths (CSS px) of the thin and index contours at a scale. */
export const contourPx = (shown: Pick<ContourInkSource, 'thin' | 'index'>, scale: number): [number, number] => [scale * mapStrokeWidth(CANVAS_MAP_STROKES.contour, scale, shown.thin), scale * mapStrokeWidth(CANVAS_MAP_STROKES.contourIndex, scale, shown.index)];
const UNIFORMS = ['uMap', 'uHeight', 'uContourInterval', 'uSurvey', 'uWidths', 'uPaint', 'uInk'] as const;
const ease = (lo: number, hi: number, value: number): number => {
  const t = Math.max(0, Math.min(1, (value - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
};

export function createContourInk(gl: WebGL2RenderingContext, source: () => ContourInkSource | undefined): OverlayInk {
  let program: WebGLProgram | undefined, locations: ReturnType<typeof uniformsOf<(typeof UNIFORMS)[number]>> | undefined;
  const heights = new HeightTextureSlot(gl);
  const drawing = new Retained<ContourInkSource | undefined, ContourInkSource>();
  let revision = 0,
    submitted = false,
    band: number | undefined;
  let requested: ContourInkSource | undefined,
    requestedAt = 0;
  const stats: LiveLayerStats = { drawCalls: 0, triangles: 0, ms: 0, bytes: 0 };
  const drop = (lost: boolean) => {
    heights.dispose(lost);
    if (!lost && program) gl.deleteProgram(program);
    program = locations = requested = undefined;
    drawing.reset();
    stats.bytes = 0;
  };
  return {
    visible: () => !!drawing.shown,
    content: () => drawing.shown,
    revision: () => revision,
    ready: () => drawing.matches(source()),
    submittedWork: () => submitted,
    work() {
      submitted = false;
      const next = source();
      if (requested !== next) {
        requested = next;
        requestedAt = performance.now();
      }
      const ticket = drawing.request(next);
      if (drawing.current) {
        // A reversal can leave rows of a superseded height grid in flight.
        heights.prepare(heights.current?.data, heights.current?.side);
        return false;
      }
      if (next) {
        if (!program) {
          program = startVolumeProgram(gl, VERTEX, fragment(!!gl.getExtension('OES_texture_float_linear')));
          submitted = true;
        }
        if (!locations) {
          if (!volumeProgramLinked(gl, program, 'Contour ink')) return true;
          locations = uniformsOf(gl, program, UNIFORMS);
        }
        submitted ||= heights.current?.data !== next.data;
        if (!heights.prepare(next.data, next.side)) return true;
        stats.bytes = heights.current!.texture.allocation.bytes;
      } else if (heights.current) {
        // Cancel a different terrain which is still loading without discarding the reusable display grid.
        heights.prepare(heights.current.data, heights.current.side);
      } else heights.prepare();
      band = undefined;
      drawing.promote(ticket, next);
      if (next) performance.measure('displayprep:contour-height-ready', { start: requestedAt });
      revision++;
      return false;
    },
    draw(frame) {
      stats.drawCalls = stats.triangles = 0;
      const field = heights.current,
        shown = drawing.shown;
      if (!field || !shown || !locations || !program || (shown.survey && frame.drapeTile)) return;
      const scale = frame.view.scale,
        [sx, sy, tx, ty] = frame.worldToPixel;
      if (!frame.drapeTile) band = contourBand(scale, band);
      const started = performance.now();
      const [r, g, b, a] = shown.rgba;
      resetLiveState(gl, frame.target, frame.width, frame.height);
      gl.useProgram(program);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, field.texture.handle);
      gl.uniform1i(locations.uHeight, 0);
      gl.uniform4f(locations.uMap, (2 * tx) / frame.width - 1, 1 - (2 * ty) / frame.height, (2 * sx * shown.size) / frame.width, (-2 * sy * shown.size) / frame.height);
      gl.uniform1f(locations.uContourInterval, shown.intervals[frame.drapeTile ? contourBand(scale) : (band ?? contourBand(scale))]);
      gl.uniform1i(locations.uSurvey, shown.survey ? 1 : 0);
      gl.uniform2f(locations.uWidths, sx * mapStrokeWidth(CANVAS_MAP_STROKES.contour, scale, shown.thin), sx * mapStrokeWidth(CANVAS_MAP_STROKES.contourIndex, scale, shown.index));
      if (shown.painted) gl.uniform3f(locations.uPaint, 0.34 * frame.dpr, 0.62 * ease(0.8, 2.5, scale), 0.5 * ease(5, 14, scale));
      else gl.uniform3f(locations.uPaint, 0, 0, 0);
      gl.uniform4f(locations.uInk, r, g, b, a);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      stats.ms = performance.now() - started;
      stats.drawCalls = 1;
      stats.triangles = 2;
    },
    stats: () => stats,
    contextLost() {
      drop(true);
    },
    dispose() {
      drop(gl.isContextLost());
    },
  };
}
