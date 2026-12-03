/**
 * GLSL sources of the WebGL2 vector rasterizer, one program per kind of draw (program.ts links them, replay.ts uses them).
 * One cohesive unit of shader text: the shared vertex helpers, fan (stencil winding), solid (fill triangles), cover (paint), stroke (segment,
 * disc and join instances), sprite (instanced images), clear and baked (a baked band texture of the live overlay).
 */
import { CONTOUR_THIN_OPACITY } from './contract';

const COMMON_VS = `
precision highp float;
uniform vec2 uViewport;
uniform mat3 uMatrix, uInverse;
vec2 device(vec2 p) { return (uMatrix * vec3(p, 1.0)).xy; }
vec4 position(vec2 p) { return vec4(p / uViewport * vec2(2.0, -2.0) + vec2(-1.0, 1.0), 0.0, 1.0); }
vec2 corner(int i) { return vec2(float(i & 1), float(i >> 1)); }
`;
const FAN_VS = `#version 300 es
${COMMON_VS}
layout(location=0) in vec2 aPoint;
void main() { gl_Position = position(device(aPoint)); }
`;
// Solid fills (tessellate.ts fillMesh): path triangles painted directly; vUser is the path point itself.
const SOLID_VS = `#version 300 es
${COMMON_VS}
layout(location=0) in vec2 aPoint;
out vec2 vUser, vDevice;
void main() { vUser = aPoint; vDevice = device(aPoint); gl_Position = position(vDevice); }
`;
const EMPTY_FS = `#version 300 es
precision highp float;
out vec4 outColor;
void main() { outColor = vec4(0.0); }
`;
const INK_FS = `#version 300 es
precision highp float;
uniform vec4 uInk;
out vec4 outColor;
void main() { outColor = uInk; }
`;
const COVER_VS = `#version 300 es
${COMMON_VS}
uniform vec4 uBox;
uniform vec4 uRect;
uniform int uRectMode;
out vec2 vUser, vDevice;
void main() {
  vec2 p = uRectMode == 0 ? mix(uBox.xy, uBox.zw, corner(gl_VertexID)) : device(uRect.xy + corner(gl_VertexID) * uRect.zw);
  vDevice = p; vUser = (uInverse * vec3(p, 1.0)).xy;
  gl_Position = position(p);
}
`;
const PAINT_FS = `
uniform int uPattern;
uniform sampler2D uImage;
uniform mat3 uPatternInverse;
uniform vec2 uImageSize;
uniform ivec2 uRepeat;
uniform vec4 uColor;
uniform float uAlpha;
// Stripes (uPattern 2, replay.ts stripe): across = dot(uStripe.xy, device pixel) + uStripe.w in user units, lines where
// across is a multiple of the period uStripe.z; uStripeLine = half line width, pixel footprint (user units).
uniform vec4 uStripe;
uniform vec2 uStripeLine;
uniform vec2 uViewport;
in vec2 vUser, vDevice;
// Share of the pixel footprint covered by a line at distance d (box filter): sub-pixel lines fade by their width,
// as Canvas hairlines do.
float lineCover(float d) {
  float h = uStripeLine.x, f = uStripeLine.y * .5;
  return max(0.0, min(d + f, h) - max(d - f, -h)) / uStripeLine.y;
}
vec4 paint() {
  if (uPattern == 0) return vec4(uColor.rgb * uColor.a, uColor.a) * uAlpha;
  if (uPattern == 2) {
    float q = mod(dot(uStripe.xy, vDevice) + uStripe.w, uStripe.z), d = min(q, uStripe.z - q);
    return vec4(uColor.rgb * uColor.a, uColor.a) * (uAlpha * min(1.0, lineCover(d) + lineCover(uStripe.z - d)));
  }
  vec2 uv = (uPatternInverse * vec3(vUser, 1.0)).xy / uImageSize;
  // Gradients of the unwrapped coordinates: the mip level stays continuous across the fract() seam.
  vec2 gx = dFdx(uv), gy = dFdy(uv);
  if ((uRepeat.x == 0 && (uv.x < 0.0 || uv.x >= 1.0)) || (uRepeat.y == 0 && (uv.y < 0.0 || uv.y >= 1.0))) return vec4(0.0);
  if (uRepeat.x != 0) uv.x = fract(uv.x);
  if (uRepeat.y != 0) uv.y = fract(uv.y);
  return textureGrad(uImage, uv, gx, gy) * uAlpha;
}
`;
const COVER_FS = `#version 300 es
precision highp float;
${PAINT_FS}
out vec4 outColor;
void main() { outColor = paint(); }
`;

// Segment, disc and wedge instances share a program and one arena buffer layout.
const STROKE_VS = `#version 300 es
${COMMON_VS}
layout(location=0) in vec4 aData;
layout(location=1) in vec4 aMore;
uniform int uKind, uCap, uDashCount;
uniform float uWidth, uMiterLimit;
out vec2 vUser, vLocal, vDevice;
flat out float vLength, vUnits, vAlong;
flat out int vFlags, vKind;
void main() {
  float r = uWidth * .5;
  vec2 p;
  vKind = uKind; vFlags = 0; vLength = 0.0; vUnits = 1.0; vAlong = 0.0; vLocal = vec2(0.0);
  if (uKind == 3) {
    vec2 side = corner(gl_VertexID);
    vec2 metric = mix(aMore.xy, aMore.zw, side.x);
    vec2 normal = mat2(uMatrix) * metric / max(length(uMatrix[0].xy), 1e-9);
    vLocal.y = (2.0 * side.y - 1.0) * (r + 0.5);
    p = device(mix(aData.xy, aData.zw, side.x)) + normal * vLocal.y;
  } else if (uKind == 0 || uKind == 4) {
    vec2 a = device(aData.xy), b = device(aData.zw), d = b - a;
    float len = length(d);
    vec2 t = len > 1e-12 ? d / len : vec2(1.0, 0.0), n = vec2(-t.y, t.x);
    vFlags = int(aMore.y); vAlong = aMore.x; vLength = len;
    vUnits = len > 1e-12 ? length(aData.zw - aData.xy) / len : 1.0;
    float left = uCap != 0 && ((vFlags & 1) != 0 || uDashCount > 0) ? r : 0.0;
    float right = uCap != 0 && ((vFlags & 2) != 0 || uDashCount > 0) ? r : 0.0;
    float reach = r + (uKind == 4 ? 0.5 : 0.0);
    vLocal = vec2(mix(-left, len + right, corner(gl_VertexID).x), mix(-reach, reach, corner(gl_VertexID).y));
    p = a + t * vLocal.x + n * vLocal.y;
  } else if (uKind == 1) {
    vAlong = aData.z; vFlags = int(aData.w);
    vLocal = (corner(gl_VertexID) * 2.0 - 1.0) * r;
    p = device(aData.xy) + vLocal;
  } else {
    vec2 a = device(aData.xy), b = device(aData.zw), c = device(aMore.xy);
    vec2 u = normalize(b - a), v = normalize(c - b);
    float turn = u.x * v.y - u.y * v.x, side = turn > 0.0 ? -1.0 : 1.0;
    vec2 n1 = vec2(-u.y, u.x) * side, n2 = vec2(-v.y, v.x) * side;
    float den = 1.0 + dot(n1, n2);
    vec2 m = (n1 + n2) / max(den, 1e-12);
    bool miter = aMore.w > 1.5 && den > 1e-8 && length(m) <= uMiterLimit;
    int k = gl_VertexID;
    vec2 offset = vec2(0.0);
    if (miter) {
      if (k == 1) offset = n1;
      if (k == 2 || k == 4) offset = m;
      if (k == 5) offset = n2;
    } else {
      if (k == 1) offset = n1;
      if (k == 2) offset = n2;
    }
    p = b + offset * r; vAlong = aMore.z;
  }
  vDevice = p; vUser = (uInverse * vec3(p, 1.0)).xy;
  gl_Position = position(p);
}
`;
const STROKE_FS = `#version 300 es
precision highp float;
precision highp int;
${PAINT_FS}
in vec2 vLocal;
flat in float vLength, vUnits, vAlong;
flat in int vFlags, vKind;
uniform float uWidth, uDash[16], uDashTotal, uDashOffset;
uniform int uDashCount, uCap;
out vec4 outColor;
bool dashOn(float along, bool interior) {
  if (uDashCount == 0 || uDashTotal <= 0.0) return true;
  float q = mod(along + uDashOffset, uDashTotal), edge = 0.0;
  for (int i = 0; i < 16; i++) {
    if (i >= uDashCount) break;
    float end = edge + uDash[i];
    if (q < end) return (i & 1) == 0 && (!interior || q > edge);
    edge = end;
  }
  return false;
}
bool interval(float lo, float hi, bool capStart, bool capEnd, float along, float across, float units) {
  float d = max(lo - along, along - hi) / max(units, 1e-12);
  if (d <= 0.0) return true;
  if (uCap == 0 || (along < lo ? !capStart : !capEnd)) return false;
  float r = uWidth * .5;
  return uCap == 1 ? d * d + across * across <= r * r : d <= r;
}
bool segment(float s, float across) {
  float a = vAlong, b = a + vLength * vUnits, along = a + s * vUnits;
  if ((vFlags & 8) != 0) return dashOn(a, false);
  if (uDashCount == 0 || uDashTotal <= 0.0) return interval(a, b, (vFlags & 1) != 0, (vFlags & 2) != 0, along, across, vUnits);
  // Intersect painted intervals with this segment before capping them. This prevents
  // a dash beyond an open subpath endpoint from bleeding back into the stroke.
  float cycle = floor((clamp(along, a, b) + uDashOffset) / uDashTotal) * uDashTotal - uDashOffset;
  for (int k = -1; k <= 1; k++) {
    float edge = cycle + float(k) * uDashTotal;
    for (int i = 0; i < 16; i++) {
      if (i >= uDashCount) break;
      float end = edge + uDash[i];
      if ((i & 1) == 0) {
        float lo = max(a, edge), hi = min(b, end);
        bool left = edge >= a || (vFlags & 1) != 0, right = end <= b || (vFlags & 2) != 0;
        if (hi >= lo && (hi > lo || end == edge) && interval(lo, hi, left, right, along, across, vUnits)) return true;
      }
      edge = end;
    }
  }
  return false;
}
void main() {
  float r = uWidth * .5;
  vec4 color = paint(); // derivatives need uniform control flow: sample before discarding
  if (vKind == 3) {
    float d = abs(vLocal.y);
    float coverage = clamp(0.5 + r - d, 0.0, 1.0) - clamp(0.5 - r - d, 0.0, 1.0);
    outColor = color * coverage;
    return;
  }
  if (vKind == 0) {
    if (!segment(vLocal.x, abs(vLocal.y))) discard;
  } else {
    if (vKind == 1 && dot(vLocal, vLocal) > r * r) discard;
    if (!dashOn(vAlong, (vFlags & 8) == 0)) discard;
  }
  outColor = color;
}
`;
// The common undashed ink has no texture coordinates, inverse transform, stripe footprint or sixteen-entry dash loop.
const undashedStroke = (ink: boolean) => `#version 300 es
precision highp float;
precision highp int;
${ink ? 'uniform vec4 uInk;' : PAINT_FS}
uniform float uWidth;
uniform int uCap;
in vec2 vLocal;
flat in float vLength;
flat in int vKind, vFlags;
out vec4 outColor;
void main() {
  float r = 0.5 * uWidth;
  vec4 pigment = ${ink ? 'uInk' : 'paint()'};
  if (vKind == 3 || vKind == 4) {
    float d = abs(vLocal.y);
    outColor = pigment * (clamp(0.5 + r - d, 0.0, 1.0) - clamp(0.5 - r - d, 0.0, 1.0));
    return;
  }
  if (vKind == 1 && dot(vLocal, vLocal) > r*r) discard;
  if (vKind == 0 && uCap == 1 && (vFlags & 8) == 0) {
    float cap = max(-vLocal.x, vLocal.x - vLength);
    if (cap > 0.0 && cap*cap + vLocal.y*vLocal.y > r*r) discard;
  }
  outColor = pigment;
}
`;
const SPRITE_VS = `#version 300 es
${COMMON_VS}
layout(location=0) in vec4 aSource;
layout(location=1) in vec4 aDest;
layout(location=2) in vec4 aLinear;
layout(location=3) in vec3 aTail;
uniform mat3 uPost;
uniform int uFull;
uniform vec2 uImageSize;
out vec2 vUV, vDestination;
flat out float vAlpha;
void main() {
  mat3 m = uPost * mat3(aLinear.xy, 0.0, aLinear.zw, 0.0, aTail.xy, 1.0);
  vec2 q = corner(gl_VertexID), p;
  if (uFull != 0) {
    p = q * uViewport;
    float d = determinant(m);
    q = abs(d) > 1e-20 ? ((inverse(m) * vec3(p, 1.0)).xy - aDest.xy) / aDest.zw : vec2(-1.0);
  } else p = (m * vec3(aDest.xy + q * aDest.zw, 1.0)).xy;
  vDestination = q; vUV = (aSource.xy + q * aSource.zw) / uImageSize;
  vAlpha = aTail.z; gl_Position = position(p);
}
`;
const SPRITE_SAMPLE = `
precision highp float;
uniform sampler2D uImage;
in vec2 vUV, vDestination;
flat in float vAlpha;
out vec4 outColor;
bool insideSprite() {
  return all(greaterThanEqual(vDestination, vec2(0.0))) && all(lessThanEqual(vDestination, vec2(1.0))) && all(greaterThanEqual(vUV, vec2(0.0))) && all(lessThanEqual(vUV, vec2(1.0)));
}
`;
const SPRITE_FS = `#version 300 es
${SPRITE_SAMPLE}
void main() {
  outColor = insideSprite() ? texture(uImage, vUV) * vAlpha : vec4(0.0);
}
`;
// The ground declares the land filter alongside the woodland shader. Use the same
// function and hash on both sides of a punched edge. The sprite's UV is world / mapWidth.
const LAND_FS = `#version 300 es
precision highp int;
${SPRITE_SAMPLE}
const float uMapW = 1.;
uniform float uMaxH;
uniform sampler2D uHeight;
uniform vec4 uLandTint;uniform vec4 uLandSnow;
float landSnowHash(ivec2 p,uint salt){uvec2 q=uvec2(p);uint h=(q.x*374761393u)^(q.y*668265263u)^salt;h=(h^(h>>13u))*1274126177u;h^=h>>16u;return float(h>>8u)/16777216.;}
float landSnowOctave(vec2 q,uint salt){
  vec2 i=floor(q),u=q-i;u=u*u*(3.-2.*u);ivec2 c=ivec2(i);
  return mix(mix(landSnowHash(c,salt),landSnowHash(c+ivec2(1,0),salt),u.x),mix(landSnowHash(c+ivec2(0,1),salt),landSnowHash(c+ivec2(1,1),salt),u.x),u.y);
}
// Smooth ramp from a to b, also downwards (a > b).
float landRamp(float a,float b,float x){float t=clamp((x-a)/(b-a),0.,1.);return t*t*(3.-2.*t);}
// The summer sheet of the lit land at the date of the map, as the overlay's canvas copy lays it (v1Landscape.ts
// seasonLand): the tint of the open ground, then the snow of the altitude h, ragged near its line.
vec3 landSeason(vec3 lit,vec2 world,float h){
  vec2 g=(world/uMapW*512.-.5)/14.;
  float ragged=min(max(0.,max(h,0.)+260.*(.65*landSnowOctave(g,0x2f6b1d35u)+.35*landSnowOctave(g*3.1,0x7c15a4e9u)-.5)),max(uMaxH,1.));
  float lapse=.0065*ragged;
  float supply=landRamp(.12,.7,uLandSnow.w/max(120.,uLandSnow.z-20.*lapse));
  float cover=max(uLandTint.a,landRamp(.405,.465,max(landRamp(2.,-5.,uLandSnow.x-lapse),landRamp(2.5,-2.5,uLandSnow.y-lapse))*supply));
  // .86: LAND_SNOW_ALPHA (seasonPalette.ts).
  return mix(lit*uLandTint.rgb,vec3(246.,247.,243.)/255.,.86*cover);
}
void main() {
  vec4 land = texture(uImage, vUV);
  vec2 height = textureLod(uHeight, vUV, 0.).rg;
  float h = dot(height, vec2(256., 1.) / 257.) * uMaxH;
  vec3 rgb = landSeason(land.rgb / max(land.a, 1e-3), vUV, h);
  outColor = insideSprite() ? vec4(rgb, 1.) * (land.a * vAlpha) : vec4(0.);
}
`;
const PEN_FS = `#version 300 es
${SPRITE_SAMPLE}
uniform vec4 uInk, uWash;
void main() {
  vec2 coverage = insideSprite() ? texture(uImage, vUV).rg : vec2(0.0);
  vec2 weight = coverage * vec2(uInk.a, uWash.a) * vAlpha;
  outColor = vec4(uInk.rgb * weight.x + uWash.rgb * weight.y, weight.x + weight.y);
}
`;
const CONTOUR_FS = `#version 300 es
${SPRITE_SAMPLE}
uniform vec4 uContourTint;
void main() {
  vec2 coverage = insideSprite() ? texture(uImage, vUV).rg : vec2(0.0);
  float thin = coverage.r * uContourTint.a * ${CONTOUR_THIN_OPACITY};
  float index = coverage.g * uContourTint.a;
  float alpha = (index + thin * (1.0 - index)) * vAlpha;
  outColor = vec4(uContourTint.rgb * alpha, alpha);
}
`;
export type ProgramKind = 'fan' | 'solid' | 'inkFill' | 'cover' | 'stroke' | 'inkStroke' | 'undashedStroke' | 'sprite' | 'pen' | 'land' | 'contour' | 'clear';
export const SHADERS: Record<ProgramKind, readonly [string, string]> = {
  fan: [FAN_VS, EMPTY_FS],
  solid: [SOLID_VS, COVER_FS],
  inkFill: [FAN_VS, INK_FS],
  cover: [COVER_VS, COVER_FS],
  stroke: [STROKE_VS, STROKE_FS],
  inkStroke: [STROKE_VS, undashedStroke(true)],
  undashedStroke: [STROKE_VS, undashedStroke(false)],
  sprite: [SPRITE_VS, SPRITE_FS],
  pen: [SPRITE_VS, PEN_FS],
  land: [SPRITE_VS, LAND_FS],
  contour: [SPRITE_VS, CONTOUR_FS],
  clear: [COVER_VS, EMPTY_FS],
};
