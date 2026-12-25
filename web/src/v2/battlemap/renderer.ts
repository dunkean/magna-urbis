/** Draws an animated battlemap on one WebGL2 canvas: generated pictures in their frames, moved by the scene (scene.ts). */
import { gridFade, gridLineWidth } from '../../../../illustration/web/battle.mjs';
import { FLAME } from './ambience';
import { bakeFields, fieldGrid, type SceneFields } from './fields';
import { BIRD, birds, flocks, PUFF, random, smokePuffs, smoking, type Wind } from './motion';
import { pictureChimneys, pictureMasks, type Pixels } from './pictureMasks';
import { frameContains, framesOverlap, unionFrame, type BattlemapScene, type Frame } from './scene';
import { BIRD_FS, BIRD_VS, GRID_FS, GRID_VS, GROUND_FS, GROUND_VS, LAMP_FS, LAMP_VS, SMOKE_FS, SMOKE_VS } from './shaders';

export interface BattlemapPicture {
  image: ImageBitmap;
  frame: Frame;
}
export const EFFECTS = ['water', 'trees', 'crops', 'smoke', 'birds', 'clouds', 'boats', 'lights'] as const;
export type Effect = (typeof EFFECTS)[number];
export interface BattlemapState {
  /** Seconds; the motion repeats every `loop`. */
  time: number;
  loop: number;
  /** What the canvas shows, in map metres. */
  view: Frame;
  /** 0 day .. 1 night. */
  night: number;
  wind: Wind;
  seed: number;
  /** Strength of each effect: 0 off, 1 as designed, 2 strongest. */
  effects: Record<Effect, number>;
  grid: 'none' | 'square' | 'hex';
  cellMetres: number;
  /** #rrggbb and opacity of its lines. */
  gridColour: string;
  gridStrength: number;
}

type Uniform = number | readonly number[];
interface Program {
  program: WebGLProgram;
  at(name: string): WebGLUniformLocation | null;
}
interface Tile {
  frame: Frame;
  /** Width of the picture (px). */
  pixels: number;
  picture: WebGLTexture;
  masks: WebGLTexture;
  /** Width (m) over which each side (left, top, right, bottom) blends into a picture under it. */
  feather: [number, number, number, number];
}
/** Longest side of the copy of a picture its masks are read on. */
const MASK_SIDE = 2048;
/** Shadow of a flying bird on the ground, in metres for each metre of height, away from the painted light at the upper left. */
const BIRD_SHADOW = [0.42, 0.56] as const;

export class BattlemapRenderer {
  readonly gl: WebGL2RenderingContext;
  bounds: Frame = { x0: 0, y0: 0, width: 1, height: 1 };
  chimneys: [number, number][] = [];
  private habitat = { water: false, houses: false };
  private readonly programs: Record<'ground' | 'lamp' | 'smoke' | 'bird' | 'grid', Program>;
  private readonly noise: WebGLTexture;
  private readonly quad: WebGLVertexArrayObject;
  private readonly sprites: { vao: WebGLVertexArrayObject; buffer: WebGLBuffer };
  private readonly flights: { vao: WebGLVertexArrayObject; buffer: WebGLBuffer };
  private readonly lamps: { vao: WebGLVertexArrayObject; buffer: WebGLBuffer };
  private lampCount = 0;
  private fires = 0;
  /** Strength of the lamps by day: they never go out under the ground. */
  private glow = 0;
  /** The picture was painted at night: it is not darkened again. */
  private dark = false;
  private light?: { texture: WebGLTexture; target: WebGLFramebuffer; w: number; h: number };
  private tiles: Tile[] = [];
  private fields?: { ground: WebGLTexture; sway: WebGLTexture };

  constructor(readonly canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('WebGL2 is unavailable: the battlemap cannot be animated on this device.');
    this.gl = gl;
    this.programs = { ground: this.link(GROUND_VS, GROUND_FS), lamp: this.link(LAMP_VS, LAMP_FS), smoke: this.link(SMOKE_VS, SMOKE_FS), bird: this.link(BIRD_VS, BIRD_FS), grid: this.link(GRID_VS, GRID_FS) };
    const grain = Uint8Array.from({ length: 256 * 256 * 4 }, (_, i) => Math.floor(random(7321, i) * 256));
    this.noise = this.texture(gl.RGBA8, 256, 256, gl.RGBA, gl.UNSIGNED_BYTE, grain, gl.REPEAT);
    this.quad = gl.createVertexArray()!;
    this.sprites = this.instances(4, 1);
    this.flights = this.instances(4, 4);
    this.lamps = this.instances(4, 3);
  }

  /** The pictures in their order of painting, over one merged scene. */
  setContent(pictures: readonly BattlemapPicture[], scene: BattlemapScene): void {
    this.clear();
    this.bounds = unionFrame(pictures.map(p => p.frame));
    const gl = this.gl,
      fields = bakeFields(scene, fieldGrid(this.bounds)),
      { w, h } = fields.grid;
    this.habitat = { water: fields.hasWater, houses: scene.buildings.length > 3 };
    this.fields = { ground: this.texture(gl.RGBA8_SNORM, w, h, gl.RGBA, gl.BYTE, fields.ground, gl.CLAMP_TO_EDGE), sway: this.texture(gl.RGBA8_SNORM, w, h, gl.RGBA, gl.BYTE, fields.sway, gl.CLAMP_TO_EDGE) };
    const chimneys: [number, number][] = [];
    pictures.forEach(({ image, frame }, n) => {
      const pixels = readPixels(image);
      // A roof on a seam is judged on the first picture that holds it.
      for (const found of pictureChimneys(pixels, frame, scene.buildings)) if (!chimneys.some(c => Math.hypot(c[0] - found[0], c[1] - found[1]) < 3)) chimneys.push(found);
      this.tiles.push(
        this.tile(
          image,
          frame,
          pixels,
          scene,
          fields,
          pictures.slice(0, n).map(p => p.frame),
        ),
      );
    });
    this.chimneys = chimneys;
    const near = ([x, y, reach]: readonly number[]): boolean => frameContains(this.bounds, x, y, reach),
      fires = (scene.fires ?? []).filter(near).map(([x, y, reach]) => [x, y, reach, -0.8]),
      lights = [...scene.lights.filter(near), ...fires];
    const { lamps, fire, sky, night } = scene.ambience ?? { lamps: [FLAME], fire: FLAME, sky: true };
    this.glow = sky ? 0 : 0.6;
    this.dark = !!night;
    this.lampCount = lights.length;
    this.fires = fires.length;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.lamps.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, Float32Array.from(lights.flatMap((light, i) => [...light, ...(light[3] < 0 ? fire : lamps[Math.floor(random(4177, i) * lamps.length)])])), gl.STATIC_DRAW);
  }

  private tile(image: ImageBitmap, frame: Frame, pixels: Pixels, scene: BattlemapScene, fields: SceneFields, under: readonly Frame[]): Tile {
    const gl = this.gl,
      picture = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, picture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, image);
    this.sampling(gl.CLAMP_TO_EDGE, true);
    const masks = this.texture(gl.RGB8, pixels.width, pixels.height, gl.RGB, gl.UNSIGNED_BYTE, pictureMasks(pixels, frame, fields, scene.crops), gl.CLAMP_TO_EDGE, true);
    const feather: Tile['feather'] = [0, 0, 0, 0],
      right = frame.x0 + frame.width,
      bottom = frame.y0 + frame.height,
      most = 0.08 * Math.min(frame.width, frame.height);
    for (const other of under) {
      if (!framesOverlap(frame, other)) continue;
      const oRight = other.x0 + other.width,
        oBottom = other.y0 + other.height,
        beside = Math.min(right, oRight) - Math.max(frame.x0, other.x0) < Math.min(bottom, oBottom) - Math.max(frame.y0, other.y0);
      // The narrow side of the overlap is the seam.
      if (beside && other.x0 < frame.x0) feather[0] = Math.max(feather[0], Math.min(most, oRight - frame.x0));
      if (!beside && other.y0 < frame.y0) feather[1] = Math.max(feather[1], Math.min(most, oBottom - frame.y0));
      if (beside && oRight > right) feather[2] = Math.max(feather[2], Math.min(most, right - other.x0));
      if (!beside && oBottom > bottom) feather[3] = Math.max(feather[3], Math.min(most, bottom - other.y0));
    }
    return { frame, pixels: image.width, picture, masks, feather };
  }

  draw(state: BattlemapState): void {
    const { gl, canvas } = this;
    if (!this.fields) return;
    const { effects, view, night } = state,
      time = ((state.time % state.loop) + state.loop) % state.loop,
      pixel = view.width / canvas.width,
      common = { uView: [view.x0, view.y0, view.width, view.height], uTime: time, uLoop: state.loop, uNight: this.dark ? 0 : night },
      lit = effects.lights > 0 && (this.fires > 0 || (this.lampCount > 0 && (night > 0.15 || this.glow > 0)));
    gl.disable(gl.DEPTH_TEST);
    if (lit) this.drawLight(common, effects.lights * Math.max(this.glow, Math.min(1, (night - 0.15) / 0.5)), effects.lights * (0.35 + 0.65 * night));
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0.07, 0.08, 0.07, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE);
    const ground = this.use(this.programs.ground, {
      ...common,
      uBounds: [this.bounds.x0, this.bounds.y0, this.bounds.width, this.bounds.height],
      uResolution: [canvas.width, canvas.height],
      uWind: [Math.cos(state.wind.angle) * state.wind.speed, Math.sin(state.wind.angle) * state.wind.speed],
      uWater: effects.water,
      uTrees: effects.trees,
      uCrops: effects.crops,
      uClouds: effects.clouds,
      uBoats: effects.boats,
      uLamps: lit ? 1 : 0,
    });
    this.bind(ground, { uGround: this.fields.ground, uSway: this.fields.sway, uNoise: this.noise, uLight: this.light?.texture ?? this.noise }, 2);
    gl.bindVertexArray(this.quad);
    for (const tile of this.tiles) {
      if (!framesOverlap(tile.frame, view)) continue;
      const { x0, y0, width, height } = tile.frame;
      // The bank's foam reads the water mask blurred over about a metre.
      this.set(ground, { uFrame: [x0, y0, width, height], uFeather: tile.feather, uSharp: tile.pixels / width < 1.25 / pixel ? 1 : 0, uBankLod: Math.log2(Math.max(1, (Math.min(MASK_SIDE, tile.pixels) / width) * 1.1)) });
      this.bind(ground, { uPicture: tile.picture, uMasks: tile.masks }, 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    // Everything above the ground stays over the pictures' area.
    const left = Math.round((this.bounds.x0 - view.x0) / pixel),
      top = Math.round((this.bounds.y0 - view.y0) / pixel),
      across = Math.round(this.bounds.width / pixel),
      down = Math.round(this.bounds.height / pixel);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(left, canvas.height - top - down, across, down);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    if (effects.smoke > 0 && this.chimneys.length) {
      const program = this.use(this.programs.smoke, { ...common, uSmoke: effects.smoke });
      this.bind(program, { uNoise: this.noise }, 0);
      this.drawSprites(this.sprites, smokePuffs(smoking(this.chimneys, state.seed), state.wind, state.seed, time, state.loop), PUFF);
    }
    if (effects.birds > 0) {
      const flying = birds(flocks(this.bounds, state.seed, state.loop, this.habitat), state.seed, time, state.loop),
        program = this.use(this.programs.bird, { ...common, uPixel: pixel, uCast: BIRD_SHADOW, uShadow: 1, uInk: [0.03, 0.05, 0.05, 0.34 * Math.min(1, effects.birds) * (1 - 0.8 * night)] });
      this.drawSprites(this.flights, flying, BIRD);
      const ink = 1 - 0.75 * night;
      this.set(program, { uCast: [0, 0], uShadow: 0, uInk: [ink, ink, ink, Math.min(1, effects.birds)] });
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, flying.length / BIRD);
    }
    gl.disable(gl.SCISSOR_TEST);
    if (state.grid !== 'none') {
      const ink = [1, 3, 5].map(at => parseInt(state.gridColour.slice(at, at + 2), 16) / 255);
      this.use(this.programs.grid, {
        ...common,
        uFrame: [this.bounds.x0, this.bounds.y0, this.bounds.width, this.bounds.height],
        uCell: state.cellMetres,
        uHex: state.grid === 'hex' ? 1 : 0,
        uPixel: pixel,
        uHalf: 0.5 * pixel * gridLineWidth(state.cellMetres / pixel),
        uInk: [ink[0], ink[1], ink[2], state.gridStrength * gridFade(state.cellMetres / pixel)],
      });
      gl.bindVertexArray(this.quad);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    gl.bindVertexArray(null);
  }

  /** The lamps' light in a half-size target. */
  private drawLight(common: Record<string, Uniform>, gain: number, fire: number): void {
    const { gl, canvas } = this,
      w = Math.max(1, canvas.width >> 1),
      h = Math.max(1, canvas.height >> 1);
    if (this.light?.w !== w || this.light.h !== h) {
      this.dropLight();
      const texture = this.texture(gl.RGBA8, w, h, gl.RGBA, gl.UNSIGNED_BYTE, null, gl.CLAMP_TO_EDGE),
        target = gl.createFramebuffer()!;
      gl.bindFramebuffer(gl.FRAMEBUFFER, target);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      this.light = { texture, target, w, h };
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.light.target);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    this.use(this.programs.lamp, { ...common, uGain: gain, uFire: fire });
    gl.bindVertexArray(this.lamps.vao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.lampCount);
  }
  private drawSprites(sprites: { vao: WebGLVertexArrayObject; buffer: WebGLBuffer }, data: Float32Array, stride: number): void {
    const gl = this.gl;
    gl.bindVertexArray(sprites.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, sprites.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, data.length / stride);
  }

  private link(vertex: string, fragment: string): Program {
    const gl = this.gl,
      program = gl.createProgram()!;
    for (const [type, text] of [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, fragment],
    ] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, text);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(`Battlemap shader: ${gl.getProgramInfoLog(program)} ${(gl.getAttachedShaders(program) ?? []).map(s => gl.getShaderInfoLog(s)).join(' ')}`);
    const places = new Map<string, WebGLUniformLocation | null>();
    return {
      program,
      at(name) {
        if (!places.has(name)) places.set(name, gl.getUniformLocation(program, name));
        return places.get(name)!;
      },
    };
  }
  private use(program: Program, uniforms: Record<string, Uniform>): Program {
    this.gl.useProgram(program.program);
    this.set(program, uniforms);
    return program;
  }
  private set(program: Program, uniforms: Record<string, Uniform>): void {
    const gl = this.gl;
    for (const [name, value] of Object.entries(uniforms)) {
      const at = program.at(name);
      if (typeof value === 'number') gl.uniform1f(at, value);
      else if (value.length === 2) gl.uniform2f(at, value[0], value[1]);
      else gl.uniform4f(at, value[0], value[1], value[2], value[3]);
    }
  }
  private bind(program: Program, textures: Record<string, WebGLTexture>, first: number): void {
    const gl = this.gl;
    Object.entries(textures).forEach(([name, texture], i) => {
      gl.activeTexture(gl.TEXTURE0 + first + i);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.uniform1i(program.at(name), first + i);
    });
  }
  private texture(internal: number, w: number, h: number, format: number, type: number, data: ArrayBufferView | null, wrap: number, mips = false): WebGLTexture {
    const gl = this.gl,
      texture = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, type, data);
    this.sampling(wrap, mips);
    return texture;
  }
  private sampling(wrap: number, mips: boolean): void {
    const gl = this.gl;
    if (mips) gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
  }
  /** Interleaved per-instance float attributes of the given sizes. */
  private instances(...sizes: number[]): { vao: WebGLVertexArrayObject; buffer: WebGLBuffer } {
    const gl = this.gl,
      vao = gl.createVertexArray()!,
      buffer = gl.createBuffer()!,
      stride = 4 * sizes.reduce((a, b) => a + b, 0);
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    let offset = 0;
    sizes.forEach((size, i) => {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, size, gl.FLOAT, false, stride, offset);
      gl.vertexAttribDivisor(i, 1);
      offset += 4 * size;
    });
    gl.bindVertexArray(null);
    return { vao, buffer };
  }
  private dropLight(): void {
    if (!this.light) return;
    this.gl.deleteFramebuffer(this.light.target);
    this.gl.deleteTexture(this.light.texture);
    this.light = undefined;
  }
  private clear(): void {
    const gl = this.gl;
    for (const tile of this.tiles) {
      gl.deleteTexture(tile.picture);
      gl.deleteTexture(tile.masks);
    }
    if (this.fields) for (const texture of Object.values(this.fields)) gl.deleteTexture(texture);
    this.tiles = [];
    this.fields = undefined;
  }
  dispose(): void {
    this.clear();
    this.dropLight();
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}

function readPixels(image: ImageBitmap): Pixels {
  const scale = Math.min(1, MASK_SIDE / Math.max(image.width, image.height)),
    canvas = new OffscreenCanvas(Math.round(image.width * scale), Math.round(image.height * scale)),
    context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return context.getImageData(0, 0, canvas.width, canvas.height);
}
