import { forestHash } from '../../../../rust/bridge/terrainForest';
import { smoothstep } from '../util';

/** Noise.glsl planeNoise(...).x, also surf() at z=0. Only the four
 * gradients on the map plane contribute. No allocations per corner. */
function corner(x: number, y: number, dx: number, dy: number, salt: number): number {
  const h = forestHash(x, y, 0, salt);
  return ((h & 1023) / 511.5 - 1) * dx + (((h >>> 10) & 1023) / 511.5 - 1) * dy;
}

function plane(px: number, py: number, salt: number): number {
  const ix = Math.floor(px),
    iy = Math.floor(py),
    x = px - ix,
    y = py - iy;
  const u = x * x * x * (x * (x * 6 - 15) + 10),
    v = y * y * y * (y * (y * 6 - 15) + 10);
  const a = corner(ix, iy, x, y, salt),
    b = corner(ix + 1, iy, x - 1, y, salt),
    c = corner(ix, iy + 1, x, y - 1, salt),
    d = corner(ix + 1, iy + 1, x - 1, y - 1, salt);
  return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 5.25;
}

/** Fully resolved landSite.glsl grove and crag, evaluated only at patch
 * corners (the shortest wavelength is 87.5 m). The result is the factor
 * multiplying c*(1-c) in noise.glsl cover(..., c, .35). */
export function rockPatternAt(x: number, y: number, seed: number): number {
  function tone(scale: number, salt: number): number {
    let value = 0;
    for (let k = 0; k < 4; k++) {
      value += plane(x / scale, y / scale, salt + k * 0x9e37) / (1 << k);
      scale *= 0.5;
    }
    return value / Math.sqrt(1 + 1 / 4 + 1 / 16 + 1 / 64);
  }
  const pattern = 0.75 * tone(700, seed + 4) + 0.25 * tone(4800, seed + 3);
  return (0.35 * pattern) / Math.sqrt(1 + pattern * pattern);
}

/** Small deposits with a dense core and a loose skirt. Rotated world
 * cells, unrelated to the 8 m upload grid. Each group fits its own cell. */
export function gravelAt(x: number, y: number, seed: number, deposit: 'rare' | 'bank' | 'scree' = 'scree'): number {
  const u = (0.8 * x + 0.6 * y) / 3.6,
    v = (0.8 * y - 0.6 * x) / 3.6;
  const i = Math.floor(u), j = Math.floor(v);
  const h = forestHash(i, j, 735, seed);
  // Away from water or exposed rock one 3.6 m cell in 64 keeps a pocket (~830 m²).
  if ((h >>> 24) < (deposit === 'rare' ? 252 : 52)) return 0;
  const dx = u - i - 0.3 - (h & 255) * (0.4 / 255);
  const dy = v - j - 0.3 - ((h >>> 8) & 255) * (0.4 / 255);
  const radius = (deposit === 'bank' ? 1.9 : 1) * (0.21 + ((h >>> 16) & 255) * (0.09 / 255));
  return 1 - smoothstep(0.13, 1, (dx * dx + dy * dy) / (radius * radius));
}

/** The resolved masks in occupation.glsl (swardAt and marshClass). The
 * ground material filters out the short wavelengths as it recedes. Extra
 * tufts only draw close enough to use the full, unfiltered signal. */
export function swardAt(x: number, y: number, seed: number, marsh: boolean) {
  const wind = plane((0.8 * x - 0.6 * y) / 4.2, (0.6 * x + 0.8 * y) / 9.4, seed + 1121);
  const mid = plane(x / 13, y / 13, seed + 1062);
  const tussock = plane(x / 2.1, y / 2.1, seed + 1063);
  const clump = 0.68 * wind + 0.38 * mid + 0.29 * tussock;
  let pool = 0,
    bank = 0;
  if (marsh) {
    const broad = plane(x / 41, y / 41, seed + 1061),
      level = broad + 0.39 * mid + 0.072 * tussock,
      channel = broad - 0.29 * mid;
    pool = Math.max(smoothstep(0.55, 0.63, level), 0.92 * 2 ** (-540 * channel * channel));
    bank = Math.max(1 - smoothstep(0.06, 0.32, Math.abs(0.59 - level)), 1 - smoothstep(0.04, 0.24, Math.abs(channel)));
  }
  return { grass: smoothstep(-0.74, 0.82, clump), tuft: smoothstep(0.12, 0.86, clump), bloom: smoothstep(0.08, 0.94, tussock), pool, bank };
}

/** Exact binary fractions in shape.y, between stones (2) and ledges (4).
 * No additional attributes or draws. A plain blade is still class 3. */
export const TUFT = { grazed: 2.625, shrub: 2.75, sedge: 2.875, plain: 3, meadow: 3.125, crop: 3.25, rush: 3.375 } as const;
