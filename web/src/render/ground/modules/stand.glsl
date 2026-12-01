// forest.rs stand queries shared by the ground stage and the forest stage (ForestField::stand, ForestTile::environment, bank_ribbon).

struct Climate {
  float humid;
  float cold;
  float dry;
  float trop;
  vec3 kind; // mediterranean, tropical forest, savanna
};

Climate forestClimate() {
  float t = temperature();
  float humid = rainfall() / max(20.0 * t + 280.0, 120.0);
  float dry = 1.0 - sm(0.8, 2.0, humid);
  float trop = sm(13.0, 19.0, t - 6.0);
  float savanna = trop * sm(0.3, 0.6, dry);
  return Climate(humid, 1.0 - sm(8.0, 16.0, t + 6.0), dry, trop, vec3((1.0 - trop) * sm(10.0, 14.0, t) * sm(0.35, 0.7, dry), trop - savanna, savanna));
}

struct Stand {
  float cover;
  float height;
  float needle;
  float tone;
  Climate climate;
};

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

float foliage(Stand st) {
  return mix(uClimateSeason.y, 1.0, st.needle * (1.0 - uClimateYear.y));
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
