// The packed CrownShade: two RGBA32UI words written by land-crown-shade and read by land-cover (samplers uShade0..1).

void shadePack(CrownShade c, out uvec4 w0, out uvec4 w1) {
  w0 = uvec4(pk4(vec4(c.shown, c.nearFade, c.crownLeaf, c.has ? 1.0 : 0.0)), packHalf2x16(c.color.xy), packHalf2x16(vec2(c.color.z, 0.0)), packHalf2x16(c.slope));
  w1 = uvec4(floatBitsToUint(c.top), 0u, 0u, 0u);
}
