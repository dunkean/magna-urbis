// Reads the Holding word set for land-paint (sampler uHolding0).

Holding holdingUnpack(ivec2 pixel) {
  uvec4 w = texelFetch(uHolding0, pixel, 0);
  vec2 cz = unpackHalf2x16(w.y);
  vec4 r = upk4(w.w);
  return Holding(vec3(unpackHalf2x16(w.x), cz.x), r.x, unpackHalf2x16(w.z), r.z > 0.5, r.y, cz.y);
}
