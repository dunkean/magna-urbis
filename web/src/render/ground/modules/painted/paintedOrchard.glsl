vec3 paintOrchard(vec3 fill, vec2 at, float fp) {
  float fade = 1.0 - sm(0.8, 2.8, fp);
  if (uPaintModelledTrees || fade <= 0.0 || !mHasLandDetail() || !rectContains(uLandDetailRect, at)) return fill;
  vec2 axis = orchardAxisAt(orchardHoldingAt(at));
  ivec2 cell = ivec2(floor(vec2(dot(at, axis), dot(at, vec2(-axis.y, axis.x))) / 8.0));
  float inside;
  int kind = mLandClass(at, inside) & 31;
  float foliage = uClimateSeason.y;
  float south = -1e20, shadow = 0.0;
  vec4 crown = vec4(0.0);
  vec3 leaf = vec3(0.0);
  for (int k = 0; k < 9 + uLoopZero; k++) {
    vec2 root;
    float radius;
    uint h;
    if (!orchardPoint(cell + ivec2(k % 3 - 1, k / 3 - 1), axis, kind, root, radius, h)) continue;
    vec2 p = (at - root) / radius;
    if (max(abs(p.x), abs(p.y)) > 1.8 || !orchardRooted(root, axis, radius)) continue;
    Brush brush = paintPick(3, 0.0, foliage, h);
    // Vary the shoulders of the brush around the planted point. Use the same
    // coordinates for the shadow so its silhouette follows the foliage.
    vec2 tilt = vec2(draw(h, 8), draw(h, 0)) * 2.0 - 1.0;
    vec2 side = clamp(p, -1.0, 1.0);
    p += tilt * (0.18 * side.yx * side.yx - 0.11 * side.xy * side.yx);
    int level = paintLevel(brush, radius, fp);
    shadow = max(shadow, paintAtlas(max(level - 1, 0), brush, p - PAINT_SHADE_SIDE).w);
    vec4 stamp = paintAtlas(level, brush, p);
    if (stamp.w > 0.0 && root.y > south) {
      south = root.y;
      crown = stamp;
      leaf = paintLeafColor(brush, int((h >> 24) & 3u), foliage);
    }
  }
  return paintLay(prmix(fill, uPaintCrownInk, fade * PAINT_SHADOW * shadow), leaf, crown, fade);
}
