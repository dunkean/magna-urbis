import { ambienceLook } from './style/ambience';
import { cityPaletteLook } from './style/cityPalette';
import { groundRoadLook } from './composition';
import { STYLE_SPECS } from './style';
import type { ResolvedAppearance } from './appearanceRecipe';
import { terrainStyle } from './terrainStyle';
import { buildingColors, type UrbanBuildingAppearance } from './urbanBuildingStyle';
import { settlementLightsOn } from './underdarkLighting';
import { roadInkOf } from './roadStyle';
import { townWaterColour } from './townWater';

/** Volume ownership is independent of roof ink: every roof mode keeps the same GPU house path. */
export function volumeTownBuildings(a: ResolvedAppearance | undefined): boolean {
  if (!a || !a.composition?.buildings?.visible || a.composition.buildings.meshes === 'none' || a.city.diagnostic !== 'none') return false;
  // The volume target ('view3d': V2's town volumes in the top and tilted views, v2/urban3d.ts) always stands its houses;
  // the 2D targets do only in the buildings view.
  if (a.target !== 'view3d' && a.city.view !== 'buildings') return false;
  return !STYLE_SPECS[a.composition.recipe.ground.look].flatTown;
}

/** Roof pans without edge ink: the roof-edges toggle alone outlines them, whatever the detail level and whether
 * volumes or the flat town draw the houses. The survey styles (flatTown), whose towns are footprints in plan and
 * tilt, keep their outlines. */
export function smoothTownBuildings(a: ResolvedAppearance | undefined): boolean {
  return !!a && !STYLE_SPECS[a.composition.recipe.ground.look].flatTown && !a.composition.buildings.edges;
}

/** Building appearance of a frame: V2 colours (night tables included), style and diagnostic of the city component. */
export function cityBuildingAppearance(appearance: ResolvedAppearance, over: { style?: UrbanBuildingAppearance['style']; nightInk?: boolean } = {}): UrbanBuildingAppearance {
  // Underdark: no night ink; the culture colours stay and the cave light darkens them (caveRoof; the cave lighting in 3D).
  const ambience = appearance.underdark ? 'night' : appearance.composition.ambience,
    city = appearance.city,
    palette = cityPaletteLook(city.palette);
  return {
    colors: buildingColors(appearance.palette.colors, appearance.underdark ? undefined : ambience),
    ambience,
    cave: !!appearance.underdark,
    lightsOn: settlementLightsOn(appearance.composition.ambience, appearance.underdark),
    style: over.style ?? city.buildingStyle,
    smoothRoofs: smoothTownBuildings(appearance),
    roof: appearance.composition.buildings.roof,
    edges: appearance.composition.buildings.edges,
    diagnostic: city.diagnostic,
    nightInk: over.nightInk ?? !!palette.engravedPlan,
    ...(palette.stoneWall && { stoneWall: palette.stoneWall }),
    houseShadows: STYLE_SPECS[appearance.composition.recipe.ground.look].houseShadows,
    palette: city.palette,
  };
}

/** Ground-plan options consumed by the shared 3D host, including ink roads at night. */
export function city3dPlanOptions(r: ResolvedAppearance, labelsAllowed = true) {
  const c = r.composition,
    city = r.city;
  const building = cityBuildingAppearance(r);
  return {
    colors: building.colors,
    view: city.view,
    palette: city.palette,
    width: city.width,
    opacity: city.opacity,
    labels: labelsAllowed && r.cartography.labels,
    layers: { ...city.layers, ...(c.buildings.meshes === 'none' ? { lotEnclosureMeshes: false } : {}), streets: city.layers.streets && c.networks.roads.visible, waterways: c.networks.water.visible && city.layers.waterways !== false },
    roadLook: c.networks.roads.look,
    roadEmphasis: c.networks.roads.emphasis,
    streetPalette: cityPaletteLook(city.palette).streetPalette ?? city.palette,
    waterColor: townWaterColour(r),
    roadInk: roadInkOf(terrainStyle(r.palette.mapStyle, r.palette.colors).palette, building.colors),
    groundBlend: groundRoadLook(c.networks.roads.look),
    night: r.underdark || ambienceLook(c.ambience).moonlight,
    buildingsVisible: c.buildings.visible && c.buildings.meshes === 'none',
    appearance: { ...building, colors: r.palette.colors },
  };
}
