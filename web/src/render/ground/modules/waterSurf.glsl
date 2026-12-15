// Sea surface terms of water::apply (pass water-surf): the estuary share (river optics mixed into the sea) and Coast::apply.

// coast.rs Coast::apply without its input colour: x = swell (scaled by the colour's darkness in water-compose), y = foam,
// zw = static wave slope. The colour enters Coast::apply only through that darkness and the foam mix, so the split is exact.
vec4 waterSurf(LandSite s, uint seed, float open) {
  vec4 surf = vec4(0.0);
  if (uWaterCoast.w <= 0.0 || open <= 0.0) return surf;
  int n = textureSize(uCoast, 0).x;
  ivec4 c;
  vec2 t = bilinearAt(s.world, uCoastRect, n, c);
  float a = texelFetch(uCoast, c.xy, 0).r, b = texelFetch(uCoast, c.zy, 0).r, e = texelFetch(uCoast, c.xw, 0).r, d = texelFetch(uCoast, c.zw, 0).r;
  float distance = mix(mix(a, b, t.x), mix(e, d, t.x), t.y);
  if (distance < -200.0 || distance > 1800.0) return surf;
  float cell = uCoastRect.z / float(n);
  vec2 gradient = vec2(mix(b - a, d - e, t.y), mix(e - a, d - b, t.x)) / cell;
  float gradientLength = length(gradient);
  vec2 normal = gradient / max(gradientLength, 1e-5);
  vec2 up = vec2(uWaterCoast.x * normal.x - uWaterCoast.y * normal.y, uWaterCoast.y * normal.x + uWaterCoast.x * normal.y);
  float exposure = sm(-40.0, 220.0, mCoast(s.world + up * 300.0)) * mix(0.3, 1.0, sm(-40.0, 450.0, mCoast(s.world + up * 900.0))) * uWaterCoast.w;
  if (exposure < 0.01) return surf;
  float slope = max(length(s.gradient), 0.004), fp = s.footprint, l0 = uWaterCoast.z;
  // At overview scales only exposed stretches carry much surf. Broad variation separates the breakers even on islands
  // with the same exposure, where each shore would otherwise show the same bright contour.
  float regional = sm(-0.3, 0.45, noise3(vec3(s.world / (10.0 * l0), 0.0), seed + 776u));
  float overview = sm(0.7, 3.2, fp);
  float surfStrength = mix(1.0, mix(0.12, 0.54, regional), overview);
  float depth = mix(min(max(-s.height, 0.0) / slope, 3.0 * cell), max(distance, 0.0), sm(cell, 3.0 * cell, distance));
  float wavelength = max(l0 * sqrt(min(depth, 450.0) / 450.0), 6.0);
  float phase = depth < 450.0 ? 2.0 * sqrt(450.0 * depth) / l0 : (450.0 + depth) / l0;
  float resolved = (1.0 - sm(wavelength / 40.0, wavelength / 16.0, fp)) * mix(1.0, 0.35, sm(1.0, 2.5, fp)) * (1.0 - sm(2.5, 4.5, fp));
  float width = mix(5.0, 26.0, 1.0 - sm(0.04, 0.5, slope)) * min(exposure, 1.0);
  float band = max(width, 1.2 * fp);
  if (resolved <= 0.0 && depth >= band) return surf;
  float warp = noise3(vec3(s.world / (5.0 * l0), 0.0), seed + 773u), segment = noise3(vec3(s.world / (2.0 * l0), 0.0), seed + 774u);
  phase = 6.2831855 * (phase + 0.18 * warp);
  float pieces = sm(mix(-0.15, 0.04, overview), 0.7, segment), crest = 0.5 + 0.5 * cos(phase);
  if (resolved > 0.0) {
    float strength = (0.15 + 0.85 * pieces) * resolved * surfStrength * sm(0.6, 0.92, gradientLength) * (1.0 - sm(250.0, 800.0, depth)) * sm(0.0, 8.0, depth);
    surf.x = 0.05 * exposure * (crest * crest - 0.375) * strength * open;
    // A static surface profile for the light pass, following the same crests.
    surf.zw = -normal * sin(phase) * strength * exposure * 0.08;
  }
  if (depth < band) {
    float breaking = mix(0.3, sm(0.55, 0.95, crest), 1.0 - sm(wavelength / 12.0, wavelength / 5.0, fp));
    float swash = (1.0 - sm(0.1 * band, 0.3 * band, depth)) * sm(-0.1, 0.6, segment + 0.4 * warp) * pieces;
    float keep = 1.0 - sm(0.6, 1.5, fp);
    float holes = keep > 0.0 ? mix(0.45, sm(-0.3, 0.9, noise3(vec3(s.world / 3.5, 0.0), seed + 775u)), keep) : 0.45;
    surf.y = (1.0 - sm(0.4 * band, band, depth)) * (width / band) * max(0.75 * breaking * pieces, 0.6 * swash) * holes * min(exposure, 1.0) * surfStrength;
  }
  return surf;
}

// The sea branch's estuary share after both ices: x = estuary, y = open water (liquid), z = cover; zero off the sea.
vec3 waterEstuary(LandSite site, WaterFresh w, vec4 sheet, vec4 iced, uint seed) {
  float sea = waterSeaCover(site);
  if (sea <= 0.0) return vec3(0.0);
  float wet = w.f.wet * (w.f.ice.freeze > 0.001 ? 1.0 - sheet.a : 1.0);
  float cover = (sea + (1.0 - sea) * wet) * waterCrown(site);
  if (cover <= 0.0) return vec3(0.0);
  float depth = max(-site.height, 0.0);
  float plume = uWaterSwitch.w > 0.0
    ? riverMouth(site.world, site.footprint, false)
    : w.channelLiquid * (1.0 - sm(0.0, max(3.0 + (w.channelLiquid > 0.002 ? 1.4 * pattern(site.world, 95.0, site.footprint, seed + 906u) : 0.0), 1.0), depth));
  float estuary = mix(wet, plume, sm(0.5, 1.0, sea));
  return vec3(estuary, (1.0 - iced.a) * cover, cover);
}
