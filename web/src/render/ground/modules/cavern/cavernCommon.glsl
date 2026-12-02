// cavern.rs shared pieces: recipe uniforms, the integer hash, value noise, fbm, lattice/jitter and the fixed light.

uniform float uCavernFungi; // CavernRecipe::fungi
uniform float uCavernShade; // (1 - 0.65 darkness) / (1 - 0.65 * 0.45)
uniform bool uCavernPainted; // Appearance::PaperWash: the floor and the stone go through the paper ramp

// cavern.rs hash: the floored point as u32.
float cavernHash(vec2 point) {
  uvec2 c = uvec2(ivec2(floor(point)));
  uint h = c.x * 374761393u ^ c.y * 668265263u ^ 2654435769u;
  h = (h ^ (h >> 13)) * 1274126177u;
  return float(h ^ (h >> 16)) / 4294967296.0;
}

// cavern.rs noise: smoothstep value noise on cavernHash.
float cavernNoise(vec2 point) {
  vec2 base = floor(point);
  vec2 t = point - base;
  vec2 u = t * t * (3.0 - 2.0 * t);
  float row0 = rmix(cavernHash(base), cavernHash(base + vec2(1.0, 0.0)), u.x);
  float row1 = rmix(cavernHash(base + vec2(0.0, 1.0)), cavernHash(base + vec2(1.0, 1.0)), u.x);
  return rmix(row0, row1, u.y);
}

// cavern.rs fbm: four octaves fading out once half a wavelength is under two pixels. Rolled (uLoopZero) so every call
// site inlines one noise body.
float cavernFbm(vec2 world, float wavelength, float footprint) {
  float sum = 0.0, amplitude = 0.5;
  for (int octave = 0; octave < 4 + uLoopZero; octave++) {
    float keep = clamp(0.5 * wavelength / footprint - 1.0, 0.0, 1.0);
    if (keep == 0.0) break;
    vec2 point = world / wavelength + float(octave) * vec2(17.31, 9.17);
    sum += amplitude * keep * (cavernNoise(point) - 0.5);
    wavelength *= 0.5;
    amplitude *= 0.55;
  }
  return sum / 1.0094375;
}

vec3 cavernUnit(vec3 v) {
  return v * (1.0 / sqrt(v.x * v.x + v.y * v.y + v.z * v.z));
}

vec3 cavernMix(vec3 a, vec3 b, float t) {
  return a + (b - a) * t;
}

// cavern.rs directional: the fixed north-west light.
float cavernDirectional(vec3 normal) {
  return max(normal.x * -0.583371 + normal.y * -0.4773035 + normal.z * 0.6576182, 0.0);
}

// cavern.rs light
float cavernLight(vec2 gradient) {
  return 0.3 + 0.95 * cavernDirectional(cavernUnit(vec3(-3.0 * gradient.x, -3.0 * gradient.y, 1.0)));
}

// cavern.rs jitter: one hash per axis, each salted.
vec2 cavernJitter(vec2 cell, vec4 salts, float scale, float margin) {
  return vec2(margin + scale * cavernHash(cell + salts.xy), margin + scale * cavernHash(cell + salts.zw));
}
