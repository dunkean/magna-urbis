// Generate the sheet's saved decor and town in V2 and capture the requested views.
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hideOverlays } from './shot-frame.mjs';
import { openV2, require4090, settleV2 } from '../v2_browser_driver.mjs';

export const V2_BASE = () => process.env.V2_BASE ?? 'http://127.0.0.1:5191';
const DECORS = fileURLToPath(new URL('../../decors/', import.meta.url));

// Hides the V2 chrome so that the map area alone is shot (same rules as scripts/render_board.mjs).
export const V2_MAP_ONLY_CSS = `html,body,#app{width:100%!important;height:100%!important;overflow:hidden!important}.app-header,.workbench-bar,#sidebar,.mobile-toggle,.map-topbar,.map-bottom,.map-compass,.map-tools,.map-hint,.inspector-mode,.places-panel,.inspector,.toast,.hint,.legend-strip,.progress-card,.city3d-bar,.city3d-info,.city3d-help{visibility:hidden!important;pointer-events:none!important}.workspace{display:block!important;position:fixed!important;inset:0!important;height:100vh!important}.map-area{position:absolute!important;inset:0!important;width:100%!important;height:100%!important}.city3d{position:absolute!important;inset:0!important}`;

/**
 * Shoots every view of one row on the V2. `ctx` carries what run.mjs knows: p, id, r (report row, mutated), culture, OUT, T,
 * VIEWS_2D, VIEWS_3D, FLAT3D, TOWN, CAMPS, UTILITY, FORMS, family, state, OPTS, PARAMS, REGEN, placement {auto, site},
 * environment, watchView, helpers (mark, sleep).
 */
export async function shootV2(ctx) {
  const { p, id, r, culture, OUT, T, VIEWS_2D, VIEWS_3D, environment, mark, sleep, CAMPS, UTILITY, FORMS, family, state, OPTS, PARAMS, REGEN, placement, watchView } = ctx;
  const raw = gunzipSync(readFileSync(resolve(DECORS, `${r.map}.decor`)));
  const meta = JSON.parse(raw.subarray(12, 12 + raw.readUInt32LE(8))).meta;
  const seed = process.env.SEED ?? meta.seed;
  await openV2(p, V2_BASE(), { quality: 'full', source: 'procedural', profile: 'local', localServer: `http://127.0.0.1:${p.engine ?? 8791}` });
  r.renderer = await require4090(p);
  r.timings.readyMs = Date.now() - ctx.t0;
  mark('ready');
  await p.waitForLoadState('load', { timeout: 120000 }); // the test hook is ready before the document's own load event
  p.navs = 0;
  const bounded = (promise, ms, what) => {
    let timer;
    return Promise.race([
      promise,
      new Promise((_, rej) => {
        timer = setTimeout(() => rej(new Error(`${what} exceeded ${ms / 1000} s`)), ms);
      }),
    ]).finally(() => clearTimeout(timer));
  };
  // Programme intent (utility rows): an activity template, or an isolated establishment; condition state (ruins row); footprint family (formes).
  const programme = UTILITY ? (family.startsWith('isolated-') ? { intent: family } : { intent: 'activity', template: family }) : undefined;
  const fortification = FORMS && !['circle', 'rectangle', 'polygon', 'composite'].includes(family) ? 'none' : undefined; // organic forms read only without a wall
  const request = {
    decor: r.map,
    culture,
    population: Number(r.scale),
    seed,
    autoPosition: placement.auto,
    site: placement.site,
    options: OPTS,
    params: PARAMS,
    programme,
    state,
    footprint: FORMS ? family : undefined,
    fortification,
    // V7_ARCHITECTURE=detailed: native detailed houses (houses crate) instead of the city volumes.
    ...(process.env.V7_ARCHITECTURE ? { architecture: process.env.V7_ARCHITECTURE } : {}),
  };
  r.v2 = { seed, decor: r.map, request: { ...request, decor: undefined } };
  const prepared = await p.evaluate(req => window.__v2Test.prepare(req), request);
  mark('prepared');
  // MU3 generation code of this town, pasted in the V2 Share dialog to generate it again (the review page copies it).
  r.v2.code = await p
    .evaluate(() => window.__v2Test.code?.())
    .catch(e => {
      r.codeError = e.message;
    });
  r.edgeMargin = prepared.edgeMargin;
  r.parameters = { ...PARAMS };
  r.options = prepared.options;
  r.optionStates = OPTS.map(key => ({ key, checked: prepared.options.includes(key) }));
  if (state) r.state = state;
  if (UTILITY) r.template = family;
  if (FORMS) r.family = family;
  await bounded(
    p.evaluate(() => window.__v2Test.run()),
    T,
    'V2 chain',
  );
  mark('chain');
  const settle = () => settleV2(p);
  const coreFrame = VIEWS_3D.length && VIEWS_2D.includes('2d-core');
  let summary;
  // Isolation guard: the shot must show the site placed above (no reload, no drift).
  const guard = async when => {
    if (p.navs) throw new Error(`Page navigated ${p.navs}x after load (HMR/reload) ${when}`);
    const pinned = summary.town;
    const now = (await p.evaluate(() => window.__v2Test.summary())).town;
    r.guard = { when, x: now?.x, y: now?.y };
    if (pinned && (!now || now.x !== pinned.x || now.y !== pinned.y)) throw new Error(`Site drifted ${when}: expected ${pinned.x},${pinned.y}, got ${now?.x},${now?.y}`);
  };
  // The whole-town frame gives the 3D camera its target even when that view is not shot (ONLY_VIEWS).
  if (
    !(await watchView(
      p,
      id,
      '2d-frame',
      r,
      async () => {
        await p.addStyleTag({ content: V2_MAP_ONLY_CSS });
        summary = await p.evaluate(() => window.__v2Test.summary());
        await guard('before-2d');
        (r.views ??= {})['2d'] = await p.evaluate(() => window.__v2Test.view('2d'));
        if (!coreFrame) await guard('after-2d');
      },
      '.map-area',
    ))
  )
    return;
  const town = summary.town;
  r.count = town?.buildings ?? 0;
  r.countSource = 'v2.summary';
  // Site checks, as the bench reads them from its score panel and probe.
  const scores = town?.scores;
  r.site = town
    ? {
        x: String(Math.round(town.x)),
        y: String(Math.round(town.y)),
        siteType: town.archetype,
        requested: placement.auto ? placement.site : 'decor position',
        score: scores ? Object.fromEntries(Object.entries(scores).map(([k, v]) => [k, typeof v === 'number' ? Math.round(v * 1000) / 1000 : v])) : undefined,
      }
    : undefined;
  r.waterM = Number.isFinite(scores?.waterDistance) ? Math.round(scores.waterDistance) : NaN;
  r.radius = town ? Math.round(town.radius) : NaN;
  r.shore = { ...summary.shore, ...(summary.focus ? { centreMoved: [Math.round(summary.focus.x), Math.round(summary.focus.y)], framed: 'yard' } : {}) };
  if (UTILITY) r.notSingle = town?.layoutArchetype !== 'single';
  if (!(r.count > 0)) throw new Error('No buildings at shot (v2.summary)');
  const setRender = async style => {
    const night = style.endsWith('-night'),
      preset = night ? style.slice(0, -6) : style;
    await p.evaluate(
      ([value, nightOn, season]) => {
        const fire = (el, ...types) => types.forEach(t => el.dispatchEvent(new Event(t, { bubbles: true })));
        const select = document.querySelector('#map-style');
        if (!select || ![...select.options].some(o => o.value === value && !o.disabled)) throw new Error(`Composition preset unavailable: ${value}`);
        select.value = value;
        fire(select, 'change');
        // Sheets carry no labels: a preset turns them back on.
        const labels = document.querySelector('input[data-setting-path="appearance.composition.text.visible"]');
        if (!labels) throw new Error('Composition labels control unavailable');
        if (labels.checked) {
          labels.checked = false;
          fire(labels, 'input', 'change');
        }
        // Regeneration: the row's season (0 winter, .25 spring, .5 summer, .75 autumn), after the preset that rewrites the recipe.
        if (season !== null) {
          const input = document.querySelector('input[data-setting-path="appearance.composition.effects.season"]');
          if (!input) throw new Error('Composition season control unavailable');
          if (Number(input.value) !== season) {
            input.value = String(season);
            fire(input, 'input', 'change');
          }
        }
        const ambience = document.querySelector('select[data-setting-path="appearance.composition.effects.ambience"]');
        if (ambience) {
          const want = nightOn ? 'night' : 'day';
          if (ambience.value !== want) {
            ambience.value = want;
            fire(ambience, 'input', 'change');
          }
        } else if (nightOn) throw new Error('Composition ambience control unavailable');
      },
      [preset, night, REGEN ? REGEN.season : null],
    );
    await settle();
  };
  // After a lost GL context the page shows a lighter flat map: no shot of it is kept.
  let lost = false;
  p.on('console', m => {
    if (/context lost|CONTEXT_LOST/i.test(m.text())) lost = true;
  });
  const shot = async path => {
    if (lost) throw new Error('GL context lost');
    const hidden = await p.evaluate(hideOverlays, '.map-area');
    if (hidden.length) r.hiddenUi = [...new Set([...(r.hiddenUi ?? []), ...hidden])];
    r.frame = await settle();
    if (lost) throw new Error('GL context lost');
    await p.locator('.map-area').screenshot({ path, timeout: 300000 });
  };
  if (
    coreFrame &&
    !(await watchView(
      p,
      id,
      '2d-core-frame',
      r,
      async () => {
        r.views['2d-core'] = await p.evaluate(() => window.__v2Test.view('2d-core'));
        await guard('after-2d');
      },
      '.map-area',
    ))
  )
    return;
  // The 3D views are the tilted map itself: its camera is set below (no 3D button since the single camera).
  // Look towards the inside of the map (yaw 0 looks north), as the bench does; utility rows aim at their yard.
  // The 3D target is the centre of the built area, as framed by the 2D view (the town's own centre can lie far from it: a harbour
  // town's centre sits on the shore or a cliff foot, its houses spread on the plateau above, so the camera looked at bare slope).
  const framed = r.views?.['2d'],
    builtCentre = !CAMPS && Number.isFinite(framed?.cx) && Number.isFinite(framed?.cy) ? { x: framed.cx, y: framed.cy } : undefined;
  let viewportH, home;
  const scaleAt = distance => viewportH / (0.83 * distance);
  const tilt = (distance, elevation) => ({ scale: scaleAt(distance), pitch: Math.PI / 2 - elevation, navigation: 'orbit' });
  const centre = summary.focus ?? builtCentre ?? { x: town.x, y: town.y };
  // The close-up of a town aims at the dense core framed by the 2d-core view: the whole-town frame centres on walls or fields when faubourgs spread to one side.
  const coreView = r.views?.['2d-core'],
    coreAt = ctx.TOWN && Number.isFinite(coreView?.cx) && Number.isFinite(coreView?.cy) ? { x: coreView.cx, y: coreView.cy } : {};
  for (const [k, v] of VIEWS_3D.entries()) {
    // A stuck view leaves its stack, a CPU profile and a last frame under the shared VIEW_MS watchdog.
    const done = await watchView(
      p,
      id,
      v,
      r,
      async () => {
        if (k === 0) {
          viewportH = await p.evaluate(() => document.querySelector('#map').clientHeight);
          home = await p.evaluate(at0 => {
            const k = window.__v2Test.camera3d(),
              at = { ...k, x: at0.x, y: at0.y },
              width = window.__v2Test.summary().mapSize;
            const dx = width / 2 - at.x,
              dy = width / 2 - at.y;
            return Math.hypot(dx, dy) > 200 ? { ...at, yaw: Math.atan2(-dx, -dy) } : at;
          }, centre);
          if (ctx.FLAT3D) {
            await p.evaluate(() => window.__v2Test.view('2d'));
            await sleep(2000);
          }
        }
        const s2d = r.views?.['2d']?.scale ?? scaleAt(3000);
        const near = process.env.ONLY_VIEWS ? v !== '3d' && v !== '3d-flat' : k > 0;
        const camera = CAMPS
          ? near
            ? { ...home, ...tilt(summary.campRadius * 0.9, 0.6) }
            : { ...home, ...tilt(summary.campRadius * 2.1, 0.8) }
          : UTILITY
            ? { ...home, ...tilt(near ? 75 : 160, near ? 0.5 : 0.72) }
            : near
              ? { ...home, ...coreAt, ...tilt(ctx.TOWN ? 520 : 160, 0.55) }
              : { ...home, scale: Math.max(s2d * 1.8, scaleAt(ctx.TOWN ? 1300 : 420)), pitch: Math.PI / 2 - 0.72, navigation: 'orbit' };
        // The style changes on the flat map, then the map tilts: a style change while tilted loses the GL context (headless Vulkan).
        await p.evaluate(c => window.__v2Test.setCamera3d({ ...c, pitch: 0, scale: Math.min(c.scale, 1) }), camera);
        await setRender(r.renders[v]);
        await p.evaluate(c => window.__v2Test.setCamera3d(c), camera);
        await settle();
        const pitch = await p.evaluate(() => window.__v2Test.camera3d().pitch);
        if (lost || !(pitch > 0.3)) throw new Error(`Tilt refused (pitch ${pitch}, GL context ${lost ? 'lost' : 'kept'})`);
        await shot(`${OUT}${id}-${v}.png`);
        if (lost) throw new Error('GL context lost');
        mark(`shot ${v} ${r.renders[v]}`);
      },
      '.map-area',
    );
    if (!done) {
      r.skipped3d = VIEWS_3D.slice(k + 1);
      r.skipped2d = VIEWS_2D;
      return;
    }
  }
  // The flat views come last: their style changes may cost the GL context.
  for (const [k, v] of VIEWS_2D.entries()) {
    const done = await watchView(
      p,
      id,
      v,
      r,
      async () => {
        if (k === 0) await p.evaluate(() => window.__v2Test.setCamera3d({ pitch: 0, yaw: 0 }));
        const render = r.renders[v];
        await setRender(render);
        r.views[v] = await p.evaluate(kind => window.__v2Test.view(kind), v);
        await shot(`${OUT}${id}-${v}.png`);
        mark(`shot ${v} ${render}`);
      },
      '.map-area',
    );
    if (!done) {
      r.skipped2d = VIEWS_2D.slice(k + 1);
      return;
    }
  }
}
