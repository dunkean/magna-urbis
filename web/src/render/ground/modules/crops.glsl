// occupation.rs pieces shared by the holding pass and the paint pass: the site, the surface noise, crop colours and the Holding result.

// occupation.rs Site
struct OccSite {
  vec2 world;
  float footprint;
  uint seed;
  float date;
  float humidity;
  float wet;
  float snow;
  float floor;
  vec3 micro;
  vec2 gradient;
};

float surf(vec2 world, float scale, uint salt) {
  return noise3(vec3(world / scale, 0.0), salt);
}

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

// The holding share of a pixel: the antialiased signed edge distance, from the footprint's level of the raster once the
// pixel spans cells. The clamped distance averages to R (2 f - 1) over a pixel much wider than its range R, so dividing by
// min(footprint, R) gives the covered fraction f there and a pixel-wide ramp on a near edge: field limits stay the
// polygons' straight lines at every zoom instead of the occupation grid's class steps.
float holdingCoverage(vec2 world, float sd, float footprint) {
  float cell = byteCell(uLandDetail, uLandDetailRect);
  if (footprint < cell) {
    float halfPixel = 0.5 * max(footprint, 0.25);
    return sm(-halfPixel, halfPixel, sd);
  }
  float range = detailEdgeRange();
  float filtered = (2.0 * mLandDetailSample(world, log2(footprint / cell)).a - 1.0) * range;
  return clamp(0.5 + 0.5 * filtered / min(footprint, range), 0.0, 1.0);
}

// The crop bytes of the pixel's own strip: the sample follows `inward` (holdingEdge) into the plot so adjacent rows and crop
// tones meet at the edge.
vec4 holdingDetail(vec2 world, float footprint, vec3 edge) {
  float cell = byteCell(uLandDetail, uLandDetailRect);
  if (edge.yz != vec2(0.0)) world += edge.yz * (cell * 1.2 - edge.x);
  return mLandDetailSample(world, max(log2(footprint / cell), 0.0));
}

vec3 winterCrop(float crop) {
  return mix(vec3(0.31, 0.25, 0.19), vec3(0.25, 0.35, 0.19), sm(0.3, 0.8, crop));
}

vec3 fieldDry(float crop, float green, vec3 bare) {
  vec3 turned = mix(bare, vec3(0.40, 0.31, 0.22), 0.55);
  vec3 color = mix(turned, mix(bare, vec3(0.58, 0.50, 0.37), 0.45), sm(0.03, 0.17, crop));
  color = mix(color, vec3(0.66, 0.59, 0.42), sm(0.17, 0.3, crop));
  color = mix(color, mix(vec3(0.33, 0.38, 0.20), vec3(0.25, 0.37, 0.17), green), sm(0.7, 0.8, crop));
  return mix(mix(turned, vec3(0.31, 0.37, 0.20), sm(0.3, 0.8, crop)), color, green);
}

struct Holding {
  vec3 color;
  float roughness;
  vec2 slope;
  bool hasCrop;
  float crop;
  float signedEdge;
};

// holding_position + holding
