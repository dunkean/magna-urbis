import{a6 as H,a7 as B,a8 as V,a9 as A,aa as M,ab as X,ac as Y,ad as q,ae as $,af as W,ag as K,ah as j,j as J,ai as Q,a as Z,aj as tt}from"./standaloneBuildings-C9Sb5Nxc.js";import{H as et,d as z,B as it,R as ot,b as rt,S as at,e as D,f as st,g as nt}from"./buildingsShader-Clz0EfNc.js";import{S as G}from"./moatLine-2Mtk-VPB.js";import{b as I,a as lt,c as ct}from"./buildingsBlocks-C2Zavpc8.js";import{a2 as ht}from"./model-B4TtF4p5.js";import{G as dt}from"./groveBuffers-BE2OW8F5.js";import{s as ut,v as ft,u as gt}from"./volumes-DnKX9ASU.js";import{av as oe}from"./main-CEYTtwiP.js";import"./viewDepth-BrGSNMsO.js";import"./preload-helper-B7SoxsF6.js";import"./terrainProgress-D9sSK4iA.js";import"./deviceClass-B-QHT7-S.js";import"./languages-C3TcXlj7.js";import"./curtainPlan-BW0zkvIS.js";import"./cityEmbedInput-CnGnXxjA.js";import"./project-DEJo1Cg-.js";import"./urbanSilhouettes-CDoNzSeH.js";import"./mapLabels-CXKv9umg.js";import"./view-Dx17apWq.js";import"./machineTier-BQezX5qc.js";import"./urbanConfig-CrQEipjT.js";import"./worldTexture-BZOoazoP.js";import"./cityGeneration-CfdnwB0y.js";import"./terrain-Be-DVAQs.js";import"./webGpuAdapter-CCQpt7QP.js";import"./toponyms-D0s8PLu6.js";import"./pole-DPXYC4k-.js";import"./drawnLabels-8T_bfxwO.js";import"./projectBinary-D5gmf51_.js";/*! polygon-clipping 0.15.7
The MIT License (MIT)

Copyright (c) 2018 Mike Fogel <mike@fogel.ca> - covers everything not specially attributed to others below.

Copyright (c) 2016 Alexander Milevski <info@w8r.name> - covers all portions originally part of github:w8r/martinez, from which this project was forked on Febuary 2, 2018.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

*/const mt=`#version 300 es
precision highp float;
precision highp int;
${ht}
uniform mat4 matrix;
uniform vec3 offset;
uniform float exaggeration;
uniform vec2 sectorOrigin;
out vec3 n,base,facadePosition,grainPosition,houseUv,roofEdge;
flat out float materialClass,houseLayer;
flat out vec3 extra;
void main(){
  vec3 p=groveLocal(aPoint)+aSeat.xyz;
  float ground=min(p.z,aSeat.w), h=p.z-ground;
  vec3 normal=groveNormal();
  n=normalize(vec3(normal.x,normal.y/(h>.01?1.:exaggeration),normal.z));
  base=groveColor();materialClass=houseLayer=0.;
  facadePosition=vec3(p.x+sectorOrigin.x,h,p.y+sectorOrigin.y);
  grainPosition=vec3(p.x,h,p.y);houseUv=extra=vec3(0.);roofEdge=vec3(1.);
  gl_Position=matrix*vec4(vec3(p.x,h+ground*exaggeration,p.y)+offset,1.);
}`,E=256,R=96*1024*1024,pt=`#version 300 es
precision highp float;
precision highp int;
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=2) in vec3 albedo;
uniform mat4 matrix;
uniform vec3 offset;
uniform float exaggeration;
uniform vec2 sectorOrigin;
uniform float uRoofInkDpr;
layout(location=4) in float groundIn;
out vec3 n; out vec3 base; out vec3 facadePosition; out vec3 grainPosition; flat out float materialClass; flat out float houseLayer; flat out vec3 extra;
out vec3 houseUv;
out vec3 roofEdge;
${st}
void main(){float k=position.y>groundIn+.01?1.:exaggeration;n=normalize(vec3(normal.x,normal.y/k,normal.z));base=uRoofInkDpr>0.?abs(albedo):albedo;facadePosition=vec3(position.x+sectorOrigin.x,groundIn<1e10?position.y-groundIn:-10000.,position.z+sectorOrigin.y);
  roofEdge=uRoofInkDpr>0.?vec3(greaterThanEqual(floatBitsToInt(albedo),ivec3(0))):vec3(1.);
  // The normal's length carries the material class (1 + class / 32); sector-local metres keep the grain's hashes exact.
  float code=floor((length(normal)-1.)*32.+.5);
  houseLayer=floor(code/1024.); materialClass=code-houseLayer*1024.;grainPosition=vec3(position.x,groundIn<1e10?position.y-groundIn:position.y,position.z);
  houseUv=vec3(albedo.xy,albedo.z<0.?albedo.y:100.);
  if(houseLayer>.5)base=houseFaceColor(albedo.z);
${nt}
  gl_Position=matrix*vec4(vec3(position.x,position.y+groundIn*(exaggeration-1.),position.z)+offset,1.);}`,O=`#version 300 es
precision highp float;
in vec3 n; in vec3 base; in vec3 facadePosition; in vec3 grainPosition; flat in float materialClass; flat in float houseLayer; flat in vec3 extra;
in vec3 houseUv;
in vec3 roofEdge;
uniform float uRoofInkDpr;
out vec4 color;
${z}
${it}
${ot}
${rt}
${at}
${D}
void main(){vec3 N=normalize(n);vec3 gx=dFdx(grainPosition),gy=dFdy(grainPosition);float fp=length(abs(gx)+abs(gy));
  // Class 32 marks a lit window (no grain of its own).
  bool lit=materialClass>31.5;float cls=lit?0.:materialClass;
  vec3 albedo=houseLayer>.5?craftedSurface(base,houseLayer,N,grainPosition,houseUv,cls,fp):materialGrain(base,cls,N,grainPosition,fp);
  if(houseLayer<.5 && fp<.14 && cls>.5 && cls<30.5)albedo=streetSurface(albedo,base,int(cls+.5),N,grainPosition,fp,false,0.,0.);
  if(uCave.x<.5)albedo=storeyWindows(albedo,extra,cls,N,grainPosition,facadePosition.y,fp);
  if(extra.x>.5&&extra.x<15.5&&uCave.x<.5){vec4 snow=roofSnow(extra.x,N,grainPosition,fp);albedo=mix(albedo,snow.rgb,snow.a);}
  float light=buildingLight(N);vec3 rgb=buildingNight(albedo*light*baseOcclusion(n,facadePosition),facadePosition,lit,wallGlow(extra,N,grainPosition,facadePosition.y,fp))+cityWindows(extra,cls,N,grainPosition,facadePosition.y,fp);
  if(uRoofInkDpr>0.) rgb*=1.-roofInk(roofEdge,gx,gy,uRoofInkDpr,vec3(.32),.38,vec2(1.5,4.));
  color=vec4(buildingCave(rgb,facadePosition,lit,N),1.);}`,vt=["matrix","exaggeration","offset","sectorOrigin","uNight","uCave","uCaveEye"],xt=`#version 300 es
precision highp float;
precision highp int;
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=2) in vec2 uvIn;
layout(location=3) in float layerIn;
uniform mat4 matrix;
uniform vec3 offset;
uniform float exaggeration;
uniform vec2 sectorOrigin;
uniform float uRoofInkDpr;
layout(location=4) in float groundIn;
out vec3 n; out vec3 wp; out vec2 uv; flat out float layer; out vec3 facadePosition; flat out float litWindow;
out vec3 roofEdge;
void main(){float k=position.y>groundIn+.01?1.:exaggeration;n=normalize(vec3(normal.x,normal.y/k,normal.z));litWindow=length(normal)>1.5?1.:0.;vec3 p=vec3(position.x,position.y+groundIn*(exaggeration-1.),position.z)+offset;wp=p;uv=uvIn;layer=layerIn;facadePosition=vec3(position.x+sectorOrigin.x,groundIn<1e10?position.y-groundIn:-10000.,position.z+sectorOrigin.y);gl_Position=matrix*vec4(p,1.);
  roofEdge=vec3(1.);
  if(uRoofInkDpr>0.){
    layer=floor(layerIn);
    int mask=int((layerIn-layer)*8.);
    roofEdge=vec3(equal(ivec3(mask)&ivec3(1,2,4),ivec3(0)));
  }
}`,bt=`#version 300 es
precision highp float;
in vec3 n; in vec3 wp; in vec2 uv; flat in float layer; in vec3 facadePosition; flat in float litWindow;
in vec3 roofEdge;
uniform float uRoofInkDpr;
uniform vec3 material;
uniform vec3 tint;
uniform int recolored;
uniform int useTex;
uniform float softFrom;
uniform highp sampler2DArray albedoTex;
uniform highp sampler2DArray normalTex;
out vec4 color;
${z}
${D}
void main(){
  vec3 N=normalize(n), dp1=dFdx(wp), dp2=dFdy(wp);
  if(dot(N,normalize(cross(dp1,dp2)))<0.) N=-N;
  vec2 duv1=dFdx(uv), duv2=dFdy(uv);
  float l=max(layer,0.);
  vec3 albedo=texture(albedoTex,vec3(uv,l)).rgb, tn=texture(normalTex,vec3(uv,l)).xyz*2.-1.;
  if(useTex==2&&layer>=0.){
    // Natural: a second sample, rotated and rescaled, fades in over the first so the tile never repeats on a grid;
    // roads and places (layers from softFrom) keep half their contrast; the mip mean takes over with distance.
    vec2 uv2=vec2(uv.x*.8660254-uv.y*.5,uv.x*.5+uv.y*.8660254)*1.37+vec2(.37,.61);
    float w=.5+.5*sin(dot(uv,vec2(.9,.55)))*sin(dot(uv,vec2(-.52,.95))+1.7);
    vec3 a2=texture(albedoTex,vec3(uv2,l)).rgb, n2=texture(normalTex,vec3(uv2,l)).xyz*2.-1.;
    n2.xy=vec2(.8660254*n2.x+.5*n2.y,-.5*n2.x+.8660254*n2.y);
    float soft=layer>=softFrom?.5:.85;
    albedo=mix(textureLod(albedoTex,vec3(uv,l),8.).rgb,mix(albedo,a2,w),soft);
    tn=normalize(vec3(mix(tn.xy,n2.xy,w)*soft,mix(tn.z,n2.z,w)));
  }
  vec3 base=material;
  if(useTex>=1&&layer>=0.){
    vec3 dp2perp=cross(dp2,N), dp1perp=cross(N,dp1);
    vec3 T=dp2perp*duv1.x+dp1perp*duv2.x, B=dp2perp*duv1.y+dp1perp*duv2.y;
    float invmax=inversesqrt(max(max(dot(T,T),dot(B,B)),1e-20));
    base=recolored==1?clamp(mix(material,albedo*tint,.65),0.,1.):albedo*tint;
    N=normalize(mat3(T*invmax,-B*invmax,N)*normalize(tn));
  }
  float light=buildingLight(N);vec3 rgb=buildingNight(base*light*baseOcclusion(n,facadePosition),facadePosition,litWindow>.5,0.);
  if(uRoofInkDpr>0.) rgb*=1.-roofInk(roofEdge,dp1,dp2,uRoofInkDpr,vec3(.32),.38,vec2(1.5,4.));
  color=vec4(buildingCave(rgb,facadePosition,litWindow>.5,N),1.);
}`,yt=Math.min(...Object.entries(tt.road).filter(([l])=>l!=="wall").map(([,l])=>l));function S(l,e,r){const o=l.createProgram();for(const[t,s]of[[l.VERTEX_SHADER,e],[l.FRAGMENT_SHADER,r]]){const i=l.createShader(t);if(l.shaderSource(i,s),l.compileShader(i),!l.getShaderParameter(i,l.COMPILE_STATUS)){const a=l.getShaderInfoLog(i);throw l.deleteShader(i),l.deleteProgram(o),new Error(`Bâtiments 3D : ${a}`)}l.attachShader(o,i),l.deleteShader(i)}if(l.linkProgram(o),!l.getProgramParameter(o,l.LINK_STATUS)){const t=l.getProgramInfoLog(o);throw l.deleteProgram(o),new Error(`Bâtiments 3D : ${t}`)}return o}function _(l,e,r,o){let t=0,s=o;for(let i=0;i<3;i++){if(Math.abs(e[i])<1e-12){if(l[i]<r[i]||l[i]>r[i+3])return!1;continue}const a=(r[i]-l[i])/e[i],c=(r[i+3]-l[i])/e[i];if(t=Math.max(t,Math.min(a,c)),s=Math.min(s,Math.max(a,c)),s<t)return!1}return!0}const F=(l,e=!0)=>l.cave?[e?1:2,e?l.cave.light:.08,l.cave.fog[0],l.cave.fog[1]]:[0,1,1e9,2e9];class wt{constructor(e,r){this.gl=e,this.onTexturesReady=r}night=!1;lightsOn=!1;sectors=[];houseAtlas;crafted=!1;colorProgram;lastDraw={drawCalls:0,sectors:0,triangles:0};texProgram;grove;groveProgram;groveUniforms;textures;texturesRequested=!1;source;appearance={style:"cartographic",diagnostic:"none"};appearanceKey="";snowAltitudes=new Map;tick=0;index=new Map;setScene(e,r){this.night=H(r.ambience).moonlight,this.lightsOn=r.lightsOn??this.night,r={...r,ambience:void 0,lightsOn:void 0};const o=JSON.stringify(r)+G();if(this.source===e&&this.appearanceKey===o)return;this.clear(),this.source=e,e&&this.setGrove(e.grove),this.appearance={...r},this.appearanceKey=o;const t=B(r);this.crafted&&!t&&this.releaseHouseAtlas(),this.crafted=t,this.snowAltitudes=V(e?.buildings??[]);const s=new Map;for(const i of e?.buildings??[]){const a=I(i,this.crafted),c=A(i)?{x:(a[0]+a[3])/2,y:(a[1]+a[4])/2}:i.transform.origin,n=Z(i),d=[Math.floor(c.x/E)*E,Math.floor(c.y/E)*E],u=`${d}${n?"/yard":""}`;let f=s.get(u);f||(f={origin:d,entries:[],bounds:[1/0,1/0,1/0,-1/0,-1/0,-1/0],width:0,featureLodEligible:!1,overview:!1,shown:!1,yard:n},s.set(u,f)),f.entries.push({building:i,bounds:a}),f.featureLodEligible||=!A(i)&&M(i.structural_features),f.width+=n?1:Math.max(1,Math.min(a[3]-a[0],a[4]-a[1]));for(let h=0;h<3;h++)f.bounds[h]=Math.min(f.bounds[h],a[h]),f.bounds[h+3]=Math.max(f.bounds[h+3],a[h+3])}this.sectors=[...s.values()];for(const i of this.sectors)i.width/=i.entries.length;this.index=new Map(this.sectors.flatMap(i=>i.entries.map(a=>[a.building.id,i])))}replaceBuildings(e){const r=new Set,o=[];for(const t of e){const s=this.index.get(t.id),i=s?.entries.find(a=>a.building.id===t.id);if(!s||!i){o.push(t.id);continue}i.building=t,i.bounds=I(t,this.crafted),r.add(s)}for(const t of r){t.bounds=[1/0,1/0,1/0,-1/0,-1/0,-1/0],t.width=0,t.featureLodEligible=!1;for(const{building:s,bounds:i}of t.entries){t.featureLodEligible||=!A(s)&&M(s.structural_features),t.width+=Math.max(1,Math.min(i[3]-i[0],i[4]-i[1]));for(let a=0;a<3;a++)t.bounds[a]=Math.min(t.bounds[a],i[a]),t.bounds[a+3]=Math.max(t.bounds[a+3],i[a+3])}t.width/=t.entries.length,this.release(t)}return o}replacedBuildings(){const e=new Map(this.source?.buildings.map(r=>[r.id,r]));return this.sectors.flatMap(r=>r.entries.filter(o=>o.building!==e.get(o.building.id)).map(o=>o.building))}prepare(e,r,o,t){this.release(e);const s={appearance:this.appearance,roofInk:!!this.appearance.edges,materials:this.source?.materials??[],snowAltitudes:this.snowAltitudes},i=[];for(const a of lt(e.entries.map(c=>this.drawBuilding(c.building)),e.origin,s,r,o,t)){const c={color:a.color,tint:a.tint,recolored:a.recolored,values:[],count:0,stride:a.stride,vcolor:a.vcolor,palette:a.palette};this.upload(c,a.data),c.count=a.data.length/c.stride,i.push(c)}i.sort((a,c)=>Number(a.snow)-Number(c.snow)),e.cached={overview:r,featureLod:o,yardLevel:t,batches:i,used:this.tick}}upload(e,r){const o=this.gl;e.vao=o.createVertexArray(),e.buffer=o.createBuffer(),o.bindVertexArray(e.vao),o.bindBuffer(o.ARRAY_BUFFER,e.buffer),o.bufferData(o.ARRAY_BUFFER,r,o.STATIC_DRAW),o.enableVertexAttribArray(0),o.vertexAttribPointer(0,3,o.FLOAT,!1,e.stride*4,0),o.enableVertexAttribArray(1),o.vertexAttribPointer(1,3,o.FLOAT,!1,e.stride*4,12),e.vcolor?(o.enableVertexAttribArray(2),o.vertexAttribPointer(2,3,o.FLOAT,!1,40,24)):(o.enableVertexAttribArray(2),o.vertexAttribPointer(2,2,o.FLOAT,!1,40,24),o.enableVertexAttribArray(3),o.vertexAttribPointer(3,1,o.FLOAT,!1,40,32)),o.enableVertexAttribArray(4),o.vertexAttribPointer(4,1,o.FLOAT,!1,40,36),o.bindVertexArray(null)}uploadTextures(e){this.textures=X(this.gl,e,!1)}draw(e){const r=performance.now();let o=!1,t=0;if(!this.sectors.length&&!this.source?.grove)return!1;++this.tick;const s=!!this.appearance.textured&&!Y(this.appearance.roof);s&&!this.texturesRequested&&(this.texturesRequested=!0,q().then(n=>{this.sectors.length&&(this.uploadTextures(n),this.onTexturesReady?.())},n=>{this.texturesRequested=!1,console.warn("Matières texturées indisponibles",n)}));const i={drawCalls:0,sectors:0,triangles:0},a=[];for(const n of this.sectors){n.shown=!1;const d=n.bounds,u=[(d[0]+d[3])/2-e.cameraX,(d[2]+d[5])/2*e.exaggeration-e.targetHeight,(d[1]+d[4])/2-e.cameraY],f=Math.hypot(d[3]-d[0],(d[5]-d[2])*e.exaggeration,d[4]-d[1])/2,h=e.matrix,g=h[3]*u[0]+h[7]*u[1]+h[11]*u[2]+h[15];if(g>f&&f*e.focal/g<.35)continue;let m=!1;for(const x of[0,1,2])for(const T of[-1,1]){const b=[h[3]+T*h[x],h[7]+T*h[4+x],h[11]+T*h[8+x],h[15]+T*h[12+x]];b[0]*u[0]+b[1]*u[1]+b[2]*u[2]+b[3]<-f*Math.hypot(b[0],b[1],b[2])&&(m=!0)}if(m)continue;const y=n.width*e.focal/Math.max(1,g-f),p=n.yard?$(y,n.cached?.yardLevel):void 0,v=p!==void 0?p>0:n.cached?.overview?y<10:y<7,w=v&&n.featureLodEligible?W(h,u,f,e.focal):void 0,L=w===void 0?void 0:K(w,e.exaggeration,n.cached?.featureLod);if(!n.cached||n.cached.overview!==v||n.cached.yardLevel!==p||!j(n.cached.featureLod,L))if(t&&performance.now()-r>8){if(o=!0,!n.cached)continue}else this.prepare(n,v,L,p),++t;n.shown=!0,n.overview=n.cached.overview,n.cached.used=this.tick;for(const x of n.cached.batches)i.drawCalls++,i.triangles+=x.count/3;i.sectors++,a.push(n)}this.crafted&&a.length&&!this.prepareHouseAtlas()&&(o=!0),this.render(e,a,s),this.source?.grove&&(o=this.drawGrove(e,i)||o),this.lastDraw=i;let c=this.sectors.reduce((n,d)=>n+(d.cached?.batches.reduce((u,f)=>u+f.count*f.stride*4,0)??0),0);if(c>R){for(const n of this.sectors.filter(d=>d.cached&&!d.shown).sort((d,u)=>d.cached.used-u.cached.used))if(c-=n.cached.batches.reduce((d,u)=>d+u.count*u.stride*4,0),this.release(n),c<=R)break}return o}roofInkDpr(e){return this.appearance.edges?e.dpr??1:0}drawBuilding(e){return this.appearance.roof==="minimal"?ct(e,!0):e}prepareHouseAtlas(){return(this.houseAtlas??=new et(this.gl)).step()}setGrove(e){if(!e){this.grove?.set(void 0);return}const r=this.gl,o=this.grove??=new dt(r);o.set(e),o.step(1/0),this.groveProgram??=ut(r,mt,O)}drawGrove(e,r){const o=this.gl,t=this.groveProgram;if(!this.groveUniforms&&!ft(o,t,"Town grove"))return!0;const s=this.groveUniforms??=gt(o,t,vt);o.useProgram(t),o.uniformMatrix4fv(s.matrix,!1,e.matrix),o.uniform1f(s.exaggeration,e.exaggeration),o.uniform1i(s.uNight,e.cave||!this.night?0:this.lightsOn?1:2),o.uniform4fv(s.uCave,F(e,this.lightsOn)),o.uniform3fv(s.uCaveEye,e.cave?.eye??[0,0,0]);for(const i of this.grove.blocks){if(!Lt(i.block,e))continue;const[a,c]=i.block.origin;o.uniform3f(s.offset,a-e.cameraX,-e.targetHeight,c-e.cameraY),o.uniform2f(s.sectorOrigin,a,c),r.triangles+=this.grove.draw(i),r.drawCalls+=i.lobes?2:1}return o.bindVertexArray(null),!1}render(e,r,o){const t=this.gl,s=o?this.texProgram??=S(t,xt,bt):void 0,i=s??(this.colorProgram??=S(t,pt,O));t.useProgram(i),t.enable(t.DEPTH_TEST),t.depthMask(!0),t.disable(t.BLEND),t.disable(t.CULL_FACE),s&&(t.uniform1i(t.getUniformLocation(i,"useTex"),this.textures?2:0),t.uniform1f(t.getUniformLocation(i,"softFrom"),yt),t.uniform1i(t.getUniformLocation(i,"albedoTex"),10),t.uniform1i(t.getUniformLocation(i,"normalTex"),11),t.activeTexture(t.TEXTURE0+10),t.bindTexture(t.TEXTURE_2D_ARRAY,this.textures?.albedo??null),t.activeTexture(t.TEXTURE0+11),t.bindTexture(t.TEXTURE_2D_ARRAY,this.textures?.normal??null),t.activeTexture(t.TEXTURE0)),!s&&this.crafted&&(t.uniform1f(t.getUniformLocation(i,"uHouseSurfaceReady"),this.houseAtlas?.ready??0),t.uniform1i(t.getUniformLocation(i,"uHouseSurface"),10),t.activeTexture(t.TEXTURE0+10),t.bindTexture(t.TEXTURE_2D_ARRAY,this.houseAtlas?.texture??null),t.activeTexture(t.TEXTURE0)),t.uniformMatrix4fv(t.getUniformLocation(i,"matrix"),!1,e.matrix),t.uniform1f(t.getUniformLocation(i,"exaggeration"),e.exaggeration),t.uniform1f(t.getUniformLocation(i,"uRoofInkDpr"),this.roofInkDpr(e)),t.uniform1i(t.getUniformLocation(i,"uNight"),e.cave||!this.night?0:this.lightsOn?1:2),t.uniform4fv(t.getUniformLocation(i,"uCave"),F(e,this.lightsOn)),t.uniform3fv(t.getUniformLocation(i,"uCaveEye"),e.cave?.eye??[0,0,0]);for(const a of r){t.uniform3f(t.getUniformLocation(i,"offset"),a.origin[0]-e.cameraX,-e.targetHeight,a.origin[1]-e.cameraY),t.uniform2f(t.getUniformLocation(i,"sectorOrigin"),a.origin[0],a.origin[1]);for(const c of a.cached.batches)c.snow?(t.enable(t.POLYGON_OFFSET_FILL),t.polygonOffset(-1,-2)):t.disable(t.POLYGON_OFFSET_FILL),s&&(t.uniform3fv(t.getUniformLocation(i,"material"),c.color),t.uniform3fv(t.getUniformLocation(i,"tint"),c.tint),t.uniform1i(t.getUniformLocation(i,"recolored"),c.recolored?1:0)),t.bindVertexArray(c.vao),t.drawArrays(t.TRIANGLES,0,c.count)}t.disable(t.POLYGON_OFFSET_FILL),t.bindVertexArray(null),!s&&this.crafted&&(t.activeTexture(t.TEXTURE0+10),t.bindTexture(t.TEXTURE_2D_ARRAY,null),t.activeTexture(t.TEXTURE0))}pick(e,r){let o=1/0,t;for(const s of this.sectors)if(s.shown&&_(e,r,s.bounds,o))for(const i of s.entries)_(e,r,i.bounds,o)&&J(this.drawBuilding(i.building),a=>{const c=Q(e,r,a.points);c!==null&&c<o&&(o=c,t=i.building.id)},s.overview,s.cached?.featureLod,s.cached?.yardLevel,!1,this.crafted);return{id:t,distance:o}}release(e){for(const r of e.cached?.batches??[])this.releaseBatch(r);e.cached=void 0}releaseBatch(e){this.gl.deleteBuffer(e.buffer),this.gl.deleteVertexArray(e.vao)}clear(){for(const e of this.sectors)this.release(e);this.sectors=[],this.index.clear()}dispose(){this.clear(),this.disposeBackend(),this.source=void 0}releaseHouseAtlas(){this.houseAtlas?.dispose(),this.houseAtlas=void 0}disposeBackend(){const e=this.gl;this.releaseHouseAtlas(),this.colorProgram&&e.deleteProgram(this.colorProgram),this.texProgram&&e.deleteProgram(this.texProgram),this.groveProgram&&e.deleteProgram(this.groveProgram),this.grove?.drop(),this.textures&&(e.deleteTexture(this.textures.albedo),e.deleteTexture(this.textures.normal))}}function Lt(l,e){const[r,o,t,s,i,a]=l.bounds,c=e.exaggeration,n=e.matrix,d=Math.min(t,t*c),u=Math.max(a,a*c),f=(r+s)/2-e.cameraX,h=(d+u)/2-e.targetHeight,g=(o+i)/2-e.cameraY,m=Math.hypot(s-r,u-d,i-o)/2,y=n[3]*f+n[7]*h+n[11]*g+n[15];if(e.focal<Math.max(1,y-m)*.12)return!1;for(let p=0;p<3;p++)for(let v=-1;v<=1;v+=2){const w=n[3]+v*n[p],L=n[7]+v*n[4+p],x=n[11]+v*n[8+p];if(w*f+L*h+x*g+n[15]+v*n[12+p]<-m*Math.hypot(w,L,x))return!1}return!0}const P=.7,Tt=.32,U=.08,N=1.45,k=l=>{const e=1/Math.max(1e-12,Math.hypot(...l));return[l[0]*e,l[1]*e,l[2]*e]},C=(l,e)=>[l[1]*e[2]-l[2]*e[1],l[2]*e[0]-l[0]*e[2],l[0]*e[1]-l[1]*e[0]];function Et(l,e,r,o){const t=k(l),s=k(C([0,1,0],t)),i=C(t,s),a=h=>-(h[0]*l[0]+h[1]*l[1]+h[2]*l[2]),c=[s[0],i[0],t[0],0,s[1],i[1],t[1],0,s[2],i[2],t[2],0,a(s),a(i),a(t),1],n=1/Math.tan(P/2),d=1/(r-o),u=[n/e,0,0,0,0,n,0,0,0,0,(o+r)*d,-1,0,0,2*o*r*d,0],f=new Float32Array(16);for(let h=0;h<4;h++)for(let g=0;g<4;g++)for(let m=0;m<4;m++)f[h*4+g]+=u[m*4+g]*c[h*4+m];return f}function At(l,e,r){const o=Math.atan(Math.tan(P/2)*Math.min(1,e)),t=Math.max(l*1.15,l/Math.sin(o)*1.1*r);return{distance:t,near:Math.max(t-l*1.1,.01),far:t+l*1.1}}class te{constructor(e,r){this.canvas=e,this.onError=r;const o=e.getContext("webgl2",{antialias:!0,premultipliedAlpha:!0});if(!o)throw new Error("WebGL2 is unavailable.");this.gl=o,this.pass=new wt(o,()=>this.request());const t=this.abort.signal;this.resize=new ResizeObserver(()=>this.updateVisibility()),this.resize.observe(e),this.intersection=new IntersectionObserver(([i])=>{this.visible=i.isIntersecting,this.updateVisibility()}),this.intersection.observe(e),document.addEventListener("visibilitychange",()=>this.updateVisibility(),{signal:t}),e.addEventListener("webglcontextlost",()=>this.onError(new Error("The WebGL context was lost.")),{signal:t}),e.addEventListener("pointerdown",i=>{i.button!==0||this.drag||(this.drag={id:i.pointerId,x:i.clientX,y:i.clientY},e.setPointerCapture(i.pointerId))},{signal:t}),e.addEventListener("pointermove",i=>{this.drag?.id===i.pointerId&&(this.yaw-=(i.clientX-this.drag.x)*.01,this.pitch=Math.min(N,Math.max(U,this.pitch+(i.clientY-this.drag.y)*.01)),this.drag={id:i.pointerId,x:i.clientX,y:i.clientY},this.request())},{signal:t});const s=i=>{this.drag?.id===i.pointerId&&(this.drag=void 0,this.last=0,this.request())};e.addEventListener("pointerup",s,{signal:t}),e.addEventListener("pointercancel",s,{signal:t}),e.addEventListener("lostpointercapture",s,{signal:t}),e.addEventListener("wheel",i=>{i.preventDefault(),this.zoom=Math.min(3,Math.max(.35,this.zoom*Math.exp(i.deltaY*.001))),this.request()},{signal:t,passive:!1})}gl;pass;abort=new AbortController;resize;intersection;frame=0;last=0;yaw=.7;pitch=.42;zoom=1;drag;target;scene;appearanceKey="";crafted=!1;identity;visible=!1;spinning=!0;show(e,r,o=e?.buildings[0]?.id){const t=JSON.stringify(r)+G();if(e===this.scene&&t===this.appearanceKey&&o===this.identity)return;this.pass.setScene(e,r),this.appearanceKey=t;const s=B(r);if(e!==this.scene||s!==this.crafted){this.scene=e,this.crafted=s;const i=[1/0,1/0,1/0,-1/0,-1/0,-1/0];for(const a of e?.buildings??[]){const c=I(a,s);if(c.every(Number.isFinite))for(let n=0;n<3;n++)i[n]=Math.min(i[n],c[n]),i[n+3]=Math.max(i[n+3],c[n+3])}this.target=Number.isFinite(i[0])?{x:(i[0]+i[3])/2,y:(i[1]+i[4])/2,z:(i[2]+i[5])/2,radius:Math.max(.1,Math.hypot(i[3]-i[0],i[4]-i[1],i[5]-i[2])/2)}:void 0}o!==this.identity&&(this.zoom=1,this.last=0),this.identity=o,this.request()}get orbit(){return{yaw:this.yaw,pitch:this.pitch}}set orbit({yaw:e,pitch:r}){this.yaw=e,this.pitch=Math.min(N,Math.max(U,r)),this.request()}setSpinning(e){e!==this.spinning&&(this.spinning=e,this.last=0,e&&this.request())}canDraw(){return this.visible&&!document.hidden&&!this.abort.signal.aborted&&this.canvas.clientWidth>0&&this.canvas.clientHeight>0}updateVisibility(){this.canDraw()?this.request():(this.cancelFrame(),this.drag=void 0)}cancelFrame(){cancelAnimationFrame(this.frame),this.frame=0,this.last=0}request(){!this.frame&&this.canDraw()&&(this.frame=requestAnimationFrame(e=>{try{this.draw(e)}catch(r){this.onError(r)}}))}draw(e){if(this.frame=0,!this.canDraw()){this.last=0;return}const r=this.gl,o=this.canvas,t=Math.min(2,devicePixelRatio||1),s=Math.round(o.clientWidth*t),i=Math.round(o.clientHeight*t);if(!s||!i){this.last=0;return}(o.width!==s||o.height!==i)&&(o.width=s,o.height=i);const a=this.last?Math.min(.1,(e-this.last)/1e3):0;this.last=e,this.spinning&&!this.drag&&(this.yaw+=a*Tt),r.viewport(0,0,s,i),r.clearColor(0,0,0,0),r.clear(r.COLOR_BUFFER_BIT|r.DEPTH_BUFFER_BIT);let c=!1;if(this.target){const n=this.target,d=s/i,{distance:u,near:f,far:h}=At(n.radius,d,this.zoom),g=[Math.sin(this.yaw)*Math.cos(this.pitch)*u,Math.sin(this.pitch)*u,Math.cos(this.yaw)*Math.cos(this.pitch)*u],m={matrix:Et(g,d,f,h),cameraX:n.x,cameraY:n.y,targetHeight:n.z,exaggeration:1,focal:i/(2*Math.tan(P/2)),distance:u,dpr:t};c=this.pass.draw(m)}this.target&&(this.spinning&&!this.drag||c)?this.request():this.last=0}dispose(){this.abort.signal.aborted||(this.abort.abort(),this.resize.disconnect(),this.intersection.disconnect(),this.cancelFrame(),this.pass.dispose(),this.gl.isContextLost()||this.gl.getExtension("WEBGL_lose_context")?.loseContext())}}export{te as BuildingTurntable,At as buildingOrbit,oe as drawBuildingPlan};
