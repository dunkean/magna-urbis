/**
 * Which tree family a look places, and its placement source (render/vegetation/rootCache.ts families): the 3D view
 * (display/worldVolumes.ts) and the 3D export (exportTrees.ts) read the same, so the export stands the trees the screen shows.
 */
import type { ResolvedAppearance } from '../render/appearanceRecipe';
import type { CityGround } from '../render/cityGroundModes';
import { GROUND_STYLES } from '../render/style';
import { styleStack } from '../render/style/spec';
import { prepareMaterialRecipe } from '../render/style/resolve';
import { cityPaletteLook } from '../render/style/cityPalette';
import { groundSnowAtAltitude } from '../render/seasonPalette';
import { productRevision } from '../render/displayProduct';
import { paintedTreePalette, paperTreePalette, parchmentTrees, sheetTufts, type PaintedTreeSource } from '../render/world/paintedTrees3d';
import type { Terrain3dGroundSettings } from '../render/terrain3dGround';
import type { Scene } from '../render/scene';
import type { World } from '../gen/types';

/** Only the material families with a matching volume layer can give up their flat crowns. */
export const treeMaterial = (resolved: ResolvedAppearance) => {
  if (resolved.underdark) return;
  const material = styleStack(resolved)?.material;
  if (material?.kind === 'paintedMap' && material.forest) return material;
  if (material?.kind === 'paper' && material.symbols && !material.symbols.plan && !material.cavern) return material;
  if (material?.kind === 'physical' && material.forest.crowns && !material.diagnostic && !material.cavern) return material;
};
/** The Parchment draws its woods as symbols, not as the procedural canopy, so the display forest skips its field; its
 * brushed trees stand on the same land cover as the Painted map's and ask for that field all the same. */
export const woodsLook = (resolved: ResolvedAppearance): ResolvedAppearance => (resolved.composition.vegetation.procedural ? resolved : { ...resolved, composition: { ...resolved.composition, vegetation: { ...resolved.composition.vegetation, procedural: true } } });
/** The Parchment's woods take the Painted map's crown spacing (painted-map.ts paint.crownSpacing). */
const PAPER_CROWN_SPACING = 20;
export const volumeGround = (resolved: ResolvedAppearance): CityGround => (resolved.traits.ground3d || treeMaterial(resolved) ? ((GROUND_STYLES[resolved.styleId]?.townMaterial ?? resolved.styleId) as CityGround) : 'map');

/** The Painted map's or the Parchment's brushed tree source, undefined for the physical family. `scene`: the vector scene
 * whose orchards, gardens and meadows the Parchment stands as engraved trees and tufts. */
export function paintedTreeLook(world: World, resolved: ResolvedAppearance, ground: Terrain3dGroundSettings, scene?: Scene): Omit<PaintedTreeSource, 'seed' | 'climate' | 'zone'> | undefined {
  const material = treeMaterial(resolved),
    climate = { temperature: ground.climate.temperature, rainfall: ground.climate.precipitation },
    prepared = material && (material.kind === 'paintedMap' || (material.kind === 'paper' && material.symbols)) ? prepareMaterialRecipe(material, { kind: 'physical', seed: ground.seed >>> 0, climate: { ...climate, zone: ground.climateZone }, water: {} as never }) : undefined,
    paper = prepared?.kind === 'paper' ? prepared : undefined,
    symbols = paper?.paper.symbols;
  if (material?.kind === 'paintedMap' && prepared?.kind === 'paintedMap')
    return {
      spacing: material.paint.crownSpacing,
      palette: paintedTreePalette(material.paint, prepared.paintedMap, groundSnowAtAltitude({ season: material.season.date, climate: ground.climate, climateZone: ground.climateZone, calendar: ground.v2Calendar })),
      atlas: material.paint.crownAtlas ?? 'painted',
      ...(material.paint.crownAtlas === 'inked' && { biome: ground.climateZone ?? world.options.biome, townValue: cityPaletteLook('painted-map').buildingValue }),
      forest: material.forest,
    };
  if (!paper || !symbols) return;
  return {
    spacing: PAPER_CROWN_SPACING,
    palette: paperTreePalette(symbols.fill, symbols.ink, symbols, { color: paper.paper.color, params: paper.params }),
    atlas: 'paper',
    forest: true,
    paper: { density: symbols.density, conifer: symbols.conifer, palm: symbols.palm, larch: symbols.larch, zone: symbols.zone, scalloped: symbols.drawing === 'scalloped' },
    tufts: scene && { key: productRevision(scene), at: sheetTufts(scene.textures, world.seed) },
    engravedTrees: scene && { key: productRevision(scene), at: parchmentTrees(scene.textures, world.seed) },
  };
}
