/** Shared, flat-shaded trunks of the town grove, whose crowns stand in the tree layer. Positions in the template are ring direction,
 * radius and height. The root flare and lean are restored from the tree's instance, as in the original tree mesh. */
type RingPoint = [number, number, number, number];
export const GROVE_BLOCK = 256;
export const GROVE_STRIDE = 12;
export const GROVE_TEMPLATE_STRIDE = 16;
export const GROVE_TRUNK_COLOR = 0x4b3c2a;
const GROVE_TRUNK_LEVELS = [
  [1.6, 0],
  [1.05, 0.15],
  [0.85, 0.65],
  [0.6, 1.05],
] as const;
export interface GroveBlock {
  origin: [number, number];
  bounds: [number, number, number, number, number, number];
  /** Three vec4 values per instance: local x/y, altitude, seat; radius, height, lean x/y;
   * cosine/sine of the root phase, packed RGB, unused. */
  trunks: Float32Array;
}

export interface GroveInstances {
  light: boolean;
  blocks: GroveBlock[];
}

export interface GroveTemplate {
  vertices: Float32Array;
  indices: Uint16Array;
}

/** One template for each detail level, shared by every town. Each triangle vertex also carries the
 * first three points of its face, so a sheared, flared trunk keeps the correct flat normal over both triangles. */
export function groveTemplate(light: boolean): GroveTemplate {
  return (TEMPLATES[Number(light)] ??= makeTemplate(light));
}

function makeTemplate(light: boolean): GroveTemplate {
  const n = light ? 5 : 7;
  const rings = GROVE_TRUNK_LEVELS.map(([r, h]) =>
    Array.from({ length: n }, (_, i): RingPoint => {
      const a = (i / n) * Math.PI * 2;
      return [Math.cos(a), Math.sin(a), r, h];
    }),
  );
  const data: number[] = [],
    indices: number[] = [];
  const face = (points: RingPoint[]): void => {
    const [a, b, c] = points;
    const first = data.length / GROVE_TEMPLATE_STRIDE;
    for (const p of points) data.push(...p, ...a, ...b, ...c);
    for (let i = 1; i + 1 < points.length; i++) indices.push(first, first + i, first + i + 1);
  };
  for (let k = 1; k < rings.length; k++)
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      face([rings[k - 1][i], rings[k - 1][j], rings[k][j], rings[k][i]]);
    }
  return { vertices: Float32Array.from(data), indices: Uint16Array.from(indices) };
}

const TEMPLATES: GroveTemplate[] = [];

/** Template vertex attributes followed by instanced origin/seating, scale/shear and root phase/colour. */
export const GROVE_INSTANCE_GLSL = `
layout(location=0) in vec4 aPoint;
layout(location=1) in vec4 aFaceA;
layout(location=2) in vec4 aFaceB;
layout(location=3) in vec4 aFaceC;
layout(location=5) in vec4 aSeat;
layout(location=6) in vec4 aScale;
layout(location=7) in vec4 aRootColor;
vec3 groveLocal(vec4 p){
  float c=p.x,s=p.y;
  float root=p.w==0.?1.+.35*((4.*c*c*c-3.*c)*aRootColor.x-(3.*s-4.*s*s*s)*aRootColor.y):1.;
  vec2 xy=p.xy*(p.z*aScale.x*root)+aScale.zw*p.w;
  return vec3(xy,p.w*aScale.y);
}
vec3 groveNormal(){
  vec3 a=groveLocal(aFaceA);
  return normalize(cross(groveLocal(aFaceB)-a,groveLocal(aFaceC)-a)).xzy;
}
vec3 groveColor(){
  int rgb=int(aRootColor.z);
  return vec3(ivec3((rgb>>16)&255,(rgb>>8)&255,rgb&255))/255.;
}`;
