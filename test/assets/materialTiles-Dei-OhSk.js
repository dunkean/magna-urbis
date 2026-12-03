import{p as vr,M as kr}from"./i18n-C5LiZ_71.js";import{jI as xr,jJ as br,jK as yr,jL as Cr,jM as Mr,jN as Ar,jO as ve,jP as ke,jQ as Er,jR as Dr,jS as zr,gw as Sr,jT as xe,jU as be,jV as Fe,jW as Br,jX as Ir,jY as Pr,jZ as Fr,j_ as Rr,j$ as Gr,k0 as Tr,k1 as Or,k2 as Qr,k3 as Lr,k4 as K,gj as jr,ge as Jr,k5 as Hr,gf as Yr,k6 as Nr}from"./urbanPack-Dt04aXJf.js";import{w as k,k as A,g as Zr,f as Ur}from"./inputs-DT-deauq.js";/*! polygon-clipping 0.15.7
The MIT License (MIT)

Copyright (c) 2018 Mike Fogel <mike@fogel.ca> - covers everything not specially attributed to others below.

Copyright (c) 2016 Alexander Milevski <info@w8r.name> - covers all portions originally part of github:w8r/martinez, from which this project was forked on Febuary 2, 2018.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

*/const Wr=`// cavern.rs shared pieces: recipe uniforms, the integer hash, value noise, fbm, lattice/jitter and the fixed light.\r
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
`,Kr=`// The tail of cavern.rs render(): water::apply with WaterLook::Cave over the fresh state of C's water passes, then the\r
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
`,qr=`// Final tile pass "cavern-compose": cave water over the floor (only where the rock does not fully cover it), the paper\r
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
`,Vr=`// cavern.rs floor(): mineral floor, damp and moss, stalagmite / pebble detail (floor_detail) and the fungus groves\r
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
`,Xr=`// Tile pass "cavern-floor": the fungus caps over the floor, then the material and the LandSite render() hands to\r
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
`,_r=`// Tile pass "cavern-ground": oCavernGround0 = the lit floor colour and the grove share (f32 bits) on open floor (mass < 1).\r
void main() {\r
  uvec4 a = tCavern0(), b = tCavern1();\r
  float mass = uintBitsToFloat(a.x);\r
  vec4 g = vec4(0.0);\r
  if (mass >= 0.0 && mass < 1.0) g = cavernGround(bakeWorld(), bakeFootprint(), uintBitsToFloat(b.yz), uintBitsToFloat(a.w), uintBitsToFloat(a.z));\r
  oCavernGround0 = floatBitsToUint(g);\r
}\r
`,$r=`// cavern.rs rock(): dark stone with tint, ridged cracks, fine grain, wind facets and basalt-like columns on the flats.\r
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
`,en=`// Tile pass "cavern-rock": oCavernRock0 = the shaded rock colour (f32 bits) where the mask rises (mass > 0), else 0.\r
void main() {\r
  uvec4 a = tCavern0(), b = tCavern1();\r
  float mass = uintBitsToFloat(a.x);\r
  vec3 stone = vec3(0.0);\r
  if (mass > 0.0) stone = cavernRock(bakeWorld(), bakeFootprint(), uintBitsToFloat(b.yz), uintBitsToFloat(a.y)) * uCavernShade;\r
  oCavernRock0 = uvec4(floatBitsToUint(stone), 0u);\r
}\r
`,rn=`// cavern.rs wall(), Vault::sample and the floor wetness of render(). The vault section is built once per world and\r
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
`,nn=`// Tile pass "cavern-wall": oCavern0 = rock mass (-1 outside the height grid), rim, occlusion, floor wetness;\r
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
`,d=Math.fround,he=d(Math.SQRT2),se=(e,r,n)=>{const a=Math.min(Math.max(d(d(n-e)/d(r-e)),0),1);return d(d(a*a)*d(3-d(2*a)))};function ye(e,r,n,a){const o=a?-1:1,t=e*e,c=(i,s,l)=>{const h=d(r[s]+l);h<r[i]&&(r[i]=h,n[i]=n[s])};for(let i=0;i<t;i++){const s=a?t-1-i:i,l=s%e,h=(s-l)/e,f=l-o,u=l+o,w=h-o,g=f>=0&&f<e,v=u>=0&&u<e,m=w>=0&&w<e;g&&c(s,s-o,1),m&&c(s,s-o*e,1),g&&m&&c(s,s-o*e-o,he),v&&m&&c(s,s-o*e+o,he)}}function an(e,r,n){const a=n?-1:1,o=e*e,t=d(.5*he);for(let c=0;c<o;c++){const i=n?o-1-c:c,s=i%e,l=(i-s)/e,h=s-a,f=s+a,u=l-a,w=h>=0&&h<e,g=f>=0&&f<e,v=u>=0&&u<e;w&&(r[i]=Math.max(r[i],d(r[i-a]-.5))),v&&(r[i]=Math.max(r[i],d(r[i-a*e]-.5))),w&&v&&(r[i]=Math.max(r[i],d(r[i-a*e-a]-t))),g&&v&&(r[i]=Math.max(r[i],d(r[i-a*e+a]-t)))}}function Ce(e,r){const n=new Int32Array(e*e),a=new Float32Array(e*e);for(let o=0;o<e*e;o++){const t=r(o);n[o]=t?o:-1,a[o]=t?0:1/0}return ye(e,a,n,!1),ye(e,a,n,!0),[a,n]}function tn(e,r,n){const a=e.n,o=d(e.width/a),t=a-1,c=u=>{const w=Math.floor(u),g=d(u-w),v=d(g*g),m=d(v*g),E=d(1-g);return[w-1,[d(d(d(E*E)*E)/6),d(d(d(d(3*m)-d(6*v))+4)/6),d(d(d(d(d(-3*m)+d(3*v))+d(3*g))+1)/6),d(m/6)]]},[i,s]=c(d(d(d(r-e.x)/o)-.5)),[l,h]=c(d(d(d(n-e.y)/o)-.5));let f=0;for(let u=0;u<4;u++){const w=Math.min(Math.max(l+u,0),t)*a;let g=0;for(let v=0;v<4;v++)g=d(g+d(e.data[w+Math.min(Math.max(i+v,0),t)]*s[v]));f=d(f+d(g*h[u]))}return f}function Re(e,r,n){const a=e.n,o=a*a,t=d(e.width/a),c=[d(e.x),d(e.y)];n=d(n);const i=d(r.x)===c[0]&&d(r.y)===c[1]&&d(r.width)===d(e.width)&&r.n===a,s=p=>{if(i)return r.data[p];const x=p%a,D=(p-x)/a;return tn(r,d(d(c[0]+d(x*t))+d(.5*t)),d(d(c[1]+d(D*t))+d(.5*t)))},l=p=>d(e.data[p]/255)>=.5,[h,f]=Ce(a,p=>!l(p)),[u]=Ce(a,l),w=d(420/t);for(let p=0;p<o;p++)u[p]=Math.min(u[p],w);for(const p of[!1,!0,!1,!0])an(a,u,p);const g=new Float32Array(o),v=new Float32Array(o);for(let p=0;p<o;p++){g[p]=s(f[p]<0?p:f[p]);const x=d(u[p]*t),D=se(180,420,x),R=d(n*d(d(d(.4+d(1.6*se(0,400,x))))+d(5*D)));v[p]=Math.max(R,Math.min(d(3*x),d(2.2*n)))}let m=new Float32Array(o);for(let p=0;p<o;p++)m[p]=d(g[p]+v[p]);let E=m.slice();for(let p=0;p<3;p++){for(let x=0;x<o;x++){if(!l(x))continue;const D=x%a,R=(x-D)/a;let G=0,b=0;for(let y=Math.max(R-1,0);y<=Math.min(R+1,a-1);y++)for(let M=Math.max(D-1,0);M<=Math.min(D+1,a-1);M++)G=d(G+m[y*a+M]),b++;E[x]=Math.max(d(G/b),d(g[x]+d(.9*v[x])))}[m,E]=[E,m]}const F=new Float32Array(o);for(let p=0;p<o;p++){const x=s(p),D=m[p],R=se(1,2.5,h[p]),G=Math.min(x,D);F[p]=d(G+d(d(D-G)*R))}return F}const Me=new WeakMap;function on(e,r,n){return typeof Worker>"u"?Promise.resolve(Re(e,r,n)):new Promise((a,o)=>{const t=new Worker(new URL(""+new URL("cavernVault.worker-B4TabbXc.js",import.meta.url).href,import.meta.url),{type:"module"});t.onmessage=c=>{t.terminate(),a(c.data)},t.onerror=c=>{t.terminate(),o(new Error(`cavern vault worker: ${c.message}`))},t.postMessage({cave:{...e},height:{...r},roof:n})})}function Ge(e,r,n){const a=`${n}|${r.x}|${r.y}|${r.width}|${r.n}`;let o=Me.get(e.data);o||Me.set(e.data,o=new Map);let t=o.get(a);return t||(t=on(e,r,n),o.set(a,t),t.catch(()=>o.delete(a))),t}const sn=Object.freeze(Object.defineProperty({__proto__:null,vaultSection:Re,vaultTexture:Ge},Symbol.toStringTag,{value:"Module"})),j={wall:nn,ground:_r,floor:Xr,rock:en,compose:qr},Te=e=>e.kind==="physical"&&e.terrain?.kind==="cavern",Oe=e=>e.terrain;function Qe(e){const r=e.recipe.water,n={...e.recipe,water:{...r,...r.visible?{look:{kind:"cave"}}:{},coldOffset:0,thaw:0,lakeDrawdown:0,seaIce:null,waves:0,fresh:[0,0,0,0]}};return{...e,recipe:n}}const ln={name:"cavernCommon",glsl:Wr,requires:["noise"],inputs:[],uniforms:({recipe:e})=>{const{darkness:r,fungi:n}=Oe(e);return{uCavernFungi:n,uCavernShade:(1-.65*r)/(1-.65*.45),uCavernPainted:+(e.appearance?.kind==="paperWash")}}},cn=new Float32Array(1),dn={name:"cavernWall",glsl:rn,requires:["cavernCommon","relief","rivers"],inputs:["height","cave","coast","lakeCoverage"],uniforms:({source:e})=>({uCavernVaultRect:e.cave?[e.cave.x,e.cave.y,e.cave.width,0]:[0,0,1,0]}),textures:({source:e,recipe:r})=>{const n=e.cave;return n?Ge(n,e.height,Oe(r).roof).then(a=>[{name:"uCavernVault",width:n.n,height:n.n,format:"r32f",data:a,filter:"nearest"}]):[{name:"uCavernVault",width:1,height:1,format:"r32f",data:cn,filter:"nearest"}]}},hn={name:"cavernFloor",glsl:Vr,requires:["cavernCommon","landUse","relief","rivers","land","waterSite"],inputs:["cave","occupation"],uniforms:()=>({})},fn={name:"cavernRock",glsl:$r,requires:["cavernCommon"],inputs:[],uniforms:()=>({})},un={name:"cavernCompose",glsl:Kr,requires:["cavernCommon","waterBase","waterSite"],inputs:[],uniforms:()=>({})},mn=Object.freeze(Object.defineProperty({__proto__:null,CAVERN_PASS_MAINS:j,cavernCommon:ln,cavernCompose:un,cavernContext:Qe,cavernFloor:hn,cavernRock:fn,cavernWall:dn,isCavern:Te},Symbol.toStringTag,{value:"Module"})),pn=`// water/recipe.rs WaterLook (Multiscale, Painted) and RiverWidth for the water passes, as uniforms. Kind 0 is Satellite's\r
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
`,wn=`// No authored water look (Satellite's zoned water): the look hooks of the water passes fold away at compile time.\r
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
`,gn=`// Tile pass "water-look" (Physical looks with a Multiscale or Painted water look): the authored sea, estuary and fresh\r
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
`,vn=`// The authored water pigments of this pixel, from the water-look words (look0, look1) of the Physical looks family.\r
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
`,kn=`// water/recipe.rs RiverWidth for the river capsules, apart from the colour looks so the land passes that query rivers stay small.\r
uniform int uWaterLookWidth; // 0 physical, 1 cartographic or thinned (screen-width threads)\r
\r
// RiverWidth::radius: cartographic and thinned threads keep a minimum screen width.\r
vec2 waterLookRadius(vec2 radius, float fp) {\r
  if (uWaterLookWidth == 0) return radius;\r
  vec2 screen = min(0.35 + 0.4 * log2(max(2.0 * radius, 6.0) / 6.0), 3.2);\r
  return max(radius, 0.5 * fp * screen);\r
}\r
`,xn={name:"waterLook",glsl:pn,requires:["noise","land","waterBase","waterLookWidth"],inputs:["coast"],uniforms(e){const r=e.recipe.water,n=r.visible&&(r.look?.kind==="multiscale"||r.look?.kind==="painted")?r.look:void 0,a=n?n.ramp.stops:[],o=Array.from({length:8},(i,s)=>a[s]?[a[s][0],...a[s][1]]:[0,0,0,0]).flat(),t=n?.ink,c=n?.kind==="multiscale"&&r.lakes&&n.lakeIce!=null?n.lakeIce:-1;return{uWaterLookKind:n?n.kind==="multiscale"?1:2:0,uWaterLookStops:a.length,uWaterLookRamp:o,uWaterLookRiver:[...n?.kind==="painted"?n.river:[0,0,0],n?n.ramp.bandFraction:1],uWaterLookDry:[...t?.dry??[0,0,0],c],uWaterLookBed:t?.bed??[0,0,0],uWaterLookIce:t?.ice??[0,0,0],uWaterLookIceLine:t?.iceLine??[0,0,0]}}},bn={name:"waterLookWidth",glsl:kn,requires:[],inputs:[],uniforms:e=>({uWaterLookWidth:e.recipe.water.visible&&e.recipe.water.riverWidth&&e.recipe.water.riverWidth!=="physical"?1:0})},yn={name:"waterLookWidthPhysical",glsl:`uniform int uWaterLookWidth; // always 0 here

vec2 waterLookRadius(vec2 radius, float fp) {
  return radius;
}
`,requires:[],inputs:[],uniforms:()=>({uWaterLookWidth:0})},Le=gn,Cn={name:"waterLookRead",glsl:vn,requires:["waterLook"],inputs:[],uniforms:()=>({})},Mn={name:"waterLookNone",glsl:wn,requires:[],inputs:[],uniforms:()=>({})},An={name:"waterLookStage",glsl:"",requires:["waterLook","waterSite","waterBase"],inputs:["coast"],uniforms:()=>({})},En=Object.freeze(Object.defineProperty({__proto__:null,waterLook:xn,waterLookNone:Mn,waterLookPass:Le,waterLookRead:Cn,waterLookStage:An,waterLookWidth:bn,waterLookWidthPhysical:yn},Symbol.toStringTag,{value:"Module"})),Dn=`// Shared state of the water passes (water/mod.rs, water/winter.rs). Satellite's WaterInputs: natural water, no city water,\r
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
`,zn=`// Final water stage (pass water-compose): sea colour mixing, estuaries, surf, fresh-water optics and the level water surface.\r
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
`,Sn=`// Final tile pass "water-compose": sea or fresh composition over the packed land material, then the three ground planes.\r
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
`,Bn=`// Fresh-water stage of water/mod.rs (pass water-fresh): lake shore spline, painted inland water, river channels, banks and the\r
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
`,In=`// Tile pass "water-fresh": the fresh-water stage of water::apply from the packed site and material, into the WaterFresh words.\r
void main() {\r
  LandSite s;\r
  Material m;\r
  waterSiteUnpack(tWater0(), tWater1(), s, m);\r
  waterFreshPack(waterFreshStage(s, m), oFresh0, oFresh1, oFresh2);\r
}\r
`,Pn=`// Tile pass "water-ice": the fresh-ice sheet (winter::fresh_ice) and the iced sea colour (sea_color + winter::sea_ice).\r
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
`,Fn=`// Tile pass "water-river": RiverTile::channel at every pixel (zero without capsules), for water-fresh.\r
void main() {\r
  riverChannelPack(riverChannel(bakeWorld(), bakeFootprint()), oRiver0, oRiver1);\r
}\r
`,Rn=`// RiverTile::channel's result and its packing between the water-river pass and water-fresh (two RGBA32UI words of halves).\r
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
`,Gn=`// The material and the LandSite fields water reads, packed between the last land pass and the water passes (two RGBA32UI words).\r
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
`,Tn=`// Sea surface terms of water::apply (pass water-surf): the estuary share (river optics mixed into the sea) and Coast::apply.\r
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
`,Qn=`// Fresh-water sheets and coastal sea ice: water/winter.rs (pack surface, floes, sea ice, fresh ice). Winter::new is folded into the\r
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
`,Ln=2*Math.PI,q=(e,r,n)=>{const a=Math.min(1,Math.max(0,(n-e)/(r-e)));return a*a*(3-2*a)},jn=e=>e-Math.floor(e);function je(e,r,n,a){let o=(Math.imul(e,2654435769)^Math.imul(r,2246822507)^Math.imul(n,3266489909)^a)>>>0;return o=Math.imul(o^o>>>16,2146121005)>>>0,o=Math.imul(o^o>>>15,2221713035)>>>0,(o^o>>>16)>>>0}function Je(e){const r=e.recipe.water,n=r.visible&&r.seaInMaterial!==!1;return{...r,waves:n?r.waves:0,seaIce:n?r.seaIce:void 0,lakeDrawdown:r.lakes?r.lakeDrawdown:0,proceduralLakeShore:r.lakes&&r.proceduralLakeShore}}function He(e){const{temperature:r,rainfall:n,date:a}=e.recipe.climate,o=Je(e),t=6+.5*Math.max(10-r,0),c=r+t,i=r-t-o.coldOffset,s=.5-.5*Math.cos(Ln*jn(a+1-.08)),l=n/Math.max(10*(c+i)+280,120),h=q(.12,.7,l),f=q(2,-5,i+(c-i)*s+o.thaw)*h,u=q(.325,.575,Math.max(f,q(2.5,-2.5,c)*h));return{warmest:c,coldest:i,rainfall:n,phase:s,thaw:o.thaw,seaIce:o.seaIce??-1,coastSnow:u}}const Jn={name:"waterBase",glsl:Dn,requires:["noise","land"],inputs:[],uniforms:e=>{const r=Je(e),{source:n,recipe:a}=e,o=He(e),t=a.seed>>>0,c=!!n.coast,i=r.seaInMaterial!==!1,s=je(7,3,1,t+771>>>0),l=.6*((s&1023)/1023-.5),h=c&&i&&r.waves>0?Math.min(2,Math.max(0,r.waves)):0;return{uWaterSwitch:[+r.visible,+c,+i,+r.riverMouths],uWaterLakes:[+(r.lakes&&!!n.lakeCoverage),+(r.lakes&&!!n.lake),+r.proceduralLakeShore,r.lakeDrawdown],uWaterFresh:r.fresh,uWaterReach:r.reach,uWaterBed:r.bed,uWaterCoast:[Math.cos(l),Math.sin(l),95+60*(s>>>10&255)/255,h],uWaterMapWidth:n.height.width,uWaterClimate:[o.warmest,o.coldest,o.rainfall,o.phase],uWaterIce:[o.thaw,o.seaIce,o.coastSnow,0],uWaterSeed:[t&65535,t>>>16]}}},J=()=>({}),Hn={name:"waterSite",glsl:Gn,requires:["land"],inputs:[],uniforms:J},Yn={name:"riverState",glsl:Rn,requires:[],inputs:[],uniforms:J},Nn={name:"waterFresh",glsl:Bn,requires:["waterBase","waterSite","riverState","riverMouth","waterLook"],inputs:["lake","lakeCoverage"],uniforms:J},Zn={name:"waterWinter",glsl:Qn,requires:["waterBase","waterSite"],inputs:[],uniforms:J},Un={name:"waterSurf",glsl:Tn,requires:["waterBase","waterSite","riverMouth"],inputs:["coast"],uniforms:J},Wn={name:"waterCompose",glsl:zn,requires:["waterBase","waterSite"],inputs:[],uniforms:J},re=[{name:"water0",format:"rgba32ui"},{name:"water1",format:"rgba32ui"}],V=["water0","water1","fresh0","fresh1","fresh2"];function ne({look:e}){const r=e==="read"?"waterLookRead":"waterLookNone",n=e==="read"?["look0","look1"]:[],a=[{name:"water-river",kind:"tile",modules:["riverChannel"],main:Fn,outputs:k("river",2)},{name:"water-fresh",kind:"tile",modules:["waterFresh"],main:In,reads:["water0","water1","river0","river1"],outputs:k("fresh",3)},{name:"water-ice",kind:"tile",modules:[r,"waterWinter"],main:Pn,reads:[...V,...n],outputs:k("ice",1)},{name:"water-surf",kind:"tile",modules:["waterSurf"],main:On,reads:[...V,"ice0"],outputs:k("surf",1)},{name:"water-compose",kind:"tile",modules:[r,"waterCompose","physicalLookDiagnostic"],main:Sn,reads:[...V,"ice0","surf0",...n]}];if(e==="none")return a;const o={name:"water-look",kind:"tile",modules:["waterLookStage"],main:Le,outputs:k("look",2),reads:V,skip:t=>t.recipe.kind!=="physical"||!t.recipe.water.visible||!(t.recipe.water.look?.kind==="multiscale"||t.recipe.water.look?.kind==="painted")};return[...a.slice(0,2),o,...a.slice(2)]}const Kn=Object.freeze(Object.defineProperty({__proto__:null,WATER_SITE_OUTPUTS:re,forestHash:je,riverState:Yn,waterBase:Jn,waterCompose:Wn,waterFresh:Nn,waterPasses:ne,waterSite:Hn,waterSurf:Un,waterWinter:He,waterWinterModule:Zn},Symbol.toStringTag,{value:"Module"})),qn=`// occupation.rs pieces shared by the holding pass and the paint pass: the site, the surface noise, crop colours and the Holding result.\r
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
`,Vn={name:"crops",glsl:qn,requires:["noise"],inputs:["landDetail"],uniforms:()=>({})},Xn=Object.freeze(Object.defineProperty({__proto__:null,crops:Vn},Symbol.toStringTag,{value:"Module"})),_n=`// The crown cell table of a tile (pass "land-crown-cells"): every candidate crown cell the tile's pixels can visit is searched\r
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
`,$n=`// Tile pass "land-crown-cells": the crown cell table of the tile (output oCrownCell0, layout in crownCells.glsl), read by\r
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
`,Ye=$n,ea={name:"crownCells",glsl:_n,requires:["crowns"],inputs:[],uniforms:()=>({})},ra=Object.freeze(Object.defineProperty({__proto__:null,crownCells:ea,crownCellsPass:Ye},Symbol.toStringTag,{value:"Module"})),na=`// The build half of ForestTile::crowns (pass "land-crowns"): the crowns land-crown-cells marked alive (sampler uCrownCell0),\r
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
`,aa={name:"crownHit",glsl:na,requires:["crowns","crownCells"],inputs:[],uniforms:()=>({})},ta=Object.freeze(Object.defineProperty({__proto__:null,crownHit:aa},Symbol.toStringTag,{value:"Module"})),oa=`// The packed crown Hit: two RGBA32UI words written by land-crowns (samplers uCrown0..1). Only the fields the forest stage reads.\r
\r
void crownPack(Hit h, out uvec4 w0, out uvec4 w1) {\r
  float flags = (h.has ? 1.0 : 0.0) + (h.crown.needle ? 2.0 : 0.0) + (h.crown.riparian ? 4.0 : 0.0);\r
  w0 = uvec4(h.has ? h.crown.id : 0u, floatBitsToUint(h.has ? h.top : 0.0), packHalf2x16(vec2(h.cover, h.near)), packHalf2x16(vec2(h.relative, h.crown.radius)));\r
  w1 = uvec4(packHalf2x16(h.slope), packHalf2x16(vec2(h.crown.edge, flags)), crownInkWord(h), 0u);\r
}\r
`,sa={name:"crownPack",glsl:oa,requires:["forestCommon","pack"],inputs:[],uniforms:()=>({})},ia=Object.freeze(Object.defineProperty({__proto__:null,crownPack:sa},Symbol.toStringTag,{value:"Module"})),la=`// forestHit for the land-cover pass: the crown Hit of this pixel from the land-crowns words. Where land-crowns was skipped\r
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
`,ca={name:"crownRead",glsl:la,requires:["forestCommon"],inputs:[],uniforms:()=>({})},da=Object.freeze(Object.defineProperty({__proto__:null,crownRead:ca},Symbol.toStringTag,{value:"Module"})),ha=`// forest.rs resolved-crown shading (bare_crown, leaf_clump, resolved_color) as its own pass ("land-crown-shade"), from the\r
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
  // Snow loads foliage only: a bare deciduous crown stays dark brown-grey twigs (fb5 T1).\r
  return snowed(color, clamp(snow * load * leaf * (uClimateWorld.x / 0.7), 0.0, 0.97));\r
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
`,fa=`// Tile pass "land-crown-shade": shades the land-crowns Hit over the LandGround words (outputs oShade0..1, RGBA32UI). Skipped with land-crowns.\r
void main() {\r
  shadePack(crownShade(bakeWorld(), landUnpack(bakePixel())), oShade0, oShade1);\r
}\r
`,Ne=fa,ua={name:"crownShade",glsl:ha,requires:["noise","climate","relief","landUse","stand","regional","forestCommon","land","crownRead","pack","landRead","shadePack"],inputs:["forest","bank","occupation"],uniforms:()=>({})},ma=Object.freeze(Object.defineProperty({__proto__:null,crownShade:ua,crownShadePass:Ne},Symbol.toStringTag,{value:"Module"})),pa=`// The crown outline style of land-crowns and land-crown-shade, chosen per family by its pass modules: this file is the plain\r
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
`,wa=`// The plain crown shading of land-crown-shade (no brushes): see crownStyle.glsl.\r
bool crownBrushed() {\r
  return false;\r
}\r
\r
float crownInk() {\r
  return 1.0;\r
}\r
`,ga=`// The brushed Multiscale crown style (render3d-brush, forest.rs Hit::add with brushes true), selected by the physical-looks\r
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
`,va=`// The brushed Multiscale crown shading (forest.rs with brushes true): relief 0.25, no needle slope clamp, no leaf clump, and\r
// the crown colour times the brush ink packed by land-crowns in w1.z. Selected by the physical-looks family.\r
bool crownBrushed() {\r
  return uBrushCrowns > 0.0;\r
}\r
\r
float crownInk() {\r
  return crownBrushed() ? unpackHalf2x16(texelFetch(uCrown1, bakePixel(), 0).z).x : 1.0;\r
}\r
`,ka={name:"crownStyle",glsl:pa,requires:["forestCommon"],inputs:[],uniforms:()=>({})},xa={name:"crownShadeStyle",glsl:wa,requires:[],inputs:[],uniforms:()=>({})},ba={name:"crownStyleBrush",glsl:ga,requires:["forestCommon","physicalBrushCrown"],inputs:[],uniforms:()=>({})},ya={name:"crownShadeStyleBrush",glsl:va,requires:["physicalBrushCrown"],inputs:[],uniforms:()=>({})},Ca=Object.freeze(Object.defineProperty({__proto__:null,crownShadeStyle:xa,crownShadeStyleBrush:ya,crownStyle:ka,crownStyleBrush:ba},Symbol.toStringTag,{value:"Module"})),Ma=`// forest.rs ForestTile::crowns and crown(): the resolved-crown search over the bounded cell neighbourhood (at most 5 x 5 cells on each of the 7 levels,\r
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
`,Aa=`// Tile pass "land-crowns": the resolved crowns of the alive cells of land-crown-cells where the pixel's stand shows crowns (reads\r
// uCrownCell0 and uStand0, outputs oCrown0..1, RGBA32UI). The baker skips it when the tile footprint is at least uCrownLimit\r
// (see B-passes.md); the forest stage then never reads these words.\r
void main() {\r
  crownPack(forestHit(bakeWorld(), max(bakeFootprint(), 0.02)), oCrown0, oCrown1);\r
}\r
`,Ze=Aa,Ea={name:"crowns",glsl:Ma,requires:["noise","climate","relief","landUse","stand","forestCommon","rivers"],inputs:["height","coast","lakeCoverage","forest","bank","occupation","beach"],uniforms:()=>({uForestLevels:7})},Ue=20,Da=Object.freeze(Object.defineProperty({__proto__:null,CROWN_FOOTPRINT_LIMIT:Ue,crowns:Ea,crownsPass:Ze},Symbol.toStringTag,{value:"Module"})),za=`// The packed LandEnv intermediate: two RGBA32UI words written by land-env and read by land-ground (samplers uEnv0..1).\r
// Unit shares as unorm8, the four unbounded fields as halves; clay and perennial snow are not read after the environment.\r
\r
void envPack(LandEnv e, out uvec4 w0, out uvec4 w1) {\r
  Environment v = e.env;\r
  Landforms u = v.units;\r
  w0 = uvec4(pk4(vec4(v.sand, v.bare, v.mineral, v.organic)), pk4(vec4(v.rock, v.grass, v.snow, v.thinSnow)), pk4(vec4(v.tone, v.wet, u.sand, u.gravel)), pk4(vec4(u.pavement, u.pan, u.rim, u.wash)));\r
  w1 = uvec4(pk4(vec4(v.regionalForest, e.beach, e.tended)), packHalf2x16(vec2(v.temperature, v.moisture)), packHalf2x16(vec2(v.slope, v.mottle)), pk4(vec4(e.diagnostic, 0.0)));\r
}\r
`,Sa={name:"envPack",glsl:za,requires:["land","pack"],inputs:[],uniforms:()=>({})},Ba=Object.freeze(Object.defineProperty({__proto__:null,envPack:Sa},Symbol.toStringTag,{value:"Module"})),Ia=`// Reads the LandEnv words for land-ground (samplers uEnv0..1).\r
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
`,Pa={name:"envRead",glsl:Ia,requires:["land","pack"],inputs:[],uniforms:()=>({})},Fa=Object.freeze(Object.defineProperty({__proto__:null,envRead:Pa},Symbol.toStringTag,{value:"Module"})),Ra=`// recipe.rs Sampler::Flat: one constant material (the paper colour at the world's flat height) for flat worlds.\r
uniform vec3 uFlatAlbedo;\r
uniform float uFlatHeight;\r
`,Ga=`// Final tile pass "flat": MaterialSample { albedo, height, ..default } on every pixel (Rust sends it as constant planes).\r
void main() {\r
  Material m = materialDefault();\r
  m.albedo = uFlatAlbedo;\r
  m.height = uFlatHeight;\r
  encodeMaterial(m);\r
}\r
`,We=Ga,Ta={name:"flatPlanes",glsl:Ra,requires:[],inputs:[],uniforms:({recipe:e})=>({uFlatAlbedo:e.albedo,uFlatHeight:e.height})},Oa=Object.freeze(Object.defineProperty({__proto__:null,flatPlanes:Ta,flatPlanesPass:We},Symbol.toStringTag,{value:"Module"})),Qa=`// forest.rs: stand mean, stand mosaic, galleries and resolved crowns (terrainForest.ts / Render V2).\r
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
  // Snow rests on foliage (conifers, evergreens): bare deciduous crowns are dark twigs over the snowed floor (fb5 T1).\r
  vec3 snowedGuide = mix(woodMean(guide, leaf), vec3(0.72, 0.79, 0.77), crownSnow * snowLoad(local.needle) * leaf);\r
  if (occ.cls == 4 && !occ.clearing) {\r
    float share = base.paint.on ? base.paint.orchard : 1.0;\r
    float cover = 0.31 * crownShow(uClimateSeason.y) * sm(2.0, 6.0, local.height) * share;\r
    vec3 palette = mix(vec3(0.25, 0.34, 0.15), vec3(0.22, 0.37, 0.16), 0.5 - 0.5 * cos(uClimateSeason.x * 6.2831855));\r
    vec3 crown = snowed(mix(palette, mix(vec3(0.41, 0.375, 0.34), vec3(0.21, 0.18, 0.16), 0.25), 1.0 - uClimateSeason.y), crownSnow * snowLoad(0.0) * uClimateSeason.y);\r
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
  vec3 close = toLinear(snowed(woodMean(crownNeedle, leaf), crownSnow * snowLoad(st.needle) * leaf));\r
  vec3 galleryColor = woodMean(crownTurn(st, baseBroad, baseBroad, 0.0) * vec3(1.06, 1.08, 0.96), uClimateSeason.y);\r
  float galleryShow = galleryArea * show * beachAvailable;\r
  vec3 open = lfloor(base.occupiedOpen, base.floor);\r
  vec3 litter = forestFloor(base.occupiedOpen, st, snow);\r
  vec3 meanColor;\r
  float meanCover;\r
  if (!mHasOccupation() && galleryArea < 0.001) {\r
    float meanCanopy = mean.cover * show * available;\r
    float meanStand = max(mean.cover / max(standDensity(mean), 1e-3) * available * sm(0.12, 0.45, mean.cover), meanCanopy);\r
    vec3 meanCrown = snowed(woodMean(crownTurn(mean, meanNeedle, meanBroad, mean.needle), leaf), crownSnow * snowLoad(mean.needle) * leaf);\r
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
`,La={name:"forest",glsl:Qa,requires:["noise","climate","landUse","stand","forestCommon","regional","paint"],inputs:["forest","bank","occupation"],uniforms:()=>({})},ja=Object.freeze(Object.defineProperty({__proto__:null,forest:La},Symbol.toStringTag,{value:"Module"})),Ja=`// forest.rs pieces shared by the crown search pass and the forest pass: tables, stand density and radius, galleries, occupation trees, forest noise, Crown and Hit.\r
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
`,Ha={name:"forestCommon",glsl:Ja,requires:["noise","climate","landUse","forestTypes","stand"],inputs:["forest","bank","beach"],uniforms:()=>({})},Ya=Object.freeze(Object.defineProperty({__proto__:null,forestCommon:Ha},Symbol.toStringTag,{value:"Module"})),Na=`// forest.rs types and pure stand formulas shared by the forest passes, without grid samplers: land-cover reads only words.\r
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
`,Za={name:"forestTypes",glsl:Na,requires:["noise","climate"],inputs:[],uniforms:()=>({})},Ua=Object.freeze(Object.defineProperty({__proto__:null,forestTypes:Za},Symbol.toStringTag,{value:"Module"})),Wa=`// The packed Holding: one RGBA32UI word set written by land-holding and read by land-paint (sampler uHolding0).\r
\r
void holdingPack(Holding h, out uvec4 w0) {\r
  w0 = uvec4(packHalf2x16(h.color.xy), packHalf2x16(vec2(h.color.z, h.edge)), packHalf2x16(h.slope), pk4(vec4(h.roughness, h.crop, h.hasCrop ? 1.0 : 0.0, 0.0)));\r
}\r
`,Ka={name:"holdingPack",glsl:Wa,requires:["crops","pack"],inputs:[],uniforms:()=>({})},qa=Object.freeze(Object.defineProperty({__proto__:null,holdingPack:Ka},Symbol.toStringTag,{value:"Module"})),Va=`// Reads the Holding word set for land-paint (sampler uHolding0).\r
\r
Holding holdingUnpack(ivec2 pixel) {\r
  uvec4 w = texelFetch(uHolding0, pixel, 0);\r
  vec2 cz = unpackHalf2x16(w.y);\r
  vec4 r = upk4(w.w);\r
  return Holding(vec3(unpackHalf2x16(w.x), cz.x), r.x, unpackHalf2x16(w.z), r.z > 0.5, r.y, cz.y);\r
}\r
`,Xa={name:"holdingRead",glsl:Va,requires:["crops","pack"],inputs:[],uniforms:()=>({})},_a=Object.freeze(Object.defineProperty({__proto__:null,holdingRead:Xa},Symbol.toStringTag,{value:"Module"})),$a=`// brushes/mod.rs render() and brushes/wash.rs color(): the Illustration sheet's watercolour wash under the foreground stamps.\r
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
`,et=`// Final tile pass "illustration-wash": brushes/mod.rs render() per pixel (the foreground stamps are a separate product).\r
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
`,Ke=et,rt={name:"illustrationWash",glsl:$a,requires:["noise"],inputs:["height","coast","lake","lakeCoverage","occupation","landDetail","forest"],uniforms:({recipe:e})=>{const r=e.seed>>>0,n=e.wash;return{uIllusPaper:e.paper,uIllusWash:n?[1,n.atlas==="ink"?1:0,n.climate.temperature,n.climate.rainfall]:[0,0,0,0],uIllusSeed:[r&65535,r>>>16]}}},nt=Object.freeze(Object.defineProperty({__proto__:null,illustrationPass:Ke,illustrationWash:rt},Symbol.toStringTag,{value:"Module"})),at=`// land.rs: physical land from climate and substrate to occupation and canopy (LandTile::pixel), with ground_detail.rs\r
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
`,tt={name:"land",glsl:at,requires:["climate","relief"],inputs:[],uniforms:e=>({uLandForest:[Number(e.recipe.forest?.floor??!0),Number(e.recipe.forest?.crowns??!0)]})},ot=Object.freeze(Object.defineProperty({__proto__:null,land:tt},Symbol.toStringTag,{value:"Module"})),st=`// land.rs stage 2b (forest): stands and crowns over the painted ground, zone finish, and variants/light.rs.\r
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
      // The floor between a crown's branches is the stand's floor around it: a bare crown showed the open ground's full\r
      // snow, a white disc round each winter tree in a stand whose floor holds less (fb5 T1).\r
      albedo = mix(albedo, mix(lfloor(mix(occupiedOpen, litter, cs.nearFade * max(leaf, cs.crownLeaf)), g.flr), toLinear(cs.color), shown), crownVis);\r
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
    vec3 snowedGuide = mix(woodMean(seasonalGuide(g.closed, s.localNeedle, leaf, g.temperature), leaf), vec3(0.72, 0.79, 0.77), crownSnow * snowLoad(s.localNeedle) * leaf);\r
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
`,it=`// Tile pass "land-cover" for testing without water: stands and crowns, zone finish, material planes.\r
// The real final pass is A's physical main: landForest(...) then C's water stage, then encodeMaterial.\r
void main() {\r
  ivec2 pixel = bakePixel();\r
  LandGround g = landUnpack(pixel);\r
  encodeMaterial(landForest(bakeWorld(), g, paintUnpack(pixel, g)).material);\r
}\r
`,lt=it,qe=32,ct={name:"landCover",glsl:st,requires:["noise","climate","relief","forestTypes","regional","paint","land","shadeRead","standRead","pack","landRead","paintRead","physicalLook"],inputs:[],uniforms:e=>({uModelledTreeFootprint:e.modelledTrees?qe:0})},dt=Object.freeze(Object.defineProperty({__proto__:null,STAND_FOOTPRINT_LIMIT:qe,landCover:ct,landCoverPass:lt},Symbol.toStringTag,{value:"Module"})),ht=`// land.rs stage 1b (environment): environment and snow, landforms.\r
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
`,ft=`// Tile pass "land-env": environment, snow and landforms from the LandSiteSub words (outputs oEnv0..1, RGBA32UI).\r
void main() {\r
  envPack(landEnv(bakeWorld(), siteUnpack(bakePixel())), oEnv0, oEnv1);\r
}\r
`,Ve=ft,ut={name:"landEnv",glsl:ht,requires:["noise","climate","world","relief","snow","landUse","stand","land","pack","siteRead","envPack","physicalLook","physicalLookDiagnostic"],inputs:["forest","bank","occupation","beach"],uniforms:()=>({})},mt=Object.freeze(Object.defineProperty({__proto__:null,landEnv:ut,landEnvPass:Ve},Symbol.toStringTag,{value:"Module"})),pt=`// land.rs stage 1c (ground): micro relief, open ground and ground_detail.rs.\r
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
`,wt=`// Tile pass "land-ground": micro relief, open ground and ground detail from the LandSiteSub and LandEnv words (outputs oLand0..3, RGBA32UI).\r
void main() {\r
  ivec2 pixel = bakePixel();\r
  landPack(landGround(bakeWorld(), siteUnpack(pixel), envUnpack(pixel)), oLand0, oLand1, oLand2, oLand3);\r
}\r
`,Xe=wt,gt={name:"landGround",glsl:pt,requires:["noise","climate","relief","land","pack","siteRead","envRead","landPack","physicalLook"],inputs:[],uniforms:()=>({})},vt=Object.freeze(Object.defineProperty({__proto__:null,landGround:gt,landGroundPass:Xe},Symbol.toStringTag,{value:"Module"})),kt=`// occupation.rs holding_position + holding: crop holdings on the land-detail raster, as their own pass ("land-holding").\r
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
`,xt=`// Tile pass "land-holding": crop holdings from the LandGround words (output oHolding0, RGBA32UI). Skipped when the source has no land-detail raster.\r
void main() {\r
  holdingPack(landHolding(bakeWorld(), landUnpack(bakePixel())), oHolding0);\r
}\r
`,_e=xt,bt={name:"landHolding",glsl:kt,requires:["noise","climate","relief","crops","land","pack","landRead","holdingPack"],inputs:["landDetail"],uniforms:()=>({})},yt=Object.freeze(Object.defineProperty({__proto__:null,landHolding:bt,landHoldingPass:_e},Symbol.toStringTag,{value:"Module"})),Ct=`// The packed LandGround intermediate: four RGBA32UI attachments (16 words), written by land-ground and read by land-paint and land-cover\r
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
`,Mt={name:"landPack",glsl:Ct,requires:["land","pack"],inputs:[],uniforms:()=>({})},At=Object.freeze(Object.defineProperty({__proto__:null,landPack:Mt},Symbol.toStringTag,{value:"Module"})),Et=`// land.rs stage 2a (paint): occupation paint and the floor-only regional forest.\r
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
`,Dt=`// Tile pass "land-paint": occupation paint and regional forest over the LandGround and Holding words (outputs oPaint0..1, RGBA32UI).\r
void main() {\r
  ivec2 pixel = bakePixel();\r
  paintPack(landPaint(bakeWorld(), landUnpack(pixel), holdingUnpack(pixel)), oPaint0, oPaint1);\r
}\r
`,$e=Dt,zt={name:"landPaint",glsl:Et,requires:["noise","climate","relief","landUse","paint","crops","occupation","regional","land","pack","landRead","holdingRead","paintPack","physicalLook"],inputs:["occupation","landDetail"],uniforms:()=>({})},St=Object.freeze(Object.defineProperty({__proto__:null,landPaint:zt,landPaintPass:$e},Symbol.toStringTag,{value:"Module"})),Bt=`// Reads the LandGround words for land-paint and land-cover (samplers uLand0..3).\r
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
`,It={name:"landRead",glsl:Bt,requires:["land","pack"],inputs:[],uniforms:()=>({})},Pt=Object.freeze(Object.defineProperty({__proto__:null,landRead:It},Symbol.toStringTag,{value:"Module"})),Ft=`// land.rs stage 1a (site + substrate): shore and coast relief, TPI taps, water cover and the substrate with lithology.\r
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
`,Rt=`// Tile pass "land-site": site and substrate into the LandSiteSub words (outputs oSite0..3, RGBA32UI).\r
void main() {\r
  sitePack(landSite(bakeWorld()), oSite0, oSite1, oSite2, oSite3);\r
}\r
`,er=Rt,Gt={name:"landSite",glsl:Ft,requires:["noise","climate","world","relief","rivers","land","pack","sitePack"],inputs:["height","shore","coast","lakeCoverage"],uniforms:()=>({})},Tt=Object.freeze(Object.defineProperty({__proto__:null,landSite:Gt,landSitePass:er},Symbol.toStringTag,{value:"Module"})),Ot=`// land.rs stage 2b, first half: the stand stage of ForestTile::apply (forestStand), written as the ForestStand words.\r
\r
// The stand stage of ForestTile::apply under landForest's condition, a no-op stand elsewhere.\r
ForestStand landStand(vec2 world, LandGround g, LandPaint p) {\r
  if (!g.inside || uPhysicalLookKind == 1 || uLandForest.y <= 0.0 || !mHasForestField()) return standState(-1.0);\r
  Paint paint = p.paint;\r
  return forestStand(world, ForestMaterial(g.open, paint.on ? paintGuide(paint, g.open) : g.open, paint, occAt(world), g.closed, g.woods, g.flats, g.sediment, g.flr, g.beach, g.water, g.bare, g.groundGradient, g.temperature, lookPhysicalCanopy()), p.material);\r
}\r
`,Qt=`// Tile pass "land-stand": the stand mean and mosaic of ForestTile::apply from the LandGround and LandPaint words (outputs oStand0..2, RGBA32UI).\r
void main() {\r
  ivec2 pixel = bakePixel();\r
  LandGround g = landUnpack(pixel);\r
  ForestStand s = landStand(bakeWorld(), g, paintUnpack(pixel, g));\r
  standPack(s, oStand0, oStand1, oStand2);\r
}\r
`,rr=Qt,Lt={name:"landStand",glsl:Ot,requires:["noise","climate","relief","landUse","stand","regional","forestCommon","paint","land","forest","pack","landRead","paintRead","physicalLook","standPack"],inputs:["forest","bank","occupation","beach"],uniforms:()=>({})},jt=Object.freeze(Object.defineProperty({__proto__:null,landStand:Lt,landStandPass:rr},Symbol.toStringTag,{value:"Module"})),Jt=`// forest.rs occupation ByteTexture queries shared by every land stage (ForestField::occupation, ByteTexture::classes, occupation.rs tended_share).\r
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
`,Ht={name:"landUse",glsl:Jt,requires:[],inputs:["occupation"],uniforms:()=>({})},Yt=Object.freeze(Object.defineProperty({__proto__:null,landUse:Ht},Symbol.toStringTag,{value:"Module"})),Nt=`// Shared lattice noise of the physical land (land.rs quintic/gradient/noise/plane_noise/pattern/rotate, crate::forest::forest_hash).\r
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
`,Zt={name:"noise",glsl:Nt,requires:[],inputs:[],uniforms:()=>({uLoopZero:0})},Ut=Object.freeze(Object.defineProperty({__proto__:null,noise:Zt},Symbol.toStringTag,{value:"Module"})),Wt=`// occupation.rs (land-use paint from terrainMaterialOccupation.ts) and the occupation ByteTexture queries of forest.rs\r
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
`,Kt={name:"occupation",glsl:Wt,requires:["noise","landUse","paint","crops"],inputs:["occupation","landDetail"],uniforms:()=>({})},qt=Object.freeze(Object.defineProperty({__proto__:null,occupation:Kt},Symbol.toStringTag,{value:"Module"})),Vt=`// Word packing for the RGBA32UI pass intermediates. GLSL ES 3.00 has packHalf2x16 but no packUnorm4x8.\r
\r
uint pk4(vec4 v) {\r
  uvec4 b = uvec4(floor(clamp(v, 0.0, 1.0) * 255.0 + 0.5));\r
  return b.x | b.y << 8 | b.z << 16 | b.w << 24;\r
}\r
\r
vec4 upk4(uint w) {\r
  return vec4(uvec4(w, w >> 8, w >> 16, w >> 24) & 255u) / 255.0;\r
}\r
`,Xt={name:"pack",glsl:Vt,requires:[],inputs:[],uniforms:()=>({})},_t=Object.freeze(Object.defineProperty({__proto__:null,pack:Xt},Symbol.toStringTag,{value:"Module"})),$t=`// occupation.rs Paint as the forest stage reads it (guide, apply_albedo), and the paint-pass result.\r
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
`,eo={name:"paint",glsl:$t,requires:["noise"],inputs:[],uniforms:()=>({})},ro=Object.freeze(Object.defineProperty({__proto__:null,paint:eo},Symbol.toStringTag,{value:"Module"})),no=`// The packed LandPaint intermediate: two RGBA32UI words written by land-paint and read by land-cover (samplers uPaint0..1).\r
// Material height and snow are unchanged by paint and come from the LandGround words.\r
\r
void paintPack(LandPaint p, out uvec4 w0, out uvec4 w1) {\r
  Material m = p.material;\r
  w0 = uvec4(packHalf2x16(m.albedo.xy), packHalf2x16(vec2(m.albedo.z, m.normal.x)), packHalf2x16(vec2(m.normal.y, 0.0)), pk4(vec4(m.roughness, p.paint.opacity, p.paint.extraSnow, p.paint.orchard)));\r
  w1 = uvec4(packHalf2x16(p.paint.target.xy), packHalf2x16(vec2(p.paint.target.z, p.paint.on ? 1.0 : 0.0)), packHalf2x16(vec2(p.paint.heath, 0.0)), 0u);\r
}\r
`,ao={name:"paintPack",glsl:no,requires:["paint","land","pack"],inputs:[],uniforms:()=>({})},to=Object.freeze(Object.defineProperty({__proto__:null,paintPack:ao},Symbol.toStringTag,{value:"Module"})),oo=`// Reads the LandPaint words for land-cover (samplers uPaint0..1).\r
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
`,so={name:"paintRead",glsl:oo,requires:["paint","land","pack"],inputs:[],uniforms:()=>({})},io=Object.freeze(Object.defineProperty({__proto__:null,paintRead:so},Symbol.toStringTag,{value:"Module"})),lo=`// Painted map helpers shared by its passes: painted_map.rs pigments, water wash and crown laying, tree_brushes.rs brush choice\r
// (Flora::pick) and atlas sampling (Atlas::level / Atlas::sample). Rust's mix / mix_color are a + (b - a) t: prmix / rmix.\r
uniform vec3 uPaintGrass, uPaintMoss, uPaintDryGrass, uPaintStone, uPaintTown, uPaintSand, uPaintSeaDeep, uPaintSeaMiddle, uPaintSeaShallow;\r
uniform vec3 uPaintWaterLine, uPaintFieldInk, uPaintOrchard, uPaintWood, uPaintCrownInk, uPaintCrownMean;\r
uniform vec3 uPaintCrops[4];\r
uniform vec3 uPaintCrowns[4];\r
uniform vec4 uPaintShape; // grain, beach width, shelf width, crown spacing\r
uniform vec4 uPaintRows; // row spacing, sea lines, forest (0/1), summer\r
uniform vec4 uPaintFlora; // water visible in w\r
uniform vec4 uPaintMix; // vegetationMix.ts: the zone's first uPaintedFlora row, its woods' openness, deciduous trees shed their leaves (0/1)\r
uniform vec2 uPaintSeed; // u32 as two 16-bit halves\r
uniform bool uPaintModelledTrees;\r
uniform vec3 uPaintHerb; // the season's herb colour over its summer colour (climate.ts)\r
uniform vec3 uPaintAutumn[3]; // vegetationShade.ts PAINTED_AUTUMN: gold, rust, red\r
uniform vec3 uPaintSpring;\r
uniform vec2 uPaintSeasonTone; // vegetationSeasonTone: autumn turn, spring flush\r
uniform highp sampler2D uVegetationMasks; // vegetationAtlas.ts loadVegetationMasks('painted')\r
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
  float crown; // the family's crown diameter and height (m), vegetationAtlas.ts VEGETATION_DIMENSIONS\r
  float height;\r
  vec3 tint;\r
  bool sheds; // a deciduous specimen of a zone whose trees shed their leaves: out of season it shows its bare wood\r
  int hue;    // its autumn hue\r
};\r
\r
float paintFraction(uint bits, int shift) {\r
  return float((bits >> shift) & 255u) / 256.0;\r
}\r
\r
// vegetationMix.ts vegetationPick: the family of the zone's table row, its specimen, turn, tint and season. setting: 0 woods,\r
// 1 scrub, 2 marsh, 3 orchard, 4 hedge; a woods tree of needle share \`needle\` takes the zone's needle row (5).\r
Brush paintPick(int setting, float needle, uint hash) {\r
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
  vec4 data = texelFetch(uPaintedFlora, ivec2(0, PAINT_FAMILY_ROW + family), 0);\r
  vec4 tint = texelFetch(uPaintedFlora, ivec2(1, PAINT_FAMILY_ROW + family), 0);\r
  float angle = (paintFraction(more, 8) - 0.5) * 0.6;\r
  return Brush(int(data.x) + int(more % uint(data.y)), vec2(cos(angle), sin(angle)), (more & 65536u) != 0u, data.z, tint.w, tint.rgb, data.w > 0.0 && uPaintMix.z > 0.0, int(((more >> 20) & 255u) % 3u));\r
}\r
\r
// vegetationShade.ts vegetationRadius: a crown of the family's diameter, 80 % to 120 % by f.\r
float paintRadius(Brush brush, float f) {\r
  return 0.5 * brush.crown * (0.8 + 0.4 * f);\r
}\r
\r
// vegetationShade.ts vegetationCellSide: the world side of the specimen's mask cell for a crown radius.\r
float paintSide(Brush brush, float radius) {\r
  return 128.0 / 96.0 * max(brush.crown, brush.height) * 2.0 * radius / brush.crown;\r
}\r
\r
// The mask level whose cell fits the crown's pixel size.\r
int paintLevel(Brush brush, float radius, float fp) {\r
  return vegLevel(paintSide(brush, radius) / fp);\r
}\r
\r
// The top view's masks of a specimen at crown-local coordinates (crown radius 1), turned and mirrored like its 3D tree.\r
bool paintMasks(int level, Brush brush, vec2 local, float radius, out vec4 main, out vec4 detail) {\r
  vec2 turned = vec2(local.x * brush.turn.x + local.y * brush.turn.y, local.y * brush.turn.x - local.x * brush.turn.y) * radius / paintSide(brush, radius);\r
  return vegMasks(uVegetationMasks, level, brush.index, 0, 0.5 + (brush.mirror ? turned.yx : turned), main, detail);\r
}\r
\r
// The coverage a specimen keeps for its foliage share \`retained\` (vegShade's: foliage over wood over the bare crown's twigs).\r
float paintCoverage(vec4 main, vec4 detail, float retained) {\r
  float fc = main.b * retained, wood = detail.r + VEG_TWIGS * main.b * (1.0 - retained) * (1.0 - detail.r);\r
  return fc + wood * (1.0 - fc);\r
}\r
\r
vec3 paintCrown(int i) {\r
  return i == 0 ? uPaintCrowns[0] : i == 1 ? uPaintCrowns[1] : i == 2 ? uPaintCrowns[2] : uPaintCrowns[3];\r
}\r
\r
// The tree's leaf colour (vegetationShade.ts vegLeaf, as its 3D tree): the family tint varied by the look's crown pigment \`color\`,\r
// its autumn hue and spring green when it sheds its leaves.\r
vec3 paintLeafColor(Brush brush, int color) {\r
  return vegLeaf(brush.tint, paintCrown(color), uPaintCrownMean, brush.sheds, uPaintAutumn[brush.hue], uPaintSpring, uPaintSeasonTone.x, uPaintSeasonTone.y);\r
}\r
\r
// A specimen's pixel, premultiplied (vegShade, as its 3D tree): its foliage share by its leaf-fall draw against the foliage,\r
// the bare wood under it, the look's wood and half its crown ink, snow on the lit foliage.\r
vec4 paintCrownColour(Brush brush, int color, float retained, float snow, vec4 main, vec4 detail) {\r
  return vegShade(main, detail, paintLeafColor(brush, color), uPaintWood, uPaintCrownInk * 0.5, retained, snow, PAINT_SNOW);\r
}\r
\r
// A crown pixel (premultiplied) laid over a colour.\r
vec3 paintLay(vec3 color, vec4 crown, float opacity) {\r
  return prmix(color, crown.rgb / max(crown.a, 1e-4), crown.a * opacity);\r
}\r
`,co=`// The end of painted_map.rs Painter::sample (pass painted-compose): fresh water with the painted wash as its pigment\r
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
`,ho=`// Final tile pass "painted-compose": the painted land with its fresh water and sea, then the three ground planes.\r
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
`,fo=`// Tile pass "painted-cover": the pixel's occupation and stand cover and which of its 18 neighbouring tree stamps exist.\r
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
`,uo=`// painted_map.rs Painter::sample up to the trees (pass painted-ground): grass wash and strokes, rock, beach and holdings.\r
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
        Brush brush = paintPick(3, 0.0, seed);\r
        int level = paintLevel(brush, metres, fp);\r
        float retained = vegRetained(brush.sheds, paintFraction(seed, 24), uClimateSeason.y);\r
        vec4 main, detail;\r
        paintMasks(max(level - 1, 0), brush, local - PAINT_SHADE_SIDE, metres, main, detail);\r
        fill = prmix(fill, uPaintCrownInk, wash * PAINT_SHADOW * paintCoverage(main, detail, retained));\r
        if (paintMasks(level, brush, local, metres, main, detail)) fill = paintLay(fill, paintCrownColour(brush, int((seed >> 24) & 3u), retained, 0.0, main, detail), wash);\r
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
`,mo=`// Tile pass "painted-ground": Painter::sample up to the trees, into two RGBA32UI words.\r
// pground0: albedo r, g | albedo b, beach (halves) | surface height (f32) | gradient (halves). pground1: holding edge (f32, 1e9 none) | flags (1 outside, 2 sea) | snow (f32).\r
void main() {\r
  PaintedGround g = paintedGround(bakeWorld(), bakeFootprint());\r
  oPground0 = uvec4(packHalf2x16(g.albedo.rg), packHalf2x16(vec2(g.albedo.b, g.beach)), floatBitsToUint(g.height), packHalf2x16(g.gradient));\r
  oPground1 = uvec4(floatBitsToUint(g.edge), uint(g.outside) | uint(g.sea) << 1, floatBitsToUint(g.snow), 0u);\r
}\r
`,po=`// painted_map.rs Painter::trees, stamp, hedge and the beach after them, over two passes so neither program inlines everything\r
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
  vec4 crown[6];\r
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
    uint pick = hedge ? h : fhash(ivec3(cell, 1), paintSeed() + uPaintedStamps_brushSalt);\r
    Brush brush = paintPick(hedge ? 4 : cls == 3 || cls == 6 ? 1 : cls == 10 ? 2 : 0, env.z, pick);\r
    // Woods crowns at their family's real size (vegetationShade.ts vegetationRadius), as their 3D trees.\r
    float radius = hedge ? rmix(1.02, 1.55, f16) : paintRadius(brush, f16);\r
    vec2 p = (at - root) / radius;\r
    if (max(abs(p.x), abs(p.y)) > 1.8) continue;\r
    int level = paintLevel(brush, radius, fp);\r
    // Its foliage by its leaf-fall draw (vegRetained) against the season's broadleaf foliage, not the stand's needle-mixed one:\r
    // the brush already chose conifer or broadleaf, and the 3D tree (paintedTreesShader.ts) reads the same value and draw.\r
    float retained = vegRetained(brush.sheds, paintFraction(pick, 24), uClimateSeason.y);\r
    // The southeast shadow (one level coarser, offset away from the sun), then the crown: one mask call site.\r
    vec4 main = vec4(0.0), detail = vec4(0.0);\r
    bool hit = false;\r
    for (int j = 0; j < 2 + uLoopZero; j++) {\r
      hit = paintMasks(j == 0 ? max(level - 1, 0) : level, brush, j == 0 ? p - PAINT_SHADE_SIDE : p, radius, main, detail);\r
      if (j == 0) shadow = max(shadow, PAINT_SHADOW * paintCoverage(main, detail, retained));\r
    }\r
    if (!hit) continue;\r
    // Snow loads the crowns by the calendar's crown snow, on their lit foliage (vegShade).\r
    vec4 c = paintCrownColour(brush, int((h >> 21) & 3u), retained, 0.75 * snow * uClimateWorld.x, main, detail);\r
    if (c.a <= 0.0) continue;\r
    int slot = count;\r
    if (count == 6) {\r
      slot = 0;\r
      for (int j = 1; j < 6 + uLoopZero; j++)\r
        if (north[j] < north[slot]) slot = j;\r
      if (north[slot] >= root.y) continue;\r
    } else count++;\r
    north[slot] = root.y;\r
    crown[slot] = c;\r
    bumps[slot] = radius * (0.9 + c.a) * c.a;\r
  }\r
  float detail = 1.0 - coarse;\r
  paintLayerMix(layer, uPaintCrownInk, shadow * detail);\r
  // Lay north to south: pick the northernmost remaining layer each time.\r
  for (int i = 0; i < 6 + uLoopZero; i++) {\r
    if (i >= count) break;\r
    int next = 0;\r
    for (int j = 1; j < 6 + uLoopZero; j++)\r
      if (j < count && north[j] < north[next]) next = j;\r
    // Painter::crown: the shaded and inked crown (paintLay as a layer).\r
    vec4 c = crown[next];\r
    paintLayerMix(layer, c.rgb / max(c.a, 1e-4) + mottle * 0.026, c.a * detail);\r
    m.canopy = max(m.canopy, c.a * detail);\r
    bump = max(bump, bumps[next]);\r
    north[next] = 1e30;\r
  }\r
  bump *= detail;\r
}\r
`,wo=`// Tile pass "painted-trees": the stand tint and the beach in the water site words (waterSitePack), so the shared water-river /\r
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
`;function nr(e){const r=e.recipe.paintedMap,n={schemaVersion:e.recipe.schemaVersion,kind:"physical",seed:r.seed,climate:r.climate,water:{...r.water,waves:0,seaInMaterial:!1},...r.terrain&&{terrain:r.terrain},painted:r,params:e.recipe.params};return{...e,recipe:n}}const go=2*Math.PI;let vo;const ko={name:"paintedCommon",glsl:ke.declarations+ve.declarations+Sr+lo,requires:["noise","climate"],inputs:["occupation","landDetail"],uniforms:e=>{const{recipe:r,modelledTrees:n}=e,{paint:a,water:o,seed:t,climate:c}=r.painted,i=yr(e),s=Cr(r.terrain?.kind==="surface"?r.terrain.zone:void 0,c.temperature,c.rainfall),l=[0,1,2].map(h=>a.crowns.reduce((f,u)=>f+u[h],0)/4);return{uPaintGrass:a.grass,uPaintMoss:a.moss,uPaintDryGrass:a.dryGrass,uPaintStone:a.stone,uPaintTown:a.town,uPaintSand:a.sand,uPaintSeaDeep:a.seaDeep,uPaintSeaMiddle:a.seaMiddle,uPaintSeaShallow:a.seaShallow,uPaintWaterLine:a.waterLine,uPaintFieldInk:a.fieldInk,uPaintOrchard:a.orchard,uPaintWood:a.wood,uPaintCrownInk:a.crownInk,uPaintCrownMean:l,uPaintCrops:a.crops.flat(),uPaintCrowns:a.crowns.flat(),uPaintShape:[a.grain,a.beachWidth,a.shelfWidth,a.crownSpacing],uPaintRows:[a.rowSpacing,o.visible?o.waves:0,+r.painted.forest,(1-Math.cos(c.date*go))*.5],uPaintFlora:[0,0,0,+o.visible],uPaintMix:zr(s),uPaintSeed:[t>>>0&65535,t>>>0>>>16],uPaintModelledTrees:+!!n,uPaintHerb:Dr(i.herb.map((h,f)=>h/i.summerHerb[f])),uPaintAutumn:[...Ar],uPaintSpring:[...Mr],uPaintSeasonTone:Er(c.date),...ke.uniforms(r.params),...ve.uniforms(r.params)}},textures:()=>vo??=[xr("uVegetationMasks","painted"),br()]},xo=()=>({}),bo={name:"paintedGround",glsl:xe.declarations+uo,requires:["paintedCommon","landUse","forestCommon","crops","snow"],inputs:["height","coast"],uniforms:({recipe:e})=>xe.uniforms(e.params)},yo={name:"paintedTrees",glsl:be.declarations+po,requires:["paintedCommon","landUse","stand","relief","rivers","waterSite"],inputs:["forest"],uniforms:({recipe:e})=>be.uniforms(e.params)},Co={name:"paintedCompose",glsl:co,requires:["paintedCommon","waterCompose"],inputs:["height","coast"],uniforms:xo},N={ground:mo,cover:fo,trees:wo,compose:ho},Mo=Object.freeze(Object.defineProperty({__proto__:null,PAINTED_PASS_MAINS:N,paintedCommon:ko,paintedCompose:Co,paintedContext:nr,paintedGround:bo,paintedTrees:yo},Symbol.toStringTag,{value:"Module"})),Ao="data:image/png;base64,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";let Eo;function Do(){return Eo??=Promise.resolve().then(()=>Fe("uPaintedAtlas",Ao,4))}const zo=Object.freeze(Object.defineProperty({__proto__:null,loadPaintedAtlas:Do},Symbol.toStringTag,{value:"Module"})),So="data:image/png;base64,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",Bo=Br,Io=.92;let Po;function Fo(){return Po??=Fe("uPaperBrushes",So,8)}const Ro=Object.freeze(Object.defineProperty({__proto__:null,PAPER_BRUSH_FAMILIES:Ir,PAPER_BRUSH_ROWS:Bo,PAPER_BRUSH_SPAN:Io,paperBrushAtlas:Fo},Symbol.toStringTag,{value:"Module"})),Go=`// variants/multiscale.rs brush(): the seeded brush silhouette (coverage) and luminance (ink) of a crown candidate. With the\r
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
`,To={name:"physicalBrushCrown",glsl:Go,requires:["noise"],inputs:[],uniforms:({recipe:e})=>({uBrushCrowns:e.appearance?.kind==="multiscale"&&e.appearance.brushes?1:0})},Oo=Object.freeze(Object.defineProperty({__proto__:null,physicalBrushCrown:To},Symbol.toStringTag,{value:"Module"})),Qo=`// physical.rs: the appearance finish_land of Neural (with neural::blend_forest) and brushed Multiscale, between\r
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
`,Lo=`// Tile pass "land-cover" of the Physical looks: land.rs forest and zone finish into the water-site layout, as cover0..1 for land-finish.\r
void main() {\r
  ivec2 pixel = bakePixel();\r
  LandGround g = landUnpack(pixel);\r
  LandResult r = landForest(bakeWorld(), g, paintUnpack(pixel, g));\r
  waterSitePack(r.site, r.material, oCover0, oCover1);\r
}\r
`,jo=`// Tile pass "land-finish": the appearance finish over the land-cover words (cover0..1), written as the water-site words (oWater0..1).\r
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
`,ar=jo,tr=Lo,Jo={name:"landFinish",glsl:Qo,requires:["noise","climate","relief","landUse","stand","regional","land","physicalLook","physicalLookFinish","pack","landRead","paintRead","paint","waterSite"],inputs:["forest","occupation"],uniforms:()=>({})},Ho=Object.freeze(Object.defineProperty({__proto__:null,landCoverWordsPass:tr,landFinish:Jo,landFinishPass:ar},Symbol.toStringTag,{value:"Module"})),Yo=`// diagnostic.rs: the Diagnostic look colours (land-env) and its water finish (for C's water compose).\r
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
`,No=`// The Neural and brushed Multiscale finishes (neural.rs finish_land / blend_forest, multiscale.rs finish_brushes). Not yet in a pass: land-cover is at its size budget, so they need a land-finish pass (B-report.md).\r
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
`,Zo=`// variants/mod.rs Appearance of the Physical recipe as uniforms: one pass graph serves Satellite and its looks, and a look\r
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
`,Uo=["substrate","moisture","vegetation","snow"],Wo={diagnostic:1,neural:2,multiscale:3},Ko={name:"physicalLook",glsl:Zo,requires:["noise","climate","land"],inputs:[],uniforms(e){const r=e.recipe.appearance;return{uPhysicalLookKind:r&&r.kind!=="paperWash"?Wo[r.kind]:0,uPhysicalLookChannel:r?.kind==="diagnostic"?Uo.indexOf(r.channel):0,uPhysicalLookBrushes:r?.kind==="multiscale"&&r.brushes?1:0}}},qo={name:"physicalLookDiagnostic",glsl:Yo,requires:["physicalLook","land"],inputs:[],uniforms:()=>({})},Vo={name:"physicalLookFinish",glsl:No,requires:["physicalLook","noise","landUse"],inputs:[],uniforms:()=>({})},Xo=Object.freeze(Object.defineProperty({__proto__:null,physicalLook:Ko,physicalLookDiagnostic:qo,physicalLookFinish:Vo},Symbol.toStringTag,{value:"Module"})),_o=`// forest.rs crown pigments shared by the paint pass (apply_regional_forest) and the forest pass.\r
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
`,$o={name:"regional",glsl:_o,requires:["noise","climate"],inputs:[],uniforms:()=>({})},es=Object.freeze(Object.defineProperty({__proto__:null,regional:$o},Symbol.toStringTag,{value:"Module"})),rs=`// relief.rs surfaces on A's HeightPyramid accessors (mHeightSurface = sample_level), the LandTile height taps,\r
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
`,ns={name:"relief",glsl:rs,requires:[],inputs:["height","coast","lakeCoverage"],uniforms:e=>({uReliefInland:e.recipe.water.visible&&e.recipe.water.lakes?1:0})},as=Object.freeze(Object.defineProperty({__proto__:null,relief:ns},Symbol.toStringTag,{value:"Module"})),P=12;function ts(e,r){const n=e.length/9,a=new Float32Array(n*P);for(let i=0;i<n;i++)for(let s=0;s<9;s++)a[i*P+s]=e[i*9+s];const o=new Float64Array(n+1),t=(i,s,l)=>{for(;i<s;){const h=i+s>>>1;o[h]<l?i=h+1:s=h}return i},c=i=>{const s=e[9*i+8];return s<0||s>=.5?0:e[9*i+6]>.1?1:2};for(let i=0;i<n;){let s=i+1;for(;s<n&&c(i)!==0&&c(i)===c(s)&&e[9*(s-1)+2]===e[9*s]&&e[9*(s-1)+3]===e[9*s+1];)s++;o[i]=0;for(let l=i;l<s;l++){const h=9*l;a[l*P+11]=o[l],o[l+1]=o[l]+Math.hypot(e[h+2]-e[h],e[h+3]-e[h+1])}for(let l=i+1;l<s;l++){const h=9*l,f=Math.max(3,e[h+4]);let u=l-1,w=l+1;u>i&&o[l]-o[u]<f&&(u=Math.max(i,t(i,u,o[l]-f)-1)),w<s&&o[w]-o[l]<f&&(w=t(w,s,o[l]+f));const g=9*(w-1)+2,v=e[h]-e[9*u],m=e[h+1]-e[9*u+1],E=e[g]-e[h],F=e[g+1]-e[h+1],p=Math.hypot(v,m),x=Math.hypot(E,F),D=Math.min(1,Math.max(-1,4*f*(v*F-m*E)/Math.max(.001,p*x*Math.hypot(v+E,m+F))));a[(l-1)*P+10]=a[l*P+9]=D}i=s}return a}const os=`// water/river.rs RiverTile::channel and Capsule::optics over the candidates of waterRivers.glsl.\r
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
`,ss=`// water/river.rs RiverTile::mouth and Capsule::plume over the candidates of waterRivers.glsl.\r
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
`,is=`// River capsules: water/river.rs RiverTile over world-wide packed capsules (rivers.ts builds the textures).\r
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
`,Z=128,Q=.5,ls=9,fe=512,U=2048,or=8192,sr=64,ir=512,cs=256,Ae=e=>Math.min(6*e,Math.max(1.5*e,7));function lr({x:e,y:r,rivers:n,estuaries:a,regime:o,cave:t}){const c=new Float32Array((n?.length??0)+(a?.length??0));if(n&&c.set(n),!o)for(let h=0;h<(n?.length??0);h+=ls)c.set([1,1,0],h+6);a&&c.set(a,n?.length??0);const i=ts(c),s=[];for(let h=0;h<i.length;h+=P){const f=i.subarray(h,h+P);!f.every(Number.isFinite)||Math.max(f[4],f[5])<=0||(t&&f[8]>=0&&(f[6]=1),f[0]+=e,f[1]+=r,f[2]+=e,f[3]+=r,s.push(h))}const l=new Float32Array(s.length*P);return s.forEach((h,f)=>l.set(i.subarray(h,h+P),f*P)),l}const S=P;function cr(e,r,n,a,o,t){const c=o-n,i=t-a,s=Math.min(1,Math.max(0,((e-n)*c+(r-a)*i)/Math.max(c*c+i*i,1e-12)));return Math.hypot(e-n-c*s,r-a-i*s)}function dr(e,r,n){const a=e.length/S,o=[],t=(s,l)=>e[s*S+l],c=(s,l)=>t(s,2)===t(l,0)&&t(s,3)===t(l,1)&&t(s,6)===t(l,6)&&t(s,7)===t(l,7)&&t(s,8)===t(l,8),i=(s,l)=>{const h=t(s,0),f=t(s,1),u=t(l,2),w=t(l,3);if(Math.hypot(u-h,w-f)>n)return!1;let g=0;for(let m=s;m<=l;m++)g+=Math.hypot(t(m,2)-t(m,0),t(m,3)-t(m,1));let v=0;for(let m=s;m<l;m++){if(v+=Math.hypot(t(m,2)-t(m,0),t(m,3)-t(m,1)),cr(t(m,2),t(m,3),h,f,u,w)>r)return!1;const E=t(s,4)+(t(l,5)-t(s,4))*(v/Math.max(g,1e-9));if(Math.abs(E-t(m,5))>2*r||Math.abs(E-t(m+1,4))>2*r)return!1}return!0};for(let s=0;s<a;){let l=s;if(t(s,8)>=0)for(;l+1<a&&l+1-s<cs&&c(l,l+1)&&i(s,l+1);)l++;const h=Array.from(e.subarray(s*S,s*S+S));l>s&&(h[2]=t(l,2),h[3]=t(l,3),h[5]=t(l,5),h[10]=t(l,10)),o.push(...h),s=l+1}return new Float32Array(o)}function ds(e,r,n,a){const o=.5*Math.max(e[r+4],e[r+5],0),t=e[r+8];return t<-1.5?o+n:t<0?Math.SQRT2*(o+n):a?Math.max(o,1.6*n)+Ae(n)*1.25+n:o+Ae(n)*1.25+n}function hr(e){const r=e.visible?lr(e):new Float32Array,n=[e.x,e.y],a={origin:n,levels:0,levelCapsules:[],capsules:new Float32Array(4),capsuleRows:1,index:new Uint32Array(1),indexRows:1,stats:{levels:0,capsules:0,maxCandidates:0,truncatedCells:0,truncatedByLevel:[]}};if(!r.length)return a;const o=Math.max(1,Math.ceil(Math.log2(Math.max(e.width/64,Q)/Q))+1),t=[],c=[];let i=0;for(let f=0;f<o;f++){const u=Q*2**f,w=dr(r,.25*u,Math.max(sr,8*u,e.width/ir)),g=t[f-1];g&&w.length>.75*g.length?(t.push(g),c.push(c[f-1])):(t.push(w),c.push(i),i+=w.length/S)}const s=Math.ceil(i/fe),l=new Float32Array(s*fe*S);t.forEach((f,u)=>l.set(f,c[u]*S));const h=t.map((f,u)=>[c[u],c[u]+f.length/S]);for(const f of[1,2,4,8]){const u=hs(e,t,c,i,f);if(u)return{origin:n,levels:o,levelCapsules:h,capsules:l,capsuleRows:s,...u}}throw new Error(`River index exceeds ${or} rows of ${U} words`)}function hs(e,r,n,a,o){const t=[e.x,e.y],c=r.length,i=r.map((b,y)=>{const M=Math.max(sr,o*Q*2**y,e.width/ir);return{cell:M,n:Math.max(1,Math.ceil(e.width/M))}}),s=[],l=[],h=[];let f=0,u=0;const w=[],g=3*c;let v=0;for(const{n:b}of i)v+=b*b+1;const m=g+v,E=new DataView(new ArrayBuffer(4));for(let b=0;b<c;b++){const y=r[b],{n:M,cell:T}=i[b],gr=Q*2**b*1.01,W=new Map;for(let C=0;C<y.length;C+=S){const B=ds(y,C,gr,!!e.screenWidth),H=Math.max(0,Math.floor((Math.min(y[C],y[C+2])-B-t[0])/T)),te=Math.min(M-1,Math.floor((Math.max(y[C],y[C+2])+B-t[0])/T)),I=Math.max(0,Math.floor((Math.min(y[C+1],y[C+3])-B-t[1])/T)),z=Math.min(M-1,Math.floor((Math.max(y[C+1],y[C+3])+B-t[1])/T));for(let Y=I;Y<=z;Y++)for(let oe=H;oe<=te;oe++){const we=Y*M+oe,ge=W.get(we);ge?ge.push(C/S):W.set(we,[C/S])}}let pe=0;for(const C of W.values())pe+=Math.min(Z,C.length);if(m+h.length+pe>or*U)return;w.push(0),E.setFloat32(0,T,!0),s.push(m,M,E.getUint32(0,!0));const ae=new Array(M*M+1);for(let C=0;C<M*M;C++){ae[C]=m+h.length;let B=W.get(C);if(B){if(B.length>Z){const H=t[0]+(C%M+.5)*T,te=t[1]+(Math.floor(C/M)+.5)*T;B=B.map(I=>{const z=I*S,Y=.5*Math.max(y[z+4],y[z+5]);return{id:I,distance:cr(H,te,y[z],y[z+1],y[z+2],y[z+3])-Y}}).sort((I,z)=>I.distance-z.distance||I.id-z.id).slice(0,Z).map(I=>I.id).sort((I,z)=>I-z),u++,w[b]++}f=Math.max(f,B.length);for(const H of B)h.push(n[b]+H)}}ae[M*M]=m+h.length,l.push(ae)}let F=g;for(let b=0;b<c;b++)s[3*b]=F,F+=l[b].length;const p=m+h.length,x=Math.ceil(p/U),D=new Uint32Array(x*U);D.set(s,0);let R=g;for(const b of l)D.set(b,R),R+=b.length;D.set(h,m);const G={levels:c,capsules:a,maxCandidates:f,truncatedCells:u,truncatedByLevel:w};return u&&fr(G),{index:D,indexRows:x,stats:G}}function fr(e){const r=e.truncatedByLevel.flatMap((n,a)=>n?[`${Q*2**a} m/px: ${n}`]:[]);performance.mark("ground-rivers:truncated",{detail:e}),console.warn(`Ground rivers: ${e.truncatedCells} index cells exceed ${Z} capsules and keep their nearest (${r.join(", ")})`)}let X;function ue(e){const{rivers:r,estuaries:n,riverRegime:a,waterGeometryKey:o}=e.configuration,t=e.recipe.water,c=t.visible&&!!t.riverWidth&&t.riverWidth!=="physical",i=t.look?.kind==="cave",s=JSON.stringify([o,a,t.visible,c,i,r?.length??0,n?.length??0]),l=e.source.height;return(X?.key!==s||X.height!==l)&&(X={key:s,height:l,pack:hr({x:l.x,y:l.y,width:l.width,rivers:r,estuaries:n,regime:a,visible:t.visible,screenWidth:c,cave:i})}),X.pack}const fs={name:"rivers",glsl:is,requires:["noise"],inputs:[],uniforms:e=>{const r=ue(e);return{uRiverGrid:[r.origin[0],r.origin[1],r.levels,0]}},textures:e=>{const r=ue(e);return[{name:"uRiverCapsules",width:r.levels?fe*3:1,height:r.capsuleRows,format:"rgba32f",data:r.capsules,filter:"nearest"},{name:"uRiverIndex",width:r.levels?U:1,height:r.indexRows,format:"r32ui",data:r.index,filter:"nearest"}]}},us={name:"riverChannel",glsl:os,requires:["rivers","riverState","waterLook","waterLookWidth"],inputs:[],uniforms:()=>({})},ms={name:"riverMouth",glsl:ss,requires:["rivers"],inputs:[],uniforms:()=>({})},ps=Object.freeze(Object.defineProperty({__proto__:null,RIVER_CANDIDATES:Z,RIVER_FP0:Q,packRivers:hr,reportTruncation:fr,riverChannelModule:us,riverMouthModule:ms,riverPack:ue,riverRecords:lr,riversModule:fs,simplifyRecords:dr},Symbol.toStringTag,{value:"Module"})),ws=`// The packed CrownShade: two RGBA32UI words written by land-crown-shade and read by land-cover (samplers uShade0..1).\r
\r
void shadePack(CrownShade c, out uvec4 w0, out uvec4 w1) {\r
  w0 = uvec4(pk4(vec4(c.shown, c.nearFade, c.crownLeaf, c.has ? 1.0 : 0.0)), packHalf2x16(c.color.xy), packHalf2x16(vec2(c.color.z, 0.0)), packHalf2x16(c.slope));\r
  w1 = uvec4(floatBitsToUint(c.top), 0u, 0u, 0u);\r
}\r
`,gs={name:"shadePack",glsl:ws,requires:["forestCommon","pack"],inputs:[],uniforms:()=>({})},vs=Object.freeze(Object.defineProperty({__proto__:null,shadePack:gs},Symbol.toStringTag,{value:"Module"})),ks=`// crownShadeAt for land-cover: the shaded crown of this pixel from the land-crown-shade words (samplers uShade0..1).\r
// Where the crown passes were skipped (footprint >= CROWN_FOOTPRINT_LIMIT) crownVis is 0 for every stand and this is never called.\r
\r
CrownShade crownShadeAt() {\r
  ivec2 pixel = bakePixel();\r
  uvec4 w0 = texelFetch(uShade0, pixel, 0), w1 = texelFetch(uShade1, pixel, 0);\r
  vec4 a = upk4(w0.x);\r
  return CrownShade(a.w > 0.5, a.x, a.y, a.z, vec3(unpackHalf2x16(w0.y), unpackHalf2x16(w0.z).x), unpackHalf2x16(w0.w), uintBitsToFloat(w1.x));\r
}\r
`,xs={name:"shadeRead",glsl:ks,requires:["forestTypes","pack"],inputs:[],uniforms:()=>({})},bs=Object.freeze(Object.defineProperty({__proto__:null,shadeRead:xs},Symbol.toStringTag,{value:"Module"})),ys=`// The packed LandSiteSub intermediate: four RGBA32UI words written by land-site and read by land-ground (samplers uSite0..3).\r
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
`,Cs={name:"sitePack",glsl:ys,requires:["land","pack"],inputs:[],uniforms:()=>({})},Ms=Object.freeze(Object.defineProperty({__proto__:null,sitePack:Cs},Symbol.toStringTag,{value:"Module"})),As=`// Reads the LandSiteSub words for land-ground (samplers uSite0..3).\r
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
`,Es={name:"siteRead",glsl:As,requires:["land","pack"],inputs:[],uniforms:()=>({})},Ds=Object.freeze(Object.defineProperty({__proto__:null,siteRead:Es},Symbol.toStringTag,{value:"Module"})),zs=`// snow.rs: land snow accumulation, melt, drifts and ledge snow.\r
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
`,Ss={name:"snow",glsl:zs,requires:["noise","relief"],inputs:[],uniforms:()=>({})},Bs=Object.freeze(Object.defineProperty({__proto__:null,snow:Ss},Symbol.toStringTag,{value:"Module"})),Is=`// forest.rs stand queries shared by the ground stage and the forest stage (ForestField::stand, ForestTile::environment, bank_ribbon).\r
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
`,Ps={name:"stand",glsl:Is,requires:["noise","climate","forestTypes"],inputs:["forest","bank"],uniforms:()=>({})},Fs=Object.freeze(Object.defineProperty({__proto__:null,stand:Ps},Symbol.toStringTag,{value:"Module"})),Rs=`// The packed ForestStand: three RGBA32UI words written by land-stand and read by land-cover (samplers uStand0..2).\r
// The stand height, needle shares and blend weights stay exact f32 (land-cover rebuilds radius, reveal and litter from them);\r
// the two colours and the zone weights are halves, which keeps the pass at three targets.\r
\r
void standPack(ForestStand s, out uvec4 w0, out uvec4 w1, out uvec4 w2) {\r
  w0 = floatBitsToUint(vec4(s.height, s.needle, s.localNeedle, s.canopy));\r
  w1 = floatBitsToUint(vec4(s.meanCover, s.meanCanopy, s.meanHeight, s.snowMean));\r
  w2 = uvec4(packHalf2x16(s.albedo.xy), packHalf2x16(vec2(s.albedo.z, s.post.x)), packHalf2x16(s.meanColor.xy), packHalf2x16(vec2(s.meanColor.z, s.post.y)));\r
}\r
`,Gs={name:"standPack",glsl:Rs,requires:["forestTypes"],inputs:[],uniforms:()=>({})},Ts=Object.freeze(Object.defineProperty({__proto__:null,standPack:Gs},Symbol.toStringTag,{value:"Module"})),Os=`// Reads the ForestStand words for land-cover (samplers uStand0..2, layout in standPack.glsl).\r
\r
ForestStand standUnpack(ivec2 pixel) {\r
  vec4 a = uintBitsToFloat(texelFetch(uStand0, pixel, 0)), b = uintBitsToFloat(texelFetch(uStand1, pixel, 0));\r
  uvec4 c = texelFetch(uStand2, pixel, 0);\r
  vec2 ab = unpackHalf2x16(c.y), mb = unpackHalf2x16(c.w);\r
  return ForestStand(vec3(unpackHalf2x16(c.x), ab.x), a.w, vec3(unpackHalf2x16(c.z), mb.x), b.x, a.x, a.y, a.z, b.y, b.z, b.w, vec2(ab.y, mb.y));\r
}\r
`,Qs={name:"standRead",glsl:Os,requires:["forestTypes"],inputs:[],uniforms:()=>({})},Ls=Object.freeze(Object.defineProperty({__proto__:null,standRead:Qs},Symbol.toStringTag,{value:"Module"})),js=`// View-independent land fields, baked once per world revision by the "world" pass (world.pass.glsl) and sampled by the tile passes.\r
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
`,Js=`// Pass "world": one texel per world-grid cell (bakeWorld() = texel centre, bakeFootprint() = texel size), half floats packed\r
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
`,ur=Js,mr=48,pr=2048,Hs={name:"world",glsl:js,requires:[],inputs:["height"],uniforms:()=>({})},Ys=Object.freeze(Object.defineProperty({__proto__:null,WORLD_MAX_SIDE:pr,WORLD_TEXEL_METRES:mr,world:Hs,worldPass:ur},Symbol.toStringTag,{value:"Module"})),Ns=e=>!!e&&typeof e=="object"&&typeof e.name=="string"&&typeof e.glsl=="string"&&Array.isArray(e.requires);function Zs(){const e=new Map;for(const[r,n]of Object.entries(Object.assign({"./modules/cavern/cavern.ts":mn,"./modules/cavern/vault.ts":sn,"./modules/climate.ts":Lr,"./modules/crops.ts":Xn,"./modules/crownCells.ts":ra,"./modules/crownHit.ts":ta,"./modules/crownPack.ts":ia,"./modules/crownRead.ts":da,"./modules/crownShade.ts":ma,"./modules/crownStyle.ts":Ca,"./modules/crowns.ts":Da,"./modules/envPack.ts":Ba,"./modules/envRead.ts":Fa,"./modules/flat/flat.ts":Oa,"./modules/forest.ts":ja,"./modules/forestCommon.ts":Ya,"./modules/forestTypes.ts":Ua,"./modules/holdingPack.ts":qa,"./modules/holdingRead.ts":_a,"./modules/illustration/illustration.ts":nt,"./modules/land.ts":ot,"./modules/landCover.ts":dt,"./modules/landEnv.ts":mt,"./modules/landGround.ts":vt,"./modules/landHolding.ts":yt,"./modules/landPack.ts":At,"./modules/landPaint.ts":St,"./modules/landRead.ts":Pt,"./modules/landSite.ts":Tt,"./modules/landStand.ts":jt,"./modules/landUse.ts":Yt,"./modules/noise.ts":Ut,"./modules/occupation.ts":qt,"./modules/pack.ts":_t,"./modules/paint.ts":ro,"./modules/paintPack.ts":to,"./modules/paintRead.ts":io,"./modules/painted/painted.params.ts":Qr,"./modules/painted/painted.ts":Mo,"./modules/painted/paintedAtlas.ts":zo,"./modules/painted/paintedPlacement.ts":Or,"./modules/paper/paper.params.ts":Tr,"./modules/paper/paper.ts":Gr,"./modules/paper/paperBrushes.ts":Ro,"./modules/physical/brushCrown.ts":Oo,"./modules/physical/landFinish.ts":Ho,"./modules/physical/look.ts":Xo,"./modules/physical/waterLook.ts":En,"./modules/regional.ts":es,"./modules/relief.ts":as,"./modules/rivers.ts":ps,"./modules/shadePack.ts":vs,"./modules/shadeRead.ts":bs,"./modules/sitePack.ts":Ms,"./modules/siteRead.ts":Ds,"./modules/snow.ts":Bs,"./modules/stand.ts":Fs,"./modules/standPack.ts":Ts,"./modules/standRead.ts":Ls,"./modules/vegetationAtlas.ts":Rr,"./modules/vegetationMix.ts":Fr,"./modules/vegetationShade.ts":Pr,"./modules/water.ts":Kn,"./modules/world.ts":Ys})))for(const a of Object.values(n)){if(!Ns(a))continue;const o=e.get(a.name);if(o&&o!==a)throw new Error(`Ground module '${a.name}' is defined twice (${r})`);e.set(a.name,a)}return e}const L=Zs(),Us=ne({look:"none"}),ie=e=>Us.find(r=>r.name===e),Ws={name:"cavern",registry:L,matches:e=>Te(e),context:e=>Qe(e),passes:[{name:"cavern-wall",kind:"tile",modules:["cavernWall"],main:j.wall,outputs:k("cavern",2)},{name:"cavern-ground",kind:"tile",modules:["cavernFloor"],main:j.ground,reads:["cavern0","cavern1"],outputs:k("cavernGround",1)},{name:"cavern-floor",kind:"tile",modules:["cavernFloor"],main:j.floor,reads:["cavern0","cavern1","cavernGround0"],outputs:[...re]},{name:"cavern-rock",kind:"tile",modules:["cavernRock"],main:j.rock,reads:["cavern0","cavern1"],outputs:k("cavernRock",1)},ie("water-river"),ie("water-fresh"),ie("water-ice"),{name:"cavern-compose",kind:"tile",modules:["cavernCompose"],main:j.compose,reads:["cavern0","water0","water1","fresh0","fresh1","fresh2","ice0","cavernRock0"]}]},Ks=Object.freeze(Object.defineProperty({__proto__:null,CAVERN_FAMILY:Ws},Symbol.toStringTag,{value:"Module"})),qs={name:"flat",registry:L,matches:e=>e.kind==="flat",passes:[{name:"flat",kind:"tile",modules:["flatPlanes"],main:We}]},Vs=Object.freeze(Object.defineProperty({__proto__:null,FLAT_FAMILY:qs},Symbol.toStringTag,{value:"Module"})),Xs={name:"illustration",registry:L,matches:e=>e.kind==="illustration",passes:[{name:"illustration-wash",kind:"tile",modules:["illustrationWash"],main:Ke}]},_s=Object.freeze(Object.defineProperty({__proto__:null,ILLUSTRATION_FAMILY:Xs},Symbol.toStringTag,{value:"Module"})),$s=ne({look:"read"}),_=e=>$s.find(r=>r.name===e),ei=e=>Math.max(.86*Math.max(e.paintedMap.paint.crownSpacing,e.paintedMap.paint.rowSpacing),3),ri={name:"painted-map",registry:L,matches:e=>e.kind==="paintedMap",context:e=>nr(e),passes:[{name:"painted-ground",kind:"tile",modules:["paintedGround"],main:N.ground,outputs:k("pground",2)},{name:"painted-cover",kind:"tile",modules:["paintedTrees"],main:N.cover,outputs:k("pcover",1),reads:["pground0","pground1"]},{name:"painted-trees",kind:"tile",modules:["paintedTrees"],main:N.trees,outputs:[...k("water",2),...k("pcrown",1)],reads:["pground0","pground1","pcover0"]},_("water-river"),_("water-fresh"),_("water-look"),_("water-ice"),{name:"painted-compose",kind:"tile",modules:["waterLookNone","paintedCompose"],main:N.compose,reads:["water0","water1","fresh0","fresh1","fresh2","ice0","pcrown0"]}]},ni=Object.freeze(Object.defineProperty({__proto__:null,PAINTED_MAP_FAMILY:ri,paintedCrownFootprint:ei},Symbol.toStringTag,{value:"Module"})),ai=k("paper",2),Ee=e=>(r,n)=>r.recipe.kind!=="paper"||jr(r)!==e||n>=(e===1?Jr:Hr),ti={name:"paper",registry:L,matches:e=>e.kind==="paper",passes:[{name:"paper-ground",kind:"tile",modules:["paperGround"],main:K.ground,outputs:ai},{name:"paper-marks",kind:"tile",modules:["paperMarks"],main:K.marks,reads:["paper0","paper1"],outputs:k("paperMarks",1),skip:Ee(1)},{name:"paper-scallops",kind:"tile",modules:["paperScallops"],main:K.scallops,reads:["paper0","paper1"],outputs:k("paperScallops",1),skip:Ee(2)},{name:"paper-finish",kind:"tile",modules:["paperFinish"],main:K.finish,reads:["paper0","paper1","paperMarks0","paperScallops0"]}]},oi=Object.freeze(Object.defineProperty({__proto__:null,PAPER_FAMILY:ti},Symbol.toStringTag,{value:"Module"})),si=`// Main of the Physical "land-cover" pass: land.rs forest and zone finish from the LandGround and LandPaint words, then the\r
// land material and the LandSite fields water reads, packed for C's water passes (water-compose writes the planes).\r
void main() {\r
  ivec2 pixel = bakePixel();\r
  LandGround g = landUnpack(pixel);\r
  LandResult r = landForest(bakeWorld(), g, paintUnpack(pixel, g));\r
  waterSitePack(r.site, r.material, oWater0, oWater1);\r
}\r
`,le=[{name:"world0",format:"rgba32ui"},{name:"world1",format:"rg32ui"}],ce=k("site",4),O=k("land",4),De=k("env",2),ze=k("holding",1),$=k("paint",2),Se=k("crown",2),Be=k("shade",2),Ie=k("stand",3),ii=e=>e.recipe.kind==="physical"&&(e.recipe.forest?.crowns===!1||e.recipe.appearance?.kind==="diagnostic"),de=(e,r)=>e.modelledTrees===!0||r>=Ue||e.recipe.kind==="physical"&&(e.recipe.forest?.crowns===!1||e.recipe.appearance?.kind==="diagnostic");function me({crownStyle:e,crownShadeStyle:r,finish:n,look:a}){const o=k("cover",2),t=[...A(O),...A($),...A(Be),...A(Ie)];return[{name:"world",kind:"world",modules:["world","noise","climate"],main:ur,outputs:le,metres:mr,maxSide:pr},{name:"land-site",kind:"tile",modules:["landSite"],main:er,outputs:ce,reads:A(le)},{name:"land-env",kind:"tile",modules:["landEnv"],main:Ve,outputs:De,reads:[...A(ce),...A(le)]},{name:"land-ground",kind:"tile",modules:["landGround"],main:Xe,outputs:O,reads:[...A(ce),...A(De)]},{name:"land-holding",kind:"tile",modules:["landHolding"],main:_e,outputs:ze,reads:A(O),skip:c=>!c.source.landDetail},{name:"land-paint",kind:"tile",modules:["landPaint"],main:$e,outputs:$,reads:[...A(O),...A(ze)]},{name:"land-stand",kind:"tile",modules:["landStand"],main:rr,outputs:Ie,reads:[...A(O),...A($)],skip:ii},{name:"land-crown-cells",kind:"tile",modules:["crownCells"],main:Ye,outputs:k("crownCell",1),reads:["stand0"],skip:de},{name:"land-crowns",kind:"tile",modules:[e,"crownHit","crownPack"],main:Ze,outputs:Se,reads:["crownCell0","stand0"],skip:de},{name:"land-crown-shade",kind:"tile",modules:[r,"crownShade"],main:Ne,outputs:Be,reads:[...A(O),...A(Se)],skip:de},...n?[{name:"land-cover",kind:"tile",modules:["landCover","waterSite"],main:tr,outputs:o,reads:t},{name:"land-finish",kind:"tile",modules:["landFinish"],main:ar,outputs:[...re],reads:[...A(o),...A(O),...A($)]}]:[{name:"land-cover",kind:"tile",modules:["landCover","waterSite"],main:si,outputs:[...re],reads:t}],...ne({look:a})]}const li={name:"physical",priority:1,registry:L,substitute:{waterLookWidth:"waterLookWidthPhysical"},matches:e=>e.kind==="physical"&&e.terrain?.kind!=="cavern"&&!e.water.look&&(!e.appearance||e.appearance.kind==="diagnostic")&&(!e.water.riverWidth||e.water.riverWidth==="physical"),passes:me({crownStyle:"crownStyle",crownShadeStyle:"crownShadeStyle",finish:!1,look:"none"})},ci=Object.freeze(Object.defineProperty({__proto__:null,PHYSICAL_FAMILY:li,physicalPasses:me},Symbol.toStringTag,{value:"Module"})),di={name:"physical-looks",registry:L,matches:e=>e.kind==="physical"&&e.terrain?.kind!=="cavern",passes:me({crownStyle:"crownStyleBrush",crownShadeStyle:"crownShadeStyleBrush",finish:!0,look:"read"})},hi=Object.freeze(Object.defineProperty({__proto__:null,PHYSICAL_LOOKS_FAMILY:di},Symbol.toStringTag,{value:"Module"})),fi=e=>!!e&&typeof e=="object"&&typeof e.matches=="function"&&Array.isArray(e.passes),wr=Object.entries(Object.assign({"./families/cavern.ts":Ks,"./families/flat.ts":Vs,"./families/illustration.ts":_s,"./families/painted-map.ts":ni,"./families/paper.ts":oi,"./families/physical-looks.ts":hi,"./families/physical.ts":ci})).flatMap(([,e])=>Object.values(e).filter(fi)).sort((e,r)=>(r.priority??0)-(e.priority??0)||e.name.localeCompare(r.name));function ui(e){return wr.find(r=>r.matches(e))}const xi=["physical","painted-map","paper"].map(e=>wr.find(r=>r.name===e)),Pe=["coast","lake","lakeCoverage","forest","occupation","landDetail"];let mi=0,ee;const pi=()=>ee;class wi{constructor(r){this.events=r}current;light;lightKey="";root;worker;id=0;jobs=new Map;stampSource;stampLane=Promise.resolve();disposed=!1;get backend(){return"gpu-material"}configure(r,n,a){const o=`${Yr(a,"full")}:${a.townGlow?.join(",")??""}`,t=o!==this.lightKey;this.light=a,this.lightKey=o;const{recipe:c,heightEncoding:i}=n,s={recipe:c,source:r,configuration:n,heightEncoding:i},l=Zr(s),h=JSON.stringify([c,l.land,n.waterGeometryKey,n.riverRegime,n.cartographicRivers,n.rivers?.length,n.estuaries?.length]),f=this.current;if(f&&f.appearance===h&&!Ur(f.geometry,l)){t&&this.events.invalidate();return}const u=ui(c);if(!u)throw new Error(`No ground family bakes the '${n.recipe.kind}' material recipe`);const w=++mi;this.current={id:w,configuration:n,geometry:l,appearance:h,gpu:{family:u,context:s}},ee=this.current.gpu,performance.mark("material:revision",{detail:{revision:w,recipe:n.recipe.kind,family:u.name}}),this.events.invalidate()}contentRevision(){return this.current?.id??0}lighting(){return this.light}groundBake(){return this.disposed?void 0:this.current?.gpu}rootBaked(r,n,a){this.disposed||this.root&&r<this.root.revision||(this.root={revision:r,albedo:n,side:a})}bakeFailed(r){this.disposed||this.events.failed(r)}milestone(r){this.disposed||this.events.milestone(r)}preview(){const r=this.root;if(!r)return;if(r.canvas)return r.canvas;const n=vr,a=kr,o=document.createElement("canvas");o.width=o.height=n;const t=o.getContext("2d").createImageData(n,n);for(let c=0;c<n;c++)for(let i=0;i<n;i++){const s=((c+a)*r.side+i+a)*4,l=(c*n+i)*4;t.data[l]=r.albedo[s],t.data[l+1]=r.albedo[s+1],t.data[l+2]=r.albedo[s+2],t.data[l+3]=255}return o.getContext("2d").putImageData(t,0,0),r.canvas=o}async brushStamps(r,n,a,o){const t=this.current?.configuration.recipe;if(t?.kind!=="illustration")throw new Error("Brush stamps belong to the illustration recipe");const c=this.stampLane.then(async()=>{o.throwIfAborted();const i=this.stampSource;if(i!==r){const l=Pe.filter(f=>r[f]!==i?.[f]),h=Object.fromEntries((i?.height===r.height?l:Pe).map(f=>[f,r[f]]));i?.height===r.height?await this.call({kind:"rasters",rasters:h}):await this.call({kind:"source",height:r.height,rasters:h}),this.stampSource=r}o.throwIfAborted();const s=await this.call({kind:"stamps",seed:t.seed,options:n,geometry:a});if(s.kind!=="stamps")throw new Error("The stamp planner did not return a plan");return s.plan});return this.stampLane=c.then(()=>{},()=>{}),c}call(r){if(this.disposed)return Promise.reject(new DOMException("Material revision disposed","AbortError"));if(!this.worker){const a=this.worker=new Worker(new URL(""+new URL("stampPlan.worker-BHOdVxD8.js",import.meta.url).href,import.meta.url),{...Nr("magna-stamps"),type:"module"});a.onmessage=({data:o})=>{const t=this.jobs.get(o.id);t&&(this.jobs.delete(o.id),o.kind==="error"?t.reject(new Error(o.error)):t.resolve(o))},a.onerror=o=>this.stop(new Error(o.message||"Brush stamp worker stopped"))}const n=++this.id;return new Promise((a,o)=>{this.jobs.set(n,{resolve:a,reject:o}),this.worker.postMessage({...r,id:n})})}stop(r){this.worker?.terminate(),this.worker=this.stampSource=void 0;for(const n of this.jobs.values())n.reject(r);this.jobs.clear()}dispose(){this.disposed=!0,ee===this.current?.gpu&&(ee=void 0),this.current=this.root=void 0,this.stop(new DOMException("Material revision disposed","AbortError"))}}const bi=Object.freeze(Object.defineProperty({__proto__:null,MaterialTiles:wi,latestGroundBake:pi},Symbol.toStringTag,{value:"Module"}));export{L as G,wi as M,xi as P,qe as S,bi as m,ei as p};
