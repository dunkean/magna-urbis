/**
 * The two views of the building window: the building turning slowly in 3D, drawn by the town's building pass
 * (render/city3d/buildingPass.ts UrbanBuildingPass: the same meshes, paint and shaders as the 3D town) on a small WebGL2 canvas,
 * and its plan seen from above (footprint, roof outline, ridges, lot) on a 2D canvas. Nothing runs once disposed.
 */
import type { Point, Polygon, Surface } from '../../../rust/bridge/housesContract';
import { UrbanBuildingPass, type BuildingFrame } from '../render/city3d/buildingPass';
import { buildingBounds } from '../render/world/buildingsMesh';
import type { Building3dScene } from '../render/urbanBuildingGeometry';
import { urbanFunctionColor, type UrbanBuildingAppearance } from '../render/urbanBuildingStyle';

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

/** One building scene on a canvas, turning until paused; drag turns it, the wheel zooms. */
export class BuildingTurntable {
  private readonly gl: WebGL2RenderingContext;
  private readonly pass: UrbanBuildingPass;
  private readonly abort = new AbortController();
  private readonly resize: ResizeObserver;
  private frame = 0;
  private last = 0;
  private yaw = 0.7;
  private pitch = 0.42;
  private zoom = 1;
  private drag: { x: number; y: number } | undefined;
  private target = { x: 0, y: 0, z: 0, radius: 0 };
  private shown = false;
  private shownId: string | undefined;
  spinning = true;

  constructor(private readonly canvas: HTMLCanvasElement, private readonly onError: (error: unknown) => void) {
    const gl = canvas.getContext('webgl2', { antialias: true, premultipliedAlpha: true });
    if (!gl) throw new Error('WebGL2 is unavailable.');
    this.gl = gl;
    this.pass = new UrbanBuildingPass(gl, () => this.request());
    const signal = this.abort.signal;
    this.resize = new ResizeObserver(() => this.request());
    this.resize.observe(canvas);
    canvas.addEventListener('webglcontextlost', () => this.onError(new Error('The WebGL context was lost.')), { signal });
    canvas.addEventListener(
      'pointerdown',
      event => {
        this.drag = { x: event.clientX, y: event.clientY };
        canvas.setPointerCapture(event.pointerId);
      },
      { signal },
    );
    canvas.addEventListener(
      'pointermove',
      event => {
        if (!this.drag) return;
        this.yaw -= (event.clientX - this.drag.x) * 0.01;
        this.pitch = Math.min(MAX_PITCH, Math.max(MIN_PITCH, this.pitch + (event.clientY - this.drag.y) * 0.01));
        this.drag = { x: event.clientX, y: event.clientY };
        this.request();
      },
      { signal },
    );
    const release = (): void => {
      this.drag = undefined;
      this.request();
    };
    canvas.addEventListener('pointerup', release, { signal });
    canvas.addEventListener('pointercancel', release, { signal });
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

  /** Shows a display scene (city3dScene of the building), framed on its bounds; the zoom stays for the same building. */
  show(scene: Building3dScene | undefined, appearance: UrbanBuildingAppearance): void {
    this.pass.setScene(scene, appearance);
    const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (const building of scene?.buildings ?? []) {
      const b = buildingBounds(building);
      for (let i = 0; i < 3; i++) {
        box[i] = Math.min(box[i], b[i]);
        box[i + 3] = Math.max(box[i + 3], b[i + 3]);
      }
    }
    this.shown = Number.isFinite(box[0]);
    if (this.shown) this.target = { x: (box[0] + box[3]) / 2, y: (box[1] + box[4]) / 2, z: (box[2] + box[5]) / 2, radius: Math.max(2, Math.hypot(box[3] - box[0], box[4] - box[1], box[5] - box[2]) / 2) };
    const id = scene?.buildings[0]?.id;
    if (id !== this.shownId) this.zoom = 1;
    this.shownId = id;
    this.request();
  }

  setSpinning(spinning: boolean): void {
    this.spinning = spinning;
    this.request();
  }

  private request(): void {
    if (!this.frame && !this.abort.signal.aborted)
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
    if (this.shown) {
      const t = this.target,
        aspect = width / height,
        halfAngle = Math.atan(Math.tan(FOV / 2) * Math.min(1, aspect)),
        distance = (t.radius / Math.sin(halfAngle)) * 1.1 * this.zoom;
      const eye: Vec3 = [Math.sin(this.yaw) * Math.cos(this.pitch) * distance, Math.sin(this.pitch) * distance, Math.cos(this.yaw) * Math.cos(this.pitch) * distance];
      const frame: BuildingFrame = { matrix: orbitMatrix(eye, aspect, distance * 0.02, distance * 4), cameraX: t.x, cameraY: t.y, targetHeight: t.z, exaggeration: 1, focal: height / (2 * Math.tan(FOV / 2)), distance, dpr };
      pending = this.pass.draw(frame);
    }
    if (this.shown && (this.spinning || pending)) this.request();
    else this.last = 0;
  }

  /** Releases the pass, its buffers and programs, and the WebGL context. */
  dispose(): void {
    this.abort.abort();
    this.resize.disconnect();
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.pass.dispose();
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}

/** What the plan view draws, in map metres (y down, north up as on the map). */
export interface BuildingPlan {
  footprint: Surface;
  roof?: Surface;
  courtyards?: Surface;
  ridges?: [Point, Point][];
  parcel?: Polygon;
  entrance?: Point;
  function?: string;
}

/** The plan of one building on a small canvas, fitted to its lot (or to the building without one). */
export function drawBuildingPlan(canvas: HTMLCanvasElement, plan: BuildingPlan | undefined): void {
  const dpr = Math.min(2, devicePixelRatio || 1),
    width = Math.max(1, Math.round(canvas.clientWidth * dpr)),
    height = Math.max(1, Math.round(canvas.clientHeight * dpr));
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, width, height);
  if (!plan) return;
  const rings = [...(plan.parcel ? [plan.parcel.outer] : []), ...plan.footprint.map(p => p.outer), ...(plan.roof ?? []).map(p => p.outer)];
  const points = rings.flat();
  if (!points.length) return;
  const xs = points.map(p => p.x),
    ys = points.map(p => p.y);
  const x0 = Math.min(...xs),
    y0 = Math.min(...ys),
    span = Math.max(1, Math.max(...xs) - x0, Math.max(...ys) - y0),
    pad = 10 * dpr,
    scale = (Math.min(width, height) - 2 * pad) / span,
    ox = (width - (Math.max(...xs) - x0) * scale) / 2,
    oy = (height - (Math.max(...ys) - y0) * scale) / 2;
  const at = (p: Point): [number, number] => [ox + (p.x - x0) * scale, oy + (p.y - y0) * scale];
  const path = (polygons: readonly Polygon[]): Path2D => {
    const shape = new Path2D();
    for (const polygon of polygons)
      for (const ring of [polygon.outer, ...polygon.holes]) {
        ring.forEach((p, i) => (i ? shape.lineTo(...at(p)) : shape.moveTo(...at(p))));
        shape.closePath();
      }
    return shape;
  };
  const style = getComputedStyle(canvas),
    gold = style.getPropertyValue('--gold').trim() || '#dcb86f',
    muted = style.getPropertyValue('--muted').trim() || '#b0ad9b';
  ctx.lineJoin = 'round';
  if (plan.parcel) {
    ctx.fillStyle = '#ffffff0d';
    ctx.strokeStyle = muted;
    ctx.lineWidth = dpr;
    ctx.setLineDash([4 * dpr, 3 * dpr]);
    const lot = path([plan.parcel]);
    ctx.fill(lot, 'evenodd');
    ctx.stroke(lot);
    ctx.setLineDash([]);
  }
  const body = path(plan.footprint);
  ctx.fillStyle = urbanFunctionColor(plan.function ?? 'domestic');
  ctx.fill(body, 'evenodd');
  ctx.strokeStyle = '#2b2418';
  ctx.lineWidth = 1.4 * dpr;
  ctx.stroke(body);
  if (plan.courtyards?.length) {
    ctx.fillStyle = '#a3b77e99';
    ctx.fill(path(plan.courtyards), 'evenodd');
  }
  if (plan.roof?.length) {
    ctx.strokeStyle = gold;
    ctx.lineWidth = dpr;
    ctx.setLineDash([2 * dpr, 2 * dpr]);
    ctx.stroke(path(plan.roof));
    ctx.setLineDash([]);
  }
  if (plan.ridges?.length) {
    ctx.strokeStyle = '#5a3b22';
    ctx.lineWidth = 1.6 * dpr;
    ctx.beginPath();
    for (const [a, b] of plan.ridges) {
      ctx.moveTo(...at(a));
      ctx.lineTo(...at(b));
    }
    ctx.stroke();
  }
  if (plan.entrance) {
    const [x, y] = at(plan.entrance);
    ctx.fillStyle = gold;
    ctx.beginPath();
    ctx.arc(x, y, 3 * dpr, 0, 2 * Math.PI);
    ctx.fill();
  }
  // North, as on the map.
  ctx.fillStyle = muted;
  ctx.font = `${10 * dpr}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillText('N', width - 9 * dpr, 12 * dpr);
}
