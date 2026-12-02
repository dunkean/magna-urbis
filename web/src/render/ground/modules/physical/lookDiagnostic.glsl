// diagnostic.rs: the Diagnostic look colours (land-env) and its water finish (for C's water compose).

// diagnostic.rs ramp: smooth steps through the stops (x = stop, yzw = colour), ending at the first stop above the value.
vec3 lookRamp(float value, vec4 s0, vec4 s1, vec4 s2, vec4 s3, vec4 s4, int count) {
  vec3 color = s0.yzw;
  float previous = s0.x;
  for (int i = 1; i < 5 + uLoopZero; i++) {
    if (i >= count) break;
    vec4 s = i == 1 ? s1 : i == 2 ? s2 : i == 3 ? s3 : s4;
    color = mix(color, s.yzw, sm(previous, s.x, value));
    if (value <= s.x) break;
    previous = s.x;
  }
  return color;
}

// diagnostic.rs land. a = (temperature, sand, clay, organic), b = (mineral, rock, moisture, grass), c = (woody, leaf, needle, glacier).
vec3 lookDiagnostic(vec4 a, vec4 b, vec4 c, float snow) {
  int channel = uPhysicalLookChannel;
  if (channel == 0) {
    vec3 sand = mix(mineralPalette(b.x), vec3(0.80, 0.70, 0.49), a.y);
    vec3 soil = mix(sand, vec3(0.22, 0.18, 0.13), a.w);
    vec3 clay = mix(soil, vec3(0.62, 0.38, 0.26), 0.45 * sm(0.35, 0.7, a.z));
    return mix(clay, vec3(0.52, 0.52, 0.55), 0.7 * clamp(b.y, 0.0, 1.0));
  }
  if (channel == 1) return lookRamp(b.z, vec4(0.0, 0.72, 0.42, 0.12), vec4(0.5, 0.86, 0.72, 0.44), vec4(1.2, 0.45, 0.62, 0.30), vec4(2.2, 0.10, 0.48, 0.52), vec4(3.4, 0.05, 0.22, 0.50), 5);
  if (channel == 2) return vec3(b.w * 0.55, c.x * c.y, 0.16 + c.z * 0.6);
  vec3 ground = lookRamp(a.x, vec4(-10.0, 0.30, 0.36, 0.46), vec4(0.0, 0.20, 0.26, 0.30), vec4(10.0, 0.30, 0.34, 0.26), vec4(25.0, 0.55, 0.38, 0.22), vec4(0.0), 4);
  float frost = max(c.w, 0.5 * sm(-1.8, -8.0, a.x));
  return mix(mix(ground, vec3(0.62, 0.86, 0.96), frost), vec3(0.90, 0.96, 1.0), snow);
}

// diagnostic.rs water (Appearance::finish_water): the vegetation and snow channels' water over the land albedo. For C's water stage.
void lookDiagnosticWater(Material land, inout Material wet) {
  if (uPhysicalLookKind != 1) return;
  int channel = uPhysicalLookChannel;
  vec3 open;
  if (channel == 2 && wet.liquid > 0.0) open = vec3(0.0, 0.0, 0.13);
  else if (channel == 3) open = vec3(0.08, 0.17, 0.24);
  else return;
  float cover = min(wet.liquid + wet.ice, 1.0);
  if (cover > 0.0) wet.albedo = mix(land.albedo, mix(open, vec3(0.85, 0.94, 1.0), wet.ice / cover), cover);
}
