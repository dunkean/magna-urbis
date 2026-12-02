// The brushed Multiscale crown shading (forest.rs with brushes true): relief 0.25, no needle slope clamp, no leaf clump, and
// the crown colour times the brush ink packed by land-crowns in w1.z. Selected by the physical-looks family.
bool crownBrushed() {
  return uBrushCrowns > 0.0;
}

float crownInk() {
  return crownBrushed() ? unpackHalf2x16(texelFetch(uCrown1, bakePixel(), 0).z).x : 1.0;
}
