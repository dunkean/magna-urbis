/** Under a building: its lot and a strip of street, and plain volumes where it stands between neighbours. The building casts the
 * map's shadow on them (houseSun.ts). Nothing here is part of the building. */
import { roofSceneSun } from '../render/roofPlaneLight';
import { GALLERY_LIGHTING } from './light';
import { neighbours } from './neighbours';
import type { Made } from './protocol';
import { startVolumeProgram, uniformsOf, volumeProgramLinked } from '../render/world/volumes';
import type { StandaloneShade, StandaloneView } from '../render/world/standaloneBuildings';

const VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 place;
layout(location=1) in vec3 normal;
layout(location=2) in vec3 paint;
uniform mat4 uProjection;
uniform vec3 uOrigin;
out vec3 world; out vec3 N; out vec3 colour; out vec3 plan;
void main(){world=place+uOrigin;N=normal;colour=paint;plan=place;gl_Position=uProjection*vec4(world,1.);}`;
const FS = `#version 300 es
precision highp float;
in vec3 world; in vec3 N; in vec3 colour; in vec3 plan;
uniform highp sampler2D uSunDepth;
uniform mat4 uSunClip;
uniform vec3 uSun;
uniform vec4 uDisc; // middle, radii
uniform vec2 uSize;
uniform bool uShade;
out vec4 color;
float hash(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f*=f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);}
float sunlit(){
  vec3 q=(uSunClip*vec4(world+N*.04,1.)).xyz*.5+.5;
  if(max(abs(q.x-.5),abs(q.y-.5))>=.495||q.z<=0.||q.z>=1.)return 1.;
  vec2 size=vec2(textureSize(uSunDepth,0)),p=q.xy*size-.5;
  float sum=0.;
  for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){
    vec2 at=p+1.2*vec2(x,y),f=fract(at);ivec2 uv=ivec2(floor(at));
    vec4 lit=step(vec4(q.z-.0004),vec4(texelFetch(uSunDepth,uv,0).r,texelFetch(uSunDepth,uv+ivec2(1,0),0).r,texelFetch(uSunDepth,uv+ivec2(0,1),0).r,texelFetch(uSunDepth,uv+ivec2(1,1),0).r));
    sum+=mix(mix(lit.x,lit.y,f.x),mix(lit.z,lit.w,f.x),f.y);
  }
  return sum/9.;
}
void main(){
  vec3 rgb=colour;
  bool soil=plan.z<0.;
  if(soil)rgb*=.93+.09*noise(plan.xy*1.3)+.07*noise(plan.xy*5.1);
  vec2 away=(plan.xy-uDisc.xy)/uDisc.zw;
  // Also before the edges of the picture, however near the eye is.
  vec2 rim=min(gl_FragCoord.xy,uSize-gl_FragCoord.xy)/(.11*uSize.y);
  float fade=soil?(1.-smoothstep(.5,1.,length(away)))*smoothstep(0.,1.,min(rim.x,rim.y)):1.;
  float face=max(dot(N,uSun),0.);
  // The neighbours stay pale: they only say that a wall stands there.
  rgb*=mix(soil?.62:.84,1.,(uShade?sunlit():1.)*smoothstep(0.,.25,face))*(.8+.28*face);
  color=vec4(rgb*fade,fade);
}`;

type Point = [number, number, number];
const LOT: Point = [0.71, 0.68, 0.53],
  STREET: Point = [0.79, 0.74, 0.64],
  PLAIN: Point = [0.8, 0.79, 0.76];
/** Width of the street in front of the lot (m). */
const STREET_WIDTH = 7;
const { direction: SUN } = roofSceneSun(GALLERY_LIGHTING);
/** Level of the ground, just under the floors. */
const LEVEL = -0.03;

/** Nine floats a vertex: place, normal, colour. */
export function groundMesh({ facts }: Pick<Made, 'facts'>, disc: readonly [number, number, number, number]): Float32Array {
  const out: number[] = [],
    quad = (a: Point, b: Point, c: Point, d: Point, n: Point, colour: Point): void => {
      for (const p of [a, b, c, a, c, d]) out.push(...p, ...n, ...colour);
    };
  const flat = (x0: number, y0: number, x1: number, y1: number, z: number, colour: Point): void => quad([x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z], [0, 0, 1], colour);
  const [mx, my, rx, ry] = disc,
    plan = facts.plan,
    front = Math.max(facts.lot[1] / 2, facts.front);
  flat(mx - rx, my - ry, mx + rx, Math.min(front, my + ry), LEVEL, LOT);
  if (front < my + ry) flat(mx - rx, front, mx + rx, Math.min(front + STREET_WIDTH, my + ry), LEVEL, STREET);
  if (front + STREET_WIDTH < my + ry) flat(mx - rx, front + STREET_WIDTH, mx + rx, my + ry, LEVEL, LOT);
  const WIDTH = 2.4;
  for (const { side, edge, back, face, top } of neighbours(facts)) {
    const near = edge + side * 0.05,
      far = near + side * WIDTH,
      x0 = Math.min(near, far),
      x1 = Math.max(near, far);
    flat(x0, back, x1, face, top, PLAIN);
    quad([x0, face, 0], [x1, face, 0], [x1, face, top], [x0, face, top], [0, 1, 0], PLAIN);
    quad([x0, back, 0], [x1, back, 0], [x1, back, top], [x0, back, top], [0, -1, 0], PLAIN);
    quad([x0, back, 0], [x0, face, 0], [x0, face, top], [x0, back, top], [-1, 0, 0], PLAIN);
    quad([x1, back, 0], [x1, face, 0], [x1, face, top], [x1, back, top], [1, 0, 0], PLAIN);
  }
  return new Float32Array(out);
}
/** The ground fades out into the page around the building. */
export const groundDisc = ({ bounds: b }: Pick<Made, 'bounds'>, box: Made['bounds']): [number, number, number, number] => {
  const reach = 4 + 0.3 * (box[5] - box[2]);
  return [(b[0] + b[3]) / 2, (b[1] + b[4]) / 2, box[3] + reach, box[4] + reach];
};

const NAMES = ['uProjection', 'uOrigin', 'uSunDepth', 'uSunClip', 'uSun', 'uDisc', 'uSize', 'uShade'] as const;
export class Ground {
  private program?: WebGLProgram;
  private u?: ReturnType<typeof uniformsOf<(typeof NAMES)[number]>>;
  private vao?: WebGLVertexArrayObject;
  private buffer?: WebGLBuffer;
  constructor(private readonly gl: WebGL2RenderingContext) {}

  work(): boolean {
    const gl = this.gl;
    if (this.u) return true;
    this.program ??= startVolumeProgram(gl, VS, FS);
    if (!volumeProgramLinked(gl, this.program, 'Gallery ground')) return false;
    this.u = uniformsOf(gl, this.program, NAMES);
    this.vao = gl.createVertexArray()!;
    this.buffer = gl.createBuffer()!;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    for (const location of [0, 1, 2]) {
      gl.enableVertexAttribArray(location);
      gl.vertexAttribPointer(location, 3, gl.FLOAT, false, 36, location * 12);
    }
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    return true;
  }
  /** Before the building: its footings go down into the slope of a town, and nothing shows them here. */
  hide(view: StandaloneView): void {
    const gl = this.gl,
      far = 400,
      [x, y] = view.target;
    gl.useProgram(this.program!);
    gl.uniformMatrix4fv(this.u!.uProjection, false, view.projection);
    gl.uniform3f(this.u!.uOrigin, -view.target[0], -view.target[1], -view.target[2]);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.colorMask(false, false, false, false);
    const corner = (i: number, j: number): number[] => [x + i * far, y + j * far, LEVEL - 0.05, 0, 0, 1, 0, 0, 0];
    this.triangles(new Float32Array([...corner(-1, -1), ...corner(1, -1), ...corner(1, 1), ...corner(-1, -1), ...corner(1, 1), ...corner(-1, 1)]));
    gl.colorMask(true, true, true, true);
  }
  private triangles(mesh: Float32Array): void {
    const gl = this.gl;
    gl.bindVertexArray(this.vao!);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer!);
    gl.bufferData(gl.ARRAY_BUFFER, mesh, gl.STREAM_DRAW);
    gl.drawArrays(gl.TRIANGLES, 0, mesh.length / 9);
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
  }
  /** After the building: where it stands hides the ground, and the ground's rim melts into what is behind. */
  draw(mesh: Float32Array, disc: readonly [number, number, number, number], view: StandaloneView, shade?: StandaloneShade): void {
    const gl = this.gl,
      u = this.u!;
    gl.useProgram(this.program!);
    gl.uniformMatrix4fv(u.uProjection, false, view.projection);
    gl.uniform3f(u.uOrigin, -view.target[0], -view.target[1], -view.target[2]);
    gl.uniform1i(u.uSunDepth, 4);
    gl.uniform1i(u.uShade, shade ? 1 : 0);
    if (shade) gl.uniformMatrix4fv(u.uSunClip, false, shade.clip);
    gl.uniform3f(u.uSun, ...(shade?.direction ?? SUN));
    gl.uniform4f(u.uDisc, ...disc);
    gl.uniform2f(u.uSize, view.width, view.height);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthFunc(gl.LEQUAL);
    this.triangles(mesh);
    gl.depthFunc(gl.LESS);
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
  }
  lost(): void {
    this.program = this.u = this.vao = this.buffer = undefined;
  }
}
