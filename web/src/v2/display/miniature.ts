/** Miniature of the GPU material root (read back once per revision) and retained water. */
import type { DisplayParts, ViewStatus } from './contract';
import type { MapState } from './mapState';

export class Miniature {
  private readonly canvas = document.createElement('canvas');
  /** True when the last miniature had its map content (cached ground/vectors) and no work was pending: otherwise it must be drawn again. */
  complete = false;

  constructor(
    private readonly map: MapState,
    private readonly parts: DisplayParts,
    private readonly view: ViewStatus,
    private readonly pendingWork: () => number,
  ) {}

  draw(size: number): HTMLCanvasElement {
    const width = this.map.world!.mapSize,
      { ground, water } = this.parts;
    const canvas = this.canvas;
    // While the view moves the miniature keeps its last drawing: it costs as much as a full frame, and the page asks
    // for it again every 350 ms until it is complete, which a moving view (its picture at rest owed) never lets it be.
    if (canvas.width === size && canvas.height === size && this.view.busy()) {
      this.complete = false;
      return canvas;
    }
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.fillStyle = this.map.paper;
    ctx.fillRect(0, 0, size, size);
    const root = ground.miniGround();
    if (root) ctx.drawImage(root, 0, 0, size, size);

    const scale = size / width;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    water.ink?.paint(ctx, scale);
    this.complete = (!!root || !!water.ink || this.map.webglUnavailable) && this.pendingWork() - this.view.pendingViewOnly() <= 0;
    return canvas;
  }
}
