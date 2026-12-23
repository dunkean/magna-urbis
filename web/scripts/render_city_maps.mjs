// Render the terrain of each city decor as a georeferenced square PNG through the V2 display.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { capturePage, launchV2Chrome, openV2, prepareV2City, requireCaptureGpu, runV2Stage, setV2Style, settleV2, V2_BASE } from './v2_browser_driver.mjs';

const args = process.argv.slice(2);
const option = (name, fallback) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : fallback);
const decors = fileURLToPath(new URL('../decors/', import.meta.url));
const size = Number(option('size', 2048));
if (!Number.isInteger(size) || size < 64 || size > 8192) throw new Error('Expected --size 64..8192');
const style = option('style', 'atlas');
const only = option('only', '');
const maps = JSON.parse(readFileSync(join(decors, 'index.json'), 'utf8')).decors.filter(map => map.tags?.kit === 'city' && map.id.startsWith(only));
if (!maps.length) throw new Error(`No city decors match ${only}`);
const browser = await launchV2Chrome({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
try {
  const page = await capturePage(browser);
  for (const { id } of maps) {
    const path = join(decors, `${id}${style === 'atlas' ? '' : '-' + style}.png`);
    if (!args.includes('--force') && existsSync(path)) continue;
    await openV2(page, option('url', V2_BASE), { quality: 'full', profile: 'web' });
    await requireCaptureGpu(page);
    const { mapSize } = await prepareV2City(page, id);
    await page.addStyleTag({ content: '.map-area{position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important;z-index:2147483647}.map-area > :not(#map){visibility:hidden!important}' });
    await runV2Stage(page, 'region');
    await setV2Style(page, style);
    await page.evaluate(({ centre, scale }) => window.__v2Test.setView({ cx: centre, cy: centre, scale }), { centre: mapSize / 2, scale: size / mapSize });
    await settleV2(page);
    await page.locator('#map').screenshot({ path });
    console.log(path);
  }
} finally {
  await browser.close();
}
