/** The animated battlemap on screen: canvas, controls, pan and zoom, and the exports. renderer.ts draws. */
import './battlemap.css';
import { battlemapChoices, CELLS, keepBattlemapChoices, type BattlemapChoices } from '../../../../illustration/web/battle.mjs';
import { setText, translate } from '../i18n';
import { fileName, button, labelled, openDialog, range, saveFile } from './dom';
import { T } from './messages';
import { BattlemapRenderer, EFFECTS, type BattlemapPicture, type BattlemapState } from './renderer';
import { mergeScenes, sameFrame, type BattlemapScene, type Frame } from './scene';
import type { MapIdentity } from './store';
import type { TableFormat } from './table';
import type { World } from '../../gen/types';
import { textHash } from './scene';

/** The live view repeats after a minute; an exported loop is short. */
const LIVE_LOOP = 60,
  EXPORT_LOOP = 8,
  EXPORT_FPS = 30;
/** Longest side of the exports (px): a still, a video. */
const STILL_SIDE = 8192,
  VIDEO_SIDE = 2560;

const gridOf = ({ grid, cellMetres, gridColour, gridStrength }: BattlemapChoices): Pick<BattlemapState, 'grid' | 'cellMetres' | 'gridColour' | 'gridStrength'> => ({ grid, cellMetres, gridColour, gridStrength });

export interface BattlemapViewer {
  renderer: BattlemapRenderer;
  state: BattlemapState;
  /** Draws the whole battlemap at `time` in the picture's own pixels. */
  still(time?: number): Promise<Blob>;
  loop(): Promise<Blob>;
  /** The battlemap as a scene of a virtual tabletop. */
  table(format: TableFormat): Promise<{ blob: Blob; extension: string }>;
  close(): void;
}

/** The map a battlemap was made on, and the one now open: its walls and doors come from there. */
export interface BattlemapPlace {
  map: MapIdentity | undefined;
  getWorld(): World | undefined;
  /** The battlemap beyond a side of the one around `centre`, painted when there is none; `told` hears how it goes. */
  extend?(direction: Direction, centre: { x: number; y: number }, told: (message: string) => void): Promise<ViewerPart | undefined>;
}
export type Direction = 'north' | 'south' | 'west' | 'east';
/** A painted battlemap and what stands on it. */
export interface ViewerPart extends BattlemapPicture {
  scene: BattlemapScene;
}
const ARROWS: readonly [Direction, string][] = [
  ['north', '▲'],
  ['west', '◀'],
  ['east', '▶'],
  ['south', '▼'],
];
const TABLES: readonly [TableFormat, string][] = [
  ['dd2vtt', 'Universal VTT · .dd2vtt'],
  ['foundry', 'Foundry VTT 14 · Scene ZIP'],
  ['roll20', 'Roll20'],
  ['owlbear', 'Owlbear Rodeo'],
];

export function openViewer(name: string, parts: readonly ViewerPart[], place: BattlemapPlace): BattlemapViewer {
  const pictures = [...parts];
  let scene = mergeScenes(pictures.map(part => part.scene));
  const { dialog, body, tell } = openDialog('battlemap-viewer', T.title, () => stop());
  const heading = dialog.querySelector('h2')!;
  heading.removeAttribute('data-i18n');
  heading.textContent = name;
  body.className = 'battlemap-viewer';
  const stage = document.createElement('div'),
    canvas = document.createElement('canvas'),
    panel = document.createElement('div');
  stage.className = 'battlemap-stage';
  panel.className = 'battlemap-controls';
  stage.append(canvas);
  body.append(stage, panel);

  let renderer: BattlemapRenderer;
  try {
    renderer = new BattlemapRenderer(canvas);
    renderer.setContent(pictures, scene);
  } catch (error) {
    dialog.close();
    throw error;
  }
  let bounds = renderer.bounds;
  const density = Math.max(...pictures.map(p => p.image.width / p.frame.width));
  // Nothing flies and no cloud passes under the ground.
  const sky = scene.ambience?.sky === false ? 0 : 1,
    // The hour of the map, its lamps lit when it is at night.
    hour = scene.ambience?.night ? 1 : 0;
  const state: BattlemapState = {
    time: 0,
    loop: LIVE_LOOP,
    view: bounds,
    night: hour,
    wind: { angle: 0.45, speed: 0.8 },
    seed: textHash(JSON.stringify(scene.frames[0])),
    effects: { water: 1, trees: 1, crops: 1, smoke: 1, birds: sky, clouds: sky, boats: 1, lights: 1 },
    ...gridOf(battlemapChoices()),
  };
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let playing = !reduced,
    exporting = false,
    frame = 0,
    last: number | undefined;

  /** The part of the map on the canvas: the whole battlemap, then what the user framed. */
  let zoom = 1,
    centre = { x: bounds.x0 + bounds.width / 2, y: bounds.y0 + bounds.height / 2 };
  const liveView = (): Frame => {
    const w = canvas.width,
      h = canvas.height,
      scale = Math.min(w / bounds.width, h / bounds.height) * zoom,
      width = w / scale,
      height = h / scale;
    const hold = (c: number, from: number, size: number, shown: number): number => (shown >= size ? from + size / 2 : Math.max(from + shown / 2, Math.min(from + size - shown / 2, c)));
    centre = { x: hold(centre.x, bounds.x0, bounds.width, width), y: hold(centre.y, bounds.y0, bounds.height, height) };
    return { x0: centre.x - width / 2, y0: centre.y - height / 2, width, height };
  };
  const paint = (): void => {
    const ratio = Math.min(2, devicePixelRatio || 1),
      w = Math.max(1, Math.round(stage.clientWidth * ratio)),
      h = Math.max(1, Math.round(stage.clientHeight * ratio));
    if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, { width: w, height: h });
    renderer.draw({ ...state, view: liveView() });
  };
  const tick = (now: number): void => {
    frame = 0;
    if (exporting) return;
    // A hidden tab resumes where it stopped.
    if (playing && last !== undefined) state.time = (state.time + Math.min(0.1, (now - last) / 1000)) % state.loop;
    last = now;
    paint();
    if (playing) request();
  };
  const request = (): void => {
    if (!frame && !exporting) frame = requestAnimationFrame(tick);
  };
  const resize = new ResizeObserver(request);
  resize.observe(stage);
  function stop(): void {
    exporting = true;
    cancelAnimationFrame(frame);
    resize.disconnect();
    renderer?.dispose();
    for (const picture of pictures) picture.image.close();
  }

  stage.addEventListener(
    'wheel',
    event => {
      event.preventDefault();
      const view = liveView(),
        box = canvas.getBoundingClientRect(),
        u = (event.clientX - box.left) / box.width - 0.5,
        v = (event.clientY - box.top) / box.height - 0.5,
        next = Math.max(1, Math.min(24, zoom * Math.exp(-event.deltaY * 0.0015))),
        kept = 1 - zoom / next;
      centre = { x: centre.x + u * view.width * kept, y: centre.y + v * view.height * kept };
      zoom = next;
      request();
    },
    { passive: false },
  );
  stage.addEventListener('pointerdown', event => stage.setPointerCapture(event.pointerId));
  stage.addEventListener('pointermove', event => {
    if (!stage.hasPointerCapture(event.pointerId)) return;
    const view = liveView(),
      box = canvas.getBoundingClientRect();
    centre = { x: centre.x - (event.movementX / box.width) * view.width, y: centre.y - (event.movementY / box.height) * view.height };
    request();
  });

  // Beyond each side: the battlemap already painted there, or a new one.
  if (place.extend) {
    const arrows = ARROWS.map(([direction, sign]) => {
      const arrow = document.createElement('button');
      arrow.type = 'button';
      arrow.className = `battlemap-arrow is-${direction}`;
      arrow.textContent = sign;
      arrow.title = `${translate(T[direction])}. ${translate(T.extendHelp)}`;
      arrow.setAttribute('aria-label', translate(T[direction]));
      arrow.onpointerdown = event => event.stopPropagation();
      arrow.onclick = async () => {
        for (const other of arrows) other.disabled = true;
        try {
          const part = await place.extend!(direction, centre, message => tell(message));
          if (!part || !dialog.isConnected) return part?.image.close();
          if (pictures.some(({ frame }) => sameFrame(frame, part.frame))) part.image.close();
          else {
            const scale = canvas.width / liveView().width;
            pictures.push(part);
            scene = mergeScenes(pictures.map(({ scene }) => scene));
            renderer.setContent(pictures, scene);
            bounds = renderer.bounds;
            state.view = bounds;
            // The same metres on the screen as before.
            zoom = Math.max(1, scale / Math.min(canvas.width / bounds.width, canvas.height / bounds.height));
          }
          centre = { x: part.frame.x0 + part.frame.width / 2, y: part.frame.y0 + part.frame.height / 2 };
          tell(translate(T.extended));
          request();
        } catch (error) {
          tell(error instanceof Error ? error.message : String(error), true);
        } finally {
          for (const other of arrows) other.disabled = false;
        }
      };
      return arrow;
    });
    stage.append(...arrows);
  }

  /** Runs `work` on a canvas of the battlemap's own proportions; the live view comes back after it. */
  async function atOwnSize<R>(longest: number, work: () => Promise<R>): Promise<R> {
    if (exporting) throw new Error('An export is already running');
    exporting = true;
    const scale = Math.min(density, longest / Math.max(bounds.width, bounds.height));
    // Video codecs want even sides.
    Object.assign(canvas, { width: 2 * Math.round((bounds.width * scale) / 2), height: 2 * Math.round((bounds.height * scale) / 2) });
    canvas.style.objectFit = 'contain';
    try {
      return await work();
    } finally {
      exporting = false;
      canvas.style.objectFit = '';
      last = undefined;
      request();
    }
  }
  const still = (time = state.time, bare = false): Promise<Blob> =>
    atOwnSize(
      Math.min(STILL_SIDE, renderer.gl.getParameter(renderer.gl.MAX_RENDERBUFFER_SIZE) as number),
      () =>
        new Promise((resolve, reject) => {
          renderer.draw({ ...state, time, ...(bare && { grid: 'none', night: 0, effects: { ...state.effects, birds: 0, clouds: 0, smoke: 0 } }), view: bounds });
          canvas.toBlob(blob => (blob ? resolve(blob) : reject(new Error('PNG export failed'))), 'image/png');
        }),
    );
  const loop = (): Promise<Blob> =>
    atOwnSize(VIDEO_SIDE, async () => {
      // VP8 first: the lighter encoder, so the one that keeps up with every frame.
      const type = ['video/webm;codecs=vp8', 'video/webm;codecs=vp9', 'video/webm'].find(t => globalThis.MediaRecorder?.isTypeSupported(t));
      if (!type) throw new Error(translate(T.noRecorder));
      const draw = (time: number): void => renderer.draw({ ...state, time, loop: EXPORT_LOOP, view: bounds });
      // Frames are pushed one by one, so each holds its exact time in the loop.
      const stream = canvas.captureStream(0),
        track = stream.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack;
      const record = async (frames: number): Promise<Blob[]> => {
        const recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 20_000_000 }),
          chunks: Blob[] = [];
        recorder.ondataavailable = event => chunks.push(event.data);
        const finished = new Promise<void>((resolve, reject) => {
          recorder.onstop = () => resolve();
          recorder.onerror = () => reject(new Error('Recording failed'));
        });
        // A recorder opens with the frame the stream last held.
        draw(0);
        track.requestFrame();
        await new Promise(resolve => setTimeout(resolve, 100));
        recorder.start();
        const begin = performance.now();
        for (let i = 0; i < frames; i++) {
          draw(i / EXPORT_FPS);
          track.requestFrame();
          const due = begin + ((i + 1) * 1000) / EXPORT_FPS;
          await new Promise(resolve => setTimeout(resolve, Math.max(0, due - performance.now())));
        }
        recorder.stop();
        await finished;
        return chunks;
      };
      // The encoder stalls for most of a second when it starts: that falls in a recording thrown away.
      await record(EXPORT_FPS * 1.5);
      const chunks = await record(EXPORT_FPS * EXPORT_LOOP);
      track.stop();
      return new Blob(chunks, { type: 'video/webm' });
    });

  // The table draws its own squares and its own night, and nothing that flies stays still in its picture.
  const table = async (format: TableFormat): Promise<{ blob: Blob; extension: string }> => {
    const { battlemapTable } = await import('./table'),
      { night } = state;
    return battlemapTable(place.getWorld(), { name: fileName(name), format, picture: await still(0, true), bounds, scene, map: place.map, cellMetres: state.cellMetres, light: night > 0.75 ? 'night' : night > 0.35 ? 'dusk' : 'day' });
  };

  mountControls();
  /** The grid of the app, over the picture at its true scale; its choices serve the next battlemaps too. */
  function mountGrid(): void {
    const box = document.createElement('fieldset'),
      legend = document.createElement('legend'),
      kind = document.createElement('select'),
      cell = document.createElement('select'),
      colour = document.createElement('input'),
      change = (): void => {
        Object.assign(state, { grid: kind.value, cellMetres: Number(cell.value), gridColour: colour.value, gridStrength: Number(strength.value) });
        for (const control of [cell, colour, strength]) control.disabled = state.grid === 'none';
        keepBattlemapChoices(gridOf(state as BattlemapChoices & BattlemapState));
        request();
      },
      strength = range(0.1, 1, 0.05, state.gridStrength, change, T.gridStrength);
    setText(legend, T.grid);
    for (const [value, text] of [
      ['square', T.square],
      ['hex', T.hex],
      ['none', T.noGrid],
    ]) {
      const option = document.createElement('option');
      option.value = value;
      setText(option, text);
      kind.append(option);
    }
    for (const metres of CELLS) cell.append(new Option(metres === 1.5 ? '1.5 m · 5 ft' : `${metres} m`, String(metres)));
    colour.type = 'color';
    kind.setAttribute('aria-label', translate(T.grid));
    kind.value = state.grid;
    cell.value = String(state.cellMetres);
    colour.value = state.gridColour;
    kind.onchange = cell.onchange = colour.oninput = change;
    for (const control of [cell, colour, strength]) control.disabled = state.grid === 'none';
    box.className = 'battlemap-grid';
    box.append(legend, kind, labelled(T.cell, cell), labelled(T.gridColour, colour), labelled(T.gridStrength, strength));
    panel.append(box);
  }
  function mountControls(): void {
    const redraw =
      <V>(set: (value: V) => void) =>
      (value: V): void => {
        set(value);
        request();
      };
    const play = button(playing ? T.pause : T.play, () => {
      playing = !playing;
      last = undefined;
      setText(play, playing ? T.pause : T.play);
      request();
    });
    panel.append(play);
    if (reduced) {
      const note = document.createElement('p');
      note.className = 'hint';
      setText(note, T.reduced);
      panel.append(note);
    }
    mountGrid();
    panel.append(
      labelled(
        T.time,
        range(
          0,
          1,
          0.01,
          hour,
          redraw(v => (state.night = v)),
        ),
      ),
    );
    const effects = document.createElement('fieldset'),
      legend = document.createElement('legend');
    setText(legend, T.effects);
    effects.append(legend);
    for (const effect of EFFECTS.filter(effect => sky || (effect !== 'birds' && effect !== 'clouds'))) {
      const on = document.createElement('input'),
        apply = (): void => {
          state.effects[effect] = on.checked ? Number(strength.value) : 0;
          strength.disabled = !on.checked;
          request();
        },
        strength = range(0.1, 2, 0.05, 1, apply, T.strength),
        row = labelled(T[effect], on);
      on.type = 'checkbox';
      on.checked = true;
      on.onchange = apply;
      const line = document.createElement('div');
      line.className = 'battlemap-effect';
      line.append(row, strength);
      effects.append(line);
    }
    panel.append(effects);
    panel.append(
      labelled(
        T.windDirection,
        range(
          -180,
          180,
          1,
          (state.wind.angle * 180) / Math.PI,
          redraw(v => (state.wind.angle = (v * Math.PI) / 180)),
        ),
      ),
    );
    panel.append(
      labelled(
        T.windSpeed,
        range(
          0,
          2,
          0.05,
          state.wind.speed,
          redraw(v => (state.wind.speed = v)),
        ),
      ),
    );
    const exported = (control: HTMLButtonElement, work: () => Promise<{ blob: Blob; extension: string }>): void => {
      const text = control.dataset.i18n!;
      control.disabled = true;
      setText(control, T.recording);
      work()
        .then(
          ({ blob, extension }) => saveFile(blob, `${fileName(name)}.${extension}`),
          error => tell(error instanceof Error ? error.message : String(error), true),
        )
        .finally(() => {
          control.disabled = false;
          setText(control, text);
        });
    };
    const film = button(T.exportLoop, () => exported(film, async () => ({ blob: await loop(), extension: 'webm' }))),
      shot = button(T.exportStill, () => exported(shot, async () => ({ blob: await still(), extension: 'png' }))),
      format = document.createElement('select'),
      tabletop = button(T.exportTable, () => exported(tabletop, () => table(format.value as TableFormat)));
    for (const [value, text] of TABLES) format.append(new Option(text, value));
    format.setAttribute('aria-label', translate(T.exportTable));
    tabletop.title = translate(T.exportTableHelp);
    panel.append(film, shot, tabletop, format);
  }
  request();
  return { renderer, state, still, loop, table, close: () => dialog.close() };
}
