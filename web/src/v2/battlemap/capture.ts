/** Captures the framed view as a battlemap to be painted: the plan's picture without labels, its scene, its prompt. */
import { battlemapChoices } from '../../../../illustration/web/battle.mjs';
import CULTURE_LOOKS from '../../../../illustration/web/cultures.json';
import { roleFamily } from '../../render/cityRoles';
import { CULTURES } from '../../gen/urban/culture';
import type { World } from '../../gen/types';
import { viewRect, type View } from '../../render/view';
import { resolveSettingsAppearance } from '../appearance';
import type { V2Settings } from '../contracts';
import { translate } from '../i18n';
import { sceneMoment } from '../sceneMoment';
import { orthographicExportFrame } from '../uvtt';
import { T } from './messages';
import { battlemapPrompt } from './prompt';
import type { Frame, OpenedHouses } from './scene';
import { battlemapPicture, type PictureHost } from './sent';
import type { BattlemapDraft, MapIdentity } from './store';

/** Longest side of the source picture (px): what image tools take and give back. */
const SOURCE_SIDE = 1536;
/** Widest frame (m): beyond it a crown or a chimney is a couple of pixels. */
export const WIDEST = 800;
const RATIOS = [3 / 2, 1, 2 / 3];

export interface CaptureHost extends PictureHost {
  getWorld(): World | undefined;
  getSettings(): V2Settings;
  /** The view and the size of its element in CSS pixels. */
  getViewport(): { view: View; width: number; height: number };
  /** The houses shown without their roof on the map, by the plan chosen for each. */
  getOpened?(): OpenedHouses | undefined;
}

export const mapIdentity = (world: World): MapIdentity => ({ seed: world.seed, size: world.mapSize });

/** The largest frame of a common picture ratio inside the view, on its centre and inside the map. */
export function battlemapFrame(view: View, width: number, height: number, mapSize: number): Frame {
  const rect = viewRect(view, width, height),
    w = Math.min(mapSize, rect.maxX - rect.minX),
    h = Math.min(mapSize, rect.maxY - rect.minY),
    ratio = RATIOS.reduce((best, r) => (Math.abs(Math.log(w / h / r)) < Math.abs(Math.log(w / h / best)) ? r : best)),
    size = { width: Math.min(w, h * ratio), height: Math.min(h, w / ratio) },
    inside = (c: number, side: number): number => Math.max(0, Math.min(mapSize - side, c - side / 2));
  return { x0: inside(view.cx, size.width), y0: inside(view.cy, size.height), ...size };
}

/** Longest side of a picture painted here (px): a square of 1.5 m keeps 100 of them up to 45 m. */
const PAINTED_SIDE = 3000;

/** `painted`: the map's own picture at the scale of the figures, ready to play on, comes with the capture. */
export async function captureBattlemap(host: CaptureHost, painted = false): Promise<BattlemapDraft & { picture?: Blob }> {
  const world = host.getWorld();
  if (!world) throw new Error(translate(T.noMap));
  const settings = host.getSettings(),
    { view, width, height } = host.getViewport(),
    frame = battlemapFrame(view, width, height, world.mapSize);
  if (Math.max(frame.width, frame.height) > WIDEST) throw new Error(translate(T.tooWide).replace('{size}', String(WIDEST)));
  const area = { x: frame.x0, y: frame.y0, width: frame.width, height: frame.height },
    opened = host.getOpened?.(),
    middle = { x: frame.x0 + frame.width / 2, y: frame.y0 + frame.height / 2 },
    near = [...(world.settlements ?? [])].sort((a, b) => Math.hypot(a.center.x - middle.x, a.center.y - middle.y) - Math.hypot(b.center.x - middle.x, b.center.y - middle.y))[0],
    place = near && Math.hypot(near.center.x - middle.x, near.center.y - middle.y) < near.radius + frame.width ? near : undefined;
  const culture = place?.culture ?? settings.options.culture,
    { width: across, height: down } = orthographicExportFrame(area, SOURCE_SIDE),
    { image: source, layer, facts, words, scene } = await battlemapPicture(host, world, settings, frame, across, down, { opened, culture });
  let finished: Blob | undefined;
  if (painted) {
    const { battlePicture } = await import('./ground'),
      inside = scene.opened && (await import('../interiors/battle')),
      houses = (await inside?.openHouses(world, area, settings.interiors)) ?? [],
      drawn = await host.exportPng(world, settings, resolveSettingsAppearance(settings, world, 'export'), orthographicExportFrame(area, PAINTED_SIDE), { labels: false });
    finished = await battlePicture(inside ? await inside.openPicture(drawn, area, houses, true) : drawn, world, settings, area, { ground: true, props: true, opened: houses, captured: scene });
  }
  const town = place && (CULTURE_LOOKS as Record<string, { look?: string; life?: string; modern?: boolean }>)[culture],
    prompt = battlemapPrompt(scene, {
      culture: place && CULTURES[culture]?.label,
      look: town?.look,
      life: town?.life,
      old: !town?.modern && roleFamily(culture) !== 'fantasy',
      moment: sceneMoment(settings),
      underground: settings.options.biome === 'underdark',
      climate: settings.terrain?.climate,
      place: facts,
      colours: words,
      style: battlemapChoices().style,
    });
  const name = `${place?.name ?? 'Battlemap'} · ${Math.round(middle.x)}, ${Math.round(middle.y)}`;
  return { name, frame, map: mapIdentity(world), place: place?.name, prompt, source, layer, scene, picture: finished };
}
