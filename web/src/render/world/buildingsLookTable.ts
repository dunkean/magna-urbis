/**
 * The colours of the tilted view's buildings in one look: a float texture of LOOK_TABLE_WIDTH slots per row, read once
 * per vertex by WORLD_BUILDING_VS. The meshes carry colour slots (buildingsMesh.ts BuildingColorSlots), never a colour,
 * so another style, season or ambience fills another table on the CPU (slotLooks, a few microseconds a slot) and keeps
 * every mesh. A table grows with the slots of the levels built since, uploaded by rows: no upload per frame.
 */
import { slotLooks, LOOK_TABLE_WIDTH, type BuildingColorSlots, type BuildingPaint } from './buildingsMesh';
import { cityPaletteLook } from '../style/cityPalette';

/** Slots filled between two looks at the clock. */
const FILL_CHUNK = 512;

export class BuildingLookTable {
  /** Four floats a slot (slotLooks), whole rows. */
  data = new Float32Array(0);
  /** Slots filled, and those on the GPU. */
  filled = 0;
  private uploaded = 0;
  private rows = 0;
  private readonly reused = new Set<number>();
  private readonly dirtyRows = new Set<number>();
  /** The next slot to paint again (repaint). */
  private repainted = Infinity;
  texture?: WebGLTexture;
  readonly inset: boolean;
  private readonly width: number;

  constructor(
    /** The look (buildingsLayer.ts appearance key). */
    readonly key: string,
    /** Its paint, for the slots still to fill: a new look object with the same key paints the same. */
    public paint: BuildingPaint,
  ) {
    this.inset = !!cityPaletteLook(paint.look?.frame.palette).houseInset;
    this.width = this.inset ? LOOK_TABLE_WIDTH * 2 : LOOK_TABLE_WIDTH;
  }

  invalidate(index: number): void {
    if (index < this.filled) this.reused.add(index);
  }

  /** Fills the slots added since, until `deadline` (performance.now()); true once every slot has its paint. */
  fill(slots: BuildingColorSlots, deadline: number): boolean {
    const count = slots.length;
    if ((this.data.length / this.width / 4) * LOOK_TABLE_WIDTH < count) {
      const rows = Math.max(1, 2 ** Math.ceil(Math.log2(Math.ceil(count / LOOK_TABLE_WIDTH)))),
        grown = new Float32Array(rows * this.width * 4);
      grown.set(this.data);
      this.data = grown;
    }
    let repainted = 0;
    for (const index of this.reused) {
      slotLooks(slots, index, index + 1, this.paint, this.data, this.inset);
      this.reused.delete(index);
      this.dirtyRows.add(Math.floor(index / LOOK_TABLE_WIDTH));
      if (++repainted % FILL_CHUNK === 0 && performance.now() >= deadline) return false;
    }
    while (this.filled < count) {
      const to = Math.min(count, this.filled + FILL_CHUNK);
      slotLooks(slots, this.filled, to, this.paint, this.data, this.inset);
      this.filled = to;
      if (to < count && performance.now() >= deadline) return false;
    }
    return true;
  }

  /** The table goes on with another composition of the same town (an edit) in the same look: its paint stays on screen
   * and `repaint` goes through it again. */
  carry(paint: BuildingPaint): void {
    this.paint = paint;
    this.repainted = 0;
  }

  /** Paints a carried table again until `deadline`, for the few buildings the town looks at differently after the edit;
   * true once every slot was seen. The rows that changed go with the next upload. */
  repaint(slots: BuildingColorSlots, deadline: number): boolean {
    while (this.repainted < this.filled) {
      const row = Math.floor(this.repainted / LOOK_TABLE_WIDTH),
        from = row * this.width * 4,
        to = from + this.width * 4,
        before = this.data.slice(from, to);
      slotLooks(slots, this.repainted, Math.min(this.filled, (row + 1) * LOOK_TABLE_WIDTH), this.paint, this.data, this.inset);
      this.repainted = (row + 1) * LOOK_TABLE_WIDTH;
      for (let i = from; i < to; i++)
        if (!Object.is(this.data[i], before[i - from])) {
          this.dirtyRows.add(row);
          break;
        }
      if (this.repainted < this.filled && performance.now() >= deadline) return false;
    }
    this.repainted = Infinity;
    return true;
  }

  /** Rows painted again and not yet on the GPU. */
  get stale(): boolean {
    return this.dirtyRows.size > 0;
  }

  /** Uploads the rows filled since: the whole table when it grew. */
  upload(gl: WebGL2RenderingContext, noteSubmission?: () => void): void {
    const rows = this.data.length / 4 / this.width;
    if (!rows || (this.texture && this.rows === rows && this.uploaded === this.filled && !this.dirtyRows.size)) return;
    gl.activeTexture(gl.TEXTURE2);
    if (!this.texture || this.rows !== rows) {
      if (!this.texture) {
        this.texture = gl.createTexture()!;
        gl.bindTexture(gl.TEXTURE_2D, this.texture);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      } else gl.bindTexture(gl.TEXTURE_2D, this.texture);
      noteSubmission?.();
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, this.width, rows, 0, gl.RGBA, gl.FLOAT, this.data);
      this.rows = rows;
    } else {
      const first = Math.floor(this.uploaded / LOOK_TABLE_WIDTH),
        last = Math.ceil(this.filled / LOOK_TABLE_WIDTH);
      gl.bindTexture(gl.TEXTURE_2D, this.texture);
      noteSubmission?.();
      if (this.uploaded < this.filled) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, first, this.width, last - first, gl.RGBA, gl.FLOAT, this.data, first * this.width * 4);
      for (const row of this.dirtyRows) if (this.uploaded === this.filled || row < first || row >= last) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, row, this.width, 1, gl.RGBA, gl.FLOAT, this.data, row * this.width * 4);
    }
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
    this.uploaded = this.filled;
    this.dirtyRows.clear();
  }

  get bytes(): number {
    return this.rows * this.width * 16;
  }

  /** The context is gone: the next upload makes the texture again. */
  lost(): void {
    this.texture = undefined;
    this.rows = this.uploaded = 0;
  }

  dispose(gl: WebGL2RenderingContext): void {
    if (this.texture) gl.deleteTexture(this.texture);
    this.lost();
  }
}
