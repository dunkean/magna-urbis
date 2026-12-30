import{b9 as ne,ba as oe}from"./main-k51fQUxz.js";import{G as ae,g as B,F as ie}from"./volumes-TOMv2coX.js";import{c as se}from"./worldTexture-D5-PgEeE.js";/*! polygon-clipping 0.15.7
The MIT License (MIT)

Copyright (c) 2018 Mike Fogel <mike@fogel.ca> - covers everything not specially attributed to others below.

Copyright (c) 2016 Alexander Milevski <info@w8r.name> - covers all portions originally part of github:w8r/martinez, from which this project was forked on Febuary 2, 2018.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

*/const le=`// Shared bake API.\r
// Loop convention: ANGLE unrolls a loop whose bound is a constant, and FXC (D3D11) then compiles every copy of the\r
// inlined body (minutes for crown neighbourhoods). Keep loops rolled with a uniform bound: \`i < uCount\` (clamped on the\r
// CPU), or \`i < 4 + uLoopZero\` for a fixed count, never \`i < 25\` with \`if (i >= uCount) break;\`, which is unrolled.\r
\r
// Per-draw uniforms. A world pass draws its whole texture with uBakePixel = 0 and uBakeMetres = its texel size. The padded tile starts at signed pixel uBakePixel (gutter included) on the level grid of uBakeMetres metres per pixel, anchored at the source origin.\r
uniform vec2 uBakeOrigin;\r
uniform ivec2 uBakePixel;\r
uniform float uBakeMetres;\r
// Map-wide HeightEncoding: min, span.\r
uniform vec2 uBakeHeight;\r
// Always 0 (the GL default; never set): see the loop convention.\r
uniform int uLoopZero;\r
// ForestField presence (any of forest / occupation / landDetail / beach ingested, source.rs): a world fact passes need\r
// without sampling any of those grids.\r
uniform bool uHasForestField;\r
\r
bool mHasForestField() {\r
  return uHasForestField;\r
}\r
\r
struct Material {\r
  vec3 albedo;\r
  float canopy;\r
  vec3 normal;\r
  float height;\r
  float liquid;\r
  float ice;\r
  float snow;\r
  float roughness;\r
};\r
\r
Material materialDefault() {\r
  return Material(vec3(0.0), 0.0, vec3(0.0, 0.0, 1.0), 0.0, 0.0, 0.0, 0.0, 0.88);\r
}\r
\r
// Rust's mix (a + (b - a) * t) rounds differently from GLSL mix; ported maths uses this one.\r
float rmix(float a, float b, float t) {\r
  return a + (b - a) * t;\r
}\r
\r
// Row y of the tile texture is the north-first row y of the Rust planes, so gl_FragCoord needs no flip.\r
ivec2 bakePixel() {\r
  return ivec2(gl_FragCoord.xy);\r
}\r
\r
// Pixel centres, gutter included.\r
vec2 bakeWorld() {\r
  return uBakeOrigin + (vec2(uBakePixel + bakePixel()) + 0.5) * uBakeMetres;\r
}\r
\r
float bakeFootprint() {\r
  return uBakeMetres;\r
}\r
\r
`,ce=`// Source grid accessors. Each mirrors the Rust sampler used on that grid (rust/crates/terrain/src/material: source.rs, raster.rs, forest.rs ByteTexture).\r
// The assembler keeps the preamble plus the "@input" sections the program's modules declare.\r
// Raw access for ports that need other Rust queries: sampler u<Grid> (texelFetch, level 0 = the uploaded grid), uniform vec4 u<Grid>Rect = (origin x, origin y, width in metres, highest mip level),\r
// uniform bool uHas<Grid> (an absent grid is bound to a 1x1 zero texture). Byte grids are unsigned integer textures holding the exact bytes.\r
\r
// raster.rs Bilinear::at: GL linear/clamp-to-edge addressing on an n x n grid of this world rectangle. Returns the fraction; c = (ix, iy, jx, jy).\r
vec2 bilinearAt(vec2 world, vec4 rect, int n, out ivec4 c) {\r
  vec2 p = clamp((world - rect.xy) / rect.z * float(n) - 0.5, 0.0, float(n - 1));\r
  ivec2 i = ivec2(p);\r
  c = ivec4(i, min(i + 1, ivec2(n - 1)));\r
  return p - vec2(i);\r
}\r
\r
float bilinearMix(float a, float b, float c, float d, vec2 f) {\r
  return rmix(rmix(a, b, f.x), rmix(c, d, f.x), f.y);\r
}\r
\r
vec4 bilinearMix4(vec4 a, vec4 b, vec4 c, vec4 d, vec2 f) {\r
  vec4 top = a + (b - a) * f.x;\r
  return top + (c + (d - c) * f.x - top) * f.y;\r
}\r
\r
bool rectContains(vec4 rect, vec2 world) {\r
  return all(greaterThanEqual(world, rect.xy)) && all(lessThanEqual(world, rect.xy + rect.z));\r
}\r
\r
// @input height\r
// Level 0 = controls, levels 1..uHeightRect.w = the f64 box-filtered mips, sampled with the uniform cubic B-spline.\r
uniform highp sampler2D uHeight;\r
uniform vec4 uHeightRect;\r
\r
float mHeightCell() {\r
  return uHeightRect.z / float(textureSize(uHeight, 0).x);\r
}\r
\r
int mHeightMipCount() {\r
  return int(uHeightRect.w);\r
}\r
\r
bool mHeightContains(vec2 world) {\r
  return rectContains(uHeightRect, world);\r
}\r
\r
// One spline row: x = value, y = x-derivative, summed in Rust's order.\r
vec2 heightRow(ivec4 cols, int row, int lod, vec4 wx, vec4 dx) {\r
  vec4 v = vec4(texelFetch(uHeight, ivec2(cols.x, row), lod).r, texelFetch(uHeight, ivec2(cols.y, row), lod).r, texelFetch(uHeight, ivec2(cols.z, row), lod).r, texelFetch(uHeight, ivec2(cols.w, row), lod).r);\r
  return vec2(v.x * wx.x + v.y * wx.y + v.z * wx.z + v.w * wx.w, v.x * dx.x + v.y * dx.y + v.z * dx.z + v.w * dx.w);\r
}\r
\r
// HeightPyramid::sample_level: x = height, yz = gradient (metres per metre).\r
vec3 mHeightSurface(vec2 world, int lod) {\r
  int n = textureSize(uHeight, 0).x >> lod;\r
  float cell = mHeightCell() * float(1 << lod);\r
  vec2 g = (world - uHeightRect.xy) / cell - 0.5;\r
  vec2 f = floor(g);\r
  vec2 t = g - f;\r
  vec2 t2 = t * t;\r
  vec2 t3 = t2 * t;\r
  vec2 u = 1.0 - t;\r
  vec4 wx = vec4(u.x * u.x * u.x, 3.0 * t3.x - 6.0 * t2.x + 4.0, -3.0 * t3.x + 3.0 * t2.x + 3.0 * t.x + 1.0, t3.x) / 6.0;\r
  vec4 wy = vec4(u.y * u.y * u.y, 3.0 * t3.y - 6.0 * t2.y + 4.0, -3.0 * t3.y + 3.0 * t2.y + 3.0 * t.y + 1.0, t3.y) / 6.0;\r
  vec4 dx = vec4(-0.5 * u.x * u.x, 1.5 * t2.x - 2.0 * t.x, -1.5 * t2.x + t.x + 0.5, 0.5 * t2.x);\r
  vec4 dy = vec4(-0.5 * u.y * u.y, 1.5 * t2.y - 2.0 * t.y, -1.5 * t2.y + t.y + 0.5, 0.5 * t2.y);\r
  ivec2 i = ivec2(f) - 1;\r
  ivec4 cols = clamp(i.x + ivec4(0, 1, 2, 3), 0, n - 1);\r
  float height = 0.0;\r
  vec2 gradient = vec2(0.0);\r
  // Rolled (uLoopZero) so FXC compiles one row body per call site; rows pick their weights with a one-hot dot instead\r
  // of indexing, which D3D emulates.\r
  for (int j = 0; j < 4 + uLoopZero; j++) {\r
    vec4 pick = vec4(equal(ivec4(j), ivec4(0, 1, 2, 3)));\r
    float w = dot(wy, pick);\r
    vec2 r = heightRow(cols, clamp(i.y + j, 0, n - 1), lod, wx, dx);\r
    height += r.x * w;\r
    gradient += vec2(r.y * w, r.x * dot(dy, pick));\r
  }\r
  return vec3(height, gradient / cell);\r
}\r
\r
// HeightPyramid::lod\r
float mHeightLodOf(float footprint) {\r
  return clamp(log2(max(footprint / mHeightCell(), 1.0)) - 0.5, 0.0, uHeightRect.w);\r
}\r
\r
// HeightPyramid::blend_surface\r
vec3 mHeightBlend(vec2 world, int level, float blend, vec3 lower) {\r
  if (blend <= 0.001 || level == mHeightMipCount()) return lower;\r
  vec3 upper = mHeightSurface(world, level + 1);\r
  return vec3(rmix(lower.x, upper.x, blend), rmix(lower.y, upper.y, blend), rmix(lower.z, upper.z, blend));\r
}\r
\r
// HeightPyramid::filtered\r
vec3 mHeightFiltered(vec2 world, float lod) {\r
  int level = int(lod);\r
  return mHeightBlend(world, level, fract(lod), mHeightSurface(world, level));\r
}\r
\r
// HeightPyramid::level(world, 0).height\r
float mHeight(vec2 world) {\r
  return mHeightSurface(world, 0).x;\r
}\r
\r
float mHeightLod(vec2 world, float footprint) {\r
  return mHeightFiltered(world, mHeightLodOf(footprint)).x;\r
}\r
\r
// @input cave\r
// source.rs: R8 rock coverage as a ScalarGrid of byte / 255 (the wall is at 128).\r
uniform usampler2D uCave;\r
uniform vec4 uCaveRect;\r
uniform bool uHasCave;\r
\r
bool mHasCave() {\r
  return uHasCave;\r
}\r
\r
float mCave(vec2 world) {\r
  ivec4 c;\r
  vec2 f = bilinearAt(world, uCaveRect, textureSize(uCave, 0).x, c);\r
  return bilinearMix(float(texelFetch(uCave, c.xy, 0).r) / 255.0, float(texelFetch(uCave, c.zy, 0).r) / 255.0, float(texelFetch(uCave, c.xw, 0).r) / 255.0, float(texelFetch(uCave, c.zw, 0).r) / 255.0, f);\r
}\r
\r
// @input shore\r
// raster.rs ShoreRing (channels 2 and 3 are zero at ingest): shore distance, open-water fraction.\r
uniform highp sampler2D uShore;\r
uniform vec4 uShoreRect;\r
uniform bool uHasShore;\r
\r
bool mHasShore() {\r
  return uHasShore;\r
}\r
\r
vec2 mShore(vec2 world) {\r
  ivec4 c;\r
  vec2 f = bilinearAt(world, uShoreRect, textureSize(uShore, 0).x, c);\r
  return bilinearMix4(texelFetch(uShore, c.xy, 0), texelFetch(uShore, c.zy, 0), texelFetch(uShore, c.xw, 0), texelFetch(uShore, c.zw, 0), f).xy;\r
}\r
\r
// @input coast\r
// source.rs: signed sea distance in metres (positive at sea); coast_cells is the same grid times n / width, scaled per texel before interpolation.\r
uniform highp sampler2D uCoast;\r
uniform vec4 uCoastRect;\r
uniform bool uHasCoast;\r
\r
bool mHasCoast() {\r
  return uHasCoast;\r
}\r
\r
float mCoastScaled(vec2 world, float scale) {\r
  ivec4 c;\r
  vec2 f = bilinearAt(world, uCoastRect, textureSize(uCoast, 0).x, c);\r
  return bilinearMix(texelFetch(uCoast, c.xy, 0).r * scale, texelFetch(uCoast, c.zy, 0).r * scale, texelFetch(uCoast, c.xw, 0).r * scale, texelFetch(uCoast, c.zw, 0).r * scale, f);\r
}\r
\r
float mCoast(vec2 world) {\r
  return mCoastScaled(world, 1.0);\r
}\r
\r
float mCoastCells(vec2 world) {\r
  return mCoastScaled(world, float(textureSize(uCoast, 0).x) / uCoastRect.z);\r
}\r
\r
// @input lake\r
// Lake shore control, distance, level in metres and the level's interpolation weight.\r
uniform highp sampler2D uLake;\r
uniform vec4 uLakeRect;\r
uniform bool uHasLake;\r
\r
bool mHasLake() {\r
  return uHasLake;\r
}\r
\r
vec4 mLake(vec2 world) {\r
  ivec4 c;\r
  vec2 f = bilinearAt(world, uLakeRect, textureSize(uLake, 0).x, c);\r
  return bilinearMix4(texelFetch(uLake, c.xy, 0), texelFetch(uLake, c.zy, 0), texelFetch(uLake, c.xw, 0), texelFetch(uLake, c.zw, 0), f);\r
}\r
\r
// @input lakeCoverage\r
// source.rs lakeCoverage ingest: lake_land = ScalarGrid of byte / 255; lake_paint = premultiplied [0, round(a * 0.30), round(a * 0.36), a] read nearest (InlandWater::Painted).\r
uniform usampler2D uLakeCoverage;\r
uniform vec4 uLakeCoverageRect;\r
uniform bool uHasLakeCoverage;\r
\r
float mLakeLand(vec2 world) {\r
  ivec4 c;\r
  vec2 f = bilinearAt(world, uLakeCoverageRect, textureSize(uLakeCoverage, 0).x, c);\r
  return bilinearMix(float(texelFetch(uLakeCoverage, c.xy, 0).r) / 255.0, float(texelFetch(uLakeCoverage, c.zy, 0).r) / 255.0, float(texelFetch(uLakeCoverage, c.xw, 0).r) / 255.0, float(texelFetch(uLakeCoverage, c.zw, 0).r) / 255.0, f);\r
}\r
\r
// Painted inland water, zero outside. The coverage is the box-filtered lake outline, so its bilinear 0.5 level is the shore\r
// to a fraction of a cell; the alpha is that level antialiased over the pixel footprint. Read nearest, every grid cell drew a\r
// square step along the shore at close zoom.\r
vec4 mLakePaint(vec2 world, float footprint) {\r
  int n = textureSize(uLakeCoverage, 0).x;\r
  float cell = uLakeCoverageRect.z / float(n);\r
  vec2 p = (world - uLakeCoverageRect.xy) / cell;\r
  if (any(lessThan(p, vec2(0.0))) || any(greaterThanEqual(p, vec2(float(n))))) return vec4(0.0);\r
  // Sharpen the outline up close only: a pixel wider than a cell would find half a lake everywhere.\r
  float a = clamp((mLakeLand(world) - 0.5) * max(cell / max(footprint, 1e-3), 1.0) + 0.5, 0.0, 1.0);\r
  return vec4(0.0, 0.30 * a, 0.36 * a, a);\r
}\r
\r
// @input bytes\r
// forest.rs ByteTexture: RGBA8 with Rust-built mips (levels 0..rect.w); bytes interpolate as floats, then divide by 255.\r
vec4 byteLevel(usampler2D t, vec4 rect, vec2 world, int lod) {\r
  ivec4 c;\r
  vec2 f = bilinearAt(world, rect, textureSize(t, 0).x >> lod, c);\r
  return bilinearMix4(vec4(texelFetch(t, c.xy, lod)), vec4(texelFetch(t, c.zy, lod)), vec4(texelFetch(t, c.xw, lod)), vec4(texelFetch(t, c.zw, lod)), f) / 255.0;\r
}\r
\r
// ByteTexture::sample\r
vec4 byteSample(usampler2D t, vec4 rect, vec2 world, float lod) {\r
  lod = clamp(lod, 0.0, rect.w);\r
  vec4 low = byteLevel(t, rect, world, int(lod));\r
  float k = fract(lod);\r
  if (k == 0.0) return low;\r
  return low + (byteLevel(t, rect, world, int(lod) + 1) - low) * k;\r
}\r
\r
float byteCell(usampler2D t, vec4 rect) {\r
  return rect.z / float(textureSize(t, 0).x);\r
}\r
\r
// @input forest\r
// ForestField stand: cover, height / 50 m, needle share, tone.\r
uniform usampler2D uForest;\r
uniform vec4 uForestRect;\r
uniform bool uHasForest;\r
\r
bool mHasForest() {\r
  return uHasForest;\r
}\r
\r
vec4 mForestLevel(vec2 world, int lod) {\r
  return byteLevel(uForest, uForestRect, world, lod);\r
}\r
\r
vec4 mForestSample(vec2 world, float lod) {\r
  return byteSample(uForest, uForestRect, world, lod);\r
}\r
\r
vec4 mForest(vec2 world) {\r
  return mForestLevel(world, 0);\r
}\r
\r
// @input bank\r
// ForestField bank: same extent as the stand (uBankRect = uForestRect); x, y offset bytes, width, area cover.\r
uniform usampler2D uBank;\r
uniform vec4 uBankRect;\r
uniform bool uHasBank;\r
\r
bool mHasBank() {\r
  return uHasBank;\r
}\r
\r
vec4 mBankLevel(vec2 world, int lod) {\r
  return byteLevel(uBank, uBankRect, world, lod);\r
}\r
\r
vec4 mBankSample(vec2 world, float lod) {\r
  return byteSample(uBank, uBankRect, world, lod);\r
}\r
\r
// Area cover at level zero.\r
float mBank(vec2 world) {\r
  return mBankLevel(world, 0).a;\r
}\r
\r
// @input occupation\r
// ForestField occupation: signed open / wood distance bytes, class, clearing.\r
uniform usampler2D uOccupation;\r
uniform vec4 uOccupationRect;\r
uniform bool uHasOccupation;\r
\r
bool mHasOccupation() {\r
  return uHasOccupation;\r
}\r
\r
vec4 mOccupationLevel(vec2 world, int lod) {\r
  return byteLevel(uOccupation, uOccupationRect, world, lod);\r
}\r
\r
vec4 mOccupationSample(vec2 world, float lod) {\r
  return byteSample(uOccupation, uOccupationRect, world, lod);\r
}\r
\r
vec4 mOccupation(vec2 world) {\r
  return mOccupationLevel(world, 0);\r
}\r
\r
// @input landDetail\r
// ForestField holdings: crop, double-angle row direction, signed strip-edge distance.\r
uniform usampler2D uLandDetail;\r
uniform vec4 uLandDetailRect;\r
uniform bool uHasLandDetail;\r
\r
bool mHasLandDetail() {\r
  return uHasLandDetail;\r
}\r
\r
vec4 mLandDetailLevel(vec2 world, int lod) {\r
  return byteLevel(uLandDetail, uLandDetailRect, world, lod);\r
}\r
\r
vec4 mLandDetailSample(vec2 world, float lod) {\r
  return byteSample(uLandDetail, uLandDetailRect, world, lod);\r
}\r
\r
vec4 mLandDetail(vec2 world) {\r
  return mLandDetailLevel(world, 0);\r
}\r
\r
// @input beach\r
// forest.rs ForestField::beach_at: zero outside its rectangle, bytes interpolated then / 255.\r
uniform usampler2D uBeach;\r
uniform vec4 uBeachRect;\r
uniform bool uHasBeach;\r
\r
bool mHasBeach() {\r
  return uHasBeach;\r
}\r
\r
float mBeach(vec2 world) {\r
  if (!rectContains(uBeachRect, world)) return 0.0;\r
  ivec4 c;\r
  vec2 f = bilinearAt(world, uBeachRect, textureSize(uBeach, 0).x, c);\r
  return bilinearMix(float(texelFetch(uBeach, c.xy, 0).r), float(texelFetch(uBeach, c.zy, 0).r), float(texelFetch(uBeach, c.xw, 0).r), float(texelFetch(uBeach, c.zw, 0).r), f) / 255.0;\r
}\r
\r
// @input landClass\r
// ui/landDetail.ts landClassRaster: the refined land-use class of the nearest texel (1 + style/landClasses.ts index, 0 none).\r
uniform usampler2D uLandClass;\r
uniform vec4 uLandClassRect;\r
uniform bool uHasLandClass;\r
\r
// 1 + the class index in style/landClasses.ts (high bits carry strip detail).\r
bool terraceClass(int lc) { return (lc & 31) == 11; }\r
bool paddyClass(int lc) { return (lc & 31) == 10; }\r
\r
// The pixel's class and its distance inside that class's boundary (m): of the 2x2 texels around the pixel, the class with\r
// the largest bilinear share, whose 0.5 share is the boundary. The class looks fade in from it and the paddock fence\r
// follows it, so a class ends along a soft curve rather than in the grid's cell steps.\r
int mLandClass(vec2 world, out float inside) {\r
  inside = 0.0;\r
  if (!uHasLandClass || !rectContains(uLandClassRect, world)) return 0;\r
  int n = textureSize(uLandClass, 0).x;\r
  vec2 p = (world - uLandClassRect.xy) / uLandClassRect.z * float(n) - 0.5;\r
  vec2 f = fract(p);\r
  ivec2 a = clamp(ivec2(floor(p)), 0, n - 1), b = min(a + 1, n - 1);\r
  uvec4 c = uvec4(texelFetch(uLandClass, a, 0).r, texelFetch(uLandClass, ivec2(b.x, a.y), 0).r, texelFetch(uLandClass, ivec2(a.x, b.y), 0).r, texelFetch(uLandClass, b, 0).r);\r
  vec4 w = vec4(1.0 - f.x, f.x, 1.0 - f.x, f.x) * vec4(1.0 - f.y, 1.0 - f.y, f.y, f.y);\r
  uint lc = 0u;\r
  float best = 0.0;\r
  for (int k = 0; k < 4; k++) {\r
    float share = dot(w, vec4(equal(c, uvec4(c[k]))));\r
    if (share > best) {\r
      best = share;\r
      lc = c[k];\r
    }\r
  }\r
  inside = (best - 0.5) * uLandClassRect.z / float(n);\r
  return int(lc);\r
}\r
`,ue=`// Output of the final tile pass: the three RGBA8 ground planes.\r
layout(location = 0) out vec4 oPlane0;\r
layout(location = 1) out vec4 oPlane1;\r
layout(location = 2) out vec4 oPlane2;\r
\r
// Quantize here so the RGBA8 attachment receives an exact byte whatever the driver's own rounding.\r
float unorm(float value) {\r
  return floor(clamp(value, 0.0, 1.0) * 255.0 + 0.5) / 255.0;\r
}\r
\r
// The 16-bit height goes big-endian into plane 1 blue/alpha.\r
void encodeMaterial(Material m) {\r
  float elevation = floor(clamp((m.height - uBakeHeight.x) / uBakeHeight.y, 0.0, 1.0) * 65535.0 + 0.5);\r
  float high = floor(elevation / 256.0);\r
  oPlane0 = vec4(unorm(m.albedo.r), unorm(m.albedo.g), unorm(m.albedo.b), unorm(m.canopy));\r
  oPlane1 = vec4(unorm(0.5 + 0.5 * m.normal.x), unorm(0.5 + 0.5 * m.normal.y), high / 255.0, (elevation - high * 256.0) / 255.0);\r
  oPlane2 = vec4(unorm(m.liquid), unorm(m.ice), unorm(m.snow), unorm(m.roughness));\r
}\r
`,ze=(e,t,r="rgba32ui")=>Array.from({length:t},(n,o)=>({name:`${e}${o}`,format:r})),qe=e=>e.map(t=>t.name),U=4,de=`#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp sampler2DArray;
precision highp usampler2D;
`,he={forest:["bytes"],bank:["bytes"],occupation:["bytes"],landDetail:["bytes"]},T=e=>e[0].toUpperCase()+e.slice(1),fe=e=>`u${T(e)}`;function H(e){return e.replace(/\/\/[^\n]*/g,"").replace(/\/\*[\s\S]*?\*\//g,"").replace(/\s+/g," ")}function je(e){return q(H(e))}function q(e){return[...e.matchAll(/uniform\s+(?:(?:highp|mediump|lowp)\s+)?[iu]?sampler\w+\s+(\w+)/g)].map(t=>t[1])}function me(e=ce){const t=e.split(/^\/\/ @input (\w+)\s*$/m),r=new Map;for(let n=1;n<t.length;n+=2)r.set(t[n],t[n+1]);return{preamble:t[0],sections:r}}const{preamble:pe,sections:D}=me(),G=new Map;for(const[e,t]of D)if(e!=="bytes")for(const r of H(t).matchAll(/\buniform [^;]+? (\w+);|\b\w+ (\w+)\([^;{}]*\) \{/g))G.set(r[1]??r[2],e);const ve=new RegExp(`\\b(?:${[...G.keys()].join("|")})\\b`,"g");function xe(e,t,r={}){const n=[],o=new Map,i=(a,s)=>{const l=r[a]??a,u=o.get(l);if(u==="done")return;if(u==="visiting")throw new Error(`Ground module cycle through '${l}'`);const h=t.get(l);if(!h)throw new Error(`Ground module '${l}' required by '${s}' is not registered`);o.set(l,"visiting");for(const f of h.requires)i(f,l);o.set(l,"done"),n.push(h)};for(const a of e)i(a,"pass");return n}const _=(e,t)=>new RegExp(`\\b(?:uniform|out)\\b[^;{}]*\\b${t}\\s*;`).test(e),we=(e,t)=>new RegExp(`\\b${t}\\s*\\(`).test(e);function ge(e,t,r){const n=T(e.name),o=fe(e.name),i=`${o}Rect`,a=e.format!=="rgba8",s=a?"uvec4":"vec4";let l=_(r,o)?"":`uniform highp ${a?"usampler2D":"sampler2D"} ${o};
`;return t==="tile"?l+(we(r,`t${n}`)?`${s} t${n}() {
  return texelFetch(${o}, bakePixel(), 0);
}
`:""):(_(r,i)||(l+=`uniform vec4 ${i};
`),l)}function ye(e,t){const r=new Map;for(const n of e.passes.slice(0,t))for(const o of n.outputs??[])r.set(o.name,{output:o,kind:n.kind});return r}function be(e,t){const r=e.passes[t],n=t===e.passes.length-1,o=r.outputs??[];if(n!==!o.length||n&&r.kind!=="tile")throw new Error(`Ground pass ${e.name}/${r.name}: only the last pass, a tile pass, writes the ground planes`);if(n&&r.skip)throw new Error(`Ground pass ${e.name}/${r.name}: the ground planes must be written for every tile`);if(o.length>U)throw new Error(`Ground pass ${e.name}/${r.name}: at most ${U} outputs`);const i=ye(e,t),a=new Set(i.keys());for(const c of o){if(a.has(c.name))throw new Error(`Ground pass ${e.name}/${r.name} writes '${c.name}' more than once`);a.add(c.name)}const s=(r.reads??[]).map(c=>{const g=i.get(c);if(!g)throw new Error(`Ground pass ${e.name}/${r.name} reads '${c}', which no earlier pass writes`);if(r.kind==="world"&&g.kind==="tile")throw new Error(`World pass ${e.name}/${r.name} cannot read tile output '${c}'`);return g}),l=xe(r.modules,e.registry,e.substitute),u=new Set(l.flatMap(c=>c.inputs)),h=H([...l.map(c=>c.glsl),r.main].join(`
`));for(const c of h.matchAll(ve))u.add(G.get(c[0]));const f=new Set([...u].flatMap(c=>[c,...he[c]??[]]));for(const c of f)if(!D.has(c))throw new Error(`No input section '${c}' in inputs.glsl`);const v=[...D].filter(([c])=>f.has(c)).map(([,c])=>c),d=u.size>0||s.some(c=>c.kind==="world"),m=n?ue:o.map((c,g)=>_(h,`o${T(c.name)}`)?"":`layout(location = ${g}) out ${c.format==="rgba8"?"vec4":"uvec4"} o${T(c.name)};
`).join(""),p=[de,le,m,d?pe:"",...v,...s.map(c=>ge(c.output,c.kind,h)),...l.map(c=>`// module ${c.name}
${c.glsl}`),r.main].join(`
`),w=H(p);return{family:e.name,pass:r.name,index:t,kind:r.kind,final:n,outputs:o,reads:s,source:p,modules:l,inputs:u,samplers:q(w),strippedBytes:new TextEncoder().encode(w).byteLength}}function Xe(e){return e.passes.map((t,r)=>be(e,r))}function Ke(e){return new Set(e.flatMap(t=>[...t.inputs]))}class P extends ae{constructor(t,r,n,o,i="allocate"){super(i,r,`Ground ${r} failed (${n}${o===void 0?"":`, WebGL 0x${o.toString(16)}`})`,B(t).generation,void 0,o),this.reason=n}}function Le(e,t){const r=se(e,{filter:"nearest",...t});if(!r.ok)throw new P(e,t.owner,r.reason,r.code);return r}function A(e,t){const r=t.allocation;r.released||(!e.isContextLost()&&B(e).ledger.generation===r.generation&&e.deleteTexture(t.handle),r.release())}function ke(e){B(e).drainDebugErrors()}function Re(e,t,r,n=B(e).readDebugError()){if(e.isContextLost())throw new P(e,t,"lost",void 0,r);if(n!==e.NO_ERROR)throw new P(e,t,"storage",n,r)}const R=Math.fround,j=32768,Ee=1048576,Ce=3e4;function Se(e,t){return K(X(e,t))}function*X(e,t){let r=e;yield r;for(let n=t;n>1&&n%2===0;n/=2){const o=n/2,i=new Float32Array(o*o);for(let a=0;a<i.length;a++){const s=2*(Math.floor(a/o)*n+a%o);i[a]=(r[s]+r[s+1]+r[s+n]+r[s+n+1])*.25,(a+1)%j===0&&(yield)}r=i,yield r}}function Me(e,t,r,{x0:n,y0:o,x1:i,y1:a}){const s={x0:n>>1,y0:o>>1,x1:i>>1,y1:a>>1};for(let l=s.y0;l<=s.y1;l++)for(let u=s.x0;u<=s.x1;u++){const h=2*(l*t+u);r[l*t/2+u]=(e[h]+e[h+1]+e[h+t]+e[h+t+1])*.25}return s}function Fe(e){let t=0;for(let r=e;r>1&&r%2===0;r/=2)t++;return t}function Ae(e,t){return K(Y(e,t))}function K(e){return[...e].filter(t=>t!==void 0)}const F=(e,t,r)=>R(e+R(R(t-e)*r));function W(e){const t=Math.floor(e/2),r=new Int32Array(t),n=new Int32Array(t),o=new Float32Array(t);let i=e===t*2;for(let a=0;a<t;a++){const s=Math.min(Math.max(R(R(R(R(a+.5)/t)*e)-.5),0),e-1),l=Math.trunc(s);r[a]=l*4,n[a]=Math.min(l+1,e-1)*4,o[a]=s-l,i&&=s===2*a+.5}return{lo:r,hi:n,weight:o,midpoints:i}}function Te(e,t,r,n){const{lo:o,hi:i,weight:a}=W(t),s=o.length,l=(d,m)=>{let p=0,w=s-1;for(;p<s&&i[p]<d*4;)p++;for(;w>=0&&o[w]>m*4;)w--;return[p,w]},[u,h]=l(n.x0,n.x1),[f,v]=l(n.y0,n.y1);for(let d=f;d<=v;d++)for(let m=u;m<=h;m++){const p=o[d]*t,w=i[d]*t;for(let c=0;c<4;c++)r[(d*s+m)*4+c]=Math.round(F(F(e[p+o[m]+c],e[p+i[m]+c],a[m]),F(e[w+o[m]+c],e[w+i[m]+c],a[m]),a[d]))}return{x0:u,y0:f,x1:h,y1:v}}function*Y(e,t){let r=e.byteOffset%4?e.slice():e;yield r;for(let n=t;n>=2;n=Math.floor(n/2)){const o=Math.floor(n/2),i=new Uint8Array(o*o*4),{lo:a,hi:s,weight:l,midpoints:u}=W(n),h=Math.max(1,Math.floor(j/o)),f=new Uint32Array(r.buffer,r.byteOffset,n*n),v=new Uint32Array(i.buffer);let d=0;for(let m=0;m<o;m++){const p=a[m]*n,w=s[m]*n;if(u)for(let c=m*2*n,g=c+n,b=m*o;c<g;c+=2){const x=f[c],y=f[c+1],E=f[c+n],k=f[c+n+1],L=(x&16711935)+(y&16711935)+(E&16711935)+(k&16711935)+131074,C=(x>>>8&16711935)+(y>>>8&16711935)+(E>>>8&16711935)+(k>>>8&16711935)+131074;v[b++]=L>>>2&16711935|(C>>>2&16711935)<<8}else{const c=l[m];for(let g=0;g<o;g++){const b=a[g],x=s[g],y=l[g],E=p+b,k=p+x,L=w+b,C=w+x;for(let S=0;S<4;S++)i[d++]=Math.round(F(F(r[E+S],r[k+S],y),F(r[L+S],r[C+S],y),c))}}(m+1)%h===0&&(yield)}r=i,yield r}}const V={height:"r32f",cave:"r8ui",shore:"rg32f",coast:"r32f",lake:"rgba32f",lakeCoverage:"r8ui",forest:"rgba8ui",bank:"rgba8ui",occupation:"rgba8ui",landDetail:"rgba8ui",beach:"r8ui",landClass:"r8ui"},He=Object.keys(V),Z=["height","cave","shore","coast","lake","lakeCoverage"],Q=["forest","bank","occupation","landDetail","beach","landClass"],$=new WeakMap;let Be=0;function N(e){if(!e)return;const{data:t,x:r,y:n,width:o,n:i}=e;let a=$.get(t);return a===void 0&&$.set(t,a=++Be),`${a}:${r}:${n}:${o}:${i}`}function We({source:e,heightEncoding:t,configuration:r}){return{source:e,encoding:`${t.min}|${t.span}`,rivers:r.rivers,estuaries:r.estuaries,terrain:[t.min,t.span,...Z.map(n=>N(e[n]))].join("|"),land:Q.map(n=>N(e[n]))}}function Ye(e,t){return e.terrain!==t.terrain}const M=128,De=.01,I=9;function Ve(e,t){const{x:r,y:n,width:o}=t.source.height,i=o/M,a=new Uint8Array(M*M),s=u=>Math.max(0,Math.min(M-1,Math.floor(u/i)));if(e.encoding!==t.encoding)return;const l=(u,h,f,v)=>{for(let d=s(h-n);d<=s(v-n);d++)a.fill(1,d*M+s(u-r),d*M+s(f-r)+1)};for(const u of[...Z,...Q]){const h=e.source[u],f=t.source[u];if(h!==f){if(!h||!f||h.x!==f.x||h.y!==f.y||h.width!==f.width||h.n!==f.n||h.data.length!==f.data.length)return;h.data!==f.data&&_e(h,f,u==="height"?De:0,l)}}return O(e.rivers,t.rivers,l),O(e.estuaries,t.estuaries,l),{meets(u,h,f,v){const d=s(u-r),m=s(f-r);for(let p=s(h-n);p<=s(v-n);p++)for(let w=d;w<=m;w++)if(a[p*M+w])return!0;return!1}}}const J=(e,t,r)=>e instanceof Float32Array&&t instanceof Float32Array?ne(e,t):e instanceof Uint8Array&&t instanceof Uint8Array?oe(e,t,r):void 0;function _e(e,t,r,n){const{n:o,x:i,y:a,width:s}=t,l=s/o,u=Math.max(1,Math.floor(o/M)),h=J(e.data,t.data,o),{x0:f,y0:v,x1:d,y1:m}=h??{x0:0,y0:0,x1:o-1,y1:o-1},p=!r&&t.data.byteLength%(4*o*o)===0&&!(e.data.byteOffset%4)&&!(t.data.byteOffset%4),w=x=>p?new Uint32Array(x.buffer,x.byteOffset,x.byteLength/4):x,c=w(e.data),g=w(t.data),b=g.length/(o*o);for(let x=Math.floor(Math.max(0,v)/u)*u;x<=Math.min(o-1,m);x+=u)for(let y=Math.floor(Math.max(0,f)/u)*u;y<=Math.min(o-1,d);y+=u){const E=Math.min(o,x+u),k=Math.min(o,y+u);e:for(let L=x;L<E;L++)for(let C=(L*o+y)*b,S=(L*o+k)*b;C<S;C++)if(!(c[C]===g[C]||r&&Math.abs(c[C]-g[C])<=r)){n(i+y*l,a+x*l,i+k*l,a+E*l);break e}}}function O(e,t,r){if(e===t)return;const n=new Map,o=(a,s)=>{for(let l=0;l<(a?.length??0);l+=I){const u=a.subarray(l,l+I);s(u.join(),u)}},i=([a,s,l,u,h,f])=>{const v=Math.max(Math.abs(h),Math.abs(f));r(Math.min(a,l)-v,Math.min(s,u)-v,Math.max(a,l)+v,Math.max(s,u)+v)};o(e,a=>n.set(a,(n.get(a)??0)+1)),o(t,(a,s)=>{const l=n.get(a)??0;l?n.set(a,l-1):i(s)}),o(e,(a,s)=>{n.get(a)&&i(s)})}const ee=new Set(["forest","bank","occupation","landDetail"]),te=e=>`u${e[0].toUpperCase()}${e.slice(1)}`;function re(e,t){return t?e==="height"?Fe(t.n):ee.has(e)?Math.floor(Math.log2(t.n)):0:0}function Pe(e,t){return t?e==="height"?X(t.data,t.n):ee.has(e)?Y(t.data,t.n):[t.data]:[]}function Ge(e,t=He){const r={},{height:n}=e;for(const o of t){const i=e[o]??(o==="forest"||o==="bank"?e.forest??n:n);r[`${te(o)}Rect`]=[R(i.x),R(i.y),R(i.width),re(o,e[o])],o!=="height"&&(r[`uHas${o[0].toUpperCase()}${o.slice(1)}`]=e[o]?1:0)}return r.uHasForestField=e.forest||e.occupation||e.landDetail||e.beach?1:0,r.uBakeOrigin=[R(n.x),R(n.y)],r}function z(e,t){switch(t){case"r8":return{format:e.RED,type:e.UNSIGNED_BYTE,channels:1};case"rg8":return{format:e.RG,type:e.UNSIGNED_BYTE,channels:2};case"rgba8":return{format:e.RGBA,type:e.UNSIGNED_BYTE,channels:4};case"r8ui":return{format:e.RED_INTEGER,type:e.UNSIGNED_BYTE,channels:1};case"rgba8ui":return{format:e.RGBA_INTEGER,type:e.UNSIGNED_BYTE,channels:4};case"r32f":return{format:e.RED,type:e.FLOAT,channels:1};case"rg32f":return{format:e.RG,type:e.FLOAT,channels:2};case"rgba32f":return{format:e.RGBA,type:e.FLOAT,channels:4};case"r32ui":return{format:e.RED_INTEGER,type:e.UNSIGNED_INT,channels:1};case"rgba32ui":return{format:e.RGBA_INTEGER,type:e.UNSIGNED_INT,channels:4}}}function Ue(e,t,r){e.activeTexture(e.TEXTURE0),e.bindTexture(e.TEXTURE_2D,t),e.pixelStorei(e.UNPACK_ALIGNMENT,1),e.pixelStorei(e.UNPACK_ROW_LENGTH,0),e.pixelStorei(e.UNPACK_SKIP_PIXELS,0),e.pixelStorei(e.UNPACK_SKIP_ROWS,0),e.bindBuffer(e.PIXEL_UNPACK_BUFFER,null),e.pixelStorei(e.UNPACK_PREMULTIPLY_ALPHA_WEBGL,0),e.pixelStorei(e.UNPACK_FLIP_Y_WEBGL,0),e.pixelStorei(e.UNPACK_COLORSPACE_CONVERSION_WEBGL,e.NONE);try{r()}finally{e.pixelStorei(e.UNPACK_COLORSPACE_CONVERSION_WEBGL,e.BROWSER_DEFAULT_WEBGL),e.pixelStorei(e.UNPACK_ALIGNMENT,4),e.bindTexture(e.TEXTURE_2D,null)}}class Ze{constructor(t){this.gl=t}cache=new Map;current;pending;stages;uploaded=!1;submissionCount=0;matches(t,r,n){return this.current?.context===t&&this.current.modules===r&&this.current.required===n}update(t,r,n,o){if(this.matches(t,r,n))return this.pending&&this.cancel(),!0;try{(this.pending?.context!==t||this.pending.modules!==r||this.pending.required!==n)&&this.configure(t,r,n);const i=this.pending;for(const a of i.requests.values())if(a.state==="failed")throw a.error;do{const a=this.stages.next();if(a.done)return this.flushUploads(),this.commit(i),!0;if(a.value===!1)break}while(performance.now()<o);return this.flushUploads(),!1}catch(i){try{this.flushUploads()}finally{this.cancel()}throw i}}configure(t,r,n){this.cancel();const o=Ge(t.source,n);o.uBakeHeight=[R(t.heightEncoding.min),R(t.heightEncoding.span)];const i=new Map,a={context:t,modules:r,required:n,values:o,textures:new Map,requests:i,candidates:[]};this.pending=a;for(const s of r){if(Object.assign(o,s.uniforms(t)),!s.textures)continue;const l=s.textures(t);if(!("then"in l)){i.set(s,{state:"ready",data:l});continue}i.set(s,{state:"waiting"}),l.then(u=>{this.pending?.requests===i&&i.set(s,{state:"ready",data:u})},u=>{this.pending?.requests===i&&i.set(s,{state:"failed",error:u})})}this.stages=this.stage(a)}*stage(t){for(const r of t.required){const n=t.context.source[r],o=n?.n??1;yield*this.stageTexture(t,te(r),n?.data??r,V[r],o,o,re(r,n)+1,Pe(r,n),r)}for(const r of t.requests.keys()){let n=t.requests.get(r);for(;n.state==="waiting";)yield!1,n=t.requests.get(r);if(n.state==="failed")throw n.error;for(const{name:o,data:i,format:a,width:s,height:l,filter:u,levels:h}of n.data)yield*this.stageTexture(t,o,i,a,s,l,u==="mipmap"?h??1:1,[i])}}*stageTexture(t,r,n,o,i,a,s,l,u){const h=`${o}:${i}:${a}:${s}`,f=this.cache.get(r);if(f?.from===n&&f.layout===h){t.textures.set(r,f);return}const v=u&&f?.layout===h?J(f.from,n,i):void 0;if(f&&v&&(u==="height"||2*(v.x1-v.x0+1)*(v.y1-v.y0+1)<i*a)){this.patchGrid(f,n,o,i,s,v),t.textures.set(r,f),yield!0;return}this.flushUploads();const d=this.gl,m=o.toUpperCase(),p=Le(d,{owner:"bake:inputs",priority:"required",format:m,width:i,height:a,levels:s});this.submissionCount++,t.candidates.push(p),s>1&&this.submitUpload(p.handle,()=>{d.texParameteri(d.TEXTURE_2D,d.TEXTURE_MIN_FILTER,u?d.NEAREST_MIPMAP_NEAREST:d.LINEAR_MIPMAP_LINEAR),u||d.texParameteri(d.TEXTURE_2D,d.TEXTURE_MAG_FILTER,d.LINEAR),d.texParameteri(d.TEXTURE_2D,d.TEXTURE_MAX_LEVEL,s-1)}),yield!0;const{format:w,type:c,channels:g}=z(d,o);let b=0;for(const x of l){if(x===void 0){yield!0;continue}if(ArrayBuffer.isView(x)){const y=Math.max(1,i>>b),E=Math.max(1,a>>b),k=Math.max(1,Math.floor(Ee/(y*ie[m])));for(let L=0;L<E;L+=k){const C=Math.min(k,E-L);this.submitUpload(p.handle,()=>d.texSubImage2D(d.TEXTURE_2D,b,0,L,y,C,w,c,x,L*y*g)),yield!0}}else this.submitUpload(p.handle,()=>d.texSubImage2D(d.TEXTURE_2D,b,0,0,w,c,x)),yield!0;b++}!u&&s>1&&(this.submitUpload(p.handle,()=>d.generateMipmap(d.TEXTURE_2D)),yield!0),t.textures.set(r,{texture:p,from:n,layout:h,input:u,used:0})}patchGrid(t,r,n,o,i,a){const s=this.gl,{format:l,type:u,channels:h}=z(s,n),f=()=>i===1?[r]:r instanceof Float32Array?Se(r,o):Ae(r,o),v=t.levels?[r,...t.levels.slice(1)]:f();let d=a;for(let m=0;m<v.length&&d.x0<=d.x1&&d.y0<=d.y1;m++){const p=v[m],w=v[m-1],c=Math.max(1,o>>m);m&&(d=w instanceof Float32Array?Me(w,o>>m-1,p,d):Te(w,o>>m-1,p,d));const{x0:g,y0:b}=d,x=d.x1-g+1,y=d.y1-b+1,E=r instanceof Float32Array?new Float32Array(x*y*h):new Uint8Array(x*y*h);if(x<=0||y<=0)break;for(let k=0;k<y;k++){const L=((b+k)*c+g)*h;E.set(p.subarray(L,L+x*h),k*x*h)}this.submitUpload(t.texture.handle,()=>s.texSubImage2D(s.TEXTURE_2D,m,g,b,x,y,l,u,E))}t.levels=v,t.from=r}submitUpload(t,r){this.uploaded||(ke(this.gl),this.uploaded=!0),Ue(this.gl,t,r),this.submissionCount++}flushUploads(){this.uploaded&&(this.uploaded=!1,Re(this.gl,"bake:inputs","upload"))}commit(t){const r=performance.now();for(const n of this.current?.textures.values()??[])n.used=r;for(const[n,o]of this.cache){const i=t.textures.get(n),a=o.input&&o.from!==(t.context.source[o.input]?.data??o.input);(i?o!==i:a)&&(A(this.gl,o.texture),this.cache.delete(n))}for(const[n,o]of t.textures)o.used=r,this.cache.set(n,o);t.candidates.length=0,t.requests.clear(),this.current=t,this.pending=void 0,this.stages=void 0}cancel(){if(this.pending){for(const t of this.pending.candidates)A(this.gl,t);this.pending.candidates.length=0,this.pending.textures.clear(),this.pending.requests.clear()}this.pending=void 0,this.stages=void 0}reclaim(t,r){for(const[n,o]of this.cache)this.current?.textures.has(n)||this.pending?.textures.has(n)||!r&&t-o.used<Ce||(A(this.gl,o.texture),this.cache.delete(n))}texture(t){return this.current?.textures.get(t)?.texture.handle}uniforms(){return this.current?.values??$e}dispose(){this.cancel();for(const{texture:t}of this.cache.values())A(this.gl,t);this.cache.clear(),this.current=void 0}}const $e={};export{le as C,P as G,Xe as a,Le as b,Ze as c,Re as d,Ke as e,Ve as f,We as g,Ye as h,xe as i,me as j,je as k,qe as l,fe as o,A as r,ze as w};
