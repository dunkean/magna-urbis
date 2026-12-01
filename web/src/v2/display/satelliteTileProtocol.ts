export interface SatelliteRaster<T extends Float32Array | Uint8Array> {
  x: number;
  y: number;
  width: number;
  n: number;
  data: T;
}

export interface SatelliteSource {
  height: SatelliteRaster<Float32Array>;
  shore?: SatelliteRaster<Float32Array>;
  coast?: SatelliteRaster<Float32Array>;
  lake?: SatelliteRaster<Float32Array>;
  lakeCoverage?: SatelliteRaster<Uint8Array>;
  forest?: SatelliteRaster<Uint8Array>;
  bank?: SatelliteRaster<Uint8Array>;
  occupation?: SatelliteRaster<Uint8Array>;
  landDetail?: SatelliteRaster<Uint8Array>;
  beach?: SatelliteRaster<Uint8Array>;
}

export interface SatelliteMaterial {
  seed: number;
  temperature: number;
  rainfall: number;
  date: number;
  heightMin: number;
  heightSpan: number;
  water: boolean;
  lakes: boolean;
  waves: number;
  coldOffset: number;
  thaw: number;
  seaIce?: number;
  lakeDrawdown: number;
  waterGeometryKey: string;
  riverRegime: boolean;
  fresh: readonly [number, number, number, number];
  reach: readonly [number, number, number];
  bed: readonly [number, number, number];
  rivers?: Float32Array;
  estuaries?: Float32Array;
}

export interface SatelliteTileAddress {
  x: number;
  y: number;
  pixels: number;
  gutter: number;
  metresPerPixel: number;
}

export interface MaterialTileRequest {
  sourceHandle: number;
  materialIdentity: string;
  requestId: number;
  level: number;
  signedPixelOrigin: readonly [number, number];
  interiorSize: number;
  gutter: number;
  metresPerTexel: number;
}

export interface MaterialHeightEncoding {
  min: number;
  span: number;
}

export const MATERIAL_GRID_ORDER = ['height', 'shore', 'coast', 'lake', 'lakeCoverage', 'forest', 'bank', 'occupation', 'landDetail', 'beach'] as const;

export function satelliteRecipe(material: SatelliteMaterial): MaterialRecipe {
  const { seed, temperature, rainfall, date, waves, coldOffset, thaw, seaIce, lakeDrawdown, fresh, reach, bed, estuaries, riverRegime } = material;
  return {
    schemaVersion: MATERIAL_RECIPE_VERSION,
    kind: 'physical',
    seed,
    climate: { temperature, rainfall, date },
    water: { visible: material.water, lakes: material.lakes, waves, coldOffset, thaw, seaIce, lakeDrawdown, fresh, reach, bed, riverMouths: !!estuaries?.length, proceduralLakeShore: riverRegime },
  };
}

export function satelliteEncoding({ heightMin, heightSpan }: SatelliteMaterial): MaterialHeightEncoding {
  return { min: Math.fround(heightMin), span: Math.fround(heightSpan) };
}

export function materialTileRequest(handle: number, identity: string, id: number, level: number, tile: SatelliteTileAddress): MaterialTileRequest {
  const { x, y, pixels, gutter, metresPerPixel } = tile;
  return { sourceHandle: handle, materialIdentity: identity, requestId: id, level, signedPixelOrigin: [x + gutter, y + gutter], interiorSize: pixels, gutter, metresPerTexel: Math.fround(metresPerPixel) };
}

export function matchesMaterialEncoding(value: unknown, encoding: MaterialHeightEncoding): boolean {
  if (!value || typeof value !== 'object') return false;
  const { min, span } = value as Partial<MaterialHeightEncoding>;
  return typeof min === 'number' && typeof span === 'number' && Math.fround(min) === encoding.min && Math.fround(span) === encoding.span;
}

export function validateSatellitePlanes(header: Record<string, unknown>, bytes: Uint8Array, request: MaterialTileRequest, encoding: MaterialHeightEncoding): void {
  const { metresPerTexel, signedPixelOrigin, ...exact } = request;
  const origin = header.signedPixelOrigin;
  const constant = header.constantPlanes;
  const side = request.interiorSize + 2 * request.gutter;
  if (
    Object.entries(exact).some(([field, value]) => header[field] !== value) ||
    !Array.isArray(origin) ||
    origin.length !== 2 ||
    origin[0] !== signedPixelOrigin[0] ||
    origin[1] !== signedPixelOrigin[1] ||
    typeof header.metresPerTexel !== 'number' ||
    Math.fround(header.metresPerTexel) !== metresPerTexel ||
    header.layoutVersion !== 1 ||
    !matchesMaterialEncoding(header.heightEncoding, encoding) ||
    !Array.isArray(constant) ||
    constant.length !== 3 ||
    constant.some(plane => plane !== null) ||
    bytes.byteLength !== side * side * 12
  ) {
    throw new Error('Material producer returned mismatched Satellite tile metadata or planes');
  }
}

export type SatelliteRasters = Omit<SatelliteSource, 'height'>;
export type SatelliteJob = { kind: 'start' } | { kind: 'source'; source: SatelliteSource } | { kind: 'rasters'; rasters: SatelliteRasters } | { kind: 'material'; material: SatelliteMaterial } | { kind: 'tile'; tile: SatelliteTileAddress & { level: number }; stop?: Int32Array };
export type SatelliteRequest = { id: number } & (SatelliteJob | { kind: 'cancel' });

export type SatelliteReply = { id: number } & ({ kind: 'configured'; mode?: string; threads?: number } | { kind: 'tile'; bytes: Uint8Array; ms: number } | { kind: 'cancelled' } | { kind: 'error'; error: string });
import { MATERIAL_RECIPE_VERSION, type MaterialRecipe } from '../../render/style/spec';
