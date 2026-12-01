// relief.rs surfaces on A's HeightPyramid accessors (mHeightSurface = sample_level), the LandTile height taps,
// and the LandInputs site queries (water_at, root_is_dry) that both land and forest crowns need.
// hillshade.rs is the Paper relief (PaperRelief, paper normal) and is not used by the physical recipe.

// 1 when the inland lake raster feeds land (LandInputs::inland_water: water visible and lakes on).
uniform float uReliefInland;

struct Surface {
  float height;
  vec2 gradient;
};

// land.rs Site
struct Site {
  vec2 world;
  Surface surface;
  float tpi;
  float footprint;
  float shore;
  float openness;
};

Surface hLevel(vec2 world, int lod) {
  vec3 s = mHeightSurface(world, lod);
  return Surface(s.x, s.yz);
}

// LandTile::surface: the tile's pyramid level, reusing the level-0 surface when that is the lower level.
Surface tileSurface(vec2 world, Surface base, float footprint) {
  float lod = mHeightLodOf(footprint);
  int lower = int(lod);
  vec3 low = lower == 0 ? vec3(base.height, base.gradient) : mHeightSurface(world, lower);
  vec3 s = mHeightBlend(world, lower, fract(lod), low);
  return Surface(s.x, s.yz);
}

// LandTile::height (height only; the gradient of these taps is unused).
float tileHeight(vec2 world, float footprint) {
  float lod = mHeightLodOf(footprint);
  int lower = int(lod);
  float low = mHeightSurface(world, lower).x;
  if (fract(lod) <= 0.001 || lower == mHeightMipCount()) return low;
  return mix(low, mHeightSurface(world, lower + 1).x, fract(lod));
}

// LandInputs::water_at
float landWaterAt(vec2 world) {
  float sea = mHasCoast() ? clamp(mCoastCells(world) + 0.5, 0.0, 1.0) : 0.0;
  float inland = uHasLakeCoverage && uReliefInland > 0.0 ? mLakeLand(world) : 0.0;
  return max(sea, clamp(inland, 0.0, 1.0));
}

// LandInputs::root_is_dry
bool landRootIsDry(vec2 world) {
  return mHeightContains(world) && landWaterAt(world) < 0.05 && (mHasCoast() || mHeight(world) > 0.0);
}
