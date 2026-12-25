/**
 * The effective definition of the style on screen, for reading (the Advanced style panel's "Layers and 2D/3D
 * transitions" card, v2/page/styleDefinition.ts): the drawing order of the layers in the top view and in the tilted
 * view, the style's resolved passes and material modules, and the rules that hand the flat map over to the 3D objects.
 *
 * Nothing here describes the renderer a second time. The order is LIVE_LAYER_ORDER, as the compositor walks it
 * (live/compositor.ts drawLayers, drapeWork); each layer's part in a tilted frame is what the installed layer declares
 * (`drape`, `tilts`, `tiltOnly`), recorded by the compositor in liveStats(); the thresholds are the constants the
 * layers test (crownMode.ts, camera.ts, groundLayer.ts, the ground families); the passes and modules are the resolved
 * style stack (resolve.ts). The live values come from the last presented frame and never request a draw.
 */
import type { ResolvedAppearance } from '../appearanceRecipe';
import { LIVE_LAYER_ORDER, type LiveLayerName, type LiveStats } from '../live/contract';
import { BILLBOARD_FADE, BILLBOARD_PLAN_ANGLE, CROWN_FREE_MARGIN, CROWN_FREE_OPACITY } from '../live/crownMode';
import { TREE_PLAN_ANGLE } from '../../../../rust/bridge/treeOwnership';
import { STAND_FOOTPRINT_LIMIT } from '../ground/modules/landCover';
import { PAPER_MARK_FOOTPRINT } from '../ground/modules/paper/paper';
import { TREE_DISTANCE_MAX, TREE_DISTANCE_MIN } from '../terrain3dTrees';
import type { View } from '../view';
import { isTilted } from '../world/camera';
import { livePrograms } from './report';
import { styleStack } from './spec';

export type Bilingual = readonly [en: string, fr: string];
export type DefinitionPlace = 'flat' | 'relief' | 'drape' | 'volume' | 'screen';

export interface DefinitionLayer {
  id: LiveLayerName;
  /** Where the layer draws in this view: flat over the map (top view), the relief mesh, baked into the map drape over the
   * relief, standing 3D objects, or screen-space text. */
  place: DefinitionPlace;
  program: string;
  /** Installed and shown in the last frame (undefined before the compositor's first frame). */
  configured?: boolean;
  /** Drew in the last frame of this view. */
  drawn?: boolean;
}

export interface DefinitionRule {
  id: string;
  /** Title and condition, in English then French. */
  title: Bilingual;
  condition: Bilingual;
  /** The values the condition tests, as the renderer has them. */
  values: Record<string, string | number | boolean>;
  /** Whether the condition holds in the last presented frame (undefined: not measurable from the last frame). */
  now?: boolean;
}

export interface StyleDefinition {
  style: { preset: string; look: string; variant: string; effectiveVariant: string; quality: string; material?: string; modules: readonly string[] };
  /** The style's resolved passes, bottom first (resolve.ts): the order its inputs are given in. */
  passes: { id: string; enabled?: boolean }[];
  plan: DefinitionLayer[];
  orbit: DefinitionLayer[];
  rules: DefinitionRule[];
  camera?: { tilted: boolean; pitchDeg: number; yawDeg: number };
}

export interface StyleDefinitionInput {
  /** The appearance of the top view and of the tilted view (their stacks differ: trees and banks are tilted passes). */
  plan: ResolvedAppearance;
  orbit: ResolvedAppearance;
  stats: LiveStats;
  view?: View;
  /** Whether the look models its near trees (v2/display/worldVolumes.ts worldTreesAvailable). */
  treesOffered: boolean;
}

const deg = (radians: number): number => Math.round(((radians * 180) / Math.PI) * 10) / 10;
/** Layers that never draw in the top view. */
const PLAN_PLACE: Partial<Record<LiveLayerName, DefinitionPlace>> = { text: 'screen' };

/** The crown footprint below which a ground tile has a crown-free variant (groundLayer.ts noteTreeCoverage). */
function crownFreeFootprint(r: ResolvedAppearance): number | undefined {
  const material = styleStack(r)?.material;
  if (material?.kind === 'paintedMap') return Math.max(0.86 * Math.max(material.paint.crownSpacing, material.paint.rowSpacing), 3);
  if (material?.kind === 'paper') return PAPER_MARK_FOOTPRINT;
  if (material?.kind === 'physical') return STAND_FOOTPRINT_LIMIT;
}

export function styleDefinition(input: StyleDefinitionInput): StyleDefinition {
  const { plan, orbit, stats, view } = input;
  const stack = styleStack(plan),
    tiltedStack = styleStack(orbit);
  const tilted = !!view && isTilted(view),
    pitch = view?.pitch ?? 0;
  const layer = (id: LiveLayerName) => stats.layers?.[id];
  const role = (id: LiveLayerName, key: 'draped' | 'tilts' | 'tiltOnly') => layer(id)?.[key] === true;
  const known = LIVE_LAYER_ORDER.some(id => layer(id)?.draped !== undefined);
  const drewNow = (id: LiveLayerName, inTilt: boolean) => (tilted === inTilt ? (layer(id)?.drawCalls as number) > 0 || (id === 'ground' && layer(id)?.ready === true) : undefined);

  const planRows: DefinitionLayer[] = [];
  const orbitRows: DefinitionLayer[] = [];
  for (const id of LIVE_LAYER_ORDER) {
    const configured = known ? layer(id)?.configured === true : undefined;
    if (!known || !role(id, 'tiltOnly')) planRows.push({ id, place: PLAN_PLACE[id] ?? 'flat', program: livePrograms[id], configured, drawn: drewNow(id, false) });
  }
  // The tilted frame: the relief mesh with its ground tiles, the flat layers baked in order into its drape, then the
  // layers that stand over the relief (LiveLayer.tilts), in the same order.
  orbitRows.push({ id: 'ground', place: 'relief', program: 'world/terrainShader (ground tiles + map drape)', configured: known ? layer('ground')?.configured === true : undefined, drawn: drewNow('ground', true) });
  for (const id of LIVE_LAYER_ORDER) if (id !== 'ground' && role(id, 'draped')) orbitRows.push({ id, place: 'drape', program: `${livePrograms[id]} → map drape`, configured: layer(id)?.configured === true, drawn: tilted ? (stats.drapeLayers?.includes(id) ?? false) : undefined });
  for (const id of LIVE_LAYER_ORDER) if (id !== 'ground' && role(id, 'tilts')) orbitRows.push({ id, place: id === 'text' ? 'screen' : 'volume', program: livePrograms[id], configured: layer(id)?.configured === true, drawn: drewNow(id, true) });

  const trees = layer('trees');
  const material = styleStack(orbit)?.material.kind;
  const billboards = material === 'paintedMap' || material === 'paper';
  const planAngle = billboards ? BILLBOARD_PLAN_ANGLE : TREE_PLAN_ANGLE;
  const treesPass = tiltedStack?.passes.find(pass => pass.id === 'trees')?.inputs as { enabled?: boolean; distance?: number } | undefined;
  const opacity = typeof trees?.opacity === 'number' ? trees.opacity : undefined;
  const crownsAway = typeof trees?.crownsAway === 'number' ? trees.crownsAway > 0 : undefined;
  const footprint = crownFreeFootprint(orbit);
  const light = (tiltedStack?.quality.effective ?? orbit.quality) === 'light';

  const rules: DefinitionRule[] = [
    {
      id: 'tilt',
      title: ['Top view and tilted view', 'Vue de dessus et vue inclinée'],
      condition: [
        'The view is tilted as soon as the camera pitch or heading leaves 0, or a free eye is used. A tilted frame draws the relief with its ground tiles; the flat layers reach it through the map drape.',
        'La vue est inclinée dès que l’inclinaison ou le cap de la caméra quitte 0, ou avec un œil libre. Une image inclinée dessine le relief avec ses tuiles de sol ; les calques plats l’atteignent par le drapé de carte.',
      ],
      values: { pitchDeg: deg(pitch), yawDeg: deg(view?.yaw ?? 0) },
      now: view ? tilted : undefined,
    },
    {
      id: 'treesOffered',
      title: ['3D trees switch offered', 'Commande Arbres 3D proposée'],
      condition: [
        'Only looks whose ground paints the trees it can stand up: Satellite looks with crowns, the Painted map with its woods, Parchment with its engraved woods (Satellite looks drop their crowns at Light quality). The switch shows while the view is tilted, greyed at Light quality, which draws no modelled trees.',
        'Seulement pour les styles dont le sol peint les arbres qu’il peut dresser : les Satellite avec houppiers, la Carte peinte avec ses bois, le Parchemin avec ses bois gravés (les Satellite retirent leurs houppiers en qualité Légère). La commande apparaît quand la vue est inclinée, grisée en qualité Légère, qui ne dessine pas d’arbres modélisés.',
      ],
      values: { material: material ?? 'none', quality: tiltedStack?.quality.effective ?? orbit.quality },
      now: input.treesOffered,
    },
    {
      id: 'treesDrawn',
      title: ['3D trees drawn', 'Arbres 3D dessinés'],
      condition: ['Tilted view, the 3D trees switch on, the forest shown, and not Light quality.', 'Vue inclinée, commande Arbres 3D activée, forêt affichée, et qualité autre que Légère.'],
      values: { trees3d: orbit.city.trees3d, light, distanceM: treesPass?.distance ?? orbit.city.treeDistance, distanceRange: `${TREE_DISTANCE_MIN}–${TREE_DISTANCE_MAX} m`, always: orbit.city.treesLock },
      now: tilted ? !!treesPass?.enabled : undefined,
    },
    {
      id: 'standUp',
      title: billboards ? ['Billboard trees stand up', 'Les arbres en panneaux se dressent'] : ['Modelled trees stand up', 'Les arbres modélisés se dressent'],
      condition: billboards
        ? [
            `The billboards wait past ${deg(BILLBOARD_PLAN_ANGLE)}° of pitch and fade in over ${deg(BILLBOARD_FADE)}° while the flat crowns stay.`,
            `Les panneaux attendent ${deg(BILLBOARD_PLAN_ANGLE)}° d’inclinaison et apparaissent en fondu sur ${deg(BILLBOARD_FADE)}° pendant que les couronnes plates restent.`,
          ]
        : [`The modelled trees draw past ${deg(TREE_PLAN_ANGLE)}° of pitch.`, `Les arbres modélisés se dessinent au-delà de ${deg(TREE_PLAN_ANGLE)}° d’inclinaison.`],
      values: { planAngleDeg: deg(planAngle), ...(billboards ? { fadeDeg: deg(BILLBOARD_FADE) } : {}), treeOpacity: opacity ?? 'n/a' },
      now: tilted ? pitch > planAngle : undefined,
    },
    {
      id: 'crownsLeave',
      title: ['Flat crowns leave for the standing trees', 'Les couronnes plates cèdent la place aux arbres dressés'],
      condition: [
        `Past the plan angle by ${deg(CROWN_FREE_MARGIN)}° with the trees at ${CROWN_FREE_OPACITY.enter} opacity; the crowns come back at the plan angle itself or below ${CROWN_FREE_OPACITY.leave} opacity. One rule for the ground tiles and the towns' tree stamps.`,
        `Au-delà de l’angle de plan de ${deg(CROWN_FREE_MARGIN)}°, les arbres à une opacité de ${CROWN_FREE_OPACITY.enter} ; les couronnes reviennent à l’angle de plan lui-même ou sous une opacité de ${CROWN_FREE_OPACITY.leave}. Une seule règle pour les tuiles de sol et les tampons d’arbres des villes.`,
      ],
      values: { enterDeg: deg(planAngle + CROWN_FREE_MARGIN), leaveDeg: deg(planAngle), enterOpacity: CROWN_FREE_OPACITY.enter, leaveOpacity: CROWN_FREE_OPACITY.leave },
      now: crownsAway,
    },
    {
      id: 'crownFreeTiles',
      title: ['Crown-free ground per square', 'Sol sans couronnes par carré'],
      condition: [
        'A square of ground shows its crown-free tile only where every tree block it touches stands whole within the near tree distance, and the tile is fine enough for this look; elsewhere it keeps the flat crowns. The crown-free tile is baked ahead while the blocks fade in, so the swap lands in one frame.',
        'Un carré de sol montre sa tuile sans couronnes seulement là où chaque bloc d’arbres qu’il touche est dressé en entier dans la distance proche des arbres, et si la tuile est assez fine pour ce style ; ailleurs il garde les couronnes plates. La tuile sans couronnes est préparée pendant le fondu des blocs, pour que l’échange tienne en une image.',
      ],
      // The last tilted frame: squares the trees cover, those still drawn with their crowns (crown-free tile not baked
      // yet), and whether the tile atlas is full (groundLayer.ts drapeTiles.resolve, slotsFull).
      values: { footprintLimitMPerPx: footprint ?? 'none', ...(tilted && { coveredSquares: Number(layer('ground')?.treeCovered ?? 0), crownedUnderTrees: Number(layer('ground')?.crownsUnderTrees ?? 0), atlasFull: layer('ground')?.slotsFull === 1 }) },
      now: tilted ? Number(layer('ground')?.treeCovered ?? 0) > 0 && !Number(layer('ground')?.crownsUnderTrees ?? 0) : undefined,
    },
    {
      id: 'drape',
      title: ['Flat layers in the tilted view', 'Calques plats dans la vue inclinée'],
      condition: [
        'The flat layers that have a drape (water, land use and roads, the town plan) are baked into the map drape in the drawing order above and laid on the relief. During a tilted gesture the drape keeps the coverage it was baked for and re-bakes at rest.',
        'Les calques plats qui ont un drapé (eau, occupation du sol et routes, plan des villes) sont précalculés dans le drapé de carte dans l’ordre de dessin ci-dessus puis posés sur le relief. Pendant un geste en vue inclinée, le drapé garde la couverture de son précalcul et se recalcule à l’arrêt.',
      ],
      values: { draped: LIVE_LAYER_ORDER.filter(id => role(id, 'draped')).join(', ') || (known ? 'none' : 'n/a') },
    },
    {
      id: 'light',
      title: ['Light quality', 'Qualité Légère'],
      condition: [
        'Light drops the 3D trees, simplifies the roads, draws box buildings, and removes what the style lists as its costliest detail.',
        'La qualité Légère retire les arbres 3D, simplifie les routes, dessine des bâtiments en blocs et retire ce que le style déclare comme son détail le plus coûteux.',
      ],
      values: { quality: tiltedStack?.quality.effective ?? orbit.quality },
      now: light,
    },
  ];

  return {
    style: {
      preset: stack?.preset ?? plan.composition.recipe.preset,
      look: stack?.look ?? plan.composition.recipe.ground.look,
      variant: stack?.requestedVariant ?? plan.ground.style,
      effectiveVariant: stack?.effectiveVariant ?? plan.ground.style,
      quality: stack?.quality.effective ?? plan.quality,
      material: stack?.material.kind,
      modules: stack?.modules ?? [],
    },
    passes:
      (tiltedStack ?? stack)?.passes.map(pass => {
        const inputs = pass.inputs as { enabled?: boolean; visible?: boolean };
        const on = inputs.enabled ?? inputs.visible;
        return on === undefined ? { id: pass.id } : { id: pass.id, enabled: on };
      }) ?? [],
    plan: planRows,
    orbit: orbitRows,
    rules,
    camera: view && { tilted, pitchDeg: deg(pitch), yawDeg: deg(view.yaw ?? 0) },
  };
}
