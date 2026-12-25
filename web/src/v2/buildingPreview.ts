/**
 * A building preview drawn with the town's meshes, paint and shaders on a WebGL2 canvas.
 */
import { UrbanBuildingPass, type BuildingFrame } from '../render/city3d/buildingPass';
import { roofSeasonKey } from '../render/seasonPalette';
import { buildingBounds } from '../render/world/buildingsMesh';
import type { Building3dScene } from '../render/urbanBuildingGeometry';
import { showsCraftedHouses, type UrbanBuildingAppearance } from '../render/urbanBuildingStyle';

export { drawBuildingPlan, type BuildingPlan } from './buildingPreviewPlan';

const FOV = 0.7,
  /** Radians per second of the turntable. */
  SPIN = 0.32,
  MIN_PITCH = 0.08,
  MAX_PITCH = 1.45;

type Vec3 = [number, number, number];
const normalize = (v: Vec3): Vec3 => {
  const k = 1 / Math.max(1e-12, Math.hypot(...v));
  return [v[0] * k, v[1] * k, v[2] * k];
};
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
/** Perspective times the view of an eye looking at the origin, y up: the frame convention of the town's 3D view. */
function orbitMatrix(eye: Vec3, aspect: number, near: number, far: number): Float32Array {
  const z = normalize(eye),
    x = normalize(cross([0, 1, 0], z)),
    y = cross(z, x);
  const dot = (v: Vec3): number => -(v[0] * eye[0] + v[1] * eye[1] + v[2] * eye[2]);
  const view = [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, dot(x), dot(y), dot(z), 1];
  const f = 1 / Math.tan(FOV / 2),
    q = 1 / (near - far);
  const projection = [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * q, -1, 0, 0, 2 * far * near * q, 0];
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) out[c * 4 + r] += projection[k * 4 + r] * view[c * 4 + k];
  return out;
}

/** Fit a sphere to the tighter field of view, and leave room for it at both clipping planes. */
export function buildingOrbit(radius: number, aspect: number, zoom: number): { distance: number; near: number; far: number } {
  const halfAngle = Math.atan(Math.tan(FOV / 2) * Math.min(1, aspect));
  const distance = Math.max(radius * 1.15, (radius / Math.sin(halfAngle)) * 1.1 * zoom);
  return { distance, near: Math.max(distance - radius * 1.1, 0.01), far: distance + radius * 1.1 };
}

/** One building scene on a canvas, turning until paused; drag turns it, the wheel zooms. */
export class BuildingTurntable {
  private readonly gl: WebGL2RenderingContext;
  private readonly pass: UrbanBuildingPass;
  private readonly abort = new AbortController();
  private readonly resize: ResizeObserver;
  private readonly intersection: IntersectionObserver;
  private frame = 0;
  private last = 0;
  private yaw = 0.7;
  private pitch = 0.42;
  private zoom = 1;
  private drag: { id: number; x: number; y: number } | undefined;
  private target?: { x: number; y: number; z: number; radius: number };
  private scene?: Building3dScene;
  private appearanceKey = '';
  private crafted = false;
  private identity: unknown;
  private visible = false;
  private spinning = true;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly onError: (error: unknown) => void,
  ) {
    const gl = canvas.getContext('webgl2', { antialias: true, premultipliedAlpha: true });
    if (!gl) throw new Error('WebGL2 is unavailable.');
    this.gl = gl;
    this.pass = new UrbanBuildingPass(gl, () => this.request());
    const signal = this.abort.signal;
    this.resize = new ResizeObserver(() => this.updateVisibility());
    this.resize.observe(canvas);
    this.intersection = new IntersectionObserver(([entry]) => {
      this.visible = entry.isIntersecting;
      this.updateVisibility();
    });
    this.intersection.observe(canvas);
    document.addEventListener('visibilitychange', () => this.updateVisibility(), { signal });
    canvas.addEventListener('webglcontextlost', () => this.onError(new Error('The WebGL context was lost.')), { signal });
    canvas.addEventListener(
      'pointerdown',
      event => {
        if (event.button !== 0 || this.drag) return;
        this.drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
        canvas.setPointerCapture(event.pointerId);
      },
      { signal },
    );
    canvas.addEventListener(
      'pointermove',
      event => {
        if (this.drag?.id !== event.pointerId) return;
        this.yaw -= (event.clientX - this.drag.x) * 0.01;
        this.pitch = Math.min(MAX_PITCH, Math.max(MIN_PITCH, this.pitch + (event.clientY - this.drag.y) * 0.01));
        this.drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
        this.request();
      },
      { signal },
    );
    const release = (event: PointerEvent): void => {
      if (this.drag?.id !== event.pointerId) return;
      this.drag = undefined;
      this.last = 0;
      this.request();
    };
    canvas.addEventListener('pointerup', release, { signal });
    canvas.addEventListener('pointercancel', release, { signal });
    canvas.addEventListener('lostpointercapture', release, { signal });
    canvas.addEventListener(
      'wheel',
      event => {
        event.preventDefault();
        this.zoom = Math.min(3, Math.max(0.35, this.zoom * Math.exp(event.deltaY * 0.001)));
        this.request();
      },
      { signal, passive: false },
    );
  }

  /** Use the same identity for the compact and detailed scenes of one model. */
  show(scene: Building3dScene | undefined, appearance: UrbanBuildingAppearance, identity: unknown = scene?.buildings[0]?.id): void {
    const key = JSON.stringify(appearance) + roofSeasonKey();
    if (scene === this.scene && key === this.appearanceKey && identity === this.identity) return;
    this.pass.setScene(scene, appearance);
    this.appearanceKey = key;
    const crafted = showsCraftedHouses(appearance);
    if (scene !== this.scene || crafted !== this.crafted) {
      this.scene = scene;
      this.crafted = crafted;
      const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
      for (const building of scene?.buildings ?? []) {
        const bounds = buildingBounds(building, crafted);
        if (!bounds.every(Number.isFinite)) continue;
        for (let i = 0; i < 3; i++) {
          box[i] = Math.min(box[i], bounds[i]);
          box[i + 3] = Math.max(box[i + 3], bounds[i + 3]);
        }
      }
      this.target = Number.isFinite(box[0]) ? { x: (box[0] + box[3]) / 2, y: (box[1] + box[4]) / 2, z: (box[2] + box[5]) / 2, radius: Math.max(0.1, Math.hypot(box[3] - box[0], box[4] - box[1], box[5] - box[2]) / 2) } : undefined;
    }
    if (identity !== this.identity) {
      this.zoom = 1;
      this.last = 0;
    }
    this.identity = identity;
    this.request();
  }

  /** Where it is seen from (radians): two views of one house turn together. */
  get orbit(): { yaw: number; pitch: number } {
    return { yaw: this.yaw, pitch: this.pitch };
  }
  set orbit({ yaw, pitch }: { yaw: number; pitch: number }) {
    this.yaw = yaw;
    this.pitch = Math.min(MAX_PITCH, Math.max(MIN_PITCH, pitch));
    this.request();
  }

  setSpinning(spinning: boolean): void {
    if (spinning === this.spinning) return;
    this.spinning = spinning;
    this.last = 0;
    if (spinning) this.request();
  }

  private canDraw(): boolean {
    return this.visible && !document.hidden && !this.abort.signal.aborted && this.canvas.clientWidth > 0 && this.canvas.clientHeight > 0;
  }

  private updateVisibility(): void {
    if (this.canDraw()) this.request();
    else {
      this.cancelFrame();
      this.drag = undefined;
    }
  }

  private cancelFrame(): void {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.last = 0;
  }

  private request(): void {
    if (!this.frame && this.canDraw())
      this.frame = requestAnimationFrame(time => {
        try {
          this.draw(time);
        } catch (error) {
          this.onError(error);
        }
      });
  }

  private draw(time: number): void {
    this.frame = 0;
    if (!this.canDraw()) {
      this.last = 0;
      return;
    }
    const gl = this.gl,
      canvas = this.canvas,
      dpr = Math.min(2, devicePixelRatio || 1);
    const width = Math.round(canvas.clientWidth * dpr),
      height = Math.round(canvas.clientHeight * dpr);
    if (!width || !height) {
      this.last = 0;
      return;
    }
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    const dt = this.last ? Math.min(0.1, (time - this.last) / 1000) : 0;
    this.last = time;
    if (this.spinning && !this.drag) this.yaw += dt * SPIN;
    gl.viewport(0, 0, width, height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    let pending = false;
    if (this.target) {
      const t = this.target,
        aspect = width / height,
        { distance, near, far } = buildingOrbit(t.radius, aspect, this.zoom);
      const eye: Vec3 = [Math.sin(this.yaw) * Math.cos(this.pitch) * distance, Math.sin(this.pitch) * distance, Math.cos(this.yaw) * Math.cos(this.pitch) * distance];
      const frame: BuildingFrame = { matrix: orbitMatrix(eye, aspect, near, far), cameraX: t.x, cameraY: t.y, targetHeight: t.z, exaggeration: 1, focal: height / (2 * Math.tan(FOV / 2)), distance, dpr };
      pending = this.pass.draw(frame);
    }
    if (this.target && ((this.spinning && !this.drag) || pending)) this.request();
    else this.last = 0;
  }

  /** Releases the pass, its buffers and programs, and the WebGL context. */
  dispose(): void {
    if (this.abort.signal.aborted) return;
    this.abort.abort();
    this.resize.disconnect();
    this.intersection.disconnect();
    this.cancelFrame();
    this.pass.dispose();
    if (!this.gl.isContextLost()) this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}
