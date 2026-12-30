// Shore and coast relief, TPI taps, water cover and the substrate with lithology.

float shoreNoise(vec2 p, uint seed) {
  vec2 i = floor(p), f = p - i;
  uvec2 c = uvec2(ivec2(i));
  vec4 v = vec4(0.0);
  for (int k = 0; k < 4 + uLoopZero; k++) {
    uvec2 d = uvec2(k & 1, k >> 1);
    uint h = (c.x + d.x) * 374761393u ^ (c.y + d.y) * 668265263u ^ seed;
    h = (h ^ (h >> 13)) * 1274126177u;
    h ^= h >> 16;
    float angle = float(h) / 4294967296.0 * TAU;
    v += vec4(equal(ivec4(k), ivec4(0, 1, 2, 3))) * dot(vec2(cos(angle), sin(angle)), f - vec2(d));
  }
  float u = quintic(f.x), w = quintic(f.y);
  return (v.x + (v.y - v.x) * u + (v.z - v.x) * w + (v.x - v.y - v.z + v.w) * u * w) * 1.4;
}

float coastOffset(vec2 world, float height, float slope, float cell, float fp) {
  float reach = slope * cell * 1.5;
  if (abs(height) >= reach || fp >= 2.0 * cell) return 0.0;
  float rough = clamp(0.15 + 0.6 * sm(0.03, 0.22, slope) + 0.45 * shoreNoise(world / (cell * 40.0), 104729u), 0.08, 1.0);
  const vec3 WAVES[4] = vec3[4](vec3(4.0, 0.34, 0.3), vec3(2.0, 0.20, 1.1), vec3(1.0, 0.12, 2.2), vec3(0.5, 0.07, 0.7));
  float sum = 0.0;
  for (int i = 0; i < 4 + uLoopZero; i++) {
    float wavelength = WAVES[i].x * cell;
    float weight = clamp(wavelength / fp * 0.5 - 1.0, 0.0, 1.0);
    if (weight == 0.0) break;
    float s = sin(WAVES[i].z), c = cos(WAVES[i].z);
    sum += WAVES[i].y * weight * shoreNoise(vec2(world.x * c - world.y * s, world.x * s + world.y * c) / wavelength, 7919u * uint(i + 1));
  }
  return reach / 1.5 * rough * sum * sm(0.0, 1.0, 1.0 - abs(height) / reach);
}



Substrate substrate(Site site, float temperature, float rainfall, uint seed) {
  vec2 xy = site.world;
  float fp = site.footprint, tpi = site.tpi;
  // Macro tones from the world pass; grove, crag and fine depend on the footprint and stay here, from one fbm call site.
  vec4 macro, lithology;
  worldSite(xy, macro, lithology);
  float m1 = macro.x, m2 = macro.y, pv = macro.z;
  vec2 f3[3];
  for (int i = 0; i < 3 + uLoopZero; i++) f3[i] = fbm(vec3(xy, 0.0), i == 0 ? 4800.0 : i == 1 ? 700.0 : 240.0, 4, fp, seed + uint(3 + i));
  vec2 grove = f3[0], crag = f3[1], fine = f3[2];
  float groveTone = tone(grove), cragTone = tone(crag), fineTone = tone(fine);
  float h = max(site.surface.height, 0.0);
  vec3 soil = mix(vec3(0.34, 0.29, 0.22), vec3(0.70, 0.50, 0.33), 1.0 - sm(0.35, 1.0, rainfall / max(20.0 * temperature + 280.0, 120.0)));
  float summer = clamp(temperature + 6.0 - 0.0065 * h, -45.0, 45.0);
  float winter = clamp(temperature - 6.0 - 0.0065 * h, -45.0, 45.0);
  float locality = 1.0 - sm(600.0, 6000.0, fp);
  float terrain = sm(0.015, 0.12, abs(tpi));
  float jitter = 0.8 * m2 * locality * (0.25 + 0.75 * terrain);
  float hot = max(summer, winter) + jitter, cold = min(summer, winter) + jitter;
  float now = winter + (summer - winter);
  float threshold = max(20.0 * (summer + winter) * 0.5 + 280.0, 120.0);
  float wetShift = exp(0.10 * m1 * locality);
  float valley = sm(0.0, -0.12, tpi), ridge = sm(0.0, 0.12, tpi);
  float humid = max(rainfall, 0.0) / threshold * wetShift;
  humid *= 1.0 + 0.7 * valley * (1.0 - sm(1.5, 3.0, humid)) - 0.18 * ridge;
  float humidNow = max(rainfall, 0.0) / threshold * wetShift * (1.0 + 0.7 * valley - 0.18 * ridge);
  float slope = length(site.surface.gradient);
  float grade = slope * pow(max(fp, 30.0) / 30.0, 0.3);
  float arid = 1.0 - sm(0.35, 1.0, humid);
  float tropical = sm(13.0, 19.0, cold);
  float boreal = 1.0 - sm(-14.0, -3.0, cold);

  // lithology
  float band0 = lithology.x * (1.0 - sm(1080.0, 2700.0, fp));
  float band1 = lithology.y * (1.0 - sm(730.0, 1830.0, fp));
  float band2 = lithology.z * (1.0 - sm(230.0, 570.0, fp));
  float la = 0.9 * band0 + 0.75 * groveTone + 0.3 * cragTone + 0.35 * m1 + 0.7 * sm(300.0, 1800.0, h);
  float lb = 0.8 * band1 + 0.7 * band2 + 0.3 * cragTone + 0.35 * m2;
  float tiltAngle = float(seed & 1023u) * 0.00613592;
  float tilt = dot(xy, vec2(cos(tiltAngle), sin(tiltAngle)));
  float rise = h + 0.03 * tilt + 70.0 * groveTone + 14.0 * cragTone;
  float contact = 1.0 - sm(0.125, 0.25, fp * (grade + 0.2) / 460.0);
  float wide = 1.1 - 0.8 * contact;
  float bands = sm(-wide, wide, lb + 2.2 * contact * bed(rise / 460.0 + 0.9 * bed(rise / 270.0, seed + 35u), seed + 36u));
  float crystal = sm(-0.3, 0.3, la);
  vec3 lith = mix(mix(mix(vec3(0.76, 0.72, 0.62), vec3(0.68, 0.49, 0.31), bands), mix(vec3(0.62, 0.54, 0.52), vec3(0.37, 0.41, 0.46), sm(-0.35, 0.35, lb - 0.6 * la)), crystal), vec3(0.21, 0.21, 0.22), sm(1.05, 1.4, 0.7 * (lb - la)));
  float geoRise = rise + 0.06 * tilt + 34.0 * cragTone;
  float bedded = 1.0 - crystal;

  float lum = dot(lith, vec3(0.2126, 0.7152, 0.0722));
  float frost = 1.0 - sm(2.0, 10.0, hot);
  vec3 weathered = mix(lith, vec3(lum), 0.25) * vec3(0.78, 0.68, 0.56) * (1.0 - 0.22 * sm(0.8, 2.2, humid));
  soil = mix(soil, weathered, 0.45);
  vec3 sand = mix(mix(vec3(0.80, 0.66, 0.46), vec3(0.70, 0.50, 0.33), sm(-0.3, 0.5, pv)), weathered * 1.25, 0.35);
  vec3 desert = mix(vec3(0.55, 0.46, 0.36), sand, sm(-0.4, 0.4, m2 + 0.6 * groveTone + 1.5 * 0.5 - 0.5 - 0.8 * grade / ROCK_TAN));
  soil = mix(soil, desert, arid * 0.6);
  soil = mix(soil, vec3(0.50, 0.29, 0.17), tropical * sm(1.0, 2.0, humid) * 0.5);
  float steppe = (1.0 - arid) * (1.0 - tropical) * (1.0 - boreal) * sm(0.8, 1.2, humid) * (1.0 - sm(1.6, 2.4, humid));
  soil = mix(soil, vec3(0.25, 0.21, 0.16), steppe * 0.35);
  soil = mix(soil, soil * vec3(0.86, 0.90, 0.96), frost * 0.6);
  soil *= (1.0 - 0.12 * valley + 0.08 * ridge) * (1.0 + 0.035 * m1 * locality + 0.045 * groveTone + 0.05 * fineTone);

  vec3 stain = mix(lith * vec3(0.70, 0.66, 0.62), lith * vec3(1.1, 0.84, 0.64), sm(-0.2, 0.6, m2 + 0.5 * groveTone));
  vec3 rock = mix(lith, stain, arid * 0.8);
  rock = mix(rock, mix(rock, vec3(lum), 0.55) * vec3(0.92, 0.96, 1.03), frost * 0.7) * (1.0 - 0.14 * sm(1.2, 3.0, humid));
  float habit = 0.9 * cragTone + 0.5 * groveTone + 0.6 * (0.5 - bedded);
  float massive = sm(0.15, 0.75, habit), shatter = sm(0.2, 0.8, -habit);
  Substrate s;
  s.strataWeight = (0.3 + 0.7 * arid) * (1.0 - 0.5 * frost) * (0.25 + 0.75 * bedded) * (1.0 - 0.7 * massive);
  s.streakWeight = mix(0.85, 1.0, frost) * (1.0 - 0.2 * arid) * (1.0 - 0.35 * massive);
  s.facetWeight = mix(1.0, 0.6, frost) * (0.7 - 0.5 * massive + 0.6 * shatter);
  float bedRate = fp * (grade + 0.3);
  float layered = 0.0;
  float thickKeep = 1.0 - sm(0.125, 0.25, bedRate / 110.0);
  if (thickKeep > 0.0) {
    float fold = bed(geoRise / 170.0, seed + 26u);
    float thick = bed(geoRise / 300.0 + 0.9 * fold, seed + 24u) * thickKeep;
    float thinKeep = 1.0 - sm(0.125, 0.25, bedRate / 40.0);
    float thin = 0.0;
    if (thinKeep > 0.0) thin = bed(geoRise / 80.0 + 1.1 * bed(geoRise / 47.0, seed + 28u), seed + 29u) * thinKeep;
    layered = (0.24 * thick + 0.2 * thin * (1.0 + 0.9 * fold) * (0.35 + 0.65 * sm(-0.5, 0.5, fineTone - 0.3))) * s.strataWeight * mix(0.3 + 0.5 * arid, 1.0, sm(0.25, 0.7, grade)) * mix(1.0, 0.55, sm(2.5, 6.0, fp));
  }
  float gullyKeep = (1.0 - sm(14.0, 28.0, fp)) * sm(ROCK_TAN * 0.3, ROCK_TAN * 0.8, grade) * s.streakWeight;
  float gully = 0.0;
  s.rockSlope = vec2(0.0);
  s.rockCavity = 0.0;
  if (gullyKeep > 0.01) {
    vec3 c = chute(site.world, slope > 0.0001 ? site.surface.gradient / slope : vec2(1.0, 0.0), 110.0, 700.0, seed + 27u);
    gully = 0.05 * gullyKeep * c.x;
    s.rockSlope = c.yz * 8.8 * gullyKeep;
    s.rockCavity = 0.5 * gullyKeep * max(-c.x, 0.0);
  }
  vec3 plain = rock;
  rock = rock * (1.0 + layered + gully + 0.07 * cragTone) * (1.0 + layered * vec3(0.25, 0.0, -0.3));
  float scree = sm(0.3, 0.5, grade) * (1.0 - sm(0.75, 1.05, grade)) * (0.35 + 0.65 * valley) * (1.0 - 0.5 * massive);
  rock = mix(rock, plain * 1.06, 0.7 * scree) * (1.0 + 0.03 * ridge - 0.03 * valley);
  soil = mix(soil, plain * 1.06, 0.4 * sm(0.22, 0.42, grade) * (1.0 - sm(0.8, 1.2, grade)));
  float rockThreshold = ROCK_TAN * (0.55 + 0.45 * sm(0.3, 1.3, humid));
  float alpine = 1.0 - sm(2.0, 9.0, hot);
  float exposure = sm(rockThreshold * 0.5, rockThreshold * 1.3, grade) + 0.45 * alpine * sm(rockThreshold * 0.15, rockThreshold * 0.7, grade) + 0.35 * ridge * sm(0.35, 0.9, grade / ROCK_TAN) - 0.3 * valley;
  float outcrop = cover(vec2(0.75 * crag.x + 0.25 * groveTone, crag.y), exposure, 0.35);
  vec3 open = mix(soil, rock, outcrop);

  vec3 grass = mix(vec3(0.60, 0.53, 0.34), vec3(0.29, 0.37, 0.16), sm(0.5, 1.4, humidNow) * sm(3.0, 12.0, now));
  grass = mix(grass, vec3(0.40, 0.38, 0.27), 1.0 - sm(7.0, 14.0, hot));
  float sunward = site.surface.gradient.y / max(slope, 0.2) * sm(0.03, 0.25, slope);
  float reliefTone = clamp(0.3 * groveTone + 0.2 * fineTone - 0.7 * sunward + 0.7 * valley - 0.4 * ridge + 0.5 * clamp(-30.0 * tpi, -1.0, 1.0) * (1.0 - valley) * (1.0 - ridge), -1.0, 1.0);
  s.herbTone = 1.0 - reliefTone * vec3(0.19, 0.07, 0.0);
  float herbs = sm(0.2, 0.85, humid) * sm(0.0, 7.0, hot) * (1.0 - sm(ROCK_TAN * 0.8, ROCK_TAN * 1.4, grade));
  s.open = mix(open, grass * s.herbTone, cover(fine.y > 0.0 ? fine : grove, herbs * (1.0 - outcrop), 0.12));

  vec3 closed = mix(vec3(0.20, 0.28, 0.14), vec3(0.16, 0.255, 0.13), tropical);
  closed = mix(closed, vec3(0.15, 0.22, 0.16), boreal);
  closed = mix(closed, vec3(0.27, 0.29, 0.17), (1.0 - sm(1.3, 3.0, humid)) * 0.75);
  float highland = (1.0 - sm(10.0, 17.0, hot)) * (1.0 - sm(120.0, 1000.0, fp));
  float canopyDetail = clamp(0.12 * highland * crag.x * sqrt(crag.y) + 0.025 * fine.x * sqrt(fine.y), -0.18, 0.18);
  s.closed = closed * (1.0 - 0.18 * highland) * (1.0 + canopyDetail) * (1.0 - 0.06 * valley);
  float trees = sm(0.65, 2.1, humid) * sm(5.5, 13.5, hot + 0.8 * valley) * (1.0 - sm(ROCK_TAN * 0.9, ROCK_TAN * 1.6, grade)) * (1.0 - outcrop);
  trees = trees * (1.0 - 0.22 * ridge) + 0.14 * valley * sm(2.0, 10.0, hot) * sm(0.4, 1.2, humid) * (1.0 - outcrop);
  s.woods = cover(grove, clamp(trees, 0.0, 1.0), 0.65);

  s.flats = (1.0 - sm(1.5, 6.0, site.surface.height)) * (1.0 - sm(0.05, 0.2, grade)) * (1.0 - sm(240.0, 960.0, fp)) * 0.8;
  float supply = 40.0 + 80.0 * sm(8.0, 22.0, temperature);
  float along = sm(-0.8, 0.8, 0.65 * macro.w + 0.5 * groveTone);
  float width = supply * (0.4 + 0.8 * along) * sm(0.15, 0.4, site.openness) * (1.0 + 0.35 * fineTone);
  s.beach = clamp((min(width, 20.0 * max(fp, 30.0)) - site.shore + fp) / fp, 0.0, 1.0) * (1.0 - sm(4.0, 12.0, site.surface.height)) * (1.0 - sm(0.2, 0.5, grade));
  float shingle = max(1.0 - sm(4.0, 14.0, hot), sm(0.04, 0.22, grade) * terrain);
  vec3 sediment = mix(vec3(0.80, 0.75, 0.61), vec3(0.76, 0.63, 0.43), sm(-0.2, 0.9, pv));
  sediment = mix(sediment, vec3(0.86, 0.84, 0.76), tropical * sm(0.0, -0.8, pv) * 0.7);
  sediment = mix(sediment, plain, shingle * 0.9);
  sediment = mix(sediment, mix(soil, plain, 0.4), sm(-0.9, -1.5, m2) * 0.85);
  s.sediment = mix(sediment, vec3(0.27, 0.26, 0.25), sm(1.25, 1.75, m1 + 0.35 * shingle) * 0.9);
  s.rise = geoRise;
  return s;
}

// Stage 1a of LandTile::pixel: shoreline-refined site and substrate.
LandSiteSub landSite(vec2 world) {
  float fp = bakeFootprint();
  LandSiteSub s;
  s.inside = mHeightContains(world);
  if (!s.inside) return s;
  uint seed = landSeed();
  Surface base = hLevel(world, 0);
  Surface surface = tileSurface(world, base, fp);
  float slope = length(surface.gradient);
  float cell = mHeightCell();
  float landHeight = surface.height + (mHasCoast() ? coastOffset(world, surface.height, slope, cell, fp) : 0.0);
  float radius = max(300.0, cell * 2.0);
  float mean = 0.0;
  for (int i = 0; i < 4 + uLoopZero; i++) {
    vec2 d = i < 2 ? vec2(i == 0 ? radius : -radius, 0.0) : vec2(0.0, i == 2 ? radius : -radius);
    mean += tileHeight(world + d, fp);
  }
  mean *= 0.25;
  vec2 ring = vec2(1e9, 0.0);
  if (mHasShore() && landHeight < 12.0 && slope < 0.5) ring = mShore(world);
  s.base = base;
  s.surfaceGradient = surface.gradient;
  s.landHeight = landHeight;
  s.tpi = (base.height - mean) / (6.0 * radius);
  s.envTpi = (max(landHeight, 0.001) - mean) / (6.0 * radius);
  s.shore = landHeight > 0.0 ? min(ring.x, landHeight / max(slope, 0.0001)) : ring.x;
  s.openness = ring.y;
  s.water = max(landWaterAt(world), waterRiverCoverage(world, fp));
  s.sub = substrate(Site(world, base, s.tpi, max(fp, 1.0), s.shore, s.openness), temperature(), rainfall(), seed);
  return s;
}
