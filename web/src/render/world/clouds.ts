/** A distant sky behind the landscape and a thin, transparent cloud deck seen from above.
 * Both share one bounded march target. The second pass reads the scene's depth through the depth test. */
import { createTexture } from '../gpu/targets';
import { gpuContext } from '../gpu/context';
import { resetLiveState, type LiveFrame } from '../live/contract';
import type { MaterialLight } from '../live/materialLight';
import { startVolumeProgram, uniformsOf, volumeProgramLinked, NIGHT_HAZE, VOLUME_HAZE, VOLUME_LIGHT } from './volumes';
import { releaseWorldTexture, type WorldTexture } from './worldTexture';
import march from './clouds.glsl?raw';

const W = 768,
  H = 384;
/** Reserve the noise and the march target together. A temporary lack of
 * headroom while ground tiles load must not disable the sky for this map. */
export function cloudResolution(available: number): number {
  const room = available - 256 * 256 * 2;
  return room >= W * H * 4 ? 1 : room >= W * H ? 0.5 : 0;
}
const vertex = `#version 300 es
out vec2 uv;
void main(){
  uv=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
  gl_Position=vec4(uv*2.-1.,0.,1.);
}`;
const enlarge = `#version 300 es
precision highp float;
uniform sampler2D uSky;
uniform vec2 uExtent;
uniform vec4 uPlane;
in vec2 uv;
out vec4 colour;
void main(){
  vec2 size=vec2(textureSize(uSky,0));
  colour=texture(uSky,clamp(uv*uExtent,vec2(.5),uExtent-.5)/size);
  // Reciprocal depth of the horizontal cloud plane is affine in screen y.
  gl_FragDepth=clamp(uPlane.w-uPlane.z*(uPlane.x+uv.y*uPlane.y),0.,1.);
}`;

/** The camera never rolls, so the horizon is horizontal. Pixel coordinates start at the bottom in GL. */
export function cloudStrip(width: number, height: number, focal: number, pitch: number, light: boolean) {
  if (pitch <= 0 || !width || !height) return;
  const bottom = Math.max(0, Math.floor(height / 2 + focal / Math.tan(pitch)));
  if (bottom >= height) return;
  const ratio = light ? 0.5 : 1;
  return { bottom, w: Math.min(W * ratio, Math.ceil(width / 2)), h: Math.min(H * ratio, Math.ceil((height - bottom) / 2)) };
}

// Terrain clearance can lift the orbit eye and change its effective pitch.
function visibleStrip({ width, height, camera, quality }: LiveFrame) {
  return cloudStrip(width, height, camera.focal, Math.atan2(camera.up[2], -camera.forward[2]), quality === 'light');
}

/** Height above the camera target, also valid for an overhead map (its eye is virtual).
 * Small local maps get a lower deck so that they can show patches of cloud when fitted. */
function orbitDeck({ camera, width, height, quality }: LiveFrame, side: number) {
  const altitude = camera.eye[2] - camera.target[2];
  // Raise the orbital deck without stretching the clouds or changing the free-eye sky.
  const size = Math.min(900, Math.max(300, side * 0.18));
  const level = camera.free ? size : size * 1.6;
  const clearance = (altitude - level) / size;
  if (clearance <= 0.24 || camera.forward[2] - (camera.up[2] * height) / (2 * camera.focal) >= 0) return;
  const gain = Math.min(1, (clearance - 0.24) / (camera.free ? 1.25 : 0.8));
  const ratio = quality === 'light' ? 0.5 : 1;
  return { altitude, level, size, gain: gain * gain * (3 - 2 * gain), w: Math.min(576 * ratio, Math.ceil(width / 2)), h: Math.min(320 * ratio, Math.ceil(height / 2)), bottom: 0 };
}

/** A continuous 3D value field in one filtered RG fetch. Green at (x,y) is red one slice ahead. */
export function cloudNoise(): Uint8Array {
  const values = new Uint8Array(256 * 256 * 2);
  let hash = 147973;
  for (let i = 0; i < values.length; i += 2) {
    hash ^= hash << 13;
    hash ^= hash >>> 17;
    hash ^= hash << 5;
    values[i] = hash >>> 24;
  }
  for (let y = 0; y < 256; y++)
    for (let x = 0; x < 256; x++) {
      values[(y * 256 + x) * 2 + 1] = values[(((y + 17) & 255) * 256 + ((x + 37) & 255)) * 2];
    }
  return values;
}

/** While other frames arrive, use their timestamps directly. At rest request just two compositions a second.
 * Pause time as well as work when the sky disappears. */
export class CloudWind {
  private timer?: ReturnType<typeof setTimeout>;
  private previous?: number;
  private seconds = 0;
  private readonly motion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
  private wake?: () => void;
  private resume = (): void => {
    this.previous = undefined;
    if (!document.hidden) this.wake?.();
  };

  advance(now: number, redraw: () => void): number {
    clearTimeout(this.timer);
    if (!this.wake) {
      document.addEventListener('visibilitychange', this.resume);
      this.motion?.addEventListener('change', this.resume);
    }
    this.wake = redraw;
    if (document.hidden || this.motion?.matches) this.previous = undefined;
    else {
      this.seconds += Math.max(0, Math.min(1, (now - (this.previous ?? now)) / 1000));
      this.previous = now;
      this.timer = setTimeout(() => {
        if (!document.hidden && !this.motion?.matches) redraw();
      }, 500);
    }
    return this.seconds;
  }

  pause(): void {
    if (!this.wake) return;
    clearTimeout(this.timer);
    this.previous = this.wake = undefined;
    document.removeEventListener('visibilitychange', this.resume);
    this.motion?.removeEventListener('change', this.resume);
  }
}

const names = ['uForward', 'uUp', 'uRight', 'uOrigin', 'uWind', 'uOrbit', 'uCloudSize', 'uSun', 'uHaze', 'uPaper', 'uNight'] as const;

export class CloudSky {
  readonly wind = new CloudWind();
  private volume?: WebGLProgram;
  private copy?: WebGLProgram;
  private framebuffer?: WebGLFramebuffer;
  private noise?: WorldTexture;
  private sky?: WorldTexture;
  private uniforms?: Record<(typeof names)[number], WebGLUniformLocation | null>;
  private extent?: WebGLUniformLocation | null;
  private plane?: WebGLUniformLocation | null;
  private failed = false;
  private resolution = 1;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly redraw: () => void,
  ) {}

  /** Link and allocate only on a compositor work slice, never in the presentation path. */
  work(frame: LiveFrame, side: number): boolean {
    if (this.failed || this.uniforms || (!visibleStrip(frame) && !orbitDeck(frame, side))) return false;
    const gl = this.gl;
    this.resolution = cloudResolution(gpuContext(gl).ledger.available());
    if (!this.resolution) return false;
    resetLiveState(gl, frame.target, frame.width, frame.height);
    try {
      if (!this.prepare()) return true;
      this.redraw();
    } catch (error) {
      this.failed = true;
      this.dispose();
      console.warn('Volumetric clouds unavailable', error);
    } finally {
      resetLiveState(gl, frame.target, frame.width, frame.height);
    }
    return false;
  }

  private prepare(): boolean {
    const gl = this.gl;
    this.volume ??= startVolumeProgram(gl, vertex, march);
    this.copy ??= startVolumeProgram(gl, vertex, enlarge);
    if (!volumeProgramLinked(gl, this.volume, 'Clouds') || !volumeProgramLinked(gl, this.copy, 'Sky')) return false;
    const noise = createTexture(gl, { owner: 'world:cloudNoise', priority: 'optional', format: 'RG8', width: 256, height: 256 });
    if (!noise.ok) throw new Error(noise.reason);
    this.noise = noise;
    gl.bindTexture(gl.TEXTURE_2D, noise.handle);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 256, 256, gl.RG, gl.UNSIGNED_BYTE, cloudNoise());
    const sky = createTexture(gl, { owner: 'world:cloudSky', priority: 'optional', format: 'RGBA8', width: W * this.resolution, height: H * this.resolution });
    if (!sky.ok) throw new Error(sky.reason);
    this.sky = sky;
    this.framebuffer = gl.createFramebuffer() ?? undefined;
    if (!this.framebuffer) throw new Error('Sky framebuffer unavailable');
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, sky.handle, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('Incomplete sky framebuffer');
    this.uniforms = uniformsOf(gl, this.volume, names);
    this.extent = gl.getUniformLocation(this.copy, 'uExtent');
    this.plane = gl.getUniformLocation(this.copy, 'uPlane');
    return true;
  }

  /** Without side draw the backdrop. With side draw the deck over the finished landscape. */
  draw(frame: LiveFrame, night: boolean, lighting: MaterialLight | undefined, side?: number): number {
    if (this.failed) return 0;
    const { camera, width, height, target } = frame;
    const deck = side !== undefined ? orbitDeck(frame, side) : undefined;
    const strip = side !== undefined ? deck : visibleStrip(frame);
    if (!strip) {
      if (side !== undefined && !visibleStrip(frame)) this.wind.pause();
      return 0;
    }
    const { bottom } = strip,
      gl = this.gl;
    try {
      if (!this.uniforms) {
        // Wait for other layers to free space without a busy redraw loop.
        if (this.resolution || cloudResolution(gpuContext(gl).ledger.available())) this.redraw();
        return 0;
      }
      const w = Math.min(strip.w, W * this.resolution),
        h = Math.min(strip.h, H * this.resolution);
      resetLiveState(gl, target, width, height);
      const u = this.uniforms,
        { forward, right, up, eye, focal } = camera;
      const t = this.wind.advance(frame.now, this.redraw);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer!);
      gl.viewport(0, 0, w, h);
      gl.disable(gl.BLEND);
      gl.disable(gl.DEPTH_TEST);
      gl.bindVertexArray(null);
      gl.useProgram(this.volume!);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.noise!.handle);
      // v=0 corresponds to the bottom of the cropped sky, not the bottom of the display.
      const offset = (i: number) => forward[i] + ((bottom - height / 2) * up[i] - (width / 2) * right[i]) / focal;
      gl.uniform3f(u.uForward, offset(0), offset(1), offset(2));
      const ax = width / focal,
        ay = (height - bottom) / focal;
      gl.uniform3f(u.uRight, right[0] * ax, right[1] * ax, right[2] * ax);
      gl.uniform3f(u.uUp, up[0] * ay, up[1] * ay, up[2] * ay);
      gl.uniform2f(u.uOrigin, eye[0], eye[1]);
      gl.uniform2f(u.uWind, 1.15 * t, 0.36 * t);
      if (deck) {
        gl.uniform4f(u.uOrbit, deck.altitude, deck.level, side!, deck.gain);
        gl.uniform1f(u.uCloudSize, deck.size);
      } else gl.uniform4f(u.uOrbit, 0, 0, 0, 0);
      gl.uniform3f(u.uSun, ...(lighting?.direction ?? VOLUME_LIGHT));
      gl.uniform3f(u.uHaze, ...(night ? NIGHT_HAZE : VOLUME_HAZE));
      gl.uniform1i(u.uNight, Number(night));
      gl.uniform1i(u.uPaper, Number(!!lighting?.paper));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindFramebuffer(gl.FRAMEBUFFER, target);
      gl.viewport(0, bottom, width, height - bottom);
      gl.useProgram(this.copy!);
      gl.bindTexture(gl.TEXTURE_2D, this.sky!.handle);
      gl.uniform2f(this.extent!, w, h);
      if (deck) {
        gl.enable(gl.BLEND);
        if (camera.tilted) {
          gl.enable(gl.DEPTH_TEST);
          gl.depthFunc(gl.LESS);
          gl.depthMask(false);
          const dz = deck.level - deck.altitude,
            k = camera.far / (camera.far - camera.near);
          gl.uniform4f(this.plane!, offset(2) / dz, (up[2] * ay) / dz, k * camera.near, k);
        }
      }
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      return 2;
    } catch (error) {
      this.failed = true;
      this.dispose();
      console.warn('Volumetric clouds unavailable', error);
      return 0;
    } finally {
      resetLiveState(gl, target, width, height);
    }
  }

  dispose(lost = this.gl.isContextLost()): void {
    this.wind.pause();
    const gl = this.gl;
    if (!lost) {
      if (this.volume) gl.deleteProgram(this.volume);
      if (this.copy) gl.deleteProgram(this.copy);
      if (this.framebuffer) gl.deleteFramebuffer(this.framebuffer);
    }
    if (this.noise) releaseWorldTexture(gl, this.noise, lost);
    if (this.sky) releaseWorldTexture(gl, this.sky, lost);
    this.noise = this.sky = undefined;
    this.volume = this.copy = this.framebuffer = undefined;
  }
}
