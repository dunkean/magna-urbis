import { EventEmitter } from 'node:events';
import { mkdtemp, mkdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { afterAll, beforeEach, expect, it, vi, type Mock } from 'vitest';

type Context = { pages: () => EventEmitter[]; addInitScript: Mock; close: () => Promise<void> };
const drivers = import.meta.glob<{ launchV2Chrome(options: { gpu?: boolean; profileWorker?: string; backend?: string; webgpu?: boolean; freshProfile?: boolean }): Promise<Context>; captureProfile(context: Context): { profile: string; dawnAdapter?: { device: string } } }>(
  '../scripts/v2_browser_driver.mjs',
);
const { captureProfile, launchV2Chrome } = await drivers['../scripts/v2_browser_driver.mjs']();
const harness = vi.hoisted(() => ({ launch: vi.fn(), close: vi.fn(), beforeRename: vi.fn(), dawn: {} as { vendor?: string; device?: string; architecture?: string }, temp: '' }));

vi.mock('playwright', () => ({ chromium: { launchPersistentContext: harness.launch } }));
vi.mock('node:child_process', () => ({ execFileSync: () => '2684 0,4090' }));
vi.mock('node:url', async original => {
  const url = await original<typeof import('node:url')>();
  const { mkdtemp } = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');
  const { tmpdir } = await vi.importActual<typeof import('node:os')>('node:os');
  const { join } = await vi.importActual<typeof import('node:path')>('node:path');
  harness.temp = await mkdtemp(join(tmpdir(), 'magna-browser-profile-test-'));
  return { ...url, fileURLToPath: (input: string | URL) => (input instanceof URL && input.pathname.endsWith('/chrome-profiles/') ? harness.temp : url.fileURLToPath(input)) };
});
vi.mock('node:fs/promises', async original => {
  const fs = await original<typeof import('node:fs/promises')>();
  return {
    ...fs,
    rename: async (...args: Parameters<typeof fs.rename>) => {
      await harness.beforeRename(...args);
      return fs.rename(...args);
    },
  };
});

beforeEach(() => {
  harness.dawn = { vendor: 'nvidia', device: '0x2684', architecture: 'lovelace' };
  harness.beforeRename.mockReset();
  harness.close.mockReset();
  harness.launch.mockReset();
  harness.launch.mockImplementation(async (profile: string, { args }: { args: string[] }) => {
    if (profile) await mkdir(profile, { recursive: true });
    const webgl = args.includes('--use-angle=d3d11') ? 'ANGLE (NVIDIA, RTX 4090, Direct3D11)' : args.includes('--use-angle=vulkan') ? 'ANGLE (NVIDIA, RTX 4090, Vulkan)' : 'SwiftShader';
    const page = Object.assign(new EventEmitter(), { evaluate: vi.fn().mockResolvedValueOnce(webgl).mockResolvedValue(harness.dawn), goto: vi.fn(), route: vi.fn(), unroute: vi.fn() });
    return Object.assign(new EventEmitter(), { pages: () => [page], browser: () => ({ version: () => '158' }), addInitScript: vi.fn(), close: harness.close, clearCookies: vi.fn(), newCDPSession: async () => ({ send: vi.fn(), detach: vi.fn() }) });
  });
});

afterAll(async () => {
  const target = resolve(harness.temp);
  if (dirname(target) !== resolve(tmpdir()) || !target.startsWith(join(resolve(tmpdir()), 'magna-browser-profile-test-'))) throw new Error('Unexpected profile test directory');
  await rm(target, { recursive: true, force: true });
});

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => (resolve = done));
  return { promise, resolve };
}

it('holds the lock through shutdown and the final manifest, with a reusable profile for each worker', async () => {
  const launch = (worker: string) => launchV2Chrome({ gpu: false, profileWorker: worker });
  const first = await launch('one');
  const second = await launch('two');
  const profile = captureProfile(first).profile;
  try {
    expect(captureProfile(second).profile).not.toBe(profile);
    await expect(launch('one')).rejects.toThrow('Capture profile is locked');
    first.pages()[0].emit('framenavigated', { url: () => 'http://127.0.0.1:5312/map' });
    const readOrigins = async () => JSON.parse(await readFile(join(profile, 'capture-origins.json'), 'utf8'));
    await vi.waitFor(async () => expect(await readOrigins()).toEqual(['http://127.0.0.1:5312']));
    const closing = deferred(),
      allowClose = deferred(),
      finalWrite = deferred(),
      allowWrite = deferred();
    harness.close.mockImplementationOnce(() => {
      closing.resolve();
      return allowClose.promise;
    });
    harness.beforeRename.mockImplementationOnce(() => {
      finalWrite.resolve();
      return allowWrite.promise;
    });
    const closed = first.close();
    try {
      await closing.promise;
      await expect(launch('one')).rejects.toThrow('Capture profile is locked');
      allowClose.resolve();
      await finalWrite.promise;
      await expect(launch('one')).rejects.toThrow('Capture profile is locked');
    } finally {
      allowClose.resolve();
      allowWrite.resolve();
      await closed;
    }
    expect(await readOrigins()).toEqual(['http://127.0.0.1:5312']);
    harness.beforeRename.mockReset();
    const reused = await launch('one');
    try {
      expect(captureProfile(reused).profile).toBe(profile);
    } finally {
      await reused.close();
    }
  } finally {
    await first.close();
    await second.close();
  }
});

it.each([{}, { vendor: 'nvidia', device: '0x2b85', architecture: 'blackwell' }])('rejects an unverified Dawn identity even with RTX 4090 WebGL', async info => {
  harness.dawn = info;
  await expect(launchV2Chrome({ backend: 'vulkan', webgpu: true, freshProfile: true })).rejects.toThrow('Expected WebGPU RTX 4090 (10de:2684)');
  expect(harness.close).toHaveBeenCalledOnce();
});

// The quiet-machine setting of a capture run adds a page script of its own before the one read here.
delete process.env.MAGNA_PAGE_REST;

it('accepts the verified Dawn identity and checks the actual page adapter before exposing it to V2', async () => {
  const context = await launchV2Chrome({ backend: 'vulkan', webgpu: true, freshProfile: true });
  try {
    expect(captureProfile(context).dawnAdapter?.device).toBe('0x2684');
    const adapter = { info: { vendor: 'nvidia', device: '0x2684' } };
    const request = vi
      .fn()
      .mockResolvedValueOnce(adapter)
      .mockResolvedValueOnce({ info: { vendor: 'nvidia', device: '0x2b85' } });
    const gpu = { requestAdapter: request };
    const [{ content }] = context.addInitScript.mock.calls[0];
    Function('navigator', content)({ gpu });
    await expect(gpu.requestAdapter()).resolves.toBe(adapter);
    await expect(gpu.requestAdapter()).rejects.toThrow('Expected WebGPU RTX 4090');
  } finally {
    await context.close();
  }
});
