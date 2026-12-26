// Fresh-water sheets and coastal sea ice: pack surface, floes, sea ice, fresh ice. The season is folded into the
// uniforms of waterBase.

// Winter::sea_state: concentration, looseness.
vec2 winterSeaState(float temperature) {
  float c = uWaterIce.y >= 0.0 ? uWaterIce.y : sm(-2.0, -9.0, temperature);
  return vec2(c, (1.0 - uWaterIce.z) * (1.0 - sm(0.82, 1.0, c)));
}

float winterProgress(float c, float loose, float depth) {
  float reach = 2.0 + 24.0 * c * c;
  float fast = min(max((depth - 0.5 * reach) / (0.5 * reach + 40.0), 0.0), mix(1.0, 0.3, clamp(c / 0.82, 0.0, 1.0)));
  float shallow = sm(0.0, 3.0, depth);
  return mix(fast, 1.0 - 0.7 * c + 0.3 * (1.0 - shallow) - 0.12 * shallow * (1.0 - sm(5.0, 20.0, depth)), loose);
}

float winterDrop(float c, float t) {
  return sm(mix(0.15, 0.45, c), 1.0, t);
}

float winterMeanPack(float c, float t) {
  return (1.0 - winterDrop(c, t)) * (1.0 - 0.25 * sm(0.3, 1.0, t));
}

float winterLead(float distance, float margin, float fp) {
  return clamp((min(distance + 0.5 * fp, margin) - max(distance - 0.5 * fp, -margin)) / fp, 0.0, 1.0);
}

// Edge distance, id, offset to the floe seed.
vec4 winterPlate(vec2 world, float scale, uint salt) {
  vec2 q = world / scale;
  ivec2 cell = ivec2(floor(q));
  vec2 local = fract(q);
  float first = 10.0, second = 10.0, id = 0.0;
  vec2 fd = vec2(0.0), sd = vec2(0.0);
  for (int k = 0; k < 9 + uLoopZero; k++) {
    ivec2 o = ivec2(k % 3, k / 3) - 1;
    uint h = fhash(ivec3(cell + o, 0), salt);
    vec2 delta = vec2(o) + 0.1 + 0.8 * vec2(uvec2(h, h >> 10) & 1023u) / 1023.0 - local;
    float d = dot(delta, delta);
    if (d < first) {
      second = first;
      sd = fd;
      first = d;
      fd = delta;
      id = float(h >> 20) / 4095.0;
    } else if (d < second) {
      second = d;
      sd = delta;
    }
  }
  return vec4((second - first) / max(2.0 * length(sd - fd), 1e-5) * scale, id, fd * scale);
}

struct WaterPack {
  vec3 color;
  float body, cover, fracture;
};

// Warped floes in two sizes, slush and brash.
WaterPack winterPack(vec3 water, vec2 world, float fp, uint seed, float c, float raw, vec2 gradient) {
  float t = clamp(raw, 0.0, 1.0), pw = max(fp, 0.3), resolved = 1.0 - sm(25.0, 60.0, fp), gate = sm(0.0, 0.25, c);
  float slush = (1.0 - sm(0.1, 0.8, t)) * gate;
  water = mix(water, vec3(0.4, 0.5, 0.56), 0.65 * slush);
  float body = 0.0, fracture = 1e30, id3 = 0.0;
  // The five patterns of pack_surface (warp x, warp y, erosion, grain, brash) from one rolled call site: each inlined noise
  // copy costs FXC compile time. They are pure, so evaluating the resolved-only ones everywhere changes nothing.
  float pt[5];
  for (int k = 0; k < 5 + uLoopZero; k++) pt[k] = pattern(world + (k == 1 ? vec2(517.0, -293.0) : vec2(0.0)), k < 2 ? 260.0 : k == 2 ? 16.0 : k == 3 ? 120.0 : 22.0, fp, seed + uint(k == 0 ? 755 : k == 1 ? 756 : k == 2 ? 757 : k == 3 ? 753 : 758));
  if (resolved > 0.0) {
    vec2 q = world + vec2(pt[0], pt[1]) * 38.0;
    float erode = pt[2];
    float erosion = max(1.0 + 0.9 * erode, 0.15);
    float scale = 140.0;
    vec4 floe = winterPlate(q, scale, seed + 751u);
    fracture = floe.x;
    float tf = clamp(raw + dot(gradient, floe.zw), 0.0, 1.0);
    body = 1.0 - winterLead(floe.x, sm(0.0, 0.15, tf) * (0.3 + (0.6 + 1.6 * tf) * fract(floe.y * 3.17)) * erosion, pw);
    if (tf > 0.15 + 0.55 * floe.y) {
      scale = 52.0;
      floe = winterPlate(q, scale, seed + 754u);
      tf = clamp(raw + dot(gradient, floe.zw), 0.0, 1.0);
      fracture = min(fracture, 1.6 * floe.x);
      body *= 1.0 - winterLead(floe.x, (0.3 + (0.5 + 1.4 * tf) * fract(floe.y * 3.17)) * erosion, pw);
    }
    float radius = scale * mix(1.3, 0.42, sm(0.25, 1.0, tf)) * (1.0 + 0.12 * erode);
    id3 = fract(floe.y * 3.17);
    body *= clamp((radius - length(floe.zw)) / pw + 0.5, 0.0, 1.0) * float(fract(floe.y * 7.13) >= winterDrop(c, tf));
  }
  body = mix(body, winterMeanPack(c, t), 1.0 - resolved) * gate;
  vec3 tone = mix(vec3(0.75, 0.82, 0.87), vec3(0.84, 0.89, 0.91) * (0.96 + 0.07 * id3 * resolved), sm(0.1, 0.45, t)) + 0.008 * pt[3];
  if (resolved > 0.0) water = mix(water, tone * 0.92, 0.7 * sm(0.25, 0.6, pt[4]) * slush);
  return WaterPack(mix(water, tone, body), body, body + (1.0 - body) * 0.65 * slush, fracture);
}

// Fresh ice (job 0) and sea ice (job 1) through one rolled loop, so pack_surface is inlined once (FXC cost).
// sheet: fresh-ice rgb + cover of the water; sea: iced sea rgb + ice cover. A job whose input is off returns zero.
void winterIces(LandSite site, FreshIce fi, bool freshOn, vec3 seaColor, bool seaOn, bool coarse, uint seed, out vec4 sheet, out vec4 sea) {
  sheet = vec4(0.0);
  sea = vec4(0.0);
  vec2 state = winterSeaState(site.temperature);
  float depth = max(-site.height, 0.0), raw = winterProgress(state.x, state.y, depth);
  float cover = freshIceCoverage(fi), closed = sm(0.91, 0.99, fi.freeze);
  for (int j = 0; j < 2 + uLoopZero; j++) {
    bool fresh = j == 0;
    if (fresh ? !freshOn : !seaOn) continue;
    // An authored look inks its fresh ice sheet (B: mod.rs apply, water.inks(); from the water-look words).
    if (fresh && waterLookOn()) {
      sheet = vec4(waterLookSheet(), cover);
      continue;
    }
    // Coarse tiles and an ice-free sea take the area means without floes.
    if (fresh ? coarse || cover <= 0.0 : state.x <= 0.0 || coarse) {
      if (fresh) sheet = vec4(0.75, 0.82, 0.87, cover);
      else if (state.x <= 0.0) sea = vec4(seaColor, 0.0);
      else {
        float ice = winterMeanPack(state.x, clamp(raw, 0.0, 1.0)) * sm(0.0, 0.25, state.x);
        sea = vec4(mix(seaColor, vec3(0.84, 0.89, 0.91), ice), ice);
      }
      continue;
    }
    // The marine pack's 52 m and 140 m floes, scaled to a river (9x) or a lake (1.35x) with the matching footprint.
    float frequency = fresh ? (fi.still < 0.5 ? 9.0 : 1.35) : 1.0;
    vec2 pw = site.world * frequency;
    float pf = site.footprint * frequency;
    float drift = 0.0, frost = 0.0;
    vec2 g = vec2(0.0);
    if (fresh) {
      drift = pattern(pw, 96.0, pf, seed + 771u);
      frost = pattern(pw, 19.0, pf, seed + 773u);
    } else if (pf < 60.0) {
      vec2 step = site.gradient * pf * 0.5;
      g = vec2(winterProgress(state.x, state.y, max(depth - step.x, 0.0)) - winterProgress(state.x, state.y, max(depth + step.x, 0.0)), winterProgress(state.x, state.y, max(depth - step.y, 0.0)) - winterProgress(state.x, state.y, max(depth + step.y, 0.0))) / pf;
      g *= min(0.02 / max(length(g), 1e-6), 1.0);
    }
    WaterPack pack = winterPack(fresh ? vec3(0.3, 0.47, 0.55) : seaColor, pw, pf, seed, fresh ? 1.0 : state.x, fresh ? 0.59 * (1.0 - sm(0.32, 0.98, fi.freeze)) + 0.24 * sm(0.32, 1.3, -drift) : raw, g);
    if (!fresh) {
      sea = vec4(pack.color, pack.cover);
      continue;
    }
    vec3 ice = mix(pack.color, pack.color * vec3(0.72, 0.85, 0.92), 0.75 * (1.0 - sm(-1.1, 1.2, drift + 0.3 * frost)) * pack.body);
    float seam = winterLead(pack.fracture, mix(0.72, 1.25, fi.still) * sm(-0.65, 0.85, 0.24 - 0.68 * drift + 0.48 * frost), max(pf, 0.3));
    sheet = vec4(mix(ice, vec3(0.36, 0.5, 0.59), 0.72 * pack.body * seam * (1.0 - sm(16.0, 42.0, pf))), cover);
  }
  if (freshOn && !waterLookOn()) sheet.rgb = mix(sheet.rgb, vec3(0.47, 0.6, 0.67), 0.42 * fi.edge * mix(1.0, closed, fi.still));
}

// Water::sea_color without an authored look, before its sea ice: optical sea, warm shelf, arid and cold tints. They follow the depth and the
// climate alone, at every footprint: left out of the coarse tiles, they stopped at the straight edge of the first finer tile of a low view.
vec3 waterSeaColor(LandSite site, float cover) {
  // An authored look ramps its own sea over the shore distance (B: Water::authored_pigment, from the water-look words).
  if (waterLookOn()) return waterLookSea();
  float depth = max(-site.height, 0.0), t = site.temperature;
  vec3 color = waterOptical(0, depth, cover, site);
  float warm = sm(17.0, 25.0, t), shelf = exp(-depth * 0.06);
  color = mix(color, vec3(0.07, 0.4, 0.46), warm * shelf * 0.65);
  color = mix(color, vec3(0.36, 0.7, 0.66), warm * exp(-depth * 0.35) * 0.5);
  color = mix(color, vec3(0.03, 0.16, 0.33), sm(500.0, 150.0, uWaterClimate.z) * (1.0 - shelf) * 0.35);
  return mix(color, vec3(0.8 * color.r, 0.9 * color.g + 0.01, color.b + 0.02), sm(6.0, -1.0, t) * 0.6);
}
