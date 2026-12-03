import { TOWN_ROAD_BEDS, townRoadBedExtent, townRoadBedKey, townRoadBedPixels } from '../../roadStyle';
import { ROAD_GRID } from '../../roadTerrain';
import { groundRoadLook } from '../../composition';
import type { CityGlLiveLook } from './styleTables';

/** Road pigment follows the retained land classes, climate and relief along each street. */
export class StreetBeds {
  private key = '';
  private target?: { texture: WebGLTexture; inverseSize: number; layers: Int32Array; count: number };
  constructor(private readonly gl: WebGL2RenderingContext) {}

  keyFor(live: CityGlLiveLook | undefined, mask: number): string {
    const key = mask && live && groundRoadLook(live.roadLook) && townRoadBedKey(live.emphasis, live.roadLook === 'rendered', !!live.cave);
    return key ? key + '|' + mask : '';
  }
  ready(key: string): boolean {
    return !key || key === this.key;
  }
  get(key: string) {
    return key && key === this.key ? this.target : undefined;
  }
  *prepare(live: CityGlLiveLook | undefined, mask: number): Generator<void, void> {
    const key = this.keyFor(live, mask);
    if (!key || key === this.key || !live) return;
    const gl = this.gl;
    const texture = gl.createTexture();
    if (!texture) return;
    const bind = (): void => {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, texture);
    };
    let complete = false;
    try {
      bind();
      const layers = new Int32Array(TOWN_ROAD_BEDS.length);
      const classes = TOWN_ROAD_BEDS.map((_, i) => i).filter(i => mask & (1 << i));
      gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RGBA8, ROAD_GRID, ROAD_GRID, classes.length);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      for (const [layer, id] of classes.entries()) {
        layers[id] = layer;
        const rank = TOWN_ROAD_BEDS[id];
        if (this.keyFor(live, mask) !== key || gl.isContextLost()) return;
        const pixels = townRoadBedPixels(rank, live.emphasis, live.roadLook === 'rendered', !!live.cave);
        if (!pixels) return;
        bind();
        gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, layer, ROAD_GRID, ROAD_GRID, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        yield;
      }
      if (this.keyFor(live, mask) !== key || gl.isContextLost()) return;
      this.dispose();
      this.target = { texture, inverseSize: 1 / townRoadBedExtent(), layers, count: classes.length };
      this.key = key;
      complete = true;
    } finally {
      if (!complete) gl.deleteTexture(texture);
    }
  }
  get bytes(): number {
    return this.target ? ROAD_GRID ** 2 * 4 * this.target.count : 0;
  }
  dispose(): void {
    if (this.target) this.gl.deleteTexture(this.target.texture);
    this.target = undefined;
    this.key = '';
  }
}
