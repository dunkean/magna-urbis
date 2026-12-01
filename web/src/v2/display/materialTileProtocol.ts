import { MATERIAL_LAYOUT_VERSION, type ConstantMaterialPlane, type MaterialTilePlanes } from '../../render/live/contract';
import type { MaterialRecipe } from '../../render/style/spec';
import type { BrushClearance, BrushOptions } from '../../render/live/stampProducts';

export interface MaterialRaster<T extends Float32Array | Uint8Array> {
  x: number;
  y: number;
  width: number;
  n: number;
  data: T;
}

export interface MaterialSource {
  height: MaterialRaster<Float32Array>;
  cave?: MaterialRaster<Uint8Array>;
  shore?: MaterialRaster<Float32Array>;
  coast?: MaterialRaster<Float32Array>;
  lake?: MaterialRaster<Float32Array>;
  lakeCoverage?: MaterialRaster<Uint8Array>;
  forest?: MaterialRaster<Uint8Array>;
  bank?: MaterialRaster<Uint8Array>;
  occupation?: MaterialRaster<Uint8Array>;
  landDetail?: MaterialRaster<Uint8Array>;
  beach?: MaterialRaster<Uint8Array>;
}

export interface MaterialSourceIdentity {
  world: string;
  products: string;
}

export interface MaterialConfiguration {
  recipe: MaterialRecipe;
  heightEncoding: MaterialHeightEncoding;
  waterGeometryKey: string;
  riverRegime: boolean;
  cartographicRivers?: boolean;
  rivers?: Float32Array;
  estuaries?: Float32Array;
}

export interface MaterialTileAddress {
  x: number;
  y: number;
  pixels: number;
  gutter: number;
  metresPerPixel: number;
}

export interface MaterialTileRequest extends ReturnType<typeof materialTileCoordinates> {
  sourceHandle: number;
  materialIdentity: string;
  requestId: number;
}

export interface MaterialHeightEncoding {
  min: number;
  span: number;
}

export const MATERIAL_GRID_ORDER = ['height', 'cave', 'shore', 'coast', 'lake', 'lakeCoverage', 'forest', 'bank', 'occupation', 'landDetail', 'beach'] as const;
export const STORED_MATERIAL_PLANES = [null, null, null] as const;

export function materialTileCoordinates(level: number, { x, y, pixels, gutter, metresPerPixel }: MaterialTileAddress) {
  return { level, signedPixelOrigin: [x + gutter, y + gutter] as const, interiorSize: pixels, gutter, metresPerTexel: Math.fround(metresPerPixel) };
}

export function materialTileRequest(handle: number, identity: string, id: number, level: number, tile: MaterialTileAddress): MaterialTileRequest {
  return { sourceHandle: handle, materialIdentity: identity, requestId: id, ...materialTileCoordinates(level, tile) };
}

export function matchesMaterialEncoding(value: unknown, encoding: MaterialHeightEncoding): boolean {
  if (!value || typeof value !== 'object') return false;
  const { min, span } = value as Partial<MaterialHeightEncoding>;
  return typeof min === 'number' && typeof span === 'number' && Math.fround(min) === encoding.min && Math.fround(span) === encoding.span;
}

export function matchesMaterialRequest(header: Record<string, unknown>, request: MaterialTileRequest): boolean {
  const { metresPerTexel, signedPixelOrigin, ...exact } = request;
  const origin = header.signedPixelOrigin;
  return (
    Object.entries(exact).every(([field, value]) => header[field] === value) &&
    Array.isArray(origin) &&
    origin.length === 2 &&
    origin[0] === signedPixelOrigin[0] &&
    origin[1] === signedPixelOrigin[1] &&
    typeof header.metresPerTexel === 'number' &&
    Math.fround(header.metresPerTexel) === metresPerTexel
  );
}

function isConstantPlane(plane: unknown): plane is ConstantMaterialPlane {
  return Array.isArray(plane) && plane.length === 4 && plane.every(channel => Number.isInteger(channel) && channel >= 0 && channel <= 255);
}

export type MaterialTilePayload = MaterialTilePlanes & { bytes: Uint8Array<ArrayBuffer> };

export function validateMaterialPlanes(header: Record<string, unknown>, bytes: Uint8Array<ArrayBuffer>, request: MaterialTileRequest, heightEncoding: MaterialHeightEncoding): MaterialTilePayload {
  const planes = header.constantPlanes;
  const side = request.interiorSize + 2 * request.gutter;
  if (
    !matchesMaterialRequest(header, request) ||
    header.layoutVersion !== MATERIAL_LAYOUT_VERSION ||
    !matchesMaterialEncoding(header.heightEncoding, heightEncoding) ||
    !Array.isArray(planes) ||
    planes.length !== 3 ||
    !planes.every(plane => plane === null || isConstantPlane(plane)) ||
    bytes.byteLength !== side * side * 4 * planes.filter(plane => plane === null).length
  ) {
    throw new Error('Material producer returned mismatched tile metadata or planes');
  }
  return { header: { layoutVersion: MATERIAL_LAYOUT_VERSION, heightEncoding, constantPlanes: [planes[0], planes[1], planes[2]] }, bytes };
}

export type MaterialRasters = Omit<MaterialSource, 'height'>;
export type MaterialJob =
  | { kind: 'start' }
  | { kind: 'source'; source: MaterialSource; sourceIdentity: MaterialSourceIdentity | null }
  | { kind: 'rasters'; rasters: MaterialRasters; sourceIdentity: MaterialSourceIdentity | null }
  | { kind: 'material'; material: MaterialConfiguration }
  | { kind: 'stamps'; options: BrushOptions; geometry: BrushClearance }
  | { kind: 'key' | 'tile'; tile: MaterialTileAddress & { level: number }; stop?: Int32Array };
export type MaterialRequest = { id: number } & (MaterialJob | { kind: 'cancel' });

export type MaterialReply = { id: number } & (
  { kind: 'configured'; mode?: string; threads?: number } | { kind: 'key'; key?: string } | { kind: 'stamps'; plan: Float32Array } | { kind: 'tile'; tile: MaterialTilePayload; ms: number } | { kind: 'cancelled' } | { kind: 'error'; error: string }
);
