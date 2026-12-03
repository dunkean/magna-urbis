/** Paint evidence is only collected for the style panel or the V2 test hook. */
const query = new URLSearchParams(globalThis.location?.search ?? '');
export const traceStyle = query.get('debug') === 'style' || query.get('test') === '1';
/** `&gpu=layers` with the test hook: one GPU timer per compositor layer (and the scene clear and resolve) replaces the
 * whole-frame timer, since timer queries cannot nest. LiveStats.layerGpuMs holds the samples. */
export const traceLayerGpu = traceStyle && query.get('gpu') === 'layers';
/** `&gpu=ops`: GPU time of each replayed vector op, summed by layer and op kind (LiveStats.opGpu). */
export const traceOpGpu = traceStyle && query.get('gpu') === 'ops';

/** Native vector draws share the op timer with cartography on the compositor context. */
export const vectorDrawTiming: { begin?(gl: WebGL2RenderingContext, feature: string): boolean; end?(): void } = {};
