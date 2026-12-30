import{F as H,S as X}from"./standaloneCastle-CxaSWrjW.js";import"./i18n-B_Z63a-j.js";import"./viewDepth-BNb7Yrqn.js";import"./preload-helper-B7SoxsF6.js";import"./terrainProgress-CMhZca45.js";import"./deviceClass-B-QHT7-S.js";import"./languages-DtfYkXHV.js";import"./services-DY_o9CoX.js";import"./volumes-CPE2F4Kn.js";/*! polygon-clipping 0.15.7
The MIT License (MIT)

Copyright (c) 2018 Mike Fogel <mike@fogel.ca> - covers everything not specially attributed to others below.

Copyright (c) 2016 Alexander Milevski <info@w8r.name> - covers all portions originally part of github:w8r/martinez, from which this project was forked on Febuary 2, 2018.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

*/const y=.6,C=.32,E=1536,N=`#version 300 es
layout(location=0) in vec3 p; layout(location=1) in vec3 n; layout(location=2) in vec3 c; layout(location=3) in vec3 f;
uniform mat4 view, sun; out vec3 vn, vc, vs; out vec3 vf; out vec3 vp;
void main(){ vn=n; vc=c; vf=f; vp=p; vec4 s=sun*vec4(p+n*.03,1.); vs=s.xyz*.5+.5; gl_Position=view*vec4(p,1.); }`,W=`#version 300 es
precision highp float; precision highp sampler2DShadow;
in vec3 vn, vc, vs, vf, vp; uniform sampler2DShadow shade; uniform vec3 light; uniform float edge; out vec4 o;
${H}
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
  return floorPattern(c,f);
}
void main(){
  vec3 c=surfacePattern(vc,vf);
  if(vf.z>19.5){ o=vec4(pow(c*1.5,vec3(1./2.2)),1.); return; }
  float lit=0.; for(int i=-1;i<=1;i++) for(int j=-1;j<=1;j++) lit+=texture(shade,vec3(vs.xy+vec2(i,j)/${E}.*1.3,vs.z-.0012));
  lit/=9.; vec3 n=normalize(vn); float d=max(0.,dot(n,light));
  vec3 sky=mix(vec3(.30,.27,.25),vec3(.52,.55,.60),n.y*.5+.5);
  vec3 a=c*(sky+vec3(1.02,.93,.78)*d*lit);
  float far=smoothstep(edge*.72,edge,length(vp.xz));
  o=vec4(pow(a,vec3(1./2.2)),1.)*(1.-far);
}`,q=`#version 300 es
layout(location=0) in vec3 p; uniform mat4 sun; void main(){ gl_Position=sun*vec4(p,1.); }`,R=n=>{const e=Math.hypot(...n)||1;return[n[0]/e,n[1]/e,n[2]/e]},P=(n,e)=>[n[1]*e[2]-n[2]*e[1],n[2]*e[0]-n[0]*e[2],n[0]*e[1]-n[1]*e[0]],w=(n,e)=>n[0]*e[0]+n[1]*e[1]+n[2]*e[2];function D(n,e,i){const s=R([n[0]-e[0],n[1]-e[1],n[2]-e[2]]),t=R(P([0,1,0],s)),o=P(s,t),h=[t[0],o[0],s[0],0,t[1],o[1],s[1],0,t[2],o[2],s[2],0,-w(t,n),-w(o,n),-w(s,n),1],r=new Float32Array(16);for(let a=0;a<4;a++)for(let l=0;l<4;l++)for(let c=0;c<4;c++)r[a*4+l]+=i[c*4+l]*h[a*4+c];return r}class tt{constructor(e,i,s){this.canvas=e,this.drawn=i;const t=e.getContext("webgl2",{antialias:!0,premultipliedAlpha:!0});if(!t)throw new Error("WebGL2 is unavailable.");this.gl=t,this.draws=this.program(N,W),this.depths=this.program(q,`#version 300 es
precision mediump float; void main(){}`),this.array=t.createVertexArray(),this.buffer=t.createBuffer(),t.bindVertexArray(this.array),t.bindBuffer(t.ARRAY_BUFFER,this.buffer);for(let r=0;r<4;r++)t.enableVertexAttribArray(r),t.vertexAttribPointer(r,3,t.FLOAT,!1,X*4,r*12);this.shade=t.createTexture(),t.bindTexture(t.TEXTURE_2D,this.shade),t.texStorage2D(t.TEXTURE_2D,1,t.DEPTH_COMPONENT24,E,E);for(const[r,a]of[[t.TEXTURE_COMPARE_MODE,t.COMPARE_REF_TO_TEXTURE],[t.TEXTURE_MIN_FILTER,t.LINEAR],[t.TEXTURE_MAG_FILTER,t.LINEAR],[t.TEXTURE_WRAP_S,t.CLAMP_TO_EDGE],[t.TEXTURE_WRAP_T,t.CLAMP_TO_EDGE]])t.texParameteri(t.TEXTURE_2D,r,a);this.target=t.createFramebuffer(),t.bindFramebuffer(t.FRAMEBUFFER,this.target),t.framebufferTexture2D(t.FRAMEBUFFER,t.DEPTH_ATTACHMENT,t.TEXTURE_2D,this.shade,0),t.bindFramebuffer(t.FRAMEBUFFER,null);const{signal:o}=this.abort;this.resize=new ResizeObserver(()=>this.request()),this.resize.observe(e),e.addEventListener("webglcontextlost",s,{signal:o});const{held:h}=this;e.addEventListener("pointerdown",r=>{h.set(r.pointerId,{x:r.clientX,y:r.clientY}),e.setPointerCapture(r.pointerId)},{signal:o}),e.addEventListener("pointermove",r=>{const a=h.get(r.pointerId);if(!a)return;const[l,c]=[r.clientX-a.x,r.clientY-a.y],f=[...h].find(([d])=>d!==r.pointerId)?.[1];h.set(r.pointerId,{x:r.clientX,y:r.clientY}),f?this.zoomBy(Math.hypot(a.x-f.x,a.y-f.y)/Math.max(1,Math.hypot(r.clientX-f.x,r.clientY-f.y))):r.buttons&6||r.shiftKey?this.slide(l,c):(this.orbit.yaw-=l*.008,this.orbit.pitch=Math.max(.15,Math.min(1.55,this.orbit.pitch+c*.008))),this.request()},{signal:o});for(const r of["pointerup","pointercancel","lostpointercapture"])e.addEventListener(r,a=>void h.delete(a.pointerId),{signal:o});e.addEventListener("contextmenu",r=>r.preventDefault(),{signal:o}),e.addEventListener("wheel",r=>{r.preventDefault(),this.zoomBy(Math.exp(r.deltaY*.001))},{signal:o,passive:!1}),e.addEventListener("keydown",r=>{const a={ArrowLeft:[.12,0],ArrowRight:[-.12,0],ArrowUp:[0,.08],ArrowDown:[0,-.08]}[r.key];if(a)this.orbit.yaw+=a[0],this.orbit.pitch=Math.max(.15,Math.min(1.55,this.orbit.pitch+a[1])),this.request();else if(r.key==="+"||r.key==="-")this.zoomBy(r.key==="+"?.85:1.18);else return;r.preventDefault()},{signal:o})}orbit={yaw:0,pitch:.95,zoom:1};gl;draws;depths;array;buffer;shade;target;abort=new AbortController;resize;model;aim=[0,0];shaded=!1;needsFit=!1;frame=0;held=new Map;turning=!1;last=0;set spinning(e){this.turning=e,this.last=0,e&&this.request()}zoomBy(e){this.orbit.zoom=Math.max(.2,Math.min(2.2,this.orbit.zoom*e)),this.request()}slide(e,i){if(!this.model)return;const s=2*this.distance()*Math.tan(y/2)/this.canvas.clientHeight,{yaw:t}=this.orbit,o=this.model.radius;this.aim[0]=Math.max(-o,Math.min(o,this.aim[0]-(e*Math.cos(t)+i*Math.sin(t))*s)),this.aim[1]=Math.max(-o,Math.min(o,this.aim[1]+(e*Math.sin(t)-i*Math.cos(t))*s))}program(e,i){const{gl:s}=this,t=s.createProgram();for(const[o,h]of[[s.VERTEX_SHADER,e],[s.FRAGMENT_SHADER,i]]){const r=s.createShader(o);s.shaderSource(r,h),s.compileShader(r),s.attachShader(t,r)}if(s.linkProgram(t),!s.getProgramParameter(t,s.LINK_STATUS))throw new Error(s.getProgramInfoLog(t)||"The 3D view could not be prepared.");return t}show(e,i){const{gl:s}=this;this.model=e,this.shaded=!1,i&&this.reset(),s.bindBuffer(s.ARRAY_BUFFER,this.buffer),s.bufferData(s.ARRAY_BUFFER,e.data,s.STATIC_DRAW),this.request()}reset(){this.model&&(Object.assign(this.orbit,{yaw:this.model.facing+.3,pitch:.95,zoom:1}),this.aim=[0,0],this.needsFit=!this.canvas.clientWidth||!this.canvas.clientHeight,this.needsFit||this.fit(),this.request())}request(){!this.frame&&!this.abort.signal.aborted&&(this.frame=requestAnimationFrame(e=>(this.frame=0,this.draw(e))))}distance(){const{clientWidth:e,clientHeight:i}=this.canvas,s=Math.atan(Math.tan(y/2)*Math.min(1,e/Math.max(1,i))),{radius:t,bounds:o}=this.model;return((o?Math.hypot(t,(o[1]-o[0])/2):t)+1)/Math.sin(s)*.8*this.orbit.zoom}fit(){const{yaw:e,pitch:i}=this.orbit,{corners:s,centre:t,floor:o,bounds:h}=this.model,r=h?h.map(f=>f-o-.6):[-o-.6,1.4],a=Math.tan(y/2)*.86,l=a*this.canvas.clientWidth/Math.max(1,this.canvas.clientHeight);let c=0;for(const f of s)for(const d of r){const[u,m]=[f.x-t.x,f.y-t.y],p=u*Math.sin(e)+m*Math.cos(e);c=Math.max(c,p*Math.cos(i)+d*Math.sin(i)+Math.max(Math.abs(u*Math.cos(e)-m*Math.sin(e))/l,Math.abs(d*Math.cos(i)-p*Math.sin(i))/a))}c&&(this.orbit.zoom=Math.max(.2,Math.min(2.2,c/this.distance())))}draw(e){const{gl:i,canvas:s,model:t}=this,o=Math.min(2,devicePixelRatio||1),[h,r]=[Math.round(s.clientWidth*o),Math.round(s.clientHeight*o)];if(!t||!h||!r||i.isContextLost())return;this.needsFit&&(this.needsFit=!1,this.fit()),(s.width!==h||s.height!==r)&&Object.assign(s,{width:h,height:r}),this.turning&&!this.held.size?(this.last&&(this.orbit.yaw+=Math.min(.1,(e-this.last)/1e3)*C),this.last=e,this.request()):this.last=0;const{yaw:a,pitch:l}=this.orbit,c=t.radius+7,f=R([-.5,1.05,.38]),d=t.bounds?Math.max(0,t.bounds[1]):0,u=1/(c+1+d*.51),m=Math.max(60,c+d+10),p=m*2-10,A=D([f[0]*m,f[1]*m,f[2]*m],[0,0,0],[u,0,0,0,0,u,0,0,0,0,-2/p,0,0,0,-1-10/p,1]);i.bindVertexArray(this.array),i.enable(i.DEPTH_TEST),this.shaded||(this.shaded=!0,i.bindFramebuffer(i.FRAMEBUFFER,this.target),i.viewport(0,0,E,E),i.clear(i.DEPTH_BUFFER_BIT),i.useProgram(this.depths),i.uniformMatrix4fv(i.getUniformLocation(this.depths,"sun"),!1,A),i.drawArrays(i.TRIANGLES,0,t.count),i.bindFramebuffer(i.FRAMEBUFFER,null));const x=this.distance(),v=[this.aim[0],t.floor+.6,this.aim[1]],U=[v[0]+Math.sin(a)*Math.cos(l)*x,v[1]+Math.sin(l)*x,v[2]+Math.cos(a)*Math.cos(l)*x],F=1/Math.tan(y/2),_=2*c+d,[M,b]=[Math.max(.3,x-_),x+_],T=D(U,v,[F/(h/r),0,0,0,0,F,0,0,0,0,(b+M)/(M-b),-1,0,0,2*b*M/(M-b),0]);i.viewport(0,0,h,r),i.clearColor(0,0,0,0),i.clear(i.COLOR_BUFFER_BIT|i.DEPTH_BUFFER_BIT),i.useProgram(this.draws),i.uniformMatrix4fv(i.getUniformLocation(this.draws,"view"),!1,T),i.uniformMatrix4fv(i.getUniformLocation(this.draws,"sun"),!1,A),i.uniform3f(i.getUniformLocation(this.draws,"light"),...f),i.uniform1f(i.getUniformLocation(this.draws,"edge"),c),i.bindTexture(i.TEXTURE_2D,this.shade),i.drawArrays(i.TRIANGLES,0,t.count),this.drawn((L,z)=>{const B=[L.x-t.centre.x,z,L.y-t.centre.y,1],g=[0,1,3].map(I=>B.reduce((S,O,k)=>S+O*T[k*4+I],0));return[(g[0]/g[2]+1)/2*s.clientWidth,(1-g[1]/g[2])/2*s.clientHeight]},T)}dispose(){this.abort.abort(),this.resize.disconnect(),cancelAnimationFrame(this.frame),this.gl.isContextLost()||this.gl.getExtension("WEBGL_lose_context")?.loseContext()}}export{tt as HouseView};
