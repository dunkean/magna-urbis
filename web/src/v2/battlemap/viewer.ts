/** The animated battlemap on screen: canvas, controls, pan and zoom, and the exports. renderer.ts draws. */
import './battlemap.css';
import { setText, translate } from '../i18n';
import { fileName, button, labelled, openDialog, range, saveFile } from './dom';
import { T } from './messages';
import { BattlemapRenderer, EFFECTS, type BattlemapPicture, type BattlemapState } from './renderer';
import type { BattlemapScene, Frame } from './scene';
import { textHash } from './scene';

/** The live view repeats after a minute; an exported loop is short. */
const LIVE_LOOP = 60,
  EXPORT_LOOP = 8,
  EXPORT_FPS = 30;
/** Longest side of the exports (px): a still, a video. */
const STILL_SIDE = 8192,
  VIDEO_SIDE = 2560;

export interface BattlemapViewer {
  renderer: BattlemapRenderer;
  state: BattlemapState;
  /** Draws the whole battlemap at `time` in the picture's own pixels. */
  still(time?: number): Promise<Blob>;
  loop(): Promise<Blob>;
  close(): void;
}

export function openViewer(name: string, pictures: readonly BattlemapPicture[], scene: BattlemapScene, start: Partial<Pick<BattlemapState, 'grid' | 'cellMetres'>> = {}): BattlemapViewer {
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
  const bounds = renderer.bounds,
    density = Math.max(...pictures.map(p => p.image.width / p.frame.width));
  const state: BattlemapState = {
    time: 0,
    loop: LIVE_LOOP,
    view: bounds,
    night: 0,
    wind: { angle: 0.45, speed: 0.8 },
    seed: textHash(JSON.stringify(scene.frames[0])),
    effects: { water: 1, trees: 1, crops: 1, smoke: 1, birds: 1, clouds: 1, boats: 1, lights: 1 },
    grid: 'none',
    cellMetres: 1.5,
    ...start,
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
  const still = (time = state.time): Promise<Blob> =>
    atOwnSize(
      Math.min(STILL_SIDE, renderer.gl.getParameter(renderer.gl.MAX_RENDERBUFFER_SIZE) as number),
      () =>
        new Promise((resolve, reject) => {
          renderer.draw({ ...state, time, view: bounds });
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

  mountControls();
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
    panel.append(
      labelled(
        T.time,
        range(
          0,
          1,
          0.01,
          0,
          redraw(v => (state.night = v)),
        ),
      ),
    );
    const effects = document.createElement('fieldset'),
      legend = document.createElement('legend');
    setText(legend, T.effects);
    effects.append(legend);
    for (const effect of EFFECTS) {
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
    const grid = document.createElement('select');
    for (const [value, text] of [
      ['none', T.noGrid],
      ['square', T.square],
      ['hex', T.hex],
    ]) {
      const option = document.createElement('option');
      option.value = value;
      setText(option, text);
      grid.append(option);
    }
    grid.value = state.grid;
    grid.onchange = redraw(() => (state.grid = grid.value as BattlemapState['grid']));
    const cell = document.createElement('input');
    Object.assign(cell, { type: 'number', min: '0.5', max: '100', step: '0.5', value: String(state.cellMetres) });
    cell.oninput = redraw(() => {
      if (cell.checkValidity() && Number(cell.value) > 0) state.cellMetres = Number(cell.value);
    });
    panel.append(labelled(T.grid, grid), labelled(T.cell, cell));
    const exported = (control: HTMLButtonElement, work: () => Promise<Blob>, extension: string): void => {
      const text = control.dataset.i18n!;
      control.disabled = true;
      setText(control, T.recording);
      work()
        .then(
          blob => saveFile(blob, `${fileName(name)}.${extension}`),
          error => tell(error instanceof Error ? error.message : String(error), true),
        )
        .finally(() => {
          control.disabled = false;
          setText(control, text);
        });
    };
    const film = button(T.exportLoop, () => exported(film, loop, 'webm')),
      shot = button(T.exportStill, () => exported(shot, still, 'png'));
    panel.append(film, shot);
  }
  request();
  return { renderer, state, still, loop, close: () => dialog.close() };
}
