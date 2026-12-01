// Reads the LandSiteSub words for land-ground (samplers uSite0..3).

LandSiteSub siteUnpack(ivec2 pixel) {
  uvec4 w0 = texelFetch(uSite0, pixel, 0), w1 = texelFetch(uSite1, pixel, 0), w2 = texelFetch(uSite2, pixel, 0), w3 = texelFetch(uSite3, pixel, 0);
  LandSiteSub s;
  vec2 ci = unpackHalf2x16(w3.w);
  s.inside = ci.y > 0.5;
  vec4 a = upk4(w0.w), c = upk4(w1.x);
  vec2 o = unpackHalf2x16(w1.y), oc = unpackHalf2x16(w1.z), sr = unpackHalf2x16(w2.y), ft = unpackHalf2x16(w2.z), et = unpackHalf2x16(w3.z);
  s.base = Surface(uintBitsToFloat(w0.x), unpackHalf2x16(w3.x));
  s.landHeight = uintBitsToFloat(w0.y);
  s.surfaceGradient = unpackHalf2x16(w3.y);
  s.tpi = ft.y;
  s.envTpi = et.x;
  // Shores beyond the half range stand for Rust's 1e9 "no shore"; every use saturates far below it.
  s.shore = et.y >= 65000.0 ? 1e9 : et.y;
  s.openness = a.w;
  s.water = c.x;
  Substrate b;
  b.open = vec3(o, oc.x);
  b.closed = vec3(oc.y, unpackHalf2x16(w1.w));
  b.woods = a.x;
  b.sediment = vec3(unpackHalf2x16(w2.x), sr.x);
  b.beach = a.y;
  b.flats = a.z;
  b.herbTone = 1.0 - sr.y * vec3(0.19, 0.07, 0.0);
  b.rise = uintBitsToFloat(w0.z);
  b.streakWeight = c.y;
  b.facetWeight = ft.x;
  b.strataWeight = c.z;
  b.rockSlope = unpackHalf2x16(w2.w);
  b.rockCavity = ci.x;
  s.sub = b;
  return s;
}
