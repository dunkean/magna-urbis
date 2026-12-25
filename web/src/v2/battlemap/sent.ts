/**
 * The pictures of a battlemap sent to an image model: the place drawn off the view in full detail, without a name, over
 * the exact ground and pixels asked for; its coloured key; and what the map knows of it, in sentences. The level of
 * detail the user navigates with is left alone.
 */
import { handheldDevice } from '../../../../rust/bridge/deviceClass';
import type { World } from '../../gen/types';
import type { ResolvedAppearance } from '../../render/appearanceRecipe';
import type { ExportLayers } from '../../render/exportLayers';
import type { ExportFrame } from '../../render/live/readback';
import type { RoofMode } from '../../render/roofMode';
import { cityPaletteLook } from '../../render/style/cityPalette';
import { resolveSettingsAppearance, settingsComposition } from '../appearance';
import type { V2Settings } from '../contracts';
import { ambienceOf } from './ambience';
import { roundPoint, type BattlemapScene, type Frame, type OpenedHouses } from './scene';

export interface PictureHost {
  /** The map drawn over a frame, at any resolution, whatever the tilt of the view. */
  exportPng(world: World, settings: V2Settings, resolved: ResolvedAppearance, frame: ExportFrame, layers: Partial<ExportLayers>): Promise<Blob>;
  /** The same seen from straight above its middle through a lens of `field` radians, the buildings standing. */
  standingPng?(world: World, settings: V2Settings, resolved: ResolvedAppearance, frame: ExportFrame, layers: Partial<ExportLayers>, field: number): Promise<Blob>;
}
export interface SentPicture {
  image: Blob;
  layer: Blob;
  /** Blocks of the prompt: what stands in the picture, then what the open houses hold. */
  facts: string[];
  /** What the colours of the key mean. */
  words: string;
  scene: BattlemapScene;
  /** Houses shown without their roof. */
  opened: number;
}

const LAYERS: Partial<ExportLayers> = { labels: false, decor: false };
/** Extra, then High when it fails. A phone keeps to High: a lost context would take the map on screen with it. */
const details = (): readonly RoofMode[] => (handheldDevice() ? ['v2'] : ['crafted', 'v2']);
const PATIENCE_MS = 90000;
function within<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([work, new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error('The picture took too long.')), ms)))]).finally(() => clearTimeout(timer));
}
/** The map over a frame at the best detail this machine draws. `standing`: degrees of the lens, 0 for the plan. */
export async function detailedPicture(host: PictureHost, world: World, settings: V2Settings, frame: ExportFrame, standing = 0): Promise<Blob> {
  // The names of the tilted view follow the composition alone.
  const composition = settingsComposition(settings),
    drawn = standing ? { ...settings, appearance: { style: settings.options.style, ...settings.appearance, composition: { ...composition, text: { ...composition.text, visible: false } } } } : settings;
  let reason: unknown;
  for (const buildingDetail of details())
    try {
      const resolved = resolveSettingsAppearance(drawn, world, 'export', { buildingDetail });
      return await within(standing && host.standingPng ? host.standingPng(world, drawn, resolved, frame, LAYERS, (standing * Math.PI) / 180) : host.exportPng(world, drawn, resolved, frame, LAYERS), PATIENCE_MS);
    } catch (error) {
      console.warn(`Battlemap picture: no ${buildingDetail} detail.`, error);
      reason = error;
    }
  throw reason;
}

/** `opened`: houses shown without their roof on the map. They have no lens: their floors are painted on the plan. */
export async function battlemapPicture(host: PictureHost, world: World, settings: V2Settings, frame: Frame, width: number, height: number, { opened, culture, standing = 0 }: { opened?: OpenedHouses; culture?: string; standing?: number } = {}): Promise<SentPicture> {
  const area = { x: frame.x0, y: frame.y0, width: frame.width, height: frame.height },
    inside = opened && (await import('../interiors/battle')),
    houses = (await inside?.openHouses(world, area, settings.interiors)) ?? [],
    lens = houses.length ? 0 : standing,
    plain = await detailedPicture(host, world, settings, { view: { cx: frame.x0 + frame.width / 2, cy: frame.y0 + frame.height / 2, scale: width / frame.width }, width, height }, lens),
    image = inside ? await inside.openPicture(plain, area, houses) : plain;
  const [{ captureScene }, { placeOf }, { placeFacts }, { paintLayer }] = await Promise.all([import('./captureScene'), import('./placeOf'), import('./facts'), import('./layer')]);
  // The export draws every house of the frame on its ground floor, those the live map had no time to open included.
  const scene = await captureScene(world, settings, frame, houses.length ? { storey: 0, draws: Object.fromEntries(houses.map(({ house }) => [house.card.id, settings.interiors?.[house.card.id] ?? 0])) } : undefined),
    look = resolveSettingsAppearance(settings, world, 'export'),
    middle = (ring: readonly { x: number; y: number }[]): [number, number] => [roundPoint(ring.reduce((sum, p) => sum + p.x, 0) / ring.length), roundPoint(ring.reduce((sum, p) => sum + p.y, 0) / ring.length)],
    place = placeOf(world, scene, houses, culture, !!cityPaletteLook(look.city.palette).stoneWall?.plainCap);
  scene.fires = houses.flatMap(({ plan }) => plan.storeys[0].hearths.map(({ outline }): [number, number, number] => [...middle(outline), 2.2]));
  scene.ambience = ambienceOf(culture, place.family, { underdark: settings.options.biome === 'underdark', night: settingsComposition(settings).effects.ambience === 'night' });
  const layer = await paintLayer(place, width, height, lens);
  return { image, layer: layer.image, facts: placeFacts(place), words: layer.words, scene, opened: houses.length };
}
