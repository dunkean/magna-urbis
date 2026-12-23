// Source grid accessors. Each mirrors the Rust sampler used on that grid (rust/crates/terrain/src/material/{source.rs, raster.rs, relief.rs, forest.rs ByteTexture, water/raster.rs}).
// The assembler keeps the preamble plus the "@input" sections the program's modules declare.
// Raw access for ports that need other Rust queries: sampler u<Grid> (texelFetch, level 0 = the uploaded grid), uniform vec4 u<Grid>Rect = (origin x, origin y, width in metres, highest mip level),
// uniform bool uHas<Grid> (an absent grid is bound to a 1x1 zero texture). Byte grids are unsigned integer textures holding the exact bytes.

// raster.rs Bilinear::at: GL linear/clamp-to-edge addressing on an n x n grid of this world rectangle. Returns the fraction; c = (ix, iy, jx, jy).
vec2 bilinearAt(vec2 world, vec4 rect, int n, out ivec4 c) {
  vec2 p = clamp((world - rect.xy) / rect.z * float(n) - 0.5, 0.0, float(n - 1));
  ivec2 i = ivec2(p);
  c = ivec4(i, min(i + 1, ivec2(n - 1)));
  return p - vec2(i);
}

float bilinearMix(float a, float b, float c, float d, vec2 f) {
  return rmix(rmix(a, b, f.x), rmix(c, d, f.x), f.y);
}

vec4 bilinearMix4(vec4 a, vec4 b, vec4 c, vec4 d, vec2 f) {
  vec4 top = a + (b - a) * f.x;
  return top + (c + (d - c) * f.x - top) * f.y;
}

bool rectContains(vec4 rect, vec2 world) {
  return all(greaterThanEqual(world, rect.xy)) && all(lessThanEqual(world, rect.xy + rect.z));
}

// @input height
// relief.rs HeightPyramid: level 0 = controls, levels 1..uHeightRect.w = the f64 box-filtered mips, sampled with the uniform cubic B-spline.
uniform highp sampler2D uHeight;
uniform vec4 uHeightRect;

float mHeightCell() {
  return uHeightRect.z / float(textureSize(uHeight, 0).x);
}

int mHeightMipCount() {
  return int(uHeightRect.w);
}

bool mHeightContains(vec2 world) {
  return rectContains(uHeightRect, world);
}

// One spline row: x = value, y = x-derivative, summed in Rust's order.
vec2 heightRow(ivec4 cols, int row, int lod, vec4 wx, vec4 dx) {
  vec4 v = vec4(texelFetch(uHeight, ivec2(cols.x, row), lod).r, texelFetch(uHeight, ivec2(cols.y, row), lod).r, texelFetch(uHeight, ivec2(cols.z, row), lod).r, texelFetch(uHeight, ivec2(cols.w, row), lod).r);
  return vec2(v.x * wx.x + v.y * wx.y + v.z * wx.z + v.w * wx.w, v.x * dx.x + v.y * dx.y + v.z * dx.z + v.w * dx.w);
}

// HeightPyramid::sample_level: x = height, yz = gradient (metres per metre).
vec3 mHeightSurface(vec2 world, int lod) {
  int n = textureSize(uHeight, 0).x >> lod;
  float cell = mHeightCell() * float(1 << lod);
  vec2 g = (world - uHeightRect.xy) / cell - 0.5;
  vec2 f = floor(g);
  vec2 t = g - f;
  vec2 t2 = t * t;
  vec2 t3 = t2 * t;
  vec2 u = 1.0 - t;
  vec4 wx = vec4(u.x * u.x * u.x, 3.0 * t3.x - 6.0 * t2.x + 4.0, -3.0 * t3.x + 3.0 * t2.x + 3.0 * t.x + 1.0, t3.x) / 6.0;
  vec4 wy = vec4(u.y * u.y * u.y, 3.0 * t3.y - 6.0 * t2.y + 4.0, -3.0 * t3.y + 3.0 * t2.y + 3.0 * t.y + 1.0, t3.y) / 6.0;
  vec4 dx = vec4(-0.5 * u.x * u.x, 1.5 * t2.x - 2.0 * t.x, -1.5 * t2.x + t.x + 0.5, 0.5 * t2.x);
  vec4 dy = vec4(-0.5 * u.y * u.y, 1.5 * t2.y - 2.0 * t.y, -1.5 * t2.y + t.y + 0.5, 0.5 * t2.y);
  ivec2 i = ivec2(f) - 1;
  ivec4 cols = clamp(i.x + ivec4(0, 1, 2, 3), 0, n - 1);
  float height = 0.0;
  vec2 gradient = vec2(0.0);
  // Rolled (uLoopZero) so FXC compiles one row body per call site; rows pick their weights with a one-hot dot instead
  // of indexing, which D3D emulates.
  for (int j = 0; j < 4 + uLoopZero; j++) {
    vec4 pick = vec4(equal(ivec4(j), ivec4(0, 1, 2, 3)));
    float w = dot(wy, pick);
    vec2 r = heightRow(cols, clamp(i.y + j, 0, n - 1), lod, wx, dx);
    height += r.x * w;
    gradient += vec2(r.y * w, r.x * dot(dy, pick));
  }
  return vec3(height, gradient / cell);
}

// HeightPyramid::lod
float mHeightLodOf(float footprint) {
  return clamp(log2(max(footprint / mHeightCell(), 1.0)) - 0.5, 0.0, uHeightRect.w);
}

// HeightPyramid::blend_surface
vec3 mHeightBlend(vec2 world, int level, float blend, vec3 lower) {
  if (blend <= 0.001 || level == mHeightMipCount()) return lower;
  vec3 upper = mHeightSurface(world, level + 1);
  return vec3(rmix(lower.x, upper.x, blend), rmix(lower.y, upper.y, blend), rmix(lower.z, upper.z, blend));
}

// HeightPyramid::filtered
vec3 mHeightFiltered(vec2 world, float lod) {
  int level = int(lod);
  return mHeightBlend(world, level, fract(lod), mHeightSurface(world, level));
}

// HeightPyramid::level(world, 0).height
float mHeight(vec2 world) {
  return mHeightSurface(world, 0).x;
}

float mHeightLod(vec2 world, float footprint) {
  return mHeightFiltered(world, mHeightLodOf(footprint)).x;
}

// @input cave
// source.rs: R8 rock coverage as a ScalarGrid of byte / 255 (the wall is at 128).
uniform usampler2D uCave;
uniform vec4 uCaveRect;
uniform bool uHasCave;

bool mHasCave() {
  return uHasCave;
}

float mCave(vec2 world) {
  ivec4 c;
  vec2 f = bilinearAt(world, uCaveRect, textureSize(uCave, 0).x, c);
  return bilinearMix(float(texelFetch(uCave, c.xy, 0).r) / 255.0, float(texelFetch(uCave, c.zy, 0).r) / 255.0, float(texelFetch(uCave, c.xw, 0).r) / 255.0, float(texelFetch(uCave, c.zw, 0).r) / 255.0, f);
}

// @input shore
// raster.rs ShoreRing (channels 2 and 3 are zero at ingest): shore distance, open-water fraction.
uniform highp sampler2D uShore;
uniform vec4 uShoreRect;
uniform bool uHasShore;

bool mHasShore() {
  return uHasShore;
}

vec2 mShore(vec2 world) {
  ivec4 c;
  vec2 f = bilinearAt(world, uShoreRect, textureSize(uShore, 0).x, c);
  return bilinearMix4(texelFetch(uShore, c.xy, 0), texelFetch(uShore, c.zy, 0), texelFetch(uShore, c.xw, 0), texelFetch(uShore, c.zw, 0), f).xy;
}

// @input coast
// source.rs: signed sea distance in metres (positive at sea); coast_cells is the same grid times n / width, scaled per texel before interpolation.
uniform highp sampler2D uCoast;
uniform vec4 uCoastRect;
uniform bool uHasCoast;

bool mHasCoast() {
  return uHasCoast;
}

float mCoastScaled(vec2 world, float scale) {
  ivec4 c;
  vec2 f = bilinearAt(world, uCoastRect, textureSize(uCoast, 0).x, c);
  return bilinearMix(texelFetch(uCoast, c.xy, 0).r * scale, texelFetch(uCoast, c.zy, 0).r * scale, texelFetch(uCoast, c.xw, 0).r * scale, texelFetch(uCoast, c.zw, 0).r * scale, f);
}

float mCoast(vec2 world) {
  return mCoastScaled(world, 1.0);
}

float mCoastCells(vec2 world) {
  return mCoastScaled(world, float(textureSize(uCoast, 0).x) / uCoastRect.z);
}

// @input lake
// Lake shore control, distance, level in metres and the level's interpolation weight.
uniform highp sampler2D uLake;
uniform vec4 uLakeRect;
uniform bool uHasLake;

bool mHasLake() {
  return uHasLake;
}

vec4 mLake(vec2 world) {
  ivec4 c;
  vec2 f = bilinearAt(world, uLakeRect, textureSize(uLake, 0).x, c);
  return bilinearMix4(texelFetch(uLake, c.xy, 0), texelFetch(uLake, c.zy, 0), texelFetch(uLake, c.xw, 0), texelFetch(uLake, c.zw, 0), f);
}

// @input lakeCoverage
// source.rs lakeCoverage ingest: lake_land = ScalarGrid of byte / 255; lake_paint = premultiplied [0, round(a * 0.30), round(a * 0.36), a] read nearest (InlandWater::Painted).
uniform usampler2D uLakeCoverage;
uniform vec4 uLakeCoverageRect;
uniform bool uHasLakeCoverage;

float mLakeLand(vec2 world) {
  ivec4 c;
  vec2 f = bilinearAt(world, uLakeCoverageRect, textureSize(uLakeCoverage, 0).x, c);
  return bilinearMix(float(texelFetch(uLakeCoverage, c.xy, 0).r) / 255.0, float(texelFetch(uLakeCoverage, c.zy, 0).r) / 255.0, float(texelFetch(uLakeCoverage, c.xw, 0).r) / 255.0, float(texelFetch(uLakeCoverage, c.zw, 0).r) / 255.0, f);
}

// Painted inland water, zero outside. The coverage is the box-filtered lake outline, so its bilinear 0.5 level is the shore
// to a fraction of a cell; the alpha is that level antialiased over the pixel footprint. Read nearest, every grid cell drew a
// square step along the shore at close zoom.
vec4 mLakePaint(vec2 world, float footprint) {
  int n = textureSize(uLakeCoverage, 0).x;
  float cell = uLakeCoverageRect.z / float(n);
  vec2 p = (world - uLakeCoverageRect.xy) / cell;
  if (any(lessThan(p, vec2(0.0))) || any(greaterThanEqual(p, vec2(float(n))))) return vec4(0.0);
  // Sharpen the outline up close only: a pixel wider than a cell would find half a lake everywhere.
  float a = clamp((mLakeLand(world) - 0.5) * max(cell / max(footprint, 1e-3), 1.0) + 0.5, 0.0, 1.0);
  return vec4(0.0, 0.30 * a, 0.36 * a, a);
}

// @input bytes
// forest.rs ByteTexture: RGBA8 with Rust-built mips (levels 0..rect.w); bytes interpolate as floats, then divide by 255.
vec4 byteLevel(usampler2D t, vec4 rect, vec2 world, int lod) {
  ivec4 c;
  vec2 f = bilinearAt(world, rect, textureSize(t, 0).x >> lod, c);
  return bilinearMix4(vec4(texelFetch(t, c.xy, lod)), vec4(texelFetch(t, c.zy, lod)), vec4(texelFetch(t, c.xw, lod)), vec4(texelFetch(t, c.zw, lod)), f) / 255.0;
}

// ByteTexture::sample
vec4 byteSample(usampler2D t, vec4 rect, vec2 world, float lod) {
  lod = clamp(lod, 0.0, rect.w);
  vec4 low = byteLevel(t, rect, world, int(lod));
  float k = fract(lod);
  if (k == 0.0) return low;
  return low + (byteLevel(t, rect, world, int(lod) + 1) - low) * k;
}

float byteCell(usampler2D t, vec4 rect) {
  return rect.z / float(textureSize(t, 0).x);
}

// @input forest
// ForestField stand: cover, height / 50 m, needle share, tone.
uniform usampler2D uForest;
uniform vec4 uForestRect;
uniform bool uHasForest;

bool mHasForest() {
  return uHasForest;
}

vec4 mForestLevel(vec2 world, int lod) {
  return byteLevel(uForest, uForestRect, world, lod);
}

vec4 mForestSample(vec2 world, float lod) {
  return byteSample(uForest, uForestRect, world, lod);
}

vec4 mForest(vec2 world) {
  return mForestLevel(world, 0);
}

// @input bank
// ForestField bank: same extent as the stand (uBankRect = uForestRect); x, y offset bytes, width, area cover.
uniform usampler2D uBank;
uniform vec4 uBankRect;
uniform bool uHasBank;

bool mHasBank() {
  return uHasBank;
}

vec4 mBankLevel(vec2 world, int lod) {
  return byteLevel(uBank, uBankRect, world, lod);
}

vec4 mBankSample(vec2 world, float lod) {
  return byteSample(uBank, uBankRect, world, lod);
}

// Area cover at level zero.
float mBank(vec2 world) {
  return mBankLevel(world, 0).a;
}

// @input occupation
// ForestField occupation: signed open / wood distance bytes, class, clearing.
uniform usampler2D uOccupation;
uniform vec4 uOccupationRect;
uniform bool uHasOccupation;

bool mHasOccupation() {
  return uHasOccupation;
}

vec4 mOccupationLevel(vec2 world, int lod) {
  return byteLevel(uOccupation, uOccupationRect, world, lod);
}

vec4 mOccupationSample(vec2 world, float lod) {
  return byteSample(uOccupation, uOccupationRect, world, lod);
}

vec4 mOccupation(vec2 world) {
  return mOccupationLevel(world, 0);
}

// @input landDetail
// ForestField holdings: crop, double-angle row direction, signed strip-edge distance.
uniform usampler2D uLandDetail;
uniform vec4 uLandDetailRect;
uniform bool uHasLandDetail;

bool mHasLandDetail() {
  return uHasLandDetail;
}

vec4 mLandDetailLevel(vec2 world, int lod) {
  return byteLevel(uLandDetail, uLandDetailRect, world, lod);
}

vec4 mLandDetailSample(vec2 world, float lod) {
  return byteSample(uLandDetail, uLandDetailRect, world, lod);
}

vec4 mLandDetail(vec2 world) {
  return mLandDetailLevel(world, 0);
}

// @input beach
// forest.rs ForestField::beach_at: zero outside its rectangle, bytes interpolated then / 255.
uniform usampler2D uBeach;
uniform vec4 uBeachRect;
uniform bool uHasBeach;

bool mHasBeach() {
  return uHasBeach;
}

float mBeach(vec2 world) {
  if (!rectContains(uBeachRect, world)) return 0.0;
  ivec4 c;
  vec2 f = bilinearAt(world, uBeachRect, textureSize(uBeach, 0).x, c);
  return bilinearMix(float(texelFetch(uBeach, c.xy, 0).r), float(texelFetch(uBeach, c.zy, 0).r), float(texelFetch(uBeach, c.xw, 0).r), float(texelFetch(uBeach, c.zw, 0).r), f) / 255.0;
}

// @input landClass
// ui/landDetail.ts landClassRaster: the refined land-use class of the nearest texel (1 + style/landClasses.ts index, 0 none).
uniform usampler2D uLandClass;
uniform vec4 uLandClassRect;
uniform bool uHasLandClass;

// 1 + the terrace index in style/landClasses.ts (high bits carry strip detail).
bool terraceClass(int lc) { return (lc & 31) == 11; }

// The pixel's class and its distance inside that class's boundary (m): of the 2x2 texels around the pixel, the class with
// the largest bilinear share, whose 0.5 share is the boundary. The class looks fade in from it and the paddock fence
// follows it, so a class ends along a soft curve rather than in the grid's cell steps.
int mLandClass(vec2 world, out float inside) {
  inside = 0.0;
  if (!uHasLandClass || !rectContains(uLandClassRect, world)) return 0;
  int n = textureSize(uLandClass, 0).x;
  vec2 p = (world - uLandClassRect.xy) / uLandClassRect.z * float(n) - 0.5;
  vec2 f = fract(p);
  ivec2 a = clamp(ivec2(floor(p)), 0, n - 1), b = min(a + 1, n - 1);
  uvec4 c = uvec4(texelFetch(uLandClass, a, 0).r, texelFetch(uLandClass, ivec2(b.x, a.y), 0).r, texelFetch(uLandClass, ivec2(a.x, b.y), 0).r, texelFetch(uLandClass, b, 0).r);
  vec4 w = vec4(1.0 - f.x, f.x, 1.0 - f.x, f.x) * vec4(1.0 - f.y, 1.0 - f.y, f.y, f.y);
  uint lc = 0u;
  float best = 0.0;
  for (int k = 0; k < 4; k++) {
    float share = dot(w, vec4(equal(c, uvec4(c[k]))));
    if (share > best) {
      best = share;
      lc = c[k];
    }
  }
  inside = (best - 0.5) * uLandClassRect.z / float(n);
  return int(lc);
}
