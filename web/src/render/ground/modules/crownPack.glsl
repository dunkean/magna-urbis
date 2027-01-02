// The packed crown Hit: two RGBA32UI words written by land-crowns (samplers uCrown0..1). Only the fields the forest stage reads.

void crownPack(Hit h, out uvec4 w0, out uvec4 w1) {
  float flags = (h.has ? 1.0 : 0.0) + (h.crown.needle ? 2.0 : 0.0) + (h.crown.riparian ? 4.0 : 0.0) + 8.0 * float(h.crown.species);
  w0 = uvec4(h.has ? h.crown.id : 0u, floatBitsToUint(h.has ? h.top : 0.0), packHalf2x16(vec2(h.cover, h.near)), packHalf2x16(vec2(h.relative, h.crown.radius)));
  w1 = uvec4(packHalf2x16(h.slope), packHalf2x16(vec2(h.crown.edge, flags)), crownInkWord(h), packHalf2x16(h.projection));
}
