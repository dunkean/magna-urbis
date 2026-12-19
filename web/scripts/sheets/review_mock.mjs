/**
 * Check the Debug grid artifact review page against a mock artifact db in headless Chrome.
 *
 *   node web/scripts/sheets/review_mock.mjs [artifact-dir]   (default web/out/debug-grid-smoke/artifact)
 *
 * The mock implements claude.use('db') (resolved late), collection/where/onSnapshot, doc get/set/update/delete,
 * 300 ms write latency, and lets the test push stale echoes while the user types. Chrome runs headless with
 * the GPU disabled (software only), one page, closed in finally.
 */
import { chromium } from 'playwright';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const dir = resolve(process.argv[2] ?? 'web/out/debug-grid-smoke/artifact');
const url = pathToFileURL(resolve(dir, 'index.html')).href;

// Runs in the page before its scripts. `mode` 'null' resolves the namespace to null (signed out).
function installMock({ mode, seed }) {
  const docs = new Map(Object.entries(seed));
  const listeners = new Set();
  const flight = new Map();
  const log = { writes: [], maxInFlight: 0 };
  const freeze = (id, body) => ({ id, exists: body != null, data: () => (body == null ? undefined : structuredClone(body)), metadata: { fromCache: false, hasPendingWrites: false } });
  const matches = (filters, body) => body && filters.every(([field, op, value]) => op === '==' && body[field] === value);
  function deliver(listener, changes) {
    const docsNow = [...docs].filter(([, body]) => matches(listener.filters, body)).map(([id, body]) => freeze(id, body));
    const relevant = changes.filter(change => matches(listener.filters, change.body) || listener.seen.has(change.id));
    if (!relevant.length && !listener.first) return;
    const list = listener.first
      ? docsNow.map(doc => ({ type: 'added', doc }))
      : relevant.map(change => ({ type: change.body == null || !matches(listener.filters, change.body) ? 'removed' : listener.seen.has(change.id) ? 'modified' : 'added', doc: freeze(change.id, change.body ?? docs.get(change.id)) }));
    listener.first = false;
    for (const change of list) change.type === 'removed' ? listener.seen.delete(change.doc.id) : listener.seen.add(change.doc.id);
    listener.next({ docs: docsNow, size: docsNow.length, empty: !docsNow.length, docChanges: () => list, metadata: { fromCache: false, hasPendingWrites: false } });
  }
  const broadcast = changes => listeners.forEach(listener => deliver(listener, changes));
  function query(path, filters) {
    return {
      where: (field, op, value) => query(path, [...filters, [field, op, value]]),
      onSnapshot(next) {
        const listener = { filters, next, first: true, seen: new Set() };
        listeners.add(listener);
        setTimeout(() => deliver(listener, []), 80);
        return () => listeners.delete(listener);
      },
      doc: id => ref(id),
    };
  }
  function ref(id) {
    const write = async body => {
      const count = (flight.get(id) || 0) + 1;
      flight.set(id, count);
      log.maxInFlight = Math.max(log.maxInFlight, count);
      log.writes.push({ id, body: structuredClone(body) });
      await new Promise(done => setTimeout(done, 300));
      flight.set(id, flight.get(id) - 1);
    };
    return {
      id,
      get: async () => freeze(id, docs.get(id)),
      async set(body) {
        await write(body);
        docs.set(id, structuredClone(body));
        broadcast([{ id, body: docs.get(id) }]);
      },
      async update(body) {
        if (!docs.has(id)) throw { code: 'invalid_argument', message: 'missing' };
        await write(body);
        docs.set(id, { ...docs.get(id), ...structuredClone(body) });
        broadcast([{ id, body: docs.get(id) }]);
      },
      async delete() {
        docs.delete(id);
        broadcast([{ id, body: null }]);
      },
    };
  }
  const db = Object.freeze({ collection: path => Object.assign(query(path, []), { path }), doc: path => ref(path.split('/')[1]) });
  window.__mock = {
    log,
    docs,
    // Deliver a body to the listeners without storing it (a stale or out-of-order echo).
    echo: (id, body) => broadcast([{ id, body }]),
    // Another viewer writes a doc.
    remote: (id, body) => (docs.set(id, body), broadcast([{ id, body }])),
  };
  window.claude = { use: name => new Promise(done => setTimeout(() => done(name === 'db' && mode !== 'null' ? db : null), 300)) };
}

const ROUND = 'v7-20261219';
const id = view => `${ROUND}__european-organic__${view}`;
const seed = { [id('coast-close-2d')]: { round: ROUND, culture: 'european-organic', view: 'coast-close-2d', status: 'fix', comment: 'seeded <b>comment</b>', at: 1 } };
const checks = [];
const check = (name, ok, detail = '') => {
  checks.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
};

const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--disable-gpu', '--use-angle=swiftshader'], env: { ...process.env, VK_LOADER_DEVICE_ID_FILTER: '0x2684' } });
try {
  const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
  const errors = [];
  page.on('pageerror', error => errors.push(String(error)));
  page.on('console', message => message.type() === 'error' && errors.push(message.text()));
  await page.addInitScript(installMock, { mode: 'db', seed });
  await page.goto(url);
  const tile = view => page.locator(`figure[data-id="european-organic__${view}"]`);
  await page.waitForFunction(() => document.querySelector('#sync').textContent === 'Reviews synced');

  check('seeded review shown', (await tile('coast-close-2d').locator('.badge').textContent()) === 'à corriger' && (await tile('coast-close-2d').locator('textarea').inputValue()) === 'seeded <b>comment</b>');
  check('db text stays text', (await tile('coast-close-2d').locator('b').count()) === 0);
  check('counts', (await page.textContent('#review-counts')) === '3 à vérifier · 0 OK · 1 à corriger', await page.textContent('#review-counts'));

  // Type in bursts: a debounce fires between bursts, its write is in flight while typing goes on, and stale
  // echoes (an empty doc, then an older partial text) arrive mid-typing.
  const area = tile('coast-far-2d').locator('textarea');
  await area.click();
  const parts = ['Coast reads too flat; ', 'harbour piers missing ', 'and the river mouth ', 'is cut by the wall.'];
  await page.keyboard.type(parts[0], { delay: 25 });
  await page.waitForTimeout(700);
  await page.keyboard.type(parts[1].slice(0, 8), { delay: 25 });
  await page.evaluate(docId => window.__mock.echo(docId, { round: 'v7-20261219', culture: 'european-organic', view: 'coast-far-2d', status: null, comment: '', at: 2 }), id('coast-far-2d'));
  await page.keyboard.type(parts[1].slice(8), { delay: 25 });
  await page.waitForTimeout(650);
  await page.keyboard.type(parts[2], { delay: 25 });
  await page.evaluate(docId => window.__mock.echo(docId, { round: 'v7-20261219', culture: 'european-organic', view: 'coast-far-2d', status: null, comment: 'Coast reads', at: 3 }), id('coast-far-2d'));
  await page.keyboard.type(parts[3], { delay: 25 });
  const typed = parts.join('');
  check('no keystroke lost while typing', (await area.inputValue()) === typed, JSON.stringify(await area.inputValue()));
  await page.locator('h1').click();
  await page.waitForTimeout(1200);
  const stored = await page.evaluate(docId => window.__mock.docs.get(docId), id('coast-far-2d'));
  check('final comment saved', stored?.comment === typed, JSON.stringify(stored?.comment));
  check('textarea intact after save', (await area.inputValue()) === typed);
  const log = await page.evaluate(() => window.__mock.log);
  check('one write in flight per doc', log.maxInFlight === 1, `max ${log.maxInFlight}, ${log.writes.length} writes`);

  // A stale echo after the save must not undo it, even unfocused.
  await page.evaluate(docId => window.__mock.echo(docId, { round: 'v7-20261219', culture: 'european-organic', view: 'coast-far-2d', status: null, comment: 'Coast reads', at: 5 }), id('coast-far-2d'));
  await page.waitForTimeout(100);
  check('stale echo ignored', (await area.inputValue()) === typed);

  // Marks: OK then à corriger, mutually exclusive.
  await tile('coast-far-2d').locator('input[name=ok]').check();
  await page.waitForTimeout(500);
  await tile('coast-far-2d').locator('input[name=fix]').check();
  await page.waitForTimeout(800);
  const marks = await page.evaluate(docId => window.__mock.docs.get(docId), id('coast-far-2d'));
  check('marks exclusive and saved', marks?.status === 'fix' && !(await tile('coast-far-2d').locator('input[name=ok]').isChecked()) && marks.comment === typed, JSON.stringify(marks));
  check('badge follows mark', (await tile('coast-far-2d').locator('.badge').textContent()) === 'à corriger');

  // Another viewer reviews a different view: patched in place.
  await page.evaluate(docId => window.__mock.remote(docId, { round: 'v7-20261219', culture: 'european-organic', view: 'coast-close-3d', status: 'ok', comment: 'fine from the phone', at: Date.now() + 1000 }), id('coast-close-3d'));
  await page.waitForTimeout(100);
  check('remote review patched', (await tile('coast-close-3d').locator('.badge').textContent()) === 'OK' && (await tile('coast-close-3d').locator('textarea').inputValue()) === 'fine from the phone');
  check('counts updated', (await page.textContent('#review-counts')) === '1 à vérifier · 1 OK · 2 à corriger', await page.textContent('#review-counts'));

  // Remote text never replaces the focused textarea.
  await tile('coast-close-3d').locator('textarea').click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' and more', { delay: 20 });
  await page.evaluate(docId => window.__mock.remote(docId, { round: 'v7-20261219', culture: 'european-organic', view: 'coast-close-3d', status: 'ok', comment: 'other device', at: Date.now() + 2000 }), id('coast-close-3d'));
  check('focused textarea kept', (await tile('coast-close-3d').locator('textarea').inputValue()) === 'fine from the phone and more');
  await page.locator('h1').click();
  await page.waitForTimeout(1000);

  // Filters: review state filter, then a reload restores it from the hash.
  await page.selectOption('select[name=review]', 'fix');
  const visible = await page.locator('figure:not([hidden])').count();
  check('filter à corriger', visible === 2, `${visible} visible`);
  // The mock store restarts from its seed on reload: one view is à corriger there.
  const before = page.url();
  await page.reload();
  await page.waitForFunction(() => document.querySelector('#sync').textContent === 'Reviews synced');
  check('filter restored after reload', (await page.inputValue('select[name=review]')) === 'fix' && (await page.locator('figure:not([hidden])').count()) === 1, `${before.split('#')[1]} -> ${await page.inputValue('select[name=review]')}`);
  check('no page errors (db)', errors.length === 0, errors.join(' | '));

  // Signed out: the namespace resolves null, the page stays read only without errors.
  const offline = await browser.newContext();
  try {
    const view = await offline.newPage();
    const offlineErrors = [];
    view.on('pageerror', error => offlineErrors.push(String(error)));
    view.on('console', message => message.type() === 'error' && offlineErrors.push(message.text()));
    await view.addInitScript(installMock, { mode: 'null', seed: {} });
    await view.goto(url);
    await view.waitForFunction(() => document.body.classList.contains('read-only'));
    check('read only without db', (await view.locator('textarea[readonly]').count()) === 4 && (await view.locator('input:disabled').count()) === 8, await view.textContent('#sync'));
    check('no page errors (null db)', offlineErrors.length === 0, offlineErrors.join(' | '));
  } finally {
    await offline.close();
  }
} finally {
  await browser.close();
}
const failed = checks.filter(ok => !ok).length;
console.log(failed ? `${failed} of ${checks.length} checks failed` : `All ${checks.length} checks passed`);
process.exitCode = failed ? 1 : 0;
