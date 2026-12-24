/** Shows the moments of a film on the page's map: its camera, the light of its hour, and copies of what is drawn. */
import type { WorldRelief } from '../../../render/world/contract';
import { settingsComposition } from '../../appearance';
import { mapBounds } from '../../mapDimensions';
import type { PageState } from '../../page/contract';
import { filmPath, keptView, poseView, type FilmPath, type FilmPose, type FilmView } from './model';
import { filmLight } from './sun';
import { query } from '../dom';

/** The light is computed again when the hour moved by this much (0.25 degree of sun a minute), and at most this often. */
const LIGHT_STEP = 1 / 30,
  LIGHT_EVERY_MS = 100;

export type Stage = ReturnType<typeof createStage>;
export function createStage(state: PageState) {
  const { client } = state,
    { viewer } = client,
    map = query('#map')!,
    tint = document.createElement('div');
  tint.className = 'bt-film-tint';
  tint.dataset.illustrationExclude = '';
  tint.setAttribute('aria-hidden', 'true');
  let litHour: number | undefined,
    litAt = 0,
    shade: string | undefined,
    nightOff = false,
    gliding = 0;

  const relief = (): WorldRelief | undefined => client.relief(),
    ground = (x: number, y: number): number => relief()?.heightAt(x, y) ?? 0;

  function show(moment: FilmPose, free: boolean): void {
    viewer.setView(poseView(moment, map.clientWidth, map.clientHeight, mapBounds(state.world!), relief(), free));
  }
  /** The light of an hour. `exact`: whatever it costs, for a picture that is kept. */
  function light(hour: number | undefined, exact = false): void {
    if (hour === undefined) {
      if (litHour === undefined) return;
      litHour = undefined;
      client.followSun(undefined);
      paintTint(undefined);
      return;
    }
    const now = performance.now();
    if (litHour !== undefined && !exact && (Math.abs(hour - litHour) < LIGHT_STEP || now - litAt < LIGHT_EVERY_MS)) return;
    const { lighting, tint: colour } = filmLight(state.settings, hour);
    if (!client.followSun(lighting)) return;
    litHour = hour;
    litAt = now;
    paintTint(colour);
  }
  function paintTint(colour: string | undefined): void {
    shade = colour;
    if (colour) {
      tint.style.backgroundColor = colour;
      if (!tint.isConnected) map.append(tint);
    } else tint.remove();
  }
  /** A map set at night is drawn by day while a sun crosses the film; its own look comes back with `dayLook(false)`. */
  async function dayLook(on: boolean): Promise<void> {
    if (on === nightOff) return;
    if (on) {
      const composition = settingsComposition(state.settings);
      if (composition.effects.ambience !== 'night') return;
      nightOff = true;
      const day = structuredClone(composition);
      day.effects.ambience = 'day';
      await client.setAppearance({ ...state.settings, appearance: { ...state.settings.appearance!, style: state.settings.options.style, composition: day } });
    } else {
      nightOff = false;
      await client.setAppearance(state.settings);
    }
  }

  /** A picture of the map over the whole of `target`, with the colour of the hour. */
  function copyTo(target: CanvasRenderingContext2D, source: CanvasImageSource & { width: number; height: number }): void {
    const { width, height } = target.canvas,
      scale = Math.max(width / source.width, height / source.height),
      w = source.width * scale,
      h = source.height * scale;
    target.globalCompositeOperation = 'source-over';
    target.drawImage(source, (width - w) / 2, (height - h) / 2, w, h);
    if (!shade) return;
    target.globalCompositeOperation = 'multiply';
    target.fillStyle = shade;
    target.fillRect(0, 0, width, height);
  }
  let frame: HTMLCanvasElement | undefined;
  /** Copies the map as it stands now. False: nothing to copy yet, `target` keeps what it had. */
  function copyNow(target: CanvasRenderingContext2D): boolean {
    const source = client.snapshot((frame ??= document.createElement('canvas')));
    if (source) copyTo(target, source);
    return !!source;
  }
  /** Resolves in the animation frame that has just drawn the map. */
  const nextDrawn = (): Promise<void> =>
    new Promise(resolve => {
      viewer.invalidate();
      requestAnimationFrame(() => resolve());
    });

  return {
    map,
    relief,
    ground,
    show,
    light,
    dayLook,
    copyTo,
    copyNow,
    nextDrawn,
    settled: (): Promise<void> => client.displaySettled().catch(() => undefined),
    /** The map drawn to its end, as a picture. */
    settledPicture: (): Promise<HTMLCanvasElement | undefined> => client.captureView(),
    /** A small picture of the map as it is. */
    async picture(width: number, height: number): Promise<string | undefined> {
      const canvas = document.createElement('canvas');
      Object.assign(canvas, { width, height });
      const context = canvas.getContext('2d');
      await nextDrawn();
      if (!context || !copyNow(context)) return undefined;
      return canvas.toDataURL('image/jpeg', 0.82);
    },
    here: (seconds?: number): FilmView => keptView(viewer.getView(), map.clientHeight, relief(), seconds),
    path: (views: FilmView[]): FilmPath => filmPath({ views }, ground),
    /** Goes to a view in a short move. */
    glide(to: FilmView): Promise<void> {
      cancelAnimationFrame(gliding);
      const path = filmPath({ views: [{ ...this.here(), seconds: 0.7 }, to] }, ground),
        begin = performance.now();
      return new Promise(resolve => {
        const step = (now: number): void => {
          const time = Math.max(0, (now - begin) / 1000);
          show(path.at(time), !to.distance);
          if (time < path.seconds) gliding = requestAnimationFrame(step);
          else resolve();
        };
        gliding = requestAnimationFrame(step);
      });
    },
    stopGlide: (): void => cancelAnimationFrame(gliding),
  };
}
