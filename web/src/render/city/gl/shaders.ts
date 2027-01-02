import { FORECOURT_GLSL, GRAIN_HASH_GLSL, WEAR_NOISE_GLSL } from '../../forecourt';
import { COVER_GRAINS } from '../../buildingMaterials';
import { STREET_PAVING_GLSL } from './streetPavingGlsl';

/**
 * GLSL of the GPU town: fills and outlines of the plan and building meshes (per-feature colour tables, parchment
 * hatching, roof grain marks, ruins), paved squares, stroke instances (streets, walls, enclosures) in four variants,
 * textured fills, tower discs, and the drawn water into the stencil. One cohesive unit: the sources and nothing else.
 * Compiled by renderer.ts.
 */

/** The texel of feature `f` in a feature table (packs.ts tableLayout, tableTexel): rows of 4,096 texels, or 2,048 where
 * the context's MAX_TEXTURE_SIZE is smaller. The width is read from the table itself, so the shader always addresses
 * the rows the upload wrote. */
const TABLE_TEXEL = `ivec2 tableTexel(highp sampler2D table, int f) {
  int shift = textureSize(table, 0).x == 4096 ? 12 : 11;
  return ivec2(f & ((1 << shift) - 1), f >> shift);
}`;

export const FILL_VS = `#version 300 es
layout(location = 0) in vec2 aPos;
layout(location = 1) in uint aFeature;
uniform vec4 uView;
uniform highp sampler2D uColors;
uniform vec4 uTint;
// A roof face carries its grain family, snow depth and slope. Texture coordinates remain fixed as the camera moves.
uniform int uRoofGrain, uRims, uGrainMarks;
uniform highp sampler2D uGrainTab, uRimTab, uGrainLay;
uniform float uGrainStrength;
uniform vec2 uOrigin, uGrainShift, uSnowShift;
uniform float uGrainTile;
out vec4 vColor;
out vec2 vPos;
out vec3 vMark;
flat out float vFamily;
flat out float vSnowUnder;
${TABLE_TEXEL}
void main() {
  vPos = aPos;
  vMark = vec3(0.0);
  vFamily = 0.0;
  vSnowUnder = -1.0;
  int f = int(aFeature);
  ivec2 q = tableTexel(uColors, f);
  vColor = texelFetch(uColors, q, 0);
  bool shown = vColor.a > 0.0;
  if (uRoofGrain == 1 && shown) {
    vec4 g = floor(texelFetch(uGrainTab, q, 0) * 255.0 + 0.5);
    int flags = int(g.a);
    if (uRims == 1 && (flags & 2) != 0) vColor = vec4(texelFetch(uRimTab, q, 0).rgb, 1.0);
    else if (uGrainMarks == 1 && (g.r > 0.0 || g.b > 0.0)) {
      bool snow = g.b > 0.0;
      float strength = uGrainStrength;
      float opacity = strength * (snow ? g.b : g.g) / 255.0;
      if (snow ? strength > 0.03 : opacity > 0.03) {
        vec4 l = floor(texelFetch(uGrainLay, q, 0) * 255.0 + 0.5);
        float dir = (l.r * 256.0 + l.g) / 65535.0 * 6.2831853, age = (l.b * 256.0 + l.a) / 65535.0;
        vec2 shift = snow ? uSnowShift : uGrainShift;
        vec2 d = aPos + uOrigin - age * shift, k = vec2(sin(dir), cos(dir));
        vMark = vec3(vec2(k.x * d.x - k.y * d.y, k.y * d.x + k.x * d.y) / uGrainTile, opacity);
        vFamily = snow ? ${COVER_GRAINS.length + 1}.0 + float(flags & 1) : g.r;
        if (snow) vSnowUnder = strength < 0.97 ? 1.0 - strength : 0.0;
      }
    }
  }
  // A tint (painted building shadows) replaces the colour of every feature drawn.
  if (uTint.a > 0.0) vColor = uTint;
  gl_Position = shown ? vec4(aPos * uView.xy + uView.zw, 0.0, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;
export const FILL_FS = `#version 300 es
precision highp float;
in vec4 vColor;
in vec2 vPos;
in vec3 vMark;
flat in float vFamily;
flat in float vSnowUnder;
// The grain tiles (buildingMaterials coverGrainTiles: a layer per COVER_GRAINS family, its halved copies as mips,
// premultiplied), sampled at the Canvas town's level: the marks over the pan colour as its pattern fill at the strength.
uniform highp sampler2DArray uCoverGrain;
uniform float uGrainLevel;
uniform float uRuinSpacing;
// Parchment hatching (live look): lines along x + y = const every uHatch.x metres, uHatch.y metres wide, uHatch.z
// metres per device pixel for the edge; the table alpha (hatch strength per feature) times uHatch.w.
uniform vec4 uHatch;
uniform vec3 uHatchColor;
uniform float uLineAlpha;
out vec4 outColor;
void main() {
  if (uHatch.x > 0.0) {
    float d = abs(fract((vPos.x + vPos.y) / uHatch.x + 0.5) - 0.5) * uHatch.x * 0.70710678;
    float a = vColor.a * uHatch.w * clamp((0.5 * uHatch.y - d) / uHatch.z + 0.5, 0.0, 1.0);
    if (a <= 0.0) discard;
    outColor = vec4(uHatchColor * a, a);
    return;
  }
  // uLineAlpha (live look, outline passes): the coverage of the Canvas sub-pixel stroke over a 1-pixel GL line.
  float lineAlpha = uLineAlpha > 0.0 ? uLineAlpha : 1.0;
  vec3 color = vColor.rgb;
  if (vFamily > 0.0) {
    vec4 t = textureLod(uCoverGrain, vec3(vMark.xy, vFamily - 1.0), uGrainLevel);
    float opacity = vMark.z * t.a;
    if (vSnowUnder >= 0.0) {
      outColor = vec4(color, 1.0) * (vSnowUnder * (1.0 - opacity)) + vMark.z * t;
      return;
    }
    color = color * (1.0 - opacity) + vMark.z * t.rgb;
  }
  if (uRuinSpacing > 0.0) {
    float stripe = abs(fract((vPos.x - vPos.y) / uRuinSpacing + 0.5) - 0.5);
    float hatch = 1.0 - smoothstep(0.04, 0.13, stripe);
    color = mix(color, vec3(0.275, 0.231, 0.176), hatch);
  }
  float alpha = vColor.a * lineAlpha;
  outColor = vec4(color * alpha, alpha);
}`;
/** Paved squares (render background, below 0.3 m/px): a second pass over the plan mesh in
 * which only the features whose alpha byte is 253 (PAVED_ALPHA in planPath.ts) survive the
 * vertex stage, so the sett pattern costs fragments on the squares alone. Rows of setts in
 * origin-relative metres, joints once a sett spans ~3 px, per-sett variation, broad wear. */
export const PAVED_VS = `#version 300 es
layout(location = 0) in vec2 aPos;
layout(location = 1) in uint aFeature;
uniform vec4 uView;
uniform highp sampler2D uColors;
out vec3 vColor; out vec2 vPos;
flat out float vCourt;
${TABLE_TEXEL}
void main() {
  int f = int(aFeature);
  vec4 c = texelFetch(uColors, tableTexel(uColors, f), 0);
  vColor = c.rgb; vPos = aPos;
  bool paved = abs(c.a * 255.0 - 253.0) < 0.5;
  // A transparent fill tagged by the plan table. It contributes nothing
  // to the flat pass and only the yard triangles enter this shader.
  vCourt = c.a == 0. && c.g == 0. ? floor(c.r * 255. + .5) : 0.;
  paved = paved || vCourt == 1. || vCourt == 2.;
  gl_Position = paved ? vec4(aPos * uView.xy + uView.zw, 0.0, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;
export const PAVED_FS = `#version 300 es
precision highp float;
in vec3 vColor; in vec2 vPos;
uniform float uMpp;
out vec4 outColor;
flat in float vCourt;
${GRAIN_HASH_GLSL + WEAR_NOISE_GLSL + FORECOURT_GLSL}
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
void main() {
  if (vCourt > 0.) {
    // Smoothly dissolve into the unpaved ground before the drape LOD changes.
    float opacity = .94 * (1. - smoothstep(.10,.30,uMpp));
    vec3 surface = forecourt(vPos, vCourt == 2.);
    vec3 tint = vColor.b > .5 ? vec3(.23,.29,.43) : vec3(1.);
    outColor = opacity * vec4(tint * pow(max(surface,vec3(0.)),vec3(1./2.2)),1.);
    return;
  }
  vec2 g = vPos / vec2(0.9, 0.6); g.x += 0.5 * floor(g.y);
  vec2 fr = fract(g);
  float shown = smoothstep(2.0, 4.5, 0.6 / uMpp), sett = 0.0;
  if (shown > 0.0) {
    float joint = min(min(fr.x, 1.0 - fr.x) * 0.9, min(fr.y, 1.0 - fr.y) * 0.6) / uMpp;
    sett = shown * (0.09 * (1.0 - smoothstep(0.25, 1.0, joint)) - 0.1 * (hash(floor(g)) - 0.5));
  }
  // Broad wear: two crossed warped waves over ~10 m (worn paths, repairs), no texture fetch.
  float wear = 0.5 * sin(vPos.x * 0.61 + 1.7 * sin(vPos.y * 0.37)) * sin(vPos.y * 0.53 + 1.3 * sin(vPos.x * 0.29));
  outColor = vec4(vColor * (1.0 - sett + 0.08 * wear), 1.0);
}`;
/** Segment instance → quad around the capsule; meta bits: 0-3 rank, 4 crossing,
 * 5/6 butt start/end, 7 boardwalk, 8 solid edge (bridges, quays). */
export const STROKE_VS = `#version 300 es
layout(location = 0) in vec4 aSeg;
layout(location = 1) in vec3 aShape;
layout(location = 2) in uvec2 aIds;
layout(location = 3) in float aEndWidth;
uniform vec4 uView;
uniform int uBedLayers[10];
uniform vec4 uRegional;
uniform vec4 uRankAlpha;
uniform float uMpp, uDevPx, uEdgePx, uInnerScale, uMinPxScale;
uniform int uPass, uMaxRank, uCrossings, uTownStreet, uStreetDetail;
uniform vec4 uOverride;
uniform highp sampler2D uColors, uEdgeStyle;
uniform float uOutlineWidth;
uniform vec2 uFeatureDash;
uniform int uOutlineStyle;
#if VARIANT == 3
uniform highp sampler2D uMats;
flat out vec2 vMat;
#endif
out vec2 vRoadWorld;
out vec4 vColor; out vec2 vLocal; out float vAlong;
flat out float vLen; flat out vec2 vHalf; flat out uint vMeta, vEnds;
flat out vec2 vDash;
${TABLE_TEXEL}
void main() {
  uint meta = aIds.y;
  if (uTownStreet >= 3 && (meta & 8192u) != 0u) meta = (meta & 4279238655u) | (uint(uBedLayers[int((meta >> 20u) & 15u)]) << 20u);
  int f = int(aIds.x), rank = int(meta & 15u);
  vColor = uOverride.a > 0.0 ? uOverride : texelFetch(uColors, tableTexel(uColors, f), 0);
  vDash = (meta & 131072u) != 0u ? uFeatureDash * uMpp : vec2(0.0);
  bool regional = (meta & 524288u) != 0u && uTownStreet > 0;
  bool trackApproach = regional && (meta & 16384u) != 0u;
  bool approach = regional && !trackApproach && (uTownStreet == 1 || uTownStreet == 2);
  bool crossing = (meta & 16u) != 0u;
  if (uTownStreet > 0 && !crossing && rank >= 2) vColor.a *= trackApproach ? uRankAlpha.w : regional ? uRankAlpha.z : rank == 2 ? uRankAlpha.x : uRankAlpha.y;
  float edgeWidth = uEdgePx * uMpp;
  if (approach) edgeWidth = (rank <= 1 ? uRegional.z : uRegional.w) * (uTownStreet == 1 && (meta & 4096u) != 0u ? 1.5 : 1.0);
  else if ((meta & 256u) != 0u) edgeWidth = max(1.2, 1.4 * uMpp);
  // A tilted tile with a standing boardwalk leaves the water under the deck clear.
  bool coveredDeck = (meta & 128u) != 0u && (uCrossings & 2) != 0;
  bool visible = !coveredDeck && (uTownStreet == 0 || uPass != 0 || edgeWidth > 0.0) && vColor.a > 0.0 && (rank <= uMaxRank || regional || (crossing && (uCrossings & 1) != 0));
  if (!visible) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  if ((meta & 32768u) != 0u) {
    // Pre-triangulated curb returns and end pieces fit in the same instanced pass as the segment strips.
    vRoadWorld = gl_VertexID == 0 ? aSeg.xy : gl_VertexID == 1 ? aSeg.zw : aShape.xy;
    if (uPass == 0) {
      vec2 edge = vRoadWorld - vec2(aShape.z, aEndWidth);
      vRoadWorld += edge * (edgeWidth / max(length(edge), 1e-4));
    }
    vLocal = vec2(0.0); vLen = vAlong = 0.0; vHalf = vec2(0.0); vMeta = meta; vEnds = 0u;
#if VARIANT == 3
    // The street's own material in world metres, so that a junction's corner pieces carry the texture of its streets.
    vMat = vec2(texelFetch(uMats, tableTexel(uMats, f), 0).r * 255.0 - 1.0, 0.0);
#endif
    bool shown = visible && !(trackApproach && uTownStreet < 3) && uStreetDetail == 1 && (uPass == 1 || (edgeWidth > 0.0 && (uTownStreet < 3 || (meta & 4096u) == 0u))) && ((meta & 65536u) == 0u || uTownStreet >= 3);
    gl_Position = shown ? vec4(vRoadWorld * uView.xy + uView.zw, 0.0, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  float endWidth = aEndWidth > 0.0 ? aEndWidth : aShape.x;
  vec2 width = vec2(aShape.x, endWidth);
  if (uTownStreet == 0) width = vec2(0.5 * (width.x + width.y));
  bool natural = uTownStreet >= 3 && (meta & 8192u) != 0u;
  float floorWidth = (natural ? (uTownStreet == 4 ? 1.0 : 1.1) : aShape.y) * uMinPxScale * uMpp;
  if (approach) floorWidth = rank <= 1 ? uRegional.x : uRegional.y;
  if (trackApproach && uTownStreet < 3) { width = vec2(clamp(1.1, 0.75 * uMpp, 1.8 * uMpp)); floorWidth = 0.0; }
  if (regional && uTownStreet == 3 && !trackApproach) {
    floorWidth = rank <= 1 ? uRegional.x : uRegional.y;
    width = min(width, vec2(rank <= 1 ? uRegional.z : uRegional.w));
  }
  if (uOutlineWidth > 0.0) {
    vec3 cfg = uOutlineStyle == 1 ? texelFetch(uEdgeStyle, tableTexel(uEdgeStyle, f), 0).rgb * (255.0 / 16.0) : vec3(0.0);
    floorWidth = (cfg.r > 0.0 ? cfg.r : uOutlineWidth) * uMpp;
    vDash = cfg.gb * uMpp;
  }
  if (natural) vColor.a *= clamp(0.5 * (width.x + width.y) / max(floorWidth, 0.01), uTownStreet == 4 ? 0.1 : 0.35, 1.0);
  vec2 halfWidth = 0.5 * max(width, vec2(floorWidth));
  float hw = max(halfWidth.x, halfWidth.y);
  // Painted streets of 7 m and more: flagstone footways behind a kerb, drawn by the casing
  // pass (under every carriageway) so that junctions and bends stay one clean union; the
  // carriageway pass is narrowed by the footway. Shown once a footway spans 1.5 px.
#if VARIANT == 3
  float foot = rank <= 2 && (meta & 16u) == 0u && hw >= 3.5 ? clamp(0.22 * hw, 0.9, 2.0) : 0.0;
  if (foot < 1.5 * uMpp) foot = 0.0;
#else
  float foot = 0.0;
#endif
  if (uPass == 0) {
    float edge = edgeWidth;
    halfWidth += natural && (meta & 4096u) == 0u && edge > 0.0 ? max(vec2(edge), 0.18 * halfWidth) : vec2(edge);
  } else halfWidth = (halfWidth - foot) * uInnerScale;
  hw = max(halfWidth.x, halfWidth.y);
  visible = visible && !(natural && uPass == 0 && (meta & 4096u) != 0u);
  vec2 a = aSeg.xy, d = aSeg.zw - aSeg.xy;
  if ((meta & 262144u) != 0u) {
    a += 0.5 * (1.0 - uMpp) * d;
    d *= uMpp;
  }
  float len = length(d);
  vec2 dir = len > 1e-6 ? d / len : vec2(1.0, 0.0), n = vec2(-dir.y, dir.x);
  // The detailed asphalt ribbon meets its outer bevels at butt ends. At thinner display
  // scales a widened stroke still owns its join, because the bevel is in physical metres.
  bool bevel = natural && (meta & 4096u) != 0u && uStreetDetail == 1 && uPass == 1 && floorWidth <= min(aShape.x, endWidth)
    && (!regional || uTownStreet == 4 || max(aShape.x, endWidth) <= (rank <= 1 ? uRegional.z : uRegional.w));
  vEnds = meta & 96u;
  if (bevel) meta |= 96u;
  float pad = hw + uDevPx;
  float s0 = (meta & 32u) != 0u ? -uDevPx : -pad, s1 = (meta & 64u) != 0u ? len + uDevPx : len + pad;
  float s = mix(s0, s1, float(gl_VertexID & 1)), t = mix(-pad, pad, float(gl_VertexID >> 1));
  vLocal = vec2(s, t); vLen = len; vHalf = halfWidth; vMeta = meta; vAlong = aShape.z + s;
  vRoadWorld = a + dir * s + n * t;
#if VARIANT == 3
  vec4 m = texelFetch(uMats, tableTexel(uMats, f), 0) * 255.0;
  vMat = vec2(m.r - 1.0, m.g);
#endif
  gl_Position = visible ? vec4((a + dir * s + n * t) * uView.xy + uView.zw, 0.0, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;
/** Plain and textured strokes share the same coverage, bridge deck and road grain. */
export const STROKE_FS = `#version 300 es
precision highp float;
precision highp int;
in vec4 vColor; in vec2 vLocal; in float vAlong;
flat in float vLen; flat in vec2 vHalf; flat in uint vMeta, vEnds;
flat in vec2 vDash;
in vec2 vRoadWorld;
#if VARIANT == 3
flat in vec2 vMat;
uniform highp sampler2DArray uAlbedo;
uniform float uExt[32];
#endif
uniform float uMpp, uDevPx, uFade, uCasingFeather;
uniform float uStreetGrain;
uniform highp sampler2D uPaperGrain;
uniform int uPass, uBridgeDeck, uRoadFeather, uTownStreet, uStreetDetail;
// Casing and fill occupy disjoint depth bands. A negative mode selects depth, a positive mode paints the winners.
uniform vec2 uUnion;
uniform float uTreads;
uniform vec4 uRankAlpha;
uniform vec3 uRailInk;
uniform highp sampler2DArray uRoadBeds;
uniform vec3 uRoadOriginInvSize;
uniform int uRoadCustom;
out vec4 outColor;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p), u = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
${STREET_PAVING_GLSL}
void main() {
  float s = vLocal.x, t = abs(vLocal.y), d;
  vec3 color = vColor.rgb;
  float hw = mix(vHalf.x, vHalf.y, clamp(s / max(vLen, 1e-4), 0.0, 1.0));
  bool joined = (vMeta & 32768u) != 0u;
  bool natural = uTownStreet >= 3 && (vMeta & 8192u) != 0u;
  bool paved = (vMeta & 4096u) != 0u;
  uint rank = vMeta & 15u;
  if (s < 0.0) d = (vMeta & 32u) != 0u ? max(t - hw, -s) : length(vec2(s, t)) - hw;
  else if (s > vLen) d = (vMeta & 64u) != 0u ? max(t - hw, s - vLen) : length(vec2(s - vLen, t)) - hw;
  else d = t - hw;
  // The class's signed distance is the least over its pieces: the paint, soft edges and antialiasing below are those of
  // the union, whichever pieces overlap (4096 device pixels either side of the edge).
  gl_FragDepth = gl_FragCoord.z;
  if (uUnion.y != 0.0) {
    // A junction fills gaps between arms. Keep its pigment below any fully covered
    // carriageway (including a minor one), but above their partially covered edges.
    float distanceInPixels = d / uDevPx;
    float group = joined ? 1.0 : distanceInPixels > -0.5 ? 2.0 : 0.0;
    float order = float(rank);
    if (natural && uStreetDetail == 1 && uPass == 1 && uRankAlpha.y >= 1.0) {
      // Up close a crossroads is one surface: a point belongs to the street whose edge or end is farthest, whatever the ranks,
      // so that kerbs, footways and gutters turn its corners instead of running across it. Paving lies over earth, and the
      // earth of a side street bites into its edge.
      uint laid = vMeta >> 24u, bond = laid & 15u;
      bool stone = paved || bond != 0u;
      float inside = d;
      if ((vEnds & 32u) != 0u) inside = max(inside, -s);
      if ((vEnds & 64u) != 0u) inside = max(inside, s - vLen);
      float bite = !joined && bond != 0u && (laid >> 4u) != 3u ? min(0.3 * hw, 0.1 + 0.7 * vnoise(vRoadWorld * 0.7) + 0.14 * vnoise(vRoadWorld * 5.0)) : 0.0;
      order = !stone ? 2.0 : inside > -bite ? 3.0 : 1.0;
      distanceInPixels = inside / uDevPx;
    }
    float slot = order + 16.0 * group + ((vMeta & 16u) != 0u ? 0.0 : 48.0);
    gl_FragDepth = uUnion.x + (slot + clamp(0.5 + distanceInPixels / 1024.0, 0.0, 0.999)) / 192.0;
  }
  float a = clamp(0.5 - d / uDevPx, 0.0, 1.0);
  // Only a bridge has both the crossing and the solid-edge flags. Its stone edge keeps
  // the single device-pixel antialiasing above, even on a map with soft road shoulders.
  bool bridge = (vMeta & 272u) == 272u;
  if (uPass == 0 && !bridge) {
    if (uTownStreet == 2 || natural) a *= 1.0 - smoothstep(-max(0.5 * uMpp, 0.25), 0.5 * uDevPx, d);
    if (uCasingFeather > 0.0) a = 1.0 - smoothstep(-uCasingFeather * uMpp, 0.5 * uDevPx, d);
  }
  if (vDash.y > 0.0) {
    float run = mod(vAlong, vDash.x + vDash.y);
    a *= 1.0 - smoothstep(vDash.x - 0.5 * uDevPx, vDash.x + 0.5 * uDevPx, run);
  }
  // The depth-only submission needs the same discard and distance, but no road bed, grain or bridge paint.
  if (!joined && a <= 0.0) discard;
  if (uUnion.y < 0.0) {
    outColor = vec4(0.0);
    return;
  }
  float snow = 0.0;
  if (natural && uPass == 1 && uRoadOriginInvSize.z > 0.0) {
    bool track = (vMeta & 16384u) != 0u;
    float layer = float((vMeta >> 20u) & 15u);
    vec4 bed = texture(uRoadBeds, vec3((vRoadWorld + uRoadOriginInvSize.xy) * uRoadOriginInvSize.z, layer));
    if ((uRoadCustom & (track ? 2 : 1)) == 0) color = bed.rgb;
    snow = bed.a;
    // A junction is laid in the stone of its street; it has no side to run a gutter along.
    uint laid = vMeta >> 24u;
    if (laid != 0u) color = streetPaving(color, vColor.rgb, joined ? laid & 15u : laid, joined ? vRoadWorld.x : vAlong, joined ? vRoadWorld.y : vLocal.y, joined ? 1e3 : hw, vRoadWorld, snow);
  }
  // The mipmapped paper grain filters both scales of pigment as the street recedes.
  if (uPass == 1 && uStreetGrain > 0.0) color *= 1.0 + uStreetGrain * (texture(uPaperGrain, vRoadWorld / 40.0).r - 0.5);
  // Textured streets: the road layer of the street's role sampled in world metres (planks follow the street),
  // darkened toward the edge so the casing stays readable. Sampled outside any branch (derivatives).
#if VARIANT == 3
  {
    float ext = uExt[int(max(vMat.x, 0.0))];
    vec2 p = vMat.y > 0.5 ? vec2(vAlong, vLocal.y) : vRoadWorld;
    vec3 tex = texture(uAlbedo, vec3(p / ext, max(vMat.x, 0.0))).rgb;
    if (((vMeta & 16u) == 0u || vMat.y > 0.5) && vMat.x >= 0.0) color = tex * (1.0 - 0.3 * smoothstep(0.8, 1.0, t / max(hw, 1e-3)));
  }
#endif
  if (joined) {
    // Turning ground carries the worn earth of the adjoining road, including between arms.
    if (uRoadFeather == 1 && natural && !paved && ((vMeta >> 9u) & 3u) != 0u)
      color *= 1.0 + 0.19 * (vnoise(vRoadWorld * 0.19) - 0.5);
    // The corner piece covers its samples.
    outColor = vec4(color, 1.0) * (vColor.a * uFade);
    return;
  }
  float cover = 1.0;
  // Stone bridge deck: light parapets, a dark kerb line inside them, a deck a
  // shade darker with transverse joints once they are at least 3 px apart.
  if (uBridgeDeck == 1 && uPass == 1 && (vMeta & 400u) == 272u) {
    float parapet = max(0.9, 1.3 * uMpp), kerb = max(0.3, 0.7 * uMpp), joint = max(1.6, 3.0 * uMpp);
    float edge = hw - t;
    vec3 stone = edge < parapet ? mix(color, vec3(0.93, 0.89, 0.80), 0.35)
      : edge < parapet + kerb ? color * 0.42
      : color * (mod(vAlong, joint) < max(0.25, 0.8 * uMpp) ? 0.7 : 0.84);
    // Two parapets and two kerbs already occupy four pixels. Keep the centre
    // readable while the deck is too narrow to fit the masonry.
    color = mix(color, stone, smoothstep(4.0, 6.0, 2.0 * hw / uMpp));
  }
  if (uTownStreet > 0 && uPass == 1) {
    if (bridge && 2.0 * hw > 3.5 * uMpp) {
      float offset = max(0.65, 1.15 * uMpp), line = max(0.30, 0.72 * uMpp);
      float rail = abs(hw - t - offset) - 0.5 * line;
      color = mix(color, uRailInk, clamp(0.5 - rail / uDevPx, 0.0, 1.0) * smoothstep(3.5, 4.2, 2.0 * hw / uMpp));
    }
    if ((vMeta & 2048u) != 0u && uTreads > 0.0) {
      float mark = abs(mod(vAlong, 2.5) - 1.25);
      float tread = clamp(0.5 + (0.45 * uMpp - mark) / uDevPx, 0.0, 1.0);
      color = mix(color, vec3(0.439, 0.365, 0.271), uTreads * tread * (1.0 - smoothstep(0.90, 0.98, t / hw)));
    }
    if (natural && paved && uStreetDetail == 1) {
      float walk = (vMeta & 524288u) == 0u && rank <= 2u && hw >= 4.5 && (vMeta >> 28u) != 3u ? clamp(0.32 * hw, 1.4, 3.0) : 0.0;
      if (walk > 0.0) {
        float kerb = abs(hw - t - walk);
        vec3 sidewalk = mix(color, vec3(0.68, 0.65, 0.58), 0.74);
        float readable = smoothstep(1.0, 3.0, walk / uMpp);
        float joints = (1.0 - smoothstep(0.24, 0.6, uDevPx)) * (1.0 - smoothstep(0.02, 0.04 + uDevPx, abs(fract(vAlong / 1.2) - 0.5) * 1.2));
        sidewalk *= 1.0 - 0.19 * joints;
        color = mix(color, sidewalk, readable * smoothstep(-uDevPx, uDevPx, t + walk - hw));
        color *= 1.0 - readable * 0.27 * (1.0 - smoothstep(0.03, 0.15 + uDevPx, kerb));
      }
      if (rank <= 1u && 2.0 * (hw - walk) >= 7.0 && snow < 0.6 && (vMeta >> 24u) == 0u)
        color = mix(color, vec3(0.85, 0.81, 0.68), 0.65 * (1.0 - smoothstep(0.05, 0.09 + uDevPx, t)) * step(3.0, mod(vAlong, 6.0)));
    }
    if (snow > 0.0 && hw > 2.0 * uMpp) {
      float busy = rank <= 1u ? 1.0 : rank == 2u ? 0.62 : 0.24;
      float slush = t / hw + 0.14 * (vnoise(vRoadWorld * 0.7) - 0.5);
      float interior = smoothstep(0.10, 0.19 + 0.09 * busy, slush) * (1.0 - smoothstep(0.48 + 0.25 * busy, 0.58 + 0.26 * busy, slush));
      vec3 mud = busy > 0.5 ? vec3(0.486, 0.459, 0.416) : vec3(0.510, 0.592, 0.667);
      color = mix(color, mud, interior * snow * (0.30 + 0.32 * busy));
    }
  }
  if (uRoadFeather == 1 && (vMeta & 272u) == 0u && hw > uMpp && !paved) {
    float loose = float((vMeta & 15u) >= 3u);
    float fringe = min(mix(1.6, 1.2, loose), hw * mix(0.26, 0.5, loose)) * smoothstep(1.0, 2.0, hw / uMpp);
    float mottle = vnoise(vRoadWorld * 0.19);
    uint traffic = (vMeta >> 9u) & 3u;
    if (traffic != 0u) {
      float bed = clamp(t / hw, 0., 1.);
      float margin = smoothstep(.68, .99, bed + .10 * (mottle - .5));
      float detail = smoothstep(1.2, 3.5, hw / uMpp);
      float gravel = uDevPx < 0.59 ? mix(0.5, vnoise(vRoadWorld * 1.7), smoothstep(1.0, 2.0, 0.59 / uDevPx)) : 0.5;
      float turning = ((vMeta & 32u) != 0u ? smoothstep(.4,hw+1.,s) : 1.) *
                      ((vMeta & 64u) != 0u ? smoothstep(.4,hw+1.,vLen-s) : 1.);
      color *= 1. + detail * ((.08 * (1. - margin) - .11 * margin) * turning + .19 * (mottle - .5) + .10 * (gravel - .5) * smoothstep(.0,.8,.85-uMpp));
      if (traffic == 1u) {
        float wander = .19 * sin(dot(vRoadWorld, vec2(.13,.17))) + .12 * sin(dot(vRoadWorld, vec2(.29,-.09)));
        float wheel = abs(abs(vLocal.y - wander) - .72);
        float width = max(.23, .64 * uMpp);
        float damp = smoothstep(.30,.71, .7*vnoise(vRoadWorld*.083)+.3*gravel);
        color *= 1. - .30 * exp(-wheel*wheel/(width*width)) * min(1., .32 / uMpp) * detail * damp * turning;
      } else if (traffic == 3u && uMpp < .28 && uDevPx < .17) {
        vec2 grid = vec2(vAlong / .48, vLocal.y / .34);
        grid.x += .5 * mod(floor(grid.y), 2.);
        vec2 edges = min(fract(grid), 1.-fract(grid)) * vec2(.48,.34);
        float joint = 1. - smoothstep(.015,.035+.5*uMpp,min(edges.x,edges.y));
        color *= 1. + smoothstep(.0, .21, .28-uMpp) * smoothstep(.0,.08,.17-uDevPx) * (.08*(hash(floor(grid))-.5)-.16*joint);
      }
      cover *= 1. - .36 * smoothstep(-min(fringe, .48), .001, d);
    } else {
      cover *= 1.0 - (0.76 - 0.22 * mottle) * smoothstep(-max(0.001, fringe) * (0.65 + mottle), 0.0, d);
    }
  }
  outColor = vec4(color, 1.0) * (vColor.a * a * cover * uFade);
}`;
/** Textured fills (roof pans, plazas): the albedo array sampled in world metres, rotated by the feature's
 * angle (roofs: u along the ridge, v down the slope), times its brightness. uOnly = 1 keeps only the features
 * that have a material (plazas over the flat plan fill); uOnly = 0 draws every feature, flat colour where none. */
export const TFILL_VS = `#version 300 es
layout(location = 0) in vec2 aPos;
layout(location = 1) in uint aFeature;
uniform vec4 uView;
uniform highp sampler2D uColors, uMats;
uniform float uExt[32], uMean[32];
uniform int uOnly;
out vec4 vColor; out vec2 vUv; flat out float vLayer; flat out float vBright; flat out float vMean; flat out float vRoof;
${TABLE_TEXEL}
void main() {
  int f = int(aFeature);
  ivec2 q = tableTexel(uColors, f);
  vColor = texelFetch(uColors, q, 0);
  vec4 m = texelFetch(uMats, q, 0) * 255.0;
  float layer = m.r - 1.0, ang = m.g / 255.0 * 6.2831853;
  vec2 dir = vec2(cos(ang), sin(ang)), p = aPos / uExt[int(max(layer, 0.0))];
  vUv = vec2(dot(p, vec2(-dir.y, dir.x)), dot(p, dir)); vLayer = layer; vBright = m.b / 128.0; vMean = uMean[int(max(layer, 0.0))]; vRoof = m.a;
  bool shown = vColor.a > 0.0 && (uOnly == 0 || layer >= 0.0);
  gl_Position = shown ? vec4(aPos * uView.xy + uView.zw, 0.0, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;
export const TFILL_FS = `#version 300 es
precision highp float;
in vec4 vColor; in vec2 vUv; flat in float vLayer; flat in float vBright; flat in float vMean; flat in float vRoof;
uniform highp sampler2DArray uAlbedo;
out vec4 outColor;
void main() {
  vec3 tex = texture(uAlbedo, vec3(vUv, max(vLayer, 0.0))).rgb * vBright;
  // Recenter roof grain around its mean; soft light preserves the culture tint.
  float grain = clamp((dot(tex, vec3(0.3, 0.59, 0.11)) / max(vMean, 0.02) - 1.0) * 0.35 + 0.5, 0.0, 1.0);
  vec3 base = vColor.rgb, curve = mix(((16.0 * base - 12.0) * base + 4.0) * base, sqrt(base), step(vec3(0.25), base));
  vec3 roof = grain <= 0.5 ? base - (1.0 - 2.0 * grain) * base * (1.0 - base) : base + (2.0 * grain - 1.0) * (curve - base);
  vec3 c = vLayer < 0.0 ? base : vRoof > 0.0 ? roof : min(tex, vec3(1.0));
  outColor = vec4(c * vColor.a, vColor.a);
}`;
export const DISC_VS = `#version 300 es
layout(location = 0) in vec2 aCenter;
uniform vec4 uView;
uniform float uRadius, uDevPx;
out vec2 vLocal;
void main() {
  vLocal = vec2(float(gl_VertexID & 1) * 2.0 - 1.0, float(gl_VertexID >> 1) * 2.0 - 1.0) * (uRadius + uDevPx);
  gl_Position = vec4((aCenter + vLocal) * uView.xy + uView.zw, 0.0, 1.0);
}`;
export const DISC_FS = `#version 300 es
precision highp float;
in vec2 vLocal;
uniform float uRadius, uDevPx, uStroke;
uniform vec4 uFill, uEdge;
out vec4 outColor;
void main() {
  float d = length(vLocal) - uRadius, a = clamp(0.5 - d / uDevPx, 0.0, 1.0);
  if (a <= 0.0) discard;
  vec4 c = mix(uEdge, uFill, clamp(0.5 - (d + uStroke) / uDevPx, 0.0, 1.0));
  outColor = vec4(c.rgb, 1.0) * (c.a * a);
}`;

// Drawn river capsules into the stencil (bit 0x80): the town ground and streets are not drawn on them.
export const WATER_VS = `#version 300 es
layout(location = 0) in vec4 aSeg;
layout(location = 1) in vec2 aWidth;
uniform vec4 uView;
uniform vec2 uOrigin;
out vec2 vP;
flat out vec4 vSeg;
flat out vec2 vHalf;
void main() {
  vec2 a = aSeg.xy - uOrigin, b = aSeg.zw - uOrigin, d = b - a;
  float l = length(d);
  vec2 dir = l > 1e-6 ? d / l : vec2(1.0, 0.0), nrm = vec2(-dir.y, dir.x);
  vec2 half_ = aWidth * 0.5;
  float r = max(half_.x, half_.y) + 0.5;
  vec2 corner = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1));
  vec2 p = mix(a - dir * r, b + dir * r, corner.x) + nrm * r * (corner.y * 2.0 - 1.0);
  vP = p; vSeg = vec4(a, b); vHalf = half_;
  gl_Position = vec4(p * uView.xy + uView.zw, 0.0, 1.0);
}`;
export const WATER_FS = `#version 300 es
precision highp float;
in vec2 vP;
flat in vec4 vSeg;
flat in vec2 vHalf;
out vec4 outColor;
void main() {
  vec2 pa = vP - vSeg.xy, ba = vSeg.zw - vSeg.xy;
  float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-9), 0.0, 1.0);
  if (length(pa - ba * h) > mix(vHalf.x, vHalf.y, h)) discard;
  outColor = vec4(0.0);
}`;
/** Stencil bit of the drawn water (cityGl draw: ground and streets kept off it). */
export const WATER_BIT = 0x80;
export const strokeVariant = (source: string, variant: 0 | 3): string => source.replace(/^#version 300 es\n/, `#version 300 es\n#define VARIANT ${variant}\n`);
