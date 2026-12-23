/** Connect the existing illustration client to the current V2 view. */
import { captureViewport, mountIllustration } from '../../../illustration/web/index.mjs';
import type { World } from '../gen/types';
import type { View } from '../render/view';
import { illustrationContext } from '../ui/illustrationContext';
import type { V2Settings } from './contracts';
import { nativeCitiesOf } from './nativeProducts';
import { registerMessages, setText, translate } from './i18n';
import { onGenAi } from './battlemap/preference';
import { mapIdentity, WIDEST } from './battlemap/capture';

export interface V2IllustrationOptions {
  host: Element;
  getWorld(): World | undefined;
  getSettings(): V2Settings;
  /** The same DOM viewport and camera used by the V2 viewer. */
  getViewport(): { element: HTMLElement; view: View };
  beforeCapture2d?(): void;
  /** Opens the painting window, which needs no service (battlemap/painter.ts). */
  paint(): void;
  navigation?: import('../../../illustration/web/index.mjs').IllustrationNavigation;
}

registerMessages({
  '✦ Illustrer': { en: '✦ Illustrate', fr: '✦ Illustrer' },
  'Créer une illustration de cette vue': { en: 'Create an illustration of this view', fr: 'Créer une illustration de cette vue' },
  'Créez d’abord une carte avant de capturer la vue.': { en: 'Create a map before capturing the view.', fr: 'Créez d’abord une carte avant de capturer la vue.' },
});

export function mountV2Illustration(options: V2IllustrationOptions) {
  const mounted = mountIllustration({
    host: options.host,
    navigation: options.navigation,
    capture: async () => {
      const world = options.getWorld();
      if (!world) throw new Error(translate('Créez d’abord une carte avant de capturer la vue.'));
      const settings = options.getSettings(),
        { element, view } = options.getViewport();
      const scenes = nativeCitiesOf(world)
        .map(city => city.scene)
        .filter(scene => scene !== undefined);
      const context = illustrationContext({
        sourceStyle: settings.appearance?.composition?.ground.variant ?? settings.options.style,
        seed: world.seed,
        view: { ...view },
        width: element.clientWidth,
        height: element.clientHeight,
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
      options.beforeCapture2d?.();
      const image = await captureViewport(element);
      // A plan view keeps its scene beside the picture, so that the battlemap collection can animate it (battlemap/).
      const { width, height } = { width: element.clientWidth / view.scale, height: element.clientHeight / view.scale };
      if (view.pitch || view.yaw || Math.max(width, height) > WIDEST) return { image, guides: {}, context };
      const { captureScene } = await import('./battlemap/captureScene');
      const scene = await captureScene(world, settings, { x0: view.cx - width / 2, y0: view.cy - height / 2, width, height });
      return { image, guides: {}, context, battlemap: { map: mapIdentity(world), scene } };
    },
  });
  setText(mounted.button, '✦ Illustrer');
  mounted.dialog.classList.add('workbench-illustration');
  mounted.dialog.querySelector<HTMLDetailsElement>('[data-local-tuning]')!.open = false;
  const header = mounted.dialog.querySelector('header')!,
    close = mounted.dialog.querySelector('[data-illustration-close]')!;
  for (const action of ['[data-generate]', '[data-cancel]']) header.insertBefore(mounted.dialog.querySelector(action)!, close);
  // The button paints with the user's own key; the dialog of the Python service opens from there.
  const openService = mounted.button.onclick as () => void;
  mounted.button.onclick = () => options.paint();
  mounted.button.setAttribute('data-i18n-title', 'Créer une illustration de cette vue');
  mounted.button.title = translate('Créer une illustration de cette vue');
  // Shown while Settings > Generative illustration is on. Nothing contacts a service before the button is used.
  onGenAi(on => {
    mounted.button.hidden = !on;
    mounted.button.style.display = on ? '' : 'none';
  });
  return { ...mounted, openService };
}

/** The view on screen as one picture, tilted or not. */
export { captureViewport };
