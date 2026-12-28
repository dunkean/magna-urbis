/**
 * E27/E33 "Terrain and areas" panel: diagnostic layer toggles (quarters, blocks, parcels, land use, terrain water,
 * biome) drawn as an SVG overlay independent of the style and of exports; a click opens the exact object in the
 * existing inspectors; scoped local land-use paint, previewed (touched area and conflicts with water, farms and towns)
 * before it applies; and the relief brush (sculpt/pointer.ts), which sculpts the map as the pointer moves. Both go through
 * `applyDirectMapEdit`, so Undo restores the previous snapshot.
 */
import type { View } from '../render/view';
import type { ScreenProjection } from '../render/world/camera';
import type { World, Vec2, LandKind } from '../gen/types';
import { registerMessages, setText, translate } from './i18n';
import { ZONE_LAYERS, LAND_KINDS, TONES, collectZoneShapes, hitZoneShape, type ZoneLayerId, type ZoneShape } from './zoneLayers';
import type { TerrainData } from '../../../rust/bridge/terrain';
import { SCULPT_TOOLS, type SculptTool } from './sculpt/brush';
import type { LandPaint } from './sculpt/landStroke';
import type { ShorePaint } from './sculpt/shoreStroke';
import { shoreSession, type ShoreSession } from './sculpt/shoreSession';
import { mountPlacementOverview } from './placementOverview';
import { mountSculptPointer } from './sculpt/pointer';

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
  'Paint land and water': { en: 'Paint land and water', fr: 'Peindre terre et eau' },
  'Land or water': { en: 'Land or water', fr: 'Terre ou eau' },
  'Dry land': { en: 'Dry land', fr: 'Terre ferme' },
  'Drag on the map to paint. Shores and rivers are computed when you release; towns and farms keep their ground.': {
    en: 'Drag on the map to paint. Shores and rivers are computed when you release; towns and farms keep their ground.',
    fr: 'Glissez sur la carte pour peindre. Les rives et les rivières sont calculées au relâchement ; villes et fermes gardent leur sol.',
  },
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
  'Roughen ground': { en: 'Roughen ground', fr: 'Accidenter le sol' },
  'Restore original ground': { en: 'Restore original ground', fr: 'Rétablir le sol d’origine' },
  'Edge hardness (%)': { en: 'Edge hardness (%)', fr: 'Dureté du bord (%)' },
  'Radius (m)': { en: 'Radius (m)', fr: 'Rayon (m)' },
  'Amount (m)': { en: 'Amount (m)', fr: 'Intensité (m)' },
  Apply: { en: 'Apply', fr: 'Appliquer' },
  Cancel: { en: 'Cancel', fr: 'Annuler' },
  'Local edits change this map only. A new generation recomputes drainage and land use.': {
    en: 'Local edits change this map only. A new generation recomputes drainage and land use.',
    fr: 'Les retouches locales ne modifient que cette carte. Une nouvelle génération recalcule le drainage et l’occupation du sol.',
  },
  'Drag on the map to paint. Water, farms and towns are left out; Escape cancels the stroke.': {
    en: 'Drag on the map to paint. Water, farms and towns are left out; Escape cancels the stroke.',
    fr: 'Glissez sur la carte pour peindre. L’eau, les fermes et les villes sont laissées de côté ; Échap annule le trait.',
  },
  'Click an outline to open its object.': { en: 'Click an outline to open its object.', fr: 'Cliquez sur un contour pour ouvrir son objet.' },
  'water under the cursor': { en: 'water under the cursor', fr: 'de l’eau sous le curseur' },
  'a farm under the cursor': { en: 'a farm under the cursor', fr: 'une ferme sous le curseur' },
  'a town under the cursor': { en: 'a town under the cursor', fr: 'une ville sous le curseur' },
  'the free area is too small': { en: 'the free area is too small', fr: 'la surface libre est trop petite' },
  'no land use generated yet': { en: 'no land use generated yet', fr: 'aucune occupation du sol générée' },
  'Drag on the map to sculpt the ground. Shift swaps raise and lower; Escape cancels the stroke; the right button and the wheel move the view.': {
    en: 'Drag on the map to sculpt the ground. Shift swaps raise and lower; Escape cancels the stroke; the right button and the wheel move the view.',
    fr: 'Glissez sur la carte pour sculpter le sol. Maj inverse relever et abaisser ; Échap annule le trait ; le bouton droit et la molette déplacent la vue.',
  },
  'Water, farms and towns keep their ground. Rivers are not rerouted.': { en: 'Water, farms and towns keep their ground. Rivers are not rerouted.', fr: 'L’eau, les fermes et les villes gardent leur sol. Les rivières ne changent pas de cours.' },
  'The relief of this map cannot be sculpted.': { en: 'The relief of this map cannot be sculpted.', fr: 'Le relief de cette carte ne peut pas être sculpté.' },
  'The last stroke is still being applied.': { en: 'The last stroke is still being applied.', fr: 'Le trait précédent est encore en cours d’application.' },
  'No dry, free ground under the brush.': { en: 'No dry, free ground under the brush.', fr: 'Aucun sol sec et libre sous le pinceau.' },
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
  roadsVisible(): boolean;
  /** Finishes the terrain of which a stage is on screen; undefined when the map is whole. */
  completePreview(): Promise<boolean> | undefined;
  busy(): boolean;
  inspectSubdivision(kind: 'quarter' | 'block' | 'parcel', p: Vec2, settlementKey?: string): boolean;
  inspectEntity(p: Vec2): void;
  apply(next: World): Promise<void>;
  /** Paints sea, dry land or a lake: computes the water again and keeps the towns. False when nothing changed. */
  paintLand(path: readonly Vec2[], radius: number, kind: LandPaint): Promise<boolean>;
  paintShore(kind: ShorePaint, path: readonly Vec2[], radius: number): Promise<boolean>;
  /** Shows the ground of a brush stroke in progress on the map on screen. */
  followRelief(terrain: TerrainData): boolean;
  reliefPresented(): boolean;
  toast(message: string, error?: boolean): void;
}

type Mode = 'inspect' | 'land' | 'water' | 'relief';
const SHORE_LABELS: Record<ShorePaint, string> = { sea: 'Sea', land: 'Dry land', lake: 'Lake' };
const SHORE_TONES: Record<ShorePaint, string> = { sea: '#1e88e5', land: '#c9a05a', lake: '#42a5f5' };
const LAYER_LABELS: Record<ZoneLayerId, string> = { quarters: 'Quarters', blocks: 'Blocks', parcels: 'Parcels', landuse: 'Land use', terrain: 'Terrain water', biome: 'Biome' };
const LAND_LABELS: Record<LandKind, string> = { field: 'Field', meadow: 'Meadow', pasture: 'Pasture', forest: 'Forest', orchard: 'Orchard', garden: 'Garden', marsh: 'Marsh', commons: 'Commons' };
const RELIEF_LABELS: Record<SculptTool, string> = { raise: 'Raise ground', lower: 'Lower ground', smooth: 'Smooth ground', flatten: 'Level ground', roughen: 'Roughen ground', restore: 'Restore original ground' };
const MAX_SHAPES = 6000;
const CLICK_SLOP_PX = 5;
const fill = (text: string, values: Record<string, string | number>) => text.replace(/\{(\w+)\}/g, (_, k: string) => String(values[k] ?? ''));

/** One movement of a brush over the ground, with the brush as it was held. */
interface Stroke {
  world: World;
  pointer: number;
  path: Vec2[];
  paint: { shore?: ShorePaint; land?: LandPaint };
  radius: number;
  live?: ShoreSession;
}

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
  const modeButtons = (['inspect', 'land', 'water', 'relief'] as Mode[]).map(m => {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.zoneMode = m;
    b.setAttribute('aria-pressed', 'false');
    setText(b, m === 'inspect' ? 'Inspect' : m === 'land' ? 'Paint land use' : m === 'water' ? 'Paint land and water' : 'Local relief');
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
  const water = select('Land or water', Object.entries(SHORE_LABELS));
  const relief = select(
    'Relief tool',
    SCULPT_TOOLS.map(tool => [tool, RELIEF_LABELS[tool]] as [string, string]),
  );
  const radius = range('Radius (m)', 20, 1500, 200);
  const amount = range('Amount (m)', 1, 60, 12);
  const hardness = range('Edge hardness (%)', 0, 80, 10);
  for (const [name, field] of Object.entries({ land, water, relief, radius, amount, hardness })) field.el.dataset.zoneField = name;
  const hint = document.createElement('p'),
    status = document.createElement('p');
  hint.className = status.className = 'hint';
  status.setAttribute('role', 'status');
  const note = document.createElement('p');
  note.className = 'hint';
  setText(note, 'Local edits change this map only. A new generation recomputes drainage and land use.');
  edit.append(hint, status, note);
  panel.append(edit);

  const svg = document.createElementNS(ns, 'svg');
  svg.classList.add('zone-layer-overlay');
  svg.setAttribute('aria-hidden', 'true');
  svg.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:3;overflow:hidden';
  const outlines = document.createElementNS(ns, 'g'),
    preview = document.createElementNS(ns, 'g');
  const placement = mountPlacementOverview(svg);
  svg.append(outlines, preview);
  api.map.append(svg);

  let shapes: ZoneShape[] = [],
    shapesWorld: World | undefined,
    shapesDirty = true,
    drawnWorld: World | undefined,
    drawnProjection: ScreenProjection | undefined,
    roadsVisible = true,
    frame = 0,
    press: { id: number; x: number; y: number } | undefined,
    /** The land-use stroke in progress. */
    painting: Stroke | undefined,
    brushAt: Vec2 | undefined,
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
    water.label.hidden = mode !== 'water';
    relief.label.hidden = mode !== 'relief';
    radius.label.hidden = !mode || mode === 'inspect';
    amount.label.hidden = hardness.label.hidden = mode !== 'relief';
    setText(
      hint,
      mode === 'inspect'
        ? 'Click an outline to open its object.'
        : mode === 'land'
          ? 'Drag on the map to paint. Water, farms and towns are left out; Escape cancels the stroke.'
          : mode === 'water'
            ? 'Drag on the map to paint. Shores and rivers are computed when you release; towns and farms keep their ground.'
            : mode
              ? 'Drag on the map to sculpt the ground. Shift swaps raise and lower; Escape cancels the stroke; the right button and the wheel move the view.'
              : '',
    );
    hint.hidden = !mode;
  }
  function setMode(next: Mode | undefined): void {
    if (!!mode !== !!next) api.canvas.style.cursor = next ? 'crosshair' : '';
    sculpt.cancel();
    brushAt = undefined;
    mode = next;
    clearPreview();
    const completing = next && next !== 'inspect' ? api.completePreview() : undefined;
    if (completing) {
      applying = true;
      void completing.then(done => {
        applying = false;
        if (!done && mode === next) setMode(undefined);
      });
    }
    if (next === 'relief') setText(status, 'Water, farms and towns keep their ground. Rivers are not rerouted.');
    schedule();
    if (next === 'inspect' && !enabled.size) for (const id of ['quarters', 'blocks', 'parcels', 'landuse'] as ZoneLayerId[]) check(id);
    syncControls();
  }
  function check(id: ZoneLayerId): void {
    const box = panel.querySelector<HTMLInputElement>(`[data-zone-layer="${id}"]`)!;
    box.checked = true;
    enabled.add(id);
    rebuild();
  }
  /** `keep`: the ground on screen stays as the stroke left it, until the map made from it takes its place. */
  function clearPreview(keep = false): void {
    if (painting?.live && !keep) api.followRelief(painting.live.native);
    painting = undefined;
    status.textContent = '';
    schedule();
  }

  /** The ground and the sea under a shore stroke follow it, as fast as the display takes them. */
  function followShore(due = 0): void {
    const stroke = painting;
    if (!stroke?.live) return;
    requestAnimationFrame(now => {
      if (painting !== stroke) return;
      if (now < due || (!api.reliefPresented() && now < due + 1000)) return followShore(due);
      const started = performance.now();
      api.followRelief(stroke.live!.preview());
      followShore(now + Math.max(30, 3 * (performance.now() - started)));
    });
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
    updateShapes(world);
    const view = api.getView(),
      projection = api.projection(),
      w = svg.clientWidth,
      h = svg.clientHeight,
      frag = document.createDocumentFragment();
    if (world !== drawnWorld) placement.setWorld(world);
    if (world !== drawnWorld || projection !== drawnProjection || roadsVisible !== api.roadsVisible()) {
      roadsVisible = api.roadsVisible();
      const zoom = ((world?.mapSize ?? 0) * view.scale) / Math.max(1, Math.min(w, h));
      placement.draw(projection, view.scale, roadsVisible ? zoom : Infinity);
    }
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
    if (brushAt && mode && mode !== 'inspect') {
      const r = Number(radius.el.value);
      for (const [size, width, opacity] of [
        [r, '1.6', '0.95'],
        [mode === 'relief' ? r * (Number(hardness.el.value) / 100) : 0, '1', '0.6'],
      ] as const) {
        if (size < 1) continue;
        // Dark under light: readable on snow as on woods.
        for (const [stroke, extra] of [
          ['#000', 1.6],
          ['#fff', 0],
        ] as const) {
          const outline = document.createElementNS(ns, 'path');
          outline.setAttribute('d', pathOf(projection, [circle(brushAt, size)]));
          outline.setAttribute('fill', 'none');
          outline.setAttribute('stroke', stroke);
          outline.setAttribute('stroke-opacity', opacity);
          outline.setAttribute('stroke-width', String(Number(width) + extra));
          preview.append(outline);
        }
      }
    }
    // A shore that follows the brush shows itself.
    if (!painting || painting.live) return;
    const r = Number(radius.el.value),
      ground = document.createElementNS(ns, 'path');
    // One filled path: its discs overlap without darkening.
    ground.setAttribute('d', painting.path.map(p => pathOf(projection, [circle(p, r)])).join(''));
    ground.setAttribute('fill', mode === 'water' ? SHORE_TONES[water.el.value as ShorePaint] : land.el.value === 'clear' ? '#f3e7c4' : TONES[land.el.value]);
    ground.setAttribute('fill-opacity', '0.45');
    preview.append(ground);
  }
  const circle = (c: Vec2, r: number): Vec2[] => Array.from({ length: 32 }, (_, k) => ({ x: c.x + Math.cos((k / 32) * Math.PI * 2) * r, y: c.y + Math.sin((k / 32) * Math.PI * 2) * r }));
  function schedule(): void {
    if (!frame) frame = requestAnimationFrame(draw);
  }

  function clickAt(point: Vec2): void {
    const world = api.getWorld();
    if (!world || !mode || mode === 'relief') return;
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
  }

  const pointOf = (e: PointerEvent): Vec2 | undefined => {
    const r = api.map.getBoundingClientRect();
    return api.groundAt(e.clientX - r.left, e.clientY - r.top);
  };
  async function finishPainting(): Promise<void> {
    const stroke = painting;
    clearPreview(mode === 'water');
    if (!stroke) return;
    waiting.push(stroke);
    if (applying) return;
    for (let next = waiting.shift(); next; next = waiting.shift()) {
      const world = api.getWorld();
      // Another map took the place of the one it was drawn on.
      if (!world || world.seed !== stroke.world.seed || world.mapSize !== stroke.world.mapSize || (next === stroke && world !== stroke.world)) break;
      await applyStroke({ ...next, world });
      // The next drag may still be down when this edit replaces the map, before it joins the queue.
      const after = api.getWorld();
      if (painting?.world === world && after?.seed === world.seed && after.mapSize === world.mapSize) painting.world = after;
    }
    waiting.length = 0;
  }
  const waiting: Stroke[] = [];
  async function applyStroke(stroke: Stroke): Promise<void> {
    if (stroke.paint.shore) {
      applying = true;
      if (stroke.live) api.followRelief(stroke.live.preview());
      try {
        if (!(await api.paintShore(stroke.paint.shore, stroke.path, stroke.radius))) setText(status, 'No dry, free ground under the brush.');
        // Nothing came of it, or it was cancelled: the ground goes back.
        if (stroke.live && stroke.world === api.getWorld()) api.followRelief(stroke.live.native);
      } catch (error) {
        if (stroke.live && stroke.world === api.getWorld()) api.followRelief(stroke.live.native);
        api.toast(error instanceof Error ? error.message : String(error), true);
      } finally {
        applying = false;
      }
      return;
    }
    applying = true;
    try {
      if (!(await api.paintLand(stroke.path, stroke.radius, stroke.paint.land!))) setText(status, 'No dry, free ground under the brush.');
    } catch (error) {
      api.toast(error instanceof Error ? error.message : String(error), true);
    } finally {
      applying = false;
    }
  }
  api.map.addEventListener(
    'pointerdown',
    e => {
      if ((mode !== 'land' && mode !== 'water') || e.target !== api.canvas || e.button !== 0) return;
      e.stopPropagation();
      e.preventDefault();
      // A second finger is a gesture on the map, not a brush.
      if (painting) return clearPreview();
      const world = api.getWorld(),
        at = pointOf(e);
      if (world && !applying && api.busy()) return api.toast(translate('The last stroke is still being applied.'));
      if (!world || !at) return;
      api.canvas.setPointerCapture(e.pointerId);
      status.textContent = '';
      const paint = water.el.value as ShorePaint;
      painting = {
        world,
        pointer: e.pointerId,
        path: [at],
        paint: mode === 'water' ? { shore: paint } : { land: land.el.value as LandPaint },
        radius: Number(radius.el.value),
        // The ground still moves under the last stroke: this one shows its outline, and is applied after it.
        live: !applying && mode === 'water' && paint !== 'lake' ? shoreSession(world, paint, Number(radius.el.value), at) : undefined,
      };
      followShore();
      schedule();
    },
    true,
  );
  api.map.addEventListener(
    'pointermove',
    e => {
      if ((mode !== 'land' && mode !== 'water') || e.target !== api.canvas) return;
      const at = pointOf(e);
      brushAt = at;
      if (painting) {
        e.stopPropagation();
        const last = painting.path[painting.path.length - 1];
        if (at && e.pointerId === painting.pointer && Math.hypot(at.x - last.x, at.y - last.y) > Number(radius.el.value) / 5) {
          painting.path.push(at);
          painting.live?.moveTo(at);
        }
      }
      schedule();
    },
    true,
  );
  api.map.addEventListener(
    'pointerup',
    e => {
      if (painting?.pointer !== e.pointerId) return;
      e.stopPropagation();
      void finishPainting();
    },
    true,
  );
  api.map.addEventListener('pointercancel', () => painting && clearPreview());

  const sculpt = mountSculptPointer({
    map: api.map,
    canvas: api.canvas,
    groundAt: api.groundAt,
    getWorld: api.getWorld,
    busy: api.busy,
    brush(invert) {
      if (mode !== 'relief') return undefined;
      const chosen = relief.el.value as SculptTool,
        tool = !invert ? chosen : chosen === 'raise' ? 'lower' : chosen === 'lower' ? 'raise' : chosen;
      return { tool, radius: Number(radius.el.value), strength: Number(amount.el.value), hardness: Number(hardness.el.value) / 100 };
    },
    follow: api.followRelief,
    followed: api.reliefPresented,
    apply: api.apply,
    hover(point) {
      brushAt = point;
      schedule();
    },
    refused: () => setText(status, 'The relief of this map cannot be sculpted.'),
    done: changed => setText(status, changed ? 'Water, farms and towns keep their ground. Rivers are not rerouted.' : 'No dry, free ground under the brush.'),
    failed: error => api.toast(error instanceof Error ? error.message : String(error), true),
  });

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
  // Escape in the middle of a stroke drops the stroke alone: taken before the editing bar, which would put the brush away.
  window.addEventListener(
    'keydown',
    e => {
      if (e.key !== 'Escape' || !mode || !(sculpt.cancel() || painting)) return;
      if (painting) clearPreview();
      e.preventDefault();
      e.stopPropagation();
    },
    true,
  );
  window.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !e.defaultPrevented && mode) setMode(undefined);
  });
  // Another map tool takes over: the local tools stop; the zones section itself runs in mode 'paths'.
  window.addEventListener('v2-edit-mode', event => {
    const token = (event as CustomEvent<string>).detail;
    mounted();
    // The roads and towns made again after a stroke are part of it: the brush stays in hand.
    if (token === 'busy' && applying) return;
    // The brush works in the tilted view as in the top one.
    if (token !== 'paths' && !(token === '3d' && mode !== 'inspect') && mode) setMode(undefined);
  });
  function refresh(): void {
    if (api.getWorld() !== drawnWorld || roadsVisible !== api.roadsVisible() || ((enabled.size || mode || placement.active()) && api.projection() !== drawnProjection)) schedule();
  }
  window.addEventListener('v2-recipe-change', refresh);

  mounted();
  syncControls();
  return { refresh };
}
