import { MOONLIGHT_GLSL } from '../materialLook';
import { GROUND_PAGE_LAYERS } from '../world/contract';
import { terrainLights, type TerrainLighting } from '../terrainLighting';

export const SATELLITE_ROOT_PIXELS = 128;
export const SATELLITE_GUTTER = 12;

export interface SatelliteLight {
  direction: readonly [number, number, number];
  fill: readonly [number, number, number];
  strength: number;
  exaggeration: number;
  night: boolean;
  heightMin: number;
  heightSpan: number;
}

export function satelliteLight(lighting: TerrainLighting, night: boolean, heightMin: number, heightSpan: number): SatelliteLight {
  const { primary, secondary } = terrainLights(lighting);
  const [x, y, z] = primary,
    [fx, fy, fz] = secondary;
  return { direction: [x, y, z], fill: [fx, fy, fz], strength: lighting.enabled ? lighting.strength : 0, exaggeration: lighting.exaggeration, night, heightMin, heightSpan };
}

/** Both camera projections address the same texture planes. UVs are relative to the interior. */
export const SATELLITE_LIGHT_GLSL = `// Satellite material lighting
uniform vec4 uSatelliteSun;
uniform vec3 uSatelliteFill;
uniform vec4 uSatelliteRelief;
uniform int uSatelliteSteps;
uniform bool uSatelliteNight;
${MOONLIGHT_GLSL}
float materialHeight(vec4 p) {
  return uSatelliteRelief.x + dot(p.ba, vec2(256., 1.) / 257.) * uSatelliteRelief.y;
}
vec3 materialNormal(vec2 encoded) {
  vec2 slope = encoded * 2. - 1.;
  return normalize(vec3(slope, sqrt(max(.001, 1. - dot(slope, slope)))));
}
// Linear diffuse and GGX response from shadeTerrainGround, in the tile's Z-up frame.
vec3 satelliteBrdf(vec3 albedo, vec3 n, vec3 light, float a2) {
  vec3 halfVector = normalize(light + vec3(0., 0., 1.));
  float nv = max(n.z, .001), nl = max(dot(n, light), 0.), nh = max(dot(n, halfVector), 0.);
  float denom = nh * nh * (a2 - 1.) + 1.;
  float distribution = a2 / (3.14159265 * denom * denom);
  float visibility = .5 / max(nl * sqrt(nv * nv * (1. - a2) + a2) + nv * sqrt(nl * nl * (1. - a2) + a2), .001);
  float fresnel = .04 + .96 * pow(1. - max(halfVector.z, 0.), 5.);
  return ((1. - fresnel) * albedo / 3.14159265 + distribution * visibility * fresnel) * nl;
}
vec3 satelliteLand(vec3 rgb, vec3 normal, vec3 sun, float roughness, float canopy, float sunlight) {
  vec3 albedo = pow(rgb, vec3(2.2));
  float up = min(sun.z, .643);
  vec3 raking = vec3(sun.xy * sqrt(1. - up * up) / max(length(sun.xy), .001), up);
  vec3 macro = normalize(vec3(2. * normal.xy, normal.z));
  float shape = dot(macro, raking) - up;
  float form = clamp(1. + mix(.35, .6, canopy) * (shape > 0. ? shape * sunlight : shape * .8), .72, 1.3);
  float sunShare = mix(.14, 1., sunlight);
  vec3 ambient = albedo * (.34 + .16 * normal.z) * mix(vec3(.90, .98, 1.14), vec3(1.), sunShare);
  float a2 = pow(clamp(roughness, .38, .98), 4.);
  vec3 direct = satelliteBrdf(albedo, normal, sun, a2) * (2.2 * sunShare)
    + satelliteBrdf(albedo, normal, normalize(uSatelliteFill), a2) * .58;
  float strength = uSatelliteSun.w;
  vec3 displayRgb = pow(max(vec3(0.), mix(albedo, ambient * form, clamp(strength, 0., 1.)) + direct * (form * strength)), vec3(1. / 2.2));
  float peak = max(displayRgb.r, max(displayRgb.g, displayRgb.b));
  return peak <= .8 ? displayRgb : displayRgb * ((.8 + .2 * (1. - exp(-(peak - .8) / .2))) / peak);
}
vec3 lightSatellite(vec3 tile, float uvPerMetre, vec3 eye) {
  float side = float(textureSize(uTiles, 0).x);
  float px = uvPerMetre * uSatelliteRelief.w < 1.5 ? ${SATELLITE_ROOT_PIXELS}. : side - ${2 * SATELLITE_GUTTER}.;
  vec3 p = vec3((tile.xy * px + ${SATELLITE_GUTTER}.) / side, tile.z);
  vec3 reliefAddress = p + vec3(0., 0., ${GROUND_PAGE_LAYERS}.);
  vec4 relief = textureLod(uTiles, reliefAddress, 0.);
  vec3 normal = materialNormal(relief.rg);
  vec4 masks = textureLod(uTiles, p + vec3(0., 0., ${2 * GROUND_PAGE_LAYERS}.), 0.);
  vec3 sun = normalize(uSatelliteSun.xyz);
  float height = materialHeight(relief), shadow = 0.;
  float footprint = 1. / (px * uvPerMetre);
  float stepMetres = 1.4 * footprint;
  vec2 stride = sun.xy * (1.4 / side);
  for (int i = 1; i <= uSatelliteSteps; ++i) {
    float t = float(i);
    vec4 tap = textureLod(uTiles, p + vec3(t * stride, ${GROUND_PAGE_LAYERS}.), 0.);
    float rise = (materialHeight(tap) - height) * uSatelliteRelief.z;
    shadow = max(shadow, smoothstep(1., 5., rise - t * stepMetres * sun.z));
  }
  float specular = pow(max(dot(normal, normalize(sun + normalize(eye))), 0.), mix(80., 8., masks.a));
  vec4 surface = textureLod(uTiles, p, 0.);
  // Where a texel spans crown flanks, average their normal response before
  // applying the BRDF and the raking relief. The coarse root already stores
  // the stand mean. The guard texels make the filter continuous at tile edges.
  float canopyFilter = surface.a * smoothstep(2., 5., footprint) * (1. - smoothstep(8., 16., footprint));
  vec3 landNormal = normal;
  if (canopyFilter > .001) {
    vec2 meanSlope = .25 * (
      textureLodOffset(uTiles, reliefAddress, 0., ivec2(-2, 0)).rg +
      textureLodOffset(uTiles, reliefAddress, 0., ivec2(2, 0)).rg +
      textureLodOffset(uTiles, reliefAddress, 0., ivec2(0, -2)).rg +
      textureLodOffset(uTiles, reliefAddress, 0., ivec2(0, 2)).rg
    );
    landNormal = materialNormal(mix(relief.rg, meanSlope, canopyFilter));
  }
  vec3 land = satelliteLand(surface.rgb, landNormal, sun, masks.a, surface.a, 1. - shadow);
  vec3 water = surface.rgb + vec3(1., .94, .8) * (specular * (1. - shadow) * uSatelliteSun.w * .22);
  vec3 rgb = mix(land, water, masks.r);
  return uSatelliteNight ? moonlight(rgb) : rgb;
}`;

export function satelliteLightUniforms(gl: WebGL2RenderingContext, program: WebGLProgram) {
  const sun = gl.getUniformLocation(program, 'uSatelliteSun'),
    fill = gl.getUniformLocation(program, 'uSatelliteFill'),
    relief = gl.getUniformLocation(program, 'uSatelliteRelief'),
    steps = gl.getUniformLocation(program, 'uSatelliteSteps'),
    night = gl.getUniformLocation(program, 'uSatelliteNight');
  return (light: SatelliteLight, mapSize: number): void => {
    gl.uniform4f(sun, ...light.direction, light.strength);
    gl.uniform3f(fill, ...light.fill);
    gl.uniform4f(relief, light.heightMin, light.heightSpan, light.exaggeration, mapSize);
    gl.uniform1i(steps, light.strength > 0 ? 8 : 0);
    gl.uniform1i(night, Number(light.night));
  };
}

export function noteSatelliteLightLink(name: string, start: number, vertex: string, fragment: string): void {
  const ms = performance.now() - start;
  const encoder = new TextEncoder();
  performance.mark(`satellite:light-${name}`, { detail: { ms, vertexBytes: encoder.encode(vertex).byteLength, fragmentBytes: encoder.encode(fragment).byteLength, lightBytes: encoder.encode(SATELLITE_LIGHT_GLSL).byteLength } });
}
