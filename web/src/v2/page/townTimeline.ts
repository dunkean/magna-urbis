import type { Point } from '../../../../rust/bridge/urban';
import { cityReachedPopulation, populationText } from '../../render/cityPopulation';
import type { PageState } from './contract';
import { clearTownGrowth, setTownGrowth } from '../townGrowth';
import type { World } from '../../gen/types';
import { bboxOf, pointInRing } from '../../gen/geo/poly';
import { GridIndex } from '../../gen/geo/spatial';
import { townUrban } from '../edits';
import { numberLocale, registerMessages, setText, translate } from '../i18n';
import { nativeCityRecords } from '../nativeProducts';
import { timelinePosition, timelineSteps, visitRoofs } from '../townTimeline';
import './townTimeline.css';

registerMessages({
  'Show on map': { en: 'Show on map', fr: 'Afficher sur la carte' },
  'Back to plan': { en: 'Back to plan', fr: 'Retour au plan' },
  'Computing stage…': { en: 'Computing stage…', fr: 'Calcul de l’étape…' },
  'Restoring map…': { en: 'Restoring map…', fr: 'Retour à la carte…' },
  'Reconstructed stage': { en: 'Reconstructed stage', fr: 'Étape reconstituée' },
  'Read-only map': { en: 'Read-only map', fr: 'Carte en lecture seule' },
  'Map unavailable while generating.': { en: 'Map unavailable while generating.', fr: 'Carte indisponible pendant la génération.' },
  'Explore growth': { en: 'Explore growth', fr: 'Parcourir la croissance' },
  'Estimated preview': { en: 'Estimated preview', fr: 'Aperçu estimé' },
  'Generated stage': { en: 'Generated stage', fr: 'Étape générée' },
  'Plan only': { en: 'Plan only', fr: 'Plan sans bâtiments' },
  'Target population': { en: 'Target population', fr: 'Population visée' },
  'Growth plan': { en: 'Growth plan', fr: 'Plan de croissance' },
  'Fit town': { en: 'Fit town', fr: 'Cadrer la ville' },
  'Between stages, the order in which buildings and streets appear is estimated.': { en: 'Between stages, the order in which buildings and streets appear is estimated.', fr: 'Entre les étapes, l’ordre d’apparition des bâtiments et des rues est estimé.' },
});

function button(parent: HTMLElement, label: string, run: () => void) {
  const b = document.createElement('button');
  b.type = 'button';
  setText(b, label);
  b.onclick = run;
  parent.append(b);
  return b;
}

function path(rings: Point[][], closed = true) {
  const result = new Path2D();
  for (const ring of rings) {
    if (!ring.length) continue;
    result.moveTo(ring[0].x, ring[0].y);
    for (let i = 1; i < ring.length; i++) result.lineTo(ring[i].x, ring[i].y);
    if (closed) result.closePath();
  }
  return result;
}

/** Separate read-only plan. Scrubbing never swaps the editor world, triggers
 * generation, mutates a selection or changes the camera of the working map. */
export function mountTimelineButton(parent: HTMLElement, state: PageState, world: World, key: string, name: string) {
  const snapshot = nativeCityRecords(world)?.[key];
  const source = snapshot?.growthSource,
    layout = snapshot?.layouts[0];
  const urban = townUrban(world, key);
  if (!source || !layout || !urban || !layout.structure?.growth || urban.population <= source.from) return;
  const open = button(parent, 'Explore growth', () => {
    const buildings = urban.buildings;
    const steps = timelineSteps(source, layout, urban.population);
    const dialog = document.createElement('dialog');
    dialog.className = 'town-timeline';
    dialog.setAttribute('aria-label', translate('Growth plan'));
    dialog.onkeydown = event => event.stopPropagation();
    const head = document.createElement('header');
    const title = document.createElement('strong');
    title.textContent = name;
    head.append(title);
    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-label', translate('Growth plan'));
    const ctx = canvas.getContext('2d')!;
    const controls = document.createElement('footer');
    const line = document.createElement('div'),
      label = document.createElement('label');
    const output = document.createElement('output'),
      status = document.createElement('span');
    const slider = document.createElement('input');
    slider.type = 'range';
    slider.id = label.htmlFor = 'town-history-slider';
    slider.min = String(steps[0].population);
    slider.max = String(urban.population);
    slider.value = slider.max;
    slider.step = '1';
    const ticks = document.createElement('datalist');
    ticks.id = 'town-history-stops';
    slider.setAttribute('list', ticks.id);
    for (const step of steps) ticks.append(new Option('', String(step.population)));
    setText(label, 'Target population');
    line.append(label, output, status);
    const stops = document.createElement('nav');
    const format = new Intl.NumberFormat(numberLocale());
    const links = steps.map(step =>
      button(stops, format.format(step.population), () => {
        slider.value = String(step.population);
        render();
      }),
    );
    const help = document.createElement('small');
    setText(help, 'Between stages, the order in which buildings and streets appear is estimated.');
    controls.append(line, slider, ticks, stops, help);
    dialog.append(head, canvas, controls);

    const { center } = layout;
    let left = center.x,
      right = left,
      top = center.y,
      bottom = top;
    const radius = (p: Point) => Math.hypot(p.x - center.x, p.y - center.y);
    const blocks = layout.blocks.map(({ shape }) => {
      for (const p of shape.outer) {
        left = Math.min(left, p.x);
        right = Math.max(right, p.x);
        top = Math.min(top, p.y);
        bottom = Math.max(bottom, p.y);
      }
      return { shape, poly: path([shape.outer, ...shape.holes]), distance: radius(shape.outer[0] ?? center) };
    });
    const streets = layout.streets.map(s => ({ line: path([s.path], false), width: Math.max(2, s.widths[0] ?? 3) }));
    const walls = (layout.enclosures ?? []).map(w => ({ line: path([w.path], false), gates: w.gates, towers: w.towers ?? [] }));
    const water = world.terrain.waterGeometry?.map(rings => path(rings));
    const rivers = water?.length ? [] : world.terrain.rivers.map(r => ({ line: path([r.path], false), width: r.width[Math.floor(r.width.length / 2)] ?? 2 }));
    // Prefix order matters for inheritance. Reveal only the extension in
    // geographical order, leaving both saved endpoints untouched.
    for (const [i, step] of steps.entries()) {
      const start = steps[i - 1]?.blocks ?? 0;
      const added = blocks.slice(start, step.blocks).sort((a, b) => a.distance - b.distance);
      for (let j = 0; j < added.length; j++) blocks[start + j] = added[j];
    }
    // Change the fabric a block at a time. Never show future houses on
    // land that has not yet been reached, including beyond the gates.
    const grid = new GridIndex<number>(80);
    for (const [i, { shape }] of blocks.entries()) {
      if (!shape.outer.length) continue;
      const { x0, y0, x1, y1 } = bboxOf(shape.outer);
      grid.insertBox(x0, y0, x1, y1, i);
    }
    const blockAt = (p: Point) => {
      let found = -1;
      grid.forEachIn(p.x, p.y, p.x, p.y, i => {
        const { outer, holes } = blocks[i].shape;
        if (found < 0 && pointInRing(outer, p) && !holes.some(r => pointInRing(r, p))) found = i;
      });
      return found;
    };

    // Build paths only for the two adjacent stages in view.
    const cache = new Map<number, ReturnType<typeof roofs>>();
    function roofs(index: number) {
      const items: { poly: Path2D; block: number }[] = [];
      const add = (rings: Point[][]) => {
        if (!rings[0]?.length) return;
        const { x0, y0, x1, y1 } = bboxOf(rings[0]);
        const block = blockAt({ x: (x0 + x1) / 2, y: (y0 + y1) / 2 });
        items.push({ poly: path(rings), block });
      };
      const data = steps[index].roofs;
      if (data) visitRoofs(data, add);
      else if (index === steps.length - 1) for (const b of buildings) add([b.poly, ...(b.courtyards ?? [])]);
      return items;
    }
    function houses(index: number) {
      let source = index;
      while (source < steps.length - 1 && !steps[source].roofs) source++;
      if (!cache.has(source)) cache.set(source, roofs(source));
      const items = cache.get(source)!;
      if (source === index) return items;
      // Older plans, or an origin generated up to quarters only. Sample
      // the later houses inside existing blocks and label this as estimated.
      const share = Math.min(1, ((steps[index].population / steps[source].population) * steps[source].blocks) / Math.max(1, steps[index].blocks));
      return items.filter(({ block }, i) => block >= 0 && block < steps[index].blocks && ((i + 1) * 0.61803398875) % 1 < share);
    }

    let zoom = 1,
      dx = 0,
      dy = 0,
      frame = 0;
    const fit = () => {
      zoom = 1;
      dx = dy = 0;
      render();
    };
    const scaleBy = (factor: number, x = 0, y = 0) => {
      const next = Math.min(20, Math.max(1, zoom * factor));
      dx = ((dx - x) * next) / zoom + x;
      dy = ((dy - y) * next) / zoom + y;
      zoom = next;
      if (zoom === 1) fit();
      else render();
    };
    button(head, '−', () => scaleBy(0.7)).ariaLabel = translate('Zoom out');
    button(head, '+', () => scaleBy(1.4)).ariaLabel = translate('Zoom in');
    button(head, 'Fit town', fit);
    const close = button(head, '×', () => void leave(true));
    close.ariaLabel = translate('Close');
    const map = button(line, 'Show on map', () => void show());
    map.id = 'town-history-map';
    const note = document.createElement('small');
    note.setAttribute('role', 'status');
    note.hidden = true;
    controls.append(note);
    const toolbar = document.createElement('div');
    toolbar.className = 'history-map-tools';
    const caption = document.createElement('strong');
    toolbar.append(caption);
    toolbar.hidden = true;
    dialog.append(toolbar);
    const viewer = state.client.viewer;
    let camera: ReturnType<typeof viewer.getView> | undefined;
    let running = false;
    function message(text: string) {
      note.hidden = !text;
      setText(note, text);
    }
    function lock(value: boolean) {
      running = value;
      dialog.setAttribute('aria-busy', String(value));
      dialog.querySelectorAll<HTMLButtonElement | HTMLInputElement>('input,button').forEach(element => (element.disabled = value));
    }
    async function restore() {
      if (!camera) return;
      await state.client.show(state.world ?? world, true);
      viewer.setView(camera);
      await state.client.displaySettled();
      camera = undefined;
    }
    async function leave(end: boolean) {
      if (running) return;
      if (camera) {
        lock(true);
        setText(caption, 'Restoring map…');
        try {
          await restore();
        } catch (error) {
          caption.textContent = String(error);
          return;
        } finally {
          lock(false);
        }
        toolbar.hidden = true;
        dialog.classList.remove('on-map');
        state.smallPlaces?.start();
        render();
        slider.focus();
      }
      if (end) dialog.close();
    }
    async function show() {
      if (running || camera) return;
      if (state.busy) return message('Map unavailable while generating.');
      const n = slider.valueAsNumber;
      const final = n === steps.at(-1)!.population;
      lock(true);
      message('Computing stage…');
      try {
        await state.smallPlaces?.stop();
        const base = state.pristine ?? state.world ?? world;
        let shown = state.world ?? world;
        if (!final) {
          const settings = structuredClone(state.settings);
          const origin = n >= source!.from ? source!.from : steps[0].population;
          clearTownGrowth(settings, key);
          settings.local[key] = { ...settings.local[key], population: n };
          if (n > origin) setTownGrowth(settings, key, { from: origin, target: n });
          shown = await state.client.run('town', settings, base, key, 'buildings', undefined, undefined, undefined, p => message(p.label), false, undefined, 'history');
        }
        const city = nativeCityRecords(shown)?.[key];
        const plan = city?.layouts[0];
        if (!city || !plan || plan.programme?.population !== n) throw new Error(translate('Map unavailable while generating.'));
        camera = { ...viewer.getView() };
        if (!final) await state.client.show(shown, true);
        const size = Math.min(state.canvas.clientWidth, state.canvas.clientHeight);
        const extent = plan.blocks.reduce((r, b) => b.shape.outer.reduce((r, p) => Math.max(r, radius(p)), r), 1);
        viewer.setView({ cx: plan.center.x, cy: plan.center.y, scale: (0.41 * size) / extent, pitch: camera.pitch, yaw: camera.yaw });
        await state.client.displaySettled();
        const reached = cityReachedPopulation(
          n,
          (city.programmePartitions ?? []).map(p => p.programme),
          city.scene,
        );
        caption.textContent = populationText(n, reached, { t: translate, locale: numberLocale() }) + ' · ' + translate(final ? 'Read-only map' : 'Reconstructed stage');
        toolbar.hidden = false;
        dialog.classList.add('on-map');
        message('');
      } catch (error) {
        message(String(error));
        await restore().catch(e => message(String(e)));
        state.smallPlaces?.start();
      } finally {
        lock(false);
        if (!toolbar.hidden) back.focus();
      }
    }
    function zoomMap(by: number) {
      const current = viewer.getView();
      viewer.setView({ ...current, scale: current.scale * by });
    }
    button(toolbar, '−', () => zoomMap(0.7)).ariaLabel = translate('Zoom out');
    button(toolbar, '+', () => zoomMap(1.4)).ariaLabel = translate('Zoom in');
    const back = button(toolbar, 'Back to plan', () => void leave(false));
    back.id = 'town-history-back';
    button(toolbar, '×', () => void leave(true)).ariaLabel = translate('Close');
    dialog.oncancel = e => {
      e.preventDefault();
      void leave(!camera);
    };
    dialog.onwheel = e => {
      if (toolbar.hidden || running) return;
      e.preventDefault();
      zoomMap(Math.exp(-e.deltaY * 0.0015));
    };
    dialog.onpointerdown = e => {
      if (e.target === dialog && !toolbar.hidden) dialog.setPointerCapture(e.pointerId);
    };
    dialog.onpointermove = e => {
      if (running || toolbar.hidden || !dialog.hasPointerCapture(e.pointerId)) return;
      const v = viewer.getView();
      const a = v.yaw ?? 0;
      const dx = (e.movementX * Math.cos(a) - e.movementY * Math.sin(a)) / v.scale;
      const dy = (e.movementX * Math.sin(a) + e.movementY * Math.cos(a)) / v.scale;
      viewer.setView({ ...v, cx: v.cx - dx, cy: v.cy - dy });
    };

    function render() {
      if (!frame) frame = requestAnimationFrame(draw);
    }
    function draw() {
      frame = 0;
      if (!toolbar.hidden) return;
      const n = slider.valueAsNumber;
      const { index, progress, stop, blocks: count, streets: ways, walls: circuits } = timelinePosition(steps, n);
      for (const id of cache.keys()) if (id < index - 1 || (id > index && steps[index].roofs)) cache.delete(id);
      const current = houses(index),
        previous = houses(index - 1);
      output.textContent = format.format(n);
      slider.setAttribute('aria-valuetext', output.textContent);
      const estimated = !stop || stop.estimated || (stop !== steps.at(-1) && !stop.roofs && buildings.length);
      setText(status, estimated ? 'Estimated preview' : (progress === 1 ? current : previous).length ? 'Generated stage' : 'Plan only');
      links.forEach((b, i) => b.setAttribute('aria-pressed', String(steps[i] === stop)));
      const w = canvas.clientWidth,
        h = canvas.clientHeight,
        ratio = Math.min(2, window.devicePixelRatio || 1);
      const scale = zoom * 0.88 * Math.min(w / Math.max(1, right - left), h / Math.max(1, bottom - top));
      if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
        canvas.width = Math.round(w * ratio);
        canvas.height = Math.round(h * ratio);
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.setTransform(ratio, 0, 0, ratio, (w / 2 + dx) * ratio, (h / 2 + dy) * ratio);
      ctx.scale(scale, scale);
      ctx.translate(-(left + right) / 2, -(top + bottom) / 2);
      ctx.lineJoin = ctx.lineCap = 'round';
      ctx.fillStyle = ctx.strokeStyle = '#81b8be';
      for (const poly of water ?? []) ctx.fill(poly, 'evenodd');
      for (const river of rivers) {
        ctx.lineWidth = river.width;
        ctx.stroke(river.line);
      }
      ctx.fillStyle = '#d5ba8e';
      ctx.lineWidth = 0.65;
      ctx.strokeStyle = '#987d59';
      for (let i = 0; i < count; i++) {
        ctx.fill(blocks[i].poly, 'evenodd');
        ctx.stroke(blocks[i].poly);
      }
      for (const border of [true, false]) {
        ctx.strokeStyle = border ? '#ae9570' : '#fff3cd';
        for (let i = 0; i < ways; i++) {
          ctx.lineWidth = streets[i].width + (border ? 1.4 : 0);
          ctx.stroke(streets[i].line);
        }
      }
      const inherited = steps[index - 1].blocks;
      const changed = Math.floor(progress * inherited);
      ctx.fillStyle = '#854730';
      if (progress < 1) for (const item of previous) if (!progress || item.block < 0 || item.block >= changed) ctx.fill(item.poly, 'evenodd');
      if (progress > 0) for (const item of current) if (progress === 1 || (item.block >= 0 && item.block < changed) || (item.block >= inherited && item.block < count)) ctx.fill(item.poly, 'evenodd');
      for (let i = 0; i < circuits; i++) {
        const wall = walls[i];
        ctx.lineWidth = 4;
        ctx.strokeStyle = '#383e43';
        ctx.stroke(wall.line);
        ctx.fillStyle = '#383e43';
        for (const p of wall.towers) ctx.fillRect(p.x - 3, p.y - 3, 6, 6);
        ctx.fillStyle = '#ffdb83';
        ctx.lineWidth = 1.5;
        for (const p of wall.gates) {
          ctx.beginPath();
          ctx.arc(p.x, p.y, 5, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      }
    }
    slider.oninput = render;
    canvas.onwheel = e => {
      e.preventDefault();
      scaleBy(Math.exp(-e.deltaY * 0.0015), e.offsetX - canvas.clientWidth / 2, e.offsetY - canvas.clientHeight / 2);
    };
    canvas.onpointerdown = e => canvas.setPointerCapture(e.pointerId);
    canvas.onpointermove = e => {
      if (!canvas.hasPointerCapture(e.pointerId)) return;
      dx += e.movementX;
      dy += e.movementY;
      render();
    };
    canvas.ondblclick = fit;
    const resize = new ResizeObserver(render);
    dialog.onclose = () => {
      resize.disconnect();
      cancelAnimationFrame(frame);
      dialog.remove();
    };
    document.body.append(dialog);
    dialog.showModal();
    resize.observe(canvas);
    slider.focus();
    render();
  });
  open.className = 'town-timeline-open';
  open.dataset.townTimeline = key;
}
