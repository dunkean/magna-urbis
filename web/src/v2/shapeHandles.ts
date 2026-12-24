import type { Vec2 } from '../gen/core/geom';

/** A shape on the map that can be pulled: a ring (field, lot, block, quarter, house) or an open line (wall, bank). */
export interface HandleShape {
  id: string;
  points: readonly Vec2[];
  closed: boolean;
  /** `points`: one handle per point and one per middle of edge, which adds a point. `box`: move, turn and corner resize. */
  mode: 'points' | 'box';
  /** Points that must not move (a gate, a map corner). */
  locked?: ReadonlySet<number>;
}

export interface HandleDrag {
  id: string;
  points: Vec2[];
  /** What the pointer holds. */
  part: 'point' | 'edge' | 'whole' | 'turn' | 'corner';
}

export interface HandleActions {
  /** Every pointer move. Returns the points to show (snapped, or moved with a neighbour); nothing keeps the drag as is. */
  move(drag: HandleDrag): readonly Vec2[] | void;
  /** Pointer released: apply and return a refusal to show, or nothing. A refusal puts the shape back. */
  drop(drag: HandleDrag): Promise<string | void> | string | void;
  /** Escape or a second finger: back to the shape before the drag. */
  cancel?(id: string): void;
}

export interface ShapeHandles {
  show(shapes: readonly HandleShape[], actions: HandleActions): void;
  hide(): void;
  dragging(): boolean;
}
