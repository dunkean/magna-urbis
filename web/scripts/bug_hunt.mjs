/**
 * Page driver of the bug hunter (docs/BUG_HUNTER.md): opens the app headless, plays seeded gestures and checks after each one
 * what must always hold. Usage: node web/scripts/bug_hunt.mjs [seed] [seconds] [folder], or import { hunt, faults }.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { capturePage, launchV2Chrome } from './v2_browser_driver.mjs';

const PAGE = process.env.MAGNA_PAGE ?? 'http://127.0.0.1:5180/v2.html';
const ENGINE = process.env.MAGNA_ENGINE ?? 'http://127.0.0.1:8791';

/** Opens the page and always closes its browser. `errors` collects what the page throws. */
export async function hunt(run, { viewport = { width: 1600, height: 900 }, limit = 100000, query = 'lang=en&ui=beta', launch = {}, prepare } = {}) {
  const browser = await launchV2Chrome({ backend: 'd3d11', viewport, locale: 'en-US', ...launch });
  const errors = [];
  const dog = setTimeout(() => void browser.close(), limit);
  try {
    const page = await capturePage(browser);
    page.setDefaultTimeout(6000);
    await page.routeWebSocket(/5180/, () => {});
    page.on('pageerror', error => errors.push(error.message.slice(0, 400)));
    page.on('dialog', dialog => void dialog.dismiss());
    // A caller may route or watch the page before it opens.
    await prepare?.(page);
    await page.goto(`${PAGE}?test=1&profile=local&localServer=${ENGINE}&${query}`, { timeout: 30000 });
    await page.waitForFunction(() => window.__v2Test?.ready, null, { timeout: 40000 });
    await run(page, errors);
  } finally {
    clearTimeout(dog);
    await browser.close();
  }
  return errors;
}

/** What must hold after any gesture: nothing unreachable, nothing empty, a way to generate, no page wider than its window. */
export const faults = page =>
  page.evaluate(() => {
    const found = [];
    const shown = element => element.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && element.getClientRects().length > 0;
    const name = element => (element.innerText || element.title || element.getAttribute('aria-label') || element.id || element.className).trim().slice(0, 50);
    if (document.documentElement.scrollWidth > innerWidth + 1) found.push('the page is wider than its window');
    for (const pane of document.querySelectorAll('.bt-pane, .bt-card, dialog[open]')) {
      if (!shown(pane)) continue;
      if (!pane.innerText.trim() && !pane.querySelector('svg, canvas, img, input')) found.push(`empty panel: ${pane.className || pane.id}`);
      const box = pane.getBoundingClientRect();
      if (box.left < -1 || box.top < -1 || box.right > innerWidth + 1 || box.bottom > innerHeight + 1) found.push(`panel out of the window: ${pane.className || pane.id}`);
    }
    if (!document.querySelector('dialog:modal'))
      for (const button of document.querySelectorAll('.bt-root button')) {
        if (!shown(button) || button.disabled) continue;
        const box = button.getBoundingClientRect(),
          y = box.top + box.height / 2;
        // Its middle and both ends.
        for (const x of [box.left + box.width / 2, box.left + Math.min(8, box.width / 4), box.right - Math.min(8, box.width / 4)]) {
          let clipped = false;
          for (let up = button.parentElement; up; up = up.parentElement) {
            if (getComputedStyle(up).overflow === 'visible') continue;
            const edge = up.getBoundingClientRect();
            if (x < edge.left || x > edge.right || y < edge.top || y > edge.bottom) clipped = true;
          }
          if (clipped) continue;
          const top = document.elementFromPoint(x, y);
          if (top && (button.contains(top) || top.contains(button))) continue;
          found.push(`covered button: ${name(button)} under ${top ? top.className || top.id || top.tagName : 'nothing'}`);
          break;
        }
      }
    if (!window.__v2Test.world() && !window.__v2Test.summary().busy && !Array.from(document.querySelectorAll('button')).some(button => shown(button) && (button.matches('.bt-whole, .bt-step-run') || /generate/i.test(name(button))))) found.push('no map and no way to generate');
    return found;
  });

/** Buttons a random walk leaves alone: they leave the page, or open a file or an outside service. */
const SPARED = /delete all|reset everything|download|install|restart|github|discord|open a map|file|picture|import|send|openai|full screen/i;

async function walk(seed, seconds, folder) {
  mkdirSync(folder, { recursive: true });
  let state = seed >>> 0;
  const random = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32;
  const trail = [],
    report = [];
  await hunt(
    async (page, errors) => {
      if (seed % 3) await page.evaluate(() => window.__v2Test.runRegion({ extent: 6000, options: { seed: 'sculpt-1', population: 1500, culture: 'european-organic' } }));
      const end = Date.now() + seconds * 1000,
        known = new Set();
      while (Date.now() < end) {
        const dice = random();
        let did;
        try {
          if (dice < 0.6) {
            const targets = await page.evaluate(() =>
              Array.from(document.querySelectorAll('button, select, input[type=checkbox], summary'), element => ({
                box: element.getBoundingClientRect(),
                seen: element.checkVisibility({ visibilityProperty: true }) && !element.disabled,
                name: (element.innerText || element.title || element.getAttribute('aria-label') || element.id).trim().slice(0, 60),
              }))
                .filter(({ box, seen }) => seen && box.width > 4 && box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight)
                .map(({ box, name }) => ({ name, x: box.left + box.width / 2, y: box.top + box.height / 2 })),
            );
            const target = targets[Math.floor(random() * targets.length)];
            if (!target || SPARED.test(target.name)) continue;
            did = `press "${target.name}"`;
            await page.mouse.click(target.x, target.y);
          } else if (dice < 0.85) {
            const { width, height } = page.viewportSize(),
              point = () => [Math.round(width * (0.3 + 0.55 * random())), Math.round(height * (0.18 + 0.55 * random()))],
              from = point(),
              to = point();
            if (random() < 0.5) {
              did = `click the map at ${from}`;
              await page.mouse.click(...from);
            } else {
              did = `drag the map from ${from} to ${to}`;
              await page.mouse.move(...from);
              await page.mouse.down();
              await page.mouse.move(...to, { steps: 6 });
              await page.mouse.up();
            }
          } else {
            const key = ['Escape', 'Escape', 'Control+z', 'Control+y', 'Delete', 'Enter', 'v', 'c', 't', 'w', 'f', 'n', 'r', 'g', 'b', 'l'][Math.floor(random() * 16)];
            did = `key ${key}`;
            await page.keyboard.press(key);
          }
        } catch (error) {
          did = `${did} -> ${String(error.message).slice(0, 120)}`;
        }
        trail.push(did);
        await page.waitForTimeout(350);
        const started = Date.now(),
          now = [...errors.splice(0).map(text => `page error: ${text}`), ...(await faults(page))];
        if (Date.now() - started > 1500) now.push(`the page did not answer for ${Date.now() - started} ms`);
        for (const fault of now) {
          if (known.has(fault)) continue;
          known.add(fault);
          const shot = `${folder}/${seed}-${report.length}.png`;
          await page.screenshot({ path: shot }).catch(() => undefined);
          report.push({ fault, shot, after: trail.slice(-6) });
        }
      }
    },
    { limit: (seconds + 60) * 1000 },
  );
  writeFileSync(`${folder}/${seed}.json`, JSON.stringify({ seed, gestures: trail, report }, null, 2));
  console.log(`seed ${seed}: ${trail.length} gestures, ${report.length} faults`);
  for (const { fault, shot, after } of report) console.log(`- ${fault}\n  after: ${after.join(' > ')}\n  ${shot}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await walk(Number(process.argv[2] ?? 1), Number(process.argv[3] ?? 50), process.argv[4] ?? 'web/out/bug-hunt');
