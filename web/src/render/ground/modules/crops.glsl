float detailEdgeRange() {
  return max(2.5 * byteCell(uLandDetail, uLandDetailRect), 6.0);
}

// edge_distance: signed strip-edge distance of the holdings raster.
float edgeDistance(vec2 world) {
  return (2.0 * mLandDetailLevel(world, 0).a - 1.0) * detailEdgeRange();
}

// The strip-edge distance with the edge between two strips rebuilt, and the unit direction into the pixel's own strip (zero
// where the raster gives no direction). The raster holds the unsigned distance to the nearest edge, a V along a shared
// edge; bilinear filtering rounds that V into a bump whose height depends on where the edge crosses the texels, so the edge
// read straight off the raster wobbled into a staircase. Extrapolated from one and a quarter cells inside the strip, where
// the distance is linear, it lies on the true edge again.
vec3 holdingEdge(vec2 world, float footprint) {
  float sd = edgeDistance(world);
  float cell = byteCell(uLandDetail, uLandDetailRect);
  if (footprint >= cell * 2.0 || abs(sd) >= cell * 1.2) return vec3(sd, 0.0, 0.0);
  vec2 grad = vec2(0.0);
  for (int i = 0; i < 3 + uLoopZero; i++) {
    vec2 dir = i == 0 ? vec2(0.0, 1.0) : vec2(i == 1 ? -0.8660254 : 0.8660254, -0.5);
    grad += mLandDetailLevel(world + dir * cell * 0.5, 0).a * dir;
  }
  float magnitude = length(grad);
  if (magnitude * 4.0 * detailEdgeRange() / (1.5 * cell) <= 0.5) return vec3(sd, 0.0, 0.0);
  vec2 inward = grad / magnitude;
  float reach = 1.25 * cell;
  return vec3(min(sd, edgeDistance(world + inward * reach) - reach), inward);
}

vec4 cropWeights(vec2 f) {
  return vec4((1.0 - f.x) * (1.0 - f.y), f.x * (1.0 - f.y), (1.0 - f.x) * f.y, f.x * f.y);
}

// The outer limit of the holdings from the four level-0 outline distances: x the bilinear share of texels
// inside a holding, y the signed distance to the limit.
vec2 holdingLimit(vec2 world) {
  ivec4 c;
  vec2 f = bilinearAt(world, uLandDetailRect, textureSize(uLandDetail, 0).x, c);
  vec4 a = vec4(uvec4(texelFetch(uLandDetail, c.xy, 0).b, texelFetch(uLandDetail, c.zy, 0).b, texelFetch(uLandDetail, c.xw, 0).b, texelFetch(uLandDetail, c.zw, 0).b));
  vec4 w = cropWeights(f);
  return vec2(dot(w, step(127.5, a)), (2.0 * dot(w, a) / 255.0 - 1.0) * detailEdgeRange());
}

// The holding share of a pixel. Between four texels inside holdings it is whole: a shared strip edge is no field limit (read
// as one, its zero distance let the wild ground through every strip edge, in spots following the texel grid). Elsewhere it
// is the limit's distance antialiased over the pixel, and once the pixel spans cells, at least the filtered level of the
// raster: the clamped distance averages to R (2 f - 1) over a pixel much wider than its range R, so dividing by
// min(footprint, R) still gives the covered fraction of thin gaps. Field limits stay the polygons' straight lines.
float holdingCoverage(vec2 world, float footprint, vec2 limit) {
  if (limit.x > 0.9999) return 1.0;
  float range = detailEdgeRange();
  float halfPixel = min(0.5 * max(footprint, 0.25), 0.5 * range);
  float near = sm(-halfPixel, halfPixel, limit.y);
  float cell = byteCell(uLandDetail, uLandDetailRect);
  if (footprint < cell) return near;
  float filtered = (2.0 * mLandDetailSample(world, log2(footprint / cell)).b - 1.0) * range;
  return max(near, clamp(0.5 + 0.5 * filtered / min(footprint, range), 0.0, 1.0));
}

// A row belongs to one plot. Filtering its direction rotates world-space row coordinates by metres across one texel.
vec2 holdingFrame(vec2 point) {
  ivec4 c;
  vec2 f = bilinearAt(point, uLandDetailRect, textureSize(uLandDetail, 0).x, c);
  ivec2 nearest = ivec2(f.x < 0.5 ? c.x : c.z, f.y < 0.5 ? c.y : c.w);
  return vec2(texelFetch(uLandDetail, nearest, 0).rg);
}
float holdingAngle(vec2 point) { return holdingFrame(point).y; }

struct CropSample {
  float tone;
  float angleByte;
  float edge;
  bool present;
};

vec2 cropAcross(CropSample crop) {
  float angle = (crop.angleByte / 256.0 - 0.5) * 3.14159265;
  return vec2(-sin(angle), cos(angle));
}

CropSample sampleParcel(vec2 world) {
  // Unblended crop and direction bytes identify each strip or parcel in the four adjacent texels.
  // Restore the sign of the edge distance for each parcel before filtering. Across a shared edge,
  // the distances then interpolate through zero on the boundary even when it runs diagonally.
  ivec4 c;
  vec2 f = bilinearAt(world, uLandDetailRect, textureSize(uLandDetail, 0).x, c);
  uvec4 samples[4] = uvec4[4](texelFetch(uLandDetail, c.xy, 0), texelFetch(uLandDetail, c.zy, 0), texelFetch(uLandDetail, c.xw, 0), texelFetch(uLandDetail, c.zw, 0));
  uvec4 keys = uvec4(samples[0].r, samples[1].r, samples[2].r, samples[3].r) | (uvec4(samples[0].g, samples[1].g, samples[2].g, samples[3].g) << 8u);
  vec4 weights = cropWeights(f);
  vec4 distances = abs(vec4(samples[0].a, samples[1].a, samples[2].a, samples[3].a) - 127.5);
  vec4 weighted = weights * distances;
  int best = 0;
  float first = -1.0;
  float second = 0.0;
  for (int i = 0; i < 4 + uLoopZero; i++) {
    if ((i > 0 && keys[i] == keys.x) || (i > 1 && keys[i] == keys.y) || (i > 2 && keys[i] == keys.z)) continue;
    float score = dot(weighted, vec4(equal(keys, uvec4(keys[i]))));
    if (score > first) {
      second = max(first, 0.0);
      first = score;
      best = i;
    } else second = max(second, score);
  }
  vec4 limits = vec4(samples[0].b, samples[1].b, samples[2].b, samples[3].b) - 127.5;
  float edge = min(first - second, dot(weights, limits)) * detailEdgeRange() / 127.5;
  return CropSample(float(samples[best].r) / 255.0, float(samples[best].g), edge, keys[best] != 0u);
}

CropSample sampleCrop(vec2 world, float footprint) {
  float cell = byteCell(uLandDetail, uLandDetailRect);
  // Match landDetail.ts: only the finest rasters preblend crop IDs.
  // Never extrapolate 1.25 cells through a neighbouring strip, or run
  // a blended crop ID through the nonlinear palette at close range.
  if (2.5 * cell <= 6.0 || footprint >= cell) {
    vec3 edge = holdingEdge(world, footprint);
    // Sample just inside the fine strip so tones and directions meet at its edge.
    vec2 point = footprint >= cell || edge.yz == vec2(0.0) ? world : world + edge.yz * (cell * 1.2 - max(edge.x, 0.0));
    vec4 detail = mLandDetailSample(point, max(log2(footprint / cell), 0.0));
    return CropSample(detail.r, holdingAngle(point), edge.x, detail.a > 0.0);
  }
  return sampleParcel(world);
}
