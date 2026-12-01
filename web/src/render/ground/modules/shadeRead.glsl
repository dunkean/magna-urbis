// crownShadeAt for land-cover: the shaded crown of this pixel from the land-crown-shade words (samplers uShade0..1).
// Where the crown passes were skipped (footprint >= CROWN_FOOTPRINT_LIMIT) crownVis is 0 for every stand and this is never called.

CrownShade crownShadeAt() {
  ivec2 pixel = bakePixel();
  uvec4 w0 = texelFetch(uShade0, pixel, 0), w1 = texelFetch(uShade1, pixel, 0);
  vec4 a = upk4(w0.x);
  return CrownShade(a.w > 0.5, a.x, a.y, a.z, vec3(unpackHalf2x16(w0.y), unpackHalf2x16(w0.z).x), unpackHalf2x16(w0.w), uintBitsToFloat(w1.x));
}
