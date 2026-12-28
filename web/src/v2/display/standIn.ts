/** The relief alone, on a plain canvas: what the map shows until the graphics card has drawn its ground for the first time, and
 * while the browser has taken the card away. Without it the page behind the map showed through, black in the new interface. */
import type { TerrainData } from '../../../../rust/bridge/terrain';
import { isTilted } from '../../render/world/camera';
import type { View } from '../../render/view';

const SIDE = 256;
const LOW = [122, 142, 94],
  HIGH = [186, 174, 142],
  WATER = [82, 128, 152];

function reliefPicture(terrain: TerrainData): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIDE;
  const ctx = canvas.getContext('2d')!,
    image = ctx.createImageData(SIDE, SIDE),
    { height, resolution, minHeight, maxHeight, width } = terrain,
    step = resolution / SIDE,
    metres = width / SIDE,
    range = Math.max(1, maxHeight - Math.max(0, minHeight)),
    at = (x: number, y: number): number => height[Math.min(resolution - 1, Math.floor((Math.min(SIDE - 1, y) + 0.5) * step)) * resolution + Math.min(resolution - 1, Math.floor((Math.min(SIDE - 1, x) + 0.5) * step))];
  for (let y = 0; y < SIDE; y++)
    for (let x = 0; x < SIDE; x++) {
      const h = at(x, y),
        i = (y * SIDE + x) * 4,
        rise = Math.min(1, Math.max(0, h - Math.max(0, minHeight)) / range),
        // Light from the north-west, as on the map.
        light = h <= 0 ? 1 : Math.max(0.6, Math.min(1.25, 1 + ((at(x + 1, y) - h + (at(x, y + 1) - h)) / metres) * 0.7));
      for (let c = 0; c < 3; c++) image.data[i + c] = (h <= 0 ? WATER[c] : LOW[c] + (HIGH[c] - LOW[c]) * rise) * light;
      image.data[i + 3] = 255;
    }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

export class StandIn {
  private readonly element = document.createElement('div');
  private terrain?: TerrainData;
  private picture?: HTMLCanvasElement;

  constructor(private readonly host: HTMLElement) {
    this.element.dataset.standIn = '';
  }

  show(terrain: TerrainData | undefined, paper: string, view: View, w: number, h: number): void {
    this.element.style.cssText = `position:absolute;inset:0;overflow:hidden;background:${paper}`;
    if (terrain !== this.terrain) {
      this.picture?.remove();
      this.picture = terrain && !terrain.caveMask.length ? reliefPicture(terrain) : undefined;
      this.terrain = terrain;
      if (this.picture) this.element.append(this.picture);
    }
    if (this.picture && terrain) {
      const side = terrain.width * view.scale;
      // A flat picture cannot follow a tilted camera: the paper alone waits there.
      this.picture.style.cssText = `position:absolute;left:0;top:0;width:${side}px;height:${side}px;transform:translate(${w / 2 - view.cx * view.scale}px,${h / 2 - view.cy * view.scale}px);visibility:${isTilted(view) ? 'hidden' : 'visible'}`;
    }
    if (!this.element.parentNode) this.host.append(this.element);
  }

  hide(): void {
    if (!this.element.parentNode) return;
    this.element.remove();
    this.picture?.remove();
    this.picture = this.terrain = undefined;
  }
}
