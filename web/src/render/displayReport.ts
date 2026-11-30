/**
 * What the display actually runs on, for the V2 test API (`__v2Test.display()`) and the `?debug=display` overlay: the GL
 * renderer of each context, the WebGPU adapter, the fallbacks taken and why, the context and device losses, and each GPU
 * program or pipeline with its compile time and whether it is still compiling.
 *
 * Written only at those rare events (a context made, a program started or linked, a loss), never per frame; read on demand.
 */

export interface DisplayProgram {
  /** Who compiles it: `ground-webgl` (TerrainGl material variants), `ground-webgpu` (TerrainGpu pipelines), `vector` (overlay rasterizer). */
  owner: string;
  key: string;
  /** performance.now() at the start of the compile. */
  startedAt: number;
  /** Compile and link time once done; absent while the driver still compiles. */
  ms?: number;
  failed?: string;
  /** Created synchronously (a capture that could not wait). */
  sync?: boolean;
}
export interface DisplayEvent {
  what: string;
  why: string;
  at: number;
}
export interface DisplayRecord {
  /** Renderer string (WEBGL_debug_renderer_info) of each GL context: `ground`, `compositor`. */
  renderers: Record<string, string>;
  /** The WebGPU adapter of the map (vendor, architecture, device, description), once one was requested. */
  adapter?: string;
  fallbacks: DisplayEvent[];
  losses: DisplayEvent[];
  programs: DisplayProgram[];
}

const EVENTS = 32,
  PROGRAMS = 256;
const record = { renderers: {} as Record<string, string>, adapter: undefined as string | undefined, fallbacks: [] as DisplayEvent[], losses: [] as DisplayEvent[], programs: new Map<string, DisplayProgram>() };
const push = (list: DisplayEvent[], what: string, why: unknown): void => {
  list.push({ what, why: why instanceof Error ? why.message : String(why), at: Math.round(performance.now()) });
  if (list.length > EVENTS) list.shift();
};

export function noteDisplayRenderer(context: string, name: string): void {
  if (name) record.renderers[context] = name;
}
export function noteDisplayAdapter(adapter: { info?: { vendor?: string; architecture?: string; device?: string; description?: string; isFallbackAdapter?: boolean } }): void {
  const info = adapter.info;
  record.adapter = [info?.vendor, info?.architecture, info?.device, info?.description, info?.isFallbackAdapter ? '(fallback adapter)' : ''].filter(Boolean).join(' ') || 'WebGPU';
}
/** A path not taken: `what` fell back to another backend or look, because of `why`. */
export function noteDisplayFallback(what: string, why: unknown): void {
  push(record.fallbacks, what, why);
}
export function noteDisplayLoss(what: string, why: unknown): void {
  push(record.losses, what, why);
}
export function noteProgramStart(owner: string, key: string, sync = false): DisplayProgram {
  const program: DisplayProgram = { owner, key, startedAt: performance.now(), ...(sync ? { sync } : {}) };
  const id = `${owner}:${key}`;
  record.programs.delete(id);
  record.programs.set(id, program);
  if (record.programs.size > PROGRAMS) record.programs.delete(record.programs.keys().next().value!);
  return program;
}
export function noteProgramDone(program: DisplayProgram | undefined, failed?: unknown): void {
  if (!program || program.ms !== undefined) return;
  program.ms = Math.round((performance.now() - program.startedAt) * 10) / 10;
  if (failed !== undefined) program.failed = failed instanceof Error ? failed.message : String(failed);
}

/** A copy of the record: programs oldest first. */
export function displayRecord(): DisplayRecord {
  return { renderers: { ...record.renderers }, ...(record.adapter ? { adapter: record.adapter } : {}), fallbacks: [...record.fallbacks], losses: [...record.losses], programs: [...record.programs.values()].map(p => ({ ...p })) };
}
