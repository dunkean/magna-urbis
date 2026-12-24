import type { Vec2 } from '../gen/types';
import type { UrbanEdits } from '../../../rust/bridge/urbanConfig';
import { translateLand } from '../render/translateTown';

type Pair = [number, number];
const isPair = (value: unknown): value is Pair => Array.isArray(value) && value.length === 2 && value.every(v => typeof v === 'number');
const pair = ([x, y]: Pair, dx: number, dy: number): Pair => [x + dx, y + dy];

/** The outlines drawn by hand on a town, carried with it. */
export function translateTownEdits(edits: UrbanEdits | undefined, dx: number, dy: number): void {
  for (const group of [edits?.quarters, edits?.blocks, edits?.parcels])
    for (const edit of Object.values(group ?? {})) {
      if (edit.shape) edit.shape = translateLand(edit.shape, dx, dy);
      if (edit.parts) edit.parts = translateLand(edit.parts, dx, dy);
    }
  for (const wall of Object.values(edits?.walls ?? {})) {
    if (wall.path) wall.path = wall.path.map(p => pair(p, dx, dy));
    if (wall.gates) wall.gates = wall.gates.map(gate => ({ ...gate, at: pair(gate.at, dx, dy) }));
  }
}

/** The keys of a town's stages are its inputs written in JSON, one nested in the other. The outlines they contain move
 * with the town, so that the next local edit finds the plan it knows. The centre stays the one the plan was drawn for:
 * a full generation still sees a town on new ground. */
export function translateTownKey(key: string, dx: number, dy: number, center: Vec2, ids: ReadonlyMap<string, string>): string {
  const walk = (value: unknown): unknown => {
    if (typeof value === 'string') {
      if (!/^[[{]/.test(value)) return ids.get(value) ?? value;
      try {
        return JSON.stringify(walk(JSON.parse(value)));
      } catch {
        return value;
      }
    }
    if (Array.isArray(value)) return value.map(walk);
    if (!value || typeof value !== 'object') return value;
    const { x, y, path, at } = value as Record<string, unknown>;
    if (typeof x === 'number' && typeof y === 'number') return x === center.x && y === center.y ? value : { ...value, x: x + dx, y: y + dy };
    const moved = Object.fromEntries(Object.entries(value).map(([name, child]) => [name, walk(child)]));
    if (Array.isArray(path) && path.length && path.every(isPair)) moved.path = path.map(p => pair(p, dx, dy));
    if (isPair(at)) moved.at = pair(at, dx, dy);
    return moved;
  };
  return walk(key) as string;
}
