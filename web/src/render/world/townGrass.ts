import type { Point, Shape } from '../../../../rust/bridge/urban';
import type { Box, CityScene } from '../city/model/contract';
import { courtFinish } from '../city/courtFinish';
import { EMPTY, grow, overlaps, shapeBox, SpatialBins } from '../city/model/geometry';
import { GARDEN_BED_WIDTH, GARDEN_PATH_WIDTH, townGardens } from '../readableGardens';
import { ringContains } from '../ringRows';
import { isYardMesh, type Building3dScene } from '../urbanBuildingGeometry';

type Line = { a: Point; b: Point; radius: number };
function near(a: Point, b: Point, radius: number, x: number, y: number): boolean {
  const dx = b.x - a.x,
    dy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return (x - a.x - t * dx) ** 2 + (y - a.y - t * dy) ** 2 <= radius * radius;
}

function inside(shape: Shape, x: number, y: number): boolean {
  return ringContains(shape.outer, x, y) && !shape.holes.some(h => ringContains(h, x, y));
}

function rim(shape: Shape, x: number, y: number): boolean {
  for (const ring of [shape.outer, ...shape.holes]) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) if (near(ring[i], ring[j], 0.32, x, y)) return true;
  }
  return false;
}

// The ordinary TreeBuildings query already protects foundations. A garden
// may share a coarse occupation texel with a house, so keep its circulation,
// enclosed patios and structural surfaces clear at their actual outlines.
function exclusions(scene: Building3dScene) {
  const shapes: Shape[] = [];
  for (const b of scene.occupationBuildings ?? scene.buildings) {
    if (isYardMesh(b)) continue;
    for (const shape of b.footprint) for (const outer of shape.holes) shapes.push({ outer, holes: [] });
    if ('projection' in b) {
      for (const surface of b.occupation_surfaces) if (surface !== b.footprint) shapes.push(...surface);
    } else {
      shapes.push(...(b.circulation ?? []), ...(b.courtyards ?? []));
      for (const f of b.structural_features ?? []) shapes.push(...f.surface);
    }
  }
  const bins = new SpatialBins(shapes.map(shapeBox));
  return (box: Box) => bins.query(box).map(i => shapes[i]);
}

const gardens = new WeakMap<CityScene, (box: Box) => Line[]>();
function gardenLines(scene: CityScene, box: Box): Line[] {
  let query = gardens.get(scene);
  if (!query) {
    const lines: Line[] = [];
    for (const chunk of townGardens(scene.parcels)) {
      for (const [a, b] of chunk.paths) lines.push({ a, b, radius: GARDEN_PATH_WIDTH / 2 + 0.22 });
      for (const [a, b] of chunk.beds) lines.push({ a, b, radius: GARDEN_BED_WIDTH / 2 + 0.15 });
    }
    const bins = new SpatialBins(lines.map(l => grow({ ...EMPTY }, [l.a, l.b], l.radius)));
    gardens.set(scene, (query = area => bins.query(area).map(i => lines[i])));
  }
  return query(box);
}

/** Result of one point query. No town = retain ordinary cover. Hard ground
 * also vetoes wild grass where a broad occupation texel missed a street. */
export const SITE = { hard: -1, outside: 0, yard: 1, garden: 2, common: 3 } as const;
type Site = (typeof SITE)[keyof typeof SITE];

export class TownGrass {
  private bins?: SpatialBins;
  private extra?: ReturnType<typeof exclusions>;
  constructor(
    readonly towns: readonly CityScene[],
    readonly buildings?: Building3dScene,
    readonly beds = false,
  ) {}

  /** Resolve the retained plan once per 8 m patch, only in Extra. */
  patch(left: number, top: number, side: number): ((x: number, y: number) => Site) | undefined {
    const box = { minX: left - 1, minY: top - 1, maxX: left + side + 1, maxY: top + side + 1 };
    const nearby = (this.bins ??= new SpatialBins(
      this.towns.map(t => t.extent),
      512,
    )).query(box);
    if (!nearby.length) return;
    const plots: { shape: Shape; kind: Site }[] = [],
      blocked: Shape[] = [],
      lines: Line[] = [];
    for (const index of nearby) {
      const scene = this.towns[index];
      for (const i of scene.bins.streets.query(box)) {
        const {
          joined: { path, pathWidths },
          width,
        } = scene.streets[i];
        for (let j = 1; j < path.length; j++) {
          const a = path[j - 1],
            b = path[j];
          const radius = Math.max(width, pathWidths[j - 1] || 0, pathWidths[j] || 0) * 0.6 + 0.48;
          if (overlaps(box, grow({ ...EMPTY }, [a, b], radius))) lines.push({ a, b, radius });
        }
      }
      for (const q of scene.quays ?? []) if (overlaps(box, shapeBox(q.shape))) blocked.push(q.shape);
      for (const a of scene.activityGround ?? []) if (overlaps(box, shapeBox(a.shape))) blocked.push(a.shape);
      for (const i of scene.bins.blocks.query(box)) {
        const b = scene.blocks[i];
        if (b.kind === 'place' || b.kind === 'market') blocked.push(b.shape);
        else if (
          b.kind === 'common' ||
          (b.kind === 'block' &&
            b.peripheral &&
            !scene.bins.parcels.query(scene.bins.blocks.boxes[i]).some(k => {
              const p = scene.parcels[k];
              return p.layout === b.layout && p.block === b.index;
            }))
        ) {
          for (const shape of b.ground ?? [b.shape]) plots.push({ shape, kind: b.kind === 'common' ? SITE.common : SITE.yard });
        }
      }
      for (const i of scene.bins.parcels.query(box)) {
        const p = scene.parcels[i];
        const home = p.use === 'plot' && (!p.allocation || ['domestic', 'mixed', 'open_space'].includes(p.allocation.function));
        const kind = p.use === 'garden' ? SITE.garden : p.use === 'common' ? SITE.common : home || p.use === 'residual' ? SITE.yard : SITE.hard;
        if (kind === SITE.hard || courtFinish(p) || (p.allocation?.landmark && kind === SITE.yard)) {
          blocked.push(p.shape);
          continue;
        }
        for (const shape of p.ground ?? [p.shape]) plots.push({ shape, kind });
        const front = p.source.front;
        if (front) lines.push({ a: front[0], b: front[1], radius: home ? 1.65 : 0.5 });
      }
      if (this.beds && plots.length) lines.push(...gardenLines(scene, box));
    }
    if (!plots.length && !blocked.length && !lines.length) return;
    if (plots.length && this.buildings) blocked.push(...(this.extra ??= exclusions(this.buildings))(box));
    return (x, y) => {
      for (const { a, b, radius } of lines) if (near(a, b, radius, x, y)) return SITE.hard;
      for (const s of blocked) if (inside(s, x, y) || rim(s, x, y)) return SITE.hard;
      let site: Site = SITE.outside;
      for (const { shape, kind } of plots) {
        if (!inside(shape, x, y)) continue;
        if (rim(shape, x, y)) return SITE.hard;
        if (kind > site) site = kind;
      }
      return site;
    };
  }
}
