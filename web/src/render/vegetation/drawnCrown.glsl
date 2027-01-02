// The leafy crown of the drawn styles: rounded masses traced along a ray, drawn with the style's own means. The flat map looks at
// it from straight above and the tilted view from the camera, so a tree is the same drawing at every zoom and every pitch.
// Lengths are in crown radii, heights true. drawnCrown.ts holds the shapes and the same crown for the Canvas sheet.
struct DrawnHit {
  float cover; // share of the pixel the crown fills
  float rim;   // pixels to the outline of its mass
  vec3 p;
  vec3 n;
};
const vec4 DRAWN_MASS[8] = vec4[8](vec4(-0.57, 0.08, -0.37, 0.39), vec4(0.02, -0.53, -0.26, 0.42), vec4(0.49, 0.25, -0.42, 0.39), vec4(-0.19, 0.56, -0.19, 0.38), vec4(-0.33, -0.32, 0.11, 0.46), vec4(0.39, -0.21, 0.16, 0.48), vec4(0.09, 0.34, 0.27, 0.44), vec4(-0.12, -0.05, 0.53, 0.44));

uint drawnHash(int a, int b) {
  uint h = uint(a) * 0x9e3779b9u ^ uint(b) * 0x85ebca6bu;
  h = (h ^ (h >> 15)) * 0xc2b2ae35u;
  return h ^ (h >> 13);
}

vec3 drawnRandom(uint h) {
  return vec3(float(h & 1023u), float((h >> 10) & 1023u), float((h >> 20) & 1023u)) / 1023.0;
}

float drawnNoise(vec2 p, int seed) {
  vec2 i = floor(p), f = p - i;
  f = f * f * (3.0 - 2.0 * f);
  int a = int(i.x) + 911 * int(i.y) + 7919 * seed;
  float n00 = float(drawnHash(a, 31) & 1023u), n10 = float(drawnHash(a + 1, 31) & 1023u), n01 = float(drawnHash(a + 911, 31) & 1023u), n11 = float(drawnHash(a + 912, 31) & 1023u);
  return mix(mix(n00, n10, f.x), mix(n01, n11, f.x), f.y) / 1023.0 - 0.5;
}

// `tall`: half the height of the crown. `pixel`: the side of a pixel at the tree. A program calls it from one place: Direct3D compiles
// every call again, and unrolls the loop if its bound is a constant (uLoopZero, always 0).
DrawnHit drawnTrace(int shape, int seed, float tall, vec3 o, vec3 d, float pixel) {
  float turn = 6.2831853 * float(drawnHash(seed, 97) & 1023u) / 1023.0, cs = cos(turn), sn = sin(turn);
  mat2 m = mat2(cs, sn, -sn, cs);
  o = vec3(m * o.xy, o.z);
  d = vec3(m * d.xy, d.z);
  DrawnHit hit = DrawnHit(0.0, 0.0, vec3(0.0), vec3(0.0, 0.0, 1.0));
  float best = 1e9;
  bool spire = shape == 1 || shape == 5;
  for (int i = 0; i < 8 + uLoopZero; i++) {
    vec3 r = drawnRandom(drawnHash(seed, i)) - 0.5;
    vec4 t = DRAWN_MASS[i];
    float high = 1.0;
    if (spire) {
      float f = float(i) / 7.0;
      t = vec4(0.07 * r.xy, -0.80 + 1.62 * f, 1.0 - 0.90 * f);
      high = 0.30 + 0.55 * f;
    } else {
      t.xy += 0.12 * r.xy;
      t.z += 0.18 * r.z;
      t.w *= 1.0 + 0.22 * r.y;
      if (shape == 2) {
        t.z = 0.15 + 0.5 * t.z;
        high = 0.72;
      }
      t.w = min(t.w, 1.03 - length(t.xy));
      t.z = clamp(t.z, -1.0 + t.w * high, 1.0 - t.w * high);
    }
    vec3 k = vec3(1.0, 1.0, high * tall), w = d / k, q = (o - vec3(t.xy, t.z * tall)) / k;
    float a = dot(w, w), b = dot(q, w);
    vec3 near = q - w * (b / a);
    float e = length(near);
    // An irregular edge, the same from every side.
    vec3 u = near / max(e, 1e-4), phase = 6.2831853 * (r + 0.5);
    float edge = t.w * (1.0 + 0.045 * sin(9.0 * u.x + phase.x) + 0.045 * sin(10.0 * u.y + phase.y) + 0.045 * sin(8.0 * u.z + phase.z)), inside = (edge - e) / pixel;
    hit.cover = max(hit.cover, clamp(inside + 0.5, 0.0, 1.0));
    if (inside <= -0.5) continue;
    float s = (-b - sqrt(max(0.0, edge * edge - e * e) * a)) / a;
    if (s >= best) continue;
    best = s;
    hit.p = o + d * s;
    hit.n = normalize((q + w * s) / k);
    hit.rim = inside;
  }
  hit.n.xy = hit.n.xy * m;
  return hit;
}

// `medium`: 0 the Painted map, 1 Parchment, 2 the engraving. `leaf`: the tree's colour. `sun`: towards the light. `radius`: metres.
vec3 drawnPaint(DrawnHit hit, int medium, int seed, float tall, vec3 leaf, vec3 ink, vec3 sheet, vec4 snow, vec3 sun, float pixel, float radius) {
  float lit = dot(hit.n, sun), top = hit.p.z / tall, size = 1.0 / pixel;
  vec2 chart = hit.p.xy + hit.p.z * vec2(0.62, -0.41);
  float grain = drawnNoise(chart * (medium > 0 ? 4.5 : 7.0), seed), tone = lit + 0.16 * top + 0.34 * grain;
  if (medium == 0) {
    // Dabs of a flat brush along the curve of each mass, in three values, cool in the shade and warm in the light.
    vec2 along = normalize(vec2(-hit.n.y, hit.n.x) + vec2(0.35, 0.2));
    float dab = drawnNoise(vec2(dot(chart, along) * 4.5, dot(chart, vec2(-along.y, along.x)) * 15.0), seed + 1);
    tone += 0.30 * dab;
    float shade = smoothstep(0.0, 0.10, tone), light = smoothstep(0.60, 0.70, tone);
    vec3 c = leaf * mix(mix(0.62, 1.0, shade), 1.34, light) * mix(vec3(0.93, 1.0, 1.06), vec3(1.05, 1.02, 0.88), light);
    c *= 1.0 + 0.20 * dab + 0.08 * grain;
    c = mix(c, leaf * 0.42, 0.55 * smoothstep(2.2, 0.6, hit.rim) * smoothstep(2.0, 6.0, size) * (1.0 - light));
    return mix(c, snow.rgb, snow.a * smoothstep(0.1, 0.5, hit.n.z + 0.3 * grain));
  }
  bool engraved = medium == 2;
  float shade = smoothstep(0.16, 0.04, tone);
  vec3 c = mix(mix(leaf, sheet, engraved ? 0.34 : 0.0), mix(leaf, ink, engraved ? 0.18 : 0.34), shade * (engraved ? 0.55 : 0.8));
  c = mix(c, mix(sheet, leaf, engraved ? 0.35 : 0.42), smoothstep(engraved ? 0.72 : 0.58, engraved ? 0.80 : 0.66, tone) * 0.7);
  if (engraved) c = mix(c, sheet, 0.165);
  // Hatching on the shaded side, its spacing doubled as the tree gets small so that the lines never run together.
  float spacing = 0.16 * exp2(ceil(log2(max(pixel * radius * (engraved ? 4.2 : 6.0), 0.05) / 0.16))), fine = pixel * radius / spacing;
  float line = radius * (hit.p.z * 0.8 + dot(hit.p.xy, vec2(0.62, -0.35))) / spacing + 0.35 * grain;
  float dark = engraved ? smoothstep(0.55, -0.35, lit) : shade, width = 0.5 * (0.16 + 0.5 * dark);
  float stroke = (engraved ? 0.85 : 0.42) * smoothstep(width + fine, width - 0.2 * fine, abs(fract(line) - 0.5)) * step(0.04, dark) * min(1.0, 2.0 * dark) * smoothstep(3.0, 9.0, size);
  // The outline of each mass, like the pen's scallops, lighter on a small tree, which it would blacken.
  stroke = max(stroke, mix(0.5, 0.9, smoothstep(8.0, 24.0, size)) * smoothstep(1.9, 0.7, hit.rim) * smoothstep(2.0, 6.0, size));
  return mix(mix(c, ink, stroke), snow.rgb, 0.7 * snow.a * smoothstep(0.2, 0.6, hit.n.z) * (1.0 - stroke));
}

// Seen from straight above, as the flat map draws it. `at`: from the trunk.
DrawnHit drawnAbove(int shape, int seed, vec2 at, float pixel) {
  return drawnTrace(shape, seed, drawnForm(shape).y, vec3(at, 0.0), vec3(0.0, 0.0, -1.0), pixel);
}
// The shadow it lays beside it: how far in crown radii (away from the light), how dark.
vec3 drawnShadow(int medium) {
  return medium == 0 ? vec3(0.48, 0.64, 0.66) : medium == 1 ? vec3(0.252, 0.336, 0.26) : vec3(0.15, 0.2, 0.24);
}
// The ink a wash of the sheet carries, and the value of the Painted map's leaves, before the strokes.
vec3 drawnWash(int medium, vec3 leaf, vec3 ink) {
  return medium == 0 ? leaf * 0.68 : mix(leaf, ink, 0.3);
}
