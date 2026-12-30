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
// with `rows` brush rows each (the texture's height over 4 * (1 + 2 + 4 + 8 + 16) px), so the atlas layout is the texture's.
vec4 paintAtlas(int level, Brush brush, vec2 local) {
  vec2 turned = vec2(local.x * brush.turn.x + local.y * brush.turn.y, local.y * brush.turn.x - local.x * brush.turn.y);
  vec2 uv = 0.5 + (brush.mirror ? turned.yx : turned) * brush.scale;
  if (any(lessThan(uv, vec2(0.0))) || any(greaterThanEqual(uv, vec2(1.0)))) return vec4(0.0);
  int cell = 4 << level;
  int rows = textureSize(uPaintedAtlas, 0).y / 124;
  ivec2 origin = ivec2(brush.index % 16 * cell, brush.index / 16 * cell + rows * 4 * ((1 << level) - 1));
  vec2 g = uv * float(cell) - 0.5, g0 = floor(g), t = g - g0;
  ivec2 a = origin + clamp(ivec2(g0), 0, cell - 1), b = origin + clamp(ivec2(g0) + 1, 0, cell - 1);
  vec4 p = texelFetch(uPaintedAtlas, a, 0), q = texelFetch(uPaintedAtlas, ivec2(b.x, a.y), 0), r = texelFetch(uPaintedAtlas, ivec2(a.x, b.y), 0), s = texelFetch(uPaintedAtlas, b, 0);
  vec4 top = p + (q - p) * t.x, bottom = r + (s - r) * t.x, texel = top + (bottom - top) * t.y;
  // The shade is stored weighted by coverage (vegetationAtlas.ts): straight shade for the laying.
  texel.x /= max(texel.w, 1.0 / 255.0);
  return texel;
}

// The same four brush factors as the raised trees in paintedTrees3d.
vec3 paintLeafColor(Brush brush, int color, float foliage) {
  return prmix(brush.tint * uPaintCrownTints[color], uPaintWood, (1.0 - foliage) * 0.32);
}

// Painter::crown: the tinted shade by coverage, then the ink (INK_WEIGHT 1.3; brushes drawn in black, the palette ink at half).
vec3 paintLay(vec3 color, vec3 leaf, vec4 texel, float opacity) {
  vec3 painted = prmix(color, leaf * texel.x, texel.w * opacity);
  return prmix(painted, uPaintCrownInk * 0.5, min(1.3 * texel.y, texel.w) * opacity);
}
