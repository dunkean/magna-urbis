// forest.rs ByteTexture::edge through holding_edge: signed holding-edge distance, or 1e9 where the raster says no edge is near.
float paintHoldingEdge(vec2 at) {
  if (!mHasOccupation() || !mHasLandDetail() || !rectContains(uLandDetailRect, at)) return 1e9;
  float edge = mLandDetailLevel(at, 0).b;
  return edge > 0.0 && edge < 1.0 ? (2.0 * edge - 1.0) * max(2.5 * byteCell(uLandDetail, uLandDetailRect), 6.0) : 1e9;
}

struct Brush {
  int index;
  vec2 turn;
  bool mirror;
  float scale;
  vec3 tint;
  float size; // crown size as a share of the woods lattice radius (vegetationMix.ts SIZES)
};

float paintFraction(uint bits, int shift) {
  return float((bits >> shift) & 255u) / 256.0;
}

// vegetationMix.ts vegetationPick: the family of the zone's table row, its brush, turn and tint. setting: 0 woods, 1 scrub,
// 2 marsh, 3 orchard, 4 hedge; a woods tree of needle share `needle` takes the zone's needle row (5).
Brush paintPick(int setting, float needle, float leaf, uint hash) {
  uint more = fhash(ivec3(int(hash), 7, 0), 0x7ee5u);
  int row = int(uPaintMix.x) + (setting == 0 && paintFraction(hash, 8) < needle ? 5 : setting);
  vec2 head = texelFetch(uPaintedFlora, ivec2(4, row), 0).xy;
  int count = int(head.x);
  float choice = paintFraction(hash, 16) * head.y;
  int family = int(texelFetch(uPaintedFlora, ivec2(count - 1, row), 0).x);
  for (int k = 0; k < 4 + uLoopZero; k++) {
    if (k >= count) break;
    vec2 entry = texelFetch(uPaintedFlora, ivec2(k, row), 0).xy;
    if (choice < entry.y) {
      family = int(entry.x);
      break;
    }
    choice -= entry.y;
  }
  // A bare tree keeps its summer family's size, as the 3D tree does.
  float size = texelFetch(uPaintedFlora, ivec2(1, PAINT_FAMILY_ROW + family), 0).a;
  if (texelFetch(uPaintedFlora, ivec2(0, PAINT_FAMILY_ROW + family), 0).w > 0.0 && uPaintMix.y > 0.0 && paintFraction(hash, 24) >= leaf) family = int(uPaintMix.z);
  vec4 data = texelFetch(uPaintedFlora, ivec2(0, PAINT_FAMILY_ROW + family), 0);
  float angle = (paintFraction(more, 8) - 0.5) * 0.6;
  return Brush(int(data.x) + int(more % uint(data.y)), vec2(cos(angle), sin(angle)), (more & 65536u) != 0u, data.z, texelFetch(uPaintedFlora, ivec2(1, PAINT_FAMILY_ROW + family), 0).rgb, size);
}

// Atlas::level: the level whose cell fits the crown's pixel size.
int paintLevel(Brush brush, float radius, float fp) {
  return clamp(int(max(pround(log2(radius / (fp * brush.scale) / 4.0)), 0.0)), 0, 4);
}

// Atlas::sample: (straight shade, ink, 0, coverage) of a brush at crown-local coordinates, bilinear within its cell. Levels are stacked
// with PAINT_ROWS brush rows each; `whole`: a fir at full size, stored under them (vegetationAtlas.ts withFirs).
vec4 paintAtlas(int level, Brush brush, vec2 local, bool whole) {
  vec2 turned = vec2(local.x * brush.turn.x + local.y * brush.turn.y, local.y * brush.turn.x - local.x * brush.turn.y);
  vec2 uv = 0.5 + (brush.mirror ? turned.yx : turned) * brush.scale;
  if (any(lessThan(uv, vec2(0.0))) || any(greaterThanEqual(uv, vec2(1.0)))) return vec4(0.0);
  int cell = whole ? PAINT_FIR_CELL : 4 << level;
  ivec2 origin = whole ? ivec2((brush.index & 1) * cell, PAINT_ROWS * 124) : ivec2(brush.index % 16 * cell, brush.index / 16 * cell + PAINT_ROWS * 4 * ((1 << level) - 1));
  vec2 g = uv * float(cell) - 0.5, g0 = floor(g), t = g - g0;
  ivec2 a = origin + clamp(ivec2(g0), 0, cell - 1), b = origin + clamp(ivec2(g0) + 1, 0, cell - 1);
  vec4 p = texelFetch(uPaintedAtlas, a, 0), q = texelFetch(uPaintedAtlas, ivec2(b.x, a.y), 0), r = texelFetch(uPaintedAtlas, ivec2(a.x, b.y), 0), s = texelFetch(uPaintedAtlas, b, 0);
  vec4 top = p + (q - p) * t.x, bottom = r + (s - r) * t.x, texel = top + (bottom - top) * t.y;
  // The shade is stored weighted by coverage (vegetationAtlas.ts): straight shade for the laying.
  texel.x /= max(texel.w, 1.0 / 255.0);
  return texel;
}

// One crown from above, laid as it is (leaf ready, cover in w): the painted volume of a leafy tree, the picture of a fir, or the brush.
// `part` 0: only the shadow's cover.
vec4 paintCrown(int part, Brush brush, int seed, vec2 p, vec3 leaf, vec4 snow, float radius, float fp) {
  int shape = brush.index >= 4 && brush.index < 8 ? -1 : drawnShape(brush.index);
  if (shape >= 0) {
    float pixel = fp / radius;
    DrawnHit hit = drawnAbove(shape, seed, p, pixel);
    if (part == 0 || hit.cover <= 0.0) return vec4(hit.cover);
    return vec4(drawnPaint(hit, 0, seed, drawnForm(shape).y, drawnWash(0, leaf, leaf), uPaintCrownInk, leaf, snow, DRAWN_SUN, pixel, radius), hit.cover);
  }
  bool fir = brush.index >= 4 && brush.index < 8;
  if (fir) brush.scale = 0.475; // the picture fills its cell but for a thin border
  int level = paintLevel(brush, radius, fp);
  vec4 t = paintAtlas(part == 0 ? max(level - 1, 0) : level, brush, p, fir && part == 1 && level == 4);
  float ink = min(1.3 * t.y, t.w) / max(t.w, 1.0 / 255.0);
  if (fir) leaf = drawnWash(0, leaf, leaf) * PAINT_FIR_LIGHT;
  return vec4(prmix(prmix(leaf, snow.rgb, snow.a) * t.x, uPaintCrownInk * 0.5, ink), t.w);
}

// The same four brush factors as the raised trees in paintedTrees3d.
vec3 paintLeafColor(Brush brush, int color, float foliage) {
  return prmix(brush.tint * uPaintCrownTints[color], uPaintWood, (1.0 - foliage) * 0.32);
}
