// cavern.rs floor(): mineral floor, damp and moss, stalagmite / pebble detail (floor_detail) and the fungus groves
// (mushroom), with the rooting test of render().

// Occupation::cave_clearance
float cavernClearance(vec2 world, float fp) {
  Occupation o = occAt(world);
  // Apart from the classes: one condition with all four crashes the NVIDIA Vulkan driver (see forestCrown, crowns.glsl).
  if (o.clearing) return 0.0;
  return o.cls == 7 || o.cls == 8 || o.cls == 9 ? 0.0 : 1.0 - sm(-fp, fp, o.open);
}

// render()'s rooted: open floor, clear of towns, still water and river channels.
bool cavernRooted(vec2 p, float fp) {
  return mCave(p) < 0.5 && cavernClearance(p, fp) > 0.5 && landWaterAt(p) < 0.05 && waterRiverRootIsDry(p);
}

// cavern.rs floor_detail: (shade, lit) of pebbles and stalagmite cones.
vec2 cavernFloorDetail(vec2 world, float fp, float wet) {
  if (fp >= 9.2) return vec2(0.0);
  vec2 p = world / 2.5;
  vec2 cell = floor(p), local = p - cell;
  float die = cavernHash(cell + vec2(5.0, 77.0));
  float radius = 0.15 + 0.35 * die;
  vec2 centre = cavernJitter(cell, vec4(9.0, 1.0, 2.0, 13.0), 0.7, 0.15);
  float shade = die >= 0.82 ? 0.3 * (1.0 - sm(radius * 0.6, radius, length(local - centre) * 2.5)) * clamp(radius * 3.0 / fp - 0.6, 0.0, 1.0) : 0.0;
  float cluster = sm(0.0, 0.25, cavernFbm(world + vec2(311.0, -57.0), 160.0, fp)) * (1.0 - wet);
  p = world / 9.0;
  cell = floor(p);
  local = p - cell;
  die = cavernHash(cell + vec2(71.0, 19.0));
  if (die >= 0.55 * cluster) return vec2(shade, 0.0);
  centre = cavernJitter(cell, vec4(3.0, 57.0, 41.0, 8.0), 0.6, 0.2);
  radius = 0.6 + 1.6 * cavernHash(cell + vec2(88.0, 4.0));
  vec2 d = (local - centre) * 9.0;
  float r = length(d);
  float resolved = clamp(radius * 2.5 / fp - 0.6, 0.0, 1.0);
  float cone = 1.0 - sm(radius * 0.7, radius, r);
  float lit = clamp(0.5 + 0.5 * dot(d, vec2(-0.774, -0.633)) / max(r, 0.0001), 0.0, 1.0);
  float shadow = (1.0 - sm(radius * 0.6, radius * 1.3, length(d + radius * -1.2 * vec2(0.55, 0.45)))) * (1.0 - cone);
  shade += resolved * (0.55 * shadow + 0.25 * cone);
  return vec2(shade, resolved * 0.9 * cone * lit * max(1.0 - r / radius, 0.0));
}

struct CavernCap {
  vec3 color;
  float cover;
  float shadow;
};

// cavern.rs mushroom: one fungus cap per lattice cell, rooted on open floor. `stand` floors the grove noise (a fungal grove
// of the land use, cavernClass.glsl).
CavernCap cavernMushroom(vec2 world, float fp, float spacing, vec2 phase, float density, float stand) {
  CavernCap none = CavernCap(vec3(0.0), 0.0, 0.0);
  vec2 p = world / spacing + phase;
  vec2 cell = floor(p), local = p - cell;
  float h = cavernHash(cell + vec2(17.0, 233.0) + phase);
  if (cavernHash(cell + vec2(401.0, 77.0)) > min(0.2 * density, 1.0)) return none;
  vec2 centre = cavernJitter(cell, vec4(5.0, 71.0, 61.0, 2.0), 0.56, 0.22);
  vec2 anchor = (cell + centre - phase) * spacing;
  float grove = max(stand, sm(0.04, 0.2, cavernFbm(anchor + vec2(-517.0, 233.0), 520.0, 1.0) + 0.2 * sm(0.05, 0.25, cavernFbm(anchor + vec2(191.0, 23.0), 240.0, 1.0) - 0.1) - 0.1));
  float radius = min(0.95 * min(1.0, min(min(centre.x, 1.0 - centre.x), min(centre.y, 1.0 - centre.y))), 0.16 + 0.2 * cavernHash(cell + vec2(23.0, 9.0))) * spacing;
  float resolved = clamp(radius * 2.0 / fp - 0.5, 0.0, 1.0);
  if (h > 0.7 * grove || resolved == 0.0 || !cavernRooted(anchor, fp)) return none;
  vec2 d = (local - centre) / radius * spacing;
  float shadow = length(d) >= 1.0 ? resolved * (1.0 - sm(0.75, 1.15, length(d + -0.55 * vec2(0.5, 0.42)))) : 0.0;
  float angle = 6.2831855 * cavernHash(cell + vec2(9.0, 4.0));
  float s = sin(angle), c = cos(angle);
  float r = length(vec2((dot(d, vec2(c, s)) - 0.10) / 0.87, dot(d, vec2(-s, c)) / 0.76));
  if (r >= 1.0) return CavernCap(vec3(0.0), 0.0, shadow);
  float die = cavernHash(cell + vec2(88.0, 13.0));
  vec3 pigment = die < 0.45 ? vec3(0.36, 0.255, 0.365) : die < 0.8 ? vec3(0.4, 0.28, 0.19) : vec3(0.235, 0.345, 0.32);
  vec3 cap = pigment * (0.8 + 0.4 * cavernHash(cell + vec2(1.0, 301.0)));
  vec3 lip = cavernMix(cap, vec3(0.62, 0.55, 0.44), 0.48);
  float lit = 0.3 + 0.85 * cavernDirectional(cavernUnit(vec3(1.3 * d.x, 1.3 * d.y, sqrt(1.0 - r * r))));
  vec3 color = cavernMix(cap, lip, sm(0.83, 0.97, r)) * lit;
  if (die >= 0.55) {
    vec2 spot = d * 3.2 + vec2(die * 9.0, h * 7.0);
    if (cavernHash(spot + 3.0) >= 0.72) color = cavernMix(color, vec3(0.62, 0.58, 0.52) * lit, 0.28 * (1.0 - sm(0.18, 0.32, length(spot - floor(spot) - 0.5))) * resolved);
  }
  if (cavernHash(cell + 7.0) >= 0.66) color += vec3(0.08, 0.19, 0.17) * sm(0.84, 0.98, r);
  return CavernCap(color, (1.0 - sm(1.0 - fp / radius, 1.0, r)) * resolved, shadow);
}

// cavern.rs floor up to its groves: (lit floor colour, grove share).
vec4 cavernGround(vec2 world, float fp, vec2 gradient, float wet, float ao) {
  float mineral = cavernFbm(world, 900.0, fp);
  float grain = cavernFbm(world * 1.7 + vec2(31.0, 5.0), 60.0, fp);
  float fine = cavernFbm(world + vec2(73.0, 41.0), 6.0, fp);
  float rocky = sm(0.12, 0.45, length(gradient) + 0.15 * grain);
  vec3 base = cavernMix(vec3(0.27, 0.24, 0.20), vec3(0.33, 0.32, 0.31), sm(-0.15, 0.20, mineral));
  base = cavernMix(base, vec3(0.17, 0.17, 0.18), rocky) * (1.0 + 0.35 * grain + 0.25 * fine);
  base = cavernMix(base, vec3(0.24, 0.17, 0.12), 0.35 * sm(0.18, 0.3, mineral) * (1.0 - rocky));
  vec3 damp = cavernMix(base, base * vec3(0.55, 0.62, 0.66), wet);
  float moss = sm(0.05, 0.25, cavernFbm(world + vec2(191.0, 23.0), 240.0, fp) + 0.25 * wet - 0.1) * (1.0 - rocky);
  vec3 color = cavernMix(damp, vec3(0.15, 0.24, 0.20) * (1.0 + 0.5 * fine), 0.7 * moss);
  vec2 detail = cavernFloorDetail(world, fp, wet);
  float light = cavernLight(gradient) * (1.0 - 0.62 * ao);
  color = (color * (1.0 - detail.x) + vec3(0.30, 0.29, 0.27) * detail.y) * light;
  return vec4(color, sm(-0.02, 0.2, cavernFbm(world + vec2(-517.0, 233.0), 520.0, fp) + 0.2 * moss - 0.1));
}

// cavern.rs floor after its groves: fungus caps, their shadows and the far-zoom haze. (colour, cap cover). The two cap
// lattices are `spacing` (31 and 19 m on the natural floor, closer in a fungal grove: CavernStand).
vec4 cavernCaps(vec2 world, float fp, vec3 color, float grove, float ao, float density, vec2 spacing, float stand) {
  if (grove == 0.0 || density == 0.0) return vec4(color, 0.0);
  // Two cap lattices (the second with a phase) from one rolled call site; the first cap that covers wins.
  CavernCap cap = CavernCap(vec3(0.0), 0.0, 0.0);
  float shadow = 0.0;
  if (fp < 20.0) {
    for (int i = 0; i < 2 + uLoopZero; i++) {
      CavernCap next = cavernMushroom(world, fp, i == 0 ? spacing.x : spacing.y, i == 0 ? vec2(0.0) : vec2(0.37, 0.61), density, stand);
      shadow = max(shadow, next.shadow);
      if (i == 0 || cap.cover <= 0.0) cap = next;
    }
  }
  float haze = min(0.16 * density * grove * (1.0 - clamp(14.0 / fp - 0.5, 0.0, 1.0)), 1.0);
  vec3 capColor = cavernMix(vec3(0.19, 0.14, 0.17), cap.color, cap.cover) * (1.0 - 0.45 * ao);
  return vec4(cavernMix(color * (1.0 - 0.55 * shadow), capColor, max(cap.cover, haze)), cap.cover);
}
