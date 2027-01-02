/** One canvas for the whole page. Each building is drawn once into a picture of its own, then the page lays the pictures out: scrolling
 * moves pictures, and a page at rest draws nothing. */
import type { RoofMode } from '../render/roofMode';
import { StandaloneBuildings, type StandaloneShade, type StandaloneUpload, type StandaloneView } from '../render/world/standaloneBuildings';
import { GALLERY_LIGHTING } from './light';
import { Ground, groundDisc, groundMesh } from './ground';
import { look, type Orbit } from './orbit';
import { OpenedPass, type OpenedHouse } from './opened';
import type { Made } from './protocol';

/** Pictures kept on the card. */
export const PICTURE_BYTES = 64 * 1048576;
/** The picture of the large view. */
export const LARGE = 'large';
interface Picture {
  texture: WebGLTexture;
  framebuffer: WebGLFramebuffer;
  width: number;
  height: number;
}
export interface Placed {
  key: string;
  /** Device pixels from the top left corner of the canvas. */
  x: number;
  y: number;
}
export interface Shot {
  made: Made;
  detail: RoofMode;
  orbit: Orbit;
  box: Made['bounds'];
  width: number;
  height: number;
  zoom?: number;
  /** Its rooms in place of the whole building. */
  opened?: OpenedHouse;
}

const QUAD_VS = `#version 300 es
uniform vec4 uPlace; out vec2 uv;
void main(){vec2 p=vec2(gl_VertexID&1,gl_VertexID>>1);uv=vec2(p.x,1.-p.y);gl_Position=vec4(uPlace.xy+p*uPlace.zw,0.,1.);}`;
const QUAD_FS = `#version 300 es
precision mediump float; uniform sampler2D uPicture; in vec2 uv; out vec4 color; void main(){color=texture(uPicture,uv);}`;

export class Stage {
  readonly gl: WebGL2RenderingContext;
  private readonly buildings: StandaloneBuildings;
  private readonly ground: Ground;
  private readonly rooms: OpenedPass;
  private readonly pictures = new Map<string, Picture>();
  private bytes = 0;
  private target?: { framebuffer: WebGLFramebuffer; color: WebGLRenderbuffer; depth: WebGLRenderbuffer; width: number; height: number };
  private quad?: { program: WebGLProgram; place: WebGLUniformLocation | null; vao: WebGLVertexArrayObject };
  /** The building under the pointer keeps its vertices on the card while it turns. */
  private turning?: { made: Made; upload: StandaloneUpload };
  lost = false;

  constructor(
    readonly canvas: HTMLCanvasElement,
    changed: () => void,
  ) {
    const gl = canvas.getContext('webgl2', { alpha: true, antialias: false, premultipliedAlpha: true, powerPreference: 'high-performance' });
    if (!gl) throw new Error('WebGL2 is unavailable.');
    this.gl = gl;
    this.buildings = new StandaloneBuildings(gl, GALLERY_LIGHTING, changed);
    this.ground = new Ground(gl);
    this.rooms = new OpenedPass(gl);
    canvas.addEventListener('webglcontextlost', event => {
      event.preventDefault();
      this.lost = true;
      this.pictures.clear();
      this.bytes = 0;
      this.target = this.quad = this.turning = undefined;
      this.buildings.lost();
      this.ground.lost();
      this.rooms.lost();
    });
    canvas.addEventListener('webglcontextrestored', () => {
      this.lost = false;
      changed();
    });
  }
  /** One step towards drawing at this detail: programs, drawings of walls and roofs. True once nothing is missing. */
  work(detail: RoofMode, surfaces: number, trees = false): boolean {
    const ground = this.ground.work(),
      rooms = this.rooms.work();
    return this.buildings.work(detail, surfaces, trees) && ground && rooms;
  }
  ready = (detail: RoofMode, surfaces: number, trees = false): boolean => this.buildings.ready(detail, surfaces, trees) && this.ground.work() && this.rooms.work();
  /** Pictures taken now are the last ones: until then a better program is on its way. */
  final = (detail: RoofMode): boolean => this.buildings.final(detail);
  has = (key: string): boolean => this.pictures.has(key);

  /** Draws a building and keeps its picture under `key`. */
  take(key: string, shot: Shot): void {
    if (shot.opened) return this.shoot(key, shot);
    const upload = this.buildings.upload(shot.made);
    try {
      this.shoot(key, shot, upload);
    } finally {
      this.buildings.release(upload);
    }
  }
  /** The same building again and again, as it turns. */
  turn(key: string, shot: Shot): void {
    if (shot.opened) return this.shoot(key, shot);
    if (this.turning?.made !== shot.made) {
      this.rest();
      this.turning = { made: shot.made, upload: this.buildings.upload(shot.made) };
    }
    this.shoot(key, shot, this.turning!.upload);
  }
  rest(): void {
    if (this.turning) this.buildings.release(this.turning.upload);
    this.turning = undefined;
  }
  /** The large view is closed: back to small pictures. */
  small(): void {
    this.rest();
    this.rooms.rest();
    this.dropTarget();
    for (const [key, picture] of this.pictures) if (key === LARGE) this.drop(key, picture);
  }
  private shoot(key: string, { made, detail, orbit, box, width, height, zoom, opened }: Shot, upload?: StandaloneUpload): void {
    const gl = this.gl,
      b = made.bounds,
      target = this.targetOf(width, height),
      eye = look(box, [(b[0] + b[3]) / 2, (b[1] + b[4]) / 2], orbit, width / height, key === LARGE ? 1.12 : 1.02, zoom),
      reach = Math.hypot(b[3] - b[0], b[4] - b[1], b[5] - b[2]) / 2 + 2;
    const view: StandaloneView = { ...eye, width, height, reach, focal: (eye.focal * height) / (devicePixelRatio || 1), framebuffer: target.framebuffer };
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
    gl.viewport(0, 0, width, height);
    gl.clearColor(0, 0, 0, 0);
    gl.clearDepth(1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.disable(gl.BLEND);
    this.ground.hide(view);
    const disc = groundDisc(made, box);
    let shade: StandaloneShade | undefined;
    if (opened) this.rooms.draw(opened, view);
    else shade = this.buildings.draw(upload!, view, detail, made.trees);
    this.ground.draw(groundMesh(made, disc), disc, view, shade);
    const picture = this.pictureOf(key, width, height);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, target.framebuffer);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, picture.framebuffer);
    gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  private dropTarget(): void {
    if (!this.target) return;
    this.gl.deleteFramebuffer(this.target.framebuffer);
    this.gl.deleteRenderbuffer(this.target.color);
    this.gl.deleteRenderbuffer(this.target.depth);
    this.target = undefined;
  }
  private targetOf(width: number, height: number) {
    const gl = this.gl;
    let target = this.target;
    if (target && target.width >= width && target.height >= height) return target;
    this.dropTarget();
    target = this.target = { framebuffer: gl.createFramebuffer()!, color: gl.createRenderbuffer()!, depth: gl.createRenderbuffer()!, width: Math.max(width, target?.width ?? 0), height: Math.max(height, target?.height ?? 0) };
    const samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES) as number);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
    for (const [buffer, format, point] of [
      [target.color, gl.RGBA8, gl.COLOR_ATTACHMENT0],
      [target.depth, gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT],
    ] as const) {
      gl.bindRenderbuffer(gl.RENDERBUFFER, buffer);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, format, target.width, target.height);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, point, gl.RENDERBUFFER, buffer);
    }
    gl.bindRenderbuffer(gl.RENDERBUFFER, null);
    return target;
  }
  private pictureOf(key: string, width: number, height: number): Picture {
    const gl = this.gl,
      held = this.pictures.get(key);
    if (held?.width === width && held.height === height) return held;
    if (held) this.drop(key, held);
    const texture = gl.createTexture()!,
      framebuffer = gl.createFramebuffer()!;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, width, height);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    const picture = { texture, framebuffer, width, height };
    this.pictures.set(key, picture);
    this.bytes += width * height * 4;
    return picture;
  }
  private drop(key: string, picture: Picture): void {
    this.pictures.delete(key);
    this.bytes -= picture.width * picture.height * 4;
    this.gl.deleteFramebuffer(picture.framebuffer);
    this.gl.deleteTexture(picture.texture);
  }
  get held(): number {
    return this.bytes;
  }

  /** Lays the pictures out on the canvas, and lets go of the oldest ones over the ceiling. */
  compose(placed: readonly Placed[]): void {
    const gl = this.gl,
      { width, height } = this.canvas;
    const quad = (this.quad ??= this.makeQuad());
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, width, height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(quad.program);
    gl.bindVertexArray(quad.vao);
    gl.activeTexture(gl.TEXTURE0);
    for (const { key, x, y } of placed) {
      const picture = this.pictures.get(key);
      if (!picture) continue;
      this.pictures.delete(key);
      this.pictures.set(key, picture);
      gl.bindTexture(gl.TEXTURE_2D, picture.texture);
      for (const filter of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, filter, gl.NEAREST);
      gl.uniform4f(quad.place, (2 * x) / width - 1, 1 - (2 * y) / height, (2 * picture.width) / width, (-2 * picture.height) / height);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindVertexArray(null);
    const shown = new Set(placed.map(({ key }) => key));
    for (const [key, picture] of this.pictures) {
      if (this.bytes <= PICTURE_BYTES) break;
      if (!shown.has(key)) this.drop(key, picture);
    }
  }
  private makeQuad() {
    const gl = this.gl,
      program = gl.createProgram()!;
    for (const [type, source] of [
      [gl.VERTEX_SHADER, QUAD_VS],
      [gl.FRAGMENT_SHADER, QUAD_FS],
    ] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(program) ?? 'Gallery pictures');
    return { program, place: gl.getUniformLocation(program, 'uPlace'), vao: gl.createVertexArray()! };
  }
}
