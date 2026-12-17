import{aJ as pt,aK as kn,aL as Sn,aM as Ut,y as $e,aN as rn,aO as xi,n as Wt,aP as nt,aQ as Vt,aR as bi,aS as ki,aT as Si,aU as ie,aV as Nn,aW as _i,aX as _n,aY as zt,aZ as sr,a_ as ke,a$ as Mn,s as Mi,b0 as Wn,b1 as lr,b2 as cr,b3 as Yn,b4 as Zt,a9 as bt,C as Pi,a0 as ur,b5 as fr,X as dr,b6 as pr,b7 as hr,b8 as mr,b9 as gr,ba as vr,bb as yr,bc as wr,bd as xr,be as hn,bf as Lt,bg as Ot,bh as br,bi as Vn,bj as kr,bk as zi,bl as Sr,bm as _r,bn as Mr,bo as Jn,bp as Pr,bq as zr,b as Ur,br as Cr,bs as Kn,bt as Xn,bu as Ar,bv as Er,bw as Rr,e as Nr,bx as Br,by as Tr,bz as Lr}from"./mapLabels-HoCOEZM1.js";/*! polygon-clipping 0.15.7
The MIT License (MIT)

Copyright (c) 2018 Mike Fogel <mike@fogel.ca> - covers everything not specially attributed to others below.

Copyright (c) 2016 Alexander Milevski <info@w8r.name> - covers all portions originally part of github:w8r/martinez, from which this project was forked on Febuary 2, 2018.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

*/class Ui{a=2166136261;b=2654435769;c=2246822507;d=3266489909;word(n,r){this.a=Math.imul(this.a^n,16777619),this.b=Math.imul(this.b^n^r,2246822507),this.c=Math.imul(this.c^(n>>>16|n<<16),3266489909),this.d=Math.imul(this.d^n^Math.imul(r,2654435769),668265261)}finish(n){this.word(n,2147483647);const r=i=>(i^=i>>>16,i=Math.imul(i,2246822507),i^=i>>>13,i=Math.imul(i,3266489909),((i^i>>>16)>>>0).toString(16).padStart(8,"0"));return`${n}:${[this.a,this.b,this.c,this.d].map(r).join("")}`}}function Or(t){const n=new Ui,r=new DataView(t.buffer,t.byteOffset,t.byteLength);let i=0;for(;i+4<=t.length;i+=4)n.word(r.getUint32(i,!0),i);let o=0;for(let a=0;i<t.length;i++,a+=8)o|=t[i]<<a;return t.length%4&&n.word(o,i),n.finish(t.length)}function Qt(t){const n=new Ui,r=new DataView(new ArrayBuffer(8));for(let i=0;i<t.length;i++)r.setFloat64(0,t[i],!0),n.word(r.getUint32(0,!0),i*2),n.word(r.getUint32(4,!0),i*2+1);return n.finish(t.length)}const Pn=["initialize","regional","regionalFinish","reconstruct","amplitude","ridged","surface","normalize"];function ln(t){const n=[...Pn];return n.splice(n.indexOf(t.procedural?.coastAfter??"initialize")+1,0,"coastCut"),n}function zn(t){return JSON.stringify(t,(n,r)=>r&&typeof r=="object"&&!Array.isArray(r)&&!ArrayBuffer.isView(r)?Object.fromEntries(Object.keys(r).sort().map(i=>[i,r[i]])):r)}function an(t){const n=t.procedural??{},r={...t.erosionTuning,...n.erosionTuning},i=(...s)=>s.map(e=>r[e]??null),o=[t.climate,t.climateZone,t.climateValues],a={initialize:[t.seed,t.width,t.sampleSpacing,t.source,t.relief,t.environment,t.motifSize,t.mountainMix,t.erosion,Ut(t),Ut(t)?t.phasor?.quality??"balanced":null,n.regionalN,n.noiseScale,n.crest,n.biome&&o,t.generationCompute,t.compute,t.sketch&&[t.sketch.resolution,t.sketch.processing,Qt(t.sketch.heights)],t.zones,t.source?.startsWith("neural")?[o,t.fidelity,t.neuralServer,t.neuralTuning,t.neuralFit,t.neuralSlopes,t.coarseModel,t.baseModel,t.decoderModel]:null],regional:[n.uplift,n.regionalThermal,n.regionalDiffusion,i("iterations","incision","incisionSlope","fill","carve","talus","thermal","diffusion")],regionalFinish:[n.regionalThermal,n.regionalDiffusion,i("finalCarve","thermal","talus","fill")],reconstruct:[n.reconstruction,i("warp")],amplitude:[],ridged:[i("detail")],surface:[n.surfaceN,i("talus","surfaceIterations","surfaceIncision","surfaceCarve","surfaceRouted","surfaceThermal","surfaceDiffusion")],normalize:[],phasor:[t.phasor,o],posterior:Sn(t),wind:kn(t),coastCut:[t.coastMask??0,t.islandMode??"island",pt(t),n.coastAfter??"initialize"],coasts:[t.coastMask??0,t.islandMode??"island",pt(t),n.surfaceN,n.coastIterations,n.coastIncision,n.coastThermal,n.coastDiffusion,i("surfaceIncision","surfaceThermal","surfaceDiffusion","surfaceCarve","talus")],sampling:[t.resolution,t.refine,t.detailNoise],hydrology:[t.hydrology,o]},l=new Map,u=[];if(t.generalSeed)for(const[s,e]of[["coastCut","relief-coast-cut"],["reconstruct","relief-reconstruct"],["ridged","relief-detail"],["phasor","relief-phasor"],["hydrology","water-hydrology"]]){const c=$e(t.generalSeed,e);c!==t.seed&&(a[s]=[a[s],c])}for(const s of[...ln(t),"phasor","posterior","wind","coasts","sampling","hydrology"]){const e=rn(t,s);u.push([s,e,e?a[s]:null]),l.set(s,zn(u))}return l.set("grids",zn([t.seed,t.width,t.sampleSpacing,t.procedural?.regionalN,t.resolution])),l}class Bn{constructor(){this.fields=new Map}get(n,r){const i=this.fields.get(n);return i?.key===r?i.height.slice():void 0}put(n,r,i){this.fields.set(n,{key:r,height:i.slice()})}clear(){this.fields.clear()}}function Zn(t,n,r,i){t.set_coast(n,r,JSON.stringify(i))}function Qn(t,n,r,i){t.configure_coast(n,r,JSON.stringify(i))}function Fr(t,n,r,i){t.cut_coast(n,r,JSON.stringify(i))}function Gr(t,n,r,i,o,a,l,u,s,e,c,f){return t.cut_field(n,r,i,o,a,l,u,s,e,c,JSON.stringify(f))}let Ve;const mn=new Map;let Un=Promise.resolve();const Cn=new Bn;function on(t=!1){const n=Ve;Ve=void 0,Cn.clear(),t||n?.pipeline?.free(),n?.runtime&&(Un=Un.then(async()=>{await Wt(n.runtime,"/terrain/stage",JSON.stringify({session:n.session,command:"cancel"})).catch(()=>{})}))}xi(()=>on(!0));async function Ir(t,n,r,i,o){n?.backend?.(r?"native":"cpu");const a=nt(t),l=n?.previews!==!1&&a.n<=1024,u=Ut(t),s=Vt.erosion_at_resolution(t.seed,t.width,t.relief,t.erosion,t.motifSize,t.mountainMix,a.n),e=s.parameters();s.free();const{parameters:c,surface:f}=u?bi(e,t):{parameters:e,surface:e.slice(24,32)};ki(c,f,t,u),Si(f,t,a.n),u&&ie(t,"ridged",!1)&&t.erosionTuning?.detail===void 0&&t.procedural?.erosionTuning?.detail===void 0&&(c[16]=e[16]);const d=(_,U=!0)=>Number(ie(t,_,U)),y=Uint32Array.from([Number(u),d("regional"),d("regionalFinish"),d("amplitude"),d("ridged",!u),d("surface",!u||t.relief==="canyon"),d("normalize"),+(t.procedural?.regionalThermal!==!1),+(t.procedural?.regionalDiffusion!==!1),t.procedural?.reconstruction==="cubic"?1:t.procedural?.reconstruction==="bspline"?2:0,+(t.relief==="canyon")]);o?.(y[5]&&c[23]>0&&f[3]>0?f[1]:void 0,y[1]&&t.erosion>0?c[4]:void 0);const S=zn([t.seed,t.width,a.n,c[2],r?.server??"wasm",!!i]);(a.n>1024||Ve?.root!==S)&&on();const k=ln(t),z=an(t),x=k.map(_=>z.get(_));let p=0;for(;Ve&&p<x.length&&Ve.keys[p]===x[p];)p++;const g=async _=>{try{return await Wt(r,"/terrain/stage",JSON.stringify({session:Ve.session,..._}))}catch(U){throw["coast","restore","preview"].includes(_.command)&&U instanceof Error&&U.message.includes("Invalid terrain stage")?new Error("Le service Rust natif utilise un ancien pipeline. Redémarrez-le avec le binaire reconstruit pour utiliser les points de reprise et la découpe côtière déplaçable."):U}},h=t.generalSeed?Object.fromEntries([["initialize","relief-noise"],["coastCut","relief-coast-cut"],["reconstruct","relief-reconstruct"],["ridged","relief-detail"]].map(([_,U])=>[_,$e(t.generalSeed,U)])):void 0,m={parameters:Array.from(c),surface:Array.from(f),flags:Array.from(y),stepSeeds:h??{}},R=async _=>{const U=await g(_),j=await U.json();if(h&&Object.values(h).some(V=>V!==t.seed)&&!j.stepSeeds)throw new Error("Redémarrez le service Rust natif reconstruit pour utiliser les variations indépendantes du relief.")};!Ve||p===0?(on(),r&&!mn.has(r.server)&&mn.set(r.server,Nn()),Ve={root:S,keys:[],runtime:r,...r?{session:mn.get(r.server)}:{}},await n?.before("grids",`Rust ${r?"natif":"WASM"} · régional ${c[2]}² · surface ${f[0]}² · source ${a.n}² à ${a.spacing.toFixed(2)} m`),r?(await Un,await R({command:"start",seed:t.seed,...m})):Ve.pipeline=new _i(t.seed,c,f,y),await n?.after("grids")):n?.cached?await n.cached("grids"):(await n?.before("grids"),await n?.after("grids"));const C=Ve;r||C.pipeline.set_step_seeds(JSON.stringify(h??{}));let A;for(let _=0;_<k.length;_++){const U=k[_],j=_<p;if(!j&&_===p&&_>0&&(r?await R({command:"restore",checkpoint:_-1,...m}):C.pipeline.restore(_-1,c,f,y),C.keys.length=_),j){(l||_===k.length-1)&&(A=r?new Float32Array(await(await g({command:"preview",checkpoint:_})).arrayBuffer()):C.pipeline.checkpoint_height(_)),n?.cached?await n.cached(U,l?A:void 0):(await n?.before(U),await n?.after(U,l?A:void 0));continue}await n?.before(U);const V=U==="coastCut"&&rn(t,"coastCut");if(r){const G=await(await g({command:U==="coastCut"?"coast":"advance",stage:Pn.indexOf(U),checkpoint:_,mask:V?t.coastMask:0,mode:t.islandMode??"island",coastProfile:pt(t),preview:l||_===k.length-1})).arrayBuffer();G.byteLength&&(A=new Float32Array(G))}else{if(U==="initialize"&&i){const B=await i();C.pipeline.set_noise(B.coarse,B.fine)}U==="coastCut"?V&&Fr(C.pipeline,t.coastMask,t.islandMode??"island",pt(t)):C.pipeline.advance(Pn.indexOf(U)),C.pipeline.checkpoint(_),(l||_===k.length-1)&&(A=C.pipeline.height())}C.keys[_]=x[_],await n?.after(U,l?A:void 0)}const F=`${S}|${z.get("phasor")}`,M=a.n<=1024?Cn.get("phasor",F):void 0;return M?(n?.cached?await n.cached("phasor",l?M:void 0):(await n?.before("phasor"),await n?.after("phasor",M)),M):(await n?.before("phasor"),ie(t,"phasor",u)&&(A=_n(A,t)),a.n<=1024&&Cn.put("phasor",F,A),await n?.after("phasor",l?A:void 0),A)}const qr=`
struct Params{n:u32,cell:f32,dx:f32,dy:f32,amount:f32,pad:vec3<f32>}
@group(0) @binding(0) var<storage,read_write> height:array<f32>;
@group(0) @binding(1) var<storage,read_write> flux:array<f32>;
@group(0) @binding(2) var<uniform> p:Params;
fn neighbor(i:u32,axis:u32,sign:i32)->u32{let x=i%p.n;let y=i/p.n;return u32(clamp(i32(y)+select(0,sign,axis==1u),0,i32(p.n)-1))*p.n+u32(clamp(i32(x)+select(0,sign,axis==0u),0,i32(p.n)-1));}
@compute @workgroup_size(256)
fn entrain(@builtin(global_invocation_id) id:vec3<u32>,@builtin(num_workgroups) groups:vec3<u32>){
 let i=id.y*groups.x*256u+id.x;if(i>=p.n*p.n){return;}let x=i%p.n;let y=i/p.n;
 if(x==0u||y==0u||x==p.n-1u||y==p.n-1u||height[i]<=.3){flux[i]=0.;return;}
 let gx=(height[i+1u]-height[i-1u])/(2.*p.cell);let gy=(height[i+p.n]-height[i-p.n])/(2.*p.cell);
 let slope=gx*p.dx+gy*p.dy;
 let mobility=.75+.25*sin((f32(x)*p.dx+f32(y)*p.dy)*p.cell/64.+height[i]*.03);
 flux[i]=min(max(0.,height[i]-.3),p.amount*clamp(.55+2.*slope,.1,1.)*mobility);
}
@compute @workgroup_size(256)
fn deposit(@builtin(global_invocation_id) id:vec3<u32>,@builtin(num_workgroups) groups:vec3<u32>){
 let i=id.y*groups.x*256u+id.x;if(i>=p.n*p.n){return;}let sx=select(-1,1,p.dx>=0.);let sy=select(-1,1,p.dy>=0.);
 let wx=abs(p.dx)/max(.00001,abs(p.dx)+abs(p.dy));let wy=1.-wx;
 let a=neighbor(i,0u,-sx);let b=neighbor(i,1u,-sy);
 let incoming=select(0.,flux[a]*wx,a!=i)+select(0.,flux[b]*wy,b!=i);
 height[i]=height[i]-flux[i]+incoming;
}`,ei=new WeakMap;function Hr(t,n,r){if(!r.iterations||!r.transport)return t;const i=t.slice(),o=Math.sqrt(i.length),a=n/o,l=new Float32Array(i.length),u=r.azimuth*Math.PI/180,s=Math.cos(u),e=Math.sin(u),c=s>=0?1:-1,f=e>=0?1:-1,d=Math.abs(s)/(Math.abs(s)+Math.abs(e)),y=1-d;for(let S=0;S<r.iterations;S++){l.fill(0);for(let k=1;k<o-1;k++)for(let z=1;z<o-1;z++){const x=k*o+z;if(i[x]<=.3)continue;const p=((i[x+1]-i[x-1])*s+(i[x+o]-i[x-o])*e)/(2*a),g=.75+.25*Math.sin((z*s+k*e)*a/64+i[x]*.03);l[x]=Math.min(Math.max(0,i[x]-.3),r.transport*Math.max(.1,Math.min(1,.55+2*p))*g)}for(let k=0;k<o;k++)for(let z=0;z<o;z++){const x=k*o+z,p=k*o+Math.max(0,Math.min(o-1,z-c)),g=Math.max(0,Math.min(o-1,k-f))*o+z;i[x]=i[x]-l[x]+(p!==x?l[p]*d:0)+(g!==x?l[g]*y:0)}}return i}async function Dr(t,n,r,i){if(!i.iterations||!i.transport)return n;const o=t.device,a=Math.sqrt(n.length);let l=ei.get(o);l||(l=(async()=>{const d=o.createShaderModule({code:qr}),S=(await d.getCompilationInfo()).messages.filter(g=>g.type==="error");if(S.length)throw new Error(S.map(g=>`${g.lineNum}: ${g.message}`).join(`
`));const k=o.createBindGroupLayout({entries:[{binding:0,visibility:GPUShaderStage.COMPUTE,buffer:{type:"storage"}},{binding:1,visibility:GPUShaderStage.COMPUTE,buffer:{type:"storage"}},{binding:2,visibility:GPUShaderStage.COMPUTE,buffer:{type:"uniform"}}]}),z=o.createPipelineLayout({bindGroupLayouts:[k]}),[x,p]=await Promise.all(["entrain","deposit"].map(g=>o.createComputePipelineAsync({layout:z,compute:{module:d,entryPoint:g}})));return{layout:k,a:x,b:p}})(),ei.set(o,l));const{layout:u,a:s,b:e}=await l,c=[],f=(d,y)=>{const S=o.createBuffer({size:d,usage:y});return c.push(S),S};try{const d=f(n.byteLength,GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST|GPUBufferUsage.COPY_SRC),y=f(n.byteLength,GPUBufferUsage.STORAGE),S=f(48,GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST),k=f(n.byteLength,GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST);o.queue.writeBuffer(d,0,n);const z=new ArrayBuffer(48),x=new Float32Array(z);new Uint32Array(z)[0]=a;const p=i.azimuth*Math.PI/180;x[1]=r/a,x[2]=Math.cos(p),x[3]=Math.sin(p),x[4]=i.transport,o.queue.writeBuffer(S,0,z);const g=o.createBindGroup({layout:u,entries:[d,y,S].map((M,_)=>({binding:_,resource:{buffer:M}}))}),h=Math.ceil(n.length/256),m=Math.ceil(h/o.limits.maxComputeWorkgroupsPerDimension),R=Math.ceil(h/m),C=o.createCommandEncoder(),A=C.beginComputePass();A.setBindGroup(0,g);for(let M=0;M<i.iterations;M++)A.setPipeline(s),A.dispatchWorkgroups(R,m),A.setPipeline(e),A.dispatchWorkgroups(R,m);A.end(),C.copyBufferToBuffer(d,0,k,0,n.byteLength),o.queue.submit([C.finish()]),await k.mapAsync(GPUMapMode.READ);const F=new Float32Array(k.getMappedRange()).slice();return k.unmap(),F}finally{c.forEach(d=>d.destroy())}}const jr=`// FP32 sampling of the retained Rust erosion field.\r
struct Params { values: array<vec4<f32>, 9> }\r
override FAMILY: u32 = 0u;\r
@group(0) @binding(0) var<uniform> p: Params;\r
@group(0) @binding(1) var<storage, read> field: array<f32>;\r
@group(0) @binding(2) var<storage, read> perm: array<u32>;\r
@group(0) @binding(3) var<storage, read> gradients: array<vec2<f32>>;\r
@group(0) @binding(4) var<storage, read_write> output: array<vec4<f32>>;\r
@group(0) @binding(5) var<storage, read> branches: array<vec4<f32>>;\r
\r
// NOISE_KERNEL\r
fn volcanicParams(i:u32)->vec4<f32>{return p.values[5u+i];}\r
// VOLCANIC_KERNEL\r
// COAST_KERNEL\r
fn weights(t: f32) -> vec4<f32> {\r
  let t3=t*t*t; let omt=1.0-t;\r
  return vec4<f32>(omt*omt*omt,3.0*t3-6.0*t*t+4.0,-3.0*t3+3.0*t*t+3.0*t+1.0,t3)/6.0;\r
}\r
fn at_level_offset(uv: vec2<f32>, level: u32, start:u32) -> f32 {\r
  var n=u32(p.values[4].z); var offset=start;\r
  for(var l=0u;l<level;l++){offset+=n*n;n=max(1u,n/2u);}\r
  let pos=uv*f32(n)-0.5; let origin=vec2<i32>(floor(pos));\r
  let wx=vec4<f32>(weights(pos.x-f32(origin.x))); let wy=vec4<f32>(weights(pos.y-f32(origin.y)));\r
  var value=f32(0.0);\r
  for(var j=0u;j<4u;j++) {\r
    let row=u32(clamp(origin.y+i32(j)-1,0,i32(n)-1));\r
    for(var i=0u;i<4u;i++) {\r
      let col=u32(clamp(origin.x+i32(i)-1,0,i32(n)-1));\r
      value+=f32(field[offset+row*n+col])*wx[i]*wy[j];\r
    }\r
  }\r
  return f32(value);\r
}\r
fn at_level(uv:vec2<f32>,level:u32)->f32{return at_level_offset(uv,level,0u);}\r
fn pyramid_size()->u32 {\r
  var n=u32(p.values[4].z); var size=0u;\r
  loop {size+=n*n;if(n<=1u){break;}n=max(1u,n/2u);}\r
  return size;\r
}\r
fn filteredSurface(uv:vec2<f32>,footprint:f32,start:u32)->f32 {\r
  let maxLevel=u32(p.values[4].w);\r
  let lod=clamp(log2(max(1.0,footprint*p.values[4].z)),0.0,f32(maxLevel));let l=u32(floor(lod));\r
  return mix(at_level_offset(uv,l,start),at_level_offset(uv,min(l+1u,maxLevel),start),fract(lod));\r
}\r
fn surface(uv: vec2<f32>) -> f32 {\r
  if(p.values[1].z == 0.0){return 0.0;}\r
  let lower=u32(p.values[3].x); let upper=u32(p.values[3].y); let t=p.values[3].z;\r
  let a=at_level(uv,lower);\r
  if(t==0.0){return a;}\r
  return a*(1.0-t)+at_level(uv,upper)*t;\r
}\r
// Mirrors Rust \`channels.rs\` (\`meander\`, \`turn\`, \`lean\`, \`trunk\`, \`wall\`).\r
fn valley_meander(along: f32, motif: f32) -> f32 {\r
  return motif*(2.8*fbm(vec2<f32>(along/(motif*12.0),branches[0].x),0u,2u,0.5,0.0)+0.65*fbm(vec2<f32>(along/(motif*3.2),7.1),1u,2u,0.5,0.0));\r
}\r
// The trunk valley leans into its bends: wider floor and gentler side inside, the symmetric totals kept.\r
fn valley_trunk(along: f32, offset: f32, meander: f32, motif: f32, footprint: f32) -> f32 {\r
  let floor_width=motif*0.065; let run=motif*0.32; let distance=abs(offset);\r
  if(distance>=floor_width*1.85+max(run*1.55,footprint)){return 1.0;}\r
  let h=motif*0.4;\r
  let curvature=(valley_meander(along+h,motif)+valley_meander(along-h,motif)-2.0*meander)/(h*h);\r
  let turn=tanh(clamp(3.0*curvature*motif,-9.0,9.0));\r
  let wander=clamp(0.9*fbm(vec2<f32>(along/(motif*5.0),23.9),1u,2u,0.5,0.0),-0.6,0.6);\r
  let side=select(1.0,-1.0,offset<0.0)*(turn+(1.0-abs(turn))*wander);\r
  return smooth01((distance-floor_width*(1.0+0.85*side))/max(run*(1.0+0.55*side),footprint));\r
}\r
fn valley_wall(along: f32, across: f32, footprint: f32) -> f32 {\r
  let motif=p.values[0].y;\r
  let meander=valley_meander(along,motif);\r
  let center=branches[0].y+meander+motif*0.10*fbm(vec2<f32>(along/motif,3.7),0u,2u,0.5,0.0);\r
  let floor_width=motif*0.065; let slope=max(motif*0.32,footprint);\r
  var wall=valley_trunk(along,across-center,meander,motif,footprint);\r
  let cell=i32(floor(along/(motif*2.6)));\r
  for(var index=cell-1;index<=cell+2;index++) {\r
    let slot=index-i32(branches[0].z);\r
    if(slot<0 || slot>=i32(branches[0].w)){continue;}\r
    for(var bank=0u;bank<2u;bank++) {\r
      let branch=branches[1u+u32(slot)*2u+bank];\r
      let side=select(-1.0,1.0,bank==1u);\r
      let r=side*(across-branch.y);\r
      if(r < -motif*0.25 || r > branch.z){continue;}\r
      let t=max(0.0,r/branch.z);\r
      let bend=motif*0.22*sin(t*3.141592653589793)*sin(branch.w+t*3.0)*smooth01(t/0.15);\r
      let branch_along=branch.x-0.85*r+bend;\r
      let d=abs(along-branch_along)/1.31;\r
      let taper=1.0-smooth01((t-0.45)/0.55);\r
      let branch_wall=smooth01((d-floor_width*0.65*taper)/(slope*0.7));\r
      let entrance=smooth01((r+motif*0.25)/(motif*0.25));\r
      let other=1.0-(1.0-branch_wall)*taper*entrance;\r
      let width=0.22*smooth01((1.0-wall)/0.15)*smooth01((1.0-other)/0.15);\r
      var blend=0.0;\r
      if(width>1e-9){blend=max(0.0,(width-abs(wall-other))/width);}\r
      wall=max(0.0,min(wall,other)-width*0.25*blend*blend);\r
    }\r
  }\r
  return wall;\r
}\r
fn height_at(xy: vec2<f32>) -> f32 {\r
  // This signed physical surface was cut before its final erosion pass.\r
  // It is retained at camera changes: no second analytic coast cut at zoom.\r
  if(p.values[1].y==4.0){return surface(xy/p.values[0].x);}\r
  let map=p.values[0].x; let motif=p.values[0].y; let phase=p.values[0].z; let amp=p.values[0].w;\r
  let cell=p.values[2].w; var h=0.0;\r
  if(FAMILY == 0u) {\r
    let scale=motif/2400.0;\r
    let shifted=xy+vec2<f32>(phase,0.0);\r
    let swell=fbm(shifted/(1200.0*scale),0u,4u,0.42,cell/(1200.0*scale));\r
    let rough=fbm(shifted/(720.0*scale),0u,4u,0.5,cell/(720.0*scale));\r
    let uv=0.5+0.44*vec2<f32>(fbm(xy/motif+vec2<f32>(11.3,0.0),1u,2u,0.5,0.0),fbm(xy/motif+vec2<f32>(-4.7,2.9),1u,2u,0.5,0.0));\r
    h=amp*(0.45+0.275*swell+0.065*rough)+surface(uv);\r
  } else if(FAMILY == 3u) {\r
    // Complete local and regional mip chains; physical motif scale survives map enlargement.\r
    let start=pyramid_size();\r
    let surroundings=filteredSurface(xy/map,cell/map,start);\r
    let origin=volcanicParams(3u).yz;\r
    let uv=(xy-origin)/motif;\r
    let edge=min(min(uv.x,1.0-uv.x),min(uv.y,1.0-uv.y));\r
    let plateau=volcanicParams(2u).z==2.0;\r
    var weight=0.0;\r
    if(plateau){\r
      let t=clamp(edge/0.045,0.0,1.0);\r
      weight=t*t*t*(t*(6.0*t-15.0)+10.0)*plateauInfluence(uv*motif);\r
    }else{weight=volcanoInfluence(uv*motif);}\r
    if(weight==0.0){h=surroundings;}else{\r
      let foundation=filteredSurface((origin+motif*0.5)/map,motif*0.35/map,start);\r
      let local=filteredSurface(uv,cell/motif,0u)+foundation;\r
      let protection=volcanoProtection(uv*motif);let k=amp*0.18;\r
      let overlap=max(0.0,1.0-abs(local-surroundings)/k);\r
      let joined=mix(max(local,surroundings)+k*overlap*overlap*0.25,local,protection);\r
      h=mix(surroundings,joined,weight);\r
    }\r
  } else {\r
    h=surface(xy/map);\r
    if(FAMILY == 2u) {\r
      let delta=xy-map*0.5; let down=p.values[4].xy;\r
      let along=dot(delta,down); let across=dot(delta,vec2<f32>(-down.y,down.x));\r
      let rough=fbm((xy+vec2<f32>(phase,0.0))/(720.0*motif/2400.0),0u,4u,0.5,cell/(720.0*motif/2400.0));\r
      h=amp*(0.06+0.012*rough)+h*pow(valley_wall(along,across,cell),1.2);\r
    }\r
  }\r
  return coastalHeight(xy,clamp(h,0.3,p.values[1].x));\r
}\r
@compute @workgroup_size(8,8)\r
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {\r
  let n=u32(p.values[1].w); if(gid.x>=n || gid.y>=n){return;}\r
  let xy=p.values[2].xy+(vec2<f32>(gid.xy)+0.5)*p.values[2].w;\r
  let eps=p.values[3].w;\r
  let gx=(height_at(xy+vec2<f32>(eps,0.0))-height_at(xy-vec2<f32>(eps,0.0)))/(2.0*eps);\r
  let gy=(height_at(xy+vec2<f32>(0.0,eps))-height_at(xy-vec2<f32>(0.0,eps)))/(2.0*eps);\r
  let normal=normalize(vec3<f32>(-gx,-gy,1.0));\r
  output[gid.y*n+gid.x]=vec4<f32>(vec4<f32>(height_at(xy),normal));\r
}\r
`,Tn=`// Shared FP32 simplex and FBM kernels.\r
fn smooth01(t0: f32) -> f32 {\r
  let t = clamp(t0, 0.0, 1.0); return t*t*(3.0-2.0*t);\r
}\r
fn simplex(xy: vec2<f32>, which: u32) -> f32 {\r
  let f2 = 0.3660254037844386; let g2 = 0.21132486540518713;\r
  let ij = vec2<i32>(floor(xy + (xy.x + xy.y)*f2));\r
  let a = xy - (vec2<f32>(ij) - f32(ij.x + ij.y)*g2);\r
  let step = select(vec2<i32>(0,1), vec2<i32>(1,0), a.x > a.y);\r
  let ii = u32(ij.x & 255); let jj = u32(ij.y & 255); let base = which*512u;\r
  let coords = array<vec2<f32>,3>(a, a-vec2<f32>(step)+g2, a-1.0+2.0*g2);\r
  let indices = array<u32,3>(ii+perm[base+jj], ii+u32(step.x)+perm[base+jj+u32(step.y)], ii+1u+perm[base+jj+1u]);\r
  var result = 0.0;\r
  for(var k=0u; k<3u; k++) {\r
    let v = coords[k]; let q = 0.5-v.x*v.x-v.y*v.y;\r
    if(q > 0.0) {\r
      let grad = gradients[which*32u+(perm[base+indices[k]] & 31u)];\r
      result += q*q*q*q*dot(grad,v);\r
    }\r
  }\r
  return 75.0*result;\r
}\r
fn fbm(xy: vec2<f32>, which: u32, octaves: u32, gain: f32, footprint: f32) -> f32 {\r
  var amp=1.0; var freq=1.0; var sum=0.0; var norm=0.0;\r
  for(var o=0u; o<octaves; o++) {\r
    let weight = 1.0-smooth01((footprint*freq-0.125)/0.125);\r
    if(weight > 0.0) { sum += amp*weight*simplex(xy*freq+vec2<f32>(f32(o)*17.3,-f32(o)*9.1),which); }\r
    norm += amp; amp *= gain; freq *= 2.0;\r
  }\r
  return sum/norm;\r
}\r
\r
fn ridge(xy:vec2<f32>,octaves:u32)->f32 {\r
  var amp=1.0;var freq=1.0;var sum=0.0;var norm=0.0;var weight=1.0;\r
  for(var o=0u;o<octaves;o++){let r=1.0-abs(simplex(xy*freq+vec2<f32>(f32(o)*31.7,f32(o)*5.3),1u));let v=r*r*weight;weight=clamp(v*1.6,0.0,1.0);sum+=amp*(0.5+(v-0.5));norm+=amp;amp*=0.5;freq*=2.0;}\r
  return sum/norm;\r
}\r
`,$r=`// Same noise octaves and physical wavelengths as erosion::mountain.\r
struct Params { values: array<vec4<f32>, 3> }\r
@group(0) @binding(0) var<uniform> p: Params;\r
@group(0) @binding(1) var<storage, read> perm: array<u32>;\r
@group(0) @binding(2) var<storage, read> gradients: array<vec2<f32>>;\r
@group(0) @binding(3) var<storage, read_write> output: array<vec4<f32>>;\r
// NOISE_KERNEL\r
@compute @workgroup_size(8,8)\r
fn coarse(@builtin(global_invocation_id) id: vec3<u32>) {\r
  let n=u32(p.values[0].z);\r
  if(id.x>=n || id.y>=n){return;}\r
  let xy=vec2<f32>(id.xy)*p.values[1].x+(0.5*p.values[1].x+p.values[1].y);\r
  output[id.y*n+id.x]=vec4<f32>(\r
    fbm(xy/p.values[1].z+vec2<f32>(3.1,-1.7),0u,3u,0.5,0.0),\r
    fbm(xy/(2700.0*p.values[0].w)+vec2<f32>(8.4,0.0),1u,3u,0.5,0.0),\r
    fbm(xy/p.values[1].w,1u,3u,0.5,0.0),ridge(xy/p.values[1].z+vec2<f32>(5.7,-3.2),3u));\r
}\r
@compute @workgroup_size(8,8)\r
fn fine(@builtin(global_invocation_id) id: vec3<u32>) {\r
  let n=u32(p.values[0].y);\r
  if(id.x>=n || id.y>=n){return;}\r
  let xy=(vec2<f32>(id.xy)+0.5)*p.values[2].w;\r
  output[id.y*n+id.x]=vec4<f32>(\r
    fbm(xy/p.values[2].x+vec2<f32>(11.3,0.0),1u,2u,0.5,0.0),\r
    fbm(xy/p.values[2].x+vec2<f32>(-4.7,2.9),1u,2u,0.5,0.0),\r
    ridge(xy/p.values[2].y,u32(p.values[2].z)),0.0);\r
}\r
`,Ci=`// Seeded finite volcanic geometry. Shared by generation and camera sampling.\r
fn volcanoGeometry(xy:vec2<f32>)->vec3<f32> {\r
  let a=volcanicParams(0u); let b=volcanicParams(1u); let c=volcanicParams(2u);\r
  let d=xy-a.xy; let rotated=vec2<f32>(d.x*b.x+d.y*b.y,(-d.x*b.y+d.y*b.x)/a.w);\r
  let outline=fbm(xy/(900.0*c.y)+vec2<f32>(c.x,-2.3),0u,3u,0.5,0.0);\r
  let geographic=fbm((xy+vec2<f32>(c.x,0.0))/(620.0*c.y),1u,3u,0.5,0.0);\r
  let wobble=1.0+select(0.12,0.18,c.z!=0.0)*outline+0.055*geographic;\r
  let radius=length(rotated)/(a.z*wobble);\r
  let azimuth=atan2(rotated.y,rotated.x);\r
  // Low azimuthal harmonics: lobed or elongated rims, as VolcanoShape::geometry.\r
  let lobes=1.0+(0.04+0.08*volcanoVariety(0u))*cos(2.0*(azimuth-6.283185307*volcanoVariety(1u)))\r
    +0.06*volcanoVariety(2u)*cos(3.0*(azimuth-6.283185307*volcanoVariety(3u)));\r
  let rim=(select(0.255,0.55,c.z!=0.0)+select(0.030,0.045,c.z!=0.0)*fbm(xy/(420.0*c.y)+vec2<f32>(c.x,0.0),1u,3u,0.5,0.0))*lobes;\r
  return vec3<f32>(radius,rim,azimuth);\r
}\r
// Seeded shape variety in [0, 1) from the phase; VolcanoShape::variety.\r
fn volcanoVariety(k:u32)->f32 {\r
  let keys=array<f32,6>(0.618034,0.414214,0.732051,0.236068,0.645751,0.302776);\r
  return fract(volcanicParams(2u).x*keys[k]);\r
}\r
fn volcanoOpening(g:vec3<f32>)->f32 {\r
  if(volcanicParams(2u).z==0.0){return 0.0;}\r
  let b=volcanicParams(1u); let angle=abs(atan2(sin(g.z-b.z),cos(g.z-b.z)));\r
  return (1.0-smooth01((angle-b.w*0.40)/(b.w*0.60)))*smooth01((g.x/g.y-0.30)/0.30);\r
}\r
fn volcanoProtection(xy:vec2<f32>)->f32 {\r
  if(volcanicParams(2u).z==2.0){return 1.0-smooth01((plateauBoundary(xy).y+0.03)/0.10);}\r
  let g=volcanoGeometry(xy);\r
  return (1.0-smooth01((g.x-g.y)/(g.y*0.12)))*(1.0-volcanoOpening(g));\r
}\r
fn volcanoInfluence(xy:vec2<f32>)->f32 {\r
  let c=volcanicParams(2u);let g=volcanoGeometry(xy);\r
  let apron=select(1.05,1.18,c.z!=0.0);\r
  let t=clamp((g.x-(apron-0.25))/0.40,0.0,1.0);\r
  let outline=1.0-t*t*t*(t*(6.0*t-15.0)+10.0);\r
  // Circular support vanishes before the local raster edge, including corners.\r
  let s=clamp((length(xy/(2400.0*c.y)-0.5)-0.39)/0.10,0.0,1.0);\r
  return outline*(1.0-s*s*s*(s*(6.0*s-15.0)+10.0));\r
}\r
fn volcanoElevation(xy:vec2<f32>)->f32 {\r
  if(volcanicParams(2u).z==2.0){return plateauElevation(xy);}\r
  let g=volcanoGeometry(xy); let b=volcanicParams(1u); let c=volcanicParams(2u); let collapsed=c.z!=0.0;\r
  let v0=volcanoVariety(0u); let v1=volcanoVariety(1u); let v2=volcanoVariety(2u);\r
  let v3=volcanoVariety(3u); let v4=volcanoVariety(4u); let v5=volcanoVariety(5u);\r
  var floor=select(0.26+0.20*v0,0.03+0.12*v2,collapsed); let start=select(0.36,0.58,collapsed);\r
  let sag=0.5+0.5*cos(g.z-6.283185307*v5);\r
  let crest=select(0.98,0.96,collapsed)*(1.0-0.18*v4*sag*sag); let apron=select(1.05,1.18,collapsed);\r
  let exponent=select(1.6,1.45,collapsed)*(0.8+0.45*v1);\r
  let uw=g.x*vec2<f32>(cos(g.z),sin(g.z));\r
  let tilt=select(6.283185307*v2,b.z,collapsed);\r
  floor+=0.035*(0.4+v4)*dot(uw,vec2<f32>(cos(tilt),sin(tilt)))/g.y;\r
  let t=clamp((g.x/g.y-start)/(1.0-start),0.0,1.0);\r
  let bowl=floor+(crest-floor)*t*t*t*(t*(6.0*t-15.0)+10.0);\r
  let outer=crest*pow(max(0.0,1.0-(g.x-g.y)/(apron-g.y)),exponent);\r
  let crown=smooth01((g.x/g.y-0.94)/0.12);\r
  var cone=mix(bowl,outer,crown);\r
  if(v3>0.4){\r
    let base=select(0.255,0.55,collapsed); let angle=6.283185307*v0+1.3;\r
    let offset=(0.15+0.45*v4)*base;\r
    let size=base*select(0.30+0.20*v5,0.14+0.12*v5,collapsed);\r
    let d=length(uw-offset*vec2<f32>(cos(angle),sin(angle)))/size;\r
    let inside=1.0-smooth01((g.x/g.y-0.70)/0.20);\r
    let height=0.10+0.25*v1;\r
    let vent=select(-(0.06+0.10*v1)*(1.0-smooth01(d)),height*(1.0-smooth01(d))-0.45*height*(1.0-smooth01(d/0.35)),collapsed);\r
    cone+=vent*inside;\r
  }\r
  let opening=volcanoOpening(g);\r
  if(collapsed){let outlet=floor*(1.0-smooth01((g.x-g.y*0.65)/(1.18-g.y*0.65)));cone=mix(cone,outlet,opening);}\r
  let flutes=ridge(xy/(360.0*c.y),3u)-0.5;\r
  let wall=fbm(xy/(150.0*c.y),0u,3u,0.5,0.0);\r
  let interior=1.0-smooth01((g.x/g.y-0.82)/0.18);\r
  let crater=fbm(xy/(380.0*c.y),1u,3u,0.5,0.0);\r
  let warp=g.z+0.45*fbm(vec2<f32>(cos(g.z)*1.3+c.x,sin(g.z)*1.3),0u,2u,0.5,0.0);
  let gate=smooth01((fbm(vec2<f32>(cos(g.z)*2.6-c.x,sin(g.z)*2.6+g.x*1.4),1u,2u,0.5,0.0)+0.15)/0.45);
  let gullies=(ridge(vec2<f32>(cos(warp)*4.5+c.x,sin(warp)*4.5+g.x*2.3),3u)-0.5)*gate;\r
  let flank=crown*(1.0-smooth01(((g.x-g.y)/(apron-g.y)-0.55)/0.40));\r
  let rough=fbm((xy+vec2<f32>(volcanicParams(3u).x,0.0))/(720.0*c.y),0u,4u,0.5,0.0);\r
  let texture=(0.018*rough+(0.055*flutes+0.025*wall)*cone+(0.02+0.05*v5)*gullies*flank)*(1.0-interior)+0.012*crater*interior;\r
  return c.w*(0.035+cone+texture*(1.0-opening));\r
}\r
\r
// Signed union of lobes, bays and detached mesas; shared with the CPU shape.\r
fn plateauBoundary(xy:vec2<f32>)->vec2<f32>{\r
  let a=volcanicParams(0u);let b=volcanicParams(1u);let c=volcanicParams(2u);let d=(xy-a.xy)/a.z;\r
  let rotated=vec2<f32>(d.x*b.x+d.y*b.y,(-d.x*b.y+d.y*b.x)/a.w);\r
  let warped=rotated+0.10*vec2<f32>(fbm(xy/(700.0*c.y)+vec2<f32>(c.x,0.0),0u,3u,0.5,0.0),fbm(xy/(700.0*c.y)-vec2<f32>(0.0,c.x),1u,3u,0.5,0.0));\r
  let detached=b.w>0.72;var boundary=select(length(warped)-0.31,10.0,detached);\r
  let count=3u+u32(floor(b.w*5.0));\r
  for(var i=0u;i<count;i++){\r
    let f=f32(i);let angle=c.x*0.13+f*2.399963;\r
    let radius=0.28+0.29*(0.5+0.5*sin(c.x*0.37+f*1.71));\r
    let lobe=select(0.20,0.14,detached)+0.10*(0.5+0.5*sin(c.x*0.83+f*2.31));\r
    boundary=min(boundary,length(warped-radius*vec2<f32>(cos(angle),sin(angle)))-lobe);\r
  }\r
  if(b.w<0.45){let angle=c.x*0.21;boundary=max(boundary,0.27-length(warped-0.44*vec2<f32>(cos(angle),sin(angle))));}\r
  boundary=max(boundary,length(d)-0.80);\r
  return vec2<f32>(rotated.x,boundary);\r
}\r
fn plateauInfluence(xy:vec2<f32>)->f32{return 1.0-smooth01((plateauBoundary(xy).y+0.01)/0.15);}\r
fn plateauElevation(xy:vec2<f32>)->f32{\r
  let a=volcanicParams(0u);let b=volcanicParams(1u);let c=volcanicParams(2u);\r
  let apron=1.0-smooth01((plateauBoundary(xy).y+0.03)/0.10);\r
  // Former summit shelves/detail inside the retained multi-lobe footprint.\r
  let d=(xy-a.xy)/a.z;\r
  let rotated=vec2<f32>(d.x*b.x+d.y*b.y,(-d.x*b.y+d.y*b.x)/a.w);\r
  let radial=length(rotated);\r
  let summitBoundary=radial+0.12*fbm(xy/(840.0*c.y)+vec2<f32>(c.x,0.0),0u,4u,0.5,0.0)+0.025*fbm(xy/(500.0*c.y),1u,2u,0.5,0.0);\r
  let upper=(1.0-smooth01((summitBoundary-b.z)/0.11))*apron;\r
  let lobe=smooth01((fbm(xy/(650.0*c.y)+vec2<f32>(c.x,0.0),1u,3u,0.5,0.0)-0.03)/0.22);\r
  let buttes=smooth01((fbm(xy/(510.0*c.y)-vec2<f32>(c.x,0.0),0u,3u,0.5,0.0)-0.16)/0.22)*(1.0-smooth01((radial-1.0)/0.22));\r
  let remnant=ridge(xy/(250.0*c.y),4u);\r
  let rough=fbm((xy+vec2<f32>(volcanicParams(3u).x,0.0))/(720.0*c.y),0u,4u,0.5,0.0);\r
  return c.w*(0.06+0.60*apron+0.20*upper+0.035*lobe*apron+0.08*buttes*(1.0-apron)+0.012*remnant*upper+0.010*rough);\r
}\r
`,Wr=`// The dedicated third simplex stream matches Rust's shore-noise fork.
// Sixteen header vec4s (profile, smoothing and natural slope, cliff and shore cut, character, six bumps, then the
// relief fit: shift/median/inverse spread/drowning and band/shelf/sea count/field n), then
// the sea capsules, two vec4s each (endpoints; radii), then the optional row-major n*n
// sea field padded to a vec4, then each land capsule is three vec4s:
// endpoints; radii/scale/phase; islet height/center/apron. Same layout as Rust \`Coast\`.
@group(0) @binding(6) var<storage, read> coast: array<vec4<f32>>;
fn coastFieldValue(base:u32,k:u32)->f32 {
  return coast[base+k/4u][k%4u];
}
// Cell-centred bilinear sea distance, with constant extension beyond the grid.
fn coastSeaField(point:vec2<f32>,n:u32,base:u32)->f32 {
  let f=clamp(point*f32(n)-vec2<f32>(0.5),vec2<f32>(0.0),vec2<f32>(f32(n-1u)));
  let i0=vec2<u32>(floor(f));let i1=min(i0+vec2<u32>(1u),vec2<u32>(n-1u));
  let t=f-vec2<f32>(i0);
  let north=mix(coastFieldValue(base,i0.y*n+i0.x),coastFieldValue(base,i0.y*n+i1.x),t.x);
  let south=mix(coastFieldValue(base,i1.y*n+i0.x),coastFieldValue(base,i1.y*n+i1.x),t.x);
  return mix(north,south,t.y);
}
// The same C2 width field as Rust smoothing_width, from the shore-noise permutation.
fn coastSplineWeights(t:f32)->vec4<f32> {
  let t2=t*t;let t3=t2*t;
  return vec4<f32>((1.0-t)*(1.0-t)*(1.0-t),3.0*t3-6.0*t2+4.0,-3.0*t3+3.0*t2+3.0*t+1.0,t3)/6.0;
}
fn coastWidthWave(xy:vec2<f32>)->f32 {
  let point=xy/1200.0;let cell=vec2<i32>(floor(point));let f=fract(point);
  let wx=coastSplineWeights(f.x);let wy=coastSplineWeights(f.y);var wave=0.0;
  for(var j=0u;j<4u;j++){for(var i=0u;i<4u;i++){
    let cx=u32((cell.x+i32(i)-1)&255);let cy=u32((cell.y+i32(j)-1)&255);
    let value=f32(perm[1024u+cx+perm[1024u+cy]])/127.5-1.0;
    wave+=wx[i]*wy[j]*value;
  }}
  return tanh(2.0*wave);
}
// As Rust \`relief_rank\`, \`rise\` and \`cliff\`.
fn coastRank(height:f32)->f32 {let fit=coast[14];return tanh(clamp((height-fit.y)*fit.z,-9.0,9.0));}
fn coastRise(x:f32,toe:f32)->f32 {let t=clamp(x,0.0,1.0);return t*t*(3.0-2.0*t)+toe*t*(1.0-t)*(1.0-t);}
fn coastCliff(gentle:f32,islet:f32,width:f32)->f32 {
  var limit=min(coast[2].x,width*0.004);
  if(islet>0.0){limit=min(limit,islet*0.04);}
  return limit*smooth01((0.28-gentle)/0.2);
}
fn coastalHeight(xy:vec2<f32>, terrainHeight:f32)->f32 {
  let config=coast[0];let mask=u32(config.x);
  if(mask==0u){return terrainHeight;}
  // Same marine datum and smooth positive floor as Rust coastal plains.
  var height=terrainHeight;
  let datum=coast[1].w;
  if(datum>0.0){let relative=height-datum;height=0.3+0.5*(relative+sqrt(relative*relative+1.0));}
  let spans=coast[2].zw;let frameScale=min(spans.x,spans.y);
  let grid=xy/p.values[0].x;
  let uv=select(vec2<f32>(0.5)+(grid-vec2<f32>(0.5))/spans,grid,spans==vec2<f32>(1.0));
  let footprint=p.values[2].w/p.values[0].x/frameScale;
  let seaCount=u32(coast[15].z);let fieldN=u32(coast[15].w);
  let fieldBase=16u+2u*seaCount;
  var distance=-2.0;var scale=0.2;var isletHeight=0.0;var apron=1.0;
  if(mask!=255u){
    let character=coast[6];let fine=coast[7];
    let warped=uv+character.x*vec2<f32>(fbm(uv/character.y+vec2<f32>(5.2,1.3),2u,3u,0.5,footprint/character.y),
      fbm(uv/character.y+vec2<f32>(-7.7,9.1),2u,3u,0.5,footprint/character.y));
    // Union of the traced field and edge-sea capsules, positive in the sea.
    var sea=-10.0;
    if(fieldN>0u){
      sea=coastSeaField(warped,fieldN,fieldBase);
    }
    for(var k=0u;k<seaCount;k++){
      let ends=coast[16u+k*2u];let radii=coast[17u+k*2u];let delta=ends.zw-ends.xy;
      let t=clamp(dot(warped-ends.xy,delta)/max(dot(delta,delta),1e-12),0.0,1.0);
      sea=max(sea,mix(radii.x,radii.y,t)-length(warped-ends.xy-t*delta));
    }
    distance=-sea
      +character.z*fbm(uv/character.w,2u,7u,0.56,footprint/character.w)
      +fine.x*fbm(uv/fine.y,2u,5u,0.55,footprint/fine.y);
  }
  var cachedPhase=-1.0;var detail=0.0;
  let land=fieldBase+(fieldN*fieldN+3u)/4u;
  for(var i=0u;i<u32(config.y);i++){
    let ends=coast[land+i*3u];let shape=coast[land+1u+i*3u];let geology=coast[land+2u+i*3u];let delta=ends.zw-ends.xy;
    let t=clamp(dot(uv-ends.xy,delta)/max(dot(delta,delta),1e-12),0.0,1.0);
    let base=mix(shape.x,shape.y,t)-length(uv-ends.xy-t*delta);let s=shape.z;
    if(base+s*0.165<=distance){continue;}
    if(shape.w!=cachedPhase){
      detail=s*(0.14*fbm(uv/(s*1.1)+vec2<f32>(shape.w,-shape.w),2u,7u,0.56,footprint/(s*1.1))
        +0.025*fbm(uv/(s*0.13)+vec2<f32>(-shape.w,shape.w),2u,4u,0.55,footprint/(s*0.13)));
      cachedPhase=shape.w;
    }
    if(base+detail>distance){
      distance=base+detail;scale=s;apron=geology.w;
      // Same shared rise as Rust: a few meters, no tiny-islet or rocky relief.
      isletHeight=geology.x;
      if(apron>1.0){
        let size=smooth01((s/3.0-0.009)/0.016);
        let radial=length(uv-geology.yz)/(s*0.6);
        let rise=8.0*(0.75+0.25*cos(shape.w));
        isletHeight+=rise*size*(1.0-smooth01(radial));
      }
    }
  }
  // Stretches of coast, as Rust \`gentleness\`.
  let gentle=smooth01(fbm(uv/0.21+vec2<f32>(11.7,-4.2),2u,3u,0.5,0.0)+0.5);
  // Seeded bays and headlands, as in Rust; islets keep their own outline.
  if(isletHeight==0.0){
    for(var k=0u;k<min(u32(coast[7].z),6u);k++){
      let bump=coast[8u+k];let d2=dot(uv-bump.xy,uv-bump.xy)/(bump.z*bump.z);
      if(d2<1.0){distance+=bump.w*(1.0-d2)*(1.0-d2);}
    }
    // Fitted shift and relief drowning, as Rust \`Coast::distance\`.
    let fit=coast[14];distance+=fit.x;
    distance+=fit.w*coastRank(height)*smooth01(1.0-abs(distance)/coast[15].x);
    // Fractal cut near the shoreline, as Rust \`shore_cut\`.
    let near=1.0-abs(distance)/0.03;
    if(near>0.0){distance+=coast[2].y*(1.15-gentle)*smooth01(near)*fbm(uv/0.012+vec2<f32>(31.7,-8.3),2u,4u,0.6,footprint/0.012);}
  }
  distance*=frameScale;scale*=frameScale;
  let width=p.values[0].x;
  let islet=isletHeight>0.0;
  if(islet){height=isletHeight;}
  if(distance<=0.0){
    let ramp=max(min(max(config.z,height/(width*0.45)),scale*0.18),config.w/width);
    return -config.w*coastRise(-distance/(4.0*ramp*apron*coast[15].y*(0.65+1.1*gentle)),0.5);
  }
  // Smooth low-frequency stretches of variable width, matching Rust smoothing_width.
  let metres=distance*width;let profile=coast[1];
  let isletSize=select(0.0,scale*width,islet);
  let cliff=coastCliff(gentle,isletSize,width);
  var band=profile.x;
  if(profile.y>0.0){band*=1.0+profile.y*coastWidthWave(xy);}
  band=min(band,width*0.12)*(1.0-0.85*smooth01(cliff/20.0));
  var ground=height;
  if(band>0.0){ground*=coastRise(metres/band,0.3);}
  if(ground<=0.0){return ground;}
  // Natural height limit behind the shore, as Rust \`ceiling\`.
  var rank=0.0;
  if(!islet){rank=coastRank(height);}
  let steep=1.0-gentle;
  let tilt=clamp(sqrt(250.0/max(profile.x,40.0)),0.5,1.6);
  let slope=profile.z*(0.65+0.7*steep)*tilt*(1.0+0.35*rank)/sqrt(apron);
  let beach=0.25+0.75*steep;
  let ease=beach+(1.0-beach)*metres/(metres+min(width*0.012,120.0));
  var limit=cliff*smooth01(metres/(1.0+0.6*cliff))+slope*metres*ease;
  // Mainland release, as Rust \`release\`: a parabola continued at its slope once the ceiling rises at SHORE_TALUS (0.55).
  if(!islet&&coast[0].x!=255.0){let radius=130.0*clamp(1500.0/max(scale*width,1.0),1.0,6.0);let cap=max(0.55-slope,0.0);let knee=radius*cap;limit+=select(cap*(metres-0.5*knee),metres*metres/(2.0*radius),metres<knee);}
  let low=min(ground,limit);let ratio=low/max(ground,limit);let square=ratio*ratio;
  return low/sqrt(sqrt(1.0+square*square));
}
`;let gn;const Yr=["flat","hills","mountains","mixed","high-mountains","valley","volcano","caldera","plateau","canyon"];async function Ln(){return gn??=(async()=>{const t=await navigator.gpu?.requestAdapter({powerPreference:"high-performance"});if(!t)return;const{maxBufferSize:n,maxStorageBufferBindingSize:r}=t.limits,i=await t.requestDevice({requiredFeatures:t.features.has("timestamp-query")?["timestamp-query"]:[],requiredLimits:{maxBufferSize:n,maxStorageBufferBindingSize:r}}),o={device:i,pipelines:new Map,lost:!1};return i.lost.then(()=>{o.lost=!0,gn=void 0}),o})().catch(()=>{}),gn}async function Vr(t,n){if(t==="wasm")return;const r=await Ln();if(!r||r.lost)return;const i=n==="flat"?0:n==="valley"?2:n==="volcano"||n==="caldera"||n==="plateau"?3:1,o=`${t}:${i}`;let a=r.pipelines.get(o);return a||(a=(async()=>{const l=jr.replace("// NOISE_KERNEL",Tn).replace("// VOLCANIC_KERNEL",Ci).replace("// COAST_KERNEL",Wr),u=r.device.createShaderModule({code:l});return r.device.createComputePipelineAsync({layout:"auto",compute:{module:u,entryPoint:"main",constants:{FAMILY:i}}})})(),a.catch(()=>{}),r.pipelines.set(o,a)),{context:r,pipeline:a}}const Jr=["hills","mountains","mixed","high-mountains","valley","volcano","caldera","plateau","canyon"];async function ti(t,n,r){const i=t.device,o=nt(n).n,a=i.createBindGroupLayout({entries:[{binding:0,visibility:GPUShaderStage.COMPUTE,buffer:{type:"uniform"}},{binding:1,visibility:GPUShaderStage.COMPUTE,buffer:{type:"read-only-storage"}},{binding:2,visibility:GPUShaderStage.COMPUTE,buffer:{type:"read-only-storage"}},{binding:3,visibility:GPUShaderStage.COMPUTE,buffer:{type:"storage"}}]}),l=n.generationCompute==="gpu-all"?["coarse","fine"]:["fine"],u=l.map(c=>{const f=`generation:${c}`;let d=t.pipelines.get(f);if(!d){const y=i.createShaderModule({code:$r.replace("// NOISE_KERNEL",Tn)});d=i.createComputePipelineAsync({layout:i.createPipelineLayout({bindGroupLayouts:[a]}),compute:{module:y,entryPoint:c}}),t.pipelines.set(f,d)}return d}),s=Vt.generation_at_resolution(n.seed,n.width,n.relief,n.motifSize,o),e=[];try{const c=s.parameters();n.procedural?.regionalN&&(c[2]=n.procedural.regionalN,c[4]=n.width*1.44/c[2]),c[6]*=n.procedural?.noiseScale??1;const f=(p,g)=>{const h=i.createBuffer({size:p.byteLength,usage:g|GPUBufferUsage.COPY_DST});return e.push(h),i.queue.writeBuffer(h,0,p),h},d=[f(c,GPUBufferUsage.UNIFORM),f(s.permutations(),GPUBufferUsage.STORAGE),f(s.gradients(),GPUBufferUsage.STORAGE)];r?.("GPU · compilation des shaders de bruit…",{stage:"gpu-noise-compile"});const y=await zt(Promise.all(u));r?.("GPU · calcul des bruits du relief…",{stage:"gpu-noise"});const k=l.map(p=>p==="coarse"?c[2]:c[1]).map((p,g)=>{const h=p*p*16,m=i.createBuffer({size:h,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC}),R=i.createBuffer({size:h,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST});e.push(m,R);const C=i.createBindGroup({layout:y[g].getBindGroupLayout(0),entries:[...d,m].map((M,_)=>({binding:_,resource:{buffer:M}}))}),A=i.createCommandEncoder(),F=A.beginComputePass();return F.setPipeline(y[g]),F.setBindGroup(0,C),F.dispatchWorkgroups(Math.ceil(p/8),Math.ceil(p/8)),F.end(),A.copyBufferToBuffer(m,0,R,0,h),i.queue.submit([A.finish()]),R}),z=i.queue.onSubmittedWorkDone().then(()=>r?.("GPU · lecture des bruits calculés…",{stage:"gpu-readback"}),()=>{}),x=await Promise.all(k.map(async p=>{await p.mapAsync(GPUMapMode.READ);const g=new Float32Array(p.getMappedRange().slice(0));return p.unmap(),g}));return await z,{coarse:l.length===2?x[0]:new Float32Array,fine:x[x.length-1]}}finally{s.free(),e.forEach(c=>c.destroy())}}class ni{constructor(n,r,i,o){this.state=n,this.pipeline=r,this.mode=i,this.buffers=[],this.capacity=0,this.parameters=o.sampling_parameters(),this.sourceN=o.source_resolution();let a=0;for(let e=this.sourceN;e>=1;e=Math.floor(e/2))a+=e*e;const l=this.parameters[5]===3?2:1;if(a*l*4>n.device.limits.maxStorageBufferBindingSize)throw new Error(`Champ physique ${this.sourceN}² trop grand pour l'échantillonnage GPU ; utilisez le calcul CPU.`);const u=o.sampling_field();this.hasField=u.length>0;const s=u.length?u:new Float32Array(1);if(s.byteLength>n.device.limits.maxStorageBufferBindingSize)throw new Error(`Champ physique ${this.sourceN}² trop grand pour l'échantillonnage GPU ; utilisez le calcul CPU.`);this.field=this.upload(s),this.perm=this.upload(o.sampling_permutations()),this.gradients=this.upload(o.sampling_gradients()),this.branches=this.upload(o.sampling_branches()),this.coast=this.upload(o.coast_parameters()),this.uniform=this.upload(new Float32Array(36),GPUBufferUsage.UNIFORM)}get lost(){return this.state.lost}upload(n,r=GPUBufferUsage.STORAGE){const i=this.state.device.createBuffer({size:Math.max(4,n.byteLength),usage:r|GPUBufferUsage.COPY_DST});return this.buffers.push(i),this.state.device.queue.writeBuffer(i,0,n),i}prepareCoastField(n){return this.dispatchField({x:0,y:0,extent:n.width,resolution:this.sourceN},n),this.output}dispatchField(n,r){const{x:i,y:o,extent:a,resolution:l}=n;if(![i,o,a,l].every(Number.isFinite)||i<0||o<0||a<=0||i+a>r.width+1e-4||o+a>r.width+1e-4||!Number.isInteger(l)||l<16||l>8192)throw new Error("Région d’échantillonnage invalide.");const u=this.state.device,s=a/l,e=Math.max(r.motifSize/65536,s*.5),c=this.parameters,f=Math.floor(Math.log2(this.sourceN)),d=Math.min(f,Math.log2(Math.max(1,s*(r.relief==="flat"&&c[5]!==4?2/r.motifSize:1/r.width)*this.sourceN))),y=new Float32Array([c[0],c[1],c[2],c[3],c[4],c[5],this.hasField?1:0,l,i,o,a,s,Math.floor(d),Math.min(f,Math.floor(d)+1),d-Math.floor(d),e,c[6],c[7],this.sourceN,f,...Array.from({length:16},(x,p)=>c[8+p]??0)]),S=l*l*16;S>this.capacity&&(this.output?.destroy(),this.capacity=S,this.output=u.createBuffer({size:S,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC}),this.group=u.createBindGroup({layout:this.pipeline.getBindGroupLayout(0),entries:[this.uniform,this.field,this.perm,this.gradients,this.output,this.branches,this.coast].map((x,p)=>({binding:p,resource:{buffer:x}}))})),u.queue.writeBuffer(this.uniform,0,y);const k=u.createCommandEncoder(),z=k.beginComputePass();z.setPipeline(this.pipeline),z.setBindGroup(0,this.group),z.dispatchWorkgroups(Math.ceil(l/8),Math.ceil(l/8)),z.end(),u.queue.submit([k.finish()])}async sample(n,r,i,o){const a=performance.now(),l=this.state.device,{x:u,y:s,extent:e,resolution:c}=n;this.dispatchField(n,r);const f=c*c*16,d=l.createCommandEncoder();(!this.readback||this.readback.size<f)&&(this.readback?.destroy(),this.readback=l.createBuffer({size:f,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ})),d.copyBufferToBuffer(this.output,0,this.readback,0,f),l.queue.submit([d.finish()]),await this.readback.mapAsync(GPUMapMode.READ,0,f);const y=this.readback.getMappedRange(0,f).slice(0);this.readback.unmap();const S=new Float32Array(y),k=new Float32Array(c*c),z=new Float32Array(c*c),x=new Float32Array(c*c),p=new Float32Array(c*c);let g=1/0,h=-1/0;for(let m=0;m<c*c;m++){const R=m*4;k[m]=S[R],z[m]=S[R+1],x[m]=S[R+2],p[m]=S[R+3],g=Math.min(g,k[m]),h=Math.max(h,k[m])}if(!Number.isFinite(g)||!Number.isFinite(h))throw new Error("Sortie GPU non finie.");return{x:u,y:s,width:e,resolution:c,minHeight:g,maxHeight:h,globalMinHeight:i,globalMaxHeight:o,motifSize:r.motifSize,height:k,normalX:z,normalY:x,normalZ:p,caveMask:new Uint8Array,generationMs:performance.now()-a,backend:this.mode,samplingMs:performance.now()-a}}dispose(){this.buffers.forEach(n=>n.destroy()),this.buffers=[],this.output?.destroy(),this.readback?.destroy()}}const Kr=`// Positive cubic B-spline: no overshoot across coarse drainage steps.\r
fn compactWeights(t:f32)->vec4<f32>{let q=1.0-t;return vec4<f32>(q*q*q,3.0*t*t*t-6.0*t*t+4.0,-3.0*t*t*t+3.0*t*t+3.0*t+1.0,t*t*t)/6.0;}\r
fn compactRegional(pos:vec2<f32>)->f32{\r
  let xy=vec2<i32>(floor(pos));let wx=compactWeights(fract(pos.x));let wy=compactWeights(fract(pos.y));var value=0.0;\r
  for(var y=0u;y<4u;y++){for(var x=0u;x<4u;x++){value+=wx[x]*wy[y]*at(xy+vec2<i32>(i32(x)-1,i32(y)-1),false);}}\r
  return value;\r
}\r
\r
// Unlike the old smoothstep, regional mountain coverage has no clipped upper band.\r
fn compactMountainWeight(distribution:f32,mix:f32)->f32{\r
  let x=(distribution+(mix-.5)*1.4)/.28;\r
  return .5+.5*x/sqrt(1.0+x*x);\r
}\r
@compute @workgroup_size(256)\r
fn compactInitialize(@builtin(global_invocation_id) id:vec3<u32>){\r
  let i=id.x;if(i>=count()){return;}let n=size();\r
  let xy=(vec2<f32>(f32(i%n),f32(i/n))+.5)*p.values[1].x+p.values[1].y;\r
  let env=fbm(xy/p.values[1].z+vec2<f32>(3.1,-1.7),0u,3u,.5,0.0);\r
  let distribution=fbm(xy/(2700.0*p.values[0].w)+vec2<f32>(8.4,0.0),1u,3u,.5,0.0);\r
  let mix=p.values[3].z;\r
  let mountains=select(smooth01((distribution+(mix-.5)*1.4+.28)/.56),compactMountainWeight(distribution,mix),p.values[7].x>0.0);\r
  let q=dot(xy-p.values[0].x*.5,p.values[5].xy)/p.values[0].x;\r
  let skeleton=ridge(xy/p.values[1].z+vec2<f32>(5.7,-3.2),3u);\r
  let crest=1.0+p.values[7].x*mountains*(.24+1.8*skeleton*skeleton-1.0);\r
  let u=max(.12,.7+.5*env-.25*q)*(.20+.80*mountains)*crest;\r
  let border=f32(min(min(i%n,i/n),min(n-1u-i%n,n-1u-i/n)))/(.1*f32(n));\r
  nodes[i].uplift=u*(.25+.75*smooth01(border));\r
  nodes[i].routingPriority=seededRoutingPriority(i);\r
  nodes[i].h=select(2.5*u+.6*fbm(xy/p.values[1].w,1u,3u,.5,0.0),0.0,edge(i));nodes[i].acc=1.0;\r
}\r
\r
// Compact-source detail. Same scalar equations as terrainPhasor.ts.\r
fn phSmooth(a:f32,b:f32,v:f32)->f32{let t=clamp((v-a)/(b-a),0.0,1.0);return t*t*(3.0-2.0*t);}\r
fn phHash(x:i32,y:i32,seed:u32)->f32{\r
  var h=(bitcast<u32>(x)*0x1f123bb5u) ^ (bitcast<u32>(y)*0x5f356495u) ^ seed;\r
  h=(h^(h>>16u))*0x7feb352du;h=(h^(h>>15u))*0x846ca68bu;return f32(h^(h>>16u))/4294967296.0;\r
}\r
fn phHeight(pos:vec2<f32>)->f32{\r
  let n=sourceSize();let q=clamp(pos/p.values[8].x-0.5,vec2<f32>(0.0),vec2<f32>(f32(n-1u)));let a=vec2<u32>(floor(q));let t=fract(q);\r
  let b=min(a+1u,vec2<u32>(n-1u));\r
  return mix(mix(fine[a.y*n+a.x].x,fine[a.y*n+b.x].x,t.x),mix(fine[b.y*n+a.x].x,fine[b.y*n+b.x].x,t.x),t.y);\r
}\r
fn compactPhasor(i:u32)->f32{\r
  let h=fine[i].x;let intensity=p.values[8].z;if(intensity<=0.0){return h;}\r
  let cell=p.values[8].x;let n=sourceSize();let pos=(vec2<f32>(f32(i%n),f32(i/n))+0.5)*cell;\r
  let span=max(cell,p.values[8].w*.3);\r
  let ex=vec2<f32>(span,0.0);let ey=vec2<f32>(0.0,span);\r
  let l=phHeight(pos-ex);let r=phHeight(pos+ex);let t=phHeight(pos-ey);let b=phHeight(pos+ey);\r
  let slope=length(vec2<f32>(r-l,b-t))/(2.0*span);let curvature=(l+r+t+b-4.0*h)/(span*span);\r
  let mask=phSmooth(.012,.20,slope)*(1.0-phSmooth(.0005,.004,curvature))*phSmooth(1.0,12.0,h);\r
  if(mask<=0.0){return h;}\r
  let seed=u32(p.values[8].y);var delta=0.0;var parent=1.0;var wave=p.values[8].w;\r
  for(var octave=0u;octave<3u;octave++){\r
    let resolved=phSmooth(4.0,7.0,wave/cell);\r
    if(resolved>0.0){\r
      let c=vec2<i32>(floor(pos/wave));var re=0.0;var im=0.0;var weight=0.0;\r
      for(var dy=-2;dy<=2;dy++){for(var dx=-2;dx<=2;dx++){\r
        let ix=c.x+dx;let iy=c.y+dy;let key=seed+octave*17u;\r
        let point=(vec2<f32>(f32(ix),f32(iy))+.15+.7*vec2<f32>(phHash(ix,iy,key),phHash(ix,iy,key+1u)))*wave;\r
        let off=(pos-point)/wave;let radius=length(off);if(radius>=2.0){continue;}\r
        let step=max(cell,wave*.4);let ox=vec2<f32>(step,0.0);let oy=vec2<f32>(0.0,step);\r
        let g=vec2<f32>(phHeight(point+ox)-phHeight(point-ox),phHeight(point+oy)-phHeight(point-oy));let len=max(1e-6,length(g));\r
        let jitter=(phHash(ix,iy,key+2u)-.5)*.5;let cs=cos(jitter);let sn=sin(jitter);\r
        let across=vec2<f32>(-g.y*cs-g.x*sn,-g.y*sn+g.x*cs)/len;\r
        let angle=6.28318530718*(dot(off,across)*(.85+.3*phHash(ix,iy,seed+3u))+phHash(ix,iy,seed+4u));\r
        let w=exp(-2.0*dot(off,off))*(1.0-phSmooth(1.3,2.0,radius));re+=w*cos(angle);im+=w*sin(angle);weight+=w;\r
      }}\r
      let cosine=clamp(re/sqrt(re*re+im*im+.015*weight*weight+1e-12),-1.0,1.0);let pattern=.636619772368*asin(cosine);\r
      delta+=min(wave*.025,slope*wave*.12)*intensity*mask*resolved*parent*pattern;\r
      parent*=.2*phSmooth(-.8,.7,pattern);\r
    }\r
    wave/=3.0;\r
  }\r
  return max(.3,h+delta);\r
}\r
\r
// Optional inspector reconstruction warp; the compact fast default remains zero.\r
fn compactReconstructionPoint(xy:vec2<f32>)->vec2<f32>{\r
 let warp=p.values[13].y*min(16.0*p.values[0].w,p.values[1].x*.9);\r
 if(warp==0.0){return xy;}\r
 return xy+warp*vec2<f32>(fbm(xy/p.values[2].x+vec2<f32>(11.3,0.),1u,2u,.5,0.),fbm(xy/p.values[2].x+vec2<f32>(-4.7,2.9),1u,2u,.5,0.));\r
}\r
\r
// The compact preset's positive reconstruction, selected by the shared scheduler.\r
@compute @workgroup_size(256)\r
fn compactReconstruct(@builtin(global_invocation_id) id:vec3<u32>,@builtin(num_workgroups) groups:vec3<u32>){let i=cellId(id,groups);let n=sourceSize();if(i>=n*n){return;}let xy=(vec2<f32>(f32(i%n),f32(i/n))+0.5)*p.values[2].w;var r=0.0;if(p.values[4].x>0.0 && !openSeaSource(i)){r=ridge(xy/p.values[2].y,u32(p.values[2].z));}fine[i]=vec4<f32>(compactRegional((compactReconstructionPoint(xy)-p.values[1].y)/p.values[1].x-0.5),1.0,r,0.0);}\r
`,Xr=`// Inspector-only readout. It never modifies simulation heights or drainage.
@compute @workgroup_size(256)
fn generationPreview(@builtin(global_invocation_id) id:vec3<u32>,@builtin(num_workgroups) groups:vec3<u32>){
  let i=cellId(id,groups);let n=sourceSize();if(i>=n*n){return;}let mode=p.values[7].w;
  if(mode==1.0){outputHeight[i]=fine[i].x;}
  else if(mode==2.0){outputHeight[i]=fine[i].w;}
  // Show the calibrated height now, without changing fine.x read by detail's gradients.
  else if(mode==4.0){outputHeight[i]=max(.3,fine[i].x*p.values[3].x*(1.-.2*p.values[4].z)/control.p99);}
  else if(mode==5.0){outputHeight[i]=fine[i].x*p.values[3].x*(1.-.2*p.values[4].z)/control.p99;}
  else{let xy=(vec2<f32>(f32(i%n),f32(i/n))+.5)*p.values[2].w;outputHeight[i]=sample((xy-p.values[1].y)/p.values[1].x-.5,false);}
}

@compute @workgroup_size(256)
fn generationPlainPack(@builtin(global_invocation_id) id:vec3<u32>,@builtin(num_workgroups) groups:vec3<u32>){let i=cellId(id,groups);if(i<sourceCount()){outputHeight[i]=fine[i].x;}}

// Preserve the other simulation channels when applying an early coast.
@compute @workgroup_size(256)
fn generationRegionalRead(@builtin(global_invocation_id) id:vec3<u32>){if(id.x<count()){outputHeight[id.x]=nodes[id.x].h;}}
@compute @workgroup_size(256)
fn generationCut(@builtin(global_invocation_id) id:vec3<u32>,@builtin(num_workgroups) groups:vec3<u32>){
  let i=cellId(id,groups);let mode=p.values[7].w;
  if(mode==0.0){if(i<count()){nodes[i].h=outputHeight[i];}return;}
  if(i>=sourceCount()){return;}
  if(mode==4.0){fine[i].x=outputHeight[i]*control.p99/max(.0001,p.values[3].x*(1.-.2*p.values[4].z));}
  else if(mode==2.0){fine[i].w=outputHeight[i];}
  else{fine[i].x=outputHeight[i];}
}
@compute @workgroup_size(256)
fn generationPhasorPack(@builtin(global_invocation_id) id:vec3<u32>,@builtin(num_workgroups) groups:vec3<u32>){let i=cellId(id,groups);if(i>=sourceCount()){return;}if(openSeaSource(i)){outputHeight[i]=fine[i].x;}else{outputHeight[i]=compactPhasor(i);}}

@compute @workgroup_size(1)
fn generationUnitScale(){control.p99=max(.0001,p.values[3].x*(1.0-.2*p.values[4].z));}
@compute @workgroup_size(256)
fn generationKeepDatum(@builtin(global_invocation_id) id:vec3<u32>,@builtin(num_workgroups) groups:vec3<u32>){let i=cellId(id,groups);if(i<sourceCount()){fine[i].x=max(.3,fine[i].w);}}
@compute @workgroup_size(256)
fn generationReconstruct(@builtin(global_invocation_id) id:vec3<u32>,@builtin(num_workgroups) groups:vec3<u32>){
 let i=cellId(id,groups);let n=sourceSize();if(i>=n*n){return;}let xy=(vec2<f32>(f32(i%n),f32(i/n))+.5)*p.values[2].w;
 let pos=(compactReconstructionPoint(xy)-p.values[1].y)/p.values[1].x-.5;
 var h=0.;if(p.values[7].w==1.0){h=compactRegional(pos);}else{h=sample(pos,false);}
 var r=.5;if(p.values[4].x>0. && !openSeaSource(i)){r=ridge(xy/p.values[2].y,u32(p.values[2].z));}
 let drainage=sample((xy-p.values[1].y)/p.values[1].x-.5,true);
 fine[i]=vec4<f32>(h,1.-.85*p.values[4].z*smooth01((drainage-4.)/max(12.,f32(count())*.001-4.)),r,0.);
}
`,Zr=`// Full FP32 regional erosion. Dispatches are global synchronization boundaries.
// values[12..14]: overridable settings (fill ×, sill carve, final carve, incision
// slope | thermal ×, warp ×, routed surface, surface carve); see GenerationNoisePlan.
struct Params { values: array<vec4<f32>, 14> }
struct Node {
  h: f32, uplift: f32, acc: f32, receiver: i32,
  flood: array<vec2<f32>,2>, flow: vec4<f32>, state: array<vec2<f32>,2>,
  thermal: vec2<f32>, nextH: f32, routingPriority: f32,
  parent: atomic<u32>, bottom: atomic<u32>, spill: atomic<u32>, pour: atomic<u32>,
  breached: atomic<u32>,
}
struct Control {
  flags: array<atomic<u32>,2>, errors: atomic<u32>, seaReady: u32,
  histogram: array<atomic<u32>,256>,
  prefix: u32, quantileIndex: u32, selected: u32, pad: u32,
  p99: f32, p1: f32,
  solveSteps:u32, maxSolveSteps:array<u32,4>,
  // 128² bits over the map. They travel with stage checkpoints, as \`control\` does.
  seaLand:array<atomic<u32>,512>, openSea:array<u32,512>,
}
@group(0) @binding(0) var<uniform> p: Params;
@group(0) @binding(1) var<storage, read> perm: array<u32>;
@group(0) @binding(2) var<storage, read> gradients: array<vec2<f32>>;
@group(0) @binding(3) var<storage, read_write> nodes: array<Node>;
@group(0) @binding(4) var<storage, read_write> fine: array<vec4<f32>>;
@group(0) @binding(5) var<storage, read_write> control: Control;
@group(0) @binding(6) var<storage, read_write> outputHeight: array<f32>;
@group(0) @binding(7) var<storage, read_write> tileFlags: array<atomic<u32>>;
// NOISE_KERNEL
fn volcanicParams(i:u32)->vec4<f32>{return p.values[8u+i];}
// VOLCANIC_KERNEL
const directions = array<vec2<i32>,8>(vec2<i32>(1,0),vec2<i32>(1,1),vec2<i32>(0,1),vec2<i32>(-1,1),vec2<i32>(-1,0),vec2<i32>(-1,-1),vec2<i32>(0,-1),vec2<i32>(1,-1));
const distances = array<f32,8>(1.0,1.4142135623730951,1.0,1.4142135623730951,1.0,1.4142135623730951,1.0,1.4142135623730951);
fn size() -> u32 {return u32(p.values[0].z);}
fn count() -> u32 {return size()*size();}
// Physical source grid, read from the uniform: changing it recompiles nothing.
fn sourceSize() -> u32 {return u32(p.values[0].y);}
fn sourceCount() -> u32 {return sourceSize()*sourceSize();}
// Above 65535 workgroups a source dispatch spills into y; the linear index is unchanged.
fn cellId(id:vec3<u32>,groups:vec3<u32>) -> u32 {return id.y*groups.x*256u+id.x;}
// Open sea: farther from land than the stages it skips can reach. \`seaReady\` stays
// zero until a coast is cut, so maps without sea pay one uniform-like load. A mask
// cell spans whole waves on large sources, which then skip together.
fn seaCell(xy:vec2<f32>)->i32 {
  let q=vec2<i32>(floor(xy/p.values[0].x*128.0));
  if(any(q<vec2<i32>(0)) || any(q>=vec2<i32>(128))){return -1;}
  return q.y*128+q.x;
}
fn openSeaAt(xy:vec2<f32>)->bool {
  if(control.seaReady==0u){return false;}
  let k=seaCell(xy);if(k<0){return false;}
  return (control.openSea[u32(k)>>5u]&(1u<<(u32(k)&31u)))!=0u;
}
fn openSeaSource(i:u32)->bool {let n=sourceSize();return openSeaAt((vec2<f32>(f32(i%n),f32(i/n))+0.5)*p.values[2].w);}
fn edge(i:u32) -> bool {let n=size();return i%n==0u || i/n==0u || i%n==n-1u || i/n==n-1u;}
fn neighbor(i:u32,d:u32) -> i32 {
  let n=i32(size());let q=vec2<i32>(i32(i)%n,i32(i)/n)+directions[d];
  if(any(q<vec2<i32>(0)) || any(q>=vec2<i32>(n))){return -1;}
  return q.y*n+q.x;
}
fn ordered(v:f32)->u32 {let b=bitcast<u32>(v);return select(b^0x80000000u,~b,(b&0x80000000u)!=0u);}
fn decoded(v:u32)->f32{return bitcast<f32>(select(~v,v^0x80000000u,(v&0x80000000u)!=0u));}
fn rootOf(i:u32)->u32 {
  var r=i;
  // Parents decrease monotonically; at most count() hops, with an explicit
  // final return for compilers which conservatively analyze loop exits.
  for(var step=0u;step<count();step++) {
    let next=atomicLoad(&nodes[r].parent);
    if(next==r || next==0xffffffffu){return next;}
    r=next;
  }
  atomicAdd(&control.errors,1u);
  return r;
}
fn lower(a:vec2<f32>,b:vec2<f32>)->bool {return a.x<b.x || (a.x==b.x && a.y<b.y);}
fn seededRoutingPriority(i:u32)->f32 {
  var tie=i^perm[(i>>8u)&255u];tie=(tie^(tie>>16u))*0x7feb352du;tie=(tie^(tie>>15u))*0x846ca68bu;tie^=tie>>16u;
  return 0.5+f32(tie&65535u)/65535.0;
}
@compute @workgroup_size(256)
fn initialize(@builtin(global_invocation_id) id:vec3<u32>){
  let i=id.x;if(i>=count()){return;}let n=size();
  let xy=(vec2<f32>(f32(i%n),f32(i/n))+0.5)*p.values[1].x+p.values[1].y;
  let env=fbm(xy/p.values[1].z+vec2<f32>(3.1,-1.7),0u,3u,0.5,0.0);
  let distribution=fbm(xy/(2700.0*p.values[0].w)+vec2<f32>(8.4,0.0),1u,3u,0.5,0.0);
  let mountains=smooth01((distribution+(p.values[3].z-0.5)*1.4+0.28)/0.56);
  let q=dot(xy-p.values[0].x*0.5,p.values[5].xy)/p.values[0].x;
  let skeleton=ridge(xy/p.values[1].z+vec2<f32>(5.7,-3.2),3u);
  let crest=1.0+p.values[7].x*mountains*(0.24+1.8*skeleton*skeleton-1.0);
  let u=max(0.12,0.7+0.5*env-0.25*q)*(0.20+0.80*mountains)*crest;
  let border=f32(min(min(i%n,i/n),min(n-1u-i%n,n-1u-i/n)))/(0.1*f32(n));
  nodes[i].uplift=u*(0.25+0.75*smooth01(border));
  // Seeded tie priority replaces the CPU heap's incidental order on equal
  // water levels. It affects routing only, never physical height/noise.
  nodes[i].routingPriority=seededRoutingPriority(i);
  nodes[i].h=select(2.5*u+0.6*fbm(xy/p.values[1].w,1u,3u,0.5,0.0),0.0,edge(i));nodes[i].acc=1.0;
}
@compute @workgroup_size(256)
fn uplift(@builtin(global_invocation_id) id:vec3<u32>){let i=id.x;if(i>=count()){return;}nodes[i].h=select(nodes[i].h+nodes[i].uplift*p.values[4].w,0.0,edge(i));}
@compute @workgroup_size(1)
fn start(){atomicStore(&control.flags[0],1u);atomicStore(&control.flags[1],1u);control.solveSteps=0u;}
@compute @workgroup_size(1)
fn clearNext(){let phase=u32(p.values[6].x);if(atomicLoad(&control.flags[phase])!=0u){control.solveSteps++;}atomicStore(&control.flags[1u-phase],0u);}
@compute @workgroup_size(1)
fn solveStats(){let mode=u32(p.values[6].y);control.maxSolveSteps[mode]=max(control.maxSolveSteps[mode],control.solveSteps);}
@compute @workgroup_size(256)
fn floodInit(@builtin(global_invocation_id) id:vec3<u32>){
  let i=id.x;let tiles=(size()+15u)/16u;let tileCount=tiles*tiles;
  if(i<tileCount){atomicStore(&tileFlags[i],1u);atomicStore(&tileFlags[tileCount+i],0u);}
  if(i>=count()){return;}nodes[i].flood[0]=select(vec2<f32>(3.4e38,1e9),vec2<f32>(nodes[i].h,0.0),edge(i));nodes[i].flood[1]=nodes[i].flood[0];
}
var<workgroup> tileA:array<vec2<f32>,324>;
var<workgroup> tileB:array<vec2<f32>,324>;
var<workgroup> tileH:array<f32,324>;
var<workgroup> tileCost:array<f32,324>;
var<workgroup> tileFlow:array<vec4<f32>,324>;
var<workgroup> tileActive:u32;
var<workgroup> tileChanged:atomic<u32>;
var<workgroup> roundChanged:atomic<u32>;
override SOLVE_MODE:u32=0u;
fn tileState(k:u32,step:u32)->vec2<f32>{if((step&1u)==0u){return tileA[k];}return tileB[k];}
// 16x16 interior plus a one-cell halo. Halo is immutable for one dispatch.
@compute @workgroup_size(16,16)
fn solveTile(@builtin(local_invocation_id) local:vec3<u32>,@builtin(workgroup_id) group:vec3<u32>){
  let lane=local.y*16u+local.x;let phase=u32(p.values[6].x);let mode=SOLVE_MODE;
  let tiles=(size()+15u)/16u;let tileId=group.y*tiles+group.x;let epoch=control.solveSteps;
  if(lane==0u){
    tileActive=atomicLoad(&control.flags[phase]);atomicStore(&tileChanged,0u);
    if(tileActive!=0u){
      tileActive=select(0u,1u,atomicLoad(&tileFlags[phase*tiles*tiles+tileId])==epoch);
    }
  }
  let run=workgroupUniformLoad(&tileActive);if(run==0u){return;}
  if(mode!=0u){
    let xy=group.xy*16u+local.xy;let valid=all(xy<vec2<u32>(size()));let i=xy.y*size()+xy.x;
    var state=vec2<f32>(0.0,1.0);if(valid){state=nodes[i].state[phase];}
    if(state.y==0.0){atomicStore(&tileChanged,1u);}workgroupBarrier();
    if(lane==0u){tileActive=atomicLoad(&tileChanged);}
    let unresolved=workgroupUniformLoad(&tileActive);
    if(unresolved==0u){
      // A completed graph cell never changes again. Synchronize the opposite
      // global phase before skipping this tile's halo loads and local rounds.
      if(valid){nodes[i].state[1u-phase]=state;}return;
    }
    if(lane==0u){atomicStore(&tileChanged,0u);}workgroupBarrier();
  }
  let base=vec2<i32>(group.xy*16u)-1;let n=i32(size());
  for(var k=lane;k<324u;k+=256u){
    let xy=base+vec2<i32>(i32(k%18u),i32(k/18u));
    var state=vec2<f32>(3.4e38,1e9);var h=3.4e38;var cost=1.0;var flow=vec4<f32>(-1.0);
    if(all(xy>=vec2<i32>(0)) && all(xy<vec2<i32>(n))){let i=u32(xy.y*n+xy.x);if(mode==0u){h=nodes[i].h;cost=nodes[i].routingPriority;state=nodes[i].flood[phase];}else{if(mode==1u){flow=nodes[i].flow;}state=nodes[i].state[phase];}}
    tileA[k]=state;tileB[k]=state;
    if(mode==0u){tileH[k]=h;tileCost[k]=cost;}else if(mode==1u){tileFlow[k]=flow;}
  }
  workgroupBarrier();
  let xy=group.xy*16u+local.xy;let valid=all(xy<vec2<u32>(size()));let i=xy.y*size()+xy.x;let k=(local.y+1u)*18u+local.x+1u;
  let original=tileA[k];
  var incisionFactor=0.0;var ownFlow=vec4<f32>(-1.0);var ownHeight=0.0;
  if(valid && mode>=2u){incisionFactor=nodes[i].nextH;ownFlow=nodes[i].flow;ownHeight=nodes[i].h;}
  var value=original;
  for(var step=0u;step<16u;step++){
    if((step&3u)==0u){if(lane==0u){atomicStore(&roundChanged,0u);}workgroupBarrier();}
    let previous=value;
    if(valid){
      if(mode==0u){
        if(!edge(i)){
          for(var d=0u;d<8u;d++){let j=u32(i32(k)+directions[d].y*18+directions[d].x);let a=tileState(j,step);let level=max(tileH[k],a.x);
            if(level>value.x){continue;}
            // Prefer existing low terrain inside a filled basin. A positive
            // seeded cost breaks equal-level routing ties without raising h.
            var distance=0.0;
            if(tileH[k]<=a.x){
              if(level==value.x && a.y>=value.y){continue;}
              let depthCost=1.0+8.0*exp(-max(0.0,level-(tileH[k]+tileH[j])*0.5)/max(0.1,p.values[1].x*0.1));
              let tieCost=(tileCost[k]+tileCost[j])*0.5;
              distance=a.y+distances[d]*depthCost*tieCost;
            }
            let candidate=vec2<f32>(level,distance);if(lower(candidate,value)){value=candidate;}}
        }
      } else if(value.y==0.0){
        var ready=true;var result=1.0;
        if(mode==1u){
          for(var d=0u;d<8u;d++){let j=u32(i32(k)+directions[d].y*18+directions[d].x);let f=tileFlow[j];var weight=0.0;if(f.x==f32(i)){weight+=1.0-f.z;}if(f.y==f32(i)){weight+=f.z;}if(weight>0.0){let state=tileState(j,step);if(state.y==0.0){ready=false;break;}result+=state.x*weight;}}
        } else {
          let f=ownFlow;result=ownHeight;
          if(f.x>=0.0){
            let a=u32(f.x);let offset=vec2<i32>(i32(a%size())-i32(xy.x),i32(a/size())-i32(xy.y));let j=u32(i32(k)+offset.y*18+offset.x);let state=tileState(j,step);var low=state.x;ready=state.y!=0.0;
            if(f.y>=0.0 && f.z>0.0){let b=u32(f.y);let off=vec2<i32>(i32(b%size())-i32(xy.x),i32(b/size())-i32(xy.y));let s=u32(i32(k)+off.y*18+off.x);let other=tileState(s,step);low=(1.0-f.z)*low+f.z*other.x;ready=ready && other.y!=0.0;}
            result=min(result,(result+incisionFactor*low)/(1.0+incisionFactor));
          }
        }
        if(ready){value=vec2<f32>(result,1.0);}
      }
    }
    // Identical Jacobi rounds, alternating the two shared arrays. Both halos
    // remain immutable. A fixed point over four rounds needs no further work.
    if(any(value!=previous)){atomicStore(&roundChanged,1u);}
    if((step&1u)==0u){tileB[k]=value;}else{tileA[k]=value;}workgroupBarrier();
    if((step&3u)==3u){
      if(lane==0u){tileActive=atomicLoad(&roundChanged);}
      let changed=workgroupUniformLoad(&tileActive);if(changed==0u){break;}
    }
  }
  if(valid){
    if(mode==0u){nodes[i].flood[1u-phase]=value;}else{nodes[i].state[1u-phase]=value;}
    if(any(value!=original)){
      // Wake self to continue propagation and synchronize both global phases.
      // Only changed halo cells can affect another tile: edge/corner bits name
      // the corresponding destinations in a row-major 3x3 neighborhood.
      var mask=16u;
      if(local.x==0u){mask|=8u;}if(local.x==15u){mask|=32u;}
      if(local.y==0u){mask|=2u;}if(local.y==15u){mask|=128u;}
      if(local.x==0u && local.y==0u){mask|=1u;}if(local.x==15u && local.y==0u){mask|=4u;}
      if(local.x==0u && local.y==15u){mask|=64u;}if(local.x==15u && local.y==15u){mask|=256u;}
      atomicOr(&tileChanged,mask);
    }
  }
  // Convergence is a Boolean OR: one device-wide write per changed tile avoids
  // hundreds of thousands of contenders on the same global flag.
  workgroupBarrier();
  if(lane==0u && atomicLoad(&tileChanged)!=0u){
    atomicStore(&control.flags[1u-phase],1u);
    let mask=atomicLoad(&tileChanged);
    for(var dy=-1;dy<=1;dy++){for(var dx=-1;dx<=1;dx++){
      let xy=vec2<i32>(group.xy)+vec2<i32>(dx,dy);let bit=u32((dy+1)*3+dx+1);
      if((mask&(1u<<bit))!=0u && all(xy>=vec2<i32>(0)) && all(xy<vec2<i32>(i32(tiles)))){
        atomicStore(&tileFlags[(1u-phase)*tiles*tiles+u32(xy.y)*tiles+u32(xy.x)],epoch+1u);
      }
    }}
  }
}
// Filled height controls real slopes. A weighted outlet potential orders flats
// without changing elevations; steepest potential and D-infinity split avoid
// the fixed-direction channels produced by unit D8 hop counts.
@compute @workgroup_size(256)
fn receivers(@builtin(global_invocation_id) id:vec3<u32>){
  let i=id.x;if(i>=count()){return;}let current=nodes[i].flood[0];
  var best=0.0;var bestFlat=0.0;var receiver=-1;var lowest=3.4e38;
  if(!edge(i)){for(var d=0u;d<8u;d++){
    let r=neighbor(i,d);if(r<0){continue;}let other=nodes[u32(r)].flood[0];if(!lower(other,current)){continue;}
    let drop=(current.x-other.x)/distances[d];let flatDrop=(current.y-other.y)/distances[d];let h=nodes[u32(r)].h;
    if(drop>best || (drop==0.0 && best==0.0 && (flatDrop>bestFlat || (flatDrop==bestFlat && h<lowest)))){
      receiver=r;best=drop;bestFlat=flatDrop;lowest=h;
    }
  }}
  nodes[i].receiver=receiver;
}
@compute @workgroup_size(256)
fn flow(@builtin(global_invocation_id) id:vec3<u32>){
  let i=id.x;if(i>=count()){return;}let r=nodes[i].receiver;var f=vec4<f32>(f32(r),-1.0,0.0,1.0);
  if(r>=0){let a=u32(r);let diag=abs(i32(i%size())-i32(a%size()))+abs(i32(i/size())-i32(a/size()))==2;f.w=select(1.0,1.4142135623730951,diag);let center=nodes[i].flood[0];let outlet=nodes[a].flood[0];let flat=center.x==outlet.x;
    var best=select(center.x-outlet.x,center.y-outlet.y,flat)/f.w;
    for(var d=0u;d<8u;d++){let ar=neighbor(i,d);let br=neighbor(i,(d+1u)&7u);if(ar<0 || br<0){continue;}
      let af=nodes[u32(ar)].flood[0];let bf=nodes[u32(br)].flood[0];
      if(!lower(af,center) || !lower(bf,center)){continue;}
      if(flat && (af.x!=center.x || bf.x!=center.x)){continue;}
      let u=vec2<f32>(directions[d]);let v=vec2<f32>(directions[(d+1u)&7u]);
      let da=select(center.x-af.x,center.y-af.y,flat);let db=select(center.x-bf.x,center.y-bf.y,flat);let det=u.x*v.y-u.y*v.x;
      let g=vec2<f32>((da*v.y-db*u.y)/det,(db*u.x-da*v.x)/det);let ca=u.x*g.y-u.y*g.x;let cb=g.x*v.y-g.y*v.x;if(ca<0.0 || cb<0.0){continue;}let slope=length(g);if(slope<=best){continue;}let t=clamp(atan2(ca,dot(u,g))/0.7853981633974483,0.0,1.0);best=slope;f=vec4<f32>(f32(ar),f32(br),t,(1.0-t)*distances[d]+t*distances[(d+1u)&7u]);
    }
  }nodes[i].flow=f;
}
@compute @workgroup_size(256)
fn graphInit(@builtin(global_invocation_id) id:vec3<u32>){
  let i=id.x;let tiles=(size()+15u)/16u;let tileCount=tiles*tiles;
  if(i<tileCount){atomicStore(&tileFlags[i],1u);atomicStore(&tileFlags[tileCount+i],0u);}
  if(i>=count()){return;}let mode=u32(p.values[6].y);
  // Surface graphs take open sea as a resolved, fixed base level: its tiles leave the solve at once.
  let n=size();let fixedSea=p.values[7].w==1.0 && openSeaAt((vec2<f32>(f32(i%n),f32(i/n))+0.5)*p.values[1].x+p.values[1].y);
  let value=select(1.0,nodes[i].h,mode>=2u);nodes[i].state[0]=vec2<f32>(value,select(0.0,1.0,fixedSea));nodes[i].state[1]=nodes[i].state[0];
  // Heights, accumulation and receivers remain fixed throughout this solve.
  // Cache the coefficient in scratch consumed only later by thermal/diffusion.
  var factor=0.0;let f=nodes[i].flow;
  if(mode>=2u && f.x>=0.0){
    factor=min(6.0,p.values[5].z*min(sqrt(nodes[i].acc),4.0*sqrt(0.004)*p.values[0].w*2400.0/p.values[1].x)/f.w);
    var originalLow=nodes[u32(f.x)].h;
    if(f.y>=0.0 && f.z>0.0){originalLow=mix(originalLow,nodes[u32(f.y)].h,f.z);}
    let slope=max(0.0,(nodes[i].h-originalLow)/(p.values[1].x*f.w));
    let response=slope*slope/(slope*slope+p.values[12].w*p.values[12].w);
    if(mode==3u){
      let threshold=p.values[3].w*0.10;
      let localResponse=0.08+0.92*slope*slope/(slope*slope+threshold*threshold);
      factor=min(4.0,p.values[5].z*min(sqrt(nodes[i].acc),4.0*sqrt(0.004)*p.values[0].w*2400.0/p.values[1].x)*localResponse/f.w);
    }else{factor*=response;}
  }
  nodes[i].nextH=factor;
}
@compute @workgroup_size(256)
fn graphFinish(@builtin(global_invocation_id) id:vec3<u32>){let i=id.x;if(i>=count()){return;}let s=nodes[i].state[0];if(s.y==0.0){atomicAdd(&control.errors,1u);}if(p.values[6].y==1.0){nodes[i].acc=s.x;}else{nodes[i].h=select(s.x,0.0,edge(i) && p.values[6].y==2.0);}}
@compute @workgroup_size(1)
fn floodCheck(){if(atomicLoad(&control.flags[0])!=0u){atomicAdd(&control.errors,1u);}}
@compute @workgroup_size(256)
fn pitInit(@builtin(global_invocation_id) id:vec3<u32>){let i=id.x;if(i>=count()){return;}atomicStore(&nodes[i].parent,select(0xffffffffu,i,nodes[i].flood[0].x-nodes[i].h>0.05));atomicStore(&nodes[i].bottom,0xffffffffu);atomicStore(&nodes[i].spill,0xffffffffu);atomicStore(&nodes[i].pour,0xffffffffu);}
@compute @workgroup_size(256)
fn pitUnion(@builtin(global_invocation_id) id:vec3<u32>){let i=id.x;if(i>=count() || atomicLoad(&nodes[i].parent)==0xffffffffu){return;}for(var d=0u;d<8u;d++){let r=neighbor(i,d);if(r<0 || atomicLoad(&nodes[u32(r)].parent)==0xffffffffu){continue;}let a=rootOf(i);let b=rootOf(u32(r));atomicMin(&nodes[max(a,b)].parent,min(a,b));}}
@compute @workgroup_size(256)
fn pitCompress(@builtin(global_invocation_id) id:vec3<u32>){let i=id.x;if(i>=count() || atomicLoad(&nodes[i].parent)==0xffffffffu){return;}atomicStore(&nodes[i].parent,rootOf(i));}
@compute @workgroup_size(256)
fn pitReduce(@builtin(global_invocation_id) id:vec3<u32>){let i=id.x;if(i>=count()){return;}let root=atomicLoad(&nodes[i].parent);if(root==0xffffffffu){return;}atomicMin(&nodes[root].bottom,ordered(nodes[i].h));let r=nodes[i].receiver;if(r>=0 && atomicLoad(&nodes[u32(r)].parent)!=root){atomicMin(&nodes[root].spill,ordered(nodes[i].flood[0].x));}for(var d=0u;d<8u;d++){let r=neighbor(i,d);if(r>=0){let parent=atomicLoad(&nodes[u32(r)].parent);if(parent!=0xffffffffu && parent!=root){atomicAdd(&control.errors,1u);}}}}
@compute @workgroup_size(256)
fn pitPour(@builtin(global_invocation_id) id:vec3<u32>){let i=id.x;if(i>=count()){return;}let root=atomicLoad(&nodes[i].parent);if(root==0xffffffffu){return;}let r=nodes[i].receiver;if(r>=0 && atomicLoad(&nodes[u32(r)].parent)!=root && ordered(nodes[i].flood[0].x)==atomicLoad(&nodes[root].spill)){atomicMin(&nodes[root].pour,i);}}
@compute @workgroup_size(256)
fn pitFill(@builtin(global_invocation_id) id:vec3<u32>){let i=id.x;if(i>=count()){return;}let root=atomicLoad(&nodes[i].parent);if(root!=0xffffffffu && atomicLoad(&nodes[root].pour)!=0xffffffffu){let spill=decoded(atomicLoad(&nodes[root].spill));if(nodes[i].h<spill){nodes[i].h+=p.values[4].z*p.values[7].z*p.values[12].x*(spill-nodes[i].h);}}}
@compute @workgroup_size(256)
fn breachInit(@builtin(global_invocation_id) id:vec3<u32>){let i=id.x;if(i<count()){atomicStore(&nodes[i].breached,ordered(nodes[i].h));}}
// CPU sill_phase / sill_flow: physical wavelengths and a small bearing perturbation on gentle, descending ground.
fn sillPhase(pour:u32)->f32 {
  let hash=pour*747796405u+2891336453u;
  return f32((hash^(hash>>16u))&65535u)*(6.283185307179586/65536.0);
}
fn sillFlow(c:u32,arc:f32,phase:f32)->vec4<f32> {
  let f=nodes[c].flow;if(f.x<0.0){return f;}
  var d=0u;for(var k=0u;k<8u;k++){if(neighbor(c,k)==i32(f.x)){d=k;break;}}
  let current=nodes[c].flood[0];
  let slope=(current.x-nodes[u32(f.x)].flood[0].x)/(p.values[1].x*distances[d]);
  if(slope<=0.0 || slope>=0.01){return f;}
  let wave=0.7*sin(6.283185307179586*arc/1000.0+phase)+0.3*sin(6.283185307179586*arc/430.0+2.0*phase);
  var bearing=f32(d)+select(f.z,0.0,f.y<0.0)+0.8*(1.0-slope/0.01)*wave;
  bearing=min(7.999999,bearing-8.0*floor(bearing/8.0));
  let a=u32(floor(bearing));let b=(a+1u)&7u;let ar=neighbor(c,a);let br=neighbor(c,b);
  if(ar<0 || br<0){return f;}
  if(!lower(nodes[u32(ar)].flood[0],current) || !lower(nodes[u32(br)].flood[0],current)){return f;}
  let t=bearing-f32(a);
  return vec4<f32>(f32(ar),f32(br),t,(1.0-t)*distances[a]+t*distances[b]);
}
@compute @workgroup_size(256)
fn breach(@builtin(global_invocation_id) id:vec3<u32>){
  let i=id.x;if(i>=count() || atomicLoad(&nodes[i].parent)!=i){return;}let pour=atomicLoad(&nodes[i].pour);if(pour==0xffffffffu){return;}let frac=p.values[7].z;let spill=decoded(atomicLoad(&nodes[i].spill));let bottom=decoded(atomicLoad(&nodes[i].bottom));var current=min(nodes[pour].h,spill-frac*(spill-bottom));atomicMin(&nodes[pour].breached,ordered(current));var r=nodes[pour].receiver;
  // CPU \`carve_sills\`: the reach never descends under the depression's own floor (nor 0.5 m), and follows the
  // D-infinity pair with metre-scaled winding on gentle slopes; only already drained neighbours are eligible.
  // The outlet and the reach are cut to the profile itself, three cells wide: the eight neighbours of a reach cell
  // are lowered by its cut, never under its level (a one-cell cut does not survive the resampling to the source grid).
  let bed=max(0.5,bottom);var turn=0.0;var arc=0.0;let phase=sillPhase(pour);
  for(var k=0u;k<400u;k++){if(r<0){break;}current=max(bed,current-0.01*p.values[1].x);let old=nodes[u32(r)].h;if(old<=current){break;}atomicMin(&nodes[u32(r)].breached,ordered(current));for(var d=0u;d<8u;d++){let q=neighbor(u32(r),d);if(q>=0){atomicMin(&nodes[u32(q)].breached,ordered(max(current,nodes[u32(q)].h-(old-current))));}}let here=u32(r);let f=sillFlow(here,arc,phase);if(f.y<0.0){r=nodes[here].receiver;}else{turn+=f.z;if(turn>=0.5){turn-=1.0;r=i32(f.y);}else{r=i32(f.x);}}if(r>=0){let to=u32(r);let diagonal=here%size()!=to%size() && here/size()!=to/size();arc+=p.values[1].x*select(1.0,1.4142135623730951,diagonal);}}
}
@compute @workgroup_size(256)
fn breachFinish(@builtin(global_invocation_id) id:vec3<u32>){let i=id.x;if(i<count()){nodes[i].h=decoded(atomicLoad(&nodes[i].breached));}}
@compute @workgroup_size(256)
fn thermalFlux(@builtin(global_invocation_id) id:vec3<u32>){let i=id.x;if(i>=count()){return;}var total=0.0;var maximum=0.0;if(!edge(i)){for(var d=0u;d<8u;d++){let r=neighbor(i,d);let excess=max(0.0,nodes[i].h-nodes[u32(r)].h-p.values[3].w*p.values[6].z*p.values[1].x*distances[d]);total+=excess;maximum=max(maximum,excess);}}nodes[i].thermal=vec2<f32>(0.1*p.values[4].z*p.values[13].x*maximum,total);}
@compute @workgroup_size(256)
fn thermalApply(@builtin(global_invocation_id) id:vec3<u32>){let i=id.x;if(i>=count()){return;}var change=-nodes[i].thermal.x;for(var d=0u;d<8u;d++){let r=neighbor(i,d);if(r<0){continue;}let f=nodes[u32(r)].thermal;if(f.y>0.0){let excess=max(0.0,nodes[u32(r)].h-nodes[i].h-p.values[3].w*p.values[6].z*p.values[1].x*distances[d]);change+=f.x*excess/f.y;}}nodes[i].nextH=nodes[i].h+change;}
@compute @workgroup_size(256)
fn copyHeight(@builtin(global_invocation_id) id:vec3<u32>){let i=id.x;if(i<count()){nodes[i].h=nodes[i].nextH;}}
@compute @workgroup_size(256)
fn bounds(@builtin(global_invocation_id) id:vec3<u32>){let i=id.x;if(i<count()){nodes[i].h=select(nodes[i].h,0.0,edge(i));if(p.values[7].w!=0.0){nodes[i].h=max(0.0,nodes[i].h);}}}
@compute @workgroup_size(256)
fn diffuse(@builtin(global_invocation_id) id:vec3<u32>){let i=id.x;if(i>=count()){return;}var value=nodes[i].h;if(!edge(i)){var average=0.0;for(var d=0u;d<8u;d++){average+=nodes[u32(neighbor(i,d))].h*select(0.2,0.05,(d&1u)!=0u);}let weight=p.values[6].w*select(1.0,0.75,nodes[i].acc>=f32(count())*0.001);value=(1.0-weight)*value+weight*average;}nodes[i].nextH=value;}
fn at(i:vec2<i32>,drain:bool)->f32 {let n=i32(size());let j=u32(clamp(i.y,0,n-1)*n+clamp(i.x,0,n-1));return select(nodes[j].h,nodes[j].acc,drain);}
fn cubic(a:f32,b:f32,c:f32,d:f32,t:f32)->f32{return b+0.5*t*(c-a+t*(2.0*a-5.0*b+4.0*c-d+t*(3.0*(b-c)+d-a)));}
fn sample(pos:vec2<f32>,drain:bool)->f32 {
  let xy=vec2<i32>(floor(pos));let t=fract(pos);
  if(drain){return mix(mix(at(xy,true),at(xy+vec2<i32>(1,0),true),t.x),mix(at(xy+vec2<i32>(0,1),true),at(xy+1,true),t.x),t.y);}
  var rows:array<f32,4>;var lo=3.4e38;var hi=-3.4e38;
  for(var y=0u;y<4u;y++){var values:array<f32,4>;for(var x=0u;x<4u;x++){let v=at(xy+vec2<i32>(i32(x)-1,i32(y)-1),false);values[x]=v;lo=min(lo,v);hi=max(hi,v);}rows[y]=cubic(values[0],values[1],values[2],values[3],t.x);}
  return clamp(cubic(rows[0],rows[1],rows[2],rows[3],t.y),lo,hi);
}
@compute @workgroup_size(256)
fn reconstruct(@builtin(global_invocation_id) id:vec3<u32>,@builtin(num_workgroups) groups:vec3<u32>){let i=cellId(id,groups);let n=sourceSize();if(i>=n*n){return;}let xy=(vec2<f32>(f32(i%n),f32(i/n))+0.5)*p.values[2].w;let warp=p.values[13].y*min(16.0*p.values[0].w,p.values[1].x*0.9);let w=xy+warp*vec2<f32>(fbm(xy/p.values[2].x+vec2<f32>(11.3,0.0),1u,2u,0.5,0.0),fbm(xy/p.values[2].x+vec2<f32>(-4.7,2.9),1u,2u,0.5,0.0));let drainage=sample((xy-p.values[1].y)/p.values[1].x-0.5,true);var r=0.5;if(!openSeaSource(i)){r=ridge(xy/p.values[2].y,u32(p.values[2].z));}fine[i]=vec4<f32>(sample((w-p.values[1].y)/p.values[1].x-0.5,false),1.0-0.85*p.values[4].z*smooth01((drainage-4.0)/max(12.0,f32(count())*0.001-4.0)),r,0.0);}
// The amplitude percentile reads a lattice of at least 65536 cells, one in 16 from 1024² up.
fn percentileMask()->u32{return min(16u,1u<<firstLeadingBit(max(1u,sourceCount()>>16u)))-1u;}
fn percentileCount()->u32{
  let n=sourceSize();let mask=percentileMask();let stride=mask+1u;var total=0u;
  for(var row=0u;row<stride;row++){let column=(stride-((7u*row)&mask))&mask;total+=((n+mask-row)/stride)*((n+mask-column)/stride);}
  return total;
}
@compute @workgroup_size(1)
fn percentileInit(){control.prefix=0u;control.quantileIndex=select(u32(floor(0.99*f32(percentileCount()))),u32(floor(0.01*f32(sourceCount()))),p.values[7].x==1.0);}
@compute @workgroup_size(256)
fn histogramClear(@builtin(local_invocation_id) id:vec3<u32>){atomicStore(&control.histogram[id.x],0u);}
@compute @workgroup_size(256)
fn histogram(@builtin(global_invocation_id) id:vec3<u32>,@builtin(num_workgroups) groups:vec3<u32>,@builtin(local_invocation_id) local:vec3<u32>){
  atomicStore(&localHistogram[local.x],0u);workgroupBarrier();
  let i=cellId(id,groups);let n=sourceSize();
  if(i<n*n && (p.values[7].x!=0.0 || ((i%n+(i/n)*7u)&percentileMask())==0u)){
    let value=select(fine[i].x,fine[i].w,p.values[7].x==1.0);let bits=ordered(value);let shift=u32(p.values[7].y);let mask=select(0xffffffffu,0u,shift==24u)<<min(31u,shift+8u);
    if((bits&mask)==control.prefix){atomicAdd(&localHistogram[(bits>>shift)&255u],1u);}
  }
  workgroupBarrier();let frequency=atomicLoad(&localHistogram[local.x]);
  if(frequency!=0u){atomicAdd(&control.histogram[local.x],frequency);}
}
var<workgroup> localHistogram:array<atomic<u32>,256>;
@compute @workgroup_size(1)
fn percentileSelect(){let shift=u32(p.values[7].y);var quantileIndex=control.quantileIndex;var selected=0u;for(var bin=0u;bin<256u;bin++){let frequency=atomicLoad(&control.histogram[bin]);if(quantileIndex<frequency){selected=bin;break;}quantileIndex-=frequency;}control.quantileIndex=quantileIndex;control.prefix|=selected<<shift;if(shift==0u){let value=decoded(control.prefix);if(p.values[7].x==0.0){control.p99=max(0.0001,value);}else{control.p1=value;}}}
@compute @workgroup_size(256)
fn detail(@builtin(global_invocation_id) id:vec3<u32>,@builtin(num_workgroups) groups:vec3<u32>){let i=cellId(id,groups);let n=sourceSize();if(i>=n*n){return;}if(openSeaSource(i)){fine[i].w=max(0.3,fine[i].x*p.values[3].x*(1.0-0.2*p.values[4].z)/control.p99);return;}let x=i%n;let y=i/n;let gx=fine[y*n+min(x+1u,n-1u)].x-fine[y*n+select(x-1u,0u,x==0u)].x;let gy=fine[min(y+1u,n-1u)*n+x].x-fine[select(y-1u,0u,y==0u)*n+x].x;let amplitude=p.values[3].x*(1.0-0.2*p.values[4].z);let scale=amplitude/control.p99;let slope=length(vec2<f32>(gx,gy))*scale/(2.0*p.values[2].w);let extra=(fine[i].z-0.5)*p.values[4].x*amplitude*smooth01((slope-0.015)/0.3)*fine[i].y;fine[i].w=max(0.3,fine[i].x*scale+extra);}
@compute @workgroup_size(256)
fn normalize(@builtin(global_invocation_id) id:vec3<u32>,@builtin(num_workgroups) groups:vec3<u32>){let i=cellId(id,groups);if(i<sourceCount()){fine[i].x=max(0.3,1.0+fine[i].w-control.p1);}}
@compute @workgroup_size(256)
fn packHeight(@builtin(global_invocation_id) id:vec3<u32>,@builtin(num_workgroups) groups:vec3<u32>){let i=cellId(id,groups);if(i<sourceCount()){outputHeight[i]=fine[i].x;}}

@compute @workgroup_size(256)
fn volcanicInitial(@builtin(global_invocation_id) id:vec3<u32>,@builtin(num_workgroups) groups:vec3<u32>){
  let i=cellId(id,groups);let n=sourceSize();if(i>=n*n){return;}
  let xy=(vec2<f32>(f32(i%n),f32(i/n))+0.5)*p.values[2].w;
  fine[i].w=volcanoElevation(xy);
}
fn fineAt(xy:vec2<i32>)->f32{let n=i32(sourceSize());return fine[u32(clamp(xy.y,0,n-1)*n+clamp(xy.x,0,n-1))].w;}
fn fineSample(pos:vec2<f32>)->f32{
  let last=f32(sourceSize()-1u);let q=clamp(pos,vec2<f32>(0.0),vec2<f32>(last));let xy=vec2<i32>(floor(q));let t=fract(q);
  var value=mix(mix(fineAt(xy),fineAt(xy+vec2<i32>(1,0)),t.x),mix(fineAt(xy+vec2<i32>(0,1)),fineAt(xy+1),t.x),t.y);
  if(pos.x!=q.x){let a=vec2<f32>(max(0.0,q.x-1.0),q.y);let b=vec2<f32>(min(last,q.x+1.0),q.y);value+=(pos.x-q.x)*(fineAt(vec2<i32>(b))-fineAt(vec2<i32>(a)))/(b.x-a.x);}
  if(pos.y!=q.y){let a=vec2<f32>(q.x,max(0.0,q.y-1.0));let b=vec2<f32>(q.x,min(last,q.y+1.0));value+=(pos.y-q.y)*(fineAt(vec2<i32>(b))-fineAt(vec2<i32>(a)))/(b.y-a.y);}
  return value;
}
@compute @workgroup_size(256)
fn surfaceLoad(@builtin(global_invocation_id) id:vec3<u32>){let i=id.x;if(i>=count()){return;}let xy=(vec2<f32>(f32(i%size()),f32(i/size()))+0.5)*p.values[1].x+p.values[1].y;let h=fineSample(xy/p.values[2].w-0.5);nodes[i].h=h;nodes[i].uplift=h;nodes[i].acc=1.0;nodes[i].routingPriority=seededRoutingPriority(i);}
// Coast assembly uses x for height. Preserve signed meters throughout erosion.
@compute @workgroup_size(256)
fn coastLoad(@builtin(global_invocation_id) id:vec3<u32>,@builtin(num_workgroups) groups:vec3<u32>){let i=cellId(id,groups);if(i<sourceCount()){fine[i].w=fine[i].x;}}
@compute @workgroup_size(256)
fn coastResult(@builtin(global_invocation_id) id:vec3<u32>,@builtin(num_workgroups) groups:vec3<u32>){let i=cellId(id,groups);if(i<sourceCount()){fine[i].x=fine[i].w;}}
@compute @workgroup_size(256)
fn surfaceFlowInit(@builtin(global_invocation_id) id:vec3<u32>){let i=id.x;if(i<count()){nodes[i].flood[0]=vec2<f32>(nodes[i].h,0.0);}}
@compute @workgroup_size(256)
fn surfaceDelta(@builtin(global_invocation_id) id:vec3<u32>){let i=id.x;if(i<count()){nodes[i].h-=nodes[i].uplift;}}
@compute @workgroup_size(256)
fn surfaceReconstruct(@builtin(global_invocation_id) id:vec3<u32>,@builtin(num_workgroups) groups:vec3<u32>){let i=cellId(id,groups);let n=sourceSize();if(i>=n*n || openSeaSource(i)){return;}let xy=(vec2<f32>(f32(i%n),f32(i/n))+0.5)*p.values[2].w;fine[i].w+=surfaceSample((xy-p.values[1].y)/p.values[1].x-0.5);}

// Marks mask cells holding land, from the field a coast was just cut into.
// p.values[7].w names that field: 0 regional heights, 2 fine.w, otherwise fine.x.
@compute @workgroup_size(256)
fn seaLandMark(@builtin(global_invocation_id) id:vec3<u32>,@builtin(num_workgroups) groups:vec3<u32>){
  let i=cellId(id,groups);let kind=p.values[7].w;var h=0.0;var xy=vec2<f32>(0.0);
  if(kind==0.0){
    if(i>=count()){return;}let n=size();h=nodes[i].h;xy=(vec2<f32>(f32(i%n),f32(i/n))+0.5)*p.values[1].x+p.values[1].y;
  } else {
    if(i>=sourceCount()){return;}let n=sourceSize();h=select(fine[i].x,fine[i].w,kind==2.0);xy=(vec2<f32>(f32(i%n),f32(i/n))+0.5)*p.values[2].w;
  }
  if(h<=0.0){return;}
  let k=seaCell(xy);if(k<0){return;}
  let word=u32(k)>>5u;let bit=1u<<(u32(k)&31u);
  if((atomicLoad(&control.seaLand[word])&bit)==0u){atomicOr(&control.seaLand[word],bit);}
}
// A cell is open sea when no land lies within p.values[7].y mask cells. One thread per word.
@compute @workgroup_size(256)
fn seaMaskGrow(@builtin(global_invocation_id) id:vec3<u32>){
  let word=id.x;if(word>=512u){return;}let radius=i32(p.values[7].y);var bits=0u;
  for(var b=0u;b<32u;b++){
    let k=i32(word*32u+b);let x=k%128;let y=k/128;var open=true;
    for(var yy=max(0,y-radius);open && yy<=min(127,y+radius);yy++){
      for(var xx=max(0,x-radius);xx<=min(127,x+radius);xx++){
        let c=u32(yy*128+xx);
        if((atomicLoad(&control.seaLand[c>>5u])&(1u<<(c&31u)))!=0u){open=false;break;}
      }
    }
    if(open){bits|=1u<<b;}
  }
  control.openSea[word]=bits;
  if(word==0u){control.seaReady=1u;}
}

fn surfaceWeights(t:f32)->vec4<f32>{let t3=t*t*t;let omt=1.0-t;return vec4<f32>(omt*omt*omt,3.0*t3-6.0*t*t+4.0,-3.0*t3+3.0*t*t+3.0*t+1.0,t3)/6.0;}
fn surfaceSample(pos:vec2<f32>)->f32{
  let xy=vec2<i32>(floor(pos));let wx=surfaceWeights(fract(pos.x));let wy=surfaceWeights(fract(pos.y));var result=0.0;
  for(var y=0u;y<4u;y++){for(var x=0u;x<4u;x++){result+=at(xy+vec2<i32>(i32(x)-1,i32(y)-1),false)*wx[x]*wy[y];}}
  return result;
}

// Trunk-river incision: physical catchment drives depth and bank width, not a
// pre-drawn polyline or the eight directions of a grid-breach operation.
@compute @workgroup_size(256)
fn canyonSeed(@builtin(global_invocation_id) id:vec3<u32>){
  let i=id.x;if(i>=count()){return;}
  let motif=p.values[0].w*2400.0;
  let area=nodes[i].acc*p.values[1].x*p.values[1].x/(motif*motif);
  let importance=smooth01((sqrt(area)-0.10)/0.30);
  nodes[i].nextH=importance;
  nodes[i].state[0]=select(vec2<f32>(-1.0),vec2<f32>(f32(i%size()),f32(i/size())),importance>0.0);
  nodes[i].state[1]=nodes[i].state[0];
}
fn canyonScore(xy:vec2<f32>,seed:vec2<f32>)->f32{
  if(seed.x<0.0){return 0.0;}
  let importance=nodes[u32(seed.y)*size()+u32(seed.x)].nextH;
  let dose=p.values[5].w;let motif=p.values[0].w*2400.0;
  let width=motif*(0.008+0.065*sqrt(importance))*sqrt(dose);
  let distance=length(xy-seed)*p.values[1].x;
  return p.values[3].x*0.90*dose*importance*(1.0-smooth01(distance/width));
}
@compute @workgroup_size(256)
fn canyonSpread(@builtin(global_invocation_id) id:vec3<u32>){
  let i=id.x;if(i>=count()){return;}
  let phase=u32(p.values[6].x);let jump=i32(p.values[6].y);let xy=vec2<i32>(i32(i%size()),i32(i/size()));
  var best=nodes[i].state[phase];var value=canyonScore(vec2<f32>(xy),best);
  for(var d=0u;d<8u;d++){
    let q=xy+directions[d]*jump;if(any(q<vec2<i32>(0)) || any(q>=vec2<i32>(i32(size())))){continue;}
    let seed=nodes[u32(q.y)*size()+u32(q.x)].state[phase];let candidate=canyonScore(vec2<f32>(xy),seed);
    if(candidate>value || (candidate==value && seed.x>=0.0 && (best.x<0.0 || seed.y<best.y || (seed.y==best.y && seed.x<best.x)))){best=seed;value=candidate;}
  }
  nodes[i].state[1u-phase]=best;
}
@compute @workgroup_size(256)
fn canyonApply(@builtin(global_invocation_id) id:vec3<u32>){
  let i=id.x;if(i>=count()){return;}
  let xy=vec2<f32>(f32(i%size()),f32(i/size()));
  nodes[i].h-=canyonScore(xy,nodes[i].state[u32(p.values[6].x)]);
}
`,kt=new WeakMap,en=new WeakMap,sn=new Set;function qt(t){t.nodes?.destroy(),t.fine?.destroy(),t.control.destroy()}function Qr(){for(const t of sn)kt.get(t)?.forEach(qt),kt.delete(t),en.delete(t);sn.clear()}const ii=new WeakMap,vn=new WeakMap,ri=new WeakMap,ai=new WeakMap,Ai=new WeakSet,ea=512*1048576,oi=1024,ta=1088,yn=ta+4096;function Ei(t,n){const r=(ri.get(t.device)??Promise.resolve()).then(n);return ri.set(t.device,r.then(()=>{},()=>{})),r}async function na(t,n,r,i){let o=ii.get(t);o||(o=(async()=>{const e=t.createBindGroupLayout({entries:[{binding:0,visibility:GPUShaderStage.COMPUTE,buffer:{type:"uniform",hasDynamicOffset:!0,minBindingSize:224}},...[1,2].map(S=>({binding:S,visibility:GPUShaderStage.COMPUTE,buffer:{type:"read-only-storage"}})),...[3,4,5,6,7].map(S=>({binding:S,visibility:GPUShaderStage.COMPUTE,buffer:{type:"storage"}}))]}),c=t.createShaderModule({code:Zr.replace("// NOISE_KERNEL",Tn).replace("// VOLCANIC_KERNEL",Ci)+Kr+Xr}),d=(await zt(c.getCompilationInfo())).messages.filter(S=>S.type==="error");if(d.length)throw new Error(d.map(S=>`${S.lineNum}: ${S.message}`).join(`
`));const y=t.createPipelineLayout({bindGroupLayouts:[e]});return{layout:e,module:c,pipelineLayout:y,values:new Map,pending:new Map}})(),ii.set(t,o)),i?.("GPU · préparation des shaders d’érosion…",{stage:"gpu-erosion-compile"});const a=await zt(o),l=[],u=[...n].reduce((e,c)=>e+(c==="solveTile"?r.size:1),0);let s=0;for(const e of n)for(const c of e==="solveTile"?r:[void 0]){const f=c===void 0?e:`solveTile:${c}`;let d=a.pending.get(f);d||(d=t.createComputePipelineAsync({layout:a.pipelineLayout,compute:{module:a.module,entryPoint:e,...c===void 0?{}:{constants:{SOLVE_MODE:c}}}}),d=d.then(y=>(a.values.set(f,y),y)),a.pending.set(f,d)),l.push(d.then(y=>(s++,i?.(`GPU · shaders d’érosion prêts ${s}/${u}`,{stage:"gpu-erosion-compile",completed:s,total:u}),y)))}return await zt(Promise.all(l)),Ai.add(t),a}class Dt extends Error{}class ia extends Error{}function Ri(t,n,r,i,o){const a=Vt.erosion_at_resolution(t.seed,t.width,r,t.erosion,t.motifSize,t.mountainMix,n);try{const l=a.parameters(),u=i?bi(l,t,o):{parameters:l,surface:(o??l.slice(24,32)).slice()};return ki(u.parameters,u.surface,t,i,!!o),Si(u.surface,t,n),{noise:a,parameters:u.parameters,surface:u.surface,original:l}}catch(l){throw a.free(),l}}const ra=["hills","mountains","mixed","high-mountains","valley","canyon"];function aa(t,n){const r=nt(n).n,i=Ut(n),o=ra.includes(n.relief)?n.relief:n.relief==="flat"?"hills":"mixed",{noise:a,parameters:l,surface:u}=Ri(n,r,o,i);a.free();const s=l[2],e=u[0],c=u[3],f=sr(t.device.limits,r,Math.max(s,n.erosion>0&&(!i||c>0)?e:0));return{sourceN:r,regionalN:s,regionalSteps:l[13],surfaceN:e,surfaceSteps:c,pipelinesReady:Ai.has(t.device),error:f}}async function oa(t,n,r,i,o){return Ei(t,()=>sa(t,n,r,i,o))}async function sa(t,n,r,i,o){const a=nt(n).n;for(const l of[1,2,4,8,16])try{return await Ni(t,n,a,l,void 0,{source:r,tuning:i},void 0,o)}catch(u){if(!(u instanceof Dt)||l===16)throw u}throw new Error("Érosion littorale GPU non convergée.")}async function si(t,n,r,i){return r?.control?.backend?.("gpu"),Ei(t,()=>la(t,n,r,i))}async function la(t,n,r,i){const o=nt(n).n;if(n.relief==="volcano"||n.relief==="caldera"||n.relief==="plateau"){const a=Vt.finite_shape(n.seed,n.motifSize,n.relief,n.erosion),l=a.parameters();a.free();const u=n.environment??"mixed",s=n.motifSize*l[15];let e;if(u==="flat"){const d=performance.now();i?.("CPU · préparation du relief environnant…",{stage:"terrain-environment"}),e=ke.prepare_environment_at_resolution(n.seed,n.width,u,n.erosion,s,o),r&&(r.nativeEnvironmentMs=performance.now()-d)}else e=await wn(t,{...n,motifSize:s,relief:u,mountainMix:.5},o,void 0,r,i);const c=await wn(t,{...n,width:n.motifSize},o,l,r,i),f=new Float32Array(c.length+e.length);return f.set(c),f.set(e,c.length),f}return wn(t,n,o,void 0,r,i)}async function wn(t,n,r,i,o,a){for(const l of[1,2,4,8,16])try{return await Ni(t,n,r,l,i,void 0,o,a)}catch(u){if(!(u instanceof Dt)||l===16)throw u}throw new Error("Érosion GPU non convergée.")}async function Ni(t,n,r,i,o,a,l,u){const s=t.device,e=a?void 0:l?.control,c=Ut(n),f=!!n.generalSeed&&Mn(n.generalSeed,h=>h.startsWith("relief-"))!==Mi(n.generalSeed),{noise:d,parameters:y,surface:S,original:k}=Ri(n,r,a||c&&n.relief==="flat"?"hills":o?"mixed":n.relief,c,a?.tuning);let z=vn.get(s);if(!z){z=[],vn.set(s,z);const h=z;s.lost.then(()=>h.forEach(m=>m.destroy()))}const x=!!e&&e.previews!==!1&&r<=oi;let p=!!e&&e.previews!==!1,g=0;try{c&&n.procedural&&ie(n,"ridged",!1)&&n.erosionTuning?.detail===void 0&&n.procedural.erosionTuning?.detail===void 0&&(y[16]=k[16]);const h=y.slice(0,24),m=h[2],R=h[13],C=h[18],A=a?[1,0,0,.2,1,1,0,0]:Array.from(y.slice(33,41)),F=A.slice();F[4]=1;const M=!a&&A[6]>.5,_=Math.min(i,4),U=h.slice();U[2]=S[0],U[4]=S[1],U[5]=S[2],U[15]=o&&!a?o[13]:S[4],U[18]=S[5],U[22]=S[6];const j=Math.max(1,U[2]/1048),V=Math.ceil(Math.min((o||a||n.relief==="mixed"?64:32)*i,512)*j),B=!a&&ie(n,"phasor",c)?"generationPhasorPack":"packHeight",G=c?"compactInitialize":"initialize",J=!!a||ie(n,"surface",!c||n.relief==="canyon")&&(!c||n.relief==="canyon"||S[3]>0),he=()=>{a||l?.onPhysicalPlan?.(n.erosion>0&&J&&S[3]>0?S[1]:void 0,!o&&n.erosion>0&&(ie(n,"regional")||ie(n,"regionalFinish"))?h[4]:void 0)},te=n.procedural?.reconstruction&&n.procedural.reconstruction!=="default"?"generationReconstruct":c?"compactReconstruct":"reconstruct",de=new Set([B,...ie(n,"amplitude")?[]:["generationUnitScale"],...ie(n,"normalize")?[]:["generationKeepDatum"],...e?["generationPreview"]:[],...!a&&!o&&n.procedural?["generationCut","generationRegionalRead","generationPreview"]:[]]),re=new Set,K=(...v)=>v.forEach(P=>de.add(P));f&&!a&&!o&&K("generationCut","generationRegionalRead","generationPreview"),(a||!o&&(f||n.procedural))&&K("seaLandMark","seaMaskGrow");const Se=()=>K("start","clearNext","solveStats","solveTile","receivers","flow","graphInit","graphFinish","thermalFlux","thermalApply","copyHeight","diffuse");a?K("coastLoad","coastResult"):K("percentileInit","histogramClear","histogram","percentileSelect","normalize"),!a&&!o?(K(G,"uplift","bounds",te,"detail"),C>0&&(Se(),K("floodInit","floodCheck","pitInit","pitUnion","pitCompress","pitReduce","pitPour","pitFill","breachInit","breach","breachFinish"),[0,1,2].forEach(v=>re.add(v)))):o&&!a&&K("volcanicInitial"),n.erosion>0&&J&&(Se(),K("surfaceLoad","surfaceFlowInit","surfaceDelta","surfaceReconstruct"),re.add(1),re.add(3),n.relief==="canyon"&&!a&&(K("floodInit","floodCheck","canyonSeed","canyonSpread","canyonApply"),re.add(0)),M&&(K("floodInit","floodCheck","pitInit","pitUnion","pitCompress","pitReduce","pitPour","breachInit","breach","breachFinish"),re.add(0))),e&&await e.before("grids",`Budget ×${i} · régional ${m}² · surface ${U[2]}² · sortie ${r}²`);const We=performance.now(),ve=await na(s,de,re,u),we=performance.now()-We,Pe=performance.now();u?.("GPU · préparation des buffers d’érosion…",{stage:"gpu-erosion-buffers"});let ze=!1;const fe=(v,P)=>{const N=g++;let T=z[N];return(!T||T.size<v||T.usage!==P)&&(T?.destroy(),T=s.createBuffer({size:v,usage:P}),z[N]=T,ze=!0),T},Ue=v=>{const P=fe(v.byteLength,GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST);return s.queue.writeBuffer(P,0,v),P},_e=n.erosion>0&&J?Math.max(m,U[2]):m,me=r**2,ye=me*4,Be=me*16,ge=Math.max(me,m*m)*4;s.pushErrorScope("out-of-memory");const Ce=fe(65536,GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST),Ae=fe(_e**2*112,GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC|GPUBufferUsage.COPY_DST),Fe=fe(Be,GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC|GPUBufferUsage.COPY_DST),Ge=fe(yn,GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC|GPUBufferUsage.COPY_DST),Ee=fe(ge,GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC|GPUBufferUsage.COPY_DST),pe=fe(ge+1088,GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ),it=fe(Math.ceil(_e/16)**2*8,GPUBufferUsage.STORAGE),ht=s.popErrorScope();if(ze&&await ht)throw p=!0,new ia(`WebGPU : mémoire insuffisante pour la source ${r}² et la grille d’érosion ${_e}².`);p||=z.reduce((v,P)=>v+P.size,0)>ea;const Ye=v=>pe.mapAsync(GPUMapMode.READ,0,v),rt=v=>pe.getMappedRange(0,v),Ke=!a&&!o&&!!(n.procedural||f),mt=Ke&&r<=oi,Re=x||Ke;let w=Re?void 0:ai.get(s);if(!Re&&!w&&s.features.has("timestamp-query")){w=s.createQuerySet({type:"timestamp",count:6}),ai.set(s,w);const v=w;s.lost.then(()=>v.destroy())}const b=w?fe(48,GPUBufferUsage.QUERY_RESOLVE|GPUBufferUsage.COPY_SRC):void 0,$=w?fe(48,GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ):void 0,I=(v,P)=>s.createBindGroup({layout:ve.layout,entries:[{binding:0,resource:{buffer:Ce,size:224}},...[Ue(v),Ue(P),Ae,Fe,Ge,Ee,it].map((N,T)=>({binding:T+1,resource:{buffer:N}}))]});let X=I(d.permutations(),d.gradients());const oe=new Map([[n.seed,X]]),L=v=>{const P={initialize:"relief-noise",reconstruct:"relief-reconstruct",ridged:"relief-detail"}[v];if(!P||!n.generalSeed)return;const N=$e(n.generalSeed,P);let T=oe.get(N);if(!T){const ue=Vt.erosion(N,n.width,n.relief,n.erosion,n.motifSize,n.mountainMix);try{T=I(ue.permutations(),ue.gradients())}finally{ue.free()}oe.set(N,T)}X=T},E=new Map;let ae=A;const Y=(v,P)=>{const N=[...P,...v,...ae].join(",");let T=E.get(N);if(T===void 0){if(T=E.size*256,T+224>65536)throw new Error("Too many GPU variants.");E.set(N,T),s.queue.writeBuffer(Ce,T,new Float32Array([...P,...v,...c?Wn(n,!!a):!o&&!a&&ie(n,"phasor",!1)?Wn(n):o??new Float32Array(16),...ae]))}return T};let D=s.createCommandEncoder();D.clearBuffer(Ge),a&&D.copyBufferToBuffer(a.source,0,Fe,0,Be);const Z=v=>D.beginComputePass(w?{timestampWrites:{querySet:w,beginningOfPassWriteIndex:v,endOfPassWriteIndex:v+1}}:void 0);let q=Z(0);const ne=[0,0,1,0,0,0,.6,0];ne[4]=y[32];const le=[0,0,.95,C*.5,0,0,.5,0];let Q=h;const H=(v,P=ne,N=Math.ceil(Q[2]**2/256),T=1)=>{q.setPipeline(ve.values.get(v==="solveTile"?`solveTile:${P[1]}`:v)),q.setBindGroup(0,X,[Y(P,Q)]),q.dispatchWorkgroups(N,T)},xe=Math.ceil(me/256),Xe=Math.ceil(xe/s.limits.maxComputeWorkgroupsPerDimension),ce=(v,P=ne)=>H(v,P,Math.ceil(xe/Xe),Xe),De=(v,P,N=!1)=>{const T=ne.slice();T[1]=v,T[7]=N?1:0,H(v===0?"floodInit":"graphInit",T),H("start",T,1);const ue=[0,1].map(be=>(T[0]=be,Y(T,Q)));for(let be=0;be<P;be++){const ct=[ue[be&1]];q.setPipeline(ve.values.get("clearNext")),q.setBindGroup(0,X,ct),q.dispatchWorkgroups(1),q.setPipeline(ve.values.get(`solveTile:${v}`)),q.dispatchWorkgroups(Math.ceil(Q[2]/16),Math.ceil(Q[2]/16))}T[0]=0,H("solveStats",T,1),v===0?(H("floodCheck",T,1),H("receivers")):H("graphFinish",T)},cn=(v=ne,P=!0)=>{H("pitInit");for(let N=0;N<8*_+Math.ceil(Math.log2(Math.max(1,Q[2]/1048)));N++)H("pitUnion"),H("pitCompress");for(const N of P?["pitReduce","pitPour","pitFill"]:["pitReduce","pitPour"])H(N,v)},un=v=>{if(v<=0)return;const P=ne.slice();P[6]=v,H("breachInit"),H("breach",P),H("breachFinish")},fn=(v,P=ne)=>{if(!(Q===h&&n.procedural?.regionalThermal===!1))for(let N=0;N<v;N++)for(const T of["thermalFlux","thermalApply","copyHeight"])H(T,P)},Jt=(v,P=ne)=>{if(Q===h&&n.procedural?.regionalDiffusion===!1)return;const N=P.slice();N[3]=v,H("diffuse",N),H("copyHeight",N)},Hn=v=>{const P=lr(cr({surfaceSteps:S[3],surfaceCell:S[1],regionalCell:h[4],sourceCell:h[11],warp:A[5]*Math.min(16*h[3],h[4]*.9)}),n.width);if(P===void 0)return;const N=ne.slice();N[7]=v,v===0?H("seaLandMark",N):ce("seaLandMark",N),N[5]=P,H("seaMaskGrow",N,2)},Dn=v=>{const P=ne.slice();P[4]=v,H("percentileInit",P,1);for(const N of[24,16,8,0])P[5]=N,H("histogramClear",P,1),ce("histogram",P),H("percentileSelect",P,1)},jn=async(v,P,N)=>{if(!e)return;if(!x){await e.after(v,void 0,N);return}if(P!==3){const ct=ne.slice();ct[7]=P,ce("generationPreview",ct)}q.end(),D.copyBufferToBuffer(Ee,0,pe,0,ye),D.copyBufferToBuffer(Ge,0,pe,ye,1088),s.queue.submit([D.finish()]),await Ye(ye+1088);const T=rt(ye+1088),ue=new Uint32Array(T,ye,272)[2],be=new Float32Array(T,0,me).slice();if(pe.unmap(),ue)throw new Dt("Érosion GPU non convergée pendant une étape.");if(!be.every(Number.isFinite))throw new Error("Champ GPU intermédiaire invalide.");await e.after(v,be,N),D=s.createCommandEncoder(),q=Z(0)},gt=ln(n),Vi=an(n);let Te=mt?kt.get(s):void 0;if(mt&&!Te){Te=new Map,kt.set(s,Te),sn.add(s);const v=Te;s.lost.then(()=>{v.forEach(qt),v.clear(),sn.delete(s)})}const Et=v=>`${i}|${Vi.get(v)}`;let at=0;for(;Te&&at<gt.length&&Te.get(gt[at])?.key===Et(gt[at]);)at++;if(Te)for(const v of[...gt.slice(at),"phasor"]){const P=Te.get(v);P&&(v!=="phasor"||P.key!==Et(v)||at<gt.length)&&(qt(P),Te.delete(v))}const Ji=v=>{q.end(),v.nodes&&D.copyBufferToBuffer(v.nodes,0,Ae,0,v.nodes.size),v.fine&&D.copyBufferToBuffer(v.fine,0,Fe,0,v.fine.size),D.copyBufferToBuffer(v.control,0,Ge,0,yn),q=Z(0)},Ki=(v,P)=>{if(!Te)return;q.end();const N=(ue,be=ue.size)=>{const ct=s.createBuffer({size:be,usage:GPUBufferUsage.COPY_SRC|GPUBufferUsage.COPY_DST});return D.copyBufferToBuffer(ue,0,ct,0,be),ct},T=Te.get(v);T&&qt(T),Te.set(v,{key:Et(v),kind:P,...P===0?{nodes:N(Ae,m*m*112)}:{fine:N(Fe,Be)},control:N(Ge,yn)}),s.queue.submit([D.finish()]),D=s.createCommandEncoder(),q=Z(0)},Xi=async(v,P)=>{if(!e)return;if(!x){e.cached?await e.cached(v):(await e.before(v),await e.after(v));return}const N=ne.slice();N[7]=P.kind,ce("generationPreview",N),q.end(),D.copyBufferToBuffer(Ee,0,pe,0,ye),s.queue.submit([D.finish()]),await Ye(ye);const T=new Float32Array(rt(ye),0,me).slice();pe.unmap(),e.cached?await e.cached(v,T):(await e.before(v),await e.after(v,T)),D=s.createCommandEncoder(),q=Z(0)},Ze=async(v,P,N)=>{const T=gt.indexOf(v),ue=Te?.get(v);if(ue&&T>=0&&T<at){(x||T===at-1)&&Ji(ue),await Xi(v,ue);return}await e?.before(v),L(v),await N(),Ki(v,P),await jn(v,P)},Zi=n.procedural?.coastAfter??"initialize",vt=async(v,P)=>{!Ke||v!==Zi||await Ze("coastCut",P===4?5:P,async()=>{if(!rn(n,"coastCut"))return;const N=ne.slice();N[7]=P,P===0?H("generationRegionalRead",N,Math.ceil(m*m/256)):ce("generationPreview",N),q.end();const T=P===0?m*m:me;D.copyBufferToBuffer(Ee,0,pe,0,T*4),s.queue.submit([D.finish()]),await Ye(T*4);const ue=new Float32Array(rt(T*4),0,T).slice();pe.unmap();const be=Gr(_i,$e(n.generalSeed??n.seed,"relief-coast-cut"),n.width,y[3]*2400,y[12],n.coastMask,n.islandMode??"island",P===0?m:r,P===0?h[5]:0,P===0?h[4]:h[11],ue,pt(n));s.queue.writeBuffer(Ee,0,be),D=s.createCommandEncoder(),q=Z(0),P===0?H("generationCut",N,Math.ceil(m*m/256)):ce("generationCut",N),Hn(P)})};e&&await e.after("grids",void 0,`Budget ×${i} · régional ${m}² · surface ${U[2]}² · ${(z.reduce((v,P)=>v+P.size,0)/1048576).toFixed(1)} Mio`),u?.(`GPU · encodage de ${R} cycles de relief et ${S[3]} passes d’érosion…`,{stage:"gpu-erosion-encode"}),a?(Q=U,ce("coastLoad"),Hn(2)):o?(e&&await e.before("initialize"),Q=U,ce("volcanicInitial"),e&&await jn("initialize",2)):(await Ze("initialize",0,()=>{H(G)}),await vt("initialize",0),await Ze("regional",0,()=>{for(let v=0;v<(ie(n,"regional")?R:0);v++){if(H("uplift"),C>0){De(0,64*_),cn(),H("flow"),un(A[1]),De(1,128*_),De(2,128*_),fn(3);const P=h[17]*3*C;for(let N=0;N<Math.floor(P);N++)Jt(.5);P%1>0&&Jt(.5*(P%1))}H("bounds")}}),await Ze("regionalFinish",0,()=>{const v=ne.slice();if(v[7]=1,H("bounds",v),C>0&&ie(n,"regionalFinish")){fn(4,le);for(let P=0;P<6;P++)De(0,64*_),cn(le),H("flow"),un(A[2]);Jt(C*.5,le)}}),await vt("regionalFinish",0),await Ze("reconstruct",1,()=>{const v=ne.slice();v[7]=n.procedural?.reconstruction==="bspline"?1:0,ce(te,v)}),await Ze("amplitude",4,()=>{ie(n,"amplitude")?Dn(0):H("generationUnitScale",ne,1)}),await vt("amplitude",4),await Ze("ridged",2,()=>{ce("detail")}),await vt("ridged",2)),q.end(),q=Z(2),await Ze("surface",2,()=>{if(n.erosion>0&&J){if(Q=U,ae=F,H("surfaceLoad"),n.relief==="canyon"&&!a){const v=Math.ceil(128*_*j);De(0,v),H("flow"),De(1,v),H("canyonSeed");let P=0;const N=[];for(let ue=2**(Math.ceil(Math.log2(U[2]))-1);ue>=1;ue/=2)N.push(ue);N.push(1,1);for(const ue of N){const be=ne.slice();be[0]=P,be[1]=ue,H("canyonSpread",be),P=1-P}const T=ne.slice();T[0]=P,H("canyonApply",T)}for(let v=0;v<S[3];v++)M?(De(0,V),cn(ne,!1),H("flow"),un(A[7])):(H("surfaceFlowInit"),H("receivers"),H("flow")),De(1,V,!0),De(3,V,!0),fn(1),Jt(S[7]);H("surfaceDelta"),ce("surfaceReconstruct")}}),await vt("surface",2),q.end(),q=Z(4),await Ze("normalize",1,()=>{a?ce("coastResult"):ie(n,"normalize")?(Dn(1),ce("normalize")):ce("generationKeepDatum")}),await vt("normalize",1);let Rt=en.get(s);Rt||(Rt=new Bn,en.set(s,Rt));const Nt=mt?Rt.get("phasor",Et("phasor")):void 0;if(Nt)return q.end(),s.queue.submit([D.finish()]),e?.cached?await e.cached("phasor",x?Nt:void 0):(await e?.before("phasor"),await e?.after("phasor",Nt)),he(),Nt;Nt||await e?.before("phasor"),ce(B),q.end();const Bt=ye;D.copyBufferToBuffer(Ee,0,pe,0,Bt),D.copyBufferToBuffer(Ge,0,pe,Bt,1088),w&&b&&$&&(D.resolveQuerySet(w,0,6,b,0),D.copyBufferToBuffer(b,0,$,0,48));const Qi=D.finish(),er=performance.now()-Pe;u?.(a?"GPU · calcul de l’érosion côtière…":"GPU · calcul du relief et de l’érosion…",{stage:"gpu-erosion-run"});const tr=performance.now();s.queue.submit([Qi]);const nr=s.queue.onSubmittedWorkDone().then(()=>u?.("GPU · lecture et validation des altitudes…",{stage:"gpu-readback"}));await Promise.all([Ye(Bt+1088),$?.mapAsync(GPUMapMode.READ),nr]);const ir=performance.now()-tr,rr=performance.now(),$n=rt(Bt+1088),dn=new Uint32Array($n,Bt,272),ar=Array.from(dn.slice(267,271)),pn={factor:i,sourceSize:r,coarseSize:m,surfaceSize:U[2],pipelineMs:we,encodeMs:er,submitReadbackMs:ir,unpackMs:0,maxSolveSteps:ar,allocatedBytes:z.reduce((v,P)=>v+P.size,0)};if($){const v=new BigUint64Array($.getMappedRange());pn.gpuStagesMs={coarse:Number(v[1]-v[0])/1e6,surface:Number(v[3]-v[2])/1e6,normalization:Number(v[5]-v[4])/1e6},$.unmap()}if(l&&(l.profiles??=[]).push(pn),dn[2]!==0)throw pe.unmap(),new Dt(`Érosion GPU non convergée (${dn[2]} cellules/étapes, budget ×${i}).`);const Tt=new Float32Array($n,0,me).slice();pe.unmap(),pn.unpackMs=performance.now()-rr;const or=a||Ke&&rn(n,"coastCut")?-1/0:.3-1e-7;for(let v=0;v<me;v++)if(!Number.isFinite(Tt[v])||Tt[v]<or)throw new Error("Champ GPU invalide.");return he(),mt&&Rt.put("phasor",Et("phasor"),Tt),e&&await e.after("phasor",x?Tt:void 0,"Sortie GPU lue et validée"),Tt}catch(h){throw h instanceof Dt&&(kt.get(s)?.forEach(qt),kt.get(s)?.clear(),en.delete(s)),h}finally{d.free(),z.forEach(h=>{h.mapState!=="unmapped"&&h.unmap(),p&&h.destroy()}),p&&vn.delete(s)}}const ca=`// Physical flood levels and routing potential are distinct: flats stay flat.\r
// Dispatch boundaries synchronize all tiles and each pointer-doubling pass.\r
struct Params { grid: vec4<u32>, physical: vec4<f32> }\r
struct Node {\r
  h: f32,\r
  priority: f32,\r
  flood: array<vec2<f32>, 2>,\r
  receiver: u32,\r
  pointer: array<u32, 2>,\r
  area: array<atomic<u32>, 2>,\r
}\r
struct Control {\r
  changes: array<atomic<u32>, 2>,\r
  errors: atomic<u32>,\r
  rootArea: atomic<u32>,\r
}\r
struct Output { filled: f32, receiver: u32, accumulation: f32, potential: f32 }\r
@group(0) @binding(0) var<uniform> p: Params;\r
@group(0) @binding(1) var<storage, read> height: array<f32>;\r
@group(0) @binding(2) var<storage, read> sea: array<u32>;\r
@group(0) @binding(3) var<storage, read_write> nodes: array<Node>;\r
@group(0) @binding(4) var<storage, read_write> control: Control;\r
@group(0) @binding(5) var<storage, read_write> output: array<Output>;\r
\r
const OUTLET: u32 = 0xffffffffu;\r
const INF: f32 = 3.4e38;\r
const directions = array<vec2<i32>, 8>(\r
  vec2<i32>(1, 0), vec2<i32>(1, 1), vec2<i32>(0, 1), vec2<i32>(-1, 1),\r
  vec2<i32>(-1, 0), vec2<i32>(-1, -1), vec2<i32>(0, -1), vec2<i32>(1, -1));\r
const distances = array<f32, 8>(1.0, 1.41421356, 1.0, 1.41421356, 1.0, 1.41421356, 1.0, 1.41421356);\r
\r
fn count() -> u32 { return p.grid.x * p.grid.x; }\r
fn edge(i: u32) -> bool {\r
  let n = p.grid.x;\r
  return i % n == 0u || i / n == 0u || i % n == n - 1u || i / n == n - 1u;\r
}\r
fn isSea(i: u32) -> bool { return p.grid.w != 0u && sea[i] != 0u; }\r
fn outlet(i: u32) -> bool { return edge(i) || isSea(i); }\r
fn neighbor(i: u32, d: u32) -> u32 {\r
  let n = i32(p.grid.x);\r
  let xy = vec2<i32>(i32(i) % n, i32(i) / n) + directions[d];\r
  if (any(xy < vec2<i32>(0)) || any(xy >= vec2<i32>(n))) { return OUTLET; }\r
  return u32(xy.y * n + xy.x);\r
}\r
fn lower(a: vec2<f32>, b: vec2<f32>) -> bool {\r
  return a.x < b.x || (a.x == b.x && a.y < b.y);\r
}\r
fn routingPriority(i: u32) -> f32 {\r
  var value = i ^ p.grid.y;\r
  value = (value ^ (value >> 16u)) * 0x7feb352du;\r
  value = (value ^ (value >> 15u)) * 0x846ca68bu;\r
  value ^= value >> 16u;\r
  return 0.5 + f32(value & 65535u) / 65535.0;\r
}\r
fn candidate(h: f32, otherH: f32, priority: f32, otherPriority: f32, other: vec2<f32>, d: u32) -> vec2<f32> {\r
  let level = max(h, other.x);\r
  // Prefer the bottom of a pond instead of shortest diagonal lattice routes.\r
  let depth = max(0.0, level - (h + otherH) * 0.5);\r
  let cost = (1.0 + 8.0 * exp(-depth / p.physical.z)) * (priority + otherPriority) * 0.5;\r
  let potential = select(other.y + distances[d] * cost, 0.0, h > other.x);\r
  return vec2<f32>(level, potential);\r
}\r
\r
@compute @workgroup_size(1)\r
fn reset() {\r
  atomicStore(&control.changes[0], 1u);\r
  atomicStore(&control.changes[1], 1u);\r
  atomicStore(&control.errors, 0u);\r
  atomicStore(&control.rootArea, 0u);\r
}\r
@compute @workgroup_size(256)\r
fn initialize(@builtin(global_invocation_id) id: vec3<u32>) {\r
  let i = id.x;\r
  if (i >= count()) { return; }\r
  nodes[i].h = height[i];\r
  nodes[i].priority = routingPriority(i);\r
  let state = select(vec2<f32>(INF, 1e30), vec2<f32>(height[i], 0.0), outlet(i));\r
  nodes[i].flood[0] = state;\r
  nodes[i].flood[1] = state;\r
}\r
@compute @workgroup_size(1)\r
fn clearNext() { atomicStore(&control.changes[1u - p.grid.z], 0u); }\r
\r
var<workgroup> tileA: array<vec2<f32>, 324>;\r
var<workgroup> tileB: array<vec2<f32>, 324>;\r
var<workgroup> tileH: array<f32, 324>;\r
var<workgroup> tilePriority: array<f32, 324>;\r
var<workgroup> tileChanged: atomic<u32>;\r
var<workgroup> tileActive: u32;\r
\r
// Each 16² tile relaxes its interior with a fixed, one-cell halo.\r
@compute @workgroup_size(16, 16)\r
fn solveTile(@builtin(local_invocation_id) local: vec3<u32>, @builtin(workgroup_id) group: vec3<u32>) {\r
  let lane = local.y * 16u + local.x;\r
  let phase = p.grid.z;\r
  if (lane == 0u) { tileActive = atomicLoad(&control.changes[phase]); }\r
  if (workgroupUniformLoad(&tileActive) == 0u) { return; }\r
  let base = vec2<i32>(group.xy * 16u) - 1;\r
  let n = i32(p.grid.x);\r
  for (var k = lane; k < 324u; k += 256u) {\r
    let xy = base + vec2<i32>(i32(k % 18u), i32(k / 18u));\r
    var state = vec2<f32>(INF, 1e30);\r
    var h = INF;\r
    var priority = 1.0;\r
    if (all(xy >= vec2<i32>(0)) && all(xy < vec2<i32>(n))) {\r
      let j = u32(xy.y * n + xy.x);\r
      state = nodes[j].flood[phase];\r
      h = nodes[j].h;\r
      priority = nodes[j].priority;\r
    }\r
    tileA[k] = state;\r
    tileB[k] = state;\r
    tileH[k] = h;\r
    tilePriority[k] = priority;\r
  }\r
  workgroupBarrier();\r
  let xy = group.xy * 16u + local.xy;\r
  let valid = all(xy < vec2<u32>(p.grid.x));\r
  let i = xy.y * p.grid.x + xy.x;\r
  let k = (local.y + 1u) * 18u + local.x + 1u;\r
  let original = tileA[k];\r
  for (var step = 0u; step < 16u; step++) {\r
    if (lane == 0u) { atomicStore(&tileChanged, 0u); }\r
    workgroupBarrier();\r
    var value = tileA[k];\r
    if (valid && !outlet(i)) {\r
      for (var d = 0u; d < 8u; d++) {\r
        let j = u32(i32(k) + directions[d].y * 18 + directions[d].x);\r
        let next = candidate(tileH[k], tileH[j], tilePriority[k], tilePriority[j], tileA[j], d);\r
        if (lower(next, value)) { value = next; }\r
      }\r
    }\r
    if (any(value != tileA[k])) { atomicStore(&tileChanged, 1u); }\r
    tileB[k] = value;\r
    workgroupBarrier();\r
    tileA[k] = tileB[k];\r
    workgroupBarrier();\r
    if (lane == 0u) { tileActive = atomicLoad(&tileChanged); }\r
    if (workgroupUniformLoad(&tileActive) == 0u) { break; }\r
  }\r
  if (valid) {\r
    let value = tileA[k];\r
    nodes[i].flood[1u - phase] = value;\r
    if (any(value != original)) { atomicStore(&control.changes[1u - phase], 1u); }\r
  }\r
}\r
\r
// Check the global fixed point and choose strictly decreasing receivers.\r
@compute @workgroup_size(256)\r
fn receivers(@builtin(global_invocation_id) id: vec3<u32>) {\r
  let i = id.x;\r
  if (i >= count()) { return; }\r
  let current = nodes[i].flood[0];\r
  var receiver = OUTLET;\r
  var bestSlope = -1.0;\r
  var bestPotential = -1.0;\r
  var bestHeight = INF;\r
  if (current.x >= 1e30 || current.y >= 1e30 || current.x < nodes[i].h) {\r
    atomicAdd(&control.errors, 1u);\r
  }\r
  if (!outlet(i)) {\r
    for (var d = 0u; d < 8u; d++) {\r
      let j = neighbor(i, d);\r
      if (j == OUTLET) { continue; }\r
      let other = nodes[j].flood[0];\r
      if (lower(candidate(nodes[i].h, nodes[j].h, nodes[i].priority, nodes[j].priority, other, d), current)) {\r
        atomicAdd(&control.errors, 1u);\r
      }\r
      if (!lower(other, current)) { continue; }\r
      let slope = (current.x - other.x) / distances[d];\r
      let potential = (current.y - other.y) / distances[d];\r
      if (slope > bestSlope || (slope == bestSlope && (potential > bestPotential || (potential == bestPotential && nodes[j].h < bestHeight)))) {\r
        receiver = j;\r
        bestSlope = slope;\r
        bestPotential = potential;\r
        bestHeight = nodes[j].h;\r
      }\r
    }\r
    if (receiver == OUTLET) { atomicAdd(&control.errors, 1u); }\r
  }\r
  nodes[i].receiver = receiver;\r
  nodes[i].pointer[0] = receiver;\r
  nodes[i].pointer[1] = receiver;\r
  let area = select(1u, 0u, isSea(i));\r
  atomicStore(&nodes[i].area[0], area);\r
  atomicStore(&nodes[i].area[1], area);\r
}\r
\r
// Integer counts avoid nondeterministic FP32 atomic additions at confluences.\r
// At round k, each node holds upstream nodes within 2^k steps; adding that\r
// disjoint range at its 2^k downstream ancestor doubles the resolved range.\r
@compute @workgroup_size(256)\r
fn accumulateCopy(@builtin(global_invocation_id) id: vec3<u32>) {\r
  let i = id.x;\r
  if (i >= count()) { return; }\r
  let phase = p.grid.z;\r
  let next = 1u - phase;\r
  atomicStore(&nodes[i].area[next], atomicLoad(&nodes[i].area[phase]));\r
  let pointer = nodes[i].pointer[phase];\r
  var ancestor = OUTLET;\r
  if (pointer != OUTLET) { ancestor = nodes[pointer].pointer[phase]; }\r
  nodes[i].pointer[next] = ancestor;\r
}\r
@compute @workgroup_size(256)\r
fn accumulateScatter(@builtin(global_invocation_id) id: vec3<u32>) {\r
  let i = id.x;\r
  if (i >= count()) { return; }\r
  let phase = p.grid.z;\r
  let pointer = nodes[i].pointer[phase];\r
  if (pointer != OUTLET) { atomicAdd(&nodes[pointer].area[1u - phase], atomicLoad(&nodes[i].area[phase])); }\r
}\r
@compute @workgroup_size(256)\r
fn finish(@builtin(global_invocation_id) id: vec3<u32>) {\r
  let i = id.x;\r
  if (i >= count()) { return; }\r
  let area = atomicLoad(&nodes[i].area[p.grid.z]);\r
  if (nodes[i].pointer[p.grid.z] != OUTLET || area > count()) { atomicAdd(&control.errors, 1u); }\r
  if (nodes[i].receiver == OUTLET) { atomicAdd(&control.rootArea, area); }\r
  output[i].filled = nodes[i].flood[0].x;\r
  output[i].receiver = nodes[i].receiver;\r
  output[i].accumulation = f32(area) * p.physical.y;\r
  output[i].potential = nodes[i].flood[0].y * p.physical.x;\r
}\r
`,ua=["reset","initialize","clearNext","solveTile","receivers","accumulateCopy","accumulateScatter","finish"],li=new WeakMap,ci=new WeakMap;function fa(t){let n=li.get(t);return n||(n=(async()=>{const r=t.createBindGroupLayout({entries:[{binding:0,visibility:GPUShaderStage.COMPUTE,buffer:{type:"uniform",hasDynamicOffset:!0,minBindingSize:32}},...[1,2].map(s=>({binding:s,visibility:GPUShaderStage.COMPUTE,buffer:{type:"read-only-storage"}})),...[3,4,5].map(s=>({binding:s,visibility:GPUShaderStage.COMPUTE,buffer:{type:"storage"}}))]}),i=t.createShaderModule({code:ca}),a=(await i.getCompilationInfo()).messages.filter(s=>s.type==="error");if(a.length)throw new Error(`Hydrologie WGSL : ${a.map(s=>`${s.lineNum}: ${s.message}`).join(`
`)}`);const l=t.createPipelineLayout({bindGroupLayouts:[r]}),u=await Promise.all(ua.map(async s=>[s,await t.createComputePipelineAsync({layout:l,compute:{module:i,entryPoint:s}})]));return{layout:r,values:new Map(u)}})(),li.set(t,n)),n}function da(t){let n=2166136261;for(let r=0;r<t.length;r++)n=Math.imul(n^t.charCodeAt(r),16777619);return n>>>0}function pa(t,n,r){const i=new Uint32Array(t.length);if(!r)return{mask:i,count:0};const o=new Uint8Array(t.length),a=new Uint32Array(t.length);let l=0,u=0,s=0;const e=f=>{o[f]===0&&t[f]<=0&&(o[f]=1,a[u++]=f)},c=f=>{if(o[f]!==0||t[f]>0)return;l=0,u=0,e(f);let d=!1;for(;l<u;){const y=a[l++],S=y%n,k=Math.floor(y/n);d||=S+1<n&&k+1<n&&t[y+1]<=0&&t[y+n]<=0&&t[y+n+1]<=0;for(let z=-1;z<=1;z++){const x=k+z;if(!(x<0||x>=n))for(let p=-1;p<=1;p++){const g=S+p;g>=0&&g<n&&e(x*n+g)}}}if(d){for(let y=0;y<u;y++)i[a[y]]=1;s+=u}};for(let f=0;f<n;f++)c(f),c((n-1)*n+f);for(let f=1;f+1<n;f++)c(f*n),c(f*n+n-1);return{mask:i,count:s}}class ha{constructor(n,r,i){this.device=n,this.n=r,this.program=i,this.buffers=[],this.pending=Promise.resolve();const o=r*r,a=(u,s)=>{const e=n.createBuffer({size:u,usage:s});return this.buffers.push(e),e};this.uniform=a(512,GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST),this.source=a(o*4,GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST),this.sea=a(o*4,GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST);const l=a(o*48,GPUBufferUsage.STORAGE);this.control=a(16,GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC),this.output=a(o*16,GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC),this.readback=a(o*16+16,GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ),this.statusReadback=a(16,GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ),this.group=n.createBindGroup({layout:i.layout,entries:[{binding:0,resource:{buffer:this.uniform,size:32}},...[this.source,this.sea,l,this.control,this.output].map((u,s)=>({binding:s+1,resource:{buffer:u}}))]}),n.lost.then(()=>this.buffers.forEach(u=>u.destroy()))}run(n,r,i,o){const a=this.pending.then(()=>this.execute(n,r,i,o));return this.pending=a.then(()=>{},()=>{}),a}async execute(n,r,i,o){const a=performance.now(),l=this.n,u=l*l,s=r/l,e=pa(n,l,o),c=performance.now()-a,f=this.device;f.queue.writeBuffer(this.source,0,n),f.queue.writeBuffer(this.sea,0,e.mask);for(let B=0;B<2;B++){const G=new ArrayBuffer(32);new Uint32Array(G,0,4).set([l,da(i),B,o?1:0]),new Float32Array(G,16,4).set([s,s*s,Math.max(.1,s*.1),0]),f.queue.writeBuffer(this.uniform,B*256,G)}const d=(B,G,J=0)=>{B.setPipeline(this.program.values.get(G)),B.setBindGroup(0,this.group,[J*256]),G==="solveTile"?B.dispatchWorkgroups(Math.ceil(l/16),Math.ceil(l/16)):B.dispatchWorkgroups(G==="reset"||G==="clearNext"?1:Math.ceil(u/256))},y=performance.now(),S=f.createCommandEncoder(),k=S.beginComputePass();d(k,"reset"),d(k,"initialize"),k.end(),f.queue.submit([S.finish()]);let z=0,x=!1,p=32;const g=Math.max(256,l);for(;z<g;){const B=f.createCommandEncoder(),G=B.beginComputePass();for(let he=0;he<p;he++){const te=z+he&1;d(G,"clearNext",te),d(G,"solveTile",te)}G.end(),B.copyBufferToBuffer(this.control,0,this.statusReadback,0,16),f.queue.submit([B.finish()]),z+=p,p=Math.min(p*2,128),await this.statusReadback.mapAsync(GPUMapMode.READ);const J=new Uint32Array(this.statusReadback.getMappedRange())[0];if(this.statusReadback.unmap(),J===0){x=!0;break}}if(!x)throw new Error(`Drainage hydrique GPU non convergé après ${z} passes (${l}²) ; repli CPU requis.`);const h=f.createCommandEncoder(),m=h.beginComputePass();d(m,"receivers");const R=Math.ceil(Math.log2(u));for(let B=0;B<R;B++){const G=B&1;d(m,"accumulateCopy",G),d(m,"accumulateScatter",G)}d(m,"finish",R&1),m.end();const C=u*16;h.copyBufferToBuffer(this.output,0,this.readback,0,C),h.copyBufferToBuffer(this.control,0,this.readback,C,16),f.queue.submit([h.finish()]),await this.readback.mapAsync(GPUMapMode.READ);const A=performance.now()-y,F=performance.now();let M,_,U,j;try{const B=this.readback.getMappedRange(),G=new Uint32Array(B,C,4);if(G[2]!==0||G[3]!==u-e.count)throw new Error(`Drainage hydrique GPU invalide (${G[2]} erreurs, ${G[3]}/${u-e.count} cellules drainées) ; repli CPU requis.`);const J=new Float32Array(B,0,u*4),he=new Uint32Array(B,0,u*4);M=new Float32Array(u),_=new Uint32Array(u),U=new Float32Array(u),j=new Float32Array(u);for(let te=0;te<u;te++)M[te]=J[te*4],_[te]=he[te*4+1],U[te]=J[te*4+2],j[te]=J[te*4+3]}finally{this.readback.unmap()}const V=new Uint8Array(e.mask);return{filled:M,receivers:_,accumulation:U,potential:j,seaMask:V,preprocessingMs:c,computeMs:A,readbackMs:performance.now()-F,floodPasses:z}}}async function ma(t,n,r,i,o=!1){if(![256,512,1024].includes(r)||t.length!==r*r||!Number.isFinite(n)||n<=0||!t.every(Number.isFinite))throw new Error("Grille hydrique GPU invalide.");const a=await Ln();if(!a||a.lost)throw new Error("WebGPU indisponible pour l’hydrologie ; repli CPU requis.");const l=await fa(a.device);if(a.lost)throw new Error("Device WebGPU perdu pendant la préparation hydrique ; repli CPU requis.");let u=ci.get(a.device);u||(u=new Map,ci.set(a.device,u));let s=u.get(r);return s||(s=new ha(a.device,r,l),u.set(r,s)),s.run(t,n,i,o)}const ui=new WeakMap;function ga(t){const n=ui.get(t);if(n)return n;const r=new Float32Array(t.baseHeight.length),i=[],o=p=>t.drainageHeight[p]<t.rawDrainageHeight[p]&&t.surfaceHeight[p]<t.baseHeight[p];let a=!1;for(let p=0;p<r.length;p++){const g=o(p);g&&i.push(p),r[p]=g?0:t.surfaceHeight[p]-t.baseHeight[p],a||=r[p]!==0}const l=256,u=t.width/l,s=new Map,e=[],c=t.riverPoints,f=new Map,d=[],y=t.resolution,S=t.width/y,k=p=>Math.min(S*2,Math.max(S*.5,(t.baseHeight[p]-t.surfaceHeight[p])*1.4)),z=p=>((Math.imul(p^2654435769,2246822507)>>>8)/16777216-.5)*.6;for(const p of i){const g=p%y,h=Math.floor(p/y),m=(g+.5)*S,R=(h+.5)*S,C=[];for(let A=-1;A<=1;A++)for(let F=-1;F<=1;F++){const M=g+F,_=h+A,U=_*y+M;if(!F&&!A||M<0||_<0||M>=y||_>=y)continue;const j=o(U);(j&&U>p||!j&&t.basins[U]&&t.surfaceHeight[U]<=t.surfaceHeight[p])&&C.push(U)}C.length||C.push(p);for(const A of C){const F=(A%y+.5)*S,M=(Math.floor(A/y)+.5)*S,_=d.length,U=k(p),j=k(A),V=z(p),B=Math.max(U,j)*(1+Math.abs(V));d.push({a:p,b:A,ra:U,rb:j,skew:V});const G=Me(Math.min(m,F)-B,u,l),J=Me(Math.max(m,F)+B,u,l),he=Me(Math.min(R,M)-B,u,l),te=Me(Math.max(R,M)+B,u,l);for(let de=he;de<=te;de++)for(let re=G;re<=J;re++){const K=de*l+re,Se=f.get(K);Se?Se.push(_):f.set(K,[_])}}}if(t.incision>0)for(let p=0;p<t.riverCount;p++)for(let g=t.riverOffsets[p];g+1<t.riverOffsets[p+1];g++){const h=g+1,m=Math.max(c[g*4+2],c[h*4+2])*.65+.5,R=e.length;e.push({a:g,b:h,estuary:t.riverMeta[p*6+5]});const C=Me(Math.min(c[g*4],c[h*4])-m,u,l),A=Me(Math.max(c[g*4],c[h*4])+m,u,l),F=Me(Math.min(c[g*4+1],c[h*4+1])-m,u,l),M=Me(Math.max(c[g*4+1],c[h*4+1])+m,u,l);for(let _=F;_<=M;_++)for(let U=C;U<=A;U++){const j=_*l+U,V=s.get(j);V?V.push(R):s.set(j,[R])}}const x={delta:r,hasDelta:a,hasSea:t.basins.includes(0),buckets:s,segments:e,bucketSize:u,side:l,notchBuckets:f,notches:d};return ui.set(t,x),x}const Me=(t,n,r)=>Math.max(0,Math.min(r-1,Math.floor(t/n)));function fi(t,n,r,i,o){const a=new Int32Array(r*4),l=new Float64Array(r*4);for(let u=0;u<r;u++){const s=Math.max(0,Math.min(o-1,(t+(u+.5)*n)/i-.5)),e=Math.floor(s),c=s-e,f=1-c;for(let d=0;d<4;d++)a[u*4+d]=Math.max(0,Math.min(o-1,e+d-1));l.set([f**3/6,(3*c**3-6*c*c+4)/6,(-3*c**3+3*c*c+3*c+1)/6,c**3/6],u*4)}return{indices:a,weights:l}}function Bi(t,n,r=!0){const i=t.resolution,o=t.width/i,a=ga(n);if(!a.hasDelta&&!a.segments.length&&!a.notches.length)return;const l=r?new Float32Array(i*i):void 0;if(a.hasDelta){const g=n.resolution,h=n.width/g,m=fi(t.x,o,i,h,g),R=fi(t.y,o,i,h,g),C=R.indices[0],A=R.indices[R.indices.length-1],F=new Float64Array((A-C+1)*i);for(let M=C;M<=A;M++){const _=M*g,U=(M-C)*i;for(let j=0;j<i;j++){const V=j*4;F[U+j]=a.delta[_+m.indices[V]]*m.weights[V]+a.delta[_+m.indices[V+1]]*m.weights[V+1]+a.delta[_+m.indices[V+2]]*m.weights[V+2]+a.delta[_+m.indices[V+3]]*m.weights[V+3]}}for(let M=0;M<i;M++)for(let _=0;_<i;_++){const U=M*4;let j=F[(R.indices[U]-C)*i+_]*R.weights[U]+F[(R.indices[U+1]-C)*i+_]*R.weights[U+1]+F[(R.indices[U+2]-C)*i+_]*R.weights[U+2]+F[(R.indices[U+3]-C)*i+_]*R.weights[U+3];if(j>0&&a.hasSea&&t.height[M*i+_]<=0){const V=Math.max(0,Math.min(g-1,Math.floor((t.x+(_+.5)*o)/h))),B=Math.max(0,Math.min(g-1,Math.floor((t.y+(M+.5)*o)/h))),G=B*g+V;(!n.basins[G]||n.baseHeight[G]>=0)&&(j=0)}l&&(l[M*i+_]=j),t.height[M*i+_]+=j}}const u=new Set,{bucketSize:s,side:e}=a;for(let g=Me(t.y,s,e);g<=Me(t.y+t.width,s,e);g++)for(let h=Me(t.x,s,e);h<=Me(t.x+t.width,s,e);h++)for(const m of a.buckets.get(g*e+h)??[])u.add(m);const c=new Float32Array(i*i),f=n.riverPoints,d=(g,h)=>Math.max(0,Math.min(i-1,Math.floor((g-h)/o))),y=new Set;for(let g=Me(t.y,s,e);g<=Me(t.y+t.width,s,e);g++)for(let h=Me(t.x,s,e);h<=Me(t.x+t.width,s,e);h++)for(const m of a.notchBuckets.get(g*e+h)??[])y.add(m);const S=n.resolution,k=n.width/S,z=k*.25;for(const g of y){const{a:h,b:m,ra:R,rb:C,skew:A}=a.notches[g],F=Math.max(R,C)*(1+Math.abs(A)),M=(h%S+.5)*k,_=(Math.floor(h/S)+.5)*k,U=(m%S+.5)*k,j=(Math.floor(m/S)+.5)*k,V=U-M,B=j-_,G=V*V+B*B,J=Math.min(M,U)-F,he=Math.max(M,U)+F,te=Math.min(_,j)-F,de=Math.max(_,j)+F;if(he<t.x||J>t.x+t.width||de<t.y||te>t.y+t.width)continue;const re=Math.abs(B)>1e-12,K=re?F*Math.sqrt(G)/Math.abs(B):0;for(let Se=d(te,t.y);Se<=d(de,t.y);Se++){const We=t.y+(Se+.5)*o,ve=re?M+V*(We-_)/B:0,we=re?Math.max(J,ve-K):J,Pe=re?Math.min(he,ve+K):he;if(!(we>Pe||Pe<t.x||we>t.x+t.width))for(let ze=d(we,t.x);ze<=d(Pe,t.x);ze++){const fe=t.x+(ze+.5)*o,Ue=G?Math.max(0,Math.min(1,((fe-M)*V+(We-_)*B)/G)):0,_e=Math.hypot(fe-M-V*Ue,We-_-B*Ue),me=z+(R+(C-R)*Ue-z)*(1+A*Math.sign((fe-M)*B-(We-_)*V));if(_e>=me)continue;const ye=Math.max(0,(_e-z)/(me-z)),Be=1-ye*ye*(3-2*ye),ge=n.surfaceHeight[h]+(n.surfaceHeight[m]-n.surfaceHeight[h])*Ue,Ce=Se*i+ze;c[Ce]=Math.max(c[Ce],Math.max(0,t.height[Ce]-ge)*Be)}}}for(const g of u){const{a:h,b:m,estuary:R}=a.segments[g],C=f[h*4],A=f[h*4+1],F=f[m*4],M=f[m*4+1],_=f[h*4+2],U=f[m*4+2],j=f[h*4+3],V=f[m*4+3],B=Math.max(Math.max(_,U)*.65,.5),G=F-C,J=M-A,he=G*G+J*J,te=Math.min(C,F)-B,de=Math.max(C,F)+B,re=Math.min(A,M)-B,K=Math.max(A,M)+B;if(de<t.x||te>t.x+t.width||K<t.y||re>t.y+t.width)continue;const Se=d(re,t.y),We=d(K,t.y),ve=Math.abs(J)>1e-12,we=ve?B*Math.hypot(G,J)/Math.abs(J):0;for(let Pe=Se;Pe<=We;Pe++){const ze=t.y+(Pe+.5)*o,fe=ve?C+G*(ze-A)/J:0,Ue=ve?Math.max(te,fe-we):te,_e=ve?Math.min(de,fe+we):de;if(Ue>_e||_e<t.x||Ue>t.x+t.width)continue;const me=d(Ue,t.x),ye=d(_e,t.x);for(let Be=me;Be<=ye;Be++){const ge=t.x+(Be+.5)*o,Ce=Math.max(0,Math.min(1,((ge-C)*G+(ze-A)*J)/Math.max(he,.001))),Ae=_+(U-_)*Ce,Fe=j+(V-j)*Ce,Ge=Math.hypot(ge-C-G*Ce,ze-A-J*Ce),Ee=Math.max(0,1-Ge/Math.max(Ae*.65,.5))**2;if(!Ee)continue;const pe=Math.max(.35,Math.min(12,Ae*.11))*n.incision,it=Pe*i+Be,ht=Math.max(0,Math.min(pe*2+.75,t.height[it]-(Fe-pe)))*Ee*(R>1&&Fe<pe?1.15:1);c[it]=Math.max(c[it],ht)}}}let x=1/0,p=-1/0;for(let g=0;g<i*i;g++)t.height[g]-=c[g],l&&(l[g]-=c[g]),x=Math.min(x,t.height[g]),p=Math.max(p,t.height[g]);if(l)for(let g=0;g<i;g++)for(let h=0;h<i;h++){const m=g*i+h,R=Math.max(0,h-1),C=Math.min(i-1,h+1),A=Math.max(0,g-1),F=Math.min(i-1,g+1),M=l[g*i+C]-l[g*i+R],_=l[F*i+h]-l[A*i+h];if(M===0&&_===0)continue;const U=Math.max(1e-6,t.normalZ[m]),j=-t.normalX[m]/U+M/((C-R)*o||o),V=-t.normalY[m]/U+_/((F-A)*o||o),B=Math.hypot(j,V,1);t.normalX[m]=-j/B,t.normalY[m]=-V/B,t.normalZ[m]=1/B}t.minHeight=x,t.maxHeight=p}const xn=new Float32Array(0);function di(t,n){const r={...t,normalX:xn,normalY:xn,normalZ:xn};Bi(r,n,!1),t.minHeight=r.minHeight,t.maxHeight=r.maxHeight}const qa={enabled:!0,main:"auto",density:1,coastalStreams:1,wetness:1,lakes:"auto",meanders:"natural",meanderIntensity:1,estuary:"auto",widthScale:1,incision:1,minLakeArea:1e5,minLakeDepth:1,resolution:512,compute:"auto",lakeAbundance:.8,lakeCoverage:.05,maxLakeArea:.02,depressionPolicy:"auto",maxBreachDepth:12,maxBreachLength:1e3,engine:"rust",erosionEnabled:!0,showErosion:!0,condMode:"both",condStrength:2,condDepth:8,condLength:3e3,condBanks:"valley",headwaters:!0,minRiverLength:400,riverArea:0,lakeDepth:1,lakeArea:10,riverMode:"vector",flatSlope:1,sinuosity:1.8,vectorWidth:3,vectorResolution:1024,balance:!0,braiding:1,anabranching:!0,terrainInfluence:!0,avulsions:!0,confluence:"climate",deltas:!0},tn=t=>t.lakes==="none"||!(t.lakeAbundance>0&&t.lakeCoverage>0&&t.maxLakeArea>0),va=(t,n)=>t.riverArea>0?t.riverArea:Math.max(.02,.003*(n/1e3)**2);class On{constructor(n,r,i,o,a,l){this.engine=n,this.baseHeight=r,this.backend=i,this.backendReason=o,this.drainageMs=a,this.gpu=l}static async create(n,r,i,o,a,l){const u=performance.now();let s,e,c;if(a!=="cpu")try{const d=await ma(o,r,i,n,l);s=Yn.with_drainage(n,r,i,o,l,d.filled,d.receivers,d.accumulation),c=d}catch(d){e=`GPU hydrology unavailable: ${d instanceof Error?d.message:String(d)}`}const f=s?"gpu-f32":"cpu";return s??=new Yn(n,r,i,o,l),new On(s,o,f,e,performance.now()-u,c)}generate(n,r,i=0){const o=performance.now(),a=this.engine.generate(n.main,n.density,n.wetness,tn(n)?"none":n.lakes,n.meanders,n.meanderIntensity,n.estuary,n.widthScale,n.incision,n.minLakeArea,n.lakeAbundance,n.lakeCoverage,n.maxLakeArea,n.depressionPolicy,n.maxBreachDepth,n.maxBreachLength,n.minLakeDepth,r.temperature,r.precipitation,n.coastalStreams,i);try{const l=a.stage_ms,u=a.stage_labels?Object.fromEntries(a.stage_labels.split(",").map((x,p)=>[x,l[p]])):void 0,s=a.basins;let e=0,c=0;for(const x of s)e=Math.max(e,x),x&&c++;const f=a.river_offsets,d=a.lake_meta,y=a.lake_closed;let S=0;for(let x=2;x<d.length;x+=6)S+=d[x];const k=a.river_meta;let z=!1;for(let x=4;x<k.length;x+=6)z||=(k[x]&2)!==0;return{width:a.width,resolution:a.resolution,receivers:a.receivers,accumulation:a.accumulation,basins:s,rawReceivers:a.raw_receivers??a.receivers,rawAccumulation:a.raw_accumulation??a.accumulation,rawBasins:a.raw_basins??s,flatLabels:a.flat_labels??new Uint32Array(s.length),flatRank:a.flat_rank??new Uint32Array(s.length),externalInflowArea:a.external_inflow_area??0,rawFilled:a.raw_filled??a.filled,rawDrainageHeight:a.raw_drainage_height??a.drainage_height,breachCount:a.breach_count??0,breachCutVolumeM3:a.breach_cut_volume_m3??0,avoidedFillVolumeM3:a.avoided_fill_volume_m3??0,filled:a.filled,lakeDepth:a.lake_depth,lakeLabels:a.lake_labels,baseHeight:this.baseHeight,drainageHeight:a.drainage_height,surfaceHeight:a.surface_height,adjustedHeight:a.adjusted_height,riverPoints:a.river_points,riverOffsets:f,riverMeta:k,riverFlare:a.river_flare,lakePoints:a.lake_points,lakeOffsets:a.lake_offsets,lakeMeta:d,lakeRingMeta:a.lake_ring_meta,lakeClosed:y,waterField:a.water_field,closedLakeCount:y.reduce((x,p)=>x+p,0),nodePoints:a.node_points,nodeMeta:a.node_meta,riverCount:f.length-1,lakeCount:d.length/6,basinCount:e,lakeFraction:S/Math.max(1,c*(a.width/a.resolution)**2),incision:n.incision,backend:this.backend,backendReason:[this.backendReason,this.backend==="gpu-f32"&&n.lakes==="some"?"Lake layout and associated drainage completed in Rust.":void 0,["stream","river","major"].includes(n.main)&&!z?"No suitable land inflow: the main channel is limited to its local watershed.":void 0].filter(Boolean).join(" · ")||void 0,drainageMs:this.drainageMs,vectorMs:performance.now()-o,stageMs:u,generationMs:this.drainageMs+performance.now()-o,routingPotential:n.lakes==="some"?void 0:this.gpu?.potential,seaMask:this.gpu?.seaMask,gpuComputeMs:this.gpu?.computeMs,gpuReadbackMs:this.gpu?.readbackMs,gpuFloodPasses:this.gpu?.floodPasses}}finally{a.free()}}dispose(){this.engine.free()}}const Ti="magna-urbis-neural-models-v1",Ct=["coarse","base","decoder"];class Oe extends Error{constructor(n,r,i){super(r,i),this.code=n}}function An(t){const n=t;if(!n||typeof n.profile!="string"||!/^[a-f0-9]{64}$/.test(n.runtimeSha256))throw new Oe("manifest","Invalid neural model manifest.");if(n.runtimeJsSha256!==void 0&&!/^[a-f0-9]{64}$/.test(n.runtimeJsSha256))throw new Oe("manifest","Invalid neural runtime manifest.");for(const r of Ct){const i=n.models?.[r];if(!i||!/^[\w.-]+$/.test(i.file)||!Number.isSafeInteger(i.bytes)||i.bytes<=0||!/^[a-f0-9]{64}$/.test(i.sha256))throw new Oe("manifest",`Invalid ${r} model manifest.`);if(i.chunks!==void 0&&(!Array.isArray(i.chunks)||!i.chunks.length||i.chunks.some(o=>!o||!/^[\w.-]+$/.test(o.file)||!Number.isSafeInteger(o.bytes)||o.bytes<=0||o.bytes>=5e7||!/^[a-f0-9]{64}$/.test(o.sha256))||new Set(i.chunks.map(o=>o.file)).size!==i.chunks.length||i.chunks.reduce((o,a)=>o+a.bytes,0)!==i.bytes))throw new Oe("manifest",`Invalid ${r} model chunks.`)}return n}async function At(t=!0){try{if(!globalThis.caches)throw new Error("Cache Storage unavailable");return await caches.open(Ti)}catch(n){if(t)throw new Oe("storage","Cannot access browser model storage.",{cause:n})}}async function Fn(t,n){const r=new URL("models/manifest.json",t),i=await At(!1),o=AbortSignal.timeout(15e3);try{const a=await fetch(r,{cache:"no-cache",signal:n?AbortSignal.any([n,o]):o});if(!a.ok)throw new Error(`HTTP ${a.status}`);const l=An(await a.json());return await i?.put(r,new Response(JSON.stringify(l),{headers:{"Content-Type":"application/json"}})).catch(()=>{}),{manifest:l,offline:!1}}catch(a){n?.throwIfAborted();const l=await i?.match(r);if(l)return{manifest:An(await l.json()),offline:!0};throw new Oe("manifest","Neural model catalogue unavailable on this address.",{cause:a})}}function Gn(t,n){const r=new URL(`models/${n.file}`,t);return r.searchParams.set("sha256",n.sha256),r.href}function Li(t,n,r,i){return t.searchParams.get("sha256")===r.sha256&&Number(n.headers.get("X-Magna-Model-Bytes"))===r.bytes&&(n.headers.get("X-Magna-Model-Name")===i||t.pathname.split("/").pop()===r.file)}async function Oi(t,n,r,i){const o=Gn(n,r),a=await t.match(o);if(a)return{url:o,response:a};for(const l of await t.keys()){const u=new URL(l.url);if(u.searchParams.get("sha256")!==r.sha256)continue;const s=await t.match(l);if(s&&Li(u,s,r,i))return{url:l.url,response:s}}}async function ya(t){try{const n=await At(!1);if(!n)return!1;const r=await n.match(new URL("models/manifest.json",t).href);if(!r&&!(await n.keys()).some(o=>new URL(o.url).searchParams.has("sha256")))return!1;const i=r?An(await r.json()):(await Fn(t)).manifest;for(const o of Ct){const a=i.models[o],l=await Oi(n,t,a,o);if(!l||Number(l.response.headers.get("X-Magna-Model-Bytes"))!==a.bytes)return!1}return!0}catch{return!1}}async function wa(t,n){const r=await At(),i=[];for(const o of await r.keys()){const a=new URL(o.url);if(!a.searchParams.has("sha256"))continue;const l=await r.match(o);if(!l)continue;const u=n&&Ct.find(e=>Li(a,l,n.models[e],e)),s=Number(l?.headers.get("X-Magna-Model-Bytes"));i.push({url:o.url,name:u??l?.headers.get("X-Magna-Model-Name")??a.pathname.split("/").pop(),bytes:u?n.models[u].bytes:s>0?s:void 0,current:!!u,profile:l?.headers.get("X-Magna-Model-Profile")??void 0})}return i}async function jt(t,n){if(t.byteLength!==n.bytes)return!1;const r=await crypto.subtle.digest("SHA-256",t);return Array.from(new Uint8Array(r),i=>i.toString(16).padStart(2,"0")).join("")===n.sha256}async function Fi(t,n,r,i={}){const{signal:o,onProgress:a}=i,l=n.models[r],u=Gn(t,l);o?.throwIfAborted();const s=await At(i.requireStorage??!1);s||i.onStorageFailure?.();const e=s&&await Oi(s,t,l,r);if(e){const d=new Uint8Array(await e.response.arrayBuffer());a?.({name:r,phase:"verify",received:d.length,total:l.bytes});const y=await jt(d,l);if(o?.throwIfAborted(),y)return d;await s?.delete(e.url)}const c=new Uint8Array(l.bytes);let f=0;for(const d of l.chunks??[l]){const y=new URL(`models/${d.file}`,t);y.searchParams.set("sha256",d.sha256);const S=await fetch(y.href,{signal:o});if(!S.ok)throw new Oe("download",`Cannot download ${r} weights: HTTP ${S.status}`);const k=f;if(S.body){const z=S.body.getReader();try{for(;;){o?.throwIfAborted();const{done:x,value:p}=await z.read();if(x)break;if(f+p.byteLength>k+d.bytes)throw new Oe("integrity",`Invalid ${r} model size.`);c.set(p,f),f+=p.byteLength,a?.({name:r,phase:"download",received:f,total:l.bytes})}}catch(x){throw await z.cancel().catch(()=>{}),x}finally{z.releaseLock()}}else{const z=new Uint8Array(await S.arrayBuffer());f+=z.byteLength,z.byteLength===d.bytes&&c.set(z,k)}if(f-k!==d.bytes||l.chunks&&!await jt(c.subarray(k,f),d))throw new Oe("integrity",`Invalid ${r} model chunk: integrity check failed.`)}if(o?.throwIfAborted(),a?.({name:r,phase:"verify",received:f,total:l.bytes}),f!==l.bytes||!await jt(c,l))throw new Oe("integrity",`Invalid ${r} model: integrity check failed.`);if(o?.throwIfAborted(),s){a?.({name:r,phase:"save",received:f,total:l.bytes});try{await s.put(u,new Response(c,{headers:{"X-Magna-Model-Name":r,"X-Magna-Model-Bytes":String(l.bytes),"X-Magna-Model-Profile":n.profile}}))}catch(d){if(i.requireStorage)throw new Oe("storage","Cannot save model: browser storage is full or unavailable.",{cause:d});i.onStorageFailure?.()}}return c}async function xa(t){const n=await At();try{await n.delete(t)}catch(r){throw new Oe("storage","Cannot remove model from browser storage.",{cause:r})}}const Ha=Object.freeze(Object.defineProperty({__proto__:null,NEURAL_MODEL_CACHE:Ti,NEURAL_MODEL_NAMES:Ct,NeuralModelError:Oe,deleteStoredNeuralModel:xa,hasStoredNeuralModels:ya,listStoredNeuralModels:wa,loadNeuralManifest:Fn,neuralModelCache:At,neuralModelUrl:Gn,obtainNeuralModel:Fi,verifyNeuralFile:jt},Symbol.toStringTag,{value:"Module"}));async function ba(t,n,r){const i=await globalThis.caches?.open("magna-urbis-neural-runtime-v1");async function o(u,s){const e=new URL(u,t);e.searchParams.set("sha256",s??n.runtimeSha256);const c=k=>s?jt(k,{bytes:k.length,sha256:s}):Promise.resolve(!0);let f=e.href,d=await i?.match(e);if(i&&!d)for(const k of await i.keys()){const z=new URL(k.url);if(!(z.pathname.split("/").pop()!==u||z.searchParams.get("sha256")!==e.searchParams.get("sha256"))&&(d=await i.match(k),d)){f=k.url;break}}if(d){const k=new Uint8Array(await d.arrayBuffer());if(await c(k))return k;await i?.delete(f)}const y=await fetch(e,{signal:r});if(!y.ok)throw new Error("Neural runtime unavailable. Check your connection and retry.");const S=new Uint8Array(await y.arrayBuffer());if(r?.throwIfAborted(),!await c(S))throw new Error("Neural runtime integrity check failed. Please retry.");return await i?.put(e,new Response(S)),S}const a=await o("magna_urbis_neural_wasm.js",n.runtimeJsSha256),l=await o("magna_urbis_neural_wasm_bg.wasm",n.runtimeSha256);return{javascript:a,wasm:l}}let pi="",Kt,En="",dt,hi="";function Gi(t,n){if(new URL(t).protocol==="file:")return Promise.reject(new Error("Open the site through http://127.0.0.1:5174/v2.html: neural runtime assets require HTTP or HTTPS."));const r=t+(n?.runtimeSha256??"")+(n?.runtimeJsSha256??"");return(pi!==r||!Kt)&&(pi=r,Kt=(async()=>{if(n){const{javascript:a,wasm:l}=await ba(t,n),u=URL.createObjectURL(new Blob([a],{type:"text/javascript"}));try{const s=await import(u);return await s.default({module_or_path:l}),s}finally{URL.revokeObjectURL(u)}}const o=await import(new URL("magna_urbis_neural_wasm.js",t).href);return await o.default({module_or_path:new URL("magna_urbis_neural_wasm_bg.wasm",t)}),o})().catch(i=>{throw Kt=void 0,new Error("Neural runtime unavailable. Check your connection and retry.")})),Kt}async function In(){if(dt){try{(await dt).free()}catch{}dt=void 0,En=""}}async function ka(t,n,r,i){if(!globalThis.navigator?.gpu)throw new Error("Neuronal WASM requires WebGPU on HTTPS or localhost.");const{manifest:o}=await Fn(t),a=[o.runtimeSha256,...Ct.map(s=>o.models[s].sha256)].join(":");(En!==t+a||!dt)&&(await In(),En=t+a,dt=(async()=>{const s=await Gi(t,o);hi=a;const e=[];for(const c of Ct){const f=o.models[c];i?.(`Neuronal WASM · ${c} · ${(f.bytes/1e6).toFixed(1)} Mo`),e.push(await Fi(t,o,c,{onStorageFailure:()=>i?.("Neural model storage unavailable; weights will need to be downloaded again.")}))}return i?.("Neuronal WASM · transfert des poids vers le GPU"),s.NeuralRelief.create(e[0],e[1],e[2])})().catch(s=>{throw dt=void 0,s}));const l=await dt;i?.("Neuronal WASM · calcul coarse → base → decoder");const u=await l.generate_json(JSON.stringify(Object.fromEntries(n)),r?JSON.stringify(r):"");try{const s=new Float32Array(u.heights),e=JSON.parse(u.meta),c=Number(n.get("extent")??4e4),f=Number(n.get("resolution")??Math.ceil(c/Number(n.get("sampleSpacing")??30))),d=e.resolution;if(e.extent!==c||e.nativeCellM!==30||e.nativeResolution!==Math.ceil(c/30)||typeof d!="number"||!Number.isInteger(d)||d!==f||s.length!==d*d||e.outputCellM!==c/d||s.some(y=>!Number.isFinite(y)))throw new Error("Neural browser runtime returned an incompatible physical surface; rebuild the neural WASM assets.");return{heights:s,meta:{...e,modelIdentity:hi}}}finally{u.free()}}let mi;async function Ii(t,n,r,i){mi??=Nn();const{seed:o,width:a,motifSize:l,relief:u,erosion:s,mountainMix:e,environment:c,zones:f,erosionTuning:d,sketch:y,source:S}=t,k=y?.processing,z=nt(t),x={seed:o,width:a,motifSize:l,relief:u,erosion:s,mountainMix:e,environment:c,zones:f,erosionTuning:d,sampleSpacing:z.requestedSpacing,sourceN:z.n,coastProfile:pt(t),coastMask:t.coastMask??0,islandMode:t.islandMode??"island",source:S,...k?{sketch:{processing:k},surface:Array.from(Zt(bt(y),z.n))}:{}},g=await(await Wt(n,"/terrain",JSON.stringify({session:mi,settings:x,region:r,field:i}))).arrayBuffer();if(g.byteLength<4)throw new Error("Réponse terrain locale incomplète.");const h=new DataView(g).getUint32(0,!0);if(h%4||4+h>g.byteLength)throw new Error("En-tête terrain local invalide.");const m=JSON.parse(new TextDecoder().decode(new Uint8Array(g,4,h)));let R=4+h;const C={};for(const M of m.arrays){const _=M.count*(M.type==="f32"?4:1);if(!Number.isSafeInteger(M.count)||M.count<0||R+_>g.byteLength)throw new Error("Raster terrain local incomplet.");C[M.name]=M.type==="f32"?new Float32Array(g,R,M.count):new Uint8Array(g,R,M.count),R+=_}const A=C.height,F=m.resolution*m.resolution;if(!Number.isInteger(m.resolution)||m.resolution<64||m.resolution>1024||!A||A.length!==F||!A.every(Number.isFinite)||["normalX","normalY","normalZ"].some(M=>C[M]?.length!==F))throw new Error("Aperçu terrain local invalide.");if(i&&(!Number.isFinite(m.fieldFloor)||!Number.isInteger(m.fieldN)||m.fieldN!==z.n||C.field?.length!==m.fieldN*m.fieldN||!C.field.every(Number.isFinite)||C.physical?.length!==m.fieldN*m.fieldN||!C.physical.every(Number.isFinite)))throw new Error("Surface physique locale incompatible ; reconstruisez et redémarrez le moteur local.");return{session:m.session,x:m.x,y:m.y,width:m.width,resolution:m.resolution,minHeight:m.minHeight,maxHeight:m.maxHeight,globalMinHeight:m.globalMinHeight,globalMaxHeight:m.globalMaxHeight,motifSize:m.motifSize,height:A,normalX:C.normalX,normalY:C.normalY,normalZ:C.normalZ,caveMask:C.caveMask,prepareMs:m.prepareMs,samplingMs:m.samplingMs,generationMs:m.prepareMs+m.samplingMs,generationBackend:"native",generationReason:m.fieldExact?"Rust natif · surface physique conservée":`Rust natif · surface analytique échantillonnée à ${m.fieldN}²`,backend:"native",backendReason:"Échantillonnage Rust natif sur le service local.",coastBackend:"cpu",erosionDefaults:m.erosionDefaults,...C.field?{field:{n:m.fieldN,data:C.field,exact:m.fieldExact,floor:m.fieldFloor,...C.physicalCave?{cave:C.physicalCave}:{}}}:{},...C.physical?{physical:{n:m.fieldN,height:C.physical}}:{},definition:z}}function Sa(t){if(t.runtime?.profile!=="local")throw new Error("Le sampler natif requiert le profil local.");return Ii(t.settings,t.runtime,t.region,t.kind==="overview")}async function _a(t,n){const r=await Ii(t,n,{x:0,y:0,extent:t.width,resolution:64},!0);if(!r.field||r.field.data.length!==nt(t).n**2)throw new Error("Surface physique native absente.");return{height:r.field.data,prepareMs:r.prepareMs??0,samplingMs:r.samplingMs??0,session:r.session,fieldExact:r.field.exact,erosionDefaults:r.erosionDefaults}}const Ma="[relief_session_missing]",gi=t=>Array.from(t,n=>Number.isFinite(n)?n:null),Pa=t=>new Uint8Array(t.buffer,t.byteOffset,t.byteLength);class ut{constructor(n,r){this.runtime=n,this.tuning=r,this.session=Nn(),this.steps=[],this.released=!1}static async build(n,r,i,o){const a=new ut(n,o.slice());return await a.mutate({op:"build",...r},i),a}get min_height(){return this.meta.minHeight??NaN}get max_height(){return this.meta.maxHeight??NaN}source_resolution(){return this.meta.sourceN}erosion_spacing(){return this.meta.erosionSpacing??void 0}sampling_parameters(){return Float64Array.from(this.meta.samplingParameters,n=>n??NaN)}editSurface(n){return this.mutate({op:"edit"},n)}coast(n,r,i,o,a){return this.mutate({op:"coast",mask:n,mode:r,coastProfile:a,surface:!!o,...i?{tuning:gi(i)}:{}},o)}carveUnderdark(n,r){return this.mutate({op:"underdark",seed:n,...r})}async sampleRegion(n,r,i,o){const{meta:a,arrays:l}=await this.send({op:"read",region:{x:n,y:r,extent:i,resolution:o}}),u=a.region,s=l.height;if(!u||!s||s.length!==u.resolution*u.resolution)throw new Error("Native relief sample incomplete.");return{x:u.x,y:u.y,width:u.width,resolution:u.resolution,min_height:u.minHeight??NaN,max_height:u.maxHeight??NaN,height:s,cave_mask:l.caveMask,normal_x:l.normalX,normal_y:l.normalY,normal_z:l.normalZ,free(){}}}async physicalHeightField(){return(await this.send({op:"read",physical:!0})).arrays.physical}async samplingBaseField(){return(await this.send({op:"read",base:!0})).arrays.base}async physicalCaveField(){return(await this.send({op:"read",cave:!0})).arrays.physicalCave}async underdarkTunnels(){return(await this.send({op:"read",tunnels:!0})).arrays.tunnels??new Float32Array(0)}free(){this.released||(this.released=!0,this.steps.length=0,Wt(this.runtime,"/release",JSON.stringify({session:this.session})).then(n=>n.arrayBuffer(),()=>{}))}async mutate(n,r){this.meta=(await this.send(n,r)).meta,this.steps.push({header:n,plane:r})}async send(n,r){if(this.released)throw new Error("Native relief engine released.");try{return await this.call(n,r)}catch(i){if(n.op==="build"||!(i instanceof Error)||!i.message.includes(Ma))throw i;for(const o of this.steps)await this.call(o.header,o.plane);return this.call(n,r)}}async call(n,r){const i=new TextEncoder().encode(JSON.stringify({session:this.session,tuning:gi(this.tuning),...n})),o=new Uint8Array(Math.ceil(i.length/4)*4).fill(32);o.set(i);const a=new Uint8Array(4);new DataView(a.buffer).setUint32(0,o.length,!0);const u=await(await Wt(this.runtime,"/terrain/relief",new Blob([a,o,...r?[Pa(r)]:[]]))).arrayBuffer();if(u.byteLength<4)throw new Error("Native relief reply incomplete.");const s=new DataView(u).getUint32(0,!0);if(s%4||4+s>u.byteLength)throw new Error("Native relief reply header invalid.");const e=JSON.parse(new TextDecoder().decode(new Uint8Array(u,4,s))),c={};let f=4+s;for(const{name:d,type:y,count:S}of e.arrays){const k=S*(y==="f32"?4:1);if(!Number.isSafeInteger(S)||S<0||f+k>u.byteLength)throw new Error("Native relief plane incomplete.");c[d]=y==="f32"?new Float32Array(u,f,S):new Uint8Array(u,f,S),f+=k}return{meta:e,arrays:c}}}const za=["flat","hills","valley","canyon","mountains","mixed","plateau","high-mountains","volcano","caldera","cavern"],qi=["plateau","volcano","caldera"],Ua=["flat","hills","mixed","mountains","high-mountains"],Ca=["wasm","gpu-f32"],Aa=["N","NE","E","SE","S","SW","W","NW"],Ea=["island","archipelago","random","peninsula"],Ra=["procedural","procedural-phasor","neural-wasm","neural-python","neural"],Ht=t=>t==="neural-wasm"||t==="neural-python"||t==="neural",Na=["flat","hills","valley","mountains","mixed","plateau","high-mountains"],Ba=["temperate","oceanic","mediterranean","arid","cold","tropical"],Ta=4e4,Hi="http://127.0.0.1:8792",Di="http://127.0.0.1:8793";function ji(t,n){const r=t==="neural-python"?Di:Hi,i=n?.trim().replace(/\/+$/,"");if(!i)return r;try{const o=new URL(i);if(o.protocol==="http:"&&["127.0.0.1","localhost","[::1]"].includes(o.hostname)&&["8792","8793"].includes(o.port)&&o.pathname==="/"&&!o.search&&!o.hash&&!o.username&&!o.password)return r}catch{}return i}const qn={landScale:1,steps:4,noiseTemperature:.5,noiseTemperatureStd:.5,noisePrecipitation:.5,noisePrecipitationCv:.5,reliefMode:"auto",reliefScale:1,reliefFixed:50,histogram:[0,0,0,0,0],detail:1},$i={flat:20,hills:110,plateau:100},st=["iterations","incision","incisionSlope","fill","carve","finalCarve","talus","thermal","diffusion","detail","warp","surfaceIterations","surfaceIncision","surfaceCarve","surfaceRouted","surfaceThermal","surfaceDiffusion"],$t=t=>t.climateValues??Pi[t.climate??"temperate"];function Rn(t){const n=new Float32Array(t.height.length);let r=0,i=0;for(let l=0;l<t.height.length;l++)t.height[l]>0&&(n[i++]=t.height[l],r+=Math.acos(Math.min(1,t.normalZ[l])));const o=n.subarray(0,i).sort(),a=l=>i?o[Math.min(i-1,Math.floor(l*i))]:0;return{p5:a(.05),p50:a(.5),p95:a(.95),slope:r/Math.max(1,i),land:i/Math.max(1,t.height.length)}}let Yt,O,ft="",Xt="",xt,ot="",Ft,yt,je,lt=!1,W;const Ie=()=>W??O,Gt=()=>W?W.physicalHeightField():Promise.resolve(O.physical_height_field()),vi=async()=>{if(W)return W.underdarkTunnels().catch(()=>new Float32Array(0));const t=O?.underdark_tunnels;return t?t.call(O):new Float32Array(0)},bn=()=>W?W.samplingBaseField():Promise.resolve(O.sampling_base_field());let tt="",Qe,wt,se,et,qe="cpu",Le,yi=Promise.resolve(),He,St="",_t="",Ne,It,nn="";async function Wi(){if(!nn)return;const t=nn;nn="";try{await fetch(`${t}/release`,{method:"POST"})}catch{}}let Mt,ee,Je;const Pt=new Bn;function La(){on(),Qr(),Pt.clear(),xt=void 0,se?.dispose(),se=void 0,et=void 0,O?.free(),O=void 0,W?.free(),W=void 0,ft="",tt="",lt=!1,je=void 0,He?.dispose(),He=void 0,ee=void 0,Je=void 0,Ne=void 0,St="",_t="",Mt=void 0}async function Oa(t,n){const r=nt(t),i=Math.ceil(t.width/30),o=(p,g)=>g.extent===t.width&&g.resolution===r.n&&g.nativeCellM===30&&g.nativeResolution===i&&g.outputCellM===t.width/r.n&&p.length===r.n*r.n&&p.every(Number.isFinite),a=ji(t.source,t.neuralServer),l=new URLSearchParams({seed:t.seed,relief:t.relief,mix:String(t.relief==="mixed"?t.mountainMix:.5),coasts:"0",islands:"island",climate:t.climate??"temperate",noise:String(t.fidelity??.05),extent:String(t.width),sampleSpacing:String(r.requestedSpacing),resolution:String(r.n)}),u=$t(t),s=t.neuralTuning??qn;for(const[p,g]of Object.entries(u))l.set(p,String(g));l.set("landScale",String(s.landScale)),l.set("steps",String(s.steps)),l.set("detail",String(s.detail));for(const p of["coarseModel","baseModel","decoderModel"])t[p]&&l.set(p,t[p]);for(const p of["noiseTemperature","noiseTemperatureStd","noisePrecipitation","noisePrecipitationCv"])l.set(p,String(s[p]));l.set("histogram",s.histogram.join(","));const e=$i[t.relief];s.reliefMode==="fixed"?l.set("reliefFixed",String(s.reliefFixed)):s.reliefMode==="auto"&&e!==void 0?l.set("reliefFixed",String(e)):l.set("reliefScale",String(s.reliefMode==="scale"?s.reliefScale:1));const c=Pr(t.width,t.width,t.neuralFit??"crop",t.neuralSlopes??!0),f=t.zones?{zones:zi(t.zones),region:{x:c.x,y:c.y,width:c.width}}:t.sketch?zr(bt(t.sketch),c):void 0,d=performance.now();if(t.source==="neural-wasm"){if(await Wi(),!t.neuralAssets)throw new Error("Neural browser runtime URL missing.");const p=await ka(t.neuralAssets,l,f,n);if(!o(p.heights,p.meta))throw new Error("Invalid WASM neural surface or physical definition.");return{heights:p.heights,info:{...p.meta,requestMs:performance.now()-d}}}await In();let y=f;if(t.source==="neural-python"){if(t.zones&&(await fetch(`${a}/status`,{cache:"no-store"}).then(m=>m.json())).zoneConditioning!==1)throw new Error("The running Python service predates zone masks. Restart npm run neural:python, then regenerate.");if(!t.neuralAssets)throw new Error("Neural conditioning runtime URL missing.");const p=await Gi(t.neuralAssets),g=Object.fromEntries(l);y={params:g,conditioning:JSON.parse(p.conditioning_json(JSON.stringify(g),f?JSON.stringify(f):"")),edited:!!f},n?.("Neural Python · computing with PyTorch/CUDA")}const S={cache:"no-store",...y?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(y)}:{}};let k;if(t.source==="neural")k=await Ur({profile:"local",server:a},`/generate?${l}`,S);else try{k=await fetch(`${a}/generate?${l}`,S)}catch{throw new Error(`Neural service unreachable (${a}): run “npm run neural:python” from web/`)}if(!k.ok)throw new Error(`Neural service: ${await k.text()}`);const z=new Float32Array(await k.arrayBuffer()),x=JSON.parse(k.headers.get("X-Neural-Meta")??"{}");if(t.source==="neural-python"&&(nn=a),f&&(x.edited!==!0||x.sketchRegion!==!0))throw new Error("Outdated neural service: restart it to apply the edited sketch.");if(!o(z,x))throw new Error("Neural service: incomplete surface or mismatched physical definition");return{heights:z,info:{...x,requestMs:performance.now()-d}}}function Yi(t){return Yt??=(async()=>{fr()?(t?.("Loading the Rust/WASM engine (threads)…",{stage:"runtime-download"}),await dr(),t?.("Rust/WASM engine ready",{stage:"runtime-ready"})):await pr(()=>hr(Lr,n=>Tr({module_or_path:n}),t))})()}function Fa(){Yi().catch(()=>{Yt=void 0})}xi(()=>{Pt.clear(),Yt=void 0,O=void 0,W?.free(),W=void 0,ft="",tt="",lt=!1,He=void 0,Ne=void 0,St="",_t="",Mt=void 0,ee=void 0,Je=void 0});function Ga(t,n,r,i){const o=yi.then(()=>wi(t,n,r,i).catch(async a=>{if(!await ur(a))throw a;return r?.("Rust/WASM threads stopped: continuing on the single-thread engine…",{stage:"runtime-download"}),wi(t,n,r,i)}));return yi=o.catch(()=>{}),o}async function wi(t,n,r,i){const{settings:o,region:a,kind:l,display:u,runtime:s}=t,e=o.islandMode?.startsWith("traced:")&&(o.sketch?.processing||o.relief==="cavern"||o.underdark)?{...o,islandMode:"island"}:o,c=nt(e);if(mr(e.procedural),e.procedural&&["plateau","volcano","caldera","cavern"].includes(e.relief))throw new Error("The decomposed recipe covers regional reliefs; finite shapes and caverns keep their normal generator.");i&&await i.before("prepare"),e.procedural?.erosionTuning&&(e.erosionTuning={...e.erosionTuning,...e.procedural.erosionTuning}),e.climateZone==="wetland"&&(e.erosionTuning={carve:0,finalCarve:0,surfaceCarve:0,...e.erosionTuning});const f=e.compute==="wasm"?"wasm":"gpu-f32",d=e.generationCompute??"gpu-erosion";if(gr(e,c.n))throw new Error(`GPU generation is limited to ${vr}² cells; requested spacing ${c.spacing.toFixed(2)} m (${c.n}²). Choose CPU or native.`);const y=$e(e.generalSeed??e.seed,"relief-coast-cut"),S=!!e.generalSeed&&Mn(e.generalSeed,w=>w.startsWith("relief-"))!==Mi(e.generalSeed),k=Ut(e),z=e.hydrology?.compute==="auto"&&(f==="wasm"||d==="cpu")?"cpu":e.hydrology?.compute??"auto";if(z!=="cpu"&&e.hydrology?.enabled&&e.hydrology.engine==="rust"&&Ln(),k&&!e.zones&&!e.sketch?.processing&&(!yr.includes(e.relief)||e.sketch&&!e.drawing))throw new Error("Procedural Phasor: choose a plains, hills, valley, canyon or mountains relief.");const x=d==="native"&&!Ht(e.source);if(x&&s?.profile!=="local")throw new Error("The native engine requires the Local profile and its Rust service.");if(x&&e.relief==="cavern")return Sa({...t,settings:e});const p=qi.includes(e.relief)?e.environment??"mixed":"mixed",g=e.sketch?.processing,h=ie(e,"coasts")?e.relief==="cavern"||e.underdark?0:e.coastMask??0:0,m=e.islandMode??"island",R=pt(e),C=Yr.includes(e.relief),A=f!=="wasm"&&C?Vr(f,e.relief).catch(()=>{}):void 0;Yt&&r?.("Reusing the loaded Rust/WASM engine",{stage:"runtime-ready"});try{await Yi(r)}catch(w){throw Yt=void 0,w}const F=performance.now();A&&r?.("Connecting to the WebGPU device…",{stage:"gpu-device"});const M=A?await zt(A):void 0;i&&await i.after("prepare");const _=(w,b)=>{const $=je;je={erosionSpacing:w===void 0?$?.erosionSpacing:Math.max($?.erosionSpacing??0,w),regionalErosionSpacing:b===void 0?$?.regionalErosionSpacing:Math.max($?.regionalErosionSpacing??0,b)},Object.assign(c,je)},U=async(w,b=!1,$=!1)=>{let I=b&&ie(e,"phasor",!1)?_n(w,e):w;const X=Sn(e),oe=kn(e),L=an(e);for(const E of["posterior","wind"]){const ae=JSON.stringify([L.get(E),s?.server,!!M,Or(new Uint8Array(I.buffer,I.byteOffset,I.byteLength))]),Y=e.procedural?Pt.get(E,ae):void 0;if(Y){I=Y,i?.cached?await i.cached(E,i.previews===!1?void 0:I):(await i?.before(E),await i?.after(E,i.previews===!1?void 0:I));continue}if(await i?.before(E),E==="posterior"&&e.procedural&&ie(e,E)&&X.mode!=="none"){const D=I,Z=Math.sqrt(I.length);I=(await Jn(I,Z,e.width,X,{stats:!1},s)).height;for(let q=0;q<I.length;q++)I[q]=D[q]>0?Math.max(.3,I[q]):I[q]}E==="wind"&&e.procedural&&ie(e,E)&&oe.iterations&&oe.transport&&(I=M?await Dr(M.context,I,e.width,oe):Hr(I,e.width,oe)),e.procedural&&c.n<=1024&&Pt.put(E,ae,I),await i?.after(E,i.previews===!1?void 0:I)}return $?I.map((E,ae)=>w[ae]<=0?w[ae]:Math.max(.3,E)):e.procedural&&I.some(E=>E<.3)?I.map(E=>Math.max(.3,E)):I};let j;const V=M?zt(M.pipeline).then(w=>({pipeline:w}),w=>{j=w instanceof Error?w.message:String(w)}):void 0,B=!x&&!e.zones&&!e.sketch&&d!=="cpu"&&f!=="wasm"&&!Ht(e.source)&&e.relief!=="cavern",G=B&&M?aa(M.context,e):void 0;if(G?.error&&e.generationCompute)throw new Error(G.error);const J=e.generationCompute||!G?void 0:G.error??(wr(G)?`Source ${c.n}²: the fixed GPU cost exceeds the estimated CPU compute.`:void 0),he=!!G&&!G.error&&!J,te=B&&Jr.includes(e.relief),de=te&&he,re=(c.n!==1024||!!(e.procedural||i||S))&&!e.sketch&&!e.zones&&["hills","valley","mountains","mixed","high-mountains","canyon"].includes(e.relief)&&!Ht(e.source)&&(!de||d!=="gpu-erosion"),K=!g&&Ht(e.source);K||(await In(),await Wi());const Se=s?.profile==="local"&&(x||K),We=e.modification?JSON.stringify([e.modification.resolution,e.modification.width,Qt(e.modification.delta)]):"",ve={tunnels:e.underdarkTunnels,caverns:e.underdarkCaverns,lakes:e.hydrology&&tn(e.hydrology)?0:e.hydrology?.lakeAbundance},we=JSON.stringify([e.zones,We,e.harbourApron,e.underdark?ve:null,y,x?[s.server,h,m,R]:null,Se?s.server:null])+"|"+JSON.stringify(K?[e.source,e.seed,e.relief,e.relief==="mixed"?e.mountainMix:.5,$t(e),e.fidelity??.05,e.neuralServer??"",e.sketch,e.neuralTuning??qn,e.width,c.n,e.coarseModel,e.baseModel,e.decoderModel,e.neuralFit,e.neuralSlopes]:[e.seed,...e.generalSeed?[Mn(e.generalSeed,w=>w.startsWith("relief-"))]:[],e.width,c.n,e.relief,e.relief==="cavern"?0:e.erosion,e.motifSize,e.relief==="mixed"?e.mountainMix:.5,x?"native":k?[d,f,!!M]:te?d:"cpu",p,e.sketch,e.erosionTuning??{},...e.procedural?[xr,R,e.procedural,e.climate,e.climateValues,e.climateZone,de?null:[h,m,R]]:[],...k||e.procedural?.enabled?.phasor?[hn,e.climate??"temperate",e.phasor??{}]:[]]);let Pe=0,ze=0,fe=0,Ue=0,_e=0,me;if(i&&i.previews!==!1||!(O||W)||ft!==we){se?.dispose(),se=void 0,et=void 0,O?.free(),O=void 0,W?.free(),W=void 0,lt=!1,ft="",tt="",je=void 0;const w=performance.now();ot="",Xt="",Ft=void 0,yt=void 0,xt=void 0,qe="cpu",Le=void 0;const b=e.relief==="mixed"?e.mountainMix:.5;It=void 0;const $=Float64Array.from(st,L=>{let E=k&&!e.procedural?NaN:e.procedural?.erosionTuning?.[L]??e.erosionTuning?.[L]??NaN;return e.procedural?.biome&&!de&&!re&&(L==="incision"||L==="thermal")&&(E=(Number.isFinite(E)?E:1)*(L==="incision"?Lt(e).water:Lt(e).thermal)),E});if(Ot($),re){r?.(J?`${J} Rust CPU generation at ${c.spacing.toFixed(2)} m…`:x?"Native Rust · procedural pipeline…":"Rust CPU/WASM · procedural pipeline…",{stage:"terrain-generation"});const L=await U(await Ir(e,i,x?s:void 0,de&&M?()=>ti(M.context,e,r):void 0,(E,ae)=>{je={erosionSpacing:E,regionalErosionSpacing:ae},Object.assign(c,je)}));i&&await i.before("retain"),Se?W=await ut.build(s,{kind:"source",seed:y,width:e.width,relief:e.relief,erosion:e.erosion,motifSize:e.motifSize,mountainMix:b,environment:p},L,$):O=ke.with_source(y,e.width,e.relief,e.erosion,e.motifSize,b,L,p),i&&await i.after("retain",i.previews===!1?void 0:L),qe=x?"native":de?d==="gpu-all"?"gpu-noise-all-f32":"gpu-noise-f32":k?"compact-cpu":"cpu",Le=J??`${x?"Native":"WASM"} Rust procedural pipeline · stages shared with global generation.`}else if(x){r?.("Native Rust · generating terrain and erosion…",{stage:"terrain-generation",detail:`Local Rust service · computing the ${c.n} × ${c.n} physical field`});const L=e.procedural?.biome?{...e,coastMask:h,erosionTuning:{...e.erosionTuning,incision:(e.erosionTuning?.incision??1)*Lt(e).water,thermal:(e.erosionTuning?.thermal??1)*Lt(e).thermal}}:{...e,coastMask:h},E=await _a(L.sketch&&!g?{...L,sketch:void 0}:L,s),ae=g!=="surface"&&e.procedural&&!e.zones?await U(E.height,!0,h!==0):void 0;W=await ut.build(s,{kind:"surface",seed:y,width:e.width},ae??E.height,$),qe="native",Le="Terrain and coasts computed by the native Rust service; the surface is retained for GPU rendering and water.",_e=E.prepareMs}else if(g){r?.("Preparing the imported heightmap elevations…",{stage:"terrain-import"});const L=Zt(bt(e.sketch,!1),c.n);if(g==="erosion"){r?.("CPU · eroding the imported heightmap…",{stage:"terrain-generation"}),O=ke.at_resolution(e.seed,e.width,e.relief,e.erosion,e.motifSize,b,p,c.n),O.set_edited_surface(L);const E=O.sampling_base_field();O.free(),O=ke.with_surface(y,e.width,E)}else O=ke.with_surface(y,e.width,L);Le=g==="erosion"?"Edited heightmap → Rust erosion, without generating new terrain.":"Edited heightmap retained, without generation or erosion."}else if(K){const L=await Oa(e,r),E=br(L.heights,e.width,e.width,e.neuralFit??"crop",e.neuralSlopes??!0);Se?W=await ut.build(s,e.zones?{kind:"zonedSurface",seed:y,width:e.width,motifSize:e.motifSize,zones:e.zones}:{kind:"surface",seed:y,width:e.width},E,$):O=e.zones?ke.with_zoned_surface(y,e.width,e.motifSize,E,JSON.stringify(e.zones)):ke.with_surface(y,e.width,E),It=L.info,qe="neural",e.zones&&(Le="Zones → regional conditioning and local neural relief, then sea operation.")}else if(k&&!e.zones)if(M&&he){r?.("GPU · compact relief, regional erosion and Phasor…",{stage:"terrain-generation"});const L={nativeEnvironmentMs:0,profiles:[],control:i,onPhysicalPlan:_},E=await U(await si(M.context,e,L,r));i&&await i.before("retain"),me=L.profiles,O=ke.with_source(y,e.width,e.relief==="flat"?"hills":e.relief,e.erosion,e.motifSize,b,E,p),i&&await i.after("retain",E),qe="compact-gpu-f32",Le=`${hn} · compact preset · ${e.procedural?.regionalN??Vn(e).n}² grid · ${e.climate??"temperate"} · Phasor ${ie(e,"phasor",!0)?"enabled":"disabled"}.`}else{r?.("CPU · regional erosion and Phasor…",{stage:"terrain-generation"});const L=e.procedural?.biome?Lt(e):void 0,E=L?{incision:L.water,thermal:L.thermal}:e.procedural?{incision:1,thermal:1}:kr(e),ae=e.procedural?.erosionTuning?.iterations??Vn(e).steps,Y=e.erosionTuning??{},D={...Y,iterations:ae,surfaceIterations:ie(e,"surface",!1)?Y.surfaceIterations??12:0,detail:ie(e,"ridged",!1)?Y.detail:0,warp:Y.warp??0,incision:(Y.incision??1)*E.incision,thermal:(Y.thermal??1)*E.thermal};Ot(Float64Array.from(st,q=>D[q]??NaN));let Z;try{Z=ke.at_resolution(e.seed,e.width,e.relief,e.erosion,e.motifSize,b,p,c.n);const q=Z.physical_height_field();O=ke.with_source(y,e.width,"hills",e.erosion,e.motifSize,b,ie(e,"phasor",!0)?_n(q,e):q,p)}finally{Z?.free(),Ot(new Float64Array(st.length).fill(NaN))}qe="compact-cpu",Le=`${hn} · Rust CPU + scalar Phasor · ${e.climate??"temperate"}; GPU-independent topography.`}else if(e.zones)r?.("CPU · generating and eroding painted terrain zones…",{stage:"terrain-generation",detail:`Rust/WASM · ${c.n} × ${c.n} physical field`}),O=ke.with_zones_at_resolution(e.seed,e.width,e.relief,e.erosion,e.motifSize,b,p,JSON.stringify(zi(e.zones)),c.n),Le="Zone masks → uplift, noise, ridges and Rust erosion.";else if(de&&M)try{if(d==="gpu-erosion"||e.relief==="volcano"||e.relief==="caldera"||e.relief==="plateau"||e.relief==="canyon"){const L={nativeEnvironmentMs:0,profiles:[],control:i,onPhysicalPlan:_},E=await U(await si(M.context,e,L,r));i&&await i.before("retain"),_e=L.nativeEnvironmentMs,me=L.profiles,Ue=performance.now()-w-_e,O=ke.with_source(y,e.width,e.relief,e.erosion,e.motifSize,b,E,p),i&&await i.after("retain",E),qe="gpu-erosion-f32"}else{const L=await ti(M.context,e,r);ze=performance.now()-w;const E=performance.now();r?.("CPU · eroding the GPU-generated noise…",{stage:"terrain-generation"}),O=ke.with_generation_noise(e.seed,e.width,e.relief,e.erosion,e.motifSize,b,L.coarse,L.fine,p),fe=performance.now()-E,qe=d==="gpu-all"?"gpu-noise-all-f32":"gpu-noise-f32"}}catch(L){if(i||e.procedural)throw L;Le=`GPU generation unavailable: ${L instanceof Error?L.message:String(L)}`}if(!O&&!W&&(r?.(e.relief==="cavern"?"CPU · generating caverns…":"CPU · generating terrain and erosion…",{stage:"terrain-generation",detail:`Rust/WASM · ${c.n}² physical source at ${c.spacing.toFixed(2)} m`}),O=ke.at_resolution(e.seed,e.width,e.relief,e.erosion,e.motifSize,b,p,c.n),J&&(Le=J)),!g&&!K&&e.sketch&&e.relief!=="cavern"){const L=bt(e.sketch),E=await Gt(),ae=Sr(L,E,c.n);W?await W.editSurface(ae):O.set_edited_surface(ae),Le="Edited sketch + procedural detail and Rust erosion."}const I=Sn(e),X=kn(e),oe=ie(e,"posterior")&&I.mode!=="none"||ie(e,"wind")&&X.iterations>0&&X.transport>0;if(!re&&e.procedural&&(oe||!k&&ie(e,"phasor",!1))&&!["gpu-erosion-f32","compact-gpu-f32"].includes(qe)&&!K&&!g&&!x&&!e.zones){Zn(O,h,m,R);const L=O.physical_height_field(),E=await U(L,!k,h!==0);O.free(),O=ke.with_surface(y,e.width,E),lt=!0}(e.modification||e.harbourApron)&&(K||g)&&(xt=await bn()),Pe=performance.now()-w,ft=we}else if(r?.("Reusing the previously generated terrain",{stage:"terrain-generation"}),je&&Object.assign(c,je),i?.cached&&e.procedural&&["hills","valley","mountains","mixed","high-mountains","canyon"].includes(e.relief))for(const w of["grids",...ln(e),"phasor","posterior","wind"])await i.cached(w);const ye=JSON.stringify([we,y,h,m,R,an(e).get("coasts"),qe,s?.server,e.sketch&&[e.sketch.resolution,e.sketch.processing,Qt(e.sketch.heights)],e.zones&&[e.zones.resolution,Qt(e.zones.weights)]]),Be=!!(e.procedural||K||g)&&!lt&&!(x&&!re),ge=Be&&h?Pt.get("coasts",ye):void 0;!ge&&i&&await i.before("coasts");const Ce=!K&&!g&&!lt&&!G?.error&&!J&&!e.zones&&!e.sketch&&h!==0&&d!=="cpu"&&f!=="wasm",Ae=JSON.stringify([y,h,h?m:"island",R,h?Ce:!1,e.procedural?.coastIterations,e.procedural?.coastIncision,e.procedural?.coastThermal,e.procedural?.coastDiffusion,e.erosionTuning]);let Fe=0;if(xt&&ot&&ot!==we+"|"+Ae){if(se?.dispose(),se=void 0,et=void 0,W){const w=W;W=await ut.build(s,{kind:"surface",seed:y,width:e.width},xt,new Float64Array(st.length).fill(NaN)),w.free()}else O?.free(),O=ke.with_surface(y,e.width,xt);tt="",ot="",yt=void 0,Ft=void 0,Xt=""}if(x&&!re||lt)tt=Ae,Qe=lt&&h?"cpu":void 0,wt=void 0;else if(tt!==Ae){se?.dispose(),se=void 0,et=void 0,Qe=void 0,wt=void 0;const w=performance.now();r?.("Shaping coastlines and islands…",{stage:"terrain-coast"});const b=e.procedural,$={...e.erosionTuning,...b?.erosionTuning},I=h?Float64Array.from(st,X=>b&&X==="surfaceIterations"?b.coastIterations??(k?2:12):X==="surfaceIncision"?($[X]??1)*(b?.coastIncision??1):X==="surfaceThermal"?($[X]??1)*(b?.coastThermal??1):X==="surfaceDiffusion"?($[X]??1)*(b?.coastDiffusion??1):$[X]??NaN):void 0;if(W?(await W.coast(h,m,ge?void 0:I,ge,R),h&&(Qe="native")):ge&&(Qn(O,h,m,R),O.set_coast_surface(ge),Qe="cpu"),!W&&!ge&&Ce&&M){let X;try{const oe=await V;if(!oe||M.context.lost)throw new Error(j??"WebGPU unavailable");Qn(O,h,m,R),X=new ni(M.context,oe.pipeline,f,O);const L=X.prepareCoastField(e),E=await oa(M.context,e,L,O.coast_erosion_parameters(),r);O.set_coast_surface(E),Qe="gpu-f32"}catch(oe){wt=`GPU coast unavailable: ${oe instanceof Error?oe.message:String(oe)}`}finally{X?.dispose()}}if(!W&&!Qe){I&&Ot(I);try{Zn(O,h,m,R)}finally{I&&Ot(Float64Array.from(st,X=>$[X]??NaN))}h&&(Qe="cpu"),Ce&&!M&&(wt="WebGPU unavailable")}tt=Ae,Fe=h?performance.now()-w:0,Pe+=Fe}const Ge=h&&Be&&(!ge&&c.n<=1024||i&&i.previews!==!1&&!(ge&&i.cached))?await bn():void 0;if(Ge&&!ge&&c.n<=1024&&Pt.put("coasts",ye,Ge),ge&&i?.cached?await i.cached("coasts",i.previews===!1?void 0:ge):i&&await i.after("coasts",i.previews===!1?void 0:Ge),(e.modification||e.harbourApron)&&ot!==we+"|"+Ae){const w=Ie().source_resolution(),b=g==="surface"&&!h?Zt(bt(e.sketch,!1),w):await Gt(),$=e.harbourApron?_r(b,w,e.width,e.harbourApron):b;if(Ft={n:w,height:$.slice()},yt=e.modification?Mr($,w,e.modification):$,se?.dispose(),se=void 0,et=void 0,W){const I=W;W=await ut.build(s,{kind:"surface",seed:y,width:e.width},yt,new Float64Array(st.length).fill(NaN)),I.free()}else O?.free(),O=ke.with_surface(y,e.width,yt);ot=we+"|"+Ae}e.underdark&&Xt!==we+"|"+Ae+"|"+ot&&(r?.("Underdark · carving caverns and tunnels…",{stage:"terrain-generation"}),se?.dispose(),se=void 0,et=void 0,W?await W.carveUnderdark(e.seed,ve):O.carve_underdark(e.seed,ve.tunnels,ve.caverns,ve.lakes),Xt=we+"|"+Ae+"|"+ot);let Ee;const pe=async(w,b,$)=>((Ee?.delta!==w||Ee.m!==b||Ee.n!==$)&&(Ee={delta:w,m:b,n:$,out:await Br(w,b,$,s)}),Ee.out);async function it(w){je?Object.assign(c,je):c.erosionSpacing??=Ie().erosion_spacing(),w.definition=c,i&&await i.after("sampling",w.height),i&&await i.before("hydrology");const b=ie(e,"hydrology")?e.hydrology:void 0;w.neural=It,l==="overview"&&!K&&e.relief!=="cavern"&&(w.erosionDefaults=Array.from(Cr(e.relief,e.width,e.motifSize,e.mountainMix)));const $=!!b?.enabled&&e.relief!=="cavern",I=b?.engine!=="rust",X=b?.erosionEnabled!==!1,oe=X&&b?.showErosion!==!1,L=X?b?.condMode:"none",E=I&&b&&!tn(b)?[b.lakeAbundance,b.lakeArea,b.lakeDepth,b.lakeCoverage,b.maxLakeArea]:[0,0,0,0,0],ae=b&&{mode:b.condMode,strength:b.condStrength,maxDepth:b.condDepth,maxLength:b.condLength,banks:b.condBanks,lakes:E[0],lakeArea:E[1],lakeDepth:E[2],lakeCoverage:E[3],maxLakeArea:E[4],...e.climateZone==="wetland"?{undulation:2}:{}};if(n&&b&&$&&l==="overview"&&u==="gl"){const Y=Kn(I?b.vectorResolution:b.resolution,c.n),D=JSON.stringify([ft,tt,Y,L,L==="none"?0:[b.condStrength,b.condDepth,b.condBanks,b.condLength,E]]);if(!ee||ee.key!==D||I&&!Je){const Z=Rn(w);n({...w,height:w.height.slice(),normalX:w.normalX.slice(),normalY:w.normalY.slice(),normalZ:w.normalZ.slice(),caveMask:w.caveMask.slice(),neural:It&&{...It,land:Z.land},field:await ht(w,!1,I),relief:Z,generationMs:performance.now()-F})}}if(b&&$){const Y=Kn(I?b.vectorResolution:b.resolution,c.n),D=JSON.stringify([ft,tt,Y,L,L==="none"?0:[b.condStrength,b.condDepth,b.condBanks,b.condLength,E]]),Z=$t(e),q={riverArea:b.density>0?va(b,e.width)/Math.max(1,b.density)**2:1e9,density:Math.min(1,b.density),noLakes:tn(b),headwaters:b.headwaters!==!1?1:0,minRiverLength:b.minRiverLength,lakeDepth:b.lakeDepth,lakeArea:b.lakeArea,riverMode:b.riverMode,flatSlope:b.flatSlope,sinuosity:b.sinuosity,widthScale:b.vectorWidth,balance:b.balance,braiding:b.braiding,anabranching:b.anabranching,terrainInfluence:b.terrainInfluence,avulsions:b.avulsions,confluence:b.confluence,deltas:b.deltas,...e.climateZone==="wetland"?{oxbows:.35}:{}},ne=JSON.stringify([D,q,Z.temperature,Z.precipitation,$e(e.generalSeed??e.seed,"water-hydrology")]);if(!ee||ee.key!==D){ee=void 0,Je=void 0,He?.dispose(),He=void 0,Ne=void 0,St="",_t="";let le;if(w.x===0&&w.y===0&&w.width===e.width&&w.resolution===Y)le=w.height.slice();else if(se&&!se.lost)le=(await se.sample({x:0,y:0,extent:e.width,resolution:Y},e,O.min_height,O.max_height)).height;else{const Q=W?await W.sampleRegion(0,0,e.width,Y):O.sample_region(0,0,e.width,Y);try{le=Q.height}finally{Q.free()}}if(L==="none")ee={key:D,n:Y,height:le,m:0};else{r?.("Conditionnement du relief avant drainage…",{stage:"terrain-conditioning"});const Q=ae;if(I){const H=await Xn(le,Y,e.width,Q,q,Z,$e(e.generalSeed??e.seed,"water-hydrology"),s),{height:xe,delta:Xe,...ce}=H.conditioning;ee={key:D,n:Y,height:xe,source:le,delta:Xe,m:Y,stats:ce},Je={key:ne,water:H.water}}else{const H=await Jn(le,Y,e.width,Q,{stats:!1,drainage:!1},s),{height:xe,delta:Xe,hydrology:ce,...De}=H;ee={key:D,n:Y,height:xe,source:le,delta:Xe,m:Y,stats:{...De,census:!1},drainage:ce}}}}if(I){if(!Je||Je.key!==ne)if(r?.("Vector hydrology · water budget, lakes and streams…",{stage:"terrain-water"}),ee.source){const le=await Xn(ee.source,Y,e.width,ae,q,Z,$e(e.generalSeed??e.seed,"water-hydrology"),s),{height:Q,delta:H,...xe}=le.conditioning;Object.assign(ee,{height:Q,delta:H,stats:xe}),Je={key:ne,water:le.water}}else Je={key:ne,water:await Ar(ee.height,Y,e.width,q,Z,$e(e.generalSeed??e.seed,"water-hydrology"),ee.drainage,s)}}else{const le=JSON.stringify([D,z,$e(e.generalSeed??e.seed,"water-hydrology")]),Q={...b,showErosion:!0,erosionEnabled:X,...X?{}:{incision:0,depressionPolicy:"fill",maxBreachDepth:0,maxBreachLength:0}},H=`${le}|${JSON.stringify(Q)}`;if(K&&Mt?.key===H)w.hydrologyError=Mt.message;else try{(!He||St!==le)&&(r?.("Rust hydrology · preparing drainage…",{stage:"terrain-drainage"}),He?.dispose(),He=void 0,Ne=void 0,_t="",He=await On.create($e(e.generalSeed??e.seed,"water-hydrology"),e.width,Y,ee.height.slice(),z,h!==0||(g||K||e.sketch||e.zones?Ie().min_height<=0:!1)),St=le);const xe=$t(e),Xe=e.underdark||e.relief==="cavern"?0:e.width/Ie().source_resolution(),ce=JSON.stringify([Q,xe.temperature,xe.precipitation,Xe]);(!Ne||_t!==ce)&&(r?.("Rust hydrology · rivers, lakes and erosion…",{stage:"terrain-water"}),Ne=He.generate(Q,xe,Xe),_t=ce)}catch(xe){if(!K)throw xe;He?.dispose(),He=void 0,Ne=void 0,St="",Mt={key:H,message:xe instanceof Error?xe.message:String(xe)},w.hydrologyError=Mt.message}}}if(r?.("Application des lits fluviaux et des altitudes finales…",{stage:"terrain-carving"}),$&&oe&&ee?.delta&&!e.underdark&&await Er(w,ee.delta,ee.m,e.width,s),$&&oe&&!I&&Ne&&!w.hydrologyError){const Y=performance.now();Bi(w,Ne),w.hydrologySurfaceMs=performance.now()-Y}if(l==="overview"){const Y=Ie().source_resolution(),D=e.underdark?await Gt():yt?.slice()??(g==="surface"&&!h?Zt(bt(e.sketch,!1),Y):await Gt());if($&&oe&&ee?.delta&&!e.underdark){const Z=await pe(ee.delta,ee.m,Y);for(let q=0;q<D.length;q++)D[q]+=D[q]<=0?Math.min(0,Z[q]):Z[q]}$&&oe&&!I&&Ne&&!w.hydrologyError&&di({x:0,y:0,width:e.width,resolution:Y,height:D,minHeight:w.globalMinHeight,maxHeight:w.globalMaxHeight},Ne),w.physical={n:Y,height:D},Ft&&(w.modificationBase=Ft)}return e.refine&&u!=="gl"&&Rr(w,e.width/Ie().source_resolution(),Nr(e.seed),e.detailNoise),l==="overview"&&(u==="gl"||t.retainField)&&(r?.("Retaining the physical field and water network…",{stage:"terrain-retain"}),w.field=await ht(w,$,I)),l==="overview"&&$&&(I?w.water=Je?.water:Ne&&!w.hydrologyError&&(w.hydrology=Ne),ee?.delta&&ee.stats&&(w.conditioning={delta:ee.delta,n:ee.m,stats:ee.stats})),l==="overview"&&(w.relief=Rn(w)),w.neural&&w.relief&&(w.neural={...w.neural,land:w.relief.land}),w.generationMs=performance.now()-F,i&&await i.after("hydrology",w.height),w}async function ht(w,b,$){const I=Ie().sampling_parameters()[5],X=e.hydrology?.erosionEnabled!==!1&&e.hydrology?.showErosion!==!1;if((I===1||I===4)&&e.relief!=="cavern"){const Y=Ie().source_resolution(),D=await bn();if(b&&X&&ee?.delta&&!e.underdark){const le=await pe(ee.delta,ee.m,Y);for(let Q=0;Q<Y*Y;Q++)D[Q]+=D[Q]<=0?Math.min(0,le[Q]):le[Q]}const Z=b&&X&&!$&&!w.hydrologyError?Ne:void 0;Z&&di({x:0,y:0,width:e.width,resolution:Y,height:D,minHeight:w.globalMinHeight,maxHeight:w.globalMaxHeight},Z);const q=e.underdark?W?await W.physicalCaveField():O.physical_cave_field():void 0,ne=e.underdark?await vi():void 0;return{n:Y,data:D,exact:!Z,floor:I===1?.3:0,cave:q?.length?q:void 0,...ne?.length?{tunnels:ne}:{}}}const oe=Ie().source_resolution(),L=w.physical?.height.slice()??await Gt(),E=e.relief!=="cavern"&&!e.underdark?void 0:W?await W.physicalCaveField():O.physical_cave_field(),ae=e.underdark?await vi():void 0;return{n:oe,data:L,exact:!1,floor:0,cave:E?.length?E:void 0,...ae?.length?{tunnels:ae}:{}}}i&&await i.before("sampling",`Borne du moteur ${Ie().max_height.toFixed(2)} m · aperçu ${a.resolution}²`);let Ye,rt=0,Ke;if(f!=="wasm"&&C&&!W&&!e.underdark){r?.("Preparing WebGPU terrain sampling shaders…",{stage:"gpu-sampling-compile"});const w=performance.now();try{const b=await V;M&&b&&!M.context.lost&&((!se||et!==f||se.lost)&&(se?.dispose(),se=void 0,se=new ni(M.context,b.pipeline,f,O),et=f),rt=performance.now()-w,r?.(`GPU · sampling the terrain ${a.resolution} × ${a.resolution}…`,{stage:"terrain-sampling"}),Ke={...await se.sample(a,e,O.min_height,O.max_height),generationMs:performance.now()-F,prepareMs:Pe,gpuSetupMs:rt,generationBackend:qe,generationReason:Le,noiseMs:ze,erosionMs:fe,gpuSimulationMs:Ue,nativeEnvironmentMs:_e,erosionProfile:me,coastBackend:Qe,coastMs:Fe,coastReason:wt}),Ke||(Ye=j?`GPU indisponible : ${j}`:"WebGPU indisponible")}catch(b){Ye=`GPU indisponible : ${b instanceof Error?b.message:String(b)}`,se?.dispose(),se=void 0,et=void 0}}else W?Ye="Native Rust sampling on the local service.":f!=="wasm"&&(Ye="terrain currently sampled in WASM");if(Ke)return it(Ke);r?.(`${W?"Native Rust":"CPU"} · sampling the terrain ${a.resolution} × ${a.resolution}…`,{stage:"terrain-sampling"});const mt=performance.now(),Re=W?await W.sampleRegion(a.x,a.y,a.extent,a.resolution):O.sample_region(a.x,a.y,a.extent,a.resolution);try{return await it({x:Re.x,y:Re.y,width:Re.width,resolution:Re.resolution,minHeight:Re.min_height,maxHeight:Re.max_height,globalMinHeight:Ie().min_height,globalMaxHeight:Ie().max_height,motifSize:e.motifSize,height:Re.height,caveMask:Re.cave_mask,normalX:Re.normal_x,normalY:Re.normal_y,normalZ:Re.normal_z,generationMs:performance.now()-F,backend:W?"native":"wasm",backendReason:Ye,prepareMs:Pe,samplingMs:performance.now()-mt,gpuSetupMs:rt,generationBackend:qe,generationReason:Le,noiseMs:ze,erosionMs:fe,gpuSimulationMs:Ue,nativeEnvironmentMs:_e,erosionProfile:me,coastBackend:Qe,coastMs:Fe,coastReason:wt})}finally{Re.free()}}const Da=Object.freeze(Object.defineProperty({__proto__:null,CLIMATE_VALUES:Pi,COAST_DIRECTIONS:Aa,COMPUTE_MODES:Ca,DEFAULT_NEURAL_SERVER:Hi,DEFAULT_NEURAL_TUNING:qn,DEFAULT_PYTHON_SERVER:Di,ENVIRONMENT_RELIEFS:Ua,EROSION_SETTINGS:st,GEOLOGICAL_RELIEFS:qi,ISLAND_MODES:Ea,NEURAL_CLIMATES:Ba,NEURAL_EXTENT:Ta,NEURAL_RELIEFS:Na,NEURAL_RELIEF_DEFAULTS:$i,RELIEFS:za,TERRAIN_SOURCES:Ra,climateOf:$t,isNeuralSource:Ht,neuralServerForSource:ji,prewarmTerrainRuntime:Fa,releaseTerrainCheckpoints:La,reliefStatistics:Rn,sampleRustTerrain:Ga},Symbol.toStringTag,{value:"Module"}));export{Aa as C,qa as D,Na as N,qn as a,Ct as b,$t as c,Fi as d,Oe as e,Or as f,wa as g,zn as h,Ht as i,Qt as j,xa as k,Fn as l,Rn as m,Ha as n,ba as o,an as p,va as r,Ga as s,Da as t};
