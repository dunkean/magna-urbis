// Land-use paint (rust/bridge/terrainMaterialOccupation.ts) and the occupation ByteTexture queries of forest.rs
// (ForestField::occupation, ByteTexture::classes). Class ids: 1 field, 2 meadow, 3 pasture, 4 orchard, 5 garden,
// 6 heath, 7 town, 8 building, 9 lane, 10 marsh, 11 farmstead clearing, 12 hard.

uniform bool uColdDesertPlots;

void paintApply(Paint p, OccSite s, inout Material m) {
  if (p.opacity <= 0.0 && p.extraSnow <= 0.0) return;
  m.albedo = toDisplay(paintAlbedo(p, toLinear(m.albedo), s.floor));
  m.roughness = mix(m.roughness, p.roughness, p.opacity);
  vec3 normal = mix(m.normal, normalize(vec3(-s.gradient, 1.0)), p.opacity * p.marsh * 0.6);
  m.normal = normalize(vec3(normal.xy - p.slope * p.opacity, normal.z));
}

vec3 grassClass(OccSite s, float green, vec3 bare, bool grazed, float broad, float mid) {
  float ragged = 0.22 + 0.04 * s.footprint;
  float community = (1.0 - sm(4.0, 14.0, s.footprint)) * (sm(-ragged, ragged, broad + 0.6 * mid) - 0.5);
  vec3 color = mix(mix(vec3(0.36, 0.38, 0.24), vec3(0.30, 0.42, 0.21), green), mix(vec3(0.40, 0.37, 0.25), vec3(0.40, 0.43, 0.24), green), 0.5 + community);
  if (grazed) {
    color = mix(color, mix(vec3(0.42, 0.39, 0.28), vec3(0.42, 0.44, 0.27), green), 0.45) * (1.0 + 0.03 * community);
  }
  // Only actual hay meadows carry mowing stripes (landClass.glsl).
  // Pale standing hay and the cooler regrowth in damp hollows remain
  // readable above the individual clumps. Both washes use the same
  // 120 m and 34 m samples at every zoom, including the overhead map.
  float belt = clamp(0.56 * broad - 0.77 * mid, -1.0, 1.0) * (1.0 - sm(5.0, 14.0, s.footprint));
  float hay = sm(0.12, 0.8, belt + 0.38 * community);
  vec3 turf = mix(bare, color, 0.69);
  turf = mix(turf, vec3(0.54, 0.485, 0.305), hay * (grazed ? 0.18 : 0.33));
  return turf * (1.0 + 0.044 * community + vec3(0.073, 0.052, 0.022) * belt);
}

vec3 heathClass(float green, vec3 bare, float broad, float mid) {
  float t = clamp(0.5 + 0.8 * broad + 0.5 * mid, 0.0, 1.0);
  vec3 gorse = mix(vec3(0.28, 0.30, 0.20), vec3(0.25, 0.32, 0.18), green);
  return mix(bare, mix(mix(vec3(0.40, 0.33, 0.23), vec3(0.34, 0.37, 0.21), green), gorse, sm(0.35, 0.75, t)), 0.5);
}

// Meadow, grazed turf, heath and marsh share the same wind-swept patches.
// The 13 m and 2.1 m samples are already in paintNoise. See sward.ts for
// the corresponding near-ground plants. Derivatives are in map axes.
struct Sward {
  float seen;
  float grass;
  float tuft;
  float grain;
  vec2 slope;
};

Sward swardAt(OccSite s, float mid, float tussock) {
  float fp = s.footprint;
  float seen = 1.0 - sm(0.9, 3.4, fp);
  vec2 p = rot(s.world, vec2(0.8, 0.6));
  vec2 scale = vec2(4.2, 9.4);
  float wind = 1.0 - sm(0.7, 1.9, fp);
  vec3 n = vec3(0.0);
  if (wind > 0.0) n = planeNoise(p / scale, s.seed + 1121u);
  float small = 1.0 - sm(0.32, 0.86, fp);
  float clump = 0.68 * n.x * wind + 0.38 * mid + 0.29 * tussock * small;
  float grass = sm(-0.74, 0.82, clump);
  float tuft = sm(0.12, 0.86, clump);
  vec2 slope = 0.087 * wind * n.yz / scale;
  float grain = 0.037 * clamp(tussock, -2.0, 2.0) * small;
  if (fp < 0.32) {
    // Narrow streaks follow the long axis of the patch. Let each octave
    // disappear before it can sparkle along the edge of a bake page.
    float fine = 1.0 - sm(0.09, 0.32, fp);
    vec3 fibre = planeNoise(p / vec2(0.68, 1.73), s.seed + 1122u);
    grain += 0.061 * fine * clamp(fibre.x, -2.0, 2.0);
    slope += fine * vec2(0.014, 0.006) * fibre.yz;
  }
  return Sward(seen, grass, tuft, grain, rot(slope, vec2(0.8, -0.6)));
}

// marsh: colour in rgb, roughness in a. The same pool and channel masks
// keep the geometry out of open water and flatten the reflections.
vec4 marshClass(OccSite s, vec3 bare, float broad, float mid, float tussockRaw, Sward sw, out float pool) {
  float fp = s.footprint;
  float keep = 1.0 - sm(0.6, 1.8, fp);
  float seen = 1.0 - sm(5.0, 12.0, fp);
  float ragged = clamp(0.06 * fp, 0.04, 0.5);
  float tussock = tussockRaw * keep;
  // Flood the low swales in the same order as swardAt. Narrow runs
  // connect the pools. The banks grade from submerged peat through
  // reed beds to the adjacent meadow, including at the coarse tiers.
  float level = broad + 0.39 * mid + 0.072 * tussock;
  float channel = broad - 0.29 * mid;
  float thread = exp2(-540.0 / max(fp * fp, 1.0) * channel * channel) * (1.0 - sm(2.5, 6.0, fp));
  float edge = 0.59 - level;
  pool = mix(0.23, max(sm(-ragged, ragged, -edge), 0.92 * thread), seen);
  float verge = max(1.0 - sm(0.06, 0.32, abs(edge)), 1.0 - sm(0.04, 0.24, abs(channel)));
  float sedge = sm(-0.45, 0.52, mid - 0.36 * broad + 0.14 * tussock);
  float season = 0.5 - 0.5 * cos(s.date * 6.2831855);
  vec3 wetGrass = mix(vec3(0.349, 0.332, 0.202), vec3(0.234, 0.311, 0.161), season);
  vec3 reed = mix(wetGrass, vec3(0.424, 0.406, 0.222), 0.70 * sedge);
  vec3 islet = mix(bare, reed, 0.74 + 0.24 * seen * verge);
  islet *= 1.0 + sw.grain + 0.095 * (sw.grass - 0.5) - 0.16 * seen * verge;
  float shoal = 1.0 - sm(0.0, 0.36, -edge);
  vec3 water = mix(vec3(0.145, 0.228, 0.243), vec3(0.24, 0.332, 0.267), shoal);
  vec3 bed = mix(islet, water, pool);
  return vec4(bed, mix(0.85, 0.23, pool));
}

float luma(vec3 c) {
  return dot(c, vec3(0.2126, 0.7152, 0.0722));
}

vec3 townClass(OccSite s, float green, vec3 bare, float mid, float fineRaw) {
  float keep = 1.0 - sm(1.0, 3.0, s.footprint);
  float fine = fineRaw * keep;
  vec3 earth = mix(mix(winterCrop(0.3), mix(vec3(0.55, 0.49, 0.36), vec3(0.58, 0.51, 0.32), (0.3 - 0.18) / 0.18), green), vec3(0.56, 0.50, 0.38), 0.25);
  vec3 soil = vec3(bare.x, min(bare.y, mix(bare.x, bare.z, 0.35)), bare.z);
  earth = mix(earth, soil * (luma(earth) / max(luma(soil), 0.001)), 0.4) * (1.0 + 0.08 * fine);
  vec3 yard = mix(earth, mix(vec3(0.45, 0.42, 0.30), vec3(0.41, 0.44, 0.28), green), 0.6 * sm(-0.1, 0.5, mid + 0.3 * fine));
  return yard * mix(1.0, luma(bare) / max(luma(yard), 0.001), 0.24);
}

// Every surface noise of occupation.rs paint from one noise3 call site (each surf() call was an inlined noise copy for FXC):
// nw = the two scales of wild-ground wander (43 ws, salts +0/+1 and 13 ws, +2/+3); then the palettes of grass (120, 34 m),
// heath (58, 15), marsh (41, 13, 2.1) and town (19, 5.3). Tussock and town grain are unfaded here; their classes apply the keep.
void paintNoise(OccSite s, float ws, bool wild, bool town, out vec4 nw, out vec4 na, out vec4 nb, out float nc) {
  const vec2 P[9] = vec2[9](vec2(120.0, 1013.0), vec2(34.0, 1014.0), vec2(58.0, 1039.0), vec2(15.0, 1040.0), vec2(41.0, 1061.0), vec2(13.0, 1062.0), vec2(2.1, 1063.0), vec2(19.0, 1103.0), vec2(5.3, 1104.0));
  nw = na = nb = vec4(0.0);
  nc = 0.0;
  // Samples 0..10 affect only wandering and wild classes. Town uses
  // 11..12, with the last one fully faded by townClass at 3 m/texel.
  int end = town ? (s.footprint < 3.0 ? 13 : 12) : 11;
  for (int k = wild ? 0 : 11; k < end + uLoopZero; k++) {
    int j = max(k - 4, 0);
    vec2 p = k < 4 ? vec2((k < 2 ? 43.0 : 13.0) * ws, float(1091 + k)) : P[j];
    float v = surf(s.world, p.x, s.seed + uint(p.y));
    nw += vec4(equal(ivec4(k), ivec4(0, 1, 2, 3))) * v;
    na += vec4(equal(ivec4(k), ivec4(4, 5, 6, 7))) * v;
    nb += vec4(equal(ivec4(k), ivec4(8, 9, 10, 11))) * v;
    nc += k == 12 ? v : 0.0;
  }
}

// class_material: colour in rgb, roughness in a.
vec4 classMaterial(int cls, OccSite s, float green, vec3 bare, float dry, vec4 na, vec4 nb, float nc) {
  vec4 c;
  if (cls == 1) c = vec4(mix(mix(vec3(0.39, 0.32, 0.19), vec3(0.38, 0.43, 0.20), green), bare, 0.34), 0.9);
  else if (cls == 2 || cls == 3) c = vec4(grassClass(s, green, bare, cls == 3, na.x, na.y), cls == 3 ? 0.87 : 0.84);
  else if (cls == 4) c = vec4(mix(bare, mix(vec3(0.45, 0.43, 0.27), vec3(0.42, 0.50, 0.27), green), 0.85), 0.87);
  else if (cls == 5) c = vec4(mix(bare, mix(vec3(0.39, 0.35, 0.25), vec3(0.33, 0.40, 0.24), green), 0.75), 0.86);
  else if (cls == 6) c = vec4(heathClass(green, bare, na.z, na.w), 0.9);
  else if (cls == 7) c = vec4(townClass(s, green, bare, nb.w, nc), 0.9);
  else c = vec4(mix(bare, vec3(0.45, 0.40, 0.31), 0.55), 0.91);
  if (cls == 1) c.rgb = mix(c.rgb, fieldDry(0.32, green, bare), dry);
  else if (cls == 2) c.rgb = mix(c.rgb, mix(bare, vec3(0.33, 0.40, 0.21) * (0.8 + 0.4 * green), 0.3), dry);
  else if (cls == 3 || cls == 6) c.rgb = mix(c.rgb, bare, dry);
  else if (cls == 4 || cls == 5) c.rgb = mix(c.rgb, mix(bare, vec3(0.55, 0.47, 0.30), 0.55), 0.45 * dry);
  // In the desert zone, yards and dry garden soil borrow the surrounding sand colour.
  // The wetness term in dry keeps irrigated plots distinct.
  if (zone() == 7) {
    if (cls == 7) c.rgb = mix(c.rgb, bare * 0.94, 0.86);
    else if (cls == 4 || cls == 5) c.rgb = mix(c.rgb, bare * 0.92, 0.76 * dry);
  }
  // Cold desert uses the steppe climate. Blend its dry plots into the local soil colour.
  if (uColdDesertPlots) {
    if (cls == 7) c.rgb = mix(c.rgb, bare, 0.72 * dry);
    else if (cls == 4 || cls == 5) c.rgb = mix(c.rgb, bare, 0.58 * dry);
  }
  return c;
}

void addClass(inout vec3 target, inout float roughness, float weight, vec4 c, vec3 micro) {
  target += weight * clamp(c.rgb * micro, 0.0, 1.0);
  roughness += weight * c.a;
}

// occupation.rs paint; `on` is false where Rust returns None.
Paint occPaint(Occupation occ, OccSite site, vec3 open, Holding hold) {
  Paint none;
  none.on = false;
  float distance = min(occ.open, -occ.woods);
  if (distance <= 0.0) return none;
  vec2 world = site.world;
  float fp = site.footprint;
  float dry = (1.0 - sm(0.8, 2.0, site.humidity)) * (1.0 - site.wet);
  float green = 0.5 - 0.5 * cos(site.date * 6.2831855);
  vec3 micro = clamp(site.micro, 0.35, 1.65);
  vec3 bare = open / micro;
  float cell = byteCell(uOccupation, uOccupationRect);
  float ws = max(cell / 24.0, 1.0);
  // Plots keep their surveyed edges. Only the wild colour lookup wanders.
  float vacantTown;
  float w[13] = occClasses(world, vacantTown);
  float hard = w[0] + w[8] + w[12];
  bool detail = mHasLandDetail() && rectContains(uLandDetailRect, world);
  float detailed = w[1] + w[4] + w[5];
  // The holdings raster alone decides where a holding lies: within reach of a holding texel its polygon share replaces the
  // class grid's cultivated weights, also where those are nil (a lane's cells, landUse.glsl cultivatedAround), and beside a
  // town or a farmstead building it stays under the built share. Left to the occupation weights, field limits followed the
  // class grid's cells.
  float built = w[7] + w[8];
  bool holdings = detail && built < 0.999;
  vec2 outer = holdings ? holdingLimit(world) : vec2(0.0);
  if (holdings && (detailed > 0.0 || outer.y > -detailEdgeRange())) {
    float share = min(holdingCoverage(world, fp, outer), 1.0 - built);
    vec3 kinds = detailed > 0.0 ? vec3(w[1], w[4], w[5]) / detailed : cultivatedAround(world);
    float rest = 1.0 - detailed - built;
    float other = rest > 0.001 ? (1.0 - share - built) / rest : 0.0;
    hard = (hard - w[8]) * other + w[8];
    w[9] *= other;
    w[1] = share * kinds.x;
    w[4] = share * kinds.y;
    w[5] = share * kinds.z;
  }
  float tended = w[1] + w[4] + w[5] + w[7] + w[9];
  float wild = max(1.0 - tended - hard, 0.0);
  float covered = tended + wild;
  if (covered <= 0.0) return none;
  vec4 nw, na, nb;
  float nc;
  paintNoise(site, ws, wild > 0.001, w[7] > 0.0, nw, na, nb, nc);
  if (wild > 0.001) {
    vec2 wandered = world + (nw.xy * 16.0 + nw.zw * 6.0) * ws;
    float ww[13] = occClasses(wandered);
    w[2] = wild * max(1.0 - ww[3] - ww[6] - ww[10], 0.0);
    w[3] = wild * ww[3];
    w[6] = wild * ww[6];
    w[10] = wild * ww[10];
  } else {
    w[2] = w[3] = w[6] = w[10] = 0.0;
  }
  vec3 target = vec3(0.0);
  float roughness = 0.0;
  bool field = false;
  // Rust's class order with constant class ids, one call each: FXC folds every classMaterial copy to its own branch.
  // A loop over the classes indexed the weights and branches dynamically and cost about 11 s of D3D11 compile.
  float k = w[1] / covered;
  if (k > 0.0) {
    // Keep wild earth and turf mottling off the cultivated area. Preserve a
    // small amount of achromatic relief across both crops and flooded beds.
    micro = mix(micro, vec3(1.0 + 0.16 * (luma(micro) - 1.0)), k);
    vec4 c;
    if (detail) {
      c = vec4(hold.color, hold.roughness);
      field = true;
    } else {
      c = classMaterial(1, site, green, bare, dry, na, nb, nc);
    }
    addClass(target, roughness, k, c, micro);
  }
  k = w[4] / covered;
  if (k > 0.0) addClass(target, roughness, k, classMaterial(4, site, green, bare, dry, na, nb, nc), micro);
  k = w[5] / covered;
  if (k > 0.0) addClass(target, roughness, k, classMaterial(5, site, green, bare, dry, na, nb, nc), micro);
  k = w[7] / covered;
  if (k > 0.0) {
    vec4 town = classMaterial(7, site, green, bare, dry, na, nb, nc);
    // Keep a trace of graded earth on undeveloped outskirts. The underlying soil
    // follows the local climate and season, including where a block was released.
    town.rgb = mix(town.rgb, bare, 0.4 * vacantTown / w[7]);
    addClass(target, roughness, k, town, micro);
  }
  k = w[9] / covered;
  if (k > 0.0) addClass(target, roughness, k, classMaterial(9, site, green, bare, dry, na, nb, nc), micro);
  Sward sw = Sward(0.0, 0.5, 0.0, 0.0, vec2(0.0));
  if (fp < 3.4 && wild > 0.001) sw = swardAt(site, nb.y, nb.z);
  // Keep the broad meadow colours through the first clump LOD.
  float growth = sw.seen * (1.0 - 0.75 * dry);
  float relief = 0.0;
  k = w[2] / covered;
  if (k > 0.0) {
    vec4 c = classMaterial(2, site, green, bare, dry, na, nb, nc);
    vec3 straw = mix(vec3(0.465, 0.401, 0.262), vec3(0.462, 0.446, 0.28), green);
    vec3 thick = mix(vec3(0.32, 0.34, 0.22), vec3(0.245, 0.346, 0.208), green);
    // Long and short swathes break up the surface without overlaying
    // plough lines or a fixed texture grid on uncultivated grass.
    float lay = clamp(0.48 * na.w + 0.34 * nb.y - 0.28 * na.y, -1.0, 1.0);
    float dryTip = sm(0.06, 0.62, lay + 0.16 * nb.x);
    c.rgb = mix(c.rgb, mix(straw, thick, sw.grass), 0.41 * growth);
    c.rgb = mix(c.rgb, straw, 0.26 * dryTip * (1.0 - sm(3.0, 8.0, fp)));
    c.rgb *= 1.0 + sw.grain + lay * 0.069 * (1.0 - sm(2.5, 6.0, fp));
    c.a += growth * (0.12 * sw.grass - 0.06);
    relief += k * growth * (0.32 + sw.grass);
    addClass(target, roughness, k, c, micro);
  }
  k = w[3] / covered;
  if (k > 0.0) {
    // Exposed earth where stock wears down the sward beside paths, with
    // taller ungrazed clumps away from the trampled margin.
    float verge = 1.0 - sm(0.35, 3.2, occ.room);
    float worn = clamp(0.78 * verge + 0.41 * (1.0 - sw.grass), 0.0, 1.0);
    float tall = sw.tuft * (1.0 - verge);
    vec4 c = classMaterial(3, site, green, bare, dry, na, nb, nc);
    vec3 soil = mix(bare, vec3(0.43, 0.32, 0.215), 0.55);
    vec3 grass = mix(c.rgb, vec3(0.257, 0.333, 0.189), tall * (0.3 + 0.47 * green));
    c.rgb = mix(c.rgb, mix(grass, soil, worn), growth) * (1.0 + 0.65 * sw.grain);
    c.a += growth * (0.06 * tall - 0.17 * worn);
    relief += k * growth * (0.24 + 1.1 * tall);
    addClass(target, roughness, k, c, micro);
  }
  k = w[6] / covered;
  if (k > 0.0) {
    vec4 c = classMaterial(6, site, green, bare, dry, na, nb, nc);
    float bloom = green * sm(0.22, 1.12, nb.z) * (1.0 - sm(0.32, 0.86, fp));
    vec3 flower = mix(vec3(0.62, 0.45, 0.14), vec3(0.48, 0.29, 0.39), sm(480.0, 930.0, rainfall()));
    vec3 bush = mix(vec3(0.196, 0.251, 0.162), flower, 0.30 * bloom);
    vec3 gap = mix(c.rgb, bare * vec3(1.09, 0.98, 0.91), 0.55 * (1.0 - sw.grass));
    c.rgb = mix(c.rgb, mix(gap, bush, 0.9 * sw.tuft), growth) * (1.0 + 1.24 * sw.grain);
    float clearing = sm(0.08, 0.88, 0.69 * na.x - 0.61 * na.y + 0.29 * nb.y);
    c.rgb = mix(c.rgb, vec3(0.51, 0.447, 0.269), 0.26 * clearing * (1.0 - sm(5.0, 12.0, fp)));
    c.a -= 0.14 * growth * (1.0 - sw.grass);
    relief += k * growth * (0.42 + 1.6 * sw.tuft);
    addClass(target, roughness, k, c, micro);
  }
  k = w[10] / covered;
  if (k > 0.0) {
    float pool;
    vec4 c = marshClass(site, bare, nb.x, nb.y, nb.z, sw, pool);
    relief += k * sw.seen * (1.0 - pool) * (0.36 + 1.5 * sw.grass);
    addClass(target, roughness, k, c, micro);
  }
  // The refined class of the area (vineyard, paddy, hay meadow...) repaints its parent's share (landClass.glsl).
  float inside;
  int lc = mLandClass(world, inside);
  if (lc > 0) target = landClassPaint(lc, inside, world, fp, green, bare, target / micro, landClassShare(lc, w) / covered, 0.0, field && hold.hasCrop ? hold.signedEdge : 1e9) * micro;
  // Vine relief (landClass.glsl lcV): each plant a bush lit from the sun side and darker toward its rim, with a soft
  // shadow on the soil opposite; both fade once a plant nears the pixel. The sun (from the top left of the map) is turned
  // into the plant frame (across the rows x 1.5, along them x 0.9 / 0.6).
  if (lcV.x < 9.0) {
    float a = (holdingAngle(world) / 256.0 - 0.5) * 3.1416;
    const vec2 SUN = vec2(-0.7071, -0.7071);
    vec2 sun = normalize(vec2(1.5 * dot(SUN, vec2(-sin(a), cos(a))), 1.5 * dot(SUN, vec2(cos(a), sin(a)))));
    float lit = 1.06 + 0.2 * dot(lcV.xy, sun) - 0.3 * lcV.z * lcV.z;
    float shadow = 1.0 - 0.35 * sm(1.15, 0.75, length(lcV.xy + 0.6 * sun));
    target *= mix(1.0, mix(shadow, lit, sm(1.05, 0.9, lcV.z)), sm(0.7, 0.3, fp) * landClassShare(lc, w) / covered);
  }
  float fieldShare = field ? w[1] : 0.0;
  float edgeWidth = fieldShare > 0.5 * covered ? max(fp, min(cell * 0.6, 12.0)) : max(fp * 2.0, min(cell * 3.0, 45.0));
  float width = min(edgeWidth * (1.0 + 1.5 * dry), cell * 6.0);
  float snow = site.snow;
  float paintSnow = snow;
  if (field && hold.hasCrop && snow >= 0.0 && snow < 1.0) {
    float h = 0.5 + 0.5 * sin(hold.crop * 211.0 + 0.7);
    float limit = 1.0 - sm(0.0, max(fp * 0.8, 1.5), max(hold.signedEdge, 0.0));
    float own = clamp(snow + (h - 0.5) * 2.8 * snow * (1.0 - snow), 0.0, 1.0) * (1.0 - 0.3 * limit);
    paintSnow = mix(snow, own, fieldShare / covered);
  }
  float wildDry = 0.3 * (w[2] + w[10]) + w[3] + w[6];
  float opacity = sm(0.0, width, distance) * (1.0 - dry * wildDry / covered) * (1.0 - paintSnow) * covered;
  vec2 slope = (field ? hold.slope * fieldShare : vec2(0.0)) + sw.slope * relief;
  return Paint(true, target, roughness, opacity, max(paintSnow - snow, 0.0) * covered, slope, w[10], clamp(2.0 * w[4] - 1.0, 0.0, 1.0), w[6]);
}
