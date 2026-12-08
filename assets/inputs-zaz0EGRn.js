import{aq as y,aR as j,Q as Y,aS as V}from"./urbanPack-BeSAPZDq.js";/*! polygon-clipping 0.15.7
The MIT License (MIT)

Copyright (c) 2018 Mike Fogel <mike@fogel.ca> - covers everything not specially attributed to others below.

Copyright (c) 2016 Alexander Milevski <info@w8r.name> - covers all portions originally part of github:w8r/martinez, from which this project was forked on Febuary 2, 2018.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

*/function H(e,r,t){if(e.isContextLost())return{ok:!1,reason:"lost"};const n=y(e),o=n.ledger.charge(r);if(!o)return{ok:!1,reason:"budget"};let a=null,i=!1;try{if(n.drainDebugErrors(),a=t.create(),!a)return{ok:!1,reason:e.isContextLost()?"lost":"create"};let l;try{l=t.make(a)}finally{t.unbind()}if(e.isContextLost()||o.generation!==n.ledger.generation)return{ok:!1,reason:"lost"};if(l)return{ok:!1,reason:l};const c=n.readDebugError();return c!==e.NO_ERROR?{ok:!1,reason:e.isContextLost()?"lost":"storage",code:c}:(i=!0,{ok:!0,handle:a,allocation:o})}finally{i||(a&&!e.isContextLost()&&o.generation===n.ledger.generation&&t.remove(a),o.release())}}const k=e=>Number.isSafeInteger(e)&&e>0;function Z(e,r){const t=r.array??r.layers!==void 0,n=t?e.TEXTURE_2D_ARRAY:e.TEXTURE_2D,o=r.levels??1,a=r.layers??1;return!k(r.width)||!k(r.height)||!k(a)||!k(o)||o>j(r.width,r.height)?{ok:!1,reason:"limits"}:H(e,r,{create:()=>e.createTexture(),make(i){const l=y(e).limits();if(r.width>l.maxTextureSize||r.height>l.maxTextureSize||t&&a>l.maxArrayLayers)return"limits";const c=r.filter==="nearest"?e.NEAREST:e.LINEAR;e.activeTexture(e.TEXTURE0),e.bindTexture(n,i),t?e.texStorage3D(n,o,e[r.format],r.width,r.height,a):e.texStorage2D(n,o,e[r.format],r.width,r.height),e.texParameteri(n,e.TEXTURE_MIN_FILTER,r.filter==="mipmap"?e.LINEAR_MIPMAP_LINEAR:c),e.texParameteri(n,e.TEXTURE_MAG_FILTER,c),e.texParameteri(n,e.TEXTURE_WRAP_S,e.CLAMP_TO_EDGE),e.texParameteri(n,e.TEXTURE_WRAP_T,e.CLAMP_TO_EDGE)},unbind:()=>e.bindTexture(n,null),remove:i=>e.deleteTexture(i)})}function Te(e,r){const t=r.samples??1;return!k(r.width)||!k(r.height)||!k(t)?{ok:!1,reason:"limits"}:H(e,r,{create:()=>e.createRenderbuffer(),make(n){const o=y(e).limits();if(r.width>o.maxRenderbufferSize||r.height>o.maxRenderbufferSize||t>o.maxSamples)return"limits";e.bindRenderbuffer(e.RENDERBUFFER,n),t>1?e.renderbufferStorageMultisample(e.RENDERBUFFER,t,e[r.format],r.width,r.height):e.renderbufferStorage(e.RENDERBUFFER,e[r.format],r.width,r.height)},unbind:()=>e.bindRenderbuffer(e.RENDERBUFFER,null),remove:n=>e.deleteRenderbuffer(n)})}function Be(e,r){return!Number.isSafeInteger(r.bytes)||r.bytes<0?{ok:!1,reason:"limits"}:H(e,r,{create:()=>e.createBuffer(),make(t){e.bindBuffer(r.target,t),e.bufferData(r.target,r.bytes,r.usage)},unbind:()=>e.bindBuffer(r.target,null),remove:t=>e.deleteBuffer(t)})}function _e(e,r){return e.isContextLost()?!1:(e.bindFramebuffer(e.FRAMEBUFFER,r),e.checkFramebufferStatus(e.FRAMEBUFFER)===e.FRAMEBUFFER_COMPLETE)}function De(e,r){const t=y(e),n=t.generation;return e.isContextLost()?e.CONTEXT_LOST_WEBGL:(t.drainDebugErrors(),r(),e.isContextLost()||t.generation!==n?e.CONTEXT_LOST_WEBGL:t.readDebugError())}const Q=`// Shared bake API. Mirrors rust/crates/terrain/src/material/{planes.rs, tile.rs}.\r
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
`,J=`// Source grid accessors. Each mirrors the Rust sampler used on that grid (rust/crates/terrain/src/material/{source.rs, raster.rs, relief.rs, forest.rs ByteTexture, water/raster.rs}).\r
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
// source.rs: lake shore field and distance, two floats per texel.\r
uniform highp sampler2D uLake;\r
uniform vec4 uLakeRect;\r
uniform bool uHasLake;\r
\r
bool mHasLake() {\r
  return uHasLake;\r
}\r
\r
vec2 mLake(vec2 world) {\r
  ivec4 c;\r
  vec2 f = bilinearAt(world, uLakeRect, textureSize(uLake, 0).x, c);\r
  return bilinearMix4(texelFetch(uLake, c.xy, 0), texelFetch(uLake, c.zy, 0), texelFetch(uLake, c.xw, 0), texelFetch(uLake, c.zw, 0), f).xy;\r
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
`,q=`// Output of the final tile pass: the three RGBA8 ground planes of planes.rs encode().\r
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
`,Me=(e,r,t="rgba32ui")=>Array.from({length:r},(n,o)=>({name:`${e}${o}`,format:t})),Ae=e=>e.map(r=>r.name),N=4,ee=`#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp sampler2DArray;
precision highp usampler2D;
`,re={forest:["bytes"],bank:["bytes"],occupation:["bytes"],landDetail:["bytes"]},T=e=>e[0].toUpperCase()+e.slice(1),te=e=>`u${T(e)}`;function B(e){return e.replace(/\/\/[^\n]*/g,"").replace(/\/\*[\s\S]*?\*\//g,"").replace(/\s+/g," ")}function He(e){return I(B(e))}function I(e){return[...e.matchAll(/uniform\s+(?:(?:highp|mediump|lowp)\s+)?[iu]?sampler\w+\s+(\w+)/g)].map(r=>r[1])}function ne(e=J){const r=e.split(/^\/\/ @input (\w+)\s*$/m),t=new Map;for(let n=1;n<r.length;n+=2)t.set(r[n],r[n+1]);return{preamble:r[0],sections:t}}const{preamble:oe,sections:D}=ne(),P=new Map;for(const[e,r]of D)if(e!=="bytes")for(const t of B(r).matchAll(/\buniform [^;]+? (\w+);|\b\w+ (\w+)\([^;{}]*\) \{/g))P.set(t[1]??t[2],e);const ae=new RegExp(`\\b(?:${[...P.keys()].join("|")})\\b`,"g");function ie(e,r,t={}){const n=[],o=new Map,a=(i,l)=>{const c=t[i]??i,h=o.get(c);if(h==="done")return;if(h==="visiting")throw new Error(`Ground module cycle through '${c}'`);const p=r.get(c);if(!p)throw new Error(`Ground module '${c}' required by '${l}' is not registered`);o.set(c,"visiting");for(const b of p.requires)a(b,c);o.set(c,"done"),n.push(p)};for(const i of e)a(i,"pass");return n}const M=(e,r)=>new RegExp(`\\b(?:uniform|out)\\b[^;{}]*\\b${r}\\s*;`).test(e),se=(e,r)=>new RegExp(`\\b${r}\\s*\\(`).test(e);function le(e,r,t){const n=T(e.name),o=te(e.name),a=`${o}Rect`,i=e.format!=="rgba8",l=i?"uvec4":"vec4";let c=M(t,o)?"":`uniform highp ${i?"usampler2D":"sampler2D"} ${o};
`;return r==="tile"?c+(se(t,`t${n}`)?`${l} t${n}() {
  return texelFetch(${o}, bakePixel(), 0);
}
`:""):(M(t,a)||(c+=`uniform vec4 ${a};
`),c)}function ce(e,r){const t=new Map;for(const n of e.passes.slice(0,r))for(const o of n.outputs??[])t.set(o.name,{output:o,kind:n.kind});return t}function ue(e,r){const t=e.passes[r],n=r===e.passes.length-1,o=t.outputs??[];if(n!==!o.length||n&&t.kind!=="tile")throw new Error(`Ground pass ${e.name}/${t.name}: only the last pass, a tile pass, writes the ground planes`);if(n&&t.skip)throw new Error(`Ground pass ${e.name}/${t.name}: the ground planes must be written for every tile`);if(o.length>N)throw new Error(`Ground pass ${e.name}/${t.name}: at most ${N} outputs`);const a=ce(e,r),i=new Set(a.keys());for(const s of o){if(i.has(s.name))throw new Error(`Ground pass ${e.name}/${t.name} writes '${s.name}' more than once`);i.add(s.name)}const l=(t.reads??[]).map(s=>{const d=a.get(s);if(!d)throw new Error(`Ground pass ${e.name}/${t.name} reads '${s}', which no earlier pass writes`);if(t.kind==="world"&&d.kind==="tile")throw new Error(`World pass ${e.name}/${t.name} cannot read tile output '${s}'`);return d}),c=ie(t.modules,e.registry,e.substitute),h=new Set(c.flatMap(s=>s.inputs)),p=B([...c.map(s=>s.glsl),t.main].join(`
`));for(const s of p.matchAll(ae))h.add(P.get(s[0]));const b=new Set([...h].flatMap(s=>[s,...re[s]??[]]));for(const s of b)if(!D.has(s))throw new Error(`No input section '${s}' in inputs.glsl`);const f=[...D].filter(([s])=>b.has(s)).map(([,s])=>s),E=h.size>0||l.some(s=>s.kind==="world"),u=n?q:o.map((s,d)=>M(p,`o${T(s.name)}`)?"":`layout(location = ${d}) out ${s.format==="rgba8"?"vec4":"uvec4"} o${T(s.name)};
`).join(""),m=[ee,Q,u,E?oe:"",...f,...l.map(s=>le(s.output,s.kind,p)),...c.map(s=>`// module ${s.name}
${s.glsl}`),t.main].join(`
`),v=B(m);return{family:e.name,pass:t.name,index:r,kind:t.kind,final:n,outputs:o,reads:l,source:m,modules:c,inputs:h,samplers:I(v),strippedBytes:new TextEncoder().encode(v).byteLength}}function Pe(e){return e.passes.map((r,t)=>ue(e,t))}function Ne(e){return new Set(e.flatMap(r=>[...r.inputs]))}class A extends Y{constructor(r,t,n,o,a="allocate"){super(a,t,`Ground ${t} failed (${n}${o===void 0?"":`, WebGL 0x${o.toString(16)}`})`,y(r).generation,void 0,o),this.reason=n}}function de(e,r){const t=Z(e,{filter:"nearest",...r});if(!t.ok)throw new A(e,r.owner,t.reason,t.code);return t}function C(e,r){const t=r.allocation;t.released||(!e.isContextLost()&&y(e).ledger.generation===t.generation&&e.deleteTexture(r.handle),t.release())}function fe(e){y(e).drainDebugErrors()}function he(e,r,t,n=y(e).readDebugError()){if(e.isContextLost())throw new A(e,r,"lost",void 0,t);if(n!==e.NO_ERROR)throw new A(e,r,"storage",n,t)}const x=Math.fround,$=32768,me=1048576,pe=3e4;function*ve(e,r){let t=e;yield t;for(let n=r;n>1&&n%2===0;n/=2){const o=n/2,a=new Float32Array(o*o);for(let i=0;i<a.length;i++){const l=2*(Math.floor(i/o)*n+i%o);a[i]=(t[l]+t[l+1]+t[l+n]+t[l+n+1])*.25,(i+1)%$===0&&(yield)}t=a,yield t}}function xe(e){let r=0;for(let t=e;t>1&&t%2===0;t/=2)r++;return r}function*we(e,r){let t=e;yield t;for(let n=r;n>=2;n=Math.floor(n/2)){const o=Math.floor(n/2),a=new Uint8Array(o*o*4),i=new Int32Array(o),l=new Int32Array(o),c=new Float32Array(o);let h=n===o*2;for(let u=0;u<o;u++){const m=Math.min(Math.max(x(x(x(x(u+.5)/o)*n)-.5),0),n-1),v=Math.trunc(m);i[u]=v*4,l[u]=Math.min(v+1,n-1)*4,c[u]=m-v,h&&=m===2*u+.5}const p=(u,m,v)=>x(u+x(x(m-u)*v)),b=Math.max(1,Math.floor($/o)),f=n*4;let E=0;for(let u=0;u<o;u++){const m=i[u]*n,v=l[u]*n;if(h)for(let s=m,d=m+f;s<d;s+=8){const g=s+f;for(let w=0;w<4;w++)a[E++]=t[s+w]+t[s+w+4]+t[g+w]+t[g+w+4]+2>>2}else{const s=c[u];for(let d=0;d<o;d++){const g=i[d],w=l[d],S=c[d],F=m+g,R=m+w,_=v+g,K=v+w;for(let L=0;L<4;L++)a[E++]=Math.round(p(p(t[F+L],t[R+L],S),p(t[_+L],t[K+L],S),s))}}(u+1)%b===0&&(yield)}t=a,yield t}}const O={height:"r32f",cave:"r8ui",shore:"rg32f",coast:"r32f",lake:"rg32f",lakeCoverage:"r8ui",forest:"rgba8ui",bank:"rgba8ui",occupation:"rgba8ui",landDetail:"rgba8ui",beach:"r8ui"},be=Object.keys(O),ge=["height","cave","shore","coast","lake","lakeCoverage"],ye=["forest","bank","occupation","landDetail","beach"],U=new WeakMap;let Ee=0;function G(e){if(!e)return;const{data:r,x:t,y:n,width:o,n:a}=e;let i=U.get(r);return i===void 0&&U.set(r,i=++Ee),`${i}:${t}:${n}:${o}:${a}`}function Ue({source:e,heightEncoding:r}){return{terrain:[r.min,r.span,...ge.map(t=>G(e[t]))].join("|"),land:ye.map(t=>G(e[t]))}}function Ge(e,r){return e.terrain!==r.terrain}const z=new Set(["forest","bank","occupation","landDetail"]),X=e=>`u${e[0].toUpperCase()}${e.slice(1)}`;function W(e,r){return r?e==="height"?xe(r.n):z.has(e)?Math.floor(Math.log2(r.n)):0:0}function Re(e,r){return r?e==="height"?ve(r.data,r.n):z.has(e)?we(r.data,r.n):[r.data]:[]}function ke(e,r=be){const t={},{height:n}=e;for(const o of r){const a=e[o]??(o==="forest"||o==="bank"?e.forest??n:n);t[`${X(o)}Rect`]=[x(a.x),x(a.y),x(a.width),W(o,e[o])],o!=="height"&&(t[`uHas${o[0].toUpperCase()}${o.slice(1)}`]=e[o]?1:0)}return t.uHasForestField=e.forest||e.occupation||e.landDetail||e.beach?1:0,t.uBakeOrigin=[x(n.x),x(n.y)],t}function Le(e,r){switch(r){case"r8":return{format:e.RED,type:e.UNSIGNED_BYTE,channels:1};case"rg8":return{format:e.RG,type:e.UNSIGNED_BYTE,channels:2};case"rgba8":return{format:e.RGBA,type:e.UNSIGNED_BYTE,channels:4};case"r8ui":return{format:e.RED_INTEGER,type:e.UNSIGNED_BYTE,channels:1};case"rgba8ui":return{format:e.RGBA_INTEGER,type:e.UNSIGNED_BYTE,channels:4};case"r32f":return{format:e.RED,type:e.FLOAT,channels:1};case"rg32f":return{format:e.RG,type:e.FLOAT,channels:2};case"rgba32f":return{format:e.RGBA,type:e.FLOAT,channels:4};case"r32ui":return{format:e.RED_INTEGER,type:e.UNSIGNED_INT,channels:1};case"rgba32ui":return{format:e.RGBA_INTEGER,type:e.UNSIGNED_INT,channels:4}}}function Se(e,r,t){e.activeTexture(e.TEXTURE0),e.bindTexture(e.TEXTURE_2D,r),e.pixelStorei(e.UNPACK_ALIGNMENT,1),e.pixelStorei(e.UNPACK_ROW_LENGTH,0),e.pixelStorei(e.UNPACK_SKIP_PIXELS,0),e.pixelStorei(e.UNPACK_SKIP_ROWS,0),e.bindBuffer(e.PIXEL_UNPACK_BUFFER,null),e.pixelStorei(e.UNPACK_PREMULTIPLY_ALPHA_WEBGL,0),e.pixelStorei(e.UNPACK_FLIP_Y_WEBGL,0),e.pixelStorei(e.UNPACK_COLORSPACE_CONVERSION_WEBGL,e.NONE);try{t()}finally{e.pixelStorei(e.UNPACK_COLORSPACE_CONVERSION_WEBGL,e.BROWSER_DEFAULT_WEBGL),e.pixelStorei(e.UNPACK_ALIGNMENT,4),e.bindTexture(e.TEXTURE_2D,null)}}class Ie{constructor(r){this.gl=r}cache=new Map;current;pending;stages;uploaded=!1;submissionCount=0;matches(r,t,n){return this.current?.context===r&&this.current.modules===t&&this.current.required===n}update(r,t,n,o){if(this.matches(r,t,n))return this.pending&&this.cancel(),!0;try{(this.pending?.context!==r||this.pending.modules!==t||this.pending.required!==n)&&this.configure(r,t,n);const a=this.pending;for(const i of a.requests.values())if(i.state==="failed")throw i.error;do{const i=this.stages.next();if(i.done)return this.flushUploads(),this.commit(a),!0;if(i.value===!1)break}while(performance.now()<o);return this.flushUploads(),!1}catch(a){try{this.flushUploads()}finally{this.cancel()}throw a}}configure(r,t,n){this.cancel();const o=ke(r.source,n);o.uBakeHeight=[x(r.heightEncoding.min),x(r.heightEncoding.span)];const a=new Map,i={context:r,modules:t,required:n,values:o,textures:new Map,requests:a,candidates:[]};this.pending=i;for(const l of t){if(Object.assign(o,l.uniforms(r)),!l.textures)continue;const c=l.textures(r);if(!("then"in c)){a.set(l,{state:"ready",data:c});continue}a.set(l,{state:"waiting"}),c.then(h=>{this.pending?.requests===a&&a.set(l,{state:"ready",data:h})},h=>{this.pending?.requests===a&&a.set(l,{state:"failed",error:h})})}this.stages=this.stage(i)}*stage(r){for(const t of r.required){const n=r.context.source[t],o=n?.n??1;yield*this.stageTexture(r,X(t),n?.data??t,O[t],o,o,W(t,n)+1,Re(t,n),t)}for(const t of r.requests.keys()){let n=r.requests.get(t);for(;n.state==="waiting";)yield!1,n=r.requests.get(t);if(n.state==="failed")throw n.error;for(const{name:o,data:a,format:i,width:l,height:c}of n.data)yield*this.stageTexture(r,o,a,i,l,c,1,[a])}}*stageTexture(r,t,n,o,a,i,l,c,h){const p=`${o}:${a}:${i}:${l}`,b=this.cache.get(t);if(b?.from===n&&b.layout===p){r.textures.set(t,b);return}this.flushUploads();const f=this.gl,E=o.toUpperCase(),u=de(f,{owner:"bake:inputs",priority:"required",format:E,width:a,height:i,levels:l});this.submissionCount++,r.candidates.push(u),l>1&&this.submitUpload(u.handle,()=>{f.texParameteri(f.TEXTURE_2D,f.TEXTURE_MIN_FILTER,f.NEAREST_MIPMAP_NEAREST),f.texParameteri(f.TEXTURE_2D,f.TEXTURE_MAX_LEVEL,l-1)}),yield!0;const{format:m,type:v,channels:s}=Le(f,o);let d=0;for(const g of c){if(g===void 0){yield!0;continue}if(ArrayBuffer.isView(g)){const w=Math.max(1,a>>d),S=Math.max(1,i>>d),F=Math.max(1,Math.floor(me/(w*V[E])));for(let R=0;R<S;R+=F){const _=Math.min(F,S-R);this.submitUpload(u.handle,()=>f.texSubImage2D(f.TEXTURE_2D,d,0,R,w,_,m,v,g,R*w*s)),yield!0}}else this.submitUpload(u.handle,()=>f.texSubImage2D(f.TEXTURE_2D,d,0,0,m,v,g)),yield!0;d++}r.textures.set(t,{texture:u,from:n,layout:p,input:h,used:0})}submitUpload(r,t){this.uploaded||(fe(this.gl),this.uploaded=!0),Se(this.gl,r,t),this.submissionCount++}flushUploads(){this.uploaded&&(this.uploaded=!1,he(this.gl,"bake:inputs","upload"))}commit(r){const t=performance.now();for(const n of this.current?.textures.values()??[])n.used=t;for(const[n,o]of this.cache){const a=r.textures.get(n),i=o.input&&o.from!==(r.context.source[o.input]?.data??o.input);(a?o!==a:i)&&(C(this.gl,o.texture),this.cache.delete(n))}for(const[n,o]of r.textures)o.used=t,this.cache.set(n,o);r.candidates.length=0,r.requests.clear(),this.current=r,this.pending=void 0,this.stages=void 0}cancel(){if(this.pending){for(const r of this.pending.candidates)C(this.gl,r);this.pending.candidates.length=0,this.pending.textures.clear(),this.pending.requests.clear()}this.pending=void 0,this.stages=void 0}reclaim(r,t){for(const[n,o]of this.cache)this.current?.textures.has(n)||this.pending?.textures.has(n)||!t&&r-o.used<pe||(C(this.gl,o.texture),this.cache.delete(n))}texture(r){return this.current?.textures.get(r)?.texture.handle}uniforms(){return this.current?.values??Fe}dispose(){this.cancel();for(const{texture:r}of this.cache.values())C(this.gl,r);this.cache.clear(),this.current=void 0}}const Fe={};export{Q as C,A as G,Pe as a,de as b,Z as c,Ie as d,De as e,_e as f,he as g,Ne as h,Te as i,Be as j,Ue as k,Ge as l,ie as m,ne as n,te as o,He as p,Ae as q,C as r,Me as w};
