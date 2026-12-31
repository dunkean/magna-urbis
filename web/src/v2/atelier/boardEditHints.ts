import { distToSeg } from '../../gen/geo/poly';
import { PARTITION, type PlanFitting } from '../interiors/contract';
import { alongWall, insideRing, wallsOf, type Wall } from '../interiors/walls';
import { editPlan, pickPlanItem, WALL_PICK, type Picked } from './edit';
import { manualThreshold } from './pilotThreshold';
import { delta, dot, isDoor, nearestWall, roomAt, roomSides, shapeOf, step, withoutOpenings, type Opening } from './editGeometry';
import type { EditOptions, EditTool } from './tools';
import type { InteriorPlan, PlanStorey, Point, Shape } from './types';

type Line = [Point, Point];
export type BoardMark = { shape: Shape } | { line: Line; threshold?: boolean };
type MoveTool = 'move' | 'wall';
type Target = Picked | { kind: 'partition'; wall: Wall; along: number };
type Indicator = { mark: BoardMark; anchor: Point };

// Moves use the language option. The other edit options only apply to new elements.
const MOVE_OPTIONS: EditOptions = { room: 'hall', furniture: 'table', width: 1, angle: 0, french: false };

const openingMark = (item: Opening): BoardMark => ({ line: [step(item.at, item.along, -item.width / 2), step(item.at, item.along, item.width / 2)] });
const itemMark = (target: Picked): BoardMark => (target.kind === 'opening' ? openingMark(target.item) : { shape: shapeOf(target.item.outline) });

export function boardEditHints(plan: InteriorPlan, level: number) {
  const storey = plan.storeys[level];
  // Building the wall graph is independent of the pointer.
  let geometry: Wall[] | undefined;
  let thresholds: Wall[] | undefined;
  const walls = () => (geometry ??= withoutOpenings(storey));

  function targetAt(tool: MoveTool, at: Point): Target | undefined {
    if (tool === 'move') return pickPlanItem(storey, at);
    const hit = nearestWall(walls(), at, wall => !wall.outer, WALL_PICK);
    if (hit) return { kind: 'partition', ...hit };
  }

  function indicator(target: Target, cursor: Point): Indicator {
    if (target.kind === 'partition') return { mark: { line: [target.wall.a, target.wall.b] }, anchor: alongWall(target.wall, target.along) };
    return { mark: itemMark(target), anchor: target.kind === 'opening' ? target.item.at : cursor };
  }

  function hover(tool: EditTool, at: Point, width = 1): BoardMark | undefined {
    if (tool === 'move' || tool === 'wall') {
      const target = targetAt(tool, at);
      return target && indicator(target, at).mark;
    }
    if (tool === 'erase') {
      const loose = storey.looseWalls?.find(({ a, b }) => distToSeg(at, a, b) <= Math.max(0.13, (storey.partition ?? PARTITION) / 2));
      if (loose) return { line: [loose.a, loose.b] };
      const target = pickPlanItem(storey, at);
      return target && itemMark(target);
    }
    if (tool === 'pickRoom' || tool === 'room' || tool === 'split' || tool === 'merge') {
      if (tool === 'pickRoom') {
        const item = storey.furniture?.reduce<PlanFitting | undefined>((hit, item) => (insideRing(item.outline, at) ? item : hit), undefined);
        if (item) return { shape: shapeOf(item.outline) };
      }
      const room = storey.rooms[roomAt(storey.rooms, at)];
      if (room) return { shape: shapeOf(room.outline) };
    }
    if (tool === 'door' || tool === 'window') {
      const cellar = level < (plan.ground ?? 0);
      if (tool === 'window' && cellar) return;
      if (import.meta.env.VITE_ATELIER_PILOT === '1' && storey.pilotAccess && tool === 'door') {
        const hint = manualThreshold(storey, (thresholds ??= wallsOf(storey)), at, width, WALL_PICK, cellar);
        if (!hint) return;
        const { at: p, along } = hint.candidate ?? hint.anchor;
        return { line: [step(p, along, -width / 2), step(p, along, width / 2)], threshold: !!hint.candidate };
      }
      const hit = nearestWall(walls(), at, wall => (cellar ? !wall.outer : tool !== 'window' || wall.outer), WALL_PICK);
      if (hit) return { line: [hit.wall.a, hit.wall.b] };
    }
  }

  function startMove(tool: MoveTool, from: Point) {
    const target = targetAt(tool, from);
    if (!target) return;
    const origin = indicator(target, from);
    return (to: Point) => {
      const offset = delta(to, from);
      const by = target.kind === 'partition' ? step({ x: 0, y: 0 }, target.wall.inward, dot(offset, target.wall.inward)) : offset;
      const anchor = step(origin.anchor, by);
      const mark: BoardMark = 'line' in origin.mark ? { line: [step(origin.mark.line[0], by), step(origin.mark.line[1], by)] } : { shape: shapeOf(origin.mark.shape.outer.map(point => step(point, by))) };
      const projected = { mark, anchor };
      try {
        const revised = editPlan(plan, level, tool, from, to, MOVE_OPTIONS).storeys[level];
        return { origin, destination: movedIndicator(revised, target, anchor) ?? projected, valid: true };
      } catch {
        return { origin, destination: projected, valid: false };
      }
    };
  }

  function movedIndicator(revised: PlanStorey, target: Target, anchor: Point): Indicator | undefined {
    if (target.kind === 'partition') {
      const original = target.wall;
      const rooms = roomSides(storey.rooms, original)
        .map(index => revised.rooms[index])
        .filter(Boolean);
      const hit = nearestWall(withoutOpenings({ ...revised, rooms }), anchor, wall => !wall.outer && Math.abs(dot(wall.along, original.along)) > 0.999 && Math.abs(dot(delta(wall.a, anchor), original.inward)) < 0.01, Infinity);
      if (hit) return { mark: { line: [hit.wall.a, hit.wall.b] }, anchor };
    } else if (target.kind === 'opening') {
      const opening = (isDoor(target.item) ? revised.doors : revised.windows).at(-1);
      if (opening) return { mark: openingMark(opening), anchor: opening.at };
    } else {
      const item = target.kind === 'stairs' ? revised.stairs.at(-1) : revised.furniture?.[storey.furniture?.indexOf(target.item) ?? -1];
      if (item) return { mark: { shape: shapeOf(item.outline) }, anchor };
    }
  }

  return { hover, startMove };
}
