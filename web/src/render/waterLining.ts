import { contourLevels } from '../../../rust/bridge/renderGeometry';
import type { WaterSurface } from './terrainWater';

/** The shore lines of a copperplate map: lines that follow the coast and open out towards deep water (GroundSpec.waterLining). */
export interface WaterLining {
  ink: string;
  opacity: number;
}

const OCTAVES = 9,
  /** Odd multiples of an octave's gap: the even ones are the lines of the octaves above, so a zoom only adds lines between those already drawn. */
  STEPS = [1, 3, 5] as const;
const lines = new WeakMap<Float32Array, { gap: number; svg: string }[]>();

/** SVG of the lines of a distance field (metres from the shore, positive in water). Each octave carries its gap: the live ink shows it while that gap reads on screen (live/waterInk.ts).
 * A still document keeps the octaves that read at its own `scale` (px per metre). */
export function waterLiningSvg({ distance, n, width, x, y }: Pick<WaterSurface, 'distance' | 'n' | 'width' | 'x' | 'y'>, { ink, opacity }: WaterLining, scale?: number): string {
  let body = lines.get(distance);
  if (body === undefined) {
    const cell = width / n;
    let deepest = 0;
    for (const d of distance) if (d > deepest) deepest = d;
    const wanted = Array.from({ length: OCTAVES }, (_, o) => 0.75 * cell * 2 ** o)
        .flatMap(gap => STEPS.map(step => ({ gap, step, level: gap * step })))
        .filter(line => line.level < deepest),
      drawn = contourLevels(
        distance,
        n,
        n,
        wanted.map(line => line.level),
        cell,
        x + 0.5 * cell,
        y + 0.5 * cell,
      );
    body = wanted.flatMap(({ gap, step }, i) => {
      const d = drawn[i]
        .filter(path => path.pts.length > 2)
        .map(path => `M${path.pts.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join('L')}${path.closed ? 'Z' : ''}`)
        .join('');
      return d ? { gap, svg: `<path d="${d}" fill="none" stroke-opacity="${(1 - 0.12 * step).toFixed(2)}" stroke-linejoin="round" vector-effect="non-scaling-stroke" data-line="lining" data-course="${gap.toFixed(2)}"/>` } : [];
    });
    lines.set(distance, body);
  }
  const shown = body.filter(({ gap }) => scale === undefined || (gap * scale > 3 && gap * scale < 30));
  return shown.length ? `<g class="water-lining" data-layer="lining" stroke="${ink}" stroke-width="0.75" opacity="${opacity}">${shown.map(line => line.svg).join('')}</g>` : '';
}
