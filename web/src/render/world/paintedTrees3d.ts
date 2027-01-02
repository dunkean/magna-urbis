import { canopyPigments } from '../ground/modules/painted/paintedCanopy';
import { forestHash } from '../../../../rust/bridge/terrainForest';
import { season } from '../ground/modules/climate';
import { townTreeFamily, treeSeason } from '../paintedTrees';
import { townSpecies } from '../vegetation/species';
import type { MaterialRecipe } from '../style/spec';
import type { YardTree } from '../terrain3dTrees';
import { TREE_VOLUME_BLOCK } from '../../../../rust/bridge/treeOwnership';
import type { CanopyTree, CityCanopy } from '../cityGrove';
import { PAPER_MARKS } from '../ground/modules/paper/paper.params';
import { uniformName, type GroundParamOverrides } from '../ground/params';

export { PaintedTreePlacement, sheetTufts, parchmentTrees, type GrassTuft, type PaintedTreeSource, type TreeAtlas } from './paintedTreePlacement';

/** The towns' yard, court, park and square trees (cityGrove.ts yardCanopySteps, as the town layer's stamps take them) by
 * tree block: they stand in 3D with the woods, as billboards or as modelled trees, so the town drape hides their flat stamps only where the
 * tree layer covers the tile (CoverageQuery). Their crowns keep the stamps' radius. */
export class TreeYards {
  private readonly cells = new Map<number, CanopyTree[]>();
  private readonly keys = new Map<number, string>();
  constructor(
    readonly groves: readonly CityCanopy[],
    private readonly biome?: string,
  ) {
    for (const grove of groves)
      for (const tree of grove.trees) {
        const key = Math.floor(tree.y / TREE_VOLUME_BLOCK) * 65536 + Math.floor(tree.x / TREE_VOLUME_BLOCK),
          cell = this.cells.get(key);
        if (cell) cell.push(tree);
        else this.cells.set(key, [tree]);
      }
  }
  private carried?: TreeYards;
  /** The crowns of homes alone, for the styles that draw no town trees: a home keeps its crown in all of them. */
  get homes(): TreeYards {
    return (this.carried ??= new TreeYards(
      this.groves.map(grove => ({ ...grove, trees: grove.trees.filter(tree => tree.crownOnly) })),
      this.biome,
    ));
  }
  in(bx: number, by: number): readonly CanopyTree[] {
    return this.cells.get(by * 65536 + bx) ?? [];
  }
  /** The trees of the block as the modelled looks plant them (terrain3dTrees.ts), of the kind their flat stamp shows. */
  modelled(bx: number, by: number): YardTree[] {
    return this.in(bx, by).map(tree => {
      const { name, tree: trunk, conifer, palm, deciduous } = townTreeFamily(tree, this.biome),
        tint = (forestHash(tree.seed | 0, 17, 0, 0x5eed) >>> 24) / 256;
      return {
        x: tree.x,
        y: tree.y,
        radius: tree.r,
        tint,
        species: townSpecies(name, conifer, palm, Math.fround(Math.fround(tint * 6.2831853) * Math.fround(3.77)) % 1, tree.culture),
        kind: conifer ? 'conifer' : palm ? 'palm' : trunk ? 'broadleaf' : 'shrub',
        deciduous,
        ...(tree.crownOnly && { base: tree.h }),
      };
    });
  }
  /** What a block's content key needs of its trees. */
  blockKey(bx: number, by: number): string {
    const key = by * 65536 + bx;
    let held = this.keys.get(key);
    if (held === undefined)
      this.keys.set(
        key,
        (held = this.in(bx, by)
          .map(t => `${t.x},${t.y},${t.r},${t.h},${t.seed},${t.site}`)
          .join(';')),
      );
    return held;
  }
}

type Paint = Extract<MaterialRecipe, { kind: 'paintedMap' }>['paintedMap']['paint'];
/** The draw uniforms of the brushed trees: the look's pigments and the season's leaf, autumn, spring and crown snow. A season
 * change makes a new palette, never new instances. */
export interface PaintedTreePalette {
  /** Painted map: the four pigments' factors on a brush tint (canopyPigments); Parchment: the
   * symbols' fill and ink. */
  tints: Float32Array;
  /** The colour the leaves turn toward (paintLeafColor), the trunks' between fill and ink on the parchment. */
  wood: Float32Array;
  ink: Float32Array;
  /** Leaf (the deciduous foliage), larch share, autumn and spring weights (parchment). */
  season: Float32Array;
  /** Leaf cover, autumn and spring of the inked town stamps. */
  townSeason: Float32Array;
  /** Parchment autumn hues (gold, rust, red) and spring green. */
  fall: Float32Array;
  spring: Float32Array;
  /** Crown snow by ground height over [0, SNOW_TOP] m, and its colour. */
  snow: Float32Array;
  snowColor: Float32Array;
  /** Parchment's sheet colour, used to wash the foliage pigments. */
  sheet: Float32Array;
  /** The ink of the crowns' shadows (paintedTreesShader.ts uShadow) and a factor on the style's strength (0: none). */
  shadow: Float32Array;
}
/** Ground height (m) the crown snow table spans; higher trees take its last entry. */
export const SNOW_TOP = 4500;
const snowTable = (at: (metres: number) => number): Float32Array => Float32Array.from({ length: 16 }, (_, i) => Math.min(1, Math.max(0, at((i / 15) * SNOW_TOP))));
/** Painted snow: the painted ground's warm paper white (paintedCommon.glsl PAINT_SNOW), never blue. */
const PAINT_SNOW = [0.925, 0.93, 0.915];

/** The painted map's season for the brushed trees (paintedTrees.glsl: forestEnvironment's foliage, paintPick's leaf fall, the
 * crowns' snow by the calendar's crown snow). `snowAt`: the ground snow at a height (seasonPalette.ts groundSnowAtAltitude). */
export function paintedTreePalette(paint: Paint, painted: Extract<MaterialRecipe, { kind: 'paintedMap' }>['paintedMap'], snowAt: (metres: number) => number): PaintedTreePalette {
  // The ground's own recipe (zone and calendar), so a shedding tree is bare in 3D exactly when the 2D woods are (uClimateSeason.y).
  const year = season({ recipe: painted } as never);
  const { tints } = canopyPigments(paint.crowns);
  const town = paint.crownAtlas === 'inked' ? treeSeason(0) : undefined;
  return {
    tints: Float32Array.from(tints),
    wood: Float32Array.from(paint.wood),
    ink: Float32Array.from(paint.crownInk, v => v * 0.5),
    season: Float32Array.of(year.broadleaf, year.larch, 0, 0),
    townSeason: Float32Array.of(town?.leaf ?? 0, town?.autumn ?? 0, town?.spring ?? 0),
    fall: new Float32Array(9),
    spring: new Float32Array(3),
    snow: snowTable(z => 0.75 * snowAt(z) * year.crownSnow),
    snowColor: Float32Array.from(PAINT_SNOW),
    sheet: new Float32Array(3),
    shadow: Float32Array.of(...paint.crownInk, 1),
  };
}

/** The symbols' leaf and ink pigments, seasonal colours and paper wash, shared with the overhead crown marks. */
export function paperTreePalette(fill: readonly number[], ink: readonly number[], symbols: { leaf: number; autumn: number; snow: number; spring: number }, sheet: { color: readonly number[]; params?: GroundParamOverrides | null }): PaintedTreePalette {
  const toward = (t: number) => fill.map((c, i) => c + (ink[i] - c) * t);
  const marks = PAPER_MARKS.uniforms(sheet.params),
    rgb = (member: string) => marks[uniformName(PAPER_MARKS.group, member)] as readonly number[];
  return {
    tints: Float32Array.from([...fill, ...ink, 0, 0, 0, 0, 0, 0]),
    wood: Float32Array.from(toward(0.55)),
    ink: Float32Array.from(ink),
    season: Float32Array.of(symbols.leaf, 0, symbols.autumn, symbols.spring),
    townSeason: new Float32Array(3),
    fall: Float32Array.from([...rgb('autumnGold'), ...rgb('autumnRust'), ...rgb('autumnRed')]),
    spring: Float32Array.from(rgb('spring')),
    // paperMarkPaint: snow * 0.65.
    snow: snowTable(() => 0.65 * symbols.snow),
    snowColor: Float32Array.from(rgb('snow')),
    sheet: Float32Array.from(sheet.color),
    shadow: Float32Array.of(...ink, 1),
  };
}
