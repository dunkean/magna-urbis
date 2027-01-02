// forestHit for the land-cover pass: the crown Hit of this pixel from the land-crowns words. Where land-crowns was skipped
// (footprint beyond uCrownLimit) crownVis is 0 for every stand and forestApply never calls this.

Hit forestHit(vec2 world, float fp) {
  ivec2 pixel = bakePixel();
  uvec4 w0 = texelFetch(uCrown0, pixel, 0), w1 = texelFetch(uCrown1, pixel, 0);
  vec2 cn = unpackHalf2x16(w0.z), rr = unpackHalf2x16(w0.w), ef = unpackHalf2x16(w1.y);
  int flags = int(ef.y + 0.5);
  Hit h;
  h.cover = cn.x;
  h.near = cn.y;
  h.has = (flags & 1) != 0;
  h.top = uintBitsToFloat(w0.y);
  h.relative = rr.x;
  h.slope = unpackHalf2x16(w1.x);
  h.projection = unpackHalf2x16(w1.w);
  h.crown.alive = h.has;
  h.crown.id = w0.x;
  h.crown.radius = rr.y;
  h.crown.edge = ef.x;
  h.crown.needle = (flags & 2) != 0;
  h.crown.riparian = (flags & 4) != 0;
  h.crown.species = flags >> 3;
  return h;
}
