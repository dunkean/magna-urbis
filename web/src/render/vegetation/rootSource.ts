/**
 * A physical tree source (terrain3dTrees.ts TreeInputs) as plain data, for the root workers (rootWorkers.ts): the grids and
 * scalars that place its trees, and those its water, height and slope callbacks read. `treeRootInputs` makes the same inputs
 * from it, with the same callbacks, so a block made in a worker equals the page's to the last bit.
 */
import type { ForestOccupation, LandDetail } from '../../../../rust/bridge/terrainForest';
import type { TreeInputs } from '../terrain3dTrees';
import type { GroundShape } from '../world/groundShape';
import { TerrainHeights } from '../world/heights';
import { shapeHeightAt } from '../world/shapeNodes';
import { mapFlora } from './species';
import { treeWater, treeWaterGrids, type TreeWaterGrids } from '../world/treesWater';

type Orchards = NonNullable<NonNullable<ForestOccupation['detail']>['orchards']>;
/** The orchards in three arrays: as objects, a map's thousands of holdings took 20 ms of the page to send. */
interface PackedOrchards {
  /** Class names, by index in `frames`. */
  classes: string[];
  /** Per orchard: axis (2), row spacing (NaN: none), class index (-1: none), rings. */
  frames: Float64Array;
  /** Points per ring, the outline first, then its holes. */
  rings: Uint32Array;
  points: Float64Array;
}
const FRAME = 5;
const packed = new WeakMap<Orchards, PackedOrchards>();
function packOrchards(orchards: Orchards): PackedOrchards {
  let found = packed.get(orchards);
  if (found) return found;
  const classes: string[] = [],
    frames: number[] = [],
    rings: number[] = [],
    points: number[] = [];
  for (const { poly, holes = [], along, landClass, rowSpacing } of orchards) {
    let kind = landClass === undefined ? -1 : classes.indexOf(landClass);
    if (kind < 0 && landClass !== undefined) kind = classes.push(landClass) - 1;
    frames.push(along[0], along[1], rowSpacing ?? NaN, kind, 1 + holes.length);
    for (const ring of [poly, ...holes]) {
      rings.push(ring.length);
      for (const { x, y } of ring) points.push(x, y);
    }
  }
  packed.set(orchards, (found = { classes, frames: Float64Array.from(frames), rings: Uint32Array.from(rings), points: Float64Array.from(points) }));
  return found;
}
function unpackOrchards({ classes, frames, rings, points }: PackedOrchards): Orchards {
  const orchards: Orchards = [];
  let ring = 0,
    point = 0;
  const next = (): { x: number; y: number }[] => Array.from({ length: rings[ring++] }, () => ({ x: points[point++], y: points[point++] }));
  for (let at = 0; at < frames.length; at += FRAME) {
    const poly = next(),
      holes = Array.from({ length: frames[at + 4] - 1 }, next);
    orchards.push({ poly, holes, along: [frames[at], frames[at + 1]], rowSpacing: Number.isNaN(frames[at + 2]) ? undefined : frames[at + 2], landClass: frames[at + 3] < 0 ? undefined : classes[frames[at + 3]] });
  }
  return orchards;
}

export interface TreeRootSource extends Pick<TreeInputs, 'seed' | 'climate' | 'renderV2' | 'zone' | 'flora' | 'paperMap' | 'climateZone' | 'calendar'> {
  field: Omit<TreeInputs['field'], 'key'>;
  occupation?: Pick<ForestOccupation, 'x' | 'y' | 'width' | 'n' | 'rgba' | 'clearings'> & { detail?: { x: number; y: number; width: number; n: number; rgba: Uint8Array; classes?: LandDetail['classes']; orchards?: PackedOrchards } };
  water: TreeWaterGrids;
  heights: Pick<TerrainHeights, 'data' | 'n' | 'width' | 'floor' | 'shore'>;
  shape?: Pick<GroundShape, 'side' | 'index' | 'drawn'>;
}

/** The height and slope a source's trees stand on: metres of the shaped ground, and the natural slope of the cliff test. The
 * slope is the cliff test of the Satellite crowns and of the brushed woods alike (crowns.glsl forestCrown, paintedTrees.glsl
 * paintWoodsRooted): without it the billboards stood on the rock faces the ground leaves bare. */
export function seatedTrees(source: Omit<TreeInputs, 'height'>, heights: TerrainHeights, shape: Pick<GroundShape, 'drawnAt'> | undefined): TreeInputs {
  return { ...source, height: (x, y) => heights.naturalMetresAt(x, y) + (shape?.drawnAt(x, y) ?? 0), slope: source.renderV2 || source.painted ? (x, y) => heights.naturalSlopeAt(x, y) : undefined };
}

/** The plain data of a source, its arrays shared with the page; undefined for the brushed woods (their placement holds the look's
 * brushes and the vector scene) and for a water callback that is not made from grids. */
export function treeRootSource(inputs: Omit<TreeInputs, 'height'>, heights: TerrainHeights, shape: GroundShape | undefined): TreeRootSource | undefined {
  const water = treeWaterGrids(inputs.water);
  if (inputs.painted || !water) return undefined;
  const { seed, climate, renderV2, zone, paperMap, climateZone, calendar, occupation } = inputs,
    { key: _key, ...field } = inputs.field,
    detail = occupation?.detail;
  return {
    seed,
    climate,
    renderV2,
    zone,
    flora: inputs.flora ?? mapFlora(),
    paperMap,
    climateZone,
    calendar,
    field,
    // Hedgerows also read the holdings raster on maps without orchard polygons.
    occupation: occupation && {
      x: occupation.x,
      y: occupation.y,
      width: occupation.width,
      n: occupation.n,
      rgba: occupation.rgba,
      clearings: occupation.clearings,
      detail:
        detail && (renderV2 > 0 || detail.orchards?.length)
          ? { x: detail.x, y: detail.y, width: detail.width, n: detail.n, rgba: detail.rgba, classes: renderV2 > 0 ? detail.classes : undefined, orchards: detail.orchards?.length ? packOrchards(detail.orchards) : undefined }
          : undefined,
    },
    water,
    heights: { data: heights.data, n: heights.n, width: heights.width, floor: heights.floor, shore: heights.shore },
    shape: shape && { side: shape.side, index: shape.index, drawn: shape.drawn },
  };
}

/** The inputs a worker builds its blocks from. The season places no tree (terrain3dTrees.ts treeSeasonUniforms). */
export function treeRootInputs({ heights, shape, water, field, occupation, ...scalars }: TreeRootSource): TreeInputs {
  const detail = occupation?.detail;
  return seatedTrees(
    { ...scalars, season: 0, field: { ...field, key: '' }, occupation: occupation && { ...occupation, key: '', detail: detail && { ...detail, key: '', orchards: detail.orchards && unpackOrchards(detail.orchards) } }, water: treeWater(water) },
    new TerrainHeights(heights.data, heights.n, heights.width, heights.floor, 1, heights.shore),
    shape && { drawnAt: (x, y) => shapeHeightAt(shape.side, shape.index, shape.drawn, x, y) },
  );
}
