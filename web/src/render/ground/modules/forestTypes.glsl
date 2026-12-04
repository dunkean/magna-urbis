// forest.rs types and pure stand formulas shared by the forest passes, without grid samplers: land-cover reads only words.

struct Climate {
  float humid;
  float cold;
  float dry;
  float trop;
  vec3 kind; // mediterranean, tropical forest, savanna
};

Climate forestClimate() {
  float t = temperature();
  float humid = rainfall() / max(20.0 * t + 280.0, 120.0);
  float dry = 1.0 - sm(0.8, 2.0, humid);
  float trop = sm(13.0, 19.0, t - 6.0);
  float savanna = trop * sm(0.3, 0.6, dry);
  return Climate(humid, 1.0 - sm(8.0, 16.0, t + 6.0), dry, trop, vec3((1.0 - trop) * sm(10.0, 14.0, t) * sm(0.35, 0.7, dry), trop - savanna, savanna));
}

struct Stand {
  float cover;
  float height;
  float needle;
  float tone;
  Climate climate;
};

float foliage(Stand st) {
  return mix(uClimateSeason.y, 1.0, st.needle * (1.0 - uClimateYear.y));
}

float standRadius(Stand st) {
  return mix((0.24 * st.height + 1.0) * (1.0 + 0.45 * st.climate.dry) * uClimateCrown.x, (0.07 * st.height + 0.55) * uClimateCrown.y, st.needle);
}

float krummholz(Stand st) {
  return (1.0 - sm(3.0, 7.0, st.height)) * sm(0.35, 0.7, st.needle);
}

// The shaded resolved crown of a pixel: land-crown-shade writes it, land-cover blends it.
struct CrownShade {
  bool has;
  float shown;
  float nearFade; // 1 - smooth(1, 1.8, near): litter under and around the crowns
  float crownLeaf;
  vec3 color;
  vec2 slope;
  float top; // crown top times shown
};

// The stand stage of ForestTile::apply, from land-stand to land-cover (standPack / standRead, three RGBA32UI words).
// `height` is the stand height, or -1 where the stand stage leaves the material unchanged, or -2 for an orchard (albedo is
// then the final display albedo and canopy its cover). The climate is uniform, so land-cover rebuilds the stand radius,
// litter and foliage from height and the two needle shares.
struct ForestStand {
  vec3 albedo; // linear stand albedo before the resolved crowns
  float canopy; // canopy before the resolved crowns
  vec3 meanColor; // linear stand mean, galleries included
  float meanCover;
  float height; // stand height (st.height), or the state above
  float needle; // st.needle
  float localNeedle; // needle share of the level-0 stand
  float meanCanopy; // meanCover + galleryShow * (1 - meanCover)
  float meanHeight; // mean.height * meanCover
  float snowMean;
  vec2 post; // zone weights: occlusion (zone 0), glade and closed tints (3), heather (9), gallery (6)
};

vec3 lfloor(vec3 c, float f) {
  return toLinear(c * f);
}

// The snow on a conifer stand's floor, seen from above: shaded by the crowns but still snow. One value for the stand mean
// (forest.glsl standFloor, the far tiers) and the floor between resolved crowns (forestFloor), so a snowed wood keeps one
// brightness from the whole-map view to the trees. At 0.42 the far mean read as a dark grey-green over every snowed wood.
const vec3 SNOW_FLOOR_SHADE = vec3(0.70, 0.73, 0.76);

vec3 forestFloor(vec3 ground, Stand st, float snow) {
  Climate k = st.climate;
  vec3 litter = mix(vec3(0.26, 0.21, 0.15), vec3(0.24, 0.21, 0.15), st.needle);
  litter = mix(litter, vec3(0.15, 0.24, 0.10), k.kind.y);
  litter = mix(litter, vec3(0.6, 0.54, 0.42), k.kind.x + k.kind.z);
  litter = mix(litter, mix(vec3(0.27, 0.32, 0.18), vec3(0.58, 0.58, 0.48), 0.7 * k.dry), k.cold * st.needle);
  ground *= mix(vec3(1.0), SNOW_FLOOR_SHADE, snow * st.needle);
  // Lying snow buries the litter; the crowns intercept only part of it (a quarter under closed conifers).
  litter = mix(litter, ground, snow * (1.0 - 0.25 * st.needle));
  return mix(ground, litter, 0.65 * (1.0 - 0.6 * k.dry));
}
