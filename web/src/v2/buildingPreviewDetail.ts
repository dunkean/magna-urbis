import type { PlacementBatch, PlacedBuilding } from '../../../rust/bridge/urbanArchitecture';
import type { NativeExteriorDetail } from '../render/nativeExterior';
import type { ExecutionRuntime } from '../ui/executionProfile';

type Loader = (base: PlacedBuilding, scene: PlacementBatch, runtime: ExecutionRuntime | undefined, signal: AbortSignal) => Promise<NativeExteriorDetail>;

const loadExterior: Loader = async (base, scene, runtime, signal) => {
  const [{ realizeUrbanBuilding }, { nativeExteriorDetail }] = await Promise.all([import('../../../rust/bridge/architecture'), import('../render/nativeExterior')]);
  const result = await realizeUrbanBuilding(base, runtime, false, scene, { signal });
  signal.throwIfAborted();
  return nativeExteriorDetail(base, result);
};

const MAX_ENTRIES = 8;
const MAX_BYTES = 12 * 1024 * 1024;
type Entry = { base: PlacedBuilding; backend: string; detail: NativeExteriorDetail };
const backendOf = (runtime?: ExecutionRuntime): string => (runtime?.profile === 'local' ? runtime.server : 'wasm');

/** Reuse realized geometry for the exact retained building. A dispatched native call may
 * drain on the server after cancellation, so let it finish before dispatching another. */
export class BuildingPreviewDetails {
  private readonly cache: Entry[] = [];
  private draining?: Promise<void>;
  private bytes = 0;

  constructor(private readonly load: Loader = loadExterior) {}

  get(base: PlacedBuilding, runtime?: ExecutionRuntime): PlacedBuilding | undefined {
    const backend = backendOf(runtime);
    const index = this.cache.findIndex(entry => entry.base === base && entry.backend === backend);
    if (index < 0) return;
    const [entry] = this.cache.splice(index, 1);
    this.cache.push(entry);
    return entry.detail.building;
  }

  async request(base: PlacedBuilding, scene: PlacementBatch, runtime: ExecutionRuntime | undefined, signal: AbortSignal): Promise<PlacedBuilding> {
    while (this.draining) {
      signal.throwIfAborted();
      await this.draining;
    }
    signal.throwIfAborted();
    const cached = this.get(base, runtime);
    if (cached) return cached;

    const pending = this.load(base, scene, runtime, signal);
    this.draining = pending.then(
      () => {},
      () => {},
    );
    try {
      const detail = await pending;
      signal.throwIfAborted();
      if (detail.geometryBytes <= MAX_BYTES) {
        this.cache.push({ base, backend: backendOf(runtime), detail });
        this.bytes += detail.geometryBytes;
        while (this.cache.length > MAX_ENTRIES || this.bytes > MAX_BYTES) this.bytes -= this.cache.shift()!.detail.geometryBytes;
      }
      return detail.building;
    } finally {
      this.draining = undefined;
    }
  }
}
