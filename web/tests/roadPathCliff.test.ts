import { expect, test } from 'vitest';
import { traceRoad } from '../src/v2/roadPath';
import type { RoadConfig, SettlementRaster } from '../../rust/bridge/settlements';

const roads = { maxGrade: 0.1, gradeWeight: 1, crossingCost: 1, sharing: 0, wobble: 1, culture: 'european' } as unknown as RoadConfig;

/** A plateau 60 m above a plain, behind a rock face two cells wide; it eases to a gentle ramp towards the south end only. */
function plateau(n: number, width: number): SettlementRaster {
  const height = new Float32Array(n * n);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const run = 2 + 0.4 * n * Math.max(0, Math.min(1, (y / n - 0.7) / 0.15));
      height[y * n + x] = 60 * Math.max(0, Math.min(1, (x - 0.5 * n + run / 2) / run));
    }
  return { n, width, height, water: new Uint8Array(n * n), riverWidth: new Float32Array(n * n), waterLevel: new Float32Array(n * n) } as unknown as SettlementRaster;
}

test.each([
  [200, 4000],
  [1024, 20480],
])('a road goes round a cliff (%i cells)', (n, width) => {
  const raster = plateau(n, width),
    step = width / n,
    { path } = traceRoad(
      raster,
      roads,
      'local',
      [
        { x: 0.3 * width, y: 0.5 * width },
        { x: 0.7 * width, y: 0.5 * width },
      ],
      [],
      [],
    );
  const at = (x: number, y: number): number => raster.height[Math.floor(y / step) * n + Math.floor(x / step)];
  let steepest = 0;
  for (let i = 1; i < path.length; i++) {
    const [a, b] = [path[i - 1], path[i]],
      count = Math.max(1, Math.round(Math.hypot(b.x - a.x, b.y - a.y) / step));
    for (let k = 1; k <= count; k++) {
      const p = (t: number) => at(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);
      steepest = Math.max(steepest, Math.abs(p(k / count) - p((k - 1) / count)) / step);
    }
  }
  expect(steepest).toBeLessThan(0.6);
});
