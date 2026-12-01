// Reads the LandGround words for land-paint and land-cover (samplers uLand0..3).

LandGround landUnpack(ivec2 pixel) {
  uvec4 w0 = texelFetch(uLand0, pixel, 0), w1 = texelFetch(uLand1, pixel, 0), w2 = texelFetch(uLand2, pixel, 0), w3 = texelFetch(uLand3, pixel, 0);
  LandGround g;
  vec4 a = upk4(w0.z), b = upk4(w0.w), c = upk4(w1.x), d = upk4(w1.y);
  g.inside = c.x > 0.0;
  g.height = uintBitsToFloat(w0.x);
  g.landHeight = uintBitsToFloat(w0.y);
  g.woods = a.x;
  g.beach = a.y;
  g.flats = a.z;
  g.water = a.w;
  g.bare = b.x;
  g.wet = b.y;
  g.snow = b.z;
  g.grass = b.w;
  g.ao = c.x;
  g.tended = c.y;
  g.sand = c.z;
  g.roughness = c.w;
  g.mineral = d.x;
  g.moisture = d.y * 4.0;
  g.regionalForest = d.zw;
  vec2 o = unpackHalf2x16(w1.z), oc = unpackHalf2x16(w1.w), cl = unpackHalf2x16(w2.x), se = unpackHalf2x16(w2.y), sz = unpackHalf2x16(w2.z), mi = unpackHalf2x16(w2.w);
  g.open = vec3(o, oc.x);
  g.closed = vec3(oc.y, cl);
  g.sediment = vec3(se, sz.x);
  g.micro = vec3(sz.y, mi);
  vec2 ft = unpackHalf2x16(w3.x), n = unpackHalf2x16(w3.y);
  g.flr = ft.x;
  g.temperature = ft.y;
  g.normal = vec3(n, sqrt(max(1.0 - dot(n, n), 0.0)));
  g.surfaceGradient = unpackHalf2x16(w3.z);
  g.groundGradient = unpackHalf2x16(w3.w);
  return g;
}
