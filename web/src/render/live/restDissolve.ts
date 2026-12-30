/** The picture of a view that has just stopped changes into its resting one: sharper tiles, the final detail levels, the
 * placed names. Each change replaced part of the picture in one frame. For a short while after the camera last moved, the
 * frames of the same camera dissolve into the picture on screen instead. A moving view is presented as drawn. */
import type { View } from '../view';
import { gpuContext } from '../gpu/context';
import { createTexture, framebufferComplete } from '../gpu/targets';
import type { RasterQuad } from './rasterQuad';

/** Time constant of the dissolve, and the longest time a late frame may advance it. */
const FADE_MS = 70,
  STEP_MS = 34;
/** The dissolve runs this long after the camera stopped, and after the last frame that still owed a tile or a layer. It
 * catches up with the frames over its last part, so that its end shows nothing. */
const STOP_MS = 480,
  OWED_MS = 320,
  CATCH_UP_MS = 160;
/** Later changes are no longer the end of a gesture: they show at once. */
const LONGEST_MS = 2500;

export class RestDissolve {
  private picture?: { texture: WebGLTexture; fbo: WebGLFramebuffer; width: number; height: number; allocation: { release(): void } };
  private refused = '';
  private readonly pose = new Float64Array(9).fill(NaN);
  private readonly next = new Float64Array(9);
  private movedAt = -Infinity;
  private owedAt = -Infinity;
  private at = 0;
  /** `picture` holds what is on screen. */
  running = false;

  constructor(private readonly gl: WebGL2RenderingContext) {}

  /** A frame of `view` is about to be drawn; `shown` holds the picture on screen, if it still exists. */
  begin(view: View, width: number, height: number, now: number, shown: WebGLFramebuffer | undefined): void {
    const next = this.next;
    next[0] = view.cx;
    next[1] = view.cy;
    next[2] = view.scale;
    next[3] = view.pitch ?? 0;
    next[4] = view.yaw ?? 0;
    next[5] = view.eye ?? -1;
    next[6] = view.eye === undefined ? 0 : 1;
    next[7] = width;
    next[8] = height;
    let same = true;
    for (let i = 0; i < next.length; i++)
      if (this.pose[i] !== next[i]) {
        same = false;
        this.pose[i] = next[i];
      }
    if (!same) {
      this.movedAt = now;
      this.owedAt = -Infinity;
      this.running = false;
      return;
    }
    if (this.running || !shown || now - this.movedAt > STOP_MS) return;
    const picture = this.ensure(width, height);
    if (!picture) return;
    const gl = this.gl;
    gl.disable(gl.SCISSOR_TEST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, shown);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, picture.fbo);
    gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    this.at = now;
    this.running = true;
  }

  private remaining(now: number): number {
    return Math.min(Math.max(this.movedAt + STOP_MS, this.owedAt + OWED_MS), this.movedAt + LONGEST_MS) - now;
  }

  /** Only replace a local fade while the full picture is still blending at
   * normal speed. Near the end the blend can jump straight to its target. */
  coversRefinement(now: number): boolean {
    return this.running && this.remaining(now) > CATCH_UP_MS;
  }

  /** The picture to present for the frame just drawn into `drawn`. `owed`: the frame still misses a tile or a layer.
   * Leaves the picture's framebuffer bound. */
  mix(quad: RasterQuad, drawn: WebGLTexture, now: number, owed: boolean): WebGLTexture {
    if (!this.running) return drawn;
    if (owed) this.owedAt = now;
    const left = this.remaining(now);
    if (left <= 0) {
      this.running = false;
      return drawn;
    }
    const gl = this.gl,
      picture = this.picture!,
      share = 1 - Math.exp(-Math.min(STEP_MS, Math.max(0, now - this.at)) / (FADE_MS * Math.min(1, left / CATCH_UP_MS)));
    this.at = now;
    gl.bindFramebuffer(gl.FRAMEBUFFER, picture.fbo);
    gl.viewport(0, 0, picture.width, picture.height);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    quad.draw(drawn, -1, -1, 1, 1, share);
    return picture.texture;
  }

  private ensure(width: number, height: number): RestDissolve['picture'] {
    if (this.picture?.width === width && this.picture.height === height) return this.picture;
    this.release();
    const size = `${width}x${height}`;
    if (this.refused === size) return undefined;
    const gl = this.gl;
    // Without room for it the frames show as drawn.
    const image = gpuContext(gl).ledger.fits(width * height * 4) ? createTexture(gl, { owner: 'compositor:rest', priority: 'required', width, height, format: 'RGBA8', filter: 'nearest' }) : undefined;
    const fbo = image?.ok ? gl.createFramebuffer() : null;
    if (!image?.ok) return undefined;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, image.handle, 0);
    if (!fbo || !framebufferComplete(gl, fbo)) {
      this.refused = size;
      gl.deleteFramebuffer(fbo);
      gl.deleteTexture(image.handle);
      image.allocation.release();
      return undefined;
    }
    return (this.picture = { texture: image.handle, fbo, width, height, allocation: image.allocation });
  }

  /** Forgets the picture; `lost`: its handles died with the context. */
  release(lost = false): void {
    this.running = false;
    if (!this.picture) return;
    if (!lost) {
      this.gl.deleteFramebuffer(this.picture.fbo);
      this.gl.deleteTexture(this.picture.texture);
    }
    this.picture.allocation.release();
    this.picture = undefined;
  }
}
