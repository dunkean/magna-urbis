// painted_map.rs Painter::trees, stamp, hedge and the beach after them, over two passes so neither program inlines everything
// (FXC compile time grows superlinearly with the inlined code):
// - painted-cover decides, for the 9 woods cells and 9 hedge cells around the pixel, whether each Painter::stamp / Painter::hedge
//   exists (occupation, stand cover, dry root over the land and the river capsules), and samples the pixel's own occupation and
//   stand cover: one uint of stamp bits plus three floats.
// - painted-trees rebuilds only the existing stamps' brushes and lays them.
// Each pixel rebuilds its 18 neighbouring cells; the woods cells follow paintedPlacement.ts, which the 3D trees read too.


// The woods lattice turned off the map axes (paintedPlacement.ts, shared with the 3D trees): world to lattice and back.
vec2 paintWoodsTurn() {
  return vec2(cos(uPaintedStamps_woodsTurn), sin(uPaintedStamps_woodsTurn));
}

// Cell k of the pixel's neighbourhood: 0..8 woods cells (turned lattice), 9..17 hedge cells, both in Rust's (dx, dy) order.
ivec2 paintCell(vec2 at, int k) {
  vec2 cs = paintWoodsTurn();
  vec2 q = k >= 9 ? at / 5.2 : rot(at, vec2(cs.x, -cs.y)) / (uPaintShape.w * 0.6);
  return ivec2(floor(q)) + ivec2(k % 3 - 1, (k % 9) / 3 - 1);
}

// The stamp root of a cell: a woods root jittered over nearly its whole turned cell, a hedge moved onto the parcel edge
// (Painter::hedge). False when the hedge geometry rejects the cell. h: the cell hash both stamp kinds derive their fractions from.
bool paintRoot(ivec2 cell, bool hedge, out vec2 root, out uint h) {
  uint seed = paintSeed();
  h = fhash(ivec3(cell, 0), seed + (hedge ? uPaintedStamps_hedgeSalt : uPaintedStamps_woodsSalt));
  vec2 f = vec2(uvec2(h, h >> 8) & 255u) / 255.0;
  if (!hedge) {
    float jitter = uPaintedStamps_woodsJitter;
    root = rot((vec2(cell) + 0.5 * (1.0 - jitter) + jitter * f) * (uPaintShape.w * 0.6), paintWoodsTurn());
    return true;
  }
  vec2 site = (vec2(cell) + 0.2 + 0.6 * f) * 5.2;
  root = site;
  if (paintWash(site / uPaintedStamps_hedgeBreakWavelength, seed + uPaintedStamps_hedgeBreakSalt) < 0.06) return false;
  // The holding edge at the site, then at +-0.7 m on each axis for its gradient.
  float e[5];
  for (int k = 0; k < 5 + uLoopZero; k++) {
    e[k] = paintHoldingEdge(site + (k == 0 ? vec2(0.0) : vec2(k == 1 ? 0.7 : k == 2 ? -0.7 : 0.0, k == 3 ? 0.7 : k == 4 ? -0.7 : 0.0)));
    if (e[k] > 1e8) return false;
  }
  if (e[0] < -3.7 || e[0] > 0.0) return false;
  vec2 gradient = vec2(e[1] - e[2], e[3] - e[4]);
  float norm = length(gradient);
  if (norm < 0.6) return false;
  root = site + gradient / norm * (-0.9 - e[0]);
  return true;
}

// paintedPlacement.ts paintedWoodsKeep: the stand's density, thinned by the zone's openness (a savanna keeps scattered crowns)
// and swung by a cluster wash into groves and glades, never an even sprinkle.
bool paintWoodsKeep(uint h, float cover, vec2 root) {
  if (cover < 0.018) return false;
  float cluster = paintWash(root / uPaintedStamps_clusterWavelength, paintSeed() + uPaintedStamps_clusterSalt);
  return float((h >> 24) & 255u) / 255.0 <= (0.13 + 0.94 * cover) * uPaintMix.y * (1.0 + uPaintedStamps_clusterGain * cluster);
}

// The stamp rules of Painter::stamp / Painter::hedge given the root's occupation and stand (cover, foliage, needle).
bool paintStampAllowed(bool hedge, uint h, vec2 root, Occupation place, vec3 env) {
  int cls = place.cls;
  if (hedge) return !(cls >= 7 && cls <= 10);
  if (!mHasForestField() || place.clearing || (place.open > 0.0 && place.woods < 0.0) || cls == 1 || cls == 4 || cls == 5 || (cls >= 7 && cls <= 9)) return false;
  return paintWoodsKeep(h, max(env.x, sm(-6.0, 16.0, place.woods) * 0.97), root);
}

// Pass painted-cover: the pixel's occupation and stand (query 18, first) and the existence of the stamps around it that
// paintTrees lays at this pixel (queries 0..17: woods cells only where woods show, hedge cells only near a holding edge), with
// one inlined copy of the occupation, stand and dry-root queries. Returns (open, woods, stand cover) and the bits.
vec3 paintCover(vec2 at, float fp, float edge, out uint bits, out bool clearing) {
  bits = 0u;
  clearing = false;
  vec3 pixel = vec3(0.0);
  bool woods = false, hedges = false;
  for (int i = 0; i < 19 + uLoopZero; i++) {
    int k = i == 0 ? 18 : i - 1;
    bool hedge = k >= 9 && k < 18;
    if (k < 18 && (hedge ? !hedges : !woods)) continue;
    vec2 q = at;
    uint h = 0u;
    if (k < 18 && !paintRoot(paintCell(at, k), hedge, q, h)) continue;
    Occupation place = occAt(q);
    vec3 env = forestEnvironment(q);
    if (k == 18) {
      clearing = place.clearing;
      pixel = vec3(place.open, place.woods, env.x);
      // paintTrees' conditions for laying woods stamps and hedges at this pixel. Under modelled trees the woods stand in 3D,
      // the hedges (which have no 3D form) stay flat.
      bool open = clearing || (pixel.x > 9.0 && pixel.y < 0.0);
      float cover = open ? 0.0 : max(pixel.z, sm(-8.0, 15.0, pixel.y) * 0.88);
      hedges = fp < 3.0 && edge >= -5.0 && edge <= 2.7;
      woods = !uPaintModelledTrees && !open && sm(uPaintShape.w * 0.2, uPaintShape.w * 0.86, fp) < 1.0 && !(cover < 0.012 && pixel.x > 0.0);
    } else if (paintStampAllowed(hedge, h, q, place, env) && landRootIsDry(q) && waterRiverRootIsDry(q)) bits |= 1u << k;
  }
  return pixel;
}

// Painter::trees over a material (albedo, canopy, height) from painted-cover's words; edge: the holding edge (1e9 none).
// The crown shadow and crowns over whatever lies below, as one affine colour layer: below * k + c. Each laid mix(x, y, t) maps
// (k, c) to (k (1 - t), c (1 - t) + y t). painted-compose applies the layer after the water, so crowns rooted on dry ground spill
// over rivers and lakes with their south-east shadow, as in the reference illustration.
void paintLayerMix(inout vec4 layer, vec3 y, float t) {
  layer = vec4(layer.rgb * (1.0 - t) + y * t, layer.w * (1.0 - t));
}

// Painter::trees: the stand tint and canopy go into the material; the shadow and crowns into `layer` (rgb c, w k) and `bump`.
void paintTrees(inout Material m, out vec4 layer, out float bump, vec2 at, float fp, float mottle, float snow, float edge, vec3 pixel, bool clearing, uint bits) {
  layer = vec4(0.0, 0.0, 0.0, 1.0);
  bump = 0.0;
  bool open = clearing || (pixel.x > 9.0 && pixel.y < 0.0);
  float gap = uPaintShape.w;
  bool hedges = fp < 3.0 && edge >= -5.0 && edge <= 2.7;
  if (open && !hedges) return;
  float cover = open ? 0.0 : max(pixel.z, sm(-8.0, 15.0, pixel.y) * 0.88);
  float coarse = sm(gap * 0.2, gap * 0.86, fp);
  // Snowed woods keep a grey wood tone between their white crowns.
  m.albedo = prmix(m.albedo, prmix(uPaintWood, PAINT_SNOW * 0.78, 0.45 * snow), cover * (0.25 + 0.55 * coarse));
  m.canopy = cover * coarse * 0.75;
  if (uPaintModelledTrees && !hedges) return;
  bool woods = !uPaintModelledTrees && !open && coarse < 1.0 && !(cover < 0.012 && pixel.x > 0.0);
  // Dense woods overlap two or three deep: crowns are laid from the north, so the southernmost root is in front (LAYERS = 6).
  float north[6];
  vec4 crown[6];
  float bumps[6];
  int count = 0;
  float shadow = 0.0;
  for (int k = 0; k < 18 + uLoopZero; k++) {
    bool hedge = k >= 9;
    if ((hedge ? !hedges : !woods) || (bits & (1u << k)) == 0u) continue;
    ivec2 cell = paintCell(at, k);
    vec2 root;
    uint h;
    paintRoot(cell, hedge, root, h);
    // Woods take their family from the root's land use and stand; hedges keep the season's broadleaf foliage.
    int cls = hedge ? 0 : occAt(root).cls;
    vec3 env = hedge ? vec3(0.0, uClimateSeason.y, 0.0) : forestEnvironment(root);
    float f16 = float((h >> 16) & 255u) / 255.0;
    uint pick = hedge ? h : fhash(ivec3(cell, 1), paintSeed() + uPaintedStamps_brushSalt);
    Brush brush = paintPick(hedge ? 4 : cls == 3 || cls == 6 ? 1 : cls == 10 ? 2 : 0, env.z, pick);
    // Woods crowns at their family's real size (vegetationShade.ts vegetationRadius), as their 3D trees.
    float radius = hedge ? rmix(1.02, 1.55, f16) : paintRadius(brush, f16);
    vec2 p = (at - root) / radius;
    if (max(abs(p.x), abs(p.y)) > 1.8) continue;
    int level = paintLevel(brush, radius, fp);
    // Its foliage by its leaf-fall draw (vegRetained) against the season's broadleaf foliage, not the stand's needle-mixed one:
    // the brush already chose conifer or broadleaf, and the 3D tree (paintedTreesShader.ts) reads the same value and draw.
    float retained = vegRetained(brush.sheds, paintFraction(pick, 24), uClimateSeason.y);
    // The southeast shadow (one level coarser, offset away from the sun), then the crown: one mask call site.
    vec4 main = vec4(0.0), detail = vec4(0.0);
    bool hit = false;
    for (int j = 0; j < 2 + uLoopZero; j++) {
      hit = paintMasks(j == 0 ? max(level - 1, 0) : level, brush, j == 0 ? p - PAINT_SHADE_SIDE : p, radius, main, detail);
      if (j == 0) shadow = max(shadow, PAINT_SHADOW * paintCoverage(main, detail, retained));
    }
    if (!hit) continue;
    // Snow loads the crowns by the calendar's crown snow, on their lit foliage (vegShade).
    vec4 c = paintCrownColour(brush, int((h >> 21) & 3u), retained, 0.75 * snow * uClimateWorld.x, main, detail);
    if (c.a <= 0.0) continue;
    int slot = count;
    if (count == 6) {
      slot = 0;
      for (int j = 1; j < 6 + uLoopZero; j++)
        if (north[j] < north[slot]) slot = j;
      if (north[slot] >= root.y) continue;
    } else count++;
    north[slot] = root.y;
    crown[slot] = c;
    bumps[slot] = radius * (0.9 + c.a) * c.a;
  }
  float detail = 1.0 - coarse;
  paintLayerMix(layer, uPaintCrownInk, shadow * detail);
  // Lay north to south: pick the northernmost remaining layer each time.
  for (int i = 0; i < 6 + uLoopZero; i++) {
    if (i >= count) break;
    int next = 0;
    for (int j = 1; j < 6 + uLoopZero; j++)
      if (j < count && north[j] < north[next]) next = j;
    // Painter::crown: the shaded and inked crown (paintLay as a layer).
    vec4 c = crown[next];
    paintLayerMix(layer, c.rgb / max(c.a, 1e-4) + mottle * 0.026, c.a * detail);
    m.canopy = max(m.canopy, c.a * detail);
    bump = max(bump, bumps[next]);
    north[next] = 1e30;
  }
  bump *= detail;
}
