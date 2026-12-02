import { chromium } from 'playwright';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromePids, gpuWindow, pinChromeHost } from './gpu-window.mjs';
import { qualificationRenderer } from './inputs.mjs';

export async function inGroundWindow({ register, purpose, run, headed = false }, task) {
  const luid = pinChromeHost();
  let context,
    interrupted = false;
  const stop = () => {
    interrupted = true;
    return context?.close();
  };
  const interrupt = () => stop()?.catch(error => console.error(error.message));
  const checkInterrupted = () => {
    if (interrupted) throw Error('Interrupted');
  };
  const inWindow = gpuWindow({ register, purpose, headed, interrupted: () => interrupted, checkInterrupted, onLeaseLost: stop });
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, interrupt);
  try {
    return await inWindow(run, () =>
      task(async ({ backend, cold, viewport, deviceScaleFactor = 1 }, usePage) => {
        checkInterrupted();
        const profile = await mkdtemp(join(tmpdir(), 'magna-compare-'));
        const env = { ...process.env, VK_LOADER_DEVICE_ID_FILTER: '0x2684', MAGNA_GPU_DEVICE_ID: '0x2684' };
        delete env.MAGNA_TEST_ADAPTER_LUID;
        const args = [`--use-angle=${backend}`, '--enable-gpu', '--ignore-gpu-blocklist', `--use-adapter-luid=${luid}`, '--disable-background-networking'];
        if (cold) args.push('--disable-gpu-shader-disk-cache');
        if (headed) args.push('--kiosk', '--window-position=0,0', `--window-size=${viewport.width},${viewport.height}`);
        try {
          context = await chromium.launchPersistentContext(profile, { headless: !headed, channel: 'chrome', env, args, viewport, deviceScaleFactor, timeout: 30_000, handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false });
          checkInterrupted();
          const [page, extra] = context.pages();
          if (!page || extra) throw Error('Expected exactly one Chrome page');
          const pids = chromePids(profile);
          const renderer = await page.evaluate(() => {
            const gl = document.createElement('canvas').getContext('webgl2');
            const info = gl?.getExtension('WEBGL_debug_renderer_info');
            const name = info && gl.getParameter(info.UNMASKED_RENDERER_WEBGL);
            gl?.getExtension('WEBGL_lose_context')?.loseContext();
            return name;
          });
          if (!qualificationRenderer(renderer, backend)) throw Error(`Wrong renderer: expected RTX 4090/ANGLE ${backend}, got ${renderer ?? 'no WebGL2 renderer'}`);
          return await usePage(page, { renderer, pids });
        } finally {
          try {
            await context?.close();
          } finally {
            context = undefined;
            await rm(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
          }
        }
      }),
    );
  } finally {
    for (const signal of ['SIGINT', 'SIGTERM']) process.off(signal, interrupt);
  }
}
