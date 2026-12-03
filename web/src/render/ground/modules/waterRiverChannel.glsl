// water/river.rs RiverTile::channel and Capsule::optics over the candidates of waterRivers.glsl.
// Capsule::optics: running depth and foam.
vec2 riverOptics(RiverCapsule c, vec4 p, vec2 world, float fp) {
  float radius = max(p.y, 0.5 * fp), depth = 0.77;
  if (radius > 1.3 * fp) {
    float side = clamp(p.w / radius, -1.0, 1.0);
    float bed = 1.0 - pow(min(p.z / radius, 1.0), 2.8);
    float run = c.run + p.x * c.metres;
    float bars = riverNoise(vec2(run / 42.0, p.w / 8.0 + 1.7 * riverNoise(vec2(run / 99.0, 0.7))));
    float filament = riverNoise(vec2(run / 24.0 + 0.7 * bars, p.w / 2.9 + 3.1 * bars));
    float streak = sm(0.48, 0.82, filament) * sm(0.26, 0.67, bars) * (1.0 - sm(0.7, 2.9, fp));
    float cut = min(bed * exp2(-2.8 * mix(c.bend.x, c.bend.y, p.x) * side + 0.9 * (bars - 0.55)), 1.0);
    depth = mix(depth, cut * (1.0 - 0.29 * streak), sm(1.3, 5.0, radius / fp));
  }
  float foam = 0.0;
  if (c.marker > 0.0 && fp < 2.0 && p.y - p.z > 0.4) {
    float pocket = riverNoise(world * 0.049);
    vec2 q = vec2(dot(world, vec2(0.19, 0.12)) + 2.7 * pocket, dot(world, vec2(-0.26, 0.41)) - 1.3 * pocket);
    float crest = 1.0 - sm(0.025, 0.14, abs(riverNoise(q) - 0.54));
    foam = c.marker / 0.45 * sm(0.48, 0.8, pocket) * crest * sm(0.4, 2.0, p.y - p.z) * (1.0 - sm(0.45, 2.0, fp));
  }
  float core = 0.3 * depth + 0.7 * foam;
  return vec2(min(core / 0.3, 1.0), max((core - 0.3) / 0.7, 0.0));
}

// 1 under WaterLook::Cave (cavern family): river.rs gives cave channels no coverage bias. 0 (unset) everywhere else.
uniform int uRiverCave;

// RiverTile::channel with physical widths (Satellite): water, exposed bed and bank damp stay distinct within one texel.
RiverChannel riverChannel(vec2 world, float fp) {
  RiverChannel o = RiverChannel(0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0);
  float open = 0.0;
  float core = 0.0, scour = 0.0, wetBank = -1e30, nearBank = -1e30, nearRunning = 0.0;
  vec4 near = vec4(0.0);
  // Fixed-grid texels then pass through a bilinear display filter: recover the wet coverage lost by channels up to two texels wide at fit.
  float fit = riverFit(fp);
  float recovery = mix(0.26, 0.37, fit) * fp * sm(1.0, 4.0, fp) * (1.0 - sm(8.0, 16.0, fp));
  float resolved = mix(1.5, 2.2, fit);
  uvec2 s = riverSpan(world, fp);
  int count = min(int(s.y - s.x), RIVER_CANDIDATES);
  for (int i = 0; i < count; i++) {
    RiverCapsule c = riverCapsule(riverWord(s.x + uint(i)));
    if (c.marker < 0.0) continue;
    c.radius = waterLookRadius(c.radius, fp); // RiverWidth display radius (B)
    vec4 p = riverPoint(c, world);
    float bank = p.y - p.z;
    if (bank > nearBank) {
      near = p;
      nearBank = bank;
      nearRunning = c.running;
    }
    float alpha = riverAlpha(p.y, p.z, fp);
    float wetAlpha = alpha;
    // Only physical widths outside caves recover the coverage the display filter loses (river.rs coverage_bias).
    if (c.running > 0.0 && uWaterLookWidth == 0 && uRiverCave == 0) {
      float bias = mix(recovery * (1.0 - sm(0.5, resolved, 2.0 * c.radius.x / fp)), recovery * (1.0 - sm(0.5, resolved, 2.0 * c.radius.y / fp)), p.x);
      if (bias > 0.0) wetAlpha = riverAlpha(p.y + bias, p.z, fp);
    }
    if (wetAlpha <= 0.0) continue;
    float dry = 1.0 - c.running, wet = wetAlpha * c.running;
    o.liquid = max(o.liquid, wet);
    o.bed = max(o.bed, alpha * dry);
    // Multiscale authored ice: the open share the capsules carry (river.rs authored_ice).
    if (uWaterLookKind == 1) open = max(open, alpha * clamp(c.open, 0.0, 1.0));
    if (c.running > 0.0) {
      wetBank = max(wetBank, bank);
      vec2 optics = riverOptics(c, p, world, fp);
      core = max(core, wet * optics.x);
      o.foam = max(o.foam, wet * optics.y);
    }
    if (dry > 0.0) {
      o.bedInterior = max(o.bedInterior, sm(0.0, fp, bank));
      float pool = sm(0.97, 1.14, 2.0 * p.y * c.marker / 0.45) * sm(0.26, 0.77, riverNoise(world / 39.0));
      float radius = max(p.y / fp, 0.5) * (0.11 + 0.34 * pool);
      float d = p.z / fp;
      float gutter = exp2(-1.4 * d * d / (radius * radius + 0.25)) * min(radius / 0.65, 1.0) * (0.58 + 0.42 * pool);
      scour = max(scour, alpha * dry * gutter);
      o.pools = max(o.pools, alpha * dry * 0.65 * sm(0.67, 0.99, gutter));
    }
  }
  if (o.liquid > 0.0) {
    o.bank = wetBank;
    o.depth = core / o.liquid;
    o.foam /= o.liquid;
  }
  if (o.bed > 0.0) {
    o.scour = scour / o.bed;
    // The thread and its exposed bed are separate surfaces at fit scale.
    o.bed *= 1.0 - o.liquid;
    o.pools *= 1.0 - o.liquid;
  }
  float wetShare = max(o.liquid, o.pools);
  if (uWaterLookKind == 1 && wetShare > 0.0) o.freeze = 1.0 - min(open / wetShare, 1.0);
  if (nearBank > -(riverReach(fp) * 1.25 + fp) && o.liquid < 0.999) {
    float reach = riverReach(fp) * mix(0.3, 1.25, riverNoise(world / 43.0));
    float bank = 0.0;
    for (int i = 1; i <= 3 + uLoopZero; i++) bank += riverAlpha(near.y, max(near.z - reach * float(i) / 3.0, 0.0), fp);
    bank /= 3.0;
    o.damp = 0.55 * bank * bank * max(1.0 - o.liquid - o.bed, 0.0);
    o.dampRunning = nearRunning;
  }
  return o;
}
