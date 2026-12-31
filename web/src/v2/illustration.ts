/** Connect the existing illustration client to the current V2 view. */
import { drawnBiome, sceneMoment } from './sceneMoment';
import { illustrationFrame } from './visibleMap';
import { captureViewport, mountIllustration, type IllustrationExtension, type IllustrationPlan, type IllustrationTile } from '../../../illustration/web/index.mjs';
import { openAiDimensions } from '../../../illustration/web/openai.mjs';
import type { World } from '../gen/types';
import type { View } from '../render/view';
import { illustrationContext, type IllustrationCamera } from '../ui/illustrationContext';
import type { V2Settings } from './contracts';
import { drawnNativeCities } from './nativeSceneEdits';
import { numberLocale, onLanguageChange, registerMessages, translate } from './i18n';
import { windowText } from './illustrationWords';
import { loopbackServer } from './platform';
import { onGenAi } from './battlemap/preference';
import { mapIdentity, WIDEST } from './battlemap/capture';
import type { MapIdentity } from './battlemap/store';
import type { BattlemapScene, OpenedHouses } from './battlemap/scene';
import type { PictureHost } from './battlemap/sent';
import type { BattlemapPlace, ViewerPart } from './battlemap/viewer';
import { FIELD_OF_VIEW, isFreeEye, isTilted } from '../render/world/camera';

/** How long a capture waits for a map that is still being drawn. */
const MAP_DRAWING_MS = 30000;

export interface V2IllustrationOptions extends PictureHost {
  host: Element;
  getWorld(): World | undefined;
  getSettings(): V2Settings;
  /** The same DOM viewport and camera used by the V2 viewer. */
  getViewport(): { element: HTMLElement; view: View };
  /** The part of it a docked window leaves in sight. */
  getVisible?(): { view: View; width: number; height: number };
  beforeCapture2d?(): Promise<void> | void;
  /** The houses shown without their roof on the map. */
  getOpened?(): OpenedHouses | undefined;
  navigation?: import('../../../illustration/web/index.mjs').IllustrationNavigation;
}

registerMessages({ 'Animated battlemap': { en: 'Animated battlemap', fr: 'Battlemap animée' }, 'Créez d’abord une carte avant de capturer la vue.': { en: 'Create a map before capturing the view.', fr: 'Créez d’abord une carte avant de capturer la vue.' } });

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

/** A painted battlemap of the window as the viewer takes it. */
const viewerPart = async ({ image, scene }: IllustrationTile): Promise<ViewerPart> => ({ image: await createImageBitmap(image), frame: (scene as BattlemapScene).frames[0], scene: scene as BattlemapScene });
export const viewerExtension = (extend: IllustrationExtension | undefined): BattlemapPlace['extend'] =>
  extend &&
  (async (direction, centre, told) => {
    const tile = await extend(direction, centre, told);
    return tile && viewerPart(tile);
  });

export function mountV2Illustration(options: V2IllustrationOptions) {
  const mounted = mountIllustration({
    host: options.host,
    language: { translate: windowText, locale: numberLocale },
    navigation: options.navigation,
    engine: () => loopbackServer(options.getSettings().runtime?.localServer ?? 'http://127.0.0.1:8791'),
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
      open: async (tiles, extend) => {
        const { openViewer } = await import('./battlemap/viewer');
        openViewer(translate('Animated battlemap'), await Promise.all(tiles.map(viewerPart)), { map: tiles[0].map as MapIdentity | undefined, getWorld: () => options.getWorld(), extend: viewerExtension(extend) });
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
      // Roofs just taken off, a view just moved: the map finishes its drawing before it is captured.
      for (const limit = performance.now() + MAP_DRAWING_MS; ; await new Promise(resolve => setTimeout(resolve, 250))) {
        try {
          // Freezes the map before captureViewport composites the visible layers: reading it back may take some frames.
          await options.beforeCapture2d?.();
          break;
        } catch (error) {
          if (!/^HD loading/.test((error as Error).message)) throw error;
          if (performance.now() > limit) throw new Error(windowText('La carte se dessine encore. Attendez un instant, puis capturez à nouveau la vue.'));
        }
      }
      const settings = options.getSettings(),
        { element, view: whole } = options.getViewport(),
        crop = illustrationFrame(options.getVisible?.() ?? { view: whole, width: element.clientWidth, height: element.clientHeight }, world);
      if (!crop) throw Error(windowText('Vue inactive.'));
      const { view, width: seen, height: tall, left, top } = crop;
      const scenes = drawnNativeCities(world)
        .map(city => city.scene)
        .filter(scene => scene !== undefined);
      const facts = {
        sourceStyle: settings.appearance?.composition?.ground.variant ?? settings.options.style,
        seed: world.seed,
        terrain: {
          relief: settings.terrain?.relief ?? settings.options.relief,
          climate: settings.terrain?.climate,
          environment: settings.terrain?.environment,
          biome: drawnBiome(settings),
          temperature: settings.terrain?.climateValues?.temperature,
          precipitation: settings.terrain?.climateValues?.precipitation,
          ambience: settings.appearance?.composition?.effects.ambience,
          moment: sceneMoment(settings) || undefined,
        },
        settlements: world.settlements,
        terrainLayer: world.terrain,
        buildings: { buildings: scenes.flatMap(scene => scene.buildings), materials: scenes.flatMap(scene => scene.materials ?? []) },
        architecture: settings.urban?.houses,
        generation: {
          culture: settings.options.culture,
          secondCulture: settings.options.cultureMix?.id,
          population: settings.options.population,
          size: settings.options.size,
          workflow: settings.options.workflow,
          coast: settings.options.coast,
          river: settings.options.river,
          biome: drawnBiome(settings),
        },
      };
      const context = illustrationContext({ ...facts, view: { ...view }, camera: captureCamera(view, tall, (x, y) => groundHeight(world, x, y)), width: seen, height: tall });
      const image = await captureViewport(element, { width: seen, height: tall, left, top }),
        opened = options.getOpened?.();
      if (opened) Object.assign(context.visibleScene as object, { openedHouses: Object.keys(opened.draws).length });
      // A plan view keeps its scene beside the picture, so that the battlemap collection can animate it (battlemap/).
      const { width, height } = { width: seen / view.scale, height: tall / view.scale };
      if (isTilted(view) || Math.max(width, height) > WIDEST) return { image, guides: {}, context };
      const { captureScene } = await import('./battlemap/captureScene');
      const scene = await captureScene(world, settings, { x0: view.cx - width / 2, y0: view.cy - height / 2, width, height }, opened);
      /** The battlemap of that ground: a picture of its own at the pixels the model works at, its key and its facts. */
      const plan = async ({ pixels, standing = 0, ground, opened: neighbourOpened }: Parameters<IllustrationPlan>[0]): ReturnType<IllustrationPlan> => {
        const frame = ground ?? { cx: view.cx, cy: view.cy, width, height },
          size = openAiDimensions(frame.width, frame.height, pixels),
          // The sides of the picture are rounded for the model: the ground is cut to match, never stretched.
          metres = ground ? { x: ground.width / size.width, y: ground.height / size.height } : { x: Math.min(width / size.width, height / size.height), y: Math.min(width / size.width, height / size.height) },
          extent = { width: size.width * metres.x, height: size.height * metres.y },
          near = [...(world.settlements ?? [])].sort((a, b) => Math.hypot(a.center.x - frame.cx, a.center.y - frame.cy) - Math.hypot(b.center.x - frame.cx, b.center.y - frame.cy))[0],
          { battlemapPicture } = await import('./battlemap/sent'),
          sent = await battlemapPicture(options, world, settings, { x0: frame.cx - extent.width / 2, y0: frame.cy - extent.height / 2, ...extent }, size.width, size.height, {
            opened: neighbourOpened === undefined ? opened : neighbourOpened ? (opened ?? { storey: 0, draws: {} }) : undefined,
            culture: near?.culture ?? settings.options.culture,
            standing,
          }),
          told = illustrationContext({ ...facts, view: { cx: frame.cx, cy: frame.cy, scale: 1 / metres.x }, width: size.width, height: size.height });
        // The exact ground, whatever the rounding of a scale.
        Object.assign(told, { extentMetres: extent, battlemapFacts: sent.facts, layerWords: sent.words, ...(standing && !sent.opened ? { standingDegrees: standing } : {}) });
        if (sent.opened) Object.assign(told.visibleScene as object, { openedHouses: sent.opened });
        return { image: sent.image, layer: sent.layer, guides: {}, context: told, battlemap: { map: mapIdentity(world), scene: sent.scene } };
      };
      return { image, guides: {}, context, battlemap: { map: mapIdentity(world), scene }, plan, opened: !!opened };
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
