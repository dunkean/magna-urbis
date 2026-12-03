import{M as I,r as Me,f as qr}from"./i18n-CwmZS7eL.js";import{M as Dr}from"./materialLook-cXTC6acn.js";import{G as Nr,c as jr}from"./submission-DFQ1LYKo.js";import{iL as Gr,gc as Ur,j2 as $r,j3 as Vr,j4 as Kr,j5 as Fe,j6 as Ae,j7 as ze,j8 as We,j9 as He,g5 as Zr,ja as Oe,gb as Yr,jb as Be,jc as Ee,jd as Ie,je as Xr,jf as Jr,jg as Qr,jh as en,ji as rn,jj as nn}from"./urbanPack-C8ZKKWYC.js";import{w as k,k as P,g as an,f as tn}from"./inputs-DaPy2YQC.js";/*! polygon-clipping 0.15.7
The MIT License (MIT)

Copyright (c) 2018 Mike Fogel <mike@fogel.ca> - covers everything not specially attributed to others below.

Copyright (c) 2016 Alexander Milevski <info@w8r.name> - covers all portions originally part of github:w8r/martinez, from which this project was forked on Febuary 2, 2018.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

*/function el(e,r){return{...Gr(e),...r,exaggeration:e.exaggeration}}const ar=`// Presentation of material planes
uniform vec4 uMaterialSun;
uniform vec3 uMaterialFill;
uniform int uMaterialMode;
// Height range and world exaggeration.
uniform vec3 uMaterialRelief;
uniform int uMaterialSteps;
uniform bool uMaterialNight;
// Painted satellite paper (rgb) and whether it applies (a).
uniform vec4 uMaterialPaper;
${Dr}
// paper_wash.rs pigments from the albedo alone (no occupation context, grain or autumn hue): open land in sepia by its
// lightness, dark green woods in olive inks, water desaturated; all tinted by the paper against parchment's own.
vec3 paperMaterial(vec3 rgb, float liquid) {
  if (uMaterialPaper.a == 0.) return rgb;
  vec3 tint = uMaterialPaper.rgb * (255. / vec3(238., 226., 195.));
  float lightness = dot(rgb, vec3(.30, .59, .11));
  float wood = (1. - smoothstep(.19, .31, lightness)) * (1. - smoothstep(0., .07, rgb.r - rgb.g));
  vec3 open = mix(vec3(.60, .55, .38), vec3(.80, .74, .57), smoothstep(.25, .60, lightness)) * mix(vec3(1.), clamp(rgb / max(lightness, .05), .75, 1.25), .25);
  vec3 forest = mix(mix(vec3(.16, .18, .05), vec3(.31, .33, .12), smoothstep(.06, .30, lightness)), vec3(.40, .39, .20), .75);
  vec3 water = mix(vec3(dot(rgb, vec3(.2126, .7152, .0722))), rgb, .6);
  return mix(mix(open, forest, wood), water, liquid) * tint;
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
vec4 materialPlane(vec3 p, int stride, int plane, vec2 offset) {
  return textureLod(uTiles, vec3(p.xy + offset, p.z + float(plane * stride)), 0.);
}
vec3 lightMaterial(vec3 tile, float uvPerMetre, vec3 eye) {
  ivec3 size = textureSize(uTiles, 0);
  int layers = size.z / 3;
  float side = float(size.x);
  float px = side - ${2*I}.;
  vec3 p = vec3((tile.xy * px + ${I}.) / side, round(tile.z));
  vec4 surface = materialPlane(p, layers, 0, vec2(0.));
  if (uMaterialMode == 0) return gradeMaterial(surface.rgb);
  vec4 relief = materialPlane(p, layers, 1, vec2(0.));
  vec3 normal = materialNormal(relief.rg);
  vec3 sun = normalize(uMaterialSun.xyz);
  if (uMaterialMode == 1) {
    // Paper supplies its authored colour; apply only the live directional hillshade.
    float gain = clamp(1. + uMaterialSun.w * (dot(normal, sun) - sun.z), .35, 1.35);
    vec3 rgb = surface.rgb * pow(gain, 1. / 2.2);
    return gradeMaterial(rgb);
  }
  vec4 masks = materialPlane(p, layers, 2, vec2(0.));
  surface.rgb = paperMaterial(surface.rgb, masks.r);
  float height = materialHeight(relief), shadow = 0.;
  float footprint = 1. / (px * uvPerMetre);
  float stepMetres = 1.4 * footprint;
  vec2 stride = sun.xy * (1.4 / side);
  for (int i = 1; i <= uMaterialSteps; ++i) {
    float t = float(i);
    vec4 tap = materialPlane(p, layers, 1, t * stride);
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
}`,rl=`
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
}`,nl=`
vec3 sampleResolvedMaterial(highp sampler2DArray tiles, vec3 tile) {
  float side = float(textureSize(tiles, 0).x);
  vec2 uv = (tile.xy * (side - ${2*I}.) + ${I}.) / side;
  return textureLod(tiles, vec3(uv, tile.z), 0.).rgb;
}`,on=`#version 300 es
void main() {
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  gl_Position = vec4(corner * 2. - 1., 0., 1.);
}`,sn=`#version 300 es
precision highp float;
precision highp sampler2DArray;
uniform sampler2DArray uTiles;
uniform vec2 uResolve; // source slot, interior UV per world metre
out vec4 color;
${ar}
void main() {
  float interior = float(textureSize(uTiles, 0).x) - ${2*I}.;
  vec2 uv = (gl_FragCoord.xy - ${I}.) / interior;
  color = vec4(lightMaterial(vec3(uv, uResolve.x), uResolve.y, vec3(0., 0., 1.)), 1.);
}`;function ln(e,r){return[e.mode??"physical",...e.direction,e.strength,...e.fill,e.heightMin,e.heightSpan,e.exaggeration,Number(e.night),...e.paper??[],r].join(",")}function al(e){const r="ground:light-resolve",n=(c,u)=>new Nr(c,r,u,jr(e)),a=e.createProgram(),t=e.createFramebuffer(),o=[];function p(){e.isContextLost()||(t&&e.deleteFramebuffer(t),a&&e.deleteProgram(a))}try{if(!a||!t)throw n("allocate","Could not allocate the tile lighting resolver.");for(const[c,u]of[[e.VERTEX_SHADER,on],[e.FRAGMENT_SHADER,sn]]){const v=e.createShader(c);if(!v)throw n("allocate","Could not allocate a tile lighting shader.");o.push(v),e.shaderSource(v,u),e.compileShader(v),e.attachShader(a,v)}e.linkProgram(a)}catch(c){throw p(),c}finally{for(const c of o)e.deleteShader(c)}const i=e.getExtension("KHR_parallel_shader_compile");let s;const l=new WeakSet,d=()=>{if(e.isContextLost())return!1;if(s)return!0;if(i&&!e.getProgramParameter(a,i.COMPLETION_STATUS_KHR))return!1;if(!e.getProgramParameter(a,e.LINK_STATUS))throw n("program","Tile lighting shader: "+e.getProgramInfoLog(a));return s={light:cn(e,a),resolve:e.getUniformLocation(a,"uResolve"),tiles:e.getUniformLocation(a,"uTiles")},!0};return{ready:d,resolve(c,u,v){if(!d())return!1;const{source:w,sourceLayer:g,target:m,targetLayer:S,side:R,uvPerMetre:h}=c;if(w===m)throw new Error("Tile lighting needs a different source and destination texture.");Me(e,t,R,R),e.framebufferTextureLayer(e.FRAMEBUFFER,e.COLOR_ATTACHMENT0,m,0,S);try{if(!l.has(m)){if(e.checkFramebufferStatus(e.FRAMEBUFFER)!==e.FRAMEBUFFER_COMPLETE)throw n("allocate","Could not attach the resolved tile lighting page.");l.add(m)}e.disable(e.BLEND),e.useProgram(a),e.bindTexture(e.TEXTURE_2D_ARRAY,w);const x=s;return e.uniform1i(x.tiles,0),e.uniform2f(x.resolve,g,h),x.light(u,v),e.drawArrays(e.TRIANGLE_STRIP,0,4),!e.isContextLost()}finally{e.bindTexture(e.TEXTURE_2D_ARRAY,null),e.framebufferTextureLayer(e.FRAMEBUFFER,e.COLOR_ATTACHMENT0,null,0,0),Me(e,null,R,R)}},dispose:p}}function cn(e,r){const n=e.getUniformLocation(r,"uMaterialSun"),a=e.getUniformLocation(r,"uMaterialMode"),t=e.getUniformLocation(r,"uMaterialFill"),o=e.getUniformLocation(r,"uMaterialRelief"),p=e.getUniformLocation(r,"uMaterialSteps"),i=e.getUniformLocation(r,"uMaterialNight"),s=e.getUniformLocation(r,"uMaterialPaper"),l=e.getUniformLocation(r,"uMaterialLampCount"),d=e.getUniformLocation(r,"uMaterialLamps[0]");return(c,u)=>{e.uniform4f(n,...c.direction,c.strength),e.uniform3f(t,...c.fill),e.uniform3f(o,c.heightMin,c.heightSpan,c.exaggeration),e.uniform1i(a,c.mode==="unlit"?0:c.mode==="hillshade"?1:2),e.uniform1i(p,c.strength>0?u==="light"?4:8:0),e.uniform1i(i,Number(c.night)),e.uniform4f(s,...c.paper??[0,0,0],c.paper?1:0),l&&(e.uniform1i(l,(c.townGlow?.length??0)/3),c.townGlow?.length&&e.uniform3fv(d,c.townGlow))}}function tl(e,r,n,a){const t=performance.now()-r,o=new TextEncoder;performance.mark(`material:light-${e}`,{detail:{ms:t,vertexBytes:o.encode(n).byteLength,fragmentBytes:o.encode(a).byteLength,lightBytes:o.encode(ar).byteLength}})}const dn=`// cavern.rs shared pieces: recipe uniforms, the integer hash, value noise, fbm, lattice/jitter and the fixed light.\r
\r
uniform float uCavernFungi; // CavernRecipe::fungi\r
uniform float uCavernShade; // (1 - 0.65 darkness) / (1 - 0.65 * 0.45)\r
uniform bool uCavernPainted; // Appearance::PaperWash: the floor and the stone go through the paper ramp\r
\r
// cavern.rs hash: the floored point as u32.\r
float cavernHash(vec2 point) {\r
  uvec2 c = uvec2(ivec2(floor(point)));\r
  uint h = c.x * 374761393u ^ c.y * 668265263u ^ 2654435769u;\r
  h = (h ^ (h >> 13)) * 1274126177u;\r
  return float(h ^ (h >> 16)) / 4294967296.0;\r
}\r
\r
// cavern.rs noise: smoothstep value noise on cavernHash.\r
float cavernNoise(vec2 point) {\r
  vec2 base = floor(point);\r
  vec2 t = point - base;\r
  vec2 u = t * t * (3.0 - 2.0 * t);\r
  float row0 = rmix(cavernHash(base), cavernHash(base + vec2(1.0, 0.0)), u.x);\r
  float row1 = rmix(cavernHash(base + vec2(0.0, 1.0)), cavernHash(base + vec2(1.0, 1.0)), u.x);\r
  return rmix(row0, row1, u.y);\r
}\r
\r
// cavern.rs fbm: four octaves fading out once half a wavelength is under two pixels. Rolled (uLoopZero) so every call\r
// site inlines one noise body.\r
float cavernFbm(vec2 world, float wavelength, float footprint) {\r
  float sum = 0.0, amplitude = 0.5;\r
  for (int octave = 0; octave < 4 + uLoopZero; octave++) {\r
    float keep = clamp(0.5 * wavelength / footprint - 1.0, 0.0, 1.0);\r
    if (keep == 0.0) break;\r
    vec2 point = world / wavelength + float(octave) * vec2(17.31, 9.17);\r
    sum += amplitude * keep * (cavernNoise(point) - 0.5);\r
    wavelength *= 0.5;\r
    amplitude *= 0.55;\r
  }\r
  return sum / 1.0094375;\r
}\r
\r
vec3 cavernUnit(vec3 v) {\r
  return v * (1.0 / sqrt(v.x * v.x + v.y * v.y + v.z * v.z));\r
}\r
\r
vec3 cavernMix(vec3 a, vec3 b, float t) {\r
  return a + (b - a) * t;\r
}\r
\r
// cavern.rs directional: the fixed north-west light.\r
float cavernDirectional(vec3 normal) {\r
  return max(normal.x * -0.583371 + normal.y * -0.4773035 + normal.z * 0.6576182, 0.0);\r
}\r
\r
// cavern.rs light\r
float cavernLight(vec2 gradient) {\r
  return 0.3 + 0.95 * cavernDirectional(cavernUnit(vec3(-3.0 * gradient.x, -3.0 * gradient.y, 1.0)));\r
}\r
\r
// cavern.rs jitter: one hash per axis, each salted.\r
vec2 cavernJitter(vec2 cell, vec4 salts, float scale, float margin) {\r
  return vec2(margin + scale * cavernHash(cell + salts.xy), margin + scale * cavernHash(cell + salts.zw));\r
}\r
`,pn=`// The tail of cavern.rs render(): water::apply with WaterLook::Cave over the fresh state of C's water passes, then the\r
// paper ramp, the rock mix and the vault height.\r
\r
// water/math.rs rgb: a (1 - t) + b t, the water code's own mix.\r
vec3 cavernWaterMix(vec3 a, vec3 b, float t) {\r
  return a * (1.0 - t) + b * t;\r
}\r
\r
// water/cave.rs pigment: dark mineral water with ripples and a pale rim.\r
vec3 cavernWaterPigment(vec2 world, float fp, float depth, float coverage) {\r
  vec3 color = cavernWaterMix(vec3(0.04, 0.11, 0.12), vec3(0.016, 0.055, 0.065), sm(0.0, 4.0, depth));\r
  float ripples = 1.0 + 0.3 * cavernFbm(vec2(world.x + 77.0, world.y + 301.0), 40.0, fp) + 0.25 * cavernFbm(vec2(world.x + 13.0, 2.3 * world.y + 5.0), 9.0, fp);\r
  float rim = 1.0 - sm(0.0, 0.9, coverage) * sm(0.0, 3.0, depth);\r
  return color * ripples + vec3(0.04, 0.17, 0.18) * rim;\r
}\r
\r
// water/mod.rs apply_surface without waves (the cave has none): level water and ice over the floor (sea 0, lake 1, river 2).\r
void cavernSurface(inout Material m, float height, int kind, float liquid, float ice, float foam) {\r
  float coverage = min(liquid + ice, 1.0);\r
  if (coverage <= 0.0) return;\r
  float rough = (kind == 0 ? 0.24 : kind == 1 ? 0.17 : 0.22) * (1.0 - clamp(foam, 0.0, 1.0)) + 0.78 * clamp(foam, 0.0, 1.0);\r
  m.normal = cavernUnit(m.normal * (1.0 - coverage) + vec3(0.0, 0.0, 1.0) * liquid + vec3(0.0, 0.0, ice));\r
  m.roughness = m.roughness * (1.0 - coverage) + rough * liquid + 0.54 * ice;\r
  m.snow *= 1.0 - coverage;\r
  m.liquid = liquid;\r
  m.ice = ice;\r
  m.height = m.height * (1.0 - coverage) + (kind == 0 ? 0.0 : height) * coverage;\r
}\r
\r
// mod.rs apply_with_freshwater_pigment for the Cave look after the fresh ice. The cave pigment replaces both the sea colour\r
// (no sea ice, estuary mix, tone or surf under a cave) and the fresh pigment; one pigment call site serves both.\r
Material cavernWater(LandSite site, Material base, WaterFresh w, vec4 sheet) {\r
  if (!w.touched) return base;\r
  Fresh f = w.f;\r
  Material m = base;\r
  m.albedo = w.inland;\r
  float freeze = 0.0;\r
  if (f.ice.freeze > 0.001) {\r
    freeze = f.wet * sheet.a;\r
    m.albedo = cavernWaterMix(m.albedo, sheet.rgb, freeze);\r
    f.wet *= 1.0 - sheet.a;\r
  }\r
  float sea = waterSeaCover(site);\r
  bool isSea = sea > 0.0;\r
  float cover = isSea ? (sea + (1.0 - sea) * f.wet) * waterCrown(site) : f.wet;\r
  if (isSea) {\r
    if (cover <= 0.0) return base;\r
    m = base;\r
  }\r
  if (cover > 0.0) {\r
    vec3 pigment = cavernWaterPigment(site.world, site.footprint, isSea ? max(-site.height, 0.0) : f.depth, cover);\r
    m.albedo = cavernWaterMix(m.albedo, pigment, cover);\r
  }\r
  cavernSurface(m, site.height, isSea ? 0 : w.interior ? 1 : 2, cover, isSea ? 0.0 : freeze, isSea ? 0.0 : f.foam);\r
  return m;\r
}\r
\r
// render()'s paper: the paper-wash appearance maps the luma onto a sepia ramp.\r
vec3 cavernPaper(vec3 color) {\r
  float luma = clamp((color.r * 0.3 + color.g * 0.55 + color.b * 0.15) * 2.6, 0.0, 1.0);\r
  return cavernMix(vec3(0.17, 0.13, 0.10), vec3(0.66, 0.58, 0.44), luma);\r
}\r
`,fn=`// Final tile pass "cavern-compose": cave water over the floor (only where the rock does not fully cover it), the paper\r
// ramp of the paper-wash appearance, the rock mix, the vault height, then the three ground planes.\r
void main() {\r
  uvec4 a = tCavern0();\r
  float mass = uintBitsToFloat(a.x);\r
  if (mass < 0.0) {\r
    encodeMaterial(materialDefault());\r
    return;\r
  }\r
  LandSite s;\r
  Material material;\r
  waterSiteUnpack(tWater0(), tWater1(), s, material);\r
  Material m = material;\r
  if (mass < 1.0) {\r
    uvec4 i = tIce0();\r
    m = cavernWater(s, material, waterFreshUnpack(tFresh0(), tFresh1(), tFresh2()), vec4(unpackHalf2x16(i.x), unpackHalf2x16(i.y)));\r
  }\r
  vec3 flr = uCavernPainted ? cavernPaper(m.albedo) : m.albedo;\r
  vec3 stone = flr;\r
  if (mass > 0.0) {\r
    stone = uintBitsToFloat(tCavernRock0().rgb);\r
    if (uCavernPainted) stone = cavernPaper(stone) * vec3(0.42, 0.38, 0.36);\r
  }\r
  m.albedo = cavernMix(flr, stone, mass);\r
  m.height = material.height;\r
  m.liquid *= 1.0 - mass;\r
  encodeMaterial(m);\r
}\r
`,un=`// cavern.rs floor(): mineral floor, damp and moss, stalagmite / pebble detail (floor_detail) and the fungus groves\r
// (mushroom), with the rooting test of render().\r
\r
// Occupation::cave_clearance\r
float cavernClearance(vec2 world, float fp) {\r
  Occupation o = occAt(world);\r
  return o.clearing || o.cls == 7 || o.cls == 8 || o.cls == 9 ? 0.0 : 1.0 - sm(-fp, fp, o.open);\r
}\r
\r
// render()'s rooted: open floor, clear of towns, still water and river channels.\r
bool cavernRooted(vec2 p, float fp) {\r
  return mCave(p) < 0.5 && cavernClearance(p, fp) > 0.5 && landWaterAt(p) < 0.05 && waterRiverRootIsDry(p);\r
}\r
\r
// cavern.rs floor_detail: (shade, lit) of pebbles and stalagmite cones.\r
vec2 cavernFloorDetail(vec2 world, float fp, float wet) {\r
  if (fp >= 9.2) return vec2(0.0);\r
  vec2 p = world / 2.5;\r
  vec2 cell = floor(p), local = p - cell;\r
  float die = cavernHash(cell + vec2(5.0, 77.0));\r
  float radius = 0.15 + 0.35 * die;\r
  vec2 centre = cavernJitter(cell, vec4(9.0, 1.0, 2.0, 13.0), 0.7, 0.15);\r
  float shade = die >= 0.82 ? 0.3 * (1.0 - sm(radius * 0.6, radius, length(local - centre) * 2.5)) * clamp(radius * 3.0 / fp - 0.6, 0.0, 1.0) : 0.0;\r
  float cluster = sm(0.0, 0.25, cavernFbm(world + vec2(311.0, -57.0), 160.0, fp)) * (1.0 - wet);\r
  p = world / 9.0;\r
  cell = floor(p);\r
  local = p - cell;\r
  die = cavernHash(cell + vec2(71.0, 19.0));\r
  if (die >= 0.55 * cluster) return vec2(shade, 0.0);\r
  centre = cavernJitter(cell, vec4(3.0, 57.0, 41.0, 8.0), 0.6, 0.2);\r
  radius = 0.6 + 1.6 * cavernHash(cell + vec2(88.0, 4.0));\r
  vec2 d = (local - centre) * 9.0;\r
  float r = length(d);\r
  float resolved = clamp(radius * 2.5 / fp - 0.6, 0.0, 1.0);\r
  float cone = 1.0 - sm(radius * 0.7, radius, r);\r
  float lit = clamp(0.5 + 0.5 * dot(d, vec2(-0.774, -0.633)) / max(r, 0.0001), 0.0, 1.0);\r
  float shadow = (1.0 - sm(radius * 0.6, radius * 1.3, length(d + radius * -1.2 * vec2(0.55, 0.45)))) * (1.0 - cone);\r
  shade += resolved * (0.55 * shadow + 0.25 * cone);\r
  return vec2(shade, resolved * 0.9 * cone * lit * max(1.0 - r / radius, 0.0));\r
}\r
\r
struct CavernCap {\r
  vec3 color;\r
  float cover;\r
  float shadow;\r
};\r
\r
// cavern.rs mushroom: one fungus cap per lattice cell, rooted on open floor.\r
CavernCap cavernMushroom(vec2 world, float fp, float spacing, vec2 phase, float density) {\r
  CavernCap none = CavernCap(vec3(0.0), 0.0, 0.0);\r
  vec2 p = world / spacing + phase;\r
  vec2 cell = floor(p), local = p - cell;\r
  float h = cavernHash(cell + vec2(17.0, 233.0) + phase);\r
  if (cavernHash(cell + vec2(401.0, 77.0)) > min(0.2 * density, 1.0)) return none;\r
  vec2 centre = cavernJitter(cell, vec4(5.0, 71.0, 61.0, 2.0), 0.56, 0.22);\r
  vec2 anchor = (cell + centre - phase) * spacing;\r
  float grove = sm(0.04, 0.2, cavernFbm(anchor + vec2(-517.0, 233.0), 520.0, 1.0) + 0.2 * sm(0.05, 0.25, cavernFbm(anchor + vec2(191.0, 23.0), 240.0, 1.0) - 0.1) - 0.1);\r
  float radius = min(0.95 * min(1.0, min(min(centre.x, 1.0 - centre.x), min(centre.y, 1.0 - centre.y))), 0.16 + 0.2 * cavernHash(cell + vec2(23.0, 9.0))) * spacing;\r
  float resolved = clamp(radius * 2.0 / fp - 0.5, 0.0, 1.0);\r
  if (h > 0.7 * grove || resolved == 0.0 || !cavernRooted(anchor, fp)) return none;\r
  vec2 d = (local - centre) / radius * spacing;\r
  float shadow = length(d) >= 1.0 ? resolved * (1.0 - sm(0.75, 1.15, length(d + -0.55 * vec2(0.5, 0.42)))) : 0.0;\r
  float angle = 6.2831855 * cavernHash(cell + vec2(9.0, 4.0));\r
  float s = sin(angle), c = cos(angle);\r
  float r = length(vec2((dot(d, vec2(c, s)) - 0.10) / 0.87, dot(d, vec2(-s, c)) / 0.76));\r
  if (r >= 1.0) return CavernCap(vec3(0.0), 0.0, shadow);\r
  float die = cavernHash(cell + vec2(88.0, 13.0));\r
  vec3 pigment = die < 0.45 ? vec3(0.36, 0.255, 0.365) : die < 0.8 ? vec3(0.4, 0.28, 0.19) : vec3(0.235, 0.345, 0.32);\r
  vec3 cap = pigment * (0.8 + 0.4 * cavernHash(cell + vec2(1.0, 301.0)));\r
  vec3 lip = cavernMix(cap, vec3(0.62, 0.55, 0.44), 0.48);\r
  float lit = 0.3 + 0.85 * cavernDirectional(cavernUnit(vec3(1.3 * d.x, 1.3 * d.y, sqrt(1.0 - r * r))));\r
  vec3 color = cavernMix(cap, lip, sm(0.83, 0.97, r)) * lit;\r
  if (die >= 0.55) {\r
    vec2 spot = d * 3.2 + vec2(die * 9.0, h * 7.0);\r
    if (cavernHash(spot + 3.0) >= 0.72) color = cavernMix(color, vec3(0.62, 0.58, 0.52) * lit, 0.28 * (1.0 - sm(0.18, 0.32, length(spot - floor(spot) - 0.5))) * resolved);\r
  }\r
  if (cavernHash(cell + 7.0) >= 0.66) color += vec3(0.08, 0.19, 0.17) * sm(0.84, 0.98, r);\r
  return CavernCap(color, (1.0 - sm(1.0 - fp / radius, 1.0, r)) * resolved, shadow);\r
}\r
\r
// cavern.rs floor up to its groves: (lit floor colour, grove share).\r
vec4 cavernGround(vec2 world, float fp, vec2 gradient, float wet, float ao) {\r
  float mineral = cavernFbm(world, 900.0, fp);\r
  float grain = cavernFbm(world * 1.7 + vec2(31.0, 5.0), 60.0, fp);\r
  float fine = cavernFbm(world + vec2(73.0, 41.0), 6.0, fp);\r
  float rocky = sm(0.12, 0.45, length(gradient) + 0.15 * grain);\r
  vec3 base = cavernMix(vec3(0.27, 0.24, 0.20), vec3(0.33, 0.32, 0.31), sm(-0.15, 0.20, mineral));\r
  base = cavernMix(base, vec3(0.17, 0.17, 0.18), rocky) * (1.0 + 0.35 * grain + 0.25 * fine);\r
  base = cavernMix(base, vec3(0.24, 0.17, 0.12), 0.35 * sm(0.18, 0.3, mineral) * (1.0 - rocky));\r
  vec3 damp = cavernMix(base, base * vec3(0.55, 0.62, 0.66), wet);\r
  float moss = sm(0.05, 0.25, cavernFbm(world + vec2(191.0, 23.0), 240.0, fp) + 0.25 * wet - 0.1) * (1.0 - rocky);\r
  vec3 color = cavernMix(damp, vec3(0.15, 0.24, 0.20) * (1.0 + 0.5 * fine), 0.7 * moss);\r
  vec2 detail = cavernFloorDetail(world, fp, wet);\r
  float light = cavernLight(gradient) * (1.0 - 0.62 * ao);\r
  color = (color * (1.0 - detail.x) + vec3(0.30, 0.29, 0.27) * detail.y) * light;\r
  return vec4(color, sm(-0.02, 0.2, cavernFbm(world + vec2(-517.0, 233.0), 520.0, fp) + 0.2 * moss - 0.1));\r
}\r
\r
// cavern.rs floor after its groves: fungus caps, their shadows and the far-zoom haze. (colour, cap cover).\r
vec4 cavernCaps(vec2 world, float fp, vec3 color, float grove, float ao, float density) {\r
  if (grove == 0.0 || density == 0.0) return vec4(color, 0.0);\r
  // Two cap lattices (31 m, and 19 m with a phase) from one rolled call site; the first cap that covers wins.\r
  CavernCap cap = CavernCap(vec3(0.0), 0.0, 0.0);\r
  float shadow = 0.0;\r
  if (fp < 20.0) {\r
    for (int i = 0; i < 2 + uLoopZero; i++) {\r
      CavernCap next = cavernMushroom(world, fp, i == 0 ? 31.0 : 19.0, i == 0 ? vec2(0.0) : vec2(0.37, 0.61), density);\r
      shadow = max(shadow, next.shadow);\r
      if (i == 0 || cap.cover <= 0.0) cap = next;\r
    }\r
  }\r
  float haze = min(0.16 * density * grove * (1.0 - clamp(14.0 / fp - 0.5, 0.0, 1.0)), 1.0);\r
  vec3 capColor = cavernMix(vec3(0.19, 0.14, 0.17), cap.color, cap.cover) * (1.0 - 0.45 * ao);\r
  return vec4(cavernMix(color * (1.0 - 0.55 * shadow), capColor, max(cap.cover, haze)), cap.cover);\r
}\r
`,hn=`// Tile pass "cavern-floor": the fungus caps over the floor, then the material and the LandSite render() hands to\r
// water::apply (LandSite::default plus world, footprint, height, gradient and the cap cover as the resolved crown), packed\r
// for C's water passes (oWater0/1).\r
void main() {\r
  vec2 world = bakeWorld();\r
  float fp = bakeFootprint();\r
  uvec4 a = tCavern0(), b = tCavern1();\r
  float mass = uintBitsToFloat(a.x);\r
  vec2 gradient = uintBitsToFloat(b.yz);\r
  bool inside = mass >= 0.0;\r
  vec4 flr = vec4(0.0);\r
  if (inside && mass < 1.0) {\r
    vec4 g = uintBitsToFloat(tCavernGround0());\r
    flr = cavernCaps(world, fp, g.rgb, g.a, uintBitsToFloat(a.z), uCavernFungi * cavernClearance(world, fp));\r
  }\r
  Material m = materialDefault();\r
  m.albedo = flr.rgb * uCavernShade;\r
  m.height = uintBitsToFloat(b.w);\r
  m.normal = cavernUnit(vec3(-gradient, 1.0));\r
  m.roughness = 0.93;\r
  LandSite s = LandSite(world, inside, fp, uintBitsToFloat(b.x), gradient, 0.0, 0.0, 0.0, 0.0, vec3(0.0), 0.0, 0.0, flr.a, 0.0);\r
  waterSitePack(s, m, oWater0, oWater1);\r
}\r
`,mn=`// Tile pass "cavern-ground": oCavernGround0 = the lit floor colour and the grove share (f32 bits) on open floor (mass < 1).\r
void main() {\r
  uvec4 a = tCavern0(), b = tCavern1();\r
  float mass = uintBitsToFloat(a.x);\r
  vec4 g = vec4(0.0);\r
  if (mass >= 0.0 && mass < 1.0) g = cavernGround(bakeWorld(), bakeFootprint(), uintBitsToFloat(b.yz), uintBitsToFloat(a.w), uintBitsToFloat(a.z));\r
  oCavernGround0 = floatBitsToUint(g);\r
}\r
`,vn=`// cavern.rs rock(): dark stone with tint, ridged cracks, fine grain, wind facets and basalt-like columns on the flats.\r
\r
// One crack octave (period, sharpness, strength) of rock()'s table.\r
vec3 cavernCrackOctave(int i) {\r
  return i == 0 ? vec3(140.0, 0.955, 1.0) : i == 1 ? vec3(38.0, 0.965, 1.0) : vec3(10.0, 0.975, 0.7);\r
}\r
\r
// rock()'s facet height field.\r
float cavernFacetHeight(vec2 q, float fp) {\r
  return cavernFbm(q, 26.0, fp) + 0.5 * cavernFbm(q + vec2(9.0, 4.0), 8.0, fp);\r
}\r
\r
vec3 cavernRock(vec2 world, float fp, vec2 gradient, float rim) {\r
  float tint = cavernFbm(world + vec2(401.0, 13.0), 180.0, fp) + 0.6 * cavernFbm(world * 1.3 + vec2(17.0, 88.0), 25.0, fp);\r
  float shade = (1.0 + 0.6 * tint) * (0.25 + 0.9 * cavernLight(gradient));\r
  float crack = 0.0;\r
  for (int i = 0; i < 3 + uLoopZero; i++) {\r
    vec3 o = cavernCrackOctave(i);\r
    float keep = clamp(o.x / fp * 0.35 - 1.0, 0.0, 1.0);\r
    if (keep == 0.0) break;\r
    vec2 p = world / o.x + float(i) * vec2(41.7, 13.3);\r
    vec2 warp = vec2(cavernNoise(p * 1.7 + 3.1), cavernNoise(p * 1.7 - 8.4));\r
    float ridged = 1.0 - abs(2.0 * cavernNoise(p + 0.35 * warp) - 1.0);\r
    crack = max(crack, keep * o.z * sm(o.y - 0.06, o.y, ridged));\r
  }\r
  shade *= 1.0 + 0.55 * cavernFbm(world + vec2(5.0, 61.0), 4.0, fp) + 0.3 * cavernFbm(world + vec2(29.0, 3.0), 1.2, fp);\r
  float facet = clamp(26.0 / fp * 0.25 - 0.5, 0.0, 1.0);\r
  if (facet > 0.0) {\r
    float stride = max(fp, 0.8);\r
    vec2 centre = world + vec2(71.0, -13.0);\r
    // Central differences east then north, from one rolled call site: (h(+e) - h(-e)) / 2 step.\r
    vec2 slope = vec2(0.0);\r
    for (int i = 0; i < 4 + uLoopZero; i++) {\r
      vec2 dir = i < 2 ? vec2(1.0, 0.0) : vec2(0.0, 1.0);\r
      float side = (i & 1) == 0 ? 1.0 : -1.0;\r
      float h = cavernFacetHeight(centre + dir * (side * stride), fp);\r
      if (i < 2) slope.x += side * h;\r
      else slope.y += side * h;\r
    }\r
    slope /= 2.0 * stride;\r
    shade *= rmix(1.0, 0.45 + 1.1 * cavernDirectional(cavernUnit(vec3(-14.0 * slope.x, -14.0 * slope.y, 1.0))), facet);\r
  }\r
  shade *= 1.0 - 0.6 * crack;\r
  float steep = length(gradient);\r
  float columns = clamp(3.4 / fp * 0.25 - 0.6, 0.0, 1.0) * (1.0 - sm(0.06, 0.25, steep));\r
  if (columns > 0.0) {\r
    float cell = 4.5 * (0.7 + 0.6 * cavernNoise(world / 37.0 + vec2(13.0, 7.0)));\r
    vec2 p = world / cell;\r
    vec2 base = floor(p), local = p - base;\r
    float first = 9.0, second = 9.0;\r
    vec2 winner = base;\r
    for (int i = 0; i < 9 + uLoopZero; i++) {\r
      vec2 delta = vec2(float(i % 3 - 1), float(i / 3 - 1));\r
      vec2 candidate = base + delta;\r
      float d = length(delta + cavernJitter(candidate, vec4(3.0, 17.0, 29.0, 5.0), 0.85, 0.075) - local);\r
      if (d < first) {\r
        second = first;\r
        first = d;\r
        winner = candidate;\r
      } else if (d < second) {\r
        second = d;\r
      }\r
    }\r
    float joint = 1.0 - sm(0.04, 0.12 + 1.2 * fp, (second - first) * 0.5 * cell);\r
    vec2 tilt = cavernJitter(winner, vec4(41.0, 3.0, 7.0, 59.0), 0.4, -0.2);\r
    float top = (0.9 + 0.2 * cavernHash(winner + vec2(11.0, 47.0))) * (0.88 + 0.24 * cavernDirectional(cavernUnit(vec3(tilt, 1.0))));\r
    shade *= rmix(1.0, top * (1.0 - 0.2 * joint), columns);\r
  }\r
  shade *= 1.0 - 0.45 * sm(0.35, 1.4, steep);\r
  return vec3(0.052, 0.056, 0.066) * shade + vec3(0.15, 0.16, 0.17) * rim;\r
}\r
`,wn=`// Tile pass "cavern-rock": oCavernRock0 = the shaded rock colour (f32 bits) where the mask rises (mass > 0), else 0.\r
void main() {\r
  uvec4 a = tCavern0(), b = tCavern1();\r
  float mass = uintBitsToFloat(a.x);\r
  vec3 stone = vec3(0.0);\r
  if (mass > 0.0) stone = cavernRock(bakeWorld(), bakeFootprint(), uintBitsToFloat(b.yz), uintBitsToFloat(a.y)) * uCavernShade;\r
  oCavernRock0 = uvec4(floatBitsToUint(stone), 0u);\r
}\r
`,gn=`// cavern.rs wall(), Vault::sample and the floor wetness of render(). The vault section is built once per world and\r
// roof on the CPU (cavern.ts, Vault::new: distance sweeps over the whole mask) and sampled here.\r
\r
uniform highp sampler2D uCavernVault;\r
uniform vec4 uCavernVaultRect; // the cave mask rectangle: origin, width, 0\r
\r
// ScalarGrid::sample of the vault section (raster.rs Bilinear).\r
float cavernVault(vec2 world) {\r
  ivec4 c;\r
  vec2 f = bilinearAt(world, uCavernVaultRect, textureSize(uCavernVault, 0).x, c);\r
  return bilinearMix(texelFetch(uCavernVault, c.xy, 0).r, texelFetch(uCavernVault, c.zy, 0).r, texelFetch(uCavernVault, c.xw, 0).r, texelFetch(uCavernVault, c.zw, 0).r, f);\r
}\r
\r
// cavern.rs AXES[i]: east, west, south, north.\r
vec2 cavernAxis(int i) {\r
  return i < 2 ? vec2(i == 0 ? 1.0 : -1.0, 0.0) : vec2(0.0, i == 2 ? 1.0 : -1.0);\r
}\r
\r
// cavern.rs wall: (rock mass, rim light, ambient occlusion of the floor near walls).\r
vec3 cavernWall(vec2 world, float fp, float cell) {\r
  float raw = mCave(world);\r
  float edge = max(0.376 * fp / cell, 0.001);\r
  float rock = clamp((raw - 0.5) / edge + 0.5, 0.0, 1.0);\r
  float ledge = clamp(0.375 * 6.0 / cell, 0.02, 0.45);\r
  float rim = sm(0.5, 0.5 + ledge * 0.35, raw) * (1.0 - sm(0.5 + ledge * 0.35, 0.5 + ledge, raw)) * min(cell / fp * 0.25, 1.0);\r
  float occlusion = 0.0;\r
  if (rock < 1.0) {\r
    for (int i = 0; i < 4 + uLoopZero; i++) {\r
      vec2 a = cavernAxis(i);\r
      occlusion += 0.1875 * mCave(world + 1.5 * cell * a);\r
      occlusion += 0.0875 * mCave(world + 0.70710677 * 4.0 * cell * vec2(a.x - a.y, a.x + a.y));\r
    }\r
  }\r
  return vec3(rock, rim, min(occlusion, 1.0) * (1.0 - rock));\r
}\r
\r
// render()'s wet_at: lake / sea water of the land inputs or a river (RiverTile::coverage).\r
float cavernWetAt(vec2 world, float fp) {\r
  return max(landWaterAt(world), waterRiverCoverage(world, fp));\r
}\r
\r
// render()'s floor wetness: lake shores within a few pixels, or the water here.\r
float cavernWet(vec2 world, float fp, float wetAt) {\r
  float reach = clamp(30.0 / fp, 2.0, 24.0) * fp;\r
  float shore = 0.0;\r
  for (int i = 0; i < 4 + uLoopZero; i++) shore += landWaterAt(world + reach * cavernAxis(i));\r
  return min(max(shore * 0.4, 0.65 * wetAt), 1.0);\r
}\r
`,bn=`// Tile pass "cavern-wall": oCavern0 = rock mass (-1 outside the height grid), rim, occlusion, floor wetness;\r
// oCavern1 = surface height, gradient, material height (the vault section where the rock rises). f32 bits.\r
void main() {\r
  vec2 world = bakeWorld();\r
  float fp = bakeFootprint();\r
  if (!mHeightContains(world)) {\r
    oCavern0 = uvec4(floatBitsToUint(-1.0), 0u, 0u, 0u);\r
    oCavern1 = uvec4(0u);\r
    return;\r
  }\r
  vec3 surface = mHeightFiltered(world, mHeightLodOf(fp));\r
  vec3 wall = cavernWall(world, fp, uCaveRect.z / float(textureSize(uCave, 0).x));\r
  float wetAt = cavernWetAt(world, fp);\r
  float wet = wall.x < 1.0 ? cavernWet(world, fp, wetAt) : 0.0;\r
  float height = wall.x > 0.0 ? rmix(surface.x, cavernVault(world), wall.x) : surface.x;\r
  oCavern0 = uvec4(floatBitsToUint(wall), floatBitsToUint(wet));\r
  oCavern1 = uvec4(floatBitsToUint(surface), floatBitsToUint(height));\r
  // wetAt is the LandSite water coverage, which water never reads (waterSite.glsl): not carried.\r
}\r
`,f=Math.fround,ye=f(Math.SQRT2),he=(e,r,n)=>{const a=Math.min(Math.max(f(f(n-e)/f(r-e)),0),1);return f(f(a*a)*f(3-f(2*a)))};function qe(e,r,n,a){const t=a?-1:1,o=e*e,p=(i,s,l)=>{const d=f(r[s]+l);d<r[i]&&(r[i]=d,n[i]=n[s])};for(let i=0;i<o;i++){const s=a?o-1-i:i,l=s%e,d=(s-l)/e,c=l-t,u=l+t,v=d-t,w=c>=0&&c<e,g=u>=0&&u<e,m=v>=0&&v<e;w&&p(s,s-t,1),m&&p(s,s-t*e,1),w&&m&&p(s,s-t*e-t,ye),g&&m&&p(s,s-t*e+t,ye)}}function xn(e,r,n){const a=n?-1:1,t=e*e,o=f(.5*ye);for(let p=0;p<t;p++){const i=n?t-1-p:p,s=i%e,l=(i-s)/e,d=s-a,c=s+a,u=l-a,v=d>=0&&d<e,w=c>=0&&c<e,g=u>=0&&u<e;v&&(r[i]=Math.max(r[i],f(r[i-a]-.5))),g&&(r[i]=Math.max(r[i],f(r[i-a*e]-.5))),v&&g&&(r[i]=Math.max(r[i],f(r[i-a*e-a]-o))),w&&g&&(r[i]=Math.max(r[i],f(r[i-a*e+a]-o)))}}function De(e,r){const n=new Int32Array(e*e),a=new Float32Array(e*e);for(let t=0;t<e*e;t++){const o=r(t);n[t]=o?t:-1,a[t]=o?0:1/0}return qe(e,a,n,!1),qe(e,a,n,!0),[a,n]}function kn(e,r,n){const a=e.n,t=f(e.width/a),o=a-1,p=u=>{const v=Math.floor(u),w=f(u-v),g=f(w*w),m=f(g*w),S=f(1-w);return[v-1,[f(f(f(S*S)*S)/6),f(f(f(f(3*m)-f(6*g))+4)/6),f(f(f(f(f(-3*m)+f(3*g))+f(3*w))+1)/6),f(m/6)]]},[i,s]=p(f(f(f(r-e.x)/t)-.5)),[l,d]=p(f(f(f(n-e.y)/t)-.5));let c=0;for(let u=0;u<4;u++){const v=Math.min(Math.max(l+u,0),o)*a;let w=0;for(let g=0;g<4;g++)w=f(w+f(e.data[v+Math.min(Math.max(i+g,0),o)]*s[g]));c=f(c+f(w*d[u]))}return c}function tr(e,r,n){const a=e.n,t=a*a,o=f(e.width/a),p=[f(e.x),f(e.y)];n=f(n);const i=f(r.x)===p[0]&&f(r.y)===p[1]&&f(r.width)===f(e.width)&&r.n===a,s=h=>{if(i)return r.data[h];const x=h%a,T=(h-x)/a;return kn(r,f(f(p[0]+f(x*o))+f(.5*o)),f(f(p[1]+f(T*o))+f(.5*o)))},l=h=>f(e.data[h]/255)>=.5,[d,c]=De(a,h=>!l(h)),[u]=De(a,l),v=f(420/o);for(let h=0;h<t;h++)u[h]=Math.min(u[h],v);for(const h of[!1,!0,!1,!0])xn(a,u,h);const w=new Float32Array(t),g=new Float32Array(t);for(let h=0;h<t;h++){w[h]=s(c[h]<0?h:c[h]);const x=f(u[h]*o),T=he(180,420,x),H=f(n*f(f(f(.4+f(1.6*he(0,400,x))))+f(5*T)));g[h]=Math.max(H,Math.min(f(3*x),f(2.2*n)))}let m=new Float32Array(t);for(let h=0;h<t;h++)m[h]=f(w[h]+g[h]);let S=m.slice();for(let h=0;h<3;h++){for(let x=0;x<t;x++){if(!l(x))continue;const T=x%a,H=(x-T)/a;let F=0,O=0;for(let D=Math.max(H-1,0);D<=Math.min(H+1,a-1);D++)for(let $=Math.max(T-1,0);$<=Math.min(T+1,a-1);$++)F=f(F+m[D*a+$]),O++;S[x]=Math.max(f(F/O),f(w[x]+f(.9*g[x])))}[m,S]=[S,m]}const R=new Float32Array(t);for(let h=0;h<t;h++){const x=s(h),T=m[h],H=he(1,2.5,d[h]),F=Math.min(x,T);R[h]=f(F+f(f(T-F)*H))}return R}const Ne=new WeakMap;function yn(e,r,n){return typeof Worker>"u"?Promise.resolve(tr(e,r,n)):new Promise((a,t)=>{const o=new Worker(new URL(""+new URL("cavernVault.worker-B4TabbXc.js",import.meta.url).href,import.meta.url),{type:"module"});o.onmessage=p=>{o.terminate(),a(p.data)},o.onerror=p=>{o.terminate(),t(new Error(`cavern vault worker: ${p.message}`))},o.postMessage({cave:{...e},height:{...r},roof:n})})}function or(e,r,n){const a=`${n}|${r.x}|${r.y}|${r.width}|${r.n}`;let t=Ne.get(e.data);t||Ne.set(e.data,t=new Map);let o=t.get(a);return o||(o=yn(e,r,n),t.set(a,o),o.catch(()=>t.delete(a))),o}const Sn=Object.freeze(Object.defineProperty({__proto__:null,vaultSection:tr,vaultTexture:or},Symbol.toStringTag,{value:"Module"})),N={wall:bn,ground:mn,floor:hn,rock:wn,compose:fn},sr=e=>e.kind==="physical"&&e.terrain?.kind==="cavern",ir=e=>e.terrain;function lr(e){const r=e.recipe.water,n={...e.recipe,water:{...r,...r.visible?{look:{kind:"cave"}}:{},coldOffset:0,thaw:0,lakeDrawdown:0,seaIce:null,waves:0,fresh:[0,0,0,0]}};return{...e,recipe:n}}const _n={name:"cavernCommon",glsl:dn,requires:["noise"],inputs:[],uniforms:({recipe:e})=>{const{darkness:r,fungi:n}=ir(e);return{uCavernFungi:n,uCavernShade:(1-.65*r)/(1-.65*.45),uCavernPainted:+(e.appearance?.kind==="paperWash")}}},Pn=new Float32Array(1),Cn={name:"cavernWall",glsl:gn,requires:["cavernCommon","relief","rivers"],inputs:["height","cave","coast","lakeCoverage"],uniforms:({source:e})=>({uCavernVaultRect:e.cave?[e.cave.x,e.cave.y,e.cave.width,0]:[0,0,1,0]}),textures:({source:e,recipe:r})=>{const n=e.cave;return n?or(n,e.height,ir(r).roof).then(a=>[{name:"uCavernVault",width:n.n,height:n.n,format:"r32f",data:a,filter:"nearest"}]):[{name:"uCavernVault",width:1,height:1,format:"r32f",data:Pn,filter:"nearest"}]}},Ln={name:"cavernFloor",glsl:un,requires:["cavernCommon","landUse","relief","rivers","land","waterSite"],inputs:["cave","occupation"],uniforms:()=>({})},Tn={name:"cavernRock",glsl:vn,requires:["cavernCommon"],inputs:[],uniforms:()=>({})},Rn={name:"cavernCompose",glsl:pn,requires:["cavernCommon","waterBase","waterSite"],inputs:[],uniforms:()=>({})},Mn=Object.freeze(Object.defineProperty({__proto__:null,CAVERN_PASS_MAINS:N,cavernCommon:_n,cavernCompose:Rn,cavernContext:lr,cavernFloor:Ln,cavernRock:Tn,cavernWall:Cn,isCavern:sr},Symbol.toStringTag,{value:"Module"})),Fn=`// water/recipe.rs WaterLook (Multiscale, Painted) and RiverWidth for the water passes, as uniforms. Kind 0 is Satellite's\r
// zoned water (no authored look): every hook then keeps C's physical path.\r
uniform int uWaterLookKind; // 0 none, 1 Multiscale, 2 Painted\r
uniform int uWaterLookStops; // WaterRamp stop count (2..8)\r
uniform vec4 uWaterLookRamp[8]; // stop position, rgb\r
uniform vec4 uWaterLookRiver; // Painted river rgb, WaterRamp band_fraction\r
uniform vec4 uWaterLookDry; // RiverInks dry rgb, Multiscale lake_ice (< 0 = none)\r
uniform vec3 uWaterLookBed;\r
uniform vec3 uWaterLookIce;\r
uniform vec3 uWaterLookIceLine;\r
\r
// WaterRamp::sample over the map width.\r
vec3 waterLookRamp(float distance) {\r
  float position = max(distance, 0.0) / max(uWaterMapWidth * uWaterLookRiver.w, 1e-30);\r
  for (int i = 1; i < 8 + uLoopZero; i++) {\r
    if (i >= uWaterLookStops) break;\r
    vec4 a = uWaterLookRamp[i - 1], b = uWaterLookRamp[i];\r
    if (position <= b.x) return mix(a.yzw, b.yzw, sm(a.x, b.x, position));\r
  }\r
  return uWaterLookRamp[max(uWaterLookStops - 1, 0)].yzw;\r
}\r
\r
// Water::authored_pigment. kind: 0 sea, 1 lake, 2 river (C's composition kinds).\r
vec3 waterLookPigment(int kind, float bank, float light, LandSite s) {\r
  if (uWaterLookKind == 2) {\r
    float luma = max(dot(uWaterFresh.rgb, vec3(0.2126, 0.7152, 0.0722)), 0.05);\r
    vec3 color = kind == 2 ? uWaterLookRiver.rgb * (1.0 + 0.24 * light) : waterLookRamp(bank);\r
    return color * mix(vec3(1.0), uWaterFresh.rgb / luma, 0.3 * uWaterFresh.a);\r
  }\r
  float depthPx = bank / s.footprint;\r
  float shelf = 1.0 - sm(0.0, 3.0, depthPx), rim = sm(0.2, 0.9, depthPx) * (1.0 - sm(1.2, 2.4, depthPx));\r
  vec3 color = waterLookRamp(kind == 0 ? bank : 0.85 * bank);\r
  color = mix(color, vec3(0.16, 0.33, 0.32), shelf * 0.30);\r
  color = mix(color, vec3(0.40, 0.55, 0.52), rim * 0.18);\r
  return color * (1.0 + 0.06 * pattern(s.world, 170.0, s.footprint, waterSeed() + 821u));\r
}\r
\r
// The authored fresh pigment as the composition applies it: Multiscale adds the seasonal palette and the foam.\r
vec3 waterLookFresh(int kind, float bank, float light, float foam, LandSite s) {\r
  vec3 pigment = waterLookPigment(kind, bank, light, s);\r
  if (uWaterLookKind == 1) pigment = mix(mix(pigment, uWaterFresh.rgb, uWaterFresh.a), vec3(0.63, 0.74, 0.75), 0.34 * foam);\r
  return pigment;\r
}\r
\r
// The sea distance the authored sea pigment ramps over (Water::sea_color shore()).\r
float waterLookShore(LandSite s) {\r
  float depth = max(-s.height, 0.0);\r
  return mHasCoast() ? max(mCoast(s.world), 0.0) : depth / max(length(s.gradient), 0.004);\r
}\r
\r
// Water::bed_ink: the look's bed ink, else the palette bed.\r
vec3 waterLookBedInk() {\r
  return uWaterLookKind > 0 ? uWaterLookBed : uWaterBed;\r
}\r
`,An=`// No authored water look (Satellite's zoned water): the look hooks of the water passes fold away at compile time.\r
\r
bool waterLookOn() {\r
  return false;\r
}\r
\r
vec3 waterLookSea() {\r
  return vec3(0.0);\r
}\r
\r
vec3 waterLookEstuary() {\r
  return vec3(0.0);\r
}\r
\r
vec3 waterLookFreshPigment() {\r
  return vec3(0.0);\r
}\r
\r
vec3 waterLookSheet() {\r
  return vec3(0.0);\r
}\r
`,zn=`// Tile pass "water-look" (Physical looks with a Multiscale or Painted water look): the authored sea, estuary and fresh\r
// pigments and the inked fresh-ice sheet (Water::authored_pigment, mod.rs apply) for water-ice and water-compose.\r
// Words: sea rgb, estuary rgb, fresh rgb, ice sheet rgb as halves.\r
void main() {\r
  LandSite s;\r
  Material m;\r
  waterSiteUnpack(tWater0(), tWater1(), s, m);\r
  WaterFresh w = waterFreshUnpack(tFresh0(), tFresh1(), tFresh2());\r
  vec3 sea = vec3(0.0), estuary = vec3(0.0), fresh = vec3(0.0), sheet = vec3(0.0);\r
  if (w.touched) {\r
    int kind = waterSeaCover(s) > 0.0 ? 0 : w.interior ? 1 : 2;\r
    sea = waterLookPigment(0, waterLookShore(s), 0.0, s);\r
    estuary = waterLookPigment(2, 0.0, w.f.light, s);\r
    fresh = waterLookFresh(kind, w.f.bank, w.f.light, w.f.foam, s);\r
    sheet = mix(uWaterLookIce * (1.0 + 0.04 * pattern(s.world, 37.0, s.footprint, waterSeed() + 773u)), uWaterLookIceLine, w.f.ice.edge * 0.9);\r
  }\r
  oLook0 = uvec4(packHalf2x16(sea.rg), packHalf2x16(vec2(sea.b, estuary.r)), packHalf2x16(estuary.gb), packHalf2x16(fresh.rg));\r
  oLook1 = uvec4(packHalf2x16(vec2(fresh.b, sheet.r)), packHalf2x16(sheet.gb), 0u, 0u);\r
}\r
`,Wn=`// The authored water pigments of this pixel, from the water-look words (look0, look1) of the Physical looks family.\r
// Same functions as waterLookNone.glsl, which Satellite's water passes take instead so they carry no look code.\r
\r
bool waterLookOn() {\r
  return uWaterLookKind > 0;\r
}\r
\r
vec3 waterLookSea() {\r
  uvec4 a = tLook0();\r
  return vec3(unpackHalf2x16(a.x), unpackHalf2x16(a.y).x);\r
}\r
\r
vec3 waterLookEstuary() {\r
  uvec4 a = tLook0();\r
  return vec3(unpackHalf2x16(a.y).y, unpackHalf2x16(a.z));\r
}\r
\r
vec3 waterLookFreshPigment() {\r
  uvec4 a = tLook0(), b = tLook1();\r
  return vec3(unpackHalf2x16(a.w), unpackHalf2x16(b.x).x);\r
}\r
\r
vec3 waterLookSheet() {\r
  uvec4 b = tLook1();\r
  return vec3(unpackHalf2x16(b.x).y, unpackHalf2x16(b.y));\r
}\r
`,Hn=`// water/recipe.rs RiverWidth for the river capsules, apart from the colour looks so the land passes that query rivers stay small.\r
uniform int uWaterLookWidth; // 0 physical, 1 cartographic or thinned (screen-width threads)\r
\r
// RiverWidth::radius: cartographic and thinned threads keep a minimum screen width.\r
vec2 waterLookRadius(vec2 radius, float fp) {\r
  if (uWaterLookWidth == 0) return radius;\r
  vec2 screen = min(0.35 + 0.4 * log2(max(2.0 * radius, 6.0) / 6.0), 3.2);\r
  return max(radius, 0.5 * fp * screen);\r
}\r
`,On={name:"waterLook",glsl:Fn,requires:["noise","land","waterBase","waterLookWidth"],inputs:["coast"],uniforms(e){const r=e.recipe.water,n=r.visible&&(r.look?.kind==="multiscale"||r.look?.kind==="painted")?r.look:void 0,a=n?n.ramp.stops:[],t=Array.from({length:8},(i,s)=>a[s]?[a[s][0],...a[s][1]]:[0,0,0,0]).flat(),o=n?.ink,p=n?.kind==="multiscale"&&r.lakes&&n.lakeIce!=null?n.lakeIce:-1;return{uWaterLookKind:n?n.kind==="multiscale"?1:2:0,uWaterLookStops:a.length,uWaterLookRamp:t,uWaterLookRiver:[...n?.kind==="painted"?n.river:[0,0,0],n?n.ramp.bandFraction:1],uWaterLookDry:[...o?.dry??[0,0,0],p],uWaterLookBed:o?.bed??[0,0,0],uWaterLookIce:o?.ice??[0,0,0],uWaterLookIceLine:o?.iceLine??[0,0,0]}}},Bn={name:"waterLookWidth",glsl:Hn,requires:[],inputs:[],uniforms:e=>({uWaterLookWidth:e.recipe.water.visible&&e.recipe.water.riverWidth&&e.recipe.water.riverWidth!=="physical"?1:0})},En={name:"waterLookWidthPhysical",glsl:`uniform int uWaterLookWidth; // always 0 here

vec2 waterLookRadius(vec2 radius, float fp) {
  return radius;
}
`,requires:[],inputs:[],uniforms:()=>({uWaterLookWidth:0})},cr=zn,In={name:"waterLookRead",glsl:Wn,requires:["waterLook"],inputs:[],uniforms:()=>({})},qn={name:"waterLookNone",glsl:An,requires:[],inputs:[],uniforms:()=>({})},Dn={name:"waterLookStage",glsl:"",requires:["waterLook","waterSite","waterBase"],inputs:["coast"],uniforms:()=>({})},Nn=Object.freeze(Object.defineProperty({__proto__:null,waterLook:On,waterLookNone:qn,waterLookPass:cr,waterLookRead:In,waterLookStage:Dn,waterLookWidth:Bn,waterLookWidthPhysical:En},Symbol.toStringTag,{value:"Module"})),jn=`// Shared state of the water passes (water/mod.rs, water/winter.rs). Satellite's WaterInputs: natural water, no city water,\r
// no inlet raster, device pixel ratio 1, painted inland water from lakeCoverage, no authored WaterLook.\r
uniform vec4 uWaterSwitch; // visible, coastal (coast grid), sea in material, river mouths\r
uniform vec4 uWaterLakes; // painted inland water, lake field, procedural lake shore, lake drawdown\r
uniform vec4 uWaterFresh; // FreshWaterPalette seasonal rgb + weight\r
uniform vec3 uWaterReach;\r
uniform vec3 uWaterBed;\r
uniform vec4 uWaterCoast; // swell direction turn (cos, sin), wavelength, strength (0 = no surf)\r
uniform float uWaterMapWidth;\r
uniform vec4 uWaterClimate; // Winter: warmest, coldest, rainfall, phase\r
uniform vec4 uWaterIce; // thaw, sea ice potential (< 0 = none), coast snow, unused\r
// Seed as two exact 16-bit halves: a float uniform cannot hold every u32.\r
uniform vec2 uWaterSeed;\r
\r
uint waterSeed() {\r
  return uint(uWaterSeed.x) | (uint(uWaterSeed.y) << 16);\r
}\r
\r
// coast.rs sea_cover: the sea level crosses the pixel over its height ramp; zero without a coast or with the sea outside the material.\r
float waterSeaCover(LandSite s) {\r
  return uWaterSwitch.y > 0.0 && uWaterSwitch.z > 0.0 ? 1.0 - clamp(s.height / max(s.footprint * length(s.gradient), 1e-4) + 0.5, 0.0, 1.0) : 0.0;\r
}\r
\r
float waterCrown(LandSite s) {\r
  return 1.0 - clamp(s.resolvedCrown, 0.0, 1.0);\r
}\r
\r
// Winter::fresh_freeze: Winter::snow(altitude, false) through the fresh-water threshold.\r
float winterFreshFreeze(float altitude) {\r
  float cooling = 0.0065 * max(altitude, 0.0);\r
  float warm = uWaterClimate.x - cooling, cold = uWaterClimate.y - cooling;\r
  float retention = sm(0.12, 0.7, uWaterClimate.z / max(10.0 * (warm + cold) + 280.0, 120.0));\r
  return sm(0.52, 0.8, sm(2.0, -5.0, mix(cold, warm, uWaterClimate.w) + uWaterIce.x) * retention * (1.0 - sm(0.5, 0.8, uWaterClimate.w)));\r
}\r
\r
float winterShelf(float freeze) {\r
  return 2.0 + 90.0 * freeze * freeze + 600.0 * sm(0.85, 1.0, freeze);\r
}\r
\r
struct FreshIce {\r
  float freeze, channel, still, shore, edge;\r
};\r
\r
float freshIceCoverage(FreshIce s) {\r
  float closed = sm(0.91, 0.99, s.freeze);\r
  return mix(max(closed, (1.0 - s.channel) * sm(0.0, 0.08, s.freeze)), max(closed, sm(-0.05, 0.05, s.freeze - 0.92 * s.shore)), s.still);\r
}\r
\r
struct Fresh {\r
  float wet, depth, transmission, light, foam, inlet;\r
  FreshIce ice;\r
  float bank;\r
};\r
\r
// The fresh-water stage's result, carried from the water-fresh pass to the later passes.\r
struct WaterFresh {\r
  bool touched; // false where apply() returns the land unchanged\r
  bool interior; // lake interior (Kind::Lake) rather than a river\r
  Fresh f;\r
  vec3 inland; // inland_base albedo after dry beds, bank damp and drawdown rings\r
  float lakeDistance; // LakeSite distance (m) for lake_surface\r
  float channelLiquid; // unfiltered channel liquid for the estuary mix\r
};\r
\r
// Three RGBA32UI words: halves throughout (depths and distances in metres keep three significant digits), flags as bits.\r
void waterFreshPack(WaterFresh w, out uvec4 a, out uvec4 b, out uvec4 c) {\r
  Fresh f = w.f;\r
  a = uvec4(packHalf2x16(vec2(f.wet, f.depth)), packHalf2x16(vec2(f.transmission, f.light)), packHalf2x16(vec2(f.foam, f.inlet)), packHalf2x16(vec2(f.bank, 0.0)));\r
  b = uvec4(packHalf2x16(vec2(f.ice.freeze, f.ice.channel)), packHalf2x16(vec2(f.ice.still, f.ice.shore)), packHalf2x16(vec2(f.ice.edge, w.channelLiquid)), uint(w.touched) | uint(w.interior) << 1);\r
  c = uvec4(packHalf2x16(w.inland.rg), packHalf2x16(vec2(w.inland.b, w.lakeDistance)), 0u, 0u);\r
}\r
\r
WaterFresh waterFreshUnpack(uvec4 a, uvec4 b, uvec4 c) {\r
  vec2 a0 = unpackHalf2x16(a.x), a1 = unpackHalf2x16(a.y), a2 = unpackHalf2x16(a.z), a3 = unpackHalf2x16(a.w);\r
  vec2 b0 = unpackHalf2x16(b.x), b1 = unpackHalf2x16(b.y), b2 = unpackHalf2x16(b.z), c1 = unpackHalf2x16(c.y);\r
  Fresh f = Fresh(a0.x, a0.y, a1.x, a1.y, a2.x, a2.y, FreshIce(b0.x, b0.y, b1.x, b1.y, b2.x), a3.x);\r
  return WaterFresh((b.w & 1u) != 0u, (b.w & 2u) != 0u, f, vec3(unpackHalf2x16(c.x), c1.x), c1.y, b2.y);\r
}\r
\r
// Water::optical (sea 0, lake 1, river 2).\r
vec3 waterOptical(int kind, float depth, float cover, LandSite s) {\r
  bool sea = kind == 0;\r
  float m = s.mineral;\r
  vec3 mineral = mix(mix(vec3(0.19, 0.19, 0.175), vec3(0.39, 0.335, 0.27), sm(0.08, 0.35, m)), mix(vec3(0.68, 0.655, 0.57), vec3(0.49, 0.37, 0.285), sm(0.68, 0.94, m)), sm(0.34, 0.66, m));\r
  vec3 shallow = mix(mix(mineral * 0.65, vec3(0.2, 0.33, 0.24), sea ? sm(0.1, 0.9, s.sand) * sm(0.1, 1.0, s.moisture) : 0.5), vec3(0.12, 0.31, 0.32), 0.6);\r
  vec3 deep = sea ? mix(vec3(0.045, 0.16, 0.27), vec3(0.018, 0.065, 0.15), sm(150.0, 3000.0, depth)) : vec3(0.025, 0.12, 0.21);\r
  float optical = sea ? max(depth, 0.0) : kind == 1 ? clamp(depth, 2.5, 12.0) : max(depth, 2.5);\r
  float share = sea ? cover : 1.0;\r
  return mix(shallow, deep, 1.0 - exp(-optical * (sea ? 0.035 : 0.15) * max(share * share, 0.08)));\r
}\r
`,Gn=`// Final water stage (pass water-compose): sea colour mixing, estuaries, surf, fresh-water optics and the level water surface.\r
\r
// Water::fresh_tone: seasonal suspended sediment and the world-scale reach palette.\r
vec3 waterTone(vec3 water, float share, vec2 world, float fp, uint seed) {\r
  float weight = uWaterFresh.a;\r
  if (share <= 0.0 || weight <= 0.0) return water;\r
  float blend = sm(-0.55, 1.25, pattern(world, 2600.0, fp, seed + 903u) + 0.22 * pattern(world, 420.0, fp, seed + 904u));\r
  vec3 tone = mix(uWaterFresh.rgb, uWaterReach, blend) * (0.83 + 0.85 * dot(water, vec3(0.213, 0.715, 0.072)));\r
  return mix(water, tone, share * min(weight + 0.12, 0.88));\r
}\r
\r
vec3 waterSediment(vec3 water, float shallow, float cover, vec2 world, float fp, uint seed) {\r
  float sediment = sm(-0.075, 0.23, water.r - water.b);\r
  vec3 bed = mix(vec3(0.47, 0.49, 0.33), vec3(0.63, 0.46, 0.28), sediment) + clamp(pattern(world, 2.8, fp, seed + 908u), -1.2, 1.2) * vec3(0.075, 0.067, 0.05);\r
  return mix(water, bed, shallow * mix(sqrt(shallow), 0.88, sediment) * (0.6 - 0.18 * sediment) * cover);\r
}\r
\r
// Water::lake_surface: wind lanes on open water.\r
vec3 waterLakeSurface(vec3 color, float distance, float cover, vec2 world, float fp, uint seed) {\r
  float open = sm(150.0, 600.0, distance);\r
  if (open <= 0.0) return color;\r
  float n = pattern(vec2(dot(world, vec2(0.8, 0.6)), 3.0 * dot(world, vec2(-0.6, 0.8))), 1800.0, 3.0 * fp, seed + 781u);\r
  vec3 drift = color * (1.0 + 0.05 * n * open);\r
  return mix(color, mix(drift, drift * vec3(1.03, 1.06, 1.07) + 0.01, 0.6 * sm(0.25, 0.75, n) * open), cover);\r
}\r
\r
// mod.rs apply_surface: level water and ice over the ground (sea 0, lake 1, river 2).\r
void waterSurface(inout Material m, float height, int kind, float liquid, float ice, float foam, vec2 slope) {\r
  float coverage = min(liquid + ice, 1.0);\r
  if (coverage <= 0.0) return;\r
  m.normal = normalize(m.normal * (1.0 - coverage) + normalize(vec3(-slope, 1.0)) * liquid + vec3(0.0, 0.0, ice));\r
  m.roughness = m.roughness * (1.0 - coverage) + mix(kind == 0 ? 0.24 : kind == 1 ? 0.17 : 0.22, 0.78, clamp(foam, 0.0, 1.0)) * liquid + 0.54 * ice;\r
  m.snow *= 1.0 - coverage;\r
  m.liquid = liquid;\r
  m.ice = ice;\r
  // Sea-level and fresh-water surfaces are level at the sample; an overhanging crown keeps its canopy elevation.\r
  m.height = mix(m.height, kind == 0 ? 0.0 : height, coverage);\r
}\r
\r
// mod.rs apply_with_freshwater_pigment after the fresh ice: the sea branch and Water::physical_fresh share one straight path, so each\r
// helper (optics, tone, sediment, surf, apply_surface) is inlined once; FXC compile time grows with every inlined copy.\r
// surf: water-surf's swell, foam and wave slope; estuaryShare: its estuary share (both zero off the sea).\r
Material waterCompose(LandSite site, Material base, WaterFresh w, vec4 sheet, vec4 iced, vec4 surf, float estuaryShare) {\r
  uint seed = waterSeed();\r
  vec2 world = site.world;\r
  float fp = site.footprint;\r
  Fresh f = w.f;\r
  float freeze = 0.0;\r
  Material m = base;\r
  m.albedo = w.inland;\r
  if (f.ice.freeze > 0.001) {\r
    freeze = f.wet * sheet.a;\r
    m.albedo = mix(m.albedo, sheet.rgb, freeze);\r
    f.wet *= 1.0 - sheet.a;\r
  }\r
  float sea = waterSeaCover(site), depth = max(-site.height, 0.0);\r
  bool isSea = sea > 0.0;\r
  int kind = isSea ? 0 : w.interior ? 1 : 2;\r
  float cover = f.wet, estuary = 0.0, liquid = f.wet, ice = freeze, foam = f.foam;\r
  vec2 slope = vec2(0.0);\r
  if (isSea) {\r
    cover = (sea + (1.0 - sea) * f.wet) * waterCrown(site);\r
    if (cover <= 0.0) return base;\r
    m = base;\r
    estuary = estuaryShare;\r
    liquid = (1.0 - iced.a) * cover;\r
    ice = cover * iced.a;\r
  }\r
  if (cover > 0.0) {\r
    // Sea: the iced sea colour, with river optics mixed in at estuaries. Fresh: its own optics, with river optics at lake inlets.\r
    float share = isSea ? (estuary > 0.002 ? estuary * (1.0 - iced.a) : 0.0) : (f.inlet > 0.002 ? f.inlet : 0.0);\r
    vec3 pigment = iced.rgb;\r
    for (int j = isSea ? 1 : 0; j < 2 + uLoopZero; j++) {\r
      // An authored look replaces the optics (B: authored_pigment for the estuary river and the fresh water).\r
      vec3 optics = waterLookOn() ? (isSea ? waterLookEstuary() : waterLookFreshPigment()) : waterOptical(j == 0 ? kind : 2, j == 0 ? f.depth : 8.0, cover, site);\r
      pigment = j == 0 ? optics : share > 0.0 ? mix(pigment, optics, share) : pigment;\r
    }\r
    vec3 color = mix(m.albedo, pigment, cover);\r
    // The authored looks (B) skip the physical lake surface, tone, sediment and stream response; the sea keeps its surf.\r
    bool authored = waterLookOn();\r
    if (!isSea && w.interior && !authored) color = waterLakeSurface(color, w.lakeDistance, cover, world, fp, seed);\r
    if (!authored) color = waterTone(color, isSea ? estuary * liquid : cover, world, fp, seed);\r
    if (isSea) {\r
      // Coast::apply on this colour: the swell scales with its darkness, then the breaking foam.\r
      float dark = (1.0 - sm(0.42, 0.68, dot(color.rg, vec2(0.3, 0.55)) + 0.15 * color.b)) * mix(0.2, 1.0, sm(-0.02, 0.1, color.b - color.r));\r
      color = mix(color + surf.x * dark * vec3(0.85, 0.95, 1.0), vec3(0.84, 0.88, 0.87), min(0.7 * surf.y, 0.7) * liquid);\r
      foam = surf.y;\r
      slope = surf.zw;\r
    } else if (!authored) {\r
      float stream = kind == 2 ? cover : cover * f.inlet;\r
      // Lake sediment, then the running stream (sheen, its own sediment, foam): one sediment call site.\r
      for (int j = 0; j < 2 + uLoopZero; j++) {\r
        if (j == 0 ? !(kind == 1 && f.transmission > 0.002) : stream <= 0.0) continue;\r
        float shallow = f.transmission, amount = cover;\r
        if (j == 1) {\r
          float sheen = pattern(vec2(0.28 * dot(world, vec2(0.89, 0.46)), dot(world, vec2(-0.46, 0.89))), 18.0, fp, seed + 907u);\r
          color = mix(color, vec3(0.51, 0.62, 0.65), stream * (0.035 + 0.085 * sm(0.05, 1.45, sheen)));\r
          shallow = clamp((f.light + 0.105) / 0.26, 0.0, 1.0);\r
          color *= 1.0 - 0.12 * stream * (1.0 - shallow);\r
          amount = stream;\r
        }\r
        color = waterSediment(color, shallow, amount, world, fp, seed);\r
        if (j == 1) color += vec3(0.74, 0.91, 1.0) * 0.15 * f.foam * stream;\r
      }\r
    }\r
    m.albedo = color;\r
  }\r
  waterSurface(m, site.height, kind, liquid, ice, foam, slope);\r
  return m;\r
}\r
`,Un=`// Final tile pass "water-compose": sea or fresh composition over the packed land material, then the three ground planes.\r
void main() {\r
  LandSite s;\r
  Material m;\r
  waterSiteUnpack(tWater0(), tWater1(), s, m);\r
  // physical.rs: Appearance::finish_water sees the land sample before water (B: the Diagnostic water, physical/lookDiagnostic.glsl).\r
  Material land = m;\r
  WaterFresh w = waterFreshUnpack(tFresh0(), tFresh1(), tFresh2());\r
  if (w.touched) {\r
    uvec4 i = tIce0();\r
    uvec4 f = tSurf0();\r
    m = waterCompose(s, m, w, vec4(unpackHalf2x16(i.x), unpackHalf2x16(i.y)), vec4(unpackHalf2x16(i.z), unpackHalf2x16(i.w)), vec4(unpackHalf2x16(f.x), unpackHalf2x16(f.y)), unpackHalf2x16(f.z).x);\r
  }\r
  lookDiagnosticWater(land, m);\r
  encodeMaterial(m);\r
}\r
`,$n=`// Fresh-water stage of water/mod.rs (pass water-fresh): lake shore spline, painted inland water, river channels, banks and the\r
// fresh-ice site, written as the WaterFresh words for the later water passes.\r
\r
float waterShoreHash(vec2 c) {\r
  vec2 v = fract(c * vec2(127.1, 311.7));\r
  v += v.x * (v.x + 19.19) + v.y * (v.y + 19.19);\r
  return fract(v.x * v.y);\r
}\r
\r
// Water::exposed_shore: the bed ink of a drawn-down lake margin.\r
vec3 waterExposedShore(vec2 world) {\r
  float n = 0.0;\r
  for (int k = 0; k < 2 + uLoopZero; k++) {\r
    vec2 p = world / (k == 0 ? 48.0 : 11.0), cell = floor(p), f = p - cell, u = f * f * (3.0 - 2.0 * f);\r
    n += (k == 0 ? 0.6 : 0.4) * mix(mix(waterShoreHash(cell), waterShoreHash(cell + vec2(1.0, 0.0)), u.x), mix(waterShoreHash(cell + vec2(0.0, 1.0)), waterShoreHash(cell + 1.0), u.x), u.y);\r
  }\r
  return uWaterBed * mix(0.92, 1.05, n);\r
}\r
\r
float waterLakeHash(ivec2 c) {\r
  uvec2 v = uvec2(c);\r
  uint h = v.x * 374761393u ^ v.y * 668265263u ^ 1597334677u;\r
  h = (h ^ (h >> 13)) * 1274126177u;\r
  return float(h ^ (h >> 16)) / 4294967296.0 * 2.0 - 1.0;\r
}\r
\r
// raster.rs lake_shore: lakeGeometry.ts cubic control field with its procedural sub-cell shoreline; -4 outside the grid.\r
float waterLakeShore(vec2 p, bool procedural) {\r
  ivec2 base = ivec2(floor(p)) - 1;\r
  vec2 t = fract(p), t2 = t * t, t3 = t2 * t, u = 1.0 - t;\r
  // Arrays, not vectors: D3D emulates dynamic vector indexing with helper calls.\r
  float wx[4] = float[4](u.x * u.x * u.x / 6.0, (3.0 * t3.x - 6.0 * t2.x + 4.0) / 6.0, (-3.0 * t3.x + 3.0 * t2.x + 3.0 * t.x + 1.0) / 6.0, t3.x / 6.0);\r
  float wy[4] = float[4](u.y * u.y * u.y / 6.0, (3.0 * t3.y - 6.0 * t2.y + 4.0) / 6.0, (-3.0 * t3.y + 3.0 * t2.y + 3.0 * t.y + 1.0) / 6.0, t3.y / 6.0);\r
  int n = textureSize(uLake, 0).x;\r
  float shore = 0.0;\r
  for (int k = 0; k < 16 + uLoopZero; k++) {\r
    ivec2 c = base + ivec2(k & 3, k >> 2);\r
    float h = all(greaterThanEqual(c, ivec2(0))) && all(lessThan(c, ivec2(n))) ? texelFetch(uLake, c, 0).r : -4.0;\r
    shore += h * wx[k & 3] * wy[k >> 2];\r
  }\r
  if (procedural && abs(shore) < 0.8) {\r
    float noise = 0.0;\r
    for (int k = 0; k < 3 + uLoopZero; k++) {\r
      vec2 g = p * (k == 0 ? 0.7 : k == 1 ? 2.3 : 6.1), f = fract(g);\r
      ivec2 a = ivec2(floor(g));\r
      f = f * f * (3.0 - 2.0 * f);\r
      noise += (k == 0 ? 0.18 : k == 1 ? 0.055 : 0.018) * mix(mix(waterLakeHash(a), waterLakeHash(a + ivec2(1, 0)), f.x), mix(waterLakeHash(a + ivec2(0, 1)), waterLakeHash(a + 1), f.x), f.y);\r
    }\r
    shore += (1.0 - sm(0.5, 0.8, abs(shore))) * noise;\r
  }\r
  return shore;\r
}\r
\r
// raster.rs lake(): shore control, inside distance in pixels, distance from the shore in metres.\r
vec3 waterLake(vec2 world, float fp, bool procedural) {\r
  float spacing = uLakeRect.z / float(textureSize(uLake, 0).x);\r
  vec2 p = (world - uLakeRect.xy) / spacing - 0.5;\r
  // One loop keeps a single inlined copy of the 16-tap spline: centre, then +-x, +-y half a pixel away.\r
  float v[5];\r
  for (int k = 0; k < 5 + uLoopZero; k++) v[k] = waterLakeShore(p + (k == 0 ? vec2(0.0) : vec2(k == 1 ? 1.0 : k == 2 ? -1.0 : 0.0, k == 3 ? 1.0 : k == 4 ? -1.0 : 0.0) * (0.5 * fp / spacing)), procedural);\r
  return vec3(v[0], v[0] / max(abs(v[1] - v[2]) + abs(v[3] - v[4]), 1e-4), mLake(world).y);\r
}\r
\r
const float WATER_Q = 0.70710677;\r
// Water::ring_min directions: cardinals, BANK_RAYS, ROTATED_BANK_RAYS.\r
const vec2 WATER_RAYS[20] = vec2[20](vec2(1, 0), vec2(0, 1), vec2(-1, 0), vec2(0, -1), vec2(1, 0), vec2(WATER_Q, WATER_Q), vec2(0, 1), vec2(-WATER_Q, WATER_Q), vec2(-1, 0), vec2(-WATER_Q, -WATER_Q), vec2(0, -1), vec2(WATER_Q, -WATER_Q), vec2(0.9238795, 0.38268343), vec2(0.38268343, 0.9238795), vec2(-0.38268343, 0.9238795), vec2(-0.9238795, 0.38268343), vec2(-0.9238795, -0.38268343), vec2(-0.38268343, -0.9238795), vec2(0.38268343, -0.9238795), vec2(0.9238795, -0.38268343));\r
\r
// Water::fresh_ice_site for painted inland water.\r
FreshIce waterFreshIceSite(LandSite s, bool interior, vec3 lake, bool painted, bool coarse) {\r
  // Multiscale lake ice (B): the look's lake_ice replaces the climate freeze of standing water.\r
  float freeze = uWaterLookKind == 1 && uWaterLookDry.w >= 0.0 ? uWaterLookDry.w : winterFreshFreeze(s.height);\r
  if (freeze <= 0.001) return FreshIce(0.0, 0.0, 0.0, 0.0, 0.0);\r
  float still = 0.0, shore = 0.0, edge = 0.0;\r
  if (interior) {\r
    still = painted ? sm(0.0, 2.0, lake.y) : 1.0;\r
    shore = 1.0 - sm(0.0, 24.0, lake.y);\r
    edge = 1.0 - sm(0.5, 3.5, lake.y);\r
  }\r
  float channel = freeze <= 0.5 ? 1.0 : 0.0, rim = 0.0;\r
  if (painted && !coarse) {\r
    float reach = winterShelf(freeze) / s.footprint;\r
    float radius[3] = float[3](1.6, max(reach, 1.0), max(0.5 * reach, 1.0));\r
    float ring[3] = float[3](1.0, 1.0, 1.0);\r
    for (int i = 0; i < 20 + uLoopZero; i++) {\r
      int set = i < 4 ? 0 : i < 12 ? 1 : 2;\r
      ring[set] = min(ring[set], mLakePaint(s.world + trunc(WATER_RAYS[i] * radius[set]) * s.footprint, s.footprint).a);\r
    }\r
    rim = 1.0 - sm(0.2, 0.9, ring[0]);\r
    float inner = freeze < 0.97 && still < 1.0 ? min(ring[1], ring[2]) : 1.0;\r
    channel = 1.0 - (1.0 - sm(0.35, 0.85, inner)) * min(reach, 1.0);\r
  }\r
  return FreshIce(freeze, channel, still, shore, mix(rim, edge, still));\r
}\r
\r
// Water::inland. The painted dry-bed and damp terms vanish for lakeCoverage paint (red is 0, green never exceeds blue), so they are not ported.\r
Fresh waterInland(vec3 paint, float alpha, LandSite s, inout Material m, float crown, bool interior, vec3 lake, bool painted, bool coarse, uint seed) {\r
  float fp = s.footprint, slope = length(s.gradient);\r
  Fresh f = Fresh(alpha * crown, 8.0, 0.0, 0.0, 0.0, 0.0, FreshIce(0.0, 0.0, 0.0, 0.0, 0.0), 0.0);\r
  if (painted) {\r
    f.light = clamp(paint.b - 92.0 / 255.0, -0.18, 0.35);\r
    f.foam = clamp((paint.g - 0.3) / 0.28, 0.0, 1.0);\r
  }\r
  if (f.wet <= 0.0) return f;\r
  if (interior) {\r
    f.bank = max(lake.z, 0.0);\r
    // Unpainted lake coverage is the box-filtered continuous outline.\r
    f.depth = (0.3 + f.bank * mix(0.04, 0.3, sm(0.03, 0.3, slope))) * (painted ? 1.0 : alpha);\r
    float inside = max(lake.y, 0.0) * fp;\r
    float opening = uWaterSwitch.w > 0.0 ? riverMouth(s.world, fp, true) : 0.0;\r
    f.inlet = opening * exp2(-inside / 22.0);\r
    float distance = mix(inside, f.bank, sm(0.16, 0.75, lake.x));\r
    float shelf = mix(9.0, 42.0, sm(-1.0, 1.0, pattern(s.world, 92.0, fp, seed + 909u))) / (1.0 + 7.0 * slope);\r
    f.transmission = exp2(-distance / shelf) * (1.0 - sm(0.01 * uWaterMapWidth, 0.016 * uWaterMapWidth, distance)) * (1.0 - f.inlet);\r
    f.light = mix(f.light, -0.1, f.inlet);\r
    f.foam *= 1.0 - f.inlet;\r
    float drop = uWaterLakes.w * 80.0;\r
    if (drop > 1.0 && lake.y >= 0.0) {\r
      float retreat = drop * mix(0.16, 1.0, sm(-1.0, 1.0, pattern(s.world, 180.0, fp, seed + 905u))) / (1.0 + 8.0 * slope);\r
      float ring = (1.0 - sm(0.58 * retreat, retreat, inside)) * (1.0 - opening);\r
      m.albedo = mix(m.albedo, waterExposedShore(s.world), f.wet * ring * (1.0 - m.snow));\r
      f.wet *= 1.0 - ring;\r
    }\r
  }\r
  if (f.wet > 0.0) f.ice = waterFreshIceSite(s, interior, lake, painted, coarse);\r
  return f;\r
}\r
\r
// winter.rs channel_ice at device pixel ratio 1 (WaterInputs default): border ice grown from the banks.\r
FreshIce winterChannelIce(float freeze, float bank, float fp, bool coarse) {\r
  if (coarse) return FreshIce(freeze, freeze <= 0.5 ? 1.0 : 0.0, 0.0, 0.0, 0.0);\r
  float reach = winterShelf(freeze) / fp, inward = bank / fp;\r
  float inner = freeze < 0.97 ? 0.5 + inward - max(reach, 1.0) : 1.0;\r
  return FreshIce(freeze, 1.0 - (1.0 - sm(0.35, 0.85, inner)) * min(reach, 1.0), 0.0, 0.0, 1.0 - sm(0.2, 0.9, inward - 0.5));\r
}\r
\r
// Water::channel: exposed gravel, bank damp, the running thread and its border ice.\r
Fresh waterChannel(RiverChannel ch, LandSite s, inout Material m, float crown, bool coarse) {\r
  float bare = 1.0 - m.snow, fp = s.footprint;\r
  if (ch.bed > 0.0) {\r
    vec2 w = s.world, q = vec2(0.83 * w.x + 0.56 * w.y, -0.56 * w.x + 0.83 * w.y);\r
    float bend = riverNoise(w / 38.0);\r
    float wash = riverNoise(vec2(q.x / 53.0 + 1.7 * bend, q.y / 53.0 - 0.8 * bend));\r
    float lens = riverNoise(vec2(q.x / 21.0 - 2.3 * wash, q.y / 9.0 + 1.6 * wash));\r
    float fine = fp < 1.8 ? (riverNoise(vec2(w.x / 2.1 + 1.8 * lens, w.y / 2.1 - 2.4 * lens)) - 0.5) * (1.0 - sm(0.45, 1.8, fp)) : 0.0;\r
    vec3 inkBed = waterLookBedInk(); // the look's bed ink (B)\r
    vec3 bed = mix(mix(inkBed, vec3(0.66, 0.63, 0.56), 0.5), inkBed * 1.07, sm(0.19, 0.85, 0.65 * wash + 0.35 * lens) * (1.0 - 0.45 * ch.scour)) * mix(1.0, 0.47, ch.scour) + 0.055 * (wash - 0.5) + 0.048 * fine;\r
    if (uWaterLookKind > 0) bed = mix(bed, uWaterLookDry.rgb, 0.5 * (1.0 - ch.bedInterior));\r
    else bed.b = min(bed.b, bed.r - 0.155);\r
    m.albedo = mix(m.albedo, bed, ch.bed * bare * crown * 0.72);\r
  }\r
  if (ch.damp > 0.0) {\r
    float running = sm(0.2, 0.7, ch.dampRunning);\r
    m.albedo *= 1.0 - 0.3 * ch.damp * running * crown;\r
    m.albedo = mix(m.albedo, waterLookBedInk(), 0.4 * ch.damp * (1.0 - running) * bare * crown);\r
  }\r
  float wet = max(ch.liquid, ch.pools) * crown, freeze = uWaterLookKind == 1 ? ch.freeze : winterFreshFreeze(s.height);\r
  Fresh f = Fresh(wet, 8.0, 0.0, clamp(0.255 + 0.26 * (1.0 - ch.depth) - 92.0 / 255.0, -0.18, 0.35), ch.foam, 0.0, FreshIce(0.0, 0.0, 0.0, 0.0, 0.0), max(ch.bank, 0.0));\r
  if (wet > 0.0 && freeze > 0.001) f.ice = winterChannelIce(freeze, ch.bank, fp, coarse);\r
  return f;\r
}\r
\r
// mod.rs apply_with_freshwater_pigment up to the fresh ice: decides sea / lake / river and runs Water::channel or Water::inland.\r
// Sea pixels keep the fresh state too: the sea cover mixes in the fresh water that remains after its ice.\r
WaterFresh waterFreshStage(LandSite site, Material base) {\r
  WaterFresh w = WaterFresh(false, false, Fresh(0.0, 0.0, 0.0, 0.0, 0.0, 0.0, FreshIce(0.0, 0.0, 0.0, 0.0, 0.0), 0.0), base.albedo, 0.0, 0.0);\r
  if (uWaterSwitch.x <= 0.0 || !site.inside) return w;\r
  uint seed = waterSeed();\r
  vec2 world = site.world;\r
  float fp = site.footprint;\r
  bool coastal = uWaterSwitch.y > 0.0, painted = uWaterLakes.x > 0.0, lakes = uWaterLakes.y > 0.0, coarse = fp >= 16.0;\r
  vec4 paint = painted ? mLakePaint(world, fp) : vec4(0.0);\r
  float alpha = paint.a;\r
  RiverChannel ch = riverChannelUnpack(tRiver0(), tRiver1());\r
  if (waterSeaCover(site) <= 0.0 && alpha <= 0.0 && (painted || !lakes) && ch.liquid == 0.0 && ch.bed == 0.0 && ch.damp == 0.0) return w;\r
  w.touched = true;\r
  w.channelLiquid = ch.liquid;\r
  bool level = site.height >= 0.0 || !coastal;\r
  bool hasLake = lakes && level && (!painted || alpha > 0.0);\r
  vec3 lake = hasLake ? waterLake(world, fp, uWaterLakes.z > 0.0) : vec3(0.0);\r
  if (!painted) alpha = hasLake ? clamp(lake.y + 0.5, 0.0, 1.0) : 0.0;\r
  bool channel = (!hasLake || lake.x <= 0.0) && (alpha <= 0.0 || ch.liquid > 0.0);\r
  w.interior = hasLake && (lake.x > 0.0 || (!painted && alpha > 0.0 && !channel));\r
  w.lakeDistance = lake.z;\r
  if (!level) return w;\r
  Material wet = base;\r
  if (channel) w.f = waterChannel(ch, site, wet, waterCrown(site), coarse);\r
  else if (alpha > 0.0) w.f = waterInland(paint.rgb / max(paint.a, 1e-6), alpha, site, wet, waterCrown(site), w.interior, lake, painted, coarse, seed);\r
  w.inland = wet.albedo;\r
  return w;\r
}\r
`,Vn=`// Tile pass "water-fresh": the fresh-water stage of water::apply from the packed site and material, into the WaterFresh words.\r
void main() {\r
  LandSite s;\r
  Material m;\r
  waterSiteUnpack(tWater0(), tWater1(), s, m);\r
  waterFreshPack(waterFreshStage(s, m), oFresh0, oFresh1, oFresh2);\r
}\r
`,Kn=`// Tile pass "water-ice": the fresh-ice sheet (winter::fresh_ice) and the iced sea colour (sea_color + winter::sea_ice).\r
// Word: sheet rgb + cover, sea rgb + ice cover, as halves.\r
void main() {\r
  LandSite s;\r
  Material m;\r
  waterSiteUnpack(tWater0(), tWater1(), s, m);\r
  WaterFresh w = waterFreshUnpack(tFresh0(), tFresh1(), tFresh2());\r
  vec4 sheet = vec4(0.0), sea = vec4(0.0);\r
  if (w.touched) {\r
    bool coarse = s.footprint >= 16.0, freshOn = w.f.ice.freeze > 0.001;\r
    // The sea cover mixes in the fresh water left after its ice, so the fresh sheet's cover comes first.\r
    float wet = w.f.wet * (freshOn ? 1.0 - freshIceCoverage(w.f.ice) : 1.0), seaCover = waterSeaCover(s);\r
    float cover = (seaCover + (1.0 - seaCover) * wet) * waterCrown(s);\r
    bool seaOn = seaCover > 0.0 && cover > 0.0;\r
    winterIces(s, w.f.ice, freshOn, seaOn ? waterSeaColor(s, cover, coarse) : vec3(0.0), seaOn, coarse, waterSeed(), sheet, sea);\r
  }\r
  oIce0 = uvec4(packHalf2x16(sheet.rg), packHalf2x16(sheet.ba), packHalf2x16(sea.rg), packHalf2x16(sea.ba));\r
}\r
`,Zn=`// Tile pass "water-river": RiverTile::channel at every pixel (zero without capsules), for water-fresh.\r
void main() {\r
  riverChannelPack(riverChannel(bakeWorld(), bakeFootprint()), oRiver0, oRiver1);\r
}\r
`,Yn=`// RiverTile::channel's result and its packing between the water-river pass and water-fresh (two RGBA32UI words of halves).\r
struct RiverChannel {\r
  float liquid, bed, pools, damp, dampRunning, bank, depth, foam, scour, bedInterior, freeze;\r
};\r
\r
void riverChannelPack(RiverChannel c, out uvec4 a, out uvec4 b) {\r
  a = uvec4(packHalf2x16(vec2(c.liquid, c.bed)), packHalf2x16(vec2(c.pools, c.damp)), packHalf2x16(vec2(c.dampRunning, c.bank)), packHalf2x16(vec2(c.depth, c.foam)));\r
  b = uvec4(packHalf2x16(vec2(c.scour, c.bedInterior)), packHalf2x16(vec2(c.freeze, 0.0)), 0u, 0u);\r
}\r
\r
RiverChannel riverChannelUnpack(uvec4 a, uvec4 b) {\r
  vec2 a0 = unpackHalf2x16(a.x), a1 = unpackHalf2x16(a.y), a2 = unpackHalf2x16(a.z), a3 = unpackHalf2x16(a.w), b0 = unpackHalf2x16(b.x);\r
  return RiverChannel(a0.x, a0.y, a1.x, a1.y, a2.x, a2.y, a3.x, a3.y, b0.x, b0.y, unpackHalf2x16(b.y).x);\r
}\r
`,Xn=`// The material and the LandSite fields water reads, packed between the last land pass and the water passes (two RGBA32UI words).\r
// The land-cover pass calls waterSitePack(r.site, r.material, oWater0, oWater1); water passes read them at the same pixel through\r
// tWater0() / tWater1(). LandSite itself stays in land.glsl. Fields water never reads (sediment, beach, waterCoverage, woodlandCover)\r
// are not packed and read back as zero. resolvedCrown is always Some on land in Rust (land.rs sets Some(0) when crowns are off).\r
\r
uint sitePk4(vec4 v) {\r
  uvec4 b = uvec4(floor(clamp(v, 0.0, 1.0) * 255.0 + 0.5));\r
  return b.x | b.y << 8 | b.z << 16 | b.w << 24;\r
}\r
\r
vec4 siteUpk4(uint w) {\r
  return vec4(uvec4(w, w >> 8, w >> 16, w >> 24) & 255u) / 255.0;\r
}\r
\r
// Word 0: albedo rg, albedo b + temperature (halves), normal xy + resolved crown + inside (unorm8; the planes store normals as\r
// unorm8 anyway), material height (f32). Word 1: liquid, ice, snow, roughness (unorm8), land height (f32: sea cover needs\r
// centimetres near 0 m), gradient (halves), canopy, sand, moisture, mineral (unorm8). Moisture is only read through\r
// smooth(0.1, 1.0, moisture), so clamping it to 1 is exact.\r
void waterSitePack(LandSite s, Material m, out uvec4 w0, out uvec4 w1) {\r
  w0 = uvec4(packHalf2x16(m.albedo.rg), packHalf2x16(vec2(m.albedo.b, s.temperature)), sitePk4(vec4(0.5 + 0.5 * m.normal.xy, s.resolvedCrown, s.inside ? 1.0 : 0.0)), floatBitsToUint(m.height));\r
  w1 = uvec4(sitePk4(vec4(m.liquid, m.ice, m.snow, m.roughness)), floatBitsToUint(s.height), packHalf2x16(s.gradient), sitePk4(vec4(m.canopy, s.sand, s.moisture, s.mineral)));\r
}\r
\r
void waterSiteUnpack(uvec4 w0, uvec4 w1, out LandSite s, out Material m) {\r
  vec2 rg = unpackHalf2x16(w0.x), bt = unpackHalf2x16(w0.y);\r
  vec4 n = siteUpk4(w0.z), q = siteUpk4(w1.x), c = siteUpk4(w1.w);\r
  vec2 nxy = n.xy * 2.0 - 1.0;\r
  m = Material(vec3(rg, bt.x), c.x, vec3(nxy, sqrt(max(1.0 - dot(nxy, nxy), 0.0))), uintBitsToFloat(w0.w), q.x, q.y, q.z, q.w);\r
  s = LandSite(bakeWorld(), n.w > 0.5, bakeFootprint(), uintBitsToFloat(w1.y), unpackHalf2x16(w1.z), bt.y, c.y, c.z, c.w, vec3(0.0), 0.0, 0.0, n.z, 0.0);\r
}\r
`,Jn=`// Sea surface terms of water::apply (pass water-surf): the estuary share (river optics mixed into the sea) and Coast::apply.\r
\r
// coast.rs Coast::apply without its input colour: x = swell (scaled by the colour's darkness in water-compose), y = foam,\r
// zw = static wave slope. The colour enters Coast::apply only through that darkness and the foam mix, so the split is exact.\r
vec4 waterSurf(LandSite s, uint seed, float open) {\r
  vec4 surf = vec4(0.0);\r
  if (uWaterCoast.w <= 0.0 || open <= 0.0) return surf;\r
  int n = textureSize(uCoast, 0).x;\r
  ivec4 c;\r
  vec2 t = bilinearAt(s.world, uCoastRect, n, c);\r
  float a = texelFetch(uCoast, c.xy, 0).r, b = texelFetch(uCoast, c.zy, 0).r, e = texelFetch(uCoast, c.xw, 0).r, d = texelFetch(uCoast, c.zw, 0).r;\r
  float distance = mix(mix(a, b, t.x), mix(e, d, t.x), t.y);\r
  if (distance < -200.0 || distance > 1800.0) return surf;\r
  float cell = uCoastRect.z / float(n);\r
  vec2 gradient = vec2(mix(b - a, d - e, t.y), mix(e - a, d - b, t.x)) / cell;\r
  float gradientLength = length(gradient);\r
  vec2 normal = gradient / max(gradientLength, 1e-5);\r
  vec2 up = vec2(uWaterCoast.x * normal.x - uWaterCoast.y * normal.y, uWaterCoast.y * normal.x + uWaterCoast.x * normal.y);\r
  float exposure = sm(-40.0, 220.0, mCoast(s.world + up * 300.0)) * mix(0.3, 1.0, sm(-40.0, 450.0, mCoast(s.world + up * 900.0))) * uWaterCoast.w;\r
  if (exposure < 0.01) return surf;\r
  float slope = max(length(s.gradient), 0.004), fp = s.footprint, l0 = uWaterCoast.z;\r
  float depth = mix(min(max(-s.height, 0.0) / slope, 3.0 * cell), max(distance, 0.0), sm(cell, 3.0 * cell, distance));\r
  float wavelength = max(l0 * sqrt(min(depth, 450.0) / 450.0), 6.0);\r
  float phase = depth < 450.0 ? 2.0 * sqrt(450.0 * depth) / l0 : (450.0 + depth) / l0;\r
  float resolved = (1.0 - sm(wavelength / 40.0, wavelength / 16.0, fp)) * mix(1.0, 0.35, sm(1.0, 2.5, fp)) * (1.0 - sm(2.5, 4.5, fp));\r
  float width = mix(5.0, 26.0, 1.0 - sm(0.04, 0.5, slope)) * min(exposure, 1.0);\r
  float band = max(width, 1.2 * fp);\r
  if (resolved <= 0.0 && depth >= band) return surf;\r
  float warp = noise3(vec3(s.world / (5.0 * l0), 0.0), seed + 773u), segment = noise3(vec3(s.world / (2.0 * l0), 0.0), seed + 774u);\r
  phase = 6.2831855 * (phase + 0.18 * warp);\r
  float pieces = sm(-0.15, 0.7, segment), crest = 0.5 + 0.5 * cos(phase);\r
  if (resolved > 0.0) {\r
    float strength = (0.15 + 0.85 * pieces) * resolved * sm(0.6, 0.92, gradientLength) * (1.0 - sm(250.0, 800.0, depth)) * sm(0.0, 8.0, depth);\r
    surf.x = 0.05 * exposure * (crest * crest - 0.375) * strength * open;\r
    // A static surface profile for the light pass, following the same crests.\r
    surf.zw = -normal * sin(phase) * strength * exposure * 0.08;\r
  }\r
  if (depth < band) {\r
    float breaking = mix(0.3, sm(0.55, 0.95, crest), 1.0 - sm(wavelength / 12.0, wavelength / 5.0, fp));\r
    float swash = (1.0 - sm(0.1 * band, 0.3 * band, depth)) * sm(-0.1, 0.6, segment + 0.4 * warp) * pieces;\r
    float keep = 1.0 - sm(0.6, 1.5, fp);\r
    float holes = keep > 0.0 ? mix(0.45, sm(-0.3, 0.9, noise3(vec3(s.world / 3.5, 0.0), seed + 775u)), keep) : 0.45;\r
    surf.y = (1.0 - sm(0.4 * band, band, depth)) * (width / band) * max(0.75 * breaking * pieces, 0.6 * swash) * holes * min(exposure, 1.0);\r
  }\r
  return surf;\r
}\r
\r
// The sea branch's estuary share after both ices: x = estuary, y = open water (liquid), z = cover; zero off the sea.\r
vec3 waterEstuary(LandSite site, WaterFresh w, vec4 sheet, vec4 iced, uint seed) {\r
  float sea = waterSeaCover(site);\r
  if (sea <= 0.0) return vec3(0.0);\r
  float wet = w.f.wet * (w.f.ice.freeze > 0.001 ? 1.0 - sheet.a : 1.0);\r
  float cover = (sea + (1.0 - sea) * wet) * waterCrown(site);\r
  if (cover <= 0.0) return vec3(0.0);\r
  float depth = max(-site.height, 0.0), estuary;\r
  if (site.height >= 0.0) estuary = wet;\r
  else if (uWaterSwitch.w > 0.0) estuary = riverMouth(site.world, site.footprint, false);\r
  else estuary = w.channelLiquid * (1.0 - sm(0.0, max(3.0 + (w.channelLiquid > 0.002 ? 1.4 * pattern(site.world, 95.0, site.footprint, seed + 906u) : 0.0), 1.0), depth));\r
  return vec3(estuary, (1.0 - iced.a) * cover, cover);\r
}\r
`,Qn=`// Tile pass "water-surf": the estuary share and the coastal swell, foam and wave slope for water-compose.\r
// Word: swell, foam | slope x, y | estuary, unused (halves) | unused.\r
void main() {\r
  LandSite s;\r
  Material m;\r
  waterSiteUnpack(tWater0(), tWater1(), s, m);\r
  WaterFresh w = waterFreshUnpack(tFresh0(), tFresh1(), tFresh2());\r
  vec4 surf = vec4(0.0);\r
  vec3 estuary = vec3(0.0);\r
  if (w.touched) {\r
    uvec4 i = tIce0();\r
    uint seed = waterSeed();\r
    estuary = waterEstuary(s, w, vec4(unpackHalf2x16(i.x), unpackHalf2x16(i.y)), vec4(unpackHalf2x16(i.z), unpackHalf2x16(i.w)), seed);\r
    if (estuary.z > 0.0) surf = waterSurf(s, seed, estuary.y);\r
  }\r
  oSurf0 = uvec4(packHalf2x16(surf.xy), packHalf2x16(surf.zw), packHalf2x16(vec2(estuary.x, 0.0)), 0u);\r
}\r
`,ea=`// Fresh-water sheets and coastal sea ice: water/winter.rs (pack surface, floes, sea ice, fresh ice). Winter::new is folded into the\r
// uniforms of waterBase.\r
\r
// Winter::sea_state: concentration, looseness.\r
vec2 winterSeaState(float temperature) {\r
  float c = uWaterIce.y >= 0.0 ? uWaterIce.y : sm(-2.0, -9.0, temperature);\r
  return vec2(c, (1.0 - uWaterIce.z) * (1.0 - sm(0.82, 1.0, c)));\r
}\r
\r
float winterProgress(float c, float loose, float depth) {\r
  float reach = 2.0 + 24.0 * c * c;\r
  float fast = min(max((depth - 0.5 * reach) / (0.5 * reach + 40.0), 0.0), mix(1.0, 0.3, clamp(c / 0.82, 0.0, 1.0)));\r
  float shallow = sm(0.0, 3.0, depth);\r
  return mix(fast, 1.0 - 0.7 * c + 0.3 * (1.0 - shallow) - 0.12 * shallow * (1.0 - sm(5.0, 20.0, depth)), loose);\r
}\r
\r
float winterDrop(float c, float t) {\r
  return sm(mix(0.15, 0.45, c), 1.0, t);\r
}\r
\r
float winterMeanPack(float c, float t) {\r
  return (1.0 - winterDrop(c, t)) * (1.0 - 0.25 * sm(0.3, 1.0, t));\r
}\r
\r
float winterLead(float distance, float margin, float fp) {\r
  return clamp((min(distance + 0.5 * fp, margin) - max(distance - 0.5 * fp, -margin)) / fp, 0.0, 1.0);\r
}\r
\r
// winter.rs plate: edge distance, id, offset to the floe seed.\r
vec4 winterPlate(vec2 world, float scale, uint salt) {\r
  vec2 q = world / scale;\r
  ivec2 cell = ivec2(floor(q));\r
  vec2 local = fract(q);\r
  float first = 10.0, second = 10.0, id = 0.0;\r
  vec2 fd = vec2(0.0), sd = vec2(0.0);\r
  for (int k = 0; k < 9 + uLoopZero; k++) {\r
    ivec2 o = ivec2(k % 3, k / 3) - 1;\r
    uint h = fhash(ivec3(cell + o, 0), salt);\r
    vec2 delta = vec2(o) + 0.1 + 0.8 * vec2(uvec2(h, h >> 10) & 1023u) / 1023.0 - local;\r
    float d = dot(delta, delta);\r
    if (d < first) {\r
      second = first;\r
      sd = fd;\r
      first = d;\r
      fd = delta;\r
      id = float(h >> 20) / 4095.0;\r
    } else if (d < second) {\r
      second = d;\r
      sd = delta;\r
    }\r
  }\r
  return vec4((second - first) / max(2.0 * length(sd - fd), 1e-5) * scale, id, fd * scale);\r
}\r
\r
struct WaterPack {\r
  vec3 color;\r
  float body, cover, fracture;\r
};\r
\r
// winter.rs pack_surface: warped floes in two sizes, slush and brash.\r
WaterPack winterPack(vec3 water, vec2 world, float fp, uint seed, float c, float raw, vec2 gradient) {\r
  float t = clamp(raw, 0.0, 1.0), pw = max(fp, 0.3), resolved = 1.0 - sm(25.0, 60.0, fp), gate = sm(0.0, 0.25, c);\r
  float slush = (1.0 - sm(0.1, 0.8, t)) * gate;\r
  water = mix(water, vec3(0.4, 0.5, 0.56), 0.65 * slush);\r
  float body = 0.0, fracture = 1e30, id3 = 0.0;\r
  // The five patterns of pack_surface (warp x, warp y, erosion, grain, brash) from one rolled call site: each inlined noise\r
  // copy costs FXC compile time. They are pure, so evaluating the resolved-only ones everywhere changes nothing.\r
  float pt[5];\r
  for (int k = 0; k < 5 + uLoopZero; k++) pt[k] = pattern(world + (k == 1 ? vec2(517.0, -293.0) : vec2(0.0)), k < 2 ? 260.0 : k == 2 ? 16.0 : k == 3 ? 120.0 : 22.0, fp, seed + uint(k == 0 ? 755 : k == 1 ? 756 : k == 2 ? 757 : k == 3 ? 753 : 758));\r
  if (resolved > 0.0) {\r
    vec2 q = world + vec2(pt[0], pt[1]) * 38.0;\r
    float erode = pt[2];\r
    float erosion = max(1.0 + 0.9 * erode, 0.15);\r
    float scale = 140.0;\r
    vec4 floe = winterPlate(q, scale, seed + 751u);\r
    fracture = floe.x;\r
    float tf = clamp(raw + dot(gradient, floe.zw), 0.0, 1.0);\r
    body = 1.0 - winterLead(floe.x, sm(0.0, 0.15, tf) * (0.3 + (0.6 + 1.6 * tf) * fract(floe.y * 3.17)) * erosion, pw);\r
    if (tf > 0.15 + 0.55 * floe.y) {\r
      scale = 52.0;\r
      floe = winterPlate(q, scale, seed + 754u);\r
      tf = clamp(raw + dot(gradient, floe.zw), 0.0, 1.0);\r
      fracture = min(fracture, 1.6 * floe.x);\r
      body *= 1.0 - winterLead(floe.x, (0.3 + (0.5 + 1.4 * tf) * fract(floe.y * 3.17)) * erosion, pw);\r
    }\r
    float radius = scale * mix(1.3, 0.42, sm(0.25, 1.0, tf)) * (1.0 + 0.12 * erode);\r
    id3 = fract(floe.y * 3.17);\r
    body *= clamp((radius - length(floe.zw)) / pw + 0.5, 0.0, 1.0) * float(fract(floe.y * 7.13) >= winterDrop(c, tf));\r
  }\r
  body = mix(body, winterMeanPack(c, t), 1.0 - resolved) * gate;\r
  vec3 tone = mix(vec3(0.75, 0.82, 0.87), vec3(0.84, 0.89, 0.91) * (0.96 + 0.07 * id3 * resolved), sm(0.1, 0.45, t)) + 0.008 * pt[3];\r
  if (resolved > 0.0) water = mix(water, tone * 0.92, 0.7 * sm(0.25, 0.6, pt[4]) * slush);\r
  return WaterPack(mix(water, tone, body), body, body + (1.0 - body) * 0.65 * slush, fracture);\r
}\r
\r
// winter.rs fresh_ice (job 0) and sea_ice (job 1) through one rolled loop, so pack_surface is inlined once (FXC cost).\r
// sheet: fresh-ice rgb + cover of the water; sea: iced sea rgb + ice cover. A job whose input is off returns zero.\r
void winterIces(LandSite site, FreshIce fi, bool freshOn, vec3 seaColor, bool seaOn, bool coarse, uint seed, out vec4 sheet, out vec4 sea) {\r
  sheet = vec4(0.0);\r
  sea = vec4(0.0);\r
  vec2 state = winterSeaState(site.temperature);\r
  float depth = max(-site.height, 0.0), raw = winterProgress(state.x, state.y, depth);\r
  float cover = freshIceCoverage(fi), closed = sm(0.91, 0.99, fi.freeze);\r
  for (int j = 0; j < 2 + uLoopZero; j++) {\r
    bool fresh = j == 0;\r
    if (fresh ? !freshOn : !seaOn) continue;\r
    // An authored look inks its fresh ice sheet (B: mod.rs apply, water.inks(); from the water-look words).\r
    if (fresh && waterLookOn()) {\r
      sheet = vec4(waterLookSheet(), cover);\r
      continue;\r
    }\r
    // Coarse tiles and an ice-free sea take the area means without floes.\r
    if (fresh ? coarse || cover <= 0.0 : state.x <= 0.0 || coarse) {\r
      if (fresh) sheet = vec4(0.75, 0.82, 0.87, cover);\r
      else if (state.x <= 0.0) sea = vec4(seaColor, 0.0);\r
      else {\r
        float ice = winterMeanPack(state.x, clamp(raw, 0.0, 1.0)) * sm(0.0, 0.25, state.x);\r
        sea = vec4(mix(seaColor, vec3(0.84, 0.89, 0.91), ice), ice);\r
      }\r
      continue;\r
    }\r
    // The marine pack's 52 m and 140 m floes, scaled to a river (9x) or a lake (1.35x) with the matching footprint.\r
    float frequency = fresh ? (fi.still < 0.5 ? 9.0 : 1.35) : 1.0;\r
    vec2 pw = site.world * frequency;\r
    float pf = site.footprint * frequency;\r
    float drift = 0.0, frost = 0.0;\r
    vec2 g = vec2(0.0);\r
    if (fresh) {\r
      drift = pattern(pw, 96.0, pf, seed + 771u);\r
      frost = pattern(pw, 19.0, pf, seed + 773u);\r
    } else if (pf < 60.0) {\r
      vec2 step = site.gradient * pf * 0.5;\r
      g = vec2(winterProgress(state.x, state.y, max(depth - step.x, 0.0)) - winterProgress(state.x, state.y, max(depth + step.x, 0.0)), winterProgress(state.x, state.y, max(depth - step.y, 0.0)) - winterProgress(state.x, state.y, max(depth + step.y, 0.0))) / pf;\r
      g *= min(0.02 / max(length(g), 1e-6), 1.0);\r
    }\r
    WaterPack pack = winterPack(fresh ? vec3(0.3, 0.47, 0.55) : seaColor, pw, pf, seed, fresh ? 1.0 : state.x, fresh ? 0.59 * (1.0 - sm(0.32, 0.98, fi.freeze)) + 0.24 * sm(0.32, 1.3, -drift) : raw, g);\r
    if (!fresh) {\r
      sea = vec4(pack.color, pack.cover);\r
      continue;\r
    }\r
    vec3 ice = mix(pack.color, pack.color * vec3(0.72, 0.85, 0.92), 0.75 * (1.0 - sm(-1.1, 1.2, drift + 0.3 * frost)) * pack.body);\r
    float seam = winterLead(pack.fracture, mix(0.72, 1.25, fi.still) * sm(-0.65, 0.85, 0.24 - 0.68 * drift + 0.48 * frost), max(pf, 0.3));\r
    sheet = vec4(mix(ice, vec3(0.36, 0.5, 0.59), 0.72 * pack.body * seam * (1.0 - sm(16.0, 42.0, pf))), cover);\r
  }\r
  if (freshOn && !waterLookOn()) sheet.rgb = mix(sheet.rgb, vec3(0.47, 0.6, 0.67), 0.42 * fi.edge * mix(1.0, closed, fi.still));\r
}\r
\r
// Water::sea_color without an authored look, before its sea ice: optical sea, warm shelf, arid and cold tints.\r
vec3 waterSeaColor(LandSite site, float cover, bool coarse) {\r
  // An authored look ramps its own sea over the shore distance (B: Water::authored_pigment, from the water-look words).\r
  if (waterLookOn()) return waterLookSea();\r
  float depth = max(-site.height, 0.0), t = site.temperature;\r
  vec3 color = waterOptical(0, depth, cover, site);\r
  if (!coarse) {\r
    float warm = sm(17.0, 25.0, t), shelf = exp(-depth * 0.06);\r
    color = mix(color, vec3(0.07, 0.4, 0.46), warm * shelf * 0.65);\r
    color = mix(color, vec3(0.36, 0.7, 0.66), warm * exp(-depth * 0.35) * 0.5);\r
    color = mix(color, vec3(0.03, 0.16, 0.33), sm(500.0, 150.0, uWaterClimate.z) * (1.0 - shelf) * 0.35);\r
    color = mix(color, vec3(0.8 * color.r, 0.9 * color.g + 0.01, color.b + 0.02), sm(6.0, -1.0, t) * 0.6);\r
  }\r
  return color;\r
}\r
`,ra=2*Math.PI,Q=(e,r,n)=>{const a=Math.min(1,Math.max(0,(n-e)/(r-e)));return a*a*(3-2*a)},na=e=>e-Math.floor(e);function dr(e,r,n,a){let t=(Math.imul(e,2654435769)^Math.imul(r,2246822507)^Math.imul(n,3266489909)^a)>>>0;return t=Math.imul(t^t>>>16,2146121005)>>>0,t=Math.imul(t^t>>>15,2221713035)>>>0,(t^t>>>16)>>>0}function pr(e){const r=e.recipe.water,n=r.visible&&r.seaInMaterial!==!1;return{...r,waves:n?r.waves:0,seaIce:n?r.seaIce:void 0,lakeDrawdown:r.lakes?r.lakeDrawdown:0,proceduralLakeShore:r.lakes&&r.proceduralLakeShore}}function fr(e){const{temperature:r,rainfall:n,date:a}=e.recipe.climate,t=pr(e),o=6+.5*Math.max(10-r,0),p=r+o,i=r-o-t.coldOffset,s=.5-.5*Math.cos(ra*na(a+1-.08)),l=n/Math.max(10*(p+i)+280,120),d=Q(.12,.7,l),c=Q(2,-5,i+(p-i)*s+t.thaw)*d,u=Q(.325,.575,Math.max(c,Q(2.5,-2.5,p)*d));return{warmest:p,coldest:i,rainfall:n,phase:s,thaw:t.thaw,seaIce:t.seaIce??-1,coastSnow:u}}const aa={name:"waterBase",glsl:jn,requires:["noise","land"],inputs:[],uniforms:e=>{const r=pr(e),{source:n,recipe:a}=e,t=fr(e),o=a.seed>>>0,p=!!n.coast,i=r.seaInMaterial!==!1,s=dr(7,3,1,o+771>>>0),l=.6*((s&1023)/1023-.5),d=p&&i&&r.waves>0?Math.min(2,Math.max(0,r.waves)):0;return{uWaterSwitch:[+r.visible,+p,+i,+r.riverMouths],uWaterLakes:[+(r.lakes&&!!n.lakeCoverage),+(r.lakes&&!!n.lake),+r.proceduralLakeShore,r.lakeDrawdown],uWaterFresh:r.fresh,uWaterReach:r.reach,uWaterBed:r.bed,uWaterCoast:[Math.cos(l),Math.sin(l),95+60*(s>>>10&255)/255,d],uWaterMapWidth:n.height.width,uWaterClimate:[t.warmest,t.coldest,t.rainfall,t.phase],uWaterIce:[t.thaw,t.seaIce,t.coastSnow,0],uWaterSeed:[o&65535,o>>>16]}}},U=()=>({}),ta={name:"waterSite",glsl:Xn,requires:["land"],inputs:[],uniforms:U},oa={name:"riverState",glsl:Yn,requires:[],inputs:[],uniforms:U},sa={name:"waterFresh",glsl:$n,requires:["waterBase","waterSite","riverState","riverMouth","waterLook"],inputs:["lake","lakeCoverage"],uniforms:U},ia={name:"waterWinter",glsl:ea,requires:["waterBase","waterSite"],inputs:[],uniforms:U},la={name:"waterSurf",glsl:Jn,requires:["waterBase","waterSite","riverMouth"],inputs:["coast"],uniforms:U},ca={name:"waterCompose",glsl:Gn,requires:["waterBase","waterSite"],inputs:[],uniforms:U},ie=[{name:"water0",format:"rgba32ui"},{name:"water1",format:"rgba32ui"}],ee=["water0","water1","fresh0","fresh1","fresh2"];function ce({look:e}){const r=e==="read"?"waterLookRead":"waterLookNone",n=e==="read"?["look0","look1"]:[],a=[{name:"water-river",kind:"tile",modules:["riverChannel"],main:Zn,outputs:k("river",2)},{name:"water-fresh",kind:"tile",modules:["waterFresh"],main:Vn,reads:["water0","water1","river0","river1"],outputs:k("fresh",3)},{name:"water-ice",kind:"tile",modules:[r,"waterWinter"],main:Kn,reads:[...ee,...n],outputs:k("ice",1)},{name:"water-surf",kind:"tile",modules:["waterSurf"],main:Qn,reads:[...ee,"ice0"],outputs:k("surf",1)},{name:"water-compose",kind:"tile",modules:[r,"waterCompose","physicalLookDiagnostic"],main:Un,reads:[...ee,"ice0","surf0",...n]}];if(e==="none")return a;const t={name:"water-look",kind:"tile",modules:["waterLookStage"],main:cr,outputs:k("look",2),reads:ee,skip:o=>o.recipe.kind!=="physical"||!o.recipe.water.visible||!(o.recipe.water.look?.kind==="multiscale"||o.recipe.water.look?.kind==="painted")};return[...a.slice(0,2),t,...a.slice(2)]}const da=Object.freeze(Object.defineProperty({__proto__:null,WATER_SITE_OUTPUTS:ie,forestHash:dr,riverState:oa,waterBase:aa,waterCompose:ca,waterFresh:sa,waterPasses:ce,waterSite:ta,waterSurf:la,waterWinter:fr,waterWinterModule:ia},Symbol.toStringTag,{value:"Module"})),pa=`// occupation.rs pieces shared by the holding pass and the paint pass: the site, the surface noise, crop colours and the Holding result.\r
\r
// occupation.rs Site\r
struct OccSite {\r
  vec2 world;\r
  float footprint;\r
  uint seed;\r
  float date;\r
  float humidity;\r
  float wet;\r
  float snow;\r
  float floor;\r
  vec3 micro;\r
  vec2 gradient;\r
};\r
\r
float surf(vec2 world, float scale, uint salt) {\r
  return noise3(vec3(world / scale, 0.0), salt);\r
}\r
\r
float detailEdgeRange() {\r
  return max(2.5 * byteCell(uLandDetail, uLandDetailRect), 6.0);\r
}\r
\r
// edge_distance: signed strip-edge distance of the holdings raster.\r
float edgeDistance(vec2 world) {\r
  return (2.0 * mLandDetailLevel(world, 0).a - 1.0) * detailEdgeRange();\r
}\r
\r
// The strip-edge distance with the edge between two strips rebuilt, and the unit direction into the pixel's own strip (zero\r
// where the raster gives no direction). The raster holds the unsigned distance to the nearest edge, a V along a shared\r
// edge; bilinear filtering rounds that V into a bump whose height depends on where the edge crosses the texels, so the edge\r
// read straight off the raster wobbled into a staircase. Extrapolated from one and a quarter cells inside the strip, where\r
// the distance is linear, it lies on the true edge again.\r
vec3 holdingEdge(vec2 world, float footprint) {\r
  float sd = edgeDistance(world);\r
  float cell = byteCell(uLandDetail, uLandDetailRect);\r
  if (footprint >= cell * 2.0 || abs(sd) >= cell * 1.2) return vec3(sd, 0.0, 0.0);\r
  vec2 grad = vec2(0.0);\r
  for (int i = 0; i < 3 + uLoopZero; i++) {\r
    vec2 dir = i == 0 ? vec2(0.0, 1.0) : vec2(i == 1 ? -0.8660254 : 0.8660254, -0.5);\r
    grad += mLandDetailLevel(world + dir * cell * 0.5, 0).a * dir;\r
  }\r
  float magnitude = length(grad);\r
  if (magnitude * 4.0 * detailEdgeRange() / (1.5 * cell) <= 0.5) return vec3(sd, 0.0, 0.0);\r
  vec2 inward = grad / magnitude;\r
  float reach = 1.25 * cell;\r
  return vec3(min(sd, edgeDistance(world + inward * reach) - reach), inward);\r
}\r
\r
// The holding share of a pixel: the antialiased signed edge distance, from the footprint's level of the raster once the\r
// pixel spans cells. The clamped distance averages to R (2 f - 1) over a pixel much wider than its range R, so dividing by\r
// min(footprint, R) gives the covered fraction f there and a pixel-wide ramp on a near edge: field limits stay the\r
// polygons' straight lines at every zoom instead of the occupation grid's class steps.\r
float holdingCoverage(vec2 world, float sd, float footprint) {\r
  float cell = byteCell(uLandDetail, uLandDetailRect);\r
  if (footprint < cell) {\r
    float halfPixel = 0.5 * max(footprint, 0.25);\r
    return sm(-halfPixel, halfPixel, sd);\r
  }\r
  float range = detailEdgeRange();\r
  float filtered = (2.0 * mLandDetailSample(world, log2(footprint / cell)).a - 1.0) * range;\r
  return clamp(0.5 + 0.5 * filtered / min(footprint, range), 0.0, 1.0);\r
}\r
\r
// The crop bytes of the pixel's own strip: the sample follows \`inward\` (holdingEdge) into the plot so adjacent rows and crop\r
// tones meet at the edge.\r
vec4 holdingDetail(vec2 world, float footprint, vec3 edge) {\r
  float cell = byteCell(uLandDetail, uLandDetailRect);\r
  if (edge.yz != vec2(0.0)) world += edge.yz * (cell * 1.2 - edge.x);\r
  return mLandDetailSample(world, max(log2(footprint / cell), 0.0));\r
}\r
\r
vec3 winterCrop(float crop) {\r
  return mix(vec3(0.31, 0.25, 0.19), vec3(0.25, 0.35, 0.19), sm(0.3, 0.8, crop));\r
}\r
\r
vec3 fieldDry(float crop, float green, vec3 bare) {\r
  vec3 turned = mix(bare, vec3(0.40, 0.31, 0.22), 0.55);\r
  vec3 color = mix(turned, mix(bare, vec3(0.58, 0.50, 0.37), 0.45), sm(0.03, 0.17, crop));\r
  color = mix(color, vec3(0.66, 0.59, 0.42), sm(0.17, 0.3, crop));\r
  color = mix(color, mix(vec3(0.33, 0.38, 0.20), vec3(0.25, 0.37, 0.17), green), sm(0.7, 0.8, crop));\r
  return mix(mix(turned, vec3(0.31, 0.37, 0.20), sm(0.3, 0.8, crop)), color, green);\r
}\r
\r
struct Holding {\r
  vec3 color;\r
  float roughness;\r
  vec2 slope;\r
  bool hasCrop;\r
  float crop;\r
  float edge;\r
};\r
\r
// holding_position + holding\r
`,fa={name:"crops",glsl:pa,requires:["noise"],inputs:["landDetail"],uniforms:()=>({})},ua=Object.freeze(Object.defineProperty({__proto__:null,crops:fa},Symbol.toStringTag,{value:"Module"})),ha=`// The crown cell table of a tile (pass "land-crown-cells"): every candidate crown cell the tile's pixels can visit is searched\r
// once (forestCrown with search = true) instead of once per pixel that visits it. A pixel visits up to 7 x 25 cells and its\r
// neighbours visit almost the same ones, so the per-pixel search repeated each cell tens to thousands of times per tile.\r
//\r
// Layout (RGBA32UI, the tile's size): level L keeps an n x n torus of cells (n a multiple of 4, cell c at c mod n), 4 x 4\r
// cells per texel (16 serial searches per fragment keeps enough fragments in flight), alive bits in .x, stand-interior bits\r
// (edge exactly 0, see forestCrown) in .y. Levels sit on shelves from the coarsest; a finer level that no longer fits is\r
// left out: where crowns show (crownVis needs a stand radius of 0.9 px), their level is above 2 log2(fp / 1.8) - 1, so the\r
// levels that drop out at large footprints hold no visible crowns. Texel (L, side - 1) is level L's header (n, x, y; n = 0\r
// when left out), so readers take the layout the table was built with. The torus lets a reader index a cell without the\r
// builder's tile-origin rounding.\r
\r
const int CROWN_TABLE_BLOCK = 4;\r
\r
// Positive modulo for cell coordinates of either sign (GLSL leaves % of negative operands undefined).\r
ivec2 crownTorus(ivec2 cell, int n) {\r
  return (cell + n * 65536) % n;\r
}\r
`,ma=`// Tile pass "land-crown-cells": the crown cell table of the tile (output oCrownCell0, layout in crownCells.glsl), read by\r
// land-crowns. Skipped with land-crowns.\r
void main() {\r
  ivec2 texel = bakePixel();\r
  // Every tile scratch target has the tile's size.\r
  int side = textureSize(uStand0, 0).x;\r
  float fp = max(bakeFootprint(), 0.02), extent = float(side) * fp;\r
  // land-cover shows crowns where the pixel's stand radius exceeds 0.9 px (crownVis). Cells whose own stand radius stays under\r
  // 0.7 of that bound (stands vary between a crown and the pixels it covers) hold no crown worth searching, and since a crown's\r
  // level exceeds 2 log2(radius / 1.8) - 1 (forestCrown), neither do levels up to 2 log2(0.35 fp) - 1.\r
  float minRadius = 0.63 * fp, minLevel = 2.0 * log2(0.35 * fp) - 1.0;\r
  // The layout, coarsest level first, on shelves: n cells a side cover the tile, the reach of forestHit's neighbourhood\r
  // (2 cells before, 1 after) and a margin. The last row holds the headers.\r
  int found = -1, n = 0, x = 0, y = 0, shelf = 0;\r
  ivec2 corner = ivec2(0);\r
  for (int level = uForestLevels - 1; level >= 0; level--) {\r
    int cells = (int(extent / (2.0 * exp2(0.5 * float(level)))) + 11) / CROWN_TABLE_BLOCK * CROWN_TABLE_BLOCK, blocks = cells / CROWN_TABLE_BLOCK;\r
    if (float(level) <= minLevel) continue;\r
    if (x + blocks > side) {\r
      y += shelf;\r
      x = 0;\r
      shelf = 0;\r
    }\r
    if (x + blocks > side || y + blocks >= side) continue;\r
    if (texel.y == side - 1 && texel.x == level) {\r
      oCrownCell0 = uvec4(uint(cells), uint(x), uint(y), 0u);\r
      return;\r
    }\r
    if (texel.x >= x && texel.x < x + blocks && texel.y >= y && texel.y < y + blocks) {\r
      found = level;\r
      corner = ivec2(x, y);\r
      n = cells;\r
    }\r
    x += blocks;\r
    shelf = max(shelf, blocks);\r
  }\r
  oCrownCell0 = uvec4(0u);\r
  if (found < 0) return;\r
  float spacing = 2.0 * exp2(0.5 * float(found));\r
  // The torus holds the cells [lo, lo + n): lo two cells before the reach of the tile's first pixel.\r
  ivec2 lo = ivec2(floor((uBakeOrigin + vec2(uBakePixel) * uBakeMetres) / spacing)) - 4;\r
  ivec2 base = (texel - corner) * CROWN_TABLE_BLOCK;\r
  uvec2 bits = uvec2(0u);\r
  for (int j = 0; j < CROWN_TABLE_BLOCK * CROWN_TABLE_BLOCK + uLoopZero; j++) {\r
    ivec2 cell = lo + crownTorus(base + ivec2(j % CROWN_TABLE_BLOCK, j / CROWN_TABLE_BLOCK) - lo, n);\r
    // The widest crown the cell's stand can grow: the riparian one (needle share x 0.3, see forestCrown).\r
    vec2 centre = crownCentre(cell, found, spacing);\r
    if (!rectContains(uForestRect, centre)) continue;\r
    Stand st = standAt0(centre);\r
    st.needle *= 0.3;\r
    if (standRadius(st) < minRadius) continue;\r
    Crown c = forestCrown(cell, found, spacing, true, false);\r
    if (!c.alive) continue;\r
    uint bit = 1u << uint(j);\r
    bits.x |= bit;\r
    if (c.edge > 0.5) bits.y |= bit;\r
  }\r
  oCrownCell0 = uvec4(bits, 0u, 0u);\r
}\r
`,ur=ma,va={name:"crownCells",glsl:ha,requires:["crowns"],inputs:[],uniforms:()=>({})},wa=Object.freeze(Object.defineProperty({__proto__:null,crownCells:va,crownCellsPass:ur},Symbol.toStringTag,{value:"Module"})),ga=`// The build half of ForestTile::crowns (pass "land-crowns"): the crowns land-crown-cells marked alive (sampler uCrownCell0),\r
// built and added to the Hit from one forestCrown call site.\r
\r
vec2 cmul(vec2 a, vec2 b) {\r
  return vec2(a.x * b.x - a.y * b.y, a.x * b.y + a.y * b.x);\r
}\r
\r
float crownOutline(Crown c, vec2 n, float aa) {\r
  uint h = c.id * 0x9e3779b9u;\r
  vec2 phase = c.phases.xy, phase3 = c.phases.zw;\r
  float amp = c.needle ? 0.07 : 0.13;\r
  vec2 c2 = vec2(n.x * n.x - n.y * n.y, 2.0 * n.x * n.y);\r
  vec2 c3 = vec2(n.x * (4.0 * n.x * n.x - 3.0), n.y * (3.0 - 4.0 * n.y * n.y));\r
  float star = sm(1.5, 5.0, c.radius / max(aa, 1e-4));\r
  float extras = 0.0;\r
  if (c.needle && star > 0.0) {\r
    vec2 c5 = cmul(c2, c3);\r
    float angle = atan(n.y, n.x) * (8.0 + floor(draw(h, 16) * 4.0));\r
    float boughs = -0.035 + 0.055 * (0.5 + 0.5 * (cos(angle) * phase.x - sin(angle) * phase.y));\r
    extras = star * ((0.02 + 0.012 * draw(h, 16)) * dot(c5, cmul(phase, phase3)) + 0.015 * dot(cmul(c2, c5), phase3) + 0.015 * dot(n, phase) + boughs);\r
  }\r
  return c.radius * (1.0 + dot(c2, phase) * 0.35 * amp + dot(c3, phase3) * (c.needle ? 0.6 : 0.28) * amp * (c.needle ? mix(0.3, 0.8, star) : 1.0) + extras);\r
}\r
\r
void hitAdd(inout Hit hit, Crown c, vec2 world, float aa, float umbrella) {\r
  vec2 d = world - c.centre;\r
  if (c.needle) {\r
    float reach = min(length(d) / max(c.radius, 0.001), 1.0);\r
    d -= (vec2(draw(c.id, 16), draw(c.id, 24)) - 0.5) * c.radius * 0.24 * (1.0 - reach);\r
  }\r
  float dist = length(d);\r
  if (dist >= 2.0 * c.radius + aa) return;\r
  vec2 radial = d / max(dist, 1e-4);\r
  float radius = crownOutline(c, radial, aa);\r
  hit.near = min(hit.near, dist / radius);\r
  float alpha = crownAlpha(c, world, radius, dist, aa);\r
  if (alpha <= 0.0) return;\r
  hit.cover = 1.0 - (1.0 - hit.cover) * (1.0 - alpha);\r
  float rel = min(dist / radius, 1.0), r2 = rel * rel, tip = sqrt(r2 + 0.006);\r
  float top = c.height - c.depth * (c.needle ? tip : mix(r2, r2 * r2, umbrella));\r
  if (hit.has && hit.top >= top) return;\r
  float slope = c.depth / c.radius * (c.needle ? rel / tip : mix(2.0 * rel, 4.0 * r2 * rel, umbrella));\r
  hit.has = true;\r
  hit.crown = c;\r
  hit.top = max(top, 0.0);\r
  hit.relative = rel;\r
  hit.slope = -slope * radial;\r
}\r
\r
Hit hitNone() {\r
  Hit hit;\r
  hit.cover = 0.0;\r
  hit.near = 9.0;\r
  hit.has = false;\r
  return hit;\r
}\r
\r
// land-cover blends the crowns only where the pixel's own stand resolves them (forestBlend: stand height >= 0, crownVis > 0);\r
// elsewhere the Hit is never read, so the pass skips the search.\r
bool crownsResolved(float fp) {\r
  vec4 s = uintBitsToFloat(tStand0());\r
  return s.x >= 0.0 && sm(0.9, 2.0, standRadius(Stand(0.0, s.x, s.y, 0.0, forestClimate())) / fp) > 0.0;\r
}\r
\r
Hit forestHit(vec2 world, float fp) {\r
  float aa = fp * 0.75;\r
  Hit hit = hitNone();\r
  if (!crownsResolved(fp)) return hit;\r
  float umbrella = forestClimate().kind.z;\r
  // The table layout of each level (crownCells.glsl): n cells a side (0 when left out) and its corner texel.\r
  int side = textureSize(uCrownCell0, 0).y;\r
  uvec3 header[7];\r
  for (int level = 0; level < uForestLevels; level++) header[level] = texelFetch(uCrownCell0, ivec2(level, side - 1), 0).xyz;\r
  // One flat loop over (level, cell), k = level * 25 + row * 5 + column, at most 5 x 5 cells a level by construction of\r
  // \`reach\`: nested loops made FXC compile the crown build for seconds.\r
  for (int k = 0; k < uForestLevels * 25; k++) {\r
    int level = k / 25, n = int(header[level].x);\r
    if (n == 0) continue;\r
    float spacing = 2.0 * exp2(0.5 * float(level));\r
    vec2 grid = world / spacing;\r
    float reach = 1.36 + min(aa / spacing, 0.5);\r
    ivec2 lo = ivec2(ceil(grid - reach - 0.85)), hi = ivec2(floor(grid + reach - 0.15)), o = ivec2(k % 5, (k / 5) % 5), cell = lo + o;\r
    if (cell.x > hi.x || cell.y > hi.y) continue;\r
    uvec2 u = uvec2(crownTorus(cell, n));\r
    uvec4 t = texelFetch(uCrownCell0, ivec2(header[level].yz + (u >> 2u)), 0);\r
    uint bit = (u.y & 3u) * 4u + (u.x & 3u);\r
    // hitAdd ignores a crown from 2 radii + aa (a needle crown shifts its centre by up to 0.17 radius), and no crown is wider\r
    // than 1.14 spacings: skip building those.\r
    if (((t.x >> bit) & 1u) == 0u || distance(world, crownCentre(cell, level, spacing)) >= 2.5 * spacing + aa) continue;\r
    hitAdd(hit, forestCrown(cell, level, spacing, false, ((t.y >> bit) & 1u) != 0u), world, aa, umbrella);\r
  }\r
  return hit;\r
}\r
`,ba={name:"crownHit",glsl:ga,requires:["crowns","crownCells"],inputs:[],uniforms:()=>({})},xa=Object.freeze(Object.defineProperty({__proto__:null,crownHit:ba},Symbol.toStringTag,{value:"Module"})),ka=`// The packed crown Hit: two RGBA32UI words written by land-crowns (samplers uCrown0..1). Only the fields the forest stage reads.\r
\r
void crownPack(Hit h, out uvec4 w0, out uvec4 w1) {\r
  float flags = (h.has ? 1.0 : 0.0) + (h.crown.needle ? 2.0 : 0.0) + (h.crown.riparian ? 4.0 : 0.0);\r
  w0 = uvec4(h.has ? h.crown.id : 0u, floatBitsToUint(h.has ? h.top : 0.0), packHalf2x16(vec2(h.cover, h.near)), packHalf2x16(vec2(h.relative, h.crown.radius)));\r
  w1 = uvec4(packHalf2x16(h.slope), packHalf2x16(vec2(h.crown.edge, flags)), crownInkWord(h), 0u);\r
}\r
`,ya={name:"crownPack",glsl:ka,requires:["forestCommon","pack"],inputs:[],uniforms:()=>({})},Sa=Object.freeze(Object.defineProperty({__proto__:null,crownPack:ya},Symbol.toStringTag,{value:"Module"})),_a=`// forestHit for the land-cover pass: the crown Hit of this pixel from the land-crowns words. Where land-crowns was skipped\r
// (footprint beyond uCrownLimit, see B-passes.md) crownVis is 0 for every stand and forestApply never calls this.\r
\r
Hit forestHit(vec2 world, float fp) {\r
  ivec2 pixel = bakePixel();\r
  uvec4 w0 = texelFetch(uCrown0, pixel, 0), w1 = texelFetch(uCrown1, pixel, 0);\r
  vec2 cn = unpackHalf2x16(w0.z), rr = unpackHalf2x16(w0.w), ef = unpackHalf2x16(w1.y);\r
  int flags = int(ef.y + 0.5);\r
  Hit h;\r
  h.cover = cn.x;\r
  h.near = cn.y;\r
  h.has = (flags & 1) != 0;\r
  h.top = uintBitsToFloat(w0.y);\r
  h.relative = rr.x;\r
  h.slope = unpackHalf2x16(w1.x);\r
  h.crown.alive = h.has;\r
  h.crown.id = w0.x;\r
  h.crown.radius = rr.y;\r
  h.crown.edge = ef.x;\r
  h.crown.needle = (flags & 2) != 0;\r
  h.crown.riparian = (flags & 4) != 0;\r
  return h;\r
}\r
`,Pa={name:"crownRead",glsl:_a,requires:["forestCommon"],inputs:[],uniforms:()=>({})},Ca=Object.freeze(Object.defineProperty({__proto__:null,crownRead:Pa},Symbol.toStringTag,{value:"Module"})),La=`// forest.rs resolved-crown shading (bare_crown, leaf_clump, resolved_color) as its own pass ("land-crown-shade"), from the\r
// land-crowns Hit and the LandGround words. Skipped with land-crowns.\r
\r
const vec3 LUMA_SHADE = vec3(0.2126, 0.7152, 0.0722);\r
\r
vec3 leafClump(vec2 world, Crown c, float fp, uint seed) {\r
  if (c.radius <= fp * 2.5) return vec3(0.0);\r
  float e = log2(0.7 * max(c.radius, 0.5));\r
  float lower = floor(e), weight = e - lower;\r
  float tint = draw(c.id * 0x9e3779b9u, 0);\r
  vec2 offsets = vec2(fract(tint * 5.83), fract(tint * 11.37)) * 97.0;\r
  float norm = 0.0;\r
  vec3 o = vec3(0.0);\r
  for (int i = 0; i < 2 + uLoopZero; i++) {\r
    float scale = exp2(lower + float(i));\r
    float amplitude = (i == 0 ? 1.0 - weight : weight) * (1.0 - sm(scale * 0.16, scale * 0.4, fp));\r
    if (amplitude <= 0.0) continue;\r
    vec3 n = forestNoise(world / scale + offsets, ivec2(0), seed);\r
    o += amplitude * vec3(n.x, n.yz / scale);\r
    norm += amplitude * amplitude;\r
  }\r
  norm = sqrt(norm);\r
  float amp = sm(0.0, 0.6, norm) * sm(2.5, 5.0, c.radius / fp);\r
  o /= max(norm, 0.001);\r
  float relief = amp * 0.7 * exp2(e) * o.x / sqrt(o.x * o.x + 0.0009);\r
  return vec3(amp * (sm(0.0, 0.26, abs(o.x)) - 0.48), relief * o.yz);\r
}\r
\r
float bareCrown(Hit hit, float fp) {\r
  float pixels = hit.crown.radius / max(fp, 0.01);\r
  float a = draw(hit.crown.id * 0x9e3779b9u, 0) * 6.2831855;\r
  vec2 radial = -hit.slope * hit.relative / max(length(hit.slope), 0.0001);\r
  vec2 p = vec2(cos(a) * radial.x + sin(a) * radial.y, -sin(a) * radial.x + cos(a) * radial.y);\r
  // bareTree.ts tapered limbs, in crown radii: joint xy and half width.\r
  const vec3 JOINTS[17] = vec3[17](vec3(0.0, 0.0, 0.095), vec3(0.035, -0.025, 0.078), vec3(-0.09, 0.12, 0.052), vec3(-0.22, 0.19, 0.025), vec3(0.34, 0.18, 0.05), vec3(0.67, 0.32, 0.027), vec3(0.47, 0.47, 0.0), vec3(-0.36, 0.22, 0.052), vec3(-0.8, 0.12, 0.0), vec3(-0.56, 0.52, 0.0), vec3(0.08, -0.42, 0.043), vec3(0.29, -0.85, 0.0), vec3(-0.19, -0.68, 0.0), vec3(-0.15, 0.32, 0.0), vec3(-0.38, 0.22, 0.0), vec3(0.91, 0.37, 0.0), vec3(0.73, 0.19, 0.0));\r
  const ivec2 LINKS[16] = ivec2[16](ivec2(0, 1), ivec2(1, 2), ivec2(2, 3), ivec2(1, 4), ivec2(4, 5), ivec2(4, 6), ivec2(1, 7), ivec2(7, 8), ivec2(7, 9), ivec2(2, 10), ivec2(10, 11), ivec2(10, 12), ivec2(3, 13), ivec2(3, 14), ivec2(5, 15), ivec2(5, 16));\r
  float wood = 0.0;\r
  for (int i = 0; i < 16 + uLoopZero; i++) {\r
    vec3 ja = JOINTS[LINKS[i].x], jb = JOINTS[LINKS[i].y];\r
    vec2 ab = jb.xy - ja.xy, ap = p - ja.xy;\r
    float t = clamp(dot(ap, ab) / max(dot(ab, ab), 0.0001), 0.0, 1.0);\r
    float width = mix(ja.z, jb.z, t);\r
    wood = max(wood, clamp(0.5 + (width - length(ap - t * ab)) * pixels, 0.0, min(2.0 * width * pixels, 1.0)));\r
  }\r
  return wood;\r
}\r
\r
vec3 resolvedColor(Stand st, Hit hit, float leaf, float snow, float fp, float clump) {\r
  Crown c = hit.crown;\r
  float tone = draw(c.id * 0x9e3779b9u, 0);\r
  float needle = c.needle ? 1.0 : 0.0;\r
  float special = fract(tone * 13.17);\r
  vec3 color = forestPalette(st, needle) * (0.86 + 0.28 * tone) * (1.0 + 0.34 * (st.tone - 0.5)) * (1.0 - mix(0.12, 0.3, st.climate.trop) * c.edge);\r
  float bough = 0.64 + clump;\r
  float rel = hit.relative;\r
  vec3 k = st.climate.kind;\r
  if (c.needle) {\r
    vec2 jitter = vec2(2.0 * tone - 1.0, 2.0 * fract(tone * 7.31) - 1.0);\r
    float band = dot(hit.slope, jitter) / sqrt(1.0 + dot(hit.slope, hit.slope));\r
    bough = abs(cos(atan(hit.slope.y, hit.slope.x) * (3.5 + floor(tone * 3.0)) + 6.2831855 * tone));\r
    float tiers = rel * (19.0 + 11.0 * special) + 6.2831855 * tone + 0.9 * band + 2.2 * bough * rel;\r
    float whorl = (0.025 * (cos(tiers + 1.2 * sin(rel * 7.0 + tone * 9.0)) + 0.35 * cos(tiers * 1.73 + special * 8.0)) + 0.14 * (bough * bough - 0.45) * rel + 0.22 * (0.33 - rel * rel)) * sm(2.0, 6.0, c.radius / fp);\r
    color = color * (1.0 + whorl) * mix(vec3(1.22, 1.36, 1.1), vec3(1.0), st.needle);\r
  } else {\r
    float fall = autumnFall() * (1.0 - k.x - k.y - k.z);\r
    float pick = fract(tone * 5.31);\r
    vec3 hue = pick < 0.38 ? vec3(0.86, 0.46, 0.07) : pick < 0.56 ? vec3(0.64, 0.18, 0.07) : pick < 0.86 ? vec3(0.86, 0.66, 0.1) : vec3(0.3, 0.4, 0.12);\r
    float lift = pick < 0.38 ? 1.35 : pick < 0.56 ? 1.08 : pick < 0.86 ? 1.4 : 1.0;\r
    float turn = pick < 0.86 ? 0.92 : 0.4;\r
    color = mix(color, hue * (dot(color, LUMA_SHADE) * lift / dot(hue, LUMA_SHADE)), fall * turn * (0.75 + 0.25 * fract(tone * 3.77)));\r
  }\r
  color *= 1.0 + 0.3 * clump;\r
  if (c.riparian) color *= vec3(1.06, 1.08, 0.96);\r
  if (isLarch(c)) color = mix(color, vec3(0.62, 0.41, 0.10), autumnFall());\r
  color *= uClimateArt[4].rgb * crownInk(); // canopy tint and the brush ink (1 without brushes)\r
  color = mix(color, vec3(0.21, 0.18, 0.16) * (0.88 + 0.24 * tone), 1.0 - leaf);\r
  float cap = sm(0.06, 0.66, 0.75 * (1.0 - rel) + 0.3 * (bough - 0.5) + 0.3 * (fract(tone * 9.71) - 0.5));\r
  float thin = mix(0.395, 0.12, needle);\r
  float load = (thin + (snowLoad(needle) - thin) / 0.54 * cap) * (1.0 + 0.3 * (fract(tone * 4.37) - 0.5));\r
  return snowed(color, clamp(snow * load * mix(0.4, 1.0, leaf) * (uClimateWorld.x / 0.7), 0.0, 0.97));\r
}\r
\r
CrownShade crownShade(vec2 world, LandGround g) {\r
  CrownShade cs = CrownShade(false, 0.0, 0.0, 0.0, vec3(0.0), vec2(0.0), 0.0);\r
  if (!g.inside || !mHasForest() || !rectContains(uForestRect, world)) return cs;\r
  float fp = max(bakeFootprint(), 0.02);\r
  // The crown words first: most pixels hold no crown and need no stand sample.\r
  Hit hit = forestHit(world, fp);\r
  cs.nearFade = 1.0 - sm(1.0, 1.8, hit.near);\r
  if (!hit.has) return cs;\r
  float lod = max(log2(fp / standCell()), 0.0);\r
  float tileReveal = 1.0 - sm(1.0, 5.0, log2(fp));\r
  Stand st = standAt(world, lod + 2.0 * (1.0 - tileReveal) * sm(4.0, 16.0, fp));\r
  float snow = g.landHeight > 0.0 ? g.snow : 0.0;\r
  Crown c = hit.crown;\r
  float crownLeaf = c.needle && !isLarch(c) ? 1.0 : uClimateSeason.y;\r
  cs.has = true;\r
  cs.crownLeaf = crownLeaf;\r
  cs.shown = hit.cover * mix(crownLeaf < 1.0 ? bareCrown(hit, fp) : 0.0, 1.0, crownLeaf);\r
  vec2 slope = hit.slope * (crownBrushed() ? 0.25 : mix(0.2, 1.0, crownLeaf));\r
  if (c.needle && !crownBrushed()) slope *= min(0.34 * hit.relative / max(length(slope), 0.001), 1.0);\r
  vec3 clump = crownBrushed() ? vec3(0.0) : leafClump(world, c, fp, landSeed());\r
  float foliageDetail = (c.needle ? 0.3 : crownLeaf) * mix(0.55, 1.0, hit.relative);\r
  if (!c.needle) slope += foliageDetail * clump.yz;\r
  cs.slope = slope;\r
  cs.color = resolvedColor(st, hit, crownLeaf, snow, fp, foliageDetail * clump.x);\r
  cs.top = hit.top * cs.shown;\r
  return cs;\r
}\r
`,Ta=`// Tile pass "land-crown-shade": shades the land-crowns Hit over the LandGround words (outputs oShade0..1, RGBA32UI). Skipped with land-crowns.\r
void main() {\r
  shadePack(crownShade(bakeWorld(), landUnpack(bakePixel())), oShade0, oShade1);\r
}\r
`,hr=Ta,Ra={name:"crownShade",glsl:La,requires:["noise","climate","relief","landUse","stand","regional","forestCommon","land","crownRead","pack","landRead","shadePack"],inputs:["forest","bank","occupation"],uniforms:()=>({})},Ma=Object.freeze(Object.defineProperty({__proto__:null,crownShade:Ra,crownShadePass:hr},Symbol.toStringTag,{value:"Module"})),Fa=`// The crown outline style of land-crowns and land-crown-shade, chosen per family by its pass modules: this file is the plain\r
// outline (Satellite and every look without brushes, forest.rs Hit::add with brushes false); crownStyleBrush.glsl is the\r
// brushed Multiscale variant. Keeping the brush out of this file keeps Satellite's crown programs free of it.\r
\r
// Hit::add: the anti-aliased coverage of the crown outline.\r
float crownAlpha(Crown c, vec2 world, float radius, float dist, float aa) {\r
  return clamp((radius - dist) / aa + 0.5, 0.0, 1.0);\r
}\r
\r
// The fourth crown word (w1.z) carries no brush ink.\r
uint crownInkWord(Hit h) {\r
  return 0u;\r
}\r
`,Aa=`// The plain crown shading of land-crown-shade (no brushes): see crownStyle.glsl.\r
bool crownBrushed() {\r
  return false;\r
}\r
\r
float crownInk() {\r
  return 1.0;\r
}\r
`,za=`// The brushed Multiscale crown style (render3d-brush, forest.rs Hit::add with brushes true), selected by the physical-looks\r
// family in place of crownStyle.glsl. Without brushes (uBrushCrowns 0) it is the plain outline.\r
\r
float crownAlpha(Crown c, vec2 world, float radius, float dist, float aa) {\r
  return uBrushCrowns > 0.0 ? brushCrown(world - c.centre, c.radius, c.spacing, aa, c.id, c.needle).x : clamp((radius - dist) / aa + 0.5, 0.0, 1.0);\r
}\r
\r
// CrownHit::ink of the crown the search kept, in w1.z. It is the same deterministic brush as in crownAlpha, re-evaluated for\r
// the one kept crown so the Hit struct needs no extra field. Rust passes the un-leaned delta world - centre.\r
uint crownInkWord(Hit h) {\r
  if (uBrushCrowns <= 0.0 || !h.has) return 0u;\r
  float fp = max(bakeFootprint(), 0.02);\r
  return packHalf2x16(vec2(brushCrown(bakeWorld() - h.crown.centre, h.crown.radius, h.crown.spacing, fp * 0.75, h.crown.id, h.crown.needle).y, 0.0));\r
}\r
`,Wa=`// The brushed Multiscale crown shading (forest.rs with brushes true): relief 0.25, no needle slope clamp, no leaf clump, and\r
// the crown colour times the brush ink packed by land-crowns in w1.z. Selected by the physical-looks family.\r
bool crownBrushed() {\r
  return uBrushCrowns > 0.0;\r
}\r
\r
float crownInk() {\r
  return crownBrushed() ? unpackHalf2x16(texelFetch(uCrown1, bakePixel(), 0).z).x : 1.0;\r
}\r
`,Ha={name:"crownStyle",glsl:Fa,requires:["forestCommon"],inputs:[],uniforms:()=>({})},Oa={name:"crownShadeStyle",glsl:Aa,requires:[],inputs:[],uniforms:()=>({})},Ba={name:"crownStyleBrush",glsl:za,requires:["forestCommon","physicalBrushCrown"],inputs:[],uniforms:()=>({})},Ea={name:"crownShadeStyleBrush",glsl:Wa,requires:["physicalBrushCrown"],inputs:[],uniforms:()=>({})},Ia=Object.freeze(Object.defineProperty({__proto__:null,crownShadeStyle:Oa,crownShadeStyleBrush:Ea,crownStyle:Ha,crownStyleBrush:Ba},Symbol.toStringTag,{value:"Module"})),qa=`// forest.rs ForestTile::crowns and crown(): the resolved-crown search over the bounded cell neighbourhood (at most 5 x 5 cells on each of the 7 levels,\r
// by construction of \`reach\`), replacing the Rust CrownCache. Its own pass ("land-crowns"), skipped where no stand can resolve crowns.\r
\r
const float TAU_TABLE[33] = float[33](0.0, 0.0211, 0.0446, 0.066, 0.0881, 0.1113, 0.1338, 0.1573, 0.182, 0.2051, 0.2303, 0.2538, 0.2796, 0.3045, 0.3293, 0.3546, 0.3816, 0.4091, 0.435, 0.4636, 0.4895, 0.5188, 0.5472, 0.5668, 0.586, 0.6063, 0.6289, 0.6524, 0.6805, 0.7112, 0.751, 0.8099, 1.0);\r
\r
// Level count of the crown search as a uniform (always 7): a literal bound lets FXC unroll seven copies of the placement search.\r
uniform int uForestLevels;\r
\r
float tauOf(float density) {\r
  float index = clamp(density, 0.0, 0.985) * 32.0;\r
  int i = min(int(index), 31);\r
  return TAU_TABLE[i] + (TAU_TABLE[i + 1] - TAU_TABLE[i]) * (index - float(i));\r
}\r
\r
float rho(float tau) {\r
  return 0.5 + 0.4 * max((tau - 0.55) / 0.45, 0.0);\r
}\r
\r
vec2 social(float u, float v, float size, float margin, float closure, float krumm, float tropical, bool lone) {\r
  vec2 hw;\r
  if (lone) {\r
    hw = vec2(0.6 + 0.4 * v, 1.0);\r
  } else {\r
    float young = 0.3 * margin + 0.06 * (1.0 - closure);\r
    float suppressed = young + mix(0.16, 0.04, closure) + 0.12 * tropical;\r
    float intermediate = suppressed + 0.14;\r
    float codominant = intermediate + 0.3 - 0.1 * margin;\r
    float pick = clamp(u + 0.35 * (size - 0.5), 0.0, 0.999);\r
    hw = pick < young ? vec2(0.38 + 0.24 * v, 0.9) : pick < suppressed ? vec2(0.45 + 0.19 * v, 0.9) : pick < intermediate ? vec2(0.66 + 0.16 * v, 0.98) : pick < codominant ? vec2(0.82 + 0.12 * v, 1.04) : vec2(0.94 + 0.3 * v * v * v, 1.04);\r
    hw.x *= 1.0 - 0.12 * margin;\r
  }\r
  return vec2(mix(hw.x, 0.55 + 0.6 * v, krumm), hw.y);\r
}\r
\r
bool giantAt(vec2 p, float value, float share, uint seed) {\r
  vec2 c = floor(p / 160.0);\r
  uint h = fhash(ivec3(c, 727), seed);\r
  bool grove = length(p - (c + 0.3 + 0.4 * vec2(draw(h, 0), draw(h, 8))) * 160.0) < (0.12 + 0.18 * draw(h, 16)) * 160.0;\r
  return value < share * (grove ? 3.7 : 0.15);\r
}\r
\r
// The jittered centre of a cell's crown, before any test.\r
vec2 crownCentre(ivec2 cell, int level, float spacing) {\r
  uint h = fhash(ivec3(cell, level * 2), landSeed() ^ 0x2c1b3c6du);\r
  return (vec2(cell) + 0.15 + 0.7 * vec2(draw(h, 0), draw(h, 8))) * spacing;\r
}\r
\r
// ForestTile::crown, in two halves for FXC (one per pass, chosen by the constant \`search\` at each call site):\r
// search = true (land-crown-cells, once per cell) runs every test that rejects the crown, the rooting test included, and returns only \`alive\`;\r
// search = false (land-crowns) runs only on the cells land-crown-cells marked alive, skips those tests and builds the crown.\r
// The search also returns in \`edge\` whether the crown is a stand-interior one (not lone, share - threshold >= 0.11, so edge is\r
// exactly 0): land-crowns then skips the patch noise (edgeZero).\r
Crown forestCrown(ivec2 cell, int level, float spacing, bool search, bool edgeZero) {\r
  Crown none;\r
  none.alive = false;\r
  uint seed = landSeed() ^ 0x2c1b3c6du;\r
  uint h = fhash(ivec3(cell, level * 2), seed), id = fhash(ivec3(cell, level * 2 + 1), seed);\r
  vec2 centre = crownCentre(cell, level, spacing);\r
  if (search && !rectContains(uForestRect, centre)) return none;\r
  Stand st = standAt0(centre);\r
  if (search) {\r
    // Exact early rejections before the occupation, height and bank reads. The stand height never changes below, and the\r
    // weight test's centreLevel lies between these bounds: rho is in [0.5, 0.9], and the riparian needle (0.3x) widens the crown.\r
    if (st.height <= 0.0) return none;\r
    Stand wide = st;\r
    wide.needle *= 0.3;\r
    float lo = clamp(2.0 * log2(standRadius(st) / 0.9 / 2.0), 0.0, 5.999), hi = clamp(2.0 * log2(standRadius(wide) / 0.5 / 2.0), 0.0, 5.999);\r
    if (float(level) >= hi + 1.001 || float(level) <= lo - 1.001) return none;\r
  }\r
  Occupation occ = occAt(centre);\r
  int cls = occ.cls;\r
  if (search && (occ.clearing || cls == 4 || cls == 5 || cls == 8 || cls == 9 || cls == 11 || cls == 12)) return none;\r
  if (occ.woods > 0.0) st.cover = max(st.cover, 0.25 * sm(2.0, 6.0, st.height));\r
  // One level-0 cubic surface for the treeline, the root test and the cliff test (each mHeightSurface is a 16-tap inlined body).\r
  float shift = uClimateArt[5].w;\r
  vec3 root = shift > 0.0 || search ? mHeightSurface(centre, 0) : vec3(0.0);\r
  float h0 = root.x;\r
  if (shift > 0.0) {\r
    float t = temperature();\r
    float warm = t + 6.0 + 0.5 * max(10.0 - t, 0.0) - 0.0065 * max(h0, 0.0);\r
    st.cover *= sm(6.0 + shift, 8.0 + shift, warm);\r
  }\r
  float gal = gallery(bankMargin(centre));\r
  bool riparian = gal > st.cover;\r
  if (riparian) {\r
    st.cover = gal;\r
    st.needle *= 0.3;\r
  }\r
  if (search && (st.cover <= 0.0 || st.height <= 0.0)) return none;\r
  float density = riparian ? st.cover : standDensity(st);\r
  float share = st.cover / max(density, 1e-3);\r
  float radius = standRadius(st);\r
  float centreLevel = clamp(2.0 * log2(radius / rho(tauOf(density)) / 2.0), 0.0, 5.999);\r
  float weight = 1.0 - abs(centreLevel - float(level));\r
  if (search && weight <= 0.0) return none;\r
  float tau = tauOf(1.0 - pow(1.0 - density, weight));\r
  bool lone = cls != 6 && occ.open + (draw(h * 0x165667b1u, 8) - 0.5) * radius > 0.0;\r
  if (search && !lone && draw(h, 16) >= min(tau / 0.55, 1.0)) return none;\r
  float krumm = krummholz(st);\r
  float threshold = 0.0, edge = 1.0;\r
  if (search || (!lone && !edgeZero)) {\r
    float value = clamp(forestPatch(centre, landSeed()).x * 0.6 + 0.5, 0.0, 1.0);\r
    threshold = mix(cdf((0.8 * value + 0.2 * draw(id, 0)) * 16.0, true).x, draw(id, 0), krumm);\r
    if (!lone) edge = 1.0 - sm(0.0, 0.1, share - threshold);\r
  } else if (!lone) {\r
    edge = 0.0;\r
  }\r
  bool survives = threshold < share;\r
  if (search && lone) {\r
    float stray = cls == 1 ? 0.0 : 0.18 * (1.0 - sm(0.0, 4.0 * radius, occ.open)) * min(st.cover * 3.0, 1.0);\r
    float bank = cls == 1 || cls == 7 ? 0.0 : 0.5 * gal;\r
    survives = draw(id * 0x27d4eb2du, 24) < max(occTrees(occ, st.height, st.climate.dry) + stray, bank);\r
  }\r
  // Rivers: C's RiverTile::root_is_dry (true where the tile has no rivers).\r
  if (search) {\r
    none.edge = !lone && share - threshold >= 0.11 ? 1.0 : 0.0;\r
    // Cliffs carry no crowns: the ground there is bare rock (landEnv rock), and the few stand or gallery crowns the coarse\r
    // forest field still rooted on it showed as green droplets on the rock face. Steep wooded slopes below 42 degrees keep theirs.\r
    float cliff = sm(0.9, 1.5, length(root.yz));\r
    none.alive = survives && mHeightContains(centre) && landWaterAt(centre) < 0.05 && (mHasCoast() || h0 > 0.0) && waterRiverRootIsDry(centre) && draw(fhash(ivec3(cell, level * 2 + 37), seed), 0) >= max(beachAt(centre), cliff);\r
    return none;\r
  }\r
  bool needle = draw(id, 8) < st.needle;\r
  float edgeMargin = occ.open > -1000.0 ? 1.0 - sm(0.0, 2.5 * radius, -occ.open) : 0.0;\r
  float margin = max(max(edge, edgeMargin), riparian ? 0.6 : 0.0);\r
  float closure = sm(0.55, 0.9, density) * sm(8.0, 18.0, st.height) * (1.0 - margin);\r
  float size = draw(h, 24);\r
  float v = draw(id * 0x85ebca6bu, 24);\r
  vec2 hw = social(draw(id, 16), v, size, margin, closure, krumm, st.climate.kind.y, lone);\r
  float giantShare = 0.012 * (1.0 - krumm) * sm(4.0, 10.0, st.height);\r
  bool giant = lone ? draw(id, 24) < giantShare * 10.0 : giantAt(centre, draw(id, 24), giantShare, seed);\r
  float widening = lone ? (occ.open < 5.0 ? 0.825 : 1.4) : 1.0 + 0.2 * margin;\r
  radius = min(rho(tau) * spacing * (0.8 + 0.4 * size) * (giant ? 1.7 : hw.y) * widening * (1.0 + 0.3 * krumm), 1.14 * spacing);\r
  float depth = radius * (needle ? mix(3.2, 1.1, krumm) : mix(0.55, 0.22, st.climate.kind.z));\r
  uint ph = id * 0x9e3779b9u;\r
  float a0 = draw(ph, 0) * 6.2831855, a1 = draw(ph, 8) * 6.2831855;\r
  return Crown(true, centre, radius, spacing, st.height * (giant ? 1.7 : hw.x), depth, needle, riparian, edge, id, vec4(cos(a0), sin(a0), cos(a1), sin(a1)));\r
}\r
`,Da=`// Tile pass "land-crowns": the resolved crowns of the alive cells of land-crown-cells where the pixel's stand shows crowns (reads\r
// uCrownCell0 and uStand0, outputs oCrown0..1, RGBA32UI). The baker skips it when the tile footprint is at least uCrownLimit\r
// (see B-passes.md); the forest stage then never reads these words.\r
void main() {\r
  crownPack(forestHit(bakeWorld(), max(bakeFootprint(), 0.02)), oCrown0, oCrown1);\r
}\r
`,mr=Da,Na={name:"crowns",glsl:qa,requires:["noise","climate","relief","landUse","stand","forestCommon","rivers"],inputs:["height","coast","lakeCoverage","forest","bank","occupation","beach"],uniforms:()=>({uForestLevels:7})},vr=20,ja=Object.freeze(Object.defineProperty({__proto__:null,CROWN_FOOTPRINT_LIMIT:vr,crowns:Na,crownsPass:mr},Symbol.toStringTag,{value:"Module"})),Ga=`// The packed LandEnv intermediate: two RGBA32UI words written by land-env and read by land-ground (samplers uEnv0..1).\r
// Unit shares as unorm8, the four unbounded fields as halves; clay and perennial snow are not read after the environment.\r
\r
void envPack(LandEnv e, out uvec4 w0, out uvec4 w1) {\r
  Environment v = e.env;\r
  Landforms u = v.units;\r
  w0 = uvec4(pk4(vec4(v.sand, v.bare, v.mineral, v.organic)), pk4(vec4(v.rock, v.grass, v.snow, v.thinSnow)), pk4(vec4(v.tone, v.wet, u.sand, u.gravel)), pk4(vec4(u.pavement, u.pan, u.rim, u.wash)));\r
  w1 = uvec4(pk4(vec4(v.regionalForest, e.beach, e.tended)), packHalf2x16(vec2(v.temperature, v.moisture)), packHalf2x16(vec2(v.slope, v.mottle)), pk4(vec4(e.diagnostic, 0.0)));\r
}\r
`,Ua={name:"envPack",glsl:Ga,requires:["land","pack"],inputs:[],uniforms:()=>({})},$a=Object.freeze(Object.defineProperty({__proto__:null,envPack:Ua},Symbol.toStringTag,{value:"Module"})),Va=`// Reads the LandEnv words for land-ground (samplers uEnv0..1).\r
\r
LandEnv envUnpack(ivec2 pixel) {\r
  uvec4 w0 = texelFetch(uEnv0, pixel, 0), w1 = texelFetch(uEnv1, pixel, 0);\r
  vec4 a = upk4(w0.x), b = upk4(w0.y), c = upk4(w0.z), d = upk4(w0.w), r = upk4(w1.x);\r
  vec2 tm = unpackHalf2x16(w1.y), sm2 = unpackHalf2x16(w1.z);\r
  Environment v;\r
  v.sand = a.x;\r
  v.bare = a.y;\r
  v.mineral = a.z;\r
  v.organic = a.w;\r
  v.rock = b.x;\r
  v.grass = b.y;\r
  v.snow = b.z;\r
  v.thinSnow = b.w;\r
  v.tone = c.x;\r
  v.wet = c.y;\r
  v.units = Landforms(c.z, c.w, d.x, d.y, d.z, d.w);\r
  v.regionalForest = r.xy;\r
  v.temperature = tm.x;\r
  v.moisture = tm.y;\r
  v.slope = sm2.x;\r
  v.mottle = sm2.y;\r
  v.clay = 0.0;\r
  v.perennial = 0.0;\r
  return LandEnv(v, r.z, r.w, upk4(w1.w).rgb);\r
}\r
`,Ka={name:"envRead",glsl:Va,requires:["land","pack"],inputs:[],uniforms:()=>({})},Za=Object.freeze(Object.defineProperty({__proto__:null,envRead:Ka},Symbol.toStringTag,{value:"Module"})),Ya=`// recipe.rs Sampler::Flat: one constant material (the paper colour at the world's flat height) for flat worlds.\r
uniform vec3 uFlatAlbedo;\r
uniform float uFlatHeight;\r
`,Xa=`// Final tile pass "flat": MaterialSample { albedo, height, ..default } on every pixel (Rust sends it as constant planes).\r
void main() {\r
  Material m = materialDefault();\r
  m.albedo = uFlatAlbedo;\r
  m.height = uFlatHeight;\r
  encodeMaterial(m);\r
}\r
`,wr=Xa,Ja={name:"flatPlanes",glsl:Ya,requires:[],inputs:[],uniforms:({recipe:e})=>({uFlatAlbedo:e.albedo,uFlatHeight:e.height})},Qa=Object.freeze(Object.defineProperty({__proto__:null,flatPlanes:Ja,flatPlanesPass:wr},Symbol.toStringTag,{value:"Module"})),et=`// forest.rs: stand mean, stand mosaic, galleries and resolved crowns (terrainForest.ts / Render V2).\r
// The Rust CrownCache only memoizes crown(); here each pixel recomputes the crowns of its bounded cell neighbourhood\r
// (at most 5 x 5 cells on each of the 7 levels, by construction of \`reach\`). Forest brushes (Multiscale) are not used by render-v2.\r
\r
const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);\r
\r
float bankCover(vec2 world, float fp) {\r
  if (!bankHere(world)) return 0.0;\r
  vec2 m = bankMargin(world);\r
  float cell = standCell();\r
  float area = mBankSample(world, max(log2(fp / cell), 0.0)).a;\r
  return mix(clamp(m.x / max(fp, 0.05) + 0.5, 0.0, 1.0) * gallery(vec2(max(m.x, 0.0), m.y)), area, sm(0.5 * cell, 2.0 * cell, fp));\r
}\r
\r
float loneNearEdge(vec2 world, uint seed, Stand st, float edge, float fp) {\r
  vec2 c = floor(world / 24.0);\r
  uint h = fhash(ivec3(c, 719), seed ^ 0x2c1b3c6du);\r
  float radius = standRadius(st);\r
  if (draw(h, 16) >= 0.35 * (1.0 + edge / (5.0 * radius)) * min(st.cover * 3.0, 1.0) * sm(2.0, 6.0, st.height)) return 0.0;\r
  return clamp((min(radius, 7.2) - length(world - (c + 0.3 + 0.4 * vec2(draw(h, 0), draw(h, 8))) * 24.0)) / fp + 0.5, 0.0, 1.0);\r
}\r
\r
vec3 standColor(vec3 open, vec3 litter, vec3 crown, float canopy, float stand) {\r
  float bare = max(stand - canopy, 0.0);\r
  return open * (1.0 - bare - canopy) + litter * bare + crown * canopy;\r
}\r
\r
vec3 forestGrade(Stand st, float needle) {\r
  vec3 k = st.climate.kind;\r
  float date = uClimateSeason.x * 6.2831855;\r
  float wave = sin(date), summer = 0.5 - 0.5 * cos(date);\r
  vec3 temperate = mix(mix(vec3(1.02, 1.04, 0.92), vec3(1.1, 1.1, 0.82), max(wave, 0.0)), vec3(1.5, 0.98, 0.5), 0.75 * max(-wave, 0.0));\r
  vec3 broad = temperate * (1.0 - k.x - k.y - k.z) + vec3(0.58, 0.68, 0.66) * k.x + vec3(0.7, 1.06, 0.62) * k.y + mix(vec3(1.12, 1.0, 0.66), vec3(0.94, 1.02, 0.76), summer) * k.z;\r
  return mix(broad, mix(vec3(0.60, 0.70, 0.70), vec3(0.62, 0.76, 0.74), summer), needle);\r
}\r
\r
vec3 crownBaseColor(Stand st, vec3 guide, float needle) {\r
  float t = st.tone - 0.5;\r
  vec3 tone = mix(vec3(1.0), vec3(1.12, 1.07, 0.78), max(t, 0.0) * 0.9);\r
  tone = mix(tone, tone * vec3(0.9, 0.97, 1.08), max(-t, 0.0) * 0.7);\r
  return guide * forestGrade(st, needle) * forestPalette(st, needle) / max(forestPalette(st, st.needle), 0.02) * tone * (1.0 + 0.34 * t);\r
}\r
\r
// crown_color from the two base colours it needs, so callers evaluate each base colour once per needle value.\r
vec3 crownTurn(Stand st, vec3 base, vec3 broad, float needle) {\r
  vec3 k = st.climate.kind;\r
  float larchShare = uClimateYear.y;\r
  float fall = autumnFall() * (1.0 - k.x - k.y - k.z);\r
  if (fall <= 0.0 || (needle >= 1.0 && larchShare == 0.0)) return base;\r
  vec3 turn = (dot(broad, LUMA) * vec3(1.5412948, 0.8662679, 0.1614788) - broad * 0.7399829) * fall * (1.0 - needle);\r
  return mix(base + turn, vec3(0.62, 0.41, 0.10), needle * larchShare * fall);\r
}\r
\r
vec3 crownColor(Stand st, vec3 guide, float needle) {\r
  return crownTurn(st, crownBaseColor(st, guide, needle), crownBaseColor(st, guide, 0.0), needle);\r
}\r
\r
struct ForestMaterial {\r
  vec3 open;\r
  vec3 occupiedOpen;\r
  Paint paint;\r
  Occupation occupation;\r
  vec3 closed;\r
  float woods;\r
  float flats;\r
  vec3 sediment;\r
  float floor;\r
  float beach;\r
  float water;\r
  float bare;\r
  vec2 gradient;\r
  float temperature;\r
  bool physicalCanopy;\r
};\r
\r
// A ForestStand that leaves the material unchanged (-1) or carries an orchard (-2).\r
ForestStand standState(float state) {\r
  return ForestStand(vec3(0.0), 0.0, vec3(0.0), 0.0, state, 0.0, 0.0, 0.0, 0.0, 0.0, vec2(0.0));\r
}\r
\r
// ForestTile::apply up to the resolved crowns (land-stand): the stand mean, the stand mosaic and the weights of the zone finish.\r
// land-cover's forestBlend applies the crowns and the finish from these words.\r
ForestStand forestStand(vec2 world, ForestMaterial base, Material material) {\r
  if (!mHasForest() || !rectContains(uForestRect, world)) return standState(-1.0);\r
  float fp = max(bakeFootprint(), 0.02);\r
  float lod = max(log2(fp / standCell()), 0.0);\r
  float tileReveal = 1.0 - sm(1.0, 5.0, log2(fp));\r
  uint seed = landSeed();\r
  int z = zone();\r
  float snow = material.snow;\r
  float crownSnow = snow * (uClimateWorld.x / 0.7);\r
  // The stand at the softened stand lod, at the plain lod and at level 0 (standAt at lod 0 is standAt0), from one standAt call site.\r
  Stand st, mean, local;\r
  for (int i = 0; i < 3 + uLoopZero; i++) {\r
    Stand s = standAt(world, i == 2 ? 0.0 : lod + (i == 0 ? 2.0 * (1.0 - tileReveal) * sm(4.0, 16.0, fp) : 0.0));\r
    if (i == 0) st = s;\r
    else if (i == 1) mean = s;\r
    else local = s;\r
  }\r
  Occupation occ = base.occupation;\r
  float beachAvailable = 1.0 - base.beach;\r
  float openWidth = max(fp, occ.cell * 0.5);\r
  float opened = clamp(occ.open / openWidth + 0.5, 0.0, 1.0);\r
  float forced = clamp(occ.woods / openWidth + 0.5, 0.0, 1.0) * (1.0 - opened);\r
  float field = 0.0, wild = 0.0;\r
  if (opened > 0.0 && mHasOccupation()) {\r
    float c[13] = occClasses(world);\r
    float classed = 1.0 - c[0];\r
    if (classed > 0.0) {\r
      field = c[1] / classed;\r
      wild = c[6] / classed;\r
    }\r
  }\r
  float hedge = (opened - clamp((occ.open - mix(5.0, 2.5, field)) / openWidth + 0.5, 0.0, 1.0)) * (1.0 - wild);\r
  opened *= 1.0 - wild;\r
  if (occ.clearing) {\r
    st.cover = 0.0;\r
    opened = 1.0;\r
    forced = 0.0;\r
  }\r
  float openTreeCover = occAllow(occ, st.height) * 0.7 + min(hedge / max(opened, 0.001), 1.0) * occHedge(occ, st.height, st.climate.dry) * 0.6;\r
  float openTrees = opened * openTreeCover;\r
  float galleryArea = bankCover(world, fp) * (1.0 - mix(0.5, 1.0, field) * opened);\r
  if (st.cover < 0.002 && st.height < 2.0 && galleryArea <= 0.0 && forced <= 0.0 && openTrees <= 0.0) return standState(-1.0);\r
  float radius = standRadius(st);\r
  float crownVis = sm(0.9, 2.0, radius / fp);\r
  float patchDetail = sm(0.2, 0.7, radius / fp);\r
  float crisp = sm(0.5, 1.4, radius / fp);\r
  float krumm = krummholz(st);\r
  float snowyMosaic = snow * (1.0 - sm(8.0, 20.0, fp)) * (1.0 - krumm);\r
  float reveal = max(tileReveal, snowyMosaic) * mix(0.06, 1.0, max(max(crownVis * crownVis, patchDetail * (1.0 - krumm)), snowyMosaic));\r
  float snowyNeedles = z >= 0 ? snow * local.needle * sm(0.48, 0.82, local.cover) * sm(2.0, 6.0, fp) : 0.0;\r
  float leaf = foliage(local);\r
  float show = crownShow(leaf);\r
  // Cliffs are bare rock, as for the crowns (crowns.glsl): no stand patches on them either.\r
  float available = beachAvailable * (1.0 - base.water) * (1.0 - base.bare) * (1.0 - sm(0.9, 1.5, length(base.gradient)));\r
  vec3 guide = seasonalGuide(base.closed, local.needle, leaf, base.temperature);\r
  vec3 snowedGuide = mix(woodMean(guide, leaf), vec3(0.72, 0.79, 0.77), crownSnow * snowLoad(local.needle));\r
  if (occ.cls == 4 && !occ.clearing) {\r
    float share = base.paint.on ? base.paint.orchard : 1.0;\r
    float cover = 0.31 * crownShow(uClimateSeason.y) * sm(2.0, 6.0, local.height) * share;\r
    vec3 palette = mix(vec3(0.25, 0.34, 0.15), vec3(0.22, 0.37, 0.16), 0.5 - 0.5 * cos(uClimateSeason.x * 6.2831855));\r
    vec3 crown = snowed(mix(palette, mix(vec3(0.41, 0.375, 0.34), vec3(0.21, 0.18, 0.16), 0.25), 1.0 - uClimateSeason.y), crownSnow * snowLoad(0.0));\r
    vec3 current = mix(toLinear(material.albedo), lfloor(base.occupiedOpen, base.floor), share);\r
    ForestStand orchard = standState(-2.0);\r
    orchard.albedo = toDisplay(mix(current, toLinear(crown), cover));\r
    orchard.canopy = cover;\r
    return orchard;\r
  }\r
  // crown_base_color for (stand, needle share) and (stand, broadleaf), then the same for the plain-lod stand: one call site.\r
  vec3 baseNeedle, baseBroad, meanNeedle, meanBroad;\r
  for (int i = 0; i < 4 + uLoopZero; i++) {\r
    Stand s = st;\r
    if (i >= 2) s = mean;\r
    vec3 b = crownBaseColor(s, guide, (i & 1) == 0 ? s.needle : 0.0);\r
    if (i == 0) baseNeedle = b;\r
    else if (i == 1) baseBroad = b;\r
    else if (i == 2) meanNeedle = b;\r
    else meanBroad = b;\r
  }\r
  vec3 crownNeedle = crownTurn(st, baseNeedle, baseBroad, st.needle);\r
  vec3 close = toLinear(snowed(woodMean(crownNeedle, leaf), crownSnow * snowLoad(st.needle)));\r
  vec3 galleryColor = woodMean(crownTurn(st, baseBroad, baseBroad, 0.0) * vec3(1.06, 1.08, 0.96), uClimateSeason.y);\r
  float galleryShow = galleryArea * show * beachAvailable;\r
  vec3 open = lfloor(base.occupiedOpen, base.floor);\r
  vec3 litter = forestFloor(base.occupiedOpen, st, snow);\r
  vec3 meanColor;\r
  float meanCover;\r
  if (!mHasOccupation() && galleryArea < 0.001) {\r
    float meanCanopy = mean.cover * show * available;\r
    float meanStand = max(mean.cover / max(standDensity(mean), 1e-3) * available * sm(0.12, 0.45, mean.cover), meanCanopy);\r
    vec3 meanCrown = snowed(woodMean(crownTurn(mean, meanNeedle, meanBroad, mean.needle), leaf), crownSnow * snowLoad(mean.needle));\r
    meanColor = standColor(open, lfloor(forestFloor(base.occupiedOpen, mean, snow), base.floor), toLinear(meanCrown), meanCanopy, meanStand);\r
    meanCover = meanCanopy;\r
  } else {\r
    float snowStands = mean.cover * beachAvailable * snow;\r
    float macroCover = max(mix(base.woods, max(base.woods, mean.cover * beachAvailable), snow) * show * (1.0 - base.bare), snowStands * show);\r
    vec3 standFloor = mix(base.open, base.open * vec3(0.45, 0.48, 0.50) + vec3(0.03, 0.04, 0.03), snowStands * local.needle);\r
    vec3 macroCrown = toLinear(mix(snowedGuide, base.sediment * 0.9, base.flats * (1.0 - snow)));\r
    vec3 reference;\r
    float cover;\r
    if (opened + forced > 0.0) {\r
      cover = mix(macroCover, openTreeCover, opened);\r
      cover = mix(cover, max(cover, 0.25 * sm(2.0, 6.0, st.height)), forced) * beachAvailable;\r
      reference = mix(open, macroCrown, cover);\r
    } else {\r
      reference = mix(lfloor(standFloor, base.floor), macroCrown, macroCover);\r
      if (base.paint.on) reference = paintAlbedo(base.paint, reference, base.floor);\r
      cover = macroCover;\r
    }\r
    reference *= mix(vec3(1.0), toLinear(forestGrade(st, st.needle)), cover);\r
    if (uClimateSeason.x > 0.5) {\r
      vec3 ratio = toLinear(crownNeedle / max(baseNeedle, 0.02));\r
      reference *= mix(vec3(1.0), ratio, cover * (1.0 - crownSnow * snowLoad(st.needle)) * leaf);\r
    }\r
    meanColor = reference;\r
    meanCover = cover;\r
  }\r
  meanColor = mix(meanColor, toLinear(galleryColor), mix(0.5, 1.0, tileReveal) * galleryShow);\r
\r
  float cover = mix(st.cover, max(st.cover, 0.25 * sm(2.0, 6.0, st.height)), forced);\r
  cover = mix(cover, cover * cover, (1.0 - sm(0.38, 0.85, st.climate.humid)) * (1.0 - crownVis));\r
  Stand dense = st;\r
  dense.cover = cover;\r
  float density = standDensity(dense);\r
  float share = cover / max(density, 1e-3);\r
  float patchVis = max((1.0 - sm(6.0, 14.0, fp)) * mix(0.18, 1.0, patchDetail) * mix(0.6, 1.0, crisp) * (1.0 - krumm), snowyMosaic);\r
  float standMask = share, grain = 0.0, margin = 0.0, lone = 0.0;\r
  if (patchVis > 0.0 && cover > 0.002) {\r
    float edgeVisE = (1.0 - crownVis) * crisp * (1.0 - sm(5.0, 10.0, fp));\r
    float grainVisE = (1.0 - crownVis) * sm(0.35, 1.2, radius / fp) * (1.0 - sm(6.0, 12.0, fp));\r
    vec4 patchLobe = forestPatchLobe(world, seed, grainVisE > 0.0 || edgeVisE > 0.0);\r
    vec3 pt = patchLobe.xyz;\r
    vec2 td = cdf(clamp(pt.x * 0.6 + 0.5, 0.0, 1.0) * 16.0, false);\r
    float edgeGradient = td.y * 16.0 * 0.6 * length(pt.yz);\r
    float feather = mix(mix(clamp(2.0 * min(share, 1.0 - share), 0.12, 0.5), 0.04, crisp), 0.015, crownVis);\r
    float edgeVis = (1.0 - crownVis) * crisp * (1.0 - sm(5.0, 10.0, fp));\r
    float grainVis = (1.0 - crownVis) * sm(0.35, 1.2, radius / fp) * (1.0 - sm(6.0, 12.0, fp));\r
    float lobe = patchLobe.w;\r
    float edgeShift = 2.0 * radius * lobe * edgeVis;\r
    standMask = mix(share, clamp((share - td.x + edgeGradient * edgeShift) / max(edgeGradient * fp, feather) + 0.5, 0.0, 1.0), patchVis);\r
    float edgeSd = min(-occ.open - edgeShift, (share - td.x) / max(edgeGradient, 1e-3) + edgeShift);\r
    margin = (1.0 - clamp(edgeSd / (2.5 * radius), 0.0, 1.0)) * edgeVis;\r
    grain = lobe * grainVis;\r
    if (edgeVis > 0.0 && edgeSd < 0.0 && edgeSd > -5.0 * radius && occ.cls != 1) lone = loneNearEdge(world, seed, st, edgeSd, fp) * edgeVis;\r
  }\r
  float canopy = min(max(standMask * density * (1.0 - opened) + openTrees, lone * leaf), 1.0) * show * available;\r
  float standShare = standMask * sm(0.12, 0.45, st.cover) * (1.0 - opened) * beachAvailable;\r
  vec3 albedo = mix(lfloor(mix(base.occupiedOpen, litter, standShare), base.floor), close * (1.0 + mix(0.5, 0.9, st.needle) * grain) * (1.0 - 0.2 * margin), canopy);\r
  if (snow > 0.0) {\r
    // The two snow patterns from one pattern call site.\r
    float p38 = 0.0, p110 = 0.0;\r
    for (int i = 0; i < 2 + uLoopZero; i++) {\r
      float v = pattern(world, i == 0 ? 38.0 : 110.0, fp, seed + (i == 0 ? 761u : 762u));\r
      if (i == 0) p38 = v;\r
      else p110 = v;\r
    }\r
    albedo *= 1.0 + snow * st.needle * standShare * (0.45 * p38 + 0.3 * p110);\r
  }\r
  albedo = mix(albedo, toLinear(galleryColor), galleryShow * (1.0 - canopy));\r
  canopy += galleryShow * (1.0 - canopy);\r
\r
  // The zone finish of ForestTile::apply, reduced to the weights land-cover applies after the crowns.\r
  float naturalArea = (1.0 - opened) * available;\r
  float footprintMean = sm(1.5, 5.0, fp);\r
  bool nordic = base.physicalCanopy && z == 3;\r
  float snowMean = nordic ? snow * sm(0.35, 0.80, local.cover) * footprintMean * naturalArea : snowyNeedles * (1.0 - opened) * available;\r
  vec2 post = vec2(0.0);\r
  if (z == 0) post.x = mix(1.0, mix(1.0, 0.72, sm(0.25, 0.65, local.cover) * (1.0 - opened) * available * leaf), 0.5 * sm(1.5, 5.0, fp));\r
  if (base.physicalCanopy && !base.paint.on) {\r
    float area = naturalArea * footprintMean * (1.0 - snow);\r
    if (z == 3) {\r
      float glade = (1.0 - sm(0.06, 0.48, local.cover)) * sm(2.0, 24.0, local.height) * (1.0 - sm(0.05, 0.22, length(base.gradient)));\r
      post = vec2(glade * area, sm(0.45, 0.92, local.cover) * area);\r
    } else if (z == 9) {\r
      post.x = sm(0.25, 0.9, local.cover) * area * leaf;\r
    } else if (z == 6) {\r
      post.x = area * galleryShow;\r
    }\r
  }\r
  return ForestStand(albedo, canopy, meanColor, meanCover, st.height, st.needle, local.needle, meanCover + galleryShow * (1.0 - meanCover), mean.height * meanCover, snowMean, post);\r
}\r
`,rt={name:"forest",glsl:et,requires:["noise","climate","landUse","stand","forestCommon","regional","paint"],inputs:["forest","bank","occupation"],uniforms:()=>({})},nt=Object.freeze(Object.defineProperty({__proto__:null,forest:rt},Symbol.toStringTag,{value:"Module"})),at=`// forest.rs pieces shared by the crown search pass and the forest pass: tables, stand density and radius, galleries, occupation trees, forest noise, Crown and Hit.\r
\r
const float PATCH_CDF[17] = float[17](0.0, 0.0, 0.0001, 0.001, 0.0085, 0.0401, 0.1202, 0.2729, 0.5009, 0.7274, 0.8801, 0.9598, 0.9914, 0.999, 0.9999, 1.0, 1.0);\r
const float CROWN_CDF[17] = float[17](0.0, 0.0, 0.0, 0.0005, 0.0063, 0.0336, 0.1125, 0.2742, 0.4998, 0.7261, 0.8874, 0.9665, 0.9936, 0.9994, 1.0, 1.0, 1.0);\r
\r
// table(): (value, delta) by linear interpolation; \`crown\` picks CROWN_CDF over PATCH_CDF.\r
vec2 cdf(float index, bool crown) {\r
  int i = min(int(index), 15);\r
  float a = crown ? CROWN_CDF[i] : PATCH_CDF[i], b = crown ? CROWN_CDF[i + 1] : PATCH_CDF[i + 1];\r
  return vec2(a + (b - a) * (index - float(i)), b - a);\r
}\r
\r
float draw(uint h, int shift) {\r
  return (float((h >> shift) & 255u) + 0.5) / 256.0;\r
}\r
\r
float standDensity(Stand st) {\r
  float c = min(st.cover, 0.985);\r
  Climate k = st.climate;\r
  float kappa = mix(0.25, 0.78, sm(0.9, 1.8, k.humid)) * mix(0.55, 1.0, sm(3.0, 10.0, st.height)) * mix(1.0, 0.85, st.needle) * (1.0 - 0.6 * k.trop) * (1.0 - 0.5 * k.kind.x) * (1.0 - 0.85 * k.kind.z);\r
  return c + kappa * (1.0 - 0.5 * sm(0.55, 0.9, c)) * (0.985 - c);\r
}\r
\r
float gallery(vec2 mw) {\r
  if (mw.x < 0.0 || mw.y <= 0.0) return 0.0;\r
  return (0.55 + 0.35 * sm(8.0, 36.0, mw.y)) * (1.0 - 0.6 * sm(0.35, 1.0, 1.0 - mw.x / max(mw.y, 1.0)));\r
}\r
\r
// ForestField::bank_margin\r
vec2 bankMargin(vec2 world) {\r
  if (!bankHere(world)) return vec2(-1000.0, 0.0);\r
  vec4 b = mBankLevel(world, 0);\r
  float width = b.z * 255.0 / 2.0;\r
  return vec2(width - length(b.xy * 255.0 - 128.0) * ((48.0 + 3.0 * standCell()) / 127.0), width);\r
}\r
\r
float beachAt(vec2 world) {\r
  return mHasBeach() ? mBeach(world) : 0.0;\r
}\r
\r
float occAllow(Occupation o, float height) {\r
  float a = o.cls == 2 ? 0.02 : o.cls == 3 ? 0.05 : o.cls == 6 ? 0.12 : o.cls == 7 ? 0.03 : 0.0;\r
  return a * sm(2.0, 6.0, height);\r
}\r
\r
float occHedge(Occupation o, float height, float dry) {\r
  return o.cls >= 1 && o.cls <= 3 ? 0.6 * sm(3.0, 8.0, height) * (1.0 - dry) : 0.0;\r
}\r
\r
float occTrees(Occupation o, float height, float dry) {\r
  return occAllow(o, height) + (o.open < (o.cls == 1 ? 2.5 : 5.0) ? occHedge(o, height, dry) : 0.0);\r
}\r
\r
vec3 forestNoise(vec2 point, ivec2 offset, uint seed) {\r
  vec2 base = floor(point);\r
  vec2 p = point - base;\r
  ivec2 c = ivec2(base) + offset;\r
  uint s = seed ^ 0x6a09e667u;\r
  uint ha = fhash(ivec3(c, 991), s), hb = fhash(ivec3(c + ivec2(1, 0), 991), s), hc = fhash(ivec3(c + ivec2(0, 1), 991), s), hd = fhash(ivec3(c + 1, 991), s);\r
  vec2 a = vec2(draw(ha, 0), draw(ha, 8)) * 2.0 - 1.0, b = vec2(draw(hb, 0), draw(hb, 8)) * 2.0 - 1.0;\r
  vec2 cc = vec2(draw(hc, 0), draw(hc, 8)) * 2.0 - 1.0, d = vec2(draw(hd, 0), draw(hd, 8)) * 2.0 - 1.0;\r
  float n00 = dot(a, p), n10 = dot(b, p - vec2(1, 0)), n01 = dot(cc, p - vec2(0, 1)), n11 = dot(d, p - 1.0);\r
  float k = n00 - n10 - n01 + n11;\r
  vec2 u = vec2(quintic(p.x), quintic(p.y));\r
  vec2 du = 30.0 * p * p * (p * (p - 2.0) + 1.0);\r
  vec2 g = a + u.x * (b - a) + u.y * (cc - a) + u.x * u.y * (a - b - cc + d);\r
  return vec3(n00 + u.x * (n10 - n00) + u.y * (n01 - n00) + u.x * u.y * k, g + du * vec2(n10 - n00 + u.y * k, n01 - n00 + u.x * k));\r
}\r
\r
// patch() and, when lobe is true, the 14 m edge lobe noise of ForestTile::apply: one forestNoise call site in a short loop\r
// (each call was an inlined copy for FXC). The lobe comes back in w.\r
vec4 forestPatchLobe(vec2 world, uint seed, bool lobe) {\r
  vec3 n[2];\r
  float l = 0.0;\r
  for (int i = 0; i < (lobe ? 3 : 2) + uLoopZero; i++) {\r
    vec2 p = i == 0 ? world / 56.0 : i == 1 ? vec2(dot(world, vec2(0.83, -0.21)) / 210.0 + 43.1, dot(world, vec2(0.39, 1.27)) / 210.0 - 17.7) : world / 14.0 + vec2(17.3, -41.9);\r
    vec3 v = forestNoise(p, i == 1 ? ivec2(7919, -4421) : ivec2(0), seed);\r
    if (i == 0) n[0] = v;\r
    else if (i == 1) n[1] = v;\r
    else l = v.x;\r
  }\r
  vec3 fine = n[0], m = n[1];\r
  return vec4(0.5 * fine.x + 0.866 * m.x, 0.5 * fine.yz / 56.0 + 0.866 * vec2(0.83 * m.y + 0.39 * m.z, -0.21 * m.y + 1.27 * m.z) / 210.0, l);\r
}\r
\r
vec3 forestPatch(vec2 world, uint seed) {\r
  return forestPatchLobe(world, seed, false).xyz;\r
}\r
\r
struct Crown {\r
  bool alive;\r
  vec2 centre;\r
  float radius;\r
  float spacing;\r
  float height;\r
  float depth;\r
  bool needle;\r
  bool riparian;\r
  float edge;\r
  uint id;\r
  vec4 phases;\r
};\r
\r
struct Hit {\r
  float cover;\r
  float near;\r
  bool has;\r
  Crown crown;\r
  float top;\r
  float relative;\r
  vec2 slope;\r
};\r
\r
bool isLarch(Crown c) {\r
  return c.needle && uClimateYear.y > 0.0 && draw(c.id * 0x85ebca6bu, 16) < uClimateYear.y;\r
}\r
\r
vec3 snowed(vec3 crown, float load) {\r
  return mix(crown, vec3(0.84, 0.88, 0.90), load);\r
}\r
\r
vec3 forestPalette(Stand st, float needle) {\r
  vec3 broad = mix(vec3(0.21, 0.31, 0.13), vec3(0.16, 0.30, 0.11), st.climate.trop);\r
  broad = mix(broad, vec3(0.31, 0.32, 0.19), st.climate.dry * (1.0 - 0.5 * st.climate.trop));\r
  return mix(broad, mix(vec3(0.15, 0.25, 0.16), vec3(0.20, 0.24, 0.15), st.climate.dry), needle);\r
}\r
\r
float autumnFall() {\r
  return max(-sin(uClimateSeason.x * 6.2831855), 0.0);\r
}\r
`,tt={name:"forestCommon",glsl:at,requires:["noise","climate","landUse","forestTypes","stand"],inputs:["forest","bank","beach"],uniforms:()=>({})},ot=Object.freeze(Object.defineProperty({__proto__:null,forestCommon:tt},Symbol.toStringTag,{value:"Module"})),st=`// forest.rs types and pure stand formulas shared by the forest passes, without grid samplers: land-cover reads only words.\r
\r
struct Climate {\r
  float humid;\r
  float cold;\r
  float dry;\r
  float trop;\r
  vec3 kind; // mediterranean, tropical forest, savanna\r
};\r
\r
Climate forestClimate() {\r
  float t = temperature();\r
  float humid = rainfall() / max(20.0 * t + 280.0, 120.0);\r
  float dry = 1.0 - sm(0.8, 2.0, humid);\r
  float trop = sm(13.0, 19.0, t - 6.0);\r
  float savanna = trop * sm(0.3, 0.6, dry);\r
  return Climate(humid, 1.0 - sm(8.0, 16.0, t + 6.0), dry, trop, vec3((1.0 - trop) * sm(10.0, 14.0, t) * sm(0.35, 0.7, dry), trop - savanna, savanna));\r
}\r
\r
struct Stand {\r
  float cover;\r
  float height;\r
  float needle;\r
  float tone;\r
  Climate climate;\r
};\r
\r
float foliage(Stand st) {\r
  return mix(uClimateSeason.y, 1.0, st.needle * (1.0 - uClimateYear.y));\r
}\r
\r
float standRadius(Stand st) {\r
  return mix((0.24 * st.height + 1.0) * (1.0 + 0.45 * st.climate.dry) * 0.95, (0.07 * st.height + 0.55) * 1.15, st.needle);\r
}\r
\r
float krummholz(Stand st) {\r
  return (1.0 - sm(3.0, 7.0, st.height)) * sm(0.35, 0.7, st.needle);\r
}\r
\r
// The shaded resolved crown of a pixel: land-crown-shade writes it, land-cover blends it.\r
struct CrownShade {\r
  bool has;\r
  float shown;\r
  float nearFade; // 1 - smooth(1, 1.8, near): litter under and around the crowns\r
  float crownLeaf;\r
  vec3 color;\r
  vec2 slope;\r
  float top; // crown top times shown\r
};\r
\r
// The stand stage of ForestTile::apply, from land-stand to land-cover (standPack / standRead, three RGBA32UI words).\r
// \`height\` is the stand height, or -1 where the stand stage leaves the material unchanged, or -2 for an orchard (albedo is\r
// then the final display albedo and canopy its cover). The climate is uniform, so land-cover rebuilds the stand radius,\r
// litter and foliage from height and the two needle shares.\r
struct ForestStand {\r
  vec3 albedo; // linear stand albedo before the resolved crowns\r
  float canopy; // canopy before the resolved crowns\r
  vec3 meanColor; // linear stand mean, galleries included\r
  float meanCover;\r
  float height; // stand height (st.height), or the state above\r
  float needle; // st.needle\r
  float localNeedle; // needle share of the level-0 stand\r
  float meanCanopy; // meanCover + galleryShow * (1 - meanCover)\r
  float meanHeight; // mean.height * meanCover\r
  float snowMean;\r
  vec2 post; // zone weights: occlusion (zone 0), glade and closed tints (3), heather (9), gallery (6)\r
};\r
\r
vec3 lfloor(vec3 c, float f) {\r
  return toLinear(c * f);\r
}\r
\r
vec3 forestFloor(vec3 ground, Stand st, float snow) {\r
  Climate k = st.climate;\r
  vec3 litter = mix(vec3(0.26, 0.21, 0.15), vec3(0.24, 0.21, 0.15), st.needle);\r
  litter = mix(litter, vec3(0.15, 0.24, 0.10), k.kind.y);\r
  litter = mix(litter, vec3(0.6, 0.54, 0.42), k.kind.x + k.kind.z);\r
  litter = mix(litter, mix(vec3(0.27, 0.32, 0.18), vec3(0.58, 0.58, 0.48), 0.7 * k.dry), k.cold * st.needle);\r
  ground *= mix(1.0, 0.42, snow * st.needle);\r
  litter = mix(litter, ground, snow * (1.0 - 0.6 * st.needle));\r
  return mix(ground, litter, 0.65 * (1.0 - 0.6 * k.dry));\r
}\r
`,it={name:"forestTypes",glsl:st,requires:["noise","climate"],inputs:[],uniforms:()=>({})},lt=Object.freeze(Object.defineProperty({__proto__:null,forestTypes:it},Symbol.toStringTag,{value:"Module"})),ct=`// The packed Holding: one RGBA32UI word set written by land-holding and read by land-paint (sampler uHolding0).\r
\r
void holdingPack(Holding h, out uvec4 w0) {\r
  w0 = uvec4(packHalf2x16(h.color.xy), packHalf2x16(vec2(h.color.z, h.edge)), packHalf2x16(h.slope), pk4(vec4(h.roughness, h.crop, h.hasCrop ? 1.0 : 0.0, 0.0)));\r
}\r
`,dt={name:"holdingPack",glsl:ct,requires:["crops","pack"],inputs:[],uniforms:()=>({})},pt=Object.freeze(Object.defineProperty({__proto__:null,holdingPack:dt},Symbol.toStringTag,{value:"Module"})),ft=`// Reads the Holding word set for land-paint (sampler uHolding0).\r
\r
Holding holdingUnpack(ivec2 pixel) {\r
  uvec4 w = texelFetch(uHolding0, pixel, 0);\r
  vec2 cz = unpackHalf2x16(w.y);\r
  vec4 r = upk4(w.w);\r
  return Holding(vec3(unpackHalf2x16(w.x), cz.x), r.x, unpackHalf2x16(w.z), r.z > 0.5, r.y, cz.y);\r
}\r
`,ut={name:"holdingRead",glsl:ft,requires:["crops","pack"],inputs:[],uniforms:()=>({})},ht=Object.freeze(Object.defineProperty({__proto__:null,holdingRead:ut},Symbol.toStringTag,{value:"Module"})),mt=`// brushes/mod.rs render() and brushes/wash.rs color(): the Illustration sheet's watercolour wash under the foreground stamps.\r
// Everything is per pixel. The widest query is surrounding_relief's eight height taps at 3 x (map width / 65), sampled from the\r
// tile's height pyramid level, so no world pass or Rust precompute is needed.\r
uniform vec3 uIllusPaper;\r
uniform vec4 uIllusWash; // wash present, ink atlas, climate temperature, rainfall\r
uniform vec2 uIllusSeed; // u32 as two 16-bit halves\r
\r
uint illusSeed() {\r
  return uint(uIllusSeed.x) | (uint(uIllusSeed.y) << 16);\r
}\r
\r
// wash.rs hash (forest_hash on the z = 0 plane) and pigment_hash, as fractions of 2^32.\r
float illusHash(ivec2 c, uint seed, bool pigment) {\r
  uvec2 v = uvec2(c);\r
  uint h = v.x * 0x9e3779b9u ^ v.y * 0x85ebca6bu ^ seed;\r
  if (pigment) {\r
    h = (h ^ (h >> 15)) * 0x2c1b3c6du;\r
    return float(h ^ (h >> 13)) / 4294967296.0;\r
  }\r
  h = (h ^ (h >> 16)) * 0x7feb352du;\r
  h = (h ^ (h >> 15)) * 0x846ca68bu;\r
  return float(h ^ (h >> 16)) / 4294967296.0;\r
}\r
\r
// wash.rs noise_with: smoothstep value noise (Rust mixes in f64; f32 here).\r
float illusNoise(vec2 p, uint seed, bool pigment) {\r
  vec2 f = floor(p), t = p - f;\r
  ivec2 c = ivec2(f);\r
  t = t * t * (3.0 - 2.0 * t);\r
  float top = illusHash(c, seed, pigment) * (1.0 - t.x) + illusHash(c + ivec2(1, 0), seed, pigment) * t.x;\r
  float bottom = illusHash(c + ivec2(0, 1), seed, pigment) * (1.0 - t.x) + illusHash(c + 1, seed, pigment) * t.x;\r
  return top * (1.0 - t.y) + bottom * t.y;\r
}\r
\r
// wash.rs over(): the colour (0..255) shaded, greyed to ink on the ink atlas, laid over the paper.\r
vec3 illusOver(vec3 color, float shade, float alpha) {\r
  color *= shade;\r
  if (uIllusWash.y > 0.0) color = vec3(255.0 - (255.0 - dot(color, vec3(0.3, 0.59, 0.11))) * 0.55);\r
  vec3 c = clamp(color / 255.0, 0.0, 1.0);\r
  return uIllusPaper + (c - uIllusPaper) * clamp(alpha, 0.0, 1.0);\r
}\r
\r
// Grid::brush_texel / ByteTexture::brush_texel: the nearest texel, or none outside the grid.\r
bool illusTexel(vec4 rect, int n, vec2 at, out ivec2 texel) {\r
  vec2 p = (at - rect.xy) / rect.z * float(n);\r
  texel = ivec2(p);\r
  return all(greaterThanEqual(p, vec2(0.0))) && all(lessThan(p, vec2(float(n))));\r
}\r
\r
// Inputs::wet: sea, lake shore field or painted lake coverage.\r
bool illusWet(vec2 at) {\r
  if (mHasCoast() && mCoast(at) > 0.0) return true;\r
  ivec2 t;\r
  if (mHasLake() && illusTexel(uLakeRect, textureSize(uLake, 0).x, at, t) && texelFetch(uLake, t, 0).r > 0.0) return true;\r
  return uHasLakeCoverage && mLakeLand(at) > 96.0 / 255.0;\r
}\r
\r
// Landuse::from_occupation over the occupation bytes [_, woods, class, _]: 0 open, 1 field, 2 meadow, 3 pasture, 4 orchard,\r
// 5 garden, 6 commons, 7 built, 8 marsh, 9 woods.\r
int illusLanduse(uvec4 b) {\r
  uint cls = b.z;\r
  return cls >= 7u && cls <= 9u ? 7 : cls == 1u ? 1 : cls == 3u ? 3 : cls == 4u ? 4 : cls == 5u ? 5 : b.y > 128u ? 9 : cls == 2u ? 2 : cls == 6u ? 6 : cls == 10u ? 8 : 0;\r
}\r
\r
// wash.rs cover(): woods, mountain, dryness and snow of open ground (the wash reads neither wet nor temperature).\r
vec4 illusCover(float height, float slope, float relief, float tpi) {\r
  float t = uIllusWash.z - 0.0065 * height;\r
  float valley = sm(0.0, -0.12, tpi), ridge = sm(0.0, 0.12, tpi);\r
  float humid = uIllusWash.w / max(20.0 * t + 280.0, 120.0) * (1.0 + 0.7 * valley - 0.18 * ridge);\r
  float rock = 0.83909965, rockEff = rock * (0.55 + 0.45 * sm(0.3, 1.3, humid));\r
  float exposure = clamp(sm(rockEff * 0.5, rockEff * 1.3, slope) + 0.35 * ridge - 0.3 * valley, 0.0, 1.0);\r
  float hot = t + 6.0;\r
  float woods = (sm(0.65, 2.1, humid) * sm(5.5, 13.5, hot + 0.8 * valley) * (1.0 - sm(rock * 0.9, rock * 1.6, slope)) * (1.0 - 0.22 * ridge) + 0.14 * valley * sm(2.0, 10.0, hot) * sm(0.4, 1.2, humid)) * (1.0 - exposure);\r
  float rugged = sm(100.0, 850.0, relief);\r
  float mountain = max(sm(850.0, 2600.0, height) * (0.45 + 0.55 * rugged), sm(0.2, 0.65, slope) * rugged) * (1.0 - 0.94 * valley);\r
  return vec4(clamp(woods, 0.0, 1.0), clamp(mountain, 0.0, 1.0), 1.0 - sm(0.35, 1.0, humid), sm(2.5, -2.5, hot) * sm(60.0, 400.0, uIllusWash.w));\r
}\r
\r
vec3 illusColor(vec2 at, float height, vec2 gradient, int lod, float fp) {\r
  // Inputs::contains is half-open on the source rectangle.\r
  bool inside = all(greaterThanEqual(at, uHeightRect.xy)) && all(lessThan(at, uHeightRect.xy + uHeightRect.z));\r
  if (uIllusWash.x <= 0.0 || !inside || height <= 0.0 || illusWet(at)) return uIllusPaper;\r
  ivec2 t;\r
  int landuse = mHasOccupation() && illusTexel(uOccupationRect, textureSize(uOccupation, 0).x, at, t) ? illusLanduse(texelFetch(uOccupation, t, 0)) : 0;\r
  if (landuse == 7) return uIllusPaper;\r
  if (mHasOccupation() && mHasLandDetail() && illusTexel(uLandDetailRect, textureSize(uLandDetail, 0).x, at, t)) {\r
    uvec4 d = texelFetch(uLandDetail, t, 0);\r
    if (d.w > 0u) {\r
      // wash.rs holding(): crop tone, ploughed furrows across the strip, a slow pigment band and the darker strip edge.\r
      int crop = min(int(d.x) * 60 / 2295, 6);\r
      vec3 tone = crop == 0 ? vec3(176, 190, 112) : crop == 1 ? vec3(198, 200, 112) : crop == 2 ? vec3(224, 204, 120) : crop == 3 ? vec3(230, 190, 104) : crop == 4 ? vec3(210, 168, 92) : crop == 5 ? vec3(196, 178, 120) : vec3(150, 116, 78);\r
      vec3 base = landuse == 4 ? vec3(158, 172, 96) : landuse == 5 ? vec3(150, 163, 92) : tone;\r
      float angle = atan(float(d.z) / 127.5 - 1.0, float(d.y) / 127.5 - 1.0) * 0.5;\r
      float s = sin(angle), c = cos(angle);\r
      float across = -at.x * s + at.y * c;\r
      float furrow = landuse == 4 ? 1.0 : 0.5 + 0.5 * sin(across * 3.14159265 / 7.0) * (1.0 - sm(3.0, 14.0, fp));\r
      float band = illusNoise(vec2(across / 22.0, (at.x * c + at.y * s) / 140.0), 523u, true);\r
      return illusOver(base, (0.94 + 0.06 * furrow) * (0.93 + 0.12 * band) * (0.82 + 0.18 * float(min(d.w, 40u)) / 40.0), 0.93);\r
    }\r
  }\r
  vec2 uv = at * 90.0 / uHeightRect.z;\r
  float brush = 0.6 * illusNoise(vec2(uv.x * 1.7 + uv.y * 0.4, uv.y * 4.5), 17u, true) + 0.4 * illusNoise(uv * 0.35, 91u, true);\r
  float shade = 0.9 + 0.2 * brush;\r
  if (landuse != 0) {\r
    vec3 color = landuse == 1 ? vec3(214, 190, 112) : landuse == 5 ? vec3(150, 163, 92) : landuse == 4 ? vec3(158, 172, 96) : landuse == 2 ? vec3(156, 178, 98) : landuse == 3 ? vec3(168, 182, 108) : landuse == 6 ? vec3(164, 154, 104) : landuse == 8 ? vec3(116, 146, 116) : vec3(86, 112, 62);\r
    float alpha = landuse == 1 || landuse == 4 || landuse == 5 ? 0.75 : landuse == 2 ? 0.6 : landuse == 3 || landuse == 6 ? 0.55 : 0.62;\r
    // Field, garden and orchard wash flat (cultivated, not pasture); the others take the brush shade and alpha.\r
    bool tended = landuse == 1 || landuse == 4 || landuse == 5;\r
    return illusOver(color, tended ? 1.0 : shade, tended ? alpha : alpha * (0.75 + 0.35 * brush));\r
  }\r
  float pitch = uHeightRect.z / 65.0, slope = length(gradient);\r
  // surrounding_relief: eight taps at three pitches on the tile's pyramid level, east first and counter-clockwise.\r
  float low = height, high = height, sum = 0.0;\r
  for (int k = 0; k < 8 + uLoopZero; k++) {\r
    float diagonal = 0.70710678;\r
    vec2 dir = k == 0 ? vec2(1.0, 0.0) : k == 1 ? vec2(diagonal) : k == 2 ? vec2(0.0, 1.0) : k == 3 ? vec2(-diagonal, diagonal) : k == 4 ? vec2(-1.0, 0.0) : k == 5 ? vec2(-diagonal) : k == 6 ? vec2(0.0, -1.0) : vec2(diagonal, -diagonal);\r
    float h = mHeightSurface(at + dir * pitch * 3.0, lod).x;\r
    low = min(low, h);\r
    high = max(high, h);\r
    sum += h;\r
  }\r
  vec4 cover = illusCover(height, slope, high - low, (height - sum / 8.0) / (pitch * 3.0));\r
  float woods = cover.x;\r
  if (mHasForest()) {\r
    // ForestField::brush_cover: the nearest stand texel of the point clamped into the stand grid.\r
    vec2 p = clamp(at, uForestRect.xy, uForestRect.xy + uForestRect.z - byteCell(uForest, uForestRect) * 0.5);\r
    woods = illusTexel(uForestRect, textureSize(uForest, 0).x, p, t) ? float(texelFetch(uForest, t, 0).r) / 255.0 : 0.0;\r
  }\r
  float glade = sm(0.28, 0.55, illusNoise(at / (pitch * 11.0), illusSeed() ^ 1409u, false));\r
  if (woods * glade > 0.4) return illusOver(vec3(86, 112, 62), shade, 0.62 * min((woods * glade - 0.4) * 2.5, 1.0) * (0.7 + 0.4 * brush));\r
  float heath = illusNoise(uv * 0.8, 313u, true) > 0.62 ? 1.0 : 0.0;\r
  float dry = sm(0.45, 0.9, cover.z), snow = sm(0.3, 0.7, cover.w);\r
  float rock = max(sm(0.25, 0.6, cover.y), sm(0.4, 0.8, slope));\r
  vec3 open = vec3(156.0 + 40.0 * dry + 8.0 * heath, 176.0 + 6.0 * dry - 22.0 * heath, 100.0 + 28.0 * dry + 16.0 * heath);\r
  vec3 color = open + (vec3(166, 160, 142) - open) * rock;\r
  color += (vec3(236, 236, 234) - color) * snow;\r
  return illusOver(color, shade, (0.42 + 0.26 * brush) * (1.0 - 0.35 * rock));\r
}\r
`,vt=`// Final tile pass "illustration-wash": brushes/mod.rs render() per pixel (the foreground stamps are a separate product).\r
void main() {\r
  vec2 at = bakeWorld();\r
  float fp = bakeFootprint();\r
  // HeightPyramid::lod(footprint).round(): the level the wash samples its surface and relief from.\r
  int lod = int(floor(mHeightLodOf(fp) + 0.5));\r
  vec3 surface = mHeightSurface(at, lod);\r
  Material m = materialDefault();\r
  m.albedo = illusColor(at, surface.x, surface.yz, lod, fp);\r
  m.height = surface.x;\r
  m.normal = normalize(vec3(-surface.yz, 1.0));\r
  encodeMaterial(m);\r
}\r
`,gr=vt,wt={name:"illustrationWash",glsl:mt,requires:["noise"],inputs:["height","coast","lake","lakeCoverage","occupation","landDetail","forest"],uniforms:({recipe:e})=>{const r=e.seed>>>0,n=e.wash;return{uIllusPaper:e.paper,uIllusWash:n?[1,n.atlas==="ink"?1:0,n.climate.temperature,n.climate.rainfall]:[0,0,0,0],uIllusSeed:[r&65535,r>>>16]}}},gt=Object.freeze(Object.defineProperty({__proto__:null,illustrationPass:gr,illustrationWash:wt},Symbol.toStringTag,{value:"Module"})),bt=`// land.rs: physical land from climate and substrate to occupation and canopy (LandTile::pixel), with ground_detail.rs\r
// and the floor-only pigment of variants/light.rs. Satellite (render-v2) has no appearance stage, so the Diagnostic,\r
// Neural, Multiscale and PaperWash branches of land.rs are not ported.\r
\r
// ForestAppearance (floor, crowns) as 0/1.\r
uniform vec2 uLandForest;\r
\r
// land.rs LandSite; field names mirror Rust for C's water stage. resolvedCrown is always Some on land.\r
struct LandSite {\r
  vec2 world;\r
  bool inside;\r
  float footprint;\r
  float height;\r
  vec2 gradient;\r
  float temperature;\r
  float sand;\r
  float moisture;\r
  float mineral;\r
  vec3 sediment;\r
  float beach;\r
  float waterCoverage;\r
  float resolvedCrown;\r
  float woodlandCover;\r
};\r
\r
struct LandResult {\r
  LandSite site;\r
  Material material;\r
  int landClass; // LandClassCover is only non-default for woodland appearances, never for render-v2\r
};\r
\r
const float TAU = 6.2831855;\r
const float ROCK_TAN = 0.83909965; // tan(40 degrees)\r
\r
struct Substrate {\r
  vec3 open;\r
  vec3 closed;\r
  float woods;\r
  vec3 sediment;\r
  float beach;\r
  float flats;\r
  vec3 herbTone;\r
  float rise;\r
  float streakWeight;\r
  float facetWeight;\r
  float strataWeight;\r
  vec2 rockSlope;\r
  float rockCavity;\r
};\r
\r
struct Landforms {\r
  float sand;\r
  float gravel;\r
  float pavement;\r
  float pan;\r
  float rim;\r
  float wash;\r
};\r
\r
struct Environment {\r
  float temperature;\r
  float sand;\r
  float clay;\r
  float moisture;\r
  float bare;\r
  float slope;\r
  float mineral;\r
  float organic;\r
  float rock;\r
  float grass;\r
  float snow;\r
  float perennial;\r
  float thinSnow;\r
  float tone;\r
  float mottle;\r
  float wet;\r
  Landforms units;\r
  vec2 regionalForest;\r
};\r
\r
// The land-env intermediate: the environment after the retained beach, the effective beach and the tended share.\r
struct LandEnv {\r
  Environment env;\r
  float beach;\r
  float tended;\r
  vec3 diagnostic; // the Diagnostic look's land colour (look.glsl), unorm8 in the words\r
};\r
\r
// The land-site intermediate between the site+substrate stage and the environment stage (see B-passes.md).\r
struct LandSiteSub {\r
  bool inside;\r
  Surface base; // level-0 surface\r
  vec2 surfaceGradient; // tile-level surface gradient\r
  float landHeight;\r
  float tpi; // from the level-0 height\r
  float envTpi; // from the coast-refined land height\r
  float shore;\r
  float openness;\r
  float water;\r
  Substrate sub;\r
};\r
\r
// The explicit intermediate between the "ground" and "cover" stages of LandTile::pixel (see B-passes.md for its packing).\r
struct LandGround {\r
  bool inside;\r
  vec3 open; // open ground colour before the floor factor\r
  float flr; // ground-detail floor factor; the base albedo is open * flr\r
  vec3 normal;\r
  float height; // material height (land height + detail relief)\r
  float roughness;\r
  float landHeight;\r
  vec2 surfaceGradient;\r
  vec2 groundGradient;\r
  vec3 closed; // canopy-tinted closed-stand colour\r
  float woods;\r
  float flats;\r
  vec3 sediment;\r
  float beach;\r
  float water;\r
  float bare;\r
  float temperature;\r
  float sand;\r
  float moisture;\r
  float mineral;\r
  float wet;\r
  float snow; // environment snow; the material snow is zero below sea level\r
  float grass;\r
  float ao;\r
  vec3 micro;\r
  float tended;\r
  vec2 regionalForest;\r
};\r
\r
// land.rs mineral_palette (open ground and the substrate diagnostic).\r
vec3 mineralPalette(float mineral) {\r
  vec3 dark = mix(vec3(0.19, 0.19, 0.175), vec3(0.39, 0.335, 0.27), sm(0.08, 0.35, mineral));\r
  vec3 pale = mix(vec3(0.68, 0.655, 0.57), vec3(0.49, 0.37, 0.285), sm(0.68, 0.94, mineral));\r
  return mix(dark, pale, sm(0.34, 0.66, mineral));\r
}\r
`,xt={name:"land",glsl:bt,requires:["climate","relief"],inputs:[],uniforms:e=>({uLandForest:[Number(e.recipe.forest?.floor??!0),Number(e.recipe.forest?.crowns??!0)]})},kt=Object.freeze(Object.defineProperty({__proto__:null,land:xt},Symbol.toStringTag,{value:"Module"})),yt=`// land.rs stage 2b (forest): stands and crowns over the painted ground, zone finish, and variants/light.rs.\r
uniform float uModelledTreeFootprint;\r
\r
// variants/light.rs finish_land: the crown-free ground pigment of floor-only forests (physical.rs applies it before water).\r
void finishLightLand(LandSite site, inout Material m) {\r
  int z = max(zone(), 0);\r
  vec3 pigment;\r
  if (z == 0 || z == 2) pigment = vec3(0.950, 0.953, 0.955);\r
  else if (z == 9 || z == 10) pigment = vec3(0.965, 0.935, 0.957);\r
  else return;\r
  m.albedo = mix(m.albedo, m.albedo * pigment, sm(0.9, 4.0, site.footprint) * (1.0 - m.snow) * (1.0 - site.sand) * (1.0 - site.beach));\r
}\r
\r
// ForestTile::apply after the stand stage (land-stand's ForestStand words): the resolved crowns of land-crown-shade, the\r
// mean / resolved blend and the zone finish. Returns the resolved crown cover that may overhang water.\r
float forestBlend(ForestStand s, LandGround g, vec3 occupiedOpen, bool paintOn, inout Material material) {\r
  float fp = max(bakeFootprint(), 0.02);\r
  // Keep the woodland wash below the meshes without the flat stand mosaic or canopy relief.\r
  if (fp < uModelledTreeFootprint) {\r
    if (s.height >= 0.0) material.albedo = toDisplay(s.meanColor);\r
    return 0.0;\r
  }\r
  if (s.height < -1.5) {\r
    material.albedo = s.albedo;\r
    material.canopy = s.canopy;\r
    material.height += 7.0 * s.canopy;\r
    material.roughness = mix(material.roughness, 0.9, s.canopy);\r
    return 0.0;\r
  }\r
  if (s.height < 0.0) return 0.0;\r
  float tileReveal = 1.0 - sm(1.0, 5.0, log2(fp));\r
  int z = zone();\r
  float snow = material.snow;\r
  float crownSnow = snow * (uClimateWorld.x / 0.7);\r
  Stand st = Stand(0.0, s.height, s.needle, 0.0, forestClimate());\r
  float radius = standRadius(st);\r
  float crownVis = sm(0.9, 2.0, radius / fp);\r
  float patchDetail = sm(0.2, 0.7, radius / fp);\r
  float krumm = krummholz(st);\r
  float snowyMosaic = snow * (1.0 - sm(8.0, 20.0, fp)) * (1.0 - krumm);\r
  float reveal = max(tileReveal, snowyMosaic) * mix(0.06, 1.0, max(max(crownVis * crownVis, patchDetail * (1.0 - krumm)), snowyMosaic));\r
  float leaf = foliage(Stand(0.0, 0.0, s.localNeedle, 0.0, st.climate));\r
  bool physicalCanopy = lookPhysicalCanopy();\r
  vec3 albedo = s.albedo;\r
  float canopy = s.canopy;\r
  vec3 macroNormal = normalize(vec3(-g.groundGradient, 1.0));\r
  vec3 originalNormal = material.normal;\r
  // The packed normal represents both the canopy and its exposed floor: the crown mean follows the landform.\r
  vec3 standNormal = mix(originalNormal, macroNormal, canopy);\r
  vec3 normal = standNormal;\r
  float crownHeight = st.height * (1.0 - g.water) * (1.0 - g.beach) * canopy;\r
  float resolvedCrown = 0.0;\r
  if (crownVis > 0.0) {\r
    // The resolved crown of this pixel, shaded by the land-crown-shade pass.\r
    vec3 litter = forestFloor(occupiedOpen, st, snow);\r
    CrownShade cs = crownShadeAt();\r
    float shown = cs.shown;\r
    if (cs.has) {\r
      resolvedCrown = shown * crownVis * reveal;\r
      vec3 crownNormal = normalize(vec3(-g.groundGradient - cs.slope, 1.0));\r
      albedo = mix(albedo, mix(lfloor(mix(occupiedOpen, litter, cs.nearFade * cs.crownLeaf), g.flr), toLinear(cs.color), shown), crownVis);\r
      normal = mix(standNormal, mix(originalNormal, crownNormal, shown), crownVis);\r
      crownHeight = mix(crownHeight, cs.top, crownVis);\r
    } else {\r
      albedo = mix(albedo, lfloor(mix(occupiedOpen, litter, cs.nearFade * leaf), g.flr), crownVis);\r
      normal = mix(standNormal, originalNormal, crownVis);\r
      crownHeight *= 1.0 - crownVis;\r
    }\r
    canopy = mix(canopy, shown, crownVis);\r
  }\r
  material.canopy = mix(s.meanCanopy, canopy, reveal);\r
  vec3 appearance = mix(s.meanColor, albedo, reveal);\r
  bool nordic = physicalCanopy && z == 3;\r
  float snowMean = s.snowMean;\r
  if (snowMean > 0.0) {\r
    vec3 snowedGuide = mix(woodMean(seasonalGuide(g.closed, s.localNeedle, leaf, g.temperature), leaf), vec3(0.72, 0.79, 0.77), crownSnow * snowLoad(s.localNeedle));\r
    appearance = mix(appearance, toLinear(nordic ? snowedGuide * vec3(0.96, 0.93, 0.98) : snowedGuide), snowMean);\r
  }\r
  // The diffuse share of the stand's self-occlusion, averaged by the footprint before the live sun models crowns.\r
  float occlusion = z == 0 ? s.post.x : 1.0;\r
  if (physicalCanopy && !paintOn) {\r
    if (z == 3) appearance *= mix(vec3(1.0), vec3(0.74, 0.79, 0.82), s.post.x) * mix(vec3(1.0), vec3(1.12, 1.115, 1.06), s.post.y);\r
    else if (z == 9) appearance *= mix(vec3(1.0), vec3(0.83, 0.76, 0.86), s.post.x);\r
    else if (z == 6) appearance *= mix(vec3(1.0), vec3(0.8, 0.8, 0.76), s.post.x);\r
  }\r
  material.albedo = toDisplay(appearance * occlusion);\r
  vec3 meanNormal = mix(originalNormal, macroNormal, s.meanCover);\r
  float reliefReveal = nordic ? reveal * (1.0 - snowMean) : reveal;\r
  material.normal = normalize(mix(meanNormal, normal, reliefReveal));\r
  material.height += mix(s.meanHeight, crownHeight, reliefReveal);\r
  material.roughness = mix(material.roughness, 0.9, nordic ? mix(canopy * reveal, s.meanCover, snowMean) : canopy * reveal);\r
  return resolvedCrown;\r
}\r
\r
// Stage 2 of LandTile::pixel: occupation paint, regional forest, stands and crowns, zone finish. Rivers come from C's waterRiverCoverage in stage 1.\r
// Stage 2b of LandTile::pixel: stands and crowns over the painted ground, zone finish, and the LandSite for water.\r
LandResult landForest(vec2 world, LandGround g, LandPaint p) {\r
  float fp = bakeFootprint();\r
  LandResult r;\r
  r.landClass = 0;\r
  r.material = p.material;\r
  r.site = LandSite(world, false, fp, 0.0, vec2(0.0), 0.0, 0.0, 0.0, 0.0, vec3(0.0), 0.0, 0.0, 0.0, 0.0);\r
  if (!g.inside) return r;\r
  bool floorOn = uLandForest.x > 0.0, crownsOn = uLandForest.y > 0.0, floorOnly = floorOn && !crownsOn;\r
  int z = zone();\r
  Material m = p.material;\r
  Paint paint = p.paint;\r
  int look = uPhysicalLookKind;\r
  float resolvedCrown = 0.0;\r
  // land-stand writes the stand words under the same condition (landStand), and a no-op stand where mHasForestField() is false.\r
  if (look != 1 && crownsOn) resolvedCrown = forestBlend(standUnpack(bakePixel()), g, paint.on ? paintGuide(paint, g.open) : g.open, paint.on, m);\r
  if (look == 0 && z == 0 && !paint.on) m.albedo *= mix(1.0, 0.978, sm(1.5, 5.0, fp) * (1.0 - g.snow)) * mix(g.ao, 1.0, 0.5);\r
  if (look == 0 && z == 6 && floorOn && crownsOn && !paint.on) m.albedo *= 1.0 - 0.023 * sm(1.5, 5.0, fp) * (1.0 - g.snow) * (1.0 - g.beach) * (1.0 - 0.55 * g.grass);\r
  r.site = LandSite(world, true, fp, g.landHeight, g.surfaceGradient, g.temperature, g.sand, g.moisture, g.mineral, g.sediment, g.beach, g.water, resolvedCrown, 0.0);\r
  // physical.rs: the floor-only pigment without an appearance. The Neural / Multiscale / PaperWash finishes (lookFinish.glsl)\r
  // need their own pass before water; Satellite and the diagnostics have none.\r
  if (look == 0 && floorOnly) finishLightLand(r.site, m);\r
  r.material = m;\r
  return r;\r
}\r
`,St=`// Tile pass "land-cover" for testing without water: stands and crowns, zone finish, material planes.\r
// The real final pass is A's physical main: landForest(...) then C's water stage, then encodeMaterial.\r
void main() {\r
  ivec2 pixel = bakePixel();\r
  LandGround g = landUnpack(pixel);\r
  encodeMaterial(landForest(bakeWorld(), g, paintUnpack(pixel, g)).material);\r
}\r
`,_t=St,br=32,Pt={name:"landCover",glsl:yt,requires:["noise","climate","relief","forestTypes","regional","paint","land","shadeRead","standRead","pack","landRead","paintRead","physicalLook"],inputs:[],uniforms:e=>({uModelledTreeFootprint:e.modelledTrees?br:0})},Ct=Object.freeze(Object.defineProperty({__proto__:null,STAND_FOOTPRINT_LIMIT:br,landCover:Pt,landCoverPass:_t},Symbol.toStringTag,{value:"Module"})),Lt=`// land.rs stage 1b (environment): environment and snow, landforms.\r
\r
float quantile(float share) {\r
  float p = clamp(share, 0.001, 0.999);\r
  return 0.5 * log((1.0 - p) / p);\r
}\r
\r
float formBand(float share, float feather, float field) {\r
  if (share <= 0.0) return 0.0;\r
  float q = quantile(share);\r
  return sm(q - feather, q + feather, field);\r
}\r
\r
Landforms landforms(Site site, vec4 shares, float washStrength, float mottle, float mosaic, float open, float tended, uint seed) {\r
  Landforms none = Landforms(0.0, 0.0, 0.0, 0.0, 0.0, 0.0);\r
  if (open <= 0.003 || shares.x + shares.y + shares.z + shares.w == 0.0) return none;\r
  float fp = site.footprint;\r
  float slope = length(site.surface.gradient);\r
  float edge = 0.42 * pattern(site.world, 210.0, fp, seed + 771u) + 0.2 * pattern(site.world, 48.0, fp, seed + 772u);\r
  float free = open * (1.0 - sm(0.2, 0.8, tended + 0.3 * edge * tended * (1.0 - tended)));\r
  float rel = clamp(site.tpi * 40.0, -1.0, 1.0);\r
  float width = clamp(0.006 * fp, 0.035, 0.6);\r
  float soft = max(width, 0.3);\r
  float gentle = 1.0 - sm(0.10, 0.28, slope);\r
  float basin = -0.6 * (mosaic + mottle) - 1.4 * rel + 0.5 * edge;\r
  float level = 1.0 - sm(0.012, 0.04, slope);\r
  float pan = formBand(shares.w, width, basin) * level;\r
  float rim = shares.w > 0.0 ? sm(quantile(shares.w) - 0.3 - width, quantile(shares.w) - 0.1, basin) * level * (1.0 - pan) : 0.0;\r
  float sand = formBand(shares.x, soft, 0.95 * mosaic - 0.8 * rel + 0.3 * edge) * (1.0 - sm(0.06, 0.18, slope)) * (1.0 - pan);\r
  float pavement = formBand(shares.z, width, 0.6 * mosaic + 1.4 * rel + edge) * gentle * (1.0 - pan) * (1.0 - sand);\r
  float gravel = formBand(shares.y, soft, -0.95 * mosaic + 0.5 * rel + 0.3 * edge) * gentle * (1.0 - pan) * (1.0 - sand) * (1.0 - pavement);\r
  float wash = washStrength * sm(0.15, 0.6, -rel) * sm(0.015, 0.06, slope) * (1.0 - sm(0.2, 0.4, slope)) * (1.0 - pan) * (1.0 - sand);\r
  return Landforms(sand * free, gravel * (1.0 - 0.7 * wash) * free, pavement * (1.0 - 0.85 * wash) * free, pan * free, rim * free, wash * free);\r
}\r
\r
Environment environment(Site site, float temperature, float rainfall, uint seed, float bank, float water, float woody, float tended, bool floorOnly) {\r
  vec2 world = site.world;\r
  float fp = site.footprint, tpi = site.tpi;\r
  Surface surface = site.surface;\r
  vec4 art0 = uClimateArt[0], soilArt = uClimateArt[1], forms = uClimateArt[6];\r
  float date = uClimateSeason.x, thaw = uClimateSeason.z, rainShift = uClimateSeason.w;\r
  // World-pass noises with this footprint's pattern fades.\r
  vec4 fields = worldEnvironment(world);\r
  float province = fields.x;\r
  vec3 raw = fields.yzw;\r
  vec3 scale = vec3(2400.0, 670.0, 900.0);\r
  vec3 keep = 1.0 - vec3(sm(scale.x * 0.12, scale.x * 0.3, fp), sm(scale.y * 0.12, scale.y * 0.3, fp), sm(scale.z * 0.12, scale.z * 0.3, fp));\r
  float mosaic = 0.72 * raw.x * keep.x + 0.28 * raw.y * keep.y;\r
  float slope = length(surface.gradient);\r
  float valley = sm(0.0, -0.10, tpi), ridge = sm(0.0, 0.10, tpi);\r
  float exposure = clamp(0.5 + 0.28 * surface.gradient.y / max(0.2, slope) + 0.22 * ridge - 0.22 * valley, 0.0, 1.0);\r
  float snowExposure = 0.65 * (exposure - 0.5);\r
  float annual = temperature - 0.0065 * surface.height;\r
  float amplitude = 6.0 + 0.5 * max(10.0 - temperature, 0.0);\r
  float warm = annual + amplitude, cold = annual - amplitude - uClimateYear.x;\r
  float phase = 0.5 - 0.5 * cos(TAU * fract(date + 1.0 - 0.08));\r
  float seasonal = mix(cold, warm, phase);\r
  float arid = 1.0 - sm(0.35, 1.0, rainfall / max(20.0 * temperature + 280.0, 120.0));\r
  bank = bank > 0.0 ? 0.9 * sm(0.02, 0.3, bank * max(1.0 + 0.45 * pattern(world, 70.0, fp, seed + 791u), 0.2)) : 0.0;\r
  float threshold = max(120.0, 20.0 * ((warm + cold) * 0.5) + 280.0);\r
  float summerRain = rainfall * 0.5 * (1.0 + rainShift), winterRain = rainfall * 0.5 * (1.0 - rainShift);\r
  float supply = clamp((summerRain + winterRain) / threshold, 0.0, 5.0);\r
  float potential = clamp((summerRain + winterRain) / threshold * exp(0.12 * mosaic) * (1.0 + 0.45 * valley - 0.14 * ridge) + bank * 0.8, 0.0, 5.0);\r
  Environment e;\r
  e.sand = clamp((0.15 + 0.50 * arid) * (1.0 - 0.65 * sm(0.16, 0.7, slope)) + 0.13 * valley * (1.0 - sm(0.5, 1.4, potential)), 0.0, 1.0);\r
  e.clay = clamp(0.18 + 0.25 * valley + 0.16 * (1.0 - e.sand) - 0.12 * slope, 0.0, 1.0 - e.sand);\r
  float room = max(1.0 - e.sand - e.clay, 0.0);\r
  e.rock = clamp(sm(0.20, 0.85, slope) * (0.65 + 0.35 * sm(-0.5, 0.9, mosaic)) + 0.12 * ridge * (1.0 - sm(0.5, 1.5, potential)), 0.0, 1.0);\r
  float local = seasonal + snowExposure + 0.35 * mosaic;\r
  e.perennial = perennialSnow(warm + snowExposure, supply, slope);\r
  float snow = max(snowCover(seasonal + snowExposure, supply, slope, valley), e.perennial);\r
  e.grass = clamp(sm(0.12, 0.8, potential) * sm(0.0, 9.0, warm) * (1.0 - e.rock) * (1.0 - snow), 0.0, 1.0);\r
  float snowTemperature = local + thaw;\r
  float zoneSupply = clamp(rainfall / threshold, 0.0, 5.0);\r
  if (thaw != 0.0) snow = max(snowCover(snowTemperature, zoneSupply, slope, valley), perennialSnow(warm + snowExposure, zoneSupply, slope));\r
  vec2 st = snowDistribution(site, snow, vec2(warm, snowTemperature), zoneSupply, exposure, e.rock, seed, uClimateYear.w);\r
  e.snow = st.x;\r
  e.thinSnow = st.y;\r
  e.mottle = raw.z * keep.z;\r
  float low = max(sm(0.0, -0.05, tpi), sm(35.0, 6.0, surface.height));\r
  float wet = min(art0.w * uClimateYear.z, 1.0) * (1.0 - sm(0.012, 0.06, slope)) * low * (0.35 + 0.65 * sm(-0.6, 0.5, e.mottle)) * (1.0 - e.snow);\r
  float traceOrganic = min(room, clamp(0.18 * sm(0.6, 2.0, potential) * (1.0 - sm(0.12, 0.7, slope)) + 0.13 * valley, 0.0, 0.6));\r
  float rain = mix(winterRain, summerRain, phase) * 2.0 / threshold;\r
  float moisture = clamp((0.62 * potential + 0.38 * rain) * (1.0 - 0.18 * sm(16.0, 34.0, local)) + 0.18 * valley + bank * 0.6, 0.0, 4.0);\r
  e.moisture = clamp(moisture + 1.6 * wet, 0.0, 4.0);\r
  e.mineral = mix(0.5, clamp(0.5 + 0.42 * province, 0.0, 1.0), 1.0 - sm(600.0, 2400.0, fp));\r
  e.tone = mix(0.5, clamp(0.5 + 0.13 * mosaic - 0.06 * valley, 0.0, 1.0), 1.0 - sm(120.0, 500.0, fp));\r
  e.units = landforms(site, forms, uClimateArt[8].w, e.mottle, (e.tone - 0.5 + 0.06 * valley) / 0.13, (1.0 - sm(0.15, 0.5, woody)) * (1.0 - wet) * (1.0 - water), tended, seed);\r
  e.bare = 0.7 * wet;\r
  float treelineShift = uClimateArt[5].w;\r
  if (soilArt.x != 0.0 || soilArt.y != 0.0 || forms != vec4(0.0) || treelineShift != 0.0) {\r
    e.sand = clamp(e.sand + soilArt.y * (1.0 - sm(0.1, 0.5, slope)) * (1.0 - wet) + 0.5 * e.units.sand, 0.0, 1.0);\r
    float knob = sm(0.0, 0.08, tpi) * sm(-0.1, 0.5, e.mottle) * sm(0.05, 0.2, slope);\r
    // Woods hold their soil: the zone's slope exposure only bares open ground. Unmasked, it raised \`bare\` on every wooded\r
    // mountain slope and forest.glsl took the stand away there (flat forest symbols vanished on slopes).\r
    float exposed = clamp(soilArt.x * max(sm(0.05, 0.35, slope), 0.75 * knob) * (1.0 - wet) * (1.0 - sm(0.15, 0.5, woody)) + 0.6 * e.units.pavement, -e.rock, 1.0 - e.rock);\r
    e.bare = clamp(max(exposed, 0.0) + e.bare + e.units.sand + e.units.pan, 0.0, 1.0);\r
    if (treelineShift > 0.0) {\r
      float above = 1.0 - sm(6.0 + treelineShift, 8.0 + treelineShift, warm);\r
      e.bare = max(e.bare, above);\r
      e.grass = max(e.grass, above * sm(-1.0, 3.0, warm) * (1.0 - e.rock) * (1.0 - e.snow));\r
    }\r
    e.rock += exposed;\r
    e.grass *= (1.0 - max(exposed, 0.0)) * (1.0 - min(e.units.sand + 0.7 * e.units.gravel + e.units.pavement + e.units.pan, 1.0));\r
  }\r
  e.grass *= soilArt.w;\r
  e.organic = clamp(traceOrganic + soilArt.z * (0.4 + 0.6 * wet), 0.0, max(1.0 - e.sand - e.clay, 0.0));\r
  float fringe = bank * (1.0 - sm(0.12, 0.45, slope)) * (1.0 - e.snow) * (1.0 - e.rock);\r
  e.grass = max(e.grass, 0.9 * fringe) * (1.0 - water);\r
  e.wet = max(wet, mix(0.4, 0.8, arid) * fringe);\r
  e.regionalForest = vec2(0.0);\r
  if (floorOnly) {\r
    float tropical = sm(16.0, 23.0, cold) * sm(1.5, 3.0, potential);\r
    float treeClimate = sm(5.0, 9.0, warm + 0.7 * mosaic + 0.6 * valley);\r
    float stands = clamp(1.0 + (0.20 - 0.15 * tropical) * mosaic - 0.17 * sm(0.7, 1.4, mosaic) * (1.0 - tropical), 0.55, 1.15);\r
    float c = clamp(sm(0.38, 1.65, potential) * (0.72 + 0.25 * tropical) * treeClimate * stands * (1.0 - e.rock) + 0.5 * bank * treeClimate, 0.0, 0.985);\r
    float needle = clamp(1.0 - sm(9.0, 19.0, warm) + 0.25 * sm(0.2, 0.8, province) - tropical, 0.0, 1.0);\r
    e.regionalForest = vec2(c * art0.x, mix(needle, art0.y, art0.z));\r
  }\r
  e.temperature = local;\r
  e.slope = slope;\r
  return e;\r
}\r
\r
// Stage 1b of LandTile::pixel: environment, snow and landforms (after the retained beach).\r
LandEnv landEnv(vec2 world, LandSiteSub s) {\r
  float fp = bakeFootprint();\r
  LandEnv e;\r
  e.tended = 0.0;\r
  e.beach = s.sub.beach;\r
  e.diagnostic = vec3(0.0);\r
  if (!s.inside) return e;\r
  uint seed = landSeed();\r
  float T = temperature(), R = rainfall();\r
  bool floorOnly = uLandForest.x > 0.0 && uLandForest.y <= 0.0;\r
  bool field = mHasForestField();\r
  vec4 art0 = uClimateArt[0];\r
  float landHeight = s.landHeight, water = s.water;\r
  Site envSite = Site(world, Surface(max(landHeight, 0.001), s.surfaceGradient), s.envTpi, fp, s.shore, s.openness);\r
  Substrate sub = s.sub;\r
  float bank = field ? bankRibbon(world, fp) : 0.0;\r
  bool beachKept = field && mHasBeach();\r
  float retainedBeach = beachKept ? mBeach(world) : 0.0;\r
  if (beachKept) sub.beach = retainedBeach;\r
  bool hasForms = uClimateArt[6] != vec4(0.0);\r
  vec3 env3 = vec3(0.0);\r
  // The stand (woody, leaf, needle) feeds landforms, the vegetation diagnostic and the woodland looks.\r
  if (hasForms || uPhysicalLookKind == 1 || lookWoodland()) env3 = field ? forestEnvironment(world) : vec3(min(sub.woods * art0.x, 1.0), uClimateSeason.y, art0.y);\r
  float tended = 0.0;\r
  if ((hasForms || floorOnly) && field && mHasOccupation() && rectContains(uOccupationRect, world)) tended = tendedShare(occClasses(world));\r
  Environment env = environment(envSite, T, R, seed, bank, water, env3.x, tended, floorOnly);\r
  env.grass *= 1.0 - retainedBeach;\r
  env.rock *= 1.0 - retainedBeach;\r
  if (uPhysicalLookKind == 1) e.diagnostic = lookDiagnostic(vec4(env.temperature, env.sand, env.clay, env.organic), vec4(env.mineral, env.rock, env.moisture, env.grass), vec4(env3.x * (1.0 - env.bare) * (1.0 - water), env3.yz, env.perennial), landHeight > 0.0 ? env.snow : 0.0);\r
  e.env = env;\r
  e.beach = sub.beach;\r
  e.tended = tended;\r
  return e;\r
}\r
`,Tt=`// Tile pass "land-env": environment, snow and landforms from the LandSiteSub words (outputs oEnv0..1, RGBA32UI).\r
void main() {\r
  envPack(landEnv(bakeWorld(), siteUnpack(bakePixel())), oEnv0, oEnv1);\r
}\r
`,xr=Tt,Rt={name:"landEnv",glsl:Lt,requires:["noise","climate","world","relief","snow","landUse","stand","land","pack","siteRead","envPack","physicalLook","physicalLookDiagnostic"],inputs:["forest","bank","occupation","beach"],uniforms:()=>({})},Mt=Object.freeze(Object.defineProperty({__proto__:null,landEnv:Rt,landEnvPass:xr},Symbol.toStringTag,{value:"Module"})),Ft=`// land.rs stage 1c (ground): micro relief, open ground and ground_detail.rs.\r
\r
vec3 noiseBand(vec2 world, float wavelength, uint salt) {\r
  vec3 n = planeNoise(rot(world, vec2(0.8, -0.6)) / wavelength, salt);\r
  return vec3(n.x, rot(n.yz, vec2(0.8, 0.6)) / wavelength);\r
}\r
\r
// facets: (cell value, edge distance, two cell gradients).\r
vec4 facets(vec2 p, uint salt) {\r
  vec2 i0 = floor(p), f = p - i0;\r
  float first = 9.0, second = 9.0;\r
  uint id = 0u;\r
  for (int k = 0; k < 9 + uLoopZero; k++) {\r
    ivec2 o = ivec2(k % 3 - 1, k / 3 - 1);\r
    uint h = fhash(ivec3(ivec2(i0) + o, 0), salt);\r
    vec2 d = vec2(o) + 0.1 + 0.8 * vec2(h & 255u, (h >> 8) & 255u) / 255.0 - f;\r
    float r = dot(d, d);\r
    if (r < first) {\r
      second = first;\r
      first = r;\r
      id = h;\r
    } else if (r < second) {\r
      second = r;\r
    }\r
  }\r
  return vec4(float((id >> 16) & 255u) / 255.0 - 0.5, sqrt(second) - sqrt(first), float((id >> 24) & 15u) / 15.0 - 0.5, float(id >> 28) / 15.0 - 0.5);\r
}\r
\r
struct Micro {\r
  vec3 tone;\r
  vec2 slope;\r
  float cavity;\r
};\r
\r
Micro overviewMicro(Site site, Environment env, Substrate base, uint seed, float water) {\r
  vec2 world = site.world;\r
  float fp = site.footprint;\r
  if (fp >= 10.0) return Micro(vec3(1.0), vec2(0.0), 0.0);\r
  float keep = 1.0 - sm(5.0, 10.0, fp);\r
  vec3 nb = noiseBand(world, 40.0, seed + 31u);\r
  float band = nb.x;\r
  float dry = (1.0 - sm(0.0, -0.5, site.surface.height)) * (1.0 - water);\r
  vec2 microSlope = nb.yz * 0.1 * 40.0 * keep;\r
  float mottle = 0.5 * keep * band;\r
  float soil = (1.0 - env.rock) * (1.0 - env.grass), herb = (1.0 - env.rock) * env.grass;\r
  float ragged = 0.1 + 0.06 * fp;\r
  float community = keep * (sm(-ragged, ragged, band) - 0.5);\r
  float tone = 1.0 + mottle * (0.05 * soil + 0.02 * herb + 0.035 * env.rock) + herb * 0.034 * community;\r
  vec3 hue = 1.0 + mottle * soil * vec3(0.012, 0.0, -0.016) + herb * (0.03 * community + 0.02 * mottle) * vec3(1.0, 0.13, -0.8);\r
  float cavity = 0.0;\r
  if (env.rock > 0.02) {\r
    float slope = env.slope;\r
    float relief = mix(1.0, 0.65, sm(0.5, 1.2, slope)) * mix(1.0, 0.45, sm(1.5, 5.0, fp));\r
    float streaks = sm(0.12, 0.5, slope) * base.streakWeight;\r
    float amount = 1.0 - sm(30.0 * 0.125, 30.0 * 0.25, fp);\r
    float detail = 0.0;\r
    if (streaks > 0.01 && amount > 0.0) {\r
      float fl = length(site.surface.gradient);\r
      vec3 c = chute(world, fl > 0.0001 ? site.surface.gradient / fl : vec2(1.0, 0.0), 30.0, 6.5 * 30.0, seed + 61u);\r
      microSlope = microSlope * (1.0 - 0.7 * env.rock * streaks) + env.rock * streaks * (0.16 * 30.0 * amount) * c.yz;\r
      detail = streaks * 0.09 * amount * c.x;\r
      cavity = env.rock * streaks * 0.5 * amount * max(-c.x, 0.0) * dry;\r
    } else {\r
      microSlope *= 1.0 - 0.7 * env.rock * streaks;\r
    }\r
    float blocky = base.facetWeight * sm(0.1, 0.4, slope);\r
    if (blocky > 0.01) {\r
      float a = float((seed >> 10) & 1023u) * 0.00613592;\r
      vec2 jointed = vec2(1.25 * dot(world, vec2(cos(a), sin(a))), 0.78 * dot(world, vec2(-sin(a), cos(a))));\r
      vec4 fc = facets(jointed / 40.0 + vec2(0.22, -0.22) * band, seed + 71u);\r
      float pixel = 1.25 * fp / 40.0;\r
      float width = max(pixel, 0.004);\r
      float joint = (1.0 - sm(0.03 - width, 0.03 + width, fc.y)) * (1.0 - sm(0.03, 0.07, pixel)) * sm(-0.4, 0.5, 0.0);\r
      float amt = keep * (0.45 + 0.55 * sm(-0.6, 0.6, band));\r
      detail += blocky * amt * (0.10 * fc.x - 0.045 * joint);\r
      microSlope += env.rock * blocky * amt * 0.3 * fc.zw;\r
    }\r
    tone += env.rock * relief * detail * dry;\r
    float face = env.rock * sm(0.35, 0.9, slope) * base.strataWeight;\r
    if (face > 0.01) {\r
      float ledges = 0.0;\r
      for (int i = 0; i < 3 + uLoopZero; i++) {\r
        float thickness = i == 0 ? 18.0 : i == 1 ? 4.5 : 1.1;\r
        float z = base.rise / thickness;\r
        z = z + 0.25 * sin(2.1 * z) + 0.08 * sin(5.3 * z + 1.7) + (i == 0 ? 0.3 * band : 0.0);\r
        float k = 1.0 - sm(0.125, 0.25, fp * (slope + 0.3) / (0.55 * thickness));\r
        ledges += (i == 0 ? 0.30 : i == 1 ? 0.22 : 0.14) * bed(z, seed + uint(41 + i)) * k * (0.25 + 0.75 * sm(-0.5, 0.5, i == 2 ? 0.0 : -band));\r
      }\r
      tone += face * relief * ledges * dry;\r
    }\r
  }\r
  return Micro(hue * clamp(tone, 0.55, 1.45), microSlope * dry, cavity);\r
}\r
\r
// dunes: (tone, slope.xy)\r
vec3 dunes(Site site, float amount, uint seed) {\r
  float fp = site.footprint;\r
  float wavelength = 150.0 + 350.0 * float((seed >> 10) & 255u) / 255.0;\r
  if (amount <= 0.01 || fp >= 0.3 * wavelength) return vec3(0.0);\r
  float a = 0.006135923 * float(seed & 1023u);\r
  vec2 dir0 = vec2(cos(a), sin(a));\r
  vec3 bend = noiseBand(site.world, 3.6 * wavelength, seed + 781u);\r
  vec3 kink = noiseBand(site.world, 1.3 * wavelength, seed + 782u);\r
  float swell = (0.55 + 0.45 * sm(-1.2, 0.8, bend.x - 0.6 * kink.x)) * amount;\r
  vec3 o = vec3(0.0);\r
  for (int i = 0; i < 2 + uLoopZero; i++) {\r
    float len = i == 0 ? wavelength : 0.23 * wavelength;\r
    vec2 direction = i == 0 ? dir0 : rot(dir0, vec2(0.906, 0.423));\r
    float bg = i == 0 ? 3.2 : 5.0, kg = i == 0 ? 1.5 : 3.5;\r
    float wave = TAU / len;\r
    float phase = dot(site.world, direction) * wave + bg * bend.x + kg * kink.x;\r
    vec2 rate = direction * wave + bg * bend.yz + kg * kink.yz;\r
    float gain = swell * (1.0 - sm(0.125, 0.25, fp * length(rate) / TAU));\r
    float skew = phase - 0.7 * sin(phase);\r
    // Shallow dune relief in the packed normal so fine crests do not read as larger landforms in the macro hillshade.\r
    o.yz += 0.5 * (i == 0 ? 0.03 : 0.022) * len * gain * cos(skew) * (1.0 - 0.7 * cos(phase)) * rate;\r
    o.x += (i == 0 ? 0.032 : 0.025) * gain * sin(skew);\r
  }\r
  return o;\r
}\r
\r
vec3 panFloor(Site site, vec4 color, float tone, uint seed) {\r
  vec2 world = site.world;\r
  float fp = site.footprint;\r
  float basin = pattern(world, 85.0, fp, seed + 1701u);\r
  float clayTone = pattern(world, 19.0, fp, seed + 1702u);\r
  float salt = color.w * sm(-1.05, 0.85, basin + 0.48 * clayTone);\r
  vec3 clay = color.rgb * mix(vec3(0.79, 0.68, 0.56), vec3(1.02, 0.90, 0.76), sm(-1.0, 1.2, clayTone + 0.32 * basin));\r
  vec3 crust = mix(vec3(0.78, 0.75, 0.67), vec3(0.91, 0.90, 0.83), sm(-1.0, 1.0, basin + 0.65 * clayTone));\r
  vec3 pan = mix(clay, crust, salt) * (0.97 + 0.06 * tone);\r
  if (fp < 3.0) {\r
    vec2 q = rot(world, vec2(0.85, 0.53)) + 1.05 * vec2(clayTone, pattern(world, 17.0, fp, seed + 1703u));\r
    float grain = pattern(world, 1.3, fp, seed + 1704u);\r
    for (int i = 0; i < 2 + uLoopZero; i++) {\r
      float size = i == 0 ? 8.0 : 1.35;\r
      float pixel = fp / size;\r
      if (pixel > 0.3) continue;\r
      vec2 p = i == 0 ? vec2(q.x, q.y / 0.73) : rot(q, vec2(0.79, -0.62));\r
      vec4 fc = facets((p + vec2(0.12, -0.09) * grain) / size, seed + uint(1705 + i));\r
      float broken = sm(-0.9, 0.65, clayTone + 0.5 * grain + (i == 0 ? 0.65 : -0.45));\r
      float width = (i == 0 ? 0.024 : 0.040) * (0.65 + 0.7 * broken);\r
      float aa = max(pixel, 0.006);\r
      float gap = 1.0 - sm(max(width - aa, 0.0), width + aa, fc.y);\r
      float lip = (1.0 - sm(width, width * 2.5 + aa, fc.y)) * (1.0 - gap);\r
      pan += broken * (1.0 - sm(0.045, 0.26, pixel)) * (0.035 * fc.x + lip * (0.052 + 0.065 * salt) - gap * (0.20 - 0.16 * salt));\r
    }\r
    pan += 0.016 * grain + 0.022 * pattern(world, 0.48, fp, seed + 1710u);\r
  }\r
  return pan;\r
}\r
\r
vec3 paintLandforms(vec3 color, Site site, Environment env, vec3 micro, uint seed, vec2 stripeThread) {\r
  Landforms u = env.units;\r
  float frost = uClimateArt[7].w;\r
  float tone = 0.93 + 0.14 * env.tone;\r
  float fp = site.footprint;\r
  float block = 0.0, joint = 0.0, border = 0.0;\r
  if (u.gravel + u.pavement > 0.01 && fp < 7.5) {\r
    for (int i = 0; i < 2 + uLoopZero; i++) {\r
      float size = i == 0 ? 14.0 : 3.2;\r
      float keep = 1.0 - sm(size * 0.1, size * 0.25, fp);\r
      if (keep > 0.0) {\r
        vec4 fc = facets(site.world / size, seed + uint(791 + i));\r
        block += keep * (i == 0 ? 0.1 : 0.07) * fc.x;\r
        if (i == 1) {\r
          joint = keep * (1.0 - sm(0.02, 0.08 + fp / size, fc.y));\r
          border = keep * (0.55 - sm(0.03, 0.2, fc.y));\r
        }\r
      }\r
    }\r
  }\r
  vec3 grit = 1.0 + 1.6 * (micro - 1.0);\r
  float gravelTone = tone * (1.0 + (0.35 + 0.25 * frost) * block + frost * (0.09 * stripeThread.x - 0.10 * border));\r
  float rockTone = tone * (1.0 + 1.3 * block - 0.16 * joint + 0.07 * frost * stripeThread.x);\r
  vec3 sandColor = uClimateArt[3].rgb * vec3(1.07, 1.04, 0.97) * micro;\r
  color = mix(color, uClimateArt[8].rgb * gravelTone * grit, u.gravel);\r
  color = mix(color, uClimateArt[7].rgb * rockTone * micro, u.pavement);\r
  color = mix(color, sandColor * tone, u.sand);\r
  color = mix(color, sandColor * (1.0 + 0.10 * stripeThread.y), 0.6 * u.wash);\r
  color = mix(color, uClimateArt[9].rgb * 0.56 * micro, 0.75 * u.rim);\r
  if (u.pan > 0.001) color = mix(color, panFloor(site, uClimateArt[9], env.tone, seed), u.pan);\r
  return color;\r
}\r
\r
// open_ground: colour in rgb, form slope in the out parameter.\r
vec3 openGround(Site site, vec2 baseGradient, Environment env, Substrate base, Micro micro, uint seed, out vec2 formSlope) {\r
  vec2 world = site.world;\r
  float fp = site.footprint;\r
  vec3 ratio = clamp(mineralPalette(env.mineral) / max(mineralPalette(0.5), 0.08), 0.6, 1.4);\r
  float mineralWeight = 0.35 * (env.rock + (1.0 - env.rock) * (1.0 - env.grass) * (1.0 - env.organic) * 0.35) * (1.0 - env.snow);\r
  vec3 open = base.open * mix(vec3(1.0), ratio, mineralWeight) * micro.tone;\r
  float cov = env.grass * (1.0 - env.rock);\r
  vec4 bareArt = uClimateArt[3], sward = uClimateArt[2], canopy = uClimateArt[4];\r
  vec3 zoneColor = mix(bareArt.rgb * (0.86 + 0.28 * env.tone), sward.rgb * base.herbTone, cov) * micro.tone;\r
  open = mix(open, zoneColor, mix(bareArt.w * (1.0 - 0.8 * env.rock), sward.w, cov));\r
  float rel = clamp(site.tpi * 40.0, -1.0, 1.0);\r
  bool stripes = uClimateArt[7].w * (env.units.gravel + env.units.pavement) > 0.2 && fp < 0.72;\r
  float across = stripes ? 2.4 : 30.0;\r
  float keep = sm(0.03, 0.10, env.slope) * (1.0 - sm(0.5, 0.9, env.slope)) * (1.0 - sm(stripes ? 0.288 : 3.6, stripes ? 0.72 : 9.0, fp));\r
  float stripe = 0.0, rill = 0.0;\r
  if (keep > 0.0) {\r
    float steep = length(baseGradient);\r
    vec2 fall = steep > 0.0001 ? baseGradient / steep : vec2(1.0, 0.0);\r
    float streak = 0.0;\r
    for (int i = 0; i < 4 + uLoopZero; i++) streak += noise3(vec3((world + fall * 0.75 * across * (float(i) - 1.5)) / across, 0.0), seed + 731u);\r
    streak *= 0.38 * keep;\r
    if (stripes) {\r
      stripe = streak;\r
    } else {\r
      rill = keep * (exp2(-14.0 * streak * streak / (keep * keep)) - 0.22);\r
      open *= 1.0 + vec3(1.0, 0.8, 0.9) * (0.028 * streak - (0.03 + 0.05 * sm(0.0, 0.5, -rel)) * cov * rill);\r
    }\r
  }\r
  float scrub = canopy.w * cov;\r
  if (scrub > 0.004) {\r
    float speck = 0.45 * pattern(world, 1600.0, fp, seed + 711u) + 0.35 * pattern(world, 220.0, fp, seed + 713u) + 0.2 * pattern(world, 60.0, fp, seed + 717u);\r
    float crisp = 1.0 - sm(4.0, 20.0, fp);\r
    open = mix(open, vec3(0.27, 0.30, 0.20) * canopy.rgb, scrub * (0.3 + 0.5 * sm(mix(-0.4, -0.02, crisp), mix(0.6, 0.22, crisp), speck)));\r
  }\r
  Landforms u = env.units;\r
  formSlope = vec2(0.0);\r
  if (u.sand + u.gravel + u.pavement + u.pan + u.rim + u.wash > 0.003) {\r
    open = paintLandforms(open, site, env, micro.tone, seed, vec2(stripe, rill));\r
    vec3 d = dunes(site, u.sand, seed);\r
    formSlope = d.yz;\r
    open *= 1.0 + d.x;\r
  }\r
  vec3 wet = uClimateArt[5].rgb;\r
  vec3 wetColor = wet;\r
  if (zone() == 9 && env.wet > 0.003) {\r
    vec2 p = rot(world, vec2(0.94, 0.34));\r
    uint hash = fhash(ivec3(int(floor(p.x / 170.0)), int(floor(p.y / 75.0)), 709), seed);\r
    float water = float((hash >> 8) & 255u) / 255.0;\r
    vec3 patchColor = water > 0.7 ? vec3(0.49, 0.46, 0.32) : water < 0.1 ? vec3(0.20, 0.27, 0.28) : wet;\r
    wetColor = mix(wet, mix(wet * (0.82 + 0.36 * float(hash & 255u) / 255.0), patchColor, 0.55), 1.0 - sm(60.0, 170.0, fp));\r
  } else if (env.wet > 0.003 && fp < 45.0) {\r
    float broad = pattern(world, 150.0, fp, seed + 741u);\r
    float fine = fp < 10.0 ? pattern(world, 34.0, fp, seed + 742u) : 0.0;\r
    float seen = 1.0 - sm(18.0, 45.0, fp);\r
    float w = clamp(0.02 * fp, 0.05, 0.5);\r
    float low = env.mottle - 1.2 * rel;\r
    float sedge = sm(-w, w, broad + 0.5 * fine + 0.25 * low) - 0.5;\r
    vec3 mat = wet * (1.0 + 0.05 * seen + seen * sedge * vec3(0.20, 0.10, -0.04));\r
    float pond = sm(-w, w, 0.45 * low + 0.75 * broad + 0.3 * fine - 1.2);\r
    float channel = broad - 0.3 * fine;\r
    float line = exp2(-min(900.0, 15000.0 / max(fp * fp, 0.01)) * channel * channel) * (1.0 - sm(8.0, 20.0, fp));\r
    wetColor = mix(mat, vec3(0.13, 0.17, 0.17), max(0.9 * seen * pond, 0.8 * line));\r
  }\r
  open = mix(open, wetColor, 0.8 * env.wet);\r
  open *= mix(vec3(1.0), uClimateHerb, max(env.grass, 0.3) * (1.0 - env.rock));\r
  float coastal = (1.0 - sm(160.0, 400.0, site.shore)) * sm(0.0, 0.15, site.openness);\r
  open = mix(open, base.sediment * 0.9, base.flats * (1.0 - env.grass * (1.0 - coastal)));\r
  if (env.snow > 0.0) {\r
    float drift = pattern(rot(world, vec2(0.80, 0.60)), 11.0, fp, seed + 726u);\r
    float grain = pattern(world, 3.2, fp, seed + 727u);\r
    open = mix(open, vec3(0.88, 0.91, 0.91) * (1.0 + 0.035 * clamp(drift * 1.7, -1.0, 1.0) + 0.018 * grain), env.snow * (1.0 - 0.35 * env.thinSnow));\r
  }\r
  return mix(open, base.sediment, base.beach * (1.0 - env.snow));\r
}\r
\r
// ground_detail.rs visibility\r
float detailVisibility(float wavelength, float footprint) {\r
  return 1.0 - quintic(clamp((footprint / wavelength - 0.18) / 0.24, 0.0, 1.0));\r
}\r
\r
// ground_detail.rs noise_gradient: 3D noise with its gradient, eight corners in one loop.\r
vec4 noiseGradient(vec3 p, uint seed) {\r
  vec3 fl = floor(p), f = p - fl;\r
  ivec3 c = ivec3(fl);\r
  vec3 u = vec3(quintic(f.x), quintic(f.y), quintic(f.z));\r
  vec3 du = 30.0 * f * f * (f * (f - 2.0) + 1.0);\r
  vec4 o = vec4(0.0);\r
  for (int k = 0; k < 8 + uLoopZero; k++) {\r
    ivec3 off = ivec3(k & 1, (k >> 1) & 1, k >> 2);\r
    vec3 g = hgrad(fhash(c + off, seed));\r
    vec3 w = mix(1.0 - u, u, vec3(off));\r
    vec3 d = mix(-du, du, vec3(off));\r
    float n = dot(g, f - vec3(off));\r
    float weight = w.x * w.y * w.z;\r
    o += vec4(n * weight, g * weight + n * d * w.yzx * w.zxy);\r
  }\r
  return o * 1.7;\r
}\r
\r
vec3 gravel(vec2 point, uint seed) {\r
  vec2 fl = floor(point), f = point - fl;\r
  vec3 sum = vec3(0.0);\r
  for (int k = 0; k < 9 + uLoopZero; k++) {\r
    ivec2 o = ivec2(k % 3 - 1, k / 3 - 1);\r
    uint h = fhash(ivec3(int(fl.x) + o.x, 0, int(fl.y) + o.y), seed);\r
    if ((h & 7u) > 4u) continue;\r
    vec2 d = f - vec2(o) - vec2(h & 255u, (h >> 8) & 255u) / 255.0;\r
    uint q = (h >> 24) & 3u;\r
    vec2 cs = q == 0u ? vec2(1.0, 0.0) : q == 1u ? vec2(0.70710677) : q == 2u ? vec2(0.0, 1.0) : vec2(-0.70710677, 0.70710677);\r
    vec2 r = 0.1 + 0.3 * vec2((h >> 16) & 15u, (h >> 20) & 15u) / 15.0;\r
    float uu = dot(d, cs) / r.x, vv = dot(d, vec2(-cs.y, cs.x)) / r.y;\r
    float t = 1.0 - uu * uu - vv * vv;\r
    if (t > 0.0) {\r
      float weight = 0.6 + 1.8 * float(h >> 28) / 15.0;\r
      float derivative = -4.0 * weight * t;\r
      sum += vec3(weight * t * t, derivative * (cs.x * uu / r.x - cs.y * vv / r.y), derivative * (cs.y * uu / r.x + cs.x * vv / r.y));\r
    }\r
  }\r
  float attenuation = exp(-sum.x);\r
  return vec3(1.0 - attenuation, sum.yz * attenuation);\r
}\r
\r
// ground_detail.rs field: (value, d/dx, d/dy) in xyz and the unresolved slope variance in w.\r
vec4 groundDetail(vec2 world, uint seed, float footprint, float dry, float rock) {\r
  const vec4 BAND[4] = vec4[4](vec4(8.0, 0.17, 0.35, 1.0), vec4(2.2, 0.04, 0.24, 0.5), vec4(0.32, 0.012, 0.85, 0.5), vec4(0.055, 0.002, 0.72, 1.0));\r
  const vec3 DIR[4] = vec3[4](vec3(0.8, 0.6, 0.2), vec3(-0.6, 0.8, 1.8), vec3(0.28, 0.96, 1.3), vec3(-0.96, 0.28, 0.4));\r
  vec3 field = vec3(0.0);\r
  float variance = 0.0;\r
  for (int band = 0; band < 4 + uLoopZero; band++) {\r
    float wavelength = BAND[band].x, aspect = BAND[band].z;\r
    float keep = detailVisibility(wavelength * aspect * BAND[band].w, footprint);\r
    float slope = BAND[band].y / wavelength;\r
    variance += slope * slope * (1.0 + 1.0 / (aspect * aspect)) * DIR[band].z * (1.0 - keep * keep);\r
    if (keep <= 0.0 || dry <= 0.0) continue;\r
    vec2 cs = DIR[band].xy;\r
    uint q = (seed >> 29) & 3u;\r
    cs = q == 1u ? vec2(-cs.y, cs.x) : q == 2u ? -cs : q == 3u ? vec2(cs.y, -cs.x) : cs;\r
    float x = dot(world, cs), y = dot(world, vec2(-cs.y, cs.x));\r
    uint salt = seed + uint(band + 1) * 0x6c8e9cf5u;\r
    float amplitude = BAND[band].y * keep * dry;\r
    vec3 v;\r
    if (band == 2) {\r
      vec3 g = gravel(vec2(x / wavelength, y / (wavelength * aspect)), salt);\r
      float clasts = sm(0.30, 0.75, rock);\r
      v = vec3(g.x - 0.1, g.y / wavelength, g.z / (wavelength * aspect)) * clasts;\r
    } else {\r
      float k = float(band);\r
      vec4 n = noiseGradient(vec3((0.36 * x + 0.48 * y) / wavelength + 17.137 + k * 9.173, (0.48 * x + 0.64 * y) / (wavelength * aspect) + 3.731 - k * 5.731, (-0.8 * x + 0.6 * y) / wavelength - 11.517 + k * 7.337), salt);\r
      float inverse = 1.0 / sqrt(1.0 + n.x * n.x);\r
      float shape = band < 2 ? 0.5 : 1.0;\r
      float derivative = shape * 0.72 * inverse * inverse * inverse / wavelength;\r
      v = vec3(shape * 0.72 * n.x * inverse, (0.36 * n.y + 0.48 * n.z / aspect - 0.8 * n.w) * derivative, (0.48 * n.y + 0.64 * n.z / aspect + 0.6 * n.w) * derivative);\r
    }\r
    field += vec3(v.x, cs.x * v.y - cs.y * v.z, cs.y * v.y + cs.x * v.z) * amplitude;\r
  }\r
  return vec4(field, variance);\r
}\r
\r
// Stage 1 of LandTile::pixel: site, substrate, environment, micro relief, open ground and ground detail.\r
\r
// multiscale.rs apply on the level-0 site (base surface, tpi, footprint >= 1 m) over the Satellite ground g.\r
LandGround multiscaleGround(LandGround g, LandSiteSub s, Substrate sub, vec3 closed, float snow, float rock, vec4 detail) {\r
  Surface surface = s.base;\r
  float grade = length(surface.gradient);\r
  float temperature = temperature() - 0.0065 * max(surface.height, 0.0);\r
  float wet = sm(250.0, 1400.0, rainfall());\r
  float exposed = 1.0 - snow;\r
  float grass = wet * sm(-8.0, 4.0, temperature) * (1.0 - sm(28.0, 42.0, temperature)) * (exposed - rock);\r
  vec4 cover = vec4(rock, exposed - rock - grass, grass, snow);\r
  float gain = sm(0.025, 0.18, grade) * sm(0.0, 2.0, surface.height) * dot(cover, vec4(1.0, 0.16, 0.045, 0.018));\r
  float form = clamp(detail.x * 18.0, -1.0, 1.0);\r
  float cavity = clamp(-detail.x * 20.0, 0.0, 1.0) * rock;\r
  vec3 albedo = g.open * g.flr;\r
  vec3 macroColor = lookMacro(sub.open, closed, 0.0, sub.flats, sub.sediment, sub.beach, s.tpi, snow);\r
  float relief = (1.0 + form * dot(cover, vec4(0.12, 0.055, 0.045, 0.012))) * (1.0 - cavity * 0.11);\r
  mat4x3 tones = mat4x3(mix(macroColor, albedo, 0.7), mix(macroColor, albedo, 0.18), macroColor * vec3(0.94, 0.94, 0.91), mix(macroColor, vec3(0.87, 0.91, 0.95), 0.35));\r
  g.open = clamp(relief * (tones * cover), 0.015, 0.96);\r
  g.flr = 1.0;\r
  g.normal = normalize(vec3(-surface.gradient - gain * detail.yz, 1.0));\r
  g.height = surface.height + detail.x * gain;\r
  float roughness = dot(cover, vec4(0.52, 0.83, 0.91, 0.76)) - wet * exposed * (0.08 * cover.y + 0.1 * cavity) + 0.025 * rock * form;\r
  g.roughness = clamp(sqrt(sqrt(pow(clamp(roughness, 0.38, 0.98), 4.0) + gain * gain * detail.w)), 0.38, 0.98);\r
  return g;\r
}\r
\r
// Stage 1c of LandTile::pixel: micro relief, open ground and ground detail over the environment.\r
LandGround landGround(vec2 world, LandSiteSub s, LandEnv le) {\r
  float fp = bakeFootprint();\r
  LandGround g;\r
  g.inside = s.inside;\r
  if (!g.inside) return g;\r
  uint seed = landSeed();\r
  float T = temperature(), R = rainfall();\r
  bool floorOnly = uLandForest.x > 0.0 && uLandForest.y <= 0.0;\r
  bool field = mHasForestField();\r
  vec4 art0 = uClimateArt[0];\r
  Surface base = s.base;\r
  float landHeight = s.landHeight, water = s.water;\r
  Site site = Site(world, base, s.tpi, max(fp, 1.0), s.shore, s.openness);\r
  Site envSite = Site(world, Surface(max(landHeight, 0.001), s.surfaceGradient), s.envTpi, fp, s.shore, s.openness);\r
  Substrate sub = s.sub;\r
  Environment env = le.env;\r
  sub.beach = le.beach;\r
  float tended = le.tended;\r
  Micro micro = overviewMicro(site, env, sub, seed, water);\r
  vec2 formSlope;\r
  g.open = openGround(envSite, base.gradient, env, sub, micro, seed, formSlope);\r
  g.groundGradient = s.surfaceGradient + formSlope;\r
  float gain = mix(0.02 + 0.43 * env.rock + 0.07 * (1.0 - env.grass), 0.008, env.snow);\r
  // Multiscale (multiscale.rs apply) re-details the level-0 surface: both ground_detail fields from one call site.\r
  int look = uPhysicalLookKind;\r
  float snowMat = landHeight > 0.0 ? env.snow : 0.0;\r
  float grade = length(base.gradient), exposed = 1.0 - snowMat;\r
  float msRock = sm(0.25, 0.9, grade) * exposed;\r
  vec4 detail, msDetail;\r
  for (int i = 0; i < (look == 3 ? 2 : 1) + uLoopZero; i++) {\r
    vec4 d = i == 0 ? groundDetail(world, seed, fp, (1.0 - water) * sm(-0.5, 0.0, landHeight), env.rock) : groundDetail(world, seed, max(fp, 1.0), sm(-0.5, 0.0, base.height), msRock);\r
    if (i == 0) detail = d;\r
    else msDetail = d;\r
  }\r
  g.normal = normalize(vec3(-g.groundGradient - (detail.yz + micro.slope + sub.rockSlope) * gain, 1.0));\r
  g.ao = clamp(1.0 - (0.10 * max(-detail.x * 12.0, 0.0) + 0.09 * (sub.rockCavity + micro.cavity) * (1.0 - env.snow)) * env.rock, 0.8, 1.0);\r
  g.roughness = clamp(sqrt(sqrt(pow(mix(0.88, 0.54, env.rock), 4.0) + gain * gain * detail.w)), 0.4, 0.98);\r
  float sward = clamp(detail.x * 4.0, -1.0, 1.0) * 0.025 * env.grass * (1.0 - env.snow) * detailVisibility(0.32, fp);\r
  g.flr = 1.0 + clamp(detail.x * 10.0, -1.0, 1.0) * mix(mix(0.04, 0.06, env.rock), 0.006, env.snow) + sward;\r
  g.height = landHeight + detail.x * gain;\r
  vec3 closedTinted = sub.closed * uClimateArt[4].rgb;\r
  if (look == 1) {\r
    // Diagnostic (diagnostic.rs land): the channel colour replaces the albedo; normal, height and roughness stay.\r
    g.open = le.diagnostic;\r
    g.flr = 1.0;\r
  } else if (look == 2) {\r
    // Neural (neural.rs apply) on the coast-refined site; the variant substrate keeps a unit floor.\r
    g.open = lookMacro(sub.open, closedTinted, uLandForest.x > 0.0 ? min(sub.woods * art0.x, 1.0) : 0.0, sub.flats, sub.sediment, sub.beach, s.envTpi, snowMat);\r
    g.flr = 1.0;\r
    g.normal = normalize(vec3(-s.surfaceGradient, 1.0));\r
    g.roughness = 0.88;\r
  } else if (look == 3) {\r
    g = multiscaleGround(g, s, sub, closedTinted, snowMat, msRock, msDetail);\r
  }\r
  g.landHeight = landHeight;\r
  g.surfaceGradient = s.surfaceGradient;\r
  g.closed = sub.closed * uClimateArt[4].rgb;\r
  g.woods = min(sub.woods * art0.x, 1.0);\r
  g.flats = sub.flats;\r
  g.sediment = sub.sediment;\r
  g.beach = sub.beach;\r
  g.water = water;\r
  g.bare = env.bare;\r
  g.temperature = env.temperature;\r
  g.sand = env.sand;\r
  g.moisture = env.moisture;\r
  g.mineral = env.mineral;\r
  g.wet = env.wet;\r
  g.snow = env.snow;\r
  g.grass = env.grass;\r
  g.micro = micro.tone;\r
  g.tended = tended;\r
  g.regionalForest = env.regionalForest;\r
  return g;\r
}\r
\r
`,At=`// Tile pass "land-ground": micro relief, open ground and ground detail from the LandSiteSub and LandEnv words (outputs oLand0..3, RGBA32UI).\r
void main() {\r
  ivec2 pixel = bakePixel();\r
  landPack(landGround(bakeWorld(), siteUnpack(pixel), envUnpack(pixel)), oLand0, oLand1, oLand2, oLand3);\r
}\r
`,kr=At,zt={name:"landGround",glsl:Ft,requires:["noise","climate","relief","land","pack","siteRead","envRead","landPack","physicalLook"],inputs:[],uniforms:()=>({})},Wt=Object.freeze(Object.defineProperty({__proto__:null,landGround:zt,landGroundPass:kr},Symbol.toStringTag,{value:"Module"})),Ht=`// occupation.rs holding_position + holding: crop holdings on the land-detail raster, as their own pass ("land-holding").\r
\r
vec3 fieldTone(float crop, float green, float date) {\r
  const float AT[10] = float[10](0.0, 0.07, 0.14, 0.21, 0.32, 0.43, 0.70, 0.79, 0.89, 1.0);\r
  const vec3 RAMP[10] = vec3[10](vec3(0.31, 0.25, 0.19), vec3(0.39, 0.32, 0.24), vec3(0.44, 0.40, 0.31), vec3(0.55, 0.49, 0.36), vec3(0.0), vec3(0.53, 0.51, 0.32), vec3(0.45, 0.47, 0.34), vec3(0.40, 0.45, 0.25), vec3(0.33, 0.44, 0.22), vec3(0.31, 0.39, 0.21));\r
  float ripe = sm(0.42, 0.5, date) * (1.0 - sm(0.62, 0.68, date));\r
  vec3 wheat = mix(vec3(0.58, 0.51, 0.32), vec3(0.60, 0.54, 0.37), ripe);\r
  vec3 color = RAMP[9];\r
  for (int i = 0; i < 9 + uLoopZero; i++) {\r
    if (crop < AT[i + 1]) {\r
      color = mix(i == 4 ? wheat : RAMP[i], i == 3 ? wheat : RAMP[i + 1], (crop - AT[i]) / (AT[i + 1] - AT[i]));\r
      break;\r
    }\r
  }\r
  return mix(winterCrop(crop), color, green);\r
}\r
\r
vec3 yellowCrop(float crop, float date) {\r
  // Rapeseed then sunflower phenology: (start, end) dates and the colour reached.\r
  const vec2 AT[9] = vec2[9](vec2(0.12, 0.22), vec2(0.28, 0.32), vec2(0.40, 0.45), vec2(0.58, 0.63), vec2(0.78, 0.88), vec2(0.30, 0.40), vec2(0.45, 0.50), vec2(0.60, 0.66), vec2(0.76, 0.84));\r
  const vec3 TO[9] = vec3[9](vec3(0.33, 0.42, 0.21), vec3(0.58, 0.57, 0.31), vec3(0.47, 0.46, 0.29), vec3(0.55, 0.49, 0.36), vec3(0.28, 0.32, 0.20), vec3(0.35, 0.42, 0.23), vec3(0.53, 0.50, 0.31), vec3(0.37, 0.33, 0.24), vec3(0.42, 0.36, 0.27));\r
  vec3 rape = vec3(0.28, 0.32, 0.20), sun = vec3(0.35, 0.29, 0.21);\r
  for (int i = 0; i < 5 + uLoopZero; i++) rape = mix(rape, TO[i], sm(AT[i].x, AT[i].y, date));\r
  for (int i = 5; i < 9 + uLoopZero; i++) sun = mix(sun, TO[i], sm(AT[i].x, AT[i].y, date));\r
  return mix(rape, sun, sm(0.555, 0.585, crop));\r
}\r
\r
Holding holding(OccSite site, float green, vec3 bare, float dry) {\r
  vec2 world = site.world;\r
  float fp = site.footprint;\r
  float cell = byteCell(uLandDetail, uLandDetailRect);\r
  vec3 strip = holdingEdge(world, fp);\r
  float sd = strip.x;\r
  float edge = max(sd, 0.0);\r
  vec4 t = holdingDetail(world, fp, strip);\r
  Holding h = Holding(mix(bare, vec3(0.39, 0.36, 0.22), 0.5), 0.94, vec2(0.0), false, 0.0, edge);\r
  if (t.a <= 0.0) return h;\r
  float cropByte = t.r;\r
  h.hasCrop = true;\r
  h.crop = cropByte;\r
  uint salt = site.seed + 977u;\r
  float patchy = noise3(vec3(world / 70.0, cropByte * 23.0), salt);\r
  float soil = noise3(vec3(world / 23.0, cropByte * 23.0), salt + 1u);\r
  float crop = clamp(cropByte + patchy * 0.012, 0.0, 1.0);\r
  vec3 color = mix(fieldTone(crop, green, site.date), fieldDry(crop, green, bare), dry);\r
  float yellow = sm(0.45, 0.52, crop) * (1.0 - sm(0.62, 0.69, crop));\r
  if (yellow > 0.0) color = mix(color, yellowCrop(crop, site.date), yellow);\r
  float mottle = sm(0.25, 0.9, 0.5 + 0.5 * sin(cropByte * 157.0 + 1.3));\r
  color *= 1.0 + mottle * (0.025 * patchy + 0.02 * soil);\r
  float ridge = (1.0 - sm(2.4, 5.0, fp)) * (1.0 - sm(0.16, 0.24, crop)) * sm(0.35, 0.75, 0.5 + 0.5 * sin(cropByte * 97.0 + 0.4));\r
  float row = 1.0 - sm(0.35, 0.95, fp);\r
  if (ridge > 0.0 || row > 0.0) {\r
    float angle = 0.5 * atan(t.b * 2.0 - 1.0, t.g * 2.0 - 1.0);\r
    vec2 across = vec2(-sin(angle), cos(angle));\r
    float u = dot(world, across);\r
    float phase = u * 6.2831855 / 10.0;\r
    color *= 1.0 + 0.018 * cos(phase) * ridge;\r
    float slope = -sin(phase) * 0.04 * ridge;\r
    if (row > 0.0) {\r
      float v = dot(world, vec2(across.y, -across.x));\r
      float wander = noise3(vec3(v / 70.0, u / 240.0, 0.0), salt + 2u) * 3.0;\r
      float rp = (u + wander * 0.2) * 3.3069;\r
      float grain = noise3(vec3(u * 2.4, v * 0.35, 0.0), salt + 3u);\r
      color *= 1.0 + row * (0.06 * cos(rp) + 0.05 * grain);\r
      slope -= sin(rp) * 0.14 * row;\r
    }\r
    h.slope = across * slope;\r
  }\r
  float speck = 1.0 - sm(0.25, 0.7, fp);\r
  if (speck > 0.0) color *= 1.0 + speck * 0.05 * surf(world, 1.0 / 1.7, salt + 4u);\r
  float close = 1.0 - sm(0.7, 2.6, fp);\r
  if (close > 0.0) {\r
    float balk = close * sm(-0.15, 0.35, patchy) * (1.0 - sm(0.12, 0.55, edge + 0.15 * soil));\r
    color = mix(color, mix(vec3(0.33, 0.31, 0.21), vec3(0.32, 0.38, 0.22), green) * (1.0 + 0.08 * patchy), balk * 0.45);\r
    h.roughness = mix(0.94, 0.86, balk);\r
  }\r
  float limit = (1.0 - sm(0.0, max(fp * 0.8, 1.2), edge)) * (1.0 - close) * (1.0 - sm(14.0, 40.0, fp));\r
  if (limit > 0.0) {\r
    float lod = max(log2(fp / cell), 0.0);\r
    float contrast = sm(0.04, 0.15, abs(mLandDetailSample(world, lod + 1.5).r - cropByte));\r
    color *= 1.0 - 0.1 * limit * contrast * sm(-0.3, 0.3, soil + 0.5 * patchy);\r
  }\r
  h.color = color;\r
  return h;\r
}\r
\r
// The holding of this pixel, with the OccSite and colour inputs occupation.rs paint() would pass it.\r
Holding landHolding(vec2 world, LandGround g) {\r
  Holding none = Holding(vec3(0.0), 0.94, vec2(0.0), false, 0.0, 0.0);\r
  if (!g.inside || !mHasForestField() || !mHasLandDetail() || !rectContains(uLandDetailRect, world)) return none;\r
  float T = temperature(), R = rainfall();\r
  OccSite site = OccSite(world, bakeFootprint(), landSeed(), uClimateSeason.x, R / max(20.0 * T + 280.0, 120.0), g.wet, g.snow, g.flr, g.micro, g.groundGradient);\r
  float dry = (1.0 - sm(0.8, 2.0, site.humidity)) * (1.0 - site.wet);\r
  return holding(site, 0.5 - 0.5 * cos(site.date * 6.2831855), g.open / clamp(site.micro, 0.35, 1.65), dry);\r
}\r
`,Ot=`// Tile pass "land-holding": crop holdings from the LandGround words (output oHolding0, RGBA32UI). Skipped when the source has no land-detail raster.\r
void main() {\r
  holdingPack(landHolding(bakeWorld(), landUnpack(bakePixel())), oHolding0);\r
}\r
`,yr=Ot,Bt={name:"landHolding",glsl:Ht,requires:["noise","climate","relief","crops","land","pack","landRead","holdingPack"],inputs:["landDetail"],uniforms:()=>({})},Et=Object.freeze(Object.defineProperty({__proto__:null,landHolding:Bt,landHoldingPass:yr},Symbol.toStringTag,{value:"Module"})),It=`// The packed LandGround intermediate: four RGBA32UI attachments (16 words), written by land-ground and read by land-paint and land-cover\r
// at the same pixel (samplers uLand0..3, declared by the assembler). Heights keep f32, colours and gradients half floats, unit shares 8-bit unorm (see B-passes.md).\r
void landPack(LandGround g, out uvec4 w0, out uvec4 w1, out uvec4 w2, out uvec4 w3) {\r
  // Outside the height grid every word is zero, which reads back as ao = 0 and so as outside.\r
  if (!g.inside) {\r
    w0 = w1 = w2 = w3 = uvec4(0u);\r
    return;\r
  }\r
  w0 = uvec4(floatBitsToUint(g.height), floatBitsToUint(g.landHeight), pk4(vec4(g.woods, g.beach, g.flats, g.water)), pk4(vec4(g.bare, g.wet, g.snow, g.grass)));\r
  w1 = uvec4(pk4(vec4(g.ao, g.tended, g.sand, g.roughness)), pk4(vec4(g.mineral, g.moisture / 4.0, g.regionalForest)), packHalf2x16(g.open.xy), packHalf2x16(vec2(g.open.z, g.closed.x)));\r
  w2 = uvec4(packHalf2x16(g.closed.yz), packHalf2x16(g.sediment.xy), packHalf2x16(vec2(g.sediment.z, g.micro.x)), packHalf2x16(g.micro.yz));\r
  w3 = uvec4(packHalf2x16(vec2(g.flr, g.temperature)), packHalf2x16(g.normal.xy), packHalf2x16(g.surfaceGradient), packHalf2x16(g.groundGradient));\r
}\r
`,qt={name:"landPack",glsl:It,requires:["land","pack"],inputs:[],uniforms:()=>({})},Dt=Object.freeze(Object.defineProperty({__proto__:null,landPack:qt},Symbol.toStringTag,{value:"Module"})),Nt=`// land.rs stage 2a (paint): occupation paint and the floor-only regional forest.\r
\r
// Stage 2a of LandTile::pixel: occupation paint and the floor-only regional forest.\r
LandPaint landPaint(vec2 world, LandGround g, Holding hold) {\r
  float fp = bakeFootprint();\r
  LandPaint p;\r
  p.paint.on = false;\r
  Material m = materialDefault();\r
  m.albedo = g.open * g.flr;\r
  m.normal = g.normal;\r
  m.height = g.height;\r
  m.snow = g.landHeight > 0.0 ? g.snow : 0.0;\r
  m.roughness = g.roughness;\r
  if (g.inside) {\r
    Occupation occ = occAt(world);\r
    OccSite os = OccSite(world, fp, landSeed(), uClimateSeason.x, rainfall() / max(20.0 * temperature() + 280.0, 120.0), g.wet, g.snow, g.flr, g.micro, g.groundGradient);\r
    // Diagnostic skips the occupation (land.rs skip_occupation); Neural and Multiscale keep their own substrate (variant_substrate).\r
    int look = uPhysicalLookKind;\r
    if (look != 1 && !lookVariantSubstrate() && mHasForestField() && mHasOccupation()) p.paint = occPaint(vec2(occ.open, occ.woods), os, g.open, hold);\r
    if (p.paint.on) paintApply(p.paint, os, m);\r
    if (look != 1 && uLandForest.x > 0.0 && uLandForest.y <= 0.0) applyRegionalForest(m, g.closed, g.regionalForest.x * (1.0 - g.tended) * (1.0 - g.water) * (1.0 - g.bare) * (1.0 - g.beach), g.regionalForest.y, g.temperature);\r
  }\r
  p.material = m;\r
  return p;\r
}\r
`,jt=`// Tile pass "land-paint": occupation paint and regional forest over the LandGround and Holding words (outputs oPaint0..1, RGBA32UI).\r
void main() {\r
  ivec2 pixel = bakePixel();\r
  paintPack(landPaint(bakeWorld(), landUnpack(pixel), holdingUnpack(pixel)), oPaint0, oPaint1);\r
}\r
`,Sr=jt,Gt={name:"landPaint",glsl:Nt,requires:["noise","climate","relief","landUse","paint","crops","occupation","regional","land","pack","landRead","holdingRead","paintPack","physicalLook"],inputs:["occupation","landDetail"],uniforms:()=>({})},Ut=Object.freeze(Object.defineProperty({__proto__:null,landPaint:Gt,landPaintPass:Sr},Symbol.toStringTag,{value:"Module"})),$t=`// Reads the LandGround words for land-paint and land-cover (samplers uLand0..3).\r
\r
LandGround landUnpack(ivec2 pixel) {\r
  uvec4 w0 = texelFetch(uLand0, pixel, 0), w1 = texelFetch(uLand1, pixel, 0), w2 = texelFetch(uLand2, pixel, 0), w3 = texelFetch(uLand3, pixel, 0);\r
  LandGround g;\r
  vec4 a = upk4(w0.z), b = upk4(w0.w), c = upk4(w1.x), d = upk4(w1.y);\r
  g.inside = c.x > 0.0;\r
  g.height = uintBitsToFloat(w0.x);\r
  g.landHeight = uintBitsToFloat(w0.y);\r
  g.woods = a.x;\r
  g.beach = a.y;\r
  g.flats = a.z;\r
  g.water = a.w;\r
  g.bare = b.x;\r
  g.wet = b.y;\r
  g.snow = b.z;\r
  g.grass = b.w;\r
  g.ao = c.x;\r
  g.tended = c.y;\r
  g.sand = c.z;\r
  g.roughness = c.w;\r
  g.mineral = d.x;\r
  g.moisture = d.y * 4.0;\r
  g.regionalForest = d.zw;\r
  vec2 o = unpackHalf2x16(w1.z), oc = unpackHalf2x16(w1.w), cl = unpackHalf2x16(w2.x), se = unpackHalf2x16(w2.y), sz = unpackHalf2x16(w2.z), mi = unpackHalf2x16(w2.w);\r
  g.open = vec3(o, oc.x);\r
  g.closed = vec3(oc.y, cl);\r
  g.sediment = vec3(se, sz.x);\r
  g.micro = vec3(sz.y, mi);\r
  vec2 ft = unpackHalf2x16(w3.x), n = unpackHalf2x16(w3.y);\r
  g.flr = ft.x;\r
  g.temperature = ft.y;\r
  g.normal = vec3(n, sqrt(max(1.0 - dot(n, n), 0.0)));\r
  g.surfaceGradient = unpackHalf2x16(w3.z);\r
  g.groundGradient = unpackHalf2x16(w3.w);\r
  return g;\r
}\r
`,Vt={name:"landRead",glsl:$t,requires:["land","pack"],inputs:[],uniforms:()=>({})},Kt=Object.freeze(Object.defineProperty({__proto__:null,landRead:Vt},Symbol.toStringTag,{value:"Module"})),Zt=`// land.rs stage 1a (site + substrate): shore and coast relief, TPI taps, water cover and the substrate with lithology.\r
\r
float shoreNoise(vec2 p, uint seed) {\r
  vec2 i = floor(p), f = p - i;\r
  uvec2 c = uvec2(ivec2(i));\r
  vec4 v = vec4(0.0);\r
  for (int k = 0; k < 4 + uLoopZero; k++) {\r
    uvec2 d = uvec2(k & 1, k >> 1);\r
    uint h = (c.x + d.x) * 374761393u ^ (c.y + d.y) * 668265263u ^ seed;\r
    h = (h ^ (h >> 13)) * 1274126177u;\r
    h ^= h >> 16;\r
    float angle = float(h) / 4294967296.0 * TAU;\r
    v += vec4(equal(ivec4(k), ivec4(0, 1, 2, 3))) * dot(vec2(cos(angle), sin(angle)), f - vec2(d));\r
  }\r
  float u = quintic(f.x), w = quintic(f.y);\r
  return (v.x + (v.y - v.x) * u + (v.z - v.x) * w + (v.x - v.y - v.z + v.w) * u * w) * 1.4;\r
}\r
\r
float coastOffset(vec2 world, float height, float slope, float cell, float fp) {\r
  float reach = slope * cell * 1.5;\r
  if (abs(height) >= reach || fp >= 2.0 * cell) return 0.0;\r
  float rough = clamp(0.15 + 0.6 * sm(0.03, 0.22, slope) + 0.45 * shoreNoise(world / (cell * 40.0), 104729u), 0.08, 1.0);\r
  const vec3 WAVES[4] = vec3[4](vec3(4.0, 0.34, 0.3), vec3(2.0, 0.20, 1.1), vec3(1.0, 0.12, 2.2), vec3(0.5, 0.07, 0.7));\r
  float sum = 0.0;\r
  for (int i = 0; i < 4 + uLoopZero; i++) {\r
    float wavelength = WAVES[i].x * cell;\r
    float weight = clamp(wavelength / fp * 0.5 - 1.0, 0.0, 1.0);\r
    if (weight == 0.0) break;\r
    float s = sin(WAVES[i].z), c = cos(WAVES[i].z);\r
    sum += WAVES[i].y * weight * shoreNoise(vec2(world.x * c - world.y * s, world.x * s + world.y * c) / wavelength, 7919u * uint(i + 1));\r
  }\r
  return reach / 1.5 * rough * sum * sm(0.0, 1.0, 1.0 - abs(height) / reach);\r
}\r
\r
\r
\r
Substrate substrate(Site site, float temperature, float rainfall, uint seed) {\r
  vec2 xy = site.world;\r
  float fp = site.footprint, tpi = site.tpi;\r
  // Macro tones from the world pass; grove, crag and fine depend on the footprint and stay here, from one fbm call site.\r
  vec4 macro, lithology;\r
  worldSite(xy, macro, lithology);\r
  float m1 = macro.x, m2 = macro.y, pv = macro.z;\r
  vec2 f3[3];\r
  for (int i = 0; i < 3 + uLoopZero; i++) f3[i] = fbm(vec3(xy, 0.0), i == 0 ? 4800.0 : i == 1 ? 700.0 : 240.0, 4, fp, seed + uint(3 + i));\r
  vec2 grove = f3[0], crag = f3[1], fine = f3[2];\r
  float groveTone = tone(grove), cragTone = tone(crag), fineTone = tone(fine);\r
  float h = max(site.surface.height, 0.0);\r
  vec3 soil = mix(vec3(0.34, 0.29, 0.22), vec3(0.70, 0.50, 0.33), 1.0 - sm(0.35, 1.0, rainfall / max(20.0 * temperature + 280.0, 120.0)));\r
  float summer = clamp(temperature + 6.0 - 0.0065 * h, -45.0, 45.0);\r
  float winter = clamp(temperature - 6.0 - 0.0065 * h, -45.0, 45.0);\r
  float locality = 1.0 - sm(600.0, 6000.0, fp);\r
  float terrain = sm(0.015, 0.12, abs(tpi));\r
  float jitter = 0.8 * m2 * locality * (0.25 + 0.75 * terrain);\r
  float hot = max(summer, winter) + jitter, cold = min(summer, winter) + jitter;\r
  float now = winter + (summer - winter);\r
  float threshold = max(20.0 * (summer + winter) * 0.5 + 280.0, 120.0);\r
  float wetShift = exp(0.10 * m1 * locality);\r
  float valley = sm(0.0, -0.12, tpi), ridge = sm(0.0, 0.12, tpi);\r
  float humid = max(rainfall, 0.0) / threshold * wetShift;\r
  humid *= 1.0 + 0.7 * valley * (1.0 - sm(1.5, 3.0, humid)) - 0.18 * ridge;\r
  float humidNow = max(rainfall, 0.0) / threshold * wetShift * (1.0 + 0.7 * valley - 0.18 * ridge);\r
  float slope = length(site.surface.gradient);\r
  float grade = slope * pow(max(fp, 30.0) / 30.0, 0.3);\r
  float arid = 1.0 - sm(0.35, 1.0, humid);\r
  float tropical = sm(13.0, 19.0, cold);\r
  float boreal = 1.0 - sm(-14.0, -3.0, cold);\r
\r
  // lithology\r
  float band0 = lithology.x * (1.0 - sm(1080.0, 2700.0, fp));\r
  float band1 = lithology.y * (1.0 - sm(730.0, 1830.0, fp));\r
  float band2 = lithology.z * (1.0 - sm(230.0, 570.0, fp));\r
  float la = 0.9 * band0 + 0.75 * groveTone + 0.3 * cragTone + 0.35 * m1 + 0.7 * sm(300.0, 1800.0, h);\r
  float lb = 0.8 * band1 + 0.7 * band2 + 0.3 * cragTone + 0.35 * m2;\r
  float tiltAngle = float(seed & 1023u) * 0.00613592;\r
  float tilt = dot(xy, vec2(cos(tiltAngle), sin(tiltAngle)));\r
  float rise = h + 0.03 * tilt + 70.0 * groveTone + 14.0 * cragTone;\r
  float contact = 1.0 - sm(0.125, 0.25, fp * (grade + 0.2) / 460.0);\r
  float wide = 1.1 - 0.8 * contact;\r
  float bands = sm(-wide, wide, lb + 2.2 * contact * bed(rise / 460.0 + 0.9 * bed(rise / 270.0, seed + 35u), seed + 36u));\r
  float crystal = sm(-0.3, 0.3, la);\r
  vec3 lith = mix(mix(mix(vec3(0.76, 0.72, 0.62), vec3(0.68, 0.49, 0.31), bands), mix(vec3(0.62, 0.54, 0.52), vec3(0.37, 0.41, 0.46), sm(-0.35, 0.35, lb - 0.6 * la)), crystal), vec3(0.21, 0.21, 0.22), sm(1.05, 1.4, 0.7 * (lb - la)));\r
  float geoRise = rise + 0.06 * tilt + 34.0 * cragTone;\r
  float bedded = 1.0 - crystal;\r
\r
  float lum = dot(lith, vec3(0.2126, 0.7152, 0.0722));\r
  float frost = 1.0 - sm(2.0, 10.0, hot);\r
  vec3 weathered = mix(lith, vec3(lum), 0.25) * vec3(0.78, 0.68, 0.56) * (1.0 - 0.22 * sm(0.8, 2.2, humid));\r
  soil = mix(soil, weathered, 0.45);\r
  vec3 sand = mix(mix(vec3(0.80, 0.66, 0.46), vec3(0.70, 0.50, 0.33), sm(-0.3, 0.5, pv)), weathered * 1.25, 0.35);\r
  vec3 desert = mix(vec3(0.55, 0.46, 0.36), sand, sm(-0.4, 0.4, m2 + 0.6 * groveTone + 1.5 * 0.5 - 0.5 - 0.8 * grade / ROCK_TAN));\r
  soil = mix(soil, desert, arid * 0.6);\r
  soil = mix(soil, vec3(0.50, 0.29, 0.17), tropical * sm(1.0, 2.0, humid) * 0.5);\r
  float steppe = (1.0 - arid) * (1.0 - tropical) * (1.0 - boreal) * sm(0.8, 1.2, humid) * (1.0 - sm(1.6, 2.4, humid));\r
  soil = mix(soil, vec3(0.25, 0.21, 0.16), steppe * 0.35);\r
  soil = mix(soil, soil * vec3(0.86, 0.90, 0.96), frost * 0.6);\r
  soil *= (1.0 - 0.12 * valley + 0.08 * ridge) * (1.0 + 0.035 * m1 * locality + 0.045 * groveTone + 0.05 * fineTone);\r
\r
  vec3 stain = mix(lith * vec3(0.70, 0.66, 0.62), lith * vec3(1.1, 0.84, 0.64), sm(-0.2, 0.6, m2 + 0.5 * groveTone));\r
  vec3 rock = mix(lith, stain, arid * 0.8);\r
  rock = mix(rock, mix(rock, vec3(lum), 0.55) * vec3(0.92, 0.96, 1.03), frost * 0.7) * (1.0 - 0.14 * sm(1.2, 3.0, humid));\r
  float habit = 0.9 * cragTone + 0.5 * groveTone + 0.6 * (0.5 - bedded);\r
  float massive = sm(0.15, 0.75, habit), shatter = sm(0.2, 0.8, -habit);\r
  Substrate s;\r
  s.strataWeight = (0.3 + 0.7 * arid) * (1.0 - 0.5 * frost) * (0.25 + 0.75 * bedded) * (1.0 - 0.7 * massive);\r
  s.streakWeight = mix(0.85, 1.0, frost) * (1.0 - 0.2 * arid) * (1.0 - 0.35 * massive);\r
  s.facetWeight = mix(1.0, 0.6, frost) * (0.7 - 0.5 * massive + 0.6 * shatter);\r
  float bedRate = fp * (grade + 0.3);\r
  float fold = bed(geoRise / 170.0, seed + 26u);\r
  float thick = bed(geoRise / 300.0 + 0.9 * fold, seed + 24u) * (1.0 - sm(0.125, 0.25, bedRate / 110.0));\r
  float thin = bed(geoRise / 80.0 + 1.1 * bed(geoRise / 47.0, seed + 28u), seed + 29u) * (1.0 - sm(0.125, 0.25, bedRate / 40.0));\r
  float layered = (0.24 * thick + 0.2 * thin * (1.0 + 0.9 * fold) * (0.35 + 0.65 * sm(-0.5, 0.5, fineTone - 0.3))) * s.strataWeight * mix(0.3 + 0.5 * arid, 1.0, sm(0.25, 0.7, grade)) * mix(1.0, 0.55, sm(2.5, 6.0, fp));\r
  float gullyKeep = (1.0 - sm(14.0, 28.0, fp)) * sm(ROCK_TAN * 0.3, ROCK_TAN * 0.8, grade) * s.streakWeight;\r
  float gully = 0.0;\r
  s.rockSlope = vec2(0.0);\r
  s.rockCavity = 0.0;\r
  if (gullyKeep > 0.01) {\r
    vec3 c = chute(site.world, slope > 0.0001 ? site.surface.gradient / slope : vec2(1.0, 0.0), 110.0, 700.0, seed + 27u);\r
    gully = 0.05 * gullyKeep * c.x;\r
    s.rockSlope = c.yz * 8.8 * gullyKeep;\r
    s.rockCavity = 0.5 * gullyKeep * max(-c.x, 0.0);\r
  }\r
  vec3 plain = rock;\r
  rock = rock * (1.0 + layered + gully + 0.07 * cragTone) * (1.0 + layered * vec3(0.25, 0.0, -0.3));\r
  float scree = sm(0.3, 0.5, grade) * (1.0 - sm(0.75, 1.05, grade)) * (0.35 + 0.65 * valley) * (1.0 - 0.5 * massive);\r
  rock = mix(rock, plain * 1.06, 0.7 * scree) * (1.0 + 0.03 * ridge - 0.03 * valley);\r
  soil = mix(soil, plain * 1.06, 0.4 * sm(0.22, 0.42, grade) * (1.0 - sm(0.8, 1.2, grade)));\r
  float rockThreshold = ROCK_TAN * (0.55 + 0.45 * sm(0.3, 1.3, humid));\r
  float alpine = 1.0 - sm(2.0, 9.0, hot);\r
  float exposure = sm(rockThreshold * 0.5, rockThreshold * 1.3, grade) + 0.45 * alpine * sm(rockThreshold * 0.15, rockThreshold * 0.7, grade) + 0.35 * ridge * sm(0.35, 0.9, grade / ROCK_TAN) - 0.3 * valley;\r
  float outcrop = cover(vec2(0.75 * crag.x + 0.25 * groveTone, crag.y), exposure, 0.35);\r
  vec3 open = mix(soil, rock, outcrop);\r
\r
  vec3 grass = mix(vec3(0.60, 0.53, 0.34), vec3(0.29, 0.37, 0.16), sm(0.5, 1.4, humidNow) * sm(3.0, 12.0, now));\r
  grass = mix(grass, vec3(0.40, 0.38, 0.27), 1.0 - sm(7.0, 14.0, hot));\r
  float sunward = site.surface.gradient.y / max(slope, 0.2) * sm(0.03, 0.25, slope);\r
  float reliefTone = clamp(0.3 * groveTone + 0.2 * fineTone - 0.7 * sunward + 0.7 * valley - 0.4 * ridge + 0.5 * clamp(-30.0 * tpi, -1.0, 1.0) * (1.0 - valley) * (1.0 - ridge), -1.0, 1.0);\r
  s.herbTone = 1.0 - reliefTone * vec3(0.19, 0.07, 0.0);\r
  float herbs = sm(0.2, 0.85, humid) * sm(0.0, 7.0, hot) * (1.0 - sm(ROCK_TAN * 0.8, ROCK_TAN * 1.4, grade));\r
  s.open = mix(open, grass * s.herbTone, cover(fine.y > 0.0 ? fine : grove, herbs * (1.0 - outcrop), 0.12));\r
\r
  vec3 closed = mix(vec3(0.20, 0.28, 0.14), vec3(0.16, 0.255, 0.13), tropical);\r
  closed = mix(closed, vec3(0.15, 0.22, 0.16), boreal);\r
  closed = mix(closed, vec3(0.27, 0.29, 0.17), (1.0 - sm(1.3, 3.0, humid)) * 0.75);\r
  float highland = (1.0 - sm(10.0, 17.0, hot)) * (1.0 - sm(120.0, 1000.0, fp));\r
  float canopyDetail = clamp(0.12 * highland * crag.x * sqrt(crag.y) + 0.025 * fine.x * sqrt(fine.y), -0.18, 0.18);\r
  s.closed = closed * (1.0 - 0.18 * highland) * (1.0 + canopyDetail) * (1.0 - 0.06 * valley);\r
  float trees = sm(0.65, 2.1, humid) * sm(5.5, 13.5, hot + 0.8 * valley) * (1.0 - sm(ROCK_TAN * 0.9, ROCK_TAN * 1.6, grade)) * (1.0 - outcrop);\r
  trees = trees * (1.0 - 0.22 * ridge) + 0.14 * valley * sm(2.0, 10.0, hot) * sm(0.4, 1.2, humid) * (1.0 - outcrop);\r
  s.woods = cover(grove, clamp(trees, 0.0, 1.0), 0.65);\r
\r
  s.flats = (1.0 - sm(1.5, 6.0, site.surface.height)) * (1.0 - sm(0.05, 0.2, grade)) * (1.0 - sm(240.0, 960.0, fp)) * 0.8;\r
  float supply = 40.0 + 80.0 * sm(8.0, 22.0, temperature);\r
  float along = sm(-0.8, 0.8, 0.65 * macro.w + 0.5 * groveTone);\r
  float width = supply * (0.4 + 0.8 * along) * sm(0.15, 0.4, site.openness) * (1.0 + 0.35 * fineTone);\r
  s.beach = clamp((min(width, 20.0 * max(fp, 30.0)) - site.shore + fp) / fp, 0.0, 1.0) * (1.0 - sm(4.0, 12.0, site.surface.height)) * (1.0 - sm(0.2, 0.5, grade));\r
  float shingle = max(1.0 - sm(4.0, 14.0, hot), sm(0.04, 0.22, grade) * terrain);\r
  vec3 sediment = mix(vec3(0.80, 0.75, 0.61), vec3(0.76, 0.63, 0.43), sm(-0.2, 0.9, pv));\r
  sediment = mix(sediment, vec3(0.86, 0.84, 0.76), tropical * sm(0.0, -0.8, pv) * 0.7);\r
  sediment = mix(sediment, plain, shingle * 0.9);\r
  sediment = mix(sediment, mix(soil, plain, 0.4), sm(-0.9, -1.5, m2) * 0.85);\r
  s.sediment = mix(sediment, vec3(0.27, 0.26, 0.25), sm(1.25, 1.75, m1 + 0.35 * shingle) * 0.9);\r
  s.rise = geoRise;\r
  return s;\r
}\r
\r
// Stage 1a of LandTile::pixel: shoreline-refined site and substrate.\r
LandSiteSub landSite(vec2 world) {\r
  float fp = bakeFootprint();\r
  LandSiteSub s;\r
  s.inside = mHeightContains(world);\r
  if (!s.inside) return s;\r
  uint seed = landSeed();\r
  Surface base = hLevel(world, 0);\r
  Surface surface = tileSurface(world, base, fp);\r
  float slope = length(surface.gradient);\r
  float cell = mHeightCell();\r
  float landHeight = surface.height + (mHasCoast() ? coastOffset(world, surface.height, slope, cell, fp) : 0.0);\r
  float radius = max(300.0, cell * 2.0);\r
  float mean = 0.0;\r
  for (int i = 0; i < 4 + uLoopZero; i++) {\r
    vec2 d = i < 2 ? vec2(i == 0 ? radius : -radius, 0.0) : vec2(0.0, i == 2 ? radius : -radius);\r
    mean += tileHeight(world + d, fp);\r
  }\r
  mean *= 0.25;\r
  vec2 ring = mHasShore() ? mShore(world) : vec2(1e9, 0.0);\r
  if (!(landHeight < 12.0 && slope < 0.5)) ring = vec2(1e9, 0.0);\r
  s.base = base;\r
  s.surfaceGradient = surface.gradient;\r
  s.landHeight = landHeight;\r
  s.tpi = (base.height - mean) / (6.0 * radius);\r
  s.envTpi = (max(landHeight, 0.001) - mean) / (6.0 * radius);\r
  s.shore = landHeight > 0.0 ? min(ring.x, landHeight / max(slope, 0.0001)) : ring.x;\r
  s.openness = ring.y;\r
  s.water = max(landWaterAt(world), waterRiverCoverage(world, fp));\r
  s.sub = substrate(Site(world, base, s.tpi, max(fp, 1.0), s.shore, s.openness), temperature(), rainfall(), seed);\r
  return s;\r
}\r
`,Yt=`// Tile pass "land-site": site and substrate into the LandSiteSub words (outputs oSite0..3, RGBA32UI).\r
void main() {\r
  sitePack(landSite(bakeWorld()), oSite0, oSite1, oSite2, oSite3);\r
}\r
`,_r=Yt,Xt={name:"landSite",glsl:Zt,requires:["noise","climate","world","relief","rivers","land","pack","sitePack"],inputs:["height","shore","coast","lakeCoverage"],uniforms:()=>({})},Jt=Object.freeze(Object.defineProperty({__proto__:null,landSite:Xt,landSitePass:_r},Symbol.toStringTag,{value:"Module"})),Qt=`// land.rs stage 2b, first half: the stand stage of ForestTile::apply (forestStand), written as the ForestStand words.\r
\r
// The stand stage of ForestTile::apply under landForest's condition, a no-op stand elsewhere.\r
ForestStand landStand(vec2 world, LandGround g, LandPaint p) {\r
  if (!g.inside || uPhysicalLookKind == 1 || uLandForest.y <= 0.0 || !mHasForestField()) return standState(-1.0);\r
  Paint paint = p.paint;\r
  return forestStand(world, ForestMaterial(g.open, paint.on ? paintGuide(paint, g.open) : g.open, paint, occAt(world), g.closed, g.woods, g.flats, g.sediment, g.flr, g.beach, g.water, g.bare, g.groundGradient, g.temperature, lookPhysicalCanopy()), p.material);\r
}\r
`,eo=`// Tile pass "land-stand": the stand mean and mosaic of ForestTile::apply from the LandGround and LandPaint words (outputs oStand0..2, RGBA32UI).\r
void main() {\r
  ivec2 pixel = bakePixel();\r
  LandGround g = landUnpack(pixel);\r
  ForestStand s = landStand(bakeWorld(), g, paintUnpack(pixel, g));\r
  standPack(s, oStand0, oStand1, oStand2);\r
}\r
`,Pr=eo,ro={name:"landStand",glsl:Qt,requires:["noise","climate","relief","landUse","stand","regional","forestCommon","paint","land","forest","pack","landRead","paintRead","physicalLook","standPack"],inputs:["forest","bank","occupation","beach"],uniforms:()=>({})},no=Object.freeze(Object.defineProperty({__proto__:null,landStand:ro,landStandPass:Pr},Symbol.toStringTag,{value:"Module"})),ao=`// forest.rs occupation ByteTexture queries shared by every land stage (ForestField::occupation, ByteTexture::classes, occupation.rs tended_share).\r
// Class ids: 1 field, 2 meadow, 3 pasture, 4 orchard, 5 garden, 6 heath, 7 town, 8 building, 9 lane, 10 marsh, 11 farmstead clearing, 12 hard.\r
\r
struct Occupation {\r
  float open;\r
  float woods;\r
  float cell;\r
  int cls;\r
  bool clearing;\r
};\r
\r
// ByteTexture::classes: bilinear weights of the four nearest level-0 class bytes. Each class sums its corners with constant\r
// indices: accumulating into c[class] made an indexable temporary array, which FXC (D3D11) compiles slowly.\r
float[13] occClasses(vec2 world) {\r
  ivec4 q;\r
  vec2 f = bilinearAt(world, uOccupationRect, textureSize(uOccupation, 0).x, q);\r
  ivec4 cls = min(ivec4(uvec4(texelFetch(uOccupation, q.xy, 0).b, texelFetch(uOccupation, q.zy, 0).b, texelFetch(uOccupation, q.xw, 0).b, texelFetch(uOccupation, q.zw, 0).b)), 12);\r
  vec4 w = vec4((1.0 - f.x) * (1.0 - f.y), f.x * (1.0 - f.y), (1.0 - f.x) * f.y, f.x * f.y);\r
  return float[13](dot(w, vec4(equal(cls, ivec4(0)))), dot(w, vec4(equal(cls, ivec4(1)))), dot(w, vec4(equal(cls, ivec4(2)))), dot(w, vec4(equal(cls, ivec4(3)))), dot(w, vec4(equal(cls, ivec4(4)))), dot(w, vec4(equal(cls, ivec4(5)))), dot(w, vec4(equal(cls, ivec4(6)))), dot(w, vec4(equal(cls, ivec4(7)))), dot(w, vec4(equal(cls, ivec4(8)))), dot(w, vec4(equal(cls, ivec4(9)))), dot(w, vec4(equal(cls, ivec4(10)))), dot(w, vec4(equal(cls, ivec4(11)))), dot(w, vec4(equal(cls, ivec4(12)))));\r
}\r
\r
float tendedShare(float c[13]) {\r
  return c[1] + c[4] + c[5] + c[7] + c[8] + c[9];\r
}\r
\r
// ForestField::occupation: signed open/wood distances (m), clearing flag and the nearest class.\r
Occupation occAt(vec2 world) {\r
  vec4 g = uOccupationRect;\r
  if (!mHasOccupation() || !rectContains(g, world)) return Occupation(-1000.0, -1000.0, 0.0, 0, false);\r
  float cell = byteCell(uOccupation, g);\r
  vec4 l = mOccupationLevel(world, 0);\r
  int cls = int(texelFetch(uOccupation, min(ivec2(max((world - g.xy) / cell, 0.0)), textureSize(uOccupation, 0).x - 1), 0).b);\r
  return Occupation((l.x * 255.0 - 128.0) * cell / 16.0, (l.y * 255.0 - 128.0) * cell / 16.0, cell, cls, l.w * 255.0 <= 128.0);\r
}\r
`,to={name:"landUse",glsl:ao,requires:[],inputs:["occupation"],uniforms:()=>({})},oo=Object.freeze(Object.defineProperty({__proto__:null,landUse:to},Symbol.toStringTag,{value:"Module"})),so=`// Shared lattice noise of the physical land (land.rs quintic/gradient/noise/plane_noise/pattern/rotate, crate::forest::forest_hash).\r
// Integer hashing is uint arithmetic so it wraps exactly like the Rust u32 code.\r
\r
// uLoopZero (common.glsl) is added to every constant loop bound.\r
\r
// sampling.rs smooth: also defined for reversed edges, which GLSL smoothstep is not.\r
float sm(float a, float b, float x) {\r
  float t = clamp((x - a) / (b - a), 0.0, 1.0);\r
  return t * t * (3.0 - 2.0 * t);\r
}\r
\r
// crate::forest::forest_hash; int -> uint keeps the bit pattern like Rust \`as u32\`.\r
uint fhash(ivec3 c, uint seed) {\r
  uvec3 v = uvec3(c);\r
  uint h = v.x * 0x9e3779b9u ^ v.y * 0x85ebca6bu ^ v.z * 0xc2b2ae35u ^ seed;\r
  h = (h ^ (h >> 16)) * 0x7feb352du;\r
  h = (h ^ (h >> 15)) * 0x846ca68bu;\r
  return h ^ (h >> 16);\r
}\r
\r
float quintic(float t) {\r
  return t * t * t * (t * (t * 6.0 - 15.0) + 10.0);\r
}\r
\r
// land.rs gradient\r
vec3 hgrad(uint h) {\r
  return vec3(uvec3(h, h >> 10, h >> 20) & 1023u) / 511.5 - 1.0;\r
}\r
\r
// land.rs noise. One corner loop with a data-dependent count: every call is inlined and eight unrolled corners made D3D compile slowly.\r
// The map plane (z fraction 0) needs only the lower four corners, exactly like the Rust early return.\r
float noise3(vec3 p, uint salt) {\r
  vec3 fl = floor(p);\r
  ivec3 c = ivec3(fl);\r
  vec3 f = p - fl;\r
  vec3 u = vec3(quintic(f.x), quintic(f.y), quintic(f.z));\r
  vec4 a = vec4(0.0), b = vec4(0.0);\r
  int n = u.z == 0.0 ? 4 : 8;\r
  for (int k = 0; k < n; k++) {\r
    ivec3 o = ivec3(k & 1, (k >> 1) & 1, k >> 2);\r
    float v = dot(hgrad(fhash(c + o, salt)), f - vec3(o));\r
    int j = k & 3;\r
    vec4 m = vec4(equal(ivec4(j), ivec4(0, 1, 2, 3)));\r
    if (k < 4) a += m * v;\r
    else b += m * v;\r
  }\r
  float lo = mix(mix(a.x, a.y, u.x), mix(a.z, a.w, u.x), u.y);\r
  if (u.z == 0.0) return lo * 5.25;\r
  return mix(lo, mix(mix(b.x, b.y, u.x), mix(b.z, b.w, u.x), u.y), u.z) * 5.25;\r
}\r
\r
// land.rs plane_noise: value and analytic gradient of noise3 on z = 0.\r
vec3 planeNoise(vec2 p, uint salt) {\r
  vec2 fl = floor(p);\r
  ivec2 c = ivec2(fl);\r
  vec2 f = p - fl;\r
  vec2 g0 = hgrad(fhash(ivec3(c, 0), salt)).xy, g1 = hgrad(fhash(ivec3(c + ivec2(1, 0), 0), salt)).xy;\r
  vec2 g2 = hgrad(fhash(ivec3(c + ivec2(0, 1), 0), salt)).xy, g3 = hgrad(fhash(ivec3(c + 1, 0), salt)).xy;\r
  float a = dot(g0, f), b = dot(g1, f - vec2(1, 0)), d = dot(g2, f - vec2(0, 1)), e = dot(g3, f - 1.0);\r
  vec2 u = vec2(quintic(f.x), quintic(f.y));\r
  vec2 du = 30.0 * f * f * (f * (f - 2.0) + 1.0);\r
  float k = a - b - d + e;\r
  vec2 g = g0 + (g1 - g0) * u.x + (g2 - g0) * u.y + (g0 - g1 - g2 + g3) * u.x * u.y;\r
  return vec3(a + (b - a) * u.x + (d - a) * u.y + k * u.x * u.y, g + du * vec2(b - a + k * u.y, d - a + k * u.x)) * 5.25;\r
}\r
\r
// land.rs pattern: footprint-faded 2D noise.\r
float pattern(vec2 w, float scale, float fp, uint salt) {\r
  float keep = 1.0 - sm(scale * 0.12, scale * 0.3, fp);\r
  if (keep == 0.0) return 0.0;\r
  return noise3(vec3(w / scale, 0.0), salt) * keep;\r
}\r
\r
// land.rs rotate by (cos, sin).\r
vec2 rot(vec2 p, vec2 cs) {\r
  return vec2(cs.x * p.x - cs.y * p.y, cs.y * p.x + cs.x * p.y);\r
}\r
\r
// fbm Pattern as (value, variance).\r
vec2 fbm(vec3 p, float scale, int octaves, float fp, uint salt) {\r
  float value = 0.0, kept = 0.0, total = 0.0, a = 1.0;\r
  for (int i = 0; i < octaves + uLoopZero; i++) {\r
    total += a * a;\r
    if (fp < scale * 0.25) {\r
      float fade = 1.0 - sm(scale * 0.125, scale * 0.25, fp);\r
      value += a * fade * noise3(p / scale, salt + uint(i) * 0x9e37u);\r
      kept += a * fade * a * fade;\r
    }\r
    a *= 0.5;\r
    scale *= 0.5;\r
  }\r
  if (kept > 0.0) value /= sqrt(kept);\r
  return vec2(value, kept / total);\r
}\r
\r
float tone(vec2 p) {\r
  return p.x * sqrt(p.y);\r
}\r
\r
float cover(vec2 p, float fraction, float sharpness) {\r
  float c = clamp(fraction, 0.0, 1.0);\r
  return c + clamp(sharpness, 0.0, 1.0) * c * (1.0 - c) * p.x / sqrt(1.0 + p.x * p.x) * sqrt(p.y);\r
}\r
\r
float bed(float z, uint salt) {\r
  float f = floor(z);\r
  int i = int(f);\r
  float a = float(fhash(ivec3(i, 0, 0), salt) & 1023u), b = float(fhash(ivec3(i + 1, 0, 0), salt) & 1023u);\r
  return (a + (b - a) * sm(0.3, 0.7, z - f)) / 1023.0 - 0.5;\r
}\r
\r
vec3 chute(vec2 world, vec2 fall, float across, float along, uint salt) {\r
  float turn = atan(fall.y, fall.x) * 5.0929582 + 16.0;\r
  float sector = floor(turn);\r
  float w = sm(0.0, 1.0, turn - sector);\r
  vec3 o[2];\r
  for (int i = 0; i < 2 + uLoopZero; i++) {\r
    uint j = (uint(sector) + uint(i)) & 15u;\r
    float angle = float(j) * 0.19634954;\r
    vec2 side = vec2(-sin(angle), cos(angle)), dir = vec2(cos(angle), sin(angle));\r
    vec3 n = planeNoise(vec2(dot(world, side) / across, dot(world, dir) / along), salt + j * 0x9e37u);\r
    o[i] = vec3(n.x, side * n.y / across + dir * n.z / along);\r
  }\r
  return mix(o[0], o[1], w) / sqrt(1.0 - 2.0 * w * (1.0 - w));\r
}\r
\r
vec3 toLinear(vec3 c) {\r
  return pow(max(c, 0.0), vec3(2.2));\r
}\r
\r
vec3 toDisplay(vec3 c) {\r
  return pow(max(c, 0.0), vec3(1.0 / 2.2));\r
}\r
`,io={name:"noise",glsl:so,requires:[],inputs:[],uniforms:()=>({uLoopZero:0})},lo=Object.freeze(Object.defineProperty({__proto__:null,noise:io},Symbol.toStringTag,{value:"Module"})),co=`// occupation.rs (land-use paint from terrainMaterialOccupation.ts) and the occupation ByteTexture queries of forest.rs\r
// (ForestField::occupation, ByteTexture::classes). Class ids: 1 field, 2 meadow, 3 pasture, 4 orchard, 5 garden,\r
// 6 heath, 7 town, 8 building, 9 lane, 10 marsh, 11 farmstead clearing, 12 hard.\r
\r
void paintApply(Paint p, OccSite s, inout Material m) {\r
  if (p.opacity <= 0.0 && p.extraSnow <= 0.0) return;\r
  m.albedo = toDisplay(paintAlbedo(p, toLinear(m.albedo), s.floor));\r
  m.roughness = mix(m.roughness, p.roughness, p.opacity);\r
  vec3 normal = mix(m.normal, normalize(vec3(-s.gradient, 1.0)), p.opacity * p.marsh * 0.6);\r
  m.normal = normalize(vec3(normal.xy - p.fieldSlope * p.opacity * p.fieldShare, normal.z));\r
}\r
\r
vec3 grassClass(OccSite s, float green, vec3 bare, bool grazed, float broad, float mid) {\r
  float ragged = 0.12 + 0.05 * s.footprint;\r
  float community = (1.0 - sm(4.0, 14.0, s.footprint)) * (sm(-ragged, ragged, broad + 0.6 * mid) - 0.5);\r
  vec3 color = mix(mix(vec3(0.36, 0.38, 0.24), vec3(0.30, 0.42, 0.21), green), mix(vec3(0.40, 0.37, 0.25), vec3(0.40, 0.43, 0.24), green), 0.5 + community);\r
  if (grazed) {\r
    color = mix(color, mix(vec3(0.42, 0.39, 0.28), vec3(0.42, 0.44, 0.27), green), 0.45) * (1.0 + 0.03 * community);\r
  } else {\r
    float keep = 1.0 - sm(0.8, 2.2, s.footprint);\r
    if (keep > 0.0) color *= 1.0 + keep * 0.03 * cos(dot(s.world, vec2(0.31, 0.95)) * 1.05 + 2.0 * broad);\r
  }\r
  return mix(bare, color, 0.62) * (1.0 + 0.035 * community);\r
}\r
\r
vec3 heathClass(OccSite s, float green, vec3 bare, float broad, float mid) {\r
  uint salt = s.seed + 1039u;\r
  float t = clamp(0.5 + 0.8 * broad + 0.5 * mid, 0.0, 1.0);\r
  vec3 gorse = mix(vec3(0.28, 0.30, 0.20), vec3(0.25, 0.32, 0.18), green);\r
  vec3 ground = mix(bare, mix(mix(vec3(0.40, 0.33, 0.23), vec3(0.34, 0.37, 0.21), green), gorse, sm(0.35, 0.75, t)), 0.5);\r
  if (s.footprint < 0.8 && t > 0.4) {\r
    vec2 cell = s.world / 3.8 + vec2(mid, broad);\r
    uint h = fhash(ivec3(floor(cell), 0), salt + 2u);\r
    vec2 d = cell - floor(cell) - 0.5 - 0.34 * (vec2(h & 255u, (h >> 8) & 255u) / 255.0 - 0.5);\r
    float size = 0.14 + 0.08 * float((h >> 16) & 255u) / 255.0;\r
    vec2 a = d / vec2(size, 0.72 * size);\r
    vec2 b = (d - vec2(0.6, -0.3) * size) / (vec2(0.67, 0.8) * size);\r
    float tuft = max(1.0 - min(dot(a, a), dot(b, b)), 0.0);\r
    float seen = (1.0 - sm(0.18, 0.8, s.footprint)) * sm(0.4, 0.68, t);\r
    ground = mix(ground, gorse * (0.72 + 0.55 * tuft - 0.18 * a.y), seen * sm(0.0, 0.45, tuft));\r
  }\r
  return ground;\r
}\r
\r
// marsh: colour in rgb, roughness in a.\r
vec4 marshClass(OccSite s, vec3 bare, float broad, float mid, float tussockRaw) {\r
  float fp = s.footprint;\r
  float keep = 1.0 - sm(0.6, 1.8, fp);\r
  float seen = 1.0 - sm(5.0, 12.0, fp);\r
  float ragged = clamp(0.06 * fp, 0.04, 0.5);\r
  float tussock = tussockRaw * keep;\r
  float channel = broad - 0.3 * mid;\r
  float thread = exp2(-1100.0 / max(fp * fp, 1.0) * channel * channel) * (1.0 - sm(2.5, 6.0, fp));\r
  float pool = mix(0.33, max(sm(0.47 - ragged, 0.47 + ragged, broad + 0.45 * mid + 0.1 * tussock), 0.85 * thread), seen);\r
  float sedge = mix(0.5, sm(-ragged, ragged, mid - 0.4 * broad + 0.3 * tussock), seen);\r
  vec3 rush = mix(vec3(0.30, 0.34, 0.20), vec3(0.38, 0.36, 0.22), sedge) * (1.0 + 0.09 * (sm(0.1, 0.4, tussock) - 0.4 * keep));\r
  return vec4(mix(mix(bare, rush, 0.6), vec3(0.24, 0.29, 0.26), pool * 0.55), mix(0.78, 0.16, pool));\r
}\r
\r
float luma(vec3 c) {\r
  return dot(c, vec3(0.2126, 0.7152, 0.0722));\r
}\r
\r
vec3 townClass(OccSite s, float green, vec3 bare, float mid, float fineRaw) {\r
  float keep = 1.0 - sm(1.0, 3.0, s.footprint);\r
  float fine = fineRaw * keep;\r
  vec3 earth = mix(mix(winterCrop(0.3), mix(vec3(0.55, 0.49, 0.36), vec3(0.58, 0.51, 0.32), (0.3 - 0.18) / 0.18), green), vec3(0.56, 0.50, 0.38), 0.25);\r
  vec3 soil = vec3(bare.x, min(bare.y, mix(bare.x, bare.z, 0.35)), bare.z);\r
  earth = mix(earth, soil * (luma(earth) / max(luma(soil), 0.001)), 0.4) * (1.0 + 0.08 * fine);\r
  vec3 yard = mix(earth, mix(vec3(0.45, 0.42, 0.30), vec3(0.41, 0.44, 0.28), green), 0.6 * sm(-0.1, 0.5, mid + 0.3 * fine));\r
  return yard * mix(1.0, luma(bare) / max(luma(yard), 0.001), 0.24);\r
}\r
\r
// Every surface noise of occupation.rs paint from one noise3 call site (each surf() call was an inlined noise copy for FXC):\r
// nw = the two scales of wild-ground wander (43 ws, salts +0/+1 and 13 ws, +2/+3); then the palettes of grass (120, 34 m),\r
// heath (58, 15), marsh (41, 13, 2.1) and town (19, 5.3). Tussock and town grain are unfaded here; their classes apply the keep.\r
void paintNoise(OccSite s, float ws, out vec4 nw, out vec4 na, out vec4 nb, out float nc) {\r
  const vec2 P[9] = vec2[9](vec2(120.0, 1013.0), vec2(34.0, 1014.0), vec2(58.0, 1039.0), vec2(15.0, 1040.0), vec2(41.0, 1061.0), vec2(13.0, 1062.0), vec2(2.1, 1063.0), vec2(19.0, 1103.0), vec2(5.3, 1104.0));\r
  nw = na = nb = vec4(0.0);\r
  nc = 0.0;\r
  for (int k = 0; k < 13 + uLoopZero; k++) {\r
    int j = max(k - 4, 0);\r
    vec2 p = k < 4 ? vec2((k < 2 ? 43.0 : 13.0) * ws, float(1091 + k)) : P[j];\r
    float v = surf(s.world, p.x, s.seed + uint(p.y));\r
    nw += vec4(equal(ivec4(k), ivec4(0, 1, 2, 3))) * v;\r
    na += vec4(equal(ivec4(k), ivec4(4, 5, 6, 7))) * v;\r
    nb += vec4(equal(ivec4(k), ivec4(8, 9, 10, 11))) * v;\r
    nc += k == 12 ? v : 0.0;\r
  }\r
}\r
\r
// class_material: colour in rgb, roughness in a.\r
vec4 classMaterial(int cls, OccSite s, float green, vec3 bare, float dry, vec4 na, vec4 nb, float nc) {\r
  vec4 c;\r
  if (cls == 1) c = vec4(mix(mix(vec3(0.39, 0.32, 0.19), vec3(0.38, 0.43, 0.20), green), bare, 0.34), 0.9);\r
  else if (cls == 2 || cls == 3) c = vec4(grassClass(s, green, bare, cls == 3, na.x, na.y), cls == 3 ? 0.87 : 0.84);\r
  else if (cls == 4) c = vec4(mix(bare, mix(vec3(0.45, 0.43, 0.27), vec3(0.42, 0.50, 0.27), green), 0.85), 0.87);\r
  else if (cls == 5) c = vec4(mix(bare, mix(vec3(0.39, 0.35, 0.25), vec3(0.33, 0.40, 0.24), green), 0.75), 0.86);\r
  else if (cls == 6) c = vec4(heathClass(s, green, bare, na.z, na.w), 0.9);\r
  else if (cls == 10) c = marshClass(s, bare, nb.x, nb.y, nb.z);\r
  else if (cls == 7) c = vec4(townClass(s, green, bare, nb.w, nc), 0.9);\r
  else c = vec4(mix(bare, vec3(0.45, 0.40, 0.31), 0.55), 0.91);\r
  if (cls == 1) c.rgb = mix(c.rgb, fieldDry(0.32, green, bare), dry);\r
  else if (cls == 2) c.rgb = mix(c.rgb, mix(bare, vec3(0.33, 0.40, 0.21) * (0.8 + 0.4 * green), 0.3), dry);\r
  else if (cls == 3 || cls == 6) c.rgb = mix(c.rgb, bare, dry);\r
  else if (cls == 4 || cls == 5) c.rgb = mix(c.rgb, mix(bare, vec3(0.55, 0.47, 0.30), 0.55), 0.45 * dry);\r
  return c;\r
}\r
\r
void addClass(inout vec3 target, inout float roughness, float weight, vec4 c, vec3 micro) {\r
  target += weight * clamp(c.rgb * micro, 0.0, 1.0);\r
  roughness += weight * c.a;\r
}\r
\r
// occupation.rs paint; \`on\` is false where Rust returns None.\r
Paint occPaint(vec2 signedDistances, OccSite site, vec3 open, Holding hold) {\r
  Paint none;\r
  none.on = false;\r
  float distance = min(signedDistances.x, -signedDistances.y);\r
  if (distance <= 0.0) return none;\r
  vec2 world = site.world;\r
  float fp = site.footprint;\r
  float dry = (1.0 - sm(0.8, 2.0, site.humidity)) * (1.0 - site.wet);\r
  float green = 0.5 - 0.5 * cos(site.date * 6.2831855);\r
  vec3 micro = clamp(site.micro, 0.35, 1.65);\r
  vec3 bare = open / micro;\r
  float cell = byteCell(uOccupation, uOccupationRect);\r
  float ws = max(cell / 24.0, 1.0);\r
  vec4 nw, na, nb;\r
  float nc;\r
  paintNoise(site, ws, nw, na, nb, nc);\r
  vec2 broad = nw.xy;\r
  // Plots keep their surveyed edges. Only the wild colour lookup wanders.\r
  float w[13] = occClasses(world);\r
  float hard = w[0] + w[8] + w[12];\r
  bool detail = mHasLandDetail() && rectContains(uLandDetailRect, world);\r
  float detailed = w[1] + w[4] + w[5];\r
  if (detail && detailed > 0.0 && w[7] + w[8] < 0.001) {\r
    float share = holdingCoverage(world, edgeDistance(world), fp);\r
    float rest = 1.0 - detailed;\r
    float other = rest > 0.001 ? (1.0 - share) / rest : 0.0;\r
    hard *= other;\r
    w[9] *= other;\r
    float k = share / detailed;\r
    w[1] *= k;\r
    w[4] *= k;\r
    w[5] *= k;\r
  }\r
  float tended = w[1] + w[4] + w[5] + w[7] + w[9];\r
  float wild = max(1.0 - tended - hard, 0.0);\r
  float covered = tended + wild;\r
  if (covered <= 0.0) return none;\r
  if (wild > 0.001) {\r
    vec2 wandered = world + (broad * 16.0 + nw.zw * 6.0) * ws;\r
    float ww[13] = occClasses(wandered);\r
    w[2] = wild * max(1.0 - ww[3] - ww[6] - ww[10], 0.0);\r
    w[3] = wild * ww[3];\r
    w[6] = wild * ww[6];\r
    w[10] = wild * ww[10];\r
  } else {\r
    w[2] = w[3] = w[6] = w[10] = 0.0;\r
  }\r
  vec3 target = vec3(0.0);\r
  float roughness = 0.0;\r
  bool field = false;\r
  // Rust's class order with constant class ids, one call each: FXC folds every classMaterial copy to its own branch.\r
  // A loop over the classes indexed the weights and branches dynamically and cost about 11 s of D3D11 compile.\r
  float k = w[1] / covered;\r
  if (k > 0.0) {\r
    vec4 c;\r
    if (detail) {\r
      c = vec4(hold.color, hold.roughness);\r
      field = true;\r
    } else {\r
      c = classMaterial(1, site, green, bare, dry, na, nb, nc);\r
    }\r
    addClass(target, roughness, k, c, micro);\r
  }\r
  k = w[4] / covered;\r
  if (k > 0.0) addClass(target, roughness, k, classMaterial(4, site, green, bare, dry, na, nb, nc), micro);\r
  k = w[5] / covered;\r
  if (k > 0.0) addClass(target, roughness, k, classMaterial(5, site, green, bare, dry, na, nb, nc), micro);\r
  k = w[7] / covered;\r
  if (k > 0.0) addClass(target, roughness, k, classMaterial(7, site, green, bare, dry, na, nb, nc), micro);\r
  k = w[9] / covered;\r
  if (k > 0.0) addClass(target, roughness, k, classMaterial(9, site, green, bare, dry, na, nb, nc), micro);\r
  k = w[2] / covered;\r
  if (k > 0.0) addClass(target, roughness, k, classMaterial(2, site, green, bare, dry, na, nb, nc), micro);\r
  k = w[3] / covered;\r
  if (k > 0.0) addClass(target, roughness, k, classMaterial(3, site, green, bare, dry, na, nb, nc), micro);\r
  k = w[6] / covered;\r
  if (k > 0.0) addClass(target, roughness, k, classMaterial(6, site, green, bare, dry, na, nb, nc), micro);\r
  k = w[10] / covered;\r
  if (k > 0.0) addClass(target, roughness, k, classMaterial(10, site, green, bare, dry, na, nb, nc), micro);\r
  float fieldShare = field ? w[1] : 0.0;\r
  float edgeWidth = fieldShare > 0.5 * covered ? max(fp, min(cell * 0.6, 12.0)) : max(fp * 2.0, min(cell * 3.0, 45.0));\r
  float width = min(edgeWidth * (1.0 + 1.5 * dry), cell * 6.0);\r
  float snow = site.snow;\r
  float paintSnow = snow;\r
  if (field && hold.hasCrop && snow >= 0.0 && snow < 1.0) {\r
    float h = 0.5 + 0.5 * sin(hold.crop * 211.0 + 0.7);\r
    float limit = 1.0 - sm(0.0, max(fp * 0.8, 1.5), hold.edge);\r
    float own = clamp(snow + (h - 0.5) * 2.8 * snow * (1.0 - snow), 0.0, 1.0) * (1.0 - 0.3 * limit);\r
    paintSnow = mix(snow, own, fieldShare / covered);\r
  }\r
  float wildDry = 0.3 * (w[2] + w[10]) + w[3] + w[6];\r
  float opacity = sm(0.0, width, distance) * (1.0 - dry * wildDry / covered) * (1.0 - paintSnow) * covered;\r
  return Paint(true, target, roughness, opacity, max(paintSnow - snow, 0.0) * covered, fieldShare, field ? hold.slope : vec2(0.0), w[10], clamp(2.0 * w[4] - 1.0, 0.0, 1.0), w[6]);\r
}\r
`,po={name:"occupation",glsl:co,requires:["noise","landUse","paint","crops"],inputs:["occupation","landDetail"],uniforms:()=>({})},fo=Object.freeze(Object.defineProperty({__proto__:null,occupation:po},Symbol.toStringTag,{value:"Module"})),uo=`// Word packing for the RGBA32UI pass intermediates. GLSL ES 3.00 has packHalf2x16 but no packUnorm4x8.\r
\r
uint pk4(vec4 v) {\r
  uvec4 b = uvec4(floor(clamp(v, 0.0, 1.0) * 255.0 + 0.5));\r
  return b.x | b.y << 8 | b.z << 16 | b.w << 24;\r
}\r
\r
vec4 upk4(uint w) {\r
  return vec4(uvec4(w, w >> 8, w >> 16, w >> 24) & 255u) / 255.0;\r
}\r
`,ho={name:"pack",glsl:uo,requires:[],inputs:[],uniforms:()=>({})},mo=Object.freeze(Object.defineProperty({__proto__:null,pack:ho},Symbol.toStringTag,{value:"Module"})),vo=`// occupation.rs Paint as the forest stage reads it (guide, apply_albedo), and the paint-pass result.\r
\r
struct Paint {\r
  bool on;\r
  vec3 target;\r
  float roughness;\r
  float opacity;\r
  float extraSnow;\r
  float fieldShare;\r
  vec2 fieldSlope;\r
  float marsh;\r
  float orchard;\r
  float heath;\r
};\r
\r
vec3 paintGuide(Paint p, vec3 open) {\r
  return mix(mix(open, p.target, p.opacity), vec3(0.88, 0.91, 0.91), p.extraSnow);\r
}\r
\r
vec3 paintAlbedo(Paint p, vec3 albedo, float flr) {\r
  // Floor modulation belongs in linear light so shadows preserve the crop palette.\r
  return mix(mix(albedo, toLinear(p.target) * flr, p.opacity), toLinear(vec3(0.88, 0.91, 0.91)) * flr, p.extraSnow);\r
}\r
\r
// The paint pass result: the material after occupation paint and regional forest, and the paint the forest stage blends with.\r
struct LandPaint {\r
  Material material;\r
  Paint paint;\r
};\r
`,wo={name:"paint",glsl:vo,requires:["noise"],inputs:[],uniforms:()=>({})},go=Object.freeze(Object.defineProperty({__proto__:null,paint:wo},Symbol.toStringTag,{value:"Module"})),bo=`// The packed LandPaint intermediate: two RGBA32UI words written by land-paint and read by land-cover (samplers uPaint0..1).\r
// Material height and snow are unchanged by paint and come from the LandGround words.\r
\r
void paintPack(LandPaint p, out uvec4 w0, out uvec4 w1) {\r
  Material m = p.material;\r
  w0 = uvec4(packHalf2x16(m.albedo.xy), packHalf2x16(vec2(m.albedo.z, m.normal.x)), packHalf2x16(vec2(m.normal.y, 0.0)), pk4(vec4(m.roughness, p.paint.opacity, p.paint.extraSnow, p.paint.orchard)));\r
  w1 = uvec4(packHalf2x16(p.paint.target.xy), packHalf2x16(vec2(p.paint.target.z, p.paint.on ? 1.0 : 0.0)), packHalf2x16(vec2(p.paint.heath, 0.0)), 0u);\r
}\r
`,xo={name:"paintPack",glsl:bo,requires:["paint","land","pack"],inputs:[],uniforms:()=>({})},ko=Object.freeze(Object.defineProperty({__proto__:null,paintPack:xo},Symbol.toStringTag,{value:"Module"})),yo=`// Reads the LandPaint words for land-cover (samplers uPaint0..1).\r
\r
LandPaint paintUnpack(ivec2 pixel, LandGround g) {\r
  uvec4 w0 = texelFetch(uPaint0, pixel, 0), w1 = texelFetch(uPaint1, pixel, 0);\r
  LandPaint p;\r
  vec2 a = unpackHalf2x16(w0.x), b = unpackHalf2x16(w0.y), n = vec2(b.y, unpackHalf2x16(w0.z).x), t = unpackHalf2x16(w1.y);\r
  vec4 r = upk4(w0.w);\r
  p.material = materialDefault();\r
  p.material.albedo = vec3(a, b.x);\r
  p.material.normal = vec3(n, sqrt(max(1.0 - dot(n, n), 0.0)));\r
  p.material.height = g.height;\r
  p.material.snow = g.landHeight > 0.0 ? g.snow : 0.0;\r
  p.material.roughness = r.x;\r
  p.paint.on = t.y > 0.5;\r
  p.paint.target = vec3(unpackHalf2x16(w1.x), t.x);\r
  p.paint.opacity = r.y;\r
  p.paint.extraSnow = r.z;\r
  p.paint.orchard = r.w;\r
  p.paint.heath = unpackHalf2x16(w1.z).x;\r
  return p;\r
}\r
`,So={name:"paintRead",glsl:yo,requires:["paint","land","pack"],inputs:[],uniforms:()=>({})},_o=Object.freeze(Object.defineProperty({__proto__:null,paintRead:So},Symbol.toStringTag,{value:"Module"})),Po=`// Painted map helpers shared by its passes: painted_map.rs pigments, water wash and crown laying, tree_brushes.rs brush choice\r
// (Flora::pick) and atlas sampling (Atlas::level / Atlas::sample). Rust's mix / mix_color are a + (b - a) t: prmix / rmix.\r
uniform vec3 uPaintGrass, uPaintMoss, uPaintDryGrass, uPaintStone, uPaintTown, uPaintSand, uPaintSeaDeep, uPaintSeaMiddle, uPaintSeaShallow;\r
uniform vec3 uPaintWaterLine, uPaintFieldInk, uPaintOrchard, uPaintWood, uPaintCrownInk, uPaintCrownMean;\r
uniform vec3 uPaintCrops[4];\r
uniform vec3 uPaintCrowns[4];\r
uniform vec4 uPaintShape; // grain, beach width, shelf width, crown spacing\r
uniform vec4 uPaintRows; // row spacing, sea lines, forest (0/1), summer\r
uniform vec4 uPaintFlora; // flowering, bare family id, blossom family id, water visible\r
uniform vec4 uPaintBiomesA; // Flora cumulative biome edges 0..3\r
uniform vec3 uPaintBiomesB; // edges 4..6\r
uniform vec2 uPaintSeed; // u32 as two 16-bit halves\r
uniform bool uPaintModelledTrees;\r
uniform vec3 uPaintHerb; // the season's herb colour over its summer colour (climate.ts)\r
uniform highp sampler2D uPaintedAtlas;\r
uniform highp sampler2D uPaintedFlora;\r
\r
const float PAINT_SHADOW = 0.66;\r
// Painted snow: a warm paper white, never blue.\r
const vec3 PAINT_SNOW = vec3(0.925, 0.93, 0.915);\r
const vec2 PAINT_SHADE_SIDE = vec2(0.6, 0.8) * 0.8; // SHADE_SIDE * SHADOW_REACH\r
const int PAINT_FAMILY_ROW = 70;\r
\r
uint paintSeed() {\r
  return uint(uPaintSeed.x) | (uint(uPaintSeed.y) << 16);\r
}\r
\r
vec3 prmix(vec3 a, vec3 b, float t) {\r
  return a + (b - a) * t;\r
}\r
\r
// Rust f32::round: half away from zero.\r
float pround(float x) {\r
  return sign(x) * floor(abs(x) + 0.5);\r
}\r
\r
// painted_map.rs wash: smoothstep value noise over forest_hash gradients.\r
float paintWash(vec2 p, uint seed) {\r
  vec2 a = floor(p), u = p - a;\r
  u = u * u * (3.0 - 2.0 * u);\r
  ivec2 c = ivec2(a);\r
  float h00 = float(fhash(ivec3(c, 0), seed) & 1023u) / 511.5 - 1.0, h10 = float(fhash(ivec3(c + ivec2(1, 0), 0), seed) & 1023u) / 511.5 - 1.0;\r
  float h01 = float(fhash(ivec3(c + ivec2(0, 1), 0), seed) & 1023u) / 511.5 - 1.0, h11 = float(fhash(ivec3(c + 1, 0), seed) & 1023u) / 511.5 - 1.0;\r
  return rmix(rmix(h00, h10, u.x), rmix(h01, h11, u.x), u.y);\r
}\r
\r
// Painter::pigment, its lattice turned by an angle of its salt: unturned, the mottle, bloom and grain lattices all lined up\r
// with the map axes and the wash read as a regular grid.\r
float paintPigment(vec2 at, vec2 size, uint salt, float fp) {\r
  float fade = 1.0 - sm(0.22, 0.64, fp / min(size.x, size.y));\r
  if (fade == 0.0) return 0.0;\r
  float turn = float((salt * 0x9e3779b9u) >> 24) * 0.0245437;\r
  return paintWash(rot(at, vec2(cos(turn), sin(turn))) / size, paintSeed() + salt) * fade;\r
}\r
\r
// The three ground pigment noises of a pixel (Painter::pigment at the mottle, bloom and grain scales; painted.params.ts).\r
float paintBloom(vec2 at, float fp) {\r
  return paintPigment(at, vec2(uPaintedPigment_bloomWavelength), uPaintedPigment_bloomSalt, fp);\r
}\r
\r
// The mottle in coordinates warped by the bloom, so its patches meander instead of repeating as round blots.\r
float paintMottle(vec2 at, float bloom, float fp) {\r
  return paintPigment(at + vec2(0.7, -0.45) * (0.5 * uPaintedPigment_mottleWavelength * bloom), vec2(uPaintedPigment_mottleWavelength), uPaintedPigment_mottleSalt, fp);\r
}\r
\r
float paintGrain(vec2 at, float fp) {\r
  return paintPigment(at, vec2(uPaintedPigment_grainWavelength), uPaintedPigment_grainSalt, fp);\r
}\r
\r
float paintLine(float distance, float width, float aa) {\r
  return (1.0 - sm(max(width - aa, 0.0), width + aa, abs(distance))) * min(width / aa, 1.0);\r
}\r
\r
// Painter::water_wash: sea and freshwater pigment by distance from the shore, with footprint-filtered contour lines.\r
vec3 paintWaterWash(vec2 at, float distance, float shelf, float fp) {\r
  uint seed = paintSeed();\r
  float scale = min(shelf / uPaintShape.z, 1.0);\r
  float broad = pattern(at, uPaintedWash_broadWavelength * scale, fp, seed + uPaintedWash_broadSalt), bloom = pattern(at, uPaintedWash_bloomWavelength * scale, fp, seed + uPaintedWash_bloomSalt);\r
  float pigment = pattern(at, uPaintedWash_pigmentWavelength * scale, fp, seed + uPaintedWash_pigmentSalt);\r
  float shallow = sm(0.0, shelf * 0.96, distance + 22.0 * scale * bloom);\r
  float deep = sm(shelf * 0.52, shelf * 4.1, distance + scale * (84.0 * broad + 23.0 * bloom));\r
  // Broad soft washes carry the variation; the fine pigment stays faint so open water reads calm, not speckled.\r
  vec3 wash = prmix(prmix(uPaintSeaShallow, uPaintSeaMiddle, shallow), uPaintSeaDeep, deep) + (0.042 * broad + 0.02 * bloom + (0.003 + 0.25 * uPaintShape.x) * pigment);\r
  float aa = max(0.66 * fp, 0.5 * scale), stroke = sqrt(scale), ink = 0.0;\r
  for (int k = 0; k < 4 + uLoopZero; k++) {\r
    // The offshore lines wander with the washes and thin out in places, as a hand keeps them only roughly parallel.\r
    float wander = float(k) * scale * (7.0 * broad + 3.5 * bloom);\r
    float edge = (k == 0 ? 4.0 * stroke : shelf * (k == 1 ? 0.24 : k == 2 ? 0.55 : 1.03)) + wander;\r
    float width = stroke * (k == 0 ? 1.8 : k == 1 ? 1.55 : k == 2 ? 1.4 : 1.25) * (k == 0 ? 1.0 : 0.75 + 0.5 * sm(-0.4, 0.4, bloom + 0.5 * broad));\r
    ink += (k == 0 ? 0.72 : k == 1 ? 0.52 : k == 2 ? 0.43 : 0.36) * paintLine(distance - edge, max(width, aa * 0.25), aa);\r
  }\r
  return prmix(wash, uPaintWaterLine, min(ink * uPaintRows.y, 1.0));\r
}\r
\r
// forest.rs ByteTexture::edge through holding_edge: signed holding-edge distance, or 1e9 where the raster says no edge is near.\r
float paintHoldingEdge(vec2 at) {\r
  if (!mHasOccupation() || !mHasLandDetail() || !rectContains(uLandDetailRect, at)) return 1e9;\r
  float edge = mLandDetailLevel(at, 0).a;\r
  return edge > 0.0 && edge < 1.0 ? (2.0 * edge - 1.0) * max(2.5 * byteCell(uLandDetail, uLandDetailRect), 6.0) : 1e9;\r
}\r
\r
struct Brush {\r
  int index;\r
  vec2 turn;\r
  bool mirror;\r
  float scale;\r
  vec3 tint;\r
};\r
\r
float paintFraction(uint bits, int shift) {\r
  return float((bits >> shift) & 255u) / 256.0;\r
}\r
\r
// tree_brushes.rs Flora::pick. setting: 0 woods, 1 scrub, 2 marsh, 3 orchard, 4 hedge.\r
Brush paintPick(int setting, float needle, float leaf, uint hash) {\r
  uint more = fhash(ivec3(int(hash), 7, 0), 0x7ee5u);\r
  float f = paintFraction(hash, 0);\r
  int b = min(int(dot(step(uPaintBiomesA, vec4(f)), vec4(1.0)) + dot(step(uPaintBiomesB, vec3(f)), vec3(1.0))), 6);\r
  int row = (b * 5 + setting) * 2 + (setting == 0 && paintFraction(hash, 8) < needle ? 1 : 0);\r
  vec2 head = texelFetch(uPaintedFlora, ivec2(4, row), 0).xy;\r
  int count = int(head.x);\r
  float choice = paintFraction(hash, 16) * head.y;\r
  int family = int(texelFetch(uPaintedFlora, ivec2(count - 1, row), 0).x);\r
  for (int k = 0; k < 4 + uLoopZero; k++) {\r
    if (k >= count) break;\r
    vec2 entry = texelFetch(uPaintedFlora, ivec2(k, row), 0).xy;\r
    if (choice < entry.y) {\r
      family = int(entry.x);\r
      break;\r
    }\r
    choice -= entry.y;\r
  }\r
  if (texelFetch(uPaintedFlora, ivec2(0, PAINT_FAMILY_ROW + family), 0).w > 0.0 && (b == 0 || b == 1 || b == 3)) {\r
    if (paintFraction(hash, 24) >= leaf) family = int(uPaintFlora.y);\r
    else if (setting == 3 && b == 0 && paintFraction(more, 24) < uPaintFlora.x) family = int(uPaintFlora.z);\r
  }\r
  vec4 data = texelFetch(uPaintedFlora, ivec2(0, PAINT_FAMILY_ROW + family), 0);\r
  float angle = (paintFraction(more, 8) - 0.5) * 0.6;\r
  return Brush(int(data.x) + int(more % uint(data.y)), vec2(cos(angle), sin(angle)), (more & 65536u) != 0u, data.z, texelFetch(uPaintedFlora, ivec2(1, PAINT_FAMILY_ROW + family), 0).rgb);\r
}\r
\r
// Atlas::level: the level whose cell fits the crown's pixel size.\r
int paintLevel(Brush brush, float radius, float fp) {\r
  return clamp(int(max(pround(log2(radius / (fp * brush.scale) / 4.0)), 0.0)), 0, 4);\r
}\r
\r
// Atlas::sample: (shade, ink, 0, coverage) of a brush at crown-local coordinates, bilinear within its cell.\r
vec4 paintAtlas(int level, Brush brush, vec2 local) {\r
  vec2 turned = vec2(local.x * brush.turn.x + local.y * brush.turn.y, local.y * brush.turn.x - local.x * brush.turn.y);\r
  vec2 uv = 0.5 + (brush.mirror ? turned.yx : turned) * brush.scale;\r
  if (any(lessThan(uv, vec2(0.0))) || any(greaterThanEqual(uv, vec2(1.0)))) return vec4(0.0);\r
  int cell = 4 << level;\r
  ivec2 origin = ivec2(brush.index % 16 * cell, brush.index / 16 * cell + 40 * ((1 << level) - 1));\r
  vec2 g = uv * float(cell) - 0.5, g0 = floor(g), t = g - g0;\r
  ivec2 a = origin + clamp(ivec2(g0), 0, cell - 1), b = origin + clamp(ivec2(g0) + 1, 0, cell - 1);\r
  vec4 p = texelFetch(uPaintedAtlas, a, 0), q = texelFetch(uPaintedAtlas, ivec2(b.x, a.y), 0), r = texelFetch(uPaintedAtlas, ivec2(a.x, b.y), 0), s = texelFetch(uPaintedAtlas, b, 0);\r
  vec4 top = p + (q - p) * t.x, bottom = r + (s - r) * t.x;\r
  return top + (bottom - top) * t.y;\r
}\r
\r
vec3 paintCrown(int i) {\r
  return i == 0 ? uPaintCrowns[0] : i == 1 ? uPaintCrowns[1] : i == 2 ? uPaintCrowns[2] : uPaintCrowns[3];\r
}\r
\r
// Painter::leaf_color: the family tint varied per tree by the palette's crown colours, toward wood as the leaves turn.\r
vec3 paintLeafColor(Brush brush, int color, float foliage) {\r
  vec3 own = paintCrown(color), luma = vec3(0.2126, 0.7152, 0.0722);\r
  float lightness = dot(own, luma) / max(dot(uPaintCrownMean, luma), 0.02);\r
  vec3 hue = own / max(uPaintCrownMean * lightness, 0.02);\r
  return prmix(brush.tint * lightness * (1.0 + (hue - 1.0) * 0.3), uPaintWood, (1.0 - foliage) * 0.32);\r
}\r
\r
// Painter::crown: the tinted shade by coverage, then the ink (INK_WEIGHT 1.3; brushes drawn in black, the palette ink at half).\r
vec3 paintLay(vec3 color, vec3 leaf, vec4 texel, float opacity) {\r
  vec3 painted = prmix(color, leaf * texel.x, texel.w * opacity);\r
  return prmix(painted, uPaintCrownInk * 0.5, min(1.3 * texel.y, texel.w) * opacity);\r
}\r
`,Co=`// The end of painted_map.rs Painter::sample (pass painted-compose): fresh water with the painted wash as its pigment\r
// (apply_with_freshwater_pigment), the sea wash beyond the shore, and the map value grade.\r
\r
const float PAINT_MAP_VALUE = 0.94;\r
\r
// crowns: painted-trees' crown layer (rgb c, w k) and height bump, laid after the water so bank crowns overhang it.\r
Material paintedCompose(vec2 at, float fp, LandSite s, Material m, WaterFresh w, vec4 sheet, vec4 crowns, float bump) {\r
  if (!mHeightContains(at)) {\r
    m = materialDefault();\r
    m.albedo = uPaintGrass * PAINT_MAP_VALUE;\r
    return m;\r
  }\r
  float coast = uPaintFlora.w > 0.0 && mHasCoast() ? mCoast(at) : -1e30;\r
  bool fresh = coast < fp && w.touched;\r
  Fresh f = w.f;\r
  float freeze = 0.0;\r
  if (fresh) {\r
    m.albedo = w.inland;\r
    if (f.ice.freeze > 0.001) {\r
      freeze = f.wet * sheet.a;\r
      m.albedo = mix(m.albedo, sheet.rgb, freeze);\r
      f.wet *= 1.0 - sheet.a;\r
    }\r
  }\r
  // The two washes a pixel may need, from one call site: the freshwater pigment by bank distance, then the sea by coast distance.\r
  for (int j = 0; j < 2 + uLoopZero; j++) {\r
    bool sea = j == 1;\r
    if (sea ? coast <= -fp : !fresh) continue;\r
    vec3 wash = sea || f.wet > 0.0 ? paintWaterWash(at, sea ? coast : f.bank, sea ? uPaintShape.z : uPaintedWash_freshShelf, fp) : vec3(0.0);\r
    if (!sea) {\r
      if (f.wet > 0.0) m.albedo = mix(m.albedo, wash, f.wet);\r
      waterSurface(m, s.height, w.interior ? 1 : 2, f.wet, freeze, f.foam, vec2(0.0));\r
      continue;\r
    }\r
    if (coast >= fp) {\r
      m = materialDefault();\r
      m.albedo = wash;\r
      m.liquid = 1.0;\r
      break;\r
    }\r
    float cover = sm(-0.55 * fp, 0.55 * fp, coast);\r
    m.albedo = prmix(m.albedo, wash, cover);\r
    m.height *= 1.0 - cover;\r
    m.normal = normalize(prmix(m.normal, vec3(0.0, 0.0, 1.0), cover));\r
    m.liquid = rmix(m.liquid, 1.0, cover);\r
    m.canopy *= 1.0 - cover;\r
    m.ice *= 1.0 - cover;\r
  }\r
  // Crowns rooted on dry ground spill over the fresh water and the shore, shadow included (the owner's reference look; Rust\r
  // painted_map.rs keeps crown ink off the water). Open-sea pixels have no crowns (k 1, c 0).\r
  m.albedo = m.albedo * crowns.w + crowns.rgb;\r
  m.height += bump;\r
  m.albedo *= PAINT_MAP_VALUE;\r
  return m;\r
}\r
`,Lo=`// Final tile pass "painted-compose": the painted land with its fresh water and sea, then the three ground planes.\r
void main() {\r
  vec2 at = bakeWorld();\r
  float fp = bakeFootprint();\r
  LandSite s;\r
  Material m;\r
  waterSiteUnpack(tWater0(), tWater1(), s, m);\r
  WaterFresh w = waterFreshUnpack(tFresh0(), tFresh1(), tFresh2());\r
  uvec4 i = tIce0();\r
  uvec4 c = tPcrown0();\r
  m = paintedCompose(at, fp, s, m, w, vec4(unpackHalf2x16(i.x), unpackHalf2x16(i.y)), vec4(unpackHalf2x16(c.x), unpackHalf2x16(c.y)), uintBitsToFloat(c.z));\r
  encodeMaterial(m);\r
}\r
`,To=`// Tile pass "painted-cover": the pixel's occupation and stand cover and which of its 18 neighbouring tree stamps exist.\r
// pcover0: open (f32), woods (f32), stand cover (f32), stamp bits 0..17 | clearing << 18. Zero where no trees are drawn.\r
void main() {\r
  vec2 at = bakeWorld();\r
  float fp = bakeFootprint();\r
  uvec4 a = tPground0(), b = tPground1();\r
  float beach = unpackHalf2x16(a.y).y;\r
  uvec4 words = uvec4(0u);\r
  if (b.y == 0u && beach < 0.66 && uPaintRows.z > 0.0 && mHasForestField()) {\r
    uint bits;\r
    bool clearing;\r
    vec3 pixel = paintCover(at, fp, uintBitsToFloat(b.x), bits, clearing);\r
    words = uvec4(floatBitsToUint(pixel.x), floatBitsToUint(pixel.y), floatBitsToUint(pixel.z), bits | uint(clearing) << 18);\r
  }\r
  oPcover0 = words;\r
}\r
`,Ro=`// painted_map.rs Painter::sample up to the trees (pass painted-ground): grass wash and strokes, rock, beach and holdings.\r
\r
struct PaintedGround {\r
  bool outside; // beyond the height grid: plain grass\r
  bool sea; // coast >= footprint: the sea wash alone (painted-compose)\r
  vec3 albedo;\r
  float height; // filtered surface height\r
  vec2 gradient;\r
  float beach;\r
  float edge; // holding edge distance, 1e9 when none\r
  float snow; // painted snow cover, for the crowns of painted-trees\r
};\r
\r
// The snow of the climate's date at this height, as the land stage reckons it (landEnv.glsl environment: the year's swing,\r
// the zone's winter cooling and thaw, the supply), its line ragged by the washes so it reads painted rather than contoured.\r
float paintSnow(float height, float grade, float mottle, float bloom) {\r
  float t = temperature();\r
  float annual = t - 0.0065 * max(height, 0.0);\r
  float amplitude = 6.0 + 0.5 * max(10.0 - t, 0.0);\r
  float warm = annual + amplitude, cold = annual - amplitude - uClimateYear.x;\r
  float phase = 0.5 - 0.5 * cos(6.2831855 * fract(uClimateSeason.x + 0.92));\r
  float supply = clamp(rainfall() / max(120.0, 10.0 * (warm + cold) + 280.0), 0.0, 5.0);\r
  float cover = max(snowCover(mix(cold, warm, phase) + uClimateSeason.z, supply, grade, 0.0), perennialSnow(warm, supply, grade));\r
  return sm(0.36, 0.54, cover + 0.14 * mottle + 0.07 * bloom);\r
}\r
\r
// Painter::grass_strokes: six stroke scales fade in and out with the footprint, then the finest wash. The stroke directions\r
// swing with the bloom and mottle washes: fixed, every scale laid the same parallel hatching over the whole map. The two\r
// finest scales and the finest wash are lighter, so close up the grass reads as brushwork, not noise.\r
float paintGrassStrokes(vec2 at, float bloom, float mottle, float fp) {\r
  float pigment = 0.0;\r
  float swing = 0.9 * bloom + 0.6 * mottle;\r
  vec2 turn = vec2(cos(swing), sin(swing));\r
  for (int i = 0; i < 6 + uLoopZero; i++) {\r
    float size = uPaintedStrokes_wavelengths[i];\r
    vec2 axis = rot(i == 0 ? vec2(0.93, 0.37) : i == 1 ? vec2(0.78, -0.63) : i == 2 ? vec2(0.56, 0.83) : i == 3 ? vec2(0.86, -0.51) : i == 4 ? vec2(0.74, 0.67) : vec2(0.98, 0.2), turn);\r
    float ratio = fp / size;\r
    float weight = (i == 0 ? 0.55 : i == 1 ? 0.7 * sm(0.065, 0.16, ratio) : sm(0.065, 0.16, ratio)) * (1.0 - sm(0.28, 0.54, ratio));\r
    if (weight <= 0.0) continue;\r
    float dry = paintWash(vec2(dot(at, axis) / (size * 3.2), dot(at, vec2(-axis.y, axis.x)) / size + 0.32 * bloom), paintSeed() + uPaintedStrokes_salt + uint(7 * i));\r
    pigment += weight * (0.053 * sm(0.12, 0.78, dry) - 0.037 * sm(0.22, 0.78, -dry));\r
  }\r
  return pigment + 0.014 * paintPigment(vec2(at.x + at.y * 0.4, at.y - at.x * 0.4), uPaintedStrokes_fineWavelength, uPaintedStrokes_fineSalt, fp);\r
}\r
\r
// Painter::holdings: town and meadow tints, crop fills with plough lines, plant rows or orchard brushes, the inked parcel edge.\r
float paintHoldings(inout vec3 albedo, vec2 at, float texture, float fp) {\r
  if (!mHasOccupation() || !rectContains(uOccupationRect, at)) return 1e9;\r
  float k[13] = occClasses(at);\r
  float town = k[7] + k[8];\r
  albedo = prmix(albedo, uPaintTown + texture, (town + k[9]) * 0.81);\r
  albedo = prmix(albedo, uPaintCrops[3] + 1.8 * texture, k[2] * 0.82);\r
  bool detail = mHasLandDetail() && rectContains(uLandDetailRect, at);\r
  vec3 strip = detail ? holdingEdge(at, fp) : vec3(-1e9, 0.0, 0.0);\r
  float sd = strip.x;\r
  float distance = detail && fp < 8.0 && abs(sd) < detailEdgeRange() ? sd : 1e9;\r
  float edge = distance < 1e8 ? paintLine(distance, 0.7, max(fp * 0.55, 0.26)) * (1.0 - sm(4.0, 8.0, fp)) : 0.0;\r
  float cultivated = k[1] + k[4] + k[5];\r
  if (cultivated < 0.001) {\r
    albedo = prmix(albedo, uPaintFieldInk, edge * 0.83);\r
    return distance;\r
  }\r
  vec4 d = detail ? holdingDetail(at, fp, strip) : vec4(0.38, 0.5, 1.0, 0.0);\r
  float crop = d.x;\r
  int index = int(step(0.19, crop) + step(0.48, crop) + step(0.71, crop));\r
  float orchard = k[4] / cultivated;\r
  vec3 fill = prmix(index == 0 ? uPaintCrops[0] : index == 1 ? uPaintCrops[1] : index == 2 ? uPaintCrops[2] : uPaintCrops[3], uPaintOrchard, orchard);\r
  // Out of the growing season the strips lie ploughed or in winter green: toward the turned soil and the green crop.\r
  fill = prmix(fill, prmix(uPaintCrops[0], uPaintCrops[3], 0.35 + 0.3 * step(0.5, fract(crop * 13.7))), 0.55 * (1.0 - uPaintRows.w) * (1.0 - orchard));\r
  float spacingBase = uPaintRows.x;\r
  float fade = 1.0 - sm(0.18, 0.86, fp / spacingBase);\r
  // The retained crop ramp groups wheat and barley with stubble in the light band: rows follow crop position, not colour index.\r
  float plough = index == 0 ? 0.46 * (1.0 - orchard) : 0.0;\r
  float plants = orchard + (1.0 - orchard) * sm(0.25, 0.29, crop);\r
  if (uPaintModelledTrees && orchard > 0.0) plants = 0.0;\r
  if (fade > 0.0 && (plough > 0.0 || plants > 0.0)) {\r
    float angle = 0.5 * atan(2.0 * d.z - 1.0, 2.0 * d.y - 1.0);\r
    float s = sin(angle), c = cos(angle);\r
    float spacing = spacingBase * rmix(0.58, 0.54, orchard);\r
    float across = dot(at, vec2(-s, c)) / spacing;\r
    float row = across - pround(across);\r
    fill = prmix(fill, uPaintFieldInk, plough * fade * (1.0 - sm(0.045, 0.15, abs(row))));\r
    if (plants > 0.0) {\r
      float along = dot(at, vec2(c, s)) / (0.78 * spacing) + 0.5 * pround(across);\r
      uint seed = fhash(ivec3(int(pround(across)), int(pround(along)), 0), paintSeed() + uPaintedStrokes_plantSalt);\r
      vec4 v = vec4(uvec4(seed, seed >> 8, seed >> 16, seed >> 24) & 255u) / 255.0;\r
      float x = row + (v.x - 0.5) * 0.16, y = along - pround(along) + (v.y - 0.5) * 0.28;\r
      float radius = 1.08 * (rmix(0.18, 0.24, v.z) + 0.03 * orchard);\r
      float feather = clamp(0.6 * fp / spacing, 0.025, 0.16);\r
      float wash = plants * fade * rmix(0.82, 1.0, v.w);\r
      if (orchard > 0.0) {\r
        // Orchard crowns are brushes in world axes, so the shared sun lights and shadows them whatever the row direction.\r
        float metres = radius * spacing;\r
        vec2 acrossAlong = vec2(x * spacing, y * 0.78 * spacing);\r
        vec2 local = vec2(c * acrossAlong.y - s * acrossAlong.x, s * acrossAlong.y + c * acrossAlong.x) / metres;\r
        float leaf = uClimateSeason.y;\r
        Brush brush = paintPick(3, 0.0, leaf, seed);\r
        int level = paintLevel(brush, metres, fp);\r
        fill = prmix(fill, uPaintCrownInk, wash * PAINT_SHADOW * paintAtlas(max(level - 1, 0), brush, local - PAINT_SHADE_SIDE).w);\r
        fill = paintLay(fill, paintLeafColor(brush, int((seed >> 24) & 3u), leaf), paintAtlas(level, brush, local), wash);\r
      } else {\r
        vec3 leaf = prmix(uPaintCrowns[0], uPaintCrowns[1], v.w * 0.74);\r
        // Ink shadow, crown ink, then the leaf highlight: three disks of the same plant.\r
        for (int j = 0; j < 3 + uLoopZero; j++) {\r
          vec2 p = j == 0 ? vec2(x - 0.07, y - 0.06) : j == 1 ? vec2(x * 1.22, y) : vec2((x + 0.03) * 1.22, y + 0.024);\r
          float r = j == 2 ? radius * 0.61 : radius;\r
          float disk = 1.0 - sm(max(r - feather, 0.0), r + feather, length(p));\r
          fill = prmix(fill, j == 0 ? uPaintFieldInk : j == 1 ? uPaintCrownInk : leaf, wash * disk * (j == 0 ? 0.57 : 1.0));\r
        }\r
      }\r
    }\r
  }\r
  float cover = detail && town < 0.001 ? holdingCoverage(at, sd, fp) : cultivated;\r
  albedo = prmix(albedo, fill + texture, cover);\r
  albedo = prmix(albedo, uPaintFieldInk, edge * 0.83);\r
  return distance;\r
}\r
\r
PaintedGround paintedGround(vec2 at, float fp) {\r
  PaintedGround g = PaintedGround(false, false, uPaintGrass, 0.0, vec2(0.0), 0.0, 1e9, 0.0);\r
  if (!mHeightContains(at)) {\r
    g.outside = true;\r
    return g;\r
  }\r
  float coast = uPaintFlora.w > 0.0 && mHasCoast() ? mCoast(at) : -1e30;\r
  if (coast >= fp) {\r
    g.sea = true;\r
    return g;\r
  }\r
  vec3 surface = mHeightFiltered(at, mHeightLodOf(fp));\r
  float grade = length(surface.yz);\r
  float bloom = paintBloom(at, fp), mottle = paintMottle(at, bloom, fp);\r
  float grain = uPaintShape.x * paintGrain(at, fp);\r
  // The season's herb tint (the climate zone's calendar) over the summer-to-dry grass of the date.\r
  vec3 green = prmix(uPaintDryGrass, uPaintGrass, 0.48 + 0.44 * uPaintRows.w) * prmix(vec3(1.0), uPaintHerb, 0.8);\r
  vec3 grass = prmix(green, uPaintMoss, sm(-0.15, 0.65, -mottle + 0.31 * bloom) * 0.76);\r
  g.albedo = prmix(grass, uPaintStone, sm(0.2, 0.65, grade + 0.1 * mottle) * 0.72) + (0.018 * bloom + grain + paintGrassStrokes(at, bloom, mottle, fp));\r
  g.height = surface.x;\r
  g.gradient = surface.yz;\r
  float width = uPaintShape.y * (0.92 + 0.58 * mottle + 0.19 * bloom);\r
  g.beach = coast > -1e29 ? max(beachAt(at), (1.0 - sm(0.32 * width, width + fp * 0.5, -coast)) * (1.0 - sm(0.13, 0.37, grade))) : 0.0;\r
  if (g.beach < 0.98) g.edge = paintHoldings(g.albedo, at, grain + bloom * 0.012, fp);\r
  // Snow lies over the ground and the strips; the field limits stay inked through it, as on a winter sheet.\r
  g.snow = paintSnow(g.height, grade, mottle, bloom) * (1.0 - g.beach);\r
  if (g.snow > 0.0) {\r
    g.albedo = prmix(g.albedo, PAINT_SNOW + (0.02 * bloom + 0.6 * grain), 0.94 * g.snow);\r
    if (g.edge < 1e8) g.albedo = prmix(g.albedo, uPaintFieldInk, 0.45 * g.snow * paintLine(g.edge, 0.7, max(fp * 0.55, 0.26)) * (1.0 - sm(4.0, 8.0, fp)));\r
  }\r
  return g;\r
}\r
`,Mo=`// Tile pass "painted-ground": Painter::sample up to the trees, into two RGBA32UI words.\r
// pground0: albedo r, g | albedo b, beach (halves) | surface height (f32) | gradient (halves). pground1: holding edge (f32, 1e9 none) | flags (1 outside, 2 sea) | snow (f32).\r
void main() {\r
  PaintedGround g = paintedGround(bakeWorld(), bakeFootprint());\r
  oPground0 = uvec4(packHalf2x16(g.albedo.rg), packHalf2x16(vec2(g.albedo.b, g.beach)), floatBitsToUint(g.height), packHalf2x16(g.gradient));\r
  oPground1 = uvec4(floatBitsToUint(g.edge), uint(g.outside) | uint(g.sea) << 1, floatBitsToUint(g.snow), 0u);\r
}\r
`,Fo=`// painted_map.rs Painter::trees, stamp, hedge and the beach after them, over two passes so neither program inlines everything\r
// (FXC compile time grows superlinearly with the inlined code):\r
// - painted-cover decides, for the 9 woods cells and 9 hedge cells around the pixel, whether each Painter::stamp / Painter::hedge\r
//   exists (occupation, stand cover, dry root over the land and the river capsules), and samples the pixel's own occupation and\r
//   stand cover: one uint of stamp bits plus three floats.\r
// - painted-trees rebuilds only the existing stamps' brushes and lays them.\r
// Rust caches one stamp per lattice cell; here each pixel rebuilds its 18 neighbouring cells, which gives the same stamps.\r
\r
\r
// Cell k of the pixel's neighbourhood: 0..8 woods cells, 9..17 hedge cells, both in Rust's (dx, dy) order.\r
ivec2 paintCell(vec2 at, int k) {\r
  float spacing = k >= 9 ? 5.2 : uPaintShape.w * 0.6;\r
  return ivec2(floor(at / spacing)) + ivec2(k % 3 - 1, (k % 9) / 3 - 1);\r
}\r
\r
// The stamp root of a cell: jittered in its cell, a hedge moved onto the parcel edge (Painter::hedge). False when the hedge\r
// geometry rejects the cell. h: the cell hash both stamp kinds derive their fractions from.\r
bool paintRoot(ivec2 cell, bool hedge, out vec2 root, out uint h) {\r
  uint seed = paintSeed();\r
  float gap = hedge ? 5.2 : uPaintShape.w * 0.6;\r
  h = fhash(ivec3(cell, 0), seed + (hedge ? uPaintedStamps_hedgeSalt : uPaintedStamps_woodsSalt));\r
  vec2 f = vec2(uvec2(h, h >> 8) & 255u) / 255.0;\r
  vec2 site = (vec2(cell) + (hedge ? 0.2 : 0.16) + (hedge ? 0.6 : 0.68) * f) * gap;\r
  root = site;\r
  if (!hedge) return true;\r
  if (paintWash(site / uPaintedStamps_hedgeBreakWavelength, seed + uPaintedStamps_hedgeBreakSalt) < 0.06) return false;\r
  // The holding edge at the site, then at +-0.7 m on each axis for its gradient.\r
  float e[5];\r
  for (int k = 0; k < 5 + uLoopZero; k++) {\r
    e[k] = paintHoldingEdge(site + (k == 0 ? vec2(0.0) : vec2(k == 1 ? 0.7 : k == 2 ? -0.7 : 0.0, k == 3 ? 0.7 : k == 4 ? -0.7 : 0.0)));\r
    if (e[k] > 1e8) return false;\r
  }\r
  if (e[0] < -3.7 || e[0] > 0.0) return false;\r
  vec2 gradient = vec2(e[1] - e[2], e[3] - e[4]);\r
  float norm = length(gradient);\r
  if (norm < 0.6) return false;\r
  root = site + gradient / norm * (-0.9 - e[0]);\r
  return true;\r
}\r
\r
// The stamp rules of Painter::stamp / Painter::hedge given the root's occupation and stand (cover, foliage, needle).\r
bool paintStampAllowed(bool hedge, uint h, Occupation place, vec3 env) {\r
  int cls = place.cls;\r
  if (hedge) return !(cls >= 7 && cls <= 10);\r
  if (!mHasForestField() || place.clearing || (place.open > 0.0 && place.woods < 0.0) || cls == 1 || cls == 4 || cls == 5 || (cls >= 7 && cls <= 9)) return false;\r
  float cover = max(env.x, sm(-6.0, 16.0, place.woods) * 0.97);\r
  return !(cover < 0.018 || float((h >> 24) & 255u) / 255.0 > 0.13 + 0.94 * cover);\r
}\r
\r
// Pass painted-cover: the pixel's occupation and stand (query 18, first) and the existence of the stamps around it that\r
// paintTrees lays at this pixel (queries 0..17: woods cells only where woods show, hedge cells only near a holding edge), with\r
// one inlined copy of the occupation, stand and dry-root queries. Returns (open, woods, stand cover) and the bits.\r
vec3 paintCover(vec2 at, float fp, float edge, out uint bits, out bool clearing) {\r
  bits = 0u;\r
  clearing = false;\r
  vec3 pixel = vec3(0.0);\r
  bool woods = false, hedges = false;\r
  for (int i = 0; i < 19 + uLoopZero; i++) {\r
    int k = i == 0 ? 18 : i - 1;\r
    bool hedge = k >= 9 && k < 18;\r
    if (k < 18 && (hedge ? !hedges : !woods)) continue;\r
    vec2 q = at;\r
    uint h = 0u;\r
    if (k < 18 && !paintRoot(paintCell(at, k), hedge, q, h)) continue;\r
    Occupation place = occAt(q);\r
    vec3 env = forestEnvironment(q);\r
    if (k == 18) {\r
      clearing = place.clearing;\r
      pixel = vec3(place.open, place.woods, env.x);\r
      // paintTrees' conditions for laying woods stamps and hedges at this pixel. Under modelled trees the woods stand in 3D,\r
      // the hedges (which have no 3D form) stay flat.\r
      bool open = clearing || (pixel.x > 9.0 && pixel.y < 0.0);\r
      float cover = open ? 0.0 : max(pixel.z, sm(-8.0, 15.0, pixel.y) * 0.88);\r
      hedges = fp < 3.0 && edge >= -5.0 && edge <= 2.7;\r
      woods = !uPaintModelledTrees && !open && sm(uPaintShape.w * 0.2, uPaintShape.w * 0.86, fp) < 1.0 && !(cover < 0.012 && pixel.x > 0.0);\r
    } else if (paintStampAllowed(hedge, h, place, env) && landRootIsDry(q) && waterRiverRootIsDry(q)) bits |= 1u << k;\r
  }\r
  return pixel;\r
}\r
\r
// Painter::trees over a material (albedo, canopy, height) from painted-cover's words; edge: the holding edge (1e9 none).\r
// The crown shadow and crowns over whatever lies below, as one affine colour layer: below * k + c. Each laid mix(x, y, t) maps\r
// (k, c) to (k (1 - t), c (1 - t) + y t). painted-compose applies the layer after the water, so crowns rooted on dry ground spill\r
// over rivers and lakes with their south-east shadow, as in the reference illustration.\r
void paintLayerMix(inout vec4 layer, vec3 y, float t) {\r
  layer = vec4(layer.rgb * (1.0 - t) + y * t, layer.w * (1.0 - t));\r
}\r
\r
// Painter::trees: the stand tint and canopy go into the material; the shadow and crowns into \`layer\` (rgb c, w k) and \`bump\`.\r
void paintTrees(inout Material m, out vec4 layer, out float bump, vec2 at, float fp, float mottle, float snow, float edge, vec3 pixel, bool clearing, uint bits) {\r
  layer = vec4(0.0, 0.0, 0.0, 1.0);\r
  bump = 0.0;\r
  bool open = clearing || (pixel.x > 9.0 && pixel.y < 0.0);\r
  float gap = uPaintShape.w;\r
  bool hedges = fp < 3.0 && edge >= -5.0 && edge <= 2.7;\r
  if (open && !hedges) return;\r
  float cover = open ? 0.0 : max(pixel.z, sm(-8.0, 15.0, pixel.y) * 0.88);\r
  float coarse = sm(gap * 0.2, gap * 0.86, fp);\r
  // Snowed woods keep a grey wood tone between their white crowns.\r
  m.albedo = prmix(m.albedo, prmix(uPaintWood, PAINT_SNOW * 0.78, 0.45 * snow), cover * (0.25 + 0.55 * coarse));\r
  m.canopy = cover * coarse * 0.75;\r
  if (uPaintModelledTrees && !hedges) return;\r
  bool woods = !uPaintModelledTrees && !open && coarse < 1.0 && !(cover < 0.012 && pixel.x > 0.0);\r
  // Dense woods overlap two or three deep: crowns are laid from the north, so the southernmost root is in front (LAYERS = 6).\r
  float north[6];\r
  vec4 texel[6];\r
  vec3 leaf[6];\r
  float bumps[6];\r
  int count = 0;\r
  float shadow = 0.0;\r
  for (int k = 0; k < 18 + uLoopZero; k++) {\r
    bool hedge = k >= 9;\r
    if ((hedge ? !hedges : !woods) || (bits & (1u << k)) == 0u) continue;\r
    ivec2 cell = paintCell(at, k);\r
    vec2 root;\r
    uint h;\r
    paintRoot(cell, hedge, root, h);\r
    // Woods take their family from the root's land use and stand; hedges keep the season's broadleaf foliage.\r
    int cls = hedge ? 0 : occAt(root).cls;\r
    vec3 env = hedge ? vec3(0.0, uClimateSeason.y, 0.0) : forestEnvironment(root);\r
    float f16 = float((h >> 16) & 255u) / 255.0;\r
    float radius = hedge ? rmix(1.02, 1.55, f16) : gap * 0.6 * rmix(0.46, 0.72, f16);\r
    vec2 p = (at - root) / radius;\r
    if (max(abs(p.x), abs(p.y)) > 1.8) continue;\r
    Brush brush = paintPick(hedge ? 4 : cls == 3 || cls == 6 ? 1 : cls == 10 ? 2 : 0, env.z, env.y, hedge ? h : fhash(ivec3(cell, 1), paintSeed() + uPaintedStamps_brushSalt));\r
    int level = paintLevel(brush, radius, fp);\r
    // The southeast shadow (one level coarser, offset away from the sun), then the crown texel: one atlas call site.\r
    vec4 t = vec4(0.0);\r
    for (int j = 0; j < 2 + uLoopZero; j++) {\r
      t = paintAtlas(j == 0 ? max(level - 1, 0) : level, brush, j == 0 ? p - PAINT_SHADE_SIDE : p);\r
      if (j == 0) shadow = max(shadow, PAINT_SHADOW * t.w);\r
    }\r
    if (t.w <= 0.0) continue;\r
    int slot = count;\r
    if (count == 6) {\r
      slot = 0;\r
      for (int j = 1; j < 6 + uLoopZero; j++)\r
        if (north[j] < north[slot]) slot = j;\r
      if (north[slot] >= root.y) continue;\r
    } else count++;\r
    north[slot] = root.y;\r
    texel[slot] = t;\r
    // Snow loads the crowns by the calendar's crown snow; the brush shade keeps the lit side whiter than the shaded one.\r
    leaf[slot] = prmix(paintLeafColor(brush, int((h >> 21) & 3u), env.y), PAINT_SNOW, 0.75 * snow * uClimateWorld.x);\r
    bumps[slot] = radius * (0.9 + t.w) * t.w;\r
  }\r
  float detail = 1.0 - coarse;\r
  paintLayerMix(layer, uPaintCrownInk, shadow * detail);\r
  // Lay north to south: pick the northernmost remaining layer each time.\r
  for (int i = 0; i < 6 + uLoopZero; i++) {\r
    if (i >= count) break;\r
    int next = 0;\r
    for (int j = 1; j < 6 + uLoopZero; j++)\r
      if (j < count && north[j] < north[next]) next = j;\r
    // Painter::crown: the tinted shade by coverage, then the ink (paintLay as a layer).\r
    vec4 t = texel[next];\r
    paintLayerMix(layer, (leaf[next] + mottle * 0.026) * t.x, t.w * detail);\r
    paintLayerMix(layer, uPaintCrownInk * 0.5, min(1.3 * t.y, t.w) * detail);\r
    m.canopy = max(m.canopy, texel[next].w * detail);\r
    bump = max(bump, bumps[next]);\r
    north[next] = 1e30;\r
  }\r
  bump *= detail;\r
}\r
`,Ao=`// Tile pass "painted-trees": the stand tint and the beach in the water site words (waterSitePack), so the shared water-river /\r
// water-fresh / water-ice passes run on the painted land unchanged; the crowns, crown shadows and hedges as a separate layer\r
// (pcrown0) that painted-compose lays over the water: crowns on the bank overhang rivers and lakes.\r
void main() {\r
  vec2 at = bakeWorld();\r
  float fp = bakeFootprint();\r
  uvec4 a = tPground0(), b = tPground1();\r
  vec2 rg = unpackHalf2x16(a.x), bb = unpackHalf2x16(a.y), gradient = unpackHalf2x16(a.w);\r
  float height = uintBitsToFloat(a.z), beach = bb.y, edge = uintBitsToFloat(b.x);\r
  // Outside the grid and on open sea the water passes leave the pixel alone; painted-compose paints it.\r
  bool inside = b.y == 0u;\r
  Material m = materialDefault();\r
  m.albedo = vec3(rg, bb.x);\r
  m.height = height;\r
  m.normal = normalize(vec3(-gradient * 0.47, 1.0));\r
  // The crown layer (below * k + c) and its height bump, laid by painted-compose over the water.\r
  vec4 layer = vec4(0.0, 0.0, 0.0, 1.0);\r
  float bump = 0.0;\r
  if (inside) {\r
    float bloom = paintBloom(at, fp), mottle = paintMottle(at, bloom, fp);\r
    float grain = uPaintShape.x * paintGrain(at, fp);\r
    float snow = uintBitsToFloat(b.z);\r
    if (beach < 0.98 && uPaintRows.z > 0.0 && mHasForestField() && beach < 0.66) {\r
      uvec4 c = tPcover0();\r
      paintTrees(m, layer, bump, at, fp, mottle, snow, edge, vec3(uintBitsToFloat(c.x), uintBitsToFloat(c.y), uintBitsToFloat(c.z)), (c.w >> 18 & 1u) != 0u, c.w & 0x3ffffu);\r
    }\r
    m.albedo = prmix(m.albedo, prmix(uPaintSand, PAINT_SNOW, 0.8 * snow) + (grain + 0.025 * bloom), beach);\r
  }\r
  // Keep the full fresh-water coverage here because painted-compose lays the crowns over it.\r
  LandSite s = LandSite(at, inside, fp, height, gradient, temperature(), 0.0, 0.0, 0.0, uPaintSand, beach, 0.0, 0.0, 0.0);\r
  waterSitePack(s, m, oWater0, oWater1);\r
  oPcrown0 = uvec4(packHalf2x16(layer.rg), packHalf2x16(layer.ba), floatBitsToUint(bump), 0u);\r
}\r
`;function Cr(e){const r=e.recipe.paintedMap,n={schemaVersion:e.recipe.schemaVersion,kind:"physical",seed:r.seed,climate:r.climate,water:{...r.water,waves:0,seaInMaterial:!1},...r.terrain&&{terrain:r.terrain},painted:r,params:e.recipe.params};return{...e,recipe:n}}const zo=2*Math.PI;let Z;const Wo={name:"paintedCommon",glsl:Ae.declarations+Fe.declarations+Po,requires:["noise","climate"],inputs:["occupation","landDetail"],uniforms:e=>{const{recipe:r,modelledTrees:n}=e,{paint:a,water:t,seed:o,climate:p}=r.painted,i=Vr(e),s=Kr(p.temperature,p.rainfall,p.date),l=[0,1,2].map(d=>a.crowns.reduce((c,u)=>c+u[d],0)/4);return{uPaintGrass:a.grass,uPaintMoss:a.moss,uPaintDryGrass:a.dryGrass,uPaintStone:a.stone,uPaintTown:a.town,uPaintSand:a.sand,uPaintSeaDeep:a.seaDeep,uPaintSeaMiddle:a.seaMiddle,uPaintSeaShallow:a.seaShallow,uPaintWaterLine:a.waterLine,uPaintFieldInk:a.fieldInk,uPaintOrchard:a.orchard,uPaintWood:a.wood,uPaintCrownInk:a.crownInk,uPaintCrownMean:l,uPaintCrops:a.crops.flat(),uPaintCrowns:a.crowns.flat(),uPaintShape:[a.grain,a.beachWidth,a.shelfWidth,a.crownSpacing],uPaintRows:[a.rowSpacing,t.visible?t.waves:0,+r.painted.forest,(1-Math.cos(p.date*zo))*.5],uPaintFlora:[s.flowering,ze("bare-winter"),ze("flowering-garden"),+t.visible],uPaintBiomesA:s.biomes.slice(0,4),uPaintBiomesB:s.biomes.slice(4,7),uPaintSeed:[o>>>0&65535,o>>>0>>>16],uPaintModelledTrees:+!!n,uPaintHerb:i.herb.map((d,c)=>d/i.summerHerb[c]),...Ae.uniforms(r.params),...Fe.uniforms(r.params)}},textures:()=>(Z||(Z=Ur().then(e=>[e,$r()]),Z.catch(()=>Z=void 0)),Z)},Ho=()=>({}),Oo={name:"paintedGround",glsl:We.declarations+Ro,requires:["paintedCommon","landUse","forestCommon","crops","snow"],inputs:["height","coast"],uniforms:({recipe:e})=>We.uniforms(e.params)},Bo={name:"paintedTrees",glsl:He.declarations+Fo,requires:["paintedCommon","landUse","stand","relief","rivers","waterSite"],inputs:["forest"],uniforms:({recipe:e})=>He.uniforms(e.params)},Eo={name:"paintedCompose",glsl:Co,requires:["paintedCommon","waterCompose"],inputs:["height","coast"],uniforms:Ho},Y={ground:Mo,cover:To,trees:Ao,compose:Lo},Io=Object.freeze(Object.defineProperty({__proto__:null,PAINTED_PASS_MAINS:Y,paintedCommon:Wo,paintedCompose:Eo,paintedContext:Cr,paintedGround:Oo,paintedTrees:Bo},Symbol.toStringTag,{value:"Module"})),qo=`// Paper family shared helpers (rust/crates/terrain/src/material/{paper.rs, symbols.rs, sampling.rs}). fhash and sm come from noise.\r
\r
// Sheet colour and seed of the recipe.\r
uniform vec3 uPaperColor;\r
uniform uint uPaperSeed;\r
// 0 no wood symbols, 1 plain marks, 2 scalloped marks (WoodDrawing::Scalloped). 0 without an occupation raster: Rust's\r
// ForestField::occupation then answers its default (woods -1000) and the symbols never paint.\r
uniform int uPaperSymbols;\r
// Plain wood marks keep a legible size at every zoom (paperMarks' density LOD) and stop only from this footprint on;\r
// scalloped marks keep symbols.rs' true size and vanish from PAPER_SCALLOP_FOOTPRINT on. The mark passes skip there.\r
const float PAPER_MARK_FOOTPRINT = 128.0;\r
const float PAPER_SCALLOP_FOOTPRINT = 4.0;\r
\r
// sampling.rs mix_color (a + (b - a) * t per channel; GLSL mix may round differently).\r
vec3 paperMix(vec3 a, vec3 b, float t) {\r
  return a + (b - a) * t;\r
}\r
\r
// sampling.rs unit\r
vec3 paperUnit(vec3 v) {\r
  return v * (1.0 / sqrt(v.x * v.x + v.y * v.y + v.z * v.z));\r
}\r
\r
// symbols.rs texture: value noise on forest_hash with a smoothstep fade.\r
float paperTexture(vec2 world, float scale, uint seed) {\r
  vec2 p = world / scale;\r
  vec2 b = floor(p);\r
  ivec2 c = ivec2(b);\r
  vec2 u = vec2(sm(0.0, 1.0, p.x - b.x), sm(0.0, 1.0, p.y - b.y));\r
  float h00 = float(fhash(ivec3(c, 0), seed) >> 8) / 16777216.0;\r
  float h10 = float(fhash(ivec3(c + ivec2(1, 0), 0), seed) >> 8) / 16777216.0;\r
  float h01 = float(fhash(ivec3(c + ivec2(0, 1), 0), seed) >> 8) / 16777216.0;\r
  float h11 = float(fhash(ivec3(c + ivec2(1, 1), 0), seed) >> 8) / 16777216.0;\r
  return rmix(rmix(h00, h10, u.x), rmix(h01, h11, u.x), u.y);\r
}\r
`,Do=`// paper.rs bake_paper after the wood symbols: the cavern rock ink (CavernInk::rock) and the coast blend to the bare sheet.\r
\r
uniform vec4 uPaperCavern; // rock ink rgb, 1 with a cavern ink (and a cave grid)\r
uniform int uPaperMinerals; // Minerals: 0 natural, 1 blue, 2 none\r
\r
// CavernInk::rock's noise: detail fades out once the footprint reaches the feature scale.\r
float paperRockNoise(vec2 world, float fp, float scale, uint salt) {\r
  float detail = 1.0 - sm(0.6 * scale, 2.0 * scale, fp);\r
  return (2.0 * paperTexture(world, scale, uPaperSeed ^ salt) - 1.0) * detail;\r
}\r
\r
// paper.rs CavernInk::rock\r
vec3 paperRock(vec2 world, float fp) {\r
  float coarse = paperRockNoise(world, fp, uPaperRock_coarseWavelength, uPaperRock_coarseSalt);\r
  float fracture = 1.0 - abs(paperRockNoise(world, fp, uPaperRock_fractureWavelength, uPaperRock_fractureSalt));\r
  float seam = paperRockNoise(world, fp, uPaperRock_seamWavelength, uPaperRock_seamSalt);\r
  float brightness = (coarse * 5.0 + fracture * 12.0 + seam * 9.0) / 255.0;\r
  float bed = paperRockNoise(world, fp, uPaperRock_bedWavelength, uPaperRock_bedSalt);\r
  float flecks = paperRockNoise(world, fp, uPaperRock_flecksWavelength, uPaperRock_flecksSalt);\r
  vec3 minerals = uPaperMinerals == 0 ? vec3(bed * 5.0 - flecks, flecks * 2.0, -bed * 4.0 + flecks * 2.0) : uPaperMinerals == 1 ? vec3(-bed, bed, 3.0 * bed) : vec3(0.0);\r
  return clamp(uPaperCavern.rgb + brightness + minerals / 255.0, 7.0 / 255.0, 48.0 / 255.0);\r
}\r
\r
// The tail of bake_paper's closure on a land pixel (land > 0).\r
void paperFinish(vec2 world, float fp, float land, inout Material m) {\r
  const vec3 up = vec3(0.0, 0.0, 1.0);\r
  if (uPaperCavern.w > 0.0) {\r
    float rock = sm(0.42, 0.58, mCave(world));\r
    if (rock > 0.0) {\r
      m.albedo = paperMix(m.albedo, paperRock(world, fp), rock);\r
      m.normal = paperUnit(paperMix(m.normal, up, rock));\r
    }\r
  }\r
  if (land < 1.0) {\r
    m.albedo = paperMix(uPaperColor, m.albedo, land);\r
    m.normal = paperUnit(paperMix(up, m.normal, land));\r
  }\r
}\r
`,No=`// Final tile pass "paper-finish": the marks' albedo where a mark pass ran (same rule as its skip), the cavern ink and the\r
// coast blend, then the three ground planes.\r
void main() {\r
  uvec4 a = tPaper0(), b = tPaper1();\r
  Material m = materialDefault();\r
  m.albedo = uintBitsToFloat(a.rgb);\r
  m.height = uintBitsToFloat(a.w);\r
  m.normal = uintBitsToFloat(b.rgb);\r
  float land = uintBitsToFloat(b.w);\r
  if (land > 0.0) {\r
    float fp = bakeFootprint();\r
    if (fp < PAPER_MARK_FOOTPRINT && uPaperSymbols == 1) m.albedo = uintBitsToFloat(tPaperMarks0().rgb);\r
    if (fp < PAPER_SCALLOP_FOOTPRINT && uPaperSymbols == 2) m.albedo = uintBitsToFloat(tPaperScallops0().rgb);\r
    paperFinish(bakeWorld(), fp, land, m);\r
  }\r
  encodeMaterial(m);\r
}\r
`,jo=`// paper.rs bake_paper up to the wood symbols: hillshade relief, hypsometric ramp, grain, hatching (hypsometry.rs,\r
// hillshade.rs). The wood wash (symbols.rs) comes from paperWoods.\r
\r
// hypsometry.rs ramp, at most 8 stops (validated in Rust).\r
uniform int uPaperRampCount;\r
uniform float uPaperRampAt[8];\r
uniform vec3 uPaperRampColor[8];\r
// Datum and ceiling of the display ramp: the recipe's heightRange, else the source grid's min/max.\r
uniform vec2 uPaperRange;\r
// Compression of the hypsometric ramp (paper.ts hypsoCurve): t -> log(1 + k t) / log(1 + k), so the map's median land height\r
// reaches the lowland-to-upland part of the ramp whatever its highest peak; 0 keeps the plain t^0.85.\r
uniform float uPaperCurve;\r
uniform bool uPaperElevation;\r
// A coast grid is read (source.rs paper(): never with a cavern ink).\r
uniform bool uPaperCoast;\r
// shade > 0 or a hatch: the relief normal and gradient are used.\r
uniform bool uPaperRelief;\r
uniform float uPaperShade;\r
// Grain amount and scale in metres (max(width / 1024, 0.4)).\r
uniform vec2 uPaperGrain;\r
// Hatch ink and amount (0 = no hatch); period in metres (max(width / 250, 5)).\r
uniform vec4 uPaperHatch;\r
uniform float uPaperPeriod;\r
// The winter sheet (paper.ts): the date's snow terms (temperature, warm season, supply divisor, precipitation; seasonPalette.ts\r
// snowTerms), the calendar's low-ground snow in w of uPaperWinterInk (< 0: no winter), its rgb the hatching ink.\r
uniform vec4 uPaperWinter;\r
uniform vec4 uPaperWinterInk;\r
\r
// hypsometry.rs color_at\r
vec3 paperRamp(float t) {\r
  float low = uPaperRampAt[0];\r
  vec3 color = uPaperRampColor[0];\r
  if (t <= low) return color;\r
  for (int i = 1; i < uPaperRampCount; i++) {\r
    float high = uPaperRampAt[i];\r
    vec3 next = uPaperRampColor[i];\r
    if (t <= high) return paperMix(color, next, (t - low) / (high - low));\r
    low = high;\r
    color = next;\r
  }\r
  return color;\r
}\r
\r
// paper.rs PaperRecipe::albedo\r
vec3 paperAlbedo(float height) {\r
  float lo = uPaperElevation && !uPaperCoast ? uPaperRange.x : max(uPaperRange.x, 0.0);\r
  float t = clamp((height - lo) / max(uPaperRange.y - lo, 1.0), 0.0, 1.0);\r
  if (uPaperElevation) {\r
    // The first stop is the deep elevation blue, reserved for the sea.\r
    if (uPaperCoast && uPaperRampCount > 1) t = rmix(uPaperRampAt[1], 1.0, t);\r
  } else if (uPaperCurve > 0.0) {\r
    t = log(1.0 + uPaperCurve * t) / log(1.0 + uPaperCurve);\r
  } else {\r
    t = t > 0.0 ? pow(t, 0.85) : 0.0;\r
  }\r
  return paperRamp(t);\r
}\r
\r
// hillshade.rs normal: slope response tuned for the live paper light.\r
vec3 paperNormal(vec2 gradient) {\r
  float response = 4.0 * uPaperShade;\r
  return paperUnit(vec3(-gradient.x * response, -gradient.y * response, 1.0));\r
}\r
\r
// paper.rs hatch_line: box-filtered coverage of a periodic line over the pixel footprint.\r
float paperHatchIntegral(float x, float width) {\r
  float f = floor(x);\r
  return width * f + min(x - f, width);\r
}\r
\r
float paperHatchLine(float phase, float width, float footprint) {\r
  footprint = max(footprint, 0.001);\r
  phase -= floor(phase);\r
  return clamp((paperHatchIntegral(phase + 0.5 * footprint, width) - paperHatchIntegral(phase - 0.5 * footprint, width)) / footprint, 0.0, 1.0);\r
}\r
\r
// paper.rs Hatch::paint(color, [east, south], [x, y], fp, period). The conventional north-west engraving direction is fixed\r
// to the sheet.\r
vec3 paperHatch(vec3 color, vec2 slope, vec2 world, float fp) {\r
  float lee = max(-(slope.x + slope.y) * 0.707, 0.0);\r
  float density = sm(0.04, 0.38, lee);\r
  if (density == 0.0) return color;\r
  float width = 0.12 + 0.24 * density;\r
  float line = paperHatchLine((world.x + world.y) / uPaperPeriod, width, fp / uPaperPeriod);\r
  float crossing = paperHatchLine((world.x - world.y) / uPaperPeriod, width * 0.8, fp / uPaperPeriod);\r
  float ink = uPaperHatch.w * (line * density * 0.65 + crossing * sm(0.52, 1.0, density) * 0.25);\r
  return paperMix(color, uPaperHatch.rgb, ink);\r
}\r
\r
// The snow of level ground at this height (seasonalPalette.ts snowSupply and mapGroundSnow), at least the calendar's low snow,\r
// shed from steep slopes and ragged by the sheet's own texture so its line reads drawn.\r
float paperSnow(float height, float slope, vec2 world) {\r
  float lapse = 0.0065 * max(height, 0.0);\r
  float supply = sm(0.12, 0.7, uPaperWinter.w / max(120.0, uPaperWinter.z - 20.0 * lapse));\r
  float climatic = sm(0.405, 0.465, max(sm(2.0, -5.0, uPaperWinter.x - lapse), sm(2.5, -2.5, uPaperWinter.y - lapse)) * supply);\r
  float cover = max(uPaperWinterInk.w, climatic) * (1.0 - 0.55 * sm(0.55, 1.3, slope));\r
  if (cover <= 0.0) return 0.0;\r
  return sm(0.28, 0.62, cover + 0.3 * (paperTexture(world, 190.0, uPaperSeed ^ 0x5a0f1u) - 0.5) + 0.1 * (paperTexture(world, 47.0, uPaperSeed ^ 0x5a0f2u) - 0.5));\r
}\r
\r
// A parchment winter: a white-grey wash of the sheet's own tone (never blue), the relief still shading it, and ink hatching\r
// on the slopes in proportion to their steepness, darker on the lee side, as an engraver marks snowfields.\r
vec3 paperWinter(vec3 color, float height, vec2 gradient, vec2 world, float fp) {\r
  float slope = length(gradient);\r
  float snow = paperSnow(height, slope, world);\r
  if (snow <= 0.0) return color;\r
  float lum = dot(uPaperColor, vec3(0.2126, 0.7152, 0.0722));\r
  vec3 wash = paperMix(paperMix(uPaperColor, vec3(lum), 0.55), vec3(0.962, 0.955, 0.936), 0.72);\r
  color = paperMix(color, wash, 0.88 * snow);\r
  float lee = max(-(gradient.x + gradient.y) * 0.707, 0.0);\r
  float density = sm(0.08, 0.55, slope) * (0.45 + 0.55 * sm(0.02, 0.3, lee));\r
  if (density <= 0.0) return color;\r
  float period = max(0.5 * uPaperPeriod, 4.0);\r
  float line = paperHatchLine((world.x - world.y) / period, 0.1 + 0.22 * density, fp / period);\r
  return paperMix(color, uPaperWinterInk.rgb, 0.5 * snow * density * line);\r
}\r
\r
// paper.rs bake_paper, the per-pixel closure before the symbols' marks and the cavern ink. Returns the land share\r
// (0 outside the height grid or at sea: the sample is then final).\r
float paperGround(vec2 world, float fp, out vec3 albedo, out vec3 normal, out float height) {\r
  albedo = uPaperColor;\r
  normal = vec3(0.0, 0.0, 1.0);\r
  height = 0.0;\r
  if (!mHeightContains(world)) return 0.0;\r
  float land = uPaperCoast ? clamp(0.5 - mCoast(world) / fp, 0.0, 1.0) : 1.0;\r
  // PaperRelief::sample and ::height read the same filtered pyramid levels.\r
  vec3 surface = mHeightFiltered(world, mHeightLodOf(fp));\r
  height = surface.x;\r
  if (land == 0.0) return 0.0;\r
  vec2 gradient = vec2(0.0);\r
  if (uPaperRelief) {\r
    normal = paperNormal(surface.yz);\r
    gradient = surface.yz;\r
  }\r
  if (uPaperRampCount > 0) albedo = paperAlbedo(height);\r
  float grain = uPaperGrain.y;\r
  if (uPaperGrain.x > 0.0 && fp < grain * 3.0) {\r
    float strength = uPaperGrain.x * (1.0 - sm(grain, grain * 3.0, fp));\r
    float fleck = 2.0 * paperTexture(world, grain, uPaperSeed) - 1.0;\r
    albedo = albedo * (1.0 + strength * fleck);\r
  }\r
  // Intentionally differs from the old Rust bake_paper, which swapped world and gradient (no hatch where x + y > 0): parity on hatched styles differs here.\r
  if (uPaperHatch.w > 0.0) albedo = paperHatch(albedo, gradient, world, fp);\r
  // The woods' wash darkens the snow after it: winter woods read grey through the white.\r
  if (uPaperWinterInk.w >= 0.0) albedo = paperWinter(albedo, height, surface.yz, world, fp);\r
  if (uPaperSymbols > 0) {\r
    Occupation o = occAt(world);\r
    if (paperWooded(o, fp)) albedo = paperWash(albedo, o, fp);\r
  }\r
  return land;\r
}\r
`,Go=`// Tile pass "paper-ground": relief, ramp, grain, hatch and wood wash. oPaper0 = albedo rgb, height; oPaper1 = normal xyz,\r
// land share (0: the pixel is final). f32 bits, so later passes resume Rust's arithmetic exactly.\r
void main() {\r
  vec3 albedo, normal;\r
  float height;\r
  float land = paperGround(bakeWorld(), bakeFootprint(), albedo, normal, height);\r
  oPaper0 = uvec4(floatBitsToUint(albedo), floatBitsToUint(height));\r
  oPaper1 = uvec4(floatBitsToUint(normal), floatBitsToUint(land));\r
}\r
`,Uo=`// symbols.rs plain wood marks (WoodSymbols::mark, Mark::paint) and forest.rs stand_mosaic.\r
\r
const float PAPER_MAX_TREE_REACH = 9.6;\r
// Density LOD: up to this footprint (a mean crown about 12 px wide) the marks keep their true size; beyond it the lattice and the crowns double per octave\r
// of footprint, so a crown stays 6 to 12 px wide and the symbols thin out as on an engraved map.\r
const float PAPER_MARK_TRUE = 1.0;\r
\r
// forest.rs PATCH_CDF as a uniform array: indexing it at run time then reads a constant buffer, not a D3D indexable temporary.\r
uniform float uPaperPatchCdf[17];\r
// The parchment brush atlas (paperBrushes.ts: R ink, G crown fill; four levels of 8..64 px cells, 16 columns) and the brush\r
// range (first, count) of each mark family: 0 broadleaf, 1 conifer, 2 dead, 3 palm, 4 shrub, 5 clump.\r
uniform highp sampler2D uPaperBrushes;\r
uniform vec2 uPaperBrushFamily[6];\r
uniform int uPaperBrushRows;\r
const float PAPER_BRUSH_SPAN = 0.92;\r
const int PAPER_SHRUB = 4;\r
\r
// symbols.rs byte\r
float paperByte(uint h, uint shift) {\r
  return float((h >> shift) & 255u) / 256.0;\r
}\r
\r
// forest.rs draw\r
float paperDraw(uint h, uint shift) {\r
  return (float((h >> shift) & 255u) + 0.5) / 256.0;\r
}\r
\r
// forest.rs forest_noise, value only.\r
float paperForestNoise(vec2 point, ivec2 offset, uint seed) {\r
  vec2 base = floor(point);\r
  vec2 p = point - base;\r
  ivec2 c = ivec2(base) + offset;\r
  uint s = seed ^ 0x6a09e667u;\r
  uint ha = fhash(ivec3(c, 991), s), hb = fhash(ivec3(c + ivec2(1, 0), 991), s), hc = fhash(ivec3(c + ivec2(0, 1), 991), s), hd = fhash(ivec3(c + 1, 991), s);\r
  vec2 a = vec2(paperDraw(ha, 0u), paperDraw(ha, 8u)) * 2.0 - 1.0, b = vec2(paperDraw(hb, 0u), paperDraw(hb, 8u)) * 2.0 - 1.0;\r
  vec2 cc = vec2(paperDraw(hc, 0u), paperDraw(hc, 8u)) * 2.0 - 1.0, d = vec2(paperDraw(hd, 0u), paperDraw(hd, 8u)) * 2.0 - 1.0;\r
  float n00 = a.x * p.x + a.y * p.y, n10 = b.x * (p.x - 1.0) + b.y * p.y, n01 = cc.x * p.x + cc.y * (p.y - 1.0), n11 = d.x * (p.x - 1.0) + d.y * (p.y - 1.0);\r
  float k = n00 - n10 - n01 + n11;\r
  float u = quintic(p.x), v = quintic(p.y);\r
  return n00 + u * (n10 - n00) + v * (n01 - n00) + u * v * k;\r
}\r
\r
// forest.rs stand_mosaic: (glade, threshold).\r
vec2 paperMosaic(vec2 world, uint seed) {\r
  float fine = paperForestNoise(world / uPaperMarks_mosaicFineWavelength, ivec2(0), seed);\r
  float broad = uPaperMarks_mosaicBroadWavelength;\r
  float n = paperForestNoise(vec2((world.x * 0.83 + world.y * -0.21) / broad + 43.1, (world.x * 0.39 + world.y * 1.27) / broad - 17.7), ivec2(7919, -4421), seed);\r
  float glade = 0.5 * fine + 0.866 * n;\r
  float index = clamp(glade * 0.6 + 0.5, 0.0, 1.0) * 16.0;\r
  int i = min(int(index), 15);\r
  float low = uPaperPatchCdf[i];\r
  return vec2(glade, low + (uPaperPatchCdf[i + 1] - low) * (index - float(i)));\r
}\r
\r
// symbols.rs WoodSymbols::mark. \`reach\` (metres from \`world\`) rejects the cell before the occupation lookups when\r
// Mark::paint would leave this pixel untouched anyway.\r
// \`scale\` is the LOD lattice factor (1 at true size): each level draws its own marks.\r
PaperMark paperMark(ivec2 cell, vec2 world, float reach, float scale) {\r
  uint salt = uPaperSeed ^ uPaperMarks_salt ^ (uint(scale) - 1u) * 0x9e3779b9u;\r
  uint placement = fhash(ivec3(cell, 1201), salt);\r
  uint species = fhash(ivec3(cell, 1202), salt);\r
  if (paperByte(species, 0u) >= uPaperDensity) return paperNoMark();\r
  vec2 centre = (vec2(cell) + 0.15 + 0.7 * vec2(paperByte(placement, 0u), paperByte(placement, 8u))) * PAPER_SPACING * scale;\r
  if (max(abs(world.x - centre.x), abs(world.y - centre.y)) > reach) return paperNoMark();\r
  float size = paperByte(placement, 16u);\r
  float radius = (size > 0.94 ? 7.8 : 4.7 + 3.5 * size * size) * scale;\r
  Occupation o = occAt(centre);\r
  if (o.woods < radius * 1.2 || o.clearing || paperMarkless(o.cls)) return paperNoMark();\r
  vec2 mosaic = paperMosaic(centre, uPaperSeed);\r
  if (mosaic.y >= rmix(0.78, 0.95, sm(0.0, 24.0 * scale, o.woods))) return paperNoMark();\r
  float pick = paperByte(species, 24u);\r
  bool needle = uPaperTrees.x > 0.0 && paperByte(species, 8u) < clamp(uPaperTrees.x + 0.9 * mosaic.x, 0.0, 1.0);\r
  bool palm = !needle && pick < uPaperTrees.y;\r
  bool larch = needle && pick < uPaperTrees.z;\r
  bool deciduous = larch || (!needle && !palm);\r
  bool bare = deciduous && paperByte(placement, 24u) >= uPaperSeason.x;\r
  // Heath and the small crowns of a stand's edge are shrubs.\r
  bool shrub = !needle && !palm && (o.cls == 6 || (size < 0.12 && o.woods < 18.0 * scale));\r
  int kind = bare ? PAPER_BARE : needle ? PAPER_NEEDLE : palm ? PAPER_PALM : shrub ? PAPER_SHRUB : PAPER_BROADLEAF;\r
  float tone = paperByte(fhash(ivec3(cell, 1203), salt), 0u);\r
  vec3 fill = paperMix(uPaperFill, uPaperInk, 0.06 + 0.32 * tone);\r
  if (deciduous && !bare) {\r
    vec3 fall = larch || pick < 0.34 ? uPaperMarks_autumnGold : pick < 0.68 ? uPaperMarks_autumnRust : uPaperMarks_autumnRed;\r
    fill = paperMix(fill, fall, 0.6 * uPaperSeason.y);\r
    fill = paperMix(fill, uPaperMarks_spring, 0.32 * uPaperSeason.w);\r
  }\r
  return PaperMark(true, centre, radius, kind, fill, paperByte(species, 16u));\r
}\r
\r
// One brush of the atlas at crown-local coordinates (crown radius 1): (ink, fill), bilinear within its cell, zero outside.\r
vec2 paperBrush(int level, int brush, vec2 local) {\r
  vec2 uv = 0.5 + local * (0.5 * PAPER_BRUSH_SPAN);\r
  if (any(lessThan(uv, vec2(0.0))) || any(greaterThanEqual(uv, vec2(1.0)))) return vec2(0.0);\r
  int cell = 8 << level;\r
  ivec2 origin = ivec2(brush % 16 * cell, brush / 16 * cell + uPaperBrushRows * 8 * ((1 << level) - 1));\r
  vec2 g = uv * float(cell) - 0.5, g0 = floor(g), t = g - g0;\r
  ivec2 a = origin + clamp(ivec2(g0), 0, cell - 1), b = origin + clamp(ivec2(g0) + 1, 0, cell - 1);\r
  vec2 p = texelFetch(uPaperBrushes, a, 0).rg, q = texelFetch(uPaperBrushes, ivec2(b.x, a.y), 0).rg, r = texelFetch(uPaperBrushes, ivec2(a.x, b.y), 0).rg, u = texelFetch(uPaperBrushes, b, 0).rg;\r
  return mix(mix(p, q, t.x), mix(r, u, t.x), t.y);\r
}\r
\r
// Mark::paint with the parchment brushes: the family of the mark's kind (a broadleaf now and then as a clump of crowns), a\r
// variant and a turn of its own, the crown fill shaded from the north-west and the engraved ink over it.\r
vec3 paperMarkPaint(PaperMark m, vec3 color, vec2 world, float fp, float visible) {\r
  vec2 local = (world - m.centre) / m.radius;\r
  if (max(abs(local.x), abs(local.y)) > 1.0 / PAPER_BRUSH_SPAN + fp / m.radius) return color;\r
  int family = m.kind == PAPER_NEEDLE ? 1 : m.kind == PAPER_BARE ? 2 : m.kind == PAPER_PALM ? 3 : m.kind == PAPER_SHRUB ? 4 : fract(m.variant * 5.3) < 0.18 ? 5 : 0;\r
  vec2 range = uPaperBrushFamily[family];\r
  int brush = int(range.x) + int(fract(m.variant * 7.13) * range.y);\r
  float turn = fract(m.variant * 3.71) * 6.2831855;\r
  vec2 cs = vec2(cos(turn), sin(turn));\r
  int level = clamp(int(floor(log2(2.0 * m.radius / (PAPER_BRUSH_SPAN * fp) / 8.0) + 0.5)), 0, 3);\r
  vec2 b = paperBrush(level, brush, vec2(cs.x * local.x + cs.y * local.y, cs.x * local.y - cs.y * local.x));\r
  if (b.x + b.y <= 0.0) return color;\r
  float shade = sm(-0.75, 0.8, local.x + local.y);\r
  float snow = uPaperSeason.z * (1.0 - shade) * 0.65;\r
  vec3 fill = paperMix(paperMix(m.fill, uPaperInk, 0.4 * shade), uPaperMarks_snow, snow);\r
  color = paperMix(color, fill, 0.9 * visible * b.y);\r
  return paperMix(color, uPaperInk, 0.9 * visible * b.x);\r
}\r
\r
// WoodSymbols::paint, plain drawing: the marks of the 5 x 5 cells around this pixel's cell, in the cache's push order\r
// (rows, then columns), on the LOD level of the footprint; over the last part of each octave the next, coarser level fades\r
// in as this one fades out. One flattened loop over both levels, one inlined mark body.\r
vec3 paperMarks(vec3 color, vec2 world, float fp, float visible) {\r
  float octave = max(log2(fp / PAPER_MARK_TRUE), 0.0);\r
  float level = floor(octave);\r
  float next = sm(0.6, 1.0, octave - level);\r
  for (int i = 0; i < 50 + uLoopZero; i++) {\r
    int lv = i / 25;\r
    float weight = lv == 0 ? 1.0 - next : next;\r
    if (weight <= 0.0) continue;\r
    float scale = exp2(level + float(lv));\r
    ivec2 cell = ivec2(floor(world / (PAPER_SPACING * scale)));\r
    int k = i - 25 * lv;\r
    // Mark::paint's reach in metres, with a margin so the exact test in paperMarkPaint decides.\r
    PaperMark m = paperMark(cell + ivec2(k % 5 - 2, k / 5 - 2), world, PAPER_MAX_TREE_REACH * scale + fp + 0.01, scale);\r
    if (m.alive) color = paperMarkPaint(m, color, world, fp, visible * weight);\r
  }\r
  return color;\r
}\r
`,$o=`// Tile pass "paper-marks" (plain wood marks, footprints under PAPER_MARK_FOOTPRINT): oPaperMarks0 = albedo rgb after the marks.\r
void main() {\r
  vec3 color = uintBitsToFloat(tPaper0().rgb);\r
  float land = uintBitsToFloat(tPaper1().w);\r
  vec2 world = bakeWorld();\r
  float fp = bakeFootprint();\r
  float visible = paperMarkVisibility(fp);\r
  if (land > 0.0 && visible > 0.0) {\r
    Occupation o = occAt(world);\r
    if (paperWooded(o, fp) && o.woods > 0.0) color = paperMarks(color, world, fp, visible);\r
  }\r
  oPaperMarks0 = uvec4(floatBitsToUint(color), 0u);\r
}\r
`,Vo=`// symbols/scalloped.rs: engraved scalloped wood marks (WoodSymbols::scalloped_mark, Mark::paint_scalloped). The Rust\r
// code mixes f64 hashes into the marks; the integer parts are reproduced exactly with uint arithmetic, the rest in f32.\r
\r
// ((brush_hash(seed, 0, 0, 101) as u64 * 0x7fff_ffff) >> 32) as u32, computed on the CPU.\r
uniform uint uPaperScallopSalt;\r
// Silhouettes: row = species * 24 + variant (species 1 = needle); columns 0..71 the ring radii, 72 the x stretch, 73 the\r
// needle radius of that variant. Built in f64 on the CPU like the Rust OnceLock table.\r
uniform highp sampler2D uPaperSilhouettes;\r
// species_noise lattice hashes (f64 sin, so precomputed): one texture per octave (frequency 1 and 3.1 per 420 m) and\r
// their integer lattice origins (xy for the first, zw for the second).\r
uniform highp sampler2D uPaperSpecies1;\r
uniform highp sampler2D uPaperSpecies3;\r
uniform ivec4 uPaperSpeciesOrigin;\r
\r
const float PAPER_TAU = 6.2831855;\r
\r
// scalloped.rs field_hash as the raw u32 (the f64 value is h / 2^32, so comparisons can stay on the integers).\r
uint paperFieldHash(ivec2 c, uint salt) {\r
  uint h = uint(c.x) * 374761393u + uint(c.y) * 668265263u + salt * 2246822519u;\r
  h = (h ^ (h >> 13)) * 1274126177u;\r
  return h ^ (h >> 16);\r
}\r
\r
float paperUnitHash(uint h) {\r
  return float(h) / 4294967296.0;\r
}\r
\r
// h * m as (high, low) words for m < 2^16 (GLSL ES 3.00 has no umulExtended): floors of h / 2^32 * m stay exact.\r
uvec2 paperWide(uint h, uint m) {\r
  uint low = (h & 0xffffu) * m;\r
  uint high = (h >> 16) * m;\r
  uint lo = (high << 16) + low;\r
  return uvec2((high >> 16) + (lo < low ? 1u : 0u), lo);\r
}\r
\r
// The f64 candidate point of a cell: (cell + field_hash) * SPACING.\r
vec2 paperScallopPoint(ivec2 c) {\r
  return vec2(c) * PAPER_SPACING + vec2(float(paperFieldHash(c, uPaperScallopSalt)), float(paperFieldHash(c, uPaperScallopSalt + 7u))) * (PAPER_SPACING / 4294967296.0);\r
}\r
\r
// floor(point * 1000 + 0.5) as i64 as u32 for one axis of a candidate point, exactly: 6000 * cell + round(6000 * h / 2^32).\r
uint paperMillimetres(int cell, uint h) {\r
  uvec2 w = paperWide(h, 6000u);\r
  return uint(cell) * 6000u + w.x + (w.y >= 0x80000000u ? 1u : 0u);\r
}\r
\r
// scalloped.rs brush_hash on integer millimetres.\r
uint paperBrushHash(uint seed, uint x, uint y, uint salt) {\r
  uint h = (seed ^ x) * 0x85ebca6bu;\r
  h = (h ^ y ^ salt) * 0xc2b2ae35u;\r
  return h ^ (h >> 16);\r
}\r
\r
// One species_noise octave: bilinear smoothstep interpolation of the precomputed lattice hashes.\r
float paperSpeciesOctave(highp sampler2D lattice, ivec2 origin, vec2 p) {\r
  vec2 b = floor(p);\r
  vec2 t = p - b;\r
  vec2 u = t * t * (3.0 - 2.0 * t);\r
  ivec2 i = clamp(ivec2(b) - origin, ivec2(0), textureSize(lattice, 0) - 2);\r
  float top = texelFetch(lattice, i, 0).r * (1.0 - u.x) + texelFetch(lattice, i + ivec2(1, 0), 0).r * u.x;\r
  float bottom = texelFetch(lattice, i + ivec2(0, 1), 0).r * (1.0 - u.x) + texelFetch(lattice, i + 1, 0).r * u.x;\r
  return top * (1.0 - u.y) + bottom * u.y;\r
}\r
\r
// scalloped.rs species_noise\r
float paperSpeciesNoise(vec2 point) {\r
  return 0.65 * paperSpeciesOctave(uPaperSpecies1, uPaperSpeciesOrigin.xy, point / 420.0) + 0.35 * paperSpeciesOctave(uPaperSpecies3, uPaperSpeciesOrigin.zw, point * 3.1 / 420.0);\r
}\r
\r
// scalloped.rs scalloped_mark: size class of a cell (also the cheap reach bound of the search).\r
float paperScallopScale(ivec2 c) {\r
  float size = paperUnitHash(paperFieldHash(c, uPaperScallopSalt + 23u));\r
  return size > 0.94 ? 1.35 + (size - 0.94) * 4.0 : 0.72 + 0.55 * size * size;\r
}\r
\r
// scalloped.rs WoodSymbols::scalloped_mark\r
PaperMark paperScallopMark(ivec2 c) {\r
  uint salt = uPaperScallopSalt;\r
  vec2 point = paperScallopPoint(c);\r
  Occupation o = occAt(point);\r
  float scale = paperScallopScale(c);\r
  uint pickHash = paperFieldHash(c, salt + 29u);\r
  float pick = paperUnitHash(pickHash);\r
  float depth = sm(0.0, 7.5 * max(o.cell, 0.01), o.woods);\r
  if (o.woods < 6.1 * scale || o.clearing || paperMarkless(o.cls) || pick >= uPaperDensity * (0.65 + 0.35 * depth)) return paperNoMark();\r
  // A higher-priority neighbour closer than 4.5 m suppresses this candidate.\r
  uint priority = paperFieldHash(c, salt + 17u);\r
  for (int i = 0; i < 9 + uLoopZero; i++) {\r
    ivec2 n = c + ivec2(i % 3 - 1, i / 3 - 1);\r
    if (paperFieldHash(n, salt + 17u) >= priority) continue;\r
    vec2 d = point - paperScallopPoint(n);\r
    if (d.x * d.x + d.y * d.y < 20.25) return paperNoMark();\r
  }\r
  bool needle = false;\r
  if (uPaperTrees.x > 0.0) {\r
    // (pick * 53.3).fract() with pick = h / 2^32: ((h * 533) mod (10 * 2^32)) / (10 * 2^32).\r
    uvec2 w = paperWide(pickHash, 533u);\r
    float fraction = (float(w.x % 10u) + float(w.y) / 4294967296.0) / 10.0;\r
    needle = fraction < clamp(uPaperTrees.x + (paperSpeciesNoise(point) - 0.5) * 1.3, 0.0, 1.0);\r
  }\r
  int variant = int(paperWide(pickHash, 24u).x);\r
  uint brush = paperBrushHash(uPaperSeed, paperMillimetres(c.x, paperFieldHash(c, salt)), paperMillimetres(c.y, paperFieldHash(c, salt + 7u)), 83u);\r
  uint tone = paperWide(brush, 12u).x;\r
  vec3 base = paperMix(uPaperFill, uPaperInk, 0.06 + float(tone % 4u) * 0.075);\r
  float radius = scale * (needle ? texelFetch(uPaperSilhouettes, ivec2(73, 24 + variant), 0).r : 6.1);\r
  return PaperMark(true, point, radius, needle ? PAPER_NEEDLE : PAPER_BROADLEAF, needle ? paperMix(base, uPaperInk, 0.38) : base, float(variant));\r
}\r
\r
// 1 - smooth(-edge, edge, |q - offset| - radius * scale): one lobe of the silhouette.\r
float paperLobe(vec2 q, float radius, float edge, float scale, vec2 offset) {\r
  return 1.0 - sm(-edge, edge, length(q - offset) - radius * scale);\r
}\r
\r
// scalloped.rs Mark::paint_scalloped\r
vec3 paperScallopPaint(PaperMark m, vec3 color, vec2 world, float fp, float visible) {\r
  vec2 q = (world - m.centre) / m.radius;\r
  float edge = max(0.5 * fp / m.radius, 0.02);\r
  if (max(abs(q.x), abs(q.y)) >= 1.32 + edge) return color;\r
  bool needle = m.kind == PAPER_NEEDLE;\r
  int row = (needle ? 24 : 0) + int(m.variant);\r
  q.x /= texelFetch(uPaperSilhouettes, ivec2(72, row), 0).r;\r
  float turn = atan(q.y, q.x) / PAPER_TAU;\r
  float phase = (turn - floor(turn)) * 72.0;\r
  int at = int(phase) % 72;\r
  float radius = rmix(texelFetch(uPaperSilhouettes, ivec2(at, row), 0).r, texelFetch(uPaperSilhouettes, ivec2((at + 1) % 72, row), 0).r, phase - floor(phase));\r
  float body = paperLobe(q, radius, edge, 1.0, vec2(0.0));\r
  vec3 dark = paperMix(m.fill, uPaperInk, needle ? 0.55 : 0.50);\r
  vec3 light = paperMix(m.fill, uPaperFill, needle ? 0.32 : 0.38);\r
  color = paperMix(color, uPaperInk, visible * (needle ? 0.28 : 0.22) * paperLobe(q, radius, edge, 1.0, vec2(0.12, 0.16)));\r
  color = paperMix(color, m.fill, visible * 0.96 * body);\r
  color = paperMix(color, dark, visible * 0.57 * body * paperLobe(q, radius, edge, 0.82, vec2(0.14, 0.16)));\r
  color = paperMix(color, light, visible * (needle ? 0.5 : 0.82) * body * paperLobe(q, radius, edge, 0.60, vec2(-0.19, -0.19)));\r
  if (uPaperSeason.z > 0.0) color = paperMix(color, uPaperScallops_snow, visible * 0.8 * uPaperSeason.z * body * paperLobe(q, radius, edge, 0.7, vec2(-0.15, -0.17)));\r
  if (needle) {\r
    color = paperMix(color, dark, visible * 0.6 * paperLobe(q, radius, edge, 0.30, vec2(0.03, 0.04)));\r
  } else {\r
    float diagonal = (q.x + q.y) * 0.70710677;\r
    // Rust f32::round: halves away from zero.\r
    float steps = (diagonal - 0.30) / 0.15;\r
    float line = clamp(sign(steps) * floor(abs(steps) + 0.5), 0.0, 2.0) * 0.15 + 0.30;\r
    float hatch = (1.0 - sm(0.018, 0.018 + edge, abs(diagonal - line))) * paperLobe(q, radius, edge, 0.78, vec2(0.0));\r
    color = paperMix(color, uPaperInk, visible * 0.42 * hatch);\r
  }\r
  float rim = (1.0 - sm(0.025, 0.025 + edge, abs(length(q) - radius))) * (needle ? 0.30 : 0.66);\r
  return paperMix(color, uPaperInk, visible * rim);\r
}\r
\r
// The cache's (centre y, centre x) order; the cell index keeps equal keys totally ordered.\r
bool paperBefore(vec3 a, vec3 b) {\r
  return a.x < b.x || (a.x == b.x && (a.y < b.y || (a.y == b.y && a.z < b.z)));\r
}\r
\r
// WoodSymbols::paint, scalloped drawing: the 7 x 7 cells around this pixel's cell, painted in the cache's order (centre y,\r
// then x). Candidates beyond the paint reach are left out first (they could not paint); the rest are visited by\r
// repeated minimum selection, so the heavy mark body is inlined once and no array is sorted.\r
vec3 paperScallops(vec3 color, vec2 world, float fp, float visible) {\r
  ivec2 cell = ivec2(floor(world / PAPER_SPACING));\r
  uvec2 near = uvec2(0u);\r
  for (int i = 0; i < 49 + uLoopZero; i++) {\r
    ivec2 c = cell + ivec2(i % 7 - 3, i / 7 - 3);\r
    vec2 d = abs(world - paperScallopPoint(c));\r
    // Largest radius of this candidate (needle radii stay below 6.1 * scale) and paint_scalloped's reach test.\r
    float r = paperScallopScale(c) * 6.1;\r
    if (max(d.x, d.y) >= 1.32 * r + max(0.5 * fp, 0.02 * r) + 0.01) continue;\r
    if (i < 32) near.x |= 1u << uint(i);\r
    else near.y |= 1u << uint(i - 32);\r
  }\r
  // Each round paints the first remaining candidate and drops it from the set.\r
  for (int visit = 0; visit < 49 + uLoopZero; visit++) {\r
    if (near == uvec2(0u)) break;\r
    vec3 best = vec3(1e30);\r
    int first = 0;\r
    for (int i = 0; i < 49 + uLoopZero; i++) {\r
      uvec2 bit = i < 32 ? uvec2(1u << uint(i), 0u) : uvec2(0u, 1u << uint(i - 32));\r
      if ((near & bit) == uvec2(0u)) continue;\r
      vec2 p = paperScallopPoint(cell + ivec2(i % 7 - 3, i / 7 - 3));\r
      vec3 key = vec3(p.y, p.x, float(i));\r
      if (paperBefore(key, best)) {\r
        best = key;\r
        first = i;\r
      }\r
    }\r
    near &= ~(first < 32 ? uvec2(1u << uint(first), 0u) : uvec2(0u, 1u << uint(first - 32)));\r
    PaperMark m = paperScallopMark(cell + ivec2(first % 7 - 3, first / 7 - 3));\r
    if (m.alive) color = paperScallopPaint(m, color, world, fp, visible);\r
  }\r
  return color;\r
}\r
`,Ko=`// Tile pass "paper-scallops" (scalloped wood marks, footprints under 4 m): oPaperScallops0 = albedo rgb after the marks.\r
void main() {\r
  vec3 color = uintBitsToFloat(tPaper0().rgb);\r
  float land = uintBitsToFloat(tPaper1().w);\r
  vec2 world = bakeWorld();\r
  float fp = bakeFootprint();\r
  float visible = paperScallopVisibility(fp);\r
  if (land > 0.0 && visible > 0.0) {\r
    Occupation o = occAt(world);\r
    if (paperWooded(o, fp) && o.woods > 0.0) color = paperScallops(color, world, fp, visible);\r
  }\r
  oPaperScallops0 = uvec4(floatBitsToUint(color), 0u);\r
}\r
`,Zo=`// symbols.rs WoodSymbols: parameters, the wood wash and the Mark shared by the plain and scalloped drawings.\r
\r
uniform vec4 uPaperWash; // wash rgb, wash opacity\r
uniform vec3 uPaperFill;\r
uniform vec3 uPaperInk;\r
uniform float uPaperDensity;\r
uniform vec4 uPaperSeason; // leaf, autumn, snow, spring\r
uniform vec3 uPaperTrees; // conifer, palm, larch\r
\r
const float PAPER_SPACING = 6.0;\r
\r
// symbols.rs Crown kinds of a Mark.\r
const int PAPER_BROADLEAF = 0;\r
const int PAPER_NEEDLE = 1;\r
const int PAPER_BARE = 2;\r
const int PAPER_PALM = 3;\r
\r
struct PaperMark {\r
  bool alive;\r
  vec2 centre;\r
  float radius;\r
  int kind;\r
  vec3 fill;\r
  float variant;\r
};\r
\r
PaperMark paperNoMark() {\r
  return PaperMark(false, vec2(0.0), 1.0, PAPER_BROADLEAF, vec3(0.0), 0.0);\r
}\r
\r
// WoodSymbols::paint early exit: outside the woods, orchards and clearings get neither wash nor marks.\r
bool paperWooded(Occupation o, float fp) {\r
  return !(o.woods <= -0.5 * fp || o.cls == 4 || o.clearing);\r
}\r
\r
// Occupation classes that never carry a wood mark: orchard, garden, building, lane, farmstead clearing, hard.\r
bool paperMarkless(int cls) {\r
  return cls == 4 || cls == 5 || cls == 8 || cls == 9 || cls == 11 || cls == 12;\r
}\r
\r
// One wash layer: channel *= mix(1, wash, inside * depth * opacity * wash_opacity).\r
vec3 paperWashLayer(vec3 color, float inside, float depth, float opacity) {\r
  float weight = inside * depth * opacity * uPaperWash.w;\r
  return color * (1.0 + (uPaperWash.rgb - 1.0) * weight);\r
}\r
\r
// WoodSymbols::paint, the five deepening wash layers.\r
vec3 paperWash(vec3 color, Occupation o, float fp) {\r
  float woods = o.woods;\r
  float inside = clamp(0.5 + woods / fp, 0.0, 1.0);\r
  float ds = min(7.5 * o.cell / 84.0, 1.0);\r
  color = paperWashLayer(color, inside, 1.0, 0.18);\r
  color = paperWashLayer(color, inside, sm(4.0 * ds, 12.0 * ds, woods), 0.2);\r
  color = paperWashLayer(color, inside, sm(10.0 * ds, 30.0 * ds, woods), 0.24);\r
  color = paperWashLayer(color, inside, sm(18.0 * ds, 54.0 * ds, woods), 0.32);\r
  return paperWashLayer(color, inside, sm(28.0 * ds, 84.0 * ds, woods), 0.46);\r
}\r
\r
// Plain marks fade out over the last quarter before PAPER_MARK_FOOTPRINT.\r
float paperMarkVisibility(float fp) {\r
  return 1.0 - sm(0.75 * PAPER_MARK_FOOTPRINT, PAPER_MARK_FOOTPRINT, fp);\r
}\r
\r
// Scalloped marks fade out between 3.125 and 4 m per pixel (symbols.rs).\r
float paperScallopVisibility(float fp) {\r
  return 1.0 - sm(3.125, PAPER_SCALLOP_FOOTPRINT, fp);\r
}\r
`,X={ground:Go,marks:$o,scallops:Ko,finish:No},Lr=128,Tr=4,me=Math.fround;function Pe(e){const r=e.recipe.paper.symbols;return!r||!e.source.occupation?0:e.modelledTrees?3:r.drawing==="scalloped"?2:1}const je=new WeakMap;function Yo(e){let r=je.get(e);if(!r){let n=1/0,a=-1/0;for(const t of e)t<n&&(n=t),t>a&&(a=t);r=[n,a],je.set(e,r)}return r}const Ge=.3,Ue=new WeakMap;function Xo(e,r,n){const a=`${r}:${n}`;let t=Ue.get(e);const o=t?.get(a);if(o!==void 0)return o;const p=new Uint32Array(1024),i=Math.max(n-r,1);let s=0;for(const c of e)c>r&&(p[Math.min(1023,Math.floor((c-r)/i*1024))]++,s++);let l=1;for(let c=0,u=0;c<1024&&s;c++)if(u+=p[c],u*2>=s){l=(c+.5)/1024;break}let d=0;if(l<Ge){let c=.001,u=1e5;for(let v=0;v<60;v++)d=Math.sqrt(c*u),Math.log1p(d*l)/Math.log1p(d)<Ge?c=d:u=d}return t||Ue.set(e,t=new Map),t.set(a,d),d}const Jo=e=>e.paper.hatch&&e.paper.hatch.amount>0?e.paper.hatch:void 0,Qo={name:"paperCommon",glsl:qo,requires:["noise"],inputs:[],uniforms:e=>({uPaperColor:e.recipe.paper.color,uPaperSeed:e.recipe.paper.seed>>>0,uPaperSymbols:Pe(e)})},es={name:"paperWoods",glsl:Zo,requires:["paperCommon","landUse"],inputs:["occupation"],uniforms:({recipe:e})=>{const r=e.paper.symbols;return r?{uPaperWash:[...r.wash,r.washOpacity],uPaperFill:r.fill,uPaperInk:r.ink,uPaperDensity:r.density,uPaperSeason:[r.leaf,r.autumn,r.snow,r.spring],uPaperTrees:[r.conifer,r.palm,r.larch]}:{}}},rs={name:"paperGround",glsl:jo,requires:["paperCommon","paperWoods"],inputs:["height","coast"],uniforms:({recipe:e,source:r})=>{const n=e.paper,a=Jo(e),t=me(r.height.width),o=new Array(8).fill(0),p=new Array(24).fill(0);n.ramp.forEach(([s,l],d)=>{o[d]=s,p.splice(d*3,3,...l)});const i=n.ramp.length&&n.heightRange?n.heightRange:Yo(r.height.data);return{uPaperRampCount:n.ramp.length,uPaperRampAt:o,uPaperRampColor:p,uPaperRange:i,uPaperCurve:n.ramp.length&&!n.elevation?Xo(r.height.data,Math.max(i[0],0),i[1]):0,uPaperElevation:Number(n.elevation),uPaperCoast:+(!!r.coast&&!n.cavern),uPaperRelief:+(n.shade>0||!!a),uPaperShade:n.shade,uPaperGrain:[n.grain,Math.max(me(t/1024),.4)],uPaperHatch:a?[...a.ink,a.amount]:[0,0,0,0],uPaperPeriod:Math.max(me(t/250),5),uPaperWinter:n.winter?n.winter.terms:[0,0,0,0],uPaperWinterInk:n.winter?[...n.winter.ink,n.winter.low]:[0,0,0,-1]}}},ns=[0,0,1e-4,.001,.0085,.0401,.1202,.2729,.5009,.7274,.8801,.9598,.9914,.999,.9999,1,1],as=["broadleaf","conifer","dead","palm","shrub","clump"].flatMap(e=>[Ee[e].first,Ee[e].count]),ts={name:"paperMarks",glsl:Be.declarations+Uo,requires:["paperWoods"],inputs:[],uniforms:({recipe:e})=>({uPaperPatchCdf:ns,uPaperBrushFamily:as,uPaperBrushRows:Zr,...Be.uniforms(e.params)}),textures:()=>[Yr()]};function $e(e,r,n){let a=Math.imul(e,374761393)+Math.imul(r,668265263)+Math.imul(n,2246822519)>>>0;return a=Math.imul(a^a>>>13,1274126177)>>>0,((a^a>>>16)>>>0)/4294967296}function os(e){let r=Math.imul(e>>>0,2246822507)>>>0;return r=Math.imul(r^101,3266489909)>>>0,r=(r^r>>>16)>>>0,Number(BigInt(r)*0x7fffffffn>>32n)>>>0}const re=24,j=72,ve=j+2;let we;function ss(){if(we)return we;const e=2*Math.PI,r=new Float32Array(ve*2*re);for(let n=0;n<2;n++)for(let a=0;a<re;a++){const t=d=>$e(a,n===0?101:307,d),[o,p,i,s]=n===0?[t(4)*e,t(7)*e,7+Math.floor(t(6)*4),1+.12*t(5)]:[t(3)*e,t(5)*e,9+Math.floor(t(2)*4),1+.1*t(6)],l=(n*re+a)*ve;for(let d=0;d<j;d++){const c=d*e/j,u=t(40+Math.floor(d*i/j)),v=Math.abs(Math.sin(c*i*.5+o));r[l+d]=n===0?(.8+.1*Math.sin(c*2+p)+.06*Math.sin(c*3+o)+.05*u)*(.8+.2*v**.4):(.86+.07*Math.sin(c*2+p)+.04*Math.sin(c*3+o)+.04*u)*(.93+.07*v**.6)}r[l+j]=s,r[l+j+1]=4.7*(.92+.16*$e(a,307,1))}return we={name:"uPaperSilhouettes",width:ve,height:2*re,format:"r32f",data:r,filter:"nearest"}}const Ve=new WeakMap,is={textures:["uPaperSpecies1","uPaperSpecies3"].map(e=>({name:e,width:2,height:2,format:"r32f",data:new Float32Array(4),filter:"nearest"})),origin:[0,0,0,0]};function Ke(e){if(!e)return is;let r=Ve.get(e);if(r)return r;const n=[],a=[];for(const[t,o]of[["uPaperSpecies1",1],["uPaperSpecies3",3.1]]){const p=[e.x,e.y].map(d=>Math.floor(d*o/420)-1),i=Math.max(...[e.x,e.y].map((d,c)=>Math.floor((d+e.width)*o/420)+2-p[c]+1)),s=new Float32Array(i*i),l=(9+o*13)*74.7;for(let d=0;d<i;d++)for(let c=0;c<i;c++){const u=Math.sin((p[0]+c)*127.1+(p[1]+d)*311.7+l)*43758.5453;s[d*i+c]=u-Math.floor(u)}n.push(p[0],p[1]),a.push({name:t,width:i,height:i,format:"r32f",data:s,filter:"nearest"})}return r={textures:a,origin:n},Ve.set(e,r),r}const ls={name:"paperScallops",glsl:Ie.declarations+Vo,requires:["paperWoods"],inputs:[],uniforms:({recipe:e,source:r})=>({uPaperScallopSalt:os(e.paper.seed),uPaperSpeciesOrigin:Ke(r.occupation).origin,...Ie.uniforms(e.params)}),textures:({source:e})=>[ss(),...Ke(e.occupation).textures]},cs={name:"paperFinish",glsl:Oe.declarations+Do,requires:["paperCommon"],inputs:["cave"],uniforms:({recipe:e,source:r})=>{const n=e.paper.cavern;return{uPaperCavern:n&&r.cave?[...n.color,1]:[0,0,0,0],uPaperMinerals:n?["natural","blue","none"].indexOf(n.minerals):0,...Oe.uniforms(e.params)}}},ds=Object.freeze(Object.defineProperty({__proto__:null,PAPER_MARK_FOOTPRINT:Lr,PAPER_PASS_MAINS:X,PAPER_SCALLOP_FOOTPRINT:Tr,paperCommon:Qo,paperFinish:cs,paperGround:rs,paperMarks:ts,paperScallops:ls,paperSymbolMode:Pe,paperWoods:es},Symbol.toStringTag,{value:"Module"})),ps=`// variants/multiscale.rs brush(): the seeded brush silhouette (coverage) and luminance (ink) of a crown candidate. With the\r
// brushed Multiscale look (render3d-brush) ForestTile's Hit::add takes its alpha and ink from here instead of the crown outline.\r
uniform float uBrushCrowns; // 1 for Appearance::Multiscale { brushes: true } (Appearance::forest_brushes)\r
\r
vec2 brushCrown(vec2 delta, float radius, float spacing, float aa, uint id, bool needle) {\r
  float extent = min(1.22 * radius, 1.12 * spacing);\r
  vec2 local = delta / max(extent, 0.001);\r
  if (max(abs(local.x), abs(local.y)) > 1.0) return vec2(0.0, 0.5);\r
  if ((id & 1u) != 0u) local.x = -local.x;\r
  vec2 q = vec2(local.x * (needle ? 1.24 : 1.03), local.y - 0.025);\r
  float coarse = noise3(vec3(3.5 * q, 0.0), id), fine = noise3(vec3(10.0 * q, 0.0), id + 1u);\r
  float softness = clamp(aa / extent, 0.04, 0.5);\r
  float edge = 0.79 + 0.16 * coarse + 0.04 * fine - length(q);\r
  return vec2(sm(-softness, softness, edge), clamp(0.54 + 0.17 * coarse + 0.05 * fine - 0.11 * q.y, 0.0, 1.0));\r
}\r
`,fs={name:"physicalBrushCrown",glsl:ps,requires:["noise"],inputs:[],uniforms:({recipe:e})=>({uBrushCrowns:e.appearance?.kind==="multiscale"&&e.appearance.brushes?1:0})},us=Object.freeze(Object.defineProperty({__proto__:null,physicalBrushCrown:fs},Symbol.toStringTag,{value:"Module"})),hs=`// physical.rs: the appearance finish_land of Neural (with neural::blend_forest) and brushed Multiscale, between\r
// land-cover and water. Satellite and the diagnostics have none: the pass then copies the land-cover words unchanged.\r
\r
void landFinish(vec2 world, LandGround g, LandPaint p, inout LandSite site, inout Material m) {\r
  int look = uPhysicalLookKind;\r
  if (!site.inside || (look != 2 && look != 3)) return;\r
  float fp = bakeFootprint();\r
  bool field = mHasForestField();\r
  vec3 stand = field ? forestEnvironment(world) : vec3(0.0, uClimateSeason.y, 0.0);\r
  // The water-site words drop the LandSite fields water never reads; the finishes read them from the land words.\r
  site.beach = g.beach;\r
  site.waterCoverage = g.water;\r
  site.woodlandCover = lookWoodland() ? stand.x : 0.0;\r
  if (look == 2) {\r
    // neural::blend_forest over the macro ground the paint stage left (variant substrate: no paint, unit floor).\r
    lookBlendNeural(p.material, m, fp);\r
    lookFinishLand(site, lookLandClass(occAt(world), fp), m);\r
  } else {\r
    lookFinishLand(site, lookLandClass(occAt(world), fp), m);\r
  }\r
}\r
`,ms=`// Tile pass "land-cover" of the Physical looks: land.rs forest and zone finish into the water-site layout, as cover0..1 for land-finish.\r
void main() {\r
  ivec2 pixel = bakePixel();\r
  LandGround g = landUnpack(pixel);\r
  LandResult r = landForest(bakeWorld(), g, paintUnpack(pixel, g));\r
  waterSitePack(r.site, r.material, oCover0, oCover1);\r
}\r
`,vs=`// Tile pass "land-finish": the appearance finish over the land-cover words (cover0..1), written as the water-site words (oWater0..1).\r
void main() {\r
  uvec4 w0 = tCover0(), w1 = tCover1();\r
  if (uPhysicalLookKind == 2 || uPhysicalLookKind == 3) {\r
    LandSite site;\r
    Material m;\r
    waterSiteUnpack(w0, w1, site, m);\r
    ivec2 pixel = bakePixel();\r
    LandGround g = landUnpack(pixel);\r
    landFinish(bakeWorld(), g, paintUnpack(pixel, g), site, m);\r
    waterSitePack(site, m, w0, w1);\r
  }\r
  oWater0 = w0;\r
  oWater1 = w1;\r
}\r
`,Rr=vs,Mr=ms,ws={name:"landFinish",glsl:hs,requires:["noise","climate","relief","landUse","stand","regional","land","physicalLook","physicalLookFinish","pack","landRead","paintRead","paint","waterSite"],inputs:["forest","occupation"],uniforms:()=>({})},gs=Object.freeze(Object.defineProperty({__proto__:null,landCoverWordsPass:Mr,landFinish:ws,landFinishPass:Rr},Symbol.toStringTag,{value:"Module"})),bs=`// diagnostic.rs: the Diagnostic look colours (land-env) and its water finish (for C's water compose).\r
\r
// diagnostic.rs ramp: smooth steps through the stops (x = stop, yzw = colour), ending at the first stop above the value.\r
vec3 lookRamp(float value, vec4 s0, vec4 s1, vec4 s2, vec4 s3, vec4 s4, int count) {\r
  vec3 color = s0.yzw;\r
  float previous = s0.x;\r
  for (int i = 1; i < 5 + uLoopZero; i++) {\r
    if (i >= count) break;\r
    vec4 s = i == 1 ? s1 : i == 2 ? s2 : i == 3 ? s3 : s4;\r
    color = mix(color, s.yzw, sm(previous, s.x, value));\r
    if (value <= s.x) break;\r
    previous = s.x;\r
  }\r
  return color;\r
}\r
\r
// diagnostic.rs land. a = (temperature, sand, clay, organic), b = (mineral, rock, moisture, grass), c = (woody, leaf, needle, glacier).\r
vec3 lookDiagnostic(vec4 a, vec4 b, vec4 c, float snow) {\r
  int channel = uPhysicalLookChannel;\r
  if (channel == 0) {\r
    vec3 sand = mix(mineralPalette(b.x), vec3(0.80, 0.70, 0.49), a.y);\r
    vec3 soil = mix(sand, vec3(0.22, 0.18, 0.13), a.w);\r
    vec3 clay = mix(soil, vec3(0.62, 0.38, 0.26), 0.45 * sm(0.35, 0.7, a.z));\r
    return mix(clay, vec3(0.52, 0.52, 0.55), 0.7 * clamp(b.y, 0.0, 1.0));\r
  }\r
  if (channel == 1) return lookRamp(b.z, vec4(0.0, 0.72, 0.42, 0.12), vec4(0.5, 0.86, 0.72, 0.44), vec4(1.2, 0.45, 0.62, 0.30), vec4(2.2, 0.10, 0.48, 0.52), vec4(3.4, 0.05, 0.22, 0.50), 5);\r
  if (channel == 2) return vec3(b.w * 0.55, c.x * c.y, 0.16 + c.z * 0.6);\r
  vec3 ground = lookRamp(a.x, vec4(-10.0, 0.30, 0.36, 0.46), vec4(0.0, 0.20, 0.26, 0.30), vec4(10.0, 0.30, 0.34, 0.26), vec4(25.0, 0.55, 0.38, 0.22), vec4(0.0), 4);\r
  float frost = max(c.w, 0.5 * sm(-1.8, -8.0, a.x));\r
  return mix(mix(ground, vec3(0.62, 0.86, 0.96), frost), vec3(0.90, 0.96, 1.0), snow);\r
}\r
\r
// diagnostic.rs water (Appearance::finish_water): the vegetation and snow channels' water over the land albedo. For C's water stage.\r
void lookDiagnosticWater(Material land, inout Material wet) {\r
  if (uPhysicalLookKind != 1) return;\r
  int channel = uPhysicalLookChannel;\r
  vec3 open;\r
  if (channel == 2 && wet.liquid > 0.0) open = vec3(0.0, 0.0, 0.13);\r
  else if (channel == 3) open = vec3(0.08, 0.17, 0.24);\r
  else return;\r
  float cover = min(wet.liquid + wet.ice, 1.0);\r
  if (cover > 0.0) wet.albedo = mix(land.albedo, mix(open, vec3(0.85, 0.94, 1.0), wet.ice / cover), cover);\r
}\r
`,xs=`// The Neural and brushed Multiscale finishes (neural.rs finish_land / blend_forest, multiscale.rs finish_brushes). Not yet in a pass: land-cover is at its size budget, so they need a land-finish pass (B-report.md).\r
\r
// LandClassCover::sample: (open, clearing) shares of the retained occupation at this footprint.\r
vec2 lookLandClass(Occupation o, float fp) {\r
  float width = max(fp, 0.5 * o.cell);\r
  float open = o.cls == 4 || o.cls == 6 || o.cls == 10 ? 0.0 : clamp(o.open / width + 0.5, 0.0, 1.0);\r
  float clearing = o.clearing ? 1.0 : o.cls == 11 ? sm(-0.5 * width, 0.15 * width, o.open) : 0.0;\r
  return vec2(open, clearing);\r
}\r
\r
// Appearance::finish_land for Neural (neural::finish_land) and brushed Multiscale (multiscale::finish_brushes).\r
void lookFinishLand(LandSite site, vec2 landClass, inout Material m) {\r
  int kind = uPhysicalLookKind;\r
  float cover = site.woodlandCover;\r
  if (kind == 2) {\r
    vec3 natural = mix(vec3(1.0), mix(vec3(1.055, 1.050, 1.135), vec3(0.995, 0.985, 1.135), sm(0.65, 0.97, cover)), sm(0.17, 0.64, cover));\r
    vec3 pigment = mix(mix(natural, vec3(0.971, 0.974, 0.998), landClass.x), vec3(1.23, 1.16, 1.24), landClass.y);\r
    float filtered = sm(0.9, 4.0, site.footprint) * (1.0 - m.snow) * (1.0 - site.waterCoverage) * (1.0 - site.beach);\r
    m.albedo = mix(m.albedo, m.albedo * pigment, filtered);\r
  } else if (kind == 3 && uPhysicalLookBrushes != 0) {\r
    float wood = sm(0.22, 0.62, cover);\r
    float filtered = sm(0.7, 6.0, site.footprint) * (1.0 - m.snow);\r
    m.albedo = mix(m.albedo, vec3(0.65, 0.71, 0.50), mix(0.015, 0.045, filtered) * wood * sm(0.0, 0.32, m.canopy));\r
    vec3 natural = mix(vec3(0.950, 0.919, 0.981), vec3(1.003, 1.025, 0.971), wood);\r
    vec3 pigment = mix(mix(natural, vec3(1.002, 0.963, 1.014), landClass.x), vec3(1.16, 1.04, 1.23), landClass.y);\r
    m.albedo = mix(m.albedo, m.albedo * pigment, filtered * (1.0 - site.beach) * (1.0 - site.waterCoverage));\r
    m.height = mix(m.height, site.height, sm(0.0, 0.15, m.canopy));\r
  }\r
}\r
\r
// neural::blend_forest: Neural keeps its macro ground visible between the physical crowns.\r
void lookBlendNeural(Material ground, inout Material forest, float fp) {\r
  if (uPhysicalLookKind != 2) return;\r
  float cover = forest.canopy * (1.0 - sm(0.9, 4.0, fp));\r
  forest.albedo = mix(ground.albedo, forest.albedo, cover);\r
  forest.normal = normalize(mix(ground.normal, forest.normal, cover));\r
  forest.height = mix(ground.height, forest.height, cover);\r
  forest.roughness = mix(ground.roughness, forest.roughness, cover);\r
}\r
`,ks=`// variants/mod.rs Appearance of the Physical recipe as uniforms: one pass graph serves Satellite and its looks, and a look\r
// change re-binds uniforms. Kind: 0 none (Satellite), 1 Diagnostic, 2 Neural, 3 Multiscale. Painted satellite is Satellite\r
// washed with its paper at lighting time (materialLight.ts); only the cavern bakes a paper, in its own family.\r
uniform int uPhysicalLookKind;\r
uniform int uPhysicalLookChannel; // Diagnostic: 0 substrate, 1 moisture, 2 vegetation, 3 snow\r
uniform int uPhysicalLookBrushes; // Multiscale forest brushes\r
\r
// Neural and Multiscale replace the substrate and skip the occupation paint (land.rs variant_substrate).\r
bool lookVariantSubstrate() {\r
  return uPhysicalLookKind == 2 || uPhysicalLookKind == 3;\r
}\r
\r
// land.rs woodland_appearance: Neural or brushed Multiscale over the forest floor keep the stand cover and land classes.\r
bool lookWoodland() {\r
  return uLandForest.x > 0.0 && (uPhysicalLookKind == 2 || (uPhysicalLookKind == 3 && uPhysicalLookBrushes != 0));\r
}\r
\r
// land.rs physical_canopy: Satellite.\r
bool lookPhysicalCanopy() {\r
  return uLandForest.x > 0.0 && uPhysicalLookKind == 0;\r
}\r
\r
\r
\r
\r
// neural.rs macro_color (Neural with the stand woods, Multiscale with none).\r
vec3 lookMacro(vec3 open, vec3 closed, float woods, float flats, vec3 sediment, float beach, float tpi, float snow) {\r
  vec3 coast = mix(mix(mix(open, closed, woods), sediment * 0.9, flats), sediment, beach * 0.8);\r
  return mix(coast, vec3(0.94, 0.96, 0.97), snow) * (1.0 - 0.06 * sm(0.0, -0.12, tpi));\r
}\r
`,ys=["substrate","moisture","vegetation","snow"],Ss={diagnostic:1,neural:2,multiscale:3},_s={name:"physicalLook",glsl:ks,requires:["noise","climate","land"],inputs:[],uniforms(e){const r=e.recipe.appearance;return{uPhysicalLookKind:r&&r.kind!=="paperWash"?Ss[r.kind]:0,uPhysicalLookChannel:r?.kind==="diagnostic"?ys.indexOf(r.channel):0,uPhysicalLookBrushes:r?.kind==="multiscale"&&r.brushes?1:0}}},Ps={name:"physicalLookDiagnostic",glsl:bs,requires:["physicalLook","land"],inputs:[],uniforms:()=>({})},Cs={name:"physicalLookFinish",glsl:xs,requires:["physicalLook","noise","landUse"],inputs:[],uniforms:()=>({})},Ls=Object.freeze(Object.defineProperty({__proto__:null,physicalLook:_s,physicalLookDiagnostic:Ps,physicalLookFinish:Cs},Symbol.toStringTag,{value:"Module"})),Ts=`// forest.rs crown pigments shared by the paint pass (apply_regional_forest) and the forest pass.\r
\r
const float BARE = 0.085;\r
\r
float crownShow(float leaf) {\r
  return leaf + BARE * (1.0 - leaf);\r
}\r
\r
float snowLoad(float needle) {\r
  return mix(0.62, 0.506, needle);\r
}\r
\r
vec3 seasonalGuide(vec3 closed, float needle, float leaf, float temperature) {\r
  vec3 evergreen = mix(vec3(0.16, 0.235, 0.14), vec3(0.12, 0.205, 0.15), needle);\r
  vec3 brown = mix(vec3(0.34, 0.29, 0.215), vec3(0.43, 0.335, 0.205), sm(4.0, 12.0, temperature));\r
  return closed * mix(brown, evergreen, sm(0.3, 0.9, leaf)) / evergreen;\r
}\r
\r
vec3 woodMean(vec3 crown, float leaf) {\r
  return mix(crown, vec3(0.21, 0.18, 0.16), (1.0 - leaf) * BARE / max(crownShow(leaf), 0.001));\r
}\r
\r
// forest::apply_regional_forest\r
void applyRegionalForest(inout Material m, vec3 closed, float cover, float needle, float temperature) {\r
  float leaf = mix(uClimateSeason.y, 1.0, needle * (1.0 - uClimateYear.y));\r
  float frost = m.snow * (uClimateWorld.x / 0.7) * snowLoad(needle);\r
  vec3 canopy = mix(woodMean(seasonalGuide(closed, needle, leaf, temperature), leaf), vec3(0.72, 0.79, 0.77), frost);\r
  m.albedo = toDisplay(mix(toLinear(m.albedo), toLinear(canopy), cover * crownShow(leaf)));\r
}\r
`,Rs={name:"regional",glsl:Ts,requires:["noise","climate"],inputs:[],uniforms:()=>({})},Ms=Object.freeze(Object.defineProperty({__proto__:null,regional:Rs},Symbol.toStringTag,{value:"Module"})),Fs=`// relief.rs surfaces on A's HeightPyramid accessors (mHeightSurface = sample_level), the LandTile height taps,\r
// and the LandInputs site queries (water_at, root_is_dry) that both land and forest crowns need.\r
// hillshade.rs is the Paper relief (PaperRelief, paper normal) and is not used by the physical recipe.\r
\r
// 1 when the inland lake raster feeds land (LandInputs::inland_water: water visible and lakes on).\r
uniform float uReliefInland;\r
\r
struct Surface {\r
  float height;\r
  vec2 gradient;\r
};\r
\r
// land.rs Site\r
struct Site {\r
  vec2 world;\r
  Surface surface;\r
  float tpi;\r
  float footprint;\r
  float shore;\r
  float openness;\r
};\r
\r
Surface hLevel(vec2 world, int lod) {\r
  vec3 s = mHeightSurface(world, lod);\r
  return Surface(s.x, s.yz);\r
}\r
\r
// LandTile::surface: the tile's pyramid level, reusing the level-0 surface when that is the lower level.\r
Surface tileSurface(vec2 world, Surface base, float footprint) {\r
  float lod = mHeightLodOf(footprint);\r
  int lower = int(lod);\r
  vec3 low = lower == 0 ? vec3(base.height, base.gradient) : mHeightSurface(world, lower);\r
  vec3 s = mHeightBlend(world, lower, fract(lod), low);\r
  return Surface(s.x, s.yz);\r
}\r
\r
// LandTile::height (height only; the gradient of these taps is unused).\r
float tileHeight(vec2 world, float footprint) {\r
  float lod = mHeightLodOf(footprint);\r
  int lower = int(lod);\r
  float low = mHeightSurface(world, lower).x;\r
  if (fract(lod) <= 0.001 || lower == mHeightMipCount()) return low;\r
  return mix(low, mHeightSurface(world, lower + 1).x, fract(lod));\r
}\r
\r
// LandInputs::water_at\r
float landWaterAt(vec2 world) {\r
  float sea = mHasCoast() ? clamp(mCoastCells(world) + 0.5, 0.0, 1.0) : 0.0;\r
  float inland = uHasLakeCoverage && uReliefInland > 0.0 ? mLakeLand(world) : 0.0;\r
  return max(sea, clamp(inland, 0.0, 1.0));\r
}\r
\r
// LandInputs::root_is_dry\r
bool landRootIsDry(vec2 world) {\r
  return mHeightContains(world) && landWaterAt(world) < 0.05 && (mHasCoast() || mHeight(world) > 0.0);\r
}\r
`,As={name:"relief",glsl:Fs,requires:[],inputs:["height","coast","lakeCoverage"],uniforms:e=>({uReliefInland:e.recipe.water.visible&&e.recipe.water.lakes?1:0})},zs=Object.freeze(Object.defineProperty({__proto__:null,relief:As},Symbol.toStringTag,{value:"Module"})),W=12;function Ws(e,r){const n=e.length/9,a=new Float32Array(n*W);for(let i=0;i<n;i++)for(let s=0;s<9;s++)a[i*W+s]=e[i*9+s];const t=new Float64Array(n+1),o=(i,s,l)=>{for(;i<s;){const d=i+s>>>1;t[d]<l?i=d+1:s=d}return i},p=i=>{const s=e[9*i+8];return s<0||s>=.5?0:e[9*i+6]>.1?1:2};for(let i=0;i<n;){let s=i+1;for(;s<n&&p(i)!==0&&p(i)===p(s)&&e[9*(s-1)+2]===e[9*s]&&e[9*(s-1)+3]===e[9*s+1];)s++;t[i]=0;for(let l=i;l<s;l++){const d=9*l;a[l*W+11]=t[l],t[l+1]=t[l]+Math.hypot(e[d+2]-e[d],e[d+3]-e[d+1])}for(let l=i+1;l<s;l++){const d=9*l,c=Math.max(3,e[d+4]);let u=l-1,v=l+1;u>i&&t[l]-t[u]<c&&(u=Math.max(i,o(i,u,t[l]-c)-1)),v<s&&t[v]-t[l]<c&&(v=o(v,s,t[l]+c));const w=9*(v-1)+2,g=e[d]-e[9*u],m=e[d+1]-e[9*u+1],S=e[w]-e[d],R=e[w+1]-e[d+1],h=Math.hypot(g,m),x=Math.hypot(S,R),T=Math.min(1,Math.max(-1,4*c*(g*R-m*S)/Math.max(.001,h*x*Math.hypot(g+S,m+R))));a[(l-1)*W+10]=a[l*W+9]=T}i=s}return a}const Hs=`// water/river.rs RiverTile::channel and Capsule::optics over the candidates of waterRivers.glsl.\r
// Capsule::optics: running depth and foam.\r
vec2 riverOptics(RiverCapsule c, vec4 p, vec2 world, float fp) {\r
  float radius = max(p.y, 0.5 * fp), depth = 0.77;\r
  if (radius > 1.3 * fp) {\r
    float side = clamp(p.w / radius, -1.0, 1.0);\r
    float bed = 1.0 - pow(min(p.z / radius, 1.0), 2.8);\r
    float run = c.run + p.x * c.metres;\r
    float bars = riverNoise(vec2(run / 42.0, p.w / 8.0 + 1.7 * riverNoise(vec2(run / 99.0, 0.7))));\r
    float filament = riverNoise(vec2(run / 24.0 + 0.7 * bars, p.w / 2.9 + 3.1 * bars));\r
    float streak = sm(0.48, 0.82, filament) * sm(0.26, 0.67, bars) * (1.0 - sm(0.7, 2.9, fp));\r
    float cut = min(bed * exp2(-2.8 * mix(c.bend.x, c.bend.y, p.x) * side + 0.9 * (bars - 0.55)), 1.0);\r
    depth = mix(depth, cut * (1.0 - 0.29 * streak), sm(1.3, 5.0, radius / fp));\r
  }\r
  float foam = 0.0;\r
  if (c.marker > 0.0 && fp < 2.0 && p.y - p.z > 0.4) {\r
    float pocket = riverNoise(world * 0.049);\r
    vec2 q = vec2(dot(world, vec2(0.19, 0.12)) + 2.7 * pocket, dot(world, vec2(-0.26, 0.41)) - 1.3 * pocket);\r
    float crest = 1.0 - sm(0.025, 0.14, abs(riverNoise(q) - 0.54));\r
    foam = c.marker / 0.45 * sm(0.48, 0.8, pocket) * crest * sm(0.4, 2.0, p.y - p.z) * (1.0 - sm(0.45, 2.0, fp));\r
  }\r
  float core = 0.3 * depth + 0.7 * foam;\r
  return vec2(min(core / 0.3, 1.0), max((core - 0.3) / 0.7, 0.0));\r
}\r
\r
// RiverTile::channel with physical widths (Satellite): water, exposed bed and bank damp stay distinct within one texel.\r
RiverChannel riverChannel(vec2 world, float fp) {\r
  RiverChannel o = RiverChannel(0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0);\r
  float open = 0.0;\r
  float core = 0.0, scour = 0.0, wetBank = -1e30, nearBank = -1e30, nearRunning = 0.0;\r
  vec4 near = vec4(0.0);\r
  uvec2 s = riverSpan(world, fp);\r
  int count = min(int(s.y - s.x), RIVER_CANDIDATES);\r
  for (int i = 0; i < count; i++) {\r
    RiverCapsule c = riverCapsule(riverWord(s.x + uint(i)));\r
    if (c.marker < 0.0) continue;\r
    c.radius = waterLookRadius(c.radius, fp); // RiverWidth display radius (B)\r
    vec4 p = riverPoint(c, world);\r
    float bank = p.y - p.z;\r
    if (bank > nearBank) {\r
      near = p;\r
      nearBank = bank;\r
      nearRunning = c.running;\r
    }\r
    // Widths in metres at every footprint: the footprint only antialiases the banks.\r
    float alpha = riverAlpha(p.y, p.z, fp);\r
    if (alpha <= 0.0) continue;\r
    float dry = 1.0 - c.running, wet = alpha * c.running;\r
    o.liquid = max(o.liquid, wet);\r
    o.bed = max(o.bed, alpha * dry);\r
    // Multiscale authored ice: the open share the capsules carry (river.rs authored_ice).\r
    if (uWaterLookKind == 1) open = max(open, alpha * clamp(c.open, 0.0, 1.0));\r
    if (c.running > 0.0) {\r
      wetBank = max(wetBank, bank);\r
      vec2 optics = riverOptics(c, p, world, fp);\r
      core = max(core, wet * optics.x);\r
      o.foam = max(o.foam, wet * optics.y);\r
    }\r
    if (dry > 0.0) {\r
      o.bedInterior = max(o.bedInterior, sm(0.0, fp, bank));\r
      float pool = sm(0.97, 1.14, 2.0 * p.y * c.marker / 0.45) * sm(0.26, 0.77, riverNoise(world / 39.0));\r
      float radius = max(p.y / fp, 0.5) * (0.11 + 0.34 * pool);\r
      float d = p.z / fp;\r
      float gutter = exp2(-1.4 * d * d / (radius * radius + 0.25)) * min(radius / 0.65, 1.0) * (0.58 + 0.42 * pool);\r
      scour = max(scour, alpha * dry * gutter);\r
      o.pools = max(o.pools, alpha * dry * 0.65 * sm(0.67, 0.99, gutter));\r
    }\r
  }\r
  if (o.liquid > 0.0) {\r
    o.bank = wetBank;\r
    o.depth = core / o.liquid;\r
    o.foam /= o.liquid;\r
  }\r
  if (o.bed > 0.0) {\r
    o.scour = scour / o.bed;\r
    // The thread and its exposed bed are separate surfaces at fit scale.\r
    o.bed *= 1.0 - o.liquid;\r
    o.pools *= 1.0 - o.liquid;\r
  }\r
  float wetShare = max(o.liquid, o.pools);\r
  if (uWaterLookKind == 1 && wetShare > 0.0) o.freeze = 1.0 - min(open / wetShare, 1.0);\r
  if (nearBank > -(RIVER_REACH * 1.25 + fp) && o.liquid < 0.999) {\r
    float reach = RIVER_REACH * mix(0.3, 1.25, riverNoise(world / 43.0));\r
    float bank = 0.0;\r
    for (int i = 1; i <= 3 + uLoopZero; i++) bank += riverAlpha(near.y, max(near.z - reach * float(i) / 3.0, 0.0), fp);\r
    bank /= 3.0;\r
    o.damp = 0.55 * bank * bank * max(1.0 - o.liquid - o.bed, 0.0);\r
    o.dampRunning = nearRunning;\r
  }\r
  return o;\r
}\r
`,Os=`// water/river.rs RiverTile::mouth and Capsule::plume over the candidates of waterRivers.glsl.\r
// Capsule::plume: a sediment plume drifting off a river mouth.\r
float riverPlume(RiverCapsule c, vec2 world, float fp) {\r
  vec2 d = world - c.start;\r
  float along = dot(d, c.tangent), across = dot(d, vec2(-c.tangent.y, c.tangent.x));\r
  float limit = max(c.radius.x, c.radius.y) + fp, width = max(2.0 * c.radius.x, 1.0);\r
  if (along < max(-limit, -1.5 * width) || along > c.metres + limit || abs(across) > limit) return 0.0;\r
  float travel = max(along - c.open * clamp(across, -0.5 * width, 0.5 * width), 0.0);\r
  float t = travel / max(c.metres, 1.0);\r
  if (t >= 1.0) return 0.0;\r
  vec2 s = c.start / 197.0;\r
  float sweep = travel * (0.36 * (2.0 * riverNoise(s) - 1.0) + 0.52 * (riverNoise(vec2(s.x + t * 2.7, s.y + 4.1)) - 0.5));\r
  float lateral = (across - sweep) / (0.5 * width + travel * (0.24 + 0.14 * riverNoise(vec2(s.x + 3.2, s.y + t * 3.0))));\r
  float eddy = riverNoise(vec2(s.x + t * 4.0, s.y + lateral * 1.4));\r
  lateral += min(travel / width, 1.0) * (0.52 * (eddy - 0.5) + 0.23 * (riverNoise(vec2(s.x + t * 8.0 + eddy, s.y + lateral * 2.3 + eddy)) - 0.5));\r
  float softness = clamp(max(fp / width, 0.025) + travel / width * 0.55, 0.025, 1.0);\r
  return c.running * (1.0 - sm(1.0 - softness, 1.0 + 0.6 * softness, abs(lateral))) * exp2(-2.6 * t) * (1.0 - sm(0.62, 1.0, t));\r
}\r
\r
// RiverTile::mouth: lake inlet share (lake) or estuary plume concentration.\r
float riverMouth(vec2 world, float fp, bool lake) {\r
  float share = 0.0;\r
  uvec2 s = riverSpan(world, fp);\r
  int count = min(int(s.y - s.x), RIVER_CANDIDATES);\r
  for (int i = 0; i < count; i++) {\r
    RiverCapsule c = riverCapsule(riverWord(s.x + uint(i)));\r
    if (c.marker >= 0.0 || (c.marker < -1.5) != lake) continue;\r
    vec4 p = riverPoint(c, world);\r
    share = max(share, lake ? riverAlpha(p.y, p.z, fp) * (1.0 - sm(0.56, 1.0, p.x)) * (1.0 - sm(0.68, 1.04, p.z / max(p.y, 0.5 * fp))) : riverPlume(c, world, fp));\r
  }\r
  return share;\r
}\r
`,Bs=`// River capsules: water/river.rs RiverTile over world-wide packed capsules (rivers.ts builds the textures).\r
// Module 'rivers' (this file), for land and forest:\r
//   float waterRiverCoverage(vec2 world, float footprint)    RiverTile::coverage (land.rs water share of \`with_rivers\`)\r
//   bool waterRiverRootIsDry(vec2 world)                      RiverTile::root_is_dry at this tile's footprint (forest crown roots)\r
// Module 'riverMouth' (waterRiverMouth.glsl): float riverMouth(vec2 world, float footprint, bool lake) = RiverTile::mouth.\r
// uRiverCapsules: RGBA32F, 3 texels per capsule (512 capsules per row) = the 12 floats of the GPU instance record.\r
// uRiverIndex: R32UI words, 2048 per row. Per footprint level k (fpRef = 0.5 m * 2^k): a 3-word header (table base, cells per side,\r
// cell size bits), then a CSR cell table into one shared candidate list. A cell lists every capsule whose padded box at fpRef\r
// reaches it, so the loops below see the same capsules as Rust's 8-pixel bins; rivers.ts guarantees <= RIVER_CANDIDATES.\r
// The loops run min(cell count, RIVER_CANDIDATES) times: still bounded, but a data-dependent count stops D3D's FXC from\r
// unrolling 128 copies of each body (a constant 128 with break took 24 s to compile on ANGLE D3D11).\r
uniform highp sampler2D uRiverCapsules;\r
uniform highp usampler2D uRiverIndex;\r
uniform vec4 uRiverGrid; // map origin x, y, level count (0 = no capsules), unused\r
\r
const int RIVER_CANDIDATES = 128;\r
\r
struct RiverCapsule {\r
  vec2 start, axis, tangent, radius, bend;\r
  float metres, running, open, marker, run;\r
};\r
\r
// The kind follows the record marker: < -1.5 inlet, < 0 plume, else channel.\r
RiverCapsule riverCapsule(uint i) {\r
  ivec2 t = ivec2(int(i & 511u) * 3, int(i >> 9));\r
  vec4 a = texelFetch(uRiverCapsules, t, 0), b = texelFetch(uRiverCapsules, t + ivec2(1, 0), 0), c = texelFetch(uRiverCapsules, t + ivec2(2, 0), 0);\r
  RiverCapsule r;\r
  r.start = a.xy;\r
  r.axis = a.zw - a.xy;\r
  r.metres = length(r.axis);\r
  r.tangent = r.metres > 1e-6 ? r.axis / r.metres : vec2(1.0, 0.0);\r
  r.radius = max(b.xy, 0.0) * 0.5;\r
  r.running = clamp(b.z, 0.0, 1.0);\r
  r.open = b.w;\r
  r.marker = c.x;\r
  r.bend = c.yz;\r
  r.run = c.w;\r
  return r;\r
}\r
\r
uint riverWord(uint i) {\r
  return texelFetch(uRiverIndex, ivec2(int(i & 2047u), int(i >> 11)), 0).r;\r
}\r
\r
// [first, end) of this pixel's candidates. The level's reference footprint is at least the pixel footprint, so its padding is conservative.\r
uvec2 riverSpan(vec2 world, float fp) {\r
  int levels = int(uRiverGrid.z);\r
  if (levels == 0) return uvec2(0u);\r
  uint h = uint(clamp(int(ceil(log2(fp / 0.5) - 1e-3)), 0, levels - 1)) * 3u;\r
  int n = int(riverWord(h + 1u));\r
  ivec2 c = ivec2(floor((world - uRiverGrid.xy) / uintBitsToFloat(riverWord(h + 2u))));\r
  if (any(lessThan(c, ivec2(0))) || any(greaterThanEqual(c, ivec2(n)))) return uvec2(0u);\r
  uint at = riverWord(h) + uint(c.y * n + c.x);\r
  return uvec2(riverWord(at), riverWord(at + 1u));\r
}\r
\r
// Section: progress, radius, distance, across. Width at the clamped axis projection, radial distance through a round cap.\r
vec4 riverPoint(RiverCapsule c, vec2 world) {\r
  vec2 d = world - c.start;\r
  float p = clamp(dot(d, c.tangent) / max(c.metres, 1e-6), 0.0, 1.0);\r
  return vec4(p, mix(c.radius.x, c.radius.y, p), length(d - c.axis * p), dot(d, vec2(-c.tangent.y, c.tangent.x)));\r
}\r
\r
// RIVER_FS's half-pixel bank ramp: even a very narrow stream has half coverage on its axis.\r
float riverAlpha(float radius, float distance, float fp) {\r
  return clamp(0.5 + (radius - distance) / fp, 0.0, 1.0);\r
}\r
\r
// Reach of a running channel's wet bank, in metres at every footprint: refinement only sharpens it.\r
const float RIVER_REACH = 7.0;\r
\r
float riverHash(ivec2 c) {\r
  uvec2 v = uvec2(c);\r
  uint h = v.x * 0x9e3779b9u ^ v.y * 0x85ebca6bu;\r
  h = (h ^ (h >> 16)) * 0x7feb352du;\r
  return float(h >> 8) / 16777216.0;\r
}\r
\r
// river.rs noise: smoothstep value noise.\r
float riverNoise(vec2 p) {\r
  vec2 f = floor(p);\r
  ivec2 c = ivec2(f);\r
  vec2 u = p - f;\r
  u = u * u * (3.0 - 2.0 * u);\r
  return mix(mix(riverHash(c), riverHash(c + ivec2(1, 0)), u.x), mix(riverHash(c + ivec2(0, 1)), riverHash(c + 1), u.x), u.y);\r
}\r
\r
float waterRiverCoverage(vec2 world, float fp) {\r
  float cover = 0.0;\r
  uvec2 s = riverSpan(world, fp);\r
  int count = min(int(s.y - s.x), RIVER_CANDIDATES);\r
  for (int i = 0; i < count; i++) {\r
    RiverCapsule c = riverCapsule(riverWord(s.x + uint(i)));\r
    // running_cover uses Capsule::point, the physical radius: screen-width inks do not change the terrain that supports them.\r
    if (c.marker < 0.0 || c.running <= 0.0) continue;\r
    vec4 p = riverPoint(c, world);\r
    cover = max(cover, riverAlpha(p.y, p.z, fp) * c.running);\r
  }\r
  return cover;\r
}\r
\r
bool waterRiverRootIsDry(vec2 world) {\r
  return waterRiverCoverage(world, bakeFootprint()) < 0.05;\r
}\r
`,le=128,G=.5,Es=9,Se=512,oe=2048,Is=8192,qs=64,Ds=512,Ns=256,Ze=e=>Math.min(6*e,Math.max(1.5*e,7));function Fr({x:e,y:r,rivers:n,estuaries:a,regime:t,cave:o}){const p=new Float32Array((n?.length??0)+(a?.length??0));if(n&&p.set(n),!t)for(let d=0;d<(n?.length??0);d+=Es)p.set([1,1,0],d+6);a&&p.set(a,n?.length??0);const i=Ws(p),s=[];for(let d=0;d<i.length;d+=W){const c=i.subarray(d,d+W);!c.every(Number.isFinite)||Math.max(c[4],c[5])<=0||(o&&c[8]>=0&&(c[6]=1),c[0]+=e,c[1]+=r,c[2]+=e,c[3]+=r,s.push(d))}const l=new Float32Array(s.length*W);return s.forEach((d,c)=>l.set(i.subarray(d,d+W),c*W)),l}const C=W;function Ar(e,r,n,a,t,o){const p=t-n,i=o-a,s=Math.min(1,Math.max(0,((e-n)*p+(r-a)*i)/Math.max(p*p+i*i,1e-12)));return Math.hypot(e-n-p*s,r-a-i*s)}function zr(e,r,n){const a=e.length/C,t=[],o=(s,l)=>e[s*C+l],p=(s,l)=>o(s,2)===o(l,0)&&o(s,3)===o(l,1)&&o(s,6)===o(l,6)&&o(s,7)===o(l,7)&&o(s,8)===o(l,8),i=(s,l)=>{const d=o(s,0),c=o(s,1),u=o(l,2),v=o(l,3);if(Math.hypot(u-d,v-c)>n)return!1;let w=0;for(let m=s;m<=l;m++)w+=Math.hypot(o(m,2)-o(m,0),o(m,3)-o(m,1));let g=0;for(let m=s;m<l;m++){if(g+=Math.hypot(o(m,2)-o(m,0),o(m,3)-o(m,1)),Ar(o(m,2),o(m,3),d,c,u,v)>r)return!1;const S=o(s,4)+(o(l,5)-o(s,4))*(g/Math.max(w,1e-9));if(Math.abs(S-o(m,5))>2*r||Math.abs(S-o(m+1,4))>2*r)return!1}return!0};for(let s=0;s<a;){let l=s;if(o(s,8)>=0)for(;l+1<a&&l+1-s<Ns&&p(l,l+1)&&i(s,l+1);)l++;const d=Array.from(e.subarray(s*C,s*C+C));l>s&&(d[2]=o(l,2),d[3]=o(l,3),d[5]=o(l,5),d[10]=o(l,10)),t.push(...d),s=l+1}return new Float32Array(t)}function js(e,r,n,a){const t=.5*Math.max(e[r+4],e[r+5],0),o=e[r+8];return o<-1.5?t+n:o<0?Math.SQRT2*(t+n):a?Math.max(t,1.6*n)+Ze(n)*1.25+n:t+Ze(n)*1.25+n}function Wr(e){const r=[e.x,e.y],n=e.visible?Fr(e):new Float32Array,a={origin:r,levels:0,levelCapsules:[],capsules:new Float32Array(4),capsuleRows:1,index:new Uint32Array(1),indexRows:1,stats:{levels:0,capsules:0,maxCandidates:0,truncatedCells:0,truncatedByLevel:[]}};if(!n.length)return a;const t=Math.max(1,Math.ceil(Math.log2(Math.max(e.width/64,G)/G))+1),o=[],p=[];let i=0;const s=[];for(let b=0;b<t;b++){const y=G*2**b,L=Math.max(qs,8*y,e.width/Ds);s.push({n:Math.max(1,Math.ceil(e.width/L)),cell:L});const A=zr(n,.25*y,L),V=o[b-1];V&&A.length>.75*V.length?(o.push(V),p.push(p[b-1])):(o.push(A),p.push(i),i+=A.length/C)}const l=Math.ceil(i/Se),d=new Float32Array(l*Se*C);o.forEach((b,y)=>d.set(b,p[y]*C));const c=[],u=[],v=[];let w=0,g=0;const m=[],S=3*t;let R=0;for(const{n:b}of s)R+=b*b+1;const h=S+R,x=new DataView(new ArrayBuffer(4));for(let b=0;b<t;b++){const y=o[b],{n:L,cell:A}=s[b],V=G*2**b*1.01,de=new Map;for(let _=0;_<y.length;_+=C){const z=js(y,_,V,!!e.screenWidth),K=Math.max(0,Math.floor((Math.min(y[_],y[_+2])-z-r[0])/A)),fe=Math.min(L-1,Math.floor((Math.max(y[_],y[_+2])+z-r[0])/A)),J=Math.max(0,Math.floor((Math.min(y[_+1],y[_+3])-z-r[1])/A)),M=Math.min(L-1,Math.floor((Math.max(y[_+1],y[_+3])+z-r[1])/A));for(let B=J;B<=M;B++)for(let ue=K;ue<=fe;ue++){const Te=B*L+ue,Re=de.get(Te);Re?Re.push(_/C):de.set(Te,[_/C])}}m.push(0),x.setFloat32(0,A,!0),c.push(h,L,x.getUint32(0,!0));const pe=new Array(L*L+1);for(let _=0;_<L*L;_++){pe[_]=h+v.length;let z=de.get(_);if(z){if(z.length>le){const K=r[0]+(_%L+.5)*A,fe=r[1]+(Math.floor(_/L)+.5)*A,J=M=>Ar(K,fe,y[M*C],y[M*C+1],y[M*C+2],y[M*C+3])-.5*Math.max(y[M*C+4],y[M*C+5]);z=[...z].sort((M,B)=>J(M)-J(B)).slice(0,le).sort((M,B)=>M-B),g++,m[b]++}w=Math.max(w,z.length);for(const K of z)v.push(p[b]+K)}}pe[L*L]=h+v.length,u.push(pe)}let T=S;for(let b=0;b<t;b++)c[3*b]=T,T+=u[b].length;const H=h+v.length,F=Math.ceil(H/oe);if(F>Is)throw new Error(`River index needs ${F} rows of ${oe} words`);const O=new Uint32Array(F*oe);O.set(c,0);let D=S;for(const b of u)O.set(b,D),D+=b.length;O.set(v,h);const $=o.map((b,y)=>[p[y],p[y]+b.length/C]),Le={levels:t,capsules:i,maxCandidates:w,truncatedCells:g,truncatedByLevel:m};return g&&Hr(Le),{origin:r,levels:t,levelCapsules:$,capsules:d,capsuleRows:l,index:O,indexRows:F,stats:Le}}function Hr(e){const r=e.truncatedByLevel.flatMap((n,a)=>n?[`${G*2**a} m/px: ${n}`]:[]);performance.mark("ground-rivers:truncated",{detail:e}),console.warn(`Ground rivers: ${e.truncatedCells} index cells exceed ${le} capsules and keep their nearest (${r.join(", ")})`)}let ne;function _e(e){const{rivers:r,estuaries:n,riverRegime:a,waterGeometryKey:t}=e.configuration,o=e.recipe.water,p=o.visible&&!!o.riverWidth&&o.riverWidth!=="physical",i=o.look?.kind==="cave",s=JSON.stringify([t,a,o.visible,p,i,r?.length??0,n?.length??0]),l=e.source.height;return(ne?.key!==s||ne.height!==l)&&(ne={key:s,height:l,pack:Wr({x:l.x,y:l.y,width:l.width,rivers:r,estuaries:n,regime:a,visible:o.visible,screenWidth:p,cave:i})}),ne.pack}const Gs={name:"rivers",glsl:Bs,requires:["noise"],inputs:[],uniforms:e=>{const r=_e(e);return{uRiverGrid:[r.origin[0],r.origin[1],r.levels,0]}},textures:e=>{const r=_e(e);return[{name:"uRiverCapsules",width:r.levels?Se*3:1,height:r.capsuleRows,format:"rgba32f",data:r.capsules,filter:"nearest"},{name:"uRiverIndex",width:r.levels?oe:1,height:r.indexRows,format:"r32ui",data:r.index,filter:"nearest"}]}},Us={name:"riverChannel",glsl:Hs,requires:["rivers","riverState","waterLook","waterLookWidth"],inputs:[],uniforms:()=>({})},$s={name:"riverMouth",glsl:Os,requires:["rivers"],inputs:[],uniforms:()=>({})},Vs=Object.freeze(Object.defineProperty({__proto__:null,RIVER_CANDIDATES:le,RIVER_FP0:G,packRivers:Wr,reportTruncation:Hr,riverChannelModule:Us,riverMouthModule:$s,riverPack:_e,riverRecords:Fr,riversModule:Gs,simplifyRecords:zr},Symbol.toStringTag,{value:"Module"})),Ks=`// The packed CrownShade: two RGBA32UI words written by land-crown-shade and read by land-cover (samplers uShade0..1).\r
\r
void shadePack(CrownShade c, out uvec4 w0, out uvec4 w1) {\r
  w0 = uvec4(pk4(vec4(c.shown, c.nearFade, c.crownLeaf, c.has ? 1.0 : 0.0)), packHalf2x16(c.color.xy), packHalf2x16(vec2(c.color.z, 0.0)), packHalf2x16(c.slope));\r
  w1 = uvec4(floatBitsToUint(c.top), 0u, 0u, 0u);\r
}\r
`,Zs={name:"shadePack",glsl:Ks,requires:["forestCommon","pack"],inputs:[],uniforms:()=>({})},Ys=Object.freeze(Object.defineProperty({__proto__:null,shadePack:Zs},Symbol.toStringTag,{value:"Module"})),Xs=`// crownShadeAt for land-cover: the shaded crown of this pixel from the land-crown-shade words (samplers uShade0..1).\r
// Where the crown passes were skipped (footprint >= CROWN_FOOTPRINT_LIMIT) crownVis is 0 for every stand and this is never called.\r
\r
CrownShade crownShadeAt() {\r
  ivec2 pixel = bakePixel();\r
  uvec4 w0 = texelFetch(uShade0, pixel, 0), w1 = texelFetch(uShade1, pixel, 0);\r
  vec4 a = upk4(w0.x);\r
  return CrownShade(a.w > 0.5, a.x, a.y, a.z, vec3(unpackHalf2x16(w0.y), unpackHalf2x16(w0.z).x), unpackHalf2x16(w0.w), uintBitsToFloat(w1.x));\r
}\r
`,Js={name:"shadeRead",glsl:Xs,requires:["forestTypes","pack"],inputs:[],uniforms:()=>({})},Qs=Object.freeze(Object.defineProperty({__proto__:null,shadeRead:Js},Symbol.toStringTag,{value:"Module"})),ei=`// The packed LandSiteSub intermediate: four RGBA32UI words written by land-site and read by land-ground (samplers uSite0..3).\r
// Heights and rise keep f32; colours, gradients and signed fields are halves; unit shares are unorm8.\r
\r
void sitePack(LandSiteSub s, out uvec4 w0, out uvec4 w1, out uvec4 w2, out uvec4 w3) {\r
  // Outside the height grid every word is zero; w3.w carries the rock cavity (it can exceed 1) and the inside flag.\r
  if (!s.inside) {\r
    w0 = w1 = w2 = w3 = uvec4(0u);\r
    return;\r
  }\r
  Substrate b = s.sub;\r
  w0 = uvec4(floatBitsToUint(s.base.height), floatBitsToUint(s.landHeight), floatBitsToUint(b.rise), pk4(vec4(b.woods, b.beach, b.flats, s.openness)));\r
  w1 = uvec4(pk4(vec4(s.water, b.streakWeight, b.strataWeight, 0.0)), packHalf2x16(b.open.xy), packHalf2x16(vec2(b.open.z, b.closed.x)), packHalf2x16(b.closed.yz));\r
  w2 = uvec4(packHalf2x16(b.sediment.xy), packHalf2x16(vec2(b.sediment.z, (1.0 - b.herbTone.x) / 0.19)), packHalf2x16(vec2(b.facetWeight, s.tpi)), packHalf2x16(b.rockSlope));\r
  w3 = uvec4(packHalf2x16(s.base.gradient), packHalf2x16(s.surfaceGradient), packHalf2x16(vec2(s.envTpi, min(s.shore, 65000.0))), packHalf2x16(vec2(b.rockCavity, 1.0)));\r
}\r
`,ri={name:"sitePack",glsl:ei,requires:["land","pack"],inputs:[],uniforms:()=>({})},ni=Object.freeze(Object.defineProperty({__proto__:null,sitePack:ri},Symbol.toStringTag,{value:"Module"})),ai=`// Reads the LandSiteSub words for land-ground (samplers uSite0..3).\r
\r
LandSiteSub siteUnpack(ivec2 pixel) {\r
  uvec4 w0 = texelFetch(uSite0, pixel, 0), w1 = texelFetch(uSite1, pixel, 0), w2 = texelFetch(uSite2, pixel, 0), w3 = texelFetch(uSite3, pixel, 0);\r
  LandSiteSub s;\r
  vec2 ci = unpackHalf2x16(w3.w);\r
  s.inside = ci.y > 0.5;\r
  vec4 a = upk4(w0.w), c = upk4(w1.x);\r
  vec2 o = unpackHalf2x16(w1.y), oc = unpackHalf2x16(w1.z), sr = unpackHalf2x16(w2.y), ft = unpackHalf2x16(w2.z), et = unpackHalf2x16(w3.z);\r
  s.base = Surface(uintBitsToFloat(w0.x), unpackHalf2x16(w3.x));\r
  s.landHeight = uintBitsToFloat(w0.y);\r
  s.surfaceGradient = unpackHalf2x16(w3.y);\r
  s.tpi = ft.y;\r
  s.envTpi = et.x;\r
  // Shores beyond the half range stand for Rust's 1e9 "no shore"; every use saturates far below it.\r
  s.shore = et.y >= 65000.0 ? 1e9 : et.y;\r
  s.openness = a.w;\r
  s.water = c.x;\r
  Substrate b;\r
  b.open = vec3(o, oc.x);\r
  b.closed = vec3(oc.y, unpackHalf2x16(w1.w));\r
  b.woods = a.x;\r
  b.sediment = vec3(unpackHalf2x16(w2.x), sr.x);\r
  b.beach = a.y;\r
  b.flats = a.z;\r
  b.herbTone = 1.0 - sr.y * vec3(0.19, 0.07, 0.0);\r
  b.rise = uintBitsToFloat(w0.z);\r
  b.streakWeight = c.y;\r
  b.facetWeight = ft.x;\r
  b.strataWeight = c.z;\r
  b.rockSlope = unpackHalf2x16(w2.w);\r
  b.rockCavity = ci.x;\r
  s.sub = b;\r
  return s;\r
}\r
`,ti={name:"siteRead",glsl:ai,requires:["land","pack"],inputs:[],uniforms:()=>({})},oi=Object.freeze(Object.defineProperty({__proto__:null,siteRead:ti},Symbol.toStringTag,{value:"Module"})),si=`// snow.rs: land snow accumulation, melt, drifts and ledge snow.\r
\r
float snowCover(float temperature, float supply, float slope, float valley) {\r
  return sm(2.0, -5.0, temperature - 0.8 * valley) * sm(0.12, 0.7, supply) * (1.0 - sm(0.45, 1.25, slope));\r
}\r
\r
float perennialSnow(float warmest, float supply, float slope) {\r
  return sm(2.5, -2.5, warmest) * sm(0.12, 0.7, supply) * (1.0 - sm(0.45, 1.25, slope));\r
}\r
\r
// snow_distribution: returns (snow, thin). The ten drift, fine and ledge patterns come from one loop (one inlined pattern):\r
// three loops of their own cost FXC three noise copies. Each group keeps Rust's gates (window, keep, shed and share).\r
vec2 snowDistribution(Site site, float snow, vec2 warmTemp, float supply, float exposure, float rock, uint seed, float patchiness) {\r
  vec2 world = site.world;\r
  float fp = site.footprint;\r
  float valley = sm(0.0, -0.10, site.tpi), ridge = sm(0.0, 0.10, site.tpi);\r
  float slope = length(site.surface.gradient);\r
  float window = sm(0.0, 0.2, snow) * (1.0 - sm(0.85, 1.0, snow));\r
  float shed = sm(0.6, 1.25, slope);\r
  float cover = 0.0, share = 0.0;\r
  if (shed > 0.0) {\r
    float level = max(snowCover(warmTemp.y, supply, 0.0, valley), perennialSnow(warmTemp.x + 0.65 * (exposure - 0.5), supply, 0.0));\r
    cover = sm(0.325, 0.575, level);\r
    share = cover * mix(0.34, 0.12, sm(1.25, 2.8, slope)) * clamp(1.0 + 0.9 * valley - 0.6 * ridge - 0.5 * (exposure - 0.5), 0.3, 1.8);\r
  }\r
  // scale, rotation (cos, sin), weight; salts 723+i (broad), 1793+i (fine), 1841+i (ledges).\r
  const vec4 P[10] = vec4[10](vec4(640.0, 0.80, 0.60, 0.55), vec4(300.0, 0.31, -0.95, 0.30), vec4(140.0, -0.70, 0.71, 0.15), vec4(60.0, 0.54, 0.84, 0.044), vec4(24.0, -0.91, 0.41, 0.035), vec4(10.0, 0.28, -0.96, 0.027), vec4(4.2, -0.66, -0.75, 0.020), vec4(90.0, 0.62, 0.78, 0.75), vec4(36.0, -0.83, 0.56, 0.5), vec4(14.0, 0.17, -0.99, 0.3));\r
  float ragged = (0.5 + 1.25 * patchiness) * mix(0.85, 1.3, rock);\r
  float drift = 0.0, n = 0.0, spread = 0.0, patches = 0.0, variance = 0.0;\r
  for (int i = 0; i < 10 + uLoopZero; i++) {\r
    bool ledge = i >= 7;\r
    if (ledge ? share <= 0.002 : window <= 0.0) continue;\r
    vec4 q = P[i];\r
    float keep = 1.0 - sm(q.x * 0.12, q.x * 0.3, fp);\r
    if (i >= 3 && keep <= 0.0) continue;\r
    uint salt = seed + uint(i < 3 ? 723 + i : i < 7 ? 1793 + i - 3 : 1841 + i - 7);\r
    float v = pattern(rot(world, q.yz), q.x, fp, salt);\r
    if (i < 3) {\r
      drift += q.w * v;\r
    } else if (!ledge) {\r
      float a = q.w * ragged;\r
      n += a * v;\r
      spread += a * a * keep * keep;\r
    } else {\r
      patches += q.w * v;\r
      variance += q.w * q.w * keep * keep;\r
    }\r
  }\r
  float bend = 0.0;\r
  if (window > 0.0) {\r
    float relief = mix(0.16, 0.24, sm(0.35, 0.9, slope)) * (valley - ridge) - 0.08 * site.surface.gradient.y / max(0.2, slope) * (1.0 - sm(0.35, 0.8, slope));\r
    bend = (mix(0.12, 0.30, patchiness) * drift + relief + n) * window;\r
  }\r
  float cut = sqrt(max(0.015625 - 4.6 * spread, 0.0004));\r
  float pack = snow + bend;\r
  float s = sm(0.45 - cut, 0.45 + cut, pack);\r
  if (shed > 0.0 && share > 0.002) {\r
    float sd = sqrt(variance);\r
    float p = clamp(share, 0.001, 0.999);\r
    float above = 0.5 * log((1.0 - p) / p) * sd;\r
    float edge = 0.01 + 0.12 * sd;\r
    float ledges = mix(share, sm(above - edge, above + edge, patches), sd / 0.95);\r
    s = max(s, min(ledges * shed, cover));\r
  }\r
  return vec2(s, (1.0 - sm(0.45, 0.56, pack)) * (1.0 - sm(2.0, 12.0, fp)));\r
}\r
`,ii={name:"snow",glsl:si,requires:["noise","relief"],inputs:[],uniforms:()=>({})},li=Object.freeze(Object.defineProperty({__proto__:null,snow:ii},Symbol.toStringTag,{value:"Module"})),ci=`// forest.rs stand queries shared by the ground stage and the forest stage (ForestField::stand, ForestTile::environment, bank_ribbon).\r
\r
Stand standAt(vec2 world, float lod) {\r
  vec4 s = mForestSample(world, lod);\r
  vec4 art = uClimateArt[0];\r
  return Stand(min(s.x * art.x, 1.0), s.y * 50.0 * (zone() == 5 ? 0.35 : 1.0), mix(s.z, art.y, art.z), s.w, forestClimate());\r
}\r
\r
// standAt at lod 0: one byte level, without the trilinear branch that ByteTexture::sample skips at an integer lod.\r
Stand standAt0(vec2 world) {\r
  vec4 s = mForestLevel(world, 0);\r
  vec4 art = uClimateArt[0];\r
  return Stand(min(s.x * art.x, 1.0), s.y * 50.0 * (zone() == 5 ? 0.35 : 1.0), mix(s.z, art.y, art.z), s.w, forestClimate());\r
}\r
\r
float standCell() {\r
  return byteCell(uForest, uForestRect);\r
}\r
\r
bool bankHere(vec2 world) {\r
  return mHasBank() && rectContains(uForestRect, world);\r
}\r
\r
// ForestTile::bank_ribbon (the land bank input when no prefiltered ribbon is supplied).\r
float bankRibbon(vec2 world, float fp) {\r
  if (!bankHere(world)) return 0.0;\r
  return mBankSample(world, max(log2(max(fp, 0.02) / standCell()), 1.0)).a / 0.90;\r
}\r
\r
// ForestTile::environment: (cover, foliage, needle) of the local stand.\r
vec3 forestEnvironment(vec2 world) {\r
  if (!mHasForest() || !rectContains(uForestRect, world)) return vec3(0.0, uClimateSeason.y, 0.0);\r
  Stand st = standAt0(world);\r
  return vec3(st.cover, foliage(st), st.needle);\r
}\r
`,di={name:"stand",glsl:ci,requires:["noise","climate","forestTypes"],inputs:["forest","bank"],uniforms:()=>({})},pi=Object.freeze(Object.defineProperty({__proto__:null,stand:di},Symbol.toStringTag,{value:"Module"})),fi=`// The packed ForestStand: three RGBA32UI words written by land-stand and read by land-cover (samplers uStand0..2).\r
// The stand height, needle shares and blend weights stay exact f32 (land-cover rebuilds radius, reveal and litter from them);\r
// the two colours and the zone weights are halves, which keeps the pass at three targets.\r
\r
void standPack(ForestStand s, out uvec4 w0, out uvec4 w1, out uvec4 w2) {\r
  w0 = floatBitsToUint(vec4(s.height, s.needle, s.localNeedle, s.canopy));\r
  w1 = floatBitsToUint(vec4(s.meanCover, s.meanCanopy, s.meanHeight, s.snowMean));\r
  w2 = uvec4(packHalf2x16(s.albedo.xy), packHalf2x16(vec2(s.albedo.z, s.post.x)), packHalf2x16(s.meanColor.xy), packHalf2x16(vec2(s.meanColor.z, s.post.y)));\r
}\r
`,ui={name:"standPack",glsl:fi,requires:["forestTypes"],inputs:[],uniforms:()=>({})},hi=Object.freeze(Object.defineProperty({__proto__:null,standPack:ui},Symbol.toStringTag,{value:"Module"})),mi=`// Reads the ForestStand words for land-cover (samplers uStand0..2, layout in standPack.glsl).\r
\r
ForestStand standUnpack(ivec2 pixel) {\r
  vec4 a = uintBitsToFloat(texelFetch(uStand0, pixel, 0)), b = uintBitsToFloat(texelFetch(uStand1, pixel, 0));\r
  uvec4 c = texelFetch(uStand2, pixel, 0);\r
  vec2 ab = unpackHalf2x16(c.y), mb = unpackHalf2x16(c.w);\r
  return ForestStand(vec3(unpackHalf2x16(c.x), ab.x), a.w, vec3(unpackHalf2x16(c.z), mb.x), b.x, a.x, a.y, a.z, b.y, b.z, b.w, vec2(ab.y, mb.y));\r
}\r
`,vi={name:"standRead",glsl:mi,requires:["forestTypes"],inputs:[],uniforms:()=>({})},wi=Object.freeze(Object.defineProperty({__proto__:null,standRead:vi},Symbol.toStringTag,{value:"Module"})),gi=`// View-independent land fields, baked once per world revision by the "world" pass (world.pass.glsl) and sampled by the tile passes.\r
// Each texel holds raw (unfaded) noises at full detail; the tile applies the footprint fades of land.rs itself, so a tile only\r
// differs from Rust by the bilinear reconstruction of these smooth fields and by half-float quantisation.\r
// Half floats packed in integer words (packHalf2x16): RGBA32UI and RG32UI render in core WebGL2, RGBA16F needs\r
// EXT_color_buffer_float. Read with a manual bilinear, the weights of LINEAR + CLAMP_TO_EDGE.\r
//   uWorld0 (RGBA32UI) = substrate tones m1 (regional 64 km), m2 (regional2 48 km), pv (province 900 km), reach (20 km);\r
//                        lithology planeNoise values at 9000 / 6100 / 1900 m; unused\r
//   uWorld1 (RG32UI)   = environment province (180 + 690 km), environment noise3 at 2400 / 670 m (mosaic) and 900 m (mottle)\r
uniform highp usampler2D uWorld0;\r
uniform highp usampler2D uWorld1;\r
uniform vec4 uWorldRect; // origin x, origin y, width (m), unused\r
\r
// The four texels around a world position and the weights between them. texelFetch: these are called under\r
// data-dependent branches, where implicit derivatives would force FXC to flatten.\r
struct WorldTaps {\r
  ivec2 a;\r
  ivec2 b;\r
  vec2 f;\r
};\r
\r
WorldTaps worldTaps(vec2 world, ivec2 size) {\r
  vec2 t = (world - uWorldRect.xy) / uWorldRect.z * vec2(size) - 0.5;\r
  vec2 c = floor(t);\r
  WorldTaps taps;\r
  taps.f = t - c;\r
  taps.a = clamp(ivec2(c), ivec2(0), size - 1);\r
  taps.b = clamp(ivec2(c) + 1, ivec2(0), size - 1);\r
  return taps;\r
}\r
\r
vec4 worldHalves(uvec2 word) {\r
  return vec4(unpackHalf2x16(word.x), unpackHalf2x16(word.y));\r
}\r
\r
// Substrate tones and lithology bands (.xyz) at a world position.\r
void worldSite(vec2 world, out vec4 substrate, out vec4 lithology) {\r
  WorldTaps t = worldTaps(world, textureSize(uWorld0, 0));\r
  uvec4 w00 = texelFetch(uWorld0, t.a, 0), w10 = texelFetch(uWorld0, ivec2(t.b.x, t.a.y), 0);\r
  uvec4 w01 = texelFetch(uWorld0, ivec2(t.a.x, t.b.y), 0), w11 = texelFetch(uWorld0, t.b, 0);\r
  substrate = mix(mix(worldHalves(w00.xy), worldHalves(w10.xy), t.f.x), mix(worldHalves(w01.xy), worldHalves(w11.xy), t.f.x), t.f.y);\r
  lithology = mix(mix(worldHalves(w00.zw), worldHalves(w10.zw), t.f.x), mix(worldHalves(w01.zw), worldHalves(w11.zw), t.f.x), t.f.y);\r
}\r
\r
// Environment province (.x) and mosaic, mosaic 670 m and mottle (.yzw) at a world position.\r
vec4 worldEnvironment(vec2 world) {\r
  WorldTaps t = worldTaps(world, textureSize(uWorld1, 0));\r
  vec4 w00 = worldHalves(texelFetch(uWorld1, t.a, 0).xy), w10 = worldHalves(texelFetch(uWorld1, ivec2(t.b.x, t.a.y), 0).xy);\r
  vec4 w01 = worldHalves(texelFetch(uWorld1, ivec2(t.a.x, t.b.y), 0).xy), w11 = worldHalves(texelFetch(uWorld1, t.b, 0).xy);\r
  return mix(mix(w00, w10, t.f.x), mix(w01, w11, t.f.x), t.f.y);\r
}\r
`,bi=`// Pass "world": one texel per world-grid cell (bakeWorld() = texel centre, bakeFootprint() = texel size), half floats packed\r
// into an RGBA32UI and an RG32UI word (layout in world.glsl).\r
// fbm at footprint 0 keeps every octave: tile footprints stay below the smallest octave's fade start (scale / 8 >= 625 m) at Satellite zooms.\r
// Outputs oWorld0..1 are declared by the assembler (integer world textures, NEAREST, read with world.glsl's bilinear).\r
\r
void main() {\r
  vec2 w = bakeWorld();\r
  uint seed = landSeed();\r
  // land.rs substrate: regional, regional2, province, reach (salts +1, +2, +6, +7). One fbm call site.\r
  const vec4 FBM[4] = vec4[4](vec4(64000.0, 4.0, 1.0, 0.0), vec4(48000.0, 4.0, 2.0, 1.0), vec4(900000.0, 3.0, 6.0, 0.0), vec4(20000.0, 3.0, 7.0, 0.0));\r
  vec4 tones;\r
  for (int i = 0; i < 4 + uLoopZero; i++) {\r
    vec3 p = FBM[i].w > 0.0 ? vec3(w.x + 5101.0, w.y - 2297.0, 3313.0) : vec3(w, 0.0);\r
    tones[i] = tone(fbm(p, FBM[i].x, int(FBM[i].y), 0.0, seed + uint(FBM[i].z)));\r
  }\r
  // Lithology bands (salts +21..+23); environment province with its seed offset (salts +601, +607).\r
  vec3 offset = vec3(uvec3(seed, seed >> 8, seed >> 16) & 255u) * 0.37;\r
  vec4 lith;\r
  for (int i = 0; i < 3 + uLoopZero; i++) lith[i] = planeNoise(w / (i == 0 ? 9000.0 : i == 1 ? 6100.0 : 1900.0), seed + uint(21 + i)).x;\r
  lith.w = 0.72 * noise3(vec3(w / 180000.0 + offset.xy, offset.z), seed + 601u) + 0.28 * noise3(vec3(w / 690000.0 + offset.xy, offset.z), seed + 607u);\r
  // Environment mosaic (salts +613, +617) and mottle (+701), unfaded.\r
  vec4 mosaic = vec4(0.0);\r
  for (int i = 0; i < 3 + uLoopZero; i++) mosaic[i] = noise3(vec3(w / (i == 0 ? 2400.0 : i == 1 ? 670.0 : 900.0), 0.0), seed + uint(i == 0 ? 613 : i == 1 ? 617 : 701));\r
  oWorld0 = uvec4(packHalf2x16(tones.xy), packHalf2x16(tones.zw), packHalf2x16(lith.xy), packHalf2x16(vec2(lith.z, 0.0)));\r
  oWorld1 = uvec4(packHalf2x16(vec2(lith.w, mosaic.x)), packHalf2x16(mosaic.yz), 0u, 0u);\r
}\r
`,Or=bi,Br=48,Er=2048,xi={name:"world",glsl:gi,requires:[],inputs:["height"],uniforms:()=>({})},ki=Object.freeze(Object.defineProperty({__proto__:null,WORLD_MAX_SIDE:Er,WORLD_TEXEL_METRES:Br,world:xi,worldPass:Or},Symbol.toStringTag,{value:"Module"})),yi=e=>!!e&&typeof e=="object"&&typeof e.name=="string"&&typeof e.glsl=="string"&&Array.isArray(e.requires);function Si(){const e=new Map;for(const[r,n]of Object.entries(Object.assign({"./modules/cavern/cavern.ts":Mn,"./modules/cavern/vault.ts":Sn,"./modules/climate.ts":rn,"./modules/crops.ts":ua,"./modules/crownCells.ts":wa,"./modules/crownHit.ts":xa,"./modules/crownPack.ts":Sa,"./modules/crownRead.ts":Ca,"./modules/crownShade.ts":Ma,"./modules/crownStyle.ts":Ia,"./modules/crowns.ts":ja,"./modules/envPack.ts":$a,"./modules/envRead.ts":Za,"./modules/flat/flat.ts":Qa,"./modules/forest.ts":nt,"./modules/forestCommon.ts":ot,"./modules/forestTypes.ts":lt,"./modules/holdingPack.ts":pt,"./modules/holdingRead.ts":ht,"./modules/illustration/illustration.ts":gt,"./modules/land.ts":kt,"./modules/landCover.ts":Ct,"./modules/landEnv.ts":Mt,"./modules/landGround.ts":Wt,"./modules/landHolding.ts":Et,"./modules/landPack.ts":Dt,"./modules/landPaint.ts":Ut,"./modules/landRead.ts":Kt,"./modules/landSite.ts":Jt,"./modules/landStand.ts":no,"./modules/landUse.ts":oo,"./modules/noise.ts":lo,"./modules/occupation.ts":fo,"./modules/pack.ts":mo,"./modules/paint.ts":go,"./modules/paintPack.ts":ko,"./modules/paintRead.ts":_o,"./modules/painted/painted.params.ts":en,"./modules/painted/painted.ts":Io,"./modules/painted/paintedAtlas.ts":Qr,"./modules/paper/paper.params.ts":Jr,"./modules/paper/paper.ts":ds,"./modules/paper/paperBrushes.ts":Xr,"./modules/physical/brushCrown.ts":us,"./modules/physical/landFinish.ts":gs,"./modules/physical/look.ts":Ls,"./modules/physical/waterLook.ts":Nn,"./modules/regional.ts":Ms,"./modules/relief.ts":zs,"./modules/rivers.ts":Vs,"./modules/shadePack.ts":Ys,"./modules/shadeRead.ts":Qs,"./modules/sitePack.ts":ni,"./modules/siteRead.ts":oi,"./modules/snow.ts":li,"./modules/stand.ts":pi,"./modules/standPack.ts":hi,"./modules/standRead.ts":wi,"./modules/water.ts":da,"./modules/world.ts":ki})))for(const a of Object.values(n)){if(!yi(a))continue;const t=e.get(a.name);if(t&&t!==a)throw new Error(`Ground module '${a.name}' is defined twice (${r})`);e.set(a.name,a)}return e}const q=Si(),_i=ce({look:"none"}),ge=e=>_i.find(r=>r.name===e),Pi={name:"cavern",registry:q,matches:e=>sr(e),context:e=>lr(e),passes:[{name:"cavern-wall",kind:"tile",modules:["cavernWall"],main:N.wall,outputs:k("cavern",2)},{name:"cavern-ground",kind:"tile",modules:["cavernFloor"],main:N.ground,reads:["cavern0","cavern1"],outputs:k("cavernGround",1)},{name:"cavern-floor",kind:"tile",modules:["cavernFloor"],main:N.floor,reads:["cavern0","cavern1","cavernGround0"],outputs:[...ie]},{name:"cavern-rock",kind:"tile",modules:["cavernRock"],main:N.rock,reads:["cavern0","cavern1"],outputs:k("cavernRock",1)},ge("water-river"),ge("water-fresh"),ge("water-ice"),{name:"cavern-compose",kind:"tile",modules:["cavernCompose"],main:N.compose,reads:["cavern0","water0","water1","fresh0","fresh1","fresh2","ice0","cavernRock0"]}]},Ci=Object.freeze(Object.defineProperty({__proto__:null,CAVERN_FAMILY:Pi},Symbol.toStringTag,{value:"Module"})),Li={name:"flat",registry:q,matches:e=>e.kind==="flat",passes:[{name:"flat",kind:"tile",modules:["flatPlanes"],main:wr}]},Ti=Object.freeze(Object.defineProperty({__proto__:null,FLAT_FAMILY:Li},Symbol.toStringTag,{value:"Module"})),Ri={name:"illustration",registry:q,matches:e=>e.kind==="illustration",passes:[{name:"illustration-wash",kind:"tile",modules:["illustrationWash"],main:gr}]},Mi=Object.freeze(Object.defineProperty({__proto__:null,ILLUSTRATION_FAMILY:Ri},Symbol.toStringTag,{value:"Module"})),Fi=ce({look:"read"}),ae=e=>Fi.find(r=>r.name===e),Ai=e=>Math.max(.86*Math.max(e.paintedMap.paint.crownSpacing,e.paintedMap.paint.rowSpacing),3),zi={name:"painted-map",registry:q,matches:e=>e.kind==="paintedMap",context:e=>Cr(e),passes:[{name:"painted-ground",kind:"tile",modules:["paintedGround"],main:Y.ground,outputs:k("pground",2)},{name:"painted-cover",kind:"tile",modules:["paintedTrees"],main:Y.cover,outputs:k("pcover",1),reads:["pground0","pground1"]},{name:"painted-trees",kind:"tile",modules:["paintedTrees"],main:Y.trees,outputs:[...k("water",2),...k("pcrown",1)],reads:["pground0","pground1","pcover0"]},ae("water-river"),ae("water-fresh"),ae("water-look"),ae("water-ice"),{name:"painted-compose",kind:"tile",modules:["waterLookNone","paintedCompose"],main:Y.compose,reads:["water0","water1","fresh0","fresh1","fresh2","ice0","pcrown0"]}]},Wi=Object.freeze(Object.defineProperty({__proto__:null,PAINTED_MAP_FAMILY:zi,paintedCrownFootprint:Ai},Symbol.toStringTag,{value:"Module"})),Hi=k("paper",2),Ye=e=>(r,n)=>r.recipe.kind!=="paper"||Pe(r)!==e||n>=(e===1?Lr:Tr),Oi={name:"paper",registry:q,matches:e=>e.kind==="paper",passes:[{name:"paper-ground",kind:"tile",modules:["paperGround"],main:X.ground,outputs:Hi},{name:"paper-marks",kind:"tile",modules:["paperMarks"],main:X.marks,reads:["paper0","paper1"],outputs:k("paperMarks",1),skip:Ye(1)},{name:"paper-scallops",kind:"tile",modules:["paperScallops"],main:X.scallops,reads:["paper0","paper1"],outputs:k("paperScallops",1),skip:Ye(2)},{name:"paper-finish",kind:"tile",modules:["paperFinish"],main:X.finish,reads:["paper0","paper1","paperMarks0","paperScallops0"]}]},Bi=Object.freeze(Object.defineProperty({__proto__:null,PAPER_FAMILY:Oi},Symbol.toStringTag,{value:"Module"})),Ei=`// Main of the Physical "land-cover" pass: land.rs forest and zone finish from the LandGround and LandPaint words, then the\r
// land material and the LandSite fields water reads, packed for C's water passes (water-compose writes the planes).\r
void main() {\r
  ivec2 pixel = bakePixel();\r
  LandGround g = landUnpack(pixel);\r
  LandResult r = landForest(bakeWorld(), g, paintUnpack(pixel, g));\r
  waterSitePack(r.site, r.material, oWater0, oWater1);\r
}\r
`,be=[{name:"world0",format:"rgba32ui"},{name:"world1",format:"rg32ui"}],xe=k("site",4),E=k("land",4),Xe=k("env",2),Je=k("holding",1),te=k("paint",2),Qe=k("crown",2),er=k("shade",2),rr=k("stand",3),Ii=e=>e.recipe.kind==="physical"&&(e.recipe.forest?.crowns===!1||e.recipe.appearance?.kind==="diagnostic"),ke=(e,r)=>e.modelledTrees===!0||r>=vr||e.recipe.kind==="physical"&&(e.recipe.forest?.crowns===!1||e.recipe.appearance?.kind==="diagnostic");function Ce({crownStyle:e,crownShadeStyle:r,finish:n,look:a}){const t=k("cover",2),o=[...P(E),...P(te),...P(er),...P(rr)];return[{name:"world",kind:"world",modules:["world","noise","climate"],main:Or,outputs:be,metres:Br,maxSide:Er},{name:"land-site",kind:"tile",modules:["landSite"],main:_r,outputs:xe,reads:P(be)},{name:"land-env",kind:"tile",modules:["landEnv"],main:xr,outputs:Xe,reads:[...P(xe),...P(be)]},{name:"land-ground",kind:"tile",modules:["landGround"],main:kr,outputs:E,reads:[...P(xe),...P(Xe)]},{name:"land-holding",kind:"tile",modules:["landHolding"],main:yr,outputs:Je,reads:P(E),skip:p=>!p.source.landDetail},{name:"land-paint",kind:"tile",modules:["landPaint"],main:Sr,outputs:te,reads:[...P(E),...P(Je)]},{name:"land-stand",kind:"tile",modules:["landStand"],main:Pr,outputs:rr,reads:[...P(E),...P(te)],skip:Ii},{name:"land-crown-cells",kind:"tile",modules:["crownCells"],main:ur,outputs:k("crownCell",1),reads:["stand0"],skip:ke},{name:"land-crowns",kind:"tile",modules:[e,"crownHit","crownPack"],main:mr,outputs:Qe,reads:["crownCell0","stand0"],skip:ke},{name:"land-crown-shade",kind:"tile",modules:[r,"crownShade"],main:hr,outputs:er,reads:[...P(E),...P(Qe)],skip:ke},...n?[{name:"land-cover",kind:"tile",modules:["landCover","waterSite"],main:Mr,outputs:t,reads:o},{name:"land-finish",kind:"tile",modules:["landFinish"],main:Rr,outputs:[...ie],reads:[...P(t),...P(E),...P(te)]}]:[{name:"land-cover",kind:"tile",modules:["landCover","waterSite"],main:Ei,outputs:[...ie],reads:o}],...ce({look:a})]}const qi={name:"physical",priority:1,registry:q,substitute:{waterLookWidth:"waterLookWidthPhysical"},matches:e=>e.kind==="physical"&&e.terrain?.kind!=="cavern"&&!e.water.look&&(!e.appearance||e.appearance.kind==="diagnostic")&&(!e.water.riverWidth||e.water.riverWidth==="physical"),passes:Ce({crownStyle:"crownStyle",crownShadeStyle:"crownShadeStyle",finish:!1,look:"none"})},Di=Object.freeze(Object.defineProperty({__proto__:null,PHYSICAL_FAMILY:qi,physicalPasses:Ce},Symbol.toStringTag,{value:"Module"})),Ni={name:"physical-looks",registry:q,matches:e=>e.kind==="physical"&&e.terrain?.kind!=="cavern",passes:Ce({crownStyle:"crownStyleBrush",crownShadeStyle:"crownShadeStyleBrush",finish:!0,look:"read"})},ji=Object.freeze(Object.defineProperty({__proto__:null,PHYSICAL_LOOKS_FAMILY:Ni},Symbol.toStringTag,{value:"Module"})),Gi=e=>!!e&&typeof e=="object"&&typeof e.matches=="function"&&Array.isArray(e.passes),Ir=Object.entries(Object.assign({"./families/cavern.ts":Ci,"./families/flat.ts":Ti,"./families/illustration.ts":Mi,"./families/painted-map.ts":Wi,"./families/paper.ts":Bi,"./families/physical-looks.ts":ji,"./families/physical.ts":Di})).flatMap(([,e])=>Object.values(e).filter(Gi)).sort((e,r)=>(r.priority??0)-(e.priority??0)||e.name.localeCompare(r.name));function Ui(e){return Ir.find(r=>r.matches(e))}const ol=["physical","painted-map","paper"].map(e=>Ir.find(r=>r.name===e)),nr=["coast","lake","lakeCoverage","forest","occupation","landDetail"];let $i=0,se;const Vi=()=>se;class Ki{constructor(r){this.events=r}current;light;lightKey="";root;worker;id=0;jobs=new Map;stampSource;stampLane=Promise.resolve();disposed=!1;get backend(){return"gpu-material"}configure(r,n,a){const t=`${ln(a,"full")}:${a.townGlow?.join(",")??""}`,o=t!==this.lightKey;this.light=a,this.lightKey=t;const{recipe:p,heightEncoding:i}=n,s={recipe:p,source:r,configuration:n,heightEncoding:i},l=an(s),d=JSON.stringify([p,l.land,n.waterGeometryKey,n.riverRegime,n.cartographicRivers,n.rivers?.length,n.estuaries?.length]),c=this.current;if(c&&c.appearance===d&&!tn(c.geometry,l)){o&&this.events.invalidate();return}const u=Ui(p);if(!u)throw new Error(`No ground family bakes the '${n.recipe.kind}' material recipe`);const v=++$i;this.current={id:v,configuration:n,geometry:l,appearance:d,gpu:{family:u,context:s}},se=this.current.gpu,performance.mark("material:revision",{detail:{revision:v,recipe:n.recipe.kind,family:u.name}}),this.events.invalidate()}contentRevision(){return this.current?.id??0}lighting(){return this.light}groundBake(){return this.disposed?void 0:this.current?.gpu}rootBaked(r,n,a){this.disposed||this.root&&r<this.root.revision||(this.root={revision:r,albedo:n,side:a})}bakeFailed(r){this.disposed||this.events.failed(r)}milestone(r){this.disposed||this.events.milestone(r)}preview(){const r=this.root;if(!r)return;if(r.canvas)return r.canvas;const n=qr,a=I,t=document.createElement("canvas");t.width=t.height=n;const o=t.getContext("2d").createImageData(n,n);for(let p=0;p<n;p++)for(let i=0;i<n;i++){const s=((p+a)*r.side+i+a)*4,l=(p*n+i)*4;o.data[l]=r.albedo[s],o.data[l+1]=r.albedo[s+1],o.data[l+2]=r.albedo[s+2],o.data[l+3]=255}return t.getContext("2d").putImageData(o,0,0),r.canvas=t}async brushStamps(r,n,a,t){const o=this.current?.configuration.recipe;if(o?.kind!=="illustration")throw new Error("Brush stamps belong to the illustration recipe");const p=this.stampLane.then(async()=>{t.throwIfAborted();const i=this.stampSource;if(i!==r){const l=nr.filter(c=>r[c]!==i?.[c]),d=Object.fromEntries((i?.height===r.height?l:nr).map(c=>[c,r[c]]));i?.height===r.height?await this.call({kind:"rasters",rasters:d}):await this.call({kind:"source",height:r.height,rasters:d}),this.stampSource=r}t.throwIfAborted();const s=await this.call({kind:"stamps",seed:o.seed,options:n,geometry:a});if(s.kind!=="stamps")throw new Error("The stamp planner did not return a plan");return s.plan});return this.stampLane=p.then(()=>{},()=>{}),p}call(r){if(this.disposed)return Promise.reject(new DOMException("Material revision disposed","AbortError"));if(!this.worker){const a=this.worker=new Worker(new URL(""+new URL("stampPlan.worker-BHOdVxD8.js",import.meta.url).href,import.meta.url),{...nn("magna-stamps"),type:"module"});a.onmessage=({data:t})=>{const o=this.jobs.get(t.id);o&&(this.jobs.delete(t.id),t.kind==="error"?o.reject(new Error(t.error)):o.resolve(t))},a.onerror=t=>this.stop(new Error(t.message||"Brush stamp worker stopped"))}const n=++this.id;return new Promise((a,t)=>{this.jobs.set(n,{resolve:a,reject:t}),this.worker.postMessage({...r,id:n})})}stop(r){this.worker?.terminate(),this.worker=this.stampSource=void 0;for(const n of this.jobs.values())n.reject(r);this.jobs.clear()}dispose(){this.disposed=!0,se===this.current?.gpu&&(se=void 0),this.current=this.root=void 0,this.stop(new DOMException("Material revision disposed","AbortError"))}}const sl=Object.freeze(Object.defineProperty({__proto__:null,MaterialTiles:Ki,latestGroundBake:Vi},Symbol.toStringTag,{value:"Module"}));export{q as G,Ki as M,ol as P,nl as R,br as S,ar as a,cn as b,Lr as c,ln as d,al as e,rl as f,Pe as g,sl as h,el as m,tl as n,Ai as p};
