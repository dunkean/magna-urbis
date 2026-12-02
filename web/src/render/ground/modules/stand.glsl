// forest.rs stand queries shared by the ground stage and the forest stage (ForestField::stand, ForestTile::environment, bank_ribbon).

Stand standAt(vec2 world, float lod) {
  vec4 s = mForestSample(world, lod);
  vec4 art = uClimateArt[0];
  return Stand(min(s.x * art.x, 1.0), s.y * 50.0 * (zone() == 5 ? 0.35 : 1.0), mix(s.z, art.y, art.z), s.w, forestClimate());
}

// standAt at lod 0: one byte level, without the trilinear branch that ByteTexture::sample skips at an integer lod.
Stand standAt0(vec2 world) {
  vec4 s = mForestLevel(world, 0);
  vec4 art = uClimateArt[0];
  return Stand(min(s.x * art.x, 1.0), s.y * 50.0 * (zone() == 5 ? 0.35 : 1.0), mix(s.z, art.y, art.z), s.w, forestClimate());
}

float standCell() {
  return byteCell(uForest, uForestRect);
}

bool bankHere(vec2 world) {
  return mHasBank() && rectContains(uForestRect, world);
}

// ForestTile::bank_ribbon (the land bank input when no prefiltered ribbon is supplied).
float bankRibbon(vec2 world, float fp) {
  if (!bankHere(world)) return 0.0;
  return mBankSample(world, max(log2(max(fp, 0.02) / standCell()), 1.0)).a / 0.90;
}

// ForestTile::environment: (cover, foliage, needle) of the local stand.
vec3 forestEnvironment(vec2 world) {
  if (!mHasForest() || !rectContains(uForestRect, world)) return vec3(0.0, uClimateSeason.y, 0.0);
  Stand st = standAt0(world);
  return vec3(st.cover, foliage(st), st.needle);
}
