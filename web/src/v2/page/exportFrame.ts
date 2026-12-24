/** Where an interface with its own way to choose the area of an export takes the place of the crop window. */
import type { ExportArea } from '../../ui/exportCrop';
import type { ExportRect } from '../../ui/exportCropGeometry';

export interface ExportFramer {
  /** The area framed; nothing: ask with the crop window. */
  area(longestEdge: number): ExportArea | undefined;
  /** How much larger than on screen the names are written on a picture of that size. */
  names(longestEdge: number): number;
  /** The PNG with what the framing draws over it. */
  picture(blob: Blob, rect: ExportRect): Promise<Blob>;
}
let framer: ExportFramer | undefined;
export const setExportFramer = (next: ExportFramer | undefined): void => void (framer = next);
export const exportFramer = (): ExportFramer | undefined => framer;
