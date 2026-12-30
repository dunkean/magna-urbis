// style/landClasses.ts LAND_CLASS_LOOKS ground: the material of each refined land-use class over its parent's (Satellite and
// Painted map). Index 0 is "no class". Tint: albedo and its mix over the parent; ink: mark colour and strength; shape: mark
// id (LAND_MARKS + 1), period (m), width (share of the period), parent slot in the occupation class weights (0: none).
uniform vec4 uLandClassTint[17];
uniform vec4 uLandClassInk[17];
uniform vec4 uLandClassShape[17];
uniform vec4 uRiceBed;
uniform vec4 uRiceLeaf;

// Soft line of half-width w (period units) on the integer lines of t.
float lcLine(float t, float w, float aa) {
  return sm(w + aa, w - aa, abs(t - floor(t + 0.5)));
}

// The share of the class's parent among the occupation class weights (constant indices: see occClasses). `lc` is the
// class raster byte (mLandClass): the class in the low five bits.
float landClassShare(int lc, float w[13]) {
  int slot = int(uLandClassShape[lc & 31].w);
  return dot(vec4(w[1], w[2], w[3], w[4]), vec4(equal(ivec4(slot), ivec4(1, 2, 3, 4)))) + dot(vec3(w[5], w[6], w[10]), vec3(equal(ivec3(slot), ivec3(5, 6, 10))));
}

// Coverage of a class mark: rows and terrace bands across the holding's rows, dots in jittered cells, bunds and
// beds on a grid, mown swathes, burnt patches from noise, reed strokes, the fence a band just inside the class boundary
// (`inside`: distance to it, mLandClass). `lc` is the class raster byte: the period is the class's scaled by the parcel's
// row spacing level in its top three bits (style/landClasses.ts rowSpacingLevel; vine rows 1.5 to 3 m apart). Faded to
// its mean once the footprint nears the period, so rows alias neither far nor near.
// The last vine plant's frame (its oval coordinates and lobed radius, over the width; 9 where none was drawn), which the
// Satellite paint (occupation.glsl) shades into a lit bush with its shadow.
vec3 lcV = vec3(9.0);
float landClassMark(int lc, vec2 world, float fp, float inside, float stripEdge, out vec3 rice) {
  rice = vec3(0.);
  vec4 s = uLandClassShape[lc & 31];
  int mark = int(s.x);
  // The actual risers curve with the hillside. Trace the same strip distance
  // as the crops, then merge into an average coverage as the steps recede.
  if (mark == 3 && (lc >> 5) == 7) {
    float blur = max(0.35, 0.65 * fp);
    float wall = 1.0 - sm(0.85 - blur, 0.85 + blur, abs(stripEdge));
    return mix(wall, 0.12, sm(1.5, 6.0, fp));
  }
  float period = s.y * exp2(float((lc >> 5) - 4) / 6.0), width = s.z, hw = width * 0.5;
  float edge = hw * period;
  if (mark == 8) return sm(edge + max(fp, 0.2), edge, abs(inside - edge)) * sm(6.0, 2.0, fp);
  float angle = mHasLandDetail() && rectContains(uLandDetailRect, world) ? (holdingAngle(world) / 256.0 - 0.5) * (paddyClass(lc) ? 3.14159265 : 3.1416) : 0.52;
  // Across the rows in x, along them in y.
  vec2 p = world * mat2(-sin(angle), cos(angle), cos(angle), sin(angle));
  vec2 q = p / period;
  float aa = max(fp / period, 0.02);
  // Vines: one hash cell per plant, centred on its row (rows on the integer lines of q.x, a plant every 0.6 periods).
  if (mark == 1) q = vec2(q.x + 0.5, q.y / 0.6);
  // Long basins in staggered runs, keeping the cross banks clear of rice (world/cropPlants.ts).
  if (paddyClass(lc)) q.y = .5 * (q.y + mod(floor(q.x) + 1., 2.));
  vec2 c = floor(q);
  uint h = fhash(ivec3(ivec2(c), lc), 7919u);
  vec3 r = vec3(uvec3(h, h >> 8, h >> 16) & 255u) / 255.0;
  if (paddyClass(lc)) {
    vec2 d = abs(fract(q + .5) - .5) * vec2(period, 2.*period);
    // Adjacent paddies need not share an axis. Close both grids against
    // the same, slightly wider perimeter bank (holdingEdge in crops.glsl).
    float b = min(min(d.x,d.y), .59*abs(stripEdge)), a = max(.105,.61*fp);
    float seen = 1.-sm(.19,.62,aa);
    float bank = min(1.,edge/a)*seen;
    float u = uRiceLeaf.a;
    // Plant spacing 52 x 48 cm. Retire the individual stools first, then the
    // rows. Different transplant dates keep some mirrors of sky between stands.
    float rows = cos(p.x*12.08305)*(1.-sm(.09,.39,fp));
    rows += .38*cos(p.y*13.08997)*(1.-sm(.07,.28,fp));
    float cover = clamp(u + (.27*(r.x-.5)*seen + .4*rows)*sqrt(4.*u*(1.-u)),0.,1.);
    float glint = .035*sin(p.y*3.1 + 1.8*sin(p.x*1.14))*(1.-sm(.23,1.2,fp));
    vec3 bed = uRiceBed.rgb + uRiceBed.a*((r.y-.5)*.117*seen + glint);
    rice = mix(bed,uRiceLeaf.rgb,cover)*(1.+.19*(r.z-.5)*seen);
    // A wet toe below the grassy shoulders and a worn earthen crest.
    rice *= 1.-.24*sm(edge+.24+a,edge+.24-a,b)*bank;
    vec3 path = mix(vec3(.29,.365,.175),vec3(.49,.432,.28),sm(.39*edge+a,.39*edge-a,b)*sm(1.9*edge,2.7*edge,abs(stripEdge)));
    rice = mix(rice,path,sm(edge+a,edge-a,b)*bank);
    return 0.;
  }
  float m;
  // Vine plants: a bush about 1.1 m across, its outline lobed by the hash, slightly jittered and whole within its cell; the
  // plants merge into rows as the footprint grows, then into the mean. The scale (1.5, 0.9) with width 0.39 makes them
  // cover the mean `width` (0.36-0.42 through the fade). lcV keeps the plant frame for the Satellite relief.
  if (mark == 1) {
    vec2 v = (q - c - 0.5 - 0.03 * r.xy) * vec2(1.5, 0.9);
    float l = length(v) * (1.0 + 0.05 * sin(7.0 * atan(v.y, v.x) + 6.3 * r.z));
    m = sm(width + aa, width - aa, l);
    lcV = vec3(v, l) / width;
  }
  else if (mark == 3) m = max(lcLine(q.x, hw, aa), 0.35 * fract(q.x));
  else if (mark == 2) m = sm(width + aa, width - aa, length(q - c - 0.5 - 0.3 * (r.xy - 0.5)));
  else if (mark == 4) m = max(lcLine(q.x, hw, aa), lcLine(q.y, hw, aa));
  else if (mark == 5) m = max(max(lcLine(q.x, hw, aa), lcLine(q.y * 0.5, width * 0.25, aa * 0.5)), 0.5 * r.x);
  else if (mark == 6) m = sm(-0.15, 0.15, sin(q.x * 3.1416));
  // Rough grazing grows in connected patches, unlike the planted orchard dots.
  else if (mark == 7 || mark == 9) m = sm(-0.2, 0.25, noise3(vec3(world / period, 0.5), 7907u) - (mark == 7 ? 1.5 - 2.0 * width : 0.0));
  else m = lcLine(q.x, hw, aa) * step(0.35, r.y);
  // The mark's mean coverage rides in the fraction of the parent slot (style/landClasses.ts markMean).
  return mix(m, fract(s.w), sm(0.35 * period, 0.8 * period, fp));
}

// The class look over a parent albedo of share `share`: the tint mixed in by the class amount, then the mark in its ink;
// both lean to the bare ground out of the growing season (`green`) and fade in over about half a class cell from the class
// boundary (`inside`, mLandClass), so the grid's cells never show; the fence stays on that boundary. `lift` 1 brings the
// tint and ink to the value of the parent's paint (the Painted map's pigments are lighter than the Satellite albedos the
// table holds), 0 keeps them.
// `lc` is the class raster byte: the class, and in its top three bits the row spacing level (style/landClasses.ts
// rowSpacingLevel: 2^((level - 4) / 6) times the class period).
vec3 landClassPaint(int lc, float inside, vec2 world, float fp, float green, vec3 bare, vec3 base, float share, float lift, float stripEdge) {
  if (lc <= 0 || share <= 0.0 || inside <= 0.0) return base;
  vec3 rice;
  float mark = landClassMark(lc, world, fp, inside, stripEdge, rice);
  lc &= 31;
  vec4 t = uLandClassTint[lc], k = uLandClassInk[lc];
  // inside saturates at half a class texel. A coarser tile must not
  // expose the underlying cereal colour in the middle of a rice bed.
  float soft = sm(0., max(paddyClass(lc) ? 0. : fp, .45 * uLandClassRect.z / float(textureSize(uLandClass, 0).x)), inside);
  if (paddyClass(lc)) return mix(base,rice*(1.+.31*lift),share*soft);
  mark *= uLandClassShape[lc].x == 8.0 ? 1.0 : soft;
  float lean = 0.55 + 0.45 * green;
  const vec3 LUMA = vec3(0.21, 0.72, 0.07);
  float value = mix(1.0, dot(base, LUMA) / max(dot(t.rgb, LUMA), 0.02), lift);
  vec3 c = mix(mix(base, mix(bare, t.rgb * value, lean), t.a * soft), mix(bare, k.rgb * value, lean), mark * k.a);
  return mix(base, c, share);
}
