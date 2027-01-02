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
  for (int k = 0; k < 9 + uLoopZero; k++) {
    vec2 root;
    float radius;
    uint h;
    if (!orchardPoint(cell + ivec2(k % 3 - 1, k / 3 - 1), axis, kind, root, radius, h)) continue;
    vec2 p = (at - root) / radius;
    if (max(abs(p.x), abs(p.y)) > 1.8 || !orchardRooted(root, axis, radius)) continue;
    Brush brush = paintPick(3, 0.0, foliage, h);
    vec3 leaf = paintLeafColor(brush, int((h >> 24) & 3u), foliage);
    vec4 stamp = vec4(0.0);
    for (int j = 0; j < 2 + uLoopZero; j++) {
      stamp = paintCrown(j, brush, int((h >> 8) & 255u), j == 0 ? p - PAINT_SHADE_SIDE : p, leaf, vec4(0.0), radius, fp);
      if (j == 0) shadow = max(shadow, stamp.w);
    }
    if (stamp.w > 0.0 && root.y > south) {
      south = root.y;
      crown = stamp;
    }
  }
  return prmix(prmix(fill, uPaintCrownInk, fade * PAINT_SHADOW * shadow), crown.rgb, crown.w * fade);
}
