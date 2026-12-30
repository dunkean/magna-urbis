/**
 * The selected house, lot, block, quarter or wall, pulled directly on the map: its handles show as soon as it is
 * selected. A house keeps one draft across moves, turns and resizes, applied as one undo step.
 *
 * `mountShapeTools(state, actions)` once; a selection surface then says what is selected with `shapeToolsOf(state)`.
 * `mountAreaUse(host, …)` puts the choice of what a quarter or a block becomes in any card.
 */
import type { PageActions, PageState } from './contract';
import type { UrbanBuilding, Vec2, World } from '../../gen/types';
import type { Layout, Shape } from '../../../../rust/bridge/urban';
import type { V2Settings } from '../contracts';
import type { Entity, TownHit } from '../entityPick';
import { polygonArea as signedArea } from '../../gen/core/geom';
import { inscribed, pointInRing } from '../../gen/geo/poly';
import { blockEditKey } from '../../../../rust/bridge/urbanBlockEdits';
import { quarterEditKey } from '../../../../rust/bridge/urbanQuarterEdits';
import { registerMessages, translate } from '../i18n';
import { createShapeHandles, type HandleActions, type HandleDrag, type HandleShape, type ShapeHandles } from '../shapeHandles';
import { followBoundary, heldInside, SHARED_GAP } from '../shapeBoundary';
import { houseFrame, limitedTransform, pulledHouse, shownAxis } from '../houseShape';
import { bodyTransform, composeTransforms, isIdentityTransform, ringCentroid, transformRing, transformBuilding, type BuildingTransform } from '../buildingPlacement';
import { previewBuildingPlacement, townUrban } from '../edits';
import { controlledContour, editableContours, settingsForContourEdits, type ContourEdit, type ContourKind, type ContourTarget } from '../contourEdits';
import { contourProblem } from '../contourGeometry';
import { canDrawCurtain, editableWalls, insertVertex, moveVertex, removeVertex, wallShapeRefusal, wallShapeTarget, type WallShape, type WallShapeTarget } from '../wallShape';
import { areaRings, AREA_USES, areaUseOf, emptiedQuarter, harbourAllowed, heldByProgramme, holdsBuilding, needsBlocks, openUse, settingsWithAreaUse, unbuiltBlock, unbuiltQuarter, type AreaRef, type AreaUse } from '../areaUse';
import { compatibleBuildingTypes, polygonArea } from '../urbanEditOptions';
import { urbanRoleChoices } from '../urbanRoleNames';
import { overrideEntries } from '../subdivisionGroup';
import { editFeedback, type EditScope } from '../editFeedback';
import { registerTexts } from '../editTexts';
import { nativeCityRecords } from '../nativeProducts';
import { commitHouseEdit, houseEditTarget, houseIndexOf, houseParts, houseTransformEdit, withBodyTransforms, type HouseEditTarget } from './houseEditTools';
import { commitWallShape } from './wallEditor';
import { outlineResult, runTownEdit } from './mapEditing';
import { editHistoryOf } from './editHistory';
import { $ } from './dom';
import '../shapeTools.css';

const NO_STREET = 'No street reaches this ground, so no house can stand here. Draw a road to it, then choose again. A garden or a square needs no street.';
const TOO_SMALL = 'No building fits on this ground: it is too small or too narrow. It can be a garden or a square.';
/** The least ground a house lot takes, in m². */
const LEAST_GROUND = 100;
const HELD = 'The town keeps this ground for a great building or a public place: its use cannot change.';
const NOT_THERE = 'The quarter cannot be drawn in this outline. Pull another point, or pull it less far.';

const LOT_GONE = 'A lot whose content you chose would lose its place there. Pull the outline less far, or give that lot back the content of its culture first.';
const NOT_BUILT = 'This town cannot build that here. Its lots and houses stay as they were: choose another use.';
const WALL_WAITS = 'The new wall is not applied yet. Applying it redraws the whole town: lots and houses changed by hand can be lost.';
const TEXTS = [
  'The house would stand on another building.',
  'The house would leave its lot.',
  'This outline cannot be built: it crosses itself or is too small.',
  'The outline must enclose an area without touching or crossing itself.',
  'Keep neighbouring circuits on the same side of the edited wall.',
  'This wall cannot be drawn there.',
  'Wait for the current generation to finish.',
  'The edit could not be applied; the previous state is kept.',
  NO_STREET,
  TOO_SMALL,
  HELD,
  NOT_THERE,
  LOT_GONE,
  NOT_BUILT,
  'Draw a road here',
  'Move a wall',
  'Put the outline back',
  WALL_WAITS,
  'Regenerate the town',
  'What it becomes',
  'Not built: choose what stands here.',
  'Every kind',
  'Another kind…',
  'No navigable water here.',
  'Move a house',
  'Turn a house',
  'Resize a house',
  'Move a lot boundary',
  'Move a block boundary',
  'Move a quarter boundary',
  'Change a quarter',
  'Change a block',
  ...AREA_USES.flatMap(use => [use.label, use.help]),
];
// A text another module already translates keeps its translation.
registerTexts(TEXTS);
registerMessages({
  'Adjust the house, then apply its position.': { en: 'Adjust the house, then apply its position.', fr: 'Ajustez le bâtiment puis validez sa position.' },
});

export type ShapeSelection = { kind: 'building'; hit: TownHit } | { kind: ContourKind; town: string; id: string } | { kind: 'wall'; town: string; key: string };

export interface ShapeTools {
  readonly handles: ShapeHandles;
  /** Shows the handles of the selection; nothing: none. A selection without a pullable shape shows none. */
  select(selection?: ShapeSelection): void;
  selection(): ShapeSelection | undefined;
  /** A point inside the selected area in the world on screen, for a sheet that finds its entity again by point. */
  anchor(entity: Entity): Vec2 | undefined;
  /** Applies a pulled shape as the release of a drag does; the refusal, if any. For the test hook and other tools. */
  drop(drag: HandleDrag): Promise<string | undefined>;
  setUse(area: AreaRef, use: AreaUse | { role: string }): Promise<string | undefined>;
  /** Undo before the edits of the map: the last outline that waits goes back; false without any. */
  undoWaiting(): boolean;
  destroy(): void;
}

const tools = new WeakMap<PageState, ShapeTools>();
/** The page's shape tools; undefined before their mount (and in tests that mount none). */
export const shapeToolsOf = (state: PageState): ShapeTools | undefined => tools.get(state);

const AREA_KINDS: readonly string[] = ['quarter', 'block', 'parcel'];
/** Edit modes in which a selection keeps its handles: the selection tool and the runs it starts. */
const SELECTING = new Set(['buildings', 'selection', 'busy', 'family']);
const layoutOf = (world: World | undefined, town: string) => nativeCityRecords(world)?.[town]?.layouts[0];

const groundOf = (layout: Layout | undefined, area: AreaRef): number => (layout ? areaRings(layout, area.kind, area.index).reduce((sum, outer) => sum + polygonArea({ outer }), 0) : 0);
/** The edit id of a picked area. */
export function areaId(state: PageState, town: string, kind: ContourKind, index: number): string | undefined {
  const layout = layoutOf(state.world, town);
  if (kind === 'parcel') return state.world && townUrban(state.world, town)?.parcels[index]?.nativeId;
  if (!layout) return undefined;
  return kind === 'quarter' ? quarterEditKey(layout, index) : blockEditKey(layout, index, overrideEntries(state.settings, town, 'block'));
}
/** What the handles pull for an entity of the map. */
export function selectionOfEntity(state: PageState, entity: Entity): ShapeSelection | undefined {
  if (entity.kind === 'building' && entity.hit) return { kind: 'building', hit: entity.hit };
  if (!entity.town) return undefined;
  if (AREA_KINDS.includes(entity.kind)) {
    const kind = entity.kind as ContourKind,
      id = areaId(state, entity.town, kind, entity.index);
    return id ? { kind, town: entity.town, id } : undefined;
  }
  return ['wall', 'fort', 'tower'].includes(entity.kind) && entity.fortification ? { kind: 'wall', town: entity.town, key: entity.fortification.key } : undefined;
}

/** The wall after a drag: the pulled points one by one, each gate keeping its place on its side. */
export function pulledWall(source: WallShape, points: readonly Vec2[]): WallShape | undefined {
  const { ring } = source,
    same = (a: Vec2, b: Vec2) => a.x === b.x && a.y === b.y;
  let k = 0;
  while (k < Math.min(ring.length, points.length) && same(ring[k], points[k])) k++;
  if (points.length === ring.length + 1) {
    const a = ring[(k + ring.length - 1) % ring.length],
      b = ring[k % ring.length],
      added = insertVertex(source, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    return moveVertex(added.shape, added.index, points[k]);
  }
  if (points.length === ring.length - 1) return removeVertex(source, k);
  let shape = source;
  points.forEach((p, i) => {
    if (!same(ring[i], p)) shape = moveVertex(shape, i, p);
  });
  return shape;
}

export function mountShapeTools(state: PageState, actions: PageActions): ShapeTools {
  const map = $('#map');
  const handles = createShapeHandles({ map, projection: () => state.client.viewer.projection(), groundAt: (sx, sy) => state.client.groundAt(sx, sy, map.clientWidth, map.clientHeight), busy: () => state.busy });
  let current: ShapeSelection | undefined, session: HandleActions | undefined;

  const failure = (error: unknown): string => {
    const why = error instanceof Error ? error.message : String(error);
    return /could not draw quarter/.test(why) ? NOT_THERE : /House edit refused|forced_use_refused/.test(why) ? LOT_GONE : `${translate('The edit could not be applied; the previous state is kept.')} ${translate(why)}`;
  };
  const show = (shape: HandleShape, next: HandleActions): void => {
    session = next;
    handles.show([shape], next);
  };
  function hide(): void {
    session = undefined;
    handles.hide();
  }

  // ---------------------------------------------------------------------------------------------- outlines that wait
  /** Pulled outlines whose run replaces more than what was pulled: kept on the map, applied on request only. `from` is
   * the outline on the map they started from: once it changed (undone, regenerated, redrawn) they no longer hold. */
  interface Waiting {
    from: string;
    points: readonly Vec2[];
    draft?: WallShape;
    pose?: BuildingTransform;
    blocked?: boolean;
    reason: string;
    action: string;
    /** The outline on the map as it stands now. */
    now(): string | undefined;
    run(): Promise<void>;
  }
  const waiting = new Map<string, Waiting>();
  const waitingKey = (selection: ShapeSelection | undefined): string => (!selection ? '' : selection.kind === 'building' ? `outline:building:${selection.hit.settlement}:${selection.hit.index}` : `outline:${selection.kind}:${selection.town}:${'id' in selection ? selection.id : selection.key}`);
  function heldOutline(selection: ShapeSelection, from: string): Waiting | undefined {
    const key = waitingKey(selection),
      held = waiting.get(key);
    if (!held || held.from === from) return held;
    dropWaiting(key);
    return undefined;
  }
  function dropWaiting(key: string): void {
    waiting.delete(key);
    editFeedback.settle(key);
    offer();
  }
  /** The map changed: an outline that is no longer there, or no longer the same, has nothing to apply. */
  function dropStale(): void {
    for (const [key, held] of [...waiting]) if (held.now() !== held.from) dropWaiting(key);
  }
  function putBack(key: string): void {
    dropWaiting(key);
    if (waitingKey(current) === key) select(current);
  }
  /** Keeps the outline and offers its run; `apply` answers with a refusal. */
  function wait(selection: ShapeSelection, scope: EditScope, held: Omit<Waiting, 'run'>, apply: () => Promise<string | undefined>): void {
    const key = waitingKey(selection),
      town = selection.kind !== 'building' && state.world && townUrban(state.world, selection.town);
    const run = async (): Promise<void> => {
      if (held.now() !== held.from) return putBack(key);
      if (held.blocked) return actions.toast(translate(held.reason), true);
      const refusal = await apply();
      if (refusal) return actions.toast(translate(refusal), true);
      dropWaiting(key);
      if (waitingKey(current) === key) select(current);
    };
    waiting.delete(key);
    waiting.set(key, { ...held, run });
    editFeedback.announce({ scope, key, reason: held.reason, blocked: held.blocked, replaces: town ? { buildings: town.buildings.length, lots: town.parcels.length } : undefined, action: held.action, run, drop: () => putBack(key) });
    select(selection);
  }
  const panel = document.createElement('div');
  panel.className = 'v2-shape-offer';
  panel.setAttribute('role', 'status');
  panel.hidden = true;
  map.append(panel);
  /** The offer of the selected outline, on the map. */
  function offer(): void {
    const key = waitingKey(current),
      held = waiting.get(key);
    panel.hidden = !held;
    panel.replaceChildren();
    if (!held) return;
    const reason = document.createElement('p'),
      run = document.createElement('button'),
      back = document.createElement('button');
    reason.textContent = translate(held.reason);
    run.type = back.type = 'button';
    run.className = 'primary';
    run.dataset.waiting = 'run';
    run.disabled = !!held.blocked;
    run.textContent = translate(held.action);
    run.onclick = () => void held.run();
    back.textContent = translate(held.pose ? 'Cancel' : 'Put the outline back');
    back.onclick = () => putBack(key);
    panel.append(reason, run, back);
  }
  // The map under the offer is neither moved nor picked.
  for (const type of ['pointerdown', 'click', 'dblclick']) panel.addEventListener(type, event => event.stopPropagation());

  // ---------------------------------------------------------------------------------------------- house
  function showHouse(hit: TownHit): void {
    const target = houseEditTarget(state, hit);
    if (!target || !state.world) return hide();
    const selection = { kind: 'building', hit } as const,
      world = state.world,
      now = () => state.world === world ? 'current' : undefined,
      draft = heldOutline(selection, 'current'),
      previous = houseTransformEdit(state, target)?.transform,
      axis = shownAxis(target.source.poly, previous),
      turned = previous?.angle ?? 0;
    // Generated houses can already touch a wing or stand over their lot line: only what the edit adds is refused.
    const parts = houseParts(state, hit),
      frame = houseFrame(
        parts.map(part => part.building),
        axis + turned,
      ),
      shown = draft?.points ?? frame,
      rotation = turned + (draft?.pose?.angle ?? 0),
      bodies = parts.map(part => part.index),
      placed = (body: UrbanBuilding, index: number) => previewBuildingPlacement(state.world!, hit.settlement, index, body, undefined, bodies),
      present = parts.map(part => placed(part.building, part.index)),
      ownPart = (next: BuildingTransform, body: UrbanBuilding) => (parts.length > 1 ? bodyTransform(next, previous, frame, body.poly) : next);
    const candidate = (drag: HandleDrag) => {
      const delta = pulledHouse(shown, drag.points, drag.part, axis, rotation),
        next = composeTransforms(draft?.pose, delta),
        bounded = limitedTransform(previous, next);
      if (next.stretch && bounded.stretch) next.stretch = { ...next.stretch, along: bounded.stretch.along / (previous?.stretch?.along ?? 1), across: bounded.stretch.across / (previous?.stretch?.across ?? 1) };
      const moved = parts.map(part => transformBuilding(part.target.source, composeTransforms(houseTransformEdit(state, part.target)?.transform, ownPart(next, part.building)))),
        reports = moved.map((body, i) => placed(body, parts[i].index)),
        refusal = reports.some((report, i) => report?.collisions.some(other => !present[i]?.collisions.includes(other)))
          ? 'The house would stand on another building.'
          : reports.some((report, i) => report?.insideLot === false && present[i]?.insideLot !== false)
            ? 'The house would leave its lot.'
            : undefined;
      return { next, refusal, rings: moved.map(body => body.poly) };
    };
    show(
      { id: `house:${hit.settlement}:${hit.index}`, points: shown, closed: true, mode: 'box', axis: (rotation * Math.PI) / 180 },
      {
        move: drag => {
          const { rings, refusal } = candidate(drag);
          handles.preview(rings, !!refusal);
        },
        drop: async drag => {
          const { next, refusal, rings } = candidate(drag);
          if (isIdentityTransform(next)) return putBack(waitingKey(selection));
          // Retain even an intermediate overlap: turning the house may clear it.
          const pose = next.stretch ? { ...next, stretch: { ...next.stretch, axis: axis + turned } } : next;
          const points = transformRing(frame, pose, ringCentroid(frame));
          wait(selection, 'building', {
            from: 'current', now, points, pose: next, blocked: !!refusal,
            reason: refusal ?? 'Adjust the house, then apply its position.', action: 'Apply',
          }, () => commitHouse(target, hit, next, drag.part, held => parts.map(part => ({ target: part.target, next: ownPart(held, part.building) }))));
          handles.preview(rings, !!refusal);
        },
      },
    );
  }
  async function commitHouse(target: HouseEditTarget, hit: TownHit, next: BuildingTransform, part: HandleDrag['part'], split: (next: BuildingTransform) => Parameters<typeof withBodyTransforms>[1]): Promise<string | undefined> {
    if (state.busy) return 'Wait for the current generation to finish.';
    const inspector = !$('#inspector').hidden && $('#inspector').dataset.scope === 'house';
    try {
      const world = await editFeedback.update('building', () => commitHouseEdit(state, actions, withBodyTransforms(state, split(next)), part === 'whole' ? 'Move a house' : part === 'turn' ? 'Turn a house' : 'Resize a house')),
        index = world && houseIndexOf(world, target),
        building = index !== undefined ? townUrban(world!, hit.settlement)?.buildings[index] : undefined;
      if (index === undefined || !building) return;
      const shown = { settlement: hit.settlement, index, building };
      if (inspector) actions.showBuilding(shown);
      else actions.inspectEntity(inscribed(building.poly, building.courtyards ?? []).c, shown);
    } catch (error) {
      return failure(error);
    }
  }

  // ---------------------------------------------------------------------------------------------- areas
  function showArea(selection: Extract<ShapeSelection, { id: string }>): void {
    const world = state.world;
    if (!world) return hide();
    const all = editableContours(world, selection.kind, state.settings).filter(target => target.town === selection.town),
      target = all.find(target => target.id === selection.id);
    // An unused quarter has no outline of its own: its blocks can be chosen, its limits cannot be pulled. An emptied one
    // takes a use first.
    if (!target || (selection.kind === 'quarter' && emptiedQuarter(target.layout, target.index))) return hide();
    const outline = target.shape.outer,
      from = JSON.stringify(outline);
    const lots = target.kind === 'parcel' ? nativeCityRecords(world)?.[target.town]?.partitions?.[0]?.parcels : undefined;
    const block = lots?.[target.index]?.block;
    let near: ContourTarget[] | undefined;
    /** The areas along the pulled boundary, with their outline once it moved. */
    const followers = (points: readonly Vec2[]): { target: ContourTarget; ring: Vec2[] }[] => {
      near ??= all.filter(other => other !== target && (!lots || lots[other.index]?.block === block) && touches(other.shape.outer, outline));
      return near.flatMap(other => {
        const ring = followBoundary(other.shape.outer, outline, points);
        // A quarter that gave ground up leaves it open: its neighbours would be drawn again whole to take it.
        if (!ring || (target.kind === 'quarter' && polygonArea({ outer: ring }) > polygonArea({ outer: other.shape.outer }) + 1)) return [];
        return [{ target: other, ring }];
      });
    };
    const shapeOf = (points: readonly Vec2[]): Shape => ({ outer: points.map(p => ({ x: p.x, y: p.y })), holes: target.shape.holes });
    const wrong = (points: readonly Vec2[]): boolean => !!contourProblem(shapeOf(points)) || Math.abs(polygonArea({ outer: points })) < 4;
    // A lot stays within its block: past the street, the pulled point slides along it.
    const limit = block === undefined ? undefined : target.layout.blocks[block]?.shape.outer;
    const fitted = (points: readonly Vec2[]): readonly Vec2[] => (limit ? heldInside(points, limit) : points);
    const valid = (points: readonly Vec2[], neighbours: ReturnType<typeof followers>) =>
      !wrong(points) && (!lots || (signedArea(points) * signedArea(outline) > 0 && neighbours.every(({ ring, target }) => {
        const adjacent = { outer: ring, holes: target.shape.holes };
        return signedArea(ring) * signedArea(target.shape.outer) > 0 && polygonArea(adjacent) >= 4 && !contourProblem(adjacent);
      })));
    /** Stop before shrinking a neighbour to a line or turning it inside out. */
    let good: readonly Vec2[] | undefined;
    show(
      { id: `${target.kind}:${target.id}`, points: heldOutline(selection, from)?.points ?? outline, closed: true, mode: 'points' },
      {
        move: drag => {
          const points = fitted(drag.points);
          const next = followers(points);
          if (valid(points, next)) {
            good = points;
            handles.preview(next.map(f => f.ring));
          }
          return good ?? outline;
        },
        cancel: () => {
          good = undefined;
        },
        drop: async drag => {
          const points = fitted(drag.points);
          good = undefined;
          const adjacent = followers(points);
          if (!valid(points, adjacent)) return 'This outline cannot be built: it crosses itself or is too small.';
          const shape = shapeOf(points);
          // Pulled against a limit, back where it was: nothing to build.
          if (controlledContour(target.shape, shape) === shape && points.length >= outline.length) return void select(selection);
          // Read when the run starts: an outline that waited keeps the edits made since.
          const recipe = (): V2Settings => {
            // Record the neighbouring lots shown in the preview too. Relying on
            // subtraction alone leaves a strip behind when the pulled lot shrinks.
            const edits: ContourEdit[] = [{ target, shape }];
            for (const f of adjacent) {
              const next: Shape = { outer: f.ring, holes: f.target.shape.holes };
              if (contourProblem(next)) continue;
              // The last outline pulled wins over the one a neighbour was given before.
              if (lots || polygonArea(next) > polygonArea(f.target.shape) + 1) edits.push({ target: f.target, shape: next });
            }
            return settingsForContourEdits(state.settings, edits);
          };
          const apply = () =>
            commitTown(target.kind === 'parcel' ? 'lot' : target.kind, target.town, recipe(), target.kind === 'parcel' ? 'Move a lot boundary' : target.kind === 'block' ? 'Move a block boundary' : 'Move a quarter boundary', (updated, before) => {
              const { warning, kept } = outlineResult(before, updated, { target, shape });
              // Pulled back to where the engine had it: that is what was asked.
              if (warning && /same as the current outline|identique au contour actuel/.test(warning)) return undefined;
              if (!kept && warning) actions.toast(warning, true);
              return kept ? warning : undefined;
            });
          return apply();
        },
      },
    );
  }
  async function commitTown(scope: EditScope, town: string, settings: V2Settings, label: string, check?: Parameters<typeof runTownEdit>[2]['check'], then?: Parameters<typeof runTownEdit>[2]['then']): Promise<string | undefined> {
    if (state.busy) return 'Wait for the current generation to finish.';
    try {
      return await editFeedback.update(scope, () => runTownEdit(state, actions, { town, settings, label, check, then }));
    } catch (error) {
      return failure(error);
    }
  }

  // ---------------------------------------------------------------------------------------------- walls
  function showWall(town: string, key: string): void {
    const target: WallShapeTarget | undefined = canDrawCurtain(key) ? wallShapeTarget(state.world, town, key) : undefined;
    if (!target) return hide();
    const neighbours = editableWalls(state.world).flatMap(wall => (wall.town === town && wall.key !== key ? [wall.source.ring] : []));
    const from = JSON.stringify(target.source.ring),
      selection: ShapeSelection & { town: string } = { kind: 'wall', town, key },
      held = heldOutline(selection, from),
      source = held?.draft ?? target.source;
    const read = (points: readonly Vec2[]) => {
      const draft = pulledWall(source, points);
      return { draft, refusal: draft ? wallShapeRefusal(target.source, draft, key, neighbours) : 'invalid-ring' };
    };
    show(
      { id: `wall:${key}`, points: source.ring, closed: true, mode: 'points' },
      {
        move: drag => {
          const { draft, refusal } = read(drag.points);
          // The gates ride along: a small mark where each one goes.
          handles.preview(draft?.gates.map(gate => gateMark(gate.at)) ?? [], !!refusal);
        },
        drop: async drag => {
          const { draft, refusal } = read(drag.points);
          if (refusal === 'neighbouring-circuit') return 'Keep neighbouring circuits on the same side of the edited wall.';
          if (refusal === 'invalid-ring') return 'The outline must enclose an area without touching or crossing itself.';
          if (refusal || !draft) return 'This wall cannot be drawn there.';
          if (state.busy) return 'Wait for the current generation to finish.';
          const shape = () => commitWallShape(state, actions, target, draft),
            history = editHistoryOf(state),
            apply = async () => ((await editFeedback.update('town', () => (history ? history.edit('Move a wall', shape) : shape()))) ? undefined : 'This wall cannot be drawn there.');
          const now = (): string | undefined => {
            const ring = wallShapeTarget(state.world, town, key)?.source.ring;
            return ring && JSON.stringify(ring);
          };
          wait(selection, 'town', { from, now, points: draft.ring, draft, reason: WALL_WAITS, action: 'Regenerate the town' }, apply);
        },
      },
    );
  }

  // ---------------------------------------------------------------------------------------------- selection
  function select(selection?: ShapeSelection): void {
    if (current?.kind === 'building' && waitingKey(current) !== waitingKey(selection)) dropWaiting(waitingKey(current));
    current = selection;
    hover(undefined);
    applySelection(selection);
    offer();
  }
  function applySelection(selection?: ShapeSelection): void {
    if (!selection || state.previewBase) return hide();
    if (selection.kind === 'building') showHouse(selection.hit);
    else if (selection.kind === 'wall') showWall(selection.town, selection.key);
    else showArea(selection);
  }
  function anchor(entity: Entity): Vec2 | undefined {
    if (!current || !state.world || current.kind === 'building' || current.kind === 'wall' || current.kind !== entity.kind || current.town !== entity.town) return undefined;
    const { id, kind, town } = current,
      layout = layoutOf(state.world, town),
      index =
        kind === 'parcel'
          ? (townUrban(state.world, town)?.parcels.findIndex(p => p.nativeId === id) ?? -1)
          : kind === 'quarter'
            ? (layout?.quarters.findIndex((_, i) => quarterEditKey(layout, i) === id) ?? -1)
            : (layout?.blocks.findIndex((_, i) => areaId(state, town, 'block', i) === id) ?? -1);
    if (index < 0 || !layout) return undefined;
    const rings = kind === 'parcel' ? [townUrban(state.world, town)!.parcels[index].poly] : areaRings(layout, kind, index);
    if (!rings.length || rings.some(ring => pointInRing(ring, entity.point))) return undefined;
    return inscribed(rings[0], []).c;
  }

  // ---------------------------------------------------------------------------------------------- unbuilt areas under the pointer
  /** Unbuilt blocks and emptied quarters of the world on screen, listed once per world. */
  let unbuilt: { world: World; blocks: { ring: Vec2[]; box: [number, number, number, number] }[] } | undefined,
    pointer: { x: number; y: number } | undefined,
    hoverFrame = 0,
    hovered: readonly Vec2[] | undefined;
  const mark = document.createElementNS('http://www.w3.org/2000/svg', 'svg'),
    markPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  mark.classList.add('v2-unbuilt-area');
  mark.toggleAttribute('hidden', true);
  mark.append(markPath);
  map.append(mark);
  function unbuiltBlocks(world: World) {
    if (unbuilt?.world === world) return unbuilt.blocks;
    const blocks = Object.values(nativeCityRecords(world) ?? {}).flatMap(record => {
      const layout = record.layouts[0];
      if (!layout) return [];
      const rings = [...layout.blocks.flatMap((block, i) => (unbuiltBlock(layout, i) ? [block.shape.outer] : [])), ...layout.quarters.flatMap((quarter, i) => (emptiedQuarter(layout, i) ? [quarter.shape.outer] : []))];
      return rings.flatMap(ring => {
        if (ring.length < 3) return [];
        const xs = ring.map(p => p.x),
          ys = ring.map(p => p.y);
        return [{ ring, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] as [number, number, number, number] }];
      });
    });
    unbuilt = { world, blocks };
    return blocks;
  }
  function hover(ring: readonly Vec2[] | undefined): void {
    if (ring === hovered) return;
    hovered = ring;
    mark.toggleAttribute('hidden', !ring);
    if (!ring) return;
    const projection = state.client.viewer.projection(),
      at: [number, number] = [0, 0];
    mark.setAttribute('viewBox', `0 0 ${map.clientWidth} ${map.clientHeight}`);
    let d = '';
    for (const p of ring) if (projection.project(p.x, p.y, at)) d += `${d ? 'L' : 'M'}${at[0].toFixed(1)},${at[1].toFixed(1)}`;
    markPath.setAttribute('d', d && d + 'Z');
  }
  function lookUnder(): void {
    hoverFrame = 0;
    const world = state.world;
    if (!pointer || !world || state.busy || handles.dragging()) return hover(undefined);
    const p = state.client.groundAt(pointer.x, pointer.y, map.clientWidth, map.clientHeight);
    hover(p && unbuiltBlocks(world).find(({ box, ring }) => p.x >= box[0] && p.x <= box[2] && p.y >= box[1] && p.y <= box[3] && pointInRing(ring, p))?.ring);
  }
  const inspecting = $<HTMLInputElement>('#inspect-mode');
  const pointed = (event: PointerEvent): void => {
    if (!inspecting.checked || event.buttons || event.pointerType === 'touch') {
      if (hovered) hover(undefined);
      return;
    }
    const r = map.getBoundingClientRect();
    pointer = { x: event.clientX - r.left, y: event.clientY - r.top };
    if (!hoverFrame) hoverFrame = requestAnimationFrame(lookUnder);
  };
  const left = (): void => {
    pointer = undefined;
    hover(undefined);
  };
  const mode = (event: Event): void => {
    if (!SELECTING.has((event as CustomEvent<string>).detail)) select(undefined);
  };
  const opened = (): void => select(undefined);
  map.addEventListener('pointermove', pointed);
  map.addEventListener('pointerleave', left);
  map.addEventListener('v2-map-view', left);
  window.addEventListener('v2-edit-mode', mode);
  window.addEventListener('v2-inspector-open', opened);

  // ---------------------------------------------------------------------------------------------- uses
  async function setUse(area: AreaRef, use: AreaUse | { role: string }): Promise<string | undefined> {
    const plan = layoutOf(state.world, area.town);
    if (plan && heldByProgramme(plan, area.kind, area.index)) return HELD;
    const again = area.kind === 'quarter' && needsBlocks(use) && emptiedQuarter(layoutOf(state.world, area.town), area.index),
      settings = settingsWithAreaUse(state.settings, state.world, area, again ? 'automatic' : use);
    if (!settings) return 'The edit could not be applied; the previous state is kept.';
    const built = !openUse(use),
      then = again ? (updated: World) => settingsWithAreaUse(settings, updated, area, use) : undefined;
    const check = (updated: World, before: World): string | undefined => {
      const was = layoutOf(before, area.town),
        now = layoutOf(updated, area.town),
        empty = (layout: typeof now) => (area.kind === 'quarter' ? unbuiltQuarter(layout, area.index) : unbuiltBlock(layout, area.index));
      if (!built || !empty(was)) return undefined;
      if (empty(now) && groundOf(now, area) >= LEAST_GROUND) return NO_STREET;
      // A market is open ground: no building shows that it stands.
      const open = use === 'market' || (typeof use === 'object' && use.role === 'commerce.market');
      return empty(now) || !(open || holdsBuilding(updated, area)) ? TOO_SMALL : undefined;
    };
    const refusal = await commitTown(area.kind, area.town, settings, area.kind === 'quarter' ? 'Change a quarter' : 'Change a block', check, then);
    // No outline was pulled: what is refused is the use itself.
    return refusal === LOT_GONE ? NOT_BUILT : refusal;
  }

  const api: ShapeTools = {
    handles,
    select,
    selection: () => current,
    anchor,
    drop: async drag => {
      if (!session) return 'Nothing is selected.';
      return (await session.drop(drag)) || undefined;
    },
    setUse,
    undoWaiting() {
      dropStale();
      const last = [...waiting.keys()].at(-1);
      if (last !== undefined) putBack(last);
      return last !== undefined;
    },
    destroy() {
      handles.destroy();
      mark.remove();
      panel.remove();
      cancelAnimationFrame(hoverFrame);
      map.removeEventListener('pointermove', pointed);
      map.removeEventListener('pointerleave', left);
      map.removeEventListener('v2-map-view', left);
      window.removeEventListener('v2-edit-mode', mode);
      window.removeEventListener('v2-inspector-open', opened);
      tools.delete(state);
      actions.updateWorld = updateWorld;
    },
  };
  tools.set(state, api);
  const { updateWorld } = actions;
  actions.updateWorld = keepInspector => {
    dropStale();
    updateWorld(keepInspector);
  };
  return api;
}
const gateMark = (p: Vec2): Vec2[] => [
  { x: p.x - 2, y: p.y },
  { x: p.x, y: p.y - 2 },
  { x: p.x + 2, y: p.y },
  { x: p.x, y: p.y + 2 },
];
/** Two outlines whose boxes meet, within the gap of a shared boundary. */
function touches(a: readonly Vec2[], b: readonly Vec2[]): boolean {
  const box = (ring: readonly Vec2[]) => ring.reduce((o, p) => [Math.min(o[0], p.x), Math.min(o[1], p.y), Math.max(o[2], p.x), Math.max(o[3], p.y)], [Infinity, Infinity, -Infinity, -Infinity]),
    [ax, ay, bx, by] = box(a),
    [cx, cy, dx, dy] = box(b);
  return ax <= dx + SHARED_GAP && cx <= bx + SHARED_GAP && ay <= dy + SHARED_GAP && cy <= by + SHARED_GAP;
}

// ------------------------------------------------------------------------------------------------ cards

/** What a quarter or a block becomes: one button per use, by picture and name, and every other kind in a list. One click
 * is the whole edit. Mount it again when the selection or the map changes; returns its removal. */
export function mountAreaUse(host: HTMLElement, state: PageState, area: AreaRef): () => void {
  const layout = layoutOf(state.world, area.town),
    root = document.createElement('section');
  root.className = 'area-use';
  root.dataset.areaUse = area.kind;
  const heading = document.createElement('h4');
  heading.textContent = translate('What it becomes');
  root.append(heading);
  const unbuilt = area.kind === 'quarter' ? unbuiltQuarter(layout, area.index) : unbuiltBlock(layout, area.index);
  if (unbuilt) {
    const hint = document.createElement('p');
    hint.className = 'hint';
    hint.textContent = translate('Not built: choose what stands here.');
    root.append(hint);
  }
  const chosen = areaUseOf(state.settings, state.world, area),
    status = document.createElement('p');
  status.className = 'area-use-status';
  status.setAttribute('role', 'status');
  status.hidden = true;
  const apply = async (use: AreaUse | { role: string }): Promise<void> => {
    root.classList.add('is-working');
    const refusal = await shapeToolsOf(state)?.setUse(area, use);
    root.classList.remove('is-working');
    status.hidden = !refusal;
    status.textContent = refusal ? translate(refusal) : '';
    if (refusal !== NO_STREET) return;
    const road = document.createElement('button');
    road.type = 'button';
    road.dataset.areaRoad = '';
    road.textContent = translate('Draw a road here');
    road.onclick = () => {
      const { x, y } = inscribed(areaRings(layoutOf(state.world, area.town)!, area.kind, area.index)[0], []).c;
      state.roadEditor.start('draw', { x, y });
    };
    status.append(' ', road);
  };
  const grid = document.createElement('div');
  grid.className = 'area-use-grid';
  const water = harbourAllowed(state.world, area);
  for (const use of AREA_USES) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.use = use.id;
    button.setAttribute('aria-pressed', String(chosen === use.id));
    button.title = translate(use.id === 'harbour' && !water ? 'No navigable water here.' : use.help);
    button.disabled = use.id === 'harbour' && !water;
    const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg'),
      path = document.createElementNS('http://www.w3.org/2000/svg', 'path'),
      label = document.createElement('span');
    icon.setAttribute('viewBox', '0 0 24 24');
    icon.setAttribute('aria-hidden', 'true');
    path.setAttribute('d', use.icon);
    icon.append(path);
    label.textContent = translate(use.label);
    button.append(icon, label);
    button.onclick = () => void apply(use.id);
    grid.append(button);
  }
  const every = document.createElement('label'),
    select = document.createElement('select');
  every.className = 'area-use-every';
  every.append(translate('Every kind'), select);
  const own = overrideEntries(state.settings, area.town, area.kind)?.[area.id]?.role as string | undefined;
  const choices: { value: string; label: string; group?: string }[] =
    area.kind === 'quarter' ? urbanRoleChoices(true) : compatibleBuildingTypes({ culture: layout?.culture ?? state.settings.options.culture, area: layout ? polygonArea(layout.blocks[area.index].shape) : undefined, navigableAccess: water, current: own });
  select.append(new Option(translate('Another kind…'), ''));
  for (const choice of choices) if (choice.value && choice.value !== 'auto') select.append(new Option(translate(choice.label), choice.value, false, chosen === undefined && choice.value === own));
  select.onchange = () => select.value && void apply({ role: select.value });
  // Above the choices: an answer under them is out of sight on a small panel.
  root.append(status, grid, every);
  host.append(root);
  return () => root.remove();
}
