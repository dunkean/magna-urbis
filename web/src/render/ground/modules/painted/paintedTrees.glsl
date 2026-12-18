// painted_map.rs Painter::trees, stamp, hedge and the beach after them, over two passes so neither program inlines everything
// (FXC compile time grows superlinearly with the inlined code):
// - painted-cover decides, for the 9 woods cells and 9 hedge cells around the pixel, whether each Painter::stamp / Painter::hedge
//   exists (occupation, stand cover, dry root over the land and the river capsules), and samples the pixel's own occupation and
//   stand cover: one uint of stamp bits plus three floats.
// - painted-trees rebuilds only the existing stamps' brushes and lays them.
// Each pixel rebuilds its 18 neighbouring cells; the woods cells follow paintedPlacement.ts, which the 3D trees read too.


// The z of the woods cell hash drawn against beach and cliff (paintedPlacement.ts PAINTED_ROCK_DRAW): forestCrown's own
// (level * 2 + 37) at level 0, apart from the root (0) and brush (1) hashes of the cell.
const int PAINT_ROCK_DRAW = 37;
const float PAINT_HEDGE_GAP = 4.4;

// The woods lattice turned off the map axes (paintedPlacement.ts, shared with the 3D trees): world to lattice and back.
vec2 paintWoodsTurn() {
  return vec2(cos(uPaintedStamps_woodsTurn), sin(uPaintedStamps_woodsTurn));
}

// Cell k of the pixel's neighbourhood: 0..8 woods cells (turned lattice), 9..17 hedge cells, both in Rust's (dx, dy) order.
ivec2 paintCell(vec2 at, int k) {
  vec2 cs = paintWoodsTurn();
  vec2 q = k >= 9 ? at / PAINT_HEDGE_GAP : rot(at, vec2(cs.x, -cs.y)) / (uPaintShape.w * 0.6);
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
  vec2 site = (vec2(cell) + 0.2 + 0.6 * f) * PAINT_HEDGE_GAP;
  root = site;
  if (paintWash(site / uPaintedStamps_hedgeBreakWavelength, seed + uPaintedStamps_hedgeBreakSalt) < -0.23) return false;
  // The holding edge at the site, then at +-0.7 m on each axis for its gradient.
  float e[5];
  for (int k = 0; k < 5 + uLoopZero; k++) {
    e[k] = paintHoldingEdge(site + (k == 0 ? vec2(0.0) : vec2(k == 1 ? 0.7 : k == 2 ? -0.7 : 0.0, k == 3 ? 0.7 : k == 4 ? -0.7 : 0.0)));
    if (e[k] > 1e8) return false;
  }
  if (e[0] < -4.5 || e[0] > 0.0) return false;
  vec2 gradient = vec2(e[1] - e[2], e[3] - e[4]);
  float norm = length(gradient);
  if (norm < 0.6) return false;
  root = site + gradient / norm * clamp(-0.55 - 1.15 * float(h >> 24) / 255.0 - e[0], -1.5, 1.5);
  return true;
}

// paintedPlacement.ts paintedWoodsKeep: the stand's density, swung by a cluster wash into groves and glades, never an even
// sprinkle. The zone's openness is not applied again: the stand cover is already the biome's (standAt0, uClimateArt), and the
// second thinning made savanna and steppe woods far sparser than the Satellite crowns of the same field.
bool paintWoodsKeep(uint h, float cover, vec2 root) {
  if (cover < 0.018) return false;
  float cluster = paintWash(root / uPaintedStamps_clusterWavelength, paintSeed() + uPaintedStamps_clusterSalt);
  return float((h >> 24) & 255u) / 255.0 <= (0.13 + 0.94 * cover) * (1.0 + uPaintedStamps_clusterGain * cluster);
}

// The stamp rules of Painter::stamp / Painter::hedge given the root's occupation and stand (cover, foliage, needle).
bool paintStampAllowed(bool hedge, uint h, vec2 root, Occupation place, vec3 env) {
  int cls = place.cls;
  if (hedge) return !place.rootless && (cls <= 3 || cls == 6);
  // render/vegetation/placement.ts: classes, open ground and the way width rule on the stamp's crown radius (paintTrees).
  if (!mHasForestField() || !placementPaintedGate(place, uPaintShape.w * 0.6 * rmix(0.34, 0.84, float((h >> 16) & 255u) / 255.0))) return false;
  return paintWoodsKeep(h, max(env.x, sm(-6.0, 16.0, place.woods) * 0.97), root);
}

// crowns.glsl forestCrown's root rules on a woods root (paintedPlacement.ts paintedWoodsRooted, paintedTrees3d.ts woods):
// a stand of zero height (above the treeline, outside the forest field) roots no tree, whatever the land use says; then one
// draw of the cell against the beach share and the rock share of the slope (from 0.9, all past 1.5 m/m), so the brushed woods
// keep off sand and rock faces where the Satellite crowns do.
bool paintWoodsRooted(ivec2 cell, vec2 root) {
  if (!rectContains(uForestRect, root) || standAt0(root).height <= 0.0) return false;
  float rock = draw(fhash(ivec3(cell, PAINT_ROCK_DRAW), paintSeed() + uPaintedStamps_woodsSalt), 0);
  return rock >= max(beachAt(root), sm(0.9, 1.5, length(mHeightSurface(root, 0).yz)));
}

float paintWoodsOverview(float fp) {
  return sm(uPaintShape.w * 0.6, uPaintShape.w * 1.7, fp);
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
    ivec2 cell = paintCell(at, k);
    if (k < 18 && !paintRoot(cell, hedge, q, h)) continue;
    Occupation place = occAt(q);
    vec3 env = forestEnvironment(q);
    if (k == 18) {
      // The regional wash follows the averaged stand. Crown roots still read the exact stand at their own positions.
      if (fp > uPaintShape.w * 0.6 && mHasForest() && rectContains(uForestRect, q)) {
        float cell = standCell();
        if (fp > cell) env.x = rmix(env.x, standAt(q, log2(fp / cell)).cover, paintWoodsOverview(fp));
      }
      clearing = place.clearing;
      pixel = vec3(place.open, place.woods, env.x);
      // paintTrees' conditions for laying woods stamps and hedges at this pixel. Both also have standing billboards.
      bool open = clearing || (pixel.x > 9.0 && pixel.y < 0.0);
      // Only a root needs forest ground. Sample crowns over nearby open pixels as well.
      bool nearStand = pixel.y >= -1.2 * uPaintShape.w || pixel.x <= 1.2 * uPaintShape.w;
      hedges = !uPaintModelledTrees && fp < 3.0 && edge >= -5.6 && edge <= 3.5;
      woods = !uPaintModelledTrees && nearStand && fp < uPaintShape.w * 0.86 && (!open || pixel.z > 0.012 || pixel.y >= -1.2 * uPaintShape.w);
    } else if (paintStampAllowed(hedge, h, q, place, env) && landRootIsDry(q) && waterRiverRootIsDry(q) && (hedge || paintWoodsRooted(cell, q))) bits |= 1u << k;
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
  bool hedges = !uPaintModelledTrees && fp < 3.0 && edge >= -5.6 && edge <= 3.5;
  if (open && bits == 0u) return;
  float cover = open ? 0.0 : max(pixel.z, sm(-8.0, 15.0, pixel.y) * 0.88);
  // Winter (snow > 0; without snow every term below is the summer one): the crowns hand over to the wood wash sooner, so a
  // snowed wood reads as broad washes rather than a speckle of white dots, and the wash lets the ground's own snow through
  // in proportion to it, collected in drifts by a broad wash: the white lies in sheets between greener stands.
  float coarse = sm(gap * 0.2 * (1.0 - 0.5 * snow), gap * 0.86 * (1.0 - 0.35 * snow), fp);
  float drift = snow > 0.0 ? sm(-0.45, 0.55, paintWash(at / PAINT_SNOW_DRIFT, paintSeed() + 0x5d1fu)) : 0.0;
  float through = snow * mix(0.58, 0.95, drift);
  // When the individual crowns disappear, keep their pigment and the variation between clusters in the woods' wash.
  float overview = paintWoodsOverview(fp);
  vec3 canopy = prmix(uPaintWood, uPaintCrownMean, 0.75) * (0.91 + 0.18 * mottle);
  vec3 wood = prmix(prmix(uPaintWood, canopy, overview), PAINT_SNOW * 0.78, 0.45 * snow);
  m.albedo = prmix(m.albedo, wood, cover * (0.25 + 0.55 * coarse + 0.17 * overview) * (1.0 - through));
  if (uPaintModelledTrees && !hedges) return;
  bool woods = !uPaintModelledTrees && coarse < 1.0;
  // Dense woods overlap two or three deep: crowns are laid from the north, so the southernmost root is in front (LAYERS = 6).
  float north[6];
  vec4 texel[6];
  vec3 leaf[6];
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
    float radius = hedge ? rmix(1.15, 2.1, f16) : gap * 0.6 * rmix(0.34, 0.84, f16);
    vec2 p = (at - root) / radius;
    if (max(abs(p.x), abs(p.y)) > 1.8) continue;
    Brush brush = paintPick(hedge ? 4 : cls == 3 || cls == 6 ? 1 : cls == 10 ? 2 : 0, env.z, env.y, hedge ? h : fhash(ivec3(cell, 1), paintSeed() + uPaintedStamps_brushSalt));
    // A woods crown takes its family's size (a shrub, a tuft under a tree); the cull above kept the lattice radius, so the
    // number of picks does not change. Hedges keep their own radius.
    if (!hedge) {
      radius *= brush.size;
      p = (at - root) / radius;
      if (max(abs(p.x), abs(p.y)) > 1.8) continue;
    }
    int level = paintLevel(brush, radius, fp);
    // The southeast shadow (one level coarser, offset away from the sun), then the crown texel: one atlas call site.
    vec4 t = vec4(0.0);
    for (int j = 0; j < 2 + uLoopZero; j++) {
      t = paintAtlas(j == 0 ? max(level - 1, 0) : level, brush, j == 0 ? p - PAINT_SHADE_SIDE : p);
      if (j == 0) shadow = max(shadow, PAINT_SHADOW * t.w);
    }
    if (t.w <= 0.0) continue;
    int slot = count;
    if (count == 6) {
      slot = 0;
      for (int j = 1; j < 6 + uLoopZero; j++)
        if (north[j] < north[slot]) slot = j;
      if (north[slot] >= root.y) continue;
    } else count++;
    north[slot] = root.y;
    texel[slot] = t;
    // Snow loads the crowns by the calendar's crown snow; the brush shade keeps the lit side whiter than the shaded one.
    // The drifts load the crowns too, so the crowns and the wash between them carry the same snow.
    leaf[slot] = prmix(paintLeafColor(brush, int((h >> 21) & 3u), env.y), PAINT_SNOW, min(0.75 * snow * uClimateWorld.x * mix(0.75, 1.3, drift), 0.95));
    bumps[slot] = radius * (0.9 + t.w) * t.w;
  }
  float detail = 1.0 - coarse;
  paintLayerMix(layer, uPaintCrownInk, shadow * detail);
  // Lay north to south: pick the northernmost remaining layer each time.
  for (int i = 0; i < 6 + uLoopZero; i++) {
    if (i >= count) break;
    int next = 0;
    for (int j = 1; j < 6 + uLoopZero; j++)
      if (j < count && north[j] < north[next]) next = j;
    // Painter::crown: the tinted shade by coverage, then the ink (paintLay as a layer).
    vec4 t = texel[next];
    paintLayerMix(layer, (leaf[next] + mottle * 0.026) * t.x, t.w * detail);
    paintLayerMix(layer, uPaintCrownInk * 0.5, min(1.3 * t.y, t.w) * detail);
    m.canopy = max(m.canopy, texel[next].w * detail);
    bump = max(bump, bumps[next]);
    north[next] = 1e30;
  }
  bump *= detail;
}
