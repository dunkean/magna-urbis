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
      level = broad + 0.45 * mid + 0.1 * tussock,
      channel = broad - 0.3 * mid;
    pool = Math.max(smoothstep(0.43, 0.51, level), 0.85 * 2 ** (-1100 * channel * channel));
    bank = Math.max(smoothstep(0.13, 0.43, level), 2 ** (-65 * channel * channel));
  }
  return { grass: smoothstep(-0.74, 0.82, clump), tuft: smoothstep(0.12, 0.86, clump), bloom: smoothstep(0.08, 0.94, tussock), pool, bank };
}

/** Exact binary fractions in shape.y, between stones (2) and ledges (4).
 * No additional attributes or draws. A plain blade is still class 3. */
export const TUFT = { grazed: 2.625, shrub: 2.75, sedge: 2.875, plain: 3, meadow: 3.125, crop: 3.25, rush: 3.375 } as const;
