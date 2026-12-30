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

export const TERRAIN_VS = `#version 300 es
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
uniform highp sampler2D uBed;
uniform vec3 uChannel;
// 1 on a coastal map (TerrainHeights.shore).
uniform float uShore;
uniform bool uCliffDetail;
uniform vec4 uCave;
${SHORE_DETAIL_VERTEX_GLSL}
${GROUND_SHAPE_GLSL}
out vec3 vUv; out vec3 vDrapeUv; out vec2 vSlope; out float vDistance; out vec3 vWorld;
out vec3 vLocal;
// Texture coordinates per metre of the ground tile and of the drape tile of the square.
flat out vec2 vPerMetre;
flat out float vCrownCut;
const float CELLS = ${LATTICE}.0;
vec4 weights(float t){
  float t2=t*t,t3=t2*t,s=1.-t;
  return vec4(s*s*s,3.*t3-6.*t2+4.,-3.*t3+3.*t2+3.*t+1.,t3)/6.;
}
vec4 slopes(float t){
  float t2=t*t,s=1.-t;
  return vec4(-s*s,3.*t2-4.*t,-3.*t2+2.*t+1.,t2)*.5;
}
void main() {
  float cell=aSquare.z,stepM=1.+aSplit.x,range=uLevel.x*cell*stepM;
  vec2 grid=floor(aLattice/stepM);
  vec2 unmoved=(aSquare.xy+grid*stepM)*cell+uAnchor;
  float morph=clamp((length(vec3(unmoved-uEye.xy,uLevel.z))-uLevel.y*range)/((1.-uLevel.y)*range),0.,1.);
  vec2 lattice=(grid-fract(grid*0.5)*2.0*morph)*stepM;
  vec2 place=(aSquare.xy+lattice)*cell+uAnchor;
  vec2 at=uTarget.xy+place;
  vec2 g=clamp(at*uGrid.x,0.,uGrid.y)-.5;
  vec2 b=floor(g),t=g-b;
  ivec2 first=ivec2(b)-1,last=ivec2(int(uGrid.y)-1);
  vec4 wx=weights(t.x),wy=weights(t.y);
  bool grad=uCliffDetail||uShore>0.5||uCave.x>0.;
  vec4 sx=slopes(t.x),sy=slopes(t.y);
  float height=0.;vec2 slope=vec2(0.);
  for (int j=0;j<4;j++) {
    float row=0.,dx=0.;
    for (int i=0;i<4;i++) {
      float h=texelFetch(uHeights,clamp(first+ivec2(i,j),ivec2(0),last),0).r;
      row+=h*wx[i];
      if (grad) dx+=h*sx[i];
    }
    height+=row*wy[j];
    if (grad) slope+=vec2(dx*wy[j],row*sy[j]);
  }
  slope*=uGrid.x;
  // A coastal map: the fractal shore detail of the drawn coastline (render/shoreDetail.ts), so the mesh meets the drape's shore.
  if (uShore > 0.5) height += shoreHeightOffset(at, height, length(slope), 1.0 / uGrid.x);
  if (height<uGrid.z) { height=uGrid.z;slope=vec2(0.);}
  if (uShapeSide>0) {
    ivec2 block=shapeBlock(at);
    int slot=shapeSlot(block);
    if (slot>=0) {
      height += shapeMove(at, block, slot);
      if (uCave.x>0.) {
        vec2 d=vec2(1.,0.);
        slope+=.5*vec2(shapeMove(at+d)-shapeMove(at-d),shapeMove(at+d.yx)-shapeMove(at-d.yx));
      }
    }
  }
  vec3 pos=vec3(place,height*uGrid.w-uTarget.z);
  // The cut is in displayed metres, independent of relief exaggeration.
  // Apply it before projection, identically on shared vertices and the veil.
  if(uChannel.z>0.){
    float d=distance(pos,uEye);
    if(d<96.&&height>0.){
      // RG32F is nearest-only on baseline WebGL2. Interpolate the weighted
      // level and influence together, then restore the map's vertical scale.
      vec2 coord=clamp(2.*(at-uChannel.xy)-.5,vec2(0.),vec2(510.999));
      ivec2 ij=ivec2(coord);
      vec2 f=fract(coord);
      vec2 water=mix(mix(texelFetch(uBed,ij,0).rg,texelFetch(uBed,ij+ivec2(1,0),0).rg,f.x),
                     mix(texelFetch(uBed,ij+ivec2(0,1),0).rg,texelFetch(uBed,ij+ivec2(1),0).rg,f.x),f.y);
      pos.z+=(water.x*uChannel.z-water.y*height*uGrid.w)*(1.-smoothstep(56.,96.,d));
    }
  }
  gl_Position=uProjection*vec4(pos,1.);
  vLocal=pos;
  vUv=vec3(aTile.xy+lattice/CELLS*aTile.z,aSquare.w);
  vDrapeUv=vec3(aDrape.xy+lattice/CELLS*aDrape.z,aDrape.w);
  vPerMetre=vec2(aTile.z,aDrape.z)/(CELLS*cell);
  vCrownCut=aSplit.y;
  vSlope=slope*uGrid.w;
  vDistance=length(pos-uEye);
  vWorld = vec3(at, height);
}`;

export const terrainFragment = (linear: boolean) => `#version 300 es
precision highp float; precision highp int; precision highp sampler2DArray; precision highp sampler2D;
uniform sampler2DArray uTiles;
uniform sampler2DArray uDrape;
uniform sampler2D uHeights;
uniform vec3 uSurveyContour; // interval, thin and index widths
uniform vec4 uSurveyInk;
uniform bool uCanopyOverDrape;
uniform bool uCloseTerrain;
uniform bool uCliffDetail;
uniform sampler2DArray uCliffNormals;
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
${contourHeightGlsl(linear)}
${surveyContourGlsl}
// Use the ground plane on flat outcrops and vertical projections on cliffs.
// Only blend axes around their seams. Negative image V runs uphill.
vec3 cliffNormal(vec3 p,float w,float flatness,float lod,float layer){
  vec3 q=vec3(0.);
  if(flatness<1.){
    if(w<1.)q.xz=(1.-w)*(textureLod(uCliffNormals,vec3(p.xz,layer),lod).xy*2.-1.);
    if(w>0.)q.yz+=w*(textureLod(uCliffNormals,vec3(p.yz,layer),lod).xy*2.-1.);
  }
  if(flatness>0.)q=mix(q,vec3(textureLod(uCliffNormals,vec3(p.xy,layer),lod).xy*2.-1.,0.),flatness);
  return q;
}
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
  vec2 drapeUv=vDrapeUv.xy;
  if(uSqueezeSide>0)drapeUv+=roadSqueeze(vWorld.xy,uGrid.w)*vPerMetre.y;
  vec3 rgb = lightMaterial(vUv, vPerMetre.x, vWorld.xy, uEye-vLocal, tileGrad);
  vec3 wx=dFdx(vLocal),wy=dFdy(vLocal);
  float pixel=max(length(wx),length(wy));
  if(uCloseTerrain&&dryLand>0.){
    float rock=rockShare;
    if(rock<1.&&vDistance<105.&&pixel<.35){
      float grit=stoneNoise(vWorld.xy*3.7+vWorld.yx*vec2(2,-2))-.5;
      rgb+=rgb*.19*grit*dryLand*(1.-rock)*(1.-smoothstep(42.,105.,vDistance))*(1.-smoothstep(.085,.35,pixel));
    }
    if(uCliffDetail&&rock>.005&&vDistance<3600.){
      // Original metres preserve the dip as the user zooms or changes relief.
      // Both scales share one projection and the same continuous mip filter.
      vec3 p=vec3(vWorld.xy,-vWorld.z);
      p.z+=dot(p.xy,vec2(.13,-.08))+24.*stoneNoise(p.xy/168.);
      vec3 n=normalize(vec3(-vSlope,1.));
      float w=smoothstep(.29,.71,n.x*n.x/max(.001,dot(n.xy,n.xy)));
      float t=1.-smoothstep(.42,.85,length(vSlope)/max(.001,uGrid.w));
      float lod=log2(max(.09,pixel));
      vec3 a=cliffNormal(p/vec3(407.,407.,297.),w,t,lod+1.6,0.);
      vec3 b=cliffNormal(p/vec3(84.,84.,61.),w,t,lod+3.8,1.);
      vec3 q=mix(a,b,.36+.29*warmRock);
      vec3 f=normalize(n+q-n*dot(q,n));
      float light=dot(f-n,normalize(uMaterialSun.xyz))+.45*(f.z-n.z);
      rgb*=1.+dryLand*rock*min(1.,uMaterialSun.w)*(1.-smoothstep(1800.,3600.,vDistance))*clamp(.65*light,-.42,.39);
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
  vec2 dx=dFdx(drapeUv),dy=dFdy(drapeUv);
  if (vDrapeUv.z >= 0.0) {
    vec2 axis=dot(dy,dy)>=dot(dx,dx)?dy:dx;
    float excess=1.-1./max(1.,length(axis)*float(textureSize(uDrape,0).x));
    vec4 drape=vec4(0.);
    if(excess==0.)drape=textureLod(uDrape,vec3(drapeUv,vDrapeUv.z),0.);
    else for(int i=0;i<4;i++){
      vec2 tap=drapeUv+axis*excess*(.25*float(i)-.375);
      drape+=.25*textureLod(uDrape,vec3(tap,vDrapeUv.z),0.);
    }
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
