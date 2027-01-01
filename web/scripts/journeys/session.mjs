/** One journey in a real browser on the new interface: the page is opened, driven with the pointer and the keyboard, and every
 * step is judged by what a person would notice (an error, a refusal, a control without effect, a step that never ends…). */
import { capturePage, launchV2Chrome, openV2 } from '../v2_browser_driver.mjs';

/** A 400 of the local engine is part of its protocol (it asks for the town again); a real refusal is said on the page. */
const IGNORED = /status of 400|vite|WebSocket|No available adapters|READ-usage|GPU stall|preload|willReadFrequently|powerPreference/i,
  REFUSED = /^!!|\bfail|refus|could not|cannot|\berror\b|undefined|NaN/i,
  /** Refusals that tell something of the map: an answer, not a defect. */
  ANSWERS = /dry source|too close|in the water|outside the map|No road route could be found|town accesses could not be routed|would intersect an existing channel/i,
  SLOW_MS = 12000;

/** Runs `body(journey)` within `limit` ms. Resolves to { steps, failures }, with a picture of every failure in `out`. */
export async function runJourney(name, { url, out, limit = 150000, town = true, phone = false }, body) {
  const local = !process.argv.includes('--web') && /127\.0\.0\.1|localhost/.test(url),
    context = await launchV2Chrome({ gpu: true, viewport: phone ? { width: 740, height: 360 } : { width: 1400, height: 900 }, hasTouch: phone }),
    steps = [],
    errors = [],
    started = Date.now();
  let timer;
  const failures = () => steps.filter(step => step.notes.length);
  const record = (label, detail, notes, ms = 0) => {
    steps.push({ label, detail, notes, ms });
    console.log(`${((Date.now() - started) / 1000).toFixed(1).padStart(6)} ${notes.length ? 'FAIL' : 'ok  '} ${name} · ${label} ${detail} ${ms ? ms + ' ms ' : ''}${notes.join(' | ')}`.trimEnd().slice(0, 600));
  };
  try {
    const page = await capturePage(context);
    page.setDefaultTimeout(8000);
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => message.type() === 'error' && !IGNORED.test(message.text()) && errors.push(message.text().slice(0, 300)));
    page.on('dialog', dialog => dialog.accept().catch(() => {}));
    const port = Number(process.env.MAGNA_JOURNEY_PORT ?? 8791);
    if (local && (!Number.isInteger(port) || port < 1 || port > 65535)) throw Error('Invalid local engine port');
    await openV2(page, url, { profile: local ? 'local' : 'web', ...(local ? { localServer: 'http://127.0.0.1:' + port } : {}), ...(process.argv.includes('--single-thread') ? { threads: 'off' } : {}), ui: 'beta' });
    await page.evaluate(watchPage);
    const wait = ms => page.waitForTimeout(ms);
    const journey = {
      page,
      out,
      wait,
      record,
      failures,
      timeLeft: () => limit - (Date.now() - started),
      /** The end of the work in progress; false when it lasts longer than `max`. */
      idle: async (max = 45000) => {
        for (let calm = 0, from = Date.now(); Date.now() - from < max; await wait(80)) {
          const { busy, flooded } = await page.evaluate(() => ({ busy: document.querySelector('#app').getAttribute('aria-busy') === 'true', flooded: !!document.querySelector('#shore-roads[open]') }));
          // A shore brush may flood a road. The operation stays busy until a
          // person chooses what to do. Keep the route and test the stroke's undo.
          if (flooded) await page.locator('#shore-roads').getByRole('button', { name: 'Keep roads as they are', exact: true }).click();
          calm = busy ? 0 : calm + 1;
          if (calm >= 6) return true;
        }
        return false;
      },
      /** Puts the world point `at` under the pixel (px, py) of the page. */
      look: async (at, scale, px = 330, py = 420, pitch = 0) => {
        const box = await page.locator('#map').boundingBox();
        const dx = pitch ? 0 : (box.x + box.width / 2 - px) / scale,
          dy = pitch ? 0 : (box.y + box.height / 2 - py) / scale;
        await page.evaluate(({ x, y, scale, pitch }) => window.__v2Test.setCamera3d({ pitch, x, y, scale }), { x: at.x + dx, y: at.y + dy, scale, pitch });
        await journey.settled();
      },
      settled: async () => {
        await wait(250);
        await journey.idle();
        await page.evaluate(() => window.__v2Test.settled({ timeout: 45000 }).catch(() => {}));
      },
      /** Calls `read(world, town, urban)` in the page, on the first town. */
      town: read =>
        page.evaluate(source => {
          const world = window.__v2Test.world(),
            town = world.settlements?.[0];
          return new Function('w', 's', 'u', `return (${source})(w, s, u)`)(world, town, town?.urban ?? world.urban);
        }, read.toString()),
      facts: () => page.evaluate(readFacts),
      /** Keeps the parts of the map under `label`; resolves to the parts that differ from those kept under `against`. */
      keep: (label, against) => page.evaluate(keepWorld, { label, against }),
      tool: async id => {
        const button = page.locator(`[data-beta-tool="${id}"]`);
        if ((await button.getAttribute('aria-pressed')) !== 'true') await button.click({ timeout: 2500 });
        await wait(300);
      },
      /** The visible controls under `selector`, each with a mark to press it by (`control`). */
      controls: selector => page.evaluate(markControls, selector),
      control: mark => page.locator(`[data-journey="${mark}"]`).first(),
      undo: async () => {
        await page.keyboard.press('Control+z');
        await wait(400);
        return journey.idle();
      },
      closeDialogs: () => page.evaluate(() => document.querySelectorAll('dialog[open]').forEach(dialog => dialog.close())),
      /** One step of a person: `act` is done, its end awaited, then the page is judged. `judge(result)` adds its own notes. */
      step: async (label, act, { judge, slow = SLOW_MS, runs: allowed = 1, expectedAnswer } = {}) => {
        errors.length = 0;
        await page.evaluate(() => {
          window.__said.length = 0;
          window.__card.runs = 0;
        });
        const from = Date.now(),
          notes = [];
        let detail = '';
        try {
          detail = (await act()) ?? '';
        } catch (error) {
          notes.push('PRESS ' + error.message.split('\n').slice(0, 2).join(' '));
        }
        await wait(350);
        if (!(await journey.idle())) notes.push('NEVER ENDS');
        const ms = Date.now() - from,
          { said, dialogs, runs } = await page.evaluate(() => ({ said: [...new Set(window.__said.splice(0))], dialogs: [...document.querySelectorAll('dialog[open]')].map(dialog => dialog.innerText.replace(/\s+/g, ' ').slice(0, 160)), runs: window.__card.runs }));
        const refused = said.filter(text => REFUSED.test(text) && !ANSWERS.test(text) && text !== expectedAnswer);
        if (refused.length) notes.push('REFUSED ' + refused.join(' / '));
        if (errors.length) notes.push('CONSOLE ' + [...new Set(errors)].slice(0, 2).join(' / '));
        if (runs > allowed) notes.push(`PROGRESS SHOWN ${runs} TIMES`);
        if (ms > slow) notes.push('SLOW');
        await judge?.({ notes, said, dialogs });
        record(label, detail, notes, ms);
        if (notes.length) await page.screenshot({ path: `${out}/${name.replace(/\W+/g, '-')}-${failures().length}.png` }).catch(() => {});
        return !notes.length;
      },
    };
    if (town) {
      await page.evaluate(makeTown);
      await page.keyboard.press('Escape');
    }
    await Promise.race([body(journey), new Promise(resolve => (timer = setTimeout(resolve, Math.max(1000, journey.timeLeft()), 'late')))]).then(end => end === 'late' && record('time', '', ['TIME UP']));
  } catch (error) {
    record('journey', '', ['STOPPED ' + error.message.slice(0, 400)]);
  } finally {
    clearTimeout(timer);
    await context.close();
  }
  return { name, steps, failures: failures().length };
}

/** In the page: what it says to the person, and how many times its progress card appears. */
function watchPage() {
  window.__said = [];
  const toast = document.querySelector('#toast'),
    card = document.querySelector('#progress-card');
  new MutationObserver(() => {
    const text = toast.innerText?.trim().replace(/\s+/g, ' ');
    if (text) window.__said.push((toast.dataset.error === 'true' ? '!! ' : '') + text);
  }).observe(toast, { childList: true, attributes: true, attributeFilter: ['data-error'] });
  const seen = (window.__card = { runs: 0 });
  let shown = false;
  setInterval(() => {
    const now = !card.hidden && card.getClientRects().length > 0 && +getComputedStyle(card).opacity > 0.4;
    if (now && !shown) seen.runs++;
    shown = now;
  }, 30);
}

async function makeTown() {
  const main = { key: 'main', name: '', population: 1200, culture: 'european-organic', siteType: 'auto', sitePrefs: {} };
  await window.__v2Test.runRegion({ extent: 3000, options: { population: main.population, culture: main.culture, seed: 'pal', mapSize: 3000 }, region: { autoBuildPopulation: 0, placement: { mode: 'list', list: [main] } }, places: 'main' });
  await window.__v2Test.settled({ timeout: 90000 });
}

function readFacts() {
  const world = window.__v2Test.world(),
    places = world?.settlements ?? [],
    display = window.__v2Test.display();
  return {
    size: world?.mapSize ?? 0,
    places: places.length,
    built: places.filter(place => place.urban).length,
    cultures: [...new Set(places.map(place => place.urban?.config?.culture ?? place.culture))],
    houses: places.reduce((sum, place) => sum + (place.urban?.buildings?.length ?? 0), 0),
    roads: world?.roads?.length ?? 0,
    tool: document.querySelector('[data-beta-tool][aria-pressed="true"]')?.dataset.betaTool,
    tilt: +(window.__v2Test.getView().pitch ?? 0).toFixed(2),
    display: display.live,
  };
}

function markControls(selector) {
  document.querySelectorAll('[data-journey]').forEach(node => delete node.dataset.journey);
  return (
    [...document.querySelectorAll(selector)]
      // What a folded part holds still has a size: the browser says whether it is seen.
      .filter(node => node.getClientRects().length && node.checkVisibility() && !node.closest('[hidden]'))
      .map((node, mark) => {
        node.dataset.journey = mark;
        const row = node.closest('.bt-row, label, .field, .control-row, .v2-field')?.innerText?.trim().split('\n')[0],
          own = /^(BUTTON|SUMMARY)$/.test(node.tagName) && (node.innerText.trim() || node.getAttribute('aria-label') || node.title);
        return { mark, tag: node.tagName, type: node.type, off: !!node.disabled || !!node.closest('[inert]'), name: (own || row || node.getAttribute('aria-label') || node.id || '?').replace(/\s+/g, ' ').slice(0, 50) };
      })
  );
}

/** Hash of every part of the map and of its first town, numbers rounded to 2 cm. */
function keepWorld({ label, against }) {
  const hash = root => {
    let sum = 0x811c9dc5,
      count = 0;
    const seen = new Set(),
      add = value => {
        sum = Math.imul(sum ^ value, 16777619) >>> 0;
        count++;
      };
    const walk = (value, depth) => {
      if (value === null || value === undefined) return add(7);
      if (typeof value === 'number') return add(Math.round(value * 50) | 0);
      if (typeof value === 'boolean') return add(value ? 1 : 2);
      if (typeof value === 'string') return [...value].forEach(char => add(char.codePointAt(0)));
      if (typeof value !== 'object' || seen.has(value) || depth > 12 || count > 3e6) return;
      seen.add(value);
      if (ArrayBuffer.isView(value)) for (let i = 0, stride = Math.max(1, value.length >> 16); i < value.length; i += stride) add(Math.round(value[i] * 50) | 0);
      else if (value instanceof Map || value instanceof Set || Array.isArray(value)) for (const item of value) walk(item, depth + 1);
      else
        for (const key of Object.keys(value))
          if (value[key] !== undefined) {
            walk(key, depth + 1);
            walk(value[key], depth + 1);
          }
    };
    walk(root, 0);
    return `${sum}:${count}`;
  };
  const world = window.__v2Test.world(),
    urban = world.settlements?.[0]?.urban ?? world.urban ?? {},
    parts = {};
  for (const key of Object.keys(world)) if (!/timing|stats|perf|debug|source$/i.test(key)) parts['map.' + key] = hash(world[key]);
  for (const key of Object.keys(urban)) parts['town.' + key] = hash(urban[key]);
  const kept = (window.__keptWorlds ??= {}),
    old = kept[against] ?? parts;
  kept[label] = parts;
  return [...new Set([...Object.keys(old), ...Object.keys(parts)])].filter(key => old[key] !== parts[key]);
}
