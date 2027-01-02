/**
 * The plants of the water's edge (bankPlants.ts) in a tilted frame: a volume layer (volumes.ts) after the trees, with their
 * inputs, switch and look. A block of the map is one instance buffer, built in work slices around the target and the eye
 * and kept; both silhouettes (a clump of blades, three crossed blades) draw prefixes of it, fewer plants as they get
 * smaller on screen, each sinking into the ground before it goes. A frame sets uniforms and issues draws only.
 */
import type { LiveFrame, LiveLayerStats } from '../live/contract';
import type { Allocation } from '../gpu/allocation';
import { gpuContext } from '../gpu/context';
import { treeLimits, type TreeInputs } from '../terrain3dTrees';
import type { Building3dScene } from '../urbanBuildingGeometry';
import { BANK_BLOCK, BANK_SIZE_M, BANK_STRIDE, bankBlockSteps, bankDrawShare, bankFullShare, type BankBlock } from './bankPlants';
import type { GroundShape } from './groundShape';
import type { TerrainHeights } from './heights';
import { BlockHeights } from './blockHeights';
import { treeBuildings } from './treesBuildings';
import { COVER_BANDS, COVER_MAX, COVER_RANGE, COVER_SIDE, STONE_RANGE, coverEnd, coverOrder, coverReach, groundCoverSteps, screeMesh, type CoverBlock } from './groundCover';
import { getViewDepth } from './viewDepth';
import { smoothstep } from '../util';
import { meadowTuftMesh, MEADOW_TUFT_GLSL } from './meadowTuft';
import { TUFT } from './sward';
import { SUBMERGED_STONE } from './riverGravel';
import { REED_TUFT_GLSL } from './reedTuft';
import { STONE_FINISH } from './rockSurface';
import type { WorldTreesOptions } from './treesLayer';
import type { CityScene } from '../city/model/contract';
import { TownGrass } from './townGrass';
import { SATELLITE_TREES } from './treesShader';
import { PAPER_WASH_GLSL } from '../live/materialLight';
import { ViewVolume, hazeDistance, startVolumeProgram, uniformsOf, volumeDepth, volumeDepthEnd, volumeFailure, volumeProgramLinked, volumesDrawn, type VolumeLayer } from './volumes';

/** What the trees read of the map and its look: the plants follow the same. */
export type WorldBankPlantsOptions = Pick<WorldTreesOptions, 'inputs' | 'terrain' | 'buildings' | 'distance' | 'shown' | 'detail' | 'night' | 'palette' | 'invalidate'> & { towns?(): readonly CityScene[] | undefined; readableGardens?(): boolean };

/** Farthest plant (m), under the tree distance. */
const RANGE = 420;
/** Blocks kept (empty ones included); past it those drawn least recently go. */
const KEPT_BLOCKS = 4096;
const TRIANGLE_BUDGET = 160000;
// Nearby patches use negative keys, separate from the coarser riverbank grid.
// Retain a margin outside the range, including behind the eye, for quick turns.
const COVER_SLOTS = (2 * Math.ceil((COVER_MAX + COVER_SIDE) / COVER_SIDE) + 1) ** 2;
const MAX_BLOCKS = 1024 + COVER_SLOTS;
// Stop drawing whole patches of contact quads once the blades themselves
// thin out. At this distance a pebble's contact is only a few pixels wide.
const CONTACT_RANGE = 22;

/** Blades as (seed, side, height share, direction): `count` blades of two segments, widened by the shader. */
function clump(count: number, segments: 1 | 2): { vertices: number[]; indices: number[] } {
  const vertices: number[] = [],
    indices: number[] = [];
  for (let k = 0; k < count; k++) {
    const first = vertices.length / 4,
      seed = (k + 0.5) / count,
      angle = k * 2.399963;
    for (let t = 0; t < segments; t++) for (const side of [-1, 1]) vertices.push(seed, side, t / segments, angle);
    vertices.push(seed, 0, 1, angle);
    if (segments === 2) indices.push(first, first + 1, first + 3, first, first + 3, first + 2);
    const last = first + (segments - 1) * 2;
    indices.push(last, last + 1, first + segments * 2);
  }
  return { vertices, indices };
}
// The two distances of bank plants, then the short blades and fractured stones of dry ground.
const MESHES = [clump(9, 2), clump(3, 1), meadowTuftMesh(), screeMesh()];
const VERTICES = Float32Array.from(MESHES.flatMap(mesh => mesh.vertices));
const INDEX_OFFSETS: number[] = [];
const indices: number[] = [];
let vertexBase = 0;
for (const mesh of MESHES) {
  INDEX_OFFSETS.push(indices.length * Uint16Array.BYTES_PER_ELEMENT);
  indices.push(...mesh.indices.map(i => i + vertexBase));
  vertexBase += mesh.vertices.length / 4;
}
const INDICES = Uint16Array.from(indices);
const TRIANGLES = MESHES.map(mesh => mesh.indices.length / 3);

export const WORLD_BANK_VS = `#version 300 es
precision highp float;
layout(location=0) in vec4 plant;  // block-local x, y, ground, height
layout(location=1) in vec4 shape;  // radius, 0 blades 1 tuft, phase, lean
layout(location=2) in vec4 tint;   // colour, snow
layout(location=3) in vec4 blade;  // seed, side, height share, direction
uniform mat4 uProjection;
uniform vec3 uBlock;    // origin relative to the target, terrain height offset
uniform vec2 uRelief;   // metres drawn per metre of ground, share of the relief shown
uniform vec4 uFade;     // eye on the ground (relative to the target), start and end of the range
uniform vec3 uPixel;    // CSS pixels per metre at a depth of one metre, pixels of height between which a plant stands
uniform vec3 uEye;
uniform float uFog;
uniform int uNight;
uniform vec4 uPaper; // painted satellite's paper (rgb) and whether it applies (a)
out vec3 colour;
out vec3 localPos;
flat out float stone;
uniform vec3 uSun;
uniform float uGrowth;
uniform float uCoverRange;
uniform bool uExtra;
uniform bool uContact;
${PAPER_WASH_GLSL}
// Rotate local +Z onto the terrain normal. The bottom ring stays under
// the surface even on the downhill side, with the contact in its plane.
vec3 seatStone(vec3 p){
  vec2 slope=(mod(floor(shape.w/vec2(1.,256.)),256.)-128.)/64.;
  vec3 n=normalize(vec3(-slope*uRelief.x,1.));
  float tilt=dot(n.xy,p.xy);
  return vec3(p.xy+n.xy*(p.z-tilt/(1.+n.z)),p.z*n.z-tilt);
}
void main(){
  vec2 place=uBlock.xy+plant.xy;
  float ground=plant.z*uRelief.x+uBlock.z;
  localPos=vec3(0.);
  stone=0.;
  if(shape.y>1.5){
    float dist=length(vec3(place,ground)-uEye);
    // Same rank as coverOrder. A continuous fade per root, no density switch at rest.
    float phase=floor(shape.z*${128 / Math.PI}+.5);
    float rank=(mod(phase*73.+19.,${COVER_BANDS}.)+.5)/${COVER_BANDS}.;
    float reach=min(uCoverRange,(shape.y<2.5?${STONE_RANGE}.:${COVER_RANGE}.)*inversesqrt(rank));
    float fade=uGrowth*(1.-smoothstep(.72*reach,reach,dist));
    if(uContact)fade*=shape.y==${SUBMERGED_STONE}?0.:1.-smoothstep(14.,${CONTACT_RANGE}.,dist);
    if(fade<=0.){gl_Position=vec4(2.,2.,2.,1.);return;}
    vec3 pos=vec3(place,ground);
    float variant=floor(shape.w/65536.)/256.;
    if(uContact){
      vec2 uv=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.;
      vec2 slope=(mod(floor(shape.w/vec2(1.,256.)),256.)-128.)/64.;
      bool rock=shape.y<2.5;
      bool bush=shape.y==${TUFT.shrub}||shape.y==${TUFT.sedge};
      // Short, sparse blades intercept little light. A full-size contact
      // under each low tundra tuft reads as a dark spot on bare ground.
      float bladeCover=shape.y==${TUFT.plain}.?smoothstep(.06,.27,plant.w):1.;
      vec2 delta=(uv*(rock?1.32:bush?1.28:1.13)-(rock?.075:bush?.31:.19)*uSun.xy)*shape.x*fade*mix(.68,1.,bladeCover);
      pos+=rock?seatStone(vec3(delta,0.)):vec3(delta,dot(slope,delta)*uRelief.x);
      pos.z+=rock?.005:.012;
      localPos=vec3(uv,rock?.56:bush?.53:mix(.055,.35,bladeCover));
      stone=-1.;
      gl_Position=fade<=0.?vec4(2.,2.,2.,1.):uProjection*vec4(pos,1.);
      return;
    }
    if(shape.y<2.5){
      // Uniform per instance: skip volume noise once the stone is tiny.
      float metre=uPixel.x/max(dist,.5);
      stone=1.+smoothstep(4.,12.,metre*shape.x)*smoothstep(38.,92.,metre);
      vec2 axis=vec2(cos(shape.z),sin(shape.z));
      float irregular=.89+.23*fract(sin(dot(blade.xy,vec2(4.37,7.11))+shape.z)*93.71);
      vec2 foot=blade.xy*vec2(1.,.55+.41*variant)*blade.w*shape.x*irregular;
      // The water follows the terrain mesh. Lower wet pebbles through
      // that same tangent so only the cap shows above the running water.
      float sink=shape.y==${SUBMERGED_STONE}?.36:.15;
      vec3 offset=seatStone(vec3(mat2(axis,-axis.y,axis.x)*foot,plant.w*(blade.z-sink+.13*blade.x-.12*blade.y)*uRelief.y))*fade;
      pos+=offset;
      // Keep sub-centimetre texture coordinates even on a 200 km map.
      localPos=vec3(plant.xy,shape.z)+offset;
      colour=mix(tint.rgb*mix(.52,1.08,smoothstep(-.05,.72,blade.z)),vec3(.87,.9,.95),tint.a*smoothstep(.35,.8,blade.z));
    }else{
      ${MEADOW_TUFT_GLSL}
    }
    if(uNight==1)colour*=vec3(.149,.196,.31);
    gl_Position=fade<=0.?vec4(2.,2.,2.,1.):uProjection*vec4(pos,1.);
    return;
  }
  float metre=uPixel.x/max((uProjection*vec4(place,ground,1.)).w,.5);
  float stand=smoothstep(uPixel.y,uPixel.z,plant.w*metre)*(1.-smoothstep(uFade.z,uFade.w,min(distance(place,uFade.xy),length(place))));
  float t=blade.z,angle=blade.w+shape.z,u=fract(blade.x*7.31+shape.z),v=fract(blade.x*3.17+shape.w*5.3);
  vec2 dir=vec2(cos(angle),sin(angle)),across=vec2(-dir.y,dir.x);
  bool tuft=shape.y>.5;
  float h=plant.w*mix(.6,1.,u);
  // Blades rise from the foot of the clump and bow outwards; the twigs of a tuft spread at once.
  vec2 local=dir*shape.x*(mix(.12,.6,v)+(tuft?.75*t:.65*t*t))+vec2(cos(shape.z),sin(shape.z))*(.12*shape.w*h*t*t);
  // Never thinner than most of a pixel: a distant clump keeps its mass.
  float width=max(tuft?.09:.035,.4/metre)*(1.-.8*t*(tuft?.4:1.));
  local+=across*(blade.y*width);
  float y=h*(t-.1*t*t);
  vec3 pos=vec3(place+local*stand,ground+(y-.08)*stand*uRelief.y);
  gl_Position=stand<=0.?vec4(2.,2.,2.,1.):uProjection*vec4(pos,1.);
  colour=mix(tint.rgb*mix(.55,1.12,t)*mix(.88,1.1,v),vec3(.84,.88,.90),tint.a*t);
  ${REED_TUFT_GLSL}
  // Painted satellite: its ground's wash by colour alone, as the 2D bank plants under it take it (materialLight.ts paperMaterial).
  if(uPaper.a>0.)colour=paperWash(colour,0.,0.,uPaper.rgb);
  if(uNight==1)colour*=vec3(.149,.196,.31);
  vec3 d=(pos-uEye)/uFog;
  colour=mix(colour,uNight==1?vec3(.018,.028,.065):vec3(.77,.85,.88),min(.62,1.-exp(-dot(d,d)*.11)));
}`;
export const WORLD_BANK_FS = `#version 300 es
precision highp float;
in vec3 colour;
in vec3 localPos;
flat in float stone;
uniform vec3 uSun;
${STONE_FINISH}
out vec4 color;
void main(){
  vec3 rgb=colour;
  if(stone<0.){
    float alpha=localPos.z*(1.-smoothstep(.02,1.,dot(localPos.xy,localPos.xy)));
    color=vec4(vec3(.045,.037,.026)*alpha,alpha);
    return;
  }
  // Only headed cereals write a positive variant into the non-stone chart.
  // Alternate the glumes along the rachis and drop them below pixel scale.
  if(stone==0.&&localPos.z>0.){
    float row=(localPos.y-.76)*29.;
    float seen=1.-smoothstep(.19,.52,fwidth(row));
    float rib=abs(localPos.x);
    float glume=sin(6.283185*(row-.63*rib+.17*localPos.x));
    rgb*=1.+localPos.z*seen*smoothstep(.76,.83,localPos.y)*(.18*glume-.18*rib);
  }
  if(stone>.5){
    vec3 dx=dFdx(localPos),dy=dFdy(localPos);
    vec3 n=normalize(cross(dy,dx));
    if(stone>1.)rgb=mix(rgb,exposedRock(rgb,localPos,n,max(length(dx),length(dy)),uSun),stone-1.);
    rgb*=.59+.54*max(0.,dot(n,uSun))+.075*n.z;
  }
  color=vec4(rgb,1.);
}`;
const UNIFORMS = ['uProjection', 'uBlock', 'uRelief', 'uFade', 'uPixel', 'uEye', 'uFog', 'uNight', 'uPaper', 'uSun', 'uGrowth', 'uCoverRange', 'uContact', 'uExtra'] as const;
type Program = { program: WebGLProgram; u: Record<(typeof UNIFORMS)[number], WebGLUniformLocation | null>; vertices: WebGLBuffer; indices: WebGLBuffer };
interface Slot {
  planted?: number;
  grass?: number;
  ends?: Uint16Array;
  wetPrefix?: Uint16Array;
  contact?: boolean;
  revision: number;
  vao?: WebGLVertexArrayObject;
  buffer?: WebGLBuffer;
  count: number;
  bytes: number;
  charge?: Allocation;
  used: number;
  /** Ground heights of its plants (m, before exaggeration). */
  low: number;
  high: number;
  /** First instance bound in the VAO. */
  first: number;
}

export function createWorldBankPlantsLayer(gl: WebGL2RenderingContext, options: WorldBankPlantsOptions): VolumeLayer {
  let drawFailure: ReturnType<typeof volumeFailure> | undefined;
  const stats: LiveLayerStats = { drawCalls: 0, triangles: 0, ms: 0, instances: 0, bytes: 0 };
  const volume = new ViewVolume(),
    slots = new Map<number, Slot>();
  const banks = new BlockHeights(BANK_BLOCK, 32),
    patches = new BlockHeights(COVER_SIDE, 32);
  const wantKey = new Float64Array(MAX_BLOCKS),
    wantDepth = new Float64Array(MAX_BLOCKS),
    priority: number[] = [],
    visible: Slot[] = [],
    visibleKey = new Float64Array(MAX_BLOCKS),
    visibleAll = new Float64Array(MAX_BLOCKS),
    visibleFull = new Float64Array(MAX_BLOCKS);
  let wanted = 0,
    ordered = false,
    tick = 0,
    bytes = 0,
    revision = 0;
  let program: Program | undefined, linking: WebGLProgram | undefined;
  let source: Omit<TreeInputs, 'height'> | undefined, heights: TerrainHeights | undefined, shape: GroundShape | undefined, scene: Building3dScene | undefined, inputs: TreeInputs | undefined;
  let building: { key: number; steps: Generator<void, BankBlock | CoverBlock> } | undefined;
  let riverBed: TerrainHeights['riverBed'];
  let townGrass: TownGrass | undefined;
  const warm = new Set<number>();
  let coverMode: 'v2' | 'crafted' | undefined;
  let growing = false;
  let submitted = false;
  const noteSubmission = (): void => {
    submitted = true;
  };

  const drop = (slot: Slot): void => {
    if (slot.buffer) gl.deleteBuffer(slot.buffer);
    if (slot.vao) gl.deleteVertexArray(slot.vao);
    slot.charge?.release();
    bytes -= slot.bytes;
  };
  /** Another map, look, town or ground: the blocks are made again, the old ones showing until then. */
  const sync = (): void => {
    const nextSource = options.inputs(),
      nextHeights = options.terrain(),
      nextScene = options.buildings?.(),
      towns = options.towns?.(),
      beds = !!towns && !!options.readableGardens?.(),
      samePlan = towns === townGrass?.towns && beds === !!townGrass?.beds;
    // The trees retain their source and update the season on that same object.
    // Both reeds and cover bake seasonal colour into the instance stream.
    if (banks.sync(nextHeights)) patches.sync(nextHeights);
    if (nextSource === source && nextHeights === heights && nextHeights?.shape === shape && nextHeights?.riverBed === riverBed && nextScene === scene && samePlan && inputs?.season === nextSource?.season && inputs?.calendar === nextSource?.calendar) return;
    if (nextScene !== scene || !samePlan) townGrass = towns && new TownGrass(towns, nextScene, beds);
    const otherMap = nextHeights !== heights;
    source = nextSource;
    heights = nextHeights;
    shape = nextHeights?.shape;
    riverBed = nextHeights?.riverBed;
    scene = nextScene;
    revision++;
    wanted = 0;
    building = undefined;
    if (otherMap) {
      for (const slot of slots.values()) drop(slot);
      slots.clear();
      warm.clear();
    }
    if (!nextSource || !nextHeights) {
      inputs = undefined;
      return;
    }
    const unit = nextHeights.exaggeration > 0 ? 1 / nextHeights.exaggeration : 1;
    inputs = { ...nextSource, height: (x, y) => nextHeights.heightAt(x, y) * unit, slope: (x, y) => nextHeights.naturalSlopeAt(x, y) };
  };
  const link = (): boolean => {
    if (program) return true;
    linking ??= startVolumeProgram(gl, WORLD_BANK_VS, WORLD_BANK_FS, noteSubmission);
    if (!volumeProgramLinked(gl, linking, 'World bank plants')) return false;
    const vertices = gl.createBuffer()!,
      indices = gl.createBuffer()!;
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, vertices);
    submitted = true;
    gl.bufferData(gl.ARRAY_BUFFER, VERTICES, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, INDICES, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, null);
    program = { program: linking, u: uniformsOf(gl, linking, UNIFORMS), vertices, indices };
    linking = undefined;
    options.invalidate();
    return true;
  };
  const upload = (key: number, block: BankBlock | CoverBlock, now: number): void => {
    const previous = slots.get(key),
      slot: Slot = { revision, grass: 'grass' in block ? block.grass : undefined, count: block.count, bytes: 0, used: tick, low: Infinity, high: -Infinity, first: 0 };
    for (let i = 0; i < block.data.length; i += BANK_STRIDE) {
      slot.low = Math.min(slot.low, block.data[i + 2]);
      slot.high = Math.max(slot.high, block.data[i + 2]);
    }
    if (block.count) {
      slot.vao = gl.createVertexArray()!;
      slot.buffer = gl.createBuffer()!;
      slot.bytes = block.data.byteLength;
      slot.charge = gpuContext(gl).ledger.charge({ owner: 'banks:blocks', bytes: slot.bytes, priority: 'required' });
      gl.bindVertexArray(slot.vao);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, program!.indices);
      gl.bindBuffer(gl.ARRAY_BUFFER, program!.vertices);
      gl.enableVertexAttribArray(3);
      gl.vertexAttribPointer(3, 4, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, slot.buffer);
      submitted = true;
      const sorted = 'grass' in block ? coverOrder(block) : undefined;
      slot.ends = sorted?.ends;
      if (sorted && slot.grass !== undefined) {
        const n = block.count - slot.grass;
        for (let i = 0; i < n; i++) {
          const wet = sorted.data[(slot.grass + i) * BANK_STRIDE + 5] === SUBMERGED_STONE;
          if (wet) slot.wetPrefix ??= new Uint16Array(n + 1);
          if (slot.wetPrefix) slot.wetPrefix[i + 1] = slot.wetPrefix[i] + Number(wet);
        }
      }
      gl.bufferData(gl.ARRAY_BUFFER, sorted?.data ?? block.data, gl.STATIC_DRAW);
      for (let a = 0; a < 3; a++) {
        gl.enableVertexAttribArray(a);
        gl.vertexAttribPointer(a, 4, gl.FLOAT, false, BANK_STRIDE * 4, a * 16);
        gl.vertexAttribDivisor(a, 1);
      }
      gl.bindVertexArray(null);
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
      bytes += slot.bytes;
    }
    if (previous) drop(previous);
    slots.set(key, slot);
    if (key < 0) {
      slot.planted = previous?.count ? previous.planted : now;
      warm.add(key);
      // Prune even during long flights where the background queue never empties.
      if (warm.size > 2 * COVER_SLOTS) {
        for (const candidate of warm) {
          const held = slots.get(candidate);
          if (held && held.used === tick) continue;
          if (held) drop(held);
          slots.delete(candidate);
          warm.delete(candidate);
          if (warm.size <= COVER_SLOTS) break;
        }
      }
    }
  };
  const evict = (): void => {
    if (slots.size <= KEPT_BLOCKS) return;
    const stale = [...slots].filter(([, slot]) => slot.used < tick).sort((a, b) => a[1].used - b[1].used);
    for (const [key, slot] of stale.slice(0, slots.size - KEPT_BLOCKS)) {
      drop(slot);
      slots.delete(key);
      warm.delete(key);
    }
  };
  const standing = (frame: LiveFrame): boolean => volumesDrawn(frame.camera) && options.shown();
  /** Uniforms of a frame. */
  const bindFrame = (frame: LiveFrame, p: Program, relief: TerrainHeights, range: number): void => {
    const camera = frame.camera,
      u = p.u,
      tx = camera.target[0],
      ty = camera.target[1],
      paper = (options.palette?.() ?? SATELLITE_TREES).paper;
    gl.useProgram(p.program);
    gl.uniformMatrix4fv(u.uProjection, false, camera.targetViewProjection);
    gl.uniform3f(u.uSun, ...(frame.sceneSun?.direction ?? ([-0.485, -0.485, 0.728] as const)));
    gl.uniform2f(u.uRelief, relief.exaggeration * camera.rise, camera.rise);
    gl.uniform4f(u.uFade, camera.eye[0] - tx, camera.eye[1] - ty, range * 0.7, range);
    gl.uniform3f(u.uPixel, camera.focal / frame.dpr, 1, 2.6);
    gl.uniform3f(u.uEye, camera.eye[0] - tx, camera.eye[1] - ty, camera.eye[2] - camera.target[2]);
    gl.uniform1f(u.uFog, hazeDistance(camera));
    gl.uniform1i(u.uExtra, frame.quality === 'full' && options.detail?.() === 'crafted' ? 1 : 0);
    gl.uniform1i(u.uNight, options.night?.() ? 1 : 0);
    gl.uniform4f(u.uPaper, paper?.[0] ?? 0, paper?.[1] ?? 0, paper?.[2] ?? 0, paper ? 1 : 0);
  };

  return {
    name: 'banks',
    tilts: true,
    tiltOnly: true,
    ready: () => !drawFailure,
    failure: () => drawFailure,
    submittedWork: () => submitted,
    work(budgetMs, frame) {
      submitted = false;
      if (drawFailure) return false;
      if (!frame || !standing(frame)) return false;
      const started = performance.now();
      sync();
      const linked = link();
      if (!inputs) return !linked;
      if (!linked) return true;
      for (;;) {
        if (performance.now() - started > budgetMs) return true;
        if (!building) {
          // A draw enumerates each block once. Order only when work reaches
          // this pose and consume the queue across slices. A block begun in
          // the previous pose may already have completed by now.
          if (wanted && !ordered) {
            for (let i = 0; i < wanted; i++) priority[i] = i;
            priority.length = wanted;
            priority.sort((a, b) => wantDepth[b] - wantDepth[a] || b - a);
            ordered = true;
          }
          if (!wanted) {
            evict();
            return growing;
          }
          const key = wantKey[priority[--wanted]];
          if (slots.get(key)?.revision === revision) continue;
          const index = key < 0 ? -1 - key : key;
          const bx = index % 65536,
            by = Math.floor(index / 65536),
            buildings = treeBuildings(scene);
          building = { key, steps: key < 0 ? groundCoverSteps(inputs, bx, by, buildings, townGrass, coverMode === 'v2') : bankBlockSteps(inputs, bx, by, buildings) };
        }
        const step = building.steps.next();
        if (!step.done) continue;
        const redraw = step.value.count || slots.get(building.key)?.count;
        upload(building.key, step.value, frame.now);
        building = undefined;
        if (redraw) options.invalidate();
      }
    },
    draw(frame) {
      if (drawFailure) return;
      try {
        const started = performance.now(),
          camera = frame.camera;
        tick++;
        stats.drawCalls = stats.triangles = stats.instances = 0;
        stats.grass = stats.rocks = stats.wetRocks = 0;
        growing = false;
        wanted = 0;
        ordered = false;
        const detail = frame.quality === 'full' ? options.detail?.() : undefined;
        const mode = detail === 'crafted' || detail === 'v2' ? detail : undefined;
        // A High patch and an Extra patch at the same address have different
        // contents. Drop even an unfinished patch, but retain the bank reeds.
        if (mode !== coverMode) {
          coverMode = mode;
          if (building && building.key < 0) building = undefined;
          for (const key of warm) {
            const slot = slots.get(key);
            if (slot) drop(slot);
            slots.delete(key);
          }
          warm.clear();
        }
        if (standing(frame)) {
          sync();
          const relief = heights,
            treeRange = treeLimits(options.distance()).far,
            range = Math.min(RANGE, treeRange),
            cover = mode === 'v2' ? COVER_RANGE * 1.5 : coverReach(treeRange, getViewDepth()),
            warmRange = cover + COVER_SIDE;
          if (inputs && relief) {
            const tx = camera.target[0],
              ty = camera.target[1],
              tz = camera.target[2],
              ex = camera.eye[0],
              ey = camera.eye[1],
              drawn = relief.exaggeration * camera.rise,
              focal = camera.focal / frame.dpr,
              closest = Math.max(camera.near, 0.5),
              last = Math.ceil(relief.width / BANK_BLOCK) - 1,
              first = (v: number): number => Math.max(0, Math.floor((v - range) / BANK_BLOCK)),
              end = (v: number): number => Math.min(last, Math.floor((v + range) / BANK_BLOCK)),
              range2 = range * range,
              gap2 = (minX: number, minY: number, x: number, y: number): number => Math.max(minX - x, 0, x - minX - BANK_BLOCK) ** 2 + Math.max(minY - y, 0, y - minY - BANK_BLOCK) ** 2;
            volume.set(camera);
            let count = 0,
              triangles = 0;
            // Only ground-level views of physical landscapes pay for the small instances.
            // Warm behind the eye as well. Never choose a different density when motion stops.
            const light = frame.materialLight;
            const close = !!mode && camera.rise > 0.5 && !frame.view.indoor && !!light && (light.mode ?? 'physical') === 'physical' && !light.paper && !light.townGlow && !inputs.painted && inputs.renderV2 > 0;
            const altitude = close ? camera.eye[2] - relief.heightAt(ex, ey) * camera.rise : Infinity;
            const nearGround = altitude < (mode === 'v2' ? cover : 80);
            const groundFade = 1 - smoothstep(56, 80, altitude);
            if (!nearGround && building && building.key < 0) building = undefined;
            if (nearGround) {
              const edge = Math.ceil(relief.width / COVER_SIDE) - 1;
              for (let by = Math.max(0, Math.floor((ey - warmRange) / COVER_SIDE)); by <= Math.min(edge, Math.floor((ey + warmRange) / COVER_SIDE)); by++) {
                for (let bx = Math.max(0, Math.floor((ex - warmRange) / COVER_SIDE)); bx <= Math.min(edge, Math.floor((ex + warmRange) / COVER_SIDE)); bx++) {
                  const key = -1 - (by * 65536 + bx);
                  const cx = (bx + 0.5) * COVER_SIDE,
                    cy = (by + 0.5) * COVER_SIDE;
                  const distance = Math.sqrt((cx - ex) ** 2 + (cy - ey) ** 2),
                    horizontal = Math.max(0, distance - COVER_SIDE * 0.71);
                  if (horizontal > warmRange) continue;
                  const slot = slots.get(key);
                  if (slot?.revision !== revision && wanted < MAX_BLOCKS) {
                    // Keep the old 32 m turn margin all around. Stream the extended ring in front
                    // of the camera first, with slack on both sides for an approaching turn.
                    const z = patches.at(bx, by) * camera.rise - tz;
                    if (horizontal <= COVER_RANGE + COVER_SIDE || volume.sees(cx - tx, cy - ty, z, 3 * COVER_SIDE)) {
                      // On descent or a walk prioritise the ground actually
                      // in view over the turn margin behind the camera.
                      const hidden = horizontal > COVER_SIDE && !volume.sees(cx - tx, cy - ty, z, 1.5 * COVER_SIDE);
                      wantKey[wanted] = key;
                      wantDepth[wanted++] = horizontal < cover ? (distance + (hidden ? COVER_RANGE : 0)) * 0.02 : distance;
                    }
                  }
                  if (!slot) continue;
                  slot.used = tick;
                  if (!slot.count || horizontal > cover) continue;
                  const z = (slot.low + slot.high) * 0.5 * drawn - tz;
                  if (!volume.sees(cx - tx, cy - ty, z, COVER_SIDE * 0.71 + 2 + (slot.high - slot.low) * drawn * 0.5)) continue;
                  const nearest = Math.hypot(horizontal, Math.max(0, camera.eye[2] - slot.high * drawn, slot.low * drawn - camera.eye[2]));
                  if (nearest >= cover) continue;
                  visibleFull[count] = coverEnd(slot.ends!, nearest, false);
                  visibleAll[count] = coverEnd(slot.ends!, nearest, true);
                  if (!visibleFull[count] && visibleAll[count] === slot.grass) continue;
                  slot.contact = nearest < CONTACT_RANGE;
                  visible[count] = slot;
                  visibleKey[count++] = key;
                }
              }
            }
            // Two discs, around the target and around the eye's ground point: a block in both is met once.
            for (let disc = 0; disc < 2; disc++) {
              const cx = disc ? ex : tx,
                cy = disc ? ey : ty;
              for (let by = first(cy); by <= end(cy); by++)
                for (let bx = first(cx); bx <= end(cx); bx++) {
                  const minX = bx * BANK_BLOCK,
                    minY = by * BANK_BLOCK;
                  if (gap2(minX, minY, cx, cy) > range2 || (disc && gap2(minX, minY, tx, ty) <= range2)) continue;
                  const key = by * 65536 + bx,
                    slot = slots.get(key);
                  // The river pass owns many dry blocks. They still mark
                  // this address as checked, but need no projection or LOD.
                  if (slot?.revision === revision && !slot.count) {
                    slot.used = tick;
                    continue;
                  }
                  const x = minX + BANK_BLOCK / 2 - tx,
                    y = minY + BANK_BLOCK / 2 - ty,
                    z = (slot?.count ? ((slot.low + slot.high) / 2) * drawn : banks.at(bx, by) * camera.rise) - tz,
                    radius = BANK_BLOCK * 0.75 + (slot?.count ? ((slot.high - slot.low) / 2) * drawn : 20 * camera.rise);
                  if (!volume.sees(x, y, z, radius)) continue;
                  const depth = Math.max(closest, volume.depth(x, y, z) - BANK_BLOCK * 0.35),
                    pixels = (BANK_SIZE_M * focal) / depth,
                    share = bankDrawShare(pixels);
                  if (!share) continue;
                  if (slot?.revision !== revision && wanted < MAX_BLOCKS) {
                    wantKey[wanted] = key;
                    wantDepth[wanted++] = depth;
                  }
                  if (!slot) continue;
                  slot.used = tick;
                  const all = Math.round(slot.count * share),
                    full = Math.round(all * bankFullShare(pixels));
                  if (!all || count >= MAX_BLOCKS) continue;
                  visible[count] = slot;
                  visibleKey[count] = key;
                  visibleAll[count] = all;
                  visibleFull[count++] = full;
                  triangles += full * TRIANGLES[0] + (all - full) * TRIANGLES[1];
                }
            }
            visible.length = count;
            if (count && program) {
              const kept = Math.min(1, TRIANGLE_BUDGET / Math.max(1, triangles));
              try {
                bindFrame(frame, program, relief, range);
                gl.uniform1f(program.u.uCoverRange, cover);
                volumeDepth(gl);
                for (let i = 0; i < count; i++) {
                  const slot = visible[i],
                    near = visibleKey[i] < 0,
                    key = near ? -1 - visibleKey[i] : visibleKey[i],
                    side = near ? COVER_SIDE : BANK_BLOCK,
                    all = near ? visibleAll[i] : Math.floor(visibleAll[i] * kept),
                    full = near ? visibleFull[i] : Math.floor(visibleFull[i] * kept);
                  gl.uniform3f(program.u.uBlock, (key % 65536) * side - tx, Math.floor(key / 65536) * side - ty, -tz);
                  if (near) {
                    const t = Math.max(0, Math.min(1, (frame.now - slot.planted!) / 180));
                    growing ||= t < 1;
                    gl.uniform1f(program.u.uGrowth, groundFade * t * (2 - t));
                  }
                  gl.bindVertexArray(slot.vao!);
                  for (let mesh = near && slot.contact ? -1 : 0; mesh < 2; mesh++) {
                    const from = mesh === 1 ? (near ? slot.grass! : full) : 0,
                      instances = (mesh === 0 ? full : all) - from;
                    if (instances <= 0) continue;
                    if (slot.first !== from) {
                      gl.bindBuffer(gl.ARRAY_BUFFER, slot.buffer!);
                      for (let a = 0; a < 3; a++) gl.vertexAttribPointer(a, 4, gl.FLOAT, false, BANK_STRIDE * 4, from * BANK_STRIDE * 4 + a * 16);
                      slot.first = from;
                    }
                    if (mesh < 0) {
                      gl.uniform1i(program.u.uContact, 1);
                      gl.enable(gl.BLEND);
                      gl.depthMask(false);
                      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, all);
                      gl.depthMask(true);
                      gl.disable(gl.BLEND);
                      gl.uniform1i(program.u.uContact, 0);
                      stats.drawCalls++;
                      stats.triangles += 2 * all;
                      continue;
                    }
                    const kind = near ? mesh + 2 : mesh;
                    gl.drawElementsInstanced(gl.TRIANGLES, MESHES[kind].indices.length, gl.UNSIGNED_SHORT, INDEX_OFFSETS[kind], instances);
                    stats.drawCalls++;
                    stats.instances += instances;
                    stats.triangles += instances * TRIANGLES[kind];
                    if (near) stats[mesh ? 'rocks' : 'grass'] += instances;
                    if (near && mesh === 1 && slot.wetPrefix) stats.wetRocks += slot.wetPrefix[instances];
                  }
                }
              } finally {
                gl.bindVertexArray(null);
                gl.bindBuffer(gl.ARRAY_BUFFER, null);
                volumeDepthEnd(gl);
              }
            }
          }
        }
        stats.bytes = bytes;
        if (growing) options.invalidate();
        stats.ms = performance.now() - started;
      } catch (error) {
        drawFailure = volumeFailure(gl, 'banks', error);
      }
    },
    invalidate() {
      drawFailure = undefined;
      source = undefined;
    },
    contextLost() {
      drawFailure = undefined;
      // Every handle is dead: forget them without deleting.
      for (const slot of slots.values()) slot.charge?.release();
      slots.clear();
      warm.clear();
      building = undefined;
      wanted = 0;
      bytes = 0;
      program = linking = undefined;
      visible.length = 0;
    },
    stats: () => stats,
    dispose() {
      drawFailure = undefined;
      for (const slot of slots.values()) drop(slot);
      slots.clear();
      warm.clear();
      if (program) {
        gl.deleteBuffer(program.vertices);
        gl.deleteBuffer(program.indices);
        gl.deleteProgram(program.program);
      }
      if (linking) gl.deleteProgram(linking);
      program = linking = undefined;
      banks.sync();
      patches.sync();
      riverBed = undefined;
      source = heights = inputs = scene = undefined;
    },
  };
}
