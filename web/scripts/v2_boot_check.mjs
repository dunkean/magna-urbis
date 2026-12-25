/** Opens a built V2 page in each interface and fails when one never leaves its loading screen: node scripts/v2_boot_check.mjs [dist-v2] */
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { preview } from 'vite';

export async function checkBoot(outDir) {
  const server = await preview({ configFile: false, root: resolve(outDir, '..'), build: { outDir: resolve(outDir) }, preview: { host: '127.0.0.1', port: 0, headers: { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'credentialless' } } });
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const { port } = server.httpServer.address();
    await Promise.all(
      ['', 'full', 'simple', 'beta'].map(async ui => {
        const page = await browser.newPage(),
          errors = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.goto(`http://127.0.0.1:${port}/${process.env.V2_PAGE ?? 'v2.html'}?ui=${ui}`);
        await page.waitForSelector('#boot-splash', { state: 'detached', timeout: 45_000 }).catch(() => {
          throw new Error(`The built page never starts with ?ui=${ui}. ${errors.join(' | ')}`);
        });
        const wanted = { '': 'beta-ui', simple: 'simple-ui', beta: 'beta-ui' }[ui];
        if (wanted) await page.waitForSelector(`body.${wanted}`, { timeout: 10_000 });
        console.log(`Built page starts: ${ui || 'first visit'}`);
      }),
    );
  } finally {
    await browser.close();
    await server.close();
  }
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await checkBoot(process.argv[2] ?? 'dist-v2');
