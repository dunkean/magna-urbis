// The packed ForestStand: three RGBA32UI words written by land-stand and read by land-cover (samplers uStand0..2).
// The stand height, needle shares and blend weights stay exact f32 (land-cover rebuilds radius, reveal and litter from them);
// the two colours and the zone weights are halves, which keeps the pass at three targets.

void standPack(ForestStand s, out uvec4 w0, out uvec4 w1, out uvec4 w2) {
  w0 = floatBitsToUint(vec4(s.height, s.needle, s.localNeedle, s.canopy));
  w1 = floatBitsToUint(vec4(s.meanCover, s.meanCanopy, s.meanHeight, s.snowMean));
  w2 = uvec4(packHalf2x16(s.albedo.xy), packHalf2x16(vec2(s.albedo.z, s.post.x)), packHalf2x16(s.meanColor.xy), packHalf2x16(vec2(s.meanColor.z, s.post.y)));
}
