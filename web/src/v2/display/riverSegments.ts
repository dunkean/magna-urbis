import { hydrologySegments } from '../../../../rust/bridge/hydrologyRender';
import type { TerrainData } from '../../../../rust/bridge/terrain';
import type { River } from '../../gen/types';
import { riverSegments, type WaterDisplay } from '../../ui/vectorWaterRender';

const INK = '#285e62';
const [red, green, blue] = [1, 3, 5].map(i => parseInt(INK.slice(i, i + 2), 16) / 255);

/** Source precedence and nine-float capsules shared by the ground and street masks.
 * The display owns the width and colour policy. Only the material pass collects
 * mouth fans, which must stay separate from the channels used to clip streets. */
export function terrainRiverSegments(terrain: Pick<TerrainData, 'water' | 'hydrology'>, saved: readonly River[], display: WaterDisplay, mouths?: number[]): Float32Array | undefined {
  if (terrain.water) return riverSegments(terrain.water, display, mouths);
  if (terrain.hydrology) return hydrologySegments(terrain.hydrology, INK);
  if (!saved.length) return undefined;

  // Saved paths and measured widths are already in local map metres. A moat
  // can take in a course partway through a segment, including its taper.
  const segments: number[] = [];
  for (const { path, width } of saved) {
    const cut = display.cut?.(path.flatMap(({ x, y }) => [x, y]));
    const end = cut?.segment ?? path.length - 2;
    for (let i = 0; i <= end; i++) {
      const a = path[i],
        b = path[i + 1],
        endWidth = width[i + 1] ?? width[i] ?? 0,
        startWidth = width[i] ?? endWidth,
        t = i === cut?.segment ? cut.t : 1;
      if (t <= 0) break;
      segments.push(a.x, a.y, a.x + t * (b.x - a.x), a.y + t * (b.y - a.y), startWidth, startWidth + t * (endWidth - startWidth), red, green, blue);
    }
  }
  return Float32Array.from(segments);
}
