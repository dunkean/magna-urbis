import{cb as vo,cc as po,cd as yo,ce as wo,cf as bo,cg as ko,ch as st,ci as xo,be as j,cj as Ut,j as Se,ck as $t,f as ct,bc as Fe,G as ft,cl as Mo,cm as So,cn as Yt,ag as Rt,co as Xt,cp as jt,cq as qt,cr as Vt,bn as Kt,cs as Ro,ct as To,cu as Tt,cv as _o,cw as Ao,cx as Eo,cy as Io,cz as Lo,cA as Co,cB as zo,cC as No,bi as Po,cD as Oo,cE as Bo,cF as Wo,cG as Do,cH as _t,cI as Go,cJ as At}from"./main-XBYgQk9a.js";import{ad as Jt,ae as Ho}from"./cityEmbedInput-DiUBb27m.js";import{a4 as Zt}from"./mapLabels-BlmN0D6B.js";import{V as xe}from"./viewDepth-CxRy7_IE.js";import{g as Fo}from"./volumes-oyvZCzuC.js";/*! polygon-clipping 0.15.7
The MIT License (MIT)

Copyright (c) 2018 Mike Fogel <mike@fogel.ca> - covers everything not specially attributed to others below.

Copyright (c) 2016 Alexander Milevski <info@w8r.name> - covers all portions originally part of github:w8r/martinez, from which this project was forked on Febuary 2, 2018.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

*/const Uo=.1,ht=e=>/^city3d:detail:(?:chimney|flue|flashing|skylight|plant)(?:$|[-@])/.test(e);function $o({normal:e,points:t}){if(e[2]<.999*Math.hypot(...e))return!1;const[a,n,s]=t;return Math.abs((n[0]-a[0])*(s[1]-a[1])-(s[0]-a[0])*(n[1]-a[1]))/2>=Uo}const Yo=/^city3d:tree:|^city3d:cover:(?:cuticle|pores|fungal)|^city3d:detail:lamella/,Xo=.5;function jo(e,t=!1,a=!1,n=!1){const s=new Uint8Array(e.length),r=n?new Uint8Array(e.length):void 0,o=new Map;for(let l=0;l<e.length;l++){const{surface:i,normal:c,points:f,material:h,materials:u,hiddenEdge:d,roofInk:y}=e[l],g=h??u.cladding;if(i!=="roof"||c[2]<=.001||(n?/^city3d:(road|water)/:/^city3d:(tree|road|water)/).test(g)||/^city3d:detail:stone-wall-/.test(g)||!t&&g.startsWith("city3d:wall")&&!$o(e[l]))continue;r&&Yo.test(g)&&(r[l]=1);const m=f.map(p=>p.map(b=>Math.round(b*1e3)).join(",")),v=Math.hypot(...c);s[l]=y??7;for(let p=0;p<3;p++){const b=(p+1)%3,M=1<<p;if(b===d){s[l]&=~M;continue}const w=m[b],x=m[(p+2)%3],R=w<x?`${w}|${x}`:`${x}|${w}`,_=o.get(R);if(!_){o.set(R,{face:l,bit:M});continue}const z=e[_.face].normal,I=(c[0]*z[0]+c[1]*z[1]+c[2]*z[2])/(v*Math.hypot(...z));t||c===z||I>=.99999||r?.[l]&&r[_.face]&&I>=Xo?(s[_.face]&=~(_.bit|_.bit<<3),s[l]&=~(M|M<<3)):a&&(s[_.face]|=(s[_.face]&_.bit)<<3,s[l]|=(s[l]&M)<<3)}}return s}const yn=5,Et=new WeakMap;function qo(e,t){let a=Et.get(e);if(!a){const n=[1/0,1/0,1/0,-1/0,-1/0,-1/0],s=(r,o,l)=>{n[0]=Math.min(n[0],r),n[1]=Math.min(n[1],o),n[2]=Math.min(n[2],l),n[3]=Math.max(n[3],r),n[4]=Math.max(n[4],o),n[5]=Math.max(n[5],l)};if(e.culture?.culture==="myconid-colony")for(const r of e.volumes){const o=vo(r,"myconid-colony");if(o!==r.roof_mesh)for(const l of o.faces)for(const i of l.vertices){const c=o.vertices[i];s(c.x,c.y,c.z)}}for(const[r,o]of po(e)??[])if(r===o.volume)for(const l of o.mesh.vertices)s(l.x,l.y,l.z);for(const r of yo(e)?.mesh.vertices??[])s(r.x,r.y,r.z);for(const r of wo(e)?.mesh.vertices??[])s(r.x,r.y,r.z);for(const r of bo(e)?.mesh.vertices??[])s(r.x,r.y,r.z);for(const r of e.volumes)ko(e,r,o=>{for(const l of o.points)s(...l)});Et.set(e,n),a=n}for(let n=0;n<3;n++)t[n]=Math.min(t[n],a[n]),t[n+3]=Math.max(t[n+3],a[n+3])}const Vo={stone:"rubble",ashlar:"ashlar",coral:"coral",earth:"earth",plaster:"lime",brick:"brick",timber:"boards",wood:"boards",wattle:"wattle",bamboo:"bamboo",hide:"hide",felt:"felt",trunk:"treeBark",steel:"steel",glass:"glass",concrete:"concrete",snow:"snow",door:"door",window:"window"},Qt=new Map;function L(e,t){for(const a of e.split(" "))Qt.set(a,t)}L("indian-temple dravidian-temple south-asian-metropolis",{rubble:"coursedStone",brick:"handBrick"});L("rajput-fort",{rubble:"sandstone",brick:"handBrick"});L("mongol-ordu nomad-camp",{hide:"felt"});L("tibetan-monastery himalayan-terraces",{rubble:"slate",lime:"whitewash"});L("elven",{boards:"treeBark"});L("native-iroquoian",{boards:"barkSheets"});L("myconid-colony biopunk-organic-city",{boards:"stem",wattle:"stem",lime:"stem"});L("merfolk-tidal swahili-stone-town",{rubble:"coral",lime:"whitewash"});L("wizard-city necropolis dwarven",{rubble:"ashlar"});L("inca giant-hold",{rubble:"cyclopean"});L("duergar-hold",{rubble:"slate",steel:"iron"});L("drow-enclave",{rubble:"obsidian"});L("medina persian al-andalus hadhrami-tower roman-core byzantine-greek",{lime:"whitewash",brick:"handBrick"});L("sahel ksar-oasis hausa-kano native-pueblo egyptian-planned",{earth:"clay"});L("european-organic bastide halfling garden-city",{lime:"timberInfill"});L("newar ottoman chinese korean japanese-jokamachi vietnamese-citadel javanese-courts",{boards:"oiledWood",brick:"handBrick"});L("norse-ringfort barbarian-norse slavic-gord russian-kremlin",{boards:"logs"});L("goblin-warren orcish lizardfolk-swamp",{boards:"salvagedWood"});L("industrial-victorian hanseatic flemish-cloth-town italian-comune",{brick:"handBrick"});L("dystopian-brutalism modernist-functionalist",{concrete:"boardConcrete",door:"metalDoor",window:"metalWindow"});L("dieselpunk post-apocalyptic-ruins",{boards:"salvagedWood",steel:"iron",door:"metalDoor",window:"metalWindow"});L("cyberpunk futuristic-space-colony corporate-arcology atompunk-retrofuturist solarpunk global-high-rise gulf-contemporary chinese-megacity korean-high-rise japanese-contemporary",{steel:"enamel",door:"metalDoor",window:"metalWindow"});function eo(e,t){const a=Vo[t]??"lime";return Qt.get(e)?.[a]??a}function Ko(e){let t=e+1>>>0;const a=()=>(t=Math.imul(t,1664525)+1013904223>>>0)/4294967296,n=Float32Array.from({length:256*256},()=>a()*2-1),s=(o,l,i=0)=>n[((l+37*i&255)<<8)+(o+61*i&255)];return{rand:a,cell:s,noise:(o,l,i,c,f=0)=>{const h=o*i,u=l*c,d=Math.floor(h),y=Math.floor(u);let g=h-d,m=u-y;g*=g*(3-2*g),m*=m*(3-2*m);const v=d&i-1,p=d+1&i-1,b=y&c-1,M=y+1&c-1,w=s(v,b,f)*(1-g)+s(p,b,f)*g,x=s(v,M,f)*(1-g)+s(p,M,f)*g;return w+(x-w)*m}}}const rt=e=>e-Math.floor(e),N=e=>Math.max(0,Math.min(1,e)),V=e=>Math.min(rt(e),1-rt(e));function Jo(e,t){const a=e==="brick"||e==="handBrick",n=e==="coursedStone",s=n||e==="rubble"||e==="slate"||e==="coral",r=a?36:e==="slate"?18:s?12:8,o=a?13:s?6:4,l=e==="handBrick";return(i,c,f)=>{const h=c+(s?.011:.0016)*t.noise(i,c,8,8,1),u=Math.floor(h*r),d=(u%r+r)%r,y=s?.048*t.noise(i,c,8,16,4):0,g=o*(l&&d%4===3?2:1),m=d%2*.5+(s?t.cell(1,d,9)*.26:0),v=(i+y)*g+m,p=Math.floor(v),b=t.cell((p%g+g)%g,d,3),M=Math.min(V(v)/g,V(h*r)/r),w=N(1-M/(a?.0023:.0038)),x=N(1-M/(s?.011:.005));if(a&&(f.r+=b*5,f.b-=b*6),n||e==="sandstone"){const _=t.noise(i,c,4,32,7);return f.r+=b*3,f.b-=b*2,209+b*6+_*5+f.cloud*5+f.speckle*3-w*13-x*3}if(e==="coral"){const _=N((t.noise(i,c,64,64,2)-.38)*3);return f.r+=3*_,f.b-=2*_,211+f.cloud*6+b*3-w*9-x*3-_*12+f.speckle*5}const R=e==="ashlar"?N((t.noise(i,c,16,16,4)+b*.18)*1.8)*3.6*Math.sin(2*Math.PI*(96*i+(b>0?48:-48)*c+b)):0;return 212+b*(a?10:7)+f.cloud*7+f.speckle*4+R-w*(e==="snow"?6:18)-x*(s?9:4)}}function Zo(e){return(t,a,n)=>{const s=3*t+.032*e.noise(t,a,16,8,5),r=5*a+.023*n.cloud,o=Math.floor(s),l=Math.floor(r);let i=10,c=10,f=0;for(let u=l-1;u<=l+1;u++)for(let d=o-1;d<=o+1;d++){const y=(d+6)%3,g=(u+10)%5,m=d+.5+.33*e.cell(y,g,1)-s,v=u+.5+.29*e.cell(y,g,2)-r,p=m*m+v*v;p<i?(c=i,i=p,f=e.cell(y,g,0)):p<c&&(c=p)}const h=c-i;return 211+f*8+n.cloud*8+n.speckle*5-N(1-h/.065)*20-N(1-h/.16)*5}}function Qo(e,t){const a=e==="logs",n=e==="treeBark"||e==="barkSheets",s=a?11:e==="door"?19:n?4:15;return(r,o,l)=>{const i=a?o:r,c=a?r:o,f=t.noise(i,c,8,2,1),h=t.noise(i,c,16,4,7),u=i+f*(n?.028:.007)+h*(n?.009:.002),d=t.noise(u,c,64,4,9)*.67+t.noise(u,c,128,8,2)*.33;if(n){const M=N((d-.07)*2.3);let w=0;if(e==="barkSheets"){const x=i*4+h*.14,R=(Math.floor(x)+4)%4,_=2*c+t.cell(R,1,2)*.46+.026*f;w=Math.max(N(1-V(x)*48),N(1-V(_)*65))}return l.r+=3*f,l.g+=1,l.b-=3*f,210+l.cloud*10+f*9+d*6-M*26-w*12+l.speckle*5}const y=i*s,g=Math.floor(y)%s,m=N(1-V(y)*(a?11:19)),v=t.cell(g,3,1);l.r+=v*3+2,l.b-=v*5+3;const p=a?8*Math.cos((rt(y)-.4)*2*Math.PI):0,b=e==="salvagedWood"?18:e==="oiledWood"?8:12;return 210+p+d*b+v*7+l.cloud*6+l.speckle*3-m*(e==="door"?36:22)}}function ea(e,t){const a=e==="whitewash"||e==="lime"||e==="timberInfill";return(n,s,r)=>{const o=t.noise(n,s+.012*r.cloud,16,32,3),l=t.noise(n,s,8,4,5),i=Math.max(0,l*.65+r.cloud*.65-.16);if(r.r+=(a?2:5)*o,r.b-=(a?2:4)*o,e==="timberInfill"){const f=V(n*2+o*.004);if(f<.031)return r.r+=8,r.b-=9,136+t.noise(n,s,128,4,2)*13+N(f/.007)*7}const c=a?0:Math.max(0,r.speckle-.35)*(e==="clay"?6:14);return(e==="whitewash"?217:211)+r.cloud*7+o*(a?4:7)+i*12+r.speckle*4-c}}function ta(e,t){const a=e==="felt";return(n,s,r)=>{const o=t.noise(n,s,4,2,3),l=t.noise(n+.022*o,s,16,4,1),i=t.noise(n+.031*r.cloud,s,64,32,2),c=V(2*n+.06*o),f=N(1-c/.016),h=Math.exp(-c*c*390),u=a?i*7+r.speckle*6:i*3+r.speckle*3;return r.r+=2+o*2,r.b-=3+o*2,212+r.cloud*9+l*6+u-f*11-h*4}}function oa(e,t){return(a,n,s)=>{const r=a+.031*t.noise(a,n,4,2,4)+.008*s.cloud,o=t.noise(r,n,32,4,3)+.4*t.noise(r,n,64,8,1);if(e==="obsidian"){const c=N((Math.abs(o)-.56)*3);return s.b+=6*c,s.r+=3*c,208+s.cloud*10+c*12+s.speckle*4}const l=N((-s.cloud-.21)*1.9);s.r+=l*6,s.g-=l*4,s.b+=l*3;const i=t.noise(r+o*.003,n,128,8,7);return 213+s.cloud*8+o*9+i*(3+l*4)+s.speckle*3-l*9}}function aa(e,t){return(a,n,s)=>{const r=n+.002*t.noise(a,n,8,16,1),o=e==="bamboo"?48:62,l=r*o,i=Math.floor(n*o)+Math.floor(a*16),c=e==="wattle"?N(1-V(a*16+.012*s.cloud)*26)*(i&1?8:-8):0;return 213+s.cloud*6+s.speckle*4+4*Math.sin(l*2*Math.PI)-15*N(1-V(l)*10)+c}}function na(e,t){const a=e==="glass"||e==="window"||e==="metalWindow",n=e==="concrete"||e==="boardConcrete",s=e==="window"?12:e==="metalWindow"?4:e==="glass"?3:e==="metalDoor"?4:2,r=e==="window"?10:e==="metalWindow"?5:2;return(o,l,i)=>{const c=o*s,f=l*r,h=Math.floor(c),u=Math.floor(f),d=t.cell(h,u,1),y=Math.min(V(c)/s,V(f)/r);if(a){const b=t.noise(o+.015*d,l,2,4,3),M=N(1-y/(e==="window"?.0048:.007));return i.r-=8+b*5,i.b+=8,i.g+=2,210+b*20+d*8-M*49+i.speckle}const g=N(1-y/(n?.003:.004)),m=t.noise(o,l,64,4,5),v=e==="boardConcrete"?4*m-5*N(1-V(o*18)*14):0,p=e==="iron"?N((.42-y*25)*(i.cloud+.8)):0;return i.r+=p*20,i.g-=p*5,i.b-=p*15,e==="enamel"&&(i.g+=2,i.b+=4),211+i.cloud*(n?7:3)+d*4+v-g*16+i.speckle*(n?5:2)}}function sa(e,t){switch(e){case"brick":case"handBrick":case"coursedStone":case"sandstone":case"rubble":case"ashlar":case"slate":case"snow":case"coral":return Jo(e,t);case"cyclopean":return Zo(t);case"boards":case"logs":case"oiledWood":case"salvagedWood":case"door":case"treeBark":case"barkSheets":return Qo(e,t);case"felt":case"hide":return ta(e,t);case"wattle":case"bamboo":return aa(e,t);case"stem":case"obsidian":return oa(e,t);case"concrete":case"boardConcrete":case"glass":case"steel":case"iron":case"enamel":case"window":case"metalWindow":case"metalDoor":return na(e,t);default:return ea(e,t)}}function ra(e,t,a,n,s=0){const r=eo(a,n);let o=s|0;for(let u=0;u<r.length;u++)o=Math.imul(31,o)+r.charCodeAt(u);const l=Ko(o),i=sa(r,l),c=e.createImageData(t,t),f=c.data,h={cloud:0,speckle:0,r:0,g:0,b:0};for(let u=0,d=0;u<t;u++){const y=(u+.5)/t;for(let g=0;g<t;g++,d+=4){const m=(g+.5)/t;h.cloud=.55*l.noise(m,y,4,4)+.29*l.noise(m,y,8,8,1)+.16*l.noise(m,y,16,16,2),h.speckle=(l.rand()-.5)*1.3+l.noise(m,y,64,64,5)*.35,h.r=h.g=h.b=0;const v=i(m,y,h);f[d]=v+h.r,f[d+1]=v+h.g,f[d+2]=v+h.b,f[d+3]=255}}e.putImageData(c,0,0)}const ce=256,dt=2*Math.PI,O=e=>`rgb(${Math.round(e)} ${Math.round(e)} ${Math.round(e)})`,X=(e,t,a,n)=>`rgb(${Math.round(e+t)} ${Math.round(e+a)} ${Math.round(e+n)})`,De=(e,t)=>(e%t+t)%t,ia=new Set([...xo,"leaf-scale","obsidian","riveted","service-panel","cassette","glazing","solar","canopy","snow","bitumen","fungal","cuticle","pores","membrane"]),la=new Set(["indian-temple","dravidian-temple","rajput-fort","south-asian-metropolis"]),It={"MAT-TILE-CLAY":"tile","MAT-PLASTER-LIME":"plaster","MAT-SLATE":"slate","MAT-STONE-ASHLAR":"stone","MAT-STONE-DRY":"stone","MAT-STONE-MORTAR":"stone","MAT-BASALT":"stone","MAT-LIMESTONE":"stone","MAT-THATCH":"thatch","MAT-REED":"reed","MAT-PALM":"palm","MAT-BARK":"bark","MAT-BAMBOO":"bamboo","MAT-WOOD-SHINGLES":"shingle","MAT-FELT":"felt","MAT-HIDE":"hide","MAT-TURF":"turf","MAT-MUD-PLASTER":"earth"};function Lt(e,t){const a=Math.abs(e[2])/(Math.hypot(e[0],e[1],e[2])||1);return a>.995?"terrace":a<.72&&/^(?:worship\.(?:temple|shrine)(?:\.|$)|(?:vimana|gopuram)$)/.test(t)?"tower":"pitch"}function ca(e,t,a="pitch",n){if(t==="cuticle"||t==="pores")return t;const s=It[t]??t;if(la.has(e)){if(s==="tile")return a==="terrace"?"terrace-clay":e==="south-asian-metropolis"?"pressed-clay":"country-clay";if(s==="MAT-BURNT-BRICK")return a==="terrace"?"terrace-clay":"brick-courses";if(s==="stone"||s==="slab")return a==="tower"?"dressed-courses":a==="terrace"?e==="rajput-fort"?"sandstone-flags":"stone-flags":"roof-slabs";if((s==="plaster"||s==="lime")&&a==="terrace")return"lime-terrace"}const r=It[t]??n??t,o=/^(?:zinc|metal|lead|bitumen|glass|fungal|snow|ruin)$/.test(r)?r:st(r,a==="terrace",e)??r;if(["lime","felt","metal","steel","zinc","glass","bitumen","plaster"].includes(o)){if(e==="futuristic-space-colony"||e==="corporate-arcology")return o==="glass"?"glazing":"cassette";if(e==="cyberpunk")return"service-panel";if(e==="solarpunk"&&o!=="plaster")return"solar";if(e==="duergar-hold"||e==="dieselpunk"||e==="dwarven"||e==="gnomish")return"riveted";if(e==="biopunk-organic-city")return"membrane";if(e==="myconid-colony")return"fungal"}if((e==="elven"||e==="merfolk-tidal")&&["tile","slate","shingle","palm"].includes(o))return"leaf-scale";if(e==="drow-enclave"&&["slab","slate","stone","paving"].includes(o))return"obsidian";if(o==="tile")return st("tile",!1,e)??"tile";switch(o){case"plaster":return"lime";case"lead":case"zinc":case"steel":return"metal";case"glass":return"glazing";case"ruin":case"stone":return"slab";case"wood":return"shingle";case"fabric":return"felt";default:return ia.has(o)?o:""}}function Ue(e){let t=e|0;return()=>(t=Math.imul(t,1664525)+1013904223|0,(t>>>0)/4294967296)}function te(e,t,a,n,s,r){const o=ce/t,l=ce/a;for(let i=a;i>=-1;i--){const c=De(i,a);for(let f=-1;f<=t;f++){const h=De(f,t);e.save(),e.translate((f+(n?(c&1)*.5:0))*o,i*l),r(o,l,Ue(s^Math.imul(h+1,1757159915)^Math.imul(c+1,739982445)),h,c),e.restore()}}}function T(e,t,a,n,s,r,o){e.strokeStyle=O(t),e.lineWidth=a,e.beginPath(),e.moveTo(n,s),e.lineTo(r,o),e.stroke()}function fa(e,t,a){const n=t==="brick-courses",s=n||t==="terrace-clay",r=t==="sandstone-flags",o=n?12:s?10:t==="paving"?6:4,l=n?31:s?12:t==="dressed-courses"?11:t==="roof-slabs"?7:5,i=t==="roof-slabs"?1.2:.55,c=(f,h)=>Ue(a^Math.imul(De(f,o)+1,1757159915)^Math.imul(De(h,l)+1,739982445))()-.5;te(e,o,l,!0,a,(f,h,u,d,y)=>{const g=c(d,y)*f*.3,m=f+c(d+1,y)*f*.3,v=c(0,y)*h*.22,p=h+c(0,y+1)*h*.22,b=207+(u()-.5)*(s?17:9);if(e.fillStyle=s?X(b,13,-3,-13):r?X(b,8,1,-11):X(b,1,0,-2),e.fillRect(g,v,m-g+.2,p-v+.2),T(e,b-32,i,g+.2,v,g+.2,p),T(e,b-34,i,g,p-.4,m,p-.4),!s)for(let M=0;M<8;M++){const w=g+(m-g)*u(),x=v+(p-v)*u();T(e,b+(u()-.5)*20,.45,w,x,Math.min(m,w+1+u()*3),x+.3)}})}function ha(e,t,a){te(e,t?12:16,t?8:9,!1,a,(n,s,r,o)=>{const l=204+(r()-.5)*(t?13:22),i=y=>X(l+y,15,-2,-14);e.translate(0,s*.32*Ue(a^Math.imul(o+1,2246822507))());const c=e.createLinearGradient(0,0,n,0);for(const[y,g]of t?[[0,-19],[.13,5],[.24,2],[.32,-7],[.38,3],[.62,3],[.69,-7],[.77,3],[.9,4],[1,-16]]:[[0,3],[.28,-7],[.54,-2],[.8,6],[1,1]])c.addColorStop(y,i(g));if(e.fillStyle=c,e.fillRect(0,0,n+.2,s+.3),T(e,l-25,.8,n*.05,s-1.4,n*.57,s-.8),t)return;const f=n*(.56+r()*.045),h=n*.98,u=.055*n,d=e.createLinearGradient(f-u,0,h,0);d.addColorStop(0,i(-24)),d.addColorStop(.36,i(14)),d.addColorStop(.62,i(8)),d.addColorStop(1,i(-15)),e.beginPath(),e.moveTo(f,0),e.lineTo(h-u,0),e.lineTo(h,s-1),e.quadraticCurveTo((f+h)/2,s+1.3,f-u,s-.7),e.closePath(),e.fillStyle=d,e.fill(),T(e,l-32,1,f-u,s-.65,h,s-1.05)})}function da(e,t){te(e,4,4,!1,t,(a,n,s)=>{for(let r=0;r<5;r++){const o=s()*a,l=s()*n;e.beginPath(),e.moveTo(o,l),e.quadraticCurveTo(o+a*.14,l-n*.1,o+a*.29,l-n*.07),e.strokeStyle=O(205+s()*8),e.lineWidth=.7+s()*1.1,e.stroke()}})}function ua(e,t,a){const n=t==="shingle",s=t==="leaf-scale",r=t==="slab"||t==="obsidian";te(e,r?6:s?9:13,s?8:12,!0,a,(i,c,f)=>{const h=192+f()*35,u=c+f()*(r?2.4:1.5),d=s?c*.36:t==="tile"?c*.14:f()*1.5,y=.7+f()*.7,g=.45+f()*.45,m=i-.45;e.fillStyle=O(115),e.fillRect(0,0,i,c),e.beginPath(),e.moveTo(g,-.5),e.lineTo(m,-.5),e.lineTo(m,u-d),e.quadraticCurveTo(i*.84,u,i*.5,u+d*.2),e.lineTo(g+i*.09,u-d*.35),e.lineTo(g,u-d-f()*1.6),e.closePath();const v=e.createLinearGradient(0,0,0,u);if(v.addColorStop(0,O(h-18)),v.addColorStop(.35,O(h)),v.addColorStop(.91,O(h+4)),v.addColorStop(1,O(h-18)),e.strokeStyle=O(124),e.lineWidth=y*2,e.stroke(),e.fillStyle=v,e.fill(),e.clip(),t==="tile"&&f()<.34&&(e.fillStyle=f()<.6?"rgba(172,87,42,.21)":"rgba(242,180,110,.19)",e.fillRect(0,0,i,u)),s){e.fillStyle=f()<.27?"rgba(220,188,108,.26)":"rgba(82,159,141,.17)",e.fillRect(0,0,i,u),T(e,h+14,.8,i*.5,1,i*.5,u);for(let p=1;p<=4;p++){const b=p*c/5;T(e,h-15,.7,0,b-4,i*.5,b+3),T(e,h-15,.7,i,b-4,i*.5,b+3)}}else if(n){for(let p=0;p<12;p++){const b=f()*i,M=f()*c;T(e,h+(f()-.54)*54,.3+f()*.8,b,M-c*.65,b+f()*1.5,M+c*.75)}if(f()<.5){const p=i*(.2+.6*f());T(e,h-52,.75,p,u,p+.5,u-c*(.15+f()*.5))}}else if(r||t==="slate"){for(let p=0;p<4;p++){const b=i*f(),M=c*f();T(e,h+(f()-.48)*48,.4+f()*.7,b-i*.2,M+c*.1,b+i*.28,M-c*.08)}t==="obsidian"&&(e.fillStyle=X(h-20,15,-15,27),e.beginPath(),e.moveTo(i,c*.28),e.lineTo(i,c),e.lineTo(i*.64,c),e.fill(),e.strokeStyle="rgba(225,151,231,.72)",e.lineWidth=.9,e.beginPath(),e.moveTo(i,c*.28),e.lineTo(i*.64,c),e.stroke())}s||T(e,h+15,.8,i*.13,u-1.6,i*(.53+f()*.31),u-1.5)})}function ma(e,t,a){const n=t==="glazed",s=t==="bamboo";te(e,s?25:n?11:10,s?1:8,!1,a,(r,o,l)=>{const i=191+l()*(n?15:32),c=e.createLinearGradient(0,0,r,0);for(const[f,h]of[[0,-39],[.09,-18],[.28,4],[.53,10],[.61,-39],[.69,8],[.76,n?38:27],[.85,7],[1,-39]]){const u=i+h;c.addColorStop(f,n?X(u,-20+h*.18,7,5+h*.18):s?O(u):X(u,12,-2,-13))}if(e.fillStyle=c,e.fillRect(0,0,r+.1,o+.1),s){const f=l()*32;for(let h=f;h<o;h+=o/8)T(e,i-33,1.8,.4,h,r-.4,h+.4),T(e,i+18,.7,.6,h+.8,r-.8,h+1.2)}else e.strokeStyle=O(i-52),e.lineWidth=1.45,e.beginPath(),e.moveTo(0,o-1.6),e.quadraticCurveTo(.32*r,o+.8,.61*r,o-1.3),e.quadraticCurveTo(.78*r,o-4.7,r,o-1.6),e.stroke(),T(e,i+20,.6,r*.68,o-2.8,r*.8,o-3.65)})}function ga(e,t,a){const n=t==="palm",s=t==="reed";te(e,n?10:13,n?6:4,!0,a,(r,o,l)=>{const i=r*(.4+l()*.2),c=(l()-.5)*r*.29,f=o*(.95+l()*.17);for(let h=0;h<(n?34:71);h++){const u=l()-.5,d=i+u*r*1.33,y=f-(n?Math.abs(u)*o*.45:0)+l()*o*.12,g=n?i:d+c+(l()-.5)*3,m=n?Math.abs(u)*-o*.6:-o*l()*.22,v=160+l()*81;T(e,v,n?2.1:s?.65:.9,g,m,d+c,y),T(e,v-32,n?.75:.5,d+c,y-1.3,d+c,y+.25)}n&&T(e,225,1,i,0,i+c,f)})}function va(e,t){e.fillStyle=O(147),e.fillRect(0,0,ce,ce);for(let a=0;a<2;a++)te(e,5,6,!0,t^Math.imul(a,2135587861),(n,s,r)=>{e.translate(n*r(),s*r()),e.rotate(r()*dt);for(let o=0;o<4;o++){e.rotate(.9+r());const l=s*(.55+r()*.44);T(e,151+a*15,1.25,0,0,0,l);for(let i=0;i<5;i++)for(const c of[-1,1]){const f=(i+.7)*l/5,h=(5+r()*5)*(1-.09*i),u=160+a*22+r()*48,d=h*c*.58,y=f+h*.44;e.beginPath(),e.moveTo(0,f),e.quadraticCurveTo(d,f-1.6,h*c,f+h*.65),e.quadraticCurveTo(d,y+3,0,f),e.fillStyle=a?X(u,4,14,-24):X(u,-13,7,-6),e.fill(),T(e,u+15,.45,0,f,d,y)}}})}function pa(e,t){te(e,3,2,!0,t,(a,n,s)=>{const r=199+s()*15;e.fillStyle=X(r,4,0,-7),e.fillRect(0,0,a,n+.5);for(let o=0;o<65;o++){const l=s()*a,i=s()*n,c=Math.min(n,i+6+s()*50),f=(s()-.5)*3.8;e.beginPath(),e.moveTo(l,i),e.bezierCurveTo(l+f,i+4,l-f,c-5,l+f*.45,c),e.strokeStyle=O(r+(s()-.58)*37),e.lineWidth=.4+s()*1.15,e.stroke()}e.beginPath(),e.moveTo(0,n-1.2);for(let o=1;o<=9;o++)e.lineTo(o*a/9,n-s()*1.8);e.strokeStyle=O(r-25),e.lineWidth=1,e.stroke(),T(e,r-18,.9,.5,n*.15,.8,n)})}function ya(e,t,a){te(e,8,8,!1,a,(n,s,r)=>{for(let o=0;o<(t?3:38);o++){const l=n*r(),i=s*r(),c=r()*dt,f=t?n*(.22+r()*.42):.8+r()*2.1,h=Math.cos(c)*f,u=Math.sin(c)*f,d=208+(r()-.55)*(t?22:32);e.beginPath(),e.moveTo(l,i),e.quadraticCurveTo(l+h*.57-u*.09,i+u*.54+h*.09,l+h,i+u),e.strokeStyle=X(d,2,0,-3),e.lineWidth=t?.7:.45,e.stroke()}})}function wa(e,t,a){const n=t==="glazing"||t==="solar",s=t==="riveted"||t==="cassette"||t==="service-panel";te(e,n||s?3:6,n?4:s?3:2,!n,a,(r,o,l)=>{const i=199+l()*19,c=e.createLinearGradient(0,0,r,n?o*.63:0),f=h=>t==="solar"?X(h,-32,-7,21):n?X(h,-18,5,11):O(h);if(c.addColorStop(0,f(i-(n?27:12))),c.addColorStop(.44,n?X(i+6,-2,12,22):O(i+5)),c.addColorStop(.46,f(i+(n?2:5))),c.addColorStop(1,f(i-4)),e.fillStyle=c,e.fillRect(0,0,r+.2,o+.2),T(e,i-(n?81:47),n?3.3:2.4,1.5,0,1.5,o),T(e,i+26,1,3,0,3,o),T(e,i-46,n?2.7:1.2,0,o-1,r,o-1),s){for(const h of[6,r-5])for(const u of[5,o-6])e.fillStyle=O(i-63),e.beginPath(),e.arc(h,u,1.35,0,dt),e.fill(),e.fillStyle=O(i+25),e.fillRect(h-.7,u-.9,1.1,.9);if(t==="service-panel"&&l()<.42){e.fillStyle=O(i-21),e.fillRect(r*.3,o*.28,r*.43,o*.38);for(let h=0;h<6;h++)T(e,i-66,1.5,r*.34,o*.32+h*o*.052,r*.69,o*.32+h*o*.052);e.fillStyle="#685e66",e.fillRect(r*.29,o*.68,r*.36,4),e.fillStyle=l()<.7?"#83f3ec":"#ffc98b",e.fillRect(r*.31,o*.68+.7,r*.26,2.4)}else if(t==="cassette"){const h=o*.78;T(e,i-21,1.25,6,h,r*.3,h),T(e,i-21,1.25,r*.3,h,r*.36,h+5),T(e,i-21,1.25,r*.36,h+5,r-7,h+5),e.fillStyle=l()<.78?"#81c9db":"#dcaa6b",e.fillRect(r*.4,h+3.5,r*.23,2.5)}}else if(t==="solar"){for(let h=1;h<8;h++)T(e,i-34,.85,h*r/8,1,h*r/8,o-2);for(let h=1;h<6;h++)T(e,i+15,.65,3,h*o/6,r,h*o/6)}})}function Ze(e,t,a){const n=e+1,s=new Float32Array(n*(t+1));for(let r=0;r<t;r++){for(let o=0;o<e;o++)s[r*n+o]=a()-.5;s[r*n+e]=s[r*n]}return s.copyWithin(t*n,0,n),(r,o)=>{const l=r*e,i=o*t,c=Math.floor(l),f=Math.floor(i),h=f*n+c,u=l-c,d=i-f,y=u*u*(3-2*u),g=d*d*(3-2*d),m=s[h]+(s[h+1]-s[h])*y,v=s[h+n]+(s[h+n+1]-s[h+n])*y;return m+(v-m)*g}}function ba(e,t,a,n=0){let s=n|0;for(let p=0;p<a.length;p++)s=Math.imul(s,31)+a.charCodeAt(p)|0;switch(e.save(),e.scale(t/ce,t/ce),e.fillStyle=O(209),e.fillRect(0,0,ce,ce),a){case"tile":case"slate":case"slab":case"shingle":case"obsidian":case"leaf-scale":ua(e,a,s);break;case"paving":case"brick-courses":case"terrace-clay":case"stone-flags":case"sandstone-flags":case"roof-slabs":case"dressed-courses":fa(e,a,s);break;case"country-clay":case"pressed-clay":ha(e,a==="pressed-clay",s);break;case"lime-terrace":da(e,s);break;case"bark":pa(e,s);break;case"felt":case"hide":ya(e,a==="hide",s);break;case"pantile":case"glazed":case"bamboo":ma(e,a,s);break;case"palm":case"thatch":case"reed":ga(e,a,s);break;case"canopy":va(e,s);break;case"metal":case"riveted":case"cassette":case"service-panel":case"glazing":case"solar":case"bitumen":wa(e,a,s);break}e.restore();const r=Ue(s^199907593),o=a==="turf",l=a==="fungal"||a==="membrane",i=a==="felt"||a==="hide",c=a==="earth"||a==="bitumen",f=a==="shingle"||a==="bark",h=Ze(5,a==="snow"?9:5,r),u=Ze(o?39:a==="fungal"?10:18,o?30:a==="fungal"?9:16,r),d=Ze(f?112:84,f?9:79,r),y=e.getImageData(0,0,t,t),g=y.data;let m=0;for(let p=0;p<t;p++){const b=(p+.5)/t;for(let M=0;M<t;M++){const w=(M+.5)/t,x=(p*t+M)*4,R=u(w,b),_=d(w,b);let z=0,I=0,P=0,Y=0;if(l)if(a==="fungal"){const H=Math.max(0,Math.min(1,(R+_*.075-.24)*8));z=22*H+R*6,I=4+10*H,P=-2+8*H,Y=-4+3*H}else{const H=Math.abs(R+.12*_);z=H<.034?18:H<.069?-13:R*34,H<.034?(I=-32,P=28,Y=8):(I=6,P=-4,Y=10)}else if(a==="cuticle")z=3.8*Math.sin(2*Math.PI*(b*28+h(w,b)*1.8+R*.38))+4*R,I=3*R,Y=-3*R;else if(a==="pores"){const H=Math.cos(2*Math.PI*w*53+R)*Math.cos(2*Math.PI*b*48+.6*_);z=-11*Math.max(0,(H-.4)/.6)}else o?(I=46*R-6,P=10,Y=-18-18*R):a==="earth"&&Math.abs(R+.07*_)<.015&&h(w,b)>.1&&(z=-23);const Q=z+(o?38:i?12:19)*h(w,b)+(o?60:i?5:11)*R+(o||f?31:c?22:i?6:10)*_+(r()-.5)*(c?24:o?19:i?5:9);g[x]+=Q+I,g[x+1]+=Q+P,g[x+2]+=Q+Y,m+=.2126*g[x]+.7152*g[x+1]+.0722*g[x+2]}}const v=209-m/(t*t);for(let p=0;p<g.length;p+=4)g[p]+=v,g[p+1]+=v,g[p+2]+=v;e.putImageData(y,0,0)}const ue=256,ge=128,Ct=1+Math.log2(ue),ae=[],zt=new Map;function fe(e,t,a,n,s){const r=e==="roof"?ca(t,a,n,s):eo(t,a);if(!r)return 0;const o=e+"/"+r,l=zt.get(o);return l!==void 0?l:ae.length===ge?0:(ae.push({kind:e,culture:t,material:a,style:r}),zt.set(o,ae.length),ae.length)}const wn=()=>ae.length,ka={rubble:[0,0,.95],coursedStone:[0,0,.16],sandstone:[0,1,.14],barkSheets:[1,0,.89],bark:[1,0,.82],lime:[0,1,.86],"lime-terrace":[0,1,.28],whitewash:[0,1,.9],timberInfill:[0,1,.3],felt:[1,1,.84]};let he;function xa(){return he||(he=new Image,he.src=new URL(""+new URL("houseMaterials-Bg59hmf7.webp",import.meta.url).href,import.meta.url).href),he}const it=new Set;function Ma(e){if(!(!it.delete(e)||it.size)){for(const t of ae)t.mips=void 0;he=void 0}}function Sa(e,t){const a=ae[e-1];if(!a||typeof document>"u")return[];if(t&&it.add(t),a.mips)return a.mips;const n=ka[a.style],s=n&&typeof Image<"u"?xa():void 0;if(s&&!s.complete)return[];const r=[];for(let o=ue;o>=1;o/=2){const l=document.createElement("canvas");l.width=l.height=o;const i=l.getContext("2d");if(!i)return[];if(r.length)i.drawImage(r[r.length-1],0,0,o,o);else if(a.kind==="roof"?ba(i,o,a.style):ra(i,o,a.culture,a.material),s&&n&&s.naturalWidth){const c=s.naturalWidth/2;i.globalAlpha=n[2],i.drawImage(s,n[0]*c,n[1]*c,c,c,0,0,o,o),i.globalAlpha=1}r.push(l)}return a.mips=r,r}class bn{constructor(t){this.gl=t}texture;ready=0;charge;step(t){if(this.ready>=ae.length)return!0;const a=Sa(this.ready+1,this);if(!a.length)return!he||he.complete;const n=this.gl;if(this.texture)n.bindTexture(n.TEXTURE_2D_ARRAY,this.texture);else{if(this.texture=n.createTexture()??void 0,!this.texture)return!0;n.bindTexture(n.TEXTURE_2D_ARRAY,this.texture),t?.(),n.texStorage3D(n.TEXTURE_2D_ARRAY,Ct,n.RGBA8,ue,ue,ge),this.charge=Fo(n).ledger.charge({owner:"houses:surfaces",priority:"required",format:"RGBA8",width:ue,height:ue,layers:ge,levels:Ct}),n.texParameteri(n.TEXTURE_2D_ARRAY,n.TEXTURE_MIN_FILTER,n.LINEAR_MIPMAP_LINEAR),n.texParameteri(n.TEXTURE_2D_ARRAY,n.TEXTURE_MAG_FILTER,n.LINEAR),n.texParameteri(n.TEXTURE_2D_ARRAY,n.TEXTURE_WRAP_S,n.REPEAT),n.texParameteri(n.TEXTURE_2D_ARRAY,n.TEXTURE_WRAP_T,n.REPEAT);const s=n.getExtension("EXT_texture_filter_anisotropic");s&&n.texParameterf(n.TEXTURE_2D_ARRAY,s.TEXTURE_MAX_ANISOTROPY_EXT,Math.min(4,n.getParameter(s.MAX_TEXTURE_MAX_ANISOTROPY_EXT)))}t?.();for(const[s,r]of a.entries())n.texSubImage3D(n.TEXTURE_2D_ARRAY,s,0,0,this.ready,r.width,r.height,1,n.RGBA,n.UNSIGNED_BYTE,r);return n.bindTexture(n.TEXTURE_2D_ARRAY,null),this.ready++,this.ready>=ae.length}lost(){this.charge?.release(),this.charge=void 0,this.texture=void 0,this.ready=0}dispose(){Ma(this),this.texture&&this.gl.deleteTexture(this.texture),this.lost()}}const kn=`
vec3 houseFaceColor(float value){
  uint c=uint(value<0.?-value-1.:value);
  return vec3(float(c>>16u),float((c>>8u)&255u),float(c&255u))/255.;
}`,Ra=`
uniform highp sampler2DArray uHouseSurface;
uniform float uHouseSurfaceReady;
vec3 houseSurface(vec3 base, float layer, vec3 N, vec3 p, vec3 surfaceMetres){
  float variation=floor(max(0.,layer-1.)/${ge}.);
  layer-=variation*${ge}.;
  if(layer<.5||layer>uHouseSurfaceReady)return base;
  vec2 uv=surfaceMetres.xy/3.+vec2(variation*.237,0.);
  vec2 dx=dFdx(uv),dy=dFdy(uv);
  float footprint=max(length(dx),length(dy));
  float fade=1.-smoothstep(.055,.34,footprint);
  vec3 ink=textureGrad(uHouseSurface,vec3(uv,layer-1.),dx,dy).rgb;
  vec3 pigment=mix(vec3(1.),ink/.82,.9);
  // Slow changes of exposure across the whole building, independent of the repeating units.
  // Both block grids are multiples of 256 m; these phases remain fixed as the mesh changes level.
  float phi=variation*1.87;
  float warp=sin(dot(p,vec3(-.1963495,.29,.3926991))-phi);
  float weather=sin(dot(p,vec3(.0981748,.16,.1963495))+phi+1.2*warp);
  weather+=.34*sin(dot(p,vec3(.3926991,.37,-.0981748))+phi+.65*warp);
  pigment*=vec3(1.)+weather*vec3(.023,.019,.014)-variation*vec3(.006,.009,.012);
  // Z carries distance below a real overhanging eave, or a value beyond its reach.
  pigment*=mix(.85,1.,smoothstep(0.,.48,surfaceMetres.z));
  vec3 px=dFdx(p),py=dFdy(p);
  vec3 rx=cross(py,N),ry=cross(N,px);
  float determinant=dot(px,rx);
  if(footprint<.035&&abs(determinant)>1e-10){
    const float t=1./256.;
    const vec3 luma=vec3(.2126,.7152,.0722);
    vec3 plusU=textureGrad(uHouseSurface,vec3(uv+vec2(t,0.),layer-1.),dx,dy).rgb;
    vec3 plusV=textureGrad(uHouseSurface,vec3(uv+vec2(0.,t),layer-1.),dx,dy).rgb;
    // About two centimetres between the darkest recess and brightest raised unit.
    vec2 dh=vec2(dot(plusU-ink,luma),dot(plusV-ink,luma))*(.022/t);
    vec3 gradient=(dot(dh,dx)*rx+dot(dh,dy)*ry)/determinant;
    gradient/=max(1.,length(gradient)/.5);
    vec3 bumped=normalize(N-gradient);
    float relief=buildingLight(bumped)/buildingLight(N);
    pigment*=mix(1.,relief,1.-smoothstep(.008,.035,footprint));
  }
  return base*mix(vec3(1.),pigment,fade);
}`,Qe=3,Nt=Math.PI*2;function Pt(e,t,a,n=0,s){const r=e[0]?.outer??[];let o=0,l=0;for(const v of r)o+=v.x,l+=v.y;o/=r.length||1,l/=r.length||1;let i=0,c=0,f=1,h=0,u=1/0,d=0;const y=[];for(const[v,p]of r.entries()){const b=r[(v+1)%r.length],M=b.x-p.x,w=b.y-p.y,x=Math.hypot(M,w),R=Math.hypot(p.x-o,p.y-l);u=Math.min(u,R),d=Math.max(d,R),!(x<.001)&&(y.push({x:p.x,y:p.y,dx:M/x,dy:w/x,length:x,start:i}),i+=x,x>c&&(c=x,f=M/x,h=w/x))}const g=r.reduce((v,p)=>Math.max(v,Math.abs((p.x-o)*h-(p.y-l)*f)),.01),m=Math.max(Qe,Math.round(i/Qe)*Qe);return{cx:o,cy:l,ax:f,ay:h,halfWidth:g,edges:y,eave:t,rise:a,overhang:n,form:s,radius:d,round:r.length>=7&&u>.75*d,loop:m,stretch:i?m/i:1}}function Ta(e,t,a){if(e.round){const o=Math.atan2(a.y-e.cy,a.x-e.cx);return l=>{const i=Math.atan2(l[1]-e.cy,l[0]-e.cx);return[(i/Nt+Math.round((o-i)/Nt))*e.loop,e.eave-l[2]]}}let n,s=1/0;const r=Math.hypot(t[0],t[1])||1;for(const o of e.edges){if(Math.abs(o.dx*t[1]-o.dy*t[0])<.91*r)continue;const l=a.x-o.x,i=a.y-o.y,c=Math.min(o.length,Math.max(0,l*o.dx+i*o.dy)),f=(l-c*o.dx)**2+(i-c*o.dy)**2;f<s&&(n=o,s=f)}if(n){const o=n;return l=>[(o.start+(l[0]-o.x)*o.dx+(l[1]-o.y)*o.dy)*e.stretch,e.eave-l[2]]}return o=>[(-(o[0]-e.cx)*t[1]+(o[1]-e.cy)*t[0])/r,e.eave-o[2]]}function _a(e){const t=new Map,a=Pt(e.footprint,e.ground_z_m,0);if(!j(e))for(const n of e.volumes){const s=Pt(n.footprint,n.z_m+n.wall_height_m,n.roof_height_m,n.overhang_m,n.displayRoofForm);t.set(n.materials,s);for(const r of n.levels)r.materials&&t.set(r.materials,s)}return(n,s,r)=>{const o=t.get(n.materials)??a,[l,i,c]=n.normal,f=Math.hypot(l,i);if(r&&f>.01){const g=p=>(-(p[0]-o.cx)*i+(p[1]-o.cy)*l)/f,m=Math.min(...n.points.map(g)),v=Math.max(...n.points.map(p=>p[2]));return p=>[g(p)-m,v-p[2]]}const h=s.startsWith("city3d:tree:crown")||s.startsWith("city3d:cover:fungal"),u=s.startsWith("city3d:cover:")||s===n.materials.cladding;if(!h&&(!u&&Math.abs(c)<.85||Math.abs(c)<.09&&o.form!=="barrel")){const[g,m,v]=n.points,p=Ta(o,n.normal,{x:(g[0]+m[0]+v[0])/3,y:(g[1]+m[1]+v[1])/3}),b=o.form==="gable"&&Math.abs(l*o.ax+i*o.ay)>.7;return p.underEave=n.surface==="wall"&&!b&&o.overhang>.09&&!n.material,p}if(u&&o.form==="barrel"&&o.rise>.01)return g=>{const m=g[0]-o.cx,v=g[1]-o.cy,p=Math.atan2((-m*o.ay+v*o.ax)/o.halfWidth,Math.max(0,g[2]-o.eave)/o.rise);return[m*o.ax+v*o.ay,p*(o.halfWidth+o.rise)*.5]};if(h||o.round||o.form==="dome"||o.form==="tent"||o.form==="cone"||f<.02){const g=o.radius>.01?Math.min(1.45,Math.hypot(o.radius,o.rise)/o.radius):1;return m=>{const v=m[0]-o.cx,p=m[1]-o.cy;return[(v*o.ax+p*o.ay)*g,(-v*o.ay+p*o.ax)*g]}}const d=l/f,y=i/f;return g=>{const m=g[0]-o.cx,v=g[1]-o.cy;return[-m*y+v*d,(m*d+v*y)*c-(g[2]-o.eave)*f]}}}const Be=10,Aa=1024;function ut(e,t=!1){t&&e.culture?.culture==="wizard-city"&&!j(e)&&(e=Ut(e));const a=[1/0,1/0,e.ground_z_m,-1/0,-1/0,e.ground_z_m+Se(e)],n=j(e)?[]:e.structural_features;for(const s of[e.footprint,e.roof_footprint,...n.map(r=>r.surface)])for(const r of s)for(const o of r.outer)a[0]=Math.min(a[0],o.x),a[1]=Math.min(a[1],o.y),a[3]=Math.max(a[3],o.x),a[4]=Math.max(a[4],o.y);if(!j(e))for(const s of[...e.volumes.map(r=>r.foundation),...e.structural_foundations??[]])s&&(a[2]=Math.min(a[2],s.z_min_m));for(const s of n)a[2]=Math.min(a[2],s.z_m),a[5]=Math.max(a[5],s.z_m+s.height_m);for(const s of n)for(const r of s.vertices3d){const o=[r.x,r.y,r.z];for(let l=0;l<3;l++)a[l]=Math.min(a[l],o[l]),a[l+3]=Math.max(a[l+3],o[l])}if(t&&!j(e)&&e.volumes.length){const s=$t(e);if(s)for(const r of s.lines)for(const o of r.points){const l=r.half+.48;a[0]=Math.min(a[0],o.x-l),a[1]=Math.min(a[1],o.y-l),a[2]=Math.min(a[2],o.g-.2),a[3]=Math.max(a[3],o.x+l),a[4]=Math.max(a[4],o.y+l),a[5]=Math.max(a[5],o.g+r.height+Math.max(.85,r.height*.22))}else qo(e,a)}return a}const $e=e=>/^city3d-(wall|bridge|quay|harbour|stairs)/.test(e.id)||!Number.isFinite(e.ground_z_m)?1/0:e.ground_z_m,Ea=(e,t,a,n,s,r,o)=>{o[0]=s,o[1]=r??Math.min(s,t)},to=(e,t)=>e+(t===void 0?0:64*Math.max(1,Math.min(15,Math.round(t*15))));function $(e){return e.startsWith("rgb")?e.match(/[\d.]+/g).slice(0,3).map(Number).map(t=>t/255):[1,3,5].map(t=>parseInt(e.slice(t,t+2),16)/255)}function Ia(e){const t=/^city3d:(cover|wall|road):(.+)$/.exec(e??"");return t?t[1]==="cover"?Ro(t[2]):t[1]==="wall"?To(t[2]):Kt.road[t[2]]??-1:-1}const La={tile:1,pantile:2,glazed:3,slate:4,slab:5,paving:6,thatch:7,reed:8,palm:9,turf:10,shingle:11,bark:12,bamboo:13,earth:14,lime:15,metal:16,felt:17,hide:18},oo={plaster:19,timber:20,wood:21,brick:22,stone:23,earth:24,wattle:25,bamboo:26,coral:27,hide:18,ashlar:29,concrete:30,glass:31,steel:16},Ot=16,ao=e=>Math.max(1,Math.min(15,Math.round(e*15))),Ca=new Set(["concrete","glass","steel"]),za=/church|cathedral|temple|mosque|minaret|shrine|pagoda|worship|religious|monument|stadium|arena|silo|tank|chimney|wall|gate|beacon|lighthouse|defensive|castle/;function Na(e,t,a,n){const s=n?0:e==="mixed"?.9:e==="domestic"?.85:e==="workshop"?.45:0;return a<s?Math.round(10*Math.min(1,.55+.04*t)*(.6+.4*a/s)):0}const Pa=(e,t,a)=>(t*a[0]-e*a[1])/(Math.hypot(a[0],a[1])||1);function Oa(e,t,a,n,s){for(const r of e){let o;for(const d of t)d.along>r.low-.5&&d.along<r.high+.5&&Math.abs(d.plane-r.plane)<.35&&d.normal[0]*r.normal[0]+d.normal[1]*r.normal[1]>.95&&(!o||d.height<o.height-.1||d.height<o.height+.1&&d.along<o.along)&&(o=d);const l=a===void 0||n?r.level>10&&s?r.low:void 0:a;if(!o&&l===void 0)continue;const i=o?o.along:l,c=o?o.height:1.4,f=r.batch.data,h=Math.floor((i%32+32)%32*2)%64,u=Math.max(0,Math.min(63,Math.round(c*2)));for(let d=0;d<3;d++){const y=r.at+d*Be,g=(m,v)=>{const p=f[y+m];f[y+m]=p<0||Object.is(p,-0)?p-v:p+v};if(s){g(7,Ot+r.level+32*h),g(8,u);continue}g(6,2*(Ot+r.level)),g(7,2*h),g(8,2*u)}}}const Bt=32,Ba=$("#647779"),Wa=$("#826549"),Wt={roof:$("#e7ddca"),wall:$("#e4d8bf")},Da=33,Ga=34,Ne=new Map,Pe=new Map;function Me(e){let t=Ne.get(e);return t===void 0&&(Ne.size>4096&&Ne.clear(),Ne.set(e,t=/^city3d:(cover|wall):([a-z]+)$/.exec(e))),t}function no(e){const t=e??"";let a=Pe.get(t);return a===void 0&&(Pe.size>4096&&Pe.clear(),Pe.set(t,a=/@([0-9a-f]{6}|[0-9a-f]{3})$/.exec(t))),a}function Ha(e,t,a){const n=Me(e??"");if(!n)return 0;if(n[1]==="wall")return oo[n[2]]??0;const s=st(n[2],Math.abs(t[2])>.995*(Math.hypot(t[0],t[1],t[2])||1),a);return s?La[s]:0}const Fa={tile:"tile",thatch:"thatch",wood:"shingle",stone:"slab",earth:"earth",fabric:"felt",snow:"snow",plain:"lime"},Ua={tile:"brick",thatch:"wattle",wood:"wood",stone:"stone",earth:"earth",fabric:"hide",snow:"snow",plain:"plaster"};function $a(e,t,a,n,s){const r=t.indexOf("@");if(r>=0&&t.startsWith("city3d:")&&(t=t.slice(0,r)),t==="city3d:tree:trunk")return fe("wall",a,"trunk");if(t==="city3d:tree:crown")return fe("roof",a,"canopy");const o=Me(t);if(o?.[1]==="wall")return o[2]in oo?fe("wall",a,o[2]):0;if(o?.[1]==="cover")return fe("roof",a,o[2],Lt(e.normal,s));if(t&&t!==e.materials.coating&&t!==e.materials.cladding)return 0;const l=n.get(t),i=e.surface==="roof";return t&&!l?0:i?fe("roof",a,t,Lt(e.normal,s),Fa[l??"plain"]):fe("wall",a,Ua[l??"plain"])}function Ya(e,t,a,n){if(a<0)return[0,0];const s=Lo(a),r=t[0],o=t[1],l=Math.abs(t[2]),i=Math.hypot(r,o);if(l<.3&&i>1e-6)return[(e[0]*-o+e[1]*r)/i/s,-e[2]/s];const c=i<.02?Math.cos(n):r/i,f=i<.02?Math.sin(n):o/i;return[(e[0]*f-e[1]*c)/s,(e[0]*c+e[1]*f)/Math.max(l,.2)/s]}function so(e,t){const a=t.appearance,n=$e(e),s=Number.isFinite(n)&&!e.id.startsWith("city3d-")&&!ft(e),r=e.programme,o=!!a.textured&&a.roof!=="crafted",l=ct(t.look?.frame.palette),i=s&&a.diagnostic==="none";let c;if(l.houseInset&&i&&!r?.landmark){const[f,h,,u,d]=ut(e);u>f&&d>h&&(c=[(f+u)/2,(h+d)/2,Math.min(.065,2*l.houseInset/Math.max(u-f,d-h))])}return{building:e,culture:e.culture?.culture??"",tone:Math.round(Jt(e.id)/4294967295*15)/15,role:`${r?.role??""}${r?.landmark?" monument":""}`,house:s,crafted:s&&Fe(a),buildingValue:i?l.buildingValue:void 0,fittings:i?l.roofFittings:void 0,inset:c,item:t.look&&!o&&a.diagnostic==="none"?t.look.item(e.id):void 0,catalogue:{materials:t.materials},colors:new Map,snow:a.style!=="silhouette"&&a.diagnostic==="none"?Zt(t.snowAltitudes.get(e.id)??e.ground_z_m,a.roofSnow):0}}function ro(e,t,a,n,s){const r=s.appearance,o=e.building,l=e.culture,i=no(a),c=i?a.slice(0,i.index):a,f=e.item,h=f&&t.surface!=="yard"?Ho(t.materials):void 0;if(e.fittings&&h&&t.surface==="roof"&&ht(c)){const w=c.startsWith("city3d:detail:skylight")?e.fittings.skylight:e.fittings.chimney;return{color:$(Tt(s.look.frame,f,{...h,normal:t.normal}).color).map(x=>Math.min(1,x*w)),cls:0}}let u;const y=(l==="myconid"||l==="myconid-colony")&&t.surface==="roof"&&i?.[1].length===6&&a!==t.materials.cladding||e.crafted&&!!i&&(c?.includes("@")||a!==t.materials.cladding&&a!==t.materials.coating);if(h&&t.surface==="roof"&&c?.startsWith("city3d:cover:")&&!y){if(t.normal!==e.lastNormal||t.materials!==e.lastSlots){const w=Tt(s.look.frame,f,{...h,normal:t.normal});e.lastRoof={color:$(w.color),gain:w.gain,family:w.family},e.lastNormal=t.normal,e.lastSlots=t.materials}u=e.lastRoof}e.colorSlots!==t.materials&&(e.colors.clear(),e.colorSlots=t.materials);const g=!!h&&a===t.materials.coating,m=t.surface+"|"+a;let v=u?.color??e.colors.get(m);if(!v&&g&&(v=$(_o(s.look.frame,f,h)),e.colors.set(m,v)),!v){const w=Ao(t.materials,o.function,Se(o),r,c,e.catalogue);if(v=$(t.surface==="roof"?w.roof:w.wall),r.diagnostic==="none"||t.surface==="yard"){if(i?.[1].length===6)v=$(`#${i[1]}`);else if(i)v=v.map((I,P)=>Math.min(1,I*parseInt(i[1][P],16)/8));else if(l&&!o.id.startsWith("city3d-")){const I=H=>/(?:^|[:/_-])(timber|wood|brick|stone|earth|plaster|bamboo|wattle|hide|coral|tile|slate|thatch|reed|palm|shingle|bark|turf|felt|snow|metal|lead)(?:$|[:/_-])/.exec(H)?.[1]??"",P=I(t.materials.coating||t.materials.infill),Y=I(t.materials.cladding),Q=Eo(f?.paint,l,P,Y,e.tone,e.role+(/tower|minaret|stone/.test(c)?" monument":""));v=t.surface==="roof"?Q.roof:Q.wall}}const x=r.diagnostic==="none"&&o.id.startsWith("city3d-wall:")?r.stoneWall:void 0;x&&c==="city3d:wall:stone"?v=$(t.surface!=="roof"?x.fill:o.id.includes(":tower:")?x.tower:o.id.includes(":gate:")?x.gate:x.fill):x&&t.surface==="roof"&&c==="city3d:cover:tile"?v=$(o.id.includes(":tower:")?x.tower:x.gate):t.surface==="roof"&&r.diagnostic==="none"&&r.colors?.building&&!(e.crafted&&(c?.startsWith("city3d:detail:")||y))&&(v=$(r.colors.building));const R=/^city3d:tree:(crown|trunk)$/.exec(c??"");R&&(v=$(i?.[1].length===6?`#${i[1]}`:R[1]==="crown"?"#5f8247":"#4b5a36")),R?.[1]==="crown"&&r.style!=="silhouette"&&r.diagnostic==="none"&&(v=Io(v)),c==="city3d:water"&&(v=$("#"+(i?.[1]??"8aaeb8")));const _=!e.house&&s.structureColor?.(o.id,a);_&&(v=$(_));const z=e.buildingValue;z!==void 0&&(v=v.map(I=>I*z)),e.colors.set(m,v)}if(e.crafted&&l==="mongol-ordu"&&!r.colors?.building){const w=c==="city3d:cover:felt"?Wt.roof:c==="city3d:wall:hide"?Wt.wall:void 0;w&&(v=v.map((x,R)=>(x+w[R])*.5))}n&&(v=n==="door"?Wa:Ba);const p=!!r.textured&&r.roof!=="crafted",b=e.house&&(r.roof==="minimal"||r.roof==="flat"&&t.surface==="roof"),M=!p&&!b&&t.surface!=="yard"&&r.style==="cartographic"&&r.diagnostic==="none"?u?u.family:Ha(g&&f.paint?.wall?`city3d:wall:${f.paint.wall}`:c,t.normal,l):0;return{color:v,townRoof:u,cls:M}}const io=(e,t,a,n)=>e.planRoofs&&t.house&&a==="roof"&&n<=28?35+n:n,Dt=new WeakMap;let Xa=0;const ja=e=>{let t=Dt.get(e);return t===void 0&&Dt.set(e,t=Xa++),t},et=new Map,qa=e=>{let t=et.get(e);return t===void 0&&et.set(e,t=et.size),t},lo=new Float64Array(3),Va=new Uint32Array(lo.buffer),tt=(e,t)=>e===t||e!==e&&t!==t;class xn{list=[];owners=[];free=[];reused;level=0;last=-1;lastBuilding;lastOwner;get length(){return this.list.length}at(t){t!==this.level&&(this.level=t,this.last=-1,this.lastBuilding=this.lastOwner=void 0)}ownerOf(t,a){const n=this.owners[a]??=new Map;let s=n.get(t);return s||n.set(t,s={holds:0,slots:new Map}),s}hold(t,a){for(const n of t)this.ownerOf(n,a).holds++}release(t,a){const n=this.owners[a];if(n){this.last=-1,this.lastBuilding=this.lastOwner=void 0;for(const s of t){const r=n.get(s);if(!(!r||--r.holds>0)){for(const o of r.slots.values())this.list[o]=void 0,this.free.push(o);n.delete(s)}}}}takeReused(){const t=this.reused;return this.reused=void 0,t}slot(t,a,n,s,r,o,l=t){const i=a.normal,c=this.list[this.last];if(c&&this.lastBuilding===l&&c.normal===i&&c.materials===a.materials&&c.raw===n&&c.surface===a.surface&&c.share===r&&c.aperture===s&&c.project===o&&c.building===t)return this.last;const f=this.lastBuilding===l&&this.lastOwner?this.lastOwner:this.ownerOf(l,this.level),h=j(t);for(let y=0;y<3;y++)lo[y]=i[y]+0;let u=Math.imul(ja(a.materials),2654435761)^Math.imul(qa(n),2246822507)^r*64+(s?s.length*8:0)+(o?4:0)+(h?2:0)+a.surface.length;for(let y=0;y<6;y++)u=Math.imul(u^Va[y]^u>>>15,739982445);let d;for(let y=(u^u>>>13)&1073741823;;y=y+1&1073741823){if(d=f.slots.get(y),d===void 0){d=this.free.pop(),d===void 0?d=this.list.length:(this.reused??=[]).push(d),f.slots.set(y,d),this.list[d]={building:t,surface:a.surface,materials:a.materials,normal:i,raw:n,aperture:s,share:r,project:o};break}const g=this.list[d],m=g.normal;if(g.materials===a.materials&&g.raw===n&&g.surface===a.surface&&g.share===r&&g.aperture===s&&g.project===o&&tt(m[0],i[0])&&tt(m[1],i[1])&&tt(m[2],i[2])&&j(g.building)===h)break}return this.lastBuilding=l,this.lastOwner=f,this.last=d,d}}function Mn(e,t,a,n,s,r=!1){let o;const l=!!ct(n.look?.frame.palette).organicInk;for(let i=t;i<a;i++){const c=e.list[i];if(!c)continue;o?.building!==c.building&&(o=so(c.building,n));const f=(i+(r?i&-1024:0))*4;if(r){const m=f+Aa*4;s[m]=o.inset?.[0]??0,s[m+1]=o.inset?.[1]??0,s[m+2]=o.inset?.[2]??0}if(o.house&&!o.crafted&&!o.fittings&&ht(c.raw)){s[f+3]=-1;continue}const h=ro(o,c,c.raw,c.aperture,n);let u=-(c.normal[0]+c.normal[1])*.4,d=o.snow*c.share/8;if(n.sun&&d){u=Co(c.normal,n.sun)-1;const m=/^city3d:cover:([a-z]+)/.exec(c.raw)?.[1];d=o.snow*Xt(c.normal,u,Yt(c.building.function,c.building.historicalCondition),m)}const y=c.project&&d<.4,g=y&&d?jt(h.color,d,u,h.townRoof&&n.look.frame.night?qt:Vt(n.look?.frame.palette??n.appearance.palette)):h.color;s[f]=g[0],s[f+1]=g[1],s[f+2]=g[2],s[f+3]=(d>0&&!y?ao(d):0)+16*to(io(n,o,c.surface,h.cls),h.townRoof?.gain)+(!l&&/^city3d:tree:/.test(c.raw)?Ka:0)}}const Ka=16384,ot=new Float64Array(2),Gt=new WeakMap;function be(e,t,a,n,s,r,o=Ea,l){const i=a.appearance,c=new Map,f=i.roof==="crafted",h=!!i.textured&&!f,u=h?void 0:a.slots,{houseInset:d,roofFittings:y}=ct(a.look?.frame.palette),g=Fe(i)?new Map(a.materials.map(b=>[b.id,b.pattern])):void 0,m=[],v=[];for(const b of e){const M=l?l(b):b,w=g&&M.culture?.culture==="wizard-city"&&!j(M)?Ut(M):M,x=w.culture?.culture??"",R=Jt(w.id),_=(R>>>30)*ge,z=w.programme,I=$e(w),P=Number.isFinite(I)&&!w.id.startsWith("city3d-")&&!ft(w);let Y=1,Q=0,H=0;if(!u&&d&&P&&!z?.landmark){const[k,K,,A,B]=ut(w);A>k&&B>K&&(Q=(k+A)/2,H=(K+B)/2,Y-=Math.min(.065,2*d/Math.max(A-k,B-K)))}const mt=Mo([0,0],w.footprint[0]?.outer??[]),de=P?g:void 0,gt=de?_a(w):void 0,Ye=w.historicalCondition,Xe=!Ye||Ye==="occupied"||Ye==="underoccupied",vt=P&&!h&&Xe?Na(w.function,Se(w),(R>>>8&255)/256,!!z?.landmark):0,pt=So(x),je=P&&!h&&Xe&&x!=="post-apocalyptic-ruins"?Se(w):0,yt=je>13&&!za.test(`${z?.role??""} ${w.function}`),wt=yt?13+(R&1)+(je>25?1:0):je>0&&(R>>>20&15)<14?11+(R&1):0,ve=yt&&pt;m.length=v.length=0;const bt=w.id.startsWith("city3d-wall:"),fo=(u||a.roofInk&&i.diagnostic==="none")&&(P||bt&&(u||i.stoneWall)),kt=u?void 0:so(w,a),ho=(k,K=0,A=0,B=0)=>{const ne=k.material??(k.surface==="roof"?k.materials.cladding:k.materials.coating),pe=Xe?ne:ne.replace(/^city3d:wall:lit(?=@|$)/,"city3d:wall:opening"),ye=no(pe),J=ye?pe.slice(0,ye.index):pe;let se;if(de&&(J==="city3d:wall:opening"||J==="city3d:wall:lit")&&Math.abs(k.normal[2])<.5*Math.hypot(k.normal[0],k.normal[1],k.normal[2])){const S=(k.ground?.[0]??I)+.3;se=k.entrance||k.points.some(E=>E[2]<=S)?"door":"window"}if(ve&&(J==="city3d:wall:opening"||J==="city3d:wall:lit")&&k.points.every(S=>S[2]>I+2.6))return;const mo=P&&(i.roof==="minimal"||i.roof==="flat"&&k.surface==="roof"),Re=h&&!mo&&!A&&k.surface!=="yard"?Ia(J??(k.surface==="roof"?k.materials.cladding:k.materials.coating)):-1,Te=ve&&!se&&k.surface!=="roof"&&Me(J??"")?.[1]==="wall"?0:se?fe("wall",x,se):de&&(u||A<.4)&&k.surface!=="yard"?$a(k,J??"",x,de,z?.role??""):0,go=Te&&!se?Te+_:Te,re=Te&&gt?gt(k,J??"",!!se):void 0,ie=k.lateral,Ke=ie?k.normal[2]>.5?Ga:Da:J==="city3d:wall:lit"?Bt:-1;let W,_e=!1,Mt,Ae,Ee,we,Ie=0,Le=0,St=0;if(u)we=u.slot(w,k,pe,se,B,!!re,b),Ie=K>>3,!re&&k.surface==="roof"&&Math.hypot(k.normal[0],k.normal[1])<.02&&(Le=mt),Ae=Math.max(0,Ke),Ee="slot";else{const S=ro(kt,k,pe,se,a);W=S.color,Mt=S.townRoof?.gain,_e=i.diagnostic==="none"&&(!!i.colors?.building&&k.surface==="roof"||ye?.[1].length===6||!!x&&!w.id.startsWith("city3d-"));const E=W;A&&(W=jt(W,A,-(k.normal[0]+k.normal[1])*.4,S.townRoof&&a.look.frame.night?qt:Vt(a.look?.frame.palette??a.appearance.palette)));const G=A>0&&!h&&!re,U=G?ao(A):0;we=(G?E[0]:W[0])+2*U,Ie=G?E[1]:W[1],Le=G?E[2]:W[2],St=re?Math.round(W[0]*255)<<16|Math.round(W[1]*255)<<8|Math.round(W[2]*255):0,Ae=Ke>=0?Ke:io(a,kt,k.surface,S.cls),Ee=h?`${W.join(",")}|${Re}|${_e}|${!!A}`:A?"vertex-colour|true":"vertex-colour|false"}const Je=(1+(to(Ae,Mt)+go*1024)/32)/(ie?1:Math.hypot(k.normal[0],k.normal[1],k.normal[2])||1);let q=c.get(Ee);if(!q){const S=Kt.layers[Re]?.mean_rgb,E=S&&_e&&W?W.map((G,U)=>G/Math.max(.04,S[U]/255)):ye?.[1].length===3?[...ye[1]].map(G=>parseInt(G,16)/8):[1,1,1];q={batch:{color:h&&W?W:[1,1,1],tint:E,recolored:_e,vcolor:!h,palette:[],stride:Be,data:new Float32Array(4096)},length:0,seen:a.collectPalette===!1||u?void 0:new Set},c.set(Ee,q)}const le=q.batch,C=k.points;if(W&&q.seen&&(A||!q.seen.has(W))){const S=W;A||q.seen.add(S),le.palette.some(E=>E[0]===S[0]&&E[1]===S[1]&&E[2]===S[2])||le.palette.push(S)}if(q.length+C.length*Be>le.data.length){const S=new Float32Array(Math.max(le.data.length*2,q.length+C.length*Be));S.set(le.data.subarray(0,q.length)),le.data=S}const F=le.data;let D=q.length;if((vt||wt)&&!re&&!ie&&Math.abs(k.normal[2])<.3){const S=k.normal,E=Math.hypot(S[0],S[1])||1,G=(C[0][0]*S[0]+C[0][1]*S[1])/E;if(Ae===Bt){const U=Pa((C[0][0]+C[1][0]+C[2][0])/3-t[0],(C[0][1]+C[1][1]+C[2][1])/3-t[1],S),Z=(Math.min(C[0][2],C[1][2],C[2][2])+Math.max(C[0][2],C[1][2],C[2][2]))/2-I,oe=v.at(-1);oe&&oe.plane===G&&Math.abs(oe.along-U)<1&&Math.abs(oe.height-Z)<.2?oe.along=(oe.along+U)/2:v.push({normal:S,plane:G,along:U,height:Z})}else if(k.surface==="wall"||Me(J??"")?.[1]==="wall"){let U=1/0,Z=-1/0;for(let Ce=0;Ce<C.length;Ce++){const ze=((C[Ce][1]-t[1])*S[0]-(C[Ce][0]-t[0])*S[1])/E;ze<U&&(U=ze),ze>Z&&(Z=ze)}const oe=pt||Ca.has(Me(J??"")?.[2]??"")?wt:vt;oe&&m.push({batch:le,at:D,normal:S,plane:G,low:U,high:Z,level:oe})}}for(let S=0;S<C.length;S++){const E=C[S];o(w,I,E[0],E[1],E[2],k.ground?.[S],ot),F[D++]=(Y===1?E[0]:Q+(E[0]-Q)*Y)-t[0],F[D++]=ot[0],F[D++]=(Y===1?E[1]:H+(E[1]-H)*Y)-t[1],F[D++]=(ie?ie[S].x:k.normal[0])*Je,F[D++]=(ie?0:k.normal[2])*Je,F[D++]=(ie?ie[S].y:k.normal[1])*Je;const G=K&7&~(1<<S);if(h){const[U,Z]=Ya(E,k.normal,Re,mt);F[D++]=U,F[D++]=Z,F[D++]=Re+G/8}else if(re){const U=re(E),Z=u?we+G/8:St;F[D++]=U[0],F[D++]=U[1],F[D++]=re.underEave?-(Z+1):Z}else F[D++]=G&1?-we:we,F[D++]=G&2?-Ie:Ie,F[D++]=G&4?-Le:Le;F[D++]=ot[1]}q.length=D},qe=i.style!=="silhouette"&&i.diagnostic==="none"?Zt(a.snowAltitudes.get(w.id)??w.ground_z_m,i.roofSnow):0,uo=qe||u?Yt(w.function,w.historicalCondition):0,xt=(k,K=0)=>{const A=k.material??k.materials.cladding,ne=(qe||u)&&k.surface==="roof"&&!/^city3d:(wall|tree|road|water)/.test(A)&&!w.id.startsWith("city3d-")&&!((u||y)&&ht(A))?Math.round(Xt(k.normal,-(k.normal[0]+k.normal[1])*.4,uo,/^city3d:cover:([a-z]+)/.exec(A)?.[1])*8):0;ho(k,K,qe*ne/8,ne)},Ve=!!de||!!g&&!j(w)&&!!$t(w);if(fo){const k=[];Rt(w,B=>k.push(B),n,s,r,a.yardStrips,Ve,!!(u||y)&&P);const K=()=>jo(k,bt,!!u&&P,!!u&&P);let A;if(u&&!s){let B=Gt.get(w);B||Gt.set(w,B=new Map);const ne=`${n}|${Ve}`;A=B.get(ne),A||B.set(ne,A=K())}else A=K();for(let B=0;B<k.length;B++)xt(k[B],A[B])}else Rt(w,xt,n,s,r,a.yardStrips,Ve);m.length&&Oa(m,ve?[]:v,n||ve?(R>>>16)%32:void 0,!!de&&!ve,!!u)}const p=[];for(const{batch:b,length:M}of c.values())M&&(b.data=b.data.slice(0,M),p.push(b));return p}const ke=256,ee=4,Ht=ke/ee,Ja=12,Za=6,Qa=64,at=[0,0];function en(e,t,a,n,s){const r=$e(e);if(Number.isFinite(r)){s[0]=(r+Math.min(0,t[2]-r))*n,s[1]=r*n+Math.max(0,t[5]-r);return}s[0]=1/0,s[1]=-1/0;for(let o=0;o<4;o++){const l=a.heightAt(t[o&1?3:0],t[o&2?4:1]);s[0]=Math.min(s[0],l-1),s[1]=Math.max(s[1],l+(t[5]-t[2]))}}class Sn{constructor(t,a,n){this.scene=t,this.relief=a,this.exaggeration=n}blocks=[];altitudes=new tn;byKey=new Map;next=0;step(t){const a=this.scene.buildings,n=this.relief,s=this.exaggeration;for(;this.next<a.length;){const r=a[this.next++],o=ut(r),l=(o[0]+o[3])/2,i=(o[1]+o[4])/2,c=ft(r),f=[Math.floor(l/ke)*ke,Math.floor(i/ke)*ke],h=c?"yard":/^city3d-(wall|bridge|quay|harbour|stairs|canal|canopy|boardwalk):/.exec(r.id)?.[1]??"building",u=`${f}/${h}`;let d=this.byKey.get(u);d||(this.byKey.set(u,d={key:u,origin:f,buildings:[],yard:c,boardwalk:h==="boardwalk",width:0,ground:0,minX:1/0,minY:1/0,maxX:-1/0,maxY:-1/0,low:1/0,high:-1/0,levels:h==="boardwalk"?1:3,cells:new Int32Array(ee*ee+1),cellOf:[]}),this.blocks.push(d)),d.buildings.push(r),d.cellOf.push(Math.min(ee-1,Math.floor((l-f[0])/Ht))+ee*Math.min(ee-1,Math.floor((i-f[1])/Ht))),this.altitudes.add(r);const y=lt(r),g=y?Za:Math.min(o[3]-o[0],o[4]-o[1])/Math.sqrt(on(r)),m=c?1:y?.25:Math.max(.25,g*Math.min(Ja,Math.max(o[3]-o[0],o[4]-o[1])));if(d.width+=(c?1:Math.max(1,g))*m,d.ground+=m,d.minX=Math.min(d.minX,o[0]),d.minY=Math.min(d.minY,o[1]),d.maxX=Math.max(d.maxX,o[3]),d.maxY=Math.max(d.maxY,o[4]),en(r,o,n,s,at),d.low=Math.min(d.low,at[0]),d.high=Math.max(d.high,at[1]),this.next%Qa===0&&performance.now()>t)return!1}if(this.next===a.length){if(performance.now()>t)return!1;for(const r of this.blocks){r.width/=r.ground;const o=r.cellOf,l=r.cells,i=new Array(o.length);for(const f of o)l[f+1]++;for(let f=0;f<ee*ee;f++)l[f+1]+=l[f];const c=l.slice(0,ee*ee);for(let f=0;f<o.length;f++)i[c[o[f]]++]=r.buildings[f];for(let f=0;f<i.length;f++)r.buildings[f]=i[f];r.cellOf=void 0}this.next++}return!0}}function Rn(e,t,a){const n=t>0?1/t:1;return(s,r,o,l,i,c,f)=>{if(c===void 0&&Number.isFinite(r)){f[0]=i>=r?i-r:(i-r)*t,f[1]=r*t;return}a?.(o,l);const h=e.groundAt?e.groundAt(o,l):e.heightAt(o,l);f[0]=i-(c??h*n),f[1]=h}}class tn{towns=new Map;owners=new Map;add(t){const a=t.parcel_id?.split("/")[0],n=a?.startsWith("layout-")?a:t.id;let s=this.towns.get(n);s||this.towns.set(n,s={sum:0,count:0}),Number.isFinite(t.ground_z_m)&&(s.sum+=t.ground_z_m,s.count++),this.owners.set(t.id,n)}get(t){const a=this.owners.get(t),n=a===void 0?void 0:this.towns.get(a);return n?n.count?No(n.sum/n.count):0:void 0}}function Tn(e,t,a,n,s){return{appearance:{...t,textured:!1,ambience:void 0,lightsOn:void 0},materials:e.materials??[],collectPalette:!1,planRoofs:!!n,roofInk:!!s||!!t.edges,yardStrips:!0,snowAltitudes:a,look:n,slots:s}}const _n=e=>e.roof==="minimal"?"boxes":Fe(e)?"crafted":"massing";function An(e,t,a,n,s,r){a.slots?.at(t);const o=e.buildings.slice(s,r).filter(m=>t===0||!m.id.startsWith("city3d-stairs"));if(e.yard)return nt(be(o,e.origin,a,t>0,void 0,t,n).map(m=>m.data));const l=Fe(a.appearance),i=m=>j(m)?m:Oo(m,l);if(t!==me)return nt(be(o,e.origin,a,t>0,void 0,void 0,n,t>0?i:void 0).map(m=>m.data));const c=a.appearance.roof==="minimal",f=m=>c?m.id.startsWith("city3d-wall:")||m.id.startsWith("city3d-")&&Ft(m):Ft(m),h=o.filter(f),u=h.length?o.filter(m=>!f(m)):o,d=h.filter(lt),y=d.length?h.filter(m=>!lt(m)):h,g=[...be(u,e.origin,a,!0,void 0,void 0,n,m=>an(m,c)),...d.length?be(d,e.origin,a,!0,void 0,void 0,n):[],...y.length?be(y,e.origin,a,!1,void 0,void 0,n,c?void 0:i):[]];return nt(g.map(m=>m.data))}function nt(e){if(e.length===1)return e[0];let t=0;for(const s of e)t+=s.length;const a=new Float32Array(t);let n=0;for(const s of e)a.set(s,n),n+=s.length;return a}const me=2,Ge=e=>e.levels,on=e=>j(e)?1:Math.max(1,e.volumes.reduce((t,a)=>t+(a.displayTree?1:0),0)),lt=e=>e.id.startsWith("city3d-canopy:"),Ft=e=>!j(e)&&e.volumes.some(t=>t.envelope==="open");function an(e,t=!1){if(!Number.isFinite($e(e))||t&&e.id.startsWith("city3d-"))return e;const a=t||!e.roof_footprint.length?e.footprint:e.roof_footprint;if(j(e))return a===e.roof_footprint?e:{...e,roof_footprint:a};if(!e.volumes.length)return e;const n=t?zo(e):void 0;if(n)return n;const s=[...e.volumes.map(o=>o.foundation),...e.structural_foundations??[]].reduce((o,l)=>l?Math.min(o,l.z_min_m):o,e.ground_z_m);return{...e,...{base_z_m:s},roof_footprint:a,projection:"native-building-visual-1",height_m:Se(e),materials:e.volumes[0].materials,volumes:void 0,structural_features:void 0,structural_foundations:void 0}}const He=[10,6,3],nn=[4,1.5,0],We=(e,t)=>Math.max(He[e]/t,Math.min(He[e],nn[e])),co=.15,sn=2;function En(e,t){return t[0]=co/e,t[1]=sn*t[0],t}const In=9;function rn(e,t,a=0,n=1/0,s=1){const r=Ge(e);if(t*s<co*(a===r?1.15:1))return r;const o=n<(a===0?.85:1)?1:0;return Math.max(o,Po(t,a))}function ln(e,t,a=!1,n=1,s=!1){const r=Ge(e);if(e.yard)return rn(e,t,0,1/0,n);if(e.boardwalk)return s||n>=xe||t*n>=3?0:r;for(let o=a==="overview"?1:a?me:0;o<He.length;o++)if(t>=We(o,n))return o;return s||n>=xe?me:r}const Oe=.2;function Ln(e,t,a,n=!1,s=1,r=!1){const o=ln(e,t,n,s,r);if(a<0||a===o||e.yard)return o;if(e.boardwalk){const d=3*(a===0?1-Oe:1+Oe);return r||s>=xe||t*s>=d?0:Ge(e)}const l=Ge(e),i=n==="overview"?1:n?me:0,c=1-Oe,f=1+Oe;if(a===l)return o!==l&&!r&&s<xe&&t<We(me,s)*f?l:o;if(a<i||a>=He.length)return o;const h=a===i||t<We(a-1,s)*f,u=t>=We(a,s)*c||a===me&&(r||s>=xe);return h&&u?a:o}const Cn=(e,t)=>e==="minimal"||(t?e==="flat"||e==="crafted"?"overview":!0:!1),cn=`
float baseOcclusion(vec3 normal,vec3 p){
  if(abs(normalize(normal).y)>.5||p.y<-1000.)return 1.;
  return mix(.72,1.,smoothstep(0.,2.4,p.y));
}
uniform int uNight;
${Bo}
${Wo}
// Night: moonlight on every face; the mesh's own lit windows and doors (LIT_CLASS faces, p on the facade in metres)
// glow until they are no longer resolved (from .6 to 1.8 m per pixel). glow (0 to 1) is the light that falls on a wall
// around its lit door or window (wallGlow), over the wall's own colour.
vec3 buildingNight(vec3 color,vec3 p,bool lit,float glow){
  if(uNight==0)return color;
  vec3 moon=moonlight(color);
  if(uNight==2)return moon;
  float far=smoothstep(.6,1.8,length(fwidth(p)));
  if(lit)return mix(moon,vec3(1.,.66,.28),.95-.6*far);
  return moon+vec3(1.,.58,.24)*glow*(.7*color+.08);
}
// Underdark: no sky. The town's own lanterns light it (warm, dimmed by the darkness), its lit openings glow, and
// far buildings dissolve into the cave's darkness like the ground. uCave: on, light, fog start and end (m); uCaveEye: x, z, height.
uniform vec4 uCave; uniform vec3 uCaveEye;
vec3 buildingCave(vec3 color,vec3 p,bool lit,vec3 N){
  if(uCave.x<.5)return color;
  // No sky: roofs (faces turned up) get only the lanterns' side light, darker than the walls.
  color*=vec3(1.,.84,.66)*uCave.y*mix(1.,.5,smoothstep(.45,.8,normalize(N).y));
  if(lit&&uCave.x<1.5)color=mix(color,vec3(1.,.64,.28),.9*(1.-smoothstep(.45,1.2,length(fwidth(p)))));
  vec2 d=p.xz-uCaveEye.xy;
  return mix(color,vec3(.005,.005,.007),smoothstep(uCave.z,uCave.w,sqrt(dot(d,d)+uCaveEye.z*uCaveEye.z)));
}
`,fn=`
float grainHash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float grainNoise(vec2 p){
  vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(grainHash(i),grainHash(i+vec2(1.,0.)),f.x),mix(grainHash(i+vec2(0.,1.)),grainHash(i+vec2(1.,1.)),f.x),f.y)*2.-1.;
}
float grainKeep(float wavelength,float fp){return 1.-smoothstep(.12,.3,fp/wavelength);}
// Dark band over the last share w of a cell, minus its mean.
float grainJoint(float f,float w){return smoothstep(1.-w,.98,f)-(.01+.5*w);}
vec3 materialGrain(vec3 color,float cls,vec3 N,vec3 p,float fp){
  // Past a metre per pixel no unit is resolved: far buildings pay nothing.
  if(cls<.5||fp>1.)return color;
  // Face coordinates in metres: x along the ridge or the wall; y down the slope of a pitched or flat face, up a
  // vertical one (walls, gables, the foot of a dome).
  float h=length(N.xz);
  vec2 d=vec2(1.,0.);
  if(h>.02)d=N.xz/h;
  vec2 q=vec2(dot(p.xz,vec2(-d.y,d.x)),p.y);
  if(N.y>.3)q.y=dot(p.xz,d)/N.y;
  // cw: one unit along and across the courses (m), then the width of the course and column joints as a share of it;
  // k: course joint, column joint, unit tone, soft term; run: scale (m) of the soft term along x and y; bond: shift of
  // every other course (broken bond), none where ribs, canes, seams or posts run through.
  int c=int(cls+.5);
  vec4 cw=vec4(.2,.4,.2,.12),k=vec4(.035,.012,.035,0.);vec2 run=vec2(1.);float bond=.5;                          // plain clay tiles: courses
  if(c==2){bond=0.;cw=vec4(.2,.4,.15,.35);k=vec4(.012,.035,.035,0.);}                                       // half-round tiles: ribs
  else if(c==3){bond=0.;cw=vec4(.2,.4,.12,.35);k=vec4(.006,.04,.012,0.);}                                   // glazed tiles: even ribs
  else if(c==4){cw=vec4(.25,.22,.15,.1);k=vec4(.03,.012,.02,0.);}                                   // slates
  else if(c==5){cw=vec4(.55,.4,.15,.1);k=vec4(.04,.03,.04,0.);}                                     // stone slabs, dressed courses
  else if(c==6){cw=vec4(.7,.7,.07,.07);k=vec4(.035,.035,.03,0.);}                                   // paved terrace
  else if(c==7){cw=vec4(.08,1.5,.12,.3);k=vec4(.02,0.,.03,.03);run=vec2(.12,1.2);}                  // straw thatch: strands, ledges
  else if(c==8){cw=vec4(.05,2.,.1,.3);k=vec4(.006,0.,.02,.015);run=vec2(.08,1.6);}                  // reed: fine, smooth
  else if(c==9){cw=vec4(.35,.8,.3,.2);k=vec4(.05,.012,.03,.02);run=vec2(.1,.5);}                    // palm fronds: shaggy rows
  else if(c==10){cw=vec4(.4,.4,.1,.1);k=vec4(0.,0.,0.,.05);run=vec2(.3);}                           // turf: clumps
  else if(c==11){cw=vec4(.14,.3,.2,.12);k=vec4(.035,.012,.04,0.);}                                  // shingles
  else if(c==12){cw=vec4(1.4,.8,.08,.06);k=vec4(.035,.03,.03,.012);run=vec2(.5,.07);}               // bark sheets
  else if(c==13){bond=0.;cw=vec4(.1,2.2,.05,.35);k=vec4(.012,.04,.02,0.);}                                  // split bamboo canes
  else if(c==14){cw=vec4(.9,.9,.1,.1);k=vec4(0.,0.,0.,.045);run=vec2(.5);}                          // earthen terrace: stains
  else if(c==15){cw=vec4(.9,.9,.1,.1);k=vec4(0.,0.,0.,.02);run=vec2(.6);}                           // lime, plaster domes
  else if(c==16){bond=0.;cw=vec4(.6,2.4,.03,.08);k=vec4(.02,.05,.012,0.);}                                  // lead, copper: seams, laps
  else if(c==17){bond=0.;cw=vec4(1.5,.8,.08,.05);k=vec4(.03,.025,0.,.012);run=vec2(.4);}                    // felt: strips, girth ropes
  else if(c==18){cw=vec4(1.4,1.3,.05,.05);k=vec4(.03,.03,.03,0.);}                                  // stitched hides
  else if(c==19){cw=vec4(.9,.9,.1,.1);k=vec4(0.,0.,0.,.025);run=vec2(.3,2.2);}                      // plaster wall: rain streaks
  else if(c==20){bond=0.;cw=vec4(1.2,2.8,.06,.11);k=vec4(.05,.05,0.,.012);run=vec2(.3,2.2);}                // timber frame: posts, rails
  else if(c==21){cw=vec4(2.4,.25,.18,.04);k=vec4(.035,.012,.03,.01);run=vec2(1.2,.06);}             // boards, logs
  else if(c==22){cw=vec4(.22,.075,.2,.1);k=vec4(.025,.01,.035,0.);}                                 // brick
  else if(c==23){cw=vec4(.5,.3,.15,.1);k=vec4(.04,.02,.04,0.);}                                     // stone courses
  else if(c==24){cw=vec4(.4,.14,.2,.1);k=vec4(.015,0.,.012,.03);run=vec2(.35,2.2);}                 // adobe, rammed earth: eroded
  else if(c==25){cw=vec4(.5,.9,.1,.1);k=vec4(0.,.012,.02,.03);run=vec2(.4);}                        // wattle and daub
  else if(c==26){bond=0.;cw=vec4(.1,2.2,.05,.35);k=vec4(.012,.04,.02,0.);}                                  // bamboo wall: upright canes
  else if(c==27){cw=vec4(.4,.3,.15,.1);k=vec4(.015,.01,.03,.02);run=vec2(.5);}                      // coral rag under lime
  else if(c==29){cw=vec4(.9,.45,.06,.05);k=vec4(.03,.02,.025,0.);}                                   // ashlar: large dressed courses
  else if(c==30){bond=0.;cw=vec4(1.2,2.6,.03,.03);k=vec4(.012,.012,.01,.03);run=vec2(.5,2.2);}       // concrete: formwork panels, stains
  else if(c==31){bond=0.;cw=vec4(1.5,3.2,.05,.06);k=vec4(.05,.05,.012,0.);}                          // glass: mullion grid
  // Weathering once the units are no longer resolved: w.x its strength, w.yz its stretch along and down the face.
  vec3 w=vec3(.035,1.,1.);                                                                               // fired clay, stone, earth, hides: speckle
  if(c==3||c==16||c==17)w=vec3(.014,1.,2.5);                                                             // glazed tiles, metal, felt: even
  else if(c==4||c==15||c==19||c==22)w=vec3(.02,1.,1.);                                                   // slate, lime, plaster, brick: little
  else if(c==7||c==9||c==11||c==24)w=vec3(.035,.4,2.5);                                                  // straw, fronds, shingles, eroded earth: streaks down
  else if(c==8||c==13||c==26)w=vec3(.02,.3,3.);                                                          // reed, canes: fine streaks down
  else if(c==10)w=vec3(.05,1.,1.);                                                                       // turf: clumps
  else if(c==12||c==21)w=vec3(.03,2.5,.4);                                                               // bark sheets, boards, logs: along
  else if(c==29)w=vec3(.02,1.,1.);                                                                       // ashlar: little
  else if(c==31)w=vec3(.008,1.,1.);                                                                      // glass: smooth
  float row=floor(q.y/cw.y);
  vec2 u=vec2(q.x/cw.x+bond*mod(row,2.),q.y/cw.y),f=fract(u);
  float keepRow=grainKeep(cw.y,fp),keepColumn=grainKeep(cw.x,fp);
  float g=-k.x*grainJoint(f.y,cw.z)*keepRow-k.y*grainJoint(f.x,cw.w)*keepColumn;
  g+=k.z*(grainHash(floor(u)+cls*17.)*2.-1.)*min(keepRow,keepColumn);
  g+=k.w*grainNoise(q/run+cls)*grainKeep(min(run.x,run.y),fp);
  // Two octaves around six pixels, cross-faded: the tone of groups of units, as fine as the pixel at every distance.
  float level=log2(max(fp,.002)*6.),lo=floor(level);vec2 s=q/w.yz;
  g+=w.x*(1.-min(keepRow,keepColumn))*(1.-smoothstep(.5,1.,fp))*mix(grainNoise(s*exp2(-lo)+cls*3.7),grainNoise(s*exp2(-lo-1.)+cls*9.1),level-lo);
  return color*(1.+g);
}
`,zn=`
  extra=vec3(0.);
  if(houseLayer<.5){extra=floor(base*.5);base-=2.*extra;}`,hn=`
// Light of the lit opening of a wall: a pool around it, widened with the pixel so a far one does not sparkle.
float wallGlow(vec3 extra,vec3 N,vec3 p,float height,float fp){
  if(extra.x<15.5||uNight!=1)return 0.;
  float h=length(N.xz);
  if(h<.1)return 0.;
  float along=mod(dot(p.xz,vec2(-N.z,N.x)/h)-.5*extra.y+15.75,32.)-16.;
  float rise=height-.5*extra.z,reach=1.5+min(fp,2.5);
  return (extra.x-16.)/15.*1.6*exp(-(along*along+rise*rise)/(reach*reach));
}
// Storeys of a modern town. A wall of level 11 or 12 is a house's, lit from afar; from 13 up it is a tall building's, whose
// windows are drawn here at any distance (the mesh leaves them out): bays and window shape are one draw per building (extra.y).
vec2 storeyBays(vec3 extra,float cls){return cls>30.5?vec2(1.7,3.2):vec2(2.5+.45*mod(floor(extra.y*.25),4.),3.2);}
vec2 storeyPane(vec3 extra,float cls,float height){
  if(cls>30.5)return vec2(.46,.44);
  if(height<3.2)return vec2(.42,.36);
  float shape=mod(extra.y,4.);
  return shape<1.?vec2(.51,.24):shape<2.?vec2(.2,.32):vec2(.3,.28);
}
vec2 storeyRoom(vec3 extra,float cls,vec3 N,vec3 p,float height){return vec2(dot(p.xz,vec2(-N.z,N.x)/length(N.xz)),height)/storeyBays(extra,cls);}
// 1 in a pane, its mean once the panes are under the pixel (z: how much they are resolved).
vec2 storeyShare(vec3 extra,float cls,vec2 room,float height,float fp){
  vec2 half_=storeyPane(extra,cls,height),soft_=max(vec2(.02),.6*fp/storeyBays(extra,cls)),f=abs(fract(room)-.5);
  vec2 inside=1.-smoothstep(half_-soft_*.5,half_+soft_*.5,f);
  float fine=1.-smoothstep(.9,2.4,fp);
  return vec2(mix(min(1.,4.*half_.x*half_.y),inside.x*inside.y,fine),fine);
}
vec3 storeyWindows(vec3 rgb,vec3 extra,float cls,vec3 N,vec3 p,float height,float fp){
  if(extra.x<28.5||length(N.xz)<.3)return rgb;
  vec2 room=storeyRoom(extra,cls,N,p,height),share=storeyShare(extra,cls,room,height,fp);
  float sky=mix(.45,grainHash(floor(room)+3.5),share.y);
  return mix(rgb,mix(vec3(.2,.26,.32),vec3(.5,.6,.67),.65*sky*sky),share.x*(cls>30.5?.55:.82));
}
// The same rooms at night: few are lit, more in some buildings and on some storeys. They fade before they are too small to
// be told apart, and leave an even glow without any grain: one strength and one tone for each side of a building, brighter
// at the street, so its volume reads from afar.
vec3 cityWindows(vec3 extra,float cls,vec3 N,vec3 p,float height,float fp){
  if(extra.x<26.5||uNight!=1||length(N.xz)<.3)return vec3(0.);
  float shown=extra.x>28.5?1.:smoothstep(.3,1.,fp);
  if(shown<=0.)return vec3(0.);
  vec2 room=storeyRoom(extra,cls,N,p,height),pane=storeyPane(extra,cls,10.);
  float people=grainHash(floor(extra.yx)+7.3),busy=mix(.07,.36,people*people),near=1.-smoothstep(.9,2.4,fp);
  vec3 warm=vec3(1.,.74,.42),cool=vec3(.78,.9,1.),light=mix(warm,cool,.25*step(.66,fract(people*17.)));
  light*=busy*min(1.,4.*pane.x*pane.y)*mix(1.3,3.4,smoothstep(4.,14.,fp))*mix(1.9,.45,smoothstep(0.,45.,height));
  if(near>0.){
    float draw=grainHash(floor(room)+.5),storey=.3+1.4*grainHash(vec2(floor(room.y),floor(extra.y))+1.7);
    vec3 lit=storeyShare(extra,cls,room,height,fp).x*step(1.-busy*storey,draw)*(.6+.4*fract(draw*31.))*mix(warm,cool,step(.62,fract(draw*7.13)));
    light=mix(light,lit,near);
  }
  return shown*(.72+.28*dot(normalize(N.xz),vec2(.8,.6)))*(.7+.06*(extra.x-26.))*light;
}
// Moonlit snow of a roof: lighter than the ground's, its facets apart by the light of the relief (north-west), a flat
// roof at 1.
float moonFacet(vec3 N){return 1.22*(.5+.8*max(dot(N,roofSunDirection()),0.));}
// The town palette's snow grade (cityBuildingPalette.ts roofSnowGrade): painted towns take their ground's softened snow.
// Unset (0) in a pass that knows no palette: Satellite's snow.
uniform vec3 uSnowGrade;
// rgb: the snow's own colour (shaded faces take the blue of the sky); a: its cover.
vec4 roofSnow(float extra,vec3 N,vec3 p,float fp){
  float drift=0.;
  if(fp<1.6)drift=.75*grainKeep(5.2,fp)*grainNoise(p.xz/5.2);
  if(fp<.72)drift+=.4*grainKeep(2.4,fp)*grainNoise(p.xz/2.4+17.3);
  float shade=clamp(uRoofSun.w>0.?(1.-buildingLight(N))*1.8:(N.x+N.z)*.72,0.,1.);
  vec3 grade=any(greaterThan(uSnowGrade,vec3(0.)))?uSnowGrade:vec3(1.);
  return vec4((vec3(.955,.965,.97)-shade*vec3(.18,.14,.09))*grade*(uNight==0?1.:moonFacet(N))*(1.+.12*drift),mix(.48*smoothstep(0.,.6,extra/15.),1.,smoothstep(.3,.66,extra/15.+.64*drift)));
}
`,dn=`
float roofInk(vec3 edge, vec3 gx, vec3 gy, float dpr, vec3 widthPx, float alpha, vec2 fade){
  vec3 ex=dFdx(edge),ey=dFdy(edge);
  vec3 edgePixel=sqrt(ex*ex+ey*ey);
  vec3 reach=widthPx*dpr;
  if(all(greaterThanEqual(edge,edgePixel*(reach+.5))))return 0.;
  vec3 d=edge/max(edgePixel,vec3(1.e-6));
  float mpp=sqrt(max(dot(gx.xz,gx.xz),dot(gy.xz,gy.xz)))*dpr;
  vec3 ink=1.-smoothstep(max(vec3(0.),reach-.5),reach+.5,d);
  return max(ink.x,max(ink.y,ink.z))*alpha*(1.-smoothstep(fade.x,fade.y,mpp));
}
`,Nn=`#version 300 es
precision highp float;
precision highp int;
// Block-local x, height above the seat (m), block-local y; the normal in the 3D view's frame (x, up, y south) with the
// codes no look changes on its length (32: lit window, 33 and 34: side and top of a lot boundary strip, the side it lies
// on instead; 1024 x the crafted drawing layer); the colour slot (buildingsMesh.ts header); the terrain height under the
// building, metres as drawn at full relief.
layout(location=0) in vec4 vertex;
layout(location=1) in vec4 normalOrEnds;
layout(location=2) in vec4 paintOrHeights;
layout(location=4) in vec4 seatOrUv;
layout(location=5) in vec4 panel;
// The look table of the style on screen (buildingsLookTable.ts): per slot the colour, then snow + 16 x face code.
uniform highp sampler2D uLook;
// The selected building (buildingsLayer.ts highlight) and those hidden while they are shown open (conceal): their slots
// marked in a mask laid out as the look table, read only while there is one.
uniform highp sampler2D uSelection;
uniform bool uSelected;
uniform mat4 uProjection;
// Block origin relative to the target (x, y) and minus the target's height.
uniform vec4 uBlock; // w: local ground luma, or -1 without a sample
uniform vec3 uHouseInset; // world target x/y and whether the look table carries the inset
uniform vec4 uRoofSun;
uniform vec2 uPlanRoof; // plan strength and street-scale material simplification
flat out float planGrainFade;
uniform float uRise,uStand;
uniform bool uTop;
uniform float uRoofInkDpr;
uniform vec3 uHouseShadow; // map x/y displacement and opacity
uniform bool uAuthoredRoofs;
// Lot boundary strips: CSS pixels per metre at a depth of one metre, pixels per metre between which they rise from the ground.
uniform vec3 uYard;
// Eye relative to the target.
uniform vec3 uEye;
out vec3 n; out vec3 base; out vec3 facadePosition; out vec3 grainPosition; flat out float materialClass; flat out float townGain; out float vDistance;
flat out float flatCoverDirection;
flat out float houseLayer; flat out vec3 extra;
out vec3 houseUv;
out vec3 roofEdge;
flat out int roofSeams;
void main(){
  vec3 position=vertex.xyz,normal=normalOrEnds.xyz,albedo=paintOrHeights.xyz;
  float seat=seatOrUv.x;
  // Ordinary positions have the implicit w=1. The shared facade strip has w=0 and
  // selects exact endpoints, elevations and paint channels from the instance.
  if(vertex.w==0.){
    vec2 corner=panel.z>0.?vertex.yx:vertex.xy;
    bool end=corner.x>0.,high=corner.y>0.;
    position.xz=end?normalOrEnds.zw:normalOrEnds.xy;
    position.y=high?paintOrHeights.y:paintOrHeights.x;
    normal=vec3(paintOrHeights.z,0.,paintOrHeights.w);
    albedo=vec3(end?seatOrUv.z:seatOrUv.x,high?seatOrUv.w:seatOrUv.y,panel.y);
    seat=panel.x;
  }
  n=normalize(normal);
  float code=floor((length(normal)-1.)*32.+.5);
  houseLayer=floor(code/1024.);code-=houseLayer*1024.;
  bool swatch=houseLayer>.5;
  houseUv=vec3(albedo.xy,albedo.z<0.?albedo.y:100.);
  // The face's paint in the look on screen: a crafted face holds its slot on z (negative under the eaves), any other on x.
  vec3 a=abs(albedo);
  float packedSlot=swatch?(albedo.z<0.?-albedo.z-1.:albedo.z):a.x;
  int slot=int(packedSlot);
  ivec2 address=ivec2(slot&1023,slot>>10);
  vec4 ink=texelFetch(uLook,address,0);
  if(ink.a<0.){gl_Position=vec4(2.,2.,2.,1.);return;}
  // 16384 over the code: the look leaves this face's edges bare (buildingsMesh.ts BARE_EDGES).
  bool bare=ink.a>=16384.;
  if(bare)ink.a-=16384.;
  // Inspect the sign bits directly so zero channels can carry a negative zero. Crafted faces use the slot fraction.
  int inkSides=int(fract(packedSlot)*8.);
  roofEdge=uRoofInkDpr<=0.||bare?vec3(1.):swatch?vec3(equal(ivec3(inkSides)&ivec3(1,2,4),ivec3(0))):vec3(greaterThanEqual(floatBitsToInt(albedo),ivec3(0)));
  flatCoverDirection=swatch?0.:a.z;
  base=ink.rgb;
  // The selection's red (selectionOverlay.ts) over the faces of the selected building.
  if(uSelected){
    float mark=texelFetch(uSelection,ivec2(slot&1023,slot>>10),0).r;
    if(mark>.75)base=mix(base,vec3(.9,.17,.21),.55);
    else if(mark>.25){gl_Position=vec4(2.,2.,2.,1.);return;}
  }
  // The table's code (buildingsMesh.ts faceCode: the material class, plus 64 x the grain gain in sixteenths of a face the
  // town look painted) unless the face has its own. Block-local metres keep the grain's hashes exact.
  float lookCode=floor(ink.a/16.);
  if(code<.5)code=lookCode;
  // extra: the snow (1 to 15) of the table, or the night light of a wall (16 to 31) with the place of its lit opening.
  float glow=mod(a.y,32.);
  extra=!swatch&&glow>15.5?vec3(glow,floor(a.y/32.),a.z):vec3(ink.a-16.*lookCode,0.,0.);
  if(swatch&&extra.x>.5)houseLayer=0.;
  float painted=floor(code/64.);
  materialClass=code-64.*painted;townGain=painted/15.;
  bool roof=materialClass>=35.;
  roofSeams=roof&&!swatch?(int(a.y)&7):-1;
  if(roof)materialClass-=35.;
  if(roof&&uAuthoredRoofs)townGain=max(townGain,.001);
  vec3 place=position;
  if(uHouseInset.z>0.){
    vec3 inset=texelFetch(uLook,address+ivec2(1024,0),0).xyz;
    place.xz+=(inset.xy-(uHouseInset.xy+uBlock.xy+place.xz))*inset.z;
  }
  if(uHouseShadow.z>0.){
    vec2 p=uBlock.xy+place.xz+uHouseShadow.xy*clamp(.83+.024*place.y,.83,1.14);
    gl_Position=roof&&n.y>.05?uProjection*vec4(p,(seat+.18)*uRise+uBlock.z,1.):vec4(2.,2.,2.,1.);
    if(uTop&&roof&&n.y>.05)gl_Position.z=clamp(-seat*.00001,-.95,.95);
    return;
  }
  planGrainFade=0.;
  if(roof&&n.y>.05&&uPlanRoof.x>0.){
    // A gently sloped luma adjustment keeps the order of light and dark pans.
    float luma=dot(base,vec3(.30,.59,.11));
    float nearGround=uBlock.w<0.?0.:1.-smoothstep(0.,.24,abs(luma-uBlock.w));
    // Favour a dark mass on a pale ground at equal luma, a pale one on dark ground.
    float split=mix(-.035,.035,smoothstep(.23,.43,uBlock.w));
    float shift=mix(-.09,.09,smoothstep(split-.035,split+.035,luma-uBlock.w))*nearGround;
    float pan=uRoofSun.w>0.?(uRoofSun.w-1.)*dot(n.xz,uRoofSun.xz):dot(n.xz,vec2(-.89,-.46));
    base=clamp(base*(1.+.23*uPlanRoof.x*pan)+uPlanRoof.x*shift,0.,1.);
    planGrainFade=.55*uPlanRoof.x*uPlanRoof.y;
  }
  if(materialClass>32.5){
    // A strip of lot boundary: its normal is the side of the line the vertex lies on. It stays about a pixel wide however
    // far, and sinks into the ground before its block is left out: no width or presence ever jumps.
    float pixels=uYard.x/max((uProjection*vec4(uBlock.xy+place.xz,seat*uRise+place.y*uStand+uBlock.z,1.)).w,1.);
    float stand=smoothstep(uYard.y,uYard.z,pixels);
    place.xz+=n.xz*(stand*clamp(.42/pixels-.1,0.,1.2));
    place.y*=stand;
    n=materialClass>33.5?vec3(0.,1.,0.):n;
    materialClass=0.;
  }
  grainPosition=place;facadePosition=place;
  vec3 world=vec3(uBlock.xy+place.xz,seat*uRise+place.y*uStand+uBlock.z);
  vDistance=length(world-uEye);
  gl_Position=uProjection*vec4(world,1.);
  // Orthographic plan pixels ignore height; the depth buffer still chooses the uppermost roof.
  if(uTop) gl_Position.z=clamp(-(seat+place.y)*.00001,-.95,.95);
  // Lying flat among standing trees (treesLayer.ts LEAST_STAND), a gate's roof, its vault and the wall walk would share one depth: it is read as if they stood a little.
  else if(uStand<.05){
    vec4 lifted=uProjection*vec4(world.xy,world.z+place.y*(.05-uStand),1.);
    gl_Position.z=lifted.z/lifted.w*gl_Position.w;
  }
}`,Pn=`#version 300 es
precision highp float;
precision highp int;
in vec3 n; in vec3 base; in vec3 facadePosition; in vec3 grainPosition; flat in float materialClass; flat in float townGain; in float vDistance;
flat in float flatCoverDirection;
flat in float houseLayer; flat in vec3 extra;
in vec3 houseUv;
flat in float planGrainFade;
in vec3 roofEdge; flat in int roofSeams;
uniform float uRoofInkDpr; uniform vec4 uRoofInk; uniform vec3 uRoofInkWidth;
uniform vec3 uHouseShadow;
// Haze distance (m) and share; haze colour.
uniform vec2 uAir;
uniform vec3 uHaze;
out vec4 color;
${cn}
${fn}
${hn}
${Do}
${Ra}
${dn}
void main(){
  if(uHouseShadow.z>0.){
    color=vec4(uHouseShadow.z*vec3(.13,.11,.08),uHouseShadow.z);
    return;
  }
  vec3 N=normalize(n);
  vec3 gx=dFdx(grainPosition),gy=dFdy(grainPosition);
  float fp=length(abs(gx)+abs(gy));
  // Class 32 marks a lit window (no grain of its own).
  bool lit=materialClass>31.5;float cls=lit?0.:materialClass;
  vec3 rgb;
  if(houseLayer>.5)rgb=houseSurface(base,houseLayer,N,grainPosition,houseUv);
  else if(townGain>0.&&cls>.5&&cls<18.5)rgb=coverGrainMarks(base,cls,N,grainPosition,townGain,flatCoverDirection);
  else rgb=materialGrain(base,cls,N,grainPosition,fp);
  rgb=mix(rgb,base,planGrainFade);
  if(uCave.x<.5)rgb=storeyWindows(rgb,extra,cls,N,grainPosition,facadePosition.y,fp);
  // Snow over the cover, in the light the cover is in: a face the town look painted carries its night already.
  if(extra.x>.5&&extra.x<15.5&&uCave.x<.5){
    vec4 snow=roofSnow(extra.x,N,grainPosition,fp);
    rgb=mix(rgb,townGain>0.&&uNight!=0?moonlight(snow.rgb):snow.rgb,snow.a);
  }
  // The town look already includes slope light and ambience on faces it paints.
  if(townGain<=0.&&uCave.x>.5){
    // Underdark: no sky. The town's lanterns light the walls (warm, dimmed by the darkness), roofs get their side
    // light only, and the lit openings glow while they are resolved.
    rgb*=baseOcclusion(n,facadePosition)*vec3(1.,.84,.66)*uCave.y*mix(1.,.5,smoothstep(.45,.8,N.y));
    if(lit&&uCave.x<1.5)rgb=mix(rgb,vec3(1.,.64,.28),.9*(1.-smoothstep(.45,1.2,length(fwidth(facadePosition)))));
  }else if(townGain<=0.){
    float light=buildingLight(N);
    rgb=buildingNight(rgb*light*baseOcclusion(n,facadePosition),facadePosition,lit,wallGlow(extra,N,grainPosition,facadePosition.y,fp))+cityWindows(extra,cls,N,grainPosition,facadePosition.y,fp);
  }
  if(uRoofInkDpr>0.){
    if(uRoofInk.a>0.){
      vec3 widths=roofSeams<0?vec3(uRoofInkWidth.x):mix(vec3(uRoofInkWidth.y),vec3(uRoofInkWidth.z),notEqual(ivec3(roofSeams)&ivec3(1,2,4),ivec3(0)));
      // The cartographic outlines still read at the scale of a town.
      rgb=mix(rgb,uRoofInk.rgb,roofInk(roofEdge,gx,gy,uRoofInkDpr,widths,uRoofInk.a,vec2(3.,7.)));
    }else rgb*=1.-roofInk(roofEdge,gx,gy,uRoofInkDpr,vec3(.32),.38,vec2(1.5,4.));
  }
  // The far town dissolves into the cave's darkness as the ground does (uHaze is that darkness then), else into the haze.
  float haze=uCave.x>.5?smoothstep(uCave.z,uCave.w,vDistance)*uAir.y:min(.62,1.-exp(-pow(vDistance/uAir.x,2.)*.11))*uAir.y;
  color=vec4(mix(rgb,uHaze,haze),1.);
}`;class On{constructor(t){this.gl=t}blocks=[];coming=[];bytes=0;source;templates=new Map;set(t){t!==this.source&&(this.release(this.coming),this.coming=[],t||(this.release(this.blocks),this.blocks=[]),this.source=t,this.pending=!!t?.blocks.length)}matches(t){return this.source===t}pending=!1;step(t,a){const n=this.source;if(!n||!this.pending)return;const s=this.gl,r=_t(!0,n.light),o=_t(!1,n.light);s.bindVertexArray(null);const l=(h,u=s.ARRAY_BUFFER)=>{const d=s.createBuffer();return s.bindBuffer(u,d),a?.(),s.bufferData(u,h,s.STATIC_DRAW),this.bytes+=h.byteLength,d};for(const h of[r,o])this.templates.has(h)||this.templates.set(h,{vertices:l(h.vertices),indices:l(h.indices,s.ELEMENT_ARRAY_BUFFER)});const i=this.templates.get(r),c=this.templates.get(o),f=(h,u,d)=>{const y=s.createVertexArray();s.bindVertexArray(y),s.bindBuffer(s.ARRAY_BUFFER,h.vertices),s.bindBuffer(s.ELEMENT_ARRAY_BUFFER,h.indices);for(let m=0;m<4;m++)s.enableVertexAttribArray(m),s.vertexAttribPointer(m,4,s.FLOAT,!1,Go*4,m*16);const g=l(d);for(let m=0;m<3;m++){const v=5+m;s.enableVertexAttribArray(v),s.vertexAttribPointer(v,4,s.FLOAT,!1,At*4,m*16),s.vertexAttribDivisor(v,1)}return{buffer:g,vao:y,indices:u.indices.length,count:d.length/At}};do{const h=n.blocks[this.coming.length];this.coming.push({block:h,trunks:f(i,r,h.trunks),lobes:h.lobes.length?f(c,o,h.lobes):void 0})}while(this.coming.length<n.blocks.length&&performance.now()<t);this.coming.length===n.blocks.length&&(this.release(this.blocks),this.blocks=this.coming,this.coming=[],this.pending=!1),s.bindVertexArray(null),s.bindBuffer(s.ARRAY_BUFFER,null),s.bindBuffer(s.ELEMENT_ARRAY_BUFFER,null)}draw(t){const a=this.gl;a.bindVertexArray(t.trunks.vao),a.drawElementsInstanced(a.TRIANGLES,t.trunks.indices,a.UNSIGNED_SHORT,0,t.trunks.count);let n=t.trunks.indices*t.trunks.count/3;const s=t.lobes;return s&&(a.bindVertexArray(s.vao),a.drawElementsInstanced(a.TRIANGLES,s.indices,a.UNSIGNED_SHORT,0,s.count),n+=s.indices*s.count/3),n}release(t){const a=this.gl;for(const{block:n,trunks:s,lobes:r}of t)a.deleteVertexArray(s.vao),a.deleteBuffer(s.buffer),this.bytes-=n.trunks.byteLength,r&&(a.deleteVertexArray(r.vao),a.deleteBuffer(r.buffer),this.bytes-=n.lobes.byteLength)}drop(t=!1){if(t||this.set(void 0),this.blocks=[],this.coming=[],this.source=void 0,this.pending=!1,!t)for(const{vertices:a,indices:n}of this.templates.values())this.gl.deleteBuffer(a),this.gl.deleteBuffer(n);this.templates.clear(),this.bytes=0}}export{ke as A,cn as B,yn as C,zn as F,On as G,bn as H,Aa as L,dn as R,Pn as W,In as Y,be as a,ut as b,an as c,fn as d,hn as e,Ra as f,kn as g,en as h,$e as i,Be as j,An as k,ee as l,wn as m,Nn as n,_n as o,xn as p,Sn as q,Cn as r,Mn as s,Ge as t,Tn as u,rn as v,Rn as w,Ln as x,En as y,Ht as z};
