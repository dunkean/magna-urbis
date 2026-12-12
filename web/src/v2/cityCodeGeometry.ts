import type { EditShape, WallGateOverride } from '../../../rust/bridge/urbanConfig';
import { digit, digitValue } from './cityCodeFormat';

/** Each digit carries four bits and a continuation bit. Small counts and deltas take one digit. */
function writeVar(value: number): string {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error('Invalid geometry integer');
  let code = '';
  while (value >= 16) {
    code += digit(16 + (value % 16));
    value = Math.floor(value / 16);
  }
  return code + digit(value);
}

const halfMetres = (metres: number) => Math.round(metres * 2) + 0;
const zigzag = (delta: number) => (delta < 0 ? -2 * delta - 1 : 2 * delta);
const unzigzag = (value: number) => (value % 2 ? -(value + 1) / 2 : value / 2);

interface Geometry {
  shape: EditShape;
  parts: EditShape[];
  deletedParts: number[];
  path: [number, number][];
  gates: WallGateOverride[];
}
/** Outlines of quarters, blocks and lots. */
export const GEOMETRY_KEYS = ['shape', 'parts', 'deletedParts'] as const;
/** The curtain ring and the land gates of a wall override (`WallOverride.path`, `.gates`). */
export const WALL_GEOMETRY_KEYS = ['path', 'gates'] as const;
type GeometryKey = keyof Geometry;
/** Gate kind digit: 0 absent, 1 `gate`, 2 `postern`. */
const GATE_KINDS = [undefined, 'gate', 'postern'] as const;

/** Paths share a cursor from the first ring of a record. Zero encodes absent holes, one an empty holes array. A wall
 * path is a ring of pairs; a gate is a point of the same cursor followed by its kind digit. */
export function writeGeometry(key: GeometryKey, value: Geometry[GeometryKey], exact = false): string {
  let x = 0,
    y = 0;
  // A regenerated block seeds its lot cuts from the exact outline. For edits addressed inside it,
  // keep the differing IEEE-754 bits next to the ordinary half-metre delta.
  const bits = exact ? new DataView(new ArrayBuffer(16)) : undefined;
  const correction = (coordinate: number, grid: number) => {
    if (!bits || coordinate === grid / 2) return '';
    if (!Number.isFinite(coordinate)) throw new Error('Invalid geometry point');
    bits.setFloat64(0, grid / 2);
    bits.setFloat64(8, coordinate);
    return 'X' + writeVar((bits.getUint32(0) ^ bits.getUint32(8)) >>> 0) + writeVar((bits.getUint32(4) ^ bits.getUint32(12)) >>> 0);
  };
  const point = ([px, py]: readonly [number, number]) => {
    const nextX = halfMetres(px),
      nextY = halfMetres(py),
      code = writeVar(zigzag(nextX - x)) + correction(px, nextX) + writeVar(zigzag(nextY - y)) + correction(py, nextY);
    x = nextX;
    y = nextY;
    return code;
  };
  const ring = (points: readonly (readonly [number, number])[]) => writeVar(points.length) + points.map(point).join('');
  const xy = (points: EditShape['outer']) => points.map(p => [p.x, p.y] as const);
  const shape = ({ outer, holes }: EditShape) => ring(xy(outer)) + (holes ? writeVar(holes.length + 1) + holes.map(hole => ring(xy(hole))).join('') : '0');
  const gate = (gate: WallGateOverride) => {
    const kind = GATE_KINDS.indexOf(gate.kind);
    if (kind < 0) throw new Error('Invalid gate kind');
    return point(gate.at) + digit(kind);
  };
  if (key === 'shape') return shape(value as EditShape);
  if (key === 'parts') return writeVar((value as EditShape[]).length) + (value as EditShape[]).map(shape).join('');
  if (key === 'path') return ring(value as [number, number][]);
  if (key === 'gates') return writeVar((value as WallGateOverride[]).length) + (value as WallGateOverride[]).map(gate).join('');
  return writeVar((value as number[]).length) + (value as number[]).map(writeVar).join('');
}

export function readGeometry(key: GeometryKey, code: string, at: number): [Geometry[GeometryKey], number] {
  let x = 0,
    y = 0;
  const integer = (): number => {
    let value = 0;
    for (let place = 1; Number.isSafeInteger(place); place *= 16) {
      const n = digitValue(code.charAt(at++));
      value += (n % 16) * place;
      if (n < 16 && Number.isSafeInteger(value)) return value;
    }
    throw new Error('Invalid geometry integer');
  };
  const list = <T>(count: number, minDigits: number, read: () => T): T[] => {
    if (count > (code.length - at) / minDigits) throw new Error('Truncated geometry');
    return Array.from({ length: count }, read);
  };
  let bits: DataView | undefined;
  const coordinate = (grid: number): number => {
    if (!Number.isSafeInteger(grid)) throw new Error('Invalid geometry point');
    if (code[at] !== 'X') return grid / 2;
    at++;
    const hi = integer(),
      lo = integer();
    if (hi > 0xffffffff || lo > 0xffffffff) throw new Error('Invalid geometry correction');
    bits ??= new DataView(new ArrayBuffer(8));
    bits.setFloat64(0, grid / 2);
    bits.setUint32(0, bits.getUint32(0) ^ hi);
    bits.setUint32(4, bits.getUint32(4) ^ lo);
    const result = bits.getFloat64(0);
    if (!Number.isFinite(result) || halfMetres(result) !== grid) throw new Error('Invalid geometry correction');
    return result;
  };
  const point = (): [number, number] => {
    x += unzigzag(integer());
    const pointX = coordinate(x);
    y += unzigzag(integer());
    return [pointX, coordinate(y)];
  };
  const ring = () => list(integer(), 2, point);
  const outline = () => ring().map(([px, py]) => ({ x: px, y: py }));
  const shape = (): EditShape => {
    const outer = outline(),
      holes = integer();
    return holes ? { outer, holes: list(holes - 1, 1, outline) } : { outer };
  };
  const gate = (): WallGateOverride => {
    const position = point(),
      n = digitValue(code.charAt(at++));
    if (!(n >= 0 && n < GATE_KINDS.length)) throw new Error('Invalid gate kind');
    const kind = GATE_KINDS[n];
    return kind ? { at: position, kind } : { at: position };
  };
  const value = key === 'shape' ? shape() : key === 'parts' ? list(integer(), 2, shape) : key === 'path' ? ring() : key === 'gates' ? list(integer(), 3, gate) : list(integer(), 1, integer);
  return [value, at];
}
