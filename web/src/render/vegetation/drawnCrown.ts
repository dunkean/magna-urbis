/** The leafy crowns of the drawn styles (drawnCrown.glsl): which specimens have one, its proportions, and the same crown seen from
 * above for the sheet's Canvas symbols. */
import { VEGETATION_COUNT, vegetationFamilyOf, type VegetationFamily } from '../ground/modules/vegetationAtlas';
import { smoothstep } from '../util';
import body from './drawnCrown.glsl?raw';

/** Height over the crown radius, and the share of it under the crown. */
const FORMS = [
  { height: 2.25, foot: 0.24 }, // round
  { height: 3.3, foot: 0.1 }, // spire
  { height: 2.25, foot: 0.52 }, // parasol
  { height: 1.5, foot: 0 }, // low
  { height: 2.9, foot: 0.28 }, // tall
  { height: 5.2, foot: 0.06 }, // column
] as const;
const ROUND = 0,
  SPIRE = 1,
  PARASOL = 2,
  LOW = 3,
  TALL = 4,
  COLUMN = 5;
/** Palms, bare trees, succulents and grasses are all branch and blade: they keep their drawings. */
const SHAPES: Partial<Record<VegetationFamily, number>> = {
  broadleaf: ROUND,
  conifer: SPIRE,
  savanna: PARASOL,
  shrub: LOW,
  orchard: ROUND,
  stonePine: PARASOL,
  olive: ROUND,
  holmOak: ROUND,
  cypress: COLUMN,
  birch: TALL,
  jungle: TALL,
  mangrove: ROUND,
  willow: ROUND,
  thorn: LOW,
  dwarf: LOW,
};
/** The shape of a specimen, -1 for those that keep their drawing. */
export const crownShape = (id: number): number => SHAPES[vegetationFamilyOf(id)] ?? -1;
/** Towards the light of the sheets, in the northwest. */
const SUN = [-0.44, -0.586, 0.68] as const;
const CROWN_SEEDS = 256;
/** The crown's own number, carried by the instance as its jitter (radians, paintedTreePlacement.ts). */
export const crownJitter = (seed: number): number => ((seed & (CROWN_SEEDS - 1)) / CROWN_SEEDS) * 2 * Math.PI;

const halfHeight = (shape: number): number => 0.5 * FORMS[shape].height * (1 - FORMS[shape].foot);
const words = Array.from({ length: Math.ceil(VEGETATION_COUNT / 8) }, (_, w) => Array.from({ length: 8 }, (_, k) => (w * 8 + k < VEGETATION_COUNT ? crownShape(w * 8 + k) + 1 : 0)).reduce((sum, shape, k) => sum + shape * 16 ** k, 0) + 'u');
const number = (v: number): string => (Number.isInteger(v) ? v.toFixed(1) : String(v));
export const DRAWN_CROWN_GLSL = `
const vec3 DRAWN_SUN = vec3(${SUN.map(number).join(', ')});
int drawnShape(int id) {
  const uint SHAPES[${words.length}] = uint[${words.length}](${words.join(', ')});
  return int((SHAPES[id >> 3] >> uint((id & 7) * 4)) & 15u) - 1;
}
// Height of the crown's middle over the foot, and half its height.
vec2 drawnForm(int shape) {
  ${FORMS.map((f, i) => `${i < FORMS.length - 1 ? `if (shape == ${i}) ` : ''}return vec2(${number(f.height * f.foot + halfHeight(i))}, ${number(halfHeight(i))});`).join('\n  ')}
}
${body}`;
/** The same for a program outside the ground bake, which has no `uLoopZero` of its own (never set: 0). */
export const DRAWN_CROWN_ALONE = `uniform highp int uLoopZero;${DRAWN_CROWN_GLSL}`;

const hash = (a: number, b: number): number => {
  let h = Math.imul(a, 0x9e3779b9) ^ Math.imul(b, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 15), 0xc2b2ae35);
  return (h ^ (h >>> 13)) >>> 0;
};
const share = (h: number, shift = 0): number => ((h >>> shift) & 1023) / 1023;
const MASSES = [...body.match(/DRAWN_MASS\[8\] = [^;]+/)![0].matchAll(/vec4\((-?[\d.]+), (-?[\d.]+), (-?[\d.]+), (-?[\d.]+)\)/g)].map(m => m.slice(1).map(Number));
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
function noise(x: number, y: number, seed: number): number {
  const i = Math.floor(x),
    j = Math.floor(y),
    u = smoothstep(0, 1, x - i),
    v = smoothstep(0, 1, y - j),
    a = i + 911 * j + 7919 * seed;
  return mix(mix(share(hash(a, 31)), share(hash(a + 1, 31)), u), mix(share(hash(a + 911, 31)), share(hash(a + 912, 31)), u), v) - 0.5;
}
type Rgb = readonly [number, number, number];
const blend = (a: Rgb, b: Rgb, t: number): Rgb => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];

/** drawnCrown.glsl drawnShadow and drawnWash on a sheet. */
export const drawnShadow = (engraved: boolean): readonly [number, number, number] => (engraved ? [0.15, 0.2, 0.24] : [0.252, 0.336, 0.26]);
export const drawnWash = (leaf: Rgb, ink: Rgb): Rgb => blend(leaf, ink, 0.3);

/** What the pen lays on each pixel of a round crown, before its colours: one drawing serves every tone of the sheet. */
export interface CrownPlan {
  side: number;
  /** Per pixel: cover, shade, light, pen stroke, upward facing. */
  data: Float32Array;
}
/** drawnCrown.glsl crownPlan on paper, `side` pixels wide for `span` crown radii; `radius` in metres. */
export function crownPlan(seed: number, side: number, span: number, radius: number, engraved: boolean): CrownPlan {
  const data = new Float32Array(side * side * 5),
    pixel = span / side,
    size = 1 / pixel,
    tall = halfHeight(ROUND),
    turn = 2 * Math.PI * share(hash(seed, 97)),
    cs = Math.cos(turn),
    sn = Math.sin(turn),
    masses = MASSES.map(([x, y, z, w], i) => {
      const h = hash(seed, i),
        r = [share(h), share(h, 10), share(h, 20)];
      x += 0.12 * (r[0] - 0.5);
      y += 0.12 * (r[1] - 0.5);
      w = Math.min(w * (1 + 0.22 * (r[1] - 0.5)), 1.03 - Math.hypot(x, y));
      return { x, y, z: tall * Math.min(1 - w, Math.max(-1 + w, z + 0.18 * (r[2] - 0.5))), w, phase: r.map(v => 2 * Math.PI * v) };
    }),
    spacing = 0.16 * 2 ** Math.ceil(Math.log2(Math.max(pixel * radius * (engraved ? 4.2 : 6), 0.05) / 0.16)),
    fine = (pixel * radius) / spacing;
  for (let row = 0; row < side; row++)
    for (let column = 0; column < side; column++) {
      const wx = (column + 0.5) * pixel - span / 2,
        wy = (row + 0.5) * pixel - span / 2,
        x = cs * wx - sn * wy,
        y = sn * wx + cs * wy;
      let cover = 0,
        z = -Infinity,
        rim = 0,
        nx = 0,
        ny = 0,
        nz = 1;
      for (const m of masses) {
        const qx = x - m.x,
          qy = y - m.y,
          e = Math.sqrt(qx * qx + qy * qy);
        // Past the widest its edge can be.
        if (e > 1.14 * m.w + pixel) continue;
        const ux = qx / Math.max(e, 1e-4),
          uy = qy / Math.max(e, 1e-4),
          edge = m.w * (1 + 0.045 * Math.sin(9 * ux + m.phase[0]) + 0.045 * Math.sin(10 * uy + m.phase[1]) + 0.045 * Math.sin(m.phase[2])),
          inside = (edge - e) / pixel;
        cover = Math.max(cover, Math.min(1, Math.max(0, inside + 0.5)));
        if (inside <= -0.5) continue;
        const up = Math.sqrt(Math.max(0, edge * edge - e * e)),
          top = m.z + up * tall;
        if (top <= z) continue;
        z = top;
        rim = inside;
        const length = Math.sqrt(qx * qx + qy * qy + (up / tall) ** 2) || 1;
        nx = qx / length;
        ny = qy / length;
        nz = up / tall / length;
      }
      if (!cover) continue;
      const lit = (cs * nx + sn * ny) * SUN[0] + (cs * ny - sn * nx) * SUN[1] + nz * SUN[2],
        grain = noise((x + 0.62 * z) * 4.5, (y - 0.41 * z) * 4.5, seed),
        tone = lit + (0.16 * z) / tall + 0.34 * grain,
        shade = 1 - smoothstep(0.04, 0.16, tone),
        dark = engraved ? 1 - smoothstep(-0.35, 0.55, lit) : shade,
        width = 0.5 * (0.16 + 0.5 * dark),
        line = (radius * (0.8 * z + 0.62 * x - 0.35 * y)) / spacing + 0.35 * grain,
        hatch = dark < 0.04 ? 0 : (engraved ? 0.85 : 0.42) * (1 - smoothstep(width - 0.2 * fine, width + fine, Math.abs(line - Math.floor(line) - 0.5))) * Math.min(1, 2 * dark) * smoothstep(3, 9, size);
      data.set([cover, shade, smoothstep(engraved ? 0.72 : 0.58, engraved ? 0.8 : 0.66, tone), Math.max(hatch, mix(0.5, 0.9, smoothstep(8, 24, size)) * (1 - smoothstep(0.7, 1.9, rim)) * smoothstep(2, 6, size)), nz], (row * side + column) * 5);
    }
  return { side, data };
}
/** Lays a plan in its colours into straight RGBA bytes. Colours 0..1; `snow`: its colour and share. */
export function paintCrownPlan({ side, data }: CrownPlan, out: Uint8ClampedArray, leaf: Rgb, ink: Rgb, sheet: Rgb, snow: readonly [number, number, number, number], engraved: boolean): void {
  const body = blend(leaf, sheet, engraved ? 0.34 : 0),
    shaded = blend(leaf, ink, engraved ? 0.18 : 0.34),
    light = blend(sheet, leaf, engraved ? 0.35 : 0.42);
  for (let i = 0; i < side * side; i++) {
    const cover = data[i * 5];
    if (!cover) continue;
    const shade = data[i * 5 + 1] * (engraved ? 0.55 : 0.8),
      lit = 0.7 * data[i * 5 + 2],
      stroke = data[i * 5 + 3],
      covered = snow[3] && 0.7 * snow[3] * smoothstep(0.2, 0.6, data[i * 5 + 4]) * (1 - stroke);
    for (let k = 0; k < 3; k++) {
      let c = mix(mix(body[k], shaded[k], shade), light[k], lit);
      if (engraved) c = mix(c, sheet[k], 0.165);
      out[i * 4 + k] = 255 * mix(mix(c, ink[k], stroke), snow[k], covered);
    }
    out[i * 4 + 3] = 255 * cover;
  }
}
