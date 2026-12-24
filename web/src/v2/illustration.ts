/** Connect the existing illustration client to the current V2 view. */
import { captureViewport, mountIllustration } from '../../../illustration/web/index.mjs';
import type { World } from '../gen/types';
import type { View } from '../render/view';
import { illustrationContext, type IllustrationCamera } from '../ui/illustrationContext';
import type { V2Settings } from './contracts';
import { nativeCitiesOf } from './nativeProducts';
import { getLanguage, numberLocale, onLanguageChange, registerMessages, translate } from './i18n';
import illustrationWords from './localeIllustration.json';
import { onGenAi } from './battlemap/preference';
import { mapIdentity, WIDEST } from './battlemap/capture';
import type { MapIdentity } from './battlemap/store';
import type { BattlemapScene } from './battlemap/scene';
import { FIELD_OF_VIEW, isFreeEye, isTilted } from '../render/world/camera';

export interface V2IllustrationOptions {
  host: Element;
  getWorld(): World | undefined;
  getSettings(): V2Settings;
  /** The same DOM viewport and camera used by the V2 viewer. */
  getViewport(): { element: HTMLElement; view: View };
  /** The part of it a docked window leaves in sight. */
  getVisible?(): { view: View; width: number; height: number };
  beforeCapture2d?(): void;
  navigation?: import('../../../illustration/web/index.mjs').IllustrationNavigation;
}

registerMessages({ 'Animated battlemap': { en: 'Animated battlemap', fr: 'Battlemap animée' }, 'Créez d’abord une carte avant de capturer la vue.': { en: 'Create a map before capturing the view.', fr: 'Créez d’abord une carte avant de capturer la vue.' } });

/** The window is written in French; localeIllustration.json holds each of its sentences in the other languages. */
const windowText = (source: string): string => (illustrationWords as Record<string, Partial<Record<string, string>>>)[source]?.[getLanguage()] ?? source;

const groundHeight = (world: World, x: number, y: number): number => {
  const { data, w, h, cell } = world.terrain.height,
    at = (v: number, n: number): number => Math.max(0, Math.min(n - 1, Math.floor(v / cell)));
  return data[at(y, h) * w + at(x, w)] ?? 0;
};
/** The tilted view as the camera the prompt describes: its pitch counts from the horizon, its azimuth turns the other way. */
export function captureCamera(view: View, height: number, groundAt: (x: number, y: number) => number): IllustrationCamera | undefined {
  if (!isTilted(view)) return undefined;
  const down = Math.PI / 2 - (view.pitch ?? 0),
    free = isFreeEye(view),
    distance = free ? 1000 : height / (2 * Math.tan(FIELD_OF_VIEW / 2) * view.scale);
  return {
    x: view.cx,
    y: view.cy,
    distance,
    pitch: down,
    yaw: -(view.yaw ?? 0),
    exaggeration: 1,
    navigation: free ? 'walk' : 'orbit',
    heightAboveTargetMetres: free ? Math.max(0, view.eye! - groundAt(view.cx, view.cy)) : Math.sin(down) * distance,
    viewAngleDegrees: (down * 180) / Math.PI,
    azimuthDegrees: ((view.yaw ?? 0) * 180) / Math.PI,
    verticalFovDegrees: (FIELD_OF_VIEW * 180) / Math.PI,
  };
}

export function mountV2Illustration(options: V2IllustrationOptions) {
  const mounted = mountIllustration({
    host: options.host,
    language: { translate: windowText, locale: numberLocale },
    navigation: options.navigation,
    // Straight down and at a battlemap's scale around the same place, so that the picture can move.
    prepareBattlemap: async ({ pixels, cellMetres }) => {
      const { element, view } = options.getViewport(),
        { eye: _, ...orbit } = view,
        { clientWidth: width, clientHeight: height } = element,
        longest = Math.max(width, height),
        // Six generated pixels a cell at least, as the 3D framing of the window aims for.
        widest = Math.min(WIDEST * 0.98, 384 * cellMetres, (cellMetres * Math.sqrt(pixels / (width * height)) * longest) / 6);
      options.navigation?.setView({ ...orbit, pitch: 0, yaw: 0, scale: Math.max(view.scale, longest / widest) } as View);
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      await options.navigation?.ready?.();
    },
    animate: {
      open: async (tiles, settings) => {
        const [{ openViewer }, { mergeScenes }] = await Promise.all([import('./battlemap/viewer'), import('./battlemap/scene')]),
          scenes = tiles.map(tile => tile.scene as BattlemapScene),
          pictures = await Promise.all(tiles.map(async (tile, i) => ({ image: await createImageBitmap(tile.image), frame: scenes[i].frames[0] })));
        openViewer(translate('Animated battlemap'), pictures, mergeScenes(scenes), { grid: settings.grid === 'hex' ? 'hex' : settings.grid === 'none' ? 'none' : 'square', cellMetres: Number(settings.cellMetres) || 1.5 });
      },
      keep: async ({ image, source, scene, map, prompt }) => {
        const { keepBattlemap } = await import('./battlemap/collection'),
          held = scene as BattlemapScene,
          frame = held.frames[0],
          middle = { x: frame.x0 + frame.width / 2, y: frame.y0 + frame.height / 2 },
          near = [...(options.getWorld()?.settlements ?? [])].sort((a, b) => Math.hypot(a.center.x - middle.x, a.center.y - middle.y) - Math.hypot(b.center.x - middle.x, b.center.y - middle.y))[0],
          place = near && Math.hypot(near.center.x - middle.x, near.center.y - middle.y) < near.radius + frame.width ? near.name : undefined;
        await keepBattlemap({ name: `${place ?? 'Battlemap'} · ${Math.round(middle.x)}, ${Math.round(middle.y)}`, frame, map: map as MapIdentity, place, prompt, source: source ?? image, scene: held }, image);
      },
    },
    capture: async () => {
      const world = options.getWorld();
      if (!world) throw new Error(translate('Créez d’abord une carte avant de capturer la vue.'));
      const settings = options.getSettings(),
        { element, view: whole } = options.getViewport(),
        { view, width: seen, height: tall } = options.getVisible?.() ?? { view: whole, width: element.clientWidth, height: element.clientHeight };
      const scenes = nativeCitiesOf(world)
        .map(city => city.scene)
        .filter(scene => scene !== undefined);
      const context = illustrationContext({
        sourceStyle: settings.appearance?.composition?.ground.variant ?? settings.options.style,
        seed: world.seed,
        view: { ...view },
        camera: captureCamera(view, tall, (x, y) => groundHeight(world, x, y)),
        width: seen,
        height: tall,
        terrain: {
          relief: settings.terrain?.relief ?? settings.options.relief,
          climate: settings.terrain?.climate,
          environment: settings.terrain?.environment,
          biome: settings.options.biome,
          temperature: settings.terrain?.climateValues?.temperature,
          precipitation: settings.terrain?.climateValues?.precipitation,
          ambience: settings.appearance?.composition?.effects.ambience,
        },
        settlements: world.settlements,
        terrainLayer: world.terrain,
        buildings: { buildings: scenes.flatMap(scene => scene.buildings), materials: scenes.flatMap(scene => scene.materials ?? []) },
        architecture: settings.urban?.houses,
        generation: { culture: settings.options.culture, population: settings.options.population, size: settings.options.size, workflow: settings.options.workflow, coast: settings.options.coast, river: settings.options.river, biome: settings.options.biome },
      });
      // Freeze the GPU ground before captureViewport composites the visible layers.
      try {
        options.beforeCapture2d?.();
      } catch (error) {
        throw /^HD loading/.test((error as Error).message) ? new Error(windowText('La carte se dessine encore. Attendez un instant, puis capturez à nouveau la vue.')) : error;
      }
      const image = await captureViewport(element, { width: seen });
      // A plan view keeps its scene beside the picture, so that the battlemap collection can animate it (battlemap/).
      const { width, height } = { width: seen / view.scale, height: tall / view.scale };
      if (isTilted(view) || Math.max(width, height) > WIDEST) return { image, guides: {}, context };
      const { captureScene } = await import('./battlemap/captureScene');
      const scene = await captureScene(world, settings, { x0: view.cx - width / 2, y0: view.cy - height / 2, width, height });
      return { image, guides: {}, context, battlemap: { map: mapIdentity(world), scene } };
    },
  });
  onLanguageChange(() => mounted.localise());
  mounted.dialog.classList.add('workbench-illustration');
  mounted.dialog.querySelector<HTMLDetailsElement>('[data-local-tuning]')!.open = false;
  const header = mounted.dialog.querySelector('header')!,
    close = mounted.dialog.querySelector('[data-illustration-close]')!;
  for (const action of ['[data-generate]', '[data-cancel]']) header.insertBefore(mounted.dialog.querySelector(action)!, close);
  // Shown while Settings > Generative illustration is on. Nothing contacts a service before the button is used.
  onGenAi(on => {
    mounted.button.hidden = !on;
    mounted.button.style.display = on ? '' : 'none';
  });
  return mounted;
}
