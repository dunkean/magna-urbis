import type { TerrainHeights } from './heights';

/** Streaming checks terrain even for blocks which never enter the view.
 * Cache their centre samples independently of uploaded plant geometry.
 * The rolling square has a fixed footprint, including on 100 km maps. */
export class BlockHeights {
  private readonly tags: Float64Array;
  private readonly levels: Float64Array;
  private relief?: TerrainHeights;
  private revision?: number;
  private shape?: TerrainHeights['shape'];
  private bed?: TerrainHeights['riverBed'];

  constructor(
    private readonly metres: number,
    private readonly side: number,
  ) {
    this.tags = new Float64Array(side * side);
    this.levels = new Float64Array(side * side);
  }

  sync(terrain?: TerrainHeights): boolean {
    if (terrain === this.relief && terrain?.revision === this.revision && terrain?.shape === this.shape && terrain?.riverBed === this.bed) return false;
    this.relief = terrain;
    this.revision = terrain?.revision;
    this.shape = terrain?.shape;
    this.bed = terrain?.riverBed;
    this.tags.fill(0);
    return true;
  }

  at(bx: number, by: number): number {
    const index = (by % this.side) * this.side + (bx % this.side);
    const tag = by * 65536 + bx + 1;
    if (this.tags[index] !== tag) {
      this.levels[index] = this.relief!.heightAt((bx + 0.5) * this.metres, (by + 0.5) * this.metres);
      this.tags[index] = tag;
    }
    return this.levels[index];
  }
}
