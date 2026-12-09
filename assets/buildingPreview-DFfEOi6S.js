import{y as V}from"./cityEmbedOptions-CsvGuMTe.js";import{b as M,a as X,c as Y,H as q,G as W,B as D,R as z,d as $,e as K,f as j,g as J,F as Q}from"./groveBuffers-Bgn0UsWh.js";import{a2 as Z,a3 as ee,a4 as P,a5 as _,a6 as te,a7 as oe,a8 as ie,a9 as re,aa as ae,ab as se,n as ne,ac as le,D as ce,ad as fe,ae as de,af as he}from"./studio-DVutHhGs.js";import{F as ue}from"./view-Bz0fGD9x.js";import{s as ge,v as me,u as ve}from"./volumes-C6698eKt.js";import"./preload-helper-B7SoxsF6.js";import"./camera-BB-tfXDG.js";import"./__vite-browser-external-DpS5aosc.js";import"./terrain-DbSembFe.js";import"./webGpuAdapter-CCQpt7QP.js";/*! polygon-clipping 0.15.7
The MIT License (MIT)

Copyright (c) 2018 Mike Fogel <mike@fogel.ca> - covers everything not specially attributed to others below.

Copyright (c) 2016 Alexander Milevski <info@w8r.name> - covers all portions originally part of github:w8r/martinez, from which this project was forked on Febuary 2, 2018.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

*/const pe=`#version 300 es
precision highp float;
precision highp int;
${de}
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
}`,E=256,O=96*1024*1024,xe=`#version 300 es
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
  gl_Position=matrix*vec4(vec3(position.x,position.y+groundIn*(exaggeration-1.),position.z)+offset,1.);}`,F=`#version 300 es
precision highp float;
in vec3 n; in vec3 base; in vec3 facadePosition; in vec3 grainPosition; flat in float materialClass; flat in float houseLayer; flat in vec3 extra;
in vec3 houseUv;
in vec3 roofEdge;
uniform float uRoofInkDpr;
out vec4 color;
${D}
${$}
${K}
${j}
${z}
void main(){vec3 N=normalize(n);vec3 gx=dFdx(grainPosition),gy=dFdy(grainPosition);float fp=length(abs(gx)+abs(gy));
  // Class 32 marks a lit window (no grain of its own).
  bool lit=materialClass>31.5;float cls=lit?0.:materialClass;
  vec3 albedo=houseLayer>.5?houseSurface(base,houseLayer,N,grainPosition,houseUv):materialGrain(base,cls,N,grainPosition,fp);
  if(extra.x>.5&&extra.x<15.5&&uCave.x<.5){vec4 snow=roofSnow(extra.x,N,grainPosition,fp);albedo=mix(albedo,snow.rgb,snow.a);}
  float light=buildingLight(N);vec3 rgb=buildingNight(albedo*light*baseOcclusion(n,facadePosition),facadePosition,lit,wallGlow(extra,N,grainPosition,facadePosition.y,fp));
  if(uRoofInkDpr>0.) rgb*=1.-roofInk(roofEdge,gx,gy,uRoofInkDpr,vec3(.32),.38,vec2(1.5,4.));
  color=vec4(buildingCave(rgb,facadePosition,lit,N),1.);}`,ye=["matrix","exaggeration","offset","sectorOrigin","uNight","uCave","uCaveEye"],be=`#version 300 es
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
${D}
${z}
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
}`,Te=Math.min(...Object.entries(fe.road).filter(([n])=>n!=="wall").map(([,n])=>n));function k(n,e,a){const o=n.createProgram();for(const[t,i]of[[n.VERTEX_SHADER,e],[n.FRAGMENT_SHADER,a]]){const r=n.createShader(t);if(n.shaderSource(r,i),n.compileShader(r),!n.getShaderParameter(r,n.COMPILE_STATUS)){const s=n.getShaderInfoLog(r);throw n.deleteShader(r),n.deleteProgram(o),new Error(`Bâtiments 3D : ${s}`)}n.attachShader(o,r),n.deleteShader(r)}if(n.linkProgram(o),!n.getProgramParameter(o,n.LINK_STATUS)){const t=n.getProgramInfoLog(o);throw n.deleteProgram(o),new Error(`Bâtiments 3D : ${t}`)}return o}function U(n,e,a,o){let t=0,i=o;for(let r=0;r<3;r++){if(Math.abs(e[r])<1e-12){if(n[r]<a[r]||n[r]>a[r+3])return!1;continue}const s=(a[r]-n[r])/e[r],c=(a[r+3]-n[r])/e[r];if(t=Math.max(t,Math.min(s,c)),i=Math.min(i,Math.max(s,c)),i<t)return!1}return!0}const C=(n,e=!0)=>n.cave?[e?1:2,e?n.cave.light:.08,n.cave.fog[0],n.cave.fog[1]]:[0,1,1e9,2e9];class Le{constructor(e,a){this.gl=e,this.onTexturesReady=a}night=!1;lightsOn=!1;sectors=[];houseAtlas;crafted=!1;colorProgram;lastDraw={drawCalls:0,sectors:0,triangles:0};texProgram;grove;groveProgram;groveUniforms;textures;texturesRequested=!1;source;appearance={style:"cartographic",diagnostic:"none"};appearanceKey="";snowAltitudes=new Map;tick=0;index=new Map;setScene(e,a){this.night=V(a.ambience).moonlight,this.lightsOn=a.lightsOn??this.night,a={...a,ambience:void 0,lightsOn:void 0};const o=JSON.stringify(a)+ue();if(this.source===e&&this.appearanceKey===o)return;this.clear(),this.source=e,e&&this.setGrove(e.grove),this.appearance={...a},this.appearanceKey=o;const t=Z(a);this.crafted&&!t&&this.releaseHouseAtlas(),this.crafted=t,this.snowAltitudes=ee(e?.buildings??[]);const i=new Map;for(const r of e?.buildings??[]){const s=M(r,this.crafted),c=P(r)?{x:(s[0]+s[3])/2,y:(s[1]+s[4])/2}:r.transform.origin,l=ce(r),f=[Math.floor(c.x/E)*E,Math.floor(c.y/E)*E],u=`${f}${l?"/yard":""}`;let h=i.get(u);h||(h={origin:f,entries:[],bounds:[1/0,1/0,1/0,-1/0,-1/0,-1/0],width:0,featureLodEligible:!1,overview:!1,shown:!1,yard:l},i.set(u,h)),h.entries.push({building:r,bounds:s}),h.featureLodEligible||=!P(r)&&_(r.structural_features),h.width+=l?1:Math.max(1,Math.min(s[3]-s[0],s[4]-s[1]));for(let d=0;d<3;d++)h.bounds[d]=Math.min(h.bounds[d],s[d]),h.bounds[d+3]=Math.max(h.bounds[d+3],s[d+3])}this.sectors=[...i.values()];for(const r of this.sectors)r.width/=r.entries.length;this.index=new Map(this.sectors.flatMap(r=>r.entries.map(s=>[s.building.id,r])))}replaceBuildings(e){const a=new Set,o=[];for(const t of e){const i=this.index.get(t.id),r=i?.entries.find(s=>s.building.id===t.id);if(!i||!r){o.push(t.id);continue}r.building=t,r.bounds=M(t,this.crafted),a.add(i)}for(const t of a){t.bounds=[1/0,1/0,1/0,-1/0,-1/0,-1/0],t.width=0,t.featureLodEligible=!1;for(const{building:i,bounds:r}of t.entries){t.featureLodEligible||=!P(i)&&_(i.structural_features),t.width+=Math.max(1,Math.min(r[3]-r[0],r[4]-r[1]));for(let s=0;s<3;s++)t.bounds[s]=Math.min(t.bounds[s],r[s]),t.bounds[s+3]=Math.max(t.bounds[s+3],r[s+3])}t.width/=t.entries.length,this.release(t)}return o}replacedBuildings(){const e=new Map(this.source?.buildings.map(a=>[a.id,a]));return this.sectors.flatMap(a=>a.entries.filter(o=>o.building!==e.get(o.building.id)).map(o=>o.building))}prepare(e,a,o,t){this.release(e);const i={appearance:this.appearance,roofInk:!!this.appearance.edges,materials:this.source?.materials??[],snowAltitudes:this.snowAltitudes},r=[];for(const s of X(e.entries.map(c=>this.drawBuilding(c.building)),e.origin,i,a,o,t)){const c={color:s.color,tint:s.tint,recolored:s.recolored,values:[],count:0,stride:s.stride,vcolor:s.vcolor,palette:s.palette};this.upload(c,s.data),c.count=s.data.length/c.stride,r.push(c)}r.sort((s,c)=>Number(s.snow)-Number(c.snow)),e.cached={overview:a,featureLod:o,yardLevel:t,batches:r,used:this.tick}}upload(e,a){const o=this.gl;e.vao=o.createVertexArray(),e.buffer=o.createBuffer(),o.bindVertexArray(e.vao),o.bindBuffer(o.ARRAY_BUFFER,e.buffer),o.bufferData(o.ARRAY_BUFFER,a,o.STATIC_DRAW),o.enableVertexAttribArray(0),o.vertexAttribPointer(0,3,o.FLOAT,!1,e.stride*4,0),o.enableVertexAttribArray(1),o.vertexAttribPointer(1,3,o.FLOAT,!1,e.stride*4,12),e.vcolor?(o.enableVertexAttribArray(2),o.vertexAttribPointer(2,3,o.FLOAT,!1,40,24)):(o.enableVertexAttribArray(2),o.vertexAttribPointer(2,2,o.FLOAT,!1,40,24),o.enableVertexAttribArray(3),o.vertexAttribPointer(3,1,o.FLOAT,!1,40,32)),o.enableVertexAttribArray(4),o.vertexAttribPointer(4,1,o.FLOAT,!1,40,36),o.bindVertexArray(null)}uploadTextures(e){this.textures=te(this.gl,e,!1)}draw(e){const a=performance.now();let o=!1,t=0;if(!this.sectors.length&&!this.source?.grove)return!1;++this.tick;const i=!!this.appearance.textured&&this.appearance.roof!=="crafted";i&&!this.texturesRequested&&(this.texturesRequested=!0,oe().then(l=>{this.sectors.length&&(this.uploadTextures(l),this.onTexturesReady?.())},l=>{this.texturesRequested=!1,console.warn("Matières texturées indisponibles",l)}));const r={drawCalls:0,sectors:0,triangles:0},s=[];for(const l of this.sectors){l.shown=!1;const f=l.bounds,u=[(f[0]+f[3])/2-e.cameraX,(f[2]+f[5])/2*e.exaggeration-e.targetHeight,(f[1]+f[4])/2-e.cameraY],h=Math.hypot(f[3]-f[0],(f[5]-f[2])*e.exaggeration,f[4]-f[1])/2,d=e.matrix,v=d[3]*u[0]+d[7]*u[1]+d[11]*u[2]+d[15];if(v>h&&h*e.focal/v<.35)continue;let x=!1;for(const y of[0,1,2])for(const A of[-1,1]){const g=[d[3]+A*d[y],d[7]+A*d[4+y],d[11]+A*d[8+y],d[15]+A*d[12+y]];g[0]*u[0]+g[1]*u[1]+g[2]*u[2]+g[3]<-h*Math.hypot(g[0],g[1],g[2])&&(x=!0)}if(x)continue;const L=l.width*e.focal/Math.max(1,v-h),m=l.yard?ie(L,l.cached?.yardLevel):void 0,p=m!==void 0?m>0:l.cached?.overview?L<10:L<7,b=p&&l.featureLodEligible?re(d,u,h,e.focal):void 0,w=b===void 0?void 0:ae(b,e.exaggeration,l.cached?.featureLod);if(!l.cached||l.cached.overview!==p||l.cached.yardLevel!==m||!se(l.cached.featureLod,w))if(t&&performance.now()-a>8){if(o=!0,!l.cached)continue}else this.prepare(l,p,w,m),++t;l.shown=!0,l.overview=l.cached.overview,l.cached.used=this.tick;for(const y of l.cached.batches)r.drawCalls++,r.triangles+=y.count/3;r.sectors++,s.push(l)}this.crafted&&s.length&&!this.prepareHouseAtlas()&&(o=!0),this.render(e,s,i),this.source?.grove&&(o=this.drawGrove(e,r)||o),this.lastDraw=r;let c=this.sectors.reduce((l,f)=>l+(f.cached?.batches.reduce((u,h)=>u+h.count*h.stride*4,0)??0),0);if(c>O){for(const l of this.sectors.filter(f=>f.cached&&!f.shown).sort((f,u)=>f.cached.used-u.cached.used))if(c-=l.cached.batches.reduce((f,u)=>f+u.count*u.stride*4,0),this.release(l),c<=O)break}return o}roofInkDpr(e){return this.appearance.edges?e.dpr??1:0}drawBuilding(e){return this.appearance.roof==="minimal"?Y(e,!0):e}prepareHouseAtlas(){return(this.houseAtlas??=new q(this.gl)).step()}setGrove(e){if(!e){this.grove?.set(void 0);return}const a=this.gl,o=this.grove??=new W(a);o.set(e),o.step(1/0),this.groveProgram??=ge(a,pe,F)}drawGrove(e,a){const o=this.gl,t=this.groveProgram;if(!this.groveUniforms&&!me(o,t,"Town grove"))return!0;const i=this.groveUniforms??=ve(o,t,ye);o.useProgram(t),o.uniformMatrix4fv(i.matrix,!1,e.matrix),o.uniform1f(i.exaggeration,e.exaggeration),o.uniform1i(i.uNight,e.cave||!this.night?0:this.lightsOn?1:2),o.uniform4fv(i.uCave,C(e,this.lightsOn)),o.uniform3fv(i.uCaveEye,e.cave?.eye??[0,0,0]);for(const r of this.grove.blocks){if(!Ae(r.block,e))continue;const[s,c]=r.block.origin;o.uniform3f(i.offset,s-e.cameraX,-e.targetHeight,c-e.cameraY),o.uniform2f(i.sectorOrigin,s,c),a.triangles+=this.grove.draw(r),a.drawCalls+=r.lobes?2:1}return o.bindVertexArray(null),!1}render(e,a,o){const t=this.gl,i=o?this.texProgram??=k(t,be,we):void 0,r=i??(this.colorProgram??=k(t,xe,F));t.useProgram(r),t.enable(t.DEPTH_TEST),t.depthMask(!0),t.disable(t.BLEND),t.disable(t.CULL_FACE),i&&(t.uniform1i(t.getUniformLocation(r,"useTex"),this.textures?2:0),t.uniform1f(t.getUniformLocation(r,"softFrom"),Te),t.uniform1i(t.getUniformLocation(r,"albedoTex"),10),t.uniform1i(t.getUniformLocation(r,"normalTex"),11),t.activeTexture(t.TEXTURE0+10),t.bindTexture(t.TEXTURE_2D_ARRAY,this.textures?.albedo??null),t.activeTexture(t.TEXTURE0+11),t.bindTexture(t.TEXTURE_2D_ARRAY,this.textures?.normal??null),t.activeTexture(t.TEXTURE0)),!i&&this.crafted&&(t.uniform1f(t.getUniformLocation(r,"uHouseSurfaceReady"),this.houseAtlas?.ready??0),t.uniform1i(t.getUniformLocation(r,"uHouseSurface"),10),t.activeTexture(t.TEXTURE0+10),t.bindTexture(t.TEXTURE_2D_ARRAY,this.houseAtlas?.texture??null),t.activeTexture(t.TEXTURE0)),t.uniformMatrix4fv(t.getUniformLocation(r,"matrix"),!1,e.matrix),t.uniform1f(t.getUniformLocation(r,"exaggeration"),e.exaggeration),t.uniform1f(t.getUniformLocation(r,"uRoofInkDpr"),this.roofInkDpr(e)),t.uniform1i(t.getUniformLocation(r,"uNight"),e.cave||!this.night?0:this.lightsOn?1:2),t.uniform4fv(t.getUniformLocation(r,"uCave"),C(e,this.lightsOn)),t.uniform3fv(t.getUniformLocation(r,"uCaveEye"),e.cave?.eye??[0,0,0]);for(const s of a){t.uniform3f(t.getUniformLocation(r,"offset"),s.origin[0]-e.cameraX,-e.targetHeight,s.origin[1]-e.cameraY),t.uniform2f(t.getUniformLocation(r,"sectorOrigin"),s.origin[0],s.origin[1]);for(const c of s.cached.batches)c.snow?(t.enable(t.POLYGON_OFFSET_FILL),t.polygonOffset(-1,-2)):t.disable(t.POLYGON_OFFSET_FILL),i&&(t.uniform3fv(t.getUniformLocation(r,"material"),c.color),t.uniform3fv(t.getUniformLocation(r,"tint"),c.tint),t.uniform1i(t.getUniformLocation(r,"recolored"),c.recolored?1:0)),t.bindVertexArray(c.vao),t.drawArrays(t.TRIANGLES,0,c.count)}t.disable(t.POLYGON_OFFSET_FILL),t.bindVertexArray(null),!i&&this.crafted&&(t.activeTexture(t.TEXTURE0+10),t.bindTexture(t.TEXTURE_2D_ARRAY,null),t.activeTexture(t.TEXTURE0))}pick(e,a){let o=1/0,t;for(const i of this.sectors)if(i.shown&&U(e,a,i.bounds,o))for(const r of i.entries)U(e,a,r.bounds,o)&&ne(this.drawBuilding(r.building),s=>{const c=le(e,a,s.points);c!==null&&c<o&&(o=c,t=r.building.id)},i.overview,i.cached?.featureLod,i.cached?.yardLevel,!1,this.crafted);return{id:t,distance:o}}release(e){for(const a of e.cached?.batches??[])this.releaseBatch(a);e.cached=void 0}releaseBatch(e){this.gl.deleteBuffer(e.buffer),this.gl.deleteVertexArray(e.vao)}clear(){for(const e of this.sectors)this.release(e);this.sectors=[],this.index.clear()}dispose(){this.clear(),this.disposeBackend(),this.source=void 0}releaseHouseAtlas(){this.houseAtlas?.dispose(),this.houseAtlas=void 0}disposeBackend(){const e=this.gl;this.releaseHouseAtlas(),this.colorProgram&&e.deleteProgram(this.colorProgram),this.texProgram&&e.deleteProgram(this.texProgram),this.groveProgram&&e.deleteProgram(this.groveProgram),this.grove?.drop(),this.textures&&(e.deleteTexture(this.textures.albedo),e.deleteTexture(this.textures.normal))}}function Ae(n,e){const[a,o,t,i,r,s]=n.bounds,c=e.exaggeration,l=e.matrix,f=Math.min(t,t*c),u=Math.max(s,s*c),h=(a+i)/2-e.cameraX,d=(f+u)/2-e.targetHeight,v=(o+r)/2-e.cameraY,x=Math.hypot(i-a,u-f,r-o)/2,L=l[3]*h+l[7]*d+l[11]*v+l[15];if(e.focal<Math.max(1,L-x)*.12)return!1;for(let m=0;m<3;m++)for(let p=-1;p<=1;p+=2){const b=l[3]+p*l[m],w=l[7]+p*l[4+m],y=l[11]+p*l[8+m];if(b*h+w*d+y*v+l[15]+p*l[12+m]<-x*Math.hypot(b,w,y))return!1}return!0}const I=.7,Ee=.32,Pe=.08,Me=1.45,N=n=>{const e=1/Math.max(1e-12,Math.hypot(...n));return[n[0]*e,n[1]*e,n[2]*e]},B=(n,e)=>[n[1]*e[2]-n[2]*e[1],n[2]*e[0]-n[0]*e[2],n[0]*e[1]-n[1]*e[0]];function Ie(n,e,a,o){const t=N(n),i=N(B([0,1,0],t)),r=B(t,i),s=d=>-(d[0]*n[0]+d[1]*n[1]+d[2]*n[2]),c=[i[0],r[0],t[0],0,i[1],r[1],t[1],0,i[2],r[2],t[2],0,s(i),s(r),s(t),1],l=1/Math.tan(I/2),f=1/(a-o),u=[l/e,0,0,0,0,l,0,0,0,0,(o+a)*f,-1,0,0,2*o*a*f,0],h=new Float32Array(16);for(let d=0;d<4;d++)for(let v=0;v<4;v++)for(let x=0;x<4;x++)h[d*4+v]+=u[x*4+v]*c[d*4+x];return h}class De{constructor(e){this.canvas=e;const a=e.getContext("webgl2",{antialias:!0,premultipliedAlpha:!0});if(!a)throw new Error("WebGL2 is unavailable.");this.gl=a,this.pass=new Le(a,()=>this.request());const o=this.abort.signal;e.addEventListener("pointerdown",i=>{this.drag={x:i.clientX,y:i.clientY},e.setPointerCapture(i.pointerId)},{signal:o}),e.addEventListener("pointermove",i=>{this.drag&&(this.yaw-=(i.clientX-this.drag.x)*.01,this.pitch=Math.min(Me,Math.max(Pe,this.pitch+(i.clientY-this.drag.y)*.01)),this.drag={x:i.clientX,y:i.clientY},this.request())},{signal:o});const t=()=>{this.drag=void 0,this.request()};e.addEventListener("pointerup",t,{signal:o}),e.addEventListener("pointercancel",t,{signal:o}),e.addEventListener("wheel",i=>{i.preventDefault(),this.zoom=Math.min(3,Math.max(.35,this.zoom*Math.exp(i.deltaY*.001))),this.request()},{signal:o,passive:!1})}gl;pass;abort=new AbortController;frame=0;last=0;yaw=.7;pitch=.42;zoom=1;drag;target={x:0,y:0,z:0,radius:0};shown=!1;shownId;spinning=!0;show(e,a){this.pass.setScene(e,a);const o=[1/0,1/0,1/0,-1/0,-1/0,-1/0];for(const i of e?.buildings??[]){const r=M(i);for(let s=0;s<3;s++)o[s]=Math.min(o[s],r[s]),o[s+3]=Math.max(o[s+3],r[s+3])}this.shown=Number.isFinite(o[0]),this.shown&&(this.target={x:(o[0]+o[3])/2,y:(o[1]+o[4])/2,z:(o[2]+o[5])/2,radius:Math.max(2,Math.hypot(o[3]-o[0],o[4]-o[1],o[5]-o[2])/2)});const t=e?.buildings[0]?.id;t!==this.shownId&&(this.zoom=1),this.shownId=t,this.request()}setSpinning(e){this.spinning=e,this.request()}request(){!this.frame&&!this.abort.signal.aborted&&(this.frame=requestAnimationFrame(e=>this.draw(e)))}draw(e){this.frame=0;const a=this.gl,o=this.canvas,t=Math.min(2,devicePixelRatio||1),i=Math.max(1,Math.round(o.clientWidth*t)),r=Math.max(1,Math.round(o.clientHeight*t));(o.width!==i||o.height!==r)&&(o.width=i,o.height=r);const s=this.last?Math.min(.1,(e-this.last)/1e3):0;this.last=e,this.spinning&&!this.drag&&(this.yaw+=s*Ee),a.viewport(0,0,i,r),a.clearColor(0,0,0,0),a.clear(a.COLOR_BUFFER_BIT|a.DEPTH_BUFFER_BIT);let c=!1;if(this.shown){const l=this.target,f=l.radius/Math.sin(I/2)*1.1*this.zoom,u=[Math.sin(this.yaw)*Math.cos(this.pitch)*f,Math.sin(this.pitch)*f,Math.cos(this.yaw)*Math.cos(this.pitch)*f],h={matrix:Ie(u,i/r,f*.02,f*4),cameraX:l.x,cameraY:l.y,targetHeight:l.z,exaggeration:1,focal:r/(2*Math.tan(I/2)),distance:f,dpr:t};c=this.pass.draw(h)}this.shown&&(this.spinning||c)?this.request():this.last=0}dispose(){this.abort.abort(),cancelAnimationFrame(this.frame),this.frame=0,this.pass.dispose(),this.gl.getExtension("WEBGL_lose_context")?.loseContext()}}function ze(n,e){const a=Math.min(2,devicePixelRatio||1),o=Math.max(1,Math.round(n.clientWidth*a)),t=Math.max(1,Math.round(n.clientHeight*a));n.width=o,n.height=t;const i=n.getContext("2d");if(!i||(i.clearRect(0,0,o,t),!e))return;const s=[...e.parcel?[e.parcel.outer]:[],...e.footprint.map(g=>g.outer),...(e.roof??[]).map(g=>g.outer)].flat();if(!s.length)return;const c=s.map(g=>g.x),l=s.map(g=>g.y),f=Math.min(...c),u=Math.min(...l),h=Math.max(1,Math.max(...c)-f,Math.max(...l)-u),d=10*a,v=(Math.min(o,t)-2*d)/h,x=(o-(Math.max(...c)-f)*v)/2,L=(t-(Math.max(...l)-u)*v)/2,m=g=>[x+(g.x-f)*v,L+(g.y-u)*v],p=g=>{const T=new Path2D;for(const R of g)for(const G of[R.outer,...R.holes])G.forEach((S,H)=>H?T.lineTo(...m(S)):T.moveTo(...m(S))),T.closePath();return T},b=getComputedStyle(n),w=b.getPropertyValue("--gold").trim()||"#dcb86f",y=b.getPropertyValue("--muted").trim()||"#b0ad9b";if(i.lineJoin="round",e.parcel){i.fillStyle="#ffffff0d",i.strokeStyle=y,i.lineWidth=a,i.setLineDash([4*a,3*a]);const g=p([e.parcel]);i.fill(g,"evenodd"),i.stroke(g),i.setLineDash([])}const A=p(e.footprint);if(i.fillStyle=he(e.function??"domestic"),i.fill(A,"evenodd"),i.strokeStyle="#2b2418",i.lineWidth=1.4*a,i.stroke(A),e.courtyards?.length&&(i.fillStyle="#a3b77e99",i.fill(p(e.courtyards),"evenodd")),e.roof?.length&&(i.strokeStyle=w,i.lineWidth=a,i.setLineDash([2*a,2*a]),i.stroke(p(e.roof)),i.setLineDash([])),e.ridges?.length){i.strokeStyle="#5a3b22",i.lineWidth=1.6*a,i.beginPath();for(const[g,T]of e.ridges)i.moveTo(...m(g)),i.lineTo(...m(T));i.stroke()}if(e.entrance){const[g,T]=m(e.entrance);i.fillStyle=w,i.beginPath(),i.arc(g,T,3*a,0,2*Math.PI),i.fill()}i.fillStyle=y,i.font=`${10*a}px sans-serif`,i.textAlign="center",i.fillText("N",o-9*a,12*a)}export{De as BuildingTurntable,ze as drawBuildingPlan};
