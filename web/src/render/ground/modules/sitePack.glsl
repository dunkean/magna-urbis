// The packed LandSiteSub intermediate: four RGBA32UI words written by land-site and read by land-ground (samplers uSite0..3).
// Heights and rise keep f32; colours, gradients and signed fields are halves; unit shares are unorm8.

void sitePack(LandSiteSub s, out uvec4 w0, out uvec4 w1, out uvec4 w2, out uvec4 w3) {
  // Outside the height grid every word is zero; w3.w carries the rock cavity (it can exceed 1) and the inside flag.
  if (!s.inside) {
    w0 = w1 = w2 = w3 = uvec4(0u);
    return;
  }
  Substrate b = s.sub;
  w0 = uvec4(floatBitsToUint(s.base.height), floatBitsToUint(s.landHeight), floatBitsToUint(b.rise), pk4(vec4(b.woods, b.beach, b.flats, s.openness)));
  w1 = uvec4(pk4(vec4(s.water, b.streakWeight, b.strataWeight, 0.0)), packHalf2x16(b.open.xy), packHalf2x16(vec2(b.open.z, b.closed.x)), packHalf2x16(b.closed.yz));
  w2 = uvec4(packHalf2x16(b.sediment.xy), packHalf2x16(vec2(b.sediment.z, (1.0 - b.herbTone.x) / 0.19)), packHalf2x16(vec2(b.facetWeight, s.tpi)), packHalf2x16(b.rockSlope));
  w3 = uvec4(packHalf2x16(s.base.gradient), packHalf2x16(s.surfaceGradient), packHalf2x16(vec2(s.envTpi, min(s.shore, 65000.0))), packHalf2x16(vec2(b.rockCavity, 1.0)));
}
