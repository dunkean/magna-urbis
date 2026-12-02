/** Messages of the brush stamp worker (stampPlan.worker.ts). */
import type { MaterialSource } from '../../render/ground/source';
import type { BrushClearance, BrushOptions } from '../../render/live/stampProducts';

/** The grids the brush stamp plan reads (rust material/source.rs); the others are GPU-only inputs. */
export const STAMP_GRIDS = ['coast', 'lake', 'lakeCoverage', 'forest', 'occupation', 'landDetail'] as const;
export type StampRasters = Partial<Pick<MaterialSource, (typeof STAMP_GRIDS)[number]>>;

/** The brush stamp worker (stampPlan.worker.ts): the world grids once, then a stamp plan per illustrated look. */
export type StampJob = { kind: 'source'; height: MaterialSource['height']; rasters: StampRasters } | { kind: 'rasters'; rasters: StampRasters } | { kind: 'stamps'; seed: number; options: BrushOptions; geometry: BrushClearance };
export type StampRequest = { id: number } & StampJob;
export type StampReply = { id: number } & ({ kind: 'configured' } | { kind: 'stamps'; plan: Float32Array } | { kind: 'error'; error: string });
