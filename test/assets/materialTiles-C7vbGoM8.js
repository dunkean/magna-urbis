import{M as N,y as be,c as Cr,o as yr}from"./i18n-29wAdNSk.js";import{M as Dr}from"./materialLook-cXTC6acn.js";import{G as Ar}from"./submission-CDAHvXs3.js";import{j4 as Br,jn as Pr,jo as Mr,jp as Fr,jq as Sr,jr as ke,js as Ce,jt as Lr,ju as Hr,jv as ye,jw as De,jx as Er,jy as Tr,jz as Gr,jA as Qr,jB as Rr,jC as Ir,jD as Nr,jE as zr,jF as V,g5 as Or,g4 as Yr,jG as Wr,jH as Ur}from"./urbanPack-DOZOeFoL.js";import{w as b,k as B,g as jr,f as qr}from"./inputs-C_OyeKAw.js";/*! polygon-clipping 0.15.7
The MIT License (MIT)

Copyright (c) 2018 Mike Fogel <mike@fogel.ca> - covers everything not specially attributed to others below.

Copyright (c) 2016 Alexander Milevski <info@w8r.name> - covers all portions originally part of github:w8r/martinez, from which this project was forked on Febuary 2, 2018.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

*/function gi(e,r){return{...Br(e),...r,exaggeration:e.exaggeration}}const Qe=`// Presentation of material planes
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
// paper_wash.rs pigments from the albedo (no occupation context, grain or autumn hue): open land in sepia by its lightness,
// woods in olive inks, water desaturated; all tinted by the paper against parchment's own. Woods are dark green or canopy
// cover: under 3D trees the tile holds the stand cover over a crown-free colour that alone reads as open land.
vec3 paperMaterial(vec3 rgb, float liquid, float canopy) {
  if (uMaterialPaper.a == 0.) return rgb;
  vec3 tint = uMaterialPaper.rgb * (255. / vec3(238., 226., 195.));
  float lightness = dot(rgb, vec3(.30, .59, .11));
  float wood = max((1. - smoothstep(.19, .31, lightness)) * (1. - smoothstep(0., .07, rgb.r - rgb.g)), smoothstep(.2, .55, canopy));
  vec3 open = mix(vec3(.60, .55, .38), vec3(.80, .74, .57), smoothstep(.25, .60, lightness)) * mix(vec3(1.), clamp(rgb / max(lightness, .05), .75, 1.25), .25);
  vec3 forest = mix(mix(vec3(.16, .18, .05), vec3(.31, .33, .12), smoothstep(.06, .30, lightness)), vec3(.40, .39, .20), .75);
  vec3 water = mix(vec3(dot(rgb, vec3(.2126, .7152, .0722))), rgb, .6);
  // Snow (bright, colourless) stays a softened warm white, the town roofs' (cityPalette.ts parchment roofSnow): as open land
  // it turned to sepia cream. Snowed crowns lighten toward it in proportion.
  float snow = smoothstep(.62, .86, lightness) * (1. - smoothstep(.07, .18, max(rgb.r, max(rgb.g, rgb.b)) - min(rgb.r, min(rgb.g, rgb.b))));
  vec3 land = mix(mix(open, forest, wood) * tint, vec3(.951, .936, .893) * min(lightness / .9, 1.06), snow);
  return mix(land, water * tint, liquid);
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
  float px = side - ${2*N}.;
  vec3 p = vec3((tile.xy * px + ${N}.) / side, round(tile.z));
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
  surface.rgb = paperMaterial(surface.rgb, masks.r, surface.a);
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
}`,xi=`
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
}`,bi=`
vec3 sampleResolvedMaterial(highp sampler2DArray tiles, vec3 tile) {
  float side = float(textureSize(tiles, 0).x);
  vec2 uv = (tile.xy * (side - ${2*N}.) + ${N}.) / side;
  return textureLod(tiles, vec3(uv, tile.z), 0.).rgb;
}`,Kr=`#version 300 es
void main() {
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  gl_Position = vec4(corner * 2. - 1., 0., 1.);
}`,Jr=`#version 300 es
precision highp float;
precision highp sampler2DArray;
uniform sampler2DArray uTiles;
uniform vec2 uResolve; // source slot, interior UV per world metre
out vec4 color;
${Qe}
void main() {
  float interior = float(textureSize(uTiles, 0).x) - ${2*N}.;
  vec2 uv = (gl_FragCoord.xy - ${N}.) / interior;
  color = vec4(lightMaterial(vec3(uv, uResolve.x), uResolve.y, vec3(0., 0., 1.)), 1.);
}`;function Zr(e,r){return[e.mode??"physical",...e.direction,e.strength,...e.fill,e.heightMin,e.heightSpan,e.exaggeration,Number(e.night),...e.paper??[],r].join(",")}function ki(e){const r="ground:light-resolve",a=(c,u)=>new Ar(c,r,u,Cr(e)),n=e.createProgram(),o=e.createFramebuffer(),t=[];function d(){e.isContextLost()||(o&&e.deleteFramebuffer(o),n&&e.deleteProgram(n))}try{if(!n||!o)throw a("allocate","Could not allocate the tile lighting resolver.");for(const[c,u]of[[e.VERTEX_SHADER,Kr],[e.FRAGMENT_SHADER,Jr]]){const m=e.createShader(c);if(!m)throw a("allocate","Could not allocate a tile lighting shader.");t.push(m),e.shaderSource(m,u),e.compileShader(m),e.attachShader(n,m)}e.linkProgram(n)}catch(c){throw d(),c}finally{for(const c of t)e.deleteShader(c)}const i=e.getExtension("KHR_parallel_shader_compile");let s;const l=new WeakSet,h=()=>{if(e.isContextLost())return!1;if(s)return!0;if(i&&!e.getProgramParameter(n,i.COMPLETION_STATUS_KHR))return!1;if(!e.getProgramParameter(n,e.LINK_STATUS))throw a("program","Tile lighting shader: "+e.getProgramInfoLog(n));return s={light:Vr(e,n),resolve:e.getUniformLocation(n,"uResolve"),tiles:e.getUniformLocation(n,"uTiles")},!0};return{ready:h,resolve(c,u,m){if(!h())return!1;const{source:v,sourceLayer:g,target:p,targetLayer:D,side:M,uvPerMetre:w}=c;if(v===p)throw new Error("Tile lighting needs a different source and destination texture.");be(e,o,M,M),e.framebufferTextureLayer(e.FRAMEBUFFER,e.COLOR_ATTACHMENT0,p,0,D);try{if(!l.has(p)){if(e.checkFramebufferStatus(e.FRAMEBUFFER)!==e.FRAMEBUFFER_COMPLETE)throw a("allocate","Could not attach the resolved tile lighting page.");l.add(p)}e.disable(e.BLEND),e.useProgram(n),e.bindTexture(e.TEXTURE_2D_ARRAY,v);const x=s;return e.uniform1i(x.tiles,0),e.uniform2f(x.resolve,g,w),x.light(u,m),e.drawArrays(e.TRIANGLE_STRIP,0,4),!e.isContextLost()}finally{e.bindTexture(e.TEXTURE_2D_ARRAY,null),e.framebufferTextureLayer(e.FRAMEBUFFER,e.COLOR_ATTACHMENT0,null,0,0),be(e,null,M,M)}},dispose:d}}function Vr(e,r){const a=e.getUniformLocation(r,"uMaterialSun"),n=e.getUniformLocation(r,"uMaterialMode"),o=e.getUniformLocation(r,"uMaterialFill"),t=e.getUniformLocation(r,"uMaterialRelief"),d=e.getUniformLocation(r,"uMaterialSteps"),i=e.getUniformLocation(r,"uMaterialNight"),s=e.getUniformLocation(r,"uMaterialPaper"),l=e.getUniformLocation(r,"uMaterialLampCount"),h=e.getUniformLocation(r,"uMaterialLamps[0]");return(c,u)=>{e.uniform4f(a,...c.direction,c.strength),e.uniform3f(o,...c.fill),e.uniform3f(t,c.heightMin,c.heightSpan,c.exaggeration),e.uniform1i(n,c.mode==="unlit"?0:c.mode==="hillshade"?1:2),e.uniform1i(d,c.strength>0?u==="light"?4:8:0),e.uniform1i(i,Number(c.night)),e.uniform4f(s,...c.paper??[0,0,0],c.paper?1:0),l&&(e.uniform1i(l,(c.townGlow?.length??0)/3),c.townGlow?.length&&e.uniform3fv(h,c.townGlow))}}function Ci(e,r,a,n){const o=performance.now()-r,t=new TextEncoder;performance.mark(`material:light-${e}`,{detail:{ms:o,vertexBytes:t.encode(a).byteLength,fragmentBytes:t.encode(n).byteLength,lightBytes:t.encode(Qe).byteLength}})}const Xr=`// cavern.rs shared pieces: recipe uniforms, the integer hash, value noise, fbm, lattice/jitter and the fixed light.\r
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
`,_r=`// The tail of cavern.rs render(): water::apply with WaterLook::Cave over the fresh state of C's water passes, then the\r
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
`,$r=`// Final tile pass "cavern-compose": cave water over the floor (only where the rock does not fully cover it), the paper\r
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
`,en=`// cavern.rs floor(): mineral floor, damp and moss, stalagmite / pebble detail (floor_detail) and the fungus groves\r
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
`,rn=`// Tile pass "cavern-floor": the fungus caps over the floor, then the material and the LandSite render() hands to\r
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
`,nn=`// Tile pass "cavern-ground": oCavernGround0 = the lit floor colour and the grove share (f32 bits) on open floor (mass < 1).\r
void main() {\r
  uvec4 a = tCavern0(), b = tCavern1();\r
  float mass = uintBitsToFloat(a.x);\r
  vec4 g = vec4(0.0);\r
  if (mass >= 0.0 && mass < 1.0) g = cavernGround(bakeWorld(), bakeFootprint(), uintBitsToFloat(b.yz), uintBitsToFloat(a.w), uintBitsToFloat(a.z));\r
  oCavernGround0 = floatBitsToUint(g);\r
}\r
`,an=`// cavern.rs rock(): dark stone with tint, ridged cracks, fine grain, wind facets and basalt-like columns on the flats.\r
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
`,tn=`// Tile pass "cavern-rock": oCavernRock0 = the shaded rock colour (f32 bits) where the mask rises (mass > 0), else 0.\r
void main() {\r
  uvec4 a = tCavern0(), b = tCavern1();\r
  float mass = uintBitsToFloat(a.x);\r
  vec3 stone = vec3(0.0);\r
  if (mass > 0.0) stone = cavernRock(bakeWorld(), bakeFootprint(), uintBitsToFloat(b.yz), uintBitsToFloat(a.y)) * uCavernShade;\r
  oCavernRock0 = uvec4(floatBitsToUint(stone), 0u);\r
}\r
`,on=`// cavern.rs wall(), Vault::sample and the floor wetness of render(). The vault section is built once per world and\r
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
`,sn=`// Tile pass "cavern-wall": oCavern0 = rock mass (-1 outside the height grid), rim, occlusion, floor wetness;\r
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
`,f=Math.fround,ue=f(Math.SQRT2),le=(e,r,a)=>{const n=Math.min(Math.max(f(f(a-e)/f(r-e)),0),1);return f(f(n*n)*f(3-f(2*n)))};function Ae(e,r,a,n){const o=n?-1:1,t=e*e,d=(i,s,l)=>{const h=f(r[s]+l);h<r[i]&&(r[i]=h,a[i]=a[s])};for(let i=0;i<t;i++){const s=n?t-1-i:i,l=s%e,h=(s-l)/e,c=l-o,u=l+o,m=h-o,v=c>=0&&c<e,g=u>=0&&u<e,p=m>=0&&m<e;v&&d(s,s-o,1),p&&d(s,s-o*e,1),v&&p&&d(s,s-o*e-o,ue),g&&p&&d(s,s-o*e+o,ue)}}function ln(e,r,a){const n=a?-1:1,o=e*e,t=f(.5*ue);for(let d=0;d<o;d++){const i=a?o-1-d:d,s=i%e,l=(i-s)/e,h=s-n,c=s+n,u=l-n,m=h>=0&&h<e,v=c>=0&&c<e,g=u>=0&&u<e;m&&(r[i]=Math.max(r[i],f(r[i-n]-.5))),g&&(r[i]=Math.max(r[i],f(r[i-n*e]-.5))),m&&g&&(r[i]=Math.max(r[i],f(r[i-n*e-n]-t))),v&&g&&(r[i]=Math.max(r[i],f(r[i-n*e+n]-t)))}}function Be(e,r){const a=new Int32Array(e*e),n=new Float32Array(e*e);for(let o=0;o<e*e;o++){const t=r(o);a[o]=t?o:-1,n[o]=t?0:1/0}return Ae(e,n,a,!1),Ae(e,n,a,!0),[n,a]}function cn(e,r,a){const n=e.n,o=f(e.width/n),t=n-1,d=u=>{const m=Math.floor(u),v=f(u-m),g=f(v*v),p=f(g*v),D=f(1-v);return[m-1,[f(f(f(D*D)*D)/6),f(f(f(f(3*p)-f(6*g))+4)/6),f(f(f(f(f(-3*p)+f(3*g))+f(3*v))+1)/6),f(p/6)]]},[i,s]=d(f(f(f(r-e.x)/o)-.5)),[l,h]=d(f(f(f(a-e.y)/o)-.5));let c=0;for(let u=0;u<4;u++){const m=Math.min(Math.max(l+u,0),t)*n;let v=0;for(let g=0;g<4;g++)v=f(v+f(e.data[m+Math.min(Math.max(i+g,0),t)]*s[g]));c=f(c+f(v*h[u]))}return c}function Re(e,r,a){const n=e.n,o=n*n,t=f(e.width/n),d=[f(e.x),f(e.y)];a=f(a);const i=f(r.x)===d[0]&&f(r.y)===d[1]&&f(r.width)===f(e.width)&&r.n===n,s=w=>{if(i)return r.data[w];const x=w%n,P=(w-x)/n;return cn(r,f(f(d[0]+f(x*t))+f(.5*t)),f(f(d[1]+f(P*t))+f(.5*t)))},l=w=>f(e.data[w]/255)>=.5,[h,c]=Be(n,w=>!l(w)),[u]=Be(n,l),m=f(420/t);for(let w=0;w<o;w++)u[w]=Math.min(u[w],m);for(const w of[!1,!0,!1,!0])ln(n,u,w);const v=new Float32Array(o),g=new Float32Array(o);for(let w=0;w<o;w++){v[w]=s(c[w]<0?w:c[w]);const x=f(u[w]*t),P=le(180,420,x),T=f(a*f(f(f(.4+f(1.6*le(0,400,x))))+f(5*P)));g[w]=Math.max(T,Math.min(f(3*x),f(2.2*a)))}let p=new Float32Array(o);for(let w=0;w<o;w++)p[w]=f(v[w]+g[w]);let D=p.slice();for(let w=0;w<3;w++){for(let x=0;x<o;x++){if(!l(x))continue;const P=x%n,T=(x-P)/n;let G=0,k=0;for(let C=Math.max(T-1,0);C<=Math.min(T+1,n-1);C++)for(let A=Math.max(P-1,0);A<=Math.min(P+1,n-1);A++)G=f(G+p[C*n+A]),k++;D[x]=Math.max(f(G/k),f(v[x]+f(.9*g[x])))}[p,D]=[D,p]}const M=new Float32Array(o);for(let w=0;w<o;w++){const x=s(w),P=p[w],T=le(1,2.5,h[w]),G=Math.min(x,P);M[w]=f(G+f(f(P-G)*T))}return M}const Pe=new WeakMap;function dn(e,r,a){return typeof Worker>"u"?Promise.resolve(Re(e,r,a)):new Promise((n,o)=>{const t=new Worker(new URL(""+new URL("cavernVault.worker-B4TabbXc.js",import.meta.url).href,import.meta.url),{type:"module"});t.onmessage=d=>{t.terminate(),n(d.data)},t.onerror=d=>{t.terminate(),o(new Error(`cavern vault worker: ${d.message}`))},t.postMessage({cave:{...e},height:{...r},roof:a})})}function Ie(e,r,a){const n=`${a}|${r.x}|${r.y}|${r.width}|${r.n}`;let o=Pe.get(e.data);o||Pe.set(e.data,o=new Map);let t=o.get(n);return t||(t=dn(e,r,a),o.set(n,t),t.catch(()=>o.delete(n))),t}const fn=Object.freeze(Object.defineProperty({__proto__:null,vaultSection:Re,vaultTexture:Ie},Symbol.toStringTag,{value:"Module"})),O={wall:sn,ground:nn,floor:rn,rock:tn,compose:$r},Ne=e=>e.kind==="physical"&&e.terrain?.kind==="cavern",ze=e=>e.terrain;function Oe(e){const r=e.recipe.water,a={...e.recipe,water:{...r,...r.visible?{look:{kind:"cave"}}:{},coldOffset:0,thaw:0,lakeDrawdown:0,seaIce:null,waves:0,fresh:[0,0,0,0]}};return{...e,recipe:a}}const hn={name:"cavernCommon",glsl:Xr,requires:["noise"],inputs:[],uniforms:({recipe:e})=>{const{darkness:r,fungi:a}=ze(e);return{uCavernFungi:a,uCavernShade:(1-.65*r)/(1-.65*.45),uCavernPainted:+(e.appearance?.kind==="paperWash")}}},un=new Float32Array(1),pn={name:"cavernWall",glsl:on,requires:["cavernCommon","relief","rivers"],inputs:["height","cave","coast","lakeCoverage"],uniforms:({source:e})=>({uCavernVaultRect:e.cave?[e.cave.x,e.cave.y,e.cave.width,0]:[0,0,1,0]}),textures:({source:e,recipe:r})=>{const a=e.cave;return a?Ie(a,e.height,ze(r).roof).then(n=>[{name:"uCavernVault",width:a.n,height:a.n,format:"r32f",data:n,filter:"nearest"}]):[{name:"uCavernVault",width:1,height:1,format:"r32f",data:un,filter:"nearest"}]}},wn={name:"cavernFloor",glsl:en,requires:["cavernCommon","landUse","relief","rivers","land","waterSite"],inputs:["cave","occupation"],uniforms:()=>({})},mn={name:"cavernRock",glsl:an,requires:["cavernCommon"],inputs:[],uniforms:()=>({})},vn={name:"cavernCompose",glsl:_r,requires:["cavernCommon","waterBase","waterSite"],inputs:[],uniforms:()=>({})},gn=Object.freeze(Object.defineProperty({__proto__:null,CAVERN_PASS_MAINS:O,cavernCommon:hn,cavernCompose:vn,cavernContext:Oe,cavernFloor:wn,cavernRock:mn,cavernWall:pn,isCavern:Ne},Symbol.toStringTag,{value:"Module"})),xn=`// water/recipe.rs WaterLook (Multiscale, Painted) and RiverWidth for the water passes, as uniforms. Kind 0 is Satellite's\r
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
`,bn=`// No authored water look (Satellite's zoned water): the look hooks of the water passes fold away at compile time.\r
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
`,kn=`// Tile pass "water-look" (Physical looks with a Multiscale or Painted water look): the authored sea, estuary and fresh\r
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
`,Cn=`// The authored water pigments of this pixel, from the water-look words (look0, look1) of the Physical looks family.\r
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
`,yn=`// water/recipe.rs RiverWidth for the river capsules, apart from the colour looks so the land passes that query rivers stay small.\r
uniform int uWaterLookWidth; // 0 physical, 1 cartographic or thinned (screen-width threads)\r
\r
// RiverWidth::radius: cartographic and thinned threads keep a minimum screen width.\r
vec2 waterLookRadius(vec2 radius, float fp) {\r
  if (uWaterLookWidth == 0) return radius;\r
  vec2 screen = min(0.35 + 0.4 * log2(max(2.0 * radius, 6.0) / 6.0), 3.2);\r
  return max(radius, 0.5 * fp * screen);\r
}\r
`,Dn={name:"waterLook",glsl:xn,requires:["noise","land","waterBase","waterLookWidth"],inputs:["coast"],uniforms(e){const r=e.recipe.water,a=r.visible&&(r.look?.kind==="multiscale"||r.look?.kind==="painted")?r.look:void 0,n=a?a.ramp.stops:[],o=Array.from({length:8},(i,s)=>n[s]?[n[s][0],...n[s][1]]:[0,0,0,0]).flat(),t=a?.ink,d=a?.kind==="multiscale"&&r.lakes&&a.lakeIce!=null?a.lakeIce:-1;return{uWaterLookKind:a?a.kind==="multiscale"?1:2:0,uWaterLookStops:n.length,uWaterLookRamp:o,uWaterLookRiver:[...a?.kind==="painted"?a.river:[0,0,0],a?a.ramp.bandFraction:1],uWaterLookDry:[...t?.dry??[0,0,0],d],uWaterLookBed:t?.bed??[0,0,0],uWaterLookIce:t?.ice??[0,0,0],uWaterLookIceLine:t?.iceLine??[0,0,0]}}},An={name:"waterLookWidth",glsl:yn,requires:[],inputs:[],uniforms:e=>({uWaterLookWidth:e.recipe.water.visible&&e.recipe.water.riverWidth&&e.recipe.water.riverWidth!=="physical"?1:0})},Bn={name:"waterLookWidthPhysical",glsl:`uniform int uWaterLookWidth; // always 0 here

vec2 waterLookRadius(vec2 radius, float fp) {
  return radius;
}
`,requires:[],inputs:[],uniforms:()=>({uWaterLookWidth:0})},Ye=kn,Pn={name:"waterLookRead",glsl:Cn,requires:["waterLook"],inputs:[],uniforms:()=>({})},Mn={name:"waterLookNone",glsl:bn,requires:[],inputs:[],uniforms:()=>({})},Fn={name:"waterLookStage",glsl:"",requires:["waterLook","waterSite","waterBase"],inputs:["coast"],uniforms:()=>({})},Sn=Object.freeze(Object.defineProperty({__proto__:null,waterLook:Dn,waterLookNone:Mn,waterLookPass:Ye,waterLookRead:Pn,waterLookStage:Fn,waterLookWidth:An,waterLookWidthPhysical:Bn},Symbol.toStringTag,{value:"Module"})),Ln=`// Shared state of the water passes (water/mod.rs, water/winter.rs). Satellite's WaterInputs: natural water, no city water,\r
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
`,Hn=`// Final water stage (pass water-compose): sea colour mixing, estuaries, surf, fresh-water optics and the level water surface.\r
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
`,En=`// Final tile pass "water-compose": sea or fresh composition over the packed land material, then the three ground planes.\r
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
`,Tn=`// Fresh-water stage of water/mod.rs (pass water-fresh): lake shore spline, painted inland water, river channels, banks and the\r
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
`,Gn=`// Tile pass "water-fresh": the fresh-water stage of water::apply from the packed site and material, into the WaterFresh words.\r
void main() {\r
  LandSite s;\r
  Material m;\r
  waterSiteUnpack(tWater0(), tWater1(), s, m);\r
  waterFreshPack(waterFreshStage(s, m), oFresh0, oFresh1, oFresh2);\r
}\r
`,Qn=`// Tile pass "water-ice": the fresh-ice sheet (winter::fresh_ice) and the iced sea colour (sea_color + winter::sea_ice).\r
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
`,Rn=`// Tile pass "water-river": RiverTile::channel at every pixel (zero without capsules), for water-fresh.\r
void main() {\r
  riverChannelPack(riverChannel(bakeWorld(), bakeFootprint()), oRiver0, oRiver1);\r
}\r
`,In=`// RiverTile::channel's result and its packing between the water-river pass and water-fresh (two RGBA32UI words of halves).\r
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
`,Nn=`// The material and the LandSite fields water reads, packed between the last land pass and the water passes (two RGBA32UI words).\r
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
`,zn=`// Sea surface terms of water::apply (pass water-surf): the estuary share (river optics mixed into the sea) and Coast::apply.\r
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
`,On=`// Tile pass "water-surf": the estuary share and the coastal swell, foam and wave slope for water-compose.\r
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
`,Yn=`// Fresh-water sheets and coastal sea ice: water/winter.rs (pack surface, floes, sea ice, fresh ice). Winter::new is folded into the\r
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
`,Wn=2*Math.PI,X=(e,r,a)=>{const n=Math.min(1,Math.max(0,(a-e)/(r-e)));return n*n*(3-2*n)},Un=e=>e-Math.floor(e);function We(e,r,a,n){let o=(Math.imul(e,2654435769)^Math.imul(r,2246822507)^Math.imul(a,3266489909)^n)>>>0;return o=Math.imul(o^o>>>16,2146121005)>>>0,o=Math.imul(o^o>>>15,2221713035)>>>0,(o^o>>>16)>>>0}function Ue(e){const r=e.recipe.water,a=r.visible&&r.seaInMaterial!==!1;return{...r,waves:a?r.waves:0,seaIce:a?r.seaIce:void 0,lakeDrawdown:r.lakes?r.lakeDrawdown:0,proceduralLakeShore:r.lakes&&r.proceduralLakeShore}}function je(e){const{temperature:r,rainfall:a,date:n}=e.recipe.climate,o=Ue(e),t=6+.5*Math.max(10-r,0),d=r+t,i=r-t-o.coldOffset,s=.5-.5*Math.cos(Wn*Un(n+1-.08)),l=a/Math.max(10*(d+i)+280,120),h=X(.12,.7,l),c=X(2,-5,i+(d-i)*s+o.thaw)*h,u=X(.325,.575,Math.max(c,X(2.5,-2.5,d)*h));return{warmest:d,coldest:i,rainfall:a,phase:s,thaw:o.thaw,seaIce:o.seaIce??-1,coastSnow:u}}const jn={name:"waterBase",glsl:Ln,requires:["noise","land"],inputs:[],uniforms:e=>{const r=Ue(e),{source:a,recipe:n}=e,o=je(e),t=n.seed>>>0,d=!!a.coast,i=r.seaInMaterial!==!1,s=We(7,3,1,t+771>>>0),l=.6*((s&1023)/1023-.5),h=d&&i&&r.waves>0?Math.min(2,Math.max(0,r.waves)):0;return{uWaterSwitch:[+r.visible,+d,+i,+r.riverMouths],uWaterLakes:[+(r.lakes&&!!a.lakeCoverage),+(r.lakes&&!!a.lake),+r.proceduralLakeShore,r.lakeDrawdown],uWaterFresh:r.fresh,uWaterReach:r.reach,uWaterBed:r.bed,uWaterCoast:[Math.cos(l),Math.sin(l),95+60*(s>>>10&255)/255,h],uWaterMapWidth:a.height.width,uWaterClimate:[o.warmest,o.coldest,o.rainfall,o.phase],uWaterIce:[o.thaw,o.seaIce,o.coastSnow,0],uWaterSeed:[t&65535,t>>>16]}}},Y=()=>({}),qn={name:"waterSite",glsl:Nn,requires:["land"],inputs:[],uniforms:Y},Kn={name:"riverState",glsl:In,requires:[],inputs:[],uniforms:Y},Jn={name:"waterFresh",glsl:Tn,requires:["waterBase","waterSite","riverState","riverMouth","waterLook"],inputs:["lake","lakeCoverage"],uniforms:Y},Zn={name:"waterWinter",glsl:Yn,requires:["waterBase","waterSite"],inputs:[],uniforms:Y},Vn={name:"waterSurf",glsl:zn,requires:["waterBase","waterSite","riverMouth"],inputs:["coast"],uniforms:Y},Xn={name:"waterCompose",glsl:Hn,requires:["waterBase","waterSite"],inputs:[],uniforms:Y},ae=[{name:"water0",format:"rgba32ui"},{name:"water1",format:"rgba32ui"}],_=["water0","water1","fresh0","fresh1","fresh2"];function te({look:e}){const r=e==="read"?"waterLookRead":"waterLookNone",a=e==="read"?["look0","look1"]:[],n=[{name:"water-river",kind:"tile",modules:["riverChannel"],main:Rn,outputs:b("river",2)},{name:"water-fresh",kind:"tile",modules:["waterFresh"],main:Gn,reads:["water0","water1","river0","river1"],outputs:b("fresh",3)},{name:"water-ice",kind:"tile",modules:[r,"waterWinter"],main:Qn,reads:[..._,...a],outputs:b("ice",1)},{name:"water-surf",kind:"tile",modules:["waterSurf"],main:On,reads:[..._,"ice0"],outputs:b("surf",1)},{name:"water-compose",kind:"tile",modules:[r,"waterCompose","physicalLookDiagnostic"],main:En,reads:[..._,"ice0","surf0",...a]}];if(e==="none")return n;const o={name:"water-look",kind:"tile",modules:["waterLookStage"],main:Ye,outputs:b("look",2),reads:_,skip:t=>t.recipe.kind!=="physical"||!t.recipe.water.visible||!(t.recipe.water.look?.kind==="multiscale"||t.recipe.water.look?.kind==="painted")};return[...n.slice(0,2),o,...n.slice(2)]}const _n=Object.freeze(Object.defineProperty({__proto__:null,WATER_SITE_OUTPUTS:ae,forestHash:We,riverState:Kn,waterBase:jn,waterCompose:Xn,waterFresh:Jn,waterPasses:te,waterSite:qn,waterSurf:Vn,waterWinter:je,waterWinterModule:Zn},Symbol.toStringTag,{value:"Module"})),$n=`// occupation.rs pieces shared by the holding pass and the paint pass: the site, the surface noise, crop colours and the Holding result.\r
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
`,ea={name:"crops",glsl:$n,requires:["noise"],inputs:["landDetail"],uniforms:()=>({})},ra=Object.freeze(Object.defineProperty({__proto__:null,crops:ea},Symbol.toStringTag,{value:"Module"})),na=`// The crown cell table of a tile (pass "land-crown-cells"): every candidate crown cell the tile's pixels can visit is searched\r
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
`,aa=`// Tile pass "land-crown-cells": the crown cell table of the tile (output oCrownCell0, layout in crownCells.glsl), read by\r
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
`,qe=aa,ta={name:"crownCells",glsl:na,requires:["crowns"],inputs:[],uniforms:()=>({})},oa=Object.freeze(Object.defineProperty({__proto__:null,crownCells:ta,crownCellsPass:qe},Symbol.toStringTag,{value:"Module"})),sa=`// The build half of ForestTile::crowns (pass "land-crowns"): the crowns land-crown-cells marked alive (sampler uCrownCell0),\r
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
`,ia={name:"crownHit",glsl:sa,requires:["crowns","crownCells"],inputs:[],uniforms:()=>({})},la=Object.freeze(Object.defineProperty({__proto__:null,crownHit:ia},Symbol.toStringTag,{value:"Module"})),ca=`// The packed crown Hit: two RGBA32UI words written by land-crowns (samplers uCrown0..1). Only the fields the forest stage reads.\r
\r
void crownPack(Hit h, out uvec4 w0, out uvec4 w1) {\r
  float flags = (h.has ? 1.0 : 0.0) + (h.crown.needle ? 2.0 : 0.0) + (h.crown.riparian ? 4.0 : 0.0);\r
  w0 = uvec4(h.has ? h.crown.id : 0u, floatBitsToUint(h.has ? h.top : 0.0), packHalf2x16(vec2(h.cover, h.near)), packHalf2x16(vec2(h.relative, h.crown.radius)));\r
  w1 = uvec4(packHalf2x16(h.slope), packHalf2x16(vec2(h.crown.edge, flags)), crownInkWord(h), 0u);\r
}\r
`,da={name:"crownPack",glsl:ca,requires:["forestCommon","pack"],inputs:[],uniforms:()=>({})},fa=Object.freeze(Object.defineProperty({__proto__:null,crownPack:da},Symbol.toStringTag,{value:"Module"})),ha=`// forestHit for the land-cover pass: the crown Hit of this pixel from the land-crowns words. Where land-crowns was skipped\r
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
`,ua={name:"crownRead",glsl:ha,requires:["forestCommon"],inputs:[],uniforms:()=>({})},pa=Object.freeze(Object.defineProperty({__proto__:null,crownRead:ua},Symbol.toStringTag,{value:"Module"})),wa=`// forest.rs resolved-crown shading (bare_crown, leaf_clump, resolved_color) as its own pass ("land-crown-shade"), from the\r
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
`,ma=`// Tile pass "land-crown-shade": shades the land-crowns Hit over the LandGround words (outputs oShade0..1, RGBA32UI). Skipped with land-crowns.\r
void main() {\r
  shadePack(crownShade(bakeWorld(), landUnpack(bakePixel())), oShade0, oShade1);\r
}\r
`,Ke=ma,va={name:"crownShade",glsl:wa,requires:["noise","climate","relief","landUse","stand","regional","forestCommon","land","crownRead","pack","landRead","shadePack"],inputs:["forest","bank","occupation"],uniforms:()=>({})},ga=Object.freeze(Object.defineProperty({__proto__:null,crownShade:va,crownShadePass:Ke},Symbol.toStringTag,{value:"Module"})),xa=`// The crown outline style of land-crowns and land-crown-shade, chosen per family by its pass modules: this file is the plain\r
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
`,ba=`// The plain crown shading of land-crown-shade (no brushes): see crownStyle.glsl.\r
bool crownBrushed() {\r
  return false;\r
}\r
\r
float crownInk() {\r
  return 1.0;\r
}\r
`,ka=`// The brushed Multiscale crown style (render3d-brush, forest.rs Hit::add with brushes true), selected by the physical-looks\r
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
`,Ca=`// The brushed Multiscale crown shading (forest.rs with brushes true): relief 0.25, no needle slope clamp, no leaf clump, and\r
// the crown colour times the brush ink packed by land-crowns in w1.z. Selected by the physical-looks family.\r
bool crownBrushed() {\r
  return uBrushCrowns > 0.0;\r
}\r
\r
float crownInk() {\r
  return crownBrushed() ? unpackHalf2x16(texelFetch(uCrown1, bakePixel(), 0).z).x : 1.0;\r
}\r
`,ya={name:"crownStyle",glsl:xa,requires:["forestCommon"],inputs:[],uniforms:()=>({})},Da={name:"crownShadeStyle",glsl:ba,requires:[],inputs:[],uniforms:()=>({})},Aa={name:"crownStyleBrush",glsl:ka,requires:["forestCommon","physicalBrushCrown"],inputs:[],uniforms:()=>({})},Ba={name:"crownShadeStyleBrush",glsl:Ca,requires:["physicalBrushCrown"],inputs:[],uniforms:()=>({})},Pa=Object.freeze(Object.defineProperty({__proto__:null,crownShadeStyle:Da,crownShadeStyleBrush:Ba,crownStyle:ya,crownStyleBrush:Aa},Symbol.toStringTag,{value:"Module"})),Ma=`// forest.rs ForestTile::crowns and crown(): the resolved-crown search over the bounded cell neighbourhood (at most 5 x 5 cells on each of the 7 levels,\r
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
`,Fa=`// Tile pass "land-crowns": the resolved crowns of the alive cells of land-crown-cells where the pixel's stand shows crowns (reads\r
// uCrownCell0 and uStand0, outputs oCrown0..1, RGBA32UI). The baker skips it when the tile footprint is at least uCrownLimit\r
// (see B-passes.md); the forest stage then never reads these words.\r
void main() {\r
  crownPack(forestHit(bakeWorld(), max(bakeFootprint(), 0.02)), oCrown0, oCrown1);\r
}\r
`,Je=Fa,Sa={name:"crowns",glsl:Ma,requires:["noise","climate","relief","landUse","stand","forestCommon","rivers"],inputs:["height","coast","lakeCoverage","forest","bank","occupation","beach"],uniforms:()=>({uForestLevels:7})},Ze=20,La=Object.freeze(Object.defineProperty({__proto__:null,CROWN_FOOTPRINT_LIMIT:Ze,crowns:Sa,crownsPass:Je},Symbol.toStringTag,{value:"Module"})),Ha=`// The packed LandEnv intermediate: two RGBA32UI words written by land-env and read by land-ground (samplers uEnv0..1).\r
// Unit shares as unorm8, the four unbounded fields as halves; clay and perennial snow are not read after the environment.\r
\r
void envPack(LandEnv e, out uvec4 w0, out uvec4 w1) {\r
  Environment v = e.env;\r
  Landforms u = v.units;\r
  w0 = uvec4(pk4(vec4(v.sand, v.bare, v.mineral, v.organic)), pk4(vec4(v.rock, v.grass, v.snow, v.thinSnow)), pk4(vec4(v.tone, v.wet, u.sand, u.gravel)), pk4(vec4(u.pavement, u.pan, u.rim, u.wash)));\r
  w1 = uvec4(pk4(vec4(v.regionalForest, e.beach, e.tended)), packHalf2x16(vec2(v.temperature, v.moisture)), packHalf2x16(vec2(v.slope, v.mottle)), pk4(vec4(e.diagnostic, 0.0)));\r
}\r
`,Ea={name:"envPack",glsl:Ha,requires:["land","pack"],inputs:[],uniforms:()=>({})},Ta=Object.freeze(Object.defineProperty({__proto__:null,envPack:Ea},Symbol.toStringTag,{value:"Module"})),Ga=`// Reads the LandEnv words for land-ground (samplers uEnv0..1).\r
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
`,Qa={name:"envRead",glsl:Ga,requires:["land","pack"],inputs:[],uniforms:()=>({})},Ra=Object.freeze(Object.defineProperty({__proto__:null,envRead:Qa},Symbol.toStringTag,{value:"Module"})),Ia=`// recipe.rs Sampler::Flat: one constant material (the paper colour at the world's flat height) for flat worlds.\r
uniform vec3 uFlatAlbedo;\r
uniform float uFlatHeight;\r
`,Na=`// Final tile pass "flat": MaterialSample { albedo, height, ..default } on every pixel (Rust sends it as constant planes).\r
void main() {\r
  Material m = materialDefault();\r
  m.albedo = uFlatAlbedo;\r
  m.height = uFlatHeight;\r
  encodeMaterial(m);\r
}\r
`,Ve=Na,za={name:"flatPlanes",glsl:Ia,requires:[],inputs:[],uniforms:({recipe:e})=>({uFlatAlbedo:e.albedo,uFlatHeight:e.height})},Oa=Object.freeze(Object.defineProperty({__proto__:null,flatPlanes:za,flatPlanesPass:Ve},Symbol.toStringTag,{value:"Module"})),Ya=`// forest.rs: stand mean, stand mosaic, galleries and resolved crowns (terrainForest.ts / Render V2).\r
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
`,Wa={name:"forest",glsl:Ya,requires:["noise","climate","landUse","stand","forestCommon","regional","paint"],inputs:["forest","bank","occupation"],uniforms:()=>({})},Ua=Object.freeze(Object.defineProperty({__proto__:null,forest:Wa},Symbol.toStringTag,{value:"Module"})),ja=`// forest.rs pieces shared by the crown search pass and the forest pass: tables, stand density and radius, galleries, occupation trees, forest noise, Crown and Hit.\r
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
`,qa={name:"forestCommon",glsl:ja,requires:["noise","climate","landUse","forestTypes","stand"],inputs:["forest","bank","beach"],uniforms:()=>({})},Ka=Object.freeze(Object.defineProperty({__proto__:null,forestCommon:qa},Symbol.toStringTag,{value:"Module"})),Ja=`// forest.rs types and pure stand formulas shared by the forest passes, without grid samplers: land-cover reads only words.\r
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
`,Za={name:"forestTypes",glsl:Ja,requires:["noise","climate"],inputs:[],uniforms:()=>({})},Va=Object.freeze(Object.defineProperty({__proto__:null,forestTypes:Za},Symbol.toStringTag,{value:"Module"})),Xa=`// The packed Holding: one RGBA32UI word set written by land-holding and read by land-paint (sampler uHolding0).\r
\r
void holdingPack(Holding h, out uvec4 w0) {\r
  w0 = uvec4(packHalf2x16(h.color.xy), packHalf2x16(vec2(h.color.z, h.edge)), packHalf2x16(h.slope), pk4(vec4(h.roughness, h.crop, h.hasCrop ? 1.0 : 0.0, 0.0)));\r
}\r
`,_a={name:"holdingPack",glsl:Xa,requires:["crops","pack"],inputs:[],uniforms:()=>({})},$a=Object.freeze(Object.defineProperty({__proto__:null,holdingPack:_a},Symbol.toStringTag,{value:"Module"})),et=`// Reads the Holding word set for land-paint (sampler uHolding0).\r
\r
Holding holdingUnpack(ivec2 pixel) {\r
  uvec4 w = texelFetch(uHolding0, pixel, 0);\r
  vec2 cz = unpackHalf2x16(w.y);\r
  vec4 r = upk4(w.w);\r
  return Holding(vec3(unpackHalf2x16(w.x), cz.x), r.x, unpackHalf2x16(w.z), r.z > 0.5, r.y, cz.y);\r
}\r
`,rt={name:"holdingRead",glsl:et,requires:["crops","pack"],inputs:[],uniforms:()=>({})},nt=Object.freeze(Object.defineProperty({__proto__:null,holdingRead:rt},Symbol.toStringTag,{value:"Module"})),at=`// brushes/mod.rs render() and brushes/wash.rs color(): the Illustration sheet's watercolour wash under the foreground stamps.\r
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
`,tt=`// Final tile pass "illustration-wash": brushes/mod.rs render() per pixel (the foreground stamps are a separate product).\r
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
`,Xe=tt,ot={name:"illustrationWash",glsl:at,requires:["noise"],inputs:["height","coast","lake","lakeCoverage","occupation","landDetail","forest"],uniforms:({recipe:e})=>{const r=e.seed>>>0,a=e.wash;return{uIllusPaper:e.paper,uIllusWash:a?[1,a.atlas==="ink"?1:0,a.climate.temperature,a.climate.rainfall]:[0,0,0,0],uIllusSeed:[r&65535,r>>>16]}}},st=Object.freeze(Object.defineProperty({__proto__:null,illustrationPass:Xe,illustrationWash:ot},Symbol.toStringTag,{value:"Module"})),it=`// land.rs: physical land from climate and substrate to occupation and canopy (LandTile::pixel), with ground_detail.rs\r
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
`,lt={name:"land",glsl:it,requires:["climate","relief"],inputs:[],uniforms:e=>({uLandForest:[Number(e.recipe.forest?.floor??!0),Number(e.recipe.forest?.crowns??!0)]})},ct=Object.freeze(Object.defineProperty({__proto__:null,land:lt},Symbol.toStringTag,{value:"Module"})),dt=`// land.rs stage 2b (forest): stands and crowns over the painted ground, zone finish, and variants/light.rs.\r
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
  // Keep the woodland wash below the meshes without the flat stand mosaic or canopy relief. The canopy byte keeps the stand\r
  // cover: the Painted satellite wash (materialLight.ts paperMaterial) inks woods by it, the crown-free colour alone read as\r
  // open land and turned sepia under the 3D trees.\r
  if (fp < uModelledTreeFootprint) {\r
    if (s.height >= 0.0) {\r
      material.albedo = toDisplay(s.meanColor);\r
      material.canopy = s.meanCanopy;\r
    }\r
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
`,ft=`// Tile pass "land-cover" for testing without water: stands and crowns, zone finish, material planes.\r
// The real final pass is A's physical main: landForest(...) then C's water stage, then encodeMaterial.\r
void main() {\r
  ivec2 pixel = bakePixel();\r
  LandGround g = landUnpack(pixel);\r
  encodeMaterial(landForest(bakeWorld(), g, paintUnpack(pixel, g)).material);\r
}\r
`,ht=ft,_e=32,ut={name:"landCover",glsl:dt,requires:["noise","climate","relief","forestTypes","regional","paint","land","shadeRead","standRead","pack","landRead","paintRead","physicalLook"],inputs:[],uniforms:e=>({uModelledTreeFootprint:e.modelledTrees?_e:0})},pt=Object.freeze(Object.defineProperty({__proto__:null,STAND_FOOTPRINT_LIMIT:_e,landCover:ut,landCoverPass:ht},Symbol.toStringTag,{value:"Module"})),wt=`// land.rs stage 1b (environment): environment and snow, landforms.\r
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
`,mt=`// Tile pass "land-env": environment, snow and landforms from the LandSiteSub words (outputs oEnv0..1, RGBA32UI).\r
void main() {\r
  envPack(landEnv(bakeWorld(), siteUnpack(bakePixel())), oEnv0, oEnv1);\r
}\r
`,$e=mt,vt={name:"landEnv",glsl:wt,requires:["noise","climate","world","relief","snow","landUse","stand","land","pack","siteRead","envPack","physicalLook","physicalLookDiagnostic"],inputs:["forest","bank","occupation","beach"],uniforms:()=>({})},gt=Object.freeze(Object.defineProperty({__proto__:null,landEnv:vt,landEnvPass:$e},Symbol.toStringTag,{value:"Module"})),xt=`// land.rs stage 1c (ground): micro relief, open ground and ground_detail.rs.\r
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
`,bt=`// Tile pass "land-ground": micro relief, open ground and ground detail from the LandSiteSub and LandEnv words (outputs oLand0..3, RGBA32UI).\r
void main() {\r
  ivec2 pixel = bakePixel();\r
  landPack(landGround(bakeWorld(), siteUnpack(pixel), envUnpack(pixel)), oLand0, oLand1, oLand2, oLand3);\r
}\r
`,er=bt,kt={name:"landGround",glsl:xt,requires:["noise","climate","relief","land","pack","siteRead","envRead","landPack","physicalLook"],inputs:[],uniforms:()=>({})},Ct=Object.freeze(Object.defineProperty({__proto__:null,landGround:kt,landGroundPass:er},Symbol.toStringTag,{value:"Module"})),yt=`// occupation.rs holding_position + holding: crop holdings on the land-detail raster, as their own pass ("land-holding").\r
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
`,Dt=`// Tile pass "land-holding": crop holdings from the LandGround words (output oHolding0, RGBA32UI). Skipped when the source has no land-detail raster.\r
void main() {\r
  holdingPack(landHolding(bakeWorld(), landUnpack(bakePixel())), oHolding0);\r
}\r
`,rr=Dt,At={name:"landHolding",glsl:yt,requires:["noise","climate","relief","crops","land","pack","landRead","holdingPack"],inputs:["landDetail"],uniforms:()=>({})},Bt=Object.freeze(Object.defineProperty({__proto__:null,landHolding:At,landHoldingPass:rr},Symbol.toStringTag,{value:"Module"})),Pt=`// The packed LandGround intermediate: four RGBA32UI attachments (16 words), written by land-ground and read by land-paint and land-cover\r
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
`,Mt={name:"landPack",glsl:Pt,requires:["land","pack"],inputs:[],uniforms:()=>({})},Ft=Object.freeze(Object.defineProperty({__proto__:null,landPack:Mt},Symbol.toStringTag,{value:"Module"})),St=`// land.rs stage 2a (paint): occupation paint and the floor-only regional forest.\r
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
`,Lt=`// Tile pass "land-paint": occupation paint and regional forest over the LandGround and Holding words (outputs oPaint0..1, RGBA32UI).\r
void main() {\r
  ivec2 pixel = bakePixel();\r
  paintPack(landPaint(bakeWorld(), landUnpack(pixel), holdingUnpack(pixel)), oPaint0, oPaint1);\r
}\r
`,nr=Lt,Ht={name:"landPaint",glsl:St,requires:["noise","climate","relief","landUse","paint","crops","occupation","regional","land","pack","landRead","holdingRead","paintPack","physicalLook"],inputs:["occupation","landDetail"],uniforms:()=>({})},Et=Object.freeze(Object.defineProperty({__proto__:null,landPaint:Ht,landPaintPass:nr},Symbol.toStringTag,{value:"Module"})),Tt=`// Reads the LandGround words for land-paint and land-cover (samplers uLand0..3).\r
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
`,Gt={name:"landRead",glsl:Tt,requires:["land","pack"],inputs:[],uniforms:()=>({})},Qt=Object.freeze(Object.defineProperty({__proto__:null,landRead:Gt},Symbol.toStringTag,{value:"Module"})),Rt=`// land.rs stage 1a (site + substrate): shore and coast relief, TPI taps, water cover and the substrate with lithology.\r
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
`,It=`// Tile pass "land-site": site and substrate into the LandSiteSub words (outputs oSite0..3, RGBA32UI).\r
void main() {\r
  sitePack(landSite(bakeWorld()), oSite0, oSite1, oSite2, oSite3);\r
}\r
`,ar=It,Nt={name:"landSite",glsl:Rt,requires:["noise","climate","world","relief","rivers","land","pack","sitePack"],inputs:["height","shore","coast","lakeCoverage"],uniforms:()=>({})},zt=Object.freeze(Object.defineProperty({__proto__:null,landSite:Nt,landSitePass:ar},Symbol.toStringTag,{value:"Module"})),Ot=`// land.rs stage 2b, first half: the stand stage of ForestTile::apply (forestStand), written as the ForestStand words.\r
\r
// The stand stage of ForestTile::apply under landForest's condition, a no-op stand elsewhere.\r
ForestStand landStand(vec2 world, LandGround g, LandPaint p) {\r
  if (!g.inside || uPhysicalLookKind == 1 || uLandForest.y <= 0.0 || !mHasForestField()) return standState(-1.0);\r
  Paint paint = p.paint;\r
  return forestStand(world, ForestMaterial(g.open, paint.on ? paintGuide(paint, g.open) : g.open, paint, occAt(world), g.closed, g.woods, g.flats, g.sediment, g.flr, g.beach, g.water, g.bare, g.groundGradient, g.temperature, lookPhysicalCanopy()), p.material);\r
}\r
`,Yt=`// Tile pass "land-stand": the stand mean and mosaic of ForestTile::apply from the LandGround and LandPaint words (outputs oStand0..2, RGBA32UI).\r
void main() {\r
  ivec2 pixel = bakePixel();\r
  LandGround g = landUnpack(pixel);\r
  ForestStand s = landStand(bakeWorld(), g, paintUnpack(pixel, g));\r
  standPack(s, oStand0, oStand1, oStand2);\r
}\r
`,tr=Yt,Wt={name:"landStand",glsl:Ot,requires:["noise","climate","relief","landUse","stand","regional","forestCommon","paint","land","forest","pack","landRead","paintRead","physicalLook","standPack"],inputs:["forest","bank","occupation","beach"],uniforms:()=>({})},Ut=Object.freeze(Object.defineProperty({__proto__:null,landStand:Wt,landStandPass:tr},Symbol.toStringTag,{value:"Module"})),jt=`// forest.rs occupation ByteTexture queries shared by every land stage (ForestField::occupation, ByteTexture::classes, occupation.rs tended_share).\r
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
`,qt={name:"landUse",glsl:jt,requires:[],inputs:["occupation"],uniforms:()=>({})},Kt=Object.freeze(Object.defineProperty({__proto__:null,landUse:qt},Symbol.toStringTag,{value:"Module"})),Jt=`// Shared lattice noise of the physical land (land.rs quintic/gradient/noise/plane_noise/pattern/rotate, crate::forest::forest_hash).\r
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
`,Zt={name:"noise",glsl:Jt,requires:[],inputs:[],uniforms:()=>({uLoopZero:0})},Vt=Object.freeze(Object.defineProperty({__proto__:null,noise:Zt},Symbol.toStringTag,{value:"Module"})),Xt=`// occupation.rs (land-use paint from terrainMaterialOccupation.ts) and the occupation ByteTexture queries of forest.rs\r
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
`,_t={name:"occupation",glsl:Xt,requires:["noise","landUse","paint","crops"],inputs:["occupation","landDetail"],uniforms:()=>({})},$t=Object.freeze(Object.defineProperty({__proto__:null,occupation:_t},Symbol.toStringTag,{value:"Module"})),eo=`// Word packing for the RGBA32UI pass intermediates. GLSL ES 3.00 has packHalf2x16 but no packUnorm4x8.\r
\r
uint pk4(vec4 v) {\r
  uvec4 b = uvec4(floor(clamp(v, 0.0, 1.0) * 255.0 + 0.5));\r
  return b.x | b.y << 8 | b.z << 16 | b.w << 24;\r
}\r
\r
vec4 upk4(uint w) {\r
  return vec4(uvec4(w, w >> 8, w >> 16, w >> 24) & 255u) / 255.0;\r
}\r
`,ro={name:"pack",glsl:eo,requires:[],inputs:[],uniforms:()=>({})},no=Object.freeze(Object.defineProperty({__proto__:null,pack:ro},Symbol.toStringTag,{value:"Module"})),ao=`// occupation.rs Paint as the forest stage reads it (guide, apply_albedo), and the paint-pass result.\r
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
`,to={name:"paint",glsl:ao,requires:["noise"],inputs:[],uniforms:()=>({})},oo=Object.freeze(Object.defineProperty({__proto__:null,paint:to},Symbol.toStringTag,{value:"Module"})),so=`// The packed LandPaint intermediate: two RGBA32UI words written by land-paint and read by land-cover (samplers uPaint0..1).\r
// Material height and snow are unchanged by paint and come from the LandGround words.\r
\r
void paintPack(LandPaint p, out uvec4 w0, out uvec4 w1) {\r
  Material m = p.material;\r
  w0 = uvec4(packHalf2x16(m.albedo.xy), packHalf2x16(vec2(m.albedo.z, m.normal.x)), packHalf2x16(vec2(m.normal.y, 0.0)), pk4(vec4(m.roughness, p.paint.opacity, p.paint.extraSnow, p.paint.orchard)));\r
  w1 = uvec4(packHalf2x16(p.paint.target.xy), packHalf2x16(vec2(p.paint.target.z, p.paint.on ? 1.0 : 0.0)), packHalf2x16(vec2(p.paint.heath, 0.0)), 0u);\r
}\r
`,io={name:"paintPack",glsl:so,requires:["paint","land","pack"],inputs:[],uniforms:()=>({})},lo=Object.freeze(Object.defineProperty({__proto__:null,paintPack:io},Symbol.toStringTag,{value:"Module"})),co=`// Reads the LandPaint words for land-cover (samplers uPaint0..1).\r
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
`,fo={name:"paintRead",glsl:co,requires:["paint","land","pack"],inputs:[],uniforms:()=>({})},ho=Object.freeze(Object.defineProperty({__proto__:null,paintRead:fo},Symbol.toStringTag,{value:"Module"})),uo="data:image/png;base64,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";let po;function or(){return po??=Promise.resolve().then(()=>Pr("uPaintedAtlas",uo,4))}const wo=Object.freeze(Object.defineProperty({__proto__:null,loadPaintedAtlas:or},Symbol.toStringTag,{value:"Module"})),mo=`// Painted map helpers shared by its passes: painted_map.rs pigments, water wash and crown laying, tree_brushes.rs brush choice\r
// (Flora::pick) and atlas sampling (Atlas::level / Atlas::sample). Rust's mix / mix_color are a + (b - a) t: prmix / rmix.\r
uniform vec3 uPaintGrass, uPaintMoss, uPaintDryGrass, uPaintStone, uPaintTown, uPaintSand, uPaintSeaDeep, uPaintSeaMiddle, uPaintSeaShallow;\r
uniform vec3 uPaintWaterLine, uPaintFieldInk, uPaintOrchard, uPaintWood, uPaintCrownInk, uPaintCrownMean;\r
uniform vec3 uPaintCrops[4];\r
uniform vec3 uPaintCrowns[4];\r
uniform vec4 uPaintShape; // grain, beach width, shelf width, crown spacing\r
uniform vec4 uPaintRows; // row spacing, sea lines, forest (0/1), summer\r
uniform vec4 uPaintFlora; // water visible in w\r
uniform vec4 uPaintMix; // vegetationMix.ts: the zone's first uPaintedFlora row, its woods' openness, deciduous leafless in winter (0/1), leafless family id\r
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
const int PAINT_FAMILY_ROW = 66; // vegetationMix.ts VEGETATION_FAMILY_ROW\r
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
// vegetationMix.ts vegetationPick: the family of the zone's table row, its brush, turn and tint. setting: 0 woods, 1 scrub,\r
// 2 marsh, 3 orchard, 4 hedge; a woods tree of needle share \`needle\` takes the zone's needle row (5).\r
Brush paintPick(int setting, float needle, float leaf, uint hash) {\r
  uint more = fhash(ivec3(int(hash), 7, 0), 0x7ee5u);\r
  int row = int(uPaintMix.x) + (setting == 0 && paintFraction(hash, 8) < needle ? 5 : setting);\r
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
  if (texelFetch(uPaintedFlora, ivec2(0, PAINT_FAMILY_ROW + family), 0).w > 0.0 && uPaintMix.z > 0.0 && paintFraction(hash, 24) >= leaf) family = int(uPaintMix.w);\r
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
// Atlas::sample: (straight shade, ink, 0, coverage) of a brush at crown-local coordinates, bilinear within its cell. Levels are stacked\r
// with \`rows\` brush rows each (the texture's height over 4 * (1 + 2 + 4 + 8 + 16) px), so the atlas layout is the texture's.\r
vec4 paintAtlas(int level, Brush brush, vec2 local) {\r
  vec2 turned = vec2(local.x * brush.turn.x + local.y * brush.turn.y, local.y * brush.turn.x - local.x * brush.turn.y);\r
  vec2 uv = 0.5 + (brush.mirror ? turned.yx : turned) * brush.scale;\r
  if (any(lessThan(uv, vec2(0.0))) || any(greaterThanEqual(uv, vec2(1.0)))) return vec4(0.0);\r
  int cell = 4 << level;\r
  int rows = textureSize(uPaintedAtlas, 0).y / 124;\r
  ivec2 origin = ivec2(brush.index % 16 * cell, brush.index / 16 * cell + rows * 4 * ((1 << level) - 1));\r
  vec2 g = uv * float(cell) - 0.5, g0 = floor(g), t = g - g0;\r
  ivec2 a = origin + clamp(ivec2(g0), 0, cell - 1), b = origin + clamp(ivec2(g0) + 1, 0, cell - 1);\r
  vec4 p = texelFetch(uPaintedAtlas, a, 0), q = texelFetch(uPaintedAtlas, ivec2(b.x, a.y), 0), r = texelFetch(uPaintedAtlas, ivec2(a.x, b.y), 0), s = texelFetch(uPaintedAtlas, b, 0);\r
  vec4 top = p + (q - p) * t.x, bottom = r + (s - r) * t.x, texel = top + (bottom - top) * t.y;\r
  // The shade is stored weighted by coverage (vegetationAtlas.ts): straight shade for the laying.\r
  texel.x /= max(texel.w, 1.0 / 255.0);\r
  return texel;\r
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
`,vo=`// The end of painted_map.rs Painter::sample (pass painted-compose): fresh water with the painted wash as its pigment\r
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
`,go=`// Final tile pass "painted-compose": the painted land with its fresh water and sea, then the three ground planes.\r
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
`,xo=`// Tile pass "painted-cover": the pixel's occupation and stand cover and which of its 18 neighbouring tree stamps exist.\r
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
`,bo=`// painted_map.rs Painter::sample up to the trees (pass painted-ground): grass wash and strokes, rock, beach and holdings.\r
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
        // One soft dab of paint per plant, drawn out along its row so the rows read as brushed strokes; the shaded side a\r
        // little darker. Inked disks (shadow, outline, highlight) made every plant a small circle.\r
        vec3 leaf = prmix(uPaintCrowns[0], uPaintCrowns[1], v.w * 0.74);\r
        float dab = 1.0 - sm(max(1.0 - feather / radius, 0.0), 1.0 + feather / radius, length(vec2(x / radius, y / (radius * rmix(1.9, 2.6, v.z)))));\r
        fill = prmix(fill, leaf * rmix(0.8, 1.0, sm(-radius, radius, x + 0.4 * y)), wash * dab * 0.85);\r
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
`,ko=`// Tile pass "painted-ground": Painter::sample up to the trees, into two RGBA32UI words.\r
// pground0: albedo r, g | albedo b, beach (halves) | surface height (f32) | gradient (halves). pground1: holding edge (f32, 1e9 none) | flags (1 outside, 2 sea) | snow (f32).\r
void main() {\r
  PaintedGround g = paintedGround(bakeWorld(), bakeFootprint());\r
  oPground0 = uvec4(packHalf2x16(g.albedo.rg), packHalf2x16(vec2(g.albedo.b, g.beach)), floatBitsToUint(g.height), packHalf2x16(g.gradient));\r
  oPground1 = uvec4(floatBitsToUint(g.edge), uint(g.outside) | uint(g.sea) << 1, floatBitsToUint(g.snow), 0u);\r
}\r
`,Co=`// painted_map.rs Painter::trees, stamp, hedge and the beach after them, over two passes so neither program inlines everything\r
// (FXC compile time grows superlinearly with the inlined code):\r
// - painted-cover decides, for the 9 woods cells and 9 hedge cells around the pixel, whether each Painter::stamp / Painter::hedge\r
//   exists (occupation, stand cover, dry root over the land and the river capsules), and samples the pixel's own occupation and\r
//   stand cover: one uint of stamp bits plus three floats.\r
// - painted-trees rebuilds only the existing stamps' brushes and lays them.\r
// Each pixel rebuilds its 18 neighbouring cells; the woods cells follow paintedPlacement.ts, which the 3D trees read too.\r
\r
\r
// The woods lattice turned off the map axes (paintedPlacement.ts, shared with the 3D trees): world to lattice and back.\r
vec2 paintWoodsTurn() {\r
  return vec2(cos(uPaintedStamps_woodsTurn), sin(uPaintedStamps_woodsTurn));\r
}\r
\r
// Cell k of the pixel's neighbourhood: 0..8 woods cells (turned lattice), 9..17 hedge cells, both in Rust's (dx, dy) order.\r
ivec2 paintCell(vec2 at, int k) {\r
  vec2 cs = paintWoodsTurn();\r
  vec2 q = k >= 9 ? at / 5.2 : rot(at, vec2(cs.x, -cs.y)) / (uPaintShape.w * 0.6);\r
  return ivec2(floor(q)) + ivec2(k % 3 - 1, (k % 9) / 3 - 1);\r
}\r
\r
// The stamp root of a cell: a woods root jittered over nearly its whole turned cell, a hedge moved onto the parcel edge\r
// (Painter::hedge). False when the hedge geometry rejects the cell. h: the cell hash both stamp kinds derive their fractions from.\r
bool paintRoot(ivec2 cell, bool hedge, out vec2 root, out uint h) {\r
  uint seed = paintSeed();\r
  h = fhash(ivec3(cell, 0), seed + (hedge ? uPaintedStamps_hedgeSalt : uPaintedStamps_woodsSalt));\r
  vec2 f = vec2(uvec2(h, h >> 8) & 255u) / 255.0;\r
  if (!hedge) {\r
    float jitter = uPaintedStamps_woodsJitter;\r
    root = rot((vec2(cell) + 0.5 * (1.0 - jitter) + jitter * f) * (uPaintShape.w * 0.6), paintWoodsTurn());\r
    return true;\r
  }\r
  vec2 site = (vec2(cell) + 0.2 + 0.6 * f) * 5.2;\r
  root = site;\r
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
// paintedPlacement.ts paintedWoodsKeep: the stand's density, thinned by the zone's openness (a savanna keeps scattered crowns)\r
// and swung by a cluster wash into groves and glades, never an even sprinkle.\r
bool paintWoodsKeep(uint h, float cover, vec2 root) {\r
  if (cover < 0.018) return false;\r
  float cluster = paintWash(root / uPaintedStamps_clusterWavelength, paintSeed() + uPaintedStamps_clusterSalt);\r
  return float((h >> 24) & 255u) / 255.0 <= (0.13 + 0.94 * cover) * uPaintMix.y * (1.0 + uPaintedStamps_clusterGain * cluster);\r
}\r
\r
// The stamp rules of Painter::stamp / Painter::hedge given the root's occupation and stand (cover, foliage, needle).\r
bool paintStampAllowed(bool hedge, uint h, vec2 root, Occupation place, vec3 env) {\r
  int cls = place.cls;\r
  if (hedge) return !(cls >= 7 && cls <= 10);\r
  if (!mHasForestField() || place.clearing || (place.open > 0.0 && place.woods < 0.0) || cls == 1 || cls == 4 || cls == 5 || (cls >= 7 && cls <= 9)) return false;\r
  return paintWoodsKeep(h, max(env.x, sm(-6.0, 16.0, place.woods) * 0.97), root);\r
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
    } else if (paintStampAllowed(hedge, h, q, place, env) && landRootIsDry(q) && waterRiverRootIsDry(q)) bits |= 1u << k;\r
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
`,yo=`// Tile pass "painted-trees": the stand tint and the beach in the water site words (waterSitePack), so the shared water-river /\r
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
`;function sr(e){const r=e.recipe.paintedMap,a={schemaVersion:e.recipe.schemaVersion,kind:"physical",seed:r.seed,climate:r.climate,water:{...r.water,waves:0,seaInMaterial:!1},...r.terrain&&{terrain:r.terrain},painted:r,params:e.recipe.params};return{...e,recipe:a}}const Do=2*Math.PI;let j;const Ao={name:"paintedCommon",glsl:Ce.declarations+ke.declarations+mo,requires:["noise","climate"],inputs:["occupation","landDetail"],uniforms:e=>{const{recipe:r,modelledTrees:a}=e,{paint:n,water:o,seed:t,climate:d}=r.painted,i=Fr(e),s=Sr(r.terrain?.kind==="surface"?r.terrain.zone:void 0,d.temperature,d.rainfall),l=[0,1,2].map(h=>n.crowns.reduce((c,u)=>c+u[h],0)/4);return{uPaintGrass:n.grass,uPaintMoss:n.moss,uPaintDryGrass:n.dryGrass,uPaintStone:n.stone,uPaintTown:n.town,uPaintSand:n.sand,uPaintSeaDeep:n.seaDeep,uPaintSeaMiddle:n.seaMiddle,uPaintSeaShallow:n.seaShallow,uPaintWaterLine:n.waterLine,uPaintFieldInk:n.fieldInk,uPaintOrchard:n.orchard,uPaintWood:n.wood,uPaintCrownInk:n.crownInk,uPaintCrownMean:l,uPaintCrops:n.crops.flat(),uPaintCrowns:n.crowns.flat(),uPaintShape:[n.grain,n.beachWidth,n.shelfWidth,n.crownSpacing],uPaintRows:[n.rowSpacing,o.visible?o.waves:0,+r.painted.forest,(1-Math.cos(d.date*Do))*.5],uPaintFlora:[0,0,0,+o.visible],uPaintMix:Hr(s),uPaintSeed:[t>>>0&65535,t>>>0>>>16],uPaintModelledTrees:+!!a,uPaintHerb:Lr(i.herb.map((h,c)=>h/i.summerHerb[c])),...Ce.uniforms(r.params),...ke.uniforms(r.params)}},textures:()=>(j||(j=or().then(e=>[e,Mr()]),j.catch(()=>j=void 0)),j)},Bo=()=>({}),Po={name:"paintedGround",glsl:ye.declarations+bo,requires:["paintedCommon","landUse","forestCommon","crops","snow"],inputs:["height","coast"],uniforms:({recipe:e})=>ye.uniforms(e.params)},Mo={name:"paintedTrees",glsl:De.declarations+Co,requires:["paintedCommon","landUse","stand","relief","rivers","waterSite"],inputs:["forest"],uniforms:({recipe:e})=>De.uniforms(e.params)},Fo={name:"paintedCompose",glsl:vo,requires:["paintedCommon","waterCompose"],inputs:["height","coast"],uniforms:Bo},q={ground:ko,cover:xo,trees:yo,compose:go},So=Object.freeze(Object.defineProperty({__proto__:null,PAINTED_PASS_MAINS:q,paintedCommon:Ao,paintedCompose:Fo,paintedContext:sr,paintedGround:Po,paintedTrees:Mo},Symbol.toStringTag,{value:"Module"})),Lo=`// variants/multiscale.rs brush(): the seeded brush silhouette (coverage) and luminance (ink) of a crown candidate. With the\r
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
`,Ho={name:"physicalBrushCrown",glsl:Lo,requires:["noise"],inputs:[],uniforms:({recipe:e})=>({uBrushCrowns:e.appearance?.kind==="multiscale"&&e.appearance.brushes?1:0})},Eo=Object.freeze(Object.defineProperty({__proto__:null,physicalBrushCrown:Ho},Symbol.toStringTag,{value:"Module"})),To=`// physical.rs: the appearance finish_land of Neural (with neural::blend_forest) and brushed Multiscale, between\r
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
`,Go=`// Tile pass "land-cover" of the Physical looks: land.rs forest and zone finish into the water-site layout, as cover0..1 for land-finish.\r
void main() {\r
  ivec2 pixel = bakePixel();\r
  LandGround g = landUnpack(pixel);\r
  LandResult r = landForest(bakeWorld(), g, paintUnpack(pixel, g));\r
  waterSitePack(r.site, r.material, oCover0, oCover1);\r
}\r
`,Qo=`// Tile pass "land-finish": the appearance finish over the land-cover words (cover0..1), written as the water-site words (oWater0..1).\r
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
`,ir=Qo,lr=Go,Ro={name:"landFinish",glsl:To,requires:["noise","climate","relief","landUse","stand","regional","land","physicalLook","physicalLookFinish","pack","landRead","paintRead","paint","waterSite"],inputs:["forest","occupation"],uniforms:()=>({})},Io=Object.freeze(Object.defineProperty({__proto__:null,landCoverWordsPass:lr,landFinish:Ro,landFinishPass:ir},Symbol.toStringTag,{value:"Module"})),No=`// diagnostic.rs: the Diagnostic look colours (land-env) and its water finish (for C's water compose).\r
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
`,zo=`// The Neural and brushed Multiscale finishes (neural.rs finish_land / blend_forest, multiscale.rs finish_brushes). Not yet in a pass: land-cover is at its size budget, so they need a land-finish pass (B-report.md).\r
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
`,Oo=`// variants/mod.rs Appearance of the Physical recipe as uniforms: one pass graph serves Satellite and its looks, and a look\r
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
`,Yo=["substrate","moisture","vegetation","snow"],Wo={diagnostic:1,neural:2,multiscale:3},Uo={name:"physicalLook",glsl:Oo,requires:["noise","climate","land"],inputs:[],uniforms(e){const r=e.recipe.appearance;return{uPhysicalLookKind:r&&r.kind!=="paperWash"?Wo[r.kind]:0,uPhysicalLookChannel:r?.kind==="diagnostic"?Yo.indexOf(r.channel):0,uPhysicalLookBrushes:r?.kind==="multiscale"&&r.brushes?1:0}}},jo={name:"physicalLookDiagnostic",glsl:No,requires:["physicalLook","land"],inputs:[],uniforms:()=>({})},qo={name:"physicalLookFinish",glsl:zo,requires:["physicalLook","noise","landUse"],inputs:[],uniforms:()=>({})},Ko=Object.freeze(Object.defineProperty({__proto__:null,physicalLook:Uo,physicalLookDiagnostic:jo,physicalLookFinish:qo},Symbol.toStringTag,{value:"Module"})),Jo=`// forest.rs crown pigments shared by the paint pass (apply_regional_forest) and the forest pass.\r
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
`,Zo={name:"regional",glsl:Jo,requires:["noise","climate"],inputs:[],uniforms:()=>({})},Vo=Object.freeze(Object.defineProperty({__proto__:null,regional:Zo},Symbol.toStringTag,{value:"Module"})),Xo=`// relief.rs surfaces on A's HeightPyramid accessors (mHeightSurface = sample_level), the LandTile height taps,\r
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
`,_o={name:"relief",glsl:Xo,requires:[],inputs:["height","coast","lakeCoverage"],uniforms:e=>({uReliefInland:e.recipe.water.visible&&e.recipe.water.lakes?1:0})},$o=Object.freeze(Object.defineProperty({__proto__:null,relief:_o},Symbol.toStringTag,{value:"Module"})),E=12;function es(e,r){const a=e.length/9,n=new Float32Array(a*E);for(let i=0;i<a;i++)for(let s=0;s<9;s++)n[i*E+s]=e[i*9+s];const o=new Float64Array(a+1),t=(i,s,l)=>{for(;i<s;){const h=i+s>>>1;o[h]<l?i=h+1:s=h}return i},d=i=>{const s=e[9*i+8];return s<0||s>=.5?0:e[9*i+6]>.1?1:2};for(let i=0;i<a;){let s=i+1;for(;s<a&&d(i)!==0&&d(i)===d(s)&&e[9*(s-1)+2]===e[9*s]&&e[9*(s-1)+3]===e[9*s+1];)s++;o[i]=0;for(let l=i;l<s;l++){const h=9*l;n[l*E+11]=o[l],o[l+1]=o[l]+Math.hypot(e[h+2]-e[h],e[h+3]-e[h+1])}for(let l=i+1;l<s;l++){const h=9*l,c=Math.max(3,e[h+4]);let u=l-1,m=l+1;u>i&&o[l]-o[u]<c&&(u=Math.max(i,t(i,u,o[l]-c)-1)),m<s&&o[m]-o[l]<c&&(m=t(m,s,o[l]+c));const v=9*(m-1)+2,g=e[h]-e[9*u],p=e[h+1]-e[9*u+1],D=e[v]-e[h],M=e[v+1]-e[h+1],w=Math.hypot(g,p),x=Math.hypot(D,M),P=Math.min(1,Math.max(-1,4*c*(g*M-p*D)/Math.max(.001,w*x*Math.hypot(g+D,p+M))));n[(l-1)*E+10]=n[l*E+9]=P}i=s}return n}const rs=`// water/river.rs RiverTile::channel and Capsule::optics over the candidates of waterRivers.glsl.\r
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
`,ns=`// water/river.rs RiverTile::mouth and Capsule::plume over the candidates of waterRivers.glsl.\r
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
`,as=`// River capsules: water/river.rs RiverTile over world-wide packed capsules (rivers.ts builds the textures).\r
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
// Integrate both banks over the pixel footprint so subpixel channels converge to their area on zoom-out.\r
float riverAlpha(float radius, float distance, float fp) {\r
  return clamp(0.5 + (radius - distance) / fp, 0.0, 1.0) - clamp(0.5 - (radius + distance) / fp, 0.0, 1.0);\r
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
`,K=128,I=.5,ts=9,pe=512,J=2048,cr=8192,dr=64,fr=512,os=256,Me=e=>Math.min(6*e,Math.max(1.5*e,7));function hr({x:e,y:r,rivers:a,estuaries:n,regime:o,cave:t}){const d=new Float32Array((a?.length??0)+(n?.length??0));if(a&&d.set(a),!o)for(let h=0;h<(a?.length??0);h+=ts)d.set([1,1,0],h+6);n&&d.set(n,a?.length??0);const i=es(d),s=[];for(let h=0;h<i.length;h+=E){const c=i.subarray(h,h+E);!c.every(Number.isFinite)||Math.max(c[4],c[5])<=0||(t&&c[8]>=0&&(c[6]=1),c[0]+=e,c[1]+=r,c[2]+=e,c[3]+=r,s.push(h))}const l=new Float32Array(s.length*E);return s.forEach((h,c)=>l.set(i.subarray(h,h+E),c*E)),l}const S=E;function ur(e,r,a,n,o,t){const d=o-a,i=t-n,s=Math.min(1,Math.max(0,((e-a)*d+(r-n)*i)/Math.max(d*d+i*i,1e-12)));return Math.hypot(e-a-d*s,r-n-i*s)}function pr(e,r,a){const n=e.length/S,o=[],t=(s,l)=>e[s*S+l],d=(s,l)=>t(s,2)===t(l,0)&&t(s,3)===t(l,1)&&t(s,6)===t(l,6)&&t(s,7)===t(l,7)&&t(s,8)===t(l,8),i=(s,l)=>{const h=t(s,0),c=t(s,1),u=t(l,2),m=t(l,3);if(Math.hypot(u-h,m-c)>a)return!1;let v=0;for(let p=s;p<=l;p++)v+=Math.hypot(t(p,2)-t(p,0),t(p,3)-t(p,1));let g=0;for(let p=s;p<l;p++){if(g+=Math.hypot(t(p,2)-t(p,0),t(p,3)-t(p,1)),ur(t(p,2),t(p,3),h,c,u,m)>r)return!1;const D=t(s,4)+(t(l,5)-t(s,4))*(g/Math.max(v,1e-9));if(Math.abs(D-t(p,5))>2*r||Math.abs(D-t(p+1,4))>2*r)return!1}return!0};for(let s=0;s<n;){let l=s;if(t(s,8)>=0)for(;l+1<n&&l+1-s<os&&d(l,l+1)&&i(s,l+1);)l++;const h=Array.from(e.subarray(s*S,s*S+S));l>s&&(h[2]=t(l,2),h[3]=t(l,3),h[5]=t(l,5),h[10]=t(l,10)),o.push(...h),s=l+1}return new Float32Array(o)}function ss(e,r,a,n){const o=.5*Math.max(e[r+4],e[r+5],0),t=e[r+8];return t<-1.5?o+a:t<0?Math.SQRT2*(o+a):n?Math.max(o,1.6*a)+Me(a)*1.25+a:o+Me(a)*1.25+a}function wr(e){const r=e.visible?hr(e):new Float32Array,a=[e.x,e.y],n={origin:a,levels:0,levelCapsules:[],capsules:new Float32Array(4),capsuleRows:1,index:new Uint32Array(1),indexRows:1,stats:{levels:0,capsules:0,maxCandidates:0,truncatedCells:0,truncatedByLevel:[]}};if(!r.length)return n;const o=Math.max(1,Math.ceil(Math.log2(Math.max(e.width/64,I)/I))+1),t=[],d=[];let i=0;for(let c=0;c<o;c++){const u=I*2**c,m=pr(r,.25*u,Math.max(dr,8*u,e.width/fr)),v=t[c-1];v&&m.length>.75*v.length?(t.push(v),d.push(d[c-1])):(t.push(m),d.push(i),i+=m.length/S)}const s=Math.ceil(i/pe),l=new Float32Array(s*pe*S);t.forEach((c,u)=>l.set(c,d[u]*S));const h=t.map((c,u)=>[d[u],d[u]+c.length/S]);for(const c of[1,2,4,8]){const u=is(e,t,d,i,c);if(u)return{origin:a,levels:o,levelCapsules:h,capsules:l,capsuleRows:s,...u}}throw new Error(`River index exceeds ${cr} rows of ${J} words`)}function is(e,r,a,n,o){const t=[e.x,e.y],d=r.length,i=r.map((k,C)=>{const A=Math.max(dr,o*I*2**C,e.width/fr);return{cell:A,n:Math.max(1,Math.ceil(e.width/A))}}),s=[],l=[],h=[];let c=0,u=0;const m=[],v=3*d;let g=0;for(const{n:k}of i)g+=k*k+1;const p=v+g,D=new DataView(new ArrayBuffer(4));for(let k=0;k<d;k++){const C=r[k],{n:A,cell:Q}=i[k],kr=I*2**k*1.01,Z=new Map;for(let y=0;y<C.length;y+=S){const L=ss(C,y,kr,!!e.screenWidth),W=Math.max(0,Math.floor((Math.min(C[y],C[y+2])-L-t[0])/Q)),se=Math.min(A-1,Math.floor((Math.max(C[y],C[y+2])+L-t[0])/Q)),H=Math.max(0,Math.floor((Math.min(C[y+1],C[y+3])-L-t[1])/Q)),F=Math.min(A-1,Math.floor((Math.max(C[y+1],C[y+3])+L-t[1])/Q));for(let U=H;U<=F;U++)for(let ie=W;ie<=se;ie++){const ge=U*A+ie,xe=Z.get(ge);xe?xe.push(y/S):Z.set(ge,[y/S])}}let ve=0;for(const y of Z.values())ve+=Math.min(K,y.length);if(p+h.length+ve>cr*J)return;m.push(0),D.setFloat32(0,Q,!0),s.push(p,A,D.getUint32(0,!0));const oe=new Array(A*A+1);for(let y=0;y<A*A;y++){oe[y]=p+h.length;let L=Z.get(y);if(L){if(L.length>K){const W=t[0]+(y%A+.5)*Q,se=t[1]+(Math.floor(y/A)+.5)*Q;L=L.map(H=>{const F=H*S,U=.5*Math.max(C[F+4],C[F+5]);return{id:H,distance:ur(W,se,C[F],C[F+1],C[F+2],C[F+3])-U}}).sort((H,F)=>H.distance-F.distance||H.id-F.id).slice(0,K).map(H=>H.id).sort((H,F)=>H-F),u++,m[k]++}c=Math.max(c,L.length);for(const W of L)h.push(a[k]+W)}}oe[A*A]=p+h.length,l.push(oe)}let M=v;for(let k=0;k<d;k++)s[3*k]=M,M+=l[k].length;const w=p+h.length,x=Math.ceil(w/J),P=new Uint32Array(x*J);P.set(s,0);let T=v;for(const k of l)P.set(k,T),T+=k.length;P.set(h,p);const G={levels:d,capsules:n,maxCandidates:c,truncatedCells:u,truncatedByLevel:m};return u&&mr(G),{index:P,indexRows:x,stats:G}}function mr(e){const r=e.truncatedByLevel.flatMap((a,n)=>a?[`${I*2**n} m/px: ${a}`]:[]);performance.mark("ground-rivers:truncated",{detail:e}),console.warn(`Ground rivers: ${e.truncatedCells} index cells exceed ${K} capsules and keep their nearest (${r.join(", ")})`)}let $;function we(e){const{rivers:r,estuaries:a,riverRegime:n,waterGeometryKey:o}=e.configuration,t=e.recipe.water,d=t.visible&&!!t.riverWidth&&t.riverWidth!=="physical",i=t.look?.kind==="cave",s=JSON.stringify([o,n,t.visible,d,i,r?.length??0,a?.length??0]),l=e.source.height;return($?.key!==s||$.height!==l)&&($={key:s,height:l,pack:wr({x:l.x,y:l.y,width:l.width,rivers:r,estuaries:a,regime:n,visible:t.visible,screenWidth:d,cave:i})}),$.pack}const ls={name:"rivers",glsl:as,requires:["noise"],inputs:[],uniforms:e=>{const r=we(e);return{uRiverGrid:[r.origin[0],r.origin[1],r.levels,0]}},textures:e=>{const r=we(e);return[{name:"uRiverCapsules",width:r.levels?pe*3:1,height:r.capsuleRows,format:"rgba32f",data:r.capsules,filter:"nearest"},{name:"uRiverIndex",width:r.levels?J:1,height:r.indexRows,format:"r32ui",data:r.index,filter:"nearest"}]}},cs={name:"riverChannel",glsl:rs,requires:["rivers","riverState","waterLook","waterLookWidth"],inputs:[],uniforms:()=>({})},ds={name:"riverMouth",glsl:ns,requires:["rivers"],inputs:[],uniforms:()=>({})},fs=Object.freeze(Object.defineProperty({__proto__:null,RIVER_CANDIDATES:K,RIVER_FP0:I,packRivers:wr,reportTruncation:mr,riverChannelModule:cs,riverMouthModule:ds,riverPack:we,riverRecords:hr,riversModule:ls,simplifyRecords:pr},Symbol.toStringTag,{value:"Module"})),hs=`// The packed CrownShade: two RGBA32UI words written by land-crown-shade and read by land-cover (samplers uShade0..1).\r
\r
void shadePack(CrownShade c, out uvec4 w0, out uvec4 w1) {\r
  w0 = uvec4(pk4(vec4(c.shown, c.nearFade, c.crownLeaf, c.has ? 1.0 : 0.0)), packHalf2x16(c.color.xy), packHalf2x16(vec2(c.color.z, 0.0)), packHalf2x16(c.slope));\r
  w1 = uvec4(floatBitsToUint(c.top), 0u, 0u, 0u);\r
}\r
`,us={name:"shadePack",glsl:hs,requires:["forestCommon","pack"],inputs:[],uniforms:()=>({})},ps=Object.freeze(Object.defineProperty({__proto__:null,shadePack:us},Symbol.toStringTag,{value:"Module"})),ws=`// crownShadeAt for land-cover: the shaded crown of this pixel from the land-crown-shade words (samplers uShade0..1).\r
// Where the crown passes were skipped (footprint >= CROWN_FOOTPRINT_LIMIT) crownVis is 0 for every stand and this is never called.\r
\r
CrownShade crownShadeAt() {\r
  ivec2 pixel = bakePixel();\r
  uvec4 w0 = texelFetch(uShade0, pixel, 0), w1 = texelFetch(uShade1, pixel, 0);\r
  vec4 a = upk4(w0.x);\r
  return CrownShade(a.w > 0.5, a.x, a.y, a.z, vec3(unpackHalf2x16(w0.y), unpackHalf2x16(w0.z).x), unpackHalf2x16(w0.w), uintBitsToFloat(w1.x));\r
}\r
`,ms={name:"shadeRead",glsl:ws,requires:["forestTypes","pack"],inputs:[],uniforms:()=>({})},vs=Object.freeze(Object.defineProperty({__proto__:null,shadeRead:ms},Symbol.toStringTag,{value:"Module"})),gs=`// The packed LandSiteSub intermediate: four RGBA32UI words written by land-site and read by land-ground (samplers uSite0..3).\r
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
`,xs={name:"sitePack",glsl:gs,requires:["land","pack"],inputs:[],uniforms:()=>({})},bs=Object.freeze(Object.defineProperty({__proto__:null,sitePack:xs},Symbol.toStringTag,{value:"Module"})),ks=`// Reads the LandSiteSub words for land-ground (samplers uSite0..3).\r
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
`,Cs={name:"siteRead",glsl:ks,requires:["land","pack"],inputs:[],uniforms:()=>({})},ys=Object.freeze(Object.defineProperty({__proto__:null,siteRead:Cs},Symbol.toStringTag,{value:"Module"})),Ds=`// snow.rs: land snow accumulation, melt, drifts and ledge snow.\r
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
`,As={name:"snow",glsl:Ds,requires:["noise","relief"],inputs:[],uniforms:()=>({})},Bs=Object.freeze(Object.defineProperty({__proto__:null,snow:As},Symbol.toStringTag,{value:"Module"})),Ps=`// forest.rs stand queries shared by the ground stage and the forest stage (ForestField::stand, ForestTile::environment, bank_ribbon).\r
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
`,Ms={name:"stand",glsl:Ps,requires:["noise","climate","forestTypes"],inputs:["forest","bank"],uniforms:()=>({})},Fs=Object.freeze(Object.defineProperty({__proto__:null,stand:Ms},Symbol.toStringTag,{value:"Module"})),Ss=`// The packed ForestStand: three RGBA32UI words written by land-stand and read by land-cover (samplers uStand0..2).\r
// The stand height, needle shares and blend weights stay exact f32 (land-cover rebuilds radius, reveal and litter from them);\r
// the two colours and the zone weights are halves, which keeps the pass at three targets.\r
\r
void standPack(ForestStand s, out uvec4 w0, out uvec4 w1, out uvec4 w2) {\r
  w0 = floatBitsToUint(vec4(s.height, s.needle, s.localNeedle, s.canopy));\r
  w1 = floatBitsToUint(vec4(s.meanCover, s.meanCanopy, s.meanHeight, s.snowMean));\r
  w2 = uvec4(packHalf2x16(s.albedo.xy), packHalf2x16(vec2(s.albedo.z, s.post.x)), packHalf2x16(s.meanColor.xy), packHalf2x16(vec2(s.meanColor.z, s.post.y)));\r
}\r
`,Ls={name:"standPack",glsl:Ss,requires:["forestTypes"],inputs:[],uniforms:()=>({})},Hs=Object.freeze(Object.defineProperty({__proto__:null,standPack:Ls},Symbol.toStringTag,{value:"Module"})),Es=`// Reads the ForestStand words for land-cover (samplers uStand0..2, layout in standPack.glsl).\r
\r
ForestStand standUnpack(ivec2 pixel) {\r
  vec4 a = uintBitsToFloat(texelFetch(uStand0, pixel, 0)), b = uintBitsToFloat(texelFetch(uStand1, pixel, 0));\r
  uvec4 c = texelFetch(uStand2, pixel, 0);\r
  vec2 ab = unpackHalf2x16(c.y), mb = unpackHalf2x16(c.w);\r
  return ForestStand(vec3(unpackHalf2x16(c.x), ab.x), a.w, vec3(unpackHalf2x16(c.z), mb.x), b.x, a.x, a.y, a.z, b.y, b.z, b.w, vec2(ab.y, mb.y));\r
}\r
`,Ts={name:"standRead",glsl:Es,requires:["forestTypes"],inputs:[],uniforms:()=>({})},Gs=Object.freeze(Object.defineProperty({__proto__:null,standRead:Ts},Symbol.toStringTag,{value:"Module"})),Qs=`// View-independent land fields, baked once per world revision by the "world" pass (world.pass.glsl) and sampled by the tile passes.\r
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
`,Rs=`// Pass "world": one texel per world-grid cell (bakeWorld() = texel centre, bakeFootprint() = texel size), half floats packed\r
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
`,vr=Rs,gr=48,xr=2048,Is={name:"world",glsl:Qs,requires:[],inputs:["height"],uniforms:()=>({})},Ns=Object.freeze(Object.defineProperty({__proto__:null,WORLD_MAX_SIDE:xr,WORLD_TEXEL_METRES:gr,world:Is,worldPass:vr},Symbol.toStringTag,{value:"Module"})),zs=e=>!!e&&typeof e=="object"&&typeof e.name=="string"&&typeof e.glsl=="string"&&Array.isArray(e.requires);function Os(){const e=new Map;for(const[r,a]of Object.entries(Object.assign({"./modules/cavern/cavern.ts":gn,"./modules/cavern/vault.ts":fn,"./modules/climate.ts":zr,"./modules/crops.ts":ra,"./modules/crownCells.ts":oa,"./modules/crownHit.ts":la,"./modules/crownPack.ts":fa,"./modules/crownRead.ts":pa,"./modules/crownShade.ts":ga,"./modules/crownStyle.ts":Pa,"./modules/crowns.ts":La,"./modules/envPack.ts":Ta,"./modules/envRead.ts":Ra,"./modules/flat/flat.ts":Oa,"./modules/forest.ts":Ua,"./modules/forestCommon.ts":Ka,"./modules/forestTypes.ts":Va,"./modules/holdingPack.ts":$a,"./modules/holdingRead.ts":nt,"./modules/illustration/illustration.ts":st,"./modules/land.ts":ct,"./modules/landCover.ts":pt,"./modules/landEnv.ts":gt,"./modules/landGround.ts":Ct,"./modules/landHolding.ts":Bt,"./modules/landPack.ts":Ft,"./modules/landPaint.ts":Et,"./modules/landRead.ts":Qt,"./modules/landSite.ts":zt,"./modules/landStand.ts":Ut,"./modules/landUse.ts":Kt,"./modules/noise.ts":Vt,"./modules/occupation.ts":$t,"./modules/pack.ts":no,"./modules/paint.ts":oo,"./modules/paintPack.ts":lo,"./modules/paintRead.ts":ho,"./modules/painted/painted.params.ts":Nr,"./modules/painted/painted.ts":So,"./modules/painted/paintedAtlas.ts":wo,"./modules/painted/paintedPlacement.ts":Ir,"./modules/paper/paper.params.ts":Rr,"./modules/paper/paper.ts":Qr,"./modules/paper/paperBrushes.ts":Gr,"./modules/physical/brushCrown.ts":Eo,"./modules/physical/landFinish.ts":Io,"./modules/physical/look.ts":Ko,"./modules/physical/waterLook.ts":Sn,"./modules/regional.ts":Vo,"./modules/relief.ts":$o,"./modules/rivers.ts":fs,"./modules/shadePack.ts":ps,"./modules/shadeRead.ts":vs,"./modules/sitePack.ts":bs,"./modules/siteRead.ts":ys,"./modules/snow.ts":Bs,"./modules/stand.ts":Fs,"./modules/standPack.ts":Hs,"./modules/standRead.ts":Gs,"./modules/vegetationAtlas.ts":Tr,"./modules/vegetationMix.ts":Er,"./modules/water.ts":_n,"./modules/world.ts":Ns})))for(const n of Object.values(a)){if(!zs(n))continue;const o=e.get(n.name);if(o&&o!==n)throw new Error(`Ground module '${n.name}' is defined twice (${r})`);e.set(n.name,n)}return e}const z=Os(),Ys=te({look:"none"}),ce=e=>Ys.find(r=>r.name===e),Ws={name:"cavern",registry:z,matches:e=>Ne(e),context:e=>Oe(e),passes:[{name:"cavern-wall",kind:"tile",modules:["cavernWall"],main:O.wall,outputs:b("cavern",2)},{name:"cavern-ground",kind:"tile",modules:["cavernFloor"],main:O.ground,reads:["cavern0","cavern1"],outputs:b("cavernGround",1)},{name:"cavern-floor",kind:"tile",modules:["cavernFloor"],main:O.floor,reads:["cavern0","cavern1","cavernGround0"],outputs:[...ae]},{name:"cavern-rock",kind:"tile",modules:["cavernRock"],main:O.rock,reads:["cavern0","cavern1"],outputs:b("cavernRock",1)},ce("water-river"),ce("water-fresh"),ce("water-ice"),{name:"cavern-compose",kind:"tile",modules:["cavernCompose"],main:O.compose,reads:["cavern0","water0","water1","fresh0","fresh1","fresh2","ice0","cavernRock0"]}]},Us=Object.freeze(Object.defineProperty({__proto__:null,CAVERN_FAMILY:Ws},Symbol.toStringTag,{value:"Module"})),js={name:"flat",registry:z,matches:e=>e.kind==="flat",passes:[{name:"flat",kind:"tile",modules:["flatPlanes"],main:Ve}]},qs=Object.freeze(Object.defineProperty({__proto__:null,FLAT_FAMILY:js},Symbol.toStringTag,{value:"Module"})),Ks={name:"illustration",registry:z,matches:e=>e.kind==="illustration",passes:[{name:"illustration-wash",kind:"tile",modules:["illustrationWash"],main:Xe}]},Js=Object.freeze(Object.defineProperty({__proto__:null,ILLUSTRATION_FAMILY:Ks},Symbol.toStringTag,{value:"Module"})),Zs=te({look:"read"}),ee=e=>Zs.find(r=>r.name===e),Vs=e=>Math.max(.86*Math.max(e.paintedMap.paint.crownSpacing,e.paintedMap.paint.rowSpacing),3),Xs={name:"painted-map",registry:z,matches:e=>e.kind==="paintedMap",context:e=>sr(e),passes:[{name:"painted-ground",kind:"tile",modules:["paintedGround"],main:q.ground,outputs:b("pground",2)},{name:"painted-cover",kind:"tile",modules:["paintedTrees"],main:q.cover,outputs:b("pcover",1),reads:["pground0","pground1"]},{name:"painted-trees",kind:"tile",modules:["paintedTrees"],main:q.trees,outputs:[...b("water",2),...b("pcrown",1)],reads:["pground0","pground1","pcover0"]},ee("water-river"),ee("water-fresh"),ee("water-look"),ee("water-ice"),{name:"painted-compose",kind:"tile",modules:["waterLookNone","paintedCompose"],main:q.compose,reads:["water0","water1","fresh0","fresh1","fresh2","ice0","pcrown0"]}]},_s=Object.freeze(Object.defineProperty({__proto__:null,PAINTED_MAP_FAMILY:Xs,paintedCrownFootprint:Vs},Symbol.toStringTag,{value:"Module"})),$s=b("paper",2),Fe=e=>(r,a)=>r.recipe.kind!=="paper"||Or(r)!==e||a>=(e===1?Yr:Wr),ei={name:"paper",registry:z,matches:e=>e.kind==="paper",passes:[{name:"paper-ground",kind:"tile",modules:["paperGround"],main:V.ground,outputs:$s},{name:"paper-marks",kind:"tile",modules:["paperMarks"],main:V.marks,reads:["paper0","paper1"],outputs:b("paperMarks",1),skip:Fe(1)},{name:"paper-scallops",kind:"tile",modules:["paperScallops"],main:V.scallops,reads:["paper0","paper1"],outputs:b("paperScallops",1),skip:Fe(2)},{name:"paper-finish",kind:"tile",modules:["paperFinish"],main:V.finish,reads:["paper0","paper1","paperMarks0","paperScallops0"]}]},ri=Object.freeze(Object.defineProperty({__proto__:null,PAPER_FAMILY:ei},Symbol.toStringTag,{value:"Module"})),ni=`// Main of the Physical "land-cover" pass: land.rs forest and zone finish from the LandGround and LandPaint words, then the\r
// land material and the LandSite fields water reads, packed for C's water passes (water-compose writes the planes).\r
void main() {\r
  ivec2 pixel = bakePixel();\r
  LandGround g = landUnpack(pixel);\r
  LandResult r = landForest(bakeWorld(), g, paintUnpack(pixel, g));\r
  waterSitePack(r.site, r.material, oWater0, oWater1);\r
}\r
`,de=[{name:"world0",format:"rgba32ui"},{name:"world1",format:"rg32ui"}],fe=b("site",4),R=b("land",4),Se=b("env",2),Le=b("holding",1),re=b("paint",2),He=b("crown",2),Ee=b("shade",2),Te=b("stand",3),ai=e=>e.recipe.kind==="physical"&&(e.recipe.forest?.crowns===!1||e.recipe.appearance?.kind==="diagnostic"),he=(e,r)=>e.modelledTrees===!0||r>=Ze||e.recipe.kind==="physical"&&(e.recipe.forest?.crowns===!1||e.recipe.appearance?.kind==="diagnostic");function me({crownStyle:e,crownShadeStyle:r,finish:a,look:n}){const o=b("cover",2),t=[...B(R),...B(re),...B(Ee),...B(Te)];return[{name:"world",kind:"world",modules:["world","noise","climate"],main:vr,outputs:de,metres:gr,maxSide:xr},{name:"land-site",kind:"tile",modules:["landSite"],main:ar,outputs:fe,reads:B(de)},{name:"land-env",kind:"tile",modules:["landEnv"],main:$e,outputs:Se,reads:[...B(fe),...B(de)]},{name:"land-ground",kind:"tile",modules:["landGround"],main:er,outputs:R,reads:[...B(fe),...B(Se)]},{name:"land-holding",kind:"tile",modules:["landHolding"],main:rr,outputs:Le,reads:B(R),skip:d=>!d.source.landDetail},{name:"land-paint",kind:"tile",modules:["landPaint"],main:nr,outputs:re,reads:[...B(R),...B(Le)]},{name:"land-stand",kind:"tile",modules:["landStand"],main:tr,outputs:Te,reads:[...B(R),...B(re)],skip:ai},{name:"land-crown-cells",kind:"tile",modules:["crownCells"],main:qe,outputs:b("crownCell",1),reads:["stand0"],skip:he},{name:"land-crowns",kind:"tile",modules:[e,"crownHit","crownPack"],main:Je,outputs:He,reads:["crownCell0","stand0"],skip:he},{name:"land-crown-shade",kind:"tile",modules:[r,"crownShade"],main:Ke,outputs:Ee,reads:[...B(R),...B(He)],skip:he},...a?[{name:"land-cover",kind:"tile",modules:["landCover","waterSite"],main:lr,outputs:o,reads:t},{name:"land-finish",kind:"tile",modules:["landFinish"],main:ir,outputs:[...ae],reads:[...B(o),...B(R),...B(re)]}]:[{name:"land-cover",kind:"tile",modules:["landCover","waterSite"],main:ni,outputs:[...ae],reads:t}],...te({look:n})]}const ti={name:"physical",priority:1,registry:z,substitute:{waterLookWidth:"waterLookWidthPhysical"},matches:e=>e.kind==="physical"&&e.terrain?.kind!=="cavern"&&!e.water.look&&(!e.appearance||e.appearance.kind==="diagnostic")&&(!e.water.riverWidth||e.water.riverWidth==="physical"),passes:me({crownStyle:"crownStyle",crownShadeStyle:"crownShadeStyle",finish:!1,look:"none"})},oi=Object.freeze(Object.defineProperty({__proto__:null,PHYSICAL_FAMILY:ti,physicalPasses:me},Symbol.toStringTag,{value:"Module"})),si={name:"physical-looks",registry:z,matches:e=>e.kind==="physical"&&e.terrain?.kind!=="cavern",passes:me({crownStyle:"crownStyleBrush",crownShadeStyle:"crownShadeStyleBrush",finish:!0,look:"read"})},ii=Object.freeze(Object.defineProperty({__proto__:null,PHYSICAL_LOOKS_FAMILY:si},Symbol.toStringTag,{value:"Module"})),li=e=>!!e&&typeof e=="object"&&typeof e.matches=="function"&&Array.isArray(e.passes),br=Object.entries(Object.assign({"./families/cavern.ts":Us,"./families/flat.ts":qs,"./families/illustration.ts":Js,"./families/painted-map.ts":_s,"./families/paper.ts":ri,"./families/physical-looks.ts":ii,"./families/physical.ts":oi})).flatMap(([,e])=>Object.values(e).filter(li)).sort((e,r)=>(r.priority??0)-(e.priority??0)||e.name.localeCompare(r.name));function ci(e){return br.find(r=>r.matches(e))}const yi=["physical","painted-map","paper"].map(e=>br.find(r=>r.name===e)),Ge=["coast","lake","lakeCoverage","forest","occupation","landDetail"];let di=0,ne;const fi=()=>ne;class hi{constructor(r){this.events=r}current;light;lightKey="";root;worker;id=0;jobs=new Map;stampSource;stampLane=Promise.resolve();disposed=!1;get backend(){return"gpu-material"}configure(r,a,n){const o=`${Zr(n,"full")}:${n.townGlow?.join(",")??""}`,t=o!==this.lightKey;this.light=n,this.lightKey=o;const{recipe:d,heightEncoding:i}=a,s={recipe:d,source:r,configuration:a,heightEncoding:i},l=jr(s),h=JSON.stringify([d,l.land,a.waterGeometryKey,a.riverRegime,a.cartographicRivers,a.rivers?.length,a.estuaries?.length]),c=this.current;if(c&&c.appearance===h&&!qr(c.geometry,l)){t&&this.events.invalidate();return}const u=ci(d);if(!u)throw new Error(`No ground family bakes the '${a.recipe.kind}' material recipe`);const m=++di;this.current={id:m,configuration:a,geometry:l,appearance:h,gpu:{family:u,context:s}},ne=this.current.gpu,performance.mark("material:revision",{detail:{revision:m,recipe:a.recipe.kind,family:u.name}}),this.events.invalidate()}contentRevision(){return this.current?.id??0}lighting(){return this.light}groundBake(){return this.disposed?void 0:this.current?.gpu}rootBaked(r,a,n){this.disposed||this.root&&r<this.root.revision||(this.root={revision:r,albedo:a,side:n})}bakeFailed(r){this.disposed||this.events.failed(r)}milestone(r){this.disposed||this.events.milestone(r)}preview(){const r=this.root;if(!r)return;if(r.canvas)return r.canvas;const a=yr,n=N,o=document.createElement("canvas");o.width=o.height=a;const t=o.getContext("2d").createImageData(a,a);for(let d=0;d<a;d++)for(let i=0;i<a;i++){const s=((d+n)*r.side+i+n)*4,l=(d*a+i)*4;t.data[l]=r.albedo[s],t.data[l+1]=r.albedo[s+1],t.data[l+2]=r.albedo[s+2],t.data[l+3]=255}return o.getContext("2d").putImageData(t,0,0),r.canvas=o}async brushStamps(r,a,n,o){const t=this.current?.configuration.recipe;if(t?.kind!=="illustration")throw new Error("Brush stamps belong to the illustration recipe");const d=this.stampLane.then(async()=>{o.throwIfAborted();const i=this.stampSource;if(i!==r){const l=Ge.filter(c=>r[c]!==i?.[c]),h=Object.fromEntries((i?.height===r.height?l:Ge).map(c=>[c,r[c]]));i?.height===r.height?await this.call({kind:"rasters",rasters:h}):await this.call({kind:"source",height:r.height,rasters:h}),this.stampSource=r}o.throwIfAborted();const s=await this.call({kind:"stamps",seed:t.seed,options:a,geometry:n});if(s.kind!=="stamps")throw new Error("The stamp planner did not return a plan");return s.plan});return this.stampLane=d.then(()=>{},()=>{}),d}call(r){if(this.disposed)return Promise.reject(new DOMException("Material revision disposed","AbortError"));if(!this.worker){const n=this.worker=new Worker(new URL(""+new URL("stampPlan.worker-BHOdVxD8.js",import.meta.url).href,import.meta.url),{...Ur("magna-stamps"),type:"module"});n.onmessage=({data:o})=>{const t=this.jobs.get(o.id);t&&(this.jobs.delete(o.id),o.kind==="error"?t.reject(new Error(o.error)):t.resolve(o))},n.onerror=o=>this.stop(new Error(o.message||"Brush stamp worker stopped"))}const a=++this.id;return new Promise((n,o)=>{this.jobs.set(a,{resolve:n,reject:o}),this.worker.postMessage({...r,id:a})})}stop(r){this.worker?.terminate(),this.worker=this.stampSource=void 0;for(const a of this.jobs.values())a.reject(r);this.jobs.clear()}dispose(){this.disposed=!0,ne===this.current?.gpu&&(ne=void 0),this.current=this.root=void 0,this.stop(new DOMException("Material revision disposed","AbortError"))}}const Di=Object.freeze(Object.defineProperty({__proto__:null,MaterialTiles:hi,latestGroundBake:fi},Symbol.toStringTag,{value:"Module"}));export{z as G,hi as M,yi as P,bi as R,_e as S,Qe as a,Vr as b,Zr as c,ki as d,xi as e,Di as f,gi as m,Ci as n,Vs as p};
