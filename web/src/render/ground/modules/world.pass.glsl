// Pass "world": one texel per world-grid cell (bakeWorld() = texel centre, bakeFootprint() = texel size), half floats packed
// into an RGBA32UI and an RG32UI word (layout in world.glsl).
// fbm at footprint 0 keeps every octave: tile footprints stay below the smallest octave's fade start (scale / 8 >= 625 m) at Satellite zooms.
// Outputs oWorld0..1 are declared by the assembler (integer world textures, NEAREST, read with world.glsl's bilinear).

void main() {
  vec2 w = bakeWorld();
  uint seed = landSeed();
  // land.rs substrate: regional, regional2, province, reach (salts +1, +2, +6, +7). One fbm call site.
  const vec4 FBM[4] = vec4[4](vec4(64000.0, 4.0, 1.0, 0.0), vec4(48000.0, 4.0, 2.0, 1.0), vec4(900000.0, 3.0, 6.0, 0.0), vec4(20000.0, 3.0, 7.0, 0.0));
  vec4 tones;
  for (int i = 0; i < 4 + uLoopZero; i++) {
    vec3 p = FBM[i].w > 0.0 ? vec3(w.x + 5101.0, w.y - 2297.0, 3313.0) : vec3(w, 0.0);
    tones[i] = tone(fbm(p, FBM[i].x, int(FBM[i].y), 0.0, seed + uint(FBM[i].z)));
  }
  // Lithology bands (salts +21..+23); environment province with its seed offset (salts +601, +607).
  vec3 offset = vec3(uvec3(seed, seed >> 8, seed >> 16) & 255u) * 0.37;
  vec4 lith;
  for (int i = 0; i < 3 + uLoopZero; i++) lith[i] = planeNoise(w / (i == 0 ? 9000.0 : i == 1 ? 6100.0 : 1900.0), seed + uint(21 + i)).x;
  lith.w = 0.72 * noise3(vec3(w / 180000.0 + offset.xy, offset.z), seed + 601u) + 0.28 * noise3(vec3(w / 690000.0 + offset.xy, offset.z), seed + 607u);
  // Environment mosaic (salts +613, +617) and mottle (+701), unfaded.
  vec4 mosaic = vec4(0.0);
  for (int i = 0; i < 3 + uLoopZero; i++) mosaic[i] = noise3(vec3(w / (i == 0 ? 2400.0 : i == 1 ? 670.0 : 900.0), 0.0), seed + uint(i == 0 ? 613 : i == 1 ? 617 : 701));
  oWorld0 = uvec4(packHalf2x16(tones.xy), packHalf2x16(tones.zw), packHalf2x16(lith.xy), packHalf2x16(vec2(lith.z, 0.0)));
  oWorld1 = uvec4(packHalf2x16(vec2(lith.w, mosaic.x)), packHalf2x16(mosaic.yz), 0u, 0u);
}
