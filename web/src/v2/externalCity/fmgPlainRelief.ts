import type { TerrainModification } from '../../../../rust/bridge/terrainModification';
import { Rng } from '../../gen/core/rng';
import { Noise2D } from '../../gen/core/noise';
import { coastTraceLineDistance, rasterizeCoastTrace, type CoastTrace } from '../coastTrace';

/** Local landforms in metres, shared by the studio and the FMG preview. */
export function fmgPlainRelief(seed: string, width: number, coast?: CoastTrace, townSpan = 0): TerrainModification {
  const resolution = 64,
    rng = new Rng('fmg-plain-relief-v1:' + seed);
  const noise = new Noise2D(rng.fork('undulations'));
  const wavelength = Math.max(220, Math.min(750, width * rng.range(0.1, 0.19)));
  const knolls = Array.from({ length: rng.int(4, 7) }, (_, i) => ({ x: width * rng.range(i ? 0.08 : 0.35, i ? 0.92 : 0.65), y: width * rng.range(i ? 0.08 : 0.35, i ? 0.92 : 0.65), radius: Math.max(160, Math.min(650, width * rng.range(0.07, 0.16))), height: rng.range(7, 22) }));
  const landform = rng.fork('town-landform'),
    form = townSpan > 0 ? landform.pick(['plain', 'hillside', 'corridor', 'ridge-foot', 'saddle'] as const) : 'plain',
    angle = landform.range(0, 2 * Math.PI),
    span = townSpan * landform.range(0.92, 1.12),
    // At village-to-town scale a full hillside can split the burg's only buildable shelf.
    rise = span * Math.min(1, span / 410) * landform.range(0.18, 0.25),
    cos = Math.cos(angle),
    sin = Math.sin(angle);
  const hill = (along: number, across: number, length: number, breadth: number) => Math.exp(-0.5 * ((along / length) ** 2 + (across / breadth) ** 2));
  const townRelief = (x: number, y: number) => {
    if (form === 'plain') return 0;
    const dx = (x - width / 2) / span,
      dy = (y - width / 2) / span,
      along = dx * cos + dy * sin,
      across = -dx * sin + dy * cos;
    switch (form) {
      case 'hillside':
        return rise * hill(along, across - 0.85, 1.65, 0.53);
      case 'corridor':
        return rise * (hill(along - 0.25, across - 0.8, 1.6, 0.45) + 0.8 * hill(along + 0.35, across + 0.92, 1.35, 0.5));
      case 'ridge-foot':
        return rise * hill(along - 0.65, across - 0.68 - 0.28 * along, 1.15, 0.37);
      case 'saddle':
        return rise * (hill(along - 0.3, across - 0.78, 0.7, 0.48) + hill(along + 0.25, across + 0.84, 0.65, 0.49));
    }
  };
  const sea = coast && rasterizeCoastTrace(coast, resolution);
  const delta = Array.from({ length: resolution ** 2 }, (_, i) => {
    if (sea?.[i]) return 0;
    const x = (((i % resolution) + 0.5) * width) / resolution,
      y = ((Math.floor(i / resolution) + 0.5) * width) / resolution;
    const small = Math.max(0, 1 + 0.7 * noise.noise(x / wavelength, y / wavelength) + 0.3 * noise.noise(x / (wavelength * 0.43), y / (wavelength * 0.43)));
    const value = 2 * small + knolls.reduce((sum, k) => sum + k.height * Math.exp(-((x - k.x) ** 2 + (y - k.y) ** 2) / (2 * k.radius ** 2)), 0);
    // Keep ports and the measured shoreline intact, including a buffer for coastal erosion.
    const distance = coast && Math.min(...coast.lines.map(line => coastTraceLineDistance(line, x / width, y / width))) * width;
    const fade = distance === undefined ? 1 : Math.max(0, Math.min(1, (distance - 100) / 180));
    const smooth = fade * fade * (3 - 2 * fade);
    return Math.round((24 * (1 - Math.exp(-value / 24)) + townRelief(x, y)) * smooth * 1000) / 1000;
  });
  return { version: 1, resolution, width, delta };
}
