// land.rs: physical land from climate and substrate to occupation and canopy (LandTile::pixel), with ground_detail.rs
// and the floor-only pigment of variants/light.rs. Satellite (render-v2) has no appearance stage, so the Diagnostic,
// Neural, Multiscale and PaperWash branches of land.rs are not ported.

// ForestAppearance (floor, crowns) as 0/1.
uniform vec2 uLandForest;

// land.rs LandSite; field names mirror Rust for C's water stage. resolvedCrown is always Some on land.
struct LandSite {
  vec2 world;
  bool inside;
  float footprint;
  float height;
  vec2 gradient;
  float temperature;
  float sand;
  float moisture;
  float mineral;
  vec3 sediment;
  float beach;
  float waterCoverage;
  float resolvedCrown;
  float woodlandCover;
};

struct LandResult {
  LandSite site;
  Material material;
  int landClass; // LandClassCover is only non-default for woodland appearances, never for render-v2
};

const float TAU = 6.2831855;
const float ROCK_TAN = 0.83909965; // tan(40 degrees)

struct Substrate {
  vec3 open;
  vec3 closed;
  float woods;
  vec3 sediment;
  float beach;
  float flats;
  vec3 herbTone;
  float rise;
  float streakWeight;
  float facetWeight;
  float strataWeight;
  vec2 rockSlope;
  float rockCavity;
};

struct Landforms {
  float sand;
  float gravel;
  float pavement;
  float pan;
  float rim;
  float wash;
};

struct Environment {
  float temperature;
  float sand;
  float clay;
  float moisture;
  float bare;
  float slope;
  float mineral;
  float organic;
  float rock;
  float grass;
  float snow;
  float perennial;
  float thinSnow;
  float tone;
  float mottle;
  float wet;
  Landforms units;
  vec2 regionalForest;
};

// The land-env intermediate: the environment after the retained beach, the effective beach and the tended share.
struct LandEnv {
  Environment env;
  float beach;
  float tended;
  vec3 diagnostic; // the Diagnostic look's land colour (look.glsl), unorm8 in the words
};

// The land-site intermediate between the site+substrate stage and the environment stage (see B-passes.md).
struct LandSiteSub {
  bool inside;
  Surface base; // level-0 surface
  vec2 surfaceGradient; // tile-level surface gradient
  float landHeight;
  float tpi; // from the level-0 height
  float envTpi; // from the coast-refined land height
  float shore;
  float openness;
  float water;
  Substrate sub;
};

// The explicit intermediate between the "ground" and "cover" stages of LandTile::pixel (see B-passes.md for its packing).
struct LandGround {
  bool inside;
  vec3 open; // open ground colour before the floor factor
  float flr; // ground-detail floor factor; the base albedo is open * flr
  vec3 normal;
  float height; // material height (land height + detail relief)
  float roughness;
  float landHeight;
  vec2 surfaceGradient;
  vec2 groundGradient;
  vec3 closed; // canopy-tinted closed-stand colour
  float woods;
  float flats;
  vec3 sediment;
  float beach;
  float water;
  float bare;
  float temperature;
  float sand;
  float moisture;
  float mineral;
  float wet;
  float snow; // environment snow; the material snow is zero below sea level
  float grass;
  float ao;
  vec3 micro;
  float tended;
  vec2 regionalForest;
};

// land.rs mineral_palette (open ground and the substrate diagnostic).
vec3 mineralPalette(float mineral) {
  vec3 dark = mix(vec3(0.19, 0.19, 0.175), vec3(0.39, 0.335, 0.27), sm(0.08, 0.35, mineral));
  vec3 pale = mix(vec3(0.68, 0.655, 0.57), vec3(0.49, 0.37, 0.285), sm(0.68, 0.94, mineral));
  return mix(dark, pale, sm(0.34, 0.66, mineral));
}
