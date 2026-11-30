/** Headless Chrome with independent checks of ANGLE and Dawn device selection. */
import { pathToFileURL } from 'node:url';
import { captureProfile, launchV2Chrome } from './v2_browser_driver.mjs';

export function launchWebGpuChrome(options = {}) {
  return launchV2Chrome({ backend: process.platform === 'win32' ? 'd3d11' : 'vulkan', ...options, webgpu: true });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const browser = await launchWebGpuChrome();
  try {
    const { dawnAdapter, renderer } = captureProfile(browser);
    console.log({ webgpu: dawnAdapter, webgl: renderer });
  } finally {
    await browser.close();
  }
}
