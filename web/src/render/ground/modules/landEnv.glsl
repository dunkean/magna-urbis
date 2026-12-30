// Environment, snow and landforms.

float quantile(float share) {
  float p = clamp(share, 0.001, 0.999);
  return 0.5 * log((1.0 - p) / p);
}

float formBand(float share, float feather, float field) {
  if (share <= 0.0) return 0.0;
  float q = quantile(share);
  return sm(q - feather, q + feather, field);
}

Landforms landforms(Site site, vec4 shares, float washStrength, float mottle, float mosaic, float open, float tended, uint seed) {
  Landforms none = Landforms(0.0, 0.0, 0.0, 0.0, 0.0, 0.0);
  if (open <= 0.003 || shares.x + shares.y + shares.z + shares.w == 0.0) return none;
  float fp = site.footprint;
  float slope = length(site.surface.gradient);
  float edge = 0.42 * pattern(site.world, 210.0, fp, seed + 771u) + 0.2 * pattern(site.world, 48.0, fp, seed + 772u);
  float free = open * (1.0 - sm(0.2, 0.8, tended + 0.3 * edge * tended * (1.0 - tended)));
  float rel = clamp(site.tpi * 40.0, -1.0, 1.0);
  float width = clamp(0.006 * fp, 0.035, 0.6);
  float soft = max(width, 0.3);
  float gentle = 1.0 - sm(0.10, 0.28, slope);
  float basin = -0.6 * (mosaic + mottle) - 1.4 * rel + 0.5 * edge;
  float level = 1.0 - sm(0.012, 0.04, slope);
  float pan = formBand(shares.w, width, basin) * level;
  float rim = shares.w > 0.0 ? sm(quantile(shares.w) - 0.3 - width, quantile(shares.w) - 0.1, basin) * level * (1.0 - pan) : 0.0;
  float sand = formBand(shares.x, soft, 0.95 * mosaic - 0.8 * rel + 0.3 * edge) * (1.0 - sm(0.06, 0.18, slope)) * (1.0 - pan);
  float pavement = formBand(shares.z, width, 0.6 * mosaic + 1.4 * rel + edge) * gentle * (1.0 - pan) * (1.0 - sand);
  float gravel = formBand(shares.y, soft, -0.95 * mosaic + 0.5 * rel + 0.3 * edge) * gentle * (1.0 - pan) * (1.0 - sand) * (1.0 - pavement);
  float wash = washStrength * sm(0.15, 0.6, -rel) * sm(0.015, 0.06, slope) * (1.0 - sm(0.2, 0.4, slope)) * (1.0 - pan) * (1.0 - sand);
  return Landforms(sand * free, gravel * (1.0 - 0.7 * wash) * free, pavement * (1.0 - 0.85 * wash) * free, pan * free, rim * free, wash * free);
}

Environment environment(Site site, float temperature, float rainfall, uint seed, float bank, float water, float woody, float tended, bool floorOnly) {
  vec2 world = site.world;
  float fp = site.footprint, tpi = site.tpi;
  Surface surface = site.surface;
  vec4 art0 = uClimateArt[0], soilArt = uClimateArt[1], forms = uClimateArt[6];
  float date = uClimateSeason.x, thaw = uClimateSeason.z, rainShift = uClimateSeason.w;
  // World-pass noises with this footprint's pattern fades.
  vec4 fields = worldEnvironment(world);
  float province = fields.x;
  vec3 raw = fields.yzw;
  vec3 scale = vec3(2400.0, 670.0, 900.0);
  vec3 keep = 1.0 - vec3(sm(scale.x * 0.12, scale.x * 0.3, fp), sm(scale.y * 0.12, scale.y * 0.3, fp), sm(scale.z * 0.12, scale.z * 0.3, fp));
  float mosaic = 0.72 * raw.x * keep.x + 0.28 * raw.y * keep.y;
  float slope = length(surface.gradient);
  float valley = sm(0.0, -0.10, tpi), ridge = sm(0.0, 0.10, tpi);
  float exposure = clamp(0.5 + 0.28 * surface.gradient.y / max(0.2, slope) + 0.22 * ridge - 0.22 * valley, 0.0, 1.0);
  float snowExposure = 0.65 * (exposure - 0.5);
  float annual = temperature - 0.0065 * surface.height;
  float amplitude = 6.0 + 0.5 * max(10.0 - temperature, 0.0);
  float warm = annual + amplitude, cold = annual - amplitude - uClimateYear.x;
  float phase = 0.5 - 0.5 * cos(TAU * fract(date + 1.0 - 0.08));
  float seasonal = mix(cold, warm, phase);
  float arid = 1.0 - sm(0.35, 1.0, rainfall / max(20.0 * temperature + 280.0, 120.0));
  bank = bank > 0.0 ? 0.9 * sm(0.02, 0.3, bank * max(1.0 + 0.45 * pattern(world, 70.0, fp, seed + 791u), 0.2)) : 0.0;
  float threshold = max(120.0, 20.0 * ((warm + cold) * 0.5) + 280.0);
  float summerRain = rainfall * 0.5 * (1.0 + rainShift), winterRain = rainfall * 0.5 * (1.0 - rainShift);
  float supply = clamp((summerRain + winterRain) / threshold, 0.0, 5.0);
  float potential = clamp((summerRain + winterRain) / threshold * exp(0.12 * mosaic) * (1.0 + 0.45 * valley - 0.14 * ridge) + bank * 0.8, 0.0, 5.0);
  Environment e;
  e.sand = clamp((0.15 + 0.50 * arid) * (1.0 - 0.65 * sm(0.16, 0.7, slope)) + 0.13 * valley * (1.0 - sm(0.5, 1.4, potential)), 0.0, 1.0);
  e.clay = clamp(0.18 + 0.25 * valley + 0.16 * (1.0 - e.sand) - 0.12 * slope, 0.0, 1.0 - e.sand);
  float room = max(1.0 - e.sand - e.clay, 0.0);
  e.rock = clamp(sm(0.20, 0.85, slope) * (0.65 + 0.35 * sm(-0.5, 0.9, mosaic)) + 0.12 * ridge * (1.0 - sm(0.5, 1.5, potential)), 0.0, 1.0);
  float local = seasonal + snowExposure + 0.35 * mosaic;
  e.perennial = perennialSnow(warm + snowExposure, supply, slope);
  float snow = max(snowCover(seasonal + snowExposure, supply, slope, valley), e.perennial);
  e.grass = clamp(sm(0.12, 0.8, potential) * sm(0.0, 9.0, warm) * (1.0 - e.rock) * (1.0 - snow), 0.0, 1.0);
  float snowTemperature = local + thaw;
  float zoneSupply = clamp(rainfall / threshold, 0.0, 5.0);
  if (thaw != 0.0) snow = max(snowCover(snowTemperature, zoneSupply, slope, valley), perennialSnow(warm + snowExposure, zoneSupply, slope));
  vec2 st = snowDistribution(site, snow, vec2(warm, snowTemperature), zoneSupply, exposure, e.rock, seed, uClimateYear.w);
  e.snow = st.x;
  e.thinSnow = st.y;
  e.mottle = raw.z * keep.z;
  float low = max(sm(0.0, -0.05, tpi), sm(35.0, 6.0, surface.height));
  float wet = min(art0.w * uClimateYear.z, 1.0) * (1.0 - sm(0.012, 0.06, slope)) * low * (0.35 + 0.65 * sm(-0.6, 0.5, e.mottle)) * (1.0 - e.snow);
  float traceOrganic = min(room, clamp(0.18 * sm(0.6, 2.0, potential) * (1.0 - sm(0.12, 0.7, slope)) + 0.13 * valley, 0.0, 0.6));
  float rain = mix(winterRain, summerRain, phase) * 2.0 / threshold;
  float moisture = clamp((0.62 * potential + 0.38 * rain) * (1.0 - 0.18 * sm(16.0, 34.0, local)) + 0.18 * valley + bank * 0.6, 0.0, 4.0);
  e.moisture = clamp(moisture + 1.6 * wet, 0.0, 4.0);
  e.mineral = mix(0.5, clamp(0.5 + 0.42 * province, 0.0, 1.0), 1.0 - sm(600.0, 2400.0, fp));
  e.tone = mix(0.5, clamp(0.5 + 0.13 * mosaic - 0.06 * valley, 0.0, 1.0), 1.0 - sm(120.0, 500.0, fp));
  e.units = landforms(site, forms, uClimateArt[8].w, e.mottle, (e.tone - 0.5 + 0.06 * valley) / 0.13, (1.0 - sm(0.15, 0.5, woody)) * (1.0 - wet) * (1.0 - water), tended, seed);
  e.bare = 0.7 * wet;
  float treelineShift = uClimateArt[5].w;
  if (soilArt.x != 0.0 || soilArt.y != 0.0 || forms != vec4(0.0) || treelineShift != 0.0) {
    e.sand = clamp(e.sand + soilArt.y * (1.0 - sm(0.1, 0.5, slope)) * (1.0 - wet) + 0.5 * e.units.sand, 0.0, 1.0);
    float knob = sm(0.0, 0.08, tpi) * sm(-0.1, 0.5, e.mottle) * sm(0.05, 0.2, slope);
    // Woods hold their soil: the zone's slope exposure only bares open ground. Unmasked, it raised `bare` on every wooded
    // mountain slope and forest.glsl took the stand away there (flat forest symbols vanished on slopes).
    float exposed = clamp(soilArt.x * max(sm(0.05, 0.35, slope), 0.75 * knob) * (1.0 - wet) * (1.0 - sm(0.15, 0.5, woody)) + 0.6 * e.units.pavement, -e.rock, 1.0 - e.rock);
    e.bare = clamp(max(exposed, 0.0) + e.bare + e.units.sand + e.units.pan, 0.0, 1.0);
    if (treelineShift > 0.0) {
      float above = 1.0 - sm(6.0 + treelineShift, 8.0 + treelineShift, warm);
      e.bare = max(e.bare, above);
      e.grass = max(e.grass, above * sm(-1.0, 3.0, warm) * (1.0 - e.rock) * (1.0 - e.snow));
    }
    e.rock += exposed;
    e.grass *= (1.0 - max(exposed, 0.0)) * (1.0 - min(e.units.sand + 0.7 * e.units.gravel + e.units.pavement + e.units.pan, 1.0));
  }
  e.grass *= soilArt.w;
  e.organic = clamp(traceOrganic + soilArt.z * (0.4 + 0.6 * wet), 0.0, max(1.0 - e.sand - e.clay, 0.0));
  float fringe = bank * (1.0 - sm(0.12, 0.45, slope)) * (1.0 - e.snow) * (1.0 - e.rock);
  float sterile = min(1.0, e.units.pan + e.units.rim + e.units.sand + e.units.pavement);
  e.grass = max(e.grass, 0.9 * fringe * (1.0 - sterile)) * (1.0 - water);
  e.wet = max(wet, mix(0.4, 0.8, arid) * fringe);
  e.regionalForest = vec2(0.0);
  if (floorOnly) {
    float tropical = sm(16.0, 23.0, cold) * sm(1.5, 3.0, potential);
    float treeClimate = sm(5.0, 9.0, warm + 0.7 * mosaic + 0.6 * valley);
    float stands = clamp(1.0 + (0.20 - 0.15 * tropical) * mosaic - 0.17 * sm(0.7, 1.4, mosaic) * (1.0 - tropical), 0.55, 1.15);
    float c = clamp(sm(0.38, 1.65, potential) * (0.72 + 0.25 * tropical) * treeClimate * stands * (1.0 - e.rock) + 0.5 * bank * treeClimate, 0.0, 0.985);
    float needle = clamp(1.0 - sm(9.0, 19.0, warm) + 0.25 * sm(0.2, 0.8, province) - tropical, 0.0, 1.0);
    e.regionalForest = vec2(c * art0.x, mix(needle, art0.y, art0.z));
  }
  e.temperature = local;
  e.slope = slope;
  return e;
}

// Stage 1b of LandTile::pixel: environment, snow and landforms (after the retained beach).
LandEnv landEnv(vec2 world, LandSiteSub s) {
  float fp = bakeFootprint();
  LandEnv e;
  e.tended = 0.0;
  e.beach = s.sub.beach;
  e.diagnostic = vec3(0.0);
  if (!s.inside) return e;
  uint seed = landSeed();
  float T = temperature(), R = rainfall();
  bool floorOnly = uLandForest.x > 0.0 && uLandForest.y <= 0.0;
  bool field = mHasForestField();
  vec4 art0 = uClimateArt[0];
  float landHeight = s.landHeight, water = s.water;
  Site envSite = Site(world, Surface(max(landHeight, 0.001), s.surfaceGradient), s.envTpi, fp, s.shore, s.openness);
  Substrate sub = s.sub;
  float bank = field ? bankRibbon(world, fp) : 0.0;
  bool beachKept = field && mHasBeach();
  float retainedBeach = beachKept ? mBeach(world) : 0.0;
  if (beachKept) sub.beach = retainedBeach;
  bool hasForms = uClimateArt[6] != vec4(0.0);
  vec3 env3 = vec3(0.0);
  // The stand (woody, leaf, needle) feeds landforms, the vegetation diagnostic and the woodland looks.
  if (hasForms || uPhysicalLookKind == 1 || lookWoodland()) env3 = field ? forestEnvironment(world) : vec3(min(sub.woods * art0.x, 1.0), uClimateSeason.y, art0.y);
  float tended = 0.0;
  if ((hasForms || floorOnly) && field && mHasOccupation() && rectContains(uOccupationRect, world)) tended = tendedShare(occClasses(world));
  Environment env = environment(envSite, T, R, seed, bank, water, env3.x, tended, floorOnly);
  env.grass *= 1.0 - retainedBeach;
  env.rock *= 1.0 - retainedBeach;
  if (uPhysicalLookKind == 1) e.diagnostic = lookDiagnostic(vec4(env.temperature, env.sand, env.clay, env.organic), vec4(env.mineral, env.rock, env.moisture, env.grass), vec4(env3.x * (1.0 - env.bare) * (1.0 - water), env3.yz, env.perennial), landHeight > 0.0 ? env.snow : 0.0);
  e.env = env;
  e.beach = sub.beach;
  e.tended = tended;
  return e;
}
