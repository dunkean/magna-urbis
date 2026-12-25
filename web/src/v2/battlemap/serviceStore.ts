/** The battlemap collection in the Python illustration service's folder on disk (illustration/collection.py). */
import { dataUrl, serviceUrl } from '../../../../illustration/web/index.mjs';
import type { BattlemapItem, BattlemapStore } from './store';

const DEFAULT_SERVICE = 'http://127.0.0.1:8794';
/** The address the Illustrate dialog last used. */
function serviceAddress(): string {
  try {
    return serviceUrl((JSON.parse(localStorage.getItem('magna-illustration-settings') ?? '{}') as { service?: string }).service ?? DEFAULT_SERVICE);
  } catch {
    return DEFAULT_SERVICE;
  }
}

/** The service's collection, when a service that keeps one answers. */
export async function serviceStore(server = serviceAddress()): Promise<BattlemapStore | undefined> {
  try {
    const status = (await (await fetch(`${server}/status`, { signal: AbortSignal.timeout(1500) })).json()) as { service?: string; collection?: boolean };
    if (status.service !== 'magna-illustration' || !status.collection) return undefined;
  } catch {
    return undefined;
  }
  const call = async <T>(path: string, body?: unknown, method = body ? 'POST' : 'GET'): Promise<T> => {
    const response = await fetch(`${server}/v1${path}`, { method, ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}) }),
      result = (await response.json()) as T & { error?: string };
    if (!response.ok) throw new Error(result.error ?? `HTTP ${response.status}`);
    return result;
  };
  const file = async (id: string, name: string): Promise<Response | undefined> => {
    const response = await fetch(`${server}/v1/battlemaps/${id}/${name}`);
    return response.ok ? response : undefined;
  };
  return {
    home: 'service',
    list: async () => (await call<{ items: BattlemapItem[] }>('/battlemaps')).items,
    create: async ({ source, layer: _, ...draft }) => call<BattlemapItem>('/battlemaps', { ...draft, source: await dataUrl(source) }),
    setPicture: async (id, picture) => call<BattlemapItem>(`/battlemaps/${id}/picture`, { picture: await dataUrl(picture) }),
    image: async (id, which) => (which === 'layer' ? undefined : (await file(id, which))?.blob()),
    scene: async id => (await file(id, 'scene'))?.json(),
    rename: async (id, name) => void (await call(`/battlemaps/${id}/rename`, { name })),
    remove: async id => void (await call(`/battlemaps/${id}`, undefined, 'DELETE')),
  };
}
