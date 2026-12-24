/**
 * The tracing paper: a picture of the user's own laid on the map, under the tools. Dropped, pasted or chosen, put to
 * scale, then drawn over; and the blank sheet, a map where nothing stands until it is drawn. The picture never leaves
 * the browser but in a saved project file. Nothing listens to the camera while there is no sheet.
 */
import type { PageActions, PageState } from '../../page/contract';
import { mapBounds } from '../../mapDimensions';
import { fitView, panBy, zoomAt, type View } from '../../../render/view';
import { isTilted } from '../../../render/world/camera';
import { formatDistance, getDistanceUnit } from '../../units';
import { make, words } from '../dom';
import { fold } from '../named';
import type { ToolId } from '../slots';
import { askTracing, onTracingAsked } from './ask';
import { blankSettings, blankSize } from './blank';
import { changeSheet, dragged, pixelOf, type Board } from './board';
import { createEar } from './ear';
import { laidOver, USUAL_OPACITY, validTracing, type TracingSheet } from './model';
import { keepPicture, readPicture } from './picture';
import { createScale } from './scale';
import { createSheet } from './sheet';

/** What people type when they look for it, in their own language or in English. */
const ALSO = {
  sheet: 'tracing paper picture image photo scan old map overlay reference calque decalque decalquer trace carte ancienne vieille calco calcar imagen mapa antiguo papel vegetal imagem lucido carta antica pauspapier durchpausen bild alte karte kalka podklad obraz stara mapa',
  blank: 'blank empty nothing flat vide vierge blanc vacio blanco vazio branco leer blatt vuoto bianco pusty pusta',
};
const typing = (target: EventTarget | null): boolean => !!(target as Element | null)?.closest?.('input:not([type=range]):not([type=checkbox]), select, textarea, [contenteditable]');
const isPicture = (type: string): boolean => /^image\/(png|jpeg|webp)$/.test(type);

interface Host {
  tool(): ToolId | 'new';
  choose(tool: ToolId | 'new'): void;
  closeCard(): void;
  room(): { left: number; top: number; right: number; bottom: number };
}
export interface Tracing {
  /** The panes, for the interface's root. */
  panes: HTMLElement[];
  /** Rows for the search. */
  find(wanted: string): { label: string; where: string; run(): void }[];
  sync(): void;
  show(on: boolean): void;
}

export function mountTracing(state: PageState, actions: PageActions, host: Host): Tracing {
  const map = document.querySelector<HTMLElement>('#map')!,
    size = { width: map.clientWidth, height: map.clientHeight },
    drop = make('div', 'bt-t-drop'),
    chooser = make('input');
  drop.append(make('p', 'bt-pane', 'Lay it on the map'));
  drop.hidden = true;
  chooser.type = 'file';
  chooser.accept = 'image/png,image/jpeg,image/webp';
  chooser.hidden = true;
  let on = false,
    live: TracingSheet | undefined,
    /** The camera while there is no map. */
    desk: View | undefined,
    /** The user moved it: it no longer follows the room the panels leave. */
    deskMoved = false,
    unseen = false,
    held = false,
    mounted = false,
    unfolded = false,
    grounded = true;

  const sheetNow = (): TracingSheet | undefined => live ?? state.settings.tracing;
  /** The ground of the map, or of the one the settings describe. */
  const country = (): { minX: number; minY: number; maxX: number; maxY: number } => {
    if (state.world) return mapBounds(state.world);
    const { width, height } = blankSize({ ...state.settings, tracing: undefined }),
      side = Math.max(width, height);
    return { minX: (side - width) / 2, minY: (side - height) / 2, maxX: (side + width) / 2, maxY: (side + height) / 2 };
  };
  const board: Board = {
    state,
    actions,
    map,
    size,
    sheet: sheetNow,
    preview(next) {
      live = next;
      follow();
    },
    view: () => (state.world ? state.client.viewer.getView() : (desk ??= wholeSheet())),
    setView(view) {
      if (state.world) state.client.viewer.setView(view);
      else {
        desk = view;
        deskMoved = true;
        follow();
      }
    },
    follow: () => refresh(),
  };
  const sheet = createSheet(board),
    scale = createScale(
      board,
      host.room,
      () => sync(),
      () => {
        const now = sheetNow();
        if (!now) return;
        const across = Math.max(now.width, now.height) * now.metresPerPixel * board.view().scale;
        // The sheet jumped to another size: bring it back in sight.
        if (!state.world) {
          deskMoved = false;
          sync();
        } else if (across < size.height / 3 || across > size.width * 3) board.setView(wholeSheet());
        actions.toast(words('To scale: the picture covers {width} × {height}', { width: formatDistance(now.width * now.metresPerPixel, getDistanceUnit()), height: formatDistance(now.height * now.metresPerPixel, getDistanceUnit()) }));
      },
    ),
    ear = createEar(board, {
      room: host.room,
      hidden: () => unseen,
      hide(next) {
        unseen = next;
        sync();
      },
      measure: () => measure('ruler'),
      pin: () => measure('pins'),
    });
  ear.element.hidden = true;

  function wholeSheet(): View {
    const now = sheetNow(),
      { left, top, right, bottom } = host.room(),
      { minX, minY, maxX, maxY } = country();
    if (!now) return fitView(Math.max(maxX, maxY), size.width, size.height);
    const half = { x: (now.width * now.metresPerPixel) / 2, y: (now.height * now.metresPerPixel) / 2 },
      cos = Math.abs(Math.cos(now.turn)),
      sin = Math.abs(Math.sin(now.turn)),
      zoom = (0.92 * Math.min((right - left) / (half.x * cos + half.y * sin), (bottom - top) / (half.x * sin + half.y * cos))) / 2;
    return { cx: now.x - ((left + right) / 2 - size.width / 2) / zoom, cy: now.y - ((top + bottom) / 2 - size.height / 2) / zoom, scale: zoom };
  }
  function measure(way: 'ruler' | 'pins'): void {
    if (host.tool() !== 'select' && state.world) host.choose('select');
    host.closeCard();
    if (state.world && isTilted(board.view())) return actions.toast(words('Look straight down to put the sheet to scale.'));
    if (unseen) unseen = false;
    scale.start(way);
  }

  // ---- with the camera
  function follow(): void {
    if (!mounted) return;
    const lies = sheet.follow();
    if (lies !== grounded) {
      grounded = lies;
      ear.element.style.visibility = lies ? '' : 'hidden';
      if (!lies) actions.toast(words('The tracing paper is put aside while you walk or fly.'));
    }
    ear.follow();
    scale.follow();
  }
  new ResizeObserver(() => {
    size.width = map.clientWidth;
    size.height = map.clientHeight;
    deskMoved = false;
    if (mounted) sync();
  }).observe(map);

  /** The sheet as the project has it now: another one, none, or the one an opened file brings. */
  function refresh(): void {
    const now = state.settings.tracing;
    const wanted = on && !!now;
    if (wanted !== mounted) {
      mounted = wanted;
      if (wanted) {
        // Right over the map: what the tools draw stays above the paper.
        state.canvas.after(sheet.element);
        map.append(scale.layer);
        map.addEventListener('v2-map-view', follow);
      } else {
        map.removeEventListener('v2-map-view', follow);
        scale.stop();
        sheet.element.remove();
        scale.layer.remove();
      }
      ear.element.hidden = !wanted;
    }
    sync();
  }
  function sync(): void {
    if (!on) return;
    const now = sheetNow();
    document.body.classList.toggle('bt-t-desk', mounted && !state.world && !unfolded);
    if (!mounted || !now) return;
    const tool = host.tool();
    sheet.show({ through: !!now.locked || state.busy || !!scale.busy() || !['select', 'new', 'more'].includes(tool), hidden: unseen || held, faint: scale.onMap() });
    if (!state.world && !deskMoved && !scale.busy()) desk = wholeSheet();
    ear.sync();
    ear.element.classList.toggle('is-away', !!scale.busy() || (tool === 'new' && !!state.world));
    follow();
  }

  // ---- a picture arrives
  async function lay(file: Blob): Promise<void> {
    if (state.busy) return actions.toast(words('Wait until the map is drawn.'));
    try {
      const { blob, width, height } = await readPicture(file),
        id = `sheet-${Date.now().toString(36)}`;
      await keepPicture(id, blob);
      let area = country();
      if (state.world && !isTilted(board.view())) {
        const view = board.view(),
          { left, top, right, bottom } = host.room(),
          at = (x: number, y: number): [number, number] => [view.cx + (x - size.width / 2) / view.scale, view.cy + (y - size.height / 2) / view.scale],
          [minX, minY] = at(left + 40, top + 10),
          [maxX, maxY] = at(right - 70, bottom - 10);
        area = { minX, minY, maxX, maxY };
      }
      deskMoved = false;
      unseen = false;
      scale.stop();
      if (state.world && host.tool() !== 'select') host.choose('select');
      host.closeCard();
      const next: TracingSheet = { id, width, height, ...laidOver({ width, height }, area), opacity: USUAL_OPACITY };
      if (!validTracing(next)) throw new Error('This picture cannot be read.');
      changeSheet(board, 'Sheet laid', next);
      refresh();
      actions.toast(words('Put it to scale with the ruler of its tab, then set it down with the padlock and draw.'));
    } catch (error) {
      console.info('Tracing paper:', error);
      actions.toast(words('This picture cannot be read: choose a PNG, JPEG or WebP file.'), true);
    }
  }
  chooser.onchange = () => {
    const file = chooser.files?.[0];
    chooser.value = '';
    if (file) void lay(file);
  };
  const open = (): boolean => on && !document.querySelector('dialog[open]');
  const carried = (event: DragEvent): boolean => open() && Array.from(event.dataTransfer?.items ?? []).some(item => item.kind === 'file' && isPicture(item.type));
  window.addEventListener('dragover', event => {
    if (!carried(event)) return;
    event.preventDefault();
    event.dataTransfer!.dropEffect = 'copy';
    drop.hidden = false;
  });
  window.addEventListener('dragleave', event => {
    if (!event.relatedTarget) drop.hidden = true;
  });
  window.addEventListener('drop', event => {
    drop.hidden = true;
    const file = open() && Array.from(event.dataTransfer?.files ?? []).find(each => isPicture(each.type));
    if (!file) return;
    event.preventDefault();
    void lay(file);
  });
  window.addEventListener('paste', event => {
    const file = open() && !typing(event.target) && Array.from(event.clipboardData?.files ?? []).find(each => isPicture(each.type));
    if (!file) return;
    event.preventDefault();
    void lay(file);
  });

  // ---- the blank sheet
  async function blank(): Promise<void> {
    if (state.busy) return;
    const settings = blankSettings(state.settings, blankSize(state.settings)),
      { tracing } = settings;
    if (tracing) {
      const side = typeof settings.extent === 'number' ? settings.extent : 0,
        placed = tracing.scaled ? { x: side / 2, y: side / 2 } : laidOver(tracing, country());
      settings.tracing = { ...tracing, ...placed, locked: true };
    }
    unfolded = false;
    scale.stop();
    // The map on screen is kept among the last ones, as when a project is opened.
    await actions.loadProject({ settings, mods: [] });
    actions.toast(words('Blank sheet'));
    await actions.runFullGeneration();
    if (state.world && on) host.choose('select');
  }

  // ---- Space lifts the sheet for as long as it is held. In a film it plays, in a flight it climbs.
  let byPointer = true;
  window.addEventListener('pointerdown', () => (byPointer = true), true);
  window.addEventListener('keydown', event => event.key === 'Tab' && (byPointer = false), true);
  const lifts = (event: KeyboardEvent): boolean => event.code === 'Space' && mounted && open() && !typing(event.target) && grounded && (byPointer || !(event.target as Element | null)?.closest?.('button, a, summary, input'));
  window.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || !lifts(event)) return;
    event.preventDefault();
    if (held) return;
    held = true;
    sync();
  });
  const release = (): void => {
    if (!held) return;
    held = false;
    sync();
  };
  window.addEventListener('keyup', event => {
    if (event.code !== 'Space' || !held) return;
    event.preventDefault();
    release();
  });
  window.addEventListener('blur', release);

  // ---- without a map, the sheet has a camera of its own
  map.addEventListener(
    'wheel',
    event => {
      if (state.world || !mounted) return;
      event.preventDefault();
      event.stopPropagation();
      const { x, y } = pixelOf(board, event),
        view = zoomAt(board.view(), Math.exp(-event.deltaY * 0.0015), x, y, size.width, size.height),
        whole = wholeSheet().scale;
      if (view.scale > whole * 0.5 && view.scale < whole * 40) board.setView(view);
    },
    { passive: false, capture: true },
  );

  dragged(map, event => {
    if (state.world || !mounted) return undefined;
    let from = pixelOf(board, event);
    return {
      move(next) {
        const at = pixelOf(board, next);
        board.setView(panBy(board.view(), at.x - from.x, at.y - from.y));
        from = at;
      },
      end() {},
    };
  });

  onTracingAsked(wish => {
    if (!on) return;
    if (wish === 'pick') chooser.click();
    else if (wish === 'blank') void blank();
    else {
      unfolded = !unfolded;
      sync();
    }
  });
  window.addEventListener('v2-recipe-change', () => on && refresh());

  let world = state.world;
  return {
    panes: [ear.element, scale.pane, drop, chooser],
    find(wanted) {
      const says = (also: string): boolean => (wanted.length > 2 && fold(also).includes(wanted)) || also.split(' ').some(word => word.startsWith(wanted)),
        rows = [
          { label: words('Tracing paper'), also: ALSO.sheet, run: () => askTracing('pick') },
          { label: words('Blank sheet'), also: ALSO.blank, run: () => (host.choose('new'), askTracing('blank')) },
        ];
      return rows.filter(({ label, also }) => fold(label).includes(wanted) || says(also)).map(({ label, run }) => ({ label, where: words('Tool'), run }));
    },
    sync() {
      if (world !== state.world) {
        const first = !world;
        world = state.world;
        desk = undefined;
        const now = state.settings.tracing;
        // A picture laid before its map: over the whole of it, unless it has a size of its own.
        if (first && now && !now.locked) {
          const { minX, minY, maxX, maxY } = country();
          state.settings.tracing = { ...now, ...(now.scaled ? { x: (minX + maxX) / 2, y: (minY + maxY) / 2 } : laidOver(now, country())) };
        }
        refresh();
      } else sync();
    },
    show(next) {
      on = next;
      if (!on) {
        drop.hidden = true;
        document.body.classList.remove('bt-t-desk');
      }
      refresh();
    },
  };
}
