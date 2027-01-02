// forest.rs ForestTile::crowns and crown(): the resolved-crown search over the bounded cell neighbourhood (at most 5 x 5 cells on each of the 7 levels,
// by construction of `reach`), replacing the Rust CrownCache. Its own pass ("land-crowns"), skipped where no stand can resolve crowns.

const float TAU_TABLE[33] = float[33](0.0, 0.0211, 0.0446, 0.066, 0.0881, 0.1113, 0.1338, 0.1573, 0.182, 0.2051, 0.2303, 0.2538, 0.2796, 0.3045, 0.3293, 0.3546, 0.3816, 0.4091, 0.435, 0.4636, 0.4895, 0.5188, 0.5472, 0.5668, 0.586, 0.6063, 0.6289, 0.6524, 0.6805, 0.7112, 0.751, 0.8099, 1.0);

// Level count of the crown search as a uniform (always 7): a literal bound lets FXC unroll seven copies of the placement search.
uniform int uForestLevels;

float tauOf(float density) {
  float index = clamp(density, 0.0, 0.985) * 32.0;
  int i = min(int(index), 31);
  return TAU_TABLE[i] + (TAU_TABLE[i + 1] - TAU_TABLE[i]) * (index - float(i));
}

float rho(float tau) {
  return 0.5 + 0.4 * max((tau - 0.55) / 0.45, 0.0);
}

vec2 social(float u, float v, float size, float margin, float closure, float krumm, float tropical, bool lone) {
  vec2 hw;
  if (lone) {
    hw = vec2(0.6 + 0.4 * v, 1.0);
  } else {
    float young = 0.3 * margin + (0.06 + uClimateCrown.z) * (1.0 - closure);
    float suppressed = young + mix(0.16, 0.04, closure) + uClimateCrown.w + 0.12 * tropical;
    float intermediate = suppressed + 0.14;
    float codominant = intermediate + 0.3 - 0.1 * margin;
    float pick = clamp(u + 0.35 * (size - 0.5), 0.0, 0.999);
    hw = pick < young ? vec2(0.38 + 0.24 * v, 0.9) : pick < suppressed ? vec2(0.45 + 0.19 * v, 0.9) : pick < intermediate ? vec2(0.66 + 0.16 * v, 0.98) : pick < codominant ? vec2(0.82 + 0.12 * v, 1.04) : vec2(0.94 + 0.3 * v * v * v, 1.04);
    hw.x *= 1.0 - 0.12 * margin;
  }
  return vec2(mix(hw.x, 0.55 + 0.6 * v, krumm), hw.y);
}

bool giantAt(vec2 p, float value, float share, uint seed) {
  vec2 c = floor(p / 160.0);
  uint h = fhash(ivec3(c, 727), seed);
  bool grove = length(p - (c + 0.3 + 0.4 * vec2(draw(h, 0), draw(h, 8))) * 160.0) < (0.12 + 0.18 * draw(h, 16)) * 160.0;
  return value < share * (grove ? 3.7 : 0.15);
}

// The jittered centre of a cell's crown, before any test.
vec2 crownCentre(ivec2 cell, int level, float spacing) {
  uint h = fhash(ivec3(cell, level * 2), landSeed() ^ 0x2c1b3c6du);
  return (vec2(cell) + 0.15 + 0.7 * vec2(draw(h, 0), draw(h, 8))) * spacing;
}

// fieldVerge.ts. B measures the actual outer boundary. A also includes balks between parallel crops.
bool fieldVerge(vec2 world, float opened, bool field) {
  if (!mHasLandDetail() || !rectContains(uLandDetailRect, world)) return !field || opened < 5.0;
  if (uHasLandClass && rectContains(uLandClassRect, world)) {
    int side = textureSize(uLandClass, 0).x;
    ivec2 pixel = ivec2((world - uLandClassRect.xy) * float(side) / uLandClassRect.z);
    int kind = int(texelFetch(uLandClass, clamp(pixel, 0, side - 1), 0).r);
    if (paddyClass(kind) || terraceClass(kind)) return false;
  }
  float cell = byteCell(uLandDetail, uLandDetailRect);
  int n = textureSize(uLandDetail, 0).x;
  vec2 uv = (world - uLandDetailRect.xy) / cell;
  ivec2 at = clamp(ivec2(uv), 0, n - 1);
  uvec4 holding = texelFetch(uLandDetail, at, 0);
  float metres = max(6.0, 2.5 * cell) / 127.5;
  float edge = (float(holding.b) - 127.5) * metres;
  if (cell > 1.0 && abs(edge) < 4.0 + cell) edge = (mLandDetailLevel(world, 0).b * 255.0 - 127.5) * metres;
  if (edge < 0.0) return !field || edge > -4.0 || opened < 5.0;
  return edge <= 1.8 || (field && (float(holding.a) - 127.5) * metres <= max(2.15, 0.55 * cell));
}

// ForestTile::crown, in two halves for FXC (one per pass, chosen by the constant `search` at each call site):
// search = true (land-crown-cells, once per cell) runs every test that rejects the crown, the rooting test included, and returns only `alive`;
// search = false (land-crowns) runs only on the cells land-crown-cells marked alive, skips those tests and builds the crown.
// The search also returns in `edge` whether the crown is a stand-interior one (not lone, share - threshold >= 0.11, so edge is
// exactly 0): land-crowns then skips the patch noise (edgeZero).
// What names the tree (standSpecies, vegetation/species.ts) comes back with it: the place in `species`, the share of needles in `radius`, the slope in
// `depth`. land-crown-cells names it once per cell and hands it to the second half as `species`.
Crown forestCrown(ivec2 cell, int level, float spacing, bool search, bool edgeZero, int species) {
  Crown none;
  none.alive = false;
  uint seed = landSeed() ^ 0x2c1b3c6du;
  uint h = fhash(ivec3(cell, level * 2), seed), id = fhash(ivec3(cell, level * 2 + 1), seed);
  vec2 centre = crownCentre(cell, level, spacing);
  if (search && !rectContains(uForestRect, centre)) return none;
  Stand st = standAt0(centre);
  bool standLevel = true;
  if (search) {
    // Exact early rejections before the occupation, height and bank reads. The stand height never changes below, and the
    // weight test's centreLevel lies between these bounds: rho is in [0.5, 0.9], and the riparian needle (0.3x) widens the crown.
    if (st.height <= 0.0 && !bankHere(centre)) return none;
    Stand wide = st;
    wide.needle *= 0.3;
    float lo = clamp(2.0 * log2(standRadius(st) / 0.9 / 2.0), 0.0, 5.999), hi = clamp(2.0 * log2(standRadius(wide) / 0.5 / 2.0), 0.0, 5.999);
    standLevel = float(level) < hi + 1.001 && float(level) > lo - 1.001;
    if (!standLevel && level != 2) return none;
  }
  Occupation occ = occAt(centre);
  int cls = occ.cls;
  // Hedgerows occupy the existing 4 m lattice. Do not scatter mature forest trees across the same balk.
  bool cropBalk = cls == 1 && mHasLandDetail();
  if (search && !standLevel && !cropBalk) return none;
  if (search && cropBalk && level != 2) return none;
  // Cheap early exit; the full gate (with the crown's way width rule) follows once the radius is known.
  // Two tests, not one: as a single condition it crashes the NVIDIA Vulkan driver (617.24, access violation in the GPU process),
  // which left the Windows desktop app without a map.
  if (search && occ.rootless) return none;
  if (search && (cls == 4 || cls == 5 || cls == 8)) return none;
  if (search && cropBalk && !fieldVerge(centre, occ.open, true)) return none;
  if (cls == 9 || cls == 11 || cls == 12) cls = 0;
  if (occ.woods > 0.0) st.cover = max(st.cover, 0.38 * sm(2.0, 6.0, st.height));
  if (STAND_OPEN[int(uClimateGiant.z)] > 0.0 && st.height > 0.0) st.cover = max(st.cover, OPEN_COVER);
  // One level-0 cubic surface for the treeline, the root test and the cliff test (each mHeightSurface is a 16-tap inlined body).
  float shift = uClimateArt[5].w;
  vec3 root = shift > 0.0 || search ? mHeightSurface(centre, 0) : vec3(0.0);
  float h0 = root.x;
  if (shift > 0.0) {
    float t = temperature();
    float warm = t + 6.0 + 0.5 * max(10.0 - t, 0.0) - 0.0065 * max(h0, 0.0);
    st.cover *= sm(6.0 + shift, 8.0 + shift, warm);
  }
  float gal = gallery(bankMargin(centre));
  bool galleryGap = gal > st.cover && st.cover < 0.38 && occ.woods <= 0.0;
  bool riparian = gal > st.cover;
  if (riparian) {
    st.cover = gal;
    st.needle *= 0.3;
  }
  // A stand of zero height roots no crown; a gallery does (bank shrubs where the background field has no stand), as the 3D trees.
  if (search && (st.cover <= 0.0 || (st.height <= 0.0 && !riparian))) return none;
  float density = riparian ? st.cover : standDensity(st);
  float share = st.cover / max(density, 1e-3);
  float radius = cropBalk ? 2.45 : standRadius(st);
  // render/vegetation/placement.ts: the occupation classes and the way width rule on the stand radius (the 3D trees' rule).
  if (search && !placementPhysicalGate(occ, radius)) return none;
  float centreLevel = clamp(2.0 * log2(radius / rho(tauOf(density)) / 2.0), 0.0, 5.999);
  float weight = cropBalk ? 1.0 : 1.0 - abs(centreLevel - float(level));
  if (search && weight <= 0.0) return none;
  float tau = tauOf(1.0 - pow(1.0 - density, weight));
  bool lone = cropBalk || (cls != 6 && occ.open + (draw(h * 0x165667b1u, 8) - 0.5) * radius > 0.0);
  bool meadow = cls == 2 || cls == 3;
  bool bankFringe = lone && gal > 0.0 && (cls == 1 || meadow || occ.cls == 0 || cls == 10);
  bool hedgerow = lone && (cls == 1 || (meadow && occ.open < 7.0));
  if (search && !lone && draw(h, 16) >= min(tau / 0.55, 1.0)) return none;
  float krumm = krummholz(st);
  float threshold = 0.0, edge = 1.0;
  if (!lone && (search || !edgeZero)) {
    float value = clamp(forestPatch(centre, landSeed()).x * 0.6 + 0.5, 0.0, 1.0);
    threshold = mix(cdf((0.8 * value + 0.2 * draw(id, 0)) * 16.0, true).x, draw(id, 0), krumm);
    if (!lone) edge = 1.0 - sm(0.0, 0.1, share - threshold);
  } else if (!lone) {
    edge = 0.0;
  }
  bool survives = threshold < (galleryGap ? min(share, 0.42) : share);
  if (search && lone) {
    float stray = cls == 1 ? 0.0 : 0.18 * (1.0 - sm(0.0, 4.0 * radius, occ.open)) * min(st.cover * 3.0, 1.0);
    float bank = cls == 7 ? 0.0 : 0.5 * gal;
    float cover = occAllow(occ, st.height) + (cls == 1 || cls == 7 ? 0.0 : openStand(centre, landSeed()));
    if (hedgerow || bankFringe) {
      if (!cropBalk && !fieldVerge(centre, occ.open, cls == 1)) return none;
      bool strip = cropBalk && !bankFringe;
      float n = forestNoise(centre / (strip ? 24.0 : 68.0), ivec2(0), landSeed() + 1229u).x;
      float clump = bankFringe || strip ? sm(0.015, 0.16, n) : sm(-0.08, 0.07, n);
      if (hedgerow) cover += clump * sm(3.0, 8.0, st.height) * (1.0 - st.climate.dry * st.climate.dry);
      if (bankFringe) bank = gal * 1.5 * clump * (1.0 - 0.36 * st.climate.dry);
    }
    survives = draw(id * 0x27d4eb2du, 24) < max(cover + stray, bank);
  }
  // Rivers: C's RiverTile::root_is_dry (true where the tile has no rivers). The modelled trees test the same water
  // (terrain3dTrees.ts, displayForest.ts v2VegetationWater: landWaterAt's coast and lake coverage, the running capsules).
  if (search) {
    none.edge = !lone && share - threshold >= 0.11 ? 1.0 : 0.0;
    // Cliffs carry no crowns: the ground there is bare rock (landEnv rock), and the few stand or gallery crowns the coarse
    // forest field still rooted on it showed as green droplets on the rock face. Steep wooded slopes below 42 degrees keep theirs.
    float cliff = sm(0.9, 1.5, length(root.yz));
    none.alive = survives && mHeightContains(centre) && landWaterAt(centre) < 0.05 && (mHasCoast() || h0 > 0.0) && waterRiverRootIsDry(centre) && draw(fhash(ivec3(cell, level * 2 + 37), seed), 0) >= max(beachAt(centre), cliff);
    none.species = hedgerow ? 6 : riparian || bankFringe ? 5 : lone || occ.open > -8.0 ? 4 : 0;
    none.radius = st.needle;
    none.depth = length(root.yz);
    return none;
  }
  bool needle = coniferSpecies(species);
  float edgeMargin = occ.open > -1000.0 ? 1.0 - sm(0.0, 2.5 * radius, -occ.open) : 0.0;
  float margin = max(max(edge, edgeMargin), riparian ? 0.6 : 0.0);
  float closure = sm(0.55, 0.9, density) * sm(8.0, 18.0, st.height) * (1.0 - margin);
  float size = draw(h, 24);
  float v = draw(id * 0x85ebca6bu, 24);
  vec2 hw = social(draw(id, 16), v, size, margin, closure, krumm, st.climate.kind.y, lone);
  float giantGate = (1.0 - krumm) * sm(4.0, 10.0, st.height);
  bool hedge = cls == 7 || hedgerow || bankFringe || occ.open < (cls == 1 ? 5.0 : 7.0);
  bool giant = lone ? cls != 1 && !hedge && draw(id, 24) < min(10.0 * uClimateGiant.x, 0.25) * giantGate : giantAt(centre, draw(id, 24), uClimateGiant.x * giantGate, seed);
  float widening = cropBalk ? 1.2 : bankFringe || galleryGap ? 1.32 : lone ? (hedge ? 0.825 : 1.4) : 1.0 + 0.2 * margin;
  radius = min(rho(tau) * spacing * (0.8 + 0.4 * size) * (giant ? uClimateGiant.y : hw.y) * widening * (1.0 + 0.3 * krumm), 1.14 * spacing);
  float height = st.height * (giant ? 1.7 : hw.x);
  if (hedgerow || bankFringe) {
    float vigour = draw(id, 16);
    bool galleryTree = bankFringe && cls != 1;
    radius = min(radius, (galleryTree ? 2.2 : 1.55) + 2.05 * vigour);
    height = min(height, min((galleryTree ? 4.5 : 2.4) + 7.5 * vigour * vigour, 3.8 * radius));
  }
  bool stonePine = needle && zone() == 1;
  float depth = radius * (stonePine ? 0.55 : needle ? mix(3.2, 1.1, krumm) : mix(0.55, 0.22, st.climate.kind.z));
  uint ph = id * 0x9e3779b9u;
  float a0 = draw(ph, 0) * 6.2831855, a1 = draw(ph, 8) * 6.2831855;
  // terrain3dTrees.treeForm uses this independent draw for acacias and date palms.
  uint formDraw = fhash(ivec3(cell, level * 2 + 83), seed);
  if (giant || hedgerow || bankFringe || cls == 7) formDraw |= 0xff000000u;
  // Match the gallery plants in terrain3dTrees, including the low fringe limit.
  bool scrub = zone() == 8 && (gal > 0.0 || hedgerow) && !needle && height < (bankFringe ? 6.0 : 4.0);
  return Crown(true, centre, radius, spacing, height, depth, needle, riparian, edge, id, vec4(cos(a0), sin(a0), cos(a1), sin(a1)), formDraw, scrub, species);
}
