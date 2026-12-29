import { MATERIAL_TILE_GUTTER } from '../live/contract';
import { MATERIAL_LIGHT_GLSL } from '../live/materialLight';
import { contourHeightGlsl, surveyContourGlsl } from '../live/contourInk';
/**
 * GLSL of the terrain of the world view (contract.ts), linked by terrainMesh.ts.
 *
 * The vertex shader places one square of the map (an instance of the grid mesh): it moves the odd vertices onto the
 * grid of the level above with the distance (patches.ts explains why that leaves no crack), evaluates the cubic
 * B-spline of the height grid and its slope from the sixteen control points around the vertex (the surface of
 * heights.ts, the one the 2D ground shades), adds the ground the towns shape (groundShape.ts), and projects. Positions are sums of whole cells times the cell size plus
 * one offset common to the frame, so two squares compute the very same bits for a vertex they share.
 *
 * The fragment shader shows the baked ground tile of the square, then the tile of the map drape over it (mapDrape.ts:
 * water, cartography, town plan; premultiplied, transparent where the ground shows). The tiles carry the map's own
 * relief shading, lit from above; a tilted view adds a slope light that is zero on flat ground and scaled by the rise
 * of the relief, and haze with the distance, so the top view is the tiles unchanged. Where a regional road crosses a steep
 * slope, both tiles are read squeezed across the road (render/steepRoads.ts): draped from above, the road would smear
 * down the slope; squeezed by the slope's stretch it keeps its width, per pixel and whatever the mesh.
 *
 * In the Underdark (cave.ts, uCave) there is no sky: steep rock is a wall of dark columnar stone, the ground takes a
 * dim ambient and the warm light of the lanterns of the towns and of the nearest isolated buildings, and the far cave dissolves into darkness instead of the haze.
 */
import { GROUND_LAMPS } from './cave';
import { GROUND_SHAPE_GLSL, ROAD_SQUEEZE_FIELD_GLSL } from './groundShapeTexture';
import { LATTICE } from './patches';
import { SHORE_DETAIL_VERTEX_GLSL } from '../shoreDetail';
import { ROCK_SURFACE } from './rockSurface';
import { CLIFF_FRAGMENT, CLIFF_VERTEX } from './cliffFace';

const terrainVertex = (extra: boolean) => `#version 300 es
precision highp float; precision highp sampler2D;
layout(location=0) in vec2 aLattice;
// Origin of the square in cells of its level from the anchor of the frame, cell size (m), tile layer.
layout(location=1) in vec4 aSquare;
// The square inside its tile: origin and side in texture coordinates.
layout(location=2) in vec3 aTile;
// The square inside its tile of the map drape: origin, side, layer (negative: no drape tile).
layout(location=3) in vec4 aDrape;
// x: a quadrant drawn with its own textures still uses the merged square's geometry. y: the part of a square the
// standing trees cover in part that this instance shows (DrapeTile.bareLayer): 1 within their reach, -1 beyond, 0 all;
// from 2 on, the tile a square showed before, drawn over its new one with the strength y - 2 (squareFades.ts).
layout(location=4) in vec2 aSplit;
uniform mat4 uProjection;
// Anchor of the cell grids, relative to the target (m).
uniform vec2 uAnchor;
// Target: map x, y and height as drawn. Positions are relative to it.
uniform vec3 uTarget;
// Eye relative to the target.
uniform vec3 uEye;
// Range of a level over its cell size, share of the range where the morph starts, height of the eye for the level distance.
uniform vec3 uLevel;
// Height grid: cells per metre, cells per side, lowest height drawn (m), metres drawn per metre of height.
uniform vec4 uGrid;
uniform sampler2D uHeights;
// 1 on a coastal map (TerrainHeights.shore).
uniform float uShore;
${extra ? 'uniform float uCliff;' + ROCK_SURFACE + CLIFF_VERTEX : ''}
uniform vec4 uCave;
${SHORE_DETAIL_VERTEX_GLSL}
${GROUND_SHAPE_GLSL}
out vec3 vUv; out vec3 vDrapeUv; out vec2 vSlope; out float vDistance; out vec3 vWorld;
out vec3 vLocal;
// Texture coordinates per metre of the ground tile and of the drape tile of the square.
flat out vec2 vPerMetre;
flat out float vCrownCut;
const float CELLS = ${LATTICE}.0;
vec4 weights(float t) { float t2 = t * t, t3 = t2 * t, s = 1.0 - t; return vec4(s * s * s, 3.0 * t3 - 6.0 * t2 + 4.0, -3.0 * t3 + 3.0 * t2 + 3.0 * t + 1.0, t3) / 6.0; }
vec4 slopes(float t) { float t2 = t * t, s = 1.0 - t; return vec4(-s * s, 3.0 * t2 - 4.0 * t, -3.0 * t2 + 2.0 * t + 1.0, t2) * 0.5; }
void main() {
  float cell = aSquare.z, geometryStep = 1.0 + aSplit.x, range = uLevel.x * cell * geometryStep;
  vec2 grid = floor(aLattice / geometryStep);
  vec2 unmoved = (aSquare.xy + grid * geometryStep) * cell + uAnchor;
  float morph = clamp((length(vec3(unmoved - uEye.xy, uLevel.z)) - uLevel.y * range) / ((1.0 - uLevel.y) * range), 0.0, 1.0);
  vec2 lattice = (grid - fract(grid * 0.5) * 2.0 * morph) * geometryStep;
  vec2 place = (aSquare.xy + lattice) * cell + uAnchor;
  vec2 g = clamp((uTarget.xy + place) * uGrid.x, vec2(0.0), vec2(uGrid.y)) - 0.5;
  vec2 b = floor(g), t = g - b;
  ivec2 first = ivec2(b) - 1, last = ivec2(int(uGrid.y) - 1);
  vec4 wx = weights(t.x), wy = weights(t.y);
  ${extra ? 'bool wall=uCliff>0. && distance(place,uEye.xy)<2600.;' : ''}
  bool needSlope = uShore > 0.5 || uCave.x > 0.0${extra ? ' || wall' : ''};
  vec4 sx = needSlope ? slopes(t.x) : vec4(0.0), sy = needSlope ? slopes(t.y) : vec4(0.0);
  float height = 0.0; vec2 slope = vec2(0.0);
  for (int j = 0; j < 4; j++) {
    float row = 0.0, rowSlope = 0.0;
    for (int i = 0; i < 4; i++) {
      float control = texelFetch(uHeights, clamp(first + ivec2(i, j), ivec2(0), last), 0).r;
      row += control * wx[i];
      if (needSlope) rowSlope += control * sx[i];
    }
    height += row * wy[j];
    if (needSlope) slope += vec2(rowSlope * wy[j], row * sy[j]);
  }
  slope *= uGrid.x;
  // A coastal map: the fractal shore detail of the drawn coastline (render/shoreDetail.ts), so the mesh meets the drape's shore.
  if (uShore > 0.5) height += shoreHeightOffset(uTarget.xy + place, height, length(slope), 1.0 / uGrid.x);
  if (height < uGrid.z) { height = uGrid.z; slope = vec2(0.0); }
  if (uShapeSide > 0) {
    vec2 at = uTarget.xy + place;
    ivec2 block = shapeBlock(at);
    int slot = shapeSlot(block);
    if (slot >= 0) {
      ${extra ? 'float moved=shapeMove(at, block, slot);height+=moved;if(wall)slope*=1.-smoothstep(.01,.12,abs(moved));' : 'height += shapeMove(at, block, slot);'}
      if (uCave.x > 0.0) slope += 0.5 * vec2(shapeMove(at + vec2(1.0, 0.0)) - shapeMove(at - vec2(1.0, 0.0)), shapeMove(at + vec2(0.0, 1.0)) - shapeMove(at - vec2(0.0, 1.0)));
    }
  }
  vec3 position = vec3(place, height * uGrid.w - uTarget.z);
  ${
    extra
      ? `if(wall && height>0. && dot(slope,slope)>1.){
    float d=distance(position,uEye);
    float mask=smoothstep(1.,2.2,length(slope))*smoothstep(0.,6.,height)*(1.-smoothstep(1100.,2600.,d));
    if(mask>0.)position.xy+=normalize(slope)*uCliff*mask*wallCut(vec3(uTarget.xy+place,height),d);
  }`
      : ''
  }
  gl_Position = uProjection * vec4(position, 1.0);
  vLocal = position;
  vUv = vec3(aTile.xy + lattice / CELLS * aTile.z, aSquare.w);
  vDrapeUv = vec3(aDrape.xy + lattice / CELLS * aDrape.z, aDrape.w);
  vPerMetre = vec2(aTile.z, aDrape.z) / (CELLS * cell);
  vCrownCut = aSplit.y;
  vSlope = slope * uGrid.w;
  vDistance = length(position - uEye);
  vWorld = vec3(uTarget.xy + place, height * uGrid.w);
}`;

export const TERRAIN_VS = terrainVertex(false);
export const CLIFF_VS = terrainVertex(true);

export const terrainFragment = (linear: boolean, extra = false) => `#version 300 es
precision highp float; precision highp int; precision highp sampler2DArray; precision highp sampler2D;
uniform sampler2DArray uTiles;
uniform sampler2DArray uDrape;
uniform sampler2D uHeights;
uniform vec3 uSurveyContour; // interval, thin and index widths
uniform vec4 uSurveyInk;
uniform bool uCanopyOverDrape;
uniform bool uCloseTerrain;
${extra ? 'uniform float uCliff;' : ''}
// Distance of the haze (m) and its strength.
uniform vec2 uAir;
uniform vec3 uHaze;
// Underdark: share of the cave's light (0: none, the rise of the relief otherwise), fog start and end (m), darkness.
uniform vec4 uCave;
// Lanterns of the towns and of the nearest isolated buildings: map x, y and radius (m).
uniform vec4 uCaveLamps[${GROUND_LAMPS}]; uniform int uCaveLampCount;
// Metres drawn per metre of height, in w.
uniform vec4 uGrid;
${ROAD_SQUEEZE_FIELD_GLSL}
in vec3 vUv; in vec3 vDrapeUv; in vec2 vSlope; in float vDistance; in vec3 vWorld;
in vec3 vLocal;
flat in vec2 vPerMetre;
flat in float vCrownCut;
// Radius (m) within which the standing trees are whole around the target and the ground under the eye (treesFade.ts).
uniform float uCrownReach;
out vec4 outColor;
uniform vec3 uEye;
uniform vec3 uTarget;
${MATERIAL_LIGHT_GLSL}
${ROCK_SURFACE}
${extra ? CLIFF_FRAGMENT : ''}
${contourHeightGlsl(linear)}
${surveyContourGlsl}
// The ground in the cave's own light (the 3D ground's cavernSection, without its texels): columnar stone on the
// walls, read along the wall and its height; a dim ambient; the lanterns as point lights above their town.
vec3 caveGround(vec3 rgb, vec3 normal) {
  float dark = uCave.w, steep = smoothstep(0.35, 0.75, 1.0 - normal.z);
  // Walls keep an ambient floor: a rock mass is never a flat black silhouette.
  float ambient = max(mix(1.15, 0.8, dark), 0.42 * steep + 0.2);
  vec3 lamps = vec3(0.0);
  for (int k = 0; k < ${GROUND_LAMPS}; k++) {
    if (k >= uCaveLampCount) break;
    vec4 g = uCaveLamps[k]; vec2 d = g.xy - vWorld.xy; float r = max(g.z, 1.0), fall = exp(-dot(d, d) / (r * r) * 0.45);
    if (fall < 0.003) continue;
    float facing = max(dot(normal, normalize(vec3(d, 25.0 + 0.15 * r))), 0.0);
    lamps += vec3(1.0, 0.8, 0.6) * fall * (0.3 + 0.8 * facing + 0.6 * steep * pow(facing, 12.0));
  }
  return rgb * (vec3(0.92, 0.97, 1.05) * ambient + lamps * mix(0.45, 0.9, dark));
}
void main() {
  // The far ground is minified: the tile's mip levels and anisotropic taps follow the pixel's footprint, taken before
  // any fragment of the quad is discarded.
  vec4 tileGrad = vec4(dFdx(vUv.xy), dFdy(vUv.xy));
  // A square the standing trees cover in part is drawn twice, crown-free within their reach and crowned beyond: the
  // handover follows the trees' own fade per pixel, not the squares, so splitting or merging them changes nothing.
  float strength = vCrownCut >= 2.0 ? vCrownCut - 2.0 : 1.0;
  if (vCrownCut != 0.0 && vCrownCut < 2.0) {
    vec2 p = vWorld.xy - uTarget.xy, q = p - uEye.xy;
    if ((min(dot(p, p), dot(q, q)) <= uCrownReach * uCrownReach) != (vCrownCut > 0.0)) discard;
  }
  // Ground seen at a low angle is squeezed along the screen's vertical, and a tile minified there shimmers: four
  // samples along that axis, spread by what the squeeze exceeds the other axis by. Unsqueezed, they are one sample.
  vec2 push = vec2(0.0);
  if (uSqueezeSide > 0) push = roadSqueeze(vWorld.xy, uGrid.w);
  vec2 drapeUv = vDrapeUv.xy + push * vPerMetre.y;
  vec3 rgb = lightMaterial(vUv, vPerMetre.x, vWorld.xy, uEye-vLocal, tileGrad);
  // Use the actual face in metres, including inland slopes where the vertex
  // shader skips slope evaluation. Keep authored ink, water and snow intact.
  vec3 wx=dFdx(vLocal), wy=dFdy(vLocal);
  if (uCloseTerrain && vDistance<3200. && dryLand>0.) {
    float pixel=max(length(wx),length(wy));
    vec3 n=normalize(cross(wy,wx));
    vec3 p=vWorld;
    ${
      extra
        ? `float face=uCliff*smoothstep(1.,2.2,length(vSlope)/max(.001,uGrid.w))*(1.-smoothstep(270.,620.,vDistance))*dryLand*(1.-smoothstep(.85,2.4,pixel));
    if(face>0.)rgb=mix(rgb,cliffRock(rgb,vLocal+uTarget,n,pixel,wx,wy),face);`
        : ''
    }
    if(vDistance<105.){
      float grit=stoneNoise(p.xy*3.7+p.yx*vec2(2,-2))-.5;
      if(pixel<.085) grit+=(stoneNoise(p.xy*32.)-.5)*(1.-smoothstep(.012,.085,pixel));
      rgb*=1.+.19*grit*dryLand*(1.-smoothstep(42.,105.,vDistance))*(1.-smoothstep(.085,.35,pixel));
    }
    float steep=(1.-smoothstep(.52,.83,abs(n.z)))*dryLand*(1.-smoothstep(1400.,3200.,vDistance));
    ${extra ? 'steep*=1.-face;' : ''}
    if(steep>0.){
      // Valleys cut through several beds. The smaller scales vanish as a pixel grows.
      vec2 q=mat2(.8,.6,-.6,.8)*p.xy;
      float f=stoneNoise(q*.035);
      float z=p.z+.073*q.x+.048*q.y+3.1*f;
      float rib=stoneNoise(q*.14+vec2(z*.024,.46*f));
      vec2 uv=vec2(q.x-.6*q.y-.11*z,z);
      float a=stoneNoise(uv*vec2(.41,.21)+rib)-.5;
      float cut=abs(stoneNoise(q*.017+vec2(z*.0017,.46*f))-.5+.05*a);
      float bed=stoneNoise(vec2(z*.12+.12*a,f*3.1));
      float r=abs(bed-.47+.1*a);
      float grain=(stoneNoise(mat2(2.,1.,-1.,2.)*uv+rib+2.*a)-.5)*(1.-smoothstep(.08,.55,pixel));
      float h=6.*cut+2.*rib+1.3*r+.71*a+.16*grain;
      vec3 s=cross(wy,n),t=cross(n,wx);
      vec3 grad=(s*dFdx(h)+t*dFdy(h))/min(-1.e-10,dot(wx,s));
      float light=dot(normalize(n-grad)-n,normalize(uMaterialSun.xyz));
      float crack=(1.-smoothstep(.001,.064,min(cut,r)))*rib*rib;
      rgb*=1.+steep*(.29*(bed+rib-1.)+.27*(a+grain)-.45*crack+.64*clamp(light,-.55,.55));
    }
  }
  float contour = 0.0;
  if (uSurveyContour.x > 0.0) {
    float h = contourHeight(uHeights, vWorld.xy * (uGrid.x / uGrid.y));
    float gradient = length(vec2(dFdx(h), dFdy(h)));
    contour = uSurveyInk.a * surveyContour(h, gradient, uSurveyContour.x, uSurveyContour.yz);
  }
  // Filter the road and map ink over the actual projected texel footprint, including sideways in an orbit.
  // At magnification one sample suffices. The tile has one level, so anisotropic minification needs explicit taps.
  vec2 across = dFdx(drapeUv), along = dFdy(drapeUv);
  vec2 major = dot(along, along) >= dot(across, across) ? along : across;
  float excess = 1.0 - 1.0 / max(1.0, length(major) * float(textureSize(uDrape, 0).x));
  vec2 drapeSpread = major * excess;
  if (vDrapeUv.z >= 0.0) {
    vec4 drape;
    if (excess == 0.0) drape = textureLod(uDrape, vec3(drapeUv, vDrapeUv.z), 0.0);
    else drape = 0.25 * (textureLod(uDrape, vec3(drapeUv - 0.375 * drapeSpread, vDrapeUv.z), 0.0) + textureLod(uDrape, vec3(drapeUv - 0.125 * drapeSpread, vDrapeUv.z), 0.0) + textureLod(uDrape, vec3(drapeUv + 0.125 * drapeSpread, vDrapeUv.z), 0.0) + textureLod(uDrape, vec3(drapeUv + 0.375 * drapeSpread, vDrapeUv.z), 0.0));
    if (uCanopyOverDrape) {
      float side = float(textureSize(uTiles, 0).x);
      vec2 crownUv = (vUv.xy * (side - ${2 * MATERIAL_TILE_GUTTER}.) + ${MATERIAL_TILE_GUTTER}.) / side;
      drape *= 1.0 - textureLod(uTiles, vec3(crownUv, vUv.z), 0.0).a;
    }
    rgb = drape.rgb + rgb * (1.0 - drape.a);
    // Over the land washes, under the opaque water, roads and plots.
    contour *= 1.0 - smoothstep(0.93, 0.99, drape.a);
  }
  rgb = mix(rgb, uSurveyInk.rgb, contour);
  if (uCave.x > 0.0) {
    rgb = mix(rgb, caveGround(rgb, normalize(vec3(-vSlope, 1.0))), uCave.x);
    outColor = vec4(mix(rgb, uHaze, smoothstep(uCave.y, uCave.z, vDistance) * uCave.x), strength);
    return;
  }
  float haze = min(0.62, 1.0 - exp(-pow(vDistance / uAir.x, 2.0) * 0.11)) * uAir.y;
  outColor = vec4(mix(rgb, uHaze, haze), strength);
}`;

export const TERRAIN_FS = terrainFragment(true);
