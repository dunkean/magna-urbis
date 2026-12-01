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
  float edge;
};

// holding_position + holding
