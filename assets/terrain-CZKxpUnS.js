import{v as Ze,U as St,V as hr,W as _t,X as Mt,A as Cr,c as We,Y as ot,Z as _n,_ as Mn,$ as Pn,a0 as te,a1 as hi,a2 as Pt,s as zn,a3 as mi,a4 as gi,a5 as rt,p as br,a6 as vi,a7 as yi,a8 as wi,a9 as xi,aa as bi,ab as ki,ac as gt,ad as Or,ae as Jt,af as Si,ag as Cn,ah as _i,ai as Kt,aj as Mi,ak as Pi,al as Xt}from"./moatLine-8fWQLhNy.js";import{ap as Lt,ai as Un,aq as Jr,ar as be,as as Zt,L as zi,at as Ci,l as Ui,au as Ai,av as Fr,aw as Ei,ax as Ri}from"./i18n-B_Z63a-j.js";import{n as Yr,y as Ot,z as Ni,A as Qt,B as Bi,a as Ti,C as en,E as Li,F as Oi,G as Fi,s as Gi,H as Ii}from"./settlements-CnCjW6cf.js";import{C as An}from"./viewDepth-BNb7Yrqn.js";import{g as zr,l as Hi,w as qi}from"./terrainProgress-CMhZca45.js";/*! polygon-clipping 0.15.7
The MIT License (MIT)

Copyright (c) 2018 Mike Fogel <mike@fogel.ca> - covers everything not specially attributed to others below.

Copyright (c) 2016 Alexander Milevski <info@w8r.name> - covers all portions originally part of github:w8r/martinez, from which this project was forked on Febuary 2, 2018.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

*/class En{a=2166136261;b=2654435769;c=2246822507;d=3266489909;word(t,i){this.a=Math.imul(this.a^t,16777619),this.b=Math.imul(this.b^t^i,2246822507),this.c=Math.imul(this.c^(t>>>16|t<<16),3266489909),this.d=Math.imul(this.d^t^Math.imul(i,2654435769),668265261)}finish(t){this.word(t,2147483647);const i=n=>(n^=n>>>16,n=Math.imul(n,2246822507),n^=n>>>13,n=Math.imul(n,3266489909),((n^n>>>16)>>>0).toString(16).padStart(8,"0"));return`${t}:${[this.a,this.b,this.c,this.d].map(i).join("")}`}}function Di(r){const t=new En,i=new DataView(r.buffer,r.byteOffset,r.byteLength);let n=0;for(;n+4<=r.length;n+=4)t.word(i.getUint32(n,!0),n);let o=0;for(let a=0;n<r.length;n++,a+=8)o|=r[n]<<a;return r.length%4&&t.word(o,n),t.finish(r.length)}function tt(r){const t=new En,i=new DataView(new ArrayBuffer(8));for(let n=0;n<r.length;n++)i.setFloat64(0,r[n],!0),t.word(i.getUint32(0,!0),n*2),t.word(i.getUint32(4,!0),n*2+1);return t.finish(r.length)}function zt(r,t){if(r.length!==Ze(t).n**2)throw new Error("Phasor: source physique incompatible avec le pas de génération.");const[,i,n,o]=St(t);return Lt.phasor_field(r,t.width,i,o,n)}const Ct=["initialize","regional","regionalFinish","reconstruct","amplitude","ridged","surface","normalize"];function ut(r){const t=[...Ct];return t.splice(t.indexOf(r.procedural?.coastAfter??"initialize")+1,0,"coastCut"),t}function Ut(r){return JSON.stringify(r,(t,i)=>i&&typeof i=="object"&&!Array.isArray(i)&&!ArrayBuffer.isView(i)?Object.fromEntries(Object.keys(i).sort().map(n=>[n,i[n]])):i)}function st(r){const t=r.procedural??{},i={...r.erosionTuning,...t.erosionTuning},n=(...l)=>l.map(e=>i[e]??null),o=[r.climate,r.climateZone,r.climateValues],a={initialize:[r.seed,r.width,r.sampleSpacing,r.source,r.relief,r.environment,r.motifSize,r.mountainMix,r.erosion,Cr(r),Cr(r)?r.phasor?.quality??"balanced":null,t.regionalN,t.noiseScale,t.crest,t.biome&&o,r.generationCompute,r.compute,r.sketch&&[r.sketch.resolution,r.sketch.processing,tt(r.sketch.heights)],r.zones,r.source?.startsWith("neural")?[o,r.fidelity,r.neuralServer,r.neuralTuning,r.neuralFit,r.neuralSlopes,r.coarseModel,r.baseModel,r.decoderModel]:null],regional:[t.uplift,t.regionalThermal,t.regionalDiffusion,n("iterations","incision","incisionSlope","fill","carve","talus","thermal","diffusion")],regionalFinish:[t.regionalThermal,t.regionalDiffusion,n("finalCarve","thermal","talus","fill")],reconstruct:[t.reconstruction,n("warp")],amplitude:[],ridged:[n("detail")],surface:[t.surfaceN,n("talus","surfaceIterations","surfaceIncision","surfaceCarve","surfaceRouted","surfaceThermal","surfaceDiffusion")],normalize:[],phasor:[r.phasor,o],posterior:Mt(r),wind:_t(r),coastCut:[r.coastMask??0,r.islandMode??"island",hr(r),t.coastAfter??"initialize"],coasts:[r.coastMask??0,r.islandMode??"island",hr(r),t.surfaceN,t.coastIterations,t.coastIncision,t.coastThermal,t.coastDiffusion,n("surfaceIncision","surfaceThermal","surfaceDiffusion","surfaceCarve","talus")],sampling:[r.resolution,r.refine,r.detailNoise],hydrology:[r.hydrology,o]},s=new Map,c=[];if(r.generalSeed)for(const[l,e]of[["coastCut","relief-coast-cut"],["reconstruct","relief-reconstruct"],["ridged","relief-detail"],["phasor","relief-phasor"],["hydrology","water-hydrology"]]){const u=We(r.generalSeed,e);u!==r.seed&&(a[l]=[a[l],u])}for(const l of[...ut(r),"phasor","posterior","wind","coasts","sampling","hydrology"]){const e=ot(r,l);c.push([l,e,e?a[l]:null]),s.set(l,Ut(c))}return s.set("grids",Ut([r.seed,r.width,r.sampleSpacing,r.procedural?.regionalN,r.resolution])),s}class Ft{constructor(){this.fields=new Map}get(t,i){const n=this.fields.get(t);return n?.key===i?n.height.slice():void 0}put(t,i,n){this.fields.set(t,{key:i,height:n.slice()})}clear(){this.fields.clear()}}function rn(r,t,i,n){r.set_coast(t,i,JSON.stringify(n))}function tn(r,t,i,n){r.configure_coast(t,i,JSON.stringify(n))}function ji(r,t,i,n){r.cut_coast(t,i,JSON.stringify(n))}function $i(r,t,i,n,o,a,s,c,l,e,u,f){return r.cut_field(t,i,n,o,a,s,c,l,e,u,JSON.stringify(f))}let Ke;const vt=new Map;let At=Promise.resolve();const Et=new Ft;function lt(r=!1){const t=Ke;Ke=void 0,Et.clear(),r||t?.pipeline?.free(),t?.runtime&&(At=At.then(async()=>{await Yr(t.runtime,"/terrain/stage",JSON.stringify({session:t.session,command:"cancel"})).catch(()=>{})}))}Un(()=>lt(!0));async function Wi(r,t,i,n,o){t?.backend?.(i?"native":"cpu");const a=Ze(r),s=t?.previews!==!1&&a.n<=1024,c=Cr(r),l=Jr.erosion_at_resolution(r.seed,r.width,r.relief,r.erosion,r.motifSize,r.mountainMix,a.n),e=l.parameters();l.free();const{parameters:u,surface:f}=c?_n(e,r):{parameters:e,surface:e.slice(24,32)};Mn(u,f,r,c),Pn(f,r,a.n),c&&te(r,"ridged",!1)&&r.erosionTuning?.detail===void 0&&r.procedural?.erosionTuning?.detail===void 0&&(u[16]=e[16]);const d=(_,C=!0)=>Number(te(r,_,C)),y=Uint32Array.from([Number(c),d("regional"),d("regionalFinish"),d("amplitude"),d("ridged",!c),d("surface",!c||r.relief==="canyon"),d("normalize"),+(r.procedural?.regionalThermal!==!1),+(r.procedural?.regionalDiffusion!==!1),r.procedural?.reconstruction==="cubic"?1:r.procedural?.reconstruction==="bspline"?2:0,+(r.relief==="canyon")]);o?.(y[5]&&u[23]>0&&f[3]>0?f[1]:void 0,y[1]&&r.erosion>0?u[4]:void 0);const S=Ut([r.seed,r.width,a.n,u[2],i?.server??"wasm",!!n]);(a.n>1024||Ke?.root!==S)&&lt();const k=ut(r),z=st(r),b=k.map(_=>z.get(_));let p=0;for(;Ke&&p<b.length&&Ke.keys[p]===b[p];)p++;const g=async _=>{try{return await Yr(i,"/terrain/stage",JSON.stringify({session:Ke.session,..._}))}catch(C){throw["coast","restore","preview"].includes(_.command)&&C instanceof Error&&C.message.includes("Invalid terrain stage")?new Error("Le service Rust natif utilise un ancien pipeline. Redémarrez-le avec le binaire reconstruit pour utiliser les points de reprise et la découpe côtière déplaçable."):C}},h=r.generalSeed?Object.fromEntries([["initialize","relief-noise"],["coastCut","relief-coast-cut"],["reconstruct","relief-reconstruct"],["ridged","relief-detail"]].map(([_,C])=>[_,We(r.generalSeed,C)])):void 0,m={parameters:Array.from(u),surface:Array.from(f),flags:Array.from(y),stepSeeds:h??{}},R=async _=>{const C=await g(_),D=await C.json();if(h&&Object.values(h).some(Y=>Y!==r.seed)&&!D.stepSeeds)throw new Error("Redémarrez le service Rust natif reconstruit pour utiliser les variations indépendantes du relief.")};!Ke||p===0?(lt(),i&&!vt.has(i.server)&&vt.set(i.server,Ot()),Ke={root:S,keys:[],runtime:i,...i?{session:vt.get(i.server)}:{}},await t?.before("grids",`Rust ${i?"natif":"WASM"} · régional ${u[2]}² · surface ${f[0]}² · source ${a.n}² à ${a.spacing.toFixed(2)} m`),i?(await At,await R({command:"start",seed:r.seed,...m})):Ke.pipeline=new Lt(r.seed,u,f,y),await t?.after("grids")):t?.cached?await t.cached("grids"):(await t?.before("grids"),await t?.after("grids"));const U=Ke;i||U.pipeline.set_step_seeds(JSON.stringify(h??{}));let A;for(let _=0;_<k.length;_++){const C=k[_],D=_<p;if(!D&&_===p&&_>0&&(i?await R({command:"restore",checkpoint:_-1,...m}):U.pipeline.restore(_-1,u,f,y),U.keys.length=_),D){(s||_===k.length-1)&&(A=i?new Float32Array(await(await g({command:"preview",checkpoint:_})).arrayBuffer()):U.pipeline.checkpoint_height(_)),t?.cached?await t.cached(C,s?A:void 0):(await t?.before(C),await t?.after(C,s?A:void 0));continue}await t?.before(C);const Y=C==="coastCut"&&ot(r,"coastCut");if(i){const q=await(await g({command:C==="coastCut"?"coast":"advance",stage:Ct.indexOf(C),checkpoint:_,mask:Y?r.coastMask:0,mode:r.islandMode??"island",coastProfile:hr(r),preview:s||_===k.length-1})).arrayBuffer();q.byteLength&&(A=new Float32Array(q))}else{if(C==="initialize"&&n){const T=await n();U.pipeline.set_noise(T.coarse,T.fine)}C==="coastCut"?Y&&ji(U.pipeline,r.coastMask,r.islandMode??"island",hr(r)):U.pipeline.advance(Ct.indexOf(C)),U.pipeline.checkpoint(_),(s||_===k.length-1)&&(A=U.pipeline.height())}U.keys[_]=b[_],await t?.after(C,s?A:void 0)}const H=`${S}|${z.get("phasor")}`,M=a.n<=1024?Et.get("phasor",H):void 0;return M?(t?.cached?await t.cached("phasor",s?M:void 0):(await t?.before("phasor"),await t?.after("phasor",M)),M):(await t?.before("phasor"),te(r,"phasor",c)&&(A=zt(A,r)),a.n<=1024&&Et.put("phasor",H,A),await t?.after("phasor",s?A:void 0),A)}const Yi=`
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
}`,nn=new WeakMap;function Vi(r,t,i){if(!i.iterations||!i.transport)return r;const n=r.slice(),o=Math.sqrt(n.length),a=t/o,s=new Float32Array(n.length),c=i.azimuth*Math.PI/180,l=Math.cos(c),e=Math.sin(c),u=l>=0?1:-1,f=e>=0?1:-1,d=Math.abs(l)/(Math.abs(l)+Math.abs(e)),y=1-d;for(let S=0;S<i.iterations;S++){s.fill(0);for(let k=1;k<o-1;k++)for(let z=1;z<o-1;z++){const b=k*o+z;if(n[b]<=.3)continue;const p=((n[b+1]-n[b-1])*l+(n[b+o]-n[b-o])*e)/(2*a),g=.75+.25*Math.sin((z*l+k*e)*a/64+n[b]*.03);s[b]=Math.min(Math.max(0,n[b]-.3),i.transport*Math.max(.1,Math.min(1,.55+2*p))*g)}for(let k=0;k<o;k++)for(let z=0;z<o;z++){const b=k*o+z,p=k*o+Math.max(0,Math.min(o-1,z-u)),g=Math.max(0,Math.min(o-1,k-f))*o+z;n[b]=n[b]-s[b]+(p!==b?s[p]*d:0)+(g!==b?s[g]*y:0)}}return n}async function Ji(r,t,i,n){if(!n.iterations||!n.transport)return t;const o=r.device,a=Math.sqrt(t.length);let s=nn.get(o);s||(s=(async()=>{const d=o.createShaderModule({code:Yi}),S=(await d.getCompilationInfo()).messages.filter(g=>g.type==="error");if(S.length)throw new Error(S.map(g=>`${g.lineNum}: ${g.message}`).join(`
`));const k=o.createBindGroupLayout({entries:[{binding:0,visibility:GPUShaderStage.COMPUTE,buffer:{type:"storage"}},{binding:1,visibility:GPUShaderStage.COMPUTE,buffer:{type:"storage"}},{binding:2,visibility:GPUShaderStage.COMPUTE,buffer:{type:"uniform"}}]}),z=o.createPipelineLayout({bindGroupLayouts:[k]}),[b,p]=await Promise.all(["entrain","deposit"].map(g=>o.createComputePipelineAsync({layout:z,compute:{module:d,entryPoint:g}})));return{layout:k,a:b,b:p}})(),nn.set(o,s));const{layout:c,a:l,b:e}=await s,u=[],f=(d,y)=>{const S=o.createBuffer({size:d,usage:y});return u.push(S),S};try{const d=f(t.byteLength,GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST|GPUBufferUsage.COPY_SRC),y=f(t.byteLength,GPUBufferUsage.STORAGE),S=f(48,GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST),k=f(t.byteLength,GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST);o.queue.writeBuffer(d,0,t);const z=new ArrayBuffer(48),b=new Float32Array(z);new Uint32Array(z)[0]=a;const p=n.azimuth*Math.PI/180;b[1]=i/a,b[2]=Math.cos(p),b[3]=Math.sin(p),b[4]=n.transport,o.queue.writeBuffer(S,0,z);const g=o.createBindGroup({layout:c,entries:[d,y,S].map((M,_)=>({binding:_,resource:{buffer:M}}))}),h=Math.ceil(t.length/256),m=Math.ceil(h/o.limits.maxComputeWorkgroupsPerDimension),R=Math.ceil(h/m),U=o.createCommandEncoder(),A=U.beginComputePass();A.setBindGroup(0,g);for(let M=0;M<n.iterations;M++)A.setPipeline(l),A.dispatchWorkgroups(R,m),A.setPipeline(e),A.dispatchWorkgroups(R,m);A.end(),U.copyBufferToBuffer(d,0,k,0,t.byteLength),o.queue.submit([U.finish()]),await k.mapAsync(GPUMapMode.READ);const H=new Float32Array(k.getMappedRange()).slice();return k.unmap(),H}finally{u.forEach(d=>d.destroy())}}const Ki=`// FP32 sampling of the retained Rust erosion field.\r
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
`,Gt=`// Shared FP32 simplex and FBM kernels.\r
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
`,Xi=`// Same noise octaves and physical wavelengths as erosion::mountain.\r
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
`,Rn=`// Seeded finite volcanic geometry. Shared by generation and camera sampling.\r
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
  let warp=g.z+0.45*fbm(vec2<f32>(cos(g.z)*1.3+c.x,sin(g.z)*1.3),0u,2u,0.5,0.0);\r
  let gate=smooth01((fbm(vec2<f32>(cos(g.z)*2.6-c.x,sin(g.z)*2.6+g.x*1.4),1u,2u,0.5,0.0)+0.15)/0.45);\r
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
`,Zi=`// The dedicated third simplex stream matches Rust's shore-noise fork.\r
// Sixteen header vec4s (profile, smoothing and natural slope, cliff and shore cut, character, six bumps, then the\r
// relief fit: shift/median/inverse spread/drowning and band/shelf/sea count/field n), then\r
// the sea capsules, two vec4s each (endpoints; radii), then the optional row-major n*n\r
// sea field padded to a vec4, then each land capsule is three vec4s:\r
// endpoints; radii/scale/phase; islet height/center/apron. Same layout as Rust \`Coast\`.\r
@group(0) @binding(6) var<storage, read> coast: array<vec4<f32>>;\r
fn coastFieldValue(base:u32,k:u32)->f32 {\r
  return coast[base+k/4u][k%4u];\r
}\r
// Cell-centred bilinear sea distance, with constant extension beyond the grid.\r
fn coastSeaField(point:vec2<f32>,n:u32,base:u32)->f32 {\r
  let f=clamp(point*f32(n)-vec2<f32>(0.5),vec2<f32>(0.0),vec2<f32>(f32(n-1u)));\r
  let i0=vec2<u32>(floor(f));let i1=min(i0+vec2<u32>(1u),vec2<u32>(n-1u));\r
  let t=f-vec2<f32>(i0);\r
  let north=mix(coastFieldValue(base,i0.y*n+i0.x),coastFieldValue(base,i0.y*n+i1.x),t.x);\r
  let south=mix(coastFieldValue(base,i1.y*n+i0.x),coastFieldValue(base,i1.y*n+i1.x),t.x);\r
  return mix(north,south,t.y);\r
}\r
// The same C2 width field as Rust smoothing_width, from the shore-noise permutation.\r
fn coastSplineWeights(t:f32)->vec4<f32> {\r
  let t2=t*t;let t3=t2*t;\r
  return vec4<f32>((1.0-t)*(1.0-t)*(1.0-t),3.0*t3-6.0*t2+4.0,-3.0*t3+3.0*t2+3.0*t+1.0,t3)/6.0;\r
}\r
fn coastWidthWave(xy:vec2<f32>)->f32 {\r
  let point=xy/1200.0;let cell=vec2<i32>(floor(point));let f=fract(point);\r
  let wx=coastSplineWeights(f.x);let wy=coastSplineWeights(f.y);var wave=0.0;\r
  for(var j=0u;j<4u;j++){for(var i=0u;i<4u;i++){\r
    let cx=u32((cell.x+i32(i)-1)&255);let cy=u32((cell.y+i32(j)-1)&255);\r
    let value=f32(perm[1024u+cx+perm[1024u+cy]])/127.5-1.0;\r
    wave+=wx[i]*wy[j]*value;\r
  }}\r
  return tanh(2.0*wave);\r
}\r
// As Rust \`relief_rank\`, \`rise\` and \`cliff\`.\r
fn coastRank(height:f32)->f32 {let fit=coast[14];return tanh(clamp((height-fit.y)*fit.z,-9.0,9.0));}\r
fn coastRise(x:f32,toe:f32)->f32 {let t=clamp(x,0.0,1.0);return t*t*(3.0-2.0*t)+toe*t*(1.0-t)*(1.0-t);}\r
fn coastCliff(gentle:f32,islet:f32,width:f32)->f32 {\r
  var limit=min(coast[2].x,width*0.004);\r
  if(islet>0.0){limit=min(limit,islet*0.04);}\r
  return limit*smooth01((0.28-gentle)/0.2);\r
}\r
// As Rust \`capsule_distance\`, \`outline\`, \`islet_height\`, \`sea_slope\` and \`cut_depth\`.\r
fn coastCapsule(uv:vec2<f32>,at:u32)->f32 {\r
  let ends=coast[at];let radii=coast[at+1u].xy;let delta=ends.zw-ends.xy;\r
  let t=clamp(dot(uv-ends.xy,delta)/max(dot(delta,delta),1e-12),0.0,1.0);\r
  return mix(radii.x,radii.y,t)-length(uv-ends.xy-t*delta);\r
}\r
fn coastOutline(uv:vec2<f32>,s:f32,phase:f32,footprint:f32)->f32 {\r
  return s*(0.14*fbm(uv/(s*1.1)+vec2<f32>(phase,-phase),2u,7u,0.56,footprint/(s*1.1))\r
    +0.025*fbm(uv/(s*0.13)+vec2<f32>(-phase,phase),2u,4u,0.55,footprint/(s*0.13)));\r
}\r
fn coastIsletHeight(uv:vec2<f32>,at:u32)->f32 {\r
  let shape=coast[at+1u];let geology=coast[at+2u];\r
  if(geology.w<=1.0){return geology.x;}\r
  // A few meters, no tiny-islet or rocky relief.\r
  let size=smooth01((shape.z/3.0-0.009)/0.016);\r
  let radial=length(uv-geology.yz)/(shape.z*0.6);\r
  return geology.x+8.0*(0.75+0.25*cos(shape.w))*size*(1.0-smooth01(radial));\r
}\r
fn coastSeaSlope(scale:f32,apron:f32,height:f32,width:f32)->f32 {\r
  let config=coast[0];\r
  let ramp=max(min(max(config.z*p.values[0].x/width,height/(width*0.45)),scale*0.18),config.w/width);\r
  return 4.0*ramp*apron*coast[15].y;\r
}\r
fn coastCutDepth(uv:vec2<f32>,gentle:f32,footprint:f32)->f32 {\r
  return coast[2].y*(1.15-gentle)*fbm(uv/0.012+vec2<f32>(31.7,-8.3),2u,4u,0.6,footprint/0.012);\r
}\r
fn coastalHeight(xy:vec2<f32>, terrainHeight:f32)->f32 {\r
  let config=coast[0];let mask=u32(config.x);\r
  if(mask==0u){return terrainHeight;}\r
  // Same marine datum and smooth positive floor as Rust coastal plains.\r
  var height=terrainHeight;\r
  let datum=coast[1].w;\r
  if(datum>0.0){let relative=height-datum;height=0.3+0.5*(relative+sqrt(relative*relative+1.0));}\r
  let spans=coast[2].zw;let frameScale=min(spans.x,spans.y);\r
  let grid=xy/p.values[0].x;\r
  let uv=select(vec2<f32>(0.5)+(grid-vec2<f32>(0.5))/spans,grid,spans==vec2<f32>(1.0));\r
  let footprint=p.values[2].w/p.values[0].x/frameScale;\r
  let seaCount=u32(coast[15].z);let fieldN=u32(coast[15].w);\r
  let fieldBase=16u+2u*seaCount;\r
  var distance=-2.0;var scale=0.2;var isletHeight=0.0;var apron=1.0;\r
  if(mask!=255u){\r
    let character=coast[6];let fine=coast[7];\r
    let warped=uv+character.x*vec2<f32>(fbm(uv/character.y+vec2<f32>(5.2,1.3),2u,3u,0.5,footprint/character.y),\r
      fbm(uv/character.y+vec2<f32>(-7.7,9.1),2u,3u,0.5,footprint/character.y));\r
    // Union of the traced field and edge-sea capsules, positive in the sea.\r
    var sea=-10.0;\r
    if(fieldN>0u){\r
      sea=coastSeaField(warped,fieldN,fieldBase);\r
    }\r
    for(var k=0u;k<seaCount;k++){\r
      let ends=coast[16u+k*2u];let radii=coast[17u+k*2u];let delta=ends.zw-ends.xy;\r
      let t=clamp(dot(warped-ends.xy,delta)/max(dot(delta,delta),1e-12),0.0,1.0);\r
      sea=max(sea,mix(radii.x,radii.y,t)-length(warped-ends.xy-t*delta));\r
    }\r
    distance=-sea\r
      +character.z*fbm(uv/character.w,2u,7u,0.56,footprint/character.w)\r
      +fine.x*fbm(uv/fine.y,2u,5u,0.55,footprint/fine.y);\r
  }\r
  let mainland=distance;\r
  var cachedPhase=-1.0;var detail=0.0;\r
  let land=fieldBase+(fieldN*fieldN+3u)/4u;\r
  for(var i=0u;i<u32(config.y);i++){\r
    let at=land+i*3u;let shape=coast[at+1u];let s=shape.z;let base=coastCapsule(uv,at);\r
    if(base+s*0.165<=distance){continue;}\r
    if(shape.w!=cachedPhase){detail=coastOutline(uv,s,shape.w,footprint);cachedPhase=shape.w;}\r
    if(base+detail>distance){distance=base+detail;scale=s;apron=coast[at+2u].w;isletHeight=coastIsletHeight(uv,at);}\r
  }\r
  // Stretches of coast, as Rust \`gentleness\`.\r
  let gentle=smooth01(fbm(uv/0.21+vec2<f32>(11.7,-4.2),2u,3u,0.5,0.0)+0.5);\r
  // Seeded bays and headlands, as in Rust; islets keep their own outline.\r
  let fit=coast[14];var shift=fit.x;\r
  for(var k=0u;k<min(u32(coast[7].z),6u);k++){\r
    let bump=coast[8u+k];let d2=dot(uv-bump.xy,uv-bump.xy)/(bump.z*bump.z);\r
    if(d2<1.0){shift+=bump.w*(1.0-d2)*(1.0-d2);}\r
  }\r
  // Fitted shift and relief drowning, as Rust \`Coast::distance\`.\r
  let drowning=fit.w*coastRank(height);let drowningBand=coast[15].x;\r
  if(isletHeight==0.0){\r
    distance+=shift;\r
    distance+=drowning*smooth01(1.0-abs(distance)/drowningBand);\r
    // Fractal cut near the shoreline, as Rust \`shore_cut\`.\r
    let near=1.0-abs(distance)/0.03;\r
    if(near>0.0){distance+=smooth01(near)*coastCutDepth(uv,gentle,footprint);}\r
  }\r
  let width=p.values[0].x;\r
  let islet=isletHeight>0.0;\r
  if(distance<=0.0){\r
    // The shallowest that any shore makes this point, as Rust \`sea_place\`.\r
    let frame=width*frameScale;let spread=0.65+1.1*gentle;\r
    var place=-distance/(coastSeaSlope(scale,apron,select(height,isletHeight,islet),frame)*spread);\r
    var cut=0.0;var cutKnown=false;\r
    let raised=max(shift,0.0)+abs(fit.w)+abs(coast[2].y)*1.15*2.1;\r
    cachedPhase=-1.0;\r
    // Entry 0 is the mainland, then each landmass.\r
    for(var i=select(0u,1u,mask==255u);i<=u32(config.y);i++){\r
      var d=mainland;var slope=0.0;var isle=0.0;\r
      if(i==0u){slope=coastSeaSlope(0.2,1.0,height,frame)*spread;}\r
      else{\r
        let at=land+(i-1u)*3u;let shape=coast[at+1u];let s=shape.z;\r
        d=coastCapsule(uv,at);isle=coastIsletHeight(uv,at);\r
        slope=coastSeaSlope(s,coast[at+2u].w,select(height,isle,isle>0.0),frame)*spread;\r
        if(-(d+s*0.165+select(raised,0.0,isle>0.0))>=place*slope){continue;}\r
        if(shape.w!=cachedPhase){detail=coastOutline(uv,s,shape.w,footprint);cachedPhase=shape.w;}\r
        d+=detail;\r
      }\r
      if(isle<=0.0){\r
        d+=shift;\r
        d+=drowning*smooth01(1.0-abs(d)/drowningBand);\r
        let near=1.0-abs(d)/0.03;\r
        if(near>0.0){\r
          if(!cutKnown){cut=coastCutDepth(uv,gentle,footprint);cutKnown=true;}\r
          d+=smooth01(near)*cut;\r
        }\r
      }\r
      place=min(place,max(-d/slope,0.02));\r
    }\r
    return -config.w*coastRise(place,0.5);\r
  }\r
  distance*=frameScale;scale*=frameScale;\r
  if(islet){height=isletHeight;}\r
  // Smooth low-frequency stretches of variable width, matching Rust smoothing_width.\r
  let metres=distance*width;let profile=coast[1];\r
  let isletSize=select(0.0,scale*width,islet);\r
  let cliff=coastCliff(gentle,isletSize,width);\r
  var band=profile.x;\r
  if(profile.y>0.0){band*=1.0+profile.y*coastWidthWave(xy);}\r
  band=min(band,width*0.12)*(1.0-0.85*smooth01(cliff/20.0));\r
  var ground=height;\r
  if(band>0.0){ground*=coastRise(metres/band,0.3);}\r
  if(ground<=0.0){return ground;}\r
  // Natural height limit behind the shore, as Rust \`ceiling\`.\r
  var rank=0.0;\r
  if(!islet){rank=coastRank(height);}\r
  let steep=1.0-gentle;\r
  let tilt=clamp(sqrt(250.0/max(profile.x,40.0)),0.5,1.6);\r
  let slope=profile.z*(0.65+0.7*steep)*tilt*(1.0+0.35*rank)/sqrt(apron);\r
  let beach=0.25+0.75*steep;\r
  // Rust shore_run: ease the mainland slope and release, leaving the cliff at the waterline.\r
  let mainland=!islet&&coast[0].x!=255.0;\r
  var run=metres;\r
  if(mainland&&band>0.0){let d=min(metres,band);run-=0.9*d*(1.0-0.5*d/band);}\r
  let ease=beach+(1.0-beach)*run/(run+min(width*0.012,120.0));\r
  var limit=cliff*smooth01(metres/(1.0+0.6*cliff))+slope*run*ease;\r
  // Mainland release, as Rust \`release\`: a parabola continued at its slope once the ceiling rises at SHORE_TALUS (0.55).\r
  if(mainland){let radius=130.0*clamp(1500.0/max(scale*width,1.0),1.0,6.0);let cap=max(0.55-slope,0.0);let knee=radius*cap;limit+=select(cap*(run-0.5*knee),run*run/(2.0*radius),run<knee);}\r
  let low=min(ground,limit);let ratio=low/max(ground,limit);let square=ratio*ratio;\r
  return low/sqrt(sqrt(1.0+square*square));\r
}\r
`;let yt;const Qi=["flat","hills","mountains","mixed","high-mountains","valley","volcano","caldera","plateau","canyon"];async function ft(){return yt??=(async()=>{const r=await navigator.gpu?.requestAdapter({powerPreference:"high-performance"});if(!r)return;const{maxBufferSize:t,maxStorageBufferBindingSize:i}=r.limits,n=await r.requestDevice({requiredFeatures:r.features.has("timestamp-query")?["timestamp-query"]:[],requiredLimits:{maxBufferSize:t,maxStorageBufferBindingSize:i}}),o={device:n,pipelines:new Map,lost:!1};return n.lost.then(()=>{o.lost=!0,yt=void 0}),o})().catch(()=>{}),yt}async function Nn(r,t){if(r==="wasm")return;const i=await ft();if(!i||i.lost)return;const n=t==="flat"?0:t==="valley"?2:t==="volcano"||t==="caldera"||t==="plateau"?3:1,o=`${r}:${n}`;let a=i.pipelines.get(o);return a||(a=(async()=>{const s=Ki.replace("// NOISE_KERNEL",Gt).replace("// VOLCANIC_KERNEL",Rn).replace("// COAST_KERNEL",Zi),c=i.device.createShaderModule({code:s});return i.device.createComputePipelineAsync({layout:"auto",compute:{module:c,entryPoint:"main",constants:{FAMILY:n}}})})(),a.catch(()=>{}),i.pipelines.set(o,a)),{context:i,pipeline:a}}const ea=["hills","mountains","mixed","high-mountains","valley","volcano","caldera","plateau","canyon"];async function an(r,t,i){const n=r.device,o=Ze(t).n,a=n.createBindGroupLayout({entries:[{binding:0,visibility:GPUShaderStage.COMPUTE,buffer:{type:"uniform"}},{binding:1,visibility:GPUShaderStage.COMPUTE,buffer:{type:"read-only-storage"}},{binding:2,visibility:GPUShaderStage.COMPUTE,buffer:{type:"read-only-storage"}},{binding:3,visibility:GPUShaderStage.COMPUTE,buffer:{type:"storage"}}]}),s=t.generationCompute==="gpu-all"?["coarse","fine"]:["fine"],c=s.map(u=>{const f=`generation:${u}`;let d=r.pipelines.get(f);if(!d){const y=n.createShaderModule({code:Xi.replace("// NOISE_KERNEL",Gt)});d=n.createComputePipelineAsync({layout:n.createPipelineLayout({bindGroupLayouts:[a]}),compute:{module:y,entryPoint:u}}),r.pipelines.set(f,d)}return d}),l=Jr.generation_at_resolution(t.seed,t.width,t.relief,t.motifSize,o),e=[];try{const u=l.parameters();t.procedural?.regionalN&&(u[2]=t.procedural.regionalN,u[4]=t.width*1.44/u[2]),u[6]*=t.procedural?.noiseScale??1;const f=(p,g)=>{const h=n.createBuffer({size:p.byteLength,usage:g|GPUBufferUsage.COPY_DST});return e.push(h),n.queue.writeBuffer(h,0,p),h},d=[f(u,GPUBufferUsage.UNIFORM),f(l.permutations(),GPUBufferUsage.STORAGE),f(l.gradients(),GPUBufferUsage.STORAGE)];i?.("GPU · compilation des shaders de bruit…",{stage:"gpu-noise-compile"});const y=await zr(Promise.all(c));i?.("GPU · calcul des bruits du relief…",{stage:"gpu-noise"});const k=s.map(p=>p==="coarse"?u[2]:u[1]).map((p,g)=>{const h=p*p*16,m=n.createBuffer({size:h,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC}),R=n.createBuffer({size:h,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST});e.push(m,R);const U=n.createBindGroup({layout:y[g].getBindGroupLayout(0),entries:[...d,m].map((M,_)=>({binding:_,resource:{buffer:M}}))}),A=n.createCommandEncoder(),H=A.beginComputePass();return H.setPipeline(y[g]),H.setBindGroup(0,U),H.dispatchWorkgroups(Math.ceil(p/8),Math.ceil(p/8)),H.end(),A.copyBufferToBuffer(m,0,R,0,h),n.queue.submit([A.finish()]),R}),z=n.queue.onSubmittedWorkDone().then(()=>i?.("GPU · lecture des bruits calculés…",{stage:"gpu-readback"}),()=>{}),b=await Promise.all(k.map(async p=>{await p.mapAsync(GPUMapMode.READ);const g=new Float32Array(p.getMappedRange().slice(0));return p.unmap(),g}));return await z,{coarse:s.length===2?b[0]:new Float32Array,fine:b[b.length-1]}}finally{l.free(),e.forEach(u=>u.destroy())}}class on{constructor(t,i,n,o){this.state=t,this.pipeline=i,this.mode=n,this.buffers=[],this.capacity=0,this.parameters=o.sampling_parameters(),this.sourceN=o.source_resolution();let a=0;for(let e=this.sourceN;e>=1;e=Math.floor(e/2))a+=e*e;const s=this.parameters[5]===3?2:1;if(a*s*4>t.device.limits.maxStorageBufferBindingSize)throw new Error(`Champ physique ${this.sourceN}² trop grand pour l'échantillonnage GPU ; utilisez le calcul CPU.`);const c=o.sampling_field();this.hasField=c.length>0;const l=c.length?c:new Float32Array(1);if(l.byteLength>t.device.limits.maxStorageBufferBindingSize)throw new Error(`Champ physique ${this.sourceN}² trop grand pour l'échantillonnage GPU ; utilisez le calcul CPU.`);this.field=this.upload(l),this.perm=this.upload(o.sampling_permutations()),this.gradients=this.upload(o.sampling_gradients()),this.branches=this.upload(o.sampling_branches()),this.coast=this.upload(o.coast_parameters()),this.uniform=this.upload(new Float32Array(36),GPUBufferUsage.UNIFORM)}get lost(){return this.state.lost}upload(t,i=GPUBufferUsage.STORAGE){const n=this.state.device.createBuffer({size:Math.max(4,t.byteLength),usage:i|GPUBufferUsage.COPY_DST});return this.buffers.push(n),this.state.device.queue.writeBuffer(n,0,t),n}prepareCoastField(t){return this.dispatchField({x:0,y:0,extent:t.width,resolution:this.sourceN},t),this.output}dispatchField(t,i){const{x:n,y:o,extent:a,resolution:s}=t;if(![n,o,a,s].every(Number.isFinite)||n<0||o<0||a<=0||n+a>i.width+1e-4||o+a>i.width+1e-4||!Number.isInteger(s)||s<16||s>8192)throw new Error("Région d’échantillonnage invalide.");const c=this.state.device,l=a/s,e=Math.max(i.motifSize/65536,l*.5),u=this.parameters,f=Math.floor(Math.log2(this.sourceN)),d=Math.min(f,Math.log2(Math.max(1,l*(i.relief==="flat"&&u[5]!==4?2/i.motifSize:1/i.width)*this.sourceN))),y=new Float32Array([u[0],u[1],u[2],u[3],u[4],u[5],this.hasField?1:0,s,n,o,a,l,Math.floor(d),Math.min(f,Math.floor(d)+1),d-Math.floor(d),e,u[6],u[7],this.sourceN,f,...Array.from({length:16},(b,p)=>u[8+p]??0)]),S=s*s*16;S>this.capacity&&(this.output?.destroy(),this.capacity=S,this.output=c.createBuffer({size:S,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC}),this.group=c.createBindGroup({layout:this.pipeline.getBindGroupLayout(0),entries:[this.uniform,this.field,this.perm,this.gradients,this.output,this.branches,this.coast].map((b,p)=>({binding:p,resource:{buffer:b}}))})),c.queue.writeBuffer(this.uniform,0,y);const k=c.createCommandEncoder(),z=k.beginComputePass();z.setPipeline(this.pipeline),z.setBindGroup(0,this.group),z.dispatchWorkgroups(Math.ceil(s/8),Math.ceil(s/8)),z.end(),c.queue.submit([k.finish()])}async sample(t,i,n,o){const a=performance.now(),s=this.state.device,{x:c,y:l,extent:e,resolution:u}=t;this.dispatchField(t,i);const f=u*u*16,d=s.createCommandEncoder();(!this.readback||this.readback.size<f)&&(this.readback?.destroy(),this.readback=s.createBuffer({size:f,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ})),d.copyBufferToBuffer(this.output,0,this.readback,0,f),s.queue.submit([d.finish()]),await this.readback.mapAsync(GPUMapMode.READ,0,f);const y=this.readback.getMappedRange(0,f).slice(0);this.readback.unmap();const S=new Float32Array(y),k=new Float32Array(u*u),z=new Float32Array(u*u),b=new Float32Array(u*u),p=new Float32Array(u*u);let g=1/0,h=-1/0;for(let m=0;m<u*u;m++){const R=m*4;k[m]=S[R],z[m]=S[R+1],b[m]=S[R+2],p[m]=S[R+3],g=Math.min(g,k[m]),h=Math.max(h,k[m])}if(!Number.isFinite(g)||!Number.isFinite(h))throw new Error("Sortie GPU non finie.");return{x:c,y:l,width:e,resolution:u,minHeight:g,maxHeight:h,globalMinHeight:n,globalMaxHeight:o,motifSize:i.motifSize,height:k,normalX:z,normalY:b,normalZ:p,caveMask:new Uint8Array,generationMs:performance.now()-a,backend:this.mode,samplingMs:performance.now()-a}}dispose(){this.buffers.forEach(t=>t.destroy()),this.buffers=[],this.output?.destroy(),this.readback?.destroy()}}const ra=`// Positive cubic B-spline: no overshoot across coarse drainage steps.\r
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
`,ta=`// Inspector-only readout. It never modifies simulation heights or drainage.\r
@compute @workgroup_size(256)\r
fn generationPreview(@builtin(global_invocation_id) id:vec3<u32>,@builtin(num_workgroups) groups:vec3<u32>){\r
  let i=cellId(id,groups);let n=sourceSize();if(i>=n*n){return;}let mode=p.values[7].w;\r
  if(mode==1.0){outputHeight[i]=fine[i].x;}\r
  else if(mode==2.0){outputHeight[i]=fine[i].w;}\r
  // Show the calibrated height now, without changing fine.x read by detail's gradients.\r
  else if(mode==4.0){outputHeight[i]=max(.3,fine[i].x*p.values[3].x*(1.-.2*p.values[4].z)/control.p99);}\r
  else if(mode==5.0){outputHeight[i]=fine[i].x*p.values[3].x*(1.-.2*p.values[4].z)/control.p99;}\r
  else{let xy=(vec2<f32>(f32(i%n),f32(i/n))+.5)*p.values[2].w;outputHeight[i]=sample((xy-p.values[1].y)/p.values[1].x-.5,false);}\r
}\r
\r
@compute @workgroup_size(256)\r
fn generationPlainPack(@builtin(global_invocation_id) id:vec3<u32>,@builtin(num_workgroups) groups:vec3<u32>){let i=cellId(id,groups);if(i<sourceCount()){outputHeight[i]=fine[i].x;}}\r
\r
// Preserve the other simulation channels when applying an early coast.\r
@compute @workgroup_size(256)\r
fn generationRegionalRead(@builtin(global_invocation_id) id:vec3<u32>){if(id.x<count()){outputHeight[id.x]=nodes[id.x].h;}}\r
@compute @workgroup_size(256)\r
fn generationCut(@builtin(global_invocation_id) id:vec3<u32>,@builtin(num_workgroups) groups:vec3<u32>){\r
  let i=cellId(id,groups);let mode=p.values[7].w;\r
  if(mode==0.0){if(i<count()){nodes[i].h=outputHeight[i];}return;}\r
  if(i>=sourceCount()){return;}\r
  if(mode==4.0){fine[i].x=outputHeight[i]*control.p99/max(.0001,p.values[3].x*(1.-.2*p.values[4].z));}\r
  else if(mode==2.0){fine[i].w=outputHeight[i];}\r
  else{fine[i].x=outputHeight[i];}\r
}\r
@compute @workgroup_size(256)\r
fn generationPhasorPack(@builtin(global_invocation_id) id:vec3<u32>,@builtin(num_workgroups) groups:vec3<u32>){let i=cellId(id,groups);if(i>=sourceCount()){return;}if(openSeaSource(i)){outputHeight[i]=fine[i].x;}else{outputHeight[i]=compactPhasor(i);}}\r
\r
@compute @workgroup_size(1)\r
fn generationUnitScale(){control.p99=max(.0001,p.values[3].x*(1.0-.2*p.values[4].z));}\r
@compute @workgroup_size(256)\r
fn generationKeepDatum(@builtin(global_invocation_id) id:vec3<u32>,@builtin(num_workgroups) groups:vec3<u32>){let i=cellId(id,groups);if(i<sourceCount()){fine[i].x=max(.3,fine[i].w);}}\r
@compute @workgroup_size(256)\r
fn generationReconstruct(@builtin(global_invocation_id) id:vec3<u32>,@builtin(num_workgroups) groups:vec3<u32>){\r
 let i=cellId(id,groups);let n=sourceSize();if(i>=n*n){return;}let xy=(vec2<f32>(f32(i%n),f32(i/n))+.5)*p.values[2].w;\r
 let pos=(compactReconstructionPoint(xy)-p.values[1].y)/p.values[1].x-.5;\r
 var h=0.;if(p.values[7].w==1.0){h=compactRegional(pos);}else{h=sample(pos,false);}\r
 var r=.5;if(p.values[4].x>0. && !openSeaSource(i)){r=ridge(xy/p.values[2].y,u32(p.values[2].z));}\r
 let drainage=sample((xy-p.values[1].y)/p.values[1].x-.5,true);\r
 fine[i]=vec4<f32>(h,1.-.85*p.values[4].z*smooth01((drainage-4.)/max(12.,f32(count())*.001-4.)),r,0.);\r
}\r
`,na=`// Full FP32 regional erosion. Dispatches are global synchronization boundaries.\r
// values[12..14]: overridable settings (fill ×, sill carve, final carve, incision\r
// slope | thermal ×, warp ×, routed surface, surface carve); see GenerationNoisePlan.\r
struct Params { values: array<vec4<f32>, 14> }\r
struct Node {\r
  h: f32, uplift: f32, acc: f32, receiver: i32,\r
  flood: array<vec2<f32>,2>, flow: vec4<f32>, state: array<vec2<f32>,2>,\r
  thermal: vec2<f32>, nextH: f32, routingPriority: f32,\r
  parent: atomic<u32>, bottom: atomic<u32>, spill: atomic<u32>, pour: atomic<u32>,\r
  breached: atomic<u32>,\r
}\r
struct Control {\r
  flags: array<atomic<u32>,2>, errors: atomic<u32>, seaReady: u32,\r
  histogram: array<atomic<u32>,256>,\r
  prefix: u32, quantileIndex: u32, selected: u32, pad: u32,\r
  p99: f32, p1: f32,\r
  solveSteps:u32, maxSolveSteps:array<u32,4>,\r
  // 128² bits over the map. They travel with stage checkpoints, as \`control\` does.\r
  seaLand:array<atomic<u32>,512>, openSea:array<u32,512>,\r
}\r
@group(0) @binding(0) var<uniform> p: Params;\r
@group(0) @binding(1) var<storage, read> perm: array<u32>;\r
@group(0) @binding(2) var<storage, read> gradients: array<vec2<f32>>;\r
@group(0) @binding(3) var<storage, read_write> nodes: array<Node>;\r
@group(0) @binding(4) var<storage, read_write> fine: array<vec4<f32>>;\r
@group(0) @binding(5) var<storage, read_write> control: Control;\r
@group(0) @binding(6) var<storage, read_write> outputHeight: array<f32>;\r
@group(0) @binding(7) var<storage, read_write> tileFlags: array<atomic<u32>>;\r
// NOISE_KERNEL\r
fn volcanicParams(i:u32)->vec4<f32>{return p.values[8u+i];}\r
// VOLCANIC_KERNEL\r
const directions = array<vec2<i32>,8>(vec2<i32>(1,0),vec2<i32>(1,1),vec2<i32>(0,1),vec2<i32>(-1,1),vec2<i32>(-1,0),vec2<i32>(-1,-1),vec2<i32>(0,-1),vec2<i32>(1,-1));\r
const distances = array<f32,8>(1.0,1.4142135623730951,1.0,1.4142135623730951,1.0,1.4142135623730951,1.0,1.4142135623730951);\r
fn size() -> u32 {return u32(p.values[0].z);}\r
fn count() -> u32 {return size()*size();}\r
// Physical source grid, read from the uniform: changing it recompiles nothing.\r
fn sourceSize() -> u32 {return u32(p.values[0].y);}\r
fn sourceCount() -> u32 {return sourceSize()*sourceSize();}\r
// Above 65535 workgroups a source dispatch spills into y; the linear index is unchanged.\r
fn cellId(id:vec3<u32>,groups:vec3<u32>) -> u32 {return id.y*groups.x*256u+id.x;}\r
// Open sea: farther from land than the stages it skips can reach. \`seaReady\` stays\r
// zero until a coast is cut, so maps without sea pay one uniform-like load. A mask\r
// cell spans whole waves on large sources, which then skip together.\r
fn seaCell(xy:vec2<f32>)->i32 {\r
  let q=vec2<i32>(floor(xy/p.values[0].x*128.0));\r
  if(any(q<vec2<i32>(0)) || any(q>=vec2<i32>(128))){return -1;}\r
  return q.y*128+q.x;\r
}\r
fn openSeaAt(xy:vec2<f32>)->bool {\r
  if(control.seaReady==0u){return false;}\r
  let k=seaCell(xy);if(k<0){return false;}\r
  return (control.openSea[u32(k)>>5u]&(1u<<(u32(k)&31u)))!=0u;\r
}\r
fn openSeaSource(i:u32)->bool {let n=sourceSize();return openSeaAt((vec2<f32>(f32(i%n),f32(i/n))+0.5)*p.values[2].w);}\r
fn edge(i:u32) -> bool {let n=size();return i%n==0u || i/n==0u || i%n==n-1u || i/n==n-1u;}\r
fn neighbor(i:u32,d:u32) -> i32 {\r
  let n=i32(size());let q=vec2<i32>(i32(i)%n,i32(i)/n)+directions[d];\r
  if(any(q<vec2<i32>(0)) || any(q>=vec2<i32>(n))){return -1;}\r
  return q.y*n+q.x;\r
}\r
fn ordered(v:f32)->u32 {let b=bitcast<u32>(v);return select(b^0x80000000u,~b,(b&0x80000000u)!=0u);}\r
fn decoded(v:u32)->f32{return bitcast<f32>(select(~v,v^0x80000000u,(v&0x80000000u)!=0u));}\r
fn rootOf(i:u32)->u32 {\r
  var r=i;\r
  // Parents decrease monotonically; at most count() hops, with an explicit\r
  // final return for compilers which conservatively analyze loop exits.\r
  for(var step=0u;step<count();step++) {\r
    let next=atomicLoad(&nodes[r].parent);\r
    if(next==r || next==0xffffffffu){return next;}\r
    r=next;\r
  }\r
  atomicAdd(&control.errors,1u);\r
  return r;\r
}\r
fn lower(a:vec2<f32>,b:vec2<f32>)->bool {return a.x<b.x || (a.x==b.x && a.y<b.y);}\r
fn seededRoutingPriority(i:u32)->f32 {\r
  var tie=i^perm[(i>>8u)&255u];tie=(tie^(tie>>16u))*0x7feb352du;tie=(tie^(tie>>15u))*0x846ca68bu;tie^=tie>>16u;\r
  return 0.5+f32(tie&65535u)/65535.0;\r
}\r
@compute @workgroup_size(256)\r
fn initialize(@builtin(global_invocation_id) id:vec3<u32>){\r
  let i=id.x;if(i>=count()){return;}let n=size();\r
  let xy=(vec2<f32>(f32(i%n),f32(i/n))+0.5)*p.values[1].x+p.values[1].y;\r
  let env=fbm(xy/p.values[1].z+vec2<f32>(3.1,-1.7),0u,3u,0.5,0.0);\r
  let distribution=fbm(xy/(2700.0*p.values[0].w)+vec2<f32>(8.4,0.0),1u,3u,0.5,0.0);\r
  let mountains=smooth01((distribution+(p.values[3].z-0.5)*1.4+0.28)/0.56);\r
  let q=dot(xy-p.values[0].x*0.5,p.values[5].xy)/p.values[0].x;\r
  let skeleton=ridge(xy/p.values[1].z+vec2<f32>(5.7,-3.2),3u);\r
  let crest=1.0+p.values[7].x*mountains*(0.24+1.8*skeleton*skeleton-1.0);\r
  let u=max(0.12,0.7+0.5*env-0.25*q)*(0.20+0.80*mountains)*crest;\r
  let border=f32(min(min(i%n,i/n),min(n-1u-i%n,n-1u-i/n)))/(0.1*f32(n));\r
  nodes[i].uplift=u*(0.25+0.75*smooth01(border));\r
  // Seeded tie priority replaces the CPU heap's incidental order on equal\r
  // water levels. It affects routing only, never physical height/noise.\r
  nodes[i].routingPriority=seededRoutingPriority(i);\r
  nodes[i].h=select(2.5*u+0.6*fbm(xy/p.values[1].w,1u,3u,0.5,0.0),0.0,edge(i));nodes[i].acc=1.0;\r
}\r
@compute @workgroup_size(256)\r
fn uplift(@builtin(global_invocation_id) id:vec3<u32>){let i=id.x;if(i>=count()){return;}nodes[i].h=select(nodes[i].h+nodes[i].uplift*p.values[4].w,0.0,edge(i));}\r
@compute @workgroup_size(1)\r
fn start(){atomicStore(&control.flags[0],1u);atomicStore(&control.flags[1],1u);control.solveSteps=0u;}\r
@compute @workgroup_size(1)\r
fn clearNext(){let phase=u32(p.values[6].x);if(atomicLoad(&control.flags[phase])!=0u){control.solveSteps++;}atomicStore(&control.flags[1u-phase],0u);}\r
@compute @workgroup_size(1)\r
fn solveStats(){let mode=u32(p.values[6].y);control.maxSolveSteps[mode]=max(control.maxSolveSteps[mode],control.solveSteps);}\r
@compute @workgroup_size(256)\r
fn floodInit(@builtin(global_invocation_id) id:vec3<u32>){\r
  let i=id.x;let tiles=(size()+15u)/16u;let tileCount=tiles*tiles;\r
  if(i<tileCount){atomicStore(&tileFlags[i],1u);atomicStore(&tileFlags[tileCount+i],0u);}\r
  if(i>=count()){return;}nodes[i].flood[0]=select(vec2<f32>(3.4e38,1e9),vec2<f32>(nodes[i].h,0.0),edge(i));nodes[i].flood[1]=nodes[i].flood[0];\r
}\r
var<workgroup> tileA:array<vec2<f32>,324>;\r
var<workgroup> tileB:array<vec2<f32>,324>;\r
var<workgroup> tileH:array<f32,324>;\r
var<workgroup> tileCost:array<f32,324>;\r
var<workgroup> tileFlow:array<vec4<f32>,324>;\r
var<workgroup> tileActive:u32;\r
var<workgroup> tileChanged:atomic<u32>;\r
var<workgroup> roundChanged:atomic<u32>;\r
override SOLVE_MODE:u32=0u;\r
fn tileState(k:u32,step:u32)->vec2<f32>{if((step&1u)==0u){return tileA[k];}return tileB[k];}\r
// 16x16 interior plus a one-cell halo. Halo is immutable for one dispatch.\r
@compute @workgroup_size(16,16)\r
fn solveTile(@builtin(local_invocation_id) local:vec3<u32>,@builtin(workgroup_id) group:vec3<u32>){\r
  let lane=local.y*16u+local.x;let phase=u32(p.values[6].x);let mode=SOLVE_MODE;\r
  let tiles=(size()+15u)/16u;let tileId=group.y*tiles+group.x;let epoch=control.solveSteps;\r
  if(lane==0u){\r
    tileActive=atomicLoad(&control.flags[phase]);atomicStore(&tileChanged,0u);\r
    if(tileActive!=0u){\r
      tileActive=select(0u,1u,atomicLoad(&tileFlags[phase*tiles*tiles+tileId])==epoch);\r
    }\r
  }\r
  let run=workgroupUniformLoad(&tileActive);if(run==0u){return;}\r
  if(mode!=0u){\r
    let xy=group.xy*16u+local.xy;let valid=all(xy<vec2<u32>(size()));let i=xy.y*size()+xy.x;\r
    var state=vec2<f32>(0.0,1.0);if(valid){state=nodes[i].state[phase];}\r
    if(state.y==0.0){atomicStore(&tileChanged,1u);}workgroupBarrier();\r
    if(lane==0u){tileActive=atomicLoad(&tileChanged);}\r
    let unresolved=workgroupUniformLoad(&tileActive);\r
    if(unresolved==0u){\r
      // A completed graph cell never changes again. Synchronize the opposite\r
      // global phase before skipping this tile's halo loads and local rounds.\r
      if(valid){nodes[i].state[1u-phase]=state;}return;\r
    }\r
    if(lane==0u){atomicStore(&tileChanged,0u);}workgroupBarrier();\r
  }\r
  let base=vec2<i32>(group.xy*16u)-1;let n=i32(size());\r
  for(var k=lane;k<324u;k+=256u){\r
    let xy=base+vec2<i32>(i32(k%18u),i32(k/18u));\r
    var state=vec2<f32>(3.4e38,1e9);var h=3.4e38;var cost=1.0;var flow=vec4<f32>(-1.0);\r
    if(all(xy>=vec2<i32>(0)) && all(xy<vec2<i32>(n))){let i=u32(xy.y*n+xy.x);if(mode==0u){h=nodes[i].h;cost=nodes[i].routingPriority;state=nodes[i].flood[phase];}else{if(mode==1u){flow=nodes[i].flow;}state=nodes[i].state[phase];}}\r
    tileA[k]=state;tileB[k]=state;\r
    if(mode==0u){tileH[k]=h;tileCost[k]=cost;}else if(mode==1u){tileFlow[k]=flow;}\r
  }\r
  workgroupBarrier();\r
  let xy=group.xy*16u+local.xy;let valid=all(xy<vec2<u32>(size()));let i=xy.y*size()+xy.x;let k=(local.y+1u)*18u+local.x+1u;\r
  let original=tileA[k];\r
  var incisionFactor=0.0;var ownFlow=vec4<f32>(-1.0);var ownHeight=0.0;\r
  if(valid && mode>=2u){incisionFactor=nodes[i].nextH;ownFlow=nodes[i].flow;ownHeight=nodes[i].h;}\r
  var value=original;\r
  for(var step=0u;step<16u;step++){\r
    if((step&3u)==0u){if(lane==0u){atomicStore(&roundChanged,0u);}workgroupBarrier();}\r
    let previous=value;\r
    if(valid){\r
      if(mode==0u){\r
        if(!edge(i)){\r
          for(var d=0u;d<8u;d++){let j=u32(i32(k)+directions[d].y*18+directions[d].x);let a=tileState(j,step);let level=max(tileH[k],a.x);\r
            if(level>value.x){continue;}\r
            // Prefer existing low terrain inside a filled basin. A positive\r
            // seeded cost breaks equal-level routing ties without raising h.\r
            var distance=0.0;\r
            if(tileH[k]<=a.x){\r
              if(level==value.x && a.y>=value.y){continue;}\r
              let depthCost=1.0+8.0*exp(-max(0.0,level-(tileH[k]+tileH[j])*0.5)/max(0.1,p.values[1].x*0.1));\r
              let tieCost=(tileCost[k]+tileCost[j])*0.5;\r
              distance=a.y+distances[d]*depthCost*tieCost;\r
            }\r
            let candidate=vec2<f32>(level,distance);if(lower(candidate,value)){value=candidate;}}\r
        }\r
      } else if(value.y==0.0){\r
        var ready=true;var result=1.0;\r
        if(mode==1u){\r
          for(var d=0u;d<8u;d++){let j=u32(i32(k)+directions[d].y*18+directions[d].x);let f=tileFlow[j];var weight=0.0;if(f.x==f32(i)){weight+=1.0-f.z;}if(f.y==f32(i)){weight+=f.z;}if(weight>0.0){let state=tileState(j,step);if(state.y==0.0){ready=false;break;}result+=state.x*weight;}}\r
        } else {\r
          let f=ownFlow;result=ownHeight;\r
          if(f.x>=0.0){\r
            let a=u32(f.x);let offset=vec2<i32>(i32(a%size())-i32(xy.x),i32(a/size())-i32(xy.y));let j=u32(i32(k)+offset.y*18+offset.x);let state=tileState(j,step);var low=state.x;ready=state.y!=0.0;\r
            if(f.y>=0.0 && f.z>0.0){let b=u32(f.y);let off=vec2<i32>(i32(b%size())-i32(xy.x),i32(b/size())-i32(xy.y));let s=u32(i32(k)+off.y*18+off.x);let other=tileState(s,step);low=(1.0-f.z)*low+f.z*other.x;ready=ready && other.y!=0.0;}\r
            result=min(result,(result+incisionFactor*low)/(1.0+incisionFactor));\r
          }\r
        }\r
        if(ready){value=vec2<f32>(result,1.0);}\r
      }\r
    }\r
    // Identical Jacobi rounds, alternating the two shared arrays. Both halos\r
    // remain immutable. A fixed point over four rounds needs no further work.\r
    if(any(value!=previous)){atomicStore(&roundChanged,1u);}\r
    if((step&1u)==0u){tileB[k]=value;}else{tileA[k]=value;}workgroupBarrier();\r
    if((step&3u)==3u){\r
      if(lane==0u){tileActive=atomicLoad(&roundChanged);}\r
      let changed=workgroupUniformLoad(&tileActive);if(changed==0u){break;}\r
    }\r
  }\r
  if(valid){\r
    if(mode==0u){nodes[i].flood[1u-phase]=value;}else{nodes[i].state[1u-phase]=value;}\r
    if(any(value!=original)){\r
      // Wake self to continue propagation and synchronize both global phases.\r
      // Only changed halo cells can affect another tile: edge/corner bits name\r
      // the corresponding destinations in a row-major 3x3 neighborhood.\r
      var mask=16u;\r
      if(local.x==0u){mask|=8u;}if(local.x==15u){mask|=32u;}\r
      if(local.y==0u){mask|=2u;}if(local.y==15u){mask|=128u;}\r
      if(local.x==0u && local.y==0u){mask|=1u;}if(local.x==15u && local.y==0u){mask|=4u;}\r
      if(local.x==0u && local.y==15u){mask|=64u;}if(local.x==15u && local.y==15u){mask|=256u;}\r
      atomicOr(&tileChanged,mask);\r
    }\r
  }\r
  // Convergence is a Boolean OR: one device-wide write per changed tile avoids\r
  // hundreds of thousands of contenders on the same global flag.\r
  workgroupBarrier();\r
  if(lane==0u && atomicLoad(&tileChanged)!=0u){\r
    atomicStore(&control.flags[1u-phase],1u);\r
    let mask=atomicLoad(&tileChanged);\r
    for(var dy=-1;dy<=1;dy++){for(var dx=-1;dx<=1;dx++){\r
      let xy=vec2<i32>(group.xy)+vec2<i32>(dx,dy);let bit=u32((dy+1)*3+dx+1);\r
      if((mask&(1u<<bit))!=0u && all(xy>=vec2<i32>(0)) && all(xy<vec2<i32>(i32(tiles)))){\r
        atomicStore(&tileFlags[(1u-phase)*tiles*tiles+u32(xy.y)*tiles+u32(xy.x)],epoch+1u);\r
      }\r
    }}\r
  }\r
}\r
// Filled height controls real slopes. A weighted outlet potential orders flats\r
// without changing elevations; steepest potential and D-infinity split avoid\r
// the fixed-direction channels produced by unit D8 hop counts.\r
@compute @workgroup_size(256)\r
fn receivers(@builtin(global_invocation_id) id:vec3<u32>){\r
  let i=id.x;if(i>=count()){return;}let current=nodes[i].flood[0];\r
  var best=0.0;var bestFlat=0.0;var receiver=-1;var lowest=3.4e38;\r
  if(!edge(i)){for(var d=0u;d<8u;d++){\r
    let r=neighbor(i,d);if(r<0){continue;}let other=nodes[u32(r)].flood[0];if(!lower(other,current)){continue;}\r
    let drop=(current.x-other.x)/distances[d];let flatDrop=(current.y-other.y)/distances[d];let h=nodes[u32(r)].h;\r
    if(drop>best || (drop==0.0 && best==0.0 && (flatDrop>bestFlat || (flatDrop==bestFlat && h<lowest)))){\r
      receiver=r;best=drop;bestFlat=flatDrop;lowest=h;\r
    }\r
  }}\r
  nodes[i].receiver=receiver;\r
}\r
@compute @workgroup_size(256)\r
fn flow(@builtin(global_invocation_id) id:vec3<u32>){\r
  let i=id.x;if(i>=count()){return;}let r=nodes[i].receiver;var f=vec4<f32>(f32(r),-1.0,0.0,1.0);\r
  if(r>=0){let a=u32(r);let diag=abs(i32(i%size())-i32(a%size()))+abs(i32(i/size())-i32(a/size()))==2;f.w=select(1.0,1.4142135623730951,diag);let center=nodes[i].flood[0];let outlet=nodes[a].flood[0];let flat=center.x==outlet.x;\r
    var best=select(center.x-outlet.x,center.y-outlet.y,flat)/f.w;\r
    for(var d=0u;d<8u;d++){let ar=neighbor(i,d);let br=neighbor(i,(d+1u)&7u);if(ar<0 || br<0){continue;}\r
      let af=nodes[u32(ar)].flood[0];let bf=nodes[u32(br)].flood[0];\r
      if(!lower(af,center) || !lower(bf,center)){continue;}\r
      if(flat && (af.x!=center.x || bf.x!=center.x)){continue;}\r
      let u=vec2<f32>(directions[d]);let v=vec2<f32>(directions[(d+1u)&7u]);\r
      let da=select(center.x-af.x,center.y-af.y,flat);let db=select(center.x-bf.x,center.y-bf.y,flat);let det=u.x*v.y-u.y*v.x;\r
      let g=vec2<f32>((da*v.y-db*u.y)/det,(db*u.x-da*v.x)/det);let ca=u.x*g.y-u.y*g.x;let cb=g.x*v.y-g.y*v.x;if(ca<0.0 || cb<0.0){continue;}let slope=length(g);if(slope<=best){continue;}let t=clamp(atan2(ca,dot(u,g))/0.7853981633974483,0.0,1.0);best=slope;f=vec4<f32>(f32(ar),f32(br),t,(1.0-t)*distances[d]+t*distances[(d+1u)&7u]);\r
    }\r
  }nodes[i].flow=f;\r
}\r
@compute @workgroup_size(256)\r
fn graphInit(@builtin(global_invocation_id) id:vec3<u32>){\r
  let i=id.x;let tiles=(size()+15u)/16u;let tileCount=tiles*tiles;\r
  if(i<tileCount){atomicStore(&tileFlags[i],1u);atomicStore(&tileFlags[tileCount+i],0u);}\r
  if(i>=count()){return;}let mode=u32(p.values[6].y);\r
  // Surface graphs take open sea as a resolved, fixed base level: its tiles leave the solve at once.\r
  let n=size();let fixedSea=p.values[7].w==1.0 && openSeaAt((vec2<f32>(f32(i%n),f32(i/n))+0.5)*p.values[1].x+p.values[1].y);\r
  let value=select(1.0,nodes[i].h,mode>=2u);nodes[i].state[0]=vec2<f32>(value,select(0.0,1.0,fixedSea));nodes[i].state[1]=nodes[i].state[0];\r
  // Heights, accumulation and receivers remain fixed throughout this solve.\r
  // Cache the coefficient in scratch consumed only later by thermal/diffusion.\r
  var factor=0.0;let f=nodes[i].flow;\r
  if(mode>=2u && f.x>=0.0){\r
    factor=min(6.0,p.values[5].z*min(sqrt(nodes[i].acc),4.0*sqrt(0.004)*p.values[0].w*2400.0/p.values[1].x)/f.w);\r
    var originalLow=nodes[u32(f.x)].h;\r
    if(f.y>=0.0 && f.z>0.0){originalLow=mix(originalLow,nodes[u32(f.y)].h,f.z);}\r
    let slope=max(0.0,(nodes[i].h-originalLow)/(p.values[1].x*f.w));\r
    let response=slope*slope/(slope*slope+p.values[12].w*p.values[12].w);\r
    if(mode==3u){\r
      let threshold=p.values[3].w*0.10;\r
      let localResponse=0.08+0.92*slope*slope/(slope*slope+threshold*threshold);\r
      factor=min(4.0,p.values[5].z*min(sqrt(nodes[i].acc),4.0*sqrt(0.004)*p.values[0].w*2400.0/p.values[1].x)*localResponse/f.w);\r
    }else{factor*=response;}\r
  }\r
  nodes[i].nextH=factor;\r
}\r
@compute @workgroup_size(256)\r
fn graphFinish(@builtin(global_invocation_id) id:vec3<u32>){let i=id.x;if(i>=count()){return;}let s=nodes[i].state[0];if(s.y==0.0){atomicAdd(&control.errors,1u);}if(p.values[6].y==1.0){nodes[i].acc=s.x;}else{nodes[i].h=select(s.x,0.0,edge(i) && p.values[6].y==2.0);}}\r
@compute @workgroup_size(1)\r
fn floodCheck(){if(atomicLoad(&control.flags[0])!=0u){atomicAdd(&control.errors,1u);}}\r
@compute @workgroup_size(256)\r
fn pitInit(@builtin(global_invocation_id) id:vec3<u32>){let i=id.x;if(i>=count()){return;}atomicStore(&nodes[i].parent,select(0xffffffffu,i,nodes[i].flood[0].x-nodes[i].h>0.05));atomicStore(&nodes[i].bottom,0xffffffffu);atomicStore(&nodes[i].spill,0xffffffffu);atomicStore(&nodes[i].pour,0xffffffffu);}\r
@compute @workgroup_size(256)\r
fn pitUnion(@builtin(global_invocation_id) id:vec3<u32>){let i=id.x;if(i>=count() || atomicLoad(&nodes[i].parent)==0xffffffffu){return;}for(var d=0u;d<8u;d++){let r=neighbor(i,d);if(r<0 || atomicLoad(&nodes[u32(r)].parent)==0xffffffffu){continue;}let a=rootOf(i);let b=rootOf(u32(r));atomicMin(&nodes[max(a,b)].parent,min(a,b));}}\r
@compute @workgroup_size(256)\r
fn pitCompress(@builtin(global_invocation_id) id:vec3<u32>){let i=id.x;if(i>=count() || atomicLoad(&nodes[i].parent)==0xffffffffu){return;}atomicStore(&nodes[i].parent,rootOf(i));}\r
@compute @workgroup_size(256)\r
fn pitReduce(@builtin(global_invocation_id) id:vec3<u32>){let i=id.x;if(i>=count()){return;}let root=atomicLoad(&nodes[i].parent);if(root==0xffffffffu){return;}atomicMin(&nodes[root].bottom,ordered(nodes[i].h));let r=nodes[i].receiver;if(r>=0 && atomicLoad(&nodes[u32(r)].parent)!=root){atomicMin(&nodes[root].spill,ordered(nodes[i].flood[0].x));}for(var d=0u;d<8u;d++){let r=neighbor(i,d);if(r>=0){let parent=atomicLoad(&nodes[u32(r)].parent);if(parent!=0xffffffffu && parent!=root){atomicAdd(&control.errors,1u);}}}}\r
@compute @workgroup_size(256)\r
fn pitPour(@builtin(global_invocation_id) id:vec3<u32>){let i=id.x;if(i>=count()){return;}let root=atomicLoad(&nodes[i].parent);if(root==0xffffffffu){return;}let r=nodes[i].receiver;if(r>=0 && atomicLoad(&nodes[u32(r)].parent)!=root && ordered(nodes[i].flood[0].x)==atomicLoad(&nodes[root].spill)){atomicMin(&nodes[root].pour,i);}}\r
@compute @workgroup_size(256)\r
fn pitFill(@builtin(global_invocation_id) id:vec3<u32>){let i=id.x;if(i>=count()){return;}let root=atomicLoad(&nodes[i].parent);if(root!=0xffffffffu && atomicLoad(&nodes[root].pour)!=0xffffffffu){let spill=decoded(atomicLoad(&nodes[root].spill));if(nodes[i].h<spill){nodes[i].h+=p.values[4].z*p.values[7].z*p.values[12].x*(spill-nodes[i].h);}}}\r
@compute @workgroup_size(256)\r
fn breachInit(@builtin(global_invocation_id) id:vec3<u32>){let i=id.x;if(i<count()){atomicStore(&nodes[i].breached,ordered(nodes[i].h));}}\r
// CPU sill_phase / sill_flow: physical wavelengths and a small bearing perturbation on gentle, descending ground.\r
fn sillPhase(pour:u32)->f32 {\r
  let hash=pour*747796405u+2891336453u;\r
  return f32((hash^(hash>>16u))&65535u)*(6.283185307179586/65536.0);\r
}\r
fn sillFlow(c:u32,arc:f32,phase:f32)->vec4<f32> {\r
  let f=nodes[c].flow;if(f.x<0.0){return f;}\r
  var d=0u;for(var k=0u;k<8u;k++){if(neighbor(c,k)==i32(f.x)){d=k;break;}}\r
  let current=nodes[c].flood[0];\r
  let slope=(current.x-nodes[u32(f.x)].flood[0].x)/(p.values[1].x*distances[d]);\r
  if(slope<=0.0 || slope>=0.01){return f;}\r
  let wave=0.7*sin(6.283185307179586*arc/1000.0+phase)+0.3*sin(6.283185307179586*arc/430.0+2.0*phase);\r
  var bearing=f32(d)+select(f.z,0.0,f.y<0.0)+0.8*(1.0-slope/0.01)*wave;\r
  bearing=min(7.999999,bearing-8.0*floor(bearing/8.0));\r
  let a=u32(floor(bearing));let b=(a+1u)&7u;let ar=neighbor(c,a);let br=neighbor(c,b);\r
  if(ar<0 || br<0){return f;}\r
  if(!lower(nodes[u32(ar)].flood[0],current) || !lower(nodes[u32(br)].flood[0],current)){return f;}\r
  let t=bearing-f32(a);\r
  return vec4<f32>(f32(ar),f32(br),t,(1.0-t)*distances[a]+t*distances[b]);\r
}\r
@compute @workgroup_size(256)\r
fn breach(@builtin(global_invocation_id) id:vec3<u32>){\r
  let i=id.x;if(i>=count() || atomicLoad(&nodes[i].parent)!=i){return;}let pour=atomicLoad(&nodes[i].pour);if(pour==0xffffffffu){return;}let frac=p.values[7].z;let spill=decoded(atomicLoad(&nodes[i].spill));let bottom=decoded(atomicLoad(&nodes[i].bottom));var current=min(nodes[pour].h,spill-frac*(spill-bottom));atomicMin(&nodes[pour].breached,ordered(current));var r=nodes[pour].receiver;\r
  // CPU \`carve_sills\`: the reach never descends under the depression's own floor (nor 0.5 m), and follows the\r
  // D-infinity pair with metre-scaled winding on gentle slopes; only already drained neighbours are eligible.\r
  // The outlet and the reach are cut to the profile itself, three cells wide: the eight neighbours of a reach cell\r
  // are lowered by its cut, never under its level (a one-cell cut does not survive the resampling to the source grid).\r
  let bed=max(0.5,bottom);var turn=0.0;var arc=0.0;let phase=sillPhase(pour);\r
  for(var k=0u;k<400u;k++){if(r<0){break;}current=max(bed,current-0.01*p.values[1].x);let old=nodes[u32(r)].h;if(old<=current){break;}atomicMin(&nodes[u32(r)].breached,ordered(current));for(var d=0u;d<8u;d++){let q=neighbor(u32(r),d);if(q>=0){atomicMin(&nodes[u32(q)].breached,ordered(max(current,nodes[u32(q)].h-(old-current))));}}let here=u32(r);let f=sillFlow(here,arc,phase);if(f.y<0.0){r=nodes[here].receiver;}else{turn+=f.z;if(turn>=0.5){turn-=1.0;r=i32(f.y);}else{r=i32(f.x);}}if(r>=0){let to=u32(r);let diagonal=here%size()!=to%size() && here/size()!=to/size();arc+=p.values[1].x*select(1.0,1.4142135623730951,diagonal);}}\r
}\r
@compute @workgroup_size(256)\r
fn breachFinish(@builtin(global_invocation_id) id:vec3<u32>){let i=id.x;if(i<count()){nodes[i].h=decoded(atomicLoad(&nodes[i].breached));}}\r
@compute @workgroup_size(256)\r
fn thermalFlux(@builtin(global_invocation_id) id:vec3<u32>){let i=id.x;if(i>=count()){return;}var total=0.0;var maximum=0.0;if(!edge(i)){for(var d=0u;d<8u;d++){let r=neighbor(i,d);let excess=max(0.0,nodes[i].h-nodes[u32(r)].h-p.values[3].w*p.values[6].z*p.values[1].x*distances[d]);total+=excess;maximum=max(maximum,excess);}}nodes[i].thermal=vec2<f32>(0.1*p.values[4].z*p.values[13].x*maximum,total);}\r
@compute @workgroup_size(256)\r
fn thermalApply(@builtin(global_invocation_id) id:vec3<u32>){let i=id.x;if(i>=count()){return;}var change=-nodes[i].thermal.x;for(var d=0u;d<8u;d++){let r=neighbor(i,d);if(r<0){continue;}let f=nodes[u32(r)].thermal;if(f.y>0.0){let excess=max(0.0,nodes[u32(r)].h-nodes[i].h-p.values[3].w*p.values[6].z*p.values[1].x*distances[d]);change+=f.x*excess/f.y;}}nodes[i].nextH=nodes[i].h+change;}\r
@compute @workgroup_size(256)\r
fn copyHeight(@builtin(global_invocation_id) id:vec3<u32>){let i=id.x;if(i<count()){nodes[i].h=nodes[i].nextH;}}\r
@compute @workgroup_size(256)\r
fn bounds(@builtin(global_invocation_id) id:vec3<u32>){let i=id.x;if(i<count()){nodes[i].h=select(nodes[i].h,0.0,edge(i));if(p.values[7].w!=0.0){nodes[i].h=max(0.0,nodes[i].h);}}}\r
@compute @workgroup_size(256)\r
fn diffuse(@builtin(global_invocation_id) id:vec3<u32>){let i=id.x;if(i>=count()){return;}var value=nodes[i].h;if(!edge(i)){var average=0.0;for(var d=0u;d<8u;d++){average+=nodes[u32(neighbor(i,d))].h*select(0.2,0.05,(d&1u)!=0u);}let weight=p.values[6].w*select(1.0,0.75,nodes[i].acc>=f32(count())*0.001);value=(1.0-weight)*value+weight*average;}nodes[i].nextH=value;}\r
fn at(i:vec2<i32>,drain:bool)->f32 {let n=i32(size());let j=u32(clamp(i.y,0,n-1)*n+clamp(i.x,0,n-1));return select(nodes[j].h,nodes[j].acc,drain);}\r
fn cubic(a:f32,b:f32,c:f32,d:f32,t:f32)->f32{return b+0.5*t*(c-a+t*(2.0*a-5.0*b+4.0*c-d+t*(3.0*(b-c)+d-a)));}\r
fn sample(pos:vec2<f32>,drain:bool)->f32 {\r
  let xy=vec2<i32>(floor(pos));let t=fract(pos);\r
  if(drain){return mix(mix(at(xy,true),at(xy+vec2<i32>(1,0),true),t.x),mix(at(xy+vec2<i32>(0,1),true),at(xy+1,true),t.x),t.y);}\r
  var rows:array<f32,4>;var lo=3.4e38;var hi=-3.4e38;\r
  for(var y=0u;y<4u;y++){var values:array<f32,4>;for(var x=0u;x<4u;x++){let v=at(xy+vec2<i32>(i32(x)-1,i32(y)-1),false);values[x]=v;lo=min(lo,v);hi=max(hi,v);}rows[y]=cubic(values[0],values[1],values[2],values[3],t.x);}\r
  return clamp(cubic(rows[0],rows[1],rows[2],rows[3],t.y),lo,hi);\r
}\r
@compute @workgroup_size(256)\r
fn reconstruct(@builtin(global_invocation_id) id:vec3<u32>,@builtin(num_workgroups) groups:vec3<u32>){let i=cellId(id,groups);let n=sourceSize();if(i>=n*n){return;}let xy=(vec2<f32>(f32(i%n),f32(i/n))+0.5)*p.values[2].w;let warp=p.values[13].y*min(16.0*p.values[0].w,p.values[1].x*0.9);let w=xy+warp*vec2<f32>(fbm(xy/p.values[2].x+vec2<f32>(11.3,0.0),1u,2u,0.5,0.0),fbm(xy/p.values[2].x+vec2<f32>(-4.7,2.9),1u,2u,0.5,0.0));let drainage=sample((xy-p.values[1].y)/p.values[1].x-0.5,true);var r=0.5;if(!openSeaSource(i)){r=ridge(xy/p.values[2].y,u32(p.values[2].z));}fine[i]=vec4<f32>(sample((w-p.values[1].y)/p.values[1].x-0.5,false),1.0-0.85*p.values[4].z*smooth01((drainage-4.0)/max(12.0,f32(count())*0.001-4.0)),r,0.0);}\r
// The amplitude percentile reads a lattice of at least 65536 cells, one in 16 from 1024² up.\r
fn percentileMask()->u32{return min(16u,1u<<firstLeadingBit(max(1u,sourceCount()>>16u)))-1u;}\r
fn percentileCount()->u32{\r
  let n=sourceSize();let mask=percentileMask();let stride=mask+1u;var total=0u;\r
  for(var row=0u;row<stride;row++){let column=(stride-((7u*row)&mask))&mask;total+=((n+mask-row)/stride)*((n+mask-column)/stride);}\r
  return total;\r
}\r
@compute @workgroup_size(1)\r
fn percentileInit(){control.prefix=0u;control.quantileIndex=select(u32(floor(0.99*f32(percentileCount()))),u32(floor(0.01*f32(sourceCount()))),p.values[7].x==1.0);}\r
@compute @workgroup_size(256)\r
fn histogramClear(@builtin(local_invocation_id) id:vec3<u32>){atomicStore(&control.histogram[id.x],0u);}\r
@compute @workgroup_size(256)\r
fn histogram(@builtin(global_invocation_id) id:vec3<u32>,@builtin(num_workgroups) groups:vec3<u32>,@builtin(local_invocation_id) local:vec3<u32>){\r
  atomicStore(&localHistogram[local.x],0u);workgroupBarrier();\r
  let i=cellId(id,groups);let n=sourceSize();\r
  if(i<n*n && (p.values[7].x!=0.0 || ((i%n+(i/n)*7u)&percentileMask())==0u)){\r
    let value=select(fine[i].x,fine[i].w,p.values[7].x==1.0);let bits=ordered(value);let shift=u32(p.values[7].y);let mask=select(0xffffffffu,0u,shift==24u)<<min(31u,shift+8u);\r
    if((bits&mask)==control.prefix){atomicAdd(&localHistogram[(bits>>shift)&255u],1u);}\r
  }\r
  workgroupBarrier();let frequency=atomicLoad(&localHistogram[local.x]);\r
  if(frequency!=0u){atomicAdd(&control.histogram[local.x],frequency);}\r
}\r
var<workgroup> localHistogram:array<atomic<u32>,256>;\r
@compute @workgroup_size(1)\r
fn percentileSelect(){let shift=u32(p.values[7].y);var quantileIndex=control.quantileIndex;var selected=0u;for(var bin=0u;bin<256u;bin++){let frequency=atomicLoad(&control.histogram[bin]);if(quantileIndex<frequency){selected=bin;break;}quantileIndex-=frequency;}control.quantileIndex=quantileIndex;control.prefix|=selected<<shift;if(shift==0u){let value=decoded(control.prefix);if(p.values[7].x==0.0){control.p99=max(0.0001,value);}else{control.p1=value;}}}\r
@compute @workgroup_size(256)\r
fn detail(@builtin(global_invocation_id) id:vec3<u32>,@builtin(num_workgroups) groups:vec3<u32>){let i=cellId(id,groups);let n=sourceSize();if(i>=n*n){return;}if(openSeaSource(i)){fine[i].w=max(0.3,fine[i].x*p.values[3].x*(1.0-0.2*p.values[4].z)/control.p99);return;}let x=i%n;let y=i/n;let gx=fine[y*n+min(x+1u,n-1u)].x-fine[y*n+select(x-1u,0u,x==0u)].x;let gy=fine[min(y+1u,n-1u)*n+x].x-fine[select(y-1u,0u,y==0u)*n+x].x;let amplitude=p.values[3].x*(1.0-0.2*p.values[4].z);let scale=amplitude/control.p99;let slope=length(vec2<f32>(gx,gy))*scale/(2.0*p.values[2].w);let extra=(fine[i].z-0.5)*p.values[4].x*amplitude*smooth01((slope-0.015)/0.3)*fine[i].y;fine[i].w=max(0.3,fine[i].x*scale+extra);}\r
@compute @workgroup_size(256)\r
fn normalize(@builtin(global_invocation_id) id:vec3<u32>,@builtin(num_workgroups) groups:vec3<u32>){let i=cellId(id,groups);if(i<sourceCount()){fine[i].x=max(0.3,1.0+fine[i].w-control.p1);}}\r
@compute @workgroup_size(256)\r
fn packHeight(@builtin(global_invocation_id) id:vec3<u32>,@builtin(num_workgroups) groups:vec3<u32>){let i=cellId(id,groups);if(i<sourceCount()){outputHeight[i]=fine[i].x;}}\r
\r
@compute @workgroup_size(256)\r
fn volcanicInitial(@builtin(global_invocation_id) id:vec3<u32>,@builtin(num_workgroups) groups:vec3<u32>){\r
  let i=cellId(id,groups);let n=sourceSize();if(i>=n*n){return;}\r
  let xy=(vec2<f32>(f32(i%n),f32(i/n))+0.5)*p.values[2].w;\r
  fine[i].w=volcanoElevation(xy);\r
}\r
fn fineAt(xy:vec2<i32>)->f32{let n=i32(sourceSize());return fine[u32(clamp(xy.y,0,n-1)*n+clamp(xy.x,0,n-1))].w;}\r
fn fineSample(pos:vec2<f32>)->f32{\r
  let last=f32(sourceSize()-1u);let q=clamp(pos,vec2<f32>(0.0),vec2<f32>(last));let xy=vec2<i32>(floor(q));let t=fract(q);\r
  var value=mix(mix(fineAt(xy),fineAt(xy+vec2<i32>(1,0)),t.x),mix(fineAt(xy+vec2<i32>(0,1)),fineAt(xy+1),t.x),t.y);\r
  if(pos.x!=q.x){let a=vec2<f32>(max(0.0,q.x-1.0),q.y);let b=vec2<f32>(min(last,q.x+1.0),q.y);value+=(pos.x-q.x)*(fineAt(vec2<i32>(b))-fineAt(vec2<i32>(a)))/(b.x-a.x);}\r
  if(pos.y!=q.y){let a=vec2<f32>(q.x,max(0.0,q.y-1.0));let b=vec2<f32>(q.x,min(last,q.y+1.0));value+=(pos.y-q.y)*(fineAt(vec2<i32>(b))-fineAt(vec2<i32>(a)))/(b.y-a.y);}\r
  return value;\r
}\r
@compute @workgroup_size(256)\r
fn surfaceLoad(@builtin(global_invocation_id) id:vec3<u32>){let i=id.x;if(i>=count()){return;}let xy=(vec2<f32>(f32(i%size()),f32(i/size()))+0.5)*p.values[1].x+p.values[1].y;let h=fineSample(xy/p.values[2].w-0.5);nodes[i].h=h;nodes[i].uplift=h;nodes[i].acc=1.0;nodes[i].routingPriority=seededRoutingPriority(i);}\r
// Coast assembly uses x for height. Preserve signed meters throughout erosion.\r
@compute @workgroup_size(256)\r
fn coastLoad(@builtin(global_invocation_id) id:vec3<u32>,@builtin(num_workgroups) groups:vec3<u32>){let i=cellId(id,groups);if(i<sourceCount()){fine[i].w=fine[i].x;}}\r
@compute @workgroup_size(256)\r
fn coastResult(@builtin(global_invocation_id) id:vec3<u32>,@builtin(num_workgroups) groups:vec3<u32>){let i=cellId(id,groups);if(i<sourceCount()){fine[i].x=fine[i].w;}}\r
@compute @workgroup_size(256)\r
fn surfaceFlowInit(@builtin(global_invocation_id) id:vec3<u32>){let i=id.x;if(i<count()){nodes[i].flood[0]=vec2<f32>(nodes[i].h,0.0);}}\r
@compute @workgroup_size(256)\r
fn surfaceDelta(@builtin(global_invocation_id) id:vec3<u32>){let i=id.x;if(i<count()){nodes[i].h-=nodes[i].uplift;}}\r
@compute @workgroup_size(256)\r
fn surfaceReconstruct(@builtin(global_invocation_id) id:vec3<u32>,@builtin(num_workgroups) groups:vec3<u32>){let i=cellId(id,groups);let n=sourceSize();if(i>=n*n || openSeaSource(i)){return;}let xy=(vec2<f32>(f32(i%n),f32(i/n))+0.5)*p.values[2].w;fine[i].w+=surfaceSample((xy-p.values[1].y)/p.values[1].x-0.5);}\r
\r
// Marks mask cells holding land, from the field a coast was just cut into.\r
// p.values[7].w names that field: 0 regional heights, 2 fine.w, otherwise fine.x.\r
@compute @workgroup_size(256)\r
fn seaLandMark(@builtin(global_invocation_id) id:vec3<u32>,@builtin(num_workgroups) groups:vec3<u32>){\r
  let i=cellId(id,groups);let kind=p.values[7].w;var h=0.0;var xy=vec2<f32>(0.0);\r
  if(kind==0.0){\r
    if(i>=count()){return;}let n=size();h=nodes[i].h;xy=(vec2<f32>(f32(i%n),f32(i/n))+0.5)*p.values[1].x+p.values[1].y;\r
  } else {\r
    if(i>=sourceCount()){return;}let n=sourceSize();h=select(fine[i].x,fine[i].w,kind==2.0);xy=(vec2<f32>(f32(i%n),f32(i/n))+0.5)*p.values[2].w;\r
  }\r
  if(h<=0.0){return;}\r
  let k=seaCell(xy);if(k<0){return;}\r
  let word=u32(k)>>5u;let bit=1u<<(u32(k)&31u);\r
  if((atomicLoad(&control.seaLand[word])&bit)==0u){atomicOr(&control.seaLand[word],bit);}\r
}\r
// A cell is open sea when no land lies within p.values[7].y mask cells. One thread per word.\r
@compute @workgroup_size(256)\r
fn seaMaskGrow(@builtin(global_invocation_id) id:vec3<u32>){\r
  let word=id.x;if(word>=512u){return;}let radius=i32(p.values[7].y);var bits=0u;\r
  for(var b=0u;b<32u;b++){\r
    let k=i32(word*32u+b);let x=k%128;let y=k/128;var open=true;\r
    for(var yy=max(0,y-radius);open && yy<=min(127,y+radius);yy++){\r
      for(var xx=max(0,x-radius);xx<=min(127,x+radius);xx++){\r
        let c=u32(yy*128+xx);\r
        if((atomicLoad(&control.seaLand[c>>5u])&(1u<<(c&31u)))!=0u){open=false;break;}\r
      }\r
    }\r
    if(open){bits|=1u<<b;}\r
  }\r
  control.openSea[word]=bits;\r
  if(word==0u){control.seaReady=1u;}\r
}\r
\r
fn surfaceWeights(t:f32)->vec4<f32>{let t3=t*t*t;let omt=1.0-t;return vec4<f32>(omt*omt*omt,3.0*t3-6.0*t*t+4.0,-3.0*t3+3.0*t*t+3.0*t+1.0,t3)/6.0;}\r
fn surfaceSample(pos:vec2<f32>)->f32{\r
  let xy=vec2<i32>(floor(pos));let wx=surfaceWeights(fract(pos.x));let wy=surfaceWeights(fract(pos.y));var result=0.0;\r
  for(var y=0u;y<4u;y++){for(var x=0u;x<4u;x++){result+=at(xy+vec2<i32>(i32(x)-1,i32(y)-1),false)*wx[x]*wy[y];}}\r
  return result;\r
}\r
\r
// Trunk-river incision: physical catchment drives depth and bank width, not a\r
// pre-drawn polyline or the eight directions of a grid-breach operation.\r
@compute @workgroup_size(256)\r
fn canyonSeed(@builtin(global_invocation_id) id:vec3<u32>){\r
  let i=id.x;if(i>=count()){return;}\r
  let motif=p.values[0].w*2400.0;\r
  let area=nodes[i].acc*p.values[1].x*p.values[1].x/(motif*motif);\r
  let importance=smooth01((sqrt(area)-0.10)/0.30);\r
  nodes[i].nextH=importance;\r
  nodes[i].state[0]=select(vec2<f32>(-1.0),vec2<f32>(f32(i%size()),f32(i/size())),importance>0.0);\r
  nodes[i].state[1]=nodes[i].state[0];\r
}\r
fn canyonScore(xy:vec2<f32>,seed:vec2<f32>)->f32{\r
  if(seed.x<0.0){return 0.0;}\r
  let importance=nodes[u32(seed.y)*size()+u32(seed.x)].nextH;\r
  let dose=p.values[5].w;let motif=p.values[0].w*2400.0;\r
  let width=motif*(0.008+0.065*sqrt(importance))*sqrt(dose);\r
  let distance=length(xy-seed)*p.values[1].x;\r
  return p.values[3].x*0.90*dose*importance*(1.0-smooth01(distance/width));\r
}\r
@compute @workgroup_size(256)\r
fn canyonSpread(@builtin(global_invocation_id) id:vec3<u32>){\r
  let i=id.x;if(i>=count()){return;}\r
  let phase=u32(p.values[6].x);let jump=i32(p.values[6].y);let xy=vec2<i32>(i32(i%size()),i32(i/size()));\r
  var best=nodes[i].state[phase];var value=canyonScore(vec2<f32>(xy),best);\r
  for(var d=0u;d<8u;d++){\r
    let q=xy+directions[d]*jump;if(any(q<vec2<i32>(0)) || any(q>=vec2<i32>(i32(size())))){continue;}\r
    let seed=nodes[u32(q.y)*size()+u32(q.x)].state[phase];let candidate=canyonScore(vec2<f32>(xy),seed);\r
    if(candidate>value || (candidate==value && seed.x>=0.0 && (best.x<0.0 || seed.y<best.y || (seed.y==best.y && seed.x<best.x)))){best=seed;value=candidate;}\r
  }\r
  nodes[i].state[1u-phase]=best;\r
}\r
@compute @workgroup_size(256)\r
fn canyonApply(@builtin(global_invocation_id) id:vec3<u32>){\r
  let i=id.x;if(i>=count()){return;}\r
  let xy=vec2<f32>(f32(i%size()),f32(i/size()));\r
  nodes[i].h-=canyonScore(xy,nodes[i].state[u32(p.values[6].x)]);\r
}\r
`,ia=["compactInitialize","compactReconstruct","generationUnitScale","generationKeepDatum","generationReconstruct","generationPreview","generationPlainPack","generationPhasorPack","initialize","uplift","start","clearNext","solveStats","floodInit","solveTile","receivers","flow","graphInit","graphFinish","floodCheck","pitInit","pitUnion","pitCompress","pitReduce","pitPour","pitFill","breachInit","breach","breachFinish","thermalFlux","thermalApply","copyHeight","bounds","diffuse","reconstruct","percentileInit","histogramClear","histogram","percentileSelect","detail","normalize","volcanicInitial","surfaceLoad","surfaceFlowInit","surfaceDelta","surfaceReconstruct","canyonSeed","canyonSpread","canyonApply","coastLoad","coastResult","packHeight","seaLandMark","seaMaskGrow"],kr=new WeakMap,nt=new WeakMap,ct=new Set;function qr(r){r.nodes?.destroy(),r.fine?.destroy(),r.control.destroy()}function aa(){for(const r of ct)kr.get(r)?.forEach(qr),kr.delete(r),nt.delete(r);ct.clear()}const sn=new WeakMap,wt=new WeakMap,ln=new WeakMap,cn=new WeakMap,Bn=new WeakSet,oa=512*1048576,un=1024,sa=1088,xt=sa+4096;function Tn(r,t){const i=(ln.get(r.device)??Promise.resolve()).then(t);return ln.set(r.device,i.then(()=>{},()=>{})),i}async function Ln(r,t,i,n){let o=sn.get(r);o||(o=(async()=>{const e=r.createBindGroupLayout({entries:[{binding:0,visibility:GPUShaderStage.COMPUTE,buffer:{type:"uniform",hasDynamicOffset:!0,minBindingSize:224}},...[1,2].map(S=>({binding:S,visibility:GPUShaderStage.COMPUTE,buffer:{type:"read-only-storage"}})),...[3,4,5,6,7].map(S=>({binding:S,visibility:GPUShaderStage.COMPUTE,buffer:{type:"storage"}}))]}),u=r.createShaderModule({code:na.replace("// NOISE_KERNEL",Gt).replace("// VOLCANIC_KERNEL",Rn)+ra+ta}),d=(await zr(u.getCompilationInfo())).messages.filter(S=>S.type==="error");if(d.length)throw new Error(d.map(S=>`${S.lineNum}: ${S.message}`).join(`
`));const y=r.createPipelineLayout({bindGroupLayouts:[e]});return{layout:e,module:u,pipelineLayout:y,values:new Map,pending:new Map}})(),sn.set(r,o)),n?.("GPU · préparation des shaders d’érosion…",{stage:"gpu-erosion-compile"});const a=await zr(o),s=[],c=[...t].reduce((e,u)=>e+(u==="solveTile"?i.size:1),0);let l=0;for(const e of t)for(const u of e==="solveTile"?i:[void 0]){const f=u===void 0?e:`solveTile:${u}`;let d=a.pending.get(f);d||(d=r.createComputePipelineAsync({layout:a.pipelineLayout,compute:{module:a.module,entryPoint:e,...u===void 0?{}:{constants:{SOLVE_MODE:u}}}}),d=d.then(y=>(a.values.set(f,y),y)),a.pending.set(f,d)),s.push(d.then(y=>(l++,n?.(`GPU · shaders d’érosion prêts ${l}/${c}`,{stage:"gpu-erosion-compile",completed:l,total:c}),y)))}return await zr(Promise.all(s)),Bn.add(r),a}class jr extends Error{}class la extends Error{}function On(r,t,i,n,o){const a=Jr.erosion_at_resolution(r.seed,r.width,i,r.erosion,r.motifSize,r.mountainMix,t);try{const s=a.parameters(),c=n?_n(s,r,o):{parameters:s,surface:(o??s.slice(24,32)).slice()};return Mn(c.parameters,c.surface,r,n,!!o),Pn(c.surface,r,t),{noise:a,parameters:c.parameters,surface:c.surface,original:s}}catch(s){throw a.free(),s}}const ca=["hills","mountains","mixed","high-mountains","valley","canyon"],ua=["compactInitialize","compactReconstruct","generationUnitScale","generationKeepDatum","volcanicInitial","canyonSeed","canyonSpread","canyonApply"];async function fa(r){await Ln(r.device,new Set([...ia.filter(t=>!ua.includes(t)),"generationCut","generationRegionalRead"]),new Set([0,1,2,3]))}function da(r,t){const i=Ze(t).n,n=Cr(t),o=ca.includes(t.relief)?t.relief:t.relief==="flat"?"hills":"mixed",{noise:a,parameters:s,surface:c}=On(t,i,o,n);a.free();const l=s[2],e=c[0],u=c[3],f=hi(r.device.limits,i,Math.max(l,t.erosion>0&&(!n||u>0)?e:0));return{sourceN:i,regionalN:l,regionalSteps:s[13],surfaceN:e,surfaceSteps:u,pipelinesReady:Bn.has(r.device),error:f}}async function pa(r,t,i,n,o){return Tn(r,()=>ha(r,t,i,n,o))}async function ha(r,t,i,n,o){const a=Ze(t).n;for(const s of[1,2,4,8,16])try{return await Fn(r,t,a,s,void 0,{source:i,tuning:n},void 0,o)}catch(c){if(!(c instanceof jr)||s===16)throw c}throw new Error("Érosion littorale GPU non convergée.")}async function fn(r,t,i,n){return i?.control?.backend?.("gpu"),Tn(r,()=>ma(r,t,i,n))}async function ma(r,t,i,n){const o=Ze(t).n;if(t.relief==="volcano"||t.relief==="caldera"||t.relief==="plateau"){const a=Jr.finite_shape(t.seed,t.motifSize,t.relief,t.erosion),s=a.parameters();a.free();const c=t.environment??"mixed",l=t.motifSize*s[15];let e;if(c==="flat"){const d=performance.now();n?.("CPU · préparation du relief environnant…",{stage:"terrain-environment"}),e=be.prepare_environment_at_resolution(t.seed,t.width,c,t.erosion,l,o),i&&(i.nativeEnvironmentMs=performance.now()-d)}else e=await bt(r,{...t,motifSize:l,relief:c,mountainMix:.5},o,void 0,i,n);const u=await bt(r,{...t,width:t.motifSize},o,s,i,n),f=new Float32Array(u.length+e.length);return f.set(u),f.set(e,u.length),f}return bt(r,t,o,void 0,i,n)}async function bt(r,t,i,n,o,a){for(const s of[1,2,4,8,16])try{return await Fn(r,t,i,s,n,void 0,o,a)}catch(c){if(!(c instanceof jr)||s===16)throw c}throw new Error("Érosion GPU non convergée.")}async function Fn(r,t,i,n,o,a,s,c){const l=r.device,e=a?void 0:s?.control,u=Cr(t),f=!!t.generalSeed&&Pt(t.generalSeed,h=>h.startsWith("relief-"))!==zn(t.generalSeed),{noise:d,parameters:y,surface:S,original:k}=On(t,i,a||u&&t.relief==="flat"?"hills":o?"mixed":t.relief,u,a?.tuning);let z=wt.get(l);if(!z){z=[],wt.set(l,z);const h=z;l.lost.then(()=>h.forEach(m=>m.destroy()))}const b=!!e&&e.previews!==!1&&i<=un;let p=!!e&&e.previews!==!1,g=0;try{u&&t.procedural&&te(t,"ridged",!1)&&t.erosionTuning?.detail===void 0&&t.procedural.erosionTuning?.detail===void 0&&(y[16]=k[16]);const h=y.slice(0,24),m=h[2],R=h[13],U=h[18],A=a?[1,0,0,.2,1,1,0,0]:Array.from(y.slice(33,41)),H=A.slice();H[4]=1;const M=!a&&A[6]>.5,_=Math.min(n,4),C=h.slice();C[2]=S[0],C[4]=S[1],C[5]=S[2],C[15]=o&&!a?o[13]:S[4],C[18]=S[5],C[22]=S[6];const D=Math.max(1,C[2]/1048),Y=Math.ceil(Math.min((o||a||t.relief==="mixed"?64:32)*n,512)*D),T=!a&&te(t,"phasor",u)?"generationPhasorPack":"packHeight",q=u?"compactInitialize":"initialize",K=!!a||te(t,"surface",!u||t.relief==="canyon")&&(!u||t.relief==="canyon"||S[3]>0),pe=()=>{a||s?.onPhysicalPlan?.(t.erosion>0&&K&&S[3]>0?S[1]:void 0,!o&&t.erosion>0&&(te(t,"regional")||te(t,"regionalFinish"))?h[4]:void 0)},re=t.procedural?.reconstruction&&t.procedural.reconstruction!=="default"?"generationReconstruct":u?"compactReconstruct":"reconstruct",fe=new Set([T,...te(t,"amplitude")?[]:["generationUnitScale"],...te(t,"normalize")?[]:["generationKeepDatum"],...e?["generationPreview"]:[],...!a&&!o&&t.procedural?["generationCut","generationRegionalRead","generationPreview"]:[]]),oe=new Set,X=(...v)=>v.forEach(P=>fe.add(P));f&&!a&&!o&&X("generationCut","generationRegionalRead","generationPreview"),(a||!o&&(f||t.procedural))&&X("seaLandMark","seaMaskGrow");const ke=()=>X("start","clearNext","solveStats","solveTile","receivers","flow","graphInit","graphFinish","thermalFlux","thermalApply","copyHeight","diffuse");a?X("coastLoad","coastResult"):X("percentileInit","histogramClear","histogram","percentileSelect","normalize"),!a&&!o?(X(q,"uplift","bounds",re,"detail"),U>0&&(ke(),X("floodInit","floodCheck","pitInit","pitUnion","pitCompress","pitReduce","pitPour","pitFill","breachInit","breach","breachFinish"),[0,1,2].forEach(v=>oe.add(v)))):o&&!a&&X("volcanicInitial"),t.erosion>0&&K&&(ke(),X("surfaceLoad","surfaceFlowInit","surfaceDelta","surfaceReconstruct"),oe.add(1),oe.add(3),t.relief==="canyon"&&!a&&(X("floodInit","floodCheck","canyonSeed","canyonSpread","canyonApply"),oe.add(0)),M&&(X("floodInit","floodCheck","pitInit","pitUnion","pitCompress","pitReduce","pitPour","breachInit","breach","breachFinish"),oe.add(0))),e&&await e.before("grids",`Budget ×${n} · régional ${m}² · surface ${C[2]}² · sortie ${i}²`);const Ye=performance.now(),ge=await Ln(l,fe,oe,c),we=performance.now()-Ye,Pe=performance.now();c?.("GPU · préparation des buffers d’érosion…",{stage:"gpu-erosion-buffers"});let ze=!1;const ue=(v,P)=>{const B=g++;let F=z[B];return(!F||F.size<v||F.usage!==P)&&(F?.destroy(),F=l.createBuffer({size:v,usage:P}),z[B]=F,ze=!0),F},Ce=v=>{const P=ue(v.byteLength,GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST);return l.queue.writeBuffer(P,0,v),P},Se=t.erosion>0&&K?Math.max(m,C[2]):m,he=i**2,ve=he*4,Le=he*16,me=Math.max(he,m*m)*4;l.pushErrorScope("out-of-memory");const Ue=ue(65536,GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST),Ae=ue(Se**2*112,GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC|GPUBufferUsage.COPY_DST),Ie=ue(Le,GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC|GPUBufferUsage.COPY_DST),He=ue(xt,GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC|GPUBufferUsage.COPY_DST),Ee=ue(me,GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC|GPUBufferUsage.COPY_DST),de=ue(me+1088,GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ),or=ue(Math.ceil(Se/16)**2*8,GPUBufferUsage.STORAGE),mr=l.popErrorScope();if(ze&&await mr)throw p=!0,new la(`WebGPU : mémoire insuffisante pour la source ${i}² et la grille d’érosion ${Se}².`);p||=z.reduce((v,P)=>v+P.size,0)>oa;const Ve=v=>de.mapAsync(GPUMapMode.READ,0,v),sr=v=>de.getMappedRange(0,v),Qe=!a&&!o&&!!(t.procedural||f),gr=Qe&&i<=un,Re=b||Qe;let w=Re?void 0:cn.get(l);if(!Re&&!w&&l.features.has("timestamp-query")){w=l.createQuerySet({type:"timestamp",count:6}),cn.set(l,w);const v=w;l.lost.then(()=>v.destroy())}const x=w?ue(48,GPUBufferUsage.QUERY_RESOLVE|GPUBufferUsage.COPY_SRC):void 0,W=w?ue(48,GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ):void 0,G=(v,P)=>l.createBindGroup({layout:ge.layout,entries:[{binding:0,resource:{buffer:Ue,size:224}},...[Ce(v),Ce(P),Ae,Ie,He,Ee,or].map((B,F)=>({binding:F+1,resource:{buffer:B}}))]});let J=G(d.permutations(),d.gradients());const ne=new Map([[t.seed,J]]),N=v=>{const P={initialize:"relief-noise",reconstruct:"relief-reconstruct",ridged:"relief-detail"}[v];if(!P||!t.generalSeed)return;const B=We(t.generalSeed,P);let F=ne.get(B);if(!F){const ce=Jr.erosion(B,t.width,t.relief,t.erosion,t.motifSize,t.mountainMix);try{F=G(ce.permutations(),ce.gradients())}finally{ce.free()}ne.set(B,F)}J=F},E=new Map;let ae=A;const ie=(v,P)=>{const B=[...P,...v,...ae].join(",");let F=E.get(B);if(F===void 0){if(F=E.size*256,F+224>65536)throw new Error("Too many GPU variants.");E.set(B,F),l.queue.writeBuffer(Ue,F,new Float32Array([...P,...v,...u?St(t,!!a):!o&&!a&&te(t,"phasor",!1)?St(t):o??new Float32Array(16),...ae]))}return F};let V=l.createCommandEncoder();V.clearBuffer(He),a&&V.copyBufferToBuffer(a.source,0,Ie,0,Le);const j=v=>V.beginComputePass(w?{timestampWrites:{querySet:w,beginningOfPassWriteIndex:v,endOfPassWriteIndex:v+1}}:void 0);let L=j(0);const Z=[0,0,1,0,0,0,.6,0];Z[4]=y[32];const ye=[0,0,.95,U*.5,0,0,.5,0];let se=h;const O=(v,P=Z,B=Math.ceil(se[2]**2/256),F=1)=>{L.setPipeline(ge.values.get(v==="solveTile"?`solveTile:${P[1]}`:v)),L.setBindGroup(0,J,[ie(P,se)]),L.dispatchWorkgroups(B,F)},Ne=Math.ceil(he/256),qe=Math.ceil(Ne/l.limits.maxComputeWorkgroupsPerDimension),Q=(v,P=Z)=>O(v,P,Math.ceil(Ne/qe),qe),_e=(v,P,B=!1)=>{const F=Z.slice();F[1]=v,F[7]=B?1:0,O(v===0?"floodInit":"graphInit",F),O("start",F,1);const ce=[0,1].map(xe=>(F[0]=xe,ie(F,se)));for(let xe=0;xe<P;xe++){const fr=[ce[xe&1]];L.setPipeline(ge.values.get("clearNext")),L.setBindGroup(0,J,fr),L.dispatchWorkgroups(1),L.setPipeline(ge.values.get(`solveTile:${v}`)),L.dispatchWorkgroups(Math.ceil(se[2]/16),Math.ceil(se[2]/16))}F[0]=0,O("solveStats",F,1),v===0?(O("floodCheck",F,1),O("receivers")):O("graphFinish",F)},Je=(v=Z,P=!0)=>{O("pitInit");for(let B=0;B<8*_+Math.ceil(Math.log2(Math.max(1,se[2]/1048)));B++)O("pitUnion"),O("pitCompress");for(const B of P?["pitReduce","pitPour","pitFill"]:["pitReduce","pitPour"])O(B,v)},Er=v=>{if(v<=0)return;const P=Z.slice();P[6]=v,O("breachInit"),O("breach",P),O("breachFinish")},pt=(v,P=Z)=>{if(!(se===h&&t.procedural?.regionalThermal===!1))for(let B=0;B<v;B++)for(const F of["thermalFlux","thermalApply","copyHeight"])O(F,P)},Kr=(v,P=Z)=>{if(se===h&&t.procedural?.regionalDiffusion===!1)return;const B=P.slice();B[3]=v,O("diffuse",B),O("copyHeight",B)},$t=v=>{const P=mi(gi({surfaceSteps:S[3],surfaceCell:S[1],regionalCell:h[4],sourceCell:h[11],warp:A[5]*Math.min(16*h[3],h[4]*.9)}),t.width);if(P===void 0)return;const B=Z.slice();B[7]=v,v===0?O("seaLandMark",B):Q("seaLandMark",B),B[5]=P,O("seaMaskGrow",B,2)},Wt=v=>{const P=Z.slice();P[4]=v,O("percentileInit",P,1);for(const B of[24,16,8,0])P[5]=B,O("histogramClear",P,1),Q("histogram",P),O("percentileSelect",P,1)},Yt=async(v,P,B)=>{if(!e)return;if(!b){await e.after(v,void 0,B);return}if(P!==3){const fr=Z.slice();fr[7]=P,Q("generationPreview",fr)}L.end(),V.copyBufferToBuffer(Ee,0,de,0,ve),V.copyBufferToBuffer(He,0,de,ve,1088),l.queue.submit([V.finish()]),await Ve(ve+1088);const F=sr(ve+1088),ce=new Uint32Array(F,ve,272)[2],xe=new Float32Array(F,0,he).slice();if(de.unmap(),ce)throw new jr("Érosion GPU non convergée pendant une étape.");if(!xe.every(Number.isFinite))throw new Error("Champ GPU intermédiaire invalide.");await e.after(v,xe,B),V=l.createCommandEncoder(),L=j(0)},vr=ut(t),ri=st(t);let Oe=gr?kr.get(l):void 0;if(gr&&!Oe){Oe=new Map,kr.set(l,Oe),ct.add(l);const v=Oe;l.lost.then(()=>{v.forEach(qr),v.clear(),ct.delete(l)})}const Rr=v=>`${n}|${ri.get(v)}`;let lr=0;for(;Oe&&lr<vr.length&&Oe.get(vr[lr])?.key===Rr(vr[lr]);)lr++;if(Oe)for(const v of[...vr.slice(lr),"phasor"]){const P=Oe.get(v);P&&(v!=="phasor"||P.key!==Rr(v)||lr<vr.length)&&(qr(P),Oe.delete(v))}const ti=v=>{L.end(),v.nodes&&V.copyBufferToBuffer(v.nodes,0,Ae,0,v.nodes.size),v.fine&&V.copyBufferToBuffer(v.fine,0,Ie,0,v.fine.size),V.copyBufferToBuffer(v.control,0,He,0,xt),L=j(0)},ni=(v,P)=>{if(!Oe)return;L.end();const B=(ce,xe=ce.size)=>{const fr=l.createBuffer({size:xe,usage:GPUBufferUsage.COPY_SRC|GPUBufferUsage.COPY_DST});return V.copyBufferToBuffer(ce,0,fr,0,xe),fr},F=Oe.get(v);F&&qr(F),Oe.set(v,{key:Rr(v),kind:P,...P===0?{nodes:B(Ae,m*m*112)}:{fine:B(Ie,Le)},control:B(He,xt)}),l.queue.submit([V.finish()]),V=l.createCommandEncoder(),L=j(0)},ii=async(v,P)=>{if(!e)return;if(!b){e.cached?await e.cached(v):(await e.before(v),await e.after(v));return}const B=Z.slice();B[7]=P.kind,Q("generationPreview",B),L.end(),V.copyBufferToBuffer(Ee,0,de,0,ve),l.queue.submit([V.finish()]),await Ve(ve);const F=new Float32Array(sr(ve),0,he).slice();de.unmap(),e.cached?await e.cached(v,F):(await e.before(v),await e.after(v,F)),V=l.createCommandEncoder(),L=j(0)},er=async(v,P,B)=>{const F=vr.indexOf(v),ce=Oe?.get(v);if(ce&&F>=0&&F<lr){(b||F===lr-1)&&ti(ce),await ii(v,ce);return}await e?.before(v),N(v),await B(),ni(v,P),await Yt(v,P)},ai=t.procedural?.coastAfter??"initialize",yr=async(v,P)=>{!Qe||v!==ai||await er("coastCut",P===4?5:P,async()=>{if(!ot(t,"coastCut"))return;const B=Z.slice();B[7]=P,P===0?O("generationRegionalRead",B,Math.ceil(m*m/256)):Q("generationPreview",B),L.end();const F=P===0?m*m:he;V.copyBufferToBuffer(Ee,0,de,0,F*4),l.queue.submit([V.finish()]),await Ve(F*4);const ce=new Float32Array(sr(F*4),0,F).slice();de.unmap();const xe=$i(Lt,We(t.generalSeed??t.seed,"relief-coast-cut"),t.width,y[3]*2400,y[12],t.coastMask,t.islandMode??"island",P===0?m:i,P===0?h[5]:0,P===0?h[4]:h[11],ce,hr(t));l.queue.writeBuffer(Ee,0,xe),V=l.createCommandEncoder(),L=j(0),P===0?O("generationCut",B,Math.ceil(m*m/256)):Q("generationCut",B),$t(P)})};e&&await e.after("grids",void 0,`Budget ×${n} · régional ${m}² · surface ${C[2]}² · ${(z.reduce((v,P)=>v+P.size,0)/1048576).toFixed(1)} Mio`),c?.(`GPU · encodage de ${R} cycles de relief et ${S[3]} passes d’érosion…`,{stage:"gpu-erosion-encode"}),a?(se=C,Q("coastLoad"),$t(2)):o?(e&&await e.before("initialize"),se=C,Q("volcanicInitial"),e&&await Yt("initialize",2)):(await er("initialize",0,()=>{O(q)}),await yr("initialize",0),await er("regional",0,()=>{for(let v=0;v<(te(t,"regional")?R:0);v++){if(O("uplift"),U>0){_e(0,64*_),Je(),O("flow"),Er(A[1]),_e(1,128*_),_e(2,128*_),pt(3);const P=h[17]*3*U;for(let B=0;B<Math.floor(P);B++)Kr(.5);P%1>0&&Kr(.5*(P%1))}O("bounds")}}),await er("regionalFinish",0,()=>{const v=Z.slice();if(v[7]=1,O("bounds",v),U>0&&te(t,"regionalFinish")){pt(4,ye);for(let P=0;P<6;P++)_e(0,64*_),Je(ye),O("flow"),Er(A[2]);Kr(U*.5,ye)}}),await yr("regionalFinish",0),await er("reconstruct",1,()=>{const v=Z.slice();v[7]=t.procedural?.reconstruction==="bspline"?1:0,Q(re,v)}),await er("amplitude",4,()=>{te(t,"amplitude")?Wt(0):O("generationUnitScale",Z,1)}),await yr("amplitude",4),await er("ridged",2,()=>{Q("detail")}),await yr("ridged",2)),L.end(),L=j(2),await er("surface",2,()=>{if(t.erosion>0&&K){if(se=C,ae=H,O("surfaceLoad"),t.relief==="canyon"&&!a){const v=Math.ceil(128*_*D);_e(0,v),O("flow"),_e(1,v),O("canyonSeed");let P=0;const B=[];for(let ce=2**(Math.ceil(Math.log2(C[2]))-1);ce>=1;ce/=2)B.push(ce);B.push(1,1);for(const ce of B){const xe=Z.slice();xe[0]=P,xe[1]=ce,O("canyonSpread",xe),P=1-P}const F=Z.slice();F[0]=P,O("canyonApply",F)}for(let v=0;v<S[3];v++)M?(_e(0,Y),Je(Z,!1),O("flow"),Er(A[7])):(O("surfaceFlowInit"),O("receivers"),O("flow")),_e(1,Y,!0),_e(3,Y,!0),pt(1),Kr(S[7]);O("surfaceDelta"),Q("surfaceReconstruct")}}),await yr("surface",2),L.end(),L=j(4),await er("normalize",1,()=>{a?Q("coastResult"):te(t,"normalize")?(Wt(1),Q("normalize")):Q("generationKeepDatum")}),await yr("normalize",1);let Nr=nt.get(l);Nr||(Nr=new Ft,nt.set(l,Nr));const Br=gr?Nr.get("phasor",Rr("phasor")):void 0;if(Br)return L.end(),l.queue.submit([V.finish()]),e?.cached?await e.cached("phasor",b?Br:void 0):(await e?.before("phasor"),await e?.after("phasor",Br)),pe(),Br;Br||await e?.before("phasor"),Q(T),L.end();const Tr=ve;V.copyBufferToBuffer(Ee,0,de,0,Tr),V.copyBufferToBuffer(He,0,de,Tr,1088),w&&x&&W&&(V.resolveQuerySet(w,0,6,x,0),V.copyBufferToBuffer(x,0,W,0,48));const oi=V.finish(),si=performance.now()-Pe;c?.(a?"GPU · calcul de l’érosion côtière…":"GPU · calcul du relief et de l’érosion…",{stage:"gpu-erosion-run"});const li=performance.now();l.queue.submit([oi]);const ci=l.queue.onSubmittedWorkDone().then(()=>c?.("GPU · lecture et validation des altitudes…",{stage:"gpu-readback"}));await Promise.all([Ve(Tr+1088),W?.mapAsync(GPUMapMode.READ),ci]);const ui=performance.now()-li,fi=performance.now(),Vt=sr(Tr+1088),ht=new Uint32Array(Vt,Tr,272),di=Array.from(ht.slice(267,271)),mt={factor:n,sourceSize:i,coarseSize:m,surfaceSize:C[2],pipelineMs:we,encodeMs:si,submitReadbackMs:ui,unpackMs:0,maxSolveSteps:di,allocatedBytes:z.reduce((v,P)=>v+P.size,0)};if(W){const v=new BigUint64Array(W.getMappedRange());mt.gpuStagesMs={coarse:Number(v[1]-v[0])/1e6,surface:Number(v[3]-v[2])/1e6,normalization:Number(v[5]-v[4])/1e6},W.unmap()}if(s&&(s.profiles??=[]).push(mt),ht[2]!==0)throw de.unmap(),new jr(`Érosion GPU non convergée (${ht[2]} cellules/étapes, budget ×${n}).`);const Lr=new Float32Array(Vt,0,he).slice();de.unmap(),mt.unpackMs=performance.now()-fi;const pi=a||Qe&&ot(t,"coastCut")?-1/0:.3-1e-7;for(let v=0;v<he;v++)if(!Number.isFinite(Lr[v])||Lr[v]<pi)throw new Error("Champ GPU invalide.");return pe(),gr&&Nr.put("phasor",Rr("phasor"),Lr),e&&await e.after("phasor",b?Lr:void 0,"Sortie GPU lue et validée"),Lr}catch(h){throw h instanceof jr&&(kr.get(l)?.forEach(qr),kr.get(l)?.clear(),nt.delete(l)),h}finally{d.free(),z.forEach(h=>{h.mapState!=="unmapped"&&h.unmap(),p&&h.destroy()}),p&&wt.delete(l)}}const ga=`// Physical flood levels and routing potential are distinct: flats stay flat.\r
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
`,va=["reset","initialize","clearNext","solveTile","receivers","accumulateCopy","accumulateScatter","finish"],dn=new WeakMap,pn=new WeakMap;function ya(r){let t=dn.get(r);return t||(t=(async()=>{const i=r.createBindGroupLayout({entries:[{binding:0,visibility:GPUShaderStage.COMPUTE,buffer:{type:"uniform",hasDynamicOffset:!0,minBindingSize:32}},...[1,2].map(l=>({binding:l,visibility:GPUShaderStage.COMPUTE,buffer:{type:"read-only-storage"}})),...[3,4,5].map(l=>({binding:l,visibility:GPUShaderStage.COMPUTE,buffer:{type:"storage"}}))]}),n=r.createShaderModule({code:ga}),a=(await n.getCompilationInfo()).messages.filter(l=>l.type==="error");if(a.length)throw new Error(`Hydrologie WGSL : ${a.map(l=>`${l.lineNum}: ${l.message}`).join(`
`)}`);const s=r.createPipelineLayout({bindGroupLayouts:[i]}),c=await Promise.all(va.map(async l=>[l,await r.createComputePipelineAsync({layout:s,compute:{module:n,entryPoint:l}})]));return{layout:i,values:new Map(c)}})(),dn.set(r,t)),t}function wa(r){let t=2166136261;for(let i=0;i<r.length;i++)t=Math.imul(t^r.charCodeAt(i),16777619);return t>>>0}function xa(r,t,i){const n=new Uint32Array(r.length);if(!i)return{mask:n,count:0};const o=new Uint8Array(r.length),a=new Uint32Array(r.length);let s=0,c=0,l=0;const e=f=>{o[f]===0&&r[f]<=0&&(o[f]=1,a[c++]=f)},u=f=>{if(o[f]!==0||r[f]>0)return;s=0,c=0,e(f);let d=!1;for(;s<c;){const y=a[s++],S=y%t,k=Math.floor(y/t);d||=S+1<t&&k+1<t&&r[y+1]<=0&&r[y+t]<=0&&r[y+t+1]<=0;for(let z=-1;z<=1;z++){const b=k+z;if(!(b<0||b>=t))for(let p=-1;p<=1;p++){const g=S+p;g>=0&&g<t&&e(b*t+g)}}}if(d){for(let y=0;y<c;y++)n[a[y]]=1;l+=c}};for(let f=0;f<t;f++)u(f),u((t-1)*t+f);for(let f=1;f+1<t;f++)u(f*t),u(f*t+t-1);return{mask:n,count:l}}class ba{constructor(t,i,n){this.device=t,this.n=i,this.program=n,this.buffers=[],this.pending=Promise.resolve();const o=i*i,a=(c,l)=>{const e=t.createBuffer({size:c,usage:l});return this.buffers.push(e),e};this.uniform=a(512,GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST),this.source=a(o*4,GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST),this.sea=a(o*4,GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST);const s=a(o*48,GPUBufferUsage.STORAGE);this.control=a(16,GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC),this.output=a(o*16,GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC),this.readback=a(o*16+16,GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ),this.statusReadback=a(16,GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ),this.group=t.createBindGroup({layout:n.layout,entries:[{binding:0,resource:{buffer:this.uniform,size:32}},...[this.source,this.sea,s,this.control,this.output].map((c,l)=>({binding:l+1,resource:{buffer:c}}))]}),t.lost.then(()=>this.buffers.forEach(c=>c.destroy()))}run(t,i,n,o){const a=this.pending.then(()=>this.execute(t,i,n,o));return this.pending=a.then(()=>{},()=>{}),a}async execute(t,i,n,o){const a=performance.now(),s=this.n,c=s*s,l=i/s,e=xa(t,s,o),u=performance.now()-a,f=this.device;f.queue.writeBuffer(this.source,0,t),f.queue.writeBuffer(this.sea,0,e.mask);for(let T=0;T<2;T++){const q=new ArrayBuffer(32);new Uint32Array(q,0,4).set([s,wa(n),T,o?1:0]),new Float32Array(q,16,4).set([l,l*l,Math.max(.1,l*.1),0]),f.queue.writeBuffer(this.uniform,T*256,q)}const d=(T,q,K=0)=>{T.setPipeline(this.program.values.get(q)),T.setBindGroup(0,this.group,[K*256]),q==="solveTile"?T.dispatchWorkgroups(Math.ceil(s/16),Math.ceil(s/16)):T.dispatchWorkgroups(q==="reset"||q==="clearNext"?1:Math.ceil(c/256))},y=performance.now(),S=f.createCommandEncoder(),k=S.beginComputePass();d(k,"reset"),d(k,"initialize"),k.end(),f.queue.submit([S.finish()]);let z=0,b=!1,p=32;const g=Math.max(256,s);for(;z<g;){const T=f.createCommandEncoder(),q=T.beginComputePass();for(let pe=0;pe<p;pe++){const re=z+pe&1;d(q,"clearNext",re),d(q,"solveTile",re)}q.end(),T.copyBufferToBuffer(this.control,0,this.statusReadback,0,16),f.queue.submit([T.finish()]),z+=p,p=Math.min(p*2,128),await this.statusReadback.mapAsync(GPUMapMode.READ);const K=new Uint32Array(this.statusReadback.getMappedRange())[0];if(this.statusReadback.unmap(),K===0){b=!0;break}}if(!b)throw new Error(`Drainage hydrique GPU non convergé après ${z} passes (${s}²) ; repli CPU requis.`);const h=f.createCommandEncoder(),m=h.beginComputePass();d(m,"receivers");const R=Math.ceil(Math.log2(c));for(let T=0;T<R;T++){const q=T&1;d(m,"accumulateCopy",q),d(m,"accumulateScatter",q)}d(m,"finish",R&1),m.end();const U=c*16;h.copyBufferToBuffer(this.output,0,this.readback,0,U),h.copyBufferToBuffer(this.control,0,this.readback,U,16),f.queue.submit([h.finish()]),await this.readback.mapAsync(GPUMapMode.READ);const A=performance.now()-y,H=performance.now();let M,_,C,D;try{const T=this.readback.getMappedRange(),q=new Uint32Array(T,U,4);if(q[2]!==0||q[3]!==c-e.count)throw new Error(`Drainage hydrique GPU invalide (${q[2]} erreurs, ${q[3]}/${c-e.count} cellules drainées) ; repli CPU requis.`);const K=new Float32Array(T,0,c*4),pe=new Uint32Array(T,0,c*4);M=new Float32Array(c),_=new Uint32Array(c),C=new Float32Array(c),D=new Float32Array(c);for(let re=0;re<c;re++)M[re]=K[re*4],_[re]=pe[re*4+1],C[re]=K[re*4+2],D[re]=K[re*4+3]}finally{this.readback.unmap()}const Y=new Uint8Array(e.mask);return{filled:M,receivers:_,accumulation:C,potential:D,seaMask:Y,preprocessingMs:u,computeMs:A,readbackMs:performance.now()-H,floodPasses:z}}}async function ka(r,t,i,n,o=!1){if(![256,512,1024].includes(i)||r.length!==i*i||!Number.isFinite(t)||t<=0||!r.every(Number.isFinite))throw new Error("Grille hydrique GPU invalide.");const a=await ft();if(!a||a.lost)throw new Error("WebGPU indisponible pour l’hydrologie ; repli CPU requis.");const s=await ya(a.device);if(a.lost)throw new Error("Device WebGPU perdu pendant la préparation hydrique ; repli CPU requis.");let c=pn.get(a.device);c||(c=new Map,pn.set(a.device,c));let l=c.get(i);return l||(l=new ba(a.device,i,s),c.set(i,l)),l.run(r,t,n,o)}const hn=new WeakMap;function Sa(r){const t=hn.get(r);if(t)return t;const i=new Float32Array(r.baseHeight.length),n=[],o=p=>r.drainageHeight[p]<r.rawDrainageHeight[p]&&r.surfaceHeight[p]<r.baseHeight[p];let a=!1;for(let p=0;p<i.length;p++){const g=o(p);g&&n.push(p),i[p]=g?0:r.surfaceHeight[p]-r.baseHeight[p],a||=i[p]!==0}const s=256,c=r.width/s,l=new Map,e=[],u=r.riverPoints,f=new Map,d=[],y=r.resolution,S=r.width/y,k=p=>Math.min(S*2,Math.max(S*.5,(r.baseHeight[p]-r.surfaceHeight[p])*1.4)),z=p=>((Math.imul(p^2654435769,2246822507)>>>8)/16777216-.5)*.6;for(const p of n){const g=p%y,h=Math.floor(p/y),m=(g+.5)*S,R=(h+.5)*S,U=[];for(let A=-1;A<=1;A++)for(let H=-1;H<=1;H++){const M=g+H,_=h+A,C=_*y+M;if(!H&&!A||M<0||_<0||M>=y||_>=y)continue;const D=o(C);(D&&C>p||!D&&r.basins[C]&&r.surfaceHeight[C]<=r.surfaceHeight[p])&&U.push(C)}U.length||U.push(p);for(const A of U){const H=(A%y+.5)*S,M=(Math.floor(A/y)+.5)*S,_=d.length,C=k(p),D=k(A),Y=z(p),T=Math.max(C,D)*(1+Math.abs(Y));d.push({a:p,b:A,ra:C,rb:D,skew:Y});const q=Me(Math.min(m,H)-T,c,s),K=Me(Math.max(m,H)+T,c,s),pe=Me(Math.min(R,M)-T,c,s),re=Me(Math.max(R,M)+T,c,s);for(let fe=pe;fe<=re;fe++)for(let oe=q;oe<=K;oe++){const X=fe*s+oe,ke=f.get(X);ke?ke.push(_):f.set(X,[_])}}}if(r.incision>0)for(let p=0;p<r.riverCount;p++)for(let g=r.riverOffsets[p];g+1<r.riverOffsets[p+1];g++){const h=g+1,m=Math.max(u[g*4+2],u[h*4+2])*.65+.5,R=e.length;e.push({a:g,b:h,estuary:r.riverMeta[p*6+5]});const U=Me(Math.min(u[g*4],u[h*4])-m,c,s),A=Me(Math.max(u[g*4],u[h*4])+m,c,s),H=Me(Math.min(u[g*4+1],u[h*4+1])-m,c,s),M=Me(Math.max(u[g*4+1],u[h*4+1])+m,c,s);for(let _=H;_<=M;_++)for(let C=U;C<=A;C++){const D=_*s+C,Y=l.get(D);Y?Y.push(R):l.set(D,[R])}}const b={delta:i,hasDelta:a,hasSea:r.basins.includes(0),buckets:l,segments:e,bucketSize:c,side:s,notchBuckets:f,notches:d};return hn.set(r,b),b}const Me=(r,t,i)=>Math.max(0,Math.min(i-1,Math.floor(r/t)));function mn(r,t,i,n,o){const a=new Int32Array(i*4),s=new Float64Array(i*4);for(let c=0;c<i;c++){const l=Math.max(0,Math.min(o-1,(r+(c+.5)*t)/n-.5)),e=Math.floor(l),u=l-e,f=1-u;for(let d=0;d<4;d++)a[c*4+d]=Math.max(0,Math.min(o-1,e+d-1));s.set([f**3/6,(3*u**3-6*u*u+4)/6,(-3*u**3+3*u*u+3*u+1)/6,u**3/6],c*4)}return{indices:a,weights:s}}function Gn(r,t,i=!0){const n=r.resolution,o=r.width/n,a=Sa(t);if(!a.hasDelta&&!a.segments.length&&!a.notches.length)return;const s=i?new Float32Array(n*n):void 0;if(a.hasDelta){const g=t.resolution,h=t.width/g,m=mn(r.x,o,n,h,g),R=mn(r.y,o,n,h,g),U=R.indices[0],A=R.indices[R.indices.length-1],H=new Float64Array((A-U+1)*n);for(let M=U;M<=A;M++){const _=M*g,C=(M-U)*n;for(let D=0;D<n;D++){const Y=D*4;H[C+D]=a.delta[_+m.indices[Y]]*m.weights[Y]+a.delta[_+m.indices[Y+1]]*m.weights[Y+1]+a.delta[_+m.indices[Y+2]]*m.weights[Y+2]+a.delta[_+m.indices[Y+3]]*m.weights[Y+3]}}for(let M=0;M<n;M++)for(let _=0;_<n;_++){const C=M*4;let D=H[(R.indices[C]-U)*n+_]*R.weights[C]+H[(R.indices[C+1]-U)*n+_]*R.weights[C+1]+H[(R.indices[C+2]-U)*n+_]*R.weights[C+2]+H[(R.indices[C+3]-U)*n+_]*R.weights[C+3];if(D>0&&a.hasSea&&r.height[M*n+_]<=0){const Y=Math.max(0,Math.min(g-1,Math.floor((r.x+(_+.5)*o)/h))),T=Math.max(0,Math.min(g-1,Math.floor((r.y+(M+.5)*o)/h))),q=T*g+Y;(!t.basins[q]||t.baseHeight[q]>=0)&&(D=0)}s&&(s[M*n+_]=D),r.height[M*n+_]+=D}}const c=new Set,{bucketSize:l,side:e}=a;for(let g=Me(r.y,l,e);g<=Me(r.y+r.width,l,e);g++)for(let h=Me(r.x,l,e);h<=Me(r.x+r.width,l,e);h++)for(const m of a.buckets.get(g*e+h)??[])c.add(m);const u=new Float32Array(n*n),f=t.riverPoints,d=(g,h)=>Math.max(0,Math.min(n-1,Math.floor((g-h)/o))),y=new Set;for(let g=Me(r.y,l,e);g<=Me(r.y+r.width,l,e);g++)for(let h=Me(r.x,l,e);h<=Me(r.x+r.width,l,e);h++)for(const m of a.notchBuckets.get(g*e+h)??[])y.add(m);const S=t.resolution,k=t.width/S,z=k*.25;for(const g of y){const{a:h,b:m,ra:R,rb:U,skew:A}=a.notches[g],H=Math.max(R,U)*(1+Math.abs(A)),M=(h%S+.5)*k,_=(Math.floor(h/S)+.5)*k,C=(m%S+.5)*k,D=(Math.floor(m/S)+.5)*k,Y=C-M,T=D-_,q=Y*Y+T*T,K=Math.min(M,C)-H,pe=Math.max(M,C)+H,re=Math.min(_,D)-H,fe=Math.max(_,D)+H;if(pe<r.x||K>r.x+r.width||fe<r.y||re>r.y+r.width)continue;const oe=Math.abs(T)>1e-12,X=oe?H*Math.sqrt(q)/Math.abs(T):0;for(let ke=d(re,r.y);ke<=d(fe,r.y);ke++){const Ye=r.y+(ke+.5)*o,ge=oe?M+Y*(Ye-_)/T:0,we=oe?Math.max(K,ge-X):K,Pe=oe?Math.min(pe,ge+X):pe;if(!(we>Pe||Pe<r.x||we>r.x+r.width))for(let ze=d(we,r.x);ze<=d(Pe,r.x);ze++){const ue=r.x+(ze+.5)*o,Ce=q?Math.max(0,Math.min(1,((ue-M)*Y+(Ye-_)*T)/q)):0,Se=Math.hypot(ue-M-Y*Ce,Ye-_-T*Ce),he=z+(R+(U-R)*Ce-z)*(1+A*Math.sign((ue-M)*T-(Ye-_)*Y));if(Se>=he)continue;const ve=Math.max(0,(Se-z)/(he-z)),Le=1-ve*ve*(3-2*ve),me=t.surfaceHeight[h]+(t.surfaceHeight[m]-t.surfaceHeight[h])*Ce,Ue=ke*n+ze;u[Ue]=Math.max(u[Ue],Math.max(0,r.height[Ue]-me)*Le)}}}for(const g of c){const{a:h,b:m,estuary:R}=a.segments[g],U=f[h*4],A=f[h*4+1],H=f[m*4],M=f[m*4+1],_=f[h*4+2],C=f[m*4+2],D=f[h*4+3],Y=f[m*4+3],T=Math.max(Math.max(_,C)*.65,.5),q=H-U,K=M-A,pe=q*q+K*K,re=Math.min(U,H)-T,fe=Math.max(U,H)+T,oe=Math.min(A,M)-T,X=Math.max(A,M)+T;if(fe<r.x||re>r.x+r.width||X<r.y||oe>r.y+r.width)continue;const ke=d(oe,r.y),Ye=d(X,r.y),ge=Math.abs(K)>1e-12,we=ge?T*Math.hypot(q,K)/Math.abs(K):0;for(let Pe=ke;Pe<=Ye;Pe++){const ze=r.y+(Pe+.5)*o,ue=ge?U+q*(ze-A)/K:0,Ce=ge?Math.max(re,ue-we):re,Se=ge?Math.min(fe,ue+we):fe;if(Ce>Se||Se<r.x||Ce>r.x+r.width)continue;const he=d(Ce,r.x),ve=d(Se,r.x);for(let Le=he;Le<=ve;Le++){const me=r.x+(Le+.5)*o,Ue=Math.max(0,Math.min(1,((me-U)*q+(ze-A)*K)/Math.max(pe,.001))),Ae=_+(C-_)*Ue,Ie=D+(Y-D)*Ue,He=Math.hypot(me-U-q*Ue,ze-A-K*Ue),Ee=Math.max(0,1-He/Math.max(Ae*.65,.5))**2;if(!Ee)continue;const de=Math.max(.35,Math.min(12,Ae*.11))*t.incision,or=Pe*n+Le,mr=Math.max(0,Math.min(de*2+.75,r.height[or]-(Ie-de)))*Ee*(R>1&&Ie<de?1.15:1);u[or]=Math.max(u[or],mr)}}}let b=1/0,p=-1/0;for(let g=0;g<n*n;g++)r.height[g]-=u[g],s&&(s[g]-=u[g]),b=Math.min(b,r.height[g]),p=Math.max(p,r.height[g]);if(s)for(let g=0;g<n;g++)for(let h=0;h<n;h++){const m=g*n+h,R=Math.max(0,h-1),U=Math.min(n-1,h+1),A=Math.max(0,g-1),H=Math.min(n-1,g+1),M=s[g*n+U]-s[g*n+R],_=s[H*n+h]-s[A*n+h];if(M===0&&_===0)continue;const C=Math.max(1e-6,r.normalZ[m]),D=-r.normalX[m]/C+M/((U-R)*o||o),Y=-r.normalY[m]/C+_/((H-A)*o||o),T=Math.hypot(D,Y,1);r.normalX[m]=-D/T,r.normalY[m]=-Y/T,r.normalZ[m]=1/T}r.minHeight=b,r.maxHeight=p}const kt=new Float32Array(0);function gn(r,t){const i={...r,normalX:kt,normalY:kt,normalZ:kt};Gn(i,t,!1),r.minHeight=i.minHeight,r.maxHeight=i.maxHeight}const Qa={enabled:!0,main:"auto",density:1,coastalStreams:1,wetness:1,lakes:"auto",meanders:"natural",meanderIntensity:1,estuary:"auto",widthScale:1,incision:1,minLakeArea:1e5,minLakeDepth:1,resolution:512,compute:"auto",lakeAbundance:.8,lakeCoverage:.05,maxLakeArea:.02,depressionPolicy:"auto",maxBreachDepth:12,maxBreachLength:1e3,engine:"rust",erosionEnabled:!0,showErosion:!0,condMode:"both",condStrength:2,condDepth:8,condLength:3e3,condBanks:"valley",headwaters:!0,minRiverLength:400,riverArea:0,lakeDepth:1,lakeArea:10,riverMode:"vector",flatSlope:1,sinuosity:1.8,vectorWidth:3,vectorResolution:1024,balance:!0,braiding:1,anabranching:!0,terrainInfluence:!0,avulsions:!0,confluence:"climate",deltas:!0},it=r=>r.lakes==="none"||!(r.lakeAbundance>0&&r.lakeCoverage>0&&r.maxLakeArea>0),_a=(r,t)=>r.riverArea>0?r.riverArea:Math.max(.02,.003*(t/1e3)**2);class It{constructor(t,i,n,o,a,s){this.engine=t,this.baseHeight=i,this.backend=n,this.backendReason=o,this.drainageMs=a,this.gpu=s}static async create(t,i,n,o,a,s){const c=performance.now();let l,e,u;if(a!=="cpu")try{const d=await ka(o,i,n,t,s);l=Zt.with_drainage(t,i,n,o,s,d.filled,d.receivers,d.accumulation),u=d}catch(d){e=`GPU hydrology unavailable: ${d instanceof Error?d.message:String(d)}`}const f=l?"gpu-f32":"cpu";return l??=new Zt(t,i,n,o,s),new It(l,o,f,e,performance.now()-c,u)}generate(t,i,n=0){const o=performance.now(),a=this.engine.generate(t.main,t.density,t.wetness,it(t)?"none":t.lakes,t.meanders,t.meanderIntensity,t.estuary,t.widthScale,t.incision,t.minLakeArea,t.lakeAbundance,t.lakeCoverage,t.maxLakeArea,t.depressionPolicy,t.maxBreachDepth,t.maxBreachLength,t.minLakeDepth,i.temperature,i.precipitation,t.coastalStreams,n);try{const s=a.stage_ms,c=a.stage_labels?Object.fromEntries(a.stage_labels.split(",").map((b,p)=>[b,s[p]])):void 0,l=a.basins;let e=0,u=0;for(const b of l)e=Math.max(e,b),b&&u++;const f=a.river_offsets,d=a.lake_meta,y=a.lake_closed;let S=0;for(let b=2;b<d.length;b+=6)S+=d[b];const k=a.river_meta;let z=!1;for(let b=4;b<k.length;b+=6)z||=(k[b]&2)!==0;return{width:a.width,resolution:a.resolution,receivers:a.receivers,accumulation:a.accumulation,basins:l,rawReceivers:a.raw_receivers??a.receivers,rawAccumulation:a.raw_accumulation??a.accumulation,rawBasins:a.raw_basins??l,flatLabels:a.flat_labels??new Uint32Array(l.length),flatRank:a.flat_rank??new Uint32Array(l.length),externalInflowArea:a.external_inflow_area??0,rawFilled:a.raw_filled??a.filled,rawDrainageHeight:a.raw_drainage_height??a.drainage_height,breachCount:a.breach_count??0,breachCutVolumeM3:a.breach_cut_volume_m3??0,avoidedFillVolumeM3:a.avoided_fill_volume_m3??0,filled:a.filled,lakeDepth:a.lake_depth,lakeLabels:a.lake_labels,baseHeight:this.baseHeight,drainageHeight:a.drainage_height,surfaceHeight:a.surface_height,adjustedHeight:a.adjusted_height,riverPoints:a.river_points,riverOffsets:f,riverMeta:k,riverFlare:a.river_flare,lakePoints:a.lake_points,lakeOffsets:a.lake_offsets,lakeMeta:d,lakeRingMeta:a.lake_ring_meta,lakeClosed:y,waterField:a.water_field,closedLakeCount:y.reduce((b,p)=>b+p,0),nodePoints:a.node_points,nodeMeta:a.node_meta,riverCount:f.length-1,lakeCount:d.length/6,basinCount:e,lakeFraction:S/Math.max(1,u*(a.width/a.resolution)**2),incision:t.incision,backend:this.backend,backendReason:[this.backendReason,this.backend==="gpu-f32"&&t.lakes==="some"?"Lake layout and associated drainage completed in Rust.":void 0,["stream","river","major"].includes(t.main)&&!z?"No suitable land inflow: the main channel is limited to its local watershed.":void 0].filter(Boolean).join(" · ")||void 0,drainageMs:this.drainageMs,vectorMs:performance.now()-o,stageMs:c,generationMs:this.drainageMs+performance.now()-o,routingPotential:t.lakes==="some"?void 0:this.gpu?.potential,seaMask:this.gpu?.seaMask,gpuComputeMs:this.gpu?.computeMs,gpuReadbackMs:this.gpu?.readbackMs,gpuFloodPasses:this.gpu?.floodPasses}}finally{a.free()}}dispose(){this.engine.free()}}const In="magna-urbis-neural-models-v1",Ur=["coarse","base","decoder"];class Te extends Error{constructor(t,i,n){super(i,n),this.code=t}}function Rt(r){const t=r;if(!t||typeof t.profile!="string"||!/^[a-f0-9]{64}$/.test(t.runtimeSha256))throw new Te("manifest","Invalid neural model manifest.");if(t.runtimeJsSha256!==void 0&&!/^[a-f0-9]{64}$/.test(t.runtimeJsSha256))throw new Te("manifest","Invalid neural runtime manifest.");for(const i of Ur){const n=t.models?.[i];if(!n||!/^[\w.-]+$/.test(n.file)||!Number.isSafeInteger(n.bytes)||n.bytes<=0||!/^[a-f0-9]{64}$/.test(n.sha256))throw new Te("manifest",`Invalid ${i} model manifest.`);if(n.chunks!==void 0&&(!Array.isArray(n.chunks)||!n.chunks.length||n.chunks.some(o=>!o||!/^[\w.-]+$/.test(o.file)||!Number.isSafeInteger(o.bytes)||o.bytes<=0||o.bytes>=5e7||!/^[a-f0-9]{64}$/.test(o.sha256))||new Set(n.chunks.map(o=>o.file)).size!==n.chunks.length||n.chunks.reduce((o,a)=>o+a.bytes,0)!==n.bytes))throw new Te("manifest",`Invalid ${i} model chunks.`)}return t}async function Ar(r=!0){try{if(!globalThis.caches)throw new Error("Cache Storage unavailable");return await caches.open(In)}catch(t){if(r)throw new Te("storage","Cannot access browser model storage.",{cause:t})}}async function dt(r,t){const i=new URL("models/manifest.json",r),n=await Ar(!1),o=AbortSignal.timeout(15e3);try{const a=await fetch(i,{cache:"no-cache",signal:t?AbortSignal.any([t,o]):o});if(!a.ok)throw new Error(`HTTP ${a.status}`);const s=Rt(await a.json());return await n?.put(i,new Response(JSON.stringify(s),{headers:{"Content-Type":"application/json"}})).catch(()=>{}),{manifest:s,offline:!1}}catch(a){t?.throwIfAborted();const s=await n?.match(i);if(s)return{manifest:Rt(await s.json()),offline:!0};throw new Te("manifest","Neural model catalogue unavailable on this address.",{cause:a})}}const Ht=r=>Ur.map(t=>r.models[t].sha256).join(":");function qt(r,t){const i=new URL(`models/${t.file}`,r);return i.searchParams.set("sha256",t.sha256),i.href}function Hn(r,t,i,n){return r.searchParams.get("sha256")===i.sha256&&Number(t.headers.get("X-Magna-Model-Bytes"))===i.bytes&&(t.headers.get("X-Magna-Model-Name")===n||r.pathname.split("/").pop()===i.file)}async function qn(r,t,i,n){const o=qt(t,i),a=await r.match(o);if(a)return{url:o,response:a};for(const s of await r.keys()){const c=new URL(s.url);if(c.searchParams.get("sha256")!==i.sha256)continue;const l=await r.match(s);if(l&&Hn(c,l,i,n))return{url:s.url,response:l}}}async function Dn(r){try{const t=await Ar(!1);if(!t)return!1;const i=await t.match(new URL("models/manifest.json",r).href);if(!i&&!(await t.keys()).some(o=>new URL(o.url).searchParams.has("sha256")))return!1;const n=i?Rt(await i.json()):(await dt(r)).manifest;for(const o of Ur){const a=n.models[o],s=await qn(t,r,a,o);if(!s||Number(s.response.headers.get("X-Magna-Model-Bytes"))!==a.bytes)return!1}return!0}catch{return!1}}async function Ma(r,t){const i=await Ar(),n=[];for(const o of await i.keys()){const a=new URL(o.url);if(!a.searchParams.has("sha256"))continue;const s=await i.match(o);if(!s)continue;const c=t&&Ur.find(e=>Hn(a,s,t.models[e],e)),l=Number(s?.headers.get("X-Magna-Model-Bytes"));n.push({url:o.url,name:c??s?.headers.get("X-Magna-Model-Name")??a.pathname.split("/").pop(),bytes:c?t.models[c].bytes:l>0?l:void 0,current:!!c,profile:s?.headers.get("X-Magna-Model-Profile")??void 0})}return n}async function $r(r,t){if(r.byteLength!==t.bytes)return!1;const i=await crypto.subtle.digest("SHA-256",r);return Array.from(new Uint8Array(i),n=>n.toString(16).padStart(2,"0")).join("")===t.sha256}async function jn(r,t,i,n={}){const{signal:o,onProgress:a}=n,s=t.models[i],c=qt(r,s);o?.throwIfAborted();const l=await Ar(n.requireStorage??!1);l||n.onStorageFailure?.();const e=l&&await qn(l,r,s,i);if(e){const d=new Uint8Array(await e.response.arrayBuffer());a?.({name:i,phase:"verify",received:d.length,total:s.bytes});const y=await $r(d,s);if(o?.throwIfAborted(),y)return d;await l?.delete(e.url)}if(n.storedOnly)throw new Te("storage",`The ${i} weights are not in this browser.`);const u=new Uint8Array(s.bytes);let f=0;for(const d of s.chunks??[s]){const y=new URL(`models/${d.file}`,r);y.searchParams.set("sha256",d.sha256);const S=await fetch(y.href,{signal:o});if(!S.ok)throw new Te("download",`Cannot download ${i} weights: HTTP ${S.status}`);const k=f;if(S.body){const z=S.body.getReader();try{for(;;){o?.throwIfAborted();const{done:b,value:p}=await z.read();if(b)break;if(f+p.byteLength>k+d.bytes)throw new Te("integrity",`Invalid ${i} model size.`);u.set(p,f),f+=p.byteLength,a?.({name:i,phase:"download",received:f,total:s.bytes})}}catch(b){throw await z.cancel().catch(()=>{}),b}finally{z.releaseLock()}}else{const z=new Uint8Array(await S.arrayBuffer());f+=z.byteLength,z.byteLength===d.bytes&&u.set(z,k)}if(f-k!==d.bytes||s.chunks&&!await $r(u.subarray(k,f),d))throw new Te("integrity",`Invalid ${i} model chunk: integrity check failed.`)}if(o?.throwIfAborted(),a?.({name:i,phase:"verify",received:f,total:s.bytes}),f!==s.bytes||!await $r(u,s))throw new Te("integrity",`Invalid ${i} model: integrity check failed.`);if(o?.throwIfAborted(),l){a?.({name:i,phase:"save",received:f,total:s.bytes});try{await l.put(c,new Response(u,{headers:{"X-Magna-Model-Name":i,"X-Magna-Model-Bytes":String(s.bytes),"X-Magna-Model-Profile":t.profile}}))}catch(d){if(n.requireStorage)throw new Te("storage","Cannot save model: browser storage is full or unavailable.",{cause:d});n.onStorageFailure?.()}}return u}async function Pa(r){const t=await Ar();try{await t.delete(r)}catch(i){throw new Te("storage","Cannot remove model from browser storage.",{cause:i})}}const eo=Object.freeze(Object.defineProperty({__proto__:null,NEURAL_MODEL_CACHE:In,NEURAL_MODEL_NAMES:Ur,NeuralModelError:Te,deleteStoredNeuralModel:Pa,hasStoredNeuralModels:Dn,listStoredNeuralModels:Ma,loadNeuralManifest:dt,neuralIdentity:Ht,neuralModelCache:Ar,neuralModelUrl:qt,obtainNeuralModel:jn,verifyNeuralFile:$r},Symbol.toStringTag,{value:"Module"}));async function za(r,t,i){const n=await globalThis.caches?.open("magna-urbis-neural-runtime-v1");async function o(c,l){const e=new URL(c,r);e.searchParams.set("sha256",l??t.runtimeSha256);const u=k=>l?$r(k,{bytes:k.length,sha256:l}):Promise.resolve(!0);let f=e.href,d=await n?.match(e);if(n&&!d)for(const k of await n.keys()){const z=new URL(k.url);if(!(z.pathname.split("/").pop()!==c||z.searchParams.get("sha256")!==e.searchParams.get("sha256"))&&(d=await n.match(k),d)){f=k.url;break}}if(d){const k=new Uint8Array(await d.arrayBuffer());if(await u(k))return k;await n?.delete(f)}const y=await fetch(e,{signal:i});if(!y.ok)throw new Error("Neural runtime unavailable. Check your connection and retry.");const S=new Uint8Array(await y.arrayBuffer());if(i?.throwIfAborted(),!await u(S))throw new Error("Neural runtime integrity check failed. Please retry.");return await n?.put(e,new Response(S)),S}const a=await o("magna_urbis_neural_wasm.js",t.runtimeJsSha256),s=await o("magna_urbis_neural_wasm_bg.wasm",t.runtimeSha256);return{javascript:a,wasm:s}}let vn="",Xr,Nt="",ar,$n="",Bt=!1;function Wn(r,t){if(new URL(r).protocol==="file:")return Promise.reject(new Error("Open the site through http://127.0.0.1:5174/v2.html: neural runtime assets require HTTP or HTTPS."));const i=r+(t?.runtimeSha256??"")+(t?.runtimeJsSha256??"");return(vn!==i||!Xr)&&(vn=i,Xr=(async()=>{if(t){const{javascript:a,wasm:s}=await za(r,t),c=URL.createObjectURL(new Blob([a],{type:"text/javascript"}));try{const l=await import(c);return await l.default({module_or_path:s}),l}finally{URL.revokeObjectURL(c)}}const o=await import(new URL("magna_urbis_neural_wasm.js",r).href);return await o.default({module_or_path:new URL("magna_urbis_neural_wasm_bg.wasm",r)}),o})().catch(n=>{throw Xr=void 0,new Error("Neural runtime unavailable. Check your connection and retry.")})),Xr}async function Dt(){if(ar){try{(await ar).free()}catch{}ar=void 0,Nt=""}}async function Ca(r){if(!globalThis.navigator?.gpu||ar||!await Dn(r))return;const{manifest:t}=await dt(r);return ar||(Bt=!0,await Tt(r,t,void 0,!0)),Ht(t)}async function Tt(r,t,i,n=!1){const o=`${t.runtimeSha256}:${Ht(t)}`;return(Nt!==r+o||!ar)&&(await Dt(),Nt=r+o,ar=(async()=>{const a=await Wn(r,t);$n=o;const s=[];for(const c of Ur){const l=t.models[c];i?.(`Neuronal WASM · ${c} · ${(l.bytes/1e6).toFixed(1)} Mo`),s.push(await jn(r,t,c,{storedOnly:n,onStorageFailure:()=>i?.("Neural model storage unavailable; weights will need to be downloaded again.")}))}return i?.("Neuronal WASM · transfert des poids vers le GPU"),a.NeuralRelief.create(s[0],s[1],s[2])})().catch(a=>{throw ar=void 0,a})),ar}async function Ua(r,t,i,n){if(!globalThis.navigator?.gpu)throw new Error("Neuronal WASM requires WebGPU on HTTPS or localhost.");const{manifest:o}=await dt(r),a=Bt;Bt=!1;const s=await Tt(r,o,n).catch(l=>{if(!a)throw l;return Tt(r,o,n)});n?.("Neuronal WASM · calcul coarse → base → decoder");const c=await s.generate_json(JSON.stringify(Object.fromEntries(t)),i?JSON.stringify(i):"");try{const l=new Float32Array(c.heights),e=JSON.parse(c.meta),u=Number(t.get("extent")??4e4),f=Number(t.get("resolution")??Math.ceil(u/Number(t.get("sampleSpacing")??30))),d=e.resolution;if(e.extent!==u||e.nativeCellM!==30||e.nativeResolution!==Math.ceil(u/30)||typeof d!="number"||!Number.isInteger(d)||d!==f||l.length!==d*d||e.outputCellM!==u/d||l.some(y=>!Number.isFinite(y)))throw new Error("Neural browser runtime returned an incompatible physical surface; rebuild the neural WASM assets.");return{heights:l,meta:{...e,modelIdentity:$n}}}finally{c.free()}}let yn;async function Yn(r,t,i,n){yn??=Ot();const{seed:o,width:a,motifSize:s,relief:c,erosion:l,mountainMix:e,environment:u,zones:f,erosionTuning:d,sketch:y,source:S}=r,k=y?.processing,z=Ze(r),b={seed:o,width:a,motifSize:s,relief:c,erosion:l,mountainMix:e,environment:u,zones:f,erosionTuning:d,sampleSpacing:z.requestedSpacing,sourceN:z.n,coastProfile:hr(r),coastMask:r.coastMask??0,islandMode:r.islandMode??"island",source:S,...k?{sketch:{processing:k},surface:Array.from(rt(br(y),z.n))}:{}},g=await(await Yr(t,"/terrain",JSON.stringify({session:yn,settings:b,region:i,field:n}))).arrayBuffer();if(g.byteLength<4)throw new Error("Réponse terrain locale incomplète.");const h=new DataView(g).getUint32(0,!0);if(h%4||4+h>g.byteLength)throw new Error("En-tête terrain local invalide.");const m=JSON.parse(new TextDecoder().decode(new Uint8Array(g,4,h)));let R=4+h;const U={};for(const M of m.arrays){const _=M.count*(M.type==="f32"?4:1);if(!Number.isSafeInteger(M.count)||M.count<0||R+_>g.byteLength)throw new Error("Raster terrain local incomplet.");U[M.name]=M.type==="f32"?new Float32Array(g,R,M.count):new Uint8Array(g,R,M.count),R+=_}const A=U.height,H=m.resolution*m.resolution;if(!Number.isInteger(m.resolution)||m.resolution<64||m.resolution>1024||!A||A.length!==H||!A.every(Number.isFinite)||["normalX","normalY","normalZ"].some(M=>U[M]?.length!==H))throw new Error("Aperçu terrain local invalide.");if(n&&(!Number.isFinite(m.fieldFloor)||!Number.isInteger(m.fieldN)||m.fieldN!==z.n||U.field?.length!==m.fieldN*m.fieldN||!U.field.every(Number.isFinite)||U.physical?.length!==m.fieldN*m.fieldN||!U.physical.every(Number.isFinite)))throw new Error("Surface physique locale incompatible ; reconstruisez et redémarrez le moteur local.");return{session:m.session,x:m.x,y:m.y,width:m.width,resolution:m.resolution,minHeight:m.minHeight,maxHeight:m.maxHeight,globalMinHeight:m.globalMinHeight,globalMaxHeight:m.globalMaxHeight,motifSize:m.motifSize,height:A,normalX:U.normalX,normalY:U.normalY,normalZ:U.normalZ,caveMask:U.caveMask,prepareMs:m.prepareMs,samplingMs:m.samplingMs,generationMs:m.prepareMs+m.samplingMs,generationBackend:"native",generationReason:m.fieldExact?"Rust natif · surface physique conservée":`Rust natif · surface analytique échantillonnée à ${m.fieldN}²`,backend:"native",backendReason:"Échantillonnage Rust natif sur le service local.",coastBackend:"cpu",erosionDefaults:m.erosionDefaults,...U.field?{field:{n:m.fieldN,data:U.field,exact:m.fieldExact,floor:m.fieldFloor,...U.physicalCave?{cave:U.physicalCave}:{}}}:{},...U.physical?{physical:{n:m.fieldN,height:U.physical}}:{},definition:z}}function Aa(r){if(r.runtime?.profile!=="local")throw new Error("Le sampler natif requiert le profil local.");return Yn(r.settings,r.runtime,r.region,r.kind==="overview")}async function Ea(r,t){const i=await Yn(r,t,{x:0,y:0,extent:r.width,resolution:64},!0);if(!i.field||i.field.data.length!==Ze(r).n**2)throw new Error("Surface physique native absente.");return{height:i.field.data,prepareMs:i.prepareMs??0,samplingMs:i.samplingMs??0,session:i.session,fieldExact:i.field.exact,erosionDefaults:i.erosionDefaults}}const Ra="[relief_session_missing]",wn=r=>Array.from(r,t=>Number.isFinite(t)?t:null),Na=r=>new Uint8Array(r.buffer,r.byteOffset,r.byteLength);class dr{constructor(t,i){this.runtime=t,this.tuning=i,this.session=Ot(),this.steps=[],this.released=!1}static async build(t,i,n,o){const a=new dr(t,o.slice());return await a.mutate({op:"build",...i},n),a}get min_height(){return this.meta.minHeight??NaN}get max_height(){return this.meta.maxHeight??NaN}source_resolution(){return this.meta.sourceN}erosion_spacing(){return this.meta.erosionSpacing??void 0}sampling_parameters(){return Float64Array.from(this.meta.samplingParameters,t=>t??NaN)}editSurface(t){return this.mutate({op:"edit"},t)}coast(t,i,n,o,a){return this.mutate({op:"coast",mask:t,mode:i,coastProfile:a,surface:!!o,...n?{tuning:wn(n)}:{}},o)}carveUnderdark(t,i){return this.mutate({op:"underdark",seed:t,...i})}async sampleRegion(t,i,n,o){const{meta:a,arrays:s}=await this.send({op:"read",region:{x:t,y:i,extent:n,resolution:o}}),c=a.region,l=s.height;if(!c||!l||l.length!==c.resolution*c.resolution)throw new Error("Native relief sample incomplete.");return{x:c.x,y:c.y,width:c.width,resolution:c.resolution,min_height:c.minHeight??NaN,max_height:c.maxHeight??NaN,height:l,cave_mask:s.caveMask,normal_x:s.normalX,normal_y:s.normalY,normal_z:s.normalZ,free(){}}}async physicalHeightField(){return(await this.send({op:"read",physical:!0})).arrays.physical}async samplingBaseField(){return(await this.send({op:"read",base:!0})).arrays.base}async physicalCaveField(){return(await this.send({op:"read",cave:!0})).arrays.physicalCave}async underdarkTunnels(){return(await this.send({op:"read",tunnels:!0})).arrays.tunnels??new Float32Array(0)}free(){this.released||(this.released=!0,this.steps.length=0,Yr(this.runtime,"/release",JSON.stringify({session:this.session})).then(t=>t.arrayBuffer(),()=>{}))}async mutate(t,i){this.meta=(await this.send(t,i)).meta,this.steps.push({header:t,plane:i})}async send(t,i){if(this.released)throw new Error("Native relief engine released.");try{return await this.call(t,i)}catch(n){if(t.op==="build"||!(n instanceof Error)||!n.message.includes(Ra))throw n;for(const o of this.steps)await this.call(o.header,o.plane);return this.call(t,i)}}async call(t,i){const n=new TextEncoder().encode(JSON.stringify({session:this.session,tuning:wn(this.tuning),...t})),o=new Uint8Array(Math.ceil(n.length/4)*4).fill(32);o.set(n);const a=new Uint8Array(4);new DataView(a.buffer).setUint32(0,o.length,!0);const c=await(await Yr(this.runtime,"/terrain/relief",new Blob([a,o,...i?[Na(i)]:[]]))).arrayBuffer();if(c.byteLength<4)throw new Error("Native relief reply incomplete.");const l=new DataView(c).getUint32(0,!0);if(l%4||4+l>c.byteLength)throw new Error("Native relief reply header invalid.");const e=JSON.parse(new TextDecoder().decode(new Uint8Array(c,4,l))),u={};let f=4+l;for(const{name:d,type:y,count:S}of e.arrays){const k=S*(y==="f32"?4:1);if(!Number.isSafeInteger(S)||S<0||f+k>c.byteLength)throw new Error("Native relief plane incomplete.");u[d]=y==="f32"?new Float32Array(c,f,S):new Uint8Array(c,f,S),f+=k}return{meta:e,arrays:u}}}const Ba=["flat","hills","valley","canyon","mountains","mixed","plateau","high-mountains","volcano","caldera","cavern"],Vn=["plateau","volcano","caldera"],Ta=["flat","hills","mixed","mountains","high-mountains"],La=["wasm","gpu-f32"],Oa=["N","NE","E","SE","S","SW","W","NW"],Fa=["island","archipelago","random","peninsula"],Ga=["procedural","procedural-phasor","neural-wasm","neural-python","neural"],Dr=r=>r==="neural-wasm"||r==="neural-python"||r==="neural",Ia=["flat","hills","valley","mountains","mixed","plateau","high-mountains"],Ha=["temperate","oceanic","mediterranean","arid","cold","tropical"],qa=4e4,Jn="http://127.0.0.1:8792",Kn="http://127.0.0.1:8793";function Xn(r,t){const i=r==="neural-python"?Kn:Jn,n=t?.trim().replace(/\/+$/,"");if(!n)return i;try{const o=new URL(n);if(o.protocol==="http:"&&["127.0.0.1","localhost","[::1]"].includes(o.hostname)&&["8792","8793"].includes(o.port)&&o.pathname==="/"&&!o.search&&!o.hash&&!o.username&&!o.password)return i}catch{}return n}const jt={landScale:1,steps:4,noiseTemperature:.5,noiseTemperatureStd:.5,noisePrecipitation:.5,noisePrecipitationCv:.5,reliefMode:"auto",reliefScale:1,reliefFixed:50,histogram:[0,0,0,0,0],detail:1},Zn={flat:20,hills:110,plateau:100},cr=["iterations","incision","incisionSlope","fill","carve","finalCarve","talus","thermal","diffusion","detail","warp","surfaceIterations","surfaceIncision","surfaceCarve","surfaceRouted","surfaceThermal","surfaceDiffusion"],Wr=r=>r.climateValues??An[r.climate??"temperate"];function xn(r){let t=0;for(let i=0;i<r.length;i++)r[i]>0&&t++;return t/Math.max(1,r.length)}let Vr,I,pr="",Zr="",xr,rr="",Gr,Qr,$e,ur=!1,$;const Fe=()=>$??I,Ir=()=>$?$.physicalHeightField():Promise.resolve(I.physical_height_field()),bn=async()=>{if($)return $.underdarkTunnels().catch(()=>new Float32Array(0));const r=I?.underdark_tunnels;return r?r.call(I):new Float32Array(0)};function Da(r,t){const i=r.slice(),n=new Float32Array(t*t),o=a=>a<0?0:a>=t?t-1:a;for(let a=0;a<4;a++){for(let s=0;s<t;s++)for(let c=0;c<t;c++)n[s*t+c]=(i[s*t+o(c-1)]+4*i[s*t+c]+i[s*t+o(c+1)])/6;for(let s=0;s<t;s++)for(let c=0;c<t;c++)i[s*t+c]+=r[s*t+c]-(n[o(s-1)*t+c]+4*n[s*t+c]+n[o(s+1)*t+c])/6}return i}const et=()=>$?$.samplingBaseField():Promise.resolve(I.sampling_base_field());let ir="",tr,wr,le,nr,De="cpu",Ge,kn=Promise.resolve(),je,Sr="",_r="",Be,Hr,at="";async function Qn(){if(!at)return;const r=at;at="";try{await fetch(`${r}/release`,{method:"POST"})}catch{}}let Mr,ee,Xe;const Pr=new Ft;function ja(){lt(),aa(),Pr.clear(),xr=void 0,le?.dispose(),le=void 0,nr=void 0,I?.free(),I=void 0,$?.free(),$=void 0,pr="",ir="",ur=!1,$e=void 0,je?.dispose(),je=void 0,ee=void 0,Xe=void 0,Be=void 0,Sr="",_r="",Mr=void 0}async function $a(r,t){const i=Ze(r),n=Math.ceil(r.width/30),o=(p,g)=>g.extent===r.width&&g.resolution===i.n&&g.nativeCellM===30&&g.nativeResolution===n&&g.outputCellM===r.width/i.n&&p.length===i.n*i.n&&p.every(Number.isFinite),a=Xn(r.source,r.neuralServer),s=new URLSearchParams({seed:r.seed,relief:r.relief,mix:String(r.relief==="mixed"?r.mountainMix:.5),coasts:"0",islands:"island",climate:r.climate??"temperate",noise:String(r.fidelity??.05),extent:String(r.width),sampleSpacing:String(i.requestedSpacing),resolution:String(i.n)}),c=Wr(r),l=r.neuralTuning??jt;for(const[p,g]of Object.entries(c))s.set(p,String(g));s.set("landScale",String(l.landScale)),s.set("steps",String(l.steps)),s.set("detail",String(l.detail));for(const p of["coarseModel","baseModel","decoderModel"])r[p]&&s.set(p,r[p]);for(const p of["noiseTemperature","noiseTemperatureStd","noisePrecipitation","noisePrecipitationCv"])s.set(p,String(l[p]));s.set("histogram",l.histogram.join(","));const e=Zn[r.relief];l.reliefMode==="fixed"?s.set("reliefFixed",String(l.reliefFixed)):l.reliefMode==="auto"&&e!==void 0?s.set("reliefFixed",String(e)):s.set("reliefScale",String(l.reliefMode==="scale"?l.reliefScale:1));const u=Bi(r.width,r.width,r.neuralFit??"crop",r.neuralSlopes??!0),f=r.zones?{zones:Cn(r.zones),region:{x:u.x,y:u.y,width:u.width}}:r.sketch?Pi(br(r.sketch),u):void 0,d=performance.now();if(r.source==="neural-wasm"){if(await Qn(),!r.neuralAssets)throw new Error("Neural browser runtime URL missing.");const p=await Ua(r.neuralAssets,s,f,t);if(!o(p.heights,p.meta))throw new Error("Invalid WASM neural surface or physical definition.");return{heights:p.heights,info:{...p.meta,requestMs:performance.now()-d}}}await Dt();let y=f;if(r.source==="neural-python"){if(r.zones&&(await fetch(`${a}/status`,{cache:"no-store"}).then(m=>m.json())).zoneConditioning!==1)throw new Error("The running Python service predates zone masks. Restart npm run neural:python, then regenerate.");if(!r.neuralAssets)throw new Error("Neural conditioning runtime URL missing.");const p=await Wn(r.neuralAssets),g=Object.fromEntries(s);y={params:g,conditioning:JSON.parse(p.conditioning_json(JSON.stringify(g),f?JSON.stringify(f):"")),edited:!!f},t?.("Neural Python · computing with PyTorch/CUDA")}const S={cache:"no-store",...y?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(y)}:{}};let k;if(r.source==="neural")k=await Ti({profile:"local",server:a},`/generate?${s}`,S);else try{k=await fetch(`${a}/generate?${s}`,S)}catch{throw new Error(`Neural service unreachable (${a}): run “npm run neural:python” from web/`)}if(!k.ok)throw new Error(`Neural service: ${await k.text()}`);const z=new Float32Array(await k.arrayBuffer()),b=JSON.parse(k.headers.get("X-Neural-Meta")??"{}");if(r.source==="neural-python"&&(at=a),f&&(b.edited!==!0||b.sketchRegion!==!0))throw new Error("Outdated neural service: restart it to apply the edited sketch.");if(!o(z,b))throw new Error("Neural service: incomplete surface or mismatched physical definition");return{heights:z,info:{...b,requestMs:performance.now()-d}}}function ei(r){return Vr??=(async()=>{Ci()?(r?.("Loading the Rust/WASM engine (threads)…",{stage:"runtime-download"}),await Ui(),r?.("Rust/WASM engine ready",{stage:"runtime-ready"})):await Ai(()=>Hi(qi,t=>Ri({module_or_path:t}),r))})()}async function Wa(r){const t=ei().catch(()=>{Vr=void 0});if(r.neuralAssets)return Ca(r.neuralAssets).catch(()=>{});const i=r.gpu?await ft():void 0;i&&!i.lost&&(Nn("gpu-f32","hills").catch(()=>{}),await fa(i).catch(()=>{})),await t}Un(()=>{Pr.clear(),Vr=void 0,I=void 0,$?.free(),$=void 0,pr="",ir="",ur=!1,je=void 0,Be=void 0,Sr="",_r="",Mr=void 0,ee=void 0,Xe=void 0});function Ya(r,t,i,n){const o=kn.then(()=>Sn(r,t,i,n).catch(async a=>{if(!await zi(a))throw a;return i?.("Rust/WASM threads stopped: continuing on the single-thread engine…",{stage:"runtime-download"}),Sn(r,t,i,n)}));return kn=o.catch(()=>{}),o}async function Sn(r,t,i,n){const{settings:o,region:a,kind:s,display:c,runtime:l}=r,e=o.islandMode?.startsWith("traced:")&&(o.sketch?.processing||o.relief==="cavern"||o.underdark)?{...o,islandMode:"island"}:o,u=Ze(e);if(vi(e.procedural),e.procedural&&["plateau","volcano","caldera","cavern"].includes(e.relief))throw new Error("The decomposed recipe covers regional reliefs; finite shapes and caverns keep their normal generator.");n&&await n.before("prepare"),e.procedural?.erosionTuning&&(e.erosionTuning={...e.erosionTuning,...e.procedural.erosionTuning}),e.climateZone==="wetland"&&(e.erosionTuning={carve:0,finalCarve:0,surfaceCarve:0,...e.erosionTuning});const f=e.compute==="wasm"?"wasm":"gpu-f32",d=e.generationCompute??"gpu-erosion";if(yi(e,u.n))throw new Error(`GPU generation is limited to ${wi}² cells; requested spacing ${u.spacing.toFixed(2)} m (${u.n}²). Choose CPU or native.`);const y=We(e.generalSeed??e.seed,"relief-coast-cut"),S=!!e.generalSeed&&Pt(e.generalSeed,w=>w.startsWith("relief-"))!==zn(e.generalSeed),k=Cr(e),z=e.hydrology?.compute==="auto"&&(f==="wasm"||d==="cpu")?"cpu":e.hydrology?.compute??"auto";if(z!=="cpu"&&e.hydrology?.enabled&&e.hydrology.engine==="rust"&&ft(),k&&!e.zones&&!e.sketch?.processing&&(!xi.includes(e.relief)||e.sketch&&!e.drawing))throw new Error("Procedural Phasor: choose a plains, hills, valley, canyon or mountains relief.");const b=d==="native"&&!Dr(e.source);if(b&&l?.profile!=="local")throw new Error("The native engine requires the Local profile and its Rust service.");if(b&&e.relief==="cavern")return Aa({...r,settings:e});const p=Vn.includes(e.relief)?e.environment??"mixed":"mixed",g=e.sketch?.processing,h=te(e,"coasts")?e.relief==="cavern"||e.underdark?0:e.coastMask??0:0,m=e.islandMode??"island",R=hr(e),U=Qi.includes(e.relief),A=f!=="wasm"&&U?Nn(f,e.relief).catch(()=>{}):void 0;Vr&&i?.("Reusing the loaded Rust/WASM engine",{stage:"runtime-ready"});try{await ei(i)}catch(w){throw Vr=void 0,w}const H=performance.now();A&&i?.("Connecting to the WebGPU device…",{stage:"gpu-device"});const M=A?await zr(A):void 0;n&&await n.after("prepare");const _=(w,x)=>{const W=$e;$e={erosionSpacing:w===void 0?W?.erosionSpacing:Math.max(W?.erosionSpacing??0,w),regionalErosionSpacing:x===void 0?W?.regionalErosionSpacing:Math.max(W?.regionalErosionSpacing??0,x)},Object.assign(u,$e)},C=async(w,x=!1,W=!1)=>{let G=x&&te(e,"phasor",!1)?zt(w,e):w;const J=Mt(e),ne=_t(e),N=st(e);for(const E of["posterior","wind"]){const ae=JSON.stringify([N.get(E),l?.server,!!M,Di(new Uint8Array(G.buffer,G.byteOffset,G.byteLength))]),ie=e.procedural?Pr.get(E,ae):void 0;if(ie){G=ie,n?.cached?await n.cached(E,n.previews===!1?void 0:G):(await n?.before(E),await n?.after(E,n.previews===!1?void 0:G));continue}if(await n?.before(E),E==="posterior"&&e.procedural&&te(e,E)&&J.mode!=="none"){const V=G,j=Math.sqrt(G.length);G=(await Qt(G,j,e.width,J,{stats:!1},l)).height;for(let L=0;L<G.length;L++)G[L]=V[L]>0?Math.max(.3,G[L]):G[L]}E==="wind"&&e.procedural&&te(e,E)&&ne.iterations&&ne.transport&&(G=M?await Ji(M.context,G,e.width,ne):Vi(G,e.width,ne)),e.procedural&&u.n<=1024&&Pr.put(E,ae,G),await n?.after(E,n.previews===!1?void 0:G)}return W?G.map((E,ae)=>w[ae]<=0?w[ae]:Math.max(.3,E)):e.procedural&&G.some(E=>E<.3)?G.map(E=>Math.max(.3,E)):G};let D;const Y=M?zr(M.pipeline).then(w=>({pipeline:w}),w=>{D=w instanceof Error?w.message:String(w)}):void 0,T=!b&&!e.zones&&!e.sketch&&d!=="cpu"&&f!=="wasm"&&!Dr(e.source)&&e.relief!=="cavern",q=T&&M?da(M.context,e):void 0;if(q?.error&&e.generationCompute)throw new Error(q.error);const K=e.generationCompute||!q?void 0:q.error??(bi(q)?`Source ${u.n}²: the fixed GPU cost exceeds the estimated CPU compute.`:void 0),pe=!!q&&!q.error&&!K,re=T&&ea.includes(e.relief),fe=re&&pe,oe=(u.n!==1024||!!(e.procedural||n||S))&&!e.sketch&&!e.zones&&["hills","valley","mountains","mixed","high-mountains","canyon"].includes(e.relief)&&!Dr(e.source)&&(!fe||d!=="gpu-erosion"),X=!g&&Dr(e.source);X||(await Dt(),await Qn());const ke=l?.profile==="local"&&(b||X),Ye=e.modification?JSON.stringify([e.modification.resolution,e.modification.width,tt(e.modification.delta)]):"",ge={tunnels:e.underdarkTunnels,caverns:e.underdarkCaverns,lakes:e.hydrology&&it(e.hydrology)?0:e.hydrology?.lakeAbundance},we=JSON.stringify([e.zones,Ye,e.harbourApron,e.underdark?ge:null,y,b?[l.server,h,m,R]:null,ke?l.server:null])+"|"+JSON.stringify(X?[e.source,e.seed,e.relief,e.relief==="mixed"?e.mountainMix:.5,Wr(e),e.fidelity??.05,e.neuralServer??"",e.sketch,e.neuralTuning??jt,e.width,u.n,e.coarseModel,e.baseModel,e.decoderModel,e.neuralFit,e.neuralSlopes]:[e.seed,...e.generalSeed?[Pt(e.generalSeed,w=>w.startsWith("relief-"))]:[],e.width,u.n,e.relief,e.relief==="cavern"?0:e.erosion,e.motifSize,e.relief==="mixed"?e.mountainMix:.5,b?"native":k?[d,f,!!M]:re?d:"cpu",p,e.sketch,e.erosionTuning??{},...e.procedural?[ki,R,e.procedural,e.climate,e.climateValues,e.climateZone,fe?null:[h,m,R]]:[],...k||e.procedural?.enabled?.phasor?[gt,e.climate??"temperate",e.phasor??{}]:[]]);let Pe=0,ze=0,ue=0,Ce=0,Se=0,he;if(n&&n.previews!==!1||!(I||$)||pr!==we){le?.dispose(),le=void 0,nr=void 0,I?.free(),I=void 0,$?.free(),$=void 0,ur=!1,pr="",ir="",$e=void 0;const w=performance.now();rr="",Zr="",Gr=void 0,Qr=void 0,xr=void 0,De="cpu",Ge=void 0;const x=e.relief==="mixed"?e.mountainMix:.5;Hr=void 0;const W=Float64Array.from(cr,N=>{let E=k&&!e.procedural?NaN:e.procedural?.erosionTuning?.[N]??e.erosionTuning?.[N]??NaN;return e.procedural?.biome&&!fe&&!oe&&(N==="incision"||N==="thermal")&&(E=(Number.isFinite(E)?E:1)*(N==="incision"?Or(e).water:Or(e).thermal)),E});if(Fr(W),oe){i?.(K?`${K} Rust CPU generation at ${u.spacing.toFixed(2)} m…`:b?"Native Rust · procedural pipeline…":"Rust CPU/WASM · procedural pipeline…",{stage:"terrain-generation"});const N=await C(await Wi(e,n,b?l:void 0,fe&&M?()=>an(M.context,e,i):void 0,(E,ae)=>{$e={erosionSpacing:E,regionalErosionSpacing:ae},Object.assign(u,$e)}));n&&await n.before("retain"),ke?$=await dr.build(l,{kind:"source",seed:y,width:e.width,relief:e.relief,erosion:e.erosion,motifSize:e.motifSize,mountainMix:x,environment:p},N,W):I=be.with_source(y,e.width,e.relief,e.erosion,e.motifSize,x,N,p),n&&await n.after("retain",n.previews===!1?void 0:N),De=b?"native":fe?d==="gpu-all"?"gpu-noise-all-f32":"gpu-noise-f32":k?"compact-cpu":"cpu",Ge=K??`${b?"Native":"WASM"} Rust procedural pipeline · stages shared with global generation.`}else if(b){i?.("Native Rust · generating terrain and erosion…",{stage:"terrain-generation",detail:`Local Rust service · computing the ${u.n} × ${u.n} physical field`});const N=e.procedural?.biome?{...e,coastMask:h,erosionTuning:{...e.erosionTuning,incision:(e.erosionTuning?.incision??1)*Or(e).water,thermal:(e.erosionTuning?.thermal??1)*Or(e).thermal}}:{...e,coastMask:h},E=await Ea(N.sketch&&!g?{...N,sketch:void 0}:N,l),ae=g!=="surface"&&e.procedural&&!e.zones?await C(E.height,!0,h!==0):void 0;$=await dr.build(l,{kind:"surface",seed:y,width:e.width},ae??E.height,W),De="native",Ge="Terrain and coasts computed by the native Rust service; the surface is retained for GPU rendering and water.",Se=E.prepareMs}else if(g){i?.("Preparing the imported heightmap elevations…",{stage:"terrain-import"});const N=rt(br(e.sketch,!1),u.n);if(g==="erosion"){i?.("CPU · eroding the imported heightmap…",{stage:"terrain-generation"}),I=be.at_resolution(e.seed,e.width,e.relief,e.erosion,e.motifSize,x,p,u.n),I.set_edited_surface(N);const E=I.sampling_base_field();I.free(),I=be.with_surface(y,e.width,E)}else I=be.with_surface(y,e.width,N);Ge=g==="erosion"?"Edited heightmap → Rust erosion, without generating new terrain.":"Edited heightmap retained, without generation or erosion."}else if(X){const N=await $a(e,i),E=Ni(N.heights,e.width,e.width,e.neuralFit??"crop",e.neuralSlopes??!0);ke?$=await dr.build(l,e.zones?{kind:"zonedSurface",seed:y,width:e.width,motifSize:e.motifSize,zones:e.zones}:{kind:"surface",seed:y,width:e.width},E,W):I=e.zones?be.with_zoned_surface(y,e.width,e.motifSize,E,JSON.stringify(e.zones)):be.with_surface(y,e.width,E),Hr=N.info,De="neural",e.zones&&(Ge="Zones → regional conditioning and local neural relief, then sea operation.")}else if(k&&!e.zones)if(M&&pe){i?.("GPU · compact relief, regional erosion and Phasor…",{stage:"terrain-generation"});const N={nativeEnvironmentMs:0,profiles:[],control:n,onPhysicalPlan:_},E=await C(await fn(M.context,e,N,i));n&&await n.before("retain"),he=N.profiles,I=be.with_source(y,e.width,e.relief==="flat"?"hills":e.relief,e.erosion,e.motifSize,x,E,p),n&&await n.after("retain",E),De="compact-gpu-f32",Ge=`${gt} · compact preset · ${e.procedural?.regionalN??Jt(e).n}² grid · ${e.climate??"temperate"} · Phasor ${te(e,"phasor",!0)?"enabled":"disabled"}.`}else{i?.("CPU · regional erosion and Phasor…",{stage:"terrain-generation"});const N=e.procedural?.biome?Or(e):void 0,E=N?{incision:N.water,thermal:N.thermal}:e.procedural?{incision:1,thermal:1}:Si(e),ae=e.procedural?.erosionTuning?.iterations??Jt(e).steps,ie=e.erosionTuning??{},V={...ie,iterations:ae,surfaceIterations:te(e,"surface",!1)?ie.surfaceIterations??12:0,detail:te(e,"ridged",!1)?ie.detail:0,warp:ie.warp??0,incision:(ie.incision??1)*E.incision,thermal:(ie.thermal??1)*E.thermal};Fr(Float64Array.from(cr,L=>V[L]??NaN));let j;try{j=be.at_resolution(e.seed,e.width,e.relief,e.erosion,e.motifSize,x,p,u.n);const L=j.physical_height_field();I=be.with_source(y,e.width,"hills",e.erosion,e.motifSize,x,te(e,"phasor",!0)?zt(L,e):L,p)}finally{j?.free(),Fr(new Float64Array(cr.length).fill(NaN))}De="compact-cpu",Ge=`${gt} · Rust CPU + scalar Phasor · ${e.climate??"temperate"}; GPU-independent topography.`}else if(e.zones)i?.("CPU · generating and eroding painted terrain zones…",{stage:"terrain-generation",detail:`Rust/WASM · ${u.n} × ${u.n} physical field`}),I=be.with_zones_at_resolution(e.seed,e.width,e.relief,e.erosion,e.motifSize,x,p,JSON.stringify(Cn(e.zones)),u.n),Ge="Zone masks → uplift, noise, ridges and Rust erosion.";else if(fe&&M)try{if(d==="gpu-erosion"||e.relief==="volcano"||e.relief==="caldera"||e.relief==="plateau"||e.relief==="canyon"){const N={nativeEnvironmentMs:0,profiles:[],control:n,onPhysicalPlan:_},E=await C(await fn(M.context,e,N,i));n&&await n.before("retain"),Se=N.nativeEnvironmentMs,he=N.profiles,Ce=performance.now()-w-Se,I=be.with_source(y,e.width,e.relief,e.erosion,e.motifSize,x,E,p),n&&await n.after("retain",E),De="gpu-erosion-f32"}else{const N=await an(M.context,e,i);ze=performance.now()-w;const E=performance.now();i?.("CPU · eroding the GPU-generated noise…",{stage:"terrain-generation"}),I=be.with_generation_noise(e.seed,e.width,e.relief,e.erosion,e.motifSize,x,N.coarse,N.fine,p),ue=performance.now()-E,De=d==="gpu-all"?"gpu-noise-all-f32":"gpu-noise-f32"}}catch(N){if(n||e.procedural)throw N;Ge=`GPU generation unavailable: ${N instanceof Error?N.message:String(N)}`}if(!I&&!$&&(i?.(e.relief==="cavern"?"CPU · generating caverns…":"CPU · generating terrain and erosion…",{stage:"terrain-generation",detail:`Rust/WASM · ${u.n}² physical source at ${u.spacing.toFixed(2)} m`}),I=be.at_resolution(e.seed,e.width,e.relief,e.erosion,e.motifSize,x,p,u.n),K&&(Ge=K)),!g&&!X&&e.sketch&&e.relief!=="cavern"){const N=br(e.sketch),E=await Ir(),ae=_i(N,E,u.n);$?await $.editSurface(ae):I.set_edited_surface(ae),Ge="Edited sketch + procedural detail and Rust erosion."}const G=Mt(e),J=_t(e),ne=te(e,"posterior")&&G.mode!=="none"||te(e,"wind")&&J.iterations>0&&J.transport>0;if(!oe&&e.procedural&&(ne||!k&&te(e,"phasor",!1))&&!["gpu-erosion-f32","compact-gpu-f32"].includes(De)&&!X&&!g&&!b&&!e.zones){rn(I,h,m,R);const N=I.physical_height_field(),E=await C(N,!k,h!==0);I.free(),I=be.with_surface(y,e.width,E),ur=!0}(e.modification||e.harbourApron)&&(X||g)&&(xr=await et()),Pe=performance.now()-w,pr=we}else if(i?.("Reusing the previously generated terrain",{stage:"terrain-generation"}),$e&&Object.assign(u,$e),n?.cached&&e.procedural&&["hills","valley","mountains","mixed","high-mountains","canyon"].includes(e.relief))for(const w of["grids",...ut(e),"phasor","posterior","wind"])await n.cached(w);const ve=JSON.stringify([we,y,h,m,R,st(e).get("coasts"),De,l?.server,e.sketch&&[e.sketch.resolution,e.sketch.processing,tt(e.sketch.heights)],e.zones&&[e.zones.resolution,tt(e.zones.weights)]]),Le=!!(e.procedural||X||g)&&!ur&&!(b&&!oe),me=Le&&h?Pr.get("coasts",ve):void 0;!me&&n&&await n.before("coasts");const Ue=!X&&!g&&!ur&&!q?.error&&!K&&!e.zones&&!e.sketch&&h!==0&&d!=="cpu"&&f!=="wasm",Ae=JSON.stringify([y,h,h?m:"island",R,h?Ue:!1,e.procedural?.coastIterations,e.procedural?.coastIncision,e.procedural?.coastThermal,e.procedural?.coastDiffusion,e.erosionTuning]);let Ie=0;if(xr&&rr&&rr!==we+"|"+Ae){if(le?.dispose(),le=void 0,nr=void 0,$){const w=$;$=await dr.build(l,{kind:"surface",seed:y,width:e.width},xr,new Float64Array(cr.length).fill(NaN)),w.free()}else I?.free(),I=be.with_surface(y,e.width,xr);ir="",rr="",Qr=void 0,Gr=void 0,Zr=""}if(b&&!oe||ur)ir=Ae,tr=ur&&h?"cpu":void 0,wr=void 0;else if(ir!==Ae){le?.dispose(),le=void 0,nr=void 0,tr=void 0,wr=void 0;const w=performance.now();i?.("Shaping coastlines and islands…",{stage:"terrain-coast"});const x=e.procedural,W={...e.erosionTuning,...x?.erosionTuning},G=h?Float64Array.from(cr,J=>x&&J==="surfaceIterations"?x.coastIterations??(k?2:12):J==="surfaceIncision"?(W[J]??1)*(x?.coastIncision??1):J==="surfaceThermal"?(W[J]??1)*(x?.coastThermal??1):J==="surfaceDiffusion"?(W[J]??1)*(x?.coastDiffusion??1):W[J]??NaN):void 0;if($?(await $.coast(h,m,me?void 0:G,me,R),h&&(tr="native")):me&&(tn(I,h,m,R),I.set_coast_surface(me),tr="cpu"),!$&&!me&&Ue&&M){let J;try{const ne=await Y;if(!ne||M.context.lost)throw new Error(D??"WebGPU unavailable");tn(I,h,m,R),J=new on(M.context,ne.pipeline,f,I);const N=J.prepareCoastField(e),E=await pa(M.context,e,N,I.coast_erosion_parameters(),i);I.set_coast_surface(E),tr="gpu-f32"}catch(ne){wr=`GPU coast unavailable: ${ne instanceof Error?ne.message:String(ne)}`}finally{J?.dispose()}}if(!$&&!tr){G&&Fr(G);try{rn(I,h,m,R)}finally{G&&Fr(Float64Array.from(cr,J=>W[J]??NaN))}h&&(tr="cpu"),Ue&&!M&&(wr="WebGPU unavailable")}ir=Ae,Ie=h?performance.now()-w:0,Pe+=Ie}const He=h&&Le&&(!me&&u.n<=1024||n&&n.previews!==!1&&!(me&&n.cached))?await et():void 0;if(He&&!me&&u.n<=1024&&Pr.put("coasts",ve,He),me&&n?.cached?await n.cached("coasts",n.previews===!1?void 0:me):n&&await n.after("coasts",n.previews===!1?void 0:He),(e.modification||e.harbourApron)&&rr!==we+"|"+Ae){const w=Fe().source_resolution(),x=g==="surface"&&!h,W=Fe().sampling_parameters()[5],G=x?rt(br(e.sketch,!1),w):await Ir(),J=x?G:h||W===1||W===4?await et():Da(G,w),ne=e.harbourApron?Kt(J,w,e.width,e.harbourApron):J;Gr={n:w,height:e.harbourApron?Kt(G,w,e.width,e.harbourApron).slice():G.slice()};const N=e.modification?Mi(ne,w,e.modification):ne;if(Qr=x?N:void 0,le?.dispose(),le=void 0,nr=void 0,$){const E=$;$=await dr.build(l,{kind:"surface",seed:y,width:e.width},N,new Float64Array(cr.length).fill(NaN)),E.free()}else I?.free(),I=be.with_surface(y,e.width,N);rr=we+"|"+Ae}e.underdark&&Zr!==we+"|"+Ae+"|"+rr&&(i?.("Underdark · carving caverns and tunnels…",{stage:"terrain-generation"}),le?.dispose(),le=void 0,nr=void 0,$?await $.carveUnderdark(e.seed,ge):I.carve_underdark(e.seed,ge.tunnels,ge.caverns,ge.lakes),Zr=we+"|"+Ae+"|"+rr);let Ee;const de=async(w,x,W)=>((Ee?.delta!==w||Ee.m!==x||Ee.n!==W)&&(Ee={delta:w,m:x,n:W,out:await Ii(w,x,W,l)}),Ee.out);async function or(w){$e?Object.assign(u,$e):u.erosionSpacing??=Fe().erosion_spacing(),w.definition=u,n&&await n.after("sampling",w.height),n&&await n.before("hydrology");const x=te(e,"hydrology")?e.hydrology:void 0;w.neural=Hr,s==="overview"&&!X&&e.relief!=="cavern"&&(w.erosionDefaults=Array.from(Ei(e.relief,e.width,e.motifSize,e.mountainMix)));const W=!!x?.enabled&&e.relief!=="cavern",G=x?.engine!=="rust",J=x?.erosionEnabled!==!1,ne=J&&x?.showErosion!==!1,N=J?x?.condMode:"none",E=G&&x&&!it(x)?[x.lakeAbundance,x.lakeArea,x.lakeDepth,x.lakeCoverage,x.maxLakeArea]:[0,0,0,0,0],ae=G&&e.modification?.lakes||[],ie=Array.from({length:ae.length/2},(j,L)=>[ae[2*L],ae[2*L+1]]),V=x&&{mode:x.condMode,strength:x.condStrength,maxDepth:x.condDepth,maxLength:x.condLength,banks:x.condBanks,lakes:E[0],lakeArea:E[1],lakeDepth:E[2],lakeCoverage:E[3],maxLakeArea:E[4],...ie.length?{authoredLakes:ie}:{},...e.climateZone==="wetland"?{undulation:2}:{}};if(t&&x&&W&&s==="overview"&&c==="gl"){const j=Xt(G?x.vectorResolution:x.resolution,u.n),L=JSON.stringify([pr,ir,j,N,N==="none"?0:[x.condStrength,x.condDepth,x.condBanks,x.condLength,E,ie]]);(!ee||ee.key!==L||G&&!Xe)&&t({...w,height:w.height.slice(),normalX:w.normalX.slice(),normalY:w.normalY.slice(),normalZ:w.normalZ.slice(),caveMask:w.caveMask.slice(),neural:Hr&&{...Hr,land:xn(w.height)},field:await mr(w,!1,G),generationMs:performance.now()-H})}if(x&&W){const j=Xt(G?x.vectorResolution:x.resolution,u.n),L=JSON.stringify([pr,ir,j,N,N==="none"?0:[x.condStrength,x.condDepth,x.condBanks,x.condLength,E,ie]]),Z=Wr(e),ye={riverArea:x.density>0?_a(x,e.width)/Math.max(1,x.density)**2:1e9,density:Math.min(1,x.density),noLakes:it(x)&&!ie.length,headwaters:x.headwaters!==!1?1:0,minRiverLength:x.minRiverLength,lakeDepth:x.lakeDepth,lakeArea:x.lakeArea,...ie.length?{authoredLakes:ie}:{},riverMode:x.riverMode,flatSlope:x.flatSlope,sinuosity:x.sinuosity,widthScale:x.vectorWidth,balance:x.balance,braiding:x.braiding,anabranching:x.anabranching,terrainInfluence:x.terrainInfluence,avulsions:x.avulsions,confluence:x.confluence,deltas:x.deltas,...e.climateZone==="wetland"?{oxbows:.35}:{}},se=JSON.stringify([L,ye,Z.temperature,Z.precipitation,We(e.generalSeed??e.seed,"water-hydrology")]);if(!ee||ee.key!==L){ee=void 0,Xe=void 0,je?.dispose(),je=void 0,Be=void 0,Sr="",_r="";let O;if(w.x===0&&w.y===0&&w.width===e.width&&w.resolution===j)O=w.height.slice();else if(le&&!le.lost)O=(await le.sample({x:0,y:0,extent:e.width,resolution:j},e,I.min_height,I.max_height)).height;else{const Ne=$?await $.sampleRegion(0,0,e.width,j):I.sample_region(0,0,e.width,j);try{O=Ne.height}finally{Ne.free()}}if(N==="none")ee={key:L,n:j,height:O,m:0};else{i?.("Conditionnement du relief avant drainage…",{stage:"terrain-conditioning"});const Ne=V;if(G){const qe=await en(O,j,e.width,Ne,ye,Z,We(e.generalSeed??e.seed,"water-hydrology"),l),{height:Q,delta:_e,...Je}=qe.conditioning;ee={key:L,n:j,height:Q,source:O,delta:_e,m:j,stats:Je},Xe={key:se,water:qe.water}}else{const qe=await Qt(O,j,e.width,Ne,{stats:!1,drainage:!1},l),{height:Q,delta:_e,hydrology:Je,...Er}=qe;ee={key:L,n:j,height:Q,source:O,delta:_e,m:j,stats:{...Er,census:!1},drainage:Je}}}}if(G){if(!Xe||Xe.key!==se)if(i?.("Vector hydrology · water budget, lakes and streams…",{stage:"terrain-water"}),ee.source){const O=await en(ee.source,j,e.width,V,ye,Z,We(e.generalSeed??e.seed,"water-hydrology"),l),{height:Ne,delta:qe,...Q}=O.conditioning;Object.assign(ee,{height:Ne,delta:qe,stats:Q}),Xe={key:se,water:O.water}}else Xe={key:se,water:await Li(ee.height,j,e.width,ye,Z,We(e.generalSeed??e.seed,"water-hydrology"),ee.drainage,l)}}else{const O=JSON.stringify([L,z,We(e.generalSeed??e.seed,"water-hydrology")]),Ne={...x,showErosion:!0,erosionEnabled:J,...J?{}:{incision:0,depressionPolicy:"fill",maxBreachDepth:0,maxBreachLength:0}},qe=`${O}|${JSON.stringify(Ne)}`;if(X&&Mr?.key===qe)w.hydrologyError=Mr.message;else try{(!je||Sr!==O)&&(i?.("Rust hydrology · preparing drainage…",{stage:"terrain-drainage"}),je?.dispose(),je=void 0,Be=void 0,_r="",je=await It.create(We(e.generalSeed??e.seed,"water-hydrology"),e.width,j,ee.height.slice(),z,h!==0||(g||X||e.sketch||e.zones?Fe().min_height<=0:!1)),Sr=O);const Q=Wr(e),_e=e.underdark||e.relief==="cavern"?0:e.width/Fe().source_resolution(),Je=JSON.stringify([Ne,Q.temperature,Q.precipitation,_e]);(!Be||_r!==Je)&&(i?.("Rust hydrology · rivers, lakes and erosion…",{stage:"terrain-water"}),Be=je.generate(Ne,Q,_e),_r=Je)}catch(Q){if(!X)throw Q;je?.dispose(),je=void 0,Be=void 0,Sr="",Mr={key:qe,message:Q instanceof Error?Q.message:String(Q)},w.hydrologyError=Mr.message}}}if(i?.("Application des lits fluviaux et des altitudes finales…",{stage:"terrain-carving"}),W&&ne&&ee?.delta&&!e.underdark&&await Oi(w,ee.delta,ee.m,e.width,l),W&&ne&&!G&&Be&&!w.hydrologyError){const j=performance.now();Gn(w,Be),w.hydrologySurfaceMs=performance.now()-j}if(s==="overview"){const j=Fe().source_resolution(),L=e.underdark?await Ir():Qr?.slice()??(!rr&&g==="surface"&&!h?rt(br(e.sketch,!1),j):await Ir());if(W&&ne&&ee?.delta&&!e.underdark){const Z=await de(ee.delta,ee.m,j);for(let ye=0;ye<L.length;ye++)L[ye]+=L[ye]<=0?Math.min(0,Z[ye]):Z[ye]}W&&ne&&!G&&Be&&!w.hydrologyError&&gn({x:0,y:0,width:e.width,resolution:j,height:L,minHeight:w.globalMinHeight,maxHeight:w.globalMaxHeight},Be),w.physical={n:j,height:L},Gr&&(w.modificationBase=Gr)}return e.refine&&c!=="gl"&&Fi(w,e.width/Fe().source_resolution(),Gi(e.seed),e.detailNoise),s==="overview"&&(c==="gl"||r.retainField)&&(i?.("Retaining the physical field and water network…",{stage:"terrain-retain"}),w.field=await mr(w,W,G)),s==="overview"&&W&&(G?w.water=Xe?.water:Be&&!w.hydrologyError&&(w.hydrology=Be),ee?.delta&&ee.stats&&(w.conditioning={delta:ee.delta,n:ee.m,stats:ee.stats})),s==="overview"&&w.neural&&(w.neural={...w.neural,land:xn(w.height)}),w.generationMs=performance.now()-H,n&&await n.after("hydrology",w.height),w}async function mr(w,x,W){const G=Fe().sampling_parameters()[5],J=e.hydrology?.erosionEnabled!==!1&&e.hydrology?.showErosion!==!1;if((G===1||G===4)&&e.relief!=="cavern"){const ie=Fe().source_resolution(),V=await et();if(x&&J&&ee?.delta&&!e.underdark){const ye=await de(ee.delta,ee.m,ie);for(let se=0;se<ie*ie;se++)V[se]+=V[se]<=0?Math.min(0,ye[se]):ye[se]}const j=x&&J&&!W&&!w.hydrologyError?Be:void 0;j&&gn({x:0,y:0,width:e.width,resolution:ie,height:V,minHeight:w.globalMinHeight,maxHeight:w.globalMaxHeight},j);const L=e.underdark?$?await $.physicalCaveField():I.physical_cave_field():void 0,Z=e.underdark?await bn():void 0;return{n:ie,data:V,exact:!j,floor:G===1?.3:0,cave:L?.length?L:void 0,...Z?.length?{tunnels:Z}:{}}}const ne=Fe().source_resolution(),N=w.physical?.height.slice()??await Ir(),E=e.relief!=="cavern"&&!e.underdark?void 0:$?await $.physicalCaveField():I.physical_cave_field(),ae=e.underdark?await bn():void 0;return{n:ne,data:N,exact:!1,floor:0,cave:E?.length?E:void 0,...ae?.length?{tunnels:ae}:{}}}n&&await n.before("sampling",`Borne du moteur ${Fe().max_height.toFixed(2)} m · aperçu ${a.resolution}²`);let Ve,sr=0,Qe;if(f!=="wasm"&&U&&!$&&!e.underdark){i?.("Preparing WebGPU terrain sampling shaders…",{stage:"gpu-sampling-compile"});const w=performance.now();try{const x=await Y;M&&x&&!M.context.lost&&((!le||nr!==f||le.lost)&&(le?.dispose(),le=void 0,le=new on(M.context,x.pipeline,f,I),nr=f),sr=performance.now()-w,i?.(`GPU · sampling the terrain ${a.resolution} × ${a.resolution}…`,{stage:"terrain-sampling"}),Qe={...await le.sample(a,e,I.min_height,I.max_height),generationMs:performance.now()-H,prepareMs:Pe,gpuSetupMs:sr,generationBackend:De,generationReason:Ge,noiseMs:ze,erosionMs:ue,gpuSimulationMs:Ce,nativeEnvironmentMs:Se,erosionProfile:he,coastBackend:tr,coastMs:Ie,coastReason:wr}),Qe||(Ve=D?`GPU indisponible : ${D}`:"WebGPU indisponible")}catch(x){Ve=`GPU indisponible : ${x instanceof Error?x.message:String(x)}`,le?.dispose(),le=void 0,nr=void 0}}else $?Ve="Native Rust sampling on the local service.":f!=="wasm"&&(Ve="terrain currently sampled in WASM");if(Qe)return or(Qe);i?.(`${$?"Native Rust":"CPU"} · sampling the terrain ${a.resolution} × ${a.resolution}…`,{stage:"terrain-sampling"});const gr=performance.now(),Re=$?await $.sampleRegion(a.x,a.y,a.extent,a.resolution):I.sample_region(a.x,a.y,a.extent,a.resolution);try{return await or({x:Re.x,y:Re.y,width:Re.width,resolution:Re.resolution,minHeight:Re.min_height,maxHeight:Re.max_height,globalMinHeight:Fe().min_height,globalMaxHeight:Fe().max_height,motifSize:e.motifSize,height:Re.height,caveMask:Re.cave_mask,normalX:Re.normal_x,normalY:Re.normal_y,normalZ:Re.normal_z,generationMs:performance.now()-H,backend:$?"native":"wasm",backendReason:Ve,prepareMs:Pe,samplingMs:performance.now()-gr,gpuSetupMs:sr,generationBackend:De,generationReason:Ge,noiseMs:ze,erosionMs:ue,gpuSimulationMs:Ce,nativeEnvironmentMs:Se,erosionProfile:he,coastBackend:tr,coastMs:Ie,coastReason:wr})}finally{Re.free()}}const ro=Object.freeze(Object.defineProperty({__proto__:null,CLIMATE_VALUES:An,COAST_DIRECTIONS:Oa,COMPUTE_MODES:La,DEFAULT_NEURAL_SERVER:Jn,DEFAULT_NEURAL_TUNING:jt,DEFAULT_PYTHON_SERVER:Kn,ENVIRONMENT_RELIEFS:Ta,EROSION_SETTINGS:cr,GEOLOGICAL_RELIEFS:Vn,ISLAND_MODES:Fa,NEURAL_CLIMATES:Ha,NEURAL_EXTENT:qa,NEURAL_RELIEFS:Ia,NEURAL_RELIEF_DEFAULTS:Zn,RELIEFS:Ba,TERRAIN_SOURCES:Ga,climateOf:Wr,isNeuralSource:Dr,neuralServerForSource:Xn,prepareTerrain:Wa,releaseTerrainCheckpoints:ja,sampleRustTerrain:Ya},Symbol.toStringTag,{value:"Module"}));export{Oa as C,Qa as D,Ia as N,jt as a,Ma as b,Wr as c,Ur as d,jn as e,Di as f,Te as g,Ut as h,Dr as i,tt as j,Pa as k,dt as l,eo as m,Ht as n,za as o,st as p,_a as r,Ya as s,ro as t};
