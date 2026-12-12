import{x as V}from"./cityEmbedOptions-BWZadHUA.js";import{b as P,a as X,c as Y,H as q,G as W,B,R as D,d as $,e as K,f as j,g as J,F as Q}from"./groveBuffers-t4EQN6-W.js";import{ab as Z,ac as ee,ad as M,ae as O,af as te,ag as oe,ah as ie,ai as re,aj as ae,ak as se,n as ne,al as le,L as ce,am as he,an as fe,ao as de}from"./studio-ZdHZWuGB.js";import{A as ue}from"./view-5L9zRjRb.js";import{s as ge,v as me,u as ve}from"./volumes-XrKPYvzy.js";import"./preload-helper-B7SoxsF6.js";import"./camera-KO8qSRlz.js";import"./__vite-browser-external-DpS5aosc.js";import"./terrain-BOYlOC-i.js";import"./webGpuAdapter-CCQpt7QP.js";/*! polygon-clipping 0.15.7
The MIT License (MIT)

Copyright (c) 2018 Mike Fogel <mike@fogel.ca> - covers everything not specially attributed to others below.

Copyright (c) 2016 Alexander Milevski <info@w8r.name> - covers all portions originally part of github:w8r/martinez, from which this project was forked on Febuary 2, 2018.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

*/const pe=`#version 300 es
precision highp float;
precision highp int;
${fe}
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
}`,A=256,_=96*1024*1024,xe=`#version 300 es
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
${J}
void main(){float k=position.y>groundIn+.01?1.:exaggeration;n=normalize(vec3(normal.x,normal.y/k,normal.z));base=uRoofInkDpr>0.?abs(albedo):albedo;facadePosition=vec3(position.x+sectorOrigin.x,groundIn<1e10?position.y-groundIn:-10000.,position.z+sectorOrigin.y);
  roofEdge=uRoofInkDpr>0.?vec3(greaterThanEqual(floatBitsToInt(albedo),ivec3(0))):vec3(1.);
  // The normal's length carries the material class (1 + class / 32); sector-local metres keep the grain's hashes exact.
  float code=floor((length(normal)-1.)*32.+.5);
  houseLayer=floor(code/1024.); materialClass=code-houseLayer*1024.;grainPosition=vec3(position.x,groundIn<1e10?position.y-groundIn:position.y,position.z);
  houseUv=vec3(albedo.xy,albedo.z<0.?albedo.y:100.);
  if(houseLayer>.5)base=houseFaceColor(albedo.z);
${Q}
  gl_Position=matrix*vec4(vec3(position.x,position.y+groundIn*(exaggeration-1.),position.z)+offset,1.);}`,k=`#version 300 es
precision highp float;
in vec3 n; in vec3 base; in vec3 facadePosition; in vec3 grainPosition; flat in float materialClass; flat in float houseLayer; flat in vec3 extra;
in vec3 houseUv;
in vec3 roofEdge;
uniform float uRoofInkDpr;
out vec4 color;
${B}
${$}
${K}
${j}
${D}
void main(){vec3 N=normalize(n);vec3 gx=dFdx(grainPosition),gy=dFdy(grainPosition);float fp=length(abs(gx)+abs(gy));
  // Class 32 marks a lit window (no grain of its own).
  bool lit=materialClass>31.5;float cls=lit?0.:materialClass;
  vec3 albedo=houseLayer>.5?houseSurface(base,houseLayer,N,grainPosition,houseUv):materialGrain(base,cls,N,grainPosition,fp);
  if(extra.x>.5&&extra.x<15.5&&uCave.x<.5){vec4 snow=roofSnow(extra.x,N,grainPosition,fp);albedo=mix(albedo,snow.rgb,snow.a);}
  float light=buildingLight(N);vec3 rgb=buildingNight(albedo*light*baseOcclusion(n,facadePosition),facadePosition,lit,wallGlow(extra,N,grainPosition,facadePosition.y,fp));
  if(uRoofInkDpr>0.) rgb*=1.-roofInk(roofEdge,gx,gy,uRoofInkDpr,vec3(.32),.38,vec2(1.5,4.));
  color=vec4(buildingCave(rgb,facadePosition,lit,N),1.);}`,be=["matrix","exaggeration","offset","sectorOrigin","uNight","uCave","uCaveEye"],ye=`#version 300 es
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
}`,we=`#version 300 es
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
${B}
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
}`,Le=Math.min(...Object.entries(he.road).filter(([n])=>n!=="wall").map(([,n])=>n));function F(n,e,a){const o=n.createProgram();for(const[t,r]of[[n.VERTEX_SHADER,e],[n.FRAGMENT_SHADER,a]]){const i=n.createShader(t);if(n.shaderSource(i,r),n.compileShader(i),!n.getShaderParameter(i,n.COMPILE_STATUS)){const s=n.getShaderInfoLog(i);throw n.deleteShader(i),n.deleteProgram(o),new Error(`Bâtiments 3D : ${s}`)}n.attachShader(o,i),n.deleteShader(i)}if(n.linkProgram(o),!n.getProgramParameter(o,n.LINK_STATUS)){const t=n.getProgramInfoLog(o);throw n.deleteProgram(o),new Error(`Bâtiments 3D : ${t}`)}return o}function U(n,e,a,o){let t=0,r=o;for(let i=0;i<3;i++){if(Math.abs(e[i])<1e-12){if(n[i]<a[i]||n[i]>a[i+3])return!1;continue}const s=(a[i]-n[i])/e[i],c=(a[i+3]-n[i])/e[i];if(t=Math.max(t,Math.min(s,c)),r=Math.min(r,Math.max(s,c)),r<t)return!1}return!0}const C=(n,e=!0)=>n.cave?[e?1:2,e?n.cave.light:.08,n.cave.fog[0],n.cave.fog[1]]:[0,1,1e9,2e9];class Te{constructor(e,a){this.gl=e,this.onTexturesReady=a}night=!1;lightsOn=!1;sectors=[];houseAtlas;crafted=!1;colorProgram;lastDraw={drawCalls:0,sectors:0,triangles:0};texProgram;grove;groveProgram;groveUniforms;textures;texturesRequested=!1;source;appearance={style:"cartographic",diagnostic:"none"};appearanceKey="";snowAltitudes=new Map;tick=0;index=new Map;setScene(e,a){this.night=V(a.ambience).moonlight,this.lightsOn=a.lightsOn??this.night,a={...a,ambience:void 0,lightsOn:void 0};const o=JSON.stringify(a)+ue();if(this.source===e&&this.appearanceKey===o)return;this.clear(),this.source=e,e&&this.setGrove(e.grove),this.appearance={...a},this.appearanceKey=o;const t=Z(a);this.crafted&&!t&&this.releaseHouseAtlas(),this.crafted=t,this.snowAltitudes=ee(e?.buildings??[]);const r=new Map;for(const i of e?.buildings??[]){const s=P(i,this.crafted),c=M(i)?{x:(s[0]+s[3])/2,y:(s[1]+s[4])/2}:i.transform.origin,l=ce(i),f=[Math.floor(c.x/A)*A,Math.floor(c.y/A)*A],u=`${f}${l?"/yard":""}`;let d=r.get(u);d||(d={origin:f,entries:[],bounds:[1/0,1/0,1/0,-1/0,-1/0,-1/0],width:0,featureLodEligible:!1,overview:!1,shown:!1,yard:l},r.set(u,d)),d.entries.push({building:i,bounds:s}),d.featureLodEligible||=!M(i)&&O(i.structural_features),d.width+=l?1:Math.max(1,Math.min(s[3]-s[0],s[4]-s[1]));for(let h=0;h<3;h++)d.bounds[h]=Math.min(d.bounds[h],s[h]),d.bounds[h+3]=Math.max(d.bounds[h+3],s[h+3])}this.sectors=[...r.values()];for(const i of this.sectors)i.width/=i.entries.length;this.index=new Map(this.sectors.flatMap(i=>i.entries.map(s=>[s.building.id,i])))}replaceBuildings(e){const a=new Set,o=[];for(const t of e){const r=this.index.get(t.id),i=r?.entries.find(s=>s.building.id===t.id);if(!r||!i){o.push(t.id);continue}i.building=t,i.bounds=P(t,this.crafted),a.add(r)}for(const t of a){t.bounds=[1/0,1/0,1/0,-1/0,-1/0,-1/0],t.width=0,t.featureLodEligible=!1;for(const{building:r,bounds:i}of t.entries){t.featureLodEligible||=!M(r)&&O(r.structural_features),t.width+=Math.max(1,Math.min(i[3]-i[0],i[4]-i[1]));for(let s=0;s<3;s++)t.bounds[s]=Math.min(t.bounds[s],i[s]),t.bounds[s+3]=Math.max(t.bounds[s+3],i[s+3])}t.width/=t.entries.length,this.release(t)}return o}replacedBuildings(){const e=new Map(this.source?.buildings.map(a=>[a.id,a]));return this.sectors.flatMap(a=>a.entries.filter(o=>o.building!==e.get(o.building.id)).map(o=>o.building))}prepare(e,a,o,t){this.release(e);const r={appearance:this.appearance,roofInk:!!this.appearance.edges,materials:this.source?.materials??[],snowAltitudes:this.snowAltitudes},i=[];for(const s of X(e.entries.map(c=>this.drawBuilding(c.building)),e.origin,r,a,o,t)){const c={color:s.color,tint:s.tint,recolored:s.recolored,values:[],count:0,stride:s.stride,vcolor:s.vcolor,palette:s.palette};this.upload(c,s.data),c.count=s.data.length/c.stride,i.push(c)}i.sort((s,c)=>Number(s.snow)-Number(c.snow)),e.cached={overview:a,featureLod:o,yardLevel:t,batches:i,used:this.tick}}upload(e,a){const o=this.gl;e.vao=o.createVertexArray(),e.buffer=o.createBuffer(),o.bindVertexArray(e.vao),o.bindBuffer(o.ARRAY_BUFFER,e.buffer),o.bufferData(o.ARRAY_BUFFER,a,o.STATIC_DRAW),o.enableVertexAttribArray(0),o.vertexAttribPointer(0,3,o.FLOAT,!1,e.stride*4,0),o.enableVertexAttribArray(1),o.vertexAttribPointer(1,3,o.FLOAT,!1,e.stride*4,12),e.vcolor?(o.enableVertexAttribArray(2),o.vertexAttribPointer(2,3,o.FLOAT,!1,40,24)):(o.enableVertexAttribArray(2),o.vertexAttribPointer(2,2,o.FLOAT,!1,40,24),o.enableVertexAttribArray(3),o.vertexAttribPointer(3,1,o.FLOAT,!1,40,32)),o.enableVertexAttribArray(4),o.vertexAttribPointer(4,1,o.FLOAT,!1,40,36),o.bindVertexArray(null)}uploadTextures(e){this.textures=te(this.gl,e,!1)}draw(e){const a=performance.now();let o=!1,t=0;if(!this.sectors.length&&!this.source?.grove)return!1;++this.tick;const r=!!this.appearance.textured&&this.appearance.roof!=="crafted";r&&!this.texturesRequested&&(this.texturesRequested=!0,oe().then(l=>{this.sectors.length&&(this.uploadTextures(l),this.onTexturesReady?.())},l=>{this.texturesRequested=!1,console.warn("Matières texturées indisponibles",l)}));const i={drawCalls:0,sectors:0,triangles:0},s=[];for(const l of this.sectors){l.shown=!1;const f=l.bounds,u=[(f[0]+f[3])/2-e.cameraX,(f[2]+f[5])/2*e.exaggeration-e.targetHeight,(f[1]+f[4])/2-e.cameraY],d=Math.hypot(f[3]-f[0],(f[5]-f[2])*e.exaggeration,f[4]-f[1])/2,h=e.matrix,m=h[3]*u[0]+h[7]*u[1]+h[11]*u[2]+h[15];if(m>d&&d*e.focal/m<.35)continue;let x=!1;for(const b of[0,1,2])for(const E of[-1,1]){const g=[h[3]+E*h[b],h[7]+E*h[4+b],h[11]+E*h[8+b],h[15]+E*h[12+b]];g[0]*u[0]+g[1]*u[1]+g[2]*u[2]+g[3]<-d*Math.hypot(g[0],g[1],g[2])&&(x=!0)}if(x)continue;const T=l.width*e.focal/Math.max(1,m-d),v=l.yard?ie(T,l.cached?.yardLevel):void 0,p=v!==void 0?v>0:l.cached?.overview?T<10:T<7,y=p&&l.featureLodEligible?re(h,u,d,e.focal):void 0,w=y===void 0?void 0:ae(y,e.exaggeration,l.cached?.featureLod);if(!l.cached||l.cached.overview!==p||l.cached.yardLevel!==v||!se(l.cached.featureLod,w))if(t&&performance.now()-a>8){if(o=!0,!l.cached)continue}else this.prepare(l,p,w,v),++t;l.shown=!0,l.overview=l.cached.overview,l.cached.used=this.tick;for(const b of l.cached.batches)i.drawCalls++,i.triangles+=b.count/3;i.sectors++,s.push(l)}this.crafted&&s.length&&!this.prepareHouseAtlas()&&(o=!0),this.render(e,s,r),this.source?.grove&&(o=this.drawGrove(e,i)||o),this.lastDraw=i;let c=this.sectors.reduce((l,f)=>l+(f.cached?.batches.reduce((u,d)=>u+d.count*d.stride*4,0)??0),0);if(c>_){for(const l of this.sectors.filter(f=>f.cached&&!f.shown).sort((f,u)=>f.cached.used-u.cached.used))if(c-=l.cached.batches.reduce((f,u)=>f+u.count*u.stride*4,0),this.release(l),c<=_)break}return o}roofInkDpr(e){return this.appearance.edges?e.dpr??1:0}drawBuilding(e){return this.appearance.roof==="minimal"?Y(e,!0):e}prepareHouseAtlas(){return(this.houseAtlas??=new q(this.gl)).step()}setGrove(e){if(!e){this.grove?.set(void 0);return}const a=this.gl,o=this.grove??=new W(a);o.set(e),o.step(1/0),this.groveProgram??=ge(a,pe,k)}drawGrove(e,a){const o=this.gl,t=this.groveProgram;if(!this.groveUniforms&&!me(o,t,"Town grove"))return!0;const r=this.groveUniforms??=ve(o,t,be);o.useProgram(t),o.uniformMatrix4fv(r.matrix,!1,e.matrix),o.uniform1f(r.exaggeration,e.exaggeration),o.uniform1i(r.uNight,e.cave||!this.night?0:this.lightsOn?1:2),o.uniform4fv(r.uCave,C(e,this.lightsOn)),o.uniform3fv(r.uCaveEye,e.cave?.eye??[0,0,0]);for(const i of this.grove.blocks){if(!Ee(i.block,e))continue;const[s,c]=i.block.origin;o.uniform3f(r.offset,s-e.cameraX,-e.targetHeight,c-e.cameraY),o.uniform2f(r.sectorOrigin,s,c),a.triangles+=this.grove.draw(i),a.drawCalls+=i.lobes?2:1}return o.bindVertexArray(null),!1}render(e,a,o){const t=this.gl,r=o?this.texProgram??=F(t,ye,we):void 0,i=r??(this.colorProgram??=F(t,xe,k));t.useProgram(i),t.enable(t.DEPTH_TEST),t.depthMask(!0),t.disable(t.BLEND),t.disable(t.CULL_FACE),r&&(t.uniform1i(t.getUniformLocation(i,"useTex"),this.textures?2:0),t.uniform1f(t.getUniformLocation(i,"softFrom"),Le),t.uniform1i(t.getUniformLocation(i,"albedoTex"),10),t.uniform1i(t.getUniformLocation(i,"normalTex"),11),t.activeTexture(t.TEXTURE0+10),t.bindTexture(t.TEXTURE_2D_ARRAY,this.textures?.albedo??null),t.activeTexture(t.TEXTURE0+11),t.bindTexture(t.TEXTURE_2D_ARRAY,this.textures?.normal??null),t.activeTexture(t.TEXTURE0)),!r&&this.crafted&&(t.uniform1f(t.getUniformLocation(i,"uHouseSurfaceReady"),this.houseAtlas?.ready??0),t.uniform1i(t.getUniformLocation(i,"uHouseSurface"),10),t.activeTexture(t.TEXTURE0+10),t.bindTexture(t.TEXTURE_2D_ARRAY,this.houseAtlas?.texture??null),t.activeTexture(t.TEXTURE0)),t.uniformMatrix4fv(t.getUniformLocation(i,"matrix"),!1,e.matrix),t.uniform1f(t.getUniformLocation(i,"exaggeration"),e.exaggeration),t.uniform1f(t.getUniformLocation(i,"uRoofInkDpr"),this.roofInkDpr(e)),t.uniform1i(t.getUniformLocation(i,"uNight"),e.cave||!this.night?0:this.lightsOn?1:2),t.uniform4fv(t.getUniformLocation(i,"uCave"),C(e,this.lightsOn)),t.uniform3fv(t.getUniformLocation(i,"uCaveEye"),e.cave?.eye??[0,0,0]);for(const s of a){t.uniform3f(t.getUniformLocation(i,"offset"),s.origin[0]-e.cameraX,-e.targetHeight,s.origin[1]-e.cameraY),t.uniform2f(t.getUniformLocation(i,"sectorOrigin"),s.origin[0],s.origin[1]);for(const c of s.cached.batches)c.snow?(t.enable(t.POLYGON_OFFSET_FILL),t.polygonOffset(-1,-2)):t.disable(t.POLYGON_OFFSET_FILL),r&&(t.uniform3fv(t.getUniformLocation(i,"material"),c.color),t.uniform3fv(t.getUniformLocation(i,"tint"),c.tint),t.uniform1i(t.getUniformLocation(i,"recolored"),c.recolored?1:0)),t.bindVertexArray(c.vao),t.drawArrays(t.TRIANGLES,0,c.count)}t.disable(t.POLYGON_OFFSET_FILL),t.bindVertexArray(null),!r&&this.crafted&&(t.activeTexture(t.TEXTURE0+10),t.bindTexture(t.TEXTURE_2D_ARRAY,null),t.activeTexture(t.TEXTURE0))}pick(e,a){let o=1/0,t;for(const r of this.sectors)if(r.shown&&U(e,a,r.bounds,o))for(const i of r.entries)U(e,a,i.bounds,o)&&ne(this.drawBuilding(i.building),s=>{const c=le(e,a,s.points);c!==null&&c<o&&(o=c,t=i.building.id)},r.overview,r.cached?.featureLod,r.cached?.yardLevel,!1,this.crafted);return{id:t,distance:o}}release(e){for(const a of e.cached?.batches??[])this.releaseBatch(a);e.cached=void 0}releaseBatch(e){this.gl.deleteBuffer(e.buffer),this.gl.deleteVertexArray(e.vao)}clear(){for(const e of this.sectors)this.release(e);this.sectors=[],this.index.clear()}dispose(){this.clear(),this.disposeBackend(),this.source=void 0}releaseHouseAtlas(){this.houseAtlas?.dispose(),this.houseAtlas=void 0}disposeBackend(){const e=this.gl;this.releaseHouseAtlas(),this.colorProgram&&e.deleteProgram(this.colorProgram),this.texProgram&&e.deleteProgram(this.texProgram),this.groveProgram&&e.deleteProgram(this.groveProgram),this.grove?.drop(),this.textures&&(e.deleteTexture(this.textures.albedo),e.deleteTexture(this.textures.normal))}}function Ee(n,e){const[a,o,t,r,i,s]=n.bounds,c=e.exaggeration,l=e.matrix,f=Math.min(t,t*c),u=Math.max(s,s*c),d=(a+r)/2-e.cameraX,h=(f+u)/2-e.targetHeight,m=(o+i)/2-e.cameraY,x=Math.hypot(r-a,u-f,i-o)/2,T=l[3]*d+l[7]*h+l[11]*m+l[15];if(e.focal<Math.max(1,T-x)*.12)return!1;for(let v=0;v<3;v++)for(let p=-1;p<=1;p+=2){const y=l[3]+p*l[v],w=l[7]+p*l[4+v],b=l[11]+p*l[8+v];if(y*d+w*h+b*m+l[15]+p*l[12+v]<-x*Math.hypot(y,w,b))return!1}return!0}const I=.7,Ae=.32,Me=.08,Pe=1.45,N=n=>{const e=1/Math.max(1e-12,Math.hypot(...n));return[n[0]*e,n[1]*e,n[2]*e]},z=(n,e)=>[n[1]*e[2]-n[2]*e[1],n[2]*e[0]-n[0]*e[2],n[0]*e[1]-n[1]*e[0]];function Ie(n,e,a,o){const t=N(n),r=N(z([0,1,0],t)),i=z(t,r),s=h=>-(h[0]*n[0]+h[1]*n[1]+h[2]*n[2]),c=[r[0],i[0],t[0],0,r[1],i[1],t[1],0,r[2],i[2],t[2],0,s(r),s(i),s(t),1],l=1/Math.tan(I/2),f=1/(a-o),u=[l/e,0,0,0,0,l,0,0,0,0,(o+a)*f,-1,0,0,2*o*a*f,0],d=new Float32Array(16);for(let h=0;h<4;h++)for(let m=0;m<4;m++)for(let x=0;x<4;x++)d[h*4+m]+=u[x*4+m]*c[h*4+x];return d}class Be{constructor(e,a){this.canvas=e,this.onError=a;const o=e.getContext("webgl2",{antialias:!0,premultipliedAlpha:!0});if(!o)throw new Error("WebGL2 is unavailable.");this.gl=o,this.pass=new Te(o,()=>this.request());const t=this.abort.signal;this.resize=new ResizeObserver(()=>this.request()),this.resize.observe(e),e.addEventListener("webglcontextlost",()=>this.onError(new Error("The WebGL context was lost.")),{signal:t}),e.addEventListener("pointerdown",i=>{this.drag={x:i.clientX,y:i.clientY},e.setPointerCapture(i.pointerId)},{signal:t}),e.addEventListener("pointermove",i=>{this.drag&&(this.yaw-=(i.clientX-this.drag.x)*.01,this.pitch=Math.min(Pe,Math.max(Me,this.pitch+(i.clientY-this.drag.y)*.01)),this.drag={x:i.clientX,y:i.clientY},this.request())},{signal:t});const r=()=>{this.drag=void 0,this.request()};e.addEventListener("pointerup",r,{signal:t}),e.addEventListener("pointercancel",r,{signal:t}),e.addEventListener("wheel",i=>{i.preventDefault(),this.zoom=Math.min(3,Math.max(.35,this.zoom*Math.exp(i.deltaY*.001))),this.request()},{signal:t,passive:!1})}gl;pass;abort=new AbortController;resize;frame=0;last=0;yaw=.7;pitch=.42;zoom=1;drag;target={x:0,y:0,z:0,radius:0};shown=!1;shownId;spinning=!0;show(e,a){this.pass.setScene(e,a);const o=[1/0,1/0,1/0,-1/0,-1/0,-1/0];for(const r of e?.buildings??[]){const i=P(r);for(let s=0;s<3;s++)o[s]=Math.min(o[s],i[s]),o[s+3]=Math.max(o[s+3],i[s+3])}this.shown=Number.isFinite(o[0]),this.shown&&(this.target={x:(o[0]+o[3])/2,y:(o[1]+o[4])/2,z:(o[2]+o[5])/2,radius:Math.max(2,Math.hypot(o[3]-o[0],o[4]-o[1],o[5]-o[2])/2)});const t=e?.buildings[0]?.id;t!==this.shownId&&(this.zoom=1),this.shownId=t,this.request()}setSpinning(e){this.spinning=e,this.request()}request(){!this.frame&&!this.abort.signal.aborted&&(this.frame=requestAnimationFrame(e=>{try{this.draw(e)}catch(a){this.onError(a)}}))}draw(e){this.frame=0;const a=this.gl,o=this.canvas,t=Math.min(2,devicePixelRatio||1),r=Math.round(o.clientWidth*t),i=Math.round(o.clientHeight*t);if(!r||!i){this.last=0;return}(o.width!==r||o.height!==i)&&(o.width=r,o.height=i);const s=this.last?Math.min(.1,(e-this.last)/1e3):0;this.last=e,this.spinning&&!this.drag&&(this.yaw+=s*Ae),a.viewport(0,0,r,i),a.clearColor(0,0,0,0),a.clear(a.COLOR_BUFFER_BIT|a.DEPTH_BUFFER_BIT);let c=!1;if(this.shown){const l=this.target,f=r/i,u=Math.atan(Math.tan(I/2)*Math.min(1,f)),d=l.radius/Math.sin(u)*1.1*this.zoom,h=[Math.sin(this.yaw)*Math.cos(this.pitch)*d,Math.sin(this.pitch)*d,Math.cos(this.yaw)*Math.cos(this.pitch)*d],m={matrix:Ie(h,f,d*.02,d*4),cameraX:l.x,cameraY:l.y,targetHeight:l.z,exaggeration:1,focal:i/(2*Math.tan(I/2)),distance:d,dpr:t};c=this.pass.draw(m)}this.shown&&(this.spinning||c)?this.request():this.last=0}dispose(){this.abort.abort(),this.resize.disconnect(),cancelAnimationFrame(this.frame),this.frame=0,this.pass.dispose(),this.gl.getExtension("WEBGL_lose_context")?.loseContext()}}function De(n,e){const a=Math.min(2,devicePixelRatio||1),o=Math.max(1,Math.round(n.clientWidth*a)),t=Math.max(1,Math.round(n.clientHeight*a));n.width=o,n.height=t;const r=n.getContext("2d");if(!r||(r.clearRect(0,0,o,t),!e))return;const s=[...e.parcel?[e.parcel.outer]:[],...e.footprint.map(g=>g.outer),...(e.roof??[]).map(g=>g.outer)].flat();if(!s.length)return;const c=s.map(g=>g.x),l=s.map(g=>g.y),f=Math.min(...c),u=Math.min(...l),d=Math.max(1,Math.max(...c)-f,Math.max(...l)-u),h=10*a,m=(Math.min(o,t)-2*h)/d,x=(o-(Math.max(...c)-f)*m)/2,T=(t-(Math.max(...l)-u)*m)/2,v=g=>[x+(g.x-f)*m,T+(g.y-u)*m],p=g=>{const L=new Path2D;for(const R of g)for(const G of[R.outer,...R.holes])G.forEach((S,H)=>H?L.lineTo(...v(S)):L.moveTo(...v(S))),L.closePath();return L},y=getComputedStyle(n),w=y.getPropertyValue("--gold").trim()||"#dcb86f",b=y.getPropertyValue("--muted").trim()||"#b0ad9b";if(r.lineJoin="round",e.parcel){r.fillStyle="#ffffff0d",r.strokeStyle=b,r.lineWidth=a,r.setLineDash([4*a,3*a]);const g=p([e.parcel]);r.fill(g,"evenodd"),r.stroke(g),r.setLineDash([])}const E=p(e.footprint);if(r.fillStyle=de(e.function??"domestic"),r.fill(E,"evenodd"),r.strokeStyle="#2b2418",r.lineWidth=1.4*a,r.stroke(E),e.courtyards?.length&&(r.fillStyle="#a3b77e99",r.fill(p(e.courtyards),"evenodd")),e.roof?.length&&(r.strokeStyle=w,r.lineWidth=a,r.setLineDash([2*a,2*a]),r.stroke(p(e.roof)),r.setLineDash([])),e.ridges?.length){r.strokeStyle="#5a3b22",r.lineWidth=1.6*a,r.beginPath();for(const[g,L]of e.ridges)r.moveTo(...v(g)),r.lineTo(...v(L));r.stroke()}if(e.entrance){const[g,L]=v(e.entrance);r.fillStyle=w,r.beginPath(),r.arc(g,L,3*a,0,2*Math.PI),r.fill()}r.fillStyle=b,r.font=`${10*a}px sans-serif`,r.textAlign="center",r.fillText("N",o-9*a,12*a)}export{Be as BuildingTurntable,De as drawBuildingPlan};
