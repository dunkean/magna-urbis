// The crown outline style of land-crowns and land-crown-shade, chosen per family by its pass modules: this file is the plain
// outline (Satellite and every look without brushes, forest.rs Hit::add with brushes false); crownStyleBrush.glsl is the
// brushed Multiscale variant. Keeping the brush out of this file keeps Satellite's crown programs free of it.

// Hit::add: the anti-aliased coverage of the crown outline.
float crownAlpha(Crown c, vec2 world, float radius, float dist, float aa) {
  return clamp((radius - dist) / aa + 0.5, 0.0, 1.0);
}

// The fourth crown word (w1.z) carries no brush ink.
uint crownInkWord(Hit h) {
  return 0u;
}
