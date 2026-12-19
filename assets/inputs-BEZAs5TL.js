import{G as j,g as H,F as X}from"./drawnLabels-Dj0ppy9T.js";import{c as K}from"./targets-kgXadW41.js";/*! polygon-clipping 0.15.7
The MIT License (MIT)

Copyright (c) 2018 Mike Fogel <mike@fogel.ca> - covers everything not specially attributed to others below.

Copyright (c) 2016 Alexander Milevski <info@w8r.name> - covers all portions originally part of github:w8r/martinez, from which this project was forked on Febuary 2, 2018.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

*/const W=`// Shared bake API. Mirrors rust/crates/terrain/src/material/{planes.rs, tile.rs}.\r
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
// planes.rs MaterialSample::default()\r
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
// tile.rs Tile::world: pixel centres, gutter included.\r
vec2 bakeWorld() {\r
  return uBakeOrigin + (vec2(uBakePixel + bakePixel()) + 0.5) * uBakeMetres;\r
}\r
\r
float bakeFootprint() {\r
  return uBakeMetres;\r
}\r
\r
`,Y=`// Source grid accessors. Each mirrors the Rust sampler used on that grid (rust/crates/terrain/src/material/{source.rs, raster.rs, relief.rs, forest.rs ByteTexture, water/raster.rs}).\r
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
// relief.rs HeightPyramid: level 0 = controls, levels 1..uHeightRect.w = the f64 box-filtered mips, sampled with the uniform cubic B-spline.\r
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
  float a = clamp((mLakeLand(world) - 0.5) * cell / max(footprint, 1e-3) + 0.5, 0.0, 1.0);\r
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
// 1 + the terrace index in style/landClasses.ts (high bits carry strip detail).\r
bool terraceClass(int lc) { return (lc & 31) == 11; }\r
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
`,V=`// Output of the final tile pass: the three RGBA8 ground planes of planes.rs encode().\r
layout(location = 0) out vec4 oPlane0;\r
layout(location = 1) out vec4 oPlane1;\r
layout(location = 2) out vec4 oPlane2;\r
\r
// planes.rs unorm: quantize here so the RGBA8 attachment receives an exact byte whatever the driver's own rounding.\r
float unorm(float value) {\r
  return floor(clamp(value, 0.0, 1.0) * 255.0 + 0.5) / 255.0;\r
}\r
\r
// planes.rs encode(); the 16-bit height goes big-endian into plane 1 blue/alpha.\r
void encodeMaterial(Material m) {\r
  float elevation = floor(clamp((m.height - uBakeHeight.x) / uBakeHeight.y, 0.0, 1.0) * 65535.0 + 0.5);\r
  float high = floor(elevation / 256.0);\r
  oPlane0 = vec4(unorm(m.albedo.r), unorm(m.albedo.g), unorm(m.albedo.b), unorm(m.canopy));\r
  oPlane1 = vec4(unorm(0.5 + 0.5 * m.normal.x), unorm(0.5 + 0.5 * m.normal.y), high / 255.0, (elevation - high * 256.0) / 255.0);\r
  oPlane2 = vec4(unorm(m.liquid), unorm(m.ice), unorm(m.snow), unorm(m.roughness));\r
}\r
`,Se=(e,t,r="rgba32ui")=>Array.from({length:t},(n,o)=>({name:`${e}${o}`,format:r})),Fe=e=>e.map(t=>t.name),A=4,Z=`#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp sampler2DArray;
precision highp usampler2D;
`,J={forest:["bytes"],bank:["bytes"],occupation:["bytes"],landDetail:["bytes"]},S=e=>e[0].toUpperCase()+e.slice(1),Q=e=>`u${S(e)}`;function F(e){return e.replace(/\/\/[^\n]*/g,"").replace(/\/\*[\s\S]*?\*\//g,"").replace(/\s+/g," ")}function He(e){return $(F(e))}function $(e){return[...e.matchAll(/uniform\s+(?:(?:highp|mediump|lowp)\s+)?[iu]?sampler\w+\s+(\w+)/g)].map(t=>t[1])}function ee(e=Y){const t=e.split(/^\/\/ @input (\w+)\s*$/m),r=new Map;for(let n=1;n<t.length;n+=2)r.set(t[n],t[n+1]);return{preamble:t[0],sections:r}}const{preamble:re,sections:D}=ee(),_=new Map;for(const[e,t]of D)if(e!=="bytes")for(const r of F(t).matchAll(/\buniform [^;]+? (\w+);|\b\w+ (\w+)\([^;{}]*\) \{/g))_.set(r[1]??r[2],e);const te=new RegExp(`\\b(?:${[..._.keys()].join("|")})\\b`,"g");function ne(e,t,r={}){const n=[],o=new Map,a=(i,l)=>{const c=r[i]??i,f=o.get(c);if(f==="done")return;if(f==="visiting")throw new Error(`Ground module cycle through '${c}'`);const m=t.get(c);if(!m)throw new Error(`Ground module '${c}' required by '${l}' is not registered`);o.set(c,"visiting");for(const g of m.requires)a(g,c);o.set(c,"done"),n.push(m)};for(const i of e)a(i,"pass");return n}const M=(e,t)=>new RegExp(`\\b(?:uniform|out)\\b[^;{}]*\\b${t}\\s*;`).test(e),oe=(e,t)=>new RegExp(`\\b${t}\\s*\\(`).test(e);function ae(e,t,r){const n=S(e.name),o=Q(e.name),a=`${o}Rect`,i=e.format!=="rgba8",l=i?"uvec4":"vec4";let c=M(r,o)?"":`uniform highp ${i?"usampler2D":"sampler2D"} ${o};
`;return t==="tile"?c+(oe(r,`t${n}`)?`${l} t${n}() {
  return texelFetch(${o}, bakePixel(), 0);
}
`:""):(M(r,a)||(c+=`uniform vec4 ${a};
`),c)}function se(e,t){const r=new Map;for(const n of e.passes.slice(0,t))for(const o of n.outputs??[])r.set(o.name,{output:o,kind:n.kind});return r}function ie(e,t){const r=e.passes[t],n=t===e.passes.length-1,o=r.outputs??[];if(n!==!o.length||n&&r.kind!=="tile")throw new Error(`Ground pass ${e.name}/${r.name}: only the last pass, a tile pass, writes the ground planes`);if(n&&r.skip)throw new Error(`Ground pass ${e.name}/${r.name}: the ground planes must be written for every tile`);if(o.length>A)throw new Error(`Ground pass ${e.name}/${r.name}: at most ${A} outputs`);const a=se(e,t),i=new Set(a.keys());for(const s of o){if(i.has(s.name))throw new Error(`Ground pass ${e.name}/${r.name} writes '${s.name}' more than once`);i.add(s.name)}const l=(r.reads??[]).map(s=>{const d=a.get(s);if(!d)throw new Error(`Ground pass ${e.name}/${r.name} reads '${s}', which no earlier pass writes`);if(r.kind==="world"&&d.kind==="tile")throw new Error(`World pass ${e.name}/${r.name} cannot read tile output '${s}'`);return d}),c=ne(r.modules,e.registry,e.substitute),f=new Set(c.flatMap(s=>s.inputs)),m=F([...c.map(s=>s.glsl),r.main].join(`
`));for(const s of m.matchAll(te))f.add(_.get(s[0]));const g=new Set([...f].flatMap(s=>[s,...J[s]??[]]));for(const s of g)if(!D.has(s))throw new Error(`No input section '${s}' in inputs.glsl`);const h=[...D].filter(([s])=>g.has(s)).map(([,s])=>s),y=f.size>0||l.some(s=>s.kind==="world"),u=n?V:o.map((s,d)=>M(m,`o${S(s.name)}`)?"":`layout(location = ${d}) out ${s.format==="rgba8"?"vec4":"uvec4"} o${S(s.name)};
`).join(""),p=[Z,W,u,y?re:"",...h,...l.map(s=>ae(s.output,s.kind,m)),...c.map(s=>`// module ${s.name}
${s.glsl}`),r.main].join(`
`),v=F(p);return{family:e.name,pass:r.name,index:t,kind:r.kind,final:n,outputs:o,reads:l,source:p,modules:c,inputs:f,samplers:$(v),strippedBytes:new TextEncoder().encode(v).byteLength}}function Be(e){return e.passes.map((t,r)=>ie(e,r))}function De(e){return new Set(e.flatMap(t=>[...t.inputs]))}class T extends j{constructor(t,r,n,o,a="allocate"){super(a,r,`Ground ${r} failed (${n}${o===void 0?"":`, WebGL 0x${o.toString(16)}`})`,H(t).generation,void 0,o),this.reason=n}}function le(e,t){const r=K(e,{filter:"nearest",...t});if(!r.ok)throw new T(e,t.owner,r.reason,r.code);return r}function E(e,t){const r=t.allocation;r.released||(!e.isContextLost()&&H(e).ledger.generation===r.generation&&e.deleteTexture(t.handle),r.release())}function ce(e){H(e).drainDebugErrors()}function ue(e,t,r,n=H(e).readDebugError()){if(e.isContextLost())throw new T(e,t,"lost",void 0,r);if(n!==e.NO_ERROR)throw new T(e,t,"storage",n,r)}const x=Math.fround,N=32768,de=1048576,he=3e4;function*fe(e,t){let r=e;yield r;for(let n=t;n>1&&n%2===0;n/=2){const o=n/2,a=new Float32Array(o*o);for(let i=0;i<a.length;i++){const l=2*(Math.floor(i/o)*n+i%o);a[i]=(r[l]+r[l+1]+r[l+n]+r[l+n+1])*.25,(i+1)%N===0&&(yield)}r=a,yield r}}function pe(e){let t=0;for(let r=e;r>1&&r%2===0;r/=2)t++;return t}function*me(e,t){let r=e;yield r;for(let n=t;n>=2;n=Math.floor(n/2)){const o=Math.floor(n/2),a=new Uint8Array(o*o*4),i=new Int32Array(o),l=new Int32Array(o),c=new Float32Array(o);let f=n===o*2;for(let u=0;u<o;u++){const p=Math.min(Math.max(x(x(x(x(u+.5)/o)*n)-.5),0),n-1),v=Math.trunc(p);i[u]=v*4,l[u]=Math.min(v+1,n-1)*4,c[u]=p-v,f&&=p===2*u+.5}const m=(u,p,v)=>x(u+x(x(p-u)*v)),g=Math.max(1,Math.floor(N/o)),h=n*4;let y=0;for(let u=0;u<o;u++){const p=i[u]*n,v=l[u]*n;if(f)for(let s=p,d=p+h;s<d;s+=8){const b=s+h;for(let w=0;w<4;w++)a[y++]=r[s+w]+r[s+w+4]+r[b+w]+r[b+w+4]+2>>2}else{const s=c[u];for(let d=0;d<o;d++){const b=i[d],w=l[d],C=c[d],R=p+b,k=p+w,B=v+b,q=v+w;for(let L=0;L<4;L++)a[y++]=Math.round(m(m(r[R+L],r[k+L],C),m(r[B+L],r[q+L],C),s))}}(u+1)%g===0&&(yield)}r=a,yield r}}const z={height:"r32f",cave:"r8ui",shore:"rg32f",coast:"r32f",lake:"rgba32f",lakeCoverage:"r8ui",forest:"rgba8ui",bank:"rgba8ui",occupation:"rgba8ui",landDetail:"rgba8ui",beach:"r8ui",landClass:"r8ui"},ve=Object.keys(z),xe=["height","cave","shore","coast","lake","lakeCoverage"],we=["forest","bank","occupation","landDetail","beach","landClass"],P=new WeakMap;let ge=0;function G(e){if(!e)return;const{data:t,x:r,y:n,width:o,n:a}=e;let i=P.get(t);return i===void 0&&P.set(t,i=++ge),`${i}:${r}:${n}:${o}:${a}`}function Me({source:e,heightEncoding:t}){return{terrain:[t.min,t.span,...xe.map(r=>G(e[r]))].join("|"),land:we.map(r=>G(e[r]))}}function Te(e,t){return e.terrain!==t.terrain}const U=new Set(["forest","bank","occupation","landDetail"]),I=e=>`u${e[0].toUpperCase()}${e.slice(1)}`;function O(e,t){return t?e==="height"?pe(t.n):U.has(e)?Math.floor(Math.log2(t.n)):0:0}function be(e,t){return t?e==="height"?fe(t.data,t.n):U.has(e)?me(t.data,t.n):[t.data]:[]}function ye(e,t=ve){const r={},{height:n}=e;for(const o of t){const a=e[o]??(o==="forest"||o==="bank"?e.forest??n:n);r[`${I(o)}Rect`]=[x(a.x),x(a.y),x(a.width),O(o,e[o])],o!=="height"&&(r[`uHas${o[0].toUpperCase()}${o.slice(1)}`]=e[o]?1:0)}return r.uHasForestField=e.forest||e.occupation||e.landDetail||e.beach?1:0,r.uBakeOrigin=[x(n.x),x(n.y)],r}function ke(e,t){switch(t){case"r8":return{format:e.RED,type:e.UNSIGNED_BYTE,channels:1};case"rg8":return{format:e.RG,type:e.UNSIGNED_BYTE,channels:2};case"rgba8":return{format:e.RGBA,type:e.UNSIGNED_BYTE,channels:4};case"r8ui":return{format:e.RED_INTEGER,type:e.UNSIGNED_BYTE,channels:1};case"rgba8ui":return{format:e.RGBA_INTEGER,type:e.UNSIGNED_BYTE,channels:4};case"r32f":return{format:e.RED,type:e.FLOAT,channels:1};case"rg32f":return{format:e.RG,type:e.FLOAT,channels:2};case"rgba32f":return{format:e.RGBA,type:e.FLOAT,channels:4};case"r32ui":return{format:e.RED_INTEGER,type:e.UNSIGNED_INT,channels:1};case"rgba32ui":return{format:e.RGBA_INTEGER,type:e.UNSIGNED_INT,channels:4}}}function Le(e,t,r){e.activeTexture(e.TEXTURE0),e.bindTexture(e.TEXTURE_2D,t),e.pixelStorei(e.UNPACK_ALIGNMENT,1),e.pixelStorei(e.UNPACK_ROW_LENGTH,0),e.pixelStorei(e.UNPACK_SKIP_PIXELS,0),e.pixelStorei(e.UNPACK_SKIP_ROWS,0),e.bindBuffer(e.PIXEL_UNPACK_BUFFER,null),e.pixelStorei(e.UNPACK_PREMULTIPLY_ALPHA_WEBGL,0),e.pixelStorei(e.UNPACK_FLIP_Y_WEBGL,0),e.pixelStorei(e.UNPACK_COLORSPACE_CONVERSION_WEBGL,e.NONE);try{r()}finally{e.pixelStorei(e.UNPACK_COLORSPACE_CONVERSION_WEBGL,e.BROWSER_DEFAULT_WEBGL),e.pixelStorei(e.UNPACK_ALIGNMENT,4),e.bindTexture(e.TEXTURE_2D,null)}}class _e{constructor(t){this.gl=t}cache=new Map;current;pending;stages;uploaded=!1;submissionCount=0;matches(t,r,n){return this.current?.context===t&&this.current.modules===r&&this.current.required===n}update(t,r,n,o){if(this.matches(t,r,n))return this.pending&&this.cancel(),!0;try{(this.pending?.context!==t||this.pending.modules!==r||this.pending.required!==n)&&this.configure(t,r,n);const a=this.pending;for(const i of a.requests.values())if(i.state==="failed")throw i.error;do{const i=this.stages.next();if(i.done)return this.flushUploads(),this.commit(a),!0;if(i.value===!1)break}while(performance.now()<o);return this.flushUploads(),!1}catch(a){try{this.flushUploads()}finally{this.cancel()}throw a}}configure(t,r,n){this.cancel();const o=ye(t.source,n);o.uBakeHeight=[x(t.heightEncoding.min),x(t.heightEncoding.span)];const a=new Map,i={context:t,modules:r,required:n,values:o,textures:new Map,requests:a,candidates:[]};this.pending=i;for(const l of r){if(Object.assign(o,l.uniforms(t)),!l.textures)continue;const c=l.textures(t);if(!("then"in c)){a.set(l,{state:"ready",data:c});continue}a.set(l,{state:"waiting"}),c.then(f=>{this.pending?.requests===a&&a.set(l,{state:"ready",data:f})},f=>{this.pending?.requests===a&&a.set(l,{state:"failed",error:f})})}this.stages=this.stage(i)}*stage(t){for(const r of t.required){const n=t.context.source[r],o=n?.n??1;yield*this.stageTexture(t,I(r),n?.data??r,z[r],o,o,O(r,n)+1,be(r,n),r)}for(const r of t.requests.keys()){let n=t.requests.get(r);for(;n.state==="waiting";)yield!1,n=t.requests.get(r);if(n.state==="failed")throw n.error;for(const{name:o,data:a,format:i,width:l,height:c}of n.data)yield*this.stageTexture(t,o,a,i,l,c,1,[a])}}*stageTexture(t,r,n,o,a,i,l,c,f){const m=`${o}:${a}:${i}:${l}`,g=this.cache.get(r);if(g?.from===n&&g.layout===m){t.textures.set(r,g);return}this.flushUploads();const h=this.gl,y=o.toUpperCase(),u=le(h,{owner:"bake:inputs",priority:"required",format:y,width:a,height:i,levels:l});this.submissionCount++,t.candidates.push(u),l>1&&this.submitUpload(u.handle,()=>{h.texParameteri(h.TEXTURE_2D,h.TEXTURE_MIN_FILTER,h.NEAREST_MIPMAP_NEAREST),h.texParameteri(h.TEXTURE_2D,h.TEXTURE_MAX_LEVEL,l-1)}),yield!0;const{format:p,type:v,channels:s}=ke(h,o);let d=0;for(const b of c){if(b===void 0){yield!0;continue}if(ArrayBuffer.isView(b)){const w=Math.max(1,a>>d),C=Math.max(1,i>>d),R=Math.max(1,Math.floor(de/(w*X[y])));for(let k=0;k<C;k+=R){const B=Math.min(R,C-k);this.submitUpload(u.handle,()=>h.texSubImage2D(h.TEXTURE_2D,d,0,k,w,B,p,v,b,k*w*s)),yield!0}}else this.submitUpload(u.handle,()=>h.texSubImage2D(h.TEXTURE_2D,d,0,0,p,v,b)),yield!0;d++}t.textures.set(r,{texture:u,from:n,layout:m,input:f,used:0})}submitUpload(t,r){this.uploaded||(ce(this.gl),this.uploaded=!0),Le(this.gl,t,r),this.submissionCount++}flushUploads(){this.uploaded&&(this.uploaded=!1,ue(this.gl,"bake:inputs","upload"))}commit(t){const r=performance.now();for(const n of this.current?.textures.values()??[])n.used=r;for(const[n,o]of this.cache){const a=t.textures.get(n),i=o.input&&o.from!==(t.context.source[o.input]?.data??o.input);(a?o!==a:i)&&(E(this.gl,o.texture),this.cache.delete(n))}for(const[n,o]of t.textures)o.used=r,this.cache.set(n,o);t.candidates.length=0,t.requests.clear(),this.current=t,this.pending=void 0,this.stages=void 0}cancel(){if(this.pending){for(const t of this.pending.candidates)E(this.gl,t);this.pending.candidates.length=0,this.pending.textures.clear(),this.pending.requests.clear()}this.pending=void 0,this.stages=void 0}reclaim(t,r){for(const[n,o]of this.cache)this.current?.textures.has(n)||this.pending?.textures.has(n)||!r&&t-o.used<he||(E(this.gl,o.texture),this.cache.delete(n))}texture(t){return this.current?.textures.get(t)?.texture.handle}uniforms(){return this.current?.values??Ce}dispose(){this.cancel();for(const{texture:t}of this.cache.values())E(this.gl,t);this.cache.clear(),this.current=void 0}}const Ce={};export{W as C,T as G,Be as a,le as b,_e as c,ue as d,De as e,Te as f,Me as g,ne as h,ee as i,He as j,Fe as k,Q as o,E as r,Se as w};
