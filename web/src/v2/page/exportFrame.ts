/** Where an interface with its own way to choose the area of an export takes the place of the crop window. */
import type { ExportArea } from '../../ui/exportCrop';
import type { ExportRect } from '../../ui/exportCropGeometry';
import type { Vec2, World } from '../../gen/types';
import type { V2Settings } from '../contracts';
import type { OpenHouse } from '../interiors/battle';

/** Frames a table of squares around a point of the map (its `detail`). */
export const BATTLE_EVENT = 'v2-frame-battle';
export const frameBattle = (point: Vec2): void => void window.dispatchEvent(new CustomEvent<Vec2>(BATTLE_EVENT, { detail: point }));

export interface ExportFramer {
  /** The area framed; nothing: ask with the crop window. */
  area(longestEdge: number): ExportArea | undefined;
  /** How much larger than on screen the names are written on a picture of that size. */
  names(longestEdge: number): number;
  /** What a table of squares adds to its picture; nothing: the map as it is. `opened`: houses shown without their roof. */
  battle?(): { names: boolean; picture(blob: Blob, world: World, settings: V2Settings, rect: ExportRect, opened?: readonly OpenHouse[]): Promise<Blob> } | undefined;
  /** The PNG with what the framing draws over it. */
  picture(blob: Blob, rect: ExportRect): Promise<Blob>;
}
let framer: ExportFramer | undefined;
export const setExportFramer = (next: ExportFramer | undefined): void => void (framer = next);
export const exportFramer = (): ExportFramer | undefined => framer;
