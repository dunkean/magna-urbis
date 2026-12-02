import type { MaterialRecipe } from '../../render/style/spec';
import type { BrushClearance, BrushOptions } from '../../render/live/stampProducts';

export interface MaterialRaster<T extends Float32Array | Uint8Array> {
  x: number;
  y: number;
  width: number;
  n: number;
  data: T;
}

/** The world grids the GPU ground families sample (render/ground/inputs.ts) and the brush stamp plan reads. */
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

export interface MaterialConfiguration {
  recipe: MaterialRecipe;
  heightEncoding: MaterialHeightEncoding;
  waterGeometryKey: string;
  riverRegime: boolean;
  cartographicRivers?: boolean;
  rivers?: Float32Array;
  estuaries?: Float32Array;
}

export interface MaterialHeightEncoding {
  min: number;
  span: number;
}

/** The grids the brush stamp plan reads (rust material/source.rs); the others are GPU-only inputs. */
export const STAMP_GRIDS = ['coast', 'lake', 'lakeCoverage', 'forest', 'occupation', 'landDetail'] as const;
export type StampRasters = Partial<Pick<MaterialSource, (typeof STAMP_GRIDS)[number]>>;

/** The brush stamp worker (stampPlan.worker.ts): the world grids once, then a stamp plan per illustrated look. */
export type StampJob =
  | { kind: 'source'; height: MaterialSource['height']; rasters: StampRasters }
  | { kind: 'rasters'; rasters: StampRasters }
  | { kind: 'stamps'; seed: number; options: BrushOptions; geometry: BrushClearance };
export type StampRequest = { id: number } & StampJob;
export type StampReply = { id: number } & ({ kind: 'configured' } | { kind: 'stamps'; plan: Float32Array } | { kind: 'error'; error: string });
