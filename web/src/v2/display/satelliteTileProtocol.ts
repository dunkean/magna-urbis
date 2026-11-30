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

export type SatelliteRasters = Omit<SatelliteSource, 'height'>;
export type SatelliteJob = { kind: 'start' } | { kind: 'source'; source: SatelliteSource } | { kind: 'rasters'; rasters: SatelliteRasters } | { kind: 'material'; material: SatelliteMaterial } | { kind: 'tile'; tile: SatelliteTileAddress; stop?: Int32Array };
export type SatelliteRequest = { id: number } & (SatelliteJob | { kind: 'cancel' });

export type SatelliteReply = { id: number } & ({ kind: 'configured'; mode?: string; threads?: number } | { kind: 'tile'; bytes: Uint8Array; ms: number } | { kind: 'cancelled' } | { kind: 'error'; error: string });
