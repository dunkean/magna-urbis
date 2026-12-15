// Tile pass "painted-ground": Painter::sample up to the trees, into two RGBA32UI words.
// pground0: albedo r, g | albedo b, beach (halves) | surface height (f32) | gradient (halves). pground1: holding edge (f32, 1e9 none) | flags (1 outside, 2 sea) | snow (f32) | orchard share (f32).
void main() {
  PaintedGround g = paintedGround(bakeWorld(), bakeFootprint());
  oPground0 = uvec4(packHalf2x16(g.albedo.rg), packHalf2x16(vec2(g.albedo.b, g.beach)), floatBitsToUint(g.height), packHalf2x16(g.gradient));
  oPground1 = uvec4(floatBitsToUint(g.edge), uint(g.outside) | uint(g.sea) << 1, floatBitsToUint(g.snow), floatBitsToUint(g.orchard));
}
