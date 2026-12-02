// Reads the LandEnv words for land-ground (samplers uEnv0..1).

LandEnv envUnpack(ivec2 pixel) {
  uvec4 w0 = texelFetch(uEnv0, pixel, 0), w1 = texelFetch(uEnv1, pixel, 0);
  vec4 a = upk4(w0.x), b = upk4(w0.y), c = upk4(w0.z), d = upk4(w0.w), r = upk4(w1.x);
  vec2 tm = unpackHalf2x16(w1.y), sm2 = unpackHalf2x16(w1.z);
  Environment v;
  v.sand = a.x;
  v.bare = a.y;
  v.mineral = a.z;
  v.organic = a.w;
  v.rock = b.x;
  v.grass = b.y;
  v.snow = b.z;
  v.thinSnow = b.w;
  v.tone = c.x;
  v.wet = c.y;
  v.units = Landforms(c.z, c.w, d.x, d.y, d.z, d.w);
  v.regionalForest = r.xy;
  v.temperature = tm.x;
  v.moisture = tm.y;
  v.slope = sm2.x;
  v.mottle = sm2.y;
  v.clay = 0.0;
  v.perennial = 0.0;
  return LandEnv(v, r.z, r.w, upk4(w1.w).rgb);
}
