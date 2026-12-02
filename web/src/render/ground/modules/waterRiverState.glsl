// RiverTile::channel's result and its packing between the water-river pass and water-fresh (two RGBA32UI words of halves).
struct RiverChannel {
  float liquid, bed, pools, damp, dampRunning, bank, depth, foam, scour, bedInterior, freeze;
};

void riverChannelPack(RiverChannel c, out uvec4 a, out uvec4 b) {
  a = uvec4(packHalf2x16(vec2(c.liquid, c.bed)), packHalf2x16(vec2(c.pools, c.damp)), packHalf2x16(vec2(c.dampRunning, c.bank)), packHalf2x16(vec2(c.depth, c.foam)));
  b = uvec4(packHalf2x16(vec2(c.scour, c.bedInterior)), packHalf2x16(vec2(c.freeze, 0.0)), 0u, 0u);
}

RiverChannel riverChannelUnpack(uvec4 a, uvec4 b) {
  vec2 a0 = unpackHalf2x16(a.x), a1 = unpackHalf2x16(a.y), a2 = unpackHalf2x16(a.z), a3 = unpackHalf2x16(a.w), b0 = unpackHalf2x16(b.x);
  return RiverChannel(a0.x, a0.y, a1.x, a1.y, a2.x, a2.y, a3.x, a3.y, b0.x, b0.y, unpackHalf2x16(b.y).x);
}
