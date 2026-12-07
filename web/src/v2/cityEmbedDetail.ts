/** Loaded on the first detail click: the studio's renderer over the retained town, without land use. */
import { loadRenderGeometry } from '../../../rust/bridge/renderGeometry';
import { presetComposition, type PresetId } from '../render/composition';
import { setDisplayQualityOverride } from '../render/displayQuality';
import { embedStyle } from '../render/style';
import { resolveSettingsAppearance } from './appearance';
import { MapRenderer } from './mapRenderer';
import { unpackWorldLanduse } from './landusePack';
import { unpackWorldPartitions } from './urbanPack';
import type { World } from '../gen/types';
import type { V2Settings } from './contracts';
import type { CityDetailStyle } from './cityPreviewMap';
import { cityEmbedShowsStreet } from './cityEmbedStreets';
import { styleStack } from '../render/style/spec';
import type { ResolvedAppearance } from '../render/appearanceRecipe';
import { nativeCitiesOf } from './nativeProducts';
import type { Polygon } from '../gen/types';

export { cityEmbedSettings } from './cityEmbedGeneration';

/** The town's built outline: its blocks and walled enclosures. */
const townReserve = (world: World): Polygon[] =>
  nativeCitiesOf(world).flatMap(city => city.layouts.flatMap(layout => [...layout.blocks.filter(block => block.kind !== 'deleted').map(block => block.shape.outer), ...(layout.enclosures ?? []).filter(wall => wall.path.length >= 3).map(wall => wall.path)]));

export function detailedCityMap(packed: World, settings: V2Settings, invalidate: () => void) {
  const world = unpackWorldPartitions(unpackWorldLanduse(packed));
  // The iframe never computes land use. The town's outline stands in for its reserve, so the forest floor keeps off it
  // (the forest occupation already clears the roads and streets).
  if (!world.landuse) world.landuse = { areas: [], farmsteads: [], reserve: townReserve(world) };
  const renderer = new MapRenderer(invalidate);
  renderer.usePlanarTown();
  renderer.townStreetFilter = cityEmbedShowsStreet;
  let current: { key: string; ready: Promise<void> } | undefined;
  const show = (style: Exclude<CityDetailStyle, 'minimal'>) => {
    if (current?.key === style) return current.ready;
    const ready = (async () => {
      await loadRenderGeometry();
      // The embed fixes its own page's quality, above any preference this browser stored on the main page (same origin):
      // Satellite's full material pass compiles slowly in a cold iframe; the town keeps Full's roofs.
      const look = embedStyle(style);
      setDisplayQualityOverride(look?.quality);
      const flags = look?.fullTown ? { fullTownAtLight: true as const } : undefined;
      const resolve = (preset: PresetId) => {
        // A live embed hides map text in its recipe. An explicit export layer mask would
        // also rasterize the full world's SVG overlay before the first town-sized frame.
        const composition = presetComposition(preset);
        composition.text.visible = false;
        // A town-sized map keeps little of its burg's relief in the light: the embed steepens and darkens its hillshade.
        if (settings.terrain?.relief && settings.terrain.relief !== 'flat') {
          const { lighting } = composition.effects;
          composition.effects.lighting = { ...lighting, exaggeration: lighting.exaggeration * 3, strength: Math.min(2, lighting.strength * 1.5) };
        }
        // The iframe's generation skips the forest for speed; the display grows its own from the retained heights.
        const recipe = { ...settings, terrain: { ...settings.terrain, forest: { ...settings.terrain?.forest, enabled: true } }, appearance: { style: settings.options.style, ...settings.appearance, composition } };
        return { recipe, appearance: resolveSettingsAppearance(recipe, world, 'view2d', flags) };
      };
      const scene = resolve(look?.ground ?? style);
      if (!look?.ground) return renderer.set(world, scene.recipe, scene.appearance);
      // The ground preset's ground, water and roads under this style's whole town: palette, roofs and their ink, trees, streets, walls.
      const town = resolve(style).appearance;
      // Both looks leave the ground under the houses to their ground material, which paints it from the town's land use; the
      // iframe has none. The retained blocks, squares, gardens and lot enclosures give the houses their ground as washes.
      const ground = { groundBlend: 'blended' as const, layers: { ...town.city.layers, blocks: true, domains: true, gardens: true, places: true, lotEnclosures: town.composition.buildings.visible } };
      const city = { ...town.city, ...ground };
      // The ground at Light draws no Satellite crowns; the Painted map's own tree passes lay its woods over that ground.
      const stack = styleStack(scene.appearance)!,
        painted = styleStack(town)?.material;
      const sceneLook = painted?.kind === 'paintedMap' && stack.material.kind === 'physical' ? ({ ...scene.appearance, stack: { ...stack, material: { ...stack.material, paintedTrees: painted } } } as ResolvedAppearance) : scene.appearance;
      await renderer.set(world, scene.recipe, { ...sceneLook, city, composition: { ...scene.appearance.composition, buildings: town.composition.buildings }, keys: { ...scene.appearance.keys, city: town.keys.city + JSON.stringify(ground) } });
    })();
    const attempt = { key: style, ready };
    current = attempt;
    ready.catch(() => {
      if (current === attempt) current = undefined;
    });
    return ready;
  };
  return { renderer, world, show };
}
