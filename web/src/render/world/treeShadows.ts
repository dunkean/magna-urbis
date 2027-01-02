import type { LiveFrame } from '../live/contract';
import { contourHeightGlsl } from '../live/contourInk';
import { TREE_STRIDE, TREE_DECIDUOUS, TREE_LARCH } from '../terrain3dTrees';
import { residentHeightTexture } from './heightTexture';
import type { CameraPose } from './camera';
import type { TerrainHeights } from './heights';
import { TREES_BLOCK } from './treesBlocks';
import { TREE_FADE_VS } from './treesFade';
import { startVolumeProgram, uniformsOf, volumeDepth, volumeDepthEnd, volumeProgramLinked } from './volumes';

// Borrow the tree VAO and the terrain's resident height field. Each six-triangle
// strip follows the slope along the sun ray. No CPU readback or shadow map.
const vertex = (linear: boolean) => `#version 300 es
precision highp float; precision highp sampler2D;
layout(location=0) in vec4 treeBase;
layout(location=1) in vec4 treeShape;
layout(location=2) in vec4 treeColor;
uniform mat4 uProjection;
uniform vec4 uBlock,uSurface;
uniform vec3 eye,uSun;
uniform vec3 uWeather;
uniform float uSunLeaf;
uniform bool uSheets;
uniform sampler2D uHeight;
out vec2 uv;
out vec3 shade;
flat out float detail;
${TREE_FADE_VS}
${contourHeightGlsl(linear)}
void main(){
  vec3 root=vec3(uBlock.xy+treeBase.xy,treeBase.z*uSurface.w-uSurface.z);
  float d=distance(eye,root);
  float size=treeGrowth(root,treeShape.x,treeShape.w);
  if(size<.08||d>=660.||treeShape.w<0.){gl_Position=vec4(2.,2.,2.,1.);return;}
  // A picture thins out as it leaves the view, a fir grows smaller.
  bool sheet=uSheets&&int(treeShape.z+.5)!=1;
  float scale=sheet?1.:size;
  float h=treeShape.x*scale,r=treeBase.w*scale*canopyWidth(root);
  vec2 dir=-uSun.xy/max(.001,length(uSun.xy));
  if(dot(dir,dir)<.5)dir=vec2(1,0);
  float reach=h*min(1.95,length(uSun.xy)/max(.18,uSun.z));
  float side=float(gl_VertexID%2)*2.-1., t=float(gl_VertexID/2)/3.;
  float y=mix(-r,reach+r,t);
  vec2 q=root.xy+dir*y+vec2(-dir.y,dir.x)*r*side*1.17;
  float z=contourHeight(uHeight,(q+uSurface.xy)*uWeather.x);
  float strength=uWeather.y*(1.-smoothstep(335.,660.,d));
  if(sheet)strength*=size*size;
  if((int(treeColor.w)&${TREE_DECIDUOUS | TREE_LARCH})!=0)strength*=.28+.72*uSunLeaf;
  // Do not project the crown through cliffs or over an unrelated terrace.
  float delta=z-treeBase.z;
  strength*=1.-smoothstep(.42,.85,abs(delta)/max(1.,abs(y)+r));
  uv=vec2(side,y/max(.01,r));
  shade=vec3(reach/max(.01,r),treeShape.w,strength);
  detail=uWeather.z*(1.-smoothstep(42.,135.,d));
  gl_Position=uProjection*vec4(q,z*uSurface.w-uSurface.z+.10,1.);
}`;
const fragment = `#version 300 es
precision highp float;
in vec2 uv;
in vec3 shade;
flat in float detail;
out vec4 color;
void main(){
  float along=(uv.y-.64*shade.x)/(.98+.37*shade.x);
  float rim=length(vec2(uv.x,along));
  float lobes=.063*sin(12.*uv.x+shade.y)*cos(8.*along-shade.y);
  float crown=1.-smoothstep(.51+lobes,1.+lobes,rim);
  if(detail>0.){
    // Break the penumbra into overlapping sprays in shadow space, anchored
    // at the root. Preserve the soft contact and filter the smallest gaps.
    vec2 p=vec2(uv.x,along);
    vec2 q=mat2(.8,.6,-.6,.8)*p;
    float forks=sin(9.*q.x+shade.y)*cos(8.*q.y+sin(7.*p.x));
    float fine=1.-smoothstep(.012,.065,max(fwidth(p.x),fwidth(p.y)));
    float gaps=sin(27.*p.x+3.*forks+shade.y)*cos(33.*q.y+5.*p.x);
    float outline=rim+.11*forks+.052*fine*gaps;
    float volume=1.-smoothstep(.52,.98,outline);
    float light=smoothstep(.22,.9,.55*forks+.6*fine*gaps);
    crown=mix(crown,volume*(1.16-.74*light),detail);
  }
  float foot=1.-smoothstep(.1,.77,length(uv));
  float stem=(1.-smoothstep(.02,.105,abs(uv.x)))*step(0.,uv.y)*(1.-smoothstep(.19,.62,uv.y/max(.01,shade.x)));
  float a=shade.z*max(.31*crown,max(.18*foot,.23*stem));
  color=vec4(.04*a,.05*a,.065*a,a);
}`;

interface ShadowSlot {
  first: number;
  count: number;
  buffer?: WebGLBuffer;
  vao?: WebGLVertexArrayObject;
  barePrefix?: Uint32Array;
  sizeBoost: number;
}
const names = ['uProjection', 'uHeight', 'uBlock', 'uSurface', 'uWeather', 'uSun', 'uSunLeaf', 'uSheets', 'eye', 'uTreeFade', 'uCanopy'] as const;

/** From straight above the flat map shows no cast shadow: they grow with the tilt. A free eye stands among the trees, its target the ground under it. */
export const shadowTilt = ({ free, eye, target }: Pick<CameraPose, 'free' | 'eye' | 'target'>): number => (free ? 1 : Math.max(0.15, Math.min(1, (1.12 * Math.hypot(eye[0] - target[0], eye[1] - target[1])) / Math.max(1, Math.abs(eye[2] - target[2])) - 0.1)));

export class TreeShadows {
  private program?: WebGLProgram;
  private u?: Record<(typeof names)[number], WebGLUniformLocation | null>;
  constructor(private readonly gl: WebGL2RenderingContext) {}
  draw<T extends ShadowSlot>(
    frame: LiveFrame,
    relief: TerrainHeights,
    slots: T[],
    keys: Float64Array,
    counts: Int32Array,
    n: number,
    near: number,
    far: number,
    pixels: number,
    opacity: number,
    appearance: (slot: T, f: LiveFrame) => number,
    leaf: number,
    stats: { triangles: number; drawCalls: number },
    reach: number,
    canopy: number,
    individual: number,
    shadowTriangles: number,
    extra: boolean,
    sheets: boolean,
  ): void {
    const gl = this.gl,
      camera = frame.camera,
      sun = frame.sceneSun ?? frame.materialLight;
    if (shadowTriangles < 6 || !sun || sun.direction[2] <= 0 || sun.strength <= 0 || camera.rise < 0.55 || opacity <= 0 || !individual) return;
    const texture = residentHeightTexture(gl, relief.data);
    if (!texture) return;
    this.program ??= startVolumeProgram(gl, vertex(!!gl.getExtension('OES_texture_float_linear')), fragment);
    if (!this.u) {
      if (!volumeProgramLinked(gl, this.program, 'Tree shadow')) return;
      this.u = uniformsOf(gl, this.program, names);
    }
    const u = this.u,
      tilted = shadowTilt(camera),
      [x, y, z] = camera.target,
      [ex, ey, ez] = camera.eye;
    try {
      gl.useProgram(this.program);
      volumeDepth(gl);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.uniform1i(u.uHeight, 0);
      gl.uniformMatrix4fv(u.uProjection, false, camera.targetViewProjection);
      gl.uniform4f(u.uSurface, x, y, z, camera.rise * relief.exaggeration);
      gl.uniform3f(u.uWeather, 1 / relief.width, Math.min(1, sun.strength) * individual * Math.min(1, (camera.rise - 0.55) * 4) * tilted, Number(extra));
      gl.uniform3f(u.uSun, ...sun.direction);
      gl.uniform1f(u.uSunLeaf, leaf);
      gl.uniform1i(u.uSheets, Number(sheets));
      gl.uniform3f(u.eye, ex - x, ey - y, ez - z);
      gl.uniform4f(u.uTreeFade, near, far, pixels, opacity);
      gl.uniform3f(u.uCanopy, reach, canopy, individual);
      // Split the allowance between nearby blocks. Keep a stable prefix
      // within each stand, so the first blocks cannot starve the rest.
      const close = (bx: number, by: number) => bx <= ex + 660 && by <= ey + 660 && bx + TREES_BLOCK >= ex - 660 && by + TREES_BLOCK >= ey - 660;
      let total = 0;
      for (let i = 0; i < n; i++) if (close((keys[i] % 65536) * TREES_BLOCK, Math.floor(keys[i] / 65536) * TREES_BLOCK)) total += counts[i];
      const share = Math.min(1, Math.floor(shadowTriangles / 6) / Math.max(1, total));
      for (let i = 0; i < n; i++) {
        const s = slots[i],
          count = Math.floor(counts[i] * share);
        if (!count || !s.vao || !s.buffer) continue;
        const bx = (keys[i] % 65536) * TREES_BLOCK,
          by = Math.floor(keys[i] / 65536) * TREES_BLOCK;
        if (!close(bx, by)) continue;
        gl.uniform4f(u.uBlock, bx - x, by - y, s.sizeBoost, appearance(s, frame));
        gl.bindVertexArray(s.vao);
        const emit = (first: number, amount: number) => {
          if (!amount) return;
          if (s.first !== first) {
            gl.bindBuffer(gl.ARRAY_BUFFER, s.buffer!);
            for (let a = 0; a < 3; a++) gl.vertexAttribPointer(a, 4, gl.FLOAT, false, TREE_STRIDE * 4, first * TREE_STRIDE * 4 + a * 16);
            s.first = first;
          }
          gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 8, amount);
          stats.drawCalls++;
          stats.triangles += amount * 6;
        };
        const bare = s.barePrefix?.[count] ?? 0;
        emit(0, count - bare);
        if (bare) emit(s.count - s.barePrefix![s.count], bare);
      }
    } finally {
      gl.bindVertexArray(null);
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
      gl.bindTexture(gl.TEXTURE_2D, null);
      volumeDepthEnd(gl);
    }
  }
  dispose(lost = false): void {
    if (!lost && this.program) this.gl.deleteProgram(this.program);
    this.program = this.u = undefined;
  }
}
