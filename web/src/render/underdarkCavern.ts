/**
 * Underdark 3D: the cave as an architect's sectional model. The camera looks down into the cave from outside, so a
 * real roof would hide the map: every rock mass rises as a wall to one roof level above the local floor and is cut
 * there. The cut face (poché) is a matte, nearly black fill with a fine lighter rim, the walls darken towards the cut,
 * the light is local (an ambient brighter in great chambers, darker in passages, pools from towns and fungi) and the
 * far cave dissolves into darkness. Shared by both 3D backends (terrain3d.ts, terrain3dGpu.ts) and the buildings.
 *
 * Everything derives from the layer the 3D view already has: the floor height and the soft rock field (`cave`,
 * 128 on the wall). No engine channel: the wall distance and the nearest floor come from a chamfer transform here.
 * The 2D map is not concerned.
 */
import type { CompositionRecipe } from './composition';

/** Display parameters of the 3D Underdark (composition `effects.underdark`). */
export interface UnderdarkCavern3d {
  /** Roof clearance of a medium chamber (m): passages get about half, great chambers about twice. */
  roof: number;
  /** 0 a lit cave, 1 the darkest: ambient level and how near the far cave dissolves. */
  darkness: number;
  /** Modelled mushrooms: 0 none, 1 the default abundance, up to 2. */
  fungi: number;
}
export const UNDERDARK_CAVERN_DEFAULTS: Readonly<UnderdarkCavern3d> = Object.freeze({ roof: 40, darkness: 0.45, fungi: 1 });
export const UNDERDARK_CAVERN_LIMITS = { roof: [10, 150], darkness: [0, 1], fungi: [0, 2] } as const;
/** The recipe's 3D Underdark parameters, each defaulted. */
export function underdarkCavernOf(recipe: Pick<CompositionRecipe, 'effects'> | undefined): UnderdarkCavern3d {
  const u = recipe?.effects.underdark,
    d = UNDERDARK_CAVERN_DEFAULTS;
  const pick = (v: number | undefined, key: keyof UnderdarkCavern3d): number => {
    const [lo, hi] = UNDERDARK_CAVERN_LIMITS[key];
    return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v!)) : d[key];
  };
  return { roof: pick(u?.roof, 'roof'), darkness: pick(u?.darkness, 'darkness'), fungi: pick(u?.fungi, 'fungi') };
}

interface CaveLayer {
  x: number;
  y: number;
  width: number;
  n: number;
  data: Float32Array;
  cave?: Uint8Array;
}
/** Per cell of the layer grid (texel centres at (i + .5) · cell): `roof` the absolute roof height (m); `texels` RGBA
 * for the ground shader: rock 0-1 (the soft field), roof above `base` (m), chamber openness 0-1, local clearance (m). */
export interface CavernField {
  n: number;
  x: number;
  y: number;
  width: number;
  base: number;
  roof: Float32Array;
  texels: Float32Array;
  /** 0-1 per cell: how far the rock rises towards the roof (full from 2.5 cells inside a mass; islands of a cell or two stay low). */
  wall: Float32Array;
}

const smooth = (a: number, b: number, v: number): number => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const D1 = 1,
  D2 = Math.SQRT2;
const FORWARD: readonly [number, number, number][] = [
  [-1, 0, D1],
  [0, -1, D1],
  [-1, -1, D2],
  [1, -1, D2],
];
const BACKWARD: readonly [number, number, number][] = [
  [1, 0, D1],
  [0, 1, D1],
  [1, 1, D2],
  [-1, 1, D2],
];

/** Lowest clearance (m) the irregular vault comes down to over open floor: above the houses of a cave town. */
const VAULT_LOW = 18;
/** Value noise 0..1 of the vault's waves (deterministic: the same cave has the same vault). */
function vaultNoise(x: number, y: number): number {
  const ix = Math.floor(x),
    iy = Math.floor(y),
    fx = x - ix,
    fy = y - iy,
    ux = fx * fx * (3 - 2 * fx),
    uy = fy * fy * (3 - 2 * fy);
  const at = (a: number, b: number): number => {
    let h = (Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ 0x51ed270b) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  return (at(ix, iy) + (at(ix + 1, iy) - at(ix, iy)) * ux) * (1 - uy) + (at(ix, iy + 1) + (at(ix + 1, iy + 1) - at(ix, iy + 1)) * ux) * uy;
}

/** Chamfer distance (cells) to the nearest seed, with the seed's index. */
function chamfer(n: number, seed: (i: number) => boolean): { dist: Float32Array; near: Int32Array } {
  const dist = new Float32Array(n * n),
    near = new Int32Array(n * n);
  for (let i = 0; i < n * n; i++) {
    const s = seed(i);
    dist[i] = s ? 0 : 1e9;
    near[i] = s ? i : -1;
  }
  for (const [pass, steps] of [
    [0, FORWARD],
    [1, BACKWARD],
  ] as const) {
    for (let k = 0; k < n * n; k++) {
      const i = pass ? n * n - 1 - k : k,
        x = i % n,
        y = (i - x) / n;
      for (const [dx, dy, w] of steps) {
        const ax = x + dx,
          ay = y + dy;
        if (ax < 0 || ay < 0 || ax >= n || ay >= n) continue;
        const j = ay * n + ax,
          d = dist[j] + w;
        if (d < dist[i]) {
          dist[i] = d;
          near[i] = near[j];
        }
      }
    }
  }
  return { dist, near };
}

/** The roof of the cave and the shader texels; `clearance` is the roof of a medium chamber (UnderdarkCavern3d.roof). */
export function cavernField(layer: CaveLayer, clearance: number): CavernField | undefined {
  const { n, data, cave } = layer;
  if (!cave || cave.length !== n * n || data.length !== n * n || n < 4) return undefined;
  const cell = layer.width / n,
    open = (i: number): boolean => cave[i] < 128;
  // Open cells: distance to the wall; rock cells: their nearest opening (its floor is the floor of that wall).
  const toRock = chamfer(n, i => !open(i)).dist,
    opening = chamfer(n, open),
    toOpen = opening.near;
  // Chamber size: the inscribed radius spread around at half its decay, so the walls of a great chamber, and the rock
  // just behind them, know the chamber they bound (a dome there, a low vault along a passage).
  const size = new Float32Array(n * n);
  for (let i = 0; i < n * n; i++) size[i] = open(i) ? toRock[i] : 0;
  for (const [pass, steps] of [
    [0, FORWARD],
    [1, BACKWARD],
    [0, FORWARD],
    [1, BACKWARD],
  ] as const) {
    for (let k = 0; k < n * n; k++) {
      const i = pass ? n * n - 1 - k : k,
        x = i % n,
        y = (i - x) / n;
      for (const [dx, dy, w] of steps) {
        const ax = x + dx,
          ay = y + dy;
        if (ax < 0 || ay < 0 || ax >= n || ay >= n) continue;
        const v = size[ay * n + ax] - 0.5 * w;
        if (v > size[i]) size[i] = v;
      }
    }
  }
  let base = Infinity;
  for (let i = 0; i < n * n; i++) base = Math.min(base, data[i]);
  const local = new Float32Array(n * n),
    floor = new Float32Array(n * n),
    // Great halls: how far a place belongs to one (its chamber spreads over 180 m to 420 m of radius).
    hall = new Float32Array(n * n);
  let roof = new Float32Array(n * n);
  for (let i = 0; i < n * n; i++) {
    floor[i] = open(i) || toOpen[i] < 0 ? data[i] : data[toOpen[i]];
    hall[i] = smooth(180, 420, size[i] * cell);
    // A 200 m chamber keeps 1.2 of the clearance, a great one 2, and the dome of a great hall rises to 7. A passage is a
    // vault: its apex never lower than 1.5 × its half-width (about 3 × the spread size at its wall), up to 2.2 × the
    // clearance.
    local[i] = Math.max(clearance * (0.4 + 1.6 * smooth(0, 1, (size[i] * cell) / 400) + 5 * hall[i]), Math.min(3 * size[i] * cell, 2.2 * clearance));
    roof[i] = floor[i] + local[i];
  }
  // The nearest-opening floors meet in seams inside the rock: a few box passes over rock cells smooth them.
  for (let pass = 0; pass < 3; pass++) {
    const next = roof.slice();
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const i = y * n + x;
        if (open(i)) continue;
        let sum = 0,
          count = 0;
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const ax = x + dx,
              ay = y + dy;
            if (ax < 0 || ay < 0 || ax >= n || ay >= n) continue;
            sum += roof[ay * n + ax];
            count++;
          }
        next[i] = Math.max(sum / count, floor[i] + 0.9 * local[i]);
      }
    roof = next;
  }
  // The vault is irregular: in the open, away from the walls, it swells out of sight in places (the more so in a
  // great chamber) and comes down close over the floor in others, never under VAULT_LOW. Rock keeps its roof, so the
  // walls and the lid meet as before. The waves are wide enough for the roof mesh (cavernRoofMesh) to follow them.
  const wave = Math.max(320, (8 * layer.width) / 256);
  for (let i = 0; i < n * n; i++) {
    if (!open(i)) continue;
    const away = smooth(15, 90, toRock[i] * cell);
    if (away <= 0) continue;
    const x = ((i % n) + 0.5) * cell,
      y = (Math.floor(i / n) + 0.5) * cell,
      v = 1.3 * (vaultNoise(x / wave, y / wave) - 0.5) + 0.7 * (vaultNoise((2 * x) / wave + 37.2, (2 * y) / wave + 11.8) - 0.5),
      great = smooth(0, 1, (toRock[i] * cell) / 250),
      // The dome of a great hall is high already: it swells less and comes down less.
      factor = v > 0 ? 1 + (2 + 8 * great) * (1 - 0.9 * hall[i]) * smooth(0.05, 0.6, v) : 1 - 0.55 * (1 - 0.6 * hall[i]) * smooth(0.05, 0.55, -v);
    local[i] = Math.max(local[i] * (1 + away * (factor - 1)), Math.min(local[i], VAULT_LOW));
    roof[i] = floor[i] + local[i];
  }
  const texels = new Float32Array(n * n * 4);
  for (let i = 0; i < n * n; i++) {
    texels[i * 4] = cave[i] / 255;
    texels[i * 4 + 1] = roof[i] - base;
    texels[i * 4 + 2] = open(i) ? smooth(0, 1, (toRock[i] * cell) / 250) : 0;
    texels[i * 4 + 3] = local[i];
  }
  // Measure the wall ramp from the continuous rock boundary. Distance to a floor cell centre
  // alone gives every boundary cell the same height and puts square steps along a diagonal gallery.
  const wall = new Float32Array(n * n);
  for (let i = 0; i < wall.length; i++) {
    if (open(i)) continue;
    const floorCell = toOpen[i];
    if (floorCell < 0 || opening.dist[i] >= 3.5) {
      wall[i] = 1;
      continue;
    }
    const x = i % n,
      y = Math.floor(i / n);
    const fx = floorCell % n,
      fy = Math.floor(floorCell / n);
    const dx = x - fx,
      dy = y - fy;
    const distance = Math.hypot(dx, dy);
    // Find the 127.5 crossing along this short ray in the same bilinear mask used by the ground.
    let lo = 0,
      hi = 1;
    for (let k = 0; k < 6; k++) {
      const u = (lo + hi) / 2,
        px = fx + u * dx,
        py = fy + u * dy;
      const ix = Math.floor(px),
        iy = Math.floor(py),
        tx = px - ix,
        ty = py - iy;
      const jx = Math.min(n - 1, ix + 1),
        jy = Math.min(n - 1, iy + 1);
      const top = cave[iy * n + ix] * (1 - tx) + cave[iy * n + jx] * tx;
      const bottom = cave[jy * n + ix] * (1 - tx) + cave[jy * n + jx] * tx;
      if (top * (1 - ty) + bottom * ty < 127.5) lo = u;
      else hi = u;
    }
    wall[i] = smooth(0.5, 2, distance * (1 - (lo + hi) / 2));
  }
  return { n, x: layer.x, y: layer.y, width: layer.width, base, roof, texels, wall };
}

/** Bilinear roof height (m) at a world point, same texel convention as the shaders. */
export function cavernRoofAt(field: CavernField, x: number, y: number): number {
  const n = field.n,
    g = ((x - field.x) / field.width) * n - 0.5,
    h = ((y - field.y) / field.width) * n - 0.5;
  const i = Math.floor(g),
    j = Math.floor(h),
    fx = g - i,
    fy = h - j;
  const at = (a: number, b: number): number => field.roof[Math.min(n - 1, Math.max(0, b)) * n + Math.min(n - 1, Math.max(0, a))];
  return (at(i, j) * (1 - fx) + at(i + 1, j) * fx) * (1 - fy) + (at(i, j + 1) * (1 - fx) + at(i + 1, j + 1) * fx) * fy;
}
/** The layer's heights as the section model shows them, per cell of the field's grid: rock stops at the roof of its
 * chamber and rises to it as a wall from its contour; floors stay as they are (the 3D view's surface does the same per
 * vertex). The relief of the tilted map is this grid. */
export function cavernSectionHeights(data: Float32Array, field: CavernField): Float32Array {
  const out = new Float32Array(data.length);
  for (let i = 0; i < data.length; i++) {
    const roof = field.roof[i],
      height = Math.min(data[i], roof);
    out[i] = height + (roof - height) * field.wall[i];
  }
  return out;
}
/** Bilinear texel channel (0 rock, 1 roof - base, 2 openness, 3 clearance). */
export function cavernTexelAt(field: CavernField, x: number, y: number, channel: number): number {
  const n = field.n,
    g = ((x - field.x) / field.width) * n - 0.5,
    h = ((y - field.y) / field.width) * n - 0.5;
  const i = Math.floor(g),
    j = Math.floor(h),
    fx = g - i,
    fy = h - j;
  const at = (a: number, b: number): number => field.texels[(Math.min(n - 1, Math.max(0, b)) * n + Math.min(n - 1, Math.max(0, a))) * 4 + channel];
  return (at(i, j) * (1 - fx) + at(i + 1, j) * fx) * (1 - fy) + (at(i, j + 1) * (1 - fx) + at(i + 1, j + 1) * fx) * fy;
}
/** Fog of the cave (world units of the 3D view, exaggeration included): dissolving into darkness from `start` to `end`. */
export function cavernFog(orbitDistance: number, exaggeration: number, darkness: number): [number, number] {
  const reach = Math.max(orbitDistance, 260 * exaggeration);
  return [reach * (1.35 - 0.5 * darkness), reach * (3.6 - 1.6 * darkness)];
}

/** Roof of the cave as a mesh (the lid of the section model): a grid of at most `side` points a side over the field,
 * at the roof height (+ .6 m over the cut). Vertex: x, z (m, absolute), y, rock 0-1, openness. */
export function cavernRoofMesh(field: CavernField, side = 257): { vertices: Float32Array; indices: Uint32Array } {
  const m = Math.max(2, Math.min(side, field.n + 1)),
    vertices = new Float32Array(m * m * 5),
    indices = new Uint32Array((m - 1) * (m - 1) * 6);
  for (let j = 0; j < m; j++)
    for (let i = 0; i < m; i++) {
      const x = field.x + (i / (m - 1)) * field.width,
        y = field.y + (j / (m - 1)) * field.width,
        o = (j * m + i) * 5;
      vertices[o] = x;
      vertices[o + 1] = cavernRoofAt(field, x, y) + 0.6;
      vertices[o + 2] = y;
      vertices[o + 3] = cavernTexelAt(field, x, y, 0);
      vertices[o + 4] = cavernTexelAt(field, x, y, 2);
    }
  let k = 0;
  for (let j = 0; j + 1 < m; j++)
    for (let i = 0; i + 1 < m; i++) {
      const a = j * m + i,
        b = a + 1,
        c = a + m,
        d = c + 1;
      indices.set([a, c, b, b, c, d], k);
      k += 6;
    }
  return { vertices, indices };
}
/** Cutaway of the roof around the orbit target (m): focus x, y, radius, width of the section band. */
export function cavernReveal(x: number, y: number, orbitDistance: number, exaggeration: number): [number, number, number, number] {
  const radius = Math.max(220, (1.1 * orbitDistance) / Math.max(exaggeration, 0.2));
  return [x, y, radius, radius * 0.02];
}
/** The roof (lid) of the cave, cut away around the focus. */
export const CAVERN_ROOF_GLSL = {
  vertex: `#version 300 es
precision highp float;
layout(location=0) in vec3 roofPosition;
layout(location=1) in vec2 roofInfo;
uniform mat4 matrix;
uniform vec3 cameraOrigin;
uniform float exaggeration;
out vec3 world;
out vec3 physical;
out vec2 info;
void main(){
  physical=roofPosition;info=roofInfo;
  world=vec3(roofPosition.x-cameraOrigin.x,roofPosition.y*exaggeration-cameraOrigin.y,roofPosition.z-cameraOrigin.z);
  gl_Position=matrix*vec4(world,1.);
}`,
  fragment: `#version 300 es
precision highp float;
in vec3 world;
in vec3 physical;
in vec2 info;
uniform vec3 eye;
uniform vec4 uCavern;
uniform vec4 uReveal;
uniform vec4 uTownGlow[16]; uniform int uTownGlowCount;
out vec4 color;
float roofHash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float roofNoise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(roofHash(i),roofHash(i+vec2(1.,0.)),f.x),mix(roofHash(i+vec2(0.,1.)),roofHash(i+vec2(1.,1.)),f.x),f.y);}
void main(){
  float past=distance(physical.xz,uReveal.xy)-uReveal.z;
  if(past<0.)discard;
  float dark=uCavern.y,glow=0.;
  for(int k=0;k<16;k++){if(k>=uTownGlowCount)break;vec4 g=uTownGlow[k];vec2 q=(physical.xz-g.xy)/max(g.z,1.);glow+=exp(-dot(q,q)*.45);}
  vec3 c;
  if(eye.y>world.y){
    // Seen from above: the lid is the section fill, with the section band along the cutaway.
    float band=1.-smoothstep(0.,uReveal.w,past),line=1.-smoothstep(.6,1.8,past/max(fwidth(past),.01));
    // The outside of the cave roof: dark stone with a faint relief (the roof's own domes and a grain) under a soft
    // light from above, warmed where the glow of a town below leaks through and towards the cut opening.
    vec3 nrm=normalize(cross(dFdx(world),dFdy(world)));if(nrm.y<0.)nrm=-nrm;
    float grain=roofNoise(physical.xz/61.)*.6+roofNoise(physical.xz/17.)*.4+.25*(roofNoise(physical.xz/5.)-.5);
    float relief=.5+.5*clamp(dot(nrm,normalize(vec3(-.4,.85,-.3)))*1.4-.2,0.,1.);
    vec3 stone=vec3(.15,.142,.152)*(.7+.6*grain)*relief*mix(1.15,.8,dark);
    stone+=vec3(1.,.72,.42)*(.035*min(glow,1.2)+.025*exp(-past/max(uReveal.z*.2,1.)));
    c=mix(stone,vec3(.16,.155,.16)*mix(1.,.7,dark),.75*max(line,band));
  } else {
    // Seen from inside: the vault, dark stone with a faint relief, lit from below by the lanterns.
    float grain=roofNoise(physical.xz/23.)*.6+roofNoise(physical.xz/7.)*.4;
    c=vec3(.22,.21,.225)*(.75+.5*grain)*(vec3(.92,.97,1.05)*mix(.9,.3,dark)*mix(.55,1.,info.y)+vec3(1.,.8,.6)*min(glow,1.4)*mix(.5,1.3,dark));
  }
  vec3 dusk=vec3(.005,.005,.007)+vec3(.075,.048,.026)*min(glow,1.)*mix(.6,1.,dark);
  color=vec4(mix(c,dusk,smoothstep(uCavern.z,uCavern.w,length(world-eye))),1.);
}`,
};
