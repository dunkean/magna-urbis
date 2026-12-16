// occupation.rs (land-use paint from terrainMaterialOccupation.ts) and the occupation ByteTexture queries of forest.rs
// (ForestField::occupation, ByteTexture::classes). Class ids: 1 field, 2 meadow, 3 pasture, 4 orchard, 5 garden,
// 6 heath, 7 town, 8 building, 9 lane, 10 marsh, 11 farmstead clearing, 12 hard.

uniform bool uColdDesertPlots;

void paintApply(Paint p, OccSite s, inout Material m) {
  if (p.opacity <= 0.0 && p.extraSnow <= 0.0) return;
  m.albedo = toDisplay(paintAlbedo(p, toLinear(m.albedo), s.floor));
  m.roughness = mix(m.roughness, p.roughness, p.opacity);
  vec3 normal = mix(m.normal, normalize(vec3(-s.gradient, 1.0)), p.opacity * p.marsh * 0.6);
  m.normal = normalize(vec3(normal.xy - p.fieldSlope * p.opacity * p.fieldShare, normal.z));
}

vec3 grassClass(OccSite s, float green, vec3 bare, bool grazed, float broad, float mid) {
  float ragged = 0.12 + 0.05 * s.footprint;
  float community = (1.0 - sm(4.0, 14.0, s.footprint)) * (sm(-ragged, ragged, broad + 0.6 * mid) - 0.5);
  vec3 color = mix(mix(vec3(0.36, 0.38, 0.24), vec3(0.30, 0.42, 0.21), green), mix(vec3(0.40, 0.37, 0.25), vec3(0.40, 0.43, 0.24), green), 0.5 + community);
  if (grazed) {
    color = mix(color, mix(vec3(0.42, 0.39, 0.28), vec3(0.42, 0.44, 0.27), green), 0.45) * (1.0 + 0.03 * community);
  } else {
    float keep = 1.0 - sm(0.8, 2.2, s.footprint);
    if (keep > 0.0) color *= 1.0 + keep * 0.03 * cos(dot(s.world, vec2(0.31, 0.95)) * 1.05 + 2.0 * broad);
  }
  return mix(bare, color, 0.62) * (1.0 + 0.035 * community);
}

vec3 heathClass(OccSite s, float green, vec3 bare, float broad, float mid) {
  uint salt = s.seed + 1039u;
  float t = clamp(0.5 + 0.8 * broad + 0.5 * mid, 0.0, 1.0);
  vec3 gorse = mix(vec3(0.28, 0.30, 0.20), vec3(0.25, 0.32, 0.18), green);
  vec3 ground = mix(bare, mix(mix(vec3(0.40, 0.33, 0.23), vec3(0.34, 0.37, 0.21), green), gorse, sm(0.35, 0.75, t)), 0.5);
  if (s.footprint < 0.8 && t > 0.4) {
    vec2 cell = s.world / 3.8 + vec2(mid, broad);
    uint h = fhash(ivec3(floor(cell), 0), salt + 2u);
    vec2 d = cell - floor(cell) - 0.5 - 0.34 * (vec2(h & 255u, (h >> 8) & 255u) / 255.0 - 0.5);
    float size = 0.14 + 0.08 * float((h >> 16) & 255u) / 255.0;
    vec2 a = d / vec2(size, 0.72 * size);
    vec2 b = (d - vec2(0.6, -0.3) * size) / (vec2(0.67, 0.8) * size);
    float tuft = max(1.0 - min(dot(a, a), dot(b, b)), 0.0);
    float seen = (1.0 - sm(0.18, 0.8, s.footprint)) * sm(0.4, 0.68, t);
    ground = mix(ground, gorse * (0.72 + 0.55 * tuft - 0.18 * a.y), seen * sm(0.0, 0.45, tuft));
  }
  return ground;
}

// marsh: colour in rgb, roughness in a.
vec4 marshClass(OccSite s, vec3 bare, float broad, float mid, float tussockRaw) {
  float fp = s.footprint;
  float keep = 1.0 - sm(0.6, 1.8, fp);
  float seen = 1.0 - sm(5.0, 12.0, fp);
  float ragged = clamp(0.06 * fp, 0.04, 0.5);
  float tussock = tussockRaw * keep;
  float channel = broad - 0.3 * mid;
  float thread = exp2(-1100.0 / max(fp * fp, 1.0) * channel * channel) * (1.0 - sm(2.5, 6.0, fp));
  float pool = mix(0.33, max(sm(0.47 - ragged, 0.47 + ragged, broad + 0.45 * mid + 0.1 * tussock), 0.85 * thread), seen);
  float sedge = mix(0.5, sm(-ragged, ragged, mid - 0.4 * broad + 0.3 * tussock), seen);
  vec3 rush = mix(vec3(0.30, 0.34, 0.20), vec3(0.38, 0.36, 0.22), sedge) * (1.0 + 0.09 * (sm(0.1, 0.4, tussock) - 0.4 * keep));
  return vec4(mix(mix(bare, rush, 0.6), vec3(0.24, 0.29, 0.26), pool * 0.55), mix(0.78, 0.16, pool));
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
void paintNoise(OccSite s, float ws, out vec4 nw, out vec4 na, out vec4 nb, out float nc) {
  const vec2 P[9] = vec2[9](vec2(120.0, 1013.0), vec2(34.0, 1014.0), vec2(58.0, 1039.0), vec2(15.0, 1040.0), vec2(41.0, 1061.0), vec2(13.0, 1062.0), vec2(2.1, 1063.0), vec2(19.0, 1103.0), vec2(5.3, 1104.0));
  nw = na = nb = vec4(0.0);
  nc = 0.0;
  for (int k = 0; k < 13 + uLoopZero; k++) {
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
  else if (cls == 6) c = vec4(heathClass(s, green, bare, na.z, na.w), 0.9);
  else if (cls == 10) c = marshClass(s, bare, nb.x, nb.y, nb.z);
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
Paint occPaint(vec2 signedDistances, OccSite site, vec3 open, Holding hold) {
  Paint none;
  none.on = false;
  float distance = min(signedDistances.x, -signedDistances.y);
  if (distance <= 0.0) return none;
  vec2 world = site.world;
  float fp = site.footprint;
  float dry = (1.0 - sm(0.8, 2.0, site.humidity)) * (1.0 - site.wet);
  float green = 0.5 - 0.5 * cos(site.date * 6.2831855);
  vec3 micro = clamp(site.micro, 0.35, 1.65);
  vec3 bare = open / micro;
  float cell = byteCell(uOccupation, uOccupationRect);
  float ws = max(cell / 24.0, 1.0);
  vec4 nw, na, nb;
  float nc;
  paintNoise(site, ws, nw, na, nb, nc);
  vec2 broad = nw.xy;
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
  if (wild > 0.001) {
    vec2 wandered = world + (broad * 16.0 + nw.zw * 6.0) * ws;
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
  k = w[2] / covered;
  if (k > 0.0) addClass(target, roughness, k, classMaterial(2, site, green, bare, dry, na, nb, nc), micro);
  k = w[3] / covered;
  if (k > 0.0) addClass(target, roughness, k, classMaterial(3, site, green, bare, dry, na, nb, nc), micro);
  k = w[6] / covered;
  if (k > 0.0) addClass(target, roughness, k, classMaterial(6, site, green, bare, dry, na, nb, nc), micro);
  k = w[10] / covered;
  if (k > 0.0) addClass(target, roughness, k, classMaterial(10, site, green, bare, dry, na, nb, nc), micro);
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
  return Paint(true, target, roughness, opacity, max(paintSnow - snow, 0.0) * covered, fieldShare, field ? hold.slope : vec2(0.0), w[10], clamp(2.0 * w[4] - 1.0, 0.0, 1.0), w[6]);
}
