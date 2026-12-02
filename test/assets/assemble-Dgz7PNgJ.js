/*! polygon-clipping 0.15.7
The MIT License (MIT)

Copyright (c) 2018 Mike Fogel <mike@fogel.ca> - covers everything not specially attributed to others below.

Copyright (c) 2016 Alexander Milevski <info@w8r.name> - covers all portions originally part of github:w8r/martinez, from which this project was forked on Febuary 2, 2018.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

*/const H=`// Shared bake API. Mirrors rust/crates/terrain/src/material/{planes.rs, tile.rs}.\r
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
`,L=`// Source grid accessors. Each mirrors the Rust sampler used on that grid (rust/crates/terrain/src/material/{source.rs, raster.rs, relief.rs, forest.rs ByteTexture, water/raster.rs}).\r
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
// WaterGrid::nearest, zero outside like unwrap_or_default; bytes / 255.\r
vec4 mLakePaint(vec2 world) {\r
  int n = textureSize(uLakeCoverage, 0).x;\r
  vec2 p = (world - uLakeCoverageRect.xy) / (uLakeCoverageRect.z / float(n));\r
  if (any(lessThan(p, vec2(0.0))) || any(greaterThanEqual(p, vec2(float(n))))) return vec4(0.0);\r
  float a = float(texelFetch(uLakeCoverage, ivec2(p), 0).r);\r
  return vec4(0.0, floor(a * 0.30 + 0.5), floor(a * 0.36 + 0.5), a) / 255.0;\r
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
`,S=`// Output of the final tile pass: the three RGBA8 ground planes of planes.rs encode().\r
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
`,T=(e,t,r="rgba32ui")=>Array.from({length:t},(o,a)=>({name:`${e}${a}`,format:r})),_=e=>e.map(t=>t.name);const C=`#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp sampler2DArray;
precision highp usampler2D;
`,R={forest:["bytes"],bank:["bytes"],occupation:["bytes"],landDetail:["bytes"]},v=e=>e[0].toUpperCase()+e.slice(1),B=e=>`u${v(e)}`;function p(e){return e.replace(/\/\/[^\n]*/g,"").replace(/\/\*[\s\S]*?\*\//g,"").replace(/\s+/g," ")}function z(e){return[...e.matchAll(/uniform\s+(?:(?:highp|mediump|lowp)\s+)?[iu]?sampler\w+\s+(\w+)/g)].map(t=>t[1])}function D(e=L){const t=e.split(/^\/\/ @input (\w+)\s*$/m),r=new Map;for(let o=1;o<t.length;o+=2)r.set(t[o],t[o+1]);return{preamble:t[0],sections:r}}const{preamble:$,sections:f}=D(),x=new Map;for(const[e,t]of f)if(e!=="bytes")for(const r of p(t).matchAll(/\buniform [^;]+? (\w+);|\b\w+ (\w+)\([^;{}]*\) \{/g))x.set(r[1]??r[2],e);const M=new RegExp(`\\b(?:${[...x.keys()].join("|")})\\b`,"g");function P(e,t,r={}){const o=[],a=new Map,c=(i,s)=>{const l=r[i]??i,u=a.get(l);if(u==="done")return;if(u==="visiting")throw new Error(`Ground module cycle through '${l}'`);const d=t.get(l);if(!d)throw new Error(`Ground module '${l}' required by '${s}' is not registered`);a.set(l,"visiting");for(const h of d.requires)c(h,l);a.set(l,"done"),o.push(d)};for(const i of e)c(i,"pass");return o}const w=(e,t)=>new RegExp(`\\b(?:uniform|out)\\b[^;{}]*\\b${t}\\s*;`).test(e),A=(e,t)=>new RegExp(`\\b${t}\\s*\\(`).test(e);function O(e,t,r){const o=v(e.name),a=B(e.name),c=`${a}Rect`,i=e.format!=="rgba8",s=i?"uvec4":"vec4";let l=w(r,a)?"":`uniform highp ${i?"usampler2D":"sampler2D"} ${a};
`;return t==="tile"?l+(A(r,`t${o}`)?`${s} t${o}() {
  return texelFetch(${a}, bakePixel(), 0);
}
`:""):(w(r,c)||(l+=`uniform vec4 ${c};
`),l)}function E(e,t){const r=new Map;for(const o of e.passes.slice(0,t))for(const a of o.outputs??[])r.set(a.name,{output:a,kind:o.kind});return r}function G(e,t){const r=e.passes[t],o=t===e.passes.length-1,a=r.outputs??[];if(o!==!a.length||o&&r.kind!=="tile")throw new Error(`Ground pass ${e.name}/${r.name}: only the last pass, a tile pass, writes the ground planes`);if(o&&r.skip)throw new Error(`Ground pass ${e.name}/${r.name}: the ground planes must be written for every tile`);if(a.length>4)throw new Error(`Ground pass ${e.name}/${r.name}: at most 4 outputs`);const c=E(e,t),i=new Set(c.keys());for(const n of a){if(i.has(n.name))throw new Error(`Ground pass ${e.name}/${r.name} writes '${n.name}' more than once`);i.add(n.name)}const s=(r.reads??[]).map(n=>{const m=c.get(n);if(!m)throw new Error(`Ground pass ${e.name}/${r.name} reads '${n}', which no earlier pass writes`);if(r.kind==="world"&&m.kind==="tile")throw new Error(`World pass ${e.name}/${r.name} cannot read tile output '${n}'`);return m}),l=P(r.modules,e.registry,e.substitute),u=new Set(l.flatMap(n=>n.inputs)),d=p([...l.map(n=>n.glsl),r.main].join(`
`));for(const n of d.matchAll(M))u.add(x.get(n[0]));const h=new Set([...u].flatMap(n=>[n,...R[n]??[]]));for(const n of h)if(!f.has(n))throw new Error(`No input section '${n}' in inputs.glsl`);const y=[...f].filter(([n])=>h.has(n)).map(([,n])=>n),k=u.size>0||s.some(n=>n.kind==="world"),F=o?S:a.map((n,m)=>w(d,`o${v(n.name)}`)?"":`layout(location = ${m}) out ${n.format==="rgba8"?"vec4":"uvec4"} o${v(n.name)};
`).join(""),g=[C,H,F,k?$:"",...y,...s.map(n=>O(n.output,n.kind,d)),...l.map(n=>`// module ${n.name}
${n.glsl}`),r.main].join(`
`),b=p(g);return{family:e.name,pass:r.name,index:t,kind:r.kind,final:o,outputs:a,reads:s,source:g,modules:l,inputs:u,samplers:z(b),strippedBytes:new TextEncoder().encode(b).byteLength}}function j(e){return e.passes.map((t,r)=>G(e,r))}function q(e){return new Set(e.flatMap(t=>[...t.inputs]))}export{j as a,_ as b,B as o,q as r,T as w};
