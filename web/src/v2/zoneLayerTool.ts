/**
 * E27/E33 "Terrain and areas" panel: diagnostic layer toggles (quarters, blocks, parcels, land use, terrain water,
 * biome) drawn as an SVG overlay independent of the style and of exports; a click opens the exact object in the
 * existing inspectors; scoped local land-use paint and local relief brush, previewed (touched area and conflicts with
 * water, farms and towns) before they apply through `applyDirectMapEdit`, so Undo restores the previous snapshot.
 */
import type { View } from '../render/view';
import type { ScreenProjection } from '../render/world/camera';
import type { World, Vec2, LandKind } from '../gen/types';
import { registerMessages, setText, translate } from './i18n';
import { ZONE_LAYERS, LAND_KINDS, collectZoneShapes, hitZoneShape, planLandPaint, applyLandPaint, applyLocalRelief, type ZoneLayerId, type ZoneShape, type LandPaintPlan, type ReliefStroke } from './zoneLayers';
import type { HeightBrush } from './reliefPaint';

registerMessages({
  'Diagnostic layers': { en: 'Diagnostic layers', fr: 'Couches de diagnostic' },
  Quarters: { en: 'Quarters', fr: 'Quartiers' },
  Blocks: { en: 'Blocks', fr: 'Îlots' },
  Parcels: { en: 'Parcels', fr: 'Parcelles' },
  'Land use': { en: 'Land use', fr: 'Occupation du sol' },
  'Terrain water': { en: 'Terrain water', fr: 'Eaux du relief' },
  Biome: { en: 'Biome', fr: 'Biome' },
  'Local edit': { en: 'Local edit', fr: 'Retouche locale' },
  Inspect: { en: 'Inspect', fr: 'Inspecter' },
  'Paint land use': { en: 'Paint land use', fr: 'Peindre l’occupation du sol' },
  'Local relief': { en: 'Local relief', fr: 'Relief local' },
  'Land type': { en: 'Land type', fr: 'Type de sol' },
  'Clear land use': { en: 'Clear land use', fr: 'Effacer l’occupation' },
  Field: { en: 'Field', fr: 'Champ' },
  Meadow: { en: 'Meadow', fr: 'Prairie' },
  Pasture: { en: 'Pasture', fr: 'Pâture' },
  Forest: { en: 'Forest', fr: 'Forêt' },
  Orchard: { en: 'Orchard', fr: 'Verger' },
  Garden: { en: 'Garden', fr: 'Jardin' },
  Marsh: { en: 'Marsh', fr: 'Marais' },
  Commons: { en: 'Commons', fr: 'Communaux' },
  'Relief tool': { en: 'Relief tool', fr: 'Outil de relief' },
  'Raise ground': { en: 'Raise ground', fr: 'Relever le sol' },
  'Lower ground': { en: 'Lower ground', fr: 'Abaisser le sol' },
  'Level ground': { en: 'Level ground', fr: 'Niveler le sol' },
  'Smooth ground': { en: 'Smooth ground', fr: 'Adoucir le sol' },
  'Radius (m)': { en: 'Radius (m)', fr: 'Rayon (m)' },
  'Amount (m)': { en: 'Amount (m)', fr: 'Intensité (m)' },
  Apply: { en: 'Apply', fr: 'Appliquer' },
  Cancel: { en: 'Cancel', fr: 'Annuler' },
  'Local edits change this map only. A new generation recomputes drainage and land use.': {
    en: 'Local edits change this map only. A new generation recomputes drainage and land use.',
    fr: 'Les retouches locales ne modifient que cette carte. Une nouvelle génération recalcule le drainage et l’occupation du sol.',
  },
  'Click the map to preview the touched area.': { en: 'Click the map to preview the touched area.', fr: 'Cliquez sur la carte pour prévisualiser la zone touchée.' },
  'Click an outline to open its object.': { en: 'Click an outline to open its object.', fr: 'Cliquez sur un contour pour ouvrir son objet.' },
  'Nothing to paint here: {why}.': { en: 'Nothing to paint here: {why}.', fr: 'Rien à peindre ici : {why}.' },
  'water under the cursor': { en: 'water under the cursor', fr: 'de l’eau sous le curseur' },
  'a farm under the cursor': { en: 'a farm under the cursor', fr: 'une ferme sous le curseur' },
  'a town under the cursor': { en: 'a town under the cursor', fr: 'une ville sous le curseur' },
  'the free area is too small': { en: 'the free area is too small', fr: 'la surface libre est trop petite' },
  'no land use generated yet': { en: 'no land use generated yet', fr: 'aucune occupation du sol générée' },
  '{areas} areas touched, {removed} replaced · stopped by water {water}, farms {farm}, towns {town} · {farms} farms kept': {
    en: '{areas} areas touched, {removed} replaced · stopped by water {water}, farms {farm}, towns {town} · {farms} farms kept',
    fr: '{areas} surfaces touchées, {removed} remplacées · arrêts eau {water}, fermes {farm}, villes {town} · {farms} fermes conservées',
  },
  '{cells} cells changed; water, farms and towns kept. Drainage is not recomputed.': {
    en: '{cells} cells changed; water, farms and towns kept. Drainage is not recomputed.',
    fr: '{cells} cellules modifiées ; eau, fermes et villes conservées. Le drainage n’est pas recalculé.',
  },
  'No dry, free ground under the brush.': { en: 'No dry, free ground under the brush.', fr: 'Aucun sol sec et libre sous le pinceau.' },
  'Local edit applied': { en: 'Local edit applied', fr: 'Retouche locale appliquée' },
});

export interface ZoneLayerToolApi {
  map: HTMLElement;
  canvas: HTMLCanvasElement;
  /** The "Terrain and areas" editor section, or a fallback slot. */
  host(): HTMLElement;
  getView(): View;
  projection(): ScreenProjection;
  groundAt(sx: number, sy: number): Vec2 | undefined;
  getWorld(): World | undefined;
  busy(): boolean;
  inspectSubdivision(kind: 'quarter' | 'block' | 'parcel', p: Vec2, settlementKey?: string): boolean;
  inspectEntity(p: Vec2): void;
  apply(next: World): Promise<void>;
  toast(message: string, error?: boolean): void;
}

type Mode = 'inspect' | 'land' | 'relief';
const LAYER_LABELS: Record<ZoneLayerId, string> = { quarters: 'Quarters', blocks: 'Blocks', parcels: 'Parcels', landuse: 'Land use', terrain: 'Terrain water', biome: 'Biome' };
const REFUSALS: Record<NonNullable<LandPaintPlan['refused']>, string> = {
  water: 'water under the cursor',
  farm: 'a farm under the cursor',
  town: 'a town under the cursor',
  small: 'the free area is too small',
  'no-landuse': 'no land use generated yet',
};
const LAND_LABELS: Record<LandKind, string> = { field: 'Field', meadow: 'Meadow', pasture: 'Pasture', forest: 'Forest', orchard: 'Orchard', garden: 'Garden', marsh: 'Marsh', commons: 'Commons' };
const MAX_SHAPES = 6000;
const CLICK_SLOP_PX = 5;
const fill = (text: string, values: Record<string, string | number>) => text.replace(/\{(\w+)\}/g, (_, k: string) => String(values[k] ?? ''));

export function mountZoneLayerTool(api: ZoneLayerToolApi): { refresh(): void } {
  const ns = 'http://www.w3.org/2000/svg';
  const panel = document.createElement('fieldset');
  panel.id = 'zone-layer-tool';
  panel.className = 'zone-layer-tool';
  const legend = document.createElement('legend');
  setText(legend, 'Diagnostic layers');
  panel.append(legend);
  const enabled = new Set<ZoneLayerId>();
  for (const id of ZONE_LAYERS) {
    const label = document.createElement('label'),
      box = document.createElement('input'),
      text = document.createElement('span');
    box.type = 'checkbox';
    box.dataset.zoneLayer = id;
    box.onchange = () => {
      if (box.checked) enabled.add(id);
      else enabled.delete(id);
      rebuild();
    };
    setText(text, LAYER_LABELS[id]);
    label.append(box, ' ', text);
    panel.append(label);
  }

  const edit = document.createElement('fieldset'),
    editLegend = document.createElement('legend');
  setText(editLegend, 'Local edit');
  edit.append(editLegend);
  let mode: Mode | undefined;
  const modeButtons = (['inspect', 'land', 'relief'] as Mode[]).map(m => {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.zoneMode = m;
    b.setAttribute('aria-pressed', 'false');
    setText(b, m === 'inspect' ? 'Inspect' : m === 'land' ? 'Paint land use' : 'Local relief');
    b.onclick = () => setMode(mode === m ? undefined : m);
    edit.append(b);
    return b;
  });
  const select = (labelKey: string, options: [string, string][]) => {
    const label = document.createElement('label'),
      text = document.createElement('span'),
      el = document.createElement('select');
    setText(text, labelKey);
    for (const [value, key] of options) {
      const o = document.createElement('option');
      o.value = value;
      setText(o, key);
      el.append(o);
    }
    label.append(text, ' ', el);
    edit.append(label);
    return { label, el };
  };
  const range = (labelKey: string, min: number, max: number, value: number) => {
    const label = document.createElement('label'),
      text = document.createElement('span'),
      el = document.createElement('input'),
      out = document.createElement('output');
    setText(text, labelKey);
    Object.assign(el, { type: 'range', min: String(min), max: String(max), value: String(value) });
    out.textContent = el.value;
    el.oninput = () => {
      out.textContent = el.value;
      clearPreview();
    };
    label.append(text, ' ', el, out);
    edit.append(label);
    return { label, el };
  };
  const land = select('Land type', [...LAND_KINDS.map(k => [k, LAND_LABELS[k]] as [string, string]), ['clear', 'Clear land use']]);
  const relief = select('Relief tool', [
    ['raise', 'Raise ground'],
    ['lower', 'Lower ground'],
    ['level', 'Level ground'],
    ['smooth', 'Smooth ground'],
  ]);
  const radius = range('Radius (m)', 20, 600, 120);
  const amount = range('Amount (m)', 1, 60, 8);
  const hint = document.createElement('p'),
    status = document.createElement('p'),
    actionsRow = document.createElement('div'),
    applyButton = document.createElement('button'),
    cancelButton = document.createElement('button');
  hint.className = status.className = 'hint';
  status.setAttribute('role', 'status');
  applyButton.type = cancelButton.type = 'button';
  setText(applyButton, 'Apply');
  setText(cancelButton, 'Cancel');
  actionsRow.append(applyButton, cancelButton);
  const note = document.createElement('p');
  note.className = 'hint';
  setText(note, 'Local edits change this map only. A new generation recomputes drainage and land use.');
  edit.append(hint, status, actionsRow, note);
  panel.append(edit);

  const svg = document.createElementNS(ns, 'svg');
  svg.classList.add('zone-layer-overlay');
  svg.setAttribute('aria-hidden', 'true');
  svg.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:3;overflow:hidden';
  const outlines = document.createElementNS(ns, 'g'),
    preview = document.createElementNS(ns, 'g');
  svg.append(outlines, preview);
  api.map.append(svg);

  let shapes: ZoneShape[] = [],
    shapesWorld: World | undefined,
    shapesDirty = true,
    drawnWorld: World | undefined,
    drawnProjection: ScreenProjection | undefined,
    frame = 0,
    press: { id: number; x: number; y: number } | undefined,
    pending: { plan?: LandPaintPlan; stroke?: ReliefStroke; base: World; next: World } | undefined,
    applying = false;

  function mounted(): void {
    const host = api.host();
    if (panel.parentElement !== host) host.append(panel);
  }
  function rebuild(): void {
    shapesDirty = true;
    schedule();
  }
  function updateShapes(world: World | undefined): void {
    if (!shapesDirty && shapesWorld === world) return;
    shapesDirty = false;
    shapesWorld = world;
    shapes = world && enabled.size ? collectZoneShapes(world, enabled) : [];
  }
  function syncControls(): void {
    modeButtons.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.zoneMode === mode)));
    land.label.hidden = mode !== 'land';
    relief.label.hidden = mode !== 'relief';
    radius.label.hidden = amount.label.hidden = mode !== 'land' && mode !== 'relief';
    if (mode === 'land') amount.label.hidden = true;
    setText(hint, mode === 'inspect' ? 'Click an outline to open its object.' : mode ? 'Click the map to preview the touched area.' : '');
    hint.hidden = !mode;
    actionsRow.hidden = !pending;
    applyButton.disabled = applying || !pending || api.busy();
  }
  function setMode(next: Mode | undefined): void {
    if (!!mode !== !!next) api.canvas.style.cursor = next ? 'crosshair' : '';
    mode = next;
    clearPreview();
    if (next === 'inspect' && !enabled.size) for (const id of ['quarters', 'blocks', 'parcels', 'landuse'] as ZoneLayerId[]) check(id);
    syncControls();
  }
  function check(id: ZoneLayerId): void {
    const box = panel.querySelector<HTMLInputElement>(`[data-zone-layer="${id}"]`)!;
    box.checked = true;
    enabled.add(id);
    rebuild();
  }
  function clearPreview(): void {
    pending = undefined;
    preview.replaceChildren();
    status.textContent = '';
    syncControls();
  }

  const at: [number, number] = [0, 0];
  function pathOf(projection: ScreenProjection, rings: Vec2[][]): string {
    let d = '';
    for (const ring of rings) {
      let first = true;
      for (const p of ring) {
        if (!projection.project(p.x, p.y, at)) return '';
        d += `${first ? 'M' : 'L'}${at[0].toFixed(1)} ${at[1].toFixed(1)}`;
        first = false;
      }
      d += 'Z';
    }
    return d;
  }
  function draw(): void {
    frame = 0;
    const world = api.getWorld();
    if (pending && world !== pending.base) clearPreview();
    updateShapes(world);
    const view = api.getView(),
      projection = api.projection(),
      w = svg.clientWidth,
      h = svg.clientHeight,
      frag = document.createDocumentFragment();
    drawnWorld = world;
    drawnProjection = projection;
    let count = 0;
    for (const s of shapes) {
      if (count >= MAX_SHAPES) break;
      // Cheap screen cull on the projected corners of the box (top view; a tilted view keeps every shape).
      const a = projection.project(s.box[0], s.box[1], at) ? [at[0], at[1]] : undefined,
        b = projection.project(s.box[2], s.box[3], at) ? [at[0], at[1]] : undefined;
      if (a && b && !view.pitch && !view.yaw && (Math.max(a[0], b[0]) < 0 || Math.min(a[0], b[0]) > w || Math.max(a[1], b[1]) < 0 || Math.min(a[1], b[1]) > h)) continue;
      const d = pathOf(projection, [s.ring, ...(s.holes ?? [])]);
      if (!d) continue;
      const path = document.createElementNS(ns, 'path');
      path.setAttribute('d', d);
      path.setAttribute('fill', s.layer === 'landuse' || s.layer === 'terrain' ? s.tone : 'none');
      path.setAttribute('fill-opacity', '0.12');
      path.setAttribute('fill-rule', 'evenodd');
      path.setAttribute('stroke', s.tone);
      path.setAttribute('stroke-width', s.layer === 'parcels' ? '0.8' : s.layer === 'quarters' || s.layer === 'biome' ? '2.4' : '1.4');
      if (s.layer === 'blocks') path.setAttribute('stroke-dasharray', '4 2');
      frag.append(path);
      count++;
    }
    outlines.replaceChildren(frag);
    drawPreview(projection);
  }
  function drawPreview(projection: ScreenProjection): void {
    preview.replaceChildren();
    if (!pending) return;
    const ring = pending.plan?.ring ?? circle(pending.stroke!.center, pending.stroke!.radius);
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', pathOf(projection, [ring]));
    path.setAttribute('fill', '#ffeb3b');
    path.setAttribute('fill-opacity', '0.25');
    path.setAttribute('stroke', '#f57f17');
    path.setAttribute('stroke-width', '2');
    path.setAttribute('stroke-dasharray', '6 3');
    preview.append(path);
    const world = api.getWorld();
    for (const index of pending.plan?.farms ?? []) {
      const lot = world?.landuse?.farmsteads[index]?.lot ?? world?.landuse?.farmsteads[index]?.yard;
      if (!lot) continue;
      const conflict = document.createElementNS(ns, 'path');
      conflict.setAttribute('d', pathOf(projection, [lot]));
      conflict.setAttribute('fill', 'none');
      conflict.setAttribute('stroke', '#c62828');
      conflict.setAttribute('stroke-width', '2');
      preview.append(conflict);
    }
  }
  const circle = (c: Vec2, r: number): Vec2[] => Array.from({ length: 32 }, (_, k) => ({ x: c.x + Math.cos((k / 32) * Math.PI * 2) * r, y: c.y + Math.sin((k / 32) * Math.PI * 2) * r }));
  function schedule(): void {
    if (!frame) frame = requestAnimationFrame(draw);
  }

  function clickAt(point: Vec2): void {
    const world = api.getWorld();
    if (!world || !mode) return;
    if (mode === 'inspect') {
      updateShapes(world);
      const hit = hitZoneShape(shapes, point);
      if (!hit) return;
      const ref = hit.ref;
      if (ref.kind === 'quarter' || ref.kind === 'block' || ref.kind === 'parcel') {
        if (!api.inspectSubdivision(ref.kind, point, ref.settlement)) api.inspectEntity(point);
      } else api.inspectEntity(point);
      return;
    }
    const r = Number(radius.el.value);
    if (mode === 'land') {
      const plan = planLandPaint(world, point, r, land.el.value as LandKind | 'clear');
      if (plan.refused) {
        clearPreview();
        status.textContent = fill(translate('Nothing to paint here: {why}.'), { why: translate(REFUSALS[plan.refused]) });
        return;
      }
      pending = { plan, base: world, next: applyLandPaint(world, plan) };
      status.textContent = fill(translate('{areas} areas touched, {removed} replaced · stopped by water {water}, farms {farm}, towns {town} · {farms} farms kept'), {
        areas: plan.affected.length,
        removed: plan.removed.length,
        farms: plan.farms.length,
        ...plan.cut,
      });
    } else {
      const stroke: ReliefStroke = { center: point, radius: r, tool: relief.el.value as HeightBrush, amount: Number(amount.el.value) };
      if (stroke.tool === 'level') {
        const g = world.terrain.height,
          x = Math.min(g.w - 1, Math.max(0, Math.floor(point.x / g.cell))),
          y = Math.min(g.h - 1, Math.max(0, Math.floor(point.y / g.cell)));
        stroke.amount = g.data[y * g.w + x];
      }
      const result = applyLocalRelief(world, stroke);
      if (!result.changed) {
        clearPreview();
        setText(status, 'No dry, free ground under the brush.');
        return;
      }
      pending = { stroke, base: world, next: result.world };
      status.textContent = fill(translate('{cells} cells changed; water, farms and towns kept. Drainage is not recomputed.'), { cells: result.changed });
    }
    syncControls();
    schedule();
  }

  applyButton.onclick = async () => {
    const job = pending;
    // The preview was computed on this snapshot only: a newer world (undo, run) invalidates it.
    if (!job || applying || api.busy()) return;
    if (api.getWorld() !== job.base) return clearPreview();
    applying = true;
    syncControls();
    try {
      await api.apply(job.next);
      api.toast(translate('Local edit applied'));
      clearPreview();
    } catch (error) {
      api.toast(error instanceof Error ? error.message : String(error), true);
    } finally {
      applying = false;
      syncControls();
    }
  };
  cancelButton.onclick = clearPreview;

  // Clicks: capture before the map's own click handlers while a local tool is on; a drag still pans.
  api.canvas.addEventListener('pointerdown', e => {
    if (mode && e.button === 0) press = { id: e.pointerId, x: e.clientX, y: e.clientY };
  });
  api.canvas.addEventListener('pointerup', e => {
    if (!mode || !press || press.id !== e.pointerId) return;
    const moved = Math.hypot(e.clientX - press.x, e.clientY - press.y) > CLICK_SLOP_PX;
    press = undefined;
    if (moved || applying) return;
    const r = api.map.getBoundingClientRect(),
      point = api.groundAt(e.clientX - r.left, e.clientY - r.top);
    if (point) clickAt(point);
  });
  api.canvas.addEventListener(
    'click',
    e => {
      if (mode) {
        e.stopImmediatePropagation();
        e.preventDefault();
      }
    },
    true,
  );
  api.canvas.addEventListener('pointercancel', () => (press = undefined));
  window.addEventListener('keydown', e => {
    if (e.key === 'Escape' && mode) setMode(undefined);
  });
  // Another map tool takes over: the local tools stop; the zones section itself runs in mode 'paths'.
  window.addEventListener('v2-edit-mode', event => {
    const token = (event as CustomEvent<string>).detail;
    mounted();
    if (token !== 'paths' && mode) setMode(undefined);
  });
  function refresh(): void {
    if ((enabled.size || pending) && (api.getWorld() !== drawnWorld || api.projection() !== drawnProjection)) schedule();
  }
  window.addEventListener('v2-recipe-change', refresh);

  mounted();
  syncControls();
  return { refresh };
}
