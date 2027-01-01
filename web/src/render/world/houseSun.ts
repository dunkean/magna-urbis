import { gpuContext } from '../gpu/context';
import type { Allocation } from '../gpu/allocation';
import type { LiveFrame } from '../live/contract';

// Fixed 2 MiB sun map, plus one capped camera depth buffer in Ultra.
// World x,y are horizontal and z is up.
// The same target-relative vertices are used for both projections.
// Trees or yaw can keep the perspective camera active while the houses
// are flat. Below this height the vertex shader separates floors only in
// clip space for visibility. That artificial height must never cast shadows.
export const HOUSE_PLAN_LIFT = 0.05;
export function houseDepthGain(stand: number): number {
  const t = Math.max(0, Math.min(1, (stand - HOUSE_PLAN_LIFT) / (0.6 - HOUSE_PLAN_LIFT)));
  return t * t * (3 - 2 * t);
}

const SIZE = 1024;
export const HOUSE_SUN_HALF_WIDTH = 32;
export function houseSunProjection(direction: readonly number[], out = new Float32Array(16)): Float32Array {
  const [x, y, z] = direction;
  const length = Math.hypot(x, y, z) || 1;
  const h = Math.hypot(x, y);
  const a = h ? -y / h : 1,
    b = h ? x / h : 0;
  // Orthonormal light plane. Nearer the sun means smaller depth.
  const r = 1 / HOUSE_SUN_HALF_WIDTH;
  out.set([a * r, (-z * b * r) / length, -x / (128 * length), 0, b * r, (z * a * r) / length, -y / (128 * length), 0, 0, ((x * b - y * a) * r) / length, -z / (128 * length), 0, 0, 0, 0, 1]);
  return out;
}

/** A box (metres from the camera target) reaches the sun map of `m`. All the triangles of one that does not are clipped. */
export function inSunMap(m: Float32Array, minX: number, minY: number, minZ: number, maxX: number, maxY: number, maxZ: number): boolean {
  for (let row = 0; row < 3; row++) {
    const a = m[row],
      b = m[row + 4],
      c = m[row + 8],
      reach = (Math.abs(a) * (maxX - minX) + Math.abs(b) * (maxY - minY) + Math.abs(c) * (maxZ - minZ)) / 2;
    if (Math.abs((a * (minX + maxX) + b * (minY + maxY) + c * (minZ + maxZ)) / 2) > 1 + reach) return false;
  }
  return true;
}

export class HouseDepth {
  private width = 0;
  private height = 0;
  private depth?: WebGLTexture;
  private target?: WebGLFramebuffer;
  private charge?: Allocation;
  private unavailable = false;
  /** What the map was drawn from (render). */
  private drawn?: unknown[];

  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly camera = false,
  ) {}

  // Units 4 and 5 belong to this layer. Never sample the attached target.
  /** `inputs`: everything the pass reads. While they are those of the sun map held, it is bound as it is. */
  render(frame: LiveFrame, draw: () => void, inputs?: readonly unknown[]): boolean {
    if (this.unavailable) return false;
    const gl = this.gl;
    const drawn = this.drawn;
    if (this.depth && inputs && drawn?.length === inputs.length && inputs.every((input, i) => input === drawn[i])) {
      gl.activeTexture(gl.TEXTURE4);
      gl.bindTexture(gl.TEXTURE_2D, this.depth);
      gl.activeTexture(gl.TEXTURE0);
      return true;
    }
    this.drawn = undefined;
    const ratio = Math.min(1, 1536 / Math.max(frame.width, frame.height));
    const width = this.camera ? Math.max(1, Math.round(frame.width * ratio)) : SIZE;
    const height = this.camera ? Math.max(1, Math.round(frame.height * ratio)) : SIZE;
    if (this.width !== width || this.height !== height) {
      this.dispose();
      this.width = width;
      this.height = height;
    }
    gl.activeTexture(this.camera ? gl.TEXTURE5 : gl.TEXTURE4);
    try {
      if (!this.depth) {
        this.depth = gl.createTexture() ?? undefined;
        this.target = gl.createFramebuffer() ?? undefined;
        if (!this.depth || !this.target) return this.disable();
        gl.bindTexture(gl.TEXTURE_2D, this.depth);
        gl.texStorage2D(gl.TEXTURE_2D, 1, this.camera ? gl.DEPTH_COMPONENT24 : gl.DEPTH_COMPONENT16, width, height);
        for (const param of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, param, gl.NEAREST);
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.target);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.depth, 0);
        gl.drawBuffers([gl.NONE]);
        gl.readBuffer(gl.NONE);
        if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) return this.disable();
        this.charge = gpuContext(gl).ledger.charge({ owner: this.camera ? 'houses:ao' : 'houses:sun', priority: 'required', format: this.camera ? 'DEPTH_COMPONENT24' : 'DEPTH_COMPONENT16', width, height });
      } else gl.bindFramebuffer(gl.FRAMEBUFFER, this.target!);
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.viewport(0, 0, width, height);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      if (!this.camera) gl.polygonOffset(1.2, 2);
      draw();
      this.drawn = inputs?.slice();
    } finally {
      gl.polygonOffset(-1, -2);
      gl.bindFramebuffer(gl.FRAMEBUFFER, frame.target);
      gl.viewport(0, 0, frame.width, frame.height);
      gl.bindTexture(gl.TEXTURE_2D, this.depth ?? null);
      gl.activeTexture(gl.TEXTURE0);
    }
    return true;
  }
  private disable(): false {
    this.unavailable = true;
    this.dispose();
    return false;
  }
  dispose(): void {
    this.charge?.release();
    if (this.target) this.gl.deleteFramebuffer(this.target);
    if (this.depth) this.gl.deleteTexture(this.depth);
    this.target = this.depth = this.charge = this.drawn = undefined;
  }
}
