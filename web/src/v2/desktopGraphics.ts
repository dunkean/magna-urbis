import { registerMessages, setText } from './i18n';
import { machineWebglRenderer } from './machineTier';
import { SOFTWARE_GL } from '../render/softwareGl';
import { getDisplayQuality, type ResolvedDisplayQuality } from '../render/displayQuality';
import { bakedGroundRequested, rendererOverride } from '../ui/rendererOverride';
import { requestWebGpuAdapter } from '../../../rust/bridge/webGpuAdapter';

const label = 'Preparing graphics';
registerMessages({ [label]: { en: label, fr: 'Préparation des graphismes' } });

type GraphicsEnvironment = { app: string; webview: string; drivers: string };
export type GraphicsProgress = { finished: boolean; variants: ReadonlySet<string>; record: (variant: string) => void; complete: () => void };

function variantProgress(environment: GraphicsEnvironment, quality: ResolvedDisplayQuality, backend: 'webgl' | 'webgpu', renderer: string, adapter?: GPUAdapterInfo): GraphicsProgress {
  const profile = backend === 'webgl' && bakedGroundRequested ? 'webgl-baked' : backend;
  const key = `magna-desktop-graphics:${profile}:${quality}`;
  const fingerprint = JSON.stringify([environment.app, environment.webview, environment.drivers, renderer, adapter?.vendor, adapter?.architecture, adapter?.device, adapter?.description]);
  let entry: { fingerprint: string; variants: string[]; finished: boolean } | undefined;
  try {
    entry = JSON.parse(localStorage.getItem(key) ?? 'null') ?? undefined;
  } catch {
    // The disk shader cache still works when origin storage is unavailable.
  }
  const valid = entry?.fingerprint === fingerprint && Array.isArray(entry.variants);
  const variants = new Set(valid ? entry!.variants : []);
  const save = (finished: boolean) => {
    try {
      localStorage.setItem(key, JSON.stringify({ fingerprint, finished, variants: [...variants] }));
    } catch {
      // Continue preparation even if the WebView cannot retain progress.
    }
  };
  return {
    finished: valid && entry!.finished === true,
    variants,
    record: variant => {
      variants.add(variant);
      save(false);
    },
    complete: () => save(true),
  };
}

/** Run after the V2 shell is available. This is independent of map generation and optional modules. */
export async function prepareDesktopGraphics(busy: () => boolean): Promise<void> {
  const desktop = window as Window & { __TAURI_INTERNALS__?: { invoke: (command: string) => Promise<GraphicsEnvironment | null> } };
  const environment = await desktop.__TAURI_INTERNALS__?.invoke('desktop_graphics_environment');
  if (!environment) return;
  const renderer = machineWebglRenderer();
  if (!renderer || SOFTWARE_GL.test(renderer) || typeof requestIdleCallback !== 'function') return;
  const requested = rendererOverride();
  const adapter = requested !== 'webgl' ? await requestWebGpuAdapter().catch(() => null) : null;
  const webgpu = !!adapter && (!adapter.info.isFallbackAdapter || requested === 'webgpu');
  if (!webgpu && requested === 'webgpu') return;
  const quality = getDisplayQuality();
  const glProgress = (activeRenderer: string) => variantProgress(environment, quality, 'webgl', activeRenderer);
  const gpuProgress = (info: GPUAdapterInfo) => variantProgress(environment, quality, 'webgpu', renderer, info);
  if ((webgpu ? gpuProgress(adapter.info) : glProgress(renderer)).finished) return;

  const jobCard = document.getElementById('progress-card');
  if (!jobCard) return;
  const notice = document.createElement('div'),
    title = document.createElement('strong'),
    progress = document.createElement('progress');
  notice.id = 'graphics-preparation';
  notice.className = 'glass progress-card';
  notice.setAttribute('role', 'status');
  title.id = 'graphics-preparation-title';
  setText(title, label);
  progress.setAttribute('aria-labelledby', title.id);
  notice.append(title, progress);
  const controller = new AbortController();
  const cancel = () => controller.abort();
  window.addEventListener('pagehide', cancel, { once: true });
  const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(600_000)]);
  signal.addEventListener('abort', () => notice.remove(), { once: true });
  try {
    const { warmDefaultTerrainPrograms } = await import('./display/warmDefaultTerrainPrograms');
    await warmDefaultTerrainPrograms({
      quality,
      renderer,
      webgpu,
      forceWebGpu: requested === 'webgpu',
      signal,
      busy,
      glProgress,
      gpuProgress,
      progress: (done, total) => {
        if (!notice.isConnected) jobCard.before(notice);
        progress.max = total;
        progress.value = done;
      },
    });
  } finally {
    window.removeEventListener('pagehide', cancel);
    notice.remove();
  }
}
