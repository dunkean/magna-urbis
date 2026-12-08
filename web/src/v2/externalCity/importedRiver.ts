import { sampleGrid } from '../../gen/core/grid';
import type { TerrainData } from '../../../../rust/bridge/terrain';
import { channelArea, type RiverLine } from '../../ui/riverVectors';
import type { ImportedRiver } from './fmgNetworkRecipe';
import type { ExecutionRuntime } from '../../ui/executionProfile';
import { riverValleyGuides } from './riverValleyGuides';

/** Use the physical meander simulation on broad local valleys. FMG supplies the boundary bearings and topology;
 * the burg retains its source bank while its contact can follow the local flow. */
export async function naturalizeImportedRiver(data: TerrainData, trace: ImportedRiver, seed: string, runtime?: ExecutionRuntime): Promise<ImportedRiver> {
  const { shapeRiverGuides } = await import('../../../../rust/bridge/waterNative');
  const courses: (Pick<ImportedRiver, 'points' | 'width' | 'headwater'> & { host?: number })[] = [trace, ...(trace.branches ?? [])];
  const guides = courses.map(course => {
    const points = course.points.map(([x, y]): [number, number] => [x, y]);
    let best = Infinity,
      at = -1,
      point: [number, number] | undefined;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1],
        b = points[i],
        dx = b[0] - a[0],
        dy = b[1] - a[1];
      const length = dx * dx + dy * dy;
      const t = length ? Math.max(0, Math.min(1, ((0.5 - a[0]) * dx + (0.5 - a[1]) * dy) / length)) : 0;
      const q: [number, number] = [a[0] + t * dx, a[1] + t * dy];
      const gap = Math.hypot(q[0] - 0.5, q[1] - 0.5);
      if (gap < best) {
        best = gap;
        at = i;
        point = q;
      }
    }
    const anchors: number[] = [];
    if (point && at > 0 && best < 0.2) {
      const distance = (a: [number, number], b: [number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (distance(points[at - 1], point) < 1e-8) at--;
      else if (distance(points[at], point) >= 1e-8) points.splice(at, 0, point);
      if (at > 0 && at + 1 < points.length) anchors.push(at);
    }
    const radius = Math.min(course.width / 2 + Math.min(12, data.width / data.resolution), best * data.width * 0.85);
    return { points, width: course.width, ...(course.host !== undefined ? { host: course.host } : {}), ...(course.headwater ? { headwater: true } : {}), ...(anchors.length ? { anchors, avoid: [{ point: [0.5, 0.5] as [number, number], radius }] } : {}) };
  });
  const shaped = await shapeRiverGuides(data.height, data.resolution, data.width, riverValleyGuides(guides, data.width), seed, runtime);
  const [main, ...branches] = shaped;
  return {
    points: main.points,
    width: main.width,
    ...(main.headwater ? { headwater: true } : {}),
    ...(branches.length ? { branches: branches.map(({ points, width, host, headwater }) => ({ points, width, ...(host !== undefined ? { host } : {}), ...(headwater ? { headwater: true } : {}) })) } : {}),
  };
}

/** Put the imported channel in the native water product before projection, so roads, bridges and town sites
 * see the same river as the renderer. The generated relief, lakes and ocean remain the source of their own layers. */
export function withImportedRiver(data: TerrainData, trace: ImportedRiver): TerrainData {
  const water = data.water;
  if (!water) throw new Error('The imported river needs vector hydrology.');
  const width = data.width,
    cell = width / data.resolution;
  const ground = { w: data.resolution, h: data.resolution, cell, data: data.height };
  const hydro = water.hydro;
  const oceanCell = (x: number, y: number): number | undefined => {
    if (!hydro) return;
    const index = (m: number) => Math.min(hydro.n - 1, Math.max(0, Math.floor((m / hydro.width) * hydro.n)));
    const at = index(y) * hydro.n + index(x);
    if (hydro.sea[at]) return at;
  };
  let total = 0;
  // The main river is stream 1, branch k stream k + 2; a branch joins its host at its last vertex.
  const course = (river: Pick<ImportedRiver, 'points' | 'width' | 'headwater'>, id: number, joins: number): RiverLine => {
    const points: number[] = [],
      level: number[] = [],
      area: number[] = [];
    let length = 0;
    let hasLand = false;
    let outlet: number | undefined;
    const add = (x: number, y: number, distance: number) => {
      points.push(x, y);
      level.push(Math.max(0, sampleGrid(ground, x, y) + 0.02));
      const growth = river.headwater ? Math.min(1, distance / Math.min(300, width * 0.16)) : 1;
      area.push(channelArea(2 + (river.width - 2) * growth, water.widthScale ?? 1));
      if (joins < 0 && hydro) {
        outlet = oceanCell(x, y);
        hasLand ||= outlet === undefined;
      }
    };
    const [sx, sy] = river.points[0];
    add(sx * width, sy * width, 0);
    for (let i = 1; i < river.points.length && !(hasLand && outlet !== undefined); i++) {
      const a = river.points[i - 1],
        b = river.points[i],
        dx = (b[0] - a[0]) * width,
        dy = (b[1] - a[1]) * width;
      const metres = Math.hypot(dx, dy);
      if (!metres) continue;
      const count = Math.max(1, Math.ceil(metres / Math.min(cell, 25)));
      for (let j = 1; j <= count; j++) {
        const distance = (metres * j) / count;
        const end = j === count;
        add(end ? b[0] * width : a[0] * width + (dx * j) / count, end ? b[1] * width : a[1] * width + (dy * j) / count, length + distance);
        // The vector renderer uses this terminal ocean cell to locate the visible shoreline and draw the mouth.
        if ((hasLand && outlet !== undefined) || end) {
          length += distance;
          break;
        }
      }
    }
    total += length;
    // The imported course is authoritative: its surface only falls downstream, whatever the generated relief does.
    for (let i = 1; i < level.length; i++) level[i] = Math.min(level[i], level[i - 1]);
    const kind = level.map(() => 0);
    if (joins >= 0) kind[kind.length - 1] = 2;
    return { id, joins, ...(outlet !== undefined && { outlet }), points, level, area, kind };
  };
  const rivers = [course(trace, 1, -1), ...(trace.branches ?? []).map((branch, k) => course(branch, k + 2, branch.host === undefined ? -1 : branch.host + 1))];
  // A tributary meets its host's surface at the confluence and never falls below it upstream.
  for (const line of rivers.slice(1)) {
    const host = rivers[(line.joins ?? 0) - 1];
    if (!host) continue;
    const n = line.level.length,
      x = line.points[2 * n - 2],
      y = line.points[2 * n - 1];
    let best = Infinity,
      surface = line.level[n - 1];
    for (let i = 0; i < host.level.length; i++) {
      const d = (host.points[2 * i] - x) ** 2 + (host.points[2 * i + 1] - y) ** 2;
      if (d < best) {
        best = d;
        surface = host.level[i];
        if (d === 0) break;
      }
    }
    for (let i = 0; i < n; i++) line.level[i] = Math.max(line.level[i], surface);
    line.level[n - 1] = surface;
  }
  return { ...data, water: { ...water, editedNetwork: true, rivers: { rivers, widthScale: water.widthScale, oxbows: [], braids: [], distributaries: [], lengthKm: total / 1000, meanderRuns: 0, meanderKm: 0, braidedKm: 0, avulsions: 0, deltas: 0, ms: 0 } } };
}
