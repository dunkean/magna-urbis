import{C as X,F as H,H as k,a as G,B as q,b as W,S as V,c as Y}from"./buildingsShader-Clz0EfNc.js";import{u as $,s as j}from"./volumes-DnKX9ASU.js";import{Z as K,_ as Z}from"./model-B4TtF4p5.js";import"./standaloneBuildings-C9Sb5Nxc.js";import"./moatLine-2Mtk-VPB.js";import"./viewDepth-BrGSNMsO.js";import"./preload-helper-B7SoxsF6.js";import"./terrainProgress-D9sSK4iA.js";import"./deviceClass-B-QHT7-S.js";import"./languages-C3TcXlj7.js";import"./curtainPlan-BW0zkvIS.js";/*! polygon-clipping 0.15.7
The MIT License (MIT)

Copyright (c) 2018 Mike Fogel <mike@fogel.ca> - covers everything not specially attributed to others below.

Copyright (c) 2016 Alexander Milevski <info@w8r.name> - covers all portions originally part of github:w8r/martinez, from which this project was forked on Febuary 2, 2018.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

*/const J=`
uniform mat4 view;
${X}

float filteredSun(){
  // Soft penumbra around posts, eaves and projecting trim. Use an extra
  // slope bias so a sloping roof cannot cast stripes across itself.
  float bias=.00026+.00046*(1.-max(0.,dot(normalize(vn),light)));
  vec2 v=vec2(1.,0.);
  float result=0.;
  for(int i=0;i<20;i++){
    float r=sqrt((float(i)+.5)/20.);
    result+=texture(shade,vec3(vs.xy+v*r*3.1/3072.,vs.z-bias));
    v=mat2(-.73737,.67549,-.67549,-.73737)*v;
  }
  return result/20.;
}

${H}

vec3 inspectLight(vec3 c,vec3 n,float lit,float d){
  vec2 uv=gl_FragCoord.xy/vec2(textureSize(cameraDepth,0));
  float ao=ambientVisibility(normalize(vn),vp-eye,view,uv);
  return inspectionLight(c,n,normalize(eye-vp),light,lit,d,ao,uv-.5,vf.z==16.,vp);
}
`,w=.6,Q=.32,b=1536,tt=`#version 300 es
layout(location=0) in vec3 p; layout(location=1) in vec3 n; layout(location=2) in vec3 c; layout(location=3) in vec3 f;
uniform mat4 view, sun; out vec3 vn, vc, vs; out vec3 vf; out vec3 vp;
void main(){ vn=n; vc=c; vf=f; vp=p; vec4 s=sun*vec4(p+n*.03,1.); vs=s.xyz*.5+.5; gl_Position=view*vec4(p,1.); }`,et=`
uniform float exposure;
#define HOUSE_CLOSE_INSPECTION
uniform bool ultra, modernStudio, medina;
#define premium ultra
uniform vec3 eye;
${G}
float buildingLight(vec3 n){return .5+max(0.,dot(n,light));}
vec3 roofSunDirection(){return light;}
${q}
${W}
${V}
${Y}
vec3 exterior(vec3 c){
  float layer=floor(-vf.z+.5);
  vec3 chart=vec3(vf.xy, -vf.z-layer>.125 ? vf.y : 2.);
  // Match the metric material class, relief and street finish of MU.
  int cls=int(floor(fract(-vf.z-layer+.001)*256.))%64;
  vec3 n=normalize(vn);
  float fp=length(abs(dFdx(vp))+abs(dFdy(vp)));
  vec3 paint=pow(max(c,vec3(0.)),vec3(1./2.2));
  return closeSurface(paint,layer,n,vp,chart,cls,fp);
}`,it=`#version 300 es
precision highp float; precision highp sampler2DShadow;
in vec3 vn, vc, vs, vf, vp; uniform sampler2DShadow shade; uniform vec3 light; uniform float edge; out vec4 o;
${K}
vec3 surfacePattern(vec3 c,vec3 f){
  vec2 a=fwidth(f.xy); float k=floor(f.z+.5);
  if(k==9.){
    vec2 p=f.xy;
    float beam=max(floorLine(p.x/1.65,1.65,a.x*2.),floorLine(p.y/2.6,2.6,a.y*2.));
    float brace=min(abs(fract(p.x/1.65)-fract(p.y/2.6)),abs(fract(p.x/1.65)+fract(p.y/2.6)-1.));
    beam=max(beam,(1.-smoothstep(.017,.045,brace))*(1.-smoothstep(.035,.22,max(a.x,a.y))));
    return c*mix(1.,.26,beam);
  }
  if(k==10.) return floorPattern(c,vec3(f.yx,1.));
  if(k==11.){
    float rib=.87+.26*smoothstep(-.8,.85,sin(f.x*31.4));
    rib=mix(rib,1.,smoothstep(.025,.16,a.x));
    float row=floor(f.y/.34);
    return c*rib*(.91+.18*floorTone(vec2(floor(f.x/.20),row),.20,max(a.x,a.y)))*(1.-.33*floorLine(f.y/.34,.34,a.y));
  }
  if(k==12.){
    float seam=floorLine(f.x/.62,.62,a.x), row=floor(f.x/.62);
    return c*(.91+.15*floorTone(vec2(row,7.),.62,a.x))*(1.-.32*seam);
  }
  if(k==13.) return floorPattern(c,vec3(f.xy*vec2(2.6,2.3),2.));
  if(k==14.) return floorPattern(c,vec3(f.xy*vec2(3.2,3.8),2.));
  if(ultra && k==16.)return c;
  if(k==18.) {
    // Match the flat and high city passes, including unpatterned medium roofs.
    vec3 paint=pow(max(c,vec3(0.)),vec3(1./2.2));
    float fp=length(abs(dFdx(vp))+abs(dFdy(vp)));
    return pow(max(vec3(0.),materialGrain(paint,f.x,normalize(vn),vp,fp)),vec3(2.2));
  }
  if(k==17.) {
    // Broken ground on the studio disc. On the map the actual terrain shows through.
    vec2 p=vp.xz;
    float soil=wearNoise(.21*p)+.37*wearNoise(1.7*p)+.18*wearNoise(6.*p);
    vec3 dust=mix(vec3(.085,.074,.047),vec3(.31,.245,.173),smoothstep(.15,1.34,soil));
    if(ultra)dust*=.84+.32*wearNoise(p*18.);
    return dust;
  }
  if(k==15.) {
    if(ultra)return forecourt(vp.xz,modernStudio);
    vec2 p=vp.xz;
    vec2 d=max(fwidth(p),vec2(.0001));
    vec2 big=abs(fract(p/5.+.5)-.5)*5./d;
    vec2 fine=abs(fract(p+.5)-.5)/d;
    float grid=1.-smoothstep(.15,.82,min(big.x,big.y));
    float minor=(1.-smoothstep(.1,.65,min(fine.x,fine.y)))*(1.-smoothstep(.08,.2,max(d.x,d.y)));
    float grain=wearNoise(p*2.)*.022+wearNoise(p*.21)*.065;
    return vec3(.33,.31,.255)*(1.+grain-grid*.14-minor*.065);
  }
  return floorPattern(c,f);
}
void main(){
  reliefNormal=normalize(vn);
  vec3 c=vf.z<-.5 ? exterior(vc) : surfacePattern(vc,vf);
  if(vf.z>19.5){ o=vec4(pow(c*1.5,vec3(1./2.2)),1.); return; }
  float lit=0.; if(ultra)lit=filteredSun();else { for(int i=-1;i<=1;i++) for(int j=-1;j<=1;j++) lit+=texture(shade,vec3(vs.xy+vec2(i,j)*(ultra?.68:1.3)/${b}.,vs.z-(ultra?.00058:.0012)));
  lit/=9.; }
  vec3 n=reliefNormal;
  if(ultra && vf.z>.5 && vf.z<15.5){
    // Floor seams and interior linings already have metric procedural
    // patterns. Use their local height slope, including rotated rooms.
    vec3 rx=cross(dFdy(vp),n),ry=cross(n,dFdx(vp));
    float det=dot(dFdx(vp),rx);
    float height=.007*clamp(dot(c/max(vc,vec3(.008)),vec3(.21,.72,.07)),.0,1.3);
    vec3 grad=dFdx(height)*rx+dFdy(height)*ry;
    if(abs(det)>1e-10)n=normalize(n-grad/det);
  }
  float d=max(0.,dot(n,light));
  vec3 sky=mix(vec3(.30,.27,.25),vec3(.52,.55,.60),n.y*.5+.5);
  vec3 a=c*(sky+vec3(1.02,.93,.78)*d*lit);
  if(ultra)a=inspectLight(c,n,lit,d);
  float far=smoothstep(edge*.72,edge,length(vp.xz));
  o=vec4(pow(a,vec3(1./2.2)),1.)*(1.-far);
}`,rt=`#version 300 es
layout(location=0) in vec3 p; uniform mat4 sun; void main(){ gl_Position=sun*vec4(p,1.); }`,at=["view","sun","light","edge","modernStudio","medina","ultra","eye","depthRange","cameraDepth","exposure","uHouseSurface","uHouseSurfaceReady"],F=n=>{const t=Math.hypot(...n)||1;return[n[0]/t,n[1]/t,n[2]/t]},P=(n,t)=>[n[1]*t[2]-n[2]*t[1],n[2]*t[0]-n[0]*t[2],n[0]*t[1]-n[1]*t[0]],_=(n,t)=>n[0]*t[0]+n[1]*t[1]+n[2]*t[2];function U(n,t,e){const s=F([n[0]-t[0],n[1]-t[1],n[2]-t[2]]),i=F(P([0,1,0],s)),r=P(s,i),o=[i[0],r[0],s[0],0,i[1],r[1],s[1],0,i[2],r[2],s[2],0,-_(i,n),-_(r,n),-_(s,n),1],a=new Float32Array(16);for(let h=0;h<4;h++)for(let l=0;l<4;l++)for(let f=0;f<4;f++)a[h*4+l]+=e[f*4+l]*o[h*4+f];return a}class vt{constructor(t,e,s){this.canvas=t,this.drawn=e;const i=t.getContext("webgl2",{antialias:!0,premultipliedAlpha:!0});if(!i)throw new Error("WebGL2 is unavailable.");this.gl=i,this.surfaces=new k(i),this.draws=this.program(tt,it.replace("vec3 surfacePattern",et+J+`
vec3 surfacePattern`));try{this.depths=this.program(rt,`#version 300 es
precision mediump float; void main(){}`)}catch(a){throw i.deleteProgram(this.draws),a}this.depthMatrix=i.getUniformLocation(this.depths,"sun"),this.uniforms=$(i,this.draws,at),i.useProgram(this.draws),i.uniform1i(this.uniforms.cameraDepth,2),i.uniform1i(this.uniforms.uHouseSurface,1),this.array=i.createVertexArray(),this.buffer=i.createBuffer(),i.bindVertexArray(this.array),i.bindBuffer(i.ARRAY_BUFFER,this.buffer);for(let a=0;a<4;a++)i.enableVertexAttribArray(a),i.vertexAttribPointer(a,3,i.FLOAT,!1,Z*4,a*12);this.target=i.createFramebuffer();const{signal:r}=this.abort;this.resize=new ResizeObserver(()=>this.request()),this.resize.observe(t),t.addEventListener("webglcontextlost",s,{signal:r});const{held:o}=this;t.addEventListener("pointerdown",a=>{o.set(a.pointerId,{x:a.clientX,y:a.clientY}),t.setPointerCapture(a.pointerId)},{signal:r}),t.addEventListener("pointermove",a=>{const h=o.get(a.pointerId);if(!h)return;const[l,f]=[a.clientX-h.x,a.clientY-h.y],c=[...o].find(([d])=>d!==a.pointerId)?.[1];o.set(a.pointerId,{x:a.clientX,y:a.clientY}),c?this.zoomBy(Math.hypot(h.x-c.x,h.y-c.y)/Math.max(1,Math.hypot(a.clientX-c.x,a.clientY-c.y))):a.buttons&6||a.shiftKey?this.slide(l,f):(this.orbit.yaw-=l*.008,this.orbit.pitch=Math.max(.15,Math.min(1.55,this.orbit.pitch+f*.008))),this.request()},{signal:r});for(const a of["pointerup","pointercancel","lostpointercapture"])t.addEventListener(a,h=>void o.delete(h.pointerId),{signal:r});t.addEventListener("contextmenu",a=>a.preventDefault(),{signal:r}),t.addEventListener("wheel",a=>{a.preventDefault(),this.zoomBy(Math.exp(a.deltaY*.001))},{signal:r,passive:!1}),t.addEventListener("keydown",a=>{const h={ArrowLeft:[.12,0],ArrowRight:[-.12,0],ArrowUp:[0,.08],ArrowDown:[0,-.08]}[a.key];if(h)this.orbit.yaw+=h[0],this.orbit.pitch=Math.max(.15,Math.min(1.55,this.orbit.pitch+h[1])),this.request();else if(a.key==="+"||a.key==="-")this.zoomBy(a.key==="+"?.85:1.18);else return;a.preventDefault()},{signal:r})}orbit={yaw:0,pitch:.95,zoom:1};gl;draws;depths;depthMatrix;uniforms;array;buffer;surfaces;shade;ultra=!1;cameraDepth;target;abort=new AbortController;resize;model;aim=[0,0];shaded=!1;needsFit=!1;frame=0;held=new Map;turning=!1;last=0;set spinning(t){this.turning=t,this.last=0,t&&this.request()}zoomBy(t){this.orbit.zoom=Math.max(.2,Math.min(2.2,this.orbit.zoom*t)),this.request()}slide(t,e){if(!this.model)return;const s=2*this.distance()*Math.tan(w/2)/this.canvas.clientHeight,{yaw:i}=this.orbit,r=this.model.radius;this.aim[0]=Math.max(-r,Math.min(r,this.aim[0]-(t*Math.cos(i)+e*Math.sin(i))*s)),this.aim[1]=Math.max(-r,Math.min(r,this.aim[1]+(t*Math.sin(i)-e*Math.cos(i))*s))}releaseCameraDepth(){this.cameraDepth&&(this.gl.deleteFramebuffer(this.cameraDepth.target),this.gl.deleteTexture(this.cameraDepth.texture),this.cameraDepth=void 0)}depthPass(t,e,s,i){const r=this.gl;this.cameraDepth||(this.cameraDepth={texture:r.createTexture(),target:r.createFramebuffer(),w:0,h:0});const o=this.cameraDepth;r.bindFramebuffer(r.FRAMEBUFFER,o.target),(t!==o.w||e!==o.h)&&(r.bindTexture(r.TEXTURE_2D,o.texture),r.texImage2D(r.TEXTURE_2D,0,r.DEPTH_COMPONENT24,t,e,0,r.DEPTH_COMPONENT,r.UNSIGNED_INT,null),r.texParameteri(r.TEXTURE_2D,r.TEXTURE_MIN_FILTER,r.NEAREST),r.texParameteri(r.TEXTURE_2D,r.TEXTURE_MAG_FILTER,r.NEAREST),r.framebufferTexture2D(r.FRAMEBUFFER,r.DEPTH_ATTACHMENT,r.TEXTURE_2D,o.texture,0),o.w=t,o.h=e),r.clear(r.DEPTH_BUFFER_BIT),r.useProgram(this.depths),r.uniformMatrix4fv(this.depthMatrix,!1,s),r.drawArrays(r.TRIANGLES,0,i),r.bindFramebuffer(r.FRAMEBUFFER,null)}shadowMap(){const t=this.gl,e=t.createTexture(),s=this.ultra?b*2:b;t.bindTexture(t.TEXTURE_2D,e),t.texStorage2D(t.TEXTURE_2D,1,t.DEPTH_COMPONENT24,s,s);for(const[i,r]of[[t.TEXTURE_COMPARE_MODE,t.COMPARE_REF_TO_TEXTURE],[t.TEXTURE_MIN_FILTER,t.LINEAR],[t.TEXTURE_MAG_FILTER,t.LINEAR],[t.TEXTURE_WRAP_S,t.CLAMP_TO_EDGE],[t.TEXTURE_WRAP_T,t.CLAMP_TO_EDGE]])t.texParameteri(t.TEXTURE_2D,i,r);return t.bindFramebuffer(t.FRAMEBUFFER,this.target),t.framebufferTexture2D(t.FRAMEBUFFER,t.DEPTH_ATTACHMENT,t.TEXTURE_2D,e,0),t.bindFramebuffer(t.FRAMEBUFFER,null),e}program(t,e){const s=this.gl,i=j(s,t,e);if(!s.getProgramParameter(i,s.LINK_STATUS)){const r=s.getProgramInfoLog(i);throw s.deleteProgram(i),new Error(r||"The 3D view could not be prepared.")}return i}show(t,e,s=!1){const{gl:i}=this;s!==this.ultra&&(this.ultra=s,s||this.releaseCameraDepth(),this.shade&&i.deleteTexture(this.shade),this.shade=void 0),this.canvas.classList.toggle("ultra",this.ultra),this.model=t,this.shaded=!1,e&&this.reset(),i.bindBuffer(i.ARRAY_BUFFER,this.buffer),i.bufferData(i.ARRAY_BUFFER,t.data,i.STATIC_DRAW),this.request()}drawStill(t){this.show(t,!0),cancelAnimationFrame(this.frame),this.frame=0,this.draw(performance.now())}reset(){this.model&&(Object.assign(this.orbit,{yaw:this.model.facing+(this.canvas.closest(".atelier .model")?.46:.3),pitch:this.model.pitch??.95,zoom:1}),this.aim=[0,0],this.needsFit=!this.canvas.clientWidth||!this.canvas.clientHeight,this.needsFit||this.fit(),this.request())}request(){!this.frame&&!this.abort.signal.aborted&&(this.frame=requestAnimationFrame(t=>(this.frame=0,this.draw(t))))}distance(){const{clientWidth:t,clientHeight:e}=this.canvas,s=Math.atan(Math.tan(w/2)*Math.min(1,t/Math.max(1,e))),{radius:i,bounds:r}=this.model;return((r?Math.hypot(i,(r[1]-r[0])/2):i)+1)/Math.sin(s)*.8*this.orbit.zoom}fit(){const{yaw:t,pitch:e}=this.orbit,{corners:s,centre:i,floor:r,bounds:o}=this.model,a=o?o.map(c=>c-r-.6):[-r-.6,1.4],h=Math.tan(w/2)*.86,l=h*this.canvas.clientWidth/Math.max(1,this.canvas.clientHeight);let f=0;for(const c of s)for(const d of a){const[v,p]=[c.x-i.x,c.y-i.y],x=v*Math.sin(t)+p*Math.cos(t);f=Math.max(f,x*Math.cos(e)+d*Math.sin(e)+Math.max(Math.abs(v*Math.cos(t)-p*Math.sin(t))/l,Math.abs(d*Math.cos(e)-x*Math.sin(e))/h))}f&&(this.orbit.zoom=Math.max(.2,Math.min(2.2,f/this.distance())))}draw(t){const{gl:e,canvas:s,model:i}=this,r=Math.min(2,(devicePixelRatio||1)*(this.ultra?1.5:1)),[o,a]=[Math.round(s.clientWidth*r),Math.round(s.clientHeight*r)];if(!i||!o||!a||e.isContextLost())return;this.needsFit&&(this.needsFit=!1,this.fit()),(s.width!==o||s.height!==a)&&Object.assign(s,{width:o,height:a}),this.turning&&!this.held.size?(this.last&&(this.orbit.yaw+=Math.min(.1,(t-this.last)/1e3)*Q),this.last=t,this.request()):this.last=0;const{yaw:h,pitch:l}=this.orbit,f=i.radius+7,c=this.ultra&&i.studio!=="modern"?F([Math.sin(i.facing-.64),.98,Math.cos(i.facing-.64)]):F([-.5,1.05,.38]),d=i.bounds?Math.max(0,i.bounds[1]):0,v=1/(f+1+d*.51),p=Math.max(60,f+d+10),x=p*2-10,A=U([c[0]*p,c[1]*p,c[2]*p],[0,0,0],[v,0,0,0,0,v,0,0,0,0,-2/x,0,0,0,-1-10/x,1]);if(e.bindVertexArray(this.array),e.enable(e.DEPTH_TEST),!this.shaded){this.shaded=!0,this.shade??=this.shadowMap(),e.bindFramebuffer(e.FRAMEBUFFER,this.target);const m=this.ultra?b*2:b;e.viewport(0,0,m,m),e.clear(e.DEPTH_BUFFER_BIT),e.useProgram(this.depths),e.uniformMatrix4fv(this.depthMatrix,!1,A),e.drawArrays(e.TRIANGLES,0,i.count),e.bindFramebuffer(e.FRAMEBUFFER,null)}const E=this.distance(),y=[this.aim[0],i.floor+.6,this.aim[1]],L=[y[0]+Math.sin(h)*Math.cos(l)*E,y[1]+Math.sin(l)*E,y[2]+Math.cos(h)*Math.cos(l)*E],D=1/Math.tan(w/2),S=2*f+d,[T,g]=[Math.max(.3,E-S),E+S],R=U(L,y,[D/(o/a),0,0,0,0,D,0,0,0,0,(g+T)/(T-g),-1,0,0,2*g*T/(T-g),0]);e.viewport(0,0,o,a),this.ultra&&this.depthPass(o,a,R,i.count),e.clearColor(0,0,0,0),e.clear(e.COLOR_BUFFER_BIT|e.DEPTH_BUFFER_BIT),e.useProgram(this.draws);const u=this.uniforms;if(e.uniformMatrix4fv(u.view,!1,R),e.uniformMatrix4fv(u.sun,!1,A),e.uniform3f(u.light,...c),e.uniform1f(u.edge,f),e.uniform1i(u.modernStudio,Number(this.ultra&&i.studio==="modern")),e.uniform1i(u.medina,Number(this.ultra&&i.studio==="medina")),e.uniform1i(u.ultra,Number(this.ultra)),e.uniform3f(u.eye,...L),e.uniform2f(u.depthRange,T,g),e.activeTexture(e.TEXTURE2),e.bindTexture(e.TEXTURE_2D,this.ultra?this.cameraDepth.texture:null),e.activeTexture(e.TEXTURE0),this.ultra&&this.surfaces.enableRoofRelief(),i.exposure!==void 0||this.ultra){let m;do{if(m=this.surfaces.ready,this.surfaces.step())break;if(m===this.surfaces.ready){this.request();break}}while(!e.isContextLost())}e.uniform1f(u.exposure,i.exposure??0),e.uniform1f(u.uHouseSurfaceReady,this.surfaces.ready),e.activeTexture(e.TEXTURE1),e.bindTexture(e.TEXTURE_2D_ARRAY,this.surfaces.texture??null),e.activeTexture(e.TEXTURE0),e.bindTexture(e.TEXTURE_2D,this.shade),e.drawArrays(e.TRIANGLES,0,i.count),this.drawn((m,z)=>{const N=[m.x-i.centre.x,z,m.y-i.centre.y,1],M=[0,1,3].map(I=>N.reduce((O,C,B)=>O+C*R[B*4+I],0));return[(M[0]/M[2]+1)/2*s.clientWidth,(1-M[1]/M[2])/2*s.clientHeight]},R)}dispose(){if(this.abort.signal.aborted)return;this.abort.abort(),this.resize.disconnect(),cancelAnimationFrame(this.frame),this.model=void 0,this.releaseCameraDepth(),this.surfaces.dispose();const t=this.gl;t.isContextLost()||(t.useProgram(null),t.bindVertexArray(null),t.deleteVertexArray(this.array),t.deleteBuffer(this.buffer),t.deleteFramebuffer(this.target),this.shade&&t.deleteTexture(this.shade),t.deleteProgram(this.depths),t.deleteProgram(this.draws),t.getExtension("WEBGL_lose_context")?.loseContext())}}export{vt as HouseView};
