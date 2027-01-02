import type { Allocation } from './gpu/allocation';
import { gpuContext } from './gpu/context';
import { houseWallStyle, paintHouseWall } from './houseWallArt';
import { houseRoofStyle, paintHouseRoof, roofHeight, type RoofFaceForm } from './houseRoofArt';

/** Each repeating square covers three metres. IDs live as long as the mesh caches and are shared by both 3D views. */
export const HOUSE_TILE_SIZE = 256;
export const HOUSE_TILE_LAYERS = 128;
const levels = 1 + Math.log2(HOUSE_TILE_SIZE);
type Kind = 'roof' | 'wall';
interface Tile {
  kind: Kind;
  culture: string;
  material: string;
  style: string;
  mips?: ImageData[];
  profiled?: boolean;
}
const tiles: Tile[] = [];
const layers = new Map<string, number>();

/** Only distinct drawings get a layer. Zero denotes a surface without a drawing. */
export function houseSurfaceLayer(kind: Kind, culture: string, material: string, form?: RoofFaceForm, fallback?: string): number {
  const style = kind === 'roof' ? houseRoofStyle(culture, material, form, fallback) : houseWallStyle(culture, material);
  if (!style) return 0;
  const key = kind + '/' + style;
  const known = layers.get(key);
  if (known !== undefined) return known;
  if (tiles.length === HOUSE_TILE_LAYERS) return 0;
  tiles.push({ kind, culture, material, style });
  layers.set(key, tiles.length);
  return tiles.length;
}

export const houseSurfaceCount = (): number => tiles.length;
/** A set of drawings, one bit a layer. */
export const drawingSet = (): Uint32Array => new Uint32Array(HOUSE_TILE_LAYERS / 32);
export const addDrawing = (set: Uint32Array, layer: number): void => void (set[(layer - 1) >> 5] |= 1 << ((layer - 1) & 31));
/** Blank layers sent in one slice. */
const BLANKS = 8;
const holds = (set: Uint32Array, index: number): boolean => !!(set[index >> 5] & (1 << (index & 31)));
/** A drawing as another thread names it: a mesh made in a worker carries the layer numbers of that worker. */
export type HouseSurface = Pick<Tile, 'kind' | 'culture' | 'material' | 'style'>;
export const houseSurfacesFrom = (first: number): HouseSurface[] => tiles.slice(first).map(({ kind, culture, material, style }) => ({ kind, culture, material, style }));
/** Gives the drawings of that worker the same layers here: its list from layer `first` + 1, in order. False when one of them has
 * another layer here, or none is left. */
export function adoptHouseSurfaces(first: number, surfaces: readonly HouseSurface[]): boolean {
  let same = true;
  surfaces.forEach((surface, i) => {
    const key = surface.kind + '/' + surface.style;
    if (!layers.has(key) && tiles.length < HOUSE_TILE_LAYERS) {
      tiles.push({ ...surface });
      layers.set(key, tiles.length);
    }
    same &&= layers.get(key) === first + i + 1;
  });
  return same;
}

/** The drawings numbered as in `surfaces`, and no other: a worker counts like the page before it makes a mesh for it. */
export function setHouseSurfaces(surfaces: readonly HouseSurface[]): void {
  if (surfaces.length >= tiles.length && tiles.every(({ kind, style }, i) => surfaces[i].kind === kind && surfaces[i].style === style)) return void adoptHouseSurfaces(0, surfaces);
  tiles.length = 0;
  layers.clear();
  adoptHouseSurfaces(0, surfaces);
}

// The four seamless swatches are graded around the atlas's neutral value (.82).
// An image is requested only when a visible detailed house actually needs one of them.
const samples: Record<string, [number, number, number]> = { rubble: [0, 0, 0.18], coursedStone: [0, 0, 0.08], sandstone: [0, 1, 0.14], barkSheets: [1, 0, 0.89], bark: [1, 0, 0.82], lime: [0, 1, 0.62], 'lime-terrace': [0, 1, 0.28], whitewash: [0, 1, 0.62], felt: [1, 1, 0.84] };
let materialSheet: HTMLImageElement | undefined;
function loadMaterialSheet(): HTMLImageElement {
  if (!materialSheet) {
    materialSheet = new Image();
    materialSheet.src = new URL('./houseMaterials.webp', import.meta.url).href;
  }
  return materialSheet;
}

/** Rasterize each drawing once, then box-filter each successive level. Context restoration reuses the same pixels. */
const pixelUsers = new Set<object>();
/** Drop the decoded image and pixels once the last detailed view releases its atlas. Layer numbers stay stable. */
export function releaseHouseSurfacePixels(user: object): void {
  if (!pixelUsers.delete(user) || pixelUsers.size) return;
  for (const tile of tiles) {
    tile.mips = undefined;
    tile.profiled = false;
  }
  materialSheet = undefined;
}
function houseSurfaceMips(layer: number, user: object): readonly ImageData[] {
  const tile = tiles[layer - 1];
  if (!tile || typeof document === 'undefined') return [];
  pixelUsers.add(user);
  if (tile.mips) return tile.mips;
  const sample = samples[tile.style];
  const sheet = sample && typeof Image !== 'undefined' ? loadMaterialSheet() : undefined;
  if (sheet && !sheet.complete) return [];
  // Cache only the bytes shared by the contexts. Keep at most two working
  // canvases, and use the same drawImage filter for the colour pyramid.
  const mips: ImageData[] = [];
  let previous: HTMLCanvasElement | undefined;
  for (let size = HOUSE_TILE_SIZE; size >= 1; size /= 2) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    // The roof painter reads its pixels back and all levels are uploaded to
    // WebGL. A GPU canvas would stall behind the entire landscape draw.
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return [];
    if (previous) ctx.drawImage(previous, 0, 0, size, size);
    else {
      if (tile.kind === 'roof') paintHouseRoof(ctx, size, tile.style);
      else paintHouseWall(ctx, size, tile.culture, tile.material);
      if (sheet && sample && sheet.naturalWidth) {
        const side = sheet.naturalWidth / 2;
        ctx.globalAlpha = sample[2];
        ctx.drawImage(sheet, sample[0] * side, sample[1] * side, side, side, 0, 0, size, size);
        ctx.globalAlpha = 1;
      }
    }
    mips.push(ctx.getImageData(0, 0, size, size));
    previous = canvas;
  }
  tile.mips = mips;
  return mips;
}

// Barked ends are geometry. Along the body of each hewn log, a segment
// of the cylinder projects past the bedding, on the same datum as the art.
export function logHeight(_u: number, v: number) {
  const x = 2 * (v * 11 - Math.floor(v * 11)) - 1;
  return 3 + 65 * Math.sqrt(Math.max(0, 1 - x * x));
}

/** Keep the height in the unused alpha byte. Extra reads RGB only, so one
 * shared copy suffices even if a different context activates Ultra later. */
function addRelief(tile: Tile): boolean {
  if (tile.profiled) return true;
  const profile = tile.kind === 'roof' ? roofHeight(tile.style) : tile.style === 'logs' ? logHeight : undefined;
  if (!profile || !tile.mips) return false;
  let previous: Uint8ClampedArray | undefined;
  for (const { width: w, data } of tile.mips) {
    for (let y = 0; y < w; y++)
      for (let x = 0; x < w; x++) {
        const i = 4 * (y * w + x) + 3;
        if (previous) {
          const j = 4 * (4 * y * w + 2 * x) + 3;
          data[i] = (previous[j] + previous[j + 4] + previous[j + 8 * w] + previous[j + 8 * w + 4]) * 0.25;
        } else {
          data[i] = Math.min(240, 3.2 * profile((x + 0.5) / w, (y + 0.5) / w));
        }
      }
    previous = data;
  }
  tile.profiled = true;
  return true;
}

/** Per-context array. Publish a layer only after every mip has been uploaded to keep transitions clean. */
export class HouseSurfaceTexture {
  texture?: WebGLTexture;
  /** Every layer below holds its drawing, or a blank that leaves the plain colour of a face that nothing in view has. */
  ready = 0;
  /** How many drawings are loaded. */
  count = 0;
  private readonly loaded = drawingSet();
  /** The context ledger's charge of the whole array, as required storage of the detailed houses. */
  private charge?: Allocation;
  private capacity = 0;
  /** The layers uploaded without their height, which Ultra has still to look at. */
  private readonly flat = new Set<number>();
  constructor(
    private readonly gl: WebGL2RenderingContext,
    private relief = false,
  ) {}

  private upload(index: number): void {
    const gl = this.gl;
    for (const [level, mip] of tiles[index].mips!.entries()) {
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, level, 0, 0, index, mip.width, mip.height, 1, gl.RGBA, gl.UNSIGNED_BYTE, mip.data);
    }
  }

  /** The first drawing still to load: of `wanted`, or of all there are. */
  private missing(wanted?: Uint32Array): number {
    for (let i = 0; i < tiles.length; i++) if (!holds(this.loaded, i) && (!wanted || holds(wanted, i))) return i;
    return -1;
  }
  /** Whether all the drawings of `wanted` are loaded. */
  has = (wanted: Uint32Array): boolean => wanted.every((bits, i) => !(bits & ~this.loaded[i]));
  /** The layers from `first` up to `end` as blanks: the neutral value of the drawings, without height. */
  private blank(first: number, end: number): void {
    const gl = this.gl;
    for (let level = 0; level < levels; level++) {
      const size = HOUSE_TILE_SIZE >> level,
        texels = new Uint8Array(4 * size * size * (end - first)).fill(209);
      for (let i = 3; i < texels.length; i += 4) texels[i] = 255;
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, level, 0, 0, first, size, size, end - first, gl.RGBA, gl.UNSIGNED_BYTE, texels);
    }
  }

  /** Loads the next drawing of `wanted` (of all there are without it); true when none is left. */
  step(noteSubmission?: () => void, wanted?: Uint32Array): boolean {
    const index = this.missing(wanted);
    if (index < 0) return true;
    const mips = houseSurfaceMips(index + 1, this);
    if (!mips.length) return !materialSheet || materialSheet.complete;
    const gl = this.gl;
    if (index >= this.capacity) {
      // 16 layers cost 5.33 MiB instead of 42.67 MiB for all 128. Grow
      // geometrically, preserving the IDs embedded in live and dormant meshes.
      const capacity = Math.min(HOUSE_TILE_LAYERS, 2 ** Math.ceil(Math.log2(Math.max(16, tiles.length))));
      const next = gl.createTexture();
      if (!next) return true;
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, next);
      noteSubmission?.();
      gl.texStorage3D(gl.TEXTURE_2D_ARRAY, levels, gl.RGBA8, HOUSE_TILE_SIZE, HOUSE_TILE_SIZE, capacity);
      const charge = gpuContext(gl).ledger.charge({ owner: 'houses:surfaces', priority: 'required', format: 'RGBA8', width: HOUSE_TILE_SIZE, height: HOUSE_TILE_SIZE, layers: capacity, levels });
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.REPEAT);
      const aniso = gpuContext(gl).anisotropy();
      if (aniso) gl.texParameterf(gl.TEXTURE_2D_ARRAY, aniso.parameter, Math.min(4, aniso.max));
      for (let i = 0; i < this.ready; i++)
        if (holds(this.loaded, i)) this.upload(i);
        else this.blank(i, i + 1);
      if (this.texture) gl.deleteTexture(this.texture);
      this.charge?.release();
      this.charge = charge;
      this.texture = next;
      this.capacity = capacity;
    } else gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.texture!);
    noteSubmission?.();
    if (index > this.ready) {
      // A few blanks a slice, as they weigh what drawings do.
      const end = Math.min(index, this.ready + BLANKS);
      this.blank(this.ready, end);
      this.ready = end;
      if (end < index) {
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
        return false;
      }
    }
    if (this.relief) addRelief(tiles[index]);
    else this.flat.add(index);
    this.upload(index);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
    addDrawing(this.loaded, index + 1);
    this.count++;
    this.ready = Math.max(this.ready, index + 1);
    return this.missing(wanted) < 0;
  }

  /** Upgrade the next layer already present when switching from Extra, if one is left. New
   * layers receive their height before the first and only upload. */
  upgradeRelief(noteSubmission?: () => void): boolean {
    this.relief = true;
    for (const index of this.flat) {
      this.flat.delete(index);
      if (!addRelief(tiles[index])) continue;
      const gl = this.gl;
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.texture!);
      noteSubmission?.();
      this.upload(index);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
      return true;
    }
    return false;
  }
  get reliefPending(): boolean {
    return this.flat.size > 0;
  }
  /** All the layers at once, for a picture drawn in the same call. */
  enableRoofRelief(): void {
    while (this.upgradeRelief());
  }

  /** After a loss the ledger has already forgotten the charge: its release is then a no-op. */
  lost(): void {
    this.charge?.release();
    this.charge = undefined;
    this.texture = undefined;
    this.ready = this.count = this.capacity = 0;
    this.loaded.fill(0);
    this.flat.clear();
  }
  dispose(): void {
    releaseHouseSurfacePixels(this);
    if (this.texture) this.gl.deleteTexture(this.texture);
    this.lost();
  }
}

/** The vertex payload of a crafted face is (metric u, metric v, exact sRGB8). */
export const HOUSE_SURFACE_VERTEX_GLSL = `
vec3 houseFaceColor(float value){
  uint c=uint(value<0.?-value-1.:value);
  return vec3(float(c>>16u),float((c>>8u)&255u),float(c&255u))/255.;
}`;

/** Surface relief from neighbouring texels in the continuous architectural UV chart. The slope
 * is transformed into scene axes using the actual face derivatives, so mirrored pans and wraps
 * keep the same sun direction. No camera-relative height derivatives or inter-face normal samples. */
export const HOUSE_SURFACE_GLSL = `
uniform highp sampler2DArray uHouseSurface;
uniform float uHouseSurfaceReady;
vec3 houseSurface(vec3 base, float layer, vec3 N, vec3 p, vec3 surfaceMetres){
  float variation=floor(max(0.,layer-1.)/${HOUSE_TILE_LAYERS}.);
  layer-=variation*${HOUSE_TILE_LAYERS}.;
  if(layer<.5||layer>uHouseSurfaceReady)return base;
  vec2 uv=surfaceMetres.xy/3.+vec2(variation*.237,0.);
  vec2 dx=dFdx(uv),dy=dFdy(uv);
#ifdef HOUSE_CLOSE_INSPECTION
  // Keep the original metric UVs. Sample slightly more finely at grazing
  // angles in inspection without changing tile size as the camera moves.
  if(premium){ dx*=.83;dy*=.83; }
#endif
  vec3 px=dFdx(p),py=dFdy(p);
  float footprint=max(length(dx),length(dy));
  if(footprint>=.34)return base;
  float fade=1.-smoothstep(.055,.34,footprint);
  vec3 rx=cross(py,N),ry=cross(N,px);
  float determinant=dot(px,rx);
#ifdef HOUSE_CLOSE_INSPECTION
  // Use the very same UV chart, mip footprint and pigment as the city. March
  // only on a resolved surface, in metres projected onto its tangent plane.
  // The roof profile is metric. A dark slate and a pale slate sit at
  // the same height. Walls retain their original pigment-based relief.
  bool profiled=premium && footprint<.035 && textureGrad(uHouseSurface,vec3(uv,layer-1.),dx,dy).a<.97;
  float amplitude=profiled ? .080+.023*roofRelief : reliefDepth;
  float closeWeight=ultra ? 1.-smoothstep(.006,.026,footprint) : 0.;
  if(closeWeight>0. && abs(determinant)>1e-10){
    vec3 V=normalize(eye-p);
    float facing=dot(N,V);
    vec2 shift=(dx*dot(V,rx)+dy*dot(V,ry))/determinant;
    shift*=amplitude*closeWeight*smoothstep(.04,.33,facing)/max(.33,facing);
    if(profiled)uv+=shift*.52;
    float previous=1.;
    for(int i=0;i<=10;i++){
      float stepDepth=float(i)*.1;
      vec4 texel=textureGrad(uHouseSurface,vec3(uv-shift*stepDepth,layer-1.),dx,dy);
      float height=profiled?texel.a:smoothstep(.36,.92,dot(texel.rgb,vec3(.2126,.7152,.0722)));
      float delta=1.-height-stepDepth;
      if(delta<=0.){
        float depth=max(0.,stepDepth+.1*delta/max(previous-delta,.0001));
        uv-=shift*depth;
        cavity=1.-(profiled?.15:.34)*depth*closeWeight;
        break;
      }
      previous=delta;
    }
  }
#endif
  vec4 centre=textureGrad(uHouseSurface,vec3(uv,layer-1.),dx,dy);
  vec3 ink=centre.rgb;
  vec3 pigment=mix(vec3(1.),ink/.82,.9);
  // Slow changes of exposure across the whole building, independent of the repeating units.
  // Both block grids are multiples of 256 m; these phases remain fixed as the mesh changes level.
  float phi=variation*1.87;
  float warp=sin(dot(p,vec3(-.1963495,.29,.3926991))-phi);
  float weather=sin(dot(p,vec3(.0981748,.16,.1963495))+phi+1.2*warp);
  weather+=.34*sin(dot(p,vec3(.3926991,.37,-.0981748))+phi+.65*warp);
  pigment*=vec3(1.)+weather*vec3(.023,.019,.014)-variation*vec3(.006,.009,.012);
  // Z carries distance below a real overhanging eave, or a value beyond its reach.
  pigment*=mix(.85,1.,smoothstep(0.,.48,surfaceMetres.z));
  if(footprint<.035&&abs(determinant)>1e-10){
    const float t=1./${HOUSE_TILE_SIZE}.;
    const vec3 luma=vec3(.2126,.7152,.0722);
    vec4 plusU=textureGrad(uHouseSurface,vec3(uv+vec2(t,0.),layer-1.),dx,dy);
    vec4 plusV=textureGrad(uHouseSurface,vec3(uv+vec2(0.,t),layer-1.),dx,dy);
    // At arm's length a central difference keeps highlights centred on both
    // sides of a joint. Retain the cheaper forward sample on smaller houses.
    vec2 dh=vec2(dot(plusU.rgb-ink,luma),dot(plusV.rgb-ink,luma))*(.022/t);
#ifdef HOUSE_CLOSE_INSPECTION
    float recess=0.;
    vec2 slope=vec2(plusU.a,plusV.a)-centre.aa;
#endif
    if(footprint<.011){
      vec4 minusU=textureGrad(uHouseSurface,vec3(uv-vec2(t,0.),layer-1.),dx,dy);
      vec4 minusV=textureGrad(uHouseSurface,vec3(uv-vec2(0.,t),layer-1.),dx,dy);
      vec2 central=vec2(dot(plusU.rgb-minusU.rgb,luma),dot(plusV.rgb-minusV.rgb,luma))*(.046/(2.*t));
      dh=mix(central,dh,smoothstep(.004,.011,footprint));
#ifdef HOUSE_CLOSE_INSPECTION
      // Curvature isolates recessed seams even with the sun behind
      // the viewer. Reuse the normal's four samples, fading before mip blur.
      recess=(.5*max(plusU.a+minusU.a,plusV.a+minusV.a)-centre.a)*(1.-smoothstep(.004,.011,footprint));
      slope=mix(.5*vec2(plusU.a-minusU.a,plusV.a-minusV.a),slope,smoothstep(.004,.011,footprint));
#endif
    }
#ifdef HOUSE_CLOSE_INSPECTION
    if(profiled){
      dh=dh*.37+slope*(amplitude/t);
      float resolved=1.-smoothstep(.006,.026,footprint);
      // Sample up-sun in the real chart, including hips and rotated pans.
      // Contact is strongest directly beneath the previous course.
      vec2 ray=(dx*dot(light,rx)+dy*dot(light,ry))/determinant;
      float sunHeight=max(.04,dot(light,N));
      float blocker=0.;
      if(resolved>0.)for(int j=1;j<=3;j++){
        float reach=.011*float(j*j);
        float above=textureGrad(uHouseSurface,vec3(uv+ray*reach,layer-1.),dx,dy).a-centre.a;
        blocker=max(blocker,above*amplitude-sunHeight*reach);
      }
      float lip=clamp(max(-slope.y,0.)*2.,0.,1.);
      cavity*=1.-resolved*(.39*smoothstep(.001,.019,blocker)+(.22+.16*roofRelief)*lip);
      cavity*=1.-roofRelief*resolved*(.32*smoothstep(.01,.17,recess)+.19*(1.-smoothstep(.04,.40,centre.a)));
    }
#endif
    vec3 gradient=(dot(dh,dx)*rx+dot(dh,dy)*ry)/determinant;
#ifdef HOUSE_CLOSE_INSPECTION
    // Supply the perturbed normal to the complete lighting pass exactly once.
    if(premium){
      gradient*=profiled ? 1.46+.38*roofRelief : mix(.91+reliefDepth*19.,1.23+reliefDepth*34.,closeWeight);
      gradient/=max(1.,length(gradient)/(profiled?1.8:.95));
      reliefNormal=normalize(N-gradient*(1.-smoothstep(.009,.035,footprint)));
      return base*mix(vec3(1.),pigment,fade);
    }
#endif
    gradient/=max(1.,length(gradient)/.5);
    vec3 bumped=normalize(N-gradient);
    float relief=buildingLight(bumped)/buildingLight(N);
    pigment*=mix(1.,relief,1.-smoothstep(.008,.035,footprint));
  }
  return base*mix(vec3(1.),pigment,fade);
}`;
