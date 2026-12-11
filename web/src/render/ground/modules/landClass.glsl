// style/landClasses.ts LAND_CLASS_LOOKS ground: the material of each refined land-use class over its parent's (Satellite and
// Painted map). Index 0 is "no class". Tint: albedo and its mix over the parent; ink: mark colour and strength; shape: mark
// id (LAND_MARKS + 1), period (m), width (share of the period), parent slot in the occupation class weights (0: none).
uniform vec4 uLandClassTint[17];
uniform vec4 uLandClassInk[17];
uniform vec4 uLandClassShape[17];

// Soft line of half-width w (period units) on the integer lines of t.
float lcLine(float t, float w, float aa) {
  return 1.0 - sm(w - aa, w + aa, abs(t - floor(t + 0.5)));
}

// The share of the class's parent among the occupation class weights (constant indices: see occClasses).
float landClassShare(int lc, float w[13]) {
  int slot = int(uLandClassShape[lc].w);
  return dot(vec4(w[1], w[2], w[3], w[4]), vec4(equal(ivec4(slot), ivec4(1, 2, 3, 4)))) + dot(vec3(w[5], w[6], w[10]), vec3(equal(ivec3(slot), ivec3(5, 6, 10))));
}

// Coverage of a class mark: rows and terrace bands across the holding's rows, dots and tufts in jittered cells, bunds and
// beds on a grid, mown swathes, burnt patches from noise, reed strokes, the fence a band just inside the class boundary
// (`inside`: distance to it, mLandClass). Faded to its mean once the footprint nears the period.
float landClassMark(int lc, vec2 world, float fp, float inside) {
  vec4 s = uLandClassShape[lc];
  int mark = int(s.x);
  float period = s.y, width = s.z;
  float edge = width * period * 0.5;
  if (mark == 8) return (1.0 - sm(edge, edge + max(fp, 0.2), abs(inside - edge))) * (1.0 - sm(2.0, 6.0, fp));
  float angle = mHasLandDetail() && rectContains(uLandDetailRect, world) ? (holdingAngle(world) / 256.0 - 0.5) * 3.14159265 : 0.52;
  vec2 across = vec2(-sin(angle), cos(angle));
  vec2 q = vec2(dot(world, across), dot(world, vec2(across.y, -across.x))) / period;
  float aa = max(fp / period, 0.02);
  vec2 c = floor(q);
  uint h = fhash(ivec3(ivec2(c), lc), 7919u);
  vec3 r = vec3(uvec3(h, h >> 8, h >> 16) & 255u) / 255.0;
  float m = 0.0;
  if (mark == 1) m = lcLine(q.x, width * 0.5, aa);
  else if (mark == 3) m = max(lcLine(q.x, width * 0.5, aa), 0.35 * fract(q.x));
  else if (mark == 2 || mark == 7) {
    float radius = mark == 2 ? width : width * (0.5 + r.z);
    m = (1.0 - sm(radius - aa, radius + aa, length(q - c - 0.5 - 0.3 * (r.xy - 0.5)))) * (mark == 7 ? step(0.35, r.z) : 1.0);
  } else if (mark == 4) m = max(lcLine(q.x, width * 0.5, aa), lcLine(q.y, width * 0.5, aa));
  else if (mark == 5) m = max(max(lcLine(q.x, width * 0.5, aa), lcLine(q.y * 0.5, width * 0.25, aa * 0.5)), 0.5 * r.x);
  else if (mark == 6) m = sm(-0.15, 0.15, sin(q.x * 3.14159265));
  else if (mark == 9) m = sm(-0.2, 0.25, noise3(vec3(world / period, 0.5), 7907u));
  else m = lcLine(q.x, width * 0.5, aa) * step(0.35, r.y);
  float mean = mark == 2 || mark == 7 ? 3.0 * width * width : mark == 6 || mark == 9 ? 0.5 : mark == 4 || mark == 5 ? 1.8 * width : width;
  return mix(mean, m, 1.0 - sm(0.35 * period, 0.8 * period, fp));
}

// The class look over a parent albedo of share `share`: the tint mixed in by the class amount, then the mark in its ink;
// both lean to the bare ground out of the growing season (`green`) and fade in over about half a class cell from the class
// boundary (`inside`, mLandClass), so the grid's cells never show; the fence stays on that boundary. `lift` 1 brings the
// tint and ink to the value of the parent's paint (the Painted map's pigments are lighter than the Satellite albedos the
// table holds), 0 keeps them.
vec3 landClassPaint(int lc, float inside, vec2 world, float fp, float green, vec3 bare, vec3 base, float share, float lift) {
  if (lc <= 0 || share <= 0.0 || inside <= 0.0) return base;
  vec4 t = uLandClassTint[lc], k = uLandClassInk[lc];
  float soft = sm(0.0, max(fp, 0.45 * uLandClassRect.z / float(textureSize(uLandClass, 0).x)), inside);
  float mark = landClassMark(lc, world, fp, inside) * (uLandClassShape[lc].x == 8.0 ? 1.0 : soft);
  float lean = 0.55 + 0.45 * green;
  const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
  float value = mix(1.0, dot(base, LUMA) / max(dot(t.rgb, LUMA), 0.02), lift);
  vec3 c = mix(mix(base, mix(bare, t.rgb * value, lean), t.a * soft), mix(bare, k.rgb * value, lean), mark * k.a);
  return mix(base, c, share);
}
