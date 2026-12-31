/**
 * The houses shown with their roof off, on the map itself: the rooms of each one stand where the building does, in the
 * top view and in a tilted one. The page makes the meshes (v2/interiors/live.ts) and hides the closed buildings
 * (WorldBuildingsLayer.conceal); this layer uploads one buffer per house, once, and draws it. Nothing to show costs nothing.
 */
import type { LiveFrame, LiveLayerStats } from '../live/contract';
import type { TerrainHeights } from './heights';
import { ViewVolume, startVolumeProgram, uniformsOf, volumeDepth, volumeDepthEnd, volumeFailure, volumeProgramLinked, type VolumeLayer } from './volumes';

/** Floats of a vertex: position (height above the ground), normal, colour (linear), place on the floor (m) and pattern. */
export const OPEN_HOUSE_STRIDE = 12;
export interface OpenHouseMesh {
  /** The volume id of the building, and what tells two pictures of it apart. */
  id: string;
  /** Additional map records replaced by this single edited floor plan. */
  parts?: readonly string[];
  key: string;
  /** Triangles about `x`, `y` (map metres), the highest last: the top view draws them in this order. */
  data: Float32Array;
  count: number;
  x: number;
  y: number;
  radius: number;
  /** The corners of the house: it stands on the highest ground under them, or a slope would come through its floor. */
  corners: readonly { x: number; y: number }[];
}
export function houseGround(mesh: OpenHouseMesh, terrain: Pick<TerrainHeights, 'heightAt'>): number {
  return mesh.corners.reduce((high, corner) => Math.max(high, terrain.heightAt(corner.x, corner.y)), terrain.heightAt(mesh.x, mesh.y));
}

/** Boards, stones, trodden earth, tiles, tatami, metal plates, no joint and rugs (patterns 1 to 8: v2/interiors/floors.ts),
 * from the place on the floor in metres. What gets finer than a pixel fades into its mean, or the floors shimmer as the
 * view moves. The size of a pixel is taken from the floor itself, before any branch: the staggered rows jump from one to
 * the next. */
export const FLOOR_PATTERN_GLSL = `
float floorHash(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
float floorLine(float v,float w,float a){ float d=abs(fract(v-.5)-.5)*w; return (1.-smoothstep(.012,.012+a*1.4,d))*(1.-smoothstep(.06,.3,a)); }
float floorTone(vec2 cell,float size,float a){ return mix(floorHash(cell),.5,smoothstep(.25,.7,a/size)); }
vec3 floorPattern(vec3 c,vec3 f){
  vec2 a=fwidth(f.xy); float k=floor(f.z+.5);
  if(k==1.){ float row=floor(f.y/.24); float x=f.x/2.6+floorHash(vec2(row,3.)); c*=.86+.3*floorTone(vec2(row,floor(x)),.24,a.y); c*=1.-.45*max(floorLine(f.y/.24,.24,a.y),floorLine(x,2.6,a.x)); }
  else if(k==2.){ float row=floor(f.y/.55); float x=f.x/.75+floorHash(vec2(row,7.)); c*=.88+.24*floorTone(vec2(row,floor(x)),.55,max(a.x,a.y)); c*=1.-.4*max(floorLine(f.y/.55,.55,a.y),floorLine(x,.75,a.x)); }
  else if(k==3.){ c*=.86+.26*floorTone(floor(f.xy*9.),.111,max(a.x,a.y)); }
  else if(k==4.){ vec2 q=floor(f.xy/.3); float odd=mix(mod(q.x+q.y,2.),.5,smoothstep(.25,.7,max(a.x,a.y)/.3)); c*=.8+.34*odd; c*=1.-.3*max(floorLine(f.x/.3,.3,a.x),floorLine(f.y/.3,.3,a.y)); }
  else if(k==5.){ vec2 q=floor(f.xy/1.8), g=f.xy; vec2 e=a; if(mod(q.x+q.y,2.)>.5){ g=g.yx; e=e.yx; } c*=.9+.2*floorTone(q*2.+vec2(mod(floor(g.y/.9),2.),0.),.9,max(a.x,a.y)); c*=1.-.6*max(floorLine(g.y/.9,.9,e.y),floorLine(g.x/1.8,1.8,e.x)); }
  else if(k==6.){ vec2 q=floor(f.xy/1.2); c*=.9+.2*floorTone(q,1.2,max(a.x,a.y)); c*=1.-.45*max(floorLine(f.x/1.2,1.2,a.x),floorLine(f.y/1.2,1.2,a.y)); }
  else if(k==8.){ float band=floor(f.y/.35); c*=.78+.4*floorTone(vec2(band,5.),.35,a.y); c*=1.-.25*floorLine(f.y/.35,.35,a.y); }
  return c;
}`;
export const OPEN_HOUSE_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 p; layout(location=1) in vec3 n; layout(location=2) in vec3 c; layout(location=3) in vec3 f;
uniform mat4 uProjection; uniform vec3 uPlace; uniform float uRise; uniform bool uTop;
out vec3 vn, vc, vf;
void main(){
  vn=n; vc=c; vf=f;
  gl_Position=uProjection*vec4(uPlace.xy+p.xz,uPlace.z+p.y*uRise,1.);
  if(uTop)gl_Position.z=0.;
}`;
export const OPEN_HOUSE_FS = `#version 300 es
precision highp float;
in vec3 vn, vc, vf; uniform bool uNight; out vec4 color;
${FLOOR_PATTERN_GLSL}
void main(){
  vec3 c=floorPattern(vc,vf);
  if(vf.z>19.5){ color=vec4(pow(c*1.5,vec3(1./2.2)),1.); return; }
  float d=max(0.,dot(normalize(vn),vec3(-.42,.82,-.39)));
  // By night the rooms are lit from inside.
  c*=uNight?vec3(.95,.66,.36)*(.35+.55*d):mix(vec3(.34,.33,.34),vec3(.46,.47,.49),vn.y*.5+.5)+vec3(.78,.73,.64)*d;
  color=vec4(pow(c,vec3(1./2.2)),1.);
}`;
const UNIFORMS = ['uProjection', 'uPlace', 'uRise', 'uTop', 'uNight'] as const;

export interface OpenHousesLayer extends VolumeLayer {
  /** Switch from the street only when the room can be drawn in the very same frame. */
  enter(mesh: OpenHouseMesh): boolean;
  /** The houses to show, in place of the previous ones. */
  show(houses: readonly OpenHouseMesh[]): void;
}
interface Held {
  mesh: OpenHouseMesh;
  vao: WebGLVertexArrayObject;
  buffer: WebGLBuffer;
}

export function createOpenHousesLayer(gl: WebGL2RenderingContext, options: { terrain(): TerrainHeights | undefined; night(): boolean; opened(ids: ReadonlySet<string>): void; invalidate(): void }): OpenHousesLayer {
  const held = new Map<string, Held>(),
    volume = new ViewVolume(),
    stats: LiveLayerStats = { drawCalls: 0, triangles: 0, ms: 0, bytes: 0 };
  let wanted: readonly OpenHouseMesh[] = [],
    linking: WebGLProgram | undefined,
    program: { program: WebGLProgram; u: ReturnType<typeof uniformsOf<(typeof UNIFORMS)[number]>> } | undefined,
    failed: ReturnType<typeof volumeFailure> | undefined;
  function opened() {
    const ids = new Set(held.keys());
    for (const { mesh } of held.values()) if (mesh.parts) for (const part of mesh.parts) ids.add(part);
    options.opened(ids);
  }
  const drop = (id: string): void => {
    const old = held.get(id);
    if (!old) return;
    gl.deleteVertexArray(old.vao);
    gl.deleteBuffer(old.buffer);
    stats.bytes -= old.mesh.data.byteLength;
    held.delete(id);
  };
  function upload(mesh: OpenHouseMesh): void {
    drop(mesh.id);
    const vao = gl.createVertexArray()!,
      buffer = gl.createBuffer()!;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.data, gl.STATIC_DRAW);
    for (let i = 0; i < 4; i++) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, 3, gl.FLOAT, false, OPEN_HOUSE_STRIDE * 4, i * 12);
    }
    gl.bindVertexArray(null);
    stats.bytes += mesh.data.byteLength;
    held.set(mesh.id, { mesh, vao, buffer });
  }
  function prepared(): boolean {
    if (program) return true;
    linking ??= startVolumeProgram(gl, OPEN_HOUSE_VS, OPEN_HOUSE_FS);
    if (!volumeProgramLinked(gl, linking, 'Open houses')) return false;
    program = { program: linking, u: uniformsOf(gl, linking, UNIFORMS) };
    linking = undefined;
    options.invalidate();
    return true;
  }
  return {
    name: 'open',
    tilts: true,
    enter(mesh) {
      if (failed || gl.isContextLost()) return false;
      try {
        if (!prepared()) return false;
        upload(mesh);
        this.show([mesh]);
        return true;
      } catch (error) {
        failed = volumeFailure(gl, 'open', error, 'warm');
        return false;
      }
    },
    show(houses) {
      wanted = houses;
      const ids = new Set(houses.map(house => house.id));
      for (const id of [...held.keys()]) if (!ids.has(id)) drop(id);
      opened();
      options.invalidate();
    },
    // With no house open there is nothing to wait for: an export goes on without this layer.
    ready: () => !failed || !wanted.length,
    contributes: () => wanted.length > 0 && !!program,
    work(budgetMs) {
      if (!wanted.length || failed) return false;
      try {
        if (!prepared()) return true;
        const end = performance.now() + budgetMs,
          missing = wanted.filter(mesh => held.get(mesh.id)?.mesh.key !== mesh.key);
        if (!missing.length) return false;
        let left = missing.length;
        for (const mesh of missing) {
          upload(mesh);
          left--;
          if (performance.now() > end) break;
        }
        opened();
        options.invalidate();
        return left > 0;
      } catch (error) {
        failed = volumeFailure(gl, 'open', error, 'warm');
      }
      return false;
    },
    draw(frame: LiveFrame) {
      const terrain = options.terrain();
      if (!program || !terrain || failed || !held.size) return;
      const started = performance.now(),
        { camera } = frame,
        [tx, ty, tz] = camera.target,
        { u } = program;
      stats.drawCalls = stats.triangles = 0;
      volume.set(camera);
      gl.useProgram(program.program);
      if (camera.tilted) volumeDepth(gl);
      else gl.disable(gl.BLEND);
      gl.uniformMatrix4fv(u.uProjection, false, camera.targetViewProjection);
      gl.uniform1f(u.uRise, camera.rise);
      gl.uniform1i(u.uTop, camera.tilted ? 0 : 1);
      gl.uniform1i(u.uNight, options.night() ? 1 : 0);
      for (const { mesh, vao } of held.values()) {
        const x = mesh.x - tx,
          y = mesh.y - ty,
          ground = houseGround(mesh, terrain),
          z = ground * camera.rise - tz;
        if (camera.tilted && !volume.sees(x, y, z, mesh.radius + 6)) continue;
        gl.uniform3f(u.uPlace, x, y, z);
        gl.bindVertexArray(vao);
        gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
        stats.drawCalls++;
        stats.triangles += mesh.count / 3;
      }
      gl.bindVertexArray(null);
      if (camera.tilted) volumeDepthEnd(gl);
      else gl.enable(gl.BLEND);
      stats.ms = performance.now() - started;
    },
    failure: () => failed,
    contextLost() {
      held.clear();
      options.opened(new Set());
      stats.bytes = 0;
      program = linking = failed = undefined;
    },
    stats: () => stats,
    dispose() {
      for (const id of [...held.keys()]) drop(id);
      for (const each of [program?.program, linking]) if (each) gl.deleteProgram(each);
      program = linking = undefined;
      wanted = [];
    },
  };
}
