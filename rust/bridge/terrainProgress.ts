/** Terrain generation progress events. Zero/absent totals mean indeterminate work. */
export interface TerrainWorkProgress {
  stage: string;
  completed?: number;
  total?: number;
  detail?: string;
}
export type TerrainProgressCallback = (message: string, work?: TerrainWorkProgress) => void;

/** The response goes to the compiler as it came: it compiles while it downloads, and only an untouched response lets the
 * browser keep the optimised code for the next visit (counting its bytes meant wrapping it, and compiling again each time). */
export async function loadTerrainRuntime(url: string, initialize: (module: Response) => Promise<unknown>, progress?: TerrainProgressCallback): Promise<void> {
  progress?.('Chargement du moteur Rust/WASM…', { stage: 'runtime-download' });
  const response = await fetch(url, ENGINE_REQUEST);
  if (!response.ok) throw new Error(`Chargement du moteur Rust/WASM impossible : HTTP ${response.status}.`);
  await initialize(response);
  progress?.('Moteur Rust/WASM prêt', { stage: 'runtime-ready' });
}
/** A published engine carries its content in its name: the copy at hand is always the right one, without asking the server. */
export const ENGINE_REQUEST: RequestInit = import.meta.env?.PROD ? { cache: 'force-cache' } : {};

/** A driver setup promise must fail visibly rather than holding a generation forever. */
export async function gpuSetupDeadline<T>(operation: Promise<T>, milliseconds = 45000): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      operation,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error('La préparation WebGPU ne répond pas. Réessayez sur CPU ou en mode Automatique.')), milliseconds);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
