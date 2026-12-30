// Micro relief, open ground and ground detail.

vec3 noiseBand(vec2 world, float wavelength, uint salt) {
  vec3 n = planeNoise(rot(world, vec2(0.8, -0.6)) / wavelength, salt);
  return vec3(n.x, rot(n.yz, vec2(0.8, 0.6)) / wavelength);
}

// facets: (cell value, edge distance, two cell gradients).
vec4 facets(vec2 p, uint salt) {
  vec2 i0 = floor(p), f = p - i0;
  float first = 9.0, second = 9.0;
  uint id = 0u;
  for (int k = 0; k < 9 + uLoopZero; k++) {
    ivec2 o = ivec2(k % 3 - 1, k / 3 - 1);
    uint h = fhash(ivec3(ivec2(i0) + o, 0), salt);
    vec2 d = vec2(o) + 0.1 + 0.8 * vec2(h & 255u, (h >> 8) & 255u) / 255.0 - f;
    float r = dot(d, d);
    if (r < first) {
      second = first;
      first = r;
      id = h;
    } else if (r < second) {
      second = r;
    }
  }
  return vec4(float((id >> 16) & 255u) / 255.0 - 0.5, sqrt(second) - sqrt(first), float((id >> 24) & 15u) / 15.0 - 0.5, float(id >> 28) / 15.0 - 0.5);
}

struct Micro {
  vec3 tone;
  vec2 slope;
  float cavity;
};

Micro overviewMicro(Site site, Environment env, Substrate base, uint seed, float water) {
  vec2 world = site.world;
  float fp = site.footprint;
  if (fp >= 10.0) return Micro(vec3(1.0), vec2(0.0), 0.0);
  float keep = 1.0 - sm(5.0, 10.0, fp);
  vec3 nb = noiseBand(world, 40.0, seed + 31u);
  float band = nb.x;
  float dry = (1.0 - sm(0.0, -0.5, site.surface.height)) * (1.0 - water);
  vec2 microSlope = nb.yz * 0.1 * 40.0 * keep;
  float mottle = 0.5 * keep * band;
  float soil = (1.0 - env.rock) * (1.0 - env.grass), herb = (1.0 - env.rock) * env.grass;
  float ragged = 0.1 + 0.06 * fp;
  float community = keep * (sm(-ragged, ragged, band) - 0.5);
  float tone = 1.0 + mottle * (0.05 * soil + 0.02 * herb + 0.035 * env.rock) + herb * 0.034 * community;
  vec3 hue = 1.0 + mottle * soil * vec3(0.012, 0.0, -0.016) + herb * (0.03 * community + 0.02 * mottle) * vec3(1.0, 0.13, -0.8);
  float cavity = 0.0;
  if (env.rock > 0.02) {
    float slope = env.slope;
    float relief = mix(1.0, 0.65, sm(0.5, 1.2, slope)) * mix(1.0, 0.45, sm(1.5, 5.0, fp));
    float streaks = sm(0.12, 0.5, slope) * base.streakWeight;
    float amount = 1.0 - sm(30.0 * 0.125, 30.0 * 0.25, fp);
    float detail = 0.0;
    if (streaks > 0.01 && amount > 0.0) {
      float fl = length(site.surface.gradient);
      vec3 c = chute(world, fl > 0.0001 ? site.surface.gradient / fl : vec2(1.0, 0.0), 30.0, 6.5 * 30.0, seed + 61u);
      microSlope = microSlope * (1.0 - 0.7 * env.rock * streaks) + env.rock * streaks * (0.16 * 30.0 * amount) * c.yz;
      detail = streaks * 0.09 * amount * c.x;
      cavity = env.rock * streaks * 0.5 * amount * max(-c.x, 0.0) * dry;
    } else {
      microSlope *= 1.0 - 0.7 * env.rock * streaks;
    }
    float blocky = base.facetWeight * sm(0.1, 0.4, slope);
    if (blocky > 0.01) {
      float a = float((seed >> 10) & 1023u) * 0.00613592;
      vec2 jointed = vec2(1.25 * dot(world, vec2(cos(a), sin(a))), 0.78 * dot(world, vec2(-sin(a), cos(a))));
      vec4 fc = facets(jointed / 40.0 + vec2(0.22, -0.22) * band, seed + 71u);
      float pixel = 1.25 * fp / 40.0;
      float width = max(pixel, 0.004);
      float joint = (1.0 - sm(0.03 - width, 0.03 + width, fc.y)) * (1.0 - sm(0.03, 0.07, pixel)) * sm(-0.4, 0.5, 0.0);
      float amt = keep * (0.45 + 0.55 * sm(-0.6, 0.6, band));
      detail += blocky * amt * (0.10 * fc.x - 0.045 * joint);
      microSlope += env.rock * blocky * amt * 0.3 * fc.zw;
    }
    tone += env.rock * relief * detail * dry;
    float face = env.rock * sm(0.35, 0.9, slope) * base.strataWeight;
    if (face > 0.01) {
      float ledges = 0.0;
      for (int i = 0; i < 3 + uLoopZero; i++) {
        float thickness = i == 0 ? 18.0 : i == 1 ? 4.5 : 1.1;
        float k = 1.0 - sm(0.125, 0.25, fp * (slope + 0.3) / (0.55 * thickness));
        if (k == 0.0) break; // all subsequent strata are thinner
        float z = base.rise / thickness;
        z = z + 0.25 * sin(2.1 * z) + 0.08 * sin(5.3 * z + 1.7) + (i == 0 ? 0.3 * band : 0.0);
        ledges += (i == 0 ? 0.30 : i == 1 ? 0.22 : 0.14) * bed(z, seed + uint(41 + i)) * k * (0.25 + 0.75 * sm(-0.5, 0.5, i == 2 ? 0.0 : -band));
      }
      tone += face * relief * ledges * dry;
    }
  }
  return Micro(hue * clamp(tone, 0.55, 1.45), microSlope * dry, cavity);
}

vec2 sandWind(uint seed) {
  float a = 0.006135923 * float(seed & 1023u);
  return vec2(cos(a), sin(a));
}

// dunes: (tone, slope.xy)
vec3 dunes(Site site, float amount, uint seed) {
  float fp = site.footprint;
  float wavelength = 150.0 + 350.0 * float((seed >> 10) & 255u) / 255.0;
  if (amount <= 0.01 || fp >= 0.3 * wavelength) return vec3(0.0);
  vec2 dir0 = sandWind(seed);
  vec3 bend = noiseBand(site.world, 3.6 * wavelength, seed + 781u);
  vec3 kink = noiseBand(site.world, 1.3 * wavelength, seed + 782u);
  float swell = (0.55 + 0.45 * sm(-1.2, 0.8, bend.x - 0.6 * kink.x)) * amount;
  vec3 o = vec3(0.0);
  for (int i = 0; i < 2 + uLoopZero; i++) {
    float len = i == 0 ? wavelength : 0.23 * wavelength;
    vec2 direction = i == 0 ? dir0 : rot(dir0, vec2(0.906, 0.423));
    float bg = i == 0 ? 3.2 : 5.0, kg = i == 0 ? 1.5 : 3.5;
    float wave = TAU / len;
    float phase = dot(site.world, direction) * wave + bg * bend.x + kg * kink.x;
    vec2 rate = direction * wave + bg * bend.yz + kg * kink.yz;
    float gain = swell * (1.0 - sm(0.125, 0.25, fp * length(rate) / TAU));
    float skew = phase - 0.7 * sin(phase);
    // Shallow dune relief in the packed normal so fine crests do not read as larger landforms in the macro hillshade.
    o.yz += 0.5 * (i == 0 ? 0.03 : 0.022) * len * gain * cos(skew) * (1.0 - 0.7 * cos(phase)) * rate;
    o.x += (i == 0 ? 0.032 : 0.025) * gain * sin(skew);
  }
  return o;
}

// Wind deposits on the exposed desert floor. Only the mobile landform
// carries slip faces. On firm sandy ground the wind just combs the surface.
// The return value is a normal perturbation, never a change of elevation.
vec2 windSand(inout vec3 colour, vec2 world, float fp, uint seed, Environment env, float exposed, out float deposit) {
  deposit = 0.0;
  Landforms u = env.units;
  float dry = clamp(exposed * (1.0 - env.wet) * (1.0 - env.snow) * (1.0 - env.grass), 0.0, 1.0);
  float dune = dry * u.sand;
  float loose = sm(0.32, 0.74, env.sand) * (1.0 - sm(0.14, 0.56, env.rock));
  loose *= 1.0 - clamp(u.gravel + u.pavement + u.pan + u.rim + u.wash, 0.0, 1.0);
  float sand = max(dune, dry * loose);
  if (sand < 0.01 || (dune < 0.01 && fp >= 0.5)) return vec2(0.0);
  deposit = sm(0.04, 0.7, sand) * (1.0 - sm(0.18, 0.48, fp));
  vec2 wind = sandWind(seed);
  vec2 p = rot(world, vec2(wind.x, -wind.y));
  vec2 slope = vec2(0.0);
  float tone = 0.0, shelter = 0.0;
  float ripple = fp < 0.30 * 1.65 ? 0.72 * sqrt(sand) + 0.28 * dune : 0.0;
  // Secondary dunes, low drifts and fine ripples share the wind of the
  // existing large forms. Warp the crest lines more across than along it.
  // Use the local phase gradient for both the light and the sampling limit.
  for (int i = 0; i < 3 + uLoopZero; i++) {
    float period = i == 0 ? 18.5 : i == 1 ? 1.65 : 0.36;
    if (fp >= 0.30 * period) break;
    float amount = i == 0 ? sqrt(dune) : ripple;
    if (amount < 0.01) continue;
    vec2 scale = period * vec2(3.9, 2.25);
    vec3 warp = planeNoise(p / scale, seed + 785u + uint(i));
    float wave = TAU / period;
    float phase = p.x * wave + 1.65 * warp.x;
    vec2 rate = vec2(wave, 0.0) + 1.65 * warp.yz / scale;
    float pixel = fp * max(wave, length(rate)) / TAU;
    float keep = amount * (1.0 - sm(0.095, 0.30, pixel));
    if (keep == 0.0) continue;
    // Break the ridges into tongues with a long rising windward face,
    // a rolled lip and a steeper, slightly darker lee. Differentiate the
    // profile analytically instead of sampling neighbouring ground texels.
    float strength = keep * (0.48 + 0.52 * sm(-1.3, 0.5, warp.x)) * (1.0 - 0.65 * shelter);
    float skew = phase - 0.69 * sin(phase);
    float crest = sin(skew);
    float grade = cos(skew) * (1.0 - 0.69 * cos(phase)) * (1.0 + 0.52 * crest);
    if (i == 0) shelter = strength * sm(0.12, 1.35, -grade);
    slope += rate * (strength * grade * (i == 0 ? 0.72 : i == 1 ? 0.024 : 0.0058));
    tone += strength * (i == 0 ? 0.12 : 0.066) * (crest - 0.55 * max(0.0, -grade));
  }
  colour *= 1.0 + tone * vec3(0.82, 1.0, 1.32);
  // Resolve darker mineral grains against the pale surface only while
  // they cover several texels. The sheltered slip face is smoother.
  if (fp < 0.018) {
    float grain = pattern(world, 0.06, fp, seed + 789u);
    colour *= 1.0 + vec3(0.055, 0.068, 0.081) * sand * (1.0 - 0.52 * shelter) * clamp(grain, -1.6, 1.15);
  }
  return rot(slope, wind) * inversesqrt(1.0 + 1.6 * dot(slope, slope));
}

vec3 panFloor(Site site, vec4 color, float tone, uint seed) {
  vec2 world = site.world;
  float fp = site.footprint;
  float basin = pattern(world, 85.0, fp, seed + 1701u);
  float clayTone = pattern(world, 19.0, fp, seed + 1702u);
  float salt = color.w * sm(-1.05, 0.85, basin + 0.48 * clayTone);
  vec3 clay = color.rgb * mix(vec3(0.79, 0.68, 0.56), vec3(1.02, 0.90, 0.76), sm(-1.0, 1.2, clayTone + 0.32 * basin));
  vec3 crust = mix(vec3(0.78, 0.75, 0.67), vec3(0.91, 0.90, 0.83), sm(-1.0, 1.0, basin + 0.65 * clayTone));
  vec3 pan = mix(clay, crust, salt) * (0.97 + 0.06 * tone);
  if (fp < 8.0 * 0.26) {
    vec2 q = rot(world, vec2(0.85, 0.53)) + 1.05 * vec2(clayTone, pattern(world, 17.0, fp, seed + 1703u));
    float grain = pattern(world, 1.3, fp, seed + 1704u);
    for (int i = 0; i < 2 + uLoopZero; i++) {
      float size = i == 0 ? 8.0 : 1.35;
      float pixel = fp / size;
      if (pixel >= 0.26) break;
      float broken = sm(-0.9, 0.65, clayTone + 0.5 * grain + (i == 0 ? 0.65 : -0.45));
      if (broken == 0.0) continue;
      vec2 p = i == 0 ? vec2(q.x, q.y / 0.73) : rot(q, vec2(0.79, -0.62));
      vec4 fc = facets((p + vec2(0.12, -0.09) * grain) / size, seed + uint(1705 + i));
      float width = (i == 0 ? 0.024 : 0.040) * (0.65 + 0.7 * broken);
      float aa = max(pixel, 0.006);
      float gap = 1.0 - sm(max(width - aa, 0.0), width + aa, fc.y);
      float lip = (1.0 - sm(width, width * 2.5 + aa, fc.y)) * (1.0 - gap);
      pan += broken * (1.0 - sm(0.045, 0.26, pixel)) * (0.035 * fc.x + lip * (0.052 + 0.065 * salt) - gap * (0.20 - 0.16 * salt));
    }
    pan += 0.016 * grain + 0.022 * pattern(world, 0.48, fp, seed + 1710u);
  }
  return pan;
}

vec3 paintLandforms(vec3 color, Site site, Environment env, vec3 micro, uint seed, vec2 stripeThread) {
  Landforms u = env.units;
  float frost = uClimateArt[7].w;
  float tone = 0.93 + 0.14 * env.tone;
  float fp = site.footprint;
  float block = 0.0, joint = 0.0, border = 0.0;
  if (u.gravel + u.pavement > 0.01 && fp < 14.0 * 0.25) {
    for (int i = 0; i < 2 + uLoopZero; i++) {
      float size = i == 0 ? 14.0 : 3.2;
      float keep = 1.0 - sm(size * 0.1, size * 0.25, fp);
      if (keep > 0.0) {
        vec4 fc = facets(site.world / size, seed + uint(791 + i));
        block += keep * (i == 0 ? 0.1 : 0.07) * fc.x;
        if (i == 1) {
          joint = keep * (1.0 - sm(0.02, 0.08 + fp / size, fc.y));
          border = keep * (0.55 - sm(0.03, 0.2, fc.y));
        }
      }
    }
  }
  vec3 grit = 1.0 + 1.6 * (micro - 1.0);
  float gravelTone = tone * (1.0 + (0.35 + 0.25 * frost) * block + frost * (0.09 * stripeThread.x - 0.10 * border));
  float rockTone = tone * (1.0 + 1.3 * block - 0.16 * joint + 0.07 * frost * stripeThread.x);
  vec3 sandColor = uClimateArt[3].rgb * vec3(1.07, 1.04, 0.97) * micro;
  color = mix(color, uClimateArt[8].rgb * gravelTone * grit, u.gravel);
  color = mix(color, uClimateArt[7].rgb * rockTone * micro, u.pavement);
  color = mix(color, sandColor * tone, u.sand);
  color = mix(color, sandColor * (1.0 + 0.10 * stripeThread.y), 0.6 * u.wash);
  color = mix(color, uClimateArt[9].rgb * 0.56 * micro, 0.75 * u.rim);
  if (u.pan > 0.001) color = mix(color, panFloor(site, uClimateArt[9], env.tone, seed), u.pan);
  return color;
}

// Wind-stretched heath follows the shoulders of the terrain. In low
// hollows the same mat breaks into raised islands over dark damp peat.
vec3 tundraGround(vec3 ground, Site site, Environment env, vec3 grain, uint seed, inout vec2 formSlope) {
  float fp = site.footprint;
  float exposed = clamp(1.0 - env.units.pavement - env.units.gravel - env.units.wash, 0.0, 1.0);
  float amount = exposed * (1.0 - sm(0.25, 0.8, env.rock)) * (1.0 - sm(13.0, 34.0, fp));
  if (amount < 0.005) return ground;
  vec2 p = rot(site.world, vec2(0.8, 0.6));
  float detail = 1.0 - sm(0.7, 4.5, fp);
  float heath = pattern(p, 164.0, fp, seed + 1821u);
  float bend = pattern(site.world, 78.0, fp, seed + 1822u);
  p += vec2(4.0 * bend, 6.0 * heath);
  float mat = pattern(p / vec2(1.0, 1.42), 19.0, fp, seed + 1823u) * (0.25 + 0.75 * detail);
  float cushion = 0.0;
  if (fp < 1.5) {
    vec3 mound = planeNoise(p / vec2(3.2, 5.1), seed + 1824u) * (1.0 - sm(0.45, 1.5, fp));
    cushion = mound.x;
    formSlope += amount * rot(mound.yz / vec2(3.2, 5.1), vec2(0.8, -0.6)) * 0.026;
  }
  float rel = clamp(site.tpi * 40.0, -1.0, 1.0);
  float rise = 0.40 * heath + 0.24 * bend + 0.34 * mat + 0.19 * cushion + 0.68 * rel;
  float damp = clamp(env.wet + 0.38 * env.mottle - rel - 0.42 * heath, 0.0, 1.0);
  float edge = min(0.75, 0.11 + 0.06 * fp);
  float peat = damp * (1.0 - sm(-0.45 - edge, -0.1 + edge, rise));
  float lichen = sm(0.36 - edge, 0.83 + edge, rise) * (1.0 - 0.55 * damp);
  float rust = sm(0.04 - edge, 0.7 + edge, bend - 0.42 * mat + env.tone - 0.5);
  vec3 heathTint = mix(vec3(0.38, 0.41, 0.26), vec3(0.47, 0.36, 0.24), rust);
  vec3 colour = mix(heathTint, vec3(0.32, 0.38, 0.26), damp);
  colour = mix(colour, vec3(0.22, 0.23, 0.19), peat);
  colour = mix(colour, vec3(0.58, 0.56, 0.42), lichen);
  colour *= grain * (1.0 + 0.052 * clamp(mat + cushion, -1.5, 1.5));
  return mix(ground, colour * mix(vec3(1.0), uClimateHerb, 0.56), amount * (0.48 + 0.28 * detail));
}

// open_ground: colour in rgb, form slope in the out parameter.
vec3 openGround(Site site, vec2 baseGradient, Environment env, Substrate base, Micro micro, uint seed, out vec2 formSlope) {
  vec2 world = site.world;
  float fp = site.footprint;
  vec3 ratio = clamp(mineralPalette(env.mineral) / max(mineralPalette(0.5), 0.08), 0.6, 1.4);
  float mineralWeight = 0.35 * (env.rock + (1.0 - env.rock) * (1.0 - env.grass) * (1.0 - env.organic) * 0.35) * (1.0 - env.snow);
  vec3 open = base.open * mix(vec3(1.0), ratio, mineralWeight) * micro.tone;
  float cov = env.grass * (1.0 - env.rock);
  vec4 bareArt = uClimateArt[3], sward = uClimateArt[2], canopy = uClimateArt[4];
  vec3 zoneColor = mix(bareArt.rgb * (0.86 + 0.28 * env.tone), sward.rgb * base.herbTone, cov) * micro.tone;
  open = mix(open, zoneColor, mix(bareArt.w * (1.0 - 0.8 * env.rock), sward.w, cov));
  float rel = clamp(site.tpi * 40.0, -1.0, 1.0);
  bool stripes = uClimateArt[7].w * (env.units.gravel + env.units.pavement) > 0.2 && fp < 0.72;
  float across = stripes ? 2.4 : 30.0;
  float keep = sm(0.03, 0.10, env.slope) * (1.0 - sm(0.5, 0.9, env.slope)) * (1.0 - sm(stripes ? 0.288 : 3.6, stripes ? 0.72 : 9.0, fp));
  float stripe = 0.0, rill = 0.0;
  if (keep > 0.0) {
    float steep = length(baseGradient);
    vec2 fall = steep > 0.0001 ? baseGradient / steep : vec2(1.0, 0.0);
    float streak = 0.0;
    for (int i = 0; i < 4 + uLoopZero; i++) streak += noise3(vec3((world + fall * 0.75 * across * (float(i) - 1.5)) / across, 0.0), seed + 731u);
    streak *= 0.38 * keep;
    if (stripes) {
      stripe = streak;
    } else {
      rill = keep * (exp2(-14.0 * streak * streak / (keep * keep)) - 0.22);
      open *= 1.0 + vec3(1.0, 0.8, 0.9) * (0.028 * streak - (0.03 + 0.05 * sm(0.0, 0.5, -rel)) * cov * rill);
    }
  }
  float scrub = canopy.w * cov;
  if (scrub > 0.004) {
    float speck = 0.45 * pattern(world, 1600.0, fp, seed + 711u) + 0.35 * pattern(world, 220.0, fp, seed + 713u) + 0.2 * pattern(world, 60.0, fp, seed + 717u);
    float crisp = 1.0 - sm(4.0, 20.0, fp);
    open = mix(open, vec3(0.27, 0.30, 0.20) * canopy.rgb, scrub * (0.3 + 0.5 * sm(mix(-0.4, -0.02, crisp), mix(0.6, 0.22, crisp), speck)));
  }
  Landforms u = env.units;
  formSlope = vec2(0.0);
  if (u.sand + u.gravel + u.pavement + u.pan + u.rim + u.wash > 0.003) {
    open = paintLandforms(open, site, env, micro.tone, seed, vec2(stripe, rill));
    vec3 d = dunes(site, u.sand, seed);
    formSlope = d.yz;
    open *= 1.0 + d.x;
  }
  vec3 wet = uClimateArt[5].rgb;
  vec3 wetColor = wet;
  if (zone() == 9 && env.wet > 0.003) {
    vec2 p = rot(world, vec2(0.94, 0.34));
    uint hash = fhash(ivec3(int(floor(p.x / 170.0)), int(floor(p.y / 75.0)), 709), seed);
    float water = float((hash >> 8) & 255u) / 255.0;
    vec3 patchColor = water > 0.7 ? vec3(0.49, 0.46, 0.32) : water < 0.1 ? vec3(0.20, 0.27, 0.28) : wet;
    wetColor = mix(wet, mix(wet * (0.82 + 0.36 * float(hash & 255u) / 255.0), patchColor, 0.55), 1.0 - sm(60.0, 170.0, fp));
  } else if (env.wet > 0.003 && fp < 45.0) {
    float broad = pattern(world, 150.0, fp, seed + 741u);
    float fine = fp < 10.0 ? pattern(world, 34.0, fp, seed + 742u) : 0.0;
    float seen = 1.0 - sm(18.0, 45.0, fp);
    float w = clamp(0.02 * fp, 0.05, 0.5);
    float low = env.mottle - 1.2 * rel;
    float sedge = sm(-w, w, broad + 0.5 * fine + 0.25 * low) - 0.5;
    vec3 mat = wet * (1.0 + 0.05 * seen + seen * sedge * vec3(0.20, 0.10, -0.04));
    float pond = sm(-w, w, 0.45 * low + 0.75 * broad + 0.3 * fine - 1.2);
    float channel = broad - 0.3 * fine;
    float line = exp2(-min(900.0, 15000.0 / max(fp * fp, 0.01)) * channel * channel) * (1.0 - sm(8.0, 20.0, fp));
    wetColor = mix(mat, vec3(0.13, 0.17, 0.17), max(0.9 * seen * pond, 0.8 * line));
  }
  open = mix(open, wetColor, 0.8 * env.wet);
  open *= mix(vec3(1.0), uClimateHerb, max(env.grass, 0.3) * (1.0 - env.rock));
  // Grassland between holdings. Low hollows carry denser, cooler turf,
  // dry shoulders catch the light; the fine lay follows the same swath
  // as the Extra meadow tufts. Leave arid minerals and scree untouched.
  float turf = cov * (1.0 - env.wet) * (1.0 - sm(0.39, 0.75, env.slope));
  if (turf > 0.015 && fp < 10.0) {
    vec2 p = rot(world, vec2(0.8, 0.6));
    float bed = pattern(p, 34.0, fp, seed + 1014u);
    float lay = 0.0;
    if (fp < 2.3) lay = planeNoise(p / vec2(4.2, 9.4), seed + 1121u).x * (1.0 - sm(0.8, 2.3, fp));
    float swathe = clamp(0.68 * bed + 0.34 * lay + 0.30 * rel - 0.36 * rill, -1.0, 1.0);
    float sun = sm(0.06, 0.76, swathe);
    vec3 meadow = open * (vec3(0.99, 0.99, 1.02) + vec3(0.11, 0.075, 0.047) * swathe);
    meadow = mix(meadow, vec3(0.53, 0.46, 0.28) * uClimateHerb, 0.21 * sun);
    open = mix(open, meadow, turf * (1.0 - sm(4.0, 10.0, fp)));
  }
  if (zone() == 5 && fp < 34.0 && env.snow < 1.0) open = tundraGround(open, site, env, micro.tone, seed, formSlope);
  float coastal = (1.0 - sm(160.0, 400.0, site.shore)) * sm(0.0, 0.15, site.openness);
  open = mix(open, base.sediment * 0.9, base.flats * (1.0 - env.grass * (1.0 - coastal)));
  if (env.snow > 0.0) {
    float drift = pattern(rot(world, vec2(0.80, 0.60)), 11.0, fp, seed + 726u);
    float grain = pattern(world, 3.2, fp, seed + 727u);
    open = mix(open, vec3(0.88, 0.91, 0.91) * (1.0 + 0.035 * clamp(drift * 1.7, -1.0, 1.0) + 0.018 * grain), env.snow * (1.0 - 0.35 * env.thinSnow));
  }
  return mix(open, base.sediment, base.beach * (1.0 - env.snow));
}

float detailVisibility(float wavelength, float footprint) {
  return 1.0 - quintic(clamp((footprint / wavelength - 0.18) / 0.24, 0.0, 1.0));
}

// 3D noise with its gradient, eight corners in one loop.
vec4 noiseGradient(vec3 p, uint seed) {
  vec3 fl = floor(p), f = p - fl;
  ivec3 c = ivec3(fl);
  vec3 u = vec3(quintic(f.x), quintic(f.y), quintic(f.z));
  vec3 du = 30.0 * f * f * (f * (f - 2.0) + 1.0);
  vec4 o = vec4(0.0);
  for (int k = 0; k < 8 + uLoopZero; k++) {
    ivec3 off = ivec3(k & 1, (k >> 1) & 1, k >> 2);
    vec3 g = hgrad(fhash(c + off, seed));
    vec3 w = mix(1.0 - u, u, vec3(off));
    vec3 d = mix(-du, du, vec3(off));
    float n = dot(g, f - vec3(off));
    float weight = w.x * w.y * w.z;
    o += vec4(n * weight, g * weight + n * d * w.yzx * w.zxy);
  }
  return o * 1.7;
}

vec3 gravel(vec2 point, uint seed) {
  vec2 fl = floor(point), f = point - fl;
  vec3 sum = vec3(0.0);
  for (int k = 0; k < 9 + uLoopZero; k++) {
    ivec2 o = ivec2(k % 3 - 1, k / 3 - 1);
    uint h = fhash(ivec3(int(fl.x) + o.x, 0, int(fl.y) + o.y), seed);
    if ((h & 7u) > 4u) continue;
    vec2 d = f - vec2(o) - vec2(h & 255u, (h >> 8) & 255u) / 255.0;
    uint q = (h >> 24) & 3u;
    vec2 cs = q == 0u ? vec2(1.0, 0.0) : q == 1u ? vec2(0.70710677) : q == 2u ? vec2(0.0, 1.0) : vec2(-0.70710677, 0.70710677);
    vec2 r = 0.1 + 0.3 * vec2((h >> 16) & 15u, (h >> 20) & 15u) / 15.0;
    float uu = dot(d, cs) / r.x, vv = dot(d, vec2(-cs.y, cs.x)) / r.y;
    float t = 1.0 - uu * uu - vv * vv;
    if (t > 0.0) {
      float weight = 0.6 + 1.8 * float(h >> 28) / 15.0;
      float derivative = -4.0 * weight * t;
      sum += vec3(weight * t * t, derivative * (cs.x * uu / r.x - cs.y * vv / r.y), derivative * (cs.y * uu / r.x + cs.x * vv / r.y));
    }
  }
  float attenuation = exp(-sum.x);
  return vec3(1.0 - attenuation, sum.yz * attenuation);
}

// One detail field: (value, d/dx, d/dy) in xyz and the unresolved slope variance in w.
vec4 groundDetail(vec2 world, uint seed, float footprint, float dry, float rock) {
  const vec4 BAND[4] = vec4[4](vec4(8.0, 0.17, 0.35, 1.0), vec4(2.2, 0.04, 0.24, 0.5), vec4(0.32, 0.012, 0.85, 0.5), vec4(0.055, 0.002, 0.72, 1.0));
  const vec3 DIR[4] = vec3[4](vec3(0.8, 0.6, 0.2), vec3(-0.6, 0.8, 1.8), vec3(0.28, 0.96, 1.3), vec3(-0.96, 0.28, 0.4));
  vec3 field = vec3(0.0);
  float variance = 0.0;
  for (int band = 0; band < 4 + uLoopZero; band++) {
    float wavelength = BAND[band].x, aspect = BAND[band].z;
    float keep = detailVisibility(wavelength * aspect * BAND[band].w, footprint);
    float slope = BAND[band].y / wavelength;
    variance += slope * slope * (1.0 + 1.0 / (aspect * aspect)) * DIR[band].z * (1.0 - keep * keep);
    // Keep the unresolved variance above even where gravel contributes
    // no clasts. The nine neighbouring stones would all be weighted zero.
    if (keep <= 0.0 || dry <= 0.0 || (band == 2 && rock <= 0.30)) continue;
    vec2 cs = DIR[band].xy;
    uint q = (seed >> 29) & 3u;
    cs = q == 1u ? vec2(-cs.y, cs.x) : q == 2u ? -cs : q == 3u ? vec2(cs.y, -cs.x) : cs;
    float x = dot(world, cs), y = dot(world, vec2(-cs.y, cs.x));
    uint salt = seed + uint(band + 1) * 0x6c8e9cf5u;
    float amplitude = BAND[band].y * keep * dry;
    vec3 v;
    if (band == 2) {
      vec3 g = gravel(vec2(x / wavelength, y / (wavelength * aspect)), salt);
      float clasts = sm(0.30, 0.75, rock);
      v = vec3(g.x - 0.1, g.y / wavelength, g.z / (wavelength * aspect)) * clasts;
    } else {
      float k = float(band);
      vec4 n = noiseGradient(vec3((0.36 * x + 0.48 * y) / wavelength + 17.137 + k * 9.173, (0.48 * x + 0.64 * y) / (wavelength * aspect) + 3.731 - k * 5.731, (-0.8 * x + 0.6 * y) / wavelength - 11.517 + k * 7.337), salt);
      float inverse = 1.0 / sqrt(1.0 + n.x * n.x);
      float shape = band < 2 ? 0.5 : 1.0;
      float derivative = shape * 0.72 * inverse * inverse * inverse / wavelength;
      v = vec3(shape * 0.72 * n.x * inverse, (0.36 * n.y + 0.48 * n.z / aspect - 0.8 * n.w) * derivative, (0.48 * n.y + 0.64 * n.z / aspect + 0.6 * n.w) * derivative);
    }
    field += vec3(v.x, cs.x * v.y - cs.y * v.z, cs.y * v.y + cs.x * v.z) * amplitude;
  }
  return vec4(field, variance);
}

// Stage 1 of LandTile::pixel: site, substrate, environment, micro relief, open ground and ground detail.

// The Multiscale look on the level-0 site (base surface, tpi, footprint >= 1 m) over the Satellite ground g.
LandGround multiscaleGround(LandGround g, LandSiteSub s, Substrate sub, vec3 closed, float snow, float rock, vec4 detail) {
  Surface surface = s.base;
  float grade = length(surface.gradient);
  float temperature = temperature() - 0.0065 * max(surface.height, 0.0);
  float wet = sm(250.0, 1400.0, rainfall());
  float exposed = 1.0 - snow;
  float grass = wet * sm(-8.0, 4.0, temperature) * (1.0 - sm(28.0, 42.0, temperature)) * (exposed - rock);
  vec4 cover = vec4(rock, exposed - rock - grass, grass, snow);
  float gain = sm(0.025, 0.18, grade) * sm(0.0, 2.0, surface.height) * dot(cover, vec4(1.0, 0.16, 0.045, 0.018));
  float form = clamp(detail.x * 18.0, -1.0, 1.0);
  float cavity = clamp(-detail.x * 20.0, 0.0, 1.0) * rock;
  vec3 albedo = g.open * g.flr;
  vec3 macroColor = lookMacro(sub.open, closed, 0.0, sub.flats, sub.sediment, sub.beach, s.tpi, snow);
  float relief = (1.0 + form * dot(cover, vec4(0.12, 0.055, 0.045, 0.012))) * (1.0 - cavity * 0.11);
  mat4x3 tones = mat4x3(mix(macroColor, albedo, 0.7), mix(macroColor, albedo, 0.18), macroColor * vec3(0.94, 0.94, 0.91), mix(macroColor, vec3(0.87, 0.91, 0.95), 0.35));
  g.open = clamp(relief * (tones * cover), 0.015, 0.96);
  g.flr = 1.0;
  g.normal = normalize(vec3(-surface.gradient - gain * detail.yz, 1.0));
  g.height = surface.height + detail.x * gain;
  float roughness = dot(cover, vec4(0.52, 0.83, 0.91, 0.76)) - wet * exposed * (0.08 * cover.y + 0.1 * cavity) + 0.025 * rock * form;
  g.roughness = clamp(sqrt(sqrt(pow(clamp(roughness, 0.38, 0.98), 4.0) + gain * gain * detail.w)), 0.38, 0.98);
  return g;
}

// Stage 1c of LandTile::pixel: micro relief, open ground and ground detail over the environment.
LandGround landGround(vec2 world, LandSiteSub s, LandEnv le) {
  float fp = bakeFootprint();
  LandGround g;
  g.inside = s.inside;
  if (!g.inside) return g;
  uint seed = landSeed();
  float T = temperature(), R = rainfall();
  bool floorOnly = uLandForest.x > 0.0 && uLandForest.y <= 0.0;
  bool field = mHasForestField();
  vec4 art0 = uClimateArt[0];
  Surface base = s.base;
  float landHeight = s.landHeight, water = s.water;
  Site site = Site(world, base, s.tpi, max(fp, 1.0), s.shore, s.openness);
  Site envSite = Site(world, Surface(max(landHeight, 0.001), s.surfaceGradient), s.envTpi, fp, s.shore, s.openness);
  Substrate sub = s.sub;
  Environment env = le.env;
  sub.beach = le.beach;
  float tended = le.tended;
  Micro micro = overviewMicro(site, env, sub, seed, water);
  vec2 formSlope;
  g.open = openGround(envSite, base.gradient, env, sub, micro, seed, formSlope);
  vec2 sandSlope = vec2(0.0);
  float deposit = 0.0;
  if (uPhysicalLookKind == 0 && zone() == 7 && fp < 5.55) {
    float exposedSand = (1.0 - water) * (1.0 - tended) * (1.0 - sub.beach) * (1.0 - sub.flats);
    sandSlope = windSand(g.open, world, fp, seed, env, exposedSand, deposit);
  }
  g.groundGradient = s.surfaceGradient + formSlope;
  float gain = mix(0.02 + 0.43 * env.rock + 0.07 * (1.0 - env.grass), 0.008, env.snow);
  // Multiscale re-details the level-0 surface: both ground_detail fields from one call site.
  int look = uPhysicalLookKind;
  float snowMat = landHeight > 0.0 ? env.snow : 0.0;
  float grade = length(base.gradient), exposed = 1.0 - snowMat;
  float msRock = sm(0.25, 0.9, grade) * exposed;
  vec4 detail, msDetail;
  for (int i = 0; i < (look == 3 ? 2 : 1) + uLoopZero; i++) {
    vec4 d = i == 0 ? groundDetail(world, seed, fp, (1.0 - water) * sm(-0.5, 0.0, landHeight), env.rock) : groundDetail(world, seed, max(fp, 1.0), sm(-0.5, 0.0, base.height), msRock);
    if (i == 0) detail = d;
    else msDetail = d;
  }
  // Fine sand covers the generic stony bumps instead of adding another
  // frequency to them. Leave the structural terrain and its height intact.
  float crust = 1.0 - 0.85 * deposit;
  g.normal = normalize(vec3(-g.groundGradient - (detail.yz + micro.slope + sub.rockSlope) * (gain * crust) - sandSlope, 1.0));
  g.ao = clamp(1.0 - (0.10 * max(-detail.x * 12.0, 0.0) + 0.09 * (sub.rockCavity + micro.cavity) * (1.0 - env.snow)) * env.rock, 0.8, 1.0);
  g.roughness = clamp(sqrt(sqrt(pow(mix(0.88, 0.54, env.rock), 4.0) + gain * gain * detail.w)), 0.4, 0.98);
  float sward = clamp(detail.x * 4.0, -1.0, 1.0) * 0.025 * env.grass * (1.0 - env.snow) * detailVisibility(0.32, fp);
  g.flr = 1.0 + clamp(detail.x * 10.0, -1.0, 1.0) * mix(mix(0.04, 0.06, env.rock), 0.006, env.snow) * crust + sward;
  g.height = landHeight + detail.x * gain;
  vec3 closedTinted = sub.closed * uClimateArt[4].rgb;
  if (look == 1) {
    // Diagnostic: the channel colour replaces the albedo; normal, height and roughness stay.
    g.open = le.diagnostic;
    g.flr = 1.0;
  } else if (look == 2) {
    // Neural (neural.rs apply) on the coast-refined site; the variant substrate keeps a unit floor.
    g.open = lookMacro(sub.open, closedTinted, uLandForest.x > 0.0 ? min(sub.woods * art0.x, 1.0) : 0.0, sub.flats, sub.sediment, sub.beach, s.envTpi, snowMat);
    g.flr = 1.0;
    g.normal = normalize(vec3(-s.surfaceGradient, 1.0));
    g.roughness = 0.88;
  } else if (look == 3) {
    g = multiscaleGround(g, s, sub, closedTinted, snowMat, msRock, msDetail);
  }
  g.landHeight = landHeight;
  g.surfaceGradient = s.surfaceGradient;
  g.closed = sub.closed * uClimateArt[4].rgb;
  g.woods = min(sub.woods * art0.x, 1.0);
  g.flats = sub.flats;
  g.sediment = sub.sediment;
  g.beach = sub.beach;
  g.water = water;
  g.bare = env.bare;
  g.temperature = env.temperature;
  g.sand = env.sand;
  g.moisture = env.moisture;
  g.mineral = env.mineral;
  g.wet = env.wet;
  g.snow = env.snow;
  g.grass = env.grass;
  g.micro = micro.tone;
  g.tended = tended;
  g.regionalForest = env.regionalForest;
  return g;
}

