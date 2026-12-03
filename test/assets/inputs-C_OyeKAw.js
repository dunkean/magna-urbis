import{g as F,F as I}from"./i18n-29wAdNSk.js";import{G as q}from"./submission-CDAHvXs3.js";import{c as j}from"./targets-CP7_Pnu3.js";/*! polygon-clipping 0.15.7
The MIT License (MIT)

Copyright (c) 2018 Mike Fogel <mike@fogel.ca> - covers everything not specially attributed to others below.

Copyright (c) 2016 Alexander Milevski <info@w8r.name> - covers all portions originally part of github:w8r/martinez, from which this project was forked on Febuary 2, 2018.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

*/const X=`// Shared bake API. Mirrors rust/crates/terrain/src/material/{planes.rs, tile.rs}.\r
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
`,K=`// Source grid accessors. Each mirrors the Rust sampler used on that grid (rust/crates/terrain/src/material/{source.rs, raster.rs, relief.rs, forest.rs ByteTexture, water/raster.rs}).\r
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
`,W=`// Output of the final tile pass: the three RGBA8 ground planes of planes.rs encode().\r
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
`,Se=(e,r,t="rgba32ui")=>Array.from({length:r},(n,o)=>({name:`${e}${o}`,format:t})),Ce=e=>e.map(r=>r.name),T=4,Y=`#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp sampler2DArray;
precision highp usampler2D;
`,V={forest:["bytes"],bank:["bytes"],occupation:["bytes"],landDetail:["bytes"]},S=e=>e[0].toUpperCase()+e.slice(1),Z=e=>`u${S(e)}`;function C(e){return e.replace(/\/\/[^\n]*/g,"").replace(/\/\*[\s\S]*?\*\//g,"").replace(/\s+/g," ")}function Fe(e){return P(C(e))}function P(e){return[...e.matchAll(/uniform\s+(?:(?:highp|mediump|lowp)\s+)?[iu]?sampler\w+\s+(\w+)/g)].map(r=>r[1])}function J(e=K){const r=e.split(/^\/\/ @input (\w+)\s*$/m),t=new Map;for(let n=1;n<r.length;n+=2)t.set(r[n],r[n+1]);return{preamble:r[0],sections:t}}const{preamble:Q,sections:B}=J(),D=new Map;for(const[e,r]of B)if(e!=="bytes")for(const t of C(r).matchAll(/\buniform [^;]+? (\w+);|\b\w+ (\w+)\([^;{}]*\) \{/g))D.set(t[1]??t[2],e);const ee=new RegExp(`\\b(?:${[...D.keys()].join("|")})\\b`,"g");function re(e,r,t={}){const n=[],o=new Map,a=(i,l)=>{const c=t[i]??i,p=o.get(c);if(p==="done")return;if(p==="visiting")throw new Error(`Ground module cycle through '${c}'`);const d=r.get(c);if(!d)throw new Error(`Ground module '${c}' required by '${l}' is not registered`);o.set(c,"visiting");for(const f of d.requires)a(f,c);o.set(c,"done"),n.push(d)};for(const i of e)a(i,"pass");return n}const H=(e,r)=>new RegExp(`\\b(?:uniform|out)\\b[^;{}]*\\b${r}\\s*;`).test(e),te=(e,r)=>new RegExp(`\\b${r}\\s*\\(`).test(e);function ne(e,r,t){const n=S(e.name),o=Z(e.name),a=`${o}Rect`,i=e.format!=="rgba8",l=i?"uvec4":"vec4";let c=H(t,o)?"":`uniform highp ${i?"usampler2D":"sampler2D"} ${o};
`;return r==="tile"?c+(te(t,`t${n}`)?`${l} t${n}() {
  return texelFetch(${o}, bakePixel(), 0);
}
`:""):(H(t,a)||(c+=`uniform vec4 ${a};
`),c)}function oe(e,r){const t=new Map;for(const n of e.passes.slice(0,r))for(const o of n.outputs??[])t.set(o.name,{output:o,kind:n.kind});return t}function ae(e,r){const t=e.passes[r],n=r===e.passes.length-1,o=t.outputs??[];if(n!==!o.length||n&&t.kind!=="tile")throw new Error(`Ground pass ${e.name}/${t.name}: only the last pass, a tile pass, writes the ground planes`);if(n&&t.skip)throw new Error(`Ground pass ${e.name}/${t.name}: the ground planes must be written for every tile`);if(o.length>T)throw new Error(`Ground pass ${e.name}/${t.name}: at most ${T} outputs`);const a=oe(e,r),i=new Set(a.keys());for(const s of o){if(i.has(s.name))throw new Error(`Ground pass ${e.name}/${t.name} writes '${s.name}' more than once`);i.add(s.name)}const l=(t.reads??[]).map(s=>{const h=a.get(s);if(!h)throw new Error(`Ground pass ${e.name}/${t.name} reads '${s}', which no earlier pass writes`);if(t.kind==="world"&&h.kind==="tile")throw new Error(`World pass ${e.name}/${t.name} cannot read tile output '${s}'`);return h}),c=re(t.modules,e.registry,e.substitute),p=new Set(c.flatMap(s=>s.inputs)),d=C([...c.map(s=>s.glsl),t.main].join(`
`));for(const s of d.matchAll(ee))p.add(D.get(s[0]));const f=new Set([...p].flatMap(s=>[s,...V[s]??[]]));for(const s of f)if(!B.has(s))throw new Error(`No input section '${s}' in inputs.glsl`);const u=[...B].filter(([s])=>f.has(s)).map(([,s])=>s),g=p.size>0||l.some(s=>s.kind==="world"),v=n?W:o.map((s,h)=>H(d,`o${S(s.name)}`)?"":`layout(location = ${h}) out ${s.format==="rgba8"?"vec4":"uvec4"} o${S(s.name)};
`).join(""),x=[Y,X,v,g?Q:"",...u,...l.map(s=>ne(s.output,s.kind,d)),...c.map(s=>`// module ${s.name}
${s.glsl}`),t.main].join(`
`),w=C(x);return{family:e.name,pass:t.name,index:r,kind:t.kind,final:n,outputs:o,reads:l,source:x,modules:c,inputs:p,samplers:P(w),strippedBytes:new TextEncoder().encode(w).byteLength}}function Be(e){return e.passes.map((r,t)=>ae(e,t))}function He(e){return new Set(e.flatMap(r=>[...r.inputs]))}class M extends q{constructor(r,t,n,o,a="allocate"){super(a,t,`Ground ${t} failed (${n}${o===void 0?"":`, WebGL 0x${o.toString(16)}`})`,F(r).generation,void 0,o),this.reason=n}}function ie(e,r){const t=j(e,{filter:"nearest",...r});if(!t.ok)throw new M(e,r.owner,t.reason,t.code);return t}function E(e,r){const t=r.allocation;t.released||(!e.isContextLost()&&F(e).ledger.generation===t.generation&&e.deleteTexture(r.handle),t.release())}function se(e){F(e).drainDebugErrors()}function le(e,r,t,n=F(e).readDebugError()){if(e.isContextLost())throw new M(e,r,"lost",void 0,t);if(n!==e.NO_ERROR)throw new M(e,r,"storage",n,t)}const m=Math.fround,G=32768,ce=1048576,ue=3e4;function*de(e,r){let t=e;yield t;for(let n=r;n>1&&n%2===0;n/=2){const o=n/2,a=new Float32Array(o*o);for(let i=0;i<a.length;i++){const l=2*(Math.floor(i/o)*n+i%o);a[i]=(t[l]+t[l+1]+t[l+n]+t[l+n+1])*.25,(i+1)%G===0&&(yield)}t=a,yield t}}function he(e){let r=0;for(let t=e;t>1&&t%2===0;t/=2)r++;return r}function*fe(e,r){let t=e;yield t;for(let n=r;n>=2;n=Math.floor(n/2)){const o=Math.floor(n/2),a=new Uint8Array(o*o*4),i=d=>{const f=Math.min(Math.max(m(m(m(m(d+.5)/o)*n)-.5),0),n-1),u=Math.trunc(f);return[u,Math.min(u+1,n-1),m(f-u)]},l=(d,f,u)=>m(d+m(m(f-d)*u)),c=Array.from({length:o},(d,f)=>i(f)),p=Math.max(1,Math.floor(G/o));for(let d=0;d<o;d++){const[f,u,g]=i(d);for(let v=0;v<o;v++){const[x,w,s]=c[v];for(let h=0;h<4;h++){const b=t[(f*n+x)*4+h],y=t[(f*n+w)*4+h],L=t[(u*n+x)*4+h],R=t[(u*n+w)*4+h];a[(d*o+v)*4+h]=Math.round(l(l(b,y,s),l(L,R,s),g))}}(d+1)%p===0&&(yield)}t=a,yield t}}const $={height:"r32f",cave:"r8ui",shore:"rg32f",coast:"r32f",lake:"rg32f",lakeCoverage:"r8ui",forest:"rgba8ui",bank:"rgba8ui",occupation:"rgba8ui",landDetail:"rgba8ui",beach:"r8ui"},pe=Object.keys($),me=["height","cave","shore","coast","lake","lakeCoverage"],ve=["forest","bank","occupation","landDetail","beach"],_=new WeakMap;let xe=0;function A(e){if(!e)return;const{data:r,x:t,y:n,width:o,n:a}=e;let i=_.get(r);return i===void 0&&_.set(r,i=++xe),`${i}:${t}:${n}:${o}:${a}`}function Me({source:e,heightEncoding:r}){return{terrain:[r.min,r.span,...me.map(t=>A(e[t]))].join("|"),land:ve.map(t=>A(e[t]))}}function De(e,r){return e.terrain!==r.terrain}const N=new Set(["forest","bank","occupation","landDetail"]),U=e=>`u${e[0].toUpperCase()}${e.slice(1)}`;function z(e,r){return r?e==="height"?he(r.n):N.has(e)?Math.floor(Math.log2(r.n)):0:0}function we(e,r){return r?e==="height"?de(r.data,r.n):N.has(e)?fe(r.data,r.n):[r.data]:[]}function ge(e,r=pe){const t={},{height:n}=e;for(const o of r){const a=e[o]??(o==="forest"||o==="bank"?e.forest??n:n);t[`${U(o)}Rect`]=[m(a.x),m(a.y),m(a.width),z(o,e[o])],o!=="height"&&(t[`uHas${o[0].toUpperCase()}${o.slice(1)}`]=e[o]?1:0)}return t.uHasForestField=e.forest||e.occupation||e.landDetail||e.beach?1:0,t.uBakeOrigin=[m(n.x),m(n.y)],t}function be(e,r){switch(r){case"r8":return{format:e.RED,type:e.UNSIGNED_BYTE,channels:1};case"rg8":return{format:e.RG,type:e.UNSIGNED_BYTE,channels:2};case"rgba8":return{format:e.RGBA,type:e.UNSIGNED_BYTE,channels:4};case"r8ui":return{format:e.RED_INTEGER,type:e.UNSIGNED_BYTE,channels:1};case"rgba8ui":return{format:e.RGBA_INTEGER,type:e.UNSIGNED_BYTE,channels:4};case"r32f":return{format:e.RED,type:e.FLOAT,channels:1};case"rg32f":return{format:e.RG,type:e.FLOAT,channels:2};case"rgba32f":return{format:e.RGBA,type:e.FLOAT,channels:4};case"r32ui":return{format:e.RED_INTEGER,type:e.UNSIGNED_INT,channels:1};case"rgba32ui":return{format:e.RGBA_INTEGER,type:e.UNSIGNED_INT,channels:4}}}function ye(e,r,t){e.activeTexture(e.TEXTURE0),e.bindTexture(e.TEXTURE_2D,r),e.pixelStorei(e.UNPACK_ALIGNMENT,1),e.pixelStorei(e.UNPACK_ROW_LENGTH,0),e.pixelStorei(e.UNPACK_SKIP_PIXELS,0),e.pixelStorei(e.UNPACK_SKIP_ROWS,0),e.bindBuffer(e.PIXEL_UNPACK_BUFFER,null),e.pixelStorei(e.UNPACK_PREMULTIPLY_ALPHA_WEBGL,0),e.pixelStorei(e.UNPACK_FLIP_Y_WEBGL,0),e.pixelStorei(e.UNPACK_COLORSPACE_CONVERSION_WEBGL,e.NONE);try{t()}finally{e.pixelStorei(e.UNPACK_COLORSPACE_CONVERSION_WEBGL,e.BROWSER_DEFAULT_WEBGL),e.pixelStorei(e.UNPACK_ALIGNMENT,4),e.bindTexture(e.TEXTURE_2D,null)}}class Te{constructor(r){this.gl=r}cache=new Map;current;pending;stages;uploaded=!1;submissionCount=0;matches(r,t,n){return this.current?.context===r&&this.current.modules===t&&this.current.required===n}update(r,t,n,o){if(this.matches(r,t,n))return this.pending&&this.cancel(),!0;try{(this.pending?.context!==r||this.pending.modules!==t||this.pending.required!==n)&&this.configure(r,t,n);const a=this.pending;for(const i of a.requests.values())if(i.state==="failed")throw i.error;do{const i=this.stages.next();if(i.done)return this.flushUploads(),this.commit(a),!0;if(i.value===!1)break}while(performance.now()<o);return this.flushUploads(),!1}catch(a){try{this.flushUploads()}finally{this.cancel()}throw a}}configure(r,t,n){this.cancel();const o=ge(r.source,n);o.uBakeHeight=[m(r.heightEncoding.min),m(r.heightEncoding.span)];const a=new Map,i={context:r,modules:t,required:n,values:o,textures:new Map,requests:a,candidates:[]};this.pending=i;for(const l of t){if(Object.assign(o,l.uniforms(r)),!l.textures)continue;const c=l.textures(r);if(!("then"in c)){a.set(l,{state:"ready",data:c});continue}a.set(l,{state:"waiting"}),c.then(p=>{this.pending?.requests===a&&a.set(l,{state:"ready",data:p})},p=>{this.pending?.requests===a&&a.set(l,{state:"failed",error:p})})}this.stages=this.stage(i)}*stage(r){for(const t of r.required){const n=r.context.source[t],o=n?.n??1;yield*this.stageTexture(r,U(t),n?.data??t,$[t],o,o,z(t,n)+1,we(t,n),t)}for(const t of r.requests.keys()){let n=r.requests.get(t);for(;n.state==="waiting";)yield!1,n=r.requests.get(t);if(n.state==="failed")throw n.error;for(const{name:o,data:a,format:i,width:l,height:c}of n.data)yield*this.stageTexture(r,o,a,i,l,c,1,[a])}}*stageTexture(r,t,n,o,a,i,l,c,p){const d=`${o}:${a}:${i}:${l}`,f=this.cache.get(t);if(f?.from===n&&f.layout===d){r.textures.set(t,f);return}this.flushUploads();const u=this.gl,g=o.toUpperCase(),v=ie(u,{owner:"bake:inputs",priority:"required",format:g,width:a,height:i,levels:l});this.submissionCount++,r.candidates.push(v),l>1&&this.submitUpload(v.handle,()=>{u.texParameteri(u.TEXTURE_2D,u.TEXTURE_MIN_FILTER,u.NEAREST_MIPMAP_NEAREST),u.texParameteri(u.TEXTURE_2D,u.TEXTURE_MAX_LEVEL,l-1)}),yield!0;const{format:x,type:w,channels:s}=be(u,o);let h=0;for(const b of c){if(b===void 0){yield!0;continue}if(ArrayBuffer.isView(b)){const y=Math.max(1,a>>h),L=Math.max(1,i>>h),R=Math.max(1,Math.floor(ce/(y*I[g])));for(let k=0;k<L;k+=R){const O=Math.min(R,L-k);this.submitUpload(v.handle,()=>u.texSubImage2D(u.TEXTURE_2D,h,0,k,y,O,x,w,b,k*y*s)),yield!0}}else this.submitUpload(v.handle,()=>u.texSubImage2D(u.TEXTURE_2D,h,0,0,x,w,b)),yield!0;h++}r.textures.set(t,{texture:v,from:n,layout:d,input:p,used:0})}submitUpload(r,t){this.uploaded||(se(this.gl),this.uploaded=!0),ye(this.gl,r,t),this.submissionCount++}flushUploads(){this.uploaded&&(this.uploaded=!1,le(this.gl,"bake:inputs","upload"))}commit(r){const t=performance.now();for(const n of this.current?.textures.values()??[])n.used=t;for(const[n,o]of this.cache){const a=r.textures.get(n),i=o.input&&o.from!==(r.context.source[o.input]?.data??o.input);(a?o!==a:i)&&(E(this.gl,o.texture),this.cache.delete(n))}for(const[n,o]of r.textures)o.used=t,this.cache.set(n,o);r.candidates.length=0,r.requests.clear(),this.current=r,this.pending=void 0,this.stages=void 0}cancel(){if(this.pending){for(const r of this.pending.candidates)E(this.gl,r);this.pending.candidates.length=0,this.pending.textures.clear(),this.pending.requests.clear()}this.pending=void 0,this.stages=void 0}reclaim(r,t){for(const[n,o]of this.cache)this.current?.textures.has(n)||this.pending?.textures.has(n)||!t&&r-o.used<ue||(E(this.gl,o.texture),this.cache.delete(n))}texture(r){return this.current?.textures.get(r)?.texture.handle}uniforms(){return this.current?.values??ke}dispose(){this.cancel();for(const{texture:r}of this.cache.values())E(this.gl,r);this.cache.clear(),this.current=void 0}}const ke={};export{X as C,M as G,Be as a,ie as b,Te as c,le as d,He as e,De as f,Me as g,re as h,J as i,Fe as j,Ce as k,Z as o,E as r,Se as w};
