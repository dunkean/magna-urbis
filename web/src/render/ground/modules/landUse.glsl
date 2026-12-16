// forest.rs occupation ByteTexture queries shared by every land stage (ForestField::occupation, ByteTexture::classes, occupation.rs tended_share).
// Class ids: 1 field, 2 meadow, 3 pasture, 4 orchard, 5 garden, 6 heath, 7 town, 8 building, 9 lane, 10 marsh, 11 farmstead clearing, 12 hard.

struct Occupation {
  float open;
  float woods;
  float cell;
  int cls;
  bool clearing;
  bool rootless;
  // Signed root exclusion distance (m, positive outside every way, farm, clearing and lane): placementRoomKeeps.
  float room;
};

// ByteTexture::classes: bilinear weights of the four nearest level-0 class bytes. Each class sums its corners with constant
// indices: accumulating into c[class] made an indexable temporary array, which FXC (D3D11) compiles slowly.
// Satellite marks vacant peripheral land in the high bit of the town class.
// Filter it with the same four samples as the plot, without changing cover or tree placement.
float[13] occClasses(vec2 world, out float vacantTown) {
  ivec4 q;
  vec2 f = bilinearAt(world, uOccupationRect, textureSize(uOccupation, 0).x, q);
  ivec4 cls = ivec4(uvec4(texelFetch(uOccupation, q.xy, 0).b, texelFetch(uOccupation, q.zy, 0).b, texelFetch(uOccupation, q.xw, 0).b, texelFetch(uOccupation, q.zw, 0).b));
  vec4 w = vec4((1.0 - f.x) * (1.0 - f.y), f.x * (1.0 - f.y), (1.0 - f.x) * f.y, f.x * f.y);
  vacantTown = dot(w, vec4(cls >> 7));
  cls = min(cls & 127, 12);
  return float[13](dot(w, vec4(equal(cls, ivec4(0)))), dot(w, vec4(equal(cls, ivec4(1)))), dot(w, vec4(equal(cls, ivec4(2)))), dot(w, vec4(equal(cls, ivec4(3)))), dot(w, vec4(equal(cls, ivec4(4)))), dot(w, vec4(equal(cls, ivec4(5)))), dot(w, vec4(equal(cls, ivec4(6)))), dot(w, vec4(equal(cls, ivec4(7)))), dot(w, vec4(equal(cls, ivec4(8)))), dot(w, vec4(equal(cls, ivec4(9)))), dot(w, vec4(equal(cls, ivec4(10)))), dot(w, vec4(equal(cls, ivec4(11)))), dot(w, vec4(equal(cls, ivec4(12)))));
}

float[13] occClasses(vec2 world) {
  float ignored;
  return occClasses(world, ignored);
}

// The kind of a holding where the class texels around it hold none: the field, orchard and garden shares of the 4 x 4
// class texels around the point, field alone when none is cultivated. The holdings raster draws each holding to its polygon
// limit, but the class grid is coarser and lanes overwrite every cell they cross, so a holding beside a lane reaches past
// its last cultivated texel; gated on those texels, its limit followed their cells, a staircase along every lane.
vec3 cultivatedAround(vec2 world) {
  ivec4 q;
  bilinearAt(world, uOccupationRect, textureSize(uOccupation, 0).x, q);
  int last = textureSize(uOccupation, 0).x - 1;
  vec3 kinds = vec3(0.0);
  for (int k = 0; k < 16 + uLoopZero; k++) {
    uint cls = texelFetch(uOccupation, clamp(q.xy + ivec2((k & 3) - 1, (k >> 2) - 1), 0, last), 0).b;
    kinds += vec3(cls == 1u, cls == 4u, cls == 5u);
  }
  float total = kinds.x + kinds.y + kinds.z;
  return total > 0.0 ? kinds / total : vec3(1.0, 0.0, 0.0);
}

float tendedShare(float c[13]) {
  return c[1] + c[4] + c[5] + c[7] + c[8] + c[9];
}

// ForestField::occupation: signed open/wood distances (m), clearing flag and the nearest class.
Occupation occAt(vec2 world) {
  vec4 g = uOccupationRect;
  if (!mHasOccupation() || !rectContains(g, world)) return Occupation(-1000.0, -1000.0, 0.0, 0, false, false, 1e6);
  float cell = byteCell(uOccupation, g);
  vec4 l = mOccupationLevel(world, 0);
  int cls = int(texelFetch(uOccupation, min(ivec2(max((world - g.xy) / cell, 0.0)), textureSize(uOccupation, 0).x - 1), 0).b) & 127;
  float open = (l.x * 255.0 - 128.0) * cell / 16.0;
  float room = (l.w * 255.0 - 128.0) * cell / 16.0;
  bool rootless = room <= 0.0;
  return Occupation(open, (l.y * 255.0 - 128.0) * cell / 16.0, cell, cls, rootless && open >= 0.0, rootless, room);
}
