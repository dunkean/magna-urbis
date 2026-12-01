import { MOONLIGHT_GLSL } from '../materialLook';
import { GROUND_PAGE_LAYERS } from '../world/contract';
import { MATERIAL_TILE_GUTTER } from './contract';
import { roofSceneSun, type RoofSun } from '../roofPlaneLight';
import type { TerrainLighting } from '../terrainLighting';

export interface MaterialLight extends RoofSun {
  exaggeration: number;
  night: boolean;
  heightMin: number;
  heightSpan: number;
  /** Physical land/water, directional paper relief, or authored display colour. */
  mode?: 'physical' | 'hillshade' | 'unlit';
  /** Optional display-space multiply for illustrated sheets. */
  tint?: readonly [number, number, number];
  /** World x, y and radius triples for the live top-view cavern lamps. */
  townGlow?: Float32Array;
}

export function materialLight(lighting: TerrainLighting, presentation: Pick<MaterialLight, 'mode' | 'night' | 'tint' | 'townGlow' | 'heightMin' | 'heightSpan'>): MaterialLight {
  return { ...roofSceneSun(lighting), ...presentation, exaggeration: lighting.exaggeration };
}

/** Both camera projections address the same texture planes. UVs are relative to the interior. */
export const MATERIAL_LIGHT_GLSL = `// Presentation of material planes
uniform vec4 uMaterialSun;
uniform vec3 uMaterialFill;
uniform int uMaterialMode;
// Height range and world exaggeration.
uniform vec3 uMaterialRelief;
uniform int uMaterialSteps;
uniform bool uMaterialNight;
uniform vec3 uMaterialTint;
${MOONLIGHT_GLSL}
vec3 gradeMaterial(vec3 rgb) {
  return (uMaterialNight ? moonlight(rgb) : rgb) * uMaterialTint;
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
// The instance packs a three-bit mask of constant planes above the array layer.
vec4 materialPlane(vec3 p, int flags, int stride, int plane, vec2 offset) {
  int layer = int(p.z) + plane * stride;
  if ((flags & (1 << plane)) != 0) return texelFetch(uTiles, ivec3(0, 0, layer), 0);
  return textureLod(uTiles, vec3(p.xy + offset, float(layer)), 0.);
}
vec3 lightMaterial(vec3 tile, float uvPerMetre, vec3 eye) {
  int packedLayer = int(round(tile.z));
  int flags = packedLayer / ${GROUND_PAGE_LAYERS};
  ivec3 size = textureSize(uTiles, 0);
  int layers = size.z / 3;
  float side = float(size.x);
  float px = side - ${2 * MATERIAL_TILE_GUTTER}.;
  vec3 p = vec3((tile.xy * px + ${MATERIAL_TILE_GUTTER}.) / side, float(packedLayer % ${GROUND_PAGE_LAYERS}));
  vec4 surface = materialPlane(p, flags, layers, 0, vec2(0.));
  if (uMaterialMode == 0) return gradeMaterial(surface.rgb);
  vec4 relief = materialPlane(p, flags, layers, 1, vec2(0.));
  vec3 normal = materialNormal(relief.rg);
  vec3 sun = normalize(uMaterialSun.xyz);
  if (uMaterialMode == 1) {
    // Paper supplies its authored colour; apply only the live directional hillshade.
    float gain = clamp(1. + uMaterialSun.w * (dot(normal, sun) - sun.z), .35, 1.35);
    vec3 rgb = surface.rgb * pow(gain, 1. / 2.2);
    return gradeMaterial(rgb);
  }
  vec4 masks = materialPlane(p, flags, layers, 2, vec2(0.));
  float height = materialHeight(relief), shadow = 0.;
  float footprint = 1. / (px * uvPerMetre);
  float stepMetres = 1.4 * footprint;
  vec2 stride = sun.xy * (1.4 / side);
  for (int i = 1; (flags & 2) == 0 && i <= uMaterialSteps; ++i) {
    float t = float(i);
    vec4 tap = materialPlane(p, flags, layers, 1, t * stride);
    float rise = (materialHeight(tap) - height) * uMaterialRelief.z;
    shadow = max(shadow, smoothstep(1., 5., rise - t * stepMetres * sun.z));
  }
  float specular = pow(max(dot(normal, normalize(sun + normalize(eye))), 0.), mix(80., 8., masks.a));
  // Where a texel spans crown flanks, average their normal response before
  // applying the BRDF and the raking relief. The coarse root already stores
  // the stand mean. The guard texels make the filter continuous at tile edges.
  float canopyFilter = surface.a * smoothstep(2., 5., footprint) * (1. - smoothstep(8., 16., footprint));
  vec3 landNormal = normal;
  if (canopyFilter > .001 && (flags & 2) == 0) {
    vec3 reliefAddress = p + vec3(0., 0., float(layers));
    vec2 meanSlope = .25 * (
      textureLodOffset(uTiles, reliefAddress, 0., ivec2(-2, 0)).rg +
      textureLodOffset(uTiles, reliefAddress, 0., ivec2(2, 0)).rg +
      textureLodOffset(uTiles, reliefAddress, 0., ivec2(0, -2)).rg +
      textureLodOffset(uTiles, reliefAddress, 0., ivec2(0, 2)).rg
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

export function materialLightUniforms(gl: WebGL2RenderingContext, program: WebGLProgram) {
  const sun = gl.getUniformLocation(program, 'uMaterialSun'),
    mode = gl.getUniformLocation(program, 'uMaterialMode'),
    fill = gl.getUniformLocation(program, 'uMaterialFill'),
    relief = gl.getUniformLocation(program, 'uMaterialRelief'),
    steps = gl.getUniformLocation(program, 'uMaterialSteps'),
    night = gl.getUniformLocation(program, 'uMaterialNight'),
    tint = gl.getUniformLocation(program, 'uMaterialTint'),
    lampCount = gl.getUniformLocation(program, 'uMaterialLampCount'),
    lamps = gl.getUniformLocation(program, 'uMaterialLamps[0]');
  return (light: MaterialLight, quality: 'full' | 'light'): void => {
    gl.uniform4f(sun, ...light.direction, light.strength);
    gl.uniform3f(fill, ...light.fill);
    gl.uniform3f(relief, light.heightMin, light.heightSpan, light.exaggeration);
    gl.uniform1i(mode, light.mode === 'unlit' ? 0 : light.mode === 'hillshade' ? 1 : 2);
    gl.uniform1i(steps, light.strength > 0 ? (quality === 'light' ? 4 : 8) : 0);
    gl.uniform1i(night, Number(light.night));
    gl.uniform3f(tint, light.tint?.[0] ?? 1, light.tint?.[1] ?? 1, light.tint?.[2] ?? 1);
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
