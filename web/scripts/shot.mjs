// Usage: node scripts/shot.mjs <url> <out.png> [waitMs] [--fresh-profile]
import { chromium } from 'playwright';
import { capturePage, launchV2Chrome, settleV2 } from './v2_browser_driver.mjs';

const [address, out, wait = '15000'] = process.argv.slice(2).filter(arg => !arg.startsWith('--'));
const url = new URL(address);
const studio = /\/v2\.html$/.test(url.pathname) || (url.hostname === 'magna-urbis.org' && /^\/(?:index\.html)?$/.test(url.pathname));
const v2 = studio || /\/embed\.html$/.test(url.pathname);
const viewport = { width: 1400, height: 900 };
const browser = v2 ? await launchV2Chrome({ backend: 'default', viewport }) : await chromium.launch();
try {
  const page = v2 ? await capturePage(browser) : await browser.newPage({ viewport });
  const logs = [];
  page.on('console', m => logs.push(`[${m.type()}] ${m.text()}`));
  page.on('pageerror', e => logs.push(`[pageerror] ${e.message}`));
  if (studio) url.searchParams.set('test', '1');
  await page.goto(url.href);
  await page.waitForTimeout(Number(wait));
  if (studio) {
    await page.waitForFunction(() => window.__v2Test?.ready);
    await settleV2(page);
  }
  await page.screenshot({ path: out });
  console.log(logs.slice(0, 40).join('\n'));
} finally {
  await browser.close();
}
