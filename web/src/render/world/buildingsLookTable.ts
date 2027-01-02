/**
 * The colours of the tilted view's buildings in one look: a float texture of LOOK_TABLE_WIDTH slots per row, read once
 * per vertex by WORLD_BUILDING_VS. The meshes carry colour slots (buildingsMesh.ts BuildingColorSlots), never a colour,
 * so another style, season or ambience fills another table on the CPU (slotLooks, a few microseconds a slot) and keeps
 * every mesh. A table grows with the slots of the levels built since, uploaded by rows: no upload per frame.
 */
import { slotLooks, LOOK_TABLE_WIDTH, type BuildingPaint } from './buildingsMesh';
import type { BuildingColorSlots, ColorSlot } from './buildingsSlots';
import { cityPaletteLook } from '../style/cityPalette';

const sameMaterials = (a: BuildingPaint['materials'], b: BuildingPaint['materials']): boolean => a === b || (a.length === b.length && a.every((material, i) => material === b[i]));

/** Whether two sources of a slot paint the same: a town item copied because the lots before its own left the town
 * (city/model/buildingsReuse.ts) differs by the rank of its lot alone, which no colour reads. */
function samePaint(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
  const [was, now] = [a, b] as Record<string, unknown>[];
  for (const key in now) if (key !== 'parcel' && now[key] !== was[key]) return false;
  for (const key in was) if (!(key in now)) return false;
  return true;
}

/** Slots filled between two looks at the clock. */
const FILL_CHUNK = 512;

export class BuildingLookTable {
  /** Four floats a slot (slotLooks), whole rows. */
  data = new Float32Array(0);
  /** Slots filled, and those on the GPU. */
  filled = 0;
  private uploaded = 0;
  /** Counts the uploads: the same number, the same colours and hidden faces on the GPU. */
  revision = 0;
  private rows = 0;
  /** Slots to paint again: as they come, then in order from `next` on, those of a building together. */
  private reused: number[] = [];
  private sorted = new Uint32Array(0);
  private next = 0;
  private readonly dirtyRows = new Set<number>();
  /** The next slot to paint again (repaint). */
  private repainted = Infinity;
  /** What each slot was last painted from, besides the look the key names: the town item of its building
   * (city/model/buildingsReuse.ts keeps those an edit left alone), or the paint of the structures, and the snow line. */
  private readonly sources: unknown[] = [];
  private readonly snowLines: (number | undefined)[] = [];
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
    if (index < this.filled) this.reused.push(index);
  }

  private sourceOf(building: ColorSlot['building']): unknown {
    return this.paint.look?.item(building.id) ?? this.paint.structureColor;
  }

  private paintSlots(slots: BuildingColorSlots, from: number, to: number): void {
    slotLooks(slots, from, to, this.paint, this.data, this.inset);
    let last: ColorSlot['building'] | undefined, source: unknown, snow: number | undefined;
    for (let i = from; i < to; i++) {
      const building = slots.list[i]?.building;
      if (building && building !== last) {
        last = building;
        source = this.sourceOf(building);
        snow = this.paint.snowAltitudes.get(building.id);
      }
      this.sources[i] = building && source;
      this.snowLines[i] = building && snow;
    }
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
    while (this.next < this.sorted.length || this.reused.length) {
      if (this.next === this.sorted.length) {
        this.sorted = Uint32Array.from(this.reused).sort();
        this.reused = [];
        this.next = 0;
      }
      const from = this.sorted[this.next++],
        last = Math.min(count, from + FILL_CHUNK);
      let to = from + 1;
      while (to < last && this.sorted[this.next] <= to) if (this.sorted[this.next++] === to) to++;
      this.paintSlots(slots, from, to);
      for (let row = Math.floor(from / LOOK_TABLE_WIDTH); row * LOOK_TABLE_WIDTH < to; row++) this.dirtyRows.add(row);
      if (performance.now() >= deadline) return false;
    }
    while (this.filled < count) {
      const to = Math.min(count, this.filled + FILL_CHUNK);
      this.paintSlots(slots, this.filled, to);
      this.filled = to;
      if (to < count && performance.now() >= deadline) return false;
    }
    return true;
  }

  /** The table goes on with another composition of the same town (an edit) in the same look: its paint stays on screen
   * and `repaint` goes through it again. */
  carry(paint: BuildingPaint): void {
    const { appearance, materials } = this.paint;
    if (!sameMaterials(materials, paint.materials) || JSON.stringify(appearance) !== JSON.stringify(paint.appearance)) this.sources.length = 0;
    this.paint = paint;
    this.repainted = 0;
  }

  /** Paints a carried table again until `deadline`, for the few buildings the town looks at differently after the edit;
   * true once every slot was seen. The rows that changed go with the next upload. */
  repaint(slots: BuildingColorSlots, deadline: number): boolean {
    let last: ColorSlot['building'] | undefined, source: unknown, snow: number | undefined, matched: unknown;
    /** The first slot from `at` on whose paint holds (or does not). */
    const seek = (at: number, end: number, held: boolean): number => {
      for (; at < end; at++) {
        const building = slots.list[at]?.building;
        if (building && building !== last) {
          last = building;
          source = this.sourceOf(building);
          snow = this.paint.snowAltitudes.get(building.id);
          matched = source;
        }
        let holds = !building;
        if (building && at in this.sources && this.snowLines[at] === snow) {
          const painted = this.sources[at];
          holds = painted === matched || samePaint(painted, source);
          if (holds) {
            matched = painted;
            this.sources[at] = source;
          }
        }
        if (holds === held) break;
      }
      return at;
    };
    while (this.repainted < this.filled) {
      const row = Math.floor(this.repainted / LOOK_TABLE_WIDTH),
        end = Math.min(this.filled, (row + 1) * LOOK_TABLE_WIDTH);
      let at = seek(this.repainted, end, false);
      this.repainted = (row + 1) * LOOK_TABLE_WIDTH;
      if (at >= end) continue;
      const from = row * this.width * 4,
        to = from + this.width * 4,
        before = this.data.slice(from, to);
      while (at < end) {
        const stop = seek(at, end, true);
        this.paintSlots(slots, at, stop);
        at = seek(stop, end, false);
      }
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
    this.revision++;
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
