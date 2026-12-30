/**
 * Map tools for the regional network: select, reshape, move, draw and delete roads; delete a river with its whole
 * upstream network. Geometry and native products are rewritten by ./networkEdits; this module only draws a world-
 * coordinate SVG overlay over the map, listens to the map's pointer events while a tool is active, and hands every
 * committed World to the host (which redraws it and makes it the saved project world).
 */
import type { World, Vec2, Polyline } from '../gen/types';
import type { View } from '../render/view';
import { screenToWorld } from '../render/view';
import type { V2Settings } from './contracts';
import { getLanguage, numberLocale, onLanguageChange, registerMessages, setText, translate } from './i18n';
import { getDistanceUnit, formatDistance, unitFactor, onUnitsChange } from './units';
import {
  ROAD_CLASS_ORDER,
  addRiver,
  addRoad,
  canDrawRiver,
  deleteRiver,
  deleteRoad,
  junctionPoints,
  pickTolerance,
  planRiverDeletion,
  refreshNaturalForest,
  replaceDrawnRiver,
  riverAt,
  roadAt,
  roadClassOf,
  setRoadClass,
  splitRoadWithGap,
  samePath,
  type RiverDeletionPlan,
  type RoadClass,
  MAX_RIVER_WIDTH,
} from './networkEdits';
import { chaikin, polylineLength } from '../gen/core/geom';
import { innerStreet, reshapeStreet, streetFronts } from './streetDrag';
import { clampRoadPoint, editableRoadGeometry, insideRoadMap, roadBorderPoint, sameRoadPoint, type RoadGeometry } from './roadControlModel';
import {
  addRoadEntries,
  bendRoadSpan,
  fixedRoadEndpoint,
  commitRoutedRoads,
  connectedRoadControls,
  deleteRoadEntry,
  entryForControl,
  insertRoadWaypoint,
  refreshRoadExitConnections,
  roadCutPieces,
  roadEntryDeletionPlan,
  roadExitReports,
  translatedRoadControls,
  withRoadExitReports,
} from './roadEditing';
import { ownsTextUndo } from './editHistory';
import { checkRoadEndpoint, roadClassWidthReason, roadNetworkReport, roadRebuildPlan, type RoadNetworkReport } from './roadNetworkCheck';
import { effectiveRegionalExits, REGIONAL_EXIT_CLASSES } from './regionalExits';
import { recordRoadOverrides, type RoadOverrides } from './roadOverrides';
import { regionKey } from './regionKeys';
import type { ExitCounts } from '../../../rust/bridge/settlements';
import RoadRouteWorker from './roadRoute.worker?worker';
import { wasmWorkerOptions } from '../../../rust/bridge/wasmThreads';
import { creationWater, previewRiverCourse, type RiverCourse } from './riverCoursePreview';
import { drawnRiverOf, riverCapability, RIVER_REASON } from './riverManualEdits';
import { createRiverCourse, insertRiverWaypoint, previewRiverReach, riverReachAnchors, savedRiverWaypoints, moveRiverReach } from './riverWaypoints';
import { runtimeWorkerOptions } from './platform';
import { namePresentation } from './mapPresentation';
import { presentName } from '../gen/names/displayNames';
import { editorButtonIcon, networkToolIcon } from './editorIcons';
import { confirmAction } from './actionDialog';
import { pickRadius } from './pickRadius';
import { handheldDevice } from '../../../rust/bridge/deviceClass';
import { editableRuralRoads } from './ruralRoadEditing';
import { editableUrbanRoads, syncUrbanRoadEdits, adoptUrbanRoad } from './urbanRoadEditing';
import { editableRoadIndex, identifyRoads, roadControlSegment, translatedRoadSegment, deleteRoadControlSegment } from './roadGestures';
import { nativeTerrainLayer } from './nativeProducts';

export type NetworkTool = 'off' | 'roads' | 'draw' | 'rivers' | 'riverDraw' | 'addRiver';
/** A displayed feature index, or the exact piece already located in the editable road graph. */
export type NetworkFeatureTarget = number | { graphIndex: number };
export interface NetworkEditorHost {
  /** The element the viewer draws in (`#map`): overlay parent and pointer source. */
  map: HTMLElement;
  /** Where the tool panel is mounted. */
  panel: HTMLElement;
  tools?: Exclude<NetworkTool, 'off'>[];
  getWorld(): World | undefined;
  /** Replace the displayed and saved world with an edited one (root: `applyDirectMapEdit`). */
  setWorld(world: World): void | Promise<void>;
  /** Marks a map whose rivers were edited: unlike road edits, the recipe cannot replay them. */
  riverEdited?(world: World): World;
  /** Called once on explicit session validation; undefined keeps the draft open. */
  prepareRoadEdit?(before: World, next: World, agreed: readonly string[]): Promise<World | undefined>;
  /** Current viewer camera (`client.viewer.getView()`). */
  getView(): View;
  /** The overlay maps the map through the top view: a tool started from a tilted or turned camera brings it down first. */
  planView?(): void;
  /** Enables the forest refresh after a river deletion. */
  getSettings?(): V2Settings;
  busy?(): boolean;
  /** Complete or close a terrain preview before editing a saved map. */
  resolvePreview?(): Promise<boolean> | undefined;
  toast?(message: string, error?: boolean): void;
  /** After a committed edit has been shown. */
  changed?(): void;
}
export interface NetworkEditor {
  /** Revalidate the selection against the current world and refresh the panel (call after any world change). */
  sync(): void;
  /** Focus a network tool on a known feature or the line nearest the point. */
  start(tool: Exclude<NetworkTool, 'off'>, focus?: Vec2, target?: NetworkFeatureTarget): boolean;
  stop(): void;
  /** Takes back or replays one of its own steps, or the last point of a drawing; false when the last change of the map is not its own. */
  history(redo: boolean): Promise<boolean>;
  active(): boolean;
  pending(): boolean;
  validate(): Promise<boolean>;
  cancel(): Promise<boolean>;
  tool(): NetworkTool;
  /** Map point in world metres for a client position, with the host's view. */
  toWorld(clientX: number, clientY: number): Vec2;
  destroy(): void;
}

const copy = (en: string, fr: string): string => {
  registerMessages({ [en]: { en, fr } });
  return en;
};
const T = {
  checkNetwork: copy('Check network', 'Vérifier le réseau'),
  networkOk: copy('No dead end or loose road found.', 'Aucune impasse ni route isolée.'),
  networkIssues: copy('{n} network warnings, {s} on this road.', '{n} alertes réseau, dont {s} sur cette route.'),
  networkJunctions: copy('{n} junctions.', '{n} carrefours.'),
  bendLeft: copy('Bend left', 'Courber à gauche'),
  bendRight: copy('Bend right', 'Courber à droite'),
  endSnapped: copy('Road end joined to the network.', 'Extrémité raccordée au réseau.'),
  rebuildTitle: copy('Rebuild town blocks', 'Reconstruire des îlots'),
  rebuildBlocks: copy('{town}: {n} blocks will be rebuilt.', '{town} : {n} îlots seront reconstruits.'),
  rebuildConfirm: copy('Validate and rebuild', 'Valider et reconstruire'),
  title: copy('Regional network', 'Réseau régional'),
  autoHint: copy(
    'Click the start, then double-click the end (a settlement, a junction or any point): the road is routed between them. Single clicks in between add waypoints. Enter on the map finishes the road. Esc cancels the trace. Click outside the map to finish at a regional entry.',
    'Cliquez le départ, puis double-cliquez l’arrivée (localité, carrefour ou point libre) : la route est tracée entre les deux. Les clics intermédiaires ajoutent des étapes. Entrée sur la carte termine la route. Échap annule le tracé. Cliquez hors carte pour terminer sur une entrée régionale.',
  ),
  routing: copy('Calculating the route over the terrain…', 'Calcul du parcours sur le relief…'),
  noRoute: copy('No road route could be found between these points.', 'Aucun parcours praticable entre ces deux points. Choisissez une autre arrivée.'),
  roads: copy('Edit roads', 'Modifier les routes'),
  draw: copy('Draw a road', 'Tracer une route'),
  rivers: copy('Edit rivers', 'Modifier les rivières'),
  riverDraw: copy('Draw a river', 'Tracer une rivière'),
  finishRiver: copy('Finish river', 'Terminer la rivière'),
  riverAdded: copy('River added.', 'Rivière ajoutée.'),
  riverDrawHint: copy('Place points from the source downstream, then finish the river.', 'Placez les points de la source vers l’aval, puis terminez la rivière.'),
  riverWidth: copy('Channel width', 'Largeur du cours d’eau'),
  riverDrawUnavailable: copy('Use vector hydrology or a terrain without automatic rivers to draw a river.', 'Utilisez l’hydrologie vectorielle ou un terrain sans rivières automatiques pour tracer une rivière.'),
  idle: copy(
    'Choose a tool, then work on the map. Edits apply directly to this map and are saved with the complete project; regenerating the region replaces them.',
    'Choisissez un outil puis travaillez sur la carte. Les modifications s’appliquent directement à cette carte et sont enregistrées dans le projet complet ; régénérer la région les remplace.',
  ),
  roadsHint: copy(
    'Click: select a line or point. Shift+click or hold: select a segment. Drag a point to reshape; double-click or Alt+drag the line to add a point. Right-click a point to remove it. Delete removes the selection.',
    'Clic : ligne ou point. Maj+clic ou appui long : segment. Glissez un point pour modifier le tracé ; double-clic ou Alt+glisser sur la ligne pour ajouter un point. Clic droit sur un point pour le retirer. Suppr retire la sélection.',
  ),
  addPoint: copy('Add a waypoint', 'Ajouter une étape'),
  addHint: copy('Click the selected road where you want a new waypoint. Esc cancels.', 'Cliquez sur la route à l’endroit où ajouter une étape. Échap annule.'),
  addRiver: copy('Place a source', 'Poser une source'),
  creationHint: copy('Click dry land: the river finds its own way down to the nearest water or to the edge of the map.', 'Cliquez sur la terre ferme : la rivière trouve elle-même son chemin jusqu’à l’eau la plus proche ou jusqu’au bord de la carte.'),
  moveSource: copy('Move the source', 'Déplacer la source'),
  moveSourceHint: copy('Click the new place of the source.', 'Cliquez le nouvel emplacement de la source.'),
  sourceMoved: copy('Source moved.', 'Source déplacée.'),
  created: copy('River created.', 'Rivière créée.'),
  riversHint: copy('Point at a river to highlight it, click to select it with its tributaries and channels. Delete removes the selection.', 'Survolez une rivière pour la repérer, cliquez pour la sélectionner avec ses affluents et ses bras. Suppr retire la sélection.'),
  riverPreviewing: copy('Tracing the course downhill…', 'Calcul du cours vers l’aval…'),
  rerouteRiver: copy('Reroute a reach', 'Dévier un tronçon'),
  riverReshapeUnavailable: copy('Regenerate the terrain to reshape rivers on this map.', 'Régénérez le relief pour remodeler les rivières de cette carte.'),
  riverReach: copy('River reach', 'Tronçon de rivière'),
  waypointsHint: copy(
    'Choose a reach, then click the map to add a waypoint where it falls along the course. Drag a waypoint to move it; right-click or Delete removes it. The blue line previews the course the water takes downhill. Both anchors stay fixed.',
    'Choisissez un tronçon, puis cliquez sur la carte pour ajouter un point de passage à sa place le long du cours. Glissez un point pour le déplacer ; clic droit ou Suppr le retire. La ligne bleue prévisualise le cours de l’eau vers l’aval. Les deux extrémités restent fixes.',
  ),
  applyRiver: copy('Apply course', 'Appliquer le tracé'),
  riverMoved: copy('River course, bed and crossings updated.', 'Tracé, lit de rivière et franchissements mis à jour.'),
  road: copy('Road {n}', 'Route {n}'),
  roadInfo: copy('{distance} · {points} handles', '{distance} · {points} poignées'),
  cls: copy('Class', 'Catégorie'),
  width: copy('Width (m)', 'Largeur (m)'),
  deleteRoad: copy('Delete road', 'Supprimer la route'),
  removePoint: copy('Remove point', 'Retirer le point'),
  deselect: copy('Deselect', 'Désélectionner'),
  points: copy('{n} points', '{n} points'),
  finish: copy('Finish road', 'Terminer la route'),
  cancel: copy('Cancel', 'Annuler'),
  riverPlan: copy('{name} and {n} upstream or side channels', '{name} et {n} affluents ou bras'),
  riverOnly: copy('{name} alone', '{name} seule'),
  aRiver: copy('This river', 'Cette rivière'),
  throughLakes: copy('Also follow rivers that feed it through a lake', 'Suivre aussi les rivières qui l’alimentent à travers un lac'),
  deleteRiver: copy('Delete river and tributaries', 'Supprimer la rivière et ses affluents'),
  working: copy('Updating the map…', 'Mise à jour de la carte…'),
  forest: copy('Regrowing the forest over the former bed…', 'Reboisement de l’ancien lit…'),
  roadDeleted: copy('Road deleted.', 'Route supprimée.'),
  roadAdded: copy('Road added.', 'Route ajoutée.'),
  riverDeleted: copy('River deleted with {n} channels. Rebuild the towns on its banks to update their waterfront.', 'Rivière supprimée avec {n} chenaux. Reconstruisez les villes riveraines pour mettre à jour leurs rives.'),
  noWorld: copy('Create the terrain first.', 'Créez d’abord le terrain.'),
  overlay: copy('Network editing overlay', 'Calque d’édition du réseau'),
  highway: copy('Highway', 'Grande route'),
  main: copy('Main road', 'Route principale'),
  local: copy('Local road', 'Route locale'),
  track: copy('Track', 'Chemin'),
  trail: copy('Trail', 'Sentier'),
  cutPoint: copy('Cut the road here', 'Couper la route ici'),
  entry: copy('Regional entry', 'Entrée régionale'),
  deleteEntry: copy('Delete regional entry and its road', 'Supprimer l’entrée régionale et sa route'),
  confirmEntry: copy('Delete this regional entry and its road? Shared road sections will be kept.', 'Supprimer cette entrée régionale et sa route ? Les tronçons partagés seront conservés.'),
  cutPreview: copy('The red gap previews the road cut. Click the scissors to apply.', 'L’interruption rouge prévisualise la coupure. Cliquez sur les ciseaux pour l’appliquer.'),
  undo: copy('Undo road edit', 'Annuler la modification de route'),
  undoRiver: copy('Undo river edit', 'Annuler la modification de rivière'),
  redoRiver: copy('Redo river edit', 'Rétablir la modification de rivière'),
  riverRestored: copy('River edit undone.', 'Modification de rivière annulée.'),
  riverDeletedAgain: copy('River edit reapplied.', 'Modification de rivière réappliquée.'),
  riverMapChanged: copy('The map changed. Select the river again.', 'La carte a changé. Sélectionnez à nouveau la rivière.'),
  finishRoadsFirst: copy('Finish or cancel the road edits before editing rivers.', 'Terminez ou annulez l’édition des routes avant de modifier les rivières.'),
  editDrawnRiver: copy('Edit drawn course', 'Modifier le tracé'),
  drawnRiverHint: copy(
    'Click to add points after the last one, drag a point to move it, right-click a point to remove it. Finish replaces the drawn river.',
    'Cliquez pour ajouter des points après le dernier, glissez un point pour le déplacer, clic droit sur un point pour le retirer. Terminer remplace la rivière tracée.',
  ),
  riverReshaped: copy('Drawn river updated.', 'Rivière tracée mise à jour.'),
  riverConvertHint: copy('Drawing here converts the grid drainage into an editable vector network; the original rivers are kept as lines.', 'Tracer ici convertit le drainage en grille en réseau vectoriel modifiable ; les rivières d’origine sont conservées comme lignes.'),
  noSourceReason: copy(
    'Rivers from a source need the vector hydrology replay data; regenerate the terrain with vector hydrology to enable them.',
    'Les rivières depuis une source demandent les données de rejeu de l’hydrologie vectorielle ; régénérez le relief en hydrologie vectorielle pour les activer.',
  ),
  packedReason: copy('This map keeps packed legacy hydrology. Regenerate the terrain with vector hydrology to draw or move rivers.', 'Cette carte garde une hydrologie ancienne compactée. Régénérez le relief en hydrologie vectorielle pour tracer ou déplacer des rivières.'),
  noNativeReason: copy('This map has no retained terrain data. Regenerate the terrain to edit its rivers.', 'Cette carte n’a pas conservé ses données de relief. Régénérez le relief pour modifier ses rivières.'),
  deletedValley: copy('This course runs into the valley of a deleted river. Choose a source that drains to existing water.', 'Ce cours rejoint la vallée d’une rivière supprimée. Choisissez une source qui se déverse dans une eau existante.'),
  deletedReceiver: copy('This source drains into a deleted river. Choose a source that reaches existing water.', 'Cette source se déverse dans une rivière supprimée. Choisissez une source qui atteint une eau existante.'),
  deletedReroute: copy('This course now drains into a deleted river. Keep the waypoints closer to the current bed.', 'Ce cours se déverse désormais dans une rivière supprimée. Rapprochez les points de passage du lit actuel.'),
  drawnOnly: copy('Only a drawn river can be reshaped point by point.', 'Seule une rivière tracée peut être remodelée point par point.'),
  redo: copy('Redo road edit', 'Rétablir la modification de route'),
  reroll: copy('Reroll route', 'Autre trajet'),
  sameRoute: copy('This search found the same practicable route.', 'Cette recherche a retrouvé le même trajet praticable.'),
  validate: copy('Finish Editing', 'Terminer l’édition'),
  cancelEdits: copy('Cancel road edits', 'Annuler l’édition des routes'),
  continueEdits: copy('Continue road editing', 'Continuer l’édition des routes'),
  pending: copy('Road editing in progress · settlements update when you validate.', 'Édition des routes en cours · les localités seront mises à jour à la validation.'),
  lineSelected: copy('Line selected', 'Ligne sélectionnée'),
  pointSelected: copy('Point selected', 'Point sélectionné'),
  segmentSelected: copy('Segment selected', 'Segment sélectionné'),
  changedOne: copy('1 edit · Ctrl+Z to undo', '1 modification · Ctrl+Z pour annuler'),
  changed: copy('{n} edits · Ctrl+Z to undo', '{n} modifications · Ctrl+Z pour annuler'),
  pointAdded: copy('Control point added.', 'Point de contrôle ajouté.'),
  pointRemoved: copy('Control point removed.', 'Point de contrôle retiré.'),
  roadMoved: copy('Road updated.', 'Route mise à jour.'),
  roadCut: copy('Road cut into two lines.', 'Route coupée en deux lignes.'),
  segmentRemoved: copy('Road segment deleted.', 'Segment de route supprimé.'),
  complete: copy('Road edits applied.', 'Modifications des routes appliquées.'),
  undone: copy('Road edit undone.', 'Modification de route annulée.'),
  redone: copy('Road edit restored.', 'Modification de route rétablie.'),
  // Phones and tablets have no keyboard: these hints name the touch gestures and the on-screen buttons instead.
  touchAutoHint: copy(
    'Tap to place waypoints. Tap the last point or Finish road to finish. Tap outside the map to finish at a regional entry.',
    'Touchez pour poser les points de passage. Touchez le dernier point ou Terminer la route pour terminer. Touchez hors carte pour terminer sur une entrée régionale.',
  ),
  touchRoadsHint: copy(
    'Tap: select line or point. Double-tap: add a point, or select the line from a point. Hold: select a segment. Remove point and Delete road remove them.',
    'Toucher : ligne ou point. Double toucher : ajouter un point, ou revenir du point à la ligne. Appui long : segment. Retirer le point et Supprimer la route les retirent.',
  ),
  touchAddHint: copy('Tap the selected road where you want a new waypoint. Tap Add a waypoint again to cancel.', 'Touchez la route à l’endroit où ajouter une étape. Touchez de nouveau Ajouter une étape pour annuler.'),
  touchChangedOne: copy('1 edit · ↶ to undo', '1 modification · ↶ pour annuler'),
  mixed: copy('Other edits followed these roads: take them back one by one with Undo.', 'D’autres retouches ont suivi ces routes : annulez-les une par une.'),
  kept: copy('Your drawing is kept: take its tool again to finish it.', 'Votre tracé est gardé : reprenez son outil pour le terminer.'),
  touchChanged: copy('{n} edits · ↶ to undo', '{n} modifications · ↶ pour annuler'),
};
const CLASS_LABEL: Record<RoadClass, string> = { highway: T.highway, main: T.main, local: T.local, track: T.track, trail: T.trail };
const SVG = 'http://www.w3.org/2000/svg';
const SNAP_PX = 12,
  CLICK_PX = 5;
/** The classes from the least to the greatest: stroke, width in pixels, dashes (the swatches of regionalExitsPanel.css). */
const CLASS_LINES: readonly [RoadClass, string, number, string?][] = [
  ['trail', '#b08d63', 1.2, '3 4'],
  ['track', '#b08d63', 1.6, '7 4'],
  ['local', '#fff8e6', 2],
  ['main', '#f2a33a', 3],
  ['highway', '#d8342c', 4],
];
const GOLD = '#dcb86f',
  INK = '#26271f',
  PAPER = '#f7f0dc',
  DANGER = '#d9725a';
const STYLE_ID = 'v2-network-editor-style';
const CSS = `.v2-network-editor{display:grid;gap:9px;margin:12px 0;padding:12px;border:1px solid #dcb86f33;border-radius:7px;background:#ffffff05}
.v2-network-editor .v2-network-tools{display:flex;gap:5px;flex-wrap:wrap}.v2-network-editor .v2-network-tools button{flex:1 1 30%;font-size:11px;padding:7px 8px}
.v2-network-editor button[aria-pressed=true]{border-color:#dcb86f88;background:#dcb86f1c;color:var(--gold)}
.v2-network-editor .v2-network-detail{display:grid;gap:8px}.v2-network-editor .v2-network-detail:empty{display:none}
.v2-network-editor .v2-network-row{display:flex;gap:6px;flex-wrap:wrap;align-items:center}.v2-network-editor .v2-network-row button{font-size:11px;padding:7px 10px}
.v2-network-editor label{display:grid;gap:4px;font-size:10px;color:var(--muted)}.v2-network-editor label.checkline{display:flex;align-items:center;gap:7px}
.v2-network-editor select,.v2-network-editor input[type=number]{width:100%;min-width:0;background:var(--field);color:inherit;border:1px solid var(--line);border-radius:6px;padding:6px 8px}
.v2-network-editor .danger{border-color:#dd977d66;color:#ffd7c1}.v2-network-editor strong{font-weight:500;font-size:12px}
.v2-network-overlay{position:absolute;inset:0;width:100%;height:100%;z-index:1;pointer-events:none;overflow:hidden;touch-action:none;user-select:none}
.v2-network-overlay [data-role]{pointer-events:all}.v2-network-overlay [data-role=road]{pointer-events:stroke;cursor:move}
.v2-network-overlay [data-role=vertex],.v2-network-overlay [data-role=river-waypoint]{cursor:grab}.v2-network-overlay [data-role=draw-last]{cursor:pointer}
.v2-network-overlay [data-role=segment]{pointer-events:stroke;cursor:move}.v2-network-overlay [aria-disabled=true]{opacity:.4;cursor:default}
.v2-network-overlay[data-adding=true] [data-role=road]{cursor:crosshair}
.v2-network-overlay [role=button]{cursor:pointer}.v2-network-overlay [data-fixed=true]{cursor:default}
.v2-network-banner{position:absolute;top:84px;left:50%;transform:translateX(-50%);z-index:2;max-width:min(560px,80%);padding:8px 13px;font-size:11px;line-height:1.5;pointer-events:none;text-align:center}
.canvas-wrap.v2-network-active canvas{cursor:crosshair}.canvas-wrap.v2-network-active[data-network-hover=true] canvas{cursor:pointer}
.v2-network-shortcuts{position:absolute;left:22px;top:125px;z-index:4;display:flex;gap:4px;padding:4px}
.v2-network-shortcuts button{font-size:11px;padding:6px 9px}
.v2-network-shortcuts button[aria-pressed=true]{color:#ffdc93;border-color:#dcb86f;background:#665435}
.v2-road-session{position:absolute;bottom:140px;left:22px;z-index:5;display:flex;align-items:center;gap:7px;padding:10px;width:290px;max-width:calc(100% - 24px);flex-wrap:wrap;border:1px solid #dcb86f66;border-radius:8px;pointer-events:auto}.map-bottom>.v2-road-session{bottom:calc(100% + 12px);left:0}.v2-road-session[hidden]{display:none}.v2-road-session span{font-size:11px;line-height:1.4;width:100%}.v2-road-session button{font-size:11px;padding:8px 11px}.v2-road-session [data-road-validate]{order:-1;width:100%;padding:14px 12px;font-size:16px;font-weight:600}.v2-road-session [data-road-feedback]{color:#ffdc93;max-height:64px;overflow:auto}
@media(max-width:720px){.v2-network-shortcuts{left:12px;top:195px}}`;

const fmt = (template: string, values: Record<string, string | number>): string =>
  translate(template).replace(/\{(\w+)\}/g, (_, key: string) => {
    const v = values[key];
    return typeof v === 'number' ? v.toLocaleString(numberLocale(), { maximumFractionDigits: 2 }) : String(v ?? '');
  });
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  return node;
};
const svgEl = (tag: string, attrs: Record<string, string | number>): SVGElement => {
  const node = document.createElementNS(SVG, tag) as SVGElement;
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  return node;
};
const pathData = (path: readonly Vec2[]): string => path.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join('');

type Drag = { fronts?: ReturnType<typeof streetFronts>; kind: 'vertex' | 'road' | 'segment'; pointer: number; road: number; index: number; base: Polyline; controls: Polyline; inserted?: boolean; origin: Vec2; moved: boolean; start: Vec2; lineTap: boolean };
/** `shown`: the map as the page had it, before the editable graph was made from it. */
type HistoryState = { world: World; shown: World; exits: Partial<ExitCounts> | undefined; roadsDisabled: boolean; hadRegion: boolean; hadRoads: boolean; roadOverrides?: RoadOverrides; selected: number; vertex: number; segment: number };
type RiverDraft = { reach: number; anchors: Vec2[]; points: Vec2[]; selected: number };
type HistoryEdit = { before: HistoryState; after: HistoryState; riverEdit?: boolean; validated?: boolean; session?: { before: HistoryState; start: number } };

/** One live editor per map and tool family: a second mount replaces the first instead of doubling every gesture. */
const mountedEditors = new WeakMap<HTMLElement, Map<string, NetworkEditor>>();
export function mountNetworkEditor(host: NetworkEditorHost): NetworkEditor {
  const modeToken = host.tools?.includes('rivers') ? 'network:rivers' : `network:${host.tools?.join('-') ?? 'all'}`;
  const mountedHere = mountedEditors.get(host.map) ?? new Map<string, NetworkEditor>();
  mountedEditors.set(host.map, mountedHere);
  mountedHere.get(modeToken)?.destroy();
  const touch = handheldDevice(),
    autoHint = touch ? T.touchAutoHint : T.autoHint,
    roadsHint = touch ? T.touchRoadsHint : T.roadsHint,
    addHint = touch ? T.touchAddHint : T.addHint;
  if (!document.getElementById(STYLE_ID)) {
    const style = el('style');
    style.id = STYLE_ID;
    style.textContent = CSS;
    document.head.append(style);
  }
  // ---- panel
  const box = el('section', 'v2-network-editor'),
    eyebrow = el('span', 'eyebrow'),
    tools = el('div', 'v2-network-tools'),
    hint = el('p', 'hint'),
    detail = el('div', 'v2-network-detail');
  setText(eyebrow, T.title);
  tools.setAttribute('role', 'toolbar');
  const toolButtons = (host.tools ?? (['roads', 'draw', 'rivers'] as const)).map(tool => {
    const button = el('button');
    button.type = 'button';
    button.dataset.networkTool = tool;
    setText(button, T[tool]);
    networkToolIcon(button, tool);
    button.onclick = () => void activate(tool);
    tools.append(button);
    return button;
  });
  box.append(eyebrow, tools, hint, detail);
  host.panel.append(box);
  // ---- overlay
  const svg = document.createElementNS(SVG, 'svg');
  const hoverLayer = svgEl('g', {}),
    riverDrawLayer = svgEl('g', {}),
    riverDrawPath = line([], '#75c5df', 4, { 'stroke-dasharray': '6 4' });
  riverDrawLayer.append(riverDrawPath);
  svg.classList.add('v2-network-overlay');
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('aria-label', translate(T.overlay));
  svg.toggleAttribute('hidden', true);
  const banner = el('div', 'v2-network-banner glass');
  banner.hidden = true;
  banner.setAttribute('role', 'status');
  host.map.append(svg, banner);
  const sessionBar = el('div', 'v2-road-session glass'),
    sessionHint = el('span'),
    feedback = el('span'),
    validateButton = el('button'),
    cancelButton = el('button'),
    continueButton = el('button');
  feedback.dataset.roadFeedback = '';
  feedback.setAttribute('role', 'status');
  feedback.setAttribute('aria-live', 'polite');
  sessionBar.dataset.roadSession = '';
  sessionBar.hidden = true;
  sessionBar.setAttribute('role', 'region');
  sessionBar.setAttribute('aria-label', translate(T.validate));
  validateButton.type = cancelButton.type = continueButton.type = 'button';
  validateButton.className = 'primary';
  validateButton.dataset.roadValidate = '';
  cancelButton.dataset.roadCancel = '';
  continueButton.dataset.roadContinue = '';
  validateButton.onclick = () => void validateSession();
  cancelButton.onclick = () => void cancelSession();
  continueButton.onclick = () => start('roads');
  sessionBar.append(sessionHint, feedback, continueButton, cancelButton, validateButton);
  if (host.tools?.includes('roads')) (host.map.parentElement?.querySelector('.map-bottom') ?? host.map.parentElement)?.append(sessionBar);
  // Quick actions stay on the map even when the stage controls are collapsed.
  const shortcuts = host.tools?.includes('roads') ? el('div', 'v2-network-shortcuts glass') : undefined;
  const quickButtons: HTMLButtonElement[] = [];
  if (shortcuts) {
    shortcuts.setAttribute('role', 'toolbar');
    for (const tool of ['roads', 'draw'] as const)
      if (host.tools?.includes(tool)) {
        const b = el('button');
        b.type = 'button';
        b.dataset.networkQuick = tool;
        setText(b, T[tool]);
        networkToolIcon(b, tool);
        b.onclick = () => void activate(tool);
        shortcuts.append(b);
        quickButtons.push(b);
      }
    host.map.parentElement?.append(shortcuts);
  }

  // Network check results, computed only on request and kept for the world they describe (never while dragging/idle).
  let networkCheck: { world: World; report: RoadNetworkReport } | undefined;
  let current: NetworkTool = 'off',
    selected = -1,
    activeVertex = -1,
    activeSegment = -1,
    drag: Drag | undefined,
    working = false,
    status = '',
    lastFeedback = '';
  let holdTimer: ReturnType<typeof setTimeout> | undefined,
    lastDoubleAt = -Infinity;
  const clearHold = () => {
    clearTimeout(holdTimer);
    holdTimer = undefined;
  };
  const announce = (message: string) => {
    lastFeedback = translate(message);
    feedback.textContent = lastFeedback;
  };
  let draft: Polyline = [],
    cursor: Vec2 | undefined,
    drawClass: RoadClass = 'local';
  let drawVariant = 0;
  /** A drawing left for another tool before its end, given back when its own tool is taken again. */
  let kept: { tool: NetworkTool; points: Polyline; cls: RoadClass; variant: number; river?: { id: number }; seed: unknown; mapSize: number } | undefined;
  let addingPoint = false;
  let cancelRouting: (() => void) | undefined,
    preview: RoadGeometry | undefined,
    previewError = false,
    previewTimer: ReturnType<typeof setTimeout> | undefined;
  let pendingControls: { road: number; controls: Polyline } | undefined;
  let previewToken = 0,
    previewRequest: number | undefined,
    cutPreview = false;
  let routeWorker: Worker | undefined,
    routeWorld: World | undefined,
    nextRouteRequest = 0,
    nextTerrainToken = 0;
  const terrainTokens = new WeakMap<object, number>();
  const routeCallbacks = new Map<number, { worker: Worker; done: (data: RoadGeometry) => void; failed: (error: Error) => void }>();
  const undoStack: HistoryEdit[] = [],
    redoStack: HistoryEdit[] = [];
  let sessionBefore: HistoryState | undefined,
    sessionHistoryStart = 0;
  let knownWorld = host.getWorld();
  let plan: { world: World; plan: RiverDeletionPlan } | undefined,
    throughLakes = true;
  /** The way down from the source under the cursor, or from the one just placed. */
  let creation: { world: World; course: RiverCourse } | undefined;
  /** The source cell of the river whose source is being moved. */
  let movingSource: number | undefined;
  const isRiverToolName = (tool: NetworkTool) => tool === 'rivers' || tool === 'riverDraw' || tool === 'addRiver';
  const isRiverTool = () => isRiverToolName(current);
  /** A drawn river reopened in the draw tool: finishing replaces it instead of adding a second one. */
  let drawnEdit: { id: number } | undefined;
  let riverDraft: RiverDraft | undefined;
  let keptReach: { cells: number[]; reach: number; points: Vec2[]; seed: World['seed']; mapSize: number } | undefined;
  let riverDrag: { pointer: number; index: number; start: Vec2; moved: boolean } | undefined;
  /** The native reroute of the draft's reach, shown before it is applied. */
  let riverPreview: { edit: RiverDraft; path: Vec2[]; error?: string } | undefined,
    riverPreviewToken = 0,
    riverPreviewTimer: ReturnType<typeof setTimeout> | undefined;
  /** The line under the pointer (mouse and pen only), resolved once per frame from the last pointer position. */
  let hover: { kind: 'road' | 'river'; index: number } | undefined, hoverAt: { p: Vec2; type: string } | undefined;
  let suppressClick = false;
  let lastLineTap: { time: number; road: number; point: Vec2; vertex: number } | undefined;
  /** The last press on the map, and its pointer type (the pick radius of the click and double click it makes). */
  let downAt: { x: number; y: number; type: string } | undefined,
    frame = 0,
    overlayDirty = false,
    lastBox = '',
    classCache: { roads: World['roads']; lines: SVGElement[] } | undefined,
    junctionCache: { world: World; points: ReturnType<typeof junctionPoints> } | undefined;

  const editable = (w: World) => identifyRoads(editableUrbanRoads(editableRuralRoads(w)));
  const world = (): World | undefined => {
    const w = host.getWorld();
    // Building the editable road graph is only needed while a road tool or a pending road session uses it. River tools
    // edit the displayed world itself: committing the derived road view would make the next sync see a "changed" map
    // and drop the river undo history.
    return w && host.tools?.includes('roads') && ((current !== 'off' && !isRiverTool()) || sessionBefore) ? editable(w) : w;
  };
  const scale = (): number => host.getView().scale;
  let riverWidth = 12;
  async function activate(tool: Exclude<NetworkTool, 'off'>): Promise<void> {
    // Asked again: the tool and what is being drawn with it stay.
    if (current === tool) return;
    const preview = host.resolvePreview?.();
    if (!preview || (await preview)) start(tool);
  }
  function toWorld(clientX: number, clientY: number): Vec2 {
    const rect = host.map.getBoundingClientRect(),
      [x, y] = screenToWorld(host.getView(), rect.width, rect.height, clientX - rect.left, clientY - rect.top);
    return { x, y };
  }
  const junctions = (w: World): ReturnType<typeof junctionPoints> => {
    if (junctionCache?.world !== w) junctionCache = { world: w, points: junctionPoints(w) };
    return junctionCache.points;
  };
  /** Resolve the attachment before routing. Zoom changes must not move either end on commit. */
  function snapTarget(w: World, p: Vec2): Vec2 | undefined {
    const snap = SNAP_PX / scale();
    let best: Vec2 | undefined,
      distance = snap;
    for (const j of junctions(w)) {
      const d = Math.hypot(j.point.x - p.x, j.point.y - p.y);
      if (d <= distance) {
        distance = d;
        best = j.point;
      }
    }
    if (best) return best;
    for (const town of w.settlements ?? []) {
      const d = Math.hypot(town.center.x - p.x, town.center.y - p.y);
      if (d <= distance) {
        distance = d;
        best = junctions(w).find(j => j.site === town.key)?.point ?? town.center;
      }
    }
    if (best) return best;
    const hit = roadAt(w, p, snap);
    return hit && hit.distance <= snap ? hit.point : undefined;
  }
  const fail = (error: unknown): void => {
    const message = translate(error instanceof Error ? error.message : String(error));
    announce(message);
    host.toast?.(message, true);
  };
  const exitSettings = (): Partial<ExitCounts> | undefined => {
    const exits = host.getSettings?.().region?.roads?.exits;
    return exits ? { ...exits } : undefined;
  };
  function restoreExitSettings(exits: Partial<ExitCounts> | undefined, disabled = false): void {
    const s = host.getSettings?.();
    if (!s) return;
    if (disabled) {
      s.region ??= {};
      s.region.roads = null;
      return;
    }
    if (exits) {
      s.region ??= {};
      s.region.roads ??= {};
      s.region.roads.exits = { ...exits };
    } else if (s.region?.roads) delete s.region.roads.exits;
    else if (s.region?.roads === null) s.region.roads = {};
  }
  function updateExitCounts(before: World, next: World): string | undefined {
    const s = host.getSettings?.();
    if (!s) return;
    const counts = effectiveRegionalExits(s),
      exits: Partial<ExitCounts> = s.region?.roads === null ? { highway: 0, main: 0, local: 0, track: 0 } : { ...exitSettings() };
    let changed = false;
    for (const cls of REGIONAL_EXIT_CLASSES) {
      const delta = roadExitReports(next).filter(e => e.requested === cls).length - roadExitReports(before).filter(e => e.requested === cls).length;
      if (delta) {
        exits[cls] = Math.max(0, counts[cls] + delta);
        changed = true;
      }
    }
    if (changed) {
      if (REGIONAL_EXIT_CLASSES.reduce((n, cls) => n + (exits[cls] ?? counts[cls]), 0) > 16) throw new Error('At most 16 regional road exits can be requested.');
      const matched = host.tools?.includes('roads') && typeof before.stats['v2.planKey'] === 'string' && before.stats['v2.planKey'] === regionKey(s);
      restoreExitSettings(exits);
      if (matched) return regionKey(s);
    }
  }
  const historyState = (world: World): HistoryState => {
    const settings = host.getSettings?.();
    return {
      world,
      shown: host.getWorld() ?? world,
      exits: exitSettings(),
      roadsDisabled: settings?.region?.roads === null,
      hadRegion: !!settings?.region,
      hadRoads: settings?.region?.roads !== undefined,
      roadOverrides: settings?.roadOverrides,
      selected,
      vertex: activeVertex,
      segment: activeSegment,
    };
  };
  function restoreRoadRecipe(entry: HistoryState): void {
    restoreExitSettings(entry.exits, entry.roadsDisabled);
    const settings = host.getSettings?.();
    if (!settings || !host.tools?.includes('roads')) return;
    if (!entry.hadRoads && settings.region?.roads && !Object.keys(settings.region.roads).length) delete settings.region.roads;
    if (!entry.hadRegion && settings.region && !Object.keys(settings.region).length) delete settings.region;
    if (entry.roadOverrides) settings.roadOverrides = entry.roadOverrides;
    else delete settings.roadOverrides;
  }
  const pending = (): boolean => !!sessionBefore && host.getWorld()?.roads !== sessionBefore.shown.roads && world() !== sessionBefore.world;
  /** Other edits of the map came between or after those of the session: giving its first map back would lose them. */
  function mixed(): boolean {
    const steps = undoStack.slice(sessionHistoryStart);
    return !!steps.length && (steps.at(-1)!.after.shown !== host.getWorld() || steps.some((step, i) => i > 0 && steps[i - 1].after.shown !== step.before.shown));
  }
  /** Another edit, or an undo of the page, shows a map with the roads of one of the session's steps: the session goes on from there. */
  function followSession(shown: World): boolean {
    if (!sessionBefore) return false;
    const steps = [...undoStack.slice(sessionHistoryStart), ...[...redoStack].reverse()],
      done = steps.map(step => step.after.shown.roads).lastIndexOf(shown.roads) + 1;
    if (!done && shown.roads !== sessionBefore.shown.roads) return false;
    if (steps.slice(0, done).some(step => step.validated)) return false;
    undoStack.splice(sessionHistoryStart, undoStack.length, ...steps.slice(0, done));
    redoStack.splice(0, redoStack.length, ...steps.slice(done).reverse());
    return true;
  }
  function clearSession(): void {
    sessionBefore = undefined;
    sessionHistoryStart = undoStack.length;
  }
  async function commit(next: World, message?: string, after?: (w: World) => void, streetTown?: string): Promise<void> {
    if (host.busy?.()) return;
    const source = world();
    if (!source) return;
    const before = historyState(source);
    const riverEdit = isRiverTool();
    // A single interior street gesture also moves its bordering blocks.
    // Keep an already pending multi-road session together until Validate.
    const liveTown = streetTown && host.prepareRoadEdit && !pending() ? streetTown : undefined;
    if (!riverEdit && host.tools?.includes('roads') && !pending() && !liveTown) {
      sessionBefore = before;
      sessionHistoryStart = undoStack.length;
    }
    working = true;
    status = T.working;
    render();
    try {
      const settings = host.tools?.includes('roads') ? host.getSettings?.() : undefined;
      if (riverEdit) next = host.riverEdited?.(next) ?? next;
      const edited = next;
      const updatedPlan = riverEdit ? undefined : updateExitCounts(source, next);
      if (!riverEdit && host.tools?.includes('roads')) {
        next = identifyRoads(syncUrbanRoadEdits(editableRuralRoads(next), source));
        if (settings) {
          settings.roadOverrides = recordRoadOverrides(settings.roadOverrides, source, next, before.roadsDisabled);
          if (updatedPlan) next.stats = { ...next.stats, 'v2.planKey': updatedPlan };
        }
      }
      if (liveTown) {
        const updated = await host.prepareRoadEdit!(source, next, [liveTown]);
        if (!updated) {
          restoreRoadRecipe(before);
          return;
        }
        next = editable(updated);
      }
      await host.setWorld(next);
      knownWorld = next;
      after?.(next);
      const selectedRoad = edited.roads?.[selected];
      if (selectedRoad?.editorId) {
        const id = selectedRoad.editorId;
        selected = next.roads?.findIndex(r => r.editorId === id || r.editorId?.startsWith(id + ':')) ?? -1;
      } else if (selectedRoad?.urban) {
        const u = selectedRoad.urban;
        selected = next.roads?.findIndex(r => r.urban?.key === u.key && r.urban.id === u.id && (r.urban.part === u.part || r.urban.part.startsWith(u.part + ':'))) ?? -1;
      } else if (selectedRoad && next !== edited) selected = next.roads?.findIndex(r => !r.urban && (r.path === selectedRoad.path || samePath(r.path, selectedRoad.path))) ?? -1;
      undoStack.push({ before, after: historyState(next), riverEdit });
      if (undoStack.length > 30) {
        undoStack.shift();
        sessionHistoryStart = Math.max(0, sessionHistoryStart - 1);
      }
      redoStack.length = 0;
      lastLineTap = undefined;
      host.changed?.();
      announce(message ?? T.roadMoved);
      if (message) host.toast?.(message);
      cutPreview = false;
      drawOverlay();
    } catch (error) {
      if (!riverEdit) restoreRoadRecipe(before);
      fail(error);
    } finally {
      working = false;
      status = '';
      drawOverlay();
      render();
    }
  }
  function historyEntry(redo: boolean): HistoryEdit | undefined {
    const entry = (redo ? redoStack : undoStack).at(-1);
    if (!entry || !!entry.riverEdit !== isRiverTool()) return undefined;
    // A later edit of the map is taken back first, by the page.
    return entry.riverEdit || host.getWorld() === (redo ? entry.before : entry.after).shown ? entry : undefined;
  }
  async function historyMove(redo: boolean): Promise<void> {
    if (working || host.busy?.()) return;
    const from = redo ? redoStack : undoStack,
      to = redo ? undoStack : redoStack,
      entry = historyEntry(redo);
    if (!entry) return;
    const expected = redo ? entry.before : entry.after,
      target = redo ? entry.after : entry.before;
    if (host.getWorld() !== expected.shown) {
      fail(T.riverMapChanged);
      render();
      return;
    }
    working = true;
    status = T.working;
    lastLineTap = undefined;
    clearHold();
    cancelPreview();
    render();
    try {
      if (!entry.riverEdit) restoreRoadRecipe(target);
      await host.setWorld(target.shown);
      knownWorld = world();
      selected = target.selected;
      activeVertex = target.vertex;
      activeSegment = target.segment;
      from.pop();
      to.push(entry);
      host.changed?.();
      if (entry.riverEdit) announce(redo ? T.riverDeletedAgain : T.riverRestored);
      else announce(redo ? T.redone : T.undone);
      drawOverlay();
      if (entry.validated) {
        if (redo) {
          clearSession();
          stop();
        } else {
          sessionBefore = entry.session?.before;
          sessionHistoryStart = entry.session?.start ?? undoStack.length;
          if (current === 'off') start('roads');
        }
      }
    } catch (error) {
      if (!entry.riverEdit) restoreRoadRecipe(expected);
      fail(error);
    } finally {
      working = false;
      status = '';
      drawOverlay();
      render();
    }
  }
  /** The roads were finished, not given up: the interface may keep the tool in hand. */
  const finished = (): void => void window.dispatchEvent(new CustomEvent('v2-plan-finished', { detail: 'road' }));
  async function validateSession(): Promise<boolean> {
    if (working || host.busy?.()) return false;
    if (current === 'draw' && draft.length) {
      if (draft.length < 2) return false;
      await finishDraft();
      if (draft.length) return false;
    }
    const currentWorld = world();
    if (!currentWorld) return false;
    if (!pending()) {
      if (sessionBefore) undoStack.splice(sessionHistoryStart);
      redoStack.length = 0;
      clearSession();
      stop();
      finished();
      return true;
    }
    const baseline = sessionBefore!;
    // Towns whose inner streets moved cannot keep their buildings: say which blocks will be rebuilt, and why, first.
    let forced: ReturnType<typeof roadRebuildPlan> = [];
    try {
      forced = roadRebuildPlan(baseline.world, currentWorld).filter(t => !t.keepBuildings);
    } catch {
      forced = []; // Plan is advisory; the host's own road-edit preparation still decides.
    }
    if (forced.length) {
      const text = forced.map(t => `${fmt(T.rebuildBlocks, { town: t.name ?? t.key, n: t.blocks })}${t.reason ? ` ${fmt(t.reason, t.values ?? {})}` : ''}`).join('\n');
      if (!(await confirmAction(text, { id: 'road-rebuild-plan-dialog', title: T.rebuildTitle, confirmLabel: T.rebuildConfirm }))) return false;
    }
    working = true;
    status = T.working;
    cancelPreview();
    render();
    try {
      const updated = host.prepareRoadEdit
        ? await host.prepareRoadEdit(
            baseline.world,
            currentWorld,
            forced.map(t => t.key),
          )
        : currentWorld;
      if (!updated) {
        if (current === 'off') start('roads');
        return false;
      }
      const next = editable(updated);
      // No town to redo: the map already shows the roads, and finishing is no step of the undo.
      if (next.roads !== currentWorld.roads || next.urban !== currentWorld.urban || next.settlements !== currentWorld.settlements || next.landuse !== currentWorld.landuse || next.debug !== currentWorld.debug) {
        const last = undoStack.at(-1),
          combine = last && undoStack.length > sessionHistoryStart && last.after.shown === host.getWorld();
        const before = combine ? last.before : historyState(currentWorld);
        await host.setWorld(next);
        knownWorld = next;
        // The town update belongs to the gesture that finished the road.
        if (combine) undoStack.pop();
        undoStack.push({ before, after: historyState(next), validated: true, session: { before: baseline, start: sessionHistoryStart } });
      }
      redoStack.length = 0;
      clearSession();
      host.changed?.();
      host.toast?.(String(next.stats['v2.roadEditReport'] ?? translate(T.complete)));
      stop();
      finished();
      return true;
    } catch (error) {
      fail(error);
      return false;
    } finally {
      working = false;
      status = '';
      drawOverlay();
      render();
    }
  }
  async function cancelSession(): Promise<boolean> {
    if (working || host.busy?.()) return false;
    cancelPreview();
    draft = [];
    kept = undefined;
    cursor = undefined;
    if (!sessionBefore) {
      stop();
      return true;
    }
    if (mixed()) {
      host.toast?.(translate(T.mixed));
      return false;
    }
    const baseline = sessionBefore,
      previous = historyState(world() ?? baseline.world);
    working = true;
    status = T.working;
    render();
    try {
      restoreRoadRecipe(baseline);
      await host.setWorld(baseline.shown);
      knownWorld = world();
      undoStack.splice(sessionHistoryStart);
      redoStack.length = 0;
      clearSession();
      host.changed?.();
      stop();
      return true;
    } catch (error) {
      restoreRoadRecipe(previous);
      fail(error);
      return false;
    } finally {
      working = false;
      status = '';
      drawOverlay();
      render();
    }
  }
  function cancelPreview(): void {
    previewToken++;
    clearTimeout(previewTimer);
    previewTimer = undefined;
    if (previewRequest !== undefined) cancelRouteRequest(previewRequest);
    previewRequest = undefined;
    preview = undefined;
    previewError = false;
  }
  function cancelRouteRequest(id: number): void {
    const request = routeCallbacks.get(id);
    routeCallbacks.delete(id);
    request?.worker.postMessage({ type: 'cancel', id });
  }
  function failRouteWorker(worker: Worker, error: Error): void {
    if (routeWorker === worker) routeWorker = undefined;
    const requests = [...routeCallbacks].filter(([, request]) => request.worker === worker);
    for (const [id] of requests) routeCallbacks.delete(id);
    worker.terminate();
    for (const [, request] of requests) request.failed(error);
  }
  function getRouteWorker(): Worker {
    if (routeWorker) return routeWorker;
    routeWorld = undefined;
    const worker = (routeWorker = new RoadRouteWorker(runtimeWorkerOptions(wasmWorkerOptions('v2-road-route'))));
    worker.onmessage = ({ data }) => {
      if (data.type === 'disposed') {
        worker.terminate();
        return;
      }
      const request = routeCallbacks.get(data.id);
      if (!request || request.worker !== worker) return;
      routeCallbacks.delete(data.id);
      if (data.error) request.failed(new Error(data.error));
      else request.done(data);
    };
    worker.onerror = event => failRouteWorker(worker, new Error(event.message));
    return worker;
  }
  function disposeRouteWorker(): void {
    const worker = routeWorker;
    routeWorker = undefined;
    routeWorld = undefined;
    if (!worker) return;
    const requests = [...routeCallbacks].filter(([, request]) => request.worker === worker);
    for (const [id] of requests) routeCallbacks.delete(id);
    for (const [, request] of requests) request.failed(new DOMException('Cancelled', 'AbortError'));
    // Let the worker release its own native terrain session before it exits. A stuck calculation is bounded.
    const timeout = setTimeout(() => worker.terminate(), 10000);
    worker.onmessage = ({ data }) => {
      if (data.type === 'disposed') {
        clearTimeout(timeout);
        worker.terminate();
      }
    };
    worker.postMessage({ type: 'dispose' });
  }
  function postRoute(w: World, settings: V2Settings, points: Polyline, cls: RoadClass, done: (data: RoadGeometry) => void, failed: (error: Error) => void, variant = 0, exclude?: number): number {
    const worker = getRouteWorker(),
      id = ++nextRouteRequest;
    let token = terrainTokens.get(w.terrain);
    if (token === undefined) {
      token = ++nextTerrainToken;
      terrainTokens.set(w.terrain, token);
    }
    routeCallbacks.set(id, { worker, done, failed });
    try {
      const snapshot = routeWorld === w ? undefined : { terrain: w.terrain, mapSize: w.mapSize, seed: w.seed, options: w.options, stats: w.stats, roads: w.roads?.map(({ path }) => ({ path })) };
      worker.postMessage({ type: 'route', id, terrainToken: String(token), world: snapshot, settings, points, cls, variant, exclude });
      routeWorld = w;
    } catch (error) {
      routeCallbacks.delete(id);
      queueMicrotask(() => failed(error instanceof Error ? error : new Error(String(error))));
    }
    return id;
  }
  function requestRoute(w: World, points: Polyline, cls: RoadClass, variant = 0, exclude?: number): Promise<RoadGeometry> {
    const settings = host.getSettings?.();
    if (!settings) return Promise.reject(new Error('Road settings unavailable.'));
    return new Promise((resolve, reject) => {
      const close = () => {
        cancelRouting = undefined;
      };
      const id = postRoute(
        w,
        settings,
        points,
        cls,
        data => {
          close();
          resolve(data);
        },
        error => {
          close();
          reject(error);
        },
        variant,
        exclude,
      );
      cancelRouting = () => {
        cancelRouteRequest(id);
        close();
        reject(new DOMException('Cancelled', 'AbortError'));
      };
    });
  }
  function queuePreview(): void {
    cancelPreview();
    const w = world(),
      settings = host.getSettings?.();
    if (!w || !settings || working) return;
    const editing = current === 'roads' && drag?.moved ? drag : undefined;
    if (!editing && (!draft.length || current !== 'draw')) return;
    if (editing && innerStreet(w.roads![editing.road])) {
      try {
        preview = reshapeStreet(w.roads![editing.road], editing.controls, w.mapSize);
        editing.fronts ??= streetFronts(w, w.roads![editing.road]);
      } catch {
        previewError = true;
      }
      return;
    }
    const token = previewToken,
      tool = current,
      cls = editing ? roadClassOf(w, editing.road) : drawClass,
      variant = editing ? (w.roads![editing.road].routingVariant ?? 0) : drawVariant;
    previewTimer = setTimeout(
      () => {
        if (token !== previewToken || world() !== w || current !== tool) return;
        const target = !editing && cursor && (insideRoadMap(cursor, w) ? (snapTarget(w, cursor) ?? cursor) : roadBorderPoint(cursor, w));
        const points = editing ? editing.controls : target && !sameRoadPoint(target, draft.at(-1)!) ? [...draft, target] : draft;
        if (points.length < 2) return;
        previewRequest = postRoute(
          w,
          settings,
          points,
          cls,
          data => {
            if (token !== previewToken || world() !== w || current !== tool) return;
            previewRequest = undefined;
            previewError = false;
            preview = data;
            drawOverlay();
          },
          () => {
            if (token !== previewToken || world() !== w || current !== tool) return;
            previewRequest = undefined;
            previewError = true;
            drawOverlay();
          },
          variant,
          editing?.road,
        );
      },
      editing || cursor ? 120 : 0,
    );
  }
  async function rerouteControls(index: number, controls: Polyline, after?: () => void, cls?: RoadClass, reroll = false, trimmed?: World): Promise<void> {
    const source = world(),
      w = trimmed ?? source;
    if (!w || working || host.busy?.()) return;
    pendingControls = { road: index, controls };
    working = true;
    status = T.routing;
    cancelPreview();
    drawOverlay();
    render();
    try {
      const edits = [];
      const changes = connectedRoadControls(w, index, controls);
      const town = w.roads![index].urban?.key;
      const direct = town && !trimmed && !reroll && !cls && changes.every(c => {
        const r = w.roads![c.index];
        return innerStreet(r) && r.urban?.key === town;
      });
      for (const change of changes) {
        let geometry: RoadGeometry | undefined;
        const original = w.roads![change.index],
          first = original.routingVariant ?? 0;
        for (let attempt = reroll && change.index === index ? 1 : 0; attempt <= (reroll && change.index === index ? 6 : 0); attempt++) {
          geometry = !reroll && innerStreet(original) ? reshapeStreet(original, change.controls, w.mapSize)
            : await requestRoute(w, change.controls, change.index === index && cls ? cls : roadClassOf(w, change.index), first + attempt, change.index);
          if (world() !== source || current !== 'roads') return;
          if (!reroll || change.index !== index || geometry.path.length !== original.path.length || geometry.path.some((p, i) => !sameRoadPoint(p, original.path[i]))) break;
        }
        if (reroll && change.index === index && geometry!.path.length === original.path.length && geometry!.path.every((p, i) => sameRoadPoint(p, original.path[i]))) {
          host.toast?.(translate(T.sameRoute));
          return;
        }
        edits.push({ index: change.index, geometry: geometry! });
      }
      let next = commitRoutedRoads(w, edits);
      if (cls) {
        next = setRoadClass(next, index, cls).world;
        const old = w.roads![index].path;
        next = withRoadExitReports(
          next,
          roadExitReports(next).map(e => (e.point && (sameRoadPoint(e.point, old[0]) || sameRoadPoint(e.point, old.at(-1)!)) ? { ...e, class: cls, requested: cls === 'trail' ? 'track' : cls } : e)),
        );
      }
      working = false;
      await commit(next, undefined, () => after?.(), direct ? town : undefined);
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) fail(error);
    } finally {
      pendingControls = undefined;
      working = false;
      status = '';
      drawOverlay();
      render();
    }
  }

  // ---- tools
  function start(tool: Exclude<NetworkTool, 'off'>, focus?: Vec2, target?: NetworkFeatureTarget): boolean {
    if (host.busy?.()) return false;
    const source = host.getWorld();
    if (!source) {
      host.toast?.(translate(T.noWorld), true);
      return false;
    }
    const capability = riverCapability(source);
    if (tool === 'riverDraw' && !canDrawRiver(source)) {
      host.toast?.(translate(capability.reason ?? T.riverDrawUnavailable), true);
      return false;
    }
    if (tool === 'addRiver' && (working || !creationWater(source))) {
      if (!working) host.toast?.(translate(capability.reason ?? RIVER_REASON.noSource), true);
      return false;
    }
    // A pending road session must be finished or cancelled before river edits replace the world under it.
    if (isRiverToolName(tool) && sessionBefore && pending()) {
      host.toast?.(translate(T.finishRoadsFirst), true);
      return false;
    }
    if (tool !== current) {
      leaveDrawing();
      drawnEdit = undefined;
    }
    host.planView?.();
    window.dispatchEvent(new CustomEvent('v2-edit-mode', { detail: modeToken }));
    clearHold();
    cancelRouting?.();
    cancelPreview();
    current = tool;
    knownWorld = world();
    draft = [];
    drawVariant = 0;
    addingPoint = false;
    cursor = undefined;
    plan = undefined;
    riverDraft = undefined;
    riverDrag = hover = hoverAt = undefined;
    resetRiverPreview();
    creation = movingSource = undefined;
    drag = undefined;
    activeVertex = -1;
    activeSegment = -1;
    cutPreview = false;
    lastLineTap = undefined;
    if (tool !== 'roads') selected = -1;
    if (kept?.tool === tool && kept.seed === source.seed && kept.mapSize === source.mapSize) {
      draft = kept.points;
      drawnEdit = kept.river;
      if (tool === 'draw') [drawClass, drawVariant] = [kept.cls, kept.variant];
      queuePreview();
    }
    if (kept?.tool === tool) kept = undefined;
    // The same picks as a click on the map with the tool open.
    const w = knownWorld;
    if (focus && w && tool === 'roads') {
      // The editable graph may split and renumber the displayed road: follow its identity, not the nearest line.
      if (typeof target === 'object') selected = w.roads?.[target.graphIndex] ? target.graphIndex : -1;
      else if (target !== undefined) selected = editableRoadIndex(source, w, target, focus);
      else selected = roadAt(w, focus, pickTolerance(undefined, scale()))?.index ?? selected;
      if (selected >= 0) announce(T.lineSelected);
    } else if (w && tool === 'rivers' && !focus) takeReach(w);
    else if (focus && w && tool === 'rivers') {
      const index = typeof target === 'number' ? target : riverAt(w, focus, pickTolerance(undefined, scale()))?.index;
      try {
        if (index !== undefined) plan = { world: w, plan: planRiverDeletion(w, index, { throughLakes }) };
      } catch (error) {
        fail(error);
      }
    }
    host.map.classList.add('v2-network-active');
    svg.toggleAttribute('hidden', false);
    lastBox = '';
    scheduleFollow();
    render();
    return true;
  }
  /** The waypoints placed on a reach and not applied yet, by the river they move. */
  function keepReach(w: World): boolean {
    const cells = riverDraft && plan && plan.world.terrain.rivers[plan.plan.selected]?.reachCells;
    if (!riverDraft?.points.length || !cells || samePath(riverDraft.points, savedRiverWaypoints(plan!.world, plan!.plan.selected, riverDraft.reach))) return false;
    keptReach = { cells, reach: riverDraft.reach, points: riverDraft.points, seed: w.seed, mapSize: w.mapSize };
    return true;
  }
  function takeReach(w: World): void {
    const held = keptReach;
    if (!held || held.seed !== w.seed || held.mapSize !== w.mapSize) return;
    keptReach = undefined;
    const index = w.terrain.rivers.findIndex(r => !!r.reachCells && r.reachCells.length === held.cells.length && r.reachCells.every((cell, i) => cell === held.cells[i])),
      anchors = index < 0 ? [] : riverReachAnchors(w, index);
    if (anchors.length < held.reach + 2) return;
    plan = { world: w, plan: planRiverDeletion(w, index, { throughLakes }) };
    riverDraft = { reach: held.reach, anchors, points: held.points, selected: -1 };
    queueRiverPreview();
  }
  /** Another tool is taken in the middle of a drawing: a river that can be finished is, the rest waits for its tool. */
  function leaveDrawing(): void {
    // Already on its way to the map.
    if (working && status !== T.routing) return;
    const w = world();
    if (w && keepReach(w)) host.toast?.(translate(T.kept));
    if (!w || !draft.length || (current !== 'draw' && current !== 'riverDraw')) return;
    if (current === 'riverDraw') {
      const id = drawnEdit?.id,
        own =
          id === undefined
            ? undefined
            : drawnRiverOf(
                w,
                w.terrain.rivers.findIndex(r => r.id === id),
              );
      // Opened and left as it was.
      if (own && own.width === riverWidth && samePath(own.controls, draft)) return;
      finishRiver();
      if (working) return;
    }
    kept = { tool: current, points: draft, cls: drawClass, variant: drawVariant, river: drawnEdit, seed: w.seed, mapSize: w.mapSize };
    if (draft.length > 1) host.toast?.(translate(T.kept));
  }
  function stop(): void {
    clearHold();
    cancelRouting?.();
    cancelRouting = undefined;
    cancelPreview();
    cutPreview = false;
    pendingControls = undefined;
    addingPoint = false;
    disposeRouteWorker();
    lastLineTap = undefined;
    hover = hoverAt = riverDrag = undefined;
    delete host.map.dataset.networkHover;
    resetRiverPreview();
    if (current === 'off') return;
    current = 'off';
    draft = [];
    drawnEdit = undefined;
    cursor = undefined;
    plan = undefined;
    riverDraft = undefined;
    creation = movingSource = undefined;
    drag = undefined;
    selected = -1;
    activeVertex = -1;
    activeSegment = -1;
    host.map.classList.remove('v2-network-active');
    svg.toggleAttribute('hidden', true);
    banner.hidden = true;
    cancelAnimationFrame(frame);
    frame = 0;
    overlayDirty = false;
    svg.replaceChildren();
    render();
  }
  /** Keep the overlay's world viewBox on the live camera. */
  function follow(): void {
    frame = 0;
    if (current === 'off') return;
    const view = host.getView(),
      w = host.map.clientWidth || 1,
      h = host.map.clientHeight || 1;
    const next = `${view.cx - w / (2 * view.scale)} ${view.cy - h / (2 * view.scale)} ${w / view.scale} ${h / view.scale}`;
    const viewChanged = next !== lastBox;
    if (viewChanged) {
      lastBox = next;
      svg.setAttribute('viewBox', next);
    }
    const at = hoverAt;
    hoverAt = undefined;
    const hoverChanged = at && updateHover(at);
    if (viewChanged || overlayDirty) drawOverlay();
    else if (hoverChanged) drawHover(world());
    overlayDirty = false;
  }
  function scheduleFollow(): void {
    if (current !== 'off' && !frame) frame = requestAnimationFrame(follow);
  }
  function queueOverlay(): void {
    overlayDirty = true;
    scheduleFollow();
  }
  function clearRoadDraft(): void {
    cancelPreview();
    draft = [];
    cursor = undefined;
    drawOverlay();
    render();
  }
  async function finishDraft(): Promise<void> {
    const w = world();
    if (!w || draft.length < 2 || working) return;
    const points = draft.map(p => ({ ...p }));
    cancelPreview();
    working = true;
    status = T.routing;
    render();
    try {
      const geometry = await requestRoute(w, points, drawClass, drawVariant);
      if (world() !== w || current !== 'draw') return;
      const result = addRoad(w, geometry.path, { editorSource: 'draw:' + crypto.randomUUID(), snap: 1e-5, cls: drawClass, controls: geometry.controls, routingVariant: drawVariant });
      const ends = ([0, 1] as const).filter(end => {
        const p = end ? points.at(-1)! : points[0];
        return !insideRoadMap(p, w, 1e-5);
      });
      const next = adoptUrbanRoad(addRoadEntries(result.world, result.road!, ends), result.road!);
      working = false;
      await commit(next, translate(T.roadAdded), () => {
        draft = [];
        cursor = undefined;
        // Another tool may have been taken meanwhile.
        if (current !== 'draw') return;
        current = 'roads';
        selected = result.road ?? -1;
        activeVertex = -1;
      });
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) fail(error);
    } finally {
      working = false;
      status = '';
      drawOverlay();
      render();
    }
  }
  /** One click: the river from there, or the river being moved from its new source. */
  async function placeSource(w: World, p: Vec2): Promise<void> {
    const settings = host.getSettings?.(),
      moved = movingSource;
    if (!settings) return;
    let course: RiverCourse;
    try {
      course = previewRiverCourse(creationWater(w), p, moved);
    } catch (error) {
      creation = undefined;
      fail(error);
      drawOverlay();
      return;
    }
    creation = { world: w, course };
    working = true;
    status = T.working;
    render();
    drawOverlay();
    const active = (): boolean => current === 'addRiver' && world() === w && !host.busy?.();
    try {
      const next = await createRiverCourse(w, course.intent, settings, moved);
      if (active()) {
        creation = undefined;
        // The new river stays selected in the river tool: it can be checked, moved, deleted or undone at once.
        await commit(next, translate(moved === undefined ? T.created : T.sourceMoved), created => {
          const index = created.terrain.rivers.findIndex(r => r.reachCells?.[0] === course.intent.sourceCell);
          if (index < 0) return;
          current = 'rivers';
          movingSource = undefined;
          plan = { world: created, plan: planRiverDeletion(created, index, { throughLakes }) };
        });
      }
    } catch (error) {
      if (active()) fail(error);
    } finally {
      working = false;
      status = '';
      creation = undefined;
      render();
      drawOverlay();
    }
  }
  async function applyRiverDraft(): Promise<void> {
    const source = world(),
      edit = riverDraft,
      selection = plan,
      settings = host.getSettings?.();
    if (working || !source || !edit?.points.length || !selection || selection.world !== source || !settings) return;
    working = true;
    status = T.working;
    render();
    try {
      const next = await moveRiverReach(source, selection.plan.selected, edit.reach, [...edit.points], settings);
      if (world() !== source || current !== 'rivers' || plan !== selection || riverDraft !== edit || host.busy?.()) return;
      await commit(next, translate(T.riverMoved), () => {
        plan = undefined;
        riverDraft = undefined;
      });
    } catch (error) {
      fail(error);
    } finally {
      working = false;
      status = '';
      render();
      drawOverlay();
    }
  }
  async function deletePlannedRiver(): Promise<void> {
    const w = world();
    if (!w || working || !plan || plan.world !== w) return;
    const selection = plan;
    try {
      let next = deleteRiver(w, plan.plan.selected, { throughLakes }).world;
      const removed = plan.plan.rivers.length,
        settings = host.getSettings?.();
      if (settings && nativeTerrainLayer(w)?.v2ForestField) {
        working = true;
        status = T.forest;
        render();
        try {
          next = await refreshNaturalForest(next, settings);
        } catch (error) {
          console.warn('Forest refresh after the river deletion failed:', error);
        }
      }
      if (world() !== w || plan !== selection) throw new Error(T.riverMapChanged);
      plan = undefined;
      working = false;
      await commit(next, fmt(T.riverDeleted, { n: removed }));
    } catch (error) {
      working = false;
      status = '';
      fail(error);
      render();
    }
  }
  /** Build the edited world from the current one, then commit it. */
  async function edit(make: (w: World) => World, message?: string, after?: (w: World) => void): Promise<void> {
    const w = world();
    if (!w || working) return;
    let next: World;
    try {
      next = make(w);
    } catch (error) {
      fail(error);
      drawOverlay();
      return;
    }
    await commit(next, message, after);
  }

  function clearRiverDraft(): void {
    draft = [];
    cursor = undefined;
    drawnEdit = undefined;
    drawOverlay();
    render();
  }
  function finishRiver(): void {
    if (draft.length < 2) return;
    const points = draft.map(p => ({ ...p })),
      width = riverWidth,
      target = drawnEdit;
    if (!target) {
      void edit(w => addRiver(w, points, width), translate(T.riverAdded), clearRiverDraft);
      return;
    }
    // Reshape the drawn river it came from; a refusal keeps the draft and the river unchanged.
    void edit(
      w => {
        const index = w.terrain.rivers.findIndex(r => r.id === target.id);
        if (index < 0) throw new Error(T.riverMapChanged);
        return replaceDrawnRiver(w, index, points, width);
      },
      translate(T.riverReshaped),
      next => {
        clearRiverDraft();
        if (current !== 'riverDraw') return;
        const index = next.terrain.rivers.findIndex(r => r.id === target.id);
        if (index < 0) return;
        current = 'rivers';
        plan = { world: next, plan: planRiverDeletion(next, index, { throughLakes }) };
      },
    );
  }
  /** Reopen a drawn river in the draw tool with its own points and width. */
  function editDrawnRiver(w: World, index: number): void {
    const drawn = drawnRiverOf(w, index);
    if (!drawn || !start('riverDraw')) return;
    drawnEdit = { id: drawn.id };
    draft = drawn.controls.map(p => ({ ...p }));
    riverWidth = drawn.width;
    drawOverlay();
    render();
  }
  function resetRiverPreview(): void {
    riverPreviewToken++;
    clearTimeout(riverPreviewTimer);
    riverPreviewTimer = undefined;
    riverPreview = undefined;
  }
  /** Reroute the draft's reach natively after a short pause, without committing, so the downhill course shows before Apply. */
  function queueRiverPreview(): void {
    resetRiverPreview();
    const edit = riverDraft,
      selection = plan,
      w = world(),
      settings = host.getSettings?.();
    if (!edit?.points.length || !selection || !w || selection.world !== w || !settings) return;
    const token = riverPreviewToken,
      points = edit.points.map(p => ({ ...p }));
    riverPreviewTimer = setTimeout(() => {
      previewRiverReach(w, selection.plan.selected, edit.reach, points, settings)
        .then(
          path => ({ path }),
          (error: unknown) => ({ path: [] as Vec2[], error: translate(error instanceof Error ? error.message : String(error)) }),
        )
        .then(result => {
          if (token !== riverPreviewToken || riverDraft !== edit || world() !== w) return;
          riverPreview = { edit, ...result };
          drawOverlay();
          render();
        });
    }, 300);
  }
  function setRiverWaypoints(points: Vec2[], selectedPoint: number): void {
    if (!riverDraft) return;
    riverDraft.points = points;
    riverDraft.selected = selectedPoint;
    queueRiverPreview();
    drawOverlay();
    render();
  }
  function removeRiverWaypoint(index: number): void {
    if (!riverDraft || index < 0 || index >= riverDraft.points.length) return;
    setRiverWaypoints(
      riverDraft.points.filter((_, i) => i !== index),
      -1,
    );
  }
  function updateHover(at: { p: Vec2; type: string }): boolean {
    const w = world(),
      tolerance = pickTolerance(at.type, scale());
    if (current === 'addRiver' && !working) {
      creation = undefined;
      try {
        if (w) creation = { world: w, course: previewRiverCourse(creationWater(w), at.p, movingSource) };
      } catch {
        // The click says why no river starts here.
      }
      overlayDirty = true;
      return false;
    }
    let next: typeof hover;
    if (w && !drag && !riverDrag && !working) {
      const road = current === 'roads' ? roadAt(w, at.p, tolerance) : undefined,
        river = current === 'rivers' && !riverDraft ? riverAt(w, at.p, tolerance) : undefined;
      next = road ? { kind: 'road', index: road.index } : river ? { kind: 'river', index: river.index } : undefined;
    }
    if (next?.kind === hover?.kind && next?.index === hover?.index) return false;
    hover = next;
    host.map.dataset.networkHover = String(!!hover);
    return true;
  }

  // ---- map events (capture on the map: overlay handles are its descendants, the viewer pans on the canvas)
  const inOverlay = (target: EventTarget | null): SVGElement | undefined => {
    const node = (target as Element | null)?.closest?.('[data-role]');
    return node && svg.contains(node) ? (node as SVGElement) : undefined;
  };
  function onPointerDown(event: PointerEvent): void {
    if (current === 'off') return;
    downAt = { x: event.clientX, y: event.clientY, type: event.pointerType };
    suppressClick = false;
    const handle = inOverlay(event.target),
      w = world();
    if (current === 'riverDraw' && handle?.dataset.riverPoint !== undefined && event.button === 0 && !working) {
      // Drag a placed point of the drawn river; a press without movement still acts as a click (finish on the last point).
      riverDrag = { pointer: event.pointerId, index: Number(handle.dataset.riverPoint), start: { x: event.clientX, y: event.clientY }, moved: false };
      event.stopPropagation();
      try {
        host.map.setPointerCapture(event.pointerId);
      } catch {
        /* A synthetic pointer cannot be captured. */
      }
      return;
    }
    if (current === 'rivers' && riverDraft && handle?.dataset.role === 'river-waypoint' && event.button === 0 && !working) {
      const index = Number(handle.dataset.index);
      riverDrag = { pointer: event.pointerId, index, start: { x: event.clientX, y: event.clientY }, moved: false };
      riverDraft.selected = index;
      suppressClick = true;
      event.stopPropagation();
      try {
        host.map.setPointerCapture(event.pointerId);
      } catch {
        /* A synthetic pointer cannot be captured. */
      }
      drawOverlay();
      return;
    }
    if (current !== 'roads' || !w || working || host.busy?.() || event.button !== 0) return;
    const p = toWorld(event.clientX, event.clientY),
      start = { x: event.clientX, y: event.clientY };
    const role = handle?.dataset.role;
    if (role === 'remove-control' || role === 'cut-control' || role === 'delete-entry') {
      event.stopPropagation();
      return;
    }
    const hit = roadAt(w, p, pickTolerance(event.pointerType, scale())),
      index = handle?.dataset.road !== undefined ? Number(handle.dataset.road) : hit?.index;
    if (index === undefined || !w.roads?.[index]) return;
    clearHold();
    const geometry = editableRoadGeometry(w.roads[index], w.mapSize),
      wasSelected = selected === index,
      oldSegment = activeSegment;
    const insertion = addingPoint || event.altKey;
    const inserted = insertion ? insertRoadWaypoint(geometry, p) : undefined;
    const nearest = geometry.controls.map((q, i) => ({ i, d: Math.hypot(p.x - q.x, p.y - q.y) * scale() })).sort((a, b) => a.d - b.d)[0];
    const vertex = inserted?.index ?? (role === 'vertex' ? Number(handle!.dataset.index) : wasSelected && nearest?.d <= pickRadius(event.pointerType, 8) ? nearest.i : -1);
    const segment = roadControlSegment(w, index, p),
      keepSegment = vertex < 0 && !insertion && (event.shiftKey || (wasSelected && oldSegment === segment));
    const whole = vertex < 0 && !keepSegment;
    selected = index;
    activeVertex = vertex;
    activeSegment = keepSegment ? segment : -1;
    cutPreview = false;
    suppressClick = true;
    addingPoint = false;
    const controls = (inserted?.controls ?? geometry.controls).map(q => ({ ...q }));
    drag = {
      kind: keepSegment ? 'segment' : whole ? 'road' : 'vertex',
      pointer: event.pointerId,
      road: index,
      index: keepSegment ? segment : vertex,
      origin: p,
      base: controls,
      controls,
      moved: false,
      start,
      lineTap: !insertion,
      inserted: !!inserted && inserted.controls.length !== geometry.controls.length,
    };
    if (wasSelected && whole && !insertion)
      holdTimer = setTimeout(() => {
        if (!drag || drag.moved || drag.road !== index) return;
        activeVertex = -1;
        activeSegment = segment;
        drag.kind = 'segment';
        drag.index = segment;
        drag.lineTap = false;
        lastLineTap = undefined;
        announce(T.segmentSelected);
        drawOverlay();
        render();
      }, 500);
    // Keep compatibility click/dblclick events: cancelling pointerdown suppresses them.
    event.stopPropagation();
    try {
      host.map.setPointerCapture(event.pointerId);
    } catch {
      /* A synthetic pointer cannot be captured. */
    }
    drawOverlay();
    render();
  }
  function onPointerMove(event: PointerEvent): void {
    if (current === 'off') return;
    const p = toWorld(event.clientX, event.clientY);
    if (riverDrag && event.pointerId === riverDrag.pointer) {
      const w = world();
      if (Math.hypot(event.clientX - riverDrag.start.x, event.clientY - riverDrag.start.y) > 3) riverDrag.moved = true;
      if (riverDrag.moved && riverDraft && w && insideRoadMap(p, w)) {
        riverDraft.points[riverDrag.index] = p;
        queueOverlay();
      } else if (riverDrag.moved && current === 'riverDraw' && w && insideRoadMap(p, w) && draft[riverDrag.index]) {
        // A placed point of a drawn river under construction or reopened for editing.
        draft[riverDrag.index] = p;
        cursor = undefined;
        queueOverlay();
      }
      event.stopPropagation();
      return;
    }
    if ((current === 'roads' || current === 'rivers' || current === 'addRiver') && !drag && event.pointerType !== 'touch') {
      hoverAt = { p, type: event.pointerType };
      scheduleFollow();
    }
    if (drag && event.pointerId === drag.pointer) {
      if (Math.hypot(event.clientX - drag.start.x, event.clientY - drag.start.y) > 3) {
        drag.moved = true;
        clearHold();
      }
      const w = world();
      if (!w) return;
      const dx = p.x - drag.origin.x,
        dy = p.y - drag.origin.y;
      if (drag.kind === 'vertex') {
        const i = drag.index,
          last = drag.base.length - 1;
        if ((i === 0 || i === last) && fixedRoadEndpoint(w, drag.road, i === 0 ? 0 : 1)) {
          announce('Road connections to places stay fixed.');
          event.stopPropagation();
          return;
        }
        const target = { x: drag.base[i].x + dx, y: drag.base[i].y + dy };
        drag.controls = drag.base.map((q, k) => (k === i ? (entryForControl(w, drag!.road, i) >= 0 ? roadBorderPoint(target, w) : clampRoadPoint(target, w)) : { ...q }));
      } else if (drag.kind === 'segment') {
        try {
          drag.controls = translatedRoadSegment(w, drag.road, drag.index, drag.base, dx, dy);
        } catch (error) {
          announce(error instanceof Error ? error.message : String(error));
          event.stopPropagation();
          return;
        }
      } else drag.controls = translatedRoadControls(w, drag.road, drag.base, dx, dy);
      queuePreview();
      event.stopPropagation();
      queueOverlay();
      return;
    }
    if (current === 'draw') {
      cursor = p;
      queuePreview();
      queueOverlay();
    } else if (current === 'riverDraw') {
      const w = world();
      cursor = w && insideRoadMap(p, w) ? p : undefined;
      queueOverlay();
    }
  }
  function onPointerUp(event: PointerEvent): void {
    if (riverDrag && event.pointerId === riverDrag.pointer) {
      const done = riverDrag;
      riverDrag = undefined;
      try {
        host.map.releasePointerCapture(event.pointerId);
      } catch {
        /* Already released. */
      }
      event.stopPropagation();
      if (current === 'riverDraw') suppressClick = done.moved;
      if (done.moved && riverDraft) setRiverWaypoints(riverDraft.points, done.index);
      else render();
      drawOverlay();
      return;
    }
    if (!drag || event.pointerId !== drag.pointer) return;
    clearHold();
    if (event.type === 'pointercancel') cancelPreview();
    const done = drag,
      index = done.road;
    drag = undefined;
    try {
      host.map.releasePointerCapture(event.pointerId);
    } catch {
      /* Already released. */
    }
    event.stopPropagation();
    if (done.inserted && event.type !== 'pointercancel') {
      lastLineTap = undefined;
      if (done.moved)
        void rerouteControls(index, done.controls, () => {
          activeVertex = done.index;
          activeSegment = -1;
        });
      else addWaypointAt(done.origin, index);
      return;
    }
    if (event.type === 'pointercancel' || !done.moved || index < 0) {
      if (event.type !== 'pointercancel' && !done.moved) {
        const previous = lastLineTap;
        lastLineTap = done.lineTap ? { time: event.timeStamp, road: index, point: done.start, vertex: done.index } : undefined;
        if (done.lineTap && previous && previous.road === index && event.timeStamp - previous.time < 420 && Math.hypot(done.start.x - previous.point.x, done.start.y - previous.point.y) <= CLICK_PX) {
          lastLineTap = undefined;
          lastDoubleAt = event.timeStamp;
          if (done.kind === 'vertex' && previous.vertex === done.index) {
            activeVertex = -1;
            activeSegment = -1;
            announce(T.lineSelected);
            drawOverlay();
            render();
            return;
          }
          // A line tap then a tap on a handle selects that point: only a double click on the line inserts a constraint.
          if (done.kind !== 'vertex') {
            addWaypointAt(toWorld(done.start.x, done.start.y));
            return;
          }
        }
        announce(activeSegment >= 0 ? T.segmentSelected : activeVertex >= 0 ? T.pointSelected : T.lineSelected);
      } else lastLineTap = undefined;
      drawOverlay();
      render();
      return;
    }
    lastLineTap = undefined;
    let controls = done.controls;
    const last = done.base.length - 1,
      released = world();
    // Endpoint drags are checked once, on release: snap onto a nearby junction or road, or refuse with the reason.
    if (released && done.kind === 'vertex' && (done.index === 0 || done.index === last) && controls.length === done.base.length) {
      const check = checkRoadEndpoint(released, index, done.index === 0 ? 0 : 1, controls[done.index]);
      if (!check.ok) {
        announce(check.reason);
        drawOverlay();
        render();
        return;
      }
      controls = controls.map((p, k) => (k === done.index ? check.point : p));
      if (check.joined === 'junction' || check.joined === 'road') announce(T.endSnapped);
    }
    if (controls.length === done.base.length && controls.every((p, i) => sameRoadPoint(p, done.base[i]))) {
      drawOverlay();
      return;
    }
    void rerouteControls(index, controls);
  }
  function onClick(event: MouseEvent): void {
    if (current === 'off') return;
    // The map's own selection (inspector, placement) must not react while a network tool is active.
    event.stopPropagation();
    if (suppressClick) {
      suppressClick = false;
      return;
    }
    const moved = downAt && Math.hypot(event.clientX - downAt.x, event.clientY - downAt.y) > CLICK_PX;
    const handle = inOverlay(event.target),
      w = world();
    if (moved || !w || working || host.busy?.()) return;
    const p = toWorld(event.clientX, event.clientY),
      tolerance = pickTolerance(downAt?.type, scale());
    if (current === 'riverDraw') {
      const last = draft.at(-1);
      if (handle?.dataset.role === 'draw-last' || (last && draft.length >= 2 && polylineLength([last, p]) <= tolerance)) finishRiver();
      else if (handle?.dataset.role === 'river-draw-point') return;
      else if (insideRoadMap(p, w) && (!last || !sameRoadPoint(last, p))) {
        draft.push(p);
        cursor = undefined;
        drawOverlay();
        render();
      }
      return;
    }
    if (current === 'draw') {
      const last = draft[draft.length - 1];
      if (handle?.dataset.role === 'draw-last' || (last && draft.length >= 2 && Math.hypot(last.x - p.x, last.y - p.y) <= tolerance)) {
        void finishDraft();
        return;
      }
      const outside = !insideRoadMap(p, w),
        point = outside ? roadBorderPoint(p, w) : (snapTarget(w, p) ?? p);
      if (last && sameRoadPoint(last, point)) {
        if (draft.length >= 2) void finishDraft();
        return;
      }
      if (draft.some(q => sameRoadPoint(q, point))) {
        announce(T.noRoute);
        return;
      }
      draft.push(point);
      cursor = undefined;
      queuePreview();
      drawOverlay();
      render();
      if (outside && draft.length >= 2) void finishDraft();
      return;
    }
    if (current === 'roads') {
      if (handle?.dataset.role === 'remove-control') {
        removeActiveVertex();
        return;
      }
      if (handle?.dataset.role === 'cut-control') {
        void cutActiveVertex();
        return;
      }
      if (handle?.dataset.role === 'delete-entry') {
        deleteActiveEntry();
        return;
      }
      if (handle) return;
      const hit = roadAt(w, p, tolerance);
      if (!hit) {
        selected = -1;
        activeVertex = -1;
        activeSegment = -1;
        cutPreview = false;
        drawOverlay();
        render();
      }
      return;
    }
    if (current === 'addRiver') {
      void placeSource(w, p);
      return;
    }
    if (current === 'rivers') {
      if (riverDraft && plan?.world === w) {
        const { anchors, reach, points } = riverDraft;
        if (insideRoadMap(p, w)) {
          const inserted = insertRiverWaypoint(anchors[reach], anchors[reach + 1], points, p);
          setRiverWaypoints(inserted.points, inserted.index);
        }
        return;
      }
      const hit = riverAt(w, p, tolerance);
      if (!hit) {
        plan = undefined;
        drawOverlay();
        render();
        return;
      }
      try {
        plan = { world: w, plan: planRiverDeletion(w, hit.index, { throughLakes }) };
      } catch (error) {
        plan = undefined;
        fail(error);
      }
      drawOverlay();
      render();
    }
  }
  function onDoubleClick(event: MouseEvent): void {
    if (current === 'off') return;
    // No zoom on a double click while drawing or reshaping: those clicks are edits.
    event.stopPropagation();
    event.preventDefault();
    const handle = inOverlay(event.target),
      w = world();
    if (current === 'roads' && w && !working && !host.busy?.()) {
      if (event.timeStamp - lastDoubleAt < 500) return;
      if (handle?.dataset.role?.includes('control') || handle?.dataset.role === 'delete-entry') return;
      if (handle?.dataset.role === 'vertex') {
        selected = Number(handle.dataset.road);
        activeVertex = -1;
        activeSegment = -1;
        announce(T.lineSelected);
        drawOverlay();
        render();
        return;
      }
      addWaypointAt(toWorld(event.clientX, event.clientY));
    }
  }
  function addWaypointAt(p: Vec2, target?: number): void {
    const w = world();
    if (!w || working || host.busy?.()) return;
    const index = target ?? roadAt(w, p, pickTolerance(downAt?.type, scale()))?.index;
    if (index === undefined || !w.roads?.[index]) return;
    selected = index;
    const geometry = editableRoadGeometry(w.roads![selected], w.mapSize),
      inserted = insertRoadWaypoint(geometry, p),
      road = selected;
    activeSegment = -1;
    cutPreview = false;
    if (inserted.controls.length !== geometry.controls.length)
      void rerouteControls(road, inserted.controls, () => {
        activeVertex = inserted.index;
        announce(T.pointAdded);
      });
    else {
      activeVertex = inserted.index;
      drawOverlay();
      render();
    }
  }
  /** In the middle of a drawing, undo takes the last point back. */
  function takePointBack(): boolean {
    if ((current !== 'draw' && current !== 'riverDraw') || !draft.length || working) return false;
    draft = draft.slice(0, -1);
    cursor = undefined;
    queuePreview();
    drawOverlay();
    render();
    return true;
  }
  function onKey(event: KeyboardEvent): void {
    if (event.defaultPrevented) return;
    const historyKey = (event.ctrlKey || event.metaKey) && ['z', 'y'].includes(event.key.toLowerCase());
    if (current === 'off' && !(host.tools?.includes('roads') && historyKey)) return;
    const target = event.target as HTMLElement | null;
    if (document.querySelector('dialog:modal')) return;
    if (historyKey) {
      const redo = event.key.toLowerCase() === 'y' || event.shiftKey;
      if (ownsTextUndo(target)) return;
      if (!redo && takePointBack()) event.preventDefault();
      else if (historyEntry(redo)) {
        void historyMove(redo);
        event.preventDefault();
      }
      return;
    }
    if (target && (target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
    if (event.key === 'Escape') {
      if (addingPoint) {
        addingPoint = false;
        render();
        drawOverlay();
      } else if (current === 'draw' && draft.length && !working) {
        clearRoadDraft();
      } else if (current === 'riverDraw' && draft.length && !working) {
        clearRiverDraft();
      } else if (current === 'addRiver') {
        stop();
      } else if (working) {
        cancelRouting?.();
      } else if (selected >= 0) {
        selected = -1;
        activeVertex = -1;
        activeSegment = -1;
        cutPreview = false;
        drawOverlay();
        render();
      } else stop();
      event.preventDefault();
    } else if (event.key === 'Enter' && (current === 'draw' || current === 'riverDraw')) {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || target?.closest?.('button, a[href], summary, [role="button"], [role="link"]')) return;
      if (current === 'draw') void finishDraft();
      else finishRiver();
      event.preventDefault();
    } else if ((event.key === 'Delete' || event.key === 'Backspace') && current === 'rivers' && !working && (riverDraft ? riverDraft.selected >= 0 : plan?.world === world())) {
      if (riverDraft) removeRiverWaypoint(riverDraft.selected);
      else void deletePlannedRiver();
      event.preventDefault();
      event.stopPropagation();
    } else if ((event.key === 'Delete' || event.key === 'Backspace') && current === 'roads' && selected >= 0) {
      const w = world();
      if (activeVertex >= 0) {
        if (w && entryForControl(w, selected, activeVertex) >= 0) deleteActiveEntry();
        else removeActiveVertex();
      } else if (activeSegment >= 0) {
        const road = selected,
          segment = activeSegment;
        void edit(
          source => deleteRoadControlSegment(source, road, segment),
          translate(T.segmentRemoved),
          () => {
            activeVertex = -1;
            activeSegment = -1;
          },
        );
      } else deleteSelectedRoad();
      event.preventDefault();
      event.stopPropagation();
    }
  }
  function removeActiveVertex(): void {
    const road = selected,
      w = world(),
      vertex = activeVertex;
    if (!w || !w.roads?.[road]) return;
    const geometry = editableRoadGeometry(w.roads[road], w.mapSize);
    if (vertex < 0 || working || host.busy?.()) return;
    const removed = () => {
      activeVertex = -1;
      activeSegment = -1;
      announce(T.pointRemoved);
    };
    if (geometry.controls.length === 2) return void edit(source => deleteRoadControlSegment(source, road, 0), translate(T.pointRemoved), removed);
    // Detach a removed end before routing, so its neighbours keep their junction.
    const trimmed = vertex === 0 || vertex === geometry.controls.length - 1 ? deleteRoadControlSegment(w, road, vertex === 0 ? 0 : vertex - 1) : undefined;
    void rerouteControls(
      road,
      geometry.controls.filter((_, i) => i !== vertex),
      removed,
      undefined,
      false,
      trimmed,
    );
  }
  async function cutActiveVertex(): Promise<void> {
    const w = world(),
      road = selected,
      vertex = activeVertex;
    if (!w || !w.roads?.[road] || working || host.busy?.()) return;
    const geometry = editableRoadGeometry(w.roads[road], w.mapSize);
    if (vertex <= 0 || vertex >= geometry.controls.length - 1) return;
    working = true;
    status = T.working;
    render();
    try {
      const [first, second] = roadCutPieces(geometry, vertex, Math.max(1, Math.min(3, w.roads[road].width * 0.5)));
      if (world() !== w || current !== 'roads') return;
      const next = refreshRoadExitConnections(splitRoadWithGap(w, road, first, second));
      working = false;
      await commit(next, translate(T.roadCut), () => {
        activeVertex = -1;
        activeSegment = -1;
      });
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) fail(error);
    } finally {
      working = false;
      status = '';
      drawOverlay();
      render();
    }
  }
  async function deleteActiveEntry(entry?: number): Promise<void> {
    const w = world();
    if (!w || selected < 0 || working || host.busy?.()) return;
    entry ??= entryForControl(w, selected, activeVertex);
    if (entry < 0 || !(await confirmAction(T.confirmEntry, { id: 'delete-road-entry-dialog', title: T.deleteEntry, confirmLabel: T.deleteRoad, danger: true }))) return;
    if (world() !== w || working || host.busy?.()) return;
    const index = entry;
    void edit(
      source => deleteRoadEntry(source, index),
      translate(T.roadDeleted),
      () => {
        selected = -1;
        activeVertex = -1;
        activeSegment = -1;
      },
    );
  }
  function deleteSelectedRoad(): void {
    const w = world(),
      road = selected;
    if (!w || road < 0) return;
    const controls = editableRoadGeometry(w.roads![road], w.mapSize).controls;
    const entry = entryForControl(w, road, 0),
      other = entryForControl(w, road, controls.length - 1);
    if (entry >= 0 || other >= 0) {
      deleteActiveEntry(entry >= 0 ? entry : other);
      return;
    }
    void edit(
      source => refreshRoadExitConnections(deleteRoad(source, road).world),
      translate(T.roadDeleted),
      () => {
        selected = -1;
        activeVertex = -1;
        activeSegment = -1;
      },
    );
  }
  /** Right-click on a control point or a river waypoint removes it. */
  function onContextMenu(event: MouseEvent): void {
    if (current === 'off' || working || host.busy?.()) return;
    const handle = inOverlay(event.target),
      w = world();
    if (!w || !handle) return;
    if (current === 'roads' && handle.dataset.role === 'vertex' && w.roads?.[Number(handle.dataset.road)]) {
      selected = Number(handle.dataset.road);
      activeVertex = Number(handle.dataset.index);
      activeSegment = -1;
      if (entryForControl(w, selected, activeVertex) >= 0) void deleteActiveEntry();
      else removeActiveVertex();
    } else if (current === 'rivers' && riverDraft && handle.dataset.role === 'river-waypoint') removeRiverWaypoint(Number(handle.dataset.index));
    else if (current === 'riverDraw' && handle.dataset.riverPoint !== undefined && !working) {
      draft = draft.filter((_, i) => i !== Number(handle.dataset.riverPoint));
      drawOverlay();
      render();
    } else return;
    event.preventDefault();
    event.stopPropagation();
  }
  const forwardWheel = (event: WheelEvent): void => {
    const canvas = host.map.querySelector<HTMLCanvasElement>('canvas');
    if (!canvas || event.target === canvas) return;
    event.preventDefault();
    canvas.dispatchEvent(new WheelEvent('wheel', { clientX: event.clientX, clientY: event.clientY, deltaX: event.deltaX, deltaY: event.deltaY, deltaZ: event.deltaZ, deltaMode: event.deltaMode, cancelable: true }));
  };
  host.map.addEventListener('pointerdown', onPointerDown, true);
  host.map.addEventListener('pointermove', onPointerMove, true);
  host.map.addEventListener('pointerup', onPointerUp, true);
  host.map.addEventListener('pointercancel', onPointerUp, true);
  host.map.addEventListener('click', onClick, true);
  host.map.addEventListener('dblclick', onDoubleClick, true);
  host.map.addEventListener('contextmenu', onContextMenu, true);
  host.map.addEventListener('v2-map-view', scheduleFollow);
  const overlayResize = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(scheduleFollow);
  overlayResize?.observe(host.map);
  svg.addEventListener('wheel', forwardWheel, { passive: false });
  window.addEventListener('keydown', onKey);
  const onMode = (event: Event): void => {
    if ((event as CustomEvent<string>).detail === modeToken) return;
    leaveDrawing();
    stop();
  };
  window.addEventListener('v2-edit-mode', onMode);

  // ---- overlay drawing (world coordinates; non-scaling strokes keep pixel widths)
  function line(path: readonly Vec2[], stroke: string, width: number, extra: Record<string, string | number> = {}): SVGElement {
    return svgEl('path', { d: pathData(path), fill: 'none', stroke, 'stroke-width': width, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'vector-effect': 'non-scaling-stroke', ...extra });
  }
  function dot(p: Vec2, px: number, fill: string, stroke: string, extra: Record<string, string | number> = {}): SVGElement {
    return svgEl('circle', { cx: p.x, cy: p.y, r: px / scale(), fill, stroke, 'stroke-width': 1.5, 'vector-effect': 'non-scaling-stroke', ...extra });
  }
  function entryDot(p: Vec2, extra: Record<string, string | number> = {}): SVGElement {
    const r = 7 / scale(),
      node = svgEl('path', { d: `M${p.x} ${p.y - r}L${p.x + r} ${p.y}L${p.x} ${p.y + r}L${p.x - r} ${p.y}Z`, fill: GOLD, stroke: INK, 'stroke-width': 2, 'vector-effect': 'non-scaling-stroke', ...extra });
    const title = svgEl('title', {});
    title.textContent = translate(T.entry);
    node.append(title);
    return node;
  }
  function pointAction(p: Vec2, side: -1 | 1, role: string, label: string, icon: 'minus' | 'cut' | 'trash', action: () => void, disabled = false): SVGElement {
    const s = scale(),
      v = host.getView(),
      width = host.map.clientWidth,
      height = host.map.clientHeight;
    const left = v.cx - width / 2 / s,
      top = v.cy - height / 2 / s;
    const cx = Math.max(left + 32 / s, Math.min(left + (width - 32) / s, p.x)) + (side * 17) / s;
    const cy = p.y - top < 42 / s ? p.y + 27 / s : p.y - 27 / s;
    const group = svgEl('g', { transform: `translate(${cx} ${cy}) scale(${1 / s})`, 'data-role': role, role: 'button', tabindex: working || disabled ? -1 : 0, 'aria-label': translate(label), 'aria-disabled': String(working || disabled) });
    const title = svgEl('title', {});
    title.textContent = translate(label);
    group.append(title, svgEl('circle', { r: 12, fill: cutPreview && icon === 'cut' ? DANGER : PAPER, stroke: '#8a6a2c', 'stroke-width': 1.5 }));
    const shape = icon === 'minus' ? 'M-5 0H5' : icon === 'trash' ? 'M-5 -3H5M-2 -5H2M-4 -3L-3 5H3L4 -3M-1 -1V3M1 -1V3' : 'M-4 -3L5 4M-4 3L5 -4M-3 -4a2 2 0 1 0 -4 0a2 2 0 1 0 4 0M-3 4a2 2 0 1 0 -4 0a2 2 0 1 0 4 0';
    group.append(svgEl('path', { d: shape, fill: 'none', stroke: icon === 'minus' ? INK : '#943c2b', 'stroke-width': 1.5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'pointer-events': 'none' }));
    group.addEventListener('keydown', event => {
      const key = (event as KeyboardEvent).key;
      if (key === 'Enter' || key === ' ') {
        event.preventDefault();
        event.stopPropagation();
        if (!working && !disabled) action();
      }
    });
    return group;
  }
  function drawHover(w?: World): void {
    const over = hover,
      shownPlan = plan?.world === w ? plan?.plan : undefined;
    const hovered = over?.kind === 'road' && current === 'roads' && over.index !== selected ? w?.roads?.[over.index] : undefined;
    const hoveredRiver = over?.kind === 'river' && current === 'rivers' && !shownPlan?.rivers.includes(over.index) ? w?.terrain.rivers[over.index] : undefined;
    if (hovered) hoverLayer.replaceChildren(line(hovered.path, '#fff1c4', Math.max(5, hovered.width * scale() + 3), { opacity: 0.6, 'data-hover': 'road' }));
    else if (hoveredRiver) hoverLayer.replaceChildren(line(hoveredRiver.path, '#bfe9f7', 6, { opacity: 0.7, 'data-hover': 'river' }));
    else hoverLayer.replaceChildren();
  }
  function drawRiverOverlay(): void {
    if (riverDrawLayer.parentNode !== svg) svg.replaceChildren(riverDrawLayer);
    const path = cursor && draft.length ? [...draft, cursor] : draft;
    riverDrawPath.setAttribute('d', path.length > 1 ? pathData(path) : '');
    while (riverDrawLayer.childElementCount > draft.length + 1) riverDrawLayer.lastElementChild!.remove();
    const radius = String(5 / scale());
    draft.forEach((point, index) => {
      let handle = riverDrawLayer.children[index + 1];
      if (!handle) {
        handle = dot(point, 5, '#75c5df', INK, { 'data-river-point': index });
        riverDrawLayer.append(handle);
      }
      handle.setAttribute('cx', String(point.x));
      handle.setAttribute('cy', String(point.y));
      handle.setAttribute('r', radius);
      handle.setAttribute('data-role', index === draft.length - 1 && draft.length >= 2 ? 'draw-last' : 'river-draw-point');
    });
  }
  /** Every road in the colour of its class, one path a class: what a click can take shows in any style of map. */
  function classLines(w: World): SVGElement[] {
    if (classCache && classCache.roads === w.roads) return classCache.lines;
    const paths = new Map<string, string>();
    (w.roads ?? []).forEach((road, index) => {
      const cls = roadClassOf(w, index);
      if (road.path.length > 1) paths.set(cls, (paths.get(cls) ?? '') + pathData(road.path));
    });
    const lines = CLASS_LINES.flatMap(([cls, stroke, width, dash]) => {
      const d = paths.get(cls);
      if (!d) return [];
      const shape = { d, fill: 'none', 'stroke-linejoin': 'round', 'vector-effect': 'non-scaling-stroke', 'pointer-events': 'none' };
      return [svgEl('path', { ...shape, stroke: INK, 'stroke-width': width + 2, opacity: 0.45 }), svgEl('path', { ...shape, stroke, 'stroke-width': width, 'data-road-class': cls, ...(dash ? { 'stroke-dasharray': dash } : {}) })];
    });
    classCache = { roads: w.roads, lines };
    return lines;
  }
  function drawOverlay(): void {
    if (current === 'off') return;
    const w = world();
    if (w && current === 'riverDraw') {
      drawRiverOverlay();
      return;
    }
    const nodes: SVGElement[] = [];
    if (w && (current === 'roads' || current === 'draw')) nodes.push(...classLines(w));
    // The points a new road can start from; closer than a fingertip, one stands for its neighbours.
    if (w && current === 'draw') {
      const taken = new Set<string>(),
        cell = 24 / scale();
      for (const j of [...junctions(w)].sort((a, b) => Number(!!b.site) - Number(!!a.site))) {
        const key = `${Math.floor(j.point.x / cell)},${Math.floor(j.point.y / cell)}`;
        if (taken.has(key)) continue;
        taken.add(key);
        nodes.push(dot(j.point, j.site ? 3.5 : 2.5, j.site ? GOLD : PAPER, INK, { opacity: 0.75 }));
      }
    }
    drawHover(w);
    nodes.push(hoverLayer);
    if (w && current === 'roads' && selected >= 0) {
      const road = w.roads?.[selected];
      if (road) {
        const geometry = editableRoadGeometry(road, w.mapSize),
          controls = drag?.controls ?? (pendingControls?.road === selected ? pendingControls.controls : geometry.controls);
        const entry = activeVertex >= 0 ? entryForControl(w, selected, activeVertex) : -1;
        if (entry >= 0) for (const index of roadEntryDeletionPlan(w, entry)) if (index !== selected) nodes.push(line(w.roads![index].path, GOLD, 5, { opacity: 0.7 }));
        if (drag?.moved && preview && drag.fronts) {
          for (const ring of drag.fronts(preview)) {
            if (ring.length) nodes.push(line([...ring, ring[0]], PAPER, 1.8, { 'stroke-dasharray': '5 3', opacity: .9 }));
          }
        }
        const shown = drag?.moved && preview ? preview.path : road.path;
        nodes.push(line(shown, INK, Math.max(7, road.width * scale() + 4), { opacity: 0.45 }), line(shown, activeVertex < 0 ? '#ffe09a' : GOLD, Math.max(activeVertex < 0 ? 5 : 3, road.width * scale()), { opacity: drag?.moved && !preview ? 0.5 : 1 }));
        nodes.push(line(road.path, 'transparent', 16, { 'data-role': 'road', 'data-road': selected }));
        if (activeSegment >= 0 && activeSegment < geometry.controls.length - 1) {
          const path = geometry.path.slice(geometry.controlIndices[activeSegment], geometry.controlIndices[activeSegment + 1] + 1);
          nodes.push(line(path, '#fff5c9', 7, { 'data-role': 'segment', 'data-road': selected, 'data-segment': activeSegment }));
        }
        if (drag?.moved) nodes.push(line(controls, GOLD, 3, { 'stroke-dasharray': '6 4' }));
        controls.forEach((p, i) => {
          const extra = { 'data-role': 'vertex', 'data-road': selected, 'data-index': i, 'data-selected': String(i === activeVertex), 'data-fixed': String((i === 0 || i === controls.length - 1) && fixedRoadEndpoint(w, selected, i === 0 ? 0 : 1)) };
          if (roadExitReports(w).some(e => e.class && e.point && sameRoadPoint(e.point, p))) nodes.push(entryDot(p, extra));
          else nodes.push(dot(p, i === activeVertex ? 7 : 5, i === activeVertex || i === activeSegment || (i === activeSegment + 1 && activeSegment >= 0) ? GOLD : PAPER, '#8a6a2c', extra));
        });
        if (activeVertex >= 0 && controls[activeVertex] && !drag) {
          const p = controls[activeVertex];
          nodes.push(entry >= 0 ? pointAction(p, -1, 'delete-entry', T.deleteEntry, 'trash', deleteActiveEntry) : pointAction(p, -1, 'remove-control', T.removePoint, 'minus', removeActiveVertex));
          nodes.push(pointAction(p, 1, 'cut-control', T.cutPoint, 'cut', () => void cutActiveVertex(), activeVertex === 0 || activeVertex === controls.length - 1));
        }
      }
    }
    if (w && current === 'roads')
      for (const e of roadExitReports(w))
        if (e.class && e.point) {
          const index = w.roads?.findIndex(r => sameRoadPoint(r.path[0], e.point!) || sameRoadPoint(r.path.at(-1)!, e.point!)) ?? -1;
          if (index < 0 || index === selected) continue;
          const g = editableRoadGeometry(w.roads![index], w.mapSize),
            i = sameRoadPoint(g.controls[0], e.point) ? 0 : g.controls.length - 1;
          nodes.push(entryDot(e.point, { 'data-role': 'vertex', 'data-road': index, 'data-index': i }));
        }
    if (w && current === 'draw') {
      const target = cursor && (insideRoadMap(cursor, w) ? (snapTarget(w, cursor) ?? cursor) : roadBorderPoint(cursor, w));
      const intention = target && draft.length ? [...draft, target] : draft,
        path = preview?.path ?? intention;
      if (path.length > 1) nodes.push(line(path, INK, 6, { opacity: 0.4 }), line(path, previewError ? DANGER : GOLD, 3, { 'stroke-dasharray': '6 4' }));
      draft.forEach((p, i) => nodes.push(dot(p, i === draft.length - 1 && draft.length >= 2 ? 7 : 4.5, i === draft.length - 1 ? GOLD : PAPER, '#8a6a2c', i === draft.length - 1 && draft.length >= 2 ? { 'data-role': 'draw-last' } : {})));
      if (target) nodes.push(dot(target, 9, 'none', GOLD, { 'stroke-width': 2 }));
      if (cursor && !insideRoadMap(cursor, w) && target) nodes.push(entryDot(target));
    }
    if (current === 'addRiver' && creation && creation.world === w) {
      const cells = creation.course.path,
        // The way down goes from cell to cell: drawn as the river will flow, not as stairs.
        path = chaikin(
          cells.filter((_, i) => i % 4 === 0 || i === cells.length - 1),
          3,
        );
      nodes.push(line(path, '#7acdf5', 4, { 'stroke-dasharray': '7 3' }), dot(path[0], 6, GOLD, INK), dot(path[path.length - 1], 6, '#7acdf5', INK));
    }
    if (w && current === 'rivers' && plan?.world === w) {
      for (const index of riverDraft ? [plan.plan.selected] : plan.plan.rivers) {
        const river = w.terrain.rivers[index];
        if (!river) continue;
        nodes.push(line(river.path, INK, index === plan.plan.selected ? 9 : 6, { opacity: 0.35 }), line(river.path, DANGER, index === plan.plan.selected ? 5 : 3, index === plan.plan.selected ? {} : { 'stroke-dasharray': '5 3' }));
      }
    }
    if (w && current === 'rivers' && riverDraft && plan?.world === w) {
      const { reach, anchors, points } = riverDraft;
      const from = anchors[reach],
        to = anchors[reach + 1];
      if (riverPreview?.edit === riverDraft && riverPreview.path.length > 1 && !riverDrag) nodes.push(line(riverPreview.path, INK, 7, { opacity: 0.35 }), line(riverPreview.path, '#7acdf5', 4, { 'data-preview': 'river' }));
      nodes.push(line([from, ...points, to], GOLD, 2, { 'stroke-dasharray': '6 4' }), dot(from, 7, PAPER, INK), dot(to, 7, PAPER, INK));
      points.forEach((p, i) => nodes.push(dot(p, i === riverDraft!.selected ? 7 : 5.5, i === riverDraft!.selected ? PAPER : GOLD, INK, { 'data-role': 'river-waypoint', 'data-index': i, 'data-selected': String(i === riverDraft!.selected) })));
    }
    svg.replaceChildren(...nodes);
  }

  // ---- panel
  function button(text: string, action: () => void, options: { primary?: boolean; danger?: boolean; disabled?: boolean } = {}): HTMLButtonElement {
    const b = el('button');
    b.type = 'button';
    setText(b, text);
    b.onclick = action;
    b.setAttribute('aria-label', translate(text));
    if (text === T.addRiver || text === T.moveSource) editorButtonIcon(b, 'family-water', '+');
    else if (text === T.addPoint) editorButtonIcon(b, 'display-roads', '+');
    else if (text === T.reroll) {
      const icon = el('i', 'art art-dice');
      icon.setAttribute('aria-hidden', 'true');
      b.prepend(icon);
      b.dataset.roadReroll = 'true';
    } else if (text === T.deleteRiver) editorButtonIcon(b, 'family-water', '×');
    else if (text === T.undoRiver || text === T.redoRiver) editorButtonIcon(b, 'family-water', text === T.undoRiver ? '↶' : '↷');
    else if (text === T.undo || text === T.redo) editorButtonIcon(b, 'display-roads', '↶');
    else if (text === T.deleteRoad) editorButtonIcon(b, 'display-roads', '×');
    else if (text === T.removePoint) editorButtonIcon(b, 'display-roads', '−');
    else if (text === T.deselect) editorButtonIcon(b, 'display-layers', '×');
    else editorButtonIcon(b, text === T.finish ? 'display-roads' : 'display-2d', text === T.finish ? '✓' : '×');
    if (options.primary) b.classList.add('primary');
    if (options.danger) b.classList.add('danger');
    b.disabled = !!options.disabled || working;
    return b;
  }
  function classSelect(value: RoadClass, onChange: (cls: RoadClass) => void): HTMLLabelElement {
    const label = el('label'),
      caption = el('span'),
      select = el('select');
    setText(caption, T.cls);
    for (const cls of ROAD_CLASS_ORDER) select.add(new Option(translate(CLASS_LABEL[cls]), cls));
    select.value = value;
    select.disabled = working;
    select.onchange = () => onChange(select.value as RoadClass);
    label.append(caption, select);
    return label;
  }
  const changes = (n: number): string => (n === 1 ? translate(touch ? T.touchChangedOne : T.changedOne) : fmt(touch ? T.touchChanged : T.changed, { n }));
  const sourceHint = (): string => (movingSource === undefined ? T.creationHint : T.moveSourceHint);
  function render(): void {
    const w = world(),
      busy = !!host.busy?.();
    const roadSession = !!host.tools?.includes('roads'),
      dirty = pending();
    sessionBar.hidden = !roadSession || (current === 'off' && !dirty);
    sessionBar.dataset.pending = String(dirty);
    sessionBar.setAttribute('aria-busy', String(working));
    sessionBar.setAttribute('aria-label', translate(T.validate));
    sessionHint.textContent = working ? translate(status || T.working) : dirty ? changes(Math.max(0, undoStack.length - sessionHistoryStart)) : translate(T.pending);
    feedback.textContent = lastFeedback;
    feedback.hidden = !lastFeedback;
    setText(validateButton, T.validate);
    setText(cancelButton, T.cancelEdits);
    setText(continueButton, T.continueEdits);
    continueButton.hidden = current !== 'off';
    cancelButton.hidden = mixed();
    continueButton.disabled = cancelButton.disabled = busy || working;
    validateButton.disabled = busy || working || (current === 'draw' && draft.length === 1);
    box.setAttribute('aria-busy', String(working));
    banner.setAttribute('aria-busy', String(working));
    svg.dataset.adding = String(addingPoint);
    for (const b of quickButtons) {
      b.setAttribute('aria-pressed', String(current === b.dataset.networkQuick));
      b.disabled = busy || working || !w;
    }
    for (const b of toolButtons) {
      const tool = b.dataset.networkTool;
      b.setAttribute('aria-pressed', String(current === tool || (b.id === 'rivers-open' && isRiverTool())));
      const unavailable = (tool === 'riverDraw' && (!w || !canDrawRiver(w))) || (tool === 'addRiver' && !creationWater(w));
      b.disabled = busy || working || !w || unavailable;
      // The reason is readable before the click (and on touch through the label), not only after a refused gesture.
      const reason = unavailable || (tool === 'riverDraw' && riverCapability(w).draw === 'convert') ? riverCapability(w).reason : undefined;
      if (reason) b.title = translate(reason);
      else if (tool === 'riverDraw' || tool === 'addRiver') b.removeAttribute('title');
    }
    setText(
      hint,
      current === 'roads'
        ? addingPoint
          ? addHint
          : roadsHint
        : current === 'draw'
          ? autoHint
          : current === 'rivers'
            ? T.riversHint
            : current === 'riverDraw'
              ? drawnEdit
                ? T.drawnRiverHint
                : T.riverDrawHint
              : current === 'addRiver'
                ? sourceHint()
                : roadSession
                  ? T.roads
                  : T.idle,
    );
    detail.replaceChildren();
    banner.hidden = current === 'off' || !(status || current === 'roads' || current === 'draw' || current === 'riverDraw' || current === 'addRiver' || (current === 'rivers' && !plan));
    // Help repeated from the panel, or news: an interface that shows the panel may keep the news only.
    banner.toggleAttribute('data-help', !status && !cutPreview);
    banner.textContent = status
      ? translate(status)
      : cutPreview
        ? translate(T.cutPreview)
        : current === 'roads'
          ? translate(addingPoint ? addHint : roadsHint)
          : current === 'draw'
            ? translate(autoHint)
            : current === 'riverDraw'
              ? translate(drawnEdit ? T.drawnRiverHint : riverCapability(w).draw === 'convert' ? T.riverConvertHint : T.riverDrawHint)
              : current === 'addRiver'
                ? translate(sourceHint())
                : translate(T.riversHint);
    if (!w || current === 'off') return;
    if (current === 'roads' || isRiverTool()) {
      const history = el('div', 'v2-network-row');
      history.dataset.role = 'network-history';
      history.append(
        button(isRiverTool() ? T.undoRiver : T.undo, () => void historyMove(false), { disabled: !historyEntry(false) }),
        button(isRiverTool() ? T.redoRiver : T.redo, () => void historyMove(true), { disabled: !historyEntry(true) }),
      );
      detail.append(history);
    }
    if (current === 'roads' && selected >= 0 && w.roads?.[selected]) {
      const road = w.roads[selected],
        title = el('strong'),
        info = el('span', 'hint');
      title.textContent = road.urban ? `${translate(road.urban.access ? 'Town access' : 'Town street')} · ${w.settlements?.find(t => t.key === road.urban!.key)?.name ?? road.urban.key}` : fmt(T.road, { n: selected + 1 });
      const geometry = editableRoadGeometry(road, w.mapSize);
      info.textContent = `${translate(activeVertex >= 0 ? T.pointSelected : activeSegment >= 0 ? T.segmentSelected : T.lineSelected)} · ${fmt(T.roadInfo, { distance: formatDistance(polylineLength(road.path), getDistanceUnit(), numberLocale()), points: geometry.controls.length })}`;
      const width = el('label'),
        widthCaption = el('span'),
        widthInput = el('input');
      widthCaption.textContent = `${translate(T.width).replace(/\s*[（(][^()（）]*[)）]\s*$/, '')} (${getDistanceUnit()})`;
      widthInput.type = 'number';
      widthInput.min = String(0.5 / unitFactor(getDistanceUnit()));
      widthInput.max = String(60 / unitFactor(getDistanceUnit()));
      widthInput.step = 'any';
      widthInput.value = String(Number((road.width / unitFactor(getDistanceUnit())).toFixed(2)));
      widthInput.disabled = working;
      const index = selected;
      widthInput.onchange = () => {
        const value = widthInput.valueAsNumber * unitFactor(getDistanceUnit()),
          reason = roadClassWidthReason(roadClassOf(w, index), value);
        if (reason) {
          announce(reason);
          widthInput.value = String(Number((road.width / unitFactor(getDistanceUnit())).toFixed(2)));
          return;
        }
        void edit(source => setRoadClass(source, index, roadClassOf(source, index), value).world);
      };
      width.append(widthCaption, widthInput);
      const row = el('div', 'v2-network-row');
      const add = button(T.addPoint, () => {
        addingPoint = !addingPoint;
        render();
        drawOverlay();
      });
      add.setAttribute('aria-pressed', String(addingPoint));
      row.append(
        add,
        button(T.reroll, () => void rerouteControls(index, geometry.controls, undefined, undefined, true)),
        button(T.removePoint, removeActiveVertex, { disabled: activeVertex < 0 }),
        button(T.deselect, () => {
          selected = -1;
          activeVertex = -1;
          activeSegment = -1;
          drawOverlay();
          render();
        }),
        button(T.deleteRoad, deleteSelectedRoad, { danger: true }),
      );
      // Curve edit on the selected segment: one waypoint pushed sideways, routed like a dragged point.
      const bend = (side: 1 | -1) => () => {
        try {
          const offset = side * Math.max(8, road.width * 3),
            bent = bendRoadSpan(geometry, activeSegment, offset, w);
          void rerouteControls(index, bent.controls, () => {
            activeVertex = bent.index;
            activeSegment = -1;
          });
        } catch (error) {
          announce(error instanceof Error ? error.message : String(error));
        }
      };
      const bendRow = el('div', 'v2-network-row');
      bendRow.dataset.role = 'road-bend';
      bendRow.append(button(T.bendLeft, bend(1), { disabled: activeSegment < 0 }), button(T.bendRight, bend(-1), { disabled: activeSegment < 0 }));
      // Network warnings: computed on the button only, kept while the world is unchanged.
      const report = networkCheck?.world === w ? networkCheck.report : undefined,
        checkRow = el('div', 'v2-network-check');
      checkRow.dataset.role = 'road-network-check';
      checkRow.append(
        button(T.checkNetwork, () => {
          const now = world();
          if (!now) return;
          networkCheck = { world: now, report: roadNetworkReport(now) };
          render();
        }),
      );
      if (report) {
        const own = report.issues.filter(i => i.road === index),
          summary = el('span', 'hint');
        summary.textContent = `${report.issues.length ? fmt(T.networkIssues, { n: report.issues.length, s: own.length }) : translate(T.networkOk)} ${fmt(T.networkJunctions, { n: report.junctions.filter(j => j.degree > 2).length })}`;
        checkRow.append(summary);
        for (const issue of own.slice(0, 4)) {
          const note = el('span', 'hint');
          note.dataset.issue = issue.kind;
          note.textContent = fmt(issue.message, issue.values ?? {});
          checkRow.append(note);
        }
      }
      detail.append(
        title,
        info,
        // What a road is mostly opened for: a point, a removal.
        row,
        classSelect(roadClassOf(w, index), cls => {
          const reason = roadClassWidthReason(cls);
          if (reason) announce(reason);
          else void rerouteControls(index, geometry.controls, undefined, cls);
        }),
        width,
        bendRow,
        checkRow,
      );
    } else if (current === 'draw') {
      const count = el('span', 'hint');
      count.textContent = fmt(T.points, { n: draft.length });
      const row = el('div', 'v2-network-row');
      const cancel = button(T.cancel, () => {
        if (cancelRouting) {
          stop();
          return;
        }
        clearRoadDraft();
      });
      cancel.disabled = working ? !cancelRouting : !draft.length;
      row.append(
        button(
          T.reroll,
          () => {
            drawVariant++;
            cursor = undefined;
            queuePreview();
            drawOverlay();
            render();
          },
          { disabled: draft.length < 2 },
        ),
        button(T.finish, () => void finishDraft(), { primary: true, disabled: draft.length < 2 }),
        cancel,
      );
      detail.append(
        classSelect(drawClass, cls => {
          drawClass = cls;
          queuePreview();
        }),
        count,
        row,
      );
    } else if (current === 'riverDraw') {
      const width = el('label'),
        caption = el('span'),
        input = el('input');
      caption.textContent = `${translate(T.riverWidth)} (${getDistanceUnit()})`;
      input.type = 'number';
      input.value = String(Number((riverWidth / unitFactor(getDistanceUnit())).toFixed(3)));
      input.step = 'any';
      input.min = String(1 / unitFactor(getDistanceUnit()));
      input.max = String(MAX_RIVER_WIDTH / unitFactor(getDistanceUnit()));
      input.disabled = working;
      input.onchange = () => {
        // Out of range: the nearest width allowed, shown in the field.
        if (Number.isFinite(input.valueAsNumber)) riverWidth = Math.max(1, Math.min(MAX_RIVER_WIDTH, input.valueAsNumber * unitFactor(getDistanceUnit())));
        input.value = String(Number((riverWidth / unitFactor(getDistanceUnit())).toFixed(3)));
      };
      width.append(caption, input);
      const row = el('div', 'v2-network-row');
      row.append(button(T.finishRiver, finishRiver, { primary: true, disabled: draft.length < 2 }), button(T.cancel, clearRiverDraft, { disabled: !draft.length }));
      detail.append(width, row);
    } else if (current === 'rivers' && plan?.world === w) {
      const river = w.terrain.rivers[plan.plan.selected],
        entry = w.names?.entries.find(e => e.kind === 'river' && (e.path === river?.path || e.id === `river:${river?.id}`));
      const name = entry?.parts ? presentName(entry.parts, namePresentation(host.getSettings?.())) : (entry?.text ?? river?.name ?? translate(T.aRiver)),
        extra = plan.plan.rivers.length - 1;
      const summary = el('strong');
      summary.textContent = extra > 0 ? fmt(T.riverPlan, { name, n: extra }) : fmt(T.riverOnly, { name });
      if (riverDraft) {
        const edit = riverDraft;
        const label = el('label'),
          caption = el('span'),
          choice = el('select');
        setText(caption, T.riverReach);
        for (let i = 0; i + 1 < edit.anchors.length; i++) choice.add(new Option(String(i + 1), String(i)));
        choice.value = String(edit.reach);
        choice.disabled = working;
        choice.onchange = () => {
          edit.reach = Number(choice.value);
          setRiverWaypoints(savedRiverWaypoints(w, plan!.plan.selected, edit.reach), -1);
        };
        label.append(caption, choice);
        const instructions = el('p'),
          previewState = el('span', 'hint');
        setText(instructions, T.waypointsHint);
        previewState.textContent = riverPreview?.edit === edit ? (riverPreview.error ?? '') : edit.points.length ? translate(T.riverPreviewing) : '';
        previewState.hidden = !previewState.textContent;
        detail.append(
          label,
          instructions,
          previewState,
          button(T.removePoint, () => removeRiverWaypoint(edit.selected >= 0 ? edit.selected : edit.points.length - 1), { disabled: !edit.points.length }),
          button(T.applyRiver, () => void applyRiverDraft(), { primary: true, disabled: !edit.points.length }),
          button(T.cancel, () => {
            riverDraft = undefined;
            resetRiverPreview();
            drawOverlay();
            render();
          }),
        );
        return;
      }
      const row = el('div', 'v2-network-row');
      const anchors = riverReachAnchors(w, plan.plan.selected);
      if (anchors.length >= 2 && host.getSettings?.())
        row.append(
          button(T.rerouteRiver, () => {
            riverDraft = { reach: 0, anchors, points: [], selected: -1 };
            hover = undefined;
            setRiverWaypoints(savedRiverWaypoints(w, plan!.plan.selected, 0), -1);
          }),
        );
      const drawnIndex = plan.plan.selected;
      if (drawnRiverOf(w, drawnIndex)) row.append(button(T.editDrawnRiver, () => editDrawnRiver(w, drawnIndex)));
      else if (anchors.length < 2) {
        const source = river?.reachCells?.[0];
        if (source !== undefined && creationWater(w)?.editSource?.creations?.some(c => c.sourceCell === source))
          row.append(
            button(T.moveSource, () => {
              if (!start('addRiver')) return;
              movingSource = source;
              render();
            }),
          );
        else {
          const unavailable = button(T.rerouteRiver, () => {}, { disabled: true });
          unavailable.title = translate(T.riverReshapeUnavailable);
          row.append(unavailable);
        }
      }
      row.append(
        button(T.deleteRiver, () => void deletePlannedRiver(), { primary: true }),
        button(T.cancel, () => {
          plan = undefined;
          drawOverlay();
          render();
        }),
      );
      detail.append(summary, row);
    }
  }
  function sync(): void {
    const w = world();
    if (!w) {
      clearSession();
      undoStack.length = redoStack.length = 0;
      stop();
      render();
      return;
    }
    if (creation && creation.world !== w) creation = undefined;
    if (w !== knownWorld && !working) {
      keepReach(w);
      riverDraft = undefined;
      if (!followSession(host.getWorld()!)) {
        clearSession();
        undoStack.length = redoStack.length = 0;
        sessionHistoryStart = 0;
      }
      clearHold();
      cancelPreview();
      selected = -1;
      activeVertex = -1;
      activeSegment = -1;
      draft = [];
      drawnEdit = undefined;
      drag = undefined;
    }
    knownWorld = w;
    if (selected >= (w.roads?.length ?? 0)) {
      selected = -1;
      activeVertex = -1;
    }
    if (plan && plan.world !== w) {
      plan = undefined;
      riverDraft = undefined;
    }
    // Another edit of the map leaves the waypoints being placed where they are.
    if (current === 'rivers' && !plan) takeReach(w);
    if (current !== 'off') drawOverlay();
    render();
  }
  const offLanguage = onLanguageChange(() => {
    svg.setAttribute('aria-label', translate(T.overlay));
    drawOverlay();
    render();
  });
  const offUnits = onUnitsChange(render);
  render();
  let destroyed = false;
  const editor: NetworkEditor = {
    sync,
    start,
    stop,
    pending,
    validate: validateSession,
    cancel: cancelSession,
    async history(redo) {
      if (!redo && takePointBack()) return true;
      if (isRiverTool() || !host.tools?.includes('roads') || !historyEntry(redo)) return false;
      await historyMove(redo);
      return true;
    },
    active: () => current !== 'off',
    tool: () => current,
    toWorld,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      if (mountedHere.get(modeToken) === editor) mountedHere.delete(modeToken);
      stop();
      offLanguage();
      offUnits();
      host.map.removeEventListener('pointerdown', onPointerDown, true);
      host.map.removeEventListener('pointermove', onPointerMove, true);
      host.map.removeEventListener('pointerup', onPointerUp, true);
      host.map.removeEventListener('pointercancel', onPointerUp, true);
      host.map.removeEventListener('click', onClick, true);
      host.map.removeEventListener('dblclick', onDoubleClick, true);
      host.map.removeEventListener('contextmenu', onContextMenu, true);
      host.map.removeEventListener('v2-map-view', scheduleFollow);
      overlayResize?.disconnect();
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('v2-edit-mode', onMode);
      svg.remove();
      banner.remove();
      shortcuts?.remove();
      sessionBar.remove();
      box.remove();
    },
  };
  mountedHere.set(modeToken, editor);
  return editor;
}
/** Language of the default copy, for hosts that build their own entry button. */
export const networkEditorLabel = (): string => (getLanguage() === 'fr' ? 'Réseau régional' : 'Regional network');
