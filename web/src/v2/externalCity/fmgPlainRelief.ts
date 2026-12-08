import type { TerrainModification } from '../../../../rust/bridge/terrainModification';
import { Rng } from '../../gen/core/rng';
import { Noise2D } from '../../gen/core/noise';
import { coastTraceLineDistance, rasterizeCoastTrace, type CoastTrace } from '../coastTrace';

/** Gentle, physical lowland relief in metres. Broad knolls and shallow undulations give the local
 * river and road solvers meaningful ground; the seed is shared by the script import and preview. */
export function fmgPlainRelief(seed: string, width: number, coast?: CoastTrace): TerrainModification {
  const resolution = 64, rng = new Rng('fmg-plain-relief-v1:' + seed);
  const noise = new Noise2D(rng.fork('undulations'));
  const wavelength = Math.max(220, Math.min(750, width * rng.range(0.10, 0.19)));
  const knolls = Array.from({ length: rng.int(4, 7) }, (_, i) => ({
    x: width * rng.range(i ? 0.08 : 0.35, i ? 0.92 : 0.65),
    y: width * rng.range(i ? 0.08 : 0.35, i ? 0.92 : 0.65),
    radius: Math.max(160, Math.min(650, width * rng.range(0.07, 0.16))),
    height: rng.range(7, 22),
  }));
  const sea = coast && rasterizeCoastTrace(coast, resolution);
  const delta = Array.from({ length: resolution ** 2 }, (_, i) => {
    if (sea?.[i]) return 0;
    const x = (i % resolution + 0.5) * width / resolution, y = (Math.floor(i / resolution) + 0.5) * width / resolution;
    const small = Math.max(0, 1 + 0.7 * noise.noise(x / wavelength, y / wavelength) + 0.3 * noise.noise(x / (wavelength * 0.43), y / (wavelength * 0.43)));
    const value = 2 * small + knolls.reduce((sum, k) => sum + k.height * Math.exp(-((x - k.x) ** 2 + (y - k.y) ** 2) / (2 * k.radius ** 2)), 0);
    // Keep ports and the measured shoreline intact, including a buffer for coastal erosion.
    const distance = coast && Math.min(...coast.lines.map(line => coastTraceLineDistance(line, x / width, y / width))) * width;
    const fade = distance === undefined ? 1 : Math.max(0, Math.min(1, (distance - 100) / 180));
    const smooth = fade * fade * (3 - 2 * fade);
    return Math.round(24 * (1 - Math.exp(-value / 24)) * smooth * 1000) / 1000;
  });
  return { version: 1, resolution, width, delta };
}
