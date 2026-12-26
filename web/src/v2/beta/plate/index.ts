/**
 * The frame of an export, laid on the live map in place of the crop window: a sheet of paper, a table of squares or a
 * free rectangle, pulled by its corners, with a title, a scale and a north that are put where they look right. What the
 * page shows is what the file holds. Nothing exists on the map while the export window is closed.
 */
import type { View } from '../../../render/view';
import type { PageState } from '../../page/contract';
import { BATTLE_EVENT, setExportFramer } from '../../page/exportFrame';
import { mapName } from '../../page/recentMaps';
import { canvasPng } from '../../../ui/canvasExport';
import { exportPixelSize, type ExportRect } from '../../../ui/exportCropGeometry';
import { isTilted } from '../../../render/world/camera';
import { isMeshExport } from '../../meshFormats';
import { isVttExport } from '../../vttFormats';
import { mapRect } from '../../mapDimensions';
import { tokenCell, uvttFrame } from '../../uvtt';
import { formatDistance, getDistanceUnit } from '../../units';
import { numberLocale, translate } from '../../i18n';
import { M as INSIDE } from '../../interiors/messages';
import type { IconId } from '../../stageIcons';
import { button, line, make, painted, press, query, setPlain, setText, setTitle, square, words } from '../dom';
import { battlePicture } from '../../battlemap/ground';
import { paintPlate, type PartId, type Plate } from './draw';
import { DPI, moveRect, PICTURE_SHEETS, pullRect, rectOf, SCENE_SHEETS, TABLE_SHEETS, withDensity, type Handle, type Hold, type Measure, type Sheet } from './model';
import './plate.css';

/** What the file is for, then its formats. */
const PURPOSES: readonly { id: string; label: string; icon: IconId; formats: readonly string[] }[] = [
  { id: 'picture', label: 'Picture or print', icon: 'display-2d', formats: ['png', 'svg', 'capture'] },
  { id: 'table', label: 'Virtual tabletop', icon: 'source-library', formats: ['foundry', 'roll20', 'owlbear', 'dd2vtt', 'battle-png', 'battle-pdf'] },
  { id: 'scene', label: '3D and animation', icon: 'display-3d', formats: ['glb', 'obj', 'godot', 'unity'] },
  { id: 'files', label: 'Project and data', icon: 'display-layers', formats: ['binary', 'project', 'recipe', 'seed', 'heightmap', 'names'] },
];
const PARTS: readonly (readonly [PartId | 'border', string])[] = [
  ['title', 'Title'],
  ['scale', 'Scale'],
  ['north', 'North'],
  ['border', 'Border'],
];
const HANDLES: readonly Handle[] = [
  [-1, -1],
  [0, -1],
  [1, -1],
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
];
/** What the picture of a table shows besides the map. */
const TABLE_PARTS = [
  ['ground', 'Grass and stones'],
  ['props', 'Barrels and carts'],
  ['names', 'Street names'],
  ['squares', 'Drawn squares'],
] as const;
/** Width of a view whose names read well: a picture larger than it has them larger. */
const SCREEN = 1100;
type Kind = 'picture' | 'table' | 'scene';

let shared: ReturnType<typeof mountPlate> | undefined;
/** One frame for the page: it stands in the export window, whichever interface shows it. */
export const plateOf = (state: PageState): ReturnType<typeof mountPlate> => (shared ??= mountPlate(state));

function mountPlate(state: PageState): { show(on: boolean): void } {
  const map = query('#map')!,
    dialog = query<HTMLDialogElement>('#export-dialog')!,
    format = query<HTMLSelectElement>('#export-format')!,
    resolution = query<HTMLSelectElement>('#export-resolution')!,
    grid = query<HTMLInputElement>('#export-vtt-grid')!,
    crop = query<HTMLInputElement>('#export-crop')!,
    { viewer } = state.client;
  let on = false,
    sheet: Sheet = PICTURE_SHEETS[0],
    upright = false,
    rect: ExportRect | undefined,
    /** The map `rect` was laid on. */
    mapSize = 0,
    touched = false;
  const chosen: Partial<Record<Kind, Sheet>> = {};
  const plate: Plate = { title: '', measure: 'metric', shown: { title: false, scale: false, north: false, border: false }, at: { title: [0.5, 0.08], scale: [0.5, 0.94], north: [0.92, 0.11] }, locale: 'en' };

  /** Metres of a figure's square, in the units of the page. */
  const figure = (): number => tokenCell(getDistanceUnit());
  const kindOf = (value = format.value): Kind | undefined => (value === 'png' || value === 'svg' ? 'picture' : isVttExport(value) ? 'table' : isMeshExport(value) ? 'scene' : undefined);
  const sheets = (kind: Kind): readonly Sheet[] => (kind === 'picture' ? PICTURE_SHEETS : kind === 'table' ? TABLE_SHEETS : SCENE_SHEETS);
  const decorated = (): boolean => format.value === 'png' && Object.values(plate.shown).some(Boolean);
  const cell = (): number | undefined => (kindOf() === 'table' ? (grid.valueAsNumber > 0 ? grid.valueAsNumber : figure()) : undefined);
  const hold = (): Hold => ({ bounds: mapRect(state.world!), ratio: sheet.ratio && (upright ? 1 / sheet.ratio : sheet.ratio), cell: sheet.whole ? undefined : cell() });

  // ---- in the window
  const box = make('div', 'bt-plate-box'),
    purposes = make('div', 'bt-plate-purposes'),
    framing = make('section', 'bt-plate-framing'),
    chips = make('div', 'bt-plate-chips'),
    turn = button('Turn', () => ((upright = !upright), lay()), 'bt-plate-turn'),
    parts = make('div', 'bt-plate-chips'),
    partsTitle = make('h3', '', 'On the sheet'),
    title = make('input', 'bt-plate-title'),
    measure = make('select'),
    names = make('label', 'bt-plate-names'),
    namesInput = make('input'),
    size = make('p', 'hint');
  names.append(make('span', '', 'Size of the names'), namesInput);
  Object.assign(namesInput, { type: 'range', min: '0.4', max: '2', step: '0.1', value: '1' });
  let typed = false;
  title.type = 'text';
  title.maxLength = 90;
  title.oninput = () => {
    typed = !!title.value.trim();
    plate.title = title.value;
    draw();
  };
  for (const [value, label] of [
    ['metric', 'Kilometres'],
    ['miles', 'Miles'],
    ['both', 'Kilometres and miles'],
  ] as const) {
    const option = make('option', '', label);
    option.value = value;
    measure.append(option);
  }
  measure.onchange = () => {
    plate.measure = measure.value as Measure;
    draw();
  };
  const table: { ground: boolean; props: boolean; names: boolean; squares?: boolean } = { ground: true, props: true, names: false },
    /** Until chosen otherwise, squares are drawn on paper and left to the software of a table. */
    shown = (id: keyof typeof table): boolean => table[id] ?? format.value === 'battle-pdf';
  const tableParts = make('div', 'bt-plate-chips'),
    tableButtons = TABLE_PARTS.map(([id, label]) => {
      const item = button(label, () => {
        table[id] = !shown(id);
        sync();
      });
      tableParts.append(item);
      return [id, item] as const;
    }),
    // The box of the export form, where the other choices of the sheet are.
    roofless = query<HTMLInputElement>('#export-vtt-inside')!,
    rooflessButton = button(
      INSIDE.roofs,
      () => {
        roofless.checked = !roofless.checked;
        sync();
      },
      'small',
    );
  rooflessButton.title = translate(INSIDE.roofless);
  tableParts.append(rooflessButton);
  const partButtons = PARTS.map(([id, label]) => {
    const item = button(label, () => {
      touched = true;
      plate.shown[id] = !plate.shown[id];
      sync();
    });
    parts.append(item);
    return [id, item] as const;
  });
  for (const purpose of PURPOSES) {
    const item = button(
      purpose.label,
      () => {
        if (!purpose.formats.includes(format.value)) pickFormat(purpose.formats[0]);
      },
      '',
      painted(purpose.icon),
    );
    item.dataset.purpose = purpose.id;
    purposes.append(item);
  }
  framing.append(make('h3', '', 'The frame, on the map'), chips, size, partsTitle, parts, tableParts, title, measure, names);
  box.append(purposes);
  box.hidden = framing.hidden = true;
  function pickFormat(value: string): void {
    format.value = value;
    format.dispatchEvent(new Event('change', { bubbles: true }));
  }

  // ---- on the map
  const host = make('div', 'bt-plate-layer'),
    canvas = make('canvas'),
    frame = make('div', 'bt-plate-frame'),
    label = make('button', 'bt-plate-label'),
    labelText = make('span'),
    grips = HANDLES.map(handle => {
      const grip = make('i', handle[0] && handle[1] ? 'corner' : 'side');
      grip.style.left = `${(handle[0] + 1) * 50}%`;
      grip.style.top = `${(handle[1] + 1) * 50}%`;
      grip.dataset.at = handle.join(',');
      frame.append(grip);
      return [handle, grip] as const;
    }),
    holds = (['title', 'scale', 'north'] as const).map(id => {
      const part = make('div', 'bt-plate-part');
      setTitle(part, 'Drag it where it looks right');
      host.append(part);
      return [id, part] as const;
    });
  host.dataset.illustrationExclude = '';
  label.append(line('move'), labelText);
  setTitle(label, 'Drag the frame');
  frame.append(label);
  host.prepend(canvas, frame);
  host.hidden = true;

  const seen = (): boolean => on && dialog.open && !!state.world && !!kindOf() && !isTilted(viewer.getView());
  /** Pixels of the map left free by the window beside it. */
  const room = (): { w: number; h: number } => {
    const beside = dialog.classList.contains('bt-window') ? dialog.getBoundingClientRect().left - map.getBoundingClientRect().left : map.clientWidth;
    return { w: Math.max(200, Math.min(map.clientWidth, beside)), h: map.clientHeight };
  };
  function draw(): void {
    const active = seen() && !!rect;
    if (host.hidden === active) host.hidden = !active;
    if (!active || !rect) return;
    const view = viewer.getView(),
      w = map.clientWidth,
      h = map.clientHeight,
      dpr = Math.min(2, devicePixelRatio || 1),
      left = w / 2 + (rect.x - view.cx) * view.scale,
      top = h / 2 + (rect.y - view.cy) * view.scale,
      fw = rect.width * view.scale,
      fh = rect.height * view.scale;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (!sheet.whole) {
      ctx.fillStyle = 'rgb(38 27 12 / 0.46)';
      ctx.beginPath();
      ctx.rect(0, 0, w, h);
      ctx.rect(left, top, fw, fh);
      ctx.fill('evenodd');
    }
    const side = hold().cell;
    if (side && side * view.scale >= 4) {
      const step = side * view.scale;
      ctx.beginPath();
      for (let x = left; x <= left + fw + 0.5; x += step) if (x > -1 && x < w + 1) (ctx.moveTo(x, Math.max(0, top)), ctx.lineTo(x, Math.min(h, top + fh)));
      for (let y = top; y <= top + fh + 0.5; y += step) if (y > -1 && y < h + 1) (ctx.moveTo(Math.max(0, left), y), ctx.lineTo(Math.min(w, left + fw), y));
      ctx.strokeStyle = 'rgb(255 250 235 / 0.34)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    let boxes: ReturnType<typeof paintPlate> = {};
    if (decorated()) {
      ctx.save();
      ctx.translate(left, top);
      boxes = paintPlate(ctx, fw, fh, rect.width, plate);
      ctx.restore();
    }
    for (const [id, part] of holds) {
      const at = boxes[id];
      part.hidden = !at;
      if (at) Object.assign(part.style, { transform: `translate(${left + at.x}px, ${top + at.y}px)`, width: `${at.w}px`, height: `${at.h}px` });
    }
    Object.assign(frame.style, { transform: `translate(${left}px, ${top}px)`, width: `${fw}px`, height: `${fh}px` });
    // The label stays in reach when the frame is larger than the screen.
    const { w: free } = room();
    label.style.left = `${Math.max(90, Math.min(free - 90, left + fw / 2)) - left}px`;
    label.style.top = `${Math.max(100, top) - top}px`;
  }
  let asked = 0;
  viewer.onCamera(() => {
    if (host.hidden && !seen()) return;
    cancelAnimationFrame(asked);
    draw();
  });
  new ResizeObserver(() => draw()).observe(map);

  /** Lays the chosen sheet around what is on screen, and brings it into view when it is out of reach. */
  /** The view the whole map was shown from, and the one that shows it. */
  let wholeSeen: { from: View; to: View } | undefined;
  function lay(around = rect): void {
    if (!state.world) return;
    if (!sheet.whole && wholeSeen) {
      // Back from the whole map, nobody having moved: the smaller sheet goes where the user was looking.
      const { from, to } = wholeSeen,
        now = viewer.getView();
      if (now.cx === to.cx && now.cy === to.cy && now.scale === to.scale) viewer.setView({ ...from, pitch: undefined, yaw: undefined });
    }
    wholeSeen = undefined;
    const view = viewer.getView(),
      free = room(),
      middle = { x: view.cx + (free.w - map.clientWidth) / 2 / view.scale, y: view.cy };
    // On a first frame, or one left out of sight: two thirds of the view.
    const inSight = around && !(sheet.squares && around.width > 200 * cell()!) && !(around.width >= hold().bounds.width) && Math.abs(around.x + around.width / 2 - middle.x) < free.w / 2 / view.scale && Math.abs(around.y + around.height / 2 - middle.y) < free.h / 2 / view.scale;
    const width = Math.min((free.w / view.scale) * 0.66, hold().bounds.width * 0.66),
      height = Math.min((free.h / view.scale) * 0.62, hold().bounds.height * 0.62);
    // A battle takes place in a town rather than in the middle of the country: the nearest one on screen.
    const far = (town: { center: { x: number; y: number } }): number => Math.hypot(town.center.x - middle.x, town.center.y - middle.y),
      town = sheet.squares && !inSight && free.w / view.scale > 40 * cell()! ? [...(state.world.settlements ?? [])].sort((a, b) => far(a) - far(b))[0] : undefined,
      heart = town && far(town) < free.w / view.scale ? (town.core ?? town.center) : middle;
    rect = rectOf(sheet, upright, inSight ? around : { x: heart.x - width / 2, y: heart.y - height / 2, width, height }, hold());
    mapSize = state.world.mapSize;
    if (!sheet.whole || !isTilted(view)) {
      if (isTilted(view)) press('#view3d');
      const { x, y, width: w, height: h } = rect,
        half = map.clientWidth / 2 / view.scale,
        [left, right, top, bottom] = [view.cx - half, view.cx - half + free.w / view.scale, view.cy - free.h / 2 / view.scale, view.cy + free.h / 2 / view.scale];
      if (Math.max((w * view.scale) / free.w, (h * view.scale) / free.h) < 0.25 || x < left || x + w > right || y < top || y + h > bottom) {
        goTo();
        if (sheet.whole) wholeSeen = { from: view, to: viewer.getView() };
      }
    }
    sync();
  }
  function goTo(): void {
    if (!rect) return;
    const free = room(),
      scale = Math.min((free.w * 0.72) / rect.width, (free.h * 0.62) / rect.height);
    viewer.setView({ ...viewer.getView(), pitch: undefined, yaw: undefined, cx: rect.x + rect.width / 2 + (map.clientWidth - free.w) / 2 / scale, cy: rect.y + rect.height / 2, scale });
  }

  // ---- pulled and dragged
  const ground = (event: PointerEvent): { x: number; y: number } => {
    const at = map.getBoundingClientRect(),
      view = viewer.getView();
    return { x: view.cx + (event.clientX - at.left - map.clientWidth / 2) / view.scale, y: view.cy + (event.clientY - at.top - map.clientHeight / 2) / view.scale };
  };
  function drag(element: HTMLElement, start: () => (from: { x: number; y: number }, to: { x: number; y: number }) => void): void {
    element.addEventListener('pointerdown', event => {
      if (event.button || !rect) return;
      event.preventDefault();
      event.stopPropagation();
      element.setPointerCapture(event.pointerId);
      const from = ground(event),
        move = start();
      const moved = (next: PointerEvent): void => {
        move(from, ground(next));
        cancelAnimationFrame(asked);
        asked = requestAnimationFrame(() => (measures(), draw()));
      };
      const done = (): void => {
        element.removeEventListener('pointermove', moved);
        element.removeEventListener('pointerup', done);
        element.removeEventListener('pointercancel', done);
        sync();
      };
      element.addEventListener('pointermove', moved);
      element.addEventListener('pointerup', done);
      element.addEventListener('pointercancel', done);
    });
  }
  /** A sheet that is no longer the one of its name. */
  const loosen = (): void => {
    if (sheet.whole || sheet.squares)
      choose(
        sheets(kindOf()!).find(item => item.id === 'free')!,
        false,
      );
  };
  drag(label, () => {
    loosen();
    const before = rect!;
    return (from, to) => (rect = moveRect(before, to.x - from.x, to.y - from.y, hold()));
  });
  for (const [handle, grip] of grips)
    drag(grip, () => {
      loosen();
      const before = rect!;
      return (_, to) => (rect = pullRect(before, handle, to, hold()));
    });
  for (const [id, part] of holds)
    drag(part, () => {
      const before = [...plate.at[id]] as const,
        { width, height } = rect!;
      return (from, to) => (plate.at[id] = [Math.max(0, Math.min(1, before[0] + (to.x - from.x) / width)), Math.max(0, Math.min(1, before[1] + (to.y - from.y) / height))]);
    });
  label.addEventListener('keydown', event => {
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (!step || !rect || sheet.whole) return;
    event.preventDefault();
    event.stopPropagation();
    const by = cell() ?? rect.width / 50;
    rect = moveRect(rect, step[0] * by, step[1] * by, hold());
    sync();
  });

  function choose(next: Sheet, place = true): void {
    sheet = next;
    chosen[kindOf()!] = next;
    // A sheet of paper comes as a plate; it is stripped by hand.
    if (next.pixels && !touched) plate.shown = { title: true, scale: true, north: true, border: true };
    const own = resolution.querySelector('option[data-plate]');
    if (next.pixels) {
      const option = (own as HTMLOptionElement | null) ?? resolution.appendChild(document.createElement('option'));
      option.dataset.plate = '';
      option.dataset.l10nKeep = '';
      option.value = String(next.pixels);
      option.textContent = `${next.pixels.toLocaleString(numberLocale())} px · ${next.label} · ${DPI} dpi`;
      resolution.value = option.value;
    } else if (own) {
      const used = resolution.value === (own as HTMLOptionElement).value;
      own.remove();
      if (used) resolution.value = '3000';
    }
    if (place) lay();
  }
  function measures(): void {
    if (!rect || !state.world) return;
    const unit = getDistanceUnit(),
      side = hold().cell,
      pixels = kindOf() === 'table' && side ? uvttFrame(rect, Number(resolution.value), side) : exportPixelSize(rect, Number(resolution.value)),
      large = Math.max(rect.width, rect.height) >= 1000,
      metres = `${formatDistance(rect.width, unit, numberLocale(), large)} × ${formatDistance(rect.height, unit, numberLocale(), large)}`,
      squares = side ? words('{w} × {h} squares', { w: Math.round((rect.width / side) * 10) / 10, h: Math.round((rect.height / side) * 10) / 10 }) : '';
    setPlain(labelText, squares || metres);
    setPlain(size, [metres, squares, kindOf() === 'scene' ? '' : `${pixels.width} × ${pixels.height} px`].filter(Boolean).join(' · '));
  }
  function sync(): void {
    const kind = kindOf();
    box.hidden = !on;
    const purpose = PURPOSES.find(item => item.formats.includes(format.value)) ?? PURPOSES[0];
    for (const item of Array.from(purposes.children) as HTMLElement[]) item.setAttribute('aria-pressed', String(item.dataset.purpose === purpose.id));
    // The list keeps to what the file is for.
    for (const option of Array.from(format.options)) option.hidden = on && !purpose.formats.includes(option.value);
    crop.closest('label')!.hidden = on;
    framing.hidden = !on || !kind || !state.world;
    if (!framing.hidden) {
      chips.replaceChildren(
        ...sheets(kind!).map(item => {
          const chip = button('', () => choose(item));
          if (/[a-z]{3}/i.test(item.label)) setText(chip, item.label);
          else setPlain(chip, item.label);
          chip.setAttribute('aria-pressed', String(item.id === sheet.id));
          return chip;
        }),
        ...(sheet.whole ? [] : [turn, square('fit', 'Go to the frame', goTo)]),
      );
      turn.hidden = !(sheet.squares || (sheet.ratio && sheet.ratio !== 1));
      const plated = format.value === 'png';
      partsTitle.hidden = !plated && kind !== 'table';
      parts.hidden = names.hidden = !plated;
      tableParts.hidden = kind !== 'table';
      for (const [id, item] of tableButtons) item.setAttribute('aria-pressed', String(shown(id)));
      rooflessButton.setAttribute('aria-pressed', String(roofless.checked));
      title.hidden = !plated || !plate.shown.title;
      measure.hidden = !plated || !(plate.shown.scale || plate.shown.border);
      for (const [id, item] of partButtons) item.setAttribute('aria-pressed', String(plate.shown[id]));
      // The name of the map, until another is typed.
      if (!typed && document.activeElement !== title) title.value = plate.title = mapName(state) ?? '';
      title.setAttribute('aria-label', words('Title'));
      measure.setAttribute('aria-label', words('Scale'));
      plate.locale = numberLocale();
      frame.classList.toggle('ratio', !!sheet.ratio);
      frame.classList.toggle('whole', !!sheet.whole);
      measures();
    }
    draw();
  }
  /** The window opened, or its format changed. */
  function follow(): void {
    const kind = on && dialog.open && state.world ? kindOf() : undefined;
    if (!kind) return sync();
    // The squares drawn on the map are those of the file.
    if (kind === 'table' && !grid.value) grid.value = String(figure());
    if (mapSize && mapSize !== state.world!.mapSize) rect = undefined;
    const next = chosen[kind] ?? sheets(kind)[kind === 'table' ? 1 : 0];
    if (next !== sheet || !rect || kind === 'table') choose(next);
    // The frame is drawn on the map seen from above.
    else if (!sheet.whole && isTilted(viewer.getView())) lay();
    else sync();
  }
  format.addEventListener('change', () => queueMicrotask(follow));
  resolution.addEventListener('change', () => (measures(), draw()));
  grid.addEventListener('change', () => kindOf() === 'table' && lay());
  new MutationObserver(follow).observe(dialog, { attributes: true, attributeFilter: ['open'] });

  window.addEventListener(BATTLE_EVENT, event => {
    if (!on || !state.world) return;
    const { x, y } = (event as CustomEvent<{ x: number; y: number }>).detail,
      side = grid.valueAsNumber > 0 ? grid.valueAsNumber : figure();
    if (kindOf() !== 'table') pickFormat('foundry');
    if (!dialog.open) press('#export-open');
    // Once the window has followed its format.
    setTimeout(() => {
      const squares = chosen.table?.squares ? chosen.table : TABLE_SHEETS[1];
      rect = { x: x - (squares.squares![0] * side) / 2, y: y - (squares.squares![1] * side) / 2, width: squares.squares![0] * side, height: squares.squares![1] * side };
      sheet = chosen.table = squares;
      rect = rectOf(sheet, upright, rect, hold());
      goTo();
      sync();
    });
  });

  dialog.querySelector('.control-grid')!.before(box);
  dialog.querySelector('.control-grid')!.after(framing);
  setExportFramer({
    area(longest) {
      if (!on || !rect || !state.world || !kindOf()) return undefined;
      return { rect: sheet.whole ? mapRect(state.world) : rect, ...exportPixelSize(rect, longest) };
    },
    names: longest => (on && format.value === 'png' ? Math.max(1, longest / SCREEN) * namesInput.valueAsNumber : 1),
    battle: () => (on && kindOf() === 'table' ? { names: table.names, picture: (blob, world, settings, area, opened) => battlePicture(blob, world, settings, area, { opened, ground: table.ground, props: table.props, squares: shown('squares') ? cell() : undefined }) } : undefined),
    async picture(blob, area) {
      const print = on && !!sheet.pixels && format.value === 'png';
      let out = blob;
      if (on && decorated()) {
        const source = await createImageBitmap(blob),
          picture = make('canvas');
        Object.assign(picture, { width: source.width, height: source.height });
        try {
          const ctx = picture.getContext('2d')!;
          ctx.drawImage(source, 0, 0);
          source.close();
          paintPlate(ctx, picture.width, picture.height, area.width, plate);
          out = await canvasPng(picture);
        } finally {
          picture.width = picture.height = 0;
        }
      }
      return print ? new Blob([withDensity(new Uint8Array(await out.arrayBuffer()), Math.round((DPI * Number(resolution.value)) / sheet.pixels!))], { type: 'image/png' }) : out;
    },
  });
  return {
    show(next) {
      on = next;
      if (on) {
        map.append(host);
        crop.checked = true;
      } else host.remove();
      follow();
    },
  };
}
