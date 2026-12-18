import { MOONLIGHT_GLSL } from '../materialLook';
import { contextGeneration } from '../gpu/context';
import { GpuStageError } from '../gpu/submission';
import { MATERIAL_TILE_GUTTER, resetLiveState } from './contract';
import { roofSceneSun, type RoofSun } from '../roofPlaneLight';
import type { TerrainLighting } from '../terrainLighting';

export interface MaterialLight extends RoofSun {
  exaggeration: number;
  night: boolean;
  heightMin: number;
  heightSpan: number;
  /** Physical land/water, directional paper relief, or authored display colour. */
  mode?: 'physical' | 'hillshade' | 'unlit';
  /** World x, y and radius triples for the live top-view cavern lamps. */
  townGlow?: Float32Array;
  /** Painted satellite: the paper (0..1 RGB) its land and water are washed with over Satellite's planes. A switch between
   * the two re-resolves the lit tiles and bakes nothing. */
  paper?: readonly [number, number, number];
}

export function materialLight(lighting: TerrainLighting, presentation: Pick<MaterialLight, 'mode' | 'night' | 'townGlow' | 'heightMin' | 'heightSpan' | 'paper'>): MaterialLight {
  return { ...roofSceneSun(lighting), ...presentation, exaggeration: lighting.exaggeration };
}

/** Painted satellite's wash of Satellite colours, shared by its lit ground tiles (paperMaterial) and its 3D trees and bank plants
 * (world/treesShader.ts, bankPlantsLayer.ts), so a crown keeps its colour when the 2D ground hands it over to a 3D tree. */
export const PAPER_WASH_GLSL = `// paper_wash.rs pigments from the albedo (no occupation context or grain): open land in sepia by its lightness, woods in olive
// inks, water desaturated; all tinted by the paper against parchment's own. Woods are dark green or canopy cover: under 3D
// trees the tile holds the stand cover over a crown-free colour that alone reads as open land. Woods keep half of their
// light/shade ramp and a quarter of their hue (autumn), so a crown stays apart from its shadow and turns with the season.
vec3 paperWash(vec3 rgb, float liquid, float canopy, vec3 paper) {
  vec3 tint = paper * (255. / vec3(238., 226., 195.));
  float lightness = dot(rgb, vec3(.30, .59, .11));
  vec3 hue = mix(vec3(1.), clamp(rgb / max(lightness, .05), .75, 1.25), .25);
  float wood = max((1. - smoothstep(.19, .31, lightness)) * (1. - smoothstep(0., .07, rgb.r - rgb.g)), smoothstep(.2, .55, canopy));
  vec3 open = mix(vec3(.60, .55, .38), vec3(.80, .74, .57), smoothstep(.25, .60, lightness)) * hue;
  vec3 forest = mix(mix(vec3(.16, .18, .05), vec3(.31, .33, .12), smoothstep(.06, .30, lightness)), vec3(.40, .39, .20), .5) * hue;
  vec3 water = mix(vec3(dot(rgb, vec3(.2126, .7152, .0722))), rgb, .6);
  // Snow (bright, colourless) stays a softened warm white, the town roofs' (cityPalette.ts parchment roofSnow): as open land
  // it turned to sepia cream. A half-snowed crown is already lighter than any leaf: it whitens from there, not in a step
  // from olive to white that drew a ring round each snowed crown.
  float snow = smoothstep(mix(.62, .34, wood), .86, lightness) * (1. - smoothstep(.07, .18, max(rgb.r, max(rgb.g, rgb.b)) - min(rgb.r, min(rgb.g, rgb.b))));
  vec3 land = mix(mix(open, forest, wood) * tint, vec3(.951, .936, .893) * min(lightness / .9, 1.06), snow);
  return mix(land, water * tint, liquid);
}`;

/** Longest cast-shadow ray, in metres: the march shades what a tile resolves as objects (crowns, cliffs, buildings),
 * the same at every tier. */
export const MATERIAL_SHADOW_REACH = 32;

/** Both camera projections address the same texture planes. UVs are relative to the interior. */
export const MATERIAL_LIGHT_GLSL = `// Presentation of material planes
uniform vec4 uMaterialSun;
uniform vec3 uMaterialFill;
uniform int uMaterialMode;
// Height range and world exaggeration.
uniform vec3 uMaterialRelief;
uniform int uMaterialSteps;
uniform bool uMaterialNight;
// Painted satellite paper (rgb) and whether it applies (a).
uniform vec4 uMaterialPaper;
${MOONLIGHT_GLSL}
${PAPER_WASH_GLSL}
vec3 paperMaterial(vec3 rgb, float liquid, float canopy) {
  return uMaterialPaper.a == 0. ? rgb : paperWash(rgb, liquid, canopy, uMaterialPaper.rgb);
}
vec3 gradeMaterial(vec3 rgb) {
  return uMaterialNight ? moonlight(rgb) : rgb;
}
float materialHeight(vec4 p) {
  return uMaterialRelief.x + dot(p.ba, vec2(256., 1.) / 257.) * uMaterialRelief.y;
}
vec3 materialNormal(vec2 encoded) {
  vec2 slope = encoded * 2. - 1.;
  return normalize(vec3(slope, sqrt(max(.001, 1. - dot(slope, slope)))));
}
// Linear diffuse and GGX response from shadeTerrainGround, in the tile's Z-up frame.
vec3 materialBrdf(vec3 albedo, vec3 n, vec3 light, float a2) {
  vec3 halfVector = normalize(light + vec3(0., 0., 1.));
  float nv = max(n.z, .001), nl = max(dot(n, light), 0.), nh = max(dot(n, halfVector), 0.);
  float denom = nh * nh * (a2 - 1.) + 1.;
  float distribution = a2 / (3.14159265 * denom * denom);
  float visibility = .5 / max(nl * sqrt(nv * nv * (1. - a2) + a2) + nv * sqrt(nl * nl * (1. - a2) + a2), .001);
  float fresnel = .04 + .96 * pow(1. - max(halfVector.z, 0.), 5.);
  return ((1. - fresnel) * albedo / 3.14159265 + distribution * visibility * fresnel) * nl;
}
vec3 materialLand(vec3 rgb, vec3 normal, vec3 sun, float roughness, float canopy, float sunlight) {
  vec3 albedo = pow(rgb, vec3(2.2));
  float up = min(sun.z, .643);
  vec3 raking = vec3(sun.xy * sqrt(1. - up * up) / max(length(sun.xy), .001), up);
  vec3 macro = normalize(vec3(2. * normal.xy, normal.z));
  float shape = dot(macro, raking) - up;
  float form = clamp(1. + mix(.35, .6, canopy) * (shape > 0. ? shape * sunlight : shape * .8), .72, 1.3);
  float sunShare = mix(.14, 1., sunlight);
  vec3 ambient = albedo * (.34 + .16 * normal.z) * mix(vec3(.90, .98, 1.14), vec3(1.), sunShare);
  float a2 = pow(clamp(roughness, .38, .98), 4.);
  vec3 direct = materialBrdf(albedo, normal, sun, a2) * (2.2 * sunShare)
    + materialBrdf(albedo, normal, normalize(uMaterialFill), a2) * .58;
  float strength = uMaterialSun.w;
  vec3 displayRgb = pow(max(vec3(0.), mix(albedo, ambient * form, clamp(strength, 0., 1.)) + direct * (form * strength)), vec3(1. / 2.2));
  float peak = max(displayRgb.r, max(displayRgb.g, displayRgb.b));
  return peak <= .8 ? displayRgb : displayRgb * ((.8 + .2 * (1. - exp(-(peak - .8) / .2))) / peak);
}
// A plane filtered over the pixel's footprint: its gradients pick the page's mip level and anisotropic taps.
vec4 materialPlane(vec3 p, int stride, int plane, vec4 grad) {
  return textureGrad(uTiles, vec3(p.xy, p.z + float(plane * stride)), grad.xy, grad.zw);
}
vec4 materialTap(vec3 p, int stride, int plane, vec2 offset, float lod) {
  return textureLod(uTiles, vec3(p.xy + offset, p.z + float(plane * stride)), lod);
}
// tileGrad: screen derivatives of tile.xy (dFdx, dFdy), zero for one level-0 sample (the top view and its resolved tiles).
vec3 lightMaterial(vec3 tile, float uvPerMetre, vec3 eye, vec4 tileGrad) {
  ivec3 size = textureSize(uTiles, 0);
  int layers = size.z / 3;
  float side = float(size.x);
  float px = side - ${2 * MATERIAL_TILE_GUTTER}.;
  vec3 p = vec3((tile.xy * px + ${MATERIAL_TILE_GUTTER}.) / side, round(tile.z));
  vec4 grad = tileGrad * (px / side);
  // The level the anisotropic filter reads (its taps cover the major axis up to four times the minor one), in the
  // page's three levels: the shadow march and the crown normal filter work at the resolution actually sampled.
  vec2 texels = vec2(length(tileGrad.xy), length(tileGrad.zw)) * px;
  float lod = clamp(log2(max(max(texels.x, texels.y) * .25, max(min(texels.x, texels.y), 1.))), 0., 2.);
  float sampled = exp2(lod);
  vec4 surface = materialPlane(p, layers, 0, grad);
  if (uMaterialMode == 0) return gradeMaterial(surface.rgb);
  vec4 relief = materialPlane(p, layers, 1, grad);
  vec3 normal = materialNormal(relief.rg);
  vec3 sun = normalize(uMaterialSun.xyz);
  if (uMaterialMode == 1) {
    // Paper supplies its authored colour; apply only the live directional hillshade.
    float gain = clamp(1. + uMaterialSun.w * (dot(normal, sun) - sun.z), .35, 1.35);
    vec3 rgb = surface.rgb * pow(gain, 1. / 2.2);
    return gradeMaterial(rgb);
  }
  vec4 masks = materialPlane(p, layers, 2, grad);
  surface.rgb = paperMaterial(surface.rgb, masks.r, surface.a);
  float height = materialHeight(relief), shadow = 0.;
  // Metres per texel of the level read.
  float footprint = sampled / (px * uvPerMetre);
  // The gutter is measured in level-0 texels. Leave half a texel of the coarsest level sampled
  // for bilinear taps, and fit the whole ray inside that gutter even at distant mip levels.
  float shadowMargin = ${MATERIAL_TILE_GUTTER}. - .5 * exp2(ceil(lod));
  float steps = max(float(uMaterialSteps), 1.);
  // The ray is at most MATERIAL_SHADOW_REACH metres at every tier, so a world point's cast shadow does not depend on the
  // tile that carries it; relief at larger scales is shaded by materialLand's form term.
  float stepTexels = min(min(1.4 * sampled, shadowMargin / steps), ${MATERIAL_SHADOW_REACH}. * px * uvPerMetre / steps);
  float stepMetres = stepTexels / (px * uvPerMetre);
  vec2 stride = sun.xy * (stepTexels / side);
  for (int i = 1; i <= uMaterialSteps; ++i) {
    float t = float(i);
    vec4 tap = materialTap(p, layers, 1, t * stride, lod);
    float rise = (materialHeight(tap) - height) * uMaterialRelief.z;
    shadow = max(shadow, smoothstep(1., 5., rise - t * stepMetres * sun.z));
  }
  float specular = pow(max(dot(normal, normalize(sun + normalize(eye))), 0.), mix(80., 8., masks.a));
  // Where a texel spans crown flanks, average their normal response before
  // applying the BRDF and the raking relief. The coarse root already stores
  // the stand mean. The guard texels make the filter continuous at tile edges.
  float canopyFilter = surface.a * smoothstep(2., 5., footprint) * (1. - smoothstep(8., 16., footprint));
  vec3 landNormal = normal;
  if (canopyFilter > .001) {
    vec3 reliefAddress = p + vec3(0., 0., float(layers));
    vec2 meanSlope = .25 * (
      textureLodOffset(uTiles, reliefAddress, lod, ivec2(-2, 0)).rg +
      textureLodOffset(uTiles, reliefAddress, lod, ivec2(2, 0)).rg +
      textureLodOffset(uTiles, reliefAddress, lod, ivec2(0, -2)).rg +
      textureLodOffset(uTiles, reliefAddress, lod, ivec2(0, 2)).rg
    );
    landNormal = materialNormal(mix(relief.rg, meanSlope, canopyFilter));
  }
  vec3 land = materialLand(surface.rgb, landNormal, sun, masks.a, surface.a, 1. - shadow);
  vec3 water = surface.rgb + vec3(1., .94, .8) * (specular * (1. - shadow) * uMaterialSun.w * .22);
  vec3 rgb = mix(land, water, masks.r);
  return gradeMaterial(rgb);
}`;

/** Tilt uses the existing cave scenery lamps. Top view pools warm light around inhabited sites. */
export const MATERIAL_CAVE_LAMPS_GLSL = `
uniform int uMaterialLampCount;
uniform vec3 uMaterialLamps[16];
vec3 lightCavernTowns(vec3 rgb, vec2 world) {
  float glow = 0.;
  for (int i = 0; i < uMaterialLampCount; ++i) {
    vec3 lamp = uMaterialLamps[i];
    vec2 d = (world - lamp.xy) / max(lamp.z, 1.);
    glow += exp(-.9 * dot(d, d));
  }
  return rgb + vec3(.20, .12, .05) * min(glow, 1.2);
}`;

/** The resolved array has one colour layer per slot, with the original gutter and linear filtering. */
export const RESOLVED_MATERIAL_GLSL = `
vec3 sampleResolvedMaterial(highp sampler2DArray tiles, vec3 tile) {
  float side = float(textureSize(tiles, 0).x);
  vec2 uv = (tile.xy * (side - ${2 * MATERIAL_TILE_GUTTER}.) + ${MATERIAL_TILE_GUTTER}.) / side;
  return textureLod(tiles, vec3(uv, tile.z), 0.).rgb;
}`;

const RESOLVE_VS = `#version 300 es
void main() {
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  gl_Position = vec4(corner * 2. - 1., 0., 1.);
}`;
const RESOLVE_FS = `#version 300 es
precision highp float;
precision highp sampler2DArray;
uniform sampler2DArray uTiles;
uniform vec2 uResolve; // source slot, interior UV per world metre
out vec4 color;
${MATERIAL_LIGHT_GLSL}
void main() {
  float interior = float(textureSize(uTiles, 0).x) - ${2 * MATERIAL_TILE_GUTTER}.;
  vec2 uv = (gl_FragCoord.xy - ${MATERIAL_TILE_GUTTER}.) / interior;
  color = vec4(lightMaterial(vec3(uv, uResolve.x), uResolve.y, vec3(0., 0., 1.), vec4(0.)), 1.);
}`;

type MaterialQuality = 'full' | 'light';

/** The ground cache owns the tile generation and the light key independently. The top view adds lamps after sampling. */
export function materialLightKey(light: MaterialLight, quality: MaterialQuality): string {
  return [light.mode ?? 'physical', ...light.direction, light.strength, ...light.fill, light.heightMin, light.heightSpan, light.exaggeration, Number(light.night), ...(light.paper ?? []), quality].join(',');
}

export interface MaterialResolveTile {
  /** Three RGBA8 planes in the existing material page. */
  source: WebGLTexture;
  sourceLayer: number;
  /** One RGBA8 colour plane, in a different page from the source. */
  target: WebGLTexture;
  targetLayer: number;
  /** Whole texture side, including the gutter. */
  side: number;
  /** Reciprocal of the tile's world-space side. */
  uvPerMetre: number;
}

/** Overhead lighting of one tile at its texel centres. Submit from ground work before publishing the destination slot. */
export function createMaterialLightResolver(gl: WebGL2RenderingContext) {
  const owner = 'ground:light-resolve';
  const fail = (stage: 'allocate' | 'program', message: string) => new GpuStageError(stage, owner, message, contextGeneration(gl));
  const program = gl.createProgram(),
    fbo = gl.createFramebuffer();
  const shaders: WebGLShader[] = [];
  function dispose() {
    if (!gl.isContextLost()) {
      if (fbo) gl.deleteFramebuffer(fbo);
      if (program) gl.deleteProgram(program);
    }
  }
  try {
    if (!program || !fbo) throw fail('allocate', 'Could not allocate the tile lighting resolver.');
    for (const [type, source] of [
      [gl.VERTEX_SHADER, RESOLVE_VS],
      [gl.FRAGMENT_SHADER, RESOLVE_FS],
    ] as const) {
      const shader = gl.createShader(type);
      if (!shader) throw fail('allocate', 'Could not allocate a tile lighting shader.');
      shaders.push(shader);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
  } catch (error) {
    dispose();
    throw error;
  } finally {
    for (const shader of shaders) gl.deleteShader(shader);
  }

  const parallel = gl.getExtension('KHR_parallel_shader_compile');
  let uniforms: { light: ReturnType<typeof materialLightUniforms>; resolve: WebGLUniformLocation | null; tiles: WebGLUniformLocation | null } | undefined;
  const checkedPages = new WeakSet<WebGLTexture>();
  const ready = (): boolean => {
    if (gl.isContextLost()) return false;
    if (uniforms) return true;
    if (parallel && !gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR)) return false;
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw fail('program', 'Tile lighting shader: ' + gl.getProgramInfoLog(program));
    uniforms = { light: materialLightUniforms(gl, program), resolve: gl.getUniformLocation(program, 'uResolve'), tiles: gl.getUniformLocation(program, 'uTiles') };
    return true;
  };
  return {
    ready,
    resolve(tile: MaterialResolveTile, light: MaterialLight, quality: MaterialQuality): boolean {
      if (!ready()) return false;
      const { source, sourceLayer, target, targetLayer, side, uvPerMetre } = tile;
      if (source === target) throw new Error('Tile lighting needs a different source and destination texture.');
      resetLiveState(gl, fbo, side, side);
      gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, target, 0, targetLayer);
      try {
        if (!checkedPages.has(target)) {
          if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw fail('allocate', 'Could not attach the resolved tile lighting page.');
          checkedPages.add(target);
        }
        gl.disable(gl.BLEND);
        gl.useProgram(program);
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, source);
        const u = uniforms!;
        gl.uniform1i(u.tiles, 0);
        gl.uniform2f(u.resolve, sourceLayer, uvPerMetre);
        u.light(light, quality);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        return !gl.isContextLost();
      } finally {
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
        gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, null, 0, 0);
        resetLiveState(gl, null, side, side);
      }
    },
    dispose,
  };
}

export function materialLightUniforms(gl: WebGL2RenderingContext, program: WebGLProgram) {
  const sun = gl.getUniformLocation(program, 'uMaterialSun'),
    mode = gl.getUniformLocation(program, 'uMaterialMode'),
    fill = gl.getUniformLocation(program, 'uMaterialFill'),
    relief = gl.getUniformLocation(program, 'uMaterialRelief'),
    steps = gl.getUniformLocation(program, 'uMaterialSteps'),
    night = gl.getUniformLocation(program, 'uMaterialNight'),
    paper = gl.getUniformLocation(program, 'uMaterialPaper'),
    lampCount = gl.getUniformLocation(program, 'uMaterialLampCount'),
    lamps = gl.getUniformLocation(program, 'uMaterialLamps[0]');
  return (light: MaterialLight, quality: MaterialQuality): void => {
    gl.uniform4f(sun, ...light.direction, light.strength);
    gl.uniform3f(fill, ...light.fill);
    gl.uniform3f(relief, light.heightMin, light.heightSpan, light.exaggeration);
    gl.uniform1i(mode, light.mode === 'unlit' ? 0 : light.mode === 'hillshade' ? 1 : 2);
    gl.uniform1i(steps, light.strength > 0 ? (quality === 'light' ? 4 : 8) : 0);
    gl.uniform1i(night, Number(light.night));
    gl.uniform4f(paper, ...(light.paper ?? [0, 0, 0]), light.paper ? 1 : 0);
    if (lampCount) {
      gl.uniform1i(lampCount, (light.townGlow?.length ?? 0) / 3);
      if (light.townGlow?.length) gl.uniform3fv(lamps, light.townGlow);
    }
  };
}

export function noteMaterialLightLink(name: 'top' | 'tilted', start: number, vertex: string, fragment: string): void {
  const ms = performance.now() - start;
  const encoder = new TextEncoder();
  performance.mark(`material:light-${name}`, { detail: { ms, vertexBytes: encoder.encode(vertex).byteLength, fragmentBytes: encoder.encode(fragment).byteLength, lightBytes: encoder.encode(MATERIAL_LIGHT_GLSL).byteLength } });
}
