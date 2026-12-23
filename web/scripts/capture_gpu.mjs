/** Graphics card used by headless captures and GPU measurements: the RTX 4090 or the RTX 3090, whichever this machine has.
 * MAGNA_CAPTURE_GPU=4090 or 3090 forces one of them. Any other card, the reserved RTX 5090 included, is never selected. */
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/** In order of preference. `device` is the PCI device ID under NVIDIA's vendor ID 10de. */
export const CAPTURE_GPUS = [
  { name: 'RTX 4090', device: '2684' },
  { name: 'RTX 3090', device: '2204' },
];
let selected;

/** The selected card, with its DXGI `luid` on Windows. Elsewhere the RTX 4090 is assumed unless MAGNA_CAPTURE_GPU is set. */
export function captureGpu() {
  if (selected) return selected;
  const forced = process.env.MAGNA_CAPTURE_GPU;
  const wanted = forced ? CAPTURE_GPUS.filter(gpu => gpu.name === `RTX ${forced}`) : CAPTURE_GPUS;
  if (!wanted.length) throw new Error(`MAGNA_CAPTURE_GPU expects 4090 or 3090, got ${forced}`);
  if (process.platform !== 'win32') return (selected = wanted[0]);
  const script = fileURLToPath(new URL('./find-capture-gpu.ps1', import.meta.url));
  const found = execFileSync('powershell.exe', ['-NoProfile', '-File', script, wanted.map(gpu => gpu.device).join(',')], { encoding: 'utf8', windowsHide: true }).trim();
  const [, device, luid] = /^([\da-f]{4}) (-?\d+,\d+)$/i.exec(found) ?? [];
  const gpu = wanted.find(gpu => gpu.device === device);
  if (!gpu) throw new Error(`DXGI found no ${wanted.map(gpu => gpu.name).join(' or ')}`);
  return (selected = { ...gpu, luid });
}

/** `env` with the variables that pin Vulkan and the D3D11 helper to `gpu`, without an override left by the caller. */
export function captureGpuEnvironment(gpu, env = process.env) {
  const { MAGNA_TEST_ADAPTER_LUID, ...rest } = env;
  return { ...rest, VK_LOADER_DEVICE_ID_FILTER: `0x${gpu.device}`, MAGNA_GPU_DEVICE_ID: `0x${gpu.device}` };
}

/** Whether a WebGL renderer string names `gpu` (by default any supported card) through the ANGLE `backend`, when given. */
export function isCaptureRenderer(renderer, backend, gpu) {
  const angle = { d3d11: /Direct3D11|D3D11/i, vulkan: /Vulkan/i }[backend] ?? /(?:)/;
  // "RTX 3090 Ti" is another card.
  return (gpu ? [gpu] : CAPTURE_GPUS).some(({ name }) => new RegExp(`${name}\\b(?! Ti)`, 'i').test(renderer ?? '')) && angle.test(renderer);
}
