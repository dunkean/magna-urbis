import { gpuContext } from '../gpu/context';
import { createRenderbuffer, createTexture, framebufferComplete, type Created, type TargetFailure } from '../gpu/targets';
import type { LiveFrame } from './contract';
import type { Rect4 } from '../view';

/** Pixel bounds in framebuffer coordinates (bottom left origin). */
export type GroupBounds = [left: number, bottom: number, right: number, top: number];

export function groupBounds(frame: LiveFrame, bounds?: Rect4): GroupBounds {
  const { width, height } = frame;
  if (!bounds) return [0, 0, width, height];
  const [sx, sy, tx, ty] = frame.worldToPixel;
  const left = Math.max(0, Math.floor(bounds.minX * sx + tx));
  const right = Math.min(width, Math.ceil(bounds.maxX * sx + tx));
  const bottom = Math.max(0, height - Math.ceil(bounds.maxY * sy + ty));
  const top = Math.min(height, height - Math.floor(bounds.minY * sy + ty));
  return [left, bottom, right, top].every(Number.isFinite) ? [left, bottom, right, top] : [0, 0, width, height];
}

export interface GroupTarget {
  readonly fbo: WebGLFramebuffer;
  readonly resolve: WebGLFramebuffer;
  readonly texture: WebGLTexture;
  readonly width: number;
  readonly height: number;
  readonly samples: number;
}

type Storage<T> = Extract<Created<T>, { ok: true }>;
interface Group extends GroupTarget {
  color: Storage<WebGLRenderbuffer> | undefined;
  depth: Storage<WebGLRenderbuffer>;
  image: Storage<WebGLTexture>;
}

export type IsolatedGroup = ReturnType<typeof createIsolatedGroup>;

/** One reusable real-size target. Single-sample draws go straight into the texture that will be sampled or read back. */
export function createIsolatedGroup(gl: WebGL2RenderingContext, owner: string) {
  let group: Group | undefined;
  let rejectedWidth = 0,
    rejectedHeight = 0;
  const rejected = new Map<number, TargetFailure>();
  const ledger = gpuContext(gl).ledger;

  const release = (target: Group, lost: boolean): void => {
    if (!lost) {
      gl.deleteFramebuffer(target.fbo);
      if (target.samples > 1) gl.deleteFramebuffer(target.resolve);
      if (target.color) gl.deleteRenderbuffer(target.color.handle);
      gl.deleteRenderbuffer(target.depth.handle);
      gl.deleteTexture(target.texture);
    }
    target.color?.allocation.release();
    target.depth.allocation.release();
    target.image.allocation.release();
  };

  function allocate(width: number, height: number, samples: number): Group | TargetFailure {
    const multisampled = samples > 1;
    const priority = 'required';
    let depth: Storage<WebGLRenderbuffer> | undefined, color: Storage<WebGLRenderbuffer> | undefined, image: Storage<WebGLTexture> | undefined;
    let fbo: WebGLFramebuffer | null = null,
      resolve: WebGLFramebuffer | null = null;
    let complete = false;
    try {
      const storage = createRenderbuffer(gl, { owner, priority, width, height, samples, format: 'DEPTH24_STENCIL8' });
      if (!storage.ok) return storage.reason;
      depth = storage;
      if (multisampled) {
        const storage = createRenderbuffer(gl, { owner, priority, width, height, samples, format: 'RGBA8' });
        if (!storage.ok) return storage.reason;
        color = storage;
      }
      const texture = createTexture(gl, { owner: multisampled ? `${owner}:resolve` : owner, priority, width, height, format: 'RGBA8', filter: 'nearest' });
      if (!texture.ok) return texture.reason;
      image = texture;
      fbo = gl.createFramebuffer();
      resolve = multisampled ? gl.createFramebuffer() : fbo;
      if (!fbo || !resolve) return 'create';

      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      if (color) gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, color.handle);
      else gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, image.handle, 0);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_STENCIL_ATTACHMENT, gl.RENDERBUFFER, depth.handle);
      if (!framebufferComplete(gl, fbo)) return 'incomplete';
      if (multisampled) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, resolve);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, image.handle, 0);
        if (!framebufferComplete(gl, resolve)) return 'incomplete';
      }
      if (gl.isContextLost()) return 'lost';
      complete = true;
      return { fbo, resolve, texture: image.handle, color, depth, image, width, height, samples };
    } finally {
      if (!gl.isContextLost()) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        if (!complete) {
          if (fbo) gl.deleteFramebuffer(fbo);
          if (resolve && resolve !== fbo) gl.deleteFramebuffer(resolve);
          if (color) gl.deleteRenderbuffer(color.handle);
          if (depth) gl.deleteRenderbuffer(depth.handle);
          if (image) gl.deleteTexture(image.handle);
        }
      }
      if (!complete) {
        color?.allocation.release();
        depth?.allocation.release();
        image?.allocation.release();
      }
    }
  }

  return {
    /** The target of exactly this size and sample count, allocated if needed (the previous one is released). */
    ensure(width: number, height: number, samples = 1): GroupTarget | undefined {
      if (group?.samples === samples && group.width === width && group.height === height) return group;
      if (width !== rejectedWidth || height !== rejectedHeight) {
        rejected.clear();
        rejectedWidth = width;
        rejectedHeight = height;
      }
      if (rejected.has(samples)) return;
      if (samples > 1 && !ledger.fits(width * height * (8 * samples + 4))) return;
      const next = allocate(width, height, samples);
      if (typeof next === 'string') {
        if (next !== 'lost' && next !== 'budget') rejected.set(samples, next);
        return;
      }
      if (group) release(group, false);
      group = next;
      return next;
    },
    /** The target held now, if any. */
    target(): GroupTarget | undefined {
      return group;
    },
    rejected(width: number, height: number, samples = 1): boolean {
      return width === rejectedWidth && height === rejectedHeight && rejected.has(samples);
    },
    drop(): void {
      if (group) release(group, gl.isContextLost());
      group = undefined;
      rejected.clear();
    },
    contextLost(): void {
      if (group) release(group, true);
      group = undefined;
      rejected.clear();
    },
  };
}
