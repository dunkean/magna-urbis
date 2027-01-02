/** The buildings of the gallery without their roof: the map's own plans and rooms (v2/interiors), drawn by the map's shader for opened
 * houses (render/world/openHousesLayer.ts). */
import { housePlan, type PlacedPlan } from '../v2/interiors/housePlan';
import { houseModel, rgb } from '../v2/interiors/model';
import { planForDisplay } from '../v2/interiors/plans';
import { OPEN_HOUSE_FS, OPEN_HOUSE_STRIDE, OPEN_HOUSE_VS } from '../render/world/openHousesLayer';
import { startVolumeProgram, uniformsOf, volumeProgramLinked } from '../render/world/volumes';
import type { StandaloneView } from '../render/world/standaloneBuildings';
import type { Made } from './protocol';

/** Plans asked for together: a row scrolled past is never asked for. */
const TOGETHER = 3;
export interface OpenedHouse {
  /** OPEN_HOUSE_STRIDE floats a vertex about `place`, height second. */
  data: Float32Array;
  place: [number, number];
}
export class Plans {
  /** They go with their building: null where there is nothing to open. */
  private readonly held = new WeakMap<Made, PlacedPlan | null>();
  private readonly asked = new Set<Made>();
  constructor(private readonly changed: () => void) {}
  /** Undefined while it is drawn. */
  of(made: Made): PlacedPlan | null | undefined {
    const known = this.held.get(made),
      house = made.inside?.house;
    if (known !== undefined || !house) return known ?? null;
    if (this.asked.has(made) || this.asked.size >= TOGETHER) return undefined;
    this.asked.add(made);
    void housePlan(house, () => planForDisplay(house.card, 0))
      .catch(() => null)
      .then(plan => {
        this.asked.delete(made);
        // A place without walls has no roof to take off.
        this.held.set(made, plan?.storeys.length && plan.storeys[0].wall !== 0 ? plan : null);
        this.changed();
      });
    return undefined;
  }
  get busy(): boolean {
    return this.asked.size > 0;
  }
}
/** The storey `level` of a building, with what stands under it. */
export function openedHouse({ inside }: Made, plan: PlacedPlan, level: number): OpenedHouse {
  const { house, facade } = inside!,
    storey = Math.min(level, plan.storeys.length - 1),
    model = plan.cutaway?.(storey, false) ?? houseModel(house, plan, storey, rgb(facade), true, false);
  return { data: model.data, place: [model.centre.x, model.centre.y] };
}

const UNIFORMS = ['uProjection', 'uPlace', 'uRise', 'uTop', 'uNight'] as const;
export class OpenedPass {
  private program?: WebGLProgram;
  private u?: ReturnType<typeof uniformsOf<(typeof UNIFORMS)[number]>>;
  private vao?: WebGLVertexArrayObject;
  private buffer?: WebGLBuffer;
  private shown?: OpenedHouse;
  constructor(private readonly gl: WebGL2RenderingContext) {}
  work(): boolean {
    const gl = this.gl;
    if (this.u) return true;
    this.program ??= startVolumeProgram(gl, OPEN_HOUSE_VS, OPEN_HOUSE_FS);
    if (!volumeProgramLinked(gl, this.program, 'Gallery rooms')) return false;
    this.u = uniformsOf(gl, this.program, UNIFORMS);
    this.vao = gl.createVertexArray()!;
    this.buffer = gl.createBuffer()!;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    for (let i = 0; i < 4; i++) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, 3, gl.FLOAT, false, OPEN_HOUSE_STRIDE * 4, i * 12);
    }
    gl.bindVertexArray(null);
    return true;
  }
  draw(house: OpenedHouse, view: StandaloneView): void {
    const gl = this.gl,
      u = this.u!;
    gl.bindVertexArray(this.vao!);
    if (this.shown !== house) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer!);
      gl.bufferData(gl.ARRAY_BUFFER, house.data, gl.STATIC_DRAW);
      this.shown = house;
    }
    gl.useProgram(this.program!);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.depthFunc(gl.LEQUAL);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.BLEND);
    gl.uniformMatrix4fv(u.uProjection, false, view.projection);
    gl.uniform3f(u.uPlace, house.place[0] - view.target[0], house.place[1] - view.target[1], -view.target[2]);
    gl.uniform1f(u.uRise, 1);
    gl.uniform1i(u.uTop, 0);
    gl.uniform1i(u.uNight, 0);
    gl.drawArrays(gl.TRIANGLES, 0, house.data.length / OPEN_HOUSE_STRIDE);
    gl.depthFunc(gl.LESS);
    gl.bindVertexArray(null);
  }
  /** The rooms on the card are let go of with the large view. */
  rest(): void {
    if (!this.shown) return;
    this.gl.bindBuffer(this.gl.ARRAY_BUFFER, this.buffer!);
    this.gl.bufferData(this.gl.ARRAY_BUFFER, 0, this.gl.STATIC_DRAW);
    this.shown = undefined;
  }
  lost(): void {
    this.program = this.u = this.vao = this.buffer = this.shown = undefined;
  }
}
