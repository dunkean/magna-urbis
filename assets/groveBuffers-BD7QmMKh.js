import{cf as go,cg as vo,ch as po,ci as yo,cj as wo,ck as bo,cl as nt,cm as ko,bg as X,cn as Ft,K as Se,co as Ut,F as lt,be as Fe,cp as $t,a5 as ct,cq as xo,cr as Mo,cs as Yt,n as Rt,ct as Xt,cu as jt,cv as qt,cw as Vt,bp as Kt,cx as So,cy as Ro,cz as To,cA as Tt,cB as _o,cC as Ao,cD as Eo,cE as Io,cF as Lo,cG as Co,cH as zo,bk as No,cI as Po,cJ as Oo,cK as Bo,cL as Wo,cM as _t,cN as Do,cO as At}from"./studio-C-zf_pOb.js";import{a4 as Jt}from"./mapLabels-D_HXbYhD.js";import{V as xe}from"./viewDepth-D6h_rScQ.js";import{g as Go}from"./volumes-RDS3SrxK.js";/*! polygon-clipping 0.15.7
The MIT License (MIT)

Copyright (c) 2018 Mike Fogel <mike@fogel.ca> - covers everything not specially attributed to others below.

Copyright (c) 2016 Alexander Milevski <info@w8r.name> - covers all portions originally part of github:w8r/martinez, from which this project was forked on Febuary 2, 2018.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

*/const Ho=.1,ft=e=>/^city3d:detail:(?:chimney|flue|flashing|skylight|plant)(?:$|[-@])/.test(e);function Fo({normal:e,points:t}){if(e[2]<.999*Math.hypot(...e))return!1;const[a,s,n]=t;return Math.abs((s[0]-a[0])*(n[1]-a[1])-(n[0]-a[0])*(s[1]-a[1]))/2>=Ho}const Uo=/^city3d:tree:|^city3d:cover:(?:cuticle|pores|fungal)|^city3d:detail:lamella/,$o=.5;function Yo(e,t=!1,a=!1,s=!1){const n=new Uint8Array(e.length),r=s?new Uint8Array(e.length):void 0,o=new Map;for(let l=0;l<e.length;l++){const{surface:i,normal:c,points:f,material:h,materials:u,hiddenEdge:d,roofInk:y}=e[l],g=h??u.cladding;if(i!=="roof"||c[2]<=.001||(s?/^city3d:(road|water)/:/^city3d:(tree|road|water)/).test(g)||/^city3d:detail:stone-wall-/.test(g)||!t&&g.startsWith("city3d:wall")&&!Fo(e[l]))continue;r&&Uo.test(g)&&(r[l]=1);const m=f.map(p=>p.map(b=>Math.round(b*1e3)).join(",")),v=Math.hypot(...c);n[l]=y??7;for(let p=0;p<3;p++){const b=(p+1)%3,M=1<<p;if(b===d){n[l]&=~M;continue}const w=m[b],x=m[(p+2)%3],R=w<x?`${w}|${x}`:`${x}|${w}`,_=o.get(R);if(!_){o.set(R,{face:l,bit:M});continue}const z=e[_.face].normal,E=(c[0]*z[0]+c[1]*z[1]+c[2]*z[2])/(v*Math.hypot(...z));t||c===z||E>=.99999||r?.[l]&&r[_.face]&&E>=$o?(n[_.face]&=~(_.bit|_.bit<<3),n[l]&=~(M|M<<3)):a&&(n[_.face]|=(n[_.face]&_.bit)<<3,n[l]|=(n[l]&M)<<3)}}return n}const gn=5,Et=new WeakMap;function Xo(e,t){let a=Et.get(e);if(!a){const s=[1/0,1/0,1/0,-1/0,-1/0,-1/0],n=(r,o,l)=>{s[0]=Math.min(s[0],r),s[1]=Math.min(s[1],o),s[2]=Math.min(s[2],l),s[3]=Math.max(s[3],r),s[4]=Math.max(s[4],o),s[5]=Math.max(s[5],l)};if(e.culture?.culture==="myconid-colony")for(const r of e.volumes){const o=go(r,"myconid-colony");if(o!==r.roof_mesh)for(const l of o.faces)for(const i of l.vertices){const c=o.vertices[i];n(c.x,c.y,c.z)}}for(const[r,o]of vo(e)??[])if(r===o.volume)for(const l of o.mesh.vertices)n(l.x,l.y,l.z);for(const r of po(e)?.mesh.vertices??[])n(r.x,r.y,r.z);for(const r of yo(e)?.mesh.vertices??[])n(r.x,r.y,r.z);for(const r of wo(e)?.mesh.vertices??[])n(r.x,r.y,r.z);for(const r of e.volumes)bo(e,r,o=>{for(const l of o.points)n(...l)});Et.set(e,s),a=s}for(let s=0;s<3;s++)t[s]=Math.min(t[s],a[s]),t[s+3]=Math.max(t[s+3],a[s+3])}const jo={stone:"rubble",ashlar:"ashlar",coral:"coral",earth:"earth",plaster:"lime",brick:"brick",timber:"boards",wood:"boards",wattle:"wattle",bamboo:"bamboo",hide:"hide",felt:"felt",trunk:"treeBark",steel:"steel",glass:"glass",concrete:"concrete",snow:"snow",door:"door",window:"window"},Zt=new Map;function L(e,t){for(const a of e.split(" "))Zt.set(a,t)}L("indian-temple dravidian-temple south-asian-metropolis",{rubble:"coursedStone",brick:"handBrick"});L("rajput-fort",{rubble:"sandstone",brick:"handBrick"});L("mongol-ordu nomad-camp",{hide:"felt"});L("tibetan-monastery himalayan-terraces",{rubble:"slate",lime:"whitewash"});L("elven",{boards:"treeBark"});L("native-iroquoian",{boards:"barkSheets"});L("myconid-colony biopunk-organic-city",{boards:"stem",wattle:"stem",lime:"stem"});L("merfolk-tidal swahili-stone-town",{rubble:"coral",lime:"whitewash"});L("wizard-city necropolis dwarven",{rubble:"ashlar"});L("inca giant-hold",{rubble:"cyclopean"});L("duergar-hold",{rubble:"slate",steel:"iron"});L("drow-enclave",{rubble:"obsidian"});L("medina persian al-andalus hadhrami-tower roman-core byzantine-greek",{lime:"whitewash",brick:"handBrick"});L("sahel ksar-oasis hausa-kano native-pueblo egyptian-planned",{earth:"clay"});L("european-organic bastide halfling garden-city",{lime:"timberInfill"});L("newar ottoman chinese korean japanese-jokamachi vietnamese-citadel javanese-courts",{boards:"oiledWood",brick:"handBrick"});L("norse-ringfort barbarian-norse slavic-gord russian-kremlin",{boards:"logs"});L("goblin-warren orcish lizardfolk-swamp",{boards:"salvagedWood"});L("industrial-victorian hanseatic flemish-cloth-town italian-comune",{brick:"handBrick"});L("dystopian-brutalism modernist-functionalist",{concrete:"boardConcrete",door:"metalDoor",window:"metalWindow"});L("dieselpunk post-apocalyptic-ruins",{boards:"salvagedWood",steel:"iron",door:"metalDoor",window:"metalWindow"});L("cyberpunk futuristic-space-colony corporate-arcology atompunk-retrofuturist solarpunk global-high-rise gulf-contemporary chinese-megacity korean-high-rise japanese-contemporary",{steel:"enamel",door:"metalDoor",window:"metalWindow"});function Qt(e,t){const a=jo[t]??"lime";return Zt.get(e)?.[a]??a}function qo(e){let t=e+1>>>0;const a=()=>(t=Math.imul(t,1664525)+1013904223>>>0)/4294967296,s=Float32Array.from({length:256*256},()=>a()*2-1),n=(o,l,i=0)=>s[((l+37*i&255)<<8)+(o+61*i&255)];return{rand:a,cell:n,noise:(o,l,i,c,f=0)=>{const h=o*i,u=l*c,d=Math.floor(h),y=Math.floor(u);let g=h-d,m=u-y;g*=g*(3-2*g),m*=m*(3-2*m);const v=d&i-1,p=d+1&i-1,b=y&c-1,M=y+1&c-1,w=n(v,b,f)*(1-g)+n(p,b,f)*g,x=n(v,M,f)*(1-g)+n(p,M,f)*g;return w+(x-w)*m}}}const st=e=>e-Math.floor(e),N=e=>Math.max(0,Math.min(1,e)),q=e=>Math.min(st(e),1-st(e));function Vo(e,t){const a=e==="brick"||e==="handBrick",s=e==="coursedStone",n=s||e==="rubble"||e==="slate"||e==="coral",r=a?36:e==="slate"?18:n?12:8,o=a?13:n?6:4,l=e==="handBrick";return(i,c,f)=>{const h=c+(n?.011:.0016)*t.noise(i,c,8,8,1),u=Math.floor(h*r),d=(u%r+r)%r,y=n?.048*t.noise(i,c,8,16,4):0,g=o*(l&&d%4===3?2:1),m=d%2*.5+(n?t.cell(1,d,9)*.26:0),v=(i+y)*g+m,p=Math.floor(v),b=t.cell((p%g+g)%g,d,3),M=Math.min(q(v)/g,q(h*r)/r),w=N(1-M/(a?.0023:.0038)),x=N(1-M/(n?.011:.005));if(a&&(f.r+=b*5,f.b-=b*6),s||e==="sandstone"){const _=t.noise(i,c,4,32,7);return f.r+=b*3,f.b-=b*2,209+b*6+_*5+f.cloud*5+f.speckle*3-w*13-x*3}if(e==="coral"){const _=N((t.noise(i,c,64,64,2)-.38)*3);return f.r+=3*_,f.b-=2*_,211+f.cloud*6+b*3-w*9-x*3-_*12+f.speckle*5}const R=e==="ashlar"?N((t.noise(i,c,16,16,4)+b*.18)*1.8)*3.6*Math.sin(2*Math.PI*(96*i+(b>0?48:-48)*c+b)):0;return 212+b*(a?10:7)+f.cloud*7+f.speckle*4+R-w*(e==="snow"?6:18)-x*(n?9:4)}}function Ko(e){return(t,a,s)=>{const n=3*t+.032*e.noise(t,a,16,8,5),r=5*a+.023*s.cloud,o=Math.floor(n),l=Math.floor(r);let i=10,c=10,f=0;for(let u=l-1;u<=l+1;u++)for(let d=o-1;d<=o+1;d++){const y=(d+6)%3,g=(u+10)%5,m=d+.5+.33*e.cell(y,g,1)-n,v=u+.5+.29*e.cell(y,g,2)-r,p=m*m+v*v;p<i?(c=i,i=p,f=e.cell(y,g,0)):p<c&&(c=p)}const h=c-i;return 211+f*8+s.cloud*8+s.speckle*5-N(1-h/.065)*20-N(1-h/.16)*5}}function Jo(e,t){const a=e==="logs",s=e==="treeBark"||e==="barkSheets",n=a?11:e==="door"?19:s?4:15;return(r,o,l)=>{const i=a?o:r,c=a?r:o,f=t.noise(i,c,8,2,1),h=t.noise(i,c,16,4,7),u=i+f*(s?.028:.007)+h*(s?.009:.002),d=t.noise(u,c,64,4,9)*.67+t.noise(u,c,128,8,2)*.33;if(s){const M=N((d-.07)*2.3);let w=0;if(e==="barkSheets"){const x=i*4+h*.14,R=(Math.floor(x)+4)%4,_=2*c+t.cell(R,1,2)*.46+.026*f;w=Math.max(N(1-q(x)*48),N(1-q(_)*65))}return l.r+=3*f,l.g+=1,l.b-=3*f,210+l.cloud*10+f*9+d*6-M*26-w*12+l.speckle*5}const y=i*n,g=Math.floor(y)%n,m=N(1-q(y)*(a?11:19)),v=t.cell(g,3,1);l.r+=v*3+2,l.b-=v*5+3;const p=a?8*Math.cos((st(y)-.4)*2*Math.PI):0,b=e==="salvagedWood"?18:e==="oiledWood"?8:12;return 210+p+d*b+v*7+l.cloud*6+l.speckle*3-m*(e==="door"?36:22)}}function Zo(e,t){const a=e==="whitewash"||e==="lime"||e==="timberInfill";return(s,n,r)=>{const o=t.noise(s,n+.012*r.cloud,16,32,3),l=t.noise(s,n,8,4,5),i=Math.max(0,l*.65+r.cloud*.65-.16);if(r.r+=(a?2:5)*o,r.b-=(a?2:4)*o,e==="timberInfill"){const f=q(s*2+o*.004);if(f<.031)return r.r+=8,r.b-=9,136+t.noise(s,n,128,4,2)*13+N(f/.007)*7}const c=a?0:Math.max(0,r.speckle-.35)*(e==="clay"?6:14);return(e==="whitewash"?217:211)+r.cloud*7+o*(a?4:7)+i*12+r.speckle*4-c}}function Qo(e,t){const a=e==="felt";return(s,n,r)=>{const o=t.noise(s,n,4,2,3),l=t.noise(s+.022*o,n,16,4,1),i=t.noise(s+.031*r.cloud,n,64,32,2),c=q(2*s+.06*o),f=N(1-c/.016),h=Math.exp(-c*c*390),u=a?i*7+r.speckle*6:i*3+r.speckle*3;return r.r+=2+o*2,r.b-=3+o*2,212+r.cloud*9+l*6+u-f*11-h*4}}function ea(e,t){return(a,s,n)=>{const r=a+.031*t.noise(a,s,4,2,4)+.008*n.cloud,o=t.noise(r,s,32,4,3)+.4*t.noise(r,s,64,8,1);if(e==="obsidian"){const c=N((Math.abs(o)-.56)*3);return n.b+=6*c,n.r+=3*c,208+n.cloud*10+c*12+n.speckle*4}const l=N((-n.cloud-.21)*1.9);n.r+=l*6,n.g-=l*4,n.b+=l*3;const i=t.noise(r+o*.003,s,128,8,7);return 213+n.cloud*8+o*9+i*(3+l*4)+n.speckle*3-l*9}}function ta(e,t){return(a,s,n)=>{const r=s+.002*t.noise(a,s,8,16,1),o=e==="bamboo"?48:62,l=r*o,i=Math.floor(s*o)+Math.floor(a*16),c=e==="wattle"?N(1-q(a*16+.012*n.cloud)*26)*(i&1?8:-8):0;return 213+n.cloud*6+n.speckle*4+4*Math.sin(l*2*Math.PI)-15*N(1-q(l)*10)+c}}function oa(e,t){const a=e==="glass"||e==="window"||e==="metalWindow",s=e==="concrete"||e==="boardConcrete",n=e==="window"?12:e==="metalWindow"?4:e==="glass"?3:e==="metalDoor"?4:2,r=e==="window"?10:e==="metalWindow"?5:2;return(o,l,i)=>{const c=o*n,f=l*r,h=Math.floor(c),u=Math.floor(f),d=t.cell(h,u,1),y=Math.min(q(c)/n,q(f)/r);if(a){const b=t.noise(o+.015*d,l,2,4,3),M=N(1-y/(e==="window"?.0048:.007));return i.r-=8+b*5,i.b+=8,i.g+=2,210+b*20+d*8-M*49+i.speckle}const g=N(1-y/(s?.003:.004)),m=t.noise(o,l,64,4,5),v=e==="boardConcrete"?4*m-5*N(1-q(o*18)*14):0,p=e==="iron"?N((.42-y*25)*(i.cloud+.8)):0;return i.r+=p*20,i.g-=p*5,i.b-=p*15,e==="enamel"&&(i.g+=2,i.b+=4),211+i.cloud*(s?7:3)+d*4+v-g*16+i.speckle*(s?5:2)}}function aa(e,t){switch(e){case"brick":case"handBrick":case"coursedStone":case"sandstone":case"rubble":case"ashlar":case"slate":case"snow":case"coral":return Vo(e,t);case"cyclopean":return Ko(t);case"boards":case"logs":case"oiledWood":case"salvagedWood":case"door":case"treeBark":case"barkSheets":return Jo(e,t);case"felt":case"hide":return Qo(e,t);case"wattle":case"bamboo":return ta(e,t);case"stem":case"obsidian":return ea(e,t);case"concrete":case"boardConcrete":case"glass":case"steel":case"iron":case"enamel":case"window":case"metalWindow":case"metalDoor":return oa(e,t);default:return Zo(e,t)}}function na(e,t,a,s,n=0){const r=Qt(a,s);let o=n|0;for(let u=0;u<r.length;u++)o=Math.imul(31,o)+r.charCodeAt(u);const l=qo(o),i=aa(r,l),c=e.createImageData(t,t),f=c.data,h={cloud:0,speckle:0,r:0,g:0,b:0};for(let u=0,d=0;u<t;u++){const y=(u+.5)/t;for(let g=0;g<t;g++,d+=4){const m=(g+.5)/t;h.cloud=.55*l.noise(m,y,4,4)+.29*l.noise(m,y,8,8,1)+.16*l.noise(m,y,16,16,2),h.speckle=(l.rand()-.5)*1.3+l.noise(m,y,64,64,5)*.35,h.r=h.g=h.b=0;const v=i(m,y,h);f[d]=v+h.r,f[d+1]=v+h.g,f[d+2]=v+h.b,f[d+3]=255}}e.putImageData(c,0,0)}const le=256,ht=2*Math.PI,O=e=>`rgb(${Math.round(e)} ${Math.round(e)} ${Math.round(e)})`,Y=(e,t,a,s)=>`rgb(${Math.round(e+t)} ${Math.round(e+a)} ${Math.round(e+s)})`,De=(e,t)=>(e%t+t)%t,sa=new Set([...ko,"leaf-scale","obsidian","riveted","service-panel","cassette","glazing","solar","canopy","snow","bitumen","fungal","cuticle","pores","membrane"]),ra=new Set(["indian-temple","dravidian-temple","rajput-fort","south-asian-metropolis"]),It={"MAT-TILE-CLAY":"tile","MAT-PLASTER-LIME":"plaster","MAT-SLATE":"slate","MAT-STONE-ASHLAR":"stone","MAT-STONE-DRY":"stone","MAT-STONE-MORTAR":"stone","MAT-BASALT":"stone","MAT-LIMESTONE":"stone","MAT-THATCH":"thatch","MAT-REED":"reed","MAT-PALM":"palm","MAT-BARK":"bark","MAT-BAMBOO":"bamboo","MAT-WOOD-SHINGLES":"shingle","MAT-FELT":"felt","MAT-HIDE":"hide","MAT-TURF":"turf","MAT-MUD-PLASTER":"earth"};function Lt(e,t){const a=Math.abs(e[2])/(Math.hypot(e[0],e[1],e[2])||1);return a>.995?"terrace":a<.72&&/^(?:worship\.(?:temple|shrine)(?:\.|$)|(?:vimana|gopuram)$)/.test(t)?"tower":"pitch"}function ia(e,t,a="pitch",s){if(t==="cuticle"||t==="pores")return t;const n=It[t]??t;if(ra.has(e)){if(n==="tile")return a==="terrace"?"terrace-clay":e==="south-asian-metropolis"?"pressed-clay":"country-clay";if(n==="MAT-BURNT-BRICK")return a==="terrace"?"terrace-clay":"brick-courses";if(n==="stone"||n==="slab")return a==="tower"?"dressed-courses":a==="terrace"?e==="rajput-fort"?"sandstone-flags":"stone-flags":"roof-slabs";if((n==="plaster"||n==="lime")&&a==="terrace")return"lime-terrace"}const r=It[t]??s??t,o=/^(?:zinc|metal|lead|bitumen|glass|fungal|snow|ruin)$/.test(r)?r:nt(r,a==="terrace",e)??r;if(["lime","felt","metal","steel","zinc","glass","bitumen","plaster"].includes(o)){if(e==="futuristic-space-colony"||e==="corporate-arcology")return o==="glass"?"glazing":"cassette";if(e==="cyberpunk")return"service-panel";if(e==="solarpunk"&&o!=="plaster")return"solar";if(e==="duergar-hold"||e==="dieselpunk"||e==="dwarven"||e==="gnomish")return"riveted";if(e==="biopunk-organic-city")return"membrane";if(e==="myconid-colony")return"fungal"}if((e==="elven"||e==="merfolk-tidal")&&["tile","slate","shingle","palm"].includes(o))return"leaf-scale";if(e==="drow-enclave"&&["slab","slate","stone","paving"].includes(o))return"obsidian";if(o==="tile")return nt("tile",!1,e)??"tile";switch(o){case"plaster":return"lime";case"lead":case"zinc":case"steel":return"metal";case"glass":return"glazing";case"ruin":case"stone":return"slab";case"wood":return"shingle";case"fabric":return"felt";default:return sa.has(o)?o:""}}function Ue(e){let t=e|0;return()=>(t=Math.imul(t,1664525)+1013904223|0,(t>>>0)/4294967296)}function ee(e,t,a,s,n,r){const o=le/t,l=le/a;for(let i=a;i>=-1;i--){const c=De(i,a);for(let f=-1;f<=t;f++){const h=De(f,t);e.save(),e.translate((f+(s?(c&1)*.5:0))*o,i*l),r(o,l,Ue(n^Math.imul(h+1,1757159915)^Math.imul(c+1,739982445)),h,c),e.restore()}}}function T(e,t,a,s,n,r,o){e.strokeStyle=O(t),e.lineWidth=a,e.beginPath(),e.moveTo(s,n),e.lineTo(r,o),e.stroke()}function la(e,t,a){const s=t==="brick-courses",n=s||t==="terrace-clay",r=t==="sandstone-flags",o=s?12:n?10:t==="paving"?6:4,l=s?31:n?12:t==="dressed-courses"?11:t==="roof-slabs"?7:5,i=t==="roof-slabs"?1.2:.55,c=(f,h)=>Ue(a^Math.imul(De(f,o)+1,1757159915)^Math.imul(De(h,l)+1,739982445))()-.5;ee(e,o,l,!0,a,(f,h,u,d,y)=>{const g=c(d,y)*f*.3,m=f+c(d+1,y)*f*.3,v=c(0,y)*h*.22,p=h+c(0,y+1)*h*.22,b=207+(u()-.5)*(n?17:9);if(e.fillStyle=n?Y(b,13,-3,-13):r?Y(b,8,1,-11):Y(b,1,0,-2),e.fillRect(g,v,m-g+.2,p-v+.2),T(e,b-32,i,g+.2,v,g+.2,p),T(e,b-34,i,g,p-.4,m,p-.4),!n)for(let M=0;M<8;M++){const w=g+(m-g)*u(),x=v+(p-v)*u();T(e,b+(u()-.5)*20,.45,w,x,Math.min(m,w+1+u()*3),x+.3)}})}function ca(e,t,a){ee(e,t?12:16,t?8:9,!1,a,(s,n,r,o)=>{const l=204+(r()-.5)*(t?13:22),i=y=>Y(l+y,15,-2,-14);e.translate(0,n*.32*Ue(a^Math.imul(o+1,2246822507))());const c=e.createLinearGradient(0,0,s,0);for(const[y,g]of t?[[0,-19],[.13,5],[.24,2],[.32,-7],[.38,3],[.62,3],[.69,-7],[.77,3],[.9,4],[1,-16]]:[[0,3],[.28,-7],[.54,-2],[.8,6],[1,1]])c.addColorStop(y,i(g));if(e.fillStyle=c,e.fillRect(0,0,s+.2,n+.3),T(e,l-25,.8,s*.05,n-1.4,s*.57,n-.8),t)return;const f=s*(.56+r()*.045),h=s*.98,u=.055*s,d=e.createLinearGradient(f-u,0,h,0);d.addColorStop(0,i(-24)),d.addColorStop(.36,i(14)),d.addColorStop(.62,i(8)),d.addColorStop(1,i(-15)),e.beginPath(),e.moveTo(f,0),e.lineTo(h-u,0),e.lineTo(h,n-1),e.quadraticCurveTo((f+h)/2,n+1.3,f-u,n-.7),e.closePath(),e.fillStyle=d,e.fill(),T(e,l-32,1,f-u,n-.65,h,n-1.05)})}function fa(e,t){ee(e,4,4,!1,t,(a,s,n)=>{for(let r=0;r<5;r++){const o=n()*a,l=n()*s;e.beginPath(),e.moveTo(o,l),e.quadraticCurveTo(o+a*.14,l-s*.1,o+a*.29,l-s*.07),e.strokeStyle=O(205+n()*8),e.lineWidth=.7+n()*1.1,e.stroke()}})}function ha(e,t,a){const s=t==="shingle",n=t==="leaf-scale",r=t==="slab"||t==="obsidian";ee(e,r?6:n?9:13,n?8:12,!0,a,(i,c,f)=>{const h=192+f()*35,u=c+f()*(r?2.4:1.5),d=n?c*.36:t==="tile"?c*.14:f()*1.5,y=.7+f()*.7,g=.45+f()*.45,m=i-.45;e.fillStyle=O(115),e.fillRect(0,0,i,c),e.beginPath(),e.moveTo(g,-.5),e.lineTo(m,-.5),e.lineTo(m,u-d),e.quadraticCurveTo(i*.84,u,i*.5,u+d*.2),e.lineTo(g+i*.09,u-d*.35),e.lineTo(g,u-d-f()*1.6),e.closePath();const v=e.createLinearGradient(0,0,0,u);if(v.addColorStop(0,O(h-18)),v.addColorStop(.35,O(h)),v.addColorStop(.91,O(h+4)),v.addColorStop(1,O(h-18)),e.strokeStyle=O(124),e.lineWidth=y*2,e.stroke(),e.fillStyle=v,e.fill(),e.clip(),t==="tile"&&f()<.34&&(e.fillStyle=f()<.6?"rgba(172,87,42,.21)":"rgba(242,180,110,.19)",e.fillRect(0,0,i,u)),n){e.fillStyle=f()<.27?"rgba(220,188,108,.26)":"rgba(82,159,141,.17)",e.fillRect(0,0,i,u),T(e,h+14,.8,i*.5,1,i*.5,u);for(let p=1;p<=4;p++){const b=p*c/5;T(e,h-15,.7,0,b-4,i*.5,b+3),T(e,h-15,.7,i,b-4,i*.5,b+3)}}else if(s){for(let p=0;p<12;p++){const b=f()*i,M=f()*c;T(e,h+(f()-.54)*54,.3+f()*.8,b,M-c*.65,b+f()*1.5,M+c*.75)}if(f()<.5){const p=i*(.2+.6*f());T(e,h-52,.75,p,u,p+.5,u-c*(.15+f()*.5))}}else if(r||t==="slate"){for(let p=0;p<4;p++){const b=i*f(),M=c*f();T(e,h+(f()-.48)*48,.4+f()*.7,b-i*.2,M+c*.1,b+i*.28,M-c*.08)}t==="obsidian"&&(e.fillStyle=Y(h-20,15,-15,27),e.beginPath(),e.moveTo(i,c*.28),e.lineTo(i,c),e.lineTo(i*.64,c),e.fill(),e.strokeStyle="rgba(225,151,231,.72)",e.lineWidth=.9,e.beginPath(),e.moveTo(i,c*.28),e.lineTo(i*.64,c),e.stroke())}n||T(e,h+15,.8,i*.13,u-1.6,i*(.53+f()*.31),u-1.5)})}function da(e,t,a){const s=t==="glazed",n=t==="bamboo";ee(e,n?25:s?11:10,n?1:8,!1,a,(r,o,l)=>{const i=191+l()*(s?15:32),c=e.createLinearGradient(0,0,r,0);for(const[f,h]of[[0,-39],[.09,-18],[.28,4],[.53,10],[.61,-39],[.69,8],[.76,s?38:27],[.85,7],[1,-39]]){const u=i+h;c.addColorStop(f,s?Y(u,-20+h*.18,7,5+h*.18):n?O(u):Y(u,12,-2,-13))}if(e.fillStyle=c,e.fillRect(0,0,r+.1,o+.1),n){const f=l()*32;for(let h=f;h<o;h+=o/8)T(e,i-33,1.8,.4,h,r-.4,h+.4),T(e,i+18,.7,.6,h+.8,r-.8,h+1.2)}else e.strokeStyle=O(i-52),e.lineWidth=1.45,e.beginPath(),e.moveTo(0,o-1.6),e.quadraticCurveTo(.32*r,o+.8,.61*r,o-1.3),e.quadraticCurveTo(.78*r,o-4.7,r,o-1.6),e.stroke(),T(e,i+20,.6,r*.68,o-2.8,r*.8,o-3.65)})}function ua(e,t,a){const s=t==="palm",n=t==="reed";ee(e,s?10:13,s?6:4,!0,a,(r,o,l)=>{const i=r*(.4+l()*.2),c=(l()-.5)*r*.29,f=o*(.95+l()*.17);for(let h=0;h<(s?34:71);h++){const u=l()-.5,d=i+u*r*1.33,y=f-(s?Math.abs(u)*o*.45:0)+l()*o*.12,g=s?i:d+c+(l()-.5)*3,m=s?Math.abs(u)*-o*.6:-o*l()*.22,v=160+l()*81;T(e,v,s?2.1:n?.65:.9,g,m,d+c,y),T(e,v-32,s?.75:.5,d+c,y-1.3,d+c,y+.25)}s&&T(e,225,1,i,0,i+c,f)})}function ma(e,t){e.fillStyle=O(147),e.fillRect(0,0,le,le);for(let a=0;a<2;a++)ee(e,5,6,!0,t^Math.imul(a,2135587861),(s,n,r)=>{e.translate(s*r(),n*r()),e.rotate(r()*ht);for(let o=0;o<4;o++){e.rotate(.9+r());const l=n*(.55+r()*.44);T(e,151+a*15,1.25,0,0,0,l);for(let i=0;i<5;i++)for(const c of[-1,1]){const f=(i+.7)*l/5,h=(5+r()*5)*(1-.09*i),u=160+a*22+r()*48,d=h*c*.58,y=f+h*.44;e.beginPath(),e.moveTo(0,f),e.quadraticCurveTo(d,f-1.6,h*c,f+h*.65),e.quadraticCurveTo(d,y+3,0,f),e.fillStyle=a?Y(u,4,14,-24):Y(u,-13,7,-6),e.fill(),T(e,u+15,.45,0,f,d,y)}}})}function ga(e,t){ee(e,3,2,!0,t,(a,s,n)=>{const r=199+n()*15;e.fillStyle=Y(r,4,0,-7),e.fillRect(0,0,a,s+.5);for(let o=0;o<65;o++){const l=n()*a,i=n()*s,c=Math.min(s,i+6+n()*50),f=(n()-.5)*3.8;e.beginPath(),e.moveTo(l,i),e.bezierCurveTo(l+f,i+4,l-f,c-5,l+f*.45,c),e.strokeStyle=O(r+(n()-.58)*37),e.lineWidth=.4+n()*1.15,e.stroke()}e.beginPath(),e.moveTo(0,s-1.2);for(let o=1;o<=9;o++)e.lineTo(o*a/9,s-n()*1.8);e.strokeStyle=O(r-25),e.lineWidth=1,e.stroke(),T(e,r-18,.9,.5,s*.15,.8,s)})}function va(e,t,a){ee(e,8,8,!1,a,(s,n,r)=>{for(let o=0;o<(t?3:38);o++){const l=s*r(),i=n*r(),c=r()*ht,f=t?s*(.22+r()*.42):.8+r()*2.1,h=Math.cos(c)*f,u=Math.sin(c)*f,d=208+(r()-.55)*(t?22:32);e.beginPath(),e.moveTo(l,i),e.quadraticCurveTo(l+h*.57-u*.09,i+u*.54+h*.09,l+h,i+u),e.strokeStyle=Y(d,2,0,-3),e.lineWidth=t?.7:.45,e.stroke()}})}function pa(e,t,a){const s=t==="glazing"||t==="solar",n=t==="riveted"||t==="cassette"||t==="service-panel";ee(e,s||n?3:6,s?4:n?3:2,!s,a,(r,o,l)=>{const i=199+l()*19,c=e.createLinearGradient(0,0,r,s?o*.63:0),f=h=>t==="solar"?Y(h,-32,-7,21):s?Y(h,-18,5,11):O(h);if(c.addColorStop(0,f(i-(s?27:12))),c.addColorStop(.44,s?Y(i+6,-2,12,22):O(i+5)),c.addColorStop(.46,f(i+(s?2:5))),c.addColorStop(1,f(i-4)),e.fillStyle=c,e.fillRect(0,0,r+.2,o+.2),T(e,i-(s?81:47),s?3.3:2.4,1.5,0,1.5,o),T(e,i+26,1,3,0,3,o),T(e,i-46,s?2.7:1.2,0,o-1,r,o-1),n){for(const h of[6,r-5])for(const u of[5,o-6])e.fillStyle=O(i-63),e.beginPath(),e.arc(h,u,1.35,0,ht),e.fill(),e.fillStyle=O(i+25),e.fillRect(h-.7,u-.9,1.1,.9);if(t==="service-panel"&&l()<.42){e.fillStyle=O(i-21),e.fillRect(r*.3,o*.28,r*.43,o*.38);for(let h=0;h<6;h++)T(e,i-66,1.5,r*.34,o*.32+h*o*.052,r*.69,o*.32+h*o*.052);e.fillStyle="#685e66",e.fillRect(r*.29,o*.68,r*.36,4),e.fillStyle=l()<.7?"#83f3ec":"#ffc98b",e.fillRect(r*.31,o*.68+.7,r*.26,2.4)}else if(t==="cassette"){const h=o*.78;T(e,i-21,1.25,6,h,r*.3,h),T(e,i-21,1.25,r*.3,h,r*.36,h+5),T(e,i-21,1.25,r*.36,h+5,r-7,h+5),e.fillStyle=l()<.78?"#81c9db":"#dcaa6b",e.fillRect(r*.4,h+3.5,r*.23,2.5)}}else if(t==="solar"){for(let h=1;h<8;h++)T(e,i-34,.85,h*r/8,1,h*r/8,o-2);for(let h=1;h<6;h++)T(e,i+15,.65,3,h*o/6,r,h*o/6)}})}function Je(e,t,a){const s=e+1,n=new Float32Array(s*(t+1));for(let r=0;r<t;r++){for(let o=0;o<e;o++)n[r*s+o]=a()-.5;n[r*s+e]=n[r*s]}return n.copyWithin(t*s,0,s),(r,o)=>{const l=r*e,i=o*t,c=Math.floor(l),f=Math.floor(i),h=f*s+c,u=l-c,d=i-f,y=u*u*(3-2*u),g=d*d*(3-2*d),m=n[h]+(n[h+1]-n[h])*y,v=n[h+s]+(n[h+s+1]-n[h+s])*y;return m+(v-m)*g}}function ya(e,t,a,s=0){let n=s|0;for(let p=0;p<a.length;p++)n=Math.imul(n,31)+a.charCodeAt(p)|0;switch(e.save(),e.scale(t/le,t/le),e.fillStyle=O(209),e.fillRect(0,0,le,le),a){case"tile":case"slate":case"slab":case"shingle":case"obsidian":case"leaf-scale":ha(e,a,n);break;case"paving":case"brick-courses":case"terrace-clay":case"stone-flags":case"sandstone-flags":case"roof-slabs":case"dressed-courses":la(e,a,n);break;case"country-clay":case"pressed-clay":ca(e,a==="pressed-clay",n);break;case"lime-terrace":fa(e,n);break;case"bark":ga(e,n);break;case"felt":case"hide":va(e,a==="hide",n);break;case"pantile":case"glazed":case"bamboo":da(e,a,n);break;case"palm":case"thatch":case"reed":ua(e,a,n);break;case"canopy":ma(e,n);break;case"metal":case"riveted":case"cassette":case"service-panel":case"glazing":case"solar":case"bitumen":pa(e,a,n);break}e.restore();const r=Ue(n^199907593),o=a==="turf",l=a==="fungal"||a==="membrane",i=a==="felt"||a==="hide",c=a==="earth"||a==="bitumen",f=a==="shingle"||a==="bark",h=Je(5,a==="snow"?9:5,r),u=Je(o?39:a==="fungal"?10:18,o?30:a==="fungal"?9:16,r),d=Je(f?112:84,f?9:79,r),y=e.getImageData(0,0,t,t),g=y.data;let m=0;for(let p=0;p<t;p++){const b=(p+.5)/t;for(let M=0;M<t;M++){const w=(M+.5)/t,x=(p*t+M)*4,R=u(w,b),_=d(w,b);let z=0,E=0,P=0,$=0;if(l)if(a==="fungal"){const G=Math.max(0,Math.min(1,(R+_*.075-.24)*8));z=22*G+R*6,E=4+10*G,P=-2+8*G,$=-4+3*G}else{const G=Math.abs(R+.12*_);z=G<.034?18:G<.069?-13:R*34,G<.034?(E=-32,P=28,$=8):(E=6,P=-4,$=10)}else if(a==="cuticle")z=3.8*Math.sin(2*Math.PI*(b*28+h(w,b)*1.8+R*.38))+4*R,E=3*R,$=-3*R;else if(a==="pores"){const G=Math.cos(2*Math.PI*w*53+R)*Math.cos(2*Math.PI*b*48+.6*_);z=-11*Math.max(0,(G-.4)/.6)}else o?(E=46*R-6,P=10,$=-18-18*R):a==="earth"&&Math.abs(R+.07*_)<.015&&h(w,b)>.1&&(z=-23);const J=z+(o?38:i?12:19)*h(w,b)+(o?60:i?5:11)*R+(o||f?31:c?22:i?6:10)*_+(r()-.5)*(c?24:o?19:i?5:9);g[x]+=J+E,g[x+1]+=J+P,g[x+2]+=J+$,m+=.2126*g[x]+.7152*g[x+1]+.0722*g[x+2]}}const v=209-m/(t*t);for(let p=0;p<g.length;p+=4)g[p]+=v,g[p+1]+=v,g[p+2]+=v;e.putImageData(y,0,0)}const de=256,me=128,Ct=1+Math.log2(de),oe=[],zt=new Map;function ce(e,t,a,s,n){const r=e==="roof"?ia(t,a,s,n):Qt(t,a);if(!r)return 0;const o=e+"/"+r,l=zt.get(o);return l!==void 0?l:oe.length===me?0:(oe.push({kind:e,culture:t,material:a,style:r}),zt.set(o,oe.length),oe.length)}const vn=()=>oe.length,wa={rubble:[0,0,.95],coursedStone:[0,0,.16],sandstone:[0,1,.14],barkSheets:[1,0,.89],bark:[1,0,.82],lime:[0,1,.86],"lime-terrace":[0,1,.28],whitewash:[0,1,.9],timberInfill:[0,1,.3],felt:[1,1,.84]};let fe;function ba(){return fe||(fe=new Image,fe.src=new URL(""+new URL("houseMaterials-Bg59hmf7.webp",import.meta.url).href,import.meta.url).href),fe}const rt=new Set;function ka(e){if(!(!rt.delete(e)||rt.size)){for(const t of oe)t.mips=void 0;fe=void 0}}function xa(e,t){const a=oe[e-1];if(!a||typeof document>"u")return[];if(t&&rt.add(t),a.mips)return a.mips;const s=wa[a.style],n=s&&typeof Image<"u"?ba():void 0;if(n&&!n.complete)return[];const r=[];for(let o=de;o>=1;o/=2){const l=document.createElement("canvas");l.width=l.height=o;const i=l.getContext("2d");if(!i)return[];if(r.length)i.drawImage(r[r.length-1],0,0,o,o);else if(a.kind==="roof"?ya(i,o,a.style):na(i,o,a.culture,a.material),n&&s&&n.naturalWidth){const c=n.naturalWidth/2;i.globalAlpha=s[2],i.drawImage(n,s[0]*c,s[1]*c,c,c,0,0,o,o),i.globalAlpha=1}r.push(l)}return a.mips=r,r}class pn{constructor(t){this.gl=t}texture;ready=0;charge;step(t){if(this.ready>=oe.length)return!0;const a=xa(this.ready+1,this);if(!a.length)return!fe||fe.complete;const s=this.gl;if(this.texture)s.bindTexture(s.TEXTURE_2D_ARRAY,this.texture);else{if(this.texture=s.createTexture()??void 0,!this.texture)return!0;s.bindTexture(s.TEXTURE_2D_ARRAY,this.texture),t?.(),s.texStorage3D(s.TEXTURE_2D_ARRAY,Ct,s.RGBA8,de,de,me),this.charge=Go(s).ledger.charge({owner:"houses:surfaces",priority:"required",format:"RGBA8",width:de,height:de,layers:me,levels:Ct}),s.texParameteri(s.TEXTURE_2D_ARRAY,s.TEXTURE_MIN_FILTER,s.LINEAR_MIPMAP_LINEAR),s.texParameteri(s.TEXTURE_2D_ARRAY,s.TEXTURE_MAG_FILTER,s.LINEAR),s.texParameteri(s.TEXTURE_2D_ARRAY,s.TEXTURE_WRAP_S,s.REPEAT),s.texParameteri(s.TEXTURE_2D_ARRAY,s.TEXTURE_WRAP_T,s.REPEAT);const n=s.getExtension("EXT_texture_filter_anisotropic");n&&s.texParameterf(s.TEXTURE_2D_ARRAY,n.TEXTURE_MAX_ANISOTROPY_EXT,Math.min(4,s.getParameter(n.MAX_TEXTURE_MAX_ANISOTROPY_EXT)))}t?.();for(const[n,r]of a.entries())s.texSubImage3D(s.TEXTURE_2D_ARRAY,n,0,0,this.ready,r.width,r.height,1,s.RGBA,s.UNSIGNED_BYTE,r);return s.bindTexture(s.TEXTURE_2D_ARRAY,null),this.ready++,this.ready>=oe.length}lost(){this.charge?.release(),this.charge=void 0,this.texture=void 0,this.ready=0}dispose(){ka(this),this.texture&&this.gl.deleteTexture(this.texture),this.lost()}}const yn=`
vec3 houseFaceColor(float value){
  uint c=uint(value<0.?-value-1.:value);
  return vec3(float(c>>16u),float((c>>8u)&255u),float(c&255u))/255.;
}`,Ma=`
uniform highp sampler2DArray uHouseSurface;
uniform float uHouseSurfaceReady;
vec3 houseSurface(vec3 base, float layer, vec3 N, vec3 p, vec3 surfaceMetres){
  float variation=floor(max(0.,layer-1.)/${me}.);
  layer-=variation*${me}.;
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
}`,Ze=3,Nt=Math.PI*2;function Pt(e,t,a,s=0,n){const r=e[0]?.outer??[];let o=0,l=0;for(const v of r)o+=v.x,l+=v.y;o/=r.length||1,l/=r.length||1;let i=0,c=0,f=1,h=0,u=1/0,d=0;const y=[];for(const[v,p]of r.entries()){const b=r[(v+1)%r.length],M=b.x-p.x,w=b.y-p.y,x=Math.hypot(M,w),R=Math.hypot(p.x-o,p.y-l);u=Math.min(u,R),d=Math.max(d,R),!(x<.001)&&(y.push({x:p.x,y:p.y,dx:M/x,dy:w/x,length:x,start:i}),i+=x,x>c&&(c=x,f=M/x,h=w/x))}const g=r.reduce((v,p)=>Math.max(v,Math.abs((p.x-o)*h-(p.y-l)*f)),.01),m=Math.max(Ze,Math.round(i/Ze)*Ze);return{cx:o,cy:l,ax:f,ay:h,halfWidth:g,edges:y,eave:t,rise:a,overhang:s,form:n,radius:d,round:r.length>=7&&u>.75*d,loop:m,stretch:i?m/i:1}}function Sa(e,t,a){if(e.round){const o=Math.atan2(a.y-e.cy,a.x-e.cx);return l=>{const i=Math.atan2(l[1]-e.cy,l[0]-e.cx);return[(i/Nt+Math.round((o-i)/Nt))*e.loop,e.eave-l[2]]}}let s,n=1/0;const r=Math.hypot(t[0],t[1])||1;for(const o of e.edges){if(Math.abs(o.dx*t[1]-o.dy*t[0])<.91*r)continue;const l=a.x-o.x,i=a.y-o.y,c=Math.min(o.length,Math.max(0,l*o.dx+i*o.dy)),f=(l-c*o.dx)**2+(i-c*o.dy)**2;f<n&&(s=o,n=f)}if(s){const o=s;return l=>[(o.start+(l[0]-o.x)*o.dx+(l[1]-o.y)*o.dy)*e.stretch,e.eave-l[2]]}return o=>[(-(o[0]-e.cx)*t[1]+(o[1]-e.cy)*t[0])/r,e.eave-o[2]]}function Ra(e){const t=new Map,a=Pt(e.footprint,e.ground_z_m,0);if(!X(e))for(const s of e.volumes){const n=Pt(s.footprint,s.z_m+s.wall_height_m,s.roof_height_m,s.overhang_m,s.displayRoofForm);t.set(s.materials,n);for(const r of s.levels)r.materials&&t.set(r.materials,n)}return(s,n,r)=>{const o=t.get(s.materials)??a,[l,i,c]=s.normal,f=Math.hypot(l,i);if(r&&f>.01){const g=p=>(-(p[0]-o.cx)*i+(p[1]-o.cy)*l)/f,m=Math.min(...s.points.map(g)),v=Math.max(...s.points.map(p=>p[2]));return p=>[g(p)-m,v-p[2]]}const h=n.startsWith("city3d:tree:crown")||n.startsWith("city3d:cover:fungal"),u=n.startsWith("city3d:cover:")||n===s.materials.cladding;if(!h&&(!u&&Math.abs(c)<.85||Math.abs(c)<.09&&o.form!=="barrel")){const[g,m,v]=s.points,p=Sa(o,s.normal,{x:(g[0]+m[0]+v[0])/3,y:(g[1]+m[1]+v[1])/3}),b=o.form==="gable"&&Math.abs(l*o.ax+i*o.ay)>.7;return p.underEave=s.surface==="wall"&&!b&&o.overhang>.09&&!s.material,p}if(u&&o.form==="barrel"&&o.rise>.01)return g=>{const m=g[0]-o.cx,v=g[1]-o.cy,p=Math.atan2((-m*o.ay+v*o.ax)/o.halfWidth,Math.max(0,g[2]-o.eave)/o.rise);return[m*o.ax+v*o.ay,p*(o.halfWidth+o.rise)*.5]};if(h||o.round||o.form==="dome"||o.form==="tent"||o.form==="cone"||f<.02){const g=o.radius>.01?Math.min(1.45,Math.hypot(o.radius,o.rise)/o.radius):1;return m=>{const v=m[0]-o.cx,p=m[1]-o.cy;return[(v*o.ax+p*o.ay)*g,(-v*o.ay+p*o.ax)*g]}}const d=l/f,y=i/f;return g=>{const m=g[0]-o.cx,v=g[1]-o.cy;return[-m*y+v*d,(m*d+v*y)*c-(g[2]-o.eave)*f]}}}const Be=10,Ta=1024;function dt(e,t=!1){t&&e.culture?.culture==="wizard-city"&&!X(e)&&(e=Ft(e));const a=[1/0,1/0,e.ground_z_m,-1/0,-1/0,e.ground_z_m+Se(e)],s=X(e)?[]:e.structural_features;for(const n of[e.footprint,e.roof_footprint,...s.map(r=>r.surface)])for(const r of n)for(const o of r.outer)a[0]=Math.min(a[0],o.x),a[1]=Math.min(a[1],o.y),a[3]=Math.max(a[3],o.x),a[4]=Math.max(a[4],o.y);if(!X(e))for(const n of[...e.volumes.map(r=>r.foundation),...e.structural_foundations??[]])n&&(a[2]=Math.min(a[2],n.z_min_m));for(const n of s)a[2]=Math.min(a[2],n.z_m),a[5]=Math.max(a[5],n.z_m+n.height_m);for(const n of s)for(const r of n.vertices3d){const o=[r.x,r.y,r.z];for(let l=0;l<3;l++)a[l]=Math.min(a[l],o[l]),a[l+3]=Math.max(a[l+3],o[l])}if(t&&!X(e)&&e.volumes.length){const n=Ut(e);if(n)for(const r of n.lines)for(const o of r.points){const l=r.half+.48;a[0]=Math.min(a[0],o.x-l),a[1]=Math.min(a[1],o.y-l),a[2]=Math.min(a[2],o.g-.2),a[3]=Math.max(a[3],o.x+l),a[4]=Math.max(a[4],o.y+l),a[5]=Math.max(a[5],o.g+r.height+Math.max(.85,r.height*.22))}else Xo(e,a)}return a}const $e=e=>/^city3d-(wall|bridge|quay|harbour|stairs)/.test(e.id)||!Number.isFinite(e.ground_z_m)?1/0:e.ground_z_m,_a=(e,t,a,s,n,r,o)=>{o[0]=n,o[1]=r??Math.min(n,t)},eo=(e,t)=>e+(t===void 0?0:64*Math.max(1,Math.min(15,Math.round(t*15))));function U(e){return e.startsWith("rgb")?e.match(/[\d.]+/g).slice(0,3).map(Number).map(t=>t/255):[1,3,5].map(t=>parseInt(e.slice(t,t+2),16)/255)}function Aa(e){const t=/^city3d:(cover|wall|road):(.+)$/.exec(e??"");return t?t[1]==="cover"?So(t[2]):t[1]==="wall"?Ro(t[2]):Kt.road[t[2]]??-1:-1}const Ea={tile:1,pantile:2,glazed:3,slate:4,slab:5,paving:6,thatch:7,reed:8,palm:9,turf:10,shingle:11,bark:12,bamboo:13,earth:14,lime:15,metal:16,felt:17,hide:18},to={plaster:19,timber:20,wood:21,brick:22,stone:23,earth:24,wattle:25,bamboo:26,coral:27,hide:18,ashlar:29,concrete:30,glass:31,steel:16},Ot=16,oo=e=>Math.max(1,Math.min(15,Math.round(e*15))),Ia=new Set(["concrete","glass","steel"]),La=/church|cathedral|temple|mosque|minaret|shrine|pagoda|worship|religious|monument|stadium|arena|silo|tank|chimney|wall|gate|beacon|lighthouse|defensive|castle/;function Ca(e,t,a,s){const n=s?0:e==="mixed"?.9:e==="domestic"?.85:e==="workshop"?.45:0;return a<n?Math.round(10*Math.min(1,.55+.04*t)*(.6+.4*a/n)):0}const za=(e,t,a)=>(t*a[0]-e*a[1])/(Math.hypot(a[0],a[1])||1);function Na(e,t,a,s,n){for(const r of e){let o;for(const d of t)d.along>r.low-.5&&d.along<r.high+.5&&Math.abs(d.plane-r.plane)<.35&&d.normal[0]*r.normal[0]+d.normal[1]*r.normal[1]>.95&&(!o||d.height<o.height-.1||d.height<o.height+.1&&d.along<o.along)&&(o=d);const l=a===void 0||s?r.level>10&&n?r.low:void 0:a;if(!o&&l===void 0)continue;const i=o?o.along:l,c=o?o.height:1.4,f=r.batch.data,h=Math.floor((i%32+32)%32*2)%64,u=Math.max(0,Math.min(63,Math.round(c*2)));for(let d=0;d<3;d++){const y=r.at+d*Be,g=(m,v)=>{const p=f[y+m];f[y+m]=p<0||Object.is(p,-0)?p-v:p+v};if(n){g(7,Ot+r.level+32*h),g(8,u);continue}g(6,2*(Ot+r.level)),g(7,2*h),g(8,2*u)}}}const Bt=32,Pa=U("#647779"),Oa=U("#826549"),Wt={roof:U("#e7ddca"),wall:U("#e4d8bf")},Ba=33,Wa=34,Ne=new Map,Pe=new Map;function Me(e){let t=Ne.get(e);return t===void 0&&(Ne.size>4096&&Ne.clear(),Ne.set(e,t=/^city3d:(cover|wall):([a-z]+)$/.exec(e))),t}function ao(e){const t=e??"";let a=Pe.get(t);return a===void 0&&(Pe.size>4096&&Pe.clear(),Pe.set(t,a=/@([0-9a-f]{6}|[0-9a-f]{3})$/.exec(t))),a}function Da(e,t,a){const s=Me(e??"");if(!s)return 0;if(s[1]==="wall")return to[s[2]]??0;const n=nt(s[2],Math.abs(t[2])>.995*(Math.hypot(t[0],t[1],t[2])||1),a);return n?Ea[n]:0}const Ga={tile:"tile",thatch:"thatch",wood:"shingle",stone:"slab",earth:"earth",fabric:"felt",snow:"snow",plain:"lime"},Ha={tile:"brick",thatch:"wattle",wood:"wood",stone:"stone",earth:"earth",fabric:"hide",snow:"snow",plain:"plaster"};function Fa(e,t,a,s,n){const r=t.indexOf("@");if(r>=0&&t.startsWith("city3d:")&&(t=t.slice(0,r)),t==="city3d:tree:trunk")return ce("wall",a,"trunk");if(t==="city3d:tree:crown")return ce("roof",a,"canopy");const o=Me(t);if(o?.[1]==="wall")return o[2]in to?ce("wall",a,o[2]):0;if(o?.[1]==="cover")return ce("roof",a,o[2],Lt(e.normal,n));if(t&&t!==e.materials.coating&&t!==e.materials.cladding)return 0;const l=s.get(t),i=e.surface==="roof";return t&&!l?0:i?ce("roof",a,t,Lt(e.normal,n),Ga[l??"plain"]):ce("wall",a,Ha[l??"plain"])}function Ua(e,t,a,s){if(a<0)return[0,0];const n=Lo(a),r=t[0],o=t[1],l=Math.abs(t[2]),i=Math.hypot(r,o);if(l<.3&&i>1e-6)return[(e[0]*-o+e[1]*r)/i/n,-e[2]/n];const c=i<.02?Math.cos(s):r/i,f=i<.02?Math.sin(s):o/i;return[(e[0]*f-e[1]*c)/n,(e[0]*c+e[1]*f)/Math.max(l,.2)/n]}function no(e,t){const a=t.appearance,s=$e(e),n=Number.isFinite(s)&&!e.id.startsWith("city3d-")&&!ct(e),r=e.programme,o=!!a.textured&&a.roof!=="crafted",l=lt(t.look?.frame.palette),i=n&&a.diagnostic==="none";let c;if(l.houseInset&&i&&!r?.landmark){const[f,h,,u,d]=dt(e);u>f&&d>h&&(c=[(f+u)/2,(h+d)/2,Math.min(.065,2*l.houseInset/Math.max(u-f,d-h))])}return{building:e,culture:e.culture?.culture??"",tone:Math.round($t(e.id)/4294967295*15)/15,role:`${r?.role??""}${r?.landmark?" monument":""}`,house:n,crafted:n&&Fe(a),buildingValue:i?l.buildingValue:void 0,fittings:i?l.roofFittings:void 0,inset:c,item:t.look&&!o&&a.diagnostic==="none"?t.look.item(e.id):void 0,catalogue:{materials:t.materials},colors:new Map,snow:a.style!=="silhouette"&&a.diagnostic==="none"?Jt(t.snowAltitudes.get(e.id)??e.ground_z_m,a.roofSnow):0}}function so(e,t,a,s,n){const r=n.appearance,o=e.building,l=e.culture,i=ao(a),c=i?a.slice(0,i.index):a,f=e.item,h=f&&t.surface!=="yard"?To(t.materials):void 0;if(e.fittings&&h&&t.surface==="roof"&&ft(c)){const w=c.startsWith("city3d:detail:skylight")?e.fittings.skylight:e.fittings.chimney;return{color:U(Tt(n.look.frame,f,{...h,normal:t.normal}).color).map(x=>Math.min(1,x*w)),cls:0}}let u;const y=(l==="myconid"||l==="myconid-colony")&&t.surface==="roof"&&i?.[1].length===6&&a!==t.materials.cladding||e.crafted&&!!i&&(c?.includes("@")||a!==t.materials.cladding&&a!==t.materials.coating);if(h&&t.surface==="roof"&&c?.startsWith("city3d:cover:")&&!y){if(t.normal!==e.lastNormal||t.materials!==e.lastSlots){const w=Tt(n.look.frame,f,{...h,normal:t.normal});e.lastRoof={color:U(w.color),gain:w.gain,family:w.family},e.lastNormal=t.normal,e.lastSlots=t.materials}u=e.lastRoof}e.colorSlots!==t.materials&&(e.colors.clear(),e.colorSlots=t.materials);const g=!!h&&a===t.materials.coating,m=t.surface+"|"+a;let v=u?.color??e.colors.get(m);if(!v&&g&&(v=U(_o(n.look.frame,f,h)),e.colors.set(m,v)),!v){const w=Ao(t.materials,o.function,Se(o),r,c,e.catalogue);if(v=U(t.surface==="roof"?w.roof:w.wall),r.diagnostic==="none"||t.surface==="yard"){if(i?.[1].length===6)v=U(`#${i[1]}`);else if(i)v=v.map((E,P)=>Math.min(1,E*parseInt(i[1][P],16)/8));else if(l&&!o.id.startsWith("city3d-")){const E=G=>/(?:^|[:/_-])(timber|wood|brick|stone|earth|plaster|bamboo|wattle|hide|coral|tile|slate|thatch|reed|palm|shingle|bark|turf|felt|snow|metal|lead)(?:$|[:/_-])/.exec(G)?.[1]??"",P=E(t.materials.coating||t.materials.infill),$=E(t.materials.cladding),J=Eo(l,P,$,e.tone,e.role+(/tower|minaret|stone/.test(c)?" monument":""));v=t.surface==="roof"?J.roof:J.wall}}const x=r.diagnostic==="none"&&o.id.startsWith("city3d-wall:")?r.stoneWall:void 0;x&&c==="city3d:wall:stone"?v=U(t.surface!=="roof"?x.fill:o.id.includes(":tower:")?x.tower:o.id.includes(":gate:")?x.gate:x.fill):x&&t.surface==="roof"&&c==="city3d:cover:tile"?v=U(o.id.includes(":tower:")?x.tower:x.gate):t.surface==="roof"&&r.diagnostic==="none"&&r.colors?.building&&!(e.crafted&&(c?.startsWith("city3d:detail:")||y))&&(v=U(r.colors.building));const R=/^city3d:tree:(crown|trunk)$/.exec(c??"");R&&(v=U(i?.[1].length===6?`#${i[1]}`:R[1]==="crown"?"#5f8247":"#4b5a36")),R?.[1]==="crown"&&r.style!=="silhouette"&&r.diagnostic==="none"&&(v=Io(v)),c==="city3d:water"&&(v=U("#"+(i?.[1]??"8aaeb8")));const _=!e.house&&n.structureColor?.(o.id,a);_&&(v=U(_));const z=e.buildingValue;z!==void 0&&(v=v.map(E=>E*z)),e.colors.set(m,v)}if(e.crafted&&l==="mongol-ordu"&&!r.colors?.building){const w=c==="city3d:cover:felt"?Wt.roof:c==="city3d:wall:hide"?Wt.wall:void 0;w&&(v=v.map((x,R)=>(x+w[R])*.5))}s&&(v=s==="door"?Oa:Pa);const p=!!r.textured&&r.roof!=="crafted",b=e.house&&(r.roof==="minimal"||r.roof==="flat"&&t.surface==="roof"),M=!p&&!b&&t.surface!=="yard"&&r.style==="cartographic"&&r.diagnostic==="none"?u?u.family:Da(c,t.normal,l):0;return{color:v,townRoof:u,cls:M}}const ro=(e,t,a,s)=>e.planRoofs&&t.house&&a==="roof"&&s<=28?35+s:s,Dt=new WeakMap;let $a=0;const Ya=e=>{let t=Dt.get(e);return t===void 0&&Dt.set(e,t=$a++),t},Qe=new Map,Xa=e=>{let t=Qe.get(e);return t===void 0&&Qe.set(e,t=Qe.size),t},io=new Float64Array(3),ja=new Uint32Array(io.buffer),et=(e,t)=>e===t||e!==e&&t!==t;class wn{list=[];owners=[];free=[];reused;level=0;last=-1;lastBuilding;lastOwner;get length(){return this.list.length}at(t){t!==this.level&&(this.level=t,this.last=-1,this.lastBuilding=this.lastOwner=void 0)}ownerOf(t,a){const s=this.owners[a]??=new Map;let n=s.get(t);return n||s.set(t,n={holds:0,slots:new Map}),n}hold(t,a){for(const s of t)this.ownerOf(s,a).holds++}release(t,a){const s=this.owners[a];if(s){this.last=-1,this.lastBuilding=this.lastOwner=void 0;for(const n of t){const r=s.get(n);if(!(!r||--r.holds>0)){for(const o of r.slots.values())this.list[o]=void 0,this.free.push(o);s.delete(n)}}}}takeReused(){const t=this.reused;return this.reused=void 0,t}slot(t,a,s,n,r,o,l=t){const i=a.normal,c=this.list[this.last];if(c&&this.lastBuilding===l&&c.normal===i&&c.materials===a.materials&&c.raw===s&&c.surface===a.surface&&c.share===r&&c.aperture===n&&c.project===o&&c.building===t)return this.last;const f=this.lastBuilding===l&&this.lastOwner?this.lastOwner:this.ownerOf(l,this.level),h=X(t);for(let y=0;y<3;y++)io[y]=i[y]+0;let u=Math.imul(Ya(a.materials),2654435761)^Math.imul(Xa(s),2246822507)^r*64+(n?n.length*8:0)+(o?4:0)+(h?2:0)+a.surface.length;for(let y=0;y<6;y++)u=Math.imul(u^ja[y]^u>>>15,739982445);let d;for(let y=(u^u>>>13)&1073741823;;y=y+1&1073741823){if(d=f.slots.get(y),d===void 0){d=this.free.pop(),d===void 0?d=this.list.length:(this.reused??=[]).push(d),f.slots.set(y,d),this.list[d]={building:t,surface:a.surface,materials:a.materials,normal:i,raw:s,aperture:n,share:r,project:o};break}const g=this.list[d],m=g.normal;if(g.materials===a.materials&&g.raw===s&&g.surface===a.surface&&g.share===r&&g.aperture===n&&g.project===o&&et(m[0],i[0])&&et(m[1],i[1])&&et(m[2],i[2])&&X(g.building)===h)break}return this.lastBuilding=l,this.lastOwner=f,this.last=d,d}}function bn(e,t,a,s,n,r=!1){let o;const l=!!lt(s.look?.frame.palette).organicInk;for(let i=t;i<a;i++){const c=e.list[i];if(!c)continue;o?.building!==c.building&&(o=no(c.building,s));const f=(i+(r?i&-1024:0))*4;if(r){const m=f+Ta*4;n[m]=o.inset?.[0]??0,n[m+1]=o.inset?.[1]??0,n[m+2]=o.inset?.[2]??0}if(o.house&&!o.crafted&&!o.fittings&&ft(c.raw)){n[f+3]=-1;continue}const h=so(o,c,c.raw,c.aperture,s);let u=-(c.normal[0]+c.normal[1])*.4,d=o.snow*c.share/8;if(s.sun&&d){u=Co(c.normal,s.sun)-1;const m=/^city3d:cover:([a-z]+)/.exec(c.raw)?.[1];d=o.snow*Xt(c.normal,u,Yt(c.building.function,c.building.historicalCondition),m)}const y=c.project&&d<.4,g=y&&d?jt(h.color,d,u,h.townRoof&&s.look.frame.night?qt:Vt(s.look?.frame.palette??s.appearance.palette)):h.color;n[f]=g[0],n[f+1]=g[1],n[f+2]=g[2],n[f+3]=(d>0&&!y?oo(d):0)+16*eo(ro(s,o,c.surface,h.cls),h.townRoof?.gain)+(!l&&/^city3d:tree:/.test(c.raw)?qa:0)}}const qa=16384,tt=new Float64Array(2);function be(e,t,a,s,n,r,o=_a,l){const i=a.appearance,c=new Map,f=i.roof==="crafted",h=!!i.textured&&!f,u=h?void 0:a.slots,{houseInset:d,roofFittings:y}=lt(a.look?.frame.palette),g=Fe(i)?new Map(a.materials.map(b=>[b.id,b.pattern])):void 0,m=[],v=[];for(const b of e){const M=l?l(b):b,w=g&&M.culture?.culture==="wizard-city"&&!X(M)?Ft(M):M,x=w.culture?.culture??"",R=$t(w.id),_=(R>>>30)*me,z=w.programme,E=$e(w),P=Number.isFinite(E)&&!w.id.startsWith("city3d-")&&!ct(w);let $=1,J=0,G=0;if(!u&&d&&P&&!z?.landmark){const[k,Z,,I,ae]=dt(w);I>k&&ae>Z&&(J=(k+I)/2,G=(Z+ae)/2,$-=Math.min(.065,2*d/Math.max(I-k,ae-Z)))}const ut=xo([0,0],w.footprint[0]?.outer??[]),he=P?g:void 0,mt=he?Ra(w):void 0,Ye=w.historicalCondition,Xe=!Ye||Ye==="occupied"||Ye==="underoccupied",gt=P&&!h&&Xe?Ca(w.function,Se(w),(R>>>8&255)/256,!!z?.landmark):0,vt=Mo(x),je=P&&!h&&Xe&&x!=="post-apocalyptic-ruins"?Se(w):0,pt=je>13&&!La.test(`${z?.role??""} ${w.function}`),yt=pt?13+(R&1)+(je>25?1:0):je>0&&(R>>>20&15)<14?11+(R&1):0,ge=pt&&vt;m.length=v.length=0;const wt=w.id.startsWith("city3d-wall:"),co=(u||a.roofInk&&i.diagnostic==="none")&&(P||wt&&(u||i.stoneWall)),bt=u?void 0:no(w,a),fo=(k,Z=0,I=0,ae=0)=>{const ve=k.material??(k.surface==="roof"?k.materials.cladding:k.materials.coating),pe=Xe?ve:ve.replace(/^city3d:wall:lit(?=@|$)/,"city3d:wall:opening"),ye=ao(pe),V=ye?pe.slice(0,ye.index):pe;let ne;if(he&&(V==="city3d:wall:opening"||V==="city3d:wall:lit")&&Math.abs(k.normal[2])<.5*Math.hypot(k.normal[0],k.normal[1],k.normal[2])){const S=(k.ground?.[0]??E)+.3;ne=k.entrance||k.points.some(A=>A[2]<=S)?"door":"window"}if(ge&&(V==="city3d:wall:opening"||V==="city3d:wall:lit")&&k.points.every(S=>S[2]>E+2.6))return;const uo=P&&(i.roof==="minimal"||i.roof==="flat"&&k.surface==="roof"),Re=h&&!uo&&!I&&k.surface!=="yard"?Aa(V??(k.surface==="roof"?k.materials.cladding:k.materials.coating)):-1,Te=ge&&!ne&&k.surface!=="roof"&&Me(V??"")?.[1]==="wall"?0:ne?ce("wall",x,ne):he&&(u||I<.4)&&k.surface!=="yard"?Fa(k,V??"",x,he,z?.role??""):0,mo=Te&&!ne?Te+_:Te,se=Te&&mt?mt(k,V??"",!!ne):void 0,re=k.lateral,Ve=re?k.normal[2]>.5?Wa:Ba:V==="city3d:wall:lit"?Bt:-1;let B,_e=!1,Mt,Ae,Ee,we,Ie=0,Le=0,St=0;if(u)we=u.slot(w,k,pe,ne,ae,!!se,b),Ie=Z>>3,!se&&k.surface==="roof"&&Math.hypot(k.normal[0],k.normal[1])<.02&&(Le=ut),Ae=Math.max(0,Ve),Ee="slot";else{const S=so(bt,k,pe,ne,a);B=S.color,Mt=S.townRoof?.gain,_e=i.diagnostic==="none"&&(!!i.colors?.building&&k.surface==="roof"||ye?.[1].length===6||!!x&&!w.id.startsWith("city3d-"));const A=B;I&&(B=jt(B,I,-(k.normal[0]+k.normal[1])*.4,S.townRoof&&a.look.frame.night?qt:Vt(a.look?.frame.palette??a.appearance.palette)));const D=I>0&&!h&&!se,F=D?oo(I):0;we=(D?A[0]:B[0])+2*F,Ie=D?A[1]:B[1],Le=D?A[2]:B[2],St=se?Math.round(B[0]*255)<<16|Math.round(B[1]*255)<<8|Math.round(B[2]*255):0,Ae=Ve>=0?Ve:ro(a,bt,k.surface,S.cls),Ee=h?`${B.join(",")}|${Re}|${_e}|${!!I}`:I?"vertex-colour|true":"vertex-colour|false"}const Ke=(1+(eo(Ae,Mt)+mo*1024)/32)/(re?1:Math.hypot(k.normal[0],k.normal[1],k.normal[2])||1);let j=c.get(Ee);if(!j){const S=Kt.layers[Re]?.mean_rgb,A=S&&_e&&B?B.map((D,F)=>D/Math.max(.04,S[F]/255)):ye?.[1].length===3?[...ye[1]].map(D=>parseInt(D,16)/8):[1,1,1];j={batch:{color:h&&B?B:[1,1,1],tint:A,recolored:_e,vcolor:!h,palette:[],stride:Be,data:new Float32Array(4096)},length:0,seen:a.collectPalette===!1||u?void 0:new Set},c.set(Ee,j)}const ie=j.batch,C=k.points;if(B&&j.seen&&(I||!j.seen.has(B))){const S=B;I||j.seen.add(S),ie.palette.some(A=>A[0]===S[0]&&A[1]===S[1]&&A[2]===S[2])||ie.palette.push(S)}if(j.length+C.length*Be>ie.data.length){const S=new Float32Array(Math.max(ie.data.length*2,j.length+C.length*Be));S.set(ie.data.subarray(0,j.length)),ie.data=S}const H=ie.data;let W=j.length;if((gt||yt)&&!se&&!re&&Math.abs(k.normal[2])<.3){const S=k.normal,A=Math.hypot(S[0],S[1])||1,D=(C[0][0]*S[0]+C[0][1]*S[1])/A;if(Ae===Bt){const F=za((C[0][0]+C[1][0]+C[2][0])/3-t[0],(C[0][1]+C[1][1]+C[2][1])/3-t[1],S),K=(Math.min(C[0][2],C[1][2],C[2][2])+Math.max(C[0][2],C[1][2],C[2][2]))/2-E,te=v.at(-1);te&&te.plane===D&&Math.abs(te.along-F)<1&&Math.abs(te.height-K)<.2?te.along=(te.along+F)/2:v.push({normal:S,plane:D,along:F,height:K})}else if(k.surface==="wall"||Me(V??"")?.[1]==="wall"){let F=1/0,K=-1/0;for(let Ce=0;Ce<C.length;Ce++){const ze=((C[Ce][1]-t[1])*S[0]-(C[Ce][0]-t[0])*S[1])/A;ze<F&&(F=ze),ze>K&&(K=ze)}const te=vt||Ia.has(Me(V??"")?.[2]??"")?yt:gt;te&&m.push({batch:ie,at:W,normal:S,plane:D,low:F,high:K,level:te})}}for(let S=0;S<C.length;S++){const A=C[S];o(w,E,A[0],A[1],A[2],k.ground?.[S],tt),H[W++]=($===1?A[0]:J+(A[0]-J)*$)-t[0],H[W++]=tt[0],H[W++]=($===1?A[1]:G+(A[1]-G)*$)-t[1],H[W++]=(re?re[S].x:k.normal[0])*Ke,H[W++]=(re?0:k.normal[2])*Ke,H[W++]=(re?re[S].y:k.normal[1])*Ke;const D=Z&7&~(1<<S);if(h){const[F,K]=Ua(A,k.normal,Re,ut);H[W++]=F,H[W++]=K,H[W++]=Re+D/8}else if(se){const F=se(A),K=u?we+D/8:St;H[W++]=F[0],H[W++]=F[1],H[W++]=se.underEave?-(K+1):K}else H[W++]=D&1?-we:we,H[W++]=D&2?-Ie:Ie,H[W++]=D&4?-Le:Le;H[W++]=tt[1]}j.length=W},qe=i.style!=="silhouette"&&i.diagnostic==="none"?Jt(a.snowAltitudes.get(w.id)??w.ground_z_m,i.roofSnow):0,ho=qe||u?Yt(w.function,w.historicalCondition):0,kt=(k,Z=0)=>{const I=k.material??k.materials.cladding,ve=(qe||u)&&k.surface==="roof"&&!/^city3d:(wall|tree|road|water)/.test(I)&&!w.id.startsWith("city3d-")&&!((u||y)&&ft(I))?Math.round(Xt(k.normal,-(k.normal[0]+k.normal[1])*.4,ho,/^city3d:cover:([a-z]+)/.exec(I)?.[1])*8):0;fo(k,Z,qe*ve/8,ve)},xt=!!he||!!g&&!X(w)&&!!Ut(w);if(co){const k=[];Rt(w,I=>k.push(I),s,n,r,a.yardStrips,xt,!!(u||y)&&P);const Z=Yo(k,wt,!!u&&P,!!u&&P);k.forEach((I,ae)=>kt(I,Z[ae]))}else Rt(w,kt,s,n,r,a.yardStrips,xt);m.length&&Na(m,ge?[]:v,s||ge?(R>>>16)%32:void 0,!!he&&!ge,!!u)}const p=[];for(const{batch:b,length:M}of c.values())M&&(b.data=b.data.slice(0,M),p.push(b));return p}const ke=256,Q=4,Gt=ke/Q,Va=12,Ka=6,Ja=64,ot=[0,0];function Za(e,t,a,s,n){const r=$e(e);if(Number.isFinite(r)){n[0]=(r+Math.min(0,t[2]-r))*s,n[1]=r*s+Math.max(0,t[5]-r);return}n[0]=1/0,n[1]=-1/0;for(let o=0;o<4;o++){const l=a.heightAt(t[o&1?3:0],t[o&2?4:1]);n[0]=Math.min(n[0],l-1),n[1]=Math.max(n[1],l+(t[5]-t[2]))}}class kn{constructor(t,a,s){this.scene=t,this.relief=a,this.exaggeration=s}blocks=[];altitudes=new Qa;byKey=new Map;next=0;step(t){const a=this.scene.buildings,s=this.relief,n=this.exaggeration;for(;this.next<a.length;){const r=a[this.next++],o=dt(r),l=(o[0]+o[3])/2,i=(o[1]+o[4])/2,c=ct(r),f=[Math.floor(l/ke)*ke,Math.floor(i/ke)*ke],h=c?"yard":/^city3d-(wall|bridge|quay|harbour|stairs|canal|canopy|boardwalk):/.exec(r.id)?.[1]??"building",u=`${f}/${h}`;let d=this.byKey.get(u);d||(this.byKey.set(u,d={key:u,origin:f,buildings:[],yard:c,boardwalk:h==="boardwalk",width:0,ground:0,minX:1/0,minY:1/0,maxX:-1/0,maxY:-1/0,low:1/0,high:-1/0,levels:h==="boardwalk"?1:3,cells:new Int32Array(Q*Q+1),cellOf:[]}),this.blocks.push(d)),d.buildings.push(r),d.cellOf.push(Math.min(Q-1,Math.floor((l-f[0])/Gt))+Q*Math.min(Q-1,Math.floor((i-f[1])/Gt))),this.altitudes.add(r);const y=it(r),g=y?Ka:Math.min(o[3]-o[0],o[4]-o[1])/Math.sqrt(en(r)),m=c?1:y?.25:Math.max(.25,g*Math.min(Va,Math.max(o[3]-o[0],o[4]-o[1])));if(d.width+=(c?1:Math.max(1,g))*m,d.ground+=m,d.minX=Math.min(d.minX,o[0]),d.minY=Math.min(d.minY,o[1]),d.maxX=Math.max(d.maxX,o[3]),d.maxY=Math.max(d.maxY,o[4]),Za(r,o,s,n,ot),d.low=Math.min(d.low,ot[0]),d.high=Math.max(d.high,ot[1]),this.next%Ja===0&&performance.now()>t)return!1}if(this.next===a.length){if(performance.now()>t)return!1;for(const r of this.blocks){r.width/=r.ground;const o=r.cellOf,l=r.cells,i=new Array(o.length);for(const f of o)l[f+1]++;for(let f=0;f<Q*Q;f++)l[f+1]+=l[f];const c=l.slice(0,Q*Q);for(let f=0;f<o.length;f++)i[c[o[f]]++]=r.buildings[f];for(let f=0;f<i.length;f++)r.buildings[f]=i[f];r.cellOf=void 0}this.next++}return!0}}function xn(e,t,a){const s=t>0?1/t:1;return(n,r,o,l,i,c,f)=>{if(c===void 0&&Number.isFinite(r)){f[0]=i>=r?i-r:(i-r)*t,f[1]=r*t;return}a?.(o,l);const h=e.groundAt?e.groundAt(o,l):e.heightAt(o,l);f[0]=i-(c??h*s),f[1]=h}}class Qa{towns=new Map;owners=new Map;add(t){const a=t.parcel_id?.split("/")[0],s=a?.startsWith("layout-")?a:t.id;let n=this.towns.get(s);n||this.towns.set(s,n={sum:0,count:0}),Number.isFinite(t.ground_z_m)&&(n.sum+=t.ground_z_m,n.count++),this.owners.set(t.id,s)}get(t){const a=this.owners.get(t),s=a===void 0?void 0:this.towns.get(a);return s?s.count?s.sum/s.count:0:void 0}}function Mn(e,t,a,s,n){return{appearance:{...t,textured:!1,ambience:void 0,lightsOn:void 0},materials:e.materials??[],collectPalette:!1,planRoofs:!!s,roofInk:!!n||!!t.edges,yardStrips:!0,snowAltitudes:a,look:s,slots:n}}const Sn=e=>e.roof==="minimal"?"boxes":Fe(e)?"crafted":"massing";function Rn(e,t,a,s,n,r){a.slots?.at(t);const o=e.buildings.slice(n,r).filter(m=>t===0||!m.id.startsWith("city3d-stairs"));if(e.yard)return at(be(o,e.origin,a,t>0,void 0,t,s).map(m=>m.data));const l=Fe(a.appearance),i=m=>X(m)?m:Po(m,l);if(t!==ue)return at(be(o,e.origin,a,t>0,void 0,void 0,s,t>0?i:void 0).map(m=>m.data));const c=a.appearance.roof==="minimal",f=m=>c?m.id.startsWith("city3d-wall:")||m.id.startsWith("city3d-")&&Ht(m):Ht(m),h=o.filter(f),u=h.length?o.filter(m=>!f(m)):o,d=h.filter(it),y=d.length?h.filter(m=>!it(m)):h,g=[...be(u,e.origin,a,!0,void 0,void 0,s,m=>tn(m,c)),...d.length?be(d,e.origin,a,!0,void 0,void 0,s):[],...y.length?be(y,e.origin,a,!1,void 0,void 0,s,c?void 0:i):[]];return at(g.map(m=>m.data))}function at(e){if(e.length===1)return e[0];let t=0;for(const n of e)t+=n.length;const a=new Float32Array(t);let s=0;for(const n of e)a.set(n,s),s+=n.length;return a}const ue=2,Ge=e=>e.levels,en=e=>X(e)?1:Math.max(1,e.volumes.reduce((t,a)=>t+(a.displayTree?1:0),0)),it=e=>e.id.startsWith("city3d-canopy:"),Ht=e=>!X(e)&&e.volumes.some(t=>t.envelope==="open");function tn(e,t=!1){if(!Number.isFinite($e(e))||t&&e.id.startsWith("city3d-"))return e;const a=t||!e.roof_footprint.length?e.footprint:e.roof_footprint;if(X(e))return a===e.roof_footprint?e:{...e,roof_footprint:a};if(!e.volumes.length)return e;const s=t?zo(e):void 0;if(s)return s;const n=[...e.volumes.map(o=>o.foundation),...e.structural_foundations??[]].reduce((o,l)=>l?Math.min(o,l.z_min_m):o,e.ground_z_m);return{...e,...{base_z_m:n},roof_footprint:a,projection:"native-building-visual-1",height_m:Se(e),materials:e.volumes[0].materials,volumes:void 0,structural_features:void 0,structural_foundations:void 0}}const He=[10,6,3],on=[4,1.5,0],We=(e,t)=>Math.max(He[e]/t,Math.min(He[e],on[e])),lo=.15,an=2;function Tn(e,t){return t[0]=lo/e,t[1]=an*t[0],t}const _n=9;function nn(e,t,a=0,s=1/0,n=1){const r=Ge(e);if(t*n<lo*(a===r?1.15:1))return r;const o=s<(a===0?.85:1)?1:0;return Math.max(o,No(t,a))}function sn(e,t,a=!1,s=1,n=!1){const r=Ge(e);if(e.yard)return nn(e,t,0,1/0,s);if(e.boardwalk)return n||s>=xe||t*s>=3?0:r;for(let o=a==="overview"?1:a?ue:0;o<He.length;o++)if(t>=We(o,s))return o;return n||s>=xe?ue:r}const Oe=.2;function An(e,t,a,s=!1,n=1,r=!1){const o=sn(e,t,s,n,r);if(a<0||a===o||e.yard)return o;if(e.boardwalk){const d=3*(a===0?1-Oe:1+Oe);return r||n>=xe||t*n>=d?0:Ge(e)}const l=Ge(e),i=s==="overview"?1:s?ue:0,c=1-Oe,f=1+Oe;if(a===l)return o!==l&&!r&&n<xe&&t<We(ue,n)*f?l:o;if(a<i||a>=He.length)return o;const h=a===i||t<We(a-1,n)*f,u=t>=We(a,n)*c||a===ue&&(r||n>=xe);return h&&u?a:o}const En=(e,t)=>e==="minimal"||(t?e==="flat"||e==="crafted"?"overview":!0:!1),rn=`
float baseOcclusion(vec3 normal,vec3 p){
  if(abs(normalize(normal).y)>.5||p.y<-1000.)return 1.;
  return mix(.72,1.,smoothstep(0.,2.4,p.y));
}
uniform int uNight;
${Oo}
${Bo}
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
`,ln=`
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
`,In=`
  extra=vec3(0.);
  if(houseLayer<.5){extra=floor(base*.5);base-=2.*extra;}`,cn=`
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
`,fn=`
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
`,Ln=`#version 300 es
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
}`,Cn=`#version 300 es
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
${rn}
${ln}
${cn}
${Wo}
${Ma}
${fn}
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
}`;class zn{constructor(t){this.gl=t}blocks=[];bytes=0;source;templates=new Map;templateBytes=0;set(t){t!==this.source&&(this.releaseBlocks(!1),this.source=t)}matches(t){return this.source===t}get pending(){return this.blocks.length<(this.source?.blocks.length??0)}step(t,a){const s=this.source;if(!s||!this.pending)return;const n=this.gl,r=_t(!0,s.light),o=_t(!1,s.light);n.bindVertexArray(null);const l=(h,u=n.ARRAY_BUFFER)=>{const d=n.createBuffer();return n.bindBuffer(u,d),a?.(),n.bufferData(u,h,n.STATIC_DRAW),this.bytes+=h.byteLength,d};for(const h of[r,o])this.templates.has(h)||(this.templates.set(h,{vertices:l(h.vertices),indices:l(h.indices,n.ELEMENT_ARRAY_BUFFER)}),this.templateBytes+=h.vertices.byteLength+h.indices.byteLength);const i=this.templates.get(r),c=this.templates.get(o),f=(h,u,d)=>{const y=n.createVertexArray();n.bindVertexArray(y),n.bindBuffer(n.ARRAY_BUFFER,h.vertices),n.bindBuffer(n.ELEMENT_ARRAY_BUFFER,h.indices);for(let m=0;m<4;m++)n.enableVertexAttribArray(m),n.vertexAttribPointer(m,4,n.FLOAT,!1,Do*4,m*16);const g=l(d);for(let m=0;m<3;m++){const v=5+m;n.enableVertexAttribArray(v),n.vertexAttribPointer(v,4,n.FLOAT,!1,At*4,m*16),n.vertexAttribDivisor(v,1)}return{buffer:g,vao:y,indices:u.indices.length,count:d.length/At}};do{const h=s.blocks[this.blocks.length];this.blocks.push({block:h,trunks:f(i,r,h.trunks),lobes:h.lobes.length?f(c,o,h.lobes):void 0})}while(this.pending&&performance.now()<t);n.bindVertexArray(null),n.bindBuffer(n.ARRAY_BUFFER,null),n.bindBuffer(n.ELEMENT_ARRAY_BUFFER,null)}draw(t){const a=this.gl;a.bindVertexArray(t.trunks.vao),a.drawElementsInstanced(a.TRIANGLES,t.trunks.indices,a.UNSIGNED_SHORT,0,t.trunks.count);let s=t.trunks.indices*t.trunks.count/3;const n=t.lobes;return n&&(a.bindVertexArray(n.vao),a.drawElementsInstanced(a.TRIANGLES,n.indices,a.UNSIGNED_SHORT,0,n.count),s+=n.indices*n.count/3),s}releaseBlocks(t){if(!t){const a=this.gl;for(const{trunks:s,lobes:n}of this.blocks)a.deleteVertexArray(s.vao),a.deleteBuffer(s.buffer),n&&(a.deleteVertexArray(n.vao),a.deleteBuffer(n.buffer))}this.blocks.length=0,this.bytes=this.templateBytes,this.source=void 0}drop(t=!1){if(this.releaseBlocks(t),!t)for(const{vertices:a,indices:s}of this.templates.values())this.gl.deleteBuffer(a),this.gl.deleteBuffer(s);this.templates.clear(),this.templateBytes=this.bytes=0}}export{ke as A,rn as B,gn as C,In as F,zn as G,pn as H,Ta as L,fn as R,Cn as W,_n as Y,be as a,dt as b,tn as c,ln as d,cn as e,Ma as f,yn as g,Za as h,$e as i,Be as j,Rn as k,Q as l,vn as m,Ln as n,Sn as o,wn as p,kn as q,En as r,bn as s,Ge as t,Mn as u,nn as v,xn as w,An as x,Tn as y,Gt as z};
