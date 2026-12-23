/** Captures the framed view as a battlemap to be painted: the plan's picture without labels, its scene, its prompt. */
import { CULTURES } from '../../gen/urban/culture';
import type { World } from '../../gen/types';
import type { ResolvedAppearance } from '../../render/appearanceRecipe';
import type { ExportLayers } from '../../render/exportLayers';
import { viewRect, type View } from '../../render/view';
import { resolveSettingsAppearance } from '../appearance';
import type { V2Settings } from '../contracts';
import { translate } from '../i18n';
import { orthographicExportFrame } from '../uvtt';
import type { ExportFrame } from '../../render/live/readback';
import { T } from './messages';
import { battlemapPrompt } from './prompt';
import type { Frame } from './scene';
import type { BattlemapDraft, MapIdentity } from './store';

/** Longest side of the source picture (px): what image tools take and give back. */
const SOURCE_SIDE = 1536;
/** Widest frame (m): beyond it a crown or a chimney is a couple of pixels. */
export const WIDEST = 800;
const RATIOS = [3 / 2, 1, 2 / 3];

export interface CaptureHost {
  getWorld(): World | undefined;
  getSettings(): V2Settings;
  /** The view and the size of its element in CSS pixels. */
  getViewport(): { view: View; width: number; height: number };
  /** The map drawn over a frame, at any resolution, whatever the tilt of the view. */
  exportPng(world: World, settings: V2Settings, resolved: ResolvedAppearance, frame: ExportFrame, layers: Partial<ExportLayers>): Promise<Blob>;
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

export async function captureBattlemap(host: CaptureHost): Promise<BattlemapDraft> {
  const world = host.getWorld();
  if (!world) throw new Error(translate(T.noMap));
  const settings = host.getSettings(),
    { view, width, height } = host.getViewport(),
    frame = battlemapFrame(view, width, height, world.mapSize);
  if (Math.max(frame.width, frame.height) > WIDEST) throw new Error(translate(T.tooWide).replace('{size}', String(WIDEST)));
  const resolved = resolveSettingsAppearance(settings, world, 'export'),
    picture = orthographicExportFrame({ x: frame.x0, y: frame.y0, width: frame.width, height: frame.height }, SOURCE_SIDE);
  const source = await host.exportPng(world, settings, resolved, picture, { labels: false });
  const { captureScene } = await import('./captureScene');
  const scene = await captureScene(world, settings, frame);
  const middle = { x: frame.x0 + frame.width / 2, y: frame.y0 + frame.height / 2 },
    near = [...(world.settlements ?? [])].sort((a, b) => Math.hypot(a.center.x - middle.x, a.center.y - middle.y) - Math.hypot(b.center.x - middle.x, b.center.y - middle.y))[0],
    place = near && Math.hypot(near.center.x - middle.x, near.center.y - middle.y) < near.radius + frame.width ? near : undefined;
  const label = place && CULTURES[place.culture ?? settings.options.culture]?.label;
  const prompt = battlemapPrompt(scene, { culture: label, climate: settings.terrain?.climate });
  const name = `${place?.name ?? 'Battlemap'} · ${Math.round(middle.x)}, ${Math.round(middle.y)}`;
  return { name, frame, map: mapIdentity(world), place: place?.name, prompt, source, scene };
}
