import type { World } from '../gen/types';
import type { Rect4 } from '../render/view';
import type { V2Settings } from './contracts';

type MapWorld = Pick<World, 'mapSize' | 'options'>;
type Dimensions = NonNullable<MapWorld['options']['mapDimensions']>;

/** The engine's sampled square includes a margin around the shorter side. Every
 * layer uses the same metre coordinates and the same grid spacing on both axes. */
export function mapDimensions(size: number, options: MapWorld['options']): Dimensions {
  const d = options?.mapDimensions;
  return d && Math.max(d.width, d.height) === size ? d : { width: size, height: size };
}

export function setMapDimensions(settings: V2Settings, x: number, y: number): void {
  const width = Math.round(x),
    height = Math.round(y);
  settings.extent = Math.max(width, height);
  if (width === height) delete settings.options.mapDimensions;
  else settings.options.mapDimensions = { width, height };
}

export function mapBounds({ mapSize, options }: MapWorld): Rect4 {
  const { width, height } = mapDimensions(mapSize, options);
  const minX = (mapSize - width) / 2,
    minY = (mapSize - height) / 2;
  return { minX, minY, maxX: minX + width, maxY: minY + height };
}

export function inMap(world: MapWorld, point: { x: number; y: number }, margin = 0): boolean {
  const { minX, minY, maxX, maxY } = mapBounds(world);
  return point.x >= minX + margin && point.y >= minY + margin && point.x <= maxX - margin && point.y <= maxY - margin;
}

export function mapRect(world: MapWorld) {
  const { minX, minY, maxX, maxY } = mapBounds(world);
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}
