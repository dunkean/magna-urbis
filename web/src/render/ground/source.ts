/**
 * What a ground bake reads (module.ts, inputs.ts): the world grids of a map and the configuration of its look. The
 * display assembles them (v2/display/materialInputs.ts) and hands them over with each revision.
 */
import type { MaterialRecipe } from '../style/spec';
import type { Flora } from '../vegetation/species';

export interface MaterialRaster<T extends Float32Array | Uint8Array> {
  x: number;
  y: number;
  width: number;
  n: number;
  data: T;
}

/** The world grids the GPU ground families sample (inputs.ts) and the brush stamp plan reads. */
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
  landClass?: MaterialRaster<Uint8Array>;
}

export interface MaterialConfiguration {
  recipe: MaterialRecipe;
  heightEncoding: MaterialHeightEncoding;
  waterGeometryKey: string;
  /** The part of `waterGeometryKey` that changes every river alike: widths, season, lakes shown. */
  waterLookKey?: string;
  riverRegime: boolean;
  cartographicRivers?: boolean;
  coldDesertPlots?: boolean;
  /** Cacti or tree euphorbias on dry land. */
  flora?: Flora;
  /** Use the horizontal projections of the 3D models for resolved physical tree crowns. */
  forestPlans?: boolean;
  rivers?: Float32Array;
  estuaries?: Float32Array;
}

export interface MaterialHeightEncoding {
  min: number;
  span: number;
}
