/**
 * GLSL of the animated battlemap (renderer.ts). One pass paints the picture with its water, trees, clouds and night;
 * instanced sprites add the smoke and the birds; the light of the lamps is gathered first, in a small target the ground
 * pass multiplies by the picture's own colours. Every motion closes over uLoop seconds.
 */
const HEAD = `#version 300 es
precision highp float;
#define TAU 6.28318530718
`;
/** World metres of the viewport: x0, y0, width, height. */
const VIEW = `uniform vec4 uView;
vec4 place(vec2 p) { vec2 q = (p - uView.xy) / uView.zw; return vec4(q.x * 2.0 - 1.0, 1.0 - q.y * 2.0, 0.0, 1.0); }
vec2 corner() { return vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)); }
`;

export const GROUND_VS = `${HEAD}${VIEW}
uniform vec4 uFrame;
out vec2 vWorld;
void main() { vWorld = uFrame.xy + corner() * uFrame.zw; gl_Position = place(vWorld); }`;

export const GROUND_FS = `${HEAD}
in vec2 vWorld;
uniform sampler2D uPicture, uMasks, uNoise, uLight;
uniform highp sampler2D uGround, uSway;
uniform vec4 uFrame, uBounds, uFeather;
uniform vec2 uResolution, uWind;
uniform float uTime, uLoop, uNight, uBankLod, uSharp;
uniform float uWater, uTrees, uCrops, uClouds, uBoats, uLamps;
out vec4 outColor;

vec2 pictureUv(vec2 p) { return (p - uFrame.xy) / uFrame.zw; }
float turns(float hz) { return max(1.0, floor(hz * uLoop + 0.5)) * uTime / uLoop; }
vec2 noise2(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  return texture(uNoise, (i + f * f * (3.0 - 2.0 * f) + 0.5) / 256.0).rg;
}
/** The picture off its own pixels: Catmull-Rom in five bilinear reads, so that what moves stays as crisp as what does not. */
vec3 picture(vec2 uv) {
  if (uSharp < 0.5) return texture(uPicture, uv).rgb;
  vec2 size = vec2(textureSize(uPicture, 0)), at = uv * size, mid = floor(at - 0.5) + 0.5, f = at - mid;
  vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w1 = 1.0 + f * f * (-2.5 + 1.5 * f), w2 = f * (0.5 + f * (2.0 - 1.5 * f)), w3 = f * f * (-0.5 + 0.5 * f);
  vec2 w12 = w1 + w2, near = (mid - 1.0) / size, inner = (mid + w2 / w12) / size, far = (mid + 2.0) / size;
  float centre = w12.x * w12.y, n = w12.x * w0.y, s = w12.x * w3.y, w = w0.x * w12.y, e = w3.x * w12.y;
  vec3 sum = textureLod(uPicture, inner, 0.0).rgb * centre + textureLod(uPicture, vec2(inner.x, near.y), 0.0).rgb * n + textureLod(uPicture, vec2(inner.x, far.y), 0.0).rgb * s
    + textureLod(uPicture, vec2(near.x, inner.y), 0.0).rgb * w + textureLod(uPicture, vec2(far.x, inner.y), 0.0).rgb * e;
  return clamp(sum / (centre + n + s + w + e), 0.0, 1.0);
}
/** Ripples: two octaves of a vector noise around 0. */
vec2 ripple(vec2 p) { return noise2(p * 1.15) + 0.6 * noise2(p * 2.7 + 31.7) - 0.8; }
float cloudAt(vec2 p) {
  float n = 0.55 * noise2(p / 62.0).x + 0.3 * noise2(p / 27.0 + 9.3).x + 0.15 * noise2(p / 11.0 + 4.1).x;
  return smoothstep(0.5, 0.72, n);
}

void main() {
  vec2 p = vWorld, uv = pictureUv(p), fieldUv = (p - uBounds.xy) / uBounds.zw;
  vec4 ground = texture(uGround, fieldUv), sway = texture(uSway, fieldUv);
  vec3 masks = texture(uMasks, uv).rgb;
  float wind = length(uWind), crown = max(0.0, ground.a), leaf = masks.g, wet = masks.r;
  vec2 along = wind > 0.0 ? uWind / wind : vec2(1.0, 0.0), across = vec2(-along.y, along.x);

  // Trees: each crown swings around its foot, pushed by gusts that travel across the map with the wind.
  float warp = noise2(p / 38.0).x;
  float gust = 0.5 + 0.5 * sin(TAU * (dot(p, along) / 74.0 + 0.9 * warp - turns(0.11)));
  gust = (0.3 + 0.7 * gust * gust) * min(1.4, 0.35 + 0.65 * wind);
  float a = TAU * turns(0.27), b = TAU * turns(0.43);
  vec2 swing = vec2(sway.x * cos(a) - sway.y * sin(a), sway.z * cos(b) - sway.w * sin(b));
  float inTree = smoothstep(0.0, 0.06, crown);
  vec2 shift = inTree * leaf * uTrees * gust * (along * (0.26 * swing.x + 0.24 * crown) + (across * 0.16 + along * 0.1) * swing.y);
  vec2 own = noise2(p / 0.75), leaves = sin(TAU * (turns(0.9) + 2.0 * own)) * inTree * leaf * uTrees * gust;
  shift += 0.035 * leaves * crown;
  // Hulls ride with the water around them.
  shift += (1.0 - inTree) * uBoats * 0.38 * (across * swing.x + along * 0.6 * swing.y);

  // Standing crops: the wind rolls over the ears in waves that run ahead of each other, and the light runs with them.
  float crop = max(0.0, ground.z) * masks.b * (1.0 - inTree) * uCrops, roll = 0.0;
  if (crop > 0.003) {
    float ahead = dot(p, along), aside = dot(p, across);
    roll = 0.62 * sin(TAU * (ahead / 12.0 + 1.3 * noise2(p / 19.0).x - turns(0.4))) + 0.38 * sin(TAU * (ahead / 4.3 + aside / 15.0 + 1.5 * noise2(p / 6.0 + 5.1).y - turns(0.85)));
    crop *= min(1.4, 0.3 + 0.7 * wind) * (0.55 + 0.45 * gust);
    shift += crop * (along * (0.1 + 0.17 * roll) + across * 0.03 * leaves.x);
  }

  // Water: two copies of the ripples carried by the current take turns, each reset while the other shows.
  float still = 1.0 - clamp(length(ground.xy) * 1.6 - 0.3, 0.0, 1.0);
  vec2 current = mix(ground.xy * 0.75, along * 0.22, still);
  float span = uLoop / max(1.0, floor(uLoop / 2.6 + 0.5)), first = fract(uTime / span), second = fract(first + 0.5), share = abs(1.0 - 2.0 * first);
  vec2 n = vec2(0.0);
  if (wet > 0.003 && uWater > 0.0) {
    n = mix(ripple(p - current * span * (first - 0.5)), ripple(p - current * span * (second - 0.5) + 17.3), share) / sqrt(share * share + (1.0 - share) * (1.0 - share));
    shift += 0.17 * uWater * wet * n;
  }

  vec2 source = pictureUv(p - shift);
  vec3 unmoved = picture(uv), c = picture(source);
  if (wet > 0.003 && uWater > 0.0) {
    // A ripple never pulls the bank, a hull or a leaf into the water.
    c = mix(unmoved, c, max(1.0 - wet, smoothstep(0.5, 0.95, texture(uMasks, source).r)));
    float slope = dot(n, vec2(0.6, 0.8)), amount = wet * min(1.5, uWater) * (1.0 - 0.6 * uNight);
    c *= 1.0 + 0.2 * slope * amount;
    c += vec3(0.62, 0.74, 0.7) * 0.13 * amount * smoothstep(0.42, 0.95, n.x * 0.75 - n.y * 0.65);
    float bank = (1.0 - smoothstep(0.55, 0.93, textureLod(uMasks, uv, uBankLod).r)) * (1.0 - inTree);
    c = mix(c, vec3(0.8, 0.87, 0.83), 0.2 * amount * bank * smoothstep(0.0, 0.7, n.y + 0.2));
  }
  c *= 1.0 + 0.055 * (leaves.x + 0.5 * leaves.y) * smoothstep(0.05, 0.4, crown);

  c *= 1.0 + crop * vec3(0.15, 0.14, 0.08) * roll;

  if (uClouds > 0.0) {
    // The clouds of this loop fade into those of the next, one loop upwind.
    vec2 pace = uWind * 5.0 + along;
    float shade = mix(cloudAt(p - pace * uTime), cloudAt(p - pace * (uTime - uLoop)), uTime / uLoop);
    c *= 1.0 - vec3(0.27, 0.24, 0.18) * min(1.6, uClouds) * shade * (1.0 - 0.75 * uNight);
  }

  // Dusk warms, night drains and cools; the lamps give the picture its own colours back.
  float dusk = 4.0 * uNight * (1.0 - uNight), luma = dot(c, vec3(0.3, 0.59, 0.11));
  vec3 lit = c;
  c *= mix(vec3(1.0), vec3(1.05, 0.88, 0.74), 0.75 * dusk);
  c = mix(c, mix(vec3(luma), c, 0.5) * vec3(0.25, 0.34, 0.54) + vec3(0.004, 0.008, 0.02), uNight);
  if (uLamps > 0.0) {
    vec3 light = texture(uLight, gl_FragCoord.xy / uResolution).rgb * uLamps;
    float roof = smoothstep(0.1, 0.9, -ground.a);
    c += (lit * 1.25 + 0.035) * light * mix(1.0, 0.16, roof) * (1.0 - 0.45 * inTree);
  }
  // Under one step of the 8-bit output: no bands in the dark pools.
  c += (texture(uNoise, gl_FragCoord.xy / 256.0).b - 0.5) / 255.0;
  vec4 edge = vec4(p - uFrame.xy, uFrame.xy + uFrame.zw - p);
  vec4 fade = mix(vec4(1.0), clamp(edge / max(uFeather, vec4(1e-3)), 0.0, 1.0), step(1e-3, uFeather));
  outColor = vec4(c, fade.x * fade.y * fade.z * fade.w);
}`;

/** One instance per light: x, y, reach (m), strength, negative for a fire indoors | colour. */
export const LAMP_VS = `${HEAD}${VIEW}
layout(location = 0) in vec4 aLamp;
layout(location = 1) in vec3 aColour;
uniform float uTime, uLoop, uGain, uFire;
out vec2 vLocal;
flat out vec3 vColour;
flat out float vStrength;
float turns(float hz) { return max(1.0, floor(hz * uLoop + 0.5)) * uTime / uLoop; }
void main() {
  float own = fract(sin(dot(aLamp.xy, vec2(12.9898, 78.233))) * 43758.5453), reach = aLamp.z * 2.0;
  float flicker = 1.0 + 0.07 * sin(TAU * (turns(1.3) + own)) + 0.05 * sin(TAU * (turns(2.9) + own * 7.0)) + 0.04 * sin(TAU * (turns(0.4) + own * 3.0));
  vLocal = corner() * 2.0 - 1.0;
  // A fire (negative strength) burns by day too, and dances.
  if (aLamp.w < 0.0) flicker = 0.8 + 0.2 * sin(TAU * (turns(1.7) + own)) * sin(TAU * (turns(0.6) + own * 5.0)) + 0.14 * sin(TAU * (turns(4.1) + own * 9.0)) + 0.1 * sin(TAU * (turns(7.3) + own * 2.0));
  vColour = aColour;
  vStrength = abs(aLamp.w) * flicker * (aLamp.w < 0.0 ? uFire : uGain);
  gl_Position = place(aLamp.xy + vLocal * reach);
}`;
export const LAMP_FS = `${HEAD}
in vec2 vLocal;
flat in float vStrength;
flat in vec3 vColour;
out vec4 outColor;
void main() {
  float d = max(0.0, 1.0 - length(vLocal));
  outColor = vec4(vColour * vStrength * (0.95 * d * d + 0.9 * pow(d, 7.0)), 1.0);
}`;

/** One instance per puff: x, y, radius, opacity | seed. */
export const SMOKE_VS = `${HEAD}${VIEW}
layout(location = 0) in vec4 aPuff;
layout(location = 1) in float aSeed;
out vec2 vLocal;
flat out float vAlpha, vSeed;
void main() {
  vLocal = corner() * 2.0 - 1.0; vAlpha = aPuff.w; vSeed = aSeed;
  gl_Position = place(aPuff.xy + vLocal * aPuff.z * 1.35);
}`;
export const SMOKE_FS = `${HEAD}
in vec2 vLocal;
flat in float vAlpha, vSeed;
uniform sampler2D uNoise;
uniform float uSmoke, uNight;
out vec4 outColor;
void main() {
  float wisps = texture(uNoise, (vLocal * 1.6 + vSeed * 211.0) / 256.0 + vSeed).r * 0.6 + texture(uNoise, (vLocal * 3.6 + vSeed * 97.0) / 256.0).g * 0.4;
  float d = length(vLocal) + 0.55 * (wisps - 0.5), alpha = 0.5 * uSmoke * vAlpha * (1.0 - smoothstep(0.1, 0.95, d));
  outColor = vec4(mix(vec3(0.87, 0.86, 0.84), vec3(0.15, 0.18, 0.26), uNight), 1.0) * alpha;
}`;

/** One instance per bird: x, y, heading, half span | wing opening, species, height, bank. Drawn twice, the first time as its shadow. */
export const BIRD_VS = `${HEAD}${VIEW}
layout(location = 0) in vec4 aBird;
layout(location = 1) in vec4 aFlight;
uniform vec2 uCast;
uniform float uPixel;
out vec2 vLocal;
flat out float vOpen, vBlur, vBank, vHigh;
flat out int vKind;
void main() {
  vLocal = (corner() * 2.0 - 1.0) * 1.3; vOpen = aFlight.x; vKind = int(aFlight.y + 0.5); vHigh = aFlight.z; vBank = aFlight.w; vBlur = uPixel / aBird.w;
  vec2 u = vec2(cos(aBird.z), sin(aBird.z));
  gl_Position = place(aBird.xy + uCast * aFlight.z + (u * vLocal.x + vec2(-u.y, u.x) * vLocal.y) * aBird.w);
}`;
/** The species of motion.ts, in units of the half span, x forward. SHAPE: chord at the shoulder, sweep of the tip, bend of the wrist,
 * bluntness of the tip. BODY: half length, half width, head's reach, tail's reach. TAIL: half width at its end, fork. */
export const BIRD_FS = `${HEAD}
in vec2 vLocal;
flat in float vOpen, vBlur, vBank, vHigh;
flat in int vKind;
uniform vec4 uInk;
uniform float uShadow;
out vec4 outColor;
const vec4 SHAPE[7] = vec4[7](vec4(0.26, 0.62, 0.20, 0.10), vec4(0.40, 0.42, 0.20, 0.25), vec4(0.42, 0.26, 0.13, 0.55), vec4(0.27, 0.40, 0.24, 0.12), vec4(0.30, 0.36, 0.15, 0.20), vec4(0.44, 0.16, 0.12, 0.70), vec4(0.36, 0.14, 0.09, 0.72));
const vec4 BODY[7] = vec4[7](vec4(0.38, 0.105, 0.42, 0.72), vec4(0.40, 0.16, 0.46, 0.68), vec4(0.38, 0.135, 0.46, 0.64), vec4(0.33, 0.085, 0.42, 0.46), vec4(0.44, 0.13, 0.74, 0.50), vec4(0.34, 0.115, 0.36, 0.52), vec4(0.30, 0.085, 0.62, 0.42));
const vec2 TAIL[7] = vec2[7](vec2(0.17, 0.75), vec2(0.22, -0.2), vec2(0.19, -0.25), vec2(0.11, 0.0), vec2(0.09, 0.0), vec2(0.29, -0.25), vec2(0.08, 0.0));
const vec3 WING[7] = vec3[7](vec3(0.10, 0.12, 0.17), vec3(0.47, 0.50, 0.55), vec3(0.09, 0.09, 0.10), vec3(0.66, 0.69, 0.72), vec3(0.36, 0.31, 0.25), vec3(0.34, 0.25, 0.17), vec3(0.84, 0.83, 0.79));
const vec3 TIP[7] = vec3[7](vec3(0.07, 0.07, 0.09), vec3(0.25, 0.27, 0.31), vec3(0.05, 0.05, 0.06), vec3(0.13, 0.13, 0.14), vec3(0.24, 0.21, 0.18), vec3(0.16, 0.12, 0.09), vec3(0.08, 0.08, 0.09));
const vec3 BACK[7] = vec3[7](vec3(0.09, 0.11, 0.18), vec3(0.40, 0.44, 0.50), vec3(0.08, 0.08, 0.09), vec3(0.88, 0.88, 0.86), vec3(0.42, 0.35, 0.27), vec3(0.30, 0.22, 0.15), vec3(0.88, 0.87, 0.83));
float under(float edge, float at, float soft) { return 1.0 - smoothstep(edge - soft, edge + soft, at); }
void main() {
  vec4 shape = SHAPE[vKind], body = BODY[vKind];
  vec2 tail = TAIL[vKind];
  float soft = 0.7 * vBlur + 0.02 + uShadow * 0.011 * vHigh, x = vLocal.x;
  // The wing on the inside of the turn drops away: it looks shorter.
  float open = vOpen * (1.0 - 0.16 * max(0.0, vBank * sign(vLocal.y))), y = abs(vLocal.y) / open;
  float lead = 0.12 + shape.z * sin(min(1.0, y / 0.9) * 2.6) - shape.y * y * y * y;
  float chord = shape.x * (1.0 - 0.42 * y) * sqrt(max(0.0, 1.0 - pow(y, mix(2.5, 9.0, shape.w))));
  float wing = under(lead, x, soft) * (1.0 - under(lead - chord, x, soft)) * under(1.0, y, soft);
  float s = clamp(-x / body.w, 0.0, 1.0), fan = mix(0.6 * body.y, tail.x, s);
  float end = body.w * (1.0 - tail.y * 0.45 * (1.0 - abs(vLocal.y) / tail.x));
  float tails = under(fan, abs(vLocal.y), soft) * step(x, 0.0) * under(end, -x, soft);
  float trunk = under(1.0, length(vec2((x - 0.02) / body.x, vLocal.y / body.y)), soft / body.y);
  // The neck narrows to a round head, and a short bill leads it.
  float head = 0.62 * body.y, ahead = body.z - head;
  float neck = under(mix(0.8 * body.y, 0.45 * body.y, clamp(x / ahead, 0.0, 1.0)), abs(vLocal.y), soft) * step(0.0, x) * under(ahead, x, soft);
  neck = max(neck, under(1.0, length(vec2((x - ahead) / (1.25 * head), vLocal.y / head)), soft / head));
  neck = max(neck, under(0.3 * head * (1.0 - (x - ahead) / (2.4 * head)), abs(vLocal.y), 0.6 * soft) * step(ahead, x) * under(ahead + 2.2 * head, x, soft));
  float torso = max(trunk, neck), cover = max(max(wing, tails), torso);
  if (uShadow > 0.5) { outColor = vec4(uInk.rgb, 1.0) * uInk.a * cover * (1.0 - 0.018 * vHigh); return; }
  // Flight feathers darken the rear edge and the tip; the light from the upper left picks one wing out as the bird turns.
  float rear = smoothstep(0.35, 0.95, (lead - x) / max(chord, 0.02));
  vec3 c = mix(WING[vKind], TIP[vKind], max(smoothstep(0.62, 0.9, y), 0.6 * rear));
  c = mix(c, mix(BACK[vKind], TIP[vKind], 0.5), (1.0 - wing) * tails);
  c = mix(c, BACK[vKind], torso);
  c *= 1.0 + 0.13 * vBank * sign(vLocal.y) * wing + 0.08 * torso;
  outColor = vec4(c * uInk.rgb, 1.0) * uInk.a * cover;
}`;

export const GRID_VS = `${HEAD}${VIEW}
uniform vec4 uFrame;
out vec2 vWorld;
void main() { vWorld = uFrame.xy + corner() * uFrame.zw; gl_Position = place(vWorld); }`;
/** The tactical grid: its first square stands in the upper left corner, as in the files of the virtual tabletops; flat-top hexagons are measured
 * face to face. A hair of the opposite tone runs along each line, which so shows on a dark roof as on pale sand. */
export const GRID_FS = `${HEAD}
in vec2 vWorld;
uniform vec4 uFrame, uInk;
uniform float uCell, uPixel, uHex, uHalf, uNight;
out vec4 outColor;
void main() {
  vec2 p = vWorld - uFrame.xy;
  float d;
  if (uHex > 0.5) {
    vec2 step2 = vec2(1.7320508, 1.0) * uCell;
    vec2 a = mod(p, step2) - 0.5 * step2, b = mod(p - 0.5 * step2, step2) - 0.5 * step2;
    vec2 q = abs(dot(a, a) < dot(b, b) ? a : b);
    d = 0.5 * uCell - max(q.y, q.y * 0.5 + q.x * 0.8660254);
  } else {
    vec2 q = abs(fract(p / uCell + 0.5) - 0.5) * uCell;
    d = min(q.x, q.y);
  }
  float line = uInk.a * clamp((uHalf - d) / uPixel + 0.5, 0.0, 1.0), halo = 0.25 * (1.0 - 0.6 * uNight) * uInk.a * clamp((uHalf - d) / uPixel + 1.5, 0.0, 1.0) * (1.0 - line);
  outColor = vec4(uInk.rgb * line + vec3(step(dot(uInk.rgb, vec3(0.3, 0.59, 0.11)), 0.5)) * halo, line + halo);
}`;
