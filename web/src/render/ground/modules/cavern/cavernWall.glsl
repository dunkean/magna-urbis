// cavern.rs wall(), Vault::sample and the floor wetness of render(). The vault section is built once per world and
// roof on the CPU (cavern.ts, Vault::new: distance sweeps over the whole mask) and sampled here.

uniform highp sampler2D uCavernVault;
uniform vec4 uCavernVaultRect; // the cave mask rectangle: origin, width, 0

// ScalarGrid::sample of the vault section (raster.rs Bilinear).
float cavernVault(vec2 world) {
  ivec4 c;
  vec2 f = bilinearAt(world, uCavernVaultRect, textureSize(uCavernVault, 0).x, c);
  return bilinearMix(texelFetch(uCavernVault, c.xy, 0).r, texelFetch(uCavernVault, c.zy, 0).r, texelFetch(uCavernVault, c.xw, 0).r, texelFetch(uCavernVault, c.zw, 0).r, f);
}

// cavern.rs AXES[i]: east, west, south, north.
vec2 cavernAxis(int i) {
  return i < 2 ? vec2(i == 0 ? 1.0 : -1.0, 0.0) : vec2(0.0, i == 2 ? 1.0 : -1.0);
}

// cavern.rs wall: (rock mass, rim light, ambient occlusion of the floor near walls).
vec3 cavernWall(vec2 world, float fp, float cell) {
  float raw = mCave(world);
  float edge = max(0.376 * fp / cell, 0.001);
  float rock = clamp((raw - 0.5) / edge + 0.5, 0.0, 1.0);
  float ledge = clamp(0.375 * 6.0 / cell, 0.02, 0.45);
  float rim = sm(0.5, 0.5 + ledge * 0.35, raw) * (1.0 - sm(0.5 + ledge * 0.35, 0.5 + ledge, raw)) * min(cell / fp * 0.25, 1.0);
  float occlusion = 0.0;
  if (rock < 1.0) {
    for (int i = 0; i < 4 + uLoopZero; i++) {
      vec2 a = cavernAxis(i);
      occlusion += 0.1875 * mCave(world + 1.5 * cell * a);
      occlusion += 0.0875 * mCave(world + 0.70710677 * 4.0 * cell * vec2(a.x - a.y, a.x + a.y));
    }
  }
  return vec3(rock, rim, min(occlusion, 1.0) * (1.0 - rock));
}

// render()'s wet_at: lake / sea water of the land inputs or a river (RiverTile::coverage).
float cavernWetAt(vec2 world, float fp) {
  return max(landWaterAt(world), waterRiverCoverage(world, fp));
}

// render()'s floor wetness: lake shores within a few pixels, or the water here.
float cavernWet(vec2 world, float fp, float wetAt) {
  float reach = clamp(30.0 / fp, 2.0, 24.0) * fp;
  float shore = 0.0;
  for (int i = 0; i < 4 + uLoopZero; i++) shore += landWaterAt(world + reach * cavernAxis(i));
  return min(max(shore * 0.4, 0.65 * wetAt), 1.0);
}
