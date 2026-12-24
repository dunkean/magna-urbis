/** The frame laid on the map for an export: its formats, how it is pulled, and what its scale says. */
import type { ExportRect } from '../../../ui/exportCropGeometry';

export interface Sheet {
  id: string;
  label: string;
  /** Width over height, lying down. */
  ratio?: number;
  /** Longest edge in pixels at 300 dots per inch. */
  pixels?: number;
  /** Size in squares of the table. */
  squares?: readonly [number, number];
  /** The whole map. */
  whole?: true;
}
const WHOLE: Sheet = { id: 'whole', label: 'Whole map', whole: true },
  FREE: Sheet = { id: 'free', label: 'Free' };
export const DPI = 300;
export const PICTURE_SHEETS: readonly Sheet[] = [WHOLE, FREE, { id: 'a4', label: 'A4', ratio: 297 / 210, pixels: 3508 }, { id: 'a3', label: 'A3', ratio: 420 / 297, pixels: 4961 }, { id: 'square', label: 'Square', ratio: 1 }, { id: 'wide', label: '16:9', ratio: 16 / 9 }];
export const TABLE_SHEETS: readonly Sheet[] = [{ id: '20x15', label: '20 × 15', squares: [20, 15] }, { id: '30x20', label: '30 × 20', squares: [30, 20] }, { id: '40x30', label: '40 × 30', squares: [40, 30] }, FREE, WHOLE];
export const SCENE_SHEETS: readonly Sheet[] = [WHOLE, FREE, { id: 'square', label: 'Square', ratio: 1 }];

export type Handle = readonly [-1 | 0 | 1, -1 | 0 | 1];
export interface Hold {
  bounds: ExportRect;
  /** Width over height kept. */
  ratio?: number;
  /** Metres of a square: the sides are whole numbers of them. */
  cell?: number;
}
const clamp = (value: number, low: number, high: number): number => Math.max(low, Math.min(high, value));

/** `rect` moved, inside the map. */
export function moveRect(rect: ExportRect, dx: number, dy: number, { bounds }: Hold): ExportRect {
  return { ...rect, x: clamp(rect.x + dx, bounds.x, bounds.x + bounds.width - rect.width), y: clamp(rect.y + dy, bounds.y, bounds.y + bounds.height - rect.height) };
}

/** `rect` pulled by a corner or a side to the point `at`; the opposite one stays. */
export function pullRect(rect: ExportRect, [hx, hy]: Handle, at: { x: number; y: number }, { bounds, ratio, cell }: Hold): ExportRect {
  const right = rect.x + rect.width,
    bottom = rect.y + rect.height,
    least = cell ? cell * 2 : Math.min(bounds.width, bounds.height) / 1000,
    roomX = hx < 0 ? right - bounds.x : bounds.x + bounds.width - rect.x,
    roomY = hy < 0 ? bottom - bounds.y : bounds.y + bounds.height - rect.y;
  let width = hx ? clamp(hx < 0 ? right - at.x : at.x - rect.x, least, roomX) : rect.width,
    height = hy ? clamp(hy < 0 ? bottom - at.y : at.y - rect.y, least, roomY) : rect.height;
  if (ratio && hx && hy) {
    width = Math.min(Math.max(width, height * ratio), roomX, roomY * ratio);
    height = width / ratio;
  } else if (cell) {
    if (hx) width = clamp(Math.round(width / cell), 2, Math.max(2, Math.floor(roomX / cell))) * cell;
    if (hy) height = clamp(Math.round(height / cell), 2, Math.max(2, Math.floor(roomY / cell))) * cell;
  }
  return { x: hx < 0 ? right - width : rect.x, y: hy < 0 ? bottom - height : rect.y, width, height };
}

/** A rectangle of the sheet's shape around `centre`, covering about the area of `around`. */
export function rectOf(sheet: Sheet, upright: boolean, around: ExportRect, { bounds, cell = 0 }: Hold): ExportRect {
  if (sheet.whole) return { ...bounds };
  let { width, height } = around;
  if (sheet.squares) {
    const [across, down] = upright ? [sheet.squares[1], sheet.squares[0]] : sheet.squares;
    width = across * cell;
    height = down * cell;
  } else if (sheet.ratio) {
    const ratio = upright ? 1 / sheet.ratio : sheet.ratio,
      side = Math.sqrt(width * height);
    width = side * Math.sqrt(ratio);
    height = side / Math.sqrt(ratio);
  } else if (cell) {
    width = Math.max(2, Math.round(width / cell)) * cell;
    height = Math.max(2, Math.round(height / cell)) * cell;
  }
  const fit = Math.min(1, bounds.width / width, bounds.height / height);
  width *= fit;
  height *= fit;
  return moveRect({ x: around.x + (around.width - width) / 2, y: around.y + (around.height - height) / 2, width, height }, 0, 0, { bounds });
}

export type Measure = 'metric' | 'miles' | 'both';
export interface ScaleBar {
  /** Metres of one of its parts, their number, and the value each adds. */
  step: number;
  parts: number;
  value: number;
  unit: 'm' | 'km' | 'ft' | 'mi';
}
/** A bar of round numbers at most `room` metres long. */
export function scaleBar(room: number, measure: 'metric' | 'miles'): ScaleBar {
  const [unit, metres] = measure === 'metric' ? (room >= 2000 ? (['km', 1000] as const) : (['m', 1] as const)) : room >= 1609.344 ? (['mi', 1609.344] as const) : (['ft', 0.3048] as const),
    most = room / metres / 2,
    power = 10 ** Math.floor(Math.log10(most)),
    value = [5, 2, 1].map(digit => digit * power).find(step => step <= most) ?? power,
    parts = Math.min(5, Math.floor(room / metres / value + 1e-9));
  return { step: value * metres, parts, value, unit };
}

const CRC = /* @__PURE__ */ Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
/** The PNG with its print density, so that it comes out of a printer at its size. */
export function withDensity(png: Uint8Array, dpi: number): Uint8Array<ArrayBuffer> {
  // Right after the signature and the header, whose sizes are fixed.
  const at = 33,
    chunk = new Uint8Array(21),
    view = new DataView(chunk.buffer),
    perMetre = Math.round(dpi / 0.0254);
  view.setUint32(0, 9);
  chunk.set([0x70, 0x48, 0x59, 0x73], 4);
  view.setUint32(8, perMetre);
  view.setUint32(12, perMetre);
  chunk[16] = 1;
  let crc = 0xffffffff;
  for (const byte of chunk.subarray(4, 17)) crc = CRC[(crc ^ byte) & 255] ^ (crc >>> 8);
  view.setUint32(17, (crc ^ 0xffffffff) >>> 0);
  const out = new Uint8Array(png.length + chunk.length);
  out.set(png.subarray(0, at));
  out.set(chunk, at);
  out.set(png.subarray(at), at + chunk.length);
  return out;
}
