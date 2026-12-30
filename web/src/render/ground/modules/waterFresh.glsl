// Fresh-water stage of water/mod.rs (pass water-fresh): lake shore spline, painted inland water, river channels, banks and the
// fresh-ice site, written as the WaterFresh words for the later water passes.

float waterShoreHash(vec2 c) {
  vec2 v = fract(c * vec2(127.1, 311.7));
  v += v.x * (v.x + 19.19) + v.y * (v.y + 19.19);
  return fract(v.x * v.y);
}

// Water::exposed_shore: the bed ink of a drawn-down lake margin.
vec3 waterExposedShore(vec2 world) {
  float n = 0.0;
  for (int k = 0; k < 2 + uLoopZero; k++) {
    vec2 p = world / (k == 0 ? 48.0 : 11.0), cell = floor(p), f = p - cell, u = f * f * (3.0 - 2.0 * f);
    n += (k == 0 ? 0.6 : 0.4) * mix(mix(waterShoreHash(cell), waterShoreHash(cell + vec2(1.0, 0.0)), u.x), mix(waterShoreHash(cell + vec2(0.0, 1.0)), waterShoreHash(cell + 1.0), u.x), u.y);
  }
  return uWaterBed * mix(0.92, 1.05, n);
}

float waterLakeHash(ivec2 c) {
  uvec2 v = uvec2(c);
  uint h = v.x * 374761393u ^ v.y * 668265263u ^ 1597334677u;
  h = (h ^ (h >> 13)) * 1274126177u;
  return float(h ^ (h >> 16)) / 4294967296.0 * 2.0 - 1.0;
}

// raster.rs lake_shore: lakeGeometry.ts cubic control field with its procedural sub-cell shoreline; -4 outside the grid.
float waterLakeShore(vec2 p, bool procedural) {
  ivec2 base = ivec2(floor(p)) - 1;
  vec2 t = fract(p), t2 = t * t, t3 = t2 * t, u = 1.0 - t;
  // Arrays, not vectors: D3D emulates dynamic vector indexing with helper calls.
  float wx[4] = float[4](u.x * u.x * u.x / 6.0, (3.0 * t3.x - 6.0 * t2.x + 4.0) / 6.0, (-3.0 * t3.x + 3.0 * t2.x + 3.0 * t.x + 1.0) / 6.0, t3.x / 6.0);
  float wy[4] = float[4](u.y * u.y * u.y / 6.0, (3.0 * t3.y - 6.0 * t2.y + 4.0) / 6.0, (-3.0 * t3.y + 3.0 * t2.y + 3.0 * t.y + 1.0) / 6.0, t3.y / 6.0);
  int n = textureSize(uLake, 0).x;
  float shore = 0.0;
  for (int k = 0; k < 16 + uLoopZero; k++) {
    ivec2 c = base + ivec2(k & 3, k >> 2);
    float h = all(greaterThanEqual(c, ivec2(0))) && all(lessThan(c, ivec2(n))) ? texelFetch(uLake, c, 0).r : -4.0;
    shore += h * wx[k & 3] * wy[k >> 2];
  }
  if (procedural && abs(shore) < 0.8) {
    float noise = 0.0;
    for (int k = 0; k < 3 + uLoopZero; k++) {
      vec2 g = p * (k == 0 ? 0.7 : k == 1 ? 2.3 : 6.1), f = fract(g);
      ivec2 a = ivec2(floor(g));
      f = f * f * (3.0 - 2.0 * f);
      noise += (k == 0 ? 0.18 : k == 1 ? 0.055 : 0.018) * mix(mix(waterLakeHash(a), waterLakeHash(a + ivec2(1, 0)), f.x), mix(waterLakeHash(a + ivec2(0, 1)), waterLakeHash(a + 1), f.x), f.y);
    }
    shore += (1.0 - sm(0.5, 0.8, abs(shore))) * noise;
  }
  return shore;
}

// Shore control, inside distance in pixels, distance from the shore and water elevation in metres.
vec4 waterLake(vec2 world, float fp, bool procedural, float groundHeight) {
  float spacing = uLakeRect.z / float(textureSize(uLake, 0).x);
  vec2 p = (world - uLakeRect.xy) / spacing - 0.5;
  // One loop keeps a single inlined copy of the 16-tap spline: centre, then +-x, +-y half a pixel away.
  float v[5];
  for (int k = 0; k < 5 + uLoopZero; k++) v[k] = waterLakeShore(p + (k == 0 ? vec2(0.0) : vec2(k == 1 ? 1.0 : k == 2 ? -1.0 : 0.0, k == 3 ? 1.0 : k == 4 ? -1.0 : 0.0) * (0.5 * fp / spacing)), procedural);
  vec4 field = mLake(world);
  return vec4(v[0], v[0] / max(abs(v[1] - v[2]) + abs(v[3] - v[4]), 1e-4), field.y, field.a > 0.0 ? field.b / field.a : groundHeight);
}

const float WATER_Q = 0.70710677;
// Water::ring_min directions: cardinals, BANK_RAYS, ROTATED_BANK_RAYS.
const vec2 WATER_RAYS[20] = vec2[20](vec2(1, 0), vec2(0, 1), vec2(-1, 0), vec2(0, -1), vec2(1, 0), vec2(WATER_Q, WATER_Q), vec2(0, 1), vec2(-WATER_Q, WATER_Q), vec2(-1, 0), vec2(-WATER_Q, -WATER_Q), vec2(0, -1), vec2(WATER_Q, -WATER_Q), vec2(0.9238795, 0.38268343), vec2(0.38268343, 0.9238795), vec2(-0.38268343, 0.9238795), vec2(-0.9238795, 0.38268343), vec2(-0.9238795, -0.38268343), vec2(-0.38268343, -0.9238795), vec2(0.38268343, -0.9238795), vec2(0.9238795, -0.38268343));

// Water::fresh_ice_site for painted inland water.
FreshIce waterFreshIceSite(LandSite s, bool interior, vec3 lake, bool painted, bool coarse) {
  // Multiscale lake ice (B): the look's lake_ice replaces the climate freeze of standing water.
  float freeze = uWaterLookKind == 1 && uWaterLookDry.w >= 0.0 ? uWaterLookDry.w : winterFreshFreeze(s.height);
  if (freeze <= 0.001) return FreshIce(0.0, 0.0, 0.0, 0.0, 0.0);
  float still = 0.0, shore = 0.0, edge = 0.0;
  if (interior) {
    still = painted ? sm(0.0, 2.0, lake.y) : 1.0;
    shore = 1.0 - sm(0.0, 24.0, lake.y);
    edge = 1.0 - sm(0.5, 3.5, lake.y);
  }
  float channel = freeze <= 0.5 ? 1.0 : 0.0, rim = 0.0;
  if (painted && !coarse) {
    float reach = winterShelf(freeze) / s.footprint;
    float radius[3] = float[3](1.6, max(reach, 1.0), max(0.5 * reach, 1.0));
    float ring[3] = float[3](1.0, 1.0, 1.0);
    for (int i = 0; i < 20 + uLoopZero; i++) {
      int set = i < 4 ? 0 : i < 12 ? 1 : 2;
      ring[set] = min(ring[set], mLakePaint(s.world + trunc(WATER_RAYS[i] * radius[set]) * s.footprint, s.footprint).a);
    }
    rim = 1.0 - sm(0.2, 0.9, ring[0]);
    float inner = freeze < 0.97 && still < 1.0 ? min(ring[1], ring[2]) : 1.0;
    channel = 1.0 - (1.0 - sm(0.35, 0.85, inner)) * min(reach, 1.0);
  }
  return FreshIce(freeze, channel, still, shore, mix(rim, edge, still));
}

float waterStreamLight(float depth) {
  return clamp(0.255 + 0.26 * (1.0 - depth) - 92.0 / 255.0, -0.18, 0.35);
}

// Water::inland. The painted dry-bed and damp terms vanish for lakeCoverage paint (red is 0, green never exceeds blue), so they are not ported.
Fresh waterInland(vec3 paint, float alpha, RiverChannel ch, LandSite s, inout Material m, float crown, bool interior, vec3 lake, bool painted, bool coarse, uint seed) {
  float fp = s.footprint, slope = length(s.gradient);
  Fresh f = Fresh(alpha * crown, 8.0, 0.0, 0.0, 0.0, 0.0, FreshIce(0.0, 0.0, 0.0, 0.0, 0.0), 0.0);
  if (painted) {
    f.light = clamp(paint.b - 92.0 / 255.0, -0.18, 0.35);
    f.foam = clamp((paint.g - 0.3) / 0.28, 0.0, 1.0);
  }
  if (f.wet <= 0.0) return f;
  if (interior) {
    f.bank = max(lake.z, 0.0);
    // Unpainted lake coverage is the box-filtered continuous outline.
    f.depth = (0.3 + f.bank * mix(0.04, 0.3, sm(0.03, 0.3, slope))) * (painted ? 1.0 : alpha);
    float inside = max(lake.y, 0.0) * fp;
    float opening = uWaterSwitch.w > 0.0 ? riverMouth(s.world, fp, true) : 0.0;
    // At the shoreline a running channel keeps its own optics. The inlet carries them
    // into the lake after the channel geometry ends.
    float transition = sm(0.0, max(2.0, 2.0 * fp), inside);
    float channel = ch.liquid * (1.0 - transition);
    f.inlet = mix(ch.liquid, opening, transition);
    float distance = mix(inside, f.bank, sm(0.16, 0.75, lake.x));
    float shelf = mix(9.0, 42.0, sm(-1.0, 1.0, pattern(s.world, 92.0, fp, seed + 909u))) / (1.0 + 7.0 * slope);
    f.transmission = exp2(-distance / shelf) * (1.0 - sm(0.01 * uWaterMapWidth, 0.016 * uWaterMapWidth, distance)) * (1.0 - f.inlet);
    f.light = mix(f.light, waterStreamLight(mix(0.77, ch.depth, channel)), f.inlet);
    f.foam = mix(f.foam, ch.foam, f.inlet);
    float drop = uWaterLakes.w * 80.0;
    if (drop > 1.0 && lake.y >= 0.0) {
      float retreat = drop * mix(0.16, 1.0, sm(-1.0, 1.0, pattern(s.world, 180.0, fp, seed + 905u))) / (1.0 + 8.0 * slope);
      float ring = (1.0 - sm(0.58 * retreat, retreat, inside)) * (1.0 - opening);
      m.albedo = mix(m.albedo, waterExposedShore(s.world), f.wet * ring * (1.0 - m.snow));
      f.wet *= 1.0 - ring;
    }
    f.wet = max(f.wet, ch.liquid * crown);
  }
  if (f.wet > 0.0) f.ice = waterFreshIceSite(s, interior, lake, painted, coarse);
  return f;
}

// Channel ice: border ice grown from the banks.
FreshIce winterChannelIce(float freeze, float bank, float fp, bool coarse) {
  if (coarse) return FreshIce(freeze, freeze <= 0.5 ? 1.0 : 0.0, 0.0, 0.0, 0.0);
  float reach = winterShelf(freeze) / fp, inward = bank / fp;
  float inner = freeze < 0.97 ? 0.5 + inward - max(reach, 1.0) : 1.0;
  return FreshIce(freeze, 1.0 - (1.0 - sm(0.35, 0.85, inner)) * min(reach, 1.0), 0.0, 0.0, 1.0 - sm(0.2, 0.9, inward - 0.5));
}

// Water::channel: exposed gravel, bank damp, the running thread and its border ice.
Fresh waterChannel(RiverChannel ch, LandSite s, inout Material m, float crown, bool coarse) {
  float bare = 1.0 - m.snow, fp = s.footprint;
  if (ch.bed > 0.0) {
    vec2 w = s.world, q = vec2(0.83 * w.x + 0.56 * w.y, -0.56 * w.x + 0.83 * w.y);
    float bend = riverNoise(w / 38.0);
    float wash = riverNoise(vec2(q.x / 53.0 + 1.7 * bend, q.y / 53.0 - 0.8 * bend));
    float lens = riverNoise(vec2(q.x / 21.0 - 2.3 * wash, q.y / 9.0 + 1.6 * wash));
    float fine = fp < 1.8 ? (riverNoise(vec2(w.x / 2.1 + 1.8 * lens, w.y / 2.1 - 2.4 * lens)) - 0.5) * (1.0 - sm(0.45, 1.8, fp)) : 0.0;
    vec3 inkBed = waterLookBedInk(); // the look's bed ink (B)
    vec3 bed = mix(mix(inkBed, vec3(0.66, 0.63, 0.56), 0.5), inkBed * 1.07, sm(0.19, 0.85, 0.65 * wash + 0.35 * lens) * (1.0 - 0.45 * ch.scour)) * mix(1.0, 0.47, ch.scour) + 0.055 * (wash - 0.5) + 0.048 * fine;
    if (uWaterLookKind > 0) bed = mix(bed, uWaterLookDry.rgb, 0.5 * (1.0 - ch.bedInterior));
    else bed.b = min(bed.b, bed.r - 0.155);
    m.albedo = mix(m.albedo, bed, ch.bed * bare * crown * 0.72);
  }
  if (ch.damp > 0.0) {
    float running = sm(0.2, 0.7, ch.dampRunning);
    // The existing damp mask follows both banks and fluctuates along
    // the reach. Reuse it for a grassy fringe outside the wet channel.
    if (uWaterLookKind == 0) {
      float apron = sm(0.0, 0.31, ch.damp) * running * crown * bare;
      float green = sm(0.0, 0.06, m.albedo.g - m.albedo.b) * (1.0 - sm(0.32, 0.68, length(s.gradient)));
      vec3 rush = mix(m.albedo * vec3(0.81, 0.92, 0.79), vec3(0.235, 0.305, 0.171), 0.53);
      m.albedo = mix(m.albedo, rush, 0.81 * apron * green);
    }
    m.albedo *= 1.0 - 0.3 * ch.damp * running * crown;
    m.albedo = mix(m.albedo, waterLookBedInk(), 0.4 * ch.damp * (1.0 - running) * bare * crown);
  }
  float wet = max(ch.liquid, ch.pools) * crown, freeze = uWaterLookKind == 1 ? ch.freeze : winterFreshFreeze(s.height);
  Fresh f = Fresh(wet, 8.0, 0.0, waterStreamLight(mix(0.77, ch.depth, ch.liquid)), ch.foam, 0.0, FreshIce(0.0, 0.0, 0.0, 0.0, 0.0), max(ch.bank, 0.0));
  if (wet > 0.0 && freeze > 0.001) f.ice = winterChannelIce(freeze, ch.bank, fp, coarse);
  return f;
}

// mod.rs apply_with_freshwater_pigment up to the fresh ice: decides sea / lake / river and runs Water::channel or Water::inland.
// Sea pixels keep the fresh state too: the sea cover mixes in the fresh water that remains after its ice.
WaterFresh waterFreshStage(LandSite site, Material base) {
  WaterFresh w = WaterFresh(false, false, Fresh(0.0, 0.0, 0.0, 0.0, 0.0, 0.0, FreshIce(0.0, 0.0, 0.0, 0.0, 0.0), 0.0), base.albedo, 0.0, 0.0, site.height);
  if (uWaterSwitch.x <= 0.0 || !site.inside) return w;
  uint seed = waterSeed();
  vec2 world = site.world;
  float fp = site.footprint;
  bool painted = uWaterLakes.x > 0.0, lakes = uWaterLakes.y > 0.0, coarse = fp >= 16.0;
  vec4 paint = painted ? mLakePaint(world, fp) : vec4(0.0);
  float alpha = paint.a;
  RiverChannel ch = riverChannelUnpack(tRiver0(), tRiver1());
  float sea = waterSeaCover(site);
  if (sea <= 0.0 && alpha <= 0.0 && (painted || !lakes) && ch.liquid == 0.0 && ch.bed == 0.0 && ch.damp == 0.0) return w;
  w.touched = true;
  w.channelLiquid = ch.liquid;
  // Keep fresh water in partially covered coastal pixels so the channel reaches the sea.
  if (sea >= 1.0) {
    w.f.light = waterStreamLight(0.77);
    return w;
  }
  bool hasLake = lakes && (!painted || alpha > 0.0);
  vec4 lake = hasLake ? waterLake(world, fp, uWaterLakes.z > 0.0, site.height) : vec4(0.0);
  if (!painted) alpha = hasLake ? clamp(lake.y + 0.5, 0.0, 1.0) : 0.0;
  bool channel = (!hasLake || lake.x <= 0.0) && (alpha <= 0.0 || ch.liquid > 0.0);
  w.interior = hasLake && (lake.x > 0.0 || (alpha > 0.0 && !channel));
  w.lakeDistance = lake.z;
  if (w.interior) w.lakeLevel = lake.w;
  Material wet = base;
  if (channel) w.f = waterChannel(ch, site, wet, waterCrown(site), coarse);
  else if (alpha > 0.0) w.f = waterInland(paint.rgb / max(paint.a, 1e-6), alpha, ch, site, wet, waterCrown(site), w.interior, lake.xyz, painted, coarse, seed);
  // Fade the riverbed shading into suspended sediment before the offshore capsule ends.
  w.f.light = mix(w.f.light, waterStreamLight(0.77), sm(0.5, 1.0, sea));
  w.inland = wet.albedo;
  return w;
}
