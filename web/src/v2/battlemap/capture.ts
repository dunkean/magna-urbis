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
import { battlemapPrompt, viewPrompt } from './prompt';
import { emptyScene, type Frame } from './scene';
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
  /** The view as it stands on screen, tilted or not, without the page's own controls. */
  captureView(): Promise<Blob>;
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

/** What the prompt says of the place nearest to the middle of a frame. */
function factsAt(world: World, settings: V2Settings, frame: Frame) {
  const middle = { x: frame.x0 + frame.width / 2, y: frame.y0 + frame.height / 2 },
    far = (town: { center: { x: number; y: number } }): number => Math.hypot(town.center.x - middle.x, town.center.y - middle.y),
    near = [...(world.settlements ?? [])].sort((a, b) => far(a) - far(b))[0],
    place = near && far(near) < near.radius + frame.width ? near : undefined;
  return { middle, place, prompt: { culture: place && CULTURES[place.culture ?? settings.options.culture]?.label, climate: settings.terrain?.climate } };
}
/** Whether the view can come alive: seen straight down, at most `WIDEST` across. */
export function animatable(host: CaptureHost): boolean {
  const world = host.getWorld(),
    { view, width, height } = host.getViewport();
  if (!world || view.pitch || view.yaw) return false;
  const frame = battlemapFrame(view, width, height, world.mapSize);
  return Math.max(frame.width, frame.height) <= WIDEST;
}
/** The view on screen as a picture to be painted, without animation. */
export async function captureStill(host: CaptureHost): Promise<BattlemapDraft> {
  const world = host.getWorld();
  if (!world) throw new Error(translate(T.noMap));
  const { view, width, height } = host.getViewport(),
    rect = viewRect(view, width, height),
    frame = { x0: rect.minX, y0: rect.minY, width: rect.maxX - rect.minX, height: rect.maxY - rect.minY },
    { place, prompt } = factsAt(world, host.getSettings(), frame);
  return { name: place?.name ?? translate(T.viewName), frame, map: mapIdentity(world), place: place?.name, still: true, prompt: viewPrompt(prompt), source: await host.captureView(), scene: emptyScene(frame) };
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
  const { middle, place, prompt: facts } = factsAt(world, settings, frame);
  const prompt = battlemapPrompt(scene, facts);
  const name = `${place?.name ?? 'Battlemap'} · ${Math.round(middle.x)}, ${Math.round(middle.y)}`;
  return { name, frame, map: mapIdentity(world), place: place?.name, prompt, source, scene };
}
