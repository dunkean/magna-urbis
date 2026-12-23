// The animated battlemap of a generated picture, in the real page: node scripts/battlemap_probe.mjs [--image out/battlemap/gpt.png]
//   [--out out/battlemap/probe] [--at 3490,2060] [--scale 6] [--no-loop] [--stitched]
// Prepares the battlemap at the framed view, places the picture on it, opens the viewer, saves the day frames at 0, 2 and 4 s,
// a night frame, the 8 s loop, the scene, and prints the frame times. The dev server is V2_BASE, the engine :8791.
import fs from 'node:fs';
import { capturePage, launchV2Chrome, requireCaptureGpu } from './v2_browser_driver.mjs';

const argv = process.argv.slice(2);
const arg = (name, fallback) => (argv.includes(`--${name}`) ? argv[argv.indexOf(`--${name}`) + 1] : fallback);
const out = arg('out', 'out/battlemap/probe'),
  image = arg('image', 'out/battlemap/gpt.png'),
  [x, y] = arg('at', '3490,2060').split(',').map(Number),
  scale = Number(arg('scale', '6')),
  viewport = { width: 1536, height: 1024 };
fs.mkdirSync(out, { recursive: true });
const browser = await launchV2Chrome({ backend: 'd3d11', viewport, locale: 'en-US' });
const problems = [];
try {
  const page = await capturePage(browser);
  page.on('pageerror', error => problems.push(String(error)));
  page.on('console', message => message.type() === 'error' && problems.push(message.text()));
  await page.goto(`${process.env.V2_BASE ?? 'http://127.0.0.1:5188'}/v2.html?test=1&lang=en&quality=full&profile=local&localServer=http://127.0.0.1:8791`, { waitUntil: 'domcontentloaded' });
  await requireCaptureGpu(page);
  await page.waitForFunction(() => window.__v2Test?.ready, null, { timeout: 60000 });
  await page.evaluate(() => window.__v2Test.runRegion({ extent: 6000, places: 'main', options: { seed: 'maquette-7', population: 5000 } }));
  // The map fills the window, so the framed view is exactly the one battlemap_capture.mjs saves.
  await page.addStyleTag({
    content:
      '#places-panel,.app-header,.workbench-bar,.sidebar,.glass,.map-compass,.map-bottom{display:none!important}.workspace{display:block!important;position:fixed!important;inset:0!important;height:100vh!important}.map-area{position:absolute!important;inset:0!important;height:100vh!important}',
  });
  await page.evaluate(c => window.__v2Test.setCamera3d({ ...window.__v2Test.camera3d(), ...c }), { x, y, scale, pitch: 0, yaw: 0 });
  await page.evaluate(() => window.__v2Test.settled({ timeout: 60000 }));
  const save = (name, data) => fs.writeFileSync(`${out}/${name}`, Buffer.from(data, 'base64'));
  await page.evaluate(async () => {
    window.__base64 = async blob => {
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let text = '';
      for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768));
      return btoa(text);
    };
    window.__battlemaps = await window.__v2Test.battlemaps();
  });
  const prepared = await page.evaluate(async () => {
    const from = performance.now(),
      item = await window.__battlemaps.prepare();
    return { item, ms: Math.round(performance.now() - from) };
  });
  if (!prepared.item) throw new Error(`No battlemap prepared: ${await page.evaluate(() => document.querySelector('#toast')?.textContent)}`);
  console.log('prepared', prepared.ms, 'ms', JSON.stringify(prepared.item.frame));
  const picture = fs.readFileSync(image).toString('base64');
  const twice = await page.evaluate(
    async ({ id, picture }) => {
      const file = await (await fetch(`data:image/png;base64,${picture}`)).blob(),
        first = await window.__battlemaps.addPicture(id, file),
        again = await window.__battlemaps.addPicture(id, file);
      return [first?.id, again?.id];
    },
    { id: prepared.item.id, picture },
  );
  console.log('imported twice', twice[0] === twice[1] && !!twice[0] ? 'one item' : JSON.stringify(twice));
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${out}/collection.png` });
  const facts = await page.evaluate(async id => {
    const from = performance.now(),
      viewer = (window.__viewer = await window.__battlemaps.open([id]));
    const db = await new Promise((resolve, reject) => {
      const open = indexedDB.open('magna-battlemaps', 1);
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    const read = key => new Promise(resolve => (db.transaction('parts').objectStore('parts').get(key).onsuccess = event => resolve(event.target.result)));
    window.__scene = await read(`scene/${id}`);
    return { ms: Math.round(performance.now() - from), chimneys: viewer.renderer.chimneys, scene: window.__scene, source: await window.__base64(await read(`source/${id}`)) };
  }, prepared.item.id);
  save('source.png', facts.source);
  fs.writeFileSync(`${out}/scene.json`, JSON.stringify(facts.scene));
  const { rivers, waters, crowns, buildings, lights, boats } = facts.scene;
  console.log(
    'opened',
    facts.ms,
    'ms;',
    JSON.stringify({ rivers: rivers.length, waters: waters.length, crowns: crowns.length, buildings: buildings.length, lights: lights.length, boats: boats.length, chimneys: facts.chimneys.length, sceneKB: Math.round(JSON.stringify(facts.scene).length / 1024) }),
  );
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${out}/viewer.png` });
  for (const [name, time, night] of [
    ['day-0', 0, 0],
    ['day-2', 2, 0],
    ['day-4', 4, 0],
    ['birds', 15, 0],
    ['dusk', 4, 0.5],
    ['night', 4, 1],
  ])
    save(
      `${name}.png`,
      await page.evaluate(
        async ({ time, night }) => {
          window.__viewer.state.night = night;
          return window.__base64(await window.__viewer.still(time));
        },
        { time, night },
      ),
    );
  // The exported loop on the renderer itself, without the codec: mean difference (0..255) of a step across the seam and of one inside.
  const seam = await page.evaluate(async () => {
    const { state, still } = window.__viewer,
      live = state.loop;
    Object.assign(state, { loop: 8, night: 0 });
    const pixels = async time => {
      const image = await createImageBitmap(await still(time)),
        context = new OffscreenCanvas(image.width, image.height).getContext('2d');
      context.drawImage(image, 0, 0);
      return context.getImageData(0, 0, image.width, image.height).data;
    };
    const [first, second, last, end] = [await pixels(0), await pixels(1 / 30), await pixels(8 - 1 / 30), await pixels(8)];
    state.loop = live;
    const apart = (a, b) => (a.reduce((sum, v, i) => sum + Math.abs(v - b[i]), 0) / a.length).toFixed(3);
    return { inside: apart(first, second), across: apart(last, first), wholeLoop: apart(end, first) };
  });
  console.log('loop seam', JSON.stringify(seam));
  // GPU included: each frame is read back before the next.
  const times = await page.evaluate(() => {
    const { renderer, state } = window.__viewer,
      { gl, canvas, bounds } = renderer,
      pixel = new Uint8Array(4);
    Object.assign(canvas, { width: 1536, height: 1024 });
    const measure = night => {
      const list = [];
      for (let i = 0; i < 120; i++) {
        const from = performance.now();
        renderer.draw({ ...state, night, time: i / 60, view: bounds });
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
        list.push(performance.now() - from);
      }
      return list.sort((a, b) => a - b)[60].toFixed(2);
    };
    return { day: measure(0), night: measure(1) };
  });
  console.log('median frame at 1536x1024 (ms)', JSON.stringify(times));
  if (!argv.includes('--no-loop')) {
    save(
      'loop.webm',
      await page.evaluate(async () => {
        window.__viewer.state.night = 0;
        return window.__base64(await window.__viewer.loop());
      }),
    );
    console.log('loop', Math.round(fs.statSync(`${out}/loop.webm`).size / 1024), 'KB');
  }
  await page.evaluate(() => window.__viewer.close());
  // Two neighbours sharing 16 m, on the app's own render (no picture was painted for the second): a check of the stitching.
  if (argv.includes('--stitched')) {
    const { width } = prepared.item.frame;
    const ids = [];
    for (const cx of [x, x + width - 16]) {
      await page.evaluate(c => window.__v2Test.setCamera3d({ ...window.__v2Test.camera3d(), ...c }), { x: cx, y, scale, pitch: 0, yaw: 0 });
      await page.evaluate(() => window.__v2Test.settled({ timeout: 60000 }));
      ids.push(
        await page.evaluate(async () => {
          const item = await window.__battlemaps.prepare(),
            open = indexedDB.open('magna-battlemaps', 1);
          const db = await new Promise(resolve => (open.onsuccess = () => resolve(open.result)));
          const source = await new Promise(resolve => (db.transaction('parts').objectStore('parts').get(`source/${item.id}`).onsuccess = event => resolve(event.target.result)));
          return (await window.__battlemaps.addPicture(item.id, source)).id;
        }),
      );
    }
    const facts = await page.evaluate(async ids => {
      window.__viewer = await window.__battlemaps.open(ids);
      return window.__viewer.renderer.bounds;
    }, ids);
    console.log('stitched', JSON.stringify(facts));
    save('stitched.png', await page.evaluate(async () => window.__base64(await window.__viewer.still(4))));
    await page.evaluate(() => window.__viewer.close());
  }
} finally {
  if (problems.length) console.log('page errors', problems.slice(0, 5));
  await browser.close();
}
