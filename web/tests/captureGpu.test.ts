import { afterEach, beforeEach, expect, it, vi } from 'vitest';

type Card = { name: string; device: string; luid?: string };
const modules = import.meta.glob<{ CAPTURE_GPUS: Card[]; captureGpu(): Card; captureGpuEnvironment(gpu: Card, env: Record<string, string>): Record<string, string>; isCaptureRenderer(renderer: string | null, backend?: string, gpu?: Card): boolean }>('../scripts/capture_gpu.mjs');
const found = vi.hoisted(() => ({ output: '' }));
vi.mock('node:child_process', () => ({ execFileSync: () => found.output }));

const platform = Object.getOwnPropertyDescriptor(process, 'platform')!;
const load = () => modules['../scripts/capture_gpu.mjs']();
beforeEach(() => {
  vi.resetModules();
  vi.stubEnv('MAGNA_CAPTURE_GPU', '');
  Object.defineProperty(process, 'platform', { ...platform, value: 'win32' });
});
afterEach(() => {
  vi.unstubAllEnvs();
  Object.defineProperty(process, 'platform', platform);
});

it.each([
  ['2684 0,71234', { name: 'RTX 4090', device: '2684', luid: '0,71234' }],
  ['2204 0,84050', { name: 'RTX 3090', device: '2204', luid: '0,84050' }],
])('selects the card DXGI reports: %s', async (output, expected) => {
  found.output = output;
  expect((await load()).captureGpu()).toEqual(expected);
});

it('refuses another card and an unknown request', async () => {
  found.output = '2b85 0,1';
  expect((await load()).captureGpu).toThrow('DXGI found no RTX 4090 or RTX 3090');
  vi.stubEnv('MAGNA_CAPTURE_GPU', '5090');
  expect((await load()).captureGpu).toThrow('MAGNA_CAPTURE_GPU expects 4090 or 3090');
});

it('pins the environment and recognises only the supported renderers', async () => {
  const { CAPTURE_GPUS, captureGpuEnvironment, isCaptureRenderer } = await load();
  const [rtx4090, rtx3090] = CAPTURE_GPUS;
  expect(captureGpuEnvironment(rtx3090, { PATH: 'x', MAGNA_TEST_ADAPTER_LUID: '0,1' })).toEqual({ PATH: 'x', VK_LOADER_DEVICE_ID_FILTER: '0x2204', MAGNA_GPU_DEVICE_ID: '0x2204' });
  const renderer = 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3090 (0x00002204) Direct3D11 vs_5_0 ps_5_0, D3D11)';
  expect(isCaptureRenderer(renderer, 'd3d11')).toBe(true);
  expect(isCaptureRenderer(renderer, 'd3d11', rtx3090)).toBe(true);
  expect(isCaptureRenderer(renderer, 'd3d11', rtx4090)).toBe(false);
  expect(isCaptureRenderer(renderer, 'vulkan')).toBe(false);
  for (const other of [null, 'ANGLE (NVIDIA, NVIDIA GeForce RTX 5090 (0x00002B85) Direct3D11)', 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3090 Ti (0x00002203) Direct3D11)']) expect(isCaptureRenderer(other)).toBe(false);
});
