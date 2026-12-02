// Reads the ForestStand words for land-cover (samplers uStand0..2, layout in standPack.glsl).

ForestStand standUnpack(ivec2 pixel) {
  vec4 a = uintBitsToFloat(texelFetch(uStand0, pixel, 0)), b = uintBitsToFloat(texelFetch(uStand1, pixel, 0));
  uvec4 c = texelFetch(uStand2, pixel, 0);
  vec2 ab = unpackHalf2x16(c.y), mb = unpackHalf2x16(c.w);
  return ForestStand(vec3(unpackHalf2x16(c.x), ab.x), a.w, vec3(unpackHalf2x16(c.z), mb.x), b.x, a.x, a.y, a.z, b.y, b.z, b.w, vec2(ab.y, mb.y));
}
